// M22-2 (docs/55 mục 3.1, 4.2, 4.4, 4.8, 5; kiểm thử M22 số 3, 4): API dự báo, xu hướng dự báo theo tuần, bản tin sáng.
// - Xem dự báo: DIEU_HANH_XEM (và trung tâm điều hành đang bật). Dự báo chi phí chỉ với CHI_PHI_XEM của dự án đó — không có quyền thì
//   `chiPhi: null`. Có số tiền thì ghi nhật ký truy cập M8-2. Tài khoản ngoài: lớp chặn M8-2 chặn mọi đường dẫn này.
// - Chụp dự báo bằng tay (ngoài lịch thứ Hai): AI_QUAN_TRI. Gửi bản tin cho mọi người: quản trị (NGUOI_DUNG_QUAN_LY), như gửi nhắc M7-2.
// - Bản tin sáng của chính mình: bật/tắt nhận (cần DIEU_HANH_XEM để bật), xem, đánh dấu đã đọc, tạo ngay bản hôm nay.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { troLyAiConfig } from './attention.js';
import { COST_FORECAST_RULE, FORECAST_LABEL, SCHEDULE_FORECAST_RULE } from './forecast.js';
import { UNIT_COST_WINDOW_DAYS } from './forecast-queries.js';
import { DailyBriefService, ForecastService } from './forecast.service.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const DateInput = z.object({ ngay: zDate.optional() }).strict();
const SnapshotInput = z.object({ ngay: zDate.optional(), duAnId: zUuid.optional() }).strict();
const SubscriptionInput = z.object({ nhan: z.boolean() }).strict();

@Controller()
export class ForecastController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly forecasts: ForecastService,
    private readonly briefs: DailyBriefService,
    private readonly accessLog: AccessLogService,
  ) {}

  private async requireOpen(me: UserContext) {
    if (!canAnywhere(me, 'DIEU_HANH_XEM')) throw new ForbiddenException('Bạn không có quyền xem dự báo của trung tâm điều hành (cần quyền DIEU_HANH_XEM).');
    const config = await troLyAiConfig(this.prisma);
    if (!config.batDieuHanh) throw new ForbiddenException('Trung tâm điều hành đang tắt trong cấu hình.');
    return config;
  }

  /** Dự báo tiến độ và chi phí tại ngày xem (mặc định hôm nay) của các dự án người xem có DIEU_HANH_XEM. */
  @Get('dieu-hanh/du-bao')
  async forecast(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('ngay') ngay?: string) {
    const config = await this.requireOpen(me);
    if (duAnId !== undefined) {
      parseInput(zUuid, duAnId);
      if (!can(me, 'DIEU_HANH_XEM', duAnId)) throw new NotFoundException('Không tìm thấy dự án trong phạm vi điều hành của bạn.');
    }
    const at = ngay ? parseInput(zDate, ngay) : today();
    const duAn = await this.forecasts.forViewer(me, at, duAnId);
    const withMoney = duAn.filter((d) => d.chiPhi && d.chiPhi.o.length);
    if (withMoney.length) {
      await this.accessLog.record({
        kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'DON_GIA', projectId: duAnId ?? null, method: 'GET', path: 'dieu-hanh/du-bao',
        detail: { duAn: withMoney.map((d) => d.duAnId), soO: withMoney.reduce((s, d) => s + d.chiPhi!.o.length, 0) },
      });
    }
    const rows = duAn.flatMap((d) => d.tienDo);
    const cells = duAn.flatMap((d) => d.chiPhi?.o ?? []);
    return {
      ngay: iso(at),
      nhan: FORECAST_LABEL,
      quyTac: { tienDo: SCHEDULE_FORECAST_RULE, chiPhi: COST_FORECAST_RULE, soNgayDonGia: UNIT_COST_WINDOW_DAYS },
      nguong: config.nguongDuBao,
      tongHop: {
        mocNguyCoTre: rows.filter((r) => r.loai === 'MOC_HOP_DONG' && r.muc === 'DO').length,
        tienDoDo: rows.filter((r) => r.loai === 'CONG_VIEC' && r.muc === 'DO').length,
        tienDoVang: rows.filter((r) => r.loai === 'CONG_VIEC' && r.muc === 'VANG').length,
        chiPhiDo: duAn.some((d) => d.chiPhi) ? cells.filter((c) => c.muc === 'DO').length : null,
        chiPhiVang: duAn.some((d) => d.chiPhi) ? cells.filter((c) => c.muc === 'VANG').length : null,
      },
      duAn,
    };
  }

  /** Dự báo đã chụp các tuần gần nhất (mặc định 8 tuần) — đường xu hướng của màn hình Điều hành. */
  @Get('dieu-hanh/du-bao/xu-huong')
  async trend(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('soTuan') soTuan?: string, @Query('ngay') ngay?: string) {
    await this.requireOpen(me);
    if (duAnId !== undefined) parseInput(zUuid, duAnId);
    const weeks = soTuan === undefined ? 8 : parseInput(z.coerce.number().int().min(1, 'Số tuần từ 1.').max(52, 'Số tuần không quá 52.'), soTuan);
    const at = ngay ? parseInput(zDate, ngay) : today();
    return { ngay: iso(at), soTuan: weeks, chup: await this.forecasts.trend(me, at, weeks, duAnId) };
  }

  /** Chụp dự báo ngay (ngoài lịch thứ Hai) — quản trị AI. Ghi vào ngày thứ Hai của tuần chứa ngày gửi; gửi `duAnId` thì chỉ chụp dự án đó. */
  @Post('dieu-hanh/du-bao/chup')
  async snapshot(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const { ngay, duAnId } = parseInput(SnapshotInput, body ?? {});
    return this.forecasts.snapshot(ngay ?? today(), duAnId);
  }

  // ---------------------------------------------------------------- Bản tin sáng

  @Get('ban-tin-sang/cai-dat')
  async getSubscription(@CurrentUser() me: UserContext) {
    const row = await this.prisma.dailyBriefSubscription.findUnique({ where: { userId: me.userId } });
    const config = await troLyAiConfig(this.prisma);
    return { nhan: row?.enabled ?? false, duocNhan: canAnywhere(me, 'DIEU_HANH_XEM'), gioBanTinSang: config.gioBanTinSang };
  }

  @Put('ban-tin-sang/cai-dat')
  async setSubscription(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const { nhan } = parseInput(SubscriptionInput, body);
    if (nhan && !canAnywhere(me, 'DIEU_HANH_XEM')) throw new ForbiddenException('Chỉ người có quyền DIEU_HANH_XEM mới nhận được bản tin sáng.');
    await this.prisma.dailyBriefSubscription.upsert({ where: { userId: me.userId }, create: { userId: me.userId, enabled: nhan }, update: { enabled: nhan } });
    return { nhan };
  }

  /** Bản tin sáng của mình (14 bản gần nhất). Có số tiền thì ghi nhật ký truy cập. */
  @Get('ban-tin-sang')
  async list(@CurrentUser() me: UserContext) {
    const rows = await this.prisma.dailyBrief.findMany({ where: { userId: me.userId }, orderBy: { briefDate: 'desc' }, take: 14 });
    const money = rows.some((r) => /"(soTien|daThu|chiPhiGhiSo)":"/.test(JSON.stringify(r.content)));
    if (money) await this.accessLog.record({ kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'CONG_NO', projectId: null, method: 'GET', path: 'ban-tin-sang', detail: { soBanTin: rows.length } });
    return { banTin: rows.map((r) => ({ id: r.id, ngay: iso(r.briefDate), noiDung: r.content, taoLuc: r.createdAt, daDocLuc: r.readAt })) };
  }

  /** Tạo ngay bản tin hôm nay của mình (nếu chưa có) — cần DIEU_HANH_XEM. */
  @Post('ban-tin-sang/tao')
  async createMine(@CurrentUser() me: UserContext, @Body() body: unknown) {
    await this.requireOpen(me);
    const { ngay } = parseInput(DateInput, body ?? {});
    const { brief, moi } = await this.briefs.createFor(me, ngay ?? today());
    return { id: brief.id, ngay: iso(brief.briefDate), moi, noiDung: brief.content };
  }

  @Post('ban-tin-sang/:id/da-doc')
  async read(@CurrentUser() me: UserContext, @Param('id') id: string) {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy bản tin.');
    const changed = await this.prisma.dailyBrief.updateMany({ where: { id, userId: me.userId, readAt: null }, data: { readAt: new Date() } });
    if (!changed.count && !(await this.prisma.dailyBrief.findFirst({ where: { id, userId: me.userId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy bản tin.');
    return { id };
  }

  /** Tạo bản tin cho mọi người đang bật nhận (quản trị; để gọi theo lịch). Chạy lại trong ngày không gửi trùng. */
  @Post('ban-tin-sang/gui-tat-ca')
  async runAll(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị cho gửi bản tin sáng cho mọi người được.');
    const { ngay } = parseInput(DateInput, body ?? {});
    if (ngay && ngay.getTime() > today().getTime() + 86_400_000) throw new BadRequestException('Không tạo bản tin cho ngày quá xa trong tương lai.');
    return this.briefs.runAll(ngay ?? today());
  }
}
