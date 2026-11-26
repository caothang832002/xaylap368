// docs/40 mục 4.8, 6.5 — bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng) và cấu hình mốc nhắc.
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem.
import { Body, Controller, ForbiddenException, Get, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_REMINDER_DAYS, effectiveGuaranteeStatus, REMINDER_SETTING_KEY, reminderLevel } from './reminders.js';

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
});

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
    const items = [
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
    return { ngay: at, mocNgay: thresholds, muc: items };
  }

  @Get('cau-hinh/nhac-han')
  async getThresholds() {
    return { mocNgay: await reminderThresholds(this.prisma) };
  }

  @Put('cau-hinh/nhac-han')
  async setThresholds(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình nhắc hạn.');
    const { mocNgay } = parseInput(ThresholdsInput, body);
    const value = [...new Set(mocNgay)].sort((a, b) => b - a);
    const saved = await this.prisma.appSetting.upsert({ where: { key: REMINDER_SETTING_KEY }, create: { key: REMINDER_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: REMINDER_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return { mocNgay: value };
  }
}
