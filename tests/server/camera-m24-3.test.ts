// M24-3 (docs/57 mục 3.3, 4.2, 4.3; kiểm thử M24 số 4, 5, 6 phần máy chủ): tổng hợp camera — gán dự án theo thời kỳ, vùng bỏ qua,
// độ tin cậy tối thiểu, gộp cảnh báo, đếm theo giờ, đoạn hoạt động máy, dựng lại từ sự kiện thô, ảnh tiến độ và gợi ý vào nhật ký.
// Mọi dữ liệu là dữ liệu giả (bộ giả lập ký đúng như máy phân tích thật); không có camera thật.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { floorHour, groupPhotos, isOnSchedule, rebuildAggregates } from '../../app/server/src/camera/camera-aggregate.js';
import { DEFAULT_CAMERA_CONFIG, cameraConfig } from '../../app/server/src/camera/camera-config.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import { HEADER_EVENT_KEY } from '../../app/server/src/camera/camera-signing.js';
import { FAKE_PNG, signedRequest, type SignedRequest } from '../../app/server/src/camera/camera-simulator.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const VN = 7 * HOUR;

describe('M24-3: lịch chụp và cấu hình (không cần cơ sở dữ liệu)', () => {
  const schedule = { times: ['07:00', '11:00', '16:00'], weekdays: [] as number[] };

  it('số 6 (khung): ảnh đúng lịch khi lệch không quá ±15 phút theo giờ Việt Nam; ngoài đó thì không', () => {
    // 04:05Z = 11:05 giờ Việt Nam
    expect(isOnSchedule(schedule, new Date('2026-12-02T04:05:00Z'), 15)).toBe(true);
    expect(isOnSchedule(schedule, new Date('2026-12-02T03:45:00Z'), 15)).toBe(true);
    expect(isOnSchedule(schedule, new Date('2026-12-02T03:44:00Z'), 15)).toBe(false);
    expect(isOnSchedule(schedule, new Date('2026-12-02T07:00:00Z'), 15)).toBe(false); // 14:00 giờ Việt Nam
    expect(isOnSchedule(null, new Date('2026-12-02T04:00:00Z'), 15)).toBe(false);
    expect(isOnSchedule({ times: [], weekdays: [] }, new Date('2026-12-02T04:00:00Z'), 15)).toBe(false);
  });

  it('số 6 (khung): lịch có thứ trong tuần chỉ áp dụng đúng thứ (1 = thứ hai)', () => {
    // 2026-12-02 là thứ tư (3)
    expect(isOnSchedule({ times: ['11:00'], weekdays: [3] }, new Date('2026-12-02T04:00:00Z'), 15)).toBe(true);
    expect(isOnSchedule({ times: ['11:00'], weekdays: [1, 2, 4, 5, 6, 7] }, new Date('2026-12-02T04:00:00Z'), 15)).toBe(false);
  });

  it('ngưỡng ghép đoạn máy và lệch lịch chụp là cấu hình (mặc định 5 và 15 phút), không viết cứng', () => {
    expect(DEFAULT_CAMERA_CONFIG.khePhutGhepDoan).toBe(5);
    expect(DEFAULT_CAMERA_CONFIG.lechLichChupPhut).toBe(15);
    expect(DEFAULT_CAMERA_CONFIG.cuaSoGopPhut).toBe(10);
  });
});

describe.skipIf(!hasDatabase)('M24-3: tổng hợp sự kiện camera qua cổng nhận', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let analyzer: { id: string; code: string; secret: string };
  let cam: { id: string; code: string };
  let seq = 0;

  async function makeCamera(periods: { projectId: string; from: string; to?: string }[], schedule?: { times: string[]; weekdays?: number[]; suggest?: boolean }) {
    const row = await ctx.prisma.camera.create({
      data: {
        code: uniq('CAM'),
        name: 'Camera giả lập M24-3',
        analyzerId: analyzer.id,
        channelNo: 1,
        purposes: ['ANH_TIEN_DO'],
        periods: { create: periods.map((p) => ({ projectId: p.projectId, fromDate: new Date(p.from), toDate: p.to ? new Date(p.to) : null })) },
        ...(schedule ? { schedule: { create: { times: schedule.times, weekdays: schedule.weekdays ?? [], suggestToDiary: schedule.suggest ?? true } } } : {}),
      },
    });
    return { id: row.id, code: row.code };
  }
  async function makeZone(camera: { id: string }, kind: 'VUNG_BO_QUA' | 'VUNG_MAY' | 'VUNG_LAM_VIEC' | 'VACH_CONG' | 'VUNG_CAM', extra: { machineType?: string } = {}) {
    const zone = await ctx.prisma.cameraZone.create({
      data: { zoneKey: randomUUID(), version: 1, cameraId: camera.id, name: `Vùng ${kind}`, kind, geometry: { diem: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }, machineType: extra.machineType ?? null },
    });
    return { zoneKey: zone.zoneKey, phienBan: zone.version };
  }
  function deliver(signed: SignedRequest) {
    const server = ctx.app.getHttpServer();
    const req = request(server).post(signed.path);
    for (const [k, v] of Object.entries(signed.headers)) req.set(k, v);
    return req.serialize((b: unknown) => b as string).send(signed.body as never);
  }
  async function sendEvents(events: unknown[]) {
    seq += 1;
    const body = JSON.stringify({ guiLuc: new Date().toISOString(), suKien: events });
    return deliver(signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', new Date(Date.now() + seq)));
  }
  async function sendPhoto(eventKey: string) {
    // Giới hạn 20 yêu cầu/giây theo máy: máy bận (chạy cả bộ kiểm thử) có thể gặp 429, nên chờ rồi gửi lại tối đa 5 lần.
    for (let attempt = 0; ; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 80 + attempt * 300));
      seq += 1;
      const res = await deliver(signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/snapshots', FAKE_PNG, 'image/png', new Date(Date.now() + seq), { [HEADER_EVENT_KEY]: eventKey }));
      if (res.status !== 429 || attempt >= 5) return res;
    }
  }
  const ev = (camera: { code: string }, over: Record<string, unknown>) => ({ eventKey: uniq('ev'), maCamera: camera.code, loai: 'DEM_NGUOI', batDau: new Date(Date.now() - HOUR).toISOString(), soLieu: { soNguoi: 4 }, doTinCayBp: 8000, ...over });
  const rowOf = (eventKey: string) => ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { analyzerId_eventKey: { analyzerId: analyzer.id, eventKey } } });
  /** Đầu giờ cách đây `hoursAgo` giờ (UTC chẵn giờ, cũng chẵn giờ theo giờ Việt Nam). */
  const hourAgo = (hoursAgo: number) => floorHour(new Date(Date.now() - hoursAgo * HOUR));
  const vnDay = (offsetDays: number) => new Date(Date.now() + VN + offsetDays * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án Camera Tổng hợp A');
    projectB = await createProject(ctx.prisma, 'Dự án Camera Tổng hợp B');
    const key = generateCameraKey();
    const row = await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập M24-3', keyHash: key.keyHash, keyPrefix: key.keyPrefix } });
    analyzer = { id: row.id, code: row.code, secret: key.secret };
    cam = await makeCamera([{ projectId: projectA, from: '2020-01-01' }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('số 4: camera chuyển dự án — sự kiện trước và sau mốc ngày vào đúng dự án; ngoài mọi thời kỳ bị bỏ qua', async () => {
    const d2 = vnDay(-2);
    const d1 = vnDay(-1);
    const moved = await makeCamera([
      { projectId: projectA, from: '2020-01-01', to: d2 },
      { projectId: projectB, from: d1 },
    ]);
    const before = ev(moved, { batDau: new Date(`${d2}T23:30:00+07:00`).toISOString() });
    const after = ev(moved, { batDau: new Date(`${d1}T00:30:00+07:00`).toISOString() });
    const res = await sendEvents([before, after]);
    expect(res.status).toBe(201);
    expect((await rowOf(before.eventKey)).projectId).toBe(projectA);
    expect((await rowOf(after.eventKey)).projectId).toBe(projectB);
    const never = await makeCamera([{ projectId: projectA, from: '2020-01-01', to: '2020-02-01' }]);
    const outside = ev(never, {});
    await sendEvents([outside]);
    const row = await rowOf(outside.eventKey);
    expect(row.projectId).toBeNull();
    expect(row.status).toBe('BO_QUA');
    expect(row.skipReason).toBe('NGOAI_THOI_KY');
  });

  it('số 5: hai cảnh báo cùng camera – vùng – loại trong 10 phút gộp làm một; quá 10 phút là sự kiện đầu mới', async () => {
    const zone = await makeZone(cam, 'VUNG_CAM');
    const t0 = Date.now() - 3 * HOUR;
    const mk = (offsetMin: number, conf: number) => ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, batDau: new Date(t0 + offsetMin * MIN).toISOString(), doTinCayBp: conf, vung: zone });
    const a = mk(0, 7000);
    const b = mk(4, 9000);
    const c = mk(9, 8000);
    const d = mk(11, 8000); // 11 phút sau sự kiện đầu a: mới
    // Gửi lộn xộn: việc gộp phải theo thứ tự thời gian.
    await sendEvents([c, a, d, b]);
    const [ra, rb, rc, rd] = await Promise.all([a, b, c, d].map((e) => rowOf(e.eventKey)));
    expect(ra!.status).toBe('MOI');
    expect(ra!.occurrenceCount).toBe(3);
    expect(ra!.mergedIntoId).toBeNull();
    for (const merged of [rb!, rc!]) {
      expect(merged.status).toBe('BO_QUA');
      expect(merged.skipReason).toBe('GOP_VAO_SU_KIEN_TRUOC');
      expect(merged.mergedIntoId).toBe(ra!.id);
    }
    expect(rd!.status).toBe('MOI');
    expect(rd!.occurrenceCount).toBe(1);
    // Cùng loại nhưng vùng khác, hoặc loại khác trong cùng vùng: không gộp.
    const otherZone = await makeZone(cam, 'VUNG_CAM');
    const e1 = ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, batDau: new Date(t0 + 2 * MIN).toISOString(), vung: otherZone });
    const e2 = ev(cam, { loai: 'KHONG_AO_PHAN_QUANG', soLieu: { soNguoi: 1 }, batDau: new Date(t0 + 3 * MIN).toISOString(), vung: zone });
    await sendEvents([e1, e2]);
    expect((await rowOf(e1.eventKey)).status).toBe('MOI');
    expect((await rowOf(e2.eventKey)).status).toBe('MOI');
  });

  it('số 5: sự kiện trễ đến sau — sự kiện sớm hơn trở thành sự kiện đầu và nhận các sự kiện muộn hơn trong cửa sổ', async () => {
    const t0 = Date.now() - 6 * HOUR;
    const late = ev(cam, { loai: 'VAO_VUNG_CAM', soLieu: { soNguoi: 1 }, batDau: new Date(t0 + 5 * MIN).toISOString() });
    await sendEvents([late]);
    const early = ev(cam, { loai: 'VAO_VUNG_CAM', soLieu: { soNguoi: 1 }, batDau: new Date(t0).toISOString() });
    await sendEvents([early]);
    const [rl, re] = await Promise.all([rowOf(late.eventKey), rowOf(early.eventKey)]);
    expect(re.status).toBe('MOI');
    expect(re.occurrenceCount).toBe(2);
    expect(rl.status).toBe('BO_QUA');
    expect(rl.mergedIntoId).toBe(re.id);
  });

  it('số 5: dưới độ tin cậy tối thiểu không tạo quan sát (BO_QUA để thống kê); không báo độ tin cậy cũng coi là dưới ngưỡng', async () => {
    const config = await cameraConfig(ctx.prisma);
    const min = config.doTinCayToiThieuBp.KHONG_MU;
    const low = ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, doTinCayBp: min - 1, batDau: new Date(Date.now() - 10 * HOUR).toISOString() });
    const edge = ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, doTinCayBp: min, batDau: new Date(Date.now() - 11 * HOUR).toISOString() });
    const none = ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, doTinCayBp: undefined, batDau: new Date(Date.now() - 12 * HOUR).toISOString() });
    await sendEvents([low, edge, none]);
    expect((await rowOf(low.eventKey)).status).toBe('BO_QUA');
    expect((await rowOf(low.eventKey)).skipReason).toBe('DUOI_DO_TIN_CAY');
    expect((await rowOf(edge.eventKey)).status).toBe('MOI');
    expect((await rowOf(none.eventKey)).skipReason).toBe('DUOI_DO_TIN_CAY');
    // Đếm người thường không bị ngưỡng này chặn.
    const people = ev(cam, { loai: 'DEM_NGUOI', doTinCayBp: 100, batDau: new Date(Date.now() - 13 * HOUR).toISOString() });
    await sendEvents([people]);
    expect((await rowOf(people.eventKey)).status).toBe('DA_TONG_HOP');
  });

  it('số 5: sự kiện trong vùng bỏ qua không tính (không vào đếm theo giờ, không thành cảnh báo)', async () => {
    const ignore = await makeZone(cam, 'VUNG_BO_QUA');
    const work = await makeZone(cam, 'VUNG_LAM_VIEC');
    const base = hourAgo(20);
    const inIgnore = ev(cam, { loai: 'DEM_NGUOI', soLieu: { soNguoi: 50 }, batDau: new Date(base.getTime() + 5 * MIN).toISOString(), vung: ignore });
    const inWork = ev(cam, { loai: 'DEM_NGUOI', soLieu: { soNguoi: 7 }, batDau: new Date(base.getTime() + 6 * MIN).toISOString(), vung: work });
    const alertIgnored = ev(cam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, batDau: new Date(base.getTime() + 7 * MIN).toISOString(), vung: ignore });
    await sendEvents([inIgnore, inWork, alertIgnored]);
    expect((await rowOf(inIgnore.eventKey)).skipReason).toBe('TRONG_VUNG_BO_QUA');
    expect((await rowOf(alertIgnored.eventKey)).status).toBe('BO_QUA');
    expect((await rowOf(inWork.eventKey)).status).toBe('DA_TONG_HOP');
    const counts = await ctx.prisma.cameraHourlyCount.findMany({ where: { cameraId: cam.id, hourStart: base } });
    expect(counts.find((c) => c.metric === 'NGUOI_LON_NHAT')?.value).toBe(7);
    expect(counts.every((c) => c.zoneKey === work.zoneKey)).toBe(true);
  });

  it('ảnh của sự kiện đã gộp: nhận được, và ảnh của sự kiện đầu lấy tối đa 3 ảnh theo độ tin cậy cao nhất', async () => {
    const t0 = Date.now() - 30 * HOUR;
    const zone = await makeZone(cam, 'VUNG_CAM');
    const events = [4000, 9500, 7000, 8000, 9900].map((conf, i) => ev(cam, { loai: 'VAO_VUNG_CAM', soLieu: { soNguoi: 1 }, doTinCayBp: Math.max(conf, 6000), batDau: new Date(t0 + i * MIN).toISOString(), vung: zone }));
    // Sự kiện đầu có độ tin cậy 6000 (4000 bị nâng lên ngưỡng 6000 để qua ngưỡng tối thiểu).
    await sendEvents(events);
    const rows = await Promise.all(events.map((e) => rowOf(e.eventKey)));
    const primary = rows[0]!;
    expect(primary.occurrenceCount).toBe(5);
    // Ảnh của sự kiện gộp vào được nhận (HTTP), rồi thêm ảnh trực tiếp để kiểm tra giới hạn 3.
    expect((await sendPhoto(events[4]!.eventKey)).status).toBe(201);
    for (const [i, row] of rows.slice(0, 4).entries()) {
      await ctx.prisma.attachment.create({
        data: { projectId: projectA, entityType: 'CameraEvent', entityId: row.id, fileName: `a${i}.png`, mimeType: 'image/png', size: 10, sha256: `giả-lập-${i}-${randomUUID()}`, storageKey: `gl/${randomUUID()}`, captureSource: 'CAMERA' },
      });
    }
    const photos = await groupPhotos(ctx.prisma, primary.id);
    // Độ tin cậy 9900 (ảnh gửi qua HTTP), 9500, 8000 — bỏ 7000 và 6000.
    expect(photos.map((p) => p.entityId)).toEqual([rows[4]!.id, rows[1]!.id, rows[3]!.id]);
  });

  it('đếm theo giờ: xe vào/ra theo loại xe, số người lớn nhất và trung vị; sự kiện trễ làm giờ đó tự tính lại; gửi lại không nhân đôi', async () => {
    const hour = hourAgo(40);
    const gate = await makeZone(cam, 'VACH_CONG');
    const area = await makeZone(cam, 'VUNG_LAM_VIEC');
    const at = (min: number) => new Date(hour.getTime() + min * MIN).toISOString();
    const vehicle = (min: number, chieu: 'VAO' | 'RA', loaiXe: string, soLuong = 1) => ev(cam, { loai: 'XE_QUA_VACH', soLieu: { chieu, loaiXe, soLuong }, batDau: at(min), vung: gate });
    const people = (min: number, n: number) => ev(cam, { loai: 'DEM_NGUOI', soLieu: { soNguoi: n }, batDau: at(min), vung: area });
    const first = [vehicle(1, 'VAO', 'XE_TAI_BEN'), vehicle(2, 'VAO', 'XE_TAI_BEN', 2), vehicle(3, 'RA', 'XE_TAI_BEN'), vehicle(4, 'VAO', 'XE_BON_BE_TONG'), people(5, 4), people(15, 10), people(25, 6)];
    await sendEvents(first);
    const read = async () => {
      const rows = await ctx.prisma.cameraHourlyCount.findMany({ where: { cameraId: cam.id, hourStart: hour } });
      const m = new Map(rows.map((r) => [`${r.metric}|${r.vehicleType ?? ''}`, r.value]));
      return { rows: rows.length, m };
    };
    let got = await read();
    expect(got.m.get('XE_VAO|XE_TAI_BEN')).toBe(3);
    expect(got.m.get('XE_RA|XE_TAI_BEN')).toBe(1);
    expect(got.m.get('XE_VAO|XE_BON_BE_TONG')).toBe(1);
    expect(got.m.get('NGUOI_LON_NHAT|')).toBe(10);
    expect(got.m.get('NGUOI_TRUNG_VI|')).toBe(6);
    // Gửi lại cùng sự kiện: không đổi gì.
    await sendEvents(first);
    got = await read();
    expect(got.m.get('XE_VAO|XE_TAI_BEN')).toBe(3);
    expect(got.rows).toBe(5);
    // Sự kiện trễ của cùng giờ: giờ đó tự tính lại.
    await sendEvents([vehicle(40, 'VAO', 'XE_TAI_BEN'), people(45, 12)]);
    got = await read();
    expect(got.m.get('XE_VAO|XE_TAI_BEN')).toBe(4);
    expect(got.m.get('NGUOI_LON_NHAT|')).toBe(12);
    expect(got.m.get('NGUOI_TRUNG_VI|')).toBe(8); // 4, 6, 10, 12 → trung vị (6+10)/2
    // Dựng lại từ sự kiện thô cho cùng kết quả (kể cả khi bảng tổng hợp bị xóa).
    await ctx.prisma.cameraHourlyCount.deleteMany({ where: { cameraId: cam.id, hourStart: hour } });
    await rebuildAggregates(ctx.prisma, await cameraConfig(ctx.prisma), { cameraId: cam.id, from: hour, to: new Date(hour.getTime() + HOUR) });
    const rebuilt = await read();
    expect(rebuilt.m.get('XE_VAO|XE_TAI_BEN')).toBe(4);
    expect(rebuilt.m.get('NGUOI_TRUNG_VI|')).toBe(8);
  });

  it('đếm theo giờ: tính theo dự án — camera đổi dự án giữa hai giờ thì mỗi giờ thuộc đúng dự án', async () => {
    const hour = hourAgo(44);
    const twoProjects = await makeCamera([{ projectId: projectA, from: '2020-01-01' }]);
    await sendEvents([ev(twoProjects, { loai: 'DEM_NGUOI', soLieu: { soNguoi: 3 }, batDau: new Date(hour.getTime() + 5 * MIN).toISOString() })]);
    const rows = await ctx.prisma.cameraHourlyCount.findMany({ where: { cameraId: twoProjects.id } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.projectId === projectA)).toBe(true);
  });

  it('đoạn hoạt động máy: ghép sự kiện liền nhau cùng trạng thái (khe ≤ 5 phút), tách khi khe lớn hơn hoặc đổi trạng thái', async () => {
    const hour = hourAgo(50);
    const zone = await makeZone(cam, 'VUNG_MAY', { machineType: 'MAY_XUC' });
    const at = (min: number) => new Date(hour.getTime() + min * MIN).toISOString();
    const machine = (min: number, trangThai: string, soGiay: number) => ev(cam, { loai: 'MAY_HOAT_DONG', soLieu: { trangThai, soGiay }, batDau: at(min), vung: zone });
    // CHẠY 0–2', CHẠY 4–6' (khe 2' → ghép), CHẠY 12–14' (khe 6' > 5' → tách), ĐỨNG YÊN 15–16', CHẠY 20–21'
    await sendEvents([machine(0, 'CHAY', 120), machine(4, 'CHAY', 120), machine(12, 'CHAY', 120), machine(15, 'DUNG_YEN', 60), machine(20, 'CHAY', 60)]);
    const segs = await ctx.prisma.cameraMachineSegment.findMany({ where: { cameraId: cam.id, zoneKey: zone.zoneKey }, orderBy: { fromAt: 'asc' } });
    const minutes = (d: Date) => Math.round((d.getTime() - hour.getTime()) / MIN);
    expect(segs.map((s) => [s.state, minutes(s.fromAt), minutes(s.toAt)])).toEqual([
      ['CHAY', 0, 6],
      ['CHAY', 12, 14],
      ['DUNG_YEN', 15, 16],
      ['CHAY', 20, 21],
    ]);
    expect(segs[0]!.machineType).toBe('MAY_XUC');
    expect(segs[0]!.projectId).toBe(projectA);
    // Gửi bù một sự kiện lấp khe 6–12': các đoạn tự tính lại thành một.
    await sendEvents([machine(7, 'CHAY', 240)]);
    const after = await ctx.prisma.cameraMachineSegment.findMany({ where: { cameraId: cam.id, zoneKey: zone.zoneKey }, orderBy: { fromAt: 'asc' } });
    expect(after.map((s) => [s.state, minutes(s.fromAt), minutes(s.toAt)])).toEqual([
      ['CHAY', 0, 14],
      ['DUNG_YEN', 15, 16],
      ['CHAY', 20, 21],
    ]);
  });

  it('dựng lại không đụng tới tổng hợp của giờ đã quá thời hạn lưu sự kiện thô', async () => {
    const config = await cameraConfig(ctx.prisma);
    const old = new Date(Date.now() - (config.thoiHanLuu.suKienThoNgay + 5) * 24 * HOUR);
    const hour = floorHour(old);
    await ctx.prisma.cameraHourlyCount.create({ data: { projectId: projectA, cameraId: cam.id, hourStart: hour, metric: 'NGUOI_LON_NHAT', value: 9 } });
    const res = await rebuildAggregates(ctx.prisma, config, { cameraId: cam.id, from: hour, to: new Date(hour.getTime() + HOUR) });
    expect(res).toEqual({ gio: 0, ngay: 0 });
    expect(await ctx.prisma.cameraHourlyCount.count({ where: { cameraId: cam.id, hourStart: hour } })).toBe(1);
  });

  describe('số 6: ảnh tiến độ và gợi ý vào nhật ký', () => {
    let engineer: TestUser;
    let outsider: TestUser;
    let progressCam: { id: string; code: string };
    let onSchedule: { eventKey: string };
    let offSchedule: { eventKey: string };
    let safety: { eventKey: string };
    let day: string;

    beforeAll(async () => {
      engineer = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
      outsider = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectB }]);
      progressCam = await makeCamera([{ projectId: projectA, from: '2020-01-01' }], { times: ['11:00'] });
      day = vnDay(-1);
      onSchedule = ev(progressCam, { loai: 'ANH_TIEN_DO', soLieu: { gioChup: '11:00' }, batDau: new Date(`${day}T11:05:00+07:00`).toISOString() });
      offSchedule = ev(progressCam, { loai: 'ANH_TIEN_DO', soLieu: {}, batDau: new Date(`${day}T14:00:00+07:00`).toISOString() });
      safety = ev(progressCam, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 }, batDau: new Date(`${day}T11:06:00+07:00`).toISOString() });
      await sendEvents([onSchedule, offSchedule, safety]);
      for (const e of [onSchedule, offSchedule, safety]) expect((await sendPhoto(e.eventKey)).status).toBe(201);
    });

    it('khối gợi ý chỉ có ảnh đúng lịch của đúng dự án và đúng ngày; danh sách đầy đủ có cả ảnh ngoài lịch; không có ảnh cảnh báo', async () => {
      const suggest = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}&loc=GOI_Y`);
      expect(suggest.status).toBe(200);
      expect(suggest.body.anhTienDo).toHaveLength(1);
      expect(suggest.body.anhTienDo[0]).toMatchObject({ maCamera: progressCam.code, theoLich: true, goiYVaoNhatKy: true, nhan: 'Ảnh tiến độ' });
      const all = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}`);
      expect(all.body.anhTienDo).toHaveLength(2);
      expect(all.body.anhTienDo.map((x: { theoLich: boolean }) => x.theoLich)).toEqual([true, false]);
      expect(JSON.stringify(all.body)).not.toContain(safety.eventKey);
      // Sai ngày thì rỗng.
      const other = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${vnDay(-3)}&loc=GOI_Y`);
      expect(other.body.anhTienDo).toHaveLength(0);
    });

    it('người dự án khác không thấy ảnh; camera tắt gợi ý thì ảnh đúng lịch không vào khối gợi ý', async () => {
      await api(ctx.app, outsider).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}&loc=GOI_Y`).expect(403);
      await ctx.prisma.cameraSnapshotSchedule.update({ where: { cameraId: progressCam.id }, data: { suggestToDiary: false } });
      const off = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}&loc=GOI_Y`);
      expect(off.body.anhTienDo).toHaveLength(0);
      await ctx.prisma.cameraSnapshotSchedule.update({ where: { cameraId: progressCam.id }, data: { suggestToDiary: true } });
    });

    it('không tự gắn vào nhật ký; chọn thì tạo tệp đính kèm cùng mã băm, cùng tệp lưu, nguồn CAMERA; chọn lại không tạo bản thứ hai', async () => {
      const diary = await ctx.prisma.siteDiary.create({ data: { projectId: projectA, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_NGAY', authorId: engineer.id, syncKey: uniq('nk-cam') } });
      // Sau khi nhận ảnh và xem gợi ý, nhật ký vẫn chưa có tệp nào.
      expect(await ctx.prisma.attachment.count({ where: { entityType: 'SiteDiary', entityId: diary.id } })).toBe(0);
      const list = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}&loc=GOI_Y`);
      const photo = list.body.anhTienDo[0].anh[0] as { id: string; sha256: string };
      expect(await ctx.prisma.attachment.count({ where: { entityType: 'SiteDiary', entityId: diary.id } })).toBe(0);
      const picked = await api(ctx.app, engineer).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: diary.id, anhId: photo.id });
      expect(picked.status).toBe(201);
      expect(picked.body.daCo).toBe(false);
      const copy = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: picked.body.id } });
      const original = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: photo.id } });
      expect(copy).toMatchObject({ entityType: 'SiteDiary', entityId: diary.id, projectId: projectA, sha256: original.sha256, storageKey: original.storageKey, captureSource: 'CAMERA' });
      expect(copy.id).not.toBe(original.id);
      const again = await api(ctx.app, engineer).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: diary.id, anhId: photo.id });
      expect(again.body.daCo).toBe(true);
      expect(await ctx.prisma.attachment.count({ where: { entityType: 'SiteDiary', entityId: diary.id } })).toBe(1);
    });

    it('chọn ảnh vào nhật ký bị chặn: nhật ký đã gửi, ảnh cảnh báo, nhật ký dự án khác (người dự án khác không thấy ảnh)', async () => {
      const draft = await ctx.prisma.siteDiary.create({ data: { projectId: projectA, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_DEM', authorId: engineer.id, syncKey: uniq('nk-cam') } });
      const sent = await ctx.prisma.siteDiary.create({ data: { projectId: projectA, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk-cam') } });
      const foreign = await ctx.prisma.siteDiary.create({ data: { projectId: projectB, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_NGAY', authorId: outsider.id, syncKey: uniq('nk-cam') } });
      const list = await api(ctx.app, engineer).get(`/camera/anh-tien-do?duAnId=${projectA}&ngay=${day}`);
      const photoId = list.body.anhTienDo[0].anh[0].id as string;
      const safetyEvent = await rowOf(safety.eventKey);
      const safetyPhoto = await ctx.prisma.attachment.findFirstOrThrow({ where: { entityType: 'CameraEvent', entityId: safetyEvent.id } });
      await api(ctx.app, engineer).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: sent.id, anhId: photoId }).expect(409);
      await api(ctx.app, engineer).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: draft.id, anhId: safetyPhoto.id }).expect(400);
      await api(ctx.app, engineer).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: foreign.id, anhId: photoId }).expect(404);
      // Người dự án B có quyền lập nhật ký của B nhưng không thấy ảnh của A.
      await api(ctx.app, outsider).post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: foreign.id, anhId: photoId }).expect(404);
      expect(await ctx.prisma.attachment.count({ where: { entityType: 'SiteDiary', entityId: { in: [draft.id, sent.id, foreign.id] } } })).toBe(0);
    });
  });
});
