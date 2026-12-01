// M30-1 (docs/63 mục 3.1, 4.1, 5): bảng Kanban, nhãn việc, bước chuyển, bộ lọc đã lưu.
// Đường tĩnh `cong-viec/bang` và `cong-viec/nhan` đăng ký trước `cong-viec/:id`.
// Gắn nhãn đi bằng `gan-nhan` vì `POST cong-viec/:id/nhan` đã là nhận việc (M20).
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, visibleTaskWhere, type AccessFacts } from './work-access.js';
import { addCalendarDays, endOfVnDay, startOfVnDay, vnDate, weekday } from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import { boardCardProgress, decimalToScaled, type ProgressSource } from './work-progress.js';
import {
  BOARD_CARD_LIMIT,
  BOARD_COLUMNS,
  BOARD_TRUNCATED_MESSAGE,
  KANBAN_PREF_CODE,
  LABEL_COLORS,
  SAVED_FILTER_LIMIT,
  boardSteps,
  capCards,
  checklistCounts,
  childProgress,
  compareBoardCards,
  openChildCount,
  orderBoardTasks,
  selfAndDescendants,
  unitAndAncestors,
  type BoardCardSort,
} from './work-board.js';

const zDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Ngày không tồn tại.');
const zColor = z.string().refine((value) => (LABEL_COLORS as readonly string[]).includes(value), 'Màu phải là một trong 8 màu cố định.');
const zName = z.string().trim().min(1, 'Phải ghi tên nhãn.').max(80);

const FilterFields = {
  duAnId: zUuid.optional(),
  nguoiThucHienId: zUuid.optional(),
  nguoiGiaoId: zUuid.optional(),
  nhanIds: z.array(zUuid).max(30).optional(),
  kieuNhan: z.enum(['BAT_KY', 'TAT_CA']).optional(),
  han: z.enum(['QUA_HAN', 'HOM_NAY', 'TUAN_NAY', 'KHOANG']).optional(),
  tuNgay: zDay.optional(),
  denNgay: zDay.optional(),
  uuTien: z.enum(['THAP', 'BINH_THUONG', 'CAO', 'KHAN']).optional(),
  ganDuAn: z.enum(['CO', 'KHONG']).optional(),
  phamVi: z.enum(['TOI', 'DON_VI', 'DU_AN']).optional(),
  hoanThanhNgay: z.number().int().min(0).max(3650).optional(),
};

function rangeOk(value: { han?: string; tuNgay?: string; denNgay?: string }): boolean {
  if (value.han !== 'KHOANG') return true;
  return Boolean(value.tuNgay && value.denNgay && value.tuNgay <= value.denNgay);
}

const BoardFilterInput = z.object(FilterFields).refine(rangeOk, 'Khoảng hạn phải có từ ngày và đến ngày, từ ngày không sau đến ngày.');
const SavedFilter = z
  .object({ ten: z.string().trim().min(1, 'Phải ghi tên bộ lọc.').max(80), ...FilterFields })
  .refine(rangeOk, 'Khoảng hạn phải có từ ngày và đến ngày, từ ngày không sau đến ngày.');
const CreateLabel = z.object({
  ten: zName,
  mau: zColor,
  phamVi: z.enum(['CA_NHAN', 'DON_VI', 'DU_AN', 'CONG_TY']),
  donViId: zUuid.optional(),
  duAnId: zUuid.optional(),
});
const UpdateLabel = z
  .object({
    ten: zName.optional(),
    mau: zColor.optional(),
    dangDung: z.boolean().optional(),
    phamVi: z.unknown().optional(),
    donViId: z.unknown().optional(),
    duAnId: z.unknown().optional(),
  })
  .refine((value) => value.phamVi === undefined && value.donViId === undefined && value.duAnId === undefined, 'Không đổi được phạm vi nhãn.')
  .refine((value) => value.ten !== undefined || value.mau !== undefined || value.dangDung !== undefined, 'Chưa có thông tin cần sửa.');
const AttachInput = z.object({ nhanId: zUuid });

type Saved = z.infer<typeof SavedFilter>;
type BoardFilter = z.infer<typeof BoardFilterInput>;

interface LabelRow {
  id: string;
  name: string;
  color: string;
  scope: string;
  orgUnitId: string | null;
  projectId: string | null;
  createdById: string;
  active: boolean;
}

interface CardLabel {
  id: string;
  ten: string;
  mau: string;
  dangDung: boolean;
}

interface Rich extends BoardCardSort {
  id: string;
  title: string;
  assignerId: string;
  assignerName: string;
  reviewerId: string | null;
  projectId: string | null;
  orgUnitId: string | null;
  dueDateOnly: boolean;
  needsResultApproval: boolean;
  statusBeforePause: string | null;
  openChildren: number;
  labels: CardLabel[];
  progressPercent: number;
  phanTramHieuLuc: number;
  nguonTienDo: ProgressSource;
  duKienTre: boolean;
  childDone: number;
  childTotal: number;
  checkDone: number;
  checkTotal: number;
}

interface LabelAccess {
  facts: AccessFacts;
  headed: Set<string>;
  usable: Set<string>;
  /** Sửa nhãn công ty, hoặc xem mọi nhãn đơn vị / dự án. */
  companyWide: boolean;
}

function presentLabel(label: LabelRow) {
  return {
    id: label.id,
    ten: label.name,
    mau: label.color,
    phamVi: label.scope,
    donViId: label.orgUnitId,
    duAnId: label.projectId,
    dangDung: label.active,
    nguoiTaoId: label.createdById,
  };
}

function countCard(children: readonly { status: string }[], checks: readonly { done: boolean }[]) {
  const child = childProgress(children);
  const list = checklistCounts(checks);
  return { childDone: child.xong, childTotal: child.tong, checkDone: list.xong, checkTotal: list.tong };
}

function isoDay(value: Date | null): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

function scaledQty(value: { toFixed(digits: number): string } | null): bigint | null {
  if (value == null) return null;
  return decimalToScaled(value.toFixed(4));
}

function presentCardLabels(links: { label: { id: string; name: string; color: string; active: boolean } }[]): CardLabel[] {
  return links
    .map((link) => ({ id: link.label.id, ten: link.label.name, mau: link.label.color, dangDung: link.label.active }))
    .sort((a, b) => a.ten.localeCompare(b.ten, 'vi') || a.id.localeCompare(b.id));
}

function isUnique(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function blank(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  return value;
}

function idList(value: unknown): string[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const raw = Array.isArray(value) ? value : [value];
  const ids = raw.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
  return ids.length > 0 ? ids : undefined;
}

function asInt(value: unknown): unknown {
  const cleaned = blank(value);
  if (cleaned === undefined) return undefined;
  if (typeof cleaned === 'number') return cleaned;
  if (typeof cleaned === 'string' && /^\d+$/.test(cleaned)) return Number(cleaned);
  return cleaned;
}

function groupedQuery(value: unknown): boolean {
  if (value === true || value === 1) return true;
  return typeof value === 'string' && ['1', 'true', 'co'].includes(value.trim().toLowerCase());
}

function emptyBoard(grouped: boolean) {
  const anTheoCot = Object.fromEntries(BOARD_COLUMNS.map((status) => [status, 0]));
  return {
    cat: false,
    thongBao: null,
    tong: 0,
    gioiHan: BOARD_CARD_LIMIT,
    anTheoCot,
    cot: BOARD_COLUMNS.map((trangThai) => ({ trangThai, the: [], an: 0 })),
    hang: grouped ? [] : null,
  };
}

@Controller()
export class WorkBoardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cong-viec/bang')
  async board(@CurrentUser() me: UserContext, @Query() query: Record<string, unknown>) {
    this.requireUse(me);
    const grouped = groupedQuery(query.gomNguoi);
    const filter = await this.resolveFilter(me.userId, query);
    const facts = await accessFacts(this.prisma, me);
    const where = await this.boardWhere(me, facts, filter);
    if (!where) return emptyBoard(grouped);
    // Tải hết việc khớp lọc rồi mới cắt 300. Quy mô một công ty xây lắp; bài kiểm thử khoảng 350 việc.
    const loaded = await this.prisma.workTask.findMany({
      where,
      select: {
        id: true,
        number: true,
        title: true,
        status: true,
        priority: true,
        assignerId: true,
        assigneeId: true,
        reviewerId: true,
        projectId: true,
        orgUnitId: true,
        private: true,
        effectiveDueAt: true,
        dueDateOnly: true,
        needsResultApproval: true,
        statusBeforePause: true,
        progressPercent: true,
        progressMode: true,
        startDate: true,
        plannedQty: true,
        reportedDoneQty: true,
        reportedDoneAt: true,
        reportedPercentBp: true,
        reportedAt: true,
        reportedExpectedOn: true,
        assessedPercentBp: true,
        assessedAt: true,
        assessedExpectedOn: true,
        members: { select: { userId: true } },
        children: { select: { status: true } },
        checks: { select: { done: true, weight: true, skipped: true, skipReason: true } },
        labels: { select: { label: { select: { id: true, name: true, color: true, active: true } } } },
      },
    });
    const visible = loaded.filter((task) =>
      canSeeTask(
        {
          assignerId: task.assignerId,
          assigneeId: task.assigneeId,
          reviewerId: task.reviewerId,
          projectId: task.projectId,
          orgUnitId: task.orgUnitId,
          private: task.private,
          memberUserIds: task.members.map((member) => member.userId),
        },
        me,
        facts,
      ),
    );
    const userIds = [...new Set(visible.flatMap((task) => [task.assignerId, task.assigneeId]))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [];
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    const now = new Date();
    const calendar = await this.boardCalendar();
    const today = vnDate(now);
    const rich: Rich[] = visible.map((task) => {
      const progress = boardCardProgress({
        mode: task.progressMode,
        status: task.status,
        progressPercent: task.progressPercent,
        plannedQtyScaled: scaledQty(task.plannedQty),
        doneQtyScaled: scaledQty(task.reportedDoneQty),
        startDate: isoDay(task.startDate),
        dueAt: task.effectiveDueAt,
        reportedDoneAt: task.reportedDoneAt,
        reportedPercentBp: task.reportedPercentBp,
        reportedAt: task.reportedAt,
        assessedPercentBp: task.assessedPercentBp,
        assessedAt: task.assessedAt,
        reportedExpectedOn: isoDay(task.reportedExpectedOn),
        assessedExpectedOn: isoDay(task.assessedExpectedOn),
        checks: task.checks.map((item) => ({ weight: item.weight, done: item.done, skipped: item.skipped, hasSkipReason: Boolean(item.skipReason) })),
      }, calendar, today);
      return {
        id: task.id,
        number: task.number,
        title: task.title,
        status: task.status,
        priority: task.priority,
        assigneeId: task.assigneeId,
        assigneeName: names.get(task.assigneeId) ?? '',
        assignerId: task.assignerId,
        assignerName: names.get(task.assignerId) ?? '',
        reviewerId: task.reviewerId,
        projectId: task.projectId,
        orgUnitId: task.orgUnitId,
        effectiveDueAt: task.effectiveDueAt,
        dueDateOnly: task.dueDateOnly,
        needsResultApproval: task.needsResultApproval,
        statusBeforePause: task.statusBeforePause,
        openChildren: openChildCount(task.children),
        labels: presentCardLabels(task.labels),
        progressPercent: task.progressPercent,
        phanTramHieuLuc: progress.bp,
        nguonTienDo: progress.source,
        duKienTre: progress.late,
        ...countCard(task.children, task.checks),
      };
    });
    const ordered = orderBoardTasks(rich, now, grouped);
    const { shown, hiddenByStatus, cat } = capCards(ordered);
    const cards = new Map(shown.map((row) => [row.id, this.card(row, me.userId, now)]));
    const shownIds = new Set(shown.map((row) => row.id));
    const cot = BOARD_COLUMNS.map((trangThai) => ({
      trangThai,
      the: shown.filter((row) => row.status === trangThai).sort((a, b) => compareBoardCards(a, b, now)).map((row) => cards.get(row.id)!),
      an: hiddenByStatus[trangThai] ?? 0,
    }));
    const hang = grouped ? this.rowsOf(ordered, shownIds, cards, now) : null;
    return {
      cat,
      thongBao: cat ? BOARD_TRUNCATED_MESSAGE : null,
      tong: ordered.length,
      gioiHan: BOARD_CARD_LIMIT,
      anTheoCot: Object.fromEntries(BOARD_COLUMNS.map((status) => [status, hiddenByStatus[status] ?? 0])),
      cot,
      hang,
    };
  }

  @Get('cong-viec/bang/bo-loc')
  async listFilters(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return { boLoc: await this.readFilters(me.userId) };
  }

  @Put('cong-viec/bang/bo-loc')
  async saveFilter(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(SavedFilter, body);
    const filters = await this.readFilters(me.userId);
    const index = filters.findIndex((item) => item.ten === input.ten);
    if (index === -1 && filters.length >= SAVED_FILTER_LIMIT) throw new BadRequestException('Mỗi người chỉ lưu được 10 bộ lọc.');
    if (index === -1) filters.push(input);
    else filters[index] = input;
    await this.writeFilters(me.userId, filters);
    return { boLoc: filters };
  }

  @Delete('cong-viec/bang/bo-loc')
  async deleteFilter(@CurrentUser() me: UserContext, @Query('ten') ten: unknown) {
    this.requireUse(me);
    const name = parseInput(z.string().trim().min(1, 'Phải ghi tên bộ lọc.').max(80), ten);
    const filters = await this.readFilters(me.userId);
    const next = filters.filter((item) => item.ten !== name);
    if (next.length === filters.length) throw new NotFoundException('Không tìm thấy bộ lọc đã lưu.');
    await this.writeFilters(me.userId, next);
    return { boLoc: next };
  }

  @Get('cong-viec/nhan')
  async listLabels(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    const pack = await this.labelAccess(me);
    const or: Prisma.WorkLabelWhereInput[] = [{ scope: 'CA_NHAN', createdById: me.userId }, { scope: 'CONG_TY' }];
    const projects = visibleProjects(me);
    if (pack.companyWide || projects === 'ALL') or.push({ scope: 'DU_AN' });
    else if (projects.size > 0) or.push({ scope: 'DU_AN', projectId: { in: [...projects] } });
    if (pack.companyWide) or.push({ scope: 'DON_VI' });
    else if (pack.usable.size > 0) or.push({ scope: 'DON_VI', orgUnitId: { in: [...pack.usable] } });
    const rows = await this.prisma.workLabel.findMany({ where: { OR: or } });
    rows.sort((a, b) => a.name.localeCompare(b.name, 'vi') || a.id.localeCompare(b.id));
    return { nhan: rows.map(presentLabel) };
  }

  @Post('cong-viec/nhan')
  async createLabel(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(CreateLabel, body);
    this.assertScopeShape(input.phamVi, input.donViId, input.duAnId);
    if (input.donViId && !(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) {
      throw new BadRequestException('Không tìm thấy đơn vị.');
    }
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) {
      throw new BadRequestException('Không tìm thấy dự án.');
    }
    const pack = await this.labelAccess(me);
    if (!this.canManage(me, pack, { scope: input.phamVi, orgUnitId: input.donViId ?? null, projectId: input.duAnId ?? null, createdById: me.userId })) {
      throw new ForbiddenException('Bạn không có quyền sửa nhãn này.');
    }
    try {
      const label = await this.prisma.workLabel.create({
        data: {
          id: randomUUID(),
          name: input.ten,
          color: input.mau,
          scope: input.phamVi,
          orgUnitId: input.donViId ?? null,
          projectId: input.duAnId ?? null,
          createdById: me.userId,
        },
      });
      return presentLabel(label);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException('Đã có nhãn cùng tên trong phạm vi này.');
      throw error;
    }
  }

  @Put('cong-viec/nhan/:id')
  async updateLabel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(UpdateLabel, body);
    const label = await this.loadLabel(id);
    const pack = await this.labelAccess(me);
    if (!this.canManage(me, pack, label)) throw new ForbiddenException('Bạn không có quyền sửa nhãn này.');
    try {
      const updated = await this.prisma.workLabel.update({
        where: { id: label.id },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.mau !== undefined ? { color: input.mau } : {}),
          ...(input.dangDung !== undefined ? { active: input.dangDung } : {}),
        },
      });
      return presentLabel(updated);
    } catch (error) {
      if (isUnique(error)) throw new ConflictException('Đã có nhãn cùng tên trong phạm vi này.');
      throw error;
    }
  }

  @Get('cong-viec/:id/buoc-chuyen')
  async steps(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const task = await this.visibleTask(me, id);
    return boardSteps(
      {
        status: task.status,
        assignerId: task.assignerId,
        assigneeId: task.assigneeId,
        reviewerId: task.reviewerId,
        needsResultApproval: task.needsResultApproval,
        statusBeforePause: task.statusBeforePause,
        openChildCount: openChildCount(task.children),
      },
      me.userId,
    );
  }

  @Post('cong-viec/:id/gan-nhan')
  async attach(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.visibleTask(me, id);
    const { nhanId } = parseInput(AttachInput, body);
    const label = await this.loadLabel(nhanId);
    const pack = await this.labelAccess(me);
    if (!this.canUse(me, pack, label)) throw new ForbiddenException('Bạn không dùng được nhãn này.');
    if (!label.active) throw new ConflictException('Nhãn đã ngừng dùng.');
    await this.prisma.$transaction(async (tx) => {
      try {
        await tx.workTaskLabel.create({ data: { id: randomUUID(), taskId: task.id, labelId: label.id, addedById: me.userId } });
      } catch (error) {
        if (isUnique(error)) throw new ConflictException('Việc đã gắn nhãn này.');
        throw error;
      }
      await tx.workTaskEvent.create({ data: { taskId: task.id, kind: 'SUA_THONG_TIN', actorId: me.userId, content: `Gắn nhãn ${label.name}.` } });
    });
    return { nhan: await this.cardLabels(task.id) };
  }

  @Delete('cong-viec/:id/gan-nhan/:nhanId')
  async detach(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('nhanId') labelId: string) {
    const task = await this.visibleTask(me, id);
    const label = await this.loadLabel(labelId);
    const pack = await this.labelAccess(me);
    if (!this.canUse(me, pack, label)) throw new ForbiddenException('Bạn không dùng được nhãn này.');
    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.workTaskLabel.deleteMany({ where: { taskId: task.id, labelId: label.id } });
      if (removed.count !== 1) throw new NotFoundException('Việc chưa gắn nhãn này.');
      await tx.workTaskEvent.create({ data: { taskId: task.id, kind: 'SUA_THONG_TIN', actorId: me.userId, content: `Gỡ nhãn ${label.name}.` } });
    });
    return { nhan: await this.cardLabels(task.id) };
  }

  // ----------------------------------------------------------------

  private card(row: Rich, userId: string, now: Date) {
    return {
      id: row.id,
      so: row.number,
      tieuDe: row.title,
      trangThai: row.status,
      uuTien: row.priority,
      nguoiThucHien: { id: row.assigneeId, hoTen: row.assigneeName },
      nguoiGiao: { id: row.assignerId, hoTen: row.assignerName },
      hanHieuLuc: row.effectiveDueAt,
      hanChiNgay: row.dueDateOnly,
      quaHan: row.effectiveDueAt.getTime() < now.getTime(),
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      nhan: row.labels,
      phanTram: row.progressPercent,
      phanTramHieuLuc: row.phanTramHieuLuc,
      nguonTienDo: row.nguonTienDo,
      duKienTre: row.duKienTre,
      viecCon: { xong: row.childDone, tong: row.childTotal },
      danhMuc: { xong: row.checkDone, tong: row.checkTotal },
      buocChuyen: boardSteps(
        {
          status: row.status,
          assignerId: row.assignerId,
          assigneeId: row.assigneeId,
          reviewerId: row.reviewerId,
          needsResultApproval: row.needsResultApproval,
          statusBeforePause: row.statusBeforePause,
          openChildCount: row.openChildren,
        },
        userId,
      ),
    };
  }

  private async boardCalendar() {
    const config = await giaoViecConfig(this.prisma);
    const holidays = await this.prisma.holiday.findMany({ select: { date: true } });
    const off = holidays.map((row) => row.date.toISOString().slice(0, 10));
    return { ngayLamViec: [...config.ngayLamViec], ngayNghi: [...new Set([...config.ngayNghi, ...off])] };
  }

  private rowsOf(ordered: Rich[], shownIds: Set<string>, cards: Map<string, ReturnType<WorkBoardController['card']>>, now: Date) {
    const byPerson = new Map<string, Rich[]>();
    const order: string[] = [];
    for (const row of ordered) {
      if (!byPerson.has(row.assigneeId)) order.push(row.assigneeId);
      const list = byPerson.get(row.assigneeId) ?? [];
      list.push(row);
      byPerson.set(row.assigneeId, list);
    }
    return order.map((personId) => {
      const list = byPerson.get(personId) ?? [];
      return {
        nguoiThucHien: { id: personId, hoTen: list[0]?.assigneeName ?? '' },
        soViec: list.length,
        cot: BOARD_COLUMNS.map((trangThai) => {
          const rows = list.filter((row) => row.status === trangThai);
          const the = rows.filter((row) => shownIds.has(row.id)).sort((a, b) => compareBoardCards(a, b, now)).map((row) => cards.get(row.id)!);
          return { trangThai, the, an: rows.length - the.length };
        }),
      };
    });
  }

  private async resolveFilter(userId: string, query: Record<string, unknown>): Promise<BoardFilter> {
    if (blank(query.tenBoLoc) !== undefined) {
      const ten = parseInput(z.string().trim().min(1, 'Phải ghi tên bộ lọc.').max(80), query.tenBoLoc);
      const found = (await this.readFilters(userId)).find((item) => item.ten === ten);
      if (!found) throw new NotFoundException('Không tìm thấy bộ lọc đã lưu.');
      const { ten: _ten, ...filter } = found;
      return filter;
    }
    return parseInput(BoardFilterInput, {
      duAnId: blank(query.duAnId),
      nguoiThucHienId: blank(query.nguoiThucHienId),
      nguoiGiaoId: blank(query.nguoiGiaoId),
      nhanIds: idList(query.nhanId ?? query.nhanIds),
      kieuNhan: blank(query.kieuNhan),
      han: blank(query.han),
      tuNgay: blank(query.tuNgay),
      denNgay: blank(query.denNgay),
      uuTien: blank(query.uuTien),
      ganDuAn: blank(query.ganDuAn),
      phamVi: blank(query.phamVi),
      hoanThanhNgay: asInt(query.hoanThanhNgay),
    });
  }

  /** null = bộ lọc không ra việc nào (chưa có hồ sơ nhân viên, hoặc không có dự án). */
  private async boardWhere(me: UserContext, facts: AccessFacts, filter: BoardFilter): Promise<Prisma.WorkTaskWhereInput | null> {
    const and: Prisma.WorkTaskWhereInput[] = [visibleTaskWhere(me, facts)];
    if (filter.duAnId) and.push({ projectId: filter.duAnId });
    if (filter.nguoiThucHienId) and.push({ assigneeId: filter.nguoiThucHienId });
    if (filter.nguoiGiaoId) and.push({ assignerId: filter.nguoiGiaoId });
    if (filter.uuTien) and.push({ priority: filter.uuTien });
    if (filter.ganDuAn === 'CO') and.push({ projectId: { not: null } });
    if (filter.ganDuAn === 'KHONG') and.push({ projectId: null });
    const labelIds = filter.nhanIds ?? [];
    if (labelIds.length > 0) {
      if ((filter.kieuNhan ?? 'BAT_KY') === 'TAT_CA') {
        for (const labelId of labelIds) and.push({ labels: { some: { labelId } } });
      } else and.push({ labels: { some: { labelId: { in: labelIds } } } });
    }
    const now = new Date();
    const today = vnDate(now);
    if (filter.han === 'QUA_HAN') and.push({ effectiveDueAt: { lt: now } });
    if (filter.han === 'HOM_NAY') and.push({ effectiveDueAt: { gte: startOfVnDay(today), lte: endOfVnDay(today) } });
    if (filter.han === 'TUAN_NAY') {
      const monday = addCalendarDays(today, -(weekday(today) - 1));
      const sunday = addCalendarDays(monday, 6);
      and.push({ effectiveDueAt: { gte: startOfVnDay(monday), lte: endOfVnDay(sunday) } });
    }
    if (filter.han === 'KHOANG' && filter.tuNgay && filter.denNgay) {
      and.push({ effectiveDueAt: { gte: startOfVnDay(filter.tuNgay), lte: endOfVnDay(filter.denNgay) } });
    }
    const days = filter.hoanThanhNgay ?? 14;
    if (days <= 0) and.push({ status: { not: 'HOAN_THANH' } });
    else {
      const from = startOfVnDay(addCalendarDays(today, -(days - 1)));
      and.push({ OR: [{ status: { not: 'HOAN_THANH' } }, { completedAt: { gte: from } }] });
    }
    if (filter.phamVi === 'TOI') {
      and.push({
        OR: [{ assignerId: me.userId }, { assigneeId: me.userId }, { reviewerId: me.userId }, { members: { some: { userId: me.userId } } }],
      });
    }
    if (filter.phamVi === 'DON_VI') {
      const employee = await this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { orgUnitId: true } });
      if (!employee) return null;
      const units = await this.prisma.orgUnit.findMany({ select: { id: true, parentId: true } });
      and.push({ orgUnitId: { in: selfAndDescendants(units, [employee.orgUnitId]) } });
    }
    if (filter.phamVi === 'DU_AN') {
      const projects = visibleProjects(me);
      if (projects === 'ALL') and.push({ projectId: { not: null } });
      else if (projects.size === 0) return null;
      else and.push({ projectId: { in: [...projects] } });
    }
    return { AND: and };
  }

  private async readFilters(userId: string): Promise<Saved[]> {
    const row = await this.prisma.userTablePreference.findUnique({ where: { userId_code: { userId, code: KANBAN_PREF_CODE } } });
    if (!row) return [];
    const value = row.value;
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('boLoc' in value) || !Array.isArray(value.boLoc)) {
      throw new BadRequestException('Bộ lọc đã lưu không đọc được.');
    }
    const parsed = z.array(SavedFilter).max(SAVED_FILTER_LIMIT).safeParse(value.boLoc);
    if (!parsed.success) throw new BadRequestException('Bộ lọc đã lưu không đọc được.');
    return parsed.data;
  }

  private async writeFilters(userId: string, filters: Saved[]): Promise<void> {
    const value = JSON.parse(JSON.stringify({ boLoc: filters })) as Prisma.InputJsonValue;
    await this.prisma.userTablePreference.upsert({
      where: { userId_code: { userId, code: KANBAN_PREF_CODE } },
      create: { userId, code: KANBAN_PREF_CODE, value },
      update: { value },
    });
  }

  private assertScopeShape(scope: string, orgUnitId?: string, projectId?: string): void {
    if (scope === 'CA_NHAN' && (orgUnitId || projectId)) throw new BadRequestException('Nhãn cá nhân không gắn đơn vị hay dự án.');
    if (scope === 'DON_VI' && !orgUnitId) throw new BadRequestException('Nhãn đơn vị phải chọn đơn vị.');
    if (scope === 'DON_VI' && projectId) throw new BadRequestException('Nhãn đơn vị không gắn dự án.');
    if (scope === 'DU_AN' && !projectId) throw new BadRequestException('Nhãn dự án phải chọn dự án.');
    if (scope === 'DU_AN' && orgUnitId) throw new BadRequestException('Nhãn dự án không gắn đơn vị.');
    if (scope === 'CONG_TY' && (orgUnitId || projectId)) throw new BadRequestException('Nhãn công ty không gắn đơn vị hay dự án.');
  }

  private async labelAccess(me: UserContext): Promise<LabelAccess> {
    const [facts, employee, units] = await Promise.all([
      accessFacts(this.prisma, me),
      this.prisma.employee.findUnique({ where: { userId: me.userId }, select: { id: true, orgUnitId: true } }),
      this.prisma.orgUnit.findMany({ select: { id: true, parentId: true, headEmployeeId: true } }),
    ]);
    const roots = employee ? units.filter((unit) => unit.headEmployeeId === employee.id).map((unit) => unit.id) : [];
    const headed = new Set(selfAndDescendants(units, roots));
    const ancestors = new Set(employee ? unitAndAncestors(units, employee.orgUnitId) : []);
    return {
      facts,
      headed,
      usable: new Set([...headed, ...ancestors, ...facts.unitIds]),
      companyWide: can(me, 'VIEC_NHAN_SUA', null) || can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null),
    };
  }

  /** Tạo, sửa, ngừng. Nhãn cá nhân chỉ người tạo. Đơn vị: quyền toàn công ty hoặc trưởng đơn vị (kể cả đơn vị con). */
  private canManage(me: UserContext, pack: LabelAccess, label: { scope: string; orgUnitId: string | null; projectId: string | null; createdById: string }): boolean {
    if (label.scope === 'CA_NHAN') return label.createdById === me.userId;
    if (label.scope === 'CONG_TY') return can(me, 'VIEC_NHAN_SUA', null);
    if (label.scope === 'DU_AN') return Boolean(label.projectId) && can(me, 'VIEC_NHAN_SUA', label.projectId);
    if (label.scope === 'DON_VI') return can(me, 'VIEC_NHAN_SUA', null) || Boolean(label.orgUnitId && pack.headed.has(label.orgUnitId));
    return false;
  }

  /** Gắn, gỡ. Nhãn đơn vị của đơn vị cha dùng được ở đơn vị con. Nhãn ngừng dùng vẫn gỡ được. */
  private canUse(me: UserContext, pack: LabelAccess, label: LabelRow): boolean {
    if (label.scope === 'CA_NHAN') return label.createdById === me.userId;
    if (label.scope === 'CONG_TY') return true;
    if (label.scope === 'DU_AN') return Boolean(label.projectId) && inProjectSet(visibleProjects(me), label.projectId);
    if (label.scope === 'DON_VI') {
      if (!label.orgUnitId) return false;
      return pack.companyWide || pack.usable.has(label.orgUnitId);
    }
    return false;
  }

  private async loadLabel(id: string): Promise<LabelRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy nhãn.');
    const label = await this.prisma.workLabel.findUnique({ where: { id } });
    if (!label) throw new NotFoundException('Không tìm thấy nhãn.');
    return label;
  }

  private async visibleTask(me: UserContext, id: string) {
    this.requireUse(me);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy việc.');
    const task = await this.prisma.workTask.findUnique({
      where: { id },
      include: {
        members: { select: { userId: true } },
        children: { select: { status: true } },
      },
    });
    if (!task) throw new NotFoundException('Không tìm thấy việc.');
    const facts = await accessFacts(this.prisma, me);
    const allowed = canSeeTask(
      {
        assignerId: task.assignerId,
        assigneeId: task.assigneeId,
        reviewerId: task.reviewerId,
        projectId: task.projectId,
        orgUnitId: task.orgUnitId,
        private: task.private,
        memberUserIds: task.members.map((member) => member.userId),
      },
      me,
      facts,
    );
    if (!allowed) throw new NotFoundException('Không tìm thấy việc.');
    return task;
  }

  private async cardLabels(taskId: string): Promise<CardLabel[]> {
    const links = await this.prisma.workTaskLabel.findMany({
      where: { taskId },
      select: { label: { select: { id: true, name: true, color: true, active: true } } },
    });
    return presentCardLabels(links);
  }

  private requireUse(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
  }
}
