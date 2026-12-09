// M7-2 (docs/46 mục M7): lớp gửi nhắc. "Gửi nhắc trong ứng dụng; lớp Notifier để sau thêm email, Zalo (bản mặc định chỉ ghi trong
// ứng dụng)".
// - Mỗi mục của trung tâm nhắc hạn, mỗi người nhận, mỗi MỐC chỉ gửi một lần: khóa `khoa` (loại + mã mục + mốc) là duy nhất theo
//   người nhận trong bảng ReminderNotification. Sang mốc gần hơn hoặc khi quá hạn thì khóa đổi, được nhắc lại một lần.
// - Người nhận là người thấy mục đó trong bảng nhắc hạn của mình (đã qua lớp lọc phạm vi và quyền xem dòng tiền): mỗi người chỉ
//   nhận nhắc của dự án mình.
// - Kênh ngoài (email, Zalo) ở src/reminders/outbound-channels.ts (docs/70): chỉ đăng ký khi có biến môi trường.
//   Không có thông tin đăng nhập thì NOTIFIERS vẫn chỉ là kênh trong ứng dụng, không gọi dịch vụ ngoài.
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { loadUserContext } from '../auth/auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReminderCenterService } from './reminder-center.service.js';
import { syncMaintenanceOrders } from '../machines/machine-service.js';
import { syncElapsedDispatchHistory } from '../personnel/employee-dispatch.js';
import { generateMeetingOccurrences } from '../work/meeting-series.js';

/** Nội dung một lần nhắc gửi cho một người. */
export interface ReminderMessage {
  nguoiNhanId: string;
  nguoiNhan: string;
  khoa: string;
  loai: string;
  doiTuongId: string;
  /** null: mục không thuộc dự án (TRAM_TRON — M16-1b). */
  duAnId: string | null;
  noiDung: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
}

/** Một kênh gửi nhắc. Kênh mới (email, Zalo) hiện thực giao diện này và đăng ký vào NOTIFIERS. */
export interface Notifier {
  /** Mã kênh, lưu lại ở từng thông báo đã gửi. */
  readonly kenh: string;
  gui(tin: ReminderMessage): Promise<void>;
}

export const NOTIFIERS = Symbol('NOTIFIERS');
export const IN_APP_CHANNEL = 'UNG_DUNG';

/** Kênh mặc định: thông báo trong ứng dụng. Dòng ReminderNotification chính là thông báo nên không phải làm gì thêm, không gọi ra ngoài. */
@Injectable()
export class InAppNotifier implements Notifier {
  readonly kenh = IN_APP_CHANNEL;
  async gui(): Promise<void> {
    /* thông báo trong ứng dụng đã được ghi bởi ReminderNotificationService */
  }
}

/** Câu ngắn về thời hạn của một lần nhắc (dùng chung cho mọi kênh). */
export function dueText(muc: ReminderMessage['muc']): string {
  if (muc.kind === 'QUA_HAN') return `đã quá hạn ${-muc.daysLeft} ngày`;
  return muc.daysLeft === 0 ? 'đến hạn hôm nay' : `còn ${muc.daysLeft} ngày`;
}

@Injectable()
export class ReminderNotificationService {
  private readonly logger = new Logger('GuiNhac');
  constructor(
    private readonly prisma: PrismaService,
    private readonly center: ReminderCenterService,
    @Inject(NOTIFIERS) private readonly notifiers: Notifier[],
  ) {}

  /**
   * Gửi nhắc cho MỘT người tại ngày `at`: mỗi mục đang có trong bảng nhắc hạn của người đó mà chưa gửi ở mốc hiện tại thì ghi một
   * thông báo và gửi qua các kênh. Trả về số thông báo mới. Gọi lại bao nhiêu lần trong cùng mốc cũng không gửi trùng.
   */
  async dispatchFor(me: UserContext, at: Date): Promise<number> {
    const board = await this.center.board(me, at);
    if (board.muc.length === 0) return 0;
    const scoped = this.prisma.forUser(me);
    // Đọc khóa đã gửi không qua lớp lọc (chỉ dòng của chính người này) để thấy cả thông báo không thuộc dự án.
    const sent = new Set((await this.prisma.reminderNotification.findMany({ where: { userId: me.userId, key: { in: board.muc.map((m) => m.khoa) } }, select: { key: true } })).map((n) => n.key));
    let created = 0;
    for (const item of board.muc) {
      if (sent.has(item.khoa)) continue;
      const channels = this.notifiers.map((n) => n.kenh);
      // Ràng buộc duy nhất (người nhận, khóa) chặn gửi trùng cả khi hai lượt gửi chạy cùng lúc.
      // Mục không thuộc dự án (M16-1b): lớp lọc phạm vi chỉ nhận dòng có dự án, nên ghi thẳng — dòng là của chính người này, mục lấy từ
      // bảng nhắc hạn của người đó (đã kiểm quyền TRAM_TRON_GHI).
      const writer = item.duAnId === null ? this.prisma : scoped;
      const inserted = await writer.reminderNotification.createMany({
        data: [{ userId: me.userId, projectId: item.duAnId, key: item.khoa, kind: item.loai, entityId: item.id, message: item.moTa, dueDate: item.hetHan, level: item.muc.kind, milestone: item.muc.kind === 'MOC' ? item.muc.moc : null, channels }],
        skipDuplicates: true,
      });
      if (inserted.count !== 1) continue;
      created += 1;
      const message: ReminderMessage = { nguoiNhanId: me.userId, nguoiNhan: me.fullName, khoa: item.khoa, loai: item.loai, doiTuongId: item.id, duAnId: item.duAnId, noiDung: item.moTa, hetHan: item.hetHan, muc: item.muc };
      for (const notifier of this.notifiers) {
        try {
          await notifier.gui(message);
        } catch (error) {
          // Một kênh hỏng không làm mất thông báo trong ứng dụng và không chặn các kênh khác.
          this.logger.warn(`Kênh ${notifier.kenh} gửi nhắc ${item.khoa} lỗi: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    return created;
  }

  /** Gửi nhắc cho mọi tài khoản đang hoạt động (để chạy theo lịch hằng ngày). */
  async dispatchAll(at: Date): Promise<{ soNguoi: number; soThongBaoMoi: number }> {
    // M13-5 (docs/49 mục 4.6): lượt chạy hằng ngày quét kế hoạch bảo dưỡng trước, để lệnh đến hạn theo ngày được tạo và nhắc ngay.
    await syncMaintenanceOrders(this.prisma, at, null);
    // M19-3b (docs/52 mục 4.3): điều động nhân viên đã qua ngày kết thúc mà chưa bấm kết thúc vẫn sinh công trình đã làm.
    await syncElapsedDispatchHistory(this.prisma, at);
    // M30-8 (docs/63 mục 4.6): sinh buổi họp còn thiếu trong 60 ngày trước khi nhắc. Không gửi lại thư mời.
    await generateMeetingOccurrences(this.prisma, at);
    // M8-2: tài khoản ngoài không dùng trung tâm nhắc hạn nên không ghi thông báo cho họ.
    const users = await this.prisma.user.findMany({ where: { active: true, external: false }, select: { id: true } });
    let total = 0;
    for (const u of users) {
      const ctx = await loadUserContext(this.prisma, u.id);
      if (ctx) total += await this.dispatchFor(ctx, at);
    }
    return { soNguoi: users.length, soThongBaoMoi: total };
  }
}
