// M22-2 (docs/55 mục 3.1, 4.2, 4.4, 4.8): dự báo theo người xem, chụp dự báo hằng tuần, bản tin sáng.
// - Dự báo tiến độ: ai có DIEU_HANH_XEM ở dự án thì thấy (tiến độ không có số tiền). Dự báo chi phí: CHỈ người có CHI_PHI_XEM ở dự
//   án đó; phần thầu phụ theo XEM_DON_GIA_GIAO_THAU (như báo cáo M12). Người không có quyền nhận `chiPhi: null` — không có số.
// - Chụp hằng tuần: mỗi thứ Hai (giờ Việt Nam) một lần cho mọi dự án có bản tiến độ đang dùng hoặc dự toán đã duyệt; chụp bằng quyền
//   hệ thống, ô chi phí có phần thầu phụ được đánh dấu để che khi đọc lại. Chụp lại trong cùng ngày thì ghi đè (một ngày một bản).
// - Bản tin sáng: người có DIEU_HANH_XEM BẬT nhận (mặc định không nhận) có một bản mỗi sáng sau giờ cấu hình `troLyAi.gioBanTinSang`:
//   10 việc cần xử lý đầu bảng, dự báo đổi mức so với tuần trước (từ hai bản chụp gần nhất), số liệu hôm qua (nhật ký đã xác nhận, đã
//   thu theo DONG_TIEN_XEM, chi phí ghi sổ theo CHI_PHI_XEM). Nội dung sinh bằng mẫu, không dùng mô hình ngôn ngữ. Gửi trong ứng dụng
//   qua lớp gửi nhắc M7-2 (bảng ReminderNotification + các kênh Notifier); một người một ngày một bản, chạy lại không gửi trùng.
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { can, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { loadUserContext } from '../auth/auth.guard.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { NOTIFIERS, type Notifier, type ReminderMessage } from '../reminders/notifier.js';
import { ReminderCenterService } from '../reminders/reminder-center.service.js';
import { attentionItemsFor } from './attention-queries.js';
import { KIND_LABELS, rankAttentionItems, troLyAiConfig } from './attention.js';
import { mondayOf } from './forecast.js';
import { costForecast, scheduleForecast, type CostForecastRow, type ScheduleForecastRow } from './forecast-queries.js';

const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const vn = (d: Date) => iso(d).split('-').reverse().join('/');
export const BRIEF_KIND = 'BAN_TIN_SANG';
export const BRIEF_ITEM_COUNT = 10;
const LEVEL_TEXT: Record<string, string> = { DO: 'đỏ', VANG: 'vàng', '': 'không cảnh báo' };

export interface ProjectForecast {
  duAnId: string;
  tenDuAn: string;
  tienDo: ScheduleForecastRow[];
  chiPhi: { coDuToan: boolean; o: CostForecastRow[] } | null;
  chiPhiKhongDuocXem: boolean;
}

@Injectable()
export class ForecastService {
  constructor(private readonly prisma: PrismaService) {}

  /** Dự án có số liệu để dự báo (bản tiến độ đang dùng hoặc dự toán đã duyệt) trong tập được phép. */
  async projectsWithData(scoped: ScopedPrisma, allowed: (projectId: string) => boolean, duAnId?: string): Promise<{ id: string; name: string }[]> {
    const [schedules, budgets] = await Promise.all([
      scoped.schedule.findMany({ where: { status: 'DANG_DUNG', ...(duAnId ? { projectId: duAnId } : {}) }, select: { projectId: true }, distinct: ['projectId'] }),
      scoped.costBudget.findMany({ where: { status: 'DA_DUYET', ...(duAnId ? { projectId: duAnId } : {}) }, select: { projectId: true }, distinct: ['projectId'] }),
    ]);
    const ids = [...new Set([...schedules, ...budgets].map((r) => r.projectId))].filter(allowed);
    if (!ids.length) return [];
    return scoped.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  /** Dự báo của các dự án người xem có DIEU_HANH_XEM (lọc một dự án khi có `duAnId`). */
  async forViewer(me: UserContext, at: Date, duAnId?: string): Promise<ProjectForecast[]> {
    const config = await troLyAiConfig(this.prisma);
    const scoped = this.prisma.forUser(me);
    const allowed = projectsWith(me, 'DIEU_HANH_XEM');
    const projects = await this.projectsWithData(scoped, (id) => inProjectSet(allowed, id), duAnId);
    const out: ProjectForecast[] = [];
    for (const p of projects) {
      const seesCost = can(me, 'CHI_PHI_XEM', p.id);
      out.push({
        duAnId: p.id,
        tenDuAn: p.name,
        tienDo: await scheduleForecast(this.prisma, scoped, p.id, at, config.nguongDuBao),
        chiPhi: seesCost ? await costForecast(this.prisma, scoped, p.id, at, can(me, 'XEM_DON_GIA_GIAO_THAU', p.id), config.nguongDuBao) : null,
        chiPhiKhongDuocXem: !seesCost,
      });
    }
    return out;
  }

  /** Chụp dự báo của mọi dự án có số liệu vào ngày thứ Hai của tuần chứa `at` (quyền hệ thống). Trả số dòng đã ghi. */
  async snapshot(at: Date, duAnId?: string): Promise<{ ngayChup: string; soDuAn: number; soDong: number }> {
    const config = await troLyAiConfig(this.prisma);
    const system = this.prisma as unknown as ScopedPrisma;
    const date = mondayOf(at);
    const projects = await this.projectsWithData(system, () => true, duAnId);
    let count = 0;
    for (const p of projects) {
      const rows: Prisma.ForecastSnapshotCreateManyInput[] = [];
      for (const r of await scheduleForecast(this.prisma, system, p.id, at, config.nguongDuBao)) {
        rows.push({
          projectId: p.id, kind: 'TIEN_DO', subjectType: r.loai, subjectKey: r.doiTuongId, subjectName: r.ten.slice(0, 500), snapshotDate: date,
          forecastDate: r.ngayDuBao ? new Date(`${r.ngayDuBao}T00:00:00.000Z`) : null, level: r.muc,
          inputs: { trangThai: r.trangThai, keHoachKetThuc: r.keHoachKetThuc, treNgayLamViec: r.treNgayLamViec, treMocHopDong: r.treMocHopDong, ...r.dauVao } as Prisma.InputJsonValue,
        });
      }
      const full = await costForecast(this.prisma, system, p.id, at, true, config.nguongDuBao);
      const masked = await costForecast(this.prisma, system, p.id, at, false, config.nguongDuBao);
      const sub = new Set(masked.o.filter((o) => o.biChe).map((o) => `${o.hangMucId ?? 'CHUNG'}:${o.khoanMucId}`));
      for (const o of full.o) {
        const key = `${o.hangMucId ?? 'CHUNG'}:${o.khoanMucId}`;
        rows.push({
          projectId: p.id, kind: 'CHI_PHI', subjectType: 'O_CHI_PHI', subjectKey: key, subjectName: `${o.hangMuc} — ${o.khoanMuc}`.slice(0, 500), snapshotDate: date,
          forecastAmount: o.duBaoChon === null ? null : BigInt(o.duBaoChon), level: o.muc, hasSubcontract: sub.has(key),
          inputs: { duToan: o.duToan, thucTe: o.thucTe, duBaoM12: o.duBaoM12, duBaoDonGia: o.duBaoDonGia, vuotPhanVan: o.vuotPhanVan, nguonChon: o.nguonChon } as Prisma.InputJsonValue,
        });
      }
      await this.prisma.$transaction([
        this.prisma.forecastSnapshot.deleteMany({ where: { projectId: p.id, snapshotDate: date } }),
        this.prisma.forecastSnapshot.createMany({ data: rows }),
      ]);
      count += rows.length;
    }
    return { ngayChup: iso(date), soDuAn: projects.length, soDong: count };
  }

  /** Bản chụp các tuần (mới nhất trước), đã che theo quyền của người xem. */
  async trend(me: UserContext, at: Date, weeks: number, duAnId?: string) {
    const allowed = projectsWith(me, 'DIEU_HANH_XEM');
    const from = new Date(mondayOf(at).getTime() - (weeks - 1) * 7 * DAY_MS);
    const rows = await this.prisma.forUser(me).forecastSnapshot.findMany({
      where: { snapshotDate: { gte: from, lte: at }, ...(duAnId ? { projectId: duAnId } : {}) },
      orderBy: [{ snapshotDate: 'asc' }, { subjectName: 'asc' }],
    });
    return rows
      .filter((r) => inProjectSet(allowed, r.projectId) && (r.kind === 'TIEN_DO' || can(me, 'CHI_PHI_XEM', r.projectId)))
      .map((r) => {
        const hidden = r.kind === 'CHI_PHI' && r.hasSubcontract && !can(me, 'XEM_DON_GIA_GIAO_THAU', r.projectId);
        return {
          duAnId: r.projectId, loai: r.kind, doiTuong: r.subjectType, khoa: r.subjectKey, ten: r.subjectName, ngayChup: iso(r.snapshotDate),
          ngayDuBao: r.forecastDate ? iso(r.forecastDate) : null, duBao: hidden || r.forecastAmount === null ? null : r.forecastAmount.toString(), muc: hidden ? null : r.level, biChe: hidden,
          dauVao: hidden ? null : r.inputs,
        };
      });
  }
}

export interface BriefContent {
  ngay: string;
  nhan: string;
  viec: { tieuDe: string; duAnId: string | null; muc: string; loai: string; lyDo: string; soTien: string | null; duongDan: string }[];
  tongViec: { tong: number; do: number; vang: number };
  doiMuc: { duAnId: string; loai: string; ten: string; mucTuanTruoc: string | null; mucNay: string | null; ngayChup: string }[];
  homQua: { ngay: string; duAn: { duAnId: string; tenDuAn: string; soNhatKyXacNhan: number; daThu: string | null; chiPhiGhiSo: string | null }[] };
}

@Injectable()
export class DailyBriefService {
  private readonly logger = new Logger('BanTinSang');
  constructor(
    private readonly prisma: PrismaService,
    private readonly center: ReminderCenterService,
    @Inject(NOTIFIERS) private readonly notifiers: Notifier[],
  ) {}

  /** Nội dung bản tin của một người tại ngày `at` (theo quyền của chính người đó). */
  async build(me: UserContext, at: Date): Promise<BriefContent> {
    const config = await troLyAiConfig(this.prisma);
    const allowed = projectsWith(me, 'DIEU_HANH_XEM');
    const ranked = rankAttentionItems(await attentionItemsFor(this.center, me, at), config.uuTien);
    const viec = ranked.slice(0, BRIEF_ITEM_COUNT).map((i) => ({ tieuDe: i.tieuDe, duAnId: i.duAnId, muc: i.muc, loai: KIND_LABELS[i.loai], lyDo: i.lyDo, soTien: i.soTien === null ? null : i.soTien.toString(), duongDan: 'dieu-hanh' }));

    // Dự báo đổi mức: so hai bản chụp gần nhất (tuần này với tuần trước).
    const scoped = this.prisma.forUser(me);
    const latest = await scoped.forecastSnapshot.findFirst({ where: { snapshotDate: { lte: at } }, orderBy: { snapshotDate: 'desc' }, select: { snapshotDate: true } });
    const doiMuc: BriefContent['doiMuc'] = [];
    if (latest) {
      const prev = new Date(latest.snapshotDate.getTime() - 7 * DAY_MS);
      const rows = await scoped.forecastSnapshot.findMany({ where: { snapshotDate: { in: [prev, latest.snapshotDate] } }, orderBy: { subjectName: 'asc' } });
      const visible = rows.filter((r) => inProjectSet(allowed, r.projectId) && (r.kind === 'TIEN_DO' || (can(me, 'CHI_PHI_XEM', r.projectId) && (!r.hasSubcontract || can(me, 'XEM_DON_GIA_GIAO_THAU', r.projectId)))));
      const before = new Map(visible.filter((r) => r.snapshotDate.getTime() === prev.getTime()).map((r) => [`${r.projectId}|${r.kind}|${r.subjectKey}`, r.level]));
      for (const r of visible.filter((x) => x.snapshotDate.getTime() === latest.snapshotDate.getTime())) {
        const key = `${r.projectId}|${r.kind}|${r.subjectKey}`;
        const old = before.has(key) ? (before.get(key) ?? null) : null;
        if ((r.level ?? null) !== old && (r.level || before.has(key))) doiMuc.push({ duAnId: r.projectId, loai: r.kind, ten: r.subjectName, mucTuanTruoc: old, mucNay: r.level, ngayChup: iso(r.snapshotDate) });
      }
    }

    // Số liệu hôm qua (theo quyền): nhật ký đã xác nhận, đã thu (DONG_TIEN_XEM), chi phí ghi sổ (CHI_PHI_XEM).
    const y = new Date(at.getTime() - DAY_MS);
    const [diaries, cash, costs] = await Promise.all([
      scoped.siteDiary.findMany({ where: { status: 'DA_XAC_NHAN', date: y }, select: { projectId: true } }),
      scoped.cashEntry.findMany({ where: { direction: 'THU', cancelledAt: null, date: y }, select: { projectId: true, amount: true } }),
      scoped.costEntry.findMany({ where: { entryDate: y }, select: { projectId: true, amount: true } }),
    ]);
    const ids = [...new Set([...diaries, ...cash, ...costs].map((r) => r.projectId))].filter((id) => inProjectSet(allowed, id));
    const names = new Map((ids.length ? await scoped.project.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((p) => [p.id, p.name]));
    const sum = (list: { projectId: string; amount: bigint }[], id: string) => list.filter((r) => r.projectId === id).reduce((s, r) => s + r.amount, 0n);
    const duAn = ids
      .map((id) => ({
        duAnId: id,
        tenDuAn: names.get(id) ?? '',
        soNhatKyXacNhan: diaries.filter((d) => d.projectId === id).length,
        daThu: can(me, 'DONG_TIEN_XEM', id) ? sum(cash, id).toString() : null,
        chiPhiGhiSo: can(me, 'CHI_PHI_XEM', id) ? sum(costs, id).toString() : null,
      }))
      .filter((d) => d.soNhatKyXacNhan > 0 || d.daThu !== null || d.chiPhiGhiSo !== null)
      .sort((a, b) => a.tenDuAn.localeCompare(b.tenDuAn));
    return {
      ngay: iso(at),
      nhan: 'Bản tin sinh bằng mẫu từ số liệu của phần mềm, không do AI viết. Dự báo là tham khảo, tính theo quy tắc.',
      viec,
      tongViec: { tong: ranked.length, do: ranked.filter((i) => i.muc === 'DO').length, vang: ranked.filter((i) => i.muc === 'VANG').length },
      doiMuc,
      homQua: { ngay: iso(y), duAn },
    };
  }

  /** Tạo (nếu chưa có) bản tin của một người cho ngày `at` và gửi qua lớp gửi nhắc M7-2. Trả bản tin và có tạo mới hay không. */
  async createFor(me: UserContext, at: Date) {
    const existing = await this.prisma.dailyBrief.findUnique({ where: { userId_briefDate: { userId: me.userId, briefDate: at } } });
    if (existing) return { brief: existing, moi: false };
    const content = await this.build(me, at);
    const inserted = await this.prisma.dailyBrief.createMany({ data: [{ userId: me.userId, briefDate: at, content: content as unknown as Prisma.InputJsonValue }], skipDuplicates: true });
    const brief = (await this.prisma.dailyBrief.findUnique({ where: { userId_briefDate: { userId: me.userId, briefDate: at } } }))!;
    if (inserted.count !== 1) return { brief, moi: false };
    const key = `${BRIEF_KIND}:${iso(at)}`;
    const text = `Bản tin sáng ${vn(at)}: ${content.tongViec.tong} việc cần xử lý (${content.tongViec.do} đỏ, ${content.tongViec.vang} vàng)${content.doiMuc.length ? `, ${content.doiMuc.length} dự báo đổi mức` : ''}.`;
    const channels = this.notifiers.map((n) => n.kenh);
    const sent = await this.prisma.reminderNotification.createMany({
      data: [{ userId: me.userId, projectId: null, key, kind: BRIEF_KIND, entityId: brief.id, message: text, dueDate: at, level: 'MOC', milestone: 0, channels }],
      skipDuplicates: true,
    });
    if (sent.count === 1) {
      const message: ReminderMessage = { nguoiNhanId: me.userId, nguoiNhan: me.fullName, khoa: key, loai: BRIEF_KIND, doiTuongId: brief.id, duAnId: null, noiDung: text, hetHan: at, muc: { kind: 'MOC', moc: 0, daysLeft: 0 } };
      for (const n of this.notifiers) {
        try {
          await n.gui(message);
        } catch (error) {
          this.logger.warn(`Kênh ${n.kenh} gửi bản tin sáng lỗi: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    return { brief, moi: true };
  }

  /** Tạo bản tin cho mọi người đang bật nhận, còn hoạt động, không phải tài khoản ngoài, còn quyền DIEU_HANH_XEM. */
  async runAll(at: Date): Promise<{ soNguoiNhan: number; soBanTinMoi: number }> {
    const config = await troLyAiConfig(this.prisma);
    if (!config.batDieuHanh) return { soNguoiNhan: 0, soBanTinMoi: 0 };
    const subs = await this.prisma.dailyBriefSubscription.findMany({ where: { enabled: true, user: { active: true, external: false } }, select: { userId: true } });
    let created = 0;
    let receivers = 0;
    for (const s of subs) {
      const ctx = await loadUserContext(this.prisma, s.userId);
      if (!ctx || !projectsWithAny(ctx)) continue;
      receivers += 1;
      if ((await this.createFor(ctx, at)).moi) created += 1;
    }
    return { soNguoiNhan: receivers, soBanTinMoi: created };
  }
}

function projectsWithAny(ctx: UserContext): boolean {
  const set = projectsWith(ctx, 'DIEU_HANH_XEM');
  return set === 'ALL' || set.size > 0;
}

/** Tiến trình trong máy chủ: thứ Hai chụp dự báo một lần; mỗi ngày tới giờ `troLyAi.gioBanTinSang` (giờ Việt Nam) thì tạo bản tin sáng. */
@Injectable()
export class CommandJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommandJobsService.name);
  private timer: NodeJS.Timeout | null = null;
  private lastSnapshot = '';
  private lastBrief = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly forecasts: ForecastService,
    private readonly briefs: DailyBriefService,
  ) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.error(`Điều hành (dự báo, bản tin) lỗi: ${String(e)}`)), 5 * 60_000);
    this.timer.unref();
  }

  private async tick(): Promise<void> {
    const local = new Date(Date.now() + 7 * 3_600_000);
    const day = local.toISOString().slice(0, 10);
    const at = new Date(`${day}T00:00:00.000Z`);
    if (local.getUTCDay() === 1 && this.lastSnapshot !== day) {
      this.lastSnapshot = day;
      await this.forecasts.snapshot(at);
    }
    const config = await troLyAiConfig(this.prisma);
    const [h, m] = config.gioBanTinSang.split(':').map(Number);
    if (this.lastBrief === day || local.getUTCHours() * 60 + local.getUTCMinutes() < h! * 60 + m!) return;
    this.lastBrief = day;
    await this.briefs.runAll(at);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

