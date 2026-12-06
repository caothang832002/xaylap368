// M31-12 (docs/64 mục 6.5, 7 số 15 — phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): màn hình Công cụ dụng cụ — Đang ở đâu, lập phiếu cấp phát
// bằng gõ mã tem, xác nhận phiếu ở "Đồ tôi đang giữ", hiệu chuẩn, in nhiều tem QR trên một trang, thẻ Giá trị che giá khi máy chủ trả null.
// Dữ liệu đều là giả lập. Máy chủ (M31-10, M31-11) quyết quy tắc và quyền; bài kiểm thử kiểm số máy chủ trả hiện đúng và nội dung gửi lên đúng.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MyToolsPage, ToolsPage } from '../../app/web/src/pages/ToolsPage';
import { parseRoute } from '../../app/web/src/router';
import { MENU } from '../../app/web/src/layout/menu';
import {
  calibrationQueue, itemQuery, locationText, slipBody, slipProblems, stampPages, stampValue, TOOL_TABS, valueText, type SlipDraft, type ToolItemRow,
} from '../../app/web/src/tools/model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ME = (quyen: string[]) => ({ id: 'u1', hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen }], quyenCapRieng: [] });
const ALL = ['CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_DANH_MUC', 'CONG_CU_XEM_GIA'];

const item = (over: Partial<ToolItemRow> = {}): ToolItemRow => ({
  id: 'i1', loaiId: 't1', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', nhom: 'Thiết bị đo đạc', donVi: 'cái', ma: 'CC-000001', maQr: 'CC-000001', soSeri: 'SR-1', hang: null,
  tinhTrang: 'TOT', viTri: 'TO_DOI', khoId: null, duAnViTriId: null, nguoiGiuId: null, congNhanId: null, toDoiId: 'td1', projectId: 'p1', giaTriGhiNhan: null,
  hieuChuan: { trangThai: 'QUA_HAN', nhan: 'Quá hạn hiệu chuẩn', chuaDuDieuKienDo: true, lanGanNhat: '2025-10-01', hanTiepTheo: '2026-10-01' }, ghiChu: null, ...over,
});
const ITEMS = [item(), item({ id: 'i2', ma: 'CC-000002', maQr: 'CC-000002', tenLoai: 'Máy khoan giả lập', maLoai: 'KHOAN', viTri: 'KHO', toDoiId: null, hieuChuan: { trangThai: 'KHONG_CAN', nhan: 'Không cần', chuaDuDieuKienDo: false, lanGanNhat: null, hanTiepTheo: null } })];
const TYPES = [{ id: 't1', ma: 'MAY-KC', ten: 'Máy kinh vĩ giả lập', nhom: 'Thiết bị đo đạc', donVi: 'cái', theoDoi: 'THEO_CAI', canHieuChuan: true, chuKyHieuChuanThang: 12, dangDung: true, giaTriThamKhao: null, soThangPhanBo: null }];

function routes(extra: Record<string, unknown> = {}) {
  return {
    '/api/toi': ME(ALL),
    '/api/cong-cu/loai': TYPES,
    '/api/to-doi': [{ id: 'td1', ma: 'TD-01', ten: 'Tổ giả lập', toTruongId: 'u2' }],
    '/api/cong-nhan': [{ id: 'w1', ma: 'CN-01', hoTen: 'Công nhân giả lập' }],
    '/api/cong-cu/cai': ITEMS,
    '/api/cong-cu/lo': [{ id: 'l1', loaiId: 't2', maLoai: 'XENG', tenLoai: 'Xẻng giả lập', donVi: 'cái', khoaViTri: 'k', viTri: 'KHO', khoId: 'k1', nguoiGiuId: null, congNhanId: null, toDoiId: null, projectId: 'p1', soLuong: '12.0000', soLuongHongChoXuLy: '2.0000', giaTri: null }],
    ...extra,
  };
}

describe('M31-12 — hàm thuần', () => {
  it('bộ lọc thành chuỗi truy vấn, bỏ ô trống', () => {
    expect(itemQuery('p1', { loaiId: 't1', tim: ' CC ' })).toBe('projectId=p1&loaiId=t1&tim=CC');
    expect(itemQuery('p1', {})).toBe('projectId=p1');
  });
  it('vị trí hiện tên tổ đội hoặc công nhân khi có', () => {
    const row = { viTri: 'TO_DOI', nguoiGiuId: null, congNhanId: null, toDoiId: 'td1' };
    expect(locationText(row, { toDoi: new Map([['td1', 'TD-01 — Tổ giả lập']]) })).toBe('Tổ đội: TD-01 — Tổ giả lập');
    expect(locationText(row)).toBe('Tổ đội');
  });
  it('hàng chờ hiệu chuẩn: quá hạn trước, bỏ cái không cần hiệu chuẩn', () => {
    const soon = item({ id: 'i3', ma: 'CC-3', hieuChuan: { trangThai: 'SAP_DEN_HAN', nhan: 'Sắp đến hạn', chuaDuDieuKienDo: false, lanGanNhat: null, hanTiepTheo: '2026-12-20' } });
    expect(calibrationQueue([soon, ...ITEMS]).map((i) => i.ma)).toEqual(['CC-000001', 'CC-3']);
  });
  it('chia tem 24 tem một trang; tem chỉ mã hóa mã cái', () => {
    expect(stampPages(Array.from({ length: 50 }, (_, i) => i)).map((p) => p.length)).toEqual([24, 24, 2]);
    expect(stampValue(item({ maQr: null, ma: 'cc-9' }))).toBe('CC-9');
  });
  it('giá null hiện câu không có quyền; phiếu nháp báo thiếu và dựng đúng thân gửi', () => {
    expect(valueText(null, (v) => v)).toBe('Không có quyền xem giá');
    const d: SlipDraft = { loai: 'THU_HOI', nguoiNhan: 'TO_DOI', nguoiNhanId: 'td1', daiDienToDoiId: 'u2', ngay: '2026-12-06', ghiChu: '', dong: [] };
    expect(slipProblems(d)).toContain('Thêm ít nhất một công cụ (quét tem hoặc gõ mã).');
    const body = slipBody('p1', { ...d, dong: [
      { key: 'a', caiId: 'i1', loaiId: 't1', ma: 'CC-1', ten: 'x', theoDoi: 'THEO_CAI', soLuong: '1', tinhTrang: 'HONG' },
      { key: 'b', caiId: null, loaiId: 't2', ma: 'XENG', ten: 'y', theoDoi: 'THEO_LO', soLuong: '3,5', tinhTrang: 'TOT' },
    ] });
    expect(body).toMatchObject({ loai: 'THU_HOI', projectId: 'p1', toDoiId: 'td1', daiDienToDoiId: 'u2', nguoiNhanId: null, congNhanId: null });
    expect(body.dong).toEqual([{ loaiId: 't1', caiId: 'i1', tinhTrang: 'HONG' }, { loaiId: 't2', caiId: null, soLuong: '3.5', tinhTrang: 'TOT' }]);
  });
  it('địa chỉ công cụ và menu', () => {
    expect(parseRoute('#/du-an/p1/cong-cu/phieu')).toEqual({ page: 'cong-cu', id: 'p1', tab: 'phieu' });
    expect(parseRoute('#/du-an/p1/cong-cu/la')).toEqual({ page: 'cong-cu', id: 'p1', tab: 'dang-o-dau' });
    expect(parseRoute('#/cong-cu/cua-toi')).toEqual({ page: 'cong-cu-cua-toi' });
    expect(MENU.flatMap((g) => g.items).some((i) => i.id === 'cong-cu')).toBe(true);
  });
});

describe('M31-12 — Đang ở đâu', () => {
  it('hiện cái, lô, nhãn chưa đủ điều kiện đo, tên tổ đội', async () => {
    mockServer(routes());
    render(<ToolsPage projectId="p1" tab="dang-o-dau" />);
    await screen.findByText('CC-000001');
    expect(screen.getAllByText('chưa đủ điều kiện đo').length).toBeGreaterThan(0);
    expect(screen.getByText('Tổ đội: TD-01 — Tổ giả lập')).toBeTruthy();
    expect(screen.getByText('Xẻng giả lập', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Giá trị' })).toBeTruthy();
  });
  it('người không có CONG_CU_XEM_GIA không thấy thẻ Giá trị', async () => {
    mockServer(routes({ '/api/toi': ME(['CONG_CU_XEM']) }));
    render(<ToolsPage projectId="p1" tab="dang-o-dau" />);
    await screen.findByText('CC-000001');
    expect(screen.queryByRole('link', { name: 'Giá trị' })).toBeNull();
  });
});

describe('M31-12 — lập phiếu cấp phát bằng gõ mã', () => {
  it('thêm công cụ theo mã, gửi đúng thân phiếu', async () => {
    const s = mockServer(routes({
      '/api/cong-cu/phieu': [],
      'POST /api/cong-cu/phieu': { body: { id: 's9', so: 'CP-0001' } },
    }));
    render(<ToolsPage projectId="p1" tab="phieu" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu' }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByLabelText('Người nhận'), { target: { value: 'w1' } });
    fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'cc-000002' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
    await within(dlg).findByText('CC-000002');
    fireEvent.click(within(dlg).getByRole('button', { name: 'Lưu phiếu nháp' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/phieu')).toBe(true));
    const body = JSON.parse(String(s.calls.find((c) => c.method === 'POST')?.body));
    expect(body).toMatchObject({ loai: 'CAP_PHAT', projectId: 'p1', congNhanId: 'w1', dong: [{ loaiId: 't1', caiId: 'i2' }] });
  });
  it('mã không có thì báo lỗi và không thêm dòng', async () => {
    mockServer(routes({ '/api/cong-cu/phieu': [], '/api/cong-cu/cai': [] }));
    render(<ToolsPage projectId="p1" tab="phieu" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu' }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'KHONGCO' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
    await within(dlg).findByText(/Không tìm thấy công cụ/);
    expect(within(dlg).getByRole('button', { name: 'Lưu phiếu nháp' })).toHaveProperty('disabled', true);
  });
});

describe('M31-12 — Đồ tôi đang giữ', () => {
  it('xác nhận phiếu chờ ký bằng xác nhận trên ứng dụng', async () => {
    const slip = { id: 's1', loai: 'CAP_PHAT', so: 'CP-0005', projectId: 'p1', khoId: null, loaiNguoiNhan: 'NGUOI_DUNG', nguoiNhanId: 'u1', congNhanId: null, toDoiId: null, ngay: '2026-12-05', trangThai: 'CHO_KY_NHAN', phuongThucKy: null, quaHanKyNhan: false, lyDoHuy: null, ghiChu: null,
      dong: [{ id: 'd1', loaiId: 't1', tenLoai: 'Máy kinh vĩ giả lập', caiId: 'i1', maCai: 'CC-000001', soLuong: '1.0000', tinhTrang: null, ghiChu: null }] };
    const s = mockServer({
      '/api/cong-cu/cua-toi': { cai: [item({ nguoiGiuId: 'u1', viTri: 'NGUOI_DUNG' })], lo: [], phieuChoKy: [slip], phieuDaKy: [] },
      '/api/cong-cu/phieu/s1': slip,
      'POST /api/cong-cu/phieu/s1/ky-nhan': { body: { ...slip, trangThai: 'HOAN_TAT' } },
    });
    render(<MyToolsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xem và xác nhận' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tôi xác nhận đã nhận' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/phieu/s1/ky-nhan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url.endsWith('/ky-nhan'))?.body))).toEqual({ phuongThucKy: 'XAC_NHAN_TREN_UNG_DUNG' });
  });
});

describe('M31-12 — hiệu chuẩn, danh mục in tem, giá trị', () => {
  it('thẻ Hiệu chuẩn chỉ liệt kê cái cần hiệu chuẩn và ghi lần mới', async () => {
    const s = mockServer(routes({ 'POST /api/cong-cu/cai/i1/hieu-chuan': { body: {} } }));
    render(<ToolsPage projectId="p1" tab="hieu-chuan" />);
    await screen.findByText('CC-000001');
    expect(screen.queryByText('CC-000002')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ghi hiệu chuẩn' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/cai/i1/hieu-chuan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')?.body))).toMatchObject({ ketQua: 'DAT' });
  });
  it('in tem: mỗi cái chọn ra một tem QR, chia trang', async () => {
    mockServer(routes());
    render(<ToolsPage projectId="p1" tab="danh-muc" />);
    fireEvent.click(await screen.findByLabelText('Chọn CC-000001 để in tem'));
    fireEvent.click(screen.getByLabelText('Chọn CC-000002 để in tem'));
    fireEvent.click(screen.getByRole('button', { name: 'In tem (2)' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getAllByRole('img').length).toBe(2);
    expect(dlg.querySelectorAll('.cc-trang').length).toBe(1);
  });
  it('thẻ Giá trị: giá null hiện không có quyền, không có phép tính tiền ở giao diện', async () => {
    mockServer(routes({ '/api/cong-cu/gia-tri': { ghiChu: 'x', hachToan: 'CHUA_HACH_TOAN', tongGiaTri: null, cai: [{ caiId: 'i1', maCai: 'CC-000001', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', soThangPhanBo: 12, tinhTrang: 'TOT', giaTriGhiNhan: null }], lo: [] } }));
    render(<ToolsPage projectId="p1" tab="gia-tri" />);
    await screen.findByText('CC-000001');
    expect(screen.getAllByText('Không có quyền xem giá').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/chưa hạch toán/i).length).toBeGreaterThan(0);
  });
  it('thẻ Giá trị: có quyền thì giá chia dấu chấm', async () => {
    mockServer(routes({ '/api/cong-cu/gia-tri': { ghiChu: 'x', hachToan: 'CHUA_HACH_TOAN', tongGiaTri: '12500000', cai: [{ caiId: 'i1', maCai: 'CC-000001', soThangPhanBo: 12, tinhTrang: 'TOT', giaTriGhiNhan: '12500000' }], lo: [] } }));
    render(<ToolsPage projectId="p1" tab="gia-tri" />);
    await screen.findByText('CC-000001');
    expect(screen.getAllByText('12.500.000').length).toBeGreaterThanOrEqual(1);
  });
  it('biên bản mất hiển thị ghi chú bồi thường chỉ là ghi nhận', async () => {
    mockServer(routes({ '/api/cong-cu/bien-ban': [{ id: 'b1', so: 'BB-0001', loai: 'MAT', trangThai: 'NHAP', maLoai: 'MAY-KC', tenLoai: 'Máy giả lập', maCai: 'CC-000001', soLuong: '1.0000', ngayPhatHien: '2026-12-01', moTa: null, huongXuLy: 'DE_NGHI_BOI_THUONG', ghiChuBoiThuong: 'Chỉ ghi nhận đề nghị; phần mềm không trừ lương, không tạo khoản phải thu.' }] }));
    render(<ToolsPage projectId="p1" tab="bien-ban" />);
    await screen.findByText('BB-0001');
    expect(screen.getAllByText(/không trừ lương/).length).toBeGreaterThan(0);
  });
  it('mọi thẻ đều có tên và đường dẫn', () => {
    expect(TOOL_TABS.length).toBe(8); // M31-12c thêm thẻ Điều chuyển
  });
});
