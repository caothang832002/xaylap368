// M7-2 (docs/46 mục M7): thông báo nhắc hạn trong ứng dụng của người đang đăng nhập.
// - Mở hộp thông báo là phần mềm soát bảng nhắc hạn của người đó và ghi thông báo cho mục nào vừa sang mốc mới (không gửi trùng
//   trong cùng mốc). Quản trị có thể cho gửi nhắc cho mọi người một lượt (để máy chủ gọi theo lịch hằng ngày).
// - Mỗi người chỉ thấy, chỉ đánh dấu được thông báo của chính mình, và chỉ của dự án mình còn được xem. M16-1b: cộng thêm thông báo
//   KHÔNG thuộc dự án của chính mình (nhắc TRAM_TRON — trạm trộn là danh mục toàn công ty).
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, visibleProjects, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReminderNotificationService } from './notifier.js';
import { daysBetween } from './reminders.js';

const DispatchInput = z.object({ ngay: zDate.optional() });
/** GY-0048: mã loại thông báo để lọc (chữ in hoa, gạch dưới). */
const KindQuery = z.object({ loai: z.string().regex(/^[A-Z_]{2,40}$/, 'Loại thông báo không hợp lệ.').optional() });

/** GY-0048, GY-0049: loại thông báo có mã đối tượng là phiên duyệt (M32-15 đội tự quyết, GY-0041 kết quả duyệt). */
const APPROVAL_SESSION_KINDS = new Set(['TU_QUYET', 'KET_QUA_DUYET']);
/** Số dòng hộp thông báo trả về; GY-0050: số thông báo duyệt, tự quyết đứng đầu tối đa. */
const INBOX_LIMIT = 200;
const PINNED_LIMIT = 50;

/** Điều kiện "thông báo của tôi": của chính mình VÀ (dự án mình còn được xem HOẶC không thuộc dự án) — thay cho lớp lọc phạm vi, vốn bỏ dòng không có dự án. */
function mine(me: UserContext, extra: Record<string, unknown> = {}) {
  const projects = visibleProjects(me);
  const scope = projects === 'ALL' ? {} : { OR: [{ projectId: null }, { projectId: { in: [...projects] } }] };
  return { userId: me.userId, ...scope, ...extra };
}

@Controller()
export class NotificationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly service: ReminderNotificationService,
  ) {}

  /**
   * Hộp thông báo: soát và ghi thông báo mới của mình, rồi trả 200 thông báo gần nhất (`?chuaDoc=1` chỉ lấy chưa xem).
   * GY-0048, GY-0049 (phiếu góp ý 29/12): người có hàng trăm thông báo nhắc hạn chưa xem không tìm được thông báo "Kết quả duyệt",
   * "Đội tự quyết" (lần mở hộp ghi thêm nhắc mới nên các thông báo đó bị đẩy xuống dưới). Thêm `?loai=` để lọc đúng một loại, và
   * `theoLoai`: số thông báo chưa xem của từng loại (cho ô lọc). Chỉ lọc thông báo của chính mình; không đổi quyền, không đổi cách gửi.
   */
  @Get('thong-bao')
  async inbox(@CurrentUser() me: UserContext, @Query('chuaDoc') unreadOnly?: string, @Query('loai') rawKind?: string) {
    const at = today();
    const moi = await this.service.dispatchFor(me, at);
    const kind = parseInput(KindQuery, { loai: rawKind || undefined }).loai;
    const readFilter = unreadOnly === '1' || unreadOnly === 'true' ? { readAt: null } : {};
    const order = [{ createdAt: 'desc' as const }, { dueDate: 'asc' as const }];
    // GY-0050 (phiếu góp ý 30/12): không chọn loại thì thông báo "Kết quả duyệt", "Đội tự quyết" đứng đầu danh sách (tối đa 50), rồi mới tới
    // nhắc hạn. Trước đây mỗi lần mở hộp lại ghi thêm nhắc hạn mới, người có hàng trăm nhắc (374 mục) thấy kết quả duyệt bị đẩy xuống trang sau
    // hoặc ra ngoài 200 dòng trả về. Chỉ đổi thứ tự; vẫn đúng các thông báo của chính mình, không đổi người nhận, cách gửi, quyền.
    const pinned = kind ? [] : await this.prisma.reminderNotification.findMany({
      where: mine(me, { ...readFilter, kind: { in: [...APPROVAL_SESSION_KINDS] } }),
      orderBy: order,
      take: PINNED_LIMIT,
    });
    const pinnedIds = pinned.map((n) => n.id);
    const rest = await this.prisma.reminderNotification.findMany({
      where: mine(me, { ...readFilter, ...(kind ? { kind } : {}), ...(pinnedIds.length ? { id: { notIn: pinnedIds } } : {}) }),
      orderBy: order,
      take: INBOX_LIMIT - pinned.length,
    });
    const rows = [...pinned, ...rest];
    const chuaDoc = await this.prisma.reminderNotification.count({ where: mine(me, { readAt: null }) });
    const groups = await this.prisma.reminderNotification.groupBy({ by: ['kind'], where: mine(me, { readAt: null }), _count: { _all: true } });
    const theoLoai: Record<string, number> = Object.fromEntries(groups.map((g) => [g.kind, g._count._all]));
    // GY-0048, GY-0049 (mở lại 29/12): thông báo "Kết quả duyệt", "Đội tự quyết" mang mã phiên duyệt; trả kèm loại và mã chứng từ của phiên
    // để giao diện mở được trang chứng từ (đơn mua: dòng hàng, số tiền, luồng duyệt: ai duyệt, lúc nào, ý kiến). Chỉ trả mã, không trả nội dung;
    // trang chứng từ vẫn tự kiểm quyền xem như cũ.
    const sessionIds = [...new Set(rows.filter((n) => APPROVAL_SESSION_KINDS.has(n.kind) && zUuid.safeParse(n.entityId).success).map((n) => n.entityId))];
    const sessions = sessionIds.length ? await this.prisma.approvalRequest.findMany({ where: { id: { in: sessionIds } }, select: { id: true, docType: true, docId: true } }) : [];
    const docOf = new Map(sessions.map((s) => [s.id, { loai: s.docType, id: s.docId }]));
    return {
      chuaDoc,
      theoLoai,
      moi,
      muc: rows.map((n) => ({
        id: n.id, khoa: n.key, loai: n.kind, doiTuongId: n.entityId, duAnId: n.projectId, noiDung: n.message, hetHan: n.dueDate, mucNhac: n.level, moc: n.milestone,
        soNgayConLai: daysBetween(at, n.dueDate), kenh: n.channels, guiLuc: n.createdAt, daDocLuc: n.readAt,
        ...(APPROVAL_SESSION_KINDS.has(n.kind) ? { chungTu: docOf.get(n.entityId) ?? null } : {}),
      })),
    };
  }

  @Post('thong-bao/da-doc-tat-ca')
  async readAll(@CurrentUser() me: UserContext) {
    const changed = await this.prisma.reminderNotification.updateMany({ where: mine(me, { readAt: null }), data: { readAt: new Date() } });
    return { daDanhDau: changed.count, chuaDoc: 0 };
  }

  @Post('thong-bao/:id/da-doc')
  async read(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = zUuid.safeParse(id).success ? await this.prisma.reminderNotification.findFirst({ where: mine(me, { id }) }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy thông báo.');
    if (!row.readAt) await this.prisma.reminderNotification.updateMany({ where: mine(me, { id, readAt: null }), data: { readAt: new Date() } });
    return { id, chuaDoc: await this.prisma.reminderNotification.count({ where: mine(me, { readAt: null }) }) };
  }

  /** Gửi nhắc cho mọi tài khoản đang hoạt động (quản trị; để gọi theo lịch hằng ngày). Chạy lại trong cùng mốc không gửi trùng. */
  @Post('nhac-han/gui-nhac')
  async dispatchAll(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị cho gửi nhắc hạn cho mọi người được.');
    const { ngay } = parseInput(DispatchInput, body ?? {});
    return this.service.dispatchAll(ngay ?? today());
  }
}
