// M9-3 (docs/45 mục 2, 3, 4): đơn mua theo đề xuất đã duyệt; duyệt đơn theo hạn mức (cấu hình); truy vết phiếu kho → đơn mua →
// đề xuất (bài kiểm thử 7).
// - Mua phải theo đề xuất: mỗi dòng đơn trỏ tới một dòng đề xuất ĐÃ DUYỆT của cùng dự án; tổng đặt mua của một dòng đề xuất
//   không vượt số được duyệt (kiểm tra lại trong giao dịch sau khi khóa dòng dự án).
// - Luồng: phòng vật tư lập (DON_MUA_LAP) → trình → người thuộc bậc duyệt của giá trị đơn duyệt hoặc trả lại (người lập không
//   tự duyệt) → thủ kho nhập theo đơn (đơn giá lấy từ đơn, thủ kho không thấy giá) → đóng đơn khi không giao nữa, hoặc hủy khi
//   chưa nhập gì.
// - Giá chỉ trả cho người có quyền DON_MUA_XEM. Thủ kho dùng danh sách "đơn mua chờ nhập" (chỉ số lượng).
// - Gợi ý giá lệch so với lần mua gần nhất: theo quy tắc, không gọi dịch vụ AI ngoài, không chặn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { cancelDocumentApproval, decideDocumentApproval, parseBranchDecision, startDocumentApproval } from '../approvals/module-link.js';
import { SELF_DECIDE_COMMENT } from '../approvals/approval-service.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { materialsById, stockWarehouse, voucherOr404 } from '../stock/stock-queries.js';
import { approvalTier, orderTotals, priceDeviationBp, PURCHASING_SETTING_KEY, purchasingConfigFrom } from './purchasing-calc.js';
import { purchaseOrderPriceFlags } from '../ai/price-anomaly.js';
import { orderOr404, progressByRequisitionLine, purchasingConfig, receivedByOrderLine, scaled, type OrderRow } from './purchasing-queries.js';
import { flaggedOrderIds, splitContext, splitWarningView } from './split-orders.js';

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);

const OrderInput = z.object({
  ngay: zDate,
  nhaCungCapId: zUuid,
  thueSuatPhanVan: zRateBp.nullable().optional(),
  dieuKhoanThanhToan: z.string().trim().max(1000).nullable().optional(),
  dieuKhoanGiaoHang: z.string().trim().max(1000).nullable().optional(),
  ngayGiaoDuKien: zDate.nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z
    // M12-6 (docs/48 mục 10): `giaoThang` = hàng giao thẳng công trình hoặc dịch vụ, không nhập kho (mặc định: nhập kho).
    .array(z.object({ dongDeXuatId: zUuid, soLuong: zPositiveQuantity, donGia: zMoney.refine((v) => v >= 0n, 'Đơn giá không được âm.'), giaoThang: z.boolean().optional(), ghiChu: z.string().trim().max(500).nullable().optional() }))
    .min(1, 'Đơn mua phải có ít nhất một dòng.')
    .max(300),
});
const NoteInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
const ConfigInput = z.object({
  bacDuyet: z.array(z.object({ denGiaTri: z.string().regex(/^\d+$/, 'Hạn mức phải là số nguyên đồng.').nullable(), vaiTro: z.array(z.string().min(1)).min(1) })).min(1).optional(),
  dungSaiNhanVuotPhanVan: z.number().int().min(0).max(10_000).optional(),
  nguongLechGiaPhanVan: z.number().int().min(0).max(100_000).optional(),
  dungSaiHoaDonSoLuongPhanVan: z.number().int().min(0).max(10_000).optional(),
  dungSaiHoaDonGiaPhanVan: z.number().int().min(0).max(10_000).optional(),
  // GY-0041b: cảnh báo chia nhỏ đơn mua.
  canhBaoChiaNho: z.boolean().optional(),
  chiaNhoSoNgay: z.number().int().min(1).max(366).optional(),
  chiaNhoMucTien: z.string().regex(/^[1-9]\d*$/, 'Mức tiền phải là số nguyên đồng lớn hơn 0.').nullable().optional(),
});

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
const TRACE_DEPTH = 3;
const TRACE_LIMIT = 20;

@Controller()
export class PurchaseOrdersController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình

  @Get('cau-hinh/mua-hang')
  config() {
    return purchasingConfig(this.prisma);
  }

  /** Hạn mức duyệt đơn mua, dung sai nhận hàng, ngưỡng gợi ý lệch giá, dung sai đối chiếu ba chiều (M9-4): cấu hình toàn công ty, chỉ quản trị sửa. */
  @Put('cau-hinh/mua-hang')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình mua hàng.');
    const input = parseInput(ConfigInput, body);
    if (input.bacDuyet && (input.bacDuyet.filter((t) => t.denGiaTri === null).length !== 1 || new Set(input.bacDuyet.map((t) => t.denGiaTri)).size !== input.bacDuyet.length)) {
      throw new BadRequestException('Bậc duyệt phải có đúng một bậc cuối không giới hạn (denGiaTri: null) và các hạn mức không trùng nhau.');
    }
    const value = purchasingConfigFrom({ ...(await purchasingConfig(this.prisma)), ...input });
    const saved = await this.prisma.appSetting.upsert({ where: { key: PURCHASING_SETTING_KEY }, create: { key: PURCHASING_SETTING_KEY, value: value as object }, update: { value: value as object } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: PURCHASING_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: saved });
    return value;
  }

  // ---------------------------------------------------------------- Danh sách nhà cung cấp (M9-6)

  /**
   * Danh sách nhà cung cấp để chọn khi lập đơn mua, ghi chi tiền: chỉ mã và tên của các đối tác có vai trò nhà cung cấp.
   * Danh mục đối tác chung (`/doi-tac`) chỉ trả đối tác đã gắn với dự án của người xem, nên người làm mua hàng ở một dự án không
   * chọn được nhà cung cấp mới qua đó. Cần một trong các quyền về đơn mua hoặc công nợ nhà cung cấp (ở bất kỳ dự án nào).
   */
  @Get('nha-cung-cap')
  async suppliers(@CurrentUser() me: UserContext) {
    if (!(['DON_MUA_LAP', 'DON_MUA_XEM', 'CONG_NO_NCC_XEM', 'BAO_GIA_LAP', 'BAO_GIA_CHON'] as const).some((p) => canAnywhere(me, p))) throw new ForbiddenException('Bạn không có quyền xem danh sách nhà cung cấp.');
    const rows = await this.prisma.partner.findMany({ where: { mergedIntoId: null, roles: { has: 'NHA_CUNG_CAP' } }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' }, take: 2000 });
    return rows.map((p) => ({ id: p.id, ma: p.code, ten: p.name }));
  }

  // ---------------------------------------------------------------- Đơn mua

  @Get('du-an/:projectId/don-mua')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DON_MUA_XEM', projectId);
    const statuses = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_DONG', 'HUY'] as const;
    const rows = await scoped.purchaseOrder.findMany({
      where: { projectId, ...(statuses.includes(status as (typeof statuses)[number]) ? { status: status as (typeof statuses)[number] } : {}) },
      orderBy: { seq: 'desc' },
      include: { _count: { select: { lines: true } } },
      take: 1000,
    });
    const suppliers = await this.supplierNames(rows.map((r) => r.supplierId));
    // GY-0041b: cờ đỏ ở danh sách để Phòng Tổng hợp, kế toán trưởng thấy cả đơn đội tự quyết (không qua người duyệt nào).
    const split = flaggedOrderIds(await splitContext(scoped, this.prisma, projectId), new Map(rows.map((r) => [r.id, r.createdById])));
    return rows.map((r) => ({ ...headerView(r, suppliers), soDong: r._count.lines, coChiaNho: split.has(r.id) }));
  }

  @Get('don-mua/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_XEM', order.projectId);
    return this.view(scoped, me, order);
  }

  @Post('du-an/:projectId/don-mua')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DON_MUA_LAP', projectId);
    const input = parseInput(OrderInput, body);
    await this.assertSupplier(input.nhaCungCapId);
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const prepared = await this.prepare(tx as unknown as ScopedPrisma, projectId, input, null);
      const seq = ((await tx.purchaseOrder.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const order = await tx.purchaseOrder.create({ data: { projectId, seq, number: `DM-${String(seq).padStart(4, '0')}`, ...prepared.header, createdById: me.userId, lines: { create: prepared.lines.map((l) => ({ ...l, projectId })) } } });
      await writeAudit(tx, { entityType: 'PurchaseOrder', entityId: order.id, action: 'LAP', projectId, userId: me.userId, after: { ...order, soDong: prepared.lines.length } });
      return order;
    });
    return this.view(scoped, me, await orderOr404(scoped, created.id));
  }

  @Put('don-mua/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_LAP', order.projectId);
    if (order.status !== 'NHAP') throw new ConflictException('Chỉ sửa được đơn mua còn nháp. Đơn đang chờ duyệt: người duyệt trả lại rồi mới sửa.');
    const input = parseInput(OrderInput, body);
    await this.assertSupplier(input.nhaCungCapId);
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${order.projectId}::uuid FOR UPDATE`;
      const prepared = await this.prepare(tx as unknown as ScopedPrisma, order.projectId, input, id);
      await tx.purchaseOrderLine.deleteMany({ where: { orderId: id } });
      const changed = await tx.purchaseOrder.updateMany({ where: { id, status: 'NHAP' }, data: prepared.header });
      if (changed.count !== 1) throw new ConflictException('Đơn mua vừa được người khác xử lý. Hãy tải lại.');
      await tx.purchaseOrderLine.createMany({ data: prepared.lines.map((l) => ({ ...l, projectId: order.projectId, orderId: id })) });
      await writeAudit(tx, { entityType: 'PurchaseOrder', entityId: id, action: 'SUA', projectId: order.projectId, userId: me.userId, before: { tong: order.total, soDong: order.lines.length }, after: { tong: prepared.header.total, soDong: prepared.lines.length } });
    });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  @Post('don-mua/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_LAP', order.projectId);
    // M14-2: trình vào bộ luồng duyệt chung trong cùng giao dịch (bậc theo tổng sau thuế — bảng hạn mức hoặc cấu hình mua hàng).
    await scoped.$transaction(async (tx) => {
      const info = await this.orderDocInfo(order);
      await this.transitionIn(tx, me, order, ['NHAP'], 'TRINH', { status: 'CHO_DUYET', submittedAt: new Date(), decidedById: null, decidedAt: null, decisionNote: null });
      const started = await startDocumentApproval(tx, this.prisma, me, 'DON_MUA', order.id, info);
      // M32-15 (docs/67 mục 11 điểm 3): bậc "đội tự quyết" — phiên kết thúc ngay ở DA_DUYET, đơn được ghi nhận ngay (người quyết định = người lập).
      if (started.phien.status === 'DA_DUYET') {
        await this.transitionIn(tx, me, { ...order, status: 'CHO_DUYET' }, ['CHO_DUYET'], 'TU_QUYET', { status: 'DA_DUYET', decidedById: order.createdById, decidedAt: new Date(), decisionNote: SELF_DECIDE_COMMENT });
      }
    });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  /**
   * Duyệt theo bộ luồng duyệt chung (M14-2): người giữ vai trò của cấp đang chờ (ở dự án này hoặc toàn công ty) hoặc người được ủy quyền,
   * không phải người lập, người trình. Đơn chỉ sang DA_DUYET khi phiên duyệt xong mọi cấp.
   */
  @Post('don-mua/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_XEM', order.projectId);
    const input = parseInput(NoteInput, body ?? {});
    this.assertStatus(order, ['CHO_DUYET']);
    await scoped.$transaction(async (tx) => {
      const info = await this.orderDocInfo(order);
      const result = await decideDocumentApproval(tx, this.prisma, me, 'DON_MUA', order.id, { decision: 'DUYET', comment: input.ghiChu || null, ...parseBranchDecision(body), legacy: { info, submittedById: order.createdById, submittedAt: order.submittedAt } });
      if (result.status === 'DA_DUYET') await this.transitionIn(tx, me, order, ['CHO_DUYET'], 'DUYET', { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.ghiChu || null });
    });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  /** Trả lại đơn đang chờ duyệt cho người lập sửa (về nháp), phải ghi lý do. */
  @Post('don-mua/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_XEM', order.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    this.assertStatus(order, ['CHO_DUYET']);
    await scoped.$transaction(async (tx) => {
      const info = await this.orderDocInfo(order);
      const result = await decideDocumentApproval(tx, this.prisma, me, 'DON_MUA', order.id, { decision: 'TRA_LAI', comment: lyDo, ...parseBranchDecision(body), legacy: { info, submittedById: order.createdById, submittedAt: order.submittedAt } });
      if (result.status === 'TRA_LAI') await this.transitionIn(tx, me, order, ['CHO_DUYET'], 'TRA_LAI', { status: 'NHAP', decidedById: me.userId, decidedAt: new Date(), decisionNote: lyDo });
    });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  /** Đóng đơn đã duyệt khi nhà cung cấp không giao nữa: phần chưa nhận trả về đề xuất để mua ở đơn khác. */
  @Post('don-mua/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_LAP', order.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await this.transition(scoped, me, order, ['DA_DUYET'], 'DONG', { status: 'DA_DONG', closedById: me.userId, closedAt: new Date(), closeReason: lyDo });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  /** Hủy đơn chưa nhập gì (đã có phiếu nhập ghi sổ thì đóng đơn, không hủy). */
  @Post('don-mua/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const order = await orderOr404(scoped, id);
    requirePermission(me, 'DON_MUA_LAP', order.projectId);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${id}::uuid FOR UPDATE`;
      const received = await receivedByOrderLine(tx as unknown as ScopedPrisma, order.lines.map((l) => l.id));
      if ([...received.values()].some((q) => q > 0n)) throw new ConflictException('Đơn đã có hàng nhập kho nên không hủy được. Hãy đóng đơn.');
      await this.transitionIn(tx, me, order, ['NHAP', 'CHO_DUYET', 'DA_DUYET'], 'HUY', { status: 'HUY', closedById: me.userId, closedAt: new Date(), closeReason: lyDo });
      await cancelDocumentApproval(tx, me, 'DON_MUA', order.id, lyDo);
    });
    return this.view(scoped, me, await orderOr404(scoped, id));
  }

  /** Cho thủ kho: các đơn mua đã duyệt của dự án còn hàng chưa nhận — chỉ số lượng, KHÔNG có giá. */
  @Get('kho/:id/don-mua-cho-nhap')
  async awaiting(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const warehouse = await stockWarehouse(scoped, me, id, 'KHO_NHAP_XUAT');
    if (!warehouse.projectId) return [];
    const orders = await scoped.purchaseOrder.findMany({ where: { projectId: warehouse.projectId, status: 'DA_DUYET' }, include: { lines: { orderBy: { sortOrder: 'asc' } } }, orderBy: { seq: 'asc' } });
    const received = await receivedByOrderLine(scoped, orders.flatMap((o) => o.lines.map((l) => l.id)));
    const materials = await materialsById(scoped, orders.flatMap((o) => o.lines.map((l) => l.materialId)));
    const suppliers = await this.supplierNames(orders.map((o) => o.supplierId));
    return orders
      .map((o) => ({
        id: o.id, so: o.number, ngay: o.date, nhaCungCapId: o.supplierId, nhaCungCap: suppliers.get(o.supplierId) ?? '', ngayGiaoDuKien: o.expectedDate,
        dong: o.lines.map((l) => {
          const ordered = scaled(l.quantity);
          const got = received.get(l.id) ?? 0n;
          return { dongDonMuaId: l.id, vatTuId: l.materialId, maVatTu: materials.get(l.materialId)?.code ?? '', tenVatTu: materials.get(l.materialId)?.name ?? '', donVi: materials.get(l.materialId)?.unit ?? '', soLuongDat: formatQuantity(ordered), daNhan: formatQuantity(got), conNhan: formatQuantity(ordered - got > 0n ? ordered - got : 0n) };
        }),
      }))
      .filter((o) => o.dong.some((d) => d.conNhan !== '0.0000'));
  }

  // ---------------------------------------------------------------- Truy vết (bài kiểm thử 7)

  /**
   * Truy vết một phiếu kho ngược về nguồn: với mỗi dòng — các phiếu nhập đã ghi sổ trước đó của cùng vật tư vào kho này (nếu dòng
   * ghi số lô thì chỉ lấy phiếu nhập cùng lô), kèm đơn mua và đề xuất gốc; vật tư đến bằng điều chuyển thì lần tiếp về kho đi.
   * Sổ kho tính giá bình quân, không gắn từng đơn vị hàng với một lần nhập, nên kết quả là CÁC NGUỒN CÓ THỂ, mới nhất trước.
   * Phiếu hoàn truy theo phiếu xuất gốc. Không có giá.
   */
  @Get('phieu-kho/:id/truy-vet')
  async trace(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    let voucher = await voucherOr404(scoped, id);
    requirePermission(me, 'KHO_XEM', voucher.projectId);
    const original = voucher;
    if (voucher.kind === 'PHIEU_HOAN' && voucher.sourceVoucherId) voucher = await voucherOr404(scoped, voucher.sourceVoucherId);
    const before = voucher.postedAt ?? new Date();
    const materials = await materialsById(scoped, voucher.lines.map((l) => l.materialId));
    const lines = [];
    for (const line of voucher.lines) {
      const m = materials.get(line.materialId);
      lines.push({
        dongId: line.id, vatTuId: line.materialId, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', soLuong: formatQuantity(scaled(line.quantity)), soLo: line.lotNumber,
        nguon: voucher.kind === 'PHIEU_NHAP' ? await this.receiptSources(scoped, [line.id]) : await this.sources(scoped, voucher.warehouseId, line.materialId, line.lotNumber, before, TRACE_DEPTH),
      });
    }
    return { phieuId: original.id, soPhieu: original.number, loai: original.kind, phieuXuatGoc: original.id === voucher.id ? null : { id: voucher.id, soPhieu: voucher.number }, dong: lines };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async sources(scoped: ScopedPrisma, warehouseId: string, materialId: string, lot: string | null, before: Date, depth: number): Promise<unknown[]> {
    const receipts = await scoped.stockVoucherLine.findMany({
      where: { materialId, ...(lot ? { lotNumber: lot } : {}), voucher: { warehouseId, kind: 'PHIEU_NHAP', status: 'DA_GHI_SO', postedAt: { lte: before } } },
      select: { id: true },
      orderBy: { voucher: { postedAt: 'desc' } },
      take: TRACE_LIMIT,
    });
    const result: unknown[] = await this.receiptSources(scoped, receipts.map((r) => r.id));
    if (depth <= 0) return result;
    const transfers = await scoped.stockVoucherLine.findMany({
      where: { materialId, voucher: { toWarehouseId: warehouseId, kind: 'DIEU_CHUYEN', status: 'DA_GHI_SO', postedAt: { lte: before } } },
      include: { voucher: { select: { id: true, number: true, date: true, warehouseId: true, postedAt: true } } },
      orderBy: { voucher: { postedAt: 'desc' } },
      take: TRACE_LIMIT,
    });
    for (const t of transfers) {
      result.push({
        loai: 'DIEU_CHUYEN', phieuDieuChuyen: { id: t.voucher.id, soPhieu: t.voucher.number, ngay: t.voucher.date, soLuong: formatQuantity(scaled(t.quantity)), tuKhoId: t.voucher.warehouseId },
        nguon: await this.sources(scoped, t.voucher.warehouseId, materialId, lot, t.voucher.postedAt ?? before, depth - 1),
      });
    }
    result.push(...(await this.foreignTransfers(scoped, warehouseId, materialId, before, new Set(transfers.map((t) => t.voucher.id)))));
    return result;
  }

  /**
   * GY-0043: phiếu điều chuyển từ kho người xem không được xem (kho công ty có projectId null, kho của dự án khác) bị lớp lọc phạm vi
   * loại đi, nên trước đây truy vết vật tư chuyển từ kho tổng về công trình báo "không tìm thấy phiếu nhập nguồn". Nay lấy bút toán
   * nhập của chính kho này (người xem đã thấy trên Sổ kho) và chỉ đọc số phiếu, ngày, số lượng của phiếu điều chuyển — giống Sổ kho
   * (src/stock/warehouses.controller.ts). Không lần tiếp vào kho đi, không trả kho đi, giá, đơn mua: không mở rộng phạm vi xem.
   */
  private async foreignTransfers(scoped: ScopedPrisma, warehouseId: string, materialId: string, before: Date, seen: Set<string>): Promise<unknown[]> {
    const entries = await scoped.stockEntry.findMany({
      where: { warehouseId, materialId, quantity: { gt: 0 }, createdAt: { lte: before } },
      select: { voucherId: true, quantity: true },
      orderBy: { seq: 'desc' },
      take: TRACE_LIMIT * 5,
    });
    const ids = [...new Set(entries.map((e) => e.voucherId))].filter((id) => !seen.has(id));
    if (!ids.length) return [];
    const vouchers = await this.prisma.stockVoucher.findMany({
      where: { id: { in: ids }, kind: 'DIEU_CHUYEN', toWarehouseId: warehouseId, status: 'DA_GHI_SO' },
      select: { id: true, number: true, date: true, postedAt: true },
      orderBy: { postedAt: 'desc' },
      take: TRACE_LIMIT,
    });
    return vouchers.map((v) => {
      const quantity = entries.filter((e) => e.voucherId === v.id).reduce((sum, e) => sum + scaled(e.quantity), 0n);
      return { loai: 'DIEU_CHUYEN', ngoaiPhamVi: true, phieuDieuChuyen: { id: v.id, soPhieu: v.number, ngay: v.date, soLuong: formatQuantity(quantity), tuKhoId: null }, nguon: [] };
    });
  }

  /** Phiếu nhập → dòng đơn mua → đơn mua → dòng đề xuất → đề xuất. */
  private async receiptSources(scoped: ScopedPrisma, receiptLineIds: string[]) {
    if (!receiptLineIds.length) return [];
    const receipts = await scoped.stockVoucherLine.findMany({ where: { id: { in: receiptLineIds } }, include: { voucher: { select: { id: true, number: true, date: true, postedAt: true, partnerId: true, documentRef: true } } } });
    receipts.sort((a, b) => (b.voucher.postedAt?.getTime() ?? 0) - (a.voucher.postedAt?.getTime() ?? 0));
    const orderLineIds = receipts.map((r) => r.purchaseOrderLineId).filter((v): v is string => Boolean(v));
    const orderLines = orderLineIds.length ? await scoped.purchaseOrderLine.findMany({ where: { id: { in: orderLineIds } }, include: { order: { select: { id: true, number: true, date: true, supplierId: true } } } }) : [];
    const requisitionLines = orderLines.length ? await scoped.materialRequisitionLine.findMany({ where: { id: { in: orderLines.map((l) => l.requisitionLineId) } }, include: { requisition: { select: { id: true, number: true, date: true, createdById: true, decidedById: true } } } }) : [];
    const suppliers = await this.supplierNames([...receipts.map((r) => r.voucher.partnerId), ...orderLines.map((l) => l.order.supplierId)].filter((v): v is string => Boolean(v)));
    return receipts.map((r) => {
      const orderLine = orderLines.find((l) => l.id === r.purchaseOrderLineId);
      const requisitionLine = orderLine ? requisitionLines.find((l) => l.id === orderLine.requisitionLineId) : undefined;
      return {
        loai: 'PHIEU_NHAP',
        phieuNhap: { id: r.voucher.id, soPhieu: r.voucher.number, ngay: r.voucher.date, soLuong: formatQuantity(scaled(r.quantity)), soLo: r.lotNumber, soChungTu: r.voucher.documentRef, nhaCungCap: r.voucher.partnerId ? (suppliers.get(r.voucher.partnerId) ?? null) : null },
        donMua: orderLine ? { id: orderLine.order.id, so: orderLine.order.number, ngay: orderLine.order.date, dongDonMuaId: orderLine.id, nhaCungCap: suppliers.get(orderLine.order.supplierId) ?? null } : null,
        deXuat: requisitionLine ? { id: requisitionLine.requisition.id, so: requisitionLine.requisition.number, ngay: requisitionLine.requisition.date, dongDeXuatId: requisitionLine.id, nguoiLapId: requisitionLine.requisition.createdById, nguoiDuyetId: requisitionLine.requisition.decidedById } : null,
      };
    });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async assertSupplier(partnerId: string): Promise<void> {
    const partner = await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { roles: true, mergedIntoId: true } });
    if (!partner || partner.mergedIntoId || !partner.roles.includes('NHA_CUNG_CAP')) throw new BadRequestException('Nhà cung cấp phải là đối tác có vai trò "nhà cung cấp" trong danh mục.');
  }

  /** Chỉ lấy tên đối tác (không lấy kèm dữ liệu dự án) để ghi trên đơn mua, phiếu. */
  private async supplierNames(ids: readonly string[]): Promise<Map<string, string>> {
    const rows = ids.length ? await this.prisma.partner.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } }) : [];
    return new Map(rows.map((p) => [p.id, p.name]));
  }

  private assertStatus(order: OrderRow, from: readonly OrderRow['status'][]): void {
    if (!from.includes(order.status)) throw new ConflictException(`Đơn mua đang ở trạng thái ${order.status} nên không thực hiện được thao tác này.`);
  }

  private transition(scoped: ScopedPrisma, me: UserContext, order: OrderRow, from: readonly OrderRow['status'][], action: string, data: Record<string, unknown>) {
    return scoped.$transaction((tx) => this.transitionIn(tx, me, order, from, action, data));
  }

  private async transitionIn(tx: Tx, me: UserContext, order: OrderRow, from: readonly OrderRow['status'][], action: string, data: Record<string, unknown>): Promise<void> {
    if (!from.includes(order.status)) throw new ConflictException(`Đơn mua đang ở trạng thái ${order.status} nên không thực hiện được thao tác này.`);
    const changed = await tx.purchaseOrder.updateMany({ where: { id: order.id, status: order.status }, data });
    if (changed.count !== 1) throw new ConflictException('Đơn mua vừa được người khác xử lý. Hãy tải lại.');
    await writeAudit(tx, { entityType: 'PurchaseOrder', entityId: order.id, action, projectId: order.projectId, userId: me.userId, before: { trangThai: order.status }, after: { trangThai: data.status, ghiChu: data.decisionNote ?? data.closeReason ?? null } });
  }

  /** Kiểm tra các dòng đơn theo đề xuất đã duyệt và tính tiền. Gọi trong giao dịch đã khóa dòng dự án. */
  private async prepare(db: ScopedPrisma, projectId: string, input: z.infer<typeof OrderInput>, orderId: string | null) {
    const ids = input.dong.map((d) => d.dongDeXuatId);
    const requisitionLines = new Map((await db.materialRequisitionLine.findMany({ where: { projectId, id: { in: ids } }, include: { requisition: { select: { status: true, number: true } } } })).map((l) => [l.id, l]));
    const progress = await progressByRequisitionLine(db, ids, orderId ?? undefined);
    const materials = await materialsById(db, [...requisitionLines.values()].map((l) => l.materialId));
    const problems: string[] = [];
    const used = new Map<string, bigint>();
    const lines = input.dong.map((d, i) => {
      const source = requisitionLines.get(d.dongDeXuatId);
      if (!source || source.requisition.status !== 'DA_DUYET') {
        problems.push(`Dòng ${i + 1}: phải chọn một dòng của đề xuất vật tư đã duyệt thuộc dự án này.`);
        return null;
      }
      const approved = scaled(source.approvedQuantity ?? source.quantity);
      const taken = (progress.committed.get(source.id) ?? 0n) + (used.get(source.id) ?? 0n);
      used.set(source.id, (used.get(source.id) ?? 0n) + d.soLuong);
      if (taken + d.soLuong > approved) {
        problems.push(`Dòng ${i + 1}: ${materials.get(source.materialId)?.name ?? 'vật tư'} của đề xuất ${source.requisition.number} được duyệt ${formatQuantity(approved)}, đã đặt mua ${formatQuantity(taken)}, chỉ còn mua được ${formatQuantity(approved - taken > 0n ? approved - taken : 0n)}.`);
      }
      return { materialId: source.materialId, quantityScaled: d.soLuong, unitCost: d.donGia, requisitionLineId: source.id, directDelivery: d.giaoThang ?? false, note: d.ghiChu || null, sortOrder: i };
    });
    if (problems.length) throw new BadRequestException({ message: 'Đơn mua chưa hợp lệ.', chiTiet: problems });
    const ok = lines.filter((l): l is NonNullable<typeof l> => l !== null);
    const vatRateBp = input.thueSuatPhanVan ?? null;
    const totals = orderTotals(ok.map((l) => ({ quantity: l.quantityScaled, unitCost: l.unitCost })), vatRateBp);
    return {
      header: {
        date: input.ngay, supplierId: input.nhaCungCapId, vatRateBp, subtotal: totals.subtotal, vatAmount: totals.vatAmount, total: totals.total,
        paymentTerms: input.dieuKhoanThanhToan || null, deliveryTerms: input.dieuKhoanGiaoHang || null, expectedDate: input.ngayGiaoDuKien ?? null, note: input.ghiChu || null,
      },
      lines: ok.map(({ quantityScaled, ...l }, i) => ({ ...l, quantity: formatQuantity(quantityScaled), lineTotal: totals.lineTotals[i] })),
    };
  }

  private async view(scoped: ScopedPrisma, me: UserContext, order: OrderRow) {
    const config = await purchasingConfig(this.prisma);
    const materials = await materialsById(scoped, order.lines.map((l) => l.materialId));
    const received = await receivedByOrderLine(scoped, order.lines.map((l) => l.id));
    const requisitionLines = new Map((await scoped.materialRequisitionLine.findMany({ where: { id: { in: order.lines.map((l) => l.requisitionLineId) } }, include: { requisition: { select: { id: true, number: true } } } })).map((l) => [l.id, l]));
    const suppliers = await this.supplierNames([order.supplierId]);
    const receipts = await scoped.stockVoucher.findMany({ where: { purchaseOrderId: order.id }, select: { id: true, number: true, status: true, date: true, warehouseId: true }, orderBy: { createdAt: 'asc' } });
    // M12-6b: biên bản giao nhận của các dòng hàng giao thẳng.
    const deliveries = await scoped.deliveryNote.findMany({ where: { purchaseOrderId: order.id }, select: { id: true, number: true, status: true, date: true }, orderBy: { createdAt: 'asc' } });
    // Lần mua gần nhất của từng vật tư ở đơn khác đã duyệt (trong các dự án người xem được thấy), để gợi ý giá lệch.
    const history = await scoped.purchaseOrderLine.findMany({
      where: { materialId: { in: order.lines.map((l) => l.materialId) }, orderId: { not: order.id }, order: { status: { in: ['DA_DUYET', 'DA_DONG'] }, date: { lte: order.date } } },
      select: { materialId: true, unitCost: true, projectId: true, order: { select: { number: true, date: true, seq: true } } },
      orderBy: [{ order: { date: 'desc' } }, { order: { seq: 'desc' } }],
    });
    const visibleHistory = history.filter((h) => can(me, 'DON_MUA_XEM', h.projectId));
    const tier = approvalTier(order.total, config);
    // AI-4 (docs/75): cờ đơn giá bất thường (so trung vị các lần mua trong cửa sổ cấu hình) — chỉ cảnh báo, không chặn.
    const priceFlags = await purchaseOrderPriceFlags(scoped, this.prisma, me, order);
    // GY-0041b: dấu hiệu chia nhỏ đơn để né hạn mức — chỉ cảnh báo, không chặn.
    const split = await splitContext(scoped, this.prisma, order.projectId);
    const splitSuppliers = split ? await this.supplierNames(split.orders.map((o) => o.supplierId)) : suppliers;
    return {
      ...headerView(order, suppliers),
      canhBaoChiaNho: splitWarningView(split, order.id, order.createdById, splitSuppliers),
      bacDuyet: { denGiaTri: tier.denGiaTri, vaiTro: tier.vaiTro },
      dong: order.lines.map((l) => {
        const m = materials.get(l.materialId);
        const ordered = scaled(l.quantity);
        const got = received.get(l.id) ?? 0n;
        const source = requisitionLines.get(l.requisitionLineId);
        const last = visibleHistory.find((h) => h.materialId === l.materialId);
        const deviation = last ? priceDeviationBp(l.unitCost, last.unitCost, config.nguongLechGiaPhanVan) : null;
        return {
          id: l.id, vatTuId: l.materialId, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', donVi: m?.unit ?? '',
          soLuong: formatQuantity(ordered), donGia: l.unitCost, thanhTien: l.lineTotal, giaoThang: l.directDelivery, daNhan: formatQuantity(got), conNhan: formatQuantity(ordered - got > 0n ? ordered - got : 0n),
          dongDeXuatId: l.requisitionLineId, deXuatId: source?.requisition.id ?? null, soDeXuat: source?.requisition.number ?? null, baoGiaId: l.quotationId, dongBaoGiaId: l.quotationLineId, ghiChu: l.note,
          goiYGia: deviation === null || !last ? null : { lechPhanVan: deviation, donGiaLanTruoc: last.unitCost, donMuaLanTruoc: last.order.number, ngayLanTruoc: last.order.date, noiDung: `Đơn giá ${deviation > 0 ? 'cao' : 'thấp'} hơn ${(Math.abs(deviation) / 100).toFixed(2).replace('.', ',')}% so với lần mua gần nhất (đơn ${last.order.number}). Gợi ý xem lại, không chặn.` },
          canhBaoGia: priceFlags.get(l.id) ?? null,
        };
      }),
      phieuNhap: receipts.map((r) => ({ id: r.id, soPhieu: r.number, trangThai: r.status, ngay: r.date, khoId: r.warehouseId })),
      bienBanGiaoNhan: deliveries.map((d) => ({ id: d.id, so: d.number, trangThai: d.status, ngay: d.date })),
    };
  }

  /** M14-2 & M9-9 (docs/58 mục E.3): thông tin đơn mua đưa cho bộ duyệt chung — loại trừ người chọn báo giá khỏi người duyệt đơn mua. */
  private async orderDocInfo(o: Omit<OrderRow, 'lines'>): Promise<DocInfo> {
    let excludedApproverIds: string[] | undefined;
    if (o.quotationAwardId) {
      const award = await this.prisma.quotationAward.findUnique({ where: { id: o.quotationAwardId }, select: { chosenById: true } });
      if (award?.chosenById) excludedApproverIds = [award.chosenById];
    }
    return { projectId: o.projectId, contractId: null, amount: o.total, days: null, creatorId: o.createdById, title: `Đơn mua ${o.number}`, ...(excludedApproverIds ? { excludedApproverIds } : {}) };
  }
}

function headerView(o: Omit<OrderRow, 'lines'>, suppliers: Map<string, string>) {
  return {
    id: o.id, projectId: o.projectId, so: o.number, trangThai: o.status, ngay: o.date, nhaCungCapId: o.supplierId, nhaCungCap: suppliers.get(o.supplierId) ?? '',
    thueSuatPhanVan: o.vatRateBp, tongTruocThue: o.subtotal, tienThue: o.vatAmount, tong: o.total,
    dieuKhoanThanhToan: o.paymentTerms, dieuKhoanGiaoHang: o.deliveryTerms, ngayGiaoDuKien: o.expectedDate, ghiChu: o.note,
    baoGiaId: o.quotationId, quyetDinhChonId: o.quotationAwardId,
    nguoiLapId: o.createdById, lapLuc: o.createdAt, trinhLuc: o.submittedAt, nguoiQuyetDinhId: o.decidedById, quyetDinhLuc: o.decidedAt, ghiChuQuyetDinh: o.decisionNote,
    nguoiDongId: o.closedById, dongLuc: o.closedAt, lyDoDong: o.closeReason,
  };
}
