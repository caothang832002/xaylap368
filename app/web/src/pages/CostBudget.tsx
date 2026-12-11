// M12-7b (docs/48 mục 4.7, 6.4): thẻ DỰ TOÁN của màn hình Chi phí — danh sách phiên bản, lập phiên bản (bản điều chỉnh phải có lý do,
// mặc định chép dòng của bản đã duyệt mới nhất), mở một phiên bản để xem dòng; bản nháp thì sửa dòng (ghi lại cả bảng), nhập Excel
// (đọc thử rồi mới ghi), khởi tạo từ BOQ hợp đồng nhận thầu, hủy; trình duyệt, duyệt, trả lại.
// Mọi kiểm tra và con số do máy chủ quyết (M12-5); giao diện chỉ kiểm nhanh trước khi gửi. Nút chỉ ẩn bớt theo quyền.
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Download, FileSpreadsheet, Plus, Trash2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { ActionButton, errorText, Status, useLoad, usePermission } from '../components/common';
import { Button, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, Notice, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import {
  BUDGET_STATUS, draftTotal, percentToBp, toBudgetLinesPayload, toLineDraft,
  type BudgetDetail, type BudgetHeader, type BudgetImportResult, type BudgetLineDraft, type BudgetLineRow, type BudgetList, type CostCodeRow,
} from '../cost/model';
import { flattenWbs, type WbsNode } from '../diary/model';
import { formatDate, formatMoney } from '../format';
import { EstimateFlagNote } from '../stock/PriceFlag';

const todayIso = () => new Date().toISOString().slice(0, 10);
const money = (v: string | null) => (v === null ? 'không được xem' : formatMoney(v));

function useCodesAndWbs(projectId: string) {
  const codes = useLoad(() => api.get<CostCodeRow[]>('/khoan-muc-chi-phi'), []);
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  return { codes: (codes.data ?? []).filter((c) => c.dangDung), wbs: flattenWbs(wbs.data ?? []) };
}

export function BudgetTab({ projectId }: { projectId: string }) {
  // Người lập không tự duyệt (máy chủ chặn); ẩn nút duyệt với chính người lập cho gọn.
  const me = useLoad(() => api.get<{ id: string }>('/toi'), []).data;
  const canEdit = usePermission('CHI_PHI_DU_TOAN_SUA', projectId);
  const canApprove = usePermission('CHI_PHI_DU_TOAN_DUYET', projectId);
  const [version, setVersion] = useState(0);
  const [returning, setReturning] = useState<BudgetHeader | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useLoad(() => api.get<BudgetList>(`/du-an/${projectId}/chi-phi/du-toan`), [projectId, version]);
  const reload = () => setVersion((v) => v + 1);
  return (
    <Status state={list}>
      {(l) => {
        const hasOpen = l.phienBan.some((b) => b.trangThai === 'NHAP' || b.trangThai === 'CHO_DUYET');
        const hasApproved = l.phienBan.some((b) => b.trangThai === 'DA_DUYET');
        const columns: Column<BudgetHeader>[] = [
          { key: 'phienBan', header: 'Phiên bản', render: (b) => <>{b.phienBan}{b.dangHieuLuc ? <> <StatusBadge tone="tin">Đang áp dụng</StatusBadge></> : null}</> },
          { key: 'trangThai', header: 'Trạng thái', render: (b) => <StatusBadge tone={BUDGET_STATUS[b.trangThai][1]}>{BUDGET_STATUS[b.trangThai][0]}</StatusBadge> },
          { key: 'ngay', header: 'Hiệu lực từ', render: (b) => formatDate(b.ngayHieuLuc) },
          { key: 'lyDo', header: 'Lý do điều chỉnh', wide: true, render: (b) => (b.lyDoTraLai ? `${b.lyDo ?? ''} (trả lại: ${b.lyDoTraLai})` : (b.lyDo ?? '')) },
          { key: 'nguoi', header: 'Người lập / duyệt', render: (b) => [b.nguoiLap, b.nguoiDuyet].filter(Boolean).join(' / ') },
          { key: 'tong', header: 'Tổng dự toán', numeric: true, render: (b) => money(b.tongSoTien) },
          {
            key: 'nut', header: '', render: (b) => (
              <>
                <Button small variant="phu" onClick={() => setOpenId(b.id)}>Mở</Button>
                {b.trangThai === 'NHAP' && canEdit && <ActionButton small action={() => api.post(`/du-toan-chi-phi/${b.id}/trinh-duyet`)} onDone={reload}>Trình duyệt</ActionButton>}
                {b.trangThai === 'CHO_DUYET' && canApprove && b.nguoiLapId !== me?.id && (
                  <>
                    <ActionButton small action={() => api.post(`/du-toan-chi-phi/${b.id}/duyet`)} onDone={reload}>Duyệt</ActionButton>
                    <Button small variant="phu" onClick={() => setReturning(b)}>Trả lại</Button>
                  </>
                )}
              </>
            ),
          },
        ];
        return (
          <>
            {canEdit && (
              <div className="ui-luoi-o">
                <Button disabled={hasOpen} onClick={() => setCreating(true)}>
                  <Plus size={16} aria-hidden="true" /> {hasApproved ? 'Lập phiên bản điều chỉnh' : 'Lập dự toán'}
                </Button>
                <Button variant="phu" onClick={() => downloadFile('/tep-mau-du-toan-chi-phi', 'mau-nhap-du-toan-chi-phi.xlsx')}>
                  <Download size={16} aria-hidden="true" /> Tệp mẫu Excel
                </Button>
              </div>
            )}
            {canEdit && hasOpen && <p className="ui-chu-phu">Dự án đang có một phiên bản nháp hoặc chờ duyệt; hoàn tất hoặc hủy phiên bản đó rồi mới lập phiên bản mới.</p>}
            {l.phienBan.length === 0 ? (
              <EmptyState title="Dự án chưa có dự toán nội bộ." hint="Lập dự toán (tay, nhập Excel hoặc khởi tạo từ BOQ hợp đồng) rồi trình giám đốc dự án duyệt." />
            ) : (
              <DataTable caption="Các phiên bản dự toán" columns={columns} rows={l.phienBan} rowKey={(b) => b.id} />
            )}
            {openId && <BudgetDetailView key={`${openId}-${version}`} projectId={projectId} id={openId} canEdit={canEdit} onChanged={reload} onClose={() => setOpenId(null)} />}
            {creating && <CreateBudgetDialog projectId={projectId} isAdjustment={hasApproved} onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); setOpenId(id); reload(); }} />}
            {returning && <ReturnDialog budget={returning} onClose={() => setReturning(null)} onDone={() => { setReturning(null); reload(); }} />}
          </>
        );
      }}
    </Status>
  );
}

function CreateBudgetDialog({ projectId, isAdjustment, onClose, onDone }: { projectId: string; isAdjustment: boolean; onClose: () => void; onDone: (id: string) => void }) {
  const [ngay, setNgay] = useState(todayIso());
  const [lyDo, setLyDo] = useState('');
  const [copy, setCopy] = useState(true);
  return (
    <Dialog open title={isAdjustment ? 'Lập phiên bản dự toán điều chỉnh' : 'Lập dự toán nội bộ'} onClose={onClose}>
      <div className="ui-luoi-o">
        <DateInput label="Hiệu lực từ ngày" required value={ngay} onChange={(e) => setNgay(e.target.value)} />
        <TextInput label="Lý do điều chỉnh" required={isAdjustment} value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
      </div>
      {isAdjustment && (
        <CheckInput checked={copy} onChange={(e) => setCopy(e.target.checked)}>
          Chép sẵn các dòng của phiên bản đã duyệt mới nhất
        </CheckInput>
      )}
      <FormActions>
        <Button variant="phu" onClick={onClose}>
          Đóng
        </Button>
        <ActionButton
          action={async () => {
            if (isAdjustment && !lyDo.trim()) throw new Error('Dự án đã có dự toán được duyệt: phiên bản điều chỉnh phải ghi lý do.');
            return api.post<{ id: string }>(`/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: ngay, lyDo: lyDo.trim() || null, saoTuPhienBanDaDuyet: isAdjustment ? copy : undefined });
          }}
          onDone={(created) => onDone((created as { id: string }).id)}
        >
          Lập phiên bản
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function BudgetDetailView({ projectId, id, canEdit, onChanged, onClose }: { projectId: string; id: string; canEdit: boolean; onChanged: () => void; onClose: () => void }) {
  const [version, setVersion] = useState(0);
  const detail = useLoad(() => api.get<BudgetDetail>(`/du-toan-chi-phi/${id}`), [id, version]);
  const changed = () => {
    setVersion((v) => v + 1);
    onChanged();
  };
  return (
    <Dialog open title={detail.data ? `Dự toán phiên bản ${detail.data.phienBan}` : 'Dự toán'} onClose={onClose}>
      <Status state={detail}>{(d) => <BudgetDetailBody key={version} projectId={projectId} d={d} canEdit={canEdit && d.trangThai === 'NHAP'} onChanged={changed} />}</Status>
    </Dialog>
  );
}

function BudgetDetailBody({ projectId, d, canEdit, onChanged }: { projectId: string; d: BudgetDetail; canEdit: boolean; onChanged: () => void }) {
  const [mode, setMode] = useState<'xem' | 'sua' | 'excel' | 'boq' | 'huy'>('xem');
  return (
    <>
      <p className="ui-chu-phu">
        <StatusBadge tone={BUDGET_STATUS[d.trangThai][1]}>{BUDGET_STATUS[d.trangThai][0]}</StatusBadge> Hiệu lực từ {formatDate(d.ngayHieuLuc)} · {d.soDong} dòng · tổng {money(d.tongSoTien)}
        {d.lyDo ? ` · lý do: ${d.lyDo}` : ''}
        {d.thayDoiCanCu ? ` · căn cứ thay đổi ${d.thayDoiCanCu.so}` : ''}
        {d.lyDoHuy ? ` · đã hủy: ${d.lyDoHuy}` : ''}
      </p>
      {!d.duocXemSoTien && <Notice tone="cho">Bạn không được xem số tiền dự toán của dự án này.</Notice>}
      {canEdit && mode === 'xem' && (
        <div className="ui-luoi-o">
          <Button onClick={() => setMode('sua')}>Sửa dòng</Button>
          <Button variant="phu" onClick={() => setMode('excel')}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Nhập Excel
          </Button>
          <Button variant="phu" onClick={() => setMode('boq')}>
            <Wand2 size={16} aria-hidden="true" /> Khởi tạo từ BOQ
          </Button>
          <Button variant="nguy-hiem" onClick={() => setMode('huy')}>Hủy phiên bản</Button>
        </div>
      )}
      {mode === 'sua' && <LinesEditor projectId={projectId} d={d} onCancel={() => setMode('xem')} onDone={onChanged} />}
      {mode === 'excel' && <ImportBudget d={d} onCancel={() => setMode('xem')} onDone={onChanged} />}
      {mode === 'boq' && <FromBoq projectId={projectId} d={d} onCancel={() => setMode('xem')} onDone={onChanged} />}
      {mode === 'huy' && <CancelBudget d={d} onCancel={() => setMode('xem')} onDone={onChanged} />}
      {mode !== 'sua' && <LinesTable d={d} onChanged={onChanged} />}
      {/* M14-3: khung Luồng duyệt dùng chung. */}
      {mode === 'xem' && <ApprovalFlow loai="DU_TOAN_NOI_BO" chungTuId={d.id} />}
    </>
  );
}

function LinesTable({ d, onChanged }: { d: BudgetDetail; onChanged: () => void }) {
  const lines = d.dong;
  const columns: Column<BudgetLineRow>[] = [
    { key: 'hangMuc', header: 'Hạng mục', render: (l) => (l.maHangMuc ? `${l.maHangMuc} ${l.tenHangMuc ?? ''}` : (l.tenHangMuc ?? 'Chung toàn dự án')) },
    { key: 'khoanMuc', header: 'Khoản mục', render: (l) => `${l.maKhoanMuc ?? ''} ${l.tenKhoanMuc ?? ''}` },
    { key: 'boq', header: 'Dòng BOQ', render: (l) => l.maDongBoq ?? '' },
    { key: 'khoiLuong', header: 'Khối lượng', numeric: true, render: (l) => l.khoiLuong ?? '' },
    { key: 'soTien', header: 'Số tiền', numeric: true, render: (l) => money(l.soTien) },
    { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (l) => l.ghiChu ?? '' },
  ];
  // AI-4c (docs/75 mục AI-4): cờ đơn giá nội bộ so dòng BOQ đã gắn; người đang duyệt ghi lý do chấp nhận khi phiên bản chờ duyệt.
  if (lines.some((l) => l.canhBaoGia)) {
    columns.push({
      key: 'canhBaoGia', header: 'Cảnh báo đơn giá', wide: true,
      render: (l) => <EstimateFlagNote flag={l.canhBaoGia} acceptUrl={d.trangThai === 'CHO_DUYET' ? `/du-toan-chi-phi/${d.id}/dong/${l.id}/chap-nhan-gia` : null} onDone={onChanged} />,
    });
  }
  return <DataTable caption="Dòng dự toán" columns={columns} rows={lines} rowKey={(l) => l.id} empty={{ title: 'Phiên bản chưa có dòng nào.' }} />;
}

/** Sửa dòng: bảng ô nhập, thêm, xóa dòng; "Lưu dòng" ghi lại cả bảng (PUT du-toan-chi-phi/:id/dong). */
function LinesEditor({ projectId, d, onCancel, onDone }: { projectId: string; d: BudgetDetail; onCancel: () => void; onDone: () => void }) {
  const { codes, wbs } = useCodesAndWbs(projectId);
  const [rows, setRows] = useState<BudgetLineDraft[]>(() => d.dong.map(toLineDraft));
  const [seq, setSeq] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const set = (key: string, patch: Partial<BudgetLineDraft>) => setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = () => {
    setRows((list) => [...list, { key: `moi-${seq}`, hangMucId: '', khoanMucId: '', soTien: '', ghiChu: '', goc: null }]);
    setSeq((s) => s + 1);
  };
  const columns: Column<BudgetLineDraft>[] = [
    { key: 'stt', header: '#', render: (r) => rows.indexOf(r) + 1 },
    {
      key: 'hangMuc', header: 'Hạng mục', render: (r) => (
        <SelectInput label={`Hạng mục dòng ${rows.indexOf(r) + 1}`} value={r.hangMucId} onChange={(e) => set(r.key, { hangMucId: e.target.value })}>
          <option value="">Chung toàn dự án</option>
          {wbs.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
        </SelectInput>
      ),
    },
    {
      key: 'khoanMuc', header: 'Khoản mục', render: (r) => (
        <SelectInput label={`Khoản mục dòng ${rows.indexOf(r) + 1}`} value={r.khoanMucId} onChange={(e) => set(r.key, { khoanMucId: e.target.value })}>
          <option value="">Chọn khoản mục</option>
          {codes.map((c) => <option key={c.id} value={c.id}>{`${'· '.repeat(c.cap - 1)}${c.ma} ${c.ten}`}</option>)}
        </SelectInput>
      ),
    },
    { key: 'soTien', header: 'Số tiền (đồng)', render: (r) => <TextInput label={`Số tiền dòng ${rows.indexOf(r) + 1}`} inputMode="numeric" value={r.soTien} onChange={(e) => set(r.key, { soTien: e.target.value })} /> },
    { key: 'ghiChu', header: 'Ghi chú', wide: true, render: (r) => <TextInput label={`Ghi chú dòng ${rows.indexOf(r) + 1}`} value={r.ghiChu} onChange={(e) => set(r.key, { ghiChu: e.target.value })} /> },
    { key: 'xoa', header: '', render: (r) => <Button small variant="chu" aria-label={`Xóa dòng ${rows.indexOf(r) + 1}`} onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}><Trash2 size={14} aria-hidden="true" /></Button> },
  ];
  return (
    <>
      <DataTable caption="Sửa dòng dự toán" columns={columns} rows={rows} rowKey={(r) => r.key} empty={{ title: 'Chưa có dòng nào — bấm "Thêm dòng".' }} />
      <p className="ui-chu-phu">Tổng các dòng: {formatMoney(draftTotal(rows).toString())} đồng. Số tiền là số nguyên đồng; dòng sửa số tiền thì bỏ đơn giá nội bộ, giữ khối lượng.</p>
      {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={add}>
          <Plus size={16} aria-hidden="true" /> Thêm dòng
        </Button>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <ActionButton
          action={async () => {
            const { payload, errors: invalid } = toBudgetLinesPayload(rows);
            setErrors(invalid);
            if (!payload) throw new Error('Dòng dự toán chưa hợp lệ.');
            return api.put(`/du-toan-chi-phi/${d.id}/dong`, payload);
          }}
          onDone={onDone}
        >
          Lưu dòng
        </ActionButton>
      </FormActions>
    </>
  );
}

/** Nhập Excel theo mẫu: đọc thử (không ghi) → xem số dòng, tổng, lỗi theo dòng → ghi (thay toàn bộ hoặc thêm vào). */
function ImportBudget({ d, onCancel, onDone }: { d: BudgetDetail; onCancel: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [append, setAppend] = useState(false);
  const [result, setResult] = useState<BudgetImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(commit: boolean) {
    if (!file) return setError('Chưa chọn tệp Excel.');
    const form = new FormData();
    form.append('tep', file);
    const q = new URLSearchParams();
    if (commit) q.set('ghi', '1');
    if (append) q.set('them', '1');
    setBusy(true);
    setError(null);
    try {
      const r = await api.upload<BudgetImportResult>(`/du-toan-chi-phi/${d.id}/nhap-excel${q.toString() ? `?${q.toString()}` : ''}`, form);
      setResult(r);
      if (r.daGhi) onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="ui-luoi-o">
        <TextInput label="Tệp Excel dự toán" type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
        <CheckInput checked={append} onChange={(e) => setAppend(e.target.checked)}>
          Thêm vào các dòng đang có (mặc định thay toàn bộ)
        </CheckInput>
      </div>
      {result && (
        <Notice tone={result.loi.length ? 'loi' : 'dat'}>
          Trang "{result.trangTinh}": đọc {result.soDongDoc} dòng, {result.soDongHopLe} dòng hợp lệ, tổng {money(result.tongSoTien)}.
          {result.loi.length ? ` Còn ${result.loi.length} lỗi: ${result.loi.join(' ')}` : ' Không có lỗi.'}
        </Notice>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <Button variant="phu" disabled={busy || !file} onClick={() => send(false)}>
          Đọc thử
        </Button>
        <Button disabled={busy || !result || result.loi.length > 0} onClick={() => send(true)}>
          Ghi vào dự toán
        </Button>
      </FormActions>
    </>
  );
}

interface ContractOption {
  id: string;
  number: string;
  title: string | null;
  direction: string;
}

/** Khởi tạo từ BOQ hợp đồng nhận thầu: số tiền = thành tiền BOQ × tỷ lệ (máy chủ tính, làm tròn từng dòng); chỉ là điểm khởi đầu. */
function FromBoq({ projectId, d, onCancel, onDone }: { projectId: string; d: BudgetDetail; onCancel: () => void; onDone: () => void }) {
  const { codes } = useCodesAndWbs(projectId);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[]), [projectId]);
  const main = (contracts.data ?? []).filter((c) => c.direction === 'NHAN_THAU');
  const [form, setForm] = useState({ hopDongId: '', tyLe: '', khoanMucId: '', cheDo: 'THAY' as 'THAY' | 'THEM' });
  return (
    <>
      <div className="ui-luoi-o">
        <SelectInput label="Hợp đồng nhận thầu" required value={form.hopDongId} onChange={(e) => setForm({ ...form, hopDongId: e.target.value })}>
          <option value="">Chọn hợp đồng</option>
          {main.map((c) => <option key={c.id} value={c.id}>{c.title ? `${c.number} — ${c.title}` : c.number}</option>)}
        </SelectInput>
        <TextInput label="Tỷ lệ chi phí mục tiêu (%)" required inputMode="decimal" value={form.tyLe} onChange={(e) => setForm({ ...form, tyLe: e.target.value })} hint="Ví dụ 70 hoặc 70,5" />
        <SelectInput label="Khoản mục cho các dòng" required value={form.khoanMucId} onChange={(e) => setForm({ ...form, khoanMucId: e.target.value })}>
          <option value="">Chọn khoản mục</option>
          {codes.map((c) => <option key={c.id} value={c.id}>{`${c.ma} ${c.ten}`}</option>)}
        </SelectInput>
        {d.dong.length > 0 && (
          <SelectInput label="Các dòng đang có" value={form.cheDo} onChange={(e) => setForm({ ...form, cheDo: e.target.value as 'THAY' | 'THEM' })}>
            <option value="THAY">Thay toàn bộ</option>
            <option value="THEM">Thêm vào</option>
          </SelectInput>
        )}
      </div>
      {contracts.data && main.length === 0 && <Notice tone="cho">Dự án chưa có hợp đồng nhận thầu nào bạn xem được.</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <ActionButton
          action={async () => {
            const bp = percentToBp(form.tyLe);
            if (!form.hopDongId) throw new Error('Chưa chọn hợp đồng nhận thầu.');
            if (bp === null) throw new Error('Tỷ lệ phải từ 0,01% đến 100%, tối đa hai chữ số lẻ.');
            if (!form.khoanMucId) throw new Error('Chưa chọn khoản mục.');
            return api.post(`/du-toan-chi-phi/${d.id}/khoi-tao-tu-boq`, { hopDongId: form.hopDongId, tyLePhanVan: bp, khoanMucId: form.khoanMucId, cheDo: d.dong.length ? form.cheDo : undefined });
          }}
          onDone={onDone}
        >
          Khởi tạo
        </ActionButton>
      </FormActions>
    </>
  );
}

function CancelBudget({ d, onCancel, onDone }: { d: BudgetDetail; onCancel: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  return (
    <>
      <TextInput label="Lý do hủy" required value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
      <FormActions>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
        <ActionButton variant="nguy-hiem" action={() => api.post(`/du-toan-chi-phi/${d.id}/huy`, { lyDo })} onDone={onDone}>
          Hủy phiên bản {d.phienBan}
        </ActionButton>
      </FormActions>
    </>
  );
}

function ReturnDialog({ budget, onClose, onDone }: { budget: BudgetHeader; onClose: () => void; onDone: () => void }) {
  const [lyDo, setLyDo] = useState('');
  return (
    <Dialog open title={`Trả lại dự toán phiên bản ${budget.phienBan}`} onClose={onClose}>
      <TextInput label="Lý do trả lại" required value={lyDo} onChange={(e) => setLyDo(e.target.value)} />
      <FormActions>
        <Button variant="phu" onClick={onClose}>
          Đóng
        </Button>
        <ActionButton action={() => api.post(`/du-toan-chi-phi/${budget.id}/tra-lai`, { lyDo })} onDone={onDone}>
          Trả lại
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}
