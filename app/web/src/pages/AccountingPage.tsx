// M15-4 (docs/51 mục M15.6): mục menu "Kết nối kế toán" — thẻ Hộp thư đi, Lỗi, Ánh xạ, Giao tiếp, Kỳ quản trị, Đối chiếu. Phần mềm KHÔNG
// hạch toán: chỉ xuất chứng từ kèm mã đã ánh xạ để phần mềm kế toán của 368 (sổ chính thức) nhập; giao diện không tự tính tiền, mọi số
// dư, chênh do máy chủ tính. Quyền do máy chủ quyết định (KE_TOAN_KET_NOI, KE_TOAN_ANH_XA, KY_QUAN_TRI_KHOA, KY_QUAN_TRI_MO,
// DOI_CHIEU_KE_TOAN); giao diện chỉ ẩn bớt nút. Dùng bộ thành phần chung (docs/60).
import { AlertTriangle, Download, FileUp, Lock, RefreshCw, Send, Unlock } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import {
  accountPayload,
  ACCOUNTING_TABS,
  BALANCE_KIND,
  IMPORT_ACTION,
  importSummary,
  EXCHANGE_RESULT,
  filterMappings,
  monthEnded,
  monthLabel,
  OUTBOX_STATUSES,
  outboxQuery,
  sourcePath,
  statusText,
  statusTone,
  type AccountDefaultRow,
  type AccountingTab,
  type MappingImportResult,
  type BalanceImport,
  type Candidate,
  type CauseRow,
  type ErrorGroups,
  type Exchange,
  type MappingList,
  type MappingRef,
  type MappingRow,
  type Mismatch,
  type OutboxList,
  type OutboxRow,
  type Period,
  type Reconcile,
  type ReconcileRow,
  visibleAccountingTabs,
} from '../accounting/model';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, DateInput, Dialog, EmptyState, Field, Kpi, KpiRow, Notice, PagedDataTable, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { href } from '../router';
import { chooseTab } from '../layout/tab-choice';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

const todayKey = () => new Date().toISOString().slice(0, 10);

function useProjects() {
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const list = Array.isArray(projects.data) ? projects.data : [];
  return { list, code: (id: string | null) => (id ? (list.find((p) => p.id === id)?.code ?? '') : '') };
}

function useMe() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  // Chưa tải được thông tin người dùng thì cứ hiện nút; máy chủ sẽ từ chối nếu thiếu quyền.
  return (permission: string) => !me.data || canDo(me.data, permission, null) || canDo(me.data, permission, 'BAT_KY');
}

export function AccountingPage({ tab: routeTab }: { tab: AccountingTab }) {
  // KT-VT (issue #53): người chỉ có KY_QUAN_TRI_MO (ban giám đốc mở lại kỳ) vào thẳng thẻ Kỳ quản trị, không tải chứng từ cần
  // KE_TOAN_KET_NOI. Chưa tải xong thông tin người dùng thì chưa gọi dữ liệu thẻ nào. Máy chủ vẫn kiểm quyền từng lệnh gọi.
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const visible = visibleAccountingTabs(me.data);
  const ready = me.data !== null || me.error !== null;
  const tab = ready ? chooseTab(routeTab, visible) : null;
  return (
    <section>
      <PageHeader title="Kết nối kế toán">
        <p className="ui-chu-phu">Phần mềm không hạch toán: chỉ xuất chứng từ kèm mã đã ánh xạ để phần mềm kế toán của 368 (sổ chính thức) nhập, rồi nhập lại mã hạch toán.</p>
      </PageHeader>
      {ready && tab === null && <Notice tone="cho">Bạn không có quyền xem kết nối kế toán.</Notice>}
      {tab !== null && <Tabs items={ACCOUNTING_TABS.filter(([id]) => visible.includes(id)).map(([id, label]) => ({ id, label, href: href(`ke-toan/${id}`) }))} active={tab} label="Kết nối kế toán" />}
      {tab === 'hop-thu-di' && <OutboxTab />}
      {tab === 'loi' && <ErrorsTab />}
      {tab === 'anh-xa' && <MappingsTab />}
      {tab === 'giao-tiep' && <ExchangesTab />}
      {tab === 'ky-quan-tri' && <PeriodsTab />}
      {tab === 'doi-chieu' && <ReconcileTab />}
    </section>
  );
}

// ---------------------------------------------------------------- Hộp thư đi

/** Xuất tệp rồi tải ngay tệp vừa xuất (tệp vẫn tải lại được ở thẻ Giao tiếp). */
async function exportAndDownload(body: object) {
  const x = await api.post<Exchange>('/ke-toan/xuat', body);
  await downloadFile(`/ke-toan/giao-tiep/${x.id}/tep`, x.tenTep);
  return x;
}

function ResultImport({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Exchange | null>(null);
  return (
    <div className="ui-thanh">
      <Field label="Tệp kết quả hạch toán (.xlsx)">
        <input type="file" accept=".xlsx" aria-label="Tệp kết quả hạch toán" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <ActionButton
        variant="phu"
        action={async () => {
          if (!file) throw new Error('Chọn tệp đã xuất có cột "Mã chứng từ bên kế toán" do kế toán điền.');
          const form = new FormData();
          form.append('tep', file);
          return api.upload<Exchange>('/ke-toan/nhap-ket-qua', form);
        }}
        onDone={(r) => {
          setResult(r as Exchange);
          onDone();
        }}
      >
        <FileUp size={18} aria-hidden="true" /> Nhập kết quả
      </ActionButton>
      {result && <span className="ui-chu-phu" role="status">{exchangeSummary(result)}</span>}
    </div>
  );
}

export function exchangeSummary(x: Exchange): string {
  const s = (x.tomTat ?? {}) as { ghiMa?: string[]; trung?: string[]; chenhMa?: string[]; loi?: string[] };
  if (x.chieu === 'XUAT') return `Đã xuất ${x.soChungTu} chứng từ (${x.tenTep}).`;
  const parts = [`ghi mã ${s.ghiMa?.length ?? 0}`, `trùng ${s.trung?.length ?? 0}`, `chênh mã ${s.chenhMa?.length ?? 0}`, `lỗi ${s.loi?.length ?? x.soLoi}`];
  return `Nhập kết quả: ${parts.join(', ')}.`;
}

function MismatchCard({ code, onChanged }: { code: (id: string | null) => string; onChanged: () => void }) {
  const list = useLoad(() => api.get<{ ghiChu: string; muc: Mismatch[] }>('/ke-toan/chenh-ma'), []);
  const [resolving, setResolving] = useState<Mismatch | null>(null);
  const rows = list.data?.muc ?? [];
  if (!list.data || rows.length === 0) return null;
  const columns: Column<Mismatch>[] = [
    { key: 'khoa', header: 'Khóa nghiệp vụ', render: (m) => <span className="ui-giu-dong">{m.khoaNghiepVu}</span> },
    { key: 'duAn', header: 'Dự án', render: (m) => code(m.duAnId) },
    { key: 'hienTai', header: 'Mã đang ghi', render: (m) => m.maHienTai ?? '—' },
    { key: 'nhapVe', header: 'Mã nhập về', render: (m) => m.maNhapVe },
    { key: 'luc', header: 'Lúc', render: (m) => formatDate(m.luc) },
    { key: 'xuLy', header: 'Xử lý', render: (m) => <Button small variant="phu" onClick={() => setResolving(m)}>Chọn mã đúng</Button> },
  ];
  return (
    <Card title="Chênh mã cần xử lý" tone="cho">
      <p className="ui-chu-phu">{list.data.ghiChu}</p>
      <DataTable caption="Chênh mã" columns={columns} rows={rows} rowKey={(m) => m.id} />
      {resolving && (
        <ResolveDialog
          item={resolving}
          onClose={() => setResolving(null)}
          onDone={() => {
            setResolving(null);
            list.reload();
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

function ResolveDialog({ item, onClose, onDone }: { item: Mismatch; onClose: () => void; onDone: () => void }) {
  const [choice, setChoice] = useState<'HIEN_TAI' | 'NHAP_VE'>('HIEN_TAI');
  const [note, setNote] = useState('');
  return (
    <Dialog
      open
      title={`Chênh mã — ${item.khoaNghiepVu}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <ActionButton
            action={async () => {
              if (!note.trim()) throw new Error('Phải ghi cách đã xử lý.');
              return api.post(`/ke-toan/chenh-ma/${item.id}/xu-ly`, { dungMa: choice, ghiChu: note.trim() });
            }}
            onDone={onDone}
          >
            Lưu
          </ActionButton>
        </>
      }
    >
      <SelectInput label="Mã đúng" value={choice} onChange={(e) => setChoice(e.target.value as 'HIEN_TAI' | 'NHAP_VE')}>
        <option value="HIEN_TAI">Giữ mã đang ghi ({item.maHienTai ?? 'trống'})</option>
        <option value="NHAP_VE">Lấy mã nhập về ({item.maNhapVe})</option>
      </SelectInput>
      <TextArea label="Cách đã xử lý" required value={note} onChange={(e) => setNote(e.target.value)} hint="Ví dụ: đã đối chiếu bên phần mềm kế toán, bút toán đúng là …" />
    </Dialog>
  );
}

function OutboxTab() {
  const can = useMe();
  const projects = useProjects();
  const [filters, setFilters] = useState({ trangThai: '', loai: '', duAnId: '', thang: '' });
  const [message, setMessage] = useState<string | null>(null);
  const query = outboxQuery(filters);
  const list = useLoad(() => api.get<OutboxList>(`/ke-toan/hop-thu-di${query}`), [query]);
  const set = (change: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...change }));
  const canWork = can('KE_TOAN_KET_NOI');
  const columns: Column<OutboxRow>[] = [
    { key: 'ngay', header: 'Ngày', render: (r) => <span className="ui-giu-dong">{formatDate(r.ngay)}</span> },
    { key: 'so', header: 'Số', render: (r) => r.so },
    { key: 'loai', header: 'Loại', render: (r) => r.tenLoai },
    { key: 'duAn', header: 'Dự án', render: (r) => projects.code(r.duAnId) },
    { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge tone={statusTone(r.trangThai)}>{statusText(r.trangThai)}</StatusBadge> },
    { key: 'ma', header: 'Mã hạch toán', render: (r) => r.maHachToan ?? '—' },
    { key: 'lan', header: 'Lần thay đổi', numeric: true, render: (r) => r.lanThayDoi },
    { key: 'xuat', header: 'Số lần xuất', numeric: true, render: (r) => r.soLanXuat },
    {
      key: 'goc',
      header: 'Chứng từ gốc',
      render: (r) => {
        const path = sourcePath(r.loai, r.chungTuGocId, r.duAnId);
        return path ? <a href={href(path)} aria-label={`Mở chứng từ gốc ${r.so}`}>Mở</a> : null;
      },
    },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (r) =>
        canWork && r.trangThai === 'CAN_HUY' ? (
          <ActionButton small variant="phu" action={() => api.post(`/ke-toan/hop-thu-di/${r.id}/da-huy`, {})} onDone={list.reload} confirm={`Xác nhận đã hủy bút toán của chứng từ ${r.so} bên phần mềm kế toán?`}>
            Đã hủy bên kế toán
          </ActionButton>
        ) : canWork && ['DA_XUAT', 'DA_HACH_TOAN'].includes(r.trangThai) ? (
          <ActionButton small variant="chu" action={() => exportAndDownload({ ids: [r.id] })} onDone={list.reload}>
            Xuất lại
          </ActionButton>
        ) : null,
    },
  ];
  return (
    <>
      <Status state={list}>
        {(d) => (
          <>
            <KpiRow>
              <Kpi label="Chờ xuất" value={d.dem.CHO_XUAT} tone="tin" icon={<Send />} />
              <Kpi label="Lỗi ánh xạ" value={d.dem.LOI} tone={d.dem.LOI ? 'loi' : 'nhap'} icon={<AlertTriangle />} note={d.dem.LOI ? <a href={href('ke-toan/loi')}>Xem nhóm lỗi</a> : undefined} />
              <Kpi label="Đã xuất, chưa hạch toán" value={d.dem.DA_XUAT} tone="cho" />
              <Kpi label="Cần hủy bên kế toán" value={d.dem.CAN_HUY} tone={d.dem.CAN_HUY ? 'cho' : 'nhap'} />
            </KpiRow>
            <Card
              title="Chứng từ xuất sang kế toán"
              actions={
                canWork ? (
                  <>
                    <ActionButton action={() => exportAndDownload(filters.duAnId ? { duAnId: filters.duAnId } : {})} onDone={(x) => { setMessage(exchangeSummary(x as Exchange)); list.reload(); }}>
                      <Download size={18} aria-hidden="true" /> Xuất tệp
                    </ActionButton>
                    <ActionButton variant="phu" action={() => api.post<{ thanhChoXuat?: number }>('/ke-toan/hop-thu-di/kiem-lai', filters.duAnId ? { duAnId: filters.duAnId } : {})} onDone={() => { setMessage('Đã kiểm lại ánh xạ của các chứng từ chưa xuất.'); list.reload(); }}>
                      <RefreshCw size={18} aria-hidden="true" /> Kiểm lại
                    </ActionButton>
                  </>
                ) : undefined
              }
            >
              <p className="ui-chu-phu">"Xuất tệp" gồm mọi chứng từ chờ xuất và cần hủy{filters.duAnId ? ' của dự án đang lọc' : ''}. Xuất lại cùng chứng từ thì cùng khóa nghiệp vụ, phần mềm kế toán không ghi trùng.</p>
              {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
              <div className="ui-luoi-o">
                <SelectInput label="Loại chứng từ" value={filters.loai} onChange={(e) => set({ loai: e.target.value })}>
                  <option value="">Tất cả</option>
                  {d.cacLoai.map((k) => (
                    <option key={k.loai} value={k.loai}>
                      {k.ten}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Trạng thái" value={filters.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
                  <option value="">Tất cả</option>
                  {OUTBOX_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {statusText(s)}
                    </option>
                  ))}
                </SelectInput>
                <SelectInput label="Dự án" value={filters.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
                  <option value="">Tất cả</option>
                  {projects.list.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} – {p.name}
                    </option>
                  ))}
                </SelectInput>
                <TextInput label="Tháng" type="month" value={filters.thang} onChange={(e) => set({ thang: e.target.value })} />
              </div>
              {canWork && <ResultImport onDone={list.reload} />}
              <PagedDataTable caption="Hộp thư đi" columns={columns} rows={d.muc} rowKey={(r) => r.id} resetKey={query} rowTone={(r) => (r.trangThai === 'LOI' ? 'loi' : r.trangThai === 'CAN_HUY' ? 'cho' : undefined)} empty={{ title: 'Không có chứng từ nào', hint: 'Chứng từ đủ điều kiện (hóa đơn, thu chi, phiếu kho đã ghi sổ, kỳ thầu phụ đã chốt, chi phí ghi tay…) tự vào đây.' }} />
            </Card>
          </>
        )}
      </Status>
      {canWork && <MismatchCard code={projects.code} onChanged={list.reload} />}
    </>
  );
}

// ---------------------------------------------------------------- Lỗi

function ErrorsTab() {
  const can = useMe();
  const groups = useLoad(() => api.get<ErrorGroups>('/ke-toan/hop-thu-di/loi'), []);
  const [fixing, setFixing] = useState<MappingRef | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canMap = can('KE_TOAN_ANH_XA');
  return (
    <Status state={groups}>
      {(d) =>
        d.tong === 0 ? (
          <EmptyState title="Không có chứng từ lỗi" hint="Mọi chứng từ đã đủ mã ánh xạ sang mã bên kế toán." />
        ) : (
          <>
            <Card
              title={`${d.tong} chứng từ đang lỗi, ${d.nhom.length} nguyên nhân`}
              actions={
                can('KE_TOAN_KET_NOI') ? (
                  <ActionButton variant="phu" action={() => api.post('/ke-toan/hop-thu-di/kiem-lai', {})} onDone={() => { setMessage('Đã kiểm lại: chứng từ đủ mã đã về "Chờ xuất".'); groups.reload(); }}>
                    <RefreshCw size={18} aria-hidden="true" /> Kiểm lại
                  </ActionButton>
                ) : undefined
              }
            >
              <p className="ui-chu-phu">Nghiệp vụ gốc vẫn đã ghi thành công; chỉ là chưa xuất được sang kế toán. Bổ sung ánh xạ rồi bấm "Kiểm lại".</p>
              {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
            </Card>
            {d.nhom.map((g) => (
              <Card
                key={g.loi}
                title={g.loi}
                tone="loi"
                actions={
                  g.anhXa && canMap ? (
                    <Button small onClick={() => setFixing(g.anhXa)}>
                      Sửa ánh xạ
                    </Button>
                  ) : undefined
                }
              >
                <p className="ui-chu-phu">{g.chungTu.length} chứng từ vướng</p>
                <ul className="ui-danh-sach-gon">
                  {g.chungTu.slice(0, 20).map((c) => (
                    <li key={c.id}>
                      {c.tenLoai} {c.so} · {formatDate(c.ngay)}
                    </li>
                  ))}
                  {g.chungTu.length > 20 && <li>… và {g.chungTu.length - 20} chứng từ khác</li>}
                </ul>
              </Card>
            ))}
            {fixing && (
              <MappingDialog
                preset={fixing}
                onClose={() => setFixing(null)}
                onDone={async () => {
                  setFixing(null);
                  try {
                    await api.post('/ke-toan/hop-thu-di/kiem-lai', {});
                    setMessage('Đã thêm ánh xạ và kiểm lại các chứng từ lỗi.');
                  } catch (e) {
                    setMessage(`Đã thêm ánh xạ. ${errorText(e)}`);
                  }
                  groups.reload();
                }}
              />
            )}
          </>
        )
      }
    </Status>
  );
}

// ---------------------------------------------------------------- Ánh xạ

const MAPPING_KIND_NAMES: Record<string, string> = {
  DOI_TUONG: 'Đối tượng (đối tác)',
  CONG_TRINH: 'Công trình (dự án)',
  KHOAN_MUC: 'Khoản mục chi phí',
  VAT_TU: 'Vật tư',
  KHO: 'Kho',
  LOAI_CHUNG_TU: 'Loại chứng từ',
  DON_VI: 'Đơn vị (bộ phận)',
  THANH_PHAN_LUONG: 'Thành phần lương',
};

/** Thêm ánh xạ (có sẵn mã nội bộ khi mở từ thẻ Lỗi) hoặc sửa mã bên kế toán của một dòng đang có. */
function MappingDialog({ preset, editing, onClose, onDone }: { preset?: MappingRef; editing?: MappingRow; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState(editing?.loai ?? preset?.loai ?? 'DOI_TUONG');
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<{ maNoiBo: string; ten: string } | null>(editing ? { maNoiBo: editing.maNoiBo, ten: editing.tenNoiBo ?? editing.maNoiBo } : preset ? { maNoiBo: preset.maNoiBo, ten: preset.ten } : null);
  const [code, setCode] = useState(editing?.maKeToan ?? '');
  const [name, setName] = useState(editing?.tenKeToan ?? '');
  const [from, setFrom] = useState(editing?.hieuLucTu ?? '2000-01-01');
  const fixed = Boolean(editing || preset);
  const candidates = useLoad(() => (fixed ? Promise.resolve([] as Candidate[]) : api.get<Candidate[]>(`/ke-toan/anh-xa/ung-vien?loai=${kind}&q=${encodeURIComponent(term)}`)), [fixed, kind, term]);
  const save = async () => {
    if (!picked) throw new Error('Chọn mã nội bộ cần ánh xạ.');
    if (!code.trim()) throw new Error('Phải ghi mã bên kế toán.');
    if (editing) return api.put(`/ke-toan/anh-xa/${editing.id}`, { maKeToan: code.trim(), tenKeToan: name.trim() || null });
    return api.post('/ke-toan/anh-xa', { loai: kind, maNoiBo: picked.maNoiBo, maKeToan: code.trim(), tenKeToan: name.trim() || null, hieuLucTu: from });
  };
  return (
    <Dialog
      open
      title={editing ? 'Sửa mã bên kế toán' : 'Thêm ánh xạ'}
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <ActionButton action={save} onDone={onDone}>
            Lưu ánh xạ
          </ActionButton>
        </>
      }
    >
      {fixed ? (
        <p>
          <strong>{MAPPING_KIND_NAMES[kind] ?? kind}:</strong> {picked?.ten}
        </p>
      ) : (
        <>
          <div className="ui-luoi-o">
            <SelectInput label="Loại" value={kind} onChange={(e) => { setKind(e.target.value); setPicked(null); }}>
              {Object.entries(MAPPING_KIND_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </SelectInput>
            <TextInput label="Tìm theo mã hoặc tên" value={term} onChange={(e) => setTerm(e.target.value)} />
          </div>
          <SelectInput label="Mã nội bộ" required value={picked?.maNoiBo ?? ''} onChange={(e) => { const c = (candidates.data ?? []).find((x) => x.maNoiBo === e.target.value); setPicked(c ? { maNoiBo: c.maNoiBo, ten: c.ten } : null); }}>
            <option value="">— Chọn —</option>
            {(candidates.data ?? []).map((c) => (
              <option key={c.maNoiBo} value={c.maNoiBo}>
                {c.ten}
                {c.maKeToan ? ` (đang là ${c.maKeToan})` : ''}
              </option>
            ))}
          </SelectInput>
        </>
      )}
      <div className="ui-luoi-o">
        <TextInput label="Mã bên kế toán" required value={code} onChange={(e) => setCode(e.target.value)} />
        <TextInput label="Tên bên kế toán" value={name} onChange={(e) => setName(e.target.value)} />
        {!editing && <DateInput label="Hiệu lực từ" required value={from} onChange={(e) => setFrom(e.target.value)} hint="Đổi mã từ một ngày: thêm dòng mới với ngày hiệu lực mới; chứng từ đã xuất giữ mã đã gửi." />}
      </div>
    </Dialog>
  );
}

/** M15-4b: nhập ánh xạ từ Excel — xem trước (thêm, sửa, giữ nguyên từng dòng) rồi mới ghi; lỗi ở dòng nào thì không ghi dòng nào. */
function MappingImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (r: MappingImportResult) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<MappingImportResult | null>(null);
  const send = async (onlyPreview: boolean) => {
    if (!file) throw new Error('Chọn tệp ánh xạ (.xlsx) theo tệp mẫu.');
    const form = new FormData();
    form.append('tep', file);
    if (onlyPreview) form.append('xemTruoc', '1');
    return api.upload<MappingImportResult>('/ke-toan/anh-xa/nhap', form);
  };
  const columns: Column<MappingImportResult['dong'][number]>[] = [
    { key: 'dong', header: 'Dòng', numeric: true, render: (r) => r.dong },
    { key: 'loai', header: 'Loại', render: (r) => r.tenLoai },
    { key: 'noiBo', header: 'Trong phần mềm', wide: true, render: (r) => r.tenNoiBo },
    { key: 'ma', header: 'Mã bên kế toán', render: (r) => (r.viec === 'SUA' && r.maCu ? `${r.maCu} → ${r.maKeToan}` : r.maKeToan) },
    { key: 'tu', header: 'Hiệu lực từ', render: (r) => formatDate(r.hieuLucTu) },
    { key: 'viec', header: 'Việc', render: (r) => <StatusBadge tone={IMPORT_ACTION[r.viec].tone}>{IMPORT_ACTION[r.viec].text}</StatusBadge> },
  ];
  return (
    <Dialog
      open
      title="Nhập ánh xạ từ Excel"
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <ActionButton variant="phu" action={() => send(true)} onDone={(r) => setPreview(r as MappingImportResult)}>
            Xem trước
          </ActionButton>
          {preview && (
            <ActionButton action={() => send(false)} onDone={(r) => onDone(r as MappingImportResult)}>
              Ghi ánh xạ
            </ActionButton>
          )}
        </>
      }
    >
      <p className="ui-chu-phu">Mã nội bộ ghi theo mã trong phần mềm (mã đối tác, dự án, vật tư, kho, khoản mục, loại chứng từ). Cùng mã và cùng ngày hiệu lực đã có thì sửa mã bên kế toán; ngày khác thì thêm dòng mới. Hiệu lực từ để trống là từ 01/01/2000.</p>
      <div className="ui-thanh">
        <Field label="Tệp ánh xạ (.xlsx)">
          <input type="file" accept=".xlsx" aria-label="Tệp ánh xạ" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
        </Field>
        <ActionButton small variant="chu" action={() => downloadFile('/ke-toan/anh-xa/mau', 'mau-anh-xa-ke-toan.xlsx')}>
          Tải tệp mẫu
        </ActionButton>
      </div>
      {preview && (
        <>
          <p role="status">Xem trước: {importSummary(preview.tong)}.</p>
          <DataTable caption="Xem trước ánh xạ" columns={columns} rows={preview.dong} rowKey={(r) => String(r.dong)} />
        </>
      )}
    </Dialog>
  );
}

/** M15-4b: tài khoản kế toán mặc định theo loại chứng từ — phần mềm không đặt sẵn tài khoản nào (chế độ kế toán do 368 chọn). */
function AccountDefaultsCard({ canEdit }: { canEdit: boolean }) {
  const data = useLoad(() => api.get<{ ghiChu: string; muc: AccountDefaultRow[] }>('/ke-toan/tai-khoan-mac-dinh'), []);
  const [edited, setEdited] = useState<AccountDefaultRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const rows = edited ?? data.data?.muc ?? [];
  const set = (loai: string, field: 'no' | 'co' | 'thue', value: string) => setEdited(rows.map((r) => (r.loai === loai ? { ...r, [field]: value } : r)));
  const cell = (r: AccountDefaultRow, field: 'no' | 'co' | 'thue', label: string) =>
    canEdit ? <input aria-label={`${label} — ${r.tenLoai}`} value={r[field] ?? ''} onChange={(e) => set(r.loai, field, e.target.value)} /> : (r[field] ?? '—');
  const columns: Column<AccountDefaultRow>[] = [
    { key: 'loai', header: 'Loại chứng từ', wide: true, render: (r) => r.tenLoai },
    { key: 'no', header: 'Tài khoản nợ', render: (r) => cell(r, 'no', 'Tài khoản nợ') },
    { key: 'co', header: 'Tài khoản có', render: (r) => cell(r, 'co', 'Tài khoản có') },
    { key: 'thue', header: 'Tài khoản thuế', render: (r) => cell(r, 'thue', 'Tài khoản thuế') },
  ];
  return (
    <Status state={data}>
      {(d) => (
        <Card
          title="Tài khoản mặc định theo loại chứng từ"
          actions={
            canEdit ? (
              <ActionButton
                action={async () => {
                  const payload = accountPayload(d.muc, rows);
                  if (!Object.keys(payload).length) throw new Error('Chưa đổi ô nào.');
                  return api.put('/ke-toan/tai-khoan-mac-dinh', payload);
                }}
                onDone={() => { setEdited(null); setMessage('Đã lưu tài khoản mặc định.'); data.reload(); }}
              >
                Lưu tài khoản
              </ActionButton>
            ) : undefined
          }
        >
          <p className="ui-chu-phu">{d.ghiChu}</p>
          {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
          <DataTable caption="Tài khoản mặc định" columns={columns} rows={rows} rowKey={(r) => r.loai} />
        </Card>
      )}
    </Status>
  );
}

function MappingsTab() {
  const can = useMe();
  const list = useLoad(() => api.get<MappingList>('/ke-toan/anh-xa'), []);
  const [kind, setKind] = useState('');
  const [term, setTerm] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<MappingRow | null>(null);
  const canEdit = can('KE_TOAN_ANH_XA');
  const columns: Column<MappingRow>[] = [
    { key: 'loai', header: 'Loại', render: (r) => MAPPING_KIND_NAMES[r.loai] ?? r.loai },
    { key: 'noiBo', header: 'Trong phần mềm', wide: true, render: (r) => r.tenNoiBo ?? r.maNoiBo },
    { key: 'ma', header: 'Mã bên kế toán', render: (r) => <span className="ui-giu-dong">{r.maKeToan}</span> },
    { key: 'ten', header: 'Tên bên kế toán', render: (r) => r.tenKeToan ?? '' },
    { key: 'tu', header: 'Hiệu lực từ', render: (r) => formatDate(r.hieuLucTu) },
    { key: 'sua', header: 'Sửa', render: (r) => (canEdit ? <Button small variant="chu" onClick={() => setEditing(r)}>Sửa</Button> : null) },
  ];
  return (
    <Status state={list}>
      {(d) => (
        <>
        <Card
          title="Bảng ánh xạ sang mã bên kế toán"
          actions={
            canEdit ? (
              <>
                <Button onClick={() => setAdding(true)}>Thêm ánh xạ</Button>
                <Button variant="phu" onClick={() => setImporting(true)}>
                  <FileUp size={18} aria-hidden="true" /> Nhập từ Excel
                </Button>
              </>
            ) : undefined
          }
        >
          <p className="ui-chu-phu">{d.ghiChu}</p>
          {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
          <div className="ui-luoi-o">
            <SelectInput label="Loại" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Tất cả</option>
              {d.cacLoai.map((k) => (
                <option key={k.loai} value={k.loai}>
                  {k.ten}
                </option>
              ))}
            </SelectInput>
            <TextInput label="Tìm" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Mã, tên trong phần mềm hoặc bên kế toán" />
          </div>
          <PagedDataTable caption="Ánh xạ" columns={columns} rows={filterMappings(d.muc, kind, term)} rowKey={(r) => r.id} resetKey={`${kind}|${term}`} empty={{ title: 'Chưa có ánh xạ nào', hint: 'Thêm ánh xạ, hoặc bấm "Sửa ánh xạ" ở thẻ Lỗi khi chứng từ báo thiếu mã.' }} />
          {(adding || editing) && (
            <MappingDialog
              editing={editing ?? undefined}
              onClose={() => { setAdding(false); setEditing(null); }}
              onDone={() => { setAdding(false); setEditing(null); list.reload(); }}
            />
          )}
          {importing && (
            <MappingImportDialog
              onClose={() => setImporting(false)}
              onDone={(r) => { setImporting(false); setMessage(`Đã nhập ánh xạ: ${importSummary(r.tong)}. Bấm "Kiểm lại" ở thẻ Lỗi để chứng từ đủ mã về "Chờ xuất".`); list.reload(); }}
            />
          )}
        </Card>
        <AccountDefaultsCard canEdit={canEdit} />
        </>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Giao tiếp

function ExchangesTab() {
  const list = useLoad(() => api.get<{ boKetNoi: string; muc: Exchange[] }>('/ke-toan/giao-tiep'), []);
  const columns: Column<Exchange>[] = [
    { key: 'luc', header: 'Lúc', render: (x) => <span className="ui-giu-dong">{new Date(x.luc).toLocaleString('vi-VN')}</span> },
    { key: 'chieu', header: 'Chiều', render: (x) => (x.chieu === 'XUAT' ? 'Xuất' : 'Nhập kết quả') },
    { key: 'tep', header: 'Tệp', wide: true, render: (x) => x.tenTep },
    { key: 'so', header: 'Số chứng từ', numeric: true, render: (x) => x.soChungTu },
    { key: 'ketQua', header: 'Kết quả', render: (x) => <StatusBadge tone={EXCHANGE_RESULT[x.ketQua]?.tone ?? 'nhap'}>{EXCHANGE_RESULT[x.ketQua]?.text ?? x.ketQua}{x.soLoi ? ` (${x.soLoi} lỗi)` : ''}</StatusBadge> },
    { key: 'phatLai', header: 'Ghi chú', render: (x) => (x.phatLaiCua ? 'Phát lại' : '') },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (x) => (
        <span className="ui-thanh">
          <ActionButton small variant="chu" action={() => downloadFile(`/ke-toan/giao-tiep/${x.id}/tep`, x.tenTep)}>
            Tải tệp
          </ActionButton>
          {x.ketQua !== 'THANH_CONG' && (
            <ActionButton small variant="phu" action={() => api.post(`/ke-toan/giao-tiep/${x.id}/phat-lai`, {})} onDone={list.reload} confirm="Phát lại đúng tệp của lần này? Không sinh bản ghi trùng.">
              Phát lại
            </ActionButton>
          )}
        </span>
      ),
    },
  ];
  return (
    <Status state={list}>
      {(d) => (
        <Card title="Nhật ký giao tiếp">
          <p className="ui-chu-phu">Bộ kết nối đang dùng: {d.boKetNoi}. Nhật ký chỉ ghi tên tệp, mã băm, số chứng từ, lỗi — không chứa khóa, mật khẩu.</p>
          <PagedDataTable caption="Giao tiếp" columns={columns} rows={d.muc} rowKey={(x) => x.id} rowTone={(x) => (x.ketQua === 'LOI' ? 'loi' : x.ketQua === 'CO_LOI' ? 'cho' : undefined)} empty={{ title: 'Chưa có lần xuất, nhập nào' }} />
        </Card>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Kỳ quản trị

function PeriodsTab() {
  const can = useMe();
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [reopening, setReopening] = useState<Period | null>(null);
  const list = useLoad(() => api.get<{ nam: number; thang: Period[] }>(`/ke-toan/ky-quan-tri?nam=${year}`), [year]);
  const today = todayKey();
  return (
    <Card
      title={`Kỳ quản trị năm ${year}`}
      actions={
        <span className="ui-thanh">
          <Button small variant="phu" onClick={() => setYear((y) => y - 1)}>
            Năm trước
          </Button>
          <Button small variant="phu" onClick={() => setYear((y) => y + 1)}>
            Năm sau
          </Button>
        </span>
      }
    >
      <p className="ui-chu-phu">Tháng đã khóa thì không ghi, sửa, chốt, hủy chứng từ tiền có ngày trong tháng đó (thanh toán, thu chi, hóa đơn, kho, chi phí, chấm công). Mở lại phải ghi lý do; mọi lần khóa, mở đều có nhật ký.</p>
      <Status state={list}>
        {(d) => (
          <div className="ui-luoi-thang" role="list" aria-label={`Lịch kỳ quản trị năm ${d.nam}`}>
            {d.thang.map((p) => (
              <div key={p.thang} role="listitem" className={`ui-o-thang${p.trangThai === 'KHOA' ? ' ui-o-thang-khoa' : ''}`}>
                <strong>{monthLabel(p.thang)}</strong>
                <StatusBadge tone={p.trangThai === 'KHOA' ? 'cho' : 'dat'}>{p.trangThai === 'KHOA' ? 'Đã khóa' : 'Đang mở'}</StatusBadge>
                {p.trangThai === 'MO' && p.lyDoMoLai && <span className="ui-chu-phu">Mở lại: {p.lyDoMoLai}</span>}
                {p.trangThai === 'MO' && can('KY_QUAN_TRI_KHOA') && monthEnded(p.thang, today) && (
                  <ActionButton small variant="phu" action={() => api.post(`/ke-toan/ky-quan-tri/${p.thang}/khoa`, {})} onDone={list.reload} confirm={`Khóa ${monthLabel(p.thang)}? Sau khi khóa không ghi, sửa chứng từ tiền của tháng này được nữa.`}>
                    <Lock size={16} aria-hidden="true" /> Khóa
                  </ActionButton>
                )}
                {p.trangThai === 'KHOA' && can('KY_QUAN_TRI_MO') && (
                  <Button small variant="chu" onClick={() => setReopening(p)}>
                    <Unlock size={16} aria-hidden="true" /> Mở lại
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Status>
      {reopening && (
        <ReopenDialog
          period={reopening}
          onClose={() => setReopening(null)}
          onDone={() => {
            setReopening(null);
            list.reload();
          }}
        />
      )}
    </Card>
  );
}

function ReopenDialog({ period, onClose, onDone }: { period: Period; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open
      title={`Mở lại ${monthLabel(period.thang)}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <ActionButton
            action={async () => {
              if (!reason.trim()) throw new Error('Phải ghi lý do mở lại kỳ.');
              return api.post(`/ke-toan/ky-quan-tri/${period.thang}/mo-lai`, { lyDo: reason.trim() });
            }}
            onDone={onDone}
          >
            Mở lại
          </ActionButton>
        </>
      }
    >
      <TextArea label="Lý do mở lại" required value={reason} onChange={(e) => setReason(e.target.value)} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- Đối chiếu

function BalanceUpload({ onDone }: { onDone: (id: string) => void }) {
  const [date, setDate] = useState(todayKey());
  const [kind, setKind] = useState<BalanceImport['loai']>('CONG_NO_PHAI_THU');
  const [file, setFile] = useState<File | null>(null);
  return (
    <Card
      title="Nhập tệp số dư từ kế toán"
      actions={
        <ActionButton small variant="chu" action={() => downloadFile('/ke-toan/so-du/mau', 'mau-so-du-cong-no.xlsx')}>
          Tải tệp mẫu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <DateInput label="Ngày số dư" required value={date} onChange={(e) => setDate(e.target.value)} />
        <SelectInput label="Loại" value={kind} onChange={(e) => setKind(e.target.value as BalanceImport['loai'])}>
          {Object.entries(BALANCE_KIND).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SelectInput>
        <Field label="Tệp số dư (.xlsx)">
          <input type="file" accept=".xlsx" aria-label="Tệp số dư" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <ActionButton
        action={async () => {
          if (!file) throw new Error('Chọn tệp số dư xuất từ phần mềm kế toán.');
          const form = new FormData();
          form.append('tep', file);
          form.append('ngay', date);
          form.append('loai', kind);
          return api.upload<{ id: string }>('/ke-toan/so-du', form);
        }}
        onDone={(r) => onDone((r as { id: string }).id)}
      >
        <FileUp size={18} aria-hidden="true" /> Nhập và đối chiếu
      </ActionButton>
      <p className="ui-chu-phu">Tệp có lỗi ở dòng nào thì không ghi dòng nào. Phần mềm không tự điều chỉnh số nào.</p>
    </Card>
  );
}

function CauseList({ title, rows }: { title: string; rows: CauseRow[] }) {
  if (!rows.length) return null;
  return (
    <div>
      <strong>{title}</strong>
      <ul className="ui-danh-sach-gon">
        {rows.map((c) => (
          <li key={c.id}>
            {statusText(c.trangThai)} · {c.so} · {formatDate(c.ngay)}
            {c.soTien ? ` · ${formatMoney(c.soTien)} đ` : ''}
            {c.maNhapVe ? ` · mã đang ghi ${c.maHienTai ?? 'trống'}, nhập về ${c.maNhapVe}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

const partnerText = (r: ReconcileRow) => r.doiTac.map((p) => [p.ma, p.ten].filter(Boolean).join(' – ')).join('; ') || '—';

function ReconcileView({ id, code }: { id: string; code: (id: string | null) => string }) {
  const data = useLoad(() => api.get<Reconcile>(`/ke-toan/so-du/${id}/doi-chieu`), [id]);
  const columns: Column<ReconcileRow>[] = [
    { key: 'ma', header: 'Mã đối tượng', render: (r) => r.maDoiTuong ?? '—' },
    { key: 'doiTac', header: 'Đối tác trong phần mềm', wide: true, render: partnerText },
    { key: 'ct', header: 'Công trình', render: (r) => r.maCongTrinh ?? code(r.duAnId) },
    { key: 'kt', header: 'Số dư kế toán', numeric: true, render: (r) => formatMoney(r.soDuKeToan) },
    { key: 'pm', header: 'Số dư phần mềm', numeric: true, render: (r) => formatMoney(r.soDuPhanMem) },
    { key: 'chenh', header: 'Chênh', numeric: true, render: (r) => formatMoney(r.chenh) },
    {
      key: 'nguyenNhan',
      header: 'Có thể do',
      wide: true,
      render: (r) => (
        <>
          {r.ghiChu && <p>{r.ghiChu}</p>}
          {r.chungTu && (
            <>
              <CauseList title="Chưa xuất" rows={r.chungTu.chuaXuat} />
              <CauseList title="Đã xuất, chưa hạch toán" rows={r.chungTu.daXuatChuaHachToan} />
              <CauseList title="Chênh mã" rows={r.chungTu.chenhMa} />
            </>
          )}
        </>
      ),
    },
  ];
  return (
    <Status state={data}>
      {(d) => (
        <Card title={`${BALANCE_KIND[d.loai]} ngày ${formatDate(d.ngay)} — ${d.tenTep}`}>
          <KpiRow>
            <Kpi label="Tổng số dư kế toán" value={`${formatMoney(d.tong.soDuKeToan)} đ`} />
            <Kpi label="Tổng số dư phần mềm" value={`${formatMoney(d.tong.soDuPhanMem)} đ`} />
            <Kpi label="Dòng chênh" value={`${d.tong.soDongChenh}/${d.tong.soDong}`} tone={d.tong.soDongChenh ? 'cho' : 'dat'} />
          </KpiRow>
          <p className="ui-chu-phu">{d.ghiChu}</p>
          <DataTable caption="Dòng chênh theo đối tượng" columns={columns} rows={d.chenh} rowKey={(r, i) => `${r.maDoiTuong ?? ''}|${r.maCongTrinh ?? ''}|${i}`} rowTone={() => 'cho'} empty={{ title: 'Không có dòng chênh', hint: 'Số dư kế toán khớp số dư phần mềm ở mọi đối tượng.' }} />
          {d.khop.length > 0 && <p className="ui-chu-phu">{d.khop.length} đối tượng khớp.</p>}
        </Card>
      )}
    </Status>
  );
}

function ReconcileTab() {
  const can = useMe();
  const projects = useProjects();
  const imports = useLoad(() => api.get<BalanceImport[]>('/ke-toan/so-du'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const columns: Column<BalanceImport>[] = [
    { key: 'ngay', header: 'Ngày số dư', render: (r) => formatDate(r.ngay) },
    { key: 'loai', header: 'Loại', render: (r) => BALANCE_KIND[r.loai] },
    { key: 'tep', header: 'Tệp', wide: true, render: (r) => r.tenTep },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'xem', header: 'Đối chiếu', render: (r) => <Button small variant={selected === r.id ? 'chinh' : 'phu'} onClick={() => setSelected(r.id)}>Xem</Button> },
  ];
  return (
    <>
      {can('DOI_CHIEU_KE_TOAN') && (
        <BalanceUpload
          onDone={(id) => {
            imports.reload();
            setSelected(id);
          }}
        />
      )}
      <Status state={imports}>
        {(rows) => (
          <Card title="Các lần nhập số dư">
            <DataTable caption="Lần nhập số dư" columns={columns} rows={Array.isArray(rows) ? rows : []} rowKey={(r) => r.id} empty={{ title: 'Chưa nhập tệp số dư nào' }} />
          </Card>
        )}
      </Status>
      {selected && <ReconcileView id={selected} code={projects.code} />}
    </>
  );
}
