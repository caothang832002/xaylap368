// M12-11 (docs/58 mục A.4.2, A.4.3, A.6 số 1): màn hình Tiến độ — nút "Cột" (chọn và sắp cột, lưu theo người), ô chọn kiểu so, các cột
// mới do máy chủ tính (M12-10), kéo thả thanh Gantt có hộp xác nhận và lý do, thẻ Lịch sử chỉnh; điện thoại sửa ngày bằng form có lý
// do. Phần giao diện của kiểm thử A.7 số 3, 4, 5. Giao diện không tự tính ngày làm việc hay cảnh báo: chỉ đổi điểm ảnh ra số ngày
// lịch, gửi máy chủ xem trước, chỉ "Lưu" mới ghi. Cảnh báo trễ mốc hợp đồng đến từ M11 qua máy chủ (PL-27, CHUA-DOI-CHIEU).
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ScheduleProjectPage } from '../../app/web/src/pages/SchedulePage';
import { parseRoute } from '../../app/web/src/router';
import {
  datesChanged, dragDates, dragDays, FALLBACK_COLUMNS, moveColumn, rangeText, SCALE_PX, SCHEDULE_COLUMNS, shownColumns, signedDays, toColumnsPayload, toDragPayload,
  type BaselineView, type DragBox, type Progress, type ProgressTask, type ScheduleChangeRow, type ScheduleDetail, type ScheduleRow,
} from '../../app/web/src/schedule/model';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['TIEN_DO_SUA']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const D = (d: string) => `${d}T00:00:00.000Z`;

const row = (extra: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: 's1', ten: 'Tiến độ giả lập M12-11', trangThai: 'DANG_DUNG', hopDongId: 'c1', soHopDong: 'HĐ-GL-11', soCongViec: 3, batDau: D('2026-11-02'), ketThuc: D('2026-11-28'),
  soBaseline: 1, baselineDaDuyetMoiNhat: { id: 'b0', so: 0, ten: 'Baseline 0' }, lapLuc: D('2026-11-01'), ...extra,
});
const baseline: BaselineView = {
  id: 'b0', so: 0, ten: 'Baseline 0', ngayChup: D('2026-11-01'), nguoiChupId: 'u-cht', nguoiChup: 'Chỉ huy trưởng giả lập', nguoiDuyetId: 'u-gd', nguoiDuyet: 'Giám đốc giả lập', duyetLuc: D('2026-11-02'), lyDo: null, thayDoiCanCuId: null, trangThai: 'DA_DUYET',
};
const task = (extra: Partial<ProgressTask>): ProgressTask => ({
  id: 't', taskKey: 'k', ma: '1', ten: 'Công việc giả lập', chaId: null, cap: 1, loai: 'CONG_VIEC', gang: false, hangMucId: null, batDau: D('2026-11-02'), ketThuc: D('2026-11-14'), thoiLuongNgay: 11,
  baselineBatDau: D('2026-11-02'), baselineKetThuc: D('2026-11-14'), coTrongBaseline: true, lechKetThucNgay: 0, cachTinh: 'THEO_KHOI_LUONG', tyLeThucTePhanVan: 0, tyLeKeHoachPhanVan: 0, chenhLechPhanVan: 0,
  mucCham: null, quaHan: false, duKienKetThuc: null, batDauThucTe: null, ketThucThucTe: null, ngayThucTeTuNhatKy: false, mocHopDong: null, khoiLuong: [], canhBao: [], ...extra,
});
const TASKS: ProgressTask[] = [
  task({ id: 't1', ma: '1', ten: 'Kết cấu phần dưới (giả lập)', loai: 'TOM_TAT', cachTinh: 'THEO_VIEC_CON', ketThuc: D('2026-11-28'), thoiLuongNgay: 23 }),
  task({
    id: 't2', ma: '1.1', ten: 'Bê tông mố M1 (giả lập)', chaId: 't1', cap: 2, tyLeThucTePhanVan: 2000, tyLeKeHoachPhanVan: 6363, chenhLechPhanVan: -4363, mucCham: 'DO',
    soNgayDaQua: 7, soNgayDat: 2, chenhLechNgay: -5, khoiLuongKeHoach: '400.0000', khoiLuongCanDat: '254.5200', khoiLuongThucTe: '80.0000', chenhLechKhoiLuong: '-174.5200',
    thanhTienKeHoach: null, thanhTienThucTe: null, thanhTienConLai: null,
    khoiLuong: [{ dongBoqKey: 'k1', maDong: 'BT-M1', noiDung: 'Bê tông mố (giả lập)', donVi: 'm3', keHoach: '400.0000', daXacNhan: '80.0000', khongPhanDinh: '0.0000', tyLePhanVan: 2000 }],
  }),
  task({ id: 't3', ma: '2', ten: 'Xong gối cầu (giả lập)', loai: 'MOC', cachTinh: 'NHAP_TAY', batDau: D('2026-11-20'), ketThuc: D('2026-11-20'), thoiLuongNgay: 0, soNgayDaQua: 0, soNgayDat: 0, chenhLechNgay: 0 }),
];
const withMoney = TASKS.map((t) => (t.id === 't2' ? { ...t, thanhTienKeHoach: '1000000000', thanhTienThucTe: '200000000', thanhTienConLai: '800000000' } : t));
const progress = (extra: Partial<Progress> = {}): Progress => ({
  id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ giả lập M12-11', trangThai: 'DANG_DUNG', ngay: D('2026-11-10'), soVoi: { loai: 'BASELINE', baseline }, nguong: { chamVangDiem: 10, chamDoDiem: 20 },
  kieuSo: 'BASELINE_THUC_TE', moTaKieuSo: 'Baseline so với thực tế (Baseline 0)', xemDuocTien: false,
  tongHop: { tyLeThucTePhanVan: 2000, tyLeKeHoachPhanVan: 6363, chenhLechPhanVan: -4363, soViecCham: 1, soViecChamDo: 1, soMocNguyCoTre: 0 },
  congViec: TASKS, phuThuocViPham: [], canhBao: [], ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc.', ...extra,
});
const detail = (extra: Partial<ScheduleDetail> = {}): ScheduleDetail => ({
  id: 's1', duAnId: 'p1', hopDongId: null, ten: 'Tiến độ giả lập M12-11', trangThai: 'DANG_DUNG', lich: { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: [], nguonNgayNghi: 'CHUNG' },
  congViec: TASKS.map((t) => ({
    id: t.id, ma: t.ma, maWbs: null, ten: t.ten, chaId: t.chaId, cap: t.cap, loai: t.loai, cachTinh: t.cachTinh, batDau: t.batDau, ketThuc: t.ketThuc, hangMucId: null, gang: false, mocHopDongId: null, batDauThucTe: null, ketThucThucTe: null,
    khoiLuong: t.khoiLuong.map((q) => ({ dongBoqKey: q.dongBoqKey, maDong: q.maDong, noiDung: q.noiDung, donVi: q.donVi, khoiLuong: q.keHoach, conTrongBoq: true })),
  })),
  phuThuoc: [], baseline: [baseline], canhBao: [], ghiChu: '', ...extra,
});
const PREF = { maBang: 'tien-do', cot: ['ma', 'ten', 'khoiLuongCanDat', 'chenhLechKhoiLuong', 'chenhLechNgay', 'thanhTienKeHoach'], macDinh: false, cotMacDinh: [...FALLBACK_COLUMNS], cotCoThe: [...SCHEDULE_COLUMNS] };
const routes = (me: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-11', name: 'Cầu giả lập M12-11' }, '/api/du-an/p1/tien-do': [row()], '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/thay-doi': [],
  '/api/tien-do/s1': detail(), '/api/tien-do/s1/tinh-hinh': progress(), '/api/tuy-chinh-bang/tien-do': PREF, '/api/cau-hinh-tien-do': { keoTha: { bat: true, buocLyDoKhiDangDung: true } }, ...extra,
});
const phone = (narrow: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: narrow, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const bar = (name: string) => {
  const gantt = screen.getByRole('img', { name: /Biểu đồ Gantt/ });
  return [...gantt.querySelectorAll('a.ui-gantt-viec')].find((a) => a.querySelector('title')?.textContent?.includes(name)) as SVGAElement;
};
const drag = (target: Element, days: number) => {
  fireEvent.mouseDown(target, { button: 0, clientX: 200 });
  fireEvent.mouseMove(window, { clientX: 200 + days * SCALE_PX.tuan });
  fireEvent.mouseUp(window, { clientX: 200 + days * SCALE_PX.tuan });
};
const box = (extra: Partial<DragBox> = {}): DragBox => ({
  congViecId: 't2', taskKey: 'k2', ten: 'Bê tông mố M1 (giả lập)', loai: 'CONG_VIEC', daLamTronNgayLamViec: true, canLyDo: true,
  cu: { batDau: D('2026-11-02'), ketThuc: D('2026-11-14'), thoiLuongNgay: 11 }, moi: { batDau: D('2026-11-09'), ketThuc: D('2026-11-23'), thoiLuongNgay: 13 },
  canhBao: [{ loai: 'TRE_MOC', noiDung: 'Có nguy cơ trễ mốc hợp đồng "Xong gối cầu (giả lập)": kết thúc mới 23/11/2026, sau ngày hiện hành của mốc 20/11/2026.', doiTuongId: 'm1' }],
  xemTruoc: true, daLuu: false, lichSuId: null, ...extra,
});

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  phone(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M12-11: hàm thuần', () => {
  it('cột hiện theo người dùng chọn: bỏ mã lạ, luôn có cột Công việc, ẩn cột tiền khi không xem được; chưa có tùy chỉnh thì dùng cột mặc định', () => {
    expect(shownColumns(['chenhLechNgay', 'ma', 'SAI', 'ma'], false)).toEqual(['ten', 'chenhLechNgay', 'ma']);
    expect(shownColumns(['ten', 'thanhTienKeHoach', 'thanhTienConLai', 'soNgayDat'], false)).toEqual(['ten', 'soNgayDat']);
    expect(shownColumns(['ten', 'thanhTienKeHoach'], true)).toEqual(['ten', 'thanhTienKeHoach']);
    expect(shownColumns(null, false)).toEqual([...FALLBACK_COLUMNS]);
    expect(moveColumn(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveColumn(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(toColumnsPayload(['soNgayDat', 'ten', 'ma', 'chenhLech'], new Set(['ma', 'soNgayDat']))).toEqual({ cot: ['soNgayDat', 'ten', 'ma'] });
    expect(() => toColumnsPayload(['ten', 'ma'], new Set())).toThrow(/ít nhất một cột/);
    expect(signedDays(-5)).toBe('−5');
    expect(signedDays(3)).toBe('+3');
    expect(signedDays(0)).toBe('0');
    expect(signedDays(null)).toBe('—');
  });

  it('kéo thả: điểm ảnh ra số ngày lịch theo tỷ lệ; dời cả thanh, kéo mép phải (không trước ngày bắt đầu), mốc chỉ dời, việc tóm tắt không kéo', () => {
    expect(dragDays(7 * SCALE_PX.tuan + 2, 'tuan')).toBe(7);
    expect(dragDays(-3 * SCALE_PX.ngay, 'ngay')).toBe(-3);
    expect(dragDays(1, 'tuan')).toBe(0);
    expect(dragDates(TASKS[1], 'move', 7)).toEqual({ batDau: '2026-11-09', ketThuc: '2026-11-21' });
    expect(dragDates(TASKS[1], 'end', 9)).toEqual({ batDau: '2026-11-02', ketThuc: '2026-11-23' });
    expect(dragDates(TASKS[1], 'end', -30)).toEqual({ batDau: '2026-11-02', ketThuc: '2026-11-02' });
    expect(dragDates(TASKS[2], 'move', -2)).toEqual({ batDau: '2026-11-18' });
    expect(dragDates(TASKS[2], 'end', 2)).toBeNull();
    expect(dragDates(TASKS[0], 'move', 2)).toBeNull();
    expect(dragDates(TASKS[1], 'move', 0)).toBeNull();
    expect(toDragPayload({ batDau: '2026-11-09', ketThuc: '2026-11-21' }, '  Mưa lớn (giả lập) ', true)).toEqual({ batDau: '2026-11-09', ketThuc: '2026-11-21', lyDo: 'Mưa lớn (giả lập)' });
    expect(toDragPayload({ batDau: '2026-11-09' }, ' ', false)).toEqual({ batDau: '2026-11-09' });
    expect(() => toDragPayload({ batDau: '2026-11-09' }, ' ', true)).toThrow(/phải ghi lý do/);
    expect(rangeText({ batDau: D('2026-11-02'), ketThuc: D('2026-11-14'), thoiLuongNgay: 11 })).toBe('02/11/2026 – 14/11/2026 (11 ngày làm việc)');
    expect(rangeText({ batDau: D('2026-11-20'), ketThuc: D('2026-11-20'), thoiLuongNgay: 0 }, 'MOC')).toBe('20/11/2026');
    const view = detail().congViec[1];
    expect(datesChanged(view, { loai: 'CONG_VIEC', batDau: '2026-11-02', ketThuc: '2026-11-14' })).toBe(false);
    expect(datesChanged(view, { loai: 'CONG_VIEC', batDau: '2026-11-02', ketThuc: '2026-11-16' })).toBe(true);
    expect(datesChanged(detail().congViec[0], { loai: 'CONG_VIEC', batDau: '2026-11-05', ketThuc: '2026-11-30' })).toBe(false);
  });

  it('đường dẫn thẻ Lịch sử chỉnh; mã không màu viết thẳng trong màn hình mới', () => {
    expect(parseRoute('#/du-an/p1/tien-do/s1/lich-su-chinh')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: null, boardTab: 'lich-su-chinh' });
    expect(parseRoute('#/du-an/p1/tien-do/s1')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: null });
    const source = readFileSync(join(__dirname, '../../app/web/src/pages/ScheduleBoardExtras.tsx'), 'utf8');
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(source).not.toMatch(/fontSize|color:|fill=|stroke=/);
  });
});

describe('M12-11: cột và kiểu so', () => {
  it('bài A.7 số 3 (giao diện): bảng hiện cột theo tùy chỉnh của người dùng, số lấy nguyên từ máy chủ; chênh lệch âm tô đỏ; không xem được đơn giá thì không có cột tiền', async () => {
    mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Mã', 'Công việc', 'KL cần đạt đến ngày xem', 'Chênh lệch KL', 'Chênh lệch ngày']));
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[1]).toHaveTextContent('1.1Bê tông mố M1 (giả lập)254,52-174,52−5');
    expect(within(rows[1]).getByText('−5')).toHaveClass('ui-chu-loi');
    // Mốc, việc tóm tắt không có khối lượng: hiện "—", không hiện 0.
    expect(rows[2]).toHaveTextContent('2Xong gối cầu (giả lập)——0');
    expect(document.body.textContent).not.toContain('Thành tiền');
    expect(screen.getByRole('note')).toHaveTextContent('Kiểu so: Baseline so với thực tế (Baseline 0). Đang so với Baseline 0');
  });

  it('người xem được đơn giá thấy cột thành tiền (máy chủ đã che theo quyền)', async () => {
    mockServer(routes(KEEPER, { '/api/tien-do/s1/tinh-hinh': progress({ xemDuocTien: true, congViec: withMoney }) }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(within(table).getByRole('columnheader', { name: 'Thành tiền kế hoạch' })).toBeInTheDocument());
    expect(within(table).getAllByRole('row')[2]).toHaveTextContent('1.000.000.000');
  });

  it('bài A.7 số 4 (giao diện): chọn kiểu so thì hỏi lại máy chủ với kieuSo; ô chọn có đủ ba kiểu', async () => {
    const server = mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    const select = screen.getByLabelText('Kiểu so');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Mặc định (có baseline thì baseline so với thực tế)', 'Kế hoạch hiện tại so với thực tế', 'Kế hoạch hiện tại so với baseline', 'Baseline so với thực tế',
    ]);
    fireEvent.change(select, { target: { value: 'HIEN_TAI_BASELINE' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/tien-do/s1/tinh-hinh?kieuSo=HIEN_TAI_BASELINE')).toBe(true));
  });

  it('nút Cột: bỏ chọn, sắp lại thứ tự rồi lưu theo người; về mặc định gọi lệnh xóa tùy chỉnh', async () => {
    const server = mockServer(routes(KEEPER, { 'PUT /api/tuy-chinh-bang/tien-do': PREF, 'DELETE /api/tuy-chinh-bang/tien-do': PREF }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(within(table).getAllByRole('columnheader')).toHaveLength(5));
    fireEvent.click(screen.getByRole('button', { name: 'Cột' }));
    const dialog = screen.getByRole('dialog', { name: 'Chọn và sắp xếp cột' });
    expect(within(dialog).getByRole('checkbox', { name: 'Công việc' })).toBeDisabled();
    expect(within(dialog).getByText(/Thành tiền kế hoạch \(không hiện với bạn\)/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Chênh lệch KL' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đưa cột Chênh lệch ngày lên' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu cột' }));
    await waitFor(() => expect(server.calls.filter((c) => c.method === 'PUT')).toHaveLength(1));
    expect(jsonOf(server.calls.find((c) => c.method === 'PUT')!.body)).toEqual({ cot: ['ma', 'ten', 'khoiLuongCanDat', 'chenhLechNgay', 'thanhTienKeHoach'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Cột' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Về mặc định' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'DELETE' && c.url === '/api/tuy-chinh-bang/tien-do')).toBe(true));
  });
});

describe('M12-11: kéo thả thanh Gantt', () => {
  it('bài A.7 số 5 (giao diện): kéo thả xem trước rồi mới lưu; hộp xác nhận hiện ngày cũ – mới, làm tròn, cảnh báo trễ mốc; bản đang dùng thiếu lý do thì không gửi; có lý do thì lưu', async () => {
    const server = mockServer(routes(CHIEF, {
      'POST /api/cong-viec-tien-do/t2/keo-tha': (init: RequestInit | undefined) => ({ status: 201, body: jsonOf(init?.body).xemTruoc ? box() : box({ xemTruoc: false, daLuu: true, lichSuId: 'h1' }) }),
    }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(bar('Bê tông mố M1')).toHaveClass('ui-gantt-keo'));
    // Việc tóm tắt không kéo được; mốc kéo được (dời); việc thường có mép phải.
    expect(bar('Kết cấu phần dưới')).not.toHaveClass('ui-gantt-keo');
    expect(bar('Xong gối cầu')).toHaveClass('ui-gantt-keo');
    expect(bar('Bê tông mố M1').querySelector('[data-mep="phai"]')).not.toBeNull();
    expect(bar('Xong gối cầu').querySelector('[data-mep="phai"]')).toBeNull();

    // Đang kéo: có bóng thanh mờ.
    fireEvent.mouseDown(bar('Bê tông mố M1'), { button: 0, clientX: 200 });
    fireEvent.mouseMove(window, { clientX: 200 + 7 * SCALE_PX.tuan });
    expect(document.querySelector('.ui-gantt-bong')).not.toBeNull();
    fireEvent.mouseUp(window, { clientX: 200 + 7 * SCALE_PX.tuan });
    expect(document.querySelector('.ui-gantt-bong')).toBeNull();

    const dialog = await screen.findByRole('dialog', { name: 'Đổi ngày "Bê tông mố M1 (giả lập)"' });
    const posts = () => server.calls.filter((c) => c.method === 'POST');
    expect(jsonOf(posts()[0].body)).toEqual({ batDau: '2026-11-09', ketThuc: '2026-11-21', xemTruoc: true });
    expect(dialog).toHaveTextContent('Ngày cũ02/11/2026 – 14/11/2026 (11 ngày làm việc)');
    expect(dialog).toHaveTextContent('Ngày mới09/11/2026 – 23/11/2026 (13 ngày làm việc)');
    expect(dialog).toHaveTextContent('làm tròn về ngày làm việc gần nhất');
    expect(within(dialog).getByRole('list', { name: 'Cảnh báo khi đổi ngày' })).toHaveTextContent('nguy cơ trễ mốc hợp đồng');
    expect(dialog).toHaveTextContent('không tự dời việc khác và không đổi baseline');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('phải ghi lý do');
    expect(posts()).toHaveLength(1);
    fireEvent.change(within(dialog).getByLabelText(/Lý do/), { target: { value: 'Mưa lớn kéo dài (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(jsonOf(posts()[1].body)).toEqual({ batDau: '2026-11-09', ketThuc: '2026-11-21', lyDo: 'Mưa lớn kéo dài (giả lập)' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Lưu xong thì hỏi lại tình hình (thanh vẽ theo ngày máy chủ đã lưu).
    await waitFor(() => expect(server.calls.filter((c) => c.url === '/api/tien-do/s1/tinh-hinh').length).toBeGreaterThan(1));
  });

  it('kéo mép phải chỉ đổi ngày kết thúc; Hủy thì không ghi gì; máy chủ từ chối ở bước xem trước thì hiện lỗi', async () => {
    let refuse = false;
    const server = mockServer(routes(CHIEF, {
      'POST /api/cong-viec-tien-do/t2/keo-tha': () => (refuse ? { status: 409, body: { message: 'Kéo thả trên Gantt đang tắt trong cấu hình tiến độ; hãy sửa ngày bằng form.' } } : { status: 201, body: box() }),
    }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(bar('Bê tông mố M1')).toHaveClass('ui-gantt-keo'));
    drag(bar('Bê tông mố M1').querySelector('[data-mep="phai"]')!, 9);
    const dialog = await screen.findByRole('dialog');
    expect(jsonOf(server.calls.filter((c) => c.method === 'POST')[0].body)).toEqual({ batDau: '2026-11-02', ketThuc: '2026-11-23', xemTruoc: true });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    refuse = true;
    drag(bar('Bê tông mố M1'), 3);
    expect(await screen.findByText(/Kéo thả trên Gantt đang tắt/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('không kéo được: người không có quyền sửa tiến độ, bản đã lưu trữ, cấu hình tắt kéo thả', async () => {
    const first = render(<></>);
    for (const [me, extra] of [
      [KEEPER, {}],
      [CHIEF, { '/api/du-an/p1/tien-do': [row({ trangThai: 'LUU_TRU' })] }],
      [CHIEF, { '/api/cau-hinh-tien-do': { keoTha: { bat: false, buocLyDoKhiDangDung: true } } }],
    ] as const) {
      first.unmount();
      mockServer(routes(me, extra));
      const view = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
      const table = await screen.findByRole('table', { name: 'Cây công việc' });
      await waitFor(() => expect(within(table).getAllByRole('columnheader')).toHaveLength(5));
      expect(document.querySelectorAll('.ui-gantt-keo')).toHaveLength(0);
      expect(document.querySelector('[data-mep]')).toBeNull();
      view.unmount();
    }
  });
});

describe('M12-11: lịch sử chỉnh và sửa ngày bằng form', () => {
  const CHANGES: ScheduleChangeRow[] = [
    {
      id: 'h2', taskKey: 'k2', tenCongViec: 'Bê tông mố M1 (giả lập)', kieu: 'KEO_THA', cu: { batDau: D('2026-11-02'), ketThuc: D('2026-11-14'), thoiLuongNgay: 11 }, moi: { batDau: D('2026-11-09'), ketThuc: D('2026-11-23'), thoiLuongNgay: 13 },
      lyDo: 'Mưa lớn kéo dài (giả lập)', canhBao: [{ loai: 'TRE_MOC', noiDung: 'Có nguy cơ trễ mốc hợp đồng "Xong gối cầu (giả lập)".', doiTuongId: 'm1' }], nguoiChinhId: 'u-cht', nguoiChinh: 'Chỉ huy trưởng giả lập', luc: '2026-11-10T03:00:00.000Z',
    },
    {
      id: 'h1', taskKey: 'k2', tenCongViec: 'Bê tông mố M1 (giả lập)', kieu: 'NHAP_TEP', cu: { batDau: D('2026-11-02'), ketThuc: D('2026-11-12'), thoiLuongNgay: 10 }, moi: { batDau: D('2026-11-02'), ketThuc: D('2026-11-14'), thoiLuongNgay: 11 },
      lyDo: 'Nhập tệp "tien-do.xml"', canhBao: [], nguoiChinhId: 'u-cht', nguoiChinh: 'Chỉ huy trưởng giả lập', luc: '2026-11-05T03:00:00.000Z',
    },
  ];

  it('thẻ Lịch sử chỉnh: ai, lúc nào, cách chỉnh, ngày cũ – mới, lý do, cảnh báo lúc lưu; không có bảng, Gantt', async () => {
    mockServer(routes(KEEPER, { '/api/tien-do/s1/lich-su-chinh': CHANGES }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} boardTab="lich-su-chinh" />);
    const table = await screen.findByRole('table', { name: 'Lịch sử chỉnh ngày kế hoạch' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('10/11/2026Chỉ huy trưởng giả lậpBê tông mố M1 (giả lập)Kéo thả trên Gantt02/11/2026 – 14/11/2026 (11 ngày làm việc)09/11/2026 – 23/11/2026 (13 ngày làm việc)Mưa lớn kéo dài (giả lập)');
    expect(rows[0]).toHaveTextContent('nguy cơ trễ mốc hợp đồng');
    expect(rows[1]).toHaveTextContent('Nhập tệp');
    expect(screen.getByRole('link', { name: 'Lịch sử chỉnh' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Bảng và Gantt' })).toHaveAttribute('href', '#/du-an/p1/tien-do/s1');
    expect(screen.queryByRole('table', { name: 'Cây công việc' })).toBeNull();
    expect(screen.queryByRole('img', { name: /Biểu đồ Gantt/ })).toBeNull();
  });

  it('điện thoại (không có Gantt, không nút Cột): sửa ngày bằng form — đổi ngày thì có ô lý do (bắt buộc ở bản đang dùng), gửi kèm lý do, cảnh báo máy chủ trả được hiện lại trước khi đóng', async () => {
    phone(true);
    const server = mockServer(routes(CHIEF, {
      'PUT /api/cong-viec-tien-do/t2': (init: RequestInit | undefined) =>
        jsonOf(init?.body).lyDo ? { body: { id: 't2', canhBaoDoiNgay: [{ loai: 'PHU_THUOC', noiDung: 'Việc sau "Bê tông trụ T1" sẽ vi phạm phụ thuộc. Phần mềm không tự dời việc sau.', doiTuongId: 't9' }] } } : { status: 400, body: { message: 'Bản tiến độ đang dùng: phải ghi lý do khi đổi ngày kế hoạch.' } },
    }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('list', { name: 'Danh sách công việc' });
    expect(screen.queryByRole('img', { name: /Biểu đồ Gantt/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cột' })).toBeNull();

    const view = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" />);
    fireEvent.click(await within(view.container).findByRole('button', { name: 'Sửa công việc' }));
    const dialog = screen.getByRole('dialog', { name: 'Sửa công việc 1.1' });
    expect(within(dialog).queryByLabelText(/Lý do đổi ngày kế hoạch/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Kết thúc kế hoạch/), { target: { value: '2026-11-18' } });
    const reason = within(dialog).getByLabelText(/Lý do đổi ngày kế hoạch/);
    expect(reason).toBeRequired();
    // Thiếu lý do: máy chủ từ chối, lỗi hiện cạnh nút, hộp thoại vẫn mở.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu công việc' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('phải ghi lý do');
    fireEvent.change(reason, { target: { value: 'Chờ thép về chậm (giả lập)' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu công việc' }));
    const done = await screen.findByRole('dialog', { name: 'Đã lưu công việc' });
    const puts = server.calls.filter((c) => c.method === 'PUT');
    expect(jsonOf(puts.at(-1)!.body)).toMatchObject({ ketThuc: '2026-11-18', lyDo: 'Chờ thép về chậm (giả lập)' });
    expect(within(done).getByRole('list', { name: 'Cảnh báo khi đổi ngày' })).toHaveTextContent('Phần mềm không tự dời việc sau');
    fireEvent.click(within(done).getByRole('button', { name: 'Đã xem' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
