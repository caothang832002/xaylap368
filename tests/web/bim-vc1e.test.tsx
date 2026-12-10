// VC-1e (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07): màn hình vòng đời thông tin mô hình IFC — nhãn bốn trạng thái, dấu "Được dùng thi công",
// nhóm theo chuỗi phiên bản; Tải phiên bản mới (thayChoId, ký hiệu, nội dung thay đổi); Chia sẻ để xem xét; Rút về / Trả lại Đang soạn (lý do);
// Ghi nhận duyệt (người duyệt, số văn bản, ngày); Hủy (lý do); báo trước người tải bản điều chỉnh không tự ghi nhận (nguoiLapKhongTuDuyet).
// Giao diện không tự suy trạng thái: mọi cờ do máy chủ giả lập trả. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { groupModelSeries, modelActions, toUploadForm, versionText, type ModelDetail, type ModelRow } from '../../app/web/src/bim/model';
import { BimModelPage, BimProjectPage } from '../../app/web/src/pages/BimPage';
import { mockServer } from './helpers';

const perms = (id: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ENGINEER = perms('u-kt', ['BAN_VE_SUA']);
const CHIEF = perms('u-cht', ['BAN_VE_SUA', 'BAN_VE_DUYET']);
const posts = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method === 'POST');

const LIFE = {
  DANG_SOAN: { trangThaiVongDoi: 'DANG_SOAN', nhanTrangThaiVongDoi: 'Đang soạn', duocDungThiCong: false, laBanHienHanh: false },
  CHIA_SE: { trangThaiVongDoi: 'CHIA_SE', nhanTrangThaiVongDoi: 'Chia sẻ', duocDungThiCong: false, laBanHienHanh: false },
  PHAT_HANH: { trangThaiVongDoi: 'PHAT_HANH', nhanTrangThaiVongDoi: 'Phát hành', duocDungThiCong: true, laBanHienHanh: true },
  LUU_TRU: { trangThaiVongDoi: 'LUU_TRU', nhanTrangThaiVongDoi: 'Lưu trữ', duocDungThiCong: false, laBanHienHanh: false },
} as const;
const row = (id: string, chuoiId: string, thuTu: number, life: keyof typeof LIFE, extra: Partial<ModelRow> = {}): ModelRow => ({
  id, ten: chuoiId === 'c1' ? 'Mô hình kết cấu giả lập' : 'Mô hình kiến trúc giả lập', tep: `${id}.ifc`, kichThuoc: 1000, soPhanTu: 12, luc: `2026-12-0${thuTu}T02:00:00.000Z`,
  chuoiId, thuTu, kyHieu: String.fromCharCode(64 + thuTu), trangThai: life === 'PHAT_HANH' || life === 'LUU_TRU' ? 'DA_DUYET' : 'NHAP', soPhienBanTrongChuoi: 2, ...LIFE[life], ...extra,
});
const ROWS = [row('m2', 'c1', 2, 'DANG_SOAN'), row('m1', 'c1', 1, 'PHAT_HANH'), row('k1', 'c2', 1, 'CHIA_SE', { luc: '2026-11-01T02:00:00.000Z' })];

const detail = (life: keyof typeof LIFE, extra: Partial<ModelDetail> = {}): ModelDetail => ({
  id: 'm2', duAnId: 'p1', ten: 'Mô hình kết cấu giả lập', soPhanTu: 12, cat: false, phanTu: [], ghim: [], ganTienDo: [],
  chuoiId: 'c1', thuTu: 2, kyHieu: 'B', noiDungThayDoi: 'Đổi tiết diện dầm (giả lập)', trangThai: 'NHAP', chiaSeLuc: null, nguoiChiaSe: null, ghiChuChiaSe: null,
  nguoiDuyet: null, vanBanDuyet: null, ngayDuyet: null, nguoiGhiNhanDuyet: null, ghiNhanLuc: null, lyDoHuy: null, nguoiLap: 'Kỹ thuật giả lập', nguoiLapId: 'u-kt', nguoiLapKhongTuDuyet: false,
  cacPhienBan: [
    { id: 'm1', thuTu: 1, kyHieu: 'A', ten: 'Mô hình kết cấu giả lập', trangThai: 'DA_DUYET', luc: '2026-12-01T02:00:00.000Z', ngayDuyet: '2026-12-02T00:00:00.000Z', ...LIFE.PHAT_HANH },
    { id: 'm2', thuTu: 2, kyHieu: 'B', ten: 'Mô hình kết cấu giả lập', trangThai: 'NHAP', luc: '2026-12-02T02:00:00.000Z', ngayDuyet: null, ...LIFE[life] },
  ],
  ...LIFE[life], ...extra,
});
const SHARED = { chiaSeLuc: '2026-12-10T02:00:00.000Z', nguoiChiaSe: 'Kỹ thuật giả lập', ghiChuChiaSe: 'Nhờ tư vấn xem (giả lập)' };
const base = (me: unknown, model: ModelDetail, extra: Record<string, unknown> = {}) => mockServer({ '/api/toi': me, '/api/mo-hinh/m2': model, '/api/du-an/p1/ton-tai': [], ...extra });
const lifecycleCard = async () => (await screen.findByRole('heading', { name: /^Vòng đời thông tin — Bản 2/ })).closest('section')!;

beforeEach(() => {
  setToken('gia-lap');
  window.location.hash = '';
});
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('VC-1e: hàm thuần', () => {
  it('nhóm theo chuỗi, bản mới nhất trước, chuỗi có bản tải gần nhất lên trước; máy chủ cũ thiếu chuoiId thì mỗi dòng một chuỗi', () => {
    const groups = groupModelSeries(ROWS);
    expect(groups.map((g) => g.chuoiId)).toEqual(['c1', 'c2']);
    expect(groups[0]!.phienBan.map((r) => r.id)).toEqual(['m2', 'm1']);
    expect(groupModelSeries([{ id: 'x', ten: 'Cũ', tep: 'x.ifc', kichThuoc: 1, soPhanTu: 1 }])).toEqual([{ chuoiId: 'x', ten: 'Cũ', phienBan: [expect.objectContaining({ id: 'x' })] }]);
    expect(versionText({ thuTu: 2, kyHieu: 'B' })).toBe('Bản 2 (B)');
    expect(versionText({})).toBe('—');
  });

  it('thao tác theo trạng thái và quyền, khớp điều kiện máy chủ VC-1c', () => {
    const me = (id: string, canEdit: boolean, canApprove: boolean) => ({ id, canEdit, canApprove });
    const draft = { trangThai: 'NHAP', trangThaiVongDoi: 'DANG_SOAN' as const, nguoiLapId: 'u-kt', nguoiLapKhongTuDuyet: false };
    const shared = { ...draft, trangThaiVongDoi: 'CHIA_SE' as const };
    expect(modelActions(draft, me('u-kt', true, false))).toMatchObject({ chiaSe: true, rutVe: false, traLai: false, ghiNhanDuyet: false, huy: true });
    expect(modelActions(draft, me('u-khac', true, false))).toMatchObject({ chiaSe: false, huy: false });
    expect(modelActions(shared, me('u-kt', true, true))).toMatchObject({ chiaSe: false, rutVe: true, traLai: false });
    expect(modelActions(shared, me('u-cht', true, true))).toMatchObject({ rutVe: false, traLai: true, ghiNhanDuyet: true });
    expect(modelActions({ ...draft, nguoiLapKhongTuDuyet: true }, me('u-kt', true, true))).toMatchObject({ ghiNhanDuyet: false, baoKhongTuDuyet: true });
    expect(modelActions({ ...draft, trangThai: 'DA_DUYET', trangThaiVongDoi: 'PHAT_HANH' }, me('u-cht', true, true))).toMatchObject({ chiaSe: false, ghiNhanDuyet: false, huy: true });
    expect(modelActions({ ...draft, trangThai: 'DA_DUYET', trangThaiVongDoi: 'PHAT_HANH' }, me('u-kt', true, false)).huy).toBe(false);
    expect(modelActions({ ...draft, trangThai: 'HUY', trangThaiVongDoi: 'LUU_TRU' }, me('u-cht', true, true))).toEqual({ chiaSe: false, rutVe: false, traLai: false, ghiNhanDuyet: false, baoKhongTuDuyet: false, huy: false });
  });

  it('gói tải: phải có tệp; bản mới gửi thayChoId, ký hiệu, nội dung thay đổi; trường trống không gửi', () => {
    expect(() => toUploadForm(null, { ten: '', thayChoId: '', kyHieu: '', noiDungThayDoi: '' })).toThrow('Hãy chọn tệp IFC.');
    const file = new File(['ISO-10303-21;'], 'b.ifc');
    const data = toUploadForm(file, { ten: ' ', thayChoId: 'm2', kyHieu: ' C ', noiDungThayDoi: 'Thêm cột (giả lập)' });
    expect(data.get('thayChoId')).toBe('m2');
    expect(data.get('kyHieu')).toBe('C');
    expect(data.get('noiDungThayDoi')).toBe('Thêm cột (giả lập)');
    expect(data.has('ten')).toBe(false);
    expect(data.get('tep')).toBeInstanceOf(File);
  });
});

describe('VC-1e: danh sách mô hình', () => {
  it('nhóm theo chuỗi, nhãn vòng đời, "Được dùng thi công" chỉ ở bản máy chủ đánh dấu', async () => {
    mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/mo-hinh': ROWS });
    render(<BimProjectPage projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Phiên bản của Mô hình kết cấu giả lập' });
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Bản 2 (B)');
    expect(rows[1]).toHaveTextContent('Vòng đời: Đang soạn');
    expect(rows[2]).toHaveTextContent('Vòng đời: Phát hành');
    expect(rows[2]).toHaveTextContent('Được dùng thi công');
    expect(screen.getByRole('table', { name: 'Phiên bản của Mô hình kiến trúc giả lập' })).toHaveTextContent('Vòng đời: Chia sẻ');
    expect(screen.getAllByText('Được dùng thi công')).toHaveLength(1);
    expect(screen.getByText(/CHUA-DOI-CHIEU/)).toBeInTheDocument();
  });

  it('tải phiên bản mới: chọn mô hình cần thay, gửi thayChoId là bản mới nhất của chuỗi', async () => {
    const s = mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/mo-hinh': ROWS, 'POST /api/du-an/p1/mo-hinh': () => ({ status: 201, body: { id: 'm3' } }) });
    render(<BimProjectPage projectId="p1" />);
    await screen.findByRole('table', { name: 'Phiên bản của Mô hình kết cấu giả lập' });
    fireEvent.change(screen.getByLabelText('Thay cho mô hình'), { target: { value: 'm2' } });
    expect(screen.getByRole('heading', { name: 'Tải phiên bản mới' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ký hiệu phiên bản'), { target: { value: 'C' } });
    fireEvent.change(screen.getByLabelText('Nội dung thay đổi'), { target: { value: 'Thêm cột (giả lập)' } });
    fireEvent.change(screen.getByLabelText('Tệp IFC'), { target: { files: [new File(['ISO-10303-21;'], 'c.ifc')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Tải phiên bản mới' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    const body = posts(s)[0]!.body as FormData;
    expect(posts(s)[0]!.url).toBe('/api/du-an/p1/mo-hinh');
    expect(body.get('thayChoId')).toBe('m2');
    expect(body.get('kyHieu')).toBe('C');
    expect(body.get('noiDungThayDoi')).toBe('Thêm cột (giả lập)');
  });
});

describe('VC-1e: chi tiết phiên bản mô hình', () => {
  it('người tải bản Đang soạn: chia sẻ kèm ghi chú gửi đúng API; thấy các phiên bản cùng chuỗi', async () => {
    const s = base(ENGINEER, detail('DANG_SOAN'), { 'POST /api/mo-hinh/m2/chia-se': () => ({ status: 201, body: {} }) });
    render(<BimModelPage projectId="p1" modelId="m2" />);
    const card = await lifecycleCard();
    expect(within(card).getAllByText('Vòng đời: Đang soạn').length).toBeGreaterThan(0);
    expect(within(card).getByRole('table', { name: 'Các phiên bản cùng mô hình' })).toHaveTextContent('Bản 1 (A)');
    // Quyền đọc từ /toi xong mới ẩn nút (trước đó usePermission tạm cho hiện).
    await waitFor(() => expect(within(card).queryByRole('button', { name: 'Ghi nhận duyệt' })).toBeNull());
    fireEvent.change(within(card).getByLabelText('Ghi chú khi chia sẻ'), { target: { value: 'Nhờ tư vấn xem (giả lập)' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Chia sẻ để xem xét' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0]!.url).toBe('/api/mo-hinh/m2/chia-se');
    expect(JSON.parse(String(posts(s)[0]!.body))).toEqual({ ghiChu: 'Nhờ tư vấn xem (giả lập)' });
  });

  it('đang Chia sẻ: người tải rút về phải ghi lý do; không còn nút chia sẻ', async () => {
    const s = base(ENGINEER, detail('CHIA_SE', SHARED), { 'POST /api/mo-hinh/m2/tra-ve-dang-soan': () => ({ status: 201, body: {} }) });
    render(<BimModelPage projectId="p1" modelId="m2" />);
    const card = await lifecycleCard();
    expect(within(card).getByText('Đang chia sẻ để xem xét')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Chia sẻ để xem xét' })).toBeNull();
    await waitFor(() => expect(within(card).queryByRole('button', { name: 'Trả lại Đang soạn' })).toBeNull());
    fireEvent.click(within(card).getByRole('button', { name: 'Rút về Đang soạn' }));
    expect(await within(card).findByRole('alert')).toBeInTheDocument();
    expect(posts(s)).toHaveLength(0);
    fireEvent.change(within(card).getByLabelText('Lý do rút về Đang soạn'), { target: { value: 'Sửa lại tiết diện (giả lập)' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Rút về Đang soạn' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0]!.url).toBe('/api/mo-hinh/m2/tra-ve-dang-soan');
    expect(JSON.parse(String(posts(s)[0]!.body))).toEqual({ lyDo: 'Sửa lại tiết diện (giả lập)' });
  });

  it('người có quyền ghi nhận duyệt: trả lại có lý do; ghi nhận duyệt phải đủ người duyệt, số văn bản, ngày', async () => {
    const s = base(CHIEF, detail('CHIA_SE', SHARED), {
      'POST /api/mo-hinh/m2/tra-ve-dang-soan': () => ({ status: 201, body: {} }),
      'POST /api/mo-hinh/m2/ghi-nhan-duyet': () => ({ status: 201, body: {} }),
    });
    render(<BimModelPage projectId="p1" modelId="m2" />);
    const card = await lifecycleCard();
    await waitFor(() => expect(within(card).queryByRole('button', { name: 'Rút về Đang soạn' })).toBeNull());
    fireEvent.change(within(card).getByLabelText('Lý do trả lại'), { target: { value: 'Thiếu mặt cắt (giả lập)' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Trả lại Đang soạn' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0]!.url).toBe('/api/mo-hinh/m2/tra-ve-dang-soan');
    fireEvent.click(within(card).getByRole('button', { name: 'Ghi nhận duyệt' }));
    expect(await within(card).findByText('Cần ghi người hoặc đơn vị duyệt.')).toBeInTheDocument();
    expect(posts(s)).toHaveLength(1);
    fireEvent.change(within(card).getByLabelText('Người hoặc đơn vị duyệt'), { target: { value: 'Chủ đầu tư giả lập' } });
    fireEvent.change(within(card).getByLabelText('Số văn bản duyệt'), { target: { value: 'QĐ-02 (giả lập)' } });
    fireEvent.change(within(card).getByLabelText('Ngày duyệt'), { target: { value: '2026-12-09' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Ghi nhận duyệt' }));
    await waitFor(() => expect(posts(s)).toHaveLength(2));
    expect(posts(s)[1]!.url).toBe('/api/mo-hinh/m2/ghi-nhan-duyet');
    expect(JSON.parse(String(posts(s)[1]!.body))).toEqual({ nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-02 (giả lập)', ngayDuyet: '2026-12-09' });
  });

  it('người tải bản điều chỉnh có quyền duyệt: báo trước không tự ghi nhận, không có form duyệt', async () => {
    base(perms('u-kt', ['BAN_VE_SUA', 'BAN_VE_DUYET']), detail('DANG_SOAN', { nguoiLapKhongTuDuyet: true }));
    render(<BimModelPage projectId="p1" modelId="m2" />);
    const card = await lifecycleCard();
    expect(await within(card).findByText('Bạn là người tải phiên bản này')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Ghi nhận duyệt' })).toBeNull();
  });

  it('bản Phát hành: dấu "Được dùng thi công", thông tin duyệt; người có quyền ghi nhận hủy phải ghi lý do', async () => {
    const s = base(CHIEF, detail('PHAT_HANH', { trangThai: 'DA_DUYET', nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-02 (giả lập)', ngayDuyet: '2026-12-09T00:00:00.000Z', nguoiGhiNhanDuyet: 'Chỉ huy giả lập' }), {
      'POST /api/mo-hinh/m2/huy': () => ({ status: 201, body: {} }),
    });
    render(<BimModelPage projectId="p1" modelId="m2" />);
    const card = await lifecycleCard();
    expect(within(card).getAllByText('Được dùng thi công').length).toBeGreaterThan(0);
    expect(within(card).getByText(/QĐ-02 \(giả lập\)/)).toBeInTheDocument();
    expect(within(card).getByText('Bản hiện hành')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Chia sẻ để xem xét' })).toBeNull();
    fireEvent.change(within(card).getByLabelText('Lý do hủy phiên bản'), { target: { value: 'Ghi nhận nhầm (giả lập)' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Hủy phiên bản' }));
    await waitFor(() => expect(posts(s)).toHaveLength(1));
    expect(posts(s)[0]!.url).toBe('/api/mo-hinh/m2/huy');
    expect(JSON.parse(String(posts(s)[0]!.body))).toEqual({ lyDo: 'Ghi nhận nhầm (giả lập)' });
  });

  it('máy chủ cũ không gửi trạng thái vòng đời: không hiện thẻ vòng đời', async () => {
    base(ENGINEER, { id: 'm2', duAnId: 'p1', ten: 'Mô hình cũ giả lập', soPhanTu: 1, cat: false, phanTu: [], ghim: [], ganTienDo: [] });
    render(<BimModelPage projectId="p1" modelId="m2" />);
    expect(await screen.findByRole('heading', { name: 'Mô hình cũ giả lập' })).toBeInTheDocument();
    expect(screen.queryByText(/Vòng đời thông tin —/)).toBeNull();
  });
});
