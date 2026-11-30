// M20-2 (docs/53 mục 3.1, 3.2, 4.4, 4.5; kiểm thử 6, 7, 9): nhắc việc, mẫu định kỳ, Việc của tôi.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { today } from '../../app/server/src/contracts/versioning.js';
import { ReminderNotificationService } from '../../app/server/src/reminders/notifier.js';
import { registerTaskSource, unregisterTaskSource } from '../../app/server/src/today/task-sources.js';
import { endOfVnDay, workingHoursElapsed, type WorkCalendar } from '../../app/server/src/work/work-calendar.js';
import { occurrenceDates, planOccurrences, clampMonthDay, type RecurrenceSpec } from '../../app/server/src/work/work-recurrence.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const WEEKDAY: WorkCalendar = { ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: [] };

function spec(extra: Partial<RecurrenceSpec> & Pick<RecurrenceSpec, 'rule' | 'startsOn'>): RecurrenceSpec {
  return { weekday: null, monthDay: null, endsOn: null, ...extra };
}

describe('M20-2: hàm thuần ngày sinh và giờ chờ nhận', () => {
  it('tháng ngắn kẹp ngày cuối; quý bước 3 tháng; tuần và ngày làm việc đi đúng lịch', () => {
    expect(clampMonthDay(2026, 2, 31)).toBe('2026-02-28');
    expect(occurrenceDates(spec({ rule: 'HANG_THANG', monthDay: 31, startsOn: '2026-01-01', endsOn: '2026-03-31' }), '2026-06-30', WEEKDAY)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
    ]);
    expect(occurrenceDates(spec({ rule: 'HANG_THANG', monthDay: 1, startsOn: '2026-02-15' }), '2026-04-30', WEEKDAY)).toEqual(['2026-03-01', '2026-04-01']);
    expect(occurrenceDates(spec({ rule: 'HANG_QUY', monthDay: 15, startsOn: '2026-01-15' }), '2026-10-15', WEEKDAY)).toEqual([
      '2026-01-15',
      '2026-04-15',
      '2026-07-15',
      '2026-10-15',
    ]);
    expect(occurrenceDates(spec({ rule: 'HANG_TUAN', weekday: 1, startsOn: '2026-05-04' }), '2026-06-01', WEEKDAY)).toEqual([
      '2026-05-04',
      '2026-05-11',
      '2026-05-18',
      '2026-05-25',
      '2026-06-01',
    ]);
    const daily = occurrenceDates(spec({ rule: 'HANG_NGAY_LAM_VIEC', startsOn: '2026-06-01', endsOn: '2026-06-15' }), '2026-06-20', WEEKDAY);
    expect(daily).toHaveLength(11);
    expect(daily[0]).toBe('2026-06-01');
    expect(daily[daily.length - 1]).toBe('2026-06-15');
    expect(daily).not.toContain('2026-06-06');
    expect(daily).not.toContain('2026-06-07');
  });

  it('một lần chỉ giữ kỳ mới nhất chưa ghi; ngày kết thúc vẫn sinh kỳ cuối trong khoảng', () => {
    const dates = ['2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25'];
    expect(planOccurrences(dates, new Set())).toEqual({ generate: '2026-05-25', skip: ['2026-05-04', '2026-05-11', '2026-05-18'] });
    expect(planOccurrences(dates, new Set(dates))).toEqual({ generate: null, skip: [] });
    expect(planOccurrences([], new Set())).toEqual({ generate: null, skip: [] });
    const ended = occurrenceDates(spec({ rule: 'HANG_TUAN', weekday: 1, startsOn: '2026-05-04', endsOn: '2026-05-18' }), '2026-06-15', WEEKDAY);
    expect(planOccurrences(ended, new Set())).toEqual({ generate: '2026-05-18', skip: ['2026-05-04', '2026-05-11'] });
  });

  it('thứ sáu 10:00 đến thứ hai 10:00 là 24 giờ làm việc; thời điểm đích trước nguồn thì bằng 0', () => {
    const friday = new Date('2026-06-12T03:00:00.000Z');
    const monday = new Date('2026-06-15T03:00:00.000Z');
    expect(workingHoursElapsed(friday, monday, WEEKDAY)).toBe(24);
    expect(workingHoursElapsed(monday, friday, WEEKDAY)).toBe(0);
    expect(workingHoursElapsed(friday, new Date('2026-06-12T05:00:00.000Z'), WEEKDAY)).toBe(2);
  });
});

describe.skipIf(!hasDatabase)('M20-2: nhắc việc, mẫu định kỳ, Việc của tôi (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let projectPlan: string;
  let unitId: string;
  let assignee: TestUser;
  let assigner: TestUser;
  let watcher: TestUser;
  let watcherDone: TestUser;
  let pile: TestUser;
  let planner: TestUser;
  let worker: TestUser;
  let quitter: TestUser;
  let captain: TestUser;
  let admin: TestUser;
  let leader: TestUser;
  let engineer: TestUser;
  let foreman: TestUser;
  let neighbor: TestUser;
  let external: TestUser;

  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

  async function call(method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(status);
    return res.body as Record<string, unknown>;
  }

  interface ReminderItem {
    loai: string;
    id: string;
    duAnId: string | null;
    moTa: string;
    khoa: string;
  }

  async function board(user: TestUser, ngay: string): Promise<ReminderItem[]> {
    const body = await call('get', user, `/nhac-han?ngay=${ngay}&loai=CONG_VIEC`, undefined, 200);
    return body.muc as ReminderItem[];
  }

  interface TemplateDetail {
    id: string;
    viecDaSinh: { id: string; trangThai: string; ngaySinh: string | null; han: string }[];
    kyBoQua: { ngay: string; lyDo: string }[];
  }

  interface WorkDetail {
    id: string;
    trangThai: string;
    donViId: string | null;
    hanHieuLuc: string;
    nguon: string;
    danhMuc: { noiDung: string }[];
    suKien: { noiDung: string | null }[];
  }

  interface InboxItem {
    maNguon: string;
    tieuDe: string;
    duAnId: string | null;
    han: string | null;
    mucGap: string;
    duongDan: string;
    nhom: string;
    doiTuongId: string;
  }

  interface InboxBody {
    so: number;
    kpi: { quaHan: number; denHanHomNay: number; choToiNhan: number; choToiDuyet: number };
    muc: InboxItem[];
    loiNguon: { ma: string; ten: string; ghiChu: string }[];
  }

  async function inbox(user: TestUser, query = ''): Promise<InboxBody> {
    return (await call('get', user, `/viec-cua-toi${query}`, undefined, 200)) as unknown as InboxBody;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án việc của tôi A');
    projectB = await createProject(t.prisma, 'Dự án việc của tôi B');
    projectPlan = await createProject(t.prisma, 'Dự án mẫu định kỳ');
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng việc giả lập', type: 'PHONG', validFrom: new Date('2026-01-01') } })).id;
    assignee = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectPlan }]);
    assigner = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectPlan }]);
    watcher = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectPlan }]);
    watcherDone = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectPlan }]);
    pile = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectPlan }]);
    planner = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectPlan }]);
    worker = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectPlan }]);
    quitter = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectPlan }]);
    captain = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectPlan }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    leader = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }, { role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    foreman = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectA }]);
    neighbor = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: projectB }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên việc giả lập', orgUnitId: unitId, userId: worker.id } });
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên đã nghỉ giả lập', orgUnitId: unitId, userId: quitter.id, status: 'DA_NGHI' } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử 6: nhắc trước hạn, trong ngày, quá hạn, tóm tắt, chưa nhận, chờ duyệt và người theo dõi', async () => {
    const created = await call('post', assigner, '/cong-viec', {
      tieuDe: 'Việc không dự án cần nhắc',
      han: '2026-06-17',
      nguoiThucHienId: assignee.id,
      theoDoi: [watcher.id],
    }, 201);
    const milestoneId = created.id as string;
    expect(created.duAnId).toBeNull();

    const before = await board(assignee, '2026-06-16');
    const advance = before.find((item) => item.id === milestoneId);
    expect(advance?.khoa).toContain(':truoc:MOC-1');
    expect(advance?.moTa).toContain('sắp đến hạn');
    expect(advance?.duAnId).toBeNull();
    expect((await board(assigner, '2026-06-16')).some((item) => item.id === milestoneId)).toBe(false);

    const dueDay = await board(assignee, '2026-06-17');
    const same = dueDay.find((item) => item.id === milestoneId);
    expect(same?.khoa).toContain(':trong-ngay:MOC-0');
    expect(same?.moTa).toContain('đến hạn hôm nay');
    expect((await board(assigner, '2026-06-17')).some((item) => item.id === milestoneId)).toBe(false);
    expect((await board(watcher, '2026-06-17')).some((item) => item.id === milestoneId)).toBe(false);

    const pref = await call('get', watcher, '/cau-hinh/nhac-cong-viec', undefined, 200);
    expect(pref).toEqual({ theoDoi: true });

    for (const ngay of ['2026-06-18', '2026-06-19']) {
      const late = (await board(assignee, ngay)).find((item) => item.id === milestoneId);
      expect(late?.khoa).toContain(ngay);
      expect(late?.khoa).toContain('QUA_HAN');
      expect(late?.moTa).toContain('quá hạn');
    }
    expect((await board(assigner, '2026-06-18')).some((item) => item.id === milestoneId && item.khoa.includes('QUA_HAN'))).toBe(true);
    expect((await board(watcher, '2026-06-18')).some((item) => item.id === milestoneId && item.khoa.includes('QUA_HAN'))).toBe(true);

    const me = await loadUserContext(t.prisma, assignee.id);
    const service = t.app.get(ReminderNotificationService);
    await service.dispatchFor(me!, day('2026-06-17'));
    const notes = await t.prisma.reminderNotification.findMany({ where: { userId: assignee.id, entityId: milestoneId } });
    expect(notes).toHaveLength(1);
    expect(notes[0].projectId).toBeNull();
    expect(notes[0].kind).toBe('CONG_VIEC');
    expect(notes[0].key).toContain('trong-ngay');
    await service.dispatchFor(me!, day('2026-06-17'));
    expect(await t.prisma.reminderNotification.count({ where: { userId: assignee.id, entityId: milestoneId } })).toBe(1);

    const ids: string[] = [];
    for (let index = 1; index <= 5; index += 1) {
      const row = await call('post', pile, '/cong-viec', { tieuDe: `Việc quá hạn ${index} ${uniq('CV')}`, han: '2026-06-01', nguoiThucHienId: pile.id }, 201);
      ids.push(row.id as string);
    }
    const five = await board(pile, '2026-06-18');
    expect(five.filter((item) => ids.includes(item.id))).toHaveLength(5);
    expect(five.some((item) => item.id === 'tom-tat')).toBe(false);
    expect(five.filter((item) => ids.includes(item.id)).every((item) => item.khoa.includes('2026-06-18') && item.khoa.includes('QUA_HAN'))).toBe(true);

    const sixth = await call('post', pile, '/cong-viec', { tieuDe: `Việc quá hạn 6 ${uniq('CV')}`, han: '2026-06-01', nguoiThucHienId: pile.id }, 201);
    ids.push(sixth.id as string);
    const six = await board(pile, '2026-06-18');
    const summary = six.filter((item) => item.id === 'tom-tat');
    expect(summary).toHaveLength(1);
    expect(summary[0].moTa).toContain('bạn có 6 việc quá hạn');
    expect(summary[0].duAnId).toBeNull();
    expect(summary[0].khoa).toContain('tom-tat');
    expect(summary[0].khoa).toContain('QUA_HAN');
    expect(six.some((item) => ids.includes(item.id))).toBe(false);

    const pileCtx = await loadUserContext(t.prisma, pile.id);
    await service.dispatchFor(pileCtx!, day('2026-06-18'));
    const piled = await t.prisma.reminderNotification.findMany({ where: { userId: pile.id, kind: 'CONG_VIEC' } });
    expect(piled).toHaveLength(1);
    expect(piled[0].projectId).toBeNull();
    expect(piled[0].key).toContain('tom-tat');
    await service.dispatchFor(pileCtx!, day('2026-06-18'));
    expect(await t.prisma.reminderNotification.count({ where: { userId: pile.id, kind: 'CONG_VIEC' } })).toBe(1);

    const pending = await call('post', assigner, '/cong-viec', { tieuDe: 'Việc chưa nhận giả lập', han: '2026-07-31', nguoiThucHienId: assignee.id }, 201);
    await t.prisma.workTask.update({ where: { id: pending.id as string }, data: { createdAt: new Date('2026-06-11T17:00:00.000Z') } });
    expect((await board(assignee, '2026-06-12')).some((item) => item.id === pending.id && item.khoa.includes(':chua-nhan'))).toBe(false);
    const waiting = (await board(assignee, '2026-06-15')).find((item) => item.id === pending.id);
    expect(waiting?.khoa).toContain(':chua-nhan');
    expect(waiting?.moTa).toContain('chưa nhận việc');
    expect((await board(assigner, '2026-06-15')).some((item) => item.id === pending.id && item.moTa.includes('chưa nhận việc'))).toBe(true);

    const extension = await call('post', assigner, '/cong-viec', { tieuDe: 'Việc xin gia hạn giả lập', han: '2026-06-30', nguoiThucHienId: assignee.id }, 201);
    await t.prisma.workTask.update({ where: { id: extension.id as string }, data: { status: 'DA_NHAN' } });
    await t.prisma.workTaskExtension.create({
      data: {
        taskId: extension.id as string,
        requestedDueAt: endOfVnDay('2026-07-15'),
        reason: 'Xin gia hạn giả lập',
        status: 'CHO_DUYET',
        requestedById: assignee.id,
        requestedAt: new Date('2026-06-01T01:00:00.000Z'),
      },
    });
    expect((await board(assigner, '2026-06-03')).some((item) => item.id === extension.id && item.khoa.includes(':gia-han'))).toBe(false);
    const extend = (await board(assigner, '2026-06-04')).find((item) => item.id === extension.id);
    expect(extend?.khoa).toContain(':gia-han');
    expect(extend?.moTa).toContain('chờ duyệt gia hạn');
    expect((await board(assignee, '2026-06-04')).some((item) => item.id === extension.id && item.khoa.includes(':gia-han'))).toBe(false);

    const result = await call('post', assigner, '/cong-viec', { tieuDe: 'Việc chờ duyệt kết quả giả lập', han: '2026-06-30', nguoiThucHienId: assignee.id }, 201);
    await t.prisma.workTask.update({
      where: { id: result.id as string },
      data: { status: 'CHO_DUYET_KET_QUA', reportedDoneAt: new Date('2026-06-01T01:00:00.000Z') },
    });
    expect((await board(assigner, '2026-06-04')).some((item) => item.id === result.id && item.khoa.includes(':ket-qua'))).toBe(false);
    const review = (await board(assigner, '2026-06-05')).find((item) => item.id === result.id);
    expect(review?.khoa).toContain(':ket-qua');
    expect(review?.moTa).toContain('chờ duyệt kết quả');
    expect((await board(assignee, '2026-06-05')).some((item) => item.id === result.id && item.khoa.includes(':ket-qua'))).toBe(false);

    const finished = await call('post', assigner, '/cong-viec', {
      tieuDe: 'Việc đã xong cho người theo dõi',
      han: '2026-06-20',
      nguoiThucHienId: assignee.id,
      theoDoi: [watcherDone.id],
    }, 201);
    await t.prisma.workTask.update({
      where: { id: finished.id as string },
      data: { status: 'HOAN_THANH', completedAt: new Date('2026-06-20T01:00:00.000Z') },
    });
    const done = (await board(watcherDone, '2026-06-20')).find((item) => item.id === finished.id);
    expect(done?.khoa).toContain(':xong');
    expect(done?.moTa).toContain('đã hoàn thành');
    await call('put', watcherDone, '/cau-hinh/nhac-cong-viec', { theoDoi: false }, 200);
    expect((await board(watcherDone, '2026-06-20')).some((item) => item.id === finished.id)).toBe(false);

    await call('put', watcher, '/cau-hinh/nhac-cong-viec', { theoDoi: false }, 200);
    expect((await board(watcher, '2026-06-18')).some((item) => item.id === milestoneId)).toBe(false);
    expect((await board(assignee, '2026-06-18')).some((item) => item.id === milestoneId && item.khoa.includes('QUA_HAN'))).toBe(true);
    expect((await board(assigner, '2026-06-18')).some((item) => item.id === milestoneId && item.khoa.includes('QUA_HAN'))).toBe(true);
  });

  it('kiểm thử 7: mẫu định kỳ sinh kỳ mới nhất, bỏ qua kỳ cũ, nghỉ việc và tắt mẫu', async () => {
    const selfBody = { tieuDe: uniq('Mau tu'), quyLuat: 'HANG_TUAN', thu: 1, hanSauNgay: 0, tuNgay: '2027-06-07', nguoiThucHienId: captain.id };
    const own = await call('post', captain, '/cong-viec/dinh-ky', selfBody, 201);
    expect((await call('post', captain, '/cong-viec/dinh-ky', { ...selfBody, tieuDe: uniq('Mau khac'), nguoiThucHienId: worker.id }, 403)).message).toBe('Chỉ người được lập mẫu cho người khác mới giao mẫu cho người khác.');
    expect((await call('post', captain, '/cong-viec/dinh-ky', { tieuDe: uniq('Thieu thu'), quyLuat: 'HANG_TUAN', hanSauNgay: 0, tuNgay: '2027-06-07', nguoiThucHienId: captain.id }, 400)).message).toBe('Việc hằng tuần phải chọn thứ từ 1 đến 7.');
    expect((await call('post', external, '/cong-viec/dinh-ky', selfBody, 403)).message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    expect((await call('get', external, '/viec-cua-toi', undefined, 403)).message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    expect((await call('get', worker, `/cong-viec/dinh-ky/${own.id as string}`, undefined, 404)).message).toBe('Không tìm thấy mẫu việc định kỳ.');
    expect((await call('get', captain, `/cong-viec/dinh-ky/${own.id as string}`, undefined, 200)).id).toBe(own.id);
    expect((await call('put', captain, `/cong-viec/dinh-ky/${own.id as string}`, { nguoiThucHienId: worker.id }, 403)).message).toBe('Chỉ người được lập mẫu cho người khác mới đổi người thực hiện.');
    expect((await call('post', planner, '/cong-viec/tien-trinh', { luc: '2026-06-15T01:00:00.000Z' }, 403)).message).toBe('Chỉ người xem việc toàn công ty chạy được tiến trình giao việc.');

    const weeklyTitle = uniq('Bao cao tuan');
    const weekly = (await call('post', planner, '/cong-viec/dinh-ky', {
      tieuDe: weeklyTitle,
      moTa: 'Mẫu tuần giả lập',
      nguoiThucHienId: worker.id,
      quyLuat: 'HANG_TUAN',
      thu: 1,
      hanSauNgay: 2,
      danhMuc: ['Gửi báo cáo'],
      tuNgay: '2026-05-04',
    }, 201)) as unknown as TemplateDetail;

    const quitTitle = uniq('Mau nghi viec');
    const quit = (await call('post', planner, '/cong-viec/dinh-ky', {
      tieuDe: quitTitle,
      nguoiThucHienId: quitter.id,
      quyLuat: 'HANG_TUAN',
      thu: 1,
      hanSauNgay: 0,
      tuNgay: '2026-05-04',
    }, 201)) as unknown as TemplateDetail;

    const offTitle = uniq('Mau da tat');
    const off = (await call('post', planner, '/cong-viec/dinh-ky', {
      tieuDe: offTitle,
      nguoiThucHienId: worker.id,
      quyLuat: 'HANG_TUAN',
      thu: 1,
      hanSauNgay: 0,
      tuNgay: '2026-05-04',
      dangBat: false,
    }, 201)) as unknown as TemplateDetail;

    const run = (luc: string) => call('post', admin, '/cong-viec/tien-trinh', { luc }, 201);

    await run('2026-05-25T01:00:00.000Z');
    const first = (await call('get', planner, `/cong-viec/dinh-ky/${weekly.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(first.viecDaSinh.map((row) => row.ngaySinh)).toEqual(['2026-05-25']);
    expect(first.kyBoQua.map((row) => row.ngay)).toEqual(['2026-05-04', '2026-05-11', '2026-05-18']);
    expect(first.kyBoQua.every((row) => row.lyDo.includes('Bỏ qua'))).toBe(true);
    const task = (await call('get', planner, `/cong-viec/${first.viecDaSinh[0].id}`, undefined, 200)) as unknown as WorkDetail;
    expect(task.trangThai).toBe('CHO_NHAN');
    expect(task.nguon).toBe('DINH_KY');
    expect(task.donViId).toBe(unitId);
    expect(task.hanHieuLuc).toBe(endOfVnDay('2026-05-27').toISOString());
    expect(task.danhMuc.map((item) => item.noiDung)).toEqual(['Gửi báo cáo']);
    expect(task.suKien.some((event) => event.noiDung?.includes('Sinh từ mẫu việc định kỳ.'))).toBe(true);

    await run('2026-05-25T01:00:00.000Z');
    const again = (await call('get', planner, `/cong-viec/dinh-ky/${weekly.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(again.viecDaSinh).toHaveLength(1);
    expect(again.kyBoQua).toHaveLength(3);

    await run('2026-06-01T01:00:00.000Z');
    const second = (await call('get', planner, `/cong-viec/dinh-ky/${weekly.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(second.viecDaSinh.map((row) => row.ngaySinh)).toEqual(['2026-05-25', '2026-06-01']);
    expect(second.kyBoQua).toHaveLength(3);

    const daily = (await call('post', planner, '/cong-viec/dinh-ky', {
      tieuDe: uniq('Viec ngay'),
      nguoiThucHienId: worker.id,
      quyLuat: 'HANG_NGAY_LAM_VIEC',
      hanSauNgay: 0,
      tuNgay: '2026-06-01',
    }, 201)) as unknown as TemplateDetail;

    await run('2026-06-15T01:00:00.000Z');
    const born = (await call('get', planner, `/cong-viec/dinh-ky/${daily.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(born.viecDaSinh.map((row) => row.ngaySinh)).toEqual(['2026-06-15']);
    expect(born.kyBoQua).toHaveLength(10);
    expect(born.viecDaSinh[0].han).toBe(endOfVnDay('2026-06-15').toISOString());
    await run('2026-06-15T01:00:00.000Z');
    const held = (await call('get', planner, `/cong-viec/dinh-ky/${daily.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(held.viecDaSinh).toHaveLength(1);
    expect(held.kyBoQua).toHaveLength(10);

    const quitDetail = (await call('get', planner, `/cong-viec/dinh-ky/${quit.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(quitDetail.viecDaSinh).toHaveLength(0);
    expect(quitDetail.kyBoQua).toHaveLength(0);
    const offDetail = (await call('get', planner, `/cong-viec/dinh-ky/${off.id}`, undefined, 200)) as unknown as TemplateDetail;
    expect(offDetail.viecDaSinh).toHaveLength(0);

    const notes = await board(planner, '2026-06-15');
    const quitNote = notes.find((item) => item.moTa.includes(quitTitle));
    expect(quitNote?.moTa).toContain('nghỉ việc');
    expect(quitNote?.khoa).toContain(':mau:');
    const offNote = notes.find((item) => item.moTa.includes(offTitle));
    expect(offNote?.moTa).toContain('đã tắt');
    expect(offNote?.khoa).toContain(':mau:');
  });

  it('kiểm thử 9: Việc của tôi gộp nguồn đã có, lọc dự án và mức gấp, nguồn lỗi không làm mất mục khác', async () => {
    const homNay = today();
    const iso = homNay.toISOString().slice(0, 10);
    const issue = await t.prisma.siteIssue.create({
      data: {
        projectId: projectA,
        seq: 1,
        number: uniq('TT'),
        kind: 'AN_TOAN',
        severity: 'NHE',
        title: 'Tồn tại đã sửa chờ đóng',
        location: 'Mố M1',
        responsibleName: 'Tổ giả lập',
        dueDate: new Date(homNay.getTime() - 10 * 86_400_000),
        status: 'DA_SUA',
        createdById: engineer.id,
      },
    });
    const diary = await t.prisma.siteDiary.create({
      data: { projectId: projectA, date: homNay, shift: 'CA_NGAY', authorId: engineer.id, status: 'CHO_XAC_NHAN', syncKey: uniq('nk'), round: 1 },
    });
    const partyA = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập', roles: ['CHU_DAU_TU'] } });
    const partyB = await t.prisma.partner.create({ data: { code: uniq('NT'), name: 'Nhà thầu giả lập', roles: ['THAU_PHU'], isInternal: true } });
    const contractA = await t.prisma.contract.create({
      data: { projectId: projectA, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: homNay, partyAId: partyA.id, partyBId: partyB.id, value: 0n },
    });
    const payment = await t.prisma.paymentPeriod.create({
      data: {
        projectId: projectA,
        contractId: contractA.id,
        periodNo: 1,
        fromDate: homNay,
        toDate: new Date(homNay.getTime() + 30 * 86_400_000),
        status: 'CHO_DUYET',
        createdById: engineer.id,
        submittedById: engineer.id,
      },
    });
    const contractB = await t.prisma.contract.create({
      data: { projectId: projectB, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: homNay, partyAId: partyA.id, partyBId: partyB.id, value: 0n },
    });
    const hiddenPayment = await t.prisma.paymentPeriod.create({
      data: {
        projectId: projectB,
        contractId: contractB.id,
        periodNo: 1,
        fromDate: homNay,
        toDate: new Date(homNay.getTime() + 20 * 86_400_000),
        status: 'CHO_DUYET',
        createdById: engineer.id,
        submittedById: engineer.id,
      },
    });
    const work = await call('post', engineer, '/cong-viec', {
      tieuDe: 'Việc cần chỉ huy nhận',
      han: iso,
      nguoiThucHienId: leader.id,
      duAnId: projectA,
    }, 201);
    expect(work.trangThai).toBe('CHO_NHAN');
    const loose = await call('post', leader, '/cong-viec', { tieuDe: 'Việc không thuộc dự án', han: '2027-12-31', nguoiThucHienId: leader.id }, 201);
    expect(loose.trangThai).toBe('DA_NHAN');
    expect(loose.duAnId).toBeNull();

    const code = uniq('nguon-loi');
    registerTaskSource({ code, label: 'Nguồn giả lập lỗi', pendingFor: async () => { throw new Error('LOI_NOI_BO_KHONG_LO'); } });
    try {
      const body = await inbox(leader);
      const index = (id: string) => body.muc.findIndex((item) => item.doiTuongId === id);
      expect(index(issue.id)).toBeGreaterThanOrEqual(0);
      expect(index(issue.id)).toBeLessThan(index(work.id as string));
      expect(index(work.id as string)).toBeLessThan(index(payment.id));
      expect(index(payment.id)).toBeLessThan(index(diary.id));
      expect(body.so).toBe(2);
      expect(body.kpi).toEqual({ quaHan: 1, denHanHomNay: 1, choToiNhan: 1, choToiDuyet: 3 });
      expect(body.muc.find((item) => item.doiTuongId === issue.id)).toMatchObject({
        mucGap: 'QUA_HAN',
        nhom: 'TOI_DUYET',
        duongDan: `du-an/${projectA}/hien-truong/ton-tai/${issue.id}`,
      });
      expect(body.muc.find((item) => item.doiTuongId === work.id)).toMatchObject({
        maNguon: 'CONG_VIEC',
        mucGap: 'DEN_HAN',
        nhom: 'TOI_LAM',
        duongDan: `cong-viec/${work.id as string}`,
      });
      expect(body.muc.find((item) => item.doiTuongId === payment.id)).toMatchObject({
        mucGap: 'BINH_THUONG',
        nhom: 'TOI_DUYET',
        tieuDe: 'Kỳ thanh toán số 1',
        duongDan: `thanh-toan/${payment.id}`,
      });
      expect(body.muc.find((item) => item.doiTuongId === diary.id)).toMatchObject({ han: null, nhom: 'TOI_DUYET', duongDan: `nhat-ky/${diary.id}` });
      expect(body.muc.some((item) => item.doiTuongId === loose.id && item.duAnId === null)).toBe(true);
      expect(body.muc.some((item) => item.doiTuongId === hiddenPayment.id)).toBe(false);
      expect(body.loiNguon).toContainEqual({ ma: code, ten: 'Nguồn giả lập lỗi', ghiChu: 'Không tải được mục của Nguồn giả lập lỗi.' });
      expect(JSON.stringify(body)).not.toContain('LOI_NOI_BO_KHONG_LO');

      const selected = await inbox(leader, `?duAnId=${projectA}`);
      expect(selected.muc.some((item) => item.doiTuongId === loose.id)).toBe(false);
      expect(selected.muc.some((item) => item.doiTuongId === work.id)).toBe(true);
      const lateOnly = await inbox(leader, '?mucGap=QUA_HAN');
      expect(lateOnly.muc.some((item) => item.doiTuongId === issue.id)).toBe(true);
      expect(lateOnly.muc.some((item) => item.doiTuongId === work.id)).toBe(false);
      expect((await call('get', leader, `/viec-cua-toi?duAnId=${projectB}`, undefined, 404)).message).toBe('Không tìm thấy dự án.');

      const byEngineer = await inbox(engineer);
      expect(byEngineer.muc.find((item) => item.doiTuongId === work.id)?.nhom).toBe('TOI_GIAO');
      expect(byEngineer.muc.some((item) => item.doiTuongId === payment.id || item.doiTuongId === diary.id || item.doiTuongId === issue.id)).toBe(false);
      for (const user of [foreman, neighbor]) {
        const other = await inbox(user);
        expect(other.muc.some((item) => [issue.id, diary.id, payment.id, work.id as string, loose.id as string].includes(item.doiTuongId))).toBe(false);
      }
    } finally {
      unregisterTaskSource(code);
    }
  });
});
