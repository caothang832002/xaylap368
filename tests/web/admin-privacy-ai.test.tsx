// M8-9 (docs/46 mục M8, ghi chú M8-3, M8-5; PL-17, PL-18 — CHUA-DOI-CHIEU): hai thẻ "Dữ liệu cá nhân" và "AI" của màn hình Quản trị.
// Giao diện không tự quyết quyền, không tự đặt thời hạn lưu: bài kiểm lời gọi gửi lên máy chủ và việc hiện đúng điều máy chủ trả
// (đã xóa gì, giữ lại gì kèm lý do; thiếu mức rủi ro, người giám sát thì chỉ nhắc). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_MENU_PERMISSIONS, isAdminTab, visibleAdminTabs, type UserRow } from '../../app/web/src/admin/model';
import {
  exportFileName, requestError, requestSummary, riskTone, shorten, subjectOptions, valueText,
  type AiLogPage, type AiRegistry, type EraseResult, type ExportResult, type Inventory, type RequestRow, type SubjectList,
} from '../../app/web/src/admin/privacy-model';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập' }, { id: 'p2', code: 'DA-GL-02', name: 'Đường nối giả lập' }];
const ALL = ['DU_AN_XEM', 'NGUOI_DUNG_QUAN_LY', 'NHAT_KY_TRUY_CAP_XEM', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA', 'AI_CAU_HINH_SUA'];
const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ALL }] };
const LEGAL = { id: 'u-pc', hoTen: 'Pháp chế giả lập', vaiTro: [{ vaiTro: 'PHAP_CHE', duAnId: null, quyen: ['DU_AN_XEM', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA'] }] };
const PROJECT_LEGAL = { id: 'u-pc2', hoTen: 'Pháp chế dự án giả lập', vaiTro: [{ vaiTro: 'PHAP_CHE', duAnId: 'p1', quyen: ['DU_AN_XEM', 'DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA'] }] };

const UNDETERMINED = 'Chưa xác định — chờ pháp chế 368 chốt theo văn bản gốc (CHUA-DOI-CHIEU)';
const INVENTORY: Inventory = {
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  ghiChu: 'Bảng kê do phần mềm tự liệt kê theo cấu trúc dữ liệu; mục đích, thời hạn lưu và cách xử lý khi xóa là mặc định tạm, chờ pháp chế 368 đối chiếu văn bản gốc.',
  nhom: [
    { ma: 'TAI_KHOAN', ten: 'Tài khoản đăng nhập', tenChuThe: 'Người dùng phần mềm (kể cả tài khoản ngoài)', truong: ['User.username', 'User.fullName', 'User.passwordHash'], mucDich: 'Đăng nhập; ghi nhận ai lập, duyệt, ký từng chứng từ.', thoiHanLuu: UNDETERMINED, tenKhiXoa: 'Ẩn danh khi có yêu cầu, trừ khi người này đã lập, duyệt, ký chứng từ đang được giữ', ghiChu: 'Mật khẩu chỉ lưu dạng băm và luôn bị hủy khi xóa.' },
    { ma: 'PHAN_QUYEN', ten: 'Vai trò, quyền được cấp, thông báo nhắc hạn', tenChuThe: 'Người dùng phần mềm (kể cả tài khoản ngoài)', truong: ['RoleAssignment.userId'], mucDich: 'Phân quyền theo dự án; gửi nhắc hạn trong ứng dụng.', thoiHanLuu: UNDETERMINED, tenKhiXoa: 'Xóa khi có yêu cầu', ghiChu: '' },
    { ma: 'VET_VA_CHUNG_TU', ten: 'Người lập, duyệt, ký trên chứng từ và vết thao tác', tenChuThe: 'Người dùng phần mềm (kể cả tài khoản ngoài)', truong: ['AuditLog.userId'], mucDich: 'Truy được ai lập, duyệt, ký chứng từ.', thoiHanLuu: UNDETERMINED, tenKhiXoa: 'Giữ lại và đánh dấu (chứng từ, vết kiểm soát)', ghiChu: '' },
    { ma: 'NHAN_SU_LY_LICH', ten: 'Lý lịch nghề nghiệp của nhân sự chủ chốt', tenChuThe: 'Nhân sự chủ chốt của dự án', truong: ['KeyPersonnel.education'], mucDich: 'Đánh giá năng lực trước khi giao vị trí.', thoiHanLuu: UNDETERMINED, tenKhiXoa: 'Xóa khi có yêu cầu', ghiChu: '' },
  ],
};
const SUBJECTS: SubjectList = {
  nguoiDung: [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', tenDangNhap: 'ketoan.gl', hoTen: 'Kế toán giả lập', dangHoatDong: true, taiKhoanNgoai: false, daXuLyXoaLuc: null },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', tenDangNhap: 'tvgs.gl', hoTen: 'Tư vấn giám sát giả lập', dangHoatDong: true, taiKhoanNgoai: true, daXuLyXoaLuc: null },
    { id: 'aaaaaaaa-0000-4000-8000-000000000003', tenDangNhap: 'da-xoa-aaaaaaaa-1f2e3d', hoTen: 'Người dùng đã xóa dữ liệu theo yêu cầu', dangHoatDong: false, taiKhoanNgoai: false, daXuLyXoaLuc: '2026-11-20T03:00:00.000Z' },
  ],
  nhanSuChuChot: [{ id: 'bbbbbbbb-0000-4000-8000-000000000001', hoTen: 'Nguyễn Văn Giả Lập', viTri: 'CHI_HUY_TRUONG', duAnId: 'p1', maDuAn: 'DA-GL-01', daXuLyXoaLuc: null }],
};
const BASIS = 'Thư yêu cầu giả lập số 01/YC-GL ngày 27/11/2026';
const REQUESTS: RequestRow[] = [
  { id: 'y2', loai: 'XOA', loaiChuThe: 'NGUOI_DUNG', chuTheId: 'aaaaaaaa-0000-4000-8000-000000000003', chuThe: 'Người dùng #aaaaaaaa', canCu: 'Thư yêu cầu giả lập số 00/YC-GL', ketQua: { daXoa: [{}, {}], giuLai: [], daAnDanhHoTen: true }, nguoiXuLy: 'Pháp chế giả lập', luc: '2026-11-20T03:00:00.000Z' },
  { id: 'y1', loai: 'XUAT', loaiChuThe: 'NGUOI_DUNG', chuTheId: 'aaaaaaaa-0000-4000-8000-000000000003', chuThe: 'Người dùng #aaaaaaaa', canCu: 'Thư yêu cầu giả lập số 00/YC-GL', ketQua: { soNhom: 4 }, nguoiXuLy: 'Pháp chế giả lập', luc: '2026-11-20T02:00:00.000Z' },
];
const EXPORTED: ExportResult = {
  yeuCauId: 'y3', loaiChuThe: 'NGUOI_DUNG', chuTheId: 'aaaaaaaa-0000-4000-8000-000000000001', xuatLuc: '2026-11-27T08:10:00.000Z',
  duLieu: [
    { nhom: 'TAI_KHOAN', noiDung: { tenDangNhap: 'ketoan.gl', hoTen: 'Kế toán giả lập', dangHoatDong: true, taiKhoanNgoai: false, doiTac: null, taoLuc: '2026-09-01T01:00:00.000Z', daXuLyXoaLuc: null } },
    { nhom: 'PHAN_QUYEN', noiDung: { vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: 'p1' }], quyenCapRieng: [] } },
    { nhom: 'VET_VA_CHUNG_TU', noiDung: { thamChieu: [{ bang: 'Invoice', truong: 'createdById', soDong: 3 }] } },
  ],
};
const ERASED: EraseResult = {
  yeuCauId: 'y4', chuThe: 'Người dùng #aaaaaaaa', xuLyLuc: '2026-11-27T08:20:00.000Z', daAnDanhHoTen: false,
  daXoa: [{ nhom: 'TAI_KHOAN', noiDung: 'Mật khẩu (đã hủy); tài khoản khóa vĩnh viễn' }, { nhom: 'PHAN_QUYEN', noiDung: '1 vai trò, 0 quyền cấp riêng, 2 thông báo nhắc hạn' }],
  giuLai: [
    { bang: 'User', truong: 'fullName, username', soDong: 1, lyDo: 'Người này đã lập, duyệt hoặc ký chứng từ đang được giữ: giữ họ tên, tên đăng nhập để chứng từ còn truy được người thực hiện.' },
    { bang: 'Invoice', truong: 'createdById', soDong: 3, lyDo: 'Chứng từ, hồ sơ công trình hoặc vết kiểm soát phải lưu: giữ nguyên, chỉ đánh dấu (căn cứ cụ thể chờ pháp chế 368 xác nhận).' },
  ],
};
const privacyRoutes = (extra: Record<string, unknown> = {}) => ({ '/api/toi': LEGAL, '/api/du-lieu-ca-nhan/bang-ke': INVENTORY, '/api/du-lieu-ca-nhan/chu-the': SUBJECTS, '/api/du-lieu-ca-nhan/yeu-cau': REQUESTS, ...extra });

const fn = (extra: Record<string, unknown> = {}) => ({
  ma: 'NHAT_KY_TACH_LOI_NOI', ten: 'Tách lời nói, ghi chú thành dòng công việc và sự việc của nhật ký thi công', phanHe: 'M2 — Nhật ký thi công',
  mucDich: 'Giúp người lập nhật ký nhập nhanh.', duLieuDauVao: 'Đoạn văn người lập đọc hoặc gõ; mã, nội dung, đơn vị của dòng BOQ (không có đơn giá).',
  nguoiQuyetDinh: 'Người lập nhật ký chấp nhận hoặc sửa TỪNG dòng có nhãn "AI đề xuất".', luuVet: 'Bảng AiProposal.',
  mucRuiRo: 'CHUA_PHAN_LOAI', tenMucRuiRo: 'Chưa tự đánh giá', ghiChuRuiRo: null, nguoiGiamSat: null, capNhatLuc: null,
  canhBao: ['Chưa tự đánh giá mức rủi ro.', 'Chưa ghi người giám sát chức năng.'], ...extra,
});
const registry = (extra: Partial<AiRegistry> = {}): AiRegistry => ({
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU', ghiChu: 'Mức rủi ro là tự đánh giá nội bộ của 368, không phải kết luận phân loại theo quy định pháp luật về AI.',
  mucRuiRo: [{ ma: 'CHUA_PHAN_LOAI', ten: 'Chưa tự đánh giá' }, { ma: 'THAP', ten: 'Thấp' }, { ma: 'TRUNG_BINH', ten: 'Trung bình' }, { ma: 'CAO', ten: 'Cao' }],
  duocSua: true, ungVienGiamSat: [{ id: 'u-gd', hoTen: 'Giám đốc dự án giả lập' }, { id: 'u-pc', hoTen: 'Pháp chế giả lập' }], nhaCungCapNgoaiDaDangKy: [], chucNang: [fn()], ...extra,
});
const SETTING = (on: boolean) => ({ choPhepGuiRaNgoai: on, nhaCungCapDangDung: { ma: 'NOI_BO', ten: 'Bản tách câu nội bộ', goiRaNgoai: false }, nhaCungCapNgoaiDaDangKy: [] });
const AI_LOG: AiLogPage = {
  tong: 2, trang: 1, soDongMoiTrang: 50,
  dong: [
    { deXuatId: 'd2', chucNang: 'NHAT_KY_TACH_LOI_NOI', tenChucNang: 'Tách lời nói thành dòng nhật ký', nhaCungCap: 'NGOAI_GL', goiRaNgoai: true, luc: '2026-11-27T02:05:00.000Z', nguoiYeuCau: 'Kỹ thuật giả lập', vanBanDauVao: 'Sáng đổ 5 m3 bê tông giả lập', daDuyet: false, nguoiDuyet: null, duyetLuc: null },
    { deXuatId: 'd1', chucNang: 'NHAT_KY_TACH_LOI_NOI', tenChucNang: 'Tách lời nói thành dòng nhật ký', nhaCungCap: 'NOI_BO', goiRaNgoai: false, luc: '2026-11-26T02:05:00.000Z', nguoiYeuCau: 'Kỹ thuật giả lập', vanBanDauVao: 'Chiều lắp 12 tấm ván khuôn giả lập', daDuyet: true, nguoiDuyet: 'Kỹ thuật giả lập', duyetLuc: '2026-11-26T09:00:00.000Z' },
  ],
};

beforeEach(() => {
  setToken('tok');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

type Calls = { method: string; url: string; body: unknown }[];
const bodyOf = (calls: Calls, method: string, url: string) => {
  const call = calls.find((c) => c.method === method && c.url === url);
  return call ? (JSON.parse(String(call.body)) as Record<string, unknown>) : null;
};
const posts = (calls: Calls) => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`);

describe('M8-9: hàm thuần, địa chỉ và menu của hai thẻ mới', () => {
  it('PL-17, PL-18: địa chỉ thẻ; thẻ hiện theo quyền TOÀN CÔNG TY; pháp chế thấy mục Quản trị, tài khoản ngoài thì không', () => {
    expect(parseRoute('#/quan-tri/du-lieu-ca-nhan')).toEqual({ page: 'quan-tri', tab: 'du-lieu-ca-nhan' });
    expect(parseRoute('#/quan-tri/ai')).toEqual({ page: 'quan-tri', tab: 'ai' });
    expect(isAdminTab('du-lieu-ca-nhan')).toBe(true);
    expect(visibleAdminTabs(ADMIN)).toEqual(['nguoi-dung', 'tai-khoan-ngoai', 'nhat-ky-truy-cap', 'du-lieu-ca-nhan', 'ai', 'ban-ve', 'hai-lop']); // VC-1b: thêm thẻ Bản vẽ; VC-4b: thẻ Xác thực hai lớp
    expect(visibleAdminTabs(LEGAL)).toEqual(['du-lieu-ca-nhan', 'ai']);
    // Vai trò pháp chế gán theo một dự án: quyền này chỉ có tác dụng khi gán toàn công ty (giống máy chủ).
    expect(visibleAdminTabs(PROJECT_LEGAL)).toEqual([]);
    expect(ADMIN_MENU_PERMISSIONS).toEqual(expect.arrayContaining(['DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA']));
    const labels = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(LEGAL)).toContain('Quản trị');
    expect(labels({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['DU_LIEU_CA_NHAN_QUAN_LY', 'AI_SO_DANG_KY_SUA'] }] })).not.toContain('Quản trị');
  });

  it('PL-17: nhãn chủ thể đủ để nhận đúng người; thiếu chủ thể, thiếu căn cứ thì báo tại ô; tóm tắt sổ yêu cầu; tên tệp không chứa họ tên', () => {
    expect(subjectOptions(null, 'NGUOI_DUNG')).toEqual([]);
    expect(subjectOptions(SUBJECTS, 'NGUOI_DUNG').map((o) => o.nhan)).toEqual([
      'Kế toán giả lập (ketoan.gl)',
      'Tư vấn giám sát giả lập (tvgs.gl) — tài khoản ngoài',
      'Người dùng đã xóa dữ liệu theo yêu cầu (da-xoa-aaaaaaaa-1f2e3d) — đã xử lý xóa',
    ]);
    expect(subjectOptions(SUBJECTS, 'NGUOI_DUNG').map((o) => o.daXuLyXoa)).toEqual([false, false, true]);
    expect(subjectOptions(SUBJECTS, 'NHAN_SU_CHU_CHOT')).toEqual([{ id: 'bbbbbbbb-0000-4000-8000-000000000001', nhan: 'Nguyễn Văn Giả Lập — Chỉ huy trưởng, DA-GL-01', daXuLyXoa: false }]);
    expect(requestError('', '  ')).toEqual({ chuThe: 'Cần chọn chủ thể dữ liệu.', canCu: 'Cần ghi căn cứ: văn bản hoặc thư yêu cầu của chủ thể dữ liệu (số, ngày).' });
    expect(requestError('x', ' abc ')).toMatchObject({ chuThe: null, canCu: expect.any(String) });
    expect(requestError('x', BASIS)).toEqual({ chuThe: null, canCu: null });
    expect(requestSummary(REQUESTS[1])).toBe('Đã xuất 4 nhóm dữ liệu');
    expect(requestSummary(REQUESTS[0])).toBe('Đã xóa 2 nhóm · giữ lại 0 mục (có lý do) · đã ẩn danh họ tên');
    expect(requestSummary({ ...REQUESTS[0], ketQua: null })).toBe('Đã xóa 0 nhóm · giữ lại 0 mục (có lý do)');
    expect(exportFileName(EXPORTED)).toBe('du-lieu-ca-nhan-nguoi-dung-aaaaaaaa-2026-11-27.json');
    expect(exportFileName({ loaiChuThe: 'NHAN_SU_CHU_CHOT', chuTheId: 'bbbbbbbb-0000', xuatLuc: '2026-11-27T08:10:00.000Z' })).toBe('du-lieu-ca-nhan-nhan-su-bbbbbbbb-2026-11-27.json');
  });

  it('giá trị xuất hiện bằng chữ đọc được (có/không, giờ Việt Nam, danh sách dài chỉ ghi số dòng); màu mức rủi ro; rút gọn văn bản', () => {
    expect(valueText(null)).toBe('—');
    expect(valueText(true)).toBe('có');
    expect(valueText(false)).toBe('không');
    expect(valueText(96)).toBe('96');
    expect(valueText('2026-11-27T02:05:00.000Z')).toBe('27/11/2026 09:05');
    expect(valueText([])).toBe('không có');
    expect(valueText([{ vaiTro: 'KE_TOAN', duAnId: 'p1' }])).toBe('Vai trò: KE_TOAN, Mã dự án: p1');
    expect(valueText([{ bang: 'Invoice', truong: 'createdById', soDong: 3 }, { bang: 'Contract', truong: 'createdById', soDong: 1 }])).toBe('Bảng: Invoice, Cột: createdById, Số dòng: 3; Bảng: Contract, Cột: createdById, Số dòng: 1');
    expect(valueText(Array.from({ length: 200 }, (_, i) => ({ luc: i })))).toBe('200 dòng (xem đủ trong tệp tải về)');
    expect([riskTone('CHUA_PHAN_LOAI'), riskTone('THAP'), riskTone('TRUNG_BINH'), riskTone('CAO'), riskTone('MUC_LA')]).toEqual(['nhap', 'dat', 'cho', 'loi', 'nhap']);
    expect(shorten('  Sáng   đổ\n5 m3  ')).toBe('Sáng đổ 5 m3');
    expect(shorten('a'.repeat(200))).toHaveLength(141);
  });
});

describe('M8-9, PL-17: thẻ Dữ liệu cá nhân', () => {
  it('bảng kê hiện đúng điều máy chủ trả — thời hạn lưu "chưa xác định", ghi rõ CHUA-DOI-CHIEU; sổ các lần đã xử lý; pháp chế không gọi danh sách người dùng', async () => {
    const { calls } = mockServer(privacyRoutes());
    render(<AdminPage tab="nguoi-dung" />); // pháp chế không có thẻ Người dùng: tự mở thẻ đầu tiên mình có quyền
    const inventory = await screen.findByRole('table', { name: 'Bảng kê dữ liệu cá nhân' });
    expect(screen.getAllByText('Trạng thái đối chiếu pháp lý: CHUA-DOI-CHIEU.').length).toBeGreaterThan(0);
    expect(screen.getByText(/mặc định tạm, chờ pháp chế 368 đối chiếu văn bản gốc/)).toBeInTheDocument();
    expect(within(inventory).getAllByText(UNDETERMINED)).toHaveLength(INVENTORY.nhom.length);
    expect(inventory.textContent).not.toMatch(/\d+\s*(năm|tháng)/); // giao diện không tự đặt con số thời hạn lưu
    expect(within(inventory).getByText('Tài khoản đăng nhập').closest('tr')).toHaveTextContent('Ẩn danh khi có yêu cầu, trừ khi người này đã lập, duyệt, ký chứng từ đang được giữ');
    const log = screen.getByRole('table', { name: 'Sổ yêu cầu dữ liệu cá nhân' });
    expect(screen.getByRole('heading', { name: 'Sổ các lần đã xử lý (2)' })).toBeInTheDocument();
    expect(within(log).getAllByText('Người dùng #aaaaaaaa')).toHaveLength(2);
    expect(within(log).getByText('Đã xóa 2 nhóm · giữ lại 0 mục (có lý do) · đã ẩn danh họ tên')).toBeInTheDocument();
    expect(within(log).getByText('20/11/2026 10:00')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của Quản trị' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Dữ liệu cá nhân', 'AI']);
    expect(within(tabs).getByRole('link', { name: 'Dữ liệu cá nhân' })).toHaveAttribute('aria-current', 'page');
    expect(calls.map((c) => c.url).sort()).toEqual(['/api/du-lieu-ca-nhan/bang-ke', '/api/du-lieu-ca-nhan/chu-the', '/api/du-lieu-ca-nhan/yeu-cau', '/api/toi']);
  });

  it('xuất: bắt buộc chọn chủ thể và ghi căn cứ (thiếu thì không gọi máy chủ); xuất xong hiện từng nhóm bằng chữ đọc được và tải lại sổ', async () => {
    const { calls } = mockServer(privacyRoutes({ 'POST /api/du-lieu-ca-nhan/xuat': EXPORTED }));
    render(<AdminPage tab="du-lieu-ca-nhan" />);
    await screen.findByRole('option', { name: 'Kế toán giả lập (ketoan.gl)' });
    fireEvent.click(screen.getByRole('button', { name: 'Xuất dữ liệu' }));
    expect(screen.getByText('Cần chọn chủ thể dữ liệu.')).toBeInTheDocument();
    expect(screen.getByText('Cần ghi căn cứ: văn bản hoặc thư yêu cầu của chủ thể dữ liệu (số, ngày).')).toBeInTheDocument();
    expect(posts(calls)).toEqual([]);

    fireEvent.change(screen.getByLabelText(/Chủ thể dữ liệu/), { target: { value: SUBJECTS.nguoiDung[0].id } });
    fireEvent.change(screen.getByLabelText(/Căn cứ/), { target: { value: `  ${BASIS} ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Xuất dữ liệu' }));
    await screen.findByRole('heading', { name: 'Dữ liệu đã xuất' });
    expect(bodyOf(calls, 'POST', '/api/du-lieu-ca-nhan/xuat')).toEqual({ loaiChuThe: 'NGUOI_DUNG', chuTheId: SUBJECTS.nguoiDung[0].id, canCu: BASIS });
    const account = screen.getByRole('region', { name: 'Tài khoản đăng nhập' });
    expect(account).toHaveTextContent('Tên đăng nhậpketoan.gl');
    expect(account).toHaveTextContent('Tài khoản đang dùngcó');
    expect(account).toHaveTextContent('Tạo lúc01/09/2026 08:00');
    expect(screen.getByRole('region', { name: 'Vai trò, quyền được cấp, thông báo nhắc hạn' })).toHaveTextContent('Vai trò: KE_TOAN, Mã dự án: p1');
    expect(screen.getByRole('region', { name: 'Người lập, duyệt, ký trên chứng từ và vết thao tác' })).toHaveTextContent('Bảng: Invoice, Cột: createdById, Số dòng: 3');
    expect(screen.getByText(/Chứng từ người này lập, duyệt, ký chỉ được đếm số lượng/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải về tệp .json' })).toBeInTheDocument();
    // Sổ yêu cầu và danh sách chủ thể được tải lại sau khi xử lý.
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/du-lieu-ca-nhan/yeu-cau')).toHaveLength(2));
    expect(posts(calls)).toEqual(['POST /api/du-lieu-ca-nhan/xuat']);
  });

  it('xóa: hỏi lại trước khi xóa (bấm "Thôi" thì không gọi); xong hiện ĐÃ XÓA gì và GIỮ LẠI gì kèm lý do, ô nhập được dọn', async () => {
    const { calls } = mockServer(privacyRoutes({ 'POST /api/du-lieu-ca-nhan/xoa': ERASED }));
    render(<AdminPage tab="du-lieu-ca-nhan" />);
    await screen.findByRole('option', { name: 'Kế toán giả lập (ketoan.gl)' });
    // Chưa ghi căn cứ thì chưa mở hộp hỏi lại.
    fireEvent.change(screen.getByLabelText(/Chủ thể dữ liệu/), { target: { value: SUBJECTS.nguoiDung[0].id } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(screen.getByLabelText(/Căn cứ/), { target: { value: BASIS } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }));
    let dialog = screen.getByRole('dialog', { name: 'Xóa dữ liệu cá nhân theo yêu cầu?' });
    expect(dialog).toHaveTextContent('Kế toán giả lập (ketoan.gl)');
    expect(dialog).toHaveTextContent('Tài khoản bị khóa vĩnh viễn');
    expect(dialog).toHaveTextContent('Chứng từ, nhật ký truy cập, vết thao tác được giữ nguyên');
    expect(dialog).toHaveTextContent('Không khôi phục được sau khi xóa.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thôi' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(calls)).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }));
    dialog = screen.getByRole('dialog', { name: 'Xóa dữ liệu cá nhân theo yêu cầu?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa dữ liệu cá nhân' }));
    await screen.findByRole('heading', { name: 'Kết quả xử lý xóa' });
    expect(bodyOf(calls, 'POST', '/api/du-lieu-ca-nhan/xoa')).toEqual({ loaiChuThe: 'NGUOI_DUNG', chuTheId: SUBJECTS.nguoiDung[0].id, canCu: BASIS });
    expect(screen.getByText(/Đã xử lý yêu cầu xóa của Người dùng #aaaaaaaa lúc 27\/11\/2026 15:20\. Họ tên được giữ lại/)).toBeInTheDocument();
    const deleted = screen.getByRole('table', { name: 'Dữ liệu đã xóa' });
    expect(within(deleted).getByText('Tài khoản đăng nhập').closest('tr')).toHaveTextContent('Mật khẩu (đã hủy); tài khoản khóa vĩnh viễn');
    const kept = screen.getByRole('table', { name: 'Dữ liệu giữ lại' });
    expect(within(kept).getByText('Invoice').closest('tr')).toHaveTextContent('Chứng từ, hồ sơ công trình hoặc vết kiểm soát phải lưu: giữ nguyên, chỉ đánh dấu');
    expect(within(kept).getByText('User').closest('tr')).toHaveTextContent('giữ họ tên, tên đăng nhập để chứng từ còn truy được người thực hiện');
    expect((screen.getByLabelText(/Căn cứ/) as HTMLTextAreaElement).value).toBe('');
    expect((screen.getByLabelText(/Chủ thể dữ liệu/) as HTMLSelectElement).value).toBe('');
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/du-lieu-ca-nhan/chu-the')).toHaveLength(2));
  });

  it('nhân sự chủ chốt: hộp hỏi lại nói rõ chỉ xóa phần lý lịch; người đã xử lý xóa thì nút xóa tắt; máy chủ từ chối thì hiện lỗi', async () => {
    const { calls } = mockServer(privacyRoutes({ 'POST /api/du-lieu-ca-nhan/xoa': () => ({ status: 403, body: { message: 'Không tự xử lý yêu cầu xóa dữ liệu của chính mình; hãy để người khác có quyền thực hiện.' } }) }));
    render(<AdminPage tab="du-lieu-ca-nhan" />);
    await screen.findByRole('option', { name: 'Kế toán giả lập (ketoan.gl)' });
    // Người đã xử lý xóa: chỉ còn xuất phần giữ lại.
    fireEvent.change(screen.getByLabelText(/Chủ thể dữ liệu/), { target: { value: SUBJECTS.nguoiDung[2].id } });
    expect(screen.getByText(/đã được xử lý xóa trước đó; mỗi chủ thể chỉ xử lý xóa một lần/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Xuất dữ liệu' })).toBeEnabled();
    // Đổi loại chủ thể thì ô chọn người được dọn, danh sách đổi theo.
    fireEvent.change(screen.getByLabelText('Loại chủ thể'), { target: { value: 'NHAN_SU_CHU_CHOT' } });
    expect((screen.getByLabelText(/Chủ thể dữ liệu/) as HTMLSelectElement).value).toBe('');
    expect(screen.queryByRole('option', { name: 'Kế toán giả lập (ketoan.gl)' })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Chủ thể dữ liệu/), { target: { value: SUBJECTS.nhanSuChuChot[0].id } });
    fireEvent.change(screen.getByLabelText(/Căn cứ/), { target: { value: BASIS } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa dữ liệu theo yêu cầu…' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Nguyễn Văn Giả Lập — Chỉ huy trưởng, DA-GL-01');
    expect(dialog).toHaveTextContent('Xóa phần lý lịch: trình độ, chuyên ngành, số tháng kinh nghiệm, công trình đã làm.');
    expect(dialog).toHaveTextContent('Giữ họ tên, vị trí, quyết định giao, chứng chỉ, kết luận đánh giá và tệp đính kèm');
    expect(dialog).not.toHaveTextContent('Mật khẩu');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa dữ liệu cá nhân' }));
    expect(await screen.findByText('Không tự xử lý yêu cầu xóa dữ liệu của chính mình; hãy để người khác có quyền thực hiện.')).toBeInTheDocument();
    expect(bodyOf(calls, 'POST', '/api/du-lieu-ca-nhan/xoa')).toMatchObject({ loaiChuThe: 'NHAN_SU_CHU_CHOT', chuTheId: SUBJECTS.nhanSuChuChot[0].id });
    expect(screen.queryByRole('heading', { name: 'Kết quả xử lý xóa' })).toBeNull();
    // Lỗi thì giữ nguyên điều đã nhập để làm lại.
    expect((screen.getByLabelText(/Căn cứ/) as HTMLTextAreaElement).value).toBe(BASIS);
  });
});

describe('M8-9, PL-18: thẻ AI — sổ đăng ký chức năng AI', () => {
  it('sổ hiện mục đích, dữ liệu đưa cho AI, bước con người quyết định; thiếu mức rủi ro và người giám sát thì CHỈ NHẮC; không khẳng định phân loại theo luật', async () => {
    mockServer({ '/api/toi': LEGAL, '/api/ai/so-dang-ky': registry({ duocSua: false, ungVienGiamSat: [] }), '/api/du-an': PROJECTS });
    render(<AdminPage tab="ai" />);
    expect(await screen.findByRole('heading', { name: 'Sổ đăng ký chức năng AI (1)' })).toBeInTheDocument();
    expect(screen.getByText('Trạng thái đối chiếu pháp lý: CHUA-DOI-CHIEU.')).toBeInTheDocument();
    expect(screen.getByText(/không phải kết luận phân loại theo quy định pháp luật về AI/)).toBeInTheDocument();
    expect(screen.getByText(/AI chỉ đề xuất, người có trách nhiệm chấp nhận hoặc sửa rồi mới thành dữ liệu/)).toBeInTheDocument();
    expect(screen.getByText('Người lập nhật ký chấp nhận hoặc sửa TỪNG dòng có nhãn "AI đề xuất".')).toBeInTheDocument();
    expect(screen.getByText(/không có đơn giá/)).toBeInTheDocument();
    expect(screen.getByText('Chưa tự đánh giá')).toHaveClass('ui-nhan-nhap');
    expect(screen.getByText('Chưa ghi')).toBeInTheDocument();
    expect(screen.getByText(/Chưa tự đánh giá mức rủi ro\. Chưa ghi người giám sát chức năng\. Chức năng vẫn chạy; phần mềm chỉ nhắc\./)).toBeInTheDocument();
    // Máy chủ báo không được sửa thì không có nút ghi.
    expect(screen.queryByRole('button', { name: /Ghi mức rủi ro và người giám sát/ })).toBeNull();
  });

  it('ghi mức rủi ro tự đánh giá và người giám sát: người giám sát chọn từ danh sách máy chủ trả; lưu xong tải lại sổ; máy chủ từ chối thì hộp không đóng', async () => {
    let attempts = 0;
    let saved = false;
    const done = fn({ mucRuiRo: 'THAP', tenMucRuiRo: 'Thấp', ghiChuRuiRo: 'Tự đánh giá giả lập', nguoiGiamSat: { id: 'u-gd', hoTen: 'Giám đốc dự án giả lập', dangHoatDong: true }, capNhatLuc: '2026-11-27T08:00:00.000Z', canhBao: [] });
    const { calls } = mockServer({
      '/api/toi': LEGAL, '/api/du-an': PROJECTS,
      '/api/ai/so-dang-ky': () => ({ body: saved ? registry({ chucNang: [done] }) : registry() }),
      'PUT /api/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI': () => {
        if (++attempts === 1) return { status: 400, body: { message: 'Người giám sát đang bị khóa tài khoản.' } };
        saved = true;
        return { body: done };
      },
    });
    render(<AdminPage tab="ai" />);
    fireEvent.click(await screen.findByRole('button', { name: /Ghi mức rủi ro và người giám sát/ }));
    const dialog = screen.getByRole('dialog', { name: 'Ghi phần 368 tự khai' });
    expect([...(within(dialog).getByLabelText('Mức rủi ro tự đánh giá') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Chưa tự đánh giá', 'Thấp', 'Trung bình', 'Cao']);
    expect(dialog).toHaveTextContent('Thang nội bộ của 368, không phải kết luận phân loại theo quy định pháp luật.');
    expect([...(within(dialog).getByLabelText('Người giám sát') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['— Chưa ghi —', 'Giám đốc dự án giả lập', 'Pháp chế giả lập']);
    fireEvent.change(within(dialog).getByLabelText('Mức rủi ro tự đánh giá'), { target: { value: 'THAP' } });
    fireEvent.change(within(dialog).getByLabelText('Ghi chú đánh giá'), { target: { value: ' Tự đánh giá giả lập ' } });
    fireEvent.change(within(dialog).getByLabelText('Người giám sát'), { target: { value: 'u-gd' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    expect(await within(dialog).findByText('Người giám sát đang bị khóa tài khoản.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodyOf(calls, 'PUT', '/api/ai/so-dang-ky/NHAT_KY_TACH_LOI_NOI')).toEqual({ mucRuiRo: 'THAP', ghiChuRuiRo: 'Tự đánh giá giả lập', nguoiGiamSatId: 'u-gd' });
    expect(await screen.findByText('Thấp')).toHaveClass('ui-nhan-dat');
    expect(screen.getByText('Giám đốc dự án giả lập')).toBeInTheDocument();
    expect(screen.getByText('27/11/2026 15:00')).toBeInTheDocument();
    expect(screen.queryByText(/phần mềm chỉ nhắc/)).toBeNull();
  });

  it('người giám sát đã bị khóa tài khoản: sổ ghi rõ và ô chọn về "chưa ghi" để buộc chọn người khác', async () => {
    const locked = fn({ mucRuiRo: 'CAO', tenMucRuiRo: 'Cao', nguoiGiamSat: { id: 'u-cu', hoTen: 'Người đã nghỉ giả lập', dangHoatDong: false }, canhBao: ['Người giám sát đã bị khóa tài khoản: cần ghi người khác.'] });
    mockServer({ '/api/toi': LEGAL, '/api/du-an': PROJECTS, '/api/ai/so-dang-ky': registry({ chucNang: [locked] }) });
    render(<AdminPage tab="ai" />);
    expect(await screen.findByText('Người đã nghỉ giả lập (tài khoản đã khóa)')).toBeInTheDocument();
    expect(screen.getByText('Cao')).toHaveClass('ui-nhan-loi');
    fireEvent.click(screen.getByRole('button', { name: /Ghi mức rủi ro và người giám sát/ }));
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Người giám sát') as HTMLSelectElement).value).toBe('');
    expect((within(dialog).getByLabelText('Mức rủi ro tự đánh giá') as HTMLSelectElement).value).toBe('CAO');
  });
});

describe('M8-9, PL-17: thẻ AI — gửi dữ liệu ra dịch vụ ngoài và nhật ký AI theo dự án', () => {
  it('chưa chọn dự án thì chưa gọi; bật gửi ra ngoài phải xác nhận (bấm Hủy thì không gọi); nhật ký ghi rõ lần nào có gửi ra ngoài, ai duyệt', async () => {
    let on = false;
    const { calls } = mockServer({
      '/api/toi': ADMIN, '/api/du-an': PROJECTS, '/api/ai/so-dang-ky': registry(),
      '/api/du-an/p1/ai/cau-hinh': () => ({ body: SETTING(on) }),
      'PUT /api/du-an/p1/ai/cau-hinh': () => {
        on = true;
        return { body: SETTING(true) };
      },
      '/api/du-an/p1/ai/nhat-ky': AI_LOG,
    });
    render(<AdminPage tab="ai" />);
    await screen.findByRole('option', { name: 'DA-GL-01 – Cầu vượt sông giả lập' });
    expect(screen.getByText(/Chọn một dự án để bật tắt việc gửi dữ liệu ra dịch vụ AI ngoài/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/ai/cau-hinh') || c.url.includes('/ai/nhat-ky'))).toBe(false);

    fireEvent.change(screen.getByLabelText('Dự án cần xem'), { target: { value: 'p1' } });
    const box = (await screen.findByLabelText('Cho phép gửi dữ liệu của dự án này ra dịch vụ AI ngoài')) as HTMLInputElement;
    expect(box.checked).toBe(false); // mặc định tắt
    expect(screen.getByText(/Mặc định TẮT\. Đang dùng: Bản tách câu nội bộ \(chạy nội bộ, không gửi dữ liệu ra ngoài\)/)).toBeInTheDocument();
    expect(screen.getByText(/Phần mềm chưa nối dịch vụ AI ngoài nào/)).toBeInTheDocument();

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình AI của dự án' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('ra dịch vụ AI ngoài?'));
    expect(posts(calls)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình AI của dự án' }));
    await waitFor(() => expect(bodyOf(calls, 'PUT', '/api/du-an/p1/ai/cau-hinh')).toEqual({ choPhepGuiRaNgoai: true }));
    expect(await screen.findByText('Đã lưu. Mỗi lần đổi đều có ghi vết.')).toBeInTheDocument();
    // Tắt lại thì không cần hỏi.
    await waitFor(() => expect((screen.getByLabelText('Cho phép gửi dữ liệu của dự án này ra dịch vụ AI ngoài') as HTMLInputElement).checked).toBe(true));
    fireEvent.click(screen.getByLabelText('Cho phép gửi dữ liệu của dự án này ra dịch vụ AI ngoài'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình AI của dự án' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(calls.filter((c) => c.method === 'PUT')[1].body))).toEqual({ choPhepGuiRaNgoai: false });

    const log = await screen.findByRole('table', { name: 'Nhật ký AI của dự án' });
    expect(screen.getByRole('heading', { name: 'Nhật ký AI của dự án (2 lần đề xuất)' })).toBeInTheDocument();
    const outside = within(log).getByText('Sáng đổ 5 m3 bê tông giả lập').closest('tr')!;
    expect(outside).toHaveTextContent('Có gửi ra ngoài');
    expect(outside).toHaveTextContent('Chưa duyệt');
    expect(outside).toHaveClass('ui-dong-cho');
    const inside = within(log).getByText('Chiều lắp 12 tấm ván khuôn giả lập').closest('tr')!;
    expect(inside).toHaveTextContent('Nội bộ');
    expect(inside).toHaveTextContent('Kỹ thuật giả lập · 26/11/2026 16:00');
  });

  it('pháp chế xem được cấu hình và nhật ký AI của dự án nhưng không có quyền cấu hình: ô chọn tắt, không có nút lưu; lỗi của máy chủ hiện rõ', async () => {
    const { calls } = mockServer({
      '/api/toi': LEGAL, '/api/du-an': PROJECTS, '/api/ai/so-dang-ky': registry(),
      '/api/du-an/p2/ai/cau-hinh': SETTING(false),
      '/api/du-an/p2/ai/nhat-ky': () => ({ status: 403, body: { message: 'Bạn không được dùng chức năng này.' } }),
    });
    render(<AdminPage tab="ai" />);
    await screen.findByRole('option', { name: 'DA-GL-02 – Đường nối giả lập' });
    fireEvent.change(screen.getByLabelText('Dự án cần xem'), { target: { value: 'p2' } });
    expect(await screen.findByLabelText('Cho phép gửi dữ liệu của dự án này ra dịch vụ AI ngoài')).toBeDisabled();
    expect(screen.getByText(/Chỉ người có quyền cấu hình AI của dự án này/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu cấu hình AI của dự án' })).toBeNull();
    expect(await screen.findByText('Bạn không được dùng chức năng này.')).toBeInTheDocument();
    expect(posts(calls)).toEqual([]);
  });
});

describe('M8-9, PL-17: bảng người dùng hiện "đã xử lý xóa dữ liệu"', () => {
  it('tài khoản đã xử lý xóa: nhãn riêng, ghi "Khóa vĩnh viễn", không còn nút gán vai trò, đặt lại mật khẩu, mở khóa', async () => {
    const user = (id: string, username: string, fullName: string, extra: Partial<UserRow> = {}): UserRow => ({ id, username, fullName, active: true, external: false, partnerId: null, expiresAt: null, personalDataErasedAt: null, roles: [], grants: [], ...extra });
    const users = [
      user('u-admin', 'quantri', 'Quản trị giả lập', { roles: [{ id: 'r1', role: 'QUAN_TRI', projectId: null }] }),
      user('u-khoa', 'nghiviec.gl', 'Người đã nghỉ giả lập', { active: false }),
      user('u-xoa', 'da-xoa-aaaaaaaa-1f2e3d', 'Người dùng đã xóa dữ liệu theo yêu cầu', { active: false, personalDataErasedAt: '2026-11-20T03:00:00.000Z' }),
    ];
    mockServer({ '/api/toi': ADMIN, '/api/nguoi-dung': users, '/api/du-an': PROJECTS });
    render(<AdminPage tab="nguoi-dung" />);
    const table = await screen.findByRole('table', { name: 'Người dùng trong công ty' });
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(row('da-xoa-aaaaaaaa-1f2e3d')).toHaveTextContent('Đã xử lý xóa dữ liệu');
    expect(row('da-xoa-aaaaaaaa-1f2e3d')).toHaveTextContent('Khóa vĩnh viễn');
    expect(within(row('da-xoa-aaaaaaaa-1f2e3d')).queryAllByRole('button')).toEqual([]);
    // Tài khoản khóa thường vẫn mở khóa được.
    expect(row('nghiviec.gl')).toHaveTextContent('Đã khóa');
    expect(within(row('nghiviec.gl')).getByRole('button', { name: 'Mở khóa' })).toBeInTheDocument();
    // Quản trị thấy đủ bảy thẻ (VC-1b thêm thẻ Bản vẽ, VC-4b thêm thẻ Xác thực hai lớp).
    const tabs = screen.getByRole('navigation', { name: 'Các phần của Quản trị' });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Người dùng', 'Tài khoản ngoài', 'Nhật ký truy cập', 'Dữ liệu cá nhân', 'AI', 'Bản vẽ', 'Xác thực hai lớp']);
    expect(within(tabs).getByRole('link', { name: 'AI' })).toHaveAttribute('href', '#/quan-tri/ai');
  });
});
