// M24-5 (docs/57 mục 4.2, 4.5, 4.7, 4.9; kiểm thử M24 số 10, 12; PL-08, PL-17, PL-18 — CHUA-DOI-CHIEU): cảnh báo an toàn từ camera.
// - Máy chủ tự xét "người ngoài giờ": sự kiện DEM_NGUOI có người trong VUNG_LAM_VIEC hoặc VUNG_CAM ngoài giờ làm việc cấu hình, hoặc vào
//   ngày nghỉ theo lịch làm việc của dự án (ngày làm việc trong tuần và ngày nghỉ của cấu hình tiến độ, ngày lễ do nhân sự nhập) → sinh
//   sự kiện NGUOI_NGOAI_GIO (khóa `may-chu:dem-nguoi:<id>`, gửi lại không sinh trùng). Sự kiện NGUOI_NGOAI_GIO máy phân tích gửi mà rơi
//   vào giờ làm việc của ngày làm việc → BO_QUA, lý do TRONG_GIO_LAM_VIEC. Độ tin cậy của sự kiện sinh ra lấy theo sự kiện đếm người
//   (không báo thì coi là chưa đủ tin cậy như M24-3 — đóng khi không chắc).
// - Chuyển sang M23: sự kiện đầu của nhóm gộp (còn MOI sau M24-3) → SafetyObservation nguồn CAMERA, CHO_XAC_NHAN, khóa nguồn = mã sự
//   kiện, ảnh có độ tin cậy cao nhất; sự kiện thành DA_CHUYEN_M23. Sự kiện trễ trở thành sự kiện đầu mới của một nhóm đã chuyển thì nối
//   lại quan sát cũ (không sinh quan sát thứ hai). Xác nhận / báo sai làm ở M23 (quyền SU_CO_XU_LY); chưa xác nhận không vào chỉ số,
//   không sinh tồn tại (M23 bảo đảm).
// - Thông báo ngay NGUOI_NGOAI_GIO và VAO_VUNG_CAM (theo cấu hình) tới người nhận cấu hình, kênh trong ứng dụng; nội dung chỉ có camera,
//   vùng, giờ, số người — KHÔNG có suy đoán danh tính (PL-17).
// - Thống kê độ chính xác: camera × loại × mô hình — số xác nhận, báo sai, tỷ lệ báo sai; nhóm có tỷ lệ báo sai cao → nhắc quản trị
//   (không tự tắt loại cảnh báo).
// Mọi ngưỡng lấy từ cấu hình `camera` (camera-config.ts).
import { randomUUID } from 'node:crypto';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { keyPersonActiveOn } from '../safety/safety-config.js';
import { recordObservation } from '../safety/safety-events.controller.js';
import { projectCalendar } from '../schedule/schedule-queries.js';
import { isWorkday, type WorkCalendar } from '../schedule/schedule-calc.js';
import { vnDate } from '../work/work-calendar.js';
import { openEscalation } from './camera-escalation.js';
import { aggregateEvents, groupPhotos } from './camera-aggregate.js';
import { CAMERA_ALL_SAFETY_EVENT_TYPES, FIRE_SEVERITIES, type CameraConfig, type CameraSafetyEventKind, type FireSeverity } from './camera-config.js';
import { inWorkingHours } from './camera-jobs.js';

const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
export const DERIVED_KEY_PREFIX = 'may-chu:dem-nguoi:';
export const OFF_HOURS_ZONE_KINDS = ['VUNG_LAM_VIEC', 'VUNG_CAM'] as const;
/** Loại cảnh báo gửi thông báo ngay (mục 4.5, CAM-1). */
export const IMMEDIATE_KINDS = ['KHOI_LUA', 'NGUOI_NGOAI_GIO', 'VAO_VUNG_CAM'] as const;
/** Mã người nhận đặc biệt: người phụ trách an toàn của dự án. */
export const SAFETY_OFFICER = 'PHU_TRACH_AN_TOAN';
/** CAM-1 (docs/75): chữ cố định trên màn hình và trong thông báo khói, lửa. */
export const FIRE_DISCLAIMER = 'Cảnh báo sớm bằng hình ảnh, không thay hệ thống báo cháy và phương án PCCC bắt buộc.';
export const FIRE_SEVERITY_LABELS: Record<FireSeverity, string> = {
  THAP: 'Thấp',
  TRUNG_BINH: 'Trung bình',
  CAO: 'Cao',
};

export function fireSeverityAtLeast(severity: FireSeverity, min: FireSeverity): boolean {
  return FIRE_SEVERITIES.indexOf(severity) >= FIRE_SEVERITIES.indexOf(min);
}

export function fireSeverityOf(data: unknown): FireSeverity | null {
  const raw = (data as Record<string, unknown> | null)?.mucDo;
  return typeof raw === 'string' && (FIRE_SEVERITIES as readonly string[]).includes(raw) ? (raw as FireSeverity) : null;
}

export function fireDurationOf(data: unknown): number | null {
  const raw = (data as Record<string, unknown> | null)?.soGiayDuyTri;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : null;
}

export const SAFETY_KIND_LABELS: Record<CameraSafetyEventKind, string> = {
  KHONG_MU: 'không đội mũ bảo hộ',
  KHONG_AO_PHAN_QUANG: 'không mặc áo phản quang',
  VAO_VUNG_CAM: 'có người vào vùng cấm',
  NGUOI_NGOAI_GIO: 'có người ngoài giờ làm việc',
  KHOI_LUA: 'khói, lửa',
};

type Db = PrismaService;

// ---------------------------------------------------------------------------------------------------------------- ngoài giờ

/** Lịch dùng để xét ngoài giờ của một dự án: ngày làm việc trong tuần và ngày nghỉ của lịch tiến độ (M12; ngày nghỉ riêng của dự án thay danh sách chung), cộng ngày lễ do nhân sự nhập (bảng Holiday). */
export interface OffHoursCalendar {
  calendar: WorkCalendar;
  holidays: ReadonlySet<string>;
}

/** Ngoài giờ = ngày không làm việc theo lịch, ngày lễ, hoặc ngoài khung giờ làm việc cấu hình (giờ Việt Nam). */
export function isOffHours(at: Date, hours: { tu: string; den: string }, cal: OffHoursCalendar): boolean {
  const day = vnDate(at);
  if (cal.holidays.has(day)) return true;
  if (!isWorkday(cal.calendar, new Date(`${day}T00:00:00.000Z`))) return true;
  return !inWorkingHours(at, hours);
}

async function offHoursCalendars(prisma: Db, projectIds: readonly string[], from: Date, to: Date): Promise<Map<string, OffHoursCalendar>> {
  const out = new Map<string, OffHoursCalendar>();
  if (!projectIds.length) return out;
  const holidays = await prisma.holiday.findMany({ where: { date: { gte: new Date(from.getTime() - DAY_MS), lte: new Date(to.getTime() + DAY_MS) } }, select: { date: true } });
  const set = new Set(holidays.map((h) => h.date.toISOString().slice(0, 10)));
  for (const projectId of projectIds) {
    // Đọc lịch dự án bằng kết nối hệ thống (tiến trình nền, không có người dùng): chỉ đọc ScheduleSetting của đúng dự án.
    const { calendar } = await projectCalendar(prisma, prisma as unknown as ScopedPrisma, projectId);
    out.set(projectId, { calendar, holidays: set });
  }
  return out;
}

/**
 * Sinh sự kiện NGUOI_NGOAI_GIO từ sự kiện đếm người đã tổng hợp (mục 4.2). Chỉ xét sự kiện có người (> 0) ở vùng làm việc hoặc vùng cấm.
 * Trả mã các sự kiện mới sinh (để tổng hợp: độ tin cậy, gộp).
 */
export async function deriveOffHoursEvents(prisma: Db, config: CameraConfig, input: { since: Date; now: Date; cameraIds?: readonly string[] }): Promise<string[]> {
  const counts = await prisma.cameraEvent.findMany({
    where: {
      kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', projectId: { not: null }, zoneKey: { not: null }, startedAt: { gte: input.since, lte: input.now },
      ...(input.cameraIds ? { cameraId: { in: [...input.cameraIds] } } : {}),
    },
    orderBy: { startedAt: 'asc' },
    take: 20_000,
  });
  const withPeople = counts.filter((e) => Number((e.data as Record<string, unknown>).soNguoi ?? 0) > 0);
  if (!withPeople.length) return [];
  const zoneKeys = [...new Set(withPeople.map((e) => e.zoneKey!))];
  const zones = await prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } }, select: { zoneKey: true, version: true, kind: true } });
  const kindOf = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z.kind as string]));
  const inZone = withPeople.filter((e) => (OFF_HOURS_ZONE_KINDS as readonly string[]).includes(kindOf.get(`${e.zoneKey}|${e.zoneVersion}`) ?? ''));
  if (!inZone.length) return [];
  const calendars = await offHoursCalendars(prisma, [...new Set(inZone.map((e) => e.projectId!))], input.since, input.now);
  const off = inZone.filter((e) => isOffHours(e.startedAt, config.gioLamViec, calendars.get(e.projectId!)!));
  if (!off.length) return [];
  const rows: Prisma.CameraEventCreateManyInput[] = off.map((e) => ({
    id: randomUUID(),
    eventKey: `${DERIVED_KEY_PREFIX}${e.id}`,
    analyzerId: e.analyzerId,
    cameraId: e.cameraId,
    projectId: e.projectId,
    kind: 'NGUOI_NGOAI_GIO',
    startedAt: e.startedAt,
    endedAt: e.endedAt,
    sentAt: e.sentAt,
    receivedAt: input.now,
    zoneKey: e.zoneKey,
    zoneVersion: e.zoneVersion,
    data: { soNguoi: Number((e.data as Record<string, unknown>).soNguoi) },
    confidenceBp: e.confidenceBp,
    modelName: e.modelName,
    modelVersion: e.modelVersion,
    source: e.source,
    status: 'MOI',
  }));
  const existing = await prisma.cameraEvent.findMany({ where: { eventKey: { in: rows.map((r) => r.eventKey) } }, select: { analyzerId: true, eventKey: true } });
  const have = new Set(existing.map((x) => `${x.analyzerId}|${x.eventKey}`));
  const fresh = rows.filter((r) => !have.has(`${r.analyzerId}|${r.eventKey}`));
  if (!fresh.length) return [];
  await prisma.cameraEvent.createMany({ data: fresh, skipDuplicates: true });
  return fresh.map((r) => r.id as string);
}

// ---------------------------------------------------------------------------------------------------------------- chuyển M23

export interface TransferResult {
  daSinhNgoaiGio: number;
  boQuaTrongGio: number;
  daChuyen: number;
  noiLai: number;
  thongBao: number;
}

/**
 * Chuyển các cảnh báo an toàn đã qua tổng hợp sang M23 và gửi thông báo ngay. Gọi lại an toàn: chỉ xét sự kiện đầu còn MOI;
 * khóa nguồn của quan sát là mã sự kiện nên không sinh trùng. `cameraIds` giới hạn theo camera (kiểm thử); bỏ trống = mọi camera.
 */
export async function transferSafetyEvents(
  prisma: Db,
  config: CameraConfig,
  now: Date = new Date(),
  cameraIds?: readonly string[],
  onlyKinds?: readonly CameraSafetyEventKind[],
): Promise<TransferResult> {
  const result: TransferResult = { daSinhNgoaiGio: 0, boQuaTrongGio: 0, daChuyen: 0, noiLai: 0, thongBao: 0 };
  const since = new Date(now.getTime() - config.nhanTreGio * 3_600_000);
  const kinds = onlyKinds ? [...onlyKinds] : [...CAMERA_ALL_SAFETY_EVENT_TYPES];
  if (kinds.includes('NGUOI_NGOAI_GIO')) {
    const derived = await deriveOffHoursEvents(prisma, config, { since, now, cameraIds });
    result.daSinhNgoaiGio = derived.length;
    if (derived.length) await aggregateEvents(prisma, config, derived);
  }

  const events = await prisma.cameraEvent.findMany({
    where: { kind: { in: kinds }, status: 'MOI', mergedIntoId: null, projectId: { not: null }, ...(cameraIds ? { cameraId: { in: [...cameraIds] } } : {}) },
    orderBy: { startedAt: 'asc' },
    take: 2000,
  });
  if (!events.length) return result;

  // Sự kiện NGUOI_NGOAI_GIO do máy phân tích gửi: máy chủ xét lại theo giờ làm việc và lịch của dự án.
  const analyzerOffHours = events.filter((e) => e.kind === 'NGUOI_NGOAI_GIO' && !e.eventKey.startsWith(DERIVED_KEY_PREFIX));
  const calendars = await offHoursCalendars(prisma, [...new Set(analyzerOffHours.map((e) => e.projectId!))], since, now);

  const cameras = await prisma.camera.findMany({ where: { id: { in: [...new Set(events.map((e) => e.cameraId))] } }, select: { id: true, code: true, name: true } });
  const cameraOf = new Map(cameras.map((c) => [c.id, c]));
  const zoneKeys = [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))];
  const zones = zoneKeys.length ? await prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } }, select: { zoneKey: true, version: true, name: true } }) : [];
  const zoneName = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z.name]));

  for (const event of events) {
    if (event.kind === 'KHOI_LUA' && !config.khoiLua.bat) {
      await prisma.cameraEvent.updateMany({ where: { id: event.id, status: 'MOI' }, data: { status: 'BO_QUA', skipReason: 'CHUA_BAT_KHOI_LUA' } });
      continue;
    }
    if (analyzerOffHours.includes(event) && !isOffHours(event.startedAt, config.gioLamViec, calendars.get(event.projectId!)!)) {
      await prisma.cameraEvent.updateMany({ where: { id: event.id, status: 'MOI' }, data: { status: 'BO_QUA', skipReason: 'TRONG_GIO_LAM_VIEC' } });
      result.boQuaTrongGio += 1;
      continue;
    }
    const camera = cameraOf.get(event.cameraId);
    const zone = event.zoneKey && event.zoneVersion != null ? (zoneName.get(`${event.zoneKey}|${event.zoneVersion}`) ?? null) : null;
    const photos = await groupPhotos(prisma, event.id);
    // Nhóm đã có quan sát (sự kiện đầu cũ bị gộp vào sự kiện trễ này): nối lại, không sinh quan sát thứ hai.
    const merged = await prisma.cameraEvent.findMany({ where: { mergedIntoId: event.id }, select: { id: true } });
    const previous = merged.length
      ? await prisma.safetyObservation.findFirst({ where: { source: 'CAMERA', externalKey: { in: merged.map((m) => m.id) } } })
      : null;
    if (previous) {
      await prisma.safetyObservation.update({
        where: { id: previous.id },
        data: { externalKey: event.id, observedAt: event.startedAt, photoAttachmentId: previous.photoAttachmentId ?? photos[0]?.id ?? null },
      });
      await prisma.cameraEvent.updateMany({ where: { id: event.id, status: 'MOI' }, data: { status: 'DA_CHUYEN_M23' } });
      result.noiLai += 1;
      continue;
    }
    const fireSeverity = event.kind === 'KHOI_LUA' ? fireSeverityOf(event.data) : null;
    await recordObservation(prisma, {
      projectId: event.projectId!,
      nguon: 'CAMERA',
      khoaNguon: event.id,
      loai: event.kind,
      thoiDiem: event.startedAt,
      viTri: zone ? `${camera?.name ?? 'Camera'} — ${zone}` : (camera?.name ?? null),
      camera: camera?.code ?? null,
      doTinCayPhanVan: event.confidenceBp,
      anhId: photos[0]?.id ?? null,
      ghiChu:
        event.kind === 'KHOI_LUA'
          ? FIRE_DISCLAIMER
          : 'Cảnh báo của máy phân tích camera — chỉ là đề xuất, người phụ trách an toàn xác nhận hoặc báo sai.',
    });
    const moved = await prisma.cameraEvent.updateMany({ where: { id: event.id, status: 'MOI' }, data: { status: 'DA_CHUYEN_M23' } });
    if (moved.count === 0) continue;
    result.daChuyen += 1;
    const immediate =
      (event.kind === 'KHOI_LUA' && fireSeverity !== null && fireSeverityAtLeast(fireSeverity, config.khoiLua.mucThongBaoNgay)) ||
      (event.kind === 'NGUOI_NGOAI_GIO' && config.guiNgayNguoiNgoaiGio) ||
      (event.kind === 'VAO_VUNG_CAM' && config.guiNgayVaoVungCam);
    if (immediate) result.thongBao += await notifyImmediate(prisma, config, event, camera ?? null, zone, now, photos.length > 0);
  }
  return result;
}

/** Nội dung thông báo ngay: chỉ camera, vùng, giờ, số người (hoặc mức độ, ảnh với khói lửa). Không có danh tính hay suy đoán nguyên nhân (PL-17, CAM-1). */
export function immediateNoticeText(input: {
  kind: string;
  at: Date;
  cameraCode: string | null;
  cameraName: string | null;
  zone: string | null;
  people: number | null;
  projectCode: string;
  severity?: FireSeverity | null;
  hasPhoto?: boolean;
}): string {
  const local = new Date(input.at.getTime() + VN_OFFSET_MS);
  const hhmm = local.toISOString().slice(11, 16);
  const day = local.toISOString().slice(0, 10).split('-').reverse().join('/');
  const label = SAFETY_KIND_LABELS[input.kind as keyof typeof SAFETY_KIND_LABELS] ?? input.kind;
  const where = [input.cameraCode && input.cameraName ? `${input.cameraCode} – ${input.cameraName}` : (input.cameraCode ?? input.cameraName ?? 'camera'), input.zone ? `vùng ${input.zone}` : null]
    .filter(Boolean)
    .join(', ');
  if (input.kind === 'KHOI_LUA') {
    const level = input.severity ? ` (mức ${FIRE_SEVERITY_LABELS[input.severity]})` : '';
    const photo = input.hasPhoto ? ' Có ảnh minh chứng — mở màn hình Camera → Cảnh báo an toàn để xem.' : ' Mở màn hình Camera → Cảnh báo an toàn để xem ảnh minh chứng (nếu có).';
    return `Camera báo ${label}${level} ở dự án ${input.projectCode}, ${where}, lúc ${hhmm} ngày ${day}.${photo} ${FIRE_DISCLAIMER}`;
  }
  const people = input.people && input.people > 0 ? ` (${input.people} người)` : '';
  return `Camera báo ${label}${people} ở dự án ${input.projectCode}, ${where}, lúc ${hhmm} ngày ${day}. Đây là cảnh báo của máy, cần người kiểm tra và xác nhận.`;
}

/** Người nhận thông báo ngay theo cấu hình (mục 3.1): vai trò gán theo dự án; PHU_TRACH_AN_TOAN = người phụ trách an toàn. Chỉ tài khoản nội bộ đang hoạt động. */
export async function immediateRecipients(prisma: Db, config: CameraConfig, projectId: string, at: Date): Promise<string[]> {
  const codes = config.nguoiNhanThongBaoNgay;
  const ids = new Set<string>();
  // Mã không phải vai trò có thật thì bỏ qua (cấu hình gõ sai không làm hỏng tiến trình).
  const roles = codes.filter((c) => c !== SAFETY_OFFICER && c in ROLE_PERMISSIONS);
  if (codes.includes(SAFETY_OFFICER)) {
    const officers = await prisma.keyPersonnel.findMany({ where: { projectId, role: 'PHU_TRACH_AN_TOAN', userId: { not: null } }, select: { userId: true, fromDate: true, toDate: true } });
    const day = new Date(`${vnDate(at)}T00:00:00.000Z`);
    for (const o of officers) if (keyPersonActiveOn(o, day)) ids.add(o.userId!);
    roles.push('CAN_BO_AN_TOAN');
  }
  if (roles.length) {
    const assigned = await prisma.roleAssignment.findMany({ where: { projectId, role: { in: roles as never[] } }, select: { userId: true } });
    for (const a of assigned) ids.add(a.userId);
  }
  if (!ids.size) return [];
  const active = await prisma.user.findMany({ where: { id: { in: [...ids] }, active: true, external: false }, select: { id: true } });
  return active.map((u) => u.id).sort();
}

async function notifyImmediate(
  prisma: Db,
  config: CameraConfig,
  event: { id: string; kind: string; projectId: string | null; startedAt: Date; data: unknown },
  camera: { code: string; name: string } | null,
  zone: string | null,
  now: Date,
  hasPhoto = false,
): Promise<number> {
  const projectId = event.projectId!;
  const recipients = await immediateRecipients(prisma, config, projectId, event.startedAt);
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { code: true } });
  const people = Number((event.data as Record<string, unknown>)?.soNguoi ?? 0) || null;
  const severity = event.kind === 'KHOI_LUA' ? fireSeverityOf(event.data) : null;
  const message = immediateNoticeText({ kind: event.kind, at: event.startedAt, cameraCode: camera?.code ?? null, cameraName: camera?.name ?? null, zone, people, projectCode: project?.code ?? '', severity, hasPhoto });
  // CAM-2 (docs/75): mở chuỗi báo vượt cấp (bậc 0 = người nhận thông báo ngay). Không có người nhận bậc 0 thì vẫn mở để bậc sau nhận.
  const escalationSeverity = severity ?? (typeof (event.data as Record<string, unknown>)?.mucDo === 'string' ? String((event.data as Record<string, unknown>).mucDo) : null);
  await openEscalation(prisma, config, { eventId: event.id, projectId, kind: event.kind, severity: escalationSeverity, message, recipientIds: recipients, now });
  if (!recipients.length) return 0;
  const created = await prisma.reminderNotification.createMany({
    data: recipients.map((userId) => ({
      userId,
      projectId,
      key: `CAMERA:CANH_BAO_NGAY:${event.id}`,
      kind: 'CAMERA',
      entityId: event.id,
      message,
      dueDate: new Date(`${vnDate(event.startedAt)}T00:00:00.000Z`),
      level: 'QUA_HAN',
      milestone: null,
      channels: ['UNG_DUNG'],
    })),
    skipDuplicates: true,
  });
  return created.count;
}

/** Ảnh đến sau sự kiện (máy phân tích gửi sự kiện trước, ảnh sau): gắn ảnh vào quan sát của nhóm nếu quan sát chưa có ảnh. */
export async function linkObservationPhoto(prisma: Db, event: { id: string; mergedIntoId: string | null; kind: string }, attachmentId: string): Promise<boolean> {
  if (!(CAMERA_ALL_SAFETY_EVENT_TYPES as readonly string[]).includes(event.kind)) return false;
  const primaryId = event.mergedIntoId ?? event.id;
  const updated = await prisma.safetyObservation.updateMany({ where: { source: 'CAMERA', externalKey: primaryId, photoAttachmentId: null }, data: { photoAttachmentId: attachmentId } });
  return updated.count > 0;
}

// ---------------------------------------------------------------------------------------------------------------- độ chính xác

/** Kết quả xử lý của quan sát gắn với sự kiện đầu (null = chưa chuyển hoặc chưa có quan sát). */
export async function observationStatusByEvent(prisma: Pick<PrismaService, 'safetyObservation'>, eventIds: readonly string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (let i = 0; i < eventIds.length; i += 5000) {
    const rows = await prisma.safetyObservation.findMany({ where: { source: 'CAMERA', externalKey: { in: eventIds.slice(i, i + 5000) as string[] } }, select: { externalKey: true, status: true } });
    for (const r of rows) if (r.externalKey) map.set(r.externalKey, r.status);
  }
  return map;
}

/** Tỷ lệ báo sai phần vạn trên số lượt đã xử lý (xác nhận + báo sai); chưa có lượt nào thì null. Làm tròn xuống. */
export function falseAlarmRateBp(confirmed: number, falseAlarms: number): number | null {
  const decided = confirmed + falseAlarms;
  return decided === 0 ? null : Math.floor((falseAlarms * 10_000) / decided);
}

/** Nhóm có tỷ lệ báo sai cao: tỷ lệ > ngưỡng (chặt) và số lượt đã xử lý ≥ tối thiểu. */
export function isHighFalseAlarm(confirmed: number, falseAlarms: number, rule: CameraConfig['baoSaiCao']): boolean {
  const rate = falseAlarmRateBp(confirmed, falseAlarms);
  return rate !== null && confirmed + falseAlarms >= rule.toiThieuLuot && rate > rule.tyLeBp;
}

export interface FalseAlarmGroup {
  cameraId: string;
  cameraCode: string;
  loai: string;
  moHinh: string;
  soXacNhan: number;
  soBaoSai: number;
  tyLeBaoSaiBp: number | null;
}

/** Thống kê camera × loại × mô hình trong `soNgay` ngày gần nhất (theo thời điểm sự kiện), chỉ sự kiện đầu của nhóm gộp. */
export async function falseAlarmGroups(prisma: Db, days: number, now: Date): Promise<FalseAlarmGroup[]> {
  const events = await prisma.cameraEvent.findMany({
    where: { kind: { in: [...CAMERA_ALL_SAFETY_EVENT_TYPES] }, mergedIntoId: null, status: 'DA_CHUYEN_M23', startedAt: { gte: new Date(now.getTime() - days * DAY_MS) } },
    select: { id: true, cameraId: true, kind: true, modelName: true, modelVersion: true },
    take: 200_000,
  });
  const statuses = await observationStatusByEvent(prisma, events.map((e) => e.id));
  const groups = new Map<string, FalseAlarmGroup>();
  for (const e of events) {
    const moHinh = e.modelName ? (e.modelVersion ? `${e.modelName} ${e.modelVersion}` : e.modelName) : 'Không khai báo mô hình';
    const key = `${e.cameraId}|${e.kind}|${moHinh}`;
    const g = groups.get(key) ?? { cameraId: e.cameraId, cameraCode: '', loai: e.kind, moHinh, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null };
    const s = statuses.get(e.id);
    if (s === 'XAC_NHAN') g.soXacNhan += 1;
    if (s === 'BAO_SAI') g.soBaoSai += 1;
    groups.set(key, g);
  }
  const cams = groups.size ? await prisma.camera.findMany({ where: { id: { in: [...new Set([...groups.values()].map((g) => g.cameraId))] } }, select: { id: true, code: true } }) : [];
  const codeOf = new Map(cams.map((c) => [c.id, c.code]));
  return [...groups.values()].map((g) => ({ ...g, cameraCode: codeOf.get(g.cameraId) ?? '', tyLeBaoSaiBp: falseAlarmRateBp(g.soXacNhan, g.soBaoSai) }));
}

// ---------------------------------------------------------------------------------------------------------------- sổ AI

/** Mã chức năng AI camera trong sổ đăng ký (src/ai/ai-registry.ts) và loại sự kiện tương ứng (để đo tỷ lệ báo sai). */
export const CAMERA_AI_FUNCTION_KINDS: Record<string, readonly string[]> = {
  CAMERA_DEM_XE: ['XE_QUA_VACH'],
  CAMERA_DEM_NGUOI: ['DEM_NGUOI', 'NGUOI_NGOAI_GIO'],
  CAMERA_TRANG_THAI_MAY: ['MAY_HOAT_DONG'],
  CAMERA_THIEU_MU_AO: ['KHONG_MU', 'KHONG_AO_PHAN_QUANG'],
  CAMERA_VAO_VUNG_CAM: ['VAO_VUNG_CAM'],
};

export interface CameraAiMeasurement {
  moHinh: { ten: string; phienBan: string | null; giayPhep: string | null }[];
  soXacNhan: number;
  soBaoSai: number;
  /** Chỉ chức năng có cảnh báo cần xác nhận mới đo được; số đếm (xe, máy) thì null. */
  tyLeBaoSaiBp: number | null;
  soNgay: number;
}

/** Số đo cho sổ đăng ký chức năng AI: mô hình máy phân tích khai báo hoặc đã gửi kèm sự kiện; tỷ lệ báo sai trong `soNgay` ngày. */
export async function cameraAiMeasurements(prisma: Db, config: CameraConfig, now: Date): Promise<Map<string, CameraAiMeasurement>> {
  const analyzers = await prisma.cameraAnalyzer.findMany({ where: { status: { not: 'THU_HOI' } }, select: { capabilities: true } });
  const declared: { ten: string; phienBan: string | null; giayPhep: string | null }[] = [];
  for (const a of analyzers) {
    const models = (a.capabilities as { moHinh?: unknown } | null)?.moHinh;
    if (!Array.isArray(models)) continue;
    for (const m of models as Record<string, unknown>[]) {
      if (typeof m?.ten !== 'string') continue;
      declared.push({ ten: m.ten, phienBan: typeof m.phienBan === 'string' ? m.phienBan : null, giayPhep: typeof m.giayPhep === 'string' ? m.giayPhep : null });
    }
  }
  const groups = await falseAlarmGroups(prisma, config.baoSaiCao.soNgay, now);
  const since = new Date(now.getTime() - config.baoSaiCao.soNgay * DAY_MS);
  const out = new Map<string, CameraAiMeasurement>();
  for (const [code, kinds] of Object.entries(CAMERA_AI_FUNCTION_KINDS)) {
    const used = await prisma.cameraEvent.findMany({ where: { kind: { in: kinds as never[] }, modelName: { not: null }, startedAt: { gte: since } }, distinct: ['modelName', 'modelVersion'], select: { modelName: true, modelVersion: true }, take: 20 });
    const models = new Map<string, { ten: string; phienBan: string | null; giayPhep: string | null }>();
    for (const m of declared) models.set(`${m.ten}|${m.phienBan ?? ''}`, m);
    for (const m of used) if (!models.has(`${m.modelName}|${m.modelVersion ?? ''}`)) models.set(`${m.modelName}|${m.modelVersion ?? ''}`, { ten: m.modelName!, phienBan: m.modelVersion, giayPhep: null });
    const mine = groups.filter((g) => kinds.includes(g.loai));
    const confirmed = mine.reduce((a, g) => a + g.soXacNhan, 0);
    const falseAlarms = mine.reduce((a, g) => a + g.soBaoSai, 0);
    const alerting = kinds.some((k) => (CAMERA_ALL_SAFETY_EVENT_TYPES as readonly string[]).includes(k));
    out.set(code, { moHinh: [...models.values()], soXacNhan: confirmed, soBaoSai: falseAlarms, tyLeBaoSaiBp: alerting ? falseAlarmRateBp(confirmed, falseAlarms) : null, soNgay: config.baoSaiCao.soNgay });
  }
  return out;
}
