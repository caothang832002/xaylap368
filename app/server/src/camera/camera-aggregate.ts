// M24-3 (docs/57 mục 3.3, 4.2, 4.3; kiểm thử M24 số 4, 5, 6): tổng hợp từ sự kiện thô.
//  - vùng bỏ qua, độ tin cậy tối thiểu của cảnh báo an toàn, gộp cảnh báo trùng (cùng camera – vùng – loại trong cửa sổ gộp);
//  - đếm theo giờ (xe vào/ra theo loại xe, số người lớn nhất và trung vị) và đoạn hoạt động máy (ghép khe hở ≤ khePhutGhepDoan);
//  - dựng lại từ sự kiện thô còn trong thời hạn lưu (sự kiện trễ tới 72 giờ làm tổng hợp giờ đó tự tính lại);
//  - ảnh tiến độ theo lịch (±lechLichChupPhut) và ảnh của sự kiện đã gộp (tối đa 3, ưu tiên độ tin cậy cao).
// Mọi ngưỡng lấy từ cấu hình `camera` (camera-config.ts). Kết quả máy chỉ là đề xuất: không sửa số liệu nguồn nào.
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CAMERA_SAFETY_EVENT_TYPES, type CameraConfig } from './camera-config.js';

export const MAX_GROUP_PHOTOS = 3;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * HOUR_MS;
const SAFETY = new Set<string>(CAMERA_SAFETY_EVENT_TYPES);

type Db = Pick<PrismaService, 'cameraEvent' | 'cameraZone' | 'cameraHourlyCount' | 'cameraMachineSegment' | 'attachment' | '$transaction'>;

export function floorHour(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

/** Nửa đêm giờ Việt Nam của ngày chứa `at`, tính ra thời điểm UTC. */
export function vnDayStart(at: Date): Date {
  return new Date(Math.floor((at.getTime() + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS);
}

export interface AggregateResult {
  boQuaVungBoQua: number;
  boQuaDuoiDoTinCay: number;
  gop: number;
  tongHop: number;
  gioDaTinhLai: number;
  ngayMayDaTinhLai: number;
}

/**
 * Xử lý các sự kiện mới nhận (trạng thái MOI), theo thứ tự thời gian để việc gộp ổn định dù lô gửi lộn xộn.
 * Cảnh báo an toàn qua được độ tin cậy và gộp thì giữ MOI (hàng chờ của M24-5); các loại còn lại thành DA_TONG_HOP.
 * Gọi lại với cùng sự kiện không đổi kết quả (chỉ xét sự kiện còn MOI).
 */
export async function aggregateEvents(prisma: Db, config: CameraConfig, eventIds: string[]): Promise<AggregateResult> {
  const result: AggregateResult = { boQuaVungBoQua: 0, boQuaDuoiDoTinCay: 0, gop: 0, tongHop: 0, gioDaTinhLai: 0, ngayMayDaTinhLai: 0 };
  if (eventIds.length === 0) return result;
  const events = await prisma.cameraEvent.findMany({ where: { id: { in: eventIds }, status: 'MOI' }, orderBy: [{ startedAt: 'asc' }, { createdAt: 'asc' }] });
  if (events.length === 0) return result;

  const zoneKeys = [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))];
  const zones = zoneKeys.length ? await prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } } }) : [];
  const zoneOf = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z]));

  const hours = new Map<string, { cameraId: string; hour: Date }>();
  const days = new Map<string, { cameraId: string; day: Date }>();
  const windowMs = config.cuaSoGopPhut * 60_000;
  // Sự kiện của lượt này chưa xét tới: không dùng làm "sự kiện đầu" hay bị gộp trước khi được xét (còn phải qua vùng bỏ qua, độ tin cậy).
  const pending = new Set(events.map((e) => e.id));

  for (const event of events) {
    pending.delete(event.id);
    const zone = event.zoneKey && event.zoneVersion != null ? zoneOf.get(`${event.zoneKey}|${event.zoneVersion}`) : undefined;
    if (zone?.kind === 'VUNG_BO_QUA') {
      await prisma.cameraEvent.update({ where: { id: event.id }, data: { status: 'BO_QUA', skipReason: 'TRONG_VUNG_BO_QUA' } });
      result.boQuaVungBoQua += 1;
      continue;
    }
    if (event.kind === 'KHOI_LUA') {
      // CAM-1 (docs/75): mặc định tắt; khi bật thì KHÔNG gộp theo cửa sổ 10 phút — mỗi sự kiện chuyển sang hàng chờ và thông báo ngay riêng.
      if (!config.khoiLua.bat) {
        await prisma.cameraEvent.update({ where: { id: event.id }, data: { status: 'BO_QUA', skipReason: 'CHUA_BAT_KHOI_LUA' } });
      }
      continue;
    }
    if (SAFETY.has(event.kind)) {
      const min = config.doTinCayToiThieuBp[event.kind as (typeof CAMERA_SAFETY_EVENT_TYPES)[number]];
      // Không báo độ tin cậy thì coi là chưa đủ tin cậy (đóng khi không chắc).
      if ((event.confidenceBp ?? 0) < min) {
        await prisma.cameraEvent.update({ where: { id: event.id }, data: { status: 'BO_QUA', skipReason: 'DUOI_DO_TIN_CAY' } });
        result.boQuaDuoiDoTinCay += 1;
        continue;
      }
      const first = await prisma.cameraEvent.findFirst({
        where: {
          id: { notIn: [event.id, ...pending] },
          cameraId: event.cameraId,
          kind: event.kind,
          zoneKey: event.zoneKey,
          mergedIntoId: null,
          status: { in: ['MOI', 'DA_CHUYEN_M23'] },
          startedAt: { lte: event.startedAt, gt: new Date(event.startedAt.getTime() - windowMs) },
        },
        orderBy: { startedAt: 'desc' },
      });
      if (first) {
        await prisma.cameraEvent.update({
          where: { id: first.id },
          data: { occurrenceCount: { increment: event.occurrenceCount }, endedAt: event.endedAt > first.endedAt ? event.endedAt : first.endedAt },
        });
        await prisma.cameraEvent.update({ where: { id: event.id }, data: { status: 'BO_QUA', skipReason: 'GOP_VAO_SU_KIEN_TRUOC', mergedIntoId: first.id } });
        result.gop += 1;
      } else {
        // Sự kiện trễ đến sau: nếu đã có sự kiện đầu muộn hơn trong cửa sổ thì sự kiện này mới là sự kiện đầu, gộp các sự kiện đó vào nó.
        const later = await prisma.cameraEvent.findMany({
          where: {
            id: { notIn: [event.id, ...pending] },
            cameraId: event.cameraId,
            kind: event.kind,
            zoneKey: event.zoneKey,
            mergedIntoId: null,
            status: { in: ['MOI', 'DA_CHUYEN_M23'] },
            startedAt: { gt: event.startedAt, lt: new Date(event.startedAt.getTime() + windowMs) },
          },
        });
        for (const l of later) {
          await prisma.cameraEvent.updateMany({ where: { mergedIntoId: l.id }, data: { mergedIntoId: event.id } });
          await prisma.cameraEvent.update({ where: { id: l.id }, data: { status: 'BO_QUA', skipReason: 'GOP_VAO_SU_KIEN_TRUOC', mergedIntoId: event.id } });
          await prisma.cameraEvent.update({
            where: { id: event.id },
            data: { occurrenceCount: { increment: l.occurrenceCount }, endedAt: l.endedAt > event.endedAt ? l.endedAt : event.endedAt },
          });
          result.gop += 1;
        }
      }
      continue;
    }
    await prisma.cameraEvent.update({ where: { id: event.id }, data: { status: 'DA_TONG_HOP' } });
    result.tongHop += 1;
    if (event.kind === 'XE_QUA_VACH' || event.kind === 'DEM_NGUOI') {
      const hour = floorHour(event.startedAt);
      hours.set(`${event.cameraId}|${hour.getTime()}`, { cameraId: event.cameraId, hour });
    } else if (event.kind === 'MAY_HOAT_DONG') {
      const day = vnDayStart(event.startedAt);
      days.set(`${event.cameraId}|${day.getTime()}`, { cameraId: event.cameraId, day });
    }
  }
  for (const h of hours.values()) await rebuildHour(prisma, h.cameraId, h.hour);
  for (const d of days.values()) await rebuildMachineDay(prisma, config, d.cameraId, d.day);
  result.gioDaTinhLai = hours.size;
  result.ngayMayDaTinhLai = days.size;
  return result;
}

/** Xử lý các sự kiện còn MOI (ví dụ lần tổng hợp trước bị ngắt giữa chừng). */
export async function aggregatePending(prisma: Db, config: CameraConfig, limit = 2000): Promise<AggregateResult> {
  const rows = await prisma.cameraEvent.findMany({ where: { status: 'MOI' }, select: { id: true }, orderBy: { startedAt: 'asc' }, take: limit });
  return aggregateEvents(prisma, config, rows.map((r) => r.id));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.floor((sorted[mid - 1]! + sorted[mid]!) / 2);
}

/** Tính lại đếm theo giờ của một camera trong một giờ từ sự kiện thô (đã tổng hợp). Xóa rồi dựng lại trong một giao dịch. */
export async function rebuildHour(prisma: Db, cameraId: string, hour: Date): Promise<number> {
  const start = floorHour(hour);
  const end = new Date(start.getTime() + HOUR_MS);
  const events = await prisma.cameraEvent.findMany({
    where: { cameraId, kind: { in: ['XE_QUA_VACH', 'DEM_NGUOI'] }, status: 'DA_TONG_HOP', projectId: { not: null }, startedAt: { gte: start, lt: end } },
    orderBy: { startedAt: 'asc' },
  });
  const sums = new Map<string, { projectId: string; zoneKey: string | null; metric: string; vehicleType: string | null; value: number }>();
  const people = new Map<string, { projectId: string; zoneKey: string | null; values: number[] }>();
  for (const e of events) {
    const data = e.data as Record<string, unknown>;
    if (e.kind === 'XE_QUA_VACH') {
      const metric = data.chieu === 'RA' ? 'XE_RA' : 'XE_VAO';
      const vehicleType = String(data.loaiXe ?? 'KHAC');
      const key = `${e.projectId}|${e.zoneKey ?? ''}|${metric}|${vehicleType}`;
      const cur = sums.get(key) ?? { projectId: e.projectId!, zoneKey: e.zoneKey, metric, vehicleType, value: 0 };
      cur.value += Number(data.soLuong ?? 1);
      sums.set(key, cur);
    } else {
      const key = `${e.projectId}|${e.zoneKey ?? ''}`;
      const cur = people.get(key) ?? { projectId: e.projectId!, zoneKey: e.zoneKey, values: [] };
      cur.values.push(Number(data.soNguoi ?? 0));
      people.set(key, cur);
    }
  }
  const rows: Prisma.CameraHourlyCountCreateManyInput[] = [];
  for (const s of sums.values()) rows.push({ id: randomUUID(), projectId: s.projectId, cameraId, zoneKey: s.zoneKey, hourStart: start, metric: s.metric, vehicleType: s.vehicleType, value: s.value });
  for (const p of people.values()) {
    rows.push({ id: randomUUID(), projectId: p.projectId, cameraId, zoneKey: p.zoneKey, hourStart: start, metric: 'NGUOI_LON_NHAT', vehicleType: null, value: Math.max(...p.values) });
    rows.push({ id: randomUUID(), projectId: p.projectId, cameraId, zoneKey: p.zoneKey, hourStart: start, metric: 'NGUOI_TRUNG_VI', vehicleType: null, value: median(p.values) });
  }
  await prisma.$transaction([prisma.cameraHourlyCount.deleteMany({ where: { cameraId, hourStart: start } }), prisma.cameraHourlyCount.createMany({ data: rows })]);
  return rows.length;
}

/** Tính lại các đoạn hoạt động máy của một camera trong một ngày giờ Việt Nam từ sự kiện thô `MAY_HOAT_DONG`. */
export async function rebuildMachineDay(prisma: Db, config: CameraConfig, cameraId: string, dayStart: Date): Promise<number> {
  const start = vnDayStart(dayStart);
  const end = new Date(start.getTime() + DAY_MS);
  const events = await prisma.cameraEvent.findMany({
    where: { cameraId, kind: 'MAY_HOAT_DONG', status: 'DA_TONG_HOP', projectId: { not: null }, startedAt: { gte: start, lt: end } },
    orderBy: { startedAt: 'asc' },
  });
  const zoneKeys = [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))];
  const zones = zoneKeys.length ? await prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } } }) : [];
  const zoneOf = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z]));
  const gapMs = config.khePhutGhepDoan * 60_000;
  type Segment = { projectId: string; zoneKey: string | null; machineId: string | null; machineType: string | null; fromAt: Date; toAt: Date; state: string };
  const open = new Map<string, Segment>();
  const done: Segment[] = [];
  for (const e of events) {
    const data = e.data as Record<string, unknown>;
    const state = String(data.trangThai ?? 'KHONG_THAY');
    const seconds = Number(data.soGiay ?? 0);
    const toAt = new Date(Math.max(e.endedAt.getTime(), e.startedAt.getTime() + seconds * 1000));
    const zone = e.zoneKey && e.zoneVersion != null ? zoneOf.get(`${e.zoneKey}|${e.zoneVersion}`) : undefined;
    // Mỗi (dự án, vùng) có chuỗi riêng; đổi trạng thái hoặc khe quá lớn thì đóng đoạn cũ.
    const key = `${e.projectId}|${e.zoneKey ?? ''}`;
    const cur = open.get(key);
    if (cur && cur.state === state && e.startedAt.getTime() - cur.toAt.getTime() <= gapMs) {
      if (toAt > cur.toAt) cur.toAt = toAt;
      continue;
    }
    if (cur) done.push(cur);
    open.set(key, { projectId: e.projectId!, zoneKey: e.zoneKey, machineId: zone?.machineId ?? null, machineType: zone?.machineType ?? null, fromAt: e.startedAt, toAt, state });
  }
  done.push(...open.values());
  const rows: Prisma.CameraMachineSegmentCreateManyInput[] = done.map((s) => ({ id: randomUUID(), cameraId, ...s }));
  await prisma.$transaction([prisma.cameraMachineSegment.deleteMany({ where: { cameraId, fromAt: { gte: start, lt: end } } }), prisma.cameraMachineSegment.createMany({ data: rows })]);
  return rows.length;
}

/**
 * Dựng lại toàn bộ đếm theo giờ và đoạn máy của một camera trong khoảng [from, to) từ sự kiện thô.
 * Chỉ động tới phần còn sự kiện thô trong thời hạn lưu (`suKienThoNgay`): quá hạn thì giữ nguyên tổng hợp cũ, không xóa.
 */
export async function rebuildAggregates(prisma: Db, config: CameraConfig, input: { cameraId: string; from: Date; to: Date; now?: Date }): Promise<{ gio: number; ngay: number }> {
  const now = input.now ?? new Date();
  const earliest = new Date(now.getTime() - config.thoiHanLuu.suKienThoNgay * DAY_MS);
  const from = new Date(Math.max(input.from.getTime(), earliest.getTime()));
  if (from >= input.to) return { gio: 0, ngay: 0 };
  const hourSet = new Map<number, Date>();
  for (let t = floorHour(from).getTime(); t < input.to.getTime(); t += HOUR_MS) hourSet.set(t, new Date(t));
  const daySet = new Map<number, Date>();
  for (let t = vnDayStart(from).getTime(); t < input.to.getTime(); t += DAY_MS) daySet.set(t, new Date(t));
  for (const hour of hourSet.values()) await rebuildHour(prisma, input.cameraId, hour);
  for (const day of daySet.values()) await rebuildMachineDay(prisma, config, input.cameraId, day);
  return { gio: hourSet.size, ngay: daySet.size };
}

// ---------------------------------------------------------------------------------------------------------------- ảnh

export interface SnapshotSchedule {
  times: string[];
  weekdays: number[];
}

/** Giờ chụp theo lịch (giờ Việt Nam) có trúng ±`toleranceMin` phút quanh `at` không; thứ trong tuần 1–7 (1 = thứ hai), rỗng = mọi ngày. */
export function isOnSchedule(schedule: SnapshotSchedule | null, at: Date, toleranceMin: number): boolean {
  if (!schedule || schedule.times.length === 0) return false;
  const local = new Date(at.getTime() + VN_OFFSET_MS);
  const weekday = ((local.getUTCDay() + 6) % 7) + 1;
  if (schedule.weekdays.length > 0 && !schedule.weekdays.includes(weekday)) return false;
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60;
  return schedule.times.some((clock) => {
    const [h, m] = clock.split(':').map(Number);
    return Math.abs(minute - (h! * 60 + m!)) <= toleranceMin;
  });
}

/** Ảnh của một sự kiện gồm cả ảnh của các sự kiện đã gộp vào nó: tối đa 3, độ tin cậy cao trước, rồi ảnh đến trước. */
export async function groupPhotos(prisma: Pick<PrismaService, 'cameraEvent' | 'attachment'>, primaryId: string) {
  const merged = await prisma.cameraEvent.findMany({ where: { mergedIntoId: primaryId }, select: { id: true, confidenceBp: true } });
  const primary = await prisma.cameraEvent.findUnique({ where: { id: primaryId }, select: { id: true, confidenceBp: true } });
  if (!primary) return [];
  const confidence = new Map<string, number>([[primary.id, primary.confidenceBp ?? 0], ...merged.map((m) => [m.id, m.confidenceBp ?? 0] as [string, number])]);
  const photos = await prisma.attachment.findMany({ where: { entityType: 'CameraEvent', entityId: { in: [...confidence.keys()] } }, orderBy: { createdAt: 'asc' } });
  return photos
    .map((p, index) => ({ photo: p, confidence: confidence.get(p.entityId) ?? 0, index }))
    .sort((a, b) => b.confidence - a.confidence || a.index - b.index)
    .slice(0, MAX_GROUP_PHOTOS)
    .map((x) => x.photo);
}
