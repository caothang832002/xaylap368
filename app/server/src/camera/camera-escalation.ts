// CAM-2 (docs/75): báo vượt cấp khi không ai xem thông báo ngay của camera (KHOI_LUA, VAO_VUNG_CAM, NGUOI_NGOAI_GIO).
// - Thông báo ngay (bậc 0, người nhận theo `nguoiNhanThongBaoNgay`) mở một chuỗi CameraEscalation. Sau N phút (cấu hình `vuotCap.phut`:
//   khói lửa mức CAO dùng KHOI_LUA_CAO, loại khác MAC_DINH) kể từ lần gửi trước mà chưa ai trong các bậc đã nhận bấm "Đã nhận" thì gửi
//   bậc kế tiếp (`vuotCap.bac`, mặc định giám đốc dự án rồi ban giám đốc); tối đa 2 bậc. Chuỗi bậc, số phút là cấu hình của 368.
// - Ai đã được gửi bấm "Đã nhận" thì dừng chuỗi, ghi người, giờ, ghi chú. Quan sát M23 của sự kiện đã xác nhận hoặc báo sai cũng dừng.
// - Tác vụ định kỳ chạy mỗi phút; gọi lại an toàn: bậc được "giành" bằng cập nhật có điều kiện (level cũ) và mỗi (chuỗi, bậc) chỉ có một
//   dòng, khóa thông báo theo bậc — không gửi trùng bậc.
// - Kênh ngoài ứng dụng (email, Zalo) đi theo lớp gửi nhắc M7-2 (NOTIFIERS), mỗi kênh tự hỏi người nhận đã bật chưa (opt-in).
// - Nội dung chỉ có camera, vùng, giờ, số người như thông báo ngay — không danh tính, không suy đoán (PL-17).
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Notifier, ReminderMessage } from '../reminders/notifier.js';
import { keyPersonActiveOn } from '../safety/safety-config.js';
import { vnDate } from '../work/work-calendar.js';
import type { CameraConfig } from './camera-config.js';

export const ESCALATION_KINDS = ['KHOI_LUA', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] as const;
const SAFETY_OFFICER = 'PHU_TRACH_AN_TOAN';
/** Mã kênh trong ứng dụng (trùng IN_APP_CHANNEL của lớp gửi nhắc; không nhập giá trị để tránh vòng nhập reminders ↔ camera). */
const IN_APP_CHANNEL = 'UNG_DUNG';

export const immediateNoticeKey = (eventId: string) => `CAMERA:CANH_BAO_NGAY:${eventId}`;
export const escalationNoticeKey = (eventId: string, level: number) => `CAMERA:VUOT_CAP:${eventId}:${level}`;

/** Số phút chờ trước khi gửi bậc kế tiếp: khói lửa mức CAO dùng số phút riêng, còn lại dùng mặc định. */
export function escalationMinutes(config: CameraConfig, kind: string, severity: string | null): number {
  return kind === 'KHOI_LUA' && severity === 'CAO' ? config.vuotCap.phut.KHOI_LUA_CAO : config.vuotCap.phut.MAC_DINH;
}

/** Nội dung thông báo vượt cấp: nói rõ đã bao lâu chưa ai nhận, rồi nhắc lại nội dung gốc. */
export function escalationText(original: string, level: number, minutes: number): string {
  return `Báo vượt cấp (bậc ${level}): sau ${minutes} phút chưa ai bấm "Đã nhận". ${original}`;
}

/**
 * Người nhận một bậc: mã vai trò gán theo dự án hoặc toàn công ty (không theo dự án, không theo đơn vị); `PHU_TRACH_AN_TOAN` = nhân sự
 * chủ chốt phụ trách an toàn còn hiệu lực và cán bộ an toàn của dự án. Mã gõ sai thì bỏ qua. Chỉ tài khoản nội bộ đang hoạt động.
 */
export async function tierRecipients(prisma: PrismaService, codes: readonly string[], projectId: string, at: Date): Promise<string[]> {
  const ids = new Set<string>();
  const roles = codes.filter((c) => c !== SAFETY_OFFICER && c in ROLE_PERMISSIONS);
  if (codes.includes(SAFETY_OFFICER)) {
    const officers = await prisma.keyPersonnel.findMany({ where: { projectId, role: 'PHU_TRACH_AN_TOAN', userId: { not: null } }, select: { userId: true, fromDate: true, toDate: true } });
    const day = new Date(`${vnDate(at)}T00:00:00.000Z`);
    for (const o of officers) if (keyPersonActiveOn(o, day)) ids.add(o.userId!);
    roles.push('CAN_BO_AN_TOAN');
  }
  if (roles.length) {
    const assigned = await prisma.roleAssignment.findMany({
      where: { role: { in: roles as never[] }, OR: [{ projectId }, { projectId: null, orgUnitId: null }] },
      select: { userId: true },
    });
    for (const a of assigned) ids.add(a.userId);
  }
  if (!ids.size) return [];
  const active = await prisma.user.findMany({ where: { id: { in: [...ids] }, active: true, external: false }, select: { id: true } });
  return active.map((u) => u.id).sort();
}

/** Mở chuỗi vượt cấp khi vừa gửi thông báo ngay (bậc 0). Gọi lại với cùng sự kiện không mở chuỗi thứ hai. */
export async function openEscalation(
  prisma: PrismaService,
  config: CameraConfig,
  input: { eventId: string; projectId: string; kind: string; severity: string | null; message: string; recipientIds: string[]; now: Date },
): Promise<boolean> {
  if (!config.vuotCap.bat) return false;
  const created = await prisma.cameraEscalation.createMany({
    data: [{ eventId: input.eventId, projectId: input.projectId, kind: input.kind, severity: input.severity, message: input.message, level: 0, lastSentAt: input.now }],
    skipDuplicates: true,
  });
  if (created.count === 0) return false;
  const row = await prisma.cameraEscalation.findUniqueOrThrow({ where: { eventId: input.eventId }, select: { id: true } });
  await prisma.cameraEscalationStep.createMany({ data: [{ escalationId: row.id, level: 0, sentAt: input.now, recipientIds: input.recipientIds }], skipDuplicates: true });
  return true;
}

export interface EscalationRunResult {
  daGuiBac: number;
  thongBao: number;
  dungDoM23: number;
  kenhNgoai: number;
}

/** Tác vụ mỗi phút: dừng chuỗi đã xử lý ở M23, gửi bậc kế tiếp cho chuỗi quá hạn chờ, rồi chuyển các bậc mới qua kênh ngoài. */
export async function runCameraEscalations(prisma: PrismaService, config: CameraConfig, now: Date, notifiers: readonly Notifier[] = []): Promise<EscalationRunResult> {
  const result: EscalationRunResult = { daGuiBac: 0, thongBao: 0, dungDoM23: 0, kenhNgoai: 0 };
  const maxLevel = Math.min(config.vuotCap.bac.length, 2);
  if (config.vuotCap.bat && maxLevel > 0) {
    const open = await prisma.cameraEscalation.findMany({ where: { closedAt: null, acknowledgedAt: null, level: { lt: maxLevel } }, orderBy: { lastSentAt: 'asc' }, take: 500 });
    const observed = open.length
      ? await prisma.safetyObservation.findMany({ where: { source: 'CAMERA', externalKey: { in: open.map((e) => e.eventId) } }, select: { externalKey: true, status: true } })
      : [];
    const handled = new Set(observed.filter((o) => o.status !== 'CHO_XAC_NHAN').map((o) => o.externalKey));
    for (const esc of open) {
      if (handled.has(esc.eventId)) {
        const closed = await prisma.cameraEscalation.updateMany({ where: { id: esc.id, closedAt: null }, data: { closedAt: now, closedReason: 'DA_XU_LY_M23' } });
        result.dungDoM23 += closed.count;
        continue;
      }
      const minutes = escalationMinutes(config, esc.kind, esc.severity);
      if (now.getTime() - esc.lastSentAt.getTime() < minutes * 60_000) continue;
      const next = esc.level + 1;
      // Giành bậc: chỉ một lượt chạy đổi được level cũ → level mới (gọi lại hoặc chạy song song không gửi trùng bậc).
      const claimed = await prisma.cameraEscalation.updateMany({ where: { id: esc.id, level: esc.level, closedAt: null, acknowledgedAt: null }, data: { level: next, lastSentAt: now } });
      if (claimed.count === 0) continue;
      const earlier = await prisma.cameraEscalationStep.findMany({ where: { escalationId: esc.id }, select: { recipientIds: true } });
      const already = new Set(earlier.flatMap((s) => s.recipientIds));
      const recipients = (await tierRecipients(prisma, config.vuotCap.bac[next - 1]!, esc.projectId, now)).filter((id) => !already.has(id));
      await prisma.cameraEscalationStep.createMany({ data: [{ escalationId: esc.id, level: next, sentAt: now, recipientIds: recipients }], skipDuplicates: true });
      result.daGuiBac += 1;
      if (!recipients.length) continue;
      const created = await prisma.reminderNotification.createMany({
        data: recipients.map((userId) => ({
          userId,
          projectId: esc.projectId,
          key: escalationNoticeKey(esc.eventId, next),
          kind: 'CAMERA',
          entityId: esc.eventId,
          message: escalationText(esc.message, next, minutes),
          dueDate: new Date(`${vnDate(now)}T00:00:00.000Z`),
          level: 'QUA_HAN',
          milestone: next,
          channels: [IN_APP_CHANNEL],
        })),
        skipDuplicates: true,
      });
      result.thongBao += created.count;
    }
  }
  result.kenhNgoai = await deliverOutbound(prisma, now, notifiers);
  return result;
}

/** Chuyển các bậc chưa đi kênh ngoài (kể cả bậc 0) qua email, Zalo. Chưa có kênh ngoài nào thì để nguyên, không đánh dấu. */
async function deliverOutbound(prisma: PrismaService, now: Date, notifiers: readonly Notifier[]): Promise<number> {
  const outbound = notifiers.filter((n) => n.kenh !== IN_APP_CHANNEL);
  if (!outbound.length) return 0;
  const steps = await prisma.cameraEscalationStep.findMany({ where: { outboundAt: null }, include: { escalation: true }, take: 200 });
  let sent = 0;
  for (const step of steps) {
    const claimed = await prisma.cameraEscalationStep.updateMany({ where: { id: step.id, outboundAt: null }, data: { outboundAt: now } });
    if (claimed.count === 0) continue;
    const esc = step.escalation;
    // Đã có người nhận trước khi tới lượt kênh ngoài thì không làm phiền thêm.
    if (esc.acknowledgedAt || esc.closedAt) continue;
    const key = step.level === 0 ? immediateNoticeKey(esc.eventId) : escalationNoticeKey(esc.eventId, step.level);
    const notes = await prisma.reminderNotification.findMany({ where: { key, userId: { in: step.recipientIds } } });
    const names = new Map((await prisma.user.findMany({ where: { id: { in: notes.map((n) => n.userId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    for (const note of notes) {
      const message: ReminderMessage = {
        nguoiNhanId: note.userId, nguoiNhan: names.get(note.userId) ?? '', khoa: note.key, loai: 'CAMERA', doiTuongId: esc.eventId, duAnId: esc.projectId,
        noiDung: note.message, hetHan: note.dueDate, muc: { kind: 'QUA_HAN', daysLeft: 0 },
      };
      for (const notifier of outbound) {
        try {
          await notifier.gui(message);
          sent += 1;
        } catch {
          // Lớp kênh ngoài đã ghi nhật ký lỗi (NotificationDelivery); một kênh hỏng không chặn kênh khác.
        }
      }
    }
  }
  return sent;
}

/** Người đã được gửi ở bất kỳ bậc nào của chuỗi. */
export async function escalationRecipients(prisma: PrismaService, escalationId: string): Promise<Set<string>> {
  const steps = await prisma.cameraEscalationStep.findMany({ where: { escalationId }, select: { recipientIds: true } });
  return new Set(steps.flatMap((s) => s.recipientIds));
}
