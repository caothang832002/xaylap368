// SX-10 (docs/73): API báo cáo tuần nhanh trên điện thoại — điền khối lượng theo hạng mục, tự cộng kế hoạch so với thực tế
// và ước tính ngày hoàn thành tham khảo.
// - Quyền (dùng lại quyền sẵn có, không thêm quyền mới):
//   + Xem: DU_AN_XEM (qua lớp lọc phạm vi dự án chung). Tài khoản ngoài đóng mặc định.
//   + Lưu nháp / gửi báo cáo tuần: NHAT_KY_LAP (kỹ thuật hiện trường) hoặc TIEN_DO_SUA (chỉ huy trưởng, giám đốc dự án).
//   + Xác nhận / trả lại: NHAT_KY_XAC_NHAN hoặc TIEN_DO_DUYET (IAM-02: người gửi không tự xác nhận).
// - Không có đơn giá hay số tiền. Dự báo luôn ghi rõ là ước tính tham khảo.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseWeekParam } from '../reports/catalog/weekly-project-calc.js';
import { periodForDate } from '../work/periodic-report-schedule.js';
import { vnDate } from '../work/work-calendar.js';
import { buildQuickItemKey } from './weekly-quick-calc.js';
import {
  buildWeeklyQuickWeekView,
  canConfirmWeeklyQuick,
  canEditWeeklyQuick,
  listWeeklyQuickReports,
  weeklyQuickReportOr404,
} from './weekly-quick-queries.js';

const zNonNegativeQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(String(value));
  if (q === null || q < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return formatQuantity(q);
});

const zOptionalPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((value, ctx) => {
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    const q = parseQuantity(trimmed);
    if (q === null || q <= 0n) {
      ctx.addIssue({ code: 'custom', message: 'Tổng khối lượng kế hoạch tham khảo phải lớn hơn 0 (tối đa 4 chữ số lẻ).' });
      return z.NEVER;
    }
    return formatQuantity(q);
  })
  .nullable()
  .optional();

const SaveLineInput = z.object({
  itemKey: z.string().trim().min(1).max(200).optional(),
  hangMucId: zUuid.nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  noiDung: z.string().trim().min(1, 'Mỗi dòng phải có tên công việc hoặc hạng mục.').max(500),
  donVi: z.string().trim().max(40).nullable().optional(),
  thucHienTuanNay: zNonNegativeQuantity,
  tongKeHoachNhapTay: zOptionalPositiveQuantity,
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const SaveWeekInput = z.object({
  tuan: z.string().trim().min(4).max(20).optional(),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
  dong: z.array(SaveLineInput).max(300),
});

const ReturnInput = z.object({
  lyDo: z.string().trim().min(1, 'Trả lại báo cáo tuần phải ghi rõ lý do.').max(1000),
});

function resolveWeekOr400(raw?: string) {
  if (!raw || !raw.trim()) return periodForDate('TUAN', vnDate(new Date()));
  const parsed = parseWeekParam(raw);
  if (!parsed) {
    throw new BadRequestException('Tham số tuần phải là mã tuần ISO (ví dụ 2026-W50) hoặc ngày YYYY-MM-DD hợp lệ.');
  }
  return parsed;
}

@Controller()
export class WeeklyQuickController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách lịch sử báo cáo tuần nhanh đã lập của dự án. */
  @Get('du-an/:projectId/bao-cao-tuan-nhanh')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    return listWeeklyQuickReports(this.prisma, scoped, me, projectId);
  }

  /** Mở phiếu báo cáo tuần nhanh của một tuần ISO (tự nạp hạng mục, kế hoạch, nhật ký, lũy kế và dự báo ước tính). */
  @Get('du-an/:projectId/bao-cao-tuan-nhanh/tuan')
  async getWeek(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('tuan') rawWeek?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const week = resolveWeekOr400(rawWeek);
    return buildWeeklyQuickWeekView(this.prisma, scoped, me, projectId, week);
  }

  /** Lưu nháp báo cáo tuần nhanh (tạo mới hoặc cập nhật nháp của tuần đó) rồi trả lại số liệu kế hoạch – thực tế và dự báo mới nhất. */
  @Put('du-an/:projectId/bao-cao-tuan-nhanh/tuan')
  async saveWeek(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    if (!canEditWeeklyQuick(me, projectId)) {
      throw new ForbiddenException('Chỉ kỹ thuật hiện trường hoặc người phụ trách tiến độ của dự án mới được nhập báo cáo tuần nhanh.');
    }

    const input = parseInput(SaveWeekInput, body);
    const week = resolveWeekOr400(input.tuan);
    const fromDate = new Date(`${week.from}T00:00:00.000Z`);
    const toDate = new Date(`${week.to}T00:00:00.000Z`);

    // Kiểm tra các hạng mục WBS gửi lên phải thuộc đúng dự án.
    const wbsIds = [...new Set(input.dong.map((d) => d.hangMucId).filter((id): id is string => Boolean(id)))];
    if (wbsIds.length) {
      const validWbs = await scoped.wbsNode.findMany({ where: { projectId, id: { in: wbsIds } }, select: { id: true } });
      if (validWbs.length !== wbsIds.length) {
        throw new BadRequestException('Có hạng mục không thuộc dự án này.');
      }
    }

    const existing = await scoped.weeklyQuickReport.findUnique({
      where: { projectId_weekKey: { projectId, weekKey: week.periodKey } },
      select: { id: true, status: true },
    });
    if (existing && existing.status !== 'NHAP') {
      throw new ConflictException('Báo cáo tuần này đã gửi hoặc đã xác nhận nên không sửa trực tiếp được. Hãy trả lại về nháp trước.');
    }

    // Chuẩn hóa và chống trùng itemKey trong cùng một tuần.
    const seenKeys = new Set<string>();
    const preparedLines = input.dong.map((line, index) => {
      const itemKey =
        line.itemKey?.trim() ||
        buildQuickItemKey({
          wbsNodeId: line.hangMucId ?? null,
          boqLineKey: line.dongBoqKey ?? null,
          description: line.noiDung,
          unit: line.donVi ?? null,
        });
      if (seenKeys.has(itemKey)) {
        throw new BadRequestException(`Bị trùng dòng báo cáo cho "${line.noiDung}". Mỗi hạng mục / dòng BOQ chỉ ghi một dòng trong tuần.`);
      }
      seenKeys.add(itemKey);
      return {
        projectId,
        itemKey,
        wbsNodeId: line.hangMucId ?? null,
        boqLineKey: line.dongBoqKey ?? null,
        description: line.noiDung,
        unit: line.donVi?.trim() || null,
        reportedQuantity: line.thucHienTuanNay,
        manualTotalPlan: line.tongKeHoachNhapTay ?? null,
        note: line.ghiChu?.trim() || null,
        sortOrder: index,
      };
    });

    await scoped.$transaction(async (tx) => {
      if (existing) {
        await tx.weeklyQuickReportLine.deleteMany({ where: { reportId: existing.id } });
        if (preparedLines.length) {
          await tx.weeklyQuickReportLine.createMany({
            data: preparedLines.map((l) => ({ ...l, reportId: existing.id })),
          });
        }
        await tx.weeklyQuickReport.update({
          where: { id: existing.id },
          data: { note: input.ghiChu?.trim() || null },
        });
        await writeAudit(tx, {
          entityType: 'WeeklyQuickReport',
          entityId: existing.id,
          action: 'SUA_NHAP',
          projectId,
          userId: me.userId,
          after: { maTuan: week.periodKey, soDong: preparedLines.length },
        });
      } else {
        const created = await tx.weeklyQuickReport.create({
          data: {
            projectId,
            weekKey: week.periodKey,
            fromDate,
            toDate,
            status: 'NHAP',
            note: input.ghiChu?.trim() || null,
            authorId: me.userId,
            lines: preparedLines.length ? { create: preparedLines } : undefined,
          },
        });
        await writeAudit(tx, {
          entityType: 'WeeklyQuickReport',
          entityId: created.id,
          action: 'LAP_NHAP',
          projectId,
          userId: me.userId,
          after: { maTuan: week.periodKey, soDong: preparedLines.length },
        });
      }
    });

    return buildWeeklyQuickWeekView(this.prisma, scoped, me, projectId, week);
  }

  /** Gửi báo cáo tuần nhanh (NHAP -> DA_GUI). */
  @HttpCode(200)
  @Post('bao-cao-tuan-nhanh/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const report = await weeklyQuickReportOr404(scoped, id);
    if (!canEditWeeklyQuick(me, report.projectId)) {
      throw new ForbiddenException('Bạn không có quyền gửi báo cáo tuần nhanh của dự án này.');
    }
    if (report.status !== 'NHAP') {
      throw new ConflictException('Chỉ gửi được báo cáo tuần đang ở trạng thái nháp.');
    }
    if (report.lines.length === 0) {
      throw new ConflictException('Báo cáo tuần chưa có dòng khối lượng nào nên chưa gửi được.');
    }

    const now = new Date();
    await scoped.$transaction(async (tx) => {
      await tx.weeklyQuickReport.update({
        where: { id: report.id },
        data: {
          status: 'DA_GUI',
          submittedById: me.userId,
          submittedAt: now,
          returnReason: null,
        },
      });
      await writeAudit(tx, {
        entityType: 'WeeklyQuickReport',
        entityId: report.id,
        action: 'GUI',
        projectId: report.projectId,
        userId: me.userId,
        before: { trangThai: report.status },
        after: { trangThai: 'DA_GUI', maTuan: report.weekKey, soDong: report.lines.length },
      });
    });

    const week = resolveWeekOr400(report.weekKey);
    return buildWeeklyQuickWeekView(this.prisma, scoped, me, report.projectId, week);
  }

  /** Xác nhận báo cáo tuần nhanh (DA_GUI -> DA_XAC_NHAN; IAM-02: người gửi không tự xác nhận). */
  @HttpCode(200)
  @Post('bao-cao-tuan-nhanh/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const report = await weeklyQuickReportOr404(scoped, id);
    if (!canConfirmWeeklyQuick(me, report.projectId)) {
      throw new ForbiddenException('Chỉ chỉ huy trưởng hoặc người có quyền duyệt tiến độ mới được xác nhận báo cáo tuần.');
    }
    if (report.status !== 'DA_GUI') {
      throw new ConflictException('Chỉ xác nhận được báo cáo tuần đang ở trạng thái đã gửi.');
    }
    if (report.submittedById === me.userId) {
      throw new ForbiddenException('Người gửi báo cáo tuần không được tự xác nhận (IAM-02).');
    }

    const now = new Date();
    await scoped.$transaction(async (tx) => {
      await tx.weeklyQuickReport.update({
        where: { id: report.id },
        data: { status: 'DA_XAC_NHAN', confirmedById: me.userId, confirmedAt: now },
      });
      await writeAudit(tx, {
        entityType: 'WeeklyQuickReport',
        entityId: report.id,
        action: 'XAC_NHAN',
        projectId: report.projectId,
        userId: me.userId,
        before: { trangThai: 'DA_GUI' },
        after: { trangThai: 'DA_XAC_NHAN', maTuan: report.weekKey },
      });
    });

    const week = resolveWeekOr400(report.weekKey);
    return buildWeeklyQuickWeekView(this.prisma, scoped, me, report.projectId, week);
  }

  /** Trả lại báo cáo tuần về nháp (bắt buộc ghi lý do). Người gửi có thể rút lại khi chưa xác nhận; người duyệt trả lại cả bản đã xác nhận. */
  @HttpCode(200)
  @Post('bao-cao-tuan-nhanh/:id/tra-lai')
  async returnToDraft(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const report = await weeklyQuickReportOr404(scoped, id);
    const canConfirm = canConfirmWeeklyQuick(me, report.projectId);
    const isSubmitterWithdrawing = report.status === 'DA_GUI' && report.submittedById === me.userId;
    if (!canConfirm && !isSubmitterWithdrawing) {
      throw new ForbiddenException('Bạn không có quyền trả lại báo cáo tuần này.');
    }
    if (report.status === 'NHAP') {
      throw new ConflictException('Báo cáo tuần đang ở trạng thái nháp.');
    }
    const input = parseInput(ReturnInput, body);

    await scoped.$transaction(async (tx) => {
      await tx.weeklyQuickReport.update({
        where: { id: report.id },
        data: {
          status: 'NHAP',
          confirmedById: null,
          confirmedAt: null,
          returnReason: input.lyDo,
        },
      });
      await writeAudit(tx, {
        entityType: 'WeeklyQuickReport',
        entityId: report.id,
        action: 'TRA_LAI',
        projectId: report.projectId,
        userId: me.userId,
        before: { trangThai: report.status },
        after: { trangThai: 'NHAP', lyDo: input.lyDo },
      });
    });

    const week = resolveWeekOr400(report.weekKey);
    return buildWeeklyQuickWeekView(this.prisma, scoped, me, report.projectId, week);
  }
}
