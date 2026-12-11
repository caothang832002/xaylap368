// M24-2 (docs/57 mục 3.2, 4.1, 4.6, 4.7, 8; kiểm thử M24 số 1, 2, 3, 11, 13, 14, 15): cổng nhận sự kiện camera /api/camera-ingest/*,
// ký HMAC, chống phát lại, lô sự kiện, ảnh minh chứng, nhịp, tiến trình mất tín hiệu và thời hạn lưu, tài liệu OpenAPI, bộ giả lập.
// Mọi dữ liệu là dữ liệu giả; không có camera thật.
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { DEFAULT_CAMERA_CONFIG } from '../../app/server/src/camera/camera-config.js';
import { CAMERA_EVENT_KINDS, EVENT_DATA_SCHEMAS, parseEvent } from '../../app/server/src/camera/camera-event-schema.js';
import { detectImage } from '../../app/server/src/camera/camera-image.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import { applyCameraRetention, checkCameraSignals, inWorkingHours, workingMinutesBetween } from '../../app/server/src/camera/camera-jobs.js';
import { buildCameraOpenApi } from '../../app/server/src/camera/camera-openapi.js';
import { FAKE_PNG, buildScenarioRequests, signedRequest, type Scenario, type SignedRequest } from '../../app/server/src/camera/camera-simulator.js';
import { HEADER_EVENT_KEY, signWithKeyHash, signWithSecret } from '../../app/server/src/camera/camera-signing.js';
import { createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const scenarioFile = new URL('../../data/gia-lap/m24-kich-ban-su-kien-camera.json', import.meta.url);
const loadScenario = () => JSON.parse(readFileSync(scenarioFile, 'utf8')) as Scenario;

describe('M24-2: lược đồ, chữ ký, ảnh, giờ làm việc, OpenAPI (không cần cơ sở dữ liệu)', () => {
  const base = { eventKey: 'k1', maCamera: 'C1', batDau: '2026-12-02T01:00:00.000Z' };

  it('chữ ký: khóa ký là băm của bí mật; bí mật và băm cho cùng chữ ký; đổi thân hay đường dẫn thì chữ ký đổi', () => {
    const key = generateCameraKey();
    const a = signWithSecret(key.secret, 'POST', '/api/camera-ingest/events', '1700000000000', '{"a":1}');
    expect(a).toBe(signWithKeyHash(key.keyHash, 'POST', '/api/camera-ingest/events', '1700000000000', '{"a":1}'));
    expect(a).not.toBe(signWithSecret(key.secret, 'POST', '/api/camera-ingest/events', '1700000000000', '{"a":2}'));
    expect(a).not.toBe(signWithSecret(key.secret, 'POST', '/api/camera-ingest/heartbeat', '1700000000000', '{"a":1}'));
  });

  it('số 11: lược đồ sự kiện chặt — trường danh tính, mã người, đặc trưng khuôn mặt, trường lạ đều bị từ chối', () => {
    expect(parseEvent({ ...base, loai: 'DEM_NGUOI', soLieu: { soNguoi: 3 } }).ok).toBe(true);
    for (const extra of ['danhTinh', 'maNguoi', 'khuonMat', 'dacTrungKhuonMat', 'hoTen', 'bienSo']) {
      expect(parseEvent({ ...base, loai: 'DEM_NGUOI', soLieu: { soNguoi: 3 }, [extra]: 'x' }).ok, `${extra} ở khung`).toBe(false);
      expect(parseEvent({ ...base, loai: 'DEM_NGUOI', soLieu: { soNguoi: 3, [extra]: 'x' } }).ok, `${extra} ở số liệu`).toBe(false);
    }
    expect(parseEvent({ ...base, loai: 'KHONG_MU', soLieu: { soNguoi: 1, nguoi: [{ id: 1 }] } }).ok).toBe(false);
    // Không lược đồ nào có trường định danh.
    for (const kind of CAMERA_EVENT_KINDS) expect(JSON.stringify(EVENT_DATA_SCHEMAS[kind].safeParse({ danhTinh: 'x' }).success)).toBe('false');
  });

  it('số liệu theo loại: xe cần chiều và loại xe; máy cần trạng thái; kết thúc không được trước bắt đầu', () => {
    expect(parseEvent({ ...base, loai: 'XE_QUA_VACH', soLieu: { chieu: 'VAO', loaiXe: 'XE_TAI_BEN' } }).ok).toBe(true);
    expect(parseEvent({ ...base, loai: 'XE_QUA_VACH', soLieu: { chieu: 'TRAI', loaiXe: 'XE_TAI_BEN' } }).ok).toBe(false);
    expect(parseEvent({ ...base, loai: 'MAY_HOAT_DONG', soLieu: { trangThai: 'CHAY', soGiay: 60 } }).ok).toBe(true);
    expect(parseEvent({ ...base, loai: 'MAY_HOAT_DONG', soLieu: { trangThai: 'NGU' } }).ok).toBe(false);
    expect(parseEvent({ ...base, loai: 'MAT_TIN_HIEU', soLieu: {}, ketThuc: '2026-12-02T00:00:00.000Z' }).ok).toBe(false);
    expect(parseEvent({ ...base, loai: 'LOAI_LA', soLieu: {} }).ok).toBe(false);
    expect(parseEvent({ ...base, loai: 'DEM_NGUOI', soLieu: { soNguoi: 3 }, doTinCayBp: 10_001 }).ok).toBe(false);
  });

  it('số 2: nhận dạng ảnh theo nội dung thật, không theo đuôi tệp', () => {
    expect(detectImage(FAKE_PNG)?.mime).toBe('image/png');
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1), Buffer.from([0xff, 0xd9])]);
    expect(detectImage(jpeg)?.mime).toBe('image/jpeg');
    expect(detectImage(Buffer.from('đây là văn bản đặt tên .jpg, không phải ảnh'))).toBeNull();
    expect(detectImage(jpeg.subarray(0, jpeg.length - 2))).toBeNull(); // thiếu đuôi: bị cắt
    expect(detectImage(FAKE_PNG.subarray(0, 30))).toBeNull();
  });

  it('số phút làm việc bị bỏ lỡ chỉ tính trong giờ làm việc theo giờ Việt Nam', () => {
    const hours = { tu: '06:00', den: '18:00' };
    // 17:30 hôm trước (10:30Z) đến 06:30 sáng nay (23:30Z hôm trước) = 30 + 30 phút
    expect(workingMinutesBetween(new Date('2026-12-09T10:30:00Z'), new Date('2026-12-09T23:30:00Z'), hours)).toBe(60);
    expect(workingMinutesBetween(new Date('2026-12-10T00:30:00Z'), new Date('2026-12-10T03:00:00Z'), hours)).toBe(150);
    expect(inWorkingHours(new Date('2026-12-10T03:00:00Z'), hours)).toBe(true);
    expect(inWorkingHours(new Date('2026-12-10T16:00:00Z'), hours)).toBe(false); // 23:00 giờ Việt Nam
  });

  it('số 15: kịch bản giả lập có đủ mọi loại sự kiện (CAM-3 thêm che, lệch, mờ); chuỗi yêu cầu ký đúng và eventKey ổn định giữa các lần chạy', () => {
    const scenario = loadScenario();
    expect([...new Set(scenario.suKien.map((e) => e.loai))].sort()).toEqual([...CAMERA_EVENT_KINDS].sort());
    for (const e of scenario.suKien) {
      expect(parseEvent({ eventKey: e.khoa, maCamera: e.maCamera, loai: e.loai, batDau: '2026-12-02T01:00:00.000Z', soLieu: e.soLieu }).ok, e.khoa).toBe(true);
    }
    const key = generateCameraKey();
    const first = buildScenarioRequests(scenario, key.secret, new Date('2026-12-02T03:00:00Z'));
    const again = buildScenarioRequests(scenario, key.secret, new Date('2026-12-02T05:00:00Z'));
    expect(first.length).toBe(1 + 1 + scenario.suKien.filter((e) => e.anh).length);
    const keysOf = (r: SignedRequest[]) => (JSON.parse(r[1]!.body.toString()) as { suKien: { eventKey: string }[] }).suKien.map((e) => e.eventKey);
    expect(keysOf(first)).toEqual(keysOf(again));
    for (const r of first) {
      expect(r.headers['x-camera-signature']).toBe(signWithKeyHash(key.keyHash, r.method, r.path, r.headers['x-camera-timestamp']!, r.body));
    }
    expect(new Set(first.map((r) => r.headers['x-camera-signature'])).size).toBe(first.length);
  });

  it('số 3 (khung): tài liệu OpenAPI sinh từ lược đồ, có đủ bốn đường dẫn và ba tiêu đề ký, không có từ khóa bí mật', () => {
    const doc = buildCameraOpenApi();
    expect(Object.keys(doc.paths).sort()).toEqual(['/config', '/events', '/heartbeat', '/snapshots']);
    const text = JSON.stringify(doc);
    for (const h of ['x-camera-analyzer', 'x-camera-timestamp', 'x-camera-signature']) expect(text).toContain(h);
    for (const kind of CAMERA_EVENT_KINDS) expect(text).toContain(kind);
    expect(text).not.toMatch(/xl368cam_|password|matKhau|rtsp:/i);
    expect(JSON.stringify(doc.paths['/events'].post['x-schemaSuKien'])).toContain('"additionalProperties":false');
  });

  it('bảng nhận sự kiện không có cột danh tính, đặc trưng khuôn mặt, IP hay địa chỉ luồng', () => {
    const sql = readFileSync(new URL('../../app/server/prisma/migrations/20261203010000_viec_m24_2_camera_su_kien/migration.sql', import.meta.url), 'utf8');
    const cols = [...sql.matchAll(/^\s+"(\w+)" /gm)].map((m) => m[1]!.toLowerCase());
    for (const banned of ['ip', 'ipaddress', 'password', 'username', 'rtsp', 'streamurl', 'url', 'identity', 'facehash', 'faceembedding', 'personid', 'plate', 'licenseplate']) expect(cols).not.toContain(banned);
  });
});

describe.skipIf(!hasDatabase)('M24-2: cổng nhận sự kiện qua HTTP', () => {
  let ctx: TestApp;
  let admin: TestUser;
  let projectA: string;
  let projectB: string;
  let analyzer: { id: string; code: string; secret: string; keyHash: string };
  let other: { id: string; code: string; secret: string };
  let cam1: { id: string; code: string };
  let cam2: { id: string; code: string };
  let otherCam: { id: string; code: string };
  const now = () => new Date();
  let seq = 0;

  async function makeAnalyzer(status: 'HOAT_DONG' | 'TAM_TAT' | 'THU_HOI' = 'HOAT_DONG') {
    const key = generateCameraKey();
    const row = await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập', keyHash: key.keyHash, keyPrefix: key.keyPrefix, status } });
    return { id: row.id, code: row.code, secret: key.secret, keyHash: key.keyHash };
  }
  async function makeCamera(analyzerId: string, extra: { periods?: { projectId: string; from: string; to?: string }[] } = {}) {
    const row = await ctx.prisma.camera.create({
      data: {
        code: uniq('CAM'),
        name: 'Camera giả lập',
        analyzerId,
        channelNo: 1,
        purposes: ['ANH_TIEN_DO'],
        periods: { create: (extra.periods ?? []).map((p) => ({ projectId: p.projectId, fromDate: new Date(p.from), toDate: p.to ? new Date(p.to) : null })) },
      },
    });
    return { id: row.id, code: row.code };
  }
  /** Gửi yêu cầu đã ký thật qua HTTP (mỗi yêu cầu một dấu thời gian riêng). */
  async function send(a: { code: string; secret: string }, method: 'GET' | 'POST', path: string, body: Buffer | string | object, contentType: string | null = 'application/json', extra: Record<string, string> = {}, at = now()) {
    const payload = typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body;
    seq += 1;
    const signed = signedRequest(a.secret, a.code, method, `/api/camera-ingest/${path}`, method === 'GET' ? '' : payload, contentType, new Date(at.getTime() + seq), extra);
    return deliver(signed);
  }
  function deliver(signed: SignedRequest) {
    const server = ctx.app.getHttpServer();
    const req = signed.method === 'GET' ? request(server).get(signed.path) : request(server).post(signed.path);
    for (const [k, v] of Object.entries(signed.headers)) req.set(k, v);
    // Gửi đúng từng byte đã ký (không để bộ gửi tự đổi Buffer thành JSON).
    return signed.method === 'GET' ? req : req.serialize((b: unknown) => b as string).send(signed.body as never);
  }
  const ev = (cam: { code: string }, over: Record<string, unknown> = {}) => ({
    eventKey: uniq('ev'),
    maCamera: cam.code,
    loai: 'DEM_NGUOI',
    batDau: new Date(Date.now() - 60_000).toISOString(),
    soLieu: { soNguoi: 4 },
    doTinCayBp: 8000,
    ...over,
  });
  const batch = (events: unknown[]) => ({ guiLuc: new Date().toISOString(), suKien: events });

  beforeAll(async () => {
    ctx = await createTestApp();
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    projectA = await createProject(ctx.prisma, 'Dự án Camera Nhận A');
    projectB = await createProject(ctx.prisma, 'Dự án Camera Nhận B');
    analyzer = await makeAnalyzer();
    other = await makeAnalyzer();
    cam1 = await makeCamera(analyzer.id, { periods: [{ projectId: projectA, from: '2020-01-01' }] });
    cam2 = await makeCamera(analyzer.id, { periods: [{ projectId: projectA, from: '2020-01-01', to: '2020-06-30' }] });
    otherCam = await makeCamera(other.id);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('số 1: yêu cầu thiếu tiêu đề, máy lạ, chữ ký sai, dấu thời gian lệch 6 phút đều bị từ chối và ghi nhật ký kỹ thuật không có thân yêu cầu', async () => {
    const server = ctx.app.getHttpServer();
    await request(server).post('/api/camera-ingest/events').send(batch([ev(cam1)])).expect(401);
    const body = JSON.stringify(batch([ev(cam1)]));
    const good = signedRequest(analyzer.secret, 'KHONG-CO-MAY-NAY', 'POST', '/api/camera-ingest/events', body, 'application/json', now());
    await deliver(good).expect(401);
    // Chữ ký của máy khác.
    await deliver(signedRequest(other.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', now())).expect(401);
    // Thân bị đổi sau khi ký.
    const tampered = signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', now());
    tampered.body = Buffer.from(body.replace('DEM_NGUOI', 'KHONG_MU'));
    await deliver(tampered).expect(401);
    // Lệch dấu thời gian quá 5 phút (cả hai hướng).
    await send(analyzer, 'POST', 'events', batch([ev(cam1)]), 'application/json', {}, new Date(Date.now() - 6 * 60_000)).then((r) => expect(r.status).toBe(401));
    await send(analyzer, 'POST', 'events', batch([ev(cam1)]), 'application/json', {}, new Date(Date.now() + 6 * 60_000)).then((r) => expect(r.status).toBe(401));
    const logs = await ctx.prisma.cameraIngestRejection.findMany({ where: { analyzerId: analyzer.id } });
    expect(logs.map((l) => l.reason)).toEqual(expect.arrayContaining(['SAI_CHU_KY', 'LECH_THOI_GIAN']));
    expect(JSON.stringify(logs)).not.toContain('DEM_NGUOI');
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: analyzer.id } })).toBe(0);
  });

  it('số 1: chữ ký đã dùng không dùng lại được trong 10 phút', async () => {
    const body = JSON.stringify(batch([ev(cam1)]));
    const signed = signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', now());
    const first = await deliver(signed);
    expect(first.status).toBe(201);
    await deliver(signed).expect(401);
    expect((await ctx.prisma.cameraIngestRejection.findMany({ where: { analyzerId: analyzer.id, reason: 'PHAT_LAI' } })).length).toBeGreaterThan(0);
  });

  it('số 1: máy tạm tắt hoặc thu hồi bị từ chối mọi yêu cầu; đổi khóa làm bí mật cũ hết hiệu lực', async () => {
    const paused = await makeAnalyzer('TAM_TAT');
    const revoked = await makeAnalyzer('THU_HOI');
    for (const m of [paused, revoked]) {
      await send(m, 'POST', 'events', batch([ev({ code: 'X' })])).then((r) => expect(r.status).toBe(403));
      await send(m, 'GET', 'config', '', null).then((r) => expect(r.status).toBe(403));
    }
    const rotating = await makeAnalyzer();
    await send(rotating, 'GET', 'config', '', null).then((r) => expect(r.status).toBe(200));
    const fresh = generateCameraKey();
    await ctx.prisma.cameraAnalyzer.update({ where: { id: rotating.id }, data: { keyHash: fresh.keyHash, keyPrefix: fresh.keyPrefix } });
    await send(rotating, 'GET', 'config', '', null).then((r) => expect(r.status).toBe(401));
    await send({ code: rotating.code, secret: fresh.secret }, 'GET', 'config', '', null).then((r) => expect(r.status).toBe(200));
  });

  it('giới hạn tần suất theo máy: vượt 20 yêu cầu/giây bị trả 429', async () => {
    const busy = await makeAnalyzer();
    const results = await Promise.all(Array.from({ length: 30 }, () => send(busy, 'GET', 'config', '', null).then((r) => r.status)));
    expect(results.filter((s) => s === 200).length).toBeLessThanOrEqual(DEFAULT_CAMERA_CONFIG.gioiHanYeuCauMoiGiay);
    expect(results).toContain(429);
  });

  it('số 2: lô có sự kiện sai vẫn nhận sự kiện đúng; gửi lại cùng eventKey không tạo trùng', async () => {
    const good = ev(cam1);
    const bad = ev(cam1, { soLieu: { soNguoi: 4, danhTinh: 'abc' } });
    const wrongCam = ev(otherCam);
    const res = await send(analyzer, 'POST', 'events', batch([good, bad, wrongCam, { rac: true }]));
    expect(res.status).toBe(201);
    expect(res.body.nhanMoi).toBe(1);
    expect(res.body.loi.map((l: { chiSo: number }) => l.chiSo).sort()).toEqual([1, 2, 3]);
    expect(JSON.stringify(res.body.loi)).toContain('danhTinh');
    const again = await send(analyzer, 'POST', 'events', batch([good]));
    expect(again.body.nhanMoi).toBe(0);
    expect(again.body.daCo).toBe(1);
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: analyzer.id, eventKey: good.eventKey } })).toBe(1);
    // Hai sự kiện cùng khóa trong một lô: chỉ một bản.
    const dup = ev(cam1);
    const twice = await send(analyzer, 'POST', 'events', batch([dup, dup]));
    expect(twice.body.nhanMoi).toBe(1);
    // Cùng eventKey nhưng máy khác là sự kiện khác (khóa duy nhất theo máy).
    const shared = ev(otherCam, { eventKey: good.eventKey });
    expect((await send(other, 'POST', 'events', batch([shared]))).body.nhanMoi).toBe(1);
  });

  it('số 2: sự kiện trễ trong 72 giờ được nhận, quá 72 giờ và ở tương lai bị từ chối; lô quá 500 sự kiện bị từ chối', async () => {
    const hour = 3_600_000;
    const late = ev(cam1, { batDau: new Date(Date.now() - 71 * hour).toISOString() });
    const tooLate = ev(cam1, { batDau: new Date(Date.now() - 73 * hour).toISOString() });
    const future = ev(cam1, { batDau: new Date(Date.now() + hour).toISOString() });
    const res = await send(analyzer, 'POST', 'events', batch([late, tooLate, future]));
    expect(res.body.nhanMoi).toBe(1);
    expect(res.body.loi).toHaveLength(2);
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: analyzer.id, eventKey: late.eventKey } })).toBe(1);
    const many = Array.from({ length: 501 }, () => ev(cam1));
    await send(analyzer, 'POST', 'events', batch(many)).then((r) => expect(r.status).toBe(400));
    await send(analyzer, 'POST', 'events', Buffer.alloc(1_100_000, 32)).then((r) => expect(r.status).toBe(413));
    await send(analyzer, 'POST', 'events', '{không phải json').then((r) => expect(r.status).toBe(400));
  });

  it('gán dự án theo thời kỳ camera tại thời điểm bắt đầu; ngoài mọi thời kỳ thì không có dự án và BO_QUA', async () => {
    const inside = ev(cam2, { batDau: new Date('2020-03-01T03:00:00Z').toISOString() });
    // quá cũ để nhận (72 giờ) nên thử bằng camera có thời kỳ hôm nay
    const camToday = await makeCamera(analyzer.id, { periods: [{ projectId: projectB, from: '2020-01-01' }] });
    const e = ev(camToday);
    const outside = ev(cam2); // thời kỳ của cam2 đã đóng từ 2020
    expect(inside).toBeTruthy();
    const res = await send(analyzer, 'POST', 'events', batch([e, outside]));
    expect(res.body.nhanMoi).toBe(2);
    const a = await ctx.prisma.cameraEvent.findFirstOrThrow({ where: { analyzerId: analyzer.id, eventKey: e.eventKey } });
    const b = await ctx.prisma.cameraEvent.findFirstOrThrow({ where: { analyzerId: analyzer.id, eventKey: outside.eventKey } });
    expect(a.projectId).toBe(projectB);
    expect(a.status).toBe('DA_TONG_HOP'); // M24-3: đếm người được tổng hợp ngay khi nhận
    expect(b.projectId).toBeNull();
    expect(b.status).toBe('BO_QUA');
    expect(b.skipReason).toBe('NGOAI_THOI_KY');
    expect(a.source).toBe('MAY_PHAN_TICH');
    expect(a.receivedAt.getTime()).toBeGreaterThan(a.startedAt.getTime());
  });

  it('số 2: ảnh minh chứng — nhận ảnh thật, lưu băm, nguồn CAMERA, thuộc dự án của sự kiện; ảnh giả định dạng bị từ chối', async () => {
    const e = ev(cam1, { loai: 'KHONG_MU', soLieu: { soNguoi: 1 } });
    await send(analyzer, 'POST', 'events', batch([e]));
    const hdr = { [HEADER_EVENT_KEY]: e.eventKey };
    const ok = await send(analyzer, 'POST', 'snapshots', FAKE_PNG, 'image/png', hdr);
    expect(ok.status).toBe(201);
    expect(ok.body.daCo).toBe(false);
    const att = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(att.captureSource).toBe('CAMERA');
    expect(att.entityType).toBe('CameraEvent');
    expect(att.projectId).toBe(projectA);
    expect(att.sha256).toBe(ok.body.sha256);
    expect(att.mimeType).toBe('image/png');
    expect((await readFile(join(uploadDir(), att.storageKey))).equals(FAKE_PNG)).toBe(true);
    // Gửi lại cùng ảnh: không tạo bản ghi mới.
    const again = await send(analyzer, 'POST', 'snapshots', FAKE_PNG, 'image/png', hdr);
    expect(again.body.daCo).toBe(true);
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'CameraEvent', entityId: att.entityId } })).toBe(1);
    // Đuôi .jpg nhưng nội dung là văn bản: bị từ chối.
    await send(analyzer, 'POST', 'snapshots', Buffer.from('anh-gia.jpg - khong phai anh that, chi la van ban dai du muc toi thieu'), 'image/jpeg', hdr).then((r) => expect(r.status).toBe(415));
    // Khai JPEG nhưng nội dung PNG.
    await send(analyzer, 'POST', 'snapshots', FAKE_PNG, 'image/jpeg', hdr).then((r) => expect(r.status).toBe(415));
    // Quá 2 MB.
    await send(analyzer, 'POST', 'snapshots', Buffer.alloc(2 * 1024 * 1024 + 10, 1), 'image/jpeg', hdr).then((r) => expect(r.status).toBe(413));
    // Chưa có sự kiện; thiếu tiêu đề; sự kiện của máy khác.
    await send(analyzer, 'POST', 'snapshots', FAKE_PNG, 'image/png', { [HEADER_EVENT_KEY]: 'khong-co' }).then((r) => expect(r.status).toBe(404));
    await send(analyzer, 'POST', 'snapshots', FAKE_PNG, 'image/png').then((r) => expect(r.status).toBe(400));
    await send(other, 'POST', 'snapshots', FAKE_PNG, 'image/png', hdr).then((r) => expect(r.status).toBe(404));
    // Tối đa 3 ảnh khác nhau cho một sự kiện.
    const variant = (n: number) => Buffer.concat([FAKE_PNG.subarray(0, FAKE_PNG.length - 12), Buffer.from(`tEXt${n}`), FAKE_PNG.subarray(FAKE_PNG.length - 12)]);
    expect((await send(analyzer, 'POST', 'snapshots', variant(1), 'image/png', hdr)).status).toBe(201);
    expect((await send(analyzer, 'POST', 'snapshots', variant(2), 'image/png', hdr)).status).toBe(201);
    expect((await send(analyzer, 'POST', 'snapshots', variant(3), 'image/png', hdr)).status).toBe(422);
  });

  it('số 3: GET config chỉ trả camera của chính máy gọi và không có mật khẩu, tài khoản, địa chỉ luồng, IP, băm khóa hay mã dự án', async () => {
    await ctx.prisma.cameraZone.create({ data: { zoneKey: crypto.randomUUID(), cameraId: cam1.id, name: 'Cổng chính', kind: 'VACH_CONG', geometry: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }], vehicleTypes: ['XE_TAI_BEN'], activeWindows: [] } });
    const res = await send(analyzer, 'GET', 'config', '', null);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    const codes = (res.body.cameras as { maCamera: string }[]).map((c) => c.maCamera);
    expect(codes).toEqual(expect.arrayContaining([cam1.code, cam2.code]));
    expect(codes).not.toContain(otherCam.code);
    expect(res.body.cameras.find((c: { maCamera: string }) => c.maCamera === cam1.code).vung).toHaveLength(1);
    for (const secretish of [analyzer.keyHash, analyzer.secret, projectA, 'keyHash', 'password', 'matKhau', 'rtsp', 'ipAddress', 'username']) expect(text).not.toContain(secretish);
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(res.body.nguong.nhanTreGio).toBe(72);
  });

  it('OpenAPI công khai không cần đăng nhập và khớp mã', async () => {
    const res = await request(ctx.app.getHttpServer()).get('/api/camera-ingest/openapi.json').expect(200);
    expect(Object.keys(res.body.paths).sort()).toEqual(['/config', '/events', '/heartbeat', '/snapshots']);
  });

  it('số 14: nhịp ghi tải máy; máy không có nhịp quá 10 phút thành MAT_KET_NOI có nhắc, gọi lại được thì HOAT_DONG', async () => {
    const m = await makeAnalyzer();
    const c = await makeCamera(m.id);
    const hb = await send(m, 'POST', 'heartbeat', { guiLuc: new Date().toISOString(), phienBanGoi: 'gia-lap-1', cameras: [{ maCamera: c.code, coTinHieu: true, fps: 5 }, { maCamera: 'KHONG-CO', coTinHieu: true }], tai: { cpuPct: 20, diaPct: 30 }, suKienDangCho: 3 });
    expect(hb.status).toBe(201);
    const row = await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.lastHeartbeatAt).not.toBeNull();
    expect(row.packageVersion).toBe('gia-lap-1');
    const beat = await ctx.prisma.cameraHeartbeat.findUniqueOrThrow({ where: { analyzerId: m.id } });
    expect(beat.pendingEvents).toBe(3);
    expect(JSON.stringify(beat.cameras)).not.toContain('KHONG-CO');
    await send(m, 'POST', 'heartbeat', { guiLuc: 'sai', cameras: [], tai: { cpuPct: 1, diaPct: 1 } }).then((r) => expect(r.status).toBe(400));

    const later = new Date(row.lastHeartbeatAt!.getTime() + 9 * 60_000);
    await checkCameraSignals(ctx.prisma, later, DEFAULT_CAMERA_CONFIG);
    expect((await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('HOAT_DONG');
    const lost = new Date(row.lastHeartbeatAt!.getTime() + 11 * 60_000);
    await checkCameraSignals(ctx.prisma, lost, DEFAULT_CAMERA_CONFIG);
    expect((await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('MAT_KET_NOI');
    const log = await ctx.prisma.cameraSignalLog.findFirstOrThrow({ where: { subjectType: 'MAY_PHAN_TICH', subjectId: m.id } });
    expect(log).toMatchObject({ fromStatus: 'HOAT_DONG', toStatus: 'MAT_KET_NOI', reminder: true });
    await send(m, 'GET', 'config', '', null).then((r) => expect(r.status).toBe(200));
    expect((await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('HOAT_DONG');
  });

  it('số 14: camera không có tín hiệu quá 2 giờ làm việc thành MAT_TIN_HIEU có nhắc; nghỉ đêm không tính; báo mất rồi có lại theo sự kiện', async () => {
    const m = await makeAnalyzer();
    const c = await makeCamera(m.id);
    const idle = await makeCamera(m.id);
    const night = await makeCamera(m.id);
    const at = (iso: string) => new Date(iso);
    await ctx.prisma.camera.update({ where: { id: c.id }, data: { lastSignalAt: at('2026-12-10T00:30:00Z') } }); // 07:30
    await ctx.prisma.camera.update({ where: { id: idle.id }, data: { lastSignalAt: at('2026-12-10T02:30:00Z') } }); // 09:30
    await ctx.prisma.camera.update({ where: { id: night.id }, data: { lastSignalAt: at('2026-12-09T10:30:00Z') } }); // 17:30 hôm trước
    await ctx.prisma.cameraAnalyzer.update({ where: { id: m.id }, data: { lastHeartbeatAt: at('2026-12-10T03:00:00Z') } });
    // 06:30 sáng: camera `night` chỉ bỏ lỡ 60 phút làm việc (17:30–18:00 và 06:00–06:30) nên chưa báo mất.
    await checkCameraSignals(ctx.prisma, at('2026-12-09T23:30:00Z'), DEFAULT_CAMERA_CONFIG);
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: night.id } })).status).toBe('HOAT_DONG');
    await checkCameraSignals(ctx.prisma, at('2026-12-10T03:00:00Z'), DEFAULT_CAMERA_CONFIG); // 10:00
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('MAT_TIN_HIEU');
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: idle.id } })).status).toBe('HOAT_DONG');
    const log = await ctx.prisma.cameraSignalLog.findFirstOrThrow({ where: { subjectType: 'CAMERA', subjectId: c.id } });
    expect(log).toMatchObject({ toStatus: 'MAT_TIN_HIEU', reminder: true });
    // Camera báo mất rồi có lại tín hiệu qua sự kiện của máy phân tích.
    const lostEv = ev(c, { loai: 'MAT_TIN_HIEU', soLieu: {}, doTinCayBp: undefined });
    await send(m, 'POST', 'events', batch([lostEv]));
    expect((await ctx.prisma.camera.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('MAT_TIN_HIEU');
    await send(m, 'POST', 'events', batch([ev(c, { loai: 'CO_TIN_HIEU_LAI', soLieu: {}, doTinCayBp: undefined, batDau: new Date().toISOString() })]));
    const back = await ctx.prisma.camera.findUniqueOrThrow({ where: { id: c.id } });
    expect(back.status).toBe('HOAT_DONG');
    expect(back.lastSignalAt).not.toBeNull();
  });

  it('số 13: tiến trình thời hạn lưu xóa ảnh cảnh báo chưa xác nhận sau 30 ngày, giữ ảnh đã chuyển quan sát và ảnh nhật ký đang dùng chung tệp; sự kiện còn lại với cờ photosExpired', async () => {
    const m = await makeAnalyzer();
    const c = await makeCamera(m.id, { periods: [{ projectId: projectA, from: '2020-01-01' }] });
    const keys = { old: uniq('old'), confirmed: uniq('cf'), fresh: uniq('fr'), diary: uniq('di'), progress: uniq('tp') };
    await send(m, 'POST', 'events', batch([
      ev(c, { eventKey: keys.old, loai: 'KHONG_MU', soLieu: { soNguoi: 1 } }),
      ev(c, { eventKey: keys.confirmed, loai: 'KHONG_MU', soLieu: { soNguoi: 1 } }),
      ev(c, { eventKey: keys.fresh, loai: 'KHONG_MU', soLieu: { soNguoi: 1 } }),
      ev(c, { eventKey: keys.diary, loai: 'ANH_TIEN_DO', soLieu: {} }),
      ev(c, { eventKey: keys.progress, loai: 'ANH_TIEN_DO', soLieu: {} }),
    ]));
    const photoOf: Record<string, { id: string; storageKey: string }> = {};
    for (const k of Object.values(keys)) {
      const variant = Buffer.concat([FAKE_PNG.subarray(0, FAKE_PNG.length - 12), Buffer.from(`tEXt${k}`), FAKE_PNG.subarray(FAKE_PNG.length - 12)]);
      const r = await send(m, 'POST', 'snapshots', variant, 'image/png', { [HEADER_EVENT_KEY]: k });
      expect(r.status).toBe(201);
      photoOf[k] = { id: r.body.id, storageKey: (await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: r.body.id } })).storageKey };
    }
    // Nhật ký đã chọn ảnh của sự kiện `diary`: tệp đính kèm khác trỏ cùng tệp.
    const diaryFile = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: photoOf[keys.diary]!.id } });
    await ctx.prisma.attachment.create({ data: { projectId: projectA, entityType: 'SiteDiary', entityId: crypto.randomUUID(), fileName: diaryFile.fileName, mimeType: diaryFile.mimeType, size: diaryFile.size, sha256: diaryFile.sha256, storageKey: diaryFile.storageKey, captureSource: 'CAMERA' } });
    const days = (n: number) => new Date(Date.now() - n * 86_400_000);
    await ctx.prisma.cameraEvent.updateMany({ where: { analyzerId: m.id, eventKey: { in: [keys.old, keys.confirmed] } }, data: { startedAt: days(40), endedAt: days(40) } });
    await ctx.prisma.cameraEvent.updateMany({ where: { analyzerId: m.id, eventKey: keys.confirmed }, data: { status: 'DA_CHUYEN_M23' } });
    await ctx.prisma.cameraEvent.updateMany({ where: { analyzerId: m.id, eventKey: { in: [keys.progress, keys.diary] } }, data: { startedAt: days(400), endedAt: days(400), status: 'MOI' } }); // M24-3 tổng hợp ngay khi nhận; đưa về MOI để thử cả nhánh chưa tổng hợp
    const exists = async (key: string) => access(join(uploadDir(), photoOf[key]!.storageKey)).then(() => true, () => false);

    const result = await applyCameraRetention(ctx.prisma, new Date(), DEFAULT_CAMERA_CONFIG);
    expect(result.anhDaXoa).toBeGreaterThanOrEqual(3);
    // Ảnh cảnh báo chưa xác nhận 40 ngày: xóa bản ghi và tệp.
    expect(await ctx.prisma.attachment.count({ where: { id: photoOf[keys.old]!.id } })).toBe(0);
    expect(await exists(keys.old)).toBe(false);
    const oldEvent = await ctx.prisma.cameraEvent.findFirstOrThrow({ where: { analyzerId: m.id, eventKey: keys.old } });
    expect(oldEvent.photosExpired).toBe(true);
    // Đã chuyển thành quan sát (xác nhận): giữ.
    expect(await ctx.prisma.attachment.count({ where: { id: photoOf[keys.confirmed]!.id } })).toBe(1);
    expect(await exists(keys.confirmed)).toBe(true);
    // Mới (chưa quá 30 ngày): giữ.
    expect(await exists(keys.fresh)).toBe(true);
    // Ảnh tiến độ 400 ngày (quá 12 tháng): xóa; ảnh tiến độ đã vào nhật ký: bản ghi camera mất nhưng tệp ở lại cho nhật ký.
    expect(await exists(keys.progress)).toBe(false);
    expect(await exists(keys.diary)).toBe(true);
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'CameraEvent', entityId: diaryFile.entityId } })).toBe(0);
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'SiteDiary', storageKey: diaryFile.storageKey } })).toBe(1);
    // Chạy lại: không xóa thêm gì.
    expect((await applyCameraRetention(ctx.prisma, new Date(), DEFAULT_CAMERA_CONFIG)).anhDaXoa).toBe(0);
    // Sự kiện thô quá hạn đã tổng hợp thì xóa; chưa tổng hợp (MOI) thì giữ.
    await ctx.prisma.cameraEvent.updateMany({ where: { analyzerId: m.id, eventKey: keys.progress }, data: { status: 'DA_TONG_HOP' } });
    expect((await applyCameraRetention(ctx.prisma, new Date(), DEFAULT_CAMERA_CONFIG)).suKienDaXoa).toBeGreaterThanOrEqual(1);
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: m.id, eventKey: keys.progress } })).toBe(0);
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: m.id, eventKey: keys.diary } })).toBe(1);
  });

  it('tiến trình theo yêu cầu: chỉ người cấu hình camera chạy được', async () => {
    const chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    await request(ctx.app.getHttpServer()).post('/api/camera/tien-trinh').set('Authorization', `Bearer ${chief.token}`).expect(403);
    const res = await request(ctx.app.getHttpServer()).post('/api/camera/tien-trinh').set('Authorization', `Bearer ${admin.token}`);
    expect(res.status).toBe(201);
    expect(res.body.luuTru).toBeDefined();
  });

  it('số 15: bộ giả lập phát đủ mọi loại sự kiện ký đúng; chạy lại cùng kịch bản không tạo trùng', async () => {
    const m = await makeAnalyzer();
    const scenario = loadScenario();
    const suffix = uniq('s');
    const renamed: Scenario = JSON.parse(JSON.stringify(scenario).replaceAll('CAM-GIA-LAP', `CAM-${suffix}`).replaceAll(scenario.tienTo, `${scenario.tienTo}-${suffix}`)) as Scenario;
    renamed.maMayPhanTich = m.code;
    for (const code of [...new Set(renamed.suKien.map((e) => e.maCamera))]) await ctx.prisma.camera.create({ data: { code, name: 'Camera giả lập', analyzerId: m.id, channelNo: 1, purposes: ['ANH_TIEN_DO'], periods: { create: [{ projectId: projectA, fromDate: new Date('2020-01-01') }] } } });
    const run = async (at: Date) => {
      const out: { status: number; body: Record<string, unknown> }[] = [];
      for (const r of buildScenarioRequests(renamed, m.secret, at)) {
        const res = await deliver(r);
        out.push({ status: res.status, body: res.body });
      }
      return out;
    };
    const first = await run(new Date());
    expect(first.every((r) => r.status === 201), JSON.stringify(first)).toBe(true);
    expect(first[1]!.body.nhanMoi).toBe(renamed.suKien.length);
    expect(first[1]!.body.loi).toEqual([]);
    const stored = await ctx.prisma.cameraEvent.findMany({ where: { analyzerId: m.id } });
    expect([...new Set(stored.map((e) => e.kind))].sort()).toEqual([...CAMERA_EVENT_KINDS].sort());
    expect(stored.every((e) => e.source === 'GIA_LAP' && e.projectId === projectA)).toBe(true);
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'CameraEvent', entityId: { in: stored.map((e) => e.id) }, captureSource: 'CAMERA' } })).toBe(renamed.suKien.filter((e) => e.anh).length);
    const second = await run(new Date(Date.now() + 5));
    expect(second[1]!.body.nhanMoi).toBe(0);
    expect(second[1]!.body.daCo).toBe(renamed.suKien.length);
    expect(await ctx.prisma.cameraEvent.count({ where: { analyzerId: m.id } })).toBe(renamed.suKien.length);
    // Ảnh gửi lại cùng nội dung: không thêm bản ghi.
    expect(second.slice(2).every((r) => r.body.daCo === true)).toBe(true);
  });
});
