// M32-16 (docs/66 mục 7; docs/67 mục 4.5): số liệu đầu kỳ khi chuyển sang dùng phần mềm (công trình đang thi công).
// - Mỗi dự án MỘT bản: ngày chốt + các số lũy kế theo cột báo cáo 368 (phần của 368, sau thuế, số nguyên đồng).
// - Nhập, sửa: quyền SO_DAU_KY_NHAP (kế toán, kế toán trưởng). Duyệt: SO_DAU_KY_DUYET (kế toán trưởng); người lập và người lưu
//   gần nhất không tự duyệt (IAM-02). Duyệt xong là khóa: muốn sửa phải "mở khóa" có lý do (SO_DAU_KY_DUYET), rồi nhập lại, duyệt lại.
// - Mọi lần lưu, duyệt, mở khóa ghi AuditLog (giá trị trước – sau, lý do). Chỉ bản DA_DUYET được báo cáo cộng.
// - Xem: người có SO_DAU_KY_NHAP, SO_DAU_KY_DUYET hoặc DONG_TIEN_XEM ở dự án.
// - M32-16c: nhập nhiều dự án từ tệp Excel theo mẫu báo cáo 368 "Danh sách dự án" (opening-balance-import.ts): đọc thử trước, `?ghi=1`
//   mới ghi khi không còn dòng lỗi; mỗi dòng thành bản NHAP chờ kế toán trưởng duyệt; dự án đã duyệt (đã khóa) hoặc không có quyền nhập
//   thì bỏ qua và báo. Vị trí cột là cấu hình `soDauKyExcel` (mặc định CHUA-DOI-CHIEU).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { MAX_COST_UPLOAD_BYTES, readUploadedWorkbook, uploadedName, type UploadedExcel } from '../cost/cost-queries.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  DEFAULT_OPENING_IMPORT_CONFIG, IMPORT_COLUMN_KEYS, OPENING_IMPORT_SETTING_KEY, openingImportConfigOf, pickSheet, readOpeningRows, validateImportConfig, type OpeningImportConfig,
} from './opening-balance-import.js';
import type { Money } from '../money/money.js';
import { OPENING_FIELDS, OPENING_LABELS, openingEditProblems, validateOpening, type OpeningAmounts, type OpeningApiKey, type OpeningBalance, type OpeningDbKey } from './opening-balance-calc.js';

const ENTITY = 'SO_DAU_KY';
const zAmount = zMoney.optional().default(0n);
const SaveInput = z.object({
  ngayChot: zDate,
  ...(Object.fromEntries(Object.keys(OPENING_FIELDS).map((k) => [k, zAmount])) as Record<OpeningApiKey, typeof zAmount>),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
});
const ImportInput = z.object({ ngayChot: zDate });
const ImportConfigInput = z.object({
  trangTinh: z.string().trim().max(100).nullable().optional(),
  dongBatDau: z.number().int().min(1).max(1000).optional(),
  cot: z.object(Object.fromEntries(IMPORT_COLUMN_KEYS.map((k) => [k, z.string().trim().max(3).nullable().optional()])) as Record<(typeof IMPORT_COLUMN_KEYS)[number], z.ZodOptional<z.ZodNullable<z.ZodString>>>).partial().optional(),
  doiChieu: z.enum(['CHUA-DOI-CHIEU', 'DA-DOI-CHIEU']).optional(),
});
/** Số dòng tối đa một lần nhập (mỗi dòng một dự án). */
const MAX_IMPORT_ROWS = 2000;
const ZERO_AMOUNTS = Object.fromEntries(Object.values(OPENING_FIELDS).map((db) => [db, 0n])) as OpeningAmounts;
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do mở khóa.').max(1000) });

type Row = Awaited<ReturnType<PrismaService['projectOpeningBalance']['findUniqueOrThrow']>>;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Bản ghi CSDL → số đầu kỳ dùng trong tính toán. */
export function toOpening(r: Row): OpeningBalance {
  const out = { id: r.id, projectId: r.projectId, cutoffIso: iso(r.cutoffDate) } as OpeningBalance;
  for (const db of Object.values(OPENING_FIELDS)) out[db] = r[db];
  return out;
}

/** Số đầu kỳ ĐÃ DUYỆT của các dự án (qua lớp lọc phạm vi). Dự án không có hoặc chưa duyệt thì không có trong kết quả. */
export async function loadApprovedOpenings(scoped: ScopedPrisma, projectIds: readonly string[]): Promise<Map<string, OpeningBalance>> {
  if (!projectIds.length) return new Map();
  const rows = await scoped.projectOpeningBalance.findMany({ where: { projectId: { in: [...projectIds] }, status: 'DA_DUYET' } });
  return new Map(rows.map((r) => [r.projectId, toOpening(r)]));
}

/**
 * M32-16f: tiền thu (còn hiệu lực) đã phân bổ vào nợ phiếu giá đầu kỳ: tổng, ngày thu sớm nhất. `excludeEntryId` bỏ một lần thu (đang
 * đặt lại phân bổ), `toIso` chỉ tính lần thu có ngày ≤ ngày đó (báo cáo, tổng quan).
 */
export async function openingAllocated(db: Pick<ScopedPrisma, 'cashAllocation'>, openingId: string, opts: { excludeEntryId?: string; toIso?: string } = {}): Promise<{ amount: Money; earliestIso: string | null; rows: { cashEntryId: string; dateIso: string; documentRef: string; amount: Money }[] }> {
  const found = await db.cashAllocation.findMany({
    where: { openingBalanceId: openingId, cashEntry: { cancelledAt: null, direction: 'THU', ...(opts.toIso ? { date: { lte: new Date(`${opts.toIso}T00:00:00.000Z`) } } : {}) }, ...(opts.excludeEntryId ? { cashEntryId: { not: opts.excludeEntryId } } : {}) },
    select: { amount: true, cashEntry: { select: { id: true, date: true, documentRef: true } } },
  });
  const rows = found.map((r) => ({ cashEntryId: r.cashEntry.id, dateIso: iso(r.cashEntry.date), documentRef: r.cashEntry.documentRef, amount: r.amount })).sort((x, y) => (x.dateIso < y.dateIso ? -1 : x.dateIso > y.dateIso ? 1 : 0));
  return { amount: rows.reduce((sum, r) => sum + r.amount, 0n), earliestIso: rows[0]?.dateIso ?? null, rows };
}

/** M32-16f: lưu số đầu kỳ mới không được làm sai các phân bổ tiền thu đã có vào nợ đầu kỳ. */
async function assertCoversAllocations(db: Pick<ScopedPrisma, 'cashAllocation'>, openingId: string, cutoffIso: string, unpaid: Money): Promise<void> {
  const done = await openingAllocated(db, openingId);
  const problems = openingEditProblems(cutoffIso, unpaid, done.amount, done.earliestIso);
  if (problems.length) throw new BadRequestException(problems.join(' '));
}

function view(r: Row, history: { action: string; userId: string | null; at: Date; after: unknown }[]) {
  const soLieu: Record<string, string> = {};
  for (const [api, db] of Object.entries(OPENING_FIELDS)) soLieu[api] = r[db as OpeningDbKey].toString();
  const received = r.advanceReceivedBeforeYear;
  return {
    id: r.id,
    projectId: r.projectId,
    ngayChot: iso(r.cutoffDate),
    trangThai: r.status,
    soLieu,
    nhan: OPENING_LABELS,
    duUngDauNam: (received - r.advanceRecoveredBeforeYear).toString(),
    ghiChu: r.note,
    nguoiLap: r.createdById,
    nguoiSuaCuoi: r.updatedById,
    nguoiDuyet: r.approvedById,
    duyetLuc: r.approvedAt,
    nhatKy: history.map((h) => ({ hanhDong: h.action, nguoi: h.userId, luc: h.at, chiTiet: h.after })),
  };
}

@Controller()
export class OpeningBalancesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('du-an/:projectId/so-dau-ky')
  async get(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET', 'DONG_TIEN_XEM'].some((p) => can(me, p as 'DONG_TIEN_XEM', projectId))) {
      throw new ForbiddenException('Bạn không có quyền xem số liệu đầu kỳ của dự án này.');
    }
    const row = await scoped.projectOpeningBalance.findUnique({ where: { projectId } });
    if (!row) return null;
    return this.full(scoped, row);
  }

  /** Lập hoặc sửa (chỉ khi chưa duyệt). Đã duyệt → 409, phải mở khóa có lý do trước. */
  @Put('du-an/:projectId/so-dau-ky')
  async save(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'SO_DAU_KY_NHAP', projectId);
    const input = parseInput(SaveInput, body ?? {});
    const amounts = {} as OpeningAmounts;
    for (const [api, db] of Object.entries(OPENING_FIELDS) as [OpeningApiKey, OpeningDbKey][]) amounts[db] = input[api];
    const cutoffIso = iso(input.ngayChot);
    validateOpening(cutoffIso, amounts);
    const data = { cutoffDate: input.ngayChot, ...amounts, note: input.ghiChu ?? null, updatedById: me.userId };
    const row = await scoped.$transaction(async (tx) => {
      const before = await tx.projectOpeningBalance.findUnique({ where: { projectId } });
      if (before?.status === 'DA_DUYET') throw new ConflictException('Số liệu đầu kỳ đã duyệt và đã khóa. Muốn sửa, kế toán trưởng mở khóa (ghi lý do) trước.');
      if (before) await assertCoversAllocations(tx, before.id, cutoffIso, amounts.unpaidOnInvoices);
      const saved = before
        ? await tx.projectOpeningBalance.update({ where: { id: before.id }, data })
        : await tx.projectOpeningBalance.create({ data: { projectId, ...data, createdById: me.userId } });
      await writeAudit(tx, { entityType: ENTITY, entityId: saved.id, action: before ? 'SUA' : 'LAP', projectId, userId: me.userId, before: before ?? undefined, after: saved });
      return saved;
    });
    return this.full(scoped, row);
  }

  /** Kế toán trưởng duyệt → khóa. Người lập, người lưu gần nhất không tự duyệt. */
  @Post('du-an/:projectId/so-dau-ky/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'SO_DAU_KY_DUYET', projectId);
    const row = await scoped.$transaction(async (tx) => {
      const current = await tx.projectOpeningBalance.findUnique({ where: { projectId } });
      if (!current) throw new NotFoundException('Dự án chưa có số liệu đầu kỳ.');
      if (current.status === 'DA_DUYET') throw new ConflictException('Số liệu đầu kỳ đã được duyệt.');
      requireDifferentApprover(current.createdById, me.userId);
      requireDifferentApprover(current.updatedById, me.userId);
      const saved = await tx.projectOpeningBalance.update({ where: { id: current.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      await writeAudit(tx, { entityType: ENTITY, entityId: saved.id, action: 'DUYET', projectId, userId: me.userId, before: { trangThai: current.status }, after: { trangThai: saved.status } });
      return saved;
    });
    return this.full(scoped, row);
  }

  /** Mở khóa bản đã duyệt để sửa: bắt buộc lý do, ghi nhật ký; báo cáo thôi cộng số đầu kỳ đến khi duyệt lại. */
  @Post('du-an/:projectId/so-dau-ky/mo-khoa')
  async unlock(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'SO_DAU_KY_DUYET', projectId);
    const { lyDo } = parseInput(ReasonInput, body ?? {});
    const row = await scoped.$transaction(async (tx) => {
      const current = await tx.projectOpeningBalance.findUnique({ where: { projectId } });
      if (!current) throw new NotFoundException('Dự án chưa có số liệu đầu kỳ.');
      if (current.status !== 'DA_DUYET') throw new BadRequestException('Số liệu đầu kỳ chưa duyệt nên không cần mở khóa.');
      const saved = await tx.projectOpeningBalance.update({ where: { id: current.id }, data: { status: 'NHAP', approvedById: null, approvedAt: null } });
      await writeAudit(tx, { entityType: ENTITY, entityId: saved.id, action: 'MO_KHOA', projectId, userId: me.userId, before: { trangThai: current.status, duyetBoi: current.approvedById }, after: { trangThai: saved.status, lyDo } });
      return saved;
    });
    return this.full(scoped, row);
  }

  /** Bản xem kèm nhật ký và (M32-16f) số tiền thu đã phân bổ vào nợ phiếu giá đầu kỳ, nợ đầu kỳ còn lại. */
  private async full(scoped: ScopedPrisma, row: Row) {
    const done = await openingAllocated(scoped, row.id);
    return { ...view(row, await this.history(row.id)), noDauKyDaPhanBo: done.amount.toString(), noDauKyConLai: (row.unpaidOnInvoices - done.amount).toString() };
  }

  // ---------------------------------------------------------------- M32-16c: nhập từ tệp Excel

  /** Cấu hình vị trí cột của mẫu Excel: ai nhập hoặc duyệt số đầu kỳ ở bất kỳ dự án nào thì xem được. */
  @Get('cau-hinh/so-dau-ky-excel')
  async getImportConfig(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'SO_DAU_KY_NHAP') && !canAnywhere(me, 'SO_DAU_KY_DUYET')) throw new ForbiddenException('Bạn không có quyền nhập số liệu đầu kỳ.');
    return { ...(await this.importConfig()), macDinh: DEFAULT_OPENING_IMPORT_CONFIG };
  }

  /** Sửa cấu hình: kế toán trưởng toàn công ty (SO_DAU_KY_DUYET); ghi nhật ký. */
  @Put('cau-hinh/so-dau-ky-excel')
  async putImportConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'SO_DAU_KY_DUYET', null);
    const input = parseInput(ImportConfigInput, body ?? {});
    const before = await this.importConfig();
    const next: OpeningImportConfig = openingImportConfigOf({ ...before, ...input, cot: { ...before.cot, ...(input.cot ?? {}) } });
    for (const key of IMPORT_COLUMN_KEYS) if (input.cot && key in input.cot && input.cot[key] === null) next.cot[key] = null;
    const problems = validateImportConfig(next);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    await this.prisma.$transaction(async (tx) => {
      const value = next as unknown as object;
      await tx.appSetting.upsert({ where: { key: OPENING_IMPORT_SETTING_KEY }, create: { key: OPENING_IMPORT_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: OPENING_IMPORT_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: next });
    });
    return next;
  }

  /**
   * Nhập số đầu kỳ nhiều dự án từ tệp Excel (trường `tep`, kèm `ngayChot`). Mặc định chỉ đọc thử; `?ghi=1` ghi khi KHÔNG còn dòng
   * lỗi (còn lỗi thì không ghi dòng nào). Dòng "bỏ qua" (đã duyệt, không có quyền, mã không khớp) không chặn việc ghi các dòng khác.
   */
  @Post('so-dau-ky/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_COST_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @UploadedFile() file: UploadedExcel | undefined, @Body() body: unknown, @Query('ghi') commit?: string) {
    if (!canAnywhere(me, 'SO_DAU_KY_NHAP')) throw new ForbiddenException('Bạn không có quyền nhập số liệu đầu kỳ.');
    const { ngayChot } = parseInput(ImportInput, body ?? {});
    const cutoffIso = iso(ngayChot);
    const config = await this.importConfig();
    const scoped = this.prisma.forUser(me);
    const projects = await scoped.project.findMany({ select: { id: true, code: true, name: true } });
    const byCode = new Map(projects.map((p) => [p.code.trim().toUpperCase(), p]));
    const sheets = await readUploadedWorkbook(file);
    const sheet = pickSheet(sheets, config, new Set(byCode.keys()));
    if (!sheet) {
      throw new BadRequestException(config.trangTinh
        ? `Tệp không có trang tính "${config.trangTinh}" (theo cấu hình nhập số đầu kỳ).`
        : `Không có dòng nào có mã công trình (cột ${config.cot.maCongTrinh}) khớp mã dự án bạn xem được.`);
    }
    const { dong, khongKhop } = readOpeningRows(sheet.rows, config, new Set(byCode.keys()));
    const loi: string[] = [];
    if (dong.length > MAX_IMPORT_ROWS) loi.push(`Tệp có ${dong.length} dòng dự án, vượt giới hạn ${MAX_IMPORT_ROWS} dòng một lần nhập.`);
    const existing = await scoped.projectOpeningBalance.findMany({ where: { projectId: { in: dong.map((r) => byCode.get(r.ma.toUpperCase())!.id) } } });
    const current = new Map(existing.map((r) => [r.projectId, r]));
    const seen = new Map<string, number>();
    const plan: { projectId: string; amounts: OpeningAmounts; note: string | null }[] = [];
    const out = dong.slice(0, MAX_IMPORT_ROWS).map((r) => {
      const project = byCode.get(r.ma.toUpperCase())!;
      const base = { dong: r.dong, ma: r.ma, duAnId: project.id, tenDuAn: project.name, soLieu: Object.fromEntries(Object.entries(r.soLieu).map(([k, v]) => [k, v!.toString()])) };
      const reasons = [...r.loi];
      const firstRow = seen.get(project.id);
      if (firstRow !== undefined) reasons.push(`Mã công trình trùng với dòng ${firstRow}.`);
      seen.set(project.id, firstRow ?? r.dong);
      if (!can(me, 'SO_DAU_KY_NHAP', project.id)) return { ...base, trangThai: 'BO_QUA' as const, lyDo: ['Bạn không có quyền nhập số liệu đầu kỳ của dự án này.'] };
      const before = current.get(project.id);
      if (before?.status === 'DA_DUYET') return { ...base, trangThai: 'BO_QUA' as const, lyDo: ['Số liệu đầu kỳ đã duyệt và đã khóa — bỏ qua. Muốn thay, kế toán trưởng mở khóa (ghi lý do) rồi nhập lại.'] };
      // Trường không có trong mẫu giữ số của bản nháp đang có (chưa có bản thì 0).
      const amounts = { ...ZERO_AMOUNTS } as OpeningAmounts;
      if (before) for (const db of Object.values(OPENING_FIELDS)) amounts[db] = before[db];
      for (const [api, value] of Object.entries(r.soLieu) as [OpeningApiKey, bigint][]) amounts[OPENING_FIELDS[api]] = value;
      if (!reasons.length) {
        try {
          validateOpening(cutoffIso, amounts);
        } catch (error) {
          if (!(error instanceof BadRequestException)) throw error;
          reasons.push(String((error.getResponse() as { message?: string }).message ?? error.message));
        }
      }
      if (reasons.length) return { ...base, trangThai: 'LOI' as const, lyDo: reasons };
      plan.push({ projectId: project.id, amounts, note: r.ghiChu ?? before?.note ?? null });
      return { ...base, trangThai: 'GHI' as const, lyDo: before ? ['Thay số của bản nháp đang có.'] : [] };
    });
    if (out.some((r) => r.trangThai === 'LOI')) loi.push('Còn dòng lỗi: sửa tệp rồi đọc thử lại, chưa ghi dòng nào.');
    if (!plan.length && !loi.length) loi.push('Không có dòng nào để ghi.');
    const write = commit === '1' && loi.length === 0;
    if (write) {
      const fileName = uploadedName(file!);
      await scoped.$transaction(async (tx) => {
        for (const item of plan) {
          const before = await tx.projectOpeningBalance.findUnique({ where: { projectId: item.projectId } });
          if (before?.status === 'DA_DUYET') throw new ConflictException('Có dự án vừa được duyệt số liệu đầu kỳ trong lúc nhập. Hãy đọc thử lại.');
          if (before) await assertCoversAllocations(tx, before.id, cutoffIso, item.amounts.unpaidOnInvoices);
          const data = { cutoffDate: ngayChot, ...item.amounts, note: item.note, updatedById: me.userId };
          const saved = before
            ? await tx.projectOpeningBalance.update({ where: { id: before.id }, data })
            : await tx.projectOpeningBalance.create({ data: { projectId: item.projectId, ...data, createdById: me.userId } });
          await writeAudit(tx, { entityType: ENTITY, entityId: saved.id, action: 'NHAP_EXCEL', projectId: item.projectId, userId: me.userId, before: before ?? undefined, after: { ...saved, tep: fileName } });
        }
      });
    }
    return {
      trangTinh: sheet.name, ngayChot: cutoffIso, doiChieuMau: config.doiChieu, dong: out, khongKhop,
      soDongGhi: plan.length, soDongBoQua: out.filter((r) => r.trangThai === 'BO_QUA').length + khongKhop.length, loi, daGhi: write,
    };
  }

  private async importConfig(): Promise<OpeningImportConfig> {
    const setting = await this.prisma.appSetting.findUnique({ where: { key: OPENING_IMPORT_SETTING_KEY } });
    return openingImportConfigOf(setting?.value);
  }

  private async history(id: string) {
    return this.prisma.auditLog.findMany({ where: { entityType: ENTITY, entityId: id }, orderBy: { at: 'asc' }, select: { action: true, userId: true, at: true, after: true } });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }
}
