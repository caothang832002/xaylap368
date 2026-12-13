// GD-7 (docs/60 mục 15; docs/46 TQ-1; docs/58 mục D): kiểm thử áp Giao diện 2.0 vào Tổng quan lãnh đạo —
// hàng thẻ chỉ số (biểu tượng tròn, xu hướng theo nghĩa, bấm mở nguồn), phễu cơ hội dự thầu → nộp → trúng → ký,
// đường giá trị thực hiện và tiền thu theo tháng, vành khuyên dự án theo trạng thái, cột ngang công nợ theo chủ đầu tư,
// bảng dự án cập nhật gần đây, danh sách việc sắp đến hạn; chỉ dùng API đọc đã có, không đổi cách tính số.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { BidSummary } from '../../app/web/src/bidding/model';
import {
  buildBidFunnelStages,
  buildDueTaskItems,
  buildInvestorDebtBars,
  buildMonthlyCashTrend,
  buildMonthlyTrendChart,
  buildProjectStatusDonut,
  buildRecentProjects,
  type CompanyDebtReport,
  type CompanyOutputPlanReport,
  type ProjectListItem,
} from '../../app/web/src/overview/dashboard-v2';
import type { Overview, OverviewProject } from '../../app/web/src/overview/model';
import type { OverviewSupplement } from '../../app/web/src/overview/supplement-view';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import type { Board as ReminderBoard } from '../../app/web/src/reminders/model';
import { mockServer } from './helpers';

const uiCss = readFileSync(join(process.cwd(), 'app/web/src/components/ui/ui.css'), 'utf8');

const BASE_NUMBERS = {
  giaTriHopDong368: '40000000000',
  daNghiemThu368: '18000000000',
  daXuatHoaDon368: '15000000000',
  daThu368: '12000000000',
  conPhaiThu368: '3000000000',
  phaiThuQuaHan368: '1200000000',
  conPhaiTra: '800000000',
  phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '2000000000',
  tamUngGiaoChuaThuHoi: '300000000',
  baoLanhSapHetHan: 1,
  baoLanhQuaHan: 0,
  nhatKyChoXacNhan: 1,
  nhatKyQuaHanXacNhan: 0,
  vuotDinhMucCanhBao: 1,
  vuotDinhMucCanDuyet: 0,
  phatSinhChoChapThuan: '500000000',
  soPhatSinhChoChapThuan: 1,
  giaHanChoChapThuan: 0,
  soNgayGiaHanChoChapThuan: 0,
  mocQuaHan: 0,
};

const P1: OverviewProject = {
  duAnId: 'p1',
  ma: 'DA-GL-01',
  ten: 'Cầu vượt sông giả lập',
  coLienDanh: true,
  soHopDongGiaoThauBiChe: 0,
  ...BASE_NUMBERS,
  tienDoThucTePhanVan: 6500,
  tienDoKeHoachPhanVan: 6000,
  tienDoChenhLechPhanVan: 500,
  tienDoSoViecCham: 0,
};

const P2: OverviewProject = {
  duAnId: 'p2',
  ma: 'DA-GL-02',
  ten: 'Đường nối KCN giả lập',
  coLienDanh: false,
  soHopDongGiaoThauBiChe: 0,
  ...BASE_NUMBERS,
  giaTriHopDong368: '25000000000',
  phaiThuQuaHan368: '0',
  tienDoThucTePhanVan: 3000,
  tienDoKeHoachPhanVan: 4500,
  tienDoChenhLechPhanVan: -1500,
  tienDoSoViecCham: 2,
};

const OVERVIEW: Overview = {
  ngay: '2026-12-03T00:00:00.000Z',
  mocNhacBaoLanhNgay: [30, 15, 7],
  nhatKyChoXacNhanNgay: 3,
  duAn: [P1, P2],
  tong: {
    ...BASE_NUMBERS,
    giaTriHopDong368: '65000000000',
    daThu368: '20000000000',
    soDuAnKhongCong: {},
  },
  ghiChu: ['Số liệu giả lập tổng quan.'],
};

const SUPPLEMENT: OverviewSupplement = {
  ngay: '2026-12-03T00:00:00.000Z',
  soNgay: 7,
  thang: '2026-12',
  cauHinh: { coDangDung: [{ ma: 'noPhaiThuQuaHan', ten: 'Nợ phải thu quá hạn' }], nguongThieuNhatKy: 2 },
  oSo: {
    phatSinh: '500000000',
    sanLuongThucHienThang: '4200000000',
    sanLuongNghiemThuThang: '3600000000',
    tyLeDeNghiTrenSanLuong: { tuSo: '15000000000', mauSo: '18000000000', tyLePhanVan: 8333, nhan: null },
    soDuAnChamTienDo: 1,
    soDuAnRuiRo: 1,
  },
  nhatKy: {
    tuNgay: '2026-11-27',
    denNgay: '2026-12-03',
    duAn: [
      {
        duAnId: 'p1',
        ma: 'DA-GL-01',
        ten: 'Cầu vượt sông giả lập',
        canhBao: false,
        soNgayThieuLienTiep: 0,
        o: [
          { ngay: '2026-12-01', trangThai: 'DA_XAC_NHAN' },
          { ngay: '2026-12-02', trangThai: 'KHONG_CO' },
        ],
      },
      {
        duAnId: 'p2',
        ma: 'DA-GL-02',
        ten: 'Đường nối KCN giả lập',
        canhBao: false,
        soNgayThieuLienTiep: 0,
        o: [
          { ngay: '2026-12-01', trangThai: 'DA_XAC_NHAN' },
          { ngay: '2026-12-03', trangThai: 'CHO_XAC_NHAN' },
        ],
      },
    ],
  },
  chuY: [],
  xepHang: { giaTriHopDong: [], phatSinh: [], phaiThu: [] },
  tyLeDeNghi: { yNghia: 'Dưới 100% là còn khối lượng đã nghiệm thu chưa đề nghị thanh toán.', thuocDo: 'nghiệm thu đã chấp nhận' },
  dongTien: {
    thucTe: [
      { thang: '2026-10', thu: '2000000000', chi: '1500000000', thuan: '500000000', luyKe: '500000000' },
      { thang: '2026-11', thu: '2500000000', chi: '1800000000', thuan: '700000000', luyKe: '1200000000' },
      { thang: '2026-12', thu: '3000000000', chi: '1900000000', thuan: '1100000000', luyKe: '2300000000' },
    ],
    duBao: [{ thang: '2027-01', thu: '1000000000', chi: '500000000', thuan: '500000000', luyKe: '2800000000' }],
  },
  chuoiGiaTri: {
    thu: [{ ma: 'GIA_TRI_HOP_DONG', ten: 'Giá trị hợp đồng hiện hành', soTien: '65000000000' }],
    tamUngChuaThuHoi: '2000000000',
    chi: { thauPhu: [], nhaCungCap: [] },
    phaiThu: { quaHan: '1200000000', trongHan: '1800000000' },
    phaiTra: { quaHan: '0', trongHan: '800000000' },
  },
  duLieuChiPhi: {
    duAn: [],
    tong: { laiGop: '900000000', chuaGom: 0, ghiChu: null },
  },
};

const PHASES = [
  { ma: 'CHUAN_BI', ten: 'Chuẩn bị' },
  { ma: 'THI_CONG', ten: 'Thi công' },
  { ma: 'BAO_HANH', ten: 'Bảo hành' },
];

const PROJECTS: ProjectListItem[] = [
  { id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt sông giả lập', phaseCode: 'THI_CONG', createdAt: '2026-01-10T00:00:00.000Z', investor: { id: 'cdt1', name: 'Ban QLDA Giao thông tỉnh A' } },
  { id: 'p2', code: 'DA-GL-02', name: 'Đường nối KCN giả lập', phaseCode: 'CHUAN_BI', createdAt: '2026-06-15T00:00:00.000Z', investor: { id: 'cdt2', name: 'Tổng công ty Hạ tầng B' } },
];

const BIDS: BidSummary[] = [
  { id: 'b1', ma: 'DT-01', tenGoiThau: 'Cầu vượt số 1', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '100000000000', hanNop: '2026-12-20T00:00:00.000Z', ngayDongThau: '2026-12-20', trangThai: 'THEO_DOI', tenTrangThai: 'Đang theo dõi', giaTrung: null, duAnId: null },
  { id: 'b2', ma: 'DT-02', tenGoiThau: 'Đường tỉnh 2', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '80000000000', hanNop: '2026-11-15T00:00:00.000Z', ngayDongThau: '2026-11-15', trangThai: 'DA_NOP', tenTrangThai: 'Đã nộp', giaTrung: null, duAnId: null },
  { id: 'b3', ma: 'DT-03', tenGoiThau: 'Nút giao 3', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '60000000000', hanNop: '2026-10-10T00:00:00.000Z', ngayDongThau: '2026-10-10', trangThai: 'TRUNG', tenTrangThai: 'Trúng thầu', giaTrung: '58000000000', duAnId: null },
  { id: 'b4', ma: 'DT-04', tenGoiThau: 'Cầu vượt sông giả lập', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '42000000000', hanNop: '2026-08-01T00:00:00.000Z', ngayDongThau: '2026-08-01', trangThai: 'TRUNG', tenTrangThai: 'Trúng thầu', giaTrung: '40000000000', duAnId: 'p1' },
  { id: 'b5', ma: 'DT-05', tenGoiThau: 'Gói đã hủy', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '99000000000', hanNop: '2026-07-01T00:00:00.000Z', ngayDongThau: '2026-07-01', trangThai: 'HUY', tenTrangThai: 'Hủy', giaTrung: null, duAnId: null },
];

const DEBT_REPORT: CompanyDebtReport = {
  ngay: '2026-12-03T00:00:00.000Z',
  dong: [
    { hopDongId: 'hd1', soHopDong: 'HĐ-01', duAnId: 'p1', loaiCongNo: 'PHAI_THU', doiTac: 'Ban QLDA Giao thông tỉnh A', laLienDanh: true, conLai368: '2400000000', quaHan368: '1200000000' },
    { hopDongId: 'hd2', soHopDong: 'HĐ-02', duAnId: 'p2', loaiCongNo: 'PHAI_THU', doiTac: 'Tổng công ty Hạ tầng B', laLienDanh: false, conLai368: '600000000', quaHan368: '0' },
    { hopDongId: 'hd3', soHopDong: 'HĐ-TP-01', duAnId: 'p1', loaiCongNo: 'PHAI_TRA', doiTac: 'Thầu phụ C', laLienDanh: false, conLai368: '800000000', quaHan368: '0' },
  ],
};

const OUTPUT_PLAN: CompanyOutputPlanReport = {
  nam: 2026,
  thang: [
    { thang: 10, keHoach368: '3500000000', mucTieu: null, chenhLech: null },
    { thang: 11, keHoach368: '4000000000', mucTieu: null, chenhLech: null },
    { thang: 12, keHoach368: '4500000000', mucTieu: null, chenhLech: null },
  ],
};

const REMINDERS: ReminderBoard = {
  mocNgay: [30, 15, 7],
  muc: [
    { loai: 'BAO_LANH', id: 'bl1', duAnId: 'p1', moTa: 'Bảo lãnh thực hiện HĐ-01 hết hạn', hetHan: '2026-12-03', muc: { kind: 'MOC', moc: 7, daysLeft: 0 } },
    { loai: 'THANH_TOAN', id: 'tt1', duAnId: 'p2', moTa: 'Hạn thanh toán kỳ 2 dự án DA-GL-02', hetHan: '2026-12-04', muc: { kind: 'MOC', moc: 7, daysLeft: 1 } },
    { loai: 'NHAT_KY', id: 'nk1', duAnId: 'p1', moTa: 'Nhật ký ngày 01/12 chờ xác nhận quá hạn', hetHan: '2026-12-01', muc: { kind: 'QUA_HAN', daysLeft: -2 } },
  ],
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GD-7: hàm thuần cho các khối Tổng quan lãnh đạo 2.0', () => {
  it('tính xu hướng tháng bằng số nguyên đồng với màu theo nghĩa (thu tăng = xanh, chi tăng = đỏ)', () => {
    const thuTrend = buildMonthlyCashTrend(SUPPLEMENT.dongTien!.thucTe, 'thu');
    expect(thuTrend).toEqual({ direction: 'up', text: '+20% so tháng 11/26', polarity: 'higherIsBetter' });

    const chiTrend = buildMonthlyCashTrend(SUPPLEMENT.dongTien!.thucTe, 'chi');
    expect(chiTrend).toEqual({ direction: 'up', text: '+5,6% so tháng 11/26', polarity: 'lowerIsBetter' });

    const flat = buildMonthlyCashTrend(
      [
        { thang: '2026-11', thu: '100', chi: '50', thuan: '50', luyKe: '50' },
        { thang: '2026-12', thu: '100', chi: '50', thuan: '50', luyKe: '100' },
      ],
      'thu',
    );
    expect(flat?.direction).toBe('flat');
    expect(buildMonthlyCashTrend([SUPPLEMENT.dongTien!.thucTe[0]!], 'thu')).toBeUndefined();
  });

  it('xây phễu cơ hội dự thầu → nộp → trúng → chuyển dự án (bỏ gói hủy, cộng tiền BigInt)', () => {
    const stages = buildBidFunnelStages(BIDS);
    expect(stages.map((s) => [s.key, s.value, s.amount])).toEqual([
      ['co-hoi', 4, '278000000000'],
      ['da-nop', 3, '178000000000'],
      ['trung', 2, '98000000000'],
      ['da-ky', 1, '40000000000'],
    ]);
    expect(stages[3]?.href).toBe('#/du-an/p1');
    expect(buildBidFunnelStages([BIDS[4]!])).toEqual([]);
  });

  it('nhóm công nợ phải thu theo chủ đầu tư bằng BigInt, tô đỏ chủ đầu tư có quá hạn và bỏ phải trả thầu phụ', () => {
    const bars = buildInvestorDebtBars(DEBT_REPORT, null);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toMatchObject({
      label: 'Ban QLDA Giao thông tỉnh A',
      value: '2400000000',
      color: 'loi',
      href: '#/du-an/p1/dong-tien/cong-no',
    });
    expect(bars[0]?.sublabel).toContain('Quá hạn');
    expect(bars[1]).toMatchObject({
      label: 'Tổng công ty Hạ tầng B',
      value: '600000000',
      color: 'chinh',
      href: '#/du-an/p2/dong-tien/cong-no',
    });

    // Lọc theo giai đoạn chỉ giữ dự án thuộc tập cho phép.
    const filtered = buildInvestorDebtBars(DEBT_REPORT, new Set(['p2']));
    expect(filtered.map((b) => b.label)).toEqual(['Tổng công ty Hạ tầng B']);
  });

  it('xây vành khuyên dự án theo giai đoạn cấu hình, hoặc theo tình trạng khi chưa phân giai đoạn', () => {
    const byPhase = buildProjectStatusDonut([P1, P2], PROJECTS, PHASES);
    expect(byPhase.mode).toBe('giai-doan');
    expect(byPhase.segments.map((s) => [s.key, s.label, s.value])).toEqual([
      ['CHUAN_BI', 'Chuẩn bị', 1],
      ['THI_CONG', 'Thi công', 1],
    ]);

    const byHealth = buildProjectStatusDonut([P1, P2], null, PHASES);
    expect(byHealth.mode).toBe('tinh-trang');
    expect(byHealth.segments.map((s) => [s.key, s.value])).toEqual([
      ['cham-tien-do', 1],
      ['can-chu-y', 1],
    ]);
  });

  it('sắp bảng dự án cập nhật gần đây theo ngày nhật ký mới nhất và sắp việc sắp đến hạn ưu tiên quá hạn trước', () => {
    const recent = buildRecentProjects([P1, P2], PROJECTS, SUPPLEMENT.nhatKy.duAn, PHASES);
    expect(recent.map((r) => [r.ma, r.nhatKyNgay])).toEqual([
      ['DA-GL-02', '2026-12-03'],
      ['DA-GL-01', '2026-12-01'],
    ]);

    const due = buildDueTaskItems(REMINDERS, [P1, P2], null, new Set());
    expect(due.map((d) => [d.title, d.dueDate, d.href])).toEqual([
      ['Nhật ký ngày 01/12 chờ xác nhận quá hạn', '2026-12-01', '#/nhat-ky/nk1'],
      ['Bảo lãnh thực hiện HĐ-01 hết hạn', '2026-12-03', '#/bao-lanh'],
      ['Hạn thanh toán kỳ 2 dự án DA-GL-02', '2026-12-04', '#/du-an/p2/dong-tien/cong-no'],
    ]);
  });

  it('xây biểu đồ đường tháng từ dòng tiền thực tế + kế hoạch sản lượng; trả null khi không có quyền dòng tiền', () => {
    const chart = buildMonthlyTrendChart(SUPPLEMENT, OUTPUT_PLAN, null);
    expect(chart?.categories).toEqual(['10/26', '11/26', '12/26']);
    expect(chart?.hasOutputPlan).toBe(true);
    expect(chart?.series.map((s) => s.key)).toEqual(['ke-hoach-san-luong', 'tien-thu', 'tien-chi']);
    expect(buildMonthlyTrendChart({ ...SUPPLEMENT, dongTien: null }, OUTPUT_PLAN, null)).toBeNull();
  });
});

describe('GD-7: màn hình Tổng quan lãnh đạo 2.0 đủ 7 khối và tôn trọng quyền', () => {
  function setupFullServer(extra: Record<string, unknown> = {}) {
    return mockServer({
      '/api/cau-hinh-khoi-tao-du-an': { danhMuc: { giaiDoan: PHASES } },
      '/api/tong-quan': OVERVIEW,
      '/api/tong-quan/bo-sung': SUPPLEMENT,
      '/api/dau-thau/co-hoi': BIDS,
      '/api/du-an': PROJECTS,
      '/api/cong-no': DEBT_REPORT,
      '/api/nhac-han': REMINDERS,
      '/api/san-luong/cong-ty': OUTPUT_PLAN,
      '/api/chi-tieu/ky-nay': { ngay: '2026-12-03', duAn: [] },
      ...extra,
    });
  }

  it('hiển thị đầy đủ hàng thẻ chỉ số có xu hướng và liên kết nguồn, 4 biểu đồ 2.0, bảng dự án gần đây và việc sắp đến hạn; chỉ gọi API đọc', async () => {
    const server = setupFullServer();
    render(<OverviewPage tab="tien" />);

    // 1. Hàng thẻ chỉ số 2.0: có xu hướng (màu xanh đạt vì thu tiền tăng) và bấm mở nguồn. Issue #52 mục 05b: bảng mở rộng so cùng kỳ
    // với thẻ đầu trang — hai tháng đã trọn (11/26 so 10/26: 2,5 tỷ / 2 tỷ = +25%), bỏ tháng 12 đang chạy dở.
    expect(await screen.findAllByText('Tháng 11/26: +25% so tháng 10/26')).toHaveLength(2);
    const daThuCard = screen.getByText('Đã thu', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;
    expect(daThuCard.tagName.toLowerCase()).toBe('a');
    expect(daThuCard).toHaveAttribute('href', '#/du-an');
    expect(daThuCard.querySelector('.ui-so-lieu-xu-huong')).toHaveClass('ui-so-lieu-xu-huong-dat');

    // 2. Đường giá trị thực hiện / kế hoạch và tiền thu theo tháng (AreaLineChart).
    const lineCard = screen.getByRole('heading', { name: 'Giá trị thực hiện và tiền thu theo tháng' }).closest('section')!;
    expect(within(lineCard).getByRole('img', { name: 'Giá trị thực hiện và tiền thu theo tháng' })).toBeInTheDocument();
    expect(within(lineCard).getByText('4.200.000.000 đ')).toBeInTheDocument();

    // 3. Vành khuyên dự án theo trạng thái (DonutChart).
    const donutSvg = screen.getByRole('img', { name: 'Dự án theo trạng thái' });
    expect(donutSvg).toHaveTextContent('2 dự án');

    // 4. Phễu cơ hội dự thầu → nộp → trúng → ký (FunnelChart).
    const funnelSvg = await screen.findByRole('img', { name: 'Phễu cơ hội dự thầu' });
    expect(funnelSvg.querySelectorAll('polygon')).toHaveLength(4);
    expect(within(funnelSvg).getByText('278 tỷ')).toBeInTheDocument();

    // 5. Cột ngang công nợ phải thu theo chủ đầu tư (HorizontalBarChart).
    const debtSvg = await screen.findByRole('img', { name: 'Công nợ phải thu theo chủ đầu tư' });
    expect(within(debtSvg).getByRole('link', { name: 'Ban QLDA Giao thông tỉnh A: 2.400.000.000 đ' })).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no');

    // 6. Bảng dự án cập nhật gần đây.
    const recentTable = screen.getByRole('table', { name: 'Dự án cập nhật gần đây' });
    const recentRows = within(recentTable).getAllByRole('row').slice(1);
    expect(recentRows[0]).toHaveTextContent('DA-GL-02');
    expect(recentRows[0]).toHaveTextContent('Chờ xác nhận');
    expect(recentRows[1]).toHaveTextContent('DA-GL-01');

    // 7. Danh sách việc sắp đến hạn: Quá hạn đỏ, Hôm nay đỏ, Ngày mai cam, đánh dấu rà soát gạch ngang (chỉ cục bộ).
    const dueList = await screen.findByRole('list', { name: 'Việc sắp đến hạn trên tổng quan' });
    const dueItems = within(dueList).getAllByRole('listitem');
    expect(dueItems).toHaveLength(3);
    expect(within(dueItems[0]).getByText('Quá hạn 2 ngày')).toHaveClass('ui-nhan-loi');
    expect(within(dueItems[1]).getByText('Hôm nay')).toHaveClass('ui-nhan-loi');
    expect(within(dueItems[2]).getByText('Ngày mai')).toHaveClass('ui-nhan-cho');

    const todayCheckbox = within(dueItems[1]).getByRole('checkbox');
    fireEvent.click(todayCheckbox);
    expect(dueItems[1]).toHaveClass('ui-viec-han-xong');

    // Không gọi bất kỳ API ghi nào (POST/PUT/PATCH/DELETE).
    expect(server.calls.every((call) => call.method === 'GET')).toBe(true);
  });

  it('người không có quyền xem đấu thầu, công nợ, dòng tiền thấy "không được xem" thay vì số 0 và không báo lỗi đỏ', async () => {
    setupFullServer({
      '/api/tong-quan/bo-sung': { ...SUPPLEMENT, dongTien: null },
      '/api/dau-thau/co-hoi': () => ({ status: 403, body: { message: 'Không có quyền đấu thầu.' } }),
      '/api/cong-no': () => ({ status: 403, body: { message: 'Không có quyền công nợ.' } }),
    });
    render(<OverviewPage tab="tien" />);

    await waitFor(() => {
      const funnelCard = screen.getByRole('heading', { name: 'Phễu cơ hội dự thầu' }).closest('section')!;
      expect(funnelCard).toHaveTextContent('không được xem');
      const debtCard = screen.getByRole('heading', { name: 'Công nợ phải thu theo chủ đầu tư' }).closest('section')!;
      expect(debtCard).toHaveTextContent('không được xem');
      const lineCard = screen.getByRole('heading', { name: 'Giá trị thực hiện và tiền thu theo tháng' }).closest('section')!;
      expect(lineCard).toHaveTextContent('không được xem');
    });

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('kiểu dáng GD-7 trong ui.css chỉ dùng biến chủ đề và xếp một cột trên màn hình nhỏ', () => {
    const section = uiCss.slice(uiCss.indexOf('/* ------------------------------------------------------------ GD-7:'));
    expect(section.length).toBeGreaterThan(150);
    expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(section).not.toMatch(/\brgba?\(/i);
    expect(section).toMatch(/@media\s*\(max-width:\s*960px\)[\s\S]*\.ui-tq-luoi-2[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });
});
