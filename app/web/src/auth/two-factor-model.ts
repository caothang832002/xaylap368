// VC-4b (docs/74; API VC-4 ở app/server/src/auth/two-factor.controller.ts): kiểu dữ liệu và hàm thuần của màn hình xác thực hai lớp.
// Giao diện không tự quyết ai bắt buộc dùng hai lớp: máy chủ trả `batBuoc`, `canCaiHaiLop`; ở đây chỉ hiển thị và dựng tham số.

export type TwoFactorMethod = 'TOTP' | 'EMAIL';

/** Trả về của POST /dang-nhap: mã thông báo thường, mã chỉ để cài hai lớp, hoặc lượt hỏi mã lớp hai. */
export type LoginResult =
  | { token: string; canCaiHaiLop?: true; boQuaHaiLop?: true; nguoiDung?: { id: string; hoTen: string } }
  | {
      canMaHaiLop: true;
      maThuThach: string;
      phuongThuc: TwoFactorMethod;
      daGuiEmail?: boolean;
      guiToi?: string;
      /** VC-4c: số ngày ghi nhớ máy; 0 hoặc không có là không hiện ô "Ghi nhớ máy này". */
      soNgayGhiNhoMay?: number;
      nguoiDung?: { id: string; hoTen: string };
    };

/** POST /dang-nhap/hai-lop */
export interface LoginVerified {
  token: string;
  soMaKhoiPhucConLai?: number;
  /** VC-4c: thẻ máy (chỉ trả một lần khi chọn ghi nhớ). */
  theMay?: string;
  hanGhiNho?: string;
}

export type LoginChallenge = Extract<LoginResult, { canMaHaiLop: true }>;

/** GET /toi/hai-lop */
export interface TwoFactorStatus {
  daBat: boolean;
  phuongThuc: TwoFactorMethod | null;
  email: string | null;
  batBuoc: boolean;
  emailDungDuoc: boolean;
  soMaKhoiPhucConLai: number;
  chiDeCaiDat: boolean;
  /** VC-4c */
  soNgayGhiNhoMay?: number;
  soMayGhiNho?: number;
}

/** VC-4c: GET /toi/hai-lop/may */
export interface TrustedDeviceRow {
  id: string;
  tenMay: string;
  ghiNhoLuc: string;
  dungLanCuoi: string;
  hetHan: string;
  conHieuLuc: boolean;
}

/** POST /toi/hai-lop/bat-dau */
export type SetupStart = { phuongThuc: 'TOTP'; khoaBiMat: string; duongDan: string } | { phuongThuc: 'EMAIL'; maThuThach: string; guiToi?: string };

/** POST /toi/hai-lop/xac-nhan */
export interface SetupConfirmed {
  daBat: true;
  phuongThuc: TwoFactorMethod;
  maKhoiPhuc: string[];
  token?: string;
}

/** GET/PUT /cai-dat/hai-lop */
export interface TwoFactorConfigView {
  batBuocQuanTri: boolean;
  batBuocTaiKhoanNgoai: boolean;
  choPhepEmail: boolean;
  tenHienThi: string;
  /** VC-4c: 0–90, 0 là tắt ghi nhớ máy. */
  soNgayGhiNhoMay?: number;
  emailSanSang?: boolean;
}

/** GET /cai-dat/hai-lop/nguoi-dung */
export interface TwoFactorUserRow {
  id: string;
  tenDangNhap: string;
  hoTen: string;
  taiKhoanNgoai: boolean;
  batBuoc: boolean;
  daBat: boolean;
  phuongThuc: TwoFactorMethod | null;
  batLuc: string | null;
  soMaKhoiPhucConLai: number;
  /** VC-4c */
  soMayGhiNho?: number;
}

export const METHOD_LABELS: Record<TwoFactorMethod, string> = { TOTP: 'Ứng dụng sinh mã', EMAIL: 'Mã gửi email' };

export function isChallenge(result: LoginResult): result is LoginChallenge {
  return 'canMaHaiLop' in result && result.canMaHaiLop === true;
}

/** Lời dặn ở bước nhập mã của đăng nhập, theo cách nhận mã. */
export function challengeHint(c: Pick<LoginChallenge, 'phuongThuc' | 'daGuiEmail' | 'guiToi'>): string {
  if (c.phuongThuc === 'TOTP') return 'Mở ứng dụng sinh mã trên điện thoại và nhập mã 6 số đang hiện.';
  if (c.daGuiEmail) return `Đã gửi mã 6 số tới ${c.guiToi ?? 'email đã đăng ký'}. Mã dùng được trong ít phút.`;
  return 'Chưa gửi được thư chứa mã. Anh/chị nhập một mã khôi phục, hoặc báo quản trị.';
}

/** Mã người dùng gõ: bỏ khoảng trắng hai đầu; mã 6 số thì bỏ cả khoảng trắng giữa (ứng dụng hay hiện "123 456"). */
export function normalizeCode(raw: string): string {
  const t = raw.trim();
  const digits = t.replace(/\s+/g, '');
  return /^\d{6}$/.test(digits) ? digits : t;
}

/** Câu trạng thái trên trang Bảo mật tài khoản. */
export function statusText(s: TwoFactorStatus): string {
  if (!s.daBat) return s.batBuoc ? 'Chưa bật. Tài khoản của anh/chị bắt buộc dùng xác thực hai lớp.' : 'Chưa bật.';
  const how = s.phuongThuc ? METHOD_LABELS[s.phuongThuc].toLowerCase() : '';
  return `Đang bật — nhận mã bằng ${how}${s.email ? ` (${s.email})` : ''}. Còn ${s.soMaKhoiPhucConLai} mã khôi phục.`;
}

/** Nội dung tệp chữ để người dùng lưu mã khôi phục. */
export function recoveryCodesText(codes: string[], appName: string): string {
  return [`Mã khôi phục xác thực hai lớp — ${appName}`, 'Mỗi mã chỉ dùng được một lần. Cất nơi an toàn, không gửi cho ai.', '', ...codes, ''].join('\n');
}

// Cờ "đăng nhập xong nhưng phải cài hai lớp" giữ trong máy cùng mã thông báo, để tải lại trang vẫn vào thẳng trang cài.
const SETUP_KEY = 'xaylap368.caiHaiLop';

export function isSetupPending(): boolean {
  try {
    return localStorage.getItem(SETUP_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSetupPending(pending: boolean): void {
  try {
    if (pending) localStorage.setItem(SETUP_KEY, '1');
    else localStorage.removeItem(SETUP_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ: máy chủ vẫn chặn mọi đường ngoài trang cài.
  }
}

/** Câu tóm tắt cho quản trị: bao nhiêu người bắt buộc mà chưa cài. */
export function overviewSummary(rows: TwoFactorUserRow[]): string {
  const on = rows.filter((r) => r.daBat).length;
  const missing = rows.filter((r) => r.batBuoc && !r.daBat).length;
  return `${on}/${rows.length} người đã bật.${missing ? ` ${missing} người bắt buộc nhưng chưa cài (sẽ phải cài ở lần đăng nhập kế tiếp).` : ''}`;
}

// ------------------------------------------------------------ VC-4c (docs/74 mục VC-4c): ghi nhớ máy quen

export const REMEMBER_DAYS_MAX = 90;

/** Mã người dùng gõ là mã khôi phục (có chữ cái) — khi đó không hiện ô ghi nhớ máy. */
export function isRecoveryCodeInput(raw: string): boolean {
  return /[A-Za-z]/.test(raw);
}

export function rememberLabel(days: number): string {
  return `Ghi nhớ máy này ${days} ngày`;
}

/**
 * Thẻ máy giữ trong trình duyệt, khóa `xaylap368.may-quen`, dạng { tên đăng nhập: thẻ } để máy dùng chung vẫn nhớ riêng từng người.
 * Máy chủ chỉ giữ băm và tự kiểm đúng người, còn hạn; ở đây chỉ cất và gửi lại. Mọi lần đọc, ghi bọc try/catch.
 */
const DEVICE_KEY = 'xaylap368.may-quen';

function readDeviceMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

function writeDeviceMap(map: Record<string, string>): void {
  try {
    if (Object.keys(map).length) localStorage.setItem(DEVICE_KEY, JSON.stringify(map));
    else localStorage.removeItem(DEVICE_KEY);
  } catch {
    // Trình duyệt chặn lưu trữ: lần sau hỏi mã như thường.
  }
}

export function getDeviceToken(username: string): string | undefined {
  return readDeviceMap()[username.trim().toLowerCase()];
}

export function setDeviceToken(username: string, token: string | null): void {
  const map = readDeviceMap();
  const key = username.trim().toLowerCase();
  if (token) map[key] = token;
  else delete map[key];
  writeDeviceMap(map);
}

/** Câu tóm tắt danh sách máy ghi nhớ trên trang Bảo mật tài khoản. */
export function devicesSummary(rows: TrustedDeviceRow[], days: number | undefined): string {
  if (days === 0) return 'Công ty đã tắt ghi nhớ máy: lần đăng nhập nào cũng phải nhập mã.';
  if (!rows.length) return 'Chưa ghi nhớ máy nào. Khi đăng nhập, chọn ô "Ghi nhớ máy này" để lần sau trên máy đó không phải nhập mã.';
  return `${rows.length} máy đã ghi nhớ. Đăng nhập trên các máy này chỉ cần mật khẩu cho tới khi hết hạn.`;
}
