// CAM-1 (docs/75): cảnh báo khói, lửa — loại sự kiện KHOI_LUA, cấu hình mặc định tắt, vùng bỏ qua, không gộp theo cửa sổ 10 phút,
// thông báo ngay theo mức độ (kèm chữ cố định PCCC, nối báo vượt cấp CAM-2), lọc theo loại, dòng khói lửa đứng đầu,
// nút Đã kiểm tra – có cháy / báo nhầm (lưu người, giờ, ghi chú), đếm báo nhầm theo camera, máy giả lập và dữ liệu giả lập M24-8b.
// Mọi dữ liệu đều là dữ liệu giả lập; không điều khiển thiết bị nào.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CAMERA_PURPOSES,
  CAMERA_SETTING_KEY,
  CameraConfigInput,
  DEFAULT_CAMERA_CONFIG,
  FIRE_SEVERITIES,
  type CameraConfig,
} from '../../app/server/src/camera/camera-config.js';
import { runCameraEscalations } from '../../app/server/src/camera/camera-escalation.js';
import { CAMERA_EVENT_KINDS, parseEvent } from '../../app/server/src/camera/camera-event-schema.js';
import { generateCameraKey } from '../../app/server/src/camera/camera-keys.js';
import {
  FIRE_DISCLAIMER,
  fireSeverityAtLeast,
  immediateNoticeText,
  transferSafetyEvents,
} from '../../app/server/src/camera/camera-safety.js';
import { buildEventBatch, buildFireSmokeEvent, FAKE_PNG, signedRequest, type Scenario, type SignedRequest } from '../../app/server/src/camera/camera-simulator.js';
import { HEADER_EVENT_KEY } from '../../app/server/src/camera/camera-signing.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('CAM-1: lược đồ, cấu hình, thông báo, máy giả lập (không cần cơ sở dữ liệu)', () => {
  const base = { eventKey: 'k-fire-1', maCamera: 'CAM-GIA-LAP-01', loai: 'KHOI_LUA', batDau: '2026-12-11T04:00:00.000Z' };

  it('CAM-1: KHOI_LUA có trong CAMERA_EVENT_KINDS và mục đích CAMERA_PURPOSES; lược đồ số liệu chặt (mucDo, soGiayDuyTri ≥ 0)', () => {
    expect(CAMERA_EVENT_KINDS).toContain('KHOI_LUA');
    expect(CAMERA_PURPOSES).toContain('KHOI_LUA');
    for (const mucDo of FIRE_SEVERITIES) {
      expect(parseEvent({ ...base, soLieu: { mucDo, soGiayDuyTri: 0 } }).ok).toBe(true);
      expect(parseEvent({ ...base, soLieu: { mucDo, soGiayDuyTri: 15 }, doTinCayBp: 8500 }).ok).toBe(true);
    }
    expect(parseEvent({ ...base, soLieu: { mucDo: 'RAT_CAO', soGiayDuyTri: 5 } }).ok).toBe(false);
    expect(parseEvent({ ...base, soLieu: { mucDo: 'CAO', soGiayDuyTri: -1 } }).ok).toBe(false);
    expect(parseEvent({ ...base, soLieu: { mucDo: 'CAO', soGiayDuyTri: 2.5 } }).ok).toBe(false);
    expect(parseEvent({ ...base, soLieu: { mucDo: 'CAO' } }).ok).toBe(false);
    // Từ chối trường lạ, nguyên nhân suy đoán hay danh tính.
    expect(parseEvent({ ...base, soLieu: { mucDo: 'CAO', soGiayDuyTri: 5, nguyenNhan: 'chập điện' } }).ok).toBe(false);
    expect(parseEvent({ ...base, soLieu: { mucDo: 'CAO', soGiayDuyTri: 5, danhTinh: 'x' } }).ok).toBe(false);
  });

  it('CAM-1: cấu hình mặc định tắt khói lửa và mức thông báo ngay là TRUNG_BINH; cấu hình cũ thiếu khoiLua nhận mặc định', () => {
    expect(DEFAULT_CAMERA_CONFIG.khoiLua).toEqual({ bat: false, mucThongBaoNgay: 'TRUNG_BINH' });
    const old = structuredClone(DEFAULT_CAMERA_CONFIG) as Partial<CameraConfig>;
    delete old.khoiLua;
    const parsed = CameraConfigInput.parse(old);
    expect(parsed.khoiLua).toEqual({ bat: false, mucThongBaoNgay: 'TRUNG_BINH' });
    expect(fireSeverityAtLeast('THAP', 'TRUNG_BINH')).toBe(false);
    expect(fireSeverityAtLeast('TRUNG_BINH', 'TRUNG_BINH')).toBe(true);
    expect(fireSeverityAtLeast('CAO', 'TRUNG_BINH')).toBe(true);
  });

  it('CAM-1: nội dung thông báo ngay có camera, vùng, giờ, mức độ, ảnh và chữ cố định PCCC; không suy đoán nguyên nhân', () => {
    const text = immediateNoticeText({
      kind: 'KHOI_LUA',
      at: new Date('2026-12-11T07:20:00.000Z'),
      cameraCode: 'CAM-GIA-LAP-01',
      cameraName: 'Kho vật tư (giả lập)',
      zone: 'Bãi tập kết',
      people: null,
      projectCode: 'DA-GL-01',
      severity: 'CAO',
      hasPhoto: true,
    });
    expect(text).toContain('CAM-GIA-LAP-01 – Kho vật tư (giả lập)');
    expect(text).toContain('vùng Bãi tập kết');
    expect(text).toContain('14:20 ngày 11/12/2026');
    expect(text).toContain('mức Cao');
    expect(text).toContain('ảnh minh chứng');
    expect(text).toContain(FIRE_DISCLAIMER);
    expect(text).not.toMatch(/chập điện|nguyên nhân|nghi do|danh tính/i);
  });

  it('CAM-1: máy giả lập camera-simulator sinh được sự kiện KHOI_LUA hợp lệ; kịch bản và bộ dữ liệu M24-8b có sự kiện KHOI_LUA', () => {
    const ev = buildFireSmokeEvent({ khoa: 'test-fire', maCamera: 'CAM-GIA-LAP-01', mucDo: 'TRUNG_BINH', soGiayDuyTri: 9 });
    const scenario: Scenario = { tienTo: 'GL-FIRE', maMayPhanTich: 'MAY-GL', suKien: [ev] };
    const batch = buildEventBatch(scenario, new Date('2026-12-11T07:00:00Z'));
    expect(batch.suKien).toHaveLength(1);
    expect(parseEvent(batch.suKien[0])).toMatchObject({ ok: true, data: { mucDo: 'TRUNG_BINH', soGiayDuyTri: 9 } });

    const shortScenario = JSON.parse(readFileSync(new URL('../../data/gia-lap/m24-kich-ban-su-kien-camera.json', import.meta.url), 'utf8')) as Scenario;
    expect(shortScenario.suKien.some((s) => s.loai === 'KHOI_LUA')).toBe(true);
    const weekSpec = JSON.parse(readFileSync(new URL('../../data/gia-lap/m24-camera-tuan.json', import.meta.url), 'utf8')) as {
      tuan: { bienDong: { them?: { loai: string }[] }[] };
    };
    const fireInWeek = weekSpec.tuan.bienDong.flatMap((b) => b.them ?? []).filter((e) => e.loai === 'KHOI_LUA');
    expect(fireInWeek.length).toBeGreaterThanOrEqual(2);
  });
});

describe.skipIf(!hasDatabase)('CAM-1: cảnh báo khói, lửa (PostgreSQL)', () => {
  let ctx: TestApp;
  let projectId: string;
  let admin: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let director: TestUser;
  let analyzer: { id: string; code: string; secret: string };
  let camA: { id: string; code: string };
  let camB: { id: string; code: string };
  let workZone: { zoneKey: string; phienBan: number };
  let weldingZone: { zoneKey: string; phienBan: number };
  let seq = 0;

  function deliver(signed: SignedRequest) {
    const server = ctx.app.getHttpServer();
    const req = signed.method === 'GET' ? request(server).get(signed.path) : request(server).post(signed.path);
    for (const [k, v] of Object.entries(signed.headers)) req.set(k, v);
    return signed.method === 'GET' ? req : req.serialize((b: unknown) => b as string).send(signed.body as never);
  }

  async function sendEvents(events: unknown[]) {
    seq += 1;
    const body = JSON.stringify({ guiLuc: new Date().toISOString(), suKien: events });
    return deliver(signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/events', body, 'application/json', new Date(Date.now() + seq)));
  }

  async function sendPhoto(eventKey: string) {
    seq += 1;
    return deliver(
      signedRequest(analyzer.secret, analyzer.code, 'POST', '/api/camera-ingest/snapshots', FAKE_PNG, 'image/png', new Date(Date.now() + seq), {
        [HEADER_EVENT_KEY]: eventKey,
      }),
    );
  }

  async function setFireConfig(khoiLua: CameraConfig['khoiLua']) {
    const current = (await api(ctx.app, admin).get('/camera/cau-hinh').expect(200)).body as CameraConfig & { macDinh?: unknown };
    const { macDinh: _m, ...rest } = current;
    await api(ctx.app, admin).put('/camera/cau-hinh', { ...rest, khoiLua }).expect(200);
  }

  const rowOf = (eventKey: string) => ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { analyzerId_eventKey: { analyzerId: analyzer.id, eventKey } } });

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, 'Dự án cảnh báo khói lửa (giả lập)');
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    officer = await createUser(ctx.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId }]);
    director = await createUser(ctx.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);

    const key = generateCameraKey();
    const aRow = await ctx.prisma.cameraAnalyzer.create({
      data: { code: uniq('MPT'), name: 'Máy phân tích giả lập CAM-1', keyHash: key.keyHash, keyPrefix: key.keyPrefix },
    });
    analyzer = { id: aRow.id, code: aRow.code, secret: key.secret };

    const createdA = (
      await api(ctx.app, admin)
        .post('/camera/camera', { ma: uniq('CAM'), ten: 'Camera kho vật tư (giả lập)', mayPhanTichId: analyzer.id, soKenh: 1, mucDich: ['AN_TOAN', 'KHOI_LUA'] })
        .expect(201)
    ).body as { id: string; ma: string };
    camA = { id: createdA.id, code: createdA.ma };
    await api(ctx.app, admin).post(`/camera/camera/${camA.id}/thoi-ky`, { duAnId: projectId, tuNgay: '2020-01-01' }).expect(201);

    const createdB = (
      await api(ctx.app, admin)
        .post('/camera/camera', { ma: uniq('CAM'), ten: 'Camera xưởng cốt thép (giả lập)', mayPhanTichId: analyzer.id, soKenh: 2, mucDich: ['KHOI_LUA'] })
        .expect(201)
    ).body as { id: string; ma: string };
    camB = { id: createdB.id, code: createdB.ma };
    await api(ctx.app, admin).post(`/camera/camera/${camB.id}/thoi-ky`, { duAnId: projectId, tuNgay: '2020-01-01' }).expect(201);

    const wz = await ctx.prisma.cameraZone.create({
      data: { zoneKey: randomUUID(), version: 1, cameraId: camA.id, name: 'Kho vật tư chính', kind: 'VUNG_LAM_VIEC', geometry: { diem: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] } },
    });
    workZone = { zoneKey: wz.zoneKey, phienBan: wz.version };
    const ig = await ctx.prisma.cameraZone.create({
      data: { zoneKey: randomUUID(), version: 1, cameraId: camA.id, name: 'Khu hàn cắt (bỏ qua)', kind: 'VUNG_BO_QUA', geometry: { diem: [{ x: 0, y: 0 }, { x: 0.3, y: 0 }, { x: 0.3, y: 0.3 }] } },
    });
    weldingZone = { zoneKey: ig.zoneKey, phienBan: ig.version };
  });

  afterAll(async () => {
    await ctx?.prisma.appSetting.upsert({
      where: { key: CAMERA_SETTING_KEY },
      create: { key: CAMERA_SETTING_KEY, value: DEFAULT_CAMERA_CONFIG as never },
      update: { value: DEFAULT_CAMERA_CONFIG as never },
    });
    await ctx?.close();
  });

  it('CAM-1: mặc định tắt — sự kiện KHOI_LUA gửi vào bị BO_QUA (CHUA_BAT_KHOI_LUA), không tạo quan sát, không gửi thông báo', async () => {
    await setFireConfig({ bat: false, mucThongBaoNgay: 'TRUNG_BINH' });
    const k = uniq('fire-off');
    const res = await sendEvents([
      { eventKey: k, maCamera: camA.code, loai: 'KHOI_LUA', batDau: new Date(Date.now() - 10 * MIN).toISOString(), vung: workZone, soLieu: { mucDo: 'CAO', soGiayDuyTri: 10 }, doTinCayBp: 9000 },
    ]);
    expect(res.status).toBe(201);
    expect(res.body.nhanMoi).toBe(1);
    const ev = await rowOf(k);
    expect(ev).toMatchObject({ status: 'BO_QUA', skipReason: 'CHUA_BAT_KHOI_LUA' });
    expect(await ctx.prisma.safetyObservation.count({ where: { source: 'CAMERA', externalKey: ev.id } })).toBe(0);
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${ev.id}` } })).toBe(0);
  });

  it('CAM-1: khi bật — vùng bỏ qua (khu hàn cắt) vẫn bỏ qua; hai sự kiện KHOI_LUA cách 2 phút KHÔNG gộp; mức THAP không báo ngay, TRUNG_BINH và CAO báo ngay kèm vượt cấp 5 phút', async () => {
    await setFireConfig({ bat: true, mucThongBaoNgay: 'TRUNG_BINH' });
    const t0 = Date.now() - 20 * MIN;
    const kWeld = uniq('fire-weld');
    const kLow = uniq('fire-low');
    const kMed = uniq('fire-med');
    const kHigh = uniq('fire-high');
    const res = await sendEvents([
      { eventKey: kWeld, maCamera: camA.code, loai: 'KHOI_LUA', batDau: new Date(t0).toISOString(), vung: weldingZone, soLieu: { mucDo: 'CAO', soGiayDuyTri: 20 }, doTinCayBp: 9200 },
      { eventKey: kLow, maCamera: camA.code, loai: 'KHOI_LUA', batDau: new Date(t0 + MIN).toISOString(), vung: workZone, soLieu: { mucDo: 'THAP', soGiayDuyTri: 4 }, doTinCayBp: 7800 },
      { eventKey: kMed, maCamera: camA.code, loai: 'KHOI_LUA', batDau: new Date(t0 + 2 * MIN).toISOString(), vung: workZone, soLieu: { mucDo: 'TRUNG_BINH', soGiayDuyTri: 8 }, doTinCayBp: 8400 },
      { eventKey: kHigh, maCamera: camA.code, loai: 'KHOI_LUA', batDau: new Date(t0 + 4 * MIN).toISOString(), vung: workZone, soLieu: { mucDo: 'CAO', soGiayDuyTri: 14 }, doTinCayBp: 9100 },
    ]);
    expect(res.status).toBe(201);
    expect(res.body.loi).toEqual([]);

    const [eWeld, eLow, eMed, eHigh] = await Promise.all([kWeld, kLow, kMed, kHigh].map(rowOf));
    // Vùng bỏ qua luôn bỏ qua.
    expect(eWeld).toMatchObject({ status: 'BO_QUA', skipReason: 'TRONG_VUNG_BO_QUA' });
    // Không gộp: cả 3 sự kiện đều chuyển thành 3 quan sát riêng biệt!
    for (const e of [eLow, eMed, eHigh]) {
      expect(e.status).toBe('DA_CHUYEN_M23');
      expect(e.mergedIntoId).toBeNull();
      expect(await ctx.prisma.safetyObservation.findUnique({ where: { source_externalKey: { source: 'CAMERA', externalKey: e.id } } })).not.toBeNull();
    }
    // Ảnh đến sau vẫn được gắn vào quan sát.
    const snap = await sendPhoto(kHigh);
    expect(snap.status).toBe(201);
    const highObs = await ctx.prisma.safetyObservation.findUniqueOrThrow({ where: { source_externalKey: { source: 'CAMERA', externalKey: eHigh.id } } });
    expect(highObs.photoAttachmentId).toBe(snap.body.id);

    // Mức THAP (< TRUNG_BINH): không gửi thông báo ngay.
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${eLow.id}` } })).toBe(0);
    // Mức TRUNG_BINH và CAO: gửi thông báo ngay tới chỉ huy trưởng + cán bộ an toàn, có chữ cố định PCCC.
    for (const [ev, levelWord] of [[eMed, 'mức Trung bình'], [eHigh, 'mức Cao']] as const) {
      const notes = await ctx.prisma.reminderNotification.findMany({ where: { key: `CAMERA:CANH_BAO_NGAY:${ev.id}` } });
      expect(notes.map((n) => n.userId).sort()).toEqual([chief.id, officer.id].sort());
      expect(notes[0]!.message).toContain(levelWord);
      expect(notes[0]!.message).toContain(camA.code);
      expect(notes[0]!.message).toContain('Kho vật tư chính');
      expect(notes[0]!.message).toContain(FIRE_DISCLAIMER);
    }
    // CAM-2 nối sẵn: khói lửa mức CAO vượt cấp sau 5 phút tới giám đốc dự án.
    const esc = await ctx.prisma.cameraEscalation.findUniqueOrThrow({ where: { eventId: eHigh.id } });
    expect(esc).toMatchObject({ kind: 'KHOI_LUA', severity: 'CAO', level: 0 });
    await runCameraEscalations(ctx.prisma, { ...DEFAULT_CAMERA_CONFIG, khoiLua: { bat: true, mucThongBaoNgay: 'TRUNG_BINH' } }, new Date(esc.lastSentAt.getTime() + 5 * MIN));
    expect((await ctx.prisma.cameraEscalation.findUniqueOrThrow({ where: { eventId: eHigh.id } })).level).toBe(1);
    const level1Users = (await ctx.prisma.reminderNotification.findMany({ where: { key: `CAMERA:VUOT_CAP:${eHigh.id}:1` } })).map((n) => n.userId);
    expect(level1Users).toContain(director.id);
  });

  it('CAM-1: danh sách cảnh báo lọc theo loại, dòng KHOI_LUA đứng đầu; Đã kiểm tra – có cháy / báo nhầm lưu người, giờ, ghi chú và đếm báo nhầm theo camera', async () => {
    await setFireConfig({ bat: true, mucThongBaoNgay: 'TRUNG_BINH' });
    // Tạo một cảnh báo KHONG_MU mới hơn để chứng minh KHOI_LUA vẫn đứng đầu.
    const otherEv = await ctx.prisma.cameraEvent.create({
      data: {
        eventKey: uniq('helm'),
        analyzerId: analyzer.id,
        cameraId: camA.id,
        projectId,
        kind: 'KHONG_MU',
        startedAt: new Date(Date.now() - MIN),
        endedAt: new Date(Date.now() - MIN),
        sentAt: new Date(Date.now() - MIN),
        zoneKey: workZone.zoneKey,
        zoneVersion: workZone.phienBan,
        data: { soNguoi: 1 },
        confidenceBp: 8500,
        modelName: 'mo-hinh-gia-lap',
        modelVersion: '1.0',
        source: 'GIA_LAP',
        status: 'MOI',
      },
    });
    await transferSafetyEvents(ctx.prisma, { ...DEFAULT_CAMERA_CONFIG, khoiLua: { bat: true, mucThongBaoNgay: 'TRUNG_BINH' } }, new Date(), [camA.id]);
    const otherObs = await ctx.prisma.safetyObservation.findUniqueOrThrow({ where: { source_externalKey: { source: 'CAMERA', externalKey: otherEv.id } } });

    // Thêm một sự kiện KHOI_LUA ở camera B để kiểm đếm báo nhầm theo từng camera.
    const kCamB = uniq('fire-cam-b');
    await sendEvents([
      { eventKey: kCamB, maCamera: camB.code, loai: 'KHOI_LUA', batDau: new Date(Date.now() - 3 * MIN).toISOString(), soLieu: { mucDo: 'TRUNG_BINH', soGiayDuyTri: 6 }, doTinCayBp: 8000 },
    ]);
    const eCamB = await rowOf(kCamB);
    const obsCamB = await ctx.prisma.safetyObservation.findUniqueOrThrow({ where: { source_externalKey: { source: 'CAMERA', externalKey: eCamB.id } } });

    const allRes = (await api(ctx.app, officer).get(`/camera/canh-bao-an-toan?duAnId=${projectId}&trangThai=CHO_XAC_NHAN`).expect(200)).body as {
      ghiChuKhoiLua: string;
      dong: { id: string; loai: string; mucDo: string | null; tenMucDo: string | null; soGiayDuyTri: number | null }[];
    };
    expect(allRes.ghiChuKhoiLua).toBe(FIRE_DISCLAIMER);
    const firstNonFire = allRes.dong.findIndex((d) => d.loai !== 'KHOI_LUA');
    expect(firstNonFire).toBeGreaterThan(0);
    expect(allRes.dong.slice(0, firstNonFire).every((d) => d.loai === 'KHOI_LUA')).toBe(true);

    // Lọc đúng loại KHOI_LUA.
    const onlyFire = (await api(ctx.app, officer).get(`/camera/canh-bao-an-toan?duAnId=${projectId}&trangThai=CHO_XAC_NHAN&loai=KHOI_LUA`).expect(200)).body as {
      dong: { id: string; loai: string; mucDo: string | null; tenMucDo: string | null; soGiayDuyTri: number | null }[];
    };
    expect(onlyFire.dong.length).toBeGreaterThanOrEqual(2);
    expect(onlyFire.dong.every((d) => d.loai === 'KHOI_LUA' && d.mucDo !== null && d.tenMucDo !== null && d.soGiayDuyTri !== null)).toBe(true);

    // Không được dùng ketQua CO_CHAY cho loại không phải KHOI_LUA.
    await api(ctx.app, officer).post(`/an-toan/quan-sat/${otherObs.id}/xac-nhan`, { ketQua: 'CO_CHAY', ghiChu: 'thử sai loại' }).expect(400);

    // Xác nhận có cháy trên một cảnh báo ở camA và báo nhầm trên cảnh báo ở camB.
    const camAFire = onlyFire.dong.find((d) => d.id !== obsCamB.id)!;
    await api(ctx.app, chief).post(`/an-toan/quan-sat/${camAFire.id}/xac-nhan`, { ketQua: 'CO_CHAY', ghiChu: 'Cháy thùng rác gần kho, đã dập tắt (giả lập)' }).expect(201);
    await api(ctx.app, officer).post(`/an-toan/quan-sat/${obsCamB.id}/bao-sai`, { ghiChu: 'Khói xe tải xả gần xưởng (giả lập)' }).expect(201);

    const handled = (await api(ctx.app, officer).get(`/camera/canh-bao-an-toan?duAnId=${projectId}&loai=KHOI_LUA`).expect(200)).body as {
      dong: { id: string; trangThai: string; ketQua: string | null; nguoiXacNhanId: string | null; nguoiXacNhan: string | null; xacNhanLuc: string | null; ghiChu: string | null }[];
    };
    const confirmedRow = handled.dong.find((d) => d.id === camAFire.id)!;
    expect(confirmedRow).toMatchObject({
      trangThai: 'XAC_NHAN',
      ketQua: 'CO_CHAY',
      nguoiXacNhanId: chief.id,
      nguoiXacNhan: 'Người dùng giả lập',
      ghiChu: 'Cháy thùng rác gần kho, đã dập tắt (giả lập)',
    });
    expect(confirmedRow.xacNhanLuc).toBeTruthy();

    const falseRow = handled.dong.find((d) => d.id === obsCamB.id)!;
    expect(falseRow).toMatchObject({
      trangThai: 'BAO_SAI',
      nguoiXacNhanId: officer.id,
      nguoiXacNhan: 'Người dùng giả lập',
      ghiChu: 'Khói xe tải xả gần xưởng (giả lập)',
    });

    // Đếm báo nhầm theo camera ở thống kê dự án và báo cáo độ chính xác quản trị.
    const stats = (await api(ctx.app, officer).get(`/camera/canh-bao-an-toan/thong-ke?duAnId=${projectId}`).expect(200)).body as {
      theoLoai: { loai: string; xacNhan: number; baoSai: number }[];
      baoNhamTheoCamera: { cameraId: string; cameraMa: string; xacNhan: number; baoSai: number }[];
    };
    expect(stats.theoLoai.find((x) => x.loai === 'KHOI_LUA')).toMatchObject({ xacNhan: 1, baoSai: 1 });
    expect(stats.baoNhamTheoCamera.find((c) => c.cameraId === camB.id)).toMatchObject({ cameraMa: camB.code, xacNhan: 0, baoSai: 1 });
    expect(stats.baoNhamTheoCamera.find((c) => c.cameraId === camA.id)).toMatchObject({ cameraMa: camA.code, xacNhan: 1, baoSai: 0 });

    const acc = (await api(ctx.app, admin).get('/camera/do-chinh-xac').expect(200)).body as {
      dong: { cameraId: string; loai: string; soXacNhan: number; soBaoSai: number }[];
    };
    expect(acc.dong.find((r) => r.cameraId === camB.id && r.loai === 'KHOI_LUA')).toMatchObject({ soXacNhan: 0, soBaoSai: 1 });
    expect(acc.dong.find((r) => r.cameraId === camA.id && r.loai === 'KHOI_LUA')).toMatchObject({ soXacNhan: 1, soBaoSai: 0 });
  });
});
