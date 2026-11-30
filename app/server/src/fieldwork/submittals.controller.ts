// M10-1 (docs/46 mục M10): đề trình hồ sơ — biện pháp thi công, vật liệu, bản vẽ thi công, nhà thầu phụ.
// - Luồng: lập nháp → trình (vòng 1, có hạn trả lời) → bên nhận trả lời: chấp thuận, chấp thuận có ý kiến, không chấp thuận,
//   yêu cầu trình lại → trình lại là THÊM vòng mới; vòng cũ giữ nguyên nội dung, kết quả, tệp (lịch sử các vòng).
// - Trả lời: người có quyền DE_TRINH_TRA_LOI trong dự án. Khi chưa có tài khoản ngoài (việc M8-2), người trong công ty GHI NHẬN
//   HỘ câu trả lời của tư vấn, chủ đầu tư và phải ghi tên người trả lời; người trình ghi nhận kết quả cho chính hồ sơ mình trình
//   thì bắt buộc ghi tên người trả lời của bên nhận.
// - Vòng chờ trả lời quá hạn vào bảng nhắc hạn (fieldwork-queries.ts). Tệp: đính kèm vào đề trình hoặc vào từng vòng.
import { ExternalAllowed, BEN_GIAM_SAT } from '../access/external-access.js';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { canResubmit, numberOf, SUBMITTAL_KINDS, SUBMITTAL_RESULTS, submittalStatusAfter } from './fieldwork-calc.js';
import { seedPartyStatus } from './party-status.js';
import { dueView, historyOf, linkProblems, projectOr404, ReasonInput, userNames, zOptionalText, zText } from './fieldwork-queries.js';

const DraftInput = z.object({
  loai: z.enum(SUBMITTAL_KINDS),
  tieuDe: zText(300, 'Phải ghi tiêu đề đề trình.'),
  nguoiNhan: zText(200, 'Phải ghi người nhận (tư vấn giám sát, chủ đầu tư…).'),
  nguoiNhanDoiTacId: zUuid.nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
});
const SubmitInput = z.object({ noiDung: zText(5000, 'Phải ghi nội dung trình.'), hanTraLoi: zDate });
const RespondInput = z.object({ ketQua: z.enum(SUBMITTAL_RESULTS), yKien: zOptionalText(5000), nguoiTraLoi: zOptionalText(200) });

const STATUSES = ['NHAP', 'CHO_TRA_LOI', 'CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'KHONG_CHAP_THUAN', 'TRINH_LAI', 'HUY'] as const;

async function submittalOr404(scoped: ScopedPrisma, id: string) {
  const row = zUuid.safeParse(id).success ? await scoped.submittal.findUnique({ where: { id }, include: { rounds: { orderBy: { round: 'asc' } } } }) : null;
  if (!row) throw new NotFoundException('Không tìm thấy đề trình.');
  return row;
}
type SubmittalRow = Awaited<ReturnType<typeof submittalOr404>>;

@Controller()
export class SubmittalsController {
  constructor(private readonly prisma: PrismaService) {}

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('du-an/:projectId/de-trinh')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.submittal.findMany({
      where: { projectId, ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}) },
      orderBy: { seq: 'desc' },
      include: { rounds: { orderBy: { round: 'desc' }, take: 1 } },
      take: 1000,
    });
    return rows.map((r) => ({ ...headerView(r), hanTraLoi: r.rounds[0]?.dueDate ?? null, ...dueView(r.rounds[0]?.dueDate ?? at, r.status === 'CHO_TRA_LOI', at) }));
  }

  @ExternalAllowed(...BEN_GIAM_SAT)
  @Get('de-trinh/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') ngay?: string) {
    const scoped = this.prisma.forUser(me);
    return this.view(scoped, await submittalOr404(scoped, id), ngay ? parseInput(zDate, ngay) : today());
  }

  @Post('du-an/:projectId/de-trinh')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'DE_TRINH_LAP', projectId);
    const input = parseInput(DraftInput, body);
    await this.assertLinks(scoped, projectId, input);
    const created = await scoped.$transaction(async (tx) => {
      // Khóa dòng dự án để hai người lập cùng lúc không trùng số.
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const seq = ((await tx.submittal.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const row = await tx.submittal.create({
        data: { projectId, seq, number: numberOf('DT', seq), kind: input.loai, title: input.tieuDe, recipientName: input.nguoiNhan, recipientPartnerId: input.nguoiNhanDoiTacId ?? null, wbsNodeId: input.hangMucId ?? null, createdById: me.userId },
      });
      await seedPartyStatus(tx, projectId, 'DE_TRINH', row.id);
      await writeAudit(tx, { entityType: 'Submittal', entityId: row.id, action: 'LAP', projectId, userId: me.userId, after: row });
      return row;
    });
    return this.view(scoped, await submittalOr404(scoped, created.id), today());
  }

  /** Sửa đề trình còn nháp (chưa trình vòng nào). Chỉ người lập sửa. */
  @Put('de-trinh/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await submittalOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'NHAP') throw new ConflictException('Đề trình đã trình thì không sửa được; cần thay đổi thì trình lại vòng mới.');
    const input = parseInput(DraftInput, body);
    await this.assertLinks(scoped, row.projectId, input);
    await scoped.$transaction(async (tx) => {
      const saved = await tx.submittal.update({ where: { id }, data: { kind: input.loai, title: input.tieuDe, recipientName: input.nguoiNhan, recipientPartnerId: input.nguoiNhanDoiTacId ?? null, wbsNodeId: input.hangMucId ?? null } });
      await writeAudit(tx, { entityType: 'Submittal', entityId: id, action: 'SUA', projectId: row.projectId, userId: me.userId, before: { ...row, rounds: undefined }, after: saved });
    });
    return this.view(scoped, await submittalOr404(scoped, id), today());
  }

  /** Trình vòng đầu (từ nháp). */
  @Post('de-trinh/:id/gui')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await submittalOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    this.assertOwner(row, me);
    if (row.status !== 'NHAP') throw new ConflictException('Chỉ trình được đề trình còn nháp. Đề trình đã có trả lời thì dùng "trình lại".');
    await this.addRound(scoped, me, row, parseInput(SubmitInput, body), 'TRINH');
    return this.view(scoped, await submittalOr404(scoped, id), today());
  }

  /** Trình lại: thêm vòng mới, các vòng trước giữ nguyên. Người có quyền lập đề trình trong dự án đều trình lại được. */
  @Post('de-trinh/:id/trinh-lai')
  async resubmit(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await submittalOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    if (!canResubmit(row.status)) throw new ConflictException('Chỉ trình lại được khi bên nhận yêu cầu trình lại hoặc không chấp thuận.');
    await this.addRound(scoped, me, row, parseInput(SubmitInput, body), 'TRINH_LAI');
    return this.view(scoped, await submittalOr404(scoped, id), today());
  }

  /** Trả lời vòng đang chờ (hoặc ghi nhận hộ câu trả lời của bên nhận). */
  @ExternalAllowed(...BEN_GIAM_SAT)
  @Post('de-trinh/:id/tra-loi')
  async respond(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await submittalOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_TRA_LOI', row.projectId);
    const round = row.rounds.at(-1);
    if (row.status !== 'CHO_TRA_LOI' || !round || round.result) throw new ConflictException('Đề trình không ở trạng thái chờ trả lời.');
    const input = parseInput(RespondInput, body);
    const problems: string[] = [];
    if (input.ketQua !== 'CHAP_THUAN' && !input.yKien) problems.push('Kết quả không phải "chấp thuận" thì phải ghi ý kiến.');
    if (round.submittedById === me.userId && !input.nguoiTraLoi) problems.push('Người trình ghi nhận kết quả cho hồ sơ của mình thì phải ghi tên người trả lời của bên nhận.');
    if (problems.length) throw new BadRequestException({ message: 'Trả lời chưa hợp lệ.', chiTiet: problems });
    await scoped.$transaction(async (tx) => {
      // Chỉ ghi khi vòng chưa có kết quả (hai người trả lời cùng lúc).
      const changed = await tx.submittalRound.updateMany({ where: { id: round.id, result: null }, data: { result: input.ketQua, responseNote: input.yKien || null, responderName: input.nguoiTraLoi || null, respondedById: me.userId, respondedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Vòng trình này vừa được người khác trả lời. Hãy tải lại.');
      await tx.submittal.update({ where: { id }, data: { status: submittalStatusAfter(input.ketQua) } });
      await writeAudit(tx, { entityType: 'Submittal', entityId: id, action: 'TRA_LOI', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: input.ketQua, vong: round.round, ghiChu: input.yKien || null, nguoiTraLoi: input.nguoiTraLoi || null } });
    });
    return this.view(scoped, await submittalOr404(scoped, id), today());
  }

  /** Hủy đề trình chưa được chấp thuận (người lập), phải ghi lý do. Các vòng đã trình vẫn giữ. */
  @Post('de-trinh/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await submittalOr404(scoped, id);
    requirePermission(me, 'DE_TRINH_LAP', row.projectId);
    this.assertOwner(row, me);
    if (row.status === 'CHAP_THUAN' || row.status === 'CHAP_THUAN_CO_Y_KIEN' || row.status === 'HUY') throw new ConflictException('Đề trình đã được chấp thuận hoặc đã hủy thì không hủy được.');
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      const changed = await tx.submittal.updateMany({ where: { id, status: row.status }, data: { status: 'HUY', cancelReason: lyDo } });
      if (changed.count !== 1) throw new ConflictException('Đề trình vừa được người khác thay đổi. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'Submittal', entityId: id, action: 'HUY', projectId: row.projectId, userId: me.userId, before: { trangThai: row.status }, after: { trangThai: 'HUY', ghiChu: lyDo } });
    });
    return this.view(scoped, await submittalOr404(scoped, id), today());
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private assertOwner(row: SubmittalRow, me: UserContext): void {
    if (row.createdById !== me.userId) throw new ForbiddenException('Chỉ người lập đề trình mới sửa, trình lần đầu, hủy được đề trình này.');
  }

  private async assertLinks(scoped: ScopedPrisma, projectId: string, input: z.infer<typeof DraftInput>): Promise<void> {
    const problems = await linkProblems(scoped, this.prisma, projectId, { wbsNodeId: input.hangMucId, partnerId: input.nguoiNhanDoiTacId });
    if (problems.length) throw new BadRequestException({ message: 'Đề trình chưa hợp lệ.', chiTiet: problems });
  }

  private async addRound(scoped: ScopedPrisma, me: UserContext, row: SubmittalRow, input: z.infer<typeof SubmitInput>, action: 'TRINH' | 'TRINH_LAI'): Promise<void> {
    if (input.hanTraLoi < today()) throw new BadRequestException('Hạn trả lời không được trước hôm nay.');
    const round = row.roundCount + 1;
    await scoped.$transaction(async (tx) => {
      // Chỉ thêm vòng khi trạng thái và số vòng chưa bị người khác đổi trước.
      const changed = await tx.submittal.updateMany({ where: { id: row.id, status: row.status, roundCount: row.roundCount }, data: { status: 'CHO_TRA_LOI', roundCount: round } });
      if (changed.count !== 1) throw new ConflictException('Đề trình vừa được người khác thay đổi. Hãy tải lại.');
      await tx.submittalRound.create({ data: { projectId: row.projectId, submittalId: row.id, round, content: input.noiDung, dueDate: input.hanTraLoi, submittedById: me.userId } });
      await writeAudit(tx, { entityType: 'Submittal', entityId: row.id, action, projectId: row.projectId, userId: me.userId, before: { trangThai: row.status, soVong: row.roundCount }, after: { trangThai: 'CHO_TRA_LOI', soVong: round, hanTraLoi: input.hanTraLoi } });
    });
  }

  private async view(scoped: ScopedPrisma, row: SubmittalRow, at: Date) {
    const names = await userNames(this.prisma, [row.createdById, ...row.rounds.flatMap((r) => [r.submittedById, r.respondedById])]);
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const last = row.rounds.at(-1) ?? null;
    return {
      ...headerView(row),
      nguoiLap: name(row.createdById),
      lyDoHuy: row.cancelReason,
      hanTraLoi: last?.dueDate ?? null,
      ...dueView(last?.dueDate ?? at, row.status === 'CHO_TRA_LOI', at),
      duocTrinhLai: canResubmit(row.status),
      vong: row.rounds.map((r) => ({
        id: r.id, vong: r.round, noiDung: r.content, hanTraLoi: r.dueDate, nguoiTrinhId: r.submittedById, nguoiTrinh: name(r.submittedById), trinhLuc: r.submittedAt,
        ketQua: r.result, yKien: r.responseNote, nguoiTraLoi: r.responderName, nguoiGhiNhan: name(r.respondedById), traLoiLuc: r.respondedAt,
      })),
      lichSu: await historyOf(scoped, this.prisma, 'Submittal', row.id),
    };
  }
}

function headerView(r: { id: string; projectId: string; number: string; kind: string; title: string; recipientName: string; recipientPartnerId: string | null; wbsNodeId: string | null; status: string; roundCount: number; createdById: string | null; createdAt: Date }) {
  return {
    id: r.id, projectId: r.projectId, so: r.number, loai: r.kind, tieuDe: r.title, nguoiNhan: r.recipientName, nguoiNhanDoiTacId: r.recipientPartnerId, hangMucId: r.wbsNodeId, trangThai: r.status, soVong: r.roundCount,
    nguoiLapId: r.createdById, lapLuc: r.createdAt,
  };
}
