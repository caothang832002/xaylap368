// M30-5 (docs/63 mục 3.3, 4.4, 4.10; PL-17, PL-63): khối lượng việc từng người — cấu hình `khoiLuongViec`, xem tải theo người × ngày,
// mức tải cho người giao. Không lưu bảng tải: tính khi xem (workload.ts).
// Ai xem khối lượng việc của ai: chính mình; chuỗi quản lý của người đó (mọi bậc); người có GIAO_VIEC_XEM_DON_VI hoặc trưởng đơn vị với
// nhân viên thuộc đơn vị (gồm đơn vị con); người có GIAO_VIEC_XEM_TOAN_CONG_TY. Xem của người khác ghi nhật ký truy cập nhóm
// HO_SO_NHAN_SU (khai báo ở access/sensitive-routes.ts). Việc riêng tư người xem không được thấy chỉ hiện "Việc riêng tư".
// Người giao việc chỉ nhận MỨC TẢI của người nhận (`muc-tai`), không nhận danh sách việc. Tài khoản ngoài bị chặn.
// Đăng ký trước WorkTasksController (`cong-viec/khoi-luong` trước `cong-viec/:id`).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, type AccessFacts } from './work-access.js';
import { addCalendarDays, parseDue, vnDate, type WorkCalendar } from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import {
  approvedLeaves, assignWarning, KHOI_LUONG_VIEC_SETTING_KEY, khoiLuongViecConfig, NO_THRESHOLD_NOTE, PRIVATE_TASK_TITLE, remainingMinutes, taskContributions, toWorkloadTask,
  WORKLOAD_PURPOSE_NOTE, workloadCalendar, workloadOf, workloadRows, type KhoiLuongViecConfig, type LeaveSpan, type WorkloadTask, type WorkloadTaskRow, WORKLOAD_TASK_SELECT,
} from './workload.js';

const zOptInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();
const ConfigInput = z
  .object({
    nguongTaiPhanVan: zOptInt(1, 100_000),
    nguongSoViecMo: zOptInt(1, 10_000),
    phutMacDinh: zOptInt(1, 100_000),
    soTuanXem: z.number().int().min(1).max(12),
    soNgayNghiNhacChuyenGiao: z.number().int().min(1).max(60),
    phutLamMoiNgay: z.number().int().min(60).max(1440),
  })
  .strict();
const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
const RangeQuery = z.object({ tuNgay: zDay.optional(), soTuan: z.coerce.number().int().min(1).max(12).optional() });
const ListQuery = RangeQuery.extend({
  nguoiId: z.array(zUuid).max(200).optional(),
  donViId: zUuid.optional(),
  duAnId: zUuid.optional(),
});
const LevelQuery = z.object({
  nguoiId: zUuid,
  han: z.string().min(1, 'Phải có hạn của việc.'),
  ngayBatDau: zDay.optional(),
  gioUocTinhPhut: z.coerce.number().int().min(1).max(1_000_000).optional(),
});

interface Range {
  fromDay: string;
  toDay: string;
  today: string;
}

@Controller()
export class WorkloadController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh/khoi-luong-viec')
  async getConfig(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return khoiLuongViecConfig(this.prisma);
  }

  @Put('cau-hinh/khoi-luong-viec')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'KHOI_LUONG_VIEC_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình khối lượng việc (cần quyền KHOI_LUONG_VIEC_CAU_HINH).');
    const before = await khoiLuongViecConfig(this.prisma);
    const value = parseInput(ConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: KHOI_LUONG_VIEC_SETTING_KEY }, create: { key: KHOI_LUONG_VIEC_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: KHOI_LUONG_VIEC_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  /** Khối lượng việc của chính mình (không ghi nhật ký truy cập). */
  @Get('cong-viec/khoi-luong/cua-toi')
  async mine(@CurrentUser() me: UserContext, @Query('tuNgay') tuNgay?: string, @Query('soTuan') soTuan?: string) {
    this.denyExternal(me);
    const config = await khoiLuongViecConfig(this.prisma);
    const range = this.range(parseInput(RangeQuery, { tuNgay: tuNgay || undefined, soTuan: soTuan || undefined }), config);
    return this.personDetail(me, me.userId, range, config, null);
  }

  /**
   * Mức tải của người nhận cho người giao (hộp thoại Giao việc): chỉ mức (bình thường / gần ngưỡng / quá tải) và ngày vượt ngưỡng
   * nếu giao thêm việc này — không có danh sách việc của người nhận.
   */
  @Get('cong-viec/khoi-luong/muc-tai')
  async level(@CurrentUser() me: UserContext, @Query() query: Record<string, string | undefined>) {
    this.denyExternal(me);
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
    const input = parseInput(LevelQuery, { nguoiId: query.nguoiId, han: query.han, ngayBatDau: query.ngayBatDau || undefined, gioUocTinhPhut: query.gioUocTinhPhut || undefined });
    const due = parseDue(input.han);
    if (!due) throw new BadRequestException('Hạn phải có dạng YYYY-MM-DD hoặc ngày giờ đầy đủ.');
    const config = await khoiLuongViecConfig(this.prisma);
    const coNguong = config.nguongTaiPhanVan !== null || config.nguongSoViecMo !== null;
    const warning = await taskAssignWarning(this.prisma, input.nguoiId, { estimatedMinutes: input.gioUocTinhPhut ?? null, startDay: input.ngayBatDau ?? null, dueAt: due.at });
    if (warning) return { coNguong, mucTai: 'QUA_TAI' as const, ngayQuaTai: warning.ngayQuaTai };
    // Không quá tải: vẫn báo "gần ngưỡng" khi có, tính trong khoảng mặc định từ hôm nay.
    const range = this.range({}, config);
    const loads = await this.loads([input.nguoiId], range, config);
    return { coNguong, mucTai: loads.get(input.nguoiId)!.load.mucTai, ngayQuaTai: [] };
  }

  /** Lưới người × ngày cho các người được chọn (theo danh sách, đơn vị hoặc dự án), lọc theo quyền xem. Ghi nhật ký HO_SO_NHAN_SU. */
  @Get('cong-viec/khoi-luong')
  async list(@CurrentUser() me: UserContext, @Query() query: Record<string, string | string[] | undefined>) {
    this.denyExternal(me);
    const ids = query.nguoiId === undefined ? undefined : (Array.isArray(query.nguoiId) ? query.nguoiId : query.nguoiId.split(',')).map((s) => s.trim()).filter(Boolean);
    const input = parseInput(ListQuery, { nguoiId: ids, donViId: query.donViId || undefined, duAnId: query.duAnId || undefined, tuNgay: query.tuNgay || undefined, soTuan: query.soTuan || undefined });
    const config = await khoiLuongViecConfig(this.prisma);
    const range = this.range(input, config);
    const facts = await accessFacts(this.prisma, me);
    let candidates: string[];
    let explicit = false;
    if (input.nguoiId?.length) {
      candidates = [...new Set(input.nguoiId)];
      explicit = true;
    } else if (input.donViId) {
      const employees = await this.prisma.employee.findMany({ where: { orgUnitId: { in: await this.unitTree(input.donViId) }, userId: { not: null } }, select: { userId: true } });
      candidates = employees.map((e) => e.userId!);
    } else if (input.duAnId) {
      const roles = await this.prisma.roleAssignment.findMany({ where: { projectId: input.duAnId }, select: { userId: true } });
      candidates = roles.map((r) => r.userId);
    } else {
      // Mặc định: chính mình và cấp dưới.
      candidates = [me.userId, ...facts.managedUserIds];
    }
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(candidates)] }, active: true, external: false }, select: { id: true, fullName: true } });
    if (explicit && users.length !== candidates.length) throw new NotFoundException('Không tìm thấy người dùng.');
    const allowed = await this.viewable(me, facts, users.map((u) => u.id));
    if (explicit && allowed.size !== users.length) throw new ForbiddenException('Bạn không được xem khối lượng việc của người này.');
    const shown = users.filter((u) => allowed.has(u.id)).sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi'));
    const loads = await this.loads(shown.map((u) => u.id), range, config);
    return {
      tuNgay: range.fromDay,
      denNgay: range.toDay,
      ...this.notes(config),
      nguoi: shown.map((u) => ({ nguoiId: u.id, hoTen: u.fullName, ...loads.get(u.id)!.load })),
    };
  }

  /** Một người: tải từng ngày và danh sách việc góp tải. Ghi nhật ký HO_SO_NHAN_SU. */
  @Get('cong-viec/khoi-luong/nguoi/:userId')
  async person(@CurrentUser() me: UserContext, @Param('userId') userId: string, @Query('tuNgay') tuNgay?: string, @Query('soTuan') soTuan?: string) {
    this.denyExternal(me);
    if (!zUuid.safeParse(userId).success) throw new NotFoundException('Không tìm thấy người dùng.');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, external: true } });
    if (!user || user.external) throw new NotFoundException('Không tìm thấy người dùng.');
    const facts = await accessFacts(this.prisma, me);
    if (!(await this.viewable(me, facts, [userId])).has(userId)) throw new ForbiddenException('Bạn không được xem khối lượng việc của người này.');
    const config = await khoiLuongViecConfig(this.prisma);
    const range = this.range(parseInput(RangeQuery, { tuNgay: tuNgay || undefined, soTuan: soTuan || undefined }), config);
    return this.personDetail(me, userId, range, config, facts);
  }

  // ---------------------------------------------------------------- Bên trong

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private notes(config: KhoiLuongViecConfig) {
    const coNguong = config.nguongTaiPhanVan !== null || config.nguongSoViecMo !== null;
    return {
      coNguong,
      nguongTaiPhanVan: config.nguongTaiPhanVan,
      nguongSoViecMo: config.nguongSoViecMo,
      phutLamMoiNgay: config.phutLamMoiNgay,
      ghiChu: [WORKLOAD_PURPOSE_NOTE, ...(coNguong ? [] : [NO_THRESHOLD_NOTE])],
    };
  }

  private range(input: { tuNgay?: string; soTuan?: number }, config: KhoiLuongViecConfig): Range {
    const today = vnDate(new Date());
    const fromDay = input.tuNgay ?? today;
    if (Number.isNaN(Date.parse(`${fromDay}T00:00:00.000Z`))) throw new BadRequestException('Ngày bắt đầu xem không hợp lệ.');
    const weeks = input.soTuan ?? config.soTuanXem;
    return { fromDay, toDay: addCalendarDays(fromDay, weeks * 7 - 1), today };
  }

  private async calendar(): Promise<WorkCalendar> {
    return workloadCalendar(this.prisma, await giaoViecConfig(this.prisma));
  }

  /** Người nào trong danh sách người xem được xem khối lượng việc. */
  private async viewable(me: UserContext, facts: AccessFacts, userIds: readonly string[]): Promise<Set<string>> {
    if (facts.companyWide) return new Set(userIds);
    const out = new Set<string>();
    const rest: string[] = [];
    for (const id of userIds) {
      if (id === me.userId || facts.managedUserIds.includes(id)) out.add(id);
      else rest.push(id);
    }
    if (rest.length && facts.unitIds.length) {
      const employees = await this.prisma.employee.findMany({ where: { userId: { in: rest }, orgUnitId: { in: [...facts.unitIds] } }, select: { userId: true } });
      for (const e of employees) if (e.userId) out.add(e.userId);
    }
    return out;
  }

  private async unitTree(rootId: string): Promise<string[]> {
    const units = await this.prisma.orgUnit.findMany({ select: { id: true, parentId: true } });
    const out = new Set<string>([rootId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const u of units) if (u.parentId && out.has(u.parentId) && !out.has(u.id)) {
        out.add(u.id);
        grew = true;
      }
    }
    return [...out];
  }

  private async loads(userIds: readonly string[], range: Range, config: KhoiLuongViecConfig) {
    const calendar = await this.calendar();
    const [rows, leaves] = await Promise.all([workloadRows(this.prisma, userIds), approvedLeaves(this.prisma, userIds)]);
    const out = new Map<string, { rows: WorkloadTaskRow[]; leaves: LeaveSpan[]; load: ReturnType<typeof workloadOf>; calendar: WorkCalendar }>();
    for (const id of userIds) {
      const own = rows.filter((r) => r.assigneeId === id);
      const personLeaves = leaves.get(id) ?? [];
      const load = workloadOf({ tasks: own.map((r) => toWorkloadTask(r, calendar, range.today)), fromDay: range.fromDay, toDay: range.toDay, today: range.today, calendar, leaves: personLeaves, config });
      out.set(id, { rows: own, leaves: personLeaves, load, calendar });
    }
    return out;
  }

  private async personDetail(me: UserContext, userId: string, range: Range, config: KhoiLuongViecConfig, facts: AccessFacts | null) {
    const { rows, leaves, load, calendar } = (await this.loads([userId], range, config)).get(userId)!;
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { fullName: true } });
    const tasks = rows.map((r) => toWorkloadTask(r, calendar, range.today));
    const contributions = taskContributions({ tasks, today: range.today, calendar, leaves, config });
    const viewerFacts = facts ?? (await accessFacts(this.prisma, me));
    const viec = rows.map((r, i) => {
      const task = tasks[i]!;
      const days = contributions.get(r.id);
      const inRange = days ? [...days].filter(([day]) => day >= range.fromDay && day <= range.toDay).reduce((sum, [, m]) => sum + m, 0) : 0;
      const estimate = task.estimatedMinutes ?? config.phutMacDinh;
      const visible = canSeeTask({ assignerId: r.assignerId, assigneeId: r.assigneeId, reviewerId: r.reviewerId, projectId: r.projectId, orgUnitId: r.orgUnitId, private: r.private, memberUserIds: r.members.map((m) => m.userId) }, me, viewerFacts);
      const common = {
        trangThai: r.status,
        han: task.dueDay,
        gioUocTinhPhut: visible ? r.estimatedMinutes : null,
        phanTramHieuLucPhanVan: visible ? task.effectiveBp : null,
        phutConLai: estimate === null || r.status === 'CHO_DUYET_KET_QUA' || r.status === 'TAM_DUNG' ? null : remainingMinutes(estimate, task.effectiveBp),
        phutTrongKhoang: inRange,
        chuaCoGio: r.estimatedMinutes === null,
      };
      return visible
        ? { id: r.id, so: r.number, tieuDe: r.title, duAnId: r.projectId, riengTu: r.private, ...common }
        : { id: null, so: null, tieuDe: PRIVATE_TASK_TITLE, duAnId: null, riengTu: true, ...common };
    });
    return { nguoiId: userId, hoTen: user.fullName, tuNgay: range.fromDay, denNgay: range.toDay, ...this.notes(config), ...load, viec };
  }
}

/**
 * Cảnh báo quá tải khi giao một việc cho `assigneeId` (tạo việc, chuyển người; M30-6, M30-9 dùng lại). `excludeTaskId`: việc đang
 * chuyển (không tính hai lần). Trả null khi không vượt ngưỡng hoặc hai ngưỡng đều trống.
 */
export async function taskAssignWarning(
  prisma: PrismaService,
  assigneeId: string,
  task: { existingTaskId: string } | { estimatedMinutes: number | null; startDay: string | null; dueAt: Date },
) {
  const config = await khoiLuongViecConfig(prisma);
  if (config.nguongTaiPhanVan === null && config.nguongSoViecMo === null) return null;
  const calendar = await workloadCalendar(prisma, await giaoViecConfig(prisma));
  const today = vnDate(new Date());
  const [rows, leaves] = await Promise.all([workloadRows(prisma, [assigneeId]), approvedLeaves(prisma, [assigneeId])]);
  const existing = rows.map((r) => toWorkloadTask(r, calendar, today));
  let added: WorkloadTask;
  if ('existingTaskId' in task) {
    // Việc đang chuyển: giữ giờ ước tính và % hiệu lực hiện có, tính như việc đã nhận của người mới.
    const row = await prisma.workTask.findUniqueOrThrow({ where: { id: task.existingTaskId }, select: WORKLOAD_TASK_SELECT });
    added = { ...toWorkloadTask(row, calendar, today), status: 'DA_NHAN' };
  } else {
    added = { id: 'viec-moi', status: 'DA_NHAN', estimatedMinutes: task.estimatedMinutes, effectiveBp: 0, startDay: task.startDay, dueDay: vnDate(task.dueAt) };
  }
  return assignWarning(existing, added, { today, calendar, leaves: leaves.get(assigneeId) ?? [], config });
}

export const OVERLOAD_MESSAGE = 'Người nhận đang quá tải trong khoảng ngày của việc này. Nếu vẫn giao, hãy gửi lại kèm xác nhận (xacNhanQuaTai: true).';
export const OVERLOAD_EVENT_NOTE = 'Giao khi người nhận quá tải.';
