// docs/40 mục 4.8, 6.5 — bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng) và cấu hình mốc nhắc.
// docs/41 mục 3 — nhật ký thi công gửi quá số ngày cấu hình (mặc định 3) mà chưa xác nhận cũng vào bảng này.
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem.
import { Body, Controller, ForbiddenException, Get, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { confirmationDueDate, DEFAULT_DIARY_CONFIRM_DAYS, DIARY_CONFIRM_SETTING_KEY } from '../diary/diary-progress.js';
import { daysBetween, DEFAULT_REMINDER_DAYS, effectiveGuaranteeStatus, REMINDER_SETTING_KEY, reminderLevel, type ReminderLevel } from './reminders.js';

const GUARANTEE_LABELS: Record<string, string> = {
  DU_THAU: 'dự thầu',
  THUC_HIEN_HD: 'thực hiện hợp đồng',
  TAM_UNG: 'tạm ứng',
  BAO_HANH: 'bảo hành',
};
const ROLE_LABELS: Record<string, string> = {
  CHI_HUY_TRUONG: 'chỉ huy trưởng',
  PHU_TRACH_AN_TOAN: 'phụ trách an toàn',
  PHU_TRACH_KY_THUAT: 'phụ trách kỹ thuật',
  PHU_TRACH_CHAT_LUONG: 'phụ trách chất lượng',
  KHAC: 'nhân sự chủ chốt',
};

const ThresholdsInput = z.object({
  mocNgay: z.array(z.number().int().min(1).max(365)).min(1).max(10),
  /** Số ngày chờ xác nhận nhật ký trước khi nhắc (docs/41 mục 3); bỏ trống = giữ như đang có. */
  nhatKyChoXacNhanNgay: z.number().int().min(1).max(60).optional(),
});

export async function diaryConfirmDays(prisma: PrismaService): Promise<number> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DIARY_CONFIRM_SETTING_KEY } });
  return typeof setting?.value === 'number' && setting.value >= 1 ? setting.value : DEFAULT_DIARY_CONFIRM_DAYS;
}

export async function reminderThresholds(prisma: PrismaService): Promise<number[]> {
  const setting = await prisma.appSetting.findUnique({ where: { key: REMINDER_SETTING_KEY } });
  const value = setting?.value as number[] | undefined;
  return Array.isArray(value) && value.length ? value : [...DEFAULT_REMINDER_DAYS];
}

@Controller()
export class RemindersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('nhac-han')
  async board(@CurrentUser() me: UserContext, @Query('ngay') ngay?: string) {
    const at = ngay ? parseInput(zDate, ngay) : today();
    const thresholds = await reminderThresholds(this.prisma);
    const scoped = this.prisma.forUser(me);
    const guarantees = await scoped.guarantee.findMany({
      where: { status: 'HIEU_LUC' },
      include: { bank: { select: { name: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    const people = await scoped.keyPersonnel.findMany({ where: { certExpiry: { not: null } }, orderBy: { certExpiry: 'asc' } });
    const confirmDays = await diaryConfirmDays(this.prisma);
    const waiting = await scoped.siteDiary.findMany({ where: { status: 'CHO_XAC_NHAN', submittedAt: { not: null } }, select: { id: true, projectId: true, date: true, submittedAt: true } });
    const items: { loai: 'BAO_LANH' | 'CHUNG_CHI' | 'NHAT_KY'; id: string; duAnId: string; moTa: string; hetHan: Date; muc: ReminderLevel }[] = [
      ...waiting.flatMap((d) => {
        const due = confirmationDueDate(d.submittedAt!, at, confirmDays);
        if (!due) return [];
        const ngay = d.date.toISOString().slice(0, 10).split('-').reverse().join('/');
        return [{ loai: 'NHAT_KY' as const, id: d.id, duAnId: d.projectId, moTa: `Nhật ký thi công ngày ${ngay} chưa được xác nhận`, hetHan: due, muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, due) } }];
      }),
      ...guarantees
        .filter((g) => effectiveGuaranteeStatus(g, at) !== 'DA_THU_HOI')
        .map((g) => ({
          loai: 'BAO_LANH' as const,
          id: g.id,
          duAnId: g.projectId,
          moTa: `Bảo lãnh ${GUARANTEE_LABELS[g.type] ?? g.type} số ${g.letterNumber} (${g.bank.name})`,
          hetHan: g.expiryDate,
          muc: reminderLevel(g.expiryDate, at, thresholds),
        })),
      ...people.map((p) => ({
        loai: 'CHUNG_CHI' as const,
        id: p.id,
        duAnId: p.projectId,
        moTa: `Chứng chỉ hành nghề của ${p.personName} (${ROLE_LABELS[p.role] ?? p.role})`,
        hetHan: p.certExpiry!,
        muc: reminderLevel(p.certExpiry!, at, thresholds),
      })),
    ].filter((i) => i.muc !== null);
    items.sort((a, b) => a.hetHan.getTime() - b.hetHan.getTime());
    return { ngay: at, mocNgay: thresholds, nhatKyChoXacNhanNgay: confirmDays, muc: items };
  }

  @Get('cau-hinh/nhac-han')
  async getThresholds() {
    return { mocNgay: await reminderThresholds(this.prisma), nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }

  @Put('cau-hinh/nhac-han')
  async setThresholds(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình nhắc hạn.');
    const { mocNgay, nhatKyChoXacNhanNgay } = parseInput(ThresholdsInput, body);
    if (nhatKyChoXacNhanNgay !== undefined) {
      const days = await this.prisma.appSetting.upsert({ where: { key: DIARY_CONFIRM_SETTING_KEY }, create: { key: DIARY_CONFIRM_SETTING_KEY, value: nhatKyChoXacNhanNgay }, update: { value: nhatKyChoXacNhanNgay } });
      await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: DIARY_CONFIRM_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: days });
    }
    const value = [...new Set(mocNgay)].sort((a, b) => b - a);
    const saved = await this.prisma.appSetting.upsert({ where: { key: REMINDER_SETTING_KEY }, create: { key: REMINDER_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: REMINDER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { mocNgay: value, nhatKyChoXacNhanNgay: await diaryConfirmDays(this.prisma) };
  }
}
