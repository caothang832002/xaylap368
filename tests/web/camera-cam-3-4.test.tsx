// CAM-3 (docs/75): camera bị che, lệch, mờ — ô "Camera cần kiểm tra" trên Tổng quan, nhãn trên bảng camera, thông báo ở Đối chiếu,
// nút "Đã chỉnh" ở Quản trị → Camera. CAM-4 (docs/75): card "Số người theo giờ" trên Tổng quan. Dữ liệu giả lập; mọi số do máy chủ trả.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { CameraAdminTab } from '../../app/web/src/camera/CameraAdmin';
import { peopleBars, type CameraOverview, type NeedsCheck, type PeopleHour, type ReconList } from '../../app/web/src/camera/model';
import { CameraProjectPage } from '../../app/web/src/pages/CameraPage';
import { mockServer } from './helpers';

const CHIEF = { id: 'u-cht', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'CAMERA_XEM', 'CAMERA_DOI_CHIEU_XU_LY'] }], quyenCapRieng: [] };
const NOTE_CHECK = 'Camera cần kiểm tra — số đếm của camera này có thể sai cho tới khi quản trị bấm Đã chỉnh.';
const CHECK: NeedsCheck = { loai: 'CAMERA_BI_CHE', nhan: 'Camera bị che', tuLuc: '2026-12-02T02:00:00.000Z', ghiChu: NOTE_CHECK };
const empty = (): PeopleHour[] => Array.from({ length: 24 }, (_, gio) => ({ gio, trungVi: null, lonNhat: null }));
const withPeople = (): PeopleHour[] => empty().map((h) => (h.gio === 8 ? { gio: 8, trungVi: 9, lonNhat: 14 } : h.gio === 13 ? { gio: 13, trungVi: 6, lonNhat: 7 } : h));

const OVERVIEW: CameraOverview = {
  duAnId: 'p1',
  ngay: '2026-12-02',
  kpi: { cameraHoatDong: 3, cameraTong: 3, matTinHieu: 0, canhBaoChoXacNhan: 0, doiChieuChoXem: 0, canKiemTra: 1 },
  camera: [
    { id: 'c1', ma: 'CAM-GL-01', ten: 'Camera cổng chính', viTri: null, mucDich: ['CONG_RA_VAO'], trangThai: 'HOAT_DONG', coTinHieuGanNhat: null, anhGanNhat: null, canKiemTra: CHECK },
    { id: 'c2', ma: 'CAM-GL-02', ten: 'Camera lán trại', viTri: null, mucDich: ['DEM_NGUOI'], trangThai: 'HOAT_DONG', coTinHieuGanNhat: null, anhGanNhat: null, canKiemTra: null },
    { id: 'c3', ma: 'CAM-GL-03', ten: 'Camera bãi đúc', viTri: null, mucDich: ['DEM_NGUOI'], trangThai: 'HOAT_DONG', coTinHieuGanNhat: null, anhGanNhat: null, canKiemTra: null },
  ],
  demXeTheoGio: Array.from({ length: 24 }, (_, gio) => ({ gio, vao: gio === 8 ? 2 : 0, ra: 0 })),
  demNguoiTheoGio: [
    { cameraId: 'c3', ma: 'CAM-GL-03', ten: 'Camera bãi đúc', coSoLieu: false, canKiemTra: false, gio: empty() },
    { cameraId: 'c2', ma: 'CAM-GL-02', ten: 'Camera lán trại', coSoLieu: true, canKiemTra: false, gio: withPeople() },
  ],
  ghiChuDemNguoi: 'Số camera — tham khảo, không thay chấm công.',
  ghiChuCanKiemTra: NOTE_CHECK,
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('CAM-4: hàm thuần', () => {
  it('cột trung vị và vạch lớn nhất theo số lớn nhất của ngày; giờ không có số giữ trống; giờ đông nhất', () => {
    const { bars, max, gioDongNhat } = peopleBars(withPeople());
    expect(max).toBe(14);
    expect(gioDongNhat).toBe(8);
    expect(bars[8]).toMatchObject({ caoTrungVi: 64, caoLonNhat: 100 });
    expect(bars[13]).toMatchObject({ caoTrungVi: 43, caoLonNhat: 50 });
    expect(bars[9]).toMatchObject({ trungVi: null, caoTrungVi: 0 });
    expect(peopleBars(empty())).toMatchObject({ max: 0, gioDongNhat: null });
  });
});

describe('CAM-3, CAM-4: thẻ Tổng quan', () => {
  it('ô Camera cần kiểm tra, ghi chú, nhãn trên camera bị che; card số người mặc định camera đầu tiên có số liệu, có chú thích tham khảo', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập' }, '/api/camera/tong-quan': OVERVIEW });
    render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    await screen.findByText('Camera cổng chính');
    expect(screen.getByText('Camera cần kiểm tra').closest('.ui-so-lieu')).toHaveTextContent('1');
    expect(screen.getByText(NOTE_CHECK)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Camera của dự án' });
    expect(within(table).getByText('Camera cổng chính').closest('tr')).toHaveTextContent(/Cần kiểm tra.*Camera bị che/);
    expect(within(table).getByText('Camera lán trại').closest('tr')).not.toHaveTextContent('Cần kiểm tra');
    expect(screen.getByText('Số người theo giờ — 02/12/2026')).toBeInTheDocument();
    expect((screen.getByLabelText('Camera đếm người') as HTMLSelectElement).value).toBe('c2');
    expect(screen.getByRole('img', { name: /camera CAM-GL-02; đông nhất lúc 08 giờ, lớn nhất 14 người/ })).toBeInTheDocument();
    expect(screen.getByText('Số camera — tham khảo, không thay chấm công.')).toBeInTheDocument();
    // Đổi sang camera chưa có số.
    fireEvent.change(screen.getByLabelText('Camera đếm người'), { target: { value: 'c3' } });
    expect(screen.getByText('Chưa có số đếm người trong ngày.')).toBeInTheDocument();
  });

  it('dự án không có camera đếm người: không có card số người; không camera nào cần kiểm tra thì không có ghi chú', async () => {
    mockServer({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA', name: 'D' }, '/api/camera/tong-quan': { ...OVERVIEW, kpi: { ...OVERVIEW.kpi, canKiemTra: 0 }, camera: OVERVIEW.camera.map((c) => ({ ...c, canKiemTra: null })), demNguoiTheoGio: [] } });
    render(<CameraProjectPage projectId="p1" tab="tong-quan" />);
    await screen.findByText('Camera cổng chính');
    expect(screen.queryByText(/Số người theo giờ/)).toBeNull();
    expect(screen.queryByText(NOTE_CHECK)).toBeNull();
    expect(screen.getByText('Camera cần kiểm tra').closest('.ui-so-lieu')).toHaveTextContent('0');
  });
});

describe('CAM-3: Đối chiếu và Quản trị', () => {
  it('thẻ Đối chiếu: thông báo camera cần kiểm tra và ghi chú cạnh số camera của dòng bị ảnh hưởng', async () => {
    const row = {
      id: 'r1', duAnId: 'p1', ngay: '2026-12-02', loai: 'XE_KHO' as const, doiTuong: 'TONG', tenDoiTuong: 'Xe vào công trường', soCamera: 3, soHeThong: 7, chuaCoSoLieuHeThong: false, lech: 4, tyLeLechPhanVan: 5714,
      vuotNguong: true, trangThai: 'CHO_XEM' as const, lyDoTuDong: null, lyDoGiaiThich: null, soDaDoiSauGiaiThich: false, nhan: 'Số camera — tham khảo.', chiTiet: null, tinhLuc: '2026-12-02T14:00:00.000Z', canKiemTra: true,
    };
    const list: ReconList = { duAnId: 'p1', nhan: 'Số camera — tham khảo.', cameraCanKiemTra: [{ id: 'c1', ma: 'CAM-GL-01', ten: 'Camera cổng chính', ...CHECK }], ghiChuCanKiemTra: NOTE_CHECK, doiChieu: [row, { ...row, id: 'r2', ngay: '2026-12-01', canKiemTra: false }], tongKet: { khop: 0, choXem: 2, daGiaiThich: 0, boQua: 0 } };
    mockServer({ '/api/toi': CHIEF, '/api/du-an/p1': { code: 'DA', name: 'D' }, '/api/camera/doi-chieu': list, '/api/camera/cau-hinh': { lyDoGiaiThichDoiChieu: ['Khác'] } });
    render(<CameraProjectPage projectId="p1" tab="doi-chieu" sub="XE_KHO" />);
    const table = await screen.findByRole('table', { name: 'Đối chiếu Xe – Kho' });
    expect(screen.getByText(/CAM-GL-01 \(camera bị che\)/)).toBeInTheDocument();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('camera cần kiểm tra');
    expect(rows[1]).not.toHaveTextContent('camera cần kiểm tra');
  });

  it('Quản trị → Camera: nhãn cần kiểm tra và nút Đã chỉnh chỉ ở camera cần kiểm tra; bấm thì gọi máy chủ rồi tải lại', async () => {
    const base = { mayPhanTichId: 'a1', soKenh: 1, viTri: null, mucDich: ['CONG_RA_VAO'], anhMauId: null, phuToanBoKhuLamViec: false, trangThai: 'HOAT_DONG', coTinHieuGanNhat: null, duAnHienTaiId: 'p1', thoiKy: [] };
    let checked = false;
    const { calls } = mockServer({
      '/api/du-an': [{ id: 'p1', code: 'GL-CAU-01', name: 'Cầu giả lập' }],
      '/api/camera/may-phan-tich': [{ id: 'a1', ma: 'MAY-GL-01', ten: 'Máy', noiDat: null, trangThai: 'HOAT_DONG', khoaBatDau: 'cam_x', doiKhoaLuc: null, nhipGanNhat: null, phienBanGoi: null, ghiChu: null }],
      '/api/camera/camera': () => ({ body: [{ ...base, id: 'c1', ma: 'CAM-GL-01', ten: 'Camera cổng', canKiemTra: checked ? null : CHECK }, { ...base, id: 'c2', ma: 'CAM-GL-02', ten: 'Camera lán', canKiemTra: null }] }),
      'POST /api/camera/camera/c1/da-chinh': () => {
        checked = true;
        return { status: 201, body: { cameraId: 'c1', daChinhLuc: '2026-12-02T05:00:00.000Z' } };
      },
    });
    vi.stubGlobal('confirm', () => true);
    render(<CameraAdminTab initialSection="camera" />);
    const table = await screen.findByRole('table', { name: 'Camera' });
    const r1 = within(table).getByText('Camera cổng').closest('tr')!;
    const r2 = within(table).getByText('Camera lán').closest('tr')!;
    expect(r1).toHaveTextContent('Cần kiểm tra');
    expect(within(r2).queryByRole('button', { name: 'Đã chỉnh' })).toBeNull();
    fireEvent.click(within(r1).getByRole('button', { name: 'Đã chỉnh' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/camera/camera/c1/da-chinh')).toBe(true));
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Camera' })).queryByText('Cần kiểm tra')).toBeNull());
  });
});
