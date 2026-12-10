// SX-7 (docs/73): trình tạo biểu mẫu và sổ theo dõi nội bộ của 368 không cần lập trình — phần máy chủ lõi.
// - Định nghĩa (toàn công ty, quyền BIEU_MAU_NOI_BO_CAU_HINH): mã, tên, loại (biểu mẫu / sổ theo dõi), bộ trường (tên, loại, bắt buộc,
//   lựa chọn, danh mục gốc), vai trò được nhập. Đổi bộ trường hoặc vai trò = phiên bản mới; bản ghi cũ giữ phiên bản của nó.
// - Bản ghi (theo dự án): người giữ một vai trò được nhập ở dự án đó (hoặc toàn công ty) lập, sửa khi chưa hủy; hủy phải có lý do.
//   Xem theo quyền xem dự án (DU_AN_XEM) qua lớp lọc phạm vi dự án. Tài khoản ngoài không lập.
// - Danh mục gốc dùng lại: hạng mục WBS của đúng dự án, tổ đội, đối tác — máy chủ kiểm tồn tại, trả tên để hiện.
// - SX-7b: biểu mẫu bật "cần duyệt" (`canDuyet`, cấu hình của từng biểu mẫu) thì bản ghi đi luồng duyệt chung M14, loại BIEU_MAU_NOI_BO:
//   NHAP → (trình) CHO_DUYET → (duyệt xong mọi cấp) DA_DUYET; trả lại hoặc rút trình về NHAP. Bản ghi CHO_DUYET, DA_DUYET bị khóa (không sửa,
//   không hủy; muốn sửa bản đang chờ thì rút trình). Bộ chung kiểm ai duyệt được, tách nhiệm vụ (người lập, người trình không tự duyệt).
// - SX-7d: xuất Excel sổ theo dõi của một biểu mẫu trong dự án (ai xem được dự án thì xuất được; không có trường tiền nên không phải
//   đường xuất nhạy cảm — xem NON_SENSITIVE_EXPORTS; vẫn ghi nhật ký hệ thống).
// - Màn hình là SX-7c, SX-7d. Mọi thay đổi ghi nhật ký hệ thống.
// - Biểu mẫu pháp định (docs/10) KHÔNG dựng bằng trình này.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { writeTableXlsx, type ExportColumn } from '../boq/excel.js';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { BRANCH_DECISION_FIELDS, branchDecisionOf, cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { InternalForm, InternalFormEntry, InternalFormVersion } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  ENTRY_STATUS_LABELS, FORM_KINDS, VersionInput, canEnter, checkValues, definitionErrors, entryNumberOf, exportCell, exportFields, exportFileName,
  normalizeFields, sameDefinition, vnDateTimeText, type CatalogRef, type FieldDef, type StoredValue,
} from './internal-form-calc.js';

const FormInput = z
  .object({
    ma: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9-]{1,19}$/, 'Mã biểu mẫu gồm chữ in hoa không dấu, số, gạch ngang, 2–20 ký tự, bắt đầu bằng chữ.'),
    ten: z.string().trim().min(1, 'Phải ghi tên biểu mẫu.').max(200),
    loai: z.enum(FORM_KINDS),
    moTa: z.string().trim().max(2000).nullable().optional(),
    canDuyet: z.boolean().optional(),
  })
  .extend(VersionInput.shape)
  .strict();

const FormUpdateInput = z
  .object({
    ten: z.string().trim().min(1, 'Phải ghi tên biểu mẫu.').max(200),
    moTa: z.string().trim().max(2000).nullable().optional(),
    dangDung: z.boolean(),
    /** SX-7b: bỏ trống thì giữ như cũ. Đổi không lập phiên bản mới; bản ghi đang chờ duyệt, đã duyệt giữ nguyên. */
    canDuyet: z.boolean().optional(),
  })
  .extend(VersionInput.shape)
  .strict();

const EntryInput = z.object({ giaTri: z.record(z.string(), z.unknown()) }).strict();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(2000) }).strict();
const DecideInput = z.object({ thayCho: zUuid.nullable().optional(), yKien: z.string().trim().max(2000).nullable().optional(), ...BRANCH_DECISION_FIELDS }).strict();
const ReturnInput = z.object({ lyDo: z.string().trim().min(1, 'Trả lại phải ghi lý do.').max(2000), thayCho: zUuid.nullable().optional(), ...BRANCH_DECISION_FIELDS }).strict();

const DOC = 'BIEU_MAU_NOI_BO' as const;

/** SX-7b: thông tin chứng từ đưa cho bộ luồng duyệt chung (không có số tiền). */
function entryDocInfo(form: InternalForm, e: InternalFormEntry): DocInfo {
  return { projectId: e.projectId, contractId: null, amount: null, days: null, creatorId: e.createdById, title: `${e.number} — ${form.name}`.slice(0, 300) };
}

function entryLegacy(form: InternalForm, e: InternalFormEntry) {
  return { info: entryDocInfo(form, e), submittedById: e.submittedById, submittedAt: e.submittedAt };
}

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type FormWithVersions = InternalForm & { versions: InternalFormVersion[] };

const fieldsOf = (v: InternalFormVersion) => v.fields as unknown as FieldDef[];
const rolesOf = (v: InternalFormVersion) => v.entryRoles as unknown as string[];

function formView(f: FormWithVersions) {
  const current = f.versions.find((v) => v.version === f.currentVersion) ?? null;
  return {
    id: f.id,
    ma: f.code,
    ten: f.name,
    loai: f.kind,
    moTa: f.description,
    dangDung: f.active,
    canDuyet: f.requiresApproval,
    phienBan: f.currentVersion,
    truong: current ? fieldsOf(current) : [],
    vaiTroNhap: current ? rolesOf(current) : [],
    cacPhienBan: f.versions
      .slice()
      .sort((a, b) => b.version - a.version)
      .map((v) => ({ phienBan: v.version, ngayLap: v.createdAt.toISOString(), soTruong: fieldsOf(v).length })),
  };
}

@Controller()
export class InternalFormsController {
  constructor(private readonly prisma: PrismaService) {}

  private async formOr404(id: string): Promise<FormWithVersions> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy biểu mẫu.');
    const f = await this.prisma.internalForm.findUnique({ where: { id }, include: { versions: true } });
    if (!f) throw new NotFoundException('Không tìm thấy biểu mẫu.');
    return f;
  }

  private checkDefinition(fields: FieldDef[], roles: string[]) {
    const errors = definitionErrors(fields, roles);
    if (errors.length > 0) throw new BadRequestException(errors.join(' '));
  }

  // ---------------------------------------------------------------- định nghĩa

  /** Danh sách biểu mẫu nội bộ (người trong công ty). `?dangDung=1` chỉ lấy biểu mẫu đang dùng. */
  @Get('bieu-mau-noi-bo')
  async listForms(@CurrentUser() me: UserContext, @Query('dangDung') activeOnly?: string) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    const rows = await this.prisma.internalForm.findMany({
      where: activeOnly === '1' ? { active: true } : {},
      orderBy: { code: 'asc' },
      include: { versions: true },
    });
    return rows.map(formView);
  }

  @Get('bieu-mau-noi-bo/:id')
  async getForm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    return formView(await this.formOr404(id));
  }

  @Post('bieu-mau-noi-bo')
  async createForm(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'BIEU_MAU_NOI_BO_CAU_HINH', null);
    const input = parseInput(FormInput, body);
    const fields = normalizeFields(input.truong);
    this.checkDefinition(fields, input.vaiTroNhap);
    if (await this.prisma.internalForm.findUnique({ where: { code: input.ma } })) throw new ConflictException(`Mã biểu mẫu ${input.ma} đã có.`);
    const created = await this.prisma.$transaction(async (tx) => {
      const f = await tx.internalForm.create({
        data: { code: input.ma, name: input.ten, kind: input.loai, description: input.moTa ?? null, currentVersion: 1, requiresApproval: input.canDuyet ?? false, createdById: me.userId },
      });
      await tx.internalFormVersion.create({ data: { formId: f.id, version: 1, fields: fields as object[], entryRoles: input.vaiTroNhap, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'InternalForm', entityId: f.id, action: 'TAO', projectId: null, userId: me.userId, before: null, after: { ...input, truong: fields } });
      return f;
    });
    return formView(await this.formOr404(created.id));
  }

  /** Sửa tên, mô tả, đang dùng; bộ trường hoặc vai trò đổi thì lập phiên bản mới (bản ghi cũ giữ phiên bản cũ). */
  @Put('bieu-mau-noi-bo/:id')
  async updateForm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'BIEU_MAU_NOI_BO_CAU_HINH', null);
    const f = await this.formOr404(id);
    const input = parseInput(FormUpdateInput, body);
    const fields = normalizeFields(input.truong);
    this.checkDefinition(fields, input.vaiTroNhap);
    const current = f.versions.find((v) => v.version === f.currentVersion);
    const changed = !current || !sameDefinition({ truong: fieldsOf(current), vaiTroNhap: rolesOf(current) }, { truong: fields, vaiTroNhap: input.vaiTroNhap });
    await this.prisma.$transaction(async (tx) => {
      const next = changed ? Math.max(0, ...f.versions.map((v) => v.version)) + 1 : f.currentVersion;
      if (changed) {
        await tx.internalFormVersion.create({ data: { formId: f.id, version: next, fields: fields as object[], entryRoles: input.vaiTroNhap, createdById: me.userId } });
      }
      const requiresApproval = input.canDuyet ?? f.requiresApproval;
      await tx.internalForm.update({ where: { id: f.id }, data: { name: input.ten, description: input.moTa ?? null, active: input.dangDung, currentVersion: next, requiresApproval } });
      await writeAudit(tx, {
        entityType: 'InternalForm', entityId: f.id, action: 'SUA', projectId: null, userId: me.userId,
        before: { ten: f.name, dangDung: f.active, phienBan: f.currentVersion, canDuyet: f.requiresApproval }, after: { ten: input.ten, dangDung: input.dangDung, phienBan: next, phienBanMoi: changed, canDuyet: requiresApproval },
      });
    });
    return formView(await this.formOr404(f.id));
  }

  // ---------------------------------------------------------------- bản ghi theo dự án

  private async catalogNames(scoped: ScopedPrisma, projectId: string, refs: CatalogRef[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const ids = (c: CatalogRef['danhMuc']) => [...new Set(refs.filter((r) => r.danhMuc === c).map((r) => r.id))];
    const wbs = ids('HANG_MUC');
    if (wbs.length) for (const n of await scoped.wbsNode.findMany({ where: { projectId, id: { in: wbs } }, select: { id: true, code: true, name: true } })) names.set(`HANG_MUC:${n.id}`, `${n.code} ${n.name}`.trim());
    const crews = ids('TO_DOI');
    if (crews.length) for (const c of await scoped.crew.findMany({ where: { id: { in: crews } }, select: { id: true, name: true } })) names.set(`TO_DOI:${c.id}`, c.name);
    const partners = ids('DOI_TAC');
    if (partners.length) for (const p of await scoped.partner.findMany({ where: { id: { in: partners } }, select: { id: true, name: true } })) names.set(`DOI_TAC:${p.id}`, p.name);
    return names;
  }

  private refsOf(fields: FieldDef[], values: Record<string, StoredValue>): CatalogRef[] {
    return fields
      .filter((f) => f.loai === 'DANH_MUC' && f.danhMuc && typeof values[f.ma] === 'string')
      .map((f) => ({ ma: f.ma, danhMuc: f.danhMuc!, id: values[f.ma] as string }));
  }

  private async validated(scoped: ScopedPrisma, projectId: string, version: InternalFormVersion, raw: Record<string, unknown>) {
    const fields = fieldsOf(version);
    const check = checkValues(fields, raw);
    if (check.errors.length > 0) throw new BadRequestException(check.errors.join(' '));
    const names = await this.catalogNames(scoped, projectId, check.refs);
    const missing = check.refs.filter((r) => !names.has(`${r.danhMuc}:${r.id}`));
    if (missing.length > 0) {
      const labels = missing.map((r) => fields.find((f) => f.ma === r.ma)?.nhan ?? r.ma);
      throw new BadRequestException(`Mục đã chọn ở ${labels.map((l) => `"${l}"`).join(', ')} không có trong danh mục${missing.some((r) => r.danhMuc === 'HANG_MUC') ? ' (hạng mục phải thuộc dự án này)' : ''}.`);
    }
    return check.values;
  }

  private async entryView(scoped: ScopedPrisma, me: UserContext, form: InternalForm, e: InternalFormEntry & { version: InternalFormVersion }) {
    const fields = fieldsOf(e.version);
    const values = e.values as Record<string, StoredValue>;
    const names = await this.catalogNames(scoped, e.projectId, this.refsOf(fields, values));
    const enter = canEnter(me.roles, rolesOf(e.version), e.projectId, me.external);
    return {
      id: e.id,
      so: e.number,
      bieuMauId: form.id,
      maBieuMau: form.code,
      tenBieuMau: form.name,
      phienBan: e.version.version,
      trangThai: e.status,
      lyDoHuy: e.cancelReason,
      canDuyet: form.requiresApproval,
      lyDoTraLai: e.returnReason,
      trinhLuc: e.submittedAt?.toISOString() ?? null,
      duyetLuc: e.approvedAt?.toISOString() ?? null,
      truong: fields,
      giaTri: values,
      tenDanhMuc: Object.fromEntries(this.refsOf(fields, values).map((r) => [r.ma, names.get(`${r.danhMuc}:${r.id}`) ?? null])),
      ngayLap: e.createdAt.toISOString(),
      ngaySua: e.updatedAt.toISOString(),
      // SX-7b: duyệt, trả lại do bộ luồng duyệt chung kiểm (màn hình hỏi bộ chung ai đang được chờ), nên không có cờ ở đây.
      thaoTac: {
        sua: enter && e.status === 'NHAP',
        huy: enter && e.status === 'NHAP',
        trinh: enter && e.status === 'NHAP' && form.requiresApproval,
        rutTrinh: enter && e.status === 'CHO_DUYET',
      },
    };
  }

  private async entryOr404(scoped: ScopedPrisma, id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy bản ghi.');
    const e = await scoped.internalFormEntry.findUnique({ where: { id }, include: { version: true } });
    if (!e) throw new NotFoundException('Không tìm thấy bản ghi.');
    const form = await this.prisma.internalForm.findUnique({ where: { id: e.formId } });
    if (!form) throw new NotFoundException('Không tìm thấy biểu mẫu.');
    return { e, form };
  }

  /** Sổ theo dõi: các bản ghi của một biểu mẫu trong dự án, mới nhất trước. `?huy=1` lấy cả bản ghi đã hủy. */
  @Get('du-an/:projectId/bieu-mau-noi-bo/:formId/ban-ghi')
  async listEntries(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('formId') formId: string, @Query('huy') withCancelled?: string) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    requirePermission(me, 'DU_AN_XEM', projectId);
    const form = await this.formOr404(formId);
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.internalFormEntry.findMany({
      where: { projectId, formId: form.id, ...(withCancelled === '1' ? {} : { status: { not: 'HUY' } }) },
      orderBy: { seq: 'desc' },
      take: 1000,
      include: { version: true },
    });
    const current = form.versions.find((v) => v.version === form.currentVersion);
    return {
      bieuMau: formView(form),
      coTheLap: !!current && form.active && canEnter(me.roles, rolesOf(current), projectId, me.external),
      banGhi: await Promise.all(rows.map((r) => this.entryView(scoped, me, form, r))),
    };
  }

  /**
   * SX-7d: xuất Excel sổ theo dõi. Cột: số, ngày lập (giờ Việt Nam), trạng thái, phiên bản, các trường (phiên bản hiện hành trước, rồi
   * trường chỉ có ở phiên bản cũ), lý do hủy / trả lại. Số giữ chuỗi 4 chữ số lẻ, không đổi sang số thực. `?huy=1` gồm cả bản ghi đã hủy.
   */
  @Get('du-an/:projectId/bieu-mau-noi-bo/:formId/ban-ghi/xuat-excel')
  async exportEntries(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('formId') formId: string, @Query('huy') withCancelled?: string): Promise<StreamableFile> {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    requirePermission(me, 'DU_AN_XEM', projectId);
    const scoped = this.prisma.forUser(me);
    const project = await scoped.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, name: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const form = await this.formOr404(formId);
    const rows = await scoped.internalFormEntry.findMany({
      where: { projectId, formId: form.id, ...(withCancelled === '1' ? {} : { status: { not: 'HUY' } }) },
      orderBy: { seq: 'asc' },
      take: 5000,
      include: { version: true },
    });
    const current = form.versions.find((v) => v.version === form.currentVersion);
    const olderVersions = [...new Map(rows.map((r) => [r.version.version, r.version])).values()].sort((a, b) => b.version - a.version);
    const fields = exportFields(current ? fieldsOf(current) : [], olderVersions.map(fieldsOf));
    const refs: CatalogRef[] = rows.flatMap((r) => this.refsOf(fieldsOf(r.version), r.values as Record<string, StoredValue>));
    const names = await this.catalogNames(scoped, projectId, refs);
    const columns: ExportColumn[] = [
      { header: 'Số', key: 'so', width: 16 },
      { header: 'Ngày lập', key: 'ngayLap', width: 17 },
      { header: 'Trạng thái', key: 'trangThai', width: 12 },
      { header: 'Phiên bản biểu mẫu', key: 'phienBan', width: 10 },
      ...fields.map((f) => ({ header: f.loai === 'SO' && f.donVi ? `${f.nhan} (${f.donVi})` : f.nhan, key: `f_${f.ma}`, width: f.loai === 'VAN_BAN' ? 36 : 16 })),
      { header: 'Lý do hủy / trả lại', key: 'lyDo', width: 30 },
    ];
    const data = rows.map((r) => {
      const own = fieldsOf(r.version);
      const values = r.values as Record<string, StoredValue>;
      const row: Record<string, unknown> = {
        so: r.number,
        ngayLap: vnDateTimeText(r.createdAt),
        trangThai: ENTRY_STATUS_LABELS[r.status] ?? r.status,
        phienBan: r.version.version,
        lyDo: r.status === 'HUY' ? r.cancelReason ?? '' : r.returnReason ?? '',
      };
      for (const f of fields) {
        const def = own.find((o) => o.ma === f.ma);
        row[`f_${f.ma}`] = exportCell(def, values[f.ma], def?.loai === 'DANH_MUC' && def.danhMuc ? names.get(`${def.danhMuc}:${values[f.ma] as string}`) : undefined);
      }
      return row;
    });
    const title = `${form.name} (${form.code}) — dự án ${project.code} ${project.name}`;
    const meta = [
      `Phiên bản biểu mẫu hiện hành: ${form.currentVersion}. ${withCancelled === '1' ? 'Gồm cả bản ghi đã hủy.' : 'Không gồm bản ghi đã hủy.'} Số bản ghi: ${rows.length}.`,
      'Biểu mẫu nội bộ của 368, không phải biểu mẫu pháp định. Ô trống ở cột của phiên bản khác nghĩa là bản ghi lập theo phiên bản không có trường đó.',
      `Xuất lúc ${vnDateTimeText(new Date())} (giờ Việt Nam).`,
    ];
    const buffer = await writeTableXlsx('So noi bo', title, columns, data, meta);
    await writeAudit(scoped, { entityType: 'InternalForm', entityId: form.id, action: 'XUAT_EXCEL', projectId, userId: me.userId, after: { soBanGhi: rows.length, gomDaHuy: withCancelled === '1' } });
    return new StreamableFile(buffer, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${exportFileName(project.code, form.code)}"`,
    });
  }

  @Post('du-an/:projectId/bieu-mau-noi-bo/:formId/ban-ghi')
  async createEntry(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('formId') formId: string, @Body() body: unknown) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    requirePermission(me, 'DU_AN_XEM', projectId);
    const scoped = this.prisma.forUser(me);
    if (!(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    const form = await this.formOr404(formId);
    if (!form.active) throw new ConflictException('Biểu mẫu đã ngừng dùng, không lập bản ghi mới.');
    const version = form.versions.find((v) => v.version === form.currentVersion);
    if (!version) throw new ConflictException('Biểu mẫu chưa có phiên bản.');
    if (!canEnter(me.roles, rolesOf(version), projectId, me.external)) throw new ForbiddenException('Vai trò của bạn ở dự án này không được lập bản ghi của biểu mẫu này.');
    const input = parseInput(EntryInput, body);
    const values = await this.validated(scoped, projectId, version, input.giaTri);
    const id = await this.prisma.$transaction(async (tx) => {
      const last = await tx.internalFormEntry.findFirst({ where: { formId: form.id, projectId }, orderBy: { seq: 'desc' }, select: { seq: true } });
      const seq = (last?.seq ?? 0) + 1;
      const e = await tx.internalFormEntry.create({
        data: { projectId, formId: form.id, versionId: version.id, seq, number: entryNumberOf(form.code, seq), values, createdById: me.userId, updatedById: me.userId },
      });
      await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action: 'TAO', projectId, userId: me.userId, before: null, after: { so: e.number, phienBan: version.version, giaTri: values } });
      return e.id;
    });
    const { e } = await this.entryOr404(scoped, id);
    return this.entryView(scoped, me, form, e);
  }

  @Get('ban-ghi-bieu-mau/:id')
  async getEntry(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!can(me, 'DU_AN_XEM', e.projectId)) throw new NotFoundException('Không tìm thấy bản ghi.');
    return this.entryView(scoped, me, form, e);
  }

  /** Sửa giá trị khi chưa hủy; kiểm theo phiên bản của bản ghi (không theo phiên bản mới của biểu mẫu). */
  @Put('ban-ghi-bieu-mau/:id')
  async updateEntry(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!canEnter(me.roles, rolesOf(e.version), e.projectId, me.external)) throw new ForbiddenException('Vai trò của bạn không được sửa bản ghi này.');
    if (e.status !== 'NHAP') throw new ConflictException(lockedMessage(e.status, 'sửa'));
    const input = parseInput(EntryInput, body);
    const values = await this.validated(scoped, e.projectId, e.version, input.giaTri);
    await this.prisma.$transaction(async (tx) => {
      await tx.internalFormEntry.update({ where: { id: e.id }, data: { values, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action: 'SUA', projectId: e.projectId, userId: me.userId, before: e.values, after: values });
    });
    const fresh = await this.entryOr404(scoped, id);
    return this.entryView(scoped, me, form, fresh.e);
  }

  @Post('ban-ghi-bieu-mau/:id/huy')
  async cancelEntry(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!canEnter(me.roles, rolesOf(e.version), e.projectId, me.external)) throw new ForbiddenException('Vai trò của bạn không được hủy bản ghi này.');
    if (e.status !== 'NHAP') throw new ConflictException(lockedMessage(e.status, 'hủy'));
    const { lyDo } = parseInput(ReasonInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.internalFormEntry.update({ where: { id: e.id }, data: { status: 'HUY', cancelReason: lyDo, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action: 'HUY', projectId: e.projectId, userId: me.userId, before: { trangThai: e.status }, after: { trangThai: 'HUY', lyDo } });
    });
    const fresh = await this.entryOr404(scoped, id);
    return this.entryView(scoped, me, form, fresh.e);
  }

  // ---------------------------------------------------------------- SX-7b: trình duyệt M14 (BIEU_MAU_NOI_BO)

  /** Trình duyệt: người giữ vai trò được nhập; chỉ khi biểu mẫu bật "cần duyệt" và bản ghi đang nháp. */
  @Post('ban-ghi-bieu-mau/:id/trinh-duyet')
  async submitEntry(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!canEnter(me.roles, rolesOf(e.version), e.projectId, me.external)) throw new ForbiddenException('Vai trò của bạn không được trình bản ghi này.');
    if (!form.requiresApproval) throw new ConflictException('Biểu mẫu này không bật "cần duyệt" nên bản ghi không trình duyệt.');
    if (e.status !== 'NHAP') throw new ConflictException(e.status === 'CHO_DUYET' ? 'Bản ghi đang chờ duyệt rồi.' : lockedMessage(e.status, 'trình'));
    return this.transition(me, scoped, form, e, 'TRINH_DUYET', { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null }, async (tx) => {
      await startDocumentApproval(tx, this.prisma, me, DOC, e.id, entryDocInfo(form, e));
    });
  }

  /** Duyệt cấp đang chờ ở bộ luồng duyệt chung (bộ chung kiểm ai được duyệt). Còn cấp sau thì bản ghi vẫn chờ duyệt. */
  @Post('ban-ghi-bieu-mau/:id/duyet')
  async approveEntry(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!can(me, 'DU_AN_XEM', e.projectId)) throw new NotFoundException('Không tìm thấy bản ghi.');
    if (e.status !== 'CHO_DUYET') throw new ConflictException(e.status === 'DA_DUYET' ? 'Bản ghi này đã được duyệt.' : 'Bản ghi chưa được trình duyệt.');
    requireDifferentApprover(e.createdById, me.userId);
    requireDifferentApprover(e.submittedById, me.userId);
    const input = parseInput(DecideInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, DOC, e.id, { decision: 'DUYET', comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, ...branchDecisionOf(input), legacy: entryLegacy(form, e) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action: 'DUYET_CAP', projectId: e.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.internalFormEntry.updateMany({ where: { id: e.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date(), updatedById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Bản ghi vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action: 'DUYET', projectId: e.projectId, userId: me.userId, before: { trangThai: e.status }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    const fresh = await this.entryOr404(scoped, id);
    return this.entryView(scoped, me, form, fresh.e);
  }

  /** Trả lại (bắt buộc lý do): bản ghi về nháp để người nhập sửa và trình lại. */
  @Post('ban-ghi-bieu-mau/:id/tra-lai')
  async returnEntry(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng biểu mẫu nội bộ.');
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!can(me, 'DU_AN_XEM', e.projectId)) throw new NotFoundException('Không tìm thấy bản ghi.');
    if (e.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được bản ghi đang chờ duyệt.');
    const input = parseInput(ReturnInput, body);
    return this.transition(me, scoped, form, e, 'TRA_LAI', { status: 'NHAP', returnReason: input.lyDo }, async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, DOC, e.id, { decision: 'TRA_LAI', comment: input.lyDo, onBehalfOfId: input.thayCho ?? null, ...branchDecisionOf(input), legacy: entryLegacy(form, e) });
    });
  }

  /** Rút trình (người giữ vai trò được nhập): hủy phiên duyệt đang dở, bản ghi về nháp. */
  @Post('ban-ghi-bieu-mau/:id/rut-trinh')
  async withdrawEntry(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const { e, form } = await this.entryOr404(scoped, id);
    if (!canEnter(me.roles, rolesOf(e.version), e.projectId, me.external)) throw new ForbiddenException('Vai trò của bạn không được rút trình bản ghi này.');
    if (e.status !== 'CHO_DUYET') throw new ConflictException('Chỉ rút được bản ghi đang chờ duyệt.');
    const { lyDo } = parseInput(ReasonInput, body);
    return this.transition(me, scoped, form, e, 'RUT_TRINH', { status: 'NHAP' }, (tx) => cancelDocumentApproval(tx, me, DOC, e.id, lyDo));
  }

  private async transition(me: UserContext, scoped: ScopedPrisma, form: InternalForm, e: InternalFormEntry, action: string, data: Record<string, unknown>, extra: (tx: Tx) => Promise<void>) {
    await scoped.$transaction(async (tx) => {
      const changed = await tx.internalFormEntry.updateMany({ where: { id: e.id, status: e.status }, data: { ...data, updatedById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Bản ghi vừa được người khác xử lý. Hãy tải lại.');
      await extra(tx);
      await writeAudit(tx, { entityType: 'InternalFormEntry', entityId: e.id, action, projectId: e.projectId, userId: me.userId, before: { trangThai: e.status }, after: data });
    });
    const fresh = await this.entryOr404(scoped, e.id);
    return this.entryView(scoped, me, form, fresh.e);
  }
}

/** SX-7b: lời báo khi bản ghi không ở trạng thái nháp. */
function lockedMessage(status: string, action: string): string {
  if (status === 'HUY') return `Bản ghi đã hủy, không ${action} được.`;
  if (status === 'CHO_DUYET') return `Bản ghi đang chờ duyệt, không ${action} được; rút trình hoặc chờ trả lại rồi mới ${action}.`;
  if (status === 'DA_DUYET') return `Bản ghi đã duyệt và bị khóa, không ${action} được.`;
  return `Bản ghi không ở trạng thái nháp, không ${action} được.`;
}
