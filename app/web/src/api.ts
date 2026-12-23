// Gọi API máy chủ. Mã thông báo đăng nhập giữ trong localStorage (tiện cho từng máy; mất thì đăng nhập lại).
// Quyền và che trường đều do máy chủ quyết định (docs/40 mục 5); giao diện chỉ hiển thị kết quả.
import { detachFormFiles, LocalFileUnreadableError } from './offline/upload-body';

export interface HealthStatus {
  trangThai: 'ok';
  coSoDuLieu: 'ok';
  thoiDiem: string;
}

const TOKEN_KEY = 'xaylap368.token';
/** GY-0017: dấu "thẻ này đã đăng xuất", chỉ nằm trong sessionStorage của thẻ. */
const SIGNED_OUT_KEY = 'xaylap368.the-da-dang-xuat';

/*
 * Việc GD-24a (Zalo nhóm Xây lắp 368, 17/12 — mục 2, 3): MÃ THÔNG BÁO THEO TỪNG THẺ.
 * Trước đây mọi thẻ đọc chung localStorage: thẻ A đang hiện chỉ huy trưởng, thẻ B đăng nhập kỹ thuật hiện trường thì yêu cầu của thẻ A
 * đi bằng mã của thẻ B (máy chủ từ chối NHAT_KY_XAC_NHAN, che sản lượng; hàng đợi nháp gửi nhầm người → "Không tìm thấy nhật ký").
 * Nay mỗi thẻ giữ mã của mình (bộ nhớ trang + sessionStorage để tải lại thẻ không đổi người); localStorage chỉ là "lần đăng nhập gần nhất
 * của máy" cho thẻ mới mở. Quyền vẫn do máy chủ quyết định, phần này chỉ bảo đảm thẻ gửi đúng mã của người đang hiện trên thẻ.
 * Góp ý GY-0017 (19/12): thẻ đã đăng xuất (tự bấm, hết phiên, hoặc thẻ khác đăng xuất cùng tài khoản) mà tải lại trang thì trước đây lấy
 * mã chung của máy, tức tự vào tài khoản người khác vừa đăng nhập ở thẻ kia. Nay thẻ đó ở lại màn hình đăng nhập cho tới khi đăng nhập lại.
 */
let tabToken: string | null | undefined; // undefined = chưa đọc

function readStore(store: () => Storage): string | null {
  try {
    return store().getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStore(store: () => Storage, token: string | null): void {
  try {
    if (token) store().setItem(TOKEN_KEY, token);
    else store().removeItem(TOKEN_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ: vẫn dùng được trong phiên hiện tại (bộ nhớ trang).
  }
}

function tabSignedOut(): boolean {
  try {
    return sessionStorage.getItem(SIGNED_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

function markTabSignedOut(signedOut: boolean): void {
  try {
    if (signedOut) sessionStorage.setItem(SIGNED_OUT_KEY, '1');
    else sessionStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ: như writeStore.
  }
}

export function getToken(): string | null {
  if (tabToken === undefined) tabToken = readStore(() => sessionStorage) ?? (tabSignedOut() ? null : readStore(() => localStorage));
  return tabToken;
}

/** Issue #52 mục 04: bộ nhớ tạm theo phiên đăng nhập đăng ký ở đây để bị xóa khi đổi phiên (đăng nhập, đăng xuất, hết phiên 401). */
const sessionListeners = new Set<() => void>();
export function onSessionChange(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

export function setToken(token: string | null): void {
  const previous = getToken();
  if (previous !== token) for (const listener of sessionListeners) listener();
  tabToken = token;
  writeStore(() => sessionStorage, token);
  if (token || previous) markTabSignedOut(!token);
  // GD-24a: đăng xuất chỉ xóa mã chung khi mã đó còn là của thẻ này (thẻ khác có thể vừa đăng nhập người khác).
  if (token || readStore(() => localStorage) === previous) writeStore(() => localStorage, token);
}

/**
 * GD-24a: thẻ khác đăng xuất ĐÚNG tài khoản của thẻ này (mã chung bị xóa, giá trị cũ là mã của thẻ này) thì thẻ này cũng về màn hình
 * đăng nhập. Thẻ khác đăng nhập hay đăng xuất người khác thì thẻ này giữ nguyên người đang hiện.
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== TOKEN_KEY || event.newValue !== null) return;
    const mine = getToken();
    if (!mine || event.oldValue !== mine) return;
    for (const listener of sessionListeners) listener();
    tabToken = null;
    writeStore(() => sessionStorage, null);
    markTabSignedOut(true);
    if (onUnauthorized) onUnauthorized();
  });
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
  }
}

/** Cùng lời với máy chủ (app/server/src/common/upload-errors.ts). */
export const UPLOAD_INCOMPLETE_TEXT =
  'Tệp gửi lên bị thiếu dữ liệu (mạng chập chờn hoặc điện thoại không đọc được ảnh đã lưu). Bấm "Gửi lại"; nếu vẫn lỗi, chụp lại ảnh rồi gửi.';

function messageOf(status: number, body: unknown): string {
  if (body && typeof body === 'object' && 'message' in body) {
    const m = (body as { message: unknown }).message;
    const details = (body as { chiTiet?: unknown }).chiTiet;
    const text = Array.isArray(m) ? m.join('; ') : String(m);
    // GD-24c: máy chủ cũ còn trả câu tiếng Anh của bộ đọc tệp — đổi sang lời dễ hiểu cho công nhân.
    if (/^Multipart:|Unexpected end of (form|file)/.test(text)) return UPLOAD_INCOMPLETE_TEXT;
    return Array.isArray(details) && details.length ? `${text} ${details.join('; ')}` : text;
  }
  if (status === 401) return 'Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.';
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Không tìm thấy dữ liệu.';
  return `Máy chủ trả lỗi ${status}.`;
}

/** Gọi khi máy chủ báo hết phiên (401), để App chuyển về màn hình đăng nhập. */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

/** Số lệnh ghi (gửi dữ liệu, tệp) đang chạy. GY-0020b: còn lệnh ghi thì không tự tải lại trang khi có bản mới. */
let writesInFlight = 0;
export function pendingWrites(): number {
  return writesInFlight;
}

async function request<T>(method: string, path: string, body?: unknown, fetchImpl: typeof fetch = fetch): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    // GD-24c: tệp gửi đi là bản sao trong bộ nhớ (Safari/iOS gửi thân rỗng với tệp nằm trên đĩa — offline/upload-body.ts).
    try {
      payload = await detachFormFiles(body);
    } catch (error) {
      if (error instanceof LocalFileUnreadableError) throw new ApiError(0, error.message, { ma: 'TEP_TRONG_MAY_KHONG_DOC_DUOC' });
      throw error;
    }
  }
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response: Response;
  let text: string;
  if (method !== 'GET') {
    writesInFlight += 1;
    readsInFlight.clear();
  }
  try {
    response = await fetchImpl(`/api${path}`, { method, headers, body: payload });
    text = await response.text();
  } finally {
    if (method !== 'GET') {
      writesInFlight -= 1;
      readsInFlight.clear();
    }
  }
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    if (response.status === 401) {
      for (const listener of sessionListeners) listener();
      if (onUnauthorized) onUnauthorized();
    }
    throw new ApiError(response.status, messageOf(response.status, data), data);
  }
  return data as T;
}

/**
 * Rà soát 23/12: khung trang và nội dung trang cùng hỏi một địa chỉ trong một lúc (nhắc hạn, thông tin người dùng, danh sách dự án) làm máy chủ
 * tính hai lần, trang nặng mở chậm. Lệnh đọc ĐANG CHẠY của cùng người, cùng địa chỉ thì dùng chung một lần gọi. Không giữ kết quả lại: gọi
 * xong là bỏ, và có lệnh ghi nào bắt đầu hay kết thúc thì lần đọc sau luôn gọi mới (không trả số cũ hơn lệnh ghi).
 */
const readsInFlight = new Map<string, { via: typeof fetch; call: Promise<unknown> }>();
function read<T>(path: string): Promise<T> {
  const key = `${getToken() ?? ''} ${path}`;
  const running = readsInFlight.get(key);
  // `via`: hàm gọi mạng bị thay (bài kiểm thử dựng máy chủ khác cho người khác) thì không dùng chung lần gọi của máy chủ cũ.
  if (running && running.via === fetch) return running.call as Promise<T>;
  const call = request<T>('GET', path);
  readsInFlight.set(key, { via: fetch, call });
  const done = () => {
    if (readsInFlight.get(key)?.call === call) readsInFlight.delete(key);
  };
  call.then(done, done);
  return call;
}

export const api = {
  get: <T>(path: string) => read<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  delete: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
};

/** Tải tệp (ví dụ xuất Excel) kèm mã thông báo rồi cho trình duyệt lưu. */
export async function downloadFile(path: string, fileName: string): Promise<void> {
  const token = getToken();
  const response = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) {
    // M32-8b: đọc thân lỗi (nếu là JSON) để hiện đúng lời báo và mã lỗi của máy chủ (ví dụ EXCEL_* khi xuất Excel theo mẫu).
    let data: unknown = null;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    throw new ApiError(response.status, messageOf(response.status, data), data);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Tải tệp từ một yêu cầu POST (gói ảnh hiện trường) rồi cho trình duyệt lưu. */
export async function downloadFilePost(path: string, body: unknown, fileName: string): Promise<void> {
  const token = getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!response.ok) {
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    throw new ApiError(response.status, messageOf(response.status, data), data);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Gọi /api/suc-khoe; ném lỗi tiếng Việt khi máy chủ hoặc cơ sở dữ liệu không phản hồi. */
export async function fetchHealth(fetchImpl: typeof fetch = fetch): Promise<HealthStatus> {
  const response = await fetchImpl('/api/suc-khoe');
  if (!response.ok) {
    throw new Error(`Máy chủ trả lỗi ${response.status}.`);
  }
  return (await response.json()) as HealthStatus;
}

/** Lấy nội dung một tệp (có mã thông báo) để hiện trong trang; trả thêm giá trị một tiêu đề (ví dụ cờ "đã bị thay thế"). */
export async function fetchFileBlob(path: string, headerName?: string): Promise<{ blob: Blob; header: string | null }> {
  const token = getToken();
  const response = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) {
    const text = await response.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    throw new ApiError(response.status, messageOf(response.status, data), data);
  }
  return { blob: await response.blob(), header: headerName ? response.headers.get(headerName) : null };
}
