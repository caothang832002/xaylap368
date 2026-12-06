// M32-8b (docs/67 mục 6.10; mục 7 số 15): Quản trị → Bố cục báo cáo (chọn báo cáo, tiêu đề, dòng phụ, thứ tự, ẩn cột, nhãn, nhóm tiêu đề tối đa
// 3 tầng, nhóm dòng, khối ký; lưu qua PUT /bao-cao/cau-hinh trường boCuc; xem trước bằng số liệu giả lập), nút "Xuất Excel theo mẫu" ở trang
// báo cáo (lỗi có mã EXCEL_*), bảng tiêu đề nhiều tầng cho nhóm MAU_CONG_TY (điện thoại: thẻ, khuyên xem trên máy tính).
// Giao diện không cộng tiền: dòng tổng lấy từ máy chủ. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, setToken } from '../../app/web/src/api';
import { ADMIN_MENU_PERMISSIONS, isAdminTab, visibleAdminTabs } from '../../app/web/src/admin/model';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { ReportsPage } from '../../app/web/src/pages/ReportsPage';
import {
  buildHeaderRows, canExportByLayout, formToLayout, layoutExportErrorText, layoutSavePayload, layoutToForm, moveItem, outputInLayoutOrder, previewColumnsAndTiers, usesCompanyLayoutTable,
  type RegisteredReport, type ReportConfigView, type ReportLayout, type ReportRunWithLayout,
} from '../../app/web/src/reports/layout';
import type { ReportCatalogItem, ReportCatalogView } from '../../app/web/src/reports/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const REGISTERED: RegisteredReport = {
  ma: 'TONG_HOP_GL',
  ten: 'Tổng hợp giả lập',
  nhom: 'MAU_CONG_TY',
  quyenCan: [],
  cot: [
    { ma: 'maDuAn', ten: 'Mã công trình', kieu: 'chu', donVi: null, quyenXem: null, coTong: false },
    { ma: 'tenDuAn', ten: 'Tên công trình', kieu: 'chu', donVi: null, quyenXem: null, coTong: false },
    { ma: 'doanhThu', ten: 'Doanh thu', kieu: 'tien', donVi: null, quyenXem: 'DONG_TIEN_XEM', coTong: true },
    { ma: 'sanLuong', ten: 'Sản lượng', kieu: 'tien', donVi: null, quyenXem: null, coTong: true },
  ],
};
const OTHER: RegisteredReport = { ma: 'TON_KHO_KY', ten: 'Tồn kho trong kỳ', nhom: 'VAT_TU', quyenCan: ['KHO_XEM'], cot: [{ ma: 'tenKho', ten: 'Tên kho', kieu: 'chu', donVi: null, quyenXem: null, coTong: false }] };
const OTHER_LAYOUT: ReportLayout = { tieuDe: 'TỒN KHO', dongPhu: [], tangTieuDe: [], thuTuCot: [], anCot: [], nhanCot: {}, nhomDong: [], khoiKy: [] };
const SAVED_LAYOUT: ReportLayout = {
  tieuDe: 'TỔNG HỢP NĂM {nam}',
  dongPhu: ['Đến ngày {denNgay}'],
  tangTieuDe: [[{ nhan: 'Giá trị', gomCot: ['doanhThu', 'sanLuong'] }]],
  thuTuCot: ['tenDuAn', 'maDuAn', 'doanhThu', 'sanLuong'],
  anCot: ['maDuAn'],
  nhanCot: { tenDuAn: 'Công trình' },
  nhomDong: [{ ma: 'BAC', nhan: 'Miền Bắc', dieuKien: ['BAC', 'BAC2'] }],
  khoiKy: [{ chucDanh: 'Người lập', ghiChu: '(Ký, ghi rõ họ tên)' }],
};

const ADMIN = { id: 'u-admin', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['BAO_CAO_MAU_SUA'] }] };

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
  stubNarrow(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-8b: hàm thuần bố cục báo cáo', () => {
  it('dựng biểu mẫu từ bố cục đã lưu: cột theo thứ tự, ẩn, nhãn; chưa có bố cục thì theo khai báo', () => {
    const form = layoutToForm(REGISTERED.cot, SAVED_LAYOUT);
    expect(form.cot.map((c) => `${c.ma}:${c.an ? 'an' : 'hien'}:${c.nhan}`)).toEqual(['tenDuAn:hien:Công trình', 'maDuAn:an:', 'doanhThu:hien:', 'sanLuong:hien:']);
    expect(form.dongPhu).toBe('Đến ngày {denNgay}');
    expect(form.nhomDong).toEqual([{ ma: 'BAC', nhan: 'Miền Bắc', dieuKien: 'BAC, BAC2' }]);
    const empty = layoutToForm(REGISTERED.cot, null);
    expect(empty.cot.map((c) => c.ma)).toEqual(['maDuAn', 'tenDuAn', 'doanhThu', 'sanLuong']);
    expect(empty.tang).toEqual([]);
    // Dựng lại đúng bố cục ban đầu.
    expect(formToLayout(form)).toEqual({ layout: SAVED_LAYOUT, errors: [] });
  });

  it('kiểm biểu mẫu: nhãn nhóm trống, nhóm không cột, cột trùng nhóm cùng tầng, quá 3 tầng, ẩn hết cột, mã nhóm dòng trùng, thiếu chức danh', () => {
    const base = layoutToForm(REGISTERED.cot, null);
    const bad = {
      ...base,
      cot: base.cot.map((c) => ({ ...c, an: true })),
      tang: [[{ nhan: '', gomCot: ['doanhThu'] }, { nhan: 'B', gomCot: ['doanhThu'] }], [{ nhan: 'C', gomCot: [] }], [], []],
      nhomDong: [{ ma: 'X', nhan: 'X', dieuKien: '' }, { ma: 'X', nhan: '', dieuKien: '' }],
      khoiKy: [{ chucDanh: ' ', ghiChu: '' }],
    };
    const { layout, errors } = formToLayout(bad);
    expect(layout).toBeNull();
    expect(errors).toEqual(expect.arrayContaining([
      'Phải giữ lại ít nhất một cột.',
      'Nhóm tiêu đề tối đa 3 tầng.',
      'Nhóm tiêu đề số 1 ở tầng 1 chưa có nhãn.',
      'Cột "Doanh thu" thuộc hai nhóm cùng tầng 1.',
      'Nhóm tiêu đề "C" ở tầng 2 chưa chọn cột nào.',
      'Mã nhóm dòng "X" bị trùng.',
      'Nhóm dòng số 2 chưa có nhãn.',
      'Chức danh ký số 1 chưa có tên.',
    ]));
    // Nhãn trùng tên gốc thì không lưu nhãn riêng.
    const same = formToLayout({ ...base, cot: base.cot.map((c) => (c.ma === 'maDuAn' ? { ...c, nhan: 'Mã công trình' } : c)) });
    expect(same.layout?.nhanCot).toEqual({});
  });

  it('lưu một báo cáo giữ nguyên bố cục báo cáo khác; về mặc định thì bỏ khóa; đổi chỗ cột không ra ngoài biên', () => {
    expect(layoutSavePayload({ TON_KHO_KY: OTHER_LAYOUT }, 'TONG_HOP_GL', SAVED_LAYOUT)).toEqual({ boCuc: { TON_KHO_KY: OTHER_LAYOUT, TONG_HOP_GL: SAVED_LAYOUT } });
    expect(layoutSavePayload({ TON_KHO_KY: OTHER_LAYOUT, TONG_HOP_GL: SAVED_LAYOUT }, 'TONG_HOP_GL', null)).toEqual({ boCuc: { TON_KHO_KY: OTHER_LAYOUT } });
    expect(moveItem(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('tiêu đề nhiều tầng: ô nhóm gộp cột, cột ngoài nhóm kéo dài xuống, cột chỉ trống ở tầng trên để ô trống', () => {
    const cols = ['a', 'b', 'c', 'd'].map((ma) => ({ ma, nhan: ma.toUpperCase() }));
    const rows = buildHeaderRows(cols, [[{ nhan: 'Nhóm 1', tu: 1, den: 3 }], [{ nhan: 'Nhóm 2', tu: 2, den: 3 }]]);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.map((c) => [c.nhan, c.colSpan, c.rowSpan])).toEqual([['A', 1, 3], ['Nhóm 1', 3, 1]]);
    expect(rows[1]!.map((c) => [c.nhan, c.colSpan, c.rowSpan])).toEqual([['B', 1, 2], ['Nhóm 2', 2, 1]]);
    expect(rows[2]!.map((c) => c.nhan)).toEqual(['C', 'D']);
    const gap = buildHeaderRows(cols.slice(0, 2), [[{ nhan: 'Trên', tu: 1, den: 1 }], [{ nhan: 'Dưới', tu: 0, den: 0 }]]);
    expect(gap[0]!.map((c) => c.nhan)).toEqual(['', 'Trên']);
    expect(gap[1]!.map((c) => [c.nhan, c.rowSpan])).toEqual([['Dưới', 1], ['B', 2]]);
    expect(gap[2]!.map((c) => c.nhan)).toEqual(['A']);
    expect(buildHeaderRows(cols, [])).toEqual([cols.map((c, i) => expect.objectContaining({ nhan: c.nhan, la: true, cot: i }))]);
  });

  it('xem trước: cột ẩn bị loại, nhóm tiêu đề co lại theo cột hiện, nhóm không còn cột thì bỏ', () => {
    const form = layoutToForm(REGISTERED.cot, { ...SAVED_LAYOUT, tangTieuDe: [[{ nhan: 'Giá trị', gomCot: ['doanhThu', 'sanLuong'] }, { nhan: 'Mã', gomCot: ['maDuAn'] }]] });
    const preview = previewColumnsAndTiers(form);
    expect(preview.cot.map((c) => c.nhan)).toEqual(['Công trình', 'Doanh thu', 'Sản lượng']);
    expect(preview.tang).toEqual([[{ nhan: 'Giá trị', tu: 1, den: 2 }]]);
  });

  it('lỗi xuất theo mẫu có mã EXCEL_* hiện kèm mã; nút theo mẫu chỉ cho nhóm MAU_CONG_TY hoặc kết quả có bố cục', () => {
    const err = new ApiError(500, 'x', { ma: 'EXCEL_TONG_LECH', message: 'Tổng cột Doanh thu lệch.' });
    const text = layoutExportErrorText(err);
    expect(text).toContain('mã EXCEL_TONG_LECH');
    expect(text).toContain('Tổng cột Doanh thu lệch.');
    expect(layoutExportErrorText(new ApiError(403, 'Bạn không có quyền thực hiện thao tác này.', null))).toBe('Bạn không có quyền thực hiện thao tác này.');
    expect(canExportByLayout({ nhom: 'MAU_CONG_TY' }, null)).toBe(true);
    expect(canExportByLayout({ nhom: 'VAT_TU' }, null)).toBe(false);
    expect(canExportByLayout({ nhom: 'VAT_TU' }, { ...COMPANY_RUN, nhom: 'VAT_TU' })).toBe(true);
    expect(usesCompanyLayoutTable({ ...COMPANY_RUN, nhom: 'VAT_TU' })).toBe(false);
    expect(usesCompanyLayoutTable(COMPANY_RUN)).toBe(true);
    expect(outputInLayoutOrder(COMPANY_RUN).cot.map((c) => c.ten)).toEqual(['Công trình', 'Sản lượng', 'Doanh thu']);
  });

  it('thẻ Quản trị → Bố cục báo cáo: địa chỉ, quyền BAO_CAO_MAU_SUA toàn công ty, mục menu Quản trị', () => {
    expect(isAdminTab('bo-cuc-bao-cao')).toBe(true);
    expect(parseRoute('#/quan-tri/bo-cuc-bao-cao')).toEqual({ page: 'quan-tri', tab: 'bo-cuc-bao-cao' });
    expect(visibleAdminTabs(ADMIN)).toEqual(['bo-cuc-bao-cao']);
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'TRUONG_PHONG', duAnId: 'p1', quyen: ['BAO_CAO_MAU_SUA'] }] })).toEqual([]);
    expect(ADMIN_MENU_PERMISSIONS).toContain('BAO_CAO_MAU_SUA');
  });
});

const CONFIG: ReportConfigView = {
  hienTheoVaiTro: {},
  soDongToiDaXuatExcel: 50_000,
  boCuc: { TON_KHO_KY: OTHER_LAYOUT },
  duocSua: true,
  baoCaoDangKy: [OTHER, REGISTERED],
};

describe('M32-8b: Quản trị → Bố cục báo cáo', () => {
  it('chọn báo cáo mẫu công ty, sửa tiêu đề, ẩn cột, đổi thứ tự, thêm nhóm tiêu đề và khối ký, xem trước giả lập, lưu gửi đúng boCuc (giữ bố cục báo cáo khác)', async () => {
    const server = mockServer({
      '/api/toi': ADMIN,
      '/api/bao-cao/cau-hinh': CONFIG,
      'PUT /api/bao-cao/cau-hinh': (init: RequestInit | undefined) => ({ body: { ...CONFIG, ...JSON.parse(String(init?.body)) } }),
    });
    render(<AdminPage tab="bo-cuc-bao-cao" />);
    const select = await screen.findByLabelText('Báo cáo');
    // Báo cáo mẫu công ty lên đầu và được chọn sẵn.
    expect((select as HTMLSelectElement).value).toBe('TONG_HOP_GL');
    expect(screen.getByText('Đang dùng bố cục mặc định')).toBeInTheDocument();
    expect(screen.getByText('Che theo quyền DONG_TIEN_XEM')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tiêu đề báo cáo'), { target: { value: 'TỔNG HỢP NĂM {nam}' } });
    fireEvent.click(screen.getByLabelText('Ẩn cột Mã công trình'));
    fireEvent.click(screen.getByRole('button', { name: 'Đưa cột Sản lượng lên' }));
    fireEvent.change(screen.getByLabelText('Nhãn hiển thị cột Tên công trình'), { target: { value: 'Công trình' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm tầng nhóm tiêu đề' }));
    fireEvent.change(screen.getByLabelText('Nhãn nhóm 1 (tầng 1)'), { target: { value: 'Giá trị (đồng)' } });
    const groupCols = screen.getByRole('group', { name: 'Cột của nhóm 1 tầng 1' });
    expect(within(groupCols).queryByLabelText('Mã công trình')).toBeNull(); // cột ẩn không chọn vào nhóm
    fireEvent.click(within(groupCols).getByLabelText('Doanh thu'));
    fireEvent.click(within(groupCols).getByLabelText('Sản lượng'));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm chức danh ký' }));
    fireEvent.change(screen.getByLabelText('Chức danh ký 1'), { target: { value: 'Người lập' } });

    // Xem trước bằng số liệu giả lập: tiêu đề thay {nam}, nhóm tiêu đề gộp 2 cột, khối ký.
    const preview = screen.getByRole('table', { name: 'Xem trước bố cục Tổng hợp giả lập' });
    expect(screen.getByRole('heading', { name: 'TỔNG HỢP NĂM 2026' })).toBeInTheDocument();
    const groupHeader = within(preview).getByRole('columnheader', { name: 'Giá trị (đồng)' });
    expect(groupHeader).toHaveAttribute('colspan', '2');
    expect(within(preview).getByRole('columnheader', { name: 'Công trình' })).toHaveAttribute('rowspan', '2');
    expect(within(preview).queryByRole('columnheader', { name: 'Mã công trình' })).toBeNull();
    expect(within(preview).getAllByText('Công trình giả lập A').length).toBeGreaterThan(0);
    expect(within(preview).getAllByText('(máy chủ tính)')).toHaveLength(2);
    expect(within(screen.getByLabelText('Khối ký')).getByText('Người lập')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu bố cục' }));
    expect(await screen.findByText(/Đã lưu bố cục/)).toBeInTheDocument();
    const put = server.calls.find((c) => c.method === 'PUT' && c.url === '/api/bao-cao/cau-hinh');
    expect(put).toBeDefined();
    const body = JSON.parse(String(put!.body)) as { boCuc: Record<string, ReportLayout> };
    expect(body.boCuc.TON_KHO_KY).toEqual(OTHER_LAYOUT);
    expect(body.boCuc.TONG_HOP_GL).toEqual({
      tieuDe: 'TỔNG HỢP NĂM {nam}',
      dongPhu: [],
      tangTieuDe: [[{ nhan: 'Giá trị (đồng)', gomCot: ['sanLuong', 'doanhThu'] }]],
      thuTuCot: ['maDuAn', 'tenDuAn', 'sanLuong', 'doanhThu'],
      anCot: ['maDuAn'],
      nhanCot: { tenDuAn: 'Công trình' },
      nhomDong: [],
      khoiKy: [{ chucDanh: 'Người lập', ghiChu: '' }],
    });
  });

  it('bố cục chưa hợp lệ thì không gửi máy chủ; người chỉ xem không có nút Lưu; về bố cục mặc định gửi boCuc bỏ khóa', async () => {
    const server = mockServer({
      '/api/toi': ADMIN,
      '/api/bao-cao/cau-hinh': { ...CONFIG, boCuc: { ...CONFIG.boCuc, TONG_HOP_GL: SAVED_LAYOUT } },
      'PUT /api/bao-cao/cau-hinh': () => ({ body: CONFIG }),
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<AdminPage tab="bo-cuc-bao-cao" />);
    expect(await screen.findByText('Đã có bố cục')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nhãn nhóm 1 (tầng 1)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bố cục' }));
    expect(await screen.findByText('Nhóm tiêu đề số 1 ở tầng 1 chưa có nhãn.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'PUT')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Về bố cục mặc định' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body)) as { boCuc: Record<string, unknown> };
    expect(Object.keys(body.boCuc)).toEqual(['TON_KHO_KY']);
  });

  it('người không có quyền sửa chỉ xem bố cục', async () => {
    mockServer({ '/api/toi': ADMIN, '/api/bao-cao/cau-hinh': { ...CONFIG, duocSua: false } });
    render(<AdminPage tab="bo-cuc-bao-cao" />);
    expect(await screen.findByText(/Bạn chỉ xem được bố cục/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu bố cục' })).toBeNull();
  });
});

const COMPANY_REPORT: ReportCatalogItem = {
  ma: 'TONG_HOP_GL',
  ten: 'Tổng hợp giả lập',
  nhom: 'MAU_CONG_TY',
  tenNhom: 'Báo cáo theo mẫu công ty',
  moTa: 'Báo cáo giả lập theo mẫu công ty.',
  cachTinh: 'Lấy từ hàm gốc của từng phân hệ.',
  thamSo: [],
  quyenCan: [],
  coDuLieuNhayCam: true,
  nhomNhayCam: 'TAI_CHINH',
};
const COMPANY_CATALOG: ReportCatalogView = {
  nhom: [{ ma: 'MAU_CONG_TY', ten: 'Báo cáo theo mẫu công ty', thuTu: 7, soBaoCao: 1 }],
  baoCao: [COMPANY_REPORT],
};
const COMPANY_RUN: ReportRunWithLayout = {
  maBaoCao: 'TONG_HOP_GL',
  tenBaoCao: 'Tổng hợp giả lập',
  nhom: 'MAU_CONG_TY',
  tenNhom: 'Báo cáo theo mẫu công ty',
  cachTinh: '',
  thamSo: { nam: 2026 },
  nhanThamSo: 'Năm 2026',
  projectId: null,
  chayLuc: '2026-12-06T03:00:00.000Z',
  nguoiChay: { id: 'u1', tenDangNhap: 'gia-lap', hoTen: 'Người chạy giả lập' },
  cot: [
    { ma: 'maDuAn', ten: 'Mã công trình', kieu: 'chu' },
    { ma: 'tenDuAn', ten: 'Tên công trình', kieu: 'chu' },
    { ma: 'doanhThu', ten: 'Doanh thu', kieu: 'tien', coTong: true },
    { ma: 'sanLuong', ten: 'Sản lượng', kieu: 'tien', coTong: true },
  ],
  daCheCot: false,
  quyenCotDaMo: ['DONG_TIEN_XEM'],
  dong: [
    { key: 'a', nhom: 'BAC', o: { maDuAn: 'CT-01', tenDuAn: 'Cầu giả lập 1', doanhThu: '900000000000000', sanLuong: '1000' }, nguon: {} },
    { key: 'b', nhom: 'NAM', o: { maDuAn: 'CT-02', tenDuAn: 'Cầu giả lập 2', doanhThu: '5', sanLuong: '2000' }, nguon: {} },
  ],
  // Tổng do máy chủ cộng bằng bigint — giao diện chỉ hiện lại.
  tong: { doanhThu: '900000000000005', sanLuong: '3000' },
  ghiChu: [],
  boCuc: {
    tieuDe: 'TỔNG HỢP NĂM 2026',
    dongPhu: ['Đến ngày 31/12/2026'],
    cot: [{ ma: 'tenDuAn', nhan: 'Công trình' }, { ma: 'sanLuong', nhan: 'Sản lượng' }, { ma: 'doanhThu', nhan: 'Doanh thu' }],
    tang: [[{ nhan: 'Giá trị (đồng)', tu: 1, den: 2 }]],
    nhom: [{ ma: 'BAC', nhan: 'Miền Bắc giả lập', dongKey: ['a'] }, { ma: 'NAM', nhan: 'Miền Nam giả lập', dongKey: ['b'] }],
    khoiKy: [{ chucDanh: 'Người lập', ghiChu: '(Ký, ghi rõ họ tên)' }],
    daCauHinh: true,
  },
};

describe('M32-8b: trang báo cáo theo mẫu công ty', () => {
  it('máy tính: bảng tiêu đề nhiều tầng như Excel, dòng tên nhóm, dòng tổng lấy từ máy chủ, khối ký; Xuất Excel theo mẫu gọi đường bố cục', async () => {
    const createUrl = vi.fn(() => 'blob:mock');
    vi.stubGlobal('URL', { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const server = mockServer({
      '/api/bao-cao/danh-muc': COMPANY_CATALOG,
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TONG_HOP_GL': COMPANY_RUN,
      '/api/bao-cao/TONG_HOP_GL/xuat-excel-bo-cuc': () => ({ body: 'xlsx' }),
    });
    render(<ReportsPage code="TONG_HOP_GL" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem' }));
    const table = await screen.findByRole('table', { name: 'Tổng hợp giả lập' });
    expect(screen.getByRole('heading', { name: 'TỔNG HỢP NĂM 2026' })).toBeInTheDocument();
    expect(screen.getByText('Đến ngày 31/12/2026')).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Giá trị (đồng)' })).toHaveAttribute('colspan', '2');
    expect(within(table).getByRole('columnheader', { name: 'Công trình' })).toHaveAttribute('rowspan', '2');
    // Cột không có trong bố cục máy chủ (đã ẩn) không hiện.
    expect(within(table).queryByRole('columnheader', { name: 'Mã công trình' })).toBeNull();
    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual(['Công trình', 'Giá trị (đồng)', 'Sản lượng', 'Doanh thu']);
    expect(within(table).getByRole('rowheader', { name: 'Miền Bắc giả lập (1)' })).toBeInTheDocument();
    expect(within(table).getByText('900.000.000.000.000')).toBeInTheDocument();
    const tfoot = table.querySelector('tfoot')!;
    expect(within(tfoot).getByText('Tổng cộng')).toBeInTheDocument();
    expect(within(tfoot).getByText('900.000.000.000.005')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Khối ký')).getByText('Người lập')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel theo mẫu' }));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/bao-cao/TONG_HOP_GL/xuat-excel-bo-cuc')).toBe(true));
    expect(clickSpy).toHaveBeenCalled();
  });

  it('xuất theo mẫu lỗi có mã EXCEL_* thì hiện thông báo kèm mã, không tải tệp', async () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    mockServer({
      '/api/bao-cao/danh-muc': COMPANY_CATALOG,
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TONG_HOP_GL/xuat-excel-bo-cuc': () => ({ status: 500, body: { ma: 'EXCEL_KIEM_LAI_LOI', message: 'Tệp Excel theo bố cục không qua bước kiểm lại (1 lỗi).' } }),
    });
    render(<ReportsPage code="TONG_HOP_GL" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xuất Excel theo mẫu' }));
    const alert = await screen.findByText(/mã EXCEL_KIEM_LAI_LOI/);
    expect(alert.textContent).toContain('không qua bước kiểm lại (1 lỗi)');
    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('điện thoại: thẻ theo dự án với nhãn cột theo bố cục và lời khuyên xem trên máy tính', async () => {
    stubNarrow(true);
    mockServer({
      '/api/bao-cao/danh-muc': COMPANY_CATALOG,
      '/api/bao-cao/da-luu': [],
      '/api/bao-cao/TONG_HOP_GL': COMPANY_RUN,
    });
    render(<ReportsPage code="TONG_HOP_GL" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem' }));
    expect(await screen.findByText(/nên xem trên máy tính/)).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Tổng hợp giả lập' })).toBeNull();
    expect(screen.getAllByText('Công trình').length).toBeGreaterThan(0);
    expect(screen.getByText('Cầu giả lập 1')).toBeInTheDocument();
    expect(screen.queryByText('Mã công trình')).toBeNull();
  });
});
