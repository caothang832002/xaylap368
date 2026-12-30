// VC-1b (docs/74; PL-85 CHUA-DOI-CHIEU): màn hình vòng đời thông tin bản vẽ — nhãn bốn trạng thái, dấu "Được dùng thi công",
// Chia sẻ để xem xét (ghi chú), Rút về / Trả lại Đang soạn (lý do), khóa tệp khi đang chia sẻ, bộ đếm theo vòng đời ở danh sách,
// Quản trị → Bản vẽ: công tắc vongDoiThongTin.batBuocChiaSeTruocPhatHanh. Giao diện không tự suy trạng thái: mọi cờ do máy chủ giả lập trả.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { cdeCountText, cdeLabel, cdeTotals, isShared, supersededText } from '../../app/web/src/dossier/model';
import { DrawingCdeAdminTab } from '../../app/web/src/pages/DrawingCdeAdmin';
import { DrawingsTab } from '../../app/web/src/pages/DossierPage';
import { mockServer } from './helpers';

const perms = (id: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = perms('u-kt', ['BAN_VE_SUA']);
const CHIEF = perms('u-cht', ['BAN_VE_SUA', 'BAN_VE_DUYET']);
const posts = (server: ReturnType<typeof mockServer>) => server.calls.filter((c) => c.method === 'POST');

const counts = (DANG_SOAN: number, CHIA_SE: number, PHAT_HANH: number, LUU_TRU: number) => ({ DANG_SOAN, CHIA_SE, PHAT_HANH, LUU_TRU });
const HEADERS = [
  { id: 'bv1', projectId: 'p1', soHieu: 'KC-01', ten: 'Bản vẽ KC-01 (giả lập)', boMon: 'Kết cấu', hangMucId: null, soPhienBan: 3, banHienHanh: null, banHoanCong: null, soBanChoDuyet: 1, soPhienBanTheoVongDoi: counts(0, 1, 1, 1) },
  { id: 'bv2', projectId: 'p1', soHieu: 'KC-02', ten: 'Bản vẽ KC-02 (giả lập)', boMon: 'Kết cấu', hangMucId: null, soPhienBan: 1, banHienHanh: null, banHoanCong: null, soBanChoDuyet: 1, soPhienBanTheoVongDoi: counts(1, 0, 0, 0) },
];
const rev = (id: string, kyHieu: string, thuTu: number, extra: Record<string, unknown> = {}) => ({
  id, thuTu, kyHieu, loai: 'THIET_KE', trangThai: 'DA_DUYET', noiDungThayDoi: null, nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01 (giả lập)', ngayDuyet: '2026-08-15T00:00:00.000Z', lyDoHuy: null, nguoiLapId: 'u-kt', lapLuc: '2026-08-10T02:00:00.000Z',
  nguoiLap: 'Kỹ thuật giả lập', nguoiGhiNhanDuyet: 'Chỉ huy giả lập', ghiNhanLuc: '2026-08-16T02:00:00.000Z', soTep: 0, laBanHienHanh: false, laBanHoanCongHienHanh: false, nguoiLapKhongTuDuyet: false,
  trangThaiVongDoi: 'PHAT_HANH', nhanTrangThaiVongDoi: 'Phát hành', duocDungThiCong: false, chiaSeLuc: null, ghiChuChiaSe: null, nguoiChiaSe: null, ...extra,
});
const SHARED = { trangThai: 'NHAP', nguoiDuyet: null, vanBanDuyet: null, ngayDuyet: null, trangThaiVongDoi: 'CHIA_SE', nhanTrangThaiVongDoi: 'Chia sẻ', chiaSeLuc: '2026-12-10T02:00:00.000Z', ghiChuChiaSe: 'Gửi tư vấn xem (giả lập)', nguoiChiaSe: 'Kỹ thuật giả lập' };
const DRAFT = { trangThai: 'NHAP', nguoiDuyet: null, vanBanDuyet: null, ngayDuyet: null, trangThaiVongDoi: 'DANG_SOAN', nhanTrangThaiVongDoi: 'Đang soạn' };
const detail = (phienBan: unknown[]) => ({ ...HEADERS[0], nguoiLap: 'Kỹ thuật giả lập', phienBan, lichSu: [] });
const FLAGS = { phienBanId: 'r1', kyHieu: 'A', trangThaiSuDung: 'NHAP', nhanTrangThai: 'Nháp', daBiThayThe: false, thayBoi: null, canhBaoThayThe: '', tep: [], canhBao: [] };
const base = (me: unknown, phienBan: unknown[], extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1/ban-ve': HEADERS, '/api/ban-ve/bv1': detail(phienBan), '/api/du-an/p1/hang-muc': [], '/api/tep': [], '/api/ban-ve/phien-ban/*': FLAGS, ...extra,
});
const card = async (name: string) => (await screen.findByRole('heading', { name })).closest('section')!;

beforeEach(() => {
  setToken('token-thu');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('VC-1b: hàm thuần', () => {
  it('nhãn theo máy chủ, máy chủ cũ không gửi thì không có nhãn; Chia sẻ nhận theo trạng thái máy chủ; cộng bộ đếm, dòng thiếu tính 0', () => {
    expect(cdeLabel({ trangThaiVongDoi: 'CHIA_SE', nhanTrangThaiVongDoi: 'Chia sẻ' })).toBe('Chia sẻ');
    expect(cdeLabel({ trangThaiVongDoi: 'LUU_TRU' })).toBe('Lưu trữ');
    expect(cdeLabel({})).toBeNull();
    expect(isShared({ trangThai: 'NHAP', trangThaiVongDoi: 'CHIA_SE' })).toBe(true);
    expect(isShared({ trangThai: 'NHAP', trangThaiVongDoi: 'DANG_SOAN', chiaSeLuc: null })).toBe(false);
    expect(isShared({ trangThai: 'DA_DUYET', trangThaiVongDoi: 'PHAT_HANH', chiaSeLuc: '2026-12-10T02:00:00.000Z' })).toBe(false);
    expect(cdeTotals([...HEADERS, { soPhienBanTheoVongDoi: undefined }])).toEqual(counts(1, 1, 1, 1));
    expect(cdeCountText(counts(1, 2, 3, 0))).toBe('Đang soạn 1 · Chia sẻ 2 · Phát hành 3 · Lưu trữ 0');
    expect(cdeCountText(undefined)).toBe('—');
  });
});

describe('VC-1b: danh sách và thẻ phiên bản', () => {
  it('danh sách: bộ đếm theo vòng đời của cả dự án (bảng phẳng có cột riêng)', async () => {
    mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/ban-ve': HEADERS });
    render(<DrawingsTab projectId="p1" itemId={null} />);
    expect(await screen.findByLabelText('Phiên bản theo vòng đời thông tin')).toHaveTextContent('Đang soạn 1 · Chia sẻ 1 · Phát hành 1 · Lưu trữ 1');
    const table = await screen.findByRole('table', { name: 'Bản vẽ của công trình' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Đang soạn 0 · Chia sẻ 1 · Phát hành 1 · Lưu trữ 1');
  });

  it('nhãn bốn trạng thái; "Được dùng thi công" chỉ ở bản máy chủ đánh dấu', async () => {
    mockServer(base(ENGINEER, [
      rev('r1', 'A', 1, { trangThaiVongDoi: 'LUU_TRU', nhanTrangThaiVongDoi: 'Lưu trữ' }),
      rev('r2', 'B', 2, { laBanHienHanh: true, duocDungThiCong: true }),
      rev('r3', 'C', 3, { ...SHARED, nguoiLapId: 'u-khac' }),
    ]));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const a = await card('Phiên bản A — thiết kế');
    expect(within(a).getByText('Vòng đời: Lưu trữ')).toBeInTheDocument();
    expect(within(a).queryByText('Được dùng thi công')).toBeNull();
    const b = await card('Phiên bản B — thiết kế');
    expect(within(b).getByText('Vòng đời: Phát hành')).toBeInTheDocument();
    expect(within(b).getByText('Được dùng thi công')).toBeInTheDocument();
    const c = await card('Phiên bản C — thiết kế');
    expect(within(c).getByText('Vòng đời: Chia sẻ')).toBeInTheDocument();
    expect(within(c).getByText(/Gửi tư vấn xem \(giả lập\)/)).toBeInTheDocument();
    expect(screen.getAllByText('Được dùng thi công')).toHaveLength(1);
  });

  it('GY-0051: bản cũ sau khi bản mới phát hành ghi "Bị thay thế bởi …" (theo máy chủ), bản hiện hành không có nhãn này', async () => {
    expect(supersededText({ trangThaiSuDung: 'BI_THAY_THE', thayBoi: { id: 'r2', kyHieu: 'B', ngayDuyet: '2026-12-20T00:00:00.000Z' } })).toBe('Bị thay thế bởi B (duyệt 20/12/2026)');
    expect(supersededText({ trangThaiSuDung: 'BI_THAY_THE', thayBoi: null })).toBe('Bị thay thế');
    expect(supersededText({ trangThaiSuDung: 'DANG_THI_CONG', thayBoi: null })).toBeNull();
    expect(supersededText({})).toBeNull();
    mockServer(base(ENGINEER, [
      rev('r1', 'A', 1, { trangThaiVongDoi: 'LUU_TRU', nhanTrangThaiVongDoi: 'Lưu trữ', trangThaiSuDung: 'BI_THAY_THE', thayBoi: { id: 'r2', kyHieu: 'B', ngayDuyet: '2026-12-20T00:00:00.000Z' } }),
      rev('r2', 'B', 2, { laBanHienHanh: true, duocDungThiCong: true, trangThaiSuDung: 'DANG_THI_CONG', thayBoi: null }),
    ]));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const a = await card('Phiên bản A — thiết kế');
    expect(within(a).getByText('Bị thay thế bởi B (duyệt 20/12/2026)')).toBeInTheDocument();
    expect(within(a).getByText('Vòng đời: Lưu trữ')).toBeInTheDocument();
    expect(within(a).queryByText('Bản hiện hành')).toBeNull();
    const b = await card('Phiên bản B — thiết kế');
    expect(within(b).queryByText(/Bị thay thế/)).toBeNull();
    expect(within(b).getByText('Bản hiện hành')).toBeInTheDocument();
  });

  it('người lập bản Đang soạn: chia sẻ kèm ghi chú gửi đúng API', async () => {
    const server = mockServer(base(ENGINEER, [rev('r1', 'A', 1, { ...DRAFT, soTep: 1 })], { 'POST /api/ban-ve/phien-ban/r1/chia-se': () => ({ status: 201, body: detail([]) }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const a = await card('Phiên bản A — thiết kế');
    expect(within(a).getByText('Vòng đời: Đang soạn')).toBeInTheDocument();
    expect(within(a).getByLabelText('Chọn tệp bản vẽ của Thiết kế A')).toBeInTheDocument();
    fireEvent.change(within(a).getByLabelText('Ghi chú khi chia sẻ Thiết kế A'), { target: { value: 'Nhờ tư vấn xem (giả lập)' } });
    fireEvent.click(within(a).getByRole('button', { name: 'Chia sẻ để xem xét Thiết kế A' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0].url).toBe('/api/ban-ve/phien-ban/r1/chia-se');
    expect(JSON.parse(String(posts(server)[0].body))).toEqual({ ghiChu: 'Nhờ tư vấn xem (giả lập)' });
  });

  it('đang Chia sẻ: khóa thêm tệp, không còn nút chia sẻ; người lập rút về Đang soạn phải ghi lý do', async () => {
    const server = mockServer(base(ENGINEER, [rev('r1', 'A', 1, SHARED)], { 'POST /api/ban-ve/phien-ban/r1/tra-ve-dang-soan': () => ({ status: 201, body: detail([]) }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const a = await card('Phiên bản A — thiết kế');
    expect(within(a).getByText('Đang chia sẻ để xem xét')).toBeInTheDocument();
    expect(within(a).queryByLabelText('Chọn tệp bản vẽ của Thiết kế A')).toBeNull();
    expect(within(a).queryByRole('button', { name: 'Chia sẻ để xem xét Thiết kế A' })).toBeNull();
    expect(within(a).queryByRole('button', { name: 'Trả lại Thiết kế A về Đang soạn' })).toBeNull();
    fireEvent.click(within(a).getByRole('button', { name: 'Rút Thiết kế A về Đang soạn' }));
    expect(await within(a).findByRole('alert')).toBeInTheDocument();
    expect(posts(server)).toHaveLength(0);
    fireEvent.change(within(a).getByLabelText('Lý do rút Thiết kế A về Đang soạn'), { target: { value: 'Sửa lại kích thước (giả lập)' } });
    fireEvent.click(within(a).getByRole('button', { name: 'Rút Thiết kế A về Đang soạn' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0].url).toBe('/api/ban-ve/phien-ban/r1/tra-ve-dang-soan');
    expect(JSON.parse(String(posts(server)[0].body))).toEqual({ lyDo: 'Sửa lại kích thước (giả lập)' });
  });

  it('người có quyền ghi nhận duyệt (không phải người lập): trả lại Đang soạn, không có nút chia sẻ', async () => {
    const server = mockServer(base(CHIEF, [rev('r1', 'A', 1, SHARED)], { 'POST /api/ban-ve/phien-ban/r1/tra-ve-dang-soan': () => ({ status: 201, body: detail([]) }) }));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    const a = await card('Phiên bản A — thiết kế');
    expect(within(a).queryByRole('button', { name: 'Rút Thiết kế A về Đang soạn' })).toBeNull();
    fireEvent.change(within(a).getByLabelText('Lý do trả lại Thiết kế A'), { target: { value: 'Thiếu mặt cắt (giả lập)' } });
    fireEvent.click(within(a).getByRole('button', { name: 'Trả lại Thiết kế A về Đang soạn' }));
    await waitFor(() => expect(posts(server)).toHaveLength(1));
    expect(posts(server)[0].url).toBe('/api/ban-ve/phien-ban/r1/tra-ve-dang-soan');
  });
});

describe('VC-1b: Quản trị → Bản vẽ', () => {
  it('thẻ chỉ hiện cho người quản lý người dùng', () => {
    expect(visibleAdminTabs(perms('u-qt', ['NGUOI_DUNG_QUAN_LY'], null))).toContain('ban-ve');
    expect(visibleAdminTabs(perms('u-kt', ['BAN_VE_SUA', 'BAN_VE_DUYET'], null))).not.toContain('ban-ve');
  });

  it('công tắc bắt buộc chia sẻ trước khi phát hành: đọc giá trị máy chủ, lưu gửi đúng API', async () => {
    let value = { batBuocChiaSeTruocPhatHanh: false };
    const server = mockServer({
      '/api/cau-hinh/vong-doi-thong-tin': () => ({ body: value }),
      'PUT /api/cau-hinh/vong-doi-thong-tin': (init?: RequestInit) => { value = JSON.parse(String(init?.body)); return { body: value }; },
    });
    render(<DrawingCdeAdminTab />);
    const box = await screen.findByRole('checkbox', { name: 'Bắt buộc chia sẻ để xem xét trước khi ghi nhận duyệt (Phát hành)' });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/CHUA-DOI-CHIEU/)).toBeInTheDocument();
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình vòng đời' }));
    expect(await screen.findByText('Đã lưu cấu hình vòng đời thông tin.')).toBeInTheDocument();
    const put = server.calls.find((c) => c.method === 'PUT')!;
    expect(put.url).toBe('/api/cau-hinh/vong-doi-thong-tin');
    expect(JSON.parse(String(put.body))).toEqual({ batBuocChiaSeTruocPhatHanh: true });
    expect(value.batBuocChiaSeTruocPhatHanh).toBe(true);
  });
});
