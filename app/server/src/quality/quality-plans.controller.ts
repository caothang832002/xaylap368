// M31-1 (docs/64 mục 3.1, 4.1, 5; kiểm thử M31 số 1): kế hoạch kiểm tra – thử nghiệm — API.
// - Loại thí nghiệm, mẫu kế hoạch: cấu hình toàn công ty, quyền CHAT_LUONG_MAU (ở bất kỳ dự án nào — giám đốc dự án được lập mẫu
//   dùng chung theo bảng quyền docs/64 mục 5). Mẫu có phiên bản NHAP → HIEU_LUC → NGUNG như mẫu danh mục kiểm M23: sửa mẫu đang hiệu
//   lực = phiên bản mới; mục kế hoạch đã áp giữ đúng dòng của phiên bản cũ (templateLineId, templateVersion) và bản chép nội dung.
// - Tham chiếu tiêu chuẩn chỉ là chữ do người nhập, trạng thái đối chiếu luôn CHUA-DOI-CHIEU; phần mềm không nạp số hiệu tiêu chuẩn.
// - Kế hoạch dự án: lập, áp mẫu cho một hoặc nhiều hạng mục (sinh mục = dòng mẫu × hạng mục), thêm, sửa, xóa mục. Mọi lần sửa ghi
//   AuditLog.
// - M31-1b: trình duyệt M14 loại KE_HOACH_CHAT_LUONG (NHAP → CHO_DUYET → HIEU_LUC; trả lại, rút trình về NHAP; người lập, người trình
//   không tự duyệt — IAM-02). Kế hoạch HIEU_LUC sửa được, ghi AuditLog; cấu hình chatLuong.duyetLaiKhiSua bật (mặc định tắt) thì lần sửa
//   đưa kế hoạch về NHAP để trình lại. Kế hoạch CHO_DUYET không sửa được.
// - M31-1b: chấp thuận điểm dừng (QualityHoldRelease) — tài khoản ngoài tư vấn giám sát của dự án tự ghi, hoặc người có
//   CHAT_LUONG_KE_HOACH ghi nhận hộ kèm tên người của tư vấn giám sát và tệp bằng chứng (đính vào mục kế hoạch). Chỉ thêm, không sửa.
// - M31-1b: đánh dấu đã đối chiếu tham chiếu tiêu chuẩn của dòng mẫu khi gắn văn bản gốc kho M28 (người có CHAT_LUONG_MAU). Đây là
//   thao tác của người, phần mềm không tự đối chiếu.
// - M31-1b: cấu hình chatLuong (src/quality/quality-config.ts).
// - Số lần yêu cầu – đã làm – còn thiếu (PL-77, CANH_BAO, CHUA-DOI-CHIEU): phép đếm, không kết luận hồ sơ đủ hay không. Khối lượng đã thi
//   công lấy từ nhật ký ĐÃ XÁC NHẬN (bỏ bản đã bị đính chính), không có thì theo nghiệm thu đã ký. Đã làm: biên bản nghiệm thu đã ký
//   (mục nghiệm thu); M31-2: phiếu kiểm tra chất lượng đạt, mẫu thí nghiệm có kết luận (theo mục kế hoạch).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { requireQualityRead, requireQualityReadSomewhere } from './quality-access.js';
import { ExternalAllowed } from '../access/external-access.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { QualityHoldRelease, QualityPlan, QualityPlanItem, QualityPlanTemplate, QualityPlanTemplateLine, QualityTestType } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { DEFAULT_QUALITY_CONFIG, holdLocationKey, QUALITY_SETTING_KEY, qualityConfig, QualityConfigInput } from './quality-config.js';
import {
  builtQuantity, designCount, frequencyProblem, missingCount, qty, QUALITY_CHECK_KINDS, QUALITY_FREQUENCIES, QUALITY_PERFORMERS, QUALITY_POINT_TYPES, qtyText,
  requiredCount, sameUnit, STANDARD_NOT_VERIFIED, type QualityFrequencyCode,
} from './quality-plan-calc.js';

/** M31-1b: trạng thái dòng mẫu đã được người có quyền gắn văn bản gốc và đánh dấu đã đối chiếu. */
export const STANDARD_VERIFIED = 'DA-DOI-CHIEU';

// M31-1b: tệp bằng chứng chấp thuận điểm dừng đính vào mục kế hoạch (người ghi nhận hộ có CHAT_LUONG_KE_HOACH).
registerAttachable('QualityPlanItem', 'CHAT_LUONG_KE_HOACH', async (s, id) => (await s.qualityPlanItem.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zQty = z.string().trim().regex(/^\d{1,15}(\.\d{1,4})?$/, 'Khối lượng phải có dạng 123 hoặc 123.4567 (tối đa 4 chữ số lẻ, dùng dấu chấm), không âm.');
const zCode = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.');

const CheckFields = {
  noiDung: z.string().trim().min(1, 'Nội dung kiểm tra không được để trống.').max(1000),
  loai: z.enum(QUALITY_CHECK_KINDS),
  thamChieuTieuChuan: zText(1000),
  tanSuat: z.enum(QUALITY_FREQUENCIES),
  khoiLuongMoiLan: zQty.nullable().optional(),
  donVi: zText(30),
  soLanCoDinh: z.number().int().min(1).max(100_000).nullable().optional(),
  loaiDiem: z.enum(QUALITY_POINT_TYPES),
  benThucHien: z.enum(QUALITY_PERFORMERS),
  loaiThiNghiemId: zUuid.nullable().optional(),
  canNghiemThu: z.boolean().optional(),
};
const LineInput = z.object({
  ...CheckFields,
  taiLieuGocId: zUuid.nullable().optional(),
  maMauPhieu: zText(40),
}).strict();
const TemplateBody = {
  ten: z.string().trim().min(1, 'Phải có tên mẫu.').max(300),
  loaiCongViec: zText(300),
  cacDong: z.array(LineInput).max(300),
};
const TemplateCreate = z.object({ ma: zCode, ...TemplateBody }).strict();
const TemplateUpdate = z.object(TemplateBody).strict();

const TestTypeBody = {
  ten: z.string().trim().min(1, 'Phải có tên loại thí nghiệm.').max(300),
  donViKetQua: zText(30),
  cacTuoi: z.array(z.number().int().min(0).max(3650)).max(20).optional(),
  soMauMotTo: z.number().int().min(1).max(1000).nullable().optional(),
};
const TestTypeCreate = z.object({ ma: zCode, ...TestTypeBody }).strict();
const TestTypeUpdate = z.object({ ...TestTypeBody, dangDung: z.boolean().optional() }).strict();

const PlanCreate = z.object({ ten: z.string().trim().min(1, 'Phải có tên kế hoạch.').max(300) }).strict();
const zReason = z.string().trim().min(1, 'Phải ghi lý do.').max(2000);
const DecideInput = z.object({ thayCho: zUuid.nullable().optional() }).strict();
const ReturnInput = z.object({ lyDo: zReason, thayCho: zUuid.nullable().optional() }).strict();
const WithdrawInput = z.object({ lyDo: zReason }).strict();
const VerifyInput = z.object({ taiLieuGocId: zUuid }).strict();
const HoldInput = z.object({
  viTri: z.string().trim().min(1, 'Phải ghi vị trí/đợt (ví dụ "trụ T3 — đợt 2").').max(300),
  ketQua: z.enum(['CHAP_THUAN', 'KHONG_CHAP_THUAN']),
  lyDo: zText(2000),
  thoiDiem: z.iso.datetime({ offset: true, error: 'Thời điểm phải có dạng ISO 8601.' }).optional(),
  bienBanNghiemThuId: zUuid.nullable().optional(),
  /** M31-2: phiếu kiểm tra chất lượng liên quan (KTCL-) của dự án. */
  phieuKiemTraId: zUuid.nullable().optional(),
  tenNguoiTvgs: zText(200),
  tepId: zUuid.nullable().optional(),
}).strict();
const ApplyInput = z.object({
  mauId: zUuid,
  hangMucIds: z.array(zUuid).min(1, 'Chọn ít nhất một hạng mục.').max(200),
}).strict();
const ItemFields = {
  hangMucId: zUuid.nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  khoiLuongThietKe: zQty.nullable().optional(),
  nguoiPhuTrachId: zUuid.nullable().optional(),
  ghiChu: zText(2000),
};
const ItemCreate = z.object({ ...CheckFields, ...ItemFields }).strict();
const ItemUpdate = z.object({ ...CheckFields, ...ItemFields }).partial().strict();

type TemplateRow = QualityPlanTemplate & { lines: QualityPlanTemplateLine[] };
type PlanRow = QualityPlan & { items: QualityPlanItem[] };
type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
const WITH_LINES = { lines: { orderBy: { sortOrder: 'asc' } } } as const;
const WITH_ITEMS = { items: { orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }] } };

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

/** Số liệu đếm của một dự án, nạp một lần cho cả kế hoạch. */
interface ProjectCounts {
  diaryByKey: Map<string, { qty: bigint; diaries: Set<string> }>;
  diaryByNode: Map<string, { unit: string | null; qty: bigint; diaryId: string }[]>;
  acceptedByKey: Map<string, bigint>;
  signedRecords: { id: string; wbsNodeId: string | null; keys: Set<string> }[];
  /** M31-2: số phiếu kiểm tra chất lượng đạt theo mục kế hoạch. */
  passedInspectionsByItem: Map<string, number>;
  /** M31-2: số mẫu thí nghiệm có kết luận theo mục kế hoạch. */
  concludedTestsByItem: Map<string, number>;
}

@Controller()
export class QualityPlansController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Loại thí nghiệm (cấu hình toàn công ty)

  @Get('chat-luong/loai-thi-nghiem')
  async testTypes(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireViewConfig(me);
    const rows = await this.prisma.qualityTestType.findMany({ where: all === '1' ? {} : { active: true }, orderBy: { code: 'asc' } });
    return rows.map((r) => this.testTypeOut(r));
  }

  @Post('chat-luong/loai-thi-nghiem')
  async createTestType(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireConfig(me);
    const input = parseInput(TestTypeCreate, body);
    try {
      const r = await this.prisma.$transaction(async (tx) => {
        const row = await tx.qualityTestType.create({
          data: { code: input.ma, name: input.ten, resultUnit: input.donViKetQua ?? null, agesDays: this.ages(input.cacTuoi), samplesPerSet: input.soMauMotTo ?? null, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'QualityTestType', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: row });
        return row;
      });
      return this.testTypeOut(r);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã loại thí nghiệm ${input.ma} đã có.`);
      throw error;
    }
  }

  @Put('chat-luong/loai-thi-nghiem/:id')
  async updateTestType(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireConfig(me);
    const before = zUuid.safeParse(id).success ? await this.prisma.qualityTestType.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy loại thí nghiệm.');
    const input = parseInput(TestTypeUpdate, body);
    const r = await this.prisma.$transaction(async (tx) => {
      const row = await tx.qualityTestType.update({
        where: { id },
        data: { name: input.ten, resultUnit: input.donViKetQua ?? null, agesDays: this.ages(input.cacTuoi), samplesPerSet: input.soMauMotTo ?? null, active: input.dangDung ?? before.active },
      });
      await writeAudit(tx, { entityType: 'QualityTestType', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: row });
      return row;
    });
    return this.testTypeOut(r);
  }

  // ---------------------------------------------------------------- Mẫu kế hoạch (có phiên bản)

  @Get('chat-luong/mau-ke-hoach')
  async templates(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireViewConfig(me);
    const rows = await this.prisma.qualityPlanTemplate.findMany({ where: all === '1' ? {} : { status: 'HIEU_LUC' }, include: WITH_LINES, orderBy: [{ code: 'asc' }, { version: 'desc' }] });
    return rows.map((t) => this.templateOut(t));
  }

  @Get('chat-luong/mau-ke-hoach/:id')
  async template(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireViewConfig(me);
    const t = await this.templateOr404(id);
    const versions = await this.prisma.qualityPlanTemplate.findMany({ where: { code: t.code }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, activatedAt: true } });
    return { ...this.templateOut(t), cacPhienBan: versions.map((v) => ({ id: v.id, phienBan: v.version, trangThai: v.status, hieuLucLuc: v.activatedAt })) };
  }

  @Post('chat-luong/mau-ke-hoach')
  async createTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireConfig(me);
    const input = parseInput(TemplateCreate, body);
    await this.checkLines(input.cacDong);
    try {
      const t = await this.prisma.$transaction(async (tx) => {
        if (await tx.qualityPlanTemplate.findFirst({ where: { code: input.ma }, select: { id: true } })) throw new ConflictException(`Mã mẫu ${input.ma} đã có; sửa mẫu đang hiệu lực thì lập phiên bản mới.`);
        const r = await tx.qualityPlanTemplate.create({
          data: { code: input.ma, version: 1, name: input.ten, workType: input.loaiCongViec ?? null, createdById: me.userId, lines: { create: this.linesData(input.cacDong) } },
          include: WITH_LINES,
        });
        await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.templateOut(t);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã mẫu ${input.ma} đã có.`);
      throw error;
    }
  }

  /** Sửa: chỉ phiên bản NHAP. Thay toàn bộ dòng. */
  @Put('chat-luong/mau-ke-hoach/:id')
  async updateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireConfig(me);
    const before = await this.templateOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được mẫu đang nháp. Mẫu đang hiệu lực muốn sửa thì lập phiên bản mới.');
    const input = parseInput(TemplateUpdate, body);
    await this.checkLines(input.cacDong);
    // M31-1b: dòng giữ nguyên tham chiếu và văn bản gốc thì giữ dấu đã đối chiếu; đổi một trong hai thì về CHUA-DOI-CHIEU.
    const verified = new Map(before.lines.filter((l) => l.standardStatus === STANDARD_VERIFIED).map((l) => [this.refKey(l.standardRef, l.standardDocumentId), l]));
    const lines = this.linesData(input.cacDong).map((l) => {
      const v = verified.get(this.refKey(l.standardRef, l.standardDocumentId));
      return v ? { ...l, standardStatus: STANDARD_VERIFIED, standardVerifiedById: v.standardVerifiedById, standardVerifiedAt: v.standardVerifiedAt } : l;
    });
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.qualityPlanTemplateLine.deleteMany({ where: { templateId: id } });
      const r = await tx.qualityPlanTemplate.update({
        where: { id },
        data: { name: input.ten, workType: input.loaiCongViec ?? null, lines: { create: lines } },
        include: WITH_LINES,
      });
      await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.templateOut(after);
  }

  /** Cho hiệu lực: phiên bản hiệu lực cũ cùng mã chuyển NGUNG (mục kế hoạch đã áp vẫn trỏ phiên bản cũ). */
  @Post('chat-luong/mau-ke-hoach/:id/hieu-luc')
  async activateTemplate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireConfig(me);
    const before = await this.templateOr404(id);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ cho hiệu lực mẫu đang nháp.');
    if (!before.lines.length) throw new BadRequestException('Mẫu phải có ít nhất một dòng kiểm tra.');
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.qualityPlanTemplate.updateMany({ where: { code: before.code, status: 'HIEU_LUC', id: { not: id } }, data: { status: 'NGUNG' } });
      const r = await tx.qualityPlanTemplate.update({ where: { id }, data: { status: 'HIEU_LUC', activatedAt: new Date() }, include: WITH_LINES });
      await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: id, action: 'HIEU_LUC', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HIEU_LUC' } });
      return r;
    });
    return this.templateOut(after);
  }

  @Post('chat-luong/mau-ke-hoach/:id/ngung')
  async stopTemplate(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireConfig(me);
    const before = await this.templateOr404(id);
    if (before.status !== 'HIEU_LUC') throw new ConflictException('Chỉ ngừng được mẫu đang hiệu lực.');
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.qualityPlanTemplate.update({ where: { id }, data: { status: 'NGUNG' }, include: WITH_LINES });
      await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: id, action: 'NGUNG', projectId: null, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'NGUNG' } });
      return r;
    });
    return this.templateOut(after);
  }

  /** Phiên bản mới (NHAP, chép các dòng) từ phiên bản đã hiệu lực hoặc đã ngừng. Mỗi mã chỉ một bản nháp. */
  @Post('chat-luong/mau-ke-hoach/:id/phien-ban-moi')
  async newTemplateVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireConfig(me);
    const t = await this.templateOr404(id);
    if (t.status === 'NHAP') throw new ConflictException('Mẫu này đang nháp, sửa trực tiếp.');
    try {
      const r = await this.prisma.$transaction(async (tx) => {
        const draft = await tx.qualityPlanTemplate.findFirst({ where: { code: t.code, status: 'NHAP' }, select: { version: true } });
        if (draft) throw new ConflictException(`Mẫu ${t.code} đang có phiên bản ${draft.version} nháp.`);
        const max = (await tx.qualityPlanTemplate.aggregate({ where: { code: t.code }, _max: { version: true } }))._max.version ?? t.version;
        const row = await tx.qualityPlanTemplate.create({
          data: {
            code: t.code, version: max + 1, previousId: t.id, name: t.name, workType: t.workType, createdById: me.userId,
            lines: {
              create: t.lines.map((l) => ({
                sortOrder: l.sortOrder, content: l.content, kind: l.kind, standardRef: l.standardRef, standardDocumentId: l.standardDocumentId,
                // M31-1b: phiên bản mới giữ dấu đã đối chiếu của dòng (cùng tham chiếu, cùng văn bản gốc).
                standardStatus: l.standardStatus, standardVerifiedById: l.standardVerifiedById, standardVerifiedAt: l.standardVerifiedAt,
                frequency: l.frequency, qtyPerCheck: l.qtyPerCheck, qtyUnit: l.qtyUnit, fixedCount: l.fixedCount, pointType: l.pointType, performer: l.performer,
                checklistTemplateCode: l.checklistTemplateCode, testTypeId: l.testTypeId, needsAcceptance: l.needsAcceptance,
              })),
            },
          },
          include: WITH_LINES,
        });
        await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: row.id, action: 'PHIEN_BAN_MOI', projectId: null, userId: me.userId, before: { id: t.id, phienBan: t.version }, after: row });
        return row;
      });
      return this.templateOut(r);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Phiên bản mới vừa được người khác lập, hãy tải lại.');
      throw error;
    }
  }

  // ---------------------------------------------------------------- Kế hoạch của dự án

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/chat-luong/ke-hoach')
  async plans(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requireQualityRead(me, projectId);
    const rows = await scoped.qualityPlan.findMany({ where: { projectId }, include: { _count: { select: { items: true } } }, orderBy: { createdAt: 'asc' } });
    return rows.map((p) => ({ id: p.id, duAnId: p.projectId, ten: p.name, trangThai: p.status, soMuc: p._count.items, nguoiLapId: p.createdById, lapLuc: p.createdAt }));
  }

  @Post('du-an/:projectId/chat-luong/ke-hoach')
  async createPlan(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', projectId);
    const input = parseInput(PlanCreate, body);
    const plan = await scoped.$transaction(async (tx) => {
      const r = await tx.qualityPlan.create({ data: { projectId, name: input.ten, createdById: me.userId }, include: WITH_ITEMS });
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.planOut(scoped, plan);
  }

  // M31-3b: tư vấn giám sát xem khi dự án bật tuVanGiamSatXemChatLuong (lọc dòng ở external-access.ts).
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('chat-luong/ke-hoach/:id')
  async plan(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requireQualityReadSomewhere(me);
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, id);
    requireQualityRead(me, plan.projectId);
    return this.planOut(scoped, plan);
  }

  @Put('chat-luong/ke-hoach/:id')
  async updatePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    this.assertEditable(before);
    const input = parseInput(PlanCreate, body);
    const reopen = await this.reopenOnEdit(before);
    const after = await scoped.$transaction(async (tx) => {
      await tx.qualityPlan.update({ where: { id }, data: { name: input.ten } });
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ten: before.name }, after: { ten: input.ten } });
      await reopen(tx, me);
      return tx.qualityPlan.findUniqueOrThrow({ where: { id }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  /** Áp mẫu (phiên bản đang hiệu lực) cho một hoặc nhiều hạng mục: sinh mục = dòng mẫu × hạng mục. Người lập thêm, bớt, sửa từng mục sau. */
  @Post('chat-luong/ke-hoach/:id/ap-mau')
  async applyTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', plan.projectId);
    this.assertEditable(plan);
    const input = parseInput(ApplyInput, body);
    const tpl = await this.templateOr404(input.mauId);
    if (tpl.status !== 'HIEU_LUC') throw new ConflictException('Chỉ áp được mẫu đang hiệu lực.');
    const nodeIds = [...new Set(input.hangMucIds)];
    const nodes = await scoped.wbsNode.findMany({ where: { id: { in: nodeIds }, projectId: plan.projectId }, select: { id: true, code: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
    if (nodes.length !== nodeIds.length) throw new BadRequestException('Có hạng mục không thuộc dự án này.');
    let sort = plan.items.reduce((m, i) => Math.max(m, i.sortOrder), 0);
    const rows = nodes.flatMap((n) => tpl.lines.map((l) => ({
      projectId: plan.projectId, planId: plan.id, templateLineId: l.id, templateCode: tpl.code, templateVersion: tpl.version, wbsNodeId: n.id, sortOrder: ++sort,
      content: l.content, kind: l.kind, standardRef: l.standardRef, frequency: l.frequency, qtyPerCheck: l.qtyPerCheck, qtyUnit: l.qtyUnit, fixedCount: l.fixedCount,
      pointType: l.pointType, performer: l.performer, testTypeId: l.testTypeId, needsAcceptance: l.needsAcceptance,
    })));
    const reopen = await this.reopenOnEdit(plan);
    const after = await scoped.$transaction(async (tx) => {
      await tx.qualityPlanItem.createMany({ data: rows });
      await reopen(tx, me);
      await writeAudit(tx, {
        entityType: 'QualityPlan', entityId: plan.id, action: 'AP_MAU', projectId: plan.projectId, userId: me.userId,
        after: { mau: tpl.code, phienBan: tpl.version, hangMuc: nodes.map((n) => n.code), soMuc: rows.length },
      });
      return tx.qualityPlan.findUniqueOrThrow({ where: { id: plan.id }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  /** Mục tự thêm, không theo mẫu. */
  @Post('chat-luong/ke-hoach/:id/muc')
  async createItem(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', plan.projectId);
    this.assertEditable(plan);
    const input = parseInput(ItemCreate, body);
    const refs = await this.itemRefs(scoped, plan.projectId, input);
    this.checkFrequency(input.tanSuat, input.khoiLuongMoiLan ?? null, input.soLanCoDinh ?? null);
    const sort = plan.items.reduce((m, i) => Math.max(m, i.sortOrder), 0) + 1;
    const reopen = await this.reopenOnEdit(plan);
    const after = await scoped.$transaction(async (tx) => {
      await reopen(tx, me);
      const r = await tx.qualityPlanItem.create({
        data: {
          projectId: plan.projectId, planId: plan.id, sortOrder: sort, content: input.noiDung, kind: input.loai, standardRef: input.thamChieuTieuChuan ?? null,
          frequency: input.tanSuat, qtyPerCheck: input.khoiLuongMoiLan ?? null, qtyUnit: input.donVi ?? null, fixedCount: input.soLanCoDinh ?? null,
          pointType: input.loaiDiem, performer: input.benThucHien, testTypeId: input.loaiThiNghiemId ?? null, needsAcceptance: input.canNghiemThu ?? false,
          wbsNodeId: input.hangMucId ?? null, boqLineKey: input.dongBoqKey ?? null, designQty: refs.designQty, designQtySource: refs.designQtySource,
          responsibleUserId: input.nguoiPhuTrachId ?? null, note: input.ghiChu ?? null,
        },
      });
      await writeAudit(tx, { entityType: 'QualityPlanItem', entityId: r.id, action: 'TAO', projectId: plan.projectId, userId: me.userId, after: r });
      return tx.qualityPlan.findUniqueOrThrow({ where: { id: plan.id }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  @Put('chat-luong/ke-hoach-muc/:id')
  async updateItem(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.itemOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    const ownerPlan = await this.planOr404(scoped, before.planId);
    this.assertEditable(ownerPlan);
    const input = parseInput(ItemUpdate, body);
    const merged = {
      hangMucId: input.hangMucId === undefined ? before.wbsNodeId : input.hangMucId,
      dongBoqKey: input.dongBoqKey === undefined ? before.boqLineKey : input.dongBoqKey,
      khoiLuongThietKe: input.khoiLuongThietKe,
      nguoiPhuTrachId: input.nguoiPhuTrachId === undefined ? before.responsibleUserId : input.nguoiPhuTrachId,
    };
    const refs = await this.itemRefs(scoped, before.projectId, merged);
    // Giữ khối lượng thiết kế đã nhập tay khi không đổi dòng BOQ và không gửi khối lượng mới.
    const keepDesign = input.khoiLuongThietKe === undefined && merged.dongBoqKey === before.boqLineKey;
    const frequency = input.tanSuat ?? before.frequency;
    const perCheck = input.khoiLuongMoiLan === undefined ? qtyText(qty(before.qtyPerCheck)) : input.khoiLuongMoiLan;
    const fixed = input.soLanCoDinh === undefined ? before.fixedCount : input.soLanCoDinh;
    this.checkFrequency(frequency, perCheck, fixed);
    const reopen = await this.reopenOnEdit(ownerPlan);
    const after = await scoped.$transaction(async (tx) => {
      await reopen(tx, me);
      const r = await tx.qualityPlanItem.update({
        where: { id },
        data: {
          content: input.noiDung, kind: input.loai, standardRef: input.thamChieuTieuChuan, frequency: input.tanSuat, qtyPerCheck: input.khoiLuongMoiLan, qtyUnit: input.donVi,
          fixedCount: input.soLanCoDinh, pointType: input.loaiDiem, performer: input.benThucHien, testTypeId: input.loaiThiNghiemId, needsAcceptance: input.canNghiemThu,
          wbsNodeId: merged.hangMucId, boqLineKey: merged.dongBoqKey, responsibleUserId: merged.nguoiPhuTrachId, note: input.ghiChu,
          ...(keepDesign ? {} : { designQty: refs.designQty, designQtySource: refs.designQtySource }),
        },
      });
      await writeAudit(tx, { entityType: 'QualityPlanItem', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
      return tx.qualityPlan.findUniqueOrThrow({ where: { id: before.planId }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  @Delete('chat-luong/ke-hoach-muc/:id')
  async deleteItem(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.itemOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    const ownerPlan = await this.planOr404(scoped, before.planId);
    this.assertEditable(ownerPlan);
    // M31-1b: mục đã có chấp thuận điểm dừng là chứng từ chất lượng — không xóa.
    if (await scoped.qualityHoldRelease.count({ where: { planItemId: id } })) throw new ConflictException('Mục này đã có ghi nhận chấp thuận điểm dừng nên không xóa được.');
    const reopen = await this.reopenOnEdit(ownerPlan);
    const after = await scoped.$transaction(async (tx) => {
      await reopen(tx, me);
      await tx.qualityPlanItem.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'QualityPlanItem', entityId: id, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
      return tx.qualityPlan.findUniqueOrThrow({ where: { id: before.planId }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  // ---------------------------------------------------------------- M31-1b: trình duyệt M14 (KE_HOACH_CHAT_LUONG)

  @Post('chat-luong/ke-hoach/:id/trinh-duyet')
  async submitPlan(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException(before.status === 'CHO_DUYET' ? 'Kế hoạch đang chờ duyệt rồi.' : 'Kế hoạch đã hiệu lực; sửa thẳng, không cần trình lại.');
    if (!before.items.length) throw new ConflictException('Kế hoạch chưa có mục nào nên chưa trình duyệt được.');
    return this.transition(me, scoped, before, 'TRINH_DUYET', { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null }, async (tx) => {
      await startDocumentApproval(tx, this.prisma, me, 'KE_HOACH_CHAT_LUONG', before.id, planDocInfo(before));
    });
  }

  /** Duyệt: quyết định của cấp đang chờ ở bộ luồng duyệt chung (bộ chung kiểm ai được duyệt). Còn cấp sau thì vẫn chờ duyệt. */
  @Post('chat-luong/ke-hoach/:id/duyet')
  async approvePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_XEM', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException(before.status === 'HIEU_LUC' ? 'Kế hoạch này đã được duyệt.' : 'Kế hoạch chưa được trình duyệt.');
    requireDifferentApprover(before.createdById, me.userId);
    requireDifferentApprover(before.submittedById, me.userId);
    const { thayCho } = parseInput(DecideInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'KE_HOACH_CHAT_LUONG', before.id, { decision: 'DUYET', onBehalfOfId: thayCho ?? null, legacy: planLegacy(before) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'QualityPlan', entityId: before.id, action: 'DUYET_CAP', projectId: before.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.qualityPlan.updateMany({ where: { id: before.id, status: 'CHO_DUYET' }, data: { status: 'HIEU_LUC', approvedById: me.userId, approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Kế hoạch vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: before.id, action: 'DUYET', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: 'HIEU_LUC', phienDuyet: result.requestId } });
    });
    return this.planOut(scoped, await this.planOr404(scoped, id));
  }

  @Post('chat-luong/ke-hoach/:id/tra-lai')
  async returnPlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_XEM', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được kế hoạch đang chờ duyệt.');
    const { lyDo, thayCho } = parseInput(ReturnInput, body);
    return this.transition(me, scoped, before, 'TRA_LAI', { status: 'NHAP', returnReason: lyDo }, async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'KE_HOACH_CHAT_LUONG', before.id, { decision: 'TRA_LAI', comment: lyDo, onBehalfOfId: thayCho ?? null, legacy: planLegacy(before) });
    });
  }

  /** Rút trình (người có quyền lập kế hoạch): hủy phiên duyệt đang dở, kế hoạch về nháp. */
  @Post('chat-luong/ke-hoach/:id/rut-trinh')
  async withdrawPlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    if (before.status !== 'CHO_DUYET') throw new ConflictException('Chỉ rút được kế hoạch đang chờ duyệt.');
    const { lyDo } = parseInput(WithdrawInput, body);
    return this.transition(me, scoped, before, 'RUT_TRINH', { status: 'NHAP' }, (tx) => cancelDocumentApproval(tx, me, 'KE_HOACH_CHAT_LUONG', before.id, lyDo));
  }

  // ---------------------------------------------------------------- M31-1b: chấp thuận điểm dừng

  /**
   * Ghi chấp thuận (hoặc không chấp thuận) điểm dừng của một mục DIEM_DUNG ở một vị trí/đợt. Tài khoản ngoài tư vấn giám sát của dự án tự ghi;
   * người trong công ty có CHAT_LUONG_KE_HOACH ghi nhận hộ, bắt buộc tên người của tư vấn giám sát và tệp bằng chứng đã đính vào mục.
   */
  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Post('chat-luong/ke-hoach-muc/:id/diem-dung')
  async recordHold(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const item = await this.itemOr404(scoped, id);
    const external = Boolean(me.external);
    if (external) this.requireSupervisor(me, item.projectId);
    else requirePermission(me, 'CHAT_LUONG_KE_HOACH', item.projectId);
    if (item.pointType !== 'DIEM_DUNG') throw new BadRequestException('Mục này không phải điểm dừng (loại điểm DIEM_DUNG).');
    const input = parseInput(HoldInput, body);
    if (input.ketQua === 'KHONG_CHAP_THUAN' && !input.lyDo) throw new BadRequestException('Không chấp thuận thì phải ghi lý do.');
    const decidedAt = input.thoiDiem ? new Date(input.thoiDiem) : new Date();
    if (decidedAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm chấp thuận không được ở tương lai.');
    if (!external && !input.tenNguoiTvgs) throw new BadRequestException('Ghi nhận hộ phải ghi tên người của tư vấn giám sát.');
    if (!external && !input.tepId) throw new BadRequestException('Ghi nhận hộ phải có tệp bằng chứng (văn bản, ảnh chữ ký của tư vấn giám sát) đã đính vào mục kế hoạch.');
    if (input.tepId) {
      const file = await scoped.attachment.findUnique({ where: { id: input.tepId }, select: { entityType: true, entityId: true } });
      if (!file || file.entityType !== 'QualityPlanItem' || file.entityId !== item.id) throw new BadRequestException('Tệp không thuộc mục kế hoạch này (đính tệp vào mục trước).');
    }
    if (input.bienBanNghiemThuId && !(await scoped.acceptanceRecord.findFirst({ where: { id: input.bienBanNghiemThuId, projectId: item.projectId }, select: { id: true } }))) {
      throw new BadRequestException('Biên bản nghiệm thu không thuộc dự án này.');
    }
    if (input.phieuKiemTraId && !(await this.prisma.fieldInspection.findFirst({ where: { id: input.phieuKiemTraId, projectId: item.projectId, domain: 'CHAT_LUONG' }, select: { id: true } }))) {
      throw new BadRequestException('Phiếu kiểm tra chất lượng không thuộc dự án này.');
    }
    const row = await scoped.$transaction(async (tx) => {
      const r = await tx.qualityHoldRelease.create({
        data: {
          projectId: item.projectId, planItemId: item.id, location: input.viTri, locationKey: holdLocationKey(input.viTri), acceptanceRecordId: input.bienBanNghiemThuId ?? null,
          fieldInspectionId: input.phieuKiemTraId ?? null, result: input.ketQua, reason: input.lyDo ?? null, decidedAt, approverUserId: external ? me.userId : null, onBehalf: !external,
          approverName: external ? me.fullName : (input.tenNguoiTvgs ?? null), attachmentId: input.tepId ?? null, recordedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'QualityPlanItem', entityId: item.id, action: external ? 'CHAP_THUAN_DIEM_DUNG' : 'GHI_NHAN_HO_DIEM_DUNG', projectId: item.projectId, userId: me.userId, after: r });
      return r;
    });
    return this.holdOut(row);
  }

  @ExternalAllowed('TU_VAN_GIAM_SAT')
  @Get('chat-luong/ke-hoach-muc/:id/diem-dung')
  async holds(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const item = await this.itemOr404(scoped, id);
    if (me.external) this.requireSupervisor(me, item.projectId);
    else requirePermission(me, 'CHAT_LUONG_XEM', item.projectId);
    const rows = await scoped.qualityHoldRelease.findMany({ where: { planItemId: id }, orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }] });
    return { mucId: item.id, noiDung: item.content, loaiDiem: item.pointType, cacLan: rows.map((r) => this.holdOut(r)), hienHanh: currentHolds(rows) };
  }

  // ---------------------------------------------------------------- M31-1b: đối chiếu tham chiếu tiêu chuẩn của dòng mẫu

  /** Gắn văn bản gốc (tài liệu kho hồ sơ M28 còn hiện hành) và đánh dấu đã đối chiếu. Không đổi nội dung kiểm tra nên không cần phiên bản mới. */
  @Post('chat-luong/mau-ke-hoach-dong/:id/doi-chieu')
  async verifyStandard(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireConfig(me);
    const line = await this.lineOr404(id);
    const input = parseInput(VerifyInput, body);
    if (!line.standardRef) throw new BadRequestException('Dòng mẫu chưa ghi tham chiếu tiêu chuẩn, chỉ dẫn nên chưa có gì để đối chiếu.');
    const doc = await this.prisma.forUser(me).projectDocument.findUnique({ where: { id: input.taiLieuGocId }, select: { id: true, status: true } });
    if (!doc) throw new BadRequestException('Không tìm thấy văn bản gốc trong kho hồ sơ (hoặc bạn không được xem).');
    if (doc.status === 'HUY') throw new BadRequestException('Văn bản gốc đã bị hủy trong kho hồ sơ.');
    await this.prisma.$transaction(async (tx) => {
      await tx.qualityPlanTemplateLine.update({ where: { id }, data: { standardDocumentId: doc.id, standardStatus: STANDARD_VERIFIED, standardVerifiedById: me.userId, standardVerifiedAt: new Date() } });
      await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: line.templateId, action: 'DOI_CHIEU_TIEU_CHUAN', projectId: null, userId: me.userId, before: { dong: id, trangThai: line.standardStatus, taiLieuGocId: line.standardDocumentId }, after: { dong: id, trangThai: STANDARD_VERIFIED, taiLieuGocId: doc.id } });
    });
    return this.templateOut(await this.templateOr404(line.templateId));
  }

  @Post('chat-luong/mau-ke-hoach-dong/:id/bo-doi-chieu')
  async unverifyStandard(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireConfig(me);
    const line = await this.lineOr404(id);
    if (line.standardStatus !== STANDARD_VERIFIED) throw new ConflictException('Dòng mẫu chưa được đánh dấu đã đối chiếu.');
    await this.prisma.$transaction(async (tx) => {
      await tx.qualityPlanTemplateLine.update({ where: { id }, data: { standardStatus: STANDARD_NOT_VERIFIED, standardVerifiedById: null, standardVerifiedAt: null } });
      await writeAudit(tx, { entityType: 'QualityPlanTemplate', entityId: line.templateId, action: 'BO_DOI_CHIEU_TIEU_CHUAN', projectId: null, userId: me.userId, before: { dong: id, trangThai: line.standardStatus }, after: { dong: id, trangThai: STANDARD_NOT_VERIFIED } });
    });
    return this.templateOut(await this.templateOr404(line.templateId));
  }

  // ---------------------------------------------------------------- M31-1b: cấu hình chatLuong

  @Get('chat-luong/cau-hinh')
  async config(@CurrentUser() me: UserContext) {
    this.requireViewConfig(me);
    return { ...(await qualityConfig(this.prisma)), macDinh: DEFAULT_QUALITY_CONFIG };
  }

  @Put('chat-luong/cau-hinh')
  async updateConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireConfig(me);
    const value = parseInput(QualityConfigInput, body);
    const before = await qualityConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: QUALITY_SETTING_KEY }, create: { key: QUALITY_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: QUALITY_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return { ...(await qualityConfig(this.prisma)), macDinh: DEFAULT_QUALITY_CONFIG };
  }

  // ---------------------------------------------------------------- Tính số lần yêu cầu – đã làm – còn thiếu

  /** Nạp số liệu của dự án: nhật ký đã xác nhận (bỏ bản đã bị đính chính), biên bản nghiệm thu đã ký (bỏ bản đã có phiên bản mới đã ký). */
  /** M31-3: dùng lại cho cảnh báo PL-77 khi lập nghiệm thu (ncr.controller.ts). */
  async projectCounts(scoped: ScopedPrisma, projectId: string): Promise<ProjectCounts> {
    const superseded = await scoped.siteDiary.findMany({ where: { projectId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { correctsDiaryId: true } });
    const lines = await scoped.siteDiaryWorkLine.findMany({
      where: { projectId, quantity: { not: null }, diary: { projectId, status: 'DA_XAC_NHAN', id: { notIn: superseded.map((d) => d.correctsDiaryId!) } } },
      select: { diaryId: true, boqLineKey: true, wbsNodeId: true, quantity: true, unit: true },
    });
    const diaryByKey = new Map<string, { qty: bigint; diaries: Set<string> }>();
    const diaryByNode = new Map<string, { unit: string | null; qty: bigint; diaryId: string }[]>();
    for (const l of lines) {
      const q = qty(l.quantity) ?? 0n;
      if (l.boqLineKey) {
        const e = diaryByKey.get(l.boqLineKey) ?? { qty: 0n, diaries: new Set<string>() };
        e.qty += q;
        e.diaries.add(l.diaryId);
        diaryByKey.set(l.boqLineKey, e);
      }
      if (l.wbsNodeId) diaryByNode.set(l.wbsNodeId, [...(diaryByNode.get(l.wbsNodeId) ?? []), { unit: l.unit, qty: q, diaryId: l.diaryId }]);
    }
    const signed = await scoped.acceptanceRecord.findMany({ where: { projectId, status: 'DA_KY' }, select: { id: true, wbsNodeId: true, previousVersionId: true, lines: { select: { boqLineKey: true, quantity: true } } } });
    const replaced = new Set(signed.map((r) => r.previousVersionId).filter((x): x is string => Boolean(x)));
    const current = signed.filter((r) => !replaced.has(r.id));
    const acceptedByKey = new Map<string, bigint>();
    for (const r of current) for (const l of r.lines) acceptedByKey.set(l.boqLineKey, (acceptedByKey.get(l.boqLineKey) ?? 0n) + (qty(l.quantity) ?? 0n));
    // M31-2: phiếu kiểm tra chất lượng đạt, mẫu thí nghiệm có ít nhất một kết luận hiện hành (không tính mẫu đã hủy).
    const passed = await scoped.fieldInspection.groupBy({ by: ['qualityPlanItemId'], where: { projectId, domain: 'CHAT_LUONG', status: 'DA_GUI', outcome: { in: ['DAT', 'DAT_CO_DIEU_KIEN'] }, qualityPlanItemId: { not: null } }, _count: { _all: true } });
    const concluded = await scoped.qualityTest.findMany({ where: { projectId, planItemId: { not: null }, status: { not: 'HUY' }, results: { some: { conclusion: { not: null }, supersededAt: null } } }, select: { planItemId: true } });
    const concludedTestsByItem = new Map<string, number>();
    for (const r of concluded) concludedTestsByItem.set(r.planItemId!, (concludedTestsByItem.get(r.planItemId!) ?? 0) + 1);
    return {
      diaryByKey, diaryByNode, acceptedByKey, signedRecords: current.map((r) => ({ id: r.id, wbsNodeId: r.wbsNodeId, keys: new Set(r.lines.map((l) => l.boqLineKey)) })),
      passedInspectionsByItem: new Map(passed.map((p) => [p.qualityPlanItemId!, p._count._all])), concludedTestsByItem,
    };
  }

  itemCounts(item: QualityPlanItem, c: ProjectCounts) {
    let diaryQty: bigint | null = null;
    let batches = 0;
    if (item.boqLineKey) {
      const e = c.diaryByKey.get(item.boqLineKey);
      diaryQty = e?.qty ?? null;
      batches = e?.diaries.size ?? 0;
    } else if (item.wbsNodeId) {
      // Không gắn dòng BOQ: cộng dòng nhật ký của hạng mục cùng đơn vị với mục (tránh cộng lẫn m³ với tấn).
      const rows = (c.diaryByNode.get(item.wbsNodeId) ?? []).filter((r) => sameUnit(item.qtyUnit, r.unit));
      diaryQty = rows.length ? rows.reduce((s, r) => s + r.qty, 0n) : null;
      batches = new Set(rows.map((r) => r.diaryId)).size;
    }
    const acceptedQty = item.boqLineKey ? (c.acceptedByKey.get(item.boqLineKey) ?? null) : null;
    const built = builtQuantity(diaryQty, acceptedQty);
    const frequency = item.frequency as QualityFrequencyCode;
    const perCheck = qty(item.qtyPerCheck);
    const required = requiredCount({ frequency, qtyPerCheck: perCheck, fixedCount: item.fixedCount, builtQty: built.qty, batches });
    // Đã làm: biên bản nghiệm thu đã ký với mục nghiệm thu; M31-2: phiếu kiểm tra chất lượng đã gửi có kết quả DAT/DAT_CO_DIEU_KIEN
    // (mục kiểm tra, xem hồ sơ), mẫu thí nghiệm có kết luận (mục thí nghiệm) — đếm theo mục kế hoạch.
    const done = item.kind === 'NGHIEM_THU_CONG_VIEC'
      ? c.signedRecords.filter((r) => (item.boqLineKey ? r.keys.has(item.boqLineKey) : Boolean(item.wbsNodeId) && r.wbsNodeId === item.wbsNodeId)).length
      : item.kind === 'THI_NGHIEM_VAT_LIEU' || item.kind === 'THI_NGHIEM_HIEN_TRUONG'
        ? (c.concludedTestsByItem.get(item.id) ?? 0)
        : (c.passedInspectionsByItem.get(item.id) ?? 0);
    return {
      khoiLuongDaThiCong: qtyText(built.qty),
      nguonKhoiLuong: built.nguon,
      soDotThiCong: batches,
      soLanYeuCau: required,
      soLanTheoThietKe: designCount(frequency, perCheck, qty(item.designQty)),
      daLam: done,
      conThieu: missingCount(frequency, required, done),
    };
  }

  // ---------------------------------------------------------------- Đầu ra, kiểm tra

  private async planOut(scoped: ScopedPrisma, plan: PlanRow) {
    const counts = await this.projectCounts(scoped, plan.projectId);
    // M31-1b: trạng thái đối chiếu của mục theo dòng mẫu gốc — chỉ DA-DOI-CHIEU khi mục còn giữ nguyên tham chiếu của dòng mẫu đã đối chiếu.
    const lineIds = [...new Set(plan.items.map((i) => i.templateLineId).filter((x): x is string => Boolean(x)))];
    const lines = lineIds.length ? await this.prisma.qualityPlanTemplateLine.findMany({ where: { id: { in: lineIds } }, select: { id: true, standardRef: true, standardStatus: true, standardDocumentId: true } }) : [];
    const lineById = new Map(lines.map((l) => [l.id, l]));
    const holdItemIds = plan.items.filter((i) => i.pointType === 'DIEM_DUNG').map((i) => i.id);
    const holds = holdItemIds.length ? await scoped.qualityHoldRelease.findMany({ where: { planItemId: { in: holdItemIds } }, orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }] }) : [];
    const items = plan.items.map((i) => {
      const line = i.templateLineId ? lineById.get(i.templateLineId) : undefined;
      const verified = line?.standardStatus === STANDARD_VERIFIED && line.standardRef === i.standardRef;
      return {
        ...this.itemOut(i), ...this.itemCounts(i, counts),
        trangThaiDoiChieu: verified ? STANDARD_VERIFIED : STANDARD_NOT_VERIFIED, taiLieuGocId: verified ? line.standardDocumentId : null,
        diemDung: i.pointType === 'DIEM_DUNG' ? currentHolds(holds.filter((h) => h.planItemId === i.id)) : null,
      };
    });
    return {
      id: plan.id, duAnId: plan.projectId, ten: plan.name, trangThai: plan.status, nguoiLapId: plan.createdById, nguoiDuyetId: plan.approvedById, duyetLuc: plan.approvedAt,
      nguoiTrinhId: plan.submittedById, trinhLuc: plan.submittedAt, lyDoTraLai: plan.returnReason,
      cacMuc: items,
      tongConThieu: items.reduce((s, i) => s + (i.conThieu ?? 0), 0),
      ghiChu: 'Số lần yêu cầu – đã làm – còn thiếu là phép đếm để theo dõi, không phải kết luận hồ sơ chất lượng đủ hay không (PL-77, chưa đối chiếu).',
    };
  }

  private itemOut(i: QualityPlanItem) {
    return {
      id: i.id, keHoachId: i.planId, thuTu: i.sortOrder, noiDung: i.content, loai: i.kind, thamChieuTieuChuan: i.standardRef, trangThaiDoiChieu: STANDARD_NOT_VERIFIED,
      tanSuat: i.frequency, khoiLuongMoiLan: qtyText(qty(i.qtyPerCheck)), donVi: i.qtyUnit, soLanCoDinh: i.fixedCount, loaiDiem: i.pointType, benThucHien: i.performer,
      loaiThiNghiemId: i.testTypeId, canNghiemThu: i.needsAcceptance, hangMucId: i.wbsNodeId, dongBoqKey: i.boqLineKey,
      khoiLuongThietKe: qtyText(qty(i.designQty)), nguonKhoiLuongThietKe: i.designQtySource, nguoiPhuTrachId: i.responsibleUserId, ghiChu: i.note,
      mau: i.templateCode ? { ma: i.templateCode, phienBan: i.templateVersion, dongMauId: i.templateLineId } : null,
    };
  }

  private templateOut(t: TemplateRow) {
    return {
      id: t.id, ma: t.code, phienBan: t.version, phienBanTruocId: t.previousId, ten: t.name, loaiCongViec: t.workType, trangThai: t.status, hieuLucLuc: t.activatedAt,
      cacDong: t.lines.map((l) => ({
        id: l.id, thuTu: l.sortOrder, noiDung: l.content, loai: l.kind, thamChieuTieuChuan: l.standardRef, taiLieuGocId: l.standardDocumentId, trangThaiDoiChieu: l.standardStatus,
        nguoiDoiChieuId: l.standardVerifiedById, doiChieuLuc: l.standardVerifiedAt,
        tanSuat: l.frequency, khoiLuongMoiLan: qtyText(qty(l.qtyPerCheck)), donVi: l.qtyUnit, soLanCoDinh: l.fixedCount, loaiDiem: l.pointType, benThucHien: l.performer,
        maMauPhieu: l.checklistTemplateCode, loaiThiNghiemId: l.testTypeId, canNghiemThu: l.needsAcceptance,
      })),
    };
  }

  private testTypeOut(r: QualityTestType) {
    return { id: r.id, ma: r.code, ten: r.name, donViKetQua: r.resultUnit, cacTuoi: r.agesDays, soMauMotTo: r.samplesPerSet, dangDung: r.active };
  }

  private linesData(lines: z.infer<typeof LineInput>[]) {
    return lines.map((l, i) => ({
      sortOrder: i, content: l.noiDung, kind: l.loai, standardRef: l.thamChieuTieuChuan ?? null, standardDocumentId: l.taiLieuGocId ?? null, standardStatus: STANDARD_NOT_VERIFIED,
      frequency: l.tanSuat, qtyPerCheck: l.khoiLuongMoiLan ?? null, qtyUnit: l.donVi ?? null, fixedCount: l.soLanCoDinh ?? null, pointType: l.loaiDiem, performer: l.benThucHien,
      checklistTemplateCode: l.maMauPhieu ?? null, testTypeId: l.loaiThiNghiemId ?? null, needsAcceptance: l.canNghiemThu ?? false,
    }));
  }

  /** Báo lỗi theo dòng: tần suất thiếu số liệu, mục thí nghiệm phải có loại thí nghiệm, loại thí nghiệm phải có. */
  private async checkLines(lines: z.infer<typeof LineInput>[]) {
    const problems: string[] = [];
    lines.forEach((l, i) => {
      const p = frequencyProblem({ frequency: l.tanSuat, qtyPerCheck: qty(l.khoiLuongMoiLan ?? null), fixedCount: l.soLanCoDinh ?? null });
      if (p) problems.push(`Dòng ${i + 1}: ${p}`);
      if ((l.loai === 'THI_NGHIEM_VAT_LIEU' || l.loai === 'THI_NGHIEM_HIEN_TRUONG') && !l.loaiThiNghiemId) problems.push(`Dòng ${i + 1}: mục thí nghiệm phải chọn loại thí nghiệm.`);
    });
    const ids = [...new Set(lines.map((l) => l.loaiThiNghiemId).filter((x): x is string => Boolean(x)))];
    if (ids.length && (await this.prisma.qualityTestType.count({ where: { id: { in: ids } } })) !== ids.length) problems.push('Có loại thí nghiệm không tồn tại.');
    if (problems.length) throw new BadRequestException(problems.join(' '));
  }

  private checkFrequency(frequency: QualityFrequencyCode, perCheck: string | null, fixed: number | null) {
    const p = frequencyProblem({ frequency, qtyPerCheck: qty(perCheck), fixedCount: fixed });
    if (p) throw new BadRequestException(p);
  }

  /** Kiểm hạng mục, dòng BOQ thuộc dự án; khối lượng thiết kế lấy từ BOQ khi gắn dòng (nguồn BOQ), nhập tay thì nguồn NHAP_TAY. */
  private async itemRefs(scoped: ScopedPrisma, projectId: string, v: { hangMucId?: string | null; dongBoqKey?: string | null; khoiLuongThietKe?: string | null; nguoiPhuTrachId?: string | null }) {
    if (v.hangMucId && !(await scoped.wbsNode.findFirst({ where: { id: v.hangMucId, projectId }, select: { id: true } }))) throw new BadRequestException('Hạng mục không thuộc dự án này.');
    if (v.nguoiPhuTrachId && !(await this.prisma.user.findUnique({ where: { id: v.nguoiPhuTrachId }, select: { id: true } }))) throw new BadRequestException('Người phụ trách không tồn tại.');
    let boqQty: string | null = null;
    if (v.dongBoqKey) {
      // Ưu tiên dòng của phiên bản hợp đồng đang hiệu lực; chưa có thì dòng mới nhất cùng khóa.
      const line =
        (await scoped.boqLine.findFirst({ where: { projectId, lineKey: v.dongBoqKey, version: { status: 'HIEU_LUC' } }, orderBy: { createdAt: 'desc' }, select: { quantity: true } })) ??
        (await scoped.boqLine.findFirst({ where: { projectId, lineKey: v.dongBoqKey }, orderBy: { createdAt: 'desc' }, select: { quantity: true } }));
      if (!line) throw new BadRequestException('Dòng BOQ không thuộc dự án này.');
      boqQty = line.quantity.toString();
    }
    if (v.khoiLuongThietKe !== undefined && v.khoiLuongThietKe !== null) return { designQty: v.khoiLuongThietKe, designQtySource: 'NHAP_TAY' };
    if (boqQty !== null) return { designQty: boqQty, designQtySource: 'BOQ' };
    return { designQty: null, designQtySource: null };
  }

  private ages(list: number[] | undefined): number[] {
    return [...new Set(list ?? [])].sort((a, b) => a - b);
  }

  /** M31-1b: kế hoạch đang chờ duyệt thì không sửa (người duyệt trả lại hoặc người trình rút lại thì mới sửa). */
  private assertEditable(plan: QualityPlan) {
    if (plan.status === 'CHO_DUYET') throw new ConflictException('Kế hoạch đang chờ duyệt nên không sửa được; người duyệt trả lại hoặc rút trình thì mới sửa.');
  }

  /**
   * M31-1b (docs/64 mục 4.1): kế hoạch HIEU_LUC sửa được, ghi AuditLog. Cấu hình chatLuong.duyetLaiKhiSua bật thì lần sửa đưa kế hoạch về
   * NHAP (bỏ người duyệt) để trình duyệt lại. Trả hàm chạy trong giao dịch của lần sửa.
   */
  private async reopenOnEdit(plan: QualityPlan): Promise<(tx: Tx, me: UserContext) => Promise<void>> {
    if (plan.status !== 'HIEU_LUC' || !(await qualityConfig(this.prisma)).duyetLaiKhiSua) return async () => undefined;
    return async (tx, me) => {
      const changed = await tx.qualityPlan.updateMany({ where: { id: plan.id, status: 'HIEU_LUC' }, data: { status: 'NHAP', approvedById: null, approvedAt: null } });
      if (changed.count !== 1) throw new ConflictException('Kế hoạch vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: plan.id, action: 'MO_LAI_DE_DUYET', projectId: plan.projectId, userId: me.userId, before: { trangThai: 'HIEU_LUC', nguoiDuyetId: plan.approvedById, duyetLuc: plan.approvedAt }, after: { trangThai: 'NHAP', lyDo: 'Sửa kế hoạch đã hiệu lực khi cấu hình chatLuong.duyetLaiKhiSua bật' } });
    };
  }

  private async transition(me: UserContext, scoped: ScopedPrisma, before: QualityPlan, action: string, data: Record<string, unknown>, extra?: (tx: Tx) => Promise<void>) {
    await scoped.$transaction(async (tx) => {
      const changed = await tx.qualityPlan.updateMany({ where: { id: before.id, status: before.status }, data });
      if (changed.count !== 1) throw new ConflictException('Kế hoạch vừa được người khác xử lý. Hãy tải lại.');
      if (extra) await extra(tx);
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: before.id, action, projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: data });
    });
    return this.planOut(scoped, await this.planOr404(scoped, before.id));
  }

  /** Tài khoản ngoài phải là tư vấn giám sát được mời vào đúng dự án. */
  private requireSupervisor(me: UserContext, projectId: string) {
    if (!me.roles.some((r) => r.role === 'TU_VAN_GIAM_SAT' && r.projectId === projectId)) throw new ForbiddenException('Chỉ tư vấn giám sát của dự án này được ghi chấp thuận điểm dừng.');
  }

  private holdOut(r: QualityHoldRelease) {
    return {
      id: r.id, mucId: r.planItemId, viTri: r.location, ketQua: r.result, lyDo: r.reason, thoiDiem: r.decidedAt, bienBanNghiemThuId: r.acceptanceRecordId, phieuKiemTraId: r.fieldInspectionId,
      nguoiChapThuanId: r.approverUserId, tenNguoiTvgs: r.approverName, ghiNhanHo: r.onBehalf, tepId: r.attachmentId, nguoiGhiId: r.recordedById, ghiLuc: r.createdAt,
    };
  }

  private refKey(ref: string | null, docId: string | null): string {
    return `${ref ?? ''}\u0000${docId ?? ''}`;
  }

  private async lineOr404(id: string) {
    const l = zUuid.safeParse(id).success ? await this.prisma.qualityPlanTemplateLine.findUnique({ where: { id } }) : null;
    if (!l) throw new NotFoundException('Không tìm thấy dòng mẫu kế hoạch.');
    return l;
  }

  private requireConfig(me: UserContext) {
    if (!canAnywhere(me, 'CHAT_LUONG_MAU')) throw new ForbiddenException('Bạn không có quyền cấu hình mẫu chất lượng (cần quyền CHAT_LUONG_MAU).');
  }

  private requireViewConfig(me: UserContext) {
    if (!canAnywhere(me, 'CHAT_LUONG_XEM') && !canAnywhere(me, 'CHAT_LUONG_MAU') && !can(me, 'CHAT_LUONG_MAU', null)) throw new ForbiddenException('Bạn không có quyền xem mẫu chất lượng.');
  }

  private async templateOr404(id: string): Promise<TemplateRow> {
    const t = zUuid.safeParse(id).success ? await this.prisma.qualityPlanTemplate.findUnique({ where: { id }, include: WITH_LINES }) : null;
    if (!t) throw new NotFoundException('Không tìm thấy mẫu kế hoạch.');
    return t;
  }

  private async planOr404(scoped: ScopedPrisma, id: string): Promise<PlanRow> {
    const p = zUuid.safeParse(id).success ? await scoped.qualityPlan.findUnique({ where: { id }, include: WITH_ITEMS }) : null;
    if (!p) throw new NotFoundException('Không tìm thấy kế hoạch kiểm tra – thử nghiệm.');
    return p;
  }

  private async itemOr404(scoped: ScopedPrisma, id: string): Promise<QualityPlanItem> {
    const i = zUuid.safeParse(id).success ? await scoped.qualityPlanItem.findUnique({ where: { id } }) : null;
    if (!i) throw new NotFoundException('Không tìm thấy mục kế hoạch.');
    return i;
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }
}

/** M14: thông tin kế hoạch đưa cho bộ luồng duyệt chung (không có số tiền). */
function planDocInfo(p: QualityPlan): DocInfo {
  return { projectId: p.projectId, contractId: null, amount: null, days: null, creatorId: p.createdById, title: `Kế hoạch kiểm tra – thử nghiệm: ${p.name}`.slice(0, 300) };
}

function planLegacy(p: QualityPlan) {
  return { info: planDocInfo(p), submittedById: p.submittedById, submittedAt: p.submittedAt };
}

/** Kết quả hiện hành theo từng vị trí/đợt (lần ghi mới nhất của vị trí). `rows` đã xếp theo thời điểm tăng dần. */
function currentHolds(rows: readonly QualityHoldRelease[]) {
  const byKey = new Map<string, QualityHoldRelease>();
  for (const r of rows) {
    const cur = byKey.get(r.locationKey);
    if (!cur || r.decidedAt > cur.decidedAt || (r.decidedAt.getTime() === cur.decidedAt.getTime() && r.createdAt >= cur.createdAt)) byKey.set(r.locationKey, r);
  }
  return [...byKey.values()].map((r) => ({ viTri: r.location, ketQua: r.result, thoiDiem: r.decidedAt, tenNguoiTvgs: r.approverName, ghiNhanHo: r.onBehalf }));
}
