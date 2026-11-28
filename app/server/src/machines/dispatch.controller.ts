// M13-8 (docs/49 mục 3.4, 4.10, 5; kiểm thử 11): điều động máy, tổ đội, công nhân theo khoảng ngày.
// - Xem: qua lớp lọc phạm vi dự án (người theo dự án thấy điều động về dự án mình; người toàn công ty thấy cả bảng). Cần quyền xem dự án.
// - Lập, sửa, chuyển trạng thái: máy — DIEU_PHOI_SUA ở dự án đến; tổ đội, công nhân — DIEU_PHOI_SUA hoặc NHAN_CONG_DANH_MUC_SUA ở dự án đến.
// - Trùng lịch (cùng đối tượng, chồng ngày, không hủy, không kết thúc): cảnh báo khi lưu, vẫn lưu được ở KE_HOACH; không cho XAC_NHAN,
//   DANG_O khi còn trùng. Trùng xét mọi dự án; dự án người xem không thấy chỉ ghi "dự án khác".
// - Xác nhận điều động máy hoặc tổ sang dự án khác: chỉ huy trưởng của dự án đi và dự án đến nhận thông báo trong ứng dụng.
// - Chi phí vận chuyển: chỉ người có DON_GIA_NOI_BO_XEM ghi, xem (người khác nhận null); ghi sổ chi phí là việc M13-9.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ASSIGNMENT_STATUS_LABELS, assignmentTransitionProblem, conflictsOf, HOLDING_STATUSES, locationAt, upcomingMovements, type AssignmentLike, type AssignmentStatus, type ResourceKind } from './dispatch-calc.js';
import { assignmentsOf, dayBefore, notifyChiefs, targetIdOf, toLike, type AssignmentRow } from './dispatch-service.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const KINDS = ['MAY', 'TO_DOI', 'CONG_NHAN'] as const;
const STATUSES = ['KE_HOACH', 'XAC_NHAN', 'DANG_O', 'KET_THUC', 'HUY'] as const;
const KIND_LABELS: Record<ResourceKind, string> = { MAY: 'máy', TO_DOI: 'tổ đội', CONG_NHAN: 'công nhân' };
/** Khối "Sắp về – sắp đi": số ngày tới (docs/49 mục 4.10). */
export const UPCOMING_DAYS = 14;

const CreateInput = z
  .object({
    loai: z.enum(KINDS),
    mayId: zUuid.nullable().optional(),
    toDoiId: zUuid.nullable().optional(),
    congNhanId: zUuid.nullable().optional(),
    duAnId: zUuid,
    tuNgay: zDate,
    denNgay: zDate.nullable().optional(),
    trangThai: z.enum(['KE_HOACH', 'XAC_NHAN']).optional(),
    ghiChu: zText(1000),
    chiPhiVanChuyen: zMoney.nullable().optional(),
  })
  .strict();
const UpdateInput = z.object({ tuNgay: zDate.optional(), denNgay: zDate.nullable().optional(), ghiChu: zText(1000), chiPhiVanChuyen: zMoney.nullable().optional() }).strict();
const TransitionInput = z.object({ trangThai: z.enum(STATUSES), ngay: zDate.optional(), ghiChu: zText(1000) }).strict();

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const vnDate = (d: Date) => iso(d)!.split('-').reverse().join('/');

@Controller()
export class DispatchController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!canAnywhere(me, 'DU_AN_XEM')) throw new ForbiddenException('Bạn không có quyền xem điều động.');
  }

  private requireEdit(me: UserContext, kind: ResourceKind, projectId: string): void {
    const ok = can(me, 'DIEU_PHOI_SUA', projectId) || (kind !== 'MAY' && can(me, 'NHAN_CONG_DANH_MUC_SUA', projectId));
    if (!ok) throw new ForbiddenException(kind === 'MAY' ? 'Bạn không có quyền điều động máy về dự án này (cần quyền DIEU_PHOI_SUA).' : 'Bạn không có quyền điều động tổ đội, công nhân về dự án này.');
  }

  // ---------------------------------------------------------------- Danh sách, chi tiết

  /** Điều động chồng lên khoảng [tuNgay, denNgay] (mặc định 4 tuần từ hôm nay), lọc theo loại, đối tượng, dự án, trạng thái. */
  @Get('dieu-dong')
  async list(
    @CurrentUser() me: UserContext,
    @Query('tuNgay') fromText?: string,
    @Query('denNgay') toText?: string,
    @Query('loai') kind?: string,
    @Query('doiTuongId') targetId?: string,
    @Query('duAnId') projectId?: string,
    @Query('trangThai') status?: string,
  ) {
    this.requireView(me);
    const from = fromText ? zDate.parse(fromText) : today();
    const to = toText ? zDate.parse(toText) : new Date(from.getTime() + 27 * 86_400_000);
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    const k = (KINDS as readonly string[]).includes(kind ?? '') ? (kind as ResourceKind) : null;
    const statuses = (status ?? '').split(',').filter((s): s is AssignmentStatus => (STATUSES as readonly string[]).includes(s));
    const rows: AssignmentRow[] = await this.prisma.forUser(me).resourceAssignment.findMany({
      where: {
        fromDate: { lte: to },
        AND: [
          { OR: [{ toDate: null }, { toDate: { gte: from } }] },
          ...(targetId && zUuid.safeParse(targetId).success ? [{ OR: [{ machineId: targetId }, { crewId: targetId }, { workerId: targetId }] }] : []),
        ],
        ...(k ? { kind: k } : {}),
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(statuses.length ? { status: { in: statuses } } : { status: { not: 'HUY' } }),
      },
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
      take: 5000,
    });
    return { tuNgay: iso(from), denNgay: iso(to), dieuDong: await this.views(me, rows) };
  }

  @Get('dieu-dong/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const row = await this.rowOr404(me, id);
    return (await this.views(me, [row]))[0];
  }

  // ---------------------------------------------------------------- Lập, sửa, chuyển trạng thái

  @Post('dieu-dong')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateInput, body);
    this.requireEdit(me, input.loai, input.duAnId);
    const target = input.loai === 'MAY' ? input.mayId : input.loai === 'TO_DOI' ? input.toDoiId : input.congNhanId;
    const extra = [input.mayId, input.toDoiId, input.congNhanId].filter(Boolean).length;
    if (!target || extra !== 1) throw new BadRequestException(`Điều động ${KIND_LABELS[input.loai]} phải chọn đúng một ${KIND_LABELS[input.loai]}.`);
    const problems: string[] = [];
    if (input.denNgay && input.denNgay < input.tuNgay) problems.push('Đến ngày không được trước từ ngày.');
    if (input.chiPhiVanChuyen != null && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) problems.push('Bạn không có quyền ghi chi phí vận chuyển (cần quyền DON_GIA_NOI_BO_XEM).');
    if (input.chiPhiVanChuyen != null && input.chiPhiVanChuyen < 0n) problems.push('Chi phí vận chuyển không được âm.');
    if (input.chiPhiVanChuyen != null && input.loai !== 'MAY') problems.push('Chi phí vận chuyển chỉ ghi cho điều động máy.');
    problems.push(...(await this.targetProblems(input.loai, target)));
    if (!(await this.prisma.forUser(me).project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (problems.length) throw new BadRequestException({ message: 'Điều động chưa hợp lệ.', chiTiet: problems });
    const status = input.trangThai ?? 'KE_HOACH';
    const draft = { id: '', kind: input.loai, targetId: target, fromDate: input.tuNgay, toDate: input.denNgay ?? null };
    const conflicts = conflictsOf(draft, await assignmentsOf(this.prisma, input.loai, [target]));
    if (conflicts.length && status !== 'KE_HOACH') throw new ConflictException({ message: 'Còn trùng lịch nên chưa xác nhận được; lưu ở trạng thái kế hoạch rồi xử lý trùng trước.', trungLich: await this.conflictViews(me, conflicts) });
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.create({
        data: {
          projectId: input.duAnId, kind: input.loai, machineId: input.loai === 'MAY' ? target : null, crewId: input.loai === 'TO_DOI' ? target : null, workerId: input.loai === 'CONG_NHAN' ? target : null,
          fromDate: input.tuNgay, toDate: input.denNgay ?? null, status, note: input.ghiChu || null, transportCost: input.chiPhiVanChuyen ?? null, createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: row.id, action: 'TAO', projectId: input.duAnId, userId: me.userId, after: row });
      return row;
    });
    if (status === 'XAC_NHAN') await this.notifyMove(created);
    return (await this.views(me, [created]))[0];
  }

  /** Sửa ngày, ghi chú, chi phí vận chuyển. Đổi dự án đến thì hủy và lập điều động mới. Điều động đang giữ chỗ không được sửa thành trùng. */
  @Patch('dieu-dong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.rowOr404(me, id);
    this.requireEdit(me, before.kind, before.projectId);
    if (before.status === 'KET_THUC' || before.status === 'HUY') throw new ConflictException('Điều động đã kết thúc hoặc đã hủy nên không sửa được.');
    const input = parseInput(UpdateInput, body);
    const from = input.tuNgay ?? before.fromDate;
    const to = 'denNgay' in input ? (input.denNgay ?? null) : before.toDate;
    const problems: string[] = [];
    if (to && to < from) problems.push('Đến ngày không được trước từ ngày.');
    if (input.chiPhiVanChuyen !== undefined && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) problems.push('Bạn không có quyền ghi chi phí vận chuyển (cần quyền DON_GIA_NOI_BO_XEM).');
    if (input.chiPhiVanChuyen != null && before.kind !== 'MAY') problems.push('Chi phí vận chuyển chỉ ghi cho điều động máy.');
    if (input.chiPhiVanChuyen != null && input.chiPhiVanChuyen < 0n) problems.push('Chi phí vận chuyển không được âm.');
    if (problems.length) throw new BadRequestException({ message: 'Điều động chưa hợp lệ.', chiTiet: problems });
    if (HOLDING_STATUSES.includes(before.status)) {
      const conflicts = conflictsOf({ id, kind: before.kind, targetId: targetIdOf(before), fromDate: from, toDate: to }, await assignmentsOf(this.prisma, before.kind, [targetIdOf(before)]));
      if (conflicts.length) throw new ConflictException({ message: 'Ngày mới trùng lịch với điều động khác của cùng đối tượng; điều động đã xác nhận không sửa thành trùng được.', trungLich: await this.conflictViews(me, conflicts) });
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.update({
        where: { id },
        data: { fromDate: from, toDate: to, ...('ghiChu' in input ? { note: input.ghiChu || null } : {}), ...(input.chiPhiVanChuyen !== undefined ? { transportCost: input.chiPhiVanChuyen } : {}) },
      });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      return row;
    });
    return (await this.views(me, [after]))[0];
  }

  /**
   * Chuyển trạng thái. XAC_NHAN, DANG_O: không còn trùng lịch. KET_THUC: ghi đến ngày (mặc định hôm nay, không sau đến ngày đã có).
   * Xác nhận điều động máy, tổ đội: báo chỉ huy trưởng dự án đi và dự án đến.
   */
  @Post('dieu-dong/:id/chuyen')
  async transition(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.rowOr404(me, id);
    this.requireEdit(me, before.kind, before.projectId);
    const input = parseInput(TransitionInput, body);
    const to = input.trangThai as AssignmentStatus;
    const problem = assignmentTransitionProblem(before.status, to);
    if (problem) throw new ConflictException(problem);
    let toDate = before.toDate;
    if (to === 'KET_THUC') {
      const end = input.ngay ?? today();
      if (end < before.fromDate) throw new BadRequestException('Ngày kết thúc không được trước từ ngày của điều động.');
      if (!toDate || end < toDate) toDate = end;
    }
    if (to === 'XAC_NHAN' || to === 'DANG_O') {
      const conflicts = conflictsOf(toLike(before), await assignmentsOf(this.prisma, before.kind, [targetIdOf(before)]));
      if (conflicts.length) throw new ConflictException({ message: 'Còn trùng lịch với điều động khác của cùng đối tượng nên chưa xác nhận được.', trungLich: await this.conflictViews(me, conflicts) });
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.update({ where: { id }, data: { status: to, toDate, ...(input.ghiChu ? { note: input.ghiChu } : {}) } });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: id, action: 'DOI_TRANG_THAI', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: to, denNgay: iso(toDate) } });
      return row;
    });
    if (to === 'XAC_NHAN') await this.notifyMove(after);
    return (await this.views(me, [after]))[0];
  }

  // ---------------------------------------------------------------- Nơi đang ở, sắp về – sắp đi

  /** Nơi máy, tổ, công nhân đang ở tại ngày (mặc định hôm nay) — chỉ đối tượng đang ở dự án người xem được thấy. */
  @Get('noi-o')
  async whereabouts(@CurrentUser() me: UserContext, @Query('ngay') dayText?: string, @Query('loai') kind?: string) {
    this.requireView(me);
    const at = dayText ? zDate.parse(dayText) : today();
    const k = (KINDS as readonly string[]).includes(kind ?? '') ? (kind as ResourceKind) : null;
    const rows: AssignmentRow[] = await this.prisma.forUser(me).resourceAssignment.findMany({
      where: { status: { in: [...HOLDING_STATUSES] }, fromDate: { lte: at }, OR: [{ toDate: null }, { toDate: { gte: at } }], ...(k ? { kind: k } : {}) },
    });
    const likes = rows.map(toLike);
    const seen = new Map<string, AssignmentLike>();
    for (const a of likes) {
      const key = `${a.kind}:${a.targetId}`;
      if (seen.has(key)) continue;
      const projectId = locationAt(likes.filter((x) => x.kind === a.kind && x.targetId === a.targetId), at);
      if (projectId) seen.set(key, { ...a, projectId });
    }
    return { ngay: iso(at), noiO: [...seen.values()].map((a) => ({ loai: a.kind, doiTuongId: a.targetId, duAnId: a.projectId })) };
  }

  /** Khối "Sắp về – sắp đi" của một dự án: máy, tổ, người được điều đến hoặc điều đi khỏi dự án trong 14 ngày tới (tính cả hôm nay). */
  @Get('du-an/:id/sap-ve-sap-di')
  async upcoming(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('ngay') dayText?: string) {
    if (!zUuid.safeParse(projectId).success || !can(me, 'DU_AN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem dự án này.');
    const at = dayText ? zDate.parse(dayText) : today();
    const end = new Date(at.getTime() + (UPCOMING_DAYS - 1) * 86_400_000);
    // Điều động liên quan: về dự án này, hoặc của đối tượng đang ở dự án này (để biết sắp điều đi đâu). Đọc không lọc phạm vi, chỉ đưa ra
    // kết luận; dự án đích người xem không thấy thì ghi "dự án khác".
    const mine: AssignmentRow[] = await this.prisma.resourceAssignment.findMany({ where: { projectId, status: { notIn: ['HUY'] }, fromDate: { lte: end } } });
    const targets = (k: ResourceKind) => [...new Set(mine.filter((a) => a.kind === k).map(targetIdOf))];
    const related = [...(await assignmentsOf(this.prisma, 'MAY', targets('MAY'))), ...(await assignmentsOf(this.prisma, 'TO_DOI', targets('TO_DOI'))), ...(await assignmentsOf(this.prisma, 'CONG_NHAN', targets('CONG_NHAN')))];
    const moves = upcomingMovements(related, projectId, at, UPCOMING_DAYS);
    const names = await this.targetNames(moves.map((m) => m.assignment.row));
    const projects = await this.projectNames(me, moves.map((m) => m.assignment.projectId));
    return {
      tuNgay: iso(at),
      denNgay: iso(end),
      muc: moves.map((m) => ({
        huong: m.huong, ngay: iso(m.ngay), dieuDongId: m.assignment.id, loai: m.assignment.kind, doiTuongId: m.assignment.targetId, tenDoiTuong: names.get(`${m.assignment.kind}:${m.assignment.targetId}`) ?? '',
        trangThai: m.assignment.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[m.assignment.status], duAnDen: m.assignment.projectId === projectId ? null : (projects.get(m.assignment.projectId) ?? { id: null, ma: 'Dự án khác', ten: null }),
        ghiChu: m.assignment.projectId === projectId ? m.assignment.row.note : null,
      })),
    };
  }

  // ---------------------------------------------------------------- Nội bộ

  private async rowOr404(me: UserContext, id: string): Promise<AssignmentRow> {
    const row = zUuid.safeParse(id).success ? await this.prisma.forUser(me).resourceAssignment.findUnique({ where: { id } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy điều động.');
    return row;
  }

  private async targetProblems(kind: ResourceKind, id: string): Promise<string[]> {
    if (kind === 'MAY') {
      const m = await this.prisma.machine.findUnique({ where: { id }, select: { status: true } });
      if (!m) return ['Không tìm thấy máy.'];
      return m.status === 'NGUNG_DUNG' || m.status === 'DA_TRA' ? ['Máy đã ngừng dùng hoặc đã trả nên không điều động được.'] : [];
    }
    if (kind === 'TO_DOI') {
      const c = await this.prisma.crew.findUnique({ where: { id }, select: { active: true } });
      if (!c) return ['Không tìm thấy tổ đội.'];
      return c.active ? [] : ['Tổ đội đã ngừng dùng nên không điều động được.'];
    }
    const w = await this.prisma.worker.findUnique({ where: { id }, select: { id: true } });
    return w ? [] : ['Không tìm thấy công nhân.'];
  }

  private async targetNames(rows: readonly AssignmentRow[]): Promise<Map<string, string>> {
    const ids = (k: ResourceKind) => [...new Set(rows.filter((r) => r.kind === k).map(targetIdOf))];
    const [machines, crews, workers] = await Promise.all([
      ids('MAY').length ? this.prisma.machine.findMany({ where: { id: { in: ids('MAY') } }, select: { id: true, code: true, name: true } }) : [],
      ids('TO_DOI').length ? this.prisma.crew.findMany({ where: { id: { in: ids('TO_DOI') } }, select: { id: true, code: true, name: true } }) : [],
      ids('CONG_NHAN').length ? this.prisma.worker.findMany({ where: { id: { in: ids('CONG_NHAN') } }, select: { id: true, code: true, fullName: true } }) : [],
    ]);
    return new Map([
      ...machines.map((m) => [`MAY:${m.id}`, `${m.code} – ${m.name}`] as const),
      ...crews.map((c) => [`TO_DOI:${c.id}`, `${c.code} – ${c.name}`] as const),
      ...workers.map((w) => [`CONG_NHAN:${w.id}`, `${w.code} – ${w.fullName}`] as const),
    ]);
  }

  /** Mã, tên dự án — chỉ dự án người xem được thấy (còn lại không có trong bảng, nơi gọi ghi "dự án khác"). */
  private async projectNames(me: UserContext, ids: readonly string[]): Promise<Map<string, { id: string; ma: string; ten: string }>> {
    const visible = projectsWith(me, 'DU_AN_XEM');
    const wanted = [...new Set(ids)].filter((id) => inProjectSet(visible, id));
    if (!wanted.length) return new Map();
    const rows = await this.prisma.project.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((p) => [p.id, { id: p.id, ma: p.code, ten: p.name }]));
  }

  private async conflictViews(me: UserContext, conflicts: readonly (AssignmentLike & { row: AssignmentRow })[]) {
    const projects = await this.projectNames(me, conflicts.map((c) => c.projectId));
    return conflicts.map((c) => {
      const p = projects.get(c.projectId);
      return { dieuDongId: p ? c.id : null, duAn: p ? `${p.ma} – ${p.ten}` : 'dự án khác', tuNgay: iso(c.fromDate), denNgay: iso(c.toDate), trangThai: c.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[c.status] };
    });
  }

  private async views(me: UserContext, rows: readonly AssignmentRow[]) {
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const names = await this.targetNames(rows);
    const projects = await this.projectNames(me, rows.map((r) => r.projectId));
    const byKind = async (k: ResourceKind) => assignmentsOf(this.prisma, k, [...new Set(rows.filter((r) => r.kind === k).map(targetIdOf))]);
    const all = [...(await byKind('MAY')), ...(await byKind('TO_DOI')), ...(await byKind('CONG_NHAN'))];
    return Promise.all(
      rows.map(async (r) => {
        const like = toLike(r);
        const conflicts = r.status === 'HUY' || r.status === 'KET_THUC' ? [] : conflictsOf(like, all);
        const p = projects.get(r.projectId);
        return {
          id: r.id, loai: r.kind, doiTuongId: like.targetId, tenDoiTuong: names.get(`${r.kind}:${like.targetId}`) ?? '', duAnId: r.projectId, maDuAn: p?.ma ?? null, tenDuAn: p?.ten ?? null,
          tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[r.status], ghiChu: r.note,
          chiPhiVanChuyen: showMoney ? r.transportCost : null, duocXemTien: showMoney, trungLich: await this.conflictViews(me, conflicts), ghiLuc: r.createdAt,
        };
      }),
    );
  }

  /** Máy, tổ đội vừa được xác nhận về dự án: báo chỉ huy trưởng dự án đến và dự án nơi đối tượng ở ngay trước ngày bắt đầu (nếu khác). */
  private async notifyMove(row: AssignmentRow): Promise<void> {
    if (row.kind === 'CONG_NHAN') return;
    // Dự án đi: nơi đối tượng ở ngay trước ngày bắt đầu — kể cả điều động vừa kết thúc ngày đó (kết thúc để đi nơi khác).
    const others = (await assignmentsOf(this.prisma, row.kind, [targetIdOf(row)])).filter((a) => a.id !== row.id).map((a) => (a.status === 'KET_THUC' ? { ...a, status: 'DANG_O' as const } : a));
    const fromProject = locationAt(others, dayBefore(row.fromDate));
    if (fromProject === row.projectId) return;
    const names = await this.targetNames([row]);
    const projects = await this.prisma.project.findMany({ where: { id: { in: [row.projectId, ...(fromProject ? [fromProject] : [])] } }, select: { id: true, code: true } });
    const code = (id: string) => projects.find((p) => p.id === id)?.code ?? '';
    const what = `${row.kind === 'MAY' ? 'Máy' : 'Tổ'} ${names.get(`${row.kind}:${targetIdOf(row)}`) ?? ''}`;
    const message = `${what} được điều động ${fromProject ? `từ dự án ${code(fromProject)} ` : ''}về dự án ${code(row.projectId)} từ ngày ${vnDate(row.fromDate)}${row.toDate ? ` đến ${vnDate(row.toDate)}` : ''}.`;
    await notifyChiefs(this.prisma, { projectIds: [row.projectId, ...(fromProject ? [fromProject] : [])], assignmentId: row.id, message, dueDate: row.fromDate, eventKey: `XAC_NHAN:${row.updatedAt.getTime()}` });
  }
}
