// M9-4 (docs/45 mục 2, 3, 4; BUY-03): hóa đơn nhà cung cấp, đối chiếu ba chiều, chi tiền và công nợ nhà cung cấp.
// - Hóa đơn nhập theo MỘT đơn mua đã duyệt, mỗi dòng trỏ tới một dòng đơn mua. Lúc nhập, máy đối chiếu ba chiều (hóa đơn – đơn
//   mua – phiếu nhập đã ghi sổ): khớp trong dung sai cấu hình thì CHỜ DUYỆT trả; lệch thì GIỮ LẠI chờ xử lý (bài kiểm thử 3).
// - Chỉ hóa đơn khớp mới được duyệt trả (đối chiếu lại ngay lúc duyệt, sau khi khóa dòng đơn mua); người nhập không tự duyệt.
//   Chỉ hóa đơn đã được duyệt trả mới nhận phân bổ tiền chi. Đây là kiểm soát nội bộ theo đặc tả, không phải quy tắc pháp lý.
// - Hóa đơn bị giữ: hàng về thêm thì "đối chiếu lại"; hóa đơn sai thì hủy (có lý do) và nhập lại. Không sửa, không xóa.
// - Tiền chi cho nhà cung cấp: phần chưa phân bổ vào hóa đơn là tiền trả trước (tạm ứng nhà cung cấp) và phải ghi theo một đơn
//   mua đã duyệt — không có đường chi tiền mà không có đơn mua hoặc hóa đơn đã duyệt làm căn cứ.
// - Sổ này đứng riêng, cùng cách làm với sổ hóa đơn, thu chi của M5 (không sửa đè, hủy có lý do, phân bổ không vượt): sổ M5 ghi
//   theo HỢP ĐỒNG, còn mua vật tư đi theo ĐƠN MUA, không có hợp đồng trong hệ thống. Nối vào dự báo dòng tiền: chưa làm.
// - Quyền (mục 4): kế toán nhập hóa đơn, ghi chi (CONG_NO_NCC_SUA); kế toán trưởng duyệt trả (HOA_DON_NCC_DUYET_TRA); phòng vật
//   tư, giám đốc dự án, ban giám đốc xem (CONG_NO_NCC_XEM). Thủ kho, chỉ huy trưởng không xem được (có giá mua).
import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, projectsWith, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { cashflowConfig } from '../cashflow/debt-queries.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { awaitsDecisionOf } from '../approvals/approval-service.js';
import { activeRequestFor, BRANCH_DECISION_FIELDS, cancelDocumentApproval, decideDocumentApproval, parseBranchDecision, startDocumentApproval } from '../approvals/module-link.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { applyRate, formatQuantity, lineAmount, parseQuantity, sumMoney } from '../money/money.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { materialsById } from '../stock/stock-queries.js';
import { rentalValueFor } from '../machines/machine-rentals.controller.js';
import { invoiceMismatch } from '../machines/rental-calc.js';
import { explanationRequired, isHaulUnit } from '../mixing/haul-calc.js';
import { purchasingConfig, scaled } from './purchasing-queries.js';
import { supplierAllocationProblems, supplierDebt, type MatchResult } from './supplier-calc.js';
import { matchInvoice, paidByInvoice, partnerNames, supplierInvoiceOr404, supplierLedgers, supplierPaymentOr404, type SupplierInvoiceRow, type SupplierLedger, type SupplierPaymentRow } from './supplier-queries.js';

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);
const zNonNegative = zMoney.refine((v) => v >= 0n, 'Số tiền không được âm.');
const zPositive = zMoney.refine((v) => v > 0n, 'Số tiền phải lớn hơn 0.');
const zText = (max: number) => z.string().trim().max(max).nullable().optional();

const InvoiceInput = z.object({
  donMuaId: zUuid,
  so: z.string().trim().min(1, 'Phải ghi số hóa đơn.').max(50),
  kyHieu: z.string().trim().min(1, 'Phải ghi ký hiệu hóa đơn.').max(50),
  ngay: zDate,
  hanThanhToan: zDate.nullable().optional(),
  thueSuatPhanVan: zRateBp.nullable().optional(),
  tienThue: zNonNegative.optional(),
  ghiChu: zText(1000),
  /** M13-6 (docs/49 mục 4.7): hóa đơn thuê máy gắn hợp đồng thuê và kỳ thuê (để đối chiếu giá trị theo chấm công; chỉ cảnh báo). */
  thueMayId: zUuid.nullable().optional(),
  kyThueTu: zDate.nullable().optional(),
  kyThueDen: zDate.nullable().optional(),
  dong: z.array(z.object({ dongDonMuaId: zUuid, soLuong: zPositiveQuantity, donGia: zNonNegative })).min(1, 'Hóa đơn phải có ít nhất một dòng.').max(300),
});
const zAllocations = z.array(z.object({ hoaDonId: zUuid, soTien: zPositive })).max(200);
const PaymentInput = z.object({
  nhaCungCapId: zUuid,
  ngay: zDate,
  soTien: zPositive,
  chungTu: z.string().trim().min(1, 'Phải ghi số chứng từ chi.').max(200),
  donMuaId: zUuid.nullable().optional(),
  ghiChu: zText(1000),
  phanBo: zAllocations.optional(),
});
const AllocateInput = z.object({ phanBo: zAllocations });
/** M16-3 (docs/51 mục M16.4, EQP-04): giải trình khi số tiền hóa đơn thuê xe khác bảng kê chuyến xe. */
const ApproveInput = z.object({ giaiTrinh: z.string().trim().min(1).max(2000).nullable().optional(), ...BRANCH_DECISION_FIELDS }).strict();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
const INVOICE_STATUSES = ['GIU_LAI', 'CHO_DUYET', 'DA_DUYET', 'HUY'] as const;
const matchLines = (invoice: SupplierInvoiceRow) => invoice.lines.map((l) => ({ id: l.id, purchaseOrderLineId: l.purchaseOrderLineId, quantity: scaled(l.quantity), unitPrice: l.unitPrice }));
const issuesOf = (match: MatchResult) => match.dong.flatMap((d) => d.lech.map((x) => x.noiDung));

// Bản quét hóa đơn đính kèm vào hóa đơn nhà cung cấp.
registerAttachable('SupplierInvoice', 'CONG_NO_NCC_SUA', async (s, id) => (await s.supplierInvoice.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

const invoiceDocInfo = (i: { projectId: string; totalAmount: bigint; createdById: string | null; number: string }) => ({
  projectId: i.projectId, contractId: null, amount: i.totalAmount, days: null, creatorId: i.createdById, title: `Hóa đơn nhà cung cấp số ${i.number}`,
});

@Controller()
export class SupplierInvoicesController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Hóa đơn nhà cung cấp

  @Get('du-an/:projectId/hoa-don-nha-cung-cap')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('nhaCungCapId') supplierId?: string, @Query('donMuaId') orderId?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CONG_NO_NCC_XEM', projectId);
    const rows = await scoped.supplierInvoice.findMany({
      where: {
        projectId,
        ...(INVOICE_STATUSES.includes(status as (typeof INVOICE_STATUSES)[number]) ? { status: status as (typeof INVOICE_STATUSES)[number] } : {}),
        ...(supplierId && zUuid.safeParse(supplierId).success ? { supplierId } : {}),
        ...(orderId && zUuid.safeParse(orderId).success ? { purchaseOrderId: orderId } : {}),
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
    const names = await partnerNames(this.prisma, rows.map((r) => r.supplierId));
    const paid = await paidByInvoice(scoped, rows.map((r) => r.id));
    const orders = new Map((await scoped.purchaseOrder.findMany({ where: { id: { in: rows.map((r) => r.purchaseOrderId) } }, select: { id: true, number: true } })).map((o) => [o.id, o.number]));
    return rows.map((r) => headerView(r, names, orders, paid.get(r.id) ?? 0n));
  }

  @Get('hoa-don-nha-cung-cap/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const invoice = await supplierInvoiceOr404(scoped, id);
    // GY-0042b: người đang đến lượt duyệt theo bảng hạn mức xem được đúng hóa đơn này (không xem danh sách, công nợ, hóa đơn khác).
    if (!can(me, 'CONG_NO_NCC_XEM', invoice.projectId) && !(await this.awaitsMe(me, invoice))) requirePermission(me, 'CONG_NO_NCC_XEM', invoice.projectId);
    return this.view(scoped, invoice, me);
  }

  /** Nhập hóa đơn của nhà cung cấp theo một đơn mua. Máy đối chiếu ba chiều ngay: khớp thì chờ duyệt trả, lệch thì giữ lại. */
  @Post('du-an/:projectId/hoa-don-nha-cung-cap')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CONG_NO_NCC_SUA', projectId);
    const input = parseInput(InvoiceInput, body);
    const order = await scoped.purchaseOrder.findFirst({ where: { id: input.donMuaId, projectId }, include: { lines: true } });
    if (!order || (order.status !== 'DA_DUYET' && order.status !== 'DA_DONG')) throw new BadRequestException('Hóa đơn phải theo một đơn mua đã duyệt của dự án này.');
    const orderLines = new Map(order.lines.map((l) => [l.id, l]));
    const stray = input.dong.findIndex((d) => !orderLines.has(d.dongDonMuaId));
    if (stray !== -1) throw new BadRequestException(`Dòng ${stray + 1}: phải chọn một dòng của đơn mua ${order.number}.`);
    if (input.hanThanhToan && input.hanThanhToan < input.ngay) throw new BadRequestException('Hạn thanh toán không được trước ngày hóa đơn.');
    // M13-6: hợp đồng thuê máy cùng dự án, cùng đơn vị cho thuê; phải ghi kỳ thuê.
    if (input.thueMayId) {
      const rental = await scoped.machineRental.findFirst({ where: { id: input.thueMayId, projectId }, select: { supplierId: true } });
      if (!rental || rental.supplierId !== order.supplierId) throw new BadRequestException('Hợp đồng thuê máy phải của dự án này và cùng nhà cung cấp với đơn mua.');
      if (!input.kyThueTu || !input.kyThueDen || input.kyThueDen < input.kyThueTu) throw new BadRequestException('Hóa đơn thuê máy phải ghi kỳ thuê (từ ngày – đến ngày).');
    } else if (input.kyThueTu || input.kyThueDen) throw new BadRequestException('Kỳ thuê chỉ ghi khi hóa đơn gắn hợp đồng thuê máy.');
    const lineTotals = input.dong.map((d) => lineAmount(d.soLuong, d.donGia));
    const subtotal = sumMoney(lineTotals);
    const vatRateBp = input.thueSuatPhanVan ?? null;
    const vatAmount = input.tienThue ?? (vatRateBp === null ? 0n : applyRate(subtotal, vatRateBp));
    const config = await purchasingConfig(this.prisma);
    const created = await scoped.$transaction(async (tx) => {
      const db = tx as unknown as ScopedPrisma;
      // M15-3 (docs/51 mục M15.4, FIN-03): hóa đơn có ngày trong tháng đã khóa kỳ quản trị thì không nhập.
      await assertPeriodsOpen(tx, [input.ngay], 'nhập');
      // Khóa dòng nhà cung cấp (hai người cùng nhập một số hóa đơn phải xếp hàng) rồi dòng đơn mua (đối chiếu).
      await tx.$queryRaw`SELECT id FROM "Partner" WHERE id = ${order.supplierId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${order.id}::uuid FOR UPDATE`;
      // Trùng số hóa đơn của cùng nhà cung cấp (ở bất kỳ dự án nào) thì không nhận — tránh trả hai lần cho một hóa đơn.
      if (await this.prisma.supplierInvoice.count({ where: { supplierId: order.supplierId, series: input.kyHieu, number: input.so, status: { not: 'HUY' } } })) {
        throw new ConflictException(`Hóa đơn ký hiệu ${input.kyHieu} số ${input.so} của nhà cung cấp này đã được nhập.`);
      }
      const invoice = await tx.supplierInvoice.create({
        data: {
          projectId, purchaseOrderId: order.id, supplierId: order.supplierId, number: input.so, series: input.kyHieu, date: input.ngay, dueDate: input.hanThanhToan ?? null,
          vatRateBp, amountBeforeTax: subtotal, vatAmount, totalAmount: subtotal + vatAmount, status: 'GIU_LAI', note: input.ghiChu || null, createdById: me.userId,
          machineRentalId: input.thueMayId ?? null, rentalFrom: input.thueMayId ? input.kyThueTu! : null, rentalTo: input.thueMayId ? input.kyThueDen! : null,
          lines: { create: input.dong.map((d, i) => ({ projectId, purchaseOrderLineId: d.dongDonMuaId, materialId: orderLines.get(d.dongDonMuaId)!.materialId, quantity: formatQuantity(d.soLuong), unitPrice: d.donGia, lineTotal: lineTotals[i], sortOrder: i })) },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      const match = await matchInvoice(db, config, { id: invoice.id, purchaseOrderId: order.id, lines: matchLines(invoice) });
      const status = match.khop ? 'CHO_DUYET' : 'GIU_LAI';
      await tx.supplierInvoice.update({ where: { id: invoice.id }, data: { status, matchResult: match as object, matchedAt: new Date() } });
      if (status === 'CHO_DUYET') await startDocumentApproval(tx, this.prisma, me, 'HOA_DON_NCC_TRA', invoice.id, invoiceDocInfo(invoice), me.userId);
      await writeAudit(tx, { entityType: 'SupplierInvoice', entityId: invoice.id, action: 'NHAP', projectId, userId: me.userId, after: { so: invoice.number, kyHieu: invoice.series, donMua: order.number, tong: invoice.totalAmount, trangThai: status, lech: issuesOf(match) } });
      return invoice;
    });
    return this.view(scoped, await supplierInvoiceOr404(scoped, created.id), me);
  }

  /** Đối chiếu lại hóa đơn đang bị giữ hoặc đang chờ duyệt (ví dụ sau khi hàng về thêm, hoặc dung sai cấu hình vừa đổi). */
  @Post('hoa-don-nha-cung-cap/:id/doi-chieu-lai')
  async rematch(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const invoice = await supplierInvoiceOr404(scoped, id);
    requirePermission(me, 'CONG_NO_NCC_SUA', invoice.projectId);
    const config = await purchasingConfig(this.prisma);
    await scoped.$transaction((tx) => this.rematchIn(tx, me, invoice.id, config, null));
    return this.view(scoped, await supplierInvoiceOr404(scoped, id), me);
  }

  /**
   * Duyệt trả: chỉ khi hóa đơn khớp ba chiều TẠI LÚC DUYỆT (đối chiếu lại sau khi khóa dòng đơn mua). Lệch thì hóa đơn chuyển
   * sang giữ lại và trả lỗi kèm chi tiết. Người nhập hóa đơn không tự duyệt.
   * M14-2b: khớp thì ghi quyết định qua bộ luồng duyệt chung (người nhập hóa đơn là người trình); hóa đơn chỉ sang DA_DUYET khi phiên
   * duyệt xong mọi cấp — còn cấp sau thì hóa đơn giữ CHO_DUYET.
   */
  @Post('hoa-don-nha-cung-cap/:id/duyet-tra')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body?: unknown) {
    const scoped = this.prisma.forUser(me);
    const invoice = await supplierInvoiceOr404(scoped, id);
    // GY-0042b: bảng hạn mức giao cấp đang chờ cho vai trò khác (mẫu 368: Ban điều hành khu vực, Phòng Tổng hợp…) thì người đó duyệt được.
    if (!can(me, 'HOA_DON_NCC_DUYET_TRA', invoice.projectId) && !(await this.awaitsMe(me, invoice))) requirePermission(me, 'HOA_DON_NCC_DUYET_TRA', invoice.projectId);
    requireDifferentApprover(invoice.createdById, me.userId);
    const input = parseInput(ApproveInput, body ?? {});
    // M16-3 (EQP-04): hóa đơn thuê xe theo chuyến khác bảng kê (hoặc bảng kê chưa tính được tiền) → người duyệt phải ghi giải trình.
    // Kiểm soát nội bộ của đặc tả, không phải quy tắc pháp lý. Hợp đồng thuê theo giờ / ca / ngày / tháng giữ cách M13-6 (chỉ cảnh báo).
    const explanation = await this.haulExplanation(scoped, invoice, input.giaiTrinh ?? null);
    const config = await purchasingConfig(this.prisma);
    const info = invoiceDocInfo(invoice);
    const match = await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [invoice.date], 'duyệt trả'); // M15-3
      const result = await this.rematchIn(tx, me, invoice.id, config, me.userId, async () => (await decideDocumentApproval(tx, this.prisma, me, 'HOA_DON_NCC_TRA', invoice.id, { decision: 'DUYET', ...parseBranchDecision(body), legacy: { info, submittedById: invoice.createdById, submittedAt: invoice.createdAt } })).status === 'DA_DUYET');
      if (result.khop && explanation) {
        await tx.supplierInvoice.update({ where: { id: invoice.id }, data: { rentalExplanation: explanation.text } });
        await writeAudit(tx, { entityType: 'SupplierInvoice', entityId: invoice.id, action: 'GIAI_TRINH_BANG_KE', projectId: invoice.projectId, userId: me.userId, after: { giaiTrinh: explanation.text, truocThue: invoice.amountBeforeTax, giaTriBangKe: explanation.value } });
      }
      return result;
    });
    if (!match.khop) throw new ConflictException({ message: 'Hóa đơn lệch so với đơn mua hoặc phiếu nhập quá dung sai nên bị giữ lại, chưa duyệt trả được.', chiTiet: issuesOf(match) });
    return this.view(scoped, await supplierInvoiceOr404(scoped, id), me);
  }

  /** Hủy hóa đơn nhập sai hoặc nhà cung cấp xuất lại (phải ghi lý do). Hóa đơn đã có tiền phân bổ thì gỡ phân bổ trước. */
  @Post('hoa-don-nha-cung-cap/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const invoice = await supplierInvoiceOr404(scoped, id);
    requirePermission(me, 'CONG_NO_NCC_SUA', invoice.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [invoice.date], 'hủy'); // M15-3
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${invoice.projectId}::uuid FOR UPDATE`;
      if ((await paidByInvoice(tx as unknown as ScopedPrisma, [id])).get(id)) throw new ConflictException('Hóa đơn đã có tiền chi phân bổ vào. Hãy gỡ phân bổ của các lần chi trước khi hủy hóa đơn.');
      const changed = await tx.supplierInvoice.updateMany({ where: { id, status: { not: 'HUY' } }, data: { status: 'HUY', cancelledAt: new Date(), cancelReason: lyDo, cancelledById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Hóa đơn này đã hủy.');
      // M12-6: hủy hóa đơn đã duyệt trả → bút toán đảo phần hàng giao thẳng đã ghi vào sổ chi phí.
      await syncCostDocument(tx as unknown as ScopedPrisma, 'HOA_DON_NCC', id, me.userId);
      // M15-1 (docs/51 mục M15.4): hủy hóa đơn đã duyệt trả → bản ghi xuất kế toán CAN_HUY (đã xuất) hoặc DA_HUY.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'HOA_DON_NCC', id, me.userId);
      // M14-2b: hủy phiên duyệt trả đang dở (nếu có).
      await cancelDocumentApproval(tx, me, 'HOA_DON_NCC_TRA', id, lyDo);
      await writeAudit(tx, { entityType: 'SupplierInvoice', entityId: id, action: 'HUY', projectId: invoice.projectId, userId: me.userId, before: { trangThai: invoice.status }, after: { trangThai: 'HUY', lyDo } });
    });
    return this.view(scoped, await supplierInvoiceOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Chi tiền cho nhà cung cấp

  @Get('du-an/:projectId/chi-nha-cung-cap')
  async payments(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nhaCungCapId') supplierId?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CONG_NO_NCC_XEM', projectId);
    const rows = await scoped.supplierPayment.findMany({
      where: { projectId, ...(supplierId && zUuid.safeParse(supplierId).success ? { supplierId } : {}) },
      include: { allocations: { orderBy: { createdAt: 'asc' } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
    return this.paymentViews(scoped, rows);
  }

  @Get('chi-nha-cung-cap/:id')
  async payment(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await supplierPaymentOr404(scoped, id);
    requirePermission(me, 'CONG_NO_NCC_XEM', row.projectId);
    return (await this.paymentViews(scoped, [row]))[0];
  }

  /**
   * Ghi một lần chi cho nhà cung cấp, có thể phân bổ ngay vào các hóa đơn đã được duyệt trả. Phần chưa phân bổ là tiền trả
   * trước (tạm ứng nhà cung cấp) và phải ghi theo một đơn mua đã duyệt.
   */
  @Post('du-an/:projectId/chi-nha-cung-cap')
  async pay(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CONG_NO_NCC_SUA', projectId);
    const input = parseInput(PaymentInput, body);
    const partner = await this.prisma.partner.findUnique({ where: { id: input.nhaCungCapId }, select: { roles: true, mergedIntoId: true } });
    if (!partner || partner.mergedIntoId || !partner.roles.includes('NHA_CUNG_CAP')) throw new BadRequestException('Nhà cung cấp phải là đối tác có vai trò "nhà cung cấp" trong danh mục.');
    const orderId = input.donMuaId ?? null;
    if (orderId) {
      const order = await scoped.purchaseOrder.findFirst({ where: { id: orderId, projectId }, select: { supplierId: true, status: true } });
      if (!order || order.supplierId !== input.nhaCungCapId || (order.status !== 'DA_DUYET' && order.status !== 'DA_DONG')) throw new BadRequestException('Đơn mua làm căn cứ phải là đơn đã duyệt của đúng nhà cung cấp này trong dự án.');
    }
    const rows = (input.phanBo ?? []).map((a) => ({ invoiceId: a.hoaDonId, amount: a.soTien }));
    const created = await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [input.ngay], 'ghi'); // M15-3
      await this.lockAndCheck(tx, { projectId, supplierId: input.nhaCungCapId, purchaseOrderId: orderId, amount: input.soTien }, null, rows);
      const payment = await tx.supplierPayment.create({
        data: {
          projectId, supplierId: input.nhaCungCapId, purchaseOrderId: orderId, date: input.ngay, amount: input.soTien, documentRef: input.chungTu, note: input.ghiChu || null, createdById: me.userId,
          allocations: { create: rows.map((r) => ({ projectId, invoiceId: r.invoiceId, amount: r.amount, createdById: me.userId })) },
        },
      });
      // M15-1b (docs/51 mục M15.4): chi trả nhà cung cấp vào hộp thư đi kế toán trong cùng giao dịch.
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_NCC', payment.id, me.userId);
      await writeAudit(tx, { entityType: 'SupplierPayment', entityId: payment.id, action: 'GHI', projectId, userId: me.userId, after: { ...payment, phanBo: rows } });
      return payment;
    });
    return (await this.paymentViews(scoped, [await supplierPaymentOr404(scoped, created.id)]))[0];
  }

  /** Đặt lại toàn bộ phân bổ của một lần chi (ví dụ đưa tiền trả trước vào hóa đơn vừa được duyệt trả). */
  @Put('chi-nha-cung-cap/:id/phan-bo')
  async allocate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const payment = await supplierPaymentOr404(scoped, id);
    requirePermission(me, 'CONG_NO_NCC_SUA', payment.projectId);
    if (payment.cancelledAt) throw new ConflictException('Lần chi này đã hủy.');
    const rows = parseInput(AllocateInput, body).phanBo.map((a) => ({ invoiceId: a.hoaDonId, amount: a.soTien }));
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [payment.date], 'sửa phân bổ của'); // M15-3
      await this.lockAndCheck(tx, payment, id, rows);
      const before = payment.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount }));
      await tx.supplierPaymentAllocation.deleteMany({ where: { paymentId: id } });
      await tx.supplierPaymentAllocation.createMany({ data: rows.map((r) => ({ projectId: payment.projectId, paymentId: id, invoiceId: r.invoiceId, amount: r.amount, createdById: me.userId })) });
      // M15-1b: phân bổ đổi → nội dung chứng từ xuất đổi (chưa xuất: thay tại chỗ; đã xuất: bản cũ CAN_HUY, bản mới).
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_NCC', id, me.userId);
      await writeAudit(tx, { entityType: 'SupplierPayment', entityId: id, action: 'PHAN_BO', projectId: payment.projectId, userId: me.userId, before: { phanBo: before }, after: { phanBo: rows } });
    });
    return (await this.paymentViews(scoped, [await supplierPaymentOr404(scoped, id)]))[0];
  }

  /** Hủy lần chi nhập sai: gỡ phân bổ, giữ bản ghi và lý do. */
  @Post('chi-nha-cung-cap/:id/huy')
  async cancelPayment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const payment = await supplierPaymentOr404(scoped, id);
    requirePermission(me, 'CONG_NO_NCC_SUA', payment.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await assertPeriodsOpen(tx, [payment.date], 'hủy'); // M15-3
      const changed = await tx.supplierPayment.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelReason: lyDo, cancelledById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Lần chi này đã hủy.');
      await tx.supplierPaymentAllocation.deleteMany({ where: { paymentId: id } });
      await syncAccountingDocument(tx as unknown as ScopedPrisma, 'CHI_NCC', id, me.userId);
      await writeAudit(tx, { entityType: 'SupplierPayment', entityId: id, action: 'HUY', projectId: payment.projectId, userId: me.userId, before: { trangThai: 'HIEU_LUC', phanBo: payment.allocations.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount })) }, after: { trangThai: 'DA_HUY', lyDo } });
    });
    return (await this.paymentViews(scoped, [await supplierPaymentOr404(scoped, id)]))[0];
  }

  // ---------------------------------------------------------------- Công nợ nhà cung cấp

  /** Công nợ nhà cung cấp của một dự án: theo từng nhà cung cấp và tổng. */
  @Get('du-an/:projectId/cong-no-nha-cung-cap')
  async projectDebt(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'CONG_NO_NCC_XEM', projectId);
    return this.debtReport(scoped, [projectId]);
  }

  /** Công nợ nhà cung cấp gộp các dự án mà người xem có quyền xem công nợ nhà cung cấp. */
  @Get('cong-no-nha-cung-cap')
  async companyDebt(@CurrentUser() me: UserContext) {
    const scoped = this.prisma.forUser(me);
    const allowed = projectsWith(me, 'CONG_NO_NCC_XEM');
    const projectIds = allowed === 'ALL' ? (await scoped.project.findMany({ select: { id: true } })).map((p) => p.id) : [...allowed];
    return this.debtReport(scoped, projectIds);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /**
   * Khóa dòng đơn mua, đối chiếu lại và ghi trạng thái theo kết quả. `approverId` khác null: nếu khớp thì ghi ĐÃ DUYỆT trả.
   * Trả kết quả đối chiếu (không ném lỗi khi lệch, để trạng thái "giữ lại" được lưu).
   */
  /** `decide` (M14-2b): khi khớp và có người duyệt, ghi quyết định vào bộ luồng duyệt chung; trả false (còn cấp sau) thì hóa đơn giữ CHO_DUYET. */
  private async rematchIn(tx: Tx, me: UserContext, invoiceId: string, config: Awaited<ReturnType<typeof purchasingConfig>>, approverId: string | null, decide?: () => Promise<boolean>): Promise<MatchResult> {
    const db = tx as unknown as ScopedPrisma;
    const current = await supplierInvoiceOr404(db, invoiceId);
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${current.purchaseOrderId}::uuid FOR UPDATE`;
    const fresh = await supplierInvoiceOr404(db, invoiceId);
    if (fresh.status !== 'GIU_LAI' && fresh.status !== 'CHO_DUYET') throw new ConflictException(fresh.status === 'HUY' ? 'Hóa đơn này đã hủy.' : 'Hóa đơn này đã được duyệt trả.');
    const match = await matchInvoice(db, config, { id: fresh.id, purchaseOrderId: fresh.purchaseOrderId, lines: matchLines(fresh) });
    let status: 'GIU_LAI' | 'DA_DUYET' | 'CHO_DUYET' = !match.khop ? 'GIU_LAI' : approverId ? 'DA_DUYET' : 'CHO_DUYET';
    if (status === 'DA_DUYET' && decide && !(await decide())) status = 'CHO_DUYET';
    await tx.supplierInvoice.update({ where: { id: fresh.id }, data: { status, matchResult: match as object, matchedAt: new Date(), ...(status === 'DA_DUYET' ? { approvedById: approverId, approvedAt: new Date() } : {}) } });
    // GY-0042b: khớp thì vào luồng duyệt ngay để người ở cấp đầu thấy trong "Chờ tôi duyệt"; bị giữ lại thì hủy phiên dở, khớp lại thì trình lại từ đầu.
    if (status === 'CHO_DUYET' && !(await activeRequestFor(tx, 'HOA_DON_NCC_TRA', fresh.id))) await startDocumentApproval(tx, this.prisma, me, 'HOA_DON_NCC_TRA', fresh.id, invoiceDocInfo(fresh), fresh.createdById);
    if (status === 'GIU_LAI') await cancelDocumentApproval(tx, me, 'HOA_DON_NCC_TRA', fresh.id, 'Đối chiếu ba chiều thấy lệch, hóa đơn bị giữ lại');
    // M12-6 (docs/48 mục 4.5): duyệt trả → dòng hàng giao thẳng ghi vào sổ chi phí dự án trong cùng giao dịch.
    if (status === 'DA_DUYET') await syncCostDocument(db, 'HOA_DON_NCC', fresh.id, me.userId);
    // M15-1 (docs/51 mục M15.4): hóa đơn nhà cung cấp đã duyệt trả vào hộp thư đi kế toán trong cùng giao dịch.
    if (status === 'DA_DUYET') await syncAccountingDocument(db, 'HOA_DON_NCC', fresh.id, me.userId);
    await writeAudit(tx, { entityType: 'SupplierInvoice', entityId: fresh.id, action: status === 'DA_DUYET' ? 'DUYET_TRA' : 'DOI_CHIEU', projectId: fresh.projectId, userId: me.userId, before: { trangThai: fresh.status }, after: { trangThai: status, lech: issuesOf(match) } });
    return match;
  }

  /** M16-3: hóa đơn gắn hợp đồng thuê xe theo chuyến — trả giải trình phải lưu (null nếu không cần); thiếu giải trình khi lệch thì 400. */
  private async haulExplanation(scoped: ScopedPrisma, invoice: { machineRentalId: string | null; rentalFrom: Date | null; rentalTo: Date | null; amountBeforeTax: bigint }, text: string | null) {
    if (!invoice.machineRentalId || !invoice.rentalFrom || !invoice.rentalTo) return null;
    const rental = await scoped.machineRental.findUnique({ where: { id: invoice.machineRentalId } });
    if (!rental || !isHaulUnit(rental.unit)) return null;
    const value = await rentalValueFor(scoped, rental, invoice.rentalFrom, invoice.rentalTo);
    if (!explanationRequired(invoice.amountBeforeTax, value.giaTri)) return null;
    if (!text) {
      throw new BadRequestException(
        value.giaTri === null
          ? 'Hợp đồng thuê xe chưa có đơn giá nên chưa lập được bảng kê: phải ghi giải trình mới duyệt trả được.'
          : 'Số tiền hóa đơn trước thuế khác giá trị bảng kê chuyến xe của hợp đồng thuê xe: phải ghi giải trình mới duyệt trả được.',
      );
    }
    return { text, value: value.giaTri };
  }

  /** Khóa dòng dự án (hai người cùng phân bổ phải xếp hàng) rồi kiểm tra bộ phân bổ mới của một lần chi. */
  private async lockAndCheck(tx: Tx, payment: { projectId: string; supplierId: string; purchaseOrderId: string | null; amount: bigint }, paymentId: string | null, rows: { invoiceId: string; amount: bigint }[]): Promise<void> {
    const db = tx as unknown as ScopedPrisma;
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${payment.projectId}::uuid FOR UPDATE`;
    const invoices = rows.length ? await db.supplierInvoice.findMany({ where: { projectId: payment.projectId, id: { in: rows.map((r) => r.invoiceId) } }, select: { id: true, number: true, status: true, supplierId: true, totalAmount: true } }) : [];
    const problems = supplierAllocationProblems({
      paymentAmount: payment.amount, supplierId: payment.supplierId, proposed: rows,
      invoices: new Map(invoices.map((i) => [i.id, i])), allocatedOther: await paidByInvoice(db, invoices.map((i) => i.id), paymentId ?? undefined),
    });
    const allocated = rows.reduce((a, r) => a + r.amount, 0n);
    if (allocated < payment.amount && !payment.purchaseOrderId) problems.push('Phần tiền chưa phân bổ vào hóa đơn là tiền trả trước cho nhà cung cấp: phải ghi theo một đơn mua đã duyệt (donMuaId).');
    if (problems.length) throw new BadRequestException({ message: 'Lần chi chưa hợp lệ.', chiTiet: problems });
  }

  /** GY-0042b: hóa đơn khớp, đang chờ duyệt trả và đúng lượt của `me` theo luồng duyệt. */
  private async awaitsMe(me: UserContext, invoice: { id: string; status: string }): Promise<boolean> {
    return invoice.status === 'CHO_DUYET' && (await awaitsDecisionOf(this.prisma, me, 'HOA_DON_NCC_TRA', invoice.id)) === true;
  }

  private async view(scoped: ScopedPrisma, invoice: SupplierInvoiceRow, me: UserContext) {
    const names = await partnerNames(this.prisma, [invoice.supplierId]);
    const order = await scoped.purchaseOrder.findUnique({ where: { id: invoice.purchaseOrderId }, select: { id: true, number: true, vatRateBp: true } });
    const materials = await materialsById(scoped, invoice.lines.map((l) => l.materialId));
    const paid = (await paidByInvoice(scoped, [invoice.id])).get(invoice.id) ?? 0n;
    // Hóa đơn còn chờ xử lý: đối chiếu theo số liệu hiện tại. Hóa đơn đã duyệt hoặc đã hủy: giữ kết quả đã chụp lúc đó.
    const open = invoice.status === 'GIU_LAI' || invoice.status === 'CHO_DUYET';
    const match = open ? await matchInvoice(scoped, await purchasingConfig(this.prisma), { id: invoice.id, purchaseOrderId: invoice.purchaseOrderId, lines: matchLines(invoice) }) : (invoice.matchResult as MatchResult | null);
    const warnings: string[] = [];
    const expectedVat = invoice.vatRateBp === null ? 0n : applyRate(invoice.amountBeforeTax, invoice.vatRateBp);
    if (invoice.vatAmount !== expectedVat) warnings.push(`Tiền thuế trên hóa đơn (${invoice.vatAmount} đồng) khác số tính theo thuế suất (${expectedVat} đồng). Giữ số ghi trên hóa đơn; hãy kiểm tra lại.`);
    if (order && order.vatRateBp !== invoice.vatRateBp) warnings.push('Thuế suất trên hóa đơn khác thuế suất ghi trên đơn mua.');
    if (open && match && !match.khop && invoice.status === 'CHO_DUYET') warnings.push('Số liệu đã đổi sau lần đối chiếu trước: hiện hóa đơn không còn khớp, sẽ bị giữ lại khi duyệt.');
    // M13-6 (docs/49 mục 4.7): hóa đơn thuê máy — giá trị theo chấm công (áp mức tối thiểu) cạnh số tiền hóa đơn; lệch thì cảnh báo, không chặn.
    let rentalCheck: Record<string, unknown> | null = null;
    if (invoice.machineRentalId && invoice.rentalFrom && invoice.rentalTo) {
      const rental = await scoped.machineRental.findUnique({ where: { id: invoice.machineRentalId } });
      if (rental) {
        const value = await rentalValueFor(scoped, rental, invoice.rentalFrom, invoice.rentalTo);
        const haul = isHaulUnit(rental.unit);
        const mismatch = haul
          ? explanationRequired(invoice.amountBeforeTax, value.giaTri)
            ? value.giaTri === null
              ? 'Hợp đồng thuê xe chưa có đơn giá nên chưa lập được bảng kê. Duyệt trả phải ghi giải trình.'
              : `Số tiền hóa đơn trước thuế ${invoice.amountBeforeTax > value.giaTri ? 'cao hơn' : 'thấp hơn'} giá trị bảng kê chuyến xe ${String(invoice.amountBeforeTax > value.giaTri ? invoice.amountBeforeTax - value.giaTri : value.giaTri - invoice.amountBeforeTax).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đồng. Duyệt trả phải ghi giải trình.`
            : null
          : invoiceMismatch(invoice.amountBeforeTax, value.giaTri);
        const showValue = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
        if (mismatch) warnings.push(showValue || value.giaTri === null ? mismatch : haul ? 'Số tiền hóa đơn trước thuế khác giá trị bảng kê chuyến xe. Duyệt trả phải ghi giải trình.' : 'Số tiền hóa đơn trước thuế lệch giá trị theo chấm công của hợp đồng thuê máy. Chỉ cảnh báo, không chặn.');
        rentalCheck = {
          thueMayId: rental.id, kyThueTu: invoice.rentalFrom.toISOString().slice(0, 10), kyThueDen: invoice.rentalTo.toISOString().slice(0, 10), donViTinh: rental.unit,
          soLuongThucTe: formatQuantity(value.soLuongThucTe), soLuongTinhTien: formatQuantity(value.soLuongTinhTien), giaTriTheoChamCong: showValue ? value.giaTri : null, dienGiai: value.dienGiai, lech: mismatch !== null,
          canGiaiTrinh: haul && mismatch !== null, giaiTrinh: invoice.rentalExplanation, // M16-3
        };
      }
    }
    return {
      doiChieuThueMay: rentalCheck,
      ...headerView(invoice, names, new Map(order ? [[order.id, order.number]] : []), paid),
      canhBao: warnings,
      // GY-0042b: giao diện chỉ hiện nút duyệt khi đúng lượt; hóa đơn cũ chưa có phiên duyệt thì theo quyền duyệt trả như trước.
      choToiDuyet: invoice.status === 'CHO_DUYET' && ((await awaitsDecisionOf(this.prisma, me, 'HOA_DON_NCC_TRA', invoice.id)) ?? (invoice.createdById !== me.userId && can(me, 'HOA_DON_NCC_DUYET_TRA', invoice.projectId))),
      doiChieu: match,
      dong: invoice.lines.map((l) => {
        const m = materials.get(l.materialId);
        return { id: l.id, dongDonMuaId: l.purchaseOrderLineId, vatTuId: l.materialId, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', donVi: m?.unit ?? '', soLuong: formatQuantity(scaled(l.quantity)), donGia: l.unitPrice, thanhTien: l.lineTotal };
      }),
    };
  }

  private async paymentViews(scoped: ScopedPrisma, rows: SupplierPaymentRow[]) {
    const names = await partnerNames(this.prisma, rows.map((r) => r.supplierId));
    const invoiceIds = rows.flatMap((r) => r.allocations.map((a) => a.invoiceId));
    const invoices = new Map((invoiceIds.length ? await scoped.supplierInvoice.findMany({ where: { id: { in: invoiceIds } }, select: { id: true, number: true, series: true } }) : []).map((i) => [i.id, i]));
    return rows.map((p) => {
      const allocated = p.allocations.reduce((a, x) => a + x.amount, 0n);
      return {
        id: p.id, projectId: p.projectId, nhaCungCapId: p.supplierId, nhaCungCap: names.get(p.supplierId) ?? '', donMuaId: p.purchaseOrderId, ngay: p.date, soTien: p.amount, chungTu: p.documentRef, ghiChu: p.note,
        trangThai: p.cancelledAt ? 'DA_HUY' : 'HIEU_LUC', daPhanBo: allocated, traTruoc: p.cancelledAt ? 0n : p.amount - allocated,
        phanBo: p.allocations.map((a) => ({ hoaDonId: a.invoiceId, soHoaDon: invoices.get(a.invoiceId)?.number ?? '', kyHieu: invoices.get(a.invoiceId)?.series ?? '', soTien: a.amount })),
        nguoiLapId: p.createdById, lapLuc: p.createdAt, huyLuc: p.cancelledAt, lyDoHuy: p.cancelReason,
      };
    });
  }

  private async debtReport(scoped: ScopedPrisma, projectIds: string[]) {
    const config = await cashflowConfig(this.prisma);
    const now = today();
    const ledgers = [...(await supplierLedgers(scoped, projectIds)).values()];
    const names = await partnerNames(this.prisma, ledgers.map((l) => l.supplierId));
    const debtOf = (l: Pick<SupplierLedger, 'receivedValue' | 'invoices' | 'paid' | 'allocated'>) => supplierDebt({ receivedValue: l.receivedValue, invoices: l.invoices, paid: l.paid, allocated: l.allocated, today: now, agingEdges: config.tuoiNoMocNgay });
    const sum = (pick: (l: SupplierLedger) => bigint) => ledgers.reduce((a, l) => a + pick(l), 0n);
    return {
      ngayXet: now,
      mocTuoiNoNgay: config.tuoiNoMocNgay,
      nhaCungCap: ledgers
        .map((l) => ({ nhaCungCapId: l.supplierId, nhaCungCap: names.get(l.supplierId) ?? '', soDuAn: l.projectIds.size, giaTriDonMua: l.orderedTotal, ...debtOf(l) }))
        .sort((a, b) => (a.conPhaiTra === b.conPhaiTra ? a.nhaCungCap.localeCompare(b.nhaCungCap) : a.conPhaiTra > b.conPhaiTra ? -1 : 1)),
      tong: { giaTriDonMua: sum((l) => l.orderedTotal), ...debtOf({ receivedValue: sum((l) => l.receivedValue), invoices: ledgers.flatMap((l) => l.invoices), paid: sum((l) => l.paid), allocated: sum((l) => l.allocated) }) },
    };
  }
}

function headerView(i: Omit<SupplierInvoiceRow, 'lines'>, names: Map<string, string>, orders: Map<string, string>, paid: bigint) {
  return {
    id: i.id, projectId: i.projectId, donMuaId: i.purchaseOrderId, soDonMua: orders.get(i.purchaseOrderId) ?? '', nhaCungCapId: i.supplierId, nhaCungCap: names.get(i.supplierId) ?? '',
    so: i.number, kyHieu: i.series, ngay: i.date, hanThanhToan: i.dueDate, thueSuatPhanVan: i.vatRateBp, truocThue: i.amountBeforeTax, tienThue: i.vatAmount, tong: i.totalAmount,
    trangThai: i.status, daTra: paid, conPhaiTra: i.status === 'HUY' ? 0n : i.totalAmount - paid, ghiChu: i.note,
    thueMayId: i.machineRentalId, kyThueTu: i.rentalFrom, kyThueDen: i.rentalTo, // M13-6
    nguoiLapId: i.createdById, lapLuc: i.createdAt, doiChieuLuc: i.matchedAt, nguoiDuyetId: i.approvedById, duyetLuc: i.approvedAt, huyLuc: i.cancelledAt, lyDoHuy: i.cancelReason,
  };
}
