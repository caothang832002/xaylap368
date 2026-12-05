// M12-4 (docs/48 mục 6.1–6.3): màn hình Tiến độ — cây công việc và Gantt SVG, danh sách trên điện thoại (không Gantt), chi tiết
// công việc, các bước nhập tệp, chụp và duyệt baseline. Phần giao diện của các bài bắt buộc mục 7 của docs/48:
// bài 2 (lỗi chặn ở bước xem trước thì không ghi), bài 3 (việc không còn trong tệp mặc định được giữ), bài 5 (% chỉ lấy số máy chủ
// tính từ nhật ký đã xác nhận), bài 6 (màu theo mức chậm máy chủ trả), bài 7 (nguy cơ trễ mốc hợp đồng — PL-27 qua M11),
// bài 8 (người chụp không tự duyệt; so sánh nói rõ baseline), bài 12 (ai xem được dự án thì xem được tiến độ; không có số tiền).
// Giao diện không tự tính % hay ngày; nút chỉ ẩn bớt theo quyền. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { ScheduleImport } from '../../app/web/src/pages/ScheduleImportPage';
import { ScheduleProjectPage } from '../../app/web/src/pages/SchedulePage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import {
  columnName, comparedText, dayNumber, defaultSchedule, delayLabel, delayTone, GANTT_HEAD, GANTT_ROW, ganttBars, ganttRange, ganttWidth, importResultText, minorTicks, modesOf, monthTicks, predecessorText, SCALE_PX,
  toBaselinePayload, toManualPercentPayload, toModePayload, varianceText, visibleTasks,
  type BaselineView, type ImportPreview, type Progress, type ProgressTask, type ScheduleDetail, type ScheduleRow,
} from '../../app/web/src/schedule/model';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('u-cht', 'CHI_HUY_TRUONG', ['TIEN_DO_SUA']);
const DIRECTOR = role('u-gd', 'GIAM_DOC_DU_AN', ['TIEN_DO_SUA', 'TIEN_DO_DUYET']);
const KEEPER = role('u-tk', 'THU_KHO', ['KHO_XEM']);
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;
const sent = (server: ReturnType<typeof mockServer>, method: string) => server.calls.filter((c) => c.method === method);
/** Ô số liệu theo nhãn (nhãn có thể trùng với tiêu đề cột của bảng). */
const kpi = (label: string) => screen.getAllByText(label).find((el) => el.closest('.ui-so-lieu'))!.closest('.ui-so-lieu') as HTMLElement;

const row = (extra: Partial<ScheduleRow> = {}): ScheduleRow => ({
  id: 's1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'DANG_DUNG', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', soCongViec: 4, batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-12-19T00:00:00.000Z',
  soBaseline: 1, baselineDaDuyetMoiNhat: { id: 'b0', so: 0, ten: 'Baseline 0' }, lapLuc: '2026-11-01T02:00:00.000Z', ...extra,
});
const baseline = (extra: Partial<BaselineView> = {}): BaselineView => ({
  id: 'b0', so: 0, ten: 'Baseline 0', ngayChup: '2026-11-01T00:00:00.000Z', nguoiChupId: 'u-cht', nguoiChup: 'Chỉ huy trưởng giả lập', nguoiDuyetId: 'u-gd', nguoiDuyet: 'Giám đốc dự án giả lập', duyetLuc: '2026-11-02T03:00:00.000Z',
  lyDo: null, thayDoiCanCuId: null, trangThai: 'DA_DUYET', ...extra,
});
const task = (extra: Partial<ProgressTask>): ProgressTask => ({
  id: 't', taskKey: 'k', ma: '1', ten: 'Công việc giả lập', chaId: null, cap: 1, loai: 'CONG_VIEC', gang: false, hangMucId: null, batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-11-14T00:00:00.000Z', thoiLuongNgay: 12,
  baselineBatDau: '2026-11-02T00:00:00.000Z', baselineKetThuc: '2026-11-14T00:00:00.000Z', coTrongBaseline: true, lechKetThucNgay: 0, cachTinh: 'THEO_KHOI_LUONG', tyLeThucTePhanVan: 0, tyLeKeHoachPhanVan: 0, chenhLechPhanVan: 0,
  mucCham: null, quaHan: false, duKienKetThuc: null, batDauThucTe: null, ketThucThucTe: null, ngayThucTeTuNhatKy: false, mocHopDong: null, khoiLuong: [], canhBao: [], ...extra,
});
const TASKS: ProgressTask[] = [
  task({ id: 't1', ma: '1', ten: 'Phần cầu (giả lập)', loai: 'TOM_TAT', cachTinh: 'THEO_VIEC_CON', ketThuc: '2026-12-19T00:00:00.000Z', baselineKetThuc: '2026-12-12T00:00:00.000Z', lechKetThucNgay: 7, thoiLuongNgay: 42, tyLeThucTePhanVan: 3125, tyLeKeHoachPhanVan: 5500, chenhLechPhanVan: -2375, mucCham: 'DO' }),
  task({
    id: 't2', ma: '1.1', ten: 'Cọc khoan nhồi trụ T1 (giả lập)', chaId: 't1', cap: 2, gang: true, tyLeThucTePhanVan: 5500, tyLeKeHoachPhanVan: 10_000, chenhLechPhanVan: -4500, mucCham: 'DO', quaHan: true,
    duKienKetThuc: '2026-12-04T00:00:00.000Z', batDauThucTe: '2026-11-03T00:00:00.000Z', ngayThucTeTuNhatKy: true,
    khoiLuong: [{ dongBoqKey: 'k1', maDong: 'BOQ-01', noiDung: 'Bê tông cọc khoan nhồi D1200 (giả lập)', donVi: 'm3', keHoach: '400.0000', daXacNhan: '220.0000', khongPhanDinh: '0.0000', tyLePhanVan: 5500 }],
    canhBao: ['Đã quá ngày kết thúc kế hoạch 14/11/2026 mà mới đạt 55%.'],
  }),
  task({
    id: 't3', ma: '1.2', ten: 'Mố M1 (giả lập)', chaId: 't1', cap: 2, cachTinh: 'NHAP_TAY', batDau: '2026-11-16T00:00:00.000Z', ketThuc: '2026-12-19T00:00:00.000Z', baselineBatDau: '2026-11-16T00:00:00.000Z', baselineKetThuc: '2026-12-12T00:00:00.000Z',
    lechKetThucNgay: 7, thoiLuongNgay: 30, tyLeThucTePhanVan: 2000, tyLeKeHoachPhanVan: 3667, chenhLechPhanVan: -1667, mucCham: 'VANG',
    mocHopDong: { id: 'm1', ma: 'HT', ten: 'Hoàn thành mố trụ (giả lập)', ngayHienHanh: '2026-12-15T00:00:00.000Z', soNgayDaGiaHan: 0, daDat: false, nguyCoTre: true },
    canhBao: ['Có nguy cơ trễ mốc hợp đồng "Hoàn thành mố trụ (giả lập)": kế hoạch kết thúc 19/12/2026, sau ngày hiện hành của mốc 15/12/2026.'],
  }),
  task({ id: 't4', ma: '2', ten: 'Bàn giao mặt bằng đợt 2 (giả lập)', loai: 'MOC', cachTinh: 'NHAP_TAY', batDau: '2026-12-01T00:00:00.000Z', ketThuc: '2026-12-01T00:00:00.000Z', baselineBatDau: null, baselineKetThuc: null, coTrongBaseline: false, lechKetThucNgay: null, thoiLuongNgay: 0 }),
];
const progress = (extra: Partial<Progress> = {}): Progress => ({
  id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'DANG_DUNG', ngay: '2026-11-28T00:00:00.000Z', soVoi: { loai: 'BASELINE', baseline: baseline() }, nguong: { chamVangDiem: 10, chamDoDiem: 20 },
  tongHop: { tyLeThucTePhanVan: 3125, tyLeKeHoachPhanVan: 5500, chenhLechPhanVan: -2375, soViecCham: 2, soViecChamDo: 1, soMocNguyCoTre: 1 },
  congViec: TASKS, phuThuocViPham: [], canhBao: TASKS.flatMap((t) => t.canhBao.map((w) => `${t.ten}: ${w}`)),
  ghiChu: '% kế hoạch tính tuyến tính theo ngày làm việc (số ngày làm việc đã qua ÷ thời lượng). % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận.', ...extra,
});
const detail = (extra: Partial<ScheduleDetail> = {}): ScheduleDetail => ({
  id: 's1', duAnId: 'p1', hopDongId: 'c1', ten: 'Tiến độ thi công cầu giả lập', trangThai: 'DANG_DUNG', lich: { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: [], nguonNgayNghi: 'CHUNG' },
  congViec: TASKS.map((t) => ({
    id: t.id, ma: t.ma, maWbs: null, ten: t.ten, chaId: t.chaId, cap: t.cap, loai: t.loai, cachTinh: t.cachTinh, batDau: t.batDau, ketThuc: t.ketThuc, hangMucId: null, gang: t.gang, mocHopDongId: t.mocHopDong?.id ?? null, batDauThucTe: null, ketThucThucTe: null,
    khoiLuong: t.khoiLuong.map((q) => ({ dongBoqKey: q.dongBoqKey, maDong: q.maDong, noiDung: q.noiDung, donVi: q.donVi, khoiLuong: q.keHoach, conTrongBoq: true })),
  })),
  phuThuoc: [{ id: 'd1', viecTruocId: 't2', viecSauId: 't3', kieu: 'FS', doTre: 2, ngaySomNhat: '2026-11-18T00:00:00.000Z', viPham: true }],
  baseline: [baseline()], canhBao: [], ghiChu: 'Phần mềm không tự dời lịch theo phụ thuộc; phụ thuộc bị vi phạm chỉ được cảnh báo.', ...extra,
});
const routes = (me: unknown, extra: Record<string, unknown> = {}) => ({
  '/api/toi': me, '/api/du-an/p1': { code: 'DA-GL-01', name: 'Cầu giả lập Km12' }, '/api/du-an/p1/tien-do': [row()], '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/tien-do/s1': detail(), '/api/tien-do/s1/tinh-hinh': progress(), '/api/du-an/p1/thay-doi': [], ...extra,
});
const phone = (narrow: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: narrow, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M12-4: hàm thuần, đường dẫn, menu', () => {
  it('đường dẫn tiến độ: dự án, bản tiến độ, công việc, công việc từ dòng nhắc hạn, nhập tệp; mục menu thuộc nhóm thi công', () => {
    expect(parseRoute('#/du-an/p1/tien-do')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: null, taskId: null });
    expect(parseRoute('#/du-an/p1/tien-do/s1')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: null });
    expect(parseRoute('#/du-an/p1/tien-do/s1/viec/t2')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: 's1', taskId: 't2' });
    expect(parseRoute('#/du-an/p1/tien-do/viec/t2')).toEqual({ page: 'tien-do-du-an', id: 'p1', scheduleId: null, taskId: 't2' });
    expect(parseRoute('#/tien-do/s1/nhap-tep')).toEqual({ page: 'nhap-tien-do', id: 's1' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/tien-do/s1'))).toBe('p1');
    // Trung tâm nhắc hạn (loại TIEN_DO, mã là mã công việc) bấm sang đúng công việc.
    expect(sourcePath('TIEN_DO', 't2', 'p1')).toBe('du-an/p1/tien-do/viec/t2');
    expect(sourcePath('TIEN_DO', 't2')).toBeNull();
    const group = MENU.find((g) => g.items.some((i) => i.id === 'tien-do'))!;
    const item = group.items.find((i) => i.id === 'tien-do')!;
    expect(group.title).toBe('Thi công');
    expect(item.path('p1')).toBe('du-an/p1/tien-do');
    expect(item.needsProject).toBe(true);
    // Điện thoại: mở từ nút "Thêm", không chiếm chỗ ở thanh dưới.
    expect(item.mobile).toBeUndefined();
  });

  it('bài 12: ai xem được dự án thì thấy mục Tiến độ (kể cả thủ kho); tài khoản ngoài chưa được mở (M12-12)', () => {
    const ids = (me: Parameters<typeof visibleMenu>[0]) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(KEEPER)).toContain('tien-do');
    expect(ids(CHIEF)).toContain('tien-do');
    expect(ids({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'CHU_DAU_TU', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] })).not.toContain('tien-do');
  });

  it('chữ hiển thị: chênh lệch theo điểm %, mức chậm, câu "đang so với", bản mở sẵn, cách lấy % theo loại việc', () => {
    expect(varianceText(2167)).toBe('+21,67');
    expect(varianceText(-1250)).toBe('−12,5');
    expect(varianceText(-4500)).toBe('−45');
    expect(varianceText(0)).toBe('0');
    expect(delayTone({ mucCham: 'DO' })).toBe('loi');
    expect(delayTone({ mucCham: 'VANG' })).toBe('cho');
    expect(delayTone({ mucCham: null })).toBeUndefined();
    expect(delayLabel({ mucCham: 'DO', quaHan: true })).toBe('Quá ngày');
    expect(delayLabel({ mucCham: 'DO', quaHan: false })).toBe('Chậm nhiều');
    expect(delayLabel({ mucCham: null, quaHan: false })).toBeNull();
    expect(comparedText(progress())).toBe('Đang so với Baseline 0, chụp ngày 01/11/2026.');
    expect(comparedText(progress({ soVoi: { loai: 'BASELINE', baseline: baseline({ ten: 'Baseline 1', trangThai: 'NHAP' }) } }))).toContain('Baseline 1 (nháp, chưa duyệt)');
    expect(comparedText(progress({ soVoi: { loai: 'KE_HOACH_HIEN_TAI', baseline: null } }))).toBe('Đang so với kế hoạch hiện tại (chưa có baseline đã duyệt).');
    expect(defaultSchedule([row({ id: 'a', trangThai: 'LUU_TRU' }), row({ id: 'b', trangThai: 'DANG_DUNG' }), row({ id: 'c', trangThai: 'NHAP' })])?.id).toBe('b');
    expect(defaultSchedule([row({ id: 'a', trangThai: 'LUU_TRU' }), row({ id: 'c', trangThai: 'NHAP' })])?.id).toBe('c');
    expect(defaultSchedule([])).toBeNull();
    expect(modesOf('MOC')).toEqual(['NHAP_TAY']);
    expect(modesOf('TOM_TAT')).toEqual(['THEO_VIEC_CON', 'NHAP_TAY']);
    expect(modesOf('CONG_VIEC')).toEqual(['THEO_KHOI_LUONG', 'NHAP_TAY']);
  });

  it('thu gọn việc tóm tắt thì ẩn mọi việc bên dưới (cả cháu)', () => {
    const tree = [{ id: 'a', chaId: null }, { id: 'b', chaId: 'a' }, { id: 'c', chaId: 'b' }, { id: 'd', chaId: null }];
    expect(visibleTasks(tree, new Set()).map((t) => t.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(visibleTasks(tree, new Set(['a'])).map((t) => t.id)).toEqual(['a', 'd']);
    expect(visibleTasks(tree, new Set(['b'])).map((t) => t.id)).toEqual(['a', 'b', 'd']);
  });

  it('Gantt chỉ đổi ngày ra tọa độ: trục phủ kế hoạch, baseline, dự kiến, ngày xem; phần đã làm theo % máy chủ trả; mốc không có bề rộng', () => {
    expect(dayNumber('2026-11-03T00:00:00.000Z') - dayNumber('2026-11-02')).toBe(1);
    const range = ganttRange(TASKS, '2026-11-28T00:00:00.000Z');
    expect(range.start).toBe(dayNumber('2026-11-02') - 3);
    expect(range.end).toBe(dayNumber('2026-12-19') + 4);
    const px = SCALE_PX.tuan;
    const bars = ganttBars(TASKS, range, 'tuan');
    // Cọc khoan nhồi: 02/11 – 14/11 là 13 ngày tính trọn; đã làm 55% bề rộng thanh.
    expect(bars[1]).toMatchObject({ id: 't2', row: 1, x: 3 * px, width: 13 * px, tone: 'loi', critical: true });
    expect(bars[1].doneWidth).toBeCloseTo(13 * px * 0.55, 2);
    expect(bars[1].title).toContain('thực tế 55%, kế hoạch 100%, quá ngày');
    expect(bars[2].baseline).toEqual({ x: 17 * px, width: 27 * px });
    expect(bars[3]).toMatchObject({ kind: 'MOC', width: 0, doneWidth: 0, baseline: null, tone: undefined });
    expect(ganttWidth(range, 'tuan')).toBe(Math.ceil((range.end - range.start + 1) * px));
    expect(monthTicks(range, 'thang').map((t) => t.label)).toEqual(['10/2026', '11/2026', '12/2026']);
    expect(monthTicks(range, 'thang')[1].x).toBe(2 * SCALE_PX.thang);
    // Tỷ lệ Tuần: vạch nhỏ ở mỗi thứ Hai (02/11/2026 là thứ Hai); tỷ lệ Tháng không có vạch nhỏ; tỷ lệ Ngày mỗi ngày một vạch.
    expect(minorTicks(range, 'tuan').slice(0, 2).map((t) => t.label)).toEqual(['02', '09']);
    expect(minorTicks(range, 'thang')).toEqual([]);
    expect(minorTicks(range, 'ngay')).toHaveLength(range.end - range.start + 1);
    expect(GANTT_ROW).toBe(40);
    expect(GANTT_HEAD).toBe(44);
  });

  it('nội dung gửi: ghi % tay, chụp baseline (từ baseline thứ hai phải có lý do), đổi cách lấy %; chữ ở bước nhập tệp', () => {
    expect(toManualPercentPayload({ tyLe: '62,5', ngay: '', ghiChu: ' ' })).toEqual({ tyLePhanVan: 6250 });
    expect(toManualPercentPayload({ tyLe: '45', ngay: '2026-11-27', ghiChu: 'theo biên bản hiện trường' })).toEqual({ tyLePhanVan: 4500, ngay: '2026-11-27', ghiChu: 'theo biên bản hiện trường' });
    expect(() => toManualPercentPayload({ tyLe: '', ngay: '', ghiChu: '' })).toThrow(/Phải ghi % thực tế/);
    expect(() => toManualPercentPayload({ tyLe: '120', ngay: '', ghiChu: '' })).toThrow(/từ 0 đến 100/);
    expect(toBaselinePayload({ ten: '', lyDo: '' }, 0)).toEqual({});
    expect(() => toBaselinePayload({ ten: '', lyDo: ' ' }, 1)).toThrow(/phải ghi lý do/);
    expect(toBaselinePayload({ ten: ' Baseline sau gia hạn ', lyDo: 'gia hạn GH-002 đã chấp thuận' }, 1)).toEqual({ ten: 'Baseline sau gia hạn', lyDo: 'gia hạn GH-002 đã chấp thuận' });
    expect(toModePayload(TASKS[1], 'NHAP_TAY')).toEqual({ ten: 'Cọc khoan nhồi trụ T1 (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-14', cachTinh: 'NHAP_TAY' });
    expect(toModePayload(TASKS[3], 'NHAP_TAY')).toEqual({ ten: 'Bàn giao mặt bằng đợt 2 (giả lập)', batDau: '2026-12-01', cachTinh: 'NHAP_TAY' });
    expect(predecessorText([{ dong: 3, ten: 'x', kieu: 'FS', doTre: 2 }, { dong: 5, ten: 'y', kieu: 'SS', doTre: 0 }, { dong: 6, ten: 'z', kieu: 'FF', doTre: -1 }])).toBe('3FS+2; 5SS; 6FF-1');
    expect(columnName(0)).toBe('A');
    expect(columnName(27)).toBe('AB');
    expect(importResultText({ lanNhapId: 'i1', daThem: 3, daSua: 2, khongDoi: 5, daXoa: 0, giuVaDanhDau: 1, daGhiBaseline0: true, canhBao: [], boQua: [] })).toBe(
      'Đã ghi tệp vào bản tiến độ: thêm 3, sửa 2, không đổi 5, giữ và đánh dấu 1 công việc không còn trong tệp. Baseline trong tệp đã ghi thành baseline nháp, cần người có quyền duyệt.',
    );
  });

  it('các màn hình tiến độ chỉ dùng bộ thành phần chung và biến thiết kế: không màu, cỡ chữ viết thẳng trong mã màn hình', () => {
    for (const file of ['SchedulePage.tsx', 'ScheduleGantt.tsx', 'ScheduleTask.tsx', 'ScheduleImportPage.tsx']) {
      const source = readFileSync(join(__dirname, '../../app/web/src/pages', file), 'utf8');
      expect(source, file).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
      expect(source, file).not.toMatch(/fontSize|color:|fill=|stroke=/);
    }
  });
});

describe('M12-4: màn hình Tiến độ trên máy tính', () => {
  it('bài 5, 6, 7: ô số liệu, cột % và màu dòng lấy đúng số máy chủ trả; nói rõ đang so với baseline nào; Gantt có thanh, mốc, đường ngày xem', async () => {
    mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Cây công việc' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tiến độ thi công cầu giả lập Đang dùng');
    for (const [label, value] of [['% thực tế toàn bản', '31,25%'], ['% kế hoạch', '55%'], ['Số việc chậm', '2'], ['Mốc hợp đồng nguy cơ trễ', '1']]) {
      expect(kpi(label)).toHaveTextContent(value);
    }
    expect(kpi('Số việc chậm')).toHaveClass('ui-so-lieu-loi');
    expect(screen.getByRole('note')).toHaveTextContent('Đang so với Baseline 0, chụp ngày 01/11/2026. % kế hoạch tính tuyến tính theo ngày làm việc');
    expect(screen.getByRole('note')).toHaveTextContent('chỉ tính nhật ký đã xác nhận');
    expect(screen.getByRole('note')).toHaveTextContent('vàng từ 10 điểm %, đỏ từ 20 điểm %');

    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);
    // M12-11: cột theo tùy chỉnh của người dùng; chưa đọc được tùy chỉnh thì dùng cột mặc định (Mã, Công việc, Bắt đầu, Kết thúc, Thời lượng, %, chênh…).
    expect(rows[1]).toHaveTextContent('1.1Cọc khoan nhồi trụ T1 (giả lập)02/11/202614/11/202612100%55%−45 Quá ngày');
    expect(rows[1]).toHaveClass('ui-dong-loi');
    expect(rows[2]).toHaveClass('ui-dong-cho');
    expect(rows[2]).toHaveTextContent('36,67%20%−16,67 Chậm');
    // Mốc: một ngày (không có ngày kết thúc, thời lượng).
    expect(rows[3]).toHaveTextContent('2Bàn giao mặt bằng đợt 2 (giả lập)01/12/2026——0%0%0');
    expect(rows[3].className).toBe('');
    expect(within(rows[1]).getByRole('link', { name: 'Cọc khoan nhồi trụ T1 (giả lập)' })).toHaveAttribute('href', '#/du-an/p1/tien-do/s1/viec/t2');

    const gantt = screen.getByRole('img', { name: 'Biểu đồ Gantt: 4 công việc, ngày đang xem 28/11/2026' });
    expect(gantt.getAttribute('height')).toBe(String(GANTT_HEAD + 4 * GANTT_ROW));
    const bars = gantt.querySelectorAll('a.ui-gantt-viec');
    expect(bars).toHaveLength(4);
    expect(bars[1]).toHaveClass('ui-gantt-loi', 'ui-gantt-gang');
    expect(bars[1].getAttribute('href')).toBe('#/du-an/p1/tien-do/s1/viec/t2');
    expect(bars[1].querySelector('.ui-gantt-ke-hoach')?.getAttribute('width')).toBe(String(13 * SCALE_PX.tuan));
    expect(Number(bars[1].querySelector('.ui-gantt-da-lam')?.getAttribute('width'))).toBeCloseTo(13 * SCALE_PX.tuan * 0.55, 2);
    expect(bars[2].querySelector('.ui-gantt-baseline')).not.toBeNull();
    // Việc tóm tắt không vẽ thanh baseline riêng.
    expect(bars[0].querySelector('.ui-gantt-baseline')).toBeNull();
    expect(bars[3].querySelector('polygon.ui-gantt-moc')).not.toBeNull();
    expect(bars[3].querySelector('rect')).toBeNull();
    expect(gantt.querySelector('.ui-gantt-hom-nay title')?.textContent).toBe('Ngày đang xem: 28/11/2026');
    // Cảnh báo của máy chủ (việc quá ngày, nguy cơ trễ mốc hợp đồng) hiện nguyên văn.
    expect(within(screen.getByRole('list', { name: 'Cảnh báo tiến độ' })).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('list', { name: 'Cảnh báo tiến độ' })).toHaveTextContent('Có nguy cơ trễ mốc hợp đồng "Hoàn thành mố trụ (giả lập)"');
    // Tiến độ không có số tiền.
    expect(document.body.textContent).not.toMatch(/\d\.\d{3}|\d đ(?![a-zà-ỹ])|\(đồng\)/);
  });

  it('thu gọn việc tóm tắt thì bảng và Gantt cùng bớt dòng; đổi tỷ lệ thì Gantt rộng ra; đổi baseline, ngày xem thì hỏi lại máy chủ', async () => {
    const server = mockServer(routes(KEEPER, { '/api/tien-do/s1': detail({ baseline: [baseline(), baseline({ id: 'b1', so: 1, ten: 'Baseline 1', trangThai: 'NHAP', nguoiDuyetId: null, nguoiDuyet: null, duyetLuc: null, lyDo: 'gia hạn giả lập' })] }) }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Cây công việc' });
    const widthBefore = Number(screen.getByRole('img', { name: /Biểu đồ Gantt/ }).getAttribute('width'));
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn Phần cầu (giả lập)' }));
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(screen.getByRole('img', { name: /Biểu đồ Gantt: 2 công việc/ }).querySelectorAll('a.ui-gantt-viec')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Mở Phần cầu (giả lập)' }));
    expect(within(table).getAllByRole('row')).toHaveLength(5);

    fireEvent.change(screen.getByLabelText('Tỷ lệ Gantt'), { target: { value: 'ngay' } });
    expect(Number(screen.getByRole('img', { name: /Biểu đồ Gantt/ }).getAttribute('width'))).toBeGreaterThan(widthBefore * 3);

    await waitFor(() => expect(screen.getByRole('option', { name: /Baseline 1 \(nháp, chưa duyệt\)/ })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('So với baseline'), { target: { value: 'b1' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/tien-do/s1/tinh-hinh?baselineId=b1')).toBe(true));
    fireEvent.change(screen.getByLabelText('Xem tại ngày (trống là hôm nay)'), { target: { value: '2026-11-20' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/tien-do/s1/tinh-hinh?baselineId=b1&ngay=2026-11-20')).toBe(true));
  });

  it('bài 12: người chỉ xem dự án không có nút nhập tệp, chụp baseline, đặt bản đang dùng; chỉ huy trưởng nhập và chụp được nhưng không đặt bản đang dùng', async () => {
    mockServer(routes(KEEPER, { '/api/du-an/p1/tien-do': [row({ trangThai: 'NHAP' })] }));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Nhập tệp' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Chụp baseline' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đặt làm bản đang dùng' })).toBeNull();
    expect(screen.queryByText('Lập bản tiến độ mới')).toBeNull();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeInTheDocument();
    first.unmount();

    mockServer(routes(CHIEF, { '/api/du-an/p1/tien-do': [row({ trangThai: 'NHAP' })] }));
    const second = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    expect(await screen.findByRole('link', { name: 'Nhập tệp' })).toHaveAttribute('href', '#/tien-do/s1/nhap-tep');
    expect(screen.getByRole('button', { name: 'Chụp baseline' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Đặt làm bản đang dùng' })).toBeNull());
    second.unmount();

    const server = mockServer(routes(DIRECTOR, { '/api/du-an/p1/tien-do': [row({ trangThai: 'NHAP' })], 'POST /api/tien-do/s1/dat-dang-dung': detail() }));
    vi.stubGlobal('confirm', () => true);
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Đặt làm bản đang dùng' }));
    await waitFor(() => expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/tien-do/s1/dat-dang-dung']));
  });

  it('bản tiến độ đã lưu trữ chỉ để xem: không nhập tệp, không chụp baseline', async () => {
    mockServer(routes(DIRECTOR, { '/api/du-an/p1/tien-do': [row({ trangThai: 'LUU_TRU' })] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    await screen.findByRole('table', { name: 'Cây công việc' });
    await screen.findByText('Lập bản tiến độ mới');
    expect(screen.queryByRole('link', { name: 'Nhập tệp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chụp baseline' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Đặt làm bản đang dùng' })).toBeInTheDocument();
  });

  it('dự án chưa có bản tiến độ: ô trống có hướng dẫn; người được sửa lập bản mới rồi sang bước nhập tệp; người chỉ xem không có form', async () => {
    const server = mockServer(routes(CHIEF, { '/api/du-an/p1/tien-do': [], 'POST /api/du-an/p1/tien-do': { id: 's9' } }));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} />);
    expect(await screen.findByText('Dự án chưa có bản tiến độ')).toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Tên bản tiến độ'), { target: { value: 'Tiến độ gói XL-02' } });
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.change(screen.getByLabelText('Hợp đồng'), { target: { value: 'c1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập bản tiến độ' }));
    await waitFor(() => expect(window.location.hash).toBe('#/tien-do/s9/nhap-tep'));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ ten: 'Tiến độ gói XL-02', hopDongId: 'c1' });
    first.unmount();

    mockServer(routes(KEEPER, { '/api/du-an/p1/tien-do': [] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId={null} />);
    expect(await screen.findByText(/Chỉ huy trưởng hoặc giám đốc dự án lập bản tiến độ/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Tên bản tiến độ')).toBeNull();
  });
});

describe('M12-4: baseline', () => {
  const draft = baseline({ id: 'b1', so: 1, ten: 'Baseline 1', trangThai: 'NHAP', nguoiChupId: 'u-gd', nguoiChup: 'Giám đốc dự án giả lập', nguoiDuyetId: null, nguoiDuyet: null, duyetLuc: null, lyDo: 'gia hạn GH-002 đã chấp thuận (giả lập)' });

  it('bài 8: người chụp không có nút duyệt baseline của chính mình; người khác có quyền thì duyệt được; người không có quyền không thấy nút', async () => {
    const withDraft = { '/api/tien-do/s1': detail({ baseline: [baseline(), draft, baseline({ id: 'b2', so: 2, ten: 'Baseline 2', trangThai: 'NHAP', nguoiChupId: 'u-cht', nguoiDuyetId: null, nguoiDuyet: null, duyetLuc: null, lyDo: 'đổi biện pháp (giả lập)' })] }) };
    const server = mockServer(routes(DIRECTOR, { ...withDraft, 'POST /api/baseline-tien-do/b2/duyet': {} }));
    vi.stubGlobal('confirm', () => true);
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const table = await screen.findByRole('table', { name: 'Baseline của bản tiến độ' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Baseline 0Đã duyệt01/11/2026 — Chỉ huy trưởng giả lập02/11/2026 — Giám đốc dự án giả lập');
    expect(within(rows[0]).queryByRole('button')).toBeNull();
    await waitFor(() => expect(rows[1]).toHaveTextContent('Bạn là người chụp nên không tự duyệt'));
    expect(within(rows[1]).queryByRole('button', { name: 'Duyệt' })).toBeNull();
    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/baseline-tien-do/b2/duyet']));
    first.unmount();

    mockServer(routes(CHIEF, withDraft));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const second = await screen.findByRole('table', { name: 'Baseline của bản tiến độ' });
    await screen.findByRole('link', { name: 'Nhập tệp' });
    await waitFor(() => expect(within(second).queryByRole('button', { name: 'Duyệt' })).toBeNull());
  });

  it('chụp baseline: từ baseline thứ hai thiếu lý do thì báo ngay, không gửi; đủ lý do và căn cứ gia hạn đã chấp thuận thì gửi', async () => {
    const changes = [
      { id: 'gh1', so: 'GH-001', tieuDe: 'Gia hạn do bàn giao mặt bằng chậm (giả lập)', trangThai: 'CHAP_THUAN' },
      { id: 'gh2', so: 'GH-002', tieuDe: 'Gia hạn đang chờ (giả lập)', trangThai: 'DA_GUI' },
    ];
    const server = mockServer(routes(CHIEF, { '/api/du-an/p1/thay-doi': changes, 'POST /api/tien-do/s1/baseline': { id: 'b1' } }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chụp baseline' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chụp baseline' });
    expect(dialog).toHaveTextContent('Bản tiến độ đã có baseline: phải ghi lý do chụp lại.');
    // Chỉ thay đổi gia hạn ĐÃ được chấp thuận mới chọn làm căn cứ được.
    await within(dialog).findByRole('option', { name: 'GH-001 — Gia hạn do bàn giao mặt bằng chậm (giả lập)' });
    expect(within(dialog).queryByRole('option', { name: /GH-002/ })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chụp baseline' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Từ baseline thứ hai trở đi phải ghi lý do chụp lại.');
    expect(sent(server, 'POST')).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Lý do'), { target: { value: 'gia hạn GH-001 đã chấp thuận' } });
    fireEvent.change(within(dialog).getByLabelText('Căn cứ: thay đổi gia hạn đã được chấp thuận'), { target: { value: 'gh1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chụp baseline' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ lyDo: 'gia hạn GH-001 đã chấp thuận', thayDoiCanCuId: 'gh1' });
  });
});

describe('M12-4: điện thoại (dưới 900px)', () => {
  it('chỉ hiện danh sách cây có thanh % gọn: không có Gantt, không có bảng cây rộng, không có ô chọn tỷ lệ Gantt', async () => {
    phone(true);
    mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId={null} />);
    const list = await screen.findByRole('list', { name: 'Danh sách công việc' });
    expect(screen.queryByRole('img', { name: /Biểu đồ Gantt/ })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Cây công việc' })).toBeNull();
    expect(screen.queryByLabelText('Tỷ lệ Gantt')).toBeNull();
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[1]).toHaveClass('ui-tien-do-loi');
    expect(items[1]).toHaveTextContent('1.1 Cọc khoan nhồi trụ T1 (giả lập)02/11/2026 – 14/11/2026 Quá ngàyThực tế 55% · kế hoạch 100% · chênh −45');
    expect(within(items[1]).getByRole('img', { name: 'Thực tế 55%, kế hoạch 100%' }).firstElementChild?.getAttribute('style')).toContain('--ty-le: 55%');
    expect(items[1].getAttribute('style')).toContain('--cap: 1');
    expect(items[3]).toHaveTextContent('Mốc 01/12/2026');
    expect(within(items[2]).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/tien-do/s1/viec/t3');
    // Ô số liệu và câu "đang so với" vẫn có trên điện thoại.
    expect(kpi('% thực tế toàn bản')).toHaveTextContent('31,25%');
    expect(screen.getByRole('note')).toHaveTextContent('Đang so với Baseline 0');
  });

  it('kiểu dáng của danh sách điện thoại và Gantt nằm trong ui.css, dùng biến thiết kế; lề theo cấp và bề rộng thanh % đi qua biến CSS', () => {
    const css = readFileSync(join(__dirname, '../../app/web/src/components/ui/ui.css'), 'utf8');
    const block = css.slice(css.indexOf('Tiến độ (M12-4'), css.indexOf('Bản in: phần chỉ hiện khi in'));
    expect(block).toContain('.ui-tien-do-ds > li');
    expect(block).toContain('overflow-wrap: anywhere');
    expect(block).toContain('width: var(--ty-le, 0%)');
    expect(block).toContain('var(--cap, 0)');
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});

describe('M12-4: chi tiết công việc', () => {
  it('việc theo khối lượng: thông tin, cảnh báo, phụ thuộc, dòng khối lượng với % máy chủ trả, liên kết sang nhật ký; không có ô ghi % tay', async () => {
    mockServer(routes(CHIEF));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('1.1 Cọc khoan nhồi trụ T1 (giả lập) Quá ngày');
    for (const [label, value] of [['% thực tế', '55%'], ['% kế hoạch', '100%'], ['Chênh lệch', '−45 điểm %'], ['Dự kiến kết thúc', '04/12/2026']]) {
      expect(kpi(label)).toHaveTextContent(value);
    }
    expect(screen.getByRole('list', { name: 'Cảnh báo của công việc' })).toHaveTextContent('Đã quá ngày kết thúc kế hoạch 14/11/2026 mà mới đạt 55%.');
    expect(screen.getByText('Kế hoạch').nextElementSibling).toHaveTextContent('02/11/2026 – 14/11/2026 (12 ngày làm việc)');
    expect(screen.getByText('Thực tế').nextElementSibling).toHaveTextContent('Bắt đầu 03/11/2026 (tự lấy theo nhật ký đã xác nhận)');
    expect(screen.getByText('Mốc hợp đồng').nextElementSibling).toHaveTextContent('Không gắn');
    const after = screen.getByRole('list', { name: 'Việc sau' });
    expect(after).toHaveTextContent('1.2 Mố M1 (giả lập) — FS (xong rồi mới bắt đầu, trễ 2 ngày làm việc) Bị vi phạm theo kế hoạch');
    expect(within(after).getByRole('link')).toHaveAttribute('href', '#/du-an/p1/tien-do/s1/viec/t3');
    expect(screen.queryByRole('list', { name: 'Việc trước' })).toBeNull();
    expect(screen.queryByText('% thực tế nhập tay')).toBeNull();
    expect(screen.getByRole('link', { name: 'Tiến độ' })).toHaveAttribute('href', '#/du-an/p1/tien-do/s1');
    first.unmount();
    // M12-9: dòng khối lượng nằm ở thẻ Khối lượng.
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" taskTab="khoi-luong" />);
    const table = await screen.findByRole('table', { name: 'Dòng khối lượng gắn với công việc' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('BOQ-01Bê tông cọc khoan nhồi D1200 (giả lập)m340022055%—');
    expect(screen.getByText(/Chỉ nhật ký đã xác nhận được tính/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở nhật ký thi công của dự án' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky');
    expect(screen.queryByText('% thực tế nhập tay')).toBeNull();
    expect(screen.getByRole('link', { name: 'Tiến độ' })).toHaveAttribute('href', '#/du-an/p1/tien-do/s1');
  });

  it('đổi cách lấy % thực tế: gửi lại tên và ngày kế hoạch đang có kèm cách mới', async () => {
    const server = mockServer(routes(CHIEF, { 'PUT /api/cong-viec-tien-do/t2': {} }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t2" />);
    const select = await screen.findByLabelText('Đổi cách lấy % thực tế');
    expect(screen.queryByRole('button', { name: 'Lưu cách lấy %' })).toBeNull();
    fireEvent.change(select, { target: { value: 'NHAP_TAY' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cách lấy %' }));
    await waitFor(() => expect(sent(server, 'PUT')).toHaveLength(1));
    expect(jsonOf(sent(server, 'PUT')[0].body)).toEqual({ ten: 'Cọc khoan nhồi trụ T1 (giả lập)', batDau: '2026-11-02', ketThuc: '2026-11-14', cachTinh: 'NHAP_TAY' });
  });

  it('bài 7: việc gắn mốc hợp đồng hiện ngày hiện hành của mốc và nhãn nguy cơ trễ; việc nhập tay có lịch sử và ô ghi %, sai dạng thì báo ngay', async () => {
    const history = [{ id: 'h1', tyLePhanVan: 2000, ngay: '2026-11-25T00:00:00.000Z', ghiChu: 'xong bệ mố (giả lập)', nguoiGhiId: 'u-cht', ghiLuc: '2026-11-25T09:00:00.000Z' }];
    const server = mockServer(routes(CHIEF, { '/api/cong-viec-tien-do/t3/phan-tram-tay': history, 'POST /api/cong-viec-tien-do/t3/phan-tram-tay': {} }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t3" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('1.2 Mố M1 (giả lập) Chậm');
    const milestone = screen.getByText('Mốc hợp đồng').nextElementSibling as HTMLElement;
    expect(milestone).toHaveTextContent('HT — Hoàn thành mố trụ (giả lập), ngày hiện hành 15/12/2026 Nguy cơ trễ mốc');
    expect(within(milestone).getByRole('link')).toHaveAttribute('href', '#/moc/m1');
    expect(screen.getByText('Baseline đang so').nextElementSibling).toHaveTextContent('16/11/2026 – 12/12/2026 (kết thúc muộn hơn baseline 7 ngày)');
    expect(screen.getByRole('list', { name: 'Việc trước' })).toHaveTextContent('1.1 Cọc khoan nhồi trụ T1 (giả lập) — FS (xong rồi mới bắt đầu, trễ 2 ngày làm việc), sớm nhất 18/11/2026');
    // Việc nhập tay: không có bảng dòng khối lượng bắt buộc phải có số; có lịch sử % tay.
    const table = await screen.findByRole('table', { name: 'Lịch sử % nhập tay' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('25/11/202620%xong bệ mố (giả lập)');
    fireEvent.change(screen.getByLabelText('% thực tế'), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi % thực tế' }));
    expect(await screen.findByText(/phải là số phần trăm từ 0 đến 100/)).toBeInTheDocument();
    expect(sent(server, 'POST')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('% thực tế'), { target: { value: '35,5' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: 'đổ xong thân mố' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ghi % thực tế' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(1));
    expect(jsonOf(sent(server, 'POST')[0].body)).toEqual({ tyLePhanVan: 3550, ghiChu: 'đổ xong thân mố' });
  });

  it('người chỉ xem: xem được chi tiết và lịch sử % tay nhưng không có ô ghi %, không có ô đổi cách lấy %', async () => {
    mockServer(routes(KEEPER, { '/api/cong-viec-tien-do/t3/phan-tram-tay': [] }));
    render(<ScheduleProjectPage projectId="p1" scheduleId="s1" taskId="t3" />);
    expect(await screen.findByText('Chưa ghi % lần nào')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Ghi % thực tế' })).toBeNull());
    expect(screen.queryByLabelText('Đổi cách lấy % thực tế')).toBeNull();
  });

  it('từ dòng nhắc hạn (chỉ có mã công việc): dò trong bản đang dùng trước rồi mở đúng công việc; mã lạ thì báo và cho về bản đang dùng', async () => {
    const other = detail({ id: 's0', congViec: [] });
    const server = mockServer(routes(KEEPER, { '/api/du-an/p1/tien-do': [row({ id: 's0', ten: 'Bản cũ (giả lập)', trangThai: 'LUU_TRU' }), row()], '/api/tien-do/s0': other }));
    const first = render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId="t3" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('1.2 Mố M1 (giả lập)');
    expect(server.calls.some((c) => c.url === '/api/tien-do/s0')).toBe(false);
    first.unmount();

    mockServer(routes(KEEPER));
    render(<ScheduleProjectPage projectId="p1" scheduleId={null} taskId="khong-co" />);
    expect(await screen.findByText(/Không tìm thấy bản tiến độ hoặc công việc này trong dự án/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở bản tiến độ đang dùng' })).toHaveAttribute('href', '#/du-an/p1/tien-do');
  });
});

describe('M12-4: nhập tiến độ từ tệp', () => {
  const previewTask = (extra: Partial<ImportPreview['congViec'][number]>): ImportPreview['congViec'][number] => ({
    dong: 1, maNgoai: '1', ma: '1', ten: 'Phần cầu (giả lập)', cap: 1, loai: 'TOM_TAT', batDau: '2026-11-02T00:00:00.000Z', ketThuc: '2026-12-19T00:00:00.000Z', gang: false, hanhDong: 'GIU_NGUYEN', congViecId: 't1', baseline: null, viecTruoc: [],
    goiY: { hangMuc: null, dongBoq: null }, ...extra,
  });
  const preview = (extra: Partial<ImportPreview> = {}): ImportPreview => ({
    tep: 'tien-do-mau-msp.xml', loai: 'MSP_XML', soViecTrongTep: 3, soThem: 1, soSua: 1, soKhongDoi: 1, viecVang: [{ id: 't4', ma: '2', ten: 'Bàn giao mặt bằng đợt 2 (giả lập)' }], xoaViecVang: false, loi: [],
    canhBao: ['2 công việc chưa gắn hạng mục của dự án.'], boQua: ['Lịch làm việc trong tệp: bỏ qua, phần mềm dùng lịch làm việc cấu hình.', 'Nguồn lực và chi phí trong tệp: bỏ qua.'],
    baseline0: { coTrongTep: true, seGhi: false, soDong: 3 },
    congViec: [
      previewTask({}),
      previewTask({ dong: 2, maNgoai: '2', ma: '1.1', ten: 'Cọc khoan nhồi trụ T1 (giả lập)', cap: 2, loai: 'CONG_VIEC', ketThuc: '2026-11-16T00:00:00.000Z', hanhDong: 'SUA', congViecId: 't2' }),
      previewTask({ dong: 3, maNgoai: '9', ma: '1.3', ten: 'Trụ T2 (giả lập)', cap: 2, loai: 'CONG_VIEC', batDau: '2026-11-18T00:00:00.000Z', hanhDong: 'THEM', congViecId: null, viecTruoc: [{ dong: 2, ten: 'Cọc khoan nhồi trụ T1 (giả lập)', kieu: 'FS', doTre: 2 }], goiY: { hangMuc: { id: 'w2', ma: 'T2', ten: 'Trụ T2' }, dongBoq: null } }),
    ],
    ...extra,
  });
  const pick = (name: string) => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(['<Project/>'], name)] } });
  const formOf = (body: unknown) => body as FormData;

  it('bài 3: xem trước rồi mới ghi; việc không còn trong tệp mặc định được giữ; phần bị bỏ qua và baseline trong tệp được nói rõ', async () => {
    const result = { lanNhapId: 'i1', daThem: 1, daSua: 1, khongDoi: 1, daXoa: 0, giuVaDanhDau: 1, daGhiBaseline0: false, canhBao: ['2 công việc chưa gắn hạng mục của dự án.'], boQua: [] };
    const server = mockServer({ '/api/tien-do/s1/lan-nhap': [], 'POST /api/tien-do/s1/nhap-tep/doc-thu': preview(), 'POST /api/tien-do/s1/nhap-tep/ghi': result });
    render(<ScheduleImport schedule={detail()} />);
    expect(screen.getByRole('button', { name: 'Đọc thử' })).toBeDisabled();
    expect(await screen.findByText('Chưa nhập tệp lần nào')).toBeInTheDocument();
    pick('tien-do-mau-msp.xml');
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    const table = await screen.findByRole('table', { name: 'Công việc trong tệp' });
    expect(sent(server, 'POST')).toHaveLength(1);
    for (const [label, value] of [['Công việc trong tệp', '3'], ['Thêm mới', '1'], ['Sửa', '1'], ['Không còn trong tệp', '1']]) {
      expect(kpi(label)).toHaveTextContent(value);
    }
    expect(kpi('Không còn trong tệp')).toHaveTextContent('sẽ giữ và đánh dấu');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[1]).toHaveTextContent('21.1Cọc khoan nhồi trụ T1 (giả lập)Công việc02/11/202616/11/2026Sửa');
    expect(rows[2]).toHaveTextContent('31.3Trụ T2 (giả lập)Công việc18/11/202619/12/20262FS+2Thêm mớiHạng mục T2 — Trụ T2');
    expect(screen.getByRole('list', { name: 'Phần bị bỏ qua' })).toHaveTextContent('Lịch làm việc trong tệp: bỏ qua');
    expect(screen.getByRole('list', { name: 'Cảnh báo' })).toHaveTextContent('2 công việc chưa gắn hạng mục của dự án.');
    expect(screen.getByRole('note')).toHaveTextContent('Bản tiến độ đã có baseline nên baseline trong tệp bị bỏ qua, không ghi đè.');
    expect(screen.getByRole('list', { name: 'Công việc không còn trong tệp' })).toHaveTextContent('2 Bàn giao mặt bằng đợt 2 (giả lập)');
    // Tệp XML không có bước ghép cột.
    expect(screen.queryByText(/Ghép cột/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Đã ghi tệp vào bản tiến độ: thêm 1, sửa 1, không đổi 1, giữ và đánh dấu 1 công việc không còn trong tệp.');
    const commit = sent(server, 'POST')[1];
    expect(commit.url).toBe('/api/tien-do/s1/nhap-tep/ghi');
    expect(formOf(commit.body).get('xoaViecVang')).toBe('false');
    expect((formOf(commit.body).get('tep') as File).name).toBe('tien-do-mau-msp.xml');
    expect(screen.getByRole('link', { name: 'Mở bản tiến độ' })).toHaveAttribute('href', '#/du-an/p1/tien-do/s1');
    expect(screen.queryByRole('table', { name: 'Công việc trong tệp' })).toBeNull();
  });

  it('chủ động đánh dấu thì mới xóa việc không còn trong tệp', async () => {
    const server = mockServer({ '/api/tien-do/s1/lan-nhap': [], 'POST /api/tien-do/s1/nhap-tep/doc-thu': preview({ baseline0: { coTrongTep: true, seGhi: true, soDong: 3 } }), 'POST /api/tien-do/s1/nhap-tep/ghi': { lanNhapId: 'i1', daThem: 1, daSua: 1, khongDoi: 1, daXoa: 1, giuVaDanhDau: 0, daGhiBaseline0: true, canhBao: [], boQua: [] } });
    render(<ScheduleImport schedule={detail({ baseline: [] })} />);
    pick('tien-do-mau-msp.xml');
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    await screen.findByRole('table', { name: 'Công việc trong tệp' });
    expect(screen.getByRole('note')).toHaveTextContent('baseline này được lưu thành baseline NHÁP — vẫn phải có người có quyền (không phải người nhập) duyệt');
    fireEvent.click(screen.getByRole('checkbox', { name: /Xóa các công việc này khi ghi/ }));
    expect(kpi('Không còn trong tệp')).toHaveTextContent('sẽ xóa');
    fireEvent.click(screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' }));
    expect(await screen.findByRole('status')).toHaveTextContent('xóa 1 công việc không còn trong tệp. Baseline trong tệp đã ghi thành baseline nháp');
    expect(formOf(sent(server, 'POST')[1].body).get('xoaViecVang')).toBe('true');
  });

  it('bài 2: còn lỗi chặn (vòng lặp phụ thuộc, kết thúc trước bắt đầu) thì nút ghi bị khóa, không gửi lệnh ghi; tệp bị từ chối thì báo lỗi của máy chủ', async () => {
    const errors = ['Công việc thứ 3 ("Trụ T2 (giả lập)"): ngày kết thúc trước ngày bắt đầu.', 'Phụ thuộc tạo thành vòng lặp giữa các công việc: 2, 3.'];
    let reject = false;
    const server = mockServer({
      '/api/tien-do/s1/lan-nhap': [],
      'POST /api/tien-do/s1/nhap-tep/doc-thu': () => (reject ? { status: 400, body: { message: 'Tệp có khai báo DOCTYPE hoặc ENTITY nên bị từ chối (chặn thực thể ngoài).' } } : { body: preview({ loi: errors, viecVang: [] }) }),
    });
    render(<ScheduleImport schedule={detail()} />);
    pick('tien-do-loi.xml');
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    const list = await screen.findByRole('list', { name: 'Lỗi chặn' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(errors);
    expect(screen.getByText(/Lỗi chặn \(2\) — sửa tệp rồi đọc thử lại, chưa có gì được ghi/)).toBeInTheDocument();
    const commit = screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' });
    expect(commit).toBeDisabled();
    fireEvent.click(commit);
    expect(sent(server, 'POST').map((c) => c.url)).toEqual(['/api/tien-do/s1/nhap-tep/doc-thu']);

    reject = true;
    pick('tien-do-xxe.xml');
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Tệp có khai báo DOCTYPE hoặc ENTITY nên bị từ chối');
    expect(screen.queryByRole('table', { name: 'Công việc trong tệp' })).toBeNull();
  });

  it('Excel theo mẫu: có bước ghép cột; sửa cách ghép rồi đọc thử lại thì gửi kèm trang tính, dòng tiêu đề, bản ghép; máy chủ từ chối khi ghi thì hiện lỗi theo dòng', async () => {
    const excel = preview({
      tep: 'tien-do-gia-lap.xlsx', loai: 'EXCEL', trangTinh: 'Tiến độ', cacTrangTinh: ['Tiến độ', 'Ghi chú'], dongTieuDe: 3, banGhep: { stt: 0, wbs: 1, name: 2, start: 4, end: 5 }, tieuDeCot: ['STT', 'Mã WBS', 'Tên công việc', 'Cấp', 'Bắt đầu', 'Kết thúc', 'Việc trước'],
      viecVang: [], boQua: [], baseline0: { coTrongTep: false, seGhi: false, soDong: 0 },
    });
    const server = mockServer({
      '/api/tien-do/s1/lan-nhap': [],
      'POST /api/tien-do/s1/nhap-tep/doc-thu': excel,
      'POST /api/tien-do/s1/nhap-tep/ghi': () => ({ status: 400, body: { message: 'Tệp còn lỗi nên chưa nhập. Sửa tệp rồi thử lại; chưa có gì được ghi.', ...excel, loi: ['Dòng 6: cột "Việc trước" ghi "3XY" không đúng dạng (ví dụ 3FS+2).'] } }),
    });
    render(<ScheduleImport schedule={detail()} />);
    pick('tien-do-gia-lap.xlsx');
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử' }));
    await screen.findByText('Bước 2 — Ghép cột');
    expect(screen.getByRole('heading', { level: 2, name: /Bước 3 — Xem trước: tien-do-gia-lap.xlsx \(Excel theo mẫu\)/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Cột Tên công việc')).toHaveValue('2');
    expect(screen.getByLabelText('Cột Việc trước')).toHaveValue('');
    expect(screen.getAllByRole('option', { name: 'Cột G: Việc trước' })).toHaveLength(10);
    fireEvent.change(screen.getByLabelText('Cột Việc trước'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Dòng tiêu đề'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc thử lại' }));
    await waitFor(() => expect(sent(server, 'POST')).toHaveLength(2));
    const again = formOf(sent(server, 'POST')[1].body);
    expect(again.get('trangTinh')).toBe('Tiến độ');
    expect(again.get('dongTieuDe')).toBe('4');
    expect(JSON.parse(String(again.get('banGhep')))).toEqual({ stt: 0, wbs: 1, name: 2, start: 4, end: 5, predecessors: 6 });

    await waitFor(() => expect(screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' }));
    expect(await screen.findByRole('list', { name: 'Lỗi chặn' })).toHaveTextContent('Dòng 6: cột "Việc trước" ghi "3XY" không đúng dạng (ví dụ 3FS+2).');
    expect(screen.getByRole('button', { name: 'Ghi 3 công việc vào bản tiến độ' })).toBeDisabled();
  });

  it('bản tiến độ đã lưu trữ không nhập tệp được; các lần nhập trước hiện đủ số thêm, sửa, giữ và người nhập', async () => {
    const records = [{ id: 'i1', loai: 'MSP_XML', tep: 'tien-do-mau-msp.xml', tepId: 'f1', soThem: 12, soSua: 0, soXoa: 0, soGiuVaDanhDau: 0, canhBao: [], nguoiNhap: 'Chỉ huy trưởng giả lập', nhapLuc: '2026-11-27T03:00:00.000Z' }];
    mockServer({ '/api/tien-do/s1/lan-nhap': records });
    render(<ScheduleImport schedule={detail({ trangThai: 'LUU_TRU' })} />);
    expect(screen.getByRole('note')).toHaveTextContent('Bản tiến độ đã lưu trữ nên không nhập tệp được.');
    expect(document.querySelector('input[type="file"]')).toBeDisabled();
    const table = await screen.findByRole('table', { name: 'Các lần nhập tệp' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('27/11/2026tien-do-mau-msp.xmlMicrosoft Project (XML)12000Chỉ huy trưởng giả lậpTải');
  });
});
