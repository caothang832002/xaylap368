// M20-7 (docs/53 mục 6.3): thẻ "Cá nhân" trong Chỉ tiêu — bảng bộ chỉ tiêu cá nhân theo kỳ và đơn vị (người, điểm tự đánh giá, điểm quản lý,
// điểm duyệt, xếp loại, bước hiện tại), "tạo bộ cho cả đơn vị" từ mẫu, bảng so sánh cá nhân – tập thể, dải "chưa gắn quy chế" (PL-63,
// CHUA-DOI-CHIEU). Khối đánh giá ba bước trên chi tiết bộ cá nhân (điểm từng bước cạnh nhau, cảnh báo tỷ lệ phân bổ, nút bước đang chờ).
// Giao diện không tự quyết quyền hay điểm: máy chủ lọc người xem được (ghi nhật ký HO_SO_NHAN_SU khi xem bộ người khác), tính điểm, xếp loại,
// kiểm đúng người làm từng bước. Ở đây chỉ hiện và ẩn bớt nút.
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import {
  formatPointDiff,
  formatPointText,
  PERIOD_LABEL,
  periodLabel,
  periodRange,
  REVIEW_STEP_LABEL,
  REVIEW_STEPS,
  STATUS_LABEL,
  stepScoresByLine,
  type KpiCardDetail,
  type KpiCardHeader,
  type KpiLine,
  type KpiTemplate,
  type PersonalCompare,
  type PersonalList,
  type PersonalRow,
  type RegulationNotice,
  type ReviewStep,
} from '../kpi/model';
import { href } from '../router';

interface UnitOption {
  id: string;
  code: string;
  name: string;
}

/** Dải PL-63: chưa gắn quy chế đánh giá thì kết quả chỉ để tham khảo; đã gắn thì ghi số quy chế. */
export function RegulationBanner({ notice }: { notice: RegulationNotice | undefined }) {
  if (!notice) return null;
  return notice.chiDeThamKhao ? <Notice tone="cho">{notice.ghiChu}</Notice> : <Notice passive>{notice.ghiChu}</Notice>;
}

function BulkDialog({ units, templates, onClose, onDone }: { units: UnitOption[]; templates: KpiTemplate[]; onClose: () => void; onDone: (text: string) => void }) {
  const [donViId, setDonViId] = useState('');
  const [gomDonViCon, setGomDonViCon] = useState(false);
  const [loaiKy, setLoaiKy] = useState<KpiCardHeader['loaiKy']>('QUY');
  const [thang, setThang] = useState(new Date().toISOString().slice(0, 7));
  const [mauId, setMauId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const range = periodRange(loaiKy, thang);
  const personalTemplates = templates.filter((t) => (t.doiTuong as string) === 'CA_NHAN' && t.dangDung);
  const save = async () => {
    if (!donViId) return setError('Chọn đơn vị.');
    if (!range) return setError('Tháng chưa đúng dạng.');
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ taoMoi: unknown[]; boQua: { hoTen?: string; lyDo: string }[] }>('/chi-tieu/ca-nhan/tao-cho-don-vi', { donViId, gomDonViCon, loaiKy, ...range, mauId: mauId || null });
      const skipped = res.boQua.map((b) => `${b.hoTen ?? 'Nhân viên'}: ${b.lyDo}`).join(' ');
      onDone(`Đã tạo ${res.taoMoi.length} bộ.${res.boQua.length ? ` Bỏ qua ${res.boQua.length}: ${skipped}` : ''}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Tạo bộ chỉ tiêu cá nhân cho cả đơn vị"
      onClose={onClose}
      footer={
        <>
          {error && <Notice tone="loi">{error}</Notice>}
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={busy} onClick={() => void save()}>Tạo bộ</Button>
        </>
      }
    >
      <p className="ui-chu-phu">Mỗi nhân viên đang làm một bộ theo mẫu của chức danh; chức danh chưa có mẫu thì dùng mẫu chọn dưới đây. Người đã có bộ kỳ này, người không có mẫu và chính bạn được bỏ qua.</p>
      <SelectInput label="Đơn vị" value={donViId} onChange={(e) => setDonViId(e.target.value)}>
        <option value="">— Chọn đơn vị —</option>
        {units.map((u) => (
          <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
        ))}
      </SelectInput>
      <CheckInput checked={gomDonViCon} onChange={(e) => setGomDonViCon(e.target.checked)}>Gồm cả đơn vị con</CheckInput>
      <SelectInput label="Loại kỳ" value={loaiKy} onChange={(e) => setLoaiKy(e.target.value as KpiCardHeader['loaiKy'])}>
        {(['THANG', 'QUY', 'NAM'] as const).map((k) => (
          <option key={k} value={k}>{PERIOD_LABEL[k]}</option>
        ))}
      </SelectInput>
      <TextInput label="Tháng thuộc kỳ (YYYY-MM)" value={thang} onChange={(e) => setThang(e.target.value)} hint={range ? `Kỳ ${range.tuNgay} – ${range.denNgay}` : 'Nhập dạng 2026-10'} />
      <SelectInput label="Mẫu dùng khi chức danh chưa có mẫu" value={mauId} onChange={(e) => setMauId(e.target.value)}>
        <option value="">— Không dùng —</option>
        {personalTemplates.map((t) => (
          <option key={t.id} value={t.id}>{t.ten}</option>
        ))}
      </SelectInput>
    </Dialog>
  );
}

const STEP_TONE: Record<ReviewStep, 'cho' | 'tin'> = { TU_DANH_GIA: 'cho', QUAN_LY_DANH_GIA: 'cho', DUYET: 'tin' };

export function KpiPersonalTab({ me }: { me: Me | null }) {
  const [donViId, setDonViId] = useState('');
  const [tuNgay, setTuNgay] = useState('');
  const [bulk, setBulk] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const query = new URLSearchParams();
  if (donViId) query.set('donViId', donViId);
  if (tuNgay) query.set('tuNgay', tuNgay);
  const qs = query.toString();
  const state = useLoad(() => api.get<PersonalList>(`/chi-tieu/ca-nhan${qs ? `?${qs}` : ''}`), [qs]);
  const units = useLoad(() => api.get<UnitOption[]>(`/don-vi?ngay=${new Date().toISOString().slice(0, 10)}`).catch(() => [] as UnitOption[]), []);
  const canBulk = me === null || canDo(me, 'KPI_LAP', null) || canDo(me, 'KPI_CA_NHAN_CAU_HINH', null);
  const templates = useLoad(() => (canBulk ? api.get<KpiTemplate[]>('/chi-tieu/mau').catch(() => [] as KpiTemplate[]) : Promise.resolve([] as KpiTemplate[])), [canBulk]);
  const unitList = Array.isArray(units.data) ? units.data : [];
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Đơn vị" value={donViId} onChange={(e) => setDonViId(e.target.value)}>
          <option value="">Mọi đơn vị bạn được xem</option>
          {unitList.map((u) => (
            <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
          ))}
        </SelectInput>
        <DateInput label="Kỳ kết thúc từ ngày" value={tuNgay} onChange={(e) => setTuNgay(e.target.value)} />
        {canBulk && (
          <Button icon={<Plus />} onClick={() => setBulk(true)}>
            Tạo bộ cho cả đơn vị
          </Button>
        )}
      </div>
      {message && <Notice tone="tin" onClose={() => setMessage(null)}>{message}</Notice>}
      <Status state={state}>
        {(data) => {
          const rows = Array.isArray(data?.bo) ? data.bo : [];
          const columns: Column<PersonalRow>[] = [
            { key: 'nguoi', header: 'Nhân viên', wide: true, render: (c) => <><a href={href(`chi-tieu/bo/${c.id}`)}>{c.tenDoiTuong ?? 'Nhân viên'}</a>{c.laCuaToi && <div className="ui-chu-phu">Bộ của bạn</div>}</> },
            { key: 'ky', header: 'Kỳ', render: (c) => `${periodLabel(c)} (${c.tuNgay} – ${c.denNgay})` },
            { key: 'tu', header: 'Tự đánh giá', numeric: true, render: (c) => formatPointText(c.diemTuDanhGia) },
            { key: 'ql', header: 'Quản lý', numeric: true, render: (c) => formatPointText(c.diemQuanLy) },
            { key: 'duyet', header: 'Duyệt', numeric: true, render: (c) => formatPointText(c.diemDuyet) },
            { key: 'tong', header: 'Tổng điểm', numeric: true, render: (c) => formatPointText(c.tongDiem) },
            { key: 'xl', header: 'Xếp loại', render: (c) => c.xepLoai ?? '—' },
            { key: 'buoc', header: 'Bước hiện tại', render: (c) => (c.buocDangCho ? <StatusBadge tone={STEP_TONE[c.buocDangCho]}>{REVIEW_STEP_LABEL[c.buocDangCho]}</StatusBadge> : '—') },
            { key: 'tt', header: 'Trạng thái', render: (c) => <StatusBadge tone={STATUS_LABEL[c.trangThai].tone}>{STATUS_LABEL[c.trangThai].text}</StatusBadge> },
          ];
          return (
            <>
              <RegulationBanner notice={data?.quyChe} />
              <Card title="Bộ chỉ tiêu cá nhân">
                <p className="ui-chu-phu">Chỉ hiện bộ bạn được xem: của chính bạn, người bạn quản lý, đơn vị bạn phụ trách. Xem bộ của người khác được ghi nhật ký truy cập hồ sơ nhân sự.</p>
                <DataTable caption="Bộ chỉ tiêu cá nhân" columns={columns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Chưa có bộ chỉ tiêu cá nhân nào bạn được xem.' }} />
              </Card>
              <CompareCard units={unitList} rows={rows} />
            </>
          );
        }}
      </Status>
      {bulk && (
        <BulkDialog
          units={unitList}
          templates={Array.isArray(templates.data) ? templates.data : []}
          onClose={() => setBulk(false)}
          onDone={(text) => {
            setBulk(false);
            setMessage(text);
            state.reload();
          }}
        />
      )}
    </>
  );
}

/** Các kỳ (từ – đến) có trong danh sách, mới nhất trước — để chọn kỳ so sánh. */
export function periodsOf(rows: readonly Pick<PersonalRow, 'tuNgay' | 'denNgay' | 'loaiKy'>[]): { key: string; tuNgay: string; denNgay: string; nhan: string }[] {
  const seen = new Map<string, { key: string; tuNgay: string; denNgay: string; nhan: string }>();
  for (const r of rows) {
    const key = `${r.tuNgay}_${r.denNgay}`;
    if (!seen.has(key)) seen.set(key, { key, tuNgay: r.tuNgay, denNgay: r.denNgay, nhan: `${periodLabel(r)} (${r.tuNgay} – ${r.denNgay})` });
  }
  return [...seen.values()].sort((a, b) => b.tuNgay.localeCompare(a.tuNgay));
}

function CompareCard({ units, rows }: { units: UnitOption[]; rows: PersonalRow[] }) {
  const periods = periodsOf(rows);
  const [donViId, setDonViId] = useState('');
  const [ky, setKy] = useState('');
  const chosen = periods.find((p) => p.key === ky) ?? null;
  const state = useLoad(
    () => (donViId && chosen ? api.get<PersonalCompare>(`/chi-tieu/ca-nhan/so-sanh?donViId=${donViId}&tuNgay=${chosen.tuNgay}&denNgay=${chosen.denNgay}`) : Promise.resolve(null)),
    [donViId, chosen?.key ?? ''],
  );
  type Row = PersonalCompare['dong'][number];
  const columns: Column<Row>[] = [
    { key: 'nguoi', header: 'Nhân viên', wide: true, render: (r) => <a href={href(`chi-tieu/bo/${r.boId}`)}>{r.tenNhanVien ?? 'Nhân viên'}</a> },
    { key: 'diem', header: 'Điểm cá nhân', numeric: true, render: (r) => formatPointText(r.tongDiem) },
    { key: 'xl', header: 'Xếp loại', render: (r) => r.xepLoai ?? '—' },
    { key: 'cl', header: 'Chênh với đơn vị', numeric: true, render: (r) => formatPointDiff(r.chenhLechVoiDonVi) },
  ];
  return (
    <Card title="So sánh cá nhân – tập thể">
      <div className="ui-thanh">
        <SelectInput label="Đơn vị" value={donViId} onChange={(e) => setDonViId(e.target.value)}>
          <option value="">— Chọn đơn vị —</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
          ))}
        </SelectInput>
        <SelectInput label="Kỳ" value={ky} onChange={(e) => setKy(e.target.value)}>
          <option value="">— Chọn kỳ —</option>
          {periods.map((p) => (
            <option key={p.key} value={p.key}>{p.nhan}</option>
          ))}
        </SelectInput>
      </div>
      {!donViId || !chosen ? (
        <p className="ui-chu-phu">Chọn đơn vị và kỳ để so điểm từng người (đã chốt) với điểm bộ chỉ tiêu của đơn vị cùng kỳ.</p>
      ) : (
        <Status state={state}>
          {(cmp) =>
            cmp ? (
              <>
                <p>
                  Điểm đơn vị {cmp.donVi.ten ?? ''}: <strong>{formatPointText(cmp.donVi.tongDiem)}</strong>
                  {cmp.donVi.boId && <> · <a href={href(`chi-tieu/bo/${cmp.donVi.boId}`)}>Xem bộ của đơn vị</a></>}
                </p>
                {cmp.donVi.ghiChu && <Notice passive>{cmp.donVi.ghiChu}</Notice>}
                <DataTable caption="So sánh cá nhân với đơn vị" columns={columns} rows={cmp.dong} rowKey={(r) => r.boId} empty={{ title: 'Đơn vị chưa có bộ cá nhân nào kỳ này bạn được xem.' }} />
              </>
            ) : null
          }
        </Status>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Chi tiết bộ cá nhân: ba bước đánh giá

export function StepDialog({ card, step, onClose, onDone }: { card: KpiCardDetail; step: ReviewStep; onClose: () => void; onDone: () => void }) {
  const manual = card.dong.filter((l) => l.nguon === 'NHAP_TAY');
  const [values, setValues] = useState<Record<string, string>>({});
  const [lineNotes, setLineNotes] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (step === 'DUYET') {
        await api.post(`/chi-tieu/bo/${card.id}/duyet`, { nhanXet: note.trim() || undefined });
      } else {
        const dong = card.dong
          .map((l) => ({ dongId: l.id, giaTri: l.nguon === 'NHAP_TAY' && values[l.id]?.trim() ? values[l.id]!.trim().replace(/\./g, '') : undefined, nhanXet: lineNotes[l.id]?.trim() || undefined }))
          .filter((d) => d.giaTri !== undefined || d.nhanXet !== undefined);
        await api.post(`/chi-tieu/bo/${card.id}/${step === 'TU_DANH_GIA' ? 'tu-danh-gia' : 'quan-ly-danh-gia'}`, { dong, nhanXet: note.trim() || undefined });
      }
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
      title={REVIEW_STEP_LABEL[step]}
      onClose={onClose}
      footer={
        <>
          {error && <Notice tone="loi">{error}</Notice>}
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={busy} onClick={() => void save()}>{step === 'DUYET' ? 'Duyệt' : 'Ghi đánh giá'}</Button>
        </>
      }
    >
      {step !== 'DUYET' && (
        <>
          <p className="ui-chu-phu">Chỉ tiêu tự động giữ số phần mềm tính; bạn nhập giá trị cho chỉ tiêu nhập tay (bỏ trống là giữ số bước trước) và nhận xét từng dòng nếu cần. Mỗi bước lưu riêng, không ghi đè bước khác.</p>
          {card.dong.map((l) => (
            <FormSection key={l.id} title={l.tenChiTieu ?? l.maChiTieu}>
              {manual.includes(l) && <TextInput label="Giá trị" value={values[l.id] ?? ''} onChange={(e) => setValues({ ...values, [l.id]: e.target.value })} />}
              <TextInput label="Nhận xét dòng" value={lineNotes[l.id] ?? ''} onChange={(e) => setLineNotes({ ...lineNotes, [l.id]: e.target.value })} />
            </FormSection>
          ))}
        </>
      )}
      <TextArea label="Nhận xét chung" value={note} onChange={(e) => setNote(e.target.value)} />
    </Dialog>
  );
}

/** Khối đánh giá của bộ CA_NHAN: điểm từng bước cạnh nhau theo dòng, các lần đánh giá, cảnh báo phân bổ, nút bước đang chờ. */
export function PersonalReviewPanel({ card, me = null, onReload }: { card: KpiCardDetail; me?: Me | null; onReload: () => void }) {
  const [step, setStep] = useState<ReviewStep | null>(null);
  const [delegating, setDelegating] = useState(false);
  if (card.doiTuong !== 'CA_NHAN') return null;
  const round = card.vongDanhGia ?? 0;
  const reviews = card.danhGia ?? [];
  const scores = stepScoresByLine(reviews, round);
  const current = reviews.filter((r) => r.vong === round);
  // M20-7b (docs/53 mục 6.3): phòng nhân sự chỉ định người đánh giá thay khi bộ chưa duyệt và bước quản lý vòng này chưa ghi.
  const canDelegate = me !== null && canDo(me, 'KPI_CA_NHAN_CAU_HINH', null) && card.trangThai !== 'DA_DUYET' && !current.some((r) => r.buoc === 'QUAN_LY_DANH_GIA');
  const columns: Column<KpiLine>[] = [
    { key: 'ct', header: 'Chỉ tiêu', wide: true, render: (l) => l.tenChiTieu ?? l.maChiTieu },
    { key: 'pm', header: 'Phần mềm', numeric: true, render: (l) => formatPointText(l.diem) },
    ...REVIEW_STEPS.map((s): Column<KpiLine> => ({
      key: s,
      header: REVIEW_STEP_LABEL[s],
      numeric: true,
      render: (l) => {
        const v = scores.get(l.id)?.[s];
        return v ? <>{formatPointText(v.diem)}{v.nhanXet && <div className="ui-chu-phu">{v.nhanXet}</div>}</> : '—';
      },
    })),
  ];
  const pending = card.trangThai === 'CHO_DUYET' ? card.buocDangCho ?? null : null;
  return (
    <>
      <RegulationBanner notice={card.quyChe} />
      {(card.canhBaoPhanBo ?? []).map((w) => (
        <Notice key={w} tone="cho">{w}</Notice>
      ))}
      <Card
        title={`Đánh giá ba bước${round ? ` — vòng ${round}` : ''}`}
        actions={
          pending ? (
            <Button small onClick={() => setStep(pending)}>
              {REVIEW_STEP_LABEL[pending]}
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">
          {card.nhanVien ? `Nhân viên: ${card.nhanVien.hoTen} (${card.nhanVien.ma}). ` : ''}
          {card.quanLyTrucTiep ? `Quản lý trực tiếp: ${card.quanLyTrucTiep.hoTen ?? '—'}. ` : 'Chưa có quản lý trực tiếp. '}
          {card.nguoiChiDinhThay ? `Người đánh giá thay: ${card.nguoiChiDinhThay.hoTen ?? '—'} (${card.nguoiChiDinhThay.lyDo ?? ''}). ` : ''}
          {canDelegate && <><Button small variant="phu" onClick={() => setDelegating(true)}>{card.nguoiChiDinhThay ? 'Đổi người đánh giá thay' : 'Chỉ định người đánh giá thay'}</Button>{' '}</>}
          {card.nguoiDuyetTheoQuyTac ? `Người duyệt: ${card.nguoiDuyetTheoQuyTac.hoTen ?? '—'}. ` : ''}
          Xếp loại: <strong>{card.xepLoai ?? (card.coBangXepLoai ? '—' : 'chưa có bảng xếp loại, chỉ có điểm')}</strong>.
        </p>
        {pending && card.hanBuoc?.[pending] && <p className="ui-chu-phu">Bước đang chờ: {REVIEW_STEP_LABEL[pending]}, hạn {card.hanBuoc[pending]}.</p>}
        <DataTable caption="Điểm từng bước" columns={columns} rows={card.dong} rowKey={(l) => l.id} empty={{ title: 'Bộ chưa có dòng chỉ tiêu nào.' }} />
        {current.length > 0 && (
          <ul className="ui-danh-sach">
            {current.map((r) => (
              <li key={r.id}>
                <strong>{r.tenBuoc}</strong> — {r.nguoi.hoTen ?? 'người dùng'}, tổng {formatPointText(r.diemTong)}
                {r.thayChoLyDo ? ` (đánh giá thay: ${r.thayChoLyDo})` : ''}
                {r.nhanXet ? `: ${r.nhanXet}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {delegating && (
        <DelegateDialog
          card={card}
          onClose={() => setDelegating(false)}
          onDone={() => {
            setDelegating(false);
            onReload();
          }}
        />
      )}
      {step && (
        <StepDialog
          card={card}
          step={step}
          onClose={() => setStep(null)}
          onDone={() => {
            setStep(null);
            onReload();
          }}
        />
      )}
    </>
  );
}

/** M20-7b: phòng nhân sự chọn người đánh giá thay quản lý trực tiếp (quản lý vắng), bắt buộc lý do. Máy chủ chặn chọn chính người được đánh giá. */
function DelegateDialog({ card, onClose, onDone }: { card: KpiCardDetail; onClose: () => void; onDone: () => void }) {
  const people = useLoad(() => api.get<{ id: string; hoTen: string }[]>('/chi-tieu/ca-nhan/nguoi-danh-gia-thay'), []);
  const [nguoiId, setNguoiId] = useState(card.nguoiChiDinhThay?.id ?? '');
  const [lyDo, setLyDo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!nguoiId) return setError('Phải chọn người đánh giá thay.');
    if (!lyDo.trim()) return setError('Phải ghi lý do (ví dụ: quản lý trực tiếp nghỉ dài ngày).');
    setBusy(true);
    setError(null);
    try {
      await api.post(`/chi-tieu/bo/${card.id}/chi-dinh-quan-ly`, { nguoiId, lyDo: lyDo.trim() });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const excluded = new Set([card.quanLyTrucTiep?.id].filter(Boolean));
  return (
    <Dialog
      open
      title="Chỉ định người đánh giá thay"
      onClose={onClose}
      footer={
        <>
          {error && <Notice tone="loi">{error}</Notice>}
          <Button variant="phu" onClick={onClose}>Hủy</Button>
          <Button disabled={busy} onClick={() => void save()}>Chỉ định</Button>
        </>
      }
    >
      <p className="ui-chu-phu">Người được chỉ định ghi bước quản lý đánh giá thay quản lý trực tiếp{card.quanLyTrucTiep?.hoTen ? ` (${card.quanLyTrucTiep.hoTen})` : ''}; lần đánh giá ghi rõ là đánh giá thay kèm lý do.</p>
      <Status state={people}>
        {(list) => (
          <SelectInput label="Người đánh giá thay" value={nguoiId} onChange={(e) => setNguoiId(e.target.value)}>
            <option value="">Chọn người</option>
            {list.filter((p) => !excluded.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.hoTen}</option>)}
          </SelectInput>
        )}
      </Status>
      <TextArea label="Lý do chỉ định" value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
    </Dialog>
  );
}
