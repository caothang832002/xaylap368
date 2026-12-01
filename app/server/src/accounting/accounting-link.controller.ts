// M15-1 (docs/51 mục M15.3–M15.5; FIN-01, INT-01): bảng ánh xạ sang mã bên kế toán, tài khoản mặc định theo loại chứng từ, hộp thư đi
// chứng từ (danh sách, hàng đợi lỗi nhóm theo nguyên nhân, "kiểm lại" sau khi bổ sung ánh xạ).
// - KE_TOAN_ANH_XA (toàn công ty): sửa ánh xạ, tài khoản mặc định. Phần mềm KHÔNG có tài khoản mặc định (chế độ kế toán do 368 chọn).
// - KE_TOAN_KET_NOI: xem hộp thư đi (lọc theo phạm vi dự án của người xem), kiểm lại. Xuất tệp, nhập kết quả, phát lại: việc M15-2.
// - Phần mềm KHÔNG hạch toán; phần mềm kế toán của 368 là sổ chính thức.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { readWorkbook } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ACCOUNT_SETTING_KEY, accountDefaultsOf, currentOutboxRecord, MAPPING_KINDS, MAPPING_NAMES, missingRefOf, SOURCE_NAMES, SOURCE_TYPES, type MappingKind, type MappingRef, type SourceType, type VoucherContent } from './accounting-calc.js';
import { recheckOutbox, SOURCES_OF, type AccountingDocKind } from './accounting-outbox.js';
import { MAPPING_HEADERS, MAPPING_SHEET, parseMappingSheets, planMappingLine, type MappingFileLine } from './mapping-import-calc.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export const ACCOUNTING_NOTE = 'Phần mềm không hạch toán: chỉ xuất chứng từ kèm mã đã ánh xạ để phần mềm kế toán của 368 (sổ chính thức) nhập.';

const UUID_KINDS: readonly MappingKind[] = ['DOI_TUONG', 'CONG_TRINH', 'VAT_TU', 'KHO', 'DON_VI'];
const zCode = z.string().trim().min(1, 'Phải ghi mã bên kế toán.').max(100);
const MappingInput = z
  .object({
    loai: z.enum(MAPPING_KINDS),
    maNoiBo: z.string().trim().min(1).max(200),
    maKeToan: zCode,
    tenKeToan: z.string().trim().max(300).nullable().optional(),
    hieuLucTu: zDate,
  })
  .strict();
const MappingUpdate = z.object({ maKeToan: zCode, tenKeToan: z.string().trim().max(300).nullable().optional() }).strict();
const zAccount = z.string().trim().max(50).nullable().optional();
const AccountsInput = z.partialRecord(z.enum(SOURCE_TYPES), z.object({ no: zAccount, co: zAccount, thue: zAccount }).strict());
const RecheckInput = z.object({ ids: z.array(zUuid).max(1000).optional(), duAnId: zUuid.optional() }).strict();
const STATUSES = ['CHO_XUAT', 'LOI', 'DA_XUAT', 'DA_HACH_TOAN', 'CAN_HUY', 'DA_HUY'] as const;
const ListQuery = z
  .object({
    trangThai: z.enum(STATUSES).optional(),
    loai: z.enum(SOURCE_TYPES).optional(),
    duAnId: zUuid.optional(),
    thang: z.string().regex(/^\d{4}-\d{2}$/, 'Tháng phải dạng YYYY-MM.').optional(),
  })
  .strict();

type OutboxRow = Awaited<ReturnType<PrismaService['accountingOutbox']['findUniqueOrThrow']>>;

function outboxView(r: OutboxRow) {
  return {
    id: r.id,
    duAnId: r.projectId,
    loai: r.sourceType,
    tenLoai: SOURCE_NAMES[r.sourceType as SourceType] ?? r.sourceType,
    chungTuGocId: r.sourceId,
    lanThayDoi: r.revision,
    khoaNghiepVu: r.businessKey,
    ngay: r.voucherDate.toISOString().slice(0, 10),
    so: r.voucherNo,
    noiDung: r.content,
    anhXa: r.mapped,
    loi: r.errors,
    trangThai: r.status,
    maHachToan: r.accountingRef,
    soLanXuat: r.exportCount,
    xuatLanCuoi: r.lastExportedAt,
    hachToanLuc: r.postedAt,
    canHuyTu: r.cancelRequestedAt,
    huyLuc: r.cancelledAt,
    lapLuc: r.createdAt,
  };
}

@Controller()
export class AccountingLinkController {
  constructor(private readonly prisma: PrismaService) {}

  private requireMappingView(me: UserContext) {
    if (!canAnywhere(me, 'KE_TOAN_ANH_XA') && !canAnywhere(me, 'KE_TOAN_KET_NOI')) throw new ForbiddenException('Bạn không có quyền xem ánh xạ kế toán (cần KE_TOAN_ANH_XA hoặc KE_TOAN_KET_NOI).');
  }

  private requireOutbox(me: UserContext) {
    if (!canAnywhere(me, 'KE_TOAN_KET_NOI')) throw new ForbiddenException('Bạn không có quyền xem chứng từ xuất sang kế toán (cần KE_TOAN_KET_NOI).');
  }

  /** Tên nội bộ của các mã (đối tác, dự án, vật tư, kho, khoản mục, loại chứng từ) để hiện cạnh ánh xạ. */
  private async internalNames(rows: { kind: string; internalId: string }[]) {
    const ids = (kind: MappingKind) => [...new Set(rows.filter((r) => r.kind === kind).map((r) => r.internalId))];
    const uuids = (list: string[]) => list.filter((v) => zUuid.safeParse(v).success);
    const [partners, projects, materials, warehouses, codes, units, components] = await Promise.all([
      this.prisma.partner.findMany({ where: { id: { in: uuids(ids('DOI_TUONG')) } }, select: { id: true, code: true, name: true } }),
      this.prisma.project.findMany({ where: { id: { in: uuids(ids('CONG_TRINH')) } }, select: { id: true, code: true, name: true } }),
      this.prisma.material.findMany({ where: { id: { in: uuids(ids('VAT_TU')) } }, select: { id: true, code: true, name: true } }),
      this.prisma.warehouse.findMany({ where: { id: { in: uuids(ids('KHO')) } }, select: { id: true, code: true, name: true } }),
      this.prisma.costCode.findMany({ where: { code: { in: ids('KHOAN_MUC') } }, select: { code: true, name: true } }),
      this.prisma.orgUnit.findMany({ where: { id: { in: uuids(ids('DON_VI')) } }, select: { id: true, code: true, name: true } }),
      this.prisma.payComponent.findMany({ where: { code: { in: ids('THANH_PHAN_LUONG') } }, select: { code: true, name: true } }),
    ]);
    const names = new Map<string, string>();
    for (const x of units) names.set(`DON_VI:${x.id}`, `${x.code} – ${x.name}`);
    for (const x of components) names.set(`THANH_PHAN_LUONG:${x.code}`, `${x.code} – ${x.name}`);
    for (const x of partners) names.set(`DOI_TUONG:${x.id}`, `${x.code} – ${x.name}`);
    for (const x of projects) names.set(`CONG_TRINH:${x.id}`, `${x.code} – ${x.name}`);
    for (const x of materials) names.set(`VAT_TU:${x.id}`, `${x.code} – ${x.name}`);
    for (const x of warehouses) names.set(`KHO:${x.id}`, `${x.code} – ${x.name}`);
    for (const x of codes) names.set(`KHOAN_MUC:${x.code}`, `${x.code} – ${x.name}`);
    for (const t of SOURCE_TYPES) names.set(`LOAI_CHUNG_TU:${t}`, SOURCE_NAMES[t]);
    return names;
  }

  /** Kiểm mã nội bộ có thật (đối tác, dự án, vật tư, kho theo mã bản ghi; khoản mục theo mã; loại chứng từ trong danh mục). */
  private async assertInternal(kind: MappingKind, internalId: string) {
    if (UUID_KINDS.includes(kind) && !zUuid.safeParse(internalId).success) throw new BadRequestException('Mã nội bộ không hợp lệ.');
    const found =
      kind === 'DOI_TUONG' ? await this.prisma.partner.findUnique({ where: { id: internalId }, select: { id: true } })
      : kind === 'CONG_TRINH' ? await this.prisma.project.findUnique({ where: { id: internalId }, select: { id: true } })
      : kind === 'VAT_TU' ? await this.prisma.material.findUnique({ where: { id: internalId }, select: { id: true } })
      : kind === 'KHO' ? await this.prisma.warehouse.findUnique({ where: { id: internalId }, select: { id: true } })
      : kind === 'KHOAN_MUC' ? await this.prisma.costCode.findUnique({ where: { code: internalId }, select: { id: true } })
      : kind === 'DON_VI' ? await this.prisma.orgUnit.findUnique({ where: { id: internalId }, select: { id: true } })
      : kind === 'THANH_PHAN_LUONG' ? await this.prisma.payComponent.findUnique({ where: { code: internalId }, select: { id: true } })
      : (SOURCE_TYPES as readonly string[]).includes(internalId) ? { id: internalId } : null;
    if (!found) throw new BadRequestException(`Không tìm thấy ${MAPPING_NAMES[kind].toLowerCase()} có mã nội bộ này.`);
  }

  @Get('ke-toan/anh-xa')
  async mappings(@CurrentUser() me: UserContext, @Query('loai') loai?: string) {
    this.requireMappingView(me);
    if (loai && !(MAPPING_KINDS as readonly string[]).includes(loai)) throw new BadRequestException('Loại ánh xạ không hợp lệ.');
    const rows = await this.prisma.accountingMapping.findMany({ where: loai ? { kind: loai as MappingKind } : {}, orderBy: [{ kind: 'asc' }, { internalId: 'asc' }, { effectiveFrom: 'desc' }] });
    const names = await this.internalNames(rows);
    return {
      ghiChu: ACCOUNTING_NOTE,
      cacLoai: MAPPING_KINDS.map((k) => ({ loai: k, ten: MAPPING_NAMES[k] })),
      muc: rows.map((r) => ({ id: r.id, loai: r.kind, maNoiBo: r.internalId, tenNoiBo: names.get(`${r.kind}:${r.internalId}`) ?? null, maKeToan: r.externalCode, tenKeToan: r.externalName, hieuLucTu: r.effectiveFrom.toISOString().slice(0, 10), suaLuc: r.updatedAt })),
    };
  }

  /**
   * M15-4 (docs/51 mục M15.6, thẻ Ánh xạ): ứng viên mã nội bộ để thêm ánh xạ — tìm theo mã hoặc tên (tối đa 30), kèm mã kế toán đang có
   * (nếu có). Đối tác, dự án, vật tư, kho theo mã bản ghi; khoản mục theo mã khoản mục; loại chứng từ theo danh mục cố định.
   */
  @Get('ke-toan/anh-xa/ung-vien')
  async candidates(@CurrentUser() me: UserContext, @Query('loai') loai?: string, @Query('q') q?: string) {
    this.requireMappingView(me);
    if (!loai || !(MAPPING_KINDS as readonly string[]).includes(loai)) throw new BadRequestException('Loại ánh xạ không hợp lệ.');
    const kind = loai as MappingKind;
    const term = (q ?? '').trim().slice(0, 100);
    const match = term ? { OR: [{ code: { contains: term, mode: 'insensitive' as const } }, { name: { contains: term, mode: 'insensitive' as const } }] } : {};
    const take = 30;
    const select = { id: true, code: true, name: true } as const;
    const list: { maNoiBo: string; ten: string }[] =
      kind === 'DOI_TUONG' ? (await this.prisma.partner.findMany({ where: match, select, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.id, ten: `${x.code} – ${x.name}` }))
      : kind === 'CONG_TRINH' ? (await this.prisma.project.findMany({ where: match, select, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.id, ten: `${x.code} – ${x.name}` }))
      : kind === 'VAT_TU' ? (await this.prisma.material.findMany({ where: match, select, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.id, ten: `${x.code} – ${x.name}` }))
      : kind === 'KHO' ? (await this.prisma.warehouse.findMany({ where: match, select, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.id, ten: `${x.code} – ${x.name}` }))
      : kind === 'KHOAN_MUC' ? (await this.prisma.costCode.findMany({ where: match, select: { code: true, name: true }, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.code, ten: `${x.code} – ${x.name}` }))
      : kind === 'DON_VI' ? (await this.prisma.orgUnit.findMany({ where: match, select, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.id, ten: `${x.code} – ${x.name}` }))
      : kind === 'THANH_PHAN_LUONG' ? (await this.prisma.payComponent.findMany({ where: match, select: { code: true, name: true }, orderBy: { code: 'asc' }, take })).map((x) => ({ maNoiBo: x.code, ten: `${x.code} – ${x.name}` }))
      : SOURCE_TYPES.filter((t) => !term || t.toLowerCase().includes(term.toLowerCase()) || SOURCE_NAMES[t].toLowerCase().includes(term.toLowerCase())).map((t) => ({ maNoiBo: t, ten: SOURCE_NAMES[t] }));
    const mapped = await this.prisma.accountingMapping.findMany({ where: { kind, internalId: { in: list.map((x) => x.maNoiBo) } }, orderBy: { effectiveFrom: 'asc' } });
    const codeOf = new Map<string, string>();
    for (const m of mapped) codeOf.set(m.internalId, m.externalCode);
    return list.map((x) => ({ ...x, maKeToan: codeOf.get(x.maNoiBo) ?? null }));
  }

  /**
   * M15-4 (docs/51 mục M15.6): nhãn trạng thái kế toán ở trang chứng từ gốc (chưa xuất, đã xuất, đã hạch toán + mã). Ai xem được chứng từ
   * của dự án thì xem được nhãn (không có số tiền, không có nội dung chứng từ); qua lớp lọc phạm vi dự án. Tối đa 500 chứng từ một lần.
   */
  @Get('ke-toan/trang-thai')
  async sourceStatuses(@CurrentUser() me: UserContext, @Query('nguon') nguon?: string, @Query('ids') ids?: string) {
    if (!nguon || !Object.hasOwn(SOURCES_OF, nguon)) throw new BadRequestException('Nguồn chứng từ không hợp lệ.');
    const list = [...new Set((ids ?? '').split(',').map((x) => x.trim()).filter(Boolean))];
    if (list.length > 500) throw new BadRequestException('Tối đa 500 chứng từ một lần.');
    const valid = list.filter((x) => zUuid.safeParse(x).success);
    if (!valid.length) return {};
    const rows = await this.prisma.forUser(me).accountingOutbox.findMany({ where: { sourceType: { in: SOURCES_OF[nguon as AccountingDocKind] }, sourceId: { in: valid } }, select: { sourceId: true, sourceType: true, status: true, revision: true, accountingRef: true, errors: true } });
    const out: Record<string, { loai: string; trangThai: string; maHachToan: string | null; lanThayDoi: number; soLoi: number }> = {};
    for (const id of valid) {
      const r = currentOutboxRecord(rows.filter((x) => x.sourceId === id));
      if (r) out[id] = { loai: r.sourceType, trangThai: r.status, maHachToan: r.accountingRef, lanThayDoi: r.revision, soLoi: Array.isArray(r.errors) ? r.errors.length : 0 };
    }
    return out;
  }

  /** Thêm ánh xạ (đổi mã từ một ngày = thêm dòng mới với ngày hiệu lực mới; chứng từ đã xuất giữ mã đã gửi). */
  @Post('ke-toan/anh-xa')
  async createMapping(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KE_TOAN_ANH_XA', null);
    const input = parseInput(MappingInput, body);
    await this.assertInternal(input.loai, input.maNoiBo);
    const dup = await this.prisma.accountingMapping.findUnique({ where: { kind_internalId_effectiveFrom: { kind: input.loai, internalId: input.maNoiBo, effectiveFrom: input.hieuLucTu } } });
    if (dup) throw new ConflictException('Mã nội bộ này đã có ánh xạ hiệu lực từ đúng ngày đó; hãy sửa dòng đang có.');
    const created = await this.prisma.$transaction(async (tx) => {
      const m = await tx.accountingMapping.create({ data: { kind: input.loai, internalId: input.maNoiBo, externalCode: input.maKeToan, externalName: input.tenKeToan ?? null, effectiveFrom: input.hieuLucTu, createdById: me.userId, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'AccountingMapping', entityId: m.id, action: 'TAO', projectId: null, userId: me.userId, after: m });
      return m;
    });
    return { id: created.id, loai: created.kind, maNoiBo: created.internalId, maKeToan: created.externalCode, tenKeToan: created.externalName, hieuLucTu: created.effectiveFrom.toISOString().slice(0, 10) };
  }

  @Put('ke-toan/anh-xa/:id')
  async updateMapping(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'KE_TOAN_ANH_XA', null);
    const input = parseInput(MappingUpdate, body);
    const before = await this.prisma.accountingMapping.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!before) throw new NotFoundException('Không tìm thấy ánh xạ.');
    const saved = await this.prisma.$transaction(async (tx) => {
      const m = await tx.accountingMapping.update({ where: { id: before.id }, data: { externalCode: input.maKeToan, externalName: input.tenKeToan ?? null, updatedById: me.userId } });
      await writeAudit(tx, { entityType: 'AccountingMapping', entityId: m.id, action: 'SUA', projectId: null, userId: me.userId, before, after: m });
      return m;
    });
    return { id: saved.id, loai: saved.kind, maNoiBo: saved.internalId, maKeToan: saved.externalCode, tenKeToan: saved.externalName, hieuLucTu: saved.effectiveFrom.toISOString().slice(0, 10) };
  }

  // ---------------------------------------------------------------- M15-4b: nhập ánh xạ từ Excel

  /** Tệp mẫu nhập ánh xạ: trang "Anh xa" (tiêu đề) và trang "Danh muc" (các loại ánh xạ, mã loại chứng từ). */
  @Get('ke-toan/anh-xa/mau')
  async mappingTemplate(@CurrentUser() me: UserContext): Promise<StreamableFile> {
    this.requireMappingView(me);
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet(MAPPING_SHEET);
    ws.addRow([MAPPING_HEADERS.kind, MAPPING_HEADERS.internal, MAPPING_HEADERS.code, MAPPING_HEADERS.name, MAPPING_HEADERS.from]).font = { bold: true };
    ws.columns.forEach((c) => { c.width = 26; });
    const list = workbook.addWorksheet('Danh muc');
    list.addRow(['Loại (ghi mã hoặc tên)', 'Tên', 'Mã nội bộ ghi gì']).font = { bold: true };
    const hint: Record<MappingKind, string> = { DOI_TUONG: 'Mã đối tác trong phần mềm', CONG_TRINH: 'Mã dự án', KHOAN_MUC: 'Mã khoản mục chi phí', VAT_TU: 'Mã vật tư', KHO: 'Mã kho', LOAI_CHUNG_TU: 'Mã loại chứng từ (bảng dưới)', DON_VI: 'Mã đơn vị (phòng, ban)', THANH_PHAN_LUONG: 'Mã thành phần lương' };
    for (const k of MAPPING_KINDS) list.addRow([k, MAPPING_NAMES[k], hint[k]]);
    list.addRow([]);
    list.addRow(['Mã loại chứng từ', 'Tên']).font = { bold: true };
    for (const t of SOURCE_TYPES) list.addRow([t, SOURCE_NAMES[t]]);
    list.columns.forEach((c) => { c.width = 30; });
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    return new StreamableFile(content, { type: XLSX_MIME, disposition: 'attachment; filename="mau-anh-xa-ke-toan.xlsx"' });
  }

  /** Tra mã nghiệp vụ trong tệp ra mã nội bộ (mã bản ghi; khoản mục, loại chứng từ giữ nguyên mã) kèm tên để xem trước. */
  private async resolveImportCodes(lines: MappingFileLine[]) {
    const codes = (kind: MappingKind) => [...new Set(lines.filter((l) => l.kind === kind).map((l) => l.internalCode))];
    const select = { id: true, code: true, name: true } as const;
    const [partners, projects, materials, warehouses, costCodes, units, components] = await Promise.all([
      this.prisma.partner.findMany({ where: { code: { in: codes('DOI_TUONG') } }, select }),
      this.prisma.project.findMany({ where: { code: { in: codes('CONG_TRINH') } }, select }),
      this.prisma.material.findMany({ where: { code: { in: codes('VAT_TU') } }, select }),
      this.prisma.warehouse.findMany({ where: { code: { in: codes('KHO') } }, select }),
      this.prisma.costCode.findMany({ where: { code: { in: codes('KHOAN_MUC') } }, select: { code: true, name: true } }),
      this.prisma.orgUnit.findMany({ where: { code: { in: codes('DON_VI') } }, select }),
      this.prisma.payComponent.findMany({ where: { code: { in: codes('THANH_PHAN_LUONG') } }, select: { code: true, name: true } }),
    ]);
    const found = new Map<string, { id: string; ten: string }>();
    const put = (kind: MappingKind, rows: { id?: string; code: string; name: string }[]) => rows.forEach((r) => found.set(`${kind}|${r.code}`, { id: r.id ?? r.code, ten: `${r.code} – ${r.name}` }));
    put('DOI_TUONG', partners);
    put('CONG_TRINH', projects);
    put('VAT_TU', materials);
    put('KHO', warehouses);
    put('KHOAN_MUC', costCodes);
    put('DON_VI', units);
    put('THANH_PHAN_LUONG', components);
    for (const t of SOURCE_TYPES) found.set(`LOAI_CHUNG_TU|${t}`, { id: t, ten: SOURCE_NAMES[t] });
    const errors: string[] = [];
    const resolved = lines.map((l) => {
      const hit = found.get(`${l.kind}|${l.kind === 'LOAI_CHUNG_TU' ? l.internalCode.toUpperCase() : l.internalCode}`);
      if (!hit) errors.push(`Dòng ${l.rowNo}: không tìm thấy ${MAPPING_NAMES[l.kind].toLowerCase()} có mã "${l.internalCode}".`);
      return { ...l, internalId: hit?.id ?? '', internalName: hit?.ten ?? '' };
    });
    return { resolved, errors };
  }

  /**
   * Nhập ánh xạ từ Excel (trường "tep"; "xemTruoc" = "1" thì chỉ xem trước, không ghi). Cùng loại + mã nội bộ + ngày hiệu lực đã có thì
   * sửa mã, tên bên kế toán (giống nút Sửa); khác ngày thì thêm dòng mới. Lỗi ở bất kỳ dòng nào thì không ghi dòng nào.
   */
  @Post('ke-toan/anh-xa/nhap')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_IMPORT_BYTES } }))
  async importMappings(@CurrentUser() me: UserContext, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @Body() body: Record<string, unknown>) {
    requirePermission(me, 'KE_TOAN_ANH_XA', null);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const preview = body?.xemTruoc === '1' || body?.xemTruoc === 'true';
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (e) {
      throw new BadRequestException((e as Error).message || 'Không đọc được tệp Excel.');
    }
    const parsed = parseMappingSheets(sheets, '2000-01-01');
    if (parsed.loi.length) throw new BadRequestException({ message: 'Tệp ánh xạ có lỗi, chưa ghi dòng nào.', chiTiet: parsed.loi });
    const { resolved, errors } = await this.resolveImportCodes(parsed.dong);
    if (errors.length) throw new BadRequestException({ message: 'Tệp ánh xạ có lỗi, chưa ghi dòng nào.', chiTiet: errors });
    const existing = await this.prisma.accountingMapping.findMany({ where: { OR: resolved.map((l) => ({ kind: l.kind, internalId: l.internalId, effectiveFrom: new Date(`${l.effectiveFrom}T00:00:00.000Z`) })) } });
    const keyOf = (kind: string, internalId: string, from: string) => `${kind}|${internalId}|${from}`;
    const byKey = new Map(existing.map((m) => [keyOf(m.kind, m.internalId, m.effectiveFrom.toISOString().slice(0, 10)), m]));
    const plan = resolved.map((l) => {
      const before = byKey.get(keyOf(l.kind, l.internalId, l.effectiveFrom)) ?? null;
      return { line: l, before, action: planMappingLine(before, l) };
    });
    const count = (a: string) => plan.filter((p) => p.action === a).length;
    const view = {
      xemTruoc: preview,
      tong: { TAO: count('TAO'), SUA: count('SUA'), GIU: count('GIU') },
      dong: plan.map((p) => ({ dong: p.line.rowNo, loai: p.line.kind, tenLoai: MAPPING_NAMES[p.line.kind], maNoiBo: p.line.internalCode, tenNoiBo: p.line.internalName, maKeToan: p.line.externalCode, tenKeToan: p.line.externalName === undefined ? (p.before?.externalName ?? null) : p.line.externalName, hieuLucTu: p.line.effectiveFrom, viec: p.action, maCu: p.before?.externalCode ?? null })),
    };
    if (preview) return view;
    await this.prisma.$transaction(async (tx) => {
      for (const p of plan) {
        const name = p.line.externalName === undefined ? (p.before?.externalName ?? null) : p.line.externalName;
        if (p.action === 'TAO') {
          const m = await tx.accountingMapping.create({ data: { kind: p.line.kind, internalId: p.line.internalId, externalCode: p.line.externalCode, externalName: name, effectiveFrom: new Date(`${p.line.effectiveFrom}T00:00:00.000Z`), createdById: me.userId, updatedById: me.userId } });
          await writeAudit(tx, { entityType: 'AccountingMapping', entityId: m.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...m, nguon: 'NHAP_EXCEL' } });
        } else if (p.action === 'SUA') {
          const m = await tx.accountingMapping.update({ where: { id: p.before!.id }, data: { externalCode: p.line.externalCode, externalName: name, updatedById: me.userId } });
          await writeAudit(tx, { entityType: 'AccountingMapping', entityId: m.id, action: 'SUA', projectId: null, userId: me.userId, before: p.before, after: { ...m, nguon: 'NHAP_EXCEL' } });
        }
      }
    });
    return view;
  }

  /** Tài khoản kế toán mặc định theo loại chứng từ (nợ, có, thuế) — kế toán trưởng nhập; phần mềm không có giá trị mặc định. PUT chỉ thay các loại có gửi lên. */
  @Get('ke-toan/tai-khoan-mac-dinh')
  async accounts(@CurrentUser() me: UserContext) {
    this.requireMappingView(me);
    const setting = await this.prisma.appSetting.findUnique({ where: { key: ACCOUNT_SETTING_KEY } });
    const values = accountDefaultsOf(setting?.value);
    return {
      ghiChu: 'Phần mềm không đặt sẵn tài khoản nào: tài khoản phụ thuộc chế độ kế toán 368 áp dụng, do kế toán trưởng nhập.',
      muc: SOURCE_TYPES.map((t) => ({ loai: t, tenLoai: SOURCE_NAMES[t], no: values[t]?.no ?? null, co: values[t]?.co ?? null, thue: values[t]?.thue ?? null })),
    };
  }

  @Put('ke-toan/tai-khoan-mac-dinh')
  async saveAccounts(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KE_TOAN_ANH_XA', null);
    const input = parseInput(AccountsInput, body);
    const before = await this.prisma.appSetting.findUnique({ where: { key: ACCOUNT_SETTING_KEY } });
    // Chỉ thay các loại chứng từ có gửi lên; gửi cả ba ô trống để xóa tài khoản của một loại.
    const value = accountDefaultsOf({ ...accountDefaultsOf(before?.value), ...input });
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: ACCOUNT_SETTING_KEY }, create: { key: ACCOUNT_SETTING_KEY, value: value as object }, update: { value: value as object } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: ACCOUNT_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before: before?.value ?? null, after: value });
    });
    return this.accounts(me);
  }

  /** Hộp thư đi: số đếm theo trạng thái và danh sách (lọc theo trạng thái, loại, dự án, tháng của ngày chứng từ). */
  @Get('ke-toan/hop-thu-di')
  async outbox(@CurrentUser() me: UserContext, @Query() query: Record<string, string>) {
    this.requireOutbox(me);
    const q = parseInput(ListQuery, query);
    const scoped = this.prisma.forUser(me);
    const month = q.thang ? { gte: new Date(`${q.thang}-01T00:00:00.000Z`), lt: new Date(Date.UTC(Number(q.thang.slice(0, 4)), Number(q.thang.slice(5, 7)), 1)) } : undefined;
    const base = { ...(q.loai ? { sourceType: q.loai } : {}), ...(q.duAnId ? { projectId: q.duAnId } : {}), ...(month ? { voucherDate: month } : {}) };
    const counts = await scoped.accountingOutbox.groupBy({ by: ['status'], where: base, _count: { _all: true } });
    const rows = await scoped.accountingOutbox.findMany({ where: { ...base, ...(q.trangThai ? { status: q.trangThai } : {}) }, orderBy: [{ voucherDate: 'desc' }, { createdAt: 'desc' }], take: 500 });
    const count = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
    return {
      ghiChu: ACCOUNTING_NOTE,
      dem: { CHO_XUAT: count('CHO_XUAT'), LOI: count('LOI'), DA_XUAT: count('DA_XUAT'), DA_HACH_TOAN: count('DA_HACH_TOAN'), CAN_HUY: count('CAN_HUY'), DA_HUY: count('DA_HUY') },
      cacLoai: SOURCE_TYPES.map((t) => ({ loai: t, ten: SOURCE_NAMES[t] })),
      muc: rows.map(outboxView),
    };
  }

  /** Hàng đợi lỗi nhóm theo nguyên nhân (mỗi câu lỗi một nhóm, kèm các chứng từ vướng). */
  @Get('ke-toan/hop-thu-di/loi')
  async errors(@CurrentUser() me: UserContext) {
    this.requireOutbox(me);
    const rows = await this.prisma.forUser(me).accountingOutbox.findMany({ where: { status: 'LOI' }, orderBy: { voucherDate: 'asc' } });
    // M15-4: mỗi nhóm kèm mã nội bộ còn thiếu (`anhXa`) để màn hình mở ngay hộp thêm ánh xạ.
    const groups = new Map<string, { loi: string; anhXa: MappingRef | null; chungTu: { id: string; loai: string; tenLoai: string; so: string; ngay: string }[] }>();
    for (const r of rows) {
      for (const e of (Array.isArray(r.errors) ? r.errors : []) as string[]) {
        const g = groups.get(e) ?? { loi: e, anhXa: null, chungTu: [] };
        g.anhXa ??= missingRefOf(r.content as unknown as VoucherContent, e);
        g.chungTu.push({ id: r.id, loai: r.sourceType, tenLoai: SOURCE_NAMES[r.sourceType as SourceType], so: r.voucherNo, ngay: r.voucherDate.toISOString().slice(0, 10) });
        groups.set(e, g);
      }
    }
    return { tong: rows.length, nhom: [...groups.values()].sort((a, b) => b.chungTu.length - a.chungTu.length || a.loi.localeCompare(b.loi, 'vi')) };
  }

  @Get('ke-toan/hop-thu-di/:id')
  async one(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireOutbox(me);
    const r = await this.prisma.forUser(me).accountingOutbox.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!r) throw new NotFoundException('Không tìm thấy chứng từ xuất.');
    return outboxView(r);
  }

  /** Kiểm lại ánh xạ của các chứng từ chưa xuất (tất cả trong phạm vi, hoặc theo danh sách / dự án). */
  @Post('ke-toan/hop-thu-di/kiem-lai')
  async recheck(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireOutbox(me);
    const input = parseInput(RecheckInput, body ?? {});
    if (input.duAnId && !can(me, 'KE_TOAN_KET_NOI', input.duAnId)) throw new ForbiddenException('Bạn không có quyền với dữ liệu của dự án này.');
    const scoped = this.prisma.forUser(me);
    const result = await scoped.$transaction(async (tx) => recheckOutbox(tx as never, { ids: input.ids, projectId: input.duAnId }));
    await writeAudit(this.prisma, { entityType: 'AccountingOutbox', entityId: 'kiem-lai', action: 'KIEM_LAI', projectId: input.duAnId ?? null, userId: me.userId, after: result });
    return result;
  }
}
