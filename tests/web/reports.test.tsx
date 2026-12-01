// M25-5 (docs/58 mục B.7; phần giao diện B.9 số 2, 3, 4, 5, 7):
// Màn hình mục menu "Báo cáo" (nhóm, tìm, tham số, DataTable có dòng cộng, ô bấm mở Dialog chứng từ nguồn,
// xuất Excel, lưu bản này; điện thoại dạng thẻ kèm gợi ý xem trên máy tính với báo cáo > 6 cột)
// và trang Ghép nhận – giao trong mục Hợp đồng (bảng hai cột, gợi ý không tự lưu, xác nhận, chế độ chờ M25-3).

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { externalPageAllowed } from '../../app/web/src/external/model';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { ContractPage } from '../../app/web/src/pages/ContractPage';
import { ReportsPage } from '../../app/web/src/pages/ReportsPage';
import { SubcontractMappingPage } from '../../app/web/src/pages/SubcontractMappingPage';
import {
  buildReportQuery,
  defaultReportParams,
  filterCatalogReports,
  formatReportCell,
  groupReportRows,
  isWideReport,
  isoWeekOfDate,
  parseConversionFactor,
  suggestLineMappings,
  validateReportParams,
  type ReportCatalogItem,
  type ReportCatalogView,
  type ReportRunOutput,
} from '../../app/web/src/reports/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const STOCK_REPORT: ReportCatalogItem = {
  ma: 'TON_KHO_KY',
  ten: 'Tồn kho trong kỳ',
  nhom: 'VAT_TU',
  tenNhom: 'Vật tư',
  moTa: 'Tổng hợp tồn đầu, nhập, xuất, tồn cuối theo kho và vật tư.',
  cachTinh: 'Tính trực tiếp từ sổ kho đã ghi sổ (M9-1). Giá trị chỉ hiện với KHO_XEM_GIA.',
  thamSo: [
    { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false },
    { ma: 'khoId', ten: 'Kho', loai: 'kho', batBuoc: false },
    { ma: 'vatTuId', ten: 'Vật tư', loai: 'vatTu', batBuoc: false },
    { ma: 'tuNgay', ten: 'Từ ngày', loai: 'ngay', batBuoc: true },
    { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: true },
  ],
  quyenCan: ['KHO_XEM'],
  coDuLieuNhayCam: true,
  nhomNhayCam: 'DON_GIA',
};

const WEEKLY_REPORT: ReportCatalogItem = {
  ma: 'TUAN_DU_AN',
  ten: 'Báo cáo tuần của dự án',
  nhom: 'TIEN_DO',
  tenNhom: 'Tiến độ',
  moTa: 'Tổng hợp thi công tuần của dự án gồm 9 khối.',
  cachTinh: 'Lấy từ nhật ký đã xác nhận, tiến độ, nghiệm thu, tồn tại, kho (PL-71 CHUA-DOI-CHIEU).',
  thamSo: [
    { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: true },
    { ma: 'tuan', ten: 'Tuần', loai: 'tuan', batBuoc: false },
  ],
  quyenCan: ['DU_AN_XEM'],
  coDuLieuNhayCam: true,
  nhomNhayCam: 'DON_GIA',
};

const CATALOG: ReportCatalogView = {
  nhom: [
    { ma: 'TIEN_DO', ten: 'Tiến độ', thuTu: 1, soBaoCao: 1 },
    { ma: 'KHOI_LUONG_SAN_LUONG', ten: 'Khối lượng – sản lượng', thuTu: 2, soBaoCao: 0 },
    { ma: 'VAT_TU', ten: 'Vật tư', thuTu: 3, soBaoCao: 1 },
    { ma: 'NHAN_CONG_MAY', ten: 'Nhân công – máy', thuTu: 4, soBaoCao: 0 },
    { ma: 'TIEN', ten: 'Tiền', thuTu: 5, soBaoCao: 0 },
    { ma: 'DE_XUAT_MUA_SAM', ten: 'Đề xuất – mua sắm', thuTu: 6, soBaoCao: 0 },
  ],
  baoCao: [WEEKLY_REPORT, STOCK_REPORT],
};

const STOCK_RUN_WITH_PRICE: ReportRunOutput = {
  maBaoCao: 'TON_KHO_KY',
  tenBaoCao: 'Tồn kho trong kỳ',
  nhom: 'VAT_TU',
  tenNhom: 'Vật tư',
  cachTinh: STOCK_REPORT.cachTinh,
  thamSo: { tuNgay: '2026-11-01', denNgay: '2026-11-30' },
  nhanThamSo: 'Kỳ 01/11/2026 – 30/11/2026; Kho KHO-01 – Kho cầu giả lập',
  projectId: 'p1',
  chayLuc: '2026-11-30T10:00:00.000Z',
  nguoiChay: { id: 'u1', tenDangNhap: 'ketoan', hoTen: 'Kế toán giả lập' },
  cot: [
    { ma: 'maKho', ten: 'Mã kho', kieu: 'chu', doRong: 14 },
    { ma: 'tenKho', ten: 'Tên kho', kieu: 'chu', doRong: 24 },
    { ma: 'maVatTu', ten: 'Mã vật tư', kieu: 'chu', doRong: 14 },
    { ma: 'tenVatTu', ten: 'Tên vật tư', kieu: 'chu', doRong: 34 },
    { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 10 },
    { ma: 'nhapSoLuong', ten: 'Nhập (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 14 },
    { ma: 'nhapGiaTri', ten: 'Nhập (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
    { ma: 'tonCuoiSoLuong', ten: 'Tồn cuối (SL)', kieu: 'khoiLuong', coNguon: true, doRong: 15 },
    { ma: 'tonCuoiGiaTri', ten: 'Tồn cuối (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 18 },
  ],
  daCheCot: false,
  quyenCotDaMo: ['KHO_XEM_GIA'],
  dong: [
    {
      key: 'w1:m1',
      nhom: 'KHO-01 – Kho cầu giả lập',
      o: {
        maKho: 'KHO-01',
        tenKho: 'Kho cầu giả lập',
        maVatTu: 'THEP-D16',
        tenVatTu: 'Thép D16 giả lập',
        donVi: 'kg',
        nhapSoLuong: '1000.0000',
        nhapGiaTri: '16500000',
        tonCuoiSoLuong: '800.0000',
        tonCuoiGiaTri: '13200000',
      },
      nguon: {
        nhapSoLuong: {
          dongKey: 'w1:m1',
          cot: 'nhapSoLuong',
          duongDanApi: '/bao-cao/TON_KHO_KY/nguon?tuNgay=2026-11-01&denNgay=2026-11-30&dongKey=w1%3Am1&cot=nhapSoLuong',
        },
        tonCuoiGiaTri: {
          dongKey: 'w1:m1',
          cot: 'tonCuoiGiaTri',
          duongDanApi: '/bao-cao/TON_KHO_KY/nguon?tuNgay=2026-11-01&denNgay=2026-11-30&dongKey=w1%3Am1&cot=tonCuoiGiaTri',
        },
      },
    },
  ],
  tong: {
    nhapGiaTri: '16500000',
    tonCuoiGiaTri: '13200000',
  },
  ghiChu: [],
};

const SOURCE_RESULT = {
  maBaoCao: 'TON_KHO_KY',
  dongKey: 'w1:m1',
  cot: 'nhapSoLuong',
  tenCot: 'Nhập (SL)',
  tongSoBanGhi: 2,
  tongSoLuong: '1000.0000',
  tongGiaTri: '16500000',
  banGhi: [
    {
      id: 'v1',
      loai: 'PHIEU_KHO',
      loaiChiTiet: 'PHIEU_NHAP',
      soHieu: 'PN-GL-001',
      ngay: '2026-11-05',
      dienGiai: 'Phiếu nhập kho',
      soLuong: '600.0000',
      giaTri: '9900000',
      duocMo: true,
      duongDan: 'phieu-kho/v1',
      ghiChu: null,
    },
    {
      id: null,
      loai: 'PHIEU_KHO',
      loaiChiTiet: 'DIEU_CHUYEN',
      soHieu: 'DC-DA2-009',
      ngay: '2026-11-12',
      dienGiai: 'Phiếu điều chuyển',
      soLuong: '400.0000',
      giaTri: '6600000',
      duocMo: false,
      duongDan: null,
      ghiChu: 'Chứng từ thuộc dự án khác, chỉ hiện số hiệu để đối chiếu.',
    },
  ],
};

function stubNarrow(narrow: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: narrow && query.includes('max-width'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
  stubNarrow(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M25-5: hàm thuần báo cáo dựng sẵn và ghép nhận – giao', () => {
  it('lọc danh mục theo nhóm và từ khóa, sinh tham số mặc định, kiểm tra tham số bắt buộc và dựng truy vấn', () => {
    expect(filterCatalogReports(CATALOG.baoCao, 'VAT_TU', '').map((r) => r.ma)).toEqual(['TON_KHO_KY']);
    expect(filterCatalogReports(CATALOG.baoCao, 'TAT_CA', 'tuần').map((r) => r.ma)).toEqual(['TUAN_DU_AN']);
    expect(isoWeekOfDate('2026-11-27')).toBe('2026-W48');

    const defaults = defaultReportParams(STOCK_REPORT, 'p1', '2026-11-27');
    expect(defaults).toMatchObject({ projectId: '', tuNgay: '2026-11-01', denNgay: '2026-11-27' });
    expect(defaultReportParams(WEEKLY_REPORT, 'p1', '2026-11-27')).toMatchObject({ projectId: 'p1', tuan: '2026-W48' });

    expect(validateReportParams(WEEKLY_REPORT, { projectId: '' })).toContain('Dự án');
    expect(validateReportParams(STOCK_REPORT, { tuNgay: '2026-11-30', denNgay: '2026-11-01' })).toContain('Đến ngày');
    expect(validateReportParams(STOCK_REPORT, defaults)).toBeNull();
    expect(buildReportQuery(STOCK_REPORT, { ...defaults, projectId: 'p1' })).toBe('projectId=p1&tuNgay=2026-11-01&denNgay=2026-11-27');
  });

  it('định dạng ô theo kiểu cột, gom nhóm thẻ cho báo cáo rộng (> 6 cột), gợi ý ghép theo mã/tên và kiểm hệ số quy đổi', () => {
    expect(formatReportCell({ kieu: 'tien', quyenXem: 'KHO_XEM_GIA' }, '16500000', false)).toBe('16.500.000');
    expect(formatReportCell({ kieu: 'tien', quyenXem: 'KHO_XEM_GIA' }, null, true)).toBe('Không có quyền xem');
    expect(formatReportCell({ kieu: 'khoiLuong' }, '1250.5000')).toBe('1.250,5');
    expect(formatReportCell({ kieu: 'phanVan' }, 8750)).toBe('87,5%');
    expect(isWideReport(STOCK_RUN_WITH_PRICE.cot)).toBe(true);
    expect(isWideReport(STOCK_RUN_WITH_PRICE.cot.slice(0, 6))).toBe(false);
    expect(groupReportRows(STOCK_RUN_WITH_PRICE.dong)).toHaveLength(1);

    const mainLines = [
      { id: 'm1', lineKey: 'mk1', code: 'AF.11213', description: 'Đổ bê tông bệ trụ M300', unit: 'm3', quantity: '800.0000' },
      { id: 'm2', lineKey: 'mk2', code: 'AF.22110', description: 'Gia công lắp dựng cốt thép thân trụ', unit: 'tấn', quantity: '50.0000' },
    ];
    const subLines = [
      { id: 's1', lineKey: 'sk1', code: 'AF.11213', description: 'Bê tông bệ trụ', unit: 'm3', quantity: '300.0000' },
      { id: 's2', lineKey: 'sk2', code: null, description: 'Gia công lắp dựng cốt thép thân trụ cầu', unit: 'tấn', quantity: '20.0000' },
    ];
    const suggestions = suggestLineMappings(subLines, mainLines, new Set());
    expect(suggestions).toHaveLength(2);
    expect(suggestions[0]).toMatchObject({ subcontractLineKey: 'sk1', mainLineKey: 'mk1', heSoQuyDoi: '1' });
    expect(suggestions[1]).toMatchObject({ subcontractLineKey: 'sk2', mainLineKey: 'mk2', heSoQuyDoi: '1' });

    expect(parseConversionFactor('')).toEqual({ value: '1', error: null });
    expect(parseConversionFactor('0,5')).toEqual({ value: '0.5', error: null });
    expect(parseConversionFactor('0').error).toContain('lớn hơn 0');
    expect(parseConversionFactor('abc').error).toContain('số dương');
  });

  it('menu Báo cáo nằm trong nhóm Chung, ẩn với tài khoản ngoài; định tuyến báo cáo và ghép nhận – giao', () => {
    const chung = MENU.find((g) => g.title === 'Chung')!;
    const item = chung.items.find((i) => i.id === 'bao-cao');
    expect(item).toMatchObject({ label: 'Báo cáo', pages: ['bao-cao'] });
    expect(item?.needsProject).toBeUndefined();
    expect(item?.externalRoles).toBeUndefined();

    // B.9 số 7: tài khoản ngoài không thấy menu Báo cáo và bị chặn ở tầng định tuyến.
    for (const role of ['THAU_PHU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU']) {
      const ext = { taiKhoanNgoai: true, vaiTro: [{ vaiTro: role, duAnId: 'p1', quyen: ['KHO_XEM', 'DU_AN_XEM'] }] };
      expect(visibleMenu(ext).flatMap((g) => g.items.map((i) => i.id))).not.toContain('bao-cao');
      expect(externalPageAllowed('bao-cao', ext)).toBe(false);
      expect(externalPageAllowed('ghep-nhan-giao', ext)).toBe(false);
    }

    expect(parseRoute('#/bao-cao')).toEqual({ page: 'bao-cao', code: null });
    expect(parseRoute('#/bao-cao/ton_kho_ky')).toEqual({ page: 'bao-cao', code: 'TON_KHO_KY' });
    expect(parseRoute('#/du-an/p1/ghep-nhan-giao')).toEqual({ page: 'ghep-nhan-giao', id: 'p1', subcontractId: null });
    expect(parseRoute('#/du-an/p1/ghep-nhan-giao/sub1')).toEqual({ page: 'ghep-nhan-giao', id: 'p1', subcontractId: 'sub1' });
    expect(projectOfRoute({ page: 'ghep-nhan-giao', id: 'p1', subcontractId: null })).toBe('p1');
  });
});

describe('M25-5: màn hình Báo cáo dựng sẵn', () => {
  it('máy tính: hiện 6 nhóm, tìm báo cáo, mô tả cách tính, chạy báo cáo ra DataTable có dòng cộng, bấm ô mở Dialog chứng từ nguồn (phân biệt mở được / chỉ hiện số hiệu)', async () => {
    const server = mockServer({
      '/api/bao-cao/danh-muc': CATALOG,
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' }],
      '/api/kho': [{ id: 'w1', projectId: 'p1', ma: 'KHO-01', ten: 'Kho cầu giả lập' }],
      '/api/vat-tu': [{ id: 'm1', ma: 'THEP-D16', ten: 'Thép D16 giả lập', donVi: 'kg' }],
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TON_KHO_KY': STOCK_RUN_WITH_PRICE,
      '/api/bao-cao/TON_KHO_KY/nguon': SOURCE_RESULT,
    });

    render(<ReportsPage code="TON_KHO_KY" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Báo cáo' })).toBeInTheDocument();
    // Đủ 6 nhóm báo cáo trên khung lọc nhóm.
    const groupBar = screen.getByRole('group', { name: 'Nhóm báo cáo' });
    expect(within(groupBar).getByRole('button', { name: 'Tiến độ (1)' })).toBeInTheDocument();
    expect(within(groupBar).getByRole('button', { name: 'Vật tư (1)' })).toBeInTheDocument();
    expect(within(groupBar).getByRole('button', { name: 'Tiền (0)' })).toBeInTheDocument();

    // Lọc tìm báo cáo theo tên.
    const search = screen.getByLabelText('Tìm báo cáo');
    fireEvent.change(search, { target: { value: 'tồn kho' } });
    expect(within(screen.getByRole('list', { name: 'Danh sách báo cáo' })).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.change(search, { target: { value: '' } });

    // Hiện mô tả cách tính.
    expect(screen.getByText(/Tính trực tiếp từ sổ kho đã ghi sổ/)).toBeInTheDocument();

    // Bấm Xem -> hiện DataTable có dòng cộng.
    fireEvent.click(screen.getByRole('button', { name: 'Xem' }));
    const table = await screen.findByRole('table', { name: 'Tồn kho trong kỳ' });
    expect(table).toHaveClass('ui-bang');
    expect(within(table).getByText('Thép D16 giả lập')).toBeInTheDocument();
    // Dòng cộng lấy trực tiếp từ output.tong của máy chủ.
    const tfoot = table.querySelector('tfoot')!;
    expect(tfoot).not.toBeNull();
    expect(within(tfoot).getByText('Tổng cộng')).toBeInTheDocument();
    expect(within(tfoot).getByText('16.500.000')).toBeInTheDocument();
    expect(within(tfoot).getByText('13.200.000')).toBeInTheDocument();

    // Bấm ô có nguồn -> mở Dialog danh sách chứng từ nguồn (B.9 số 2).
    fireEvent.click(within(table).getByRole('button', { name: /Xem chứng từ nguồn Nhập \(SL\)/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Chứng từ nguồn — Nhập (SL)' });
    expect(await within(dialog).findByRole('link', { name: 'PN-GL-001' })).toHaveAttribute('href', '#/phieu-kho/v1');
    // Bản ghi không có quyền xem: chỉ hiện số hiệu, KHÔNG là liên kết mở được.
    expect(within(dialog).getByText('DC-DA2-009')).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'DC-DA2-009' })).toBeNull();
    expect(within(dialog).getByText('Không có quyền mở')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url.includes('/api/bao-cao/TON_KHO_KY/nguon'))).toBe(true);
  });

  it('xuất Excel và Lưu bản này gọi đúng API máy chủ, tải tệp Excel và cập nhật thông báo lưu', async () => {
    const createUrl = vi.fn(() => 'blob:mock-excel');
    const revokeUrl = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const savedRun = {
      id: 'run1',
      maBaoCao: 'TON_KHO_KY',
      tenBaoCao: 'Tồn kho trong kỳ',
      projectId: 'p1',
      thamSo: { tuNgay: '2026-11-01', denNgay: '2026-11-30' },
      soDong: 1,
      daCheCot: false,
      quyenCotDaMo: ['KHO_XEM_GIA'],
      tepId: 'att1',
      tenTep: 'bao-cao-ton_kho_ky-2026-11-30.xlsx',
      loaiTep: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      kichThuoc: 2048,
      sha256: 'abc',
      ghiChu: 'Chốt tháng 11',
      nguoiLuuId: 'u1',
      nguoiLuu: { tenDangNhap: 'ketoan', hoTen: 'Kế toán giả lập' },
      luuLuc: '2026-11-30T10:05:00.000Z',
      duongDanTai: '/bao-cao/da-luu/run1/tai',
    };

    const server = mockServer({
      '/api/bao-cao/danh-muc': CATALOG,
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' }],
      '/api/kho': [],
      '/api/vat-tu': [],
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TON_KHO_KY/xuat-excel': () => ({ body: 'xlsx-bytes' }),
      'POST /api/bao-cao/TON_KHO_KY/luu': () => ({ body: savedRun }),
    });

    render(<ReportsPage code="TON_KHO_KY" />);
    await screen.findByRole('button', { name: 'Xuất Excel' });

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
    await waitFor(() => expect(server.calls.some((c) => c.url.includes('/api/bao-cao/TON_KHO_KY/xuat-excel'))).toBe(true));
    expect(clickSpy).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản này' }));
    const dialog = screen.getByRole('dialog', { name: /Lưu bản báo cáo/ });
    fireEvent.change(within(dialog).getByLabelText('Ghi chú bản lưu (tùy chọn)'), { target: { value: 'Chốt tháng 11' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu' }));

    expect(await screen.findByText('Đã lưu bản báo cáo')).toBeInTheDocument();
    expect(screen.getByText('bao-cao-ton_kho_ky-2026-11-30.xlsx')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/bao-cao/TON_KHO_KY/luu')).toBe(true);
  });

  it('điện thoại (390px): báo cáo rộng (> 6 cột) hiện dạng thẻ theo nhóm dòng và có gợi ý xem đầy đủ trên máy tính; bấm ô nguồn vẫn mở Dialog', async () => {
    stubNarrow(true);
    mockServer({
      '/api/bao-cao/danh-muc': CATALOG,
      '/api/du-an': [],
      '/api/kho': [],
      '/api/vat-tu': [],
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TON_KHO_KY': STOCK_RUN_WITH_PRICE,
      '/api/bao-cao/TON_KHO_KY/nguon': SOURCE_RESULT,
    });

    render(<ReportsPage code="TON_KHO_KY" />);
    await screen.findByRole('button', { name: 'Xem' });
    fireEvent.click(screen.getByRole('button', { name: 'Xem' }));

    expect(await screen.findByText('Nên xem đầy đủ trên máy tính')).toBeInTheDocument();
    expect(screen.getByText(/Báo cáo có 9 cột — nên xem đầy đủ trên máy tính/)).toBeInTheDocument();
    // Không vẽ bảng rộng trên điện thoại mà hiện thẻ gom theo nhóm dòng.
    expect(screen.queryByRole('table', { name: 'Tồn kho trong kỳ' })).toBeNull();
    expect(screen.getByRole('region', { name: 'KHO-01 – Kho cầu giả lập' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tổng cộng' })).toBeInTheDocument();

    // Bấm ô số có nguồn trong thẻ vẫn mở Dialog chứng từ gốc.
    fireEvent.click(screen.getByRole('button', { name: /Xem chứng từ nguồn Nhập \(SL\)/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Chứng từ nguồn — Nhập (SL)' });
    expect(await within(dialog).findByRole('link', { name: 'PN-GL-001' })).toBeInTheDocument();
  });

  it('thủ kho không có KHO_XEM_GIA: bảng không hiện cột giá trị, không có dòng tổng tiền và hiện ghi chú che cột từ máy chủ (B.9 số 3)', async () => {
    const redactedRun: ReportRunOutput = {
      ...STOCK_RUN_WITH_PRICE,
      cot: STOCK_RUN_WITH_PRICE.cot.filter((c) => !c.quyenXem),
      daCheCot: true,
      quyenCotDaMo: [],
      dong: [
        {
          key: 'w1:m1',
          nhom: 'KHO-01 – Kho cầu giả lập',
          o: {
            maKho: 'KHO-01',
            tenKho: 'Kho cầu giả lập',
            maVatTu: 'THEP-D16',
            tenVatTu: 'Thép D16 giả lập',
            donVi: 'kg',
            nhapSoLuong: '1000.0000',
            tonCuoiSoLuong: '800.0000',
          },
          nguon: {},
        },
      ],
      tong: {},
      ghiChu: ['Các cột giá trị đã được ẩn vì tài khoản không có quyền xem giá kho (KHO_XEM_GIA).'],
    };

    mockServer({
      '/api/bao-cao/danh-muc': CATALOG,
      '/api/du-an': [],
      '/api/kho': [],
      '/api/vat-tu': [],
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TON_KHO_KY': redactedRun,
    });

    render(<ReportsPage code="TON_KHO_KY" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem' }));

    const table = await screen.findByRole('table', { name: 'Tồn kho trong kỳ' });
    expect(within(table).queryByRole('columnheader', { name: 'Nhập (đồng)' })).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Tồn cuối (đồng)' })).toBeNull();
    expect(table.querySelector('tfoot')).toBeNull();
    expect(screen.getByText(/Các cột giá trị đã được ẩn/)).toBeInTheDocument();
  });
});

describe('M25-5: trang Ghép nhận – giao trong mục Hợp đồng', () => {
  const CONTRACTS = [
    { id: 'c-main', number: 'HĐ-NT-01', title: 'Hợp đồng nhận thầu cầu', direction: 'NHAN_THAU' },
    { id: 'c-sub', number: 'HĐ-GT-01', title: 'Hợp đồng giao thầu phần trụ', direction: 'GIAO_THAU', parentContractId: 'c-main', partyB: { name: 'Thầu phụ A giả lập' } },
  ];
  const MAIN_BOQ = {
    dong: [
      { id: 'm1', lineKey: 'mk1', code: 'AF.11213', description: 'Bê tông bệ trụ M300', unit: 'm3', quantity: '800.0000' },
      { id: 'm2', lineKey: 'mk2', code: 'AF.22110', description: 'Cốt thép thân trụ', unit: 'tấn', quantity: '50.0000' },
    ],
  };
  const SUB_BOQ = {
    dong: [
      { id: 's1', lineKey: 'sk1', code: 'AF.11213', description: 'Bê tông bệ trụ', unit: 'm3', quantity: '300.0000' },
    ],
  };
  const MANAGER = {
    id: 'u1',
    hoTen: 'Phòng hợp đồng giả lập',
    vaiTro: [{ vaiTro: 'PHONG_HOP_DONG', duAnId: null, quyen: ['DU_AN_XEM', 'HOP_DONG_SUA', 'GHEP_GIAO_NHAN_SUA'] }],
    quyenCapRieng: [],
  };

  it('bảng hai cột, gợi ý không tự ghi vào máy chủ, chỉ lưu khi người dùng bấm Xác nhận; hiện dòng chỉ có ở nhận thầu', async () => {
    let savedMappings: unknown[] = [];
    const server = mockServer({
      '/api/toi': MANAGER,
      '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
      '/api/du-an/p1/hop-dong': CONTRACTS,
      '/api/hop-dong/c-sub/boq': SUB_BOQ,
      '/api/hop-dong/c-main/boq': MAIN_BOQ,
      '/api/du-an/p1/ghep-giao-nhan': () => ({ body: savedMappings }),
      'POST /api/du-an/p1/ghep-giao-nhan/goi-y': () => ({
        body: [{ subcontractLineKey: 'sk1', mainLineKey: 'mk1', heSoQuyDoi: '1', lyDo: 'Trùng mã hiệu AF.11213', doTuongDong: 100 }],
      }),
      'PUT /api/du-an/p1/ghep-giao-nhan': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Record<string, string>;
        savedMappings = [
          {
            id: 'map1',
            subcontractId: body.hopDongGiaoThauId,
            subcontractLineKey: body.dongGiaoThauKey,
            mainContractId: body.hopDongNhanThauId,
            mainLineKey: body.dongNhanThauKey,
            heSoQuyDoi: body.heSoQuyDoi,
          },
        ];
        return { body: savedMappings[0] };
      },
    });

    render(<SubcontractMappingPage projectId="p1" subcontractId="c-sub" />);

    const table = await screen.findByRole('table', { name: 'Bảng ghép dòng BOQ giao thầu với dòng BOQ nhận thầu' });
    expect(within(table).getByText('AF.11213 — Bê tông bệ trụ')).toBeInTheDocument();
    expect(within(table).getByText('Chưa ghép')).toBeInTheDocument();
    // Hai dòng chỉ có ở nhận thầu trước khi ghép.
    const unmappedTable = screen.getByRole('table', { name: 'Dòng BOQ chỉ có ở hợp đồng nhận thầu' });
    expect(within(unmappedTable).getByText('Cốt thép thân trụ')).toBeInTheDocument();

    // Bấm Gợi ý ghép: hiện nhãn "Gợi ý — chưa xác nhận", KHÔNG tự gọi PUT lưu (B.9 số 5).
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý ghép' }));
    expect(await screen.findByText('Gợi ý — chưa xác nhận')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    // Đổi hệ số quy đổi và bấm Xác nhận -> gọi PUT với đúng dữ liệu.
    fireEvent.change(screen.getByLabelText('Hệ số quy đổi (AF.11213)'), { target: { value: '1.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));

    expect(await screen.findByText('Đã xác nhận')).toBeInTheDocument();
    const putCall = server.calls.find((c) => c.method === 'PUT' && c.url === '/api/du-an/p1/ghep-giao-nhan');
    expect(putCall).toBeDefined();
    expect(JSON.parse(String(putCall?.body))).toMatchObject({
      hopDongGiaoThauId: 'c-sub',
      dongGiaoThauKey: 'sk1',
      hopDongNhanThauId: 'c-main',
      dongNhanThauKey: 'mk1',
      heSoQuyDoi: '1.25',
    });
  });

  it('thẻ "Ghép nhận – giao" trong trang Hợp đồng hoạt động êm khi API M25-3 chưa triển khai (404)', async () => {
    const contractDetail = {
      id: 'c-main',
      projectId: 'p1',
      number: 'HĐ-NT-01',
      title: 'Hợp đồng nhận thầu cầu',
      direction: 'NHAN_THAU',
      signedDate: '2026-08-01T00:00:00.000Z',
      effectiveDate: null,
      value: '100000000000',
      vatRateBp: 800,
      durationDays: 540,
      paymentTerms: null,
      roundingMode: 'HALF_UP',
      roundingUnit: '1',
      regimeStatus: 'DA_XAC_NHAN',
      partyA: { name: 'Ban QLDA giả lập' },
      partyB: { name: 'Xây lắp 368 (giả lập)' },
      parentContract: null,
      subcontracts: [{ id: 'c-sub', number: 'HĐ-GT-01' }],
      parts: [],
      versions: [],
    };

    mockServer({
      '/api/toi': MANAGER,
      '/api/hop-dong/c-main': contractDetail,
      '/api/du-an/p1/hop-dong': CONTRACTS,
      '/api/hop-dong/c-sub/boq': SUB_BOQ,
      '/api/hop-dong/c-main/boq': MAIN_BOQ,
      '/api/du-an/p1/ghep-giao-nhan': () => ({ status: 404, body: { message: 'Not found' } }),
    });

    render(<ContractPage id="c-main" tab="ghep-nhan-giao" />);

    const tabs = await screen.findByRole('navigation', { name: 'Các phần của hợp đồng' });
    expect(within(tabs).getByRole('link', { name: 'Ghép nhận – giao' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText(/API lưu bảng ghép nhận – giao chưa có trên máy chủ/)).toBeInTheDocument();

    // Chế độ xem trước vẫn gợi ý tại chỗ theo mã/tên mà không lỗi, nút Xác nhận bị khóa.
    fireEvent.click(screen.getByRole('button', { name: 'Gợi ý ghép' }));
    expect(await screen.findByText('Gợi ý — chưa xác nhận')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeDisabled();
  });

  it('người không có quyền GHEP_GIAO_NHAN_SUA: chỉ xem bảng ghép, ẩn nút Xác nhận và Bỏ ghép', async () => {
    const viewer = {
      id: 'u2',
      hoTen: 'Kỹ thuật giả lập',
      vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }],
      quyenCapRieng: [],
    };
    mockServer({
      '/api/toi': viewer,
      '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
      '/api/du-an/p1/hop-dong': CONTRACTS,
      '/api/hop-dong/c-sub/boq': SUB_BOQ,
      '/api/hop-dong/c-main/boq': MAIN_BOQ,
      '/api/du-an/p1/ghep-giao-nhan': [
        { id: 'map1', subcontractId: 'c-sub', subcontractLineKey: 'sk1', mainContractId: 'c-main', mainLineKey: 'mk1', heSoQuyDoi: '1' },
      ],
    });

    render(<SubcontractMappingPage projectId="p1" subcontractId="c-sub" />);
    expect(await screen.findByText('Đã xác nhận')).toBeInTheDocument();
    expect(screen.getByText(/chế độ chỉ xem/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu sửa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bỏ ghép' })).toBeNull();
  });
});
