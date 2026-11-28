// M12-6b (docs/48 mục 10, 17; docs/45 mục 3): biên bản giao nhận hàng GIAO THẲNG công trình — thay phiếu nhập kho trong đối chiếu
// ba chiều (hóa đơn – đơn mua – biên bản giao nhận) cho các dòng đơn mua có cờ giao thẳng.
// - Lập theo MỘT đơn mua đã duyệt; mỗi dòng trỏ tới một dòng đơn mua giao thẳng. Không có đơn giá (người ở công trường không cần
//   thấy giá mua). Ngày giao không trước ngày đơn mua, không sau hôm nay.
// - Lập: người có quyền nhập xuất kho của dự án (thủ kho — người đang nhận hàng tại công trường), giống phiếu nhập.
// - Xác nhận: NGƯỜI KHÁC người lập (chống thất thoát, IAM-02), có quyền đề xuất vật tư (chỉ huy trưởng — người dùng hàng) hoặc
//   nhập xuất kho. Lúc xác nhận khóa đơn mua và kiểm lũy kế đã giao không vượt số đặt cộng dung sai nhận vượt (cấu hình M9-3).
//   Chỉ biên bản ĐÃ XÁC NHẬN mới tính là "đã nhận" (receivedByOrderLine) cho đối chiếu ba chiều và tiến độ đơn mua.
// - Hủy (có lý do): biên bản nháp hoặc đã xác nhận; đã xác nhận thì không được để lũy kế hóa đơn (chờ duyệt, đã duyệt) của dòng
//   vượt số đã giao còn lại (cộng dung sai số lượng hóa đơn) — hủy hóa đơn trước. Biên bản nháp xóa được. Không sửa: sai thì hủy, lập lại.
// - Đây là kiểm soát nội bộ theo đặc tả, không phải quy tắc pháp lý; không phải biểu mẫu nhà nước.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { materialsById } from '../stock/stock-queries.js';
import { maxReceivable } from './purchasing-calc.js';
import { loadOrder, purchasingConfig, receivedByOrderLine, scaled } from './purchasing-queries.js';
import { withTolerance } from './supplier-calc.js';

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);
const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const NoteInput = z.object({
  donMuaId: zUuid,
  ngay: zDate,
  soChungTu: zText(200),
  noiNhan: zText(300),
  ghiChu: zText(1000),
  dong: z.array(z.object({ dongDonMuaId: zUuid, soLuong: zPositiveQuantity, ghiChu: zText(500) })).min(1, 'Biên bản phải có ít nhất một dòng.').max(300),
});
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
const STATUSES = ['NHAP', 'DA_XAC_NHAN', 'HUY'] as const;

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
const loadNote = (db: ScopedPrisma, id: string) => db.deliveryNote.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
type NoteRow = NonNullable<Awaited<ReturnType<typeof loadNote>>>;

/** Xem biên bản: người xem kho hoặc xem đơn mua của dự án. */
function requireView(me: UserContext, projectId: string): void {
  if (!can(me, 'KHO_XEM', projectId) && !can(me, 'DON_MUA_XEM', projectId)) requirePermission(me, 'KHO_XEM', projectId);
}

@Controller()
export class DeliveryNotesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/bien-ban-giao-nhan')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('donMuaId') orderId?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requireView(me, projectId);
    const rows = await scoped.deliveryNote.findMany({
      where: { projectId, ...(orderId && zUuid.safeParse(orderId).success ? { purchaseOrderId: orderId } : {}), ...((STATUSES as readonly string[]).includes(status ?? '') ? { status: status as (typeof STATUSES)[number] } : {}) },
      include: { lines: { orderBy: { sortOrder: 'asc' } } },
      orderBy: [{ date: 'desc' }, { seq: 'desc' }],
    });
    return Promise.all(rows.map((r) => this.view(scoped, r)));
  }

  @Get('bien-ban-giao-nhan/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const note = await this.noteOr404(scoped, id);
    requireView(me, note.projectId);
    return this.view(scoped, note);
  }

  /** Lập biên bản giao nhận (nháp) theo một đơn mua đã duyệt, chỉ cho dòng hàng giao thẳng. */
  @Post('du-an/:projectId/bien-ban-giao-nhan')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'KHO_NHAP_XUAT', projectId);
    const input = parseInput(NoteInput, body);
    const order = await scoped.purchaseOrder.findFirst({ where: { id: input.donMuaId, projectId }, include: { lines: true } });
    const problems: string[] = [];
    if (!order) throw new BadRequestException({ message: 'Biên bản giao nhận chưa hợp lệ.', chiTiet: ['Không tìm thấy đơn mua trong dự án.'] });
    if (order.status !== 'DA_DUYET') problems.push('Chỉ lập biên bản giao nhận cho đơn mua đang ở trạng thái đã duyệt.');
    if (input.ngay > today()) problems.push('Ngày giao nhận không được sau hôm nay.');
    if (input.ngay < order.date) problems.push('Ngày giao nhận không được trước ngày đơn mua.');
    const materials = await materialsById(scoped, order.lines.map((l) => l.materialId));
    input.dong.forEach((d, i) => {
      const line = order.lines.find((l) => l.id === d.dongDonMuaId);
      if (!line) problems.push(`Dòng ${i + 1}: không thuộc đơn mua ${order.number}.`);
      else if (!line.directDelivery) problems.push(`Dòng ${i + 1}: ${materials.get(line.materialId)?.name ?? 'vật tư'} là hàng nhập kho — lập phiếu nhập kho, không lập biên bản giao nhận.`);
    });
    if (problems.length) throw new BadRequestException({ message: 'Biên bản giao nhận chưa hợp lệ.', chiTiet: problems });
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.deliveryNote.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.deliveryNote.create({
        data: {
          projectId, purchaseOrderId: order.id, seq, number: `BBGN-${String(seq).padStart(4, '0')}`, date: input.ngay, documentRef: input.soChungTu || null, location: input.noiNhan || null, note: input.ghiChu || null, createdById: me.userId,
          lines: { create: input.dong.map((d, i) => ({ projectId, purchaseOrderLineId: d.dongDonMuaId, quantity: formatQuantity(d.soLuong), note: d.ghiChu || null, sortOrder: i })) },
        },
      });
      await writeAudit(tx, { entityType: 'DeliveryNote', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: { soBienBan: row.number, donMua: order.number, soDong: input.dong.length } });
      return row;
    });
    return this.view(scoped, (await loadNote(scoped, created.id))!);
  }

  /** Xác nhận đã nhận hàng: người khác người lập; lũy kế đã giao không vượt số đặt cộng dung sai nhận vượt. */
  @Post('bien-ban-giao-nhan/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const note = await this.noteOr404(scoped, id);
    if (!can(me, 'VAT_TU_DE_XUAT', note.projectId) && !can(me, 'KHO_NHAP_XUAT', note.projectId)) throw new ForbiddenException('Bạn không có quyền xác nhận biên bản giao nhận (cần quyền VAT_TU_DE_XUAT hoặc KHO_NHAP_XUAT).');
    requireDifferentApprover(note.createdById, me.userId);
    const config = await purchasingConfig(this.prisma);
    await scoped.$transaction(async (tx) => {
      const db = tx as unknown as ScopedPrisma;
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${note.purchaseOrderId}::uuid FOR UPDATE`;
      const fresh = (await loadNote(db, id))!;
      if (fresh.status !== 'NHAP') throw new ConflictException(fresh.status === 'HUY' ? 'Biên bản này đã hủy.' : 'Biên bản này đã được xác nhận.');
      const order = await loadOrder(db, fresh.purchaseOrderId);
      if (!order || order.status !== 'DA_DUYET') throw new ConflictException('Đơn mua của biên bản không còn ở trạng thái đã duyệt (đã đóng hoặc đã hủy).');
      const before = await receivedByOrderLine(db, order.lines.map((l) => l.id));
      const materials = await materialsById(db, order.lines.map((l) => l.materialId));
      const adding = new Map<string, bigint>();
      for (const l of fresh.lines) adding.set(l.purchaseOrderLineId, (adding.get(l.purchaseOrderLineId) ?? 0n) + scaled(l.quantity));
      const problems: string[] = [];
      for (const [lineId, quantity] of adding) {
        const line = order.lines.find((l) => l.id === lineId);
        if (!line || !line.directDelivery) {
          problems.push('Có dòng không còn là dòng hàng giao thẳng của đơn mua.');
          continue;
        }
        const max = maxReceivable(scaled(line.quantity), config.dungSaiNhanVuotPhanVan);
        const got = before.get(lineId) ?? 0n;
        if (got + quantity > max) problems.push(`${materials.get(line.materialId)?.name ?? 'Vật tư'}: đơn ${order.number} đặt ${formatQuantity(scaled(line.quantity))}, đã giao ${formatQuantity(got)}, chỉ còn nhận được ${formatQuantity(max - got > 0n ? max - got : 0n)}.`);
      }
      if (problems.length) throw new ConflictException({ message: 'Chưa xác nhận được biên bản giao nhận.', chiTiet: problems });
      await tx.deliveryNote.update({ where: { id }, data: { status: 'DA_XAC_NHAN', confirmedById: me.userId, confirmedAt: new Date() } });
      await writeAudit(tx, { entityType: 'DeliveryNote', entityId: id, action: 'XAC_NHAN', projectId: fresh.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_XAC_NHAN' } });
    });
    return this.view(scoped, (await loadNote(scoped, id))!);
  }

  /** Hủy biên bản (có lý do). Biên bản đã xác nhận mà hóa đơn đã dựa vào thì phải hủy hóa đơn trước. */
  @Post('bien-ban-giao-nhan/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const note = await this.noteOr404(scoped, id);
    if (!can(me, 'VAT_TU_DE_XUAT', note.projectId) && !can(me, 'KHO_NHAP_XUAT', note.projectId)) throw new ForbiddenException('Bạn không có quyền hủy biên bản giao nhận (cần quyền VAT_TU_DE_XUAT hoặc KHO_NHAP_XUAT).');
    const { lyDo } = parseInput(ReasonInput, body);
    const config = await purchasingConfig(this.prisma);
    await scoped.$transaction(async (tx) => {
      const db = tx as unknown as ScopedPrisma;
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${note.purchaseOrderId}::uuid FOR UPDATE`;
      const fresh = (await loadNote(db, id))!;
      if (fresh.status === 'HUY') throw new ConflictException('Biên bản này đã hủy.');
      if (fresh.status === 'DA_XAC_NHAN') await this.assertNotInvoiced(tx, fresh, config.dungSaiHoaDonSoLuongPhanVan);
      await tx.deliveryNote.update({ where: { id }, data: { status: 'HUY', cancelledById: me.userId, cancelledAt: new Date(), cancelReason: lyDo } });
      await writeAudit(tx, { entityType: 'DeliveryNote', entityId: id, action: 'HUY', projectId: fresh.projectId, userId: me.userId, before: { trangThai: fresh.status }, after: { trangThai: 'HUY', lyDo } });
    });
    return this.view(scoped, (await loadNote(scoped, id))!);
  }

  /** Xóa biên bản còn nháp (người có quyền nhập xuất kho). */
  @Delete('bien-ban-giao-nhan/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const note = await this.noteOr404(scoped, id);
    requirePermission(me, 'KHO_NHAP_XUAT', note.projectId);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.deliveryNote.deleteMany({ where: { id, status: 'NHAP' } });
      if (changed.count !== 1) throw new ConflictException('Chỉ xóa được biên bản còn nháp; biên bản đã xác nhận thì hủy có lý do.');
      await writeAudit(tx, { entityType: 'DeliveryNote', entityId: id, action: 'XOA_NHAP', projectId: note.projectId, userId: me.userId, before: { soBienBan: note.number, soDong: note.lines.length } });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  /** Sau khi bỏ biên bản này, lũy kế hóa đơn (chờ duyệt, đã duyệt) của từng dòng không được vượt số đã giao còn lại (cộng dung sai). */
  private async assertNotInvoiced(tx: Tx, note: NoteRow, quantityBp: number): Promise<void> {
    const db = tx as unknown as ScopedPrisma;
    const lineIds = [...new Set(note.lines.map((l) => l.purchaseOrderLineId))];
    const received = await receivedByOrderLine(db, lineIds);
    const invoiced = await db.supplierInvoiceLine.findMany({ where: { purchaseOrderLineId: { in: lineIds }, invoice: { status: { in: ['CHO_DUYET', 'DA_DUYET'] } } }, select: { purchaseOrderLineId: true, quantity: true } });
    const billed = new Map<string, bigint>();
    for (const r of invoiced) billed.set(r.purchaseOrderLineId, (billed.get(r.purchaseOrderLineId) ?? 0n) + scaled(r.quantity));
    const problems: string[] = [];
    for (const lineId of lineIds) {
      const removing = note.lines.filter((l) => l.purchaseOrderLineId === lineId).reduce((s, l) => s + scaled(l.quantity), 0n);
      const left = (received.get(lineId) ?? 0n) - removing;
      if ((billed.get(lineId) ?? 0n) > withTolerance(left, quantityBp)) problems.push(`Dòng đơn mua đã lên hóa đơn ${formatQuantity(billed.get(lineId)!)}, bỏ biên bản này thì chỉ còn giao ${formatQuantity(left)}.`);
    }
    if (problems.length) throw new ConflictException({ message: 'Biên bản đã được hóa đơn nhà cung cấp dựa vào để đối chiếu; hãy hủy hóa đơn trước.', chiTiet: problems });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async noteOr404(scoped: ScopedPrisma, id: string): Promise<NoteRow> {
    const row = zUuid.safeParse(id).success ? await loadNote(scoped, id) : null;
    if (!row) throw new NotFoundException('Không tìm thấy biên bản giao nhận.');
    return row;
  }

  private async view(scoped: ScopedPrisma, note: NoteRow) {
    const order = await scoped.purchaseOrder.findUnique({ where: { id: note.purchaseOrderId }, include: { lines: true } });
    const materials = await materialsById(scoped, order?.lines.map((l) => l.materialId) ?? []);
    return {
      id: note.id, projectId: note.projectId, so: note.number, ngay: note.date, trangThai: note.status, donMuaId: note.purchaseOrderId, soDonMua: order?.number ?? null,
      soChungTu: note.documentRef, noiNhan: note.location, ghiChu: note.note, nguoiLapId: note.createdById, lapLuc: note.createdAt, nguoiXacNhanId: note.confirmedById, xacNhanLuc: note.confirmedAt,
      nguoiHuyId: note.cancelledById, huyLuc: note.cancelledAt, lyDoHuy: note.cancelReason,
      dong: note.lines.map((l) => {
        const line = order?.lines.find((o) => o.id === l.purchaseOrderLineId);
        const m = line ? materials.get(line.materialId) : undefined;
        return { id: l.id, dongDonMuaId: l.purchaseOrderLineId, vatTuId: line?.materialId ?? null, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', donVi: m?.unit ?? '', soLuong: formatQuantity(scaled(l.quantity)), soLuongDat: line ? formatQuantity(scaled(line.quantity)) : null, ghiChu: l.note };
      }),
    };
  }
}
