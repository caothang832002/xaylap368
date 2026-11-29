// M9-1 (docs/45 mục 2, 3, 4): phiếu kho — nhập, xuất, hoàn, điều chuyển, kiểm kê, điều chỉnh — và ghi sổ.
// - Phiếu lập ở trạng thái nháp (sửa, xóa được); GHI SỔ rồi thì không sửa, không xóa: sai thì lập phiếu điều chỉnh.
// - Ghi sổ: khóa dòng kho (hai người cùng xuất phải xếp hàng), tính lại số dư trong giao dịch, tồn không âm (buildPosting).
// - Phiếu kiểm kê, điều chỉnh làm thay đổi sổ theo số do thủ kho tự ghi, nên phải do NGƯỜI KHÁC có quyền
//   KHO_DIEU_CHINH_DUYET ghi sổ (IAM-02, chống thất thoát). Các phiếu khác: người có quyền KHO_NHAP_XUAT ghi sổ.
// - Đơn giá: chỉ người có quyền KHO_XEM_GIA ghi và xem được. Thủ kho lập phiếu nhập không có giá; người có quyền ghi giá
//   (từ việc M9-3: lấy từ đơn mua) rồi mới ghi sổ được.
// - M9-2 (docs/45 mục 3): phiếu xuất có dòng gắn dòng BOQ được đối chiếu định mức lúc ghi sổ — vượt mức 1 thì cảnh báo (vẫn ghi
//   sổ, lưu mức vượt trên dòng), vượt mức 2 thì phải có người có quyền KHO_VUOT_DINH_MUC_DUYET duyệt trước (người lập phải ghi
//   giải trình ở ô lý do; người lập không tự duyệt).
// - M9-3: phiếu nhập theo đơn mua (donMuaId) — mỗi dòng theo một dòng của đơn đã duyệt; vật tư, nhà cung cấp, ĐƠN GIÁ lấy từ đơn
//   mua nên thủ kho không cần và không thấy giá; lũy kế nhận không vượt số đặt cộng dung sai cấu hình (kiểm lúc ghi sổ).
// - M9-4: phiếu xuất cho thầu phụ (cấp hộ) ghi sổ xong thì sinh khoản khấu trừ ở kỳ thanh toán nháp của hợp đồng giao thầu.
// - Điều chuyển một bước: người lập phải có quyền nhập xuất ở cả kho đi và kho nhận.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { recordFuelFromVoucher } from '../machines/machine-service.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { syncDraftPeriodsOfSubcontract } from '../payments/supplied-deductions.js';
import { syncCostDocument } from '../cost/cost-posting.js';
import { syncAccountingDocument } from '../accounting/accounting-outbox.js';
import { assertPeriodsOpen } from '../accounting/management-period.js';
import { purchasingConfig, receiptProblems } from '../purchasing/purchasing-queries.js';
import { normCheck, type NormCheckResult } from './norm-queries.js';
import { buildPosting, type PostingLine, type VoucherKind } from './stock-calc.js';
import { canSeeStockPrice, loadBalances, loadVoucher, materialsById, scaled, stockWarehouse, voucherHeaderView, voucherOr404, voucherView, type WarehouseRow } from './stock-queries.js';

const KINDS = ['PHIEU_NHAP', 'PHIEU_XUAT', 'PHIEU_HOAN', 'DIEU_CHUYEN', 'KIEM_KE', 'DIEU_CHINH'] as const;
/** Tiền tố số phiếu theo loại (đánh số riêng từng kho, từng loại; số đã cấp không dùng lại). */
export const NUMBER_PREFIX: Record<VoucherKind, string> = { PHIEU_NHAP: 'PN', PHIEU_XUAT: 'PX', PHIEU_HOAN: 'PH', DIEU_CHUYEN: 'DC', KIEM_KE: 'KK', DIEU_CHINH: 'DCH' };
/** Loại phiếu phải do người khác duyệt ghi sổ. */
const NEEDS_APPROVAL: readonly VoucherKind[] = ['KIEM_KE', 'DIEU_CHINH'];

const zQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^-?\d+([.,]\d{1,4})?$/.test(v), 'Số lượng phải là số, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);
const zUnitCost = zMoney.refine((v) => v >= 0n, 'Đơn giá không được âm.');

const LineInput = z.object({
  id: zUuid.optional(),
  vatTuId: zUuid.optional(),
  soLuong: zQuantity,
  soLuongChungTu: zQuantity.nullable().optional(),
  donGia: zUnitCost.nullable().optional(),
  soLo: z.string().trim().max(100).nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  dongGocId: zUuid.nullable().optional(),
  dongDonMuaId: zUuid.nullable().optional(),
  /** M13-5 (docs/49 mục 4.6): phụ tùng xuất cho lệnh sửa chữa, bảo dưỡng của máy (chỉ phiếu xuất đối tượng MAY_THI_CONG). */
  lenhSuaChuaId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});
const VoucherInput = z.object({
  loai: z.enum(KINDS),
  ngay: zDate,
  khoNhanId: zUuid.nullable().optional(),
  nhaCungCapId: zUuid.nullable().optional(),
  donMuaId: zUuid.nullable().optional(),
  soChungTu: z.string().trim().max(200).nullable().optional(),
  doiTuongXuat: z.enum(['HANG_MUC', 'TO_DOI', 'THAU_PHU', 'MAY_THI_CONG']).nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  toDoi: z.string().trim().max(200).nullable().optional(),
  /** M13-1 (docs/49 mục 10): tổ đội trong danh mục (tùy chọn); có thì tên tổ lấy theo danh mục khi không ghi `toDoi`. */
  toDoiId: zUuid.nullable().optional(),
  /** M13-5 (docs/49 mục 4.5): máy nhận nhiên liệu, phụ tùng (đối tượng MAY_THI_CONG). */
  mayId: zUuid.nullable().optional(),
  hopDongThauPhuId: zUuid.nullable().optional(),
  phieuGocId: zUuid.nullable().optional(),
  lyDo: z.string().trim().max(1000).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(LineInput).min(1, 'Phiếu phải có ít nhất một dòng.').max(500),
});
const UpdateInput = VoucherInput.omit({ loai: true });
const OverNormInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional() });
const PriceInput = z.object({ dong: z.array(z.object({ id: zUuid, donGia: zUnitCost.nullable() })).min(1) });

type VoucherBody = z.infer<typeof UpdateInput> & { loai: VoucherKind };
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type ExistingLine = { id: string; materialId: string; unitCost: bigint | null };

interface Prepared {
  header: { date: Date; toWarehouseId: string | null; partnerId: string | null; documentRef: string | null; issueTarget: 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU' | 'MAY_THI_CONG' | null; wbsNodeId: string | null; crewName: string | null; crewId: string | null; machineId: string | null; subcontractId: string | null; sourceVoucherId: string | null; purchaseOrderId: string | null; reason: string | null; note: string | null };
  lines: { materialId: string; quantity: string; documentQuantity: string | null; unitCost: bigint | null; lotNumber: string | null; boqLineKey: string | null; sourceLineId: string | null; purchaseOrderLineId: string | null; workOrderId: string | null; note: string | null; sortOrder: number }[];
}

// Ảnh phiếu cân, biên bản giao nhận, chứng chỉ chất lượng của lô hàng đính vào phiếu kho (kho công trình).
registerAttachable('StockVoucher', 'KHO_NHAP_XUAT', async (s, id) => (await s.stockVoucher.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

@Controller()
export class StockVouchersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('kho/:id/phieu')
  async list(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('loai') kind?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await stockWarehouse(scoped, me, id, 'KHO_XEM');
    const rows = await scoped.stockVoucher.findMany({
      where: {
        OR: [{ warehouseId: id }, { toWarehouseId: id }],
        ...((KINDS as readonly string[]).includes(kind ?? '') ? { kind: kind as VoucherKind } : {}),
        ...(status === 'NHAP' || status === 'DA_GHI_SO' ? { status } : {}),
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      include: { _count: { select: { lines: true } } },
      take: 1000,
    });
    return rows.map((v) => ({ ...voucherHeaderView(v), soDong: v._count.lines }));
  }

  @Get('phieu-kho/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    requirePermission(me, 'KHO_XEM', voucher.projectId);
    return this.result(scoped, me, id);
  }

  @Post('kho/:id/phieu')
  async create(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const warehouse = await stockWarehouse(scoped, me, id, 'KHO_NHAP_XUAT');
    if (!warehouse.active) throw new ConflictException('Kho đã ngừng dùng, không lập phiếu mới được.');
    const input = parseInput(VoucherInput, body);
    const prepared = await this.prepare(scoped, me, warehouse, input, []);
    const created = await scoped.$transaction(async (tx) => {
      // Khóa dòng kho để hai người lập cùng lúc không trùng số phiếu.
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id = ${warehouse.id}::uuid FOR UPDATE`;
      const last = await tx.stockVoucher.aggregate({ where: { warehouseId: warehouse.id, kind: input.loai }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const voucher = await tx.stockVoucher.create({
        data: {
          projectId: warehouse.projectId, warehouseId: warehouse.id, kind: input.loai, seq, number: `${NUMBER_PREFIX[input.loai]}-${warehouse.code}-${String(seq).padStart(4, '0')}`,
          ...prepared.header, createdById: me.userId,
          lines: { create: prepared.lines.map((l) => ({ ...l, projectId: warehouse.projectId })) },
        },
      });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: voucher.id, action: 'LAP', projectId: warehouse.projectId, userId: me.userId, after: { ...voucher, soDong: prepared.lines.length } });
      return voucher;
    });
    return this.result(scoped, me, created.id);
  }

  /** Sửa phiếu nháp: thay toàn bộ phần đầu và các dòng. Dòng gửi kèm `id` cũ thì giữ đơn giá đã ghi nếu người sửa không có quyền xem giá. */
  @Put('phieu-kho/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    const warehouse = await stockWarehouse(scoped, me, voucher.warehouseId, 'KHO_NHAP_XUAT');
    assertDraft(voucher);
    const input = parseInput(UpdateInput, body);
    const prepared = await this.prepare(scoped, me, warehouse, { ...input, loai: voucher.kind }, voucher.lines);
    await scoped.$transaction(async (tx) => {
      await tx.stockVoucherLine.deleteMany({ where: { voucherId: id } });
      await tx.stockVoucher.update({ where: { id }, data: { ...prepared.header, overNormApprovedById: null, overNormApprovedAt: null, overNormNote: null, lines: { create: prepared.lines.map((l) => ({ ...l, projectId: warehouse.projectId })) } } });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'SUA', projectId: voucher.projectId, userId: me.userId, before: { ngay: voucher.date, soDong: voucher.lines.length }, after: { ngay: prepared.header.date, soDong: prepared.lines.length } });
    });
    return this.result(scoped, me, id);
  }

  /** Ghi đơn giá cho dòng của phiếu nháp (phòng vật tư, kế toán ghi giá cho phiếu nhập thủ kho lập). */
  @Put('phieu-kho/:id/gia')
  async setPrices(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    requirePermission(me, 'KHO_XEM_GIA', voucher.projectId);
    assertDraft(voucher);
    if (voucher.kind === 'PHIEU_XUAT' || voucher.kind === 'DIEU_CHUYEN' || voucher.kind === 'PHIEU_HOAN') throw new BadRequestException('Phiếu xuất, hoàn, điều chuyển tính theo giá trên sổ, không ghi đơn giá.');
    if (voucher.purchaseOrderId) throw new BadRequestException('Phiếu nhập theo đơn mua lấy đơn giá của đơn mua, không ghi đơn giá riêng.');
    const input = parseInput(PriceInput, body);
    const ids = new Set(voucher.lines.map((l) => l.id));
    if (input.dong.some((d) => !ids.has(d.id))) throw new BadRequestException('Có dòng không thuộc phiếu này.');
    await scoped.$transaction(async (tx) => {
      for (const d of input.dong) await tx.stockVoucherLine.update({ where: { id: d.id }, data: { unitCost: d.donGia } });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'GHI_GIA', projectId: voucher.projectId, userId: me.userId, after: { dong: input.dong } });
    });
    return this.result(scoped, me, id);
  }

  @Delete('phieu-kho/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    requirePermission(me, 'KHO_NHAP_XUAT', voucher.projectId);
    assertDraft(voucher);
    await scoped.$transaction(async (tx) => {
      await tx.stockVoucher.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'XOA_NHAP', projectId: voucher.projectId, userId: me.userId, before: { soPhieu: voucher.number, loai: voucher.kind, soDong: voucher.lines.length } });
    });
    return { daXoa: true };
  }

  /** Ghi sổ: sinh bút toán sổ kho. Sau bước này phiếu không sửa, không xóa được. */
  @Post('phieu-kho/:id/ghi-so')
  async post(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    const warehouse = await stockWarehouse(scoped, me, voucher.warehouseId, 'KHO_XEM');
    if (NEEDS_APPROVAL.includes(voucher.kind)) {
      requirePermission(me, 'KHO_DIEU_CHINH_DUYET', voucher.projectId);
      requireDifferentApprover(voucher.createdById, me.userId);
    } else {
      requirePermission(me, 'KHO_NHAP_XUAT', voucher.projectId);
    }
    const target = voucher.toWarehouseId ? await stockWarehouse(scoped, me, voucher.toWarehouseId, 'KHO_NHAP_XUAT') : null;
    const config = await purchasingConfig(this.prisma);
    await scoped.$transaction(async (tx) => {
      const db = tx as unknown as ScopedPrisma;
      const warehouseIds = [warehouse.id, ...(target ? [target.id] : [])].sort();
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id IN (${Prisma.join(warehouseIds.map((w) => Prisma.sql`${w}::uuid`))}) ORDER BY id FOR UPDATE`;
      const fresh = await loadVoucher(db, id);
      if (!fresh) throw new ConflictException('Phiếu đã bị xóa.');
      assertDraft(fresh);
      // M15-3 (docs/51 mục M15.4, FIN-03): phiếu có ngày trong tháng đã khóa kỳ quản trị thì không ghi sổ.
      await assertPeriodsOpen(tx, [fresh.date], 'ghi sổ');
      const materials = await materialsById(db, fresh.lines.map((l) => l.materialId));
      const sources = await this.returnSources(db, fresh.lines.map((l) => l.sourceLineId).filter((v): v is string => Boolean(v)));
      const lines: PostingLine[] = fresh.lines.map((l) => ({
        id: l.id, materialId: l.materialId, materialName: materials.get(l.materialId)?.name ?? 'Vật tư', quantity: scaled(l.quantity), unitCost: l.unitCost,
        source: l.sourceLineId ? (sources.get(l.sourceLineId) ?? null) : null,
      }));
      // M9-3: phiếu nhập theo đơn mua — khóa dòng đơn mua rồi kiểm lũy kế nhận không vượt số đặt.
      if (fresh.kind === 'PHIEU_NHAP' && fresh.purchaseOrderId) {
        await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${fresh.purchaseOrderId}::uuid FOR UPDATE`;
        const receiving = await receiptProblems(db, config, fresh, (l) => materials.get(l.materialId)?.name ?? 'Vật tư');
        if (receiving.length) throw new ConflictException({ message: 'Chưa ghi sổ được phiếu nhập theo đơn mua.', chiTiet: receiving });
      }
      // M9-2: đối chiếu định mức tại ngày chứng từ. Mức 2 chưa được duyệt thì không ghi sổ.
      let normResults: NormCheckResult[] = [];
      if (fresh.kind === 'PHIEU_XUAT' && fresh.projectId) {
        normResults = (await normCheck(db, fresh.projectId, fresh.date, fresh.lines.map((l) => ({ id: l.id, materialId: l.materialId, materialName: materials.get(l.materialId)?.name ?? 'Vật tư', boqLineKey: l.boqLineKey, quantity: scaled(l.quantity) })))).results;
        const blocked = normResults.filter((r) => r.level === 2);
        if (blocked.length && !fresh.overNormApprovedById) {
          throw new ConflictException({ message: 'Xuất vượt định mức quá ngưỡng cần duyệt: người có quyền duyệt (mặc định giám đốc dự án) phải duyệt rồi mới ghi sổ được.', chiTiet: blocked.map((r) => r.message), canDuyetVuotDinhMuc: true });
        }
      }
      const balances = await loadBalances(db, [warehouse.id], lines.map((l) => l.materialId));
      const posting = buildPosting(fresh.kind, warehouse.id, target?.id ?? null, lines, balances);
      if (posting.problems.length) throw new ConflictException({ message: 'Chưa ghi sổ được phiếu này.', chiTiet: posting.problems });

      const nextSeq = new Map<string, number>();
      for (const w of [warehouse, ...(target ? [target] : [])]) nextSeq.set(w.id, ((await tx.stockEntry.aggregate({ where: { warehouseId: w.id }, _max: { seq: true } }))._max.seq ?? 0) + 1);
      const projectOf = new Map<string, string | null>([[warehouse.id, warehouse.projectId], ...(target ? ([[target.id, target.projectId]] as [string, string | null][]) : [])]);
      for (const e of posting.entries) {
        const seq = nextSeq.get(e.warehouseId)!;
        nextSeq.set(e.warehouseId, seq + 1);
        await tx.stockEntry.create({ data: { projectId: projectOf.get(e.warehouseId) ?? null, warehouseId: e.warehouseId, materialId: e.materialId, voucherId: id, voucherLineId: e.lineId, date: fresh.date, quantity: formatQuantity(e.quantity), value: e.value, seq } });
      }
      for (const [lineId, r] of posting.lines) await tx.stockVoucherLine.update({ where: { id: lineId }, data: { value: r.value, bookQuantity: formatQuantity(r.bookQuantity) } });
      for (const r of normResults) await tx.stockVoucherLine.update({ where: { id: r.lineId }, data: { normLevel: r.level, normAllowed: formatQuantity(r.allowed), normCumulative: formatQuantity(r.cumulative) } });
      await tx.stockVoucher.update({ where: { id }, data: { status: 'DA_GHI_SO', postedById: me.userId, postedAt: new Date() } });
      // M9-4 (docs/45 bài kiểm thử 6): phiếu xuất cấp hộ thầu phụ (hoặc phiếu hoàn của nó) vừa ghi sổ thì cập nhật khoản khấu
      // trừ vật tư cấp hộ ở kỳ thanh toán còn nháp của hợp đồng giao thầu đó.
      const supplied = fresh.kind === 'PHIEU_XUAT' ? fresh : fresh.kind === 'PHIEU_HOAN' && fresh.sourceVoucherId ? await tx.stockVoucher.findUnique({ where: { id: fresh.sourceVoucherId }, select: { issueTarget: true, subcontractId: true } }) : null;
      if (supplied?.issueTarget === 'THAU_PHU' && supplied.subcontractId) await syncDraftPeriodsOfSubcontract(db, supplied.subcontractId, me.userId);
      // M12-6 (docs/48 mục 4.5): phiếu xuất, phiếu hoàn của kho công trình ghi vào sổ chi phí dự án trong cùng giao dịch
      // (cấp hộ thầu phụ không ghi — xem cost-posting.ts).
      if ((fresh.kind === 'PHIEU_XUAT' || fresh.kind === 'PHIEU_HOAN') && fresh.projectId) await syncCostDocument(db, 'PHIEU_KHO', id, me.userId);
      // M13-5 (docs/49 mục 4.5): phiếu xuất cho máy thi công (hoặc phiếu hoàn của nó) tạo lần đổ nhiên liệu nguồn KHO trong cùng giao dịch.
      if ((fresh.kind === 'PHIEU_XUAT' || fresh.kind === 'PHIEU_HOAN') && fresh.projectId) await recordFuelFromVoucher(tx, id, me.userId);
      // M15-1b (docs/51 mục M15.4): phiếu nhập, hoàn, xuất của kho công trình vừa ghi sổ vào hộp thư đi kế toán trong cùng giao dịch.
      if (fresh.projectId) await syncAccountingDocument(db, 'PHIEU_KHO', id, me.userId);
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'GHI_SO', projectId: fresh.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_GHI_SO', soButToan: posting.entries.length, vuotDinhMuc: normResults.filter((r) => r.level > 0).map((r) => ({ dongId: r.lineId, muc: r.level })) } });
    });
    return this.result(scoped, me, id);
  }

  /**
   * M9-2 (docs/45 mục 3, STK-04): duyệt cho một phiếu xuất nháp được xuất vượt định mức mức 2. Phiếu phải có giải trình (ô lý do);
   * người lập không tự duyệt. Sửa phiếu sau khi duyệt thì phải duyệt lại.
   */
  @Post('phieu-kho/:id/duyet-vuot-dinh-muc')
  async approveOverNorm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, id);
    if (voucher.kind !== 'PHIEU_XUAT' || !voucher.projectId) throw new BadRequestException('Chỉ phiếu xuất của kho công trình mới đối chiếu định mức.');
    requirePermission(me, 'KHO_VUOT_DINH_MUC_DUYET', voucher.projectId);
    assertDraft(voucher);
    requireDifferentApprover(voucher.createdById, me.userId);
    const input = parseInput(OverNormInput, body ?? {});
    if (!voucher.reason) throw new ConflictException('Phiếu chưa có giải trình vì sao xuất vượt định mức (ô lý do). Người lập ghi giải trình rồi mới duyệt được.');
    const check = await this.normPreview(scoped, voucher);
    if (!check.some((r) => r.level === 2)) throw new ConflictException('Phiếu này không vượt ngưỡng cần duyệt.');
    await scoped.$transaction(async (tx) => {
      await tx.stockVoucher.update({ where: { id }, data: { overNormApprovedById: me.userId, overNormApprovedAt: new Date(), overNormNote: input.ghiChu || null } });
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'DUYET_VUOT_DINH_MUC', projectId: voucher.projectId, userId: me.userId, after: { giaiTrinh: voucher.reason, ghiChu: input.ghiChu || null, dong: check.filter((r) => r.level === 2).map((r) => r.message) } });
    });
    return this.result(scoped, me, id);
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async normPreview(scoped: ScopedPrisma, voucher: Awaited<ReturnType<typeof voucherOr404>>): Promise<NormCheckResult[]> {
    if (voucher.kind !== 'PHIEU_XUAT' || !voucher.projectId) return [];
    const materials = await materialsById(scoped, voucher.lines.map((l) => l.materialId));
    return (await normCheck(scoped, voucher.projectId, voucher.date, voucher.lines.map((l) => ({ id: l.id, materialId: l.materialId, materialName: materials.get(l.materialId)?.name ?? 'Vật tư', boqLineKey: l.boqLineKey, quantity: scaled(l.quantity) })))).results;
  }

  /** Phiếu kèm đối chiếu định mức: phiếu xuất nháp tính theo số liệu hiện tại (để biết trước khi ghi sổ); phiếu đã ghi sổ xem mức lưu trên dòng. */
  private async result(scoped: ScopedPrisma, me: UserContext, id: string) {
    const voucher = await voucherOr404(scoped, id);
    const view = await voucherView(scoped, voucher, canSeeStockPrice(me, voucher.projectId));
    if (voucher.kind !== 'PHIEU_XUAT' || voucher.status !== 'NHAP') return view;
    const check = await this.normPreview(scoped, voucher);
    return {
      ...view,
      dinhMuc: {
        canhBao: check.filter((r) => r.level > 0).map((r) => ({ dongId: r.lineId, muc: r.level, noiDung: r.message })),
        canDuyet: check.some((r) => r.level === 2),
        daDuyet: Boolean(voucher.overNormApprovedById),
      },
    };
  }

  /** Dòng phiếu xuất gốc của phiếu hoàn: số đã xuất, giá trị đã xuất và phần đã hoàn (theo các phiếu hoàn đã ghi sổ). */
  private async returnSources(db: ScopedPrisma, sourceLineIds: string[]) {
    const result = new Map<string, NonNullable<PostingLine['source']> & { materialId: string; voucherId: string; warehouseId: string; posted: boolean; kind: VoucherKind }>();
    if (!sourceLineIds.length) return result;
    const sources = await db.stockVoucherLine.findMany({ where: { id: { in: sourceLineIds } }, include: { voucher: { select: { id: true, kind: true, status: true, warehouseId: true } } } });
    const returns = await db.stockVoucherLine.findMany({ where: { sourceLineId: { in: sourceLineIds }, voucher: { status: 'DA_GHI_SO', kind: 'PHIEU_HOAN' } }, select: { sourceLineId: true, quantity: true, value: true } });
    for (const s of sources) {
      const mine = returns.filter((r) => r.sourceLineId === s.id);
      result.set(s.id, {
        lineId: s.id, materialId: s.materialId, voucherId: s.voucher.id, warehouseId: s.voucher.warehouseId, posted: s.voucher.status === 'DA_GHI_SO', kind: s.voucher.kind,
        quantity: scaled(s.quantity), value: s.value ?? 0n,
        returnedQuantity: mine.reduce((a, r) => a + scaled(r.quantity), 0n), returnedValue: mine.reduce((a, r) => a + (r.value ?? 0n), 0n),
      });
    }
    return result;
  }

  /** Kiểm tra phần đầu và các dòng theo loại phiếu; trả dữ liệu sẵn sàng ghi. Không đụng tới sổ (tồn chỉ kiểm lúc ghi sổ). */
  private async prepare(scoped: ScopedPrisma, me: UserContext, warehouse: WarehouseRow, input: VoucherBody, existing: readonly ExistingLine[]): Promise<Prepared> {
    const kind = input.loai;
    const problems: string[] = [];
    const header: Prepared['header'] = { date: input.ngay, toWarehouseId: null, partnerId: null, documentRef: null, issueTarget: null, wbsNodeId: null, crewName: null, crewId: null, machineId: null, subcontractId: null, sourceVoucherId: null, purchaseOrderId: null, reason: input.lyDo || null, note: input.ghiChu || null };
    const showPrice = canSeeStockPrice(me, warehouse.projectId);
    const pricedKinds: readonly VoucherKind[] = ['PHIEU_NHAP', 'KIEM_KE', 'DIEU_CHINH'];
    if (input.dong.some((d) => d.donGia !== undefined && d.donGia !== null)) {
      if (!showPrice) throw new ForbiddenException('Bạn không có quyền ghi đơn giá (cần quyền KHO_XEM_GIA). Hãy lập phiếu không có giá; người có quyền sẽ ghi giá.');
      if (!pricedKinds.includes(kind)) throw new BadRequestException('Phiếu xuất, hoàn, điều chuyển tính theo giá trên sổ, không ghi đơn giá.');
    }

    if (kind === 'PHIEU_NHAP') {
      if (input.nhaCungCapId && !(await this.prisma.partner.findUnique({ where: { id: input.nhaCungCapId }, select: { id: true } }))) problems.push('Không tìm thấy nhà cung cấp.');
      header.partnerId = input.nhaCungCapId ?? null;
      header.documentRef = input.soChungTu || null;
    }
    // M9-3: nhập theo đơn mua đã duyệt của dự án của kho.
    let orderLines = new Map<string, { materialId: string; unitCost: bigint }>();
    if (kind === 'PHIEU_NHAP' && input.donMuaId) {
      const order = warehouse.projectId ? await scoped.purchaseOrder.findFirst({ where: { id: input.donMuaId, projectId: warehouse.projectId }, include: { lines: true } }) : null;
      if (!order || order.status !== 'DA_DUYET') problems.push('Đơn mua phải là đơn đã duyệt (chưa đóng, chưa hủy) của dự án của kho.');
      else {
        header.purchaseOrderId = order.id;
        header.partnerId = order.supplierId;
        orderLines = new Map(order.lines.map((l) => [l.id, { materialId: l.materialId, unitCost: l.unitCost }]));
        if (input.dong.some((d) => d.donGia !== undefined && d.donGia !== null)) problems.push('Phiếu nhập theo đơn mua lấy đơn giá của đơn mua, không ghi đơn giá riêng.');
      }
    } else if (input.dong.some((d) => d.dongDonMuaId)) {
      problems.push('Dòng theo đơn mua chỉ dùng cho phiếu nhập có chọn đơn mua.');
    }
    const byOrder = Boolean(header.purchaseOrderId);
    if (kind === 'PHIEU_XUAT') {
      header.issueTarget = input.doiTuongXuat ?? null;
      if (!header.issueTarget) problems.push('Phiếu xuất phải ghi xuất cho hạng mục, tổ đội hay thầu phụ.');
      if (warehouse.projectId === null && header.issueTarget && header.issueTarget !== 'TO_DOI') problems.push('Kho công ty chỉ xuất cho bộ phận, tổ đội; vật tư dùng cho công trình thì điều chuyển về kho công trình rồi xuất.');
      if (header.issueTarget === 'HANG_MUC') {
        if (!input.hangMucId) problems.push('Phải chọn hạng mục nhận vật tư.');
        else if (!(await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId: warehouse.projectId ?? undefined }, select: { id: true } }))) problems.push('Không tìm thấy hạng mục trong dự án của kho.');
        header.wbsNodeId = input.hangMucId ?? null;
      }
      if (header.issueTarget === 'TO_DOI') {
        // M13-1: chọn tổ trong danh mục tổ đội (Crew) thì giữ mã tổ; tên tổ dạng chữ vẫn nhận cho bộ phận không có trong danh mục.
        const crew = input.toDoiId ? await this.prisma.crew.findUnique({ where: { id: input.toDoiId }, select: { id: true, name: true, active: true } }) : null;
        if (input.toDoiId && !crew) problems.push('Không tìm thấy tổ đội trong danh mục.');
        else if (crew && !crew.active) problems.push(`Tổ đội "${crew.name}" đã ngừng dùng.`);
        header.crewId = crew?.id ?? null;
        if (!input.toDoi && crew) input.toDoi = crew.name;
        if (!input.toDoi) problems.push('Phải ghi tên tổ đội, bộ phận nhận vật tư.');
        header.wbsNodeId = warehouse.projectId && input.hangMucId && (await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId: warehouse.projectId }, select: { id: true } })) ? input.hangMucId : null;
      }
      if (header.issueTarget === 'MAY_THI_CONG') {
        // M13-5 (docs/49 mục 4.5): nhiên liệu, phụ tùng cho máy — không tạo luồng kho riêng. Ghi sổ thì dòng không gắn lệnh sửa chữa
        // thành lần đổ nhiên liệu (machine-service.ts); dòng gắn lệnh là phụ tùng của lệnh.
        const machine = input.mayId ? await this.prisma.machine.findUnique({ where: { id: input.mayId }, select: { id: true, code: true, status: true } }) : null;
        if (!machine) problems.push('Xuất cho máy thi công phải chọn máy trong danh mục.');
        else if (machine.status === 'NGUNG_DUNG' || machine.status === 'DA_TRA') problems.push(`Máy ${machine.code} đã ngừng dùng hoặc đã trả.`);
        header.machineId = machine?.id ?? null;
        header.wbsNodeId = warehouse.projectId && input.hangMucId && (await scoped.wbsNode.findFirst({ where: { id: input.hangMucId, projectId: warehouse.projectId }, select: { id: true } })) ? input.hangMucId : null;
      }
      if (header.issueTarget === 'THAU_PHU') {
        // Cấp hộ thầu phụ: ghi hợp đồng giao thầu để khấu trừ ở kỳ thanh toán thầu phụ (việc M9-4).
        const contract = input.hopDongThauPhuId ? await scoped.contract.findFirst({ where: { id: input.hopDongThauPhuId, projectId: warehouse.projectId ?? undefined, direction: 'GIAO_THAU' }, select: { id: true } }) : null;
        if (!contract) problems.push('Cấp hộ thầu phụ phải chọn hợp đồng giao thầu của dự án.');
        header.subcontractId = contract?.id ?? null;
      }
      header.crewName = input.toDoi || null;
    }
    if (kind === 'DIEU_CHUYEN') {
      if (!input.khoNhanId || input.khoNhanId === warehouse.id) problems.push('Phiếu điều chuyển phải chọn kho nhận khác kho đi.');
      else {
        const target = await stockWarehouse(scoped, me, input.khoNhanId, 'KHO_NHAP_XUAT');
        if (!target.active) problems.push('Kho nhận đã ngừng dùng.');
        header.toWarehouseId = target.id;
      }
    }
    if (kind === 'DIEU_CHINH' && !header.reason) problems.push('Phiếu điều chỉnh phải ghi lý do.');

    // Phiếu gốc: bắt buộc với phiếu hoàn (phiếu xuất đã ghi sổ của chính kho này); tùy chọn với phiếu điều chỉnh.
    let sourceLines = new Map<string, { materialId: string }>();
    if (kind === 'PHIEU_HOAN' || (kind === 'DIEU_CHINH' && input.phieuGocId)) {
      const source = input.phieuGocId ? await loadVoucher(scoped, input.phieuGocId) : null;
      if (!source || source.warehouseId !== warehouse.id || source.status !== 'DA_GHI_SO' || (kind === 'PHIEU_HOAN' && source.kind !== 'PHIEU_XUAT')) {
        problems.push(kind === 'PHIEU_HOAN' ? 'Phiếu hoàn phải chỉ ra phiếu xuất gốc đã ghi sổ của kho này.' : 'Không tìm thấy phiếu gốc đã ghi sổ của kho này.');
      } else {
        header.sourceVoucherId = source.id;
        sourceLines = new Map(source.lines.map((l) => [l.id, { materialId: l.materialId }]));
      }
    }

    const oldById = new Map(existing.map((l) => [l.id, l]));
    const wanted = input.dong.map((d) => (kind === 'PHIEU_HOAN' ? (sourceLines.get(d.dongGocId ?? '')?.materialId ?? null) : byOrder ? (orderLines.get(d.dongDonMuaId ?? '')?.materialId ?? null) : (d.vatTuId ?? null)));
    const materials = await materialsById(scoped, wanted.filter((v): v is string => Boolean(v)));
    const boqKeys = [...new Set(input.dong.map((d) => d.dongBoqKey).filter((v): v is string => Boolean(v)))];
    const knownBoq = new Set(boqKeys.length && warehouse.projectId ? (await scoped.boqLine.findMany({ where: { projectId: warehouse.projectId, lineKey: { in: boqKeys } }, select: { lineKey: true }, distinct: ['lineKey'] })).map((b) => b.lineKey) : []);

    // M13-5: lệnh sửa chữa, bảo dưỡng mà phụ tùng gắn vào phải của đúng máy, chưa đóng, chưa hủy.
    const orderIds = [...new Set(input.dong.map((d) => d.lenhSuaChuaId).filter((v): v is string => Boolean(v)))];
    const workOrders = new Map(orderIds.length ? (await this.prisma.workOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true, machineId: true, status: true } })).map((o) => [o.id, o]) : []);
    const lines: Prepared['lines'] = [];
    input.dong.forEach((d, i) => {
      const at = `Dòng ${i + 1}`;
      const materialId = wanted[i];
      const material = materialId ? materials.get(materialId) : undefined;
      if (kind === 'PHIEU_HOAN' && !materialId) return void problems.push(`${at}: phải chỉ ra dòng của phiếu xuất gốc (dongGocId).`);
      if (byOrder && !materialId) return void problems.push(`${at}: phải chỉ ra dòng của đơn mua (dongDonMuaId).`);
      if (!material) return void problems.push(`${at}: không tìm thấy vật tư.`);
      if (!material.active && !existing.some((l) => l.materialId === material.id)) return void problems.push(`${at}: vật tư "${material.name}" đã ngừng dùng.`);
      if (kind === 'KIEM_KE' ? d.soLuong < 0n : kind === 'DIEU_CHINH' ? d.soLuong === 0n : d.soLuong <= 0n) {
        return void problems.push(`${at}: ${kind === 'KIEM_KE' ? 'số kiểm kê không được âm' : kind === 'DIEU_CHINH' ? 'số lượng điều chỉnh phải khác 0' : 'số lượng phải lớn hơn 0'}.`);
      }
      if (d.soLuongChungTu != null && d.soLuongChungTu < 0n) return void problems.push(`${at}: số lượng theo chứng từ không được âm.`);
      if (d.lenhSuaChuaId) {
        const order = workOrders.get(d.lenhSuaChuaId);
        if (header.issueTarget !== 'MAY_THI_CONG') return void problems.push(`${at}: chỉ phiếu xuất cho máy thi công mới gắn lệnh sửa chữa.`);
        if (!order || order.machineId !== header.machineId) return void problems.push(`${at}: lệnh sửa chữa không phải của máy được chọn.`);
        if (order.status === 'DONG' || order.status === 'HUY') return void problems.push(`${at}: lệnh ${order.number} đã đóng hoặc đã hủy.`);
      }
      if (d.dongBoqKey && (kind !== 'PHIEU_XUAT' || !knownBoq.has(d.dongBoqKey))) return void problems.push(`${at}: ${kind !== 'PHIEU_XUAT' ? 'chỉ phiếu xuất mới gắn dòng BOQ' : 'không tìm thấy dòng BOQ trong dự án của kho'}.`);
      // Người không có quyền xem giá: giữ đơn giá đã có của dòng cũ (cùng vật tư), không xóa mất giá người khác đã ghi.
      const old = d.id ? oldById.get(d.id) : undefined;
      const unitCost = byOrder ? orderLines.get(d.dongDonMuaId!)!.unitCost : !pricedKinds.includes(kind) ? null : showPrice ? (d.donGia ?? null) : old && old.materialId === material.id ? old.unitCost : null;
      lines.push({
        materialId: material.id, quantity: formatQuantity(d.soLuong), documentQuantity: kind === 'PHIEU_NHAP' && d.soLuongChungTu != null ? formatQuantity(d.soLuongChungTu) : null, unitCost,
        lotNumber: d.soLo || null, boqLineKey: d.dongBoqKey ?? null, sourceLineId: kind === 'PHIEU_HOAN' ? (d.dongGocId ?? null) : null, purchaseOrderLineId: byOrder ? d.dongDonMuaId! : null, workOrderId: kind === 'PHIEU_XUAT' && header.issueTarget === 'MAY_THI_CONG' ? (d.lenhSuaChuaId ?? null) : null, note: d.ghiChu || null, sortOrder: i,
      });
    });
    if (kind === 'KIEM_KE' && new Set(lines.map((l) => l.materialId)).size !== lines.length) problems.push('Phiếu kiểm kê: mỗi vật tư chỉ ghi một dòng.');
    if (problems.length) throw new BadRequestException({ message: 'Phiếu chưa hợp lệ.', chiTiet: problems });
    return { header, lines };
  }
}

function assertDraft(voucher: { status: string }): void {
  if (voucher.status !== 'NHAP') throw new ConflictException('Phiếu đã ghi sổ nên không sửa, không xóa được. Nếu sai, hãy lập phiếu điều chỉnh.');
}
