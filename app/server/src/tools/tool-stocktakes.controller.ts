// M31-11 (docs/64 mục 3.7, 4.7; kiểm thử số 13): kiểm kê công cụ dụng cụ (số KK-0001).
// - Mở phiên cho một kho hoặc một dự án (gồm cả đồ đang giao cho người, công nhân, tổ đội ở dự án đó) → chụp danh sách dự kiến.
// - Đếm: quét tem QR từng cái (đồ không thuộc danh sách → dòng "thừa/ở sai chỗ" kèm vị trí hệ thống đang ghi) hoặc nhập số đếm lô.
// - Trình → người có CONG_CU_KIEM_KE_DUYET duyệt → KIEM_KE_DIEU_CHINH; cái thiếu tự lập biên bản mất nháp.
// - Không ai duyệt bản kiểm kê do chính mình đếm một mình (tổ kiểm kê ≥ 2 người, hoặc người duyệt khác người đếm).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, projectsWith, inProjectSet, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { ToolStocktake, ToolStocktakeLine, ToolType, ToolItem } from '../generated/prisma/client.js';
import type { ToolLocationKind } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity, QUANTITY_SCALE } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { formatToolQuantity, locationColumns, locationKey, type ToolLocationRef } from './tool-calc.js';
import { toolConfig } from './tool-config.js';
import { createMissingDraft, incidentScopeKey } from './tool-incidents.controller.js';
import {
  adjustLotBalance,
  advisoryLock,
  hasFullToolView,
  itemLocationRef,
  lockToolItems,
  recordToolMovement,
  resolvePoolLocation,
  toolIncidentView,
} from './tool-queries.js';
import { canApproveStocktake, locationRefFromKey, stocktakeLineDiff } from './tool-value-calc.js';

const zNonNegQty = z
  .union([z.string(), z.number()])
  .transform((v) => parseQuantity(typeof v === 'number' ? v.toFixed(4) : v.trim()))
  .refine((v): v is bigint => v !== null && v >= 0n, 'Số đếm phải là số không âm, tối đa 4 chữ số lẻ.');

const COUNT_CONDITIONS = ['TOT', 'CAN_SUA', 'DANG_SUA', 'HONG'] as const;
const PROJECT_SCOPE_KINDS: ToolLocationKind[] = ['DU_AN', 'NGUOI_DUNG', 'CONG_NHAN', 'TO_DOI'];

const OpenInput = z.object({
  khoId: zUuid.nullable().optional(),
  projectId: zUuid.nullable().optional(),
  ngay: zDate,
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});

const CountInput = z.object({
  dong: z
    .array(
      z.object({
        dongId: zUuid,
        coMat: z.boolean().optional(),
        tinhTrang: z.enum(COUNT_CONDITIONS).nullable().optional(),
        soDem: zNonNegQty.optional(),
        ghiChu: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .max(2000)
    .default([]),
  quet: z
    .array(z.object({ maQr: z.string().trim().min(1).max(100), tinhTrang: z.enum(COUNT_CONDITIONS).nullable().optional() }))
    .max(2000)
    .default([]),
});

const CancelInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do hủy.').max(1000) });

@Controller()
export class ToolStocktakesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-cu/kiem-ke')
  async list(@CurrentUser() me: UserContext, @Query('projectId') projectId?: string, @Query('trangThai') status?: string) {
    const viewSet = projectsWith(me, 'CONG_CU_XEM');
    if (viewSet !== 'ALL' && viewSet.size === 0) throw new ForbiddenException('Bạn không có quyền xem kiểm kê công cụ (cần quyền CONG_CU_XEM).');
    const rows = await this.prisma.forUser(me).toolStocktake.findMany({
      where: {
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(status === 'DANG_DEM' || status === 'CHO_DUYET' || status === 'DA_DUYET' || status === 'HUY' ? { status } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return rows.filter((r) => inProjectSet(viewSet, r.projectId) && hasFullToolView(me, r.projectId)).map((r) => this.headView(r));
  }

  @Get('cong-cu/kiem-ke/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const st = await this.loadOr404(id);
    if (!can(me, 'CONG_CU_XEM', st.projectId) || !hasFullToolView(me, st.projectId)) throw new NotFoundException('Không tìm thấy phiên kiểm kê.');
    return this.fullView(st);
  }

  @Post('cong-cu/kiem-ke')
  async open(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(OpenInput, body);
    const pool = await resolvePoolLocation(this.prisma, me, { khoId: input.khoId, projectId: input.projectId }, 'CONG_CU_CAP_PHAT');
    const cfg = await toolConfig(this.prisma);
    const isWarehouse = pool.loc.locationKind === 'KHO';

    const created = await this.prisma.$transaction(async (tx) => {
      // Danh sách dự kiến chụp lúc mở (docs/64 mục 4.7).
      const items = await tx.toolItem.findMany({
        where: isWarehouse
          ? { warehouseId: pool.warehouseId!, locationKind: 'KHO', condition: { notIn: ['MAT', 'THANH_LY'] } }
          : { projectId: pool.scopeProjectId!, locationKind: { in: PROJECT_SCOPE_KINDS }, condition: { notIn: ['MAT', 'THANH_LY'] } },
        orderBy: { code: 'asc' },
      });
      const lots = await tx.toolLotBalance.findMany({
        where: isWarehouse
          ? { locationKey: locationKey(pool.loc), quantity: { gt: 0 } }
          : { projectId: pool.scopeProjectId!, locationKind: { in: PROJECT_SCOPE_KINDS }, quantity: { gt: 0 } },
        orderBy: { locationKey: 'asc' },
      });
      const scopeKey = incidentScopeKey(pool.scopeProjectId, pool.warehouseId);
      await advisoryLock(tx, `ToolStocktake:${scopeKey}`);
      const last = await tx.toolStocktake.aggregate({ where: { scopeKey }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const number = `${cfg.tienToKiemKe}-${String(seq).padStart(4, '0')}`;
      const st = await tx.toolStocktake.create({
        data: {
          projectId: pool.scopeProjectId,
          scopeKey,
          seq,
          number,
          warehouseId: isWarehouse ? pool.warehouseId : null,
          locationProjectId: isWarehouse ? null : pool.scopeProjectId,
          date: input.ngay,
          status: 'DANG_DEM',
          counterUserIds: [me.userId],
          note: input.ghiChu ?? null,
          createdById: me.userId,
        },
      });
      let order = 0;
      await tx.toolStocktakeLine.createMany({
        data: [
          ...items.map((it) => ({
            projectId: st.projectId,
            stocktakeId: st.id,
            toolTypeId: it.toolTypeId,
            toolItemId: it.id,
            locationKey: locationKey(itemLocationRef(it)),
            expectedQuantity: formatQuantity(QUANTITY_SCALE),
            expectedCondition: it.condition,
            sortOrder: order++,
          })),
          ...lots.map((l) => ({
            projectId: st.projectId,
            stocktakeId: st.id,
            toolTypeId: l.toolTypeId,
            toolItemId: null,
            locationKey: l.locationKey,
            expectedQuantity: l.quantity,
            sortOrder: order++,
          })),
        ],
      });
      await writeAudit(tx, {
        entityType: 'ToolStocktake', entityId: st.id, action: 'TAO', projectId: st.projectId, userId: me.userId,
        after: { so: number, soCaiDuKien: items.length, soDongLo: lots.length },
      });
      return st;
    });
    return this.fullView(created);
  }

  /** Ghi đếm: theo dòng (có/không có, tình trạng thực tế, số đếm lô) và/hoặc quét tem QR. */
  @Post('cong-cu/kiem-ke/:id/dem')
  async count(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const st = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', st.projectId);
    const input = parseInput(CountInput, body);
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolStocktake" WHERE id = ${st.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolStocktake.findUniqueOrThrow({ where: { id: st.id }, include: { lines: true } });
      if (fresh.status !== 'DANG_DEM') throw new ConflictException('Phiên kiểm kê không còn ở trạng thái đang đếm.');
      const byId = new Map(fresh.lines.map((l) => [l.id, l]));
      const problems: string[] = [];
      for (const d of input.dong) {
        const line = byId.get(d.dongId);
        if (!line) {
          problems.push(`Dòng ${d.dongId} không thuộc phiên kiểm kê này.`);
          continue;
        }
        if (line.toolItemId) {
          if (d.soDem !== undefined) problems.push('Dòng theo cái ghi có/không có, không ghi số đếm.');
          if (d.coMat === undefined && d.tinhTrang === undefined) continue;
          await tx.toolStocktakeLine.update({
            where: { id: line.id },
            data: {
              present: d.coMat ?? line.present ?? true,
              actualCondition: d.tinhTrang === undefined ? undefined : d.tinhTrang,
              note: d.ghiChu === undefined ? undefined : d.ghiChu,
              countedById: me.userId,
              countedAt: now,
            },
          });
        } else {
          if (d.soDem === undefined) {
            problems.push('Dòng theo lô cần số đếm (soDem).');
            continue;
          }
          await tx.toolStocktakeLine.update({
            where: { id: line.id },
            data: { countedQuantity: formatQuantity(d.soDem), note: d.ghiChu === undefined ? undefined : d.ghiChu, countedById: me.userId, countedAt: now },
          });
        }
      }
      let order = fresh.lines.reduce((m, l) => Math.max(m, l.sortOrder), 0) + 1;
      for (const q of input.quet) {
        const item = await tx.toolItem.findFirst({ where: { qrCode: q.maQr } });
        if (!item) {
          problems.push(`Không tìm thấy công cụ có tem "${q.maQr}".`);
          continue;
        }
        const expected = fresh.lines.find((l) => l.toolItemId === item.id);
        if (expected) {
          await tx.toolStocktakeLine.update({
            where: { id: expected.id },
            data: { present: true, actualCondition: q.tinhTrang === undefined ? undefined : q.tinhTrang, countedById: me.userId, countedAt: now },
          });
        } else {
          // Đồ quét được mà không thuộc danh sách → "thừa/ở sai chỗ", ghi vị trí hệ thống đang ghi.
          const line = await tx.toolStocktakeLine.create({
            data: {
              projectId: fresh.projectId,
              stocktakeId: fresh.id,
              toolTypeId: item.toolTypeId,
              toolItemId: item.id,
              locationKey: locationKey(itemLocationRef(item)),
              expectedQuantity: '0',
              expectedCondition: item.condition,
              isExtra: true,
              present: true,
              actualCondition: q.tinhTrang ?? null,
              countedById: me.userId,
              countedAt: now,
              sortOrder: order++,
            },
          });
          fresh.lines.push(line);
        }
      }
      if (problems.length) throw new BadRequestException({ message: 'Dữ liệu đếm chưa hợp lệ.', chiTiet: problems });
      const counters = fresh.counterUserIds.includes(me.userId) ? fresh.counterUserIds : [...fresh.counterUserIds, me.userId];
      return tx.toolStocktake.update({ where: { id: fresh.id }, data: { counterUserIds: counters } });
    });
    return this.fullView(updated);
  }

  @Post('cong-cu/kiem-ke/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const st = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', st.projectId);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolStocktake" WHERE id = ${st.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolStocktake.findUniqueOrThrow({ where: { id: st.id }, include: { lines: true } });
      if (fresh.status !== 'DANG_DEM') throw new ConflictException('Chỉ trình được phiên đang đếm.');
      const uncounted = fresh.lines.filter((l) => stocktakeLineDiff(this.lineRef(l)) === null);
      if (uncounted.length) throw new ConflictException(`Còn ${uncounted.length} dòng chưa đếm; ghi "không có" cho cái không tìm thấy.`);
      const next = await tx.toolStocktake.update({ where: { id: fresh.id }, data: { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date() } });
      await writeAudit(tx, { entityType: 'ToolStocktake', entityId: fresh.id, action: 'TRINH', projectId: fresh.projectId, userId: me.userId, before: { status: 'DANG_DEM' }, after: { status: 'CHO_DUYET' } });
      return next;
    });
    return this.fullView(updated);
  }

  @Post('cong-cu/kiem-ke/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const st = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_KIEM_KE_DUYET', st.projectId);
    if (!canApproveStocktake(me.userId, st.counterUserIds)) {
      throw new ForbiddenException('Bạn đã đếm một mình phiên kiểm kê này nên không tự duyệt được; cần người duyệt khác hoặc tổ kiểm kê ít nhất 2 người.');
    }
    const cfg = await toolConfig(this.prisma);
    const { updated, drafts } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "ToolStocktake" WHERE id = ${st.id}::uuid FOR UPDATE`;
      const fresh = await tx.toolStocktake.findUniqueOrThrow({ where: { id: st.id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
      if (fresh.status !== 'CHO_DUYET') throw new ConflictException('Chỉ duyệt được phiên kiểm kê đã trình.');
      if (!canApproveStocktake(me.userId, fresh.counterUserIds)) {
        throw new ForbiddenException('Bạn đã đếm một mình phiên kiểm kê này nên không tự duyệt được.');
      }
      const poolLoc: ToolLocationRef = fresh.warehouseId
        ? { locationKind: 'KHO', warehouseId: fresh.warehouseId, scopeProjectId: fresh.projectId }
        : { locationKind: 'DU_AN', locationProjectId: fresh.locationProjectId, scopeProjectId: fresh.locationProjectId };
      const itemIds = fresh.lines.map((l) => l.toolItemId).filter((v): v is string => v !== null);
      await lockToolItems(tx, itemIds);
      const items = new Map((await tx.toolItem.findMany({ where: { id: { in: itemIds } } })).map((i) => [i.id, i]));
      const drafts = [];
      const note = `Kiểm kê ${fresh.number}`;

      for (const line of fresh.lines) {
        if (line.toolItemId) {
          const item = items.get(line.toolItemId);
          if (!item) continue;
          const itemLoc = itemLocationRef(item);
          if (line.isExtra) {
            // Thừa/ở sai chỗ: đưa về vị trí kiểm kê (trừ đồ đang điều chuyển hoặc đã thanh lý).
            if (item.locationKind === 'DANG_CHUYEN' || item.condition === 'THANH_LY') continue;
            const cond = line.actualCondition ?? (item.condition === 'MAT' ? 'TOT' : item.condition);
            await tx.toolItem.update({ where: { id: item.id }, data: { ...locationColumns(poolLoc), condition: cond, activeTransferId: null } });
            await recordToolMovement(tx, {
              projectId: poolLoc.scopeProjectId, kind: 'KIEM_KE_DIEU_CHINH', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
              from: itemLoc, to: poolLoc, sourceType: 'STOCKTAKE', sourceId: fresh.id, conditionAfter: cond, performedById: me.userId,
              note: `${note}: thừa/ở sai chỗ (hệ thống ghi ${line.locationKey ?? '—'})`,
            });
            continue;
          }
          if (line.present === false) {
            // Cái thiếu → biên bản mất nháp (biến động BAO_MAT chỉ sinh khi xác nhận biên bản).
            if (item.condition === 'MAT' || item.condition === 'THANH_LY') continue;
            const open = await tx.toolIncidentReport.findFirst({
              where: { toolItemId: item.id, OR: [{ status: 'NHAP' }, { status: 'DA_XAC_NHAN', closedAction: null }] },
              select: { id: true },
            });
            if (open) continue;
            drafts.push(await createMissingDraft(tx, me, cfg.tienToBienBan, { ...item, locationKey: locationKey(itemLoc) }, fresh));
            continue;
          }
          if (line.actualCondition && line.actualCondition !== item.condition) {
            await tx.toolItem.update({ where: { id: item.id }, data: { condition: line.actualCondition } });
            await recordToolMovement(tx, {
              projectId: item.projectId, kind: 'KIEM_KE_DIEU_CHINH', toolTypeId: item.toolTypeId, toolItemId: item.id, quantity: QUANTITY_SCALE,
              from: itemLoc, to: itemLoc, sourceType: 'STOCKTAKE', sourceId: fresh.id, conditionAfter: line.actualCondition, performedById: me.userId,
              note: `${note}: tình trạng thực tế ${line.actualCondition}`,
            });
          }
          continue;
        }
        const diff = stocktakeLineDiff(this.lineRef(line));
        if (!diff || !line.locationKey) continue;
        const loc = locationRefFromKey(line.locationKey, fresh.projectId);
        if (!loc) continue;
        if (diff > 0n) {
          await adjustLotBalance(tx, line.toolTypeId, loc, diff, 0n);
          await recordToolMovement(tx, {
            projectId: loc.scopeProjectId, kind: 'KIEM_KE_DIEU_CHINH', toolTypeId: line.toolTypeId, toolItemId: null, quantity: diff,
            from: null, to: loc, sourceType: 'STOCKTAKE', sourceId: fresh.id, performedById: me.userId, note: `${note}: thừa ${formatQuantity(diff)}`,
          });
        } else {
          await adjustLotBalance(tx, line.toolTypeId, loc, diff, 0n);
          await recordToolMovement(tx, {
            projectId: loc.scopeProjectId, kind: 'KIEM_KE_DIEU_CHINH', toolTypeId: line.toolTypeId, toolItemId: null, quantity: -diff,
            from: loc, to: null, sourceType: 'STOCKTAKE', sourceId: fresh.id, performedById: me.userId, note: `${note}: thiếu ${formatQuantity(-diff)}`,
          });
        }
      }

      const next = await tx.toolStocktake.update({ where: { id: fresh.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      await writeAudit(tx, {
        entityType: 'ToolStocktake', entityId: fresh.id, action: 'DUYET', projectId: fresh.projectId, userId: me.userId,
        before: { status: 'CHO_DUYET' }, after: { status: 'DA_DUYET', soBienBanMatNhap: drafts.length },
      });
      return { updated: next, drafts };
    });
    return { ...(await this.fullView(updated)), bienBanMatNhap: drafts.map((d) => toolIncidentView(d)) };
  }

  @Post('cong-cu/kiem-ke/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const st = await this.loadOr404(id);
    requirePermission(me, 'CONG_CU_CAP_PHAT', st.projectId);
    const input = parseInput(CancelInput, body);
    if (st.status !== 'DANG_DEM' && st.status !== 'CHO_DUYET') throw new ConflictException('Chỉ hủy được phiên đang đếm hoặc chờ duyệt.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.toolStocktake.update({ where: { id: st.id }, data: { status: 'HUY', cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'ToolStocktake', entityId: st.id, action: 'HUY', projectId: st.projectId, userId: me.userId, before: { status: st.status }, after: { status: 'HUY', lyDo: input.lyDo } });
      return next;
    });
    return this.headView(updated);
  }

  // ---------------------------------------------------------------- Helpers

  private async loadOr404(id: string): Promise<ToolStocktake> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy phiên kiểm kê.');
    const row = await this.prisma.toolStocktake.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy phiên kiểm kê.');
    return row;
  }

  private lineRef(l: ToolStocktakeLine) {
    return {
      toolItemId: l.toolItemId,
      isExtra: l.isExtra,
      expectedQuantity: parseQuantity(l.expectedQuantity.toFixed(4)) ?? 0n,
      present: l.present,
      countedQuantity: l.countedQuantity === null ? null : (parseQuantity(l.countedQuantity.toFixed(4)) ?? 0n),
    };
  }

  private headView(st: ToolStocktake) {
    return {
      id: st.id,
      so: st.number,
      projectId: st.projectId,
      khoId: st.warehouseId,
      duAnViTriId: st.locationProjectId,
      ngay: st.date.toISOString().slice(0, 10),
      trangThai: st.status,
      toKiemKe: st.counterUserIds,
      nguoiTrinhId: st.submittedById,
      trinhLuc: st.submittedAt,
      nguoiDuyetId: st.approvedById,
      duyetLuc: st.approvedAt,
      lyDoHuy: st.cancelReason,
      ghiChu: st.note,
      nguoiLapId: st.createdById,
      taoLuc: st.createdAt,
    };
  }

  private async fullView(st: ToolStocktake) {
    const lines = await this.prisma.toolStocktakeLine.findMany({ where: { stocktakeId: st.id }, orderBy: { sortOrder: 'asc' } });
    const [types, items] = await Promise.all([
      this.prisma.toolType.findMany({ where: { id: { in: [...new Set(lines.map((l) => l.toolTypeId))] } } }),
      this.prisma.toolItem.findMany({ where: { id: { in: lines.map((l) => l.toolItemId).filter((v): v is string => v !== null) } } }),
    ]);
    const typesById = new Map<string, ToolType>(types.map((t) => [t.id, t]));
    const itemsById = new Map<string, ToolItem>(items.map((i) => [i.id, i]));
    let thieu = 0;
    let thua = 0;
    let chuaDem = 0;
    const dong = lines.map((l) => {
      const t = typesById.get(l.toolTypeId);
      const it = l.toolItemId ? itemsById.get(l.toolItemId) : null;
      const diff = stocktakeLineDiff(this.lineRef(l));
      if (diff === null) chuaDem++;
      else if (diff < 0n) thieu++;
      else if (diff > 0n) thua++;
      return {
        id: l.id,
        loaiId: l.toolTypeId,
        ...(t ? { maLoai: t.code, tenLoai: t.name, donVi: t.unit, theoDoi: t.trackingMode } : {}),
        caiId: l.toolItemId,
        ...(it ? { maCai: it.code, maQr: it.qrCode } : {}),
        khoaViTri: l.locationKey,
        thuaHoacSaiCho: l.isExtra,
        viTriHeThong: l.isExtra ? l.locationKey : null,
        soDuKien: formatToolQuantity(l.expectedQuantity),
        tinhTrangDuKien: l.expectedCondition,
        coMat: l.present,
        tinhTrangThucTe: l.actualCondition,
        soDem: l.countedQuantity === null ? null : formatToolQuantity(l.countedQuantity),
        chenhLech: diff === null ? null : formatQuantity(diff),
        nguoiDemId: l.countedById,
        demLuc: l.countedAt,
        ghiChu: l.note,
      };
    });
    return { ...this.headView(st), tongHop: { soDong: dong.length, chuaDem, thieu, thua }, dong };
  }
}
