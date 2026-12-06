// M31-11 (docs/64 mục 3.7, 4.7; kiểm thử số 13; PL-79 đề xuất — CHUA-DOI-CHIEU): biên bản hỏng – mất công cụ dụng cụ.
// - Lập biên bản nháp (CONG_CU_CAP_PHAT) cho một cái hoặc loại + số lượng ở một vị trí tồn lô.
// - Chỉ khi chỉ huy trưởng / phòng thiết bị (CONG_CU_KIEM_KE_DUYET) XÁC NHẬN mới sinh biến động BAO_HONG / BAO_MAT
//   (biên bản nháp từ thu hồi hỏng đã có BAO_HONG lúc thu hồi — không sinh lại; nhận thiếu điều chuyển: phần thiếu rời "đang chuyển").
// - Tìm thấy lại → TIM_THAY có ghi chú; sửa xong → SUA_XONG; thanh lý chỉ từ biên bản HONG/MAT đã xác nhận, cần CONG_CU_DANH_MUC.
// - "Đề nghị bồi thường" chỉ là ghi nhận: phần mềm KHÔNG trừ lương, KHÔNG tạo khoản phải thu, KHÔNG ghi bảng tiền nào (PL-79).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { ToolIncidentReport } from '../generated/prisma/client.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { locationColumns, locationKey, parsePositiveQuantity, type ToolLocationRef } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import {
  adjustLotBalance,
  advisoryLock,
  hasFullToolView,
  itemLocationRef,
  lockToolItems,
  nextIncidentSeq,
  recordToolMovement,
  resolvePoolLocation,
  toolIncidentView,
  type AnyTx,
} from './tool-queries.js';
import { locationRefFromKey, vnToday } from './tool-value-calc.js';

const zPositiveQty = z
  .union([z.string(), z.number()])
  .transform((v) => parsePositiveQuantity(v))
  .refine((v): v is bigint => v !== null, 'Số lượng phải là số dương, tối đa 4 chữ số lẻ.');

const CreateIncidentInput = z
  .object({
    loai: z.enum(['HONG', 'MAT']),
    caiId: zUuid.nullable().optional(),
    loaiId: zUuid.nullable().optional(),
    soLuong: zPositiveQty.optional(),
    /** Khóa vị trí tồn lô (ví dụ KHO:<id>, TO_DOI:<id>:<duAn>) — với công cụ theo lô. */
    khoaViTri: z.string().trim().min(3).max(200).nullable().optional(),
    ngayPhatHien: zDate,
    moTa: z.string().trim().min(1, 'Mô tả không được để trống.').max(2000),
    nguyenNhan: z.string().trim().max(2000).nullable().optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .refine((v) => Boolean(v.caiId) !== Boolean(v.loaiId), 'Chọn một cái (caiId) hoặc một loại theo lô (loaiId), không chọn cả hai.');

const ConfirmIncidentInput = z.object({
  huongXuLy: z.enum(['SUA', 'THANH_LY', 'DE_NGHI_BOI_THUONG', 'KHONG_XU_LY']),
  nguyenNhan: z.string().trim().max(2000).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const CancelIncidentInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do hủy.').max(1000) });

const FoundInput = z.object({
  ghiChu: z.string().trim().min(1, 'Tìm thấy lại phải có ghi chú.').max(1000),
  khoId: zUuid.nullable().optional(),
  projectId: zUuid.nullable().optional(),
});

const CloseInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional() });

/** Nguồn biên bản đã sinh biến động lúc lập (thu hồi hỏng): xác nhận không sinh lại BAO_HONG. */
const MOVEMENT_ALREADY_RECORDED = new Set(['RETURN_DAMAGED']);
/** Nguồn không cho hủy nháp (biến động/vị trí đã gắn với biên bản). */
const NOT_CANCELLABLE = new Set(['RETURN_DAMAGED', 'TRANSFER_SHORTAGE']);

export function incidentScopeKey(projectId: string | null, warehouseId: string | null): string {
  if (projectId) return `PRJ:${projectId}`;
  if (warehouseId) return `KHO:${warehouseId}`;
  return 'CTY';
}

@Controller()
export class ToolIncidentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-cu/bien-ban/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const inc = await this.loadOr404(id);
    if (!can(me, 'CONG_CU_XEM', inc.projectId) || !hasFullToolView(me, inc.projectId)) {
      throw new NotFoundException('Không tìm thấy biên bản.');
    }
    const [type, item, movements] = await Promise.all([
      this.prisma.toolType.findUnique({ where: { id: inc.toolTypeId } }),
      inc.toolItemId ? this.prisma.toolItem.findUnique({ where: { id: inc.toolItemId } }) : null,
      this.prisma.toolMovement.findMany({ where: { sourceType: 'INCIDENT', sourceId: inc.id }, orderBy: { occurredAt: 'asc' } }),
    ]);
    return { ...toolIncidentView(inc, type, item), soBienDong: movements.length };
  }

  @Post('cong-cu/bien-ban')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateIncidentInput, body);
    const cfg = await toolConfig(this.prisma);

    if (input.caiId) {
      const item = await this.prisma.toolItem.findUnique({ where: { id: input.caiId } });
      if (!item) throw new NotFoundException('Không tìm thấy công cụ.');
      requirePermission(me, 'CONG_CU_CAP_PHAT', item.projectId);
      if (item.locationKind === 'DANG_CHUYEN') {
        throw new ConflictException(`Công cụ "${item.code}" đang điều chuyển; phần thiếu xử lý khi nhận điều chuyển.`);
      }
      if (item.condition === 'THANH_LY' || item.condition === 'MAT') {
        throw new ConflictException(`Công cụ "${item.code}" đang ở tình trạng ${item.condition}, không lập biên bản được.`);
      }
      if (input.loai === 'HONG' && item.condition === 'HONG') {
        throw new ConflictException(`Công cụ "${item.code}" đã ở tình trạng hỏng.`);
      }
      const created = await this.prisma.$transaction(async (tx) => {
        await this.assertNoOpenIncident(tx, item.id, item.code);
        const scopeKey = incidentScopeKey(item.projectId, item.warehouseId);
        const { seq, number } = await nextIncidentSeq(tx, scopeKey, cfg.tienToBienBan);
        const inc = await tx.toolIncidentReport.create({
          data: {
            projectId: item.projectId,
            scopeKey,
            seq,
            number,
            kind: input.loai,
            status: 'NHAP',
            toolTypeId: item.toolTypeId,
            toolItemId: item.id,
            quantity: formatQuantity(QUANTITY_SCALE),
            warehouseId: item.warehouseId,
            holderUserId: item.holderUserId,
            holderWorkerId: item.holderWorkerId,
            holderCrewId: item.holderCrewId,
            locationKey: locationKey(itemLocationRef(item)),
            discoveredDate: input.ngayPhatHien,
            description: input.moTa,
            cause: input.nguyenNhan ?? null,
            sourceType: 'MANUAL',
            createdById: me.userId,
            note: input.ghiChu ?? null,
          },
        });
        await writeAudit(tx, { entityType: 'ToolIncidentReport', entityId: inc.id, action: 'TAO', projectId: inc.projectId, userId: me.userId, after: inc });
        return inc;
      });
      const type = await this.prisma.toolType.findUnique({ where: { id: created.toolTypeId } });
      return toolIncidentView(created, type, item);
    }

    // Theo lô: loại + số lượng tại một vị trí tồn lô đang có.
    if (!input.khoaViTri) throw new BadRequestException('Công cụ theo lô cần chọn vị trí tồn lô (khoaViTri).');
    if (!input.soLuong) throw new BadRequestException('Công cụ theo lô cần số lượng.');
    const type = await this.prisma.toolType.findUnique({ where: { id: input.loaiId! } });
    if (!type) throw new NotFoundException('Không tìm thấy loại công cụ.');
    if (type.trackingMode !== 'THEO_LO') throw new BadRequestException('Loại theo cái phải chọn đúng cái (caiId).');
    const lot = await this.prisma.toolLotBalance.findUnique({ where: { toolTypeId_locationKey: { toolTypeId: type.id, locationKey: input.khoaViTri } } });
    if (!lot) throw new NotFoundException('Không tìm thấy tồn lô ở vị trí này.');
    requirePermission(me, 'CONG_CU_CAP_PHAT', lot.projectId);
    if (lot.locationKind === 'DANG_CHUYEN') throw new ConflictException('Lô đang điều chuyển; phần thiếu xử lý khi nhận điều chuyển.');
    const avail = parseQuantity(lot.quantity.toFixed(4)) ?? 0n;
    if (input.soLuong > avail) {
      throw new ConflictException(`Số lượng vượt tồn dùng được ở vị trí này (hiện có ${formatQuantity(avail)}).`);
    }
    const created = await this.prisma.$transaction(async (tx) => {
      const scopeKey = incidentScopeKey(lot.projectId, lot.warehouseId);
      const { seq, number } = await nextIncidentSeq(tx, scopeKey, cfg.tienToBienBan);
      const inc = await tx.toolIncidentReport.create({
        data: {
          projectId: lot.projectId,
          scopeKey,
          seq,
          number,
          kind: input.loai,
          status: 'NHAP',
          toolTypeId: type.id,
          toolItemId: null,
          quantity: formatQuantity(input.soLuong!),
          warehouseId: lot.warehouseId,
          holderUserId: lot.holderUserId,
          holderWorkerId: lot.holderWorkerId,
          holderCrewId: lot.holderCrewId,
          locationKey: lot.locationKey,
          discoveredDate: input.ngayPhatHien,
          description: input.moTa,
          cause: input.nguyenNhan ?? null,
          sourceType: 'MANUAL',
          createdById: me.userId,
          note: input.ghiChu ?? null,
        },
      });
      await writeAudit(tx, { entityType: 'ToolIncidentReport', entityId: inc.id, action: 'TAO', projectId: inc.projectId, userId: me.userId, after: inc });
      return inc;
    });
    return toolIncidentView(created, type, null);
  }

  /** Xác nhận biên bản: chỉ lúc này mới sinh BAO_HONG / BAO_MAT (docs/64 mục 4.7). */
  @Post('cong-cu/bien-ban/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const inc = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_KIEM_KE_DUYET', inc.projectId);
    const input = parseInput(ConfirmIncidentInput, body);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolIncidentReport" WHERE id = ${inc.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolIncidentReport.findUniqueOrThrow({ where: { id: inc.id } });
      if (fresh.status !== 'NHAP') throw new ConflictException('Chỉ xác nhận được biên bản ở trạng thái nháp.');
      const qty = parseQuantity(fresh.quantity.toFixed(4)) ?? 0n;
      const already = MOVEMENT_ALREADY_RECORDED.has(fresh.sourceType ?? '');

      if (fresh.toolItemId) {
        await lockToolItems(tx, [fresh.toolItemId]);
        const item = await tx.toolItem.findUniqueOrThrow({ where: { id: fresh.toolItemId } });
        if (fresh.kind === 'HONG') {
          if (!already) {
            const loc = itemLocationRef(item);
            await recordToolMovement(tx, {
              projectId: item.projectId, kind: 'BAO_HONG', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
              from: loc, to: loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'HONG', performedById: me.userId,
              note: `Xác nhận biên bản hỏng ${fresh.number}`,
            });
          }
          await tx.toolItem.update({ where: { id: item.id }, data: { condition: input.huongXuLy === 'SUA' ? 'DANG_SUA' : 'HONG' } });
        } else {
          // MAT: cái đang "đang chuyển" do nhận thiếu điều chuyển → ghi về nơi gửi, tình trạng MAT.
          let from = itemLocationRef(item);
          let to = from;
          if (item.locationKind === 'DANG_CHUYEN') {
            const transfer = item.activeTransferId ? await tx.toolTransfer.findUnique({ where: { id: item.activeTransferId } }) : null;
            to = transfer
              ? transfer.fromLocationKind === 'KHO'
                ? { locationKind: 'KHO', warehouseId: transfer.fromWarehouseId, scopeProjectId: transfer.fromProjectId }
                : { locationKind: 'DU_AN', locationProjectId: transfer.fromProjectId, scopeProjectId: transfer.fromProjectId }
              : from;
            from = { ...from };
            await tx.toolItem.update({ where: { id: item.id }, data: { ...locationColumns(to), activeTransferId: null } });
          }
          await recordToolMovement(tx, {
            projectId: to.scopeProjectId, kind: 'BAO_MAT', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
            from, to, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'MAT', performedById: me.userId,
            note: `Xác nhận biên bản mất ${fresh.number}`,
          });
          await tx.toolItem.update({ where: { id: item.id }, data: { condition: 'MAT' } });
        }
      } else {
        const loc = this.lotLocationOf(fresh);
        if (fresh.kind === 'HONG') {
          if (!already) {
            await adjustLotBalance(tx, fresh.toolTypeId, loc, -qty, qty);
            await recordToolMovement(tx, {
              projectId: loc.scopeProjectId, kind: 'BAO_HONG', toolTypeId: fresh.toolTypeId, toolItemId: null, quantity: qty,
              from: loc, to: loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'HONG', performedById: me.userId,
              note: `Xác nhận biên bản hỏng ${fresh.number}`,
            });
          }
        } else {
          await adjustLotBalance(tx, fresh.toolTypeId, loc, -qty, 0n);
          await recordToolMovement(tx, {
            projectId: loc.scopeProjectId, kind: 'BAO_MAT', toolTypeId: fresh.toolTypeId, toolItemId: null, quantity: qty,
            from: loc, to: null, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'MAT', performedById: me.userId,
            note: `Xác nhận biên bản mất ${fresh.number}`,
          });
        }
      }

      const next = await tx.toolIncidentReport.update({
        where: { id: fresh.id },
        data: {
          status: 'DA_XAC_NHAN',
          disposition: input.huongXuLy,
          cause: input.nguyenNhan === undefined ? undefined : input.nguyenNhan,
          note: input.ghiChu === undefined ? undefined : input.ghiChu,
          confirmedById: me.userId,
          confirmedAt: now,
        },
      });
      await writeAudit(tx, {
        entityType: 'ToolIncidentReport', entityId: fresh.id, action: 'XAC_NHAN', projectId: fresh.projectId, userId: me.userId,
        before: { status: 'NHAP' }, after: { status: 'DA_XAC_NHAN', huongXuLy: input.huongXuLy },
      });
      return next;
    });
    return this.view(updated);
  }

  @Post('cong-cu/bien-ban/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const inc = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', inc.projectId);
    const input = parseInput(CancelIncidentInput, body);
    if (inc.status !== 'NHAP') throw new ConflictException('Chỉ hủy được biên bản nháp.');
    if (NOT_CANCELLABLE.has(inc.sourceType ?? '')) {
      throw new ConflictException('Biên bản này sinh từ thu hồi hỏng hoặc nhận thiếu điều chuyển nên không hủy được; hãy xác nhận và chọn hướng xử lý.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.toolIncidentReport.update({ where: { id: inc.id }, data: { status: 'HUY', cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'ToolIncidentReport', entityId: inc.id, action: 'HUY', projectId: inc.projectId, userId: me.userId, before: { status: 'NHAP' }, after: { status: 'HUY', lyDo: input.lyDo } });
      return next;
    });
    return this.view(updated);
  }

  /** Tìm thấy lại đồ đã xác nhận mất → TIM_THAY có ghi chú, về kho hoặc dự án đã chọn. */
  @Post('cong-cu/bien-ban/:id/tim-thay')
  async found(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const inc = await this.loadOr404(id);
    const input = parseInput(FoundInput, body);
    if (inc.kind !== 'MAT' || inc.status !== 'DA_XAC_NHAN' || inc.closedAction) {
      throw new ConflictException('Chỉ ghi tìm thấy cho biên bản mất đã xác nhận và chưa kết thúc.');
    }
    const pool = await resolvePoolLocation(this.prisma, me, { khoId: input.khoId, projectId: input.projectId }, 'CONG_CU_CAP_PHAT');
    requirePermission(me, 'CONG_CU_CAP_PHAT', inc.projectId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = await this.lockOpen(tx, inc.id);
      const qty = parseQuantity(fresh.quantity.toFixed(4)) ?? 0n;
      if (fresh.toolItemId) {
        await lockToolItems(tx, [fresh.toolItemId]);
        const item = await tx.toolItem.findUniqueOrThrow({ where: { id: fresh.toolItemId } });
        if (item.condition !== 'MAT') throw new ConflictException(`Công cụ "${item.code}" không ở tình trạng mất.`);
        await tx.toolItem.update({ where: { id: item.id }, data: { ...locationColumns(pool.loc), condition: 'TOT', activeTransferId: null } });
        await recordToolMovement(tx, {
          projectId: pool.scopeProjectId, kind: 'TIM_THAY', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
          from: itemLocationRef(item), to: pool.loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'TOT', performedById: me.userId, note: input.ghiChu,
        });
      } else {
        await adjustLotBalance(tx, fresh.toolTypeId, pool.loc, qty, 0n);
        await recordToolMovement(tx, {
          projectId: pool.scopeProjectId, kind: 'TIM_THAY', toolTypeId: fresh.toolTypeId, toolItemId: null, quantity: qty,
          from: null, to: pool.loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'TOT', performedById: me.userId, note: input.ghiChu,
        });
      }
      return this.close(tx, me, fresh, 'TIM_THAY', input.ghiChu);
    });
    return this.view(updated);
  }

  /** Sửa xong đồ hỏng đã xác nhận → SUA_XONG, trở lại dùng được. */
  @Post('cong-cu/bien-ban/:id/sua-xong')
  async repaired(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const inc = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', inc.projectId);
    const input = parseInput(CloseInput, body);
    if (inc.kind !== 'HONG' || inc.status !== 'DA_XAC_NHAN' || inc.closedAction) {
      throw new ConflictException('Chỉ ghi sửa xong cho biên bản hỏng đã xác nhận và chưa kết thúc.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = await this.lockOpen(tx, inc.id);
      const qty = parseQuantity(fresh.quantity.toFixed(4)) ?? 0n;
      if (fresh.toolItemId) {
        await lockToolItems(tx, [fresh.toolItemId]);
        const item = await tx.toolItem.findUniqueOrThrow({ where: { id: fresh.toolItemId } });
        if (item.condition !== 'HONG' && item.condition !== 'DANG_SUA') throw new ConflictException(`Công cụ "${item.code}" không ở tình trạng hỏng.`);
        await tx.toolItem.update({ where: { id: item.id }, data: { condition: 'TOT' } });
        const loc = itemLocationRef(item);
        await recordToolMovement(tx, {
          projectId: item.projectId, kind: 'SUA_XONG', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
          from: loc, to: loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'TOT', performedById: me.userId, note: input.ghiChu ?? null,
        });
      } else {
        const loc = this.lotLocationOf(fresh);
        await adjustLotBalance(tx, fresh.toolTypeId, loc, qty, -qty);
        await recordToolMovement(tx, {
          projectId: loc.scopeProjectId, kind: 'SUA_XONG', toolTypeId: fresh.toolTypeId, toolItemId: null, quantity: qty,
          from: loc, to: loc, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'TOT', performedById: me.userId, note: input.ghiChu ?? null,
        });
      }
      return this.close(tx, me, fresh, 'SUA_XONG', input.ghiChu ?? null);
    });
    return this.view(updated);
  }

  /** Thanh lý: chỉ từ biên bản HONG hoặc MAT đã xác nhận, cần CONG_CU_DANH_MUC (docs/64 mục 4.7). */
  @Post('cong-cu/bien-ban/:id/thanh-ly')
  async dispose(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const inc = await this.loadOr404(id);
    if (!can(me, 'CONG_CU_DANH_MUC', inc.projectId)) {
      throw new ForbiddenException('Thanh lý công cụ cần quyền CONG_CU_DANH_MUC.');
    }
    const input = parseInput(CloseInput, body);
    if (inc.status !== 'DA_XAC_NHAN' || inc.closedAction) {
      throw new ConflictException('Chỉ thanh lý được từ biên bản hỏng – mất đã xác nhận và chưa kết thúc.');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const fresh = await this.lockOpen(tx, inc.id);
      const qty = parseQuantity(fresh.quantity.toFixed(4)) ?? 0n;
      if (fresh.toolItemId) {
        await lockToolItems(tx, [fresh.toolItemId]);
        const item = await tx.toolItem.findUniqueOrThrow({ where: { id: fresh.toolItemId } });
        if (!['HONG', 'DANG_SUA', 'MAT'].includes(item.condition)) {
          throw new ConflictException(`Công cụ "${item.code}" đang ở tình trạng ${item.condition}, không thanh lý theo biên bản này.`);
        }
        await tx.toolItem.update({ where: { id: item.id }, data: { condition: 'THANH_LY' } });
        const loc = itemLocationRef(item);
        await recordToolMovement(tx, {
          projectId: item.projectId, kind: 'THANH_LY', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
          from: loc, to: null, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'THANH_LY', performedById: me.userId, note: input.ghiChu ?? null,
        });
      } else if (fresh.kind === 'HONG') {
        // Lô hỏng: trừ khỏi tồn hỏng chờ xử lý. Lô mất đã rời tồn lúc xác nhận (BAO_MAT) nên chỉ kết thúc biên bản.
        const loc = this.lotLocationOf(fresh);
        await adjustLotBalance(tx, fresh.toolTypeId, loc, 0n, -qty);
        await recordToolMovement(tx, {
          projectId: loc.scopeProjectId, kind: 'THANH_LY', toolTypeId: fresh.toolTypeId, toolItemId: null, quantity: qty,
          from: loc, to: null, sourceType: 'INCIDENT', sourceId: fresh.id, conditionAfter: 'THANH_LY', performedById: me.userId, note: input.ghiChu ?? null,
        });
      }
      return this.close(tx, me, fresh, 'THANH_LY', input.ghiChu ?? null);
    });
    return this.view(updated);
  }

  // ---------------------------------------------------------------- Helpers

  private async loadOr404(id: string): Promise<ToolIncidentReport> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy biên bản.');
    const row = await this.prisma.toolIncidentReport.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy biên bản.');
    return row;
  }

  private async view(row: ToolIncidentReport) {
    const [type, item] = await Promise.all([
      this.prisma.toolType.findUnique({ where: { id: row.toolTypeId } }),
      row.toolItemId ? this.prisma.toolItem.findUnique({ where: { id: row.toolItemId } }) : null,
    ]);
    return toolIncidentView(row, type, item);
  }

  private async assertNoOpenIncident(tx: Pick<AnyTx, 'toolIncidentReport' | '$executeRaw'>, itemId: string, code: string) {
    await advisoryLock(tx, `ToolIncidentItem:${itemId}`);
    const open = await tx.toolIncidentReport.findFirst({
      where: { toolItemId: itemId, OR: [{ status: 'NHAP' }, { status: 'DA_XAC_NHAN', closedAction: null }] },
      select: { number: true },
    });
    if (open) throw new ConflictException(`Công cụ "${code}" đang có biên bản ${open.number} chưa kết thúc.`);
  }

  private async lockOpen(tx: AnyTx, id: string): Promise<ToolIncidentReport> {
    await tx.$queryRaw`SELECT id FROM "ToolIncidentReport" WHERE id = ${id}::uuid FOR UPDATE`;
    const fresh = await tx.toolIncidentReport.findUniqueOrThrow({ where: { id } });
    if (fresh.status !== 'DA_XAC_NHAN' || fresh.closedAction) throw new ConflictException('Biên bản đã kết thúc hoặc chưa xác nhận.');
    return fresh;
  }

  private async close(tx: AnyTx, me: UserContext, inc: ToolIncidentReport, action: 'TIM_THAY' | 'SUA_XONG' | 'THANH_LY', note: string | null) {
    const next = await tx.toolIncidentReport.update({
      where: { id: inc.id },
      data: { closedAction: action, closedById: me.userId, closedAt: new Date() },
    });
    await writeAudit(tx, {
      entityType: 'ToolIncidentReport', entityId: inc.id, action, projectId: inc.projectId, userId: me.userId,
      before: { ketThuc: null }, after: { ketThuc: action, ghiChu: note },
    });
    return next;
  }

  /** Vị trí tồn lô của biên bản theo lô (lưu sẵn; biên bản cũ của M31-10 suy theo nguồn). */
  private lotLocationOf(inc: ToolIncidentReport): ToolLocationRef {
    if (inc.locationKey) {
      const ref = locationRefFromKey(inc.locationKey, inc.projectId);
      if (ref) return ref;
    }
    if (inc.sourceType === 'TRANSFER_SHORTAGE' && inc.sourceId) {
      return { locationKind: 'DANG_CHUYEN', transferId: inc.sourceId, scopeProjectId: inc.projectId };
    }
    if (inc.warehouseId) return { locationKind: 'KHO', warehouseId: inc.warehouseId, scopeProjectId: inc.projectId };
    if (inc.projectId) return { locationKind: 'DU_AN', locationProjectId: inc.projectId, scopeProjectId: inc.projectId };
    throw new ConflictException('Không xác định được vị trí tồn lô của biên bản.');
  }
}

/** Dùng ở kiểm kê: lập biên bản mất nháp cho cái thiếu (nguồn STOCKTAKE). */
export async function createMissingDraft(
  tx: AnyTx,
  me: UserContext,
  prefix: string,
  item: { id: string; toolTypeId: string; projectId: string | null; warehouseId: string | null; holderUserId: string | null; holderWorkerId: string | null; holderCrewId: string | null; locationKey: string },
  stocktake: { id: string; number: string },
  discovered: Date = vnToday(),
): Promise<ToolIncidentReport> {
  const scopeKey = incidentScopeKey(item.projectId, item.warehouseId);
  const { seq, number } = await nextIncidentSeq(tx, scopeKey, prefix);
  return tx.toolIncidentReport.create({
    data: {
      projectId: item.projectId,
      scopeKey,
      seq,
      number,
      kind: 'MAT',
      status: 'NHAP',
      toolTypeId: item.toolTypeId,
      toolItemId: item.id,
      quantity: formatQuantity(QUANTITY_SCALE),
      warehouseId: item.warehouseId,
      holderUserId: item.holderUserId,
      holderWorkerId: item.holderWorkerId,
      holderCrewId: item.holderCrewId,
      locationKey: item.locationKey,
      discoveredDate: discovered,
      description: `Thiếu khi kiểm kê ${stocktake.number}.`,
      sourceType: 'STOCKTAKE',
      sourceId: stocktake.id,
      createdById: me.userId,
    },
  });
}

