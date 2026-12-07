// M17-2 (docs/51 mục M17.3, M17.4, M17.5, mục 8; BID-01, BID-03; PL-13, PL-42, PL-56 — đề xuất, CHUA-DOI-CHIEU): cơ hội dự thầu.
// - Cơ hội là dữ liệu TOÀN CÔNG TY (không thuộc dự án): xem cần DAU_THAU_XEM (hoặc DAU_THAU_SUA) ở bất kỳ phạm vi nào; lập, sửa, làm rõ, lưu
//   hồ sơ nộp, ghi kết quả, trình quyết định tham gia cần DAU_THAU_SUA ở vai trò toàn công ty; chuyển gói trúng thành dự án cần
//   DAU_THAU_CHUYEN_DU_AN ở vai trò toàn công ty.
// - Trình quyết định tham gia: mở phiên duyệt M14 loại QUYET_DINH_DU_THAU (chứng từ không thuộc dự án) và trả CẢNH BÁO (không chặn):
//   chứng chỉ, hợp đồng tương tự, bảo lãnh dự thầu, hạn mức ngân hàng (bid-calc.ts → decisionWarnings).
// - Bảo lãnh dự thầu dùng bảng Guarantee loại DU_THAU, projectId trống, bidOpportunityId = cơ hội: vào sổ bảo lãnh (người thấy toàn công ty)
//   và trừ hạn mức ngân hàng như mọi bảo lãnh còn hiệu lực.
// - Hồ sơ nộp (BidSubmission): lưu tệp kèm mã băm; không có đường sửa, xóa; cơ sở dữ liệu chặn UPDATE/DELETE (trigger) — kiểm thử M17 số 6.
// - Chuyển trúng thành dự án (bid-convert.ts): một giao dịch, khóa dòng cơ hội; gửi lại trả dự án đã tạo — kiểm thử M17 số 3.
// - M17-2b: hồ sơ nộp ghi `giaDuThauId` (BidSubmission.estimateId) = giá dự thầu đã duyệt của cơ hội; chuyển trúng dựng BOQ, dự toán từ đó.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { FundingSource } from '../generated/prisma/enums.js';
import { Prisma } from '../generated/prisma/client.js';
import { sumMoney } from '../money/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { usesCreditLine } from '../reminders/reminders.js';
import {
  BID_SETTING_KEY,
  BID_STATUS_LABELS,
  BID_STATUSES,
  BidConfigInput,
  bidConfigOf,
  CLARIFICATION_DIRECTIONS,
  closingDay,
  DEFAULT_BID_CONFIG,
  decisionWarnings,
  EMPTY_REQUIREMENTS,
  jvPlanOf,
  JvPlanInput,
  requirementsOf,
  RequirementsInput,
  requiredSecurityUntil,
  statusProblem,
  type BidConfig,
  type BidStatus,
  type BidWarning,
} from './bid-calc.js';
import { convertWinningBid } from './bid-convert.js';
import { CapabilityController, capabilityConfig } from './capability.controller.js';

const MAX_BYTES = 50 * 1024 * 1024;

interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zMoneyNonNeg = zMoney.refine((v) => v >= 0n, 'Số tiền không được âm.');
const zDateTime = z.coerce.date({ message: 'Ngày giờ không hợp lệ.' });

const OpportunityFields = {
  tenGoiThau: z.string().trim().min(1, 'Phải ghi tên gói thầu.').max(500),
  tenDuAn: zText(500),
  benMoiThauId: zUuid.nullable().optional(),
  nguonTin: zText(500),
  nguonVon: z.enum(Object.values(FundingSource) as [FundingSource, ...FundingSource[]]).nullable().optional(),
  hinhThucLuaChon: zText(200),
  loaiHopDong: zText(200),
  giaGoiThau: zMoneyNonNeg.nullable().optional(),
  ngayPhatHanh: zDate.nullable().optional(),
  hanNop: zDateTime,
  moThauLuc: zDateTime.nullable().optional(),
  hieuLucHoSoNgay: z.number().int().min(1).max(1000).nullable().optional(),
  baoDamDuThau: zMoneyNonNeg.nullable().optional(),
  baoDamHieuLucNgay: z.number().int().min(0).max(1000).nullable().optional(),
  yeuCau: RequirementsInput.optional(),
  lienDanh: JvPlanInput.optional(),
  nguoiPhuTrachId: zUuid.nullable().optional(),
};
const CreateInput = z.object({ ma: z.string().trim().min(1, 'Phải ghi mã cơ hội.').max(50), ...OpportunityFields }).strict();
const UpdateInput = z.object(OpportunityFields).partial().strict();
/** M32-11 (docs/67 mục 3.5, 6.11): kế hoạch năm của gói thầu dự kiến trúng — năm, sản lượng, nghiệm thu (đồng, sau thuế). Năm trống = xóa kế hoạch. */
const AnnualPlanInput = z
  .object({
    nam: z.number().int().min(2000, 'Năm không hợp lệ.').max(2100, 'Năm không hợp lệ.').nullable(),
    sanLuong: zMoneyNonNeg.nullable().optional(),
    nghiemThu: zMoneyNonNeg.nullable().optional(),
  })
  .strict();
/** Trạng thái không còn ghi kế hoạch năm được (đã không tham gia, trượt, hủy). */
const PLAN_CLOSED_STATUSES: readonly string[] = ['KHONG_THAM_GIA', 'TRUOT', 'HUY'];

const SubmitDecisionInput = z.object({ ghiChu: zText(2000) }).strict();
const DecideInput = z.object({ quyetDinh: z.enum(['DUYET', 'TRA_LAI']), yKien: zText(2000), thayCho: zUuid.nullable().optional() }).strict();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(2000) }).strict();
const SubmissionFields = z
  .object({
    nopLuc: zDateTime,
    giaDuThau: zMoney.refine((v) => v > 0n, 'Giá dự thầu phải lớn hơn 0.'),
    giamGia: zMoneyNonNeg.nullable().optional(),
    phuongAn: zText(200),
    // M17-2b: phương án, phiên bản giá dự thầu (M17-3) đã nộp — phải cùng cơ hội và đã duyệt (bản đã duyệt không sửa được, số nộp cố định).
    giaDuThauId: zUuid.optional(),
    bienNhan: zText(1000),
  })
  .strict();
const ResultInput = z
  .object({
    ketQua: z.enum(['TRUNG', 'TRUOT']),
    ngayQuyetDinh: zDate,
    giaTrung: zMoney.refine((v) => v > 0n, 'Giá trúng phải lớn hơn 0.').nullable().optional(),
    nhomLyDo: zText(40),
    ghiChu: zText(2000),
    nhaThauTrung: zText(500),
    giaNhaThauTrung: zMoneyNonNeg.nullable().optional(),
  })
  .strict();
const ClarificationInput = z
  .object({ ngay: zDate, chieu: z.enum(CLARIFICATION_DIRECTIONS), noiDung: z.string().trim().min(1, 'Phải ghi nội dung làm rõ.').max(5000), han: zDate.nullable().optional() })
  .strict();
const AnswerInput = z.object({ traLoi: z.string().trim().min(1, 'Phải ghi nội dung trả lời.').max(5000) }).strict();
const GuaranteeInput = z
  .object({
    nganHangId: zUuid,
    soThu: z.string().trim().min(1, 'Phải ghi số thư bảo lãnh.').max(100),
    benNhanId: zUuid.nullable().optional(),
    giaTri: zMoney.refine((v) => v > 0n, 'Giá trị phải lớn hơn 0.'),
    ngayPhatHanh: zDate,
    ngayHetHan: zDate,
    ghiChu: zText(1000),
  })
  .strict();
const ConvertInput = z
  .object({ maDuAn: z.string().trim().min(1).max(50).optional(), tenDuAn: z.string().trim().min(1).max(500).optional(), soHopDong: z.string().trim().min(1).max(100).optional() })
  .strict();

type OpportunityRow = NonNullable<Awaited<ReturnType<PrismaService['bidOpportunity']['findUnique']>>>;

export async function bidConfig(prisma: PrismaService): Promise<BidConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: BID_SETTING_KEY } });
  return bidConfigOf(row?.value);
}

/** Thông tin chứng từ cho bộ luồng duyệt M14 (loại QUYET_DINH_DU_THAU): không thuộc dự án, số tiền là giá gói thầu. */
export function decisionDocInfo(o: Pick<OpportunityRow, 'code' | 'packageName' | 'packagePrice' | 'createdById'>): DocInfo {
  return { projectId: null, contractId: null, amount: o.packagePrice ?? null, days: null, creatorId: o.createdById, title: `Quyết định dự thầu ${o.code} — ${o.packageName}` };
}

@Controller()
export class BidsController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext) {
    if (!canAnywhere(me, 'DAU_THAU_XEM') && !canAnywhere(me, 'DAU_THAU_SUA')) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền DAU_THAU_XEM).');
    }
  }

  private requireEdit(me: UserContext) {
    requirePermission(me, 'DAU_THAU_SUA', null);
  }

  // ---------------------------------------------------------------- Cấu hình dauThau

  @Get('cau-hinh-dau-thau')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireView(me);
    return { ...(await bidConfig(this.prisma)), macDinh: DEFAULT_BID_CONFIG };
  }

  @Put('cau-hinh-dau-thau')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const value = parseInput(BidConfigInput, body);
    const before = await bidConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: BID_SETTING_KEY }, create: { key: BID_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: BID_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Cơ hội

  @Get('dau-thau/co-hoi')
  async list(@CurrentUser() me: UserContext, @Query('trangThai') status?: string) {
    this.requireView(me);
    const statuses = (status ?? '').split(',').map((s) => s.trim()).filter((s): s is BidStatus => (BID_STATUSES as readonly string[]).includes(s));
    const rows = await this.prisma.bidOpportunity.findMany({
      where: statuses.length ? { status: { in: statuses } } : {},
      orderBy: [{ submissionDeadline: 'asc' }, { code: 'asc' }],
    });
    const partners = await this.partnerNames(rows.map((r) => r.inviterId));
    return rows.map((r) => this.summaryView(r, partners));
  }

  @Get('dau-thau/co-hoi/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    return this.detailView(await this.findOpportunity(id));
  }

  @Post('dau-thau/co-hoi')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(CreateInput, body);
    await this.validateRefs(input);
    if (await this.prisma.bidOpportunity.findUnique({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException(`Mã cơ hội "${input.ma}" đã có.`);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.bidOpportunity.create({ data: { code: input.ma, ...this.opportunityData(input), requirements: (input.yeuCau ?? EMPTY_REQUIREMENTS) as Prisma.InputJsonValue, jvPlan: (input.lienDanh ?? []) as Prisma.InputJsonValue, createdById: me.userId } as Prisma.BidOpportunityUncheckedCreateInput });
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: created });
      return created;
    });
    return this.detailView(row);
  }

  @Put('dau-thau/co-hoi/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.findOpportunity(id);
    const problem = statusProblem(before.status, 'SUA');
    if (problem) throw new ConflictException(problem);
    if (before.status === 'CHO_QUYET_DINH') throw new ConflictException('Cơ hội đang chờ quyết định tham gia; muốn sửa thì rút lại hoặc chờ trả lại.');
    const input = parseInput(UpdateInput, body);
    await this.validateRefs(input);
    const row = await this.prisma.$transaction(async (tx) => {
      const after = await tx.bidOpportunity.update({
        where: { id },
        data: {
          ...this.opportunityData(input),
          ...(input.yeuCau !== undefined ? { requirements: input.yeuCau as Prisma.InputJsonValue } : {}),
          ...(input.lienDanh !== undefined ? { jvPlan: input.lienDanh as Prisma.InputJsonValue } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after });
      return after;
    });
    return this.detailView(row);
  }

  /**
   * M32-11 (docs/67 mục 3.5, 6.11): ghi kế hoạch năm của gói thầu dự kiến trúng — dùng cho nhóm II của báo cáo KE_HOACH_SXKD_NAM.
   * Người có DAU_THAU_SUA (toàn công ty) ghi được ở mọi trạng thái còn mở (kể cả đã nộp, đã trúng chưa chuyển dự án); không đổi trạng thái cơ hội.
   */
  @Put('dau-thau/co-hoi/:id/ke-hoach-nam')
  async putAnnualPlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = await this.findOpportunity(id);
    if (PLAN_CLOSED_STATUSES.includes(before.status)) throw new ConflictException(`Cơ hội đã ở trạng thái "${BID_STATUS_LABELS[before.status]}", không ghi kế hoạch năm được.`);
    const input = parseInput(AnnualPlanInput, body);
    if (input.nam === null && ((input.sanLuong ?? null) !== null || (input.nghiemThu ?? null) !== null)) {
      throw new BadRequestException('Phải chọn năm kế hoạch khi ghi sản lượng hoặc nghiệm thu kế hoạch.');
    }
    const data = input.nam === null
      ? { planYear: null, plannedOutputAmount: null, plannedAcceptanceAmount: null }
      : { planYear: input.nam, plannedOutputAmount: input.sanLuong ?? null, plannedAcceptanceAmount: input.nghiemThu ?? null };
    const row = await this.prisma.$transaction(async (tx) => {
      const after = await tx.bidOpportunity.update({ where: { id }, data });
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: 'KE_HOACH_NAM', projectId: null, userId: me.userId, before: { planYear: before.planYear, plannedOutputAmount: before.plannedOutputAmount, plannedAcceptanceAmount: before.plannedAcceptanceAmount }, after: data });
      return after;
    });
    return this.detailView(row);
  }

  /** Khung "đối chiếu năng lực": chạy lọc kho M17-1 theo yêu cầu đã khai, hạn tính tại ngày đóng thầu; kèm cảnh báo như lúc trình. */
  @Get('dau-thau/co-hoi/:id/doi-chieu-nang-luc')
  async capabilityCheck(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    if (!canAnywhere(me, 'NANG_LUC_XEM') && !canAnywhere(me, 'NANG_LUC_SUA')) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền NANG_LUC_XEM).');
    const o = await this.findOpportunity(id);
    const loc = await this.runCapabilityFilter(me, o);
    return { loc, canhBao: await this.warningsFor(me, o, loc) };
  }

  /** Trình quyết định tham gia: cảnh báo (không chặn), mở phiên duyệt M14 loại QUYET_DINH_DU_THAU. Kiểm thử M17 số 2. */
  @Post('dau-thau/co-hoi/:id/trinh-quyet-dinh')
  async submitDecision(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const input = parseInput(SubmitDecisionInput, body ?? {});
    const o = await this.findOpportunity(id);
    const problem = statusProblem(o.status, 'TRINH');
    if (problem) throw new ConflictException(problem);
    const canhBao = await this.warningsFor(me, o, null);
    const result = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.bidOpportunity.updateMany({ where: { id, status: 'THEO_DOI' }, data: { status: 'CHO_QUYET_DINH', decisionNote: input.ghiChu ?? null } });
      if (changed.count !== 1) throw new ConflictException('Cơ hội vừa được người khác đổi trạng thái. Hãy tải lại.');
      const approval = await startDocumentApproval(tx, this.prisma, me, 'QUYET_DINH_DU_THAU', id, decisionDocInfo(o));
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: 'TRINH_QUYET_DINH', projectId: null, userId: me.userId, before: { trangThai: o.status }, after: { trangThai: 'CHO_QUYET_DINH', ghiChu: input.ghiChu ?? null, canhBao: canhBao.map((w) => w.noiDung) } });
      return approval;
    });
    return { ...(await this.detailView(await this.findOpportunity(id))), canhBao, canhBaoLuongDuyet: result.canhBao };
  }

  /** Duyệt / trả lại quyết định tham gia (cấp đang chờ của phiên duyệt). Duyệt xong mọi cấp → THAM_GIA; trả lại → THEO_DOI. */
  @Post('dau-thau/co-hoi/:id/quyet-dinh')
  async decide(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireView(me);
    const input = parseInput(DecideInput, body);
    const o = await this.findOpportunity(id);
    if (o.status !== 'CHO_QUYET_DINH') throw new ConflictException('Cơ hội không ở trạng thái chờ quyết định tham gia.');
    await this.prisma.$transaction(async (tx) => {
      const saved = await decideDocumentApproval(tx, this.prisma, me, 'QUYET_DINH_DU_THAU', id, {
        decision: input.quyetDinh,
        comment: input.yKien ?? null,
        onBehalfOfId: input.thayCho ?? null,
        legacy: { info: decisionDocInfo(o), submittedById: o.createdById, submittedAt: null },
      });
      if (saved.status === 'DANG_DUYET') return;
      const next: BidStatus = saved.status === 'DA_DUYET' ? 'THAM_GIA' : 'THEO_DOI';
      const changed = await tx.bidOpportunity.updateMany({ where: { id, status: 'CHO_QUYET_DINH' }, data: { status: next } });
      if (changed.count !== 1) throw new ConflictException('Cơ hội vừa được người khác đổi trạng thái. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: saved.status === 'DA_DUYET' ? 'QUYET_DINH_THAM_GIA' : 'TRA_LAI_QUYET_DINH', projectId: null, userId: me.userId, before: { trangThai: o.status }, after: { trangThai: next, yKien: input.yKien ?? null } });
    });
    return this.detailView(await this.findOpportunity(id));
  }

  @Post('dau-thau/co-hoi/:id/khong-tham-gia')
  async decline(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    return this.close(me, id, 'KHONG_THAM_GIA', parseInput(ReasonInput, body).lyDo);
  }

  @Post('dau-thau/co-hoi/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    return this.close(me, id, 'HUY', parseInput(ReasonInput, body).lyDo);
  }

  // ---------------------------------------------------------------- Bảo lãnh dự thầu (Guarantee loại DU_THAU, chưa có dự án)

  /** Lập bảo lãnh dự thầu cho cơ hội: DAU_THAU_SUA hoặc BAO_LANH_SUA ở vai trò toàn công ty. Vào sổ bảo lãnh và hạn mức ngân hàng. */
  @Post('dau-thau/co-hoi/:id/bao-lanh')
  async addGuarantee(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!can(me, 'DAU_THAU_SUA', null) && !can(me, 'BAO_LANH_SUA', null)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền DAU_THAU_SUA hoặc BAO_LANH_SUA toàn công ty).');
    }
    const o = await this.findOpportunity(id);
    if (o.status === 'HUY' || o.status === 'KHONG_THAM_GIA' || o.status === 'TRUOT') throw new ConflictException(`Cơ hội đã ở trạng thái "${BID_STATUS_LABELS[o.status]}".`);
    const input = parseInput(GuaranteeInput, body);
    if (input.ngayHetHan < input.ngayPhatHanh) throw new BadRequestException('Ngày hết hạn phải sau ngày phát hành.');
    const bank = await this.prisma.partner.findUnique({ where: { id: input.nganHangId } });
    if (!bank || !bank.roles.includes('NGAN_HANG')) throw new BadRequestException('Ngân hàng phát hành phải là đối tác có vai trò ngân hàng.');
    const beneficiaryId = input.benNhanId ?? o.inviterId;
    if (!beneficiaryId) throw new BadRequestException('Chưa có bên nhận bảo lãnh: ghi bên mời thầu của cơ hội hoặc chọn bên nhận.');
    if (!(await this.prisma.partner.findUnique({ where: { id: beneficiaryId }, select: { id: true } }))) throw new BadRequestException('Bên nhận bảo lãnh không có trong danh mục.');
    return this.prisma.$transaction(async (tx) => {
      const g = await tx.guarantee.create({
        data: {
          projectId: o.convertedProjectId,
          bidOpportunityId: id,
          contractId: null,
          type: 'DU_THAU',
          bankId: input.nganHangId,
          letterNumber: input.soThu,
          beneficiaryId,
          amount: input.giaTri,
          issueDate: input.ngayPhatHanh,
          expiryDate: input.ngayHetHan,
          note: input.ghiChu ?? null,
          createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'Guarantee', entityId: g.id, action: 'TAO', projectId: g.projectId, userId: me.userId, after: g });
      return g;
    });
  }

  // ---------------------------------------------------------------- Làm rõ

  @Post('dau-thau/co-hoi/:id/lam-ro')
  async addClarification(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const o = await this.findOpportunity(id);
    if (o.status === 'HUY' || o.status === 'KHONG_THAM_GIA') throw new ConflictException(`Cơ hội đã ở trạng thái "${BID_STATUS_LABELS[o.status]}".`);
    const input = parseInput(ClarificationInput, body);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.bidClarification.create({ data: { opportunityId: id, date: input.ngay, direction: input.chieu, content: input.noiDung, dueDate: input.han ?? null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'BidClarification', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
      return this.clarificationView(row, []);
    });
  }

  @Post('dau-thau/lam-ro/:id/tra-loi')
  async answer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.bidClarification.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy làm rõ.');
    const input = parseInput(AnswerInput, body);
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.bidClarification.update({ where: { id }, data: { answer: input.traLoi, answeredAt: new Date(), answeredById: me.userId } });
      await writeAudit(tx, { entityType: 'BidClarification', entityId: id, action: 'TRA_LOI', projectId: null, userId: me.userId, before, after });
      return this.clarificationView(after, await this.filesOf('BidClarification', [id]).then((m) => m.get(id) ?? []));
    });
  }

  /** Tệp kèm làm rõ (trường "tep"). Lưu ở bảng tệp của kho năng lực (CapabilityFile, đối tượng BidClarification). */
  @Post('dau-thau/lam-ro/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async uploadClarificationFile(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    this.requireEdit(me);
    const owner = zUuid.safeParse(id).success ? await this.prisma.bidClarification.findUnique({ where: { id }, select: { id: true } }) : null;
    if (!owner) throw new NotFoundException('Không tìm thấy làm rõ.');
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const stored = await this.store(file);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.capabilityFile.create({ data: { ownerType: 'BidClarification', ownerId: id, fileGroup: 'TEP', fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size, sha256: stored.sha256, storageKey: stored.storageKey, uploadedById: me.userId } });
      await writeAudit(tx, { entityType: 'BidClarification', entityId: id, action: 'DINH_KEM_TEP', projectId: null, userId: me.userId, after: { tep: stored.fileName, sha256: stored.sha256, kichThuoc: stored.size } });
      return created;
    });
    return { id: row.id, tenTep: row.fileName, kichThuoc: row.size, sha256: row.sha256 };
  }

  @Get('dau-thau/lam-ro/tep/:id')
  async downloadClarificationFile(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    this.requireView(me);
    const row = zUuid.safeParse(id).success ? await this.prisma.capabilityFile.findUnique({ where: { id } }) : null;
    if (!row || row.ownerType !== 'BidClarification') throw new NotFoundException('Không tìm thấy tệp.');
    const content = await this.readChecked(row.storageKey, row.sha256, row.fileName);
    return new StreamableFile(content, { type: row.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  // ---------------------------------------------------------------- Hồ sơ nộp (không sửa, không xóa)

  /** Lưu bản đã nộp (trường "tep" + nopLuc, giaDuThau, giamGia, phuongAn, bienNhan). Lần đầu chuyển cơ hội sang DA_NOP. */
  @Post('dau-thau/co-hoi/:id/ho-so-nop')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_BYTES } }))
  async addSubmission(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    this.requireEdit(me);
    const o = await this.findOpportunity(id);
    const problem = statusProblem(o.status, 'NOP');
    if (problem) throw new ConflictException(problem);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp bản nộp (trường "tep").');
    const input = parseInput(SubmissionFields, body ?? {});
    if (input.giamGia && input.giamGia >= input.giaDuThau) throw new BadRequestException('Giảm giá phải nhỏ hơn giá dự thầu.');
    let estimate: { id: string; option: string; version: number; submittedAt: Date | null } | null = null;
    if (input.giaDuThauId) {
      const e = await this.prisma.bidEstimate.findUnique({ where: { id: input.giaDuThauId }, select: { id: true, opportunityId: true, option: true, version: true, status: true, submittedAt: true } });
      if (!e || e.opportunityId !== id) throw new BadRequestException('Giá dự thầu đã nộp phải là một phương án của chính cơ hội này.');
      if (e.status !== 'DA_DUYET') throw new BadRequestException('Chỉ nộp được giá dự thầu đã duyệt (phương án, phiên bản đã duyệt không sửa được).');
      estimate = e;
    }
    const stored = await this.store(file);
    const row = await this.prisma.$transaction(async (tx) => {
      if (estimate && !estimate.submittedAt) await tx.bidEstimate.update({ where: { id: estimate.id }, data: { submittedAt: input.nopLuc } });
      const created = await tx.bidSubmission.create({
        data: {
          opportunityId: id,
          submittedAt: input.nopLuc,
          bidPrice: input.giaDuThau,
          discountAmount: input.giamGia ?? null,
          estimateId: estimate?.id ?? null,
          estimateLabel: input.phuongAn ?? (estimate ? `Phương án ${estimate.option}, phiên bản ${estimate.version}` : null),
          receipt: input.bienNhan ?? null,
          fileName: stored.fileName,
          mimeType: stored.mimeType,
          size: stored.size,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          createdById: me.userId,
        },
      });
      if (o.status === 'THAM_GIA') {
        const changed = await tx.bidOpportunity.updateMany({ where: { id, status: 'THAM_GIA' }, data: { status: 'DA_NOP' } });
        if (changed.count !== 1) throw new ConflictException('Cơ hội vừa được người khác đổi trạng thái. Hãy tải lại.');
      }
      await writeAudit(tx, { entityType: 'BidSubmission', entityId: created.id, action: 'NOP', projectId: null, userId: me.userId, after: { ...created, coHoi: o.code } });
      return created;
    });
    return this.submissionView(row);
  }

  @Get('dau-thau/ho-so-nop/:id/tep')
  async downloadSubmission(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    this.requireView(me);
    const row = zUuid.safeParse(id).success ? await this.prisma.bidSubmission.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy hồ sơ nộp.');
    const content = await this.readChecked(row.storageKey, row.sha256, row.fileName);
    return new StreamableFile(content, { type: row.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}` });
  }

  // ---------------------------------------------------------------- Kết quả, chuyển thành dự án

  @Post('dau-thau/co-hoi/:id/ket-qua')
  async result(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEdit(me);
    const o = await this.findOpportunity(id);
    const problem = statusProblem(o.status, 'KET_QUA');
    if (problem) throw new ConflictException(problem);
    const input = parseInput(ResultInput, body);
    if (input.ketQua === 'TRUNG' && !input.giaTrung) throw new BadRequestException('Trúng thầu phải ghi giá trúng.');
    if (input.ketQua === 'TRUOT') {
      const config = await bidConfig(this.prisma);
      if (!input.nhomLyDo) throw new BadRequestException('Trượt thầu phải chọn nhóm lý do.');
      if (!config.lyDoTruot.some((r) => r.ma === input.nhomLyDo)) throw new BadRequestException('Nhóm lý do trượt không có trong cấu hình.');
    }
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.bidOpportunity.updateMany({
        where: { id, status: 'DA_NOP' },
        data: {
          status: input.ketQua,
          resultDate: input.ngayQuyetDinh,
          winningPrice: input.ketQua === 'TRUNG' ? input.giaTrung! : null,
          lossReasonCode: input.ketQua === 'TRUOT' ? input.nhomLyDo! : null,
          resultNote: input.ghiChu ?? null,
          winnerName: input.ketQua === 'TRUOT' ? (input.nhaThauTrung ?? null) : null,
          winnerPrice: input.ketQua === 'TRUOT' ? (input.giaNhaThauTrung ?? null) : null,
        },
      });
      if (changed.count !== 1) throw new ConflictException('Cơ hội vừa được người khác đổi trạng thái. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: 'KET_QUA', projectId: null, userId: me.userId, before: { trangThai: o.status }, after: { trangThai: input.ketQua, ...input } });
    });
    return this.detailView(await this.findOpportunity(id));
  }

  /** BID-03: chuyển gói trúng thành dự án đúng một lần (gửi lại trả dự án đã tạo). Kiểm thử M17 số 3. */
  @Post('dau-thau/co-hoi/:id/chuyen-du-an')
  async convert(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'DAU_THAU_CHUYEN_DU_AN', null);
    const o = await this.findOpportunity(id);
    const input = parseInput(ConvertInput, body ?? {});
    return convertWinningBid(this.prisma, me, o.id, input);
  }

  // ---------------------------------------------------------------- Phần dùng chung


  private async close(me: UserContext, id: string, to: 'KHONG_THAM_GIA' | 'HUY', reason: string) {
    const o = await this.findOpportunity(id);
    const problem = statusProblem(o.status, to === 'HUY' ? 'HUY' : 'KHONG_THAM_GIA');
    if (problem) throw new ConflictException(problem);
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.bidOpportunity.updateMany({ where: { id, status: o.status }, data: { status: to, closedReason: reason } });
      if (changed.count !== 1) throw new ConflictException('Cơ hội vừa được người khác đổi trạng thái. Hãy tải lại.');
      if (o.status === 'CHO_QUYET_DINH') await cancelDocumentApproval(tx, me, 'QUYET_DINH_DU_THAU', id, reason);
      await writeAudit(tx, { entityType: 'BidOpportunity', entityId: id, action: to, projectId: null, userId: me.userId, before: { trangThai: o.status }, after: { trangThai: to, lyDo: reason } });
    });
    return this.detailView(await this.findOpportunity(id));
  }

  private opportunityData(input: Partial<z.infer<typeof CreateInput>>) {
    return {
      packageName: input.tenGoiThau,
      projectName: input.tenDuAn,
      inviterId: input.benMoiThauId,
      source: input.nguonTin,
      fundingSource: input.nguonVon,
      selectionMethod: input.hinhThucLuaChon,
      contractType: input.loaiHopDong,
      packagePrice: input.giaGoiThau,
      issueDate: input.ngayPhatHanh,
      submissionDeadline: input.hanNop,
      openingAt: input.moThauLuc,
      bidValidityDays: input.hieuLucHoSoNgay,
      securityAmount: input.baoDamDuThau,
      securityValidityDays: input.baoDamHieuLucNgay,
      ownerId: input.nguoiPhuTrachId,
    };
  }

  private async validateRefs(input: Partial<z.infer<typeof CreateInput>>) {
    if (input.benMoiThauId && !(await this.prisma.partner.findFirst({ where: { id: input.benMoiThauId, mergedIntoId: null }, select: { id: true } }))) {
      throw new BadRequestException('Bên mời thầu không có trong danh mục đối tác.');
    }
    if (input.lienDanh?.length) {
      const ids = input.lienDanh.map((m) => m.doiTacId);
      const found = await this.prisma.partner.count({ where: { id: { in: ids }, mergedIntoId: null } });
      if (found !== ids.length) throw new BadRequestException('Thành viên liên danh dự kiến không có trong danh mục đối tác.');
    }
    if (input.yeuCau?.chungChi.length) {
      const config = await capabilityConfig(this.prisma);
      const unknown = input.yeuCau.chungChi.filter((c) => !config.loaiChungChi.some((t) => t.ma === c));
      if (unknown.length) throw new BadRequestException(`Loại chứng chỉ không có trong cấu hình hồ sơ năng lực: ${unknown.join(', ')}.`);
    }
    if (input.nguoiPhuTrachId && !(await this.prisma.user.findFirst({ where: { id: input.nguoiPhuTrachId, external: false, active: true }, select: { id: true } }))) {
      throw new BadRequestException('Người phụ trách phải là người dùng nội bộ đang hoạt động.');
    }
  }

  private async findOpportunity(id: string): Promise<OpportunityRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.bidOpportunity.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy cơ hội dự thầu.');
    return row;
  }

  /** Lọc kho M17-1 theo yêu cầu hợp đồng tương tự đã khai; hạn chứng chỉ, nhân sự, máy tính tại ngày đóng thầu. */
  private async runCapabilityFilter(me: UserContext, o: OpportunityRow) {
    const req = requirementsOf(o.requirements).hopDongTuongTu;
    const query: Record<string, string> = { ngayDongThau: closingDay(o.submissionDeadline).toISOString().slice(0, 10) };
    if (req) {
      if (req.loaiCongTrinh.length) query.loaiCongTrinh = req.loaiCongTrinh.join(',');
      if (req.soNam) query.soNam = String(req.soNam);
      if (req.giaTriToiThieu) query.giaTriToiThieu = req.giaTriToiThieu;
      query.theoGiaTri = req.theoGiaTri;
    }
    return new CapabilityController(this.prisma).filterFor(me, query);
  }

  private async warningsFor(me: UserContext, o: OpportunityRow, filtered: Awaited<ReturnType<BidsController['runCapabilityFilter']>> | null): Promise<BidWarning[]> {
    const requirements = requirementsOf(o.requirements);
    const config = await capabilityConfig(this.prisma);
    const typeName = new Map(config.loaiChungChi.map((t) => [t.ma, t.ten]));
    const certificates = await this.prisma.companyCertificate.findMany({ where: { active: true }, select: { certType: true, expiryDate: true } });
    let similarCount: number | null = null;
    if (requirements.hopDongTuongTu && requirements.hopDongTuongTu.soLuong > 0) {
      const loc = filtered ?? (await this.runCapabilityFilter(me, o));
      similarCount = loc.congTrinh.length;
    }
    const now = today();
    const guarantees = (await this.prisma.guarantee.findMany({ where: { bidOpportunityId: o.id, type: 'DU_THAU', status: 'HIEU_LUC' }, include: { bank: { select: { name: true } } } })).filter((g) => usesCreditLine(g, now));
    const banks = await this.prisma.partner.findMany({ where: { roles: { has: 'NGAN_HANG' }, mergedIntoId: null }, include: { creditLine: true } });
    const active = await this.prisma.guarantee.findMany({ where: { status: 'HIEU_LUC' }, select: { bankId: true, amount: true, status: true, expiryDate: true } });
    const creditRemaining = banks.map((b) => {
      const used = sumMoney(active.filter((g) => g.bankId === b.id && usesCreditLine(g, now)).map((g) => g.amount));
      const limit = b.creditLine?.limitAmount ?? null;
      return { bankId: b.id, bankName: b.name, remaining: limit === null ? null : limit - used };
    });
    return decisionWarnings({
      deadline: o.submissionDeadline,
      requirements,
      securityAmount: o.securityAmount,
      securityValidityDays: o.securityValidityDays,
      certificates: certificates.map((c) => ({ type: c.certType, expiryDate: c.expiryDate })),
      certificateTypeName: (code) => typeName.get(code) ?? code,
      similarCount,
      guarantees: guarantees.map((g) => ({ amount: g.amount, expiryDate: g.expiryDate, bankId: g.bankId, bankName: g.bank.name })),
      creditRemaining,
    });
  }

  private async partnerNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map();
    const rows = await this.prisma.partner.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  private summaryView(o: OpportunityRow, partners: Map<string, string>) {
    return {
      id: o.id,
      ma: o.code,
      tenGoiThau: o.packageName,
      tenDuAn: o.projectName,
      benMoiThau: o.inviterId ? { id: o.inviterId, ten: partners.get(o.inviterId) ?? null } : null,
      nguonVon: o.fundingSource,
      giaGoiThau: o.packagePrice,
      hanNop: o.submissionDeadline,
      ngayDongThau: closingDay(o.submissionDeadline),
      trangThai: o.status,
      tenTrangThai: BID_STATUS_LABELS[o.status],
      giaTrung: o.winningPrice,
      // M17-4: ngày quyết định kết quả — màn hình tính tỷ lệ trúng năm nay theo số gói.
      ngayQuyetDinh: o.resultDate,
      duAnId: o.convertedProjectId,
    };
  }

  private async detailView(o: OpportunityRow) {
    const partners = await this.partnerNames([o.inviterId, ...jvPlanOf(o.jvPlan).map((m) => m.doiTacId)]);
    const [submissions, clarifications, guarantees, approvals] = await Promise.all([
      this.prisma.bidSubmission.findMany({ where: { opportunityId: o.id }, orderBy: { submittedAt: 'asc' } }),
      this.prisma.bidClarification.findMany({ where: { opportunityId: o.id }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.guarantee.findMany({ where: { bidOpportunityId: o.id }, include: { bank: { select: { id: true, name: true } } }, orderBy: { issueDate: 'asc' } }),
      this.prisma.approvalRequest.findMany({ where: { docType: 'QUYET_DINH_DU_THAU', docId: o.id }, select: { id: true, round: true, status: true, currentLevel: true }, orderBy: { round: 'desc' }, take: 1 }),
    ]);
    const files = await this.filesOf('BidClarification', clarifications.map((c) => c.id));
    const now = today();
    return {
      ...this.summaryView(o, partners),
      nguonTin: o.source,
      hinhThucLuaChon: o.selectionMethod,
      loaiHopDong: o.contractType,
      ngayPhatHanh: o.issueDate,
      moThauLuc: o.openingAt,
      hieuLucHoSoNgay: o.bidValidityDays,
      baoDamDuThau: o.securityAmount,
      baoDamHieuLucNgay: o.securityValidityDays,
      baoLanhPhaiConHanToi: o.securityAmount ? requiredSecurityUntil(o.submissionDeadline, o.securityValidityDays) : null,
      yeuCau: requirementsOf(o.requirements),
      lienDanh: jvPlanOf(o.jvPlan).map((m) => ({ ...m, tenDoiTac: partners.get(m.doiTacId) ?? null })),
      nguoiPhuTrachId: o.ownerId,
      ghiChuTrinh: o.decisionNote,
      lyDoDong: o.closedReason,
      ketQua: o.status === 'TRUNG' || o.status === 'TRUOT' ? { ngayQuyetDinh: o.resultDate, giaTrung: o.winningPrice, nhomLyDo: o.lossReasonCode, ghiChu: o.resultNote, nhaThauTrung: o.winnerName, giaNhaThauTrung: o.winnerPrice } : null,
      phienDuyet: approvals[0] ?? null,
      baoLanh: guarantees.map((g) => ({ id: g.id, soThu: g.letterNumber, nganHang: g.bank, giaTri: g.amount, ngayPhatHanh: g.issueDate, ngayHetHan: g.expiryDate, trangThai: g.status, conHieuLuc: usesCreditLine(g, now), duAnId: g.projectId })),
      lamRo: clarifications.map((c) => this.clarificationView(c, files.get(c.id) ?? [])),
      hoSoNop: submissions.map((s) => this.submissionView(s)),
      // M32-11: kế hoạch năm (gói thầu dự kiến trúng) — đồng, sau thuế.
      keHoachNam: o.planYear === null ? null : { nam: o.planYear, sanLuong: o.plannedOutputAmount, nghiemThu: o.plannedAcceptanceAmount },
      chuyenDuAn: o.convertedProjectId ? { duAnId: o.convertedProjectId, luc: o.convertedAt, nguoiId: o.convertedById } : null,
    };
  }

  private clarificationView(c: { id: string; date: Date; direction: string; content: string; answer: string | null; answeredAt: Date | null; dueDate: Date | null }, files: { id: string; fileName: string; size: number; sha256: string }[]) {
    return { id: c.id, ngay: c.date, chieu: c.direction, noiDung: c.content, traLoi: c.answer, traLoiLuc: c.answeredAt, han: c.dueDate, tep: files.map((f) => ({ id: f.id, tenTep: f.fileName, kichThuoc: f.size, sha256: f.sha256 })) };
  }

  private submissionView(s: { id: string; submittedAt: Date; bidPrice: bigint; discountAmount: bigint | null; estimateLabel: string | null; estimateId: string | null; receipt: string | null; fileName: string; size: number; sha256: string; createdAt: Date }) {
    return {
      id: s.id,
      nopLuc: s.submittedAt,
      giaDuThau: s.bidPrice,
      giamGia: s.discountAmount,
      giaSauGiam: s.bidPrice - (s.discountAmount ?? 0n),
      phuongAn: s.estimateLabel,
      giaDuThauId: s.estimateId,
      bienNhan: s.receipt,
      tep: { tenTep: s.fileName, kichThuoc: s.size, sha256: s.sha256 },
      luuLuc: s.createdAt,
    };
  }

  private async filesOf(ownerType: string, ids: string[]) {
    const map = new Map<string, { id: string; fileName: string; size: number; sha256: string }[]>();
    if (!ids.length) return map;
    const rows = await this.prisma.capabilityFile.findMany({ where: { ownerType, ownerId: { in: ids } }, orderBy: { createdAt: 'asc' } });
    for (const r of rows) map.set(r.ownerId, [...(map.get(r.ownerId) ?? []), r]);
    return map;
  }

  private async store(file: UploadedBlob) {
    const hash = sha256(file.buffer);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), file.buffer);
    return { sha256: hash, storageKey, fileName: Buffer.from(file.originalname, 'latin1').toString('utf8'), mimeType: file.mimetype || 'application/octet-stream', size: file.size };
  }

  private async readChecked(storageKey: string, hash: string, fileName: string): Promise<Buffer> {
    if (storageKey.includes('..') || storageKey.startsWith('/')) throw new BadRequestException('Đường dẫn tệp không hợp lệ.');
    let content: Buffer;
    try {
      content = await readFile(join(uploadDir(), storageKey));
    } catch {
      throw new NotFoundException(`Không đọc được tệp ${fileName}.`);
    }
    if (sha256(content) !== hash) throw new BadRequestException(`Tệp ${fileName} đã bị thay đổi so với lúc tải lên (mã băm không khớp).`);
    return content;
  }
}
