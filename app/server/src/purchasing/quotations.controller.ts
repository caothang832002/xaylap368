// M9-9 (docs/58 mục E.2, E.3, E.4; kiểm thử E.6 số 1–4, 7):
// - Cấu hình mua sắm (`AppSetting` khóa `muaSam`): số báo giá tối thiểu theo ngưỡng, trọng số so sánh (tổng 10.000 phần vạn),
//   tiêu chí đánh giá nhà cung cấp, kiểm nhận bắt buộc.
// - Yêu cầu báo giá (dự án hoặc công ty — mua chung nhiều dự án): chỉ lấy dòng từ đề xuất ĐÃ DUYỆT còn số lượng chưa đặt mua.
// - Mời nhà cung cấp (đối tác có vai trò NHA_CUNG_CAP); báo giá có hạn (sau hạn không nhận), gửi lại trước hạn tạo bản mới và giữ bản cũ.
// - Bảng so sánh có giá thấp nhất theo dòng, điểm tổng hợp theo trọng số cấu hình `muaSam` (chỉ tham khảo), xuất Excel.
// - Chọn theo cả yêu cầu hoặc theo từng dòng: thiếu số báo giá tối thiểu hoặc không chọn giá thấp nhất → cảnh báo và bắt buộc ghi lý do;
//   sinh đơn mua NHÁP (mỗi dự án – nhà cung cấp một đơn, gắn `quotationId` và `quotationAwardId`); tổng đặt không vượt đề xuất;
//   người chọn không duyệt được đơn mua sinh ra (tách nhiệm vụ M14).
// - Che giá: chỉ người có `KHO_XEM_GIA` hoặc `DON_MUA_XEM` thấy giá báo giá qua API và Excel (thủ kho không thấy giá).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zRateBp, zUuid } from '../common/validation.js';
import { formatQuantity, lineAmount, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { materialsById } from '../stock/stock-queries.js';
import { orderTotals } from './purchasing-calc.js';
import { progressByRequisitionLine, scaled } from './purchasing-queries.js';
import {
  compareQuotations,
  evaluateAwardWarnings,
  isQuotationLate,
  PROCUREMENT_SETTING_KEY,
  procurementConfigFrom,
  SCORE_SCALE,
  weightsSum,
  type ComparisonResult,
} from './quotation-calc.js';
import {
  canSeeQuotationPrice,
  canViewQuotations,
  procurementConfig,
  quotationOr404,
  quotationRequestOr404,
  supplierNamesMap,
  type QuotationRequestRow,
  type QuotationRow,
} from './quotation-queries.js';
import { latestSupplierRatings } from './supplier-evaluations.controller.js';

const zPositiveQuantity = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d+([.,]\d{1,4})?$/.test(v) && (parseQuantity(v) ?? 0n) > 0n, 'Số lượng phải là số lớn hơn 0, tối đa 4 chữ số lẻ.')
  .transform((v) => parseQuantity(v)!);

const zNonNegativeMoney = zMoney.refine((v) => v >= 0n, 'Đơn giá không được âm.');

/** Nhận YYYY-MM-DD (cuối ngày UTC) hoặc ISO 8601 có múi giờ. */
const zDeadline = z.string().trim().transform((value, ctx) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T23:59:59.999Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
      ctx.addIssue({ code: 'custom', message: 'Hạn nhận báo giá không tồn tại.' });
      return z.NEVER;
    }
    return d;
  }
  const iso = z.iso.datetime({ offset: true }).safeParse(value);
  if (!iso.success) {
    ctx.addIssue({ code: 'custom', message: 'Hạn nhận báo giá phải có dạng YYYY-MM-DD hoặc ISO 8601 có múi giờ.' });
    return z.NEVER;
  }
  return new Date(value);
});

const zReceivedAt = z.string().trim().transform((value, ctx) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const d = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
      ctx.addIssue({ code: 'custom', message: 'Ngày nhận báo giá không tồn tại.' });
      return z.NEVER;
    }
    return d;
  }
  const iso = z.iso.datetime({ offset: true }).safeParse(value);
  if (!iso.success) {
    ctx.addIssue({ code: 'custom', message: 'Thời điểm nhận báo giá phải có dạng YYYY-MM-DD hoặc ISO 8601 có múi giờ.' });
    return z.NEVER;
  }
  return new Date(value);
});

const InviteItemInput = z.object({
  nhaCungCapId: zUuid,
  kenh: z.enum(['CONG_NHA_CUNG_CAP', 'NGOAI_PHAN_MEM']).optional(),
  ghiChu: z.string().trim().max(500).nullable().optional(),
});

const RequestInput = z.object({
  ngay: zDate,
  hanNhan: zDeadline,
  noiGiao: z.string().trim().max(500).nullable().optional(),
  dieuKienGiao: z.string().trim().max(1000).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z
    .array(
      z.object({
        dongDeXuatId: zUuid,
        soLuong: zPositiveQuantity,
        ngayCan: zDate.nullable().optional(),
        donGiaUocTinh: zNonNegativeMoney.nullable().optional(),
        ghiChu: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, 'Yêu cầu báo giá phải có ít nhất một dòng.')
    .max(300),
  moiNhaCungCap: z.array(InviteItemInput).max(100).optional(),
});

const InviteManyInput = z.object({
  nhaCungCap: z.array(InviteItemInput).min(1, 'Phải chọn ít nhất một nhà cung cấp.').max(100),
});

export const QuotationInput = z.object({
  nhaCungCapId: zUuid,
  ngayNhan: zReceivedAt.optional(),
  hieuLucDen: zDate.nullable().optional(),
  thueSuatPhanVan: zRateBp.nullable().optional(),
  dieuKhoanThanhToan: z.string().trim().max(1000).nullable().optional(),
  soNgayNo: z.number().int().min(0).max(3650).optional(),
  thoiGianGiaoNgay: z.number().int().min(0).max(3650),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  dong: z
    .array(
      z.object({
        dongYeuCauId: zUuid,
        donGia: zNonNegativeMoney,
        soLuongCungCap: zPositiveQuantity,
        vatTuThayThe: z.string().trim().max(500).nullable().optional(),
        ghiChu: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, 'Báo giá phải có ít nhất một dòng.')
    .max(300),
});

const AwardInput = z.discriminatedUnion('cachChon', [
  z.object({
    cachChon: z.literal('CA_YEU_CAU'),
    baoGiaId: zUuid,
    ngayDonMua: zDate.optional(),
    lyDo: z.string().trim().max(1000).nullable().optional(),
    dong: z.array(z.object({ dongYeuCauId: zUuid, soLuong: zPositiveQuantity })).optional(),
  }),
  z.object({
    cachChon: z.literal('THEO_DONG'),
    ngayDonMua: zDate.optional(),
    lyDo: z.string().trim().max(1000).nullable().optional(),
    dong: z
      .array(z.object({ dongYeuCauId: zUuid, baoGiaId: zUuid, soLuong: zPositiveQuantity.optional() }))
      .min(1, 'Phải chọn ít nhất một dòng.')
      .max(300),
  }),
]);

const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });

const ProcurementConfigInput = z.object({
  soBaoGiaToiThieu: z
    .array(
      z.object({
        tuGiaTri: z.string().regex(/^\d+$/, 'Ngưỡng giá trị phải là số nguyên đồng không âm.'),
        soBaoGiaToiThieu: z.number().int().min(0).max(100),
      }),
    )
    .min(1)
    .optional(),
  trongSoSoSanh: z
    .object({
      giaPhanVan: z.number().int().min(0).max(SCORE_SCALE),
      thoiGianGiaoPhanVan: z.number().int().min(0).max(SCORE_SCALE),
      thanhToanPhanVan: z.number().int().min(0).max(SCORE_SCALE),
      danhGiaNccPhanVan: z.number().int().min(0).max(SCORE_SCALE),
    })
    .optional(),
  tieuChiDanhGiaNcc: z.array(z.object({ ma: z.string().trim().min(1).max(50), ten: z.string().trim().min(1).max(200) })).min(1).max(30).optional(),
  kiemNhanBatBuoc: z
    .object({
      vatTuHopQuy: z.boolean(),
      nhomVatTu: z.array(z.string().trim().min(1).max(100)).max(100),
    })
    .optional(),
});

const COMPANY_RFQ_LOCK_KEY = 909_001;

@Controller()
export class QuotationsController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình mua sắm (`muaSam`)

  @Get('cau-hinh/mua-sam')
  config() {
    return procurementConfig(this.prisma);
  }

  /** Sửa cấu hình `muaSam` (ngưỡng báo giá tối thiểu, trọng số so sánh, tiêu chí đánh giá NCC, kiểm nhận bắt buộc): chỉ quản trị toàn công ty. */
  @Put('cau-hinh/mua-sam')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được cấu hình mua sắm.');
    const input = parseInput(ProcurementConfigInput, body);
    if (input.trongSoSoSanh && weightsSum(input.trongSoSoSanh) !== SCORE_SCALE) {
      throw new BadRequestException(`Tổng các trọng số so sánh phải đúng bằng ${SCORE_SCALE} phần vạn (100%).`);
    }
    if (input.soBaoGiaToiThieu && new Set(input.soBaoGiaToiThieu.map((t) => t.tuGiaTri)).size !== input.soBaoGiaToiThieu.length) {
      throw new BadRequestException('Các ngưỡng giá trị của số báo giá tối thiểu không được trùng nhau.');
    }
    const current = await procurementConfig(this.prisma);
    const value = procurementConfigFrom({ ...current, ...input });
    const saved = await this.prisma.appSetting.upsert({
      where: { key: PROCUREMENT_SETTING_KEY },
      create: { key: PROCUREMENT_SETTING_KEY, value: value as object },
      update: { value: value as object },
    });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: PROCUREMENT_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before: current, after: saved.value });
    return value;
  }

  // ---------------------------------------------------------------- Yêu cầu báo giá

  @Get('du-an/:projectId/yeu-cau-bao-gia')
  async listByProject(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!canViewQuotations(me, projectId)) requirePermission(me, 'BAO_GIA_LAP', projectId);
    const statuses = ['NHAP', 'DA_GUI', 'DONG_NHAN', 'DA_CHON', 'HUY'] as const;
    const rows = await scoped.quotationRequest.findMany({
      where: { projectId, ...(statuses.includes(status as (typeof statuses)[number]) ? { status: status as (typeof statuses)[number] } : {}) },
      orderBy: { seq: 'desc' },
      include: { _count: { select: { lines: true, invites: true, quotations: true } } },
      take: 1000,
    });
    return rows.map(requestListItem);
  }

  /** Danh sách yêu cầu báo giá công ty (mua chung, projectId = null) hoặc mọi dự án trong phạm vi. */
  @Get('yeu-cau-bao-gia')
  async listAll(@CurrentUser() me: UserContext, @Query('loai') kind?: string, @Query('projectId') projectId?: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    const statuses = ['NHAP', 'DA_GUI', 'DONG_NHAN', 'DA_CHON', 'HUY'] as const;
    const where: Record<string, unknown> = {};
    if (statuses.includes(status as (typeof statuses)[number])) where.status = status;
    if (kind === 'CONG_TY') {
      if (!canViewQuotations(me, null)) throw new ForbiddenException('Chỉ người có quyền toàn công ty mới xem được yêu cầu báo giá mua chung.');
      where.projectId = null;
    } else if (projectId) {
      await this.projectOr404(scoped, projectId);
      if (!canViewQuotations(me, projectId)) requirePermission(me, 'BAO_GIA_LAP', projectId);
      where.projectId = projectId;
    }
    const rows = await scoped.quotationRequest.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { seq: 'desc' }],
      include: { _count: { select: { lines: true, invites: true, quotations: true } } },
      take: 1000,
    });
    return rows.filter((r) => canViewQuotations(me, r.projectId)).map(requestListItem);
  }

  @Post('du-an/:projectId/yeu-cau-bao-gia')
  async createForProject(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'BAO_GIA_LAP', projectId);
    return this.createRequest(scoped, me, projectId, body);
  }

  /** Lập yêu cầu báo giá mua chung toàn công ty cho nhiều dự án (`projectId = null`, từng dòng mang dự án của đề xuất gốc). */
  @Post('yeu-cau-bao-gia')
  async createCompanyWide(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'BAO_GIA_LAP', null);
    return this.createRequest(this.prisma.forUser(me), me, null, body);
  }

  @Get('yeu-cau-bao-gia/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    if (!canViewQuotations(me, req.projectId)) requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    return this.requestView(scoped, me, req);
  }

  @Put('yeu-cau-bao-gia/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status !== 'NHAP') throw new ConflictException('Chỉ sửa được yêu cầu báo giá khi còn ở trạng thái nháp.');
    const input = parseInput(RequestInput, body);
    this.assertDeadlineAfterDate(input.ngay, input.hanNhan);
    const invites = await this.validateInvites(input.moiNhaCungCap ?? []);
    await scoped.$transaction(async (tx) => {
      const preparedLines = await this.prepareRequestLines(tx as unknown as ScopedPrisma, req.projectId, input.dong);
      await tx.quotationRequestLine.deleteMany({ where: { requestId: id } });
      if (input.moiNhaCungCap !== undefined) {
        await tx.quotationInvite.deleteMany({ where: { requestId: id } });
      }
      const changed = await tx.quotationRequest.updateMany({
        where: { id, status: 'NHAP' },
        data: {
          date: input.ngay,
          deadline: input.hanNhan,
          deliveryLocation: input.noiGiao || null,
          deliveryConditions: input.dieuKienGiao || null,
          note: input.ghiChu || null,
        },
      });
      if (changed.count !== 1) throw new ConflictException('Yêu cầu báo giá vừa được người khác xử lý. Hãy tải lại.');
      await tx.quotationRequestLine.createMany({ data: preparedLines.map((l) => ({ ...l, requestId: id })) });
      if (input.moiNhaCungCap !== undefined && invites.length) {
        await tx.quotationInvite.createMany({ data: invites.map((inv) => ({ ...inv, requestId: id, projectId: req.projectId })) });
      }
      await writeAudit(tx, { entityType: 'QuotationRequest', entityId: id, action: 'SUA', projectId: req.projectId, userId: me.userId, after: { soDong: preparedLines.length, hanNhan: input.hanNhan } });
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, id));
  }

  /** Mời thêm nhà cung cấp (khi còn nháp hoặc đã gửi và chưa quá hạn nhận báo giá). */
  @Post('yeu-cau-bao-gia/:id/moi')
  async invite(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status !== 'NHAP' && req.status !== 'DA_GUI') {
      throw new ConflictException(`Yêu cầu báo giá đang ở trạng thái ${req.status} nên không mời thêm nhà cung cấp được.`);
    }
    if (req.status === 'DA_GUI' && new Date() > req.deadline) {
      throw new ConflictException('Đã quá hạn nhận báo giá; không mời thêm nhà cung cấp được.');
    }
    const input = parseInput(InviteManyInput, body);
    const invites = await this.validateInvites(input.nhaCungCap);
    const existing = new Set(req.invites.map((i) => i.supplierId));
    const toAdd = invites.filter((i) => !existing.has(i.supplierId));
    if (!toAdd.length) throw new ConflictException('Các nhà cung cấp này đã có trong danh sách mời.');
    const now = req.status === 'DA_GUI' ? new Date() : null;
    await scoped.$transaction(async (tx) => {
      await tx.quotationInvite.createMany({ data: toAdd.map((i) => ({ ...i, requestId: id, projectId: req.projectId, sentAt: now })) });
      await writeAudit(tx, { entityType: 'QuotationRequest', entityId: id, action: 'MOI_NCC', projectId: req.projectId, userId: me.userId, after: { themNcc: toAdd.map((i) => i.supplierId) } });
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, id));
  }

  /** Gửi yêu cầu báo giá (NHAP → DA_GUI): phải có ít nhất một nhà cung cấp được mời. */
  @Post('yeu-cau-bao-gia/:id/gui')
  async send(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status !== 'NHAP') throw new ConflictException('Chỉ gửi được yêu cầu báo giá đang ở trạng thái nháp.');
    if (req.invites.length === 0) throw new BadRequestException('Phải mời ít nhất một nhà cung cấp trước khi gửi yêu cầu báo giá.');
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      const changed = await tx.quotationRequest.updateMany({ where: { id, status: 'NHAP' }, data: { status: 'DA_GUI', sentAt: now } });
      if (changed.count !== 1) throw new ConflictException('Yêu cầu báo giá vừa được người khác xử lý. Hãy tải lại.');
      await tx.quotationInvite.updateMany({ where: { requestId: id, sentAt: null }, data: { sentAt: now } });
      await writeAudit(tx, { entityType: 'QuotationRequest', entityId: id, action: 'GUI', projectId: req.projectId, userId: me.userId, before: { trangThai: 'NHAP' }, after: { trangThai: 'DA_GUI', soNccMoi: req.invites.length } });
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, id));
  }

  /** Đóng nhận báo giá (DA_GUI → DONG_NHAN): không nhận thêm báo giá mới. */
  @Post('yeu-cau-bao-gia/:id/dong-nhan')
  async closeReceiving(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status !== 'DA_GUI') throw new ConflictException('Chỉ đóng nhận được yêu cầu báo giá đang ở trạng thái đã gửi.');
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      const changed = await tx.quotationRequest.updateMany({ where: { id, status: 'DA_GUI' }, data: { status: 'DONG_NHAN', closedAt: now } });
      if (changed.count !== 1) throw new ConflictException('Yêu cầu báo giá vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'QuotationRequest', entityId: id, action: 'DONG_NHAN', projectId: req.projectId, userId: me.userId, before: { trangThai: 'DA_GUI' }, after: { trangThai: 'DONG_NHAN' } });
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, id));
  }

  /** Hủy yêu cầu báo giá chưa chọn (bắt buộc ghi lý do). */
  @Post('yeu-cau-bao-gia/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status === 'DA_CHON' || req.status === 'HUY') {
      throw new ConflictException(`Yêu cầu báo giá đang ở trạng thái ${req.status} nên không hủy được.`);
    }
    const { lyDo } = parseInput(ReasonInput, body);
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      const changed = await tx.quotationRequest.updateMany({
        where: { id, status: req.status },
        data: { status: 'HUY', cancelledById: me.userId, cancelledAt: now, cancelReason: lyDo },
      });
      if (changed.count !== 1) throw new ConflictException('Yêu cầu báo giá vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'QuotationRequest', entityId: id, action: 'HUY', projectId: req.projectId, userId: me.userId, before: { trangThai: req.status }, after: { trangThai: 'HUY', lyDo } });
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Báo giá

  @Get('yeu-cau-bao-gia/:id/bao-gia')
  async listQuotations(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tatCaPhienBan') allRevisions?: string) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    if (!canViewQuotations(me, req.projectId)) requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    const showPrice = canSeeQuotationPrice(me, req.projectId);
    const list = allRevisions === '1' || allRevisions === 'true' ? req.quotations : req.quotations.filter((q) => q.isLatest);
    const suppliers = await supplierNamesMap(this.prisma, list.map((q) => q.supplierId));
    const materials = await materialsById(scoped, req.lines.map((l) => l.materialId));
    const reqLines = new Map(req.lines.map((l) => [l.id, l]));
    return {
      yeuCauId: req.id,
      daCheGia: !showPrice,
      baoGia: list.map((q) => formatQuotation(q, reqLines, suppliers, materials, showPrice)),
    };
  }

  /**
   * Nhập báo giá cho một nhà cung cấp được mời (M9-9, docs/58 mục E.2; kiểm thử E.6 số 2):
   * - Chỉ nhận khi yêu cầu báo giá đang DA_GUI và CHƯA QUÁ HẠN nhận báo giá.
   * - Báo giá không sửa sau hạn; gửi lại trước hạn tạo bản mới (`revision + 1`), bản cũ giữ nguyên (`isLatest = false`).
   */
  @Post('yeu-cau-bao-gia/:id/bao-gia')
  async submitQuotation(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    if (req.status !== 'DA_GUI') {
      throw new ConflictException(`Chỉ nhận báo giá khi yêu cầu đang ở trạng thái đã gửi (hiện tại: ${req.status}).`);
    }
    const input = parseInput(QuotationInput, body);
    const now = new Date();
    const receivedAt = input.ngayNhan ?? now;
    if (isQuotationLate(req.deadline, receivedAt, now)) {
      throw new ConflictException('Đã quá hạn nhận báo giá; không nhận báo giá hoặc bản gửi lại sau hạn.');
    }
    if (!req.invites.some((i) => i.supplierId === input.nhaCungCapId)) {
      throw new BadRequestException('Nhà cung cấp này không nằm trong danh sách được mời của yêu cầu báo giá.');
    }

    const created = await recordQuotation(scoped, req, input.nhaCungCapId, input, receivedAt, me.userId);
    const reqLineMap = new Map(req.lines.map((l) => [l.id, l]));

    const suppliers = await supplierNamesMap(this.prisma, [created.supplierId]);
    const materials = await materialsById(scoped, req.lines.map((l) => l.materialId));
    return formatQuotation(created, reqLineMap, suppliers, materials, canSeeQuotationPrice(me, req.projectId));
  }

  @Get('bao-gia/:id')
  async quotationDetail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const q = await quotationOr404(scoped, id);
    if (!canViewQuotations(me, q.projectId)) requirePermission(me, 'BAO_GIA_LAP', q.projectId);
    const showPrice = canSeeQuotationPrice(me, q.projectId);
    const suppliers = await supplierNamesMap(this.prisma, [q.supplierId]);
    const materials = await materialsById(scoped, q.request.lines.map((l) => l.materialId));
    const reqLineMap = new Map(q.request.lines.map((l) => [l.id, l]));
    return formatQuotation(q, reqLineMap, suppliers, materials, showPrice);
  }

  /** Đánh dấu loại một báo giá (BI_LOAI, bắt buộc ghi lý do). */
  @Post('bao-gia/:id/loai')
  async disqualify(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const q = await quotationOr404(scoped, id);
    if (!can(me, 'BAO_GIA_LAP', q.projectId) && !can(me, 'BAO_GIA_CHON', q.projectId)) {
      requirePermission(me, 'BAO_GIA_CHON', q.projectId);
    }
    if (q.request.status === 'DA_CHON' || q.request.status === 'HUY') {
      throw new ConflictException(`Yêu cầu báo giá đã ở trạng thái ${q.request.status} nên không loại báo giá được.`);
    }
    if (q.status === 'BI_LOAI') throw new ConflictException('Báo giá này đã bị loại.');
    const { lyDo } = parseInput(ReasonInput, body);
    const updated = await scoped.$transaction(async (tx) => {
      const row = await tx.quotation.update({ where: { id }, data: { status: 'BI_LOAI', disqualifyReason: lyDo }, include: { lines: true } });
      await writeAudit(tx, { entityType: 'Quotation', entityId: id, action: 'LOAI_BAO_GIA', projectId: q.projectId, userId: me.userId, before: { trangThai: q.status }, after: { trangThai: 'BI_LOAI', lyDo } });
      return row;
    });
    const suppliers = await supplierNamesMap(this.prisma, [updated.supplierId]);
    const materials = await materialsById(scoped, q.request.lines.map((l) => l.materialId));
    const reqLineMap = new Map(q.request.lines.map((l) => [l.id, l]));
    return formatQuotation(updated, reqLineMap, suppliers, materials, canSeeQuotationPrice(me, q.projectId));
  }

  // ---------------------------------------------------------------- So sánh, xuất Excel và Chọn

  @Get('yeu-cau-bao-gia/:id/so-sanh')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    if (!canViewQuotations(me, req.projectId)) requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    const showPrice = canSeeQuotationPrice(me, req.projectId);
    const { comparison, suppliers, materials } = await this.buildComparison(scoped, req);
    return formatComparison(req, comparison, suppliers, materials, showPrice);
  }

  /** Xuất Excel bảng so sánh báo giá. Thủ kho (không có KHO_XEM_GIA / DON_MUA_XEM): tệp KHÔNG có bất kỳ cột giá hay điểm liên quan giá nào (E.6 số 7). */
  @Get('yeu-cau-bao-gia/:id/so-sanh/xuat-excel')
  async exportComparison(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    if (!canViewQuotations(me, req.projectId)) requirePermission(me, 'BAO_GIA_LAP', req.projectId);
    const showPrice = canSeeQuotationPrice(me, req.projectId);
    const { comparison, suppliers, materials } = await this.buildComparison(scoped, req);

    const columns = [
      { header: 'Mã vật tư', key: 'maVatTu', width: 16 },
      { header: 'Tên vật tư', key: 'tenVatTu', width: 34 },
      { header: 'Đơn vị', key: 'donVi', width: 10 },
      { header: 'Số lượng yêu cầu', key: 'soLuongYeuCau', width: 18 },
      { header: 'Nhà cung cấp', key: 'nhaCungCap', width: 32 },
      { header: 'Số lượng cung cấp', key: 'soLuongCungCap', width: 18 },
      { header: 'Thời gian giao (ngày)', key: 'thoiGianGiaoNgay', width: 20 },
      { header: 'Số ngày được nợ', key: 'soNgayNo', width: 16 },
      { header: 'Vật tư thay thế', key: 'vatTuThayThe', width: 24 },
      ...(showPrice
        ? [
            { header: 'Đơn giá (đồng)', key: 'donGia', width: 20 },
            { header: 'Thành tiền (đồng)', key: 'thanhTien', width: 22 },
            { header: 'Giá thấp nhất dòng', key: 'laGiaThapNhat', width: 18 },
            { header: 'Điểm giá (/10.000)', key: 'diemGia', width: 18 },
            { header: 'Điểm giao hàng (/10.000)', key: 'diemThoiGianGiao', width: 22 },
            { header: 'Điểm thanh toán (/10.000)', key: 'diemThanhToan', width: 22 },
            { header: 'Điểm NCC (/10.000)', key: 'diemDanhGiaNcc', width: 18 },
            { header: 'Điểm tổng hợp (/10.000)', key: 'diemTongHop', width: 22 },
          ]
        : []),
    ];

    const quoteMeta = new Map(comparison.baoGia.map((b) => [b.baoGiaId, b]));
    const rows: Record<string, unknown>[] = [];
    for (const line of comparison.dong) {
      const mat = materials.get(line.vatTuId);
      for (const b of line.baoGia) {
        const meta = quoteMeta.get(b.baoGiaId);
        rows.push({
          maVatTu: mat?.code ?? '',
          tenVatTu: mat?.name ?? '',
          donVi: mat?.unit ?? '',
          soLuongYeuCau: formatQuantity(line.soLuongYeuCau),
          nhaCungCap: suppliers.get(b.nhaCungCapId)?.name ?? '',
          soLuongCungCap: formatQuantity(b.soLuongCungCap),
          thoiGianGiaoNgay: meta?.thoiGianGiaoNgay ?? '',
          soNgayNo: meta?.soNgayNo ?? '',
          vatTuThayThe: b.vatTuThayThe ?? '',
          ...(showPrice
            ? {
                donGia: b.donGia.toString(),
                thanhTien: b.thanhTien.toString(),
                laGiaThapNhat: b.laGiaThapNhat ? 'Có' : 'Không',
                diemGia: b.diemGia,
                diemThoiGianGiao: b.diemThoiGianGiao,
                diemThanhToan: b.diemThanhToan,
                diemDanhGiaNcc: b.diemDanhGiaNcc,
                diemTongHop: b.diemTongHop,
              }
            : {}),
        });
      }
    }

    const buffer = await writeTableXlsx('So sanh bao gia', `So sánh báo giá ${req.number}`, columns, rows);
    await writeAudit(scoped, {
      entityType: 'QuotationRequest',
      entityId: id,
      action: 'XUAT_EXCEL_SO_SANH',
      projectId: req.projectId,
      userId: me.userId,
      after: { coGia: showPrice, soDong: rows.length },
    });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="so-sanh-bao-gia-${encodeURIComponent(req.number)}.xlsx"`,
    });
  }

  /**
   * Quyết định chọn báo giá (M9-9, docs/58 mục E.2, E.3; kiểm thử E.6 số 1, 3, 4):
   * - Theo cả yêu cầu (`CA_YEU_CAU`) hoặc theo từng dòng (`THEO_DONG`).
   * - Thiếu số báo giá tối thiểu theo `muaSam` hoặc không chọn giá thấp nhất hợp lệ → cảnh báo và bắt buộc ghi `lyDo`.
   * - Tạo đơn mua NHÁP theo từng (dự án, nhà cung cấp), giữ liên kết `quotationId` và `quotationAwardId`; kiểm tổng đặt mua
   *   không vượt số được duyệt của đề xuất trong giao dịch có khóa dự án.
   */
  @Post('yeu-cau-bao-gia/:id/chon')
  async award(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const req = await quotationRequestOr404(scoped, id);
    requirePermission(me, 'BAO_GIA_CHON', req.projectId);
    if (req.status !== 'DA_GUI' && req.status !== 'DONG_NHAN') {
      throw new ConflictException(`Chỉ chọn báo giá khi yêu cầu đang ở trạng thái đã gửi hoặc đã đóng nhận (hiện tại: ${req.status}).`);
    }
    const input = parseInput(AwardInput, body);
    const { comparison } = await this.buildComparison(scoped, req);

    const latestValid = new Map(req.quotations.filter((q) => q.isLatest && q.status === 'HOP_LE').map((q) => [q.id, q]));
    const reqLineMap = new Map(req.lines.map((l) => [l.id, l]));

    interface ChosenEntry {
      requestLine: QuotationRequestRow['lines'][number];
      quotation: QuotationRequestRow['quotations'][number];
      quotationLine: QuotationRequestRow['quotations'][number]['lines'][number];
      quantity: bigint;
    }
    const chosen: ChosenEntry[] = [];

    if (input.cachChon === 'CA_YEU_CAU') {
      const q = latestValid.get(input.baoGiaId);
      if (!q) throw new BadRequestException('Báo giá được chọn phải là bản mới nhất, hợp lệ và thuộc yêu cầu báo giá này.');
      const overrides = new Map((input.dong ?? []).map((d) => [d.dongYeuCauId, d.soLuong]));
      const qLines = new Map(q.lines.map((l) => [l.requestLineId, l]));
      const problems: string[] = [];
      for (const rl of req.lines) {
        const ql = qLines.get(rl.id);
        if (!ql) {
          problems.push(`Báo giá được chọn không báo giá cho đủ mọi dòng của yêu cầu; hãy chọn theo từng dòng.`);
          break;
        }
        const avail = scaled(ql.availableQuantity);
        const reqQty = scaled(rl.quantity);
        const qty = overrides.get(rl.id) ?? (avail < reqQty ? avail : reqQty);
        if (qty > avail) problems.push(`Số lượng đặt (${formatQuantity(qty)}) vượt quá khả năng cung cấp của báo giá (${formatQuantity(avail)}).`);
        chosen.push({ requestLine: rl, quotation: q, quotationLine: ql, quantity: qty });
      }
      if (problems.length) throw new BadRequestException({ message: 'Quyết định chọn chưa hợp lệ.', chiTiet: problems });
    } else {
      const seen = new Set<string>();
      const problems: string[] = [];
      for (let i = 0; i < input.dong.length; i++) {
        const item = input.dong[i]!;
        const rl = reqLineMap.get(item.dongYeuCauId);
        if (!rl) {
          problems.push(`Dòng ${i + 1}: không thuộc yêu cầu báo giá này.`);
          continue;
        }
        if (seen.has(item.dongYeuCauId)) {
          problems.push(`Dòng ${i + 1}: trùng dòng yêu cầu báo giá.`);
          continue;
        }
        seen.add(item.dongYeuCauId);
        const q = latestValid.get(item.baoGiaId);
        if (!q) {
          problems.push(`Dòng ${i + 1}: báo giá được chọn không phải bản mới nhất hợp lệ của yêu cầu này.`);
          continue;
        }
        const ql = q.lines.find((l) => l.requestLineId === rl.id);
        if (!ql) {
          problems.push(`Dòng ${i + 1}: báo giá được chọn không có đơn giá cho dòng yêu cầu này.`);
          continue;
        }
        const avail = scaled(ql.availableQuantity);
        const reqQty = scaled(rl.quantity);
        const qty = item.soLuong ?? (avail < reqQty ? avail : reqQty);
        if (qty > avail) {
          problems.push(`Dòng ${i + 1}: số lượng đặt (${formatQuantity(qty)}) vượt quá khả năng cung cấp của báo giá (${formatQuantity(avail)}).`);
          continue;
        }
        chosen.push({ requestLine: rl, quotation: q, quotationLine: ql, quantity: qty });
      }
      if (problems.length) throw new BadRequestException({ message: 'Quyết định chọn chưa hợp lệ.', chiTiet: problems });
    }

    const warningCheck = evaluateAwardWarnings(
      comparison,
      input.cachChon === 'CA_YEU_CAU'
        ? { mode: 'CA_YEU_CAU', quotationId: input.baoGiaId }
        : { mode: 'THEO_DONG', lines: chosen.map((c) => ({ requestLineId: c.requestLine.id, quotationId: c.quotation.id })) },
    );
    const reason = input.lyDo?.trim() || null;
    if (warningCheck.batBuocLyDo && !reason) {
      throw new BadRequestException({
        message: 'Phải ghi lý do chọn báo giá vì có cảnh báo (thiếu số báo giá tối thiểu hoặc không chọn giá thấp nhất hợp lệ).',
        chiTiet: warningCheck.canhBao.map((w) => w.noiDung),
        canhBao: warningCheck.canhBao,
      });
    }

    const orderDate = input.ngayDonMua ?? new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    const projectIds = [...new Set(chosen.map((c) => c.requestLine.projectId))].sort();

    // Nhóm theo (dự án, nhà cung cấp) để tạo mỗi nhà cung cấp (trong từng dự án) một đơn mua nháp.
    const groups = new Map<string, { projectId: string; supplierId: string; quotation: QuotationRequestRow['quotations'][number]; entries: ChosenEntry[] }>();
    for (const c of chosen) {
      const key = `${c.requestLine.projectId}:${c.quotation.supplierId}`;
      const g = groups.get(key) ?? { projectId: c.requestLine.projectId, supplierId: c.quotation.supplierId, quotation: c.quotation, entries: [] };
      g.entries.push(c);
      groups.set(key, g);
    }

    const result = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${id}::uuid FOR UPDATE`;
      const fresh = await tx.quotationRequest.findUnique({ where: { id }, select: { status: true } });
      if (!fresh || (fresh.status !== 'DA_GUI' && fresh.status !== 'DONG_NHAN')) {
        throw new ConflictException('Yêu cầu báo giá vừa được người khác xử lý. Hãy tải lại.');
      }
      for (const pid of projectIds) {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${pid}::uuid FOR UPDATE`;
      }

      // Kiểm tra lại tổng đặt mua không vượt số được duyệt của từng dòng đề xuất (như M9-3).
      const reqLineIds = chosen.map((c) => c.requestLine.requisitionLineId);
      const sourceLines = new Map(
        (await tx.materialRequisitionLine.findMany({ where: { id: { in: reqLineIds } }, include: { requisition: { select: { status: true, number: true } } } })).map((l) => [l.id, l]),
      );
      const progress = await progressByRequisitionLine(tx as unknown as ScopedPrisma, reqLineIds);
      const materials = await materialsById(tx as unknown as ScopedPrisma, chosen.map((c) => c.requestLine.materialId));
      const used = new Map<string, bigint>();
      const problems: string[] = [];
      for (const c of chosen) {
        const source = sourceLines.get(c.requestLine.requisitionLineId);
        if (!source || source.requisition.status !== 'DA_DUYET') {
          problems.push(`Dòng đề xuất gốc không còn ở trạng thái đã duyệt.`);
          continue;
        }
        const approved = scaled(source.approvedQuantity ?? source.quantity);
        const taken = (progress.committed.get(source.id) ?? 0n) + (used.get(source.id) ?? 0n);
        used.set(source.id, (used.get(source.id) ?? 0n) + c.quantity);
        if (taken + c.quantity > approved) {
          problems.push(
            `${materials.get(source.materialId)?.name ?? 'Vật tư'} của đề xuất ${source.requisition.number} được duyệt ${formatQuantity(approved)}, đã đặt mua ${formatQuantity(taken)}, chỉ còn mua được ${formatQuantity(approved - taken > 0n ? approved - taken : 0n)}.`,
          );
        }
      }
      if (problems.length) throw new BadRequestException({ message: 'Không thể tạo đơn mua vì vượt số lượng đề xuất đã duyệt.', chiTiet: problems });

      const award = await tx.quotationAward.create({
        data: {
          requestId: id,
          projectId: req.projectId,
          mode: input.cachChon,
          reason,
          warnings: warningCheck.canhBao as unknown as object,
          chosenById: me.userId,
        },
      });

      const createdOrders: { id: string; projectId: string; number: string; supplierId: string; quotationId: string; total: bigint; status: string }[] = [];
      for (const g of groups.values()) {
        const seq = ((await tx.purchaseOrder.aggregate({ where: { projectId: g.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const number = `DM-${String(seq).padStart(4, '0')}`;
        const vatRateBp = g.quotation.vatRateBp;
        const totals = orderTotals(g.entries.map((e) => ({ quantity: e.quantity, unitCost: e.quotationLine.unitCost })), vatRateBp);
        const expectedDate = g.quotation.deliveryDays > 0 ? new Date(orderDate.getTime() + g.quotation.deliveryDays * 86_400_000) : orderDate;
        const paymentTerms = g.quotation.paymentTerms || (g.quotation.paymentDays > 0 ? `Thanh toán sau ${g.quotation.paymentDays} ngày` : null);
        const deliveryTerms = [req.deliveryLocation, req.deliveryConditions].filter(Boolean).join(' — ') || null;

        const order = await tx.purchaseOrder.create({
          data: {
            projectId: g.projectId,
            seq,
            number,
            status: 'NHAP',
            date: orderDate,
            supplierId: g.supplierId,
            vatRateBp,
            subtotal: totals.subtotal,
            vatAmount: totals.vatAmount,
            total: totals.total,
            paymentTerms,
            deliveryTerms,
            expectedDate,
            note: `Tạo từ yêu cầu báo giá ${req.number}`,
            createdById: me.userId,
            quotationId: g.quotation.id,
            quotationAwardId: award.id,
            lines: {
              create: g.entries.map((e, idx) => ({
                projectId: g.projectId,
                materialId: e.requestLine.materialId,
                quantity: formatQuantity(e.quantity),
                unitCost: e.quotationLine.unitCost,
                lineTotal: totals.lineTotals[idx]!,
                requisitionLineId: e.requestLine.requisitionLineId,
                quotationId: e.quotation.id,
                quotationLineId: e.quotationLine.id,
                note: e.quotationLine.substituteNote ? `Đề xuất thay thế: ${e.quotationLine.substituteNote}` : e.quotationLine.note,
                sortOrder: idx,
              })),
            },
          },
        });
        await tx.quotationAwardLine.createMany({
          data: g.entries.map((e) => ({
            awardId: award.id,
            projectId: g.projectId,
            requestLineId: e.requestLine.id,
            quotationId: e.quotation.id,
            quotationLineId: e.quotationLine.id,
            quantity: formatQuantity(e.quantity),
            purchaseOrderId: order.id,
          })),
        });
        await writeAudit(tx, {
          entityType: 'PurchaseOrder',
          entityId: order.id,
          action: 'LAP_TU_BAO_GIA',
          projectId: g.projectId,
          userId: me.userId,
          after: { so: order.number, baoGiaId: g.quotation.id, quyetDinhChonId: award.id, tong: order.total, soDong: g.entries.length },
        });
        createdOrders.push({ id: order.id, projectId: g.projectId, number: order.number, supplierId: g.supplierId, quotationId: g.quotation.id, total: order.total, status: order.status });
      }

      await tx.quotationRequest.update({ where: { id }, data: { status: 'DA_CHON' } });
      await writeAudit(tx, {
        entityType: 'QuotationRequest',
        entityId: id,
        action: 'CHON_BAO_GIA',
        projectId: req.projectId,
        userId: me.userId,
        before: { trangThai: req.status },
        after: { trangThai: 'DA_CHON', cachChon: input.cachChon, lyDo: reason, canhBao: warningCheck.canhBao, donMuaIds: createdOrders.map((o) => o.id) },
      });
      return { award, createdOrders };
    });

    const suppliers = await supplierNamesMap(this.prisma, result.createdOrders.map((o) => o.supplierId));
    const showPrice = canSeeQuotationPrice(me, req.projectId);
    return {
      quyetDinhId: result.award.id,
      yeuCauId: req.id,
      cachChon: result.award.mode,
      lyDo: result.award.reason,
      canhBao: warningCheck.canhBao,
      nguoiChonId: result.award.chosenById,
      chonLuc: result.award.chosenAt,
      donMua: result.createdOrders.map((o) => ({
        id: o.id,
        projectId: o.projectId,
        so: o.number,
        trangThai: o.status,
        nhaCungCapId: o.supplierId,
        nhaCungCap: suppliers.get(o.supplierId)?.name ?? '',
        baoGiaId: o.quotationId,
        tong: showPrice ? o.total : null,
      })),
    };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async createRequest(scoped: ScopedPrisma, me: UserContext, projectId: string | null, body: unknown) {
    const input = parseInput(RequestInput, body);
    this.assertDeadlineAfterDate(input.ngay, input.hanNhan);
    const invites = await this.validateInvites(input.moiNhaCungCap ?? []);
    const created = await scoped.$transaction(async (tx) => {
      if (projectId) {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      } else {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${COMPANY_RFQ_LOCK_KEY})`;
      }
      const preparedLines = await this.prepareRequestLines(tx as unknown as ScopedPrisma, projectId, input.dong);
      const seq = ((await tx.quotationRequest.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const number = `YCBG-${String(seq).padStart(4, '0')}`;
      const req = await tx.quotationRequest.create({
        data: {
          projectId,
          seq,
          number,
          date: input.ngay,
          deadline: input.hanNhan,
          deliveryLocation: input.noiGiao || null,
          deliveryConditions: input.dieuKienGiao || null,
          note: input.ghiChu || null,
          createdById: me.userId,
          lines: { create: preparedLines },
          invites: invites.length ? { create: invites.map((i) => ({ ...i, projectId })) } : undefined,
        },
      });
      await writeAudit(tx, {
        entityType: 'QuotationRequest',
        entityId: req.id,
        action: 'LAP',
        projectId,
        userId: me.userId,
        after: { so: req.number, soDong: preparedLines.length, soNccMoi: invites.length, hanNhan: input.hanNhan },
      });
      return req;
    });
    return this.requestView(scoped, me, await quotationRequestOr404(scoped, created.id));
  }

  private assertDeadlineAfterDate(date: Date, deadline: Date): void {
    if (deadline.getTime() < date.getTime()) {
      throw new BadRequestException('Hạn nhận báo giá không được trước ngày lập yêu cầu.');
    }
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) {
      throw new NotFoundException('Không tìm thấy dự án.');
    }
  }

  private async validateInvites(items: readonly z.infer<typeof InviteItemInput>[]) {
    if (!items.length) return [];
    const seen = new Set<string>();
    const deduped: { supplierId: string; channel: 'CONG_NHA_CUNG_CAP' | 'NGOAI_PHAN_MEM'; note: string | null }[] = [];
    for (const item of items) {
      if (seen.has(item.nhaCungCapId)) continue;
      seen.add(item.nhaCungCapId);
      deduped.push({ supplierId: item.nhaCungCapId, channel: item.kenh ?? 'NGOAI_PHAN_MEM', note: item.ghiChu || null });
    }
    const partners = await this.prisma.partner.findMany({
      where: { id: { in: deduped.map((i) => i.supplierId) } },
      select: { id: true, roles: true, mergedIntoId: true },
    });
    const byId = new Map(partners.map((p) => [p.id, p]));
    const bad = deduped.filter((i) => {
      const p = byId.get(i.supplierId);
      return !p || p.mergedIntoId !== null || !p.roles.includes('NHA_CUNG_CAP');
    });
    if (bad.length) throw new BadRequestException('Nhà cung cấp được mời phải là đối tác có vai trò "nhà cung cấp" trong danh mục.');
    return deduped;
  }

  /** Kiểm tra các dòng yêu cầu báo giá chỉ lấy từ đề xuất ĐÃ DUYỆT còn số lượng chưa đặt mua (dùng chung progressByRequisitionLine với M9-3). */
  private async prepareRequestLines(db: ScopedPrisma, projectId: string | null, inputLines: z.infer<typeof RequestInput>['dong']) {
    const ids = inputLines.map((d) => d.dongDeXuatId);
    const reqLines = new Map(
      (
        await db.materialRequisitionLine.findMany({
          where: { id: { in: ids }, ...(projectId ? { projectId } : {}) },
          include: { requisition: { select: { status: true, number: true } } },
        })
      ).map((l) => [l.id, l]),
    );
    const progress = await progressByRequisitionLine(db, ids);
    const materials = await materialsById(db, [...reqLines.values()].map((l) => l.materialId));
    const seen = new Set<string>();
    const problems: string[] = [];
    const out = inputLines.map((d, i) => {
      if (seen.has(d.dongDeXuatId)) {
        problems.push(`Dòng ${i + 1}: trùng dòng đề xuất vật tư.`);
        return null;
      }
      seen.add(d.dongDeXuatId);
      const source = reqLines.get(d.dongDeXuatId);
      if (!source || source.requisition.status !== 'DA_DUYET') {
        problems.push(`Dòng ${i + 1}: phải chọn dòng của đề xuất vật tư ĐÃ DUYỆT${projectId ? ' thuộc dự án này' : ''}.`);
        return null;
      }
      const approved = scaled(source.approvedQuantity ?? source.quantity);
      const committed = progress.committed.get(source.id) ?? 0n;
      const remaining = approved - committed > 0n ? approved - committed : 0n;
      if (remaining <= 0n || d.soLuong > remaining) {
        problems.push(
          `Dòng ${i + 1}: ${materials.get(source.materialId)?.name ?? 'vật tư'} của đề xuất ${source.requisition.number} được duyệt ${formatQuantity(approved)}, đã đặt mua ${formatQuantity(committed)}, chỉ còn ${formatQuantity(remaining)}.`,
        );
      }
      return {
        projectId: source.projectId,
        requisitionLineId: source.id,
        materialId: source.materialId,
        quantity: formatQuantity(d.soLuong),
        neededDate: d.ngayCan ?? source.neededDate ?? null,
        estimatedUnitCost: d.donGiaUocTinh ?? null,
        note: d.ghiChu || null,
        sortOrder: i,
      };
    });
    if (problems.length) throw new BadRequestException({ message: 'Yêu cầu báo giá chưa hợp lệ.', chiTiet: problems });
    return out.filter((l): l is NonNullable<typeof l> => l !== null);
  }

  private async buildComparison(scoped: ScopedPrisma, req: QuotationRequestRow) {
    const config = await procurementConfig(this.prisma);
    const latest = req.quotations.filter((q) => q.isLatest);
    const supplierIds = [...new Set([...req.invites.map((i) => i.supplierId), ...latest.map((q) => q.supplierId)])];
    const [suppliers, materials, supplierRatings] = await Promise.all([
      supplierNamesMap(this.prisma, supplierIds),
      materialsById(scoped, req.lines.map((l) => l.materialId)),
      latestSupplierRatings(this.prisma, supplierIds),
    ]);
    const comparison = compareQuotations({
      requestLines: req.lines.map((l) => ({ id: l.id, materialId: l.materialId, quantity: scaled(l.quantity), estimatedUnitCost: l.estimatedUnitCost })),
      invitedSupplierIds: req.invites.map((i) => i.supplierId),
      latestQuotations: latest.map((q) => ({
        id: q.id,
        supplierId: q.supplierId,
        revision: q.revision,
        status: q.status,
        disqualifyReason: q.disqualifyReason,
        deliveryDays: q.deliveryDays,
        paymentDays: q.paymentDays,
        paymentTerms: q.paymentTerms,
        vatRateBp: q.vatRateBp,
        subtotal: q.subtotal,
        vatAmount: q.vatAmount,
        total: q.total,
        lines: q.lines.map((ql) => ({
          id: ql.id,
          requestLineId: ql.requestLineId,
          unitCost: ql.unitCost,
          availableQuantity: scaled(ql.availableQuantity),
          lineTotal: ql.lineTotal,
          substituteNote: ql.substituteNote,
        })),
      })),
      config,
      supplierRatings,
    });
    return { comparison, suppliers, materials };
  }

  private async requestView(scoped: ScopedPrisma, me: UserContext, req: QuotationRequestRow) {
    const showPrice = canSeeQuotationPrice(me, req.projectId);
    const supplierIds = [...req.invites.map((i) => i.supplierId), ...req.quotations.map((q) => q.supplierId)];
    const [suppliers, materials, sourceLines] = await Promise.all([
      supplierNamesMap(this.prisma, supplierIds),
      materialsById(scoped, req.lines.map((l) => l.materialId)),
      req.lines.length
        ? scoped.materialRequisitionLine.findMany({
            where: { id: { in: req.lines.map((l) => l.requisitionLineId) } },
            include: { requisition: { select: { id: true, number: true } } },
          })
        : [],
    ]);
    const sourceMap = new Map(sourceLines.map((l) => [l.id, l]));
    const reqLineMap = new Map(req.lines.map((l) => [l.id, l]));
    const revCounts = new Map<string, number>();
    for (const q of req.quotations) revCounts.set(q.supplierId, (revCounts.get(q.supplierId) ?? 0) + 1);

    const awardOrders = req.award
      ? await scoped.purchaseOrder.findMany({
          where: { quotationAwardId: req.award.id },
          select: { id: true, projectId: true, number: true, status: true, supplierId: true, quotationId: true, total: true },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    return {
      id: req.id,
      projectId: req.projectId,
      muaChungCongTy: req.projectId === null,
      so: req.number,
      trangThai: req.status,
      ngay: req.date,
      hanNhan: req.deadline,
      daQuaHan: new Date() > req.deadline,
      noiGiao: req.deliveryLocation,
      dieuKienGiao: req.deliveryConditions,
      ghiChu: req.note,
      daCheGia: !showPrice,
      nguoiLapId: req.createdById,
      lapLuc: req.createdAt,
      guiLuc: req.sentAt,
      dongNhanLuc: req.closedAt,
      nguoiHuyId: req.cancelledById,
      huyLuc: req.cancelledAt,
      lyDoHuy: req.cancelReason,
      dong: req.lines.map((l) => {
        const m = materials.get(l.materialId);
        const src = sourceMap.get(l.requisitionLineId);
        const qty = scaled(l.quantity);
        return {
          id: l.id,
          projectId: l.projectId,
          dongDeXuatId: l.requisitionLineId,
          deXuatId: src?.requisition.id ?? null,
          soDeXuat: src?.requisition.number ?? null,
          vatTuId: l.materialId,
          maVatTu: m?.code ?? '',
          tenVatTu: m?.name ?? '',
          donVi: m?.unit ?? '',
          soLuong: formatQuantity(qty),
          ngayCan: l.neededDate,
          donGiaUocTinh: showPrice ? l.estimatedUnitCost : null,
          thanhTienUocTinh: showPrice && l.estimatedUnitCost !== null ? lineAmount(qty, l.estimatedUnitCost) : null,
          ghiChu: l.note,
        };
      }),
      nhaCungCapMoi: req.invites.map((i) => ({
        id: i.id,
        nhaCungCapId: i.supplierId,
        maNhaCungCap: suppliers.get(i.supplierId)?.code ?? '',
        tenNhaCungCap: suppliers.get(i.supplierId)?.name ?? '',
        kenh: i.channel,
        guiLuc: i.sentAt,
        ghiChu: i.note,
        soPhienBanBaoGia: revCounts.get(i.supplierId) ?? 0,
      })),
      baoGiaMoiNhat: req.quotations.filter((q) => q.isLatest).map((q) => formatQuotation(q, reqLineMap, suppliers, materials, showPrice)),
      quyetDinhChon: req.award
        ? {
            id: req.award.id,
            cachChon: req.award.mode,
            lyDo: req.award.reason,
            canhBao: req.award.warnings ?? [],
            nguoiChonId: req.award.chosenById,
            chonLuc: req.award.chosenAt,
            dong: req.award.selections.map((s) => ({
              dongYeuCauId: s.requestLineId,
              baoGiaId: s.quotationId,
              dongBaoGiaId: s.quotationLineId,
              soLuong: formatQuantity(scaled(s.quantity)),
              donMuaId: s.purchaseOrderId,
            })),
            donMua: awardOrders.map((o) => ({
              id: o.id,
              projectId: o.projectId,
              so: o.number,
              trangThai: o.status,
              nhaCungCapId: o.supplierId,
              nhaCungCap: suppliers.get(o.supplierId)?.name ?? '',
              baoGiaId: o.quotationId,
              tong: showPrice ? o.total : null,
            })),
          }
        : null,
    };
  }
}

function requestListItem(r: {
  id: string;
  projectId: string | null;
  number: string;
  status: string;
  date: Date;
  deadline: Date;
  deliveryLocation: string | null;
  createdById: string | null;
  createdAt: Date;
  _count: { lines: number; invites: number; quotations: number };
}) {
  return {
    id: r.id,
    projectId: r.projectId,
    muaChungCongTy: r.projectId === null,
    so: r.number,
    trangThai: r.status,
    ngay: r.date,
    hanNhan: r.deadline,
    daQuaHan: new Date() > r.deadline,
    noiGiao: r.deliveryLocation,
    nguoiLapId: r.createdById,
    lapLuc: r.createdAt,
    soDong: r._count.lines,
    soNccMoi: r._count.invites,
    soBaoGia: r._count.quotations,
  };
}

function formatQuotation(
  q: Omit<QuotationRow, 'request'>,
  reqLines: Map<string, { id: string; materialId: string; quantity: { toFixed(d: number): string }; projectId: string }>,
  suppliers: Map<string, { code: string; name: string }>,
  materials: Map<string, { code: string; name: string; unit: string }>,
  showPrice: boolean,
) {
  return {
    id: q.id,
    yeuCauId: q.requestId,
    projectId: q.projectId,
    nhaCungCapId: q.supplierId,
    maNhaCungCap: suppliers.get(q.supplierId)?.code ?? '',
    tenNhaCungCap: suppliers.get(q.supplierId)?.name ?? '',
    phienBan: q.revision,
    laBanMoiNhat: q.isLatest,
    ngayNhan: q.receivedAt,
    hieuLucDen: q.validUntil,
    thueSuatPhanVan: showPrice ? q.vatRateBp : null,
    dieuKhoanThanhToan: q.paymentTerms,
    soNgayNo: q.paymentDays,
    thoiGianGiaoNgay: q.deliveryDays,
    tongTruocThue: showPrice ? q.subtotal : null,
    tienThue: showPrice ? q.vatAmount : null,
    tong: showPrice ? q.total : null,
    ghiChu: q.note,
    trangThai: q.status,
    lyDoLoai: q.disqualifyReason,
    nguoiNhapId: q.enteredById,
    taoLuc: q.createdAt,
    daCheGia: !showPrice,
    dong: q.lines.map((l) => {
      const rl = reqLines.get(l.requestLineId);
      const m = rl ? materials.get(rl.materialId) : undefined;
      return {
        id: l.id,
        dongYeuCauId: l.requestLineId,
        projectId: l.projectId,
        vatTuId: rl?.materialId ?? null,
        maVatTu: m?.code ?? '',
        tenVatTu: m?.name ?? '',
        donVi: m?.unit ?? '',
        soLuongCungCap: formatQuantity(scaled(l.availableQuantity)),
        donGia: showPrice ? l.unitCost : null,
        thanhTien: showPrice ? l.lineTotal : null,
        vatTuThayThe: l.substituteNote,
        ghiChu: l.note,
      };
    }),
  };
}

function formatComparison(
  req: QuotationRequestRow,
  c: ComparisonResult,
  suppliers: Map<string, { code: string; name: string }>,
  materials: Map<string, { code: string; name: string; unit: string }>,
  showPrice: boolean,
) {
  return {
    yeuCauId: req.id,
    soYeuCau: req.number,
    projectId: req.projectId,
    trangThai: req.status,
    daCheGia: !showPrice,
    giaTriUocTinh: showPrice ? c.giaTriUocTinh : null,
    soBaoGiaHopLe: c.soBaoGiaHopLe,
    soBaoGiaToiThieu: c.soBaoGiaToiThieu,
    thieuBaoGiaToiThieu: c.thieuBaoGiaToiThieu,
    canhBaoThieuBaoGia: showPrice ? c.canhBaoThieuBaoGia : c.thieuBaoGiaToiThieu ? `Thiếu số báo giá tối thiểu (cần ${c.soBaoGiaToiThieu}, hiện mới có ${c.soBaoGiaHopLe}).` : null,
    giaTongThapNhat: showPrice ? c.giaTongThapNhat : null,
    trongSo: c.trongSo,
    congThuc: c.congThuc,
    baoGia: c.baoGia.map((b) => ({
      baoGiaId: b.baoGiaId,
      nhaCungCapId: b.nhaCungCapId,
      maNhaCungCap: suppliers.get(b.nhaCungCapId)?.code ?? '',
      tenNhaCungCap: suppliers.get(b.nhaCungCapId)?.name ?? '',
      phienBan: b.phienBan,
      trangThai: b.trangThai,
      lyDoLoai: b.lyDoLoai,
      duTatCaDong: b.duTatCaDong,
      duSoLuongMoiDong: b.duSoLuongMoiDong,
      tongTruocThue: showPrice ? b.tongTruocThue : null,
      tienThue: showPrice ? b.tienThue : null,
      tong: showPrice ? b.tong : null,
      tongSoSanh: showPrice ? b.tongSoSanh : null,
      thoiGianGiaoNgay: b.thoiGianGiaoNgay,
      soNgayNo: b.soNgayNo,
      dieuKhoanThanhToan: b.dieuKhoanThanhToan,
      laGiaThapNhat: showPrice ? b.laGiaThapNhat : null,
      diemGia: showPrice ? b.diemGia : null,
      diemThoiGianGiao: b.diemThoiGianGiao,
      diemThanhToan: b.diemThanhToan,
      diemDanhGiaNcc: b.diemDanhGiaNcc,
      danhGiaNccTuTrungVi: b.danhGiaNccTuTrungVi,
      ghiChuDanhGiaNcc: b.ghiChuDanhGiaNcc,
      diemTongHop: showPrice ? b.diemTongHop : null,
    })),
    dong: c.dong.map((d) => {
      const m = materials.get(d.vatTuId);
      return {
        dongYeuCauId: d.dongYeuCauId,
        vatTuId: d.vatTuId,
        maVatTu: m?.code ?? '',
        tenVatTu: m?.name ?? '',
        donVi: m?.unit ?? '',
        soLuongYeuCau: formatQuantity(d.soLuongYeuCau),
        giaThapNhat: showPrice ? d.giaThapNhat : null,
        baoGia: d.baoGia.map((b) => ({
          baoGiaId: b.baoGiaId,
          dongBaoGiaId: b.dongBaoGiaId,
          nhaCungCapId: b.nhaCungCapId,
          tenNhaCungCap: suppliers.get(b.nhaCungCapId)?.name ?? '',
          soLuongCungCap: formatQuantity(b.soLuongCungCap),
          duSoLuongYeuCau: b.duSoLuongYeuCau,
          vatTuThayThe: b.vatTuThayThe,
          donGia: showPrice ? b.donGia : null,
          thanhTien: showPrice ? b.thanhTien : null,
          laGiaThapNhat: showPrice ? b.laGiaThapNhat : null,
          diemGia: showPrice ? b.diemGia : null,
          diemThoiGianGiao: b.diemThoiGianGiao,
          diemThanhToan: b.diemThanhToan,
          diemDanhGiaNcc: b.diemDanhGiaNcc,
          diemTongHop: showPrice ? b.diemTongHop : null,
        })),
      };
    }),
  };
}

/**
 * Ghi một báo giá (bản mới hoặc bản gửi lại) — dùng chung cho phòng vật tư nhập hộ và nhà cung cấp tự gửi trên cổng (M8-10).
 * Người gọi đã kiểm quyền, yêu cầu đang DA_GUI, nhà cung cấp được mời. Trong giao dịch kiểm lại trạng thái và hạn (khóa dòng yêu cầu).
 */
export async function recordQuotation(
  db: ScopedPrisma,
  req: QuotationRequestRow,
  supplierId: string,
  input: Omit<z.infer<typeof QuotationInput>, 'nhaCungCapId' | 'ngayNhan'>,
  receivedAt: Date,
  userId: string,
) {
  const id = req.id;
  const reqLineMap = new Map(req.lines.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const problems: string[] = [];
  for (let i = 0; i < input.dong.length; i++) {
    const d = input.dong[i]!;
    if (!reqLineMap.has(d.dongYeuCauId)) problems.push(`Dòng ${i + 1}: không thuộc yêu cầu báo giá này.`);
    if (seen.has(d.dongYeuCauId)) problems.push(`Dòng ${i + 1}: trùng dòng yêu cầu báo giá.`);
    seen.add(d.dongYeuCauId);
  }
  if (problems.length) throw new BadRequestException({ message: 'Báo giá chưa hợp lệ.', chiTiet: problems });

  const vatRateBp = input.thueSuatPhanVan ?? null;
  const totals = orderTotals(input.dong.map((d) => ({ quantity: d.soLuongCungCap, unitCost: d.donGia })), vatRateBp);

  const created = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "QuotationRequest" WHERE id = ${id}::uuid FOR UPDATE`;
    const fresh = await tx.quotationRequest.findUnique({ where: { id }, select: { status: true, deadline: true } });
    if (!fresh || fresh.status !== 'DA_GUI') throw new ConflictException('Yêu cầu báo giá không còn mở nhận báo giá.');
    if (isQuotationLate(fresh.deadline, receivedAt, new Date())) {
      throw new ConflictException('Đã quá hạn nhận báo giá; không nhận báo giá hoặc bản gửi lại sau hạn.');
    }
    const prevMax = (await tx.quotation.aggregate({ where: { requestId: id, supplierId: supplierId }, _max: { revision: true } }))._max.revision ?? 0;
    if (prevMax > 0) {
      await tx.quotation.updateMany({ where: { requestId: id, supplierId: supplierId, isLatest: true }, data: { isLatest: false } });
    }
    const q = await tx.quotation.create({
      data: {
        requestId: id,
        projectId: req.projectId,
        supplierId: supplierId,
        revision: prevMax + 1,
        isLatest: true,
        receivedAt,
        validUntil: input.hieuLucDen ?? null,
        vatRateBp,
        paymentTerms: input.dieuKhoanThanhToan || null,
        paymentDays: input.soNgayNo ?? 0,
        deliveryDays: input.thoiGianGiaoNgay,
        subtotal: totals.subtotal,
        vatAmount: totals.vatAmount,
        total: totals.total,
        note: input.ghiChu || null,
        enteredById: userId,
        lines: {
          create: input.dong.map((d, i) => ({
            projectId: reqLineMap.get(d.dongYeuCauId)!.projectId,
            requestLineId: d.dongYeuCauId,
            unitCost: d.donGia,
            availableQuantity: formatQuantity(d.soLuongCungCap),
            lineTotal: totals.lineTotals[i]!,
            substituteNote: d.vatTuThayThe || null,
            note: d.ghiChu || null,
          })),
        },
      },
      include: { lines: true },
    });
    await writeAudit(tx, {
      entityType: 'Quotation',
      entityId: q.id,
      action: prevMax > 0 ? 'GUI_LAI_BAO_GIA' : 'NHAP_BAO_GIA',
      projectId: req.projectId,
      userId: userId,
      after: { yeuCauId: id, nhaCungCapId: supplierId, phienBan: q.revision, soDong: input.dong.length },
    });
    return q;
  });
  return created;
}
