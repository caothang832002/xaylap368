// M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội — phần còn lại của M32-15.
// - Đội trưởng (quyền HOAN_UNG_LAP ở dự án) gom các khoản MÌNH đã tự quyết theo hạn mức (phiên duyệt DA_DUYET có `values.tuQuyet` của đơn
//   mua, đề nghị chi) trong một kỳ thành một đề nghị hoàn ứng. Mỗi khoản chỉ nằm trong một đề nghị; đề nghị hủy thì khoản được trả lại.
// - Đề nghị đi luồng duyệt THƯỜNG của M14, loại DE_NGHI_HOAN_UNG (bảng hạn mức; mẫu 368 đặt khuôn đầy đủ của QC-02). Không có bậc tự quyết.
// - Người duyệt thấy danh sách khoản tự quyết kèm loại, mã chứng từ gốc (giao diện dựng liên kết sang chứng từ).
// - Xem: người lập; người có DON_MUA_XEM hoặc DONG_TIEN_XEM ở dự án; người đang được chờ duyệt hoặc đã ghi bước duyệt của đề nghị.
// - Tiền là số nguyên đồng; tổng = cộng đúng các khoản (gồm thuế GTGT), không làm tròn.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { activeRoleAssignments, waitingUsers } from '../approvals/approval-service.js';
import { SELF_DECIDE_DOC_TYPES } from '../approvals/approval-calc.js';
import { DOC_TYPE_DEFS, isDocType } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, parseBranchDecision, startDocumentApproval } from '../approvals/module-link.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { nextReimbursementNumber, reimbursableItems, sumAmounts, type SelfDecidedCandidate } from './team-reimbursement-calc.js';

const DOC = 'DE_NGHI_HOAN_UNG' as const;
const PeriodInput = z.object({ tuNgay: zDate, denNgay: zDate, ghiChu: z.string().trim().max(1000).nullable().optional() });
const DecideInput = z.object({ yKien: z.string().trim().max(1000).nullable().optional(), thayCho: zUuid.nullable().optional() }).passthrough();
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) }).passthrough();
const PreviewQuery = z.object({ tuNgay: zDate, denNgay: zDate });

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type Row = Awaited<ReturnType<PrismaService['teamReimbursement']['findUniqueOrThrow']>> & { items: { id: string; approvalRequestId: string; docType: string; docId: string; title: string | null; amount: bigint; decidedAt: Date }[] };

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

@Controller()
export class TeamReimbursementsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách đề nghị của dự án: người có DON_MUA_XEM / DONG_TIEN_XEM thấy cả dự án; đội trưởng thấy đề nghị của mình. */
  @Get('du-an/:projectId/hoan-ung')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    const all = this.canViewAll(me, projectId);
    if (!all && !can(me, 'HOAN_UNG_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem đề nghị hoàn ứng của dự án này.');
    const rows = await scoped.teamReimbursement.findMany({ where: { projectId, ...(all ? {} : { createdById: me.userId }) }, orderBy: [{ createdAt: 'desc' }], take: 500 });
    const names = await this.names(rows.map((r) => r.createdById));
    return rows.map((r) => ({ id: r.id, so: r.number, tuNgay: day(r.fromDate), denNgay: day(r.toDate), trangThai: r.status, tongTien: r.total.toString(), nguoiLap: { id: r.createdById, hoTen: names.get(r.createdById) ?? null }, trinhLuc: r.submittedAt }));
  }

  /** Xem trước các khoản tự quyết của chính đội trưởng trong kỳ, chưa nằm trong đề nghị nào. */
  @Get('du-an/:projectId/hoan-ung/khoan-tu-quyet')
  async preview(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query() query: Record<string, string>) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'HOAN_UNG_LAP', projectId);
    const q = parseInput(PreviewQuery, query ?? {});
    this.assertPeriod(q.tuNgay, q.denNgay);
    const items = reimbursableItems(await this.candidates(projectId, me.userId), me.userId, q.tuNgay, q.denNgay, null);
    const titles = await this.titles(items.map((i) => i.requestId));
    return { khoan: items.map((i) => this.itemView({ approvalRequestId: i.requestId, docType: i.docType, docId: i.docId, title: titles.get(i.requestId) ?? null, amount: i.amount!, decidedAt: i.submittedDate })), tongTien: sumAmounts(items).toString() };
  }

  @Post('du-an/:projectId/hoan-ung')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'HOAN_UNG_LAP', projectId);
    const input = parseInput(PeriodInput, body);
    this.assertPeriod(input.tuNgay, input.denNgay);
    const id = await scoped.$transaction(async (tx) => {
      // Khóa dòng dự án để đánh số và gom khoản không trùng khi hai người cùng lập.
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
      const existing = await tx.teamReimbursement.findMany({ where: { projectId }, select: { number: true } });
      const created = await tx.teamReimbursement.create({ data: { projectId, number: nextReimbursementNumber(existing.map((e) => e.number)), fromDate: input.tuNgay, toDate: input.denNgay, note: input.ghiChu ?? null, createdById: me.userId } });
      const total = await this.gather(tx, created.id, projectId, me.userId, input.tuNgay, input.denNgay);
      await writeAudit(tx, { entityType: 'TeamReimbursement', entityId: created.id, action: 'TAO', projectId, userId: me.userId, after: { so: created.number, tuNgay: day(input.tuNgay), denNgay: day(input.denNgay), tongTien: total.toString() } });
      return created.id;
    });
    return this.view(scoped, me, await this.find(scoped, id));
  }

  @Get('hoan-ung/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.find(scoped, id);
    await this.assertCanView(me, row);
    return this.view(scoped, me, row);
  }

  /** Sửa kỳ, ghi chú của đề nghị nháp hoặc bị trả lại — gom lại khoản theo kỳ mới (đề nghị về nháp). */
  @Put('hoan-ung/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.find(scoped, id);
    this.requireOwner(me, row);
    const input = parseInput(PeriodInput, body);
    this.assertPeriod(input.tuNgay, input.denNgay);
    await scoped.$transaction(async (tx) => {
      await this.transitionIn(tx, me, row, ['NHAP', 'TRA_LAI'], 'SUA', { status: 'NHAP', fromDate: input.tuNgay, toDate: input.denNgay, note: input.ghiChu ?? null });
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${row.projectId}::uuid FOR UPDATE`;
      await tx.teamReimbursementItem.deleteMany({ where: { reimbursementId: row.id } });
      await this.gather(tx, row.id, row.projectId, row.createdById, input.tuNgay, input.denNgay);
    });
    return this.view(scoped, me, await this.find(scoped, id));
  }

  @Post('hoan-ung/:id/trinh')
  async submit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const row = await this.find(scoped, id);
    this.requireOwner(me, row);
    if (row.items.length === 0) throw new ConflictException('Đề nghị hoàn ứng chưa có khoản tự quyết nào; không trình được.');
    const out = await scoped.$transaction(async (tx) => {
      await this.transitionIn(tx, me, row, ['NHAP'], 'TRINH', { status: 'CHO_DUYET', submittedAt: new Date(), decidedById: null, decidedAt: null, decisionNote: null });
      const started = await startDocumentApproval(tx, this.prisma, me, DOC, row.id, this.docInfo(row));
      // Loại DE_NGHI_HOAN_UNG không có bậc tự quyết (chỉ DON_MUA, DE_NGHI_CHI) — phòng khi bảng hạn mức chỉ có một bậc không có cấp.
      if (started.phien.status === 'DA_DUYET') await tx.teamReimbursement.update({ where: { id: row.id }, data: { status: 'DA_DUYET', decidedAt: new Date() } });
      return started;
    });
    return { ...(await this.view(scoped, me, await this.find(scoped, id))), canhBaoDuyet: out.canhBao };
  }

  @Post('hoan-ung/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'DUYET', body);
  }

  @Post('hoan-ung/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    return this.decide(me, id, 'TRA_LAI', body);
  }

  /** Hủy đề nghị chưa duyệt xong: các khoản được trả lại để gom vào đề nghị khác. */
  @Post('hoan-ung/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const row = await this.find(scoped, id);
    this.requireOwner(me, row);
    const { lyDo } = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await this.transitionIn(tx, me, row, ['NHAP', 'CHO_DUYET', 'TRA_LAI'], 'HUY', { status: 'HUY', decisionNote: lyDo });
      if (row.status === 'CHO_DUYET') await cancelDocumentApproval(tx, me, DOC, row.id, lyDo);
      await tx.teamReimbursementItem.deleteMany({ where: { reimbursementId: row.id } });
    });
    return this.view(scoped, me, await this.find(scoped, id));
  }

  private async decide(me: UserContext, id: string, decision: 'DUYET' | 'TRA_LAI', body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const scoped = this.prisma.forUser(me);
    const row = await this.find(scoped, id);
    const input = decision === 'DUYET' ? parseInput(DecideInput, body ?? {}) : { ...parseInput(DecideInput, body ?? {}), yKien: parseInput(ReasonInput, body).lyDo };
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Đề nghị hoàn ứng không ở trạng thái chờ duyệt.');
    await scoped.$transaction(async (tx) => {
      const r = await decideDocumentApproval(tx, this.prisma, me, DOC, row.id, { decision, comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, ...parseBranchDecision(body), legacy: { info: this.docInfo(row), submittedById: row.createdById, submittedAt: row.submittedAt } });
      if (r.status === 'DA_DUYET') await this.transitionIn(tx, me, row, ['CHO_DUYET'], 'DUYET', { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.yKien ?? null });
      if (r.status === 'TRA_LAI') await this.transitionIn(tx, me, row, ['CHO_DUYET'], 'TRA_LAI', { status: 'TRA_LAI', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.yKien ?? null });
    });
    return this.view(scoped, me, await this.find(scoped, id));
  }

  /** Gom khoản vào đề nghị `id` (trong giao dịch đã khóa dự án); ghi tổng. Trả tổng. */
  private async gather(tx: Tx, id: string, projectId: string, leaderId: string, from: Date, to: Date): Promise<bigint> {
    const items = reimbursableItems(await this.candidates(projectId, leaderId, tx), leaderId, from, to, id);
    const titles = await this.titles(items.map((i) => i.requestId));
    if (items.length) {
      await tx.teamReimbursementItem.createMany({ data: items.map((i) => ({ reimbursementId: id, projectId, approvalRequestId: i.requestId, docType: i.docType, docId: i.docId, title: titles.get(i.requestId) ?? null, amount: i.amount!, decidedAt: i.submittedDate })) });
    }
    const total = sumAmounts(items);
    await tx.teamReimbursement.update({ where: { id }, data: { total } });
    return total;
  }

  /** Phiên tự quyết của đội trưởng ở dự án kèm trạng thái chứng từ gốc và đề nghị đã gom (đọc không qua lớp lọc: đã lọc đúng dự án, người lập). */
  private async candidates(projectId: string, leaderId: string, tx?: Tx): Promise<SelfDecidedCandidate[]> {
    const db = (tx ?? this.prisma) as unknown as PrismaService;
    const requests = await db.approvalRequest.findMany({
      where: { projectId, creatorId: leaderId, status: 'DA_DUYET', docType: { in: [...SELF_DECIDE_DOC_TYPES] }, values: { path: ['tuQuyet'], equals: true } },
      select: { id: true, docType: true, docId: true, creatorId: true, status: true, amount: true, submittedDate: true, values: true },
    });
    if (requests.length === 0) return [];
    const ids = requests.map((r) => r.id);
    const taken = await db.teamReimbursementItem.findMany({ where: { approvalRequestId: { in: ids } }, select: { approvalRequestId: true, reimbursementId: true } });
    const takenBy = new Map(taken.map((t) => [t.approvalRequestId, t.reimbursementId]));
    // Mã chứng từ của phiên duyệt là chuỗi; chỉ mã dạng UUID mới tra được bảng gốc (mã khác coi như chứng từ chưa hủy).
    const isUuid = (v: string) => zUuid.safeParse(v).success;
    const orderIds = requests.filter((r) => r.docType === 'DON_MUA' && isUuid(r.docId)).map((r) => r.docId);
    const advanceIds = requests.filter((r) => r.docType === 'DE_NGHI_CHI' && isUuid(r.docId)).map((r) => r.docId);
    const cancelledOrders = orderIds.length ? await db.purchaseOrder.findMany({ where: { id: { in: orderIds }, status: 'HUY' }, select: { id: true } }) : [];
    const cancelledAdvances = advanceIds.length ? await db.salaryAdvance.findMany({ where: { id: { in: advanceIds }, status: 'HUY' }, select: { id: true } }) : [];
    const cancelled = new Set([...cancelledOrders, ...cancelledAdvances].map((x) => x.id));
    return requests.map((r) => ({
      requestId: r.id, docType: r.docType, docId: r.docId, creatorId: r.creatorId, status: r.status, tuQuyet: (r.values as { tuQuyet?: boolean } | null)?.tuQuyet === true,
      amount: r.amount, submittedDate: r.submittedDate, sourceCancelled: cancelled.has(r.docId), takenBy: takenBy.get(r.id) ?? null,
    }));
  }

  private async titles(requestIds: readonly string[]): Promise<Map<string, string | null>> {
    const rows = requestIds.length ? await this.prisma.approvalRequest.findMany({ where: { id: { in: [...requestIds] } }, select: { id: true, title: true } }) : [];
    return new Map(rows.map((r) => [r.id, r.title]));
  }

  private itemView(i: { approvalRequestId: string; docType: string; docId: string; title: string | null; amount: bigint; decidedAt: Date }) {
    return { phienDuyetId: i.approvalRequestId, loai: i.docType, tenLoai: isDocType(i.docType) ? DOC_TYPE_DEFS[i.docType].ten : i.docType, chungTuId: i.docId, tieuDe: i.title, soTien: i.amount.toString(), ngay: day(i.decidedAt) };
  }

  private async view(scoped: ScopedPrisma, me: UserContext, r: Row) {
    void scoped;
    const names = await this.names([r.createdById, r.decidedById]);
    const owner = r.createdById === me.userId && can(me, 'HOAN_UNG_LAP', r.projectId);
    return {
      id: r.id, duAnId: r.projectId, so: r.number, tuNgay: day(r.fromDate), denNgay: day(r.toDate), trangThai: r.status, tongTien: r.total.toString(), ghiChu: r.note,
      nguoiLap: { id: r.createdById, hoTen: names.get(r.createdById) ?? null }, trinhLuc: r.submittedAt,
      nguoiQuyetDinh: r.decidedById ? { id: r.decidedById, hoTen: names.get(r.decidedById) ?? null } : null, quyetDinhLuc: r.decidedAt, yKien: r.decisionNote,
      khoan: [...r.items].sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime()).map((i) => this.itemView(i)),
      laNguoiLap: owner,
      suaDuoc: owner && (r.status === 'NHAP' || r.status === 'TRA_LAI'),
    };
  }

  private docInfo(r: Pick<Row, 'projectId' | 'total' | 'createdById' | 'number'>) {
    return { projectId: r.projectId, contractId: null, amount: r.total, days: null, creatorId: r.createdById, title: `Đề nghị hoàn ứng ${r.number}` };
  }

  private async names(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    const rows = list.length ? await this.prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, fullName: true } }) : [];
    return new Map(rows.map((u) => [u.id, u.fullName]));
  }

  private canViewAll(me: UserContext, projectId: string): boolean {
    return !me.external && (can(me, 'DON_MUA_XEM', projectId) || can(me, 'DONG_TIEN_XEM', projectId));
  }

  /** Người lập, người xem của dự án, hoặc người duyệt (đang được chờ, hoặc đã ghi bước) của đề nghị này. */
  private async assertCanView(me: UserContext, r: Row): Promise<void> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (r.createdById === me.userId || this.canViewAll(me, r.projectId)) return;
    const requests = await this.prisma.approvalRequest.findMany({ where: { docType: DOC, docId: r.id }, include: { steps: true } });
    if (requests.some((q) => q.steps.some((s) => s.userId === me.userId || s.onBehalfOfId === me.userId))) return;
    const active = requests.find((q) => q.status === 'DANG_DUYET');
    if (active) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const w = await waitingUsers(this.prisma, active as any, await activeRoleAssignments(this.prisma));
      if (w.direct.includes(me.userId) || w.delegates.some((d) => d.userId === me.userId)) return;
    }
    throw new ForbiddenException('Bạn không có quyền xem đề nghị hoàn ứng này.');
  }

  private requireOwner(me: UserContext, r: Row): void {
    requirePermission(me, 'HOAN_UNG_LAP', r.projectId);
    if (r.createdById !== me.userId) throw new ForbiddenException('Chỉ đội trưởng lập đề nghị mới sửa, trình, hủy được.');
  }

  private assertPeriod(from: Date, to: Date): void {
    if (from.getTime() > to.getTime()) throw new BadRequestException('Ngày bắt đầu kỳ phải trước hoặc bằng ngày kết thúc.');
  }

  private async transitionIn(tx: Tx, me: UserContext, r: Row, from: readonly Row['status'][], action: string, data: Record<string, unknown>): Promise<void> {
    if (!from.includes(r.status)) throw new ConflictException(`Đề nghị hoàn ứng đang ở trạng thái ${r.status} nên không thực hiện được thao tác này.`);
    const changed = await tx.teamReimbursement.updateMany({ where: { id: r.id, status: r.status }, data });
    if (changed.count !== 1) throw new ConflictException('Đề nghị hoàn ứng vừa được người khác xử lý. Hãy tải lại.');
    await writeAudit(tx, { entityType: 'TeamReimbursement', entityId: r.id, action, projectId: r.projectId, userId: me.userId, before: { trangThai: r.status }, after: { trangThai: data.status, ghiChu: data.decisionNote ?? null } });
  }

  private async find(scoped: ScopedPrisma, id: string): Promise<Row> {
    const row = await scoped.teamReimbursement.findUnique({ where: { id: parseInput(zUuid, id) }, include: { items: true } });
    if (!row) throw new NotFoundException('Không tìm thấy đề nghị hoàn ứng.');
    return row as Row;
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }
}
