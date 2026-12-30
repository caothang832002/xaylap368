// SX-1 (docs/73): kiểm thử giao diện ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và quy trình phiếu khắc phục.
// Dữ liệu giả lập. Không gọi mạng thật, không khởi chạy WebGL trong jsdom.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { Photo360Page } from '../../app/web/src/pages/Photo360Page';
import {
  bpToSpherePoint,
  bpToSphericalDeg,
  directionText,
  EMPTY_PIN_360_FORM,
  PIN_360_KIND_LABELS,
  pinMarkerClass,
  toPin360Payload,
  type Photo360Pin,
} from '../../app/web/src/photos/pin-model';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SAFETY_USER = {
  id: 'u-at',
  hoTen: 'Cán bộ an toàn giả lập',
  vaiTro: [
    {
      vaiTro: 'CAN_BO_AN_TOAN',
      duAnId: 'p1',
      quyen: ['DU_AN_XEM', 'TON_TAI_MO', 'TON_TAI_SUA', 'TON_TAI_DONG'],
    },
  ],
  quyenCapRieng: [],
};

const READONLY_USER = {
  id: 'u-xem',
  hoTen: 'Người chỉ xem giả lập',
  vaiTro: [{ vaiTro: 'DOI_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }],
  quyenCapRieng: [],
};

const SHOTS = {
  anh: [
    {
      id: 'ph-1',
      duAnId: 'p1',
      banVeId: 'bv-1',
      phienBanId: 'rev-1',
      xPhanVan: 2500,
      yPhanVan: 4000,
      diem: 'Sàn trụ T2',
      ngay: '2026-12-08T00:00:00.000Z',
      tep: 'tru-t2.jpg',
      canhBaoTyLe: null,
      ghiChu: null,
      soGhim: 2,
      soGhimMo: 1,
    },
  ],
  diem: [
    {
      ten: 'Sàn trụ T2',
      anh: [
        {
          id: 'ph-1',
          duAnId: 'p1',
          banVeId: 'bv-1',
          phienBanId: 'rev-1',
          xPhanVan: 2500,
          yPhanVan: 4000,
          diem: 'Sàn trụ T2',
          ngay: '2026-12-08T00:00:00.000Z',
          tep: 'tru-t2.jpg',
          canhBaoTyLe: null,
          ghiChu: null,
          soGhim: 2,
          soGhimMo: 1,
        },
      ],
    },
  ],
};

const PIN_OPEN: Photo360Pin = {
  id: 'pin-1',
  duAnId: 'p1',
  anh360Id: 'ph-1',
  diem: 'Sàn trụ T2',
  ngayAnh: '2026-12-08T00:00:00.000Z',
  xPhanVan: 3000,
  yPhanVan: 4500,
  gocNgangDo: -72,
  gocDocDo: 9,
  loai: 'AN_TOAN',
  ghiChu: 'Mép sàn phía Bắc',
  nguoiXuLyId: 'u-kt',
  nguoiXuLy: 'Kỹ thuật hiện trường giả lập',
  nguoiTaoId: 'u-at',
  nguoiTao: 'Cán bộ an toàn giả lập',
  taoLuc: '2026-12-08T08:00:00.000Z',
  phieu: {
    id: 'iss-1',
    so: 'TT-0001',
    loai: 'AN_TOAN',
    mucDo: 'NGHIEM_TRONG',
    tieuDe: 'Thiếu lan can mép sàn',
    moTa: 'Cần lắp ngay trước ca chiều.',
    viTri: 'Sàn trụ T2',
    hangMucId: null,
    nguoiChiuTrachNhiem: 'Kỹ thuật hiện trường giả lập',
    doiTacChiuTrachNhiemId: null,
    hanSua: '2026-12-09T00:00:00.000Z',
    trangThai: 'MO',
    quaHan: true,
    soNgayQuaHan: 1,
    soAnh: 0,
    soAnhSauSua: 0,
    ghiChuSua: null,
    nguoiSua: null,
    suaLuc: null,
    lyDoTraLai: null,
    soLanTraLai: 0,
    ghiChuDong: null,
    nguoiDong: null,
    dongLuc: null,
    lyDoHuy: null,
    nguoiMoId: 'u-at',
    nguoiMo: 'Cán bộ an toàn giả lập',
    nguoiMoKhongTuDong: false,
  },
};

const PIN_FIXED_QUALITY: Photo360Pin = {
  ...PIN_OPEN,
  id: 'pin-2',
  xPhanVan: 7000,
  yPhanVan: 5500,
  gocNgangDo: 72,
  gocDocDo: -9,
  loai: 'CHAT_LUONG',
  ghiChu: null,
  phieu: {
    ...PIN_OPEN.phieu,
    id: 'iss-2',
    so: 'TT-0002',
    loai: 'CHAT_LUONG',
    mucDo: 'TRUNG_BINH',
    tieuDe: 'Rỗ bê tông góc cột',
    trangThai: 'DA_SUA',
    quaHan: false,
    soNgayQuaHan: 0,
    soAnhSauSua: 1,
    nguoiSua: 'Kỹ thuật hiện trường giả lập',
    ghiChuSua: 'Đã xử lý vữa không co ngót',
    nguoiMoKhongTuDong: true,
  },
};

describe('SX-1 giao diện ảnh 360: hàm thuần', () => {
  it('tính góc cầu, điểm trên cầu và kiểm tra biểu mẫu tạo ghim trước khi gửi', () => {
    expect(bpToSphericalDeg(5000, 5000)).toEqual({ gocNgangDo: 0, gocDocDo: 0 });
    expect(bpToSpherePoint(5000, 5000, 100).y).toBeCloseTo(0, 5);
    expect(PIN_360_KIND_LABELS).toEqual({ AN_TOAN: 'An toàn', VE_SINH: 'Vệ sinh', CHAT_LUONG: 'Chất lượng' });
    expect(pinMarkerClass(PIN_OPEN, true)).toContain('p360-ghim-an-toan');
    expect(pinMarkerClass(PIN_OPEN, true)).toContain('p360-ghim-chon');

    expect(() => toPin360Payload(EMPTY_PIN_360_FORM, { xPhanVan: 5000, yPhanVan: 5000 })).toThrow(/tiêu đề/);
    expect(() =>
      toPin360Payload({ ...EMPTY_PIN_360_FORM, tieuDe: 'Thiếu lưới', hanSua: '2026-12-15' }, { xPhanVan: 5000, yPhanVan: 5000 }),
    ).toThrow(/người xử lý/);

    expect(
      toPin360Payload(
        { ...EMPTY_PIN_360_FORM, loai: 'VE_SINH', mucDo: 'NHE', tieuDe: 'Rác thải mép đường', nguoiChiuTrachNhiem: 'Tổ vệ sinh', hanSua: '2026-12-15' },
        { xPhanVan: 3200, yPhanVan: 6100 },
      ),
    ).toMatchObject({ xPhanVan: 3200, yPhanVan: 6100, loai: 'VE_SINH', mucDo: 'NHE', tieuDe: 'Rác thải mép đường', hanSua: '2026-12-15' });
  });
});

describe('SX-1 màn hình Ảnh 360 & ghim lỗi hiện trường', () => {
  it('hiển thị KPI, ghim trên ảnh 360, gửi yêu cầu ghim lỗi & tạo phiếu khắc phục', async () => {
    const server = mockServer({
      '/api/toi': SAFETY_USER,
      '/api/du-an/p1/anh-360': SHOTS,
      '/api/du-an/p1/anh-360/ghim': { tong: 2, dangMo: 1, daSua: 1, daDong: 0, quaHan: 1, ghim: [PIN_OPEN, PIN_FIXED_QUALITY] },
      '/api/du-an/p1/anh-360/nguoi-giao': [{ id: 'u-kt', hoTen: 'Kỹ thuật hiện trường giả lập' }],
      '/api/du-an/p1/hang-muc': [],
      '/api/anh-360/ph-1/tep': { status: 404, body: {} },
      '/api/tep': [],
      'POST /api/anh-360/ph-1/ghim': { status: 201, body: PIN_OPEN },
    });

    render(<Photo360Page projectId="p1" />);
    expect(await screen.findByText('TT-0001')).toBeInTheDocument();
    expect(screen.getByText('Tổng ghim lỗi 360')).toBeInTheDocument();
    expect(screen.getByText('Thiếu lan can mép sàn')).toBeInTheDocument();

    // Không hiện mã thô trên bảng
    const table = screen.getByRole('table', { name: 'Danh sách ghim lỗi trên ảnh 360' });
    expect(within(table).queryByText('AN_TOAN')).toBeNull();
    expect(within(table).getByText('An toàn')).toBeInTheDocument();

    // Điền biểu mẫu ghim lỗi vệ sinh và gửi
    fireEvent.change(screen.getByLabelText('Loại lỗi'), { target: { value: 'VE_SINH' } });
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: 'NHE' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề lỗi'), { target: { value: 'Tập kết rác sai vị trí' } });
    fireEvent.change(screen.getByLabelText('Giao người xử lý'), { target: { value: 'u-kt' } });
    fireEvent.change(screen.getByLabelText('Hạn khắc phục'), { target: { value: '2026-12-18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghim lỗi & tạo phiếu' }));

    await waitFor(() => {
      const postCall = server.calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/anh-360/ph-1/ghim'));
      expect(postCall).toBeDefined();
      expect(JSON.parse(String(postCall?.body))).toMatchObject({
        loai: 'VE_SINH',
        mucDo: 'NHE',
        tieuDe: 'Tập kết rác sai vị trí',
        nguoiXuLyId: 'u-kt',
        nguoiChiuTrachNhiem: 'Kỹ thuật hiện trường giả lập',
        hanSua: '2026-12-18',
      });
    });
  });

  it('mở chi tiết ghim: báo đã khắc phục, hiện ảnh sau khắc phục, tôn trọng IAM-02 và trả lại qua hộp thoại', async () => {
    const server = mockServer({
      '/api/toi': SAFETY_USER,
      '/api/du-an/p1/anh-360': SHOTS,
      '/api/du-an/p1/anh-360/ghim': { tong: 2, dangMo: 1, daSua: 1, daDong: 0, quaHan: 1, ghim: [PIN_OPEN, PIN_FIXED_QUALITY] },
      '/api/du-an/p1/anh-360/nguoi-giao': [],
      '/api/du-an/p1/hang-muc': [],
      '/api/anh-360/ph-1/tep': { status: 404, body: {} },
      '/api/tep': [],
      'POST /api/ton-tai/iss-1/da-sua': { status: 201, body: {} },
      'POST /api/ton-tai/iss-2/tra-lai': { status: 201, body: {} },
    });

    render(<Photo360Page projectId="p1" />);
    const openPinMarker = await screen.findByRole('button', { name: /Ghim TT-0001 An toàn/ });
    fireEvent.click(openPinMarker);

    expect(await screen.findByText(/Phiếu khắc phục TT-0001/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: /Ảnh sau khắc phục/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở ở Tồn tại hiện trường' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/ton-tai/iss-1');

    fireEvent.change(screen.getByLabelText('Ghi chú khắc phục'), { target: { value: 'Đã lắp xong lan can' } });
    fireEvent.click(screen.getByRole('button', { name: 'Báo đã khắc phục' }));
    await waitFor(() => {
      const fixCall = server.calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/ton-tai/iss-1/da-sua'));
      expect(fixCall).toBeDefined();
      expect(JSON.parse(String(fixCall?.body))).toEqual({ ghiChu: 'Đã lắp xong lan can' });
    });

    // Chuyển sang ghim chất lượng đã báo sửa (nguoiMoKhongTuDong = true → ẩn nút đóng, hiện cảnh báo IAM-02)
    fireEvent.click(screen.getByRole('button', { name: /Ghim TT-0002 Chất lượng/ }));
    expect(await screen.findByText(/Người mở không tự đóng tồn tại chất lượng/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đóng phiếu (đạt)' })).toBeNull();

    // Trả lại qua Dialog có lý do
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại (chưa đạt)' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Lý do khắc phục chưa đạt'), { target: { value: 'Bề mặt vẫn còn rỗ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận trả lại' }));

    await waitFor(() => {
      const rejectCall = server.calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/ton-tai/iss-2/tra-lai'));
      expect(rejectCall).toBeDefined();
      expect(JSON.parse(String(rejectCall?.body))).toEqual({ lyDo: 'Bề mặt vẫn còn rỗ' });
    });
  });

  it('GY-0047: phiếu chỉ ghi tên, chưa giao tài khoản thì ghi rõ không ai thấy ở Việc của tôi; giao người xử lý ngay ở chi tiết ghim', async () => {
    const unassigned: Photo360Pin = { ...PIN_OPEN, nguoiXuLyId: null, nguoiXuLy: null, phieu: { ...PIN_OPEN.phieu, nguoiChiuTrachNhiem: 'antoan.tb.gialap' } };
    const server = mockServer({
      '/api/toi': SAFETY_USER,
      '/api/du-an/p1/anh-360': SHOTS,
      '/api/du-an/p1/anh-360/ghim': { tong: 1, dangMo: 1, daSua: 0, daDong: 0, quaHan: 1, ghim: [unassigned] },
      '/api/du-an/p1/anh-360/nguoi-giao': [{ id: 'u-tb', hoTen: 'Cán bộ an toàn công ty giả lập' }],
      '/api/du-an/p1/hang-muc': [],
      '/api/anh-360/ph-1/tep': { status: 404, body: {} },
      '/api/tep': [],
      'PUT /api/anh-360/ghim/pin-1': { status: 200, body: { ...unassigned, nguoiXuLyId: 'u-tb', nguoiXuLy: 'Cán bộ an toàn công ty giả lập' } },
    });

    render(<Photo360Page projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Danh sách ghim lỗi trên ảnh 360' });
    expect(within(table).getByText(/Chưa giao tài khoản nào/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ghim TT-0001 An toàn/ }));
    expect(await screen.findByText(/Phiếu khắc phục TT-0001/)).toBeInTheDocument();
    const pickers = screen.getAllByLabelText('Giao người xử lý');
    const detailPicker = pickers[pickers.length - 1]!;
    fireEvent.change(detailPicker, { target: { value: 'u-tb' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu người xử lý' }));
    await waitFor(() => {
      const putCall = server.calls.find((c) => c.method === 'PUT' && c.url.endsWith('/api/anh-360/ghim/pin-1'));
      expect(putCall).toBeDefined();
      expect(JSON.parse(String(putCall?.body))).toEqual({ nguoiXuLyId: 'u-tb' });
    });
  });

  it('người chỉ có quyền xem không thấy biểu mẫu tạo ghim mới', async () => {
    mockServer({
      '/api/toi': READONLY_USER,
      '/api/du-an/p1/anh-360': SHOTS,
      '/api/du-an/p1/anh-360/ghim': { tong: 1, dangMo: 1, daSua: 0, daDong: 0, quaHan: 1, ghim: [PIN_OPEN] },
      '/api/du-an/p1/anh-360/nguoi-giao': [],
      '/api/du-an/p1/hang-muc': [],
      '/api/anh-360/ph-1/tep': { status: 404, body: {} },
    });

    render(<Photo360Page projectId="p1" />);
    expect(await screen.findByText('TT-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghim lỗi & tạo phiếu' })).toBeNull();
    expect(screen.getByText(/chỉ có quyền xem ghim lỗi trên ảnh 360/i)).toBeInTheDocument();
  });
});

describe('GY-0047 (GY-0028): hướng nhìn hai ảnh so cùng một điểm ghi bằng chữ', () => {
  it('ghi bằng độ, cùng hướng thì cùng chữ (hai bộ xem dùng chung một hướng)', () => {
    expect(directionText({ yaw: 0, pitch: 0 })).toBe('Hướng nhìn: ngang 0°, dọc 0°');
    expect(directionText({ yaw: Math.PI / 2, pitch: -Math.PI / 6 })).toBe('Hướng nhìn: ngang 90°, dọc -30°');
    expect(directionText({ yaw: (3 * Math.PI) / 2 + 2 * Math.PI, pitch: 0 })).toBe('Hướng nhìn: ngang -90°, dọc 0°');
  });
});
