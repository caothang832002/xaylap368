// M32-16 (docs/66 mục 7; docs/67 mục 4.5): số liệu đầu kỳ khi chuyển sang dùng phần mềm (công trình đang thi công).
// - Mỗi dự án MỘT bản: ngày chốt + các số lũy kế theo cột báo cáo 368 (phần của 368, sau thuế, số nguyên đồng).
// - Nhập, sửa: quyền SO_DAU_KY_NHAP (kế toán, kế toán trưởng). Duyệt: SO_DAU_KY_DUYET (kế toán trưởng); người lập và người lưu
//   gần nhất không tự duyệt (IAM-02). Duyệt xong là khóa: muốn sửa phải "mở khóa" có lý do (SO_DAU_KY_DUYET), rồi nhập lại, duyệt lại.
// - Mọi lần lưu, duyệt, mở khóa ghi AuditLog (giá trị trước – sau, lý do). Chỉ bản DA_DUYET được báo cáo cộng.
// - Xem: người có SO_DAU_KY_NHAP, SO_DAU_KY_DUYET hoặc DONG_TIEN_XEM ở dự án.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requireDifferentApprover, requirePermission } from '../common/guards.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { OPENING_FIELDS, OPENING_LABELS, validateOpening, type OpeningAmounts, type OpeningApiKey, type OpeningBalance, type OpeningDbKey } from './opening-balance-calc.js';

const ENTITY = 'SO_DAU_KY';
const zAmount = zMoney.optional().default(0n);
const SaveInput = z.object({
  ngayChot: zDate,
  ...(Object.fromEntries(Object.keys(OPENING_FIELDS).map((k) => [k, zAmount])) as Record<OpeningApiKey, typeof zAmount>),
  ghiChu: z.string().trim().max(2000).nullable().optional(),
});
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
    return view(row, await this.history(row.id));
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
      const saved = before
        ? await tx.projectOpeningBalance.update({ where: { id: before.id }, data })
        : await tx.projectOpeningBalance.create({ data: { projectId, ...data, createdById: me.userId } });
      await writeAudit(tx, { entityType: ENTITY, entityId: saved.id, action: before ? 'SUA' : 'LAP', projectId, userId: me.userId, before: before ?? undefined, after: saved });
      return saved;
    });
    return view(row, await this.history(row.id));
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
    return view(row, await this.history(row.id));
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
    return view(row, await this.history(row.id));
  }

  private async history(id: string) {
    return this.prisma.auditLog.findMany({ where: { entityType: ENTITY, entityId: id }, orderBy: { at: 'asc' }, select: { action: true, userId: true, at: true, after: true } });
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }
}
