// M30-11 (docs/63 mục 4.8): bộ sinh iCalendar tự viết theo RFC 5545 (không thêm thư viện).
// - Dòng kết thúc CRLF; dòng dài hơn 75 byte (UTF-8) gập bằng CRLF + một dấu cách, không cắt giữa một ký tự nhiều byte.
// - Chữ (TEXT) thoát `\` `;` `,` và xuống dòng; bỏ ký tự điều khiển.
// - Múi giờ Asia/Ho_Chi_Minh (UTC+7, không đổi giờ mùa hè) kèm VTIMEZONE.
// Không chứa logic chọn mục — xem calendar.ts / calendar-feed.ts.

export const ICS_TZID = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MAX_OCTETS = 75;

export interface IcsEvent {
  uid: string;
  /** Thời điểm sinh tệp (UTC). */
  dtstamp: Date;
  sequence: number;
  summary: string;
  location?: string | null;
  url?: string | null;
  /** Sự kiện cả ngày: ngày đầu và ngày cuối (gồm cả ngày cuối), YYYY-MM-DD. */
  allDay?: { from: string; to: string };
  /** Sự kiện có giờ. */
  start?: Date;
  end?: Date;
}

export interface IcsCalendar {
  name: string;
  events: IcsEvent[];
}

/** Thoát chữ theo RFC 5545 mục 3.3.11. */
export function escapeText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/** Gập một dòng nội dung thành các dòng ≤ 75 byte (mục 3.1). Dòng tiếp theo bắt đầu bằng một dấu cách (tính vào 75 byte). */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = MAX_OCTETS;
  for (const char of line) {
    const bytes = Buffer.byteLength(char, 'utf8');
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = MAX_OCTETS - 1;
    }
    current += char;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** YYYYMMDDTHHMMSSZ (UTC). */
export function utcStamp(instant: Date): string {
  return `${instant.getUTCFullYear()}${pad(instant.getUTCMonth() + 1)}${pad(instant.getUTCDate())}T${pad(instant.getUTCHours())}${pad(instant.getUTCMinutes())}${pad(instant.getUTCSeconds())}Z`;
}

/** Giờ địa phương Việt Nam, YYYYMMDDTHHMMSS (đi kèm TZID). */
export function vnLocalStamp(instant: Date): string {
  const local = new Date(instant.getTime() + VN_OFFSET_MS);
  return `${local.getUTCFullYear()}${pad(local.getUTCMonth() + 1)}${pad(local.getUTCDate())}T${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}${pad(local.getUTCSeconds())}`;
}

function dateValue(iso: string): string {
  return iso.replace(/-/g, '');
}

function nextDay(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Số thứ tự sửa (SEQUENCE) từ thời điểm sửa gần nhất: số phút kể từ 01/01/2026, không âm, tăng khi đối tượng bị sửa (gồm đổi giờ). */
export function sequenceFrom(updatedAt: Date): number {
  const base = Date.UTC(2026, 0, 1);
  return Math.max(0, Math.floor((updatedAt.getTime() - base) / 60_000));
}

const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  `TZID:${ICS_TZID}`,
  'BEGIN:STANDARD',
  'DTSTART:19700101T000000',
  'TZOFFSETFROM:+0700',
  'TZOFFSETTO:+0700',
  'TZNAME:+07',
  'END:STANDARD',
  'END:VTIMEZONE',
];

function eventLines(event: IcsEvent): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${event.uid}`, `DTSTAMP:${utcStamp(event.dtstamp)}`, `SEQUENCE:${Math.max(0, Math.floor(event.sequence))}`];
  if (event.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${dateValue(event.allDay.from)}`);
    lines.push(`DTEND;VALUE=DATE:${dateValue(nextDay(event.allDay.to))}`);
  } else if (event.start) {
    const end = event.end && event.end.getTime() >= event.start.getTime() ? event.end : event.start;
    lines.push(`DTSTART;TZID=${ICS_TZID}:${vnLocalStamp(event.start)}`);
    lines.push(`DTEND;TZID=${ICS_TZID}:${vnLocalStamp(end)}`);
  }
  lines.push(`SUMMARY:${escapeText(event.summary)}`);
  if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
  // URL là kiểu URI, không thoát như chữ; chỉ nhận http(s) không có khoảng trắng.
  if (event.url && /^https?:\/\/\S+$/.test(event.url)) lines.push(`URL:${event.url}`);
  lines.push('TRANSP:OPAQUE', 'END:VEVENT');
  return lines;
}

/** Sinh toàn bộ tệp .ics. */
export function buildIcs(calendar: IcsCalendar): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Xay lap 368//Lich//VI',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendar.name)}`,
    `X-WR-TIMEZONE:${ICS_TZID}`,
    ...VTIMEZONE,
    ...calendar.events.flatMap(eventLines),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
