// M20-2 (docs/53 mục 3.2, 4.5): "Việc của tôi" đọc bộ đăng ký nguồn việc. Không lưu bảng thứ hai.
// Số riêng = quá hạn + đến hạn hôm nay, không phải số chuông nhắc hạn.
// M20-3: `cong-viec/nguoi` nằm ở controller này (đăng ký trước `cong-viec/:id`) để tìm người khi giao việc.
import '../today/builtin-sources.js';
import './work-source.js';
import '../photos/pin-sources.js';
import { Body, Controller, ForbiddenException, Get, NotFoundException, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { createSourceContext } from '../today/builtin-sources.js';
import { URGENCIES, compareTasks, urgencyOf, type TaskDraft, type Urgency } from '../today/task-item.js';
import { collectTasks } from '../today/task-sources.js';
import { rankPeople } from './work-people.js';
import { WORK_WATCH_PREF, watcherRemindersEnabled } from './work-reminders.js';

const QueryInput = z.object({
  duAnId: zUuid.optional(),
  mucGap: z.enum(URGENCIES).optional(),
});
const PrefInput = z.object({ theoDoi: z.boolean() });
const PeopleQuery = z.object({
  q: z.string().trim().max(100).optional(),
  donViId: zUuid.optional(),
  duAnId: zUuid.optional(),
});

@Controller()
export class WorkInboxController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('viec-cua-toi')
  async mine(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('mucGap') mucGap?: string) {
    this.denyExternal(me);
    const query = parseInput(QueryInput, { duAnId: duAnId || undefined, mucGap: mucGap || undefined });
    if (query.duAnId) {
      const project = await this.prisma.forUser(me).project.findUnique({ where: { id: query.duAnId }, select: { id: true } });
      if (!project || !can(me, 'DU_AN_XEM', project.id)) throw new NotFoundException('Không tìm thấy dự án.');
    }
    const at = today();
    const { tasks, failures } = await collectTasks(createSourceContext(this.prisma, me, at));
    let rows = [...tasks].sort((a, b) => compareTasks(a, b, at));
    if (query.duAnId) rows = rows.filter((task) => task.projectId === query.duAnId);
    if (query.mucGap) rows = rows.filter((task) => urgencyOf(task.due, task.urgent, at) === query.mucGap);
    const projectIds = [...new Set(rows.map((task) => task.projectId).filter((id): id is string => Boolean(id)))];
    const projects = projectIds.length
      ? await this.prisma.forUser(me).project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(projects.map((project) => [project.id, project.name]));
    const muc = rows.map((task) => this.present(task, nameOf, at));
    const kpi = {
      quaHan: muc.filter((item) => item.mucGap === 'QUA_HAN').length,
      denHanHomNay: muc.filter((item) => item.mucGap === 'DEN_HAN').length,
      choToiNhan: rows.filter((task) => task.waitingAccept).length,
      choToiDuyet: muc.filter((item) => item.nhom === 'TOI_DUYET').length,
    };
    const ofGroup = (group: string) => muc.filter((item) => item.nhom === group);
    return {
      so: kpi.quaHan + kpi.denHanHomNay,
      kpi,
      muc,
      nhom: { TOI_LAM: ofGroup('TOI_LAM'), TOI_DUYET: ofGroup('TOI_DUYET'), TOI_GIAO: ofGroup('TOI_GIAO'), TOI_THEO_DOI: ofGroup('TOI_THEO_DOI') },
      loiNguon: failures,
    };
  }

  @Get('cau-hinh/nhac-cong-viec')
  async getWatch(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return { theoDoi: await watcherRemindersEnabled(this.prisma, me.userId) };
  }

  @Put('cau-hinh/nhac-cong-viec')
  async setWatch(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    const input = parseInput(PrefInput, body);
    const value = { theoDoi: input.theoDoi } satisfies Prisma.InputJsonValue;
    await this.prisma.userTablePreference.upsert({
      where: { userId_code: { userId: me.userId, code: WORK_WATCH_PREF } },
      create: { userId: me.userId, code: WORK_WATCH_PREF, value },
      update: { value },
    });
    return { theoDoi: input.theoDoi };
  }

  /** Người nội bộ còn làm việc, để ô tìm khi giao việc. Cấp dưới trước, rồi người có vai trò đúng dự án, rồi tên. */
  @Get('cong-viec/nguoi')
  async people(@CurrentUser() me: UserContext, @Query('q') q?: string, @Query('donViId') donViId?: string, @Query('duAnId') duAnId?: string) {
    this.denyExternal(me);
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
    const query = parseInput(PeopleQuery, { q: q?.trim() || undefined, donViId: donViId || undefined, duAnId: duAnId || undefined });
    const users = await this.prisma.user.findMany({
      where: {
        active: true,
        external: false,
        ...(query.q ? { fullName: { contains: query.q, mode: 'insensitive' } } : {}),
      },
      select: {
        id: true,
        fullName: true,
        employee: { select: { orgUnitId: true, status: true, orgUnit: { select: { name: true } }, manager: { select: { userId: true } } } },
      },
      orderBy: { fullName: 'asc' },
      take: 2000,
    });
    const alive = users.filter((user) => {
      if (user.employee?.status === 'DA_NGHI') return false;
      if (query.donViId && user.employee?.orgUnitId !== query.donViId) return false;
      return true;
    });
    const onProject = query.duAnId && alive.length
      ? new Set((await this.prisma.roleAssignment.findMany({
        where: { projectId: query.duAnId, userId: { in: alive.map((user) => user.id) } },
        select: { userId: true },
      })).map((row) => row.userId))
      : new Set<string>();
    return rankPeople(alive.map((user) => ({
      id: user.id,
      hoTen: user.fullName,
      donViId: user.employee?.orgUnitId ?? null,
      tenDonVi: user.employee?.orgUnit.name ?? null,
      capDuoi: user.employee?.manager?.userId === me.userId,
      cungDuAn: onProject.has(user.id),
    }))).slice(0, 400);
  }

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private present(task: TaskDraft & { sourceCode: string; sourceLabel: string }, nameOf: Map<string, string>, at: Date) {
    return {
      maNguon: task.sourceCode,
      tenNguon: task.sourceLabel,
      loai: task.kind,
      tieuDe: task.title,
      duAnId: task.projectId,
      tenDuAn: task.projectId ? nameOf.get(task.projectId) ?? null : null,
      han: task.due,
      mucGap: urgencyOf(task.due, task.urgent, at) as Urgency,
      duongDan: task.href,
      nhom: task.group,
      doiTuongId: task.entityId,
    };
  }
}
