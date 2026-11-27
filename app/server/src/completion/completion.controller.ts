// M6-1 (docs/46 mục M6; PL-05): danh mục hồ sơ hoàn thành theo dự án — cây mục, bên chịu trách nhiệm, bắt buộc hay không,
// trạng thái (chưa có, đang lập, đủ, không áp dụng có lý do); tự gom tài liệu đã có; tỷ lệ hoàn thành hồ sơ theo hạng mục.
// - Bộ mục mặc định là CẤU HÌNH, trạng thái CHUA-DOI-CHIEU (chưa đối chiếu Phụ lục VII bản gốc); từng dự án sửa được.
// - Phần mềm KHÔNG tự ghi "đủ": người có quyền ghi, và chỉ ghi được khi mục đã có ít nhất một tài liệu.
// - PL-05: thiếu một mục bắt buộc thì hồ sơ chưa đủ. Chỉ báo, không chặn nghiệp vụ nào (không bật quy tắc CHAN).
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { historyOf, projectOr404, userNames, zOptionalText, zText } from '../fieldwork/fieldwork-queries.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  AVAILABLE_SOURCES, COMPLETION_PARTIES, COMPLETION_SETTING_KEY, COMPLETION_SOURCES, COMPLETION_STATUSES, COMPLETION_TEMPLATE_STATUS, completeness, effectiveStatus,
  planFromTemplate, ratioOf, uniqueCodes, type CompletionTemplate, type LeafState, type TemplateItem,
} from './completion-calc.js';
import { attachmentCounts, COMPLETION_ATTACHMENT, completionTemplate, gatherer, type Gatherer } from './completion-queries.js';

const zCode = z.string().trim().min(1, 'Phải ghi mã mục.').max(60).regex(/^[\p{L}\p{N}._-]+$/u, 'Mã mục chỉ gồm chữ, số, dấu chấm, gạch.');
const ItemFields = {
  ten: zText(300, 'Phải ghi tên mục.'),
  benChiuTrachNhiem: z.enum(COMPLETION_PARTIES),
  ghiChuBenChiuTrachNhiem: zOptionalText(300),
  batBuoc: z.boolean(),
  nguonTuGom: z.enum(COMPLETION_SOURCES).nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  thuTu: z.number().int().min(0).max(100_000).optional(),
  ghiChu: zOptionalText(2000),
};
const CreateInput = z.object({ ma: zCode, mucChaId: zUuid.nullable().optional(), laNhom: z.boolean().optional(), ...ItemFields });
const UpdateInput = z.object(ItemFields);
const StatusInput = z.object({ trangThai: z.enum(COMPLETION_STATUSES), lyDo: zOptionalText(1000), ghiChu: zOptionalText(2000) });

const TemplateItemInput: z.ZodType<TemplateItem> = z.lazy(() =>
  z.object({
    ma: zCode, ten: zText(300), benChiuTrachNhiem: z.enum(COMPLETION_PARTIES), batBuoc: z.boolean(),
    nguonTuGom: z.enum(COMPLETION_SOURCES).nullable().optional(), theoHangMuc: z.boolean().optional(), mucCon: z.array(TemplateItemInput).max(200).optional(),
  }),
);
const TemplateInput = z.object({ muc: z.array(TemplateItemInput).min(1, 'Danh mục phải có ít nhất một mục.').max(200) });

async function itemOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.completionItem.findUnique({ where: { id } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy mục hồ sơ.');
  return row;
}
type ItemRow = Awaited<ReturnType<typeof itemOr404>>;

@Controller()
export class CompletionController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Bộ mục mặc định (cấu hình toàn công ty)

  @Get('cau-hinh/ho-so-hoan-thanh')
  async getTemplate() {
    return { ...(await completionTemplate(this.prisma)), nguonDaCo: AVAILABLE_SOURCES };
  }

  @Put('cau-hinh/ho-so-hoan-thanh')
  async setTemplate(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi được bộ mục mặc định của hồ sơ hoàn thành.');
    const input = parseInput(TemplateInput, body);
    if (!uniqueCodes(input.muc)) throw new BadRequestException('Mã mục bị trùng.');
    const before = await completionTemplate(this.prisma);
    // Mỗi lần sửa tăng số phiên bản; bản trước nằm trong lịch sử thay đổi. Trạng thái đối chiếu không tự đổi được ở đây.
    const next: CompletionTemplate = { phienBan: before.phienBan + 1, trangThaiDoiChieu: COMPLETION_TEMPLATE_STATUS, muc: input.muc };
    const value = next as unknown as Prisma.InputJsonValue;
    await this.prisma.appSetting.upsert({ where: { key: COMPLETION_SETTING_KEY }, create: { key: COMPLETION_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: COMPLETION_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    return { ...(await completionTemplate(this.prisma)), nguonDaCo: AVAILABLE_SOURCES };
  }

  // ---------------------------------------------------------------- Danh mục của dự án

  /** Cây mục của dự án kèm tài liệu tự gom, hồ sơ đủ hay chưa (PL-05), tỷ lệ chung và theo hạng mục. */
  @Get('du-an/:projectId/ho-so-hoan-thanh')
  async tree(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    return this.treeView(scoped, projectId);
  }

  /** Khởi tạo danh mục của dự án từ bộ mục mặc định (một lần). Mục "theo hạng mục" được tách theo hạng mục gốc của dự án. */
  @Post('du-an/:projectId/ho-so-hoan-thanh/khoi-tao')
  async init(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'HO_SO_HOAN_THANH_SUA', projectId);
    const template = await completionTemplate(this.prisma);
    await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      if (await tx.completionItem.count({ where: { projectId } })) throw new ConflictException('Dự án đã có danh mục hồ sơ hoàn thành. Hãy sửa trực tiếp trên danh mục.');
      const roots = await tx.wbsNode.findMany({ where: { projectId, parentId: null }, select: { id: true, code: true, name: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
      const ids = new Map<string, string>();
      for (const p of planFromTemplate(template, roots)) {
        const row = await tx.completionItem.create({
          data: { projectId, parentId: p.parentCode ? (ids.get(p.parentCode) ?? null) : null, code: p.code, name: p.name, sortOrder: p.sortOrder, isGroup: p.isGroup, responsible: p.responsible, required: p.required, autoSource: p.autoSource, wbsNodeId: p.wbsNodeId, createdById: me.userId },
        });
        ids.set(p.code, row.id);
      }
      await writeAudit(tx, { entityType: 'CompletionDossier', entityId: projectId, action: 'KHOI_TAO', projectId, userId: me.userId, after: { phienBanDanhMuc: template.phienBan, trangThaiDoiChieu: template.trangThaiDoiChieu, soMuc: ids.size } });
    });
    return this.treeView(scoped, projectId);
  }

  @Post('du-an/:projectId/ho-so-hoan-thanh/muc')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'HO_SO_HOAN_THANH_SUA', projectId);
    const input = parseInput(CreateInput, body);
    const isGroup = input.laNhom === true;
    if (input.mucChaId) {
      const parent = await scoped.completionItem.findFirst({ where: { id: input.mucChaId, projectId } });
      if (!parent) throw new BadRequestException('Không tìm thấy mục cha trong dự án.');
      if (!parent.isGroup) throw new BadRequestException('Mục cha phải là một nhóm.');
    }
    await this.assertWbs(scoped, projectId, input.hangMucId);
    if (await scoped.completionItem.findFirst({ where: { projectId, code: input.ma }, select: { id: true } })) throw new ConflictException(`Mã mục "${input.ma}" đã có trong danh mục.`);
    const created = await scoped.$transaction(async (tx) => {
      const last = await tx.completionItem.aggregate({ where: { projectId, parentId: input.mucChaId ?? null }, _max: { sortOrder: true } });
      const row = await tx.completionItem.create({
        data: { projectId, parentId: input.mucChaId ?? null, code: input.ma, isGroup, sortOrder: input.thuTu ?? (last._max.sortOrder ?? -1) + 1, ...dataOf(input, isGroup), createdById: me.userId },
      });
      await writeAudit(tx, { entityType: 'CompletionItem', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.detailView(scoped, await itemOr404(scoped, created.id));
  }

  @Get('ho-so-hoan-thanh/muc/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    return this.detailView(scoped, await itemOr404(scoped, id));
  }

  /** Sửa tên, bên chịu trách nhiệm, bắt buộc hay không, nguồn tự gom, hạng mục, thứ tự. Mã mục không đổi. */
  @Put('ho-so-hoan-thanh/muc/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await itemOr404(scoped, id);
    requirePermission(me, 'HO_SO_HOAN_THANH_SUA', row.projectId);
    const input = parseInput(UpdateInput, body);
    await this.assertWbs(scoped, row.projectId, input.hangMucId);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.completionItem.update({ where: { id }, data: { ...dataOf(input, row.isGroup), ...(input.thuTu === undefined ? {} : { sortOrder: input.thuTu }) } });
      await writeAudit(tx, { entityType: 'CompletionItem', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: row, after: saved });
    });
    return this.detailView(scoped, await itemOr404(scoped, id));
  }

  /**
   * Ghi trạng thái của một mục. "Đủ" chỉ ghi được khi mục đã có ít nhất một tài liệu (tự gom hoặc tệp đính kèm);
   * "không áp dụng" phải có lý do. Ghi lại "chưa có" hoặc "đang lập" để mở lại mục.
   */
  @Post('ho-so-hoan-thanh/muc/:id/trang-thai')
  async setStatus(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await itemOr404(scoped, id);
    requirePermission(me, 'HO_SO_HOAN_THANH_SUA', row.projectId);
    if (row.isGroup) throw new BadRequestException('Nhóm không có trạng thái riêng; hãy ghi trạng thái cho từng mục trong nhóm.');
    const input = parseInput(StatusInput, body);
    if (input.trangThai === 'KHONG_AP_DUNG' && !input.lyDo) throw new BadRequestException('Ghi "không áp dụng" phải có lý do.');
    if (input.trangThai === 'DU') {
      const docs = (await gatherer(scoped, row.projectId)).docsFor(row.autoSource, row.wbsNodeId).length + (await scoped.attachment.count({ where: { entityType: COMPLETION_ATTACHMENT, entityId: id } }));
      if (docs === 0) throw new BadRequestException('Mục chưa có tài liệu nào (tự gom hoặc tệp đính kèm) nên chưa ghi "đủ" được.');
    }
    await scoped.$transaction(async (tx) => {
      const changed = await tx.completionItem.updateMany({
        where: { id, status: row.status },
        data: { status: input.trangThai, naReason: input.trangThai === 'KHONG_AP_DUNG' ? input.lyDo : null, statusById: me.userId, statusAt: new Date(), ...(input.ghiChu === undefined ? {} : { note: input.ghiChu || null }) },
      });
      if (changed.count !== 1) throw new ConflictException('Mục vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'CompletionItem', entityId: id, action: 'TRANG_THAI', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: input.trangThai, ghiChu: input.lyDo || input.ghiChu || null } });
    });
    return this.detailView(scoped, await itemOr404(scoped, id));
  }

  /** Xóa mục thêm nhầm: chỉ khi mục chưa có tệp đính kèm và nhóm không còn mục con. Lịch sử thay đổi vẫn giữ. */
  @Delete('ho-so-hoan-thanh/muc/:id')
  async remove(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await itemOr404(scoped, id);
    requirePermission(me, 'HO_SO_HOAN_THANH_SUA', row.projectId);
    if (await scoped.completionItem.count({ where: { parentId: id } })) throw new ConflictException('Nhóm còn mục con nên chưa xóa được.');
    if (await scoped.attachment.count({ where: { entityType: COMPLETION_ATTACHMENT, entityId: id } })) throw new ConflictException('Mục đã có tệp đính kèm nên không xóa được; hãy ghi "không áp dụng" kèm lý do.');
    await scoped.$transaction(async (tx) => {
      await tx.completionItem.delete({ where: { id } });
      await writeAudit(tx, { entityType: 'CompletionItem', entityId: id, action: 'XOA', projectId: row.projectId, userId: me.userId, before: row });
    });
    return { daXoa: true };
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async assertWbs(scoped: ScopedPrisma, projectId: string, wbsNodeId: string | null | undefined): Promise<void> {
    if (wbsNodeId && !(await scoped.wbsNode.findFirst({ where: { id: wbsNodeId, projectId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy hạng mục trong dự án.');
  }

  private async treeView(scoped: ScopedPrisma, projectId: string) {
    const [rows, g, files, template] = await Promise.all([
      scoped.completionItem.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] }),
      gatherer(scoped, projectId),
      attachmentCounts(scoped, projectId),
      completionTemplate(this.prisma),
    ]);
    const views = new Map(rows.map((r) => [r.id, itemView(r, g, files.get(r.id) ?? 0)]));
    const leaves: LeafState[] = rows.filter((r) => !r.isGroup).map((r) => ({ id: r.id, code: r.code, name: r.name, required: r.required, status: views.get(r.id)!.trangThai as LeafState['status'], wbsNodeId: r.wbsNodeId }));
    // Xếp theo cây (cha trước con), kèm cấp và tỷ lệ của từng nhóm.
    const byParent = new Map<string | null, ItemRow[]>();
    for (const r of rows) byParent.set(r.parentId, [...(byParent.get(r.parentId) ?? []), r]);
    const leafById = new Map(leaves.map((l) => [l.id, l]));
    const ordered: unknown[] = [];
    const walk = (parentId: string | null, level: number): LeafState[] => {
      const under: LeafState[] = [];
      for (const r of byParent.get(parentId) ?? []) {
        const entry: Record<string, unknown> = { ...views.get(r.id), cap: level };
        ordered.push(entry);
        const mine = r.isGroup ? walk(r.id, level + 1) : [leafById.get(r.id)!];
        if (r.isGroup) entry.tyLe = ratioOf(mine);
        under.push(...mine);
      }
      return under;
    };
    // Mục lá theo đúng thứ tự cây, để danh sách "còn thiếu" đọc xuôi như danh mục.
    const result = completeness(walk(null, 1));
    const wbsById = new Map(g.wbs.map((w) => [w.id, w]));
    const wbsIndex = new Map(g.wbs.map((w, i) => [w.id, i]));
    const wbsOrder = (id: string | null) => (id ? (wbsIndex.get(id) ?? g.wbs.length) : -1);
    return {
      duAnId: projectId,
      daKhoiTao: rows.length > 0,
      // CHUA-DOI-CHIEU: bộ mục chưa đối chiếu Phụ lục VII bản gốc — phần mềm không khẳng định "đủ" là đủ theo quy định.
      trangThaiDoiChieu: template.trangThaiDoiChieu,
      du: result.du,
      thieu: result.thieu,
      tong: result.tong,
      // Phần chung của dự án trước, rồi các hạng mục theo thứ tự cây hạng mục.
      theoHangMuc: result.theoHangMuc
        .map((h) => ({ ...h, maHangMuc: h.hangMucId ? (wbsById.get(h.hangMucId)?.code ?? null) : null, tenHangMuc: h.hangMucId ? (wbsById.get(h.hangMucId)?.name ?? null) : 'Chung của dự án' }))
        .sort((a, b) => wbsOrder(a.hangMucId) - wbsOrder(b.hangMucId)),
      muc: ordered,
    };
  }

  private async detailView(scoped: ScopedPrisma, row: ItemRow) {
    const g = await gatherer(scoped, row.projectId);
    const files = await scoped.attachment.findMany({ where: { entityType: COMPLETION_ATTACHMENT, entityId: row.id }, select: { id: true, fileName: true, size: true, createdAt: true }, orderBy: { createdAt: 'asc' } });
    const names = await userNames(this.prisma, [row.statusById, row.createdById]);
    return {
      ...itemView(row, g, files.length),
      nguoiGhiTrangThai: row.statusById ? (names.get(row.statusById) ?? null) : null,
      ghiTrangThaiLuc: row.statusAt,
      nguoiLap: row.createdById ? (names.get(row.createdById) ?? null) : null,
      taiLieuTuGom: g.docsFor(row.autoSource, row.wbsNodeId).slice(0, 500),
      tep: files.map((f) => ({ id: f.id, tenTep: f.fileName, kichThuoc: f.size, taiLenLuc: f.createdAt })),
      lichSu: await historyOf(scoped, this.prisma, 'CompletionItem', row.id),
    };
  }
}

function dataOf(input: z.infer<typeof UpdateInput>, isGroup: boolean) {
  return {
    name: input.ten, responsible: input.benChiuTrachNhiem, responsibleNote: input.ghiChuBenChiuTrachNhiem || null, required: input.batBuoc,
    // Nhóm chỉ để gom mục con: không có nguồn tự gom, không gắn hạng mục.
    autoSource: isGroup ? null : (input.nguonTuGom ?? null), wbsNodeId: isGroup ? null : (input.hangMucId ?? null), note: input.ghiChu || null,
  };
}

function itemView(r: ItemRow, g: Gatherer, files: number) {
  const gathered = r.isGroup ? 0 : g.docsFor(r.autoSource, r.wbsNodeId).length;
  const status = r.isGroup ? null : effectiveStatus(r.status, gathered + files);
  return {
    id: r.id, projectId: r.projectId, ma: r.code, ten: r.name, mucChaId: r.parentId, laNhom: r.isGroup, thuTu: r.sortOrder,
    benChiuTrachNhiem: r.responsible, ghiChuBenChiuTrachNhiem: r.responsibleNote, batBuoc: r.required,
    trangThai: status, trangThaiDaGhi: r.isGroup ? null : r.status, lyDoKhongApDung: r.naReason,
    nguonTuGom: r.autoSource,
    // Nguồn chưa có dữ liệu trong hệ thống (hồ sơ vật liệu, bản vẽ hoàn công: việc M6-2) — đính kèm tệp thay thế được.
    nguonChuaCo: Boolean(r.autoSource) && !AVAILABLE_SOURCES.includes(r.autoSource!),
    hangMucId: r.wbsNodeId, soTaiLieuTuGom: gathered, soTep: files, ghiChu: r.note,
    canhBao: status === 'DU' && gathered + files === 0 ? 'Mục đã ghi "đủ" nhưng hiện không còn tài liệu nào (tài liệu gốc có thể đã bị hủy).' : null,
  };
}
