// M24-5 (docs/57 mục 4.2, 4.5, 4.7, 4.8, 4.9; kiểm thử M24 số 10, 12, 13 phần ảnh cảnh báo; PL-08, PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU):
// cảnh báo an toàn của camera chuyển sang quan sát M23, xác nhận – báo sai, người ngoài giờ theo giờ làm việc và lịch của dự án, thông báo
// ngay không có danh tính, thống kê độ chính xác, sổ AI, bảng kê dữ liệu cá nhân, quy tắc PL-70, quyền xem ảnh minh chứng có nhật ký.
// Mọi dữ liệu là dữ liệu giả lập; không có camera thật.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { AI_FUNCTIONS } from '../../app/server/src/ai/ai-registry.js';
import { ASSISTANT_TOOLS } from '../../app/server/src/assistant/tools/index.js';
import { uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { accuracyRows } from '../../app/server/src/camera/camera-admin.js';
import { DEFAULT_CAMERA_CONFIG, type CameraConfig } from '../../app/server/src/camera/camera-config.js';
import { EVENT_DATA_SCHEMAS, parseEvent } from '../../app/server/src/camera/camera-event-schema.js';
import { applyCameraRetention } from '../../app/server/src/camera/camera-jobs.js';
import { cameraReminders } from '../../app/server/src/camera/camera-reminders.js';
import {
  CAMERA_AI_FUNCTION_KINDS, DERIVED_KEY_PREFIX, falseAlarmRateBp, immediateNoticeText, immediateRecipients, isHighFalseAlarm, isOffHours, transferSafetyEvents,
} from '../../app/server/src/camera/camera-safety.js';
import { FAKE_PNG } from '../../app/server/src/camera/camera-simulator.js';
import { INITIAL_RULES } from '../../app/server/src/legal/initial-rules.js';
import { PERSONAL_DATA_INVENTORY } from '../../app/server/src/privacy/personal-data.js';
import { isWorkday } from '../../app/server/src/schedule/schedule-calc.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const VN = 7 * HOUR;
const MON_SAT = { workdays: new Set([1, 2, 3, 4, 5, 6]), holidays: new Set<string>() };
const hours = DEFAULT_CAMERA_CONFIG.gioLamViec;

describe('M24-5: hàm thuần (không cần cơ sở dữ liệu)', () => {
  it('số 10: người ngoài giờ xét theo giờ làm việc cấu hình, ngày làm việc và ngày nghỉ của lịch (giờ Việt Nam)', () => {
    // 2026-12-02 là thứ tư.
    expect(isOffHours(new Date('2026-12-02T10:00:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(false);
    expect(isOffHours(new Date('2026-12-02T05:59:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(true);
    expect(isOffHours(new Date('2026-12-02T18:00:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(true);
    expect(isOffHours(new Date('2026-12-02T22:30:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(true);
    // Chủ nhật 2026-12-06 không phải ngày làm việc theo lịch mặc định thứ hai – thứ bảy.
    expect(isOffHours(new Date('2026-12-06T10:00:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(true);
    // Ngày lễ (bảng Holiday) hoặc ngày nghỉ riêng của dự án.
    expect(isOffHours(new Date('2026-12-02T10:00:00+07:00'), hours, { calendar: MON_SAT, holidays: new Set(['2026-12-02']) })).toBe(true);
    expect(isOffHours(new Date('2026-12-02T10:00:00+07:00'), hours, { calendar: { workdays: MON_SAT.workdays, holidays: new Set(['2026-12-02']) }, holidays: new Set() })).toBe(true);
    // 23:30 UTC ngày 01/12 = 06:30 giờ Việt Nam ngày 02/12 (thứ tư) → trong giờ.
    expect(isOffHours(new Date('2026-12-01T23:30:00Z'), hours, { calendar: MON_SAT, holidays: new Set() })).toBe(false);
  });

  it('số 10: thông báo ngay chỉ có camera, vùng, giờ, số người — không có danh tính hay suy đoán', () => {
    const text = immediateNoticeText({ kind: 'NGUOI_NGOAI_GIO', at: new Date('2026-12-02T15:05:00Z'), cameraCode: 'CAM-GIA-LAP-01', cameraName: 'Cổng chính', zone: 'Khu đổ bê tông', people: 2, projectCode: 'DA-01' });
    expect(text).toBe('Camera báo có người ngoài giờ làm việc (2 người) ở dự án DA-01, CAM-GIA-LAP-01 – Cổng chính, vùng Khu đổ bê tông, lúc 22:05 ngày 02/12/2026. Đây là cảnh báo của máy, cần người kiểm tra và xác nhận.');
    expect(text).not.toMatch(/tên|họ|danh tính|nghi|khuôn mặt|công nhân [A-Z]/i);
    expect(immediateNoticeText({ kind: 'VAO_VUNG_CAM', at: new Date('2026-12-02T03:00:00Z'), cameraCode: 'C1', cameraName: null, zone: null, people: null, projectCode: 'DA-02' })).toBe(
      'Camera báo có người vào vùng cấm ở dự án DA-02, C1, lúc 10:00 ngày 02/12/2026. Đây là cảnh báo của máy, cần người kiểm tra và xác nhận.',
    );
  });

  it('số 10: tỷ lệ báo sai chỉ tính lượt đã xử lý; báo sai cao khi > 50% và ≥ 20 lượt (cấu hình, không tự tắt)', () => {
    expect(falseAlarmRateBp(0, 0)).toBeNull();
    expect(falseAlarmRateBp(1, 1)).toBe(5000);
    expect(falseAlarmRateBp(2, 1)).toBe(3333);
    const rule = DEFAULT_CAMERA_CONFIG.baoSaiCao;
    expect(rule).toEqual({ tyLeBp: 5000, toiThieuLuot: 20, soNgay: 30 });
    expect(isHighFalseAlarm(9, 11, rule)).toBe(true); // 20 lượt, 55%
    expect(isHighFalseAlarm(10, 10, rule)).toBe(false); // đúng 50% chưa vượt
    expect(isHighFalseAlarm(4, 15, rule)).toBe(false); // 19 lượt chưa đủ
    expect(isHighFalseAlarm(9, 11, { ...rule, toiThieuLuot: 30 })).toBe(false);
  });

  it('số 10: bảng độ chính xác camera × loại × mô hình đếm xác nhận, báo sai từ quan sát M23', () => {
    const base = { cameraId: 'c1', kind: 'KHONG_MU', modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', confidenceBp: 8000, occurrenceCount: 1 };
    const rows = accuracyRows([
      { ...base, status: 'DA_CHUYEN_M23', observationStatus: 'XAC_NHAN' },
      { ...base, status: 'DA_CHUYEN_M23', observationStatus: 'BAO_SAI' },
      { ...base, status: 'DA_CHUYEN_M23', observationStatus: 'BAO_SAI' },
      { ...base, status: 'DA_CHUYEN_M23', observationStatus: 'CHO_XAC_NHAN' },
      { ...base, status: 'BO_QUA', observationStatus: null },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ soCanhBao: 4, daChuyenM23: 4, soXacNhan: 1, soBaoSai: 2, tyLeBaoSaiBp: 6666 });
  });

  it('số 11: lược đồ cảnh báo an toàn chặt — trường danh tính bị từ chối', () => {
    for (const kind of ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] as const) {
      expect(EVENT_DATA_SCHEMAS[kind].safeParse({ soNguoi: 1, maNguoi: 'NV-01' }).success).toBe(false);
    }
    const bad = parseEvent({ eventKey: 'k1', maCamera: 'C1', loai: 'KHONG_MU', batDau: '2026-12-02T10:00:00+07:00', soLieu: { soNguoi: 1 }, danhTinh: 'x' });
    expect(bad.ok).toBe(false);
  });

  it('số 12, PL-17: quyền mở ảnh minh chứng mặc định theo docs/57 mục 5; trợ lý không có công cụ đọc ảnh camera', () => {
    const has = (role: keyof typeof ROLE_PERMISSIONS, p: string) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(p);
    for (const role of ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'QUAN_TRI'] as const) expect(has(role, 'CAMERA_ANH_XEM'), role).toBe(true);
    for (const role of ['KY_THUAT_HIEN_TRUONG', 'THU_KHO', 'PHONG_THIET_BI', 'TU_VAN_GIAM_SAT'] as const) expect(has(role, 'CAMERA_ANH_XEM'), role).toBe(false);
    const cameraTools = ASSISTANT_TOOLS.filter((t) => /camera/i.test(`${t.ma} ${t.moTa} ${t.phanHe}`));
    expect(cameraTools.map((t) => t.ma)).toEqual(['DOI_CHIEU_CAMERA']);
    expect(cameraTools[0]!.quyen).toEqual(['CAMERA_XEM']);
    expect(ASSISTANT_TOOLS.some((t) => /ANH|QUAN_SAT/.test(t.ma) && /camera/i.test(t.moTa))).toBe(false);
  });

  it('PL-18, PL-17, PL-70: sổ AI có năm chức năng camera; bảng kê có ảnh camera; quy tắc PL-70 nạp sẵn chỉ cảnh báo', () => {
    const codes = Object.keys(CAMERA_AI_FUNCTION_KINDS);
    expect(codes).toEqual(['CAMERA_DEM_XE', 'CAMERA_DEM_NGUOI', 'CAMERA_TRANG_THAI_MAY', 'CAMERA_THIEU_MU_AO', 'CAMERA_VAO_VUNG_CAM']);
    for (const c of codes) expect(AI_FUNCTIONS.find((f) => f.ma === c)?.phanHe, c).toBe('M24 — Camera công trường');
    const entry = PERSONAL_DATA_INVENTORY.find((e) => e.ma === 'ANH_CAMERA');
    expect(entry).toMatchObject({ chuThe: 'NGUOI_KHAC', khiXoa: 'THU_CONG' });
    expect(entry!.ghiChu).toMatch(/ANH_CAMERA/);
    const pl70 = INITIAL_RULES.find((r) => r.code === 'PL-70-GIAM-SAT-CAMERA');
    expect(pl70).toMatchObject({ legalStatus: 'CHUA_DOI_CHIEU', params: { noiDungThongBao: null, noiDungQuyChe: null, yeuCauBienBao: null } });
    expect(JSON.stringify(INITIAL_RULES)).not.toMatch(/"CHAN"/);
  });

  it('người nhận thông báo ngay là cấu hình; mặc định chỉ huy trưởng và người phụ trách an toàn', () => {
    expect(DEFAULT_CAMERA_CONFIG.nguoiNhanThongBaoNgay).toEqual(['CHI_HUY_TRUONG', 'PHU_TRACH_AN_TOAN']);
    expect(DEFAULT_CAMERA_CONFIG.guiNgayNguoiNgoaiGio).toBe(true);
    expect(DEFAULT_CAMERA_CONFIG.guiNgayVaoVungCam).toBe(true);
  });
});

describe.skipIf(!hasDatabase)('M24-5: cảnh báo an toàn camera (PostgreSQL)', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let analyzerId: string;
  let cam: { id: string; code: string };
  let workZone: { zoneKey: string; version: number };
  let banned: { zoneKey: string; version: number };
  let admin: TestUser;
  let chief: TestUser;
  let officer: TestUser;
  let engineer: TestUser;
  let chiefB: TestUser;
  const config: CameraConfig = structuredClone(DEFAULT_CAMERA_CONFIG);

  async function event(over: Record<string, unknown>) {
    const at = (over.startedAt as Date | undefined) ?? new Date(Date.now() - HOUR);
    const row = await ctx.prisma.cameraEvent.create({
      data: {
        eventKey: uniq('ev'), analyzerId, cameraId: cam.id, projectId: projectA, kind: 'KHONG_MU', startedAt: at, endedAt: at, sentAt: at,
        zoneKey: workZone.zoneKey, zoneVersion: workZone.version, data: { soNguoi: 1 }, confidenceBp: 8000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', source: 'GIA_LAP', status: 'MOI',
        ...over,
      } as never,
    });
    return row;
  }
  async function photo(eventId: string, projectId: string | null = projectA) {
    const storageKey = `m24-5/${randomUUID()}`;
    const target = join(uploadDir(), storageKey);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, FAKE_PNG);
    return ctx.prisma.attachment.create({
      data: { projectId, entityType: 'CameraEvent', entityId: eventId, fileName: 'minh-chung.png', mimeType: 'image/png', size: FAKE_PNG.length, sha256: createHash('sha256').update(FAKE_PNG).digest('hex'), storageKey, captureSource: 'CAMERA' },
    });
  }
  const transfer = (now = new Date()) => transferSafetyEvents(ctx.prisma, config, now, [cam.id]);
  const observationOf = (eventId: string) => ctx.prisma.safetyObservation.findUnique({ where: { source_externalKey: { source: 'CAMERA', externalKey: eventId } } });

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án camera an toàn A (giả lập)');
    projectB = await createProject(ctx.prisma, 'Dự án camera an toàn B (giả lập)');
    const analyzer = await ctx.prisma.cameraAnalyzer.create({
      data: { code: uniq('MPT'), name: 'Máy giả lập M24-5', keyHash: 'khong-dung', keyPrefix: 'gialap00', capabilities: { moHinh: [{ ten: 'mo-hinh-gia-lap', phienBan: '1.0', giayPhep: 'Apache-2.0' }] } },
    });
    analyzerId = analyzer.id;
    const camera = await ctx.prisma.camera.create({
      data: { code: uniq('CAM'), name: 'Camera khu đổ bê tông (giả lập)', analyzerId, channelNo: 3, purposes: ['AN_TOAN', 'DEM_NGUOI'], periods: { create: [{ projectId: projectA, fromDate: new Date('2020-01-01') }] } },
    });
    cam = { id: camera.id, code: camera.code };
    const zone = (kind: 'VUNG_LAM_VIEC' | 'VUNG_CAM', name: string) =>
      ctx.prisma.cameraZone.create({ data: { zoneKey: randomUUID(), version: 1, cameraId: cam.id, name, kind, geometry: { diem: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } } });
    const w = await zone('VUNG_LAM_VIEC', 'Sàn tầng 2');
    workZone = { zoneKey: w.zoneKey, version: w.version };
    const b = await zone('VUNG_CAM', 'Mép hố móng');
    banned = { zoneKey: b.zoneKey, version: b.version };
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    officer = await createUser(ctx.prisma, [{ role: 'CAN_BO_AN_TOAN', projectId: projectA }]);
    engineer = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    chiefB = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('số 10: cảnh báo đạt độ tin cậy chuyển thành quan sát CHO_XAC_NHAN có ảnh; gọi lại không sinh trùng; chưa xác nhận thì không sinh tồn tại', async () => {
    const e = await event({ kind: 'KHONG_MU' });
    const p = await photo(e.id);
    const issuesBefore = await ctx.prisma.siteIssue.count({ where: { projectId: projectA, sourceType: 'CAMERA' } });
    const r1 = await transfer();
    expect(r1.daChuyen).toBeGreaterThanOrEqual(1);
    const o = await observationOf(e.id);
    expect(o).toMatchObject({ projectId: projectA, kind: 'KHONG_MU', status: 'CHO_XAC_NHAN', confidence: 8000, photoAttachmentId: p.id, cameraRef: cam.code });
    expect(o!.location).toContain('Sàn tầng 2');
    expect((await ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { id: e.id } })).status).toBe('DA_CHUYEN_M23');
    await transfer();
    expect(await ctx.prisma.safetyObservation.count({ where: { source: 'CAMERA', externalKey: e.id } })).toBe(1);
    expect(await ctx.prisma.siteIssue.count({ where: { projectId: projectA, sourceType: 'CAMERA' } })).toBe(issuesBefore);
    // Không phải cảnh báo "người ngoài giờ" hay "vùng cấm": không có thông báo ngay.
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${e.id}` } })).toBe(0);
  });

  it('số 10: ảnh đến sau khi đã chuyển thì được gắn vào quan sát; dưới độ tin cậy tối thiểu thì không tạo quan sát', async () => {
    const e = await event({ kind: 'KHONG_AO_PHAN_QUANG' });
    await transfer();
    expect((await observationOf(e.id))!.photoAttachmentId).toBeNull();
    const { linkObservationPhoto } = await import('../../app/server/src/camera/camera-safety.js');
    const p = await photo(e.id);
    expect(await linkObservationPhoto(ctx.prisma, { id: e.id, mergedIntoId: null, kind: e.kind }, p.id)).toBe(true);
    expect((await observationOf(e.id))!.photoAttachmentId).toBe(p.id);
    // Sự kiện dưới ngưỡng: tổng hợp M24-3 đặt BO_QUA nên không chuyển.
    const { aggregateEvents } = await import('../../app/server/src/camera/camera-aggregate.js');
    const low = await event({ kind: 'KHONG_MU', confidenceBp: 3000, zoneKey: banned.zoneKey, zoneVersion: banned.version });
    await aggregateEvents(ctx.prisma, config, [low.id]);
    await transfer();
    expect(await observationOf(low.id)).toBeNull();
    expect((await ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { id: low.id } })).skipReason).toBe('DUOI_DO_TIN_CAY');
  });

  it('số 10: xác nhận mới sinh tồn tại sourceType CAMERA; báo sai được đếm vào bảng độ chính xác', async () => {
    const a = await event({ kind: 'VAO_VUNG_CAM', zoneKey: banned.zoneKey, zoneVersion: banned.version, data: { soNguoi: 1 }, modelName: 'mo-hinh-do', modelVersion: '9.9' });
    const b = await event({ kind: 'VAO_VUNG_CAM', zoneKey: banned.zoneKey, zoneVersion: banned.version, data: { soNguoi: 1 }, modelName: 'mo-hinh-do', modelVersion: '9.9', startedAt: new Date(Date.now() - 3 * HOUR) });
    await transfer();
    const oa = (await observationOf(a.id))!;
    const ob = (await observationOf(b.id))!;
    await api(ctx.app, engineer).post(`/an-toan/quan-sat/${oa.id}/xac-nhan`, { ketQua: 'CHI_GHI_NHAN' }).expect(403);
    const ok = await api(ctx.app, officer)
      .post(`/an-toan/quan-sat/${oa.id}/xac-nhan`, { ketQua: 'TAO_TON_TAI', tonTai: { tieuDe: 'Rào lại mép hố móng (giả lập)', mucDo: 'NHE', hanSua: '2026-12-20', nguoiChiuTrachNhiem: 'Tổ 2 (giả lập)' } })
      .expect(201);
    const issue = await ctx.prisma.siteIssue.findUniqueOrThrow({ where: { id: ok.body.tonTaiId } });
    expect(issue).toMatchObject({ sourceType: 'CAMERA', sourceId: oa.id, projectId: projectA });
    await api(ctx.app, chief).post(`/an-toan/quan-sat/${ob.id}/bao-sai`, { ghiChu: 'Bóng cọc tiêu (giả lập)' }).expect(201);
    const report = (await api(ctx.app, admin).get('/camera/do-chinh-xac').expect(200)).body as { dong: Record<string, unknown>[]; ghiChu: string[] };
    const row = report.dong.find((r) => r.cameraId === cam.id && r.loai === 'VAO_VUNG_CAM' && r.moHinh === 'mo-hinh-do 9.9');
    expect(row).toMatchObject({ soXacNhan: 1, soBaoSai: 1, tyLeBaoSaiBp: 5000, baoSaiCao: false });
    const stats = (await api(ctx.app, chief).get(`/camera/canh-bao-an-toan/thong-ke?duAnId=${projectA}`).expect(200)).body as { theoLoai: { loai: string; xacNhan: number; baoSai: number }[] };
    expect(stats.theoLoai.find((x) => x.loai === 'VAO_VUNG_CAM')).toMatchObject({ xacNhan: 1, baoSai: 1 });
  });

  it('số 10: người ngoài giờ — máy chủ sinh cảnh báo từ đếm người ngoài giờ, bỏ qua cảnh báo máy gửi trong giờ, xét ngày nghỉ của dự án; thông báo ngay đúng người, không danh tính', async () => {
    // Tìm ngày làm việc gần nhất (trong 72 giờ nhận trễ) theo lịch hiện hành của dự án để có mốc 10:00 trong giờ.
    const { projectCalendar } = await import('../../app/server/src/schedule/schedule-queries.js');
    const { calendar } = await projectCalendar(ctx.prisma, ctx.prisma as never, projectA);
    let day = '';
    for (let k = 1; k <= 2 && !day; k += 1) {
      const d = new Date(Date.now() + VN - k * DAY).toISOString().slice(0, 10);
      if (isWorkday(calendar, new Date(`${d}T00:00:00Z`))) day = d;
    }
    const at = (clock: string) => new Date(`${day || new Date(Date.now() + VN - DAY).toISOString().slice(0, 10)}T${clock}:00+07:00`);
    const night = await event({ kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', data: { soNguoi: 3 }, confidenceBp: 9000, startedAt: at('22:15') });
    const daytime = await event({ kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', data: { soNguoi: 5 }, confidenceBp: 9000, startedAt: at('10:00') });
    const empty = await event({ kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', data: { soNguoi: 0 }, confidenceBp: 9000, startedAt: at('23:00') });
    const sentInHours = await event({ kind: 'NGUOI_NGOAI_GIO', data: { soNguoi: 1 }, confidenceBp: 9000, startedAt: at('09:00') });
    const r = await transfer();
    expect(r.daSinhNgoaiGio).toBeGreaterThanOrEqual(1);
    const derivedKey = (id: string) => `${DERIVED_KEY_PREFIX}${id}`;
    const derived = await ctx.prisma.cameraEvent.findUnique({ where: { analyzerId_eventKey: { analyzerId, eventKey: derivedKey(night.id) } } });
    expect(derived).toMatchObject({ kind: 'NGUOI_NGOAI_GIO', projectId: projectA, status: 'DA_CHUYEN_M23', confidenceBp: 9000 });
    expect(derived!.data).toEqual({ soNguoi: 3 });
    expect(await ctx.prisma.cameraEvent.findUnique({ where: { analyzerId_eventKey: { analyzerId, eventKey: derivedKey(empty.id) } } })).toBeNull();
    const sent = await ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { id: sentInHours.id } });
    if (day) {
      expect(await ctx.prisma.cameraEvent.findUnique({ where: { analyzerId_eventKey: { analyzerId, eventKey: derivedKey(daytime.id) } } })).toBeNull();
      expect(sent).toMatchObject({ status: 'BO_QUA', skipReason: 'TRONG_GIO_LAM_VIEC' });
    }
    expect(await observationOf(derived!.id)).toMatchObject({ kind: 'NGUOI_NGOAI_GIO', status: 'CHO_XAC_NHAN' });
    // Thông báo ngay: chỉ huy trưởng và cán bộ an toàn của dự án; không gửi kỹ sư, không gửi dự án khác.
    const notes = await ctx.prisma.reminderNotification.findMany({ where: { key: `CAMERA:CANH_BAO_NGAY:${derived!.id}` } });
    expect(notes.map((n) => n.userId).sort()).toEqual([chief.id, officer.id].sort());
    expect(notes[0]).toMatchObject({ kind: 'CAMERA', projectId: projectA, channels: ['UNG_DUNG'] });
    expect(notes[0]!.message).toContain(cam.code);
    expect(notes[0]!.message).toContain('Sàn tầng 2');
    expect(notes[0]!.message).toContain('3 người');
    expect(notes[0]!.message).not.toMatch(/Người dùng giả lập|danh tính|khuôn mặt/);
    // Chạy lại: không sinh thêm sự kiện, không gửi lại.
    await transfer();
    expect(await ctx.prisma.cameraEvent.count({ where: { eventKey: derivedKey(night.id) } })).toBe(1);
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${derived!.id}` } })).toBe(2);
    if (day) {
      // Ngày đó thành ngày nghỉ riêng của dự án → người có mặt lúc 10:30 là ngoài giờ.
      await ctx.prisma.scheduleSetting.upsert({ where: { projectId: projectA }, create: { projectId: projectA, holidays: [day] }, update: { holidays: [day] } });
      const holiday = await event({ kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', data: { soNguoi: 2 }, confidenceBp: 9000, startedAt: at('10:30') });
      await transfer();
      expect(await ctx.prisma.cameraEvent.findUnique({ where: { analyzerId_eventKey: { analyzerId, eventKey: derivedKey(holiday.id) } } })).not.toBeNull();
      await ctx.prisma.scheduleSetting.delete({ where: { projectId: projectA } });
    }
  });

  it('số 10: cấu hình người nhận và tắt thông báo vùng cấm được tôn trọng', async () => {
    expect(await immediateRecipients(ctx.prisma, { ...config, nguoiNhanThongBaoNgay: ['CHI_HUY_TRUONG'] }, projectA, new Date())).toEqual([chief.id]);
    expect(await immediateRecipients(ctx.prisma, { ...config, nguoiNhanThongBaoNgay: ['KHONG_CO_VAI_TRO_NAY'] }, projectA, new Date())).toEqual([]);
    const quiet = { ...config, guiNgayVaoVungCam: false };
    const e = await event({ kind: 'VAO_VUNG_CAM', zoneKey: banned.zoneKey, zoneVersion: banned.version, startedAt: new Date(Date.now() - 5 * HOUR) });
    await transferSafetyEvents(ctx.prisma, quiet, new Date(), [cam.id]);
    expect(await observationOf(e.id)).not.toBeNull();
    expect(await ctx.prisma.reminderNotification.count({ where: { key: `CAMERA:CANH_BAO_NGAY:${e.id}` } })).toBe(0);
  });

  it('số 12: hàng chờ theo dự án; người thiếu CAMERA_ANH_XEM không nhận mã ảnh, không mở được ảnh; mỗi lần mở có nhật ký; dự án khác, tài khoản ngoài bị chặn', async () => {
    const e = await event({ kind: 'KHONG_MU', startedAt: new Date(Date.now() - 6 * HOUR) });
    const p = await photo(e.id);
    await transfer();
    type Queue = { duocXemAnh: boolean; dong: { id: string; coAnh: boolean; anh: { id: string }[]; camera: { ma: string } | null; vung: { ten: string } | null }[] };
    const seen = (await api(ctx.app, officer).get(`/camera/canh-bao-an-toan?duAnId=${projectA}&trangThai=CHO_XAC_NHAN`).expect(200)).body as Queue;
    const mine = seen.dong.find((d) => d.anh.some((x) => x.id === p.id));
    expect(seen.duocXemAnh).toBe(true);
    expect(mine).toMatchObject({ coAnh: true, camera: { ma: cam.code }, vung: { ten: 'Sàn tầng 2' } });
    const blind = (await api(ctx.app, engineer).get(`/camera/canh-bao-an-toan?duAnId=${projectA}`).expect(200)).body as Queue;
    expect(blind.duocXemAnh).toBe(false);
    expect(blind.dong.every((d) => d.anh.length === 0)).toBe(true);
    expect(blind.dong.some((d) => d.coAnh)).toBe(true);
    await api(ctx.app, engineer).get(`/tep/${p.id}`).expect(404);
    await api(ctx.app, chiefB).get(`/camera/canh-bao-an-toan?duAnId=${projectA}`).expect(403);
    await api(ctx.app, chiefB).get(`/tep/${p.id}`).expect(404);
    const before = await ctx.prisma.accessLog.count({ where: { userId: officer.id, category: 'ANH_CAMERA' } });
    await api(ctx.app, officer).get(`/tep/${p.id}`).expect(200);
    const logs = await ctx.prisma.accessLog.findMany({ where: { userId: officer.id, category: 'ANH_CAMERA' }, orderBy: { at: 'asc' } });
    expect(logs).toHaveLength(before + 1);
    expect(logs.at(-1)?.detail).toMatchObject({ anhId: p.id, nhom: 'ANH_CAMERA', pl: 'PL-17' });
    const outsider = await createUser(ctx.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }], [{ projectId: projectA, permission: 'CAMERA_ANH_XEM' }]);
    await ctx.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    const res = await api(ctx.app, outsider).get(`/camera/canh-bao-an-toan?duAnId=${projectA}`);
    expect([403, 404]).toContain(res.status);
    expect([403, 404]).toContain((await api(ctx.app, outsider).get(`/tep/${p.id}`)).status);
  });

  it('số 13: ảnh cảnh báo chưa xác nhận hoặc báo sai hết hạn sau 30 ngày; ảnh của cảnh báo đã xác nhận và ảnh đã khóa chứng cứ được giữ', async () => {
    const old = new Date(Date.now() - 40 * DAY);
    const mk = async (obsStatus: 'CHO_XAC_NHAN' | 'XAC_NHAN' | 'BAO_SAI', locked = false) => {
      const e = await event({ kind: 'KHONG_MU', status: 'DA_CHUYEN_M23', startedAt: old });
      const p = await photo(e.id);
      if (locked) await ctx.prisma.attachment.update({ where: { id: p.id }, data: { evidenceLocked: true } });
      await ctx.prisma.safetyObservation.create({ data: { projectId: projectA, source: 'CAMERA', externalKey: e.id, kind: 'KHONG_MU', observedAt: old, status: obsStatus, photoAttachmentId: p.id } });
      return { e, p };
    };
    const pending = await mk('CHO_XAC_NHAN');
    const wrong = await mk('BAO_SAI');
    const confirmed = await mk('XAC_NHAN');
    const lockedPending = await mk('CHO_XAC_NHAN', true);
    await applyCameraRetention(ctx.prisma, new Date(), config);
    expect(await ctx.prisma.attachment.findUnique({ where: { id: pending.p.id } })).toBeNull();
    expect(await ctx.prisma.attachment.findUnique({ where: { id: wrong.p.id } })).toBeNull();
    expect(await ctx.prisma.attachment.findUnique({ where: { id: confirmed.p.id } })).not.toBeNull();
    expect(await ctx.prisma.attachment.findUnique({ where: { id: lockedPending.p.id } })).not.toBeNull();
    expect((await ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { id: pending.e.id } })).photosExpired).toBe(true);
    expect((await observationOf(pending.e.id))!.photoAttachmentId).toBeNull();
    expect((await ctx.prisma.cameraEvent.findUniqueOrThrow({ where: { id: confirmed.e.id } })).photosExpired).toBe(false);
  });

  it('nhắc quản trị khi tỷ lệ báo sai cao (không tự tắt); sổ AI có mô hình khai báo và tỷ lệ báo sai đo được', async () => {
    // 20 lượt, 11 báo sai (55%) cho một mô hình riêng của camera này.
    for (let i = 0; i < 20; i += 1) {
      const e = await event({ kind: 'KHONG_MU', status: 'DA_CHUYEN_M23', modelName: 'mo-hinh-bao-sai', modelVersion: '0.1', startedAt: new Date(Date.now() - (i + 1) * HOUR) });
      await ctx.prisma.safetyObservation.create({ data: { projectId: projectA, source: 'CAMERA', externalKey: e.id, kind: 'KHONG_MU', observedAt: e.startedAt, status: i < 11 ? 'BAO_SAI' : 'XAC_NHAN' } });
    }
    const adminCtx = await loadUserContext(ctx.prisma, admin.id);
    const items = await cameraReminders(ctx.prisma, adminCtx!, new Date());
    const item = items.find((x) => x.khoaId === `bao-sai:${cam.id}:KHONG_MU:mo-hinh-bao-sai 0.1`);
    expect(item?.moTa).toContain('55%');
    expect(item?.moTa).toContain('phần mềm không tự tắt');
    const chiefCtx = await loadUserContext(ctx.prisma, chief.id);
    expect((await cameraReminders(ctx.prisma, chiefCtx!, new Date())).some((x) => x.khoaId.startsWith('bao-sai:'))).toBe(false);
    const reg = (await api(ctx.app, chief).get('/ai/so-dang-ky').expect(200)).body as { chucNang: { ma: string; soLieuDo?: { moHinh: { ten: string; giayPhep: string | null }[]; tyLeBaoSaiBp: number | null } }[] };
    const mu = reg.chucNang.find((f) => f.ma === 'CAMERA_THIEU_MU_AO')!;
    expect(mu.soLieuDo!.moHinh).toContainEqual({ ten: 'mo-hinh-gia-lap', phienBan: '1.0', giayPhep: 'Apache-2.0' });
    expect(mu.soLieuDo!.tyLeBaoSaiBp).not.toBeNull();
    expect(reg.chucNang.find((f) => f.ma === 'CAMERA_DEM_XE')!.soLieuDo!.tyLeBaoSaiBp).toBeNull();
  });

  it('tổng quan camera đếm cảnh báo chờ gồm quan sát camera đang chờ ở M23', async () => {
    const res = (await api(ctx.app, chief).get(`/camera/tong-quan?duAnId=${projectA}`).expect(200)).body as { kpi: { canhBaoChoXacNhan: number } };
    const pendingObs = await ctx.prisma.safetyObservation.count({ where: { projectId: projectA, source: 'CAMERA', status: 'CHO_XAC_NHAN' } });
    const moi = await ctx.prisma.cameraEvent.count({ where: { projectId: projectA, kind: { in: ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] }, status: 'MOI', mergedIntoId: null } });
    expect(res.kpi.canhBaoChoXacNhan).toBe(pendingObs + moi);
    expect(pendingObs).toBeGreaterThan(0);
  });
});
