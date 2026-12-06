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
import { receiveToolsFromIssue, reverseToolsForReturn, toolIssueProblems } from '../tools/tool-stock-link.js';
import type { AnyTx } from '../tools/tool-queries.js';
import { purchasingConfig, receiptProblems } from '../purchasing/purchasing-queries.js';
import { procurementConfig } from '../purchasing/quotation-queries.js';
import { missingInspectionWarnings, pendingTestInspectionWarnings } from '../purchasing/inspection-calc.js';
import { normCheck, type NormCheckResult } from './norm-queries.js';
import { buildPosting, type PostingLine, type VoucherKind } from './stock-calc.js';
import { kgPerUnit, lengthToQuantity, MASS_UNIT_ERROR } from './steel-calc.js';
import { canSeeStockPrice, loadBalances, loadVoucher, materialsById, scaled, stockWarehouse, voucherHeaderView, voucherOr404, voucherView, type WarehouseRow } from './stock-queries.js';
import { onDailyCostSourceChanged } from '../output/daily-unit-cost.js';

const KINDS = ['PHIEU_NHAP', 'PHIEU_XUAT', 'PHIEU_HOAN', 'DIEU_CHUYEN', 'KIEM_KE', 'DIEU_CHINH', 'TRA_NCC'] as const;
/** Tiền tố số phiếu theo loại (đánh số riêng từng kho, từng loại; số đã cấp không dùng lại). */
export const NUMBER_PREFIX: Record<VoucherKind, string> = { PHIEU_NHAP: 'PN', PHIEU_XUAT: 'PX', PHIEU_HOAN: 'PH', DIEU_CHUYEN: 'DC', KIEM_KE: 'KK', DIEU_CHINH: 'DCH', TRA_NCC: 'TNCC' };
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
  /** M32-12 (docs/67 mục 4.7): vật tư có đơn trọng ghi số mét dài thay cho số lượng — máy chủ tính số lượng đơn vị chính. */
  soLuong: zQuantity.optional(),
  soMetDai: zQuantity.nullable().optional(),
  soLuongChungTu: zQuantity.nullable().optional(),
  donGia: zUnitCost.nullable().optional(),
  soLo: z.string().trim().max(100).nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  dongGocId: zUuid.nullable().optional(),
  dongDonMuaId: zUuid.nullable().optional(),
  /** M13-5 (docs/49 mục 4.6): phụ tùng xuất cho lệnh sửa chữa, bảo dưỡng của máy (chỉ phiếu xuất đối tượng MAY_THI_CONG). */
  lenhSuaChuaId: zUuid.nullable().optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
}).refine((d) => (d.soLuong !== undefined) !== (d.soMetDai != null), { message: 'Mỗi dòng ghi số lượng, hoặc số mét dài (vật tư có đơn trọng) — không ghi cả hai.', path: ['soLuong'] });
const VoucherInput = z.object({
  loai: z.enum(KINDS),
  ngay: zDate,
  khoNhanId: zUuid.nullable().optional(),
  nhaCungCapId: zUuid.nullable().optional(),
  donMuaId: zUuid.nullable().optional(),
  /** M9-10 (docs/58 mục E.2): biên bản kiểm nhận gốc cho phiếu trả lại nhà cung cấp (TRA_NCC). */
  kiemNhanId: zUuid.nullable().optional(),
  soChungTu: z.string().trim().max(200).nullable().optional(),
  doiTuongXuat: z.enum(['HANG_MUC', 'TO_DOI', 'THAU_PHU', 'MAY_THI_CONG', 'CONG_CU']).nullable().optional(),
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
  header: { date: Date; toWarehouseId: string | null; partnerId: string | null; documentRef: string | null; issueTarget: 'HANG_MUC' | 'TO_DOI' | 'THAU_PHU' | 'MAY_THI_CONG' | 'CONG_CU' | null; wbsNodeId: string | null; crewName: string | null; crewId: string | null; machineId: string | null; subcontractId: string | null; sourceVoucherId: string | null; purchaseOrderId: string | null; inspectionId: string | null; reason: string | null; note: string | null };
  lines: { materialId: string; quantity: string; documentQuantity: string | null; unitCost: bigint | null; lotNumber: string | null; boqLineKey: string | null; sourceLineId: string | null; purchaseOrderLineId: string | null; workOrderId: string | null; note: string | null; sortOrder: number; inputLengthM: string | null; unitWeightUsed: string | null }[];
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
    const prepared = await this.prepare(scoped, me, warehouse, input, [], null);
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
    // M9-10 (docs/58 mục E.3): phiếu nhập đã có biên bản kiểm nhận → thủ kho không nhập số lượng khác số lượng đạt trên biên bản.
    const existingInspection = voucher.kind === 'PHIEU_NHAP'
      ? await scoped.receiptInspection.findUnique({ where: { voucherId: id }, include: { lines: true } })
      : null;
    if (existingInspection) {
      const inspByVoucherLine = new Map(existingInspection.lines.map((l) => [l.voucherLineId, l]));
      const sameLineCount = input.dong.length === voucher.lines.length;
      const allMatchInspection = sameLineCount && input.dong.every((d) => {
        if (!d.id) return false;
        const origLine = voucher.lines.find((vl) => vl.id === d.id);
        const inspLine = inspByVoucherLine.get(d.id);
        if (!origLine || !inspLine) return false;
        if (d.vatTuId && d.vatTuId !== origLine.materialId) return false;
        return d.soLuong === scaled(inspLine.acceptedQuantity);
      });
      if (!allMatchInspection) {
        throw new ConflictException(
          'Phiếu nhập đã có biên bản kiểm nhận: không thể thay đổi dòng hoặc nhập số lượng khác số lượng đạt của biên bản kiểm nhận. Hãy sửa biên bản kiểm nhận trước.',
        );
      }
      const prepared = await this.prepare(scoped, me, warehouse, { ...input, loai: voucher.kind }, voucher.lines, id, true);
      await scoped.$transaction(async (tx) => {
        await tx.stockVoucher.update({ where: { id }, data: { ...prepared.header } });
        for (let i = 0; i < input.dong.length; i += 1) {
          const lineId = input.dong[i]!.id!;
          const p = prepared.lines[i]!;
          await tx.stockVoucherLine.update({
            where: { id: lineId },
            data: { unitCost: p.unitCost, lotNumber: p.lotNumber, note: p.note },
          });
        }
        await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'SUA', projectId: voucher.projectId, userId: me.userId, before: { ngay: voucher.date, soDong: voucher.lines.length }, after: { ngay: prepared.header.date, soDong: prepared.lines.length } });
      });
      return this.result(scoped, me, id);
    }
    const prepared = await this.prepare(scoped, me, warehouse, { ...input, loai: voucher.kind }, voucher.lines, id);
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
    if (voucher.kind === 'PHIEU_XUAT' || voucher.kind === 'DIEU_CHUYEN' || voucher.kind === 'PHIEU_HOAN' || voucher.kind === 'TRA_NCC') throw new BadRequestException('Phiếu xuất, hoàn, điều chuyển và trả nhà cung cấp không ghi đơn giá riêng.');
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
    const linkedInspection = voucher.kind === 'PHIEU_NHAP'
      ? await scoped.receiptInspection.findUnique({ where: { voucherId: id }, select: { id: true } })
      : null;
    if (linkedInspection) {
      const returnCount = await scoped.stockVoucher.count({ where: { kind: 'TRA_NCC', inspectionId: linkedInspection.id } });
      if (returnCount > 0) throw new ConflictException('Phiếu nhập đã có chứng từ trả lại nhà cung cấp (TRA_NCC) liên kết biên bản kiểm nhận. Hãy xóa phiếu trả trước.');
    }
    await scoped.$transaction(async (tx) => {
      if (linkedInspection) await tx.receiptInspection.delete({ where: { id: linkedInspection.id } });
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
    const procConfig = await procurementConfig(this.prisma);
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

      // M9-10 (docs/58 mục E.2, E.3, E.6 số 5): kiểm nhận trên phiếu nhập nháp — số lượng ghi sổ = số lượng đạt trên biên bản.
      const inspection = fresh.kind === 'PHIEU_NHAP'
        ? await tx.receiptInspection.findUnique({ where: { voucherId: fresh.id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } })
        : null;
      const inspByVoucherLine = new Map((inspection?.lines ?? []).map((l) => [l.voucherLineId, l]));
      let inspectionWarnings: string[] = [];

      if (fresh.kind === 'PHIEU_NHAP') {
        if (inspection) {
          if (fresh.lines.some((l) => !inspByVoucherLine.has(l.id))) {
            throw new ConflictException('Biên bản kiểm nhận chưa khớp đủ các dòng của phiếu nhập. Hãy cập nhật biên bản kiểm nhận trước khi ghi sổ.');
          }
          const totalAccepted = fresh.lines.reduce((acc, l) => acc + scaled(inspByVoucherLine.get(l.id)!.acceptedQuantity), 0n);
          if (totalAccepted <= 0n) {
            throw new ConflictException('Biên bản kiểm nhận có kết quả KHÔNG ĐẠT (số lượng đạt bằng 0 ở mọi dòng), không ghi sổ nhập kho. Hãy lập phiếu trả lại nhà cung cấp (TRA_NCC).');
          }
          // Đồng bộ chắc chắn số lượng dòng phiếu nhập = số lượng đạt của biên bản kiểm nhận.
          for (const l of fresh.lines) {
            const il = inspByVoucherLine.get(l.id)!;
            const accepted = scaled(il.acceptedQuantity);
            const delivered = scaled(il.deliveredQuantity);
            if (scaled(l.quantity) !== accepted || scaled(l.documentQuantity) !== delivered) {
              await tx.stockVoucherLine.update({
                where: { id: l.id },
                data: { quantity: formatQuantity(accepted), documentQuantity: formatQuantity(delivered) },
              });
            }
          }
          inspectionWarnings = pendingTestInspectionWarnings(
            inspection.lines.map((il) => {
              const m = materials.get(il.materialId);
              return {
                materialName: m?.name ?? 'Vật tư',
                materialCode: m?.code ?? '',
                qualityStatus: il.qualityStatus,
                acceptedQuantity: scaled(il.acceptedQuantity),
                inspectionNumber: inspection.number,
              };
            }),
          );
        } else {
          // Chưa có biên bản kiểm nhận: cảnh báo (không chặn) nếu có vật tư thuộc diện hợp quy PL-06 hoặc nhóm cấu hình.
          inspectionWarnings = missingInspectionWarnings(
            procConfig.kiemNhanBatBuoc,
            fresh.lines
              .map((l) => materials.get(l.materialId))
              .filter((m): m is NonNullable<typeof m> => Boolean(m)),
          );
        }
      }

      // M9-10: chứng từ trả lại nhà cung cấp (TRA_NCC) — kiểm tra biên bản kiểm nhận và tổng số trả không vượt số không đạt.
      if (fresh.kind === 'TRA_NCC') {
        if (!fresh.inspectionId) throw new ConflictException('Phiếu trả lại nhà cung cấp phải liên kết với một biên bản kiểm nhận.');
        const retInsp = await tx.receiptInspection.findUnique({ where: { id: fresh.inspectionId }, include: { lines: true } });
        if (!retInsp) throw new ConflictException('Không tìm thấy biên bản kiểm nhận của phiếu trả lại nhà cung cấp.');
        const retProblems = await this.supplierReturnProblems(db, retInsp, fresh.lines.map((l) => ({ sourceLineId: l.sourceLineId, quantity: scaled(l.quantity) })), fresh.id);
        if (retProblems.length) throw new ConflictException({ message: 'Chưa xác nhận được phiếu trả lại nhà cung cấp.', chiTiet: retProblems });
      }

      const lines: PostingLine[] = fresh.lines.map((l) => {
        const effectiveQty = inspection ? scaled(inspByVoucherLine.get(l.id)!.acceptedQuantity) : scaled(l.quantity);
        return {
          id: l.id, materialId: l.materialId, materialName: materials.get(l.materialId)?.name ?? 'Vật tư', quantity: effectiveQty, unitCost: l.unitCost,
          source: l.sourceLineId ? (sources.get(l.sourceLineId) ?? null) : null,
        };
      });
      // M9-3: phiếu nhập theo đơn mua — khóa dòng đơn mua rồi kiểm lũy kế nhận (theo số lượng đạt nếu có kiểm nhận) không vượt số đặt.
      if (fresh.kind === 'PHIEU_NHAP' && fresh.purchaseOrderId) {
        await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${fresh.purchaseOrderId}::uuid FOR UPDATE`;
        const effectiveVoucher = inspection
          ? {
              purchaseOrderId: fresh.purchaseOrderId,
              lines: fresh.lines.map((l) => ({
                purchaseOrderLineId: l.purchaseOrderLineId,
                quantity: inspByVoucherLine.get(l.id)!.acceptedQuantity,
              })),
            }
          : fresh;
        const receiving = await receiptProblems(db, config, effectiveVoucher, (l) => materials.get(l.materialId)?.name ?? 'Vật tư');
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
      const posting = buildPosting(fresh.kind, warehouse.id, target?.id ?? null, lines, balances, { hasInspection: Boolean(inspection) });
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
      // M9-10: TRA_NCC chỉ là chứng từ giao trả hàng không đạt (chưa từng vào kho) — không ghi sổ chi phí, nhiên liệu, khấu trừ hay kế toán.
      if (fresh.kind !== 'TRA_NCC') {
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
      }
      // M31-11b (docs/64 mục 4.7; kiểm thử M31 số 12): phiếu xuất CONG_CU sinh công cụ (NHAP_TU_KHO) trong cùng giao dịch; phiếu hoàn của nó
      // đảo (HOAN_KHO) khi các cái chưa có biến động khác, ngược lại từ chối ghi sổ.
      if (fresh.kind === 'PHIEU_XUAT' && fresh.issueTarget === 'CONG_CU') {
        await receiveToolsFromIssue(tx as unknown as AnyTx, fresh, new Map([...posting.lines].map(([lineId, r]) => [lineId, r.value])), me.userId);
      }
      if (fresh.kind === 'PHIEU_HOAN' && fresh.sourceVoucherId) {
        const issued = await tx.stockVoucher.findUnique({ where: { id: fresh.sourceVoucherId }, select: { issueTarget: true } });
        if (issued?.issueTarget === 'CONG_CU') await reverseToolsForReturn(tx as unknown as AnyTx, fresh, me.userId);
      }
      await writeAudit(tx, { entityType: 'StockVoucher', entityId: id, action: 'GHI_SO', projectId: fresh.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_GHI_SO', soButToan: posting.entries.length, vuotDinhMuc: normResults.filter((r) => r.level > 0).map((r) => ({ dongId: r.lineId, muc: r.level })), ...(inspectionWarnings.length ? { canhBaoKiemNhan: inspectionWarnings } : {}) } });
    });
    // M21-5 (docs/54 mục 4.4): phiếu xuất/hoàn của kho công trình vừa ghi sổ → tính lại giá thành ngày của ngày chứng từ.
    const posted = await this.prisma.stockVoucher.findUnique({ where: { id }, select: { projectId: true, date: true, kind: true } });
    if (posted && (posted.kind === 'PHIEU_XUAT' || posted.kind === 'PHIEU_HOAN')) await onDailyCostSourceChanged(this.prisma, posted.projectId, [posted.date]);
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

  /** Phiếu kèm đối chiếu định mức, thông tin kiểm nhận và cảnh báo chất lượng (M9-10, PL-06). */
  private async result(scoped: ScopedPrisma, me: UserContext, id: string) {
    const voucher = await voucherOr404(scoped, id);
    const view = await voucherView(scoped, voucher, canSeeStockPrice(me, voucher.projectId));
    if (voucher.kind === 'PHIEU_NHAP') {
      const inspection = await scoped.receiptInspection.findUnique({
        where: { voucherId: voucher.id },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      const materials = await materialsById(scoped, voucher.lines.map((l) => l.materialId));
      let canhBaoKiemNhan: string[] = [];
      if (inspection) {
        // Nếu dòng CHUA_KIEM đã gắn hồ sơ vật liệu có kết quả thí nghiệm DAT thì không còn cảnh báo chờ thí nghiệm.
        const dossierIds = inspection.lines.map((l) => l.materialDossierId).filter((v): v is string => Boolean(v));
        const dossiers = dossierIds.length
          ? new Map((await scoped.materialDossier.findMany({ where: { id: { in: dossierIds }, cancelledAt: null }, select: { id: true, testResult: true } })).map((d) => [d.id, d.testResult]))
          : new Map<string, string | null>();
        canhBaoKiemNhan = pendingTestInspectionWarnings(
          inspection.lines
            .filter((il) => !(il.materialDossierId && dossiers.get(il.materialDossierId) === 'DAT'))
            .map((il) => {
              const m = materials.get(il.materialId);
              return {
                materialName: m?.name ?? 'Vật tư',
                materialCode: m?.code ?? '',
                qualityStatus: il.qualityStatus,
                acceptedQuantity: scaled(il.acceptedQuantity),
                inspectionNumber: inspection.number,
              };
            }),
        );
      } else {
        const procConfig = await procurementConfig(this.prisma);
        canhBaoKiemNhan = missingInspectionWarnings(
          procConfig.kiemNhanBatBuoc,
          voucher.lines.map((l) => materials.get(l.materialId)).filter((m): m is NonNullable<typeof m> => Boolean(m)),
        );
      }
      return {
        ...view,
        kiemNhan: inspection
          ? { id: inspection.id, so: inspection.number, ketQuaChung: inspection.overallResult, ngayGio: inspection.inspectedAt }
          : null,
        canhBaoKiemNhan,
      };
    }
    if (voucher.kind === 'PHIEU_XUAT') {
      const canhBaoChatLuong = voucher.projectId ? await this.pendingQualityWarningsForIssue(scoped, voucher.projectId, voucher.lines.map((l) => l.materialId)) : [];
      if (voucher.status !== 'NHAP') {
        return canhBaoChatLuong.length ? { ...view, canhBaoChatLuong } : view;
      }
      const check = await this.normPreview(scoped, voucher);
      return {
        ...view,
        dinhMuc: {
          canhBao: check.filter((r) => r.level > 0).map((r) => ({ dongId: r.lineId, muc: r.level, noiDung: r.message })),
          canDuyet: check.some((r) => r.level === 2),
          daDuyet: Boolean(voucher.overNormApprovedById),
        },
        canhBaoChatLuong,
      };
    }
    return view;
  }

  /** M9-10 (PL-06): cảnh báo khi phiếu xuất dùng vật tư đang có lô nhập kho ở trạng thái CHUA_KIEM (chờ thí nghiệm). */
  private async pendingQualityWarningsForIssue(scoped: ScopedPrisma, projectId: string, materialIds: readonly string[]): Promise<string[]> {
    const unique = [...new Set(materialIds)];
    if (!unique.length) return [];
    const pendingLines = await scoped.receiptInspectionLine.findMany({
      where: {
        projectId,
        materialId: { in: unique },
        qualityStatus: 'CHUA_KIEM',
        acceptedQuantity: { gt: 0 },
      },
      include: { inspection: { select: { number: true, voucherId: true } } },
    });
    if (!pendingLines.length) return [];
    const voucherIds = [...new Set(pendingLines.map((l) => l.inspection.voucherId))];
    const postedVouchers = new Set(
      (await scoped.stockVoucher.findMany({ where: { id: { in: voucherIds }, status: 'DA_GHI_SO' }, select: { id: true } })).map((v) => v.id),
    );
    const activePending = pendingLines.filter((l) => postedVouchers.has(l.inspection.voucherId));
    if (!activePending.length) return [];
    const dossierIds = activePending.map((l) => l.materialDossierId).filter((v): v is string => Boolean(v));
    const passedDossiers = new Set(
      dossierIds.length
        ? (await scoped.materialDossier.findMany({ where: { id: { in: dossierIds }, cancelledAt: null, testResult: 'DAT' }, select: { id: true } })).map((d) => d.id)
        : [],
    );
    const unresolved = activePending.filter((l) => !l.materialDossierId || !passedDossiers.has(l.materialDossierId));
    if (!unresolved.length) return [];
    const materials = await materialsById(scoped, unresolved.map((l) => l.materialId));
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of unresolved) {
      const key = `${l.materialId}:${l.inspection.number}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m = materials.get(l.materialId);
      out.push(`Vật tư "${m?.name ?? 'Vật tư'}" (${m?.code ?? ''}) có lô nhập đang chờ thí nghiệm (CHUA_KIEM) theo biên bản kiểm nhận ${l.inspection.number} (PL-06).`);
    }
    return out;
  }

  /** M9-10: kiểm tra số lượng trả lại nhà cung cấp (TRA_NCC) không vượt phần không đạt trên biên bản kiểm nhận. */
  private async supplierReturnProblems(
    db: ScopedPrisma,
    inspection: { id: string; lines: readonly { voucherLineId: string; materialId: string; rejectedQuantity: { toFixed(d: number): string } }[] },
    lines: readonly { sourceLineId: string | null; quantity: bigint }[],
    excludeVoucherId: string | null,
  ): Promise<string[]> {
    const byVoucherLine = new Map(inspection.lines.map((l) => [l.voucherLineId, l]));
    const others = await db.stockVoucherLine.findMany({
      where: {
        voucher: { kind: 'TRA_NCC', inspectionId: inspection.id, ...(excludeVoucherId ? { id: { not: excludeVoucherId } } : {}) },
      },
      select: { sourceLineId: true, quantity: true },
    });
    const alreadyReturned = new Map<string, bigint>();
    for (const o of others) {
      if (o.sourceLineId) alreadyReturned.set(o.sourceLineId, (alreadyReturned.get(o.sourceLineId) ?? 0n) + scaled(o.quantity));
    }
    const materials = await materialsById(db, inspection.lines.map((l) => l.materialId));
    const adding = new Map<string, bigint>();
    const problems: string[] = [];
    lines.forEach((l, i) => {
      if (!l.sourceLineId || !byVoucherLine.has(l.sourceLineId)) {
        problems.push(`Dòng ${i + 1}: phải chỉ ra dòng phiếu nhập thuộc biên bản kiểm nhận (dongGocId).`);
        return;
      }
      adding.set(l.sourceLineId, (adding.get(l.sourceLineId) ?? 0n) + l.quantity);
    });
    for (const [sourceLineId, qty] of adding) {
      const il = byVoucherLine.get(sourceLineId)!;
      const rejected = scaled(il.rejectedQuantity);
      const prev = alreadyReturned.get(sourceLineId) ?? 0n;
      const left = rejected - prev > 0n ? rejected - prev : 0n;
      const name = materials.get(il.materialId)?.name ?? 'Vật tư';
      if (rejected <= 0n) {
        problems.push(`${name}: dòng này không có số lượng không đạt trên biên bản kiểm nhận.`);
      } else if (qty > left) {
        problems.push(`${name}: số lượng trả (${formatQuantity(qty)}) vượt phần không đạt còn lại (${formatQuantity(left)}; không đạt ${formatQuantity(rejected)}, đã lập trả ${formatQuantity(prev)}).`);
      }
    }
    return problems;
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
  private async prepare(
    scoped: ScopedPrisma,
    me: UserContext,
    warehouse: WarehouseRow,
    input: VoucherBody,
    existing: readonly ExistingLine[],
    excludeVoucherId: string | null = null,
    allowZeroAccepted = false,
  ): Promise<Prepared> {
    const kind = input.loai;
    const problems: string[] = [];
    const header: Prepared['header'] = { date: input.ngay, toWarehouseId: null, partnerId: null, documentRef: null, issueTarget: null, wbsNodeId: null, crewName: null, crewId: null, machineId: null, subcontractId: null, sourceVoucherId: null, purchaseOrderId: null, inspectionId: null, reason: input.lyDo || null, note: input.ghiChu || null };
    const showPrice = canSeeStockPrice(me, warehouse.projectId);
    const pricedKinds: readonly VoucherKind[] = ['PHIEU_NHAP', 'KIEM_KE', 'DIEU_CHINH'];
    if (input.dong.some((d) => d.donGia !== undefined && d.donGia !== null)) {
      if (!showPrice) throw new ForbiddenException('Bạn không có quyền ghi đơn giá (cần quyền KHO_XEM_GIA). Hãy lập phiếu không có giá; người có quyền sẽ ghi giá.');
      if (!pricedKinds.includes(kind)) throw new BadRequestException('Phiếu xuất, hoàn, điều chuyển và trả nhà cung cấp không ghi đơn giá.');
    }

    if (kind === 'PHIEU_NHAP') {
      if (input.nhaCungCapId && !(await this.prisma.partner.findUnique({ where: { id: input.nhaCungCapId }, select: { id: true } }))) problems.push('Không tìm thấy nhà cung cấp.');
      header.partnerId = input.nhaCungCapId ?? null;
      header.documentRef = input.soChungTu || null;
    }
    // M9-10 (docs/58 mục E.2): chứng từ trả lại nhà cung cấp (TRA_NCC) liên kết biên bản kiểm nhận và đơn mua, không ghi sổ kho.
    let inspectionReturnLines = new Map<string, { materialId: string; unitCost: bigint | null; purchaseOrderLineId: string | null }>();
    let returnInspection: { id: string; lines: { voucherLineId: string; materialId: string; rejectedQuantity: { toFixed(d: number): string } }[] } | null = null;
    if (kind === 'TRA_NCC') {
      const insp = input.kiemNhanId
        ? await scoped.receiptInspection.findUnique({ where: { id: input.kiemNhanId }, include: { lines: true } })
        : null;
      if (!insp || insp.warehouseId !== warehouse.id) {
        problems.push('Phiếu trả lại nhà cung cấp (TRA_NCC) phải chỉ ra biên bản kiểm nhận thuộc kho này (kiemNhanId).');
      } else {
        returnInspection = insp;
        header.inspectionId = insp.id;
        header.sourceVoucherId = insp.voucherId;
        header.purchaseOrderId = insp.purchaseOrderId;
        header.partnerId = insp.supplierId;
        header.documentRef = input.soChungTu || insp.number;
        const origVoucher = await loadVoucher(scoped, insp.voucherId);
        const origLines = new Map((origVoucher?.lines ?? []).map((l) => [l.id, l]));
        for (const il of insp.lines) {
          const orig = origLines.get(il.voucherLineId);
          inspectionReturnLines.set(il.voucherLineId, {
            materialId: il.materialId,
            unitCost: orig?.unitCost ?? null,
            purchaseOrderLineId: orig?.purchaseOrderLineId ?? null,
          });
        }
      }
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
    } else if (kind !== 'TRA_NCC' && input.dong.some((d) => d.dongDonMuaId)) {
      problems.push('Dòng theo đơn mua chỉ dùng cho phiếu nhập có chọn đơn mua.');
    }
    const byOrder = kind === 'PHIEU_NHAP' && Boolean(header.purchaseOrderId);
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
    const wanted = input.dong.map((d) =>
      kind === 'PHIEU_HOAN'
        ? (sourceLines.get(d.dongGocId ?? '')?.materialId ?? null)
        : kind === 'TRA_NCC'
          ? (inspectionReturnLines.get(d.dongGocId ?? '')?.materialId ?? null)
          : byOrder
            ? (orderLines.get(d.dongDonMuaId ?? '')?.materialId ?? null)
            : (d.vatTuId ?? null),
    );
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
      if (kind === 'TRA_NCC' && !materialId) return void problems.push(`${at}: phải chỉ ra dòng phiếu nhập thuộc biên bản kiểm nhận (dongGocId).`);
      if (byOrder && !materialId) return void problems.push(`${at}: phải chỉ ra dòng của đơn mua (dongDonMuaId).`);
      if (!material) return void problems.push(`${at}: không tìm thấy vật tư.`);
      if (!material.active && !existing.some((l) => l.materialId === material.id)) return void problems.push(`${at}: vật tư "${material.name}" đã ngừng dùng.`);
      // M32-12 (docs/67 mục 4.7 điểm 1): nhập theo mét dài — kg = mét × đơn trọng (tấn = kg ÷ 1.000), làm tròn một lần; chụp đơn trọng.
      let unitWeightUsed: bigint | null = null;
      if (d.soMetDai != null) {
        const weight = material.unitWeightKgPerM ? scaled(material.unitWeightKgPerM) : 0n;
        if (weight <= 0n) return void problems.push(`${at}: vật tư "${material.name}" chưa có đơn trọng nên không nhập theo mét dài được.`);
        if (kgPerUnit(material.unit) === null) return void problems.push(`${at}: ${MASS_UNIT_ERROR}`);
        unitWeightUsed = weight;
        d.soLuong = lengthToQuantity(d.soMetDai, weight, material.unit);
      }
      if (d.soLuong === undefined) return void problems.push(`${at}: phải ghi số lượng.`);
      const zeroOk = kind === 'KIEM_KE' || (kind === 'PHIEU_NHAP' && allowZeroAccepted);
      if (zeroOk ? d.soLuong < 0n : kind === 'DIEU_CHINH' ? d.soLuong === 0n : d.soLuong <= 0n) {
        return void problems.push(`${at}: ${zeroOk ? 'số lượng không được âm' : kind === 'DIEU_CHINH' ? 'số lượng điều chỉnh phải khác 0' : 'số lượng phải lớn hơn 0'}.`);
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
      const retInfo = kind === 'TRA_NCC' ? inspectionReturnLines.get(d.dongGocId ?? '') : undefined;
      const unitCost = kind === 'TRA_NCC'
        ? (retInfo?.unitCost ?? null)
        : byOrder
          ? orderLines.get(d.dongDonMuaId!)!.unitCost
          : !pricedKinds.includes(kind)
            ? null
            : showPrice
              ? (d.donGia ?? null)
              : old && old.materialId === material.id
                ? old.unitCost
                : null;
      lines.push({
        materialId: material.id, quantity: formatQuantity(d.soLuong), documentQuantity: kind === 'PHIEU_NHAP' && d.soLuongChungTu != null ? formatQuantity(d.soLuongChungTu) : null, unitCost,
        lotNumber: d.soLo || null, boqLineKey: d.dongBoqKey ?? null, sourceLineId: kind === 'PHIEU_HOAN' || kind === 'TRA_NCC' ? (d.dongGocId ?? null) : null, purchaseOrderLineId: kind === 'TRA_NCC' ? (retInfo?.purchaseOrderLineId ?? null) : byOrder ? d.dongDonMuaId! : null, workOrderId: kind === 'PHIEU_XUAT' && header.issueTarget === 'MAY_THI_CONG' ? (d.lenhSuaChuaId ?? null) : null, note: d.ghiChu || null, sortOrder: i,
        inputLengthM: unitWeightUsed !== null && d.soMetDai != null ? formatQuantity(d.soMetDai) : null, unitWeightUsed: unitWeightUsed !== null ? formatQuantity(unitWeightUsed) : null,
      });
    });
    if (kind === 'TRA_NCC' && returnInspection) {
      problems.push(...(await this.supplierReturnProblems(scoped, returnInspection, input.dong.map((d) => ({ sourceLineId: d.dongGocId ?? null, quantity: d.soLuong ?? 0n })), excludeVoucherId)));
    }
    if (kind === 'KIEM_KE' && new Set(lines.map((l) => l.materialId)).size !== lines.length) problems.push('Phiếu kiểm kê: mỗi vật tư chỉ ghi một dòng.');
    // M31-11b (docs/64 mục 4.7): xuất thành công cụ dụng cụ — vật tư phải gắn loại công cụ; loại theo cái thì số lượng nguyên.
    if (kind === 'PHIEU_XUAT' && header.issueTarget === 'CONG_CU') {
      problems.push(...(await toolIssueProblems(this.prisma, lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity, materialName: materials.get(l.materialId)?.name })))));
    }
    if (problems.length) throw new BadRequestException({ message: 'Phiếu chưa hợp lệ.', chiTiet: problems });
    return { header, lines };
  }
}

function assertDraft(voucher: { status: string }): void {
  if (voucher.status !== 'NHAP') throw new ConflictException('Phiếu đã ghi sổ nên không sửa, không xóa được. Nếu sai, hãy lập phiếu điều chỉnh.');
}
