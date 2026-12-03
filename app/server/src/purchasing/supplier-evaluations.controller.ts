// M9-10 (docs/58 mục E.2, E.3, E.4, E.6 số 6): đánh giá nhà cung cấp (theo kỳ hoặc theo đơn mua đã đóng) và 5 chỉ số tự động.
// - Chỉ số tự động KHÔNG lưu vào cơ sở dữ liệu mà luôn tính trực tiếp từ phiếu nhập đã ghi sổ, biên bản kiểm nhận,
//   hóa đơn nhà cung cấp (đối chiếu ba chiều M9-4) và báo giá (M9-9) trong phạm vi dự án người xem thấy được.
// - Quyền lập đánh giá: NCC_DANH_GIA (mặc định phòng vật tư, chỉ huy trưởng, giám đốc dự án).
// - Thủ kho không thấy đơn giá hay tổng tiền trên lịch sử đơn mua / báo giá (chỉ hiện khi có KHO_XEM_GIA hoặc DON_MUA_XEM).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, visibleProjects, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { scaled } from '../stock/stock-queries.js';
import { canSeeQuotationPrice, procurementConfig } from './quotation-queries.js';
import {
  computeSupplierMetrics,
  defaultQuarterLabel,
  validateEvaluationScores,
  type CriterionScoreEntry,
  type SupplierAutoMetrics,
} from './supplier-evaluation-calc.js';

const EvaluationInput = z.object({
  phamVi: z.enum(['THEO_KY', 'THEO_DON_MUA']).default('THEO_KY'),
  ky: z.string().trim().min(1).max(30).nullable().optional(),
  projectId: zUuid.nullable().optional(),
  donMuaId: zUuid.nullable().optional(),
  diem: z.array(z.object({ ma: z.string().trim().min(1), diem: z.number().int() })).min(1, 'Phải chấm điểm cho các tiêu chí cấu hình.'),
  nhanXet: z.string().trim().max(2000).nullable().optional(),
});

const VIEW_PERMISSIONS = [
  'NCC_DANH_GIA',
  'BAO_GIA_LAP',
  'BAO_GIA_CHON',
  'DON_MUA_XEM',
  'CONG_NO_NCC_XEM',
  'KHO_XEM_GIA',
  'KHO_XEM',
  'KIEM_NHAN_LAP',
] as const;

function canViewSuppliers(me: UserContext, projectId: string | null): boolean {
  if (projectId) return VIEW_PERMISSIONS.some((p) => can(me, p, projectId));
  return VIEW_PERMISSIONS.some((p) => canAnywhere(me, p));
}

/**
 * Điểm đánh giá trung bình gần nhất (thang 1..5) cho từng nhà cung cấp — dùng trong bảng so sánh báo giá (M9-9, docs/58 mục E.3).
 * Lấy bản đánh giá mới nhất theo `evaluatedAt DESC, createdAt DESC` của mỗi nhà cung cấp.
 */
export async function latestSupplierRatings(prisma: PrismaService, supplierIds: readonly string[]): Promise<Map<string, number>> {
  const unique = [...new Set(supplierIds)];
  const out = new Map<string, number>();
  if (!unique.length) return out;
  const rows = await prisma.supplierEvaluation.findMany({
    where: { supplierId: { in: unique } },
    orderBy: [{ evaluatedAt: 'desc' }, { createdAt: 'desc' }],
    select: { supplierId: true, averageScoreThousandths: true },
  });
  for (const r of rows) {
    if (!out.has(r.supplierId)) {
      out.set(r.supplierId, r.averageScoreThousandths / 1000);
    }
  }
  return out;
}

@Controller()
export class SupplierEvaluationsController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Danh sách nhà cung cấp kèm điểm đánh giá gần nhất và 5 chỉ số tự động (tính khi xem).
   * Tùy chọn lọc theo `projectId`, `tuNgay`, `denNgay`.
   */
  @Get('nha-cung-cap/danh-gia-tong-hop')
  async summary(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('tuNgay') fromStr?: string,
    @Query('denNgay') toStr?: string,
  ) {
    const filterProjectId = projectId && zUuid.safeParse(projectId).success ? projectId : null;
    if (!canViewSuppliers(me, filterProjectId)) {
      throw new ForbiddenException('Bạn không có quyền xem thông tin đánh giá nhà cung cấp.');
    }
    const scoped = this.prisma.forUser(me);
    if (filterProjectId) {
      const p = await scoped.project.findUnique({ where: { id: filterProjectId }, select: { id: true } });
      if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    }
    const dateRange = this.parseDateRange(fromStr, toStr);
    const suppliers = await this.prisma.partner.findMany({
      where: { roles: { has: 'NHA_CUNG_CAP' }, mergedIntoId: null },
      select: { id: true, code: true, name: true, taxCode: true },
      orderBy: { name: 'asc' },
    });
    const supplierIds = suppliers.map((s) => s.id);
    const [metricsBySupplier, evaluations, config] = await Promise.all([
      this.computeMetricsForSuppliers(scoped, supplierIds, filterProjectId, dateRange),
      this.visibleEvaluations(me, supplierIds, filterProjectId),
      procurementConfig(this.prisma),
    ]);

    const showPriceDeviation = this.canSeePriceMetrics(me, filterProjectId);
    const evalsBySupplier = new Map<string, typeof evaluations>();
    for (const e of evaluations) {
      const list = evalsBySupplier.get(e.supplierId) ?? [];
      list.push(e);
      evalsBySupplier.set(e.supplierId, list);
    }

    return {
      tieuChiCauHinh: config.tieuChiDanhGiaNcc,
      daCheGia: !showPriceDeviation,
      nhaCungCap: suppliers.map((s) => {
        const list = evalsBySupplier.get(s.id) ?? [];
        const latest = list[0] ?? null;
        const metrics = metricsBySupplier.get(s.id) ?? emptyMetrics();
        return {
          id: s.id,
          ma: s.code,
          ten: s.name,
          maSoThue: s.taxCode,
          soLanDanhGia: list.length,
          diemGanNhat: latest ? latest.averageScoreThousandths / 1000 : null,
          diemGanNhatPhanNghin: latest?.averageScoreThousandths ?? null,
          danhGiaGanNhatLuc: latest?.evaluatedAt ?? null,
          chiSo: showPriceDeviation ? metrics : { ...metrics, doLechGiaThapNhat: null },
        };
      }),
    };
  }

  /**
   * Chi tiết một nhà cung cấp: 5 chỉ số tự động, lịch sử đánh giá, lịch sử báo giá và đơn mua gần nhất.
   */
  @Get('nha-cung-cap/:supplierId/chi-so')
  async supplierDetail(
    @CurrentUser() me: UserContext,
    @Param('supplierId') supplierId: string,
    @Query('projectId') projectId?: string,
    @Query('tuNgay') fromStr?: string,
    @Query('denNgay') toStr?: string,
  ) {
    const filterProjectId = projectId && zUuid.safeParse(projectId).success ? projectId : null;
    if (!canViewSuppliers(me, filterProjectId)) {
      throw new ForbiddenException('Bạn không có quyền xem chỉ số nhà cung cấp.');
    }
    const supplier = await this.supplierOr404(supplierId);
    const scoped = this.prisma.forUser(me);
    if (filterProjectId) {
      const p = await scoped.project.findUnique({ where: { id: filterProjectId }, select: { id: true } });
      if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    }
    const dateRange = this.parseDateRange(fromStr, toStr);
    const showPrice = canSeeQuotationPrice(me, filterProjectId);
    const showPriceDeviation = this.canSeePriceMetrics(me, filterProjectId);

    const [metricsMap, evaluations, config, orders, quotations] = await Promise.all([
      this.computeMetricsForSuppliers(scoped, [supplier.id], filterProjectId, dateRange),
      this.visibleEvaluations(me, [supplier.id], filterProjectId),
      procurementConfig(this.prisma),
      scoped.purchaseOrder.findMany({
        where: {
          supplierId: supplier.id,
          ...(filterProjectId ? { projectId: filterProjectId } : {}),
        },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        take: 100,
        select: { id: true, projectId: true, number: true, date: true, expectedDate: true, status: true, total: true },
      }),
      scoped.quotation.findMany({
        where: {
          supplierId: supplier.id,
          isLatest: true,
          ...(filterProjectId ? { OR: [{ projectId: filterProjectId }, { lines: { some: { projectId: filterProjectId } } }] } : {}),
        },
        include: { request: { select: { id: true, number: true, date: true, status: true } } },
        orderBy: { receivedAt: 'desc' },
        take: 100,
      }),
    ]);

    const evalViews = await this.formatEvaluations(evaluations);
    const metrics = metricsMap.get(supplier.id) ?? emptyMetrics();
    const latest = evaluations[0] ?? null;

    return {
      nhaCungCap: { id: supplier.id, ma: supplier.code, ten: supplier.name, maSoThue: supplier.taxCode },
      tieuChiCauHinh: config.tieuChiDanhGiaNcc,
      daCheGia: !showPrice,
      diemGanNhat: latest ? latest.averageScoreThousandths / 1000 : null,
      diemGanNhatPhanNghin: latest?.averageScoreThousandths ?? null,
      soLanDanhGia: evaluations.length,
      chiSo: showPriceDeviation ? metrics : { ...metrics, doLechGiaThapNhat: null },
      danhGia: evalViews,
      lichSuDonMua: orders.map((o) => ({
        id: o.id,
        projectId: o.projectId,
        so: o.number,
        ngay: o.date,
        ngayGiaoDuKien: o.expectedDate,
        trangThai: o.status,
        tongTien: showPrice ? o.total : null,
      })),
      lichSuBaoGia: quotations.map((q) => ({
        id: q.id,
        yeuCauId: q.request.id,
        soYeuCau: q.request.number,
        ngayYeuCau: q.request.date,
        trangThaiYeuCau: q.request.status,
        phienBan: q.revision,
        trangThai: q.status,
        nhanLuc: q.receivedAt,
        thoiGianGiaoNgay: q.deliveryDays,
        soNgayNo: q.paymentDays,
        tongTien: showPrice ? q.total : null,
      })),
    };
  }

  /** Danh sách bản đánh giá của một nhà cung cấp. */
  @Get('nha-cung-cap/:supplierId/danh-gia')
  async listEvaluations(
    @CurrentUser() me: UserContext,
    @Param('supplierId') supplierId: string,
    @Query('projectId') projectId?: string,
  ) {
    const filterProjectId = projectId && zUuid.safeParse(projectId).success ? projectId : null;
    if (!canViewSuppliers(me, filterProjectId)) {
      throw new ForbiddenException('Bạn không có quyền xem đánh giá nhà cung cấp.');
    }
    const supplier = await this.supplierOr404(supplierId);
    const rows = await this.visibleEvaluations(me, [supplier.id], filterProjectId);
    return this.formatEvaluations(rows);
  }

  /**
   * Lập đánh giá nhà cung cấp (M9-10, docs/58 mục E.2, E.4):
   * - Theo kỳ (`THEO_KY`, mặc định quý hiện tại `YYYY-Q[1-4]`) hoặc theo đơn mua đã đóng (`THEO_DON_MUA`).
   * - Điểm từng tiêu chí nhập tay 1–5 theo cấu hình `muaSam.tieuChiDanhGiaNcc`.
   * - Quyền: `NCC_DANH_GIA` (ở dự án của đơn mua / dự án đánh giá, hoặc toàn công ty nếu đánh giá cấp công ty).
   */
  @Post('nha-cung-cap/:supplierId/danh-gia')
  async createEvaluation(@CurrentUser() me: UserContext, @Param('supplierId') supplierId: string, @Body() body: unknown) {
    const supplier = await this.supplierOr404(supplierId);
    const input = parseInput(EvaluationInput, body);
    const scoped = this.prisma.forUser(me);

    let projectId: string | null = input.projectId ?? null;
    let purchaseOrderId: string | null = null;
    let periodLabel: string | null = null;

    if (input.phamVi === 'THEO_DON_MUA') {
      if (!input.donMuaId) {
        throw new BadRequestException('Đánh giá theo đơn mua phải chỉ ra đơn mua đã đóng (donMuaId).');
      }
      const order = await scoped.purchaseOrder.findUnique({
        where: { id: input.donMuaId },
        select: { id: true, projectId: true, supplierId: true, status: true, number: true },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn mua.');
      if (order.supplierId !== supplier.id) {
        throw new BadRequestException('Đơn mua này không phải của nhà cung cấp đang đánh giá.');
      }
      if (order.status !== 'DA_DONG') {
        throw new BadRequestException(`Chỉ đánh giá theo đơn mua đã đóng (đơn ${order.number} đang ở trạng thái ${order.status}).`);
      }
      projectId = order.projectId;
      purchaseOrderId = order.id;
      requirePermission(me, 'NCC_DANH_GIA', projectId);
    } else {
      if (input.donMuaId) {
        throw new BadRequestException('Đánh giá theo kỳ không gắn mã đơn mua; hãy chọn phamVi = THEO_DON_MUA.');
      }
      if (projectId) {
        const proj = await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } });
        if (!proj) throw new NotFoundException('Không tìm thấy dự án.');
        requirePermission(me, 'NCC_DANH_GIA', projectId);
      } else {
        requirePermission(me, 'NCC_DANH_GIA', null);
      }
      periodLabel = input.ky || defaultQuarterLabel();
    }

    const config = await procurementConfig(this.prisma);
    const validated = validateEvaluationScores(config.tieuChiDanhGiaNcc, input.diem);
    if (validated.problems.length) {
      throw new BadRequestException({ message: 'Điểm đánh giá nhà cung cấp chưa hợp lệ.', chiTiet: validated.problems });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.supplierEvaluation.create({
        data: {
          supplierId: supplier.id,
          projectId,
          scope: input.phamVi,
          periodLabel,
          purchaseOrderId,
          scores: validated.scores as unknown as object,
          averageScoreThousandths: validated.averageScoreThousandths,
          comment: input.nhanXet || null,
          evaluatedById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'SupplierEvaluation',
        entityId: row.id,
        action: 'LAP',
        projectId,
        userId: me.userId,
        after: {
          nhaCungCapId: supplier.id,
          phamVi: input.phamVi,
          ky: periodLabel,
          donMuaId: purchaseOrderId,
          diemTrungBinhPhanNghin: validated.averageScoreThousandths,
        },
      });
      return row;
    });

    const [view] = await this.formatEvaluations([created]);
    return view;
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private canSeePriceMetrics(me: UserContext, projectId: string | null): boolean {
    if (projectId) {
      return can(me, 'KHO_XEM_GIA', projectId) || can(me, 'DON_MUA_XEM', projectId) || can(me, 'NCC_DANH_GIA', projectId);
    }
    return canAnywhere(me, 'KHO_XEM_GIA') || canAnywhere(me, 'DON_MUA_XEM') || canAnywhere(me, 'NCC_DANH_GIA');
  }

  private parseDateRange(fromStr?: string, toStr?: string): { from: Date | null; to: Date | null } {
    const from = fromStr ? parseInput(zDate, fromStr) : null;
    const to = toStr ? parseInput(zDate, toStr) : null;
    if (from && to && to < from) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
    return { from, to };
  }

  private async supplierOr404(id: string) {
    const partner = zUuid.safeParse(id).success
      ? await this.prisma.partner.findUnique({ where: { id }, select: { id: true, code: true, name: true, taxCode: true, roles: true } })
      : null;
    if (!partner || !partner.roles.includes('NHA_CUNG_CAP')) {
      throw new NotFoundException('Không tìm thấy nhà cung cấp.');
    }
    return partner;
  }

  private async visibleEvaluations(me: UserContext, supplierIds: readonly string[], filterProjectId: string | null) {
    if (!supplierIds.length) return [];
    const projects = visibleProjects(me);
    const scopeFilter =
      filterProjectId !== null
        ? { projectId: filterProjectId }
        : projects === 'ALL'
          ? {}
          : { OR: [{ projectId: null }, { projectId: { in: [...projects] } }] };
    return this.prisma.supplierEvaluation.findMany({
      where: { supplierId: { in: [...supplierIds] }, ...scopeFilter },
      orderBy: [{ evaluatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
  }

  private async formatEvaluations(
    rows: readonly {
      id: string;
      supplierId: string;
      projectId: string | null;
      scope: string;
      periodLabel: string | null;
      purchaseOrderId: string | null;
      scores: unknown;
      averageScoreThousandths: number;
      comment: string | null;
      evaluatedById: string;
      evaluatedAt: Date;
    }[],
  ) {
    if (!rows.length) return [];
    const userIds = [...new Set(rows.map((r) => r.evaluatedById))];
    const orderIds = [...new Set(rows.map((r) => r.purchaseOrderId).filter((v): v is string => Boolean(v)))];
    const [users, orders] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      orderIds.length
        ? this.prisma.purchaseOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } })
        : [],
    ]);
    const uMap = new Map(users.map((u) => [u.id, u.fullName]));
    const oMap = new Map(orders.map((o) => [o.id, o.number]));
    return rows.map((r) => ({
      id: r.id,
      nhaCungCapId: r.supplierId,
      projectId: r.projectId,
      phamVi: r.scope,
      ky: r.periodLabel,
      donMuaId: r.purchaseOrderId,
      soDonMua: r.purchaseOrderId ? (oMap.get(r.purchaseOrderId) ?? null) : null,
      diem: (Array.isArray(r.scores) ? r.scores : []) as CriterionScoreEntry[],
      diemTrungBinh: r.averageScoreThousandths / 1000,
      diemTrungBinhPhanNghin: r.averageScoreThousandths,
      nhanXet: r.comment,
      nguoiDanhGiaId: r.evaluatedById,
      nguoiDanhGia: uMap.get(r.evaluatedById) ?? null,
      danhGiaLuc: r.evaluatedAt,
    }));
  }

  /**
   * Tính 5 chỉ số tự động cho danh sách nhà cung cấp trong phạm vi dự án người xem thấy được (qua `scoped`).
   */
  private async computeMetricsForSuppliers(
    scoped: ScopedPrisma,
    supplierIds: readonly string[],
    filterProjectId: string | null,
    dateRange: { from: Date | null; to: Date | null },
  ): Promise<Map<string, SupplierAutoMetrics>> {
    const out = new Map<string, SupplierAutoMetrics>();
    if (!supplierIds.length) return out;
    const sIds = [...new Set(supplierIds)];
    const projectFilter = filterProjectId ? { projectId: filterProjectId } : {};
    const dateFilter = (field: string) => {
      if (!dateRange.from && !dateRange.to) return {};
      return {
        [field]: {
          ...(dateRange.from ? { gte: dateRange.from } : {}),
          ...(dateRange.to ? { lte: dateRange.to } : {}),
        },
      };
    };

    // 1. Dòng phiếu nhập đã ghi sổ gắn đơn mua (cho tỷ lệ giao đúng hạn).
    const receipts = await scoped.stockVoucher.findMany({
      where: {
        kind: 'PHIEU_NHAP',
        status: 'DA_GHI_SO',
        partnerId: { in: sIds },
        purchaseOrderId: { not: null },
        ...projectFilter,
        ...dateFilter('date'),
      },
      select: {
        id: true,
        partnerId: true,
        purchaseOrderId: true,
        date: true,
        lines: { where: { purchaseOrderLineId: { not: null } }, select: { id: true } },
      },
    });
    const orderIds = [...new Set(receipts.map((r) => r.purchaseOrderId).filter((v): v is string => Boolean(v)))];
    const orders = orderIds.length
      ? await scoped.purchaseOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, expectedDate: true } })
      : [];
    const expectedByOrder = new Map(orders.map((o) => [o.id, o.expectedDate]));

    // 2. Biên bản kiểm nhận (cho tỷ lệ không đạt).
    const inspections = await scoped.receiptInspection.findMany({
      where: {
        supplierId: { in: sIds },
        ...projectFilter,
        ...(dateRange.from || dateRange.to
          ? {
              inspectedAt: {
                ...(dateRange.from ? { gte: dateRange.from } : {}),
                ...(dateRange.to ? { lte: new Date(dateRange.to.getTime() + 86_400_000 - 1) } : {}),
              },
            }
          : {}),
      },
      select: {
        id: true,
        supplierId: true,
        lines: { select: { deliveredQuantity: true, rejectedQuantity: true } },
      },
    });

    // 3. Hóa đơn nhà cung cấp (cho tỷ lệ lệch đối chiếu ba chiều M9-4).
    const invoices = await scoped.supplierInvoice.findMany({
      where: {
        supplierId: { in: sIds },
        ...projectFilter,
        ...dateFilter('date'),
      },
      select: { supplierId: true, status: true, matchResult: true },
    });

    // 4 & 5. Báo giá bản mới nhất (số gửi, số trúng, độ lệch giá so với giá thấp nhất hợp lệ cùng yêu cầu).
    const quotations = await scoped.quotation.findMany({
      where: {
        supplierId: { in: sIds },
        isLatest: true,
        ...(filterProjectId ? { OR: [{ projectId: filterProjectId }, { lines: { some: { projectId: filterProjectId } } }] } : {}),
        ...(dateRange.from || dateRange.to
          ? {
              receivedAt: {
                ...(dateRange.from ? { gte: dateRange.from } : {}),
                ...(dateRange.to ? { lte: new Date(dateRange.to.getTime() + 86_400_000 - 1) } : {}),
              },
            }
          : {}),
      },
      select: {
        id: true,
        requestId: true,
        supplierId: true,
        status: true,
        lines: { select: { requestLineId: true, unitCost: true } },
      },
    });
    const requestIds = [...new Set(quotations.map((q) => q.requestId))];
    const [awardLines, allValidPeerLines, reqLines] = requestIds.length
      ? await Promise.all([
          scoped.quotationAwardLine.findMany({
            where: { quotationId: { in: quotations.map((q) => q.id) } },
            select: { quotationId: true },
          }),
          scoped.quotationLine.findMany({
            where: { quotation: { requestId: { in: requestIds }, isLatest: true, status: 'HOP_LE' } },
            select: { requestLineId: true, unitCost: true },
          }),
          scoped.quotationRequestLine.findMany({
            where: { requestId: { in: requestIds } },
            select: { id: true, quantity: true },
          }),
        ])
      : [[], [], []];

    const wonQuotationIds = new Set(awardLines.map((a) => a.quotationId));
    const reqQtyByLine = new Map(reqLines.map((rl) => [rl.id, scaled(rl.quantity)]));
    const minUnitCostByReqLine = new Map<string, bigint>();
    for (const pl of allValidPeerLines) {
      const prev = minUnitCostByReqLine.get(pl.requestLineId);
      if (prev === undefined || pl.unitCost < prev) minUnitCostByReqLine.set(pl.requestLineId, pl.unitCost);
    }

    // Nhóm dữ liệu theo từng nhà cung cấp.
    for (const sid of sIds) {
      const deliveryLines = receipts
        .filter((r) => r.partnerId === sid)
        .flatMap((r) => {
          const expected = r.purchaseOrderId ? (expectedByOrder.get(r.purchaseOrderId) ?? null) : null;
          return r.lines.map(() => ({ receiptDate: r.date, orderExpectedDate: expected }));
        });
      const inspectionLines = inspections
        .filter((i) => i.supplierId === sid)
        .flatMap((i) =>
          i.lines.map((l) => ({
            inspectionId: i.id,
            deliveredQuantity: scaled(l.deliveredQuantity),
            rejectedQuantity: scaled(l.rejectedQuantity),
          })),
        );
      const supplierInvoices = invoices
        .filter((inv) => inv.supplierId === sid)
        .map((inv) => ({
          status: inv.status,
          matched:
            inv.matchResult && typeof inv.matchResult === 'object' && 'khop' in (inv.matchResult as Record<string, unknown>)
              ? Boolean((inv.matchResult as { khop?: unknown }).khop)
              : null,
        }));
      const supplierQuotes = quotations.filter((q) => q.supplierId === sid);
      const quotationInputs = supplierQuotes.map((q) => ({
        requestId: q.requestId,
        status: q.status,
        won: wonQuotationIds.has(q.id),
      }));
      const priceLines = supplierQuotes
        .filter((q) => q.status === 'HOP_LE')
        .flatMap((q) =>
          q.lines
            .map((ql) => {
              const reqQty = reqQtyByLine.get(ql.requestLineId);
              const minCost = minUnitCostByReqLine.get(ql.requestLineId);
              if (reqQty === undefined || minCost === undefined) return null;
              return { requestQuantity: reqQty, supplierUnitCost: ql.unitCost, lowestValidUnitCost: minCost };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null),
        );

      out.set(
        sid,
        computeSupplierMetrics({
          deliveryLines,
          inspectionLines,
          invoices: supplierInvoices,
          quotations: quotationInputs,
          priceLines,
        }),
      );
    }
    return out;
  }
}

function emptyMetrics(): SupplierAutoMetrics {
  return computeSupplierMetrics({ deliveryLines: [], inspectionLines: [], invoices: [], quotations: [], priceLines: [] });
}
