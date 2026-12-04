// M28-5 (docs/61 mục 3.6, 4.6; kiểm thử M28 số 12): theo dõi bản vẽ số — người nhận thông báo, ghi dòng chờ xác nhận khi một phiên bản
// được duyệt và làm bản cũ BI_THAY_THE, nhắc "chưa xác nhận đã xem" cho giám đốc dự án.
// Dùng LẠI hai bảng Drawing, DrawingRevision của M6-2 (trạng thái sử dụng suy ra, không có cột riêng) và lớp gửi M7-2 (ReminderNotification).
// Không có tiền, không có dữ liệu cá nhân ngoài mã người dùng. Tài khoản ngoài không theo dõi, không nhận thông báo bản vẽ.
import { can, type UserContext } from '../access/user-context.js';
import { loadUserContext } from '../auth/auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween, type ReminderLevel } from '../reminders/reminders.js';
import { DRAWING_SETTING_KEY, drawingConfigFrom, type DrawingConfig, type DrawingUseStatus } from './records-calc.js';

const DAY_MS = 86_400_000;
export const DRAWING_NOTICE_KIND = 'BAN_VE';

export async function drawingConfig(prisma: PrismaService): Promise<DrawingConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DRAWING_SETTING_KEY } });
  return drawingConfigFrom(setting?.value);
}

const dayText = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Người nhận thông báo của một bản vẽ: người theo dõi bản vẽ, hạng mục, cả dự án (kể cả người đã tải bản cũ — nguồn DA_TAI_BAN_CU)
 * cộng người được gán vai trò mặc định TRONG dự án này (vai trò toàn công ty không tự thành người nhận; cấu hình `banVe.nguoiNhanMacDinh`). Chỉ tài khoản nội bộ đang hoạt động còn xem được dự án.
 */
export async function drawingRecipients(prisma: PrismaService, drawing: { id: string; projectId: string; wbsNodeId: string | null }, config: DrawingConfig): Promise<string[]> {
  const scopeKeys = ['P', `D:${drawing.id}`, ...(drawing.wbsNodeId ? [`H:${drawing.wbsNodeId}`] : [])];
  const [watchers, assigned] = await Promise.all([
    prisma.drawingWatcher.findMany({ where: { projectId: drawing.projectId, scopeKey: { in: scopeKeys } }, select: { userId: true } }),
    prisma.roleAssignment.findMany({ where: { role: { in: config.nguoiNhanMacDinh }, projectId: drawing.projectId }, select: { userId: true } }),
  ]);
  const ids = [...new Set([...watchers, ...assigned].map((x) => x.userId))];
  if (!ids.length) return [];
  const users = await prisma.user.findMany({ where: { id: { in: ids }, active: true, external: false }, select: { id: true } });
  const out: string[] = [];
  for (const u of users) {
    const ctx = await loadUserContext(prisma, u.id);
    if (ctx && !ctx.external && can(ctx, 'DU_AN_XEM', drawing.projectId)) out.push(u.id);
  }
  return out;
}

/** Cho phép ghi từ transaction của lớp lọc phạm vi lẫn từ PrismaService. */
type Db = Pick<PrismaService, 'drawingRevisionAck' | 'reminderNotification'>;

/**
 * Ghi dòng chờ xác nhận và thông báo trong ứng dụng cho từng người nhận (trừ người vừa ghi nhận duyệt). Gọi trong cùng giao dịch với việc
 * ghi nhận duyệt. Mỗi (phiên bản, người) một dòng; gọi lại không ghi trùng.
 */
export async function recordRevisionNotices(
  db: Db,
  input: { projectId: string; drawing: { id: string; number: string }; revision: { id: string; label: string }; replacedLabels: string[]; recipientIds: string[]; actorId: string; config: DrawingConfig; at: Date },
): Promise<number> {
  const recipients = input.recipientIds.filter((id) => id !== input.actorId);
  if (!recipients.length) return 0;
  await db.drawingRevisionAck.createMany({ data: recipients.map((userId) => ({ projectId: input.projectId, drawingId: input.drawing.id, revisionId: input.revision.id, userId, notifiedAt: input.at })), skipDuplicates: true });
  const due = new Date(dayStart(input.at).getTime() + input.config.soNgayNhacChuaXacNhan * DAY_MS);
  const message = `Bản vẽ ${input.drawing.number}: phiên bản ${input.revision.label} đã được duyệt, thay ${input.replacedLabels.length > 1 ? 'các phiên bản' : 'phiên bản'} ${input.replacedLabels.join(', ')}. Hãy mở bản mới và bấm "Đã xem".`;
  const created = await db.reminderNotification.createMany({
    data: recipients.map((userId) => ({ userId, projectId: input.projectId, key: `${DRAWING_NOTICE_KIND}:${input.revision.id}:moi`, kind: DRAWING_NOTICE_KIND, entityId: input.revision.id, message, dueDate: due, level: 'MOC', milestone: 0, channels: ['UNG_DUNG'] })),
    skipDuplicates: true,
  });
  return created.count;
}

export interface DrawingReminderItem {
  loai: 'BAN_VE';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: NonNullable<ReminderLevel>;
}

/**
 * Nhắc hạn: phiên bản mới duyệt còn người chưa bấm "Đã xem" quá `banVe.soNgayNhacChuaXacNhan` ngày (mặc định 2) — chỉ giám đốc dự án của
 * dự án đó nhận (docs/61 mục 4.6). Một dòng nhắc cho mỗi phiên bản; nội dung chỉ có số người, không có tên.
 */
export async function drawingReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<DrawingReminderItem[]> {
  if (me.external) return [];
  const directorOf = me.roles.filter((r) => r.role === 'GIAM_DOC_DU_AN');
  if (!directorOf.length) return [];
  const config = await drawingConfig(prisma);
  const cutoff = new Date(dayStart(at).getTime() + DAY_MS - config.soNgayNhacChuaXacNhan * DAY_MS);
  const scoped = prisma.forUser(me);
  const pending = await scoped.drawingRevisionAck.findMany({ where: { ackedAt: null, notifiedAt: { lt: cutoff } }, select: { projectId: true, drawingId: true, revisionId: true, notifiedAt: true } });
  const mine = pending.filter((p) => directorOf.some((r) => r.projectId === null || r.projectId === p.projectId));
  if (!mine.length) return [];
  const revisions = await scoped.drawingRevision.findMany({ where: { id: { in: [...new Set(mine.map((p) => p.revisionId))] } }, select: { id: true, label: true, drawing: { select: { number: true } } } });
  const info = new Map(revisions.map((r) => [r.id, r]));
  const byRevision = new Map<string, { projectId: string; count: number; oldest: Date }>();
  for (const p of mine) {
    const cur = byRevision.get(p.revisionId);
    byRevision.set(p.revisionId, { projectId: p.projectId, count: (cur?.count ?? 0) + 1, oldest: cur && cur.oldest < p.notifiedAt ? cur.oldest : p.notifiedAt });
  }
  const items: DrawingReminderItem[] = [];
  for (const [revisionId, v] of byRevision) {
    const rev = info.get(revisionId);
    if (!rev) continue;
    const due = new Date(dayStart(v.oldest).getTime() + config.soNgayNhacChuaXacNhan * DAY_MS);
    items.push({ loai: 'BAN_VE', id: revisionId, khoaId: `chua-xac-nhan:${revisionId}`, duAnId: v.projectId, moTa: `${v.count} người chưa xác nhận đã xem bản vẽ ${rev.drawing.number} phiên bản ${rev.label} (thông báo từ ${dayText(v.oldest)})`, hetHan: due, muc: { kind: 'QUA_HAN', daysLeft: Math.min(0, daysBetween(at, due)) } });
  }
  return items;
}

export const USE_STATUS_LABELS: Record<DrawingUseStatus, string> = {
  NHAP: 'Nháp',
  DANG_THI_CONG: 'Đang thi công',
  BI_THAY_THE: 'Đã bị thay thế',
  HOAN_CONG: 'Hoàn công',
  HUY: 'Đã hủy',
};
