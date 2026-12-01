// M19-9 (docs/52 mục 6.3; kiểm thử M19 số 8, 17): chấm công văn phòng và ban chỉ huy — lưới tháng (hàng nhân viên theo đơn vị hoặc ban chỉ
// huy dự án, cột ngày; ô từ thẻ M13 và từ đơn nghỉ khác màu, không sửa được), "điền cả tháng theo lịch", cột tổng theo loại, khối "trước
// khi chốt", chốt, mở lại. Điện thoại: danh sách theo ngày, chấm từng ngày. Thẻ "Ngày lễ và phép năm" cho người chốt bảng công.
// Máy chủ quyết định mọi quyền (người chấm toàn công ty; chỉ huy trưởng chỉ chấm dòng của dự án mình cho người được điều động về).
import { useMemo, useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, Notice, PageHeader, SelectInput, StatusBadge, Table, Tabs, TextArea, TextInput } from '../components/ui';
import { formatDate } from '../format';
import { bpLabel, cellClass, cellText, leaveDaysToBp, SOURCE_LABELS, totalsBySymbol, type AttendanceSymbol, type GridCell, type LeaveBalanceView, type SheetPreview, type SheetRow } from '../hr/attendance';
import { hrRights, todayVn, type EmployeeListItem } from '../hr/model';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { hrTabs } from './EmployeesPage';

interface OrgUnit { id: string; code: string; name: string }
interface ProjectRow { id: string; code: string; name: string }

export type AttendanceTab = 'luoi' | 'ngay-le';

/** Tham số phạm vi của bảng công: "DV:<mã>" hoặc "DA:<mã>". */
export function scopeQuery(scope: string, month: string): string | null {
  const [kind, id] = scope.split(':');
  if (!id || (kind !== 'DV' && kind !== 'DA')) return null;
  return `thang=${month}&${kind === 'DV' ? 'donViId' : 'duAnId'}=${id}`;
}

export function OfficeAttendancePage({ tab }: { tab: AttendanceTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = hrRights(me.data);
  const canClose = me.data ? canDo(me.data, 'CHAM_CONG_VP_DUYET', null) : false;
  return (
    <section>
      <PageHeader title="Chấm công văn phòng" />
      {hrTabs('cham-cong', rights)}
      <Tabs
        label="Chấm công văn phòng"
        active={tab}
        items={[
          { id: 'luoi', label: 'Lưới tháng', href: href('nhan-su/cham-cong') },
          ...(canClose ? [{ id: 'ngay-le', label: 'Ngày lễ và phép năm', href: href('nhan-su/cham-cong/ngay-le') }] : []),
        ]}
      />
      {me.data && tab === 'luoi' && <MonthGrid me={me.data} />}
      {me.data && tab === 'ngay-le' && (canClose ? <HolidaysAndLeave /> : <Notice tone="cho">Chỉ người chốt bảng công (toàn công ty) nhập ngày lễ, số ngày phép.</Notice>)}
    </section>
  );
}

// ---------------------------------------------------------------- Lưới tháng

function MonthGrid({ me }: { me: Me }) {
  const narrow = useNarrow();
  const companyKeeper = canDo(me, 'CHAM_CONG_VP_LAP', null);
  const companyViewer = companyKeeper || canDo(me, 'CHAM_CONG_VP_DUYET', null) || canDo(me, 'NHAN_SU_HO_SO_XEM', null);
  const canClose = canDo(me, 'CHAM_CONG_VP_DUYET', null);
  const units = useLoad(() => (companyViewer ? api.get<OrgUnit[]>('/don-vi') : Promise.resolve([] as OrgUnit[])), [companyViewer]);
  const projects = useLoad(() => api.get<ProjectRow[]>('/du-an').catch(() => [] as ProjectRow[]), []);
  const scopeOptions = useMemo(() => [
    ...(units.data ?? []).map((u) => ({ id: `DV:${u.id}`, label: `Đơn vị: ${u.name}` })),
    ...(projects.data ?? []).filter((p) => companyViewer || canDo(me, 'CHAM_CONG_VP_LAP', p.id)).map((p) => ({ id: `DA:${p.id}`, label: `Ban chỉ huy: ${p.code} — ${p.name}` })),
  ], [units.data, projects.data, companyViewer, me]);
  const [scope, setScope] = useState('');
  const [month, setMonth] = useState(todayVn().slice(0, 7));
  const query = scopeQuery(scope, month);
  const symbols = useLoad(() => api.get<AttendanceSymbol[]>('/cham-cong-vp/ky-hieu'), []);
  const sheet = useLoad(() => (query ? api.get<SheetPreview>(`/bang-cong/kiem-tra?${query}`) : Promise.resolve(null)), [query]);
  const projectId = scope.startsWith('DA:') ? scope.slice(3) : null;
  const canKeep = companyKeeper || (projectId !== null && canDo(me, 'CHAM_CONG_VP_LAP', projectId));

  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Phạm vi" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">Chọn đơn vị hoặc ban chỉ huy dự án</option>
          {scopeOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </SelectInput>
        <TextInput label="Tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      </div>
      {!query && <Notice passive>Chọn đơn vị (người chấm toàn công ty) hoặc ban chỉ huy dự án (chỉ huy trưởng) để xem lưới tháng.</Notice>}
      {query && (
        <Status state={sheet}>
          {(data) => data && (
            <SheetView
              data={data}
              symbols={symbols.data ?? []}
              month={month}
              projectId={projectId}
              canKeep={canKeep && data.trangThai !== 'DA_CHOT'}
              canClose={canClose}
              narrow={narrow}
              scopeQuery={query}
              reload={sheet.reload}
            />
          )}
        </Status>
      )}
    </>
  );
}

function SheetView({ data, symbols, month, projectId, canKeep, canClose, narrow, scopeQuery: q, reload }: {
  data: SheetPreview; symbols: AttendanceSymbol[]; month: string; projectId: string | null; canKeep: boolean; canClose: boolean; narrow: boolean; scopeQuery: string; reload: () => void;
}) {
  const [edit, setEdit] = useState<{ row: SheetRow; cell: GridCell } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [closing, setClosing] = useState<'chot' | 'mo-lai' | null>(null);
  const [reason, setReason] = useState('');
  const days = data.dong[0]?.ngay.map((c) => c.ngay) ?? [];
  const missing = data.thieu.ngayChuaCham.length + data.thieu.donNghiChoDuyet.length + data.thieu.theChuaDuyet.length;

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
      if (done) setInfo(done);
      setEdit(null);
      setClosing(null);
      reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const fillAll = () => run(async () => {
    let total = 0;
    for (const r of data.dong) {
      const res = await api.post<{ soNgayDaDien: number }>('/cham-cong-vp/dien-ca-thang', { nhanVienId: r.nhanVienId, thang: month, duAnId: projectId });
      total += res.soNgayDaDien;
    }
    return total;
  }, 'Đã điền các ngày làm việc còn trống theo lịch (không đè ngày đã chấm, ngày có thẻ công trường, ngày lễ).');

  const close = () => run(() => api.post('/bang-cong/chot', { ...Object.fromEntries(new URLSearchParams(q)), lyDo: reason.trim() || null }), 'Đã chốt bảng công.');
  const reopen = () => run(() => api.post(`/bang-cong/${data.bangCongId}/mo-lai`, { lyDo: reason.trim() }), 'Đã mở lại bảng công.');

  return (
    <>
      <div className="ui-thanh">
        <span>{data.phamVi} · tháng {month.split('-').reverse().join('/')} · công chuẩn {data.congChuan}</span>
        <StatusBadge tone={data.trangThai === 'DA_CHOT' ? 'dat' : 'nhap'}>{data.trangThai === 'DA_CHOT' ? 'Đã chốt' : 'Đang mở'}</StatusBadge>
      </div>
      {error && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      {data.trangThai === 'DA_CHOT' && <Notice passive>Bảng công đã chốt: chấm công trong tháng không sửa được. Sửa thì mở lại (có lý do) hoặc điều chỉnh ở tháng sau.</Notice>}
      <div className="ui-thanh">
        {canKeep && <Button variant="phu" disabled={busy || data.dong.length === 0} onClick={() => void fillAll()}>Điền cả tháng theo lịch</Button>}
        {canClose && data.trangThai !== 'DA_CHOT' && <Button disabled={busy} onClick={() => { setReason(''); setClosing('chot'); }}>Chốt bảng công</Button>}
        {canClose && data.trangThai === 'DA_CHOT' && data.bangCongId && <Button variant="phu" disabled={busy} onClick={() => { setReason(''); setClosing('mo-lai'); }}>Mở lại</Button>}
      </div>
      <p className="ui-chu-phu ui-chu-nho">
        Chú thích: ô <span className="ui-o-cong ui-o-cong-the">T</span> lấy từ thẻ chấm công công trường đã duyệt; ô <span className="ui-o-cong ui-o-cong-nghi">PHEP_NAM</span> từ đơn nghỉ đã duyệt — hai loại này không sửa ở đây.
      </p>
      {data.dong.length === 0 ? (
        <Notice passive>Phạm vi này chưa có nhân viên nào trong tháng.</Notice>
      ) : narrow ? (
        <DayList data={data} symbols={symbols} projectId={projectId} canKeep={canKeep} busy={busy} run={run} />
      ) : (
        <Table className="ui-luoi-cong">
            <caption className="ui-an">Lưới chấm công tháng</caption>
            <thead>
              <tr>
                <th scope="col" className="ui-luoi-cong-ten">Nhân viên</th>
                {days.map((d) => <th key={d} scope="col">{d.slice(8, 10)}</th>)}
                <th scope="col" className="num">Công thực tế</th>
                <th scope="col" className="num">Nghỉ có lương</th>
                <th scope="col" className="num">Không lương</th>
                <th scope="col" className="num">Làm thêm (phút)</th>
                <th scope="col">Theo ký hiệu</th>
              </tr>
            </thead>
            <tbody>
              {data.dong.map((r) => {
                const paid = Object.values(r.nghiCoLuong).reduce((s, v) => s + (leaveDaysToBp(v) ?? 0), 0);
                const by = totalsBySymbol(r.ngay);
                return (
                  <tr key={r.nhanVienId}>
                    <th scope="row" className="ui-luoi-cong-ten"><a href={href(`nhan-su/${r.nhanVienId}/cham-cong`)}>{r.hoTen}</a></th>
                    {r.ngay.map((c) => (
                      <td key={c.ngay}>
                        <Button
                          variant="chu"
                          className={cellClass(c)}
                          aria-label={`${r.hoTen} ngày ${formatDate(c.ngay)}: ${cellText(c) || 'chưa chấm'}${c.chiDoc ? ` (${SOURCE_LABELS[c.nguon] ?? c.nguon}, chỉ xem)` : ''}`}
                          disabled={!canKeep || c.chiDoc || busy}
                          onClick={() => setEdit({ row: r, cell: c })}
                        >
                          {cellText(c)}
                        </Button>
                      </td>
                    ))}
                    <td className="num">{r.congThucTe}</td>
                    <td className="num">{bpLabel(paid)}</td>
                    <td className="num">{r.congKhongLuong}</td>
                    <td className="num">{r.phutLamThemThuong + r.phutLamThemNgayNghi + r.phutLamThemNgayLe}</td>
                    <td className="ui-cot-rong">{Object.entries(by).map(([k, v]) => `${k === 'THE' ? 'Thẻ' : k}: ${v}`).join(' · ') || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
        </Table>
      )}
      <Card title="Trước khi chốt">
        {missing === 0 && data.pl52.length === 0 && <p>Không còn mục thiếu.</p>}
        {data.thieu.ngayChuaCham.length > 0 && (
          <>
            <h4>Ngày làm việc chưa chấm</h4>
            <ul className="ui-ds-gon">{data.thieu.ngayChuaCham.map((x) => <li key={x.nhanVienId}>{x.hoTen}: {x.ngay.map((d) => d.slice(8, 10)).join(', ')}</li>)}</ul>
          </>
        )}
        {data.thieu.donNghiChoDuyet.length > 0 && (
          <>
            <h4>Đơn nghỉ chờ duyệt</h4>
            <ul className="ui-ds-gon">{data.thieu.donNghiChoDuyet.map((x) => <li key={x.id}>{x.hoTen}: {formatDate(x.tuNgay)} – {formatDate(x.denNgay)} (<a href={href('nhan-su/don-nghi')}>mở đơn nghỉ</a>)</li>)}</ul>
          </>
        )}
        {data.thieu.theChuaDuyet.length > 0 && (
          <>
            <h4>Thẻ chấm công công trường chưa duyệt</h4>
            <ul className="ui-ds-gon">{data.thieu.theChuaDuyet.map((x) => <li key={`${x.theId}:${x.hoTen}`}>{x.hoTen}: ngày {formatDate(x.ngay)} (<a href={href(`cham-cong/${x.theId}`)}>mở thẻ</a>)</li>)}</ul>
          </>
        )}
        {data.pl52.length > 0 && (
          <>
            <h4>Giờ làm thêm (PL-52, chỉ cảnh báo)</h4>
            <ul className="ui-ds-gon">{data.pl52.map((x) => <li key={x.nhanVienId}>{x.hoTen}: {x.noiDung.join('; ')}</li>)}</ul>
          </>
        )}
      </Card>
      {edit && <CellDialog row={edit.row} cell={edit.cell} symbols={symbols} projectId={projectId} busy={busy} error={error} onClose={() => setEdit(null)} run={run} month={month} />}
      <Dialog
        open={closing !== null}
        title={closing === 'chot' ? 'Chốt bảng công' : 'Mở lại bảng công'}
        onClose={() => setClosing(null)}
        footer={<Button disabled={busy || (closing === 'mo-lai' && !reason.trim()) || (closing === 'chot' && missing > 0 && !reason.trim())} onClick={() => void (closing === 'chot' ? close() : reopen())}>{closing === 'chot' ? 'Chốt' : 'Mở lại'}</Button>}
      >
        {error && <Notice tone="loi">{error}</Notice>}
        {closing === 'chot' && missing > 0 && <Notice tone="cho">Còn {missing} mục thiếu ở khối "Trước khi chốt" — muốn chốt vẫn được nhưng phải ghi lý do.</Notice>}
        {closing === 'chot' && <p className="ui-chu-phu">Sau khi chốt, bảng công không đổi khi số gốc đổi; kỳ quản trị đã khóa thì không mở lại được.</p>}
        <TextArea label={closing === 'mo-lai' ? 'Lý do mở lại' : 'Lý do (khi còn mục thiếu)'} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Dialog>
    </>
  );
}

function CellDialog({ row, cell, symbols, projectId, busy, error, onClose, run, month }: {
  row: SheetRow; cell: GridCell; symbols: AttendanceSymbol[]; projectId: string | null; busy: boolean; error: string | null; onClose: () => void;
  run: (action: () => Promise<unknown>, done?: string) => Promise<void>; month: string;
}) {
  const [symbol, setSymbol] = useState(cell.kyHieu ?? symbols.find((s) => s.loai === 'DI_LAM')?.ma ?? '');
  const [overtime, setOvertime] = useState('0');
  const [note, setNote] = useState('');
  const save = () => run(() => api.put('/cham-cong-vp', { nhanVienId: row.nhanVienId, ngay: cell.ngay, kyHieu: symbol, phutLamThem: Number(overtime || '0'), duAnId: projectId, ghiChu: note.trim() || null }));
  const remove = () => run(async () => {
    const grid = await api.get<{ ngay: { ngay: string; id: string | null }[] }>(`/cham-cong-vp?nhanVienId=${row.nhanVienId}&thang=${month}`);
    const id = grid.ngay.find((d) => d.ngay === cell.ngay)?.id;
    if (id) await api.delete(`/cham-cong-vp/${id}`);
  });
  return (
    <Dialog
      open
      title={`${row.hoTen} — ${formatDate(cell.ngay)}`}
      onClose={onClose}
      footer={
        <>
          {cell.nguon === 'NHAP_TAY' && <Button variant="nguy-hiem" disabled={busy} onClick={() => void remove()}>Xóa ô này</Button>}
          <Button disabled={busy || !symbol} onClick={() => void save()}>Lưu</Button>
        </>
      }
    >
      {error && <Notice tone="loi">{error}</Notice>}
      <SelectInput label="Ký hiệu công" value={symbol} onChange={(e) => setSymbol(e.target.value)}>
        {symbols.filter((s) => s.loai !== 'LE').map((s) => <option key={s.ma} value={s.ma}>{s.ma} — {s.ten}</option>)}
      </SelectInput>
      <TextInput label="Phút làm thêm" inputMode="numeric" value={overtime} onChange={(e) => setOvertime(e.target.value.replace(/\D/g, '').slice(0, 4))} />
      <TextInput label="Ghi chú" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="ui-chu-phu ui-chu-nho">Giờ làm thêm vượt ngưỡng PL-52 (nếu pháp chế đã nhập) chỉ cảnh báo, vẫn lưu được.</p>
    </Dialog>
  );
}

/** Điện thoại: chọn một ngày, mỗi người một dòng chọn ký hiệu (bấm một lần là lưu). */
function DayList({ data, symbols, projectId, canKeep, busy, run }: { data: SheetPreview; symbols: AttendanceSymbol[]; projectId: string | null; canKeep: boolean; busy: boolean; run: (action: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const days = data.dong[0]?.ngay ?? [];
  const today = todayVn();
  const [dayIso, setDayIso] = useState(days.some((d) => d.ngay === today) ? today : (days[0]?.ngay ?? ''));
  return (
    <Card title="Chấm theo ngày">
      <SelectInput label="Ngày" value={dayIso} onChange={(e) => setDayIso(e.target.value)}>
        {days.map((d) => <option key={d.ngay} value={d.ngay}>{formatDate(d.ngay)}{d.loaiNgay === 'LE' ? ' (lễ)' : d.loaiNgay === 'NGHI_TUAN' ? ' (nghỉ tuần)' : ''}</option>)}
      </SelectInput>
      <ul className="ui-ds-gon ui-cham-ngay">
        {data.dong.map((r) => {
          const c = r.ngay.find((x) => x.ngay === dayIso);
          if (!c) return null;
          return (
            <li key={r.nhanVienId}>
              <span>{r.hoTen}</span>
              {c.chiDoc || !canKeep ? (
                <StatusBadge tone={c.nguon === 'THE_CHAM_CONG' ? 'tin' : c.nguon === 'DON_NGHI' ? 'cho' : 'nhap'}>{cellText(c) || 'Chưa chấm'}{c.chiDoc ? ` · ${SOURCE_LABELS[c.nguon]}` : ''}</StatusBadge>
              ) : (
                <SelectInput
                  label={`Ký hiệu của ${r.hoTen}`}
                  value={c.kyHieu ?? ''}
                  disabled={busy}
                  onChange={(e) => e.target.value && void run(() => api.put('/cham-cong-vp', { nhanVienId: r.nhanVienId, ngay: c.ngay, kyHieu: e.target.value, duAnId: projectId }))}
                >
                  <option value="">Chưa chấm</option>
                  {symbols.filter((s) => s.loai !== 'LE').map((s) => <option key={s.ma} value={s.ma}>{s.ma}</option>)}
                </SelectInput>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- Ngày lễ và phép năm

interface HolidayList { nam: number; ghiChu: string; ngayLe: { id: string; ngay: string; ten: string; huongLuong: boolean }[] }

function HolidaysAndLeave() {
  const [year, setYear] = useState(todayVn().slice(0, 4));
  const holidays = useLoad(() => api.get<HolidayList>(`/ngay-le?nam=${year}`), [year]);
  const [draft, setDraft] = useState({ ngay: '', ten: '', huongLuong: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      holidays.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card title="Ngày lễ">
        <TextInput label="Năm" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <Status state={holidays}>
          {(h) => (
            <>
              <Notice passive title="CHUA-DOI-CHIEU">{h.ghiChu}</Notice>
              <DataTable caption="Ngày lễ" rowKey={(r) => r.id} rows={h.ngayLe} empty={{ title: 'Chưa nhập ngày lễ của năm này' }} columns={[
                { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
                { key: 'ten', header: 'Tên', wide: true, render: (r) => r.ten },
                { key: 'luong', header: 'Hưởng lương', render: (r) => (r.huongLuong ? 'Có' : 'Không') },
                { key: 'xoa', header: '', render: (r) => <Button small variant="chu" disabled={busy} onClick={() => void run(() => api.delete(`/ngay-le/${r.id}`))}>Xóa</Button> },
              ]} />
            </>
          )}
        </Status>
        {error && <Notice tone="loi">{error}</Notice>}
        <div className="ui-thanh">
          <DateInput label="Ngày" value={draft.ngay} onChange={(e) => setDraft({ ...draft, ngay: e.target.value })} />
          <TextInput label="Tên ngày lễ" value={draft.ten} onChange={(e) => setDraft({ ...draft, ten: e.target.value })} />
          <CheckInput checked={draft.huongLuong} onChange={(e) => setDraft({ ...draft, huongLuong: e.target.checked })}>Hưởng lương</CheckInput>
          <Button variant="phu" disabled={busy || !draft.ngay || !draft.ten.trim()} onClick={() => void run(async () => { await api.post('/ngay-le', { ...draft, ten: draft.ten.trim() }); setDraft({ ngay: '', ten: '', huongLuong: true }); })}>Thêm ngày lễ</Button>
        </div>
      </Card>
      <LeaveBalanceCard year={year} />
    </>
  );
}

function LeaveBalanceCard({ year }: { year: string }) {
  const people = useLoad(() => api.get<EmployeeListItem[]>('/nhan-vien'), []);
  const [employee, setEmployee] = useState('');
  const balance = useLoad(() => (employee && /^\d{4}$/.test(year) ? api.get<LeaveBalanceView>(`/nhan-vien/${employee}/phep-nam?nam=${year}`) : Promise.resolve(null)), [employee, year]);
  const [form, setForm] = useState({ duocHuong: '', chuyenSang: '0', canCu: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    const entitled = leaveDaysToBp(form.duocHuong);
    const carried = leaveDaysToBp(form.chuyenSang || '0');
    if (entitled === null || carried === null) {
      setError('Số ngày phép là số, phần lẻ dùng dấu phẩy (ví dụ 12 hoặc 12,5).');
      return;
    }
    if (!form.canCu.trim()) {
      setError('Cần ghi căn cứ số ngày phép.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.put(`/nhan-vien/${employee}/phep-nam/${year}`, { duocHuongPhanVan: entitled, chuyenSangPhanVan: carried, canCu: form.canCu.trim() });
      balance.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={`Phép năm ${year}`}>
      <p className="ui-chu-phu ui-chu-nho">Phòng nhân sự nhập số ngày được hưởng có căn cứ; phần mềm không tự tính theo thâm niên (PL-58, CHUA-DOI-CHIEU).</p>
      <SelectInput label="Nhân viên" value={employee} onChange={(e) => setEmployee(e.target.value)}>
        <option value="">Chọn nhân viên</option>
        {(people.data ?? []).filter((p) => p.trangThai !== 'DA_NGHI').map((p) => <option key={p.id} value={p.id}>{p.ma} — {p.hoTen}</option>)}
      </SelectInput>
      {employee && (
        <Status state={balance}>
          {(b) => b && (
            <>
              <dl className="ui-thong-tin">
                <dt>Được hưởng</dt><dd>{b.daNhap ? `${b.duocHuong} ngày` : 'Chưa nhập'}</dd>
                <dt>Chuyển sang</dt><dd>{b.chuyenSang} ngày</dd>
                <dt>Đã dùng</dt><dd>{b.daDung} ngày</dd>
                <dt>Còn lại</dt><dd>{b.conLai} ngày</dd>
                {b.canCu && (<><dt>Căn cứ</dt><dd>{b.canCu}</dd></>)}
              </dl>
              {error && <Notice tone="loi">{error}</Notice>}
              <div className="ui-thanh">
                <TextInput label="Số ngày được hưởng" value={form.duocHuong} onChange={(e) => setForm({ ...form, duocHuong: e.target.value })} />
                <TextInput label="Chuyển từ năm trước" value={form.chuyenSang} onChange={(e) => setForm({ ...form, chuyenSang: e.target.value })} />
                <TextInput label="Căn cứ" value={form.canCu} onChange={(e) => setForm({ ...form, canCu: e.target.value })} />
                <Button variant="phu" disabled={busy} onClick={() => void save()}>Lưu số phép</Button>
              </div>
            </>
          )}
        </Status>
      )}
    </Card>
  );
}
