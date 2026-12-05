// M30-11 (docs/63 mục 3.5, 4.8; PL-17, PL-45 — CHUA-DOI-CHIEU): đường dẫn lịch riêng iCalendar.
// - Mã bí mật 32 byte ngẫu nhiên, chỉ trả một lần lúc tạo; máy chủ chỉ lưu mã băm SHA-256.
// - Mỗi người tối đa một đường dẫn còn hiệu lực; tạo mới = thu hồi cái cũ.
// - Đọc: không thấy, đã thu hồi, tài khoản khóa, tài khoản ngoài, nhân viên DA_NGHI, cấu hình tắt → cùng một kết quả "không có" (404).
//   Quá 60 lần mỗi giờ mỗi đường dẫn → 429. Mỗi lần đọc cập nhật lần đọc gần nhất và số lần đọc; không lưu địa chỉ IP.
// - Nội dung: lịch cá nhân của chủ đường dẫn theo nguồn đã chọn. Không bao giờ có mô tả việc, nội dung biên bản, số tiền,
//   tên người ngoài, loại nghỉ. Mục HAN_CHE, việc riêng tư và mọi mục khi CHI_BAN → "Bận"/"Hạn việc", không địa điểm.
import { createHash, randomBytes } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service.js';
import { lichConfig } from './calendar-config.js';
import { BUSY_TITLE, LEAVE_TITLE, personalCalendar, TASK_DUE_TITLE, type CalendarItem } from './calendar.js';
import { buildIcs, sequenceFrom, type IcsEvent } from './icalendar.js';

export const FEED_READS_PER_HOUR = 60;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type RevokeReason = 'TU_THU_HOI' | 'TAO_MOI' | 'QUAN_TRI' | 'NGHI_VIEC';

export function newFeedSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function hashFeedSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function feedPath(secret: string): string {
  return `/api/lich/ics/${secret}.ics`;
}

/** Tách mã bí mật từ tên tệp `<mã>.ics`. Sai dạng thì null (vẫn trả 404 như mọi lý do khác). */
export function secretFromFile(file: string): string | null {
  const match = /^(.+)\.ics$/.exec(file);
  const secret = match ? match[1] : null;
  return secret && SECRET_PATTERN.test(secret) ? secret : null;
}

type Db = Pick<PrismaService, 'calendarFeedToken'>;

/** Thu hồi mọi đường dẫn còn hiệu lực của một người. Trả số dòng đã thu hồi. */
export async function revokeUserFeeds(db: Db, userId: string, reason: RevokeReason, at = new Date()): Promise<number> {
  const result = await db.calendarFeedToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at, revokedReason: reason } });
  return result.count;
}

/** Nhân viên chuyển sang DA_NGHI: tự thu hồi đường dẫn lịch của tài khoản gắn với hồ sơ (docs/63 mục 4.8). */
export async function revokeFeedsOfEmployee(db: Pick<PrismaService, 'employee' | 'calendarFeedToken'>, employeeId: string): Promise<number> {
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { userId: true } });
  if (!employee?.userId) return 0;
  return revokeUserFeeds(db, employee.userId, 'NGHI_VIEC');
}

export interface FeedEventOptions {
  detail: 'DAY_DU' | 'CHI_BAN';
  dtstamp: Date;
  /** Địa chỉ gốc của phần mềm (APP_BASE_URL). Không có thì không ghi URL. */
  baseUrl?: string | null;
}

/** Chuyển mục lịch cá nhân thành VEVENT theo quy tắc che của docs/63 mục 4.8. */
export function feedEvent(item: CalendarItem, options: FeedEventOptions): IcsEvent {
  const busyOnly = options.detail === 'CHI_BAN' || item.rieng || item.ban;
  let summary = item.tieuDe;
  if (item.nguon === 'HAN_VIEC' && busyOnly) summary = TASK_DUE_TITLE;
  else if (item.nguon === 'NGHI') summary = options.detail === 'CHI_BAN' ? BUSY_TITLE : LEAVE_TITLE;
  else if (busyOnly) summary = BUSY_TITLE;
  const base = options.baseUrl?.replace(/\/+$/, '') ?? '';
  const url = !busyOnly && base && item.duongDan ? `${base}/#/${item.duongDan}` : null;
  const event: IcsEvent = {
    uid: `${item.khoa}@xaylap368`,
    dtstamp: options.dtstamp,
    sequence: sequenceFrom(new Date(item.capNhat)),
    summary,
    location: busyOnly ? null : item.diaDiem,
    url,
  };
  if (item.caNgay && item.tuNgay && item.denNgay) event.allDay = { from: item.tuNgay, to: item.denNgay };
  else if (item.batDau) {
    event.start = new Date(item.batDau);
    event.end = item.ketThuc ? new Date(item.ketThuc) : event.start;
  }
  return event;
}

export type FeedResult = { kind: 'NOT_FOUND' } | { kind: 'TOO_MANY' } | { kind: 'OK'; body: string };

/** Xử lý một lần đọc `GET /lich/ics/<mã>.ics`. */
export async function readFeed(prisma: PrismaService, file: string, now = new Date()): Promise<FeedResult> {
  const notFound: FeedResult = { kind: 'NOT_FOUND' };
  const secret = secretFromFile(file);
  if (!secret) return notFound;
  const config = await lichConfig(prisma);
  if (!config.dongBoRaNgoai) return notFound;
  const token = await prisma.calendarFeedToken.findUnique({ where: { tokenHash: hashFeedSecret(secret) } });
  if (!token || token.revokedAt) return notFound;
  const user = await prisma.user.findUnique({ where: { id: token.userId }, select: { active: true, external: true, personalDataErasedAt: true, employee: { select: { status: true } } } });
  if (!user || !user.active || user.external || user.personalDataErasedAt || user.employee?.status === 'DA_NGHI') return notFound;

  // Giới hạn 60 lần mỗi giờ (cửa sổ cố định một giờ). Cập nhật có điều kiện để hai lần đọc cùng lúc không vượt ngưỡng.
  const windowFresh = token.rateWindowStart && now.getTime() - token.rateWindowStart.getTime() < HOUR_MS;
  if (windowFresh) {
    const counted = await prisma.calendarFeedToken.updateMany({
      where: { id: token.id, revokedAt: null, rateWindowStart: token.rateWindowStart, rateWindowCount: { lt: FEED_READS_PER_HOUR } },
      data: { rateWindowCount: { increment: 1 }, readCount: { increment: 1 }, lastReadAt: now },
    });
    if (counted.count === 0) return { kind: 'TOO_MANY' };
  } else {
    await prisma.calendarFeedToken.update({ where: { id: token.id }, data: { rateWindowStart: now, rateWindowCount: 1, readCount: { increment: 1 }, lastReadAt: now } });
  }

  const range = { from: new Date(now.getTime() - config.ngayTruoc * DAY_MS), to: new Date(now.getTime() + config.ngaySau * DAY_MS) };
  const items = await personalCalendar(prisma, token.userId, range, {
    hop: token.includeMeetings, hanViec: token.includeTasks, nghi: token.includeLeave, ngayLe: false, viecToiGiao: false,
  });
  // Cuộc họp đã trả lời "không tham dự" không đưa ra lịch ngoài.
  const events = items.filter((item) => !item.mo).map((item) => feedEvent(item, { detail: token.detail, dtstamp: now, baseUrl: process.env.APP_BASE_URL ?? null }));
  return { kind: 'OK', body: buildIcs({ name: 'Lịch 368', events }) };
}
