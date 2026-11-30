// GL-6 (docs/59 mục 5, docs/60): danh sách dài của bộ công ty giả lập phải có phân trang và lọc — thẻ chấm công (hàng trăm thẻ
// mỗi dự án), phiếu kho, tồn kho (hơn trăm vật tư). Phân trang và lọc chỉ để hiển thị trên máy khách, không đổi số nào của máy chủ.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { PAGE_SIZE, pageRows } from '../../app/web/src/components/ui';
import { StockTabView, VouchersTab } from '../../app/web/src/pages/StockPage';
import { SheetList } from '../../app/web/src/pages/TimesheetPage';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const KEEPER = role('THU_KHO', ['KHO_XEM', 'KHO_NHAP_XUAT']);
const VIEWER = role('CHI_HUY_TRUONG', ['KHO_XEM']);
const WAREHOUSE = { id: 'k1', projectId: 'p1', ma: 'KCT-01', ten: 'Kho công trình giả lập', loai: 'CONG_TRINH' as const, diaDiem: null, dangDung: true };
const pad = (n: number) => String(n).padStart(3, '0');

const SHEETS = Array.from({ length: 120 }, (_, i) => ({
  id: `s${i + 1}`, ngay: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, ca: 'CA_1', toDoiId: 'c1', tenToDoi: `Tổ giả lập ${pad(i + 1)}`, trangThai: i % 3 === 0 ? 'CHO_DUYET' : 'DA_DUYET',
  nguoiLapId: 'u9', nguoiLap: 'Kỹ thuật giả lập', soCongNhan: 5, tongPhutThuong: 2400, tongPhutLamThem: 0, laDinhChinh: false, conHieuLuc: true,
}));
const STOCK_ROWS = Array.from({ length: 118 }, (_, i) => ({
  khoId: 'k1', vatTuId: `v${i + 1}`, ma: `VT-${pad(i + 1)}`, ten: i === 117 ? 'Cáp dự ứng lực giả lập' : `Vật tư giả lập ${pad(i + 1)}`, donVi: 'kg', nhom: null, soLuong: '10.0000', giaTri: null, giaBinhQuan: null,
}));
const VOUCHERS = Array.from({ length: 75 }, (_, i) => ({
  id: `pk${i + 1}`, projectId: 'p1', khoId: 'k1', loai: i < 60 ? 'PHIEU_XUAT' : 'PHIEU_NHAP', soPhieu: `PK-${pad(i + 1)}`, trangThai: i === 74 ? 'NHAP' : 'DA_GHI_SO', ngay: '2026-11-20T00:00:00.000Z',
  doiTuongXuat: i < 60 ? 'HANG_MUC' : null, toDoi: null, soChungTu: null, lyDo: null, soDong: 1,
}));

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);

describe('GL-6: cắt trang', () => {
  it('GL-6: trang đếm từ 1, mỗi trang 50 dòng; trang vượt quá thì về trang cuối; ít dòng thì một trang', () => {
    const rows = Array.from({ length: 120 }, (_, i) => i);
    expect(PAGE_SIZE).toBe(50);
    expect(pageRows(rows, 1).rows).toEqual(rows.slice(0, 50));
    expect(pageRows(rows, 3)).toEqual({ rows: rows.slice(100), page: 3 });
    expect(pageRows(rows, 9).page).toBe(3);
    expect(pageRows(rows, 0).page).toBe(1);
    expect(pageRows([], 2)).toEqual({ rows: [], page: 1 });
  });
});

describe('GL-6: danh sách dài có phân trang và lọc', () => {
  it('GL-6: 120 thẻ chấm công chia 3 trang; đổi bộ lọc thì về trang 1 và gửi bộ lọc lên máy chủ', async () => {
    const s = mockServer({ '/api/du-an/p1/cham-cong': SHEETS, '/api/to-doi': [] });
    render(<SheetList projectId="p1" canApprove={false} meId="u1" />);
    const table = await screen.findByRole('table', { name: 'Danh sách thẻ chấm công' });
    expect(bodyRows(table)).toHaveLength(50);
    const pager = screen.getByRole('navigation', { name: 'Phân trang' });
    expect(pager).toHaveTextContent('1–50 trong 120');
    // Tìm lại thanh phân trang trước mỗi lần bấm: danh sách tổ đội tải xong có thể dựng lại thanh (bài từng chập chờn khi máy bận).
    const nextPage = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Phân trang' })).getByRole('button', { name: 'Trang sau' }));
    nextPage();
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Phân trang' })).toHaveTextContent('51–100 trong 120'));
    nextPage();
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Phân trang' })).toHaveTextContent('101–120 trong 120'));
    expect(bodyRows(screen.getByRole('table', { name: 'Danh sách thẻ chấm công' }))).toHaveLength(20);
    expect(screen.getByText('Tổ giả lập 120')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'CHO_DUYET' } });
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/du-an/p1/cham-cong?trangThai=CHO_DUYET')).toBe(true));
    await waitFor(() => expect(screen.getByRole('navigation', { name: 'Phân trang' })).toHaveTextContent('1–50 trong 120'));
  });

  it('GL-6: tồn kho 118 vật tư có phân trang; tìm theo tên hoặc mã thì chỉ còn dòng khớp, không còn phân trang', async () => {
    mockServer({ '/api/toi': VIEWER, '/api/du-an/p1/ton-kho': { projectId: 'p1', daCheGia: true, kho: [{ kho: WAREHOUSE, dong: STOCK_ROWS }] } });
    render(<StockTabView projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Tồn kho Kho công trình giả lập' });
    expect(bodyRows(table)).toHaveLength(50);
    expect(screen.getByRole('navigation', { name: 'Phân trang' })).toHaveTextContent('1–50 trong 118');
    // Số tổng vẫn tính cả kho, không theo trang.
    expect(screen.getByText('Vật tư đang có tồn', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')).toHaveTextContent('118');
    fireEvent.change(screen.getByLabelText('Tìm vật tư'), { target: { value: 'dự ứng lực' } });
    await waitFor(() => expect(bodyRows(screen.getByRole('table', { name: 'Tồn kho Kho công trình giả lập' }))).toHaveLength(1));
    expect(screen.getByText('Cáp dự ứng lực giả lập')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Tìm vật tư'), { target: { value: 'vt-00' } });
    await waitFor(() => expect(bodyRows(screen.getByRole('table', { name: 'Tồn kho Kho công trình giả lập' }))).toHaveLength(9));
    fireEvent.change(screen.getByLabelText('Tìm vật tư'), { target: { value: 'không có vật tư này' } });
    expect(await screen.findByText('Không có vật tư nào khớp từ tìm.')).toBeInTheDocument();
  });

  it('GL-6: 75 phiếu kho có phân trang; lọc theo loại phiếu và trạng thái', async () => {
    mockServer({ '/api/toi': KEEPER, '/api/kho?projectId=p1': [WAREHOUSE], '/api/kho/k1/phieu': VOUCHERS, '/api/kho/k1/don-mua-cho-nhap': [], '/api/kho/k1/ton': { dong: [] }, '/api/kho/k1/so-kho*': { dong: [], daCheGia: true }, '/api/du-an/p1/hang-muc': [], '/api/du-an/p1/hop-dong': [] });
    render(<VouchersTab projectId="p1" warehouseId="k1" />);
    const table = await screen.findByRole('table', { name: 'Phiếu kho của Kho công trình giả lập' });
    expect(bodyRows(table)).toHaveLength(50);
    expect(screen.getByRole('navigation', { name: 'Phân trang' })).toHaveTextContent('1–50 trong 75');
    const filters = screen.getByRole('group', { name: 'Lọc phiếu kho' });
    fireEvent.change(within(filters).getByLabelText('Loại phiếu'), { target: { value: 'PHIEU_NHAP' } });
    await waitFor(() => expect(bodyRows(screen.getByRole('table', { name: 'Phiếu kho của Kho công trình giả lập' }))).toHaveLength(15));
    expect(screen.queryByRole('navigation', { name: 'Phân trang' })).toBeNull();
    fireEvent.change(within(filters).getByLabelText('Trạng thái phiếu'), { target: { value: 'NHAP' } });
    await waitFor(() => expect(bodyRows(screen.getByRole('table', { name: 'Phiếu kho của Kho công trình giả lập' }))).toHaveLength(1));
    expect(screen.getByRole('link', { name: 'PK-075' })).toBeInTheDocument();
    fireEvent.change(within(filters).getByLabelText('Loại phiếu'), { target: { value: 'KIEM_KE' } });
    expect(await screen.findByText('Không có phiếu nào khớp bộ lọc.')).toBeInTheDocument();
  });
});
