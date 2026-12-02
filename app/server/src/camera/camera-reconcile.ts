// M24-4 (docs/57 mục 3.3, 4.4, 4.6; kiểm thử M24 số 7, 8, 9, 14 phần đối chiếu): đối chiếu số camera với số hệ thống.
//  - Xe – kho (b): lượt xe vào ở các vạch cổng (chỉ loại xe được chọn) so với phiếu nhập kho M9 đã ghi sổ + vé giao M16 đã nhận + chuyến xe M16
//    đã xác nhận (chuyến đã gắn vé đã đếm thì không đếm lại);
//  - Người – chấm công (c): số người lớn nhất trong cửa sổ quanh mốc khung giờ so với công nhân CO_MAT trên thẻ chấm công đã duyệt
//    của ca bao trùm khung giờ; chỉ cảnh báo khi mọi camera đếm người của dự án có cờ "phủ toàn bộ khu làm việc";
//  - Máy – ca máy (d): phút chạy theo camera (đoạn CHAY) so với phút chạy trên dòng máy của thẻ chấm công đã duyệt.
// Chỉ cảnh báo: KHÔNG sửa phiếu kho, vé, thẻ chấm công hay ca máy. Mọi số camera là "số camera — tham khảo". Không có số tiền.
// Ngưỡng lệch là CẤU HÌNH (camera-config.ts): lệch phải vượt CẢ ngưỡng tuyệt đối LẪN ngưỡng tỷ lệ mới là CHO_XEM; vượt một ngưỡng thì KHOP.
// Tỷ lệ lệch tính theo phần vạn so với số lớn hơn trong hai số (không chia cho 0, đối xứng giữa hai phía).
import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { shiftConfigOf, shiftCodeOf, SHIFT_SETTING_KEY, type ShiftConfig } from '../labor/shift-config.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { vnDayStart } from './camera-aggregate.js';
import { cameraConfig, type CameraConfig } from './camera-config.js';

const MIN_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export const RECON_AUTO_REASON = {
  CHUA_CO_SO_LIEU_HE_THONG: 'CHUA_CO_SO_LIEU_HE_THONG',
  CAMERA_KHONG_PHU_HET: 'CAMERA_KHONG_PHU_HET',
  MAT_TIN_HIEU_QUA_NGUONG: 'MAT_TIN_HIEU_QUA_NGUONG',
  NGUOI_BO_QUA: 'NGUOI_BO_QUA',
} as const;

export const RECON_AUTO_REASON_TEXT: Record<string, string> = {
  CHUA_CO_SO_LIEU_HE_THONG: 'Chưa có số liệu hệ thống',
  CAMERA_KHONG_PHU_HET: 'Camera không phủ hết khu làm việc',
  MAT_TIN_HIEU_QUA_NGUONG: 'Camera mất tín hiệu quá nhiều trong giờ làm việc',
  NGUOI_BO_QUA: 'Người kiểm đã bỏ qua',
};

export const RECON_NOTES = {
  XE_KHO: 'Xe vào công trường không chỉ là xe chở vật tư; lệch là việc cần kiểm, không phải kết luận.',
  NGUOI_CHAM_CONG: 'Camera đếm cả cán bộ và khách; ngưỡng cấu hình đã tính đến điều này.',
  MAY_CA_MAY: 'Giờ chạy theo camera chỉ là số tham khảo.',
  CHUNG: 'Số camera — tham khảo.',
} as const;

// ------------------------------------------------------------------------------------------------------------- hàm thuần

export interface DiffResult {
  diffAbs: number;
  /** Phần vạn so với số lớn hơn; làm tròn xuống. */
  diffBp: number;
  exceeded: boolean;
}

/** Lệch vượt CẢ hai ngưỡng (tuyệt đối và tỷ lệ) thì exceeded. Hai số bằng nhau không bao giờ vượt, kể cả khi ngưỡng bằng 0. */
export function evaluateDiff(camera: number, system: number, minAbs: number, minBp: number): DiffResult {
  const diffAbs = Math.abs(camera - system);
  const base = Math.max(camera, system);
  const diffBp = base === 0 ? 0 : Math.floor((diffAbs * 10_000) / base);
  const exceeded = diffAbs > 0 && diffAbs >= minAbs && diffAbs * 10_000 >= minBp * base;
  return { diffAbs, diffBp, exceeded };
}

/** Giờ "HH:MM" thành số phút trong ngày. */
export function clockMinutes(clock: string): number {
  const [h, m] = clock.split(':').map(Number);
  return h! * 60 + m!;
}

/** Ca (theo danh mục `caLamViec`) có bao trùm phút `minute` của ngày không; ca đêm vắt qua nửa đêm: từ giờ bắt đầu đến hết ngày hoặc từ 0 giờ đến giờ kết thúc. */
export function shiftCovers(start: string, end: string, minute: number): boolean {
  const s = clockMinutes(start);
  const e = clockMinutes(end);
  if (s === e) return true;
  return s < e ? minute >= s && minute < e : minute >= s || minute < e;
}

export interface SignalTransition {
  at: Date;
  /** MAT = mất tín hiệu; CO = có tín hiệu lại. */
  to: 'MAT' | 'CO';
}

export interface LossInterval {
  from: Date;
  to: Date;
}

/**
 * Khoảng mất tín hiệu của một camera trong [from, to): ghép các chuyển trạng thái theo thứ tự thời gian. Camera còn mất tín hiệu ở cuối kỳ
 * thì khoảng kéo đến `to`; camera đã mất tín hiệu từ trước kỳ (`lostBefore`) thì khoảng bắt đầu từ `from`.
 */
export function lossIntervals(transitions: readonly SignalTransition[], from: Date, to: Date, lostBefore = false): LossInterval[] {
  const sorted = [...transitions].sort((a, b) => a.at.getTime() - b.at.getTime());
  const out: LossInterval[] = [];
  let open: Date | null = lostBefore ? from : null;
  for (const t of sorted) {
    if (t.at.getTime() >= to.getTime()) break;
    if (t.to === 'MAT') {
      if (open === null) open = t.at.getTime() < from.getTime() ? from : t.at;
    } else if (open !== null) {
      const end = t.at.getTime() < from.getTime() ? from : t.at;
      if (end.getTime() > open.getTime()) out.push({ from: open, to: end });
      open = null;
    }
  }
  if (open !== null && to.getTime() > open.getTime()) out.push({ from: open, to });
  return out;
}

/** Số phút làm việc (giờ làm việc cấu hình, giờ Việt Nam) của ngày `dayStart` nằm trong các khoảng. */
export function lostWorkingMinutes(intervals: readonly LossInterval[], dayStart: Date, hours: { tu: string; den: string }): number {
  const winFrom = dayStart.getTime() + clockMinutes(hours.tu) * MIN_MS;
  const winTo = dayStart.getTime() + clockMinutes(hours.den) * MIN_MS;
  let total = 0;
  for (const i of intervals) {
    const overlap = Math.min(winTo, i.to.getTime()) - Math.max(winFrom, i.from.getTime());
    if (overlap > 0) total += overlap / MIN_MS;
  }
  return Math.round(total);
}

export interface ReconDecision {
  status: 'KHOP' | 'CHO_XEM' | 'BO_QUA';
  autoReason: string | null;
  exceeded: boolean;
  diffAbs: number;
  diffBp: number;
}

/**
 * Quyết định trạng thái một dòng đối chiếu. Thứ tự ưu tiên: camera không phủ hết (chỉ loại người) → mất tín hiệu quá ngưỡng →
 * chưa có số liệu hệ thống → so ngưỡng kép.
 */
export function decideRecon(input: {
  camera: number;
  system: number | null;
  minAbs: number;
  minBp: number;
  cameraCoversAll?: boolean;
  lostBp?: number;
  lostLimitBp?: number;
}): ReconDecision {
  const diff = input.system === null ? { diffAbs: 0, diffBp: 0, exceeded: false } : evaluateDiff(input.camera, input.system, input.minAbs, input.minBp);
  const base = { exceeded: false, diffAbs: diff.diffAbs, diffBp: diff.diffBp };
  if (input.cameraCoversAll === false) return { ...base, status: 'BO_QUA', autoReason: RECON_AUTO_REASON.CAMERA_KHONG_PHU_HET };
  if ((input.lostBp ?? 0) > (input.lostLimitBp ?? 10_000)) return { ...base, status: 'BO_QUA', autoReason: RECON_AUTO_REASON.MAT_TIN_HIEU_QUA_NGUONG };
  if (input.system === null) return { ...base, status: 'BO_QUA', autoReason: RECON_AUTO_REASON.CHUA_CO_SO_LIEU_HE_THONG };
  return { ...diff, status: diff.exceeded ? 'CHO_XEM' : 'KHOP', autoReason: null };
}

// -------------------------------------------------------------------------------------------------- dữ liệu và ghi dòng

type Db = PrismaService;

interface ReconRow {
  kind: 'XE_KHO' | 'NGUOI_CHAM_CONG' | 'MAY_CA_MAY';
  subjectKey: string;
  subjectLabel: string;
  cameraValue: number;
  systemValue: number | null;
  decision: ReconDecision;
  details: Record<string, unknown>;
}

function dayRange(day: Date): { from: Date; to: Date } {
  const from = vnDayStart(new Date(day.getTime() + 12 * HOUR_MS)); // ngày dương lịch `day` (nửa đêm UTC) → nửa đêm giờ Việt Nam của ngày đó
  return { from, to: new Date(from.getTime() + DAY_MS) };
}

/** Khoảng mất tín hiệu của từng camera trong ngày, từ nhật ký đổi trạng thái và sự kiện MAT_TIN_HIEU / CO_TIN_HIEU_LAI. */
async function cameraLoss(db: Db, cameraIds: string[], from: Date, to: Date, cfg: CameraConfig) {
  const result = new Map<string, { intervals: LossInterval[]; lostMinutes: number }>();
  for (const cameraId of cameraIds) {
    const logs = await db.cameraSignalLog.findMany({ where: { subjectType: 'CAMERA', subjectId: cameraId, at: { lt: to } }, orderBy: { at: 'asc' } });
    const events = await db.cameraEvent.findMany({ where: { cameraId, kind: { in: ['MAT_TIN_HIEU', 'CO_TIN_HIEU_LAI'] }, startedAt: { lt: to } }, orderBy: { startedAt: 'asc' }, select: { kind: true, startedAt: true } });
    const all: SignalTransition[] = [
      ...logs.map((l) => ({ at: l.at, to: l.toStatus === 'MAT_TIN_HIEU' ? ('MAT' as const) : ('CO' as const) })),
      ...events.map((e) => ({ at: e.startedAt, to: e.kind === 'MAT_TIN_HIEU' ? ('MAT' as const) : ('CO' as const) })),
    ];
    // Trạng thái ngay trước đầu ngày: chuyển trạng thái cuối cùng trước `from`.
    const before = all.filter((t) => t.at.getTime() < from.getTime()).sort((a, b) => a.at.getTime() - b.at.getTime());
    const lostBefore = before.length > 0 && before[before.length - 1]!.to === 'MAT';
    const intervals = lossIntervals(all.filter((t) => t.at.getTime() >= from.getTime()), from, to, lostBefore);
    result.set(cameraId, { intervals, lostMinutes: lostWorkingMinutes(intervals, from, cfg.gioLamViec) });
  }
  return result;
}

function workingMinutesOfDay(cfg: CameraConfig): number {
  return clockMinutes(cfg.gioLamViec.den) - clockMinutes(cfg.gioLamViec.tu);
}

function lostBpOf(loss: Map<string, { lostMinutes: number }>, cameraIds: string[], cfg: CameraConfig): number {
  const total = workingMinutesOfDay(cfg);
  if (total <= 0) return 0;
  const worst = Math.max(0, ...cameraIds.map((id) => loss.get(id)?.lostMinutes ?? 0));
  return Math.floor((worst * 10_000) / total);
}

const lossDetail = (loss: Map<string, { intervals: LossInterval[]; lostMinutes: number }>, cameraIds: string[]) =>
  cameraIds
    .filter((id) => (loss.get(id)?.intervals.length ?? 0) > 0)
    .map((id) => ({ cameraId: id, phutMat: loss.get(id)!.lostMinutes, khoang: loss.get(id)!.intervals.map((i) => ({ tu: i.from.toISOString(), den: i.to.toISOString() })) }));

/** Vùng ở phiên bản hiện hành (hoặc mới nhất nếu không còn bản hiện hành) theo zoneKey. */
async function latestZones(db: Db, zoneKeys: string[]) {
  if (zoneKeys.length === 0) return new Map<string, Awaited<ReturnType<Db['cameraZone']['findFirst']>>>();
  const rows = await db.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } }, orderBy: { version: 'desc' } });
  const map = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!map.has(r.zoneKey)) map.set(r.zoneKey, r);
  return map;
}

// ---- (b) xe – kho

async function reconcileVehicles(db: Db, projectId: string, day: Date, from: Date, to: Date, cfg: CameraConfig): Promise<ReconRow[]> {
  const counts = await db.cameraHourlyCount.findMany({ where: { projectId, metric: 'XE_VAO', hourStart: { gte: from, lt: to } } });
  const zoneKeys = [...new Set(counts.map((c) => c.zoneKey).filter((k): k is string => k !== null))];
  const zones = await latestZones(db, zoneKeys);
  const byGate = new Map<string, { zoneKey: string; ten: string; soLuot: number }>();
  const byHour = new Map<string, number>();
  const cameraIds = new Set<string>();
  let camera = 0;
  for (const c of counts) {
    if (!c.zoneKey) continue; // chỉ tính ở vạch cổng
    const zone = zones.get(c.zoneKey);
    if (!zone || zone.kind !== 'VACH_CONG') continue;
    const allowed = zone.vehicleTypes.length > 0 ? zone.vehicleTypes : cfg.loaiXeDuaVaoDoiChieu;
    if (!c.vehicleType || !allowed.includes(c.vehicleType)) continue;
    camera += c.value;
    cameraIds.add(c.cameraId);
    const gate = byGate.get(c.zoneKey) ?? { zoneKey: c.zoneKey, ten: zone.name, soLuot: 0 };
    gate.soLuot += c.value;
    byGate.set(c.zoneKey, gate);
    byHour.set(c.hourStart.toISOString(), (byHour.get(c.hourStart.toISOString()) ?? 0) + c.value);
  }
  if (byGate.size === 0) return [];

  const warehouses = await db.warehouse.findMany({ where: { projectId }, select: { id: true } });
  const vouchers = await db.stockVoucher.findMany({
    where: { kind: 'PHIEU_NHAP', status: 'DA_GHI_SO', date: day, OR: [{ projectId }, { warehouseId: { in: warehouses.map((w) => w.id) } }] },
    select: { id: true, number: true },
  });
  const tickets = await db.deliveryTicket.findMany({ where: { projectId, status: { in: ['DA_NHAN', 'NHAN_THIEU'] }, receivedDay: day }, select: { id: true, number: true } });
  const ticketIds = new Set(tickets.map((t) => t.id));
  const trips = await db.haulTrip.findMany({ where: { projectId, status: 'DA_XAC_NHAN', tripDate: day }, select: { id: true, deliveryTicketId: true } });
  // Chuyến đã gắn vé giao đã đếm thì chỉ đếm một lần (theo vé); chuyến gắn vé khác ngày/không đếm vẫn tính là một chuyến riêng.
  const countedTrips = trips.filter((t) => !t.deliveryTicketId || !ticketIds.has(t.deliveryTicketId));
  const system = vouchers.length + tickets.length + countedTrips.length;
  const loss = await cameraLoss(db, [...cameraIds], from, to, cfg);
  const decision = decideRecon({ camera, system, minAbs: cfg.nguongLechXe.luot, minBp: cfg.nguongLechXe.tyLeBp, lostBp: lostBpOf(loss, [...cameraIds], cfg), lostLimitBp: cfg.matTinHieuBoQuaBp });
  return [
    {
      kind: 'XE_KHO',
      subjectKey: 'TONG',
      subjectLabel: 'Xe vào công trường — phiếu nhập kho và vé giao',
      cameraValue: camera,
      systemValue: system,
      decision,
      details: {
        nhan: RECON_NOTES.XE_KHO,
        theoCong: [...byGate.values()],
        theoGio: [...byHour].sort(([a], [b]) => a.localeCompare(b)).map(([gio, soLuot]) => ({ gio, soLuot })),
        chungTuNguon: {
          phieuNhapKho: vouchers.map((v) => ({ id: v.id, so: v.number })),
          veGiao: tickets.map((t) => ({ id: t.id, so: t.number })),
          chuyenXe: countedTrips.map((t) => ({ id: t.id })),
        },
        matTinHieu: lossDetail(loss, [...cameraIds]),
      },
    },
  ];
}

// ---- (c) người – chấm công

async function reconcilePeople(db: Db, projectId: string, day: Date, from: Date, to: Date, cfg: CameraConfig, shifts: ShiftConfig): Promise<ReconRow[]> {
  const periods = await db.cameraProjectPeriod.findMany({ where: { projectId, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gte: day } }] }, select: { cameraId: true } });
  const peopleCameras = await db.camera.findMany({ where: { id: { in: periods.map((p) => p.cameraId) }, purposes: { has: 'DEM_NGUOI' } }, select: { id: true, coversWholeSite: true } });
  if (peopleCameras.length === 0) return [];
  const coversAll = peopleCameras.every((c) => c.coversWholeSite);
  const cameraIds = peopleCameras.map((c) => c.id);
  const loss = await cameraLoss(db, cameraIds, from, to, cfg);
  const lostBp = lostBpOf(loss, cameraIds, cfg);

  const events = await db.cameraEvent.findMany({ where: { projectId, kind: 'DEM_NGUOI', status: 'DA_TONG_HOP', startedAt: { gte: from, lt: to } }, select: { cameraId: true, zoneKey: true, startedAt: true, data: true } });
  const zones = await latestZones(db, [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))]);
  const sheets = await db.timesheet.findMany({
    where: { projectId, date: day, status: 'DA_DUYET', supersededAt: null },
    select: { id: true, shift: true, shiftCode: true, workers: { where: { attendance: 'CO_MAT' }, select: { workerId: true } } },
  });

  const rows: ReconRow[] = [];
  const halfWindow = (cfg.cuaSoDemNguoiPhut * MIN_MS) / 2;
  for (const slot of cfg.khungGioDemNguoi) {
    const slotAt = from.getTime() + clockMinutes(slot) * MIN_MS;
    const inWindow = events.filter((e) => e.startedAt.getTime() >= slotAt - halfWindow && e.startedAt.getTime() <= slotAt + halfWindow && e.zoneKey && zones.get(e.zoneKey)?.kind === 'VUNG_LAM_VIEC');
    if (inWindow.length === 0) continue; // không có số đếm trong khung: không có số camera để đối chiếu
    const perZone = new Map<string, number>();
    for (const e of inWindow) {
      const key = `${e.cameraId}|${e.zoneKey}`;
      perZone.set(key, Math.max(perZone.get(key) ?? 0, Number((e.data as Record<string, unknown>).soNguoi ?? 0)));
    }
    const camera = [...perZone.values()].reduce((a, b) => a + b, 0);
    const covering = sheets.filter((s) => {
      const item = shifts.danhSach.find((x) => x.ma === shiftCodeOf(shifts, s));
      return item ? shiftCovers(item.gioBatDau, item.gioKetThuc, clockMinutes(slot)) : false;
    });
    const workerIds = new Set(covering.flatMap((s) => s.workers.map((w) => w.workerId)));
    const system = covering.length === 0 ? null : workerIds.size;
    const decision = decideRecon({ camera, system, minAbs: cfg.nguongLechNguoi.nguoi, minBp: cfg.nguongLechNguoi.tyLeBp, cameraCoversAll: coversAll, lostBp, lostLimitBp: cfg.matTinHieuBoQuaBp });
    rows.push({
      kind: 'NGUOI_CHAM_CONG',
      subjectKey: slot,
      subjectLabel: `Khung giờ ${slot}`,
      cameraValue: camera,
      systemValue: system,
      decision,
      details: {
        nhan: RECON_NOTES.NGUOI_CHAM_CONG,
        phuToanBo: coversAll,
        theoVung: [...perZone].map(([k, v]) => ({ cameraId: k.split('|')[0], zoneKey: k.split('|')[1], soNguoiLonNhat: v })),
        chungTuNguon: { theChamCong: covering.map((s) => ({ id: s.id })) },
        matTinHieu: lossDetail(loss, cameraIds),
      },
    });
  }
  return rows;
}

// ---- (d) máy – ca máy

async function reconcileMachines(db: Db, projectId: string, day: Date, from: Date, to: Date, cfg: CameraConfig): Promise<ReconRow[]> {
  const segments = await db.cameraMachineSegment.findMany({ where: { projectId, fromAt: { lt: to }, toAt: { gt: from } } });
  if (segments.length === 0) return [];
  // Máy của vùng: machineId; hoặc loại máy mà ngày đó dự án chỉ có đúng một máy loại đó được điều động (M13-8).
  const assigned = await db.resourceAssignment.findMany({
    where: { projectId, kind: 'MAY', machineId: { not: null }, status: { in: ['XAC_NHAN', 'DANG_O'] }, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gte: day } }] },
    select: { machineId: true },
  });
  const assignedMachines = await db.machine.findMany({ where: { id: { in: assigned.map((a) => a.machineId!) } }, select: { id: true, code: true, name: true, machineType: true } });
  const typeToMachines = new Map<string, string[]>();
  for (const m of assignedMachines) typeToMachines.set(m.machineType, [...(typeToMachines.get(m.machineType) ?? []), m.id]);

  const perMachine = new Map<string, { minutes: number; cameraIds: Set<string>; segments: { tu: string; den: string }[] }>();
  for (const s of segments) {
    if (s.state !== 'CHAY') continue;
    let machineId = s.machineId;
    if (!machineId && s.machineType) {
      const only = typeToMachines.get(s.machineType);
      if (only && only.length === 1) machineId = only[0]!;
    }
    if (!machineId) continue;
    const overlap = Math.min(s.toAt.getTime(), to.getTime()) - Math.max(s.fromAt.getTime(), from.getTime());
    if (overlap <= 0) continue;
    const cur = perMachine.get(machineId) ?? { minutes: 0, cameraIds: new Set<string>(), segments: [] };
    cur.minutes += overlap / MIN_MS;
    cur.cameraIds.add(s.cameraId);
    cur.segments.push({ tu: s.fromAt.toISOString(), den: s.toAt.toISOString() });
    perMachine.set(machineId, cur);
  }
  if (perMachine.size === 0) return [];
  const machines = await db.machine.findMany({ where: { id: { in: [...perMachine.keys()] } }, select: { id: true, code: true, name: true } });
  const machineOf = new Map(machines.map((m) => [m.id, m]));
  const sheetCount = await db.timesheet.count({ where: { projectId, date: day, status: 'DA_DUYET', supersededAt: null } });
  const lines = await db.timesheetMachineLine.findMany({
    where: { projectId, machineId: { in: [...perMachine.keys()] }, timesheet: { date: day, status: 'DA_DUYET', supersededAt: null } },
    select: { id: true, machineId: true, runMinutes: true, timesheetId: true },
  });
  const rows: ReconRow[] = [];
  for (const [machineId, cam] of perMachine) {
    const cameraIds = [...cam.cameraIds];
    const loss = await cameraLoss(db, cameraIds, from, to, cfg);
    const mine = lines.filter((l) => l.machineId === machineId);
    // Chưa có thẻ chấm công đã duyệt nào của dự án trong ngày: chưa có số liệu hệ thống (thẻ chưa duyệt không phải số 0).
    const system = sheetCount === 0 ? null : mine.reduce((a, l) => a + l.runMinutes, 0);
    const camera = Math.round(cam.minutes);
    const decision = decideRecon({ camera, system, minAbs: cfg.nguongLechGioMay.phut, minBp: cfg.nguongLechGioMay.tyLeBp, lostBp: lostBpOf(loss, cameraIds, cfg), lostLimitBp: cfg.matTinHieuBoQuaBp });
    const m = machineOf.get(machineId);
    rows.push({
      kind: 'MAY_CA_MAY',
      subjectKey: machineId,
      subjectLabel: m ? `Máy ${m.code} – ${m.name}` : `Máy ${machineId}`,
      cameraValue: camera,
      systemValue: system,
      decision,
      details: {
        nhan: RECON_NOTES.MAY_CA_MAY,
        donVi: 'phut',
        doanChay: cam.segments,
        chungTuNguon: { dongMayTrenThe: mine.map((l) => ({ id: l.id, theChamCongId: l.timesheetId })) },
        matTinHieu: lossDetail(loss, cameraIds),
      },
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------- chạy và lưu

export interface ReconcileResult {
  ngay: string;
  duAnId: string;
  soDong: number;
  khop: number;
  choXem: number;
  boQua: number;
  daGiaiThich: number;
  daDoiSauGiaiThich: number;
}

/**
 * Tính (lại) đối chiếu của một dự án trong một ngày dương lịch (`day` là nửa đêm UTC của ngày đó) rồi ghi.
 * Gọi lại với cùng số liệu không đổi kết quả. Dòng đã được người giải thích hoặc bỏ qua giữ nguyên lời giải thích;
 * số đổi sau khi giải thích thì bật `changedAfterExplain` ("số đã đổi sau khi giải thích").
 */
export async function reconcileProjectDay(db: Db, projectId: string, day: Date, config?: CameraConfig, now = new Date()): Promise<ReconcileResult> {
  const cfg = config ?? (await cameraConfig(db));
  const { from, to } = dayRange(day);
  const shiftRow = await db.appSetting.findUnique({ where: { key: SHIFT_SETTING_KEY } });
  const shifts = shiftConfigOf(shiftRow?.value);
  const computed = [
    ...(await reconcileVehicles(db, projectId, day, from, to, cfg)),
    ...(await reconcilePeople(db, projectId, day, from, to, cfg, shifts)),
    ...(await reconcileMachines(db, projectId, day, from, to, cfg)),
  ];
  const result: ReconcileResult = { ngay: day.toISOString().slice(0, 10), duAnId: projectId, soDong: computed.length, khop: 0, choXem: 0, boQua: 0, daGiaiThich: 0, daDoiSauGiaiThich: 0 };
  for (const row of computed) {
    const existing = await db.cameraReconciliation.findUnique({ where: { projectId_day_kind_subjectKey: { projectId, day, kind: row.kind, subjectKey: row.subjectKey } } });
    const numbers = { cameraValue: row.cameraValue, systemValue: row.systemValue, diffAbs: row.decision.diffAbs, diffBp: row.decision.diffBp, exceeded: row.decision.exceeded };
    const common = { ...numbers, subjectLabel: row.subjectLabel, details: row.details as Prisma.InputJsonValue, computedAt: now };
    if (!existing) {
      await db.cameraReconciliation.create({ data: { id: randomUUID(), projectId, day, kind: row.kind, subjectKey: row.subjectKey, status: row.decision.status, autoReason: row.decision.autoReason, ...common } });
      count(result, row.decision.status);
      continue;
    }
    const keptByPerson = existing.status === 'DA_GIAI_THICH' || (existing.status === 'BO_QUA' && existing.autoReason === RECON_AUTO_REASON.NGUOI_BO_QUA);
    if (keptByPerson) {
      const numbersChanged = existing.cameraValue !== row.cameraValue || existing.systemValue !== row.systemValue;
      await db.cameraReconciliation.update({ where: { id: existing.id }, data: { ...common, changedAfterExplain: existing.changedAfterExplain || numbersChanged } });
      count(result, existing.status);
      if (existing.changedAfterExplain || numbersChanged) result.daDoiSauGiaiThich += 1;
      continue;
    }
    await db.cameraReconciliation.update({ where: { id: existing.id }, data: { ...common, status: row.decision.status, autoReason: row.decision.autoReason } });
    count(result, row.decision.status);
  }
  // Dòng cũ không còn được tính nữa (ví dụ camera bị đổi khỏi dự án): chỉ xóa dòng chưa ai xử lý.
  const keys = computed.map((r) => `${r.kind}|${r.subjectKey}`);
  const stale = await db.cameraReconciliation.findMany({ where: { projectId, day, status: { in: ['KHOP', 'CHO_XEM'] } }, select: { id: true, kind: true, subjectKey: true } });
  for (const s of stale) if (!keys.includes(`${s.kind}|${s.subjectKey}`)) await db.cameraReconciliation.delete({ where: { id: s.id } });
  return result;
}

function count(result: ReconcileResult, status: string): void {
  if (status === 'KHOP') result.khop += 1;
  else if (status === 'CHO_XEM') result.choXem += 1;
  else if (status === 'BO_QUA') result.boQua += 1;
  else if (status === 'DA_GIAI_THICH') result.daGiaiThich += 1;
}

/** Tính đối chiếu cho mọi dự án có số camera trong ngày. */
export async function reconcileDay(db: Db, day: Date, config?: CameraConfig, now = new Date()): Promise<ReconcileResult[]> {
  const cfg = config ?? (await cameraConfig(db));
  const { from, to } = dayRange(day);
  const ids = new Set<string>();
  for (const r of await db.cameraHourlyCount.findMany({ where: { hourStart: { gte: from, lt: to } }, select: { projectId: true }, distinct: ['projectId'] })) ids.add(r.projectId);
  for (const r of await db.cameraMachineSegment.findMany({ where: { fromAt: { lt: to }, toAt: { gt: from } }, select: { projectId: true }, distinct: ['projectId'] })) ids.add(r.projectId);
  for (const r of await db.cameraReconciliation.findMany({ where: { day }, select: { projectId: true }, distinct: ['projectId'] })) ids.add(r.projectId);
  const out: ReconcileResult[] = [];
  for (const projectId of ids) out.push(await reconcileProjectDay(db, projectId, day, cfg, now));
  return out;
}

/** Tính lại `doiChieuTinhLaiNgay` ngày gần nhất, tính tới ngày chứa `now` (chứng từ nguồn hoặc sự kiện trễ có thể đã đổi). */
export async function reconcileRecent(db: Db, now: Date, config?: CameraConfig): Promise<ReconcileResult[]> {
  const cfg = config ?? (await cameraConfig(db));
  const today = new Date(Math.floor((now.getTime() + 7 * HOUR_MS) / DAY_MS) * DAY_MS);
  const out: ReconcileResult[] = [];
  for (let i = 0; i < cfg.doiChieuTinhLaiNgay; i += 1) out.push(...(await reconcileDay(db, new Date(today.getTime() - i * DAY_MS), cfg, now)));
  return out;
}

// ------------------------------------------------------------------------------------- ghi chú nằm không (M13)

/**
 * Máy thuê nằm không từ `from` đến `to` (M13-6): camera cũng không thấy đoạn CHAY nào của máy trong khoảng đó thì trả câu ghi chú để NỐI vào
 * cảnh báo nằm không của M13 (không tạo cảnh báo thứ hai). Máy không có vùng camera nào thì trả null (camera không nhìn thấy máy này).
 */
export async function cameraIdleNote(db: Db, machineId: string, from: Date, to: Date): Promise<string | null> {
  const zone = await db.cameraZone.findFirst({ where: { machineId, status: 'HIEN_HANH' }, select: { id: true } });
  if (!zone) return null;
  const run = await db.cameraMachineSegment.count({ where: { machineId, state: 'CHAY', fromAt: { lt: new Date(to.getTime() + DAY_MS) }, toAt: { gt: from } } });
  return run === 0 ? 'camera cũng thấy máy nằm không (số camera — tham khảo)' : null;
}
