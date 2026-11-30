// M31-10 (docs/64 mục 3.7, 4.7, 5; kiểm thử số 11): phiếu điều chuyển công cụ hai bước (gửi → nhận), số DC-0001.
// - Bước 1 (gui): sinh DIEU_CHUYEN_DI, chuyển đồ sang DANG_CHUYEN (không cấp phát được).
// - Bước 2 (nhan): sinh DIEU_CHUYEN_DEN về kho/dự án nhận; nếu nhận thiếu (NHAN_THIEU):
//   * BIEN_BAN_MAT: tự lập biên bản mất nháp (ToolIncidentReport kind = MAT, status = NHAP) đúng số thiếu;
//   * TRA_VE_NOI_GUI: chuyển phần thiếu quay lại vị trí nơi gửi bằng DIEU_CHUYEN_DEN.
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { ToolTransferStatus } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { locationColumns, locationKey, parsePositiveQuantity, type ToolLocationRef } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import {
  adjustLotBalance,
  hasAnyToolView,
  hasFullToolView,
  itemLocationRef,
  lockToolItems,
  nextIncidentSeq,
  nextTransferSeq,
  recordToolMovement,
  resolvePoolLocation,
  toolIncidentView,
  toolTransferView,
} from './tool-queries.js';

const zPositiveQty = z
  .union([z.string(), z.number()])
  .transform((v) => parsePositiveQuantity(v))
  .refine((v): v is bigint => v !== null, 'Số lượng phải là số dương, tối đa 4 chữ số lẻ.');

const zNonNegativeQty = z
  .union([z.string(), z.number()])
  .transform((v) => parseQuantity(typeof v === 'number' ? v.toFixed(4) : v.trim()))
  .refine((v): v is bigint => v !== null && v >= 0n, 'Số lượng nhận phải là số không âm, tối đa 4 chữ số lẻ.');

const TransferLineInput = z.object({
  loaiId: zUuid.optional(),
  caiId: zUuid.nullable().optional(),
  soLuong: zPositiveQty.optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const TransferCreateInput = z.object({
  tuKhoId: zUuid.nullable().optional(),
  tuDuAnId: zUuid.nullable().optional(),
  denKhoId: zUuid.nullable().optional(),
  denDuAnId: zUuid.nullable().optional(),
  ngay: zDate,
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(TransferLineInput).min(1, 'Phiếu điều chuyển phải có ít nhất một dòng.').max(200),
});

const TransferUpdateInput = TransferCreateInput.omit({ tuKhoId: true, tuDuAnId: true });

const ReceiveTransferInput = z.object({
  dong: z
    .array(
      z.object({
        dongId: zUuid,
        soLuongNhan: zNonNegativeQty,
      }),
    )
    .optional(),
  xuLyThieu: z.enum(['BIEN_BAN_MAT', 'TRA_VE_NOI_GUI']).optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const CancelTransferInput = z.object({
  lyDo: z.string().trim().min(1, 'Phải ghi lý do hủy phiếu điều chuyển.').max(500),
});

const STATUSES = ['NHAP', 'DANG_CHUYEN', 'DA_NHAN', 'NHAN_THIEU', 'HUY'] as const;

@Controller()
export class ToolTransfersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-cu/dieu-chuyen')
  async list(
    @CurrentUser() me: UserContext,
    @Query('projectId') projectId?: string,
    @Query('khoId') warehouseId?: string,
    @Query('trangThai') status?: string,
  ) {
    if (!hasAnyToolView(me)) {
      throw new ForbiddenException('Bạn không có quyền xem phiếu điều chuyển công cụ (cần quyền CONG_CU_XEM).');
    }
    const rows = await this.prisma.toolTransfer.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success
          ? { OR: [{ fromProjectId: projectId }, { toProjectId: projectId }] }
          : {}),
        ...(warehouseId && zUuid.safeParse(warehouseId).success
          ? { OR: [{ fromWarehouseId: warehouseId }, { toWarehouseId: warehouseId }] }
          : {}),
        ...((STATUSES as readonly string[]).includes(status ?? '') ? { status: status as ToolTransferStatus } : {}),
      },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const visible = rows.filter((t) => this.canViewTransfer(me, t));
    return this.formatTransfers(visible);
  }

  @Get('cong-cu/dieu-chuyen/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const transfer = await this.loadTransferOr404(id);
    if (!this.canViewTransfer(me, transfer)) throw new NotFoundException('Không tìm thấy phiếu điều chuyển.');
    const [formatted] = await this.formatTransfers([transfer]);
    const incidents = await this.prisma.toolIncidentReport.findMany({
      where: { sourceType: 'TRANSFER_SHORTAGE', sourceId: transfer.id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...formatted,
      bienBanMatNhap: incidents.map((i) => toolIncidentView(i)),
    };
  }

  @Post('cong-cu/dieu-chuyen')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(TransferCreateInput, body);
    const fromPool = await resolvePoolLocation(
      this.prisma,
      me,
      { khoId: input.tuKhoId, projectId: input.tuDuAnId },
      'CONG_CU_CAP_PHAT',
    );
    const toPool = await this.resolveDestinationPool(input.denKhoId, input.denDuAnId);
    if (locationKey(fromPool.loc) === locationKey(toPool.loc)) {
      throw new BadRequestException('Nơi gửi và nơi nhận điều chuyển phải khác nhau.');
    }

    const lines = await this.prepareLines(fromPool.loc, input.dong);
    const cfg = await toolConfig(this.prisma);

    const created = await this.prisma.$transaction(async (tx) => {
      const { seq, number } = await nextTransferSeq(tx, cfg.tienToDieuChuyen);
      const transfer = await tx.toolTransfer.create({
        data: {
          seq,
          number,
          fromLocationKind: fromPool.loc.locationKind,
          fromWarehouseId: fromPool.warehouseId,
          fromProjectId: fromPool.scopeProjectId,
          toLocationKind: toPool.loc.locationKind,
          toWarehouseId: toPool.warehouseId,
          toProjectId: toPool.scopeProjectId,
          date: input.ngay,
          status: 'NHAP',
          note: input.ghiChu ?? null,
          createdById: me.userId,
          lines: {
            create: lines.map((l, idx) => ({
              toolTypeId: l.toolTypeId,
              toolItemId: l.toolItemId,
              sentQuantity: formatQuantity(l.quantity),
              note: l.note,
              sortOrder: idx,
            })),
          },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolTransfer',
        entityId: transfer.id,
        action: 'LAP',
        projectId: fromPool.scopeProjectId,
        userId: me.userId,
        after: { so: transfer.number, tu: locationKey(fromPool.loc), den: locationKey(toPool.loc), soDong: transfer.lines.length },
      });
      return transfer;
    });

    const [formatted] = await this.formatTransfers([created]);
    return formatted;
  }

  @Put('cong-cu/dieu-chuyen/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const transfer = await this.loadTransferOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', transfer.fromProjectId);
    if (transfer.status !== 'NHAP') throw new ConflictException('Chỉ sửa được phiếu điều chuyển ở trạng thái nháp.');
    const input = parseInput(TransferUpdateInput, body);
    const fromLoc = this.fromLocationOf(transfer);
    const toPool = await this.resolveDestinationPool(input.denKhoId, input.denDuAnId);
    if (locationKey(fromLoc) === locationKey(toPool.loc)) {
      throw new BadRequestException('Nơi gửi và nơi nhận điều chuyển phải khác nhau.');
    }
    const lines = await this.prepareLines(fromLoc, input.dong);

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.toolTransferLine.deleteMany({ where: { transferId: transfer.id } });
      const next = await tx.toolTransfer.update({
        where: { id: transfer.id },
        data: {
          toLocationKind: toPool.loc.locationKind,
          toWarehouseId: toPool.warehouseId,
          toProjectId: toPool.scopeProjectId,
          date: input.ngay,
          note: input.ghiChu ?? null,
          lines: {
            create: lines.map((l, idx) => ({
              toolTypeId: l.toolTypeId,
              toolItemId: l.toolItemId,
              sentQuantity: formatQuantity(l.quantity),
              note: l.note,
              sortOrder: idx,
            })),
          },
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolTransfer',
        entityId: transfer.id,
        action: 'SUA',
        projectId: transfer.fromProjectId,
        userId: me.userId,
        before: { soDong: transfer.lines.length },
        after: { soDong: next.lines.length },
      });
      return next;
    });
    const [formatted] = await this.formatTransfers([updated]);
    return formatted;
  }

  /** Bước 1: xác nhận gửi — sinh DIEU_CHUYEN_DI, chuyển vị trí sang DANG_CHUYEN. */
  @Post('cong-cu/dieu-chuyen/:id/gui')
  async send(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const transfer = await this.loadTransferOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', transfer.fromProjectId);
    if (transfer.status !== 'NHAP') throw new ConflictException('Chỉ xác nhận gửi được phiếu điều chuyển ở trạng thái nháp.');

    const fromLoc = this.fromLocationOf(transfer);
    const transitLoc: ToolLocationRef = {
      locationKind: 'DANG_CHUYEN',
      transferId: transfer.id,
      scopeProjectId: transfer.fromProjectId,
    };

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolTransfer" WHERE id = ${transfer.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolTransfer.findUnique({
        where: { id: transfer.id },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!fresh || fresh.status !== 'NHAP') throw new ConflictException('Phiếu điều chuyển đã được xử lý trước đó.');

      const itemIds = fresh.lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
      await lockToolItems(tx, itemIds);
      await this.verifyLinesAtOrigin(tx, fromLoc, fresh.lines);

      for (const line of fresh.lines) {
        const qty = parseQuantity(line.sentQuantity.toFixed(4)) ?? QUANTITY_SCALE;
        if (line.toolItemId) {
          const cols = locationColumns(transitLoc);
          await tx.toolItem.update({
            where: { id: line.toolItemId },
            data: { ...cols, activeTransferId: fresh.id },
          });
          await recordToolMovement(tx, {
            projectId: fresh.fromProjectId,
            kind: 'DIEU_CHUYEN_DI',
            toolTypeId: line.toolTypeId,
            toolItemId: line.toolItemId,
            quantity: QUANTITY_SCALE,
            from: fromLoc,
            to: transitLoc,
            sourceType: 'TRANSFER',
            sourceId: fresh.id,
            performedById: me.userId,
            note: line.note ?? `Gửi điều chuyển ${fresh.number}`,
          });
        } else {
          await adjustLotBalance(tx, line.toolTypeId, fromLoc, -qty, 0n);
          await adjustLotBalance(tx, line.toolTypeId, transitLoc, qty, 0n);
          await recordToolMovement(tx, {
            projectId: fresh.fromProjectId,
            kind: 'DIEU_CHUYEN_DI',
            toolTypeId: line.toolTypeId,
            toolItemId: null,
            quantity: qty,
            from: fromLoc,
            to: transitLoc,
            sourceType: 'TRANSFER',
            sourceId: fresh.id,
            performedById: me.userId,
            note: line.note ?? `Gửi điều chuyển ${fresh.number}`,
          });
        }
      }

      const sent = await tx.toolTransfer.update({
        where: { id: fresh.id },
        data: { status: 'DANG_CHUYEN', senderUserId: me.userId, sentAt: new Date() },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolTransfer',
        entityId: fresh.id,
        action: 'GUI',
        projectId: fresh.fromProjectId,
        userId: me.userId,
        before: { status: 'NHAP' },
        after: { status: 'DANG_CHUYEN' },
      });
      return sent;
    });

    const [formatted] = await this.formatTransfers([updated]);
    return formatted;
  }

  /**
   * Bước 2: xác nhận nhận tại kho/dự án đích — sinh DIEU_CHUYEN_DEN.
   * Nhận thiếu → NHAN_THIEU: lập biên bản mất nháp (BIEN_BAN_MAT) đúng số thiếu, hoặc trả về nơi gửi (TRA_VE_NOI_GUI).
   */
  @Post('cong-cu/dieu-chuyen/:id/nhan')
  async receive(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const transfer = await this.loadTransferOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', transfer.toProjectId);
    if (transfer.status !== 'DANG_CHUYEN') {
      throw new ConflictException('Chỉ xác nhận nhận được phiếu đang ở trạng thái Đang chuyển.');
    }

    const input = parseInput(ReceiveTransferInput, body ?? {});
    const receivedMap = new Map<string, bigint>();
    if (input.dong) {
      for (const d of input.dong) {
        if (receivedMap.has(d.dongId)) throw new BadRequestException('Dòng nhận bị ghi trùng.');
        receivedMap.set(d.dongId, d.soLuongNhan);
      }
      const lineIdSet = new Set(transfer.lines.map((l) => l.id));
      for (const dongId of receivedMap.keys()) {
        if (!lineIdSet.has(dongId)) throw new BadRequestException('Có dòng nhận không thuộc phiếu điều chuyển này.');
      }
    }

    let hasShortage = false;
    const plan = transfer.lines.map((line) => {
      const sent = parseQuantity(line.sentQuantity.toFixed(4)) ?? QUANTITY_SCALE;
      const rec = receivedMap.has(line.id) ? receivedMap.get(line.id)! : sent;
      if (rec > sent) {
        throw new BadRequestException(`Số lượng nhận (${formatQuantity(rec)}) không được vượt số lượng gửi (${formatQuantity(sent)}).`);
      }
      if (line.toolItemId && rec !== 0n && rec !== QUANTITY_SCALE) {
        throw new BadRequestException('Công cụ theo cái chỉ nhận 0 hoặc 1.');
      }
      const missing = sent - rec;
      if (missing > 0n) hasShortage = true;
      return { line, sent, rec, missing };
    });

    if (hasShortage && !input.xuLyThieu) {
      throw new BadRequestException('Nhận thiếu bắt buộc chọn cách xử lý phần thiếu (BIEN_BAN_MAT hoặc TRA_VE_NOI_GUI).');
    }

    const fromLoc = this.fromLocationOf(transfer);
    const toLoc = this.toLocationOf(transfer);
    const transitLoc: ToolLocationRef = {
      locationKind: 'DANG_CHUYEN',
      transferId: transfer.id,
      scopeProjectId: transfer.fromProjectId,
    };
    const cfg = await toolConfig(this.prisma);

    const { done, draftIncidents } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolTransfer" WHERE id = ${transfer.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolTransfer.findUnique({ where: { id: transfer.id } });
      if (!fresh || fresh.status !== 'DANG_CHUYEN') throw new ConflictException('Phiếu điều chuyển đã được nhận trước đó.');

      const itemIds = transfer.lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
      await lockToolItems(tx, itemIds);

      const incidents = [];
      const now = new Date();
      const todayDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const incidentProjectId = transfer.toProjectId ?? transfer.fromProjectId;
      const incidentScopeKey = incidentProjectId
        ? `PRJ:${incidentProjectId}`
        : `KHO:${transfer.toWarehouseId ?? transfer.fromWarehouseId ?? 'CTY'}`;

      for (const { line, rec, missing } of plan) {
        await tx.toolTransferLine.update({
          where: { id: line.id },
          data: {
            receivedQuantity: formatQuantity(rec),
            missingQuantity: formatQuantity(missing),
          },
        });

        // Phần đã nhận: chuyển sang nơi nhận (DIEU_CHUYEN_DEN)
        if (rec > 0n) {
          if (line.toolItemId) {
            const cols = locationColumns(toLoc);
            await tx.toolItem.update({
              where: { id: line.toolItemId },
              data: { ...cols, activeTransferId: null },
            });
            await recordToolMovement(tx, {
              projectId: transfer.toProjectId,
              kind: 'DIEU_CHUYEN_DEN',
              toolTypeId: line.toolTypeId,
              toolItemId: line.toolItemId,
              quantity: QUANTITY_SCALE,
              from: transitLoc,
              to: toLoc,
              sourceType: 'TRANSFER',
              sourceId: transfer.id,
              performedById: me.userId,
              note: input.ghiChu ?? `Nhận điều chuyển ${transfer.number}`,
            });
          } else {
            await adjustLotBalance(tx, line.toolTypeId, transitLoc, -rec, 0n);
            await adjustLotBalance(tx, line.toolTypeId, toLoc, rec, 0n);
            await recordToolMovement(tx, {
              projectId: transfer.toProjectId,
              kind: 'DIEU_CHUYEN_DEN',
              toolTypeId: line.toolTypeId,
              toolItemId: null,
              quantity: rec,
              from: transitLoc,
              to: toLoc,
              sourceType: 'TRANSFER',
              sourceId: transfer.id,
              performedById: me.userId,
              note: input.ghiChu ?? `Nhận điều chuyển ${transfer.number}`,
            });
          }
        }

        // Phần thiếu: lập biên bản mất nháp HOẶC trả về nơi gửi
        if (missing > 0n) {
          if (input.xuLyThieu === 'TRA_VE_NOI_GUI') {
            if (line.toolItemId) {
              const cols = locationColumns(fromLoc);
              await tx.toolItem.update({
                where: { id: line.toolItemId },
                data: { ...cols, activeTransferId: null },
              });
              await recordToolMovement(tx, {
                projectId: transfer.fromProjectId,
                kind: 'DIEU_CHUYEN_DEN',
                toolTypeId: line.toolTypeId,
                toolItemId: line.toolItemId,
                quantity: QUANTITY_SCALE,
                from: transitLoc,
                to: fromLoc,
                sourceType: 'TRANSFER',
                sourceId: transfer.id,
                performedById: me.userId,
                note: `Nhận thiếu điều chuyển ${transfer.number} — trả về nơi gửi`,
              });
            } else {
              await adjustLotBalance(tx, line.toolTypeId, transitLoc, -missing, 0n);
              await adjustLotBalance(tx, line.toolTypeId, fromLoc, missing, 0n);
              await recordToolMovement(tx, {
                projectId: transfer.fromProjectId,
                kind: 'DIEU_CHUYEN_DEN',
                toolTypeId: line.toolTypeId,
                toolItemId: null,
                quantity: missing,
                from: transitLoc,
                to: fromLoc,
                sourceType: 'TRANSFER',
                sourceId: transfer.id,
                performedById: me.userId,
                note: `Nhận thiếu điều chuyển ${transfer.number} — trả về nơi gửi`,
              });
            }
          } else {
            // BIEN_BAN_MAT: tự sinh biên bản mất nháp đúng số thiếu; phần thiếu giữ ở DANG_CHUYEN cho tới khi xác nhận biên bản (M31-11).
            const { seq, number } = await nextIncidentSeq(tx, incidentScopeKey, cfg.tienToBienBan);
            const inc = await tx.toolIncidentReport.create({
              data: {
                projectId: incidentProjectId,
                scopeKey: incidentScopeKey,
                seq,
                number,
                kind: 'MAT',
                status: 'NHAP',
                toolTypeId: line.toolTypeId,
                toolItemId: line.toolItemId,
                quantity: formatQuantity(missing),
                warehouseId: transfer.toWarehouseId ?? transfer.fromWarehouseId,
                discoveredDate: todayDate,
                description: `Nhận thiếu khi điều chuyển ${transfer.number} (thiếu ${formatQuantity(missing)}).`,
                sourceType: 'TRANSFER_SHORTAGE',
                sourceId: transfer.id,
                createdById: me.userId,
                note: input.ghiChu ?? null,
              },
            });
            incidents.push(inc);
          }
        }
      }

      const nextStatus: ToolTransferStatus = hasShortage ? 'NHAN_THIEU' : 'DA_NHAN';
      const updatedTransfer = await tx.toolTransfer.update({
        where: { id: transfer.id },
        data: {
          status: nextStatus,
          receiverUserId: me.userId,
          receivedAt: now,
          shortageAction: hasShortage ? input.xuLyThieu! : null,
        },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolTransfer',
        entityId: transfer.id,
        action: hasShortage ? 'NHAN_THIEU' : 'DA_NHAN',
        projectId: transfer.toProjectId,
        userId: me.userId,
        before: { status: 'DANG_CHUYEN' },
        after: { status: nextStatus, xuLyThieu: hasShortage ? input.xuLyThieu : null, soBienBanMatNhap: incidents.length },
      });
      return { done: updatedTransfer, draftIncidents: incidents };
    });

    const [formatted] = await this.formatTransfers([done]);
    return {
      ...formatted,
      bienBanMatNhap: draftIncidents.map((i) => toolIncidentView(i)),
    };
  }

  @Post('cong-cu/dieu-chuyen/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const transfer = await this.loadTransferOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', transfer.fromProjectId);
    if (transfer.status !== 'NHAP') {
      throw new ConflictException('Chỉ hủy được phiếu điều chuyển ở trạng thái nháp.');
    }
    const input = parseInput(CancelTransferInput, body);
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.toolTransfer.update({
        where: { id: transfer.id },
        data: { status: 'HUY', cancelReason: input.lyDo },
        include: { lines: { orderBy: { sortOrder: 'asc' } } },
      });
      await writeAudit(tx, {
        entityType: 'ToolTransfer',
        entityId: transfer.id,
        action: 'HUY',
        projectId: transfer.fromProjectId,
        userId: me.userId,
        before: { status: 'NHAP' },
        after: { status: 'HUY', lyDo: input.lyDo },
      });
      return next;
    });
    const [formatted] = await this.formatTransfers([updated]);
    return formatted;
  }

  // ---------------------------------------------------------------- Helpers

  private async loadTransferOr404(id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy phiếu điều chuyển.');
    const t = await this.prisma.toolTransfer.findUnique({
      where: { id },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!t) throw new NotFoundException('Không tìm thấy phiếu điều chuyển.');
    return t;
  }

  private canViewTransfer(me: UserContext, t: { fromProjectId: string | null; toProjectId: string | null }): boolean {
    const canFrom = can(me, 'CONG_CU_XEM', t.fromProjectId) && hasFullToolView(me, t.fromProjectId);
    const canTo = can(me, 'CONG_CU_XEM', t.toProjectId) && hasFullToolView(me, t.toProjectId);
    return canFrom || canTo;
  }

  private fromLocationOf(t: { fromLocationKind: 'KHO' | 'DU_AN' | string; fromWarehouseId: string | null; fromProjectId: string | null }): ToolLocationRef {
    if (t.fromLocationKind === 'KHO') {
      return { locationKind: 'KHO', warehouseId: t.fromWarehouseId, scopeProjectId: t.fromProjectId };
    }
    return { locationKind: 'DU_AN', locationProjectId: t.fromProjectId, scopeProjectId: t.fromProjectId };
  }

  private toLocationOf(t: { toLocationKind: 'KHO' | 'DU_AN' | string; toWarehouseId: string | null; toProjectId: string | null }): ToolLocationRef {
    if (t.toLocationKind === 'KHO') {
      return { locationKind: 'KHO', warehouseId: t.toWarehouseId, scopeProjectId: t.toProjectId };
    }
    return { locationKind: 'DU_AN', locationProjectId: t.toProjectId, scopeProjectId: t.toProjectId };
  }

  /** Xác thực nơi nhận điều chuyển (người lập ở dự án A vẫn gửi được sang kho/dự án B mà không cần quyền xem dữ liệu dự án B). */
  private async resolveDestinationPool(denKhoId?: string | null, denDuAnId?: string | null) {
    const hasWh = Boolean(denKhoId);
    const hasPrj = Boolean(denDuAnId);
    if (hasWh === hasPrj) {
      throw new BadRequestException('Phải chọn đúng một nơi nhận: kho (denKhoId) hoặc dự án (denDuAnId).');
    }
    if (denKhoId) {
      const wh = await this.prisma.warehouse.findUnique({ where: { id: denKhoId } });
      if (!wh) throw new NotFoundException('Không tìm thấy kho nhận.');
      if (!wh.active) throw new ConflictException('Kho nhận đã ngừng dùng.');
      return {
        loc: { locationKind: 'KHO' as const, warehouseId: wh.id, scopeProjectId: wh.projectId },
        scopeProjectId: wh.projectId,
        warehouseId: wh.id,
      };
    }
    const prj = await this.prisma.project.findUnique({ where: { id: denDuAnId! }, select: { id: true } });
    if (!prj) throw new NotFoundException('Không tìm thấy dự án nhận.');
    return {
      loc: { locationKind: 'DU_AN' as const, locationProjectId: prj.id, scopeProjectId: prj.id },
      scopeProjectId: prj.id,
      warehouseId: null,
    };
  }

  private async prepareLines(fromLoc: ToolLocationRef, rawLines: z.infer<typeof TransferLineInput>[]) {
    const itemIds = rawLines.map((l) => l.caiId).filter((v): v is string => Boolean(v));
    const items = itemIds.length ? await this.prisma.toolItem.findMany({ where: { id: { in: itemIds } } }) : [];
    const itemsById = new Map(items.map((i) => [i.id, i]));

    const typeIds = new Set<string>();
    for (const l of rawLines) if (l.loaiId) typeIds.add(l.loaiId);
    for (const i of items) typeIds.add(i.toolTypeId);
    const types = await this.prisma.toolType.findMany({ where: { id: { in: [...typeIds] } } });
    const typesById = new Map(types.map((t) => [t.id, t]));

    const problems: string[] = [];
    const seenItems = new Set<string>();
    const seenLots = new Set<string>();
    const prepared: { toolTypeId: string; toolItemId: string | null; quantity: bigint; note: string | null }[] = [];

    rawLines.forEach((line, idx) => {
      const at = `Dòng ${idx + 1}`;
      if (line.caiId) {
        const item = itemsById.get(line.caiId);
        if (!item) {
          problems.push(`${at}: không tìm thấy công cụ theo cái.`);
          return;
        }
        if (line.loaiId && line.loaiId !== item.toolTypeId) {
          problems.push(`${at}: công cụ không khớp với loại công cụ đã chọn.`);
          return;
        }
        if (seenItems.has(item.id)) {
          problems.push(`${at}: công cụ "${item.code}" bị ghi trùng trong phiếu.`);
          return;
        }
        seenItems.add(item.id);
        prepared.push({ toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE, note: line.ghiChu ?? null });
      } else {
        if (!line.loaiId) {
          problems.push(`${at}: cần chọn cái (caiId) hoặc loại theo lô (loaiId).`);
          return;
        }
        const type = typesById.get(line.loaiId);
        if (!type) {
          problems.push(`${at}: không tìm thấy loại công cụ.`);
          return;
        }
        if (type.trackingMode !== 'THEO_LO') {
          problems.push(`${at}: loại "${type.code}" theo dõi từng cái, bắt buộc chọn caiId.`);
          return;
        }
        if (!line.soLuong) {
          problems.push(`${at}: loại theo lô "${type.code}" bắt buộc có số lượng.`);
          return;
        }
        if (seenLots.has(type.id)) {
          problems.push(`${at}: loại theo lô "${type.code}" bị ghi trùng trong phiếu.`);
          return;
        }
        seenLots.add(type.id);
        prepared.push({ toolTypeId: type.id, toolItemId: null, quantity: line.soLuong, note: line.ghiChu ?? null });
      }
    });
    if (problems.length) throw new BadRequestException({ message: 'Các dòng điều chuyển chưa hợp lệ.', chiTiet: problems });

    await this.verifyLinesAtOrigin(
      this.prisma,
      fromLoc,
      prepared.map((p) => ({
        toolTypeId: p.toolTypeId,
        toolItemId: p.toolItemId,
        sentQuantity: { toFixed: () => formatQuantity(p.quantity) },
      })),
    );
    return prepared;
  }

  private async verifyLinesAtOrigin(
    db: Pick<PrismaService, 'toolItem' | 'toolLotBalance'>,
    fromLoc: ToolLocationRef,
    lines: readonly { toolTypeId: string; toolItemId: string | null; sentQuantity: { toFixed(d: number): string } }[],
  ) {
    const expectedKey = locationKey(fromLoc);
    const itemIds = lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
    const items = itemIds.length ? await db.toolItem.findMany({ where: { id: { in: itemIds } } }) : [];
    const itemsById = new Map(items.map((i) => [i.id, i]));

    const lotDemand = new Map<string, bigint>();
    for (const line of lines) {
      if (line.toolItemId) {
        const item = itemsById.get(line.toolItemId);
        if (!item) throw new NotFoundException('Không tìm thấy công cụ theo cái.');
        if (item.locationKind === 'DANG_CHUYEN') {
          throw new ConflictException(`Công cụ "${item.code}" đang điều chuyển ở phiếu khác.`);
        }
        if (locationKey(itemLocationRef(item)) !== expectedKey) {
          throw new ConflictException(`Công cụ "${item.code}" không nằm ở kho/dự án gửi.`);
        }
        if (item.condition === 'MAT' || item.condition === 'THANH_LY') {
          throw new ConflictException(`Công cụ "${item.code}" ở tình trạng ${item.condition}, không thể điều chuyển.`);
        }
      } else {
        const qty = parseQuantity(line.sentQuantity.toFixed(4)) ?? 0n;
        lotDemand.set(line.toolTypeId, (lotDemand.get(line.toolTypeId) ?? 0n) + qty);
      }
    }

    for (const [toolTypeId, needed] of lotDemand) {
      const bal = await db.toolLotBalance.findUnique({
        where: { toolTypeId_locationKey: { toolTypeId, locationKey: expectedKey } },
      });
      const avail = bal ? (parseQuantity(bal.quantity.toFixed(4)) ?? 0n) : 0n;
      if (avail < needed) {
        throw new ConflictException(`Số lượng tồn lô ở nơi gửi không đủ để điều chuyển (còn ${formatQuantity(avail)}, cần ${formatQuantity(needed)}).`);
      }
    }
  }

  private async formatTransfers(transfers: (Parameters<typeof toolTransferView>[0])[]) {
    const typeIds = new Set<string>();
    const itemIds = new Set<string>();
    for (const t of transfers) {
      for (const l of t.lines ?? []) {
        typeIds.add(l.toolTypeId);
        if (l.toolItemId) itemIds.add(l.toolItemId);
      }
    }
    const [types, items] = await Promise.all([
      typeIds.size ? this.prisma.toolType.findMany({ where: { id: { in: [...typeIds] } } }) : [],
      itemIds.size ? this.prisma.toolItem.findMany({ where: { id: { in: [...itemIds] } } }) : [],
    ]);
    const typesById = new Map(types.map((t) => [t.id, t]));
    const itemsById = new Map(items.map((i) => [i.id, i]));
    return transfers.map((t) => toolTransferView(t, typesById, itemsById));
  }
}
