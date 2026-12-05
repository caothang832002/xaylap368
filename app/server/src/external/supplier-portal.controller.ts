// M8-10 (docs/58 mục G.1, G.2; kiểm thử G.4 số 1–4): cổng của NHÀ CUNG CẤP (tài khoản ngoài vai trò NHA_CUNG_CAP).
// - Đóng theo mặc định như mọi tài khoản ngoài: chỉ các đường dẫn `nha-cung-cap/...` dưới đây mở cho vai trò này. Đường dẫn mua sắm
//   nội bộ (yêu cầu báo giá, đơn mua, kho, hóa đơn) KHÔNG mở; lớp lọc dòng còn đóng hẳn các bảng mua sắm với tài khoản ngoài.
// - Mọi bản ghi đọc ở đây đều kiểm hai điều: đúng ĐỐI TÁC của tài khoản (partnerId) và đúng DỰ ÁN tài khoản được mời làm nhà cung cấp.
//   Yêu cầu báo giá cấp công ty (không dự án) mở khi tài khoản còn ít nhất một lời mời hiệu lực và đối tác được mời trong yêu cầu đó.
// - Không trả: nhà cung cấp khác, báo giá của nhà cung cấp khác, đơn giá ước tính, đề xuất gốc, hạng mục BOQ, kho, giá sổ kho,
//   dung sai đối chiếu nội bộ, ghi chú nội bộ.
// - Hóa đơn – công nợ của mình chỉ khi dự án bật cờ `supplierPayables` (mặc định tắt).
// - Lịch giao đề xuất KHÔNG đổi ngày giao dự kiến của đơn; chỉ khi phòng vật tư chấp nhận (purchasing/delivery-plans.controller.ts).
// - M8-10b (docs/58 mục G.3, E.2): nhà cung cấp đính kèm tệp vào báo giá của chính mình (Attachment `Quotation`) và tải lại tệp mình đã gửi.
//   Không qua đường dẫn tệp chung `/tep` (vẫn đóng với nhà cung cấp); phòng vật tư tải tệp như cũ qua `/tep/:id`.
// Phạm vi mặc định do phiên tự động đặt, chờ 368 chốt (docs/58 mục 9 điểm 11).
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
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
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { ExternalAllowed, externalFeatureOn } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { MAX_BYTES, sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { recordQuotation, QuotationInput } from '../purchasing/quotations.controller.js';
import { isQuotationLate } from '../purchasing/quotation-calc.js';
import { loadQuotationRequest } from '../purchasing/quotation-queries.js';
import { receivedByOrderLine, scaled } from '../purchasing/purchasing-queries.js';
import { paidByInvoice } from '../purchasing/supplier-queries.js';

/** Trạng thái đơn mua nhà cung cấp được thấy: từ đã duyệt trở đi (không thấy nháp, chờ duyệt, đã hủy). */
export const SUPPLIER_VISIBLE_ORDER_STATUSES = ['DA_DUYET', 'DA_DONG'] as const;

const SupplierQuotationInput = QuotationInput.omit({ nhaCungCapId: true, ngayNhan: true });

const ConfirmInput = z.object({ ghiChu: z.string().trim().max(1000).nullable().optional() });

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);

export const DeliveryPlanInput = z.object({
  ngay: zDate,
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z.array(z.object({ dongDonMuaId: zUuid, soLuong: zPositiveQuantity })).min(1, 'Lịch giao phải có ít nhất một dòng.').max(300),
});

/** Lý do lệch đối chiếu ba chiều nói chung cho nhà cung cấp — không lộ dung sai, số đã nhập kho hay đơn giá nội bộ. */
const MATCH_ISSUE_TEXT: Record<string, string> = {
  VUOT_SO_LUONG_NHAP: 'Số lượng trên hóa đơn vượt số đã nhận',
  VUOT_SO_LUONG_DAT: 'Số lượng trên hóa đơn vượt số đặt mua',
  LECH_GIA: 'Đơn giá trên hóa đơn khác đơn giá đơn mua',
};

/**
 * M8-10b: loại tệp nhà cung cấp được đính kèm vào báo giá (theo đuôi tệp) và số tệp tối đa mỗi lần gửi báo giá.
 * Giá trị mặc định do phiên tự động đặt (docs/58 không nêu), chờ 368 chốt.
 */
export const SUPPLIER_QUOTATION_FILE_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.xls', '.xlsx', '.doc', '.docx'] as const;
export const SUPPLIER_QUOTATION_MAX_FILES = 20;

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

interface SupplierScope {
  partnerId: string;
  projectIds: string[];
}

/** Tài khoản đang gọi phải là nhà cung cấp có đối tác. Người trong công ty dùng màn hình mua sắm. */
export function supplierScopeOf(me: UserContext): SupplierScope {
  if (!me.external) throw new ForbiddenException('Đường dẫn này dành cho tài khoản nhà cung cấp. Người trong công ty xem ở màn hình Vật tư kho.');
  const projectIds = [...new Set(me.roles.filter((r) => r.role === 'NHA_CUNG_CAP' && r.projectId).map((r) => r.projectId!))];
  if (!me.partnerId || projectIds.length === 0) throw new ForbiddenException('Tài khoản này không phải tài khoản nhà cung cấp.');
  return { partnerId: me.partnerId, projectIds };
}

function quotationStateForSupplier(status: string, deadline: Date, now: Date): 'CON_HAN' | 'HET_HAN' | 'DA_DONG' | 'DA_HUY' {
  if (status === 'HUY') return 'DA_HUY';
  if (status !== 'DA_GUI') return 'DA_DONG';
  return deadline.getTime() >= now.getTime() ? 'CON_HAN' : 'HET_HAN';
}

@Controller()
export class SupplierPortalController {
  constructor(private readonly prisma: PrismaService) {}

  /** Đọc thẳng, KHÔNG qua lớp lọc dòng (bảng mua sắm đóng với tài khoản ngoài): mọi hàm dưới đây tự kiểm đối tác và dự án trước. */
  private get system(): ScopedPrisma {
    return this.prisma as unknown as ScopedPrisma;
  }

  // ------------------------------------------------------------ Yêu cầu báo giá

  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/yeu-cau-bao-gia')
  async requests(@CurrentUser() me: UserContext) {
    const scope = supplierScopeOf(me);
    const rows = await this.prisma.quotationRequest.findMany({
      where: { status: { not: 'NHAP' }, invites: { some: { supplierId: scope.partnerId } }, OR: [{ projectId: { in: scope.projectIds } }, { projectId: null }] },
      orderBy: [{ deadline: 'desc' }],
      take: 500,
      select: { id: true, projectId: true, number: true, date: true, deadline: true, status: true, _count: { select: { lines: true } } },
    });
    const sent = await this.prisma.quotation.groupBy({ by: ['requestId'], where: { supplierId: scope.partnerId, requestId: { in: rows.map((r) => r.id) } }, _max: { revision: true } });
    const sentOf = new Map(sent.map((s) => [s.requestId, s._max.revision ?? 0]));
    const projectNames = await this.projectNames(rows.map((r) => r.projectId));
    const now = new Date();
    return rows.map((r) => ({
      id: r.id, so: r.number, ngay: r.date, hanNhan: r.deadline, duAnId: r.projectId, tenDuAn: r.projectId ? (projectNames.get(r.projectId) ?? null) : null,
      trangThai: quotationStateForSupplier(r.status, r.deadline, now), soDong: r._count.lines, soLanDaGui: sentOf.get(r.id) ?? 0,
    }));
  }

  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/yeu-cau-bao-gia/:id')
  async request(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scope = supplierScopeOf(me);
    const req = await this.requestFor(scope, id);
    return this.requestView(scope, req);
  }

  /** Gửi báo giá (hoặc gửi lại trước hạn: bản mới, bản cũ giữ). Sau hạn, yêu cầu đã đóng hoặc hủy: từ chối. Chỉ cho đối tác của mình. */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Post('nha-cung-cap/yeu-cau-bao-gia/:id/bao-gia')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scope = supplierScopeOf(me);
    const req = await this.requestFor(scope, id);
    if (req.status !== 'DA_GUI') throw new ConflictException('Yêu cầu báo giá này không còn nhận báo giá.');
    const now = new Date();
    if (isQuotationLate(req.deadline, now, now)) throw new ConflictException('Đã quá hạn nhận báo giá; không gửi hoặc gửi lại được nữa.');
    const input = parseInput(SupplierQuotationInput, body);
    await recordQuotation(this.system, req, scope.partnerId, input, now, me.userId);
    return this.requestView(scope, (await loadQuotationRequest(this.system, id))!);
  }

  private async requestFor(scope: SupplierScope, id: string) {
    const req = zUuid.safeParse(id).success ? await loadQuotationRequest(this.system, id) : null;
    const open = req && req.status !== 'NHAP' && req.invites.some((i) => i.supplierId === scope.partnerId) && (req.projectId === null || scope.projectIds.includes(req.projectId));
    if (!req || !open) throw new NotFoundException('Không tìm thấy yêu cầu báo giá.');
    return req;
  }

  private async requestView(scope: SupplierScope, req: NonNullable<Awaited<ReturnType<typeof loadQuotationRequest>>>) {
    const materials = await this.materials(req.lines.map((l) => l.materialId));
    const projectNames = await this.projectNames([req.projectId]);
    // Chỉ báo giá của CHÍNH đối tác mình (mọi lần gửi). Không có báo giá, tên hay số lượng nhà cung cấp khác.
    const own = req.quotations.filter((q) => q.supplierId === scope.partnerId).sort((a, b) => b.revision - a.revision);
    const files = await this.quotationFiles(own.map((q) => q.id));
    return {
      id: req.id, so: req.number, ngay: req.date, hanNhan: req.deadline, duAnId: req.projectId, tenDuAn: req.projectId ? (projectNames.get(req.projectId) ?? null) : null,
      noiGiao: req.deliveryLocation, dieuKienGiao: req.deliveryConditions,
      trangThai: quotationStateForSupplier(req.status, req.deadline, new Date()),
      dong: req.lines.map((l) => ({ id: l.id, vatTu: materials.get(l.materialId) ?? null, soLuong: formatQuantity(scaled(l.quantity)), ngayCan: l.neededDate, ghiChu: l.note })),
      baoGiaCuaToi: own.map((q) => ({
        id: q.id, phienBan: q.revision, banMoiNhat: q.isLatest, guiLuc: q.receivedAt, hieuLucDen: q.validUntil, thueSuatPhanVan: q.vatRateBp,
        dieuKhoanThanhToan: q.paymentTerms, soNgayNo: q.paymentDays, thoiGianGiaoNgay: q.deliveryDays, ghiChu: q.note,
        trangThai: q.status, lyDoLoai: q.disqualifyReason,
        tienTruocThue: q.subtotal, tienThue: q.vatAmount, tongTien: q.total,
        dong: q.lines.map((l) => ({ dongYeuCauId: l.requestLineId, donGia: l.unitCost, soLuongCungCap: formatQuantity(scaled(l.availableQuantity)), thanhTien: l.lineTotal, vatTuThayThe: l.substituteNote, ghiChu: l.note })),
        tep: files.get(q.id) ?? [],
      })),
    };
  }

  // ------------------------------------------------------------ Tệp báo giá (M8-10b)

  /**
   * Đính kèm tệp vào báo giá của CHÍNH đối tác mình. Chỉ bản mới nhất, khi yêu cầu còn nhận báo giá và chưa quá hạn
   * (báo giá không sửa sau hạn — docs/58 mục E.2). Không có đường dẫn xóa hay thay tệp: tệp đã gửi giữ nguyên như bản báo giá cũ.
   */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Post('nha-cung-cap/bao-gia/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async uploadQuotationFile(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    const scope = supplierScopeOf(me);
    const { quotation, request } = await this.ownQuotation(scope, id);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const fileName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const ext = extname(fileName).toLowerCase();
    if (!(SUPPLIER_QUOTATION_FILE_EXTENSIONS as readonly string[]).includes(ext)) {
      throw new BadRequestException(`Chỉ nhận tệp ${SUPPLIER_QUOTATION_FILE_EXTENSIONS.join(', ')}.`);
    }
    if (request.status !== 'DA_GUI') throw new ConflictException('Yêu cầu báo giá này không còn nhận báo giá; không đính kèm thêm tệp được.');
    const now = new Date();
    if (isQuotationLate(request.deadline, now, now)) throw new ConflictException('Đã quá hạn nhận báo giá; không đính kèm thêm tệp được.');
    if (!quotation.isLatest) throw new ConflictException('Chỉ đính kèm tệp vào lần gửi báo giá mới nhất; lần gửi cũ giữ nguyên.');
    if ((await this.prisma.attachment.count({ where: { entityType: 'Quotation', entityId: quotation.id } })) >= SUPPLIER_QUOTATION_MAX_FILES) {
      throw new ConflictException(`Mỗi lần gửi báo giá đính kèm tối đa ${SUPPLIER_QUOTATION_MAX_FILES} tệp.`);
    }
    // Dự án của tệp: như đường dẫn tệp chung (attachments.controller.ts, ATTACHABLE.Quotation) để phòng vật tư tải được như cũ.
    const projectId = quotation.projectId ?? request.projectId ?? request.lines[0]?.projectId ?? null;
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    const mimeType = file.mimetype || 'application/octet-stream';
    const row = await this.prisma.$transaction(async (tx) => {
      const attachment = await tx.attachment.create({
        data: { projectId, entityType: 'Quotation', entityId: quotation.id, fileName, mimeType, size: file.size, sha256: hash, storageKey, uploadedById: me.userId, capturedById: me.userId, receivedAt: now },
      });
      await writeAudit(tx, { entityType: 'Quotation', entityId: quotation.id, action: 'DINH_KEM_TEP', projectId, userId: me.userId, after: { tep: fileName, sha256: hash, kichThuoc: file.size, nguoiGui: 'NHA_CUNG_CAP' } });
      return attachment;
    });
    return fileView(row);
  }

  /** Tải lại tệp mình đã gửi kèm báo giá (mọi lần gửi của mình, kể cả sau hạn). Tệp của nhà cung cấp khác: 404 như không có. */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/bao-gia/:id/tep/:tepId')
  async downloadQuotationFile(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('tepId') fileId: string): Promise<StreamableFile> {
    const scope = supplierScopeOf(me);
    const { quotation } = await this.ownQuotation(scope, id);
    const row = zUuid.safeParse(fileId).success ? await this.prisma.attachment.findUnique({ where: { id: fileId } }) : null;
    if (!row || row.entityType !== 'Quotation' || row.entityId !== quotation.id) throw new NotFoundException('Không tìm thấy tệp.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), row.storageKey));
    } catch {
      throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
    }
    if (sha256(content) !== row.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
    return new StreamableFile(content, { type: row.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  /** Báo giá thuộc đối tác của tài khoản, trên yêu cầu báo giá tài khoản được mở. Sai bất kỳ điều nào: 404 như không có. */
  private async ownQuotation(scope: SupplierScope, id: string) {
    const quotation = zUuid.safeParse(id).success
      ? await this.prisma.quotation.findUnique({ where: { id }, select: { id: true, requestId: true, supplierId: true, projectId: true, isLatest: true } })
      : null;
    if (!quotation || quotation.supplierId !== scope.partnerId) throw new NotFoundException('Không tìm thấy báo giá.');
    const request = await this.requestFor(scope, quotation.requestId).catch(() => {
      throw new NotFoundException('Không tìm thấy báo giá.');
    });
    return { quotation, request };
  }

  private async quotationFiles(quotationIds: readonly string[]) {
    const rows = quotationIds.length
      ? await this.prisma.attachment.findMany({ where: { entityType: 'Quotation', entityId: { in: [...quotationIds] } }, orderBy: { createdAt: 'asc' } })
      : [];
    const out = new Map<string, ReturnType<typeof fileView>[]>();
    for (const r of rows) out.set(r.entityId, [...(out.get(r.entityId) ?? []), fileView(r)]);
    return out;
  }

  // ------------------------------------------------------------ Đơn mua

  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/don-mua')
  async orders(@CurrentUser() me: UserContext) {
    const scope = supplierScopeOf(me);
    const rows = await this.prisma.purchaseOrder.findMany({
      where: { supplierId: scope.partnerId, projectId: { in: scope.projectIds }, status: { in: [...SUPPLIER_VISIBLE_ORDER_STATUSES] } },
      orderBy: [{ date: 'desc' }, { seq: 'desc' }],
      take: 500,
    });
    const projectNames = await this.projectNames(rows.map((r) => r.projectId));
    return rows.map((o) => ({
      id: o.id, so: o.number, ngay: o.date, duAnId: o.projectId, tenDuAn: projectNames.get(o.projectId) ?? null, trangThai: o.status,
      ngayGiaoDuKien: o.expectedDate, tongTien: o.total, daXacNhan: Boolean(o.supplierConfirmedAt), xacNhanLuc: o.supplierConfirmedAt,
    }));
  }

  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/don-mua/:id')
  async order(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scope = supplierScopeOf(me);
    const order = await this.orderFor(scope, id);
    return this.orderView(me, order);
  }

  /** Xác nhận đơn (một lần). Không đổi trạng thái đơn, không đổi ngày giao. */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Post('nha-cung-cap/don-mua/:id/xac-nhan')
  async confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scope = supplierScopeOf(me);
    const order = await this.orderFor(scope, id);
    if (order.status !== 'DA_DUYET') throw new ConflictException('Chỉ xác nhận được đơn mua đang thực hiện (đã duyệt).');
    const { ghiChu } = parseInput(ConfirmInput, body ?? {});
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.purchaseOrder.updateMany({ where: { id: order.id, supplierConfirmedAt: null }, data: { supplierConfirmedAt: new Date(), supplierConfirmedById: me.userId, supplierConfirmNote: ghiChu || null } });
      if (changed.count !== 1) throw new ConflictException('Đơn mua này đã được xác nhận trước đó.');
      await writeAudit(tx, { entityType: 'PurchaseOrder', entityId: order.id, action: 'NHA_CUNG_CAP_XAC_NHAN', projectId: order.projectId, userId: me.userId, after: { ghiChu: ghiChu || null } });
    });
    return this.orderView(me, await this.orderFor(scope, id));
  }

  /** Đề xuất một đợt giao (ngày, dòng, số lượng). Chờ phòng vật tư chấp nhận; ngày giao dự kiến của đơn chưa đổi. */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Post('nha-cung-cap/don-mua/:id/lich-giao')
  async proposePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scope = supplierScopeOf(me);
    const order = await this.orderFor(scope, id);
    if (order.status !== 'DA_DUYET') throw new ConflictException('Chỉ đề xuất lịch giao cho đơn mua đang thực hiện (đã duyệt).');
    const input = parseInput(DeliveryPlanInput, body);
    const lineOf = new Map(order.lines.map((l) => [l.id, l]));
    const problems: string[] = [];
    const seen = new Set<string>();
    input.dong.forEach((d, i) => {
      const line = lineOf.get(d.dongDonMuaId);
      if (!line) problems.push(`Dòng ${i + 1}: không thuộc đơn mua này.`);
      else if (d.soLuong > scaled(line.quantity)) problems.push(`Dòng ${i + 1}: số lượng ${formatQuantity(d.soLuong)} vượt số đặt mua ${formatQuantity(scaled(line.quantity))}.`);
      if (seen.has(d.dongDonMuaId)) problems.push(`Dòng ${i + 1}: trùng dòng đơn mua.`);
      seen.add(d.dongDonMuaId);
    });
    if (input.ngay.getTime() < order.date.getTime()) problems.push('Ngày giao không được trước ngày đơn mua.');
    if (problems.length) throw new BadRequestException({ message: 'Lịch giao chưa hợp lệ.', chiTiet: problems });
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${order.id}::uuid FOR UPDATE`;
      const seq = ((await tx.purchaseOrderDeliveryPlan.aggregate({ where: { orderId: order.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const plan = await tx.purchaseOrderDeliveryPlan.create({
        data: {
          projectId: order.projectId, orderId: order.id, seq, date: input.ngay, note: input.ghiChu || null, proposedById: me.userId,
          lines: { create: input.dong.map((d) => ({ projectId: order.projectId, orderLineId: d.dongDonMuaId, quantity: formatQuantity(d.soLuong) })) },
        },
      });
      await writeAudit(tx, { entityType: 'PurchaseOrderDeliveryPlan', entityId: plan.id, action: 'DE_XUAT_LICH_GIAO', projectId: order.projectId, userId: me.userId, after: { donMuaId: order.id, dot: seq, ngay: input.ngay, soDong: input.dong.length } });
    });
    return this.orderView(me, await this.orderFor(scope, id));
  }

  /** Hóa đơn của mình cho đơn này: khớp / bị giữ (lý do chung), đã trả, còn phải trả. Chỉ khi dự án bật `supplierPayables`. */
  @ExternalAllowed('NHA_CUNG_CAP')
  @Get('nha-cung-cap/don-mua/:id/hoa-don')
  async invoices(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scope = supplierScopeOf(me);
    const order = await this.orderFor(scope, id);
    if (!externalFeatureOn(me, order.projectId, 'nhaCungCapXemCongNo')) throw new ForbiddenException('Dự án chưa mở phần hóa đơn – công nợ cho tài khoản nhà cung cấp.');
    const rows = await this.prisma.supplierInvoice.findMany({ where: { purchaseOrderId: order.id, supplierId: scope.partnerId, status: { not: 'HUY' } }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] });
    const paid = await paidByInvoice(this.system, rows.map((r) => r.id));
    const list = rows.map((inv) => {
      const daTra = paid.get(inv.id) ?? 0n;
      const issues = inv.status === 'GIU_LAI' ? matchIssueCodes(inv.matchResult) : [];
      return {
        id: inv.id, so: inv.number, kyHieu: inv.series, ngay: inv.date, hanThanhToan: inv.dueDate, tongTien: inv.totalAmount,
        doiChieu: inv.status === 'GIU_LAI' ? 'BI_GIU' : 'KHOP',
        lyDoGiu: inv.status === 'GIU_LAI' ? (issues.length ? issues.map((c) => MATCH_ISSUE_TEXT[c] ?? 'Hóa đơn lệch đơn mua hoặc số đã nhận').join('; ') : 'Hóa đơn lệch đơn mua hoặc số đã nhận') : null,
        daDuyetTra: inv.status === 'DA_DUYET', daTra, conPhaiTra: inv.totalAmount - daTra,
      };
    });
    return {
      donMuaId: order.id, hoaDon: list,
      tong: { tongTien: list.reduce((a, r) => a + r.tongTien, 0n), daTra: list.reduce((a, r) => a + r.daTra, 0n), conPhaiTra: list.reduce((a, r) => a + r.conPhaiTra, 0n) },
    };
  }

  private async orderFor(scope: SupplierScope, id: string) {
    const order = zUuid.safeParse(id).success ? await this.prisma.purchaseOrder.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } }) : null;
    const open = order && order.supplierId === scope.partnerId && scope.projectIds.includes(order.projectId) && (SUPPLIER_VISIBLE_ORDER_STATUSES as readonly string[]).includes(order.status);
    if (!order || !open) throw new NotFoundException('Không tìm thấy đơn mua.');
    return order;
  }

  private async orderView(me: UserContext, order: Awaited<ReturnType<SupplierPortalController['orderFor']>>) {
    const materials = await this.materials(order.lines.map((l) => l.materialId));
    const received = await receivedByOrderLine(this.system, order.lines.map((l) => l.id));
    const plans = await this.prisma.purchaseOrderDeliveryPlan.findMany({ where: { orderId: order.id }, include: { lines: true }, orderBy: { seq: 'asc' } });
    // Phiếu nhập ĐÃ GHI SỔ của đơn này và biên bản kiểm nhận của các phiếu đó: chỉ số lượng, không giá sổ kho, không tên kho.
    const vouchers = await this.prisma.stockVoucher.findMany({
      where: { purchaseOrderId: order.id, kind: 'PHIEU_NHAP', status: 'DA_GHI_SO' },
      orderBy: [{ date: 'asc' }, { seq: 'asc' }],
      select: { id: true, number: true, date: true, lines: { select: { materialId: true, quantity: true, purchaseOrderLineId: true }, orderBy: { sortOrder: 'asc' } } },
    });
    const inspections = vouchers.length
      ? await this.prisma.receiptInspection.findMany({ where: { voucherId: { in: vouchers.map((v) => v.id) } }, include: { lines: { orderBy: { sortOrder: 'asc' } } }, orderBy: { inspectedAt: 'asc' } })
      : [];
    const extraMaterials = await this.materials([...vouchers.flatMap((v) => v.lines.map((l) => l.materialId)), ...inspections.flatMap((i) => i.lines.map((l) => l.materialId))]);
    const mat = (id: string) => materials.get(id) ?? extraMaterials.get(id) ?? null;
    return {
      id: order.id, so: order.number, ngay: order.date, duAnId: order.projectId, trangThai: order.status,
      ngayGiaoDuKien: order.expectedDate, dieuKhoanThanhToan: order.paymentTerms, dieuKienGiao: order.deliveryTerms,
      thueSuatPhanVan: order.vatRateBp, tienTruocThue: order.subtotal, tienThue: order.vatAmount, tongTien: order.total,
      daXacNhan: Boolean(order.supplierConfirmedAt), xacNhanLuc: order.supplierConfirmedAt, ghiChuXacNhan: order.supplierConfirmNote,
      // Đơn giá của chính đơn mình. Không có dòng đề xuất gốc, hạng mục BOQ.
      dong: order.lines.map((l) => ({
        id: l.id, vatTu: mat(l.materialId), soLuong: formatQuantity(scaled(l.quantity)), donGia: l.unitCost, thanhTien: l.lineTotal,
        daNhan: formatQuantity(received.get(l.id) ?? 0n), giaoThang: l.directDelivery,
      })),
      lichGiao: plans.map((p) => ({
        id: p.id, dot: p.seq, ngay: p.date, trangThai: p.status, ghiChu: p.note, deXuatLuc: p.proposedAt, xuLyLuc: p.decidedAt, ghiChuXuLy: p.decisionNote,
        dong: p.lines.map((l) => ({ dongDonMuaId: l.orderLineId, soLuong: formatQuantity(scaled(l.quantity)) })),
      })),
      daGiao: vouchers.map((v) => ({ soPhieu: v.number, ngay: v.date, dong: v.lines.map((l) => ({ dongDonMuaId: l.purchaseOrderLineId, vatTu: mat(l.materialId), soLuong: formatQuantity(scaled(l.quantity)) })) })),
      kiemNhan: inspections.map((i) => ({
        so: i.number, luc: i.inspectedAt, ketQua: i.overallResult,
        dong: i.lines.map((l) => ({
          vatTu: mat(l.materialId), soLuongGiao: formatQuantity(scaled(l.deliveredQuantity)), soLuongDat: formatQuantity(scaled(l.acceptedQuantity)),
          soLuongKhongDat: formatQuantity(scaled(l.rejectedQuantity)), lyDoKhongDat: l.rejectReason, ghiChuKhongDat: l.rejectNote, chatLuong: l.qualityStatus,
        })),
      })),
      xemHoaDon: externalFeatureOn(me, order.projectId, 'nhaCungCapXemCongNo'),
    };
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private async materials(ids: readonly string[]) {
    const unique = [...new Set(ids)];
    const rows = unique.length ? await this.prisma.material.findMany({ where: { id: { in: unique } }, select: { id: true, code: true, name: true, unit: true } }) : [];
    return new Map(rows.map((m) => [m.id, { ma: m.code, ten: m.name, donVi: m.unit }]));
  }

  private async projectNames(ids: readonly (string | null)[]) {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    const rows = unique.length ? await this.prisma.project.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } }) : [];
    return new Map(rows.map((p) => [p.id, p.name]));
  }
}

/** Thông tin tệp trả cho nhà cung cấp: không có đường dẫn lưu trữ, không người tải nội bộ. */
function fileView(r: { id: string; fileName: string; mimeType: string; size: number; sha256: string; createdAt: Date }) {
  return { id: r.id, tenTep: r.fileName, loai: r.mimeType, kichThuoc: r.size, maBam: r.sha256, taiLuc: r.createdAt };
}

function matchIssueCodes(matchResult: unknown): string[] {
  const codes = new Set<string>();
  const lines = (matchResult as { dong?: { lech?: { ma?: unknown }[] }[] } | null)?.dong ?? [];
  for (const line of Array.isArray(lines) ? lines : []) for (const issue of line.lech ?? []) if (typeof issue.ma === 'string') codes.add(issue.ma);
  return [...codes];
}
