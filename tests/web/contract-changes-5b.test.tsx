// M11-5b (docs/47 mục 6.2, 6.5; PL-25, PL-26, PL-27 — CHUA-DOI-CHIEU): bổ sung màn hình thay đổi hợp đồng — bảng sự kiện căn cứ gợi ý
// ở thẻ Dòng, hạng mục WBS cho công việc mới, căn cứ loại bản vẽ, đề trình, tồn tại, ô ý kiến khi duyệt và hộp thoại lý do, chấp thuận
// một phần ở cấp cuối cho gia hạn và điều chỉnh giá của hợp đồng giao thầu, form điện thoại lưu được khi mất mạng.
// Giao diện không tự tính tiền, không đề xuất số ngày; quyền do máy chủ quyết định. Mọi tên, số ở đây là dữ liệu giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { approvePayload, basisEventRows, canPartialApprove, extraBasisOptions, filterBasisOptions, type BasisEvents, type ChangeDetail, type ChangeHeader, type ChangeLine } from '../../app/web/src/changes/model';
import { ChangeQueue } from '../../app/web/src/changes/queue';
import { clearCachedLists } from '../../app/web/src/diary/cache';
import { memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { ChangeCreatePage } from '../../app/web/src/pages/ChangeCreatePage';
import { ChangeDetailPage } from '../../app/web/src/pages/ChangeDetailPage';
import { ChangesProjectPage } from '../../app/web/src/pages/ChangeListPage';
import { mockServer } from './helpers';

const SRC = join(process.cwd(), 'app/web/src');
const role = (vaiTro: string, quyen: string[], id = 'u1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EDITOR = role('PHONG_HOP_DONG', ['HOP_DONG_SUA', 'XEM_DON_GIA_GIAO_THAU', 'THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA']);
const DIRECTOR = role('GIAM_DOC_DU_AN', ['XEM_DON_GIA_GIAO_THAU', 'THAY_DOI_DUYET'], 'u2');
const CHIEF = role('CHI_HUY_TRUONG', ['THAY_DOI_LAP_NHAP'], 'u3');

const header = (change: Partial<ChangeHeader> = {}): ChangeHeader => ({
  id: 'td1', projectId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', chieuHopDong: 'NHAN_THAU', so: 'PS-001', loai: 'PHAT_SINH', tieuDe: 'Bổ sung bê tông thân trụ T3', moTa: null, nguonGoc: 'CDT_YEU_CAU',
  ngaySuViec: '2026-11-02T00:00:00.000Z', hanThongBao: null, ngayThongBao: null, vanBanThongBao: null, trangThai: 'NHAP', quaHanThongBao: false, hopDongChuaKhaiHanThongBao: false,
  giaTriDeNghi: '26250000', soNgayDeNghi: 0, giaTriChapThuan: null, soNgayChapThuan: null, ngayQuyetDinh: null, soVanBanQuyetDinh: null, ghiChuQuyetDinh: null, phuLucId: null, thayDoiChaId: null,
  nguoiLapId: 'u1', lapLuc: '2026-11-03T02:00:00.000Z', trinhLuc: null, guiLuc: null, lyDoHuy: null, huyLuc: null, duocThanhToan: false, ...change,
});
const line = (change: Partial<ChangeLine> = {}): ChangeLine => ({
  id: 'l1', phanId: 'part1', maPhan: 'P1', loaiGia: 'DON_GIA_CO_DINH', dongBoqKey: 'k1', congViecMoi: false, ma: 'AF.GL-01', noiDung: 'Bê tông thân trụ', donVi: 'm3', hangMucId: null, muc: null, khoiLuong: '10.5000', unitPrice: '2500000',
  canCuDonGia: 'DON_GIA_HOP_DONG', ghiChuCanCu: null, amount: '26250000', khoiLuongChapThuan: null, approvedUnitPrice: null, approvedAmount: null, dongMoiKey: null, ...change,
});
const detail = (change: Partial<ChangeDetail> = {}): ChangeDetail => ({
  ...header(), nguoiLap: 'Phòng hợp đồng giả lập', nguoiTrinh: null, nguoiGui: null, nguoiGhiQuyetDinh: null, capDuyet: [], lichSuDuyet: [], canCu: [{ loai: 'LENH_DUNG', banGhiId: 's1', nhan: 'Lệnh dừng thi công: Mưa lũ ngập hố móng' }],
  dong: [line()], dieuChinhGia: [], canDieuChinhKyThanhToan: [], giaHan: [], phuLuc: null, thayDoiThauPhu: [], soTepDinhKem: 0, kiemTraPhapLy: [], canhBao: [], ...change,
});

const CONTRACTS = [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }];
const CONTRACT = { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU', subcontracts: [], parts: [{ id: 'part1', code: 'P1', name: 'Phần cầu', priceType: 'DON_GIA_CO_DINH' }] };
const BOQ = { dong: [{ id: 'b1', lineKey: 'k1', code: 'AF.GL-01', description: 'Bê tông thân trụ', unit: 'm3', quantity: '800.0000', unitPrice: '2500000', amount: '2000000000' }] };
const LEADS = { hoiDap: [], lenhDung: [] };
const EVENTS: BasisEvents = {
  tongNgayDungThamKhao: 6,
  lenhDung: [{ loai: 'LENH_DUNG', banGhiId: 's1', lyDo: 'Mưa lũ ngập hố móng', ngayDung: '2026-10-20T00:00:00.000Z', ngayChoThiCongLai: '2026-10-26T00:00:00.000Z', dangDung: false, soNgayDung: 6 }],
  suViec: [{ loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1', loaiSuViec: 'THAY_DOI_THIET_KE', ngay: '2026-11-01T00:00:00.000Z', noiDung: 'Tư vấn thiết kế đổi cao độ đỉnh trụ' }],
  hoiDap: [{ loai: 'RFI', banGhiId: 'h2', so: 'HD-0005', tieuDe: 'Chờ bản vẽ sửa đổi mố M1', ghiChuAnhHuong: 'Chậm 4 ngày (ghi chú giả lập)' }],
  phatSinh: [{ thayDoiId: 'td7', so: 'PS-007', tieuDe: 'Bổ sung cọc thử', trangThai: 'DA_GUI' }],
};
const WBS = [{ id: 'w1', code: 'CAU', name: 'Cầu giả lập', children: [{ id: 'w2', code: 'T3', name: 'Trụ T3', children: [] }] }];
const DRAWINGS = [
  { id: 'bv1', soHieu: 'KC-01', ten: 'Bố trí chung trụ T3', banHienHanh: { id: 'r2', kyHieu: 'B' }, banHoanCong: null },
  { id: 'bv2', soHieu: 'KC-02', ten: 'Cốt thép mố M1', banHienHanh: null, banHoanCong: null },
];
const SUBMITTALS = [{ id: 'dt1', so: 'DT-0002', tieuDe: 'Biện pháp thi công bệ trụ' }];
const ISSUES = [{ id: 'tt1', so: 'TT-0004', tieuDe: 'Rỗ bề mặt bê tông thân trụ T2' }];
const base = {
  '/api/toi': EDITOR, '/api/hop-dong/c1/boq': BOQ, '/api/hop-dong/c1/thay-doi/su-kien-can-cu': EVENTS, '/api/hop-dong/c1': CONTRACT, '/api/du-an/p1/thay-doi/dau-moi': LEADS, '/api/du-an/p1/hang-muc': WBS,
  '/api/du-an/p1/ban-ve': DRAWINGS, '/api/du-an/p1/de-trinh': SUBMITTALS, '/api/du-an/p1/ton-tai': ISSUES,
};
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const memoryStore = (): KeyValueStore => {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
};
const newQueue = () => new ChangeQueue(memoryStore(), memoryPhotoStore());
/** Máy chủ giả có công tắc mất mạng: khi tắt, mọi lời gọi báo lỗi kết nối như trình duyệt thật. */
function switchableServer(routes: Record<string, unknown>) {
  const server = mockServer(routes);
  const net = { online: true };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!net.online) throw new TypeError('Failed to fetch');
    return server.fetchMock(input, init);
  });
  return { ...server, net };
}

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  clearCachedLists();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M11-5b: hàm thuần', () => {
  it('căn cứ loại bản vẽ, đề trình, tồn tại: bản vẽ chỉ lấy bản hiện hành và bản hoàn công; lọc theo chữ gõ, mục đang chọn luôn hiện, quá giới hạn thì báo số còn ẩn', () => {
    const options = extraBasisOptions(DRAWINGS, SUBMITTALS, ISSUES);
    expect(options).toEqual([
      { key: 'BAN_VE:r2', loai: 'BAN_VE', nhan: 'Bản vẽ KC-01 (B): Bố trí chung trụ T3' },
      { key: 'DE_TRINH:dt1', loai: 'DE_TRINH', nhan: 'Đề trình DT-0002: Biện pháp thi công bệ trụ' },
      { key: 'TON_TAI:tt1', loai: 'TON_TAI', nhan: 'Tồn tại TT-0004: Rỗ bề mặt bê tông thân trụ T2' },
    ]);
    // Bản hiện hành cũng là bản hoàn công: chỉ một lựa chọn. Danh sách chưa tải được (null) thì bỏ qua loại đó.
    expect(extraBasisOptions([{ soHieu: 'A', ten: 'B', banHienHanh: { id: 'r', kyHieu: '0' }, banHoanCong: { id: 'r', kyHieu: '0' } }], null, null)).toHaveLength(1);
    expect(filterBasisOptions(options, [], 'BÊ TÔNG').hien.map((o) => o.key)).toEqual(['TON_TAI:tt1']);
    expect(filterBasisOptions(options, ['BAN_VE:r2'], 'bê tông').hien.map((o) => o.key)).toEqual(['BAN_VE:r2', 'TON_TAI:tt1']);
    expect(filterBasisOptions(options, [], '', 2)).toMatchObject({ an: 1 });
    expect(filterBasisOptions(options, [], '', 2).hien).toHaveLength(2);
  });

  it('PL-27: bảng sự kiện căn cứ gợi ý gộp lệnh dừng (kèm số ngày dừng), sự việc, hỏi đáp, phát sinh; đánh dấu mục đã gắn; không có cột nào là số ngày đề xuất', () => {
    const rows = basisEventRows(EVENTS, [{ loai: 'LENH_DUNG', banGhiId: 's1', nhan: 'x' }]);
    expect(rows.map((r) => [r.loai, r.noiDung, r.ghiChu, r.daGan])).toEqual([
      ['Lệnh dừng thi công', 'Mưa lũ ngập hố móng', 'Đã cho thi công lại — 6 ngày dừng', true],
      ['Sự việc nhật ký', 'Tư vấn thiết kế đổi cao độ đỉnh trụ', '', false],
      ['Phiếu hỏi đáp', 'HD-0005: Chờ bản vẽ sửa đổi mố M1', 'Chậm 4 ngày (ghi chú giả lập)', false],
      ['Phát sinh của hợp đồng', 'PS-007: Bổ sung cọc thử', 'Đã gửi bên giao thầu', false],
    ]);
    expect(Object.keys(rows[0])).not.toContain('soNgayDeXuat');
  });

  it('ý kiến duyệt để trống thì không gửi; chấp thuận một phần ở cấp cuối: gia hạn không phụ thuộc quyền xem đơn giá, phát sinh và điều chỉnh giá bị che giá thì không ghi được', () => {
    expect(approvePayload('  ')).toEqual({});
    expect(approvePayload(' Đồng ý ')).toEqual({ ghiChu: 'Đồng ý' });
    const timeLine = { id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành', soNgay: 20, soNgayChapThuan: null };
    const priceLine = { id: 'p1', cach: 'SO_TIEN' as const, maPhan: null, loaiGia: null, dongBoqKey: null, dienGiai: 'Bù giá thép', tuNgay: null, denNgay: null, kyThanhToanId: null, donGiaHopDong: null, donGia: null, donGiaChapThuan: null, soTien: '5000000', soTienChapThuan: null };
    expect(canPartialApprove(detail({ loai: 'GIA_HAN', daCheDonGia: true, dong: [], giaHan: [timeLine] }))).toBe(true);
    expect(canPartialApprove(detail({ loai: 'GIA_HAN', dong: [], giaHan: [] }))).toBe(false);
    expect(canPartialApprove(detail({ loai: 'DIEU_CHINH_GIA', dong: [], dieuChinhGia: [priceLine] }))).toBe(true);
    expect(canPartialApprove(detail({ loai: 'DIEU_CHINH_GIA', daCheDonGia: true, dong: [], dieuChinhGia: [priceLine] }))).toBe(false);
    expect(canPartialApprove(detail())).toBe(true);
    expect(canPartialApprove(detail({ daCheDonGia: true }))).toBe(false);
  });
});

describe('M11-5b: chi tiết thay đổi (docs/47 mục 6.2)', () => {
  it('PL-27: thẻ Dòng của gia hạn có bảng sự kiện căn cứ gợi ý đầy đủ và tổng ngày dừng tham khảo, ghi rõ không đề xuất số ngày; phát sinh cũng có bảng nhưng không có dòng tổng ngày dừng', async () => {
    const extension = detail({ id: 'td3', so: 'GH-003', loai: 'GIA_HAN', soNgayDeNghi: 20, dong: [], giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành toàn bộ công trình', soNgay: 20, soNgayChapThuan: null }] });
    mockServer({ ...base, '/api/thay-doi/td3': extension });
    const view = render(<ChangeDetailPage id="td3" tab="dong" />);
    const table = await screen.findByRole('table', { name: 'Sự kiện căn cứ gợi ý' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Lệnh dừng thi công20/10/2026Mưa lũ ngập hố móngĐã cho thi công lại — 6 ngày dừngĐã gắn',
      'Sự việc nhật ký01/11/2026Tư vấn thiết kế đổi cao độ đỉnh trụ—Chưa gắn',
      'Phiếu hỏi đáp—HD-0005: Chờ bản vẽ sửa đổi mố M1Chậm 4 ngày (ghi chú giả lập)Chưa gắn',
      'Phát sinh của hợp đồng—PS-007: Bổ sung cọc thửĐã gửi bên giao thầu—',
    ]);
    expect(within(table).getByRole('link', { name: 'PS-007: Bổ sung cọc thử' })).toHaveAttribute('href', '#/thay-doi/td7');
    expect(screen.getByText(/Tổng số ngày dừng theo các lệnh dừng:/)).toHaveTextContent('6 ngày (tham khảo)');
    expect(screen.getByText(/phần mềm không đề xuất số ngày gia hạn hay số tiền \(PL-27, CHUA-DOI-CHIEU\)/)).toBeInTheDocument();
    // Số ngày đề nghị vẫn là số người lập ghi (20), không bị thay bằng tổng ngày dừng (6).
    expect(within(screen.getByRole('table', { name: 'Dòng gia hạn theo mốc' })).getByText('Hoàn thành toàn bộ công trình').closest('tr')).toHaveTextContent('20');
    view.unmount();

    mockServer({ ...base, '/api/thay-doi/td1': detail({ trangThai: 'CHO_DUYET' }) });
    render(<ChangeDetailPage id="td1" tab="dong" />);
    expect(await screen.findByRole('table', { name: 'Sự kiện căn cứ gợi ý' })).toBeInTheDocument();
    expect(screen.queryByText(/Tổng số ngày dừng theo các lệnh dừng:/)).toBeNull();
  });

  it('PL-25: công việc mới chọn được hạng mục WBS của dự án — gửi `hangMucId`; không chọn thì gửi null; đơn giá vẫn do người lập ghi', async () => {
    const draft = detail({ dong: [] });
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': draft, 'PUT /api/thay-doi/td1': draft });
    render(<ChangeDetailPage id="td1" tab="dong" />);
    const form = within(await screen.findByRole('form', { name: 'Sửa dòng phát sinh' }));
    fireEvent.click(form.getByRole('button', { name: 'Thêm công việc mới' }));
    await waitFor(() => expect(within(form.getByLabelText('Hạng mục 1')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Không gắn hạng mục', 'CAU Cầu giả lập', '— T3 Trụ T3']));
    fireEvent.change(form.getByLabelText(/Phần hợp đồng 1/), { target: { value: 'part1' } });
    fireEvent.change(form.getByLabelText(/Nội dung công việc 1/), { target: { value: 'Khoan cấy thép chờ' } });
    fireEvent.change(form.getByLabelText(/Đơn vị 1/), { target: { value: 'cái' } });
    fireEvent.change(form.getByLabelText('Hạng mục 1'), { target: { value: 'w2' } });
    fireEvent.change(form.getByLabelText(/Khối lượng tăng giảm 1/), { target: { value: '40' } });
    fireEvent.change(form.getByLabelText(/Đơn giá đề nghị 1/), { target: { value: '150000' } });
    fireEvent.change(form.getByLabelText('Căn cứ đơn giá 1'), { target: { value: 'DON_GIA_MOI' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect((jsonOf(calls.find((c) => c.method === 'PUT')!.body).dong as Record<string, unknown>[])[0]).toMatchObject({ dongBoqKey: null, phanId: 'part1', noiDung: 'Khoan cấy thép chờ', hangMucId: 'w2', khoiLuong: '40', donGia: '150000', canCuDonGia: 'DON_GIA_MOI' });
    fireEvent.change(form.getByLabelText('Hạng mục 1'), { target: { value: '' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(2));
    expect((jsonOf(calls.filter((c) => c.method === 'PUT')[1].body).dong as Record<string, unknown>[])[0]).toMatchObject({ hangMucId: null });
  });

  it('thẻ Nội dung khi còn nháp: chọn thêm căn cứ loại bản vẽ, đề trình, tồn tại (có ô tìm); lưu gửi đúng loại và mã bản ghi; danh sách không được xem thì bỏ qua loại đó', async () => {
    const draft = detail();
    const { calls } = mockServer({ ...base, '/api/thay-doi/td1': draft, 'PUT /api/thay-doi/td1': draft, '/api/du-an/p1/ton-tai': () => ({ status: 403, body: { message: 'Dự án chưa mở phần tồn tại.' } }) });
    render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    const group = within(await screen.findByRole('group', { name: 'Chọn căn cứ là bản vẽ, đề trình, tồn tại' }));
    const drawing = await group.findByLabelText('Bản vẽ KC-01 (B): Bố trí chung trụ T3');
    // Bản vẽ chưa có bản hiện hành (KC-02) và tồn tại (không được xem) không có trong danh sách.
    expect(group.queryByLabelText(/KC-02/)).toBeNull();
    expect(group.queryByLabelText(/Tồn tại TT-0004/)).toBeNull();
    fireEvent.change(group.getByLabelText('Tìm bản vẽ, đề trình, tồn tại'), { target: { value: 'biện pháp' } });
    expect(group.queryByLabelText('Bản vẽ KC-01 (B): Bố trí chung trụ T3')).toBeNull();
    fireEvent.click(group.getByLabelText('Đề trình DT-0002: Biện pháp thi công bệ trụ'));
    fireEvent.change(group.getByLabelText('Tìm bản vẽ, đề trình, tồn tại'), { target: { value: '' } });
    expect(drawing).toBeDefined();
    fireEvent.click(group.getByLabelText('Bản vẽ KC-01 (B): Bố trí chung trụ T3'));
    expect(screen.getByText('Căn cứ là bản vẽ, đề trình, tồn tại (2 đang chọn)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thông tin' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = jsonOf(calls.find((c) => c.method === 'PUT')!.body);
    expect(body.canCu).toEqual([{ loai: 'LENH_DUNG', banGhiId: 's1' }, { loai: 'DE_TRINH', banGhiId: 'dt1' }, { loai: 'BAN_VE', banGhiId: 'r2' }]);
    expect(body.dong).toBeUndefined(); // không gửi dòng → dòng giữ nguyên
  });

  it('duyệt có ô ý kiến: ý kiến gửi kèm bước duyệt; lỗi máy chủ hiện ngay trong hộp thoại, hộp thoại không tự đóng; trang không dùng window.prompt', async () => {
    const waiting = detail({ trangThai: 'CHO_DUYET', nguoiLapId: 'u9', capDuyet: [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: false, nguoi: null, luc: null, yKien: null }] });
    let attempt = 0;
    const { calls } = mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td1': waiting, 'POST /api/thay-doi/td1/duyet': () => (++attempt === 1 ? { status: 403, body: { message: 'Bạn không giữ vai trò của cấp duyệt này.' } } : { body: waiting }) });
    render(<ChangeDetailPage id="td1" tab="noi-dung" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Duyệt thay đổi' }));
    fireEvent.change(dialog.getByLabelText('Ý kiến duyệt'), { target: { value: ' Đồng ý, bổ sung bản vẽ khi gửi ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận duyệt' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Bạn không giữ vai trò của cấp duyệt này.');
    expect(screen.getByRole('dialog', { name: 'Duyệt thay đổi' })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Xác nhận duyệt' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const posts = calls.filter((c) => c.url === '/api/thay-doi/td1/duyet');
    expect(posts.map((c) => jsonOf(c.body))).toEqual([{ ghiChu: 'Đồng ý, bổ sung bản vẽ khi gửi' }, { ghiChu: 'Đồng ý, bổ sung bản vẽ khi gửi' }]);
    expect(readFileSync(join(SRC, 'pages/ChangeDetailPage.tsx'), 'utf8')).not.toMatch(/window\.prompt\(/);
  });

  it('PL-27, PL-26: hợp đồng giao thầu, cấp duyệt cuối — chấp thuận một phần cho gia hạn (số ngày từng mốc) và điều chỉnh giá (đơn giá, số tiền từng dòng); chưa phải cấp cuối hoặc hợp đồng nhận thầu thì không có form', async () => {
    const steps = (done: boolean) => [{ cap: 1, vaiTro: 'GIAM_DOC_DU_AN', daDuyet: done, nguoi: done ? 'Người khác' : null, luc: null, yKien: null }];
    const extension = detail({
      id: 'td3', so: 'GH-003', loai: 'GIA_HAN', chieuHopDong: 'GIAO_THAU', trangThai: 'CHO_DUYET', nguoiLapId: 'u9', soNgayDeNghi: 26, dong: [], capDuyet: steps(false),
      giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành toàn bộ', soNgay: 20, soNgayChapThuan: null }, { id: 'g2', mocId: 'm2', maMoc: 'TG', tenMoc: 'Xong phần dưới', soNgay: 6, soNgayChapThuan: null }],
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const server = mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td3': extension, 'POST /api/thay-doi/td3/duyet': extension });
    const view = render(<ChangeDetailPage id="td3" tab="duyet" />);
    const form = within(await screen.findByRole('form', { name: 'Duyệt và chỉ chấp thuận một phần' }));
    expect(form.getByLabelText('Số ngày được chấp thuận — Hoàn thành toàn bộ')).toHaveValue('20'); // điền sẵn số đề nghị, không tự đề xuất số khác
    fireEvent.change(form.getByLabelText('Số ngày được chấp thuận — Hoàn thành toàn bộ'), { target: { value: '12' } });
    fireEvent.change(form.getByLabelText('Ý kiến duyệt'), { target: { value: 'Chỉ tính ngày mưa lũ' } });
    fireEvent.click(form.getByRole('button', { name: 'Duyệt, chấp thuận một phần' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(server.calls.find((c) => c.method === 'POST')!.body)).toEqual({ ghiChu: 'Chỉ tính ngày mưa lũ', giaHan: [{ mocId: 'm1', soNgay: 12 }, { mocId: 'm2', soNgay: 6 }] });
    view.unmount();

    const priceLine = (over: object) => ({ id: 'p1', cach: 'DON_GIA', maPhan: 'P1', loaiGia: 'DON_GIA_DIEU_CHINH', dongBoqKey: 'k1', dienGiai: 'Bê tông thân trụ', tuNgay: '2026-10-01T00:00:00.000Z', denNgay: '2026-12-31T00:00:00.000Z', kyThanhToanId: null, donGiaHopDong: '2500000', donGia: '2650000', donGiaChapThuan: null, soTien: null, soTienChapThuan: null, ...over });
    const price = detail({ id: 'td5', so: 'DCG-005', loai: 'DIEU_CHINH_GIA', chieuHopDong: 'GIAO_THAU', trangThai: 'CHO_DUYET', nguoiLapId: 'u9', dong: [], capDuyet: steps(false), dieuChinhGia: [priceLine({}), priceLine({ id: 'p2', cach: 'SO_TIEN', dienGiai: 'Bù giá thép quý 4', donGia: null, soTien: '80000000' })] as ChangeDetail['dieuChinhGia'] });
    const priceServer = mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td5': price, 'POST /api/thay-doi/td5/duyet': price });
    const priceView = render(<ChangeDetailPage id="td5" tab="duyet" />);
    const priceForm = within(await screen.findByRole('form', { name: 'Duyệt và chỉ chấp thuận một phần' }));
    fireEvent.change(priceForm.getByLabelText('Đơn giá điều chỉnh được chấp thuận — Bê tông thân trụ'), { target: { value: '2600000' } });
    fireEvent.change(priceForm.getByLabelText('Số tiền được chấp thuận — Bù giá thép quý 4'), { target: { value: '0' } });
    fireEvent.click(priceForm.getByRole('button', { name: 'Duyệt, chấp thuận một phần' }));
    await waitFor(() => expect(priceServer.calls.some((c) => c.method === 'POST')).toBe(true));
    // Tiền là chuỗi số nguyên đồng, không qua số thực.
    expect(jsonOf(priceServer.calls.find((c) => c.method === 'POST')!.body)).toEqual({ dieuChinhGia: [{ id: 'p1', donGia: '2600000' }, { id: 'p2', soTien: '0' }] });
    priceView.unmount();

    // Còn hai cấp chưa duyệt (chưa phải cấp cuối): không có form chấp thuận một phần.
    mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td3': { ...extension, capDuyet: [...steps(false), { cap: 2, vaiTro: 'BAN_GIAM_DOC', daDuyet: false, nguoi: null, luc: null, yKien: null }] } });
    const earlyView = render(<ChangeDetailPage id="td3" tab="duyet" />);
    await screen.findByRole('table', { name: 'Các cấp duyệt nội bộ' });
    expect(screen.queryByRole('form', { name: 'Duyệt và chỉ chấp thuận một phần' })).toBeNull();
    earlyView.unmount();
    // Hợp đồng nhận thầu: quyết định là của bên giao thầu, không ghi khi duyệt nội bộ.
    mockServer({ ...base, '/api/toi': DIRECTOR, '/api/thay-doi/td3': { ...extension, chieuHopDong: 'NHAN_THAU' } });
    render(<ChangeDetailPage id="td3" tab="duyet" />);
    await screen.findByRole('table', { name: 'Các cấp duyệt nội bộ' });
    expect(screen.queryByRole('form', { name: 'Duyệt và chỉ chấp thuận một phần' })).toBeNull();
  });
});

describe('M11-5b: hàng đợi nháp thay đổi trong máy (docs/47 mục 6.5)', () => {
  const draft = (over: object = {}) => ({ khoaDongBo: 'khoa-gia-lap-0001', nguoiLapId: 'u3', duAnId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', loai: 'PHAT_SINH' as const, tieuDe: 'Đá mồ côi hố móng T4', than: { loai: 'PHAT_SINH', tieuDe: 'Đá mồ côi hố móng T4' }, ...over });

  it('mất mạng thì giữ nguyên trong máy; có mạng gửi kèm khóa đồng bộ rồi gửi ảnh; lập xong mà mất mạng giữa lúc gửi ảnh thì lần sau chỉ gửi tiếp ảnh, không lập thay đổi lần hai', async () => {
    let uploads = 0;
    const server = switchableServer({ 'POST /api/hop-dong/c1/thay-doi': { id: 'td9', so: 'PS-004' }, 'POST /api/tep': { id: 'f' } });
    const realFetch = globalThis.fetch;
    // Ảnh thứ hai gặp lỗi kết nối ở lần gửi đầu.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/tep' && ++uploads === 2) throw new TypeError('Failed to fetch');
      return realFetch(input, init);
    });
    const queue = newQueue();
    await queue.add(draft(), [new File(['a'], 'anh-1-gia-lap.jpg'), new File(['b'], 'anh-2-gia-lap.jpg')]);
    server.net.online = false;
    expect(await queue.sync('u3')).toEqual([{ khoaDongBo: 'khoa-gia-lap-0001', ketQua: 'CHO_MANG' }]);
    expect(queue.list('u3')).toHaveLength(1);
    expect(server.calls).toHaveLength(0);

    server.net.online = true;
    expect(await queue.sync('u3')).toEqual([{ khoaDongBo: 'khoa-gia-lap-0001', ketQua: 'CHO_MANG' }]);
    expect(queue.get('khoa-gia-lap-0001')).toMatchObject({ thayDoiId: 'td9', so: 'PS-004', trangThai: 'CHO_GUI', anh: [{ ten: 'anh-1-gia-lap.jpg', daGui: true }, { ten: 'anh-2-gia-lap.jpg', daGui: false }] });
    expect(await queue.sync('u3')).toEqual([{ khoaDongBo: 'khoa-gia-lap-0001', ketQua: 'DA_GUI', thayDoiId: 'td9', so: 'PS-004', soAnh: 2, anhLoi: [] }]);
    const creates = server.calls.filter((c) => c.url === '/api/hop-dong/c1/thay-doi');
    expect(creates).toHaveLength(1);
    expect(jsonOf(creates[0].body)).toEqual({ loai: 'PHAT_SINH', tieuDe: 'Đá mồ côi hố móng T4', khoaDongBo: 'khoa-gia-lap-0001' });
    expect(queue.list('u3')).toEqual([]);
    expect(await queue.photos.get('khoa-gia-lap-0001/0')).toBeNull(); // gửi xong thì ảnh trong máy được dọn
  });

  it('máy chủ từ chối thì nháp chuyển sang lỗi kèm lý do và không tự gửi lại; nháp của người khác dùng chung máy không bị gửi; ảnh bị từ chối thì báo tên, nháp vẫn lập một lần', async () => {
    let reject = true;
    const server = mockServer({
      'POST /api/hop-dong/c1/thay-doi': () => (reject ? { status: 403, body: { message: 'Bạn không có quyền lập thay đổi.' } } : { body: { id: 'td9', so: 'PS-004' } }),
      'POST /api/tep': () => ({ status: 413, body: { message: 'Tệp quá lớn.' } }),
    });
    server.fetchMock.mockClear();
    const queue = newQueue();
    await queue.add(draft(), [new File(['a'], 'anh-lon-gia-lap.jpg')]);
    await queue.add(draft({ khoaDongBo: 'khoa-gia-lap-0002', nguoiLapId: 'u8' }), []);
    expect(await queue.sync('u3')).toEqual([{ khoaDongBo: 'khoa-gia-lap-0001', ketQua: 'LOI', thongBao: 'Bạn không có quyền lập thay đổi.' }]);
    expect(queue.get('khoa-gia-lap-0001')).toMatchObject({ trangThai: 'LOI', loi: 'Bạn không có quyền lập thay đổi.' });
    expect(await queue.sync('u3')).toEqual([]);
    expect(queue.list('u8')).toHaveLength(1);
    expect(queue.list('u3', 'du-an-khac')).toEqual([]);
    reject = false;
    queue.retry('khoa-gia-lap-0001');
    expect(await queue.sync('u3')).toEqual([{ khoaDongBo: 'khoa-gia-lap-0001', ketQua: 'DA_GUI', thayDoiId: 'td9', so: 'PS-004', soAnh: 1, anhLoi: ['anh-lon-gia-lap.jpg'] }]);
    expect(server.calls.filter((c) => c.url === '/api/hop-dong/c1/thay-doi')).toHaveLength(2);
    expect(queue.list('u8')).toHaveLength(1);
  });
});

describe('M11-5b: form điện thoại lưu được khi mất mạng (docs/47 mục 6.5)', () => {
  const routes = { '/api/toi': CHIEF, '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' }, '/api/du-an/p1/hop-dong': CONTRACTS, '/api/hop-dong/c1/boq': BOQ, '/api/hop-dong/c1/thay-doi/su-kien-can-cu': EVENTS, '/api/du-an/p1/thay-doi/dau-moi': LEADS };

  it('mất mạng: form vẫn mở bằng danh mục đã lưu trong máy, bấm lưu thì nháp và ảnh nằm trong máy (báo rõ chưa có số hiệu); có mạng lại thì sổ thay đổi tự gửi đúng một lần và báo số hiệu', async () => {
    const queue = newQueue();
    const server = switchableServer({ ...routes, 'POST /api/hop-dong/c1/thay-doi': { id: 'td9', so: 'PS-004' }, 'POST /api/tep': { id: 'f1' }, '/api/du-an/p1/thay-doi': [] });
    // Lần mở khi còn mạng: danh mục được giữ một bản trong máy.
    const warm = render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} queue={queue} />);
    const warmForm = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    await warmForm.findByLabelText('Sự việc nhật ký 01/11/2026: Tư vấn thiết kế đổi cao độ đỉnh trụ');
    await warmForm.findByRole('button', { name: 'Thêm dòng khối lượng' });
    warm.unmount();

    server.net.online = false;
    const view = render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} queue={queue} />);
    const form = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    // Chỉ huy trưởng (quyền lấy từ bản lưu trong máy) vẫn không có loại điều chỉnh giá khi mất mạng.
    await waitFor(() => expect(within(form.getByLabelText('Loại thay đổi')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Phát sinh', 'Gia hạn']));
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Sạt taluy mố M1' } });
    fireEvent.click(await form.findByLabelText('Sự việc nhật ký 01/11/2026: Tư vấn thiết kế đổi cao độ đỉnh trụ'));
    fireEvent.click(await form.findByRole('button', { name: 'Thêm dòng khối lượng' }));
    fireEvent.change(form.getByLabelText('Dòng BOQ 1'), { target: { value: 'k1' } });
    fireEvent.change(form.getByLabelText('Khối lượng tăng giảm 1'), { target: { value: '3,5' } });
    fireEvent.change(form.getByLabelText(/Chụp hoặc chọn ảnh/), { target: { files: [new File(['a'], 'sat-taluy-gia-lap.jpg', { type: 'image/jpeg' })] } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    const note = (await screen.findByText(/Chưa kết nối được máy chủ\. Nháp "Sạt taluy mố M1" cùng 1 ảnh đã lưu trong máy này và sẽ tự gửi khi có mạng/)).closest('.ui-thong-bao')!;
    expect(note).toHaveClass('ui-thong-bao-cho');
    expect(note).toHaveTextContent('Nháp chưa có số hiệu');
    expect(screen.queryByRole('button', { name: 'Lưu nháp' })).toBeNull(); // không bấm lưu lần nữa được → không trùng nháp
    const pending = within(await screen.findByRole('list', { name: 'Nháp thay đổi chờ gửi' })).getAllByRole('listitem');
    expect(pending).toHaveLength(1);
    expect(pending[0]).toHaveTextContent('Sạt taluy mố M1 — Phát sinh, hợp đồng HĐ-GL-01, 1 ảnh Chờ có mạng');
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(queue.list('u3')).toHaveLength(1);
    const stored = queue.list('u3')[0];
    // PL-25: nháp trong máy không có đơn giá — máy chủ lấy đơn giá hợp đồng khi nhận.
    expect(stored.than).toMatchObject({ loai: 'PHAT_SINH', tieuDe: 'Sạt taluy mố M1', canCu: [{ loai: 'SU_VIEC_NHAT_KY', banGhiId: 'i1' }], dong: [{ dongBoqKey: 'k1', khoiLuong: '3.5', donGia: null }] });
    view.unmount();

    // Có mạng lại, mở sổ thay đổi: tự gửi, báo số hiệu, tải lại sổ.
    server.net.online = true;
    render(<ChangesProjectPage projectId="p1" queue={queue} />);
    const sent = (await screen.findByText(/Đã gửi nháp lưu trong máy:/)).closest('.ui-thong-bao')!;
    expect(sent).toHaveTextContent('PS-004, tải lên 1/1 ảnh.');
    expect(within(sent as HTMLElement).getByRole('link', { name: 'PS-004' })).toHaveAttribute('href', '#/thay-doi/td9');
    const posts = server.calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.url)).toEqual(['/api/hop-dong/c1/thay-doi', '/api/tep']);
    expect(jsonOf(posts[0].body).khoaDongBo).toBe(stored.khoaDongBo);
    expect((posts[1].body as FormData).get('doiTuongId')).toBe('td9');
    expect(queue.list('u3')).toEqual([]);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Nháp thay đổi chờ gửi' })).toBeNull());
    await waitFor(() => expect(server.calls.filter((c) => c.method === 'GET' && c.url === '/api/du-an/p1/thay-doi').length).toBeGreaterThanOrEqual(2));
  });

  it('còn mạng mà máy chủ từ chối: lỗi hiện cạnh nút lưu, không giữ nháp trong máy, sửa xong lưu lại được; xóa nháp trong máy phải xác nhận', async () => {
    const queue = newQueue();
    let reject = true;
    const { calls } = mockServer({ ...routes, 'POST /api/hop-dong/c1/thay-doi': () => (reject ? { status: 400, body: { message: 'Ngày xảy ra sự việc không được ở tương lai.' } } : { body: { id: 'td9', so: 'PS-004' } }) });
    const view = render(<ChangeCreatePage projectId="p1" presetKind={null} presetId={null} queue={queue} />);
    const form = within(await screen.findByRole('form', { name: 'Lập thay đổi hợp đồng' }));
    await waitFor(() => expect(within(form.getByLabelText('Loại thay đổi')).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(form.getByLabelText('Tiêu đề'), { target: { value: 'Sạt taluy mố M1' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Ngày xảy ra sự việc không được ở tương lai.');
    expect(queue.list('u3')).toEqual([]);
    reject = false;
    fireEvent.click(form.getByRole('button', { name: 'Lưu nháp' }));
    expect(await screen.findByText(/Đã lưu nháp thay đổi PS-004/)).toBeInTheDocument();
    const bodies = calls.filter((c) => c.method === 'POST').map((c) => jsonOf(c.body).khoaDongBo);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toBe(bodies[1]); // cùng một lần lập thì cùng khóa đồng bộ
    view.unmount();

    await queue.add({ khoaDongBo: 'khoa-gia-lap-0009', nguoiLapId: 'u3', duAnId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', loai: 'GIA_HAN', tieuDe: 'Gia hạn do mưa lũ', than: {} }, []);
    mockServer({ ...routes, '/api/du-an/p1/thay-doi': [], 'POST /api/hop-dong/c1/thay-doi': () => ({ status: 403, body: { message: 'Bạn không có quyền lập thay đổi.' } }) });
    render(<ChangesProjectPage projectId="p1" queue={queue} />);
    const item = await screen.findByText('Gia hạn do mưa lũ');
    const row = item.closest('li') as HTMLElement;
    await waitFor(() => expect(row).toHaveTextContent('Máy chủ từ chối Bạn không có quyền lập thay đổi.'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(within(row).getByRole('button', { name: 'Xóa nháp trong máy' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Xóa nháp này khỏi máy?'));
    expect(queue.list('u3')).toHaveLength(1);
    confirm.mockReturnValue(true);
    fireEvent.click(within(row).getByRole('button', { name: 'Xóa nháp trong máy' }));
    await waitFor(() => expect(queue.list('u3')).toEqual([]));
  });
});
