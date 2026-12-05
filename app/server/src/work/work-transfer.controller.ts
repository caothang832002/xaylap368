// M30-6 (docs/63 mục 3.3, 4.4, 4.5, 4.10, 5; kiểm thử bắt buộc số 9; PL-17): chuyển giao hàng loạt — máy chủ.
// Bước: chọn người nguồn → `GET cong-viec/chuyen-giao/nguon/:userId` (việc mở vai trò thực hiện chính; tùy chọn phối hợp, theo dõi,
// mẫu việc định kỳ) → chọn việc, người mới → `POST .../xem-truoc` (dòng dự kiến, cảnh báo quá tải) → `POST cong-viec/chuyen-giao`.
// Một lô, một giao dịch; việc không chuyển được ghi BO_QUA kèm lý do, việc khác vẫn chuyển; mỗi việc một sự kiện CHUYEN_NGUOI mang
// mã lô. Lô tạm thời có ngày trả lại; đến ngày chỉ NHẮC (work-transfer.ts), lô trả lại là lô mới tham chiếu lô cũ. Lô không sửa,
// không xóa (trigger). Biên bản họp chưa phát hành (M30-9) chưa có — thêm khi M30-9 xong. Tài khoản ngoài bị chặn.
// Đăng ký trước WorkTasksController (`cong-viec/chuyen-giao` trước `cong-viec/:id`).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, type AccessFacts } from './work-access.js';
import { vnDate } from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import {
  batchNumber, inScope, loadPlanTasks, planLines, receptionFor, SKIP, SOURCE_OPEN_STATUSES, TRANSFER_REASON_LABELS, TRANSFER_REASONS, TRANSFERABLE_STATUSES, transferScope,
  type PlanItem, type PlannedLine, type TransferLineKind, type TransferReason,
} from './work-transfer.js';
import { OVERLOAD_EVENT_NOTE, OVERLOAD_MESSAGE } from './workload.controller.js';
import {
  approvedLeaves, assignWarning, khoiLuongViecConfig, PRIVATE_TASK_TITLE, toWorkloadTask, WORKLOAD_TASK_SELECT, workloadCalendar, workloadRows, type AssignWarning, type WorkloadTask,
} from './workload.js';

type Tx = Prisma.TransactionClient;

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
const ItemInput = z.object({ id: zUuid, nguoiMoiId: zUuid.optional() }).strict();
const MemberInput = z.object({ id: zUuid, vaiTro: z.enum(['PHOI_HOP', 'THEO_DOI']), nguoiMoiId: zUuid.optional() }).strict();
const BatchInput = z
  .object({
    nguonId: zUuid,
    lyDo: z.enum(TRANSFER_REASONS),
    ghiChu: z.string().trim().max(2000).optional(),
    tamThoi: z.boolean().optional(),
    ngayTraLai: zDay.optional(),
    donNghiId: zUuid.optional(),
    nguoiMoiChoTatCa: zUuid.optional(),
    viec: z.array(ItemInput).max(500).optional(),
    thanhVien: z.array(MemberInput).max(500).optional(),
    mauDinhKy: z.array(ItemInput).max(200).optional(),
    xacNhanQuaTai: z.boolean().optional(),
  })
  .strict();
const RevertInput = z.object({ dongId: z.array(zUuid).max(1000).optional(), xacNhanQuaTai: z.boolean().optional() }).strict();
const SourceQuery = z.object({ phoiHop: z.enum(['0', '1']).optional(), theoDoi: z.enum(['0', '1']).optional(), mauDinhKy: z.enum(['0', '1']).optional() });

interface BatchHeader {
  sourceUserId: string;
  reason: TransferReason;
  note: string | null;
  temporary: boolean;
  returnOn: string | null;
  leaveRequestId: string | null;
  employeeId: string | null;
  revertsBatchId: string | null;
}

interface Prepared {
  header: BatchHeader;
  items: PlanItem[];
}

@Controller()
export class WorkTransferController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách việc mở của người nguồn để chọn chuyển. Việc riêng tư người làm lô không xem được: hiện "Việc riêng tư", không chọn được. */
  @Get('cong-viec/chuyen-giao/nguon/:userId')
  async source(@CurrentUser() me: UserContext, @Param('userId') userId: string, @Query() query: Record<string, string | undefined>) {
    this.denyExternal(me);
    if (!zUuid.safeParse(userId).success) throw new NotFoundException('Không tìm thấy người dùng.');
    const options = parseInput(SourceQuery, { phoiHop: query.phoiHop || undefined, theoDoi: query.theoDoi || undefined, mauDinhKy: query.mauDinhKy || undefined });
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, external: true, active: true } });
    if (!user || user.external) throw new NotFoundException('Không tìm thấy người dùng.');
    await this.assertScope(me, userId);
    const facts = await accessFacts(this.prisma, me);
    const roles: ('PHOI_HOP' | 'THEO_DOI')[] = [...(options.phoiHop === '1' ? ['PHOI_HOP' as const] : []), ...(options.theoDoi === '1' ? ['THEO_DOI' as const] : [])];
    const [own, memberTasks, templates, employee] = await Promise.all([
      this.prisma.workTask.findMany({ where: { assigneeId: userId, status: { in: [...SOURCE_OPEN_STATUSES] } }, include: { members: true, extensions: { where: { status: 'CHO_DUYET' } } }, orderBy: { effectiveDueAt: 'asc' }, take: 1000 }),
      roles.length === 0
        ? Promise.resolve([])
        : this.prisma.workTask.findMany({ where: { members: { some: { userId, role: { in: roles } } }, status: { in: [...SOURCE_OPEN_STATUSES] } }, include: { members: true }, orderBy: { effectiveDueAt: 'asc' }, take: 1000 }),
      options.mauDinhKy === '1' ? this.prisma.recurringTask.findMany({ where: { assigneeId: userId }, orderBy: { title: 'asc' }, take: 200 }) : Promise.resolve([]),
      this.prisma.employee.findUnique({ where: { userId }, select: { id: true, status: true } }),
    ]);
    const today = vnDate(new Date());
    const leaves = employee
      ? await this.prisma.leaveRequest.findMany({ where: { employeeId: employee.id, status: 'DA_DUYET', toDate: { gte: new Date(`${today}T00:00:00.000Z`) } }, select: { id: true, fromDate: true, toDate: true }, orderBy: { fromDate: 'asc' } })
      : [];
    const shown = (task: (typeof own)[number] | (typeof memberTasks)[number]) => canSeeTask({ ...task, memberUserIds: task.members.map((m) => m.userId) }, me, facts);
    return {
      nguoi: { id: user.id, hoTen: user.fullName, dangDung: user.active, daNghiViec: employee?.status === 'DA_NGHI' },
      viec: own.map((task) => {
        const visible = shown(task);
        const reason = task.private && !visible ? SKIP.PRIVATE : task.status === 'TAM_DUNG' ? SKIP.PAUSED : !(TRANSFERABLE_STATUSES as readonly string[]).includes(task.status) ? SKIP.STATUS : task.extensions.length > 0 ? SKIP.EXTENSION : null;
        return {
          id: task.id, so: visible ? task.number : null, tieuDe: visible ? task.title : PRIVATE_TASK_TITLE, duAnId: visible ? task.projectId : null, riengTu: task.private,
          trangThai: task.status, han: vnDate(task.effectiveDueAt), chuyenDuoc: reason === null, lyDoKhongChuyen: reason,
        };
      }),
      thanhVien: memberTasks.flatMap((task) => {
        const visible = shown(task);
        return task.members.filter((m) => m.userId === userId && roles.includes(m.role)).map((m) => ({
          id: task.id, vaiTro: m.role, so: visible ? task.number : null, tieuDe: visible ? task.title : PRIVATE_TASK_TITLE, riengTu: task.private, trangThai: task.status,
          chuyenDuoc: !(task.private && !visible), lyDoKhongChuyen: task.private && !visible ? SKIP.PRIVATE : null,
        }));
      }),
      mauDinhKy: templates.map((t) => ({ id: t.id, tieuDe: t.title, batDung: t.enabled, duAnId: t.projectId })),
      donNghi: leaves.map((l) => ({ id: l.id, tuNgay: l.fromDate.toISOString().slice(0, 10), denNgay: l.toDate.toISOString().slice(0, 10) })),
      ghiChu: ['Biên bản họp chưa phát hành (thư ký) sẽ có khi xong phần biên bản họp.'],
    };
  }

  /** Xem trước: dòng dự kiến (DA_CHUYEN / BO_QUA kèm lý do) và cảnh báo quá tải từng người mới. Không ghi gì. */
  @Post('cong-viec/chuyen-giao/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    const prepared = await this.prepare(me, parseInput(BatchInput, body));
    return this.previewOf(me, prepared);
  }

  /** Xác nhận lô: một giao dịch. Có người mới quá tải thì cần gửi lại với xacNhanQuaTai = true. */
  @Post('cong-viec/chuyen-giao')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    const input = parseInput(BatchInput, body);
    const prepared = await this.prepare(me, input);
    return this.commit(me, prepared, input.xacNhanQuaTai === true);
  }

  /** Lô trả lại điền sẵn của một lô (thường là lô tạm thời đến ngày trả lại): việc còn ở người mới được trả về người cũ. */
  @Post('cong-viec/chuyen-giao/:id/tra-lai/xem-truoc')
  async revertPreview(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.denyExternal(me);
    const prepared = await this.prepareRevert(me, id, parseInput(RevertInput, body ?? {}));
    return this.previewOf(me, prepared);
  }

  @Post('cong-viec/chuyen-giao/:id/tra-lai')
  async revert(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.denyExternal(me);
    const input = parseInput(RevertInput, body ?? {});
    const prepared = await this.prepareRevert(me, id, input);
    return this.commit(me, prepared, input.xacNhanQuaTai === true);
  }

  /** Các lô người xem được: lô mình làm, lô về việc của mình, lô của người trong phạm vi chuyển giao của mình. */
  @Get('cong-viec/chuyen-giao')
  async list(@CurrentUser() me: UserContext, @Query('nguoiId') nguoiId?: string) {
    this.denyExternal(me);
    if (nguoiId !== undefined && !zUuid.safeParse(nguoiId).success) throw new BadRequestException('Mã người không hợp lệ.');
    const scope = await transferScope(this.prisma, me);
    const visible: Prisma.WorkTaskTransferBatchWhereInput =
      scope === 'ALL' ? {} : { OR: [{ actorId: me.userId }, { sourceUserId: me.userId }, ...(scope.size ? [{ sourceUserId: { in: [...scope] } }] : [])] };
    const rows = await this.prisma.workTaskTransferBatch.findMany({
      where: { AND: [visible, ...(nguoiId ? [{ sourceUserId: nguoiId }] : [])] },
      include: { lines: { select: { result: true } }, revertedBy: { select: { id: true, number: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const names = await this.names(rows.flatMap((r) => [r.sourceUserId, r.actorId]));
    return rows.map((r) => ({ ...this.headerOut(r, names), soDaChuyen: r.lines.filter((l) => l.result === 'DA_CHUYEN').length, soBoQua: r.lines.filter((l) => l.result === 'BO_QUA').length }));
  }

  @Get('cong-viec/chuyen-giao/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.denyExternal(me);
    const batch = await this.viewableBatch(me, id);
    const facts = await accessFacts(this.prisma, me);
    const taskIds = batch.lines.map((l) => l.taskId).filter((x): x is string => Boolean(x));
    const tasks = await loadPlanTasks(this.prisma, taskIds);
    const templates = new Map((await this.prisma.recurringTask.findMany({ where: { id: { in: batch.lines.map((l) => l.recurringTaskId).filter((x): x is string => Boolean(x)) } }, select: { id: true, title: true } })).map((t) => [t.id, t.title]));
    const names = await this.names([batch.sourceUserId, batch.actorId, ...batch.lines.flatMap((l) => [l.fromUserId, l.toUserId])]);
    return {
      ...this.headerOut(batch, names),
      dong: batch.lines.map((line) => {
        const task = line.taskId ? tasks.get(line.taskId) : undefined;
        const visible = task ? canSeeTask({ ...task, memberUserIds: task.members.map((m) => m.userId) }, me, facts) : Boolean(line.recurringTaskId);
        return {
          id: line.id, loai: line.kind, viecId: visible ? line.taskId : null, mauDinhKyId: line.recurringTaskId,
          so: visible && task ? task.number : null,
          tieuDe: line.recurringTaskId ? templates.get(line.recurringTaskId) ?? 'Mẫu việc định kỳ' : visible && task ? task.title : PRIVATE_TASK_TITLE,
          nguoiCuId: line.fromUserId, nguoiCu: names.get(line.fromUserId) ?? null, nguoiMoiId: line.toUserId, nguoiMoi: names.get(line.toUserId) ?? null,
          ketQua: line.result, lyDoBoQua: line.skipReason, trangThaiSau: line.statusAfter, suKienId: line.eventId,
        };
      }),
    };
  }

  // ---------------------------------------------------------------- Bên trong

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private async assertScope(me: UserContext, sourceUserId: string): Promise<void> {
    const scope = await transferScope(this.prisma, me);
    if (!inScope(scope, sourceUserId, me)) {
      throw new ForbiddenException('Chỉ quản lý (trực tiếp hoặc cấp trên) của người này, trưởng đơn vị, hoặc người có quyền GIAO_VIEC_CHUYEN_HANG_LOAT trong đơn vị mới chuyển giao hàng loạt được.');
    }
  }

  private async prepare(me: UserContext, input: z.infer<typeof BatchInput>): Promise<Prepared> {
    const source = await this.prisma.user.findUnique({ where: { id: input.nguonId }, select: { id: true, external: true } });
    if (!source || source.external) throw new NotFoundException('Không tìm thấy người nguồn.');
    await this.assertScope(me, input.nguonId);
    const today = vnDate(new Date());
    if (input.tamThoi) {
      if (!input.ngayTraLai) throw new BadRequestException('Lô tạm thời phải có ngày dự kiến trả lại.');
      if (input.ngayTraLai <= today) throw new BadRequestException('Ngày dự kiến trả lại phải sau hôm nay.');
    } else if (input.ngayTraLai) throw new BadRequestException('Chỉ lô tạm thời mới có ngày trả lại.');
    const employee = await this.prisma.employee.findUnique({ where: { userId: input.nguonId }, select: { id: true, status: true } });
    if (input.donNghiId) {
      const leave = await this.prisma.leaveRequest.findUnique({ where: { id: input.donNghiId }, select: { employeeId: true, status: true } });
      if (!leave || !employee || leave.employeeId !== employee.id || leave.status !== 'DA_DUYET') throw new BadRequestException('Đơn nghỉ không phải đơn đã duyệt của người nguồn.');
    }
    const items: PlanItem[] = [];
    const seen = new Set<string>();
    const add = (kind: TransferLineKind, id: string, nguoiMoiId: string | undefined) => {
      const key = `${kind}:${id}`;
      if (seen.has(key)) throw new BadRequestException('Một việc được chọn hai lần.');
      seen.add(key);
      const toUserId = nguoiMoiId ?? input.nguoiMoiChoTatCa;
      if (!toUserId) throw new BadRequestException('Chưa chọn người mới cho mọi việc (chọn từng việc hoặc một người cho tất cả).');
      if (toUserId === input.nguonId) throw new BadRequestException('Người mới phải khác người nguồn.');
      items.push({ kind, id, fromUserId: input.nguonId, toUserId });
    };
    for (const item of input.viec ?? []) add('THUC_HIEN', item.id, item.nguoiMoiId);
    for (const item of input.thanhVien ?? []) add(item.vaiTro, item.id, item.nguoiMoiId);
    for (const item of input.mauDinhKy ?? []) add('MAU_DINH_KY', item.id, item.nguoiMoiId);
    if (items.length === 0) throw new BadRequestException('Chưa chọn việc nào để chuyển.');
    await this.assertTargets(items);
    return {
      header: {
        sourceUserId: input.nguonId, reason: input.lyDo, note: input.ghiChu || null, temporary: input.tamThoi === true, returnOn: input.tamThoi ? input.ngayTraLai! : null,
        leaveRequestId: input.donNghiId ?? null, employeeId: employee?.status === 'DA_NGHI' ? employee.id : null, revertsBatchId: null,
      },
      items,
    };
  }

  private async prepareRevert(me: UserContext, id: string, input: z.infer<typeof RevertInput>): Promise<Prepared> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy lô chuyển giao.');
    const batch = await this.prisma.workTaskTransferBatch.findUnique({ where: { id }, include: { lines: true, revertedBy: { select: { id: true } } } });
    if (!batch) throw new NotFoundException('Không tìm thấy lô chuyển giao.');
    if (batch.actorId !== me.userId) await this.assertScope(me, batch.sourceUserId);
    if (batch.revertsBatchId) throw new ConflictException('Lô này đã là lô trả lại.');
    if (batch.revertedBy.length > 0) throw new ConflictException('Lô này đã được trả lại.');
    const chosen = input.dongId ? new Set(input.dongId) : null;
    const items: PlanItem[] = batch.lines
      .filter((line) => line.result === 'DA_CHUYEN' && (!chosen || chosen.has(line.id)))
      .map((line) => ({ kind: line.kind, id: (line.taskId ?? line.recurringTaskId)!, fromUserId: line.toUserId, toUserId: line.fromUserId }));
    if (items.length === 0) throw new BadRequestException('Không có dòng nào để trả lại.');
    await this.assertTargets(items);
    return {
      header: { sourceUserId: batch.sourceUserId, reason: batch.reason, note: `Trả lại lô ${batch.number}.`, temporary: false, returnOn: null, leaveRequestId: null, employeeId: null, revertsBatchId: batch.id },
      items,
    };
  }

  private async assertTargets(items: readonly PlanItem[]): Promise<void> {
    const ids = [...new Set(items.map((i) => i.toUserId))];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, active: true, external: false }, select: { id: true } });
    if (users.length !== ids.length) throw new BadRequestException('Người mới phải là người dùng nội bộ đang dùng được.');
  }

  private async plan(db: PrismaService | Tx, me: UserContext, facts: AccessFacts, items: readonly PlanItem[]): Promise<PlannedLine[]> {
    const tasks = await loadPlanTasks(db, items.filter((i) => i.kind !== 'MAU_DINH_KY').map((i) => i.id));
    const templateIds = items.filter((i) => i.kind === 'MAU_DINH_KY').map((i) => i.id);
    const templates = new Map((templateIds.length ? await db.recurringTask.findMany({ where: { id: { in: templateIds } }, select: { id: true, title: true, assigneeId: true, projectId: true } }) : []).map((t) => [t.id, t]));
    return planLines(items, tasks, templates, me, facts);
  }

  /** Cảnh báo quá tải cộng dồn: việc thứ k của một người mới tính trên tải đã gồm k−1 việc trước của lô. */
  private async overloads(lines: readonly PlannedLine[]): Promise<Map<string, AssignWarning>> {
    const moving = lines.filter((l) => l.result === 'DA_CHUYEN' && l.kind === 'THUC_HIEN');
    const out = new Map<string, AssignWarning>();
    if (moving.length === 0) return out;
    const config = await khoiLuongViecConfig(this.prisma);
    if (config.nguongTaiPhanVan === null && config.nguongSoViecMo === null) return out;
    const calendar = await workloadCalendar(this.prisma, await giaoViecConfig(this.prisma));
    const today = vnDate(new Date());
    const targets = [...new Set(moving.map((l) => l.toUserId))];
    const [rows, leaves, movingRows] = await Promise.all([
      workloadRows(this.prisma, targets),
      approvedLeaves(this.prisma, targets),
      this.prisma.workTask.findMany({ where: { id: { in: moving.map((l) => l.id) } }, select: WORKLOAD_TASK_SELECT }),
    ]);
    const movingById = new Map(movingRows.map((r) => [r.id, r]));
    for (const target of targets) {
      const load: WorkloadTask[] = rows.filter((r) => r.assigneeId === target).map((r) => toWorkloadTask(r, calendar, today));
      for (const line of moving.filter((l) => l.toUserId === target)) {
        const row = movingById.get(line.id);
        if (!row) continue;
        const added: WorkloadTask = { ...toWorkloadTask(row, calendar, today), status: 'DA_NHAN' };
        const warning = assignWarning(load, added, { today, calendar, leaves: leaves.get(target) ?? [], config });
        if (warning && !out.has(target)) out.set(target, warning);
        else if (warning) {
          const prev = out.get(target)!;
          const days = new Map(prev.ngayQuaTai.map((d) => [d.ngay, d.taiPhanVan]));
          for (const d of warning.ngayQuaTai) days.set(d.ngay, Math.max(days.get(d.ngay) ?? 0, d.taiPhanVan));
          out.set(target, { ...warning, ngayQuaTai: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([ngay, taiPhanVan]) => ({ ngay, taiPhanVan })) });
        }
        load.push(added);
      }
    }
    return out;
  }

  private async previewOf(me: UserContext, prepared: Prepared) {
    const facts = await accessFacts(this.prisma, me);
    const lines = await this.plan(this.prisma, me, facts, prepared.items);
    const warnings = await this.overloads(lines);
    const names = await this.names([...lines.flatMap((l) => [l.fromUserId, l.toUserId]), prepared.header.sourceUserId]);
    return {
      nguonId: prepared.header.sourceUserId,
      nguon: names.get(prepared.header.sourceUserId) ?? null,
      lyDo: prepared.header.reason,
      tamThoi: prepared.header.temporary,
      ngayTraLai: prepared.header.returnOn,
      traLaiLoId: prepared.header.revertsBatchId,
      dong: lines.map((l) => this.lineOut(l, names)),
      canhBao: [...warnings].map(([nguoiId, w]) => ({ nguoiId, hoTen: names.get(nguoiId) ?? null, ...w })),
      canXacNhanQuaTai: warnings.size > 0,
    };
  }

  private async commit(me: UserContext, prepared: Prepared, confirmed: boolean) {
    const facts = await accessFacts(this.prisma, me);
    const planned = await this.plan(this.prisma, me, facts, prepared.items);
    const warnings = await this.overloads(planned);
    if (warnings.size > 0 && !confirmed) {
      const names = await this.names([...warnings.keys()]);
      throw new ConflictException({ message: OVERLOAD_MESSAGE, canhBao: [...warnings].map(([nguoiId, w]) => ({ nguoiId, hoTen: names.get(nguoiId) ?? null, ...w })), canXacNhanQuaTai: true });
    }
    const config = await giaoViecConfig(this.prisma);
    const { header } = prepared;
    const label = TRANSFER_REASON_LABELS[header.reason];
    const batchId = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('chuyen-giao-m30-6'))`;
      const max = await tx.workTaskTransferBatch.aggregate({ _max: { seq: true } });
      const seq = (max._max.seq ?? 0) + 1;
      const number = batchNumber(seq);
      // Lập lại trong giao dịch: việc đổi trạng thái hoặc người trong lúc chọn thì BO_QUA.
      const lines = await this.plan(tx, me, facts, prepared.items);
      const batch = await tx.workTaskTransferBatch.create({
        data: {
          seq, number, sourceUserId: header.sourceUserId, reason: header.reason, note: header.note, temporary: header.temporary,
          returnOn: header.returnOn ? new Date(`${header.returnOn}T00:00:00.000Z`) : null, actorId: me.userId,
          leaveRequestId: header.leaveRequestId, employeeId: header.employeeId, revertsBatchId: header.revertsBatchId,
        },
      });
      const tag = header.revertsBatchId ? `Trả lại theo lô ${number}` : `Chuyển giao hàng loạt, lô ${number} (lý do: ${label})`;
      for (const line of lines) {
        const record = (result: 'DA_CHUYEN' | 'BO_QUA', skipReason: string | null, eventId: string | null, statusAfter: 'CHO_NHAN' | 'DA_NHAN' | null) =>
          tx.workTaskTransferLine.create({
            data: {
              batchId: batch.id, kind: line.kind, taskId: line.kind === 'MAU_DINH_KY' ? null : line.id, recurringTaskId: line.kind === 'MAU_DINH_KY' ? line.id : null,
              fromUserId: line.fromUserId, toUserId: line.toUserId, result, skipReason, eventId, statusAfter,
            },
          });
        if (line.result === 'BO_QUA') {
          await record('BO_QUA', line.skipReason, null, null);
          continue;
        }
        if (line.kind === 'MAU_DINH_KY') {
          const changed = await tx.recurringTask.updateMany({ where: { id: line.id, assigneeId: line.fromUserId }, data: { assigneeId: line.toUserId } });
          await record(changed.count === 1 ? 'DA_CHUYEN' : 'BO_QUA', changed.count === 1 ? null : SKIP.TEMPLATE_GONE, null, null);
          continue;
        }
        const task = await tx.workTask.findUniqueOrThrow({ where: { id: line.id }, select: { assignerId: true, reviewerId: true, needsResultApproval: true, projectId: true, status: true } });
        if (line.kind === 'THUC_HIEN') {
          const status = await receptionFor(tx, me, line.toUserId, task.projectId, config);
          const changed = await tx.workTask.updateMany({
            where: { id: line.id, assigneeId: line.fromUserId, status: { in: [...TRANSFERABLE_STATUSES] }, extensions: { none: { status: 'CHO_DUYET' } } },
            data: {
              assigneeId: line.toUserId, status, acceptedAt: status === 'DA_NHAN' ? new Date() : null,
              needsResultApproval: task.assignerId === line.toUserId ? false : task.needsResultApproval,
              reviewerId: task.reviewerId === line.toUserId ? null : task.reviewerId,
            },
          });
          if (changed.count !== 1) {
            await record('BO_QUA', SKIP.CHANGED, null, null);
            continue;
          }
          const overload = warnings.has(line.toUserId);
          const event = await tx.workTaskEvent.create({
            data: {
              taskId: line.id, kind: 'CHUYEN_NGUOI', actorId: me.userId, content: `${tag}.${overload ? ` ${OVERLOAD_EVENT_NOTE}` : ''}`,
              before: { nguoiThucHienId: line.fromUserId, trangThai: task.status },
              after: { nguoiThucHienId: line.toUserId, trangThai: status, loChuyenGiaoId: batch.id, loChuyenGiao: number, ...(overload ? { quaTai: true } : {}) },
            },
          });
          await record('DA_CHUYEN', null, event.id, status);
          continue;
        }
        // Phối hợp, theo dõi: bỏ vai trò của người cũ, thêm người mới (đã có thì giữ một dòng).
        const removed = await tx.workTaskMember.deleteMany({ where: { taskId: line.id, userId: line.fromUserId, role: line.kind } });
        if (removed.count !== 1) {
          await record('BO_QUA', SKIP.CHANGED, null, null);
          continue;
        }
        await tx.workTaskMember.upsert({
          where: { taskId_userId_role: { taskId: line.id, userId: line.toUserId, role: line.kind } },
          create: { taskId: line.id, userId: line.toUserId, role: line.kind },
          update: {},
        });
        const roleLabel = line.kind === 'PHOI_HOP' ? 'người phối hợp' : 'người theo dõi';
        const event = await tx.workTaskEvent.create({
          data: {
            taskId: line.id, kind: 'CHUYEN_NGUOI', actorId: me.userId, content: `${tag}: chuyển ${roleLabel}.`,
            before: { nguoiId: line.fromUserId, vaiTro: line.kind }, after: { nguoiId: line.toUserId, vaiTro: line.kind, loChuyenGiaoId: batch.id, loChuyenGiao: number },
          },
        });
        await record('DA_CHUYEN', null, event.id, null);
      }
      await writeAudit(tx, {
        entityType: 'WorkTaskTransferBatch', entityId: batch.id, action: header.revertsBatchId ? 'TRA_LAI' : 'TAO', projectId: null, userId: me.userId, before: null,
        after: { so: number, nguonId: header.sourceUserId, lyDo: header.reason, tamThoi: header.temporary, ngayTraLai: header.returnOn, soDong: lines.length },
      });
      return batch.id;
    });
    return this.detail(me, batchId);
  }

  private async viewableBatch(me: UserContext, id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy lô chuyển giao.');
    const batch = await this.prisma.workTaskTransferBatch.findUnique({ where: { id }, include: { lines: { orderBy: { id: 'asc' } }, revertedBy: { select: { id: true, number: true } } } });
    if (!batch) throw new NotFoundException('Không tìm thấy lô chuyển giao.');
    if (batch.actorId === me.userId || batch.sourceUserId === me.userId) return batch;
    if (!inScope(await transferScope(this.prisma, me), batch.sourceUserId, me)) throw new ForbiddenException('Bạn không được xem lô chuyển giao này.');
    return batch;
  }

  private async names(ids: readonly string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } });
    return new Map(rows.map((r) => [r.id, r.fullName]));
  }

  private headerOut(
    batch: { id: string; number: string; sourceUserId: string; reason: TransferReason; note: string | null; temporary: boolean; returnOn: Date | null; actorId: string; createdAt: Date; leaveRequestId: string | null; employeeId: string | null; revertsBatchId: string | null; revertedBy: { id: string; number: string }[] },
    names: Map<string, string>,
  ) {
    return {
      id: batch.id, so: batch.number, nguonId: batch.sourceUserId, nguon: names.get(batch.sourceUserId) ?? null, lyDo: batch.reason, lyDoTen: TRANSFER_REASON_LABELS[batch.reason],
      ghiChu: batch.note, tamThoi: batch.temporary, ngayTraLai: batch.returnOn ? batch.returnOn.toISOString().slice(0, 10) : null,
      nguoiLamId: batch.actorId, nguoiLam: names.get(batch.actorId) ?? null, luc: batch.createdAt, donNghiId: batch.leaveRequestId, nhanVienDaNghiId: batch.employeeId,
      traLaiLoId: batch.revertsBatchId, daTraLaiBoiLo: batch.revertedBy[0] ?? null,
    };
  }

  private lineOut(line: PlannedLine, names: Map<string, string>) {
    return {
      loai: line.kind, id: line.visible ? line.id : null, so: line.number, tieuDe: line.label, duAnId: line.projectId,
      nguoiCuId: line.fromUserId, nguoiCu: names.get(line.fromUserId) ?? null, nguoiMoiId: line.toUserId, nguoiMoi: names.get(line.toUserId) ?? null,
      ketQua: line.result, lyDoBoQua: line.skipReason,
    };
  }
}
