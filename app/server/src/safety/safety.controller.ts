// M23-1 (docs/56 mục 3.1, 3.3, 4.8, 4.9, 5): API nền an toàn lao động.
//  - Cấu hình `anToan` (AN_TOAN_CAU_HINH, cần vai trò toàn công ty).
//  - Thư viện chủ đề họp, mối nguy, loại việc nguy hiểm — cấu hình toàn công ty. Cờ "thuộc danh mục công việc có yêu cầu nghiêm ngặt"
//    (PL-68, CHUA-DOI-CHIEU) chỉ người có QUY_TAC_PHAP_LY_SUA toàn công ty (pháp chế) đặt được; phần mềm không tự suy.
//  - Tài liệu an toàn của dự án có phiên bản: sửa bản đã duyệt = phiên bản mới, giữ bản cũ; người lập không tự duyệt (IAM-02);
//    ghi nhận chấp thuận của tư vấn giám sát, chủ đầu tư kèm tệp (như chữ ký bên ngoài của M3).
//  - Hồ sơ an toàn dự án: người phụ trách an toàn còn hiệu lực (nhân sự chủ chốt PHU_TRACH_AN_TOAN — PL-08), cảnh báo thiếu người
//    phụ trách, tài liệu bắt buộc chưa có bản duyệt (khi 368 đã đánh dấu loại bắt buộc).
//  - Trạng thái tham số các quy tắc PL-67/68/69 (luôn CANH_BAO; trống → "chưa có quy định được nhập", không cảnh báo, không tính hạn).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi dự án (prisma.forUser).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { isExternalRole } from '../access/external-access.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { registerAttachable } from '../attachments/attachments.controller.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { numberOf } from '../fieldwork/fieldwork-calc.js';
import { HazardGroup, Role } from '../generated/prisma/enums.js';
import type { Hazard, HazardousWorkType, SafetyDocument, SafetyDocumentExternalApproval, SafetyDocumentVersion, SafetyTopic } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { DEFAULT_SAFETY_CONFIG, SAFETY_DOC_LEGAL_STATUS, SAFETY_SETTING_KEY, SafetyConfigInput, safetyConfig } from './safety-config.js';
import { activeSafetyOfficers } from './safety-people.js';
import { missingMandatoryDocTypes } from './safety-reminders.js';

// Tệp của phiên bản tài liệu: chỉ đính kèm khi phiên bản còn nháp (bản đã gửi, đã duyệt giữ nguyên). Văn bản chấp thuận bên ngoài
// đính kèm vào dòng ghi nhận.
registerAttachable('SafetyDocumentVersion', 'AN_TOAN_TAI_LIEU_SUA', async (s, id) => (await s.safetyDocumentVersion.findFirst({ where: { id, status: 'NHAP' }, select: { projectId: true } }))?.projectId ?? null);
registerAttachable('SafetyDocumentExternalApproval', 'AN_TOAN_TAI_LIEU_SUA', async (s, id) => (await s.safetyDocumentExternalApproval.findUnique({ where: { id }, select: { projectId: true } }))?.projectId ?? null);

/** Mã quy tắc pháp lý của M23 nạp sẵn (docs/56 mục 4.9). */
export const SAFETY_RULE_CODES = ['PL-67-HUAN-LUYEN-AN-TOAN', 'PL-68-CONG-VIEC-NGHIEM-NGAT', 'PL-69-KHAI-BAO-TAI-NAN'] as const;
export const NO_PARAMS_TEXT = 'Chưa có quy định được nhập (pháp chế nhập tham số kèm căn cứ).';

const zCode = z
  .string()
  .trim()
  .min(1, 'Mã không được để trống.')
  .max(40, 'Mã tối đa 40 ký tự.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.');
const zText = (max: number) => z.string().trim().min(1).max(max);
const zUuidList = z.array(zUuid).max(100).refine((a) => new Set(a).size === a.length, 'Danh sách không được trùng.');
const INTERNAL_ROLES = (Object.values(Role) as Role[]).filter((r) => !isExternalRole(r));

const TopicInput = z.object({
  ma: zCode,
  tieuDe: zText(200),
  noiDung: zText(4000),
  moiNguyIds: zUuidList.optional(),
  loaiViecIds: zUuidList.optional(),
});
const TopicPatch = TopicInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const HazardInput = z.object({
  ma: zCode,
  ten: zText(200),
  nhom: z.enum(Object.values(HazardGroup) as [HazardGroup, ...HazardGroup[]]),
  bienPhapGoiY: z.array(zText(500)).max(30).optional(),
});
const HazardPatch = HazardInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const WorkTypeInput = z.object({
  ma: zCode,
  ten: zText(200),
  canPhanTichRuiRo: z.boolean().optional(),
  canGiayPhep: z.boolean().optional(),
  vaiTroCapGiayPhep: z
    .array(z.enum(INTERNAL_ROLES as [Role, ...Role[]], { error: 'Vai trò cấp giấy phép phải là vai trò nội bộ.' }))
    .min(1, 'Cần ít nhất một vai trò được cấp giấy phép.')
    .max(10)
    .refine((a) => new Set(a).size === a.length, 'Vai trò không được trùng.')
    .optional(),
  thoiHanToiDaGio: z.number().int().min(1).max(168).nullable().optional(),
  mauDanhMucKiemId: zUuid.nullable().optional(),
  loaiChungChiCanCo: z.array(zText(60)).max(20).refine((a) => new Set(a).size === a.length, 'Loại chứng chỉ không được trùng.').optional(),
  canThietBiConKiemDinh: z.boolean().optional(),
});
const StrictFlagInput = z.object({ giaTri: z.boolean() }).strict();
const WorkTypePatch = WorkTypeInput.omit({ ma: true }).partial().extend({ dangDung: z.boolean().optional() }).strict();

const DocCreateInput = z.object({ loai: zText(40), ten: zText(300), hangMucId: zUuid.nullable().optional(), tomTat: z.string().trim().max(4000).optional() });
const DocPatchInput = z.object({ ten: zText(300).optional(), hangMucId: zUuid.nullable().optional(), tomTat: z.string().trim().max(4000).nullable().optional() }).strict();
const NewVersionInput = z.object({ tomTat: z.string().trim().max(4000).optional() }).strict();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do.').max(1000) });
const ExternalApprovalInput = z.object({
  ben: z.enum(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'KHAC']),
  tenBen: z.string().trim().max(300).optional(),
  ngay: zDate,
  soVanBan: z.string().trim().max(100).optional(),
  ghiChu: z.string().trim().max(1000).optional(),
});

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function topicView(t: SafetyTopic) {
  return { id: t.id, ma: t.code, tieuDe: t.title, noiDung: t.content, moiNguyIds: t.hazardIds, loaiViecIds: t.workTypeIds, dangDung: t.active };
}
export function hazardView(h: Hazard) {
  return { id: h.id, ma: h.code, ten: h.name, nhom: h.group, bienPhapGoiY: h.suggestedControls, dangDung: h.active };
}
export function workTypeView(w: HazardousWorkType) {
  return {
    id: w.id,
    ma: w.code,
    ten: w.name,
    canPhanTichRuiRo: w.requiresJha,
    canGiayPhep: w.requiresPermit,
    vaiTroCapGiayPhep: w.permitIssuerRoles,
    thoiHanToiDaGio: w.maxPermitHours,
    mauDanhMucKiemId: w.checklistTemplateId,
    loaiChungChiCanCo: w.requiredCertTypes,
    canThietBiConKiemDinh: w.requiresValidInspection,
    laCongViecNghiemNgat: w.strictByLaw,
    coNghiemNgatDatBoi: w.strictByLawSetById,
    coNghiemNgatDatLuc: w.strictByLawSetAt,
    ghiChuPhapLy: 'PL-68 CHUA-DOI-CHIEU: cờ do pháp chế đặt, phần mềm không tự suy.',
    dangDung: w.active,
  };
}
function versionView(v: SafetyDocumentVersion & { externalApprovals?: SafetyDocumentExternalApproval[] }) {
  return {
    id: v.id,
    phienBan: v.version,
    trangThai: v.status,
    tomTat: v.summary,
    nguoiLapId: v.createdById,
    lapLuc: v.createdAt,
    nguoiGuiId: v.submittedById,
    guiLuc: v.submittedAt,
    nguoiDuyetId: v.approvedById,
    duyetLuc: v.approvedAt,
    hetHieuLucLuc: v.expiredAt,
    chapThuanNgoai: (v.externalApprovals ?? []).map((a) => ({ id: a.id, ben: a.party, tenBen: a.partyName, ngay: dateOnly(a.approvedOn), soVanBan: a.reference, ghiChu: a.note, nguoiGhiId: a.recordedById, ghiLuc: a.recordedAt })),
  };
}
function documentView(d: SafetyDocument & { versions: (SafetyDocumentVersion & { externalApprovals?: SafetyDocumentExternalApproval[] })[] }, typeName: string | null) {
  const sorted = [...d.versions].sort((a, b) => b.version - a.version);
  const effective = sorted.find((v) => v.status === 'DA_DUYET') ?? null;
  const open = sorted.find((v) => v.status === 'NHAP' || v.status === 'CHO_DUYET') ?? null;
  return {
    id: d.id,
    projectId: d.projectId,
    so: d.number,
    loai: d.docType,
    tenLoai: typeName,
    ten: d.title,
    hangMucId: d.wbsNodeId,
    nguoiLapId: d.createdById,
    lapLuc: d.createdAt,
    banHieuLuc: effective ? versionView(effective) : null,
    banDangSoan: open ? versionView(open) : null,
    phienBan: sorted.map(versionView),
  };
}

@Controller()
export class SafetyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình `anToan`

  @Get('an-toan/cau-hinh')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireLibraryRead(me);
    return { ...(await safetyConfig(this.prisma)), macDinh: DEFAULT_SAFETY_CONFIG, trangThaiPhapLyLoaiTaiLieu: SAFETY_DOC_LEGAL_STATUS };
  }

  @Put('an-toan/cau-hinh')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const before = await safetyConfig(this.prisma);
    const value = parseInput(SafetyConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: SAFETY_SETTING_KEY }, create: { key: SAFETY_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: SAFETY_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Thư viện chủ đề họp

  @Get('an-toan/chu-de')
  async listTopics(@CurrentUser() me: UserContext) {
    this.requireLibraryRead(me);
    return (await this.prisma.safetyTopic.findMany({ orderBy: { code: 'asc' }, take: 2000 })).map(topicView);
  }

  @Post('an-toan/chu-de')
  async createTopic(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(TopicInput, body);
    await this.assertRefs(input.moiNguyIds, input.loaiViecIds);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.safetyTopic.create({
          data: { code: input.ma, title: input.tieuDe, content: input.noiDung, hazardIds: input.moiNguyIds ?? [], workTypeIds: input.loaiViecIds ?? [], createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'SafetyTopic', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: topicView(row) });
        return topicView(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã chủ đề "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Patch('an-toan/chu-de/:id')
  async patchTopic(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(TopicPatch, body);
    const before = await this.findOr404(() => this.prisma.safetyTopic.findUnique({ where: { id } }), id, 'chủ đề');
    await this.assertRefs(input.moiNguyIds, input.loaiViecIds);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.safetyTopic.update({
        where: { id },
        data: {
          ...(input.tieuDe !== undefined ? { title: input.tieuDe } : {}),
          ...(input.noiDung !== undefined ? { content: input.noiDung } : {}),
          ...(input.moiNguyIds !== undefined ? { hazardIds: input.moiNguyIds } : {}),
          ...(input.loaiViecIds !== undefined ? { workTypeIds: input.loaiViecIds } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'SafetyTopic', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: topicView(before), after: topicView(row) });
      return topicView(row);
    });
  }

  // ---------------------------------------------------------------- Thư viện mối nguy

  @Get('an-toan/moi-nguy')
  async listHazards(@CurrentUser() me: UserContext) {
    this.requireLibraryRead(me);
    return (await this.prisma.hazard.findMany({ orderBy: { code: 'asc' }, take: 2000 })).map(hazardView);
  }

  @Post('an-toan/moi-nguy')
  async createHazard(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(HazardInput, body);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.hazard.create({ data: { code: input.ma, name: input.ten, group: input.nhom, suggestedControls: input.bienPhapGoiY ?? [], createdById: me.userId } });
        await writeAudit(tx, { entityType: 'Hazard', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: hazardView(row) });
        return hazardView(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã mối nguy "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Patch('an-toan/moi-nguy/:id')
  async patchHazard(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(HazardPatch, body);
    const before = await this.findOr404(() => this.prisma.hazard.findUnique({ where: { id } }), id, 'mối nguy');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hazard.update({
        where: { id },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.nhom !== undefined ? { group: input.nhom } : {}),
          ...(input.bienPhapGoiY !== undefined ? { suggestedControls: input.bienPhapGoiY } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'Hazard', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: hazardView(before), after: hazardView(row) });
      return hazardView(row);
    });
  }

  // ---------------------------------------------------------------- Loại việc nguy hiểm

  @Get('an-toan/loai-viec-nguy-hiem')
  async listWorkTypes(@CurrentUser() me: UserContext) {
    this.requireLibraryRead(me);
    return (await this.prisma.hazardousWorkType.findMany({ orderBy: { code: 'asc' }, take: 2000 })).map(workTypeView);
  }

  @Post('an-toan/loai-viec-nguy-hiem')
  async createWorkType(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(WorkTypeInput, body);
    await this.assertCertTypes(input.loaiChungChiCanCo);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.hazardousWorkType.create({
          data: {
            code: input.ma,
            name: input.ten,
            requiresJha: input.canPhanTichRuiRo ?? true,
            requiresPermit: input.canGiayPhep ?? true,
            permitIssuerRoles: input.vaiTroCapGiayPhep ?? ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'],
            maxPermitHours: input.thoiHanToiDaGio ?? null,
            checklistTemplateId: input.mauDanhMucKiemId ?? null,
            requiredCertTypes: input.loaiChungChiCanCo ?? [],
            requiresValidInspection: input.canThietBiConKiemDinh ?? true,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'HazardousWorkType', entityId: row.id, action: 'TAO', projectId: null, userId: me.userId, after: workTypeView(row) });
        return workTypeView(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã loại việc "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Patch('an-toan/loai-viec-nguy-hiem/:id')
  async patchWorkType(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(WorkTypePatch, body);
    const before = await this.findOr404(() => this.prisma.hazardousWorkType.findUnique({ where: { id } }), id, 'loại việc nguy hiểm');
    await this.assertCertTypes(input.loaiChungChiCanCo);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hazardousWorkType.update({
        where: { id },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.canPhanTichRuiRo !== undefined ? { requiresJha: input.canPhanTichRuiRo } : {}),
          ...(input.canGiayPhep !== undefined ? { requiresPermit: input.canGiayPhep } : {}),
          ...(input.vaiTroCapGiayPhep !== undefined ? { permitIssuerRoles: input.vaiTroCapGiayPhep } : {}),
          ...(input.thoiHanToiDaGio !== undefined ? { maxPermitHours: input.thoiHanToiDaGio } : {}),
          ...(input.mauDanhMucKiemId !== undefined ? { checklistTemplateId: input.mauDanhMucKiemId } : {}),
          ...(input.loaiChungChiCanCo !== undefined ? { requiredCertTypes: input.loaiChungChiCanCo } : {}),
          ...(input.canThietBiConKiemDinh !== undefined ? { requiresValidInspection: input.canThietBiConKiemDinh } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'HazardousWorkType', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: workTypeView(before), after: workTypeView(row) });
      return workTypeView(row);
    });
  }

  /**
   * PL-68 (CHUA-DOI-CHIEU): đặt hoặc bỏ cờ "thuộc danh mục công việc có yêu cầu nghiêm ngặt theo luật". Chỉ pháp chế
   * (QUY_TAC_PHAP_LY_SUA toàn công ty) — cán bộ an toàn, quản trị cấu hình an toàn không tự đặt qua sửa thường.
   */
  @Post('an-toan/loai-viec-nguy-hiem/:id/co-nghiem-ngat')
  async setStrictFlag(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (!can(me, 'QUY_TAC_PHAP_LY_SUA', null)) {
      throw new ForbiddenException('Cờ "công việc có yêu cầu nghiêm ngặt" (PL-68) chỉ pháp chế đặt được (cần quyền QUY_TAC_PHAP_LY_SUA).');
    }
    const input = parseInput(StrictFlagInput, body);
    const before = await this.findOr404(() => this.prisma.hazardousWorkType.findUnique({ where: { id } }), id, 'loại việc nguy hiểm');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.hazardousWorkType.update({ where: { id }, data: { strictByLaw: input.giaTri, strictByLawSetById: me.userId, strictByLawSetAt: new Date() } });
      await writeAudit(tx, { entityType: 'HazardousWorkType', entityId: id, action: 'DAT_CO_NGHIEM_NGAT', projectId: null, userId: me.userId, before: workTypeView(before), after: workTypeView(row) });
      return workTypeView(row);
    });
  }

  // ---------------------------------------------------------------- Pháp lý (PL-67, PL-68, PL-69)

  @Get('an-toan/phap-ly')
  async legalStatus(@CurrentUser() me: UserContext) {
    this.requireLibraryRead(me);
    const rules = await this.rules.currentRules([...SAFETY_RULE_CODES]);
    return SAFETY_RULE_CODES.map((code) => {
      const rule = rules.find((r) => r.code === code) ?? null;
      const ready = rule ? paramsEntered(rule.params) : false;
      return {
        ma: code,
        phienBan: rule?.version ?? null,
        moTa: rule?.description ?? null,
        cachXuLy: rule?.action ?? null,
        trangThaiPhapLy: rule?.legalStatus ?? null,
        daNhapThamSo: ready,
        thongBao: ready ? null : NO_PARAMS_TEXT,
      };
    });
  }

  // ---------------------------------------------------------------- Hồ sơ an toàn dự án

  @Get('du-an/:projectId/an-toan/ho-so')
  async dossier(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const at = today();
    const config = await safetyConfig(this.prisma);
    const officers = await activeSafetyOfficers(scoped, projectId, at);
    const approved = await scoped.safetyDocumentVersion.findMany({ where: { projectId, status: 'DA_DUYET' }, select: { document: { select: { docType: true } } } });
    const missing = missingMandatoryDocTypes(config.loaiTaiLieu, new Set(approved.map((v) => v.document.docType)));
    const canhBao: { ma: string; thongBao: string }[] = [];
    // PL-08 (CHUA-DOI-CHIEU): chỉ cảnh báo.
    if (officers.length === 0) canhBao.push({ ma: 'PL-08', thongBao: 'Dự án chưa có người phụ trách an toàn còn hiệu lực (nhân sự chủ chốt "Phụ trách an toàn").' });
    for (const t of missing) canhBao.push({ ma: 'TAI_LIEU_BAT_BUOC', thongBao: `Chưa có bản duyệt của tài liệu an toàn bắt buộc "${t.ten}".` });
    return {
      ngay: dateOnly(at),
      nguoiPhuTrach: officers.map((o) => ({ id: o.id, hoTen: o.personName, taiKhoanId: o.userId, tuNgay: dateOnly(o.fromDate), denNgay: dateOnly(o.toDate) })),
      taiLieuBatBuocThieu: missing,
      canhBao,
      ghiChuPhapLy: `Danh sách tài liệu bắt buộc ${SAFETY_DOC_LEGAL_STATUS}; mọi cảnh báo an toàn chỉ để nhắc, không chặn.`,
    };
  }

  // ---------------------------------------------------------------- Tài liệu an toàn

  @Get('du-an/:projectId/an-toan/tai-lieu')
  async listDocuments(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const config = await safetyConfig(this.prisma);
    const names = new Map(config.loaiTaiLieu.map((t) => [t.ma, t.ten]));
    const docs = await scoped.safetyDocument.findMany({ where: { projectId }, include: { versions: { include: { externalApprovals: true } } }, orderBy: { seq: 'asc' }, take: 1000 });
    return docs.map((d) => documentView(d, names.get(d.docType) ?? null));
  }

  @Post('du-an/:projectId/an-toan/tai-lieu')
  async createDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', projectId);
    const input = parseInput(DocCreateInput, body);
    const config = await safetyConfig(this.prisma);
    const type = config.loaiTaiLieu.find((t) => t.ma === input.loai);
    if (!type) throw new BadRequestException(`Loại tài liệu "${input.loai}" không có trong cấu hình an toàn.`);
    if (input.hangMucId) await this.assertWbs(scoped, projectId, input.hangMucId);
    const id = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.safetyDocument.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const doc = await tx.safetyDocument.create({
        data: { projectId, seq, number: numberOf('ATD', seq), docType: type.ma, title: input.ten, wbsNodeId: input.hangMucId ?? null, createdById: me.userId },
      });
      const version = await tx.safetyDocumentVersion.create({ data: { projectId, documentId: doc.id, version: 1, summary: input.tomTat || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: doc.id, action: 'TAO', projectId, userId: me.userId, after: { ...doc, phienBan: version } });
      return doc.id;
    });
    return this.documentOut(scoped, id);
  }

  @Get('an-toan/tai-lieu/:id')
  async getDocument(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.documentOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', doc.projectId);
    return this.documentOut(scoped, id);
  }

  /** Sửa tên, hạng mục và tóm tắt của phiên bản đang soạn (NHAP). Bản đã gửi, đã duyệt không sửa đè. */
  @Patch('an-toan/tai-lieu/:id')
  async patchDocument(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.documentOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', doc.projectId);
    const input = parseInput(DocPatchInput, body);
    const draft = doc.versions.find((v) => v.status === 'NHAP');
    if (!draft) {
      throw new ConflictException(
        doc.versions.some((v) => v.status === 'CHO_DUYET')
          ? 'Tài liệu đang chờ duyệt, không sửa được. Người duyệt trả lại thì mới sửa.'
          : 'Tài liệu đã duyệt hoặc hết hiệu lực, không sửa đè. Hãy tạo phiên bản mới.',
      );
    }
    if (input.hangMucId) await this.assertWbs(scoped, doc.projectId, input.hangMucId);
    await scoped.$transaction(async (tx) => {
      const after = await tx.safetyDocument.update({
        where: { id },
        data: { ...(input.ten !== undefined ? { title: input.ten } : {}), ...(input.hangMucId !== undefined ? { wbsNodeId: input.hangMucId } : {}) },
      });
      const afterVersion = input.tomTat !== undefined ? await tx.safetyDocumentVersion.update({ where: { id: draft.id }, data: { summary: input.tomTat || null } }) : draft;
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: id, action: 'SUA', projectId: doc.projectId, userId: me.userId, before: { ten: doc.title, hangMucId: doc.wbsNodeId, tomTat: draft.summary }, after: { ten: after.title, hangMucId: after.wbsNodeId, tomTat: afterVersion.summary } });
    });
    return this.documentOut(scoped, id);
  }

  /** Sửa tài liệu đã duyệt (hoặc đã hết hiệu lực) = tạo phiên bản mới ở trạng thái nháp; bản cũ giữ nguyên đến khi bản mới được duyệt. */
  @Post('an-toan/tai-lieu/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.documentOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', doc.projectId);
    const input = parseInput(NewVersionInput, body ?? {});
    if (doc.versions.some((v) => v.status === 'NHAP' || v.status === 'CHO_DUYET')) {
      throw new ConflictException('Tài liệu đã có một phiên bản đang soạn hoặc chờ duyệt.');
    }
    const last = doc.versions.reduce((m, v) => Math.max(m, v.version), 0);
    try {
      await scoped.$transaction(async (tx) => {
        const v = await tx.safetyDocumentVersion.create({ data: { projectId: doc.projectId, documentId: id, version: last + 1, summary: input.tomTat || null, createdById: me.userId } });
        await writeAudit(tx, { entityType: 'SafetyDocumentVersion', entityId: v.id, action: 'TAO_PHIEN_BAN', projectId: doc.projectId, userId: me.userId, after: v });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Tài liệu đã có một phiên bản đang soạn hoặc chờ duyệt.');
      throw error;
    }
    return this.documentOut(scoped, id);
  }

  @Post('an-toan/tai-lieu/phien-ban/:versionId/gui-duyet')
  async submit(@CurrentUser() me: UserContext, @Param('versionId') versionId: string) {
    const { scoped, version } = await this.versionFor(me, versionId, 'AN_TOAN_TAI_LIEU_SUA');
    if (version.status !== 'NHAP') throw new ConflictException('Chỉ gửi duyệt được phiên bản đang soạn.');
    await this.transition(scoped, me, version, { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date() }, 'GUI_DUYET');
    return this.documentOut(scoped, version.documentId);
  }

  /** Duyệt: người lập, người gửi không tự duyệt (IAM-02). Bản đang hiệu lực trước đó chuyển HET_HIEU_LUC. */
  @Post('an-toan/tai-lieu/phien-ban/:versionId/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('versionId') versionId: string) {
    const { scoped, version } = await this.versionFor(me, versionId, 'AN_TOAN_TAI_LIEU_SUA');
    if (version.status !== 'CHO_DUYET') throw new ConflictException('Chỉ duyệt được phiên bản đang chờ duyệt.');
    requireDifferentApprover(version.createdById, me.userId);
    requireDifferentApprover(version.submittedById, me.userId);
    const now = new Date();
    await scoped.$transaction(async (tx) => {
      const previous = await tx.safetyDocumentVersion.findFirst({ where: { documentId: version.documentId, status: 'DA_DUYET' } });
      if (previous) {
        const expired = await tx.safetyDocumentVersion.update({ where: { id: previous.id }, data: { status: 'HET_HIEU_LUC', expiredAt: now } });
        await writeAudit(tx, { entityType: 'SafetyDocumentVersion', entityId: previous.id, action: 'HET_HIEU_LUC', projectId: version.projectId, userId: me.userId, before: previous, after: expired });
      }
      const after = await tx.safetyDocumentVersion.update({ where: { id: version.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: now } });
      await writeAudit(tx, { entityType: 'SafetyDocumentVersion', entityId: version.id, action: 'DUYET', projectId: version.projectId, userId: me.userId, before: version, after });
    });
    return this.documentOut(scoped, version.documentId);
  }

  @Post('an-toan/tai-lieu/phien-ban/:versionId/tra-lai')
  async returnVersion(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const { scoped, version } = await this.versionFor(me, versionId, 'AN_TOAN_TAI_LIEU_SUA');
    const input = parseInput(ReasonInput, body);
    if (version.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được phiên bản đang chờ duyệt.');
    await this.transition(scoped, me, version, { status: 'NHAP', submittedById: null, submittedAt: null }, 'TRA_LAI', input.lyDo);
    return this.documentOut(scoped, version.documentId);
  }

  /** Đánh dấu bản đang hiệu lực hết hiệu lực (ví dụ dự án đổi biện pháp, tài liệu không còn dùng) — có lý do. */
  @Post('an-toan/tai-lieu/phien-ban/:versionId/het-hieu-luc')
  async expire(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const { scoped, version } = await this.versionFor(me, versionId, 'AN_TOAN_TAI_LIEU_SUA');
    const input = parseInput(ReasonInput, body);
    if (version.status !== 'DA_DUYET') throw new ConflictException('Chỉ phiên bản đang hiệu lực mới đánh dấu hết hiệu lực được.');
    await this.transition(scoped, me, version, { status: 'HET_HIEU_LUC', expiredAt: new Date() }, 'HET_HIEU_LUC', input.lyDo);
    return this.documentOut(scoped, version.documentId);
  }

  /** Ghi nhận bên ngoài đã chấp thuận phiên bản (đang chờ duyệt hoặc đã duyệt); văn bản chấp thuận đính kèm vào dòng trả về. */
  @Post('an-toan/tai-lieu/phien-ban/:versionId/chap-thuan-ngoai')
  async recordExternal(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const { scoped, version } = await this.versionFor(me, versionId, 'AN_TOAN_TAI_LIEU_SUA');
    const input = parseInput(ExternalApprovalInput, body);
    if (version.status !== 'CHO_DUYET' && version.status !== 'DA_DUYET') {
      throw new ConflictException('Chỉ ghi nhận chấp thuận bên ngoài cho phiên bản đang chờ duyệt hoặc đã duyệt.');
    }
    if (input.ngay.getTime() > today().getTime()) throw new BadRequestException('Ngày chấp thuận không được sau hôm nay.');
    const row = await scoped.$transaction(async (tx) => {
      const created = await tx.safetyDocumentExternalApproval.create({
        data: {
          projectId: version.projectId,
          versionId: version.id,
          party: input.ben,
          partyName: input.tenBen || null,
          approvedOn: input.ngay,
          reference: input.soVanBan || null,
          note: input.ghiChu || null,
          recordedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'SafetyDocumentExternalApproval', entityId: created.id, action: 'GHI_NHAN_CHAP_THUAN', projectId: version.projectId, userId: me.userId, after: created });
      return created;
    });
    return { id: row.id, doiTuongDinhKem: 'SafetyDocumentExternalApproval', taiLieu: await this.documentOut(scoped, version.documentId) };
  }

  // ---------------------------------------------------------------- Phụ trợ

  /** Đọc thư viện, cấu hình: người có AN_TOAN_XEM ở ít nhất một dự án, hoặc người cấu hình an toàn. */
  private requireLibraryRead(me: UserContext) {
    if (!canAnywhere(me, 'AN_TOAN_XEM') && !can(me, 'AN_TOAN_CAU_HINH', null)) {
      throw new ForbiddenException('Bạn không có quyền xem danh mục an toàn (cần quyền AN_TOAN_XEM).');
    }
  }

  private async assertRefs(hazardIds?: string[], workTypeIds?: string[]) {
    if (hazardIds?.length) {
      const n = await this.prisma.hazard.count({ where: { id: { in: hazardIds } } });
      if (n !== hazardIds.length) throw new BadRequestException('Có mối nguy không tồn tại trong thư viện.');
    }
    if (workTypeIds?.length) {
      const n = await this.prisma.hazardousWorkType.count({ where: { id: { in: workTypeIds } } });
      if (n !== workTypeIds.length) throw new BadRequestException('Có loại việc nguy hiểm không tồn tại.');
    }
  }

  private async assertCertTypes(codes?: string[]) {
    if (!codes?.length) return;
    const known = new Set((await nhanSuConfig(this.prisma)).loaiChungChi.map((t) => t.ma));
    const unknown = codes.filter((c) => !known.has(c));
    if (unknown.length) throw new BadRequestException(`Loại chứng chỉ không có trong cấu hình nhân sự: ${unknown.join(', ')}.`);
  }

  private async assertWbs(scoped: ScopedPrisma, projectId: string, wbsNodeId: string) {
    const node = await scoped.wbsNode.findFirst({ where: { id: wbsNodeId, projectId }, select: { id: true } });
    if (!node) throw new BadRequestException('Hạng mục không thuộc dự án.');
  }

  private async findOr404<T>(load: () => Promise<T | null>, id: string, what: string): Promise<T> {
    const row = zUuid.safeParse(id).success ? await load() : null;
    if (!row) throw new NotFoundException(`Không tìm thấy ${what}.`);
    return row;
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async documentOr404(scoped: ScopedPrisma, id: string) {
    const doc = zUuid.safeParse(id).success ? await scoped.safetyDocument.findUnique({ where: { id }, include: { versions: true } }) : null;
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu an toàn.');
    return doc;
  }

  private async documentOut(scoped: ScopedPrisma, id: string) {
    const doc = await scoped.safetyDocument.findUnique({ where: { id }, include: { versions: { include: { externalApprovals: true } } } });
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu an toàn.');
    const config = await safetyConfig(this.prisma);
    return documentView(doc, config.loaiTaiLieu.find((t) => t.ma === doc.docType)?.ten ?? null);
  }

  private async versionFor(me: UserContext, versionId: string, permission: 'AN_TOAN_TAI_LIEU_SUA') {
    const scoped = this.prisma.forUser(me);
    const version = zUuid.safeParse(versionId).success ? await scoped.safetyDocumentVersion.findUnique({ where: { id: versionId } }) : null;
    if (!version) throw new NotFoundException('Không tìm thấy phiên bản tài liệu an toàn.');
    requirePermission(me, permission, version.projectId);
    return { scoped, version };
  }

  private async transition(
    scoped: ScopedPrisma,
    me: UserContext,
    version: SafetyDocumentVersion,
    data: Partial<Pick<SafetyDocumentVersion, 'status' | 'submittedById' | 'submittedAt' | 'expiredAt'>>,
    action: string,
    reason?: string,
  ) {
    await scoped.$transaction(async (tx) => {
      const after = await tx.safetyDocumentVersion.update({ where: { id: version.id }, data });
      await writeAudit(tx, { entityType: 'SafetyDocumentVersion', entityId: version.id, action, projectId: version.projectId, userId: me.userId, before: version, after: reason ? { ...after, lyDo: reason } : after });
    });
  }
}

/** Tham số đã được nhập chưa: có ít nhất một khóa khác null/rỗng. Trống thì quy tắc không cảnh báo, không tính hạn (kiểm thử M23 số 7). */
export function paramsEntered(params: unknown): boolean {
  if (!params || typeof params !== 'object') return false;
  return Object.values(params as Record<string, unknown>).some((v) => {
    if (v === null || v === undefined) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === 'object') return Object.keys(v as object).length > 0;
    if (typeof v === 'string') return v.trim().length > 0;
    return true;
  });
}
