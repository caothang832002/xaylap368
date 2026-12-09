// Đường găng (CPM), đề xuất dời việc kế tiếp, nhìn trước, nhập .xer. Tệp .mpp bị từ chối.
// PL-27: đề xuất chỉ cảnh báo mốc hợp đồng, không tự đổi ngày việc sau.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG } from '../../app/server/src/schedule/schedule-calc.js';
import { computeCpm, proposeSuccessorShifts, tasksInWindow } from '../../app/server/src/schedule/schedule-cpm.js';
import { looksLikeMpp, MPP_REFUSAL, parseXer } from '../../app/server/src/schedule/xer-parser.js';
import { ScheduleFileError } from '../../app/server/src/schedule/schedule-import-files.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const calendar = calendarOf(DEFAULT_SCHEDULE_CONFIG);

describe('CPM và tệp .xer (hàm thuần)', () => {
  it('chuỗi FS khít thì cả chuỗi là đường găng; việc có chỗ trống thì không', () => {
    const tasks = [
      { id: 'a', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-03') },
      { id: 'b', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-04'), plannedEnd: day('2026-11-04') },
      { id: 'c', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') },
    ];
    const links = [{ predecessorId: 'a', successorId: 'b', kind: 'FS' as const, lagDays: 0 }];
    const cpm = computeCpm(calendar, tasks, links);
    expect(cpm.cycle).toBe(false);
    expect(cpm.byId.get('a')?.critical).toBe(false);
    expect(cpm.byId.get('b')?.critical).toBe(false);
    expect(cpm.byId.get('c')?.critical).toBe(true);
    expect(cpm.byId.get('c')?.totalFloatDays).toBe(0);

    const tight = computeCpm(calendar, tasks.filter((t) => t.id !== 'c'), links);
    expect(tight.byId.get('a')?.critical).toBe(true);
    expect(tight.byId.get('b')?.critical).toBe(true);
    expect(tight.byId.get('b')?.totalFloatDays).toBe(0);
  });

  it('việc tóm tắt găng khi có việc con găng; vòng phụ thuộc không kết luận đường găng', () => {
    const tasks = [
      { id: 's', kind: 'TOM_TAT' as const, parentId: null, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-04') },
      { id: 'a', kind: 'CONG_VIEC' as const, parentId: 's', plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-03') },
      { id: 'b', kind: 'CONG_VIEC' as const, parentId: 's', plannedStart: day('2026-11-04'), plannedEnd: day('2026-11-04') },
    ];
    const links = [{ predecessorId: 'a', successorId: 'b', kind: 'FS' as const, lagDays: 0 }];
    const cpm = computeCpm(calendar, tasks, links);
    expect(cpm.byId.get('s')?.critical).toBe(true);
    const loop = computeCpm(calendar, tasks, [
      ...links,
      { predecessorId: 'b', successorId: 'a', kind: 'FS', lagDays: 0 },
    ]);
    expect(loop.cycle).toBe(true);
    expect(loop.criticalIds).toEqual([]);
  });

  it('sửa việc trước chỉ đề xuất dời việc sau muộn hơn, không kéo sớm', () => {
    const tasks = [
      { id: 'a', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') },
      { id: 'b', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-04'), plannedEnd: day('2026-11-04') },
      { id: 'c', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-20'), plannedEnd: day('2026-11-20') },
    ];
    const links = [
      { predecessorId: 'a', successorId: 'b', kind: 'FS' as const, lagDays: 0 },
      { predecessorId: 'b', successorId: 'c', kind: 'FS' as const, lagDays: 0 },
    ];
    const shifted = proposeSuccessorShifts(calendar, tasks, links, 'a');
    expect(shifted.cycle).toBe(false);
    expect(shifted.lines.map((l) => l.taskId)).toEqual(['b']);
    expect(shifted.lines[0].startAfter.toISOString().slice(0, 10)).toBe('2026-11-09');
    const early = proposeSuccessorShifts(
      calendar,
      [
        { id: 'a', kind: 'CONG_VIEC', plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-02') },
        { id: 'b', kind: 'CONG_VIEC', plannedStart: day('2026-11-09'), plannedEnd: day('2026-11-09') },
      ],
      [{ predecessorId: 'a', successorId: 'b', kind: 'FS', lagDays: 0 }],
      'a',
    );
    expect(early.lines).toEqual([]);
  });

  it('việc nằm trọn một ngày nghỉ có dự phòng 0', () => {
    const tasks = [{ id: 'a', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-08'), plannedEnd: day('2026-11-08') }];
    const cpm = computeCpm(calendar, tasks, []);
    expect(cpm.byId.get('a')?.totalFloatDays).toBe(0);
    expect(cpm.byId.get('a')?.critical).toBe(true);
  });

  it('liên kết SS không làm việc quyết định ngày kết thúc rơi khỏi đường găng', () => {
    const tasks = [
      { id: 'a', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') },
      { id: 'b', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-02') },
    ];
    const cpm = computeCpm(calendar, tasks, [{ predecessorId: 'a', successorId: 'b', kind: 'SS', lagDays: 0 }]);
    const a = cpm.byId.get('a')!;
    expect(a.critical).toBe(true);
    expect(a.lateFinish.getTime()).toBeLessThanOrEqual(a.earlyFinish.getTime());
  });

  it('đề xuất dời không kéo việc của một chuỗi khác dù chuỗi đó đang vi phạm', () => {
    const tasks = [
      { id: 'a', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') },
      { id: 'b', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-04'), plannedEnd: day('2026-11-04') },
      { id: 'x', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-07') },
      { id: 'y', kind: 'CONG_VIEC' as const, plannedStart: day('2026-11-04'), plannedEnd: day('2026-11-04') },
    ];
    const links = [
      { predecessorId: 'a', successorId: 'b', kind: 'FS' as const, lagDays: 0 },
      { predecessorId: 'x', successorId: 'y', kind: 'FS' as const, lagDays: 0 },
    ];
    const shifted = proposeSuccessorShifts(calendar, tasks, links, 'a');
    expect(shifted.lines.map((l) => l.taskId)).toEqual(['b']);
  });

  it('nhìn trước chỉ lấy việc giao với khoảng ngày', () => {
    const tasks = [
      { plannedStart: day('2026-11-02'), plannedEnd: day('2026-11-04') },
      { plannedStart: day('2026-12-01'), plannedEnd: day('2026-12-02') },
    ];
    expect(tasksInWindow(tasks, day('2026-11-02'), day('2026-11-22'))).toHaveLength(1);
  });

  it('đọc .xer: cây WBS, việc, mốc, phụ thuộc FS; tệp .mpp bị từ chối', () => {
    const xer = [
      'ERMHDR\t8.0',
      '%T\tCALENDAR',
      '%F\tclndr_id\tday_hr_cnt',
      '%R\t1\t8',
      '%T\tPROJWBS',
      '%F\twbs_id\tparent_wbs_id\twbs_short_name\twbs_name\tproj_node_flag',
      '%R\t10\t\tCT\tCong trinh\tY',
      '%R\t11\t10\tHM1\tHang muc\tN',
      '%T\tTASK',
      '%F\ttask_id\ttask_code\ttask_name\twbs_id\ttask_type\ttarget_start_date\ttarget_end_date\tphys_complete_pct\ttotal_float_hr_cnt',
      '%R\t100\tA1\tDao dat\t11\tTT_Task\t2026-11-02 08:00\t2026-11-03 17:00\t0\t0',
      '%R\t101\tA2\tDo be tong\t11\tTT_Task\t2026-11-04 08:00\t2026-11-04 17:00\t0\t16',
      '%R\t102\tM1\tMoc xong\t11\tTT_Mile\t2026-11-05 08:00\t\t100\t0',
      '%T\tTASKPRED',
      '%F\ttask_id\tpred_task_id\tpred_type\tlag_hr_cnt',
      '%R\t101\t100\tPR_FS\t0',
      '%R\t102\t101\tPR_FS\t8',
      '%E',
    ].join('\n');
    const parsed = parseXer(Buffer.from(xer, 'utf8'));
    expect(parsed.errors).toEqual([]);
    expect(parsed.kind).toBe('XER');
    const names = parsed.tasks.map((t) => t.name);
    expect(names).toEqual(['Cong trinh', 'Hang muc', 'Dao dat', 'Do be tong', 'Moc xong']);
    const pour = parsed.tasks.find((t) => t.uid === '101')!;
    expect(pour.links).toEqual([{ ref: '100', kind: 'FS', lagDays: 0 }]);
    expect(pour.critical).toBe(false);
    const milestone = parsed.tasks.find((t) => t.uid === '102')!;
    expect(milestone.milestone).toBe(true);
    expect(milestone.links[0]).toMatchObject({ ref: '101', kind: 'FS', lagDays: 1 });
    const mpp = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(looksLikeMpp(mpp)).toBe(true);
    expect(() => parseXer(mpp)).toThrow(ScheduleFileError);
    expect(() => parseXer(mpp)).toThrow(MPP_REFUSAL);
  });

  it('cây WBS vòng không làm tràn ngăn xếp; việc không khớp WBS vẫn được đọc', () => {
    const xer = [
      'ERMHDR\t8.0',
      '%T\tPROJWBS',
      '%F\twbs_id\tparent_wbs_id\twbs_short_name\twbs_name',
      '%R\t1\t2\tA\tNhanh A',
      '%R\t2\t1\tB\tNhanh B',
      '%T\tTASK',
      '%F\ttask_id\ttask_code\ttask_name\twbs_id\ttask_type\ttarget_start_date\ttarget_end_date',
      '%R\t10\tT1\tViec trong vong\t1\tTT_Task\t2026-11-02 08:00\t2026-11-03 17:00',
      '%R\t11\tT2\tViec le\t\tTT_Task\t2026-11-04 08:00\t2026-11-04 17:00',
      '%E',
    ].join('\n');
    const parsed = parseXer(Buffer.from(xer, 'utf8'));
    expect(parsed.errors).toEqual([]);
    expect(parsed.tasks.map((t) => t.name)).toContain('Viec le');
    expect(parsed.tasks.map((t) => t.name)).toContain('Viec trong vong');
    expect(parsed.warnings.some((w) => w.includes('vòng'))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes('không khớp mã WBS'))).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('CPM, đề xuất dời, nhìn trước, .xer (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let director: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập CPM');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }], [{ projectId, permission: 'TIEN_DO_DUYET' }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
  });
  afterAll(async () => {
    await t?.close();
  });

  it('sửa việc lập đề xuất, người đề xuất không tự duyệt, người duyệt mới dời việc sau; .mpp bị từ chối; .xer nhập được', async () => {
    const schedule = (await api(t.app, chief).post(`/du-an/${projectId}/tien-do`, { ten: 'Tiến độ CPM' }).expect(201)).body as { id: string };
    const a = (await api(t.app, chief).post(`/tien-do/${schedule.id}/cong-viec`, { ten: 'Đào', batDau: '2026-11-02', ketThuc: '2026-11-03' }).expect(201)).body as { id: string };
    const b = (await api(t.app, chief).post(`/tien-do/${schedule.id}/cong-viec`, { ten: 'Đổ', batDau: '2026-11-04', ketThuc: '2026-11-04' }).expect(201)).body as { id: string };
    await api(t.app, chief).post(`/tien-do/${schedule.id}/phu-thuoc`, { viecTruocId: a.id, viecSauId: b.id, kieu: 'FS', doTre: 0 }).expect(201);

    const path = await api(t.app, chief).get(`/tien-do/${schedule.id}/duong-gang`).expect(200);
    const gang = path.body.congViec as { id: string; gangTinh: boolean }[];
    expect(gang.find((row) => row.id === a.id)?.gangTinh).toBe(true);
    expect(gang.find((row) => row.id === b.id)?.gangTinh).toBe(true);

    const ahead = await api(t.app, chief).get(`/tien-do/${schedule.id}/nhin-truoc?soTuan=2&ngay=2026-11-02`).expect(200);
    expect(ahead.body.congViec.map((row: { id: string }) => row.id).sort()).toEqual([a.id, b.id].sort());

    const saved = await api(t.app, chief).put(`/cong-viec-tien-do/${a.id}`, { ten: 'Đào', batDau: '2026-11-02', ketThuc: '2026-11-07', lyDo: 'Mưa giả lập' }).expect(200);
    expect(saved.body.deXuatDich.soViec).toBe(1);
    const before = await api(t.app, chief).get(`/tien-do/${schedule.id}`).expect(200);
    expect(String(before.body.congViec.find((row: { id: string }) => row.id === b.id).batDau)).toContain('2026-11-04');

    await api(t.app, chief).post(`/de-xuat-dich-tien-do/${saved.body.deXuatDich.id}/duyet`, {}).expect(409);
    await api(t.app, director).post(`/de-xuat-dich-tien-do/${saved.body.deXuatDich.id}/duyet`, { ghiChu: 'Chấp thuận dời vì mưa' }).expect(200);
    const after = await api(t.app, chief).get(`/tien-do/${schedule.id}`).expect(200);
    expect(String(after.body.congViec.find((row: { id: string }) => row.id === b.id).batDau)).toContain('2026-11-09');

    const mpp = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    const refused = await api(t.app, chief).upload(`/tien-do/${schedule.id}/nhap-tep/doc-thu`, mpp, 'ke-hoach.mpp');
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('XML');

    const xer = Buffer.from([
      'ERMHDR\t8.0',
      '%T\tTASK',
      '%F\ttask_id\ttask_code\ttask_name\ttask_type\ttarget_start_date\ttarget_end_date',
      '%R\t900\tX1\tViec xer\tTT_Task\t2026-11-10 08:00\t2026-11-11 17:00',
      '%E',
    ].join('\n'), 'utf8');
    const preview = await api(t.app, chief).upload(`/tien-do/${schedule.id}/nhap-tep/doc-thu`, xer, 'tien-do.xer');
    expect(preview.status, JSON.stringify(preview.body)).toBe(201);
    expect(preview.body.loai).toBe('XER');
    expect(preview.body.soViecTrongTep).toBeGreaterThan(0);
  });
});
