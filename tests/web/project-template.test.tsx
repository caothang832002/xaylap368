// M26-5: màn hình dự án mẫu — danh sách, chi tiết, Gantt theo ngày làm việc, lưu thành mẫu, tạo từ mẫu.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ProjectDetailPage, ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { CreateFromTemplatePage, ProjectTemplateDetailPage, ProjectTemplateListPage } from '../../app/web/src/pages/ProjectTemplatePage';
import { barGeometry, DAY_PX, isTemplateTab, orderTree, ratioText, relativeGanttWidth, taskSpanEnd } from '../../app/web/src/projects/template-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => vi.unstubAllGlobals());

const content = {
  cayHangMuc: [
    { ma: 'CAU', maCha: null, maNut: 'CAU', ten: 'Cầu mẫu', loai: 'CAU', thuTu: 0, lyTrinhTuM: 0, lyTrinhDenM: 12 },
    { ma: 'MO1', maCha: 'CAU', maNut: 'MO1', ten: 'Mố 1', loai: 'MO', thuTu: 0, lyTrinhTuM: 0, lyTrinhDenM: 12 },
  ],
  tienDo: {
    congViec: [
      { ma: 'TD', maCha: null, ten: 'Thi công cầu', thuTu: 0, loai: 'TOM_TAT', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 10, maHangMuc: 'CAU', gang: false },
      { ma: 'CV', maCha: 'TD', ten: 'Đổ bê tông mố', thuTu: 0, loai: 'CONG_VIEC', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 10, maHangMuc: 'MO1', gang: true },
      { ma: 'KC', maCha: 'TD', ten: 'Khởi công', thuTu: 1, loai: 'MOC', lechBatDauNgayLamViec: 0, thoiLuongNgayLamViec: 0, maHangMuc: null, gang: false },
    ],
    phuThuoc: [{ viecTruoc: 'KC', viecSau: 'CV', kieu: 'FS', doTreNgayLamViec: 0 }],
  },
  boqMau: [{ ma: 'MAU-BT', ten: 'Bê tông mố', donVi: 'm3', maHangMuc: 'MO1' }],
  dinhMuc: [{ maCongViecMau: 'MAU-BT', maVatTu: 'MAU-XM', tenVatTu: 'Xi măng minh họa', donVi: 'kg', haoPhi: '100' }],
  tyLeDuToan: [{ maKhoanMuc: 'VL', tenKhoanMuc: 'Vật liệu', tyLePhanVan: 4500 }],
  cayThuMuc: [{ ma: 'HS', maCha: null, ten: 'Hồ sơ cầu', thuTu: 0 }],
  hoSoHoanThanh: [{ ma: 'NHOM', maCha: null, ten: 'Nhóm hồ sơ', thuTu: 0, laNhom: true, ben: 'NHA_THAU', batBuoc: true, maHangMuc: null, nguonTuGom: null }],
  kiemTraAnToan: [],
  buocKhongApDung: [],
};

const detail = {
  id: 'm1', ma: 'MAU-CAU-GIAN-DON', ten: 'Cầu bê tông cốt thép dầm giản đơn', moTa: 'Mẫu minh họa, không phải định mức hay tiến độ chuẩn.',
  linhVuc: 'GT_CAU', nguon: 'NAP_SAN', maDuAnGoc: null, phienBan: 1, trangThai: 'DANG_DUNG', hopLe: true,
  soHangMuc: 2, soCongViec: 3, soThuMuc: 1, noiDung: content,
};

const catalog = { danhMuc: { linhVuc: [{ ma: 'GT_CAU', ten: 'Giao thông – cầu' }] } };
const manager = { vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_MAU_SUA', 'DU_AN_SUA'] }] };
const nobody = { vaiTro: [] };

const projectRoutes = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-1', name: 'Cầu thử', location: null, fundingSource: null, workGrade: null, investor: null, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
  '/api/du-an/p1/hop-dong': [],
  '/api/du-an/p1/nhan-su': [],
  '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
};

describe('M26-5: hình học và đường dẫn mẫu', () => {
  it('thanh tiến độ tính theo ngày làm việc; mốc không có bề rộng', () => {
    expect(barGeometry({ loai: 'CONG_VIEC', lechBatDauNgayLamViec: 10, thoiLuongNgayLamViec: 12 })).toEqual({ x: 10 * DAY_PX, width: 12 * DAY_PX });
    expect(barGeometry({ loai: 'MOC', lechBatDauNgayLamViec: 26, thoiLuongNgayLamViec: 0 })).toEqual({ x: 26 * DAY_PX, width: 0 });
    expect(taskSpanEnd({ loai: 'MOC', lechBatDauNgayLamViec: 26, thoiLuongNgayLamViec: 0 })).toBe(26);
    expect(relativeGanttWidth([{ loai: 'MOC', lechBatDauNgayLamViec: 26, thoiLuongNgayLamViec: 0 }])).toBe(28 * DAY_PX);
    expect(orderTree([{ ma: 'B', maCha: 'A', ten: 'con', thuTu: 0 }, { ma: 'A', maCha: null, ten: 'gốc', thuTu: 0 }]).map((node) => [node.ma, node.cap])).toEqual([['A', 0], ['B', 1]]);
    expect(ratioText(4500)).toBe('45% (4.500 phần vạn)');
    expect(isTemplateTab('boq')).toBe(true);
    expect(isTemplateTab('tao')).toBe(false);
  });

  it('đường dẫn mẫu không đè đường dẫn dự án', () => {
    expect(parseRoute('#/du-an-mau')).toEqual({ page: 'du-an-mau' });
    expect(parseRoute('#/du-an-mau/m1')).toEqual({ page: 'chi-tiet-du-an-mau', id: 'm1', tab: 'cay' });
    expect(parseRoute('#/du-an-mau/m1/boq')).toEqual({ page: 'chi-tiet-du-an-mau', id: 'm1', tab: 'boq' });
    expect(parseRoute('#/du-an-mau/m1/ho-so')).toEqual({ page: 'chi-tiet-du-an-mau', id: 'm1', tab: 'ho-so' });
    expect(parseRoute('#/du-an-mau/m1/khong-co')).toEqual({ page: 'chi-tiet-du-an-mau', id: 'm1', tab: 'cay' });
    expect(parseRoute('#/du-an-mau/m1/tao')).toEqual({ page: 'tao-tu-mau', id: 'm1' });
    expect(parseRoute('#/du-an/p1')).toEqual({ page: 'chi-tiet-du-an', id: 'p1' });
  });
});

describe('M26-5: danh sách và nút tạo từ mẫu', () => {
  it('danh sách hiện mẫu, mẫu hỏng và ô trống', async () => {
    mockServer({
      '/api/toi': manager,
      '/api/cau-hinh-khoi-tao-du-an': catalog,
      '/api/du-an-mau': [
        { id: 'm1', ma: 'MAU-CAU-GIAN-DON', ten: 'Cầu bê tông cốt thép dầm giản đơn', linhVuc: 'GT_CAU', moTa: null, nguon: 'NAP_SAN', trangThai: 'DANG_DUNG', phienBan: 1, hopLe: true, soHangMuc: 5, soCongViec: 7, soThuMuc: 4 },
        { id: 'm2', ma: 'MAU-HONG', ten: 'Mẫu hỏng', linhVuc: null, moTa: null, nguon: 'TU_DU_AN', trangThai: 'NHAP', phienBan: 1, hopLe: false, soHangMuc: 0, soCongViec: 0, soThuMuc: 0 },
      ],
    });
    const { unmount } = render(<ProjectTemplateListPage />);
    const table = await screen.findByRole('table', { name: 'Danh sách dự án mẫu' });
    expect(within(table).getByRole('link', { name: 'MAU-CAU-GIAN-DON' })).toHaveAttribute('href', '#/du-an-mau/m1');
    expect(within(table).getByText('Giao thông – cầu')).toBeInTheDocument();
    expect(within(table).getByText('Đang dùng')).toBeInTheDocument();
    expect(within(table).getByText('Nạp sẵn')).toBeInTheDocument();
    expect(screen.getByText('Nội dung không đọc được')).toBeInTheDocument();
    expect(screen.getByText(/Mẫu minh họa, không phải định mức hay tiến độ chuẩn/)).toBeInTheDocument();
    unmount();
    mockServer({ '/api/toi': nobody, '/api/cau-hinh-khoi-tao-du-an': catalog, '/api/du-an-mau': [] });
    render(<ProjectTemplateListPage />);
    expect(await screen.findByText('Chưa có dự án mẫu.')).toBeInTheDocument();
  });

  it('nút Tạo từ mẫu chỉ hiện khi đã tải người dùng và có quyền', async () => {
    const hidden = mockServer({ '/api/toi': nobody, '/api/du-an': [] });
    const first = render(<ProjectsPage />);
    expect(await screen.findByText('Bạn chưa được giao dự án nào.')).toBeInTheDocument();
    await waitFor(() => expect(hidden.calls.some((call) => call.url.includes('/toi'))).toBe(true));
    expect(screen.queryByRole('link', { name: 'Tạo từ mẫu' })).toBeNull();
    first.unmount();

    mockServer({ '/api/toi': { vaiTro: [{ vaiTro: 'PHONG_HOP_DONG', duAnId: null, quyen: ['DU_AN_SUA'] }] }, '/api/du-an': [] });
    const second = render(<ProjectsPage />);
    expect(await screen.findByRole('link', { name: 'Tạo từ mẫu' })).toHaveAttribute('href', '#/du-an-mau');
    second.unmount();

    mockServer({ '/api/toi': { vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_MAU_SUA'] }] }, '/api/du-an': [] });
    render(<ProjectsPage />);
    expect(await screen.findByRole('link', { name: 'Tạo từ mẫu' })).toBeInTheDocument();
  });
});

describe('M26-5: chi tiết mẫu', () => {
  it('cây, Gantt theo ngày làm việc, khối lượng không có tiền, hồ sơ để trống mục an toàn', async () => {
    const { calls } = mockServer({ '/api/toi': manager, '/api/du-an-mau/m1': detail, '/api/cau-hinh-khoi-tao-du-an': catalog, 'POST /api/du-an-mau/m1/luu-tru': { id: 'm1', trangThai: 'LUU_TRU' } });
    const view = render(<ProjectTemplateDetailPage id="m1" tab="cay" />);
    expect(await screen.findByRole('heading', { level: 1, name: /Cầu bê tông cốt thép dầm giản đơn/ })).toBeInTheDocument();
    expect(screen.getByText('Cầu mẫu')).toBeInTheDocument();
    expect(screen.getByText('Mố 1')).toBeInTheDocument();
    expect(screen.getAllByText('Ngày 0').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ngày làm việc kể từ khởi công').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Tạo dự án từ mẫu' })).toHaveAttribute('href', '#/du-an-mau/m1/tao');
    expect(screen.queryByRole('button', { name: 'Bắt đầu dùng' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\d\s*đồng/);
    view.rerender(<ProjectTemplateDetailPage id="m1" tab="boq" />);
    expect(await screen.findByText('45% (4.500 phần vạn)')).toBeInTheDocument();
    expect(screen.getByText(/không tạo hợp đồng, không có đơn giá/)).toBeInTheDocument();
    expect(screen.getByText('Xi măng minh họa (MAU-XM)')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d\s*đồng/);
    view.rerender(<ProjectTemplateDetailPage id="m1" tab="ho-so" />);
    expect(await screen.findByText(/phân hệ an toàn \(M23\) chưa có/)).toBeInTheDocument();
    expect(screen.getByText('Hồ sơ cầu')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('không tạo được dự án');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu trữ' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url.includes('/luu-tru'))).toBe(true));
  });

  it('không có quyền thì không thấy nút lưu trữ hay tạo dự án', async () => {
    const { calls } = mockServer({ '/api/toi': nobody, '/api/du-an-mau/m1': detail, '/api/cau-hinh-khoi-tao-du-an': catalog });
    render(<ProjectTemplateDetailPage id="m1" tab="cay" />);
    expect(await screen.findByText('Cầu mẫu')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((call) => call.url.includes('/toi'))).toBe(true));
    expect(screen.queryByRole('link', { name: 'Tạo dự án từ mẫu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu trữ' })).toBeNull();
  });
});

describe('M26-5: tạo dự án từ mẫu', () => {
  it('thiếu mã thì không gọi xem trước; đủ bước thì tạo và có đường dẫn', async () => {
    const { calls } = mockServer({
      '/api/toi': manager,
      '/api/du-an-mau/m1': detail,
      '/api/doi-tac': [{ id: 'dt1', name: 'Chủ đầu tư giả', roles: ['CHU_DAU_TU'] }, { id: 'dt2', name: 'Nhà cung cấp giả', roles: ['NHA_CUNG_CAP'] }],
      'POST /api/du-an-mau/m1/xem-truoc': { soHangMuc: 2, soCongViec: 3, soThuMuc: 1, ngayKhoiCong: '2026-12-07', ngayBatDau: '2026-12-07', ngayKetThuc: '2026-12-18' },
      'POST /api/du-an-mau/m1/tao-du-an': { duAnId: 'p9', ma: 'DA-MOI', ten: 'Cầu mới' },
    });
    render(<CreateFromTemplatePage id="m1" />);
    const preview = await screen.findByRole('button', { name: 'Xem trước' });
    fireEvent.click(preview);
    expect(calls.filter((call) => call.url.includes('xem-truoc'))).toHaveLength(0);
    fireEvent.submit(preview.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cần nhập mã, tên và ngày khởi công.');
    expect(calls.filter((call) => call.url.includes('xem-truoc'))).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Mã dự án'), { target: { value: 'DA-MOI' } });
    fireEvent.change(screen.getByLabelText('Tên dự án'), { target: { value: 'Cầu mới' } });
    fireEvent.change(screen.getByLabelText('Ngày khởi công'), { target: { value: '2026-12-07' } });
    expect(await screen.findByRole('option', { name: 'Chủ đầu tư giả' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Nhà cung cấp giả' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    expect(await screen.findByText(/Sẽ tạo 2 hạng mục, 3 công việc, 1 thư mục/)).toBeInTheDocument();
    expect(screen.getByText(/07\/12\/2026/)).toBeInTheDocument();
    expect(calls.filter((call) => call.url.includes('tao-du-an'))).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo dự án' }));
    expect(await screen.findByRole('link', { name: 'Mở dự án DA-MOI' })).toHaveAttribute('href', '#/du-an/p9');
    const sent = calls.find((call) => call.method === 'POST' && call.url.includes('tao-du-an'));
    expect(JSON.parse(String(sent?.body))).toMatchObject({ ma: 'DA-MOI', ten: 'Cầu mới', ngayKhoiCong: '2026-12-07' });
  });

  it('không có quyền tạo dự án thì không hiện bước', async () => {
    mockServer({ '/api/toi': { vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_MAU_SUA'] }] }, '/api/du-an-mau/m1': detail });
    render(<CreateFromTemplatePage id="m1" />);
    expect(await screen.findByText('Bạn không có quyền tạo dự án.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem trước' })).toBeNull();
  });
});

describe('M26-5: lưu dự án thành mẫu', () => {
  it('chưa chọn phần thì không gửi; chọn phần thì gửi đúng danh sách', async () => {
    const { calls } = mockServer({
      '/api/toi': manager,
      ...projectRoutes,
      '/api/cau-hinh-khoi-tao-du-an': catalog,
      'POST /api/du-an/p1/luu-thanh-mau': { id: 'm-new', ma: 'MAU-DA-1', ten: 'Mẫu từ Cầu thử', ghiChu: null },
    });
    render(<ProjectDetailPage id="p1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu dự án này thành mẫu' }));
    const dialog = screen.getByRole('dialog');
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes).toHaveLength(9);
    for (const box of boxes) fireEvent.click(box);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thành mẫu' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ít nhất một phần');
    expect(calls.filter((call) => call.url.includes('luu-thanh-mau'))).toHaveLength(0);
    fireEvent.click(boxes[0]!);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu thành mẫu' }));
    await waitFor(() => expect(calls.some((call) => call.url.includes('luu-thanh-mau'))).toBe(true));
    const sent = calls.find((call) => call.url.includes('luu-thanh-mau'));
    expect(JSON.parse(String(sent?.body))).toMatchObject({ ma: 'MAU-DA-1', ten: 'Mẫu từ Cầu thử', moTa: null, phan: ['CAY_HANG_MUC'] });
    expect(JSON.parse(String(sent?.body)).linhVuc).toBeUndefined();
    expect(await within(dialog).findByRole('link', { name: 'Mở mẫu MAU-DA-1' })).toHaveAttribute('href', '#/du-an-mau/m-new');
  });

  it('không có quyền thì không thấy nút lưu thành mẫu', async () => {
    const { calls } = mockServer({ '/api/toi': nobody, ...projectRoutes });
    render(<ProjectDetailPage id="p1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Cầu thử' })).toBeInTheDocument();
    await waitFor(() => expect(calls.some((call) => call.url.includes('/toi'))).toBe(true));
    expect(screen.queryByRole('button', { name: 'Lưu dự án này thành mẫu' })).toBeNull();
    expect(document.body.textContent).not.toContain('DAC_BIET');
  });
});
