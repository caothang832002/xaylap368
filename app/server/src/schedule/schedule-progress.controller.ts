// M12-3 (docs/48 mục 4.2–4.4; kiểm thử 5, 6, 7, 8): tình hình thực hiện của bản tiến độ — % thực tế từ nhật ký đã xác nhận,
// % kế hoạch theo ngày làm việc, so với baseline được chọn, cảnh báo chậm, nguy cơ trễ mốc hợp đồng M11.
// Chỉ đọc: ai xem được dự án thì xem được (qua lớp lọc phạm vi).
// M12-10 (docs/58 mục A.4.2; kiểm thử A.7 số 3, 4): thêm `kieuSo` (ba kiểu so) và cột tiền — che như BOQ theo người xem.
import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { COMPARE_KINDS, scheduleProgress } from './schedule-progress-queries.js';
import { scheduleOr404 } from './schedule-queries.js';

@Controller()
export class ScheduleProgressController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * `ngay`: xem tại ngày nào (mặc định hôm nay). `baselineId`: baseline đem ra so (mặc định baseline đã duyệt mới nhất).
   * `kieuSo`: HIEN_TAI_THUC_TE, HIEN_TAI_BASELINE, BASELINE_THUC_TE (mặc định: có baseline thì baseline – thực tế).
   */
  @Get('tien-do/:id/tinh-hinh')
  async progress(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string, @Query('baselineId') baselineId?: string, @Query('kieuSo') kieuSo?: string) {
    const scoped = this.prisma.forUser(me);
    const schedule = await scheduleOr404(scoped, id);
    const kind = kieuSo ? parseInput(z.enum(COMPARE_KINDS, { message: 'Kiểu so không hợp lệ.' }), kieuSo) : undefined;
    return scheduleProgress(this.prisma, scoped, schedule, ngay ? parseInput(zDate, ngay) : today(), baselineId || undefined, { kieuSo: kind, me });
  }
}
