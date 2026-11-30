// M20-2 (docs/53 mục 3.2, 4.5): "Việc của tôi" đọc bộ đăng ký nguồn việc. Không lưu bảng thứ hai.
// Số riêng = quá hạn + đến hạn hôm nay, không phải số chuông nhắc hạn.
import '../today/builtin-sources.js';
import './work-source.js';
import { Body, Controller, ForbiddenException, Get, NotFoundException, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { createSourceContext } from '../today/builtin-sources.js';
import { URGENCIES, compareTasks, urgencyOf, type TaskDraft, type Urgency } from '../today/task-item.js';
import { collectTasks } from '../today/task-sources.js';
import { WORK_WATCH_PREF, watcherRemindersEnabled } from './work-reminders.js';

const QueryInput = z.object({
  duAnId: zUuid.optional(),
  mucGap: z.enum(URGENCIES).optional(),
});
const PrefInput = z.object({ theoDoi: z.boolean() });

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
