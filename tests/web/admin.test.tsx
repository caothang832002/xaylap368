// M8-5 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): màn hình Quản trị — người dùng (gán, gỡ vai trò, khóa, mở khóa, đặt lại mật
// khẩu), tài khoản ngoài (mời, gia hạn, phần việc mở thêm theo dự án), nhật ký truy cập (lọc theo người, thời gian, loại).
// Giao diện không tự quyết quyền: bài kiểm lời gọi gửi lên máy chủ và việc hiện đúng điều máy chủ trả. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessLogQuery, ADMIN_MENU_PERMISSIONS, detailText, EMPTY_LOG_FILTERS, formatDateTime, isAdminTab, scopeText, visibleAdminTabs, type AccessLogPage, type ExternalUserRow, type UserRow } from '../../app/web/src/admin/model';
import { setToken } from '../../app/web/src/api';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, { id: 'p2', code: 'DA-GL-02', name: 'Đường nối giả lập' }];
const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_TRUY_CAP_XEM'] }] };
const BOARD = { id: 'u-bgd', hoTen: 'Ban giám đốc giả lập', vaiTro: [{ vaiTro: 'BAN_GIAM_DOC', duAnId: null, quyen: ['DU_AN_XEM', 'NHAT_KY_TRUY_CAP_XEM'] }] };
const ENGINEER = { id: 'u-kt', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }] };

const user = (id: string, username: string, fullName: string, extra: Partial<UserRow> = {}): UserRow => ({ id, username, fullName, active: true, external: false, partnerId: null, expiresAt: null, roles: [], grants: [], ...extra });
const USERS: UserRow[] = [
  user('u-admin', 'quantri', 'Quản trị giả lập', { roles: [{ id: 'r1', role: 'QUAN_TRI', projectId: null }] }),
  user('u-gd', 'giamdoc.gl', 'Giám đốc dự án giả lập', { roles: [{ id: 'r2', role: 'GIAM_DOC_DU_AN', projectId: 'p1' }, { id: 'r3', role: 'CHI_HUY_TRUONG', projectId: 'p2' }] }),
  user('u-khoa', 'nghiviec.gl', 'Người đã nghỉ giả lập', { active: false }),
  user('u-ngoai', 'tvgs.gl', 'Tư vấn giám sát giả lập', { external: true, roles: [{ id: 'r9', role: 'TU_VAN_GIAM_SAT', projectId: 'p1' }] }),
];
const EXTERNALS: ExternalUserRow[] = [
  { ...user('u-ngoai', 'tvgs.gl', 'Tư vấn giám sát giả lập', { external: true, roles: [{ id: 'r9', role: 'TU_VAN_GIAM_SAT', projectId: 'p1' }] }), tenDoiTac: null, daHetHan: false },
  { ...user('u-tp', 'thauphu.gl', 'Thầu phụ giả lập', { external: true, partnerId: 'dt1', expiresAt: '2026-10-31T16:59:59.000Z', roles: [{ id: 'r10', role: 'THAU_PHU', projectId: 'p1' }] }), tenDoiTac: 'Công ty thầu phụ giả lập', daHetHan: true },
];
const SCOPE = (onCodes: string[] = []) => ({
  danhMuc: [
    { ma: 'thauPhuXemKyThanhToan', ten: 'Thầu phụ xem kỳ thanh toán đã duyệt của hợp đồng mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: onCodes.includes('thauPhuXemKyThanhToan') },
    { ma: 'thauPhuXemDonGia', ten: 'Thầu phụ thấy đơn giá, thành tiền của chính hợp đồng mình', vaiTro: 'THAU_PHU', tenVaiTro: 'Thầu phụ', dangBat: onCodes.includes('thauPhuXemDonGia') },
    { ma: 'tuVanGiamSatXemHopDong', ten: 'Tư vấn giám sát xem hợp đồng nhận thầu và BOQ', vaiTro: 'TU_VAN_GIAM_SAT', tenVaiTro: 'Tư vấn giám sát', dangBat: onCodes.includes('tuVanGiamSatXemHopDong') },
  ],
});
const LOG: AccessLogPage = {
  tong: 120, trang: 1, soDong: 50,
  loai: { DANG_NHAP: 'Đăng nhập', DANG_NHAP_THAT_BAI: 'Đăng nhập không thành công', XEM_NHAY_CAM: 'Xem dữ liệu nhạy cảm', XUAT_NHAY_CAM: 'Xuất dữ liệu nhạy cảm', DOI_QUYEN: 'Thay đổi quyền', DOI_MAT_KHAU: 'Tự đổi mật khẩu' },
  nhom: { DON_GIA: 'Đơn giá, giá trị', CONG_NO: 'Công nợ, dòng tiền', HO_SO_NHAN_SU: 'Hồ sơ nhân sự' },
  dong: [
    { id: 'l1', luc: '2026-11-27T02:05:00.000Z', loai: 'XUAT_NHAY_CAM', tenLoai: 'Xuất dữ liệu nhạy cảm', nguoiDungId: 'u-gd', tenDangNhap: 'giamdoc.gl', hoTen: 'Giám đốc dự án giả lập', taiKhoanNgoai: false, nhom: 'DON_GIA', tenNhom: 'Đơn giá, giá trị', duAnId: 'p1', phuongThuc: 'GET', duongDan: '/api/hop-dong/h1/boq/xuat-excel', chiTiet: { duongDan: 'hop-dong/:id/boq/xuat-excel', thamSo: { id: 'h1' }, duocXemDonGiaGiaoThau: true } },
    { id: 'l2', luc: '2026-11-27T01:00:00.000Z', loai: 'DANG_NHAP_THAT_BAI', tenLoai: 'Đăng nhập không thành công', nguoiDungId: null, tenDangNhap: 'khong.co.gl', hoTen: null, taiKhoanNgoai: false, nhom: null, tenNhom: null, duAnId: null, phuongThuc: 'POST', duongDan: '/api/dang-nhap', chiTiet: { lyDo: 'KHONG_CO_TAI_KHOAN' } },
    { id: 'l3', luc: '2026-11-26T09:30:00.000Z', loai: 'XEM_NHAY_CAM', tenLoai: 'Xem dữ liệu nhạy cảm', nguoiDungId: 'u-tp', tenDangNhap: 'thauphu.gl', hoTen: 'Thầu phụ giả lập', taiKhoanNgoai: true, nhom: 'DON_GIA', tenNhom: 'Đơn giá, giá trị', duAnId: 'p1', phuongThuc: 'GET', duongDan: '/api/hop-dong/h2/boq', chiTiet: { duongDan: 'hop-dong/:id/boq', taiKhoanNgoai: true, thauPhuXemDonGiaHopDongMinh: true } },
  ],
};

beforeEach(() => {
  setToken('tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

const bodyOf = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => {
  const call = calls.find((c) => c.method === method && c.url === url);
  return call ? (JSON.parse(String(call.body)) as Record<string, unknown>) : null;
};

describe('M8-5: hàm thuần và menu của màn hình Quản trị', () => {
  it('địa chỉ, thẻ theo quyền, mục menu bỏ nhãn "Sắp có" và chỉ hiện với người quản lý người dùng hoặc xem được nhật ký truy cập', () => {
    expect(parseRoute('#/quan-tri')).toEqual({ page: 'quan-tri', tab: 'nguoi-dung' });
    expect(parseRoute('#/quan-tri/nhat-ky-truy-cap')).toEqual({ page: 'quan-tri', tab: 'nhat-ky-truy-cap' });
    expect(parseRoute('#/quan-tri/khong-co')).toEqual({ page: 'quan-tri', tab: 'nguoi-dung' });
    expect(isAdminTab('tai-khoan-ngoai')).toBe(true);
    expect(visibleAdminTabs(ADMIN)).toEqual(['nguoi-dung', 'tai-khoan-ngoai', 'nhat-ky-truy-cap', 'ban-ve', 'hai-lop']); // VC-1b: thêm thẻ Bản vẽ; VC-4b: thẻ Xác thực hai lớp
    expect(visibleAdminTabs(BOARD)).toEqual(['nhat-ky-truy-cap']);
    expect(visibleAdminTabs(ENGINEER)).toEqual([]);
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'quan-tri')!;
    expect(item.soon).toBeUndefined();
    expect(item.path(null)).toBe('quan-tri');
    expect(item.pages).toEqual(['quan-tri']);
    expect(item.anyPermission).toEqual(ADMIN_MENU_PERMISSIONS);
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(ADMIN)).toContain('Quản trị');
    expect(labels(BOARD)).toContain('Quản trị');
    expect(labels(ENGINEER)).not.toContain('Quản trị');
    expect(labels(null)).not.toContain('Quản trị');
  });

  it('tài khoản ngoài: menu chỉ hiện phần việc mở cho vai trò của mình (đóng theo mặc định); không bao giờ thấy Quản trị, tiền, kho', () => {
    const external = (vaiTro: string) => ({ taiKhoanNgoai: true, vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM'] }] });
    const labels = (vaiTro: string) => visibleMenu(external(vaiTro)).flatMap((g) => g.items.map((i) => i.label));
    expect(labels('TU_VAN_GIAM_SAT')).toEqual(['Dự án', 'Nhật ký', 'Nghiệm thu', 'Đề trình, tồn tại', 'Album được chia sẻ', 'Phiếu chuyển giao đến', 'Hợp đồng']);
    expect(labels('CHU_DAU_TU')).toEqual(['Dự án', 'Nhật ký', 'Nghiệm thu', 'Đề trình, tồn tại', 'Album được chia sẻ', 'Phiếu chuyển giao đến', 'Hợp đồng']);
    // M8-7: thầu phụ xem tồn tại được giao ngay ở trang dự án rút gọn, không cần mục "Đề trình, tồn tại".
    // VC-3b: ba bên thi công có mục "Phiếu chuyển giao đến" (phiếu gửi cho chính mình).
    expect(labels('THAU_PHU')).toEqual(['Dự án', 'Phiếu chuyển giao đến', 'Hợp đồng']);
    // Vai trò lạ, hoặc tài khoản ngoài chưa có vai trò: không thấy mục nào.
    expect(labels('VAI_TRO_MOI')).toEqual([]);
    expect(visibleMenu({ taiKhoanNgoai: true })).toEqual([]);
    // Dù máy chủ có trả nhầm quyền quản lý người dùng, tài khoản ngoài vẫn không thấy Quản trị ở menu.
    expect(visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['NGUOI_DUNG_QUAN_LY', 'DONG_TIEN_XEM', 'KHO_XEM'] }] }).flatMap((g) => g.items.map((i) => i.label))).toEqual(['Dự án', 'Phiếu chuyển giao đến', 'Hợp đồng']);
    // Mọi mục không khai báo vai trò ngoài đều ẩn với tài khoản ngoài (M21-10b thêm "nang-suat-danh-muc", M22-3 thêm "dieu-hanh", M23-8 thêm "an-toan-hien-truong", M23-9 thêm "an-toan", M31-5 thêm "chat-luong").
    const closed = MENU.flatMap((g) => g.items).filter((i) => !i.externalRoles).map((i) => i.id);
    expect(closed).toEqual(['hom-nay', 'dieu-hanh', 'tong-quan', 'cua-toi', 'cho-toi-duyet', 'bao-cao', 'viec-cua-toi', 'bang-viec', 'khoi-luong-viec', 'chuyen-giao-viec', 'lich', 'cuoc-hop', 'viec-dinh-ky', 'bao-cao-dinh-ky', 'cau-hinh-giao-viec', 'nhan-su', 'hop-dong-lao-dong', 'cham-cong-vp', 'don-nghi', 'bang-luong', 'nang-luc-dao-tao', 'cau-hinh-nhan-su', 'ho-so-thong-minh', 'cham-cong', 'chat-luong', 'an-toan', 'an-toan-hien-truong', 'may-thi-cong', 'dieu-phoi', 'tram-tron', 'nhan-ve', 'chuyen-xe', 'tien-do', 'bao-cao-tuan-nhanh', 'san-luong', 'nang-suat-danh-muc', 'vat-tu-kho', 'hoa-don-dien-tu', 'cong-cu', 'dieu-hanh-ky-thuat', 'camera', 'kho-ho-so', 'ho-so', 'mo-hinh', 'anh-360', 'anh-tuyen', 'tem-vi-tri', 'album-anh', 'so-noi-bo', 'tin-nhan', 'kho-ho-so-cong-ty', 'van-thu', 'tim-ho-so', 'thay-doi', 'ban-giao-do-dang', 'thanh-toan', 'muc-san-sang-ho-so', 'chi-phi', 'hieu-qua', 'dong-tien', 'bao-lanh', 'ke-toan', 'dau-thau', 'ho-so-nang-luc', 'bao-hiem-bao-hanh', 'nhac-han', 'chi-tieu', 'ma-dinh-danh', 'quan-tri']);
  });

  it('tham số tra nhật ký bỏ ô trống; phạm vi vai trò; giờ Việt Nam; tóm tắt chi tiết không lộ tham số thô', () => {
    expect(accessLogQuery(EMPTY_LOG_FILTERS, 1)).toBe('');
    expect(accessLogQuery({ ...EMPTY_LOG_FILTERS, tenDangNhap: ' giamdoc.gl ', loai: 'XUAT_NHAY_CAM', tuNgay: '2026-11-01' }, 1)).toBe('?tenDangNhap=giamdoc.gl&loai=XUAT_NHAY_CAM&tuNgay=2026-11-01');
    expect(accessLogQuery({ ...EMPTY_LOG_FILTERS, duAnId: 'p1' }, 3)).toBe('?duAnId=p1&trang=3');
    expect(scopeText(null, PROJECTS)).toBe('Toàn công ty');
    expect(scopeText('p2', PROJECTS)).toBe('DA-GL-02');
    expect(scopeText('p9', PROJECTS)).toBe('Dự án khác');
    expect(formatDateTime('2026-11-27T02:05:00.000Z')).toBe('27/11/2026 09:05');
    expect(formatDateTime('2026-11-27T18:30:00.000Z')).toBe('28/11/2026 01:30'); // qua nửa đêm theo giờ Việt Nam
    expect(formatDateTime(null)).toBe('—');
    expect(detailText(null)).toBe('');
    expect(detailText({ thaoTac: 'KHOA_TAI_KHOAN', doiTuong: { id: 'x', tenDangNhap: 'nghiviec.gl' }, lyDo: 'Đã nghỉ việc' })).toBe('Thao tác: KHOA_TAI_KHOAN · Tài khoản: nghiviec.gl · Lý do: Đã nghỉ việc');
    expect(detailText({ duongDan: 'hop-dong/:id/boq', thamSo: { id: 'h1' }, duocXemDonGiaGiaoThau: false })).toBe('Đường dẫn: hop-dong/:id/boq · Được xem đơn giá giao thầu: không');
  });
});

describe('M8-5: thẻ Người dùng', () => {
  it('bảng chỉ gồm người trong công ty, vai trò kèm phạm vi, tài khoản khóa tô đỏ; không có nút tự khóa, tự đặt lại mật khẩu cho mình', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/nguoi-dung': USERS, '/api/du-an': PROJECTS });
    render(<AdminPage tab="nguoi-dung" />);
    const table = await screen.findByRole('table', { name: 'Người dùng trong công ty' });
    expect(screen.getByRole('heading', { name: 'Người dùng trong công ty (3)' })).toBeInTheDocument();
    expect(within(table).queryByText('tvgs.gl')).toBeNull(); // tài khoản ngoài ở thẻ riêng
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    await waitFor(() => expect(row('giamdoc.gl')).toHaveTextContent('Giám đốc dự án (DA-GL-01)'));
    expect(row('giamdoc.gl')).toHaveTextContent('Chỉ huy trưởng (DA-GL-02)');
    expect(row('quantri')).toHaveTextContent('Quản trị (Toàn công ty)');
    expect(row('nghiviec.gl')).toHaveClass('ui-dong-loi');
    expect(row('nghiviec.gl')).toHaveTextContent('Đã khóa');
    expect(row('nghiviec.gl')).toHaveTextContent('Chưa có vai trò');
    expect(within(row('nghiviec.gl')).getByRole('button', { name: 'Mở khóa' })).toBeInTheDocument();
    await waitFor(() => expect(within(row('quantri')).queryByRole('button', { name: 'Khóa tài khoản quantri' })).toBeNull());
    expect(within(row('quantri')).queryByRole('button', { name: 'Đặt lại mật khẩu cho quantri' })).toBeNull();
    expect(within(row('giamdoc.gl')).getByRole('button', { name: 'Khóa tài khoản giamdoc.gl' })).toBeInTheDocument();
    // Thẻ đang mở được đánh dấu; đủ ba thẻ với quản trị.
    const tabs = screen.getByRole('navigation', { name: 'Các phần của Quản trị' });
    expect(within(tabs).getByRole('link', { name: 'Người dùng' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Nhật ký truy cập' })).toHaveAttribute('href', '#/quan-tri/nhat-ky-truy-cap');
  });

  it('gán vai trò theo dự án hoặc toàn công ty (không có vai trò ngoài trong ô chọn); gỡ vai trò phải xác nhận', async () => {
    const { calls } = mockServer({ '/api/toi': ADMIN, '/api/nguoi-dung': USERS, '/api/du-an': PROJECTS, 'POST /api/nguoi-dung/u-khoa/vai-tro': { id: 'r-moi' }, 'DELETE /api/nguoi-dung/u-gd/vai-tro/r3': { daGo: true } });
    render(<AdminPage tab="nguoi-dung" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gán vai trò cho nghiviec.gl' }));
    const dialog = screen.getByRole('dialog', { name: 'Gán vai trò cho nghiviec.gl' });
    const roleSelect = within(dialog).getByLabelText('Vai trò') as HTMLSelectElement;
    const options = [...roleSelect.options].map((o) => o.textContent);
    expect(options).toContain('Kế toán trưởng');
    expect(options).not.toContain('Thầu phụ');
    expect(options).not.toContain('Tư vấn giám sát');
    fireEvent.change(roleSelect, { target: { value: 'KE_TOAN' } });
    await waitFor(() => expect(within(dialog).getByRole('option', { name: 'DA-GL-02 – Đường nối giả lập' })).toBeInTheDocument());
    fireEvent.change(within(dialog).getByLabelText('Phạm vi'), { target: { value: 'p2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gán vai trò' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/nguoi-dung/u-khoa/vai-tro')).toEqual({ vaiTro: 'KE_TOAN', duAnId: 'p2' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const roleItem = () => screen.getByText(/Chỉ huy trưởng \(DA-GL-02\)/).closest('li')!;
    fireEvent.click(within(roleItem()).getByRole('button', { name: 'Gỡ' }));
    expect(confirm).toHaveBeenCalledWith('Gỡ vai trò Chỉ huy trưởng (DA-GL-02) của giamdoc.gl?');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false); // bấm "Thôi" thì không gọi
    fireEvent.click(within(roleItem()).getByRole('button', { name: 'Gỡ' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/nguoi-dung/u-gd/vai-tro/r3')).toBe(true));
    confirm.mockRestore();
  });

  it('khóa phải ghi lý do (máy chủ từ chối thì hiện lỗi ngay trong hộp, hộp không đóng); mở khóa; đặt lại mật khẩu; thêm người dùng', async () => {
    let lockAttempts = 0;
    const { calls } = mockServer({
      '/api/toi': ADMIN, '/api/nguoi-dung': USERS, '/api/du-an': PROJECTS,
      'POST /api/nguoi-dung/u-gd/khoa': () => (++lockAttempts === 1 ? { status: 400, body: { message: 'Cần ghi lý do khóa tài khoản.' } } : { body: { id: 'u-gd', hoatDong: false } }),
      'POST /api/nguoi-dung/u-khoa/mo-khoa': { id: 'u-khoa', hoatDong: true },
      'POST /api/nguoi-dung/u-gd/dat-lai-mat-khau': { daDatLai: true },
      'POST /api/nguoi-dung': { id: 'u-moi', tenDangNhap: 'ketoan.gl', hoTen: 'Kế toán giả lập' },
    });
    render(<AdminPage tab="nguoi-dung" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Khóa tài khoản giamdoc.gl' }));
    const dialog = screen.getByRole('dialog', { name: 'Khóa tài khoản giamdoc.gl' });
    expect(dialog).toHaveTextContent('kể cả phiên đang mở');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Khóa tài khoản' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cần ghi lý do khóa tài khoản.');
    fireEvent.change(within(dialog).getByLabelText('Lý do khóa'), { target: { value: 'Chuyển công tác (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Khóa tài khoản' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(JSON.parse(String(calls.filter((c) => c.url === '/api/nguoi-dung/u-gd/khoa')[1].body))).toEqual({ lyDo: 'Chuyển công tác (giả lập)' });

    fireEvent.click(screen.getByRole('button', { name: 'Mở khóa' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/nguoi-dung/u-khoa/mo-khoa')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mật khẩu cho giamdoc.gl' }));
    const reset = screen.getByRole('dialog', { name: 'Đặt lại mật khẩu cho giamdoc.gl' });
    fireEvent.change(within(reset).getByLabelText('Mật khẩu mới'), { target: { value: 'mat-khau-gia-lap-moi' } });
    fireEvent.click(within(reset).getByRole('button', { name: 'Đặt lại mật khẩu' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/nguoi-dung/u-gd/dat-lai-mat-khau')).toEqual({ matKhauMoi: 'mat-khau-gia-lap-moi' }));

    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'ketoan.gl' } });
    fireEvent.change(screen.getByLabelText('Họ tên'), { target: { value: 'Kế toán giả lập' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu ban đầu'), { target: { value: 'mat-khau-gia-lap' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm người dùng' }));
    await waitFor(() => expect(bodyOf(calls, 'POST', '/api/nguoi-dung')).toEqual({ tenDangNhap: 'ketoan.gl', hoTen: 'Kế toán giả lập', matKhau: 'mat-khau-gia-lap' }));
    expect(await screen.findByText(/Đã thêm tài khoản ketoan\.gl\. Tài khoản mới chưa có vai trò nào/)).toBeInTheDocument();
  });
});

describe('M8-5: thẻ Tài khoản ngoài', () => {
  const routes = { '/api/toi': ADMIN, '/api/tai-khoan-ngoai/vai-tro': [{ ma: 'TU_VAN_GIAM_SAT', ten: 'Tư vấn giám sát', canDoiTac: false }, { ma: 'CHU_DAU_TU', ten: 'Chủ đầu tư', canDoiTac: false }, { ma: 'THAU_PHU', ten: 'Thầu phụ', canDoiTac: true }], '/api/tai-khoan-ngoai': EXTERNALS, '/api/du-an': PROJECTS, '/api/doi-tac': [{ id: 'dt1', name: 'Công ty thầu phụ giả lập' }] };

  it('bảng: vai trò kèm dự án, đối tác, hạn mời; tài khoản hết hạn mời được đánh dấu; gia hạn gửi ngày mới, để trống là không hạn', async () => {
    const { calls } = mockServer({ ...routes, 'PUT /api/tai-khoan-ngoai/u-tp': { id: 'u-tp' }, 'PUT /api/tai-khoan-ngoai/u-ngoai': { id: 'u-ngoai' } });
    render(<AdminPage tab="tai-khoan-ngoai" />);
    const table = await screen.findByRole('table', { name: 'Tài khoản ngoài' });
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    await waitFor(() => expect(row('thauphu.gl')).toHaveTextContent('Thầu phụ (DA-GL-01)'));
    expect(row('thauphu.gl')).toHaveTextContent('Công ty thầu phụ giả lập');
    expect(row('thauphu.gl')).toHaveTextContent('31/10/2026');
    expect(row('thauphu.gl')).toHaveTextContent('Hết hạn mời');
    expect(row('thauphu.gl')).toHaveClass('ui-dong-cho');
    expect(row('tvgs.gl')).toHaveTextContent('Không hạn');
    expect(row('tvgs.gl')).toHaveTextContent('Đang dùng');

    fireEvent.click(screen.getByRole('button', { name: 'Gia hạn cho thauphu.gl' }));
    const dialog = screen.getByRole('dialog', { name: 'Hạn mời của thauphu.gl' });
    expect((within(dialog).getByLabelText('Hạn mời mới') as HTMLInputElement).value).toBe('2026-10-31');
    fireEvent.change(within(dialog).getByLabelText('Hạn mời mới'), { target: { value: '2027-03-31' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu hạn mời' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/tai-khoan-ngoai/u-tp')).toEqual({ hetHan: '2027-03-31' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Gia hạn cho tvgs.gl' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Lưu hạn mời' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/tai-khoan-ngoai/u-ngoai')).toEqual({ hetHan: null }));
  });

  it('mời: theo một dự án và một vai trò; thầu phụ thì ô đối tác thành bắt buộc; lỗi của máy chủ hiện ra, không tự coi là đã mời', async () => {
    let attempts = 0;
    const { calls } = mockServer({ ...routes, 'POST /api/tai-khoan-ngoai': () => (++attempts === 1 ? { status: 400, body: { message: 'Tài khoản thầu phụ phải gắn với đối tác là thầu phụ đó.' } } : { body: { id: 'u-moi' } }) });
    render(<AdminPage tab="tai-khoan-ngoai" />);
    await screen.findByRole('table', { name: 'Tài khoản ngoài' });
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'thauphu2.gl' } });
    fireEvent.change(screen.getByLabelText('Họ tên'), { target: { value: 'Thầu phụ hai giả lập' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu ban đầu'), { target: { value: 'mat-khau-gia-lap' } });
    await waitFor(() => expect(screen.getByRole('option', { name: 'Thầu phụ' })).toBeInTheDocument());
    const partner = screen.getByLabelText('Đối tác đại diện') as HTMLSelectElement;
    expect(partner.required).toBe(false);
    fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'THAU_PHU' } });
    expect(partner.required).toBe(true);
    fireEvent.change(screen.getByLabelText('Dự án được mời'), { target: { value: 'p2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mời tài khoản' }));
    expect(await screen.findByText(/Tài khoản thầu phụ phải gắn với đối tác/)).toBeInTheDocument();
    expect(screen.queryByText(/Đã mời tài khoản/)).toBeNull();
    fireEvent.change(partner, { target: { value: 'dt1' } });
    fireEvent.change(screen.getByLabelText('Hạn mời'), { target: { value: '2027-06-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mời tài khoản' }));
    expect(await screen.findByText('Đã mời tài khoản thauphu2.gl.')).toBeInTheDocument();
    expect(JSON.parse(String(calls.filter((c) => c.method === 'POST' && c.url === '/api/tai-khoan-ngoai')[1].body))).toEqual({ tenDangNhap: 'thauphu2.gl', hoTen: 'Thầu phụ hai giả lập', matKhau: 'mat-khau-gia-lap', vaiTro: 'THAU_PHU', duAnId: 'p2', doiTacId: 'dt1', hetHan: '2027-06-30' });
  });

  it('phần việc mở thêm theo dự án (M8-6): hiện đúng cờ máy chủ trả, mặc định tắt; lưu gửi đủ mọi cờ', async () => {
    const { calls } = mockServer({ ...routes, '/api/du-an/p1/tai-khoan-ngoai/pham-vi': SCOPE(), '/api/du-an/p2/tai-khoan-ngoai/pham-vi': SCOPE(['tuVanGiamSatXemHopDong']), 'PUT /api/du-an/p1/tai-khoan-ngoai/pham-vi': SCOPE(['thauPhuXemKyThanhToan']) });
    render(<AdminPage tab="tai-khoan-ngoai" />);
    await screen.findByRole('table', { name: 'Tài khoản ngoài' });
    expect(screen.getByText(/Các phần dưới đây mặc định TẮT/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull(); // chưa chọn dự án thì chưa có gì để bật
    await waitFor(() => expect(within(screen.getByLabelText('Dự án cần đặt')).getAllByRole('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Dự án cần đặt'), { target: { value: 'p1' } });
    const payments = (await screen.findByLabelText('Thầu phụ xem kỳ thanh toán đã duyệt của hợp đồng mình')) as HTMLInputElement;
    expect(screen.getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([false, false, false]);
    fireEvent.click(payments);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phần việc mở thêm' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/du-an/p1/tai-khoan-ngoai/pham-vi')).toEqual({ thauPhuXemKyThanhToan: true, thauPhuXemDonGia: false, tuVanGiamSatXemHopDong: false }));
    expect(await screen.findByText(/Đã lưu\. Có hiệu lực ngay/)).toBeInTheDocument();
    // Đổi dự án: hiện cờ của dự án đó, không mang ô vừa đánh dấu sang.
    fireEvent.change(screen.getByLabelText('Dự án cần đặt'), { target: { value: 'p2' } });
    await waitFor(() => expect((screen.getByLabelText('Tư vấn giám sát xem hợp đồng nhận thầu và BOQ') as HTMLInputElement).checked).toBe(true));
    expect((screen.getByLabelText('Thầu phụ xem kỳ thanh toán đã duyệt của hợp đồng mình') as HTMLInputElement).checked).toBe(false);
  });
});

describe('M8-5: thẻ Nhật ký truy cập', () => {
  it('bảng theo dữ liệu máy chủ: giờ Việt Nam, người và tài khoản ngoài, loại, nhóm, dự án, chi tiết; đăng nhập hỏng được đánh dấu; không có nút sửa, xóa', async () => {
    mockServer({ '/api/toi': BOARD, '/api/nhat-ky-truy-cap': LOG, '/api/du-an': PROJECTS });
    render(<AdminPage tab="nhat-ky-truy-cap" />);
    const table = await screen.findByRole('table', { name: 'Nhật ký truy cập' });
    expect(screen.getByRole('heading', { name: 'Kết quả (120 dòng)' })).toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    await waitFor(() => expect(rows[0]).toHaveTextContent('DA-GL-01'));
    expect(rows[0]).toHaveTextContent('27/11/2026 09:05');
    expect(rows[0]).toHaveTextContent('Giám đốc dự án giả lập (giamdoc.gl)');
    expect(rows[0]).toHaveTextContent('Xuất dữ liệu nhạy cảm');
    expect(rows[0]).toHaveTextContent('Đơn giá, giá trị');
    expect(rows[0]).toHaveTextContent('Được xem đơn giá giao thầu: có');
    expect(rows[1]).toHaveClass('ui-dong-cho');
    expect(rows[1]).toHaveTextContent('khong.co.gl');
    expect(rows[1]).toHaveTextContent('Lý do: KHONG_CO_TAI_KHOAN');
    expect(rows[2]).toHaveTextContent('Tài khoản ngoài');
    expect(rows[2]).toHaveTextContent('Thầu phụ xem đơn giá hợp đồng mình: có');
    expect(within(table).queryByRole('button')).toBeNull();
    // Người chỉ có quyền xem nhật ký: chỉ thấy một thẻ.
    const tabs = screen.getByRole('navigation', { name: 'Các phần của Quản trị' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Nhật ký truy cập']);
  });

  it('lọc theo người, loại, thời gian do máy chủ làm: bấm "Tra nhật ký" mới gọi; sang trang giữ điều kiện; "Bỏ lọc" về ban đầu', async () => {
    const { calls } = mockServer({ '/api/toi': ADMIN, '/api/nhat-ky-truy-cap': LOG, '/api/du-an': PROJECTS });
    render(<AdminPage tab="nhat-ky-truy-cap" />);
    await screen.findByRole('table', { name: 'Nhật ký truy cập' });
    const logCalls = () => calls.filter((c) => c.url.startsWith('/api/nhat-ky-truy-cap')).map((c) => c.url);
    expect(logCalls()).toEqual(['/api/nhat-ky-truy-cap']);
    fireEvent.change(screen.getByLabelText('Tên đăng nhập'), { target: { value: 'giamdoc.gl' } });
    await waitFor(() => expect(screen.getByRole('option', { name: 'Xuất dữ liệu nhạy cảm' })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'XUAT_NHAY_CAM' } });
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-11-27' } });
    expect(logCalls()).toHaveLength(1); // chưa bấm tra thì chưa gọi
    fireEvent.click(screen.getByRole('button', { name: 'Tra nhật ký' }));
    await waitFor(() => expect(logCalls().at(-1)).toBe('/api/nhat-ky-truy-cap?tenDangNhap=giamdoc.gl&loai=XUAT_NHAY_CAM&tuNgay=2026-11-01&denNgay=2026-11-27'));
    fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
    await waitFor(() => expect(logCalls().at(-1)).toBe('/api/nhat-ky-truy-cap?tenDangNhap=giamdoc.gl&loai=XUAT_NHAY_CAM&tuNgay=2026-11-01&denNgay=2026-11-27&trang=2'));
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc' }));
    await waitFor(() => expect(logCalls().at(-1)).toBe('/api/nhat-ky-truy-cap'));
    expect((screen.getByLabelText('Tên đăng nhập') as HTMLInputElement).value).toBe('');
  });

  it('người không có quyền nào của Quản trị: chỉ thấy lời báo, không gọi danh sách người dùng hay nhật ký', async () => {
    const { calls } = mockServer({ '/api/toi': ENGINEER });
    render(<AdminPage tab="nguoi-dung" />);
    expect(await screen.findByText('Bạn không có quyền dùng phần nào của trang Quản trị.')).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toEqual(['/api/toi']);
  });
});

describe('M32-15c: cấp quyền lập đơn mua cho đội trưởng', () => {
  const LEAD = user('u-dt', 'doitruong.gl', 'Đội trưởng giả lập', { roles: [{ id: 'r20', role: 'DOI_TRUONG', projectId: 'p1' }] });

  it('nút chỉ có ở đội trưởng, chỉ chọn được dự án đang làm đội trưởng, nói rõ người được cấp thấy giá mua', async () => {
    const server = mockServer({ '/api/toi': ADMIN, '/api/du-an': PROJECTS, '/api/don-vi': [], '/api/nguoi-dung': [...USERS, LEAD], 'POST /api/nguoi-dung/u-dt/quyen-cap-rieng': { id: 'g1' } });
    render(<AdminPage tab="nguoi-dung" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cấp quyền lập đơn mua cho doitruong.gl' }));
    expect(screen.queryByRole('button', { name: 'Cấp quyền lập đơn mua cho giamdoc.gl' })).toBeNull();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('kể cả giá mua')).toBeInTheDocument();
    const select = within(dialog).getByLabelText(/Dự án/);
    expect(within(select).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)).toEqual(['', 'p1']);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cấp quyền' }));
    await waitFor(() => expect(bodyOf(server.calls, 'POST', '/api/nguoi-dung/u-dt/quyen-cap-rieng')).toEqual({ duAnId: 'p1', quyen: 'DON_MUA_LAP' }));
  });

  it('quyền đã cấp hiện một dòng, bấm Thu thì gửi lệnh thu đúng quyền', async () => {
    vi.stubGlobal('confirm', () => true);
    const granted = { ...LEAD, grants: [{ id: 'g1', projectId: 'p1', permission: 'DON_MUA_LAP' }, { id: 'g2', projectId: 'p1', permission: 'DON_MUA_XEM' }] };
    const server = mockServer({ '/api/toi': ADMIN, '/api/du-an': PROJECTS, '/api/don-vi': [], '/api/nguoi-dung': [granted], 'DELETE /api/nguoi-dung/u-dt/quyen-cap-rieng/g1': { daThu: true } });
    render(<AdminPage tab="nguoi-dung" />);
    expect(await screen.findAllByText(/Cấp riêng: Lập và xem đơn mua/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Thu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/api/nguoi-dung/u-dt/quyen-cap-rieng/g1')).toBe(true));
  });
});
