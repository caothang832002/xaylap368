// M26-1 (docs/58 mục C.1): API trang Hôm nay. Màn hình là việc M26-2.
// Tài khoản ngoài không gọi trang Hôm nay. Chỉ GET trang đầu mở cho mọi tài khoản ngoài, để họ nhận trang rút gọn.
import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, inProjectSet, visibleProjects, type UserContext } from '../access/user-context.js';
import { ExternalAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { createSourceContext } from './builtin-sources.js';
import { HOME_PAGES, HOME_PREF_CODE, RECENT_PREF_CODE, recentIdsFrom, rememberProject, resolveHomePage, visibleRecent } from './home-page.js';
import { QUICK_ACTION_SETTING_KEY, quickActionConfigFrom, quickActionsFor } from './quick-actions.js';
import { collectTasks } from './task-sources.js';
import { compareTasks, urgencyOf } from './task-item.js';
import { loadWeeklyPlan } from './weekly-plan.js';

const SELECT_NONE = 'Chọn dự án để hiện nút làm nhanh.';

const TodayQuery = z.object({ duAnId: zUuid.optional() });
const RecentInput = z.object({ duAnId: zUuid });
const HomeInput = z.object({ trang: z.enum(HOME_PAGES) });
const ConfigInput = z.object({
  theoVaiTro: z.array(z.object({ vaiTro: z.string(), hanhDong: z.array(z.string()) })).max(50),
});

/**
 * Cùng điều kiện hộp thông báo (notifications.controller): của chính mình, và dự án còn được xem hoặc không thuộc dự án.
 * Đọc trên client không lọc phạm vi vì lớp lọc bỏ dòng projectId null.
 */
function ownReminders(me: UserContext, extra: Record<string, unknown> = {}) {
  const projects = visibleProjects(me);
  const scope = projects === 'ALL' ? {} : { OR: [{ projectId: null }, { projectId: { in: [...projects] } }] };
  return { userId: me.userId, ...scope, ...extra };
}

@Controller()
export class TodayController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('hom-nay')
  async todayPage(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string) {
    const query = parseInput(TodayQuery, { duAnId: duAnId || undefined });
    const scoped = this.prisma.forUser(me);
    if (query.duAnId) {
      const selected = await scoped.project.findUnique({ where: { id: query.duAnId }, select: { id: true } });
      if (!selected) throw new NotFoundException('Không tìm thấy dự án.');
    }
    const at = today();
    const ctx = createSourceContext(this.prisma, me, at);
    const [{ tasks, failures }, weekly, unreadCount, unreadRows, recent] = await Promise.all([
      collectTasks(ctx),
      loadWeeklyPlan(ctx),
      this.prisma.reminderNotification.count({ where: ownReminders(me, { readAt: null }) }),
      this.prisma.reminderNotification.findMany({
        where: ownReminders(me, { readAt: null }),
        orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
        take: 20,
        select: { id: true, kind: true, message: true, projectId: true, dueDate: true, level: true },
      }),
      this.recentIds(me),
    ]);
    const projectIds = new Set<string>();
    for (const task of tasks) if (task.projectId) projectIds.add(task.projectId);
    for (const row of unreadRows) if (row.projectId) projectIds.add(row.projectId);
    for (const id of recent) projectIds.add(id);
    const projects = projectIds.size
      ? await scoped.project.findMany({ where: { id: { in: [...projectIds] } }, select: { id: true, code: true, name: true } })
      : [];
    const projectOf = new Map(projects.map((project) => [project.id, project]));
    const sorted = [...tasks].sort((a, b) => compareTasks(a, b, at));
    const muc = sorted.map((task) => ({
      maNguon: task.sourceCode,
      tenNguon: task.sourceLabel,
      loai: task.kind,
      tieuDe: task.title,
      duAnId: task.projectId,
      tenDuAn: task.projectId ? projectOf.get(task.projectId)?.name ?? null : null,
      han: task.due,
      mucGap: urgencyOf(task.due, task.urgent, at),
      duongDan: task.href,
      nhom: task.group,
      doiTuongId: task.entityId,
    }));
    const ofGroup = (group: string) => muc.filter((item) => item.nhom === group);
    // choToiXuLy là toàn bộ mục đang chờ, gồm cả quá hạn và đến hạn hôm nay (hai ô kia là lát cắt theo ngày, không cộng thêm).
    const kpi = {
      quaHan: muc.filter((item) => item.mucGap === 'QUA_HAN').length,
      denHanHomNay: muc.filter((item) => item.mucGap === 'DEN_HAN').length,
      choToiXuLy: muc.length,
      nhacHanChuaDoc: unreadCount,
    };
    const config = await this.quickConfig();
    const lamNhanh = query.duAnId ? quickActionsFor(config.config, me, query.duAnId) : [];
    return {
      kpi,
      muc,
      nhom: { TOI_LAM: ofGroup('TOI_LAM'), TOI_DUYET: ofGroup('TOI_DUYET'), TOI_GIAO: ofGroup('TOI_GIAO'), TOI_THEO_DOI: ofGroup('TOI_THEO_DOI') },
      loiNguon: failures,
      keHoachTuan: weekly,
      banTinSang: { coPhanHe: false, ghiChu: 'Phân hệ bản tin sáng chưa có.' },
      duAnGanDay: recent.filter((id) => projectOf.has(id)).map((id) => ({ id, ma: projectOf.get(id)!.code, ten: projectOf.get(id)!.name })),
      lamNhanh,
      duAnDangChon: query.duAnId ?? null,
      ghiChuLamNhanh: query.duAnId ? null : SELECT_NONE,
      nhacHan: {
        chuaDoc: unreadCount,
        muc: unreadRows.map((row) => ({
          id: row.id,
          loai: row.kind,
          noiDung: row.message,
          duAnId: row.projectId,
          tenDuAn: row.projectId ? projectOf.get(row.projectId)?.name ?? null : null,
          hetHan: row.dueDate,
          mucNhac: row.level,
        })),
      },
    };
  }

  @HttpCode(200)
  @Post('hom-nay/du-an-gan-day')
  async remember(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(RecentInput, body);
    const project = await this.prisma.forUser(me).project.findUnique({ where: { id: input.duAnId }, select: { id: true, code: true, name: true } });
    if (!project || !can(me, 'DU_AN_XEM', project.id)) throw new NotFoundException('Không tìm thấy dự án.');
    const current = await this.recentIds(me);
    const next = rememberProject(current, project.id, (id) => inProjectSet(visibleProjects(me), id));
    await this.prisma.userTablePreference.upsert({
      where: { userId_code: { userId: me.userId, code: RECENT_PREF_CODE } },
      create: { userId: me.userId, code: RECENT_PREF_CODE, value: { duAnIds: next } },
      update: { value: { duAnIds: next } },
    });
    const projects = await this.prisma.forUser(me).project.findMany({ where: { id: { in: next } }, select: { id: true, code: true, name: true } });
    const projectOf = new Map(projects.map((item) => [item.id, item]));
    return { duAnGanDay: next.filter((id) => projectOf.has(id)).map((id) => ({ id, ma: projectOf.get(id)!.code, ten: projectOf.get(id)!.name })) };
  }

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('trang-dau')
  async homePage(@CurrentUser() me: UserContext) {
    if (me.external) return resolveHomePage(true, null);
    const row = await this.prisma.userTablePreference.findUnique({ where: { userId_code: { userId: me.userId, code: HOME_PREF_CODE } } });
    return resolveHomePage(false, row?.value ?? null);
  }

  @Put('trang-dau')
  async setHomePage(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(HomeInput, body);
    const value = { trang: input.trang } satisfies Prisma.InputJsonValue;
    await this.prisma.userTablePreference.upsert({
      where: { userId_code: { userId: me.userId, code: HOME_PREF_CODE } },
      create: { userId: me.userId, code: HOME_PREF_CODE, value },
      update: { value },
    });
    return resolveHomePage(false, value);
  }

  @Get('cau-hinh/trang-hom-nay')
  async getQuickConfig(@CurrentUser() _me: UserContext) {
    const loaded = await this.quickConfig();
    return { theoVaiTro: loaded.config.theoVaiTro, macDinh: loaded.macDinh };
  }

  @Put('cau-hinh/trang-hom-nay')
  async putQuickConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(ConfigInput, body);
    const parsed = quickActionConfigFrom(input);
    // Sai hình thì 400 từ parseInput. Dòng toàn vai trò hoặc hành động lạ thì không ghi đè bằng mặc định.
    if (parsed.macDinh && input.theoVaiTro.length > 0) throw new BadRequestException('Cấu hình không hợp lệ.');
    const value = { theoVaiTro: parsed.config.theoVaiTro } satisfies Prisma.InputJsonValue;
    const before = (await this.quickConfig()).config;
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({
        where: { key: QUICK_ACTION_SETTING_KEY },
        create: { key: QUICK_ACTION_SETTING_KEY, value },
        update: { value },
      });
      // Claude kiểm (M26-1): đổi cấu hình có vết như các cấu hình khác.
      await writeAudit(tx, { entityType: 'AppSetting', entityId: QUICK_ACTION_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return { theoVaiTro: parsed.config.theoVaiTro, macDinh: false };
  }

  private async quickConfig() {
    const saved = await this.prisma.appSetting.findUnique({ where: { key: QUICK_ACTION_SETTING_KEY } });
    return quickActionConfigFrom(saved?.value ?? null);
  }

  private async recentIds(me: UserContext): Promise<string[]> {
    const row = await this.prisma.userTablePreference.findUnique({ where: { userId_code: { userId: me.userId, code: RECENT_PREF_CODE } } });
    return visibleRecent(recentIdsFrom(row?.value), (id) => inProjectSet(visibleProjects(me), id));
  }
}
