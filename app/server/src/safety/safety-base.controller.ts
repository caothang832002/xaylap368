// M23-1 (docs/56 mục 3.1, 3.2, 3.3, 4.8, 4.9, 5): nền an toàn lao động — API.
//  - Cấu hình `anToan` (AN_TOAN_CAU_HINH toàn công ty).
//  - Thư viện toàn công ty: chủ đề họp (SafetyTopic), mối nguy (Hazard), loại việc nguy hiểm (HazardousWorkType). Cờ "yêu cầu nghiêm
//    ngặt" (PL-68) chỉ người có QUY_TAC_PHAP_LY_SUA (pháp chế) đặt — phần mềm không tự suy.
//  - Hồ sơ an toàn dự án: người phụ trách an toàn (KeyPersonnel PHU_TRACH_AN_TOAN có tài khoản và khoảng ngày — PL-08), tài liệu an toàn
//    có phiên bản (sửa bản đã duyệt = phiên bản mới, giữ bản cũ), ghi nhận chấp thuận bên ngoài kèm tệp.
//  - Trạng thái ba quy tắc PL-67, PL-68, PL-69 (CANH_BAO, CHUA_DOI_CHIEU, tham số trống → "chưa có quy định được nhập").
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser). Không quy tắc pháp lý nào của M23 ở CHAN.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { HazardGroup, Role } from '../generated/prisma/enums.js';
import type { SafetyDocument } from '../generated/prisma/client.js';
import { LABOR_SETTING_KEY, laborConfigOf } from '../labor/labor-calc.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  DEFAULT_SAFETY_CONFIG,
  keyPersonActiveOn,
  NO_REGULATION_TEXT,
  ruleParamsEntered,
  SAFETY_RULE_CODES,
  SAFETY_SETTING_KEY,
  safetyConfig,
  SafetyConfigInput,
} from './safety-config.js';

const zCode = z
  .string()
  .trim()
  .min(1, 'Mã không được để trống.')
  .max(40, 'Mã tối đa 40 ký tự.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.');
const zText = (max: number) => z.string().trim().min(1, 'Không được để trống.').max(max);
const zOptText = (max: number) => z.string().trim().max(max).nullable().optional();
const uniqueList = <T extends z.ZodType>(item: T, label: string) =>
  z.array(item).max(100).refine((a) => new Set(a as unknown[]).size === a.length, `${label} không được trùng nhau.`);

const TopicInput = z.object({
  ma: zCode,
  tieuDe: zText(200),
  noiDung: zText(5000),
  moiNguyIds: uniqueList(zUuid, 'Mối nguy').optional(),
  loaiViecIds: uniqueList(zUuid, 'Loại việc').optional(),
  dangDung: z.boolean().optional(),
});
const TopicPatch = TopicInput.partial().omit({ ma: true }).strict();

const HazardInput = z.object({
  ma: zCode,
  ten: zText(200),
  nhom: z.enum(Object.values(HazardGroup) as [HazardGroup, ...HazardGroup[]]),
  bienPhapGoiY: z.array(zText(500)).max(50).optional(),
  dangDung: z.boolean().optional(),
});
const HazardPatch = HazardInput.partial().omit({ ma: true }).strict();

const zRole = z.enum(Object.values(Role) as [Role, ...Role[]]);
const WorkTypeInput = z.object({
  ma: zCode,
  ten: zText(200),
  canPhanTichRuiRo: z.boolean().optional(),
  canGiayPhep: z.boolean().optional(),
  vaiTroCapGiayPhep: uniqueList(zRole, 'Vai trò').min(1, 'Cần ít nhất một vai trò được cấp giấy phép.').optional(),
  thoiHanToiDaGio: z.number().int().min(1).max(168).nullable().optional(),
  mauKiemTruocKhiLamId: zUuid.nullable().optional(),
  loaiChungChiYeuCau: uniqueList(zText(60), 'Loại chứng chỉ').optional(),
  canThietBiConKiemDinh: z.boolean().optional(),
  yeuCauNghiemNgat: z.boolean().optional(),
  dangDung: z.boolean().optional(),
});
const WorkTypePatch = WorkTypeInput.partial().omit({ ma: true }).strict();

const DocInput = z.object({ loai: zText(40), ten: zText(300), hangMucId: zUuid.nullable().optional(), ghiChu: zOptText(2000) });
const DocPatch = DocInput.partial().strict();
const ReasonInput = z.object({ lyDo: zText(1000) });
const AcceptInput = z.object({
  ben: z.enum(['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'KHAC']),
  tenBen: zText(300),
  ngay: zDate,
  soVanBan: zOptText(200),
  tepId: zUuid.nullable().optional(),
});

const DEFAULT_ISSUER_ROLES: Role[] = ['CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG'];
const numberOf = (seq: number) => `ATD-${String(seq).padStart(4, '0')}`;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

@Controller()
export class SafetyBaseController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
  ) {}

  // ---------------------------------------------------------------- Cấu hình `anToan` và trạng thái quy tắc pháp lý

  @Get('an-toan/cau-hinh')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireViewLibrary(me);
    return { ...(await safetyConfig(this.prisma)), macDinh: DEFAULT_SAFETY_CONFIG, quyTacPhapLy: await this.ruleStatus() };
  }

  @Put('an-toan/cau-hinh')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const value = parseInput(SafetyConfigInput, body);
    const trades = new Set(laborConfigOf((await this.prisma.appSetting.findUnique({ where: { key: LABOR_SETTING_KEY } }))?.value).danhMucNghe);
    const unknown = value.ngheCanTheAnToan.filter((t) => !trades.has(t));
    if (unknown.length) throw new BadRequestException(`Nghề không có trong danh mục nghề của chấm công: ${unknown.join(', ')}.`);
    const before = await safetyConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: SAFETY_SETTING_KEY }, create: { key: SAFETY_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: SAFETY_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  /** PL-67, PL-68, PL-69: luôn chỉ cảnh báo; tham số trống thì màn hình ghi "chưa có quy định được nhập" (docs/56 mục 7 số 7). */
  private async ruleStatus() {
    const rows = await this.rules.currentRules([...SAFETY_RULE_CODES]);
    return SAFETY_RULE_CODES.map((code) => {
      const r = rows.filter((x) => x.code === code).sort((a, b) => b.version - a.version)[0];
      const entered = r ? ruleParamsEntered(r.params) : false;
      return {
        ma: code,
        phienBan: r?.version ?? null,
        cachXuLy: r?.action ?? null,
        trangThaiPhapLy: r?.legalStatus ?? null,
        daNhapThamSo: entered,
        ghiChu: entered ? null : NO_REGULATION_TEXT,
      };
    });
  }

  // ---------------------------------------------------------------- Thư viện chủ đề họp

  @Get('an-toan/chu-de')
  async topics(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireViewLibrary(me);
    const rows = await this.prisma.safetyTopic.findMany({ where: all === '1' ? {} : { active: true }, orderBy: { code: 'asc' } });
    return rows.map((r) => this.topicOut(r));
  }

  @Post('an-toan/chu-de')
  async createTopic(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(TopicInput, body);
    await this.checkRefs(input.moiNguyIds, input.loaiViecIds);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const r = await tx.safetyTopic.create({
          data: { code: input.ma, title: input.tieuDe, content: input.noiDung, hazardIds: input.moiNguyIds ?? [], workTypeIds: input.loaiViecIds ?? [], active: input.dangDung ?? true, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'SafetyTopic', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.topicOut(row);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã chủ đề ${input.ma} đã có.`);
      throw error;
    }
  }

  @Patch('an-toan/chu-de/:id')
  async updateTopic(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const before = zUuid.safeParse(id).success ? await this.prisma.safetyTopic.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy chủ đề họp.');
    const input = parseInput(TopicPatch, body);
    await this.checkRefs(input.moiNguyIds, input.loaiViecIds);
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.safetyTopic.update({
        where: { id },
        data: { title: input.tieuDe, content: input.noiDung, hazardIds: input.moiNguyIds, workTypeIds: input.loaiViecIds, active: input.dangDung },
      });
      await writeAudit(tx, { entityType: 'SafetyTopic', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.topicOut(after);
  }

  private topicOut(r: { id: string; code: string; title: string; content: string; hazardIds: string[]; workTypeIds: string[]; active: boolean }) {
    return { id: r.id, ma: r.code, tieuDe: r.title, noiDung: r.content, moiNguyIds: r.hazardIds, loaiViecIds: r.workTypeIds, dangDung: r.active };
  }

  private async checkRefs(hazardIds?: string[], workTypeIds?: string[]) {
    if (hazardIds?.length && (await this.prisma.hazard.count({ where: { id: { in: hazardIds } } })) !== hazardIds.length) {
      throw new BadRequestException('Có mối nguy không tồn tại trong thư viện.');
    }
    if (workTypeIds?.length && (await this.prisma.hazardousWorkType.count({ where: { id: { in: workTypeIds } } })) !== workTypeIds.length) {
      throw new BadRequestException('Có loại việc nguy hiểm không tồn tại trong danh mục.');
    }
  }

  // ---------------------------------------------------------------- Thư viện mối nguy

  @Get('an-toan/moi-nguy')
  async hazards(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireViewLibrary(me);
    const rows = await this.prisma.hazard.findMany({ where: all === '1' ? {} : { active: true }, orderBy: [{ group: 'asc' }, { code: 'asc' }] });
    return rows.map((r) => this.hazardOut(r));
  }

  @Post('an-toan/moi-nguy')
  async createHazard(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(HazardInput, body);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const r = await tx.hazard.create({ data: { code: input.ma, name: input.ten, group: input.nhom, suggestedControls: input.bienPhapGoiY ?? [], active: input.dangDung ?? true, createdById: me.userId } });
        await writeAudit(tx, { entityType: 'Hazard', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.hazardOut(row);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã mối nguy ${input.ma} đã có.`);
      throw error;
    }
  }

  @Patch('an-toan/moi-nguy/:id')
  async updateHazard(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const before = zUuid.safeParse(id).success ? await this.prisma.hazard.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy mối nguy.');
    const input = parseInput(HazardPatch, body);
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.hazard.update({ where: { id }, data: { name: input.ten, group: input.nhom, suggestedControls: input.bienPhapGoiY, active: input.dangDung } });
      await writeAudit(tx, { entityType: 'Hazard', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.hazardOut(after);
  }

  private hazardOut(r: { id: string; code: string; name: string; group: HazardGroup; suggestedControls: string[]; active: boolean }) {
    return { id: r.id, ma: r.code, ten: r.name, nhom: r.group, bienPhapGoiY: r.suggestedControls, dangDung: r.active };
  }

  // ---------------------------------------------------------------- Loại việc nguy hiểm

  @Get('an-toan/loai-viec-nguy-hiem')
  async workTypes(@CurrentUser() me: UserContext, @Query('tatCa') all?: string) {
    this.requireViewLibrary(me);
    const rows = await this.prisma.hazardousWorkType.findMany({ where: all === '1' ? {} : { active: true }, orderBy: { code: 'asc' } });
    return rows.map((r) => this.workTypeOut(r));
  }

  @Post('an-toan/loai-viec-nguy-hiem')
  async createWorkType(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    const input = parseInput(WorkTypeInput, body);
    if (input.yeuCauNghiemNgat) this.requireLegalFlag(me);
    await this.checkCertTypes(input.loaiChungChiYeuCau);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const r = await tx.hazardousWorkType.create({
          data: {
            code: input.ma,
            name: input.ten,
            needsJha: input.canPhanTichRuiRo ?? true,
            needsPermit: input.canGiayPhep ?? true,
            issuerRoles: input.vaiTroCapGiayPhep ?? DEFAULT_ISSUER_ROLES,
            maxPermitHours: input.thoiHanToiDaGio ?? null,
            preCheckTemplateId: input.mauKiemTruocKhiLamId ?? null,
            requiredCertTypes: input.loaiChungChiYeuCau ?? [],
            needsInspectedEquipment: input.canThietBiConKiemDinh ?? true,
            strictRegulated: input.yeuCauNghiemNgat ?? false,
            active: input.dangDung ?? true,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'HazardousWorkType', entityId: r.id, action: 'TAO', projectId: null, userId: me.userId, after: r });
        return r;
      });
      return this.workTypeOut(row);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`Mã loại việc ${input.ma} đã có.`);
      throw error;
    }
  }

  @Patch('an-toan/loai-viec-nguy-hiem/:id')
  async updateWorkType(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(WorkTypePatch, body);
    const before = zUuid.safeParse(id).success ? await this.prisma.hazardousWorkType.findUnique({ where: { id } }) : null;
    if (!before) throw new NotFoundException('Không tìm thấy loại việc nguy hiểm.');
    const onlyFlag = Object.keys(input).every((k) => k === 'yeuCauNghiemNgat');
    // Pháp chế đặt cờ PL-68 mà không cần quyền cấu hình an toàn; mọi trường khác cần AN_TOAN_CAU_HINH.
    if (!onlyFlag) requirePermission(me, 'AN_TOAN_CAU_HINH', null);
    if (input.yeuCauNghiemNgat !== undefined && input.yeuCauNghiemNgat !== before.strictRegulated) this.requireLegalFlag(me);
    await this.checkCertTypes(input.loaiChungChiYeuCau);
    const after = await this.prisma.$transaction(async (tx) => {
      const r = await tx.hazardousWorkType.update({
        where: { id },
        data: {
          name: input.ten,
          needsJha: input.canPhanTichRuiRo,
          needsPermit: input.canGiayPhep,
          issuerRoles: input.vaiTroCapGiayPhep,
          maxPermitHours: input.thoiHanToiDaGio,
          preCheckTemplateId: input.mauKiemTruocKhiLamId,
          requiredCertTypes: input.loaiChungChiYeuCau,
          needsInspectedEquipment: input.canThietBiConKiemDinh,
          strictRegulated: input.yeuCauNghiemNgat,
          active: input.dangDung,
        },
      });
      await writeAudit(tx, { entityType: 'HazardousWorkType', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before, after: r });
      return r;
    });
    return this.workTypeOut(after);
  }

  private requireLegalFlag(me: UserContext) {
    if (!can(me, 'QUY_TAC_PHAP_LY_SUA', null)) {
      throw new ForbiddenException('Cờ "yêu cầu nghiêm ngặt" (PL-68) chỉ pháp chế đặt (cần quyền QUY_TAC_PHAP_LY_SUA).');
    }
  }

  private async checkCertTypes(codes?: string[]) {
    if (!codes?.length) return;
    const known = new Set((await nhanSuConfig(this.prisma)).loaiChungChi.map((c) => c.ma));
    const unknown = codes.filter((c) => !known.has(c));
    if (unknown.length) throw new BadRequestException(`Loại chứng chỉ không có trong cấu hình nhân sự: ${unknown.join(', ')}.`);
  }

  private workTypeOut(r: {
    id: string; code: string; name: string; needsJha: boolean; needsPermit: boolean; issuerRoles: Role[]; maxPermitHours: number | null; preCheckTemplateId: string | null;
    requiredCertTypes: string[]; needsInspectedEquipment: boolean; strictRegulated: boolean; active: boolean;
  }) {
    return {
      id: r.id, ma: r.code, ten: r.name, canPhanTichRuiRo: r.needsJha, canGiayPhep: r.needsPermit, vaiTroCapGiayPhep: r.issuerRoles, thoiHanToiDaGio: r.maxPermitHours,
      mauKiemTruocKhiLamId: r.preCheckTemplateId, loaiChungChiYeuCau: r.requiredCertTypes, canThietBiConKiemDinh: r.needsInspectedEquipment, yeuCauNghiemNgat: r.strictRegulated, dangDung: r.active,
    };
  }

  /** Thư viện là cấu hình toàn công ty: ai xem an toàn ở bất kỳ dự án nào (hoặc cấu hình an toàn) đều đọc được. */
  private requireViewLibrary(me: UserContext) {
    if (!canAnywhere(me, 'AN_TOAN_XEM') && !can(me, 'AN_TOAN_CAU_HINH', null)) {
      throw new ForbiddenException('Bạn không có quyền xem danh mục an toàn (cần quyền AN_TOAN_XEM).');
    }
  }

  // ---------------------------------------------------------------- Hồ sơ an toàn dự án

  /** Người phụ trách an toàn (KeyPersonnel PHU_TRACH_AN_TOAN), tài liệu hiện hành, cảnh báo đầu trang (PL-08, tài liệu bắt buộc chưa duyệt). */
  @Get('du-an/:projectId/an-toan/ho-so')
  async profile(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const config = await safetyConfig(this.prisma);
    const people = await scoped.keyPersonnel.findMany({ where: { projectId, role: 'PHU_TRACH_AN_TOAN' }, orderBy: [{ fromDate: 'asc' }, { personName: 'asc' }] });
    const nguoiPhuTrach = people.map((p) => ({
      id: p.id, hoTen: p.personName, taiKhoanId: p.userId, tuNgay: iso(p.fromDate), denNgay: iso(p.toDate), conHieuLuc: keyPersonActiveOn(p, at),
    }));
    const docs = await this.currentDocuments(scoped, projectId);
    const canhBao: { ma: string; noiDung: string }[] = [];
    if (!nguoiPhuTrach.some((p) => p.conHieuLuc)) {
      // PL-08 (CHUA-DOI-CHIEU, chỉ cảnh báo): dự án chưa có người phụ trách an toàn còn hiệu lực tại ngày xem.
      canhBao.push({ ma: 'PL-08', noiDung: 'Dự án chưa có người phụ trách an toàn còn hiệu lực (nhập ở Nhân sự chủ chốt, vai trò Phụ trách an toàn).' });
    }
    for (const t of config.loaiTaiLieu.filter((x) => x.batBuoc)) {
      if (!docs.some((d) => d.docType === t.ma && d.status === 'DA_DUYET')) {
        canhBao.push({ ma: 'TAI_LIEU_BAT_BUOC', noiDung: `Chưa có bản đã duyệt của tài liệu bắt buộc: ${t.ten}.` });
      }
    }
    return { duAnId: projectId, ngay: iso(at), nguoiPhuTrach, taiLieu: docs.map((d) => this.docOut(d, config)), canhBao };
  }

  // ---------------------------------------------------------------- Tài liệu an toàn (ATD-0001), có phiên bản

  @Get('du-an/:projectId/an-toan/tai-lieu')
  async documents(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('tatCaPhienBan') allVersions?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const config = await safetyConfig(this.prisma);
    const rows =
      allVersions === '1'
        ? await scoped.safetyDocument.findMany({ where: { projectId }, orderBy: [{ seq: 'asc' }, { version: 'desc' }] })
        : await this.currentDocuments(scoped, projectId);
    return rows.map((d) => this.docOut(d, config));
  }

  @Get('an-toan/tai-lieu/:id')
  async document(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.docOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_XEM', doc.projectId);
    const config = await safetyConfig(this.prisma);
    const versions = await scoped.safetyDocument.findMany({ where: { projectId: doc.projectId, seq: doc.seq }, orderBy: { version: 'desc' } });
    const acceptances = await scoped.safetyDocumentAcceptance.findMany({ where: { documentId: { in: versions.map((v) => v.id) } }, orderBy: { createdAt: 'asc' } });
    return {
      ...this.docOut(doc, config),
      phienBan: versions.map((v) => ({ id: v.id, phienBan: v.version, trangThai: v.status, ngayDuyet: v.approvedAt })),
      chapThuanBenNgoai: acceptances.map((a) => ({
        id: a.id, taiLieuId: a.documentId, ben: a.party, tenBen: a.partyName, ngay: iso(a.acceptedOn), soVanBan: a.reference, tepId: a.attachmentId, nguoiGhiId: a.recordedById, ghiLuc: a.createdAt,
      })),
    };
  }

  @Post('du-an/:projectId/an-toan/tai-lieu')
  async createDocument(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', projectId);
    const input = parseInput(DocInput, body);
    const config = await safetyConfig(this.prisma);
    this.checkDocType(config.loaiTaiLieu, input.loai);
    await this.checkWbs(scoped, projectId, input.hangMucId);
    const row = await scoped.$transaction(async (tx) => {
      const seq = ((await tx.safetyDocument.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const r = await tx.safetyDocument.create({
        data: { projectId, seq, number: numberOf(seq), version: 1, docType: input.loai, title: input.ten, wbsNodeId: input.hangMucId ?? null, note: input.ghiChu ?? null, createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: r.id, action: 'TAO', projectId, userId: me.userId, after: r });
      return r;
    });
    return this.docOut(row, config);
  }

  @Patch('an-toan/tai-lieu/:id')
  async updateDocument(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.docOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', before.projectId);
    if (before.status !== 'NHAP') throw new ConflictException('Chỉ sửa được bản nháp. Bản đã duyệt muốn sửa thì lập phiên bản mới.');
    const input = parseInput(DocPatch, body);
    const config = await safetyConfig(this.prisma);
    if (input.loai !== undefined) this.checkDocType(config.loaiTaiLieu, input.loai);
    if (input.hangMucId) await this.checkWbs(scoped, before.projectId, input.hangMucId);
    const after = await scoped.$transaction(async (tx) => {
      const r = await tx.safetyDocument.update({ where: { id }, data: { docType: input.loai, title: input.ten, wbsNodeId: input.hangMucId, note: input.ghiChu } });
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: r });
      return r;
    });
    return this.docOut(after, config);
  }

  @Post('an-toan/tai-lieu/:id/gui-duyet')
  async submitDocument(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.transition(me, id, 'NHAP', 'GUI_DUYET', async (tx, doc) => tx.safetyDocument.update({ where: { id: doc.id }, data: { status: 'CHO_DUYET', submittedAt: new Date() } }));
  }

  /** Duyệt nội bộ: người lập không tự duyệt (IAM-02); bản đã duyệt trước đó của cùng tài liệu chuyển HET_HIEU_LUC (giữ lại, không xóa). */
  @Post('an-toan/tai-lieu/:id/duyet')
  async approveDocument(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.transition(me, id, 'CHO_DUYET', 'DUYET', async (tx, doc) => {
      requireDifferentApprover(doc.createdById, me.userId);
      await tx.safetyDocument.updateMany({ where: { projectId: doc.projectId, seq: doc.seq, status: 'DA_DUYET', id: { not: doc.id } }, data: { status: 'HET_HIEU_LUC' } });
      return tx.safetyDocument.update({ where: { id: doc.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
    });
  }

  @Post('an-toan/tai-lieu/:id/tra-lai')
  async rejectDocument(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ReasonInput, body);
    return this.transition(me, id, 'CHO_DUYET', 'TRA_LAI', async (tx, doc) => tx.safetyDocument.update({ where: { id: doc.id }, data: { status: 'NHAP', submittedAt: null } }), input.lyDo);
  }

  @Post('an-toan/tai-lieu/:id/het-hieu-luc')
  async retireDocument(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ReasonInput, body);
    return this.transition(me, id, 'DA_DUYET', 'HET_HIEU_LUC', async (tx, doc) => tx.safetyDocument.update({ where: { id: doc.id }, data: { status: 'HET_HIEU_LUC' } }), input.lyDo);
  }

  /** Sửa bản đã duyệt = phiên bản mới (NHAP, chép nội dung), bản cũ giữ nguyên DA_DUYET cho đến khi bản mới được duyệt. */
  @Post('an-toan/tai-lieu/:id/phien-ban-moi')
  async newVersion(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.docOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', doc.projectId);
    if (doc.status !== 'DA_DUYET') throw new ConflictException('Chỉ lập phiên bản mới từ bản đã duyệt.');
    const config = await safetyConfig(this.prisma);
    try {
      const row = await scoped.$transaction(async (tx) => {
        const open = await tx.safetyDocument.findFirst({ where: { projectId: doc.projectId, seq: doc.seq, status: { in: ['NHAP', 'CHO_DUYET'] } }, select: { version: true } });
        if (open) throw new ConflictException(`Tài liệu ${doc.number} đang có phiên bản ${open.version} chưa duyệt.`);
        const max = (await tx.safetyDocument.aggregate({ where: { projectId: doc.projectId, seq: doc.seq }, _max: { version: true } }))._max.version ?? doc.version;
        const r = await tx.safetyDocument.create({
          data: { projectId: doc.projectId, seq: doc.seq, number: doc.number, version: max + 1, docType: doc.docType, title: doc.title, wbsNodeId: doc.wbsNodeId, note: doc.note, previousId: doc.id, createdById: me.userId },
        });
        await writeAudit(tx, { entityType: 'SafetyDocument', entityId: r.id, action: 'PHIEN_BAN_MOI', projectId: doc.projectId, userId: me.userId, before: doc, after: r });
        return r;
      });
      return this.docOut(row, config);
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException('Phiên bản mới vừa được người khác lập, hãy tải lại.');
      throw error;
    }
  }

  /** Ghi nhận bên ngoài (tư vấn giám sát, chủ đầu tư) đã chấp thuận bản đã duyệt, kèm tệp đã đính vào tài liệu. */
  @Post('an-toan/tai-lieu/:id/chap-thuan')
  async recordAcceptance(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.docOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', doc.projectId);
    if (doc.status !== 'DA_DUYET') throw new ConflictException('Chỉ ghi nhận chấp thuận của bên ngoài cho bản đã duyệt nội bộ.');
    const input = parseInput(AcceptInput, body);
    if (input.tepId) {
      const file = await scoped.attachment.findUnique({ where: { id: input.tepId }, select: { entityType: true, entityId: true } });
      if (!file || file.entityType !== 'SafetyDocument' || file.entityId !== doc.id) throw new BadRequestException('Tệp không thuộc tài liệu an toàn này (đính tệp vào tài liệu trước).');
    }
    return scoped.$transaction(async (tx) => {
      const r = await tx.safetyDocumentAcceptance.create({
        data: { projectId: doc.projectId, documentId: doc.id, party: input.ben, partyName: input.tenBen, acceptedOn: input.ngay, reference: input.soVanBan ?? null, attachmentId: input.tepId ?? null, recordedById: me.userId },
      });
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: doc.id, action: 'GHI_NHAN_CHAP_THUAN', projectId: doc.projectId, userId: me.userId, after: r });
      return { id: r.id, taiLieuId: r.documentId, ben: r.party, tenBen: r.partyName, ngay: iso(r.acceptedOn), soVanBan: r.reference, tepId: r.attachmentId };
    });
  }

  private async transition(
    me: UserContext,
    id: string,
    from: SafetyDocument['status'],
    action: string,
    apply: (tx: ScopedPrisma, doc: SafetyDocument) => Promise<SafetyDocument>,
    reason?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const doc = await this.docOr404(scoped, id);
    requirePermission(me, 'AN_TOAN_TAI_LIEU_SUA', doc.projectId);
    if (doc.status !== from) throw new ConflictException(`Tài liệu đang ở trạng thái ${doc.status}, không thực hiện được thao tác này.`);
    const config = await safetyConfig(this.prisma);
    const after = await scoped.$transaction(async (tx) => {
      const r = await apply(tx as unknown as ScopedPrisma, doc);
      await writeAudit(tx, { entityType: 'SafetyDocument', entityId: id, action, projectId: doc.projectId, userId: me.userId, before: doc, after: reason ? { ...r, lyDo: reason } : r });
      return r;
    });
    return this.docOut(after, config);
  }

  /** Phiên bản hiện hành của mỗi tài liệu: bản đã duyệt mới nhất, không có thì bản mới nhất. */
  private async currentDocuments(scoped: ScopedPrisma, projectId: string) {
    const rows = await scoped.safetyDocument.findMany({ where: { projectId }, orderBy: [{ seq: 'asc' }, { version: 'desc' }] });
    const bySeq = new Map<number, SafetyDocument>();
    for (const r of rows) {
      const cur = bySeq.get(r.seq);
      if (!cur || (cur.status !== 'DA_DUYET' && r.status === 'DA_DUYET')) bySeq.set(r.seq, r);
    }
    return [...bySeq.values()];
  }

  private docOut(d: SafetyDocument, config: { loaiTaiLieu: { ma: string; ten: string; batBuoc: boolean }[] }) {
    const type = config.loaiTaiLieu.find((t) => t.ma === d.docType);
    return {
      id: d.id, duAnId: d.projectId, so: d.number, phienBan: d.version, loai: d.docType, tenLoai: type?.ten ?? d.docType, batBuoc: type?.batBuoc ?? false, ten: d.title, trangThai: d.status,
      hangMucId: d.wbsNodeId, ghiChu: d.note, phienBanTruocId: d.previousId, nguoiLapId: d.createdById, guiDuyetLuc: d.submittedAt, nguoiDuyetId: d.approvedById, duyetLuc: d.approvedAt, taoLuc: d.createdAt,
    };
  }

  private checkDocType(types: { ma: string }[], code: string) {
    if (!types.some((t) => t.ma === code)) throw new BadRequestException(`Loại tài liệu ${code} không có trong cấu hình an toàn.`);
  }

  private async checkWbs(scoped: ScopedPrisma, projectId: string, wbsNodeId?: string | null) {
    if (!wbsNodeId) return;
    const node = await scoped.wbsNode.findUnique({ where: { id: wbsNodeId }, select: { projectId: true } });
    if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async docOr404(scoped: ScopedPrisma, id: string) {
    const doc = zUuid.safeParse(id).success ? await scoped.safetyDocument.findUnique({ where: { id } }) : null;
    if (!doc) throw new NotFoundException('Không tìm thấy tài liệu an toàn.');
    return doc;
  }
}
