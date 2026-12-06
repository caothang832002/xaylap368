// M31-1 (docs/64 mục 3.1, 4.1, 5; kiểm thử M31 số 1): kế hoạch kiểm tra – thử nghiệm — API.
// - Loại thí nghiệm, mẫu kế hoạch: cấu hình toàn công ty, quyền CHAT_LUONG_MAU (ở bất kỳ dự án nào — giám đốc dự án được lập mẫu
//   dùng chung theo bảng quyền docs/64 mục 5). Mẫu có phiên bản NHAP → HIEU_LUC → NGUNG như mẫu danh mục kiểm M23: sửa mẫu đang hiệu
//   lực = phiên bản mới; mục kế hoạch đã áp giữ đúng dòng của phiên bản cũ (templateLineId, templateVersion) và bản chép nội dung.
// - Tham chiếu tiêu chuẩn chỉ là chữ do người nhập, trạng thái đối chiếu luôn CHUA-DOI-CHIEU; phần mềm không nạp số hiệu tiêu chuẩn.
// - Kế hoạch dự án: lập, áp mẫu cho một hoặc nhiều hạng mục (sinh mục = dòng mẫu × hạng mục), thêm, sửa, xóa mục. Mọi lần sửa ghi
//   AuditLog. Trình duyệt M14 (KE_HOACH_CHAT_LUONG), chấp thuận điểm dừng, cấu hình chatLuong và bộ mẫu ví dụ: việc M31-1b.
// - Số lần yêu cầu – đã làm – còn thiếu (PL-77, CANH_BAO, CHUA-DOI-CHIEU): phép đếm, không kết luận hồ sơ đủ hay không. Khối lượng đã thi
//   công lấy từ nhật ký ĐÃ XÁC NHẬN (bỏ bản đã bị đính chính), không có thì theo nghiệm thu đã ký. Đã làm: biên bản nghiệm thu đã ký
//   (mục nghiệm thu); phiếu kiểm tra và thí nghiệm có từ M31-2 nên hiện tính 0 cho các mục đó.
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { QualityPlan, QualityPlanItem, QualityPlanTemplate, QualityPlanTemplateLine, QualityTestType } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  builtQuantity, designCount, frequencyProblem, missingCount, qty, QUALITY_CHECK_KINDS, QUALITY_FREQUENCIES, QUALITY_PERFORMERS, QUALITY_POINT_TYPES, qtyText,
  requiredCount, sameUnit, STANDARD_NOT_VERIFIED, type QualityFrequencyCode,
} from './quality-plan-calc.js';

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
    const after = await this.prisma.$transaction(async (tx) => {
      await tx.qualityPlanTemplateLine.deleteMany({ where: { templateId: id } });
      const r = await tx.qualityPlanTemplate.update({
        where: { id },
        data: { name: input.ten, workType: input.loaiCongViec ?? null, lines: { create: this.linesData(input.cacDong) } },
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
                sortOrder: l.sortOrder, content: l.content, kind: l.kind, standardRef: l.standardRef, standardDocumentId: l.standardDocumentId, standardStatus: STANDARD_NOT_VERIFIED,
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

  @Get('du-an/:projectId/chat-luong/ke-hoach')
  async plans(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'CHAT_LUONG_XEM', projectId);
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

  @Get('chat-luong/ke-hoach/:id')
  async plan(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_XEM', plan.projectId);
    return this.planOut(scoped, plan);
  }

  @Put('chat-luong/ke-hoach/:id')
  async updatePlan(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', before.projectId);
    const input = parseInput(PlanCreate, body);
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.qualityPlan.update({ where: { id }, data: { name: input.ten }, include: WITH_ITEMS });
      await writeAudit(tx, { entityType: 'QualityPlan', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before: { ten: before.name }, after: { ten: r.name } });
      return r;
    });
    return this.planOut(scoped, after);
  }

  /** Áp mẫu (phiên bản đang hiệu lực) cho một hoặc nhiều hạng mục: sinh mục = dòng mẫu × hạng mục. Người lập thêm, bớt, sửa từng mục sau. */
  @Post('chat-luong/ke-hoach/:id/ap-mau')
  async applyTemplate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const plan = await this.planOr404(scoped, id);
    requirePermission(me, 'CHAT_LUONG_KE_HOACH', plan.projectId);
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
    const after = await scoped.$transaction(async (tx) => {
      await tx.qualityPlanItem.createMany({ data: rows });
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
    const input = parseInput(ItemCreate, body);
    const refs = await this.itemRefs(scoped, plan.projectId, input);
    this.checkFrequency(input.tanSuat, input.khoiLuongMoiLan ?? null, input.soLanCoDinh ?? null);
    const sort = plan.items.reduce((m, i) => Math.max(m, i.sortOrder), 0) + 1;
    const after = await scoped.$transaction(async (tx) => {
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
    const after = await scoped.$transaction(async (tx) => {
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
    const after = await scoped.$transaction(async (tx) => {
      await tx.qualityPlanItem.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'QualityPlanItem', entityId: id, action: 'XOA', projectId: before.projectId, userId: me.userId, before });
      return tx.qualityPlan.findUniqueOrThrow({ where: { id: before.planId }, include: WITH_ITEMS });
    });
    return this.planOut(scoped, after);
  }

  // ---------------------------------------------------------------- Tính số lần yêu cầu – đã làm – còn thiếu

  /** Nạp số liệu của dự án: nhật ký đã xác nhận (bỏ bản đã bị đính chính), biên bản nghiệm thu đã ký (bỏ bản đã có phiên bản mới đã ký). */
  private async projectCounts(scoped: ScopedPrisma, projectId: string): Promise<ProjectCounts> {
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
    return { diaryByKey, diaryByNode, acceptedByKey, signedRecords: current.map((r) => ({ id: r.id, wbsNodeId: r.wbsNodeId, keys: new Set(r.lines.map((l) => l.boqLineKey)) })) };
  }

  private itemCounts(item: QualityPlanItem, c: ProjectCounts) {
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
    // Đã làm: biên bản nghiệm thu đã ký với mục nghiệm thu. Phiếu kiểm tra chất lượng và mẫu thí nghiệm có kết luận: từ M31-2.
    const done = item.kind === 'NGHIEM_THU_CONG_VIEC'
      ? c.signedRecords.filter((r) => (item.boqLineKey ? r.keys.has(item.boqLineKey) : Boolean(item.wbsNodeId) && r.wbsNodeId === item.wbsNodeId)).length
      : 0;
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
    const items = plan.items.map((i) => ({ ...this.itemOut(i), ...this.itemCounts(i, counts) }));
    return {
      id: plan.id, duAnId: plan.projectId, ten: plan.name, trangThai: plan.status, nguoiLapId: plan.createdById, nguoiDuyetId: plan.approvedById, duyetLuc: plan.approvedAt,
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
