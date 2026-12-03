// M29-5 (docs/62 mục 3.5, 4.5, kiểm thử 7 số 9): quy tắc thuần của thông báo đẩy.
// Giờ Việt Nam cố định UTC+7. Bài kiểm thử truyền thời điểm cụ thể, không đọc đồng hồ tường.
// Mặc định không đưa nội dung tin vào thông báo (PL-45).

export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DEFAULT_QUIET_FROM = '22:00';
export const DEFAULT_QUIET_TO = '06:00';
export const PUSH_BUNDLE_MS = 30_000;
export const FAKE_PUSH_HOST = 'day-gia-lap.test';
export const PUSH_TITLE = 'Tin nhắn';
export const PUSH_HIDDEN = 'Có tin nhắn mới';

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SECRET_MIN = 8;
const NAME_MAX = 80;
const BODY_MAX = 180;
const LABEL_MAX = 80;
const UA_MAX = 300;

export function parseHHMM(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = HHMM.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Phút trong ngày theo giờ Việt Nam, 0–1439. */
export function vietnamMinutes(at: Date): number {
  const shifted = new Date(at.getTime() + VN_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/**
 * Giờ yên lặng. Hai mốc bằng nhau thì không có khoảng yên lặng.
 * Mốc đầu tính vào, mốc cuối không tính. Khoảng qua đêm khi giờ bắt đầu lớn hơn giờ kết thúc.
 */
export function inQuietHours(at: Date, from: string, to: string): boolean {
  const start = parseHHMM(from);
  const end = parseHHMM(to);
  if (start == null || end == null || start === end) return false;
  const minute = vietnamMinutes(at);
  if (start < end) return minute >= start && minute < end;
  return minute >= start || minute < end;
}

export interface QuietPref {
  scopeKey: string;
  quietFrom: string | null;
  quietTo: string | null;
}

/** Cặp giờ của cuộc, rồi cặp mặc định của người, rồi 22:00–06:00. 00:00–00:00 là cài đặt thật, không rơi xuống mặc định. */
export function resolveQuiet(prefs: readonly QuietPref[], conversationId: string): { from: string; to: string } {
  const pair = (scopeKey: string): { from: string; to: string } | null => {
    const row = prefs.find((item) => item.scopeKey === scopeKey);
    if (!row || parseHHMM(row.quietFrom) == null || parseHHMM(row.quietTo) == null) return null;
    return { from: row.quietFrom!, to: row.quietTo! };
  };
  return pair(conversationId) ?? pair('MAC_DINH') ?? { from: DEFAULT_QUIET_FROM, to: DEFAULT_QUIET_TO };
}

/** exempt: được nhắc tên, hoặc cuộc gọi đến (M29-9). Mức TAT vẫn chặn ở shouldPush. */
export function blockedByQuietHours(at: Date, from: string, to: string, exempt: boolean): boolean {
  if (exempt) return false;
  return inQuietHours(at, from, to);
}

export interface IntentRow {
  id: string;
  userId: string;
  conversationId: string;
  createdAt: Date;
}

/** Gộp các ý định của một người trong một cuộc khi ý định cũ nhất đã đủ tuổi cửa sổ. Mốc đúng cửa sổ không tính. */
export function dueIntentIds(rows: readonly IntentRow[], now: Date, windowMs = PUSH_BUNDLE_MS): string[] {
  const groups = new Map<string, IntentRow[]>();
  for (const row of rows) {
    const key = `${row.userId}|${row.conversationId}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const ids: string[] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const anchor = list[0].createdAt.getTime();
    if (now.getTime() - anchor < windowMs) continue;
    const until = anchor + windowMs;
    for (const row of list) {
      if (row.createdAt.getTime() < until) ids.push(row.id);
    }
  }
  return ids;
}

export interface PushText {
  tieuDe: string;
  noiDung: string;
  cuocTroChuyenId: string;
  anNoiDung: boolean;
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max);
}

/**
 * Chữ đưa vào thông báo. Khi ẩn, một người gửi thì kèm tên; nhiều người thì câu chung.
 * Nếu chuỗi bí mật dài từ 8 ký tự lọt vào JSON thì bỏ cả tên (PL-45).
 * Tọa độ không bao giờ nằm trong thông báo.
 */
export function pushText(input: {
  hideBody: boolean;
  senderNames: readonly string[];
  bodies: readonly string[];
  secrets: readonly string[];
  conversationId: string;
}): PushText {
  const names = [...new Set(input.senderNames.map((name) => name.trim()).filter(Boolean))];
  let noiDung: string;
  if (input.hideBody) {
    noiDung = names.length === 1 ? `Có tin nhắn mới từ ${clip(names[0], NAME_MAX)}` : PUSH_HIDDEN;
  } else {
    const latest = [...input.bodies].reverse().find((body) => body.trim());
    noiDung = latest ? clip(latest, BODY_MAX) : PUSH_HIDDEN;
  }
  const payload: PushText = { tieuDe: PUSH_TITLE, noiDung, cuocTroChuyenId: input.conversationId, anNoiDung: input.hideBody };
  if (!input.hideBody) return payload;
  const json = JSON.stringify(payload);
  const leaked = input.secrets.some((secret) => {
    const text = secret.trim();
    return text.length >= SECRET_MIN && json.includes(text);
  });
  if (!leaked) return payload;
  return { tieuDe: PUSH_TITLE, noiDung: PUSH_HIDDEN, cuocTroChuyenId: input.conversationId, anNoiDung: true };
}

/** Khi được hiện nội dung: nội dung tin, hoặc nhãn vị trí nếu không trùng tọa độ. Không lấy tên tệp. */
export function displayBody(body: string | null | undefined, locationLabel: string | null | undefined, coordinates: readonly string[]): string {
  const text = body?.trim() ?? '';
  if (text) return text;
  const label = locationLabel?.trim() ?? '';
  if (!label) return '';
  const hidden = coordinates.some((item) => {
    const coordinate = item.trim();
    return coordinate.length >= SECRET_MIN && label.includes(coordinate);
  });
  return hidden ? '' : label;
}

export function deviceLabelFromUserAgent(userAgent: string | undefined): string {
  const text = (userAgent ?? '').slice(0, UA_MAX);
  let browser = 'Trình duyệt';
  if (/Edg\//.test(text)) browser = 'Edge';
  else if (/Chrome\//.test(text) || /CriOS\//.test(text)) browser = 'Chrome';
  else if (/Firefox\//.test(text) || /FxiOS\//.test(text)) browser = 'Firefox';
  else if (/Safari\//.test(text)) browser = 'Safari';
  let os = '';
  if (/Windows/.test(text)) os = 'Windows';
  else if (/Android/.test(text)) os = 'Android';
  else if (/iPhone|iPad/.test(text)) os = 'iOS';
  else if (/Macintosh|Mac OS X/.test(text)) os = 'macOS';
  const label = os ? `${browser} trên ${os}` : browser;
  return label.slice(0, LABEL_MAX);
}

export type EndpointKind = 'gia-lap' | 'gia-lap-het-hieu-luc' | 'that';

/** Máy chủ giả lập: đường /het-hieu-luc là địa chỉ hết hiệu lực. Mọi https khác của host đó là gửi được. Không gọi mạng. */
export function classifyEndpoint(endpoint: string): EndpointKind {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return 'that';
  }
  if (url.protocol !== 'https:' || url.hostname !== FAKE_PUSH_HOST) return 'that';
  if (url.pathname.startsWith('/het-hieu-luc')) return 'gia-lap-het-hieu-luc';
  return 'gia-lap';
}

function searchInstant(after: Date, from: string, to: string, wantQuiet: boolean): Date {
  const start = after.getTime() + 31_000;
  const steps = 26 * 60;
  for (let i = 0; i <= steps; i += 1) {
    const at = new Date(start + i * 60_000);
    if (inQuietHours(at, from, to) === wantQuiet) return at;
  }
  throw new Error('Không tìm được thời điểm giờ yên lặng.');
}

/** Thời điểm sau `after` ít nhất 31 giây, nằm trong giờ yên lặng. Hai mốc bằng nhau thì không có điểm nào. */
export function instantInQuietHours(after: Date, from = DEFAULT_QUIET_FROM, to = DEFAULT_QUIET_TO): Date {
  return searchInstant(after, from, to, true);
}

export function instantOutsideQuietHours(after: Date, from = DEFAULT_QUIET_FROM, to = DEFAULT_QUIET_TO): Date {
  return searchInstant(after, from, to, false);
}
