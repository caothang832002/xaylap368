// M24-8 (docs/57 mục 3.1, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): màn hình Quản trị → Camera — máy phân tích (bí mật hiện
// một lần), camera và thời kỳ, vẽ vùng bằng SVG trên ảnh mẫu, lịch chụp, ngưỡng và thời hạn lưu, pháp lý dự án (cảnh báo vàng, không chặn),
// độ chính xác. Dữ liệu giả lập; mọi số do máy chủ trả.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ADMIN_MENU_PERMISSIONS, visibleAdminTabs } from '../../app/web/src/admin/model';
import { CameraAdminTab } from '../../app/web/src/camera/CameraAdmin';
import {
  addPoint, bpToPercentText, gateArrow, getPath, heartbeatText, normalizePoint, parseClockList, parseField, parseWindows, percentTextToBp, setPath, svgPoints, zoneErrors,
} from '../../app/web/src/camera/admin-model';
import { mockServer } from './helpers';

const ANALYZER = { id: 'a1', ma: 'MAY-GIA-LAP-01', ten: 'Máy phân tích giả lập', noiDat: 'Trụ sở', trangThai: 'HOAT_DONG', khoaBatDau: 'cam_abcd', doiKhoaLuc: '2026-12-01T00:00:00Z', nhipGanNhat: null, phienBanGoi: '0.1.0', ghiChu: null };
const CAMERA = {
  id: 'c1', ma: 'CAM-GIA-LAP-01', ten: 'Camera cổng giả lập', mayPhanTichId: 'a1', soKenh: 2, viTri: 'Cổng chính', mucDich: ['CONG_RA_VAO'], anhMauId: null, phuToanBoKhuLamViec: false,
  trangThai: 'HOAT_DONG', coTinHieuGanNhat: null, duAnHienTaiId: 'p1', thoiKy: [{ id: 't1', cameraId: 'c1', duAnId: 'p1', tuNgay: '2026-11-01', denNgay: null }],
};
const ZONE = { id: 'z1', vungKhoa: 'k1', phienBan: 1, cameraId: 'c1', ten: 'Vùng cấm hố đào', loai: 'VUNG_CAM', hinhHoc: { diem: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.2, y: 0.4 }] }, mayId: null, loaiMay: null, loaiXe: [], khungGio: [], trangThai: 'HIEN_HANH' };
const CONFIG = {
  doTinCayToiThieuBp: { KHONG_MU: 6000, KHONG_AO_PHAN_QUANG: 6000, VAO_VUNG_CAM: 6000, NGUOI_NGOAI_GIO: 6000 }, cuaSoGopPhut: 10, gioLamViec: { tu: '06:00', den: '18:00' },
  khungGioDemNguoi: ['08:30', '10:00'], nguongLechXe: { luot: 2, tyLeBp: 2000 }, nguongLechNguoi: { nguoi: 5, tyLeBp: 2500 }, nguongLechGioMay: { phut: 60, tyLeBp: 2500 },
  matNhipPhut: 10, khePhutGhepDoan: 5, lechLichChupPhut: 15, matTinHieuGio: 2, nhanTreGio: 72, gioiHanYeuCauMoiGiay: 20,
  thoiHanLuu: { suKienThoNgay: 90, anhCanhBaoChuaXacNhanNgay: 30, anhTienDoThang: 12 }, guiNgayNguoiNgoaiGio: true, anhMinhChungCanhDaiToiDa: 1280,
  loaiXeDuaVaoDoiChieu: ['XE_TAI_BEN'], lyDoGiaiThichDoiChieu: ['Camera bị che', 'Khác'], cuaSoDemNguoiPhut: 15, matTinHieuBoQuaBp: 2500, doiChieuTinhLaiNgay: 7, gioChayDoiChieu: '21:00',
};
const LEGAL = [{
  duAn: { id: 'p1', ma: 'GL-CAU-01', ten: 'Cầu giả lập' }, soCameraDangDung: 2, hoSoId: null, ngayDanhGiaTacDong: null, soTepDanhGia: 0, ngayThongBao: null, quyChe: null, soTepQuyChe: 0,
  daCoBienBao: false, xacNhanBienBaoLuc: null, ghiChu: null,
  canhBao: [{ ma: 'PL-44', muc: 'CANH_BAO', noiDung: 'Chưa có hồ sơ đánh giá tác động xử lý dữ liệu cá nhân.' }, { ma: 'PL-70', muc: 'CANH_BAO', noiDung: 'Chưa xác nhận đã đặt biển báo khu vực có camera.' }],
}];

const routes = (extra: Record<string, unknown> = {}) => ({
  '/api/du-an': [{ id: 'p1', code: 'GL-CAU-01', name: 'Cầu giả lập' }, { id: 'p2', code: 'GL-DUONG-02', name: 'Đường giả lập' }],
  '/api/camera/may-phan-tich': [ANALYZER, { ...ANALYZER, id: 'a2', ma: 'MAY-CU', trangThai: 'THU_HOI' }],
  'POST /api/camera/may-phan-tich': () => ({ status: 201, body: { ...ANALYZER, id: 'a3', ma: 'MAY-MOI', biMat: 'bi-mat-gia-lap-chi-mot-lan', luuY: 'Bí mật chỉ hiện một lần.' } }),
  'POST /api/camera/may-phan-tich/a1/doi-khoa': () => ({ status: 201, body: { ...ANALYZER, biMat: 'bi-mat-moi-gia-lap', luuY: 'Khóa cũ không còn dùng được.' } }),
  'POST /api/camera/may-phan-tich/a1/trang-thai': (init: RequestInit | undefined) => ({ status: 201, body: { ...ANALYZER, trangThai: JSON.parse(String(init?.body)).trangThai } }),
  '/api/camera/camera': [CAMERA],
  'POST /api/camera/camera': () => ({ status: 201, body: CAMERA }),
  'POST /api/camera/camera/c1/thoi-ky': () => ({ status: 201, body: {} }),
  'POST /api/camera/thoi-ky/t1/dong': () => ({ status: 201, body: {} }),
  '/api/camera/camera/c1/vung': [ZONE],
  'POST /api/camera/camera/c1/vung': () => ({ status: 201, body: ZONE }),
  'PUT /api/camera/vung/z1': () => ({ body: { ...ZONE, id: 'z2', phienBan: 2 } }),
  'POST /api/camera/camera/c1/anh-mau-moi-nhat': () => ({ status: 404, body: { message: 'Camera chưa có ảnh tiến độ nào để làm ảnh mẫu.' } }),
  '/api/camera/camera/c1/lich-chup': { cameraId: 'c1', gio: ['07:00', '11:00', '16:00'], thu: [], goiYNhatKy: true, macDinh: true },
  'PUT /api/camera/camera/c1/lich-chup': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
  '/api/camera/cau-hinh': { ...CONFIG, macDinh: CONFIG },
  'PUT /api/camera/cau-hinh': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
  '/api/camera/phap-ly': LEGAL,
  'PUT /api/camera/phap-ly/p1': (init: RequestInit | undefined) => ({ body: { ...LEGAL[0], ...JSON.parse(String(init?.body)), hoSoId: 'h1', canhBao: [] } }),
  '/api/camera/do-chinh-xac': {
    tuNgay: null, denNgay: null, ghiChu: ['Chưa có số báo sai: cần việc M24-5.'],
    dong: [{ cameraId: 'c1', cameraMa: 'CAM-GIA-LAP-01', cameraTen: 'Camera cổng giả lập', loai: 'VAO_VUNG_CAM', moHinh: 'mo-hinh-gia-lap 1.0', soCanhBao: 4, soLanPhatHien: 9, doTinCayTrungBinhBp: 8125, daChuyenM23: 0, soBaoSai: null, tyLeBaoSaiBp: null }],
  },
  ...extra,
});
type Calls = { method: string; url: string; body: unknown }[];
const bodyOf = (calls: Calls, method: string, url: string) => JSON.parse(String(calls.find((c) => c.method === method && c.url === url)!.body));
const open = async (label: string) => fireEvent.click(await screen.findByRole('button', { name: label }));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M24-8: hàm thuần', () => {
  it('vẽ vùng: điểm bấm chuẩn hóa 0–1 (kẹp trong khung, làm tròn 4 chữ số); vạch cổng tối đa 2 điểm; chuỗi điểm SVG khung 1000', () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };
    expect(normalizePoint(300, 150, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(normalizePoint(50, 400, rect)).toEqual({ x: 0, y: 1 });
    expect(normalizePoint(133.33, 50, rect)).toEqual({ x: 0.0833, y: 0 });
    expect(normalizePoint(1, 1, { ...rect, width: 0 })).toBeNull();
    const a = { x: 0.1, y: 0.5 };
    const b = { x: 0.9, y: 0.5 };
    expect(addPoint(addPoint([a], b, 'VACH_CONG'), { x: 0.5, y: 0.9 }, 'VACH_CONG')).toEqual([a, { x: 0.5, y: 0.9 }]);
    expect(addPoint([a, b], { x: 0.5, y: 0.9 }, 'VUNG_CAM')).toHaveLength(3);
    expect(svgPoints([a, b])).toBe('100,500 900,500');
  });

  it('mũi tên chiều vào vuông góc với vạch, về bên trái/phải theo hướng vẽ (trục y hướng xuống); vạch suy biến thì không vẽ', () => {
    const a = { x: 0.1, y: 0.5 };
    const b = { x: 0.9, y: 0.5 };
    expect(gateArrow(a, b, 'TRAI')).toEqual({ x1: 500, y1: 500, x2: 500, y2: 420 });
    expect(gateArrow(a, b, 'PHAI')).toEqual({ x1: 500, y1: 500, x2: 500, y2: 580 });
    expect(gateArrow(a, a, 'TRAI')).toBeNull();
  });

  it('kiểm hình vẽ, khung giờ, giờ chụp; phần trăm ↔ phần vạn; đường dẫn cấu hình; nhịp gần nhất', () => {
    expect(zoneErrors('VUNG_CAM', 'Hố đào', [{ x: 0, y: 0 }, { x: 1, y: 0 }], '')).toEqual(['Vùng là đa giác: bấm ít nhất 3 điểm.']);
    expect(zoneErrors('VACH_CONG', '', [{ x: 0, y: 0 }], '')).toEqual(['Cần đặt tên vùng.', 'Vạch cổng là đoạn thẳng: bấm đúng 2 điểm.', 'Chọn phía "vào" của vạch cổng.']);
    expect(parseWindows('06:00 - 18:00, 19:00-22:00')).toEqual({ value: ['06:00-18:00', '19:00-22:00'], error: null });
    expect(parseWindows('6h-18h').error).toMatch(/HH:MM-HH:MM/);
    expect(parseClockList('16:00, 7:00 11:00, 7:00')).toEqual({ value: ['07:00', '11:00', '16:00'], error: null });
    expect(parseClockList('25:00').error).toMatch(/HH:MM/);
    expect(parseClockList('').error).toBe('Cần ít nhất một giờ chụp.');
    expect(percentTextToBp('62,5')).toBe(6250);
    expect(percentTextToBp('101')).toBeNull();
    expect(bpToPercentText(6000)).toBe('60');
    expect(parseField('phanTram', 'x', 'Ô')).toEqual({ value: null, error: 'Ô: nhập phần trăm từ 0 đến 100.' });
    expect(parseField('gio', '6:00', 'Ô').error).toMatch(/HH:MM/);
    const cfg = { a: { b: 1, c: 2 }, d: 3 };
    expect(setPath(cfg, 'a.b', 5)).toEqual({ a: { b: 5, c: 2 }, d: 3 });
    expect(cfg.a.b).toBe(1);
    expect(getPath(cfg, 'a.c')).toBe(2);
    expect(heartbeatText(null)).toBe('Chưa có nhịp');
    expect(heartbeatText('2026-12-04T01:00:00Z', new Date('2026-12-04T01:25:00Z'))).toBe('08:00 04/12/2026 (25 phút trước)');
  });

  it('thẻ Camera của Quản trị chỉ hiện với CAMERA_CAU_HINH toàn công ty; mục Quản trị hiện với quyền này', () => {
    const me = (duAnId: string | null) => ({ vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId, quyen: ['CAMERA_CAU_HINH'] }], quyenCapRieng: [] });
    expect(visibleAdminTabs(me(null))).toEqual(['camera']);
    expect(visibleAdminTabs(me('p1'))).toEqual([]);
    expect(ADMIN_MENU_PERMISSIONS).toContain('CAMERA_CAU_HINH');
  });
});

describe('M24-8: máy phân tích', () => {
  it('tạo máy phân tích: bí mật hiện một lần kèm câu "không xem lại được", nút chép; máy đã thu hồi không có nút thao tác', async () => {
    const { calls } = mockServer(routes());
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<CameraAdminTab />);
    const table = await screen.findByRole('table', { name: 'Máy phân tích' });
    expect(within(table).getByText('Đã thu hồi', { selector: 'span.ui-chu-phu' })).toBeInTheDocument();
    expect(within(table).getAllByRole('button', { name: 'Đổi khóa' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm máy phân tích' }));
    fireEvent.change(screen.getByLabelText(/^Mã/), { target: { value: 'MAY-MOI' } });
    fireEvent.change(screen.getByLabelText(/^Tên/), { target: { value: 'Máy mới giả lập' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo và lấy bí mật' }));
    expect(await screen.findByDisplayValue('bi-mat-gia-lap-chi-mot-lan')).toBeInTheDocument();
    expect(screen.getByText(/Đóng hộp thoại này sẽ không xem lại được/)).toBeInTheDocument();
    expect(bodyOf(calls, 'POST', '/api/camera/may-phan-tich')).toEqual({ ma: 'MAY-MOI', ten: 'Máy mới giả lập', noiDat: 'Trụ sở' });
    fireEvent.click(screen.getByRole('button', { name: 'Chép bí mật' }));
    expect(writeText).toHaveBeenCalledWith('bi-mat-gia-lap-chi-mot-lan');
    fireEvent.click(screen.getByRole('button', { name: 'Tôi đã lưu, đóng' }));
    expect(screen.queryByDisplayValue('bi-mat-gia-lap-chi-mot-lan')).not.toBeInTheDocument();
  });

  it('đổi khóa có hỏi lại và hiện bí mật mới; tạm tắt gửi đúng trạng thái', async () => {
    const { calls } = mockServer(routes());
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<CameraAdminTab />);
    await open('Đổi khóa');
    expect(await screen.findByDisplayValue('bi-mat-moi-gia-lap')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tôi đã lưu, đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạm tắt' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/may-phan-tich/a1/trang-thai')).toBe(true));
    expect(bodyOf(calls, 'POST', '/api/camera/may-phan-tich/a1/trang-thai')).toEqual({ trangThai: 'TAM_TAT' });
  });
});

describe('M24-8: camera và thời kỳ', () => {
  it('bảng camera có máy, kênh, mục đích, dự án hiện tại; thêm camera không có ô địa chỉ luồng hay mật khẩu; máy đã thu hồi không chọn được', async () => {
    const { calls } = mockServer(routes());
    render(<CameraAdminTab initialSection="camera" />);
    const table = await screen.findByRole('table', { name: 'Camera' });
    expect(within(table).getByText('MAY-GIA-LAP-01 · kênh 2')).toBeInTheDocument();
    expect(within(table).getByText('GL-CAU-01')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm camera' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByLabelText(/mật khẩu|địa chỉ luồng|IP/i)).toBeNull();
    const select = within(dialog).getByLabelText(/^Máy phân tích/) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'a1']);
    expect(within(dialog).getByRole('button', { name: 'Lưu camera' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/^Mã camera/), { target: { value: 'CAM-MOI' } });
    fireEvent.change(within(dialog).getByLabelText(/^Tên camera/), { target: { value: 'Camera bãi vật liệu' } });
    fireEvent.change(select, { target: { value: 'a1' } });
    fireEvent.click(within(dialog).getByText('Ảnh tiến độ'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu camera' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/camera')).toBe(true));
    expect(bodyOf(calls, 'POST', '/api/camera/camera')).toEqual({ ma: 'CAM-MOI', ten: 'Camera bãi vật liệu', mayPhanTichId: 'a1', soKenh: 1, mucDich: ['ANH_TIEN_DO'], phuToanBoKhuLamViec: false });
  });

  it('thời kỳ: đóng thời kỳ đang dùng và mở thời kỳ mới gửi đúng API; lời báo chồng thời kỳ của máy chủ hiện nguyên văn', async () => {
    const { calls } = mockServer(routes({ 'POST /api/camera/camera/c1/thoi-ky': () => ({ status: 409, body: { message: 'Thời kỳ chồng với thời kỳ có sẵn (2026-11-01 – đang dùng).' } }) }));
    render(<CameraAdminTab initialSection="camera" />);
    await open('Thời kỳ dự án');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('GL-CAU-01: 2026-11-01 – đang dùng')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Dự án'), { target: { value: 'p2' } });
    fireEvent.change(within(dialog).getByLabelText('Từ ngày'), { target: { value: '2026-12-05' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mở thời kỳ' }));
    expect(await within(dialog).findByText(/Thời kỳ chồng với thời kỳ có sẵn/)).toBeInTheDocument();
    expect(bodyOf(calls, 'POST', '/api/camera/camera/c1/thoi-ky')).toEqual({ duAnId: 'p2', tuNgay: '2026-12-05' });
    fireEvent.change(within(dialog).getByLabelText('Ngày kết thúc'), { target: { value: '2026-12-04' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng thời kỳ' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/thoi-ky/t1/dong')).toBe(true));
    expect(bodyOf(calls, 'POST', '/api/camera/thoi-ky/t1/dong')).toEqual({ denNgay: '2026-12-04' });
  });
});

describe('M24-8: vẽ vùng', () => {
  const pick = async () => {
    render(<CameraAdminTab initialSection="vung" />);
    fireEvent.change(await screen.findByLabelText('Camera'), { target: { value: 'c1' } });
    return screen.findByRole('img', { name: /Khung vẽ vùng/ });
  };
  const clickAt = (svg: Element, x: number, y: number) => fireEvent.click(svg, { clientX: x, clientY: y });

  it('bấm ba điểm trên ảnh mẫu thành đa giác, lưu gửi tọa độ chuẩn hóa; vùng có sẵn vẽ lên khung; chưa có ảnh mẫu thì vẫn vẽ trên khung trống', async () => {
    const { calls } = mockServer(routes());
    const svg = await pick();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => ({}) });
    expect(screen.getByText(/Chưa có ảnh mẫu/)).toBeInTheDocument();
    expect(svg.querySelectorAll('polygon.camz-vung')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Tên vùng'), { target: { value: 'Vùng cấm cần trục' } });
    expect(screen.getByRole('button', { name: 'Lưu vùng' })).toBeDisabled();
    clickAt(svg, 100, 50);
    clickAt(svg, 500, 50);
    clickAt(svg, 300, 250);
    expect(screen.getByText(/Đã có 3 điểm/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/camera/c1/vung')).toBe(true));
    expect(bodyOf(calls, 'POST', '/api/camera/camera/c1/vung')).toEqual({ ten: 'Vùng cấm cần trục', loai: 'VUNG_CAM', hinhHoc: { diem: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.3, y: 0.5 }] } });
  });

  it('vạch cổng: 2 điểm, chọn phía vào thì hiện mũi tên, loại xe mặc định xe tải – xe bồn; sửa vùng có sẵn gửi PUT (phiên bản mới); lấy ảnh mẫu khi chưa có ảnh báo lỗi của máy chủ', async () => {
    const { calls } = mockServer(routes());
    const svg = await pick();
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1000, height: 1000, right: 1000, bottom: 1000, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.change(screen.getByLabelText('Loại vùng'), { target: { value: 'VACH_CONG' } });
    fireEvent.change(screen.getByLabelText('Tên vùng'), { target: { value: 'Vạch cổng chính' } });
    clickAt(svg, 100, 500);
    clickAt(svg, 900, 500);
    fireEvent.change(screen.getByLabelText('Phía vào (nhìn từ điểm 1 sang điểm 2)'), { target: { value: 'TRAI' } });
    expect(svg.querySelector('line.camz-mui-ten')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/camera/c1/vung')).toBe(true));
    expect(bodyOf(calls, 'POST', '/api/camera/camera/c1/vung')).toEqual({ ten: 'Vạch cổng chính', loai: 'VACH_CONG', hinhHoc: { diem: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }], chieuVao: 'TRAI' }, loaiXe: ['XE_TAI_BEN', 'XE_BON_BE_TONG'] });

    fireEvent.click(await screen.findByRole('button', { name: 'Sửa (tạo phiên bản mới)' }));
    expect(screen.getByDisplayValue('Vùng cấm hố đào')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/camera/vung/z1')).toBe(true));
    expect(bodyOf(calls, 'PUT', '/api/camera/vung/z1').hinhHoc.diem).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Lấy ảnh tiến độ gần nhất làm ảnh mẫu' }));
    expect(await screen.findByText(/chưa có ảnh tiến độ nào/)).toBeInTheDocument();
  });
});

describe('M24-8: lịch chụp, ngưỡng, pháp lý, độ chính xác', () => {
  it('lịch chụp: sửa giờ và chọn thứ rồi lưu gửi giờ đã chuẩn hóa; giờ sai dạng khóa nút lưu', async () => {
    const { calls } = mockServer(routes());
    render(<CameraAdminTab initialSection="lich-chup" />);
    fireEvent.change(await screen.findByLabelText('Camera'), { target: { value: 'c1' } });
    const times = await screen.findByLabelText('Giờ chụp');
    expect(screen.getByText('Camera đang dùng lịch mặc định.')).toBeInTheDocument();
    fireEvent.change(times, { target: { value: '7h' } });
    expect(screen.getByRole('button', { name: 'Lưu lịch chụp' })).toBeDisabled();
    fireEvent.change(times, { target: { value: '16:30, 7:00' } });
    fireEvent.click(screen.getByText('Thứ hai'));
    fireEvent.click(screen.getByText('Chủ nhật'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lịch chụp' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/camera/camera/c1/lich-chup')).toBe(true));
    expect(bodyOf(calls, 'PUT', '/api/camera/camera/c1/lich-chup')).toEqual({ gio: ['07:00', '16:30'], thu: [1, 7], goiYNhatKy: true });
  });

  it('ngưỡng: độ tin cậy nhập %, gửi phần vạn; các ô không hiện vẫn giữ nguyên; ô sai dạng khóa nút lưu', async () => {
    const { calls } = mockServer(routes());
    render(<CameraAdminTab initialSection="nguong" />);
    const conf = await screen.findByLabelText('Độ tin cậy tối thiểu — thiếu mũ (%)');
    expect(conf).toHaveValue('60');
    fireEvent.change(conf, { target: { value: '72,5' } });
    fireEvent.change(screen.getByLabelText('Giữ sự kiện thô (ngày)'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Giờ làm việc từ'), { target: { value: '6h' } });
    expect(screen.getByRole('button', { name: 'Lưu ngưỡng' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Giờ làm việc từ'), { target: { value: '06:30' } });
    fireEvent.click(screen.getByText('Xe bồn bê tông'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngưỡng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/camera/cau-hinh')).toBe(true));
    const body = bodyOf(calls, 'PUT', '/api/camera/cau-hinh');
    expect(body.doTinCayToiThieuBp).toEqual({ KHONG_MU: 7250, KHONG_AO_PHAN_QUANG: 6000, VAO_VUNG_CAM: 6000, NGUOI_NGOAI_GIO: 6000 });
    expect(body.thoiHanLuu.suKienThoNgay).toBe(60);
    expect(body.gioLamViec).toEqual({ tu: '06:30', den: '18:00' });
    expect(body.loaiXeDuaVaoDoiChieu).toEqual(['XE_TAI_BEN', 'XE_BON_BE_TONG']);
    expect(body).toMatchObject({ khePhutGhepDoan: 5, gioChayDoiChieu: '21:00', nhanTreGio: 72 });
    expect(body).not.toHaveProperty('macDinh');
  });

  it('PL-44, PL-70: dự án thiếu hồ sơ hiện cảnh báo vàng "không chặn bật camera"; chưa lưu thì chưa gắn tệp; lưu gửi đúng ngày và biển báo', async () => {
    const { calls } = mockServer(routes());
    render(<CameraAdminTab initialSection="phap-ly" />);
    expect(await screen.findByText(/chỉ cảnh báo, không chặn bật camera/)).toBeInTheDocument();
    expect(screen.getByText(/PL-44: Chưa có hồ sơ đánh giá tác động/)).toBeInTheDocument();
    expect(screen.getByText('Lưu hồ sơ một lần rồi mới đính kèm được tệp.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ngày lập hồ sơ đánh giá tác động'), { target: { value: '2026-11-20' } });
    fireEvent.click(screen.getByText('Đã đặt biển báo khu vực có camera'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hồ sơ pháp lý' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/camera/phap-ly/p1')).toBe(true));
    expect(bodyOf(calls, 'PUT', '/api/camera/phap-ly/p1')).toEqual({ ngayDanhGiaTacDong: '2026-11-20', ngayThongBao: null, quyChe: null, daCoBienBao: true, ghiChu: null });
  });

  it('pháp lý: hồ sơ đã có thì có hai chỗ gắn tệp (đánh giá tác động, quy chế)', async () => {
    mockServer(routes({ '/api/camera/phap-ly': [{ ...LEGAL[0], hoSoId: 'h1', canhBao: [] }], '/api/tep': [] }));
    render(<CameraAdminTab initialSection="phap-ly" />);
    expect(await screen.findByRole('group', { name: 'Tệp hồ sơ đánh giá tác động' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tệp nội quy, quy chế giám sát' })).toBeInTheDocument();
    expect(screen.getByText('Đã đủ hồ sơ')).toBeInTheDocument();
  });

  it('độ chính xác: bảng camera × loại × mô hình, tỷ lệ báo sai "Chưa có" kèm lời giải thích M24-5; lọc ngày gửi đúng tham số', async () => {
    const { calls } = mockServer(routes());
    render(<CameraAdminTab initialSection="do-chinh-xac" />);
    const table = await screen.findByRole('table', { name: 'Độ chính xác theo camera, loại và mô hình' });
    expect(within(table).getByText('Vào vùng cấm')).toBeInTheDocument();
    expect(within(table).getByText('81,25%')).toBeInTheDocument();
    expect(within(table).getByText('Chưa có')).toBeInTheDocument();
    expect(screen.getByText(/cần việc M24-5/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-11-01' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/camera/do-chinh-xac?tuNgay=2026-11-01')).toBe(true));
  });
});
