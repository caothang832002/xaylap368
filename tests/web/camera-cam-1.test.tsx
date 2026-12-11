// CAM-1 (docs/75): màn hình cảnh báo khói, lửa (Camera → Cảnh báo an toàn và Quản trị → Camera) —
// chữ cố định PCCC, lọc theo loại, dòng khói lửa đứng đầu, nhãn mức độ có chữ, nút Đã kiểm tra – có cháy / báo nhầm
// (lưu người, giờ, ghi chú), bảng báo nhầm theo camera, cấu hình bật/tắt và mức thông báo ngay, điện thoại 390px.
// Mọi dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { CameraAdminTab } from '../../app/web/src/camera/CameraAdmin';
import { FIRE_DISCLAIMER, fireSeverityText, sortSafetyAlerts, type SafetyAlert, type SafetyAlertList, type SafetyAlertStats } from '../../app/web/src/camera/model';
import { CameraProjectPage } from '../../app/web/src/pages/CameraPage';
import { mockServer } from './helpers';

const OFFICER = {
  id: 'u-at',
  hoTen: 'Cán bộ an toàn giả lập',
  vaiTro: [{ vaiTro: 'CAN_BO_AN_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_ANH_XEM', 'SU_CO_XU_LY'] }],
  quyenCapRieng: [],
};
const bodyOf = (b: unknown) => JSON.parse(String(b)) as Record<string, unknown>;

const fireAlert = (id: string, extra: Partial<SafetyAlert> = {}): SafetyAlert => ({
  id,
  loai: 'KHOI_LUA',
  tenLoai: 'khói, lửa',
  thoiDiem: '2026-12-11T04:10:00.000Z',
  trangThai: 'CHO_XAC_NHAN',
  ketQua: null,
  tonTaiId: null,
  suCoId: null,
  doTinCayPhanVan: 9100,
  mucDo: 'CAO',
  tenMucDo: 'Cao',
  soGiayDuyTri: 14,
  camera: { id: 'c1', ma: 'CAM-GIA-LAP-01', ten: 'Camera kho vật tư (giả lập)' },
  vung: { ten: 'Kho vật tư chính', loai: 'VUNG_LAM_VIEC' },
  soLanPhatHien: 1,
  soNguoi: null,
  moHinh: 'gia-lap 0.1',
  coAnh: true,
  anh: [{ id: 'a1', tenTep: 'khoi-lua.png' }],
  nguoiXacNhanId: null,
  nguoiXacNhan: null,
  xacNhanLuc: null,
  ghiChu: FIRE_DISCLAIMER,
  laDeXuatCuaMay: true,
  ...extra,
});

const otherAlert = (id: string): SafetyAlert => ({
  id,
  loai: 'KHONG_MU',
  tenLoai: 'không đội mũ bảo hộ',
  thoiDiem: '2026-12-11T05:00:00.000Z',
  trangThai: 'CHO_XAC_NHAN',
  ketQua: null,
  tonTaiId: null,
  suCoId: null,
  doTinCayPhanVan: 8200,
  camera: { id: 'c2', ma: 'CAM-GIA-LAP-02', ten: 'Camera cổng (giả lập)' },
  vung: null,
  soLanPhatHien: 1,
  soNguoi: 1,
  moHinh: 'gia-lap 0.1',
  coAnh: false,
  anh: [],
  xacNhanLuc: null,
  ghiChu: null,
  laDeXuatCuaMay: true,
});

const LIST = (rows: SafetyAlert[]): SafetyAlertList => ({
  duAnId: 'p1',
  duocXemAnh: true,
  duocXacNhan: true,
  ghiChuKhoiLua: FIRE_DISCLAIMER,
  ghiChu: ['Cảnh báo của máy chỉ là đề xuất: chưa xác nhận thì không vào chỉ số an toàn, không sinh tồn tại.'],
  dong: rows,
});

const STATS: SafetyAlertStats = {
  soNgay: 30,
  theoLoai: [{ loai: 'KHOI_LUA', tenLoai: 'khói, lửa', choXacNhan: 1, xacNhan: 1, baoSai: 2, tyLeBaoSaiBp: 6666 }],
  baoNhamTheoCamera: [{ cameraId: 'c1', cameraMa: 'CAM-GIA-LAP-01', cameraTen: 'Camera kho vật tư (giả lập)', choXacNhan: 1, xacNhan: 1, baoSai: 2, tyLeBaoSaiBp: 6666 }],
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('CAM-1: hàm thuần giao diện', () => {
  it('đưa dòng khói lửa lên đầu và giữ nguyên thứ tự các dòng khác; nhãn mức độ có chữ', () => {
    const sorted = sortSafetyAlerts([otherAlert('o1'), fireAlert('f1'), otherAlert('o2')]);
    expect(sorted.map((x) => x.id)).toEqual(['f1', 'o1', 'o2']);
    expect(fireSeverityText({ mucDo: 'CAO', tenMucDo: 'Cao' })).toBe('Mức Cao');
    expect(fireSeverityText({ mucDo: 'TRUNG_BINH' })).toBe('Mức Trung bình');
    expect(fireSeverityText({ mucDo: 'THAP' })).toBe('Mức Thấp');
  });
});

describe('CAM-1: thẻ Cảnh báo an toàn', () => {
  it('hiện chữ cố định PCCC, lọc theo loại, dòng khói lửa đứng đầu, nhãn mức độ có chữ, bảng báo nhầm theo camera', async () => {
    const { calls } = mockServer({
      '/api/toi': OFFICER,
      '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' },
      '/api/camera/canh-bao-an-toan': LIST([otherAlert('o1'), fireAlert('f1')]),
      '/api/camera/canh-bao-an-toan/thong-ke': STATS,
    });
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    expect(await screen.findByText(FIRE_DISCLAIMER)).toBeInTheDocument();

    const table = await screen.findByRole('table', { name: 'Cảnh báo an toàn từ camera' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]!).getByText('Mức Cao')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Duy trì 14 giây')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('không đội mũ bảo hộ')).toBeInTheDocument();

    const camTable = await screen.findByRole('table', { name: 'Báo nhầm khói, lửa theo camera' });
    expect(within(camTable).getByText(/CAM-GIA-LAP-01/)).toBeInTheDocument();
    expect(within(camTable).getByText('66,7%')).toBeInTheDocument();

    // Lọc theo loại khói, lửa.
    fireEvent.change(screen.getByLabelText('Loại'), { target: { value: 'KHOI_LUA' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/camera/canh-bao-an-toan?duAnId=p1&trangThai=CHO_XAC_NHAN&loai=KHOI_LUA')).toBe(true));
  });

  it('nút "Đã kiểm tra – có cháy" và "Đã kiểm tra – báo nhầm" gửi đúng API kèm ghi chú; dòng đã xử lý hiện người kiểm tra, giờ và ghi chú', async () => {
    const { calls } = mockServer({
      '/api/toi': OFFICER,
      '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' },
      '/api/camera/canh-bao-an-toan': LIST([
        fireAlert('f1'),
        fireAlert('f2', { mucDo: 'TRUNG_BINH', tenMucDo: 'Trung bình', soGiayDuyTri: 7 }),
        fireAlert('f3', { trangThai: 'XAC_NHAN', ketQua: 'CO_CHAY', nguoiXacNhan: 'Chỉ huy trưởng giả lập', xacNhanLuc: '2026-12-11T04:15:00.000Z', ghiChu: 'Đã dập tắt tại chỗ (giả lập)' }),
      ]),
      '/api/camera/canh-bao-an-toan/thong-ke': STATS,
      'POST /api/an-toan/quan-sat/f1/xac-nhan': { id: 'f1', trangThai: 'XAC_NHAN', ketQua: 'CO_CHAY' },
      'POST /api/an-toan/quan-sat/f2/bao-sai': { id: 'f2', trangThai: 'BAO_SAI' },
    });
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const fireButtons = await screen.findAllByRole('button', { name: 'Đã kiểm tra – có cháy' });
    fireEvent.click(fireButtons[0]!);
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú/), { target: { value: 'Cháy giấy bao xi măng, đã xử lý (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận có cháy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const falseButtons = await screen.findAllByRole('button', { name: 'Đã kiểm tra – báo nhầm' });
    fireEvent.click(falseButtons[1]!);
    dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú/), { target: { value: 'Hơi nước bốc lên từ bãi đổ (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi báo nhầm' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));

    const [a, b] = calls.filter((c) => c.method === 'POST');
    expect(a!.url).toBe('/api/an-toan/quan-sat/f1/xac-nhan');
    expect(bodyOf(a!.body)).toEqual({ ketQua: 'CO_CHAY', ghiChu: 'Cháy giấy bao xi măng, đã xử lý (giả lập)' });
    expect(b!.url).toBe('/api/an-toan/quan-sat/f2/bao-sai');
    expect(bodyOf(b!.body)).toEqual({ ghiChu: 'Hơi nước bốc lên từ bãi đổ (giả lập)' });

    // Dòng đã kiểm tra hiện người kiểm tra và ghi chú.
    expect(screen.getByText('Người kiểm tra: Chỉ huy trưởng giả lập')).toBeInTheDocument();
    expect(screen.getByText('Ghi chú: Đã dập tắt tại chỗ (giả lập)')).toBeInTheDocument();
  });

  it('điện thoại 390px: thẻ khói lửa hiện nhãn mức độ có chữ và hai nút lớn ≥ 44px', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer({
      '/api/toi': OFFICER,
      '/api/du-an/p1': { code: 'DA-GL-01', name: 'Dự án giả lập' },
      '/api/camera/canh-bao-an-toan': LIST([fireAlert('f1')]),
      '/api/camera/canh-bao-an-toan/thong-ke': STATS,
    });
    render(<CameraProjectPage projectId="p1" tab="canh-bao-an-toan" />);
    const card = await screen.findByRole('article', { name: /khói, lửa lúc/ });
    expect(within(card).getByText('Mức Cao')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Đã kiểm tra – có cháy' })).toHaveClass('cam-nut-lon');
    expect(within(card).getByRole('button', { name: 'Đã kiểm tra – báo nhầm' })).toHaveClass('cam-nut-lon');
  });
});

describe('CAM-1: Quản trị → Camera', () => {
  it('cấu hình bật/tắt khói lửa (mặc định tắt) và mức thấp nhất báo ngay; mục đích KHOI_LUA; bảng độ chính xác có số báo sai', async () => {
    const cfg = {
      doTinCayToiThieuBp: { KHONG_MU: 6000, KHONG_AO_PHAN_QUANG: 6000, VAO_VUNG_CAM: 6000, NGUOI_NGOAI_GIO: 6000 },
      cuaSoGopPhut: 10,
      gioLamViec: { tu: '06:00', den: '18:00' },
      khungGioDemNguoi: ['08:30'],
      nguongLechXe: { luot: 2, tyLeBp: 2000 },
      nguongLechNguoi: { nguoi: 5, tyLeBp: 2500 },
      nguongLechGioMay: { phut: 60, tyLeBp: 2500 },
      matNhipPhut: 10,
      khePhutGhepDoan: 5,
      lechLichChupPhut: 15,
      matTinHieuGio: 2,
      nhanTreGio: 72,
      gioiHanYeuCauMoiGiay: 20,
      thoiHanLuu: { suKienThoNgay: 90, anhCanhBaoChuaXacNhanNgay: 30, anhTienDoThang: 12 },
      guiNgayNguoiNgoaiGio: true,
      anhMinhChungCanhDaiToiDa: 1280,
      loaiXeDuaVaoDoiChieu: ['XE_TAI_BEN'],
      lyDoGiaiThichDoiChieu: ['Khác'],
      khoiLua: { bat: false, mucThongBaoNgay: 'TRUNG_BINH' },
    };
    const { calls } = mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA-01', name: 'Dự án giả lập' }],
      '/api/camera/cau-hinh': { ...cfg, macDinh: cfg },
      'PUT /api/camera/cau-hinh': (init: RequestInit | undefined) => ({ body: JSON.parse(String(init?.body)) }),
      '/api/camera/do-chinh-xac': {
        tuNgay: null,
        denNgay: null,
        ghiChu: [],
        dong: [
          { cameraId: 'c1', cameraMa: 'CAM-01', cameraTen: 'Kho (giả lập)', loai: 'KHOI_LUA', moHinh: 'gia-lap 0.1', soCanhBao: 5, soLanPhatHien: 5, doTinCayTrungBinhBp: 8500, daChuyenM23: 5, soBaoSai: 3, tyLeBaoSaiBp: 6000 },
        ],
      },
    });
    render(<CameraAdminTab initialSection="nguong" />);
    const toggle = (await screen.findByLabelText(/Bật cảnh báo khói, lửa/)) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText(FIRE_DISCLAIMER)).toBeInTheDocument();
    fireEvent.click(toggle);
    fireEvent.change(screen.getByLabelText(/Mức thấp nhất gửi thông báo ngay/), { target: { value: 'CAO' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngưỡng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/camera/cau-hinh')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT' && c.url === '/api/camera/cau-hinh')!;
    expect(bodyOf(put.body).khoiLua).toEqual({ bat: true, mucThongBaoNgay: 'CAO' });

    // Mở mục Độ chính xác kiểm cột Số báo sai và nhãn Khói, lửa.
    fireEvent.click(screen.getByRole('button', { name: 'Độ chính xác' }));
    const accTable = await screen.findByRole('table', { name: 'Độ chính xác theo camera, loại và mô hình' });
    expect(within(accTable).getByText('Khói, lửa')).toBeInTheDocument();
    expect(within(accTable).getByText('3')).toBeInTheDocument();
    expect(within(accTable).getByText('60%')).toBeInTheDocument();
  });
});
