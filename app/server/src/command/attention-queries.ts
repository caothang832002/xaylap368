// M22-1, M22-2 (docs/55 mục 4.1, 4.4): việc cần xử lý của một người — dùng chung cho trung tâm điều hành và bản tin sáng.
import { inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import type { ReminderCenterService } from '../reminders/reminder-center.service.js';
import { buildAttentionItems, type AttentionItem, type ReminderLike } from './attention.js';

/** Việc cần xử lý (chưa xếp hạng) của dự án người xem có DIEU_HANH_XEM; tiền chỉ với người có DONG_TIEN_XEM ở dự án đó. */
export async function attentionItemsFor(center: ReminderCenterService, me: UserContext, at: Date, duAnId?: string): Promise<AttentionItem[]> {
  const allowed = projectsWith(me, 'DIEU_HANH_XEM');
  const board = await center.board(me, at, duAnId, undefined, { giuSoTien: true });
  const money = projectsWith(me, 'DONG_TIEN_XEM');
  const visible = (board.muc as ReminderLike[]).filter((r) => r.duAnId === null || inProjectSet(allowed, r.duAnId));
  return buildAttentionItems(visible, (projectId) => projectId !== null && inProjectSet(money, projectId));
}
