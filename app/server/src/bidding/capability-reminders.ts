// M17-1 (docs/51 mục M17.4; docs/46 mục M7): nhắc loại DAU_THAU ở trung tâm nhắc hạn — chứng chỉ năng lực doanh nghiệp sắp hết hạn, hết hạn
// theo mốc chung của trung tâm nhắc hạn (mặc định 30, 15, 7 ngày như M7). Chứng chỉ thôi dùng hoặc không thời hạn không nhắc.
// Người nhận: người có NANG_LUC_SUA ở vai trò toàn công ty (người gia hạn, thay chứng chỉ). Kho năng lực không thuộc dự án → `duAnId: null`.
// Hạn nộp thầu, hạn làm rõ (cũng loại DAU_THAU): bid-reminders.ts (M17-2).
import { can, type UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reminderLevel } from '../reminders/reminders.js';
import { capabilityConfig } from './capability.controller.js';

const MAX_ITEMS = 500;

export async function capabilityReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]) {
  if (!can(me, 'NANG_LUC_SUA', null)) return [];
  const config = await capabilityConfig(prisma);
  const typeName = new Map(config.loaiChungChi.map((t) => [t.ma, t.ten]));
  const rows = await prisma.companyCertificate.findMany({ where: { active: true, expiryDate: { not: null } }, orderBy: { expiryDate: 'asc' }, take: MAX_ITEMS });
  return rows.map((c) => ({
    loai: 'DAU_THAU' as const,
    id: c.id,
    duAnId: null as string | null,
    moTa: `Chứng chỉ năng lực doanh nghiệp ${typeName.get(c.certType) ?? c.certType} số ${c.number}${c.field ? ` (${c.field})` : ''}`,
    hetHan: c.expiryDate!,
    muc: reminderLevel(c.expiryDate!, at, thresholds),
  }));
}
