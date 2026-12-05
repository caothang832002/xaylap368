// M30-11 (docs/63 mục 3.5, 4.7, 4.8, 5; PL-17, PL-45 — CHUA-DOI-CHIEU): API lịch và đường dẫn lịch riêng.
// - GET /lich: lịch cá nhân, đơn vị, dự án (gộp khi xem, không lưu bảng).
// - /lich/duong-dan: tạo (mã hiện một lần), xem trạng thái, tự thu hồi; quản trị (LICH_CAU_HINH) xem và thu hồi của người khác (ghi nhật ký).
// - GET /lich/ics/<mã>.ics: không qua đăng nhập, chỉ đọc; mọi lý do không hợp lệ đều 404 như nhau; quá 60 lần/giờ → 429.
// - /lich/cau-hinh: đồng bộ ra ngoài mặc định TẮT; chỉ LICH_CAU_HINH bật được.
// Tài khoản ngoài bị chặn mọi đường dẫn ở đây (trừ /lich/ics vốn không qua đăng nhập và chỉ phục vụ tài khoản nội bộ).
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Header, HttpCode, HttpException, NotFoundException, Param, Post, Put, Query,
} from '@nestjs/common';
import { z } from 'zod';
import { can, visibleProjects, type UserContext } from '../access/user-context.js';
import { CurrentUser, Public } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LICH_EXTERNAL_NOTE, LICH_SETTING_KEY, lichConfig, lichConfigFrom } from './calendar-config.js';
import { CalendarAccessError, calendarFor, calendarUnits, MAX_RANGE_DAYS, type CalendarScope } from './calendar.js';
import { feedPath, hashFeedSecret, newFeedSecret, readFeed, revokeUserFeeds } from './calendar-feed.js';
import { endOfVnDay, startOfVnDay } from './work-calendar.js';

const DAY_MS = 86_400_000;
export const FEED_NOT_FOUND = 'Không tìm thấy lịch.';
export const FEED_TOO_MANY = 'Đọc lịch quá nhiều lần trong một giờ. Hãy thử lại sau.';

const flag = z.enum(['0', '1']).optional();
const ViewQuery = z.object({
  phamVi: z.enum(['CA_NHAN', 'DON_VI', 'DU_AN']).optional(),
  ma: zUuid.optional(),
  tu: zDate,
  den: zDate,
  hop: flag,
  hanViec: flag,
  nghi: flag,
  ngayLe: flag,
  viecToiGiao: flag,
  mocHopDong: flag,
});

const ConfigInput = z.object({
  dongBoRaNgoai: z.boolean(),
  ngayTruoc: z.number().int().min(0).max(366),
  ngaySau: z.number().int().min(1).max(731),
  thanhVienXemLichDonVi: z.boolean(),
}).strict();

const CreateFeedInput = z.object({
  hop: z.boolean().optional(),
  hanViec: z.boolean().optional(),
  nghi: z.boolean().optional(),
  cheDo: z.enum(['DAY_DU', 'CHI_BAN']).optional(),
}).strict();

interface FeedRow {
  id: string;
  userId: string;
  includeMeetings: boolean;
  includeTasks: boolean;
  includeLeave: boolean;
  detail: string;
  createdAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  lastReadAt: Date | null;
  readCount: number;
}

/** Không bao giờ trả mã băm hay mã gốc. */
function presentFeed(row: FeedRow) {
  return {
    id: row.id,
    nguoiDungId: row.userId,
    hop: row.includeMeetings,
    hanViec: row.includeTasks,
    nghi: row.includeLeave,
    cheDo: row.detail,
    taoLuc: row.createdAt.toISOString(),
    thuHoiLuc: row.revokedAt?.toISOString() ?? null,
    lyDoThuHoi: row.revokedReason,
    docGanNhat: row.lastReadAt?.toISOString() ?? null,
    soLanDoc: row.readCount,
  };
}

@Controller('lich')
export class CalendarController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh')
  async readConfig(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    return { ...(await lichConfig(this.prisma)), nhac: LICH_EXTERNAL_NOTE };
  }

  @Put('cau-hinh')
  async writeConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'LICH_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình lịch.');
    const value = lichConfigFrom(parseInput(ConfigInput, body));
    const before = await lichConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: LICH_SETTING_KEY }, create: { key: LICH_SETTING_KEY, value: value as object }, update: { value: value as object } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: LICH_SETTING_KEY, action: 'CAU_HINH', projectId: null, userId: me.userId, before, after: value });
    });
    return { ...value, nhac: LICH_EXTERNAL_NOTE };
  }

  /** Đơn vị và dự án người xem được chọn trên màn hình lịch. */
  @Get('pham-vi')
  async scopes(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const config = await lichConfig(this.prisma);
    const projects = visibleProjects(me);
    const projectRows = await this.prisma.project.findMany({
      where: projects === 'ALL' ? {} : { id: { in: [...projects] } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 500,
    });
    return { donVi: await calendarUnits(this.prisma, me, config), duAn: projectRows.map((row) => ({ id: row.id, ten: row.name })) };
  }

  @Get()
  async view(@CurrentUser() me: UserContext, @Query() query: unknown) {
    this.denyExternal(me);
    const input = parseInput(ViewQuery, query);
    if (input.den.getTime() < input.tu.getTime()) throw new BadRequestException('Ngày cuối phải không trước ngày đầu.');
    if ((input.den.getTime() - input.tu.getTime()) / DAY_MS > MAX_RANGE_DAYS) throw new BadRequestException(`Mỗi lần xem tối đa ${MAX_RANGE_DAYS} ngày.`);
    const iso = (date: Date) => date.toISOString().slice(0, 10);
    const range = { from: startOfVnDay(iso(input.tu)), to: endOfVnDay(iso(input.den)) };
    const kind: CalendarScope = input.phamVi ?? 'CA_NHAN';
    const on = (value: '0' | '1' | undefined, fallback: boolean) => (value === undefined ? fallback : value === '1');
    const config = await lichConfig(this.prisma);
    try {
      const items = await calendarFor(this.prisma, me, {
        kind,
        id: input.ma ?? null,
        personal: { hop: on(input.hop, true), hanViec: on(input.hanViec, true), nghi: on(input.nghi, true), ngayLe: on(input.ngayLe, true), viecToiGiao: on(input.viecToiGiao, false) },
        milestones: on(input.mocHopDong, false),
      }, range, config);
      return { phamVi: kind, ma: kind === 'CA_NHAN' ? me.userId : input.ma ?? null, tu: iso(input.tu), den: iso(input.den), muc: items };
    } catch (error) {
      if (error instanceof CalendarAccessError) throw new ForbiddenException(error.message);
      throw error;
    }
  }

  /** Đường dẫn của tôi: chỉ trạng thái, không có mã. */
  @Get('duong-dan')
  async myFeed(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const config = await lichConfig(this.prisma);
    const row = await this.prisma.calendarFeedToken.findFirst({ where: { userId: me.userId, revokedAt: null } });
    return { batDongBo: config.dongBoRaNgoai, nhac: LICH_EXTERNAL_NOTE, duongDan: row ? presentFeed(row) : null };
  }

  /** Tạo đường dẫn mới (thu hồi cái cũ). Mã bí mật chỉ trả một lần ở đây. */
  @Post('duong-dan')
  async createFeed(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    const input = parseInput(CreateFeedInput, body ?? {});
    const config = await lichConfig(this.prisma);
    if (!config.dongBoRaNgoai) throw new ConflictException('Công ty chưa bật đồng bộ lịch ra lịch ngoài.');
    const secret = newFeedSecret();
    const row = await this.prisma.$transaction(async (tx) => {
      await revokeUserFeeds(tx, me.userId, 'TAO_MOI');
      const created = await tx.calendarFeedToken.create({
        data: {
          userId: me.userId,
          tokenHash: hashFeedSecret(secret),
          includeMeetings: input.hop ?? true,
          includeTasks: input.hanViec ?? true,
          includeLeave: input.nghi ?? true,
          detail: input.cheDo ?? 'DAY_DU',
        },
      });
      await writeAudit(tx, { entityType: 'CalendarFeedToken', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: presentFeed(created) });
      return created;
    });
    return {
      ...presentFeed(row),
      maBiMat: secret,
      duongDan: feedPath(secret),
      nhac: 'Mã này chỉ hiện một lần. Mất thì tạo lại (đường dẫn cũ bị thu hồi). Dán vào Google Calendar: "Thêm lịch từ URL"; Outlook: "Đăng ký lịch từ web".',
    };
  }

  @Post('duong-dan/thu-hoi')
  @HttpCode(200)
  async revokeMine(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    const rows = await this.prisma.calendarFeedToken.findMany({ where: { userId: me.userId, revokedAt: null }, select: { id: true } });
    await this.prisma.$transaction(async (tx) => {
      await revokeUserFeeds(tx, me.userId, 'TU_THU_HOI');
      for (const row of rows) await writeAudit(tx, { entityType: 'CalendarFeedToken', entityId: row.id, action: 'THU_HOI', projectId: null, userId: me.userId, after: { lyDo: 'TU_THU_HOI' } });
    });
    return { daThuHoi: rows.length };
  }

  /** Quản trị: mọi đường dẫn còn hiệu lực (không có mã). */
  @Get('duong-dan/tat-ca')
  async allFeeds(@CurrentUser() me: UserContext) {
    this.requireAdmin(me);
    const rows = await this.prisma.calendarFeedToken.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' }, take: 1000 });
    const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((row) => row.userId) } }, select: { id: true, fullName: true } });
    const names = new Map(users.map((row) => [row.id, row.fullName]));
    return rows.map((row) => ({ ...presentFeed(row), hoTen: names.get(row.userId) ?? '' }));
  }

  /** Quản trị thu hồi đường dẫn của người khác (ghi nhật ký). */
  @Post('duong-dan/:id/thu-hoi')
  @HttpCode(200)
  async revokeOther(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireAdmin(me);
    const row = await this.prisma.calendarFeedToken.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row) throw new NotFoundException('Không tìm thấy đường dẫn lịch.');
    if (row.revokedAt) return presentFeed(row);
    const saved = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.calendarFeedToken.update({ where: { id: row.id }, data: { revokedAt: new Date(), revokedReason: 'QUAN_TRI' } });
      await writeAudit(tx, { entityType: 'CalendarFeedToken', entityId: row.id, action: 'THU_HOI', projectId: null, userId: me.userId, before: presentFeed(row), after: presentFeed(updated) });
      return updated;
    });
    return presentFeed(saved);
  }

  /** Không cần đăng nhập. Mọi lý do không hợp lệ đều trả cùng một 404. */
  @Public()
  @Get('ics/:file')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async feed(@Param('file') file: string) {
    const result = await readFeed(this.prisma, String(file ?? ''));
    if (result.kind === 'NOT_FOUND') throw new NotFoundException(FEED_NOT_FOUND);
    if (result.kind === 'TOO_MANY') throw new HttpException(FEED_TOO_MANY, 429);
    return result.body;
  }

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireAdmin(me: UserContext): void {
    this.denyExternal(me);
    if (!can(me, 'LICH_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền quản trị đường dẫn lịch.');
  }
}
