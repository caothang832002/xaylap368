// M21-3 (docs/54 mục 3.8, 4.2; mục 6 số 6): nhắc SAN_LUONG — đến ngày cấu hình trong tháng (mặc định 20) mà % hoàn thành kế hoạch
// tháng theo NHẬT KÝ (phần 368) dưới ngưỡng cấu hình (mặc định 50%) → nhắc giám đốc dự án, chỉ huy trưởng của dự án. Một lần mỗi tháng
// mỗi dự án: khóa nhắc theo dự án × tháng (lớp gửi nhắc M7-2 không gửi lại khóa đã gửi). Nội dung chỉ có %, không có số tiền.
// Tháng chưa có kế hoạch đã duyệt (kế hoạch tháng bằng 0) thì không nhắc.
import type { UserContext } from '../access/user-context.js';
import { today } from '../contracts/versioning.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ReminderLevel } from '../reminders/reminders.js';
import { belowMonthlyThreshold, completionBp, lastIsoOfMonth } from './output-actual-calc.js';
import { buildOutputReport } from './output-actual.controller.js';
import { outputConfig } from './output-config.js';

/** Vai trò nhận nhắc sản lượng tháng (docs/54 mục 4.2). */
export const OUTPUT_REMINDER_ROLES = ['GIAM_DOC_DU_AN', 'CHI_HUY_TRUONG'] as const;

export interface OutputReminder {
  loai: 'SAN_LUONG';
  id: string;
  khoaId: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: ReminderLevel;
}

const percentText = (bp: number | null) => (bp === null ? '0%' : `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);

export async function outputReminders(prisma: PrismaService, me: UserContext, at: Date = today()): Promise<OutputReminder[]> {
  if (me.external) return [];
  const config = await outputConfig(prisma);
  const atIso = at.toISOString().slice(0, 10);
  const year = Number(atIso.slice(0, 4));
  const month = Number(atIso.slice(5, 7));
  if (Number(atIso.slice(8, 10)) < config.ngayNhacSanLuongThang) return [];
  const roles = me.roles.filter((r) => (OUTPUT_REMINDER_ROLES as readonly string[]).includes(r.role));
  if (!roles.length) return [];
  const scoped = prisma.forUser(me);
  // Dự án có kế hoạch sản lượng đã duyệt của năm nay mà người này là giám đốc dự án / chỉ huy trưởng.
  const planned = await scoped.outputPlan.findMany({ where: { year, status: 'DA_DUYET' }, select: { projectId: true }, distinct: ['projectId'] });
  const projectIds = planned.map((p) => p.projectId).filter((id) => roles.some((r) => r.projectId === null || r.projectId === id));
  const items: OutputReminder[] = [];
  const due = new Date(`${lastIsoOfMonth(year, month)}T00:00:00.000Z`);
  for (const projectId of projectIds) {
    const report = await buildOutputReport(prisma, scoped, projectId, { year, measure: 'NHAT_KY' });
    const row = report.thang.find((t) => t.thang === month)!;
    if (!belowMonthlyThreshold(row.nhatKy, row.keHoach, config.nguongSanLuongThangPhanVan)) continue;
    const mm = `${String(month).padStart(2, '0')}/${year}`;
    items.push({
      loai: 'SAN_LUONG', id: projectId, khoaId: `${projectId}:${year}-${String(month).padStart(2, '0')}`, duAnId: projectId,
      moTa: `Sản lượng tháng ${mm} theo nhật ký đã xác nhận mới đạt ${percentText(completionBp(row.nhatKy, row.keHoach))} kế hoạch tháng (ngưỡng nhắc ${percentText(config.nguongSanLuongThangPhanVan)})`,
      hetHan: due,
      muc: { kind: 'MOC', moc: 0, daysLeft: Math.round((due.getTime() - new Date(`${atIso}T00:00:00.000Z`).getTime()) / 86_400_000) },
    });
  }
  return items;
}
