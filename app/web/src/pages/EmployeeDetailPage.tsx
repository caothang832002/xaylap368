// M19-8 (docs/52 mục 6.1, 4.10; kiểm thử M19 số 17 — phần hồ sơ): chi tiết nhân viên theo bảy thẻ. Che dữ liệu ở máy chủ: phần riêng tư
// (EmployeePrivate) và lương trả null cho người không có quyền — màn hình hiện ô "Không được xem", không đoán hay tính lại gì.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, ButtonLink, Card, DataTable, DateInput, Dialog, Kpi, KpiRow, Notice, PageHeader, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import {
  CONTRACT_STATUS_LABELS,
  contractTone,
  EDUCATION_LABELS,
  EMPLOYEE_TABS,
  GENDER_LABELS,
  HIDDEN_TEXT,
  hrRights,
  KIND_LABELS,
  maskedText,
  monthsText,
  PRIVATE_FIELD_LABELS,
  SALARY_UNIT_LABELS,
  STATUS_LABELS,
  statusTone,
  todayVn,
  TRAINING_RESULT_LABELS,
  type ContractDetail,
  type ContractSummary,
  type ContractTermsView,
  type EmployeeDetail,
  type EmployeeTab,
  type PrivateView,
  type RuleEvaluation,
} from '../hr/model';
import { href } from '../router';
import { SOURCE_LABELS, sumCells } from '../hr/attendance';
import { HeldTools } from '../tools/HeldTools';

type ContractRow = ContractSummary & { hieuLucHomNay: ContractTermsView | null };

export function EmployeeDetailPage({ id, tab }: { id: string; tab: EmployeeTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const state = useLoad(() => api.get<EmployeeDetail>(`/nhan-vien/${id}`), [id]);
  const rights = hrRights(me.data);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nhân sự', href: href('nhan-su') }, { label: state.data ? `${state.data.ma} — ${state.data.hoTen}` : 'Nhân viên' }]} />
      <Status state={state}>
        {(e) => (
          <>
            <PageHeader
              title={e.hoTen}
              status={<StatusBadge tone={statusTone(e.trangThai)}>{STATUS_LABELS[e.trangThai]}</StatusBadge>}
              actions={rights.suaHoSo ? <ButtonLink variant="phu" href={href(`nhan-su/${e.id}/sua`)}>Sửa hồ sơ</ButtonLink> : undefined}
            />
            <KpiRow>
              <Kpi label="Mã nhân viên" value={e.ma} />
              <Kpi label="Chức danh" value={e.chucDanh?.ten ?? '—'} />
              <Kpi label="Đơn vị" value={e.donVi.ten} />
              <Kpi label="Tổng kinh nghiệm" value={monthsText(e.tongKinhNghiemThang)} note="Trước khi vào 368 cộng thời gian ở 368, trừ tạm nghỉ" />
            </KpiRow>
            <Tabs label="Hồ sơ nhân viên" active={tab} items={EMPLOYEE_TABS.map((t) => ({ id: t.id, label: t.label, href: href(`nhan-su/${e.id}/${t.id}`) }))} />
            {tab === 'thong-tin' && <InfoTab e={e} />}
            {tab === 'hop-dong' && <ContractsTab e={e} canEdit={rights.suaHopDong} />}
            {tab === 'dieu-dong' && <DispatchTab id={e.id} />}
            {tab === 'nang-luc' && <CompetencyTab id={e.id} />}
            {tab === 'dao-tao' && <TrainingTab id={e.id} />}
            {tab === 'cham-cong' && <AttendanceTab id={e.id} />}
            {tab === 'luong' && <SalaryTab id={e.id} />}
          </>
        )}
      </Status>
    </section>
  );
}

// ---------------------------------------------------------------- Thông tin

function InfoTab({ e }: { e: EmployeeDetail }) {
  const priv = useLoad(() => api.get<PrivateView>(`/nhan-vien/${e.id}/rieng-tu`), [e.id]);
  return (
    <>
      <Card title="Thông tin chung">
        <dl className="ui-thong-tin">
          <dt>Giới tính</dt><dd>{e.gioiTinh ? (GENDER_LABELS[e.gioiTinh] ?? e.gioiTinh) : '—'}</dd>
          <dt>Ngày sinh</dt><dd>{formatDate(e.ngaySinh)}</dd>
          <dt>Loại</dt><dd>{KIND_LABELS[e.loai]}</dd>
          <dt>Quản lý trực tiếp</dt><dd>{e.quanLy ? <a href={href(`nhan-su/${e.quanLy.id}`)}>{e.quanLy.hoTen}</a> : '—'}</dd>
          <dt>Trình độ</dt><dd>{e.trinhDo ? (EDUCATION_LABELS[e.trinhDo] ?? e.trinhDo) : '—'}</dd>
          <dt>Chuyên ngành</dt><dd>{e.chuyenNganh ?? '—'}</dd>
          <dt>Kinh nghiệm trước khi vào 368</dt><dd>{monthsText(e.soThangKinhNghiemTruoc)}</dd>
          <dt>Ngày vào</dt><dd>{formatDate(e.ngayVao)}</dd>
          {e.ngayNghi && (<><dt>Ngày nghỉ</dt><dd>{formatDate(e.ngayNghi)}{e.lyDoNghi ? ` (${e.lyDoNghi})` : ''}</dd></>)}
          <dt>Tài khoản phần mềm</dt><dd>{e.taiKhoan ? `${e.taiKhoan.tenDangNhap}${e.taiKhoan.hoatDong ? '' : ' (đã khóa)'}` : 'Chưa nối'}</dd>
          <dt>Công nhân (chấm công công trường)</dt><dd>{e.congNhan ? `${e.congNhan.ma} — ${e.congNhan.hoTen}` : '—'}</dd>
          {e.ghiChu && (<><dt>Ghi chú</dt><dd>{e.ghiChu}</dd></>)}
        </dl>
        {e.trangThai === 'DA_NGHI' && e.taiKhoan?.hoatDong && (
          <Notice tone="cho">Tài khoản {e.taiKhoan.tenDangNhap} vẫn hoạt động: quản trị cần khóa tài khoản và gỡ vai trò (phần mềm không tự khóa).</Notice>
        )}
      </Card>
      {/* M31-12c (docs/64 mục 6 số 6): công cụ nhân viên đang giữ — theo tài khoản, và theo hồ sơ công nhân nếu có. Ẩn khi không có quyền xem công cụ. */}
      {e.taiKhoan && <HeldTools holder={{ nguoiGiuId: e.taiKhoan.id }} />}
      {e.congNhan && <HeldTools holder={{ congNhanId: e.congNhan.id }} title="Công cụ đang giữ (hồ sơ công nhân)" />}
      <Card title="Dữ liệu riêng tư">
        <Status state={priv}>
          {(p) => (
            <>
              {p.duocXem === 'KHONG' && <Notice passive>Bạn không được xem dữ liệu riêng tư của nhân viên này.</Notice>}
              {p.duocXem === 'BON_SO_CUOI' && <Notice passive>Bạn chỉ thấy 4 số cuối số định danh, số tài khoản để đối chiếu chuyển khoản.</Notice>}
              <dl className="ui-thong-tin">
                {PRIVATE_FIELD_LABELS.map(([key, text]) => (
                  <PrivateItem key={key} label={text} value={key === 'ngayCap' && p[key] ? formatDate(String(p[key])) : p[key]} allowed={p.duocXem === 'DAY_DU'} />
                ))}
              </dl>
              {p.duocXem !== 'KHONG' && <p className="ui-chu-phu ui-chu-nho">Mỗi lần xem được ghi vào nhật ký truy cập (nhóm Hồ sơ nhân sự).</p>}
            </>
          )}
        </Status>
      </Card>
      {e.lichSuTrangThai.length > 0 && (
        <Card title="Lịch sử trạng thái">
          <ul className="ui-ds-gon">
            {e.lichSuTrangThai.map((h, i) => <li key={i}>{formatDate(h.tuNgay)}: {STATUS_LABELS[h.trangThai]}</li>)}
          </ul>
        </Card>
      )}
    </>
  );
}

function PrivateItem({ label, value, allowed }: { label: string; value: string | number | null | undefined; allowed: boolean }) {
  const text = maskedText(value, allowed);
  return (
    <>
      <dt>{label}</dt>
      <dd>{text === HIDDEN_TEXT ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : text}</dd>
    </>
  );
}

// ---------------------------------------------------------------- Hợp đồng lao động

function ContractsTab({ e, canEdit }: { e: EmployeeDetail; canEdit: boolean }) {
  const list = useLoad(() => api.get<ContractRow[]>(`/nhan-vien/${e.id}/hop-dong-lao-dong`), [e.id]);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Status state={list}>
      {(rows) => {
        const latest = rows.find((r) => r.trangThai !== 'NHAP') ?? null;
        return (
          <>
            {canEdit && (
              <div className="ui-thanh">
                <ButtonLink href={href(`nhan-su/${e.id}/hop-dong/lap`)}>Lập hợp đồng lao động</ButtonLink>
                {latest && <ButtonLink variant="phu" href={href(`nhan-su/${e.id}/hop-dong/lap/${latest.id}`)}>Lập hợp đồng tiếp (điền từ {latest.so})</ButtonLink>}
              </div>
            )}
            {rows.length === 0 && <Notice passive>Nhân viên chưa có hợp đồng lao động nào.</Notice>}
            <ul className="ui-ds-the">
              {rows.map((c) => (
                <li key={c.id}>
                  <Card
                    title={`${c.so} — ${c.tenLoai}`}
                    actions={<Button variant="chu" onClick={() => setOpen(open === c.id ? null : c.id)}>{open === c.id ? 'Thu gọn' : 'Xem chi tiết'}</Button>}
                  >
                    <div className="ui-thanh">
                      <StatusBadge tone={contractTone(c.trangThai)}>{CONTRACT_STATUS_LABELS[c.trangThai]}</StatusBadge>
                      <span>Hiệu lực {formatDate(c.hieuLucTu)} – {c.denNgayThucTe ? formatDate(c.denNgayThucTe) : 'không thời hạn'}</span>
                      {c.thuViec && <span className="ui-chu-phu">Thử việc đến {formatDate(c.thuViecDen)}</span>}
                      {c.soPhuLuc > 0 && <span className="ui-chu-phu">{c.soPhuLuc} phụ lục</span>}
                    </div>
                    {c.hieuLucHomNay && <TermsLine terms={c.hieuLucHomNay} label="Hôm nay" />}
                    {open === c.id && <ContractDetailBlock id={c.id} canEdit={canEdit} onChanged={list.reload} />}
                  </Card>
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </Status>
  );
}

function salaryText(value: string | null, unit: string, allowed: boolean): string {
  return value === null ? (allowed ? '—' : HIDDEN_TEXT) : `${formatMoney(value)} ${SALARY_UNIT_LABELS[unit as keyof typeof SALARY_UNIT_LABELS] ?? 'đồng'}`;
}

function TermsLine({ terms, label }: { terms: ContractTermsView; label: string }) {
  return (
    <p className="ui-chu-phu">
      {label}: lương {salaryText(terms.luong, terms.donViLuong, false)}
      {terms.noiLamViec ? ` · nơi làm việc ${terms.noiLamViec}` : ''}
      {terms.phuLucDaAp.length ? ` · đã áp phụ lục ${terms.phuLucDaAp.join(', ')}` : ''}
    </p>
  );
}

function LegalBlock({ items }: { items: RuleEvaluation[] }) {
  return (
    <div>
      {items.map((r) => (
        <div key={r.ma}>
          {!r.coThamSo && <Notice passive title={r.ma}>{r.thongBao ?? 'Chưa có tham số — chờ pháp chế nhập.'}</Notice>}
          {r.coThamSo && r.checks.filter((c) => c.outcome !== 'DAT').map((c, i) => <Notice key={i} tone="cho" title={`${r.ma} — cảnh báo`}>{c.message}</Notice>)}
          {r.coThamSo && r.checks.every((c) => c.outcome === 'DAT') && <p className="ui-chu-phu">{r.ma}: không có cảnh báo.</p>}
        </div>
      ))}
    </div>
  );
}

function ContractDetailBlock({ id, canEdit, onChanged }: { id: string; canEdit: boolean; onChanged: () => void }) {
  const state = useLoad(() => api.get<ContractDetail>(`/hop-dong-lao-dong/${id}`), [id]);
  const [at, setAt] = useState(todayVn());
  const [atTerms, setAtTerms] = useState<{ ngay: string; hieuLuc: ContractTermsView | null } | null>(null);
  const [dialog, setDialog] = useState<'cham-dut' | 'phu-luc' | null>(null);
  const [reason, setReason] = useState('');
  const [endDate, setEndDate] = useState(todayVn());
  const [amend, setAmend] = useState({ so: '', hieuLucTu: '', luong: '', giaHanDen: '', noiLamViec: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setDialog(null);
      state.reload();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const amendBody = () => ({
    so: amend.so.trim(),
    hieuLucTu: amend.hieuLucTu,
    thayDoi: {
      ...(amend.luong ? { luong: amend.luong } : {}),
      ...(amend.giaHanDen ? { giaHanDen: amend.giaHanDen } : {}),
      ...(amend.noiLamViec.trim() ? { noiLamViec: amend.noiLamViec.trim() } : {}),
    },
  });
  return (
    <Status state={state}>
      {(c) => (
        <div>
          {error && !dialog && <Notice tone="loi">{error}</Notice>}
          <dl className="ui-thong-tin">
            <dt>Ngày ký</dt><dd>{formatDate(c.ngayKy)}</dd>
            <dt>Mức lương theo hợp đồng</dt><dd>{salaryText(c.luong, c.donViLuong, c.duocXemLuong)}</dd>
            <dt>Phụ cấp</dt>
            <dd>{c.phuCap === null ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : c.phuCap.length ? c.phuCap.map((p) => `${p.thanhPhan}: ${formatMoney(p.soTien)} đồng`).join('; ') : '—'}</dd>
            <dt>Lương đóng bảo hiểm</dt><dd>{c.luongDongBaoHiem === null ? (c.duocXemLuong ? '—' : <span className="ui-chu-phu">{HIDDEN_TEXT}</span>) : `${formatMoney(c.luongDongBaoHiem)} đồng`}</dd>
            <dt>Nơi làm việc</dt><dd>{c.noiLamViec ?? '—'}</dd>
            {c.lyDoChamDut && (<><dt>Chấm dứt</dt><dd>{formatDate(c.ngayChamDut)} — {c.lyDoChamDut}</dd></>)}
          </dl>
          <LegalBlock items={c.phapLy} />
          <div className="ui-thanh">
            <DateInput label="Giá trị hiệu lực tại ngày" value={at} onChange={(e) => setAt(e.target.value)} />
            <Button variant="phu" onClick={() => void api.get<{ ngay: string; hieuLuc: ContractTermsView | null }>(`/hop-dong-lao-dong/${c.id}/hieu-luc?ngay=${at}`).then(setAtTerms).catch((e: unknown) => setError(errorText(e)))}>Xem</Button>
          </div>
          {atTerms && (atTerms.hieuLuc ? <TermsLine terms={atTerms.hieuLuc} label={`Ngày ${formatDate(atTerms.ngay)}`} /> : <p className="ui-chu-phu">Ngày {formatDate(atTerms.ngay)} ngoài thời hạn hợp đồng.</p>)}
          {c.phuLuc.length > 0 && (
            <DataTable
              caption="Phụ lục hợp đồng"
              rowKey={(a) => a.id}
              rows={c.phuLuc}
              columns={[
                { key: 'so', header: 'Số phụ lục', render: (a) => a.so },
                { key: 'tu', header: 'Hiệu lực từ', render: (a) => formatDate(a.hieuLucTu) },
                { key: 'nd', header: 'Thay đổi', wide: true, render: (a) => amendmentText(a.thayDoi) },
                { key: 'tt', header: 'Trạng thái', render: (a) => <StatusBadge tone={a.trangThai === 'HIEU_LUC' ? 'dat' : 'nhap'}>{a.trangThai === 'HIEU_LUC' ? 'Hiệu lực' : 'Nháp'}</StatusBadge> },
                ...(canEdit ? [{ key: 'tl', header: '', render: (a: ContractDetail['phuLuc'][number]) => a.trangThai === 'NHAP' ? <Button small variant="phu" disabled={busy} onClick={() => void run(() => api.post(`/phu-luc-hop-dong-lao-dong/${a.id}/hieu-luc`))}>Cho hiệu lực</Button> : null }] : []),
              ]}
            />
          )}
          {c.tep.length > 0 && (
            <ul className="ui-ds-gon">
              {c.tep.map((f) => <li key={f.id}><Button variant="chu" onClick={() => void downloadFile(f.duongDan.replace(/^\/api/, ''), f.tenTep)}>{f.tenTep}</Button></li>)}
            </ul>
          )}
          {canEdit && (
            <div className="ui-thanh">
              {c.trangThai === 'NHAP' && <ButtonLink variant="phu" href={href(`nhan-su/${c.nhanVien.id}/hop-dong/sua/${c.id}`)}>Sửa nháp</ButtonLink>}
              {c.trangThai === 'NHAP' && <Button disabled={busy} onClick={() => void run(() => api.post(`/hop-dong-lao-dong/${c.id}/hieu-luc`))}>Cho hiệu lực</Button>}
              {c.trangThai === 'NHAP' && <Button variant="nguy-hiem" disabled={busy} onClick={() => void run(() => api.delete(`/hop-dong-lao-dong/${c.id}`))}>Xóa nháp</Button>}
              {c.trangThai === 'HIEU_LUC' && <Button variant="phu" onClick={() => { setError(null); setDialog('phu-luc'); }}>Lập phụ lục</Button>}
              {c.trangThai === 'HIEU_LUC' && <Button variant="nguy-hiem" onClick={() => { setError(null); setDialog('cham-dut'); }}>Chấm dứt</Button>}
            </div>
          )}
          <p className="ui-chu-phu ui-chu-nho">Mẫu hợp đồng do pháp chế 368 cung cấp — CHUA-DOI-CHIEU. Bản in mặc định chỉ là trang tóm tắt.</p>
          <Dialog
            open={dialog === 'cham-dut'}
            title="Chấm dứt hợp đồng"
            onClose={() => setDialog(null)}
            footer={<Button variant="nguy-hiem" disabled={busy || !reason.trim()} onClick={() => void run(() => api.post(`/hop-dong-lao-dong/${c.id}/cham-dut`, { ngay: endDate, lyDo: reason.trim() }))}>Chấm dứt</Button>}
          >
            {error && <Notice tone="loi">{error}</Notice>}
            <DateInput label="Ngày chấm dứt" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            <TextArea label="Lý do" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Dialog>
          <Dialog
            open={dialog === 'phu-luc'}
            title="Lập phụ lục (nháp)"
            onClose={() => setDialog(null)}
            footer={<Button disabled={busy} onClick={() => void run(() => api.post(`/hop-dong-lao-dong/${c.id}/phu-luc`, amendBody()))}>Lưu nháp phụ lục</Button>}
          >
            {error && <Notice tone="loi">{error}</Notice>}
            <TextInput label="Số phụ lục" value={amend.so} onChange={(e) => setAmend({ ...amend, so: e.target.value })} />
            <DateInput label="Hiệu lực từ" value={amend.hieuLucTu} onChange={(e) => setAmend({ ...amend, hieuLucTu: e.target.value })} />
            <TextInput label="Lương mới (đồng, để trống nếu không đổi)" inputMode="numeric" value={amend.luong} hint={amend.luong ? `${formatMoney(amend.luong)} đồng` : undefined} onChange={(e) => setAmend({ ...amend, luong: e.target.value.replace(/\D/g, '') })} />
            <DateInput label="Gia hạn đến (để trống nếu không gia hạn)" value={amend.giaHanDen} onChange={(e) => setAmend({ ...amend, giaHanDen: e.target.value })} />
            <TextInput label="Nơi làm việc mới (để trống nếu không đổi)" value={amend.noiLamViec} onChange={(e) => setAmend({ ...amend, noiLamViec: e.target.value })} />
            <p className="ui-chu-phu ui-chu-nho">Phụ lục đã hiệu lực không sửa được; sai thì lập phụ lục mới.</p>
          </Dialog>
        </div>
      )}
    </Status>
  );
}

/** Nội dung thay đổi của phụ lục; lương, phụ cấp bị che (null) thì ghi "Không được xem". */
export function amendmentText(changes: Record<string, unknown>): string {
  const parts: string[] = [];
  if ('luong' in changes) parts.push(`lương ${changes.luong === null ? HIDDEN_TEXT.toLowerCase() : `${formatMoney(String(changes.luong))} đồng`}`);
  if ('phuCap' in changes) parts.push(changes.phuCap === null ? `phụ cấp ${HIDDEN_TEXT.toLowerCase()}` : 'phụ cấp');
  if ('chucDanhId' in changes) parts.push('chức danh');
  if ('noiLamViec' in changes) parts.push(`nơi làm việc ${String(changes.noiLamViec ?? '—')}`);
  if ('giaHanDen' in changes) parts.push(`gia hạn đến ${formatDate(String(changes.giaHanDen ?? ''))}`);
  return parts.join('; ') || '—';
}

// ---------------------------------------------------------------- Điều động – công trình

interface DispatchRow { id: string; maDuAn: string | null; tenDuAn: string | null; tenDonVi: string | null; tuNgay: string; denNgay: string | null; nhanTrangThai: string; trangThai: string; nhanVaiTroChuChot?: string | null; vaiTroGhiChu?: string | null; tyLeThoiGian?: number }
interface HistoryRow { id: string; tenCongTrinh: string | null; duAnId: string | null; vaiTro: string | null; tuNgay: string | null; denNgay: string | null; chuDauTu: string | null; nhanNguon: string; daXacNhan: boolean; cap: string | null }

function DispatchTab({ id }: { id: string }) {
  const dispatch = useLoad(() => api.get<{ dieuDong: DispatchRow[] }>(`/dieu-dong?loai=NHAN_VIEN&doiTuongId=${id}&tuNgay=2000-01-01&denNgay=2100-12-31`), [id]);
  const history = useLoad(() => api.get<{ congTrinh: HistoryRow[]; cachTinhKinhNghiem: string }>(`/nhan-vien/${id}/cong-trinh`), [id]);
  return (
    <>
      <Card title="Điều động">
        <Status state={dispatch}>
          {(d) => (
            <ol className="ui-ds-gon">
              {d.dieuDong.length === 0 && <li className="ui-chu-phu">Chưa có điều động nào.</li>}
              {[...d.dieuDong].reverse().map((r) => (
                <li key={r.id}>
                  <strong>{formatDate(r.tuNgay)} – {r.denNgay ? formatDate(r.denNgay) : 'chưa định'}</strong>{' '}
                  {r.maDuAn ? `${r.maDuAn} — ${r.tenDuAn ?? ''}` : r.tenDonVi ?? '—'}
                  {r.nhanVaiTroChuChot || r.vaiTroGhiChu ? ` · ${r.nhanVaiTroChuChot ?? r.vaiTroGhiChu}` : ''}
                  {r.tyLeThoiGian !== undefined && r.tyLeThoiGian < 10000 ? ` · ${r.tyLeThoiGian / 100}% thời gian` : ''}{' '}
                  <StatusBadge tone={r.trangThai === 'DANG_O' || r.trangThai === 'XAC_NHAN' ? 'dat' : 'nhap'}>{r.nhanTrangThai}</StatusBadge>
                </li>
              ))}
            </ol>
          )}
        </Status>
      </Card>
      <Card title="Công trình đã làm">
        <Status state={history}>
          {(h) => (
            <>
              <DataTable
                caption="Công trình đã làm"
                rowKey={(r) => r.id}
                rows={h.congTrinh}
                empty={{ title: 'Chưa có công trình đã làm' }}
                columns={[
                  { key: 'ten', header: 'Công trình', wide: true, render: (r) => r.tenCongTrinh ?? '—' },
                  { key: 'vt', header: 'Vai trò', render: (r) => r.vaiTro ?? '—' },
                  { key: 'tg', header: 'Thời gian', render: (r) => `${formatDate(r.tuNgay)} – ${formatDate(r.denNgay)}` },
                  { key: 'cdt', header: 'Chủ đầu tư', render: (r) => r.chuDauTu ?? '—' },
                  { key: 'ng', header: 'Nguồn', render: (r) => <StatusBadge tone={r.nhanNguon === 'Từ điều động' ? 'tin' : 'nhap'}>{r.nhanNguon}</StatusBadge> },
                  { key: 'xn', header: 'Xác nhận', render: (r) => (r.daXacNhan ? <StatusBadge tone="dat">Đã xác nhận</StatusBadge> : <StatusBadge tone="cho">Chưa</StatusBadge>) },
                ]}
              />
              <p className="ui-chu-phu ui-chu-nho">{h.cachTinhKinhNghiem}</p>
            </>
          )}
        </Status>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Năng lực – chứng chỉ

interface CompetencyRow { id: string; nangLuc: { ten: string; soCap: number }; cap: number; ngay: string }
interface GapRow { yeuCauId: string; moTa: string; khoaDaoTao?: { id: string; ma: string; ten: string }[] }
interface CertRow { id: string; tenLoai: string; linhVuc: string | null; hang: string | null; so: string | null; ngayHetHan: string | null; trangThai: 'CON_HAN' | 'SAP_HET_HAN' | 'HET_HAN'; nhanTrangThai: string; nguon: string }

function CompetencyTab({ id }: { id: string }) {
  const levels = useLoad(() => api.get<{ hienTai: CompetencyRow[] }>(`/nhan-vien/${id}/nang-luc`), [id]);
  const gaps = useLoad(() => api.get<{ chucDanh: { ten: string } | null; thieu: GapRow[]; ghiChu?: string; soYeuCau?: number }>(`/nhan-vien/${id}/khoang-thieu`), [id]);
  const certs = useLoad(() => api.get<CertRow[]>(`/nhan-vien/${id}/chung-chi`), [id]);
  const certColumns: Column<CertRow>[] = [
    { key: 'loai', header: 'Loại', render: (c) => c.tenLoai },
    { key: 'lv', header: 'Lĩnh vực, hạng', wide: true, render: (c) => [c.linhVuc, c.hang ? `hạng ${c.hang}` : null].filter(Boolean).join(' · ') || '—' },
    { key: 'so', header: 'Số', render: (c) => c.so ?? '—' },
    { key: 'het', header: 'Hết hạn', render: (c) => (c.ngayHetHan ? formatDate(c.ngayHetHan) : 'Không thời hạn') },
    { key: 'tt', header: 'Trạng thái', render: (c) => <StatusBadge tone={c.trangThai === 'HET_HAN' ? 'loi' : c.trangThai === 'SAP_HET_HAN' ? 'cho' : 'dat'}>{c.nhanTrangThai}</StatusBadge> },
  ];
  return (
    <>
      <Card title="Năng lực hiện tại">
        <Status state={levels}>
          {(l) => (
            <DataTable caption="Năng lực hiện tại" rowKey={(r) => r.id} rows={l.hienTai} empty={{ title: 'Chưa có đánh giá năng lực' }} columns={[
              { key: 'nl', header: 'Năng lực', wide: true, render: (r) => r.nangLuc.ten },
              { key: 'cap', header: 'Cấp', numeric: true, render: (r) => `${r.cap}/${r.nangLuc.soCap}` },
              { key: 'ngay', header: 'Ngày đánh giá', render: (r) => formatDate(r.ngay) },
            ]} />
          )}
        </Status>
      </Card>
      <Card title="Khoảng thiếu so với yêu cầu chức danh">
        <Status state={gaps}>
          {(g) => g.chucDanh === null
            ? <Notice passive>{g.ghiChu ?? 'Nhân viên chưa có chức danh.'}</Notice>
            : g.thieu.length === 0
              ? <p>Đủ {g.soYeuCau ?? 0} yêu cầu của chức danh {g.chucDanh.ten}.</p>
              : <ul className="ui-ds-gon">{g.thieu.map((x) => <li key={x.yeuCauId}>{x.moTa}{x.khoaDaoTao?.length ? ` Khóa bồi dưỡng: ${x.khoaDaoTao.map((k) => k.ten).join(', ')}.` : ''}</li>)}</ul>}
        </Status>
      </Card>
      <Card title="Chứng chỉ">
        <Status state={certs}>{(rows) => <DataTable caption="Chứng chỉ" rowKey={(c) => c.id} rows={rows} columns={certColumns} empty={{ title: 'Chưa có chứng chỉ' }} />}</Status>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- Đào tạo

interface TrainingRow { id: string; buoi: { khoa: { ma: string; ten: string }; ngay: string | null; diaDiem: string | null }; coMat: boolean; ketQua: string; diem: number | null }

function TrainingTab({ id }: { id: string }) {
  const state = useLoad(() => api.get<TrainingRow[]>(`/nhan-vien/${id}/dao-tao`), [id]);
  return (
    <Card title="Các buổi đào tạo">
      <Status state={state}>
        {(rows) => (
          <DataTable caption="Đào tạo" rowKey={(r) => r.id} rows={rows} empty={{ title: 'Chưa tham gia buổi đào tạo nào' }} columns={[
            { key: 'khoa', header: 'Khóa', wide: true, render: (r) => `${r.buoi.khoa.ma} — ${r.buoi.khoa.ten}` },
            { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.buoi.ngay) },
            { key: 'dd', header: 'Địa điểm', render: (r) => r.buoi.diaDiem ?? '—' },
            { key: 'cm', header: 'Có mặt', render: (r) => (r.coMat ? 'Có' : 'Không') },
            { key: 'kq', header: 'Kết quả', render: (r) => <StatusBadge tone={r.ketQua === 'DAT' ? 'dat' : r.ketQua === 'KHONG_DAT' ? 'loi' : 'nhap'}>{TRAINING_RESULT_LABELS[r.ketQua] ?? r.ketQua}</StatusBadge> },
            { key: 'diem', header: 'Điểm', numeric: true, render: (r) => (r.diem === null ? '—' : r.diem) },
          ]} />
        )}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Chấm công (chỉ xem)

interface AttendanceDay { ngay: string; kyHieu: string | null; cong: string; nguon: string; loaiNgay: string; phutLamThem: number }

function AttendanceTab({ id }: { id: string }) {
  const [month, setMonth] = useState(todayVn().slice(0, 7));
  const state = useLoad(() => api.get<{ congChuan: string; ngay: AttendanceDay[] }>(`/cham-cong-vp?nhanVienId=${id}&thang=${month}`), [id, month]);
  return (
    <Card title="Chấm công tháng (chỉ xem)">
      <TextInput label="Tháng" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      <Status state={state}>
        {(g) => {
          return (
            <>
              <p>Công chuẩn {g.congChuan} · đã có {sumCells(g.ngay)} công</p>
              <DataTable caption="Lưới chấm công tháng" rowKey={(d) => d.ngay} rows={g.ngay.filter((d) => d.nguon !== 'TRONG' || d.loaiNgay === 'THUONG')} columns={[
                { key: 'ngay', header: 'Ngày', render: (d) => formatDate(d.ngay) },
                { key: 'kh', header: 'Ký hiệu', render: (d) => d.kyHieu ?? '—' },
                { key: 'cong', header: 'Công', numeric: true, render: (d) => d.cong },
                { key: 'ng', header: 'Nguồn', render: (d) => <StatusBadge tone={d.nguon === 'THE_CHAM_CONG' ? 'tin' : d.nguon === 'DON_NGHI' ? 'cho' : 'nhap'}>{SOURCE_LABELS[d.nguon] ?? d.nguon}</StatusBadge> },
              ]} />
              <p className="ui-chu-phu ui-chu-nho">Chấm công, chốt bảng công ở màn hình Chấm công văn phòng.</p>
            </>
          );
        }}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Lương (che theo quyền)

function SalaryTab({ id }: { id: string }) {
  const list = useLoad(() => api.get<ContractRow[]>(`/nhan-vien/${id}/hop-dong-lao-dong`), [id]);
  return (
    <Card title="Lương theo hợp đồng hiệu lực hôm nay">
      <Status state={list}>
        {(rows) => {
          const current = rows.find((r) => r.trangThai === 'HIEU_LUC' && r.hieuLucHomNay);
          if (!current?.hieuLucHomNay) return <Notice passive>Hôm nay không có hợp đồng lao động hiệu lực.</Notice>;
          const t = current.hieuLucHomNay;
          return (
            <>
              <dl className="ui-thong-tin">
                <dt>Hợp đồng</dt><dd>{current.so}</dd>
                <dt>Mức lương</dt><dd>{t.luong === null ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : salaryText(t.luong, t.donViLuong, true)}</dd>
                <dt>Phụ cấp</dt><dd>{t.phuCap === null ? <span className="ui-chu-phu">{HIDDEN_TEXT}</span> : t.phuCap.length ? t.phuCap.map((p) => `${p.thanhPhan}: ${formatMoney(p.soTien)} đồng`).join('; ') : '—'}</dd>
              </dl>
              <p className="ui-chu-phu ui-chu-nho">Bảng lương, phiếu lương các kỳ: màn hình Bảng lương (việc M19-10).</p>
            </>
          );
        }}
      </Status>
    </Card>
  );
}
