// M10-1 (docs/46 mục M10): hỏi đáp kỹ thuật — câu hỏi gắn bản vẽ, vị trí; người trả lời; hạn; ảnh hưởng chi phí, tiến độ.
// - Luồng: lập là gửi ngay (chờ trả lời) → trả lời → người hỏi đóng (đã rõ) hoặc hỏi lại (thêm lượt hỏi, hạn mới). Từng lượt
//   hỏi, trả lời giữ nguyên, không sửa, không xóa.
// - Ảnh hưởng chi phí, tiến độ (có, không) ghi khi trả lời hoặc khi đóng; trống là chưa đánh giá. Chỉ là dữ liệu để nối sang
//   phát sinh sau này (PL-25–27, việc DS-1) — chưa sinh phát sinh, chưa có quy tắc pháp lý nào ở đây.
// - Trả lời: quyền DE_TRINH_TRA_LOI; người trong công ty ghi nhận hộ câu trả lời của bên ngoài thì ghi tên người trả lời (bắt
//   buộc nếu chính người hỏi ghi nhận). Phiếu chờ trả lời quá hạn vào bảng nhắc hạn.
import { ExternalAllowed, BEN_GIAM_SAT } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { numberOf } from './fieldwork-calc.js';
import { seedPartyStatus } from './party-status.js';
import { dueView, historyOf, linkProblems, projectOr404, ReasonInput, userNames, zOptionalText, zText } from './fieldwork-queries.js';

const zImpact = z.boolean().nullable().optional();
const CreateInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề câu hỏi.'),
  cauHoi: zText(5000, 'Phải ghi nội dung câu hỏi.'),
  banVe: zOptionalText(300),
  viTri: zOptionalText(300),
  hangMucId: zUuid.nullable().optional(),
  nguoiTraLoi: zText(200, 'Phải ghi người trả lời (tư vấn thiết kế, tư vấn giám sát…).'),
  hanTraLoi: zDate,
});
const AnswerInput = z.object({ noiDung: zText(5000, 'Phải ghi nội dung trả lời.'), nguoiTraLoi: zOptionalText(200), anhHuongChiPhi: zImpact, anhHuongTienDo: zImpact, ghiChuAnhHuong: zOptionalText(1000) });
const AskAgainInput = z.object({ noiDung: zText(5000, 'Phải ghi nội dung hỏi lại.'), hanTraLoi: zDate });
const CloseInput = z.object({ anhHuongChiPhi: zImpact, anhHuongTienDo: zImpact, ghiChuAnhHuong: zOptionalText(1000) });

const STATUSES = ['CHO_TRA_LOI', 'DA_TRA_LOI', 'DONG', 'HUY'] as const;

async function rfiOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.rfi.findUnique({ where: { id }, include: { entries: { orderBy: { createdAt: 'asc' } } } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy phiếu hỏi đáp.');
  return row;
}
type RfiRow = Awaited<ReturnType<typeof rfiOr404>>;

@Controller()
export class RfisController {
  constructor(private readonly prisma: PrismaService) {}

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('du-an/:projectId/hoi-dap')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.rfi.findMany({ where: { projectId, ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}) }, orderBy: { seq: 'desc' }, take: 1000 });
    return rows.map((r) => ({ ...headerView(r), ...dueView(r.dueDate, r.status === 'CHO_TRA_LOI', at) }));
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('hoi-dap/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, await rfiOr404(scoped, id), ngay ? parseInput(zDate, ngay) : today());
  }

  @Post('du-an/:projectId/hoi-dap')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'DE_TRINH_LAP', projectId);
    const input = parseInput(CreateInput, body);
    const problems = await linkProblems(scoped, this.prisma, projectId, { wbsNodeId: input.hangMucId });
    if (input.hanTraLoi < today()) problems.push('Hạn trả lời không được trước hôm nay.');
    if (problems.length) throw new BadRequestException({ message: 'Phiếu hỏi đáp chưa hợp lệ.', chiTiet: problems });
    const created = await scoped.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.rfi.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.rfi.create({
        data: {
          projectId, seq, number: numberOf('HOI', seq), subject: input.tieuDe, drawingRef: input.banVe || null, location: input.viTri || null, wbsNodeId: input.hangMucId ?? null, assigneeName: input.nguoiTraLoi, dueDate: input.hanTraLoi, createdById: me.userId,
          entries: { create: [{ projectId, kind: 'HOI', content: input.cauHoi, createdById: me.userId }] },
        },
      });
      await seedPartyStatus(tx, projectId, 'HOI_DAP', row.id);
      await writeAudit(tx, { entityType: 'Rfi', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.view(scoped, await rfiOr404(scoped, created.id), today());
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('hoi-dap/:id/tra-loi')
  async answer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await rfiOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_TRA_LOI', row.projectId);
    if (row.status !== 'CHO_TRA_LOI') throw new ConflictException('Phiếu hỏi đáp không ở trạng thái chờ trả lời.');
    const input = parseInput(AnswerInput, body);
    if (row.createdById === me.userId && !input.nguoiTraLoi) throw new BadRequestException('Người hỏi ghi nhận câu trả lời cho phiếu của mình thì phải ghi tên người trả lời.');
    await scoped.$transaction(async (tx) => {
      const changed = await tx.rfi.updateMany({ where: { id, status: 'CHO_TRA_LOI' }, data: { status: 'DA_TRA_LOI', ...impactData(input, row) } });
      if (changed.count !== 1) throw new ConflictException('Phiếu vừa được người khác thay đổi. Hãy tải lại.');
      await tx.rfiEntry.create({ data: { projectId: row.projectId, rfiId: id, kind: 'TRA_LOI', content: input.noiDung, authorName: input.nguoiTraLoi || null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Rfi', entityId: id, action: 'TRA_LOI', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'DA_TRA_LOI', nguoiTraLoi: input.nguoiTraLoi || null, anhHuongChiPhi: input.anhHuongChiPhi ?? null, anhHuongTienDo: input.anhHuongTienDo ?? null } });
    });
    return this.view(scoped, await rfiOr404(scoped, id), today());
  }

  /** Hỏi lại khi câu trả lời chưa rõ: thêm lượt hỏi, đặt hạn mới, phiếu về chờ trả lời. */
  @Post('hoi-dap/:id/hoi-lai')
  async askAgain(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await rfiOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    if (row.status !== 'DA_TRA_LOI') throw new ConflictException('Chỉ hỏi lại được phiếu đã có trả lời và chưa đóng.');
    const input = parseInput(AskAgainInput, body);
    if (input.hanTraLoi < today()) throw new BadRequestException('Hạn trả lời không được trước hôm nay.');
    await scoped.$transaction(async (tx) => {
      const changed = await tx.rfi.updateMany({ where: { id, status: 'DA_TRA_LOI' }, data: { status: 'CHO_TRA_LOI', dueDate: input.hanTraLoi } });
      if (changed.count !== 1) throw new ConflictException('Phiếu vừa được người khác thay đổi. Hãy tải lại.');
      await tx.rfiEntry.create({ data: { projectId: row.projectId, rfiId: id, kind: 'HOI', content: input.noiDung, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'Rfi', entityId: id, action: 'HOI_LAI', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status, hanTraLoi: row.dueDate }, after: { trangThai: 'CHO_TRA_LOI', hanTraLoi: input.hanTraLoi } });
    });
    return this.view(scoped, await rfiOr404(scoped, id), today());
  }

  /** Đóng phiếu đã có trả lời (người hỏi xác nhận đã rõ); ghi luôn đánh giá ảnh hưởng chi phí, tiến độ nếu có. */
  @Post('hoi-dap/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await rfiOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'DA_TRA_LOI') throw new ConflictException('Chỉ đóng được phiếu đã có trả lời.');
    const input = parseInput(CloseInput, body ?? {});
    await scoped.$transaction(async (tx) => {
      const changed = await tx.rfi.updateMany({ where: { id, status: 'DA_TRA_LOI' }, data: { status: 'DONG', closedById: me.userId, closedAt: new Date(), ...impactData(input, row) } });
      if (changed.count !== 1) throw new ConflictException('Phiếu vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Rfi', entityId: id, action: 'DONG', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'DONG', ...impactData(input, row) } });
    });
    return this.view(scoped, await rfiOr404(scoped, id), today());
  }

  @Post('hoi-dap/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await rfiOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'CHO_TRA_LOI') throw new ConflictException('Chỉ hủy được phiếu chưa có trả lời.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.rfi.updateMany({ where: { id, status: 'CHO_TRA_LOI' }, data: { status: 'HUY', cancelReason: lyDo } });
      if (changed.count !== 1) throw new ConflictException('Phiếu vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Rfi', entityId: id, action: 'HUY', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'HUY', ghiChu: lyDo } });
    });
    return this.view(scoped, await rfiOr404(scoped, id), today());
  }

  private assertOwner(row: RfiRow, me: UserContext): void {
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người hỏi mới đóng, hủy được phiếu hỏi đáp này.');
  }

  private async view(scoped: ScopedPrisma, row: RfiRow, at: Date) {
    const names = await userNames(this.prisma, [row.createdById, row.closedById, ...row.entries.map((e) => e.createdById)]);
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return {
      ...headerView(row),
      ...dueView(row.dueDate, row.status === 'CHO_TRA_LOI', at),
      nguoiHoi: name(row.createdById),
      nguoiDong: name(row.closedById),
      dongLuc: row.closedAt,
      lyDoHuy: row.cancelReason,
      luot: row.entries.map((e) => ({ id: e.id, loai: e.kind, noiDung: e.content, nguoiTraLoi: e.authorName, nguoiGhi: name(e.createdById), luc: e.createdAt })),
      lichSu: await historyOf(scoped, this.prisma, 'Rfi', row.id),
    };
  }
}

/** Ảnh hưởng chi phí, tiến độ: chỉ ghi đè phần người dùng có gửi; không gửi thì giữ đánh giá đang có. */
function impactData(input: { anhHuongChiPhi?: boolean | null; anhHuongTienDo?: boolean | null; ghiChuAnhHuong?: string | null }, row: { costImpact: boolean | null; scheduleImpact: boolean | null; impactNote: string | null }) {
  return {
    costImpact: input.anhHuongChiPhi === undefined ? row.costImpact : input.anhHuongChiPhi,
    scheduleImpact: input.anhHuongTienDo === undefined ? row.scheduleImpact : input.anhHuongTienDo,
    impactNote: input.ghiChuAnhHuong === undefined ? row.impactNote : input.ghiChuAnhHuong || null,
  };
}

function headerView(r: { id: string; projectId: string; number: string; subject: string; drawingRef: string | null; location: string | null; wbsNodeId: string | null; assigneeName: string; dueDate: Date; status: string; costImpact: boolean | null; scheduleImpact: boolean | null; impactNote: string | null; createdById: string | null; createdAt: Date }) {
  return {
    id: r.id, projectId: r.projectId, so: r.number, tieuDe: r.subject, banVe: r.drawingRef, viTri: r.location, hangMucId: r.wbsNodeId, nguoiTraLoi: r.assigneeName, hanTraLoi: r.dueDate, trangThai: r.status,
    anhHuongChiPhi: r.costImpact, anhHuongTienDo: r.scheduleImpact, ghiChuAnhHuong: r.impactNote, nguoiHoiId: r.createdById, lapLuc: r.createdAt,
  };
}
