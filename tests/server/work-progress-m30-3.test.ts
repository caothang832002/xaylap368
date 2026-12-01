// M30-3 (docs/63 mục 4.2, 4.3, kiểm thử số 4, 5): năm cách tính tiến độ, % hiệu lực, báo cáo và lần chấm chỉ thêm, nhắc dự kiến trễ và chưa báo.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { ReminderNotificationService } from '../../app/server/src/reminders/notifier.js';
import { endOfVnDay, vnDate, addCalendarDays, isWorkingDay, type WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import { DEFAULT_GIAO_VIEC_CONFIG, giaoViecConfigFrom } from '../../app/server/src/work/work-config.js';
import {
  checklistPercentBp, computerPercentBp, decimalToScaled, effectiveOf, inForceExpectedOn, inclusiveWorkingDays, isForecastLate, percentFromBp, quantityPercentBp, rejectProgressMode, timePercentBp, type ProgressCheck, type ProgressNode,
} from '../../app/server/src/work/work-progress.js';
import { workReminders } from '../../app/server/src/work/work-reminders.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const WEEKDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: [] };
const HOLIDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-03-04'] };
const DAY = '2026-03-03';

function check(weight: number, done: boolean, skipped = false): ProgressCheck {
  return { weight, done, skipped, hasSkipReason: skipped };
}

function node(partial: Partial<ProgressNode> & Pick<ProgressNode, 'mode'>): ProgressNode {
  return {
    status: 'DANG_LAM',
    progressPercent: 0,
    plannedQtyScaled: null,
    doneQtyScaled: null,
    weight: 1,
    startDate: null,
    dueDate: null,
    reportedDone: false,
    reportedPercentBp: null,
    reportedAt: null,
    assessedPercentBp: null,
    assessedAt: null,
    reportedExpectedOn: null,
    assessedExpectedOn: null,
    checks: [],
    children: [],
    ...partial,
  };
}

/** Đúng `count` ngày làm việc sau `from` (không tính ngày gốc). */
function plusWorkingDays(from: string, count: number, calendar: WorkCalendar = WEEKDAY): string {
  let cursor = from;
  let left = count;
  while (left > 0) {
    cursor = addCalendarDays(cursor, 1);
    if (isWorkingDay(cursor, calendar)) left -= 1;
  }
  return cursor;
}

describe('M30-3: số máy tính và % hiệu lực (kiểm thử số 4)', () => {
  const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  it('khối lượng, danh mục kiểm và thời gian làm tròn nửa lên bằng số nguyên', () => {
    const qty = (done: string, planned: string) => quantityPercentBp(decimalToScaled(done)!, decimalToScaled(planned)!);
    expect(qty('1', '3')).toBe(3333);
    expect(qty('1', '6')).toBe(1667);
    expect(qty('1', '8')).toBe(1250);
    expect(qty('1', '7')).toBe(1429);
    expect(qty('1', '2')).toBe(5000);
    expect(qty('1.5', '3')).toBe(5000);
    expect(qty('4', '3')).toBe(10000);
    expect(quantityPercentBp(0n, 30000n)).toBe(0);
    expect(quantityPercentBp(1n, 0n)).toBeNull();
    expect(quantityPercentBp(1n, -1n)).toBeNull();

    expect(checklistPercentBp([check(1, true), check(2, false), check(5, false, true)])).toBe(3333);
    expect(checklistPercentBp([check(1, true), check(2, true), check(3, false), check(4, false, true)])).toBe(5000);
    expect(checklistPercentBp([check(1, false, true)])).toBeNull();
    expect(checklistPercentBp([])).toBeNull();

    expect(inclusiveWorkingDays('2026-03-02', '2026-03-06', HOLIDAY)).toBe(4);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-03', false)).toBe(5000);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-05', false)).toBe(7500);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-06', false)).toBe(9900);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-09', false)).toBe(9900);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-09', true)).toBe(10000);
    expect(timePercentBp(HOLIDAY, '2026-03-02', '2026-03-06', '2026-03-01', false)).toBe(0);
    expect(timePercentBp(WEEKDAY, null, '2026-03-06', DAY, false)).toBeNull();
    expect(inclusiveWorkingDays('2026-03-07', '2026-03-08', WEEKDAY)).toBe(0);

    expect(percentFromBp(3333)).toBe(33);
    expect(percentFromBp(6667)).toBe(67);
    expect(percentFromBp(9900)).toBe(99);
    expect(percentFromBp(10000)).toBe(100);
  });

  it('việc con theo tỷ trọng: 6250 một tầng, 8750 hai tầng; hoàn thành tính 10000; chờ duyệt lấy % hiệu lực', () => {
    const reported = node({ mode: 'TU_NHAP', weight: 3, reportedPercentBp: 5000, reportedAt: at('2026-03-02') });
    const finished = node({ mode: 'TU_NHAP', status: 'HOAN_THANH', weight: 1, reportedPercentBp: 2000, reportedAt: at('2026-03-01') });
    const cancelled = node({ mode: 'TU_NHAP', status: 'HUY', weight: 9, reportedPercentBp: 10000, reportedAt: at('2026-03-01') });
    const refused = node({ mode: 'TU_NHAP', status: 'TU_CHOI_NHAN', weight: 8 });
    const parent = node({ mode: 'VIEC_CON_TY_TRONG', children: [finished, reported, cancelled, refused] });
    expect(computerPercentBp(parent, WEEKDAY, DAY)).toBe(6250);
    expect(effectiveOf(parent, WEEKDAY, DAY)).toEqual({ bp: 6250, source: 'MAY_TINH' });

    const grandDone = node({ mode: 'TU_NHAP', status: 'HOAN_THANH', weight: 1, reportedPercentBp: 1000, reportedAt: at('2026-03-01') });
    const grandHalf = node({ mode: 'TU_NHAP', weight: 1, reportedPercentBp: 5000, reportedAt: at('2026-03-02') });
    const mid = node({ mode: 'VIEC_CON_TY_TRONG', weight: 2, children: [grandDone, grandHalf] });
    const sibling = node({ mode: 'TU_NHAP', status: 'HOAN_THANH', weight: 2, reportedPercentBp: 0, reportedAt: at('2026-03-01') });
    expect(computerPercentBp(mid, WEEKDAY, DAY)).toBe(7500);
    expect(computerPercentBp(node({ mode: 'VIEC_CON_TY_TRONG', children: [mid, sibling] }), WEEKDAY, DAY)).toBe(8750);
    expect(computerPercentBp(node({ mode: 'VIEC_CON_TY_TRONG', children: [finished] }), WEEKDAY, DAY, 3)).toBe(0);

    const waiting = node({
      mode: 'KHOI_LUONG', status: 'CHO_DUYET_KET_QUA', weight: 1, plannedQtyScaled: 30000n, doneQtyScaled: 10000n, reportedPercentBp: 3333, reportedAt: at('2026-03-02'),
    });
    expect(computerPercentBp(waiting, WEEKDAY, DAY)).toBe(10000);
    expect(effectiveOf(waiting, WEEKDAY, DAY)).toEqual({ bp: 3333, source: 'BAO' });
    expect(computerPercentBp(node({ mode: 'VIEC_CON_TY_TRONG', children: [waiting] }), WEEKDAY, DAY)).toBe(3333);

    const typed = node({ mode: 'TU_NHAP', status: 'HOAN_THANH', reportedPercentBp: 4000, reportedAt: at('2026-03-02') });
    expect(computerPercentBp(typed, WEEKDAY, DAY)).toBe(4000);
    expect(effectiveOf(typed, WEEKDAY, DAY).bp).toBe(4000);
    expect(computerPercentBp(node({ mode: 'VIEC_CON_TY_TRONG', children: [typed] }), WEEKDAY, DAY)).toBe(10000);
    expect(computerPercentBp(node({ mode: 'NHAP_TAY', status: 'HOAN_THANH', progressPercent: 40 }), WEEKDAY, DAY)).toBe(4000);
    expect(computerPercentBp(node({ mode: 'THEO_VIEC_CON', children: [node({ mode: 'NHAP_TAY', status: 'HOAN_THANH' }), node({ mode: 'NHAP_TAY', status: 'DANG_LAM' })] }), WEEKDAY, DAY)).toBe(5000);
    const legacyChecks = [check(1, false), check(1, false)];
    legacyChecks[0].hasSkipReason = true;
    expect(computerPercentBp(node({ mode: 'THEO_DANH_MUC', checks: legacyChecks }), WEEKDAY, DAY)).toBe(5000);
    expect(checklistPercentBp(legacyChecks)).toBe(0);
  });

  it('chấm sau báo thì lấy chấm; cùng thời điểm thì lấy báo; ngày dự kiến của dòng muộn hơn', () => {
    const early = new Date('2026-03-02T00:00:00.000Z');
    const late = new Date('2026-03-02T00:00:01.000Z');
    const reported = node({ mode: 'TU_NHAP', reportedPercentBp: 7000, reportedAt: early, assessedPercentBp: 5000, assessedAt: late });
    expect(effectiveOf(reported, WEEKDAY, DAY)).toEqual({ bp: 5000, source: 'CHAM' });
    expect(effectiveOf({ ...reported, reportedAt: late, assessedAt: early }, WEEKDAY, DAY)).toEqual({ bp: 7000, source: 'BAO' });
    expect(effectiveOf({ ...reported, reportedAt: early, assessedAt: early }, WEEKDAY, DAY)).toEqual({ bp: 7000, source: 'BAO' });
    expect(effectiveOf(node({ mode: 'NHAP_TAY', progressPercent: 40 }), WEEKDAY, DAY)).toEqual({ bp: 4000, source: 'MAY_TINH' });
    expect(effectiveOf(node({ mode: 'KHOI_LUONG', plannedQtyScaled: 30000n, doneQtyScaled: 10000n }), WEEKDAY, DAY)).toEqual({ bp: 3333, source: 'MAY_TINH' });

    const due = endOfVnDay('2026-12-31');
    expect(inForceExpectedOn({
      reportedAt: early, assessedAt: late, reportedPercentBp: 7000, assessedPercentBp: 5000, reportedExpectedOn: '2027-01-15', assessedExpectedOn: null,
    })).toBe('2027-01-15');
    expect(inForceExpectedOn({
      reportedAt: early, assessedAt: late, reportedPercentBp: 7000, assessedPercentBp: 5000, reportedExpectedOn: '2027-01-15', assessedExpectedOn: '2027-02-01',
    })).toBe('2027-02-01');
    expect(isForecastLate('2027-01-15', due)).toBe(true);
    expect(isForecastLate('2026-12-31', due)).toBe(false);
    expect(isForecastLate(null, due)).toBe(false);
  });

  it('không chọn được cách tính khi thiếu dữ liệu; cấu hình nhắc thiếu thì không nhắc', () => {
    const facts = { plannedScaled: null, countableChecks: 0, validChildren: 0, startDate: null, workingSpan: 0 };
    expect(rejectProgressMode('KHOI_LUONG', facts)).toBe('Cách tính theo khối lượng cần khối lượng phải làm lớn hơn 0.');
    expect(rejectProgressMode('DANH_MUC_KIEM', facts)).toBe('Chưa có danh mục kiểm.');
    expect(rejectProgressMode('VIEC_CON_TY_TRONG', facts)).toBe('Chưa có việc con.');
    expect(rejectProgressMode('THOI_GIAN', facts)).toBe('Cách tính theo thời gian cần ngày bắt đầu.');
    expect(rejectProgressMode('THOI_GIAN', { ...facts, startDate: '2026-03-07', workingSpan: 0 })).toBe('Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.');
    expect(rejectProgressMode('NHAP_TAY', facts)).toBeNull();
    expect(rejectProgressMode('TU_NHAP', { ...facts, plannedScaled: 10000n, countableChecks: 1, validChildren: 1, startDate: '2026-03-02', workingSpan: 4 })).toBeNull();

    expect(giaoViecConfigFrom(undefined)).toEqual(DEFAULT_GIAO_VIEC_CONFIG);
    const partial = giaoViecConfigFrom({ gioChoNhan: 10 });
    expect(partial.nhacBaoTienDoSauNgay).toBeNull();
    expect(partial.gioChoNhan).toBe(10);
    expect(partial.tuNhanKhiQuanLyGiao).toBe(DEFAULT_GIAO_VIEC_CONFIG.tuNhanKhiQuanLyGiao);
    expect(giaoViecConfigFrom({ nhacBaoTienDoSauNgay: 1 }).nhacBaoTienDoSauNgay).toBe(1);
    expect(giaoViecConfigFrom({ nhacBaoTienDoSauNgay: 60 }).nhacBaoTienDoSauNgay).toBe(60);
    for (const bad of [0, 61, 1.5, '', null, '3']) {
      expect(giaoViecConfigFrom({ nhacBaoTienDoSauNgay: bad }).nhacBaoTienDoSauNgay, String(bad)).toBeNull();
    }
  });
});

describe.skipIf(!hasDatabase)('M30-3: API tiến độ, chỉ thêm, nhắc (kiểm thử số 5, PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let boss: TestUser;
  let worker: TestUser;
  let reviewer: TestUser;
  let helper: TestUser;
  let refuser: TestUser;
  let stranger: TestUser;
  let external: TestUser;

  const wait = () => new Promise((resolve) => setTimeout(resolve, 50));

  interface CheckItem {
    id: string;
    noiDung: string;
    xong: boolean;
    tyTrong: number;
    boQua: boolean;
  }
  interface Detail {
    id: string;
    tieuDe: string;
    trangThai: string;
    phanTram: number;
    cheDoTienDo: string;
    hanHieuLuc: string;
    khoiLuongPhaiLam: string | null;
    tyTrongViecCha: number;
    danhMuc: CheckItem[];
    viecCon: { id: string; trangThai: string }[];
    suKien: { loai: string; noiDung: string | null }[];
    tienDo: {
      phanTramMayTinh: number | null;
      phanTramHieuLuc: number;
      nguon: string;
      duKienTre: boolean;
      ngayDuKienXong: string | null;
      bao: { id: string; phanTramPhanVan: number; luc: string; ngayDuKienXong: string | null; khoiLuongDaLam: string | null } | null;
      cham: { id: string; baoCaoId: string | null; phanTramPhanVan: number } | null;
      lichSuBao: { id: string; phanTramPhanVan: number }[];
      lichSuCham: { id: string }[];
    };
  }
  interface ReminderItem {
    id: string;
    moTa: string;
    khoa: string;
  }

  async function call(method: 'get' | 'post' | 'put' | 'delete', user: TestUser, url: string, body: object | undefined, status: number) {
    const http = api(t.app, user);
    const res = method === 'get' ? await http.get(url) : method === 'delete' ? await http.delete(url) : await http[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body as Record<string, unknown>;
  }
  const post = (user: TestUser, url: string, body?: object, status = 201) => call('post', user, url, body, status);
  const put = (user: TestUser, url: string, body: object, status = 200) => call('put', user, url, body, status);
  const get = (user: TestUser, url: string, status = 200) => call('get', user, url, undefined, status);
  const message = (body: { message?: string }) => body.message ?? '';

  function taskBody(assigneeId: string, extra: Record<string, unknown> = {}) {
    return { tieuDe: uniq('Tiến độ'), han: '2026-12-31', nguoiThucHienId: assigneeId, duAnId: projectId, ...extra };
  }
  const make = async (user: TestUser, assigneeId: string, extra: Record<string, unknown> = {}) => (await post(user, '/cong-viec', taskBody(assigneeId, extra))) as unknown as Detail;
  const accept = async (id: string) => (await post(worker, `/cong-viec/${id}/nhan`)) as unknown as Detail;
  const finish = async (user: TestUser, id: string) => (await post(user, `/cong-viec/${id}/bao-xong`, {})) as unknown as Detail;

  async function board(user: TestUser, ngay: string): Promise<ReminderItem[]> {
    const body = await get(user, `/nhac-han?ngay=${ngay}&loai=CONG_VIEC`);
    return body.muc as ReminderItem[];
  }

  async function withConfig(value: object, run: () => Promise<void>) {
    const key = 'giaoViec';
    const before = await t.prisma.appSetting.findUnique({ where: { key } });
    await t.prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    try {
      await run();
    } finally {
      if (before) await t.prisma.appSetting.update({ where: { key }, data: { value: before.value ?? {} } });
      else await t.prisma.appSetting.delete({ where: { key } }).catch(() => undefined);
    }
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án tiến độ M30-3');
    const role = (name: 'KY_THUAT_HIEN_TRUONG' | 'DOI_TRUONG') => [{ role: name, projectId }] as const;
    boss = await createUser(t.prisma, [...role('KY_THUAT_HIEN_TRUONG')]);
    worker = await createUser(t.prisma, [...role('DOI_TRUONG')]);
    reviewer = await createUser(t.prisma, [...role('KY_THUAT_HIEN_TRUONG')]);
    helper = await createUser(t.prisma, [...role('DOI_TRUONG')]);
    refuser = await createUser(t.prisma, [...role('DOI_TRUONG')]);
    stranger = await createUser(t.prisma, [...role('DOI_TRUONG')]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('từ chối cách tính thiếu dữ liệu, đường cập nhật sai và người không phải người thực hiện', async () => {
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'VIEC_CON_TY_TRONG' }), 400))).toBe('Chưa có việc con.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'DANH_MUC_KIEM' }), 400))).toBe('Chưa có danh mục kiểm.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'KHOI_LUONG' }), 400))).toBe('Cách tính theo khối lượng cần khối lượng phải làm lớn hơn 0.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { khoiLuongPhaiLam: '0' }), 400))).toBe('Khối lượng phải làm phải lớn hơn 0.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'THOI_GIAN' }), 400))).toBe('Cách tính theo thời gian cần ngày bắt đầu.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { cheDoTienDo: 'THOI_GIAN', ngayBatDau: '2026-03-07', han: '2026-03-08' }), 400))).toBe('Khoảng từ ngày bắt đầu đến hạn không có ngày làm việc.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { khoiLuongPhaiLam: '1.23456' }), 400))).toBe('Dữ liệu không hợp lệ.');
    expect(message(await post(boss, '/cong-viec', taskBody(worker.id, { khoiLuongPhaiLam: 3 }), 400))).toBe('Dữ liệu không hợp lệ.');

    const legacy = await make(boss, worker.id);
    await accept(legacy.id);
    expect(message(await post(worker, `/cong-viec/${legacy.id}/bao-tien-do`, { phanTramPhanVan: 1000 }, 400))).toBe('Cách tính này cập nhật bằng đường cập nhật cũ.');
    const typed = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP' });
    await accept(typed.id);
    expect(message(await post(worker, `/cong-viec/${typed.id}/cap-nhat`, { phanTram: 10 }, 400))).toBe('Cách tính này báo bằng đường báo tiến độ.');
    expect(message(await post(worker, `/cong-viec/${typed.id}/bao-tien-do`, {}, 400))).toBe('Phải nhập phần trăm phần vạn.');
    expect(message(await post(boss, `/cong-viec/${typed.id}/bao-tien-do`, { phanTramPhanVan: 1000 }, 403))).toBe('Chỉ người thực hiện mới cập nhật việc này.');
    const helped = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP', phoiHop: [helper.id] });
    await accept(helped.id);
    expect(message(await post(helper, `/cong-viec/${helped.id}/bao-tien-do`, { phanTramPhanVan: 1000 }, 403))).toBe('Chỉ người thực hiện mới cập nhật việc này.');
    expect(message(await post(external, `/cong-viec/${typed.id}/bao-tien-do`, { phanTramPhanVan: 1 }, 403))).toContain('không được dùng');
    expect(message(await put(external, `/cong-viec/${typed.id}/bao-tien-do/${typed.id}`, {}, 403))).toContain('không được dùng');
    expect(message(await call('delete', external, `/cong-viec/${typed.id}/cham-tien-do/${typed.id}`, undefined, 403))).toContain('không được dùng');
  });

  it('khối lượng và danh mục kiểm: chụp số máy tính, tick sau báo không đổi % hiệu lực', async () => {
    const qty = await make(boss, worker.id, { cheDoTienDo: 'KHOI_LUONG', khoiLuongPhaiLam: '3', donViKhoiLuong: 'm3' });
    expect(qty.khoiLuongPhaiLam).toBe('3');
    await accept(qty.id);
    const first = (await post(worker, `/cong-viec/${qty.id}/bao-tien-do`, { khoiLuongDaLam: '1', phanTramPhanVan: 9999, ghiChu: 'Đã làm một' })) as unknown as Detail;
    expect(first.trangThai).toBe('DANG_LAM');
    expect(first.suKien.some((event) => event.loai === 'BAT_DAU')).toBe(false);
    expect(first.suKien.filter((event) => event.loai === 'CAP_NHAT')).toHaveLength(1);
    expect(first.tienDo.phanTramMayTinh).toBe(3333);
    expect(first.tienDo.phanTramHieuLuc).toBe(3333);
    expect(first.tienDo.nguon).toBe('BAO');
    expect(first.phanTram).toBe(33);
    expect(first.tienDo.bao?.khoiLuongDaLam).toBe('1');
    expect(first.tienDo.bao?.phanTramPhanVan).toBe(3333);
    const over = (await post(worker, `/cong-viec/${qty.id}/bao-tien-do`, { khoiLuongDaLam: '4' })) as unknown as Detail;
    expect(over.tienDo.phanTramHieuLuc).toBe(10000);
    expect(over.tienDo.nguon).toBe('BAO');
    expect(over.phanTram).toBe(100);
    expect(over.tienDo.lichSuBao).toHaveLength(2);

    const list = await make(boss, worker.id, {
      cheDoTienDo: 'DANH_MUC_KIEM',
      danhMuc: [
        { noiDung: 'Móng', tyTrong: 1 },
        { noiDung: 'Cột', tyTrong: 2 },
        { noiDung: 'Mái', tyTrong: 5 },
      ],
    });
    await accept(list.id);
    const [mong, cot, mai] = list.danhMuc;
    expect(message(await post(worker, `/cong-viec/${list.id}/muc/${cot.id}`, { boQua: true, xong: true, lyDo: 'Không' }, 400))).toBe('Không vừa đánh dấu xong vừa bỏ qua.');
    expect(message(await post(worker, `/cong-viec/${list.id}/muc/${cot.id}`, { boQua: true }, 400))).toBe('Phải ghi lý do bỏ qua.');
    await post(worker, `/cong-viec/${list.id}/muc/${mong.id}`, { xong: true });
    const skipped = (await post(worker, `/cong-viec/${list.id}/muc/${mai.id}`, { boQua: true, lyDo: 'Chưa tới' })) as unknown as Detail;
    expect(skipped.danhMuc.find((item) => item.id === mai.id)?.boQua).toBe(true);
    expect(skipped.suKien.some((event) => event.noiDung?.includes('Bỏ qua mục:'))).toBe(true);
    expect(skipped.tienDo.phanTramMayTinh).toBe(3333);
    expect(skipped.tienDo.phanTramHieuLuc).toBe(3333);
    expect(skipped.tienDo.nguon).toBe('MAY_TINH');
    expect(skipped.phanTram).toBe(33);
    const shot = (await post(worker, `/cong-viec/${list.id}/bao-tien-do`, {})) as unknown as Detail;
    expect(shot.tienDo.nguon).toBe('BAO');
    expect(shot.tienDo.phanTramHieuLuc).toBe(3333);
    const later = (await post(worker, `/cong-viec/${list.id}/muc/${cot.id}`, {})) as unknown as Detail;
    expect(later.tienDo.phanTramMayTinh).toBe(10000);
    expect(later.tienDo.phanTramHieuLuc).toBe(3333);
    expect(later.tienDo.nguon).toBe('BAO');
    const again = (await post(worker, `/cong-viec/${list.id}/bao-tien-do`, {})) as unknown as Detail;
    expect(again.tienDo.phanTramHieuLuc).toBe(10000);
    expect(again.tienDo.lichSuBao).toHaveLength(2);
  });

  it('việc con theo tỷ trọng trên API: 6250 khi bỏ hủy và từ chối, 8750 hai tầng', async () => {
    const parent = await make(boss, worker.id);
    await accept(parent.id);
    const heavy = await make(worker, worker.id, { viecChaId: parent.id, cheDoTienDo: 'TU_NHAP', tyTrongViecCha: 3 });
    expect(heavy.tyTrongViecCha).toBe(3);
    await post(worker, `/cong-viec/${heavy.id}/bao-tien-do`, { phanTramPhanVan: 5000 });
    const light = await make(worker, worker.id, { viecChaId: parent.id, tyTrongViecCha: 1 });
    await finish(worker, light.id);
    const dropped = await make(worker, worker.id, { viecChaId: parent.id, tyTrongViecCha: 4 });
    await post(worker, `/cong-viec/${dropped.id}/huy`, { lyDo: 'Không làm.' });
    const refused = await make(worker, refuser.id, { viecChaId: parent.id, tyTrongViecCha: 6 });
    await post(refuser, `/cong-viec/${refused.id}/tu-choi`, { lyDo: 'Không nhận.' });
    const rolled = (await put(boss, `/cong-viec/${parent.id}`, { cheDoTienDo: 'VIEC_CON_TY_TRONG' })) as unknown as Detail;
    expect(rolled.tienDo.phanTramHieuLuc).toBe(6250);
    expect(rolled.tienDo.nguon).toBe('MAY_TINH');
    expect(rolled.phanTram).toBe(63);
    expect(rolled.cheDoTienDo).toBe('VIEC_CON_TY_TRONG');

    const top = await make(boss, worker.id);
    await accept(top.id);
    const mid = await make(worker, worker.id, { viecChaId: top.id, tyTrongViecCha: 2 });
    const side = await make(worker, worker.id, { viecChaId: top.id, tyTrongViecCha: 2 });
    await finish(worker, side.id);
    const grandDone = await make(worker, worker.id, { viecChaId: mid.id });
    await finish(worker, grandDone.id);
    const grandHalf = await make(worker, worker.id, { viecChaId: mid.id, cheDoTienDo: 'TU_NHAP' });
    await post(worker, `/cong-viec/${grandHalf.id}/bao-tien-do`, { phanTramPhanVan: 5000 });
    const midView = (await put(worker, `/cong-viec/${mid.id}`, { cheDoTienDo: 'VIEC_CON_TY_TRONG' })) as unknown as Detail;
    expect(midView.tienDo.phanTramHieuLuc).toBe(7500);
    const topView = (await put(boss, `/cong-viec/${top.id}`, { cheDoTienDo: 'VIEC_CON_TY_TRONG' })) as unknown as Detail;
    expect(topView.tienDo.phanTramHieuLuc).toBe(8750);
    expect(topView.tienDo.nguon).toBe('MAY_TINH');
    expect(topView.phanTram).toBe(88);

    const legacy = await make(worker, worker.id, { cheDoTienDo: 'THEO_VIEC_CON' });
    const child = await make(worker, worker.id, { viecChaId: legacy.id });
    await finish(worker, child.id);
    const legacyView = (await get(worker, `/cong-viec/${legacy.id}`)) as unknown as Detail;
    expect(legacyView.phanTram).toBe(100);
    expect(legacyView.cheDoTienDo).toBe('THEO_VIEC_CON');
  });

  it('chấm sau báo thì nguồn là chấm; báo mới thắng lại; sửa và xóa bị từ chối', async () => {
    const task = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP', nguoiDuyetKetQuaId: reviewer.id });
    await accept(task.id);
    const self = await make(worker, worker.id, { cheDoTienDo: 'TU_NHAP' });
    expect(message(await post(worker, `/cong-viec/${self.id}/cham-tien-do`, { phanTramPhanVan: 1000 }, 403))).toBe('Việc tự giao không có bước chấm.');
    expect(message(await post(worker, `/cong-viec/${task.id}/cham-tien-do`, { phanTramPhanVan: 1000 }, 403))).toBe('Người thực hiện không chấm việc của mình.');
    expect(message(await post(stranger, `/cong-viec/${task.id}/cham-tien-do`, { phanTramPhanVan: 1000 }, 403))).toBe('Chỉ người giao hoặc người duyệt kết quả mới chấm tiến độ.');

    const reported = (await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 7000, ngayDuKienXong: '2027-01-15' })) as unknown as Detail;
    expect(reported.trangThai).toBe('DANG_LAM');
    const reportId = reported.tienDo.bao?.id ?? '';
    expect(message(await post(boss, `/cong-viec/${task.id}/cham-tien-do`, { baoCaoId: self.id, phanTramPhanVan: 1000 }, 400))).toBe('Báo cáo được chấm không thuộc việc này.');
    await wait();
    const assessed = (await post(reviewer, `/cong-viec/${task.id}/cham-tien-do`, { baoCaoId: reportId, phanTramPhanVan: 5000, nhanXet: 'Chưa đủ.' })) as unknown as Detail;
    expect(assessed.trangThai).toBe('DANG_LAM');
    expect(assessed.tienDo.phanTramHieuLuc).toBe(5000);
    expect(assessed.tienDo.nguon).toBe('CHAM');
    expect(assessed.tienDo.bao?.phanTramPhanVan).toBe(7000);
    expect(assessed.tienDo.cham?.phanTramPhanVan).toBe(5000);
    expect(assessed.tienDo.cham?.baoCaoId).toBe(reportId);
    expect(assessed.phanTram).toBe(50);
    expect(assessed.suKien.some((event) => event.noiDung === 'Chưa đủ.')).toBe(true);

    await wait();
    const again = (await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 8000 })) as unknown as Detail;
    expect(again.tienDo.phanTramHieuLuc).toBe(8000);
    expect(again.tienDo.nguon).toBe('BAO');
    expect(again.tienDo.ngayDuKienXong).toBeNull();
    expect(again.tienDo.duKienTre).toBe(false);
    expect(again.tienDo.lichSuBao).toHaveLength(2);
    expect(again.tienDo.lichSuCham).toHaveLength(1);

    const append = 'Báo cáo tiến độ và lần chấm lại chỉ được thêm, không sửa, không xóa.';
    const reportsBefore = await t.prisma.workTaskProgressReport.count({ where: { taskId: task.id } });
    const assessmentsBefore = await t.prisma.workTaskProgressAssessment.count({ where: { taskId: task.id } });
    expect(message(await put(boss, `/cong-viec/${task.id}/bao-tien-do/${reportId}`, { ghiChu: 'sửa' }, 400))).toBe(append);
    expect(message(await call('delete', boss, `/cong-viec/${task.id}/bao-tien-do/${reportId}`, undefined, 400))).toBe(append);
    const assessId = assessed.tienDo.cham?.id ?? reportId;
    expect(message(await put(boss, `/cong-viec/${task.id}/cham-tien-do/${assessId}`, {}, 400))).toBe(append);
    expect(message(await call('delete', boss, `/cong-viec/${task.id}/cham-tien-do/${assessId}`, undefined, 400))).toBe(append);
    expect(await t.prisma.workTaskProgressReport.count({ where: { taskId: task.id } })).toBe(reportsBefore);
    expect(await t.prisma.workTaskProgressAssessment.count({ where: { taskId: task.id } })).toBe(assessmentsBefore);
    await expect(t.prisma.workTaskProgressReport.update({ where: { id: reportId }, data: { note: 'sửa' } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.workTaskProgressReport.delete({ where: { id: reportId } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.workTaskProgressAssessment.update({ where: { id: assessId }, data: { comment: 'sửa' } })).rejects.toThrow(/chỉ được thêm/);
    await expect(t.prisma.workTaskProgressAssessment.delete({ where: { id: assessId } })).rejects.toThrow(/chỉ được thêm/);

    const doomed = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP' });
    await post(boss, `/cong-viec/${doomed.id}/huy`, { lyDo: 'Hủy việc.' });
    expect(message(await post(boss, `/cong-viec/${doomed.id}/cham-tien-do`, { phanTramPhanVan: 1000 }, 409))).toBe('Không chấm được việc đã hủy hoặc đã từ chối nhận.');

    const kept = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP' });
    await accept(kept.id);
    await post(worker, `/cong-viec/${kept.id}/bao-tien-do`, { phanTramPhanVan: 4000 });
    const renamed = (await put(boss, `/cong-viec/${kept.id}`, { tieuDe: 'Đổi tên giữ báo cáo' })) as unknown as Detail;
    expect(renamed.tieuDe).toBe('Đổi tên giữ báo cáo');
    expect(renamed.tienDo.phanTramHieuLuc).toBe(4000);
    const switched = (await put(boss, `/cong-viec/${kept.id}`, { cheDoTienDo: 'KHOI_LUONG', khoiLuongPhaiLam: '2' })) as unknown as Detail;
    expect(switched.cheDoTienDo).toBe('KHOI_LUONG');
    expect(switched.tienDo.lichSuBao[0].phanTramPhanVan).toBe(4000);
  });

  it('dự kiến trễ nhắc người giao một lần; đổi ngày thì khóa mới; cùng ngày không trễ', async () => {
    const task = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP', han: '2026-12-31' });
    await accept(task.id);
    const same = (await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 1000, ngayDuKienXong: '2026-12-31' })) as unknown as Detail;
    expect(same.tienDo.duKienTre).toBe(false);
    expect(same.hanHieuLuc).toBe(endOfVnDay('2026-12-31').toISOString());
    const late = (await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 2000, ngayDuKienXong: '2027-01-15' })) as unknown as Detail;
    expect(late.tienDo.duKienTre).toBe(true);
    expect(late.tienDo.ngayDuKienXong).toBe('2027-01-15');
    expect(late.hanHieuLuc).toBe(endOfVnDay('2026-12-31').toISOString());

    const bossItems = (await board(boss, '2026-12-01')).filter((item) => item.id === task.id && item.moTa.includes('dự kiến trễ'));
    expect(bossItems).toHaveLength(1);
    expect(bossItems[0].khoa).toContain('du-kien-tre');
    expect(bossItems[0].khoa).toContain('2027-01-15');
    expect((await board(worker, '2026-12-01')).some((item) => item.id === task.id && item.khoa.includes('du-kien-tre'))).toBe(false);

    const me = await loadUserContext(t.prisma, boss.id);
    const service = t.app.get(ReminderNotificationService);
    const when = new Date('2026-12-01T00:00:00.000Z');
    await service.dispatchFor(me!, when);
    await service.dispatchFor(me!, when);
    const where = { entityId: task.id, key: { contains: 'du-kien-tre' } };
    expect(await t.prisma.reminderNotification.count({ where })).toBe(1);

    await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 3000, ngayDuKienXong: '2027-02-01' });
    const moved = (await board(boss, '2026-12-01')).filter((item) => item.id === task.id && item.moTa.includes('dự kiến trễ'));
    expect(moved).toHaveLength(1);
    expect(moved[0].khoa).toContain('2027-02-01');
    await service.dispatchFor(me!, when);
    expect(await t.prisma.reminderNotification.count({ where })).toBe(2);

    const own = await make(worker, worker.id, { cheDoTienDo: 'TU_NHAP', han: '2026-12-31' });
    await post(worker, `/cong-viec/${own.id}/bao-tien-do`, { phanTramPhanVan: 1000, ngayDuKienXong: '2027-01-20' });
    expect((await board(worker, '2026-12-01')).some((item) => item.id === own.id && item.moTa.includes('dự kiến trễ'))).toBe(true);
  });

  it('chưa báo tiến độ: quá N ngày làm việc thì nhắc người thực hiện, báo rồi thì tính mốc mới', async () => {
    const task = await make(boss, worker.id, { cheDoTienDo: 'TU_NHAP', han: '2027-06-30' });
    await accept(task.id);
    await t.prisma.workTask.update({ where: { id: task.id }, data: { status: 'DANG_LAM', acceptedAt: new Date('2026-03-02T00:00:00.000Z') } });

    await withConfig({ ...DEFAULT_GIAO_VIEC_CONFIG, nhacBaoTienDoSauNgay: null }, async () => {
      expect((await board(worker, '2026-03-06')).some((item) => item.id === task.id && item.moTa.includes('chưa báo tiến độ'))).toBe(false);
    });
    await withConfig({ ...DEFAULT_GIAO_VIEC_CONFIG, nhacBaoTienDoSauNgay: 3 }, async () => {
      const friday = (await board(worker, '2026-03-06')).filter((item) => item.id === task.id && item.moTa.includes('chưa báo tiến độ'));
      expect(friday).toHaveLength(1);
      expect(friday[0].khoa).toContain('chua-bao:2026-03-02');
      expect((await board(worker, '2026-03-05')).some((item) => item.id === task.id && item.khoa.includes('chua-bao'))).toBe(false);
      expect((await board(boss, '2026-03-06')).some((item) => item.id === task.id && item.khoa.includes('chua-bao'))).toBe(false);

      await t.prisma.user.update({ where: { id: worker.id }, data: { external: true } });
      try {
        const ctx = await loadUserContext(t.prisma, worker.id);
        const hidden = await workReminders(t.prisma, ctx!, new Date('2026-03-06T02:00:00.000Z'));
        expect(hidden.some((item) => item.id === task.id && item.khoaId.includes('chua-bao'))).toBe(false);
      } finally {
        await t.prisma.user.update({ where: { id: worker.id }, data: { external: false } });
      }

      const reported = (await post(worker, `/cong-viec/${task.id}/bao-tien-do`, { phanTramPhanVan: 1000 })) as unknown as Detail;
      const anchor = vnDate(new Date(reported.tienDo.bao?.luc ?? ''));
      expect((await board(worker, '2026-03-06')).some((item) => item.id === task.id && item.khoa.includes('chua-bao'))).toBe(false);
      const quiet = plusWorkingDays(anchor, 3);
      const loud = plusWorkingDays(anchor, 4);
      expect((await board(worker, quiet)).some((item) => item.id === task.id && item.khoa.includes('chua-bao'))).toBe(false);
      const next = (await board(worker, loud)).filter((item) => item.id === task.id && item.moTa.includes('chưa báo tiến độ'));
      expect(next).toHaveLength(1);
      expect(next[0].khoa).toContain(`chua-bao:${anchor}`);
    });
  });

  it('sửa tiêu đề không bắt chọn lại cách tính khi việc con đã hủy', async () => {
    const parent = await make(boss, worker.id);
    await accept(parent.id);
    const child = await make(worker, worker.id, { viecChaId: parent.id });
    await put(boss, `/cong-viec/${parent.id}`, { cheDoTienDo: 'VIEC_CON_TY_TRONG' });
    await post(worker, `/cong-viec/${child.id}/huy`, { lyDo: 'Bỏ việc con.' });
    const renamed = (await put(boss, `/cong-viec/${parent.id}`, { tieuDe: 'Vẫn sửa được tiêu đề' })) as unknown as Detail;
    expect(renamed.tieuDe).toBe('Vẫn sửa được tiêu đề');
    expect(renamed.cheDoTienDo).toBe('VIEC_CON_TY_TRONG');
    expect(message(await put(boss, `/cong-viec/${parent.id}`, { cheDoTienDo: 'VIEC_CON_TY_TRONG' }, 400))).toBe('Chưa có việc con.');
    const started = await make(boss, worker.id, { ngayBatDau: '2026-03-02', han: '2026-03-06' });
    const timed = (await put(boss, `/cong-viec/${started.id}`, { cheDoTienDo: 'THOI_GIAN' })) as unknown as Detail;
    expect(timed.cheDoTienDo).toBe('THOI_GIAN');
    expect(timed.tienDo.phanTramMayTinh).not.toBeNull();
  });
});
