// M12-3 (docs/48 mục 4.2–4.4; kiểm thử 5, 6, 7, 8): tình hình thực hiện của bản tiến độ — % thực tế từ nhật ký đã xác nhận,
// % kế hoạch theo ngày làm việc, so với baseline được chọn, cảnh báo chậm, nguy cơ trễ mốc hợp đồng M11.
// Chỉ đọc: ai xem được dự án thì xem được (qua lớp lọc phạm vi); không có số tiền nào.
import { Controller, Get, Param, Query } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { scheduleProgress } from './schedule-progress-queries.js';
import { scheduleOr404 } from './schedule-queries.js';

@Controller()
export class ScheduleProgressController {
  constructor(private readonly prisma: PrismaService) {}

  /** `ngay`: xem tại ngày nào (mặc định hôm nay). `baselineId`: baseline đem ra so (mặc định baseline đã duyệt mới nhất). */
  @Get('tien-do/:id/tinh-hinh')
  async progress(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string, @Query('baselineId') baselineId?: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    return scheduleProgress(this.prisma, scoped, schedule, ngay ? parseInput(zDate, ngay) : today(), baselineId || undefined);
  }
}
