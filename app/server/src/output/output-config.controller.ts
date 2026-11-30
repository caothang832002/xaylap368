// M21-1 (docs/54 mục 3.8, 5): xem và sửa cấu hình `sanLuong` trong AppSetting.
// - Xem: mọi người dùng nội bộ đã đăng nhập (tài khoản ngoài bị chặn từ cổng).
// - Sửa: quyền SAN_LUONG_CAU_HINH toàn công ty (mặc định quản trị).
import { Body, Controller, Get, Put } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_OUTPUT_CONFIG, OUTPUT_SETTING_KEY, OutputConfigInput, outputConfig } from './output-config.js';

@Controller()
export class OutputConfigController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh-san-luong')
  async getConfig() {
    return { ...(await outputConfig(this.prisma)), macDinh: DEFAULT_OUTPUT_CONFIG };
  }

  @Put('cau-hinh-san-luong')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'SAN_LUONG_CAU_HINH', null);
    const before = await outputConfig(this.prisma);
    const value = parseInput(OutputConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: OUTPUT_SETTING_KEY },
        create: { key: OUTPUT_SETTING_KEY, value },
        update: { value },
      });
      await writeAudit(tx, {
        entityType: 'AppSetting',
        entityId: OUTPUT_SETTING_KEY,
        action: 'SUA',
        projectId: null,
        userId: me.userId,
        before,
        after: value,
      });
    });
    return value;
  }
}
