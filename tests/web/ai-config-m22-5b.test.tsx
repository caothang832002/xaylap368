// M22-5b (docs/55 mục 3.3, 3.4, 6.5; PL-16, PL-17, PL-18 — CHUA-DOI-CHIEU): Quản trị → Trợ lý AI phần còn lại — cấu hình `docPhieu`,
// `anhHienTruong` trong cùng thẻ, tỷ lệ đọc đúng theo nhà cung cấp đọc phiếu. Dữ liệu giả lập; mọi số tỷ lệ do máy chủ tính.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { AccuracyCard, DocPhieuConfigCard, fromDocDraft, PhotoConfigCard, toDocDraft } from '../../app/web/src/assistant/AiConfigCards';
import { AssistantAdminTab } from '../../app/web/src/assistant/AssistantAdmin';
import {
  anhHienTruongErrors, basisToPercentText, docPhieuErrors, parseUnitGroups, percentTextToBasis, readerLabel, splitList, toggleStampPart, topFieldsText,
  type AnhHienTruongConfig, type DocPhieuConfig,
} from '../../app/web/src/assistant/ai-config';
import { mockServer } from './helpers';

const words = (...w: string[]) => w;
const DOC: DocPhieuConfig = {
  nguongVang: 8000, nguongDo: 5000, kichThuocToiDaMB: 15, soTrangToiDa: 10, dichVuOcr: '', dichVuOcrNgoai: false, doDaiMaSoThue: [10, 13],
  mauBienSo: '\\b\\d{2}[A-Z]{1,2}[- ]?\\d{3,5}\\b',
  tieuDeCot: { tenHang: words('ten hang'), donVi: words('don vi', 'dvt'), soLuong: words('so luong'), donGia: words('don gia'), thanhTien: words('thanh tien') },
  tuKhoa: {
    loaiPhieuGiao: words('phieu giao hang'), loaiPhieuCan: words('phieu can'), loaiHoaDon: words('hoa don'), soChungTu: words('so phieu'), kyHieu: words('ky hieu'), ngay: words('ngay'),
    maSoThue: words('ma so thue'), nhaCungCap: words('nha cung cap'), nguoiGiao: words('nguoi giao'), bienSo: words('bien so'), tienHang: words('cong tien hang'), thue: words('tien thue'),
    tongTien: words('tong tien'), canCaBi: words('ca bi'), canHang: words('khoi luong hang'), canBi: words('bi'), ketThucBang: words('tong cong'),
  },
  donViTuongDuong: [['m3', 'khoi'], ['tan', 't']],
  dungSaiTienDong: 0, dungSaiDonGiaDong: 0, dungSaiCanKg: 0, nguongGhepTen: 7500, chenhGhepTen: 1000,
};
const PHOTO: AnhHienTruongConfig = { loaiCanChupTrongUngDung: ['SiteDiary', 'StockVoucher'], nguongLechGioGiay: 300, guiMuonSauGio: 24, mauDau: ['TEN_DU_AN', 'GIO_CHUP', 'TOA_DO', 'NGUOI_CHUP', 'MA_BAM'], inDauBanXem: true };

const REPORT = {
  tuNgay: null, denNgay: null,
  cachTinh: 'Chỉ tính lần đọc đã được người kiểm tạo phiếu nhập nháp hoặc hóa đơn.',
  theoNhaCungCapDoc: [
    { ma: 'ocr-tach-roi', goiRaNgoai: false, soLanDoc: 12, daKiem: 10, boQua: 1, khongPhaiSua: 6, soOKiem: 200, soOSai: 15, tyLeDung: 9250, truongHaySai: [{ truong: 'dong.soLuong', soLan: 4 }, { truong: 'ngay', soLan: 2 }] },
    { ma: 'gia-lap', goiRaNgoai: true, soLanDoc: 1, daKiem: 0, boQua: 0, khongPhaiSua: 0, soOKiem: 0, soOSai: 0, tyLeDung: null, truongHaySai: [] },
  ],
  theoNhaCungCapHang: [{ ma: 's1', ten: 'Công ty Vật liệu Giả lập 1', soLanDoc: 12, daKiem: 10, boQua: 1, khongPhaiSua: 6, soOKiem: 200, soOSai: 15, tyLeDung: 9250, truongHaySai: [] }],
};

const routes = (extra: Record<string, unknown> = {}) => ({
  '/api/cau-hinh/doc-phieu': { ...DOC, macDinh: DOC },
  'PUT /api/cau-hinh/doc-phieu': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
  '/api/cau-hinh/anh-hien-truong': { ...PHOTO, macDinh: PHOTO, ghiChuDauThoiGian: 'Dấu thời gian do phần mềm ghi.' },
  'PUT /api/cau-hinh/anh-hien-truong': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
  '/api/doc-phieu/quan-tri/ty-le-doc-dung': REPORT,
  ...extra,
});
const bodyOf = (calls: { method: string; url: string; body: unknown }[], url: string) => JSON.parse(String(calls.find((c) => c.method === 'PUT' && c.url === url)!.body));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M22-5b: hàm thuần', () => {
  it('phần trăm ↔ phần vạn số nguyên, không dùng số thực; sai dạng hoặc quá 100% thì null', () => {
    expect(percentTextToBasis('80')).toBe(8000);
    expect(percentTextToBasis('62,5')).toBe(6250);
    expect(percentTextToBasis('62.55%')).toBe(6255);
    expect(percentTextToBasis('101')).toBeNull();
    expect(percentTextToBasis('8a')).toBeNull();
    expect(percentTextToBasis('1,234')).toBeNull();
    expect(basisToPercentText(6250)).toBe('62,5');
    expect(basisToPercentText(8000)).toBe('80');
    expect(basisToPercentText(5)).toBe('0,05');
  });

  it('danh sách, nhóm đơn vị, mẫu dấu, nhãn nhà cung cấp đọc, trường hay sai', () => {
    expect(splitList('so luong, sl; ,sl\nkl')).toEqual(['so luong', 'sl', 'kl']);
    expect(parseUnitGroups('m3, khối\n\ntấn; t\nkg')).toEqual([['m3', 'khối'], ['tấn', 't'], ['kg']]);
    expect(toggleStampPart(['GIO_CHUP'], 'TEN_DU_AN', true)).toEqual(['GIO_CHUP', 'TEN_DU_AN']);
    expect(toggleStampPart(['GIO_CHUP', 'TEN_DU_AN'], 'GIO_CHUP', false)).toEqual(['TEN_DU_AN']);
    expect(readerLabel({ ma: 'ocr-tach-roi', goiRaNgoai: false })).toBe('Tiến trình OCR tách rời (trong mạng 368)');
    expect(readerLabel({ ma: 'dich-vu-x', goiRaNgoai: true })).toBe('dich-vu-x (dịch vụ ngoài)');
    expect(topFieldsText([{ truong: 'dong.soLuong', soLan: 4 }, { truong: 'ngay', soLan: 2 }])).toBe('Dòng: số lượng (4), Ngày (2)');
    expect(topFieldsText([])).toBe('—');
  });

  it('kiểm cấu hình: ngưỡng đỏ > vàng, mẫu biển số sai, nhóm đơn vị một cách viết, danh sách trống, mẫu dấu trống đều báo lỗi', () => {
    expect(docPhieuErrors(DOC)).toEqual([]);
    expect(docPhieuErrors({ ...DOC, nguongDo: 9000 })).toContain('Ngưỡng tô đỏ không được lớn hơn ngưỡng tô vàng.');
    expect(docPhieuErrors({ ...DOC, mauBienSo: '(' })).toContain('Mẫu biển số không phải biểu thức chính quy hợp lệ.');
    expect(docPhieuErrors({ ...DOC, donViTuongDuong: [['kg']] }).join(' ')).toMatch(/ít nhất hai cách viết/);
    expect(docPhieuErrors({ ...DOC, tieuDeCot: { ...DOC.tieuDeCot, donGia: [] } }).join(' ')).toMatch(/Cột đơn giá: cần ít nhất một tiêu đề/);
    expect(docPhieuErrors({ ...DOC, doDaiMaSoThue: [7] }).join(' ')).toMatch(/mã số thuế/);
    expect(anhHienTruongErrors(PHOTO)).toEqual([]);
    expect(anhHienTruongErrors({ ...PHOTO, mauDau: [] })).toEqual(['Mẫu dấu cần ít nhất một phần.']);
    expect(anhHienTruongErrors({ ...PHOTO, guiMuonSauGio: 0 }).join(' ')).toMatch(/gửi muộn/);
  });

  it('bản nháp ↔ cấu hình: đi một vòng giữ nguyên; ô số sai dạng báo lỗi tiếng Việt, không gửi', () => {
    expect(fromDocDraft(toDocDraft(DOC))).toEqual({ value: DOC, errors: [] });
    const bad = fromDocDraft({ ...toDocDraft(DOC), nguongVang: 'tám mươi', kichThuocToiDaMB: '-1' });
    expect(bad.value).toBeNull();
    expect(bad.errors.join(' ')).toMatch(/Ngưỡng tô vàng: nhập phần trăm/);
    expect(bad.errors.join(' ')).toMatch(/Kích thước tệp tối đa: nhập số nguyên/);
  });
});

describe('M22-5b: thẻ cấu hình đọc phiếu', () => {
  it('chưa có dịch vụ OCR thì báo nút "Đọc phiếu" đang ẩn; nhập địa chỉ, ngưỡng 85% và thêm tiêu đề cột rồi lưu gửi đúng cấu hình (phần vạn, mảng)', async () => {
    const { calls } = mockServer(routes());
    render(<DocPhieuConfigCard />);
    expect(await screen.findByText(/nút "Đọc phiếu" đang ẩn/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Địa chỉ dịch vụ OCR'), { target: { value: 'http://ocr.noi-bo.gia-lap:8866' } });
    expect(screen.queryByText(/nút "Đọc phiếu" đang ẩn/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dưới mức này tô vàng (%)'), { target: { value: '85' } });
    fireEvent.change(screen.getByLabelText('Cột số lượng'), { target: { value: 'so luong, kl giao' } });
    fireEvent.change(screen.getByLabelText('Đơn vị tương đương'), { target: { value: 'm3, khoi\ntan, t\nbao, bao 50kg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình đọc phiếu' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/cau-hinh/doc-phieu')).toBe(true));
    const body = bodyOf(calls, '/api/cau-hinh/doc-phieu');
    expect(body).toMatchObject({ dichVuOcr: 'http://ocr.noi-bo.gia-lap:8866', nguongVang: 8500, nguongDo: 5000, tieuDeCot: { soLuong: ['so luong', 'kl giao'] }, donViTuongDuong: [['m3', 'khoi'], ['tan', 't'], ['bao', 'bao 50kg']] });
    expect(body).not.toHaveProperty('macDinh');
    expect(await screen.findByText('Đã lưu cấu hình đọc phiếu.')).toBeInTheDocument();
  });

  it('TC-PL-016: đánh dấu dịch vụ OCR ngoài hiện lời nhắc dự án phải bật cho phép; ngưỡng đỏ lớn hơn vàng thì khóa nút lưu', async () => {
    const { calls } = mockServer(routes());
    render(<DocPhieuConfigCard />);
    fireEvent.click(await screen.findByText('Dịch vụ OCR này nằm ngoài hệ thống của 368 (gửi ảnh phiếu ra ngoài)'));
    expect(screen.getByText(/dự án đã bật cho phép gửi dữ liệu ra ngoài/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Dưới mức này tô đỏ (%)'), { target: { value: '90' } });
    expect(screen.getByText('Ngưỡng tô đỏ không được lớn hơn ngưỡng tô vàng.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu cấu hình đọc phiếu' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại mặc định đọc phiếu' }));
    expect(screen.getByRole('button', { name: 'Lưu cấu hình đọc phiếu' })).toBeEnabled();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('máy chủ từ chối (không có AI_QUAN_TRI) thì hiện nguyên văn lời báo', async () => {
    mockServer(routes({ 'PUT /api/cau-hinh/doc-phieu': () => ({ status: 403, body: { message: 'Bạn không có quyền AI_QUAN_TRI.' } }) }));
    render(<DocPhieuConfigCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu cấu hình đọc phiếu' }));
    expect(await screen.findByText(/Bạn không có quyền AI_QUAN_TRI/)).toBeInTheDocument();
  });
});

describe('M22-5b: thẻ cấu hình ảnh hiện trường', () => {
  it('chọn thêm chứng từ cần chụp trong ứng dụng, đổi ngưỡng, sắp lại và bỏ phần của mẫu dấu rồi lưu gửi đúng', async () => {
    const { calls } = mockServer(routes());
    render(<PhotoConfigCard />);
    expect(await screen.findByText(/chỉ để người xem cân nhắc, không chặn/)).toBeInTheDocument();
    expect(screen.getByText(/Dấu thời gian do phần mềm ghi/)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Biên bản nghiệm thu'));
    fireEvent.click(screen.getByText('Phiếu kho'));
    fireEvent.change(screen.getByLabelText('Giờ điện thoại lệch quá (giây) thì cảnh báo'), { target: { value: '600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đưa Giờ chụp lên' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ Mã băm (rút gọn) khỏi dấu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình ảnh hiện trường' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/cau-hinh/anh-hien-truong')).toBe(true));
    expect(bodyOf(calls, '/api/cau-hinh/anh-hien-truong')).toEqual({
      loaiCanChupTrongUngDung: ['SiteDiary', 'AcceptanceRecord'], nguongLechGioGiay: 600, guiMuonSauGio: 24, mauDau: ['GIO_CHUP', 'TEN_DU_AN', 'TOA_DO', 'NGUOI_CHUP'], inDauBanXem: true,
    });
  });

  it('loại chứng từ đã lưu mà giao diện chưa biết tên vẫn hiện để không mất; bỏ hết phần mẫu dấu hoặc nhập giờ sai thì khóa nút lưu, thêm lại được', async () => {
    mockServer(routes({ '/api/cau-hinh/anh-hien-truong': { ...PHOTO, loaiCanChupTrongUngDung: ['SiteDiary', 'EquipmentHandover'], mauDau: ['GIO_CHUP'], macDinh: PHOTO } }));
    render(<PhotoConfigCard />);
    expect(await screen.findByText('EquipmentHandover')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ Giờ chụp khỏi dấu' }));
    expect(screen.getByText('Mẫu dấu cần ít nhất một phần.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu cấu hình ảnh hiện trường' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tọa độ' }));
    expect(screen.getByRole('button', { name: 'Lưu cấu hình ảnh hiện trường' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Chụp khi mất mạng, gửi sau quá (giờ) thì cảnh báo gửi muộn'), { target: { value: 'hai' } });
    expect(screen.getByRole('button', { name: 'Lưu cấu hình ảnh hiện trường' })).toBeDisabled();
  });
});

describe('M22-5b: tỷ lệ đọc phiếu đúng', () => {
  it('hiện bảng theo nhà cung cấp đọc và nhà cung cấp hàng; chưa kiểm lần nào ghi rõ; lọc ngày gửi đúng tham số', async () => {
    const { calls } = mockServer(routes());
    render(<AccuracyCard />);
    const reader = await screen.findByRole('table', { name: 'Theo nhà cung cấp đọc' });
    expect(within(reader).getByText('Tiến trình OCR tách rời (trong mạng 368)')).toBeInTheDocument();
    expect(within(reader).getByText('92,5%')).toBeInTheDocument();
    expect(within(reader).getByText('15 / 200')).toBeInTheDocument();
    expect(within(reader).getByText('Dòng: số lượng (4), Ngày (2)')).toBeInTheDocument();
    expect(within(reader).getByText('Bộ đọc giả lập (dịch vụ ngoài)')).toBeInTheDocument();
    expect(within(reader).getByText('Chưa có lần nào được kiểm')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'Theo nhà cung cấp hàng' })).getByText('Công ty Vật liệu Giả lập 1')).toBeInTheDocument();
    expect(screen.getByText(/Chỉ tính lần đọc đã được người kiểm/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Từ ngày đọc'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/doc-phieu/quan-tri/ty-le-doc-dung?tuNgay=2026-11-01')).toBe(true));
  });

  it('thẻ Quản trị → Trợ lý AI có đủ ba phần mới cùng các phần cũ', async () => {
    mockServer(routes({
      '/api/cau-hinh/tro-ly-ai': { batDieuHanh: true, batTroLy: true, choPhepNhaCungCapNgoai: false, gioBanTinSang: '06:30', soViecToiDa: 30, uuTien: [], macDinh: {} },
      '/api/tro-ly/quan-tri/cau-hoi-mau': { dangDungMacDinh: true, cauHoi: [], macDinh: [] },
      '/api/tro-ly/cong-cu': { congCu: [] },
      '/api/tro-ly/quan-tri/tu-dien': { muc: [], ghiChu: '' },
      '/api/tro-ly/quan-tri/vet': { tong: 0, trang: 1, luot: [] },
    }));
    render(<AssistantAdminTab />);
    expect(await screen.findByRole('button', { name: 'Lưu cấu hình đọc phiếu' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Lưu cấu hình ảnh hiện trường' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Theo nhà cung cấp đọc' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu cấu hình' })).toBeInTheDocument();
  });
});
