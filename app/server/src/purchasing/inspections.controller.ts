// M9-10 (docs/58 mục E.2, E.3, E.4; PL-06): biên bản kiểm nhận hàng về trên phiếu nhập nháp và tạo chứng từ trả lại nhà cung cấp (TRA_NCC).
// - Biên bản kiểm nhận gắn 1–1 với một phiếu nhập kho (PHIEU_NHAP) đang ở trạng thái nháp.
// - Khi lưu biên bản: số lượng dòng phiếu nhập được đồng bộ bằng số lượng đạt (acceptedQuantity); số lượng theo phiếu giao lưu ở documentQuantity.
// - Phần không đạt bắt buộc chọn lý do (SAI_QUY_CACH, HU_HONG, THIEU_CHUNG_TU, KHAC), không vào sổ kho; trả lại qua phiếu TRA_NCC.
// - Chất lượng CHUA_KIEM (chờ thí nghiệm): vẫn ghi sổ được kèm cảnh báo, và cảnh báo tiếp khi xuất dùng cho nghiệm thu (PL-06); cập nhật kết quả sau khi có thí nghiệm qua PUT /kiem-nhan/:id/chat-luong.
// - Không lộ đơn giá, giá trị cho người không có quyền KHO_XEM_GIA (biên bản kiểm nhận không trả đơn giá).
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { loadVoucher, materialsById, scaled, voucherOr404, voucherView, canSeeStockPrice } from '../stock/stock-queries.js';
import { NUMBER_PREFIX } from '../stock/stock-vouchers.controller.js';
import {
  INSPECTION_OVERALL_RESULTS,
  INSPECTION_QUALITY_STATUSES,
  INSPECTION_REJECT_REASONS,
  pendingTestInspectionWarnings,
  validateInspectionLines,
  type InspectionOverallResultValue,
} from './inspection-calc.js';
import { partnerNames } from './supplier-queries.js';

const zNonNegativeQty = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? -1n) >= 0n, 'Số lượng phải là số không âm, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);

const zPositiveQty = zNonNegativeQty.refine((v) => v > 0n, 'Số lượng phải lớn hơn 0.');

const zDateTime = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .transform((v) => (v.length === 10 ? new Date(`${v}T00:00:00.000Z`) : new Date(v)));

const zOptText = (max: number) => z.string().trim().max(max).nullable().optional();

const InspectionLineInput = z.object({
  dongPhieuNhapId: zUuid,
  soLuongGiao: zPositiveQty,
  soLuongDat: zNonNegativeQty,
  soLuongKhongDat: zNonNegativeQty,
  lyDoKhongDat: z.enum(INSPECTION_REJECT_REASONS).nullable().optional(),
  ghiChuKhongDat: zOptText(1000),
  tinhTrangBaoBi: zOptText(500),
  chatLuong: z.enum(INSPECTION_QUALITY_STATUSES).default('DAT'),
  hoSoVatLieuId: zUuid.nullable().optional(),
  ghiChu: zOptText(1000),
});

const InspectionInput = z.object({
  ngayGio: zDateTime.optional(),
  diaDiem: zOptText(300),
  thanhPhanNoiBoIds: z.array(zUuid).max(50).optional().default([]),
  daiDienNhaCungCap: zOptText(200),
  tuVanGiamSat: zOptText(200),
  ghiChu: zOptText(2000),
  dong: z.array(InspectionLineInput).min(1, 'Biên bản kiểm nhận phải có ít nhất một dòng.').max(500),
});

const QualityUpdateInput = z.object({
  dong: z
    .array(
      z.object({
        dongKiemNhanId: zUuid,
        chatLuong: z.enum(INSPECTION_QUALITY_STATUSES),
        hoSoVatLieuId: zUuid.nullable().optional(),
        ghiChu: zOptText(1000),
      }),
    )
    .min(1),
});

const ReturnVoucherInput = z.object({
  ngay: zDate.optional(),
  soChungTu: zOptText(200),
  lyDo: zOptText(1000),
  ghiChu: zOptText(1000),
  xacNhanNgay: z.boolean().optional().default(false),
  dong: z
    .array(
      z.object({
        dongPhieuNhapId: zUuid,
        soLuong: zPositiveQty,
        ghiChu: zOptText(500),
      }),
    )
    .min(1)
    .max(500)
    .optional(),
});

// Ảnh hiện trường (có dấu thời gian/tọa độ M22-6 khi có) và tệp phiếu giao đính vào biên bản kiểm nhận.
registerAttachable(
  'ReceiptInspection',
  ['KIEM_NHAN_LAP', 'KHO_NHAP_XUAT'],
  async (s, id) => (await s.receiptInspection.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null,
);

function loadInspection(db: ScopedPrisma, id: string) {
  return db.receiptInspection.findUnique({
    where: { id },
    include: { lines: { orderBy: { sortOrder: 'asc' } } },
  });
}
type InspectionRow = NonNullable<Awaited<ReturnType<typeof loadInspection>>>;

async function inspectionOr404(scoped: ScopedPrisma, id: string): Promise<InspectionRow> {
  const row = zUuid.safeParse(id).success ? await loadInspection(scoped, id) : null;
  if (!row) throw new NotFoundException('Không tìm thấy biên bản kiểm nhận.');
  return row;
}

function canViewInspection(me: UserContext, projectId: string | null): boolean {
  return (
    can(me, 'KIEM_NHAN_LAP', projectId) ||
    can(me, 'KHO_XEM', projectId) ||
    can(me, 'DON_MUA_XEM', projectId) ||
    can(me, 'HO_SO_VAT_LIEU_SUA', projectId)
  );
}

@Controller()
export class InspectionsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/kiem-nhan')
  async list(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('donMuaId') purchaseOrderId?: string,
    @Query('nhaCungCapId') supplierId?: string,
    @Query('ketQua') overallResult?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    if (!canViewInspection(me, projectId)) requirePermission(me, 'KHO_XEM', projectId);

    const rows = await scoped.receiptInspection.findMany({
      where: {
        projectId,
        ...(purchaseOrderId && zUuid.safeParse(purchaseOrderId).success ? { purchaseOrderId } : {}),
        ...(supplierId && zUuid.safeParse(supplierId).success ? { supplierId } : {}),
        ...((INSPECTION_OVERALL_RESULTS as readonly string[]).includes(overallResult ?? '')
          ? { overallResult: overallResult as InspectionOverallResultValue }
          : {}),
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ inspectedAt: 'desc' }, { createdAt: 'desc' }],
      take: 1000,
    });
    return this.listViews(scoped, rows);
  }

  @Get('phieu-kho/:voucherId/kiem-nhan')
  async byVoucher(@CurrentUser() me: UserContext, @Param('voucherId') voucherId: string) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, voucherId);
    if (!canViewInspection(me, voucher.projectId)) requirePermission(me, 'KHO_XEM', voucher.projectId);
    const row = await scoped.receiptInspection.findUnique({
      where: { voucherId: voucher.id },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!row) throw new NotFoundException('Phiếu nhập chưa có biên bản kiểm nhận.');
    return this.detailView(scoped, row);
  }

  @Get('kiem-nhan/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await inspectionOr404(scoped, id);
    if (!canViewInspection(me, row.projectId)) requirePermission(me, 'KHO_XEM', row.projectId);
    return this.detailView(scoped, row);
  }

  /** Lập biên bản kiểm nhận trên phiếu nhập kho ở trạng thái nháp (M9-10, docs/58 mục E.2, E.3). */
  @Post('phieu-kho/:voucherId/kiem-nhan')
  async create(@CurrentUser() me: UserContext, @Param('voucherId') voucherId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, voucherId);
    requirePermission(me, 'KIEM_NHAN_LAP', voucher.projectId);
    this.assertReceiptDraft(voucher);
    if (await scoped.receiptInspection.findUnique({ where: { voucherId: voucher.id }, select: { id: true } })) {
      throw new ConflictException('Phiếu nhập này đã có biên bản kiểm nhận. Hãy sửa biên bản đang có.');
    }
    const warehouse = await scoped.warehouse.findUnique({ where: { id: voucher.warehouseId } });
    if (!warehouse) throw new NotFoundException('Không tìm thấy kho của phiếu nhập.');
    const input = parseInput(InspectionInput, body);
    const prepared = await this.validateAndPrepare(scoped, voucher, input);

    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id = ${warehouse.id}::uuid FOR UPDATE`;
      const freshVoucher = await tx.stockVoucher.findUnique({ where: { id: voucher.id }, select: { status: true } });
      if (!freshVoucher || freshVoucher.status !== 'NHAP') {
        throw new ConflictException('Phiếu nhập đã ghi sổ hoặc bị xóa, không lập biên bản kiểm nhận được.');
      }
      const seq = ((await tx.receiptInspection.aggregate({ where: { warehouseId: warehouse.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const number = `BBKN-${warehouse.code}-${String(seq).padStart(4, '0')}`;
      const inspection = await tx.receiptInspection.create({
        data: {
          projectId: voucher.projectId,
          warehouseId: warehouse.id,
          voucherId: voucher.id,
          purchaseOrderId: voucher.purchaseOrderId,
          supplierId: voucher.partnerId,
          seq,
          number,
          inspectedAt: input.ngayGio ?? new Date(),
          location: input.diaDiem || null,
          internalMemberIds: prepared.internalMemberIds,
          supplierRepName: input.daiDienNhaCungCap || null,
          supervisorName: input.tuVanGiamSat || null,
          overallResult: prepared.overallResult,
          note: input.ghiChu || null,
          createdById: me.userId,
          lines: {
            create: prepared.lines.map((l) => ({
              projectId: voucher.projectId,
              voucherLineId: l.voucherLineId,
              materialId: l.materialId,
              deliveredQuantity: formatQuantity(l.deliveredQuantity),
              acceptedQuantity: formatQuantity(l.acceptedQuantity),
              rejectedQuantity: formatQuantity(l.rejectedQuantity),
              rejectReason: l.rejectReason,
              rejectNote: l.rejectNote,
              packagingCondition: l.packagingCondition,
              qualityStatus: l.qualityStatus,
              materialDossierId: l.materialDossierId,
              note: l.note,
              sortOrder: l.sortOrder,
            })),
          },
        },
      });
      // Đồng bộ số lượng dòng phiếu nhập = số lượng đạt; số lượng giao lưu vào documentQuantity.
      for (const l of prepared.lines) {
        await tx.stockVoucherLine.update({
          where: { id: l.voucherLineId },
          data: {
            quantity: formatQuantity(l.acceptedQuantity),
            documentQuantity: formatQuantity(l.deliveredQuantity),
          },
        });
        if (l.materialDossierId) {
          await tx.materialDossier.updateMany({
            where: { id: l.materialDossierId, stockVoucherId: null },
            data: { stockVoucherId: voucher.id },
          });
        }
      }
      await writeAudit(tx, {
        entityType: 'ReceiptInspection',
        entityId: inspection.id,
        action: 'LAP',
        projectId: voucher.projectId,
        userId: me.userId,
        after: { so: number, phieuNhapId: voucher.id, ketQuaChung: prepared.overallResult, soDong: prepared.lines.length },
      });
      return inspection;
    });

    return this.detailView(scoped, await inspectionOr404(scoped, created.id));
  }

  /** Sửa biên bản kiểm nhận khi phiếu nhập vẫn đang ở trạng thái nháp. */
  @Put('phieu-kho/:voucherId/kiem-nhan')
  async update(@CurrentUser() me: UserContext, @Param('voucherId') voucherId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, voucherId);
    requirePermission(me, 'KIEM_NHAN_LAP', voucher.projectId);
    this.assertReceiptDraft(voucher);
    const existing = await scoped.receiptInspection.findUnique({ where: { voucherId: voucher.id }, include: { lines: true } });
    if (!existing) throw new NotFoundException('Phiếu nhập chưa có biên bản kiểm nhận để sửa.');
    const input = parseInput(InspectionInput, body);
    const prepared = await this.validateAndPrepare(scoped, voucher, input);

    // Nếu đã có phiếu TRA_NCC gắn với biên bản này, số lượng không đạt mới không được nhỏ hơn số đã lập trả.
    const existingReturns = await scoped.stockVoucherLine.findMany({
      where: { voucher: { kind: 'TRA_NCC', inspectionId: existing.id } },
      select: { sourceLineId: true, quantity: true },
    });
    if (existingReturns.length) {
      const returnedByLine = new Map<string, bigint>();
      for (const r of existingReturns) {
        if (r.sourceLineId) returnedByLine.set(r.sourceLineId, (returnedByLine.get(r.sourceLineId) ?? 0n) + scaled(r.quantity));
      }
      const retProblems: string[] = [];
      for (const l of prepared.lines) {
        const ret = returnedByLine.get(l.voucherLineId) ?? 0n;
        if (l.rejectedQuantity < ret) {
          retProblems.push(`Số lượng không đạt mới (${formatQuantity(l.rejectedQuantity)}) nhỏ hơn số đã lập phiếu trả nhà cung cấp (${formatQuantity(ret)}).`);
        }
      }
      if (retProblems.length) throw new ConflictException({ message: 'Không sửa được biên bản kiểm nhận do đã có phiếu trả nhà cung cấp.', chiTiet: retProblems });
    }

    await scoped.$transaction(async (tx) => {
      await tx.receiptInspectionLine.deleteMany({ where: { inspectionId: existing.id } });
      await tx.receiptInspection.update({
        where: { id: existing.id },
        data: {
          inspectedAt: input.ngayGio ?? existing.inspectedAt,
          location: input.diaDiem === undefined ? existing.location : (input.diaDiem || null),
          internalMemberIds: prepared.internalMemberIds,
          supplierRepName: input.daiDienNhaCungCap === undefined ? existing.supplierRepName : (input.daiDienNhaCungCap || null),
          supervisorName: input.tuVanGiamSat === undefined ? existing.supervisorName : (input.tuVanGiamSat || null),
          overallResult: prepared.overallResult,
          note: input.ghiChu === undefined ? existing.note : (input.ghiChu || null),
          lines: {
            create: prepared.lines.map((l) => ({
              projectId: voucher.projectId,
              voucherLineId: l.voucherLineId,
              materialId: l.materialId,
              deliveredQuantity: formatQuantity(l.deliveredQuantity),
              acceptedQuantity: formatQuantity(l.acceptedQuantity),
              rejectedQuantity: formatQuantity(l.rejectedQuantity),
              rejectReason: l.rejectReason,
              rejectNote: l.rejectNote,
              packagingCondition: l.packagingCondition,
              qualityStatus: l.qualityStatus,
              materialDossierId: l.materialDossierId,
              note: l.note,
              sortOrder: l.sortOrder,
            })),
          },
        },
      });
      for (const l of prepared.lines) {
        await tx.stockVoucherLine.update({
          where: { id: l.voucherLineId },
          data: {
            quantity: formatQuantity(l.acceptedQuantity),
            documentQuantity: formatQuantity(l.deliveredQuantity),
          },
        });
        if (l.materialDossierId) {
          await tx.materialDossier.updateMany({
            where: { id: l.materialDossierId, stockVoucherId: null },
            data: { stockVoucherId: voucher.id },
          });
        }
      }
      await writeAudit(tx, {
        entityType: 'ReceiptInspection',
        entityId: existing.id,
        action: 'SUA',
        projectId: voucher.projectId,
        userId: me.userId,
        before: { ketQuaChung: existing.overallResult },
        after: { ketQuaChung: prepared.overallResult, soDong: prepared.lines.length },
      });
    });

    return this.detailView(scoped, await inspectionOr404(scoped, existing.id));
  }

  /** Xóa biên bản kiểm nhận khi phiếu nhập còn nháp và chưa có phiếu trả nhà cung cấp; khôi phục số lượng phiếu nhập về số lượng giao. */
  @Delete('phieu-kho/:voucherId/kiem-nhan')
  async remove(@CurrentUser() me: UserContext, @Param('voucherId') voucherId: string) {
    const scoped = this.prisma.forUser(me);
    const voucher = await voucherOr404(scoped, voucherId);
    requirePermission(me, 'KIEM_NHAN_LAP', voucher.projectId);
    this.assertReceiptDraft(voucher);
    const existing = await scoped.receiptInspection.findUnique({ where: { voucherId: voucher.id }, include: { lines: true } });
    if (!existing) throw new NotFoundException('Phiếu nhập chưa có biên bản kiểm nhận.');
    const returnCount = await scoped.stockVoucher.count({ where: { kind: 'TRA_NCC', inspectionId: existing.id } });
    if (returnCount > 0) {
      throw new ConflictException('Biên bản kiểm nhận đã có phiếu trả lại nhà cung cấp (TRA_NCC), không xóa được.');
    }
    await scoped.$transaction(async (tx) => {
      for (const l of existing.lines) {
        await tx.stockVoucherLine.update({
          where: { id: l.voucherLineId },
          data: { quantity: formatQuantity(scaled(l.deliveredQuantity)) },
        });
      }
      await tx.receiptInspection.delete({ where: { id: existing.id } });
      await writeAudit(tx, {
        entityType: 'ReceiptInspection',
        entityId: existing.id,
        action: 'XOA',
        projectId: voucher.projectId,
        userId: me.userId,
        before: { so: existing.number, phieuNhapId: voucher.id },
      });
    });
    return { daXoa: true };
  }

  /**
   * Cập nhật kết quả chất lượng (ví dụ từ CHUA_KIEM sau khi có kết quả thí nghiệm) và/hoặc gắn hồ sơ vật liệu M6.
   * Cho phép cập nhật kể cả sau khi phiếu nhập đã ghi sổ — không làm thay đổi số lượng tồn kho.
   */
  @Put('kiem-nhan/:id/chat-luong')
  async updateQuality(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const inspection = await inspectionOr404(scoped, id);
    if (!can(me, 'KIEM_NHAN_LAP', inspection.projectId) && !can(me, 'HO_SO_VAT_LIEU_SUA', inspection.projectId)) {
      requirePermission(me, 'KIEM_NHAN_LAP', inspection.projectId);
    }
    const input = parseInput(QualityUpdateInput, body);
    const lineById = new Map(inspection.lines.map((l) => [l.id, l]));
    const problems: string[] = [];
    for (const item of input.dong) {
      const line = lineById.get(item.dongKiemNhanId);
      if (!line) {
        problems.push('Có dòng không thuộc biên bản kiểm nhận này.');
        continue;
      }
      if (item.hoSoVatLieuId) {
        if (!inspection.projectId) {
          problems.push('Kho công ty không gắn hồ sơ vật liệu theo dự án.');
        } else {
          const dossier = await scoped.materialDossier.findFirst({
            where: { id: item.hoSoVatLieuId, projectId: inspection.projectId, cancelledAt: null },
            select: { id: true, materialId: true, stockVoucherId: true },
          });
          if (!dossier) problems.push('Không tìm thấy hồ sơ vật liệu còn hiệu lực trong dự án.');
          else if (dossier.materialId !== line.materialId) problems.push('Hồ sơ vật liệu không cùng vật tư với dòng kiểm nhận.');
          else if (dossier.stockVoucherId && dossier.stockVoucherId !== inspection.voucherId) {
            problems.push('Hồ sơ vật liệu đang gắn với phiếu nhập khác.');
          }
        }
      }
    }
    if (problems.length) throw new BadRequestException({ message: 'Chưa cập nhật được kết quả chất lượng.', chiTiet: problems });

    await scoped.$transaction(async (tx) => {
      for (const item of input.dong) {
        await tx.receiptInspectionLine.update({
          where: { id: item.dongKiemNhanId },
          data: {
            qualityStatus: item.chatLuong,
            ...(item.hoSoVatLieuId !== undefined ? { materialDossierId: item.hoSoVatLieuId } : {}),
            ...(item.ghiChu !== undefined ? { note: item.ghiChu || null } : {}),
          },
        });
        if (item.hoSoVatLieuId) {
          await tx.materialDossier.updateMany({
            where: { id: item.hoSoVatLieuId, stockVoucherId: null },
            data: { stockVoucherId: inspection.voucherId },
          });
        }
      }
      await writeAudit(tx, {
        entityType: 'ReceiptInspection',
        entityId: inspection.id,
        action: 'CAP_NHAT_CHAT_LUONG',
        projectId: inspection.projectId,
        userId: me.userId,
        after: { dong: input.dong },
      });
    });

    return this.detailView(scoped, await inspectionOr404(scoped, inspection.id));
  }

  /**
   * Lập chứng từ trả lại nhà cung cấp (loại phiếu kho TRA_NCC — không ghi nhập/xuất sổ kho) cho phần hàng không đạt trên biên bản kiểm nhận.
   * Nếu không truyền `dong`, mặc định lấy toàn bộ phần không đạt còn lại chưa lập phiếu trả.
   */
  @Post('kiem-nhan/:id/phieu-tra-ncc')
  async createReturnVoucher(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const inspection = await inspectionOr404(scoped, id);
    if (!can(me, 'KHO_NHAP_XUAT', inspection.projectId) && !can(me, 'KIEM_NHAN_LAP', inspection.projectId)) {
      requirePermission(me, 'KHO_NHAP_XUAT', inspection.projectId);
    }
    const warehouse = await scoped.warehouse.findUnique({ where: { id: inspection.warehouseId } });
    if (!warehouse) throw new NotFoundException('Không tìm thấy kho của biên bản kiểm nhận.');
    const origVoucher = await loadVoucher(scoped, inspection.voucherId);
    if (!origVoucher) throw new NotFoundException('Không tìm thấy phiếu nhập gốc của biên bản kiểm nhận.');
    const input = parseInput(ReturnVoucherInput, body ?? {});

    // Số đã lập trả ở các phiếu TRA_NCC khác của biên bản này.
    const existingReturns = await scoped.stockVoucherLine.findMany({
      where: { voucher: { kind: 'TRA_NCC', inspectionId: inspection.id } },
      select: { sourceLineId: true, quantity: true },
    });
    const returnedByLine = new Map<string, bigint>();
    for (const r of existingReturns) {
      if (r.sourceLineId) returnedByLine.set(r.sourceLineId, (returnedByLine.get(r.sourceLineId) ?? 0n) + scaled(r.quantity));
    }

    const origLineMap = new Map(origVoucher.lines.map((l) => [l.id, l]));
    const inspLineMap = new Map(inspection.lines.map((l) => [l.voucherLineId, l]));
    const materials = await materialsById(scoped, inspection.lines.map((l) => l.materialId));

    const requestedLines = input.dong
      ? input.dong
      : inspection.lines
          .map((il) => {
            const left = scaled(il.rejectedQuantity) - (returnedByLine.get(il.voucherLineId) ?? 0n);
            return left > 0n
              ? {
                  dongPhieuNhapId: il.voucherLineId,
                  soLuong: left,
                  ghiChu: il.rejectNote ?? (il.rejectReason ? `Không đạt: ${il.rejectReason}` : null),
                }
              : null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

    if (!requestedLines.length) {
      throw new ConflictException('Biên bản kiểm nhận không còn phần hàng không đạt nào chưa lập phiếu trả lại nhà cung cấp.');
    }

    const problems: string[] = [];
    const seen = new Map<string, bigint>();
    for (const item of requestedLines) {
      const il = inspLineMap.get(item.dongPhieuNhapId);
      if (!il) {
        problems.push('Có dòng không thuộc biên bản kiểm nhận này.');
        continue;
      }
      seen.set(item.dongPhieuNhapId, (seen.get(item.dongPhieuNhapId) ?? 0n) + item.soLuong);
    }
    for (const [vLineId, qty] of seen) {
      const il = inspLineMap.get(vLineId)!;
      const rejected = scaled(il.rejectedQuantity);
      const prev = returnedByLine.get(vLineId) ?? 0n;
      const left = rejected - prev > 0n ? rejected - prev : 0n;
      const name = materials.get(il.materialId)?.name ?? 'Vật tư';
      if (qty > left) {
        problems.push(`${name}: số lượng trả (${formatQuantity(qty)}) vượt phần không đạt còn lại (${formatQuantity(left)}).`);
      }
    }
    if (problems.length) throw new BadRequestException({ message: 'Phiếu trả lại nhà cung cấp chưa hợp lệ.', chiTiet: problems });

    const returnDate = input.ngay ?? new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id = ${warehouse.id}::uuid FOR UPDATE`;
      const last = await tx.stockVoucher.aggregate({ where: { warehouseId: warehouse.id, kind: 'TRA_NCC' }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const number = `${NUMBER_PREFIX.TRA_NCC}-${warehouse.code}-${String(seq).padStart(4, '0')}`;
      const voucher = await tx.stockVoucher.create({
        data: {
          projectId: warehouse.projectId,
          warehouseId: warehouse.id,
          kind: 'TRA_NCC',
          seq,
          number,
          status: input.xacNhanNgay ? 'DA_GHI_SO' : 'NHAP',
          date: returnDate,
          partnerId: inspection.supplierId,
          purchaseOrderId: inspection.purchaseOrderId,
          sourceVoucherId: inspection.voucherId,
          inspectionId: inspection.id,
          documentRef: input.soChungTu || inspection.number,
          reason: input.lyDo || `Trả lại hàng không đạt theo biên bản kiểm nhận ${inspection.number}`,
          note: input.ghiChu || null,
          createdById: me.userId,
          ...(input.xacNhanNgay ? { postedById: me.userId, postedAt: new Date() } : {}),
          lines: {
            create: requestedLines.map((item, i) => {
              const il = inspLineMap.get(item.dongPhieuNhapId)!;
              const orig = origLineMap.get(item.dongPhieuNhapId);
              return {
                projectId: warehouse.projectId,
                materialId: il.materialId,
                quantity: formatQuantity(item.soLuong),
                unitCost: orig?.unitCost ?? null,
                value: input.xacNhanNgay ? 0n : null,
                sourceLineId: item.dongPhieuNhapId,
                purchaseOrderLineId: orig?.purchaseOrderLineId ?? null,
                note: item.ghiChu || null,
                sortOrder: i,
              };
            }),
          },
        },
      });
      await writeAudit(tx, {
        entityType: 'StockVoucher',
        entityId: voucher.id,
        action: input.xacNhanNgay ? 'LAP_VA_XAC_NHAN_TRA_NCC' : 'LAP_TRA_NCC',
        projectId: warehouse.projectId,
        userId: me.userId,
        after: { soPhieu: number, kiemNhanId: inspection.id, soDong: requestedLines.length },
      });
      return voucher;
    });

    const loaded = await voucherOr404(scoped, created.id);
    return voucherView(scoped, loaded, canSeeStockPrice(me, loaded.projectId));
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private assertReceiptDraft(voucher: { kind: string; status: string }): void {
    if (voucher.kind !== 'PHIEU_NHAP') {
      throw new BadRequestException('Biên bản kiểm nhận chỉ lập trên phiếu nhập kho (PHIEU_NHAP).');
    }
    if (voucher.status !== 'NHAP') {
      throw new ConflictException('Phiếu nhập đã ghi sổ, không lập hoặc sửa biên bản kiểm nhận được.');
    }
  }

  private async validateAndPrepare(
    scoped: ScopedPrisma,
    voucher: Awaited<ReturnType<typeof voucherOr404>>,
    input: z.infer<typeof InspectionInput>,
  ) {
    const voucherLineMap = new Map(voucher.lines.map((l) => [l.id, l]));
    const materials = await materialsById(scoped, voucher.lines.map((l) => l.materialId));
    const problems: string[] = [];

    // Kiểm tra thành phần nội bộ là người dùng có thật.
    const internalMemberIds = [...new Set(input.thanhPhanNoiBoIds)];
    if (internalMemberIds.length) {
      const existingUsers = await this.prisma.user.findMany({ where: { id: { in: internalMemberIds } }, select: { id: true } });
      if (existingUsers.length !== internalMemberIds.length) {
        problems.push('Có người dùng trong thành phần kiểm nhận không tồn tại.');
      }
    }

    // Mỗi dòng của phiếu nhập phải có đúng một dòng trong biên bản kiểm nhận.
    const seen = new Set<string>();
    for (const d of input.dong) {
      if (!voucherLineMap.has(d.dongPhieuNhapId)) {
        problems.push('Có dòng kiểm nhận không thuộc phiếu nhập này.');
      } else if (seen.has(d.dongPhieuNhapId)) {
        problems.push('Trùng dòng phiếu nhập trong biên bản kiểm nhận.');
      } else {
        seen.add(d.dongPhieuNhapId);
      }
    }
    if (seen.size !== voucher.lines.length) {
      problems.push(`Biên bản kiểm nhận phải ghi đủ cả ${voucher.lines.length} dòng của phiếu nhập.`);
    }

    // Kiểm tra liên kết hồ sơ vật liệu M6 (nếu có).
    const dossierIds = [...new Set(input.dong.map((d) => d.hoSoVatLieuId).filter((v): v is string => Boolean(v)))];
    const dossierMap = new Map(
      dossierIds.length && voucher.projectId
        ? (
            await scoped.materialDossier.findMany({
              where: { id: { in: dossierIds }, projectId: voucher.projectId, cancelledAt: null },
              select: { id: true, materialId: true, stockVoucherId: true },
            })
          ).map((d) => [d.id, d])
        : [],
    );

    const checkInputs = input.dong.map((d, idx) => {
      const vl = voucherLineMap.get(d.dongPhieuNhapId);
      const material = vl ? materials.get(vl.materialId) : undefined;
      if (d.hoSoVatLieuId) {
        if (!voucher.projectId) {
          problems.push(`Dòng ${idx + 1}: kho công ty không liên kết hồ sơ vật liệu theo dự án.`);
        } else {
          const dossier = dossierMap.get(d.hoSoVatLieuId);
          if (!dossier) problems.push(`Dòng ${idx + 1}: không tìm thấy hồ sơ vật liệu còn hiệu lực trong dự án.`);
          else if (vl && dossier.materialId !== vl.materialId) problems.push(`Dòng ${idx + 1}: hồ sơ vật liệu không cùng vật tư với dòng phiếu nhập.`);
          else if (dossier.stockVoucherId && dossier.stockVoucherId !== voucher.id) {
            problems.push(`Dòng ${idx + 1}: hồ sơ vật liệu đang gắn với phiếu nhập khác.`);
          }
        }
      }
      return {
        voucherLineId: d.dongPhieuNhapId,
        materialName: material?.name ?? 'Vật tư',
        deliveredQuantity: d.soLuongGiao,
        acceptedQuantity: d.soLuongDat,
        rejectedQuantity: d.soLuongKhongDat,
        rejectReason: d.soLuongKhongDat > 0n ? (d.lyDoKhongDat ?? null) : null,
        qualityStatus: d.chatLuong,
      };
    });

    const validation = validateInspectionLines(checkInputs);
    problems.push(...validation.problems);
    if (problems.length) {
      throw new BadRequestException({ message: 'Biên bản kiểm nhận chưa hợp lệ.', chiTiet: problems });
    }

    const lines = input.dong.map((d, i) => {
      const vl = voucherLineMap.get(d.dongPhieuNhapId)!;
      return {
        voucherLineId: vl.id,
        materialId: vl.materialId,
        deliveredQuantity: d.soLuongGiao,
        acceptedQuantity: d.soLuongDat,
        rejectedQuantity: d.soLuongKhongDat,
        rejectReason: d.soLuongKhongDat > 0n ? (d.lyDoKhongDat ?? null) : null,
        rejectNote: d.soLuongKhongDat > 0n ? (d.ghiChuKhongDat || null) : null,
        packagingCondition: d.tinhTrangBaoBi || null,
        qualityStatus: d.chatLuong,
        materialDossierId: d.hoSoVatLieuId ?? null,
        note: d.ghiChu || null,
        sortOrder: i,
      };
    });

    return { internalMemberIds, overallResult: validation.overallResult, lines };
  }

  private async listViews(scoped: ScopedPrisma, rows: InspectionRow[]) {
    if (!rows.length) return [];
    const voucherIds = [...new Set(rows.map((r) => r.voucherId))];
    const orderIds = [...new Set(rows.map((r) => r.purchaseOrderId).filter((v): v is string => Boolean(v)))];
    const supplierIds = [...new Set(rows.map((r) => r.supplierId).filter((v): v is string => Boolean(v)))];
    const [vouchers, orders, suppliers] = await Promise.all([
      scoped.stockVoucher.findMany({ where: { id: { in: voucherIds } }, select: { id: true, number: true, status: true, date: true } }),
      orderIds.length ? scoped.purchaseOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, number: true } }) : [],
      partnerNames(this.prisma, supplierIds),
    ]);
    const vMap = new Map(vouchers.map((v) => [v.id, v]));
    const oMap = new Map(orders.map((o) => [o.id, o]));
    return rows.map((r) => {
      const v = vMap.get(r.voucherId);
      const o = r.purchaseOrderId ? oMap.get(r.purchaseOrderId) : undefined;
      return {
        id: r.id,
        projectId: r.projectId,
        khoId: r.warehouseId,
        so: r.number,
        phieuNhapId: r.voucherId,
        soPhieuNhap: v?.number ?? null,
        trangThaiPhieuNhap: v?.status ?? null,
        donMuaId: r.purchaseOrderId,
        soDonMua: o?.number ?? null,
        nhaCungCapId: r.supplierId,
        tenNhaCungCap: r.supplierId ? (suppliers.get(r.supplierId) ?? null) : null,
        ngayGio: r.inspectedAt,
        diaDiem: r.location,
        ketQuaChung: r.overallResult,
        soDong: r.lines.length,
        coKhongDat: r.lines.some((l) => scaled(l.rejectedQuantity) > 0n),
        coChoThiNghiem: r.lines.some((l) => l.qualityStatus === 'CHUA_KIEM'),
        lapLuc: r.createdAt,
      };
    });
  }

  private async detailView(scoped: ScopedPrisma, row: InspectionRow) {
    const materialIds = row.lines.map((l) => l.materialId);
    const dossierIds = row.lines.map((l) => l.materialDossierId).filter((v): v is string => Boolean(v));
    const userIds = [...new Set([...row.internalMemberIds, ...(row.createdById ? [row.createdById] : [])])];

    const [materials, voucher, order, suppliers, users, dossiers, returnVouchers] = await Promise.all([
      materialsById(scoped, materialIds),
      scoped.stockVoucher.findUnique({ where: { id: row.voucherId }, select: { id: true, number: true, status: true, date: true } }),
      row.purchaseOrderId ? scoped.purchaseOrder.findUnique({ where: { id: row.purchaseOrderId }, select: { id: true, number: true, status: true } }) : null,
      row.supplierId ? partnerNames(this.prisma, [row.supplierId]) : new Map<string, string>(),
      userIds.length ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [],
      dossierIds.length
        ? scoped.materialDossier.findMany({
            where: { id: { in: dossierIds } },
            select: { id: true, number: true, lotNumber: true, testResult: true, cancelledAt: true },
          })
        : [],
      scoped.stockVoucher.findMany({
        where: { kind: 'TRA_NCC', inspectionId: row.id },
        include: { lines: { select: { sourceLineId: true, quantity: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u.fullName]));
    const dossierMap = new Map(dossiers.map((d) => [d.id, d]));
    const returnedByLine = new Map<string, bigint>();
    for (const rv of returnVouchers) {
      for (const rl of rv.lines) {
        if (rl.sourceLineId) returnedByLine.set(rl.sourceLineId, (returnedByLine.get(rl.sourceLineId) ?? 0n) + scaled(rl.quantity));
      }
    }

    const canhBao = pendingTestInspectionWarnings(
      row.lines
        .filter((l) => !(l.materialDossierId && dossierMap.get(l.materialDossierId)?.testResult === 'DAT'))
        .map((l) => {
          const m = materials.get(l.materialId);
          return {
            materialName: m?.name ?? 'Vật tư',
            materialCode: m?.code ?? '',
            qualityStatus: l.qualityStatus,
            acceptedQuantity: scaled(l.acceptedQuantity),
            inspectionNumber: row.number,
          };
        }),
    );

    return {
      id: row.id,
      projectId: row.projectId,
      khoId: row.warehouseId,
      so: row.number,
      phieuNhapId: row.voucherId,
      phieuNhap: voucher ? { id: voucher.id, so: voucher.number, trangThai: voucher.status, ngay: voucher.date } : null,
      donMuaId: row.purchaseOrderId,
      donMua: order ? { id: order.id, so: order.number, trangThai: order.status } : null,
      nhaCungCapId: row.supplierId,
      tenNhaCungCap: row.supplierId ? (suppliers.get(row.supplierId) ?? null) : null,
      ngayGio: row.inspectedAt,
      diaDiem: row.location,
      thanhPhanNoiBo: row.internalMemberIds.map((uid) => ({ id: uid, hoTen: userMap.get(uid) ?? null })),
      daiDienNhaCungCap: row.supplierRepName,
      tuVanGiamSat: row.supervisorName,
      ketQuaChung: row.overallResult,
      ghiChu: row.note,
      nguoiLapId: row.createdById,
      nguoiLap: row.createdById ? (userMap.get(row.createdById) ?? null) : null,
      lapLuc: row.createdAt,
      capNhatLuc: row.updatedAt,
      canhBao,
      phieuTraNcc: returnVouchers.map((rv) => ({ id: rv.id, soPhieu: rv.number, trangThai: rv.status, ngay: rv.date })),
      dong: row.lines.map((l) => {
        const m = materials.get(l.materialId);
        const dossier = l.materialDossierId ? dossierMap.get(l.materialDossierId) : undefined;
        const rejected = scaled(l.rejectedQuantity);
        const returned = returnedByLine.get(l.voucherLineId) ?? 0n;
        return {
          id: l.id,
          dongPhieuNhapId: l.voucherLineId,
          vatTuId: l.materialId,
          maVatTu: m?.code ?? '',
          tenVatTu: m?.name ?? '',
          donVi: m?.unit ?? '',
          soLuongGiao: formatQuantity(scaled(l.deliveredQuantity)),
          soLuongDat: formatQuantity(scaled(l.acceptedQuantity)),
          soLuongKhongDat: formatQuantity(rejected),
          soLuongDaLapTra: formatQuantity(returned),
          soLuongConPhaiTra: formatQuantity(rejected - returned > 0n ? rejected - returned : 0n),
          lyDoKhongDat: l.rejectReason,
          ghiChuKhongDat: l.rejectNote,
          tinhTrangBaoBi: l.packagingCondition,
          chatLuong: l.qualityStatus,
          hoSoVatLieuId: l.materialDossierId,
          hoSoVatLieu: dossier
            ? { id: dossier.id, so: dossier.number, soLo: dossier.lotNumber, ketQuaThiNghiem: dossier.testResult, daHuy: Boolean(dossier.cancelledAt) }
            : null,
          ghiChu: l.note,
        };
      }),
    };
  }
}
