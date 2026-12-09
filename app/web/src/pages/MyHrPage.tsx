// M19-9 (docs/52 mục 6.7, 4.10; kiểm thử M19 số 17): trang "Của tôi" — mọi người có hồ sơ nhân viên nối tài khoản (trên điện thoại mở từ
// "Thêm"): công tháng này, phép còn lại, gửi đơn nghỉ, phiếu lương các kỳ đã chốt, hợp đồng, chứng chỉ sắp hết hạn, khóa đào tạo được giao.
// Chỉ đọc dữ liệu của chính mình qua các đường dẫn máy chủ đã mở cho "chính mình" (không cần quyền thêm). Vùng bấm tối thiểu 44px; không
// dùng bảng nhiều cột để không tràn ngang ở 390px.
// M20-7b (docs/53 mục 6.4 số 4): khối "KPI kỳ này" — điểm tạm tính, bước đang chờ, nút tự đánh giá (máy chủ kiểm đúng người, đúng bước).
import { Fragment, useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DateInput, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextArea } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { leaveProblems, leaveSymbols, sumCells, waitingForMe, type AttendanceSymbol, type LeaveBalanceView, type LeaveRow } from '../hr/attendance';
import { CONTRACT_STATUS_LABELS, contractTone, HIDDEN_TEXT, SALARY_UNIT_LABELS, STATUS_LABELS, todayVn, TRAINING_RESULT_LABELS, type ContractSummary, type ContractTermsView, type EmployeeDetail } from '../hr/model';
import { formatPointText, pickCurrentPersonal, REVIEW_STEP_LABEL, STATUS_LABEL, type KpiCardDetail, type PersonalList } from '../kpi/model';
import { href } from '../router';
import { MergedNotice } from '../ux/MergedNotice';
import { MorningBriefCard } from '../command/MorningBrief';
import { RegulationBanner, StepDialog } from './KpiPersonal';
import { LeaveTable } from './LeavePage';

interface Payslip { kyId: string; thang: string; congTinhLuong: number; congChuan: number; khoan: { ma: string; ten: string; loai: string; soTien: string | null }[]; tongThuNhap: string; tongKhauTru: string; truTamUng: string; thucLinh: string }
interface Cert { id: string; tenLoai: string; so: string | null; ngayHetHan: string | null; trangThai: 'CON_HAN' | 'SAP_HET_HAN' | 'HET_HAN'; nhanTrangThai: string }
interface Training { id: string; buoi: { khoa: { ten: string }; ngay: string | null; diaDiem: string | null }; ketQua: string }

export function MyHrPage() {
  const me = useLoad(() => api.get<EmployeeDetail | null>('/nhan-vien/cua-toi').catch((e: unknown) => {
    if (errorText(e).includes('chưa nối')) return null;
    throw e;
  }), []);
  return (
    <section>
      <PageHeader title="Của tôi" />
      <MergedNotice name="Của tôi" />
      {/* M22-3 (docs/55 mục 6.6): bản tin sáng — chỉ hiện với người được nhận (không cần nối hồ sơ nhân viên). */}
      <MorningBriefCard />
      <Status state={me}>
        {(e) => e ? <Mine e={e} /> : null}
      </Status>
      {me.data === null && !me.loading && !me.error && <Notice passive>Tài khoản của bạn chưa nối với hồ sơ nhân viên nào. Phòng nhân sự nối tài khoản ở hồ sơ nhân viên.</Notice>}
    </section>
  );
}

function Mine({ e }: { e: EmployeeDetail }) {
  const month = todayVn().slice(0, 7);
  const year = month.slice(0, 4);
  const grid = useLoad(() => api.get<{ congChuan: string; ngay: { cong: string }[] }>(`/cham-cong-vp?nhanVienId=${e.id}&thang=${month}`), [e.id, month]);
  const balance = useLoad(() => api.get<LeaveBalanceView>(`/nhan-vien/${e.id}/phep-nam?nam=${year}`), [e.id, year]);
  const leaves = useLoad(() => api.get<LeaveRow[]>('/don-nghi'), []);
  const symbols = useLoad(() => api.get<AttendanceSymbol[]>('/cham-cong-vp/ky-hieu'), []);
  const slips = useLoad(() => api.get<{ phieu: Payslip[] }>('/phieu-luong-cua-toi'), []);
  const contracts = useLoad(() => api.get<(ContractSummary & { hieuLucHomNay: ContractTermsView | null })[]>(`/nhan-vien/${e.id}/hop-dong-lao-dong`), [e.id]);
  const certs = useLoad(() => api.get<Cert[]>(`/nhan-vien/${e.id}/chung-chi`), [e.id]);
  const training = useLoad(() => api.get<Training[]>(`/nhan-vien/${e.id}/dao-tao`), [e.id]);
  const mineLeaves = (leaves.data ?? []).filter((l) => l.nhanVienId === e.id);
  const toApprove = waitingForMe(leaves.data ?? [], e.id).length;
  const expiring = (certs.data ?? []).filter((c) => c.trangThai !== 'CON_HAN');
  const pendingTraining = (training.data ?? []).filter((t) => t.ketQua === 'CHUA_CO');
  const current = (contracts.data ?? []).find((c) => c.trangThai === 'HIEU_LUC' && c.hieuLucHomNay);

  return (
    <>
      <p>{e.hoTen} · {e.chucDanh?.ten ?? 'chưa có chức danh'} · {e.donVi.ten} · {STATUS_LABELS[e.trangThai]}</p>
      <KpiRow>
        <Kpi label={`Công tháng ${month.slice(5)}`} value={grid.data ? sumCells(grid.data.ngay) : '…'} note={grid.data ? `Công chuẩn ${grid.data.congChuan}` : undefined} />
        <Kpi label={`Phép còn lại ${year}`} value={balance.data ? balance.data.conLai : '…'} note={balance.data && !balance.data.daNhap ? 'Phòng nhân sự chưa nhập số phép' : undefined} />
        <Kpi label="Chứng chỉ sắp hết, đã hết" value={certs.data ? expiring.length : '…'} tone={expiring.length ? 'cho' : undefined} />
      </KpiRow>
      <MyKpiCard employeeId={e.id} />
      {toApprove > 0 && <Notice tone="cho">Có {toApprove} đơn nghỉ đang chờ bạn duyệt. <a href={href('nhan-su/don-nghi')}>Mở danh sách chờ duyệt</a></Notice>}

      <Card title="Gửi đơn nghỉ">
        <LeaveForm employeeId={e.id} symbols={symbols.data ?? []} onSent={leaves.reload} />
      </Card>

      <Card title="Đơn nghỉ của tôi">
        <Status state={leaves}>{() => <LeaveTable rows={mineLeaves} symbols={symbols.data ?? []} decide={false} reload={leaves.reload} empty="Bạn chưa có đơn nghỉ nào" />}</Status>
      </Card>

      <Card title="Phiếu lương các kỳ đã chốt">
        <Status state={slips}>
          {(s) => s.phieu.length === 0 ? <p className="ui-chu-phu">Chưa có phiếu lương nào.</p> : (
            <ul className="ui-ds-the">
              {s.phieu.map((p) => (
                <li key={p.kyId}>
                  <Collapsible title={`Tháng ${p.thang.slice(5)}/${p.thang.slice(0, 4)} — thực lĩnh ${formatMoney(p.thucLinh)} đồng`}>
                    <dl className="ui-thong-tin">
                      <dt>Công tính lương</dt><dd>{String(p.congTinhLuong).replace('.', ',')} / {String(p.congChuan).replace('.', ',')}</dd>
                      {p.khoan.map((k) => (<Fragment key={k.ma}><dt>{k.ten}</dt><dd>{k.soTien === null ? '—' : `${formatMoney(k.soTien)} đồng`}</dd></Fragment>))}
                      <dt>Tổng thu nhập</dt><dd>{formatMoney(p.tongThuNhap)} đồng</dd>
                      <dt>Tổng khấu trừ</dt><dd>{formatMoney(p.tongKhauTru)} đồng</dd>
                      <dt>Trừ tạm ứng</dt><dd>{formatMoney(p.truTamUng)} đồng</dd>
                      <dt>Thực lĩnh</dt><dd><strong>{formatMoney(p.thucLinh)} đồng</strong></dd>
                    </dl>
                  </Collapsible>
                </li>
              ))}
            </ul>
          )}
        </Status>
      </Card>

      <Card title="Hợp đồng lao động">
        <Status state={contracts}>
          {(rows) => rows.length === 0 ? <p className="ui-chu-phu">Chưa có hợp đồng lao động.</p> : (
            <ul className="ui-ds-gon">
              {rows.map((c) => (
                <li key={c.id}>
                  <StatusBadge tone={contractTone(c.trangThai)}>{CONTRACT_STATUS_LABELS[c.trangThai]}</StatusBadge> {c.so} — {c.tenLoai}, {formatDate(c.hieuLucTu)} – {c.denNgayThucTe ? formatDate(c.denNgayThucTe) : 'không thời hạn'}
                  {c === current && c.hieuLucHomNay && <span className="ui-chu-phu"> · lương {c.hieuLucHomNay.luong === null ? HIDDEN_TEXT : `${formatMoney(c.hieuLucHomNay.luong)} ${SALARY_UNIT_LABELS[c.hieuLucHomNay.donViLuong]}`}</span>}
                </li>
              ))}
            </ul>
          )}
        </Status>
      </Card>

      <Card title="Chứng chỉ sắp hết hạn">
        <Status state={certs}>
          {() => expiring.length === 0 ? <p className="ui-chu-phu">Không có chứng chỉ sắp hết hoặc đã hết hạn.</p> : (
            <ul className="ui-ds-gon">
              {expiring.map((c) => <li key={c.id}><StatusBadge tone={c.trangThai === 'HET_HAN' ? 'loi' : 'cho'}>{c.nhanTrangThai}</StatusBadge> {c.tenLoai}{c.so ? ` số ${c.so}` : ''} — hết hạn {formatDate(c.ngayHetHan)}</li>)}
            </ul>
          )}
        </Status>
      </Card>

      <Card title="Khóa đào tạo được giao">
        <Status state={training}>
          {() => pendingTraining.length === 0 ? <p className="ui-chu-phu">Không có khóa đào tạo nào đang chờ.</p> : (
            <ul className="ui-ds-gon">
              {pendingTraining.map((t) => <li key={t.id}>{t.buoi.khoa.ten} — {formatDate(t.buoi.ngay)}{t.buoi.diaDiem ? `, ${t.buoi.diaDiem}` : ''} ({TRAINING_RESULT_LABELS[t.ketQua] ?? t.ketQua})</li>)}
            </ul>
          )}
        </Status>
      </Card>
      <p><a href={href(`nhan-su/${e.id}`)}>Xem đủ hồ sơ của tôi</a></p>
    </>
  );
}

function MyKpiCard({ employeeId }: { employeeId: string }) {
  const list = useLoad(() => api.get<PersonalList>(`/chi-tieu/ca-nhan?nhanVienId=${employeeId}`).catch(() => null), [employeeId]);
  const current = list.data ? pickCurrentPersonal(list.data.bo, todayVn()) : null;
  const detail = useLoad(() => (current ? api.get<KpiCardDetail>(`/chi-tieu/bo/${current.id}`) : Promise.resolve(null)), [current?.id ?? '']);
  const [selfReview, setSelfReview] = useState(false);
  if (list.loading || list.data === null) return null;
  if (!current) return <Card title="KPI kỳ này"><p className="ui-chu-phu">Bạn chưa có bộ chỉ tiêu cá nhân nào.</p></Card>;
  const d = detail.data;
  const live = current.trangThai === 'NHAP' || current.trangThai === 'DANG_THEO_DOI';
  const pending = d?.buocDangCho ?? current.buocDangCho;
  return (
    <Card title={`KPI kỳ này — ${formatDate(current.tuNgay)} – ${formatDate(current.denNgay)}`} actions={pending === 'TU_DANH_GIA' && d ? <Button small onClick={() => setSelfReview(true)}>Tự đánh giá</Button> : undefined}>
      <RegulationBanner notice={list.data?.quyChe} />
      <KpiRow>
        <Kpi label={live ? 'Điểm tạm tính' : 'Tổng điểm'} value={d ? formatPointText(d.tongDiem) : '…'} />
        <Kpi label="Bước đang chờ" value={pending ? REVIEW_STEP_LABEL[pending] : STATUS_LABEL[current.trangThai]?.text ?? current.trangThai} tone={pending === 'TU_DANH_GIA' ? 'cho' : undefined} note={pending && d?.hanBuoc?.[pending] ? `Hạn ${formatDate(d.hanBuoc[pending])}` : undefined} />
        {(d?.xepLoai ?? current.xepLoai) && <Kpi label="Xếp loại" value={d?.xepLoai ?? current.xepLoai ?? '—'} />}
      </KpiRow>
      <p><a href={href(`chi-tieu/bo/${current.id}`)}>Xem bộ chỉ tiêu của tôi</a></p>
      {selfReview && d && (
        <StepDialog
          card={d}
          step="TU_DANH_GIA"
          onClose={() => setSelfReview(false)}
          onDone={() => {
            setSelfReview(false);
            list.reload();
            detail.reload();
          }}
        />
      )}
    </Card>
  );
}

function LeaveForm({ employeeId, symbols, onSent }: { employeeId: string; symbols: AttendanceSymbol[]; onSent: () => void }) {
  const kinds = leaveSymbols(symbols);
  const [d, setD] = useState({ kyHieu: '', tuNgay: '', denNgay: '', nuaNgayDau: false, nuaNgayCuoi: false, lyDo: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const send = async () => {
    const problems = leaveProblems(d);
    setDone(null);
    if (problems.length) {
      setError(problems.join(' '));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<LeaveRow>('/don-nghi', { nhanVienId: employeeId, kyHieu: d.kyHieu, tuNgay: d.tuNgay, denNgay: d.denNgay, nuaNgayDau: d.nuaNgayDau, nuaNgayCuoi: d.nuaNgayCuoi, lyDo: d.lyDo.trim() || null });
      const sent = await api.post<LeaveRow & { canhBao?: string[] }>(`/don-nghi/${created.id}/gui`);
      setDone(`Đã gửi đơn nghỉ ${sent.soNgay} ngày, chờ duyệt.${sent.canhBao?.length ? ` ${sent.canhBao.join(' ')}` : ''}`);
      setD({ kyHieu: '', tuNgay: '', denNgay: '', nuaNgayDau: false, nuaNgayCuoi: false, lyDo: '' });
      onSent();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(ev) => { ev.preventDefault(); void send(); }}>
      {error && <Notice tone="loi">{error}</Notice>}
      {done && <Notice tone="dat">{done}</Notice>}
      <SelectInput label="Loại nghỉ" value={d.kyHieu} onChange={(ev) => setD({ ...d, kyHieu: ev.target.value })}>
        <option value="">Chọn loại nghỉ</option>
        {kinds.map((k) => <option key={k.ma} value={k.ma}>{k.ten}{k.truPhepNam ? ' (trừ phép năm)' : ''}</option>)}
      </SelectInput>
      <DateInput label="Từ ngày" value={d.tuNgay} onChange={(ev) => setD({ ...d, tuNgay: ev.target.value, denNgay: d.denNgay || ev.target.value })} />
      <CheckInput checked={d.nuaNgayDau} onChange={(ev) => setD({ ...d, nuaNgayDau: ev.target.checked })}>Ngày đầu nghỉ nửa ngày</CheckInput>
      <DateInput label="Đến ngày" value={d.denNgay} onChange={(ev) => setD({ ...d, denNgay: ev.target.value })} />
      <CheckInput checked={d.nuaNgayCuoi} onChange={(ev) => setD({ ...d, nuaNgayCuoi: ev.target.checked })}>Ngày cuối nghỉ nửa ngày</CheckInput>
      <TextArea label="Lý do" value={d.lyDo} onChange={(ev) => setD({ ...d, lyDo: ev.target.value })} />
      <Button type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi đơn nghỉ'}</Button>
    </form>
  );
}
