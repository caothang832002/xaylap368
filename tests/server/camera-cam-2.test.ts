// CAM-2 (docs/75): báo vượt cấp khi không ai bấm "Đã nhận" thông báo ngay của camera. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CameraConfigInput, DEFAULT_CAMERA_CONFIG, type CameraConfig } from '../../app/server/src/camera/camera-config.js';
import { escalationMinutes, escalationNoticeKey, escalationText, openEscalation, runCameraEscalations } from '../../app/server/src/camera/camera-escalation.js';
import { transferSafetyEvents } from '../../app/server/src/camera/camera-safety.js';
import type { Notifier, ReminderMessage } from '../../app/server/src/reminders/notifier.js';
import { reminderOutbound } from '../../app/server/src/reminders/outbound-channels.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('CAM-2: hàm thuần', () => {
  it('CAM-2: số phút và chuỗi bậc là cấu hình; mặc định 5 phút khói lửa mức CAO, 15 phút loại khác, giám đốc dự án rồi ban giám đốc', () => {
    expect(DEFAULT_CAMERA_CONFIG.vuotCap).toEqual({ bat: true, phut: { KHOI_LUA_CAO: 5, MAC_DINH: 15 }, bac: [['GIAM_DOC_DU_AN'], ['BAN_GIAM_DOC']] });
    expect(escalationMinutes(DEFAULT_CAMERA_CONFIG, 'KHOI_LUA', 'CAO')).toBe(5);
    expect(escalationMinutes(DEFAULT_CAMERA_CONFIG, 'KHOI_LUA', 'TRUNG_BINH')).toBe(15);
    expect(escalationMinutes(DEFAULT_CAMERA_CONFIG, 'VAO_VUNG_CAM', null)).toBe(15);
    const custom = { ...DEFAULT_CAMERA_CONFIG, vuotCap: { bat: true, phut: { KHOI_LUA_CAO: 2, MAC_DINH: 7 }, bac: [['CHI_HUY_TRUONG']] } };
    expect(escalationMinutes(custom, 'NGUOI_NGOAI_GIO', null)).toBe(7);
  });

  it('CAM-2: tối đa 2 bậc, bậc không rỗng; cấu hình cũ không có vuotCap thì lấy mặc định', () => {
    const base = structuredClone(DEFAULT_CAMERA_CONFIG) as Partial<CameraConfig>;
    expect(CameraConfigInput.safeParse({ ...base, vuotCap: { ...DEFAULT_CAMERA_CONFIG.vuotCap, bac: [['A_B'], ['C_D'], ['E_F']] } }).success).toBe(false);
    expect(CameraConfigInput.safeParse({ ...base, vuotCap: { ...DEFAULT_CAMERA_CONFIG.vuotCap, bac: [[]] } }).success).toBe(false);
    expect(CameraConfigInput.safeParse({ ...base, vuotCap: { ...DEFAULT_CAMERA_CONFIG.vuotCap, phut: { KHOI_LUA_CAO: 0, MAC_DINH: 15 } } }).success).toBe(false);
    delete base.vuotCap;
    const parsed = CameraConfigInput.parse(base);
    expect(parsed.vuotCap).toEqual(DEFAULT_CAMERA_CONFIG.vuotCap);
  });

  it('CAM-2: nội dung vượt cấp nói rõ số phút, nhắc lại nội dung gốc; thư ngoài ứng dụng của camera không có "hạn"', () => {
    expect(escalationText('Camera báo vào vùng cấm ở dự án DA-01.', 1, 15)).toBe('Báo vượt cấp (bậc 1): sau 15 phút chưa ai bấm "Đã nhận". Camera báo vào vùng cấm ở dự án DA-01.');
    const out = reminderOutbound({ nguoiNhanId: 'x', nguoiNhan: 'Người giả lập', khoa: 'CAMERA:VUOT_CAP:e:1', loai: 'CAMERA', doiTuongId: 'e', duAnId: 'p', noiDung: 'Nội dung', hetHan: new Date(), muc: { kind: 'QUA_HAN', daysLeft: 0 } });
    expect(out.subject).toBe('Cảnh báo camera Xây lắp 368: Nội dung');
    expect(out.text).toContain('Đã nhận');
    expect(out.text).not.toMatch(/quá hạn|Hạn:/);
  });
});

describe.skipIf(!hasDatabase)('CAM-2: báo vượt cấp (PostgreSQL)', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let analyzerId: string;
  let cam: { id: string; code: string };
  let banned: { zoneKey: string; version: number };
  let chief: TestUser;
  let officer: TestUser;
  let director: TestUser;
  let directorB: TestUser;
  let board: TestUser;
  let engineer: TestUser;
  let chiefB: TestUser;
  const config: CameraConfig = structuredClone(DEFAULT_CAMERA_CONFIG);

  async function bannedEvent(startedAt = new Date(Date.now() - HOUR)) {
    return ctx.prisma.cameraEvent.create({
      data: {
        eventKey: uniq('ev'), analyzerId, cameraId: cam.id, projectId: projectA, kind: 'VAO_VUNG_CAM', startedAt, endedAt: startedAt, sentAt: startedAt,
        zoneKey: banned.zoneKey, zoneVersion: banned.version, data: { soNguoi: 1 }, confidenceBp: 9000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', source: 'GIA_LAP', status: 'MOI',
      } as never,
    });
  }
  const escalationOf = (eventId: string) => ctx.prisma.cameraEscalation.findUnique({ where: { eventId }, include: { steps: { orderBy: { level: 'asc' } } } });
  const noticeUsers = async (key: string) => (await ctx.prisma.reminderNotification.findMany({ where: { key } })).map((n) => n.userId).sort();
  const run = (at: Date, cfg: CameraConfig = config, notifiers: Notifier[] = []) => runCameraEscalations(ctx.prisma, cfg, at, notifiers);

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án báo vượt cấp A (giả lập)');
    projectB = await createProject(ctx.prisma, 'Dự án báo vượt cấp B (giả lập)');
    const analyzer = await ctx.prisma.cameraAnalyzer.create({
      data: { code: uniq('MPT'), name: 'Máy giả lập CAM-2', keyHash: 'khong-dung', keyPrefix: 'gialap02', capabilities: { moHinh: [{ ten: 'mo-hinh-gia-lap', phienBan: '1.0', giayPhep: 'Apache-2.0' }] } },
    });
    analyzerId = analyzer.id;
    const camera = await ctx.prisma.camera.create({
      data: { code: uniq('CAM'), name: 'Camera mép hố móng (giả lập)', analyzerId, channelNo: 1, purposes: ['AN_TOAN'], periods: { create: [{ projectId: projectA, fromDate: new Date('2020-01-01') }] } },
    });
    cam = { id: camera.id, code: camera.code };
    const zone = await ctx.prisma.cameraZone.create({ data: { zoneKey: randomUUID(), version: 1, cameraId: cam.id, name: 'Mép hố móng', kind: 'VUNG_CAM', geometry: { diem: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } });
    banned = { zoneKey: zone.zoneKey, version: zone.version };
    chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    officer = await createUser(ctx.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: projectA }]);
    director = await createUser(ctx.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    directorB = await createUser(ctx.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectB }]);
    board = await createUser(ctx.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    engineer = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    chiefB = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('CAM-2: chưa ai nhận thì sau 15 phút gửi giám đốc dự án, sau 15 phút nữa gửi ban giám đốc; tối đa 2 bậc; gọi lại không gửi trùng bậc', async () => {
    const e = await bannedEvent();
    const t0 = new Date();
    await transferSafetyEvents(ctx.prisma, config, t0, [cam.id]);
    const esc0 = (await escalationOf(e.id))!;
    expect(esc0).toMatchObject({ projectId: projectA, kind: 'VAO_VUNG_CAM', level: 0, acknowledgedAt: null, closedAt: null });
    expect(esc0.steps.map((s) => s.level)).toEqual([0]);
    expect([...esc0.steps[0]!.recipientIds].sort()).toEqual([chief.id, officer.id].sort());

    await run(new Date(t0.getTime() + 14 * MIN));
    expect((await escalationOf(e.id))!.level).toBe(0);

    const t1 = new Date(t0.getTime() + 15 * MIN);
    await run(t1);
    await run(t1);
    const esc1 = (await escalationOf(e.id))!;
    expect(esc1.level).toBe(1);
    expect(esc1.steps.map((s) => s.level)).toEqual([0, 1]);
    // Giám đốc dự án của dự án này (và người giữ vai trò đó toàn công ty), không phải giám đốc dự án khác.
    const level1 = await noticeUsers(escalationNoticeKey(e.id, 1));
    expect(level1).toContain(director.id);
    expect(level1).not.toContain(directorB.id);
    expect(level1).not.toContain(chief.id);
    const note = await ctx.prisma.reminderNotification.findFirstOrThrow({ where: { key: escalationNoticeKey(e.id, 1) } });
    expect(note).toMatchObject({ kind: 'CAMERA', entityId: e.id, projectId: projectA, milestone: 1 });
    expect(note.message).toMatch(/^Báo vượt cấp \(bậc 1\): sau 15 phút/);
    expect(note.message).toContain(cam.code);

    // Bậc 2 tính từ lần gửi bậc 1, không từ thông báo đầu.
    await run(new Date(t1.getTime() + 14 * MIN));
    expect((await escalationOf(e.id))!.level).toBe(1);
    const t2 = new Date(t1.getTime() + 15 * MIN);
    await run(t2);
    const esc2 = (await escalationOf(e.id))!;
    expect(esc2.level).toBe(2);
    const level2 = await noticeUsers(escalationNoticeKey(e.id, 2));
    expect(level2).toContain(board.id);
    expect(level2).not.toContain(director.id);
    expect(level2).not.toContain(directorB.id);
    expect(level2).not.toContain(engineer.id);

    // Hết bậc: không gửi thêm.
    await run(new Date(t2.getTime() + 2 * HOUR));
    expect((await escalationOf(e.id))!.steps.length).toBe(3);
    expect(await ctx.prisma.reminderNotification.count({ where: { entityId: e.id, key: { startsWith: 'CAMERA:VUOT_CAP:' } } })).toBe(level1.length + level2.length);
  });

  it('CAM-2: người được gửi bấm "Đã nhận" thì dừng chuỗi và ghi vết; người không được gửi bị chặn; xem vết theo quyền', async () => {
    const e = await bannedEvent(new Date(Date.now() - 2 * HOUR));
    const t0 = new Date();
    await transferSafetyEvents(ctx.prisma, config, t0, [cam.id]);
    await api(ctx.app, engineer).post(`/camera/vuot-cap/${e.id}/da-nhan`, {}).expect(403);
    await api(ctx.app, director).post(`/camera/vuot-cap/${e.id}/da-nhan`, {}).expect(403);
    await api(ctx.app, chief).post(`/camera/vuot-cap/${randomUUID()}/da-nhan`, {}).expect(404);
    const ack = await api(ctx.app, chief).post(`/camera/vuot-cap/${e.id}/da-nhan`, { ghiChu: 'Đã gọi tổ trưởng ra rào lại (giả lập)' }).expect(201);
    expect(ack.body).toMatchObject({ daNhan: true, moi: true, nguoiNhan: 'Người dùng giả lập', ghiChu: 'Đã gọi tổ trưởng ra rào lại (giả lập)', lyDoDung: 'DA_NHAN', bacHienTai: 0 });
    // Thông báo camera của chính người bấm được đánh dấu đã xem; của người khác thì không.
    const notes = await ctx.prisma.reminderNotification.findMany({ where: { key: `CAMERA:CANH_BAO_NGAY:${e.id}` } });
    expect(notes.find((n) => n.userId === chief.id)!.readAt).not.toBeNull();
    expect(notes.find((n) => n.userId === officer.id)!.readAt).toBeNull();

    await run(new Date(t0.getTime() + HOUR));
    const esc = (await escalationOf(e.id))!;
    expect(esc.level).toBe(0);
    expect(esc).toMatchObject({ acknowledgedById: chief.id, closedReason: 'DA_NHAN' });
    expect(await ctx.prisma.reminderNotification.count({ where: { entityId: e.id, key: { startsWith: 'CAMERA:VUOT_CAP:' } } })).toBe(0);

    // Người thứ hai bấm sau: không ghi đè, trả người đã nhận trước.
    const again = await api(ctx.app, officer).post(`/camera/vuot-cap/${e.id}/da-nhan`, {}).expect(201);
    expect(again.body).toMatchObject({ moi: false, daNhan: true });
    expect((await escalationOf(e.id))!.acknowledgedById).toBe(chief.id);

    const view = await api(ctx.app, engineer).get(`/camera/vuot-cap/${e.id}`).expect(200);
    expect(view.body.cacBac).toEqual([{ bac: 0, guiLuc: expect.any(String), soNguoiNhan: 2 }]);
    await api(ctx.app, chiefB).get(`/camera/vuot-cap/${e.id}`).expect(403);
  });

  it('CAM-2: người nhận bậc vượt cấp cũng bấm "Đã nhận" được; quan sát đã xử lý ở M23 thì dừng chuỗi', async () => {
    const e = await bannedEvent(new Date(Date.now() - 3 * HOUR));
    const t0 = new Date();
    await transferSafetyEvents(ctx.prisma, config, t0, [cam.id]);
    await run(new Date(t0.getTime() + 15 * MIN));
    await api(ctx.app, director).post(`/camera/vuot-cap/${e.id}/da-nhan`, {}).expect(201);
    expect((await escalationOf(e.id))!).toMatchObject({ level: 1, acknowledgedById: director.id });

    const f = await bannedEvent(new Date(Date.now() - 4 * HOUR));
    await transferSafetyEvents(ctx.prisma, config, t0, [cam.id]);
    const o = await ctx.prisma.safetyObservation.findUniqueOrThrow({ where: { source_externalKey: { source: 'CAMERA', externalKey: f.id } } });
    await api(ctx.app, officer).post(`/an-toan/quan-sat/${o.id}/bao-sai`, { ghiChu: 'Bóng cọc tiêu (giả lập)' }).expect(201);
    await run(new Date(t0.getTime() + 15 * MIN));
    expect((await escalationOf(f.id))!).toMatchObject({ level: 0, closedReason: 'DA_XU_LY_M23', acknowledgedAt: null });
    expect(await ctx.prisma.reminderNotification.count({ where: { entityId: f.id, key: { startsWith: 'CAMERA:VUOT_CAP:' } } })).toBe(0);
  });

  it('CAM-2: khói lửa mức CAO vượt cấp sau 5 phút; tắt vượt cấp thì không mở chuỗi; người đã nhận ở bậc trước không bị gửi lại', async () => {
    const fireId = randomUUID();
    const t0 = new Date();
    expect(await openEscalation(ctx.prisma, config, { eventId: fireId, projectId: projectA, kind: 'KHOI_LUA', severity: 'CAO', message: 'Camera báo khói, lửa (giả lập).', recipientIds: [chief.id], now: t0 })).toBe(true);
    expect(await openEscalation(ctx.prisma, config, { eventId: fireId, projectId: projectA, kind: 'KHOI_LUA', severity: 'CAO', message: 'lần hai', recipientIds: [chief.id], now: t0 })).toBe(false);
    await run(new Date(t0.getTime() + 4 * MIN));
    expect((await escalationOf(fireId))!.level).toBe(0);
    await run(new Date(t0.getTime() + 5 * MIN));
    expect((await escalationOf(fireId))!.level).toBe(1);
    expect(await noticeUsers(escalationNoticeKey(fireId, 1))).toContain(director.id);

    const off = { ...config, vuotCap: { ...config.vuotCap, bat: false } };
    const e = await bannedEvent(new Date(Date.now() - 5 * HOUR));
    await transferSafetyEvents(ctx.prisma, off, t0, [cam.id]);
    expect(await escalationOf(e.id)).toBeNull();
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${e.id}` } })).toBe(2);

    // Bậc cấu hình trùng người đã nhận bậc 0 → bậc vẫn ghi vết nhưng không gửi lại cho họ.
    const same = { ...config, vuotCap: { ...config.vuotCap, bac: [['CHI_HUY_TRUONG']] } };
    const g = await bannedEvent(new Date(Date.now() - 6 * HOUR));
    await transferSafetyEvents(ctx.prisma, same, t0, [cam.id]);
    await run(new Date(t0.getTime() + 15 * MIN), same);
    const esc = (await escalationOf(g.id))!;
    expect(esc.level).toBe(1);
    expect(esc.steps[1]!.recipientIds).toEqual([]);
    expect(await ctx.prisma.reminderNotification.count({ where: { key: escalationNoticeKey(g.id, 1) } })).toBe(0);
  });

  it('CAM-2: kênh ngoài (email, Zalo) đi theo lớp gửi nhắc, mỗi bậc một lần; đã có người nhận thì không gửi kênh ngoài', async () => {
    const sent: ReminderMessage[] = [];
    const email: Notifier = { kenh: 'EMAIL', gui: async (m) => void sent.push(m) };
    const inApp: Notifier = { kenh: 'UNG_DUNG', gui: async () => { throw new Error('không được gọi kênh trong ứng dụng'); } };
    const e = await bannedEvent(new Date(Date.now() - 7 * HOUR));
    const quiet = await bannedEvent(new Date(Date.now() - 8 * HOUR));
    const t0 = new Date();
    await transferSafetyEvents(ctx.prisma, config, t0, [cam.id]);
    await api(ctx.app, chief).post(`/camera/vuot-cap/${quiet.id}/da-nhan`, {}).expect(201);
    await run(t0, config, [inApp, email]);
    const mine = () => sent.filter((m) => m.doiTuongId === e.id);
    expect(mine().map((m) => m.nguoiNhanId).sort()).toEqual([chief.id, officer.id].sort());
    expect(mine()[0]).toMatchObject({ loai: 'CAMERA', duAnId: projectA, khoa: `CAMERA:CANH_BAO_NGAY:${e.id}` });
    expect(sent.filter((m) => m.doiTuongId === quiet.id)).toEqual([]);
    await run(t0, config, [inApp, email]);
    expect(mine().length).toBe(2);
    await run(new Date(t0.getTime() + 15 * MIN), config, [inApp, email]);
    const level1 = mine().filter((m) => m.khoa === escalationNoticeKey(e.id, 1)).map((m) => m.nguoiNhanId);
    expect(level1).toContain(director.id);
    expect(level1).not.toContain(chief.id);
  });
});
