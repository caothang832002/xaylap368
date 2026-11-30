// M17-4c (docs/51 mục M17.6, M17.4; BID-04; PL-42 đề xuất — CHUA-DOI-CHIEU): màn hình mục menu "Hồ sơ năng lực" — công trình đã làm (tệp
// minh chứng, cho phép dùng, gợi ý đưa vào kho), chứng chỉ doanh nghiệp (hạn tô màu), nhân sự, thiết bị (đọc), tài chính năm, lọc theo tiêu chí,
// "Xuất danh sách", "Tải tệp minh chứng"; dòng nhắc chứng chỉ doanh nghiệp mở đúng thẻ. Lọc, còn hạn tại ngày đóng thầu, che tài chính năm
// do máy chủ quyết định (tests/server/capability.test.ts — kiểm thử M17 số 1). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  capabilityPath,
  certificatePayload,
  EMPTY_CERTIFICATE_FORM,
  EMPTY_FILTER_FORM,
  EMPTY_FINANCIAL_FORM,
  EMPTY_REFERENCE_FORM,
  expiryInfo,
  filterQuery,
  financialPayload,
  missingGroups,
  referencePayload,
  type CompanyCertificate,
  type FilterResult,
  type ReferenceProject,
} from '../../app/web/src/bidding/capability-model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { CapabilityPage } from '../../app/web/src/pages/CapabilityPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const PLANNER = { id: 'u-kh', vaiTro: [role('PHONG_KE_HOACH', ['NANG_LUC_XEM', 'NANG_LUC_SUA', 'DAU_THAU_XEM'])], quyenCapRieng: [] };
const CONTRACTS = { id: 'u-hd', vaiTro: [role('PHONG_HOP_DONG', ['NANG_LUC_XEM'], 'p1')], quyenCapRieng: [] };
const ENGINEER = { id: 'u-kt', vaiTro: [role('KY_THUAT_HIEN_TRUONG', ['DU_AN_XEM'], 'p1')], quyenCapRieng: [] };
// 30/11/2026 10:00 giờ Việt Nam.
const NOW = new Date('2026-11-30T03:00:00.000Z');

const CONFIG = {
  loaiCongTrinh: [
    { ma: 'CAU', ten: 'Cầu' },
    { ma: 'DUONG', ten: 'Đường' },
  ],
  loaiChungChi: [{ ma: 'HDXD', ten: 'Chứng chỉ năng lực hoạt động xây dựng' }],
  nhomTepBatBuoc: ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH'],
  nhomTep: [
    { ma: 'HOP_DONG', ten: 'Hợp đồng' },
    { ma: 'BIEN_BAN_NGHIEM_THU_HOAN_THANH', ten: 'Biên bản nghiệm thu hoàn thành' },
    { ma: 'XAC_NHAN_GIA_TRI', ten: 'Xác nhận giá trị' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
};

const file = (id: string, nhom: string) => ({ id, nhom, tenTep: `${id}.pdf`, kichThuoc: 1000 });
const ref = (change: Partial<ReferenceProject>): ReferenceProject => ({
  id: 'r1', ma: 'CT-01', ten: 'Cầu giả lập số 1', chuDauTu: 'Ban quản lý giả lập', loaiCongTrinh: 'CAU', capCongTrinh: 'II', diaDiem: 'Tỉnh giả lập', vaiTro: 'THAU_CHINH',
  giaTriHopDong: '120000000000', giaTriPhan368: '95000000000', namKhoiCong: 2021, namHoanThanh: 2023, tinhTrang: 'HOAN_THANH', duAnId: null, hopDongId: null, nguonSoLieu: 'NHAP_TAY',
  duocDung: true, choPhepLuc: '2026-11-01T00:00:00.000Z', ghiChuHanChe: null, ghiChu: null, tep: [file('f1', 'HOP_DONG'), file('f2', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH')], ...change,
});
const cert = (change: Partial<CompanyCertificate>): CompanyCertificate => ({
  id: 'c1', loai: 'HDXD', linhVuc: 'Thi công cầu', hang: 'I', so: 'GIA-LAP-001', coQuanCap: 'Cơ quan giả lập', ngayCap: '2021-01-01', ngayHetHan: '2026-12-15', ghiChu: null, dangDung: true, tep: [], ...change,
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  window.location.hash = '';
});

describe('M17-4c: hàm thuần hồ sơ năng lực', () => {
  it('PL-42: hạn chứng chỉ tô màu — hết hạn đỏ, ≤ 30 ngày vàng, hết hạn đúng hôm nay vẫn còn hạn nhưng tô đỏ, không thời hạn không tô', () => {
    expect(expiryInfo('2026-11-29', '2026-11-30')).toEqual({ tone: 'loi', text: 'Đã hết hạn 1 ngày' });
    expect(expiryInfo('2026-11-30', '2026-11-30')).toEqual({ tone: 'loi', text: 'Hết hạn hôm nay' });
    expect(expiryInfo('2026-12-30', '2026-11-30')).toEqual({ tone: 'cho', text: 'Còn 30 ngày' });
    expect(expiryInfo('2026-12-31', '2026-11-30').tone).toBeUndefined();
    expect(expiryInfo(null, '2026-11-30')).toEqual({ tone: undefined, text: 'Không thời hạn' });
  });

  it('BID-04: nhóm tệp bắt buộc còn thiếu; tham số lọc chỉ gửi ô đã điền', () => {
    expect(missingGroups(ref({ tep: [file('f1', 'HOP_DONG')] }), CONFIG.nhomTepBatBuoc)).toEqual(['BIEN_BAN_NGHIEM_THU_HOAN_THANH']);
    expect(missingGroups(ref({}), CONFIG.nhomTepBatBuoc)).toEqual([]);
    expect(filterQuery(EMPTY_FILTER_FORM)).toBe('');
    expect(filterQuery({ ...EMPTY_FILTER_FORM, loaiCongTrinh: ['CAU', 'DUONG'], soNam: '5', giaTriToiThieu: '90.000.000.000', ngayDongThau: '2026-12-10' })).toBe(
      '?loaiCongTrinh=CAU%2CDUONG&soNam=5&giaTriToiThieu=90000000000&theoGiaTri=PHAN_368&ngayDongThau=2026-12-10',
    );
    expect(() => filterQuery({ ...EMPTY_FILTER_FORM, soNam: '0' })).toThrow('Số năm gần nhất');
    expect(() => filterQuery({ ...EMPTY_FILTER_FORM, giaTriToiThieu: '9,5' })).toThrow('số nguyên đồng');
  });

  it('biểu mẫu → nội dung gửi: công trình nhập tay, công trình gắn hợp đồng không gửi năm trường lấy từ M1, M3; chứng chỉ; tài chính năm', () => {
    const form = { ...EMPTY_REFERENCE_FORM, ma: ' CT-02 ', ten: 'Đường giả lập', loaiCongTrinh: 'DUONG', giaTriHopDong: '100.000.000.000', giaTriPhan368: '60.000.000.000', namKhoiCong: '2020', namHoanThanh: '2022' };
    expect(referencePayload(form, 'tao')).toEqual({
      ma: 'CT-02', ten: 'Đường giả lập', tenChuDauTu: null, loaiCongTrinh: 'DUONG', capCongTrinh: null, diaDiem: null, vaiTro: 'THAU_CHINH', ghiChu: null,
      giaTriHopDong: '100000000000', giaTriPhan368: '60000000000', namKhoiCong: 2020, namHoanThanh: 2022, tinhTrang: 'HOAN_THANH',
    });
    const linked = referencePayload(form, 'sua', true);
    expect(linked).not.toHaveProperty('ma');
    for (const k of ['giaTriHopDong', 'giaTriPhan368', 'namKhoiCong', 'namHoanThanh', 'tinhTrang']) expect(linked).not.toHaveProperty(k);
    expect(() => referencePayload({ ...form, giaTriPhan368: '200.000.000.000' }, 'tao')).toThrow('không được lớn hơn giá trị hợp đồng');
    expect(() => referencePayload({ ...form, namHoanThanh: '' }, 'tao')).toThrow('phải ghi năm hoàn thành');
    expect(() => referencePayload({ ...form, namHoanThanh: '2019' }, 'tao')).toThrow('không được trước năm khởi công');
    expect(certificatePayload({ ...EMPTY_CERTIFICATE_FORM, loai: 'HDXD', so: 'GL-1', ngayHetHan: '2027-01-01' })).toMatchObject({ loai: 'HDXD', so: 'GL-1', ngayCap: null, ngayHetHan: '2027-01-01' });
    expect(() => certificatePayload({ ...EMPTY_CERTIFICATE_FORM, loai: 'HDXD', so: 'GL-1', ngayCap: '2027-01-02', ngayHetHan: '2027-01-01' })).toThrow('Ngày hết hạn');
    const fin = financialPayload({ ...EMPTY_FINANCIAL_FORM, nam: '2025', daKiemToan: true, doanhThu: '500.000.000.000', loiNhuanSauThue: '-1.000.000' });
    expect(fin.nam).toBe(2025);
    expect(fin.body).toMatchObject({ daKiemToan: true, doanhThu: '500000000000', loiNhuanSauThue: '-1000000', tongTaiSan: null });
    expect(() => financialPayload({ ...EMPTY_FINANCIAL_FORM, nam: '2025', doanhThu: '-5' })).toThrow('Doanh thu');
  });

  it('#/ho-so-nang-luc/<thẻ>[/<mã>]; dòng nhắc chứng chỉ doanh nghiệp mở đúng thẻ; mục menu chỉ hiện với người có quyền kho năng lực', () => {
    expect(parseRoute('#/ho-so-nang-luc')).toEqual({ page: 'ho-so-nang-luc', tab: 'cong-trinh', id: null });
    expect(parseRoute('#/ho-so-nang-luc/chung-chi/c1')).toEqual({ page: 'ho-so-nang-luc', tab: 'chung-chi', id: 'c1' });
    expect(parseRoute('#/ho-so-nang-luc/loc')).toEqual({ page: 'ho-so-nang-luc', tab: 'loc', id: null });
    expect(parseRoute('#/ho-so-nang-luc/khong-co/x')).toEqual({ page: 'ho-so-nang-luc', tab: 'cong-trinh', id: null });
    expect(capabilityPath('cong-trinh', 'r1')).toBe('ho-so-nang-luc/cong-trinh/r1');
    expect(sourcePath('DAU_THAU', 'c1', null, 'DAU_THAU:c1:MOC-30')).toBe('ho-so-nang-luc/chung-chi/c1');
    expect(sourcePath('DAU_THAU', 'b1', null, 'DAU_THAU:han-nop:b1:MOC-7')).toBe('dau-thau/co-hoi/b1');
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'ho-so-nang-luc')!;
    expect(MENU.find((g) => g.items.includes(item))!.title).toBe('Kinh doanh');
    expect(item.needsProject).toBeFalsy();
    const ids = (me: object) => visibleMenu(me as never).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(PLANNER)).toContain('ho-so-nang-luc');
    expect(ids(CONTRACTS)).toContain('ho-so-nang-luc');
    expect(ids(ENGINEER)).not.toContain('ho-so-nang-luc');
  });
});

describe('M17-4c: màn hình Hồ sơ năng lực', () => {
  it('công trình đã làm: bảng, gợi ý đưa vào kho, mở đúng công trình, cho phép dùng gửi đúng nội dung, nhắc thiếu tệp bắt buộc', async () => {
    const list = [ref({}), ref({ id: 'r2', ma: 'CT-02', ten: 'Đường giả lập số 2', loaiCongTrinh: 'DUONG', duocDung: false, tep: [file('f3', 'HOP_DONG')] })];
    const suggestion = {
      hopDongId: 'hd1', soHopDong: 'HĐ-GL-09', tenHopDong: null, maDuAn: 'DA-09', ngayNghiemThuHoanThanh: '2026-10-01',
      dienSan: { ten: 'Dự án giả lập số 9', loaiCongTrinh: null, loaiCongTrinhDuAn: 'Hầm', vaiTro: 'THAU_CHINH', giaTriHopDong: '50000000000', giaTriPhan368: '50000000000', namKhoiCong: 2024, namHoanThanh: 2026 },
    };
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/cau-hinh-nang-luc': CONFIG,
      '/api/nang-luc/cong-trinh': list,
      '/api/nang-luc/goi-y': [suggestion],
      'POST /api/nang-luc/cong-trinh/r2/cho-phep-dung': { ...list[1], duocDung: true },
      'POST /api/nang-luc/goi-y/hd1/dua-vao-kho': ref({ id: 'r9', ma: 'CT-09' }),
    });
    render(<CapabilityPage tab="cong-trinh" id="r2" now={NOW} />);
    const table = await screen.findByRole('table', { name: 'Công trình đã làm' });
    expect(within(table).getByRole('link', { name: /Cầu giả lập số 1/ })).toHaveAttribute('href', '#/ho-so-nang-luc/cong-trinh/r1');
    expect(within(table).getByText('Được dùng')).toBeInTheDocument();
    expect(within(table).getByText('Chưa cho phép')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tài chính năm' })).toBeInTheDocument();
    const dialog = await screen.findByRole('dialog', { name: 'Công trình CT-02' });
    expect(within(dialog).getByText(/Còn thiếu tệp bắt buộc: Biên bản nghiệm thu hoàn thành/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Ghi chú hạn chế'), { target: { value: 'Chỉ dùng cho gói đường' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cho phép dùng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/nang-luc/cong-trinh/r2/cho-phep-dung')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/nang-luc/cong-trinh/r2/cho-phep-dung')!;
    expect(JSON.parse(String(sent.body))).toEqual({ duocDung: true, ghiChu: 'Chỉ dùng cho gói đường' });
    // Gợi ý: loại công trình của dự án không khớp danh mục → phải chọn rồi mới xác nhận.
    fireEvent.click(screen.getByRole('button', { name: 'Đưa vào kho' }));
    const confirm = await screen.findByRole('dialog', { name: 'Đưa hợp đồng HĐ-GL-09 vào kho' });
    fireEvent.change(within(confirm).getByLabelText(/Mã công trình/), { target: { value: 'CT-09' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xác nhận đưa vào kho' }));
    expect(await within(confirm).findByRole('alert')).toHaveTextContent('Phải chọn loại công trình.');
    fireEvent.change(within(confirm).getByLabelText(/Loại công trình/), { target: { value: 'CAU' } });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xác nhận đưa vào kho' }));
    await waitFor(() => expect(window.location.hash).toBe('#/ho-so-nang-luc/cong-trinh/r9'));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/nang-luc/goi-y/hd1/dua-vao-kho')!.body))).toEqual({ ma: 'CT-09', loaiCongTrinh: 'CAU' });
  });

  it('chứng chỉ doanh nghiệp: hạn tô màu, dòng nhắc mở đúng chứng chỉ; người chỉ xem (vai trò theo dự án) không có nút sửa, không thấy thẻ tài chính năm', async () => {
    mockServer({
      '/api/toi': CONTRACTS,
      '/api/cau-hinh-nang-luc': CONFIG,
      '/api/nang-luc/chung-chi': [cert({}), cert({ id: 'c2', so: 'GIA-LAP-002', ngayHetHan: '2026-11-01' }), cert({ id: 'c3', so: 'GIA-LAP-003', ngayHetHan: null })],
    });
    render(<CapabilityPage tab="chung-chi" id="c2" now={NOW} />);
    const table = await screen.findByRole('table', { name: 'Chứng chỉ năng lực doanh nghiệp' });
    expect(within(table).getByText('Còn 15 ngày')).toHaveClass('ui-nhan-cho');
    expect(within(table).getByText('Đã hết hạn 29 ngày')).toHaveClass('ui-nhan-loi');
    expect(within(table).getByRole('link', { name: 'GIA-LAP-002' }).closest('tr')).toHaveClass('ui-dong-loi');
    expect(within(table).getByRole('link', { name: 'GIA-LAP-003' }).closest('tr')).not.toHaveClass('ui-dong-loi');
    const dialog = await screen.findByRole('dialog', { name: 'Chứng chỉ GIA-LAP-002' });
    expect(within(dialog).queryByRole('button', { name: 'Sửa' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Tải lên' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thêm chứng chỉ' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Tài chính năm' })).toBeNull();
  });

  it('lọc theo tiêu chí: gửi tiêu chí, hiện công trình đạt, công trình chưa dùng được, chứng chỉ cần thay; có "Xuất danh sách" và "Tải tệp minh chứng"', async () => {
    const result: FilterResult = {
      moTaTieuChi: 'Tiêu chí: loại CAU; hoàn thành từ năm 2021; giá trị phần 368 từ 90000000000 đồng; hạn tính tại ngày 10/12/2026.',
      tieuChi: { ngayDongThau: '2026-12-10', namHoanThanhTu: 2021 },
      congTrinh: [ref({})],
      congTrinhKhongDat: [{ id: 'r3', ma: 'CT-03', ten: 'Cầu giả lập số 3', lyDo: ['Chưa được phép dùng cho hồ sơ dự thầu'] }],
      chungChi: { conHan: [cert({ id: 'c3', so: 'GIA-LAP-003', ngayHetHan: null })], canThay: [cert({ id: 'c1' })] },
      nhanSu: { conHan: [{ ten: 'Nguyễn Văn Giả', vaiTro: ['Chỉ huy trưởng'], soDuAn: 2, linhVuc: 'Cầu', hang: 'I', hetHan: '2028-01-01', coChungChi: true, conHan: true }], canThay: [] },
      thietBi: { conHan: [], canThay: [{ id: 'm1', ma: 'MAY-01', ten: 'Cần cẩu giả lập', loaiMay: 'CAU_TRUC', hangSanXuat: null, namSanXuat: null, canKiemDinh: true, chuaKiemDinh: true, hetHanKiemDinh: null }] },
      taiChinh: [],
    };
    const { calls } = mockServer({ '/api/toi': PLANNER, '/api/cau-hinh-nang-luc': CONFIG, '/api/nang-luc/loc': result });
    render(<CapabilityPage tab="loc" id={null} now={NOW} />);
    fireEvent.click((await screen.findByText('Cầu')).closest('label')!.querySelector('input')!);
    fireEvent.change(screen.getByLabelText('Hoàn thành trong số năm gần nhất'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Giá trị tối thiểu (đồng)'), { target: { value: '90.000.000.000' } });
    fireEvent.change(screen.getByLabelText(/Ngày đóng thầu/), { target: { value: '2026-12-10' } });
    expect(screen.queryByRole('button', { name: /Xuất danh sách/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lọc' }));
    const table = await screen.findByRole('table', { name: 'Công trình đạt tiêu chí' });
    expect(calls.find((c) => c.url.startsWith('/api/nang-luc/loc'))!.url).toBe('/api/nang-luc/loc?loaiCongTrinh=CAU&soNam=5&giaTriToiThieu=90000000000&theoGiaTri=PHAN_368&ngayDongThau=2026-12-10');
    expect(within(table).getByRole('link', { name: 'CT-01' })).toBeInTheDocument();
    expect(screen.getByText(/Chưa được phép dùng cho hồ sơ dự thầu/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /GIA-LAP-001/ })).toHaveAttribute('href', '#/ho-so-nang-luc/chung-chi/c1');
    expect(screen.getByText('MAY-01 Cần cẩu giả lập')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xuất danh sách/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tải tệp minh chứng/ })).toBeInTheDocument();
  });

  it('tài chính năm và thiết bị: bảng số gốc, nhập năm gửi PUT đúng năm; máy chưa kiểm định tô đỏ', async () => {
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/cau-hinh-nang-luc': CONFIG,
      '/api/nang-luc/tai-chinh': [{ id: 'fy1', nam: 2025, daKiemToan: true, doanhThu: '500000000000', loiNhuanSauThue: '20000000000', tongTaiSan: null, noPhaiTra: null, vonChuSoHuu: null, taiSanNganHan: null, noNganHan: null, ghiChu: null, tep: [] }],
      'PUT /api/nang-luc/tai-chinh/2024': { id: 'fy2', nam: 2024 },
      '/api/nang-luc/thiet-bi': [{ id: 'm1', ma: 'MAY-01', ten: 'Cần cẩu giả lập', loaiMay: 'CAU_TRUC', hangSanXuat: null, namSanXuat: null, canKiemDinh: true, chuaKiemDinh: true, hetHanKiemDinh: null }],
    });
    const { unmount } = render(<CapabilityPage tab="tai-chinh" id={null} now={NOW} />);
    const table = await screen.findByRole('table', { name: 'Báo cáo tài chính năm' });
    expect(within(table).getByText('500.000.000.000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập năm' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nhập báo cáo tài chính năm' });
    fireEvent.change(within(dialog).getByLabelText(/^Năm/), { target: { value: '2024' } });
    fireEvent.change(within(dialog).getByLabelText('Doanh thu (đồng)'), { target: { value: '450.000.000.000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/nang-luc/tai-chinh/2024')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body))).toMatchObject({ doanhThu: '450000000000', loiNhuanSauThue: null });
    unmount();
    render(<CapabilityPage tab="thiet-bi" id={null} now={NOW} />);
    const machines = await screen.findByRole('table', { name: 'Máy thi công của 368' });
    expect(within(machines).getByText('Chưa kiểm định').closest('tr')).toHaveClass('ui-dong-loi');
  });
});
