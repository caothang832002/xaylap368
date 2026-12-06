// M31-12b (docs/64 mục 4.7, 6.5, 7 số 13 và 15 — phần công cụ; PL-79 — đề xuất, CHUA-DOI-CHIEU): kiểm kê bằng quét (đếm, trình, duyệt), biên bản hỏng – mất
// (lập, xác nhận, nhắc "đề nghị bồi thường chỉ ghi nhận"), ký nhận bằng chữ ký vẽ trên màn hình. Dữ liệu giả lập; máy chủ (M31-10, M31-11) quyết quy tắc,
// bài kiểm thử kiểm điều máy chủ trả hiện đúng và nội dung gửi lên đúng.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { SignaturePad, ToolsPage } from '../../app/web/src/pages/ToolsPage';
import { countBody, countProblems, diffText, incidentBody, incidentProblems, signatureFileName, soleCounterBlocked, type IncidentDraft } from '../../app/web/src/tools/model';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ME = (quyen: string[]) => ({ id: 'u1', hoTen: 'Chỉ huy giả lập', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen }], quyenCapRieng: [] });
const ALL = ['CONG_CU_XEM', 'CONG_CU_CAP_PHAT', 'CONG_CU_DANH_MUC', 'CONG_CU_KIEM_KE_DUYET'];
const ITEM = { id: 'i1', loaiId: 't1', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', ma: 'CC-000001', maQr: 'CC-000001', soSeri: null, hang: null, tinhTrang: 'TOT', viTri: 'KHO', khoId: 'k1', duAnViTriId: null, nguoiGiuId: null, congNhanId: null, toDoiId: null, projectId: 'p1', giaTriGhiNhan: null, ghiChu: null };
const HEAD = { id: 'k1', so: 'KK-0001', projectId: 'p1', khoId: null, ngay: '2026-12-07', trangThai: 'DANG_DEM', lyDoHuy: null, ghiChu: null };
const FULL = {
  ...HEAD, toKiemKe: ['u1'], nguoiTrinhId: null, nguoiDuyetId: null, tongHop: { soDong: 2, chuaDem: 2, thieu: 0, thua: 0 },
  dong: [
    { id: 'd1', loaiId: 't1', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', donVi: 'cái', theoDoi: 'THEO_CAI', caiId: 'i1', maCai: 'CC-000001', maQr: 'CC-000001', thuaHoacSaiCho: false, viTriHeThong: null, soDuKien: '1.0000', tinhTrangDuKien: 'TOT', coMat: null, tinhTrangThucTe: null, soDem: null, chenhLech: null, ghiChu: null },
    { id: 'd2', loaiId: 't2', maLoai: 'XENG', tenLoai: 'Xẻng giả lập', donVi: 'cái', theoDoi: 'THEO_LO', caiId: null, thuaHoacSaiCho: false, viTriHeThong: null, soDuKien: '12.0000', tinhTrangDuKien: null, coMat: null, tinhTrangThucTe: null, soDem: null, chenhLech: null, ghiChu: null },
  ],
};
const base = (extra: Record<string, unknown> = {}) => ({
  '/api/toi': ME(ALL), '/api/cong-cu/loai': [], '/api/to-doi': [], '/api/cong-nhan': [], '/api/cong-cu/cai': [ITEM], '/api/cong-cu/lo': [], ...extra,
});

describe('M31-12b — hàm thuần', () => {
  it('thân đếm chỉ có dòng đã sửa; mã quét bỏ trùng; số lẻ dùng dấu chấm', () => {
    expect(countBody({ d1: { coMat: true, tinhTrang: 'HONG' }, d2: { soDem: '10,5' }, d3: {} }, ['CC-1', 'CC-2', 'CC-1'])).toEqual({
      dong: [{ dongId: 'd1', coMat: true, tinhTrang: 'HONG' }, { dongId: 'd2', soDem: '10.5' }],
      quet: [{ maQr: 'CC-1' }, { maQr: 'CC-2' }],
    });
    expect(countBody({ d2: { soDem: '  ' } }, []).dong).toEqual([]);
  });
  it('số đếm sai thì báo; chênh lệch hiện chữ', () => {
    expect(countProblems({ d2: { soDem: '-1' } })).toHaveLength(1);
    expect(countProblems({ d2: { soDem: '3,25' } })).toHaveLength(0);
    expect([diffText(null), diffText('0.0000'), diffText('-2.0000'), diffText('1')]).toEqual(['Chưa đếm', 'Khớp', 'Thiếu 2', 'Thừa 1']);
  });
  it('người đếm một mình bị chặn tự duyệt', () => {
    expect(soleCounterBlocked(['u1'], 'u1')).toBe(true);
    expect(soleCounterBlocked(['u1', 'u2'], 'u1')).toBe(false);
    expect(soleCounterBlocked(['u2'], 'u1')).toBe(false);
  });
  it('biên bản: báo thiếu và dựng thân cho cái hoặc lô', () => {
    const d: IncidentDraft = { loai: 'MAT', caiId: '', loaiId: '', khoaViTri: '', soLuong: '1', ngayPhatHien: '2026-12-07', moTa: '', nguyenNhan: '', ghiChu: '' };
    expect(incidentProblems(d)).toEqual(['Chọn công cụ (quét tem hoặc gõ mã).', 'Mô tả không được để trống.']);
    expect(incidentBody({ ...d, caiId: 'i1', moTa: ' rơi ' })).toMatchObject({ loai: 'MAT', caiId: 'i1', loaiId: null, moTa: 'rơi', nguyenNhan: null });
    const lot = { ...d, loaiId: 't2', khoaViTri: 'KHO:k1', soLuong: '2,5', moTa: 'gãy' };
    expect(incidentProblems(lot)).toEqual([]);
    expect(incidentBody(lot)).toMatchObject({ caiId: null, loaiId: 't2', soLuong: '2.5', khoaViTri: 'KHO:k1' });
    expect(incidentProblems({ ...lot, soLuong: '0' })).toContain('Số lượng phải là số lớn hơn 0.');
  });
  it('tên tệp chữ ký chỉ giữ chữ, số, gạch nối', () => {
    expect(signatureFileName('CP-0005')).toBe('chu-ky-CP-0005.png');
    expect(signatureFileName('CP 00/5')).toBe('chu-ky-CP005.png');
  });
});

describe('M31-12b — kiểm kê bằng quét', () => {
  it('mở phiên, quét tem, đánh dấu có mặt, nhập số lô, lưu rồi trình', async () => {
    const s = mockServer(base({
      '/api/cong-cu/kiem-ke': [HEAD],
      'POST /api/cong-cu/kiem-ke': HEAD,
      '/api/cong-cu/kiem-ke/k1': FULL,
      'POST /api/cong-cu/kiem-ke/k1/dem': { body: FULL },
      'POST /api/cong-cu/kiem-ke/k1/trinh': { body: { ...FULL, trangThai: 'CHO_DUYET' } },
    }));
    render(<ToolsPage projectId="p1" tab="kiem-ke" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở phiên kiểm kê' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText('CC-000001');
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST' && c.url === '/api/cong-cu/kiem-ke')?.body))).toMatchObject({ projectId: 'p1' });
    expect(within(dlg).getByLabelText('Tổng hợp kiểm kê').textContent).toContain('chưa đếm 2');
    fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'cc-000009' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
    await within(dlg).findByText(/Đã quét chờ lưu: CC-000009/);
    fireEvent.click(within(dlg).getByLabelText('Có mặt CC-000001'));
    fireEvent.change(within(dlg).getByLabelText('Số đếm XENG'), { target: { value: '10' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Lưu số đếm' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/kiem-ke/k1/dem')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url === '/api/cong-cu/kiem-ke/k1/dem')?.body))).toEqual({
      dong: [{ dongId: 'd1', coMat: true }, { dongId: 'd2', soDem: '10' }], quet: [{ maQr: 'CC-000009' }],
    });
    fireEvent.click(await within(dlg).findByRole('button', { name: 'Trình duyệt' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/kiem-ke/k1/trinh')).toBe(true));
  });
  it('số đếm sai thì không cho lưu', async () => {
    mockServer(base({ '/api/cong-cu/kiem-ke': [HEAD], '/api/cong-cu/kiem-ke/k1': FULL }));
    render(<ToolsPage projectId="p1" tab="kiem-ke" />);
    fireEvent.click(await screen.findByRole('button', { name: 'KK-0001' }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(await within(dlg).findByLabelText('Số đếm XENG'), { target: { value: 'abc' } });
    expect(within(dlg).getByRole('button', { name: 'Lưu số đếm' })).toHaveProperty('disabled', true);
  });
  it('phiên chờ duyệt: người đếm một mình thấy lời nhắc; người khác duyệt được', async () => {
    const waiting = { ...FULL, trangThai: 'CHO_DUYET' };
    const s = mockServer(base({
      '/api/cong-cu/kiem-ke': [{ ...HEAD, trangThai: 'CHO_DUYET' }], '/api/cong-cu/kiem-ke/k1': waiting,
      'POST /api/cong-cu/kiem-ke/k1/duyet': { body: { ...waiting, trangThai: 'DA_DUYET' } },
    }));
    const first = render(<ToolsPage projectId="p1" tab="kiem-ke" />);
    fireEvent.click(await screen.findByRole('button', { name: 'KK-0001' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/đếm một mình/);
    first.unmount();
    mockServer(base({ '/api/cong-cu/kiem-ke': [{ ...HEAD, trangThai: 'CHO_DUYET' }], '/api/cong-cu/kiem-ke/k1': { ...waiting, toKiemKe: ['u7', 'u8'] }, 'POST /api/cong-cu/kiem-ke/k1/duyet': { body: waiting } }));
    render(<ToolsPage projectId="p1" tab="kiem-ke" />);
    fireEvent.click(await screen.findByRole('button', { name: 'KK-0001' }));
    const dlg2 = await screen.findByRole('dialog');
    expect(await within(dlg2).findByRole('button', { name: 'Duyệt kiểm kê' })).toBeTruthy();
    expect(within(dlg2).queryByText(/đếm một mình/)).toBeNull();
    expect(s.calls.some((c) => c.url.endsWith('/duyet'))).toBe(false);
  });
  it('người chỉ có quyền xem không thấy nút mở phiên', async () => {
    mockServer(base({ '/api/toi': ME(['CONG_CU_XEM']), '/api/cong-cu/kiem-ke': [HEAD] }));
    render(<ToolsPage projectId="p1" tab="kiem-ke" />);
    await screen.findByText('KK-0001');
    expect(screen.queryByRole('button', { name: 'Mở phiên kiểm kê' })).toBeNull();
  });
});

describe('M31-12b — biên bản hỏng – mất', () => {
  it('lập biên bản bằng gõ mã tem, gửi đúng thân, nhắc đề nghị bồi thường chỉ ghi nhận', async () => {
    const s = mockServer(base({ '/api/cong-cu/bien-ban': [], 'POST /api/cong-cu/bien-ban': { body: { id: 'b1' } } }));
    render(<ToolsPage projectId="p1" tab="bien-ban" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập biên bản' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByRole('button', { name: 'Lưu biên bản nháp' })).toHaveProperty('disabled', true);
    fireEvent.change(within(dlg).getByLabelText('Hoặc gõ mã tem'), { target: { value: 'cc-000001' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Thêm' }));
    await within(dlg).findByText(/CC-000001 — Máy kinh vĩ giả lập/);
    fireEvent.change(within(dlg).getByLabelText('Mô tả'), { target: { value: 'Rơi vỡ ống kính' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Lưu biên bản nháp' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/cong-cu/bien-ban')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')?.body))).toMatchObject({ loai: 'HONG', caiId: 'i1', loaiId: null, moTa: 'Rơi vỡ ống kính' });
    expect(within(dlg).getAllByText(/không trừ lương/).length).toBeGreaterThan(0);
  });
  it('chỉ huy trưởng xác nhận biên bản nháp với hướng xử lý đã chọn', async () => {
    const inc = { id: 'b1', so: 'BB-0001', loai: 'MAT', trangThai: 'NHAP', maLoai: 'MAY-KC', tenLoai: 'Máy kinh vĩ giả lập', maCai: 'CC-000001', soLuong: '1.0000', ngayPhatHien: '2026-12-06', moTa: 'Mất ở công trường' };
    const s = mockServer(base({
      '/api/cong-cu/bien-ban': [inc], '/api/cong-cu/bien-ban/b1': inc,
      'POST /api/cong-cu/bien-ban/b1/xac-nhan': { body: { ...inc, trangThai: 'DA_XAC_NHAN', huongXuLy: 'DE_NGHI_BOI_THUONG', ghiChuBoiThuong: 'Chỉ ghi nhận đề nghị; phần mềm không trừ lương, không tạo khoản phải thu.' } },
    }));
    render(<ToolsPage projectId="p1" tab="bien-ban" />);
    fireEvent.click(await screen.findByRole('button', { name: 'BB-0001' }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(await within(dlg).findByLabelText('Hướng xử lý'), { target: { value: 'DE_NGHI_BOI_THUONG' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Xác nhận biên bản' }));
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/cong-cu/bien-ban/b1/xac-nhan')).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.url.endsWith('/xac-nhan'))?.body))).toEqual({ huongXuLy: 'DE_NGHI_BOI_THUONG' });
  });
  it('người không có quyền duyệt không thấy nút xác nhận', async () => {
    const inc = { id: 'b1', so: 'BB-0001', loai: 'HONG', trangThai: 'NHAP', tenLoai: 'Xẻng giả lập', soLuong: '2.0000', ngayPhatHien: '2026-12-06', moTa: 'Gãy cán' };
    mockServer(base({ '/api/toi': ME(['CONG_CU_XEM', 'CONG_CU_CAP_PHAT']), '/api/cong-cu/bien-ban': [inc], '/api/cong-cu/bien-ban/b1': inc }));
    render(<ToolsPage projectId="p1" tab="bien-ban" />);
    fireEvent.click(await screen.findByRole('button', { name: 'BB-0001' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/Gãy cán/);
    expect(within(dlg).queryByRole('button', { name: 'Xác nhận biên bản' })).toBeNull();
    expect(within(dlg).getByRole('button', { name: 'Hủy biên bản' })).toBeTruthy();
  });
});

describe('M31-12b — ký nhận bằng chữ ký vẽ trên màn hình', () => {
  const stubCanvas = () => {
    const ctx = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn() } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback) => cb(new Blob(['png'], { type: 'image/png' })));
    return ctx;
  };
  it('chưa vẽ thì nút ký bị khóa; vẽ xong tải ảnh rồi ký nhận ANH_CHU_KY', async () => {
    const ctx = stubCanvas();
    const done = vi.fn();
    const s = mockServer({
      'POST /api/cong-cu/phieu/s1/anh-chu-ky': { body: { phieuId: 's1', coAnhChuKy: true } },
      'POST /api/cong-cu/phieu/s1/ky-nhan': { body: { id: 's1', trangThai: 'HOAN_TAT' } },
    });
    render(<SignaturePad slip={{ id: 's1', so: 'CP-0005' }} onSigned={done} />);
    const ky = screen.getByRole('button', { name: 'Ký nhận bằng chữ ký vẽ' });
    expect(ky).toHaveProperty('disabled', true);
    const canvas = screen.getByLabelText('Khung vẽ chữ ký');
    fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5 });
    fireEvent.pointerMove(canvas, { clientX: 40, clientY: 20 });
    fireEvent.pointerUp(canvas);
    expect(ctx.lineTo).toHaveBeenCalled();
    await waitFor(() => expect(ky).toHaveProperty('disabled', false));
    fireEvent.click(ky);
    await waitFor(() => expect(done).toHaveBeenCalled());
    const order = s.calls.map((c) => c.url);
    expect(order).toEqual(['/api/cong-cu/phieu/s1/anh-chu-ky', '/api/cong-cu/phieu/s1/ky-nhan']);
    const form = s.calls[0].body as FormData;
    expect(form.get('tep')).toBeInstanceOf(Blob);
    expect((form.get('tep') as File).name).toBe('chu-ky-CP-0005.png');
    expect(JSON.parse(String(s.calls[1].body))).toEqual({ phuongThucKy: 'ANH_CHU_KY' });
  });
  it('xóa chữ ký thì khóa lại; chọn ảnh phiếu giấy thì tải ảnh đó lên rồi ký nhận', async () => {
    stubCanvas();
    const done = vi.fn();
    const s = mockServer({
      'POST /api/cong-cu/phieu/s1/anh-chu-ky': { body: { coAnhChuKy: true } },
      'POST /api/cong-cu/phieu/s1/ky-nhan': { body: { id: 's1' } },
    });
    render(<SignaturePad slip={{ id: 's1', so: 'CP-0005' }} onSigned={done} />);
    const canvas = screen.getByLabelText('Khung vẽ chữ ký');
    fireEvent.pointerDown(canvas, { clientX: 1, clientY: 1 });
    fireEvent.pointerMove(canvas, { clientX: 9, clientY: 9 });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa chữ ký' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ký nhận bằng chữ ký vẽ' })).toHaveProperty('disabled', true));
    const photo = new File(['jpg'], 'phieu-giay.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Hoặc chụp ảnh phiếu giấy đã có chữ ký'), { target: { files: [photo] } });
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(((s.calls[0].body as FormData).get('tep') as File).name).toBe('phieu-giay.jpg');
  });
  it('máy chủ từ chối thì hiện lỗi nguyên văn và không báo đã ký', async () => {
    stubCanvas();
    const done = vi.fn();
    mockServer({ 'POST /api/cong-cu/phieu/s1/anh-chu-ky': () => ({ status: 403, body: { message: 'Bạn không có quyền tải ảnh chữ ký cho phiếu này.' } }) });
    render(<SignaturePad slip={{ id: 's1', so: 'CP-0005' }} onSigned={done} />);
    fireEvent.change(screen.getByLabelText('Hoặc chụp ảnh phiếu giấy đã có chữ ký'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    await screen.findByText(/Bạn không có quyền tải ảnh chữ ký/);
    expect(done).not.toHaveBeenCalled();
  });
});
