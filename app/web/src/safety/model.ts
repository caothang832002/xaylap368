// M23-8 (docs/56 mục 6.2): hàm thuần của màn hình an toàn trên điện thoại. Không tự quyết lỗi hay cảnh báo — máy chủ quyết.
export const SAFETY_FIELD_TABS = ['hop-dau-ca', 'su-co', 'kiem-tra', 'giay-phep', 'quet-the'] as const;
export type SafetyFieldTab = (typeof SAFETY_FIELD_TABS)[number];
export const SAFETY_FIELD_TAB_LABELS: Record<SafetyFieldTab, string> = {
  'hop-dau-ca': 'Họp đầu ca',
  'su-co': 'Báo sự cố',
  'kiem-tra': 'Phiếu kiểm tra',
  'giay-phep': 'Giấy phép',
  'quet-the': 'Quét thẻ',
};
export function isSafetyFieldTab(value: string | undefined): value is SafetyFieldTab {
  return (SAFETY_FIELD_TABS as readonly string[]).includes(value ?? '');
}

/** Loại sự cố (cùng mã với máy chủ, safety-event-calc.ts). Suýt xảy ra đặt đầu để báo nhanh. */
export const EVENT_KIND_OPTIONS: [string, string][] = [
  ['SUYT_XAY_RA', 'Suýt xảy ra'],
  ['SO_CUU', 'Sơ cứu'],
  ['TAI_NAN_LAO_DONG', 'Tai nạn lao động'],
  ['SU_CO_THIET_BI', 'Sự cố thiết bị'],
  ['SU_CO_MOI_TRUONG', 'Sự cố môi trường'],
  ['CHAY_NO', 'Cháy, nổ'],
  ['SU_CO_CONG_TRINH', 'Sự cố công trình'],
  ['GIAO_THONG_KHU_VUC_THI_CONG', 'Giao thông khu vực thi công'],
  ['KHAC', 'Khác'],
];

export const RESULT_OPTIONS: [ResultValue, string][] = [
  ['DAT', 'Đạt'],
  ['KHONG_DAT', 'Không đạt'],
  ['KHONG_AP_DUNG', 'Không áp dụng'],
];
export type ResultValue = 'DAT' | 'KHONG_DAT' | 'KHONG_AP_DUNG';

/** Giấy phép còn hiện ở màn hình điện thoại: đang hiệu lực, tạm dừng hoặc quá giờ chưa đóng. */
export const OPEN_PERMIT_STATUSES = ['DA_CAP', 'TAM_DUNG', 'HET_HAN'];
export const PERMIT_STATUS_LABELS: Record<string, string> = { DA_CAP: 'Đang hiệu lực', TAM_DUNG: 'Tạm dừng', HET_HAN: 'Đã quá giờ' };

/** Giờ còn lại tới hết hiệu lực: "còn 2 giờ 15 phút", "đã quá giờ". */
export function remainingText(until: string | null | undefined, now: Date = new Date()): string {
  if (!until) return '';
  const minutes = Math.floor((new Date(until).getTime() - now.getTime()) / 60_000);
  if (Number.isNaN(minutes)) return '';
  if (minutes <= 0) return 'đã quá giờ';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `còn ${hours} giờ ${rest} phút` : `còn ${rest} phút`;
}

/**
 * Mã thẻ từ chuỗi đọc được trên QR: chính mã, hoặc đường dẫn có mã ở đoạn cuối. Mã chỉ gồm chữ không dấu, số, gạch (16–64 ký tự).
 * Không hợp lệ thì trả null (không gọi máy chủ).
 */
export function qrToken(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const last = trimmed.split(/[/#?=]/).filter(Boolean).pop() ?? '';
  return /^[A-Za-z0-9_-]{16,64}$/.test(last) ? last : null;
}

/** Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
export function vnToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Kiểm trước khi đưa phiếu vào hàng đợi: mục chưa chọn kết quả, mục không đạt bắt buộc ảnh mà chưa có ảnh. Máy chủ vẫn kiểm lại khi gửi. */
export function inspectionGaps(
  items: { id: string; thuTu: number; batBuocAnh: boolean }[],
  results: Record<string, ResultValue | undefined>,
  photoCount: Record<string, number>,
): string[] {
  const gaps: string[] = [];
  for (const item of items) {
    const r = results[item.id];
    if (!r) gaps.push(`Mục ${item.thuTu}: chưa chọn kết quả.`);
    else if (r === 'KHONG_DAT' && item.batBuocAnh && !(photoCount[item.id] ?? 0)) gaps.push(`Mục ${item.thuTu}: không đạt phải có ảnh.`);
  }
  return gaps;
}
