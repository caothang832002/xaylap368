// M19-10 (docs/52 mục 6.5; mục 4.6, 4.10; kiểm thử M19 số 12, 14, 17): màn hình bảng lương — danh sách kỳ (lập kỳ từ bảng công đã chốt) và
// một kỳ có năm thẻ: Bảng lương (hàng nhân viên, cột thành phần, nguồn có dấu "gợi ý chưa xác nhận", sửa ô có lý do, "lấy gợi ý" cả cột),
// Kiểm tra (lỗi chặn, cảnh báo theo dòng), Phân bổ chi phí, Luồng duyệt (khung dùng chung M14-3), Xuất (phiếu lương, danh sách chuyển khoản,
// bảng tổng hợp Excel). Dải thông báo về thành phần theo luật (PL-59, PL-60 — CHUA-DOI-CHIEU) do máy chủ quyết khi nào hiện.
// Tính lương, che lương, tách nhiệm vụ (người lập không duyệt, không chốt; người được tính lương không sửa dòng của mình) ở máy chủ; ở đây
// chỉ ẩn bớt nút cho gọn và hiện lỗi tiếng Việt máy chủ trả.
import { Fragment, useState } from 'react';
import { api, ApiError, downloadFile } from '../api';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, ButtonLink, Card, DataTable, DateInput, Dialog, EmptyState, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { HIDDEN_TEXT } from '../hr/model';
import {
  dayText,
  groupChecks,
  hasSuggestions,
  itemOf,
  monthLabel,
  needsReason,
  nextMonth,
  PAYROLL_TABS,
  PERIOD_STATUS_LABELS,
  periodActions,
  periodTone,
  payrollRights,
  scopeLabel,
  SOURCE_LABELS,
  suggestTargets,
  sumMoney,
  type CheckItem,
  type CheckResult,
  type LineItem,
  type PeriodAction,
  type PeriodComponent,
  type PeriodDetail,
  type PeriodLine,
  type PeriodListItem,
  type PayrollTab,
  type PeriodStatus,
  type SplitView,
} from '../hr/payroll';
import { parseMoneyInput } from '../payments/model';
import { href } from '../router';

interface Unit { id: string; code?: string; name?: string }
const myIdOf = (me: Me | null) => ((me as (Me & { id?: string }) | null)?.id ?? null);
const moneyCell = (v: string | null) => (v === null ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : formatMoney(v));

/** Thẻ chung của phần lương: Kỳ lương, Tạm ứng lương, Thành phần lương. */
export function payrollNav(active: 'ky' | 'tam-ung' | 'thanh-phan') {
  return (
    <Tabs
      label="Bảng lương"
      active={active}
      items={[
        { id: 'ky', label: 'Kỳ lương', href: href('nhan-su/luong') },
        { id: 'tam-ung', label: 'Tạm ứng lương', href: href('nhan-su/luong/tam-ung') },
        { id: 'thanh-phan', label: 'Thành phần lương', href: href('nhan-su/luong/thanh-phan') },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Danh sách kỳ

export function PayrollPeriodsPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const units = useLoad(() => api.get<Unit[]>('/don-vi').catch(() => [] as Unit[]), []);
  const [month, setMonth] = useState('');
  const [status, setStatus] = useState('');
  const query = new URLSearchParams(Object.entries({ thang: month, trangThai: status }).filter(([, v]) => v)).toString();
  const rows = useLoad(() => api.get<PeriodListItem[]>(`/bang-luong${query ? `?${query}` : ''}`), [query]);
  const rights = payrollRights(me.data);
  const columns: Column<PeriodListItem>[] = [
    { key: 'thang', header: 'Tháng', render: (r) => <a href={href(`nhan-su/luong/${r.id}`)}>{monthLabel(r.thang)}</a> },
    { key: 'pv', header: 'Phạm vi', wide: true, render: (r) => scopeLabel(r.phamVi, units.data ?? []) },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={periodTone(r.trangThai)}>{PERIOD_STATUS_LABELS[r.trangThai]}</StatusBadge> },
    { key: 'so', header: 'Số người', numeric: true, render: (r) => r.soNguoi },
    { key: 'tn', header: 'Tổng thu nhập (đồng)', numeric: true, render: (r) => moneyCell(r.tongThuNhap) },
    { key: 'tl', header: 'Tổng thực lĩnh (đồng)', numeric: true, render: (r) => moneyCell(r.tongThucLinh) },
    { key: 'ct', header: 'Công ty đóng (đồng)', numeric: true, render: (r) => moneyCell(r.tongCongTyDong) },
  ];
  return (
    <section>
      <PageHeader title="Bảng lương" />
      {payrollNav('ky')}
      {me.data && !rights.vao && <Notice tone="loi">Bạn không có quyền xem bảng lương.</Notice>}
      {rights.lap && <CreatePeriod units={units.data ?? []} latest={rows.data?.[0]?.thang ?? null} />}
      <Card title="Các kỳ lương">
        <div className="ui-thanh ui-thanh-khung">
          <TextInput label="Tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Tất cả</option>
            {(Object.keys(PERIOD_STATUS_LABELS) as PeriodStatus[]).map((s) => <option key={s} value={s}>{PERIOD_STATUS_LABELS[s]}</option>)}
          </SelectInput>
        </div>
        <Status state={rows}>
          {(list) => <DataTable caption="Các kỳ lương" rowKey={(r) => r.id} rows={list} columns={columns} empty={{ title: 'Chưa có kỳ lương nào', hint: rights.lap ? 'Chốt bảng công tháng rồi lập kỳ lương ở khối bên trên.' : undefined }} />}
        </Status>
        {rights.vao && !rights.xemLuong && <p className="ui-chu-phu">Số tiền từng người và tổng tiền chỉ hiện với người có quyền xem lương.</p>}
      </Card>
    </section>
  );
}

function CreatePeriod({ units, latest }: { units: Unit[]; latest: string | null }) {
  const [month, setMonth] = useState(latest ? nextMonth(latest) : '');
  const [scope, setScope] = useState('CT');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Chọn tháng của kỳ lương.');
      const created = await api.post<PeriodDetail>('/bang-luong', { thang: month, donViId: scope === 'CT' ? null : scope, ghiChu: note.trim() || null });
      window.location.hash = `#/nhan-su/luong/${created.id}`;
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Lập kỳ lương">
      <p className="ui-chu-phu">Kỳ lương lập từ bảng công tháng đã chốt: mỗi nhân viên có hợp đồng hiệu lực trong tháng một dòng. Một tháng hoặc lập toàn công ty, hoặc lập theo từng đơn vị.</p>
      <div className="ui-thanh ui-thanh-khung">
        <TextInput label="Tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <SelectInput label="Phạm vi" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="CT">Toàn công ty</option>
          {units.map((u) => <option key={u.id} value={u.id}>Đơn vị {u.name ?? u.code}</option>)}
        </SelectInput>
        <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      <Button disabled={busy} onClick={() => void submit()}>Lập kỳ lương</Button>
    </Card>
  );
}

// ---------------------------------------------------------------- Một kỳ

type ActionDialog = { kind: Exclude<PeriodAction, 'TINH_LAI' | 'TRINH'> } | null;

const ACTION_TEXT: Record<PeriodAction, string> = {
  TINH_LAI: 'Tính lại',
  TRINH: 'Trình duyệt',
  XOA: 'Xóa kỳ nháp',
  DUYET: 'Duyệt',
  TRA_LAI: 'Trả lại',
  CHOT: 'Chốt kỳ lương',
  HUY_CHOT: 'Hủy chốt',
  DA_CHI: 'Ghi nhận đã chi',
};

export function PayrollPeriodPage({ id, tab }: { id: string; tab: PayrollTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const units = useLoad(() => api.get<Unit[]>('/don-vi').catch(() => [] as Unit[]), []);
  const period = useLoad(() => api.get<PeriodDetail>(`/bang-luong/${id}`), [id]);
  const rights = payrollRights(me.data);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<CheckItem[]>([]);
  const [info, setInfo] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ActionDialog>(null);

  const run = async (action: 'TINH_LAI' | 'TRINH') => {
    setBusy(true);
    setError(null);
    setBlocked([]);
    setInfo(null);
    try {
      if (action === 'TINH_LAI') {
        await api.post(`/bang-luong/${id}/tinh-lai`);
        setInfo('Đã tính lại từ bảng công, hợp đồng, thành phần hiện tại. Ô đã sửa tay giữ nguyên.');
      } else {
        const res = await api.post<PeriodDetail>(`/bang-luong/${id}/trinh`);
        const warn = [...(res.canhBao ?? []).map((c) => c.noiDung), ...(res.canhBaoDuyet ?? [])];
        setInfo(`Đã trình duyệt.${warn.length ? ` Lưu ý: ${warn.join(' ')}` : ''}`);
      }
      period.reload();
    } catch (e) {
      setError(errorText(e));
      const body = e instanceof ApiError ? (e.body as { chan?: CheckItem[] } | null) : null;
      if (Array.isArray(body?.chan)) setBlocked(body!.chan);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Status state={period}>
      {(p) => {
        const actions = periodActions(p, rights, myIdOf(me.data));
        return (
          <section>
            <PageHeader
              title={`Bảng lương tháng ${monthLabel(p.thang)}`}
              status={<StatusBadge tone={periodTone(p.trangThai)}>{PERIOD_STATUS_LABELS[p.trangThai]}</StatusBadge>}
              actions={
                <div className="ui-thanh">
                  {actions.map((a) => (
                    <Button key={a} small variant={a === 'XOA' || a === 'HUY_CHOT' || a === 'TRA_LAI' ? 'phu' : 'chinh'} disabled={busy} onClick={() => (a === 'TINH_LAI' || a === 'TRINH' ? void run(a) : setDialog({ kind: a }))}>
                      {ACTION_TEXT[a]}
                    </Button>
                  ))}
                </div>
              }
            >
              <p className="ui-chu-phu">
                {scopeLabel(p.phamVi, units.data ?? [])} · công chuẩn {dayText(p.congChuan)} · {p.dong.length} người
                {p.lanChot > 0 ? ` · đã chốt ${p.lanChot} lần` : ''}
                {p.lyDoHuyChot ? ` · lý do hủy chốt gần nhất: ${p.lyDoHuyChot}` : ''}
                {p.ngayChi ? ` · đã chi ngày ${formatDate(p.ngayChi)}, chứng từ ${p.chungTuChi ?? ''}` : ''}
              </p>
            </PageHeader>
            <p><a href={href('nhan-su/luong')}>← Danh sách kỳ lương</a></p>
            {p.thongBaoPhapLy && <Notice tone="cho" title="Thành phần theo luật">{p.thongBaoPhapLy}</Notice>}
            {!rights.xemLuong && <Notice passive>Bạn không có quyền xem lương từng người: ô số tiền hiện “{HIDDEN_TEXT}” (trừ dòng của chính bạn).</Notice>}
            {info && <Notice tone="dat" onClose={() => setInfo(null)}>{info}</Notice>}
            {error && (
              <Notice tone="loi" onClose={() => setError(null)}>
                {error}
                {blocked.length > 0 && <ul className="ui-ds-gon">{blocked.map((c, i) => <li key={i}>{c.noiDung}</li>)}</ul>}
              </Notice>
            )}
            <Tabs label="Kỳ lương" active={tab} items={PAYROLL_TABS.map((t) => ({ id: t.id, label: t.label, href: href(`nhan-su/luong/${id}/${t.id}`) }))} />
            {tab === 'bang' && <SheetTab p={p} canEdit={p.trangThai === 'NHAP' && rights.lap} reload={period.reload} />}
            {tab === 'kiem-tra' && <ChecksTab id={p.id} status={p.trangThai} />}
            {tab === 'phan-bo' && <SplitTab id={p.id} status={p.trangThai} />}
            {tab === 'duyet' && <ApprovalTab p={p} />}
            {tab === 'xuat' && <ExportTab p={p} rights={rights} />}
            <PeriodActionDialog p={p} dialog={dialog} onClose={() => setDialog(null)} onDone={(text) => { setDialog(null); setInfo(text); period.reload(); }} />
          </section>
        );
      }}
    </Status>
  );
}

function PeriodActionDialog({ p, dialog, onClose, onDone }: { p: PeriodDetail; dialog: ActionDialog; onClose: () => void; onDone: (text: string) => void }) {
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = dialog?.kind;
  const reasonRequired = kind === 'TRA_LAI' || kind === 'HUY_CHOT';
  const submit = async () => {
    if (!kind) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'XOA') {
        await api.delete(`/bang-luong/${p.id}`);
        window.location.hash = '#/nhan-su/luong';
        return;
      }
      if (kind === 'DUYET' || kind === 'TRA_LAI') await api.post(`/bang-luong/${p.id}/${kind === 'DUYET' ? 'duyet' : 'tra-lai'}`, { yKien: text.trim() || null });
      if (kind === 'CHOT') await api.post(`/bang-luong/${p.id}/chot`);
      if (kind === 'HUY_CHOT') await api.post(`/bang-luong/${p.id}/huy-chot`, { lyDo: text.trim() });
      if (kind === 'DA_CHI') await api.post(`/bang-luong/${p.id}/da-chi`, { ngay: date, chungTu: text.trim() });
      setText('');
      setDate('');
      onDone(
        kind === 'DUYET' ? 'Đã ghi ý kiến duyệt.' :
        kind === 'TRA_LAI' ? 'Đã trả lại kỳ lương về nháp.' :
        kind === 'CHOT' ? 'Đã chốt kỳ lương: tạm ứng đã trừ, phân bổ chi phí và chứng từ xuất kế toán đã lập.' :
        kind === 'HUY_CHOT' ? 'Đã hủy chốt, kỳ về nháp để sửa và trình lại.' : 'Đã ghi nhận đã chi.',
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const disabled = busy || (reasonRequired && !text.trim()) || (kind === 'DA_CHI' && (!date || !text.trim()));
  return (
    <Dialog
      open={dialog !== null}
      title={kind ? `${ACTION_TEXT[kind]} — tháng ${monthLabel(p.thang)}` : ''}
      onClose={onClose}
      footer={<Button variant={kind === 'XOA' || kind === 'HUY_CHOT' || kind === 'TRA_LAI' ? 'nguy-hiem' : 'chinh'} disabled={disabled} onClick={() => void submit()}>{kind ? ACTION_TEXT[kind] : ''}</Button>}
    >
      {kind === 'XOA' && <p>Xóa kỳ lương nháp này và mọi dòng lương của nó? Kỳ đã chốt lần nào thì không xóa được.</p>}
      {kind === 'CHOT' && <p>Chốt rồi không sửa được dòng lương. Sai thì lập dòng điều chỉnh ở kỳ sau, hoặc hủy chốt có lý do khi chưa chi và kỳ quản trị chưa khóa.</p>}
      {kind === 'HUY_CHOT' && <p>Hủy chốt đảo phần chi phí đã ghi sổ, trả tạm ứng đã trừ, chứng từ kế toán đã xuất chuyển sang “cần hủy”.</p>}
      {(kind === 'DUYET' || kind === 'TRA_LAI') && <TextArea label={kind === 'TRA_LAI' ? 'Ý kiến (bắt buộc)' : 'Ý kiến'} value={text} onChange={(e) => setText(e.target.value)} />}
      {kind === 'HUY_CHOT' && <TextArea label="Lý do hủy chốt (bắt buộc)" value={text} onChange={(e) => setText(e.target.value)} />}
      {kind === 'DA_CHI' && (
        <>
          <DateInput label="Ngày chi" value={date} onChange={(e) => setDate(e.target.value)} />
          <TextInput label="Số chứng từ chi" value={text} onChange={(e) => setText(e.target.value)} />
        </>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Thẻ Bảng lương

function SheetTab({ p, canEdit, reload }: { p: PeriodDetail; canEdit: boolean; reload: () => void }) {
  const [edit, setEdit] = useState<{ line: PeriodLine; comp: PeriodComponent; item: LineItem } | null>(null);
  const [bulk, setBulk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const takeColumn = async (comp: PeriodComponent) => {
    const targets = suggestTargets(p.dong, comp.id);
    if (targets.length === 0) return;
    setBulk(`Đang lấy gợi ý cột ${comp.ten}: 0/${targets.length}`);
    setError(null);
    const failed: string[] = [];
    for (const [i, t] of targets.entries()) {
      try {
        await api.put(`/bang-luong/${p.id}/dong/${t.lineId}/khoan/${comp.id}`, { layGoiY: true, lyDo: 'Lấy gợi ý cả cột' });
      } catch (e) {
        failed.push(`${t.hoTen}: ${errorText(e)}`);
      }
      setBulk(`Đang lấy gợi ý cột ${comp.ten}: ${i + 1}/${targets.length}`);
    }
    setBulk(null);
    if (failed.length) setError(`Không lấy được gợi ý cho ${failed.length} dòng. ${failed.join(' ')}`);
    reload();
  };
  // M20-6c (docs/53 mục 4.6): lấy gợi ý thưởng từ KPI cá nhân đã duyệt vào thành phần thưởng theo KPI (máy chủ chọn bộ, tính tiền, nguồn).
  const pullKpi = async () => {
    setBulk('Đang lấy gợi ý thưởng từ KPI…');
    setError(null);
    try {
      const res = await api.post<{ layThuongKpi: { daLay: unknown[]; boQua: { hoTen: string; lyDo: string }[] } }>(`/bang-luong/${p.id}/lay-thuong-kpi`, {});
      const skipped = res.layThuongKpi.boQua;
      if (skipped.length) setError(`Đã lấy cho ${res.layThuongKpi.daLay.length} người; bỏ qua ${skipped.length}: ${skipped.map((x) => `${x.hoTen} — ${x.lyDo}`).join(' ')}`);
    } catch (e) {
      setError(errorText(e));
    }
    setBulk(null);
    reload();
  };
  const salaries = (f: (l: PeriodLine) => string | null) => sumMoney(p.dong.map(f));
  const columns: Column<PeriodLine>[] = [
    { key: 'nv', header: 'Nhân viên', wide: true, render: (l) => <><strong>{l.hoTen}</strong><div className="ui-chu-nho">{l.ma}{l.laCuaToi ? ' · dòng của bạn' : ''}</div></> },
    { key: 'cong', header: 'Công', numeric: true, render: (l) => `${dayText(l.congTinhLuong)}/${dayText(l.congChuan)}` },
    ...p.thanhPhan.map((c): Column<PeriodLine> => ({
      key: c.id,
      header: c.ten,
      numeric: true,
      render: (l) => {
        const it = itemOf(l, c.id);
        if (!it) return '—';
        const label = `${l.hoTen}, ${c.ten}: ${it.soTien === null ? HIDDEN_TEXT : `${formatMoney(it.soTien)} đồng`} (${SOURCE_LABELS[it.nguon]}${it.daSuaTay ? ', đã sửa tay' : ''})`;
        const body = (
          <>
            {it.soTien === null ? <span className="ui-chu-phu">{l.tongThuNhap === null ? HIDDEN_TEXT : 'trống'}</span> : formatMoney(it.soTien)}
            {it.nguon === 'GOI_Y_CHUA_XAC_NHAN' && <span className="ui-chu-nho" title="Gợi ý chưa được pháp chế xác nhận"> ⚠ gợi ý</span>}
            {it.nguon === 'NHAP_TAY' && <span className="ui-chu-nho"> ✎</span>}
            {it.goiY !== null && it.nguon !== 'GOI_Y_CHUA_XAC_NHAN' && <div className="ui-chu-nho">gợi ý {formatMoney(it.goiY)}</div>}
          </>
        );
        const editable = canEdit && !l.laCuaToi && l.tongThuNhap !== null;
        return editable ? <Button variant="chu" className="ui-o-sua" aria-label={label} onClick={() => setEdit({ line: l, comp: c, item: it })}>{body}</Button> : <span aria-label={label}>{body}</span>;
      },
    })),
    { key: 'tn', header: 'Tổng thu nhập', numeric: true, render: (l) => moneyCell(l.tongThuNhap) },
    { key: 'kt', header: 'Khấu trừ', numeric: true, render: (l) => moneyCell(l.tongKhauTru) },
    { key: 'tu', header: 'Trừ tạm ứng', numeric: true, render: (l) => moneyCell(l.truTamUng) },
    { key: 'thuc', header: 'Thực lĩnh', numeric: true, render: (l) => (l.thucLinh === null ? moneyCell(null) : <strong>{formatMoney(l.thucLinh)}</strong>) },
    { key: 'cty', header: 'Công ty đóng', numeric: true, render: (l) => moneyCell(l.congTyDong) },
  ];
  const suggestCols = canEdit ? p.thanhPhan.filter((c) => c.cachTinh !== 'KPI' && hasSuggestions(p.dong, c.id)) : [];
  return (
    <>
      <KpiRow>
        <Kpi label="Số người" value={p.dong.length} />
        <Kpi label="Tổng thu nhập" value={salaries((l) => l.tongThuNhap) === null ? HIDDEN_TEXT : `${formatMoney(salaries((l) => l.tongThuNhap))} đồng`} />
        <Kpi label="Tổng thực lĩnh" value={salaries((l) => l.thucLinh) === null ? HIDDEN_TEXT : `${formatMoney(salaries((l) => l.thucLinh))} đồng`} />
        <Kpi label="Công ty đóng" value={salaries((l) => l.congTyDong) === null ? HIDDEN_TEXT : `${formatMoney(salaries((l) => l.congTyDong))} đồng`} />
      </KpiRow>
      <Card title="Bảng lương">
        {suggestCols.length > 0 && (
          <div className="ui-thanh" aria-label="Lấy gợi ý cả cột">
            {suggestCols.map((c) => (
              <Button key={c.id} small variant="phu" disabled={bulk !== null || suggestTargets(p.dong, c.id).length === 0} onClick={() => void takeColumn(c)}>
                Lấy gợi ý cả cột {c.ten} ({suggestTargets(p.dong, c.id).length})
              </Button>
            ))}
          </div>
        )}
        {p.coGoiYThuongKpi && (
          <div className="ui-thanh" aria-label="Thưởng theo KPI">
            <Button small variant="phu" disabled={bulk !== null} onClick={() => void pullKpi()}>Lấy gợi ý thưởng từ KPI</Button>
            <span className="ui-chu-nho">{p.bangThuongKpiDaDuyet ? 'Bảng thưởng đã được ban giám đốc duyệt.' : 'Bảng thưởng chưa được duyệt — số lấy về là gợi ý chưa xác nhận.'} Quy chế nội bộ của 368.</span>
          </div>
        )}
        {bulk && <Notice passive>{bulk}</Notice>}
        {error && <Notice tone="loi" onClose={() => setError(null)}>{error}</Notice>}
        <p className="ui-chu-nho">⚠ gợi ý: số theo gợi ý của quy tắc chưa được pháp chế xác nhận · ✎ nhập tay. {canEdit ? 'Bấm vào một ô để sửa; ghi đè số tính tự động phải ghi lý do.' : p.trangThai === 'NHAP' ? '' : 'Kỳ không ở trạng thái nháp — không sửa được.'}</p>
        <DataTable caption={`Bảng lương tháng ${monthLabel(p.thang)}`} rowKey={(l) => l.id} rows={p.dong} columns={columns} empty={{ title: 'Kỳ lương chưa có dòng nào', hint: 'Chưa có nhân viên có hợp đồng hiệu lực trong tháng, hoặc bấm Tính lại sau khi sửa hợp đồng.' }} />
      </Card>
      {edit && <EditItemDialog periodId={p.id} edit={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function EditItemDialog({ periodId, edit, onClose, onSaved }: { periodId: string; edit: { line: PeriodLine; comp: PeriodComponent; item: LineItem }; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(edit.item.soTien ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonNeeded = needsReason(edit.item);
  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await api.put(`/bang-luong/${periodId}/dong/${edit.line.id}/khoan/${edit.comp.id}`, body);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    try {
      const value = amount.trim() === '' ? null : parseMoneyInput(amount, 'Số tiền');
      void send({ soTien: value, lyDo: reason.trim() || null });
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog
      open
      title={`${edit.line.hoTen} — ${edit.comp.ten}`}
      onClose={onClose}
      footer={<Button disabled={busy || (reasonNeeded && !reason.trim())} onClick={save}>Lưu</Button>}
    >
      <p className="ui-chu-phu">Nguồn hiện tại: {SOURCE_LABELS[edit.item.nguon]}{edit.item.daSuaTay ? ` (đã sửa tay${edit.item.lyDoSua ? `: ${edit.item.lyDoSua}` : ''})` : ''}{edit.item.maQuyTac ? ` · quy tắc ${edit.item.maQuyTac}${edit.item.phienBanQuyTac ? ` phiên bản ${edit.item.phienBanQuyTac}` : ''}` : ''}.</p>
      <TextInput label="Số tiền (đồng)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} hint={amount.trim() && /^[\d.\s]+$/.test(amount) ? `${formatMoney(amount.replace(/[\s.]/g, ''))} đồng` : 'Để trống nếu chưa có số.'} />
      <TextArea label={reasonNeeded ? 'Lý do sửa (bắt buộc khi ghi đè số tính tự động)' : 'Lý do sửa'} value={reason} onChange={(e) => setReason(e.target.value)} />
      {edit.item.goiY !== null && (
        <Notice tone="cho">
          Gợi ý theo quy tắc chưa được pháp chế xác nhận: <strong>{formatMoney(edit.item.goiY)} đồng</strong>.{' '}
          <Button small variant="phu" disabled={busy} onClick={() => void send({ layGoiY: true, lyDo: reason.trim() || null })}>Lấy gợi ý</Button>
        </Notice>
      )}
      {edit.item.daSuaTay && <Button small variant="chu" disabled={busy} onClick={() => void send({ boSua: true })}>Bỏ sửa, về cách tính</Button>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Thẻ Kiểm tra, Phân bổ, Luồng duyệt, Xuất

function ChecksTab({ id, status }: { id: string; status: PeriodStatus }) {
  const checks = useLoad(() => api.get<CheckResult>(`/bang-luong/${id}/kiem-tra`), [id, status]);
  return (
    <Status state={checks}>
      {(c) => (
        <>
          <Card title={`Lỗi chặn (${c.chan.length})`} tone={c.chan.length ? 'loi' : undefined}>
            {c.chan.length === 0 ? <p className="ui-chu-phu">Không có lỗi chặn — trình duyệt được.</p> : <CheckGroups items={c.chan} />}
          </Card>
          <Card title={`Cảnh báo (${c.canhBao.length})`} tone={c.canhBao.length ? 'cho' : undefined}>
            {c.canhBao.length === 0 ? <p className="ui-chu-phu">Không có cảnh báo.</p> : <CheckGroups items={c.canhBao} />}
          </Card>
        </>
      )}
    </Status>
  );
}

function CheckGroups({ items }: { items: CheckItem[] }) {
  return (
    <>
      {groupChecks(items).map((g) => (
        <Fragment key={g.loai}>
          <h3 className="ui-tieu-de-nho">{g.ten} ({g.muc.length})</h3>
          <ul className="ui-ds-gon">{g.muc.map((m, i) => <li key={i}>{m.noiDung}</li>)}</ul>
        </Fragment>
      ))}
    </>
  );
}

function SplitTab({ id, status }: { id: string; status: PeriodStatus }) {
  const splits = useLoad(() => api.get<SplitView>(`/bang-luong/${id}/phan-bo`), [id, status]);
  return (
    <Status state={splits}>
      {(s) => s.theoNoi.length === 0 ? (
        <EmptyState title="Chưa có phân bổ chi phí" hint={status === 'DA_CHOT' || status === 'DA_CHI' ? 'Kỳ đã chốt nhưng không có dòng lương.' : 'Phân bổ theo điều động lập khi chốt kỳ lương.'} />
      ) : (
        <>
          <Card title="Theo dự án, đơn vị">
            <DataTable
              caption="Phân bổ theo dự án, đơn vị"
              rowKey={(r) => `${r.duAnId ?? ''}:${r.donViId ?? ''}`}
              rows={s.theoNoi}
              columns={[
                { key: 'ten', header: 'Dự án / đơn vị', wide: true, render: (r) => r.ten },
                { key: 'so', header: 'Số người', numeric: true, render: (r) => r.soNguoi },
                { key: 'tien', header: 'Số tiền (đồng)', numeric: true, render: (r) => formatMoney(r.soTien) },
                { key: 'ghi', header: 'Ghi sổ chi phí dự án (đồng)', numeric: true, render: (r) => (r.duAnId ? formatMoney(r.ghiSoChiPhi) : '—') },
              ]}
            />
            <p className="ui-chu-nho">Phần của người đã có công từ thẻ chấm công công trường không ghi thêm vào sổ chi phí dự án (đã tính theo đơn giá nội bộ).</p>
          </Card>
          {s.theoNguoi && (
            <Card title="Theo từng người">
              <DataTable
                caption="Phân bổ theo từng người"
                rowKey={(r) => `${r.nhanVienId}:${r.ten}`}
                rows={s.theoNguoi}
                columns={[
                  { key: 'nv', header: 'Nhân viên', wide: true, render: (r) => `${r.ma} — ${r.hoTen}` },
                  { key: 'noi', header: 'Dự án / đơn vị', render: (r) => r.ten },
                  { key: 'ty', header: 'Tỷ trọng', numeric: true, render: (r) => `${(r.tyTrongPhanVan / 100).toFixed(2).replace('.', ',')}%` },
                  { key: 'tien', header: 'Số tiền (đồng)', numeric: true, render: (r) => formatMoney(r.soTien) },
                  { key: 'the', header: 'Công từ thẻ M13', render: (r) => (r.coCongTheM13 ? 'Có — không ghi sổ' : '') },
                ]}
              />
            </Card>
          )}
        </>
      )}
    </Status>
  );
}

function ApprovalTab({ p }: { p: PeriodDetail }) {
  return (
    <>
      <Card title="Mốc của kỳ lương">
        <dl className="ui-thong-tin">
          <dt>Trình duyệt</dt><dd>{p.trinhLuc ? formatDate(p.trinhLuc) : 'Chưa trình'}</dd>
          <dt>Duyệt xong</dt><dd>{p.duyetLuc ? formatDate(p.duyetLuc) : '—'}</dd>
          <dt>Chốt</dt><dd>{p.chotLuc ? formatDate(p.chotLuc) : '—'}</dd>
          <dt>Hủy chốt gần nhất</dt><dd>{p.huyChotLuc ? `${formatDate(p.huyChotLuc)} — ${p.lyDoHuyChot ?? ''}` : '—'}</dd>
        </dl>
        <p className="ui-chu-nho">Người lập kỳ lương không duyệt, không chốt kỳ của mình. Ai duyệt ở cấp nào do bảng hạn mức duyệt quyết định.</p>
      </Card>
      <ApprovalFlow key={p.trangThai} loai="BANG_LUONG" chungTuId={p.id} />
    </>
  );
}

interface Slip {
  kyId: string;
  thang: string;
  nhanVienId: string;
  ma: string;
  hoTen: string;
  congTinhLuong: number;
  congChuan: number;
  khoan: { ma: string; ten: string; loai: string; soTien: string | null; nguon: string }[];
  tongThuNhap: string;
  tongKhauTru: string;
  truTamUng: string;
  thucLinh: string;
}

function ExportTab({ p, rights }: { p: PeriodDetail; rights: ReturnType<typeof payrollRights> }) {
  const closed = p.trangThai === 'DA_CHOT' || p.trangThai === 'DA_CHI';
  const [error, setError] = useState<string | null>(null);
  const [slips, setSlips] = useState<Slip[] | null>(null);
  const get = async (path: string, name: string) => {
    setError(null);
    try {
      await downloadFile(path, name);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const loadSlips = async () => {
    setError(null);
    try {
      setSlips((await api.get<{ phieu: Slip[] }>(`/bang-luong/${p.id}/phieu-luong`)).phieu);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <>
      <Card title="Xuất">
        <ul className="ui-ds-gon">
          <li>
            <Button small variant="phu" disabled={!rights.xemLuong} onClick={() => void get(`/bang-luong/${p.id}/xuat-excel`, `bang-luong-${p.thang}.xlsx`)}>Bảng tổng hợp (Excel)</Button>{' '}
            <span className="ui-chu-nho">{rights.xemLuong ? 'Mỗi người một hàng, cột thành phần, thực lĩnh. Có ghi nhật ký truy cập.' : 'Cần quyền xem lương.'}</span>
          </li>
          <li>
            <Button small variant="phu" disabled={!rights.xemLuong || !closed} onClick={() => void loadSlips()}>Phiếu lương</Button>{' '}
            <span className="ui-chu-nho">{closed ? 'Mỗi nhân viên một trang, in hoặc lưu PDF bằng chức năng in của trình duyệt.' : 'Phiếu lương có khi kỳ đã chốt.'}</span>
          </li>
          <li>
            <Button small variant="phu" disabled={!rights.chot || !closed} onClick={() => void get(`/bang-luong/${p.id}/chuyen-khoan/xuat-excel`, `chuyen-khoan-luong-${p.thang}.xlsx`)}>Danh sách chuyển khoản (Excel)</Button>{' '}
            <span className="ui-chu-nho">Chỉ kế toán trưởng, kỳ đã chốt. Bố cục riêng của phần mềm, không phải mẫu của ngân hàng nào; không nối thẳng ngân hàng.</span>
          </li>
        </ul>
        {error && <Notice tone="loi">{error}</Notice>}
      </Card>
      {slips && (
        <Card title={`Phiếu lương tháng ${monthLabel(p.thang)} (${slips.length})`} actions={<Button small onClick={() => window.print()}>In</Button>}>
          {slips.map((s) => (
            <article key={s.nhanVienId} className="ui-phieu-in">
              <h3 className="ui-tieu-de-nho">Phiếu lương tháng {monthLabel(s.thang)} — {s.hoTen} ({s.ma})</h3>
              <dl className="ui-thong-tin">
                <dt>Công tính lương</dt><dd>{dayText(s.congTinhLuong)} / {dayText(s.congChuan)}</dd>
                {s.khoan.map((k) => (<Fragment key={k.ma}><dt>{k.ten}</dt><dd>{k.soTien === null ? '—' : `${formatMoney(k.soTien)} đồng`}{k.nguon === 'GOI_Y_CHUA_XAC_NHAN' ? ' (gợi ý chưa xác nhận)' : ''}</dd></Fragment>))}
                <dt>Tổng thu nhập</dt><dd>{formatMoney(s.tongThuNhap)} đồng</dd>
                <dt>Tổng khấu trừ</dt><dd>{formatMoney(s.tongKhauTru)} đồng</dd>
                <dt>Trừ tạm ứng</dt><dd>{formatMoney(s.truTamUng)} đồng</dd>
                <dt>Thực lĩnh</dt><dd><strong>{formatMoney(s.thucLinh)} đồng</strong></dd>
              </dl>
            </article>
          ))}
        </Card>
      )}
      {!closed && <p className="ui-chu-phu"><ButtonLink small variant="chu" href={href(`nhan-su/luong/${p.id}/kiem-tra`)}>Xem kiểm tra trước khi trình</ButtonLink></p>}
    </>
  );
}
