// M22-1 (docs/55 mục 3.1, 3.5, 4.1, 4.8, 5): trung tâm điều hành — việc cần xử lý, trạng thái của người xem, cấu hình `troLyAi`.
// - Xem: quyền DIEU_HANH_XEM (ban giám đốc, giám đốc dự án, chỉ huy trưởng dự án mình, kế toán trưởng). Chỉ việc của dự án người
//   xem có DIEU_HANH_XEM; việc không thuộc dự án (việc được giao, trạm trộn…) đã được trung tâm nhắc hạn lọc theo người.
// - Tiền: chỉ hiện với người có DONG_TIEN_XEM ở dự án đó (quyền gốc của M5); không có thì null và không xếp theo tiền.
// - Tài khoản ngoài: lớp chặn M8-2 chặn mọi đường dẫn này (không thêm đường dẫn cho tài khoản ngoài).
// - "Giao việc" chỉ trả dữ liệu điền sẵn form giao việc M20 — KHÔNG tạo việc. Người giao bấm gửi ở form M20 mới tạo việc; sau đó
//   form ghi trạng thái DA_GIAO_VIEC kèm mã việc.
// - Mỗi lần mở có số tiền ghi nhật ký truy cập M8-2 (mục 4.8).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { canAnywhere, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReminderCenterService } from '../reminders/reminder-center.service.js';
import {
  buildAttentionItems,
  DEFAULT_TRO_LY_AI_CONFIG,
  isHidden,
  KIND_LABELS,
  RANKING_RULE,
  rankAttentionItems,
  TRO_LY_AI_SETTING_KEY,
  TroLyAiConfigInput,
  troLyAiConfig,
  type AttentionItem,
  type ReminderLike,
  type ViewerState,
} from './attention.js';

/** Loại nhắc hạn → loại liên kết đối tượng của M20 (chỉ những loại mà mã nhắc hạn đúng là mã bản ghi gốc). */
const LINK_OF: Partial<Record<string, string>> = { NHAT_KY: 'NHAT_KY', TON_TAI: 'TON_TAI', DE_TRINH: 'DE_TRINH', HOI_DAP: 'HOI_DAP' };
const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

const StateInput = z
  .object({
    khoa: z.string().trim().min(3).max(200),
    trangThai: z.enum(['DA_XEM', 'TAM_AN', 'DA_GIAO_VIEC', 'BO_DANH_DAU']),
    anDenNgay: zDate.optional(),
    viecId: zUuid.optional(),
  })
  .strict();

/** Dữ liệu điền sẵn form giao việc M20 (đường dẫn `cong-viec/giao?...`). Hạn: hạn của việc nếu chưa quá; quá hạn thì hôm nay + 3 ngày. */
export function assignPrefill(item: AttentionItem, at: Date) {
  const han = item.soNgayConLai >= 0 ? item.hetHan : new Date(at.getTime() + 3 * DAY_MS);
  const linkType = LINK_OF[item.loai];
  const nhan = item.tieuDe.slice(0, 300);
  const lienKet = linkType ? { loai: linkType, ma: item.nguonId, nhan } : null;
  const params = new URLSearchParams();
  if (item.duAnId) params.set('duAnId', item.duAnId);
  params.set('tieuDe', `${item.deXuat}: ${item.tieuDe}`.slice(0, 300));
  params.set('han', iso(han));
  params.set('dieuHanh', item.khoa);
  if (lienKet) {
    params.set('loai', lienKet.loai);
    params.set('ma', lienKet.ma);
    params.set('nhan', lienKet.nhan);
  }
  return { tieuDe: params.get('tieuDe')!, han: iso(han), duAnId: item.duAnId, lienKet, duongDan: `cong-viec/giao?${params.toString()}` };
}

@Controller()
export class CommandCenterController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly center: ReminderCenterService,
    private readonly accessLog: AccessLogService,
  ) {}

  private async items(me: UserContext, at: Date, duAnId?: string): Promise<AttentionItem[]> {
    const allowed = projectsWith(me, 'DIEU_HANH_XEM');
    const board = await this.center.board(me, at, duAnId, undefined, { giuSoTien: true });
    const money = projectsWith(me, 'DONG_TIEN_XEM');
    const visible = (board.muc as ReminderLike[]).filter((r) => r.duAnId === null || inProjectSet(allowed, r.duAnId));
    return buildAttentionItems(visible, (projectId) => projectId !== null && inProjectSet(money, projectId));
  }

  private async requireOpen(me: UserContext) {
    if (!canAnywhere(me, 'DIEU_HANH_XEM')) throw new ForbiddenException('Bạn không có quyền mở trung tâm điều hành (cần quyền DIEU_HANH_XEM).');
    const config = await troLyAiConfig(this.prisma);
    if (!config.batDieuHanh) throw new ForbiddenException('Trung tâm điều hành đang tắt trong cấu hình.');
    return config;
  }

  /** Việc cần xử lý của người xem, đã xếp hạng; `anCaViecDaAn=false` (mặc định) bỏ việc đang ẩn tạm. */
  @Get('dieu-hanh/viec-can-xu-ly')
  async list(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string, @Query('ngay') ngay?: string) {
    const config = await this.requireOpen(me);
    if (duAnId !== undefined) parseInput(zUuid, duAnId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const ranked = rankAttentionItems(await this.items(me, at, duAnId), config.uuTien);
    const states = new Map<string, ViewerState>(
      (await this.prisma.attentionItemState.findMany({ where: { userId: me.userId, itemKey: { in: ranked.map((i) => i.khoa) } } })).map((s) => [
        s.itemKey,
        { itemKey: s.itemKey, level: s.level, status: s.status, hiddenUntil: s.hiddenUntil, workTaskId: s.workTaskId },
      ]),
    );
    const shown = ranked.filter((i) => !isHidden(states.get(i.khoa), i.muc, at));
    const page = shown.slice(0, config.soViecToiDa);
    const tasks = new Map(
      (await this.prisma.workTask.findMany({ where: { id: { in: page.map((i) => states.get(i.khoa)?.workTaskId).filter((v): v is string => !!v) } }, select: { id: true, number: true } })).map((t) => [t.id, t.number]),
    );
    const withMoney = page.filter((i) => i.soTien !== null);
    if (withMoney.length) {
      await this.accessLog.record({
        kind: 'XEM_NHAY_CAM',
        userId: me.userId,
        username: me.username,
        category: 'CONG_NO',
        projectId: duAnId ?? null,
        method: 'GET',
        path: 'dieu-hanh/viec-can-xu-ly',
        detail: { soViecCoTien: withMoney.length, duAn: [...new Set(withMoney.map((i) => i.duAnId))] },
      });
    }
    return {
      ngay: iso(at),
      quyTacXepHang: RANKING_RULE,
      tongHop: {
        tong: shown.length,
        do: shown.filter((i) => i.muc === 'DO').length,
        vang: shown.filter((i) => i.muc === 'VANG').length,
        dangAn: ranked.length - shown.length,
        hienToiDa: config.soViecToiDa,
      },
      viec: page.map((i) => {
        const state = states.get(i.khoa);
        const daGiao = state?.status === 'DA_GIAO_VIEC' && state.workTaskId ? state.workTaskId : null;
        return {
          khoa: i.khoa,
          loai: i.loai,
          tenLoai: KIND_LABELS[i.loai],
          nguonId: i.nguonId,
          khoaNhac: i.khoaNhac,
          duAnId: i.duAnId,
          muc: i.muc,
          tieuDe: i.tieuDe,
          lyDo: i.lyDo,
          hetHan: iso(i.hetHan),
          soNgayQuaHan: i.soNgayQuaHan,
          soTien: i.soTien === null ? null : i.soTien.toString(),
          deXuat: i.deXuat,
          soCanhBao: i.soCanhBao,
          trangThai: state?.status ?? null,
          daXem: state?.status === 'DA_XEM',
          daGiaoViec: daGiao ? { id: daGiao, so: tasks.get(daGiao) ?? null, duongDan: `cong-viec/${daGiao}` } : null,
          giaoViec: assignPrefill(i, at),
        };
      }),
    };
  }

  /** Đã xem, ẩn đến ngày, đã giao việc (sau khi form M20 tạo việc), bỏ đánh dấu. Chỉ với việc đang có trong danh sách của mình. */
  @Put('dieu-hanh/viec-can-xu-ly/trang-thai')
  async setState(@CurrentUser() me: UserContext, @Body() body: unknown) {
    await this.requireOpen(me);
    const input = parseInput(StateInput, body);
    const at = today();
    const item = (await this.items(me, at)).find((i) => i.khoa === input.khoa);
    if (!item) throw new NotFoundException('Việc này không còn trong danh sách việc cần xử lý của bạn.');
    if (input.trangThai === 'BO_DANH_DAU') {
      await this.prisma.attentionItemState.deleteMany({ where: { userId: me.userId, itemKey: input.khoa } });
      return { khoa: input.khoa, trangThai: null };
    }
    let hiddenUntil: Date | null = null;
    let workTaskId: string | null = null;
    if (input.trangThai === 'TAM_AN') {
      if (!input.anDenNgay) throw new BadRequestException('Phải chọn ngày hiện lại.');
      if (input.anDenNgay.getTime() <= at.getTime()) throw new BadRequestException('Ngày hiện lại phải sau hôm nay.');
      hiddenUntil = input.anDenNgay;
    }
    if (input.trangThai === 'DA_GIAO_VIEC') {
      if (!input.viecId) throw new BadRequestException('Thiếu mã việc đã giao.');
      const task = await this.prisma.workTask.findUnique({ where: { id: input.viecId }, select: { id: true, assignerId: true } });
      if (!task || task.assignerId !== me.userId) throw new BadRequestException('Chỉ ghi được việc do chính bạn giao.');
      workTaskId = task.id;
    }
    const data = { level: item.muc, status: input.trangThai, hiddenUntil, workTaskId };
    const saved = await this.prisma.attentionItemState.upsert({
      where: { userId_itemKey: { userId: me.userId, itemKey: input.khoa } },
      create: { userId: me.userId, itemKey: input.khoa, ...data },
      update: data,
    });
    return { khoa: saved.itemKey, trangThai: saved.status, anDenNgay: saved.hiddenUntil ? iso(saved.hiddenUntil) : null, viecId: saved.workTaskId };
  }

  /** Cấu hình `troLyAi`: người nội bộ xem được; sửa cần AI_QUAN_TRI toàn công ty (mặc định quản trị). */
  @Get('cau-hinh/tro-ly-ai')
  async getConfig() {
    return { ...(await troLyAiConfig(this.prisma)), macDinh: DEFAULT_TRO_LY_AI_CONFIG };
  }

  @Put('cau-hinh/tro-ly-ai')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const before = await troLyAiConfig(this.prisma);
    const value = parseInput(TroLyAiConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: TRO_LY_AI_SETTING_KEY }, create: { key: TRO_LY_AI_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: TRO_LY_AI_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }
}
