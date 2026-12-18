// Việc GD-25d (góp ý GY-0010 mở lại): bản "tôi là ai" (/api/toi) và danh sách dự án gần nhất, lưu trong máy cho lúc mất mạng.
// Trước đây mất mạng rồi tải lại trang (vuốt xuống, hoặc đóng app mở lại) thì cả trang báo "Chưa kiểm tra được quyền của bạn"
// và ô dự án hiện "Chưa có dự án", dù vỏ ứng dụng và danh mục form nhật ký đã có trong máy.
// - Gắn với đúng tài khoản của mã đăng nhập của thẻ (trường `sub` trong mã, GD-24a mỗi thẻ giữ mã riêng). Mã khác người thì không đọc.
// - Chỉ dùng khi /api/toi lỗi VÌ MẤT MẠNG. Lỗi máy chủ thật (5xx khi có mạng) vẫn chặn như KT-VT-10.
// - Quyền trong bản lưu chỉ để hiển thị và cho lưu nháp trong máy; mọi thứ gửi lên máy chủ vẫn được máy chủ kiểm quyền như cũ.
// - Đăng xuất, hết phiên (401) thì xóa bản lưu của tài khoản đó.
import { getToken } from '../api';
import { tokenUserId } from '../diary/queue';

const PREFIX = 'xaylap368.toi-ngoai-tuyen.';
/** Giữ tối đa vài tài khoản (máy dùng chung), bỏ bản cũ nhất. */
const MAX_ACCOUNTS = 4;

export interface SavedMe<T = Record<string, unknown>> {
  me: T;
  /** Thời điểm lưu (ISO). */
  luc: string;
}

interface Entry {
  me?: Record<string, unknown>;
  luc?: string;
  duAn?: unknown[];
}

/** Chuỗi băm ngắn (không mật mã) để không ghi nguyên mã đăng nhập vào khóa lưu khi mã không có `sub`. */
function fingerprint(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** Khóa tài khoản của mã đăng nhập hiện tại của thẻ; chưa đăng nhập thì null. */
function accountKey(token: string | null = getToken()): string | null {
  if (!token) return null;
  const sub = tokenUserId(token);
  return sub ? `${PREFIX}u:${sub}` : `${PREFIX}t:${fingerprint(token)}`;
}

function read(key: string): Entry | null {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Entry) : null;
  } catch {
    return null;
  }
}

function prune(keep: string): void {
  try {
    const entries: { key: string; luc: string }[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX) && key !== keep) entries.push({ key, luc: read(key)?.luc ?? '' });
    }
    entries.sort((a, b) => b.luc.localeCompare(a.luc));
    for (const old of entries.slice(MAX_ACCOUNTS - 1)) localStorage.removeItem(old.key);
  } catch {
    // Bỏ qua.
  }
}

function write(key: string, change: Entry): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ...(read(key) ?? {}), ...change }));
    prune(key);
  } catch {
    // Hết chỗ lưu hoặc trình duyệt chặn: lần mất mạng sau sẽ báo lỗi như trước.
  }
}

/** Bản lưu có phải của đúng người đang đăng nhập trên thẻ không (mã có `sub` thì đối chiếu với `id`). */
function belongsToToken(me: { id?: unknown } | null | undefined, token: string | null = getToken()): boolean {
  if (!me || !token) return false;
  const sub = tokenUserId(token);
  return !sub || me.id === undefined || me.id === sub;
}

/** Lưu "tôi là ai" vừa tải thành công. Ghi sai người (id khác `sub` của mã) thì không lưu. */
export function saveMe(me: object): void {
  const key = accountKey();
  if (!key || !belongsToToken(me as { id?: unknown })) return;
  write(key, { me: me as Record<string, unknown>, luc: new Date().toISOString() });
}

/** Bản "tôi là ai" lưu gần nhất của tài khoản đang đăng nhập trên thẻ; không có hoặc khác người thì null. */
export function loadSavedMe<T = Record<string, unknown>>(): SavedMe<T> | null {
  const key = accountKey();
  if (!key) return null;
  const entry = read(key);
  if (!entry?.me || !entry.luc || !belongsToToken(entry.me)) return null;
  return { me: entry.me as T, luc: entry.luc };
}

/** Lưu danh sách dự án (ô "Dự án đang làm") của tài khoản đang đăng nhập. */
export function saveProjects(list: unknown[]): void {
  const key = accountKey();
  if (key) write(key, { duAn: list });
}

export function loadSavedProjects<T>(): T[] | null {
  const key = accountKey();
  const list = key ? read(key)?.duAn : undefined;
  return Array.isArray(list) ? (list as T[]) : null;
}

/** Đăng xuất, hết phiên: xóa bản lưu của tài khoản đang đăng nhập trên thẻ (gọi TRƯỚC khi xóa mã). */
export function clearSavedMe(token: string | null = getToken()): void {
  const key = accountKey(token);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Bỏ qua.
  }
}

/** Danh mục cũ (không gắn tài khoản) chỉ được dùng cho "tôi là ai" khi đúng người của mã đăng nhập. */
export function isOwnMe(me: unknown): boolean {
  return belongsToToken(me as { id?: unknown } | null);
}

/** Thời điểm lưu, dạng "HH:mm dd/MM/yyyy" giờ Việt Nam. */
export function savedAtText(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric', hour12: false }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
}
