// M12-8 (docs/58 mục A.4.1, A.5; kiểm thử A.7 số 1, 2): API chỉ đọc "công việc – trung tâm chi phí".
// - Xem: ai xem được dự án (DU_AN_XEM qua lớp lọc phạm vi); không thêm quyền mới.
// - Tiền chi phí chỉ cho CHI_PHI_XEM (người khác nhận `null`); thành tiền dự trù che như BOQ (hợp đồng giao thầu cần XEM_DON_GIA_GIAO_THAU).
import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { scheduleTaskOr404 } from './schedule-queries.js';
import { taskCostCenter } from './task-cost-center.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);

@Controller()
export class TaskCostCenterController {
  constructor(private readonly prisma: PrismaService) {}

  /** `ngay`: ngày xem (đơn giá, định mức hiệu lực; mặc định hôm nay). `tuNgay`, `denNgay`: khoảng của thống kê theo ngày. */
  @Get('cong-viec-tien-do/:taskId/trung-tam-chi-phi')
  async costCenter(@CurrentUser() me: UserContext, @Param('taskId') taskId: string, @Query('ngay') ngay?: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    const scoped = this.prisma.forUser(me);
    const task = await scheduleTaskOr404(scoped, taskId);
    const at = ngay ? iso(parseInput(zDate, ngay)) : undefined;
    const from = tuNgay ? iso(parseInput(zDate, tuNgay)) : undefined;
    const to = denNgay ? iso(parseInput(zDate, denNgay)) : undefined;
    if (from && to && from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    return taskCostCenter(this.prisma, scoped, me, task, { at, from, to });
  }
}
