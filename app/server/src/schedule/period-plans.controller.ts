// M12-13 (docs/58 mục A.3, A.4.5, A.5): Kế hoạch kỳ (tháng, tuần) theo hợp đồng nhận thầu hoặc giao thầu.
// - Lập tay, sinh từ tiến độ bằng hàm chia theo ngày làm việc dùng chung với M21 (splitQuantityByWorkdays),
//   sinh kế hoạch tuần từ kế hoạch tháng đã giao, sửa nháp, thêm dòng ngoài tiến độ, giao (giao lại = phiên bản mới,
//   bản cũ giữ nguyên ở trạng thái DA_DONG), so thực hiện (nhật ký đã xác nhận hoặc kỳ thầu phụ đã duyệt nội bộ),
//   tự đóng sau N ngày cấu hình (mặc định 7 ngày, chụp số liệu so sánh), xuất Excel (có che đơn giá giao thầu và ghi nhật ký truy cập).
// - Quyền (docs/58 mục A.5, không thêm quyền mới): xem DU_AN_XEM; lập/sửa/sinh/tạo phiên bản mới TIEN_DO_SUA;
//   giao/đóng TIEN_DO_DUYET hoặc vai trò CHI_HUY_TRUONG của dự án; giá trị giao thầu XEM_DON_GIA_GIAO_THAU.
// - Tài khoản ngoài đóng mặc định (không gắn @ExternalAllowed).
import './period-plan-weekly-source.js';
import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, StreamableFile,
} from '@nestjs/common';
import { z } from 'zod';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { projectOr404, userNames } from '../fieldwork/fieldwork-queries.js';
import type { Prisma } from '../generated/prisma/client.js';
import { formatQuantity, lineAmount, parseQuantity, roundingRuleOf } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  addDays, adjustForPriorActual, actualMeasureFor, canIssuePeriodPlan, isExactMonthRange, isExactWeekRange, monthRange,
  parseMonthText, PERIOD_PLAN_KINDS, PERIOD_PLAN_STATUSES, rangesOverlap, splitQuantityByWorkdays,
  type DateRange, type PeriodPlanKind,
} from './period-plan-calc.js';
import {
  autoCloseOverduePlans, computePeriodComparison, contractBoqWithPrice, loadPriorActualForTasks, periodPlanDetailView, periodPlanOr404, writePeriodPlanXlsx,
} from './period-plan-queries.js';
import { outline } from './schedule-calc.js';
import { projectCalendar, scheduleConfig, scheduleOr404 } from './schedule-queries.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const scaled = (value: { toString(): string }) => parseQuantity(value.toString()) ?? 0n;

const zPositiveQuantity = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const q = parseQuantity(String(value));
  if (q === null || q <= 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng kế hoạch phải lớn hơn 0 (tối đa 4 chữ số lẻ).' });
    return z.NEVER;
  }
  return q;
});

const LineInput = z.object({
  taskKey: zUuid.nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  noiDung: z.string().trim().max(500).nullable().optional(),
  donVi: z.string().trim().max(40).nullable().optional(),
  khoiLuongKeHoach: zPositiveQuantity,
  toDoiId: zUuid.nullable().optional(),
  hopDongGiaoThauId: zUuid.nullable().optional(),
  nguoiPhuTrachId: zUuid.nullable().optional(),
  ngoaiTienDo: z.boolean().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});
type LineInputValue = z.infer<typeof LineInput>;

const ListQuery = z.object({
  hopDongId: zUuid.optional(),
  loai: z.enum(PERIOD_PLAN_KINDS).optional(),
  trangThai: z.enum(PERIOD_PLAN_STATUSES).optional(),
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  chiMoiNhat: z.enum(['true', 'false']).optional(),
});

const CreatePlanInput = z.object({
  hopDongId: zUuid,
  loai: z.enum(PERIOD_PLAN_KINDS),
  /** Tiện ích cho loại THANG: "YYYY-MM". */
  thang: z.string().trim().optional(),
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(LineInput).max(1000).optional(),
});

const GenerateFromScheduleInput = z.object({
  hopDongId: zUuid,
  tienDoId: zUuid.optional(),
  loai: z.enum(PERIOD_PLAN_KINDS),
  thang: z.string().trim().optional(),
  tuNgay: zDate.optional(),
  denNgay: zDate.optional(),
  /** Mặc định true (docs/58 mục A.4.5): kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại). */
  truDaThucHienTruocKy: z.boolean().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const GenerateWeekFromMonthInput = z.object({
  tuNgay: zDate,
  denNgay: zDate.optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const UpdatePlanInput = z.object({
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(LineInput).max(1000).optional(),
});

const AutoCloseInput = z.object({
  ngay: zDate.optional(),
  duAnId: zUuid.optional(),
});

/** Kiểm tra và chuẩn hóa khoảng ngày của kỳ tháng (ngày 1..cuối tháng) hoặc kỳ tuần (thứ Hai..Chủ nhật). */
function resolvePeriodRange(loai: PeriodPlanKind, input: { thang?: string; tuNgay?: Date; denNgay?: Date }): DateRange {
  if (loai === 'THANG') {
    if (input.thang) {
      const parsed = parseMonthText(input.thang);
      if (!parsed) throw new BadRequestException('Tháng phải có dạng YYYY-MM hợp lệ (ví dụ 2026-11).');
      if (input.tuNgay && input.tuNgay.getTime() !== parsed.from.getTime()) throw new BadRequestException('Ngày bắt đầu không khớp với tháng đã chọn.');
      if (input.denNgay && input.denNgay.getTime() !== parsed.to.getTime()) throw new BadRequestException('Ngày kết thúc không khớp với tháng đã chọn.');
      return parsed;
    }
    if (input.tuNgay && !input.denNgay) {
      if (input.tuNgay.getUTCDate() !== 1) throw new BadRequestException('Kỳ tháng phải bắt đầu từ ngày 1 của tháng.');
      return monthRange(input.tuNgay.getUTCFullYear(), input.tuNgay.getUTCMonth() + 1);
    }
    if (input.tuNgay && input.denNgay) {
      if (!isExactMonthRange(input.tuNgay, input.denNgay)) {
        throw new BadRequestException('Kỳ tháng phải từ ngày 1 đến ngày cuối của cùng một tháng lịch.');
      }
      return { from: input.tuNgay, to: input.denNgay };
    }
    throw new BadRequestException('Phải gửi tháng (YYYY-MM) hoặc khoảng ngày của tháng.');
  }

  // TUAN
  if (!input.tuNgay) throw new BadRequestException('Kỳ tuần phải ghi ngày bắt đầu (thứ Hai).');
  if (input.tuNgay.getUTCDay() !== 1) throw new BadRequestException('Kỳ tuần phải bắt đầu từ thứ Hai.');
  const to = input.denNgay ?? addDays(input.tuNgay, 6);
  if (!isExactWeekRange(input.tuNgay, to)) {
    throw new BadRequestException('Kỳ tuần phải kéo dài đúng 7 ngày từ thứ Hai đến Chủ nhật.');
  }
  return { from: input.tuNgay, to };
}

interface PreparedLine {
  projectId: string;
  taskKey: string | null;
  boqLineKey: string | null;
  wbsNodeId: string | null;
  description: string | null;
  unit: string | null;
  plannedQuantity: string;
  crewId: string | null;
  subcontractId: string | null;
  responsibleUserId: string | null;
  outsideSchedule: boolean;
  note: string | null;
  sortOrder: number;
}

@Controller()
export class PeriodPlansController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Danh sách kế hoạch kỳ

  @Get('du-an/:projectId/ke-hoach-ky')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() rawQuery: Record<string, string | undefined>) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const query = parseInput(ListQuery, {
      hopDongId: rawQuery.hopDongId || undefined,
      loai: rawQuery.loai || undefined,
      trangThai: rawQuery.trangThai || undefined,
      tuNgay: rawQuery.tuNgay || undefined,
      denNgay: rawQuery.denNgay || undefined,
      chiMoiNhat: rawQuery.chiMoiNhat || undefined,
    });

    await autoCloseOverduePlans(this.prisma, { projectId });

    const rows = await scoped.periodPlan.findMany({
      where: {
        projectId,
        ...(query.hopDongId ? { contractId: query.hopDongId } : {}),
        ...(query.loai ? { kind: query.loai } : {}),
        ...(query.trangThai ? { status: query.trangThai } : {}),
        ...(query.tuNgay ? { toDate: { gte: query.tuNgay } } : {}),
        ...(query.denNgay ? { fromDate: { lte: query.denNgay } } : {}),
      },
      include: { lines: { select: { boqLineKey: true, plannedQuantity: true } } },
      orderBy: [{ fromDate: 'desc' }, { version: 'desc' }],
    });

    let filtered = rows;
    if (query.chiMoiNhat === 'true') {
      const seen = new Set<string>();
      filtered = [];
      for (const row of rows) {
        const key = `${row.contractId}:${row.kind}:${row.fromDate.toISOString().slice(0, 10)}:${row.toDate.toISOString().slice(0, 10)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        filtered.push(row);
      }
    }

    const contractIds = [...new Set(filtered.map((r) => r.contractId))];
    const contracts = contractIds.length
      ? await scoped.contract.findMany({
          where: { id: { in: contractIds } },
          select: { id: true, number: true, direction: true, projectId: true, roundingMode: true, roundingUnit: true },
        })
      : [];
    const contractById = new Map(contracts.map((c) => [c.id, c]));
    const names = await userNames(this.prisma, filtered.flatMap((r) => [r.createdById, r.issuedById, r.closedById]));
    const out = outputContextFor(me);

    // Tra đơn giá BOQ theo từng (hợp đồng, ngày cuối kỳ) cho các dòng có quyền xem tiền.
    const boqCache = new Map<string, Awaited<ReturnType<typeof contractBoqWithPrice>>>();
    const boqFor = async (contractId: string, toDate: Date) => {
      const key = `${contractId}:${toDate.toISOString().slice(0, 10)}`;
      let cached = boqCache.get(key);
      if (!cached) {
        cached = await contractBoqWithPrice(scoped, contractId, toDate);
        boqCache.set(key, cached);
      }
      return cached;
    };

    const items = [];
    for (const r of filtered) {
      const contract = contractById.get(r.contractId);
      const canSeePrices = contract ? canSeeContractPriceTotals(out, contract) : false;
      let totalPlannedAmount: string | null = null;
      if (canSeePrices && contract) {
        const boq = await boqFor(r.contractId, r.toDate);
        const rule = roundingRuleOf(contract);
        let sum = 0n;
        let hasAnyPrice = false;
        for (const l of r.lines) {
          if (!l.boqLineKey) continue;
          const boqLine = boq.get(l.boqLineKey);
          if (!boqLine) continue;
          hasAnyPrice = true;
          sum += lineAmount(scaled(l.plannedQuantity), boqLine.unitPrice, rule);
        }
        totalPlannedAmount = hasAnyPrice ? sum.toString() : null;
      }
      items.push({
        id: r.id,
        duAnId: r.projectId,
        hopDongId: r.contractId,
        soHopDong: contract?.number ?? null,
        chieuHopDong: contract?.direction ?? null,
        loai: r.kind,
        tuNgay: r.fromDate,
        denNgay: r.toDate,
        phienBan: r.version,
        trangThai: r.status,
        soDong: r.lines.length,
        ghiChu: r.note,
        nguoiLapId: r.createdById,
        nguoiLap: r.createdById ? (names.get(r.createdById) ?? null) : null,
        nguoiGiaoId: r.issuedById,
        nguoiGiao: r.issuedById ? (names.get(r.issuedById) ?? null) : null,
        giaoLuc: r.issuedAt,
        dongLuc: r.closedAt,
        tuDongDong: r.autoClosed,
        thayTheBoiId: r.supersededById,
        tongThanhTienKeHoach: totalPlannedAmount,
        daCheDonGia: !canSeePrices,
        lapLuc: r.createdAt,
      });
    }
    return items;
  }

  // ---------------------------------------------------------------- Lập kế hoạch kỳ (thủ công)

  @Post('du-an/:projectId/ke-hoach-ky')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'TIEN_DO_SUA', projectId);
    const input = parseInput(CreatePlanInput, body);
    const contract = await getContractOr404(scoped, input.hopDongId);
    if (contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    const range = resolvePeriodRange(input.loai, input);
    const preparedLines = await this.prepareLines(scoped, projectId, contract.id, range.to, input.dong ?? []);

    const created = await scoped.$transaction(async (tx) => {
      const version = await this.nextVersion(tx, contract.id, input.loai, range);
      const plan = await tx.periodPlan.create({
        data: {
          projectId,
          contractId: contract.id,
          kind: input.loai,
          fromDate: range.from,
          toDate: range.to,
          version,
          status: 'NHAP',
          subtractPriorActual: false,
          note: input.ghiChu ?? null,
          createdById: me.userId,
          lines: preparedLines.length ? { create: preparedLines } : undefined,
        },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'LAP',
        projectId,
        userId: me.userId,
        after: { hopDongId: contract.id, loai: input.loai, tuNgay: range.from, denNgay: range.to, phienBan: version, soDong: preparedLines.length },
      });
      return plan;
    });

    return periodPlanDetailView(this.prisma, scoped, me, created);
  }

  // ---------------------------------------------------------------- Sinh từ tiến độ (hàm chia dùng chung với M21)

  @Post('du-an/:projectId/ke-hoach-ky/sinh-tu-tien-do')
  async generateFromSchedule(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'TIEN_DO_SUA', projectId);
    const input = parseInput(GenerateFromScheduleInput, body);
    const contract = await getContractOr404(scoped, input.hopDongId);
    if (contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    const range = resolvePeriodRange(input.loai, input);
    const subtractPrior = input.truDaThucHienTruocKy ?? true;

    const schedule = input.tienDoId
      ? await scheduleOr404(scoped, input.tienDoId)
      : await scoped.schedule.findFirst({ where: { projectId, contractId: contract.id, status: 'DANG_DUNG' } });
    if (!schedule) {
      throw new NotFoundException('Không tìm thấy bản tiến độ đang dùng gắn với hợp đồng này.');
    }
    if (schedule.projectId !== projectId) throw new BadRequestException('Bản tiến độ không thuộc dự án này.');
    if (schedule.contractId && schedule.contractId !== contract.id) {
      throw new BadRequestException('Bản tiến độ đang gắn với hợp đồng khác.');
    }

    const [{ calendar }, config, tasks, boq, wbsNodes] = await Promise.all([
      projectCalendar(this.prisma, scoped, projectId),
      scheduleConfig(this.prisma),
      scoped.scheduleTask.findMany({
        where: { scheduleId: schedule.id },
        include: { quantities: true },
      }),
      contractBoqWithPrice(scoped, contract.id, range.to),
      scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, parentId: true } }),
    ]);

    const wbsParent = new Map(wbsNodes.map((n) => [n.id, n.parentId]));
    const measure = actualMeasureFor(contract.direction, config.keHoachKy);
    const candidateTasks = outline(tasks)
      .map((o) => o.task)
      .filter((t) => t.kind !== 'TOM_TAT' && t.quantities.length > 0 && rangesOverlap({ from: t.plannedStart, to: t.plannedEnd }, range));

    const priorByTask = subtractPrior
      ? await loadPriorActualForTasks(scoped, contract.id, measure, range.from, candidateTasks, wbsParent)
      : new Map<string, Map<string, bigint>>();

    const generatedLines: PreparedLine[] = [];
    let sortOrder = 0;
    for (const task of candidateTasks) {
      const sortedQuantities = [...task.quantities].sort((a, b) => {
        const maA = boq.get(a.boqLineKey)?.ma ?? '';
        const maB = boq.get(b.boqLineKey)?.ma ?? '';
        return maA.localeCompare(maB, 'vi') || a.boqLineKey.localeCompare(b.boqLineKey);
      });
      for (const q of sortedQuantities) {
        const totalQty = scaled(q.plannedQuantity);
        if (totalQty <= 0n) continue;
        const split = splitQuantityByWorkdays(
          { plannedStart: task.plannedStart, plannedEnd: task.plannedEnd, plannedQuantity: totalQty },
          { from: range.from, to: range.to, kind: input.loai },
          calendar,
        );
        const actualBefore = priorByTask.get(task.id)?.get(q.boqLineKey) ?? 0n;
        const planned = subtractPrior
          ? adjustForPriorActual(split.quantity, split.scheduledBefore, totalQty, actualBefore).planned
          : split.quantity;
        if (planned <= 0n) continue;
        const boqLine = boq.get(q.boqLineKey);
        generatedLines.push({
          projectId,
          taskKey: task.taskKey,
          boqLineKey: q.boqLineKey,
          wbsNodeId: task.wbsNodeId ?? boqLine?.wbsNodeId ?? null,
          description: boqLine?.noiDung ?? task.name,
          unit: boqLine?.donVi ?? null,
          plannedQuantity: formatQuantity(planned),
          crewId: null,
          subcontractId: null,
          responsibleUserId: null,
          outsideSchedule: false,
          note: null,
          sortOrder: sortOrder++,
        });
      }
    }

    const created = await scoped.$transaction(async (tx) => {
      const version = await this.nextVersion(tx, contract.id, input.loai, range);
      const plan = await tx.periodPlan.create({
        data: {
          projectId,
          contractId: contract.id,
          kind: input.loai,
          fromDate: range.from,
          toDate: range.to,
          version,
          status: 'NHAP',
          sourceScheduleId: schedule.id,
          subtractPriorActual: subtractPrior,
          note: input.ghiChu ?? null,
          createdById: me.userId,
          lines: generatedLines.length ? { create: generatedLines } : undefined,
        },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'SINH_TU_TIEN_DO',
        projectId,
        userId: me.userId,
        after: { tienDoId: schedule.id, loai: input.loai, tuNgay: range.from, denNgay: range.to, phienBan: version, truDaThucHienTruocKy: subtractPrior, soDong: generatedLines.length },
      });
      return plan;
    });

    return periodPlanDetailView(this.prisma, scoped, me, created);
  }

  // ---------------------------------------------------------------- Sinh kế hoạch tuần từ kế hoạch tháng đã giao

  @Post('ke-hoach-ky/:id/sinh-tuan')
  async generateWeekFromMonth(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const monthPlan = await periodPlanOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', monthPlan.projectId);
    if (monthPlan.kind !== 'THANG') throw new BadRequestException('Chỉ sinh kế hoạch tuần từ kế hoạch loại tháng.');
    if (monthPlan.status !== 'DA_GIAO') throw new ConflictException('Chỉ sinh kế hoạch tuần từ kế hoạch tháng đã giao.');

    const input = parseInput(GenerateWeekFromMonthInput, body);
    const weekRange = resolvePeriodRange('TUAN', { tuNgay: input.tuNgay, denNgay: input.denNgay });
    if (!rangesOverlap(weekRange, { from: monthPlan.fromDate, to: monthPlan.toDate })) {
      throw new BadRequestException('Tuần chọn không giao với tháng của kế hoạch nguồn.');
    }

    const { calendar } = await projectCalendar(this.prisma, scoped, monthPlan.projectId);
    const generatedLines: PreparedLine[] = [];
    let sortOrder = 0;
    for (const line of monthPlan.lines) {
      const monthQty = scaled(line.plannedQuantity);
      if (monthQty <= 0n) continue;
      // Dùng chung hàm splitQuantityByWorkdays trên khoảng ngày của tháng nguồn → cộng tất cả các tuần của tháng luôn bằng đúng tháng.
      const split = splitQuantityByWorkdays(
        { plannedStart: monthPlan.fromDate, plannedEnd: monthPlan.toDate, plannedQuantity: monthQty },
        { from: weekRange.from, to: weekRange.to, kind: 'TUAN' },
        calendar,
      );
      if (split.quantity <= 0n) continue;
      generatedLines.push({
        projectId: monthPlan.projectId,
        taskKey: line.taskKey,
        boqLineKey: line.boqLineKey,
        wbsNodeId: line.wbsNodeId,
        description: line.description,
        unit: line.unit,
        plannedQuantity: formatQuantity(split.quantity),
        crewId: line.crewId,
        subcontractId: line.subcontractId,
        responsibleUserId: line.responsibleUserId,
        outsideSchedule: line.outsideSchedule,
        note: line.note,
        sortOrder: sortOrder++,
      });
    }

    const created = await scoped.$transaction(async (tx) => {
      const version = await this.nextVersion(tx, monthPlan.contractId, 'TUAN', weekRange);
      const plan = await tx.periodPlan.create({
        data: {
          projectId: monthPlan.projectId,
          contractId: monthPlan.contractId,
          kind: 'TUAN',
          fromDate: weekRange.from,
          toDate: weekRange.to,
          version,
          status: 'NHAP',
          sourceScheduleId: monthPlan.sourceScheduleId,
          sourceMonthlyPlanId: monthPlan.id,
          subtractPriorActual: false,
          note: input.ghiChu ?? null,
          createdById: me.userId,
          lines: generatedLines.length ? { create: generatedLines } : undefined,
        },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'SINH_TU_KE_HOACH_THANG',
        projectId: monthPlan.projectId,
        userId: me.userId,
        after: { keHoachThangId: monthPlan.id, tuNgay: weekRange.from, denNgay: weekRange.to, phienBan: version, soDong: generatedLines.length },
      });
      return plan;
    });

    return periodPlanDetailView(this.prisma, scoped, me, created);
  }

  // ---------------------------------------------------------------- Chi tiết & so thực hiện

  @Get('ke-hoach-ky/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const plan = await periodPlanOr404(scoped, id);
    return periodPlanDetailView(this.prisma, scoped, me, plan);
  }

  // ---------------------------------------------------------------- Sửa kế hoạch kỳ nháp

  @Put('ke-hoach-ky/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await periodPlanOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    if (before.status !== 'NHAP') {
      throw new ConflictException('Chỉ sửa được kế hoạch kỳ còn nháp; muốn giao lại hãy tạo phiên bản mới.');
    }
    const input = parseInput(UpdatePlanInput, body);
    const preparedLines = input.dong !== undefined
      ? await this.prepareLines(scoped, before.projectId, before.contractId, before.toDate, input.dong)
      : null;

    const after = await scoped.$transaction(async (tx) => {
      if (preparedLines !== null) {
        await tx.periodPlanLine.deleteMany({ where: { planId: before.id } });
        if (preparedLines.length) {
          await tx.periodPlanLine.createMany({ data: preparedLines.map((l) => ({ ...l, planId: before.id })) });
        }
      }
      const plan = await tx.periodPlan.update({
        where: { id: before.id },
        data: { ...(input.ghiChu !== undefined ? { note: input.ghiChu } : {}) },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: before.id,
        action: 'SUA',
        projectId: before.projectId,
        userId: me.userId,
        before: { ghiChu: before.note, soDong: before.lines.length },
        after: { ghiChu: plan.note, soDong: plan.lines.length },
      });
      return plan;
    });

    return periodPlanDetailView(this.prisma, scoped, me, after, { autoClose: false });
  }

  // ---------------------------------------------------------------- Xóa kế hoạch kỳ nháp

  @Delete('ke-hoach-ky/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await periodPlanOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', before.projectId);
    if (before.status !== 'NHAP') {
      throw new ConflictException('Chỉ xóa được kế hoạch kỳ còn nháp; bản đã giao hoặc đã đóng được giữ nguyên.');
    }
    await scoped.$transaction(async (tx) => {
      await tx.periodPlan.delete({ where: { id: before.id } });
      await writeAudit(tx, { entityType: 'PeriodPlan', entityId: before.id, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Tạo phiên bản mới từ bản đã giao / đã đóng (để giao lại)

  @Post('ke-hoach-ky/:id/phien-ban-moi')
  async createNewVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const source = await periodPlanOr404(scoped, id);
    requirePermission(me, 'TIEN_DO_SUA', source.projectId);
    if (source.status === 'NHAP') {
      throw new ConflictException('Kế hoạch kỳ này đang ở trạng thái nháp, sửa trực tiếp không cần lập phiên bản mới.');
    }

    const created = await scoped.$transaction(async (tx) => {
      const version = await this.nextVersion(tx, source.contractId, source.kind, { from: source.fromDate, to: source.toDate });
      const plan = await tx.periodPlan.create({
        data: {
          projectId: source.projectId,
          contractId: source.contractId,
          kind: source.kind,
          fromDate: source.fromDate,
          toDate: source.toDate,
          version,
          status: 'NHAP',
          sourceScheduleId: source.sourceScheduleId,
          sourceMonthlyPlanId: source.sourceMonthlyPlanId,
          subtractPriorActual: source.subtractPriorActual,
          note: source.note,
          createdById: me.userId,
          lines: source.lines.length
            ? {
                create: source.lines.map((l, idx) => ({
                  projectId: source.projectId,
                  taskKey: l.taskKey,
                  boqLineKey: l.boqLineKey,
                  wbsNodeId: l.wbsNodeId,
                  description: l.description,
                  unit: l.unit,
                  plannedQuantity: l.plannedQuantity,
                  crewId: l.crewId,
                  subcontractId: l.subcontractId,
                  responsibleUserId: l.responsibleUserId,
                  outsideSchedule: l.outsideSchedule,
                  note: l.note,
                  sortOrder: idx,
                })),
              }
            : undefined,
        },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'LAP_PHIEN_BAN_MOI',
        projectId: source.projectId,
        userId: me.userId,
        after: { tuPhienBanId: source.id, phienBanCu: source.version, phienBanMoi: version },
      });
      return plan;
    });

    return periodPlanDetailView(this.prisma, scoped, me, created);
  }

  // ---------------------------------------------------------------- Giao kế hoạch kỳ (một hợp đồng, một kỳ, một bản DA_GIAO)

  @HttpCode(200)
  @Post('ke-hoach-ky/:id/giao')
  async issue(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const plan = await periodPlanOr404(scoped, id);
    if (!canIssuePeriodPlan(me, plan.projectId)) {
      throw new ForbiddenException('Chỉ người có quyền TIEN_DO_DUYET hoặc chỉ huy trưởng của dự án mới được giao kế hoạch kỳ.');
    }
    if (plan.status !== 'NHAP') {
      throw new ConflictException('Chỉ giao được kế hoạch kỳ đang ở trạng thái nháp.');
    }
    if (plan.lines.length === 0) {
      throw new ConflictException('Kế hoạch kỳ chưa có dòng nào nên chưa giao được.');
    }

    // Nếu kỳ này đã có bản DA_GIAO trước đó: chụp số liệu bản cũ và chuyển sang DA_DONG (bản cũ giữ nguyên).
    const existingIssued = await scoped.periodPlan.findMany({
      where: {
        contractId: plan.contractId,
        kind: plan.kind,
        fromDate: plan.fromDate,
        toDate: plan.toDate,
        status: 'DA_GIAO',
        id: { not: plan.id },
      },
      include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    });

    const snapshots = new Map<string, Awaited<ReturnType<typeof computePeriodComparison>>['snapshot']>();
    for (const old of existingIssued) {
      const { snapshot } = await computePeriodComparison(this.prisma, this.prisma, old);
      snapshots.set(old.id, snapshot);
    }

    const now = new Date();
    const after = await scoped.$transaction(async (tx) => {
      for (const old of existingIssued) {
        await tx.periodPlan.update({
          where: { id: old.id },
          data: {
            status: 'DA_DONG',
            closedById: me.userId,
            closedAt: now,
            autoClosed: false,
            supersededById: plan.id,
            comparisonSnapshot: snapshots.get(old.id) as unknown as Prisma.InputJsonValue,
          },
        });
        await writeAudit(tx, {
          entityType: 'PeriodPlan',
          entityId: old.id,
          action: 'THAY_THE',
          projectId: plan.projectId,
          userId: me.userId,
          before: { trangThai: 'DA_GIAO' },
          after: { trangThai: 'DA_DONG', thayTheBoiId: plan.id },
        });
      }

      const issued = await tx.periodPlan.update({
        where: { id: plan.id },
        data: { status: 'DA_GIAO', issuedById: me.userId, issuedAt: now },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'GIAO',
        projectId: plan.projectId,
        userId: me.userId,
        before: { trangThai: 'NHAP' },
        after: { trangThai: 'DA_GIAO', phienBan: plan.version, thayTheSoBanCu: existingIssued.length },
      });
      return issued;
    });

    return periodPlanDetailView(this.prisma, scoped, me, after, { autoClose: false });
  }

  // ---------------------------------------------------------------- Đóng kế hoạch kỳ (thủ công, chụp số liệu so sánh)

  @HttpCode(200)
  @Post('ke-hoach-ky/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const plan = await periodPlanOr404(scoped, id);
    if (!canIssuePeriodPlan(me, plan.projectId)) {
      throw new ForbiddenException('Chỉ người có quyền TIEN_DO_DUYET hoặc chỉ huy trưởng của dự án mới được đóng kế hoạch kỳ.');
    }
    if (plan.status !== 'DA_GIAO') {
      throw new ConflictException('Chỉ đóng được kế hoạch kỳ đang ở trạng thái đã giao.');
    }

    const { snapshot } = await computePeriodComparison(this.prisma, this.prisma, plan);
    const now = new Date();
    const closed = await scoped.$transaction(async (tx) => {
      const updated = await tx.periodPlan.update({
        where: { id: plan.id },
        data: {
          status: 'DA_DONG',
          closedById: me.userId,
          closedAt: now,
          autoClosed: false,
          comparisonSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
        include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      });
      await writeAudit(tx, {
        entityType: 'PeriodPlan',
        entityId: plan.id,
        action: 'DONG',
        projectId: plan.projectId,
        userId: me.userId,
        before: { trangThai: 'DA_GIAO' },
        after: { trangThai: 'DA_DONG', tuDongDong: false },
      });
      return updated;
    });

    return periodPlanDetailView(this.prisma, scoped, me, closed);
  }

  // ---------------------------------------------------------------- Chạy tự đóng kỳ quá hạn (sau N ngày cấu hình)

  @HttpCode(200)
  @Post('ke-hoach-ky/tu-dong-dong')
  async runAutoClose(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(AutoCloseInput, body ?? {});
    if (input.duAnId) {
      const scoped = this.prisma.forUser(me);
      await projectOr404(scoped, input.duAnId);
      if (!can(me, 'TIEN_DO_DUYET', input.duAnId) && !can(me, 'CHI_PHI_CAU_HINH', null) && !can(me, 'NGUOI_DUNG_QUAN_LY', null)) {
        throw new ForbiddenException('Bạn không có quyền chạy tự đóng kế hoạch kỳ cho dự án này.');
      }
      return autoCloseOverduePlans(this.prisma, { projectId: input.duAnId, asOf: input.ngay });
    }
    if (!can(me, 'CHI_PHI_CAU_HINH', null) && !can(me, 'NGUOI_DUNG_QUAN_LY', null)) {
      throw new ForbiddenException('Chỉ quản trị mới chạy được tự đóng kế hoạch kỳ toàn công ty.');
    }
    return autoCloseOverduePlans(this.prisma, { asOf: input.ngay });
  }

  // ---------------------------------------------------------------- Xuất Excel (khai trong SENSITIVE_ROUTES)

  @Get('ke-hoach-ky/:id/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const plan = await periodPlanOr404(scoped, id);
    const [detail, project] = await Promise.all([
      periodPlanDetailView(this.prisma, scoped, me, plan),
      scoped.project.findUnique({ where: { id: plan.projectId }, select: { name: true } }),
    ]);
    const buffer = await writePeriodPlanXlsx(detail, project?.name ?? 'Dự án');
    const slug = `${detail.loai.toLowerCase()}-${detail.tuNgay.toISOString().slice(0, 10)}-pb${detail.phienBan}`;
    return new StreamableFile(buffer, {
      type: XLSX,
      disposition: `attachment; filename="ke-hoach-ky-${slug}.xlsx"`,
    });
  }

  // ---------------------------------------------------------------- Hàm dùng chung nội bộ

  private async nextVersion(
    tx: Pick<ScopedPrisma, 'periodPlan'>,
    contractId: string,
    kind: PeriodPlanKind,
    range: DateRange,
  ): Promise<number> {
    const latest = await tx.periodPlan.findFirst({
      where: { contractId, kind, fromDate: range.from, toDate: range.to },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return (latest?.version ?? 0) + 1;
  }

  private async prepareLines(
    scoped: ScopedPrisma,
    projectId: string,
    contractId: string,
    at: Date,
    rawLines: readonly LineInputValue[],
  ): Promise<PreparedLine[]> {
    if (!rawLines.length) return [];
    const boq = await contractBoqWithPrice(scoped, contractId, at);

    const wbsIds = [...new Set(rawLines.map((l) => l.hangMucId).filter((v): v is string => Boolean(v)))];
    const crewIds = [...new Set(rawLines.map((l) => l.toDoiId).filter((v): v is string => Boolean(v)))];
    const subIds = [...new Set(rawLines.map((l) => l.hopDongGiaoThauId).filter((v): v is string => Boolean(v)))];
    const userIds = [...new Set(rawLines.map((l) => l.nguoiPhuTrachId).filter((v): v is string => Boolean(v)))];

    const [validWbs, validCrews, validSubs, validUsers] = await Promise.all([
      wbsIds.length ? scoped.wbsNode.findMany({ where: { projectId, id: { in: wbsIds } }, select: { id: true } }) : [],
      crewIds.length ? this.prisma.crew.findMany({ where: { id: { in: crewIds } }, select: { id: true } }) : [],
      subIds.length ? scoped.contract.findMany({ where: { projectId, direction: 'GIAO_THAU', id: { in: subIds } }, select: { id: true } }) : [],
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true } }) : [],
    ]);

    const wbsSet = new Set(validWbs.map((w) => w.id));
    const crewSet = new Set(validCrews.map((c) => c.id));
    const subSet = new Set(validSubs.map((s) => s.id));
    const userSet = new Set(validUsers.map((u) => u.id));

    const problems: string[] = [];
    const prepared: PreparedLine[] = [];
    rawLines.forEach((l, idx) => {
      const label = `Dòng ${idx + 1}`;
      const boqLine = l.dongBoqKey ? boq.get(l.dongBoqKey) : undefined;
      if (l.dongBoqKey && !boqLine) {
        problems.push(`${label}: dòng BOQ không thuộc phiên bản hiệu lực của hợp đồng.`);
      }
      if (!l.dongBoqKey && !l.noiDung?.trim()) {
        problems.push(`${label}: dòng không gắn dòng BOQ phải ghi nội dung công việc.`);
      }
      if (l.hangMucId && !wbsSet.has(l.hangMucId)) problems.push(`${label}: không tìm thấy hạng mục trong dự án.`);
      if (l.toDoiId && !crewSet.has(l.toDoiId)) problems.push(`${label}: không tìm thấy tổ đội.`);
      if (l.hopDongGiaoThauId && !subSet.has(l.hopDongGiaoThauId)) problems.push(`${label}: hợp đồng giao thầu không thuộc dự án này.`);
      if (l.nguoiPhuTrachId && !userSet.has(l.nguoiPhuTrachId)) problems.push(`${label}: không tìm thấy người phụ trách.`);

      prepared.push({
        projectId,
        taskKey: l.taskKey ?? null,
        boqLineKey: l.dongBoqKey ?? null,
        wbsNodeId: l.hangMucId ?? boqLine?.wbsNodeId ?? null,
        description: l.noiDung?.trim() || boqLine?.noiDung || null,
        unit: l.donVi?.trim() || boqLine?.donVi || null,
        plannedQuantity: formatQuantity(l.khoiLuongKeHoach),
        crewId: l.toDoiId ?? null,
        subcontractId: l.hopDongGiaoThauId ?? null,
        responsibleUserId: l.nguoiPhuTrachId ?? null,
        outsideSchedule: l.ngoaiTienDo ?? (l.taskKey ? false : true),
        note: l.ghiChu ?? null,
        sortOrder: idx,
      });
    });

    if (problems.length) throw new BadRequestException({ message: 'Dòng kế hoạch kỳ chưa hợp lệ.', chiTiet: problems });
    return prepared;
  }
}
