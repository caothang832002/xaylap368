// M2, PL-01 (docs/41): nhật ký thi công — dữ liệu, API và mẫu trường bắt buộc theo dự án (việc M2-1);
// xác nhận, từ chối, đính chính, sự việc, lũy kế khối lượng (việc M2-2). Lệnh dừng thi công (PL-08): stop-orders.controller.ts.
// Mọi truy vấn đi qua lớp lọc phạm vi dự án dùng chung; nhật ký không chứa đơn giá.
import { ExternalAllowed, BEN_GIAM_SAT } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { AiItemStatus, DiaryConfirmRole, DiaryStatus, IncidentSeverity, IncidentType } from '../generated/prisma/enums.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { pausePermitsForStopOrders } from '../safety/safety-permit-jobs.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { parseChainage } from '../wbs/chainage.js';
import { CONFIRM_ROLE_LABELS, CONFIRM_ROLE_OF_SYSTEM_ROLE, cumulativeRows, DEFAULT_CONFIRM_ROLES, requiresStopOrder, statusAfterDecisions, type ConfirmRole } from './diary-progress.js';
import { confirmedQuantities, contractQuantities, DIARY_DETAIL, diaryWarnings, projectTemplate } from './diary-queries.js';
import { headcountGap, suggestFromTimesheets } from './diary-timesheet.js';
import { shiftConfig } from '../labor/labor.controller.js';
import { legacyCode, resolveShift, shiftCodeOf, shiftLabel, shiftWhere } from '../labor/shift-config.js';
import { DEFAULT_REQUIRED_FIELDS, DIARY_FIELDS, DIARY_TEMPLATE_STATUS, isDiaryField, missingRequiredFields } from './diary-template.js';
import { onDailyCostSourceChanged } from '../output/daily-unit-cost.js';
import { lockEvidence, recordPhotoTrustChecks } from '../attachments/field-evidence.js';

/** Khối lượng, số lượng: chuỗi thập phân (không nhận số thực), không âm, lưu Decimal 4 chữ số lẻ như BOQ. */
const zQuantity = z.string().transform((value, ctx) => {
  const scaled = parseQuantity(value);
  if (scaled === null || scaled < 0n) {
    ctx.addIssue({ code: 'custom', message: 'Khối lượng phải là số không âm, gửi dạng chuỗi (ví dụ "12.5").' });
    return z.NEVER;
  }
  return formatQuantity(scaled);
});

const zChainage = z
  .string()
  .transform((value, ctx) => {
    const metres = parseChainage(value);
    if (metres === null) {
      ctx.addIssue({ code: 'custom', message: 'Lý trình phải có dạng Km1+250.' });
      return z.NEVER;
    }
    return metres;
  })
  .nullable()
  .optional();

const zText = z.string().trim().min(1);
const zOptionalText = z.string().trim().nullable().optional();

/**
 * M2-4, PL-18: dòng do AI đề xuất mang mã lần đề xuất và trạng thái duyệt của người lập. Không có = người lập tự nhập.
 * DE_XUAT (chưa duyệt) chỉ được nằm trong nháp; DA_CHAP_NHAN, DA_SUA là người lập đã quyết định.
 */
const zAiMark = z
  .object({ deXuatId: zUuid, trangThai: z.enum(Object.values(AiItemStatus) as [AiItemStatus, ...AiItemStatus[]]) })
  .nullable()
  .optional();

const WorkLineInput = z.object({
  hangMucId: zUuid.nullable().optional(),
  /** Khóa ổn định của dòng BOQ (lineKey); cần nhật ký gắn hợp đồng. */
  dongBoqKey: zUuid.nullable().optional(),
  viTri: zOptionalText,
  lyTrinhTu: zChainage,
  lyTrinhDen: zChainage,
  moTa: zText,
  khoiLuong: zQuantity.nullable().optional(),
  donVi: zOptionalText,
  ai: zAiMark,
});

const ResourceInput = z.object({
  ten: zText,
  soLuong: zQuantity,
  donVi: zOptionalText,
  /** Đơn vị thi công: để trống = 368; có = thầu phụ trong danh mục đối tác. */
  donViThiCongId: zUuid.nullable().optional(),
});

const MaterialInput = z.object({ ten: zText, soLuong: zQuantity, donVi: zOptionalText, lo: zOptionalText });

/** Sự việc trong ngày. Sự việc an toàn mức nặng sinh lệnh dừng thi công khi gửi nhật ký (PL-08). */
const IncidentInput = z.object({
  loai: z.enum(Object.values(IncidentType) as [IncidentType, ...IncidentType[]]),
  mucDo: z.enum(Object.values(IncidentSeverity) as [IncidentSeverity, ...IncidentSeverity[]]),
  moTa: zText,
  nguoiLienQuan: zOptionalText,
  hangMucId: zUuid.nullable().optional(),
  ai: zAiMark,
});

const contentFields = {
  hopDongId: zUuid.nullable().optional(),
  thoiTiet: z.object({ sang: zOptionalText, chieu: zOptionalText, dem: zOptionalText }).optional(),
  ghiChu: zOptionalText,
  congViec: z.array(WorkLineInput).max(500).default([]),
  nhanLuc: z.array(ResourceInput).max(200).default([]),
  thietBi: z.array(ResourceInput).max(200).default([]),
  vatTu: z.array(MaterialInput).max(200).default([]),
  suViec: z.array(IncidentInput).max(100).default([]),
};

const CreateInput = z.object({
  /** Khóa đồng bộ do máy khách sinh (ví dụ UUID); gửi lại cùng khóa không tạo nhật ký mới. */
  khoaDongBo: z.string().min(8).max(100),
  ngay: zDate,
  /** GL-2: mã ca của danh mục cấu hình `caLamViec` (CA_1, CA_2, CA_3…) hoặc giá trị cũ CA_NGAY / CA_DEM. */
  ca: z.string().trim().min(1, 'Cần chọn ca.').max(20),
  ...contentFields,
});
const UpdateInput = z.object(contentFields);
type Content = z.infer<typeof UpdateInput>;
const CorrectionInput = z.object({ khoaDongBo: z.string().min(8).max(100), lyDo: z.string().trim().min(1, 'Cần ghi lý do đính chính.'), ...contentFields });
const ConfirmInput = z.object({ yKien: zOptionalText });
const RejectInput = z.object({ yKien: z.string().trim().min(1, 'Từ chối thì cần ghi ý kiến để người lập sửa.') });

const TemplateInput = z.object({
  truongBatBuoc: z.array(z.string().refine(isDiaryField, 'Trường không có trong danh sách trường của nhật ký.')),
  canCu: zOptionalText,
  /** Các vai trò phải xác nhận thì nhật ký mới thành đã xác nhận; bỏ trống = giữ như đang có. */
  vaiTroXacNhan: z.array(z.enum(Object.values(DiaryConfirmRole) as [DiaryConfirmRole, ...DiaryConfirmRole[]])).min(1).optional(),
});

const DETAIL = DIARY_DETAIL;
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng ngày 00:00 UTC để so với cột DATE. */
function todayVietnam(): Date {
  return new Date(`${new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}

@Controller()
export class DiaryController {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------ Mẫu trường bắt buộc (PL-01)

  @Get('du-an/:projectId/nhat-ky/mau')
  async getTemplate(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const template = await scoped.siteDiaryTemplate.findUnique({ where: { projectId } });
    return this.templateView(template);
  }

  @Put('du-an/:projectId/nhat-ky/mau')
  async putTemplate(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_MAU_SUA', projectId);
    const input = parseInput(TemplateInput, body);
    const requiredFields = [...new Set(input.truongBatBuoc)];
    return scoped.$transaction(async (tx) => {
      const before = await tx.siteDiaryTemplate.findUnique({ where: { projectId } });
      const data = {
        requiredFields,
        basis: input.canCu ?? null,
        updatedById: me.userId,
        ...(input.vaiTroXacNhan ? { requiredConfirmRoles: [...new Set(input.vaiTroXacNhan)] } : {}),
      };
      const after = before
        ? await tx.siteDiaryTemplate.update({ where: { projectId }, data })
        : await tx.siteDiaryTemplate.create({ data: { ...data, projectId } });
      await writeAudit(tx, { entityType: 'SiteDiaryTemplate', entityId: after.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before, after });
      return this.templateView(after);
    });
  }

  // ------------------------------------------------------------ Nhật ký ngày

  /** Nháp chỉ người lập thấy; nhật ký đã gửi thì mọi người trong phạm vi dự án thấy. */
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('du-an/:projectId/nhat-ky')
  async list(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('tuNgay') from?: string,
    @Query('denNgay') to?: string,
    @Query('trangThai') status?: string,
    @Query('cuaToi') mine?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    const range = parseInput(z.object({ tuNgay: zDate.optional(), denNgay: zDate.optional() }), { tuNgay: from || undefined, denNgay: to || undefined });
    const statusFilter = status && (Object.values(DiaryStatus) as string[]).includes(status) ? (status as DiaryStatus) : null;
    const rows = await scoped.siteDiary.findMany({
      where: {
        projectId,
        ...(range.tuNgay || range.denNgay ? { date: { gte: range.tuNgay, lte: range.denNgay } } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(mine === 'true' ? { authorId: me.userId } : { OR: [{ authorId: me.userId }, { status: { not: 'NHAP' } }] }),
      },
      include: { _count: { select: { workLines: true, resources: true, materials: true } } },
      orderBy: [{ date: 'desc' }, { shift: 'asc' }, { createdAt: 'asc' }],
    });
    const authors = await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.authorId))] } }, select: { id: true, fullName: true } });
    const nameOf = new Map(authors.map((a) => [a.id, a.fullName]));
    return rows.map(({ _count, ...r }) => ({ ...r, nguoiLap: nameOf.get(r.authorId) ?? null, soDong: { congViec: _count.workLines, nhanLucThietBi: _count.resources, vatTu: _count.materials } }));
  }

  /**
   * M13-9 (docs/49 mục 4.8; kiểm thử 13): nút "Lấy từ chấm công" — gợi ý nhân lực, thiết bị từ thẻ chấm công ĐÃ DUYỆT còn hiệu lực
   * cùng dự án, ngày, ca. Người lập nhật ký sửa được; không bắt buộc.
   */
  @Get('du-an/:projectId/nhat-ky/tu-cham-cong')
  async fromTimesheets(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string, @Query('ca') ca?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(z.object({ ngay: zDate, ca: z.string().trim().min(1, 'Cần chọn ca.').max(20) }), { ngay, ca });
    const config = await shiftConfig(this.prisma);
    const code = input.ca === 'CA_NGAY' || input.ca === 'CA_DEM' ? legacyCode(config, input.ca) : input.ca;
    if (!config.danhSach.some((s) => s.ma === code)) throw new BadRequestException(`Ca "${input.ca}" không có trong danh mục ca làm việc.`);
    return suggestFromTimesheets(scoped, projectId, input.ngay, code, config);
  }

  @Post('du-an/:projectId/nhat-ky')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(CreateInput, body);

    // Gửi lại cùng khóa đồng bộ (máy khách gửi lại sau khi mất mạng): trả nhật ký đã có, không tạo bản mới.
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;

    if (input.ngay > todayVietnam()) throw new BadRequestException('Không lập nhật ký cho ngày chưa đến.');
    const shifts = await shiftConfig(this.prisma);
    const ca = resolveShift(shifts, input.ca);
    const duplicate = await scoped.siteDiary.findFirst({ where: { projectId, date: input.ngay, ...shiftWhere(shifts, ca.shiftCode), authorId: me.userId }, select: { id: true } });
    if (duplicate) {
      // Lần gửi lại đến ngay sau khi lần đầu vừa ghi xong: vẫn là cùng khóa đồng bộ, trả bản đã có.
      const justCreated = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (justCreated) return justCreated;
      throw new ConflictException({ message: 'Bạn đã có nhật ký cho ngày và ca này. Hãy mở nhật ký đã có để sửa.', nhatKyDaCoId: duplicate.id });
    }
    const children = await this.childrenData(scoped, me, projectId, input);
    try {
      return await scoped.$transaction(async (tx) => {
        const diary = await tx.siteDiary.create({
          data: { projectId, date: input.ngay, shift: ca.shift, shiftCode: ca.shiftCode, authorId: me.userId, syncKey: input.khoaDongBo, ...this.headerData(input), ...children },
          include: DETAIL,
        });
        await writeAudit(tx, { entityType: 'SiteDiary', entityId: diary.id, action: 'TAO', projectId, userId: me.userId, after: diary });
        return { ...diary, daCo: false };
      });
    } catch (error) {
      // Hai lần gửi cùng khóa đến gần như đồng thời: lần sau vấp khóa duy nhất, trả bản của lần trước.
      const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
      if (again) return again;
      throw error;
    }
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('nhat-ky/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const diary = await this.diaryOr404(scoped, me, id);
    const template = await projectTemplate(scoped, diary.projectId);
    const author = await this.prisma.user.findUnique({ where: { id: diary.authorId }, select: { fullName: true } });
    // Bản đính chính của nhật ký này (nếu có): bản cũ vẫn giữ nguyên, chỉ thêm đường dẫn sang bản mới.
    const corrections = await scoped.siteDiary.findMany({ where: { correctsDiaryId: id, status: { not: 'NHAP' } }, select: { id: true, status: true, correctionReason: true } });
    const confirmedRoles = new Set(diary.confirmations.filter((c) => c.round === diary.round && c.decision === 'XAC_NHAN').map((c) => c.role));
    return {
      ...diary,
      nguoiLap: author?.fullName ?? null,
      tenCa: shiftLabel(await shiftConfig(this.prisma), diary),
      thieuTruongBatBuoc: missingRequiredFields(template.requiredFields, diary),
      conThieuXacNhan: diary.status === 'CHO_XAC_NHAN' ? template.confirmRoles.filter((r) => !confirmedRoles.has(r)) : [],
      dinhChinhBoi: corrections,
      // M2-4, PL-18: số dòng AI đề xuất còn chờ người lập duyệt (còn thì chưa gửi xác nhận được).
      aiChoDuyet: [...diary.workLines, ...diary.incidents].filter((x) => x.aiStatus === 'DE_XUAT').length,
      canhBao: await diaryWarnings(scoped, diary),
      // M13-9 (docs/49 mục 4.8): lệch số người với thẻ chấm công đã duyệt — chỉ hiện, không chặn. Chỉ trả số đếm của chính dự án của
      // nhật ký (người xem đã thấy nhật ký), nên đọc bằng client hệ thống để bên giám sát cũng thấy khi xác nhận.
      chamCong: await headcountGap(this.prisma, diary, await shiftConfig(this.prisma)),
    };
  }

  /** Sửa nháp: chỉ người lập, khi còn NHAP hoặc bị TU_CHOI (sửa xong trở lại NHAP, gửi lại). Thay toàn bộ nội dung. */
  @Put('nhat-ky/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    const input = parseInput(UpdateInput, body);
    const children = await this.childrenData(scoped, me, before.projectId, input);
    return scoped.$transaction(async (tx) => {
      await tx.siteDiaryWorkLine.deleteMany({ where: { diaryId: id } });
      await tx.siteDiaryResource.deleteMany({ where: { diaryId: id } });
      await tx.siteDiaryMaterial.deleteMany({ where: { diaryId: id } });
      await tx.siteDiaryIncident.deleteMany({ where: { diaryId: id } });
      const after = await tx.siteDiary.update({ where: { id }, data: { status: 'NHAP', ...this.headerData(input), ...children }, include: DETAIL });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after });
      return after;
    });
  }

  @Delete('nhat-ky/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    // Nhật ký đã từng gửi thì có lịch sử xác nhận, từ chối: không xóa.
    if (before.status !== 'NHAP' || before.round > 0) throw new ConflictException('Nhật ký đã gửi xác nhận nên không xóa được.');
    return scoped.$transaction(async (tx) => {
      await tx.siteDiary.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'XOA_NHAP', projectId: before.projectId, userId: me.userId, before });
      return { daXoa: true };
    });
  }

  /** PL-01: gửi xác nhận. Thiếu trường bắt buộc theo mẫu của dự án thì không gửi được. Cảnh báo lũy kế không chặn. */
  @Post('nhat-ky/:id/gui-xac-nhan')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.ownEditable(scoped, me, id);
    const template = await projectTemplate(scoped, before.projectId);
    this.assertComplete(template.requiredFields, before);
    this.assertAiReviewed(before);
    const result = await scoped.$transaction(async (tx) => {
      const after = await tx.siteDiary.update({ where: { id }, data: { status: 'CHO_XAC_NHAN', submittedAt: new Date(), round: { increment: 1 } }, include: DETAIL });
      await this.recordAiReview(tx, after, me);
      const lenhDungMoi = await this.issueStopOrders(tx, after, me);
      // M22-6 (PL-16, chỉ cảnh báo): độ tin cậy ảnh của nhật ký ghi vào kết quả kiểm tra pháp lý khi gửi xác nhận.
      await recordPhotoTrustChecks(tx, { projectId: before.projectId, entityType: 'SiteDiary', entityId: id }, me.userId);
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'GUI_XAC_NHAN', projectId: before.projectId, userId: me.userId, before: { status: before.status }, after: { status: after.status, round: after.round } });
      return { ...after, lenhDungMoi };
    });
    return { ...result, canhBao: await diaryWarnings(scoped, result) };
  }

  // ------------------------------------------------------------ Xác nhận, từ chối (việc M2-2)

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('nhat-ky/:id/xac-nhan')
  confirm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'XAC_NHAN', parseInput(ConfirmInput, body ?? {}).yKien ?? null);
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('nhat-ky/:id/tu-choi')
  reject(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'TU_CHOI', parseInput(RejectInput, body).yKien);
  }

  private async decide(me: UserContext, id: string, decision: 'XAC_NHAN' | 'TU_CHOI', comment: string | null) {
    const scoped = this.prisma.forUser(me);
    const diary = await this.diaryOr404(scoped, me, id);
    requirePermission(me, 'NHAT_KY_XAC_NHAN', diary.projectId);
    // IAM-02: người lập không tự xác nhận nhật ký của mình.
    if (diary.authorId === me.userId) throw new ForbiddenException('Người lập không được tự xác nhận nhật ký của mình (IAM-02).');
    if (diary.status !== 'CHO_XAC_NHAN') throw new ConflictException('Nhật ký không ở trạng thái chờ xác nhận.');
    // PL-18 (phòng xa): nội dung AI đề xuất chưa được người lập duyệt thì không vào nhật ký đã xác nhận.
    if (decision === 'XAC_NHAN') this.assertAiReviewed(diary);
    const role = me.roles
      .filter((r) => r.projectId === null || r.projectId === diary.projectId)
      .map((r) => CONFIRM_ROLE_OF_SYSTEM_ROLE[r.role])
      .find((r): r is ConfirmRole => Boolean(r));
    if (!role) throw new ForbiddenException('Vai trò của bạn không thuộc diện xác nhận nhật ký thi công.');
    const current = diary.confirmations.filter((c) => c.round === diary.round);
    if (current.some((c) => c.role === role)) throw new ConflictException(`Lần gửi này đã có ý kiến của ${CONFIRM_ROLE_LABELS[role]}.`);
    const template = await projectTemplate(scoped, diary.projectId);
    const status = statusAfterDecisions(template.confirmRoles, [...current, { role, decision }]);
    const after = await scoped.$transaction(async (tx) => {
      await tx.siteDiaryConfirmation.create({ data: { projectId: diary.projectId, diaryId: id, round: diary.round, userId: me.userId, role, decision, comment } });
      const updated = await tx.siteDiary.update({ where: { id }, data: { status, confirmedAt: status === 'DA_XAC_NHAN' ? new Date() : null }, include: DETAIL });
      // M22-6: nhật ký đã xác nhận → khóa chứng cứ ảnh, tệp của nhật ký.
      if (status === 'DA_XAC_NHAN') await lockEvidence(tx, 'SiteDiary', id);
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: decision, projectId: diary.projectId, userId: me.userId, before: { status: diary.status }, after: { status, vaiTro: role, yKien: comment } });
      return updated;
    });
    // M21-5 (docs/54 mục 4.4): nhật ký được xác nhận (kể cả bản đính chính — thay bản cũ) → tính lại giá thành ngày của các ngày liên quan.
    if (status === 'DA_XAC_NHAN') {
      const replaced = after.correctsDiaryId ? await this.prisma.siteDiary.findUnique({ where: { id: after.correctsDiaryId }, select: { date: true } }) : null;
      await onDailyCostSourceChanged(this.prisma, diary.projectId, [after.date, replaced?.date]);
    }
    return { ...after, canhBao: await diaryWarnings(scoped, after) };
  }

  // ------------------------------------------------------------ Đính chính (việc M2-2)

  /**
   * Đính chính nhật ký ĐÃ XÁC NHẬN: không sửa đè. Tạo nhật ký mới trỏ về bản cũ, có lý do, ở trạng thái chờ xác nhận
   * (phải xác nhận lại). Bản cũ giữ nguyên; khi bản mới được xác nhận thì lũy kế tính theo bản mới.
   */
  @Post('nhat-ky/:id/dinh-chinh')
  async correct(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const original = await this.diaryOr404(scoped, me, id);
    requirePermission(me, 'NHAT_KY_LAP', original.projectId);
    if (original.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được đính chính nhật ký của mình.');
    const input = parseInput(CorrectionInput, body);
    const resent = await this.findBySyncKey(scoped, me, original.projectId, input.khoaDongBo);
    if (resent) return resent;
    if (original.status !== 'DA_XAC_NHAN') throw new ConflictException('Chỉ đính chính nhật ký đã xác nhận. Nhật ký chưa xác nhận thì sửa trực tiếp.');
    const existing = await scoped.siteDiary.findFirst({ where: { correctsDiaryId: id }, select: { id: true } });
    if (existing) throw new ConflictException({ message: 'Nhật ký này đã có bản đính chính. Hãy sửa hoặc đính chính bản mới nhất.', banDinhChinhId: existing.id });
    const template = await projectTemplate(scoped, original.projectId);
    const children = await this.childrenData(scoped, me, original.projectId, input);
    const result = await scoped.$transaction(async (tx) => {
      const created = await tx.siteDiary.create({
        data: {
          projectId: original.projectId, date: original.date, shift: original.shift, shiftCode: shiftCodeOf(await shiftConfig(this.prisma), original), authorId: me.userId, syncKey: input.khoaDongBo,
          correctsDiaryId: id, correctionReason: input.lyDo, status: 'CHO_XAC_NHAN', submittedAt: new Date(), round: 1,
          ...this.headerData(input), ...children,
        },
        include: DETAIL,
      });
      this.assertComplete(template.requiredFields, created);
      this.assertAiReviewed(created);
      await this.recordAiReview(tx, created, me);
      const lenhDungMoi = await this.issueStopOrders(tx, created, me);
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: created.id, action: 'DINH_CHINH', projectId: original.projectId, userId: me.userId, before: original, after: created });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: id, action: 'CO_BAN_DINH_CHINH', projectId: original.projectId, userId: me.userId, after: { banDinhChinhId: created.id, lyDo: input.lyDo } });
      return { ...created, lenhDungMoi, daCo: false };
    });
    return { ...result, canhBao: await diaryWarnings(scoped, result) };
  }

  // ------------------------------------------------------------ Lũy kế khối lượng (việc M2-2)

  /** Lũy kế khối lượng theo dòng BOQ từ nhật ký đã xác nhận, so với khối lượng hợp đồng hiệu lực tại ngày tra. Không có đơn giá. */
  @Get('hop-dong/:id/nhat-ky/luy-ke')
  async cumulative(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('denNgay') until?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    const at = until ? parseInput(zDate, until) : today();
    const quantities = await contractQuantities(scoped, contract.id, at);
    const done = await confirmedQuantities(scoped, contract.id, at);
    const info = new Map(quantities.lines.map((l) => [l.lineKey, l]));
    const rows = cumulativeRows(quantities.lines, done).map((r) => ({
      lineKey: r.lineKey,
      maHieu: info.get(r.lineKey)?.code ?? null,
      noiDung: info.get(r.lineKey)?.description ?? '',
      donVi: info.get(r.lineKey)?.unit ?? null,
      khoiLuongHopDong: formatQuantity(r.contractQuantity),
      luyKe: formatQuantity(r.cumulative),
      conLai: formatQuantity(r.remaining),
      vuot: r.over,
    }));
    return {
      denNgay: at,
      phienBan: quantities.version ? { id: quantities.version.id, seq: quantities.version.seq, number: quantities.version.number } : null,
      dong: rows,
      // Vượt khối lượng hợp đồng chỉ là cảnh báo (có thể là phát sinh), không chặn.
      canhBao: rows.filter((r) => r.vuot).map((r) => `Dòng BOQ "${r.noiDung}": lũy kế ${r.luyKe} vượt khối lượng hợp đồng ${r.khoiLuongHopDong}.`),
    };
  }

  // ------------------------------------------------------------ Hàm dùng chung

  private templateView(template: { requiredFields: string[]; basis: string | null; requiredConfirmRoles: ConfirmRole[] } | null) {
    return {
      truongBatBuoc: template ? template.requiredFields.filter(isDiaryField) : [...DEFAULT_REQUIRED_FIELDS],
      vaiTroXacNhan: template?.requiredConfirmRoles.length ? template.requiredConfirmRoles : [...DEFAULT_CONFIRM_ROLES],
      laMacDinh: !template,
      canCu: template?.basis ?? null,
      // Bộ mặc định chưa đối chiếu văn bản gốc; không khẳng định là đúng mẫu nhà nước.
      trangThaiDoiChieu: DIARY_TEMPLATE_STATUS,
      cacTruong: Object.entries(DIARY_FIELDS).map(([ma, ten]) => ({ ma, ten })),
    };
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string): Promise<void> {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /** Nhật ký trong phạm vi dự án của người dùng; nháp của người khác coi như không có. */
  private async diaryOr404(scoped: ScopedPrisma, me: UserContext, id: string) {
    const diary = zUuid.safeParse(id).success ? await scoped.siteDiary.findUnique({ where: { id }, include: DETAIL }) : null;
    if (!diary || (diary.status === 'NHAP' && diary.authorId !== me.userId)) throw new NotFoundException('Không tìm thấy nhật ký.');
    return diary;
  }

  /** Nhật ký của chính mình còn sửa được: nháp, hoặc bị từ chối (sửa rồi gửi lại). */
  private async ownEditable(scoped: ScopedPrisma, me: UserContext, id: string) {
    const diary = await this.diaryOr404(scoped, me, id);
    requirePermission(me, 'NHAT_KY_LAP', diary.projectId);
    if (diary.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được sửa nhật ký của mình.');
    if (diary.status === 'DA_XAC_NHAN') throw new ConflictException('Nhật ký đã xác nhận không sửa đè được. Hãy lập bản đính chính.');
    if (diary.status === 'CHO_XAC_NHAN') throw new ConflictException('Nhật ký đã gửi xác nhận nên không sửa đè được.');
    return diary;
  }

  private assertComplete(requiredFields: readonly string[], diary: Parameters<typeof missingRequiredFields>[1]): void {
    const missing = missingRequiredFields(requiredFields, diary);
    if (missing.length) {
      throw new BadRequestException({ message: 'Nhật ký còn thiếu trường bắt buộc theo mẫu của dự án (PL-01), chưa gửi xác nhận được.', chiTiet: missing });
    }
  }

  /**
   * PL-18 (TC-PL-015): nội dung AI đề xuất chưa được người lập chấp nhận hoặc sửa thì không được vào nhật ký gửi xác nhận.
   * Người lập phải quyết định từng dòng (chấp nhận, sửa hoặc bỏ) khi còn là nháp.
   */
  private assertAiReviewed(diary: { workLines: { description: string; aiStatus: AiItemStatus | null }[]; incidents: { description: string; aiStatus: AiItemStatus | null }[] }): void {
    const pending = [...diary.workLines.map((l) => ({ ...l, kind: 'Công việc' })), ...diary.incidents.map((e) => ({ ...e, kind: 'Sự việc' }))].filter((x) => x.aiStatus === 'DE_XUAT');
    if (pending.length) {
      throw new BadRequestException({
        message: 'Nhật ký còn nội dung AI đề xuất chưa được người lập chấp nhận hoặc sửa (PL-18), chưa gửi xác nhận được.',
        chiTiet: pending.map((x) => `${x.kind} "${x.description}" còn nhãn AI đề xuất.`),
      });
    }
  }

  /**
   * M2-4: lưu vết bản NGƯỜI DUYỆT bên cạnh bản AI đề xuất. Ghi lúc gửi xác nhận: với mỗi lần đề xuất có dòng còn nằm trong
   * nhật ký, ghi các dòng người lập giữ lại (chấp nhận nguyên văn hay đã sửa, nội dung cuối cùng). Dòng AI đề xuất mà
   * người lập bỏ thì không có trong bản người duyệt. Bản AI đề xuất (output) không bị đụng tới.
   */
  private async recordAiReview(
    tx: Tx,
    diary: {
      id: string;
      projectId: string;
      workLines: { aiProposalId: string | null; aiStatus: AiItemStatus | null; description: string; quantity: unknown; unit: string | null; boqLineKey: string | null; wbsNodeId: string | null }[];
      incidents: { aiProposalId: string | null; aiStatus: AiItemStatus | null; type: string; severity: string; description: string; wbsNodeId: string | null }[];
    },
    me: UserContext,
  ): Promise<void> {
    const ids = [...new Set([...diary.workLines, ...diary.incidents].map((x) => x.aiProposalId).filter((v): v is string => Boolean(v)))];
    for (const proposalId of ids) {
      const reviewed = {
        congViec: diary.workLines
          .filter((l) => l.aiProposalId === proposalId)
          .map((l) => ({ quyetDinh: l.aiStatus, moTa: l.description, khoiLuong: l.quantity === null ? null : String(l.quantity), donVi: l.unit, dongBoqKey: l.boqLineKey, hangMucId: l.wbsNodeId })),
        suViec: diary.incidents.filter((e) => e.aiProposalId === proposalId).map((e) => ({ quyetDinh: e.aiStatus, loai: e.type, mucDo: e.severity, moTa: e.description, hangMucId: e.wbsNodeId })),
      };
      await tx.aiProposal.update({ where: { id: proposalId }, data: { diaryId: diary.id, reviewed, reviewedById: me.userId, reviewedAt: new Date() } });
      await writeAudit(tx, { entityType: 'AiProposal', entityId: proposalId, action: 'NGUOI_LAP_DUYET', projectId: diary.projectId, userId: me.userId, after: { nhatKyId: diary.id, ...reviewed } });
    }
  }

  /**
   * PL-08: sự việc an toàn mức nặng trong nhật ký vừa gửi tạo lệnh dừng thi công cho hạng mục của sự việc
   * (không gắn hạng mục = toàn dự án). Đã có lệnh đang dừng từ chính nhật ký này (hoặc bản nó đính chính) thì không tạo thêm.
   */
  private async issueStopOrders(tx: Tx, diary: { id: string; projectId: string; date: Date; correctsDiaryId: string | null; incidents: { type: string; severity: string; description: string; wbsNodeId: string | null }[] }, me: UserContext) {
    const created = [];
    const sources = [diary.id, ...(diary.correctsDiaryId ? [diary.correctsDiaryId] : [])];
    const handled = new Set<string | null>();
    for (const incident of diary.incidents.filter(requiresStopOrder)) {
      if (handled.has(incident.wbsNodeId)) continue;
      handled.add(incident.wbsNodeId);
      const existing = await tx.stopWorkOrder.findFirst({ where: { projectId: diary.projectId, wbsNodeId: incident.wbsNodeId, status: 'DANG_DUNG', diaryId: { in: sources } }, select: { id: true } });
      if (existing) continue;
      const order = await tx.stopWorkOrder.create({
        data: {
          projectId: diary.projectId,
          wbsNodeId: incident.wbsNodeId,
          diaryId: diary.id,
          reason: `Sự việc an toàn mức nặng ngày ${diary.date.toISOString().slice(0, 10)}: ${incident.description}`,
          issuedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'StopWorkOrder', entityId: order.id, action: 'TAO_TU_NHAT_KY', projectId: diary.projectId, userId: me.userId, after: order });
      created.push(order);
    }
    // M23-3b (docs/56 mục 4.3, PL-08): lệnh dừng mới phủ hạng mục → giấy phép làm việc đang cấp chuyển TAM_DUNG.
    if (created.length) await pausePermitsForStopOrders(tx, diary.projectId, me.userId);
    return created;
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    // Tra không qua lớp lọc để phát hiện khóa trùng của người khác, nhưng chỉ trả nội dung khi đúng người lập.
    const existing = await this.prisma.siteDiary.findUnique({ where: { syncKey }, select: { id: true, authorId: true, projectId: true } });
    if (!existing) return null;
    if (existing.authorId !== me.userId || existing.projectId !== projectId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một nhật ký khác.');
    const diary = await scoped.siteDiary.findUniqueOrThrow({ where: { id: existing.id }, include: DETAIL });
    return { ...diary, daCo: true };
  }

  private headerData(input: Content) {
    return {
      contractId: input.hopDongId ?? null,
      weatherMorning: input.thoiTiet?.sang || null,
      weatherAfternoon: input.thoiTiet?.chieu || null,
      weatherNight: input.thoiTiet?.dem || null,
      generalNote: input.ghiChu || null,
    };
  }

  /** Kiểm tra các tham chiếu (hợp đồng, hạng mục, dòng BOQ, đơn vị thi công) rồi dựng dữ liệu các dòng con. */
  private async childrenData(scoped: ScopedPrisma, me: UserContext, projectId: string, input: Content) {
    // M2-4: dòng mang dấu AI phải trỏ về lần đề xuất của chính người lập trong dự án này.
    const proposalIds = [...new Set([...input.congViec, ...input.suViec].map((l) => l.ai?.deXuatId).filter((v): v is string => Boolean(v)))];
    if (proposalIds.length) {
      const found = await scoped.aiProposal.count({ where: { id: { in: proposalIds }, projectId, requestedById: me.userId } });
      if (found !== proposalIds.length) throw new BadRequestException('Có dòng gắn với lần AI đề xuất không phải của bạn hoặc không thuộc dự án này.');
    }
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
      if (!contract || contract.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    }
    const wbsIds = [...new Set([...input.congViec, ...input.suViec].map((l) => l.hangMucId).filter((v): v is string => Boolean(v)))];
    if (wbsIds.length) {
      const found = await scoped.wbsNode.count({ where: { projectId, id: { in: wbsIds } } });
      if (found !== wbsIds.length) throw new BadRequestException('Có hạng mục không thuộc dự án này.');
    }
    const lineKeys = [...new Set(input.congViec.map((l) => l.dongBoqKey).filter((v): v is string => Boolean(v)))];
    if (lineKeys.length) {
      if (!input.hopDongId) throw new BadRequestException('Chọn dòng BOQ thì nhật ký phải gắn hợp đồng.');
      const found = await scoped.boqLine.findMany({ where: { contractId: input.hopDongId, lineKey: { in: lineKeys } }, select: { lineKey: true }, distinct: ['lineKey'] });
      if (found.length !== lineKeys.length) throw new BadRequestException('Có dòng BOQ không thuộc hợp đồng của nhật ký.');
    }
    const partnerIds = [...new Set([...input.nhanLuc, ...input.thietBi].map((r) => r.donViThiCongId).filter((v): v is string => Boolean(v)))];
    if (partnerIds.length) {
      const found = await this.prisma.partner.count({ where: { id: { in: partnerIds }, mergedIntoId: null } });
      if (found !== partnerIds.length) throw new BadRequestException('Có đơn vị thi công không có trong danh mục đối tác.');
    }
    for (const l of input.congViec) {
      if (l.lyTrinhTu != null && l.lyTrinhDen != null && l.lyTrinhDen < l.lyTrinhTu) throw new BadRequestException('Lý trình đến phải sau lý trình từ.');
    }
    const resource = (kind: 'NHAN_LUC' | 'THIET_BI') => (r: z.infer<typeof ResourceInput>, i: number) => ({
      projectId, kind, name: r.ten, quantity: r.soLuong, unit: r.donVi || null, partnerId: r.donViThiCongId ?? null, sortOrder: i,
    });
    return {
      workLines: {
        create: input.congViec.map((l, i) => ({
          projectId,
          wbsNodeId: l.hangMucId ?? null,
          boqLineKey: l.dongBoqKey ?? null,
          location: l.viTri || null,
          chainageFromM: l.lyTrinhTu ?? null,
          chainageToM: l.lyTrinhDen ?? null,
          description: l.moTa,
          quantity: l.khoiLuong ?? null,
          unit: l.donVi || null,
          aiProposalId: l.ai?.deXuatId ?? null,
          aiStatus: l.ai?.trangThai ?? null,
          sortOrder: i,
        })),
      },
      resources: { create: [...input.nhanLuc.map(resource('NHAN_LUC')), ...input.thietBi.map(resource('THIET_BI'))] },
      materials: { create: input.vatTu.map((m, i) => ({ projectId, name: m.ten, quantity: m.soLuong, unit: m.donVi || null, lotNumber: m.lo || null, sortOrder: i })) },
      incidents: {
        create: input.suViec.map((e, i) => ({ projectId, type: e.loai, severity: e.mucDo, description: e.moTa, peopleInvolved: e.nguoiLienQuan || null, wbsNodeId: e.hangMucId ?? null, aiProposalId: e.ai?.deXuatId ?? null, aiStatus: e.ai?.trangThai ?? null, sortOrder: i })),
      },
    };
  }
}
