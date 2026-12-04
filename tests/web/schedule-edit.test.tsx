// M12-4b (docs/48 mục 5, 6.1–6.2): sửa tay bản tiến độ trên màn hình — thêm, sửa, xóa công việc và phụ thuộc; gắn hạng mục, dòng BOQ
// (khối lượng kế hoạch), mốc hợp đồng (của M11, liên quan PL-27 — chỉ gắn, không lập); ngày nghỉ riêng của dự án; đổi tên, lưu trữ,
// xóa bản tiến độ; sửa, xóa baseline nháp. Phần giao diện của bài bắt buộc 8 (baseline đã duyệt không sửa) và 12 (nút theo quyền).
// Máy chủ là nơi kiểm; giao diện chỉ kiểm điền đủ và hiện lỗi của máy chủ nguyên văn. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ScheduleProjectPage } from '../../app/web/src/pages/SchedulePage';
import {
  addHoliday, EMPTY_TASK_FORM, parentOptions, parseLag, quantityRows, taskToForm, toBaselineEditPayload, toDependencyPayload, toQuantitiesPayload, toTaskPayload, weekdaysText,
  type BaselineView, type Progress, type ProgressTask, type ScheduleDetail, type ScheduleRow, type ScheduleTaskView,
} from '../../app/web/src/schedule/model';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['TIEN_DO_SUA']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['TIEN_DO_SUA', 'TIEN_DO_DUYET']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
const type = (label: string, value: string, root: HTMLElement = document.body) => fireEvent.change(within(root).getByLabelText(label), { target: { value } });
const day = (d: string) => `${d}T00:00:00.000Z`;

const view = (extra: Partial<ScheduleTaskView>): ScheduleTaskView => ({
  id: 't', ma: '1', maWbs: null, ten: 'Công việc giả lập', chaId: null, cap: 1, loai: 'CONG_VIEC', cachTinh: 'THEO_KHOI_LUONG', batDau: day('2026-11-02'), ketThuc: day('2026-11-14'), hangMucId: null, gang: false, mocHopDongId: null,
  batDauThucTe: null, ketThucThucTe: null, khoiLuong: [], ...extra,
});
const VIEWS: ScheduleTaskView[] = [
  view({ id: 't1', ma: '1', ten: 'Phần cầu (giả lập)', loai: 'TOM_TAT', cachTinh: 'THEO_VIEC_CON', ketThuc: day('2026-12-19') }),
  view({ id: 't2', ma: 'C-01', maWbs: 'C-01', ten: 'Cọc khoan nhồi trụ T1 (giả lập)', chaId: 't1', cap: 2, gang: true, hangMucId: 'w1', khoiLuong: [{ dongBoqKey: 'k1', maDong: 'BOQ-01', noiDung: 'Bê tông cọc khoan nhồi (giả lập)', donVi: 'm3', khoiLuong: '400.0000', conTrongBoq: true }] }),
  view({ id: 't3', ma: '1.2', ten: 'Mố M1 (giả lập)', chaId: 't1', cap: 2, cachTinh: 'NHAP_TAY', batDau: day('2026-11-16'), ketThuc: day('2026-12-19'), mocHopDongId: 'm1' }),
  view({ id: 't4', ma: '2', ten: 'Bàn giao mặt bằng đợt 2 (giả lập)', loai: 'MOC', cachTinh: 'NHAP_TAY', batDau: day('2026-12-01'), ketThuc: day('2026-12-01') }),
];
const progressTask = (v: ScheduleTaskView): ProgressTask => ({
  id: v.id, taskKey: `k-${v.id}`, ma: v.ma, ten: v.ten, chaId: v.chaId, cap: v.cap, loai: v.loai, gang: v.gang, hangMucId: v.hangMucId, batDau: v.batDau, ketThuc: v.ketThuc, thoiLuongNgay: 12, baselineBatDau: null, baselineKetThuc: null,
  coTrongBaseline: null, lechKetThucNgay: null, cachTinh: v.cachTinh, tyLeThucTePhanVan: 0, tyLeKeHoachPhanVan: 0, chenhLechPhanVan: 0, mucCham: null, quaHan: false, duKienKetThuc: null, batDauThucTe: null, ketThucThucTe: null,
  ngayThucTeTuNhatKy: false, mocHopDong: null, canhBao: [],
  khoiLuong: v.khoiLuong.map((q) => ({ dongBoqKey: q.dongBoqKey, maDong: q.maDong, noiDung: q.noiDung, donVi: q.donVi, keHoach: q.khoiLuong, daXacNhan: '0.0000', khongPhanDinh: '0.0000', tyLePhanVan: 0 })),
});
const baseline = (extra: Partial<BaselineView> = {}): BaselineView => ({
  id: 'b0', so: 0, ten: 'Baseline 0', ngayChup: day('2026-11-01'), nguoiChupId: 'u-cht', nguoiChup: 'Chỉ huy trưởng giả lập', nguoiDuyetId: 'u-gd', nguoiDuyet: 'Giám đốc dự án giả lập', duyetLuc: '2026-11-02T03:00:00.000Z', lyDo: null, thayDoiCanCuId: null,
  trangThai: 'DA_DUYET', ...extra,
});
const DRAFT = baseline({ id: 'b1', so: 1, ten: 'Baseline 1', trangThai: 'NHAP', nguoiDuyetId: null, nguoiDuyet: null, duyetLuc: null, lyDo: 'đổi biện pháp thi công (giả lập)' });
const row = (extra: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: 's1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'NHAP', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', soCongViec: 4, batDau: day('2026-11-02'), ketThuc: day('2026-12-19'), soBaseline: 2, baselineDaDuyetMoiNhat: { id: 'b0', so: 0, ten: 'Baseline 0' },
  lapLuc: '2026-11-01T02:00:00.000Z', ...extra,
});
const detail = (extra: Partial<ScheduleDetail> = {}): ScheduleDetail => ({
  id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'NHAP', lich: { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: [], nguonNgayNghi: 'CHUNG' }, congViec: VIEWS,
  phuThuoc: [{ id: 'd1', viecTruocId: 't2', viecSauId: 't3', kieu: 'FS', doTre: 2, ngaySomNhat: day('2026-11-18'), viPham: false }],
  baseline: [baseline(), DRAFT], canhBao: [], ghiChu: '', ...extra,
});
const PROGRESS: Progress = {
  id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'NHAP', ngay: day('2026-11-28'), soVoi: { loai: 'BASELINE', baseline: baseline() }, nguong: { chamVangDiem: 10, chamDoDiem: 20 },
  tongHop: { tyLeThucTePhanVan: 0, tyLeKeHoachPhanVan: 0, chenhLechPhanVan: 0, soViecCham: 0, soViecChamDo: 0, soMocNguyCoTre: 0 }, congViec: VIEWS.map(progressTask), phuThuocViPham: [], canhBao: [], ghiChu: '',
};
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [{ id: 'w2', code: 'T1.1', name: 'Cọc trụ T1', children: [] }] }];
const MILESTONES = { ngay: day('2026-11-28'), soNgayThongBao: null, thanhToanTruocPhuLuc: null, moc: [{ id: 'm1', hopDongId: 'c1', ma: 'HT', ten: 'Hoàn thành mố trụ (giả lập)', loai: 'TRUNG_GIAN', thuTu: 1, ngayGoc: day('2026-12-15'), ngayHienHanh: day('2026-12-15'), soNgayDaGiaHan: 0, ngayThucTe: null, daDat: false, soNgayCham: 0 }] };
const BOQ = { dong: [
  { lineKey: 'k1', code: 'BOQ-01', description: 'Bê tông cọc khoan nhồi (giả lập)', unit: 'm3', quantity: '400.0000', unitPrice: null },
  { lineKey: 'k2', code: 'BOQ-02', description: 'Cốt thép cọc khoan nhồi (giả lập)', unit: 'tấn', quantity: '62.5000', unitPrice: null },
] };
const CALENDAR = { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: ['2027-01-01'], nguonNgayNghi: 'CHUNG' };
const routes = (me: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập Km12' }, '/api/du-an/p1/tien-do': [row()], '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }], '/api/tien-do/s1': detail(), '/api/tien-do/s1/tinh-hinh': PROGRESS,
  '/api/du-an/p1/thay-doi': [{ id: 'gh1', so: 'GH-001', tieuDe: 'Gia hạn do bàn giao mặt bằng chậm (giả lập)', trangThai: 'CHAP_THUAN' }], '/api/du-an/p1/hang-muc': WBS, '/api/hop-dong/c1/moc': MILESTONES, '/api/hop-dong/c1/boq': BOQ,
  '/api/du-an/p1/tien-do/lich': CALENDAR, '/api/cong-viec-tien-do/t3/phan-tram-tay': [], ...extra,
});

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  vi.stubGlobal('confirm', () => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M12-4b: hàm thuần', () => {
  it('nội dung gửi của công việc: kiểm điền đủ; mốc không gửi ngày kết thúc; việc tóm tắt không gửi loại; ô trống thành null', () => {
    expect(() => toTaskPayload(EMPTY_TASK_FORM)).toThrow(/Phải ghi tên công việc/);
    expect(() => toTaskPayload({ ...EMPTY_TASK_FORM, ten: 'x' })).toThrow(/ngày bắt đầu kế hoạch/);
    expect(() => toTaskPayload({ ...EMPTY_TASK_FORM, ten: 'x', batDau: '2026-11-10' })).toThrow(/ngày kết thúc kế hoạch/);
    expect(() => toTaskPayload({ ...EMPTY_TASK_FORM, ten: 'x', batDau: '2026-11-10', ketThuc: '2026-11-09' })).toThrow(/không được trước ngày bắt đầu/);
    expect(() => toTaskPayload({ ...EMPTY_TASK_FORM, ten: 'x', batDau: '2026-11-10', ketThuc: '2026-11-12', ketThucThucTe: '2026-11-12' })).toThrow(/phải có ngày bắt đầu thực tế/);
    expect(toTaskPayload({ ...EMPTY_TASK_FORM, ten: ' Trụ T2 ', ma: ' T2 ', batDau: '2026-11-10', ketThuc: '2026-11-20', chaId: 't1', gang: true })).toEqual({
      ten: 'Trụ T2', ma: 'T2', chaId: 't1', loai: 'CONG_VIEC', batDau: '2026-11-10', ketThuc: '2026-11-20', hangMucId: null, gang: true, mocHopDongId: null, batDauThucTe: null, ketThucThucTe: null,
    });
    const milestone = toTaskPayload({ ...EMPTY_TASK_FORM, ten: 'Thông xe', loai: 'MOC', batDau: '2027-03-20' });
    expect(milestone).toMatchObject({ loai: 'MOC', batDau: '2027-03-20' });
    expect(milestone).not.toHaveProperty('ketThuc');
    const summary = toTaskPayload(taskToForm(VIEWS[0]), true);
    expect(summary).not.toHaveProperty('loai');
    expect(summary).toMatchObject({ ten: 'Phần cầu (giả lập)', batDau: '2026-11-02', ketThuc: '2026-12-19' });
    expect(taskToForm(VIEWS[1])).toMatchObject({ ma: 'C-01', chaId: 't1', hangMucId: 'w1', gang: true, loai: 'CONG_VIEC' });
    expect(taskToForm(VIEWS[3])).toMatchObject({ loai: 'MOC', batDau: '2026-12-01', ketThuc: '' });
    // Mã hiển thị là số thứ tự theo cây thì ô mã WBS để trống (không ghi số thứ tự thành mã).
    expect(taskToForm(VIEWS[2]).ma).toBe('');
  });

  it('việc cha chọn được: không phải chính nó, việc bên dưới nó, mốc, hay việc đang gắn dòng khối lượng', () => {
    expect(parentOptions(VIEWS, null).map((t) => t.id)).toEqual(['t1', 't3']);
    expect(parentOptions(VIEWS, 't1').map((t) => t.id)).toEqual([]);
    expect(parentOptions(VIEWS, 't3').map((t) => t.id)).toEqual(['t1']);
  });

  it('phụ thuộc, dòng khối lượng, ngày nghỉ, baseline nháp: kiểm ở máy trước khi gửi', () => {
    expect(parseLag('')).toBe(0);
    expect(parseLag(' -1 ')).toBe(-1);
    expect(() => parseLag('2,5')).toThrow(/số nguyên ngày làm việc/);
    expect(() => toDependencyPayload({ viecTruocId: '', kieu: 'FS', doTre: '' }, 't3')).toThrow(/chọn việc trước/);
    expect(toDependencyPayload({ viecTruocId: 't2', kieu: 'SS', doTre: '3' }, 't3')).toEqual({ viecTruocId: 't2', viecSauId: 't3', kieu: 'SS', doTre: 3 });
    expect(quantityRows(VIEWS[1])).toEqual([{ dongBoqKey: 'k1', khoiLuong: '400' }]);
    expect(toQuantitiesPayload([{ dongBoqKey: 'k1', khoiLuong: '1.250,5' }, { dongBoqKey: 'k2', khoiLuong: '' }])).toEqual({ dong: [{ dongBoqKey: 'k1', khoiLuong: '1250.5' }, { dongBoqKey: 'k2' }] });
    expect(toQuantitiesPayload([])).toEqual({ dong: [] });
    expect(() => toQuantitiesPayload([{ dongBoqKey: '', khoiLuong: '1' }])).toThrow(/Dòng 1: phải chọn dòng BOQ/);
    expect(() => toQuantitiesPayload([{ dongBoqKey: 'k1', khoiLuong: '1' }, { dongBoqKey: 'k1', khoiLuong: '2' }])).toThrow(/Dòng 2: dòng BOQ bị lặp/);
    expect(() => toQuantitiesPayload([{ dongBoqKey: 'k1', khoiLuong: '0' }])).toThrow(/phải lớn hơn 0/);
    expect(() => toQuantitiesPayload([{ dongBoqKey: 'k1', khoiLuong: '1.250' }])).toThrow(/dễ nhầm/);
    expect(addHoliday(['2027-01-01'], '2026-12-25')).toEqual(['2026-12-25', '2027-01-01']);
    expect(addHoliday(['2027-01-01'], '2027-01-01')).toEqual(['2027-01-01']);
    expect(() => addHoliday([], '')).toThrow(/chọn ngày nghỉ/);
    expect(weekdaysText([6, 1, 2, 3, 4, 5])).toBe('thứ Hai, thứ Ba, thứ Tư, thứ Năm, thứ Sáu, thứ Bảy');
    expect(weekdaysText([0, 1])).toBe('thứ Hai, Chủ nhật');
    expect(() => toBaselineEditPayload({ ten: ' ', lyDo: 'x', thayDoiCanCuId: '' }, 1)).toThrow(/tên baseline/);
    expect(() => toBaselineEditPayload({ ten: 'Baseline 1', lyDo: '', thayDoiCanCuId: '' }, 1)).toThrow(/phải ghi lý do/);
    expect(toBaselineEditPayload({ ten: 'Baseline 0', lyDo: '', thayDoiCanCuId: '' }, 0)).toEqual({ ten: 'Baseline 0', lyDo: '', thayDoiCanCuId: null });
  });
});

describe('M12-4b: thêm, sửa, xóa công việc', () => {
  it('thêm công việc từ trang tiến độ: thiếu ngày thì báo ngay không gửi; đủ thì gửi kèm việc cha, hạng mục, mốc hợp đồng; lỗi máy chủ hiện trong hộp thoại', async () => {
    let fail = true;
    const server = mockServer(routes(CHIEF, { 'POST /api/tien-do/s1/cong-viec': () => (fail ? { status: 400, body: { message: 'Công việc chưa hợp lệ.', chiTiet: ['Mốc hợp đồng không thuộc hợp đồng gắn với bản tiến độ.'] } } : { body: { id: 't9' } }) }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm công việc' }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm công việc' });
    type('Tên công việc', 'Trụ T2 (giả lập)', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm công việc' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Phải ghi ngày bắt đầu kế hoạch.');
    expect(sent(server, 'POST')).toHaveLength(0);
    // Việc cha: chỉ việc nhận được việc con (mốc và việc đang gắn dòng khối lượng không có trong danh sách).
    expect(within(within(dialog).getByLabelText('Việc cha')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Không có (việc gốc)', '1 Phần cầu (giả lập)', '— 1.2 Mố M1 (giả lập)']);
    type('Việc cha', 't1', dialog);
    type('Bắt đầu kế hoạch', '2026-11-20', dialog);
    type('Kết thúc kế hoạch', '2026-12-10', dialog);
    await within(dialog).findByRole('option', { name: '— T1.1 Cọc trụ T1' });
    type('Hạng mục của dự án', 'w2', dialog);
    await within(dialog).findByRole('option', { name: 'HT — Hoàn thành mố trụ (giả lập) (ngày hiện hành 15/12/2026)' });
    type('Mốc hợp đồng', 'm1', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm công việc' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Công việc chưa hợp lệ. Mốc hợp đồng không thuộc hợp đồng gắn với bản tiến độ.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fail = false;
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm công việc' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(jsonOf(sent(server, 'POST')[1].body)).toEqual({ ten: 'Trụ T2 (giả lập)', ma: null, chaId: 't1', loai: 'CONG_VIEC', batDau: '2026-11-20', ketThuc: '2026-12-10', hangMucId: 'w2', gang: false, mocHopDongId: 'm1', batDauThucTe: null, ketThucThucTe: null });
  });

  it('chọn loại Mốc thì chỉ còn một ô ngày; sửa công việc mở sẵn dữ liệu đang có; thêm việc con điền sẵn việc cha', async () => {
    const server = mockServer(routes(CHIEF, { 'PUT /api/cong-viec-tien-do/t3': {}, 'POST /api/tien-do/s1/cong-viec': {} }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t3" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa công việc' }));
    let dialog = await screen.findByRole('dialog', { name: 'Sửa công việc 1.2' });
    expect(within(dialog).getByLabelText('Tên công việc')).toHaveValue('Mố M1 (giả lập)');
    expect(within(dialog).getByLabelText('Việc cha')).toHaveValue('t1');
    expect(within(dialog).getByLabelText('Kết thúc kế hoạch')).toHaveValue('2026-12-19');
    await waitFor(() => expect(within(dialog).getByLabelText('Mốc hợp đồng')).toHaveValue('m1'));
    type('Loại', 'MOC', dialog);
    expect(within(dialog).queryByLabelText('Kết thúc kế hoạch')).toBeNull();
    expect(within(dialog).getByLabelText('Ngày của mốc')).toHaveValue('2026-11-16');
    type('Loại', 'CONG_VIEC', dialog);
    type('Kết thúc kế hoạch', '2026-12-12', dialog);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Việc găng/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu công việc' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toMatchObject({ ten: 'Mố M1 (giả lập)', chaId: 't1', loai: 'CONG_VIEC', batDau: '2026-11-16', ketThuc: '2026-12-12', gang: true, mocHopDongId: 'm1' });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Thêm việc con' }));
    dialog = await screen.findByRole('dialog', { name: 'Thêm công việc' });
    expect(within(dialog).getByLabelText('Việc cha')).toHaveValue('t3');
  });

  it('việc tóm tắt: không sửa ngày (lấy theo việc con), không có nút xóa; việc đang gắn dòng khối lượng không có nút thêm việc con; mốc không có nút thêm việc con', async () => {
    const server = mockServer(routes(CHIEF, { 'PUT /api/cong-viec-tien-do/t1': {} }));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa công việc' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa công việc 1' });
    expect(within(dialog).getByRole('note')).toHaveTextContent('Đây là việc tóm tắt: ngày bắt đầu, kết thúc lấy theo các việc con (02/11/2026 – 19/12/2026)');
    expect(within(dialog).queryByLabelText('Bắt đầu kế hoạch')).toBeNull();
    expect(within(dialog).queryByLabelText('Loại')).toBeNull();
    type('Tên công việc', 'Phần cầu chính (giả lập)', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu công việc' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    const body = jsonOf(sent(server, 'PUT')[0].body);
    expect(body).toMatchObject({ ten: 'Phần cầu chính (giả lập)', batDau: '2026-11-02', ketThuc: '2026-12-19' });
    expect(body).not.toHaveProperty('loai');
    expect(screen.queryByRole('button', { name: 'Xóa công việc' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Thêm việc con' })).toBeInTheDocument();
    first.unmount();

    mockServer(routes(CHIEF));
    const second = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" />);
    await screen.findByRole('button', { name: 'Sửa công việc' });
    expect(screen.queryByRole('button', { name: 'Thêm việc con' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Xóa công việc' })).toBeInTheDocument();
    second.unmount();

    mockServer(routes(CHIEF, { '/api/cong-viec-tien-do/t4/phan-tram-tay': [] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t4" />);
    await screen.findByRole('button', { name: 'Sửa công việc' });
    expect(screen.queryByRole('button', { name: 'Thêm việc con' })).toBeNull();
  });

  it('xóa công việc: hỏi lại rồi mới xóa, xong thì về bản tiến độ; máy chủ từ chối thì báo cạnh nút và ở lại trang', async () => {
    let refuse = true;
    const server = mockServer(routes(CHIEF, { 'DELETE /api/cong-viec-tien-do/t3': () => (refuse ? { status: 409, body: { message: 'Công việc còn việc con nên chưa xóa được.' } } : { body: { daXoa: true } }) }));
    const asked: string[] = [];
    vi.stubGlobal('confirm', (text: string) => (asked.push(text), true));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t3" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa công việc' }));
    expect(await screen.findByText('Công việc còn việc con nên chưa xóa được.')).toBeInTheDocument();
    expect(asked[0]).toContain('Xóa công việc "Mố M1 (giả lập)"?');
    expect(window.location.hash).toBe('');
    refuse = false;
    fireEvent.click(screen.getByRole('button', { name: 'Xóa công việc' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/tien-do/s1'));
    expect(sent(server, 'DELETE')).toHaveLength(2);
  });

  it('bài 12: người chỉ xem không có nút thêm, sửa, xóa công việc, không có khối sửa phụ thuộc, sửa dòng khối lượng; bản lưu trữ cũng vậy', async () => {
    mockServer(routes(KEEPER));
    // M12-9: dòng khối lượng nằm ở thẻ Khối lượng của trang chi tiết công việc.
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" taskTab="khoi-luong" />);
    await screen.findByRole('table', { name: 'Dòng khối lượng gắn với công việc' });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Sửa công việc' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Xóa công việc' })).toBeNull();
    expect(screen.queryByText('Sửa phụ thuộc')).toBeNull();
    expect(screen.queryByText('Sửa dòng khối lượng gắn')).toBeNull();
    first.unmount();

    mockServer(routes(DIRECTOR, { '/api/du-an/p1/tien-do': [row({ trangThai: 'LUU_TRU' })] }));
    const second = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" taskTab="khoi-luong" />);
    await screen.findByRole('table', { name: 'Dòng khối lượng gắn với công việc' });
    expect(screen.queryByRole('button', { name: 'Sửa công việc' })).toBeNull();
    expect(screen.queryByText('Sửa phụ thuộc')).toBeNull();
    second.unmount();

    mockServer(routes(DIRECTOR, { '/api/du-an/p1/tien-do': [row({ trangThai: 'LUU_TRU' })] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    expect(screen.queryByRole('button', { name: 'Thêm công việc' })).toBeNull();
    expect(await screen.findByText(/Bản tiến độ đã lưu trữ: chỉ để xem/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu tên' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu trữ' })).toBeNull();
  });
});

describe('M12-4b: phụ thuộc và dòng khối lượng', () => {
  it('thêm việc trước (không liệt kê chính nó và việc đã là việc trước), sửa kiểu và độ trễ, gỡ; vòng lặp do máy chủ báo thì hiện nguyên văn', async () => {
    let cycle = true;
    const server = mockServer(routes(CHIEF, {
      'POST /api/tien-do/s1/phu-thuoc': () => (cycle ? { status: 409, body: { message: 'Phụ thuộc này tạo thành vòng lặp (việc sau đang đứng trước việc trước).' } } : { body: { id: 'd2' } }),
      'PUT /api/phu-thuoc-tien-do/d1': {}, 'DELETE /api/phu-thuoc-tien-do/d1': { daXoa: true },
    }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t3" />);
    const group = await screen.findByRole('group', { name: 'Thêm việc trước' });
    expect(within(within(group).getByLabelText('Thêm việc trước')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn công việc', '1 Phần cầu (giả lập)', '2 Bàn giao mặt bằng đợt 2 (giả lập)']);
    fireEvent.click(within(group).getByRole('button', { name: 'Thêm việc trước' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Phải chọn việc trước.');
    type('Thêm việc trước', 't4', group);
    type('Kiểu', 'SS', group);
    type('Độ trễ (ngày làm việc)', '-2', group);
    fireEvent.click(within(group).getByRole('button', { name: 'Thêm việc trước' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Phụ thuộc này tạo thành vòng lặp'));
    cycle = false;
    fireEvent.click(within(group).getByRole('button', { name: 'Thêm việc trước' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(2));
    expect(jsonOf(sent(server, 'POST')[1].body)).toEqual({ viecTruocId: 't4', viecSauId: 't3', kieu: 'SS', doTre: -2 });

    const list = screen.getByRole('list', { name: 'Sửa phụ thuộc' });
    expect(list).toHaveTextContent('Chờ C-01 Cọc khoan nhồi trụ T1 (giả lập) (FS, +2 ngày)');
    fireEvent.click(within(list).getByRole('button', { name: 'Sửa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa phụ thuộc' });
    type('Kiểu', 'FF', dialog);
    type('Độ trễ (ngày làm việc)', '2,5', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu phụ thuộc' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Độ trễ phải là số nguyên ngày làm việc');
    type('Độ trễ (ngày làm việc)', '0', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu phụ thuộc' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ kieu: 'FF', doTre: 0 });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(screen.getByRole('list', { name: 'Sửa phụ thuộc' })).getByRole('button', { name: 'Gỡ' }));
    await waitFor(() => expect(sent(server, 'DELETE').map((c) => c.url)).toEqual(['/api/phu-thuoc-tien-do/d1']));
  });

  it('gắn dòng BOQ: mở sẵn dòng đang gắn, thêm dòng, bỏ trống khối lượng thì máy chủ lấy khối lượng hợp đồng; dòng lặp báo ngay; không có đơn giá nào', async () => {
    const server = mockServer(routes(CHIEF, { 'PUT /api/cong-viec-tien-do/t2/khoi-luong': {} }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" taskTab="khoi-luong" />);
    const first = await screen.findByRole('group', { name: 'Dòng khối lượng 1' });
    await within(first).findByRole('option', { name: 'BOQ-02 — Cốt thép cọc khoan nhồi (giả lập)' });
    expect(within(first).getByLabelText('Dòng BOQ 1')).toHaveValue('k1');
    expect(within(first).getByLabelText('Khối lượng kế hoạch 1')).toHaveValue('400');
    expect(first).toHaveTextContent('Khối lượng hợp đồng: 400 m3. Bỏ trống thì lấy khối lượng hợp đồng.');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm dòng BOQ' }));
    const second = screen.getByRole('group', { name: 'Dòng khối lượng 2' });
    type('Dòng BOQ 2', 'k1', second);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu dòng khối lượng' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Dòng 2: dòng BOQ bị lặp.');
    expect(sent(server, 'PUT')).toHaveLength(0);
    type('Dòng BOQ 2', 'k2', second);
    type('Khối lượng kế hoạch 1', '350,5', first);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu dòng khối lượng' }));
    expect(await screen.findByText('Đã lưu dòng khối lượng của công việc.')).toBeInTheDocument();
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ dong: [{ dongBoqKey: 'k1', khoiLuong: '350.5' }, { dongBoqKey: 'k2' }] });
    // Gỡ hết dòng rồi lưu: gửi danh sách rỗng.
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ dòng 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ dòng 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu dòng khối lượng' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(2));
    expect(jsonOf(sent(server, 'PUT')[1].body)).toEqual({ dong: [] });
    expect(document.body.textContent).not.toMatch(/đơn giá|thành tiền/i);
  });

  it('bản tiến độ chưa gắn hợp đồng: không có khối sửa dòng khối lượng, có lời giải thích; ô mốc hợp đồng cũng không hiện', async () => {
    mockServer(routes(CHIEF, { '/api/tien-do/s1': detail({ hopDongId: null }) }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" taskTab="khoi-luong" />);
    expect(await screen.findByText('Bản tiến độ chưa gắn hợp đồng nên chưa gắn được dòng BOQ.')).toBeInTheDocument();
    expect(screen.queryByText('Sửa dòng khối lượng gắn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa công việc' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Mốc hợp đồng')).toBeNull();
  });
});

describe('M12-4b: ngày nghỉ của dự án, quản lý bản tiến độ, baseline nháp', () => {
  it('ngày nghỉ: ai cũng xem được; người có quyền duyệt thêm, bỏ ngày rồi lưu thành danh sách riêng của dự án; dùng lại danh sách chung gửi null', async () => {
    mockServer(routes(CHIEF));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    expect(await screen.findByText(/Ngày làm việc trong tuần:/)).toHaveTextContent('thứ Hai, thứ Ba, thứ Tư, thứ Năm, thứ Sáu, thứ Bảy');
    expect(screen.getByRole('list', { name: 'Ngày nghỉ' })).toHaveTextContent('01/01/2027');
    expect(screen.getByText('Danh sách chung')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Thêm công việc' });
    await waitFor(() => expect(screen.queryByLabelText('Thêm ngày nghỉ')).toBeNull());
    first.unmount();

    const server = mockServer(routes(DIRECTOR, { 'PUT /api/du-an/p1/tien-do/ngay-nghi': { ...CALENDAR, nguonNgayNghi: 'DU_AN' } }));
    const second = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm vào danh sách' }));
    expect(await screen.findByText('Phải chọn ngày nghỉ.')).toBeInTheDocument();
    type('Thêm ngày nghỉ', '2026-12-25');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào danh sách' }));
    expect(screen.getByRole('list', { name: 'Ngày nghỉ' })).toHaveTextContent('25/12/2026');
    expect(screen.getByText(/Danh sách đang sửa chưa được lưu/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ngày nghỉ 01/01/2027' }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngày nghỉ riêng của dự án' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ ngayNghi: ['2026-12-25'] });
    second.unmount();

    const again = mockServer(routes(DIRECTOR, { '/api/du-an/p1/tien-do/lich': { ...CALENDAR, ngayNghi: ['2026-12-25'], nguonNgayNghi: 'DU_AN' }, 'PUT /api/du-an/p1/tien-do/ngay-nghi': CALENDAR }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    expect(await screen.findByText('Riêng của dự án')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dùng lại danh sách chung' }));
    await waitFor(() => expect(sent(again, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(again, 'PUT')[0].body)).toEqual({ ngayNghi: null });
  });

  it('quản lý bản tiến độ: đổi tên, lưu trữ (người có quyền duyệt), xóa bản nháp rồi về trang tiến độ của dự án; chỉ huy trưởng không có nút lưu trữ; bản đang dùng không có nút xóa', async () => {
    const server = mockServer(routes(DIRECTOR, { 'PUT /api/tien-do/s1': detail(), 'POST /api/tien-do/s1/luu-tru': detail(), 'DELETE /api/tien-do/s1': { daXoa: true } }));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const save = await screen.findByRole('button', { name: 'Lưu tên' });
    const group = save.closest('.ui-thanh') as HTMLElement;
    type('Tên bản tiến độ', 'Tiến độ điều chỉnh lần 1 (giả lập)', group);
    fireEvent.click(save);
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ ten: 'Tiến độ điều chỉnh lần 1 (giả lập)' });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }));
    await waitFor(() => expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/tien-do/s1/luu-tru']));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bản nháp' }));
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1/tien-do'));
    expect(sent(server, 'DELETE').map((c) => c.url)).toEqual(['/api/tien-do/s1']);
    first.unmount();

    mockServer(routes(CHIEF, { '/api/du-an/p1/tien-do': [row({ trangThai: 'DANG_DUNG' })] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('button', { name: 'Lưu tên' });
    // Quyền hiện nút được biết sau khi máy chủ trả "tôi là ai" (trước đó giao diện cứ hiện, máy chủ là nơi từ chối).
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lưu trữ' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Xóa bản nháp' })).toBeNull();
  });

  it('bài 8: baseline đã duyệt không có nút sửa, xóa; baseline nháp sửa được tên, lý do, căn cứ (thiếu lý do báo ngay) và xóa được', async () => {
    const server = mockServer(routes(CHIEF, { 'PUT /api/baseline-tien-do/b1': {}, 'DELETE /api/baseline-tien-do/b1': { daXoa: true } }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Baseline của bản tiến độ' });
    const rows = within(table).getAllByRole('row').slice(1);
    await waitFor(() => expect(within(rows[1]).getByRole('button', { name: 'Sửa Baseline 1' })).toBeInTheDocument());
    expect(within(rows[0]).queryByRole('button')).toBeNull();
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Sửa Baseline 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa Baseline 1' });
    expect(dialog).toHaveTextContent('Chụp ngày 01/11/2026. Ngày kế hoạch đã chụp không sửa được');
    expect(within(dialog).getByLabelText('Lý do')).toHaveValue('đổi biện pháp thi công (giả lập)');
    type('Lý do', ' ', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu baseline' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
    expect(sent(server, 'PUT')).toHaveLength(0);
    type('Tên baseline', 'Baseline sau gia hạn', dialog);
    type('Lý do', 'gia hạn GH-001 đã chấp thuận', dialog);
    await within(dialog).findByRole('option', { name: 'GH-001 — Gia hạn do bàn giao mặt bằng chậm (giả lập)' });
    type('Căn cứ: thay đổi gia hạn đã được chấp thuận', 'gh1', dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu baseline' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ ten: 'Baseline sau gia hạn', lyDo: 'gia hạn GH-001 đã chấp thuận', thayDoiCanCuId: 'gh1' });
    fireEvent.click(within(screen.getByRole('table', { name: 'Baseline của bản tiến độ' })).getByRole('button', { name: 'Xóa nháp' }));
    await waitFor(() => expect(sent(server, 'DELETE').map((c) => c.url)).toEqual(['/api/baseline-tien-do/b1']));
  });

  it('người chỉ xem: không có nút sửa, xóa baseline nháp, không có khối quản lý bản tiến độ', async () => {
    mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Baseline của bản tiến độ' });
    await screen.findByText(/Ngày làm việc trong tuần:/);
    await waitFor(() => expect(within(table).queryByRole('button')).toBeNull());
    expect(screen.queryByText('Quản lý bản tiến độ này')).toBeNull();
  });
});
