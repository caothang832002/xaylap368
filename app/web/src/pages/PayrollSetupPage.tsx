// M19-10 (docs/52 mục 6.5; mục 3.5, 4.6): tạm ứng lương (lập, trình, duyệt qua M14 loại DE_NGHI_CHI, hủy; trừ vào kỳ lương của tháng gợi ý)
// và thành phần lương (cấu hình: thêm, sửa, ngừng dùng; thử biểu thức nội bộ; xem trước trên một nhân viên mẫu do người dùng nhập số —
// không đọc dữ liệu người thật). Thành phần theo quy tắc pháp lý (PL-59, PL-60) chỉ là gợi ý khi quy tắc chưa được pháp chế xác nhận.
import { useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormSection, Notice, PageHeader, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { HIDDEN_TEXT } from '../hr/model';
import {
  ADVANCE_STATUS_LABELS,
  advanceActions,
  advanceTone,
  HOUR_KIND_LABELS,
  KIND_LABELS,
  METHOD_LABELS,
  monthLabel,
  parseDaysBp,
  payrollRights,
  SOURCE_LABELS,
  type AdvanceRow,
  type AdvanceStatus,
  type CalcMethod,
  type ComponentKind,
  type PayComponentView,
  type PreviewResult,
} from '../hr/payroll';
import { parseMoneyInput } from '../payments/model';
import { payrollNav } from './PayrollPage';

const moneyText = (v: string | null) => (v === null ? HIDDEN_TEXT : `${formatMoney(v)} đồng`);

// ---------------------------------------------------------------- Tạm ứng lương

export function SalaryAdvancesPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = payrollRights(me.data);
  const [status, setStatus] = useState('');
  const rows = useLoad(() => api.get<AdvanceRow[]>(`/tam-ung-luong${status ? `?trangThai=${status}` : ''}`), [status]);
  const [editing, setEditing] = useState<AdvanceRow | 'moi' | null>(null);
  const [decide, setDecide] = useState<{ row: AdvanceRow; kind: 'DUYET' | 'TU_CHOI' | 'HUY' } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (r: AdvanceRow) => {
    setError(null);
    try {
      const res = await api.post<{ canhBaoDuyet?: string[] }>(`/tam-ung-luong/${r.id}/trinh`);
      setInfo(`Đã trình tạm ứng của ${r.hoTen}.${res.canhBaoDuyet?.length ? ` ${res.canhBaoDuyet.join(' ')}` : ''}`);
      rows.reload();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const columns: Column<AdvanceRow>[] = [
    { key: 'nv', header: 'Nhân viên', wide: true, render: (r) => `${r.ma} — ${r.hoTen}` },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    { key: 'tien', header: 'Số tiền', numeric: true, render: (r) => moneyText(r.soTien) },
    { key: 'ly', header: 'Lý do', render: (r) => r.lyDo },
    { key: 'tru', header: 'Trừ vào lương tháng', render: (r) => monthLabel(r.truVaoThang) },
    { key: 'tt', header: 'Trạng thái', render: (r) => <><StatusBadge tone={advanceTone(r.trangThai)}>{ADVANCE_STATUS_LABELS[r.trangThai]}</StatusBadge>{r.yKien ? <div className="ui-chu-nho">{r.yKien}</div> : null}</> },
    {
      key: 'tl', header: '', render: (r) => (
        <div className="ui-thanh">
          {advanceActions(r, rights).map((a) => (
            <Button key={a} small variant={a === 'HUY' || a === 'TU_CHOI' ? 'phu' : 'chinh'} onClick={() => (a === 'SUA' ? setEditing(r) : a === 'TRINH' ? void submit(r) : setDecide({ row: r, kind: a }))}>
              {a === 'SUA' ? 'Sửa' : a === 'TRINH' ? 'Trình' : a === 'DUYET' ? 'Duyệt' : a === 'TU_CHOI' ? 'Từ chối' : 'Hủy'}
            </Button>
          ))}
        </div>
      ),
    },
  ];
  return (
    <section>
      <PageHeader title="Tạm ứng lương" actions={rights.lap ? <Button onClick={() => setEditing('moi')}>Lập tạm ứng</Button> : undefined} />
      {payrollNav('tam-ung')}
      <p className="ui-chu-phu">Tạm ứng đã duyệt được trừ vào kỳ lương của tháng ghi ở cột “Trừ vào lương tháng” khi kỳ đó tính lại; chốt kỳ thì tạm ứng chuyển sang “Đã trừ”. Người lập lương không lập tạm ứng cho chính mình; người lập, người trình không duyệt.</p>
      {info && <Notice tone="dat" onClose={() => setInfo(null)}>{info}</Notice>}
      {error && <Notice tone="loi" onClose={() => setError(null)}>{error}</Notice>}
      <Card>
        <div className="ui-thanh ui-thanh-khung">
          <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả</option>
            {(Object.keys(ADVANCE_STATUS_LABELS) as AdvanceStatus[]).map((s) => <option key={s} value={s}>{ADVANCE_STATUS_LABELS[s]}</option>)}
          </SelectInput>
        </div>
        <Status state={rows}>{(list) => <DataTable caption="Tạm ứng lương" rowKey={(r) => r.id} rows={list} columns={columns} empty={{ title: 'Chưa có tạm ứng lương nào' }} />}</Status>
      </Card>
      {editing && <AdvanceDialog row={editing === 'moi' ? null : editing} onClose={() => setEditing(null)} onSaved={(text) => { setEditing(null); setInfo(text); rows.reload(); }} />}
      {decide && <AdvanceDecision {...decide} onClose={() => setDecide(null)} onDone={(text) => { setDecide(null); setInfo(text); rows.reload(); }} />}
    </section>
  );
}

function AdvanceDialog({ row, onClose, onSaved }: { row: AdvanceRow | null; onClose: () => void; onSaved: (text: string) => void }) {
  const [q, setQ] = useState('');
  const people = useLoad(() => (row ? Promise.resolve([]) : api.get<{ id: string; ma: string; hoTen: string }[]>(`/tam-ung-luong/nhan-vien${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)), [q, row]);
  const [employeeId, setEmployeeId] = useState(row?.nhanVienId ?? '');
  const [date, setDate] = useState(row?.ngay ?? '');
  const [amount, setAmount] = useState(row?.soTien ?? '');
  const [reason, setReason] = useState(row?.lyDo ?? '');
  const [month, setMonth] = useState(row?.truVaoThang ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!employeeId) throw new Error('Chọn nhân viên.');
      if (!date) throw new Error('Chọn ngày tạm ứng.');
      const body = { nhanVienId: employeeId, ngay: date, soTien: parseMoneyInput(amount, 'Số tiền'), lyDo: reason.trim(), truVaoThang: month || null };
      const saved = row ? await api.put<AdvanceRow>(`/tam-ung-luong/${row.id}`, body) : await api.post<AdvanceRow>('/tam-ung-luong', body);
      onSaved(`Đã lưu tạm ứng của ${saved.hoTen}, trừ vào lương tháng ${monthLabel(saved.truVaoThang)}. Bấm “Trình” để gửi duyệt.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open title={row ? `Sửa tạm ứng — ${row.hoTen}` : 'Lập tạm ứng lương'} onClose={onClose} footer={<Button disabled={busy || !reason.trim()} onClick={() => void save()}>Lưu nháp</Button>}>
      {!row && (
        <>
          <TextInput label="Tìm nhân viên (mã hoặc họ tên)" value={q} onChange={(e) => setQ(e.target.value)} />
          <SelectInput label="Nhân viên" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">— Chọn —</option>
            {(people.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.ma} — {p.hoTen}</option>)}
          </SelectInput>
        </>
      )}
      <DateInput label="Ngày tạm ứng" value={date} onChange={(e) => setDate(e.target.value)} />
      <TextInput label="Số tiền (đồng)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} hint={/^[\d.\s]+$/.test(amount) && amount.trim() ? `${formatMoney(amount.replace(/[\s.]/g, ''))} đồng` : undefined} />
      <TextArea label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} />
      <TextInput label="Trừ vào lương tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} hint="Để trống: phần mềm gợi ý tháng của ngày tạm ứng, hoặc tháng kế tiếp nếu kỳ đó đã chốt." />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function AdvanceDecision({ row, kind, onClose, onDone }: { row: AdvanceRow; kind: 'DUYET' | 'TU_CHOI' | 'HUY'; onClose: () => void; onDone: (text: string) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const required = kind !== 'DUYET';
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      if (kind === 'HUY') await api.post(`/tam-ung-luong/${row.id}/huy`, { lyDo: note.trim() });
      else await api.post(`/tam-ung-luong/${row.id}/${kind === 'DUYET' ? 'duyet' : 'tu-choi'}`, { yKien: note.trim() || null });
      onDone(kind === 'DUYET' ? `Đã ghi ý kiến duyệt tạm ứng của ${row.hoTen}.` : kind === 'TU_CHOI' ? 'Đã từ chối tạm ứng.' : 'Đã hủy tạm ứng.');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const title = kind === 'DUYET' ? 'Duyệt tạm ứng' : kind === 'TU_CHOI' ? 'Từ chối tạm ứng' : 'Hủy tạm ứng';
  return (
    <Dialog open title={`${title} — ${row.hoTen}`} onClose={onClose} footer={<Button variant={kind === 'DUYET' ? 'chinh' : 'nguy-hiem'} disabled={busy || (required && !note.trim())} onClick={() => void send()}>{title}</Button>}>
      <p>{formatDate(row.ngay)} · {moneyText(row.soTien)} · {row.lyDo}</p>
      <TextArea label={kind === 'HUY' ? 'Lý do hủy (bắt buộc)' : required ? 'Ý kiến (bắt buộc)' : 'Ý kiến'} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Thành phần lương

interface Draft {
  id: string | null;
  ma: string;
  ten: string;
  loai: ComponentKind;
  cachTinh: CalcMethod;
  khoanHopDong: string;
  soTien: string;
  loaiGio: string;
  bieuThuc: string;
  maQuyTac: string;
  phanQuyTac: string;
  chiuThue: boolean;
  tinhBaoHiem: boolean;
  thuTu: string;
  lamTron: 'HALF_UP' | 'DOWN' | 'UP';
  donViLamTron: string;
  dangDung: boolean;
  ghiChu: string;
}

export function draftOf(c: PayComponentView | null, nextSeq = 100): Draft {
  return {
    id: c?.id ?? null, ma: c?.ma ?? '', ten: c?.ten ?? '', loai: c?.loai ?? 'THU_NHAP', cachTinh: c?.cachTinh ?? 'NHAP_TAY', khoanHopDong: c?.khoanHopDong ?? '', soTien: c?.soTien ?? '',
    loaiGio: c?.loaiGio ?? '', bieuThuc: c?.bieuThuc ?? '', maQuyTac: c?.maQuyTac ?? '', phanQuyTac: c?.phanQuyTac ?? '', chiuThue: c?.chiuThue ?? false, tinhBaoHiem: c?.tinhBaoHiem ?? false,
    thuTu: String(c?.thuTu ?? nextSeq), lamTron: c?.lamTron ?? 'HALF_UP', donViLamTron: c?.donViLamTron ?? '1', dangDung: c?.dangDung ?? true, ghiChu: c?.ghiChu ?? '',
  };
}

/** Bản nháp → thân yêu cầu (tiền qua parseMoneyInput, thứ tự số nguyên). Ô không dùng của cách tính thì gửi null. */
export function componentBody(d: Draft) {
  const seq = Number(d.thuTu);
  if (!Number.isInteger(seq) || seq < 0) throw new Error('Thứ tự tính phải là số nguyên không âm.');
  const usesAmount = d.cachTinh === 'THEO_CONG' || d.cachTinh === 'THEO_GIO';
  return {
    ma: d.ma.trim().toUpperCase(), ten: d.ten.trim(), loai: d.loai, cachTinh: d.cachTinh,
    khoanHopDong: d.cachTinh === 'CO_DINH_THEO_HD' || d.cachTinh === 'THEO_CONG' ? d.khoanHopDong.trim() || null : null,
    soTien: usesAmount && d.soTien.trim() ? parseMoneyInput(d.soTien, 'Số tiền') : null,
    loaiGio: d.cachTinh === 'THEO_GIO' ? d.loaiGio || 'THUONG' : null,
    bieuThuc: d.cachTinh === 'CONG_THUC_NOI_BO' ? d.bieuThuc.trim() || null : null,
    maQuyTac: d.cachTinh === 'THEO_QUY_TAC_PHAP_LY' ? d.maQuyTac.trim() || null : null,
    phanQuyTac: d.cachTinh === 'THEO_QUY_TAC_PHAP_LY' ? d.phanQuyTac.trim() || null : null,
    chiuThue: d.chiuThue, tinhBaoHiem: d.tinhBaoHiem, thuTu: seq, lamTron: d.lamTron, donViLamTron: parseMoneyInput(d.donViLamTron || '1', 'Đơn vị làm tròn'), dangDung: d.dangDung, ghiChu: d.ghiChu.trim() || null,
  };
}

export function PayComponentsPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = payrollRights(me.data);
  const rows = useLoad(() => api.get<PayComponentView[]>('/thanh-phan-luong'), []);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const columns: Column<PayComponentView>[] = [
    { key: 'tt', header: 'Thứ tự', numeric: true, render: (c) => c.thuTu },
    { key: 'ma', header: 'Mã', render: (c) => c.ma },
    { key: 'ten', header: 'Tên', wide: true, render: (c) => <>{c.ten}{!c.dangDung && <> <StatusBadge>Ngừng dùng</StatusBadge></>}</> },
    { key: 'loai', header: 'Loại', render: (c) => KIND_LABELS[c.loai] },
    { key: 'cach', header: 'Cách tính', render: (c) => <>{METHOD_LABELS[c.cachTinh]}{c.cachTinh === 'CONG_THUC_NOI_BO' && c.bieuThuc ? <div className="ui-chu-nho">{c.bieuThuc}</div> : null}{c.maQuyTac ? <div className="ui-chu-nho">{c.maQuyTac}{c.phanQuyTac ? ` · ${c.phanQuyTac}` : ''} (CHUA-DOI-CHIEU)</div> : null}</> },
    { key: 'co', header: 'Chịu thuế / tính bảo hiểm', render: (c) => `${c.chiuThue ? 'Chịu thuế' : '—'} / ${c.tinhBaoHiem ? 'Tính BH' : '—'}` },
    ...(rights.suaThanhPhan ? [{ key: 'sua', header: '', render: (c: PayComponentView) => <Button small variant="phu" onClick={() => setEditing(draftOf(c))}>Sửa</Button> }] : []),
  ];
  const nextSeq = Math.max(0, ...(rows.data ?? []).map((c) => c.thuTu)) + 10;
  return (
    <section>
      <PageHeader title="Thành phần lương" actions={rights.suaThanhPhan ? <Button onClick={() => setEditing(draftOf(null, nextSeq))}>Thêm thành phần</Button> : undefined} />
      {payrollNav('thanh-phan')}
      <Notice passive>
        Cờ “chịu thuế”, “tính vào lương đóng bảo hiểm” do 368 nhập theo hồ sơ của mình — phần mềm không tự phân loại. Thành phần theo quy tắc pháp lý (bảo hiểm bắt buộc, thuế thu nhập cá nhân) chưa được pháp chế xác nhận thì chỉ có số gợi ý, người lập lương nhập hoặc bấm lấy gợi ý.
      </Notice>
      {!rights.suaThanhPhan && <p className="ui-chu-phu">Chỉ kế toán trưởng sửa được thành phần lương.</p>}
      {info && <Notice tone="dat" onClose={() => setInfo(null)}>{info}</Notice>}
      <Card>
        <Status state={rows}>{(list) => <DataTable caption="Thành phần lương" rowKey={(c) => c.id} rows={list} columns={columns} empty={{ title: 'Chưa có thành phần lương nào' }} />}</Status>
      </Card>
      {editing && <ComponentDialog draft={editing} onClose={() => setEditing(null)} onSaved={(text) => { setEditing(null); setInfo(text); rows.reload(); }} />}
    </section>
  );
}

function ComponentDialog({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: (text: string) => void }) {
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exprCheck, setExprCheck] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = componentBody(d);
      if (d.id) await api.put(`/thanh-phan-luong/${d.id}`, body);
      else await api.post('/thanh-phan-luong', body);
      onSaved(`Đã lưu thành phần ${body.ma}. Kỳ lương nháp dùng thành phần mới sau khi bấm Tính lại.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const tryExpression = async () => {
    setExprCheck(null);
    try {
      const r = await api.post<{ hopLe: boolean; loi: string | null; maDuocDung: string[] }>('/thanh-phan-luong/thu-bieu-thuc', { bieuThuc: d.bieuThuc, thuTu: Number(d.thuTu) || 0 });
      setExprCheck(r.hopLe ? `Biểu thức hợp lệ. Dùng được: ${['CONG', 'CONG_CHUAN', 'LUONG_HD', ...r.maDuocDung].join(', ')}.` : `Không hợp lệ: ${r.loi ?? ''}`);
    } catch (e) {
      setExprCheck(errorText(e));
    }
  };
  return (
    <Dialog open title={d.id ? `Sửa thành phần ${draft.ma}` : 'Thêm thành phần lương'} onClose={onClose} footer={<Button disabled={busy || !d.ma.trim() || !d.ten.trim()} onClick={() => void save()}>Lưu</Button>}>
      <FormSection title="Thành phần">
        <TextInput label="Mã (chữ in hoa, số, gạch dưới)" value={d.ma} onChange={(e) => set('ma', e.target.value.toUpperCase())} />
        <TextInput label="Tên" value={d.ten} onChange={(e) => set('ten', e.target.value)} />
        <SelectInput label="Loại" value={d.loai} onChange={(e) => set('loai', e.target.value as ComponentKind)}>
          {(Object.keys(KIND_LABELS) as ComponentKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </SelectInput>
        <SelectInput label="Cách tính" value={d.cachTinh} onChange={(e) => set('cachTinh', e.target.value as CalcMethod)}>
          {(Object.keys(METHOD_LABELS) as CalcMethod[]).map((k) => <option key={k} value={k}>{METHOD_LABELS[k]}</option>)}
        </SelectInput>
        {(d.cachTinh === 'CO_DINH_THEO_HD' || d.cachTinh === 'THEO_CONG') && (
          <TextInput label="Khoản trên hợp đồng" value={d.khoanHopDong} onChange={(e) => set('khoanHopDong', e.target.value)} hint="LUONG — lương hợp đồng; PHU_CAP:<tên phụ cấp> — một phụ cấp trên hợp đồng. Theo công mà để trống thì dùng số tiền bên dưới." />
        )}
        {(d.cachTinh === 'THEO_CONG' || d.cachTinh === 'THEO_GIO') && (
          <TextInput label={d.cachTinh === 'THEO_GIO' ? 'Đơn giá một giờ (đồng)' : 'Số tiền một tháng đủ công (đồng)'} inputMode="numeric" value={d.soTien} onChange={(e) => set('soTien', e.target.value)} />
        )}
        {d.cachTinh === 'THEO_GIO' && (
          <SelectInput label="Loại giờ làm thêm" value={d.loaiGio || 'THUONG'} onChange={(e) => set('loaiGio', e.target.value)}>
            {Object.entries(HOUR_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
        )}
        {d.cachTinh === 'CONG_THUC_NOI_BO' && (
          <>
            <TextArea label="Biểu thức (chỉ + − × ÷, MIN, MAX, mã thành phần tính trước, CONG, CONG_CHUAN, LUONG_HD)" value={d.bieuThuc} onChange={(e) => set('bieuThuc', e.target.value)} />
            <Button small variant="phu" onClick={() => void tryExpression()}>Thử biểu thức</Button>
            {exprCheck && <Notice tone={exprCheck.startsWith('Biểu thức hợp lệ') ? 'dat' : 'loi'}>{exprCheck}</Notice>}
          </>
        )}
        {d.cachTinh === 'THEO_QUY_TAC_PHAP_LY' && (
          <>
            <TextInput label="Mã quy tắc pháp lý" value={d.maQuyTac} onChange={(e) => set('maQuyTac', e.target.value)} hint="PL-59-BAO-HIEM-BAT-BUOC hoặc PL-60-THUE-TNCN (CHUA-DOI-CHIEU)." />
            <TextInput label="Phần của quy tắc" value={d.phanQuyTac} onChange={(e) => set('phanQuyTac', e.target.value)} hint="Ví dụ phần người lao động hay công ty đóng, theo tham số của quy tắc." />
          </>
        )}
      </FormSection>
      <FormSection title="Cờ, thứ tự, làm tròn">
        <CheckInput checked={d.chiuThue} onChange={(e) => set('chiuThue', e.target.checked)}>Chịu thuế thu nhập cá nhân</CheckInput>
        <CheckInput checked={d.tinhBaoHiem} onChange={(e) => set('tinhBaoHiem', e.target.checked)}>Tính vào lương đóng bảo hiểm</CheckInput>
        <TextInput label="Thứ tự tính" inputMode="numeric" value={d.thuTu} onChange={(e) => set('thuTu', e.target.value)} />
        <SelectInput label="Làm tròn" value={d.lamTron} onChange={(e) => set('lamTron', e.target.value as Draft['lamTron'])}>
          <option value="HALF_UP">Nửa lên</option>
          <option value="DOWN">Xuống</option>
          <option value="UP">Lên</option>
        </SelectInput>
        <TextInput label="Làm tròn đến (đồng)" inputMode="numeric" value={d.donViLamTron} onChange={(e) => set('donViLamTron', e.target.value)} />
        <CheckInput checked={d.dangDung} onChange={(e) => set('dangDung', e.target.checked)}>Đang dùng</CheckInput>
        <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
      </FormSection>
      <ComponentPreview draft={d} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

/** Xem trước trên một nhân viên mẫu: số do người dùng nhập, không phải người thật. */
function ComponentPreview({ draft }: { draft: Draft }) {
  const [salary, setSalary] = useState('10.000.000');
  const [days, setDays] = useState('26');
  const [standard, setStandard] = useState('26');
  const [overtime, setOvertime] = useState('0');
  const [dependents, setDependents] = useState('0');
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setError(null);
    setResult(null);
    try {
      const minutes = Number(overtime.trim() || '0');
      const deps = Number(dependents.trim() || '0');
      if (!Number.isInteger(minutes) || minutes < 0) throw new Error('Phút làm thêm phải là số nguyên không âm.');
      if (!Number.isInteger(deps) || deps < 0) throw new Error('Số người phụ thuộc phải là số nguyên không âm.');
      const body = {
        thanhPhan: { ...componentBody(draft), id: draft.id },
        mau: { luong: parseMoneyInput(salary, 'Lương hợp đồng mẫu'), congPhanVan: parseDaysBp(days, 'Công tính lương'), congChuanPhanVan: parseDaysBp(standard, 'Công chuẩn'), phutLamThem: { THUONG: minutes, NGAY_NGHI: 0, NGAY_LE: 0 }, nguoiPhuThuoc: deps },
      };
      setResult(await api.post<PreviewResult>('/thanh-phan-luong/xem-truoc', body));
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <FormSection title="Xem trước trên nhân viên mẫu">
      <p className="ui-chu-nho">Số của một nhân viên giả định do bạn nhập; không lưu, không đọc dữ liệu người thật. Tính cùng các thành phần đang dùng khác.</p>
      <TextInput label="Lương hợp đồng mẫu (đồng/tháng)" inputMode="numeric" value={salary} onChange={(e) => setSalary(e.target.value)} />
      <TextInput label="Công tính lương" value={days} onChange={(e) => setDays(e.target.value)} />
      <TextInput label="Công chuẩn" value={standard} onChange={(e) => setStandard(e.target.value)} />
      <TextInput label="Phút làm thêm ngày thường" inputMode="numeric" value={overtime} onChange={(e) => setOvertime(e.target.value)} />
      <TextInput label="Số người phụ thuộc" inputMode="numeric" value={dependents} onChange={(e) => setDependents(e.target.value)} />
      <Button small variant="phu" onClick={() => void run()}>Xem trước</Button>
      {error && <Notice tone="loi">{error}</Notice>}
      {result && (
        <>
          {result.thongBaoPhapLy && <Notice tone="cho">{result.thongBaoPhapLy}</Notice>}
          <DataTable
            caption="Kết quả xem trước"
            rowKey={(k) => k.ma}
            rows={result.khoan}
            columns={[
              { key: 'ten', header: 'Thành phần', wide: true, render: (k) => (k.laBanNhap ? <strong>{k.ten} (đang soạn)</strong> : k.ten) },
              { key: 'tien', header: 'Số tiền (đồng)', numeric: true, render: (k) => (k.soTien === null ? 'trống' : formatMoney(k.soTien)) },
              { key: 'nguon', header: 'Nguồn', render: (k) => `${SOURCE_LABELS[k.nguon]}${k.goiY !== null ? ` · gợi ý ${formatMoney(k.goiY)}` : ''}` },
              { key: 'gc', header: 'Ghi chú', render: (k) => k.ghiChu ?? '' },
            ]}
          />
          <p>Tổng thu nhập {formatMoney(result.tongThuNhap)} đồng · khấu trừ {formatMoney(result.tongKhauTru)} đồng · <strong>thực lĩnh {formatMoney(result.thucLinh)} đồng</strong> · công ty đóng {formatMoney(result.congTyDong)} đồng.</p>
        </>
      )}
    </FormSection>
  );
}
