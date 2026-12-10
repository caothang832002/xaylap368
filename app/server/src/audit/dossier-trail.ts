// SX-13 (docs/73): dấu vết một hồ sơ đọc từ nhật ký hệ thống (AuditLog). Nhật ký chỉ thêm, không sửa lùi ngày.
// Tóm tắt chỉ lấy vài trường chữ đã liệt kê — trước/sau thô có thể chứa tiền, mã băm, mã người dùng.

export const TRAIL_CAP = 500;

export const TRAIL_KINDS = {
  'tai-lieu': { entity: 'ProjectDocument', loaiNhan: 'Tài liệu' },
  'nghiem-thu': { entity: 'AcceptanceRecord', loaiNhan: 'Biên bản nghiệm thu' },
  'nhat-ky': { entity: 'SiteDiary', loaiNhan: 'Nhật ký thi công' },
  'ky-thanh-toan': { entity: 'PaymentPeriod', loaiNhan: 'Kỳ thanh toán' },
  'hop-dong': { entity: 'Contract', loaiNhan: 'Hợp đồng' },
  'thay-doi': { entity: 'ContractChange', loaiNhan: 'Thay đổi hợp đồng' },
  'ban-ve': { entity: 'Drawing', loaiNhan: 'Bản vẽ' },
  'ho-so-vat-lieu': { entity: 'MaterialDossier', loaiNhan: 'Hồ sơ vật liệu' },
  'de-trinh': { entity: 'Submittal', loaiNhan: 'Đề trình' },
  'ton-tai': { entity: 'SiteIssue', loaiNhan: 'Tồn tại hiện trường' },
  'ban-giao-do-dang': { entity: 'WipHandover', loaiNhan: 'Bàn giao dở dang' },
} as const;

export type TrailKind = keyof typeof TRAIL_KINDS;
export type TrailGroup = 'SUA' | 'DUYET' | 'KY' | 'KHAC';

const KY_EXACT = new Set(['KY', 'TRINH_KY', 'KIEM_CHU_KY', 'TAI_PDF_DA_KY', 'XUAT_PDF', 'GHI_NHAN_KY', 'KY_NGOAI']);
const DUYET_RE = /DUYET|TRA_LAI|TRINH|XAC_NHAN|TU_CHOI|TU_QUYET|PHE_DUYET|DE_NGHI|CHOT/;
const SUA_TOKENS = ['DINH_CHINH', 'BAN_HANH', 'THAY_THE', 'TAI_LEN', 'SUA', 'TAO', 'THEM', 'XOA', 'HUY', 'LAP'];

const ACTION_LABELS: Record<string, string> = {
  TAO: 'Tạo',
  SUA: 'Sửa',
  SUA_SAU_BAN_HANH: 'Sửa sau ban hành',
  TAI_LEN: 'Tải lên',
  THEM_PHIEN_BAN: 'Thêm phiên bản',
  BAN_HANH: 'Ban hành',
  THAY_THE: 'Thay thế',
  GIU_HO_SO: 'Giữ hồ sơ',
  GO_GIU_HO_SO: 'Gỡ giữ hồ sơ',
  DE_NGHI_HUY: 'Đề nghị hủy',
  TRA_LAI_DE_NGHI_HUY: 'Trả lại đề nghị hủy',
  DUYET: 'Duyệt',
  DUYET_CAP: 'Duyệt cấp',
  TRA_LAI: 'Trả lại',
  TRINH: 'Trình',
  TRINH_KY: 'Trình ký',
  TRINH_DUYET: 'Trình duyệt',
  KY: 'Ký',
  GUI_XAC_NHAN: 'Gửi xác nhận',
  XAC_NHAN: 'Xác nhận',
  TU_CHOI: 'Từ chối',
  TU_QUYET: 'Tự quyết',
  CHI_DINH_XEM: 'Chỉ định xem',
  THU_HOI_CHI_DINH: 'Thu hồi chỉ định',
  CHIA_SE_NGOAI: 'Chia sẻ ra ngoài',
  THU_HOI_CHIA_SE: 'Thu hồi chia sẻ',
  XUAT_PDF: 'Xuất PDF',
  TAI_PDF_DA_KY: 'Tải PDF đã ký',
  KIEM_CHU_KY: 'Kiểm chữ ký',
  LAP_VA_TRINH: 'Lập và trình',
  HUY_TEP: 'Hủy tệp',
  DEN_HAN_LUU_TRU: 'Đến hạn lưu trữ',
  TINH_LAI_HAN_LUU: 'Tính lại hạn lưu',
  CHOT: 'Chốt',
  HUY_CHOT: 'Hủy chốt',
  SUA_TONG_HOP: 'Sửa tổng hợp',
  SUA_HAN_THANH_TOAN: 'Sửa hạn thanh toán',
  TAO_PHU_LUC: 'Tạo phụ lục',
  XOA_NHAP: 'Xóa nháp',
  CO_BAN_DINH_CHINH: 'Có bản đính chính',
  GHI_NHAN_KY: 'Ghi nhận ký',
  KY_NGOAI: 'Ký ngoài',
  HUY: 'Hủy',
  XOA: 'Xóa',
  DINH_CHINH: 'Đính chính',
  THEM: 'Thêm',
  LAP: 'Lập',
};

const STATUS_LABELS: Record<string, string> = {
  NHAP: 'Nháp',
  DANG_DUYET: 'Đang duyệt',
  CHO_DUYET: 'Chờ duyệt',
  DA_DUYET: 'Đã duyệt',
  TRA_LAI: 'Trả lại',
  TU_CHOI: 'Từ chối',
  HUY: 'Hủy',
  CHO_KY: 'Chờ ký',
  DA_KY: 'Đã ký',
  CHO_XAC_NHAN: 'Chờ xác nhận',
  DA_XAC_NHAN: 'Đã xác nhận',
  XAC_NHAN: 'Xác nhận',
  HIEN_HANH: 'Hiện hành',
  THAY_THE: 'Thay thế',
  MO: 'Mở',
  DONG: 'Đóng',
  DA_SUA: 'Đã sửa',
  CHOT: 'Đã chốt',
  DA_CHOT: 'Đã chốt',
  DAT: 'Đạt',
  DAT_CO_DIEU_KIEN: 'Đạt có điều kiện',
  KHONG_DAT: 'Không đạt',
};

const FORM_LABELS: Record<string, string> = {
  DUYET_NOI_BO: 'Duyệt nội bộ',
  KY_DIEN_TU: 'Ký điện tử',
  BAN_GIAY_QUET: 'Bản giấy quét',
};

const ROLE_LABELS: Record<string, string> = {
  CHI_HUY_TRUONG: 'Chỉ huy trưởng',
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  DOI_TRUONG: 'Đội trưởng',
  KY_THUAT_HIEN_TRUONG: 'Kỹ thuật hiện trường',
};

const LEVEL_LABELS: Record<string, string> = {
  XEM: 'Xem',
  XEM_TAI: 'Xem và tải',
};

const SAFE_KEYS = ['lyDo', 'yKien', 'ghiChu', 'vaiTro', 'hinhThuc', 'so', 'deNghi', 'nguoiDaiDien', 'quyen', 'choTai'] as const;

const KEY_LABELS: Record<(typeof SAFE_KEYS)[number], string> = {
  lyDo: 'Lý do',
  yKien: 'Ý kiến',
  ghiChu: 'Ghi chú',
  vaiTro: 'Vai trò',
  hinhThuc: 'Hình thức',
  so: 'Số',
  deNghi: 'Đề nghị',
  nguoiDaiDien: 'Người đại diện',
  quyen: 'Quyền',
  choTai: 'Cho tải',
};

export function isTrailKind(value: string): value is TrailKind {
  return Object.prototype.hasOwnProperty.call(TRAIL_KINDS, value);
}

function hasToken(action: string, token: string): boolean {
  return action === token || action.startsWith(`${token}_`) || action.endsWith(`_${token}`) || action.includes(`_${token}_`);
}

/** Nhóm việc để lọc trên màn hình. Ký xét trước duyệt để "trình ký" không rơi vào duyệt. */
export function groupOf(action: string): TrailGroup {
  if (KY_EXACT.has(action) || action.includes('CHU_KY') || /(^|_)KY($|_)/.test(action)) return 'KY';
  if (DUYET_RE.test(action)) return 'DUYET';
  if (SUA_TOKENS.some((token) => hasToken(action, token))) return 'SUA';
  return 'KHAC';
}

export function actionLabel(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  if (/^-?\d{4,}$/.test(action)) return 'Thao tác khác';
  const clean = action.replace(/[^\w.-]/g, '').slice(0, 80);
  return clean ? `Thao tác ${clean}` : 'Thao tác khác';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Bỏ số (tiền có thể nằm trong chữ) và chuỗi toàn chữ số dài. Cắt câu quá dài. */
function textValue(value: unknown): string | null {
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'number' || typeof value === 'bigint') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /^-?\d{4,}$/.test(trimmed)) return null;
  return trimmed.length > 180 ? `${trimmed.slice(0, 180)}…` : trimmed;
}

function statusText(row: Record<string, unknown> | null): string | null {
  if (!row) return null;
  return textValue(row.trangThai ?? row.status);
}

function statusLabel(code: string): string {
  return STATUS_LABELS[code] ?? code;
}

function labeled(key: (typeof SAFE_KEYS)[number], text: string): string {
  if (key === 'hinhThuc') return FORM_LABELS[text] ?? text;
  if (key === 'vaiTro') return ROLE_LABELS[text] ?? text;
  if (key === 'quyen') return LEVEL_LABELS[text] ?? text;
  return text;
}

/** Một câu mô tả việc đã xảy ra. Không có gì an toàn để hiện thì null. */
export function summarizeChange(before: unknown, after: unknown): string | null {
  const earlier = asRecord(before);
  const later = asRecord(after);
  const parts: string[] = [];
  const from = statusText(earlier);
  const to = statusText(later);
  if (from && to && from !== to) parts.push(`Trạng thái: ${statusLabel(from)} → ${statusLabel(to)}`);
  else if (!from && to) parts.push(`Trạng thái: ${statusLabel(to)}`);
  const source = later ?? earlier;
  if (source) {
    for (const key of SAFE_KEYS) {
      if (!(key in source)) continue;
      const text = textValue(source[key]);
      if (!text) continue;
      parts.push(`${KEY_LABELS[key]}: ${labeled(key, text)}`);
    }
  }
  return parts.length ? parts.join('. ') : null;
}
