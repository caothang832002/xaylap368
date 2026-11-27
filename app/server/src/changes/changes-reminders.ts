// M11-3 (docs/47 mục 4.6, 4.7): mục của trung tâm nhắc hạn cho thay đổi hợp đồng và mốc hợp đồng.
// - THAY_DOI: (a) thay đổi có hạn thông báo, chưa ghi "đã thông báo", đến các mốc nhắc cấu hình (mặc định 7, 3, 1 ngày) hoặc quá hạn —
//   chỉ khi hợp đồng đã khai số ngày thông báo (PL-30; hợp đồng chưa khai thì không sinh nhắc); (b) thay đổi đã gửi bên giao thầu quá số
//   ngày chờ phản hồi cấu hình (mặc định 30) mà chưa có quyết định.
// - MOC_HOP_DONG: mốc chưa đạt sắp đến hoặc đã quá ngày hiện hành (mốc nhắc chung 30, 15, 7 ngày — hàm reminderLevel có sẵn).
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy mục của dự án mình được xem.
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { addDays, changeConfigOf, CHANGE_SETTING_KEY, NOTICE_OPEN_STATUSES } from './changes-calc.js';
import { milestoneRows } from './milestone-queries.js';

export interface ChangeReminder {
  loai: 'THAY_DOI' | 'MOC_HOP_DONG';
  id: string;
  /** Khóa riêng khi một bản ghi có thể sinh hai mục khác nhau (hạn thông báo, chờ phản hồi). */
  khoaId?: string;
  duAnId: string;
  moTa: string;
  hetHan: Date;
  muc: ReminderLevel;
}

const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

export async function changeReminders(prisma: PrismaService, me: UserContext, at: Date, thresholds: readonly number[]): Promise<ChangeReminder[]> {
  const scoped = prisma.forUser(me);
  const config = changeConfigOf((await prisma.appSetting.findUnique({ where: { key: CHANGE_SETTING_KEY } }))?.value);
  const items: ChangeReminder[] = [];
  const open = await scoped.contractChange.findMany({ where: { status: { in: [...NOTICE_OPEN_STATUSES] }, OR: [{ noticeDueDate: { not: null }, notifiedDate: null }, { status: 'DA_GUI' }] } });
  for (const c of open) {
    if (c.noticeDueDate && !c.notifiedDate) {
      items.push({ loai: 'THAY_DOI', id: c.id, khoaId: `${c.id}:THONG_BAO`, duAnId: c.projectId, moTa: `Thay đổi ${c.number} chưa thông báo cho bên giao thầu (sự việc ngày ${vnDate(c.eventDate)}): ${c.title}`, hetHan: c.noticeDueDate, muc: reminderLevel(c.noticeDueDate, at, config.nhacTruocHanThongBaoNgay) });
    }
    if (c.status === 'DA_GUI' && c.sentAt) {
      const due = addDays(c.sentAt, config.choPhanHoiNgay);
      // Chỉ nhắc khi đã quá số ngày chờ phản hồi.
      const level = reminderLevel(due, at, []);
      if (level) items.push({ loai: 'THAY_DOI', id: c.id, khoaId: `${c.id}:PHAN_HOI`, duAnId: c.projectId, moTa: `Thay đổi ${c.number} đã gửi bên giao thầu quá ${config.choPhanHoiNgay} ngày chưa có quyết định: ${c.title}`, hetHan: due, muc: level });
    }
  }
  const milestones = (await milestoneRows(scoped, {}, at)).filter((m) => !m.daDat);
  const numbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(milestones.map((m) => m.hopDongId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
  for (const m of milestones) {
    items.push({ loai: 'MOC_HOP_DONG', id: m.id, duAnId: m.projectId, moTa: `Mốc "${m.ten}" của hợp đồng ${numbers.get(m.hopDongId) ?? ''} chưa đạt — ngày hiện hành ${vnDate(m.ngayHienHanh)}${m.soNgayDaGiaHan ? ` (đã gia hạn ${m.soNgayDaGiaHan} ngày)` : ''}`, hetHan: m.ngayHienHanh, muc: reminderLevel(m.ngayHienHanh, at, thresholds) });
  }
  return items;
}
