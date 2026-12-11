// VC-5 (docs/74): kiểm thử giao diện Bảng điều hành hồ sơ kỹ thuật — định tuyến, menu, ẩn với tài khoản ngoài,
// ánh xạ dữ liệu biểu đồ và hiển thị đầy đủ chỉ số, phiếu quá hạn, trạng thái, đơn vị, hạng mục/lý trình, xu hướng tuần.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  locationBarItems,
  statusSegments,
  technicalDashboardPath,
  unitBarItems,
  weeklyTrendSeries,
  type TechnicalDashboardData,
} from '../../app/web/src/fieldwork/technical-dashboard';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { FieldworkProjectPage } from '../../app/web/src/pages/FieldworkPage';
import { TechnicalDashboardPage } from '../../app/web/src/pages/TechnicalDashboardPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SAMPLE_BOARD: TechnicalDashboardData = {
  ngayTinh: '2026-12-10',
  duAnId: null,
  soTuan: 8,
  tongHop: {
    tongTatCa: 10,
    tongDangMo: 6,
    tongQuaHan: 3,
    tongDaXong: 3,
    tongDaHuy: 1,
    tonTai: { tong: 4, dangMo: 2, choXuLy: 1, quaHan: 1, daXong: 1, daHuy: 1, nghiemTrongDangMo: 1 },
    hoiDap: { tong: 3, dangMo: 2, choXuLy: 1, quaHan: 1, daXong: 1, daHuy: 0, coAnhHuongChiPhi: 1, coAnhHuongTienDo: 2 },
    deTrinh: { tong: 3, dangMo: 2, choXuLy: 1, quaHan: 1, daXong: 1, daHuy: 0, canTrinhLai: 1 },
  },
  theoTrangThai: {
    tonTai: [
      { trangThai: 'MO', nhan: 'Đang mở', soLuong: 1, quaHan: 1 },
      { trangThai: 'DA_SUA', nhan: 'Đã sửa, chờ kiểm tra', soLuong: 1, quaHan: 0 },
      { trangThai: 'DONG', nhan: 'Đã đóng', soLuong: 1, quaHan: 0 },
      { trangThai: 'HUY', nhan: 'Đã hủy', soLuong: 1, quaHan: 0 },
    ],
    hoiDap: [
      { trangThai: 'CHO_TRA_LOI', nhan: 'Chờ trả lời', soLuong: 1, quaHan: 1 },
      { trangThai: 'DA_TRA_LOI', nhan: 'Đã trả lời', soLuong: 1, quaHan: 0 },
      { trangThai: 'DONG', nhan: 'Đã đóng', soLuong: 1, quaHan: 0 },
      { trangThai: 'HUY', nhan: 'Đã hủy', soLuong: 0, quaHan: 0 },
    ],
    deTrinh: [
      { trangThai: 'NHAP', nhan: 'Nháp', soLuong: 0, quaHan: 0 },
      { trangThai: 'CHO_TRA_LOI', nhan: 'Chờ trả lời', soLuong: 1, quaHan: 1 },
      { trangThai: 'TRINH_LAI', nhan: 'Yêu cầu trình lại', soLuong: 1, quaHan: 0 },
      { trangThai: 'KHONG_CHAP_THUAN', nhan: 'Không chấp thuận', soLuong: 0, quaHan: 0 },
      { trangThai: 'CHAP_THUAN_CO_Y_KIEN', nhan: 'Chấp thuận có ý kiến', soLuong: 0, quaHan: 0 },
      { trangThai: 'CHAP_THUAN', nhan: 'Chấp thuận', soLuong: 1, quaHan: 0 },
      { trangThai: 'HUY', nhan: 'Đã hủy', soLuong: 0, quaHan: 0 },
    ],
  },
  theoDonVi: [
    {
      khoa: 'DON_VI:tvgs-a',
      ten: 'Tư vấn giám sát A (giả lập)',
      doiTacId: 'dt1',
      tonTaiMo: 0,
      hoiDapMo: 2,
      deTrinhMo: 2,
      dangMo: 4,
      quaHan: 2,
      quaHanMaxNgay: 5,
      daXong: 2,
      tong: 6,
    },
    {
      khoa: 'DON_VI:to-be-tong',
      ten: 'Tổ bê tông 1 (giả lập)',
      doiTacId: null,
      tonTaiMo: 2,
      hoiDapMo: 0,
      deTrinhMo: 0,
      dangMo: 2,
      quaHan: 1,
      quaHanMaxNgay: 4,
      daXong: 1,
      tong: 3,
    },
  ],
  theoHangMucLyTrinh: [
    {
      khoa: 'WBS:w1',
      loaiNhom: 'HANG_MUC',
      hangMucId: 'w1',
      maHangMuc: 'T2',
      ten: 'T2 — Trụ T2',
      lyTrinh: 'Km1+200 – Km1+350',
      duAnId: 'p1',
      duAnMa: 'DA-GL-01',
      tonTaiMo: 1,
      hoiDapMo: 0,
      deTrinhMo: 1,
      dangMo: 2,
      quaHan: 2,
      daXong: 1,
      tong: 3,
    },
    {
      khoa: 'LY_TRINH:km2+400',
      loaiNhom: 'LY_TRINH',
      hangMucId: null,
      maHangMuc: null,
      ten: 'Km2+400',
      lyTrinh: 'Km2+400',
      duAnId: null,
      duAnMa: null,
      tonTaiMo: 1,
      hoiDapMo: 1,
      deTrinhMo: 0,
      dangMo: 2,
      quaHan: 1,
      daXong: 0,
      tong: 2,
    },
  ],
  quaHan: [
    {
      loai: 'DE_TRINH',
      loaiNhan: 'Đề trình',
      id: 'dt1',
      so: 'DT-0001',
      tieuDe: 'Biện pháp lao dầm (giả lập)',
      duAnId: 'p1',
      duAnMa: 'DA-GL-01',
      duAnTen: 'Cầu vượt giả lập',
      trangThai: 'CHO_TRA_LOI',
      trangThaiNhan: 'Chờ trả lời',
      mucDo: null,
      donViChiuTrachNhiem: 'Tư vấn giám sát A (giả lập)',
      hangMucLyTrinh: 'T2 — Trụ T2 (Km1+200 – Km1+350)',
      han: '2026-12-05',
      soNgayQuaHan: 5,
      duongDan: 'du-an/p1/hien-truong/de-trinh/dt1',
    },
    {
      loai: 'TON_TAI',
      loaiNhan: 'Tồn tại',
      id: 't1',
      so: 'TT-0001',
      tieuDe: 'Rỗ bê tông thân trụ (giả lập)',
      duAnId: 'p1',
      duAnMa: 'DA-GL-01',
      duAnTen: 'Cầu vượt giả lập',
      trangThai: 'MO',
      trangThaiNhan: 'Đang mở',
      mucDo: 'NGHIEM_TRONG',
      donViChiuTrachNhiem: 'Tổ bê tông 1 (giả lập)',
      hangMucLyTrinh: 'T2 — Trụ T2 (Km1+200 – Km1+350)',
      han: '2026-12-06',
      soNgayQuaHan: 4,
      duongDan: 'du-an/p1/hien-truong/ton-tai/t1',
    },
    {
      loai: 'HOI_DAP',
      loaiNhan: 'Hỏi đáp kỹ thuật',
      id: 'r1',
      so: 'HOI-0001',
      tieuDe: 'Xác nhận cao độ bệ trụ (giả lập)',
      duAnId: 'p1',
      duAnMa: 'DA-GL-01',
      duAnTen: 'Cầu vượt giả lập',
      trangThai: 'CHO_TRA_LOI',
      trangThaiNhan: 'Chờ trả lời',
      mucDo: null,
      donViChiuTrachNhiem: 'Tư vấn giám sát A (giả lập)',
      hangMucLyTrinh: 'Km2+400',
      han: '2026-12-08',
      soNgayQuaHan: 2,
      duongDan: 'du-an/p1/hien-truong/hoi-dap/r1',
    },
  ],
  xuHuongTuan: [
    {
      maTuan: '2026-W49',
      nhan: '30/11',
      tuNgay: '2026-11-30',
      denNgay: '2026-12-06',
      moMoi: 4,
      daDong: 1,
      tonDongCuoiTuan: 6,
      tonTaiMoMoi: 2,
      hoiDapMoMoi: 1,
      deTrinhMoMoi: 1,
      tonTaiDaDong: 1,
      hoiDapDaDong: 0,
      deTrinhDaDong: 0,
    },
    {
      maTuan: '2026-W50',
      nhan: '07/12',
      tuNgay: '2026-12-07',
      denNgay: '2026-12-13',
      moMoi: 2,
      daDong: 2,
      tonDongCuoiTuan: 6,
      tonTaiMoMoi: 0,
      hoiDapMoMoi: 1,
      deTrinhMoMoi: 1,
      tonTaiDaDong: 0,
      hoiDapDaDong: 1,
      deTrinhDaDong: 1,
    },
  ],
  theoDuAn: [
    { duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu vượt giả lập', tonTaiMo: 2, hoiDapMo: 2, deTrinhMo: 2, dangMo: 6, quaHan: 3, daXong: 3, tong: 9 },
  ],
};

describe('VC-5: định tuyến, menu và hàm ánh xạ hiển thị', () => {
  it('phân tích đường dẫn bang-dieu-hanh-ky-thuat, hiện trong menu người nội bộ và ẩn với tài khoản ngoài', () => {
    expect(parseRoute('#/bang-dieu-hanh-ky-thuat')).toEqual({ page: 'bang-dieu-hanh-ky-thuat', projectId: null });
    expect(parseRoute('#/bang-dieu-hanh-ky-thuat/p1')).toEqual({ page: 'bang-dieu-hanh-ky-thuat', projectId: 'p1' });
    expect(projectOfRoute(parseRoute('#/bang-dieu-hanh-ky-thuat/p1'))).toBe('p1');
    expect(projectOfRoute(parseRoute('#/bang-dieu-hanh-ky-thuat'))).toBeNull();

    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'dieu-hanh-ky-thuat')!;
    expect(item.label).toBe('Điều hành kỹ thuật');
    expect(item.path(null)).toBe('bang-dieu-hanh-ky-thuat');
    expect(item.externalRoles).toBeUndefined();

    const internal = { vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    const external = { taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] };
    expect(visibleMenu(internal).flatMap((g) => g.items).some((i) => i.id === 'dieu-hanh-ky-thuat')).toBe(true);
    expect(visibleMenu(external).flatMap((g) => g.items).some((i) => i.id === 'dieu-hanh-ky-thuat')).toBe(false);
  });

  it('tạo đường dẫn truy vấn và ánh xạ dữ liệu biểu đồ đúng số máy chủ trả', () => {
    expect(technicalDashboardPath('', '8')).toBe('/bang-dieu-hanh-ky-thuat?soTuan=8');
    expect(technicalDashboardPath('p1', '12')).toBe('/bang-dieu-hanh-ky-thuat?duAnId=p1&soTuan=12');
    expect(statusSegments(SAMPLE_BOARD.theoTrangThai.hoiDap)).toHaveLength(3); // bỏ HUY có soLuong=0
    expect(unitBarItems(SAMPLE_BOARD.theoDonVi)[0]).toMatchObject({ label: 'Tư vấn giám sát A (giả lập)', value: 4, color: 'loi' });
    expect(locationBarItems(SAMPLE_BOARD.theoHangMucLyTrinh)[0]).toMatchObject({ label: 'T2 — Trụ T2', value: 2, color: 'cho' });
    const trend = weeklyTrendSeries(SAMPLE_BOARD.xuHuongTuan);
    expect(trend.categories).toEqual(['30/11', '07/12']);
    expect(trend.series.map((s) => s.key)).toEqual(['mo-moi', 'da-dong', 'ton-dong']);
  });
});

describe('VC-5: màn hình Bảng điều hành hồ sơ kỹ thuật', () => {
  it('hiển thị 4 chỉ số chính, danh sách phiếu quá hạn có liên kết gốc, đơn vị, hạng mục/lý trình, xu hướng tuần và lọc lại theo dự án/số tuần', async () => {
    const server = mockServer({
      '/api/du-an': [
        { id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt giả lập' },
        { id: 'p2', code: 'DA-GL-02', name: 'Đường dẫn giả lập' },
      ],
      '/api/bang-dieu-hanh-ky-thuat': SAMPLE_BOARD,
    });

    render(<TechnicalDashboardPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Bảng điều hành hồ sơ kỹ thuật' })).toBeInTheDocument();
    const headline = screen.getByRole('group', { name: 'Chỉ số chính hồ sơ kỹ thuật' });
    expect(headline).toHaveTextContent('Đang mở');
    expect(headline).toHaveTextContent('Quá hạn');
    expect(headline).toHaveTextContent('Tồn tại nghiêm trọng đang mở');
    expect(headline).toHaveTextContent('Đã hoàn tất');

    const overdueTable = screen.getByRole('table', { name: 'Danh sách phiếu quá hạn' });
    expect(within(overdueTable).getByRole('link', { name: 'DT-0001' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/de-trinh/dt1');
    expect(within(overdueTable).getByRole('link', { name: 'TT-0001' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/ton-tai/t1');
    expect(within(overdueTable).getByRole('link', { name: 'HOI-0001' })).toHaveAttribute('href', '#/du-an/p1/hien-truong/hoi-dap/r1');
    expect(within(overdueTable).getByText('Quá hạn 5 ngày')).toBeInTheDocument();

    const unitTable = screen.getByRole('table', { name: 'Bảng hồ sơ kỹ thuật theo đơn vị chịu trách nhiệm' });
    expect(within(unitTable).getByText('Tư vấn giám sát A (giả lập)')).toBeInTheDocument();
    expect(within(unitTable).getByText('Tổ bê tông 1 (giả lập)')).toBeInTheDocument();

    const locTable = screen.getByRole('table', { name: 'Bảng hồ sơ kỹ thuật theo hạng mục hoặc lý trình' });
    expect(within(locTable).getByText('T2 — Trụ T2')).toBeInTheDocument();
    expect(within(locTable).getByText('Km1+200 – Km1+350')).toBeInTheDocument();
    expect(within(locTable).getAllByText('Km2+400').length).toBeGreaterThan(0);

    // Đổi bộ lọc dự án và khoảng xu hướng gọi lại đúng đường dẫn máy chủ
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/bang-dieu-hanh-ky-thuat?duAnId=p1&soTuan=8')).toBe(true));

    fireEvent.change(screen.getByLabelText('Khoảng xu hướng'), { target: { value: '12' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/bang-dieu-hanh-ky-thuat?duAnId=p1&soTuan=12')).toBe(true));
  });

  it('trạng thái trống khi chưa có phiếu quá hạn; trang Đề trình, tồn tại hiện nút mở bảng điều hành cho người nội bộ và ẩn với tài khoản ngoài', async () => {
    mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt giả lập' }],
      '/api/bang-dieu-hanh-ky-thuat': {
        ...SAMPLE_BOARD,
        tongHop: {
          ...SAMPLE_BOARD.tongHop,
          tongQuaHan: 0,
          tongDangMo: 0,
          tonTai: { ...SAMPLE_BOARD.tongHop.tonTai, quaHan: 0, dangMo: 0, nghiemTrongDangMo: 0 },
          hoiDap: { ...SAMPLE_BOARD.tongHop.hoiDap, quaHan: 0, dangMo: 0 },
          deTrinh: { ...SAMPLE_BOARD.tongHop.deTrinh, quaHan: 0, dangMo: 0 },
        },
        quaHan: [],
        theoDonVi: [],
        theoHangMucLyTrinh: [],
        theoDuAn: [],
      },
    });
    const first = render(<TechnicalDashboardPage initialProjectId="p1" />);
    expect(await screen.findByText('Không có hồ sơ kỹ thuật quá hạn.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở Đề trình, tồn tại' })).toHaveAttribute('href', '#/du-an/p1/hien-truong');
    first.unmount();

    mockServer({
      '/api/toi': { id: 'u1', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] },
      '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu vượt giả lập' },
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt giả lập' }],
      '/api/du-an/p1/ton-tai': [],
      '/api/du-an/p1/trang-thai-ben': { loai: 'TON_TAI', muc: [] },
    });
    const internalView = render(<FieldworkProjectPage projectId="p1" tab="ton-tai" itemId={null} external={false} />);
    expect(await screen.findByRole('link', { name: 'Bảng điều hành kỹ thuật' })).toHaveAttribute('href', '#/bang-dieu-hanh-ky-thuat/p1');
    internalView.unmount();

    render(<FieldworkProjectPage projectId="p1" tab="ton-tai" itemId={null} external={true} />);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: 'Bảng điều hành kỹ thuật' })).toBeNull();
  });
});
