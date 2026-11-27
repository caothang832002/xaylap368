// M10-1 (docs/46 mục M10): đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường — hàm thuần (trạng thái, quá hạn, cấu hình).
// Các ngưỡng và quy tắc riêng của 368 (nhắc trước mấy ngày, loại tồn tại nào người mở không được tự đóng, có buộc ảnh sau sửa
// hay không) là CẤU HÌNH (AppSetting "hien-truong.cau-hinh"), không viết cứng.
import { daysBetween } from '../reminders/reminders.js';

export const FIELDWORK_SETTING_KEY = 'hien-truong.cau-hinh';

export const SUBMITTAL_KINDS = ['BIEN_PHAP_THI_CONG', 'VAT_LIEU', 'BAN_VE_THI_CONG', 'NHA_THAU_PHU', 'KHAC'] as const;
export const SUBMITTAL_RESULTS = ['CHAP_THUAN', 'CHAP_THUAN_CO_Y_KIEN', 'KHONG_CHAP_THUAN', 'TRINH_LAI'] as const;
export const ISSUE_KINDS = ['CHAT_LUONG', 'AN_TOAN', 'MOI_TRUONG', 'KHAC'] as const;
export const ISSUE_SEVERITIES = ['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG'] as const;

export type SubmittalStatus = 'NHAP' | 'CHO_TRA_LOI' | 'CHAP_THUAN' | 'CHAP_THUAN_CO_Y_KIEN' | 'KHONG_CHAP_THUAN' | 'TRINH_LAI' | 'HUY';
export type SubmittalResult = (typeof SUBMITTAL_RESULTS)[number];
export type IssueKind = (typeof ISSUE_KINDS)[number];

export interface FieldworkConfig {
  /** Nhắc trước hạn mấy ngày (đề trình, hỏi đáp, tồn tại). Quá hạn thì luôn nhắc. */
  nhacTruocNgay: number;
  /** Loại tồn tại mà người mở KHÔNG được tự đóng (docs/46: tồn tại chất lượng). */
  loaiKhongTuDong: IssueKind[];
  /** Báo "đã sửa" phải có ít nhất một ảnh sau sửa. */
  batBuocAnhSauSua: boolean;
}

export const DEFAULT_FIELDWORK_CONFIG: FieldworkConfig = { nhacTruocNgay: 2, loaiKhongTuDong: ['CHAT_LUONG'], batBuocAnhSauSua: true };

/** Đọc cấu hình đã lưu; phần thiếu hoặc sai kiểu lấy giá trị mặc định. */
export function fieldworkConfigFrom(value: unknown): FieldworkConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const days = v.nhacTruocNgay;
  const kinds = v.loaiKhongTuDong;
  return {
    nhacTruocNgay: typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= 60 ? days : DEFAULT_FIELDWORK_CONFIG.nhacTruocNgay,
    loaiKhongTuDong: Array.isArray(kinds) ? ISSUE_KINDS.filter((k) => kinds.includes(k)) : [...DEFAULT_FIELDWORK_CONFIG.loaiKhongTuDong],
    batBuocAnhSauSua: typeof v.batBuocAnhSauSua === 'boolean' ? v.batBuocAnhSauSua : DEFAULT_FIELDWORK_CONFIG.batBuocAnhSauSua,
  };
}

/** Trạng thái đề trình sau khi vòng mới nhất có kết quả: trạng thái mang luôn kết quả. */
export function submittalStatusAfter(result: SubmittalResult): SubmittalStatus {
  return result;
}

/** Trình lại được khi bên nhận yêu cầu trình lại hoặc không chấp thuận. Đã chấp thuận thì không trình lại. */
export function canResubmit(status: SubmittalStatus): boolean {
  return status === 'TRINH_LAI' || status === 'KHONG_CHAP_THUAN';
}

/** Số ngày quá hạn (dương là đã quá hạn; 0 là đúng ngày hạn, chưa quá). */
export function overdueDays(dueDate: Date, today: Date): number {
  return Math.max(0, daysBetween(dueDate, today));
}

export type DueLevel = { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number } | null;

/**
 * Mức nhắc của một việc còn chờ: quá hạn thì luôn nhắc; còn trong `nhacTruocNgay` ngày thì nhắc theo mốc đó; xa hơn thì chưa nhắc.
 * Mỗi việc chỉ ra MỘT mục nhắc ở một thời điểm (không nhắc trùng).
 */
export function dueLevel(dueDate: Date, today: Date, remindBeforeDays: number): DueLevel {
  const daysLeft = daysBetween(today, dueDate);
  if (daysLeft < 0) return { kind: 'QUA_HAN', daysLeft };
  return daysLeft <= remindBeforeDays ? { kind: 'MOC', moc: remindBeforeDays, daysLeft } : null;
}

/** Người mở có bị cấm tự đóng tồn tại loại này không (IAM-02 áp cho các loại trong cấu hình). */
export function selfCloseBlocked(kind: IssueKind, creatorId: string | null, closerId: string, config: FieldworkConfig): boolean {
  return Boolean(creatorId) && creatorId === closerId && config.loaiKhongTuDong.includes(kind);
}

export const numberOf = (prefix: string, seq: number) => `${prefix}-${String(seq).padStart(4, '0')}`;
