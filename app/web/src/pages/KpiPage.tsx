// M18-2 (docs/51 mục M18.6): màn hình CHỈ TIÊU — bảng bộ chỉ tiêu theo kỳ (đối tượng, tổng điểm, xếp hạng, trạng thái), lập bộ từ mẫu,
// chi tiết bộ (dòng: chỉ tiêu, mục tiêu, giá trị, điểm, trọng số, thanh tiến độ; bấm giá trị ra bản ghi gốc; nhập tay có minh chứng;
// điều chỉnh có lý do; theo dõi, chốt kỳ, duyệt, trả lại), xu hướng 6 kỳ (SVG nhẹ), mẫu bộ chỉ tiêu (xem), thư viện chỉ tiêu (chỉ đọc).
// Giao diện không tự quyết quyền hay số: máy chủ tính giá trị, điểm, che tiền và kiểm "người được đánh giá không tự sửa kết quả".
// M18-2b: lập bộ đơn vị; sửa dòng bộ (nháp, đang theo dõi); lập, sửa, thôi dùng mẫu; thêm chỉ tiêu nhập tay (phần sửa ở KpiEditors.tsx).
import { Plus } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { api } from '../api';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, Dialog, EmptyState, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import {
  DIRECTION_LABEL,
  formatKpiValue,
  formatPointText,
  formatWeight,
  KPI_TABS,
  lineProgress,
  parseKpiInput,
  PERIOD_LABEL,
  periodLabel,
  periodRange,
  rankCards,
  STATUS_LABEL,
  trendSeries,
  UNIT_LABEL,
  type KpiCardDetail,
  type KpiCardHeader,
  type KpiLibraryItem,
  type KpiLine,
  type KpiRecords,
  type KpiTab,
  type KpiTemplate,
  type TrendPoint,
} from '../kpi/model';
import { href } from '../router';
import { DefinitionDialog, EditLinesDialog, TemplateDialog } from './KpiEditors';
import { KpiPersonalTab, PersonalReviewPanel } from './KpiPersonal';
import { KpiPersonalConfigTab } from './KpiPersonalConfig';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

interface UnitOption {
  id: string;
  code: string;
  name: string;
}

const barStyle = (percent: number): CSSProperties => ({ '--ty-le': `${percent}%` }) as CSSProperties;

function KpiTabs({ active }: { active: KpiTab }) {
  return <Tabs label="Chỉ tiêu" active={active} items={KPI_TABS.map((t) => ({ id: t.id, label: t.label, href: href(`chi-tieu/${t.id}`) }))} />;
}

// ---------------------------------------------------------------- Bảng bộ chỉ tiêu

function CreateCardDialog({ projects, units, templates, onClose, onDone }: { projects: ProjectOption[]; units: UnitOption[]; templates: KpiTemplate[]; onClose: () => void; onDone: (id: string) => void }) {
  const [doiTuong, setDoiTuong] = useState<'DU_AN' | 'DON_VI'>('DU_AN');
  const [duAnId, setDuAnId] = useState('');
  const [donViId, setDonViId] = useState('');
  const [loaiKy, setLoaiKy] = useState<KpiCardHeader['loaiKy']>('THANG');
  const [thang, setThang] = useState(() => new Date().toISOString().slice(0, 7));
  const [mauId, setMauId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const range = periodRange(loaiKy, thang);
  const usable = templates.filter((t) => t.dangDung && t.doiTuong === doiTuong);
  const save = async () => {
    setError(null);
    if (doiTuong === 'DU_AN' && !duAnId) return setError('Phải chọn dự án.');
    if (doiTuong === 'DON_VI' && !donViId) return setError('Phải chọn đơn vị.');
    if (!range) return setError('Tháng chưa đúng (năm-tháng).');
    setBusy(true);
    try {
      const subject = doiTuong === 'DU_AN' ? { doiTuong, duAnId } : { doiTuong, donViId };
      const card = await api.post<{ id: string }>('/chi-tieu/bo', { ...subject, loaiKy, ...range, mauId: mauId || null });
      onDone(card.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Lập bộ chỉ tiêu"
      onClose={onClose}
      footer={
        <>
          {error && (
            <span className="ui-chu-loi" role="alert">
              {error}
            </span>
          )}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang lập…' : 'Lập bộ'}
          </Button>
        </>
      }
    >
      <div className="ui-luoi-o">
        <SelectInput
          label="Đối tượng"
          value={doiTuong}
          onChange={(e) => {
            setDoiTuong(e.target.value as 'DU_AN' | 'DON_VI');
            setMauId('');
          }}
        >
          <option value="DU_AN">Dự án</option>
          <option value="DON_VI">Đơn vị</option>
        </SelectInput>
        {doiTuong === 'DU_AN' ? (
          <SelectInput label="Dự án" required value={duAnId} onChange={(e) => setDuAnId(e.target.value)}>
            <option value="">— Chọn dự án —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} – {p.name}
              </option>
            ))}
          </SelectInput>
        ) : (
          <SelectInput label="Đơn vị" required value={donViId} onChange={(e) => setDonViId(e.target.value)} hint="Bộ đơn vị dùng chỉ tiêu nhập tay; chỉ tiêu tự động chỉ áp cho dự án.">
            <option value="">— Chọn đơn vị —</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.code} – {u.name}
              </option>
            ))}
          </SelectInput>
        )}
        <SelectInput label="Loại kỳ" value={loaiKy} onChange={(e) => setLoaiKy(e.target.value as KpiCardHeader['loaiKy'])}>
          {(['THANG', 'QUY', 'NAM'] as const).map((k) => (
            <option key={k} value={k}>
              {PERIOD_LABEL[k]}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Tháng trong kỳ" type="month" value={thang} onChange={(e) => setThang(e.target.value)} hint={range ? `Kỳ từ ${range.tuNgay} đến ${range.denNgay}` : undefined} />
        <SelectInput label="Lấy dòng từ mẫu" value={mauId} onChange={(e) => setMauId(e.target.value)} hint="Không chọn mẫu thì bộ chưa có dòng; người lập thêm dòng sau.">
          <option value="">— Không dùng mẫu —</option>
          {usable.map((t) => (
            <option key={t.id} value={t.id}>
              {t.ten}
            </option>
          ))}
        </SelectInput>
      </div>
    </Dialog>
  );
}

export function KpiListTab({ me }: { me: Me | null }) {
  const [loaiKy, setLoaiKy] = useState<'' | KpiCardHeader['loaiKy']>('');
  const [creating, setCreating] = useState(false);
  const state = useLoad(() => api.get<KpiCardHeader[]>('/chi-tieu/bo'), []);
  const canCreate = me === null || canDo(me, 'KPI_LAP', 'BAT_KY');
  const projects = useLoad(() => (canCreate ? api.get<ProjectOption[]>('/du-an') : Promise.resolve([] as ProjectOption[])), [canCreate]);
  const templates = useLoad(() => (canCreate ? api.get<KpiTemplate[]>('/chi-tieu/mau') : Promise.resolve([] as KpiTemplate[])), [canCreate]);
  const units = useLoad(() => (canCreate ? api.get<UnitOption[]>(`/don-vi?ngay=${new Date().toISOString().slice(0, 10)}`).catch(() => [] as UnitOption[]) : Promise.resolve([] as UnitOption[])), [canCreate]);
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Loại kỳ" value={loaiKy} onChange={(e) => setLoaiKy(e.target.value as typeof loaiKy)}>
          <option value="">Mọi loại kỳ</option>
          {(['THANG', 'QUY', 'NAM'] as const).map((k) => (
            <option key={k} value={k}>
              {PERIOD_LABEL[k]}
            </option>
          ))}
        </SelectInput>
        {canCreate && (
          <Button icon={<Plus />} onClick={() => setCreating(true)}>
            Lập bộ chỉ tiêu
          </Button>
        )}
      </div>
      <Status state={state}>
        {(all) => {
          const list = Array.isArray(all) ? all : [];
          const ranks = rankCards(list);
          const rows = list.filter((c) => !loaiKy || c.loaiKy === loaiKy);
          const columns: Column<KpiCardHeader>[] = [
            { key: 'doi-tuong', header: 'Đối tượng', wide: true, render: (c) => <a href={href(`chi-tieu/bo/${c.id}`)}>{c.tenDoiTuong ?? (c.doiTuong === 'DU_AN' ? 'Dự án' : 'Đơn vị')}</a> },
            { key: 'ky', header: 'Kỳ', render: (c) => `${periodLabel(c)} (${c.tuNgay} – ${c.denNgay})` },
            { key: 'diem', header: 'Tổng điểm', numeric: true, render: (c) => formatPointText(c.tongDiem) },
            { key: 'hang', header: 'Xếp hạng', numeric: true, render: (c) => { const r = ranks.get(c.id); return r ? `${r.hang}/${r.tong}` : '—'; } },
            { key: 'trang-thai', header: 'Trạng thái', render: (c) => <StatusBadge tone={STATUS_LABEL[c.trangThai].tone}>{STATUS_LABEL[c.trangThai].text}</StatusBadge> },
          ];
          return (
            <Card title="Bộ chỉ tiêu theo kỳ">
              <p className="ui-chu-phu">Xếp hạng so các bộ cùng kỳ mà bạn được xem. Bộ đang theo dõi hiện điểm tạm tính lúc mở; bộ đã chốt hiện điểm đã chụp.</p>
              <DataTable caption="Bộ chỉ tiêu" columns={columns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Chưa có bộ chỉ tiêu nào bạn được xem.' }} />
            </Card>
          );
        }}
      </Status>
      {creating && (
        <CreateCardDialog
          projects={Array.isArray(projects.data) ? projects.data : []}
          units={Array.isArray(units.data) ? units.data : []}
          templates={Array.isArray(templates.data) ? templates.data : []}
          onClose={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false);
            window.location.hash = href(`chi-tieu/bo/${id}`);
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------- Xu hướng 6 kỳ

export function TrendChart({ points }: { points: TrendPoint[] }) {
  if (points.length < 2) return <p className="ui-chu-phu">Chưa đủ hai kỳ cùng loại để vẽ xu hướng.</p>;
  const width = 320;
  const height = 140;
  const pad = 24;
  const values = points.map((p) => p.diem).filter((v): v is number => v !== null);
  const max = Math.max(10, ...values);
  const step = (width - pad * 2) / (points.length - 1);
  const x = (i: number) => pad + i * step;
  const y = (v: number) => height - pad - (v / max) * (height - pad * 2);
  const drawn = points.map((p, i) => ({ ...p, i })).filter((p) => p.diem !== null);
  const path = drawn.map((p, k) => `${k === 0 ? 'M' : 'L'}${x(p.i).toFixed(1)},${y(p.diem!).toFixed(1)}`).join(' ');
  return (
    <figure>
      <svg width="100%" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Xu hướng tổng điểm ${points.length} kỳ: ${points.map((p) => `${p.nhan} ${p.diem === null ? 'chưa có' : formatPointText(String(p.diem))}`).join(', ')}`}>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="currentColor" strokeOpacity={0.3} />
        {path && <path d={path} fill="none" stroke="var(--mau-chinh)" strokeWidth={2} />}
        {drawn.map((p) => (
          <circle key={p.id} cx={x(p.i)} cy={y(p.diem!)} r={p.hienTai ? 5 : 3.5} fill={p.hienTai ? 'var(--mau-chinh)' : 'var(--nen, #fff)'} stroke="var(--mau-chinh)" strokeWidth={2} />
        ))}
        {points.map((p, i) => (
          <text key={`t-${p.id}`} x={x(i)} y={height - 6} textAnchor="middle" fontSize={10} fill="currentColor">
            {p.nhan}
          </text>
        ))}
      </svg>
    </figure>
  );
}

// ---------------------------------------------------------------- Chi tiết bộ

function RecordsDialog({ cardId, line, onClose }: { cardId: string; line: KpiLine; onClose: () => void }) {
  const state = useLoad(() => api.get<KpiRecords>(`/chi-tieu/bo/${cardId}/dong/${line.id}/ban-ghi`), [cardId, line.id]);
  return (
    <Dialog open title={`Bản ghi gốc — ${line.tenChiTieu ?? line.maChiTieu}`} onClose={onClose}>
      <Status state={state}>
        {(r) => (
          <>
            <p className="ui-chu-phu">{r.banChup ? 'Danh sách đã chụp lúc chốt kỳ.' : 'Danh sách tính lúc mở.'}</p>
            {r.ghiChu && <Notice passive>{r.ghiChu}</Notice>}
            {r.banGhi.length === 0 ? (
              <EmptyState title="Không có bản ghi nào trong kỳ." />
            ) : (
              <ul className="ui-ds-gon">
                {r.banGhi.map((b) => (
                  <li key={`${b.loai}-${b.id}-${b.ngay ?? ''}`}>
                    {b.duongDan ? <a href={href(b.duongDan)}>{b.nhan}</a> : <span>{b.nhan}</span>}
                    <span className="ui-chu-phu">
                      {b.ngay ?? ''}
                      {b.giaTri !== null ? ` · ${formatKpiValue(line.donVi === 'SO_LUONG' ? 'DONG' : line.donVi, b.giaTri)}` : ''}
                      {b.dat === true ? ' · đạt' : b.dat === false ? ' · chưa đạt' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Status>
    </Dialog>
  );
}

function ValueDialog({ title, line, mode, cardId, onClose, onDone }: { title: string; line: KpiLine; mode: 'nhap-tay' | 'dieu-chinh'; cardId: string; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError(null);
    const giaTri = parseKpiInput(line.donVi, value);
    if (giaTri === null) return setError(line.donVi === 'PHAN_VAN' ? 'Giá trị là phần trăm, tối đa hai chữ số lẻ (ví dụ 92,5).' : 'Giá trị phải là số nguyên.');
    if (!text.trim()) return setError(mode === 'nhap-tay' ? 'Phải ghi minh chứng.' : 'Phải ghi lý do điều chỉnh.');
    setBusy(true);
    try {
      await api.post(`/chi-tieu/bo/${cardId}/dong/${line.id}/${mode}`, mode === 'nhap-tay' ? { giaTri, minhChung: text.trim() } : { giaTri, lyDo: text.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          {error && (
            <span className="ui-chu-loi" role="alert">
              {error}
            </span>
          )}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang ghi…' : 'Ghi'}
          </Button>
        </>
      }
    >
      {mode === 'dieu-chinh' && <p className="ui-chu-phu">Số máy tính giữ nguyên bên cạnh: {formatKpiValue(line.donVi, line.giaTriMayTinh)}.</p>}
      <TextInput label={line.donVi === 'PHAN_VAN' ? 'Giá trị (%)' : `Giá trị (${line.donVi ? UNIT_LABEL[line.donVi].toLowerCase() : 'số'})`} required value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" />
      <TextArea label={mode === 'nhap-tay' ? 'Minh chứng' : 'Lý do điều chỉnh'} required value={text} onChange={(e) => setText(e.target.value)} />
    </Dialog>
  );
}

function ReturnDialog({ cardId, onClose, onDone }: { cardId: string; onClose: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (!lyDo.trim()) return setError('Phải ghi lý do trả lại.');
    try {
      await api.post(`/chi-tieu/bo/${cardId}/tra-lai`, { lyDo: lyDo.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog
      open
      title="Trả lại bộ chỉ tiêu"
      onClose={onClose}
      footer={
        <>
          {error && (
            <span className="ui-chu-loi" role="alert">
              {error}
            </span>
          )}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save}>Trả lại</Button>
        </>
      }
    >
      <p className="ui-chu-phu">Bộ về trạng thái đang theo dõi, bỏ bản chụp và điều chỉnh của lần chốt này.</p>
      <TextArea label="Lý do" required value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
    </Dialog>
  );
}

export function KpiCardPage({ id, me }: { id: string; me: Me | null }) {
  const state = useLoad(() => api.get<KpiCardDetail>(`/chi-tieu/bo/${id}`), [id]);
  const [records, setRecords] = useState<KpiLine | null>(null);
  const [editing, setEditing] = useState<{ line: KpiLine; mode: 'nhap-tay' | 'dieu-chinh' } | null>(null);
  const [returning, setReturning] = useState(false);
  const [editingLines, setEditingLines] = useState(false);
  return (
    <section>
      <Status state={state}>
        {(c) => (
          <>
            <CardBody
              card={c}
              me={me}
              onReload={state.reload}
              onRecords={setRecords}
              onEdit={(line, mode) => setEditing({ line, mode })}
              onReturn={() => setReturning(true)}
              onEditLines={() => setEditingLines(true)}
            />
            {editingLines && (
              <EditLinesDialog
                card={c}
                onClose={() => setEditingLines(false)}
                onDone={() => {
                  setEditingLines(false);
                  state.reload();
                }}
              />
            )}
          </>
        )}
      </Status>
      {records && <RecordsDialog cardId={id} line={records} onClose={() => setRecords(null)} />}
      {editing && (
        <ValueDialog
          title={editing.mode === 'nhap-tay' ? `Nhập giá trị — ${editing.line.tenChiTieu ?? editing.line.maChiTieu}` : `Điều chỉnh — ${editing.line.tenChiTieu ?? editing.line.maChiTieu}`}
          line={editing.line}
          mode={editing.mode}
          cardId={id}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            state.reload();
          }}
        />
      )}
      {returning && (
        <ReturnDialog
          cardId={id}
          onClose={() => setReturning(false)}
          onDone={() => {
            setReturning(false);
            state.reload();
          }}
        />
      )}
    </section>
  );
}

function CardBody({ card: c, me, onReload, onRecords, onEdit, onReturn, onEditLines }: { card: KpiCardDetail; me: Me | null; onReload: () => void; onRecords: (l: KpiLine) => void; onEdit: (l: KpiLine, mode: 'nhap-tay' | 'dieu-chinh') => void; onReturn: () => void; onEditLines: () => void }) {
  const scope = c.duAnId ?? null;
  // Quyền chỉ để ẩn bớt nút; chưa tải được thông tin người dùng thì cứ hiện, máy chủ quyết định.
  const canLap = me === null || canDo(me, 'KPI_LAP', scope);
  const canAdjust = me === null || canDo(me, 'KPI_DIEU_CHINH', scope);
  const personal = c.doiTuong === 'CA_NHAN';
  // M20-7: xu hướng của bộ cá nhân lấy từ danh sách bộ cá nhân của cùng nhân viên.
  const history = useLoad(
    () => (personal ? api.get<{ bo: KpiCardHeader[] }>(`/chi-tieu/ca-nhan?nhanVienId=${c.nhanVienId ?? ''}`).then((r) => r.bo) : api.get<KpiCardHeader[]>(c.duAnId ? `/chi-tieu/bo?duAnId=${c.duAnId}` : `/chi-tieu/bo?donViId=${c.donViId ?? ''}`)),
    [c.id],
  );
  const points = trendSeries(Array.isArray(history.data) ? history.data : [], c);
  const live = c.trangThai === 'NHAP' || c.trangThai === 'DANG_THEO_DOI';
  // Dòng bị che mục tiêu, ngưỡng (không có quyền xem tiền): không sửa dòng trên màn hình để khỏi ghi đè số không thấy.
  const masked = c.dong.some((l) => l.biChe);
  const columns: Column<KpiLine>[] = [
    { key: 'chi-tieu', header: 'Chỉ tiêu', wide: true, render: (l) => (
      <>
        <strong>{l.tenChiTieu ?? l.maChiTieu}</strong>
        <div className="ui-chu-phu">{l.nguon === 'NHAP_TAY' ? 'Nhập tay' : 'Tự động'}{l.chieuTot ? ` · ${DIRECTION_LABEL[l.chieuTot]}` : ''}</div>
        {l.ghiChu && <div className="ui-chu-phu">{l.ghiChu}</div>}
        {l.chuThichSauChot && <div className="ui-chu-loi">{l.chuThichSauChot}</div>}
        {l.giaTriDieuChinh !== null && <div className="ui-chu-phu">Điều chỉnh từ {formatKpiValue(l.donVi, l.giaTriMayTinh)}: {l.lyDoDieuChinh}{l.nguoiDieuChinh ? ` (${l.nguoiDieuChinh})` : ''}</div>}
        {l.minhChung && <div className="ui-chu-phu">Minh chứng: {l.minhChung}</div>}
      </>
    ) },
    { key: 'muc-tieu', header: 'Mục tiêu', numeric: true, render: (l) => formatKpiValue(l.donVi, l.mucTieu) },
    {
      key: 'gia-tri',
      header: 'Giá trị',
      numeric: true,
      render: (l) =>
        l.nguon === 'TU_DONG' ? (
          <Button small variant="chu" onClick={() => onRecords(l)} title="Xem bản ghi gốc">
            {l.biChe ? 'Bị che' : formatKpiValue(l.donVi, l.giaTri)}
          </Button>
        ) : (
          formatKpiValue(l.donVi, l.giaTri)
        ),
    },
    { key: 'diem', header: 'Điểm', numeric: true, render: (l) => formatPointText(l.diem) },
    { key: 'trong-so', header: 'Trọng số', numeric: true, render: (l) => formatWeight(l.trongSoPhanVan) },
    {
      key: 'tien-do',
      header: 'Mức đạt',
      render: (l) => {
        const p = lineProgress(l);
        return p === null ? '—' : (
          <span className="ui-tien-trinh" style={barStyle(p)} role="img" aria-label={`Đạt ${p}% điểm tối đa của bảng bậc`}>
            <span />
          </span>
        );
      },
    },
    {
      key: 'thao-tac',
      header: 'Thao tác',
      render: (l) => (
        <>
          {live && l.nguon === 'NHAP_TAY' && canLap && (
            <Button small variant="phu" onClick={() => onEdit(l, 'nhap-tay')}>
              Nhập giá trị
            </Button>
          )}
          {c.trangThai === 'CHO_DUYET' && canAdjust && (
            <Button small variant="phu" onClick={() => onEdit(l, 'dieu-chinh')}>
              Điều chỉnh
            </Button>
          )}
        </>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title={`Bộ chỉ tiêu ${c.tenDoiTuong ?? ''} — ${periodLabel(c)}`}
        status={<StatusBadge tone={STATUS_LABEL[c.trangThai].tone}>{STATUS_LABEL[c.trangThai].text}</StatusBadge>}
        actions={
          <>
            {live && canLap && !masked && (
              <Button variant="phu" onClick={onEditLines}>
                Sửa dòng
              </Button>
            )}
            {c.trangThai === 'NHAP' && canLap && (
              <ActionButton action={() => api.post(`/chi-tieu/bo/${c.id}/theo-doi`, {})} onDone={onReload}>
                Bắt đầu theo dõi
              </ActionButton>
            )}
            {c.trangThai === 'DANG_THEO_DOI' && canLap && (
              <ActionButton action={() => api.post(`/chi-tieu/bo/${c.id}/chot`, {})} onDone={onReload} confirm="Chốt kỳ: chụp giá trị mọi dòng và gửi duyệt. Sau khi chốt, số liệu gốc có đổi cũng không đổi kết quả. Tiếp tục?">
                Chốt kỳ
              </ActionButton>
            )}
            {c.trangThai === 'CHO_DUYET' && !personal && (
              <>
                <ActionButton action={() => api.post(`/chi-tieu/bo/${c.id}/duyet`, {})} onDone={onReload}>
                  Duyệt
                </ActionButton>
                <Button variant="phu" onClick={onReturn}>
                  Trả lại
                </Button>
              </>
            )}
          </>
        }
      />
      <p className="ui-chu-phu">
        <a href={href(personal ? 'chi-tieu/ca-nhan' : 'chi-tieu/bo')}>{personal ? '← Bộ chỉ tiêu cá nhân' : '← Bảng bộ chỉ tiêu'}</a> · Kỳ {c.tuNgay} – {c.denNgay}
        {c.nguoiLap ? ` · Người lập: ${c.nguoiLap}` : ''}
        {c.nguoiChot ? ` · Người chốt: ${c.nguoiChot}` : ''}
        {c.nguoiDuyet ? ` · Người duyệt: ${c.nguoiDuyet}` : ''}
      </p>
      {c.lyDoTraLai && c.trangThai === 'DANG_THEO_DOI' && <Notice tone="cho">Lần chốt trước bị trả lại: {c.lyDoTraLai}</Notice>}
      {live && canLap && masked && <Notice passive>Có dòng bạn không được xem số tiền nên không sửa dòng ở đây; người có quyền xem tiền sửa giúp.</Notice>}
      <KpiRow>
        <Kpi label={live ? 'Tổng điểm (tạm tính)' : 'Tổng điểm'} value={formatPointText(c.tongDiem)} />
        <Kpi label="Tổng trọng số" value={formatWeight(c.tongTrongSoPhanVan)} tone={c.tongTrongSoPhanVan === 10_000 ? undefined : 'cho'} note={c.tongTrongSoPhanVan === 10_000 ? undefined : 'Phải đúng 100% mới theo dõi được.'} />
        <Kpi label="Số chỉ tiêu" value={String(c.dong.length)} />
      </KpiRow>
      <Card title="Các chỉ tiêu">
        <Notice passive>{c.cachTinh}</Notice>
        <DataTable caption="Dòng chỉ tiêu" columns={columns} rows={c.dong} rowKey={(l) => l.id} empty={{ title: 'Bộ chưa có dòng chỉ tiêu nào.' }} />
      </Card>
      {personal && <PersonalReviewPanel card={c} me={me} onReload={onReload} />}
      {personal && c.trangThai === 'CHO_DUYET' && (
        <p className="ui-chu-phu">
          <Button small variant="phu" onClick={onReturn}>Trả lại</Button>
        </p>
      )}
      <Card title="Xu hướng 6 kỳ">
        <TrendChart points={points} />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Mẫu và thư viện

export function KpiTemplatesTab({ me }: { me: Me | null }) {
  const state = useLoad(() => api.get<KpiTemplate[]>('/chi-tieu/mau'), []);
  const library = useLoad(() => api.get<{ chiTieu: KpiLibraryItem[] }>('/chi-tieu/thu-vien'), []);
  const [editing, setEditing] = useState<KpiTemplate | 'moi' | null>(null);
  const canLap = me === null || canDo(me, 'KPI_LAP', null);
  const items = library.data?.chiTieu ?? [];
  const nameOf = (code: string) => items.find((k) => k.ma === code)?.ten ?? code;
  const unitOf = (code: string) => items.find((k) => k.ma === code)?.donVi ?? null;
  const toggle = (t: KpiTemplate) => api.put(`/chi-tieu/mau/${t.id}`, { ten: t.ten, doiTuong: t.doiTuong, dangDung: !t.dangDung, dong: t.dong });
  return (
    <>
      {canLap && (
        <div className="ui-thanh ui-thanh-khung">
          <Button icon={<Plus />} onClick={() => setEditing('moi')} disabled={!library.data}>
            Lập mẫu
          </Button>
        </div>
      )}
      <Status state={state}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title="Chưa có mẫu bộ chỉ tiêu nào." hint="Phần mềm không có mẫu hay bảng bậc mặc định; người có quyền lập bộ chỉ tiêu tạo mẫu theo quy chế của 368." />
          ) : (
            <>
              {list.map((t) => (
                <Card
                  key={t.id}
                  title={t.ten}
                  actions={
                    <>
                      <StatusBadge tone={t.dangDung ? 'dat' : 'nhap'}>{t.dangDung ? 'Đang dùng' : 'Thôi dùng'}</StatusBadge>
                      {canLap && (
                        <>
                          <Button small variant="phu" onClick={() => setEditing(t)} disabled={!library.data} aria-label={`Sửa mẫu ${t.ten}`}>
                            Sửa
                          </Button>
                          <ActionButton small variant="chu" action={() => toggle(t)} onDone={state.reload}>
                            {t.dangDung ? 'Thôi dùng' : 'Dùng lại'}
                          </ActionButton>
                        </>
                      )}
                    </>
                  }
                >
                  <p className="ui-chu-phu">Đối tượng: {t.doiTuong === 'DU_AN' ? 'dự án' : 'đơn vị'} · {t.dong.length} chỉ tiêu</p>
                  <DataTable
                    caption={`Dòng của mẫu ${t.ten}`}
                    columns={[
                      { key: 'ct', header: 'Chỉ tiêu', wide: true, render: (d) => nameOf(d.maChiTieu) },
                      { key: 'mt', header: 'Mục tiêu', numeric: true, render: (d) => formatKpiValue(unitOf(d.maChiTieu), d.mucTieu) },
                      { key: 'ts', header: 'Trọng số', numeric: true, render: (d) => formatWeight(d.trongSoPhanVan) },
                      { key: 'bac', header: 'Bảng bậc', render: (d) => d.bac.map((b) => `ngưỡng ${formatKpiValue(unitOf(d.maChiTieu), b.nguong)}: ${formatPointText(b.diem)} điểm`).join('; ') || '—' },
                    ]}
                    rows={t.dong.map((d, i) => ({ ...d, key: `${t.id}-${i}` }))}
                    rowKey={(d) => d.key}
                  />
                </Card>
              ))}
            </>
          )
        }
      </Status>
      {editing && (
        <TemplateDialog
          template={editing === 'moi' ? null : editing}
          library={items}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            state.reload();
          }}
        />
      )}
    </>
  );
}

export function KpiLibraryTab({ me }: { me: Me | null }) {
  const state = useLoad(() => api.get<{ chiTieu: KpiLibraryItem[]; ghiChu: string }>('/chi-tieu/thu-vien'), []);
  const [adding, setAdding] = useState(false);
  const canLap = me !== null && canDo(me, 'KPI_LAP', null);
  return (
    <>
    {adding && (
      <DefinitionDialog
        onClose={() => setAdding(false)}
        onDone={() => {
          setAdding(false);
          state.reload();
        }}
      />
    )}
    <Status state={state}>
      {(lib) => (
        <Card
          title="Thư viện chỉ tiêu"
          actions={
            canLap ? (
              <Button small icon={<Plus />} onClick={() => setAdding(true)}>
                Thêm chỉ tiêu nhập tay
              </Button>
            ) : undefined
          }
        >
          <Notice passive>{lib.ghiChu}</Notice>
          <DataTable
            caption="Thư viện chỉ tiêu"
            columns={[
              { key: 'ten', header: 'Chỉ tiêu', wide: true, render: (k) => (<><strong>{k.ten}</strong><div className="ui-chu-phu">{k.ma}</div></>) },
              { key: 'nguon', header: 'Nguồn', render: (k) => (k.nguon === 'TU_DONG' ? 'Tự động' : k.dangDung ? 'Nhập tay' : 'Nhập tay (thôi dùng)') },
              { key: 'don-vi', header: 'Đơn vị', render: (k) => UNIT_LABEL[k.donVi] },
              { key: 'chieu', header: 'Chiều tốt', render: (k) => DIRECTION_LABEL[k.chieuTot] },
              { key: 'cach-tinh', header: 'Cách tính', wide: true, render: (k) => k.moTa ?? '—' },
            ]}
            rows={lib.chiTieu}
            rowKey={(k) => k.ma}
          />
        </Card>
      )}
    </Status>
    </>
  );
}

export function KpiPage({ tab }: { tab: KpiTab }) {
  const meState = useLoad(() => api.get<Me>('/toi'), []);
  const me = meState.data ?? null;
  return (
    <section>
      <PageHeader title="Chỉ tiêu" />
      <KpiTabs active={tab} />
      {tab === 'bo' && <KpiListTab me={me} />}
      {tab === 'ca-nhan' && <KpiPersonalTab me={me} />}
      {tab === 'mau' && <KpiTemplatesTab me={me} />}
      {tab === 'thu-vien' && <KpiLibraryTab me={me} />}
      {tab === 'cau-hinh-ca-nhan' && <KpiPersonalConfigTab />}
    </section>
  );
}

export function KpiCardRoute({ id }: { id: string }) {
  const meState = useLoad(() => api.get<Me>('/toi'), []);
  return <KpiCardPage id={id} me={meState.data ?? null} />;
}
