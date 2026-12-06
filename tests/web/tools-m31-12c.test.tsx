// M31-12c (docs/64 mục 4.7, 6 số 5–7, 7 số 15 — phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): điều chuyển hai bước (lập, gửi, nhận đủ, nhận thiếu, hủy),
// khối "Công cụ đang giữ", Quản trị → Công cụ dụng cụ (cấu hình congCu, loại công cụ, nhập đầu kỳ Excel xem trước rồi ghi). Dữ liệu giả lập; máy chủ
// (M31-10, M31-11) quyết quy tắc, bài kiểm thử kiểm điều máy chủ trả hiện đúng và nội dung gửi lên đúng.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs, ADMIN_TAB_PERMISSION } from '../../app/web/src/admin/model';
import { ToolsPage } from '../../app/web/src/pages/ToolsPage';
import { HeldTools } from '../../app/web/src/tools/HeldTools';
import { ToolsAdminTab } from '../../app/web/src/tools/ToolsAdmin';
import {
  configProblems, destinationFields, groupsFromText, heldQuery, receiveBody, receiveProblems, receiveShortage, TOOL_TABS, transferBody, transferProblems, typeBody, typeProblems,
  type ToolConfigView, type TransferDraft, type TransferLine,
} from '../../app/web/src/tools/model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ME = (quyen: string[]) => ({ id: 'u1', hoTen: 'Thủ kho giả lập', vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen }], quyenCapRieng: [] });
const ALL = ['CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_DANH_MUC'];
const ITEM = { id: 'i1', loaiId: 't1', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', ma: 'CC-000001', maQr: 'CC-000001', soSeri: null, hang: null, tinhTrang: 'TOT', viTri: 'DU_AN', khoId: null, duAnViTriId: 'p1', nguoiGiuId: null, congNhanId: null, toDoiId: null, projectId: 'p1', giaTriGhiNhan: null, ghiChu: null };
const PLACES = {
  '/api/kho': [{ id: 'k1', ma: 'KHO-GL', ten: 'Kho công ty giả lập', projectId: null }],
  '/api/du-an': [{ id: 'p1', code: 'DA-GL1', name: 'Dự án giả lập 1' }, { id: 'p2', code: 'DA-GL2', name: 'Dự án giả lập 2' }],
};
const LINES: TransferLine[] = [
  { id: 'd1', loaiId: 't1', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', donVi: 'cái', theoDoi: 'THEO_CAI', caiId: 'i1', maCai: 'CC-000001', soLuongGui: '1.0000', soLuongNhan: null, soLuongThieu: null, ghiChu: null },
  { id: 'd2', loaiId: 't2', maLoai: 'XENG', tenLoai: 'Xẻng giả lập', donVi: 'cái', theoDoi: 'THEO_LO', caiId: null, soLuongGui: '10.0000', soLuongNhan: null, soLuongThieu: null, ghiChu: null },
];
const HEAD = { id: 'x1', so: 'DC-0001', tuViTri: 'DU_AN', tuKhoId: null, tuDuAnId: 'p1', denViTri: 'KHO', denKhoId: 'k1', denDuAnId: null, ngay: '2026-12-07', trangThai: 'NHAP', xuLyThieu: null, lyDoHuy: null, ghiChu: null };
const base = (extra: Record<string, unknown> = {}) => ({
  '/api/toi': ME(ALL), '/api/cong-cu/loai': [], '/api/to-doi': [], '/api/cong-nhan': [], '/api/cong-cu/cai': [ITEM], '/api/cong-cu/lo': [], ...PLACES, ...extra,
});

describe('M31-12c — hàm thuần (điều chuyển)', () => {
  it('có thẻ Điều chuyển ngay sau Phiếu', () => {
    expect(TOOL_TABS.indexOf('dieu-chuyen')).toBe(TOOL_TABS.indexOf('phieu') + 1);
  });
  it('nơi nhận tách thành kho hoặc dự án, đúng một trong hai', () => {
    expect(destinationFields('KHO:k1')).toEqual({ denKhoId: 'k1', denDuAnId: null });
    expect(destinationFields('DU_AN:p2')).toEqual({ denKhoId: null, denDuAnId: 'p2' });
    expect(destinationFields('')).toEqual({ denKhoId: null, denDuAnId: null });
  });
  it('phiếu: báo thiếu nơi nhận, nơi nhận trùng nơi gửi, không có dòng, số lô sai', () => {
    const d: TransferDraft = { den: '', ngay: '2026-12-07', ghiChu: '', dong: [] };
    expect(transferProblems(d, 'DU_AN:p1')).toEqual(['Chọn nơi nhận.', 'Thêm ít nhất một công cụ (quét tem hoặc gõ mã).']);
    expect(transferProblems({ ...d, den: 'DU_AN:p1' }, 'DU_AN:p1')).toContain('Nơi gửi và nơi nhận phải khác nhau.');
    const lot = { key: 'a', caiId: null, loaiId: 't2', ma: 'XENG', ten: 'Xẻng', theoDoi: 'THEO_LO' as const, soLuong: '0' };
    expect(transferProblems({ ...d, den: 'KHO:k1', dong: [lot] }, 'DU_AN:p1')).toEqual(['Dòng XENG: số lượng phải là số lớn hơn 0.']);
    expect(transferProblems({ ...d, den: 'KHO:k1', dong: [{ ...lot, soLuong: '2,5' }] }, 'DU_AN:p1')).toEqual([]);
  });
  it('thân phiếu: cái không gửi số lượng, lô dùng dấu chấm', () => {
    const d: TransferDraft = {
      den: 'KHO:k1', ngay: '2026-12-07', ghiChu: ' chuyển kho ',
      dong: [
        { key: 'a', caiId: 'i1', loaiId: 't1', ma: 'CC-000001', ten: 'Máy', theoDoi: 'THEO_CAI', soLuong: '1' },
        { key: 'b', caiId: null, loaiId: 't2', ma: 'XENG', ten: 'Xẻng', theoDoi: 'THEO_LO', soLuong: '2,5' },
      ],
    };
    expect(transferBody({ projectId: 'p1' }, d)).toEqual({
      tuKhoId: null, tuDuAnId: 'p1', denKhoId: 'k1', denDuAnId: null, ngay: '2026-12-07', ghiChu: 'chuyển kho',
      dong: [{ loaiId: 't1', caiId: 'i1' }, { loaiId: 't2', caiId: null, soLuong: '2.5' }],
    });
  });
  it('nhận: mặc định nhận đủ; nhận ít hơn thì phải chọn cách xử lý phần thiếu', () => {
    expect(receiveShortage(LINES, {})).toBe(0);
    expect(receiveProblems(LINES, {}, '')).toEqual([]);
    expect(receiveBody(LINES, {}, '', '')).toEqual({ ghiChu: null });
    expect(receiveShortage(LINES, { d2: '8' })).toBe(1);
    expect(receiveProblems(LINES, { d2: '8' }, '')).toEqual(['Nhận thiếu: chọn cách xử lý phần thiếu.']);
    expect(receiveBody(LINES, { d2: '8,5' }, 'BIEN_BAN_MAT', ' thiếu 1,5 ')).toEqual({ dong: [{ dongId: 'd2', soLuongNhan: '8.5' }], xuLyThieu: 'BIEN_BAN_MAT', ghiChu: 'thiếu 1,5' });
  });
  it('nhận: không vượt số gửi, cái chỉ 0 hoặc 1, không nhận số âm hay chữ', () => {
    expect(receiveProblems(LINES, { d2: '11' }, '')[0]).toMatch(/không được vượt số gửi/);
    expect(receiveProblems(LINES, { d1: '0.5' }, 'TRA_VE_NOI_GUI')[0]).toMatch(/chỉ nhận 0 hoặc 1/);
    expect(receiveProblems(LINES, { d2: '-1' }, '')[0]).toMatch(/số không âm/);
    expect(receiveProblems(LINES, { d2: 'abc' }, '')[0]).toMatch(/số không âm/);
  });
  it('khối đang giữ: truy vấn theo người, công nhân hoặc tổ; không có ai thì không truy vấn', () => {
    expect(heldQuery({ nguoiGiuId: 'u1' })).toBe('nguoiGiuId=u1');
    expect(heldQuery({ congNhanId: 'w1' })).toBe('congNhanId=w1');
    expect(heldQuery({ toDoiId: 'c1' })).toBe('toDoiId=c1');
    expect(heldQuery({})).toBeNull();
  });
});

describe('M31-12c — hàm thuần (cấu hình, loại công cụ)', () => {
  const CFG: ToolConfigView = {
    nhom: ['Dụng cụ cầm tay', 'Khác'], tienToMaCai: 'CC', tienToCapPhat: 'CP', tienToThuHoi: 'TH', tienToDieuChuyen: 'DC', tienToBienBan: 'BB', tienToKiemKe: 'KK',
    choPhepCapChoCongNhanKhongTaiKhoan: true, soNgayNhacHieuChuan: 15, chuKyKiemKeThang: 6,
  };
  it('nhóm nhập mỗi dòng một nhóm, bỏ dòng trống', () => {
    expect(groupsFromText(' A \r\n\n B\n')).toEqual(['A', 'B']);
  });
  it('cấu hình hợp lệ thì không báo gì; báo nhóm trùng, tiền tố sai, số ngày sai', () => {
    expect(configProblems(CFG)).toEqual([]);
    expect(configProblems({ ...CFG, nhom: [] })).toEqual(['Cần ít nhất một nhóm công cụ.']);
    expect(configProblems({ ...CFG, nhom: ['A', 'a'] })).toEqual(['Tên các nhóm công cụ không được trùng nhau.']);
    expect(configProblems({ ...CFG, tienToCapPhat: 'cp' })).toHaveLength(1);
    expect(configProblems({ ...CFG, soNgayNhacHieuChuan: 400 })).toHaveLength(1);
    expect(configProblems({ ...CFG, soNgayNhacHieuChuan: Number.NaN })).toHaveLength(1);
    expect(configProblems({ ...CFG, chuKyKiemKeThang: null })).toEqual([]);
    expect(configProblems({ ...CFG, chuKyKiemKeThang: 0 })).toHaveLength(1);
  });
  it('loại công cụ: báo thiếu, thân tạo có mã và cách theo dõi, thân sửa thì không', () => {
    const d = { ma: '', ten: '', nhom: '', donVi: 'cái', theoDoi: 'THEO_CAI' as const, canHieuChuan: false, chuKyHieuChuanThang: '', ghiChu: '' };
    expect(typeProblems(d, true)).toHaveLength(3);
    expect(typeProblems(d, false)).toHaveLength(2);
    const ok = { ...d, ma: ' MAY-KC ', ten: ' Máy kinh vĩ ', nhom: 'Thiết bị đo đạc', canHieuChuan: true, chuKyHieuChuanThang: '12' };
    expect(typeProblems(ok, true)).toEqual([]);
    expect(typeProblems({ ...ok, chuKyHieuChuanThang: '0' }, true)).toHaveLength(1);
    expect(typeBody(ok, true)).toMatchObject({ ma: 'MAY-KC', theoDoi: 'THEO_CAI', ten: 'Máy kinh vĩ', canHieuChuan: true, chuKyHieuChuanThang: 12 });
    const edit = typeBody({ ...ok, canHieuChuan: false }, false);
    expect(edit).not.toHaveProperty('ma');
    expect(edit).not.toHaveProperty('theoDoi');
    expect(edit).toMatchObject({ canHieuChuan: false, chuKyHieuChuanThang: null });
  });
  it('thẻ Công cụ dụng cụ ở Quản trị cần CONG_CU_DANH_MUC (ở bất kỳ dự án nào)', () => {
    expect(ADMIN_TAB_PERMISSION['cong-cu']).toBe('CONG_CU_DANH_MUC');
    const withRight = { id: 'u', hoTen: 'A', vaiTro: [{ vaiTro: 'PHONG_THIET_BI', duAnId: 'p1', quyen: ['CONG_CU_DANH_MUC'] }], quyenCapRieng: [] };
    expect(visibleAdminTabs(withRight as never)).toContain('cong-cu');
    const without = { id: 'u', hoTen: 'B', vaiTro: [{ vaiTro: 'THU_KHO', duAnId: 'p1', quyen: ['CONG_CU_XEM'] }], quyenCapRieng: [] };
    expect(visibleAdminTabs(without as never)).not.toContain('cong-cu');
  });
});

describe('M31-12c — điều chuyển hai bước', () => {
  it('lập phiếu: quét tem, chọn kho nhận, lưu nháp đúng thân', async () => {
    const s = mockServer(base({ '/api/cong-cu/dieu-chuyen': [], 'POST /api/cong-cu/dieu-chuyen': { body: HEAD } }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu điều chuyển' }));
    const dlg = await screen.findByRole('dialog');
    const save = within(dlg).getByRole('button', { name: 'Lưu phiếu nháp' });
    expect(save).toHaveProperty('disabled', true);
    await within(dlg).findByRole('option', { name: /KHO-GL/ });
    fireEvent.change(within(dlg).getByLabelText('Nơi nhận'), { target: { value: 'KHO:k1' } });
    fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'cc-000001' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
    await within(dlg).findByText(/CC-000001 — Máy kinh vĩ giả lập/);
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/dieu-chuyen')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')?.body))).toMatchObject({
      tuKhoId: null, tuDuAnId: 'p1', denKhoId: 'k1', denDuAnId: null, dong: [{ loaiId: 't1', caiId: 'i1' }],
    });
  });
  it('nơi nhận không liệt kê dự án đang chọn; quét trùng một cái thì báo', async () => {
    mockServer(base({ '/api/cong-cu/dieu-chuyen': [] }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập phiếu điều chuyển' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByRole('option', { name: /DA-GL2/ });
    expect(within(dlg).queryByRole('option', { name: /DA-GL1/ })).toBeNull();
    for (let i = 0; i < 2; i += 1) {
      fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'CC-000001' } });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
      if (i === 0) await within(dlg).findByText(/CC-000001 — Máy/);
    }
    await within(dlg).findByText('Công cụ CC-000001 đã có trong phiếu.');
  });
  it('phiếu nháp: xác nhận gửi gọi đúng đường dẫn; hủy phải có lý do', async () => {
    const s = mockServer(base({
      '/api/cong-cu/dieu-chuyen': [HEAD], '/api/cong-cu/dieu-chuyen/x1': { ...HEAD, dong: LINES },
      'POST /api/cong-cu/dieu-chuyen/x1/gui': { body: { ...HEAD, trangThai: 'DANG_CHUYEN' } },
      'POST /api/cong-cu/dieu-chuyen/x1/huy': { body: { ...HEAD, trangThai: 'HUY' } },
    }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('link', { name: 'DC-0001' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/CC-000001 — Máy kinh vĩ giả lập: gửi 1/);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xác nhận gửi' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/dieu-chuyen/x1/gui')).toBe(true));
    fireEvent.click(within(dlg).getByRole('button', { name: 'Hủy phiếu' }));
    fireEvent.change(within(dlg).getByLabelText('Lý do hủy phiếu điều chuyển'), { target: { value: 'Đổi kế hoạch' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xác nhận hủy' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/dieu-chuyen/x1/huy')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url.endsWith('/huy'))?.body))).toEqual({ lyDo: 'Đổi kế hoạch' });
  });
  it('nhận đủ: không gửi số nhận, không có cách xử lý', async () => {
    const moving = { ...HEAD, trangThai: 'DANG_CHUYEN', dong: LINES };
    const s = mockServer(base({
      '/api/cong-cu/dieu-chuyen': [moving], '/api/cong-cu/dieu-chuyen/x1': moving,
      'POST /api/cong-cu/dieu-chuyen/x1/nhan': { body: { ...moving, trangThai: 'DA_NHAN' } },
    }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('link', { name: 'DC-0001' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận nhận' }));
    const dlg = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xác nhận đã nhận' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/dieu-chuyen/x1/nhan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url.endsWith('/nhan'))?.body))).toEqual({ ghiChu: null });
  });
  it('nhận thiếu: khóa nút đến khi chọn cách xử lý, rồi gửi số nhận và cách xử lý', async () => {
    const moving = { ...HEAD, trangThai: 'DANG_CHUYEN', dong: LINES };
    const s = mockServer(base({
      '/api/cong-cu/dieu-chuyen': [moving], '/api/cong-cu/dieu-chuyen/x1': moving,
      'POST /api/cong-cu/dieu-chuyen/x1/nhan': { body: { ...moving, trangThai: 'NHAN_THIEU' } },
    }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('link', { name: 'DC-0001' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận nhận' }));
    const dlg = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.change(within(dlg).getByLabelText(/Số nhận XENG/), { target: { value: '8' } });
    const ok = within(dlg).getByRole('button', { name: 'Xác nhận đã nhận' });
    expect(ok).toHaveProperty('disabled', true);
    fireEvent.change(within(dlg).getByLabelText('Cách xử lý phần thiếu'), { target: { value: 'BIEN_BAN_MAT' } });
    expect(ok).toHaveProperty('disabled', false);
    fireEvent.click(ok);
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/dieu-chuyen/x1/nhan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url.endsWith('/nhan'))?.body))).toEqual({ dong: [{ dongId: 'd2', soLuongNhan: '8' }], xuLyThieu: 'BIEN_BAN_MAT', ghiChu: null });
  });
  it('lỗi máy chủ khi nhận hiện nguyên văn', async () => {
    const moving = { ...HEAD, trangThai: 'DANG_CHUYEN', dong: LINES };
    mockServer(base({
      '/api/cong-cu/dieu-chuyen': [moving], '/api/cong-cu/dieu-chuyen/x1': moving,
      'POST /api/cong-cu/dieu-chuyen/x1/nhan': () => ({ status: 409, body: { message: 'Phiếu điều chuyển đã được nhận trước đó.' } }),
    }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('link', { name: 'DC-0001' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận nhận' }));
    const dlg = (await screen.findAllByRole('dialog')).at(-1)!;
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xác nhận đã nhận' }));
    await within(dlg).findByText('Phiếu điều chuyển đã được nhận trước đó.');
  });
  it('phiếu nhận thiếu hiện biên bản mất nháp đã lập và số thiếu', async () => {
    const short = {
      ...HEAD, trangThai: 'NHAN_THIEU', xuLyThieu: 'BIEN_BAN_MAT', bienBanMatNhap: [{ id: 'b1', so: 'BB-0007' }],
      dong: [{ ...LINES[1], soLuongNhan: '8.0000', soLuongThieu: '2.0000' }],
    };
    mockServer(base({ '/api/cong-cu/dieu-chuyen': [short], '/api/cong-cu/dieu-chuyen/x1': short }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    fireEvent.click(await screen.findByRole('link', { name: 'DC-0001' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/Biên bản mất nháp đã lập: BB-0007/);
    expect(within(dlg).getByText('thiếu 2')).toBeTruthy();
    expect(within(dlg).queryByRole('button', { name: 'Xác nhận nhận' })).toBeNull();
  });
  it('người chỉ có quyền xem không thấy nút lập phiếu', async () => {
    mockServer(base({ '/api/toi': ME(['CONG_CU_XEM']), '/api/cong-cu/dieu-chuyen': [HEAD] }));
    render(<ToolsPage projectId="p1" tab="dieu-chuyen" />);
    await screen.findByRole('link', { name: 'DC-0001' });
    expect(screen.queryByRole('button', { name: 'Lập phiếu điều chuyển' })).toBeNull();
  });
});

describe('M31-12c — khối "Công cụ đang giữ"', () => {
  it('hiện cái và lô của người giữ, truy vấn đúng', async () => {
    const s = mockServer({
      '/api/cong-cu/cai': [{ ...ITEM, viTri: 'CONG_NHAN', congNhanId: 'w1', hieuChuan: { chuaDuDieuKienDo: true, nhan: 'Quá hạn hiệu chuẩn', trangThai: 'QUA_HAN' } }],
      '/api/cong-cu/lo': [{ id: 'l1', loaiId: 't2', maLoai: 'XENG', tenLoai: 'Xẻng giả lập', donVi: 'cái', soLuong: '3.0000', soLuongHongChoXuLy: '0', viTri: 'CONG_NHAN', congNhanId: 'w1' }],
    });
    render(<HeldTools holder={{ congNhanId: 'w1' }} />);
    await screen.findByText('CC-000001');
    expect(screen.getByText('chưa đủ điều kiện đo')).toBeTruthy();
    expect(screen.getByText(/XENG Xẻng giả lập/)).toBeTruthy();
    expect(s.calls.map((c) => c.url).sort()).toEqual(['/api/cong-cu/cai?congNhanId=w1', '/api/cong-cu/lo?congNhanId=w1']);
  });
  it('không có quyền xem công cụ thì ẩn khối, hoặc báo rõ khi được yêu cầu', async () => {
    mockServer({ '/api/cong-cu/cai': () => ({ status: 403, body: { message: 'Bạn không có quyền xem công cụ dụng cụ.' } }), '/api/cong-cu/lo': () => ({ status: 403, body: { message: 'x' } }) });
    const hidden = render(<HeldTools holder={{ nguoiGiuId: 'u1' }} />);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(hidden.container.textContent).toBe('');
    hidden.unmount();
    render(<HeldTools holder={{ toDoiId: 'c1' }} explainDenied />);
    await screen.findByText('Bạn không có quyền xem công cụ dụng cụ.');
  });
  it('không biết người giữ thì không gọi máy chủ', async () => {
    const s = mockServer({});
    const r = render(<HeldTools holder={{}} />);
    await new Promise((res) => setTimeout(res, 10));
    expect(r.container.textContent).toBe('');
    expect(s.calls).toHaveLength(0);
  });
});

describe('M31-12c — Quản trị → Công cụ dụng cụ', () => {
  const CONFIG = {
    nhom: ['Dụng cụ cầm tay', 'Khác'], tienToMaCai: 'CC', tienToCapPhat: 'CP', tienToThuHoi: 'TH', tienToDieuChuyen: 'DC', tienToBienBan: 'BB', tienToKiemKe: 'KK',
    choPhepCapChoCongNhanKhongTaiKhoan: true, soNgayNhacHieuChuan: 15, chuKyKiemKeThang: 6,
    macDinh: { nhom: ['Mặc định'], tienToMaCai: 'CC', tienToCapPhat: 'CP', tienToThuHoi: 'TH', tienToDieuChuyen: 'DC', tienToBienBan: 'BB', tienToKiemKe: 'KK', choPhepCapChoCongNhanKhongTaiKhoan: true, soNgayNhacHieuChuan: 15, chuKyKiemKeThang: 6 },
  };
  const TYPE = { id: 't1', ma: 'MAY-KC', ten: 'Máy kinh vĩ giả lập', nhom: 'Dụng cụ cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI', canHieuChuan: false, chuKyHieuChuanThang: null, dangDung: true, giaTriThamKhao: null, soThangPhanBo: null };
  const adminBase = (extra: Record<string, unknown> = {}) => ({ '/api/cau-hinh-cong-cu': CONFIG, '/api/cong-cu/loai': [TYPE], ...PLACES, ...extra });

  it('đổi tiền tố và nhóm rồi lưu: gửi cấu hình không kèm khối mặc định', async () => {
    const s = mockServer(adminBase({ 'PUT /api/cau-hinh-cong-cu': { body: CONFIG } }));
    render(<ToolsAdminTab />);
    const save = await screen.findByRole('button', { name: 'Lưu cấu hình' });
    fireEvent.change(screen.getByLabelText('Tiền tố phiếu điều chuyển'), { target: { value: 'đc1' } });
    expect(screen.getByLabelText('Tiền tố phiếu điều chuyển')).toHaveProperty('value', 'ĐC1');
    expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).toBeNull(); // tiền tố có dấu: bị chặn
    expect(screen.getByLabelText('Cấu hình còn sai')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tiền tố phiếu điều chuyển'), { target: { value: 'dc2' } });
    fireEvent.change(screen.getByLabelText('Nhóm công cụ (mỗi dòng một nhóm)'), { target: { value: 'Nhóm A\n\nNhóm B' } });
    fireEvent.change(screen.getByLabelText('Chu kỳ kiểm kê gợi ý (tháng, để trống nếu không nhắc)'), { target: { value: '' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu cấu hình' }));
    expect(save).toBeDefined();
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = JSON.parse(String(s.calls.find((c) => c.method === 'PUT')?.body));
    expect(body).toMatchObject({ nhom: ['Nhóm A', 'Nhóm B'], tienToDieuChuyen: 'DC2', chuKyKiemKeThang: null, soNgayNhacHieuChuan: 15 });
    expect(body).not.toHaveProperty('macDinh');
  });
  it('"Đưa về mặc định" điền lại nhóm mặc định mà chưa lưu gì', async () => {
    const s = mockServer(adminBase());
    render(<ToolsAdminTab />);
    await screen.findByRole('button', { name: 'Lưu cấu hình' });
    fireEvent.click(screen.getByRole('button', { name: 'Đưa về mặc định' }));
    expect(screen.getByLabelText('Nhóm công cụ (mỗi dòng một nhóm)')).toHaveProperty('value', 'Mặc định');
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
  });
  it('thêm loại công cụ: chưa đủ thì khóa nút; đủ thì gửi đúng thân', async () => {
    const s = mockServer(adminBase({ 'POST /api/cong-cu/loai': { body: { ...TYPE, id: 't9' } } }));
    render(<ToolsAdminTab />);
    await screen.findByText('MAY-KC');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm loại công cụ' }));
    const dlg = await screen.findByRole('dialog');
    const save = within(dlg).getByRole('button', { name: 'Lưu loại công cụ' });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(within(dlg).getByLabelText('Mã loại'), { target: { value: 'XENG' } });
    fireEvent.change(within(dlg).getByLabelText('Tên loại'), { target: { value: 'Xẻng giả lập' } });
    fireEvent.change(within(dlg).getByLabelText('Cách theo dõi'), { target: { value: 'THEO_LO' } });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/loai')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')?.body))).toMatchObject({ ma: 'XENG', ten: 'Xẻng giả lập', nhom: 'Dụng cụ cầm tay', theoDoi: 'THEO_LO', canHieuChuan: false });
  });
  it('sửa loại không cho đổi mã, và ngừng dùng gọi PATCH dangDung', async () => {
    const s = mockServer(adminBase({ 'PATCH /api/cong-cu/loai/t1': { body: TYPE } }));
    render(<ToolsAdminTab />);
    await screen.findByText('MAY-KC');
    fireEvent.click(screen.getByRole('button', { name: 'Ngừng dùng' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'PATCH')?.body))).toEqual({ dangDung: false });
    fireEvent.click(screen.getByRole('button', { name: 'Sửa loại MAY-KC' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByLabelText('Mã loại')).toHaveProperty('disabled', true);
  });
  it('nhập đầu kỳ: xem trước có lỗi thì không ghi được; hết lỗi thì ghi với ?ghi=1', async () => {
    const preview = (loi: string[], daGhi = false) => ({
      trangTinh: 'Công cụ', soDongDoc: 2, soDongHopLe: loi.length ? 1 : 2, loi, daGhi, soCaiTao: daGhi ? 2 : 0, soDongLo: 0,
      xemTruoc: [{ dong: 2, maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', theoDoi: 'THEO_CAI', soLuong: '1.0000', maCai: null, tinhTrang: 'TOT', viTri: 'KHO' }],
    });
    let phase: 'loi' | 'ok' = 'loi';
    const s = mockServer(adminBase({
      'POST /api/cong-cu/nhap-dau-ky/excel': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('ghi=1') ? preview([], true) : preview(phase === 'loi' ? ['Dòng 3: không tìm thấy loại "ABC".'] : []) }),
    }));
    render(<ToolsAdminTab />);
    await screen.findByText('MAY-KC');
    const ghi = screen.getByRole('button', { name: 'Ghi nhập đầu kỳ' });
    expect(ghi).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Nơi nhận mặc định (nếu tệp không ghi cột nơi)'), { target: { value: 'KHO:k1' } });
    fireEvent.change(screen.getByLabelText('Chọn tệp Excel nhập đầu kỳ'), { target: { files: [new File(['x'], 'dau-ky.xlsx')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    await screen.findByText('Dòng 3: không tìm thấy loại "ABC".');
    expect(ghi).toHaveProperty('disabled', true);
    const first = s.calls.find((c) => c.method === 'POST')!;
    expect(first.url).toBe('/api/cong-cu/nhap-dau-ky/excel');
    expect((first.body as FormData).get('khoId')).toBe('k1');
    expect(((first.body as FormData).get('tep') as File).name).toBe('dau-ky.xlsx');
    phase = 'ok';
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    await waitFor(() => expect(ghi).toHaveProperty('disabled', false));
    fireEvent.click(ghi);
    await screen.findByText('Đã ghi: 2 cái và 0 dòng lô.');
    expect(s.calls.some((c) => c.url === '/api/cong-cu/nhap-dau-ky/excel?ghi=1')).toBe(true);
  });
});

describe('M31-12c — bảng điều phối tổ đội', () => {
  it('chọn tổ ở bộ lọc mở khối công cụ tổ đang giữ, không đổi tên hàng của bảng', async () => {
    const { DispatchPage } = await import('../../app/web/src/pages/DispatchPage');
    const s = mockServer({
      '/api/toi': { id: 'u1', hoTen: 'Điều phối', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DIEU_PHOI_SUA'] }], quyenCapRieng: [] },
      '/api/cau-hinh-may-thi-cong': { soTuanDieuPhoi: 2 }, '/api/dieu-dong': { dieuDong: [] }, '/api/may': [], '/api/may-tong-quan': { may: [] }, '/api/du-an': [],
      '/api/dieu-phoi/nhu-cau': { may: [], nhanCong: { tuan: [] } },
      '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', dangDung: true }],
      '/api/cong-cu/cai': [ITEM], '/api/cong-cu/lo': [],
    });
    render(<DispatchPage />);
    fireEvent.change(await screen.findByLabelText('Bảng'), { target: { value: 'TO_DOI' } });
    const pick = await screen.findByLabelText('Xem công cụ tổ đang giữ');
    await within(pick).findByRole('option', { name: 'TO-01 – Tổ sắt giả lập' });
    fireEvent.change(pick, { target: { value: 'c1' } });
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText('CC-000001');
    expect(s.calls.some((c) => c.url === '/api/cong-cu/cai?toDoiId=c1')).toBe(true);
    expect(screen.getAllByRole('rowheader').some((h) => h.textContent === 'TO-01 – Tổ sắt giả lập')).toBe(true);
  });
});
