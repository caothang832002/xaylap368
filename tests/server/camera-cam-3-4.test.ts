// CAM-3 (docs/75): camera bị che, xoay lệch góc, mờ hình — trạng thái phụ "cần kiểm tra", nút Đã chỉnh, nhắc người quản trị camera,
// ghi chú trên tổng quan và đối chiếu. CAM-4 (docs/75): số người theo giờ trên tổng quan camera.
// Dữ liệu giả lập; không có camera thật.
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { CAMERA_EVENT_KINDS, parseEvent } from '../../app/server/src/camera/camera-event-schema.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import { PEOPLE_CHART_NOTE } from '../../app/server/src/camera/camera-overview.controller.js';
import { signedRequest } from '../../app/server/src/camera/camera-simulator.js';
import { CAMERA_TAMPER_KINDS, NEEDS_CHECK_NOTE, planNeedsCheck } from '../../app/server/src/camera/camera-tamper.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const HOUR = 3_600_000;

describe('CAM-3: lược đồ và quy tắc trạng thái cần kiểm tra (không cần cơ sở dữ liệu)', () => {
  const base = { eventKey: 'k1', maCamera: 'C1', batDau: '2026-12-11T01:00:00.000Z' };

  it('ba loại sự kiện mới có trong danh sách, không kèm số liệu; trường lạ bị từ chối', () => {
    for (const k of CAMERA_TAMPER_KINDS) {
      expect(CAMERA_EVENT_KINDS).toContain(k);
      expect(parseEvent({ ...base, loai: k, soLieu: {} }).ok, k).toBe(true);
      expect(parseEvent({ ...base, loai: k, soLieu: { mucDo: 3 } }).ok, `${k} có số liệu lạ`).toBe(false);
    }
  });

  it('camera bình thường: bắt đầu cần kiểm tra từ sự kiện sớm nhất, loại theo sự kiện muộn nhất; sự kiện trước lúc bấm Đã chỉnh bị bỏ qua', () => {
    const t0 = new Date('2026-12-11T01:00:00Z');
    const at = (m: number) => new Date(t0.getTime() + m * 60_000);
    const cams = new Map([
      ['a', { id: 'a', needsCheckKind: null, needsCheckSince: null, clearedAt: null }],
      ['b', { id: 'b', needsCheckKind: 'CAMERA_BI_CHE' as const, needsCheckSince: at(0), clearedAt: null }],
      ['c', { id: 'c', needsCheckKind: null, needsCheckSince: null, clearedAt: at(30) }],
    ]);
    const plan = planNeedsCheck(
      [
        { id: 'e1', cameraId: 'a', kind: 'CAMERA_LECH_GOC', startedAt: at(10) },
        { id: 'e2', cameraId: 'a', kind: 'CAMERA_MO_HINH', startedAt: at(20) },
        { id: 'e3', cameraId: 'a', kind: 'DEM_NGUOI', startedAt: at(25) },
        { id: 'e4', cameraId: 'b', kind: 'CAMERA_MO_HINH', startedAt: at(40) },
        { id: 'e5', cameraId: 'c', kind: 'CAMERA_BI_CHE', startedAt: at(20) }, // đến trễ, trước lúc Đã chỉnh
      ],
      cams,
    );
    expect(plan).toEqual([
      { cameraId: 'a', kind: 'CAMERA_MO_HINH', since: at(10), eventId: 'e2', moi: true },
      { cameraId: 'b', kind: 'CAMERA_MO_HINH', since: at(0), eventId: 'e4', moi: false },
    ]);
  });
});

describe.skipIf(!hasDatabase)('CAM-3, CAM-4: camera cần kiểm tra và số người theo giờ (PostgreSQL)', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let admin: TestUser;
  let chiefA: TestUser;
  let safetyA: TestUser;
  let chiefB: TestUser;
  let analyzer: { id: string; code: string; secret: string };
  let gate: { id: string; code: string };
  let people: { id: string; code: string };
  let people2: { id: string; code: string };
  let seq = 0;

  async function makeCamera(name: string, purposes: string[], project = projectA) {
    const row = await ctx.prisma.camera.create({
      data: { code: uniq('CAM'), name, analyzerId: analyzer.id, channelNo: Math.floor(Math.random() * 1e6), purposes, lastSignalAt: new Date(), periods: { create: [{ projectId: project, fromDate: new Date('2020-01-01') }] } },
    });
    return { id: row.id, code: row.code };
  }
  async function sendEvents(events: unknown[]) {
    seq += 1;
    const body = JSON.stringify({ guiLuc: new Date().toISOString(), suKien: events });
    const signed = signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', new Date(Date.now() + seq));
    const req = request(ctx.app.getHttpServer()).post(signed.path);
    for (const [k, v] of Object.entries(signed.headers)) req.set(k, v);
    return req.serialize((b: unknown) => b as string).send(signed.body as never);
  }
  const tamper = (cam: { code: string }, loai: string, minutesAgo: number) => ({ eventKey: uniq('ev'), maCamera: cam.code, loai, batDau: new Date(Date.now() - minutesAgo * 60_000).toISOString(), soLieu: {} });
  const board = async (u: TestUser) => ctx.app.get(ReminderCenterService).board((await loadUserContext(ctx.prisma, u.id))!, new Date(), undefined, 'CAMERA');

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án camera CAM-3 A');
    projectB = await createProject(ctx.prisma, 'Dự án camera CAM-3 B');
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chiefA = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    safetyA = await createUser(ctx.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: projectA }]);
    chiefB = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    const key = generateCameraKey();
    const row = await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập CAM-3', keyHash: key.keyHash, keyPrefix: key.keyPrefix } });
    analyzer = { id: row.id, code: row.code, secret: key.secret };
    gate = await makeCamera('Camera cổng giả lập', ['CONG_RA_VAO', 'ANH_TIEN_DO']);
    people = await makeCamera('Camera đếm người giả lập 1', ['DEM_NGUOI']);
    people2 = await makeCamera('Camera đếm người giả lập 2', ['DEM_NGUOI', 'ANH_TIEN_DO']);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('CAM-3: nhận sự kiện che, lệch qua cổng ký → camera cần kiểm tra; tổng quan có ô đếm và ghi chú; không đổi trạng thái tín hiệu', async () => {
    const res = await sendEvents([tamper(gate, 'CAMERA_BI_CHE', 20), tamper(gate, 'CAMERA_LECH_GOC', 5)]);
    expect(res.status).toBe(201);
    expect(res.body.nhanMoi).toBe(2);
    const cam = await ctx.prisma.camera.findUniqueOrThrow({ where: { id: gate.id } });
    expect(cam.needsCheckKind).toBe('CAMERA_LECH_GOC');
    expect(cam.status).toBe('HOAT_DONG');
    const ov = (await api(ctx.app, chiefA).get(`/camera/tong-quan?duAnId=${projectA}`).expect(200)).body;
    expect(ov.kpi.canKiemTra).toBe(1);
    const row = ov.camera.find((c: { id: string }) => c.id === gate.id);
    expect(row.canKiemTra).toMatchObject({ loai: 'CAMERA_LECH_GOC', nhan: 'Camera bị xoay lệch góc', ghiChu: NEEDS_CHECK_NOTE });
    expect(new Date(row.canKiemTra.tuLuc).getTime()).toBeLessThan(Date.now() - 15 * 60_000); // từ sự kiện sớm nhất
    expect(ov.camera.find((c: { id: string }) => c.id === people.id).canKiemTra).toBeNull();
    // Danh sách camera ở Quản trị cũng có trạng thái phụ.
    const list = (await api(ctx.app, admin).get('/camera/camera').expect(200)).body;
    const items = (Array.isArray(list) ? list : list.camera ?? list.items) as { id: string; canKiemTra: unknown }[];
    expect(items.find((c) => c.id === gate.id)?.canKiemTra).toBeTruthy();
  });

  it('CAM-3: nhắc chỉ gửi người quản trị camera; chỉ huy trưởng, cán bộ an toàn, người dự án khác không nhận', async () => {
    const mine = (await board(admin)).muc.filter((i) => i.moTa.includes(gate.code) && i.moTa.includes('Đã chỉnh'));
    expect(mine).toHaveLength(1);
    expect(mine[0]!.moTa).toContain('Camera bị xoay lệch góc');
    expect(mine[0]!.moTa).toContain('Đã chỉnh');
    expect(mine[0]!.duAnId).toBe(projectA);
    for (const u of [chiefA, safetyA, chiefB]) expect((await board(u)).muc.some((i) => i.moTa.includes(gate.code) && i.moTa.includes('Đã chỉnh'))).toBe(false);
  }, 30_000);

  it('CAM-3: đối chiếu của dự án ghi chú camera cần kiểm tra từ ngày bắt đầu; dự án khác không bị ghi chú', async () => {
    const today = new Date(Date.now() + 7 * HOUR).toISOString().slice(0, 10);
    const old = '2020-02-01';
    for (const [project, day, k] of [[projectA, today, 'a-nay'], [projectA, old, 'a-cu'], [projectB, today, 'b-nay']] as const) {
      await ctx.prisma.cameraReconciliation.create({ data: { projectId: project, day: new Date(`${day}T00:00:00.000Z`), kind: 'XE_KHO', subjectKey: k, subjectLabel: 'Xe vào', cameraValue: 5, systemValue: 4, status: 'CHO_XEM' } });
    }
    const a = (await api(ctx.app, chiefA).get(`/camera/doi-chieu?duAnId=${projectA}`).expect(200)).body;
    expect(a.cameraCanKiemTra.map((c: { id: string }) => c.id)).toEqual([gate.id]);
    expect(a.ghiChuCanKiemTra).toBe(NEEDS_CHECK_NOTE);
    expect(a.doiChieu.find((r: { doiTuong: string }) => r.doiTuong === 'a-nay').canKiemTra).toBe(true);
    expect(a.doiChieu.find((r: { doiTuong: string }) => r.doiTuong === 'a-cu').canKiemTra).toBe(false);
    const b = (await api(ctx.app, chiefB).get(`/camera/doi-chieu?duAnId=${projectB}`).expect(200)).body;
    expect(b.cameraCanKiemTra).toEqual([]);
    expect(b.ghiChuCanKiemTra).toBeNull();
    expect(b.doiChieu.every((r: { canKiemTra: boolean }) => r.canKiemTra === false)).toBe(true);
  });

  it('CAM-3: chỉ quản trị camera bấm Đã chỉnh; có vết; sự kiện đến trễ không mở lại, sự kiện mới thì mở lại', async () => {
    await api(ctx.app, chiefA).post(`/camera/camera/${gate.id}/da-chinh`).send({}).expect(403);
    await api(ctx.app, admin).post(`/camera/camera/${people.id}/da-chinh`).send({}).expect(400); // không cần kiểm tra
    const ok = await api(ctx.app, admin).post(`/camera/camera/${gate.id}/da-chinh`).send({ ghiChu: 'Đã lau ống kính, chỉnh lại góc' });
    expect(ok.status).toBe(201);
    const cam = await ctx.prisma.camera.findUniqueOrThrow({ where: { id: gate.id } });
    expect(cam.needsCheckKind).toBeNull();
    expect(cam.needsCheckSince).toBeNull();
    const audit = await ctx.prisma.auditLog.findFirst({ where: { entityType: 'Camera', entityId: gate.id, action: 'DA_CHINH_CAMERA' } });
    expect(audit?.userId).toBe(admin.id);
    expect((await api(ctx.app, chiefA).get(`/camera/tong-quan?duAnId=${projectA}`).expect(200)).body.kpi.canKiemTra).toBe(0);
    expect((await board(admin)).muc.some((i) => i.moTa.includes(gate.code) && i.moTa.includes('Đã chỉnh'))).toBe(false);
    // Sự kiện che bắt đầu 30 phút trước (trước lúc bấm) đến trễ: không mở lại.
    await sendEvents([tamper(gate, 'CAMERA_BI_CHE', 30)]);
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: gate.id } })).needsCheckKind).toBeNull();
    // Sự kiện mờ hình mới: mở lại.
    await new Promise((r) => setTimeout(r, 20));
    await sendEvents([{ ...tamper(gate, 'CAMERA_MO_HINH', 0), batDau: new Date().toISOString() }]);
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: gate.id } })).needsCheckKind).toBe('CAMERA_MO_HINH');
  });

  it('CAM-4: số người theo giờ — trung vị và lớn nhất mỗi giờ theo camera đếm người; camera không đếm người không có; ngày khác không lẫn', async () => {
    const day = new Date(Date.now() + 7 * HOUR - 86_400_000).toISOString().slice(0, 10);
    const dayStart = new Date(`${day}T00:00:00+07:00`).getTime();
    const hour = (h: number) => new Date(dayStart + h * HOUR);
    await ctx.prisma.cameraHourlyCount.createMany({
      data: [
        { projectId: projectA, cameraId: people.id, hourStart: hour(8), metric: 'NGUOI_TRUNG_VI', value: 9 },
        { projectId: projectA, cameraId: people.id, hourStart: hour(8), metric: 'NGUOI_LON_NHAT', value: 14 },
        { projectId: projectA, cameraId: people.id, hourStart: hour(13), metric: 'NGUOI_TRUNG_VI', value: 6 },
        { projectId: projectA, cameraId: people.id, hourStart: hour(13), metric: 'NGUOI_LON_NHAT', value: 7 },
        { projectId: projectA, cameraId: people.id, hourStart: hour(8 + 24), metric: 'NGUOI_TRUNG_VI', value: 99 }, // ngày sau
        { projectId: projectA, cameraId: gate.id, hourStart: hour(8), metric: 'XE_VAO', vehicleType: 'XE_TAI', value: 3 },
      ],
    });
    const ov = (await api(ctx.app, chiefA).get(`/camera/tong-quan?duAnId=${projectA}&ngay=${day}`).expect(200)).body;
    expect(ov.ghiChuDemNguoi).toBe(PEOPLE_CHART_NOTE);
    const ids = ov.demNguoiTheoGio.map((c: { cameraId: string }) => c.cameraId);
    expect(ids).toEqual(expect.arrayContaining([people.id, people2.id]));
    expect(ids).not.toContain(gate.id);
    const p1 = ov.demNguoiTheoGio.find((c: { cameraId: string }) => c.cameraId === people.id);
    expect(p1.coSoLieu).toBe(true);
    expect(p1.gio).toHaveLength(24);
    expect(p1.gio[8]).toEqual({ gio: 8, trungVi: 9, lonNhat: 14 });
    expect(p1.gio[13]).toEqual({ gio: 13, trungVi: 6, lonNhat: 7 });
    expect(p1.gio[9]).toEqual({ gio: 9, trungVi: null, lonNhat: null });
    expect(p1.gio.some((g: { trungVi: number | null }) => g.trungVi === 99)).toBe(false);
    expect(ov.demNguoiTheoGio.find((c: { cameraId: string }) => c.cameraId === people2.id).coSoLieu).toBe(false);
    // Đếm xe không đổi.
    expect(ov.demXeTheoGio[8]).toEqual({ gio: 8, vao: 3, ra: 0 });
    // Người dự án khác không xem được.
    await api(ctx.app, chiefB).get(`/camera/tong-quan?duAnId=${projectA}&ngay=${day}`).expect(403);
  });
});
