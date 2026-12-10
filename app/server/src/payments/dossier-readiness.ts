// SX-6 (docs/73): bảng "mức sẵn sàng hồ sơ" của các kỳ thanh toán đang mở — thiếu tài liệu gì (theo bộ hồ sơ M4-3), đang ở
// khâu nào và ai đang giữ, giữ bao lâu, quá hạn bao lâu, thời gian duyệt trung bình. Tệp này chỉ có hàm thuần (không truy vấn).
//
// Số ngày "quá hạn" so với NGƯỠNG CẤU HÌNH (`mucSanSangHoSo`), là mặc định hợp lý để lãnh đạo thấy hồ sơ tắc ở đâu, KHÔNG phải
// thời hạn theo quy định hay theo hợp đồng (trừ hạn thanh toán của kỳ do kế toán ghi ở M5-2). 368 sửa bằng cấu hình.
// Bảng chỉ để xem: không chặn, không đổi trạng thái kỳ, không có số tiền.

export const READINESS_SETTING_KEY = 'mucSanSangHoSo';

/** Khâu của kỳ thanh toán đang mở (theo trạng thái M4-2; DA_CHOT, HUY không còn trên bảng). */
export type ReadinessStage = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'DA_GUI' | 'DUOC_CHAP_NHAN';
export const OPEN_STAGES: readonly ReadinessStage[] = ['NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN'];

export const STAGE_TEXT: Record<ReadinessStage, string> = {
  NHAP: 'Đang lập hồ sơ',
  CHO_DUYET: 'Chờ duyệt nội bộ',
  DA_DUYET: 'Đã duyệt, chờ gửi bên giao thầu',
  DA_GUI: 'Đã gửi, chờ bên giao thầu chấp nhận',
  DUOC_CHAP_NHAN: 'Được chấp nhận, chờ kế toán chốt',
};

export interface ReadinessConfig {
  /** Số ngày giữ tối đa ở từng khâu trước khi tính là quá hạn. 0 = không xét quá hạn ở khâu đó. */
  soNgayToiDa: Record<ReadinessStage, number>;
  /** Thời gian duyệt trung bình tính trên các kỳ đã qua khâu đó trong ngần này ngày gần nhất. */
  soNgayXetTrungBinh: number;
  /** SX-6c: số ngày một biên bản nghiệm thu M3 được nằm ở trạng thái chờ ký (tính từ lúc trình ký). 0 = không xét quá hạn. */
  soNgayChoKyNghiemThu: number;
}

/**
 * Mặc định hợp lý (không phải quy định): lập xong hồ sơ trong 10 ngày sau ngày cuối kỳ; mỗi khâu duyệt, gửi, chốt 3–7 ngày;
 * bên giao thầu xem xét 30 ngày khi kỳ chưa có hạn thanh toán do kế toán ghi.
 */
export function defaultReadinessConfig(): ReadinessConfig {
  return { soNgayToiDa: { NHAP: 10, CHO_DUYET: 3, DA_DUYET: 3, DA_GUI: 30, DUOC_CHAP_NHAN: 7 }, soNgayXetTrungBinh: 180, soNgayChoKyNghiemThu: DEFAULT_ACCEPTANCE_SIGN_DAYS };
}

/**
 * SX-6c: mặc định hợp lý (không phải quy định) cho khâu biên bản nghiệm thu chờ ký — 5 ngày từ lúc trình ký đủ để chỉ huy
 * trưởng, tư vấn giám sát, chủ đầu tư ký; quá thì hồ sơ thanh toán của kỳ có nguy cơ thiếu biên bản. 368 sửa bằng cấu hình.
 */
export const DEFAULT_ACCEPTANCE_SIGN_DAYS = 5;

const DAY_MS = 86_400_000;

/** Số ngày trọn giữa hai thời điểm (làm tròn xuống, không âm). */
export function wholeDays(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / DAY_MS));
}

export interface PeriodTimes {
  status: string;
  toDate: Date;
  createdAt: Date;
  submittedAt: Date | null;
  approvedAt: Date | null;
  sentDate: Date | null;
  acceptedAt: Date | null;
  /** Hạn thanh toán do kế toán ghi tay (M5-2), nếu có. */
  paymentDueDate: Date | null;
}

export function isOpenStage(status: string): status is ReadinessStage {
  return (OPEN_STAGES as readonly string[]).includes(status);
}

/**
 * Mốc bắt đầu giữ ở khâu hiện tại. Đang lập: tính từ ngày cuối kỳ (hồ sơ phải lập sau khi hết kỳ), hoặc ngày tạo kỳ nếu tạo
 * muộn hơn. Chờ duyệt: lúc cấp duyệt hiện tại bắt đầu chờ (nếu có phiên duyệt), không thì lúc trình. Các khâu sau: lúc chuyển khâu.
 */
export function stageStart(p: PeriodTimes, levelStartedAt: Date | null): Date {
  switch (p.status) {
    case 'NHAP':
      return p.createdAt.getTime() > p.toDate.getTime() ? p.createdAt : p.toDate;
    case 'CHO_DUYET':
      return levelStartedAt ?? p.submittedAt ?? p.createdAt;
    case 'DA_DUYET':
      return p.approvedAt ?? p.submittedAt ?? p.createdAt;
    case 'DA_GUI':
      return p.sentDate ?? p.approvedAt ?? p.createdAt;
    case 'DUOC_CHAP_NHAN':
      return p.acceptedAt ?? p.sentDate ?? p.createdAt;
    default:
      return p.createdAt;
  }
}

/** Hạn của khâu hiện tại: đã gửi mà kế toán đã ghi hạn thanh toán (M5-2) thì dùng hạn đó; còn lại = mốc bắt đầu + số ngày cấu hình. */
export function stageDue(p: PeriodTimes, start: Date, cfg: ReadinessConfig): { han: Date | null; nguon: 'HAN_THANH_TOAN' | 'CAU_HINH' | null } {
  if (p.status === 'DA_GUI' && p.paymentDueDate) return { han: p.paymentDueDate, nguon: 'HAN_THANH_TOAN' };
  const days = isOpenStage(p.status) ? cfg.soNgayToiDa[p.status] : 0;
  if (!days) return { han: null, nguon: null };
  return { han: new Date(start.getTime() + days * DAY_MS), nguon: 'CAU_HINH' };
}

export interface ReadinessTiming {
  batDauGiu: Date;
  soNgayGiu: number;
  han: Date | null;
  nguonHan: 'HAN_THANH_TOAN' | 'CAU_HINH' | null;
  soNgayQuaHan: number;
  quaHan: boolean;
}

export function readinessTiming(p: PeriodTimes, levelStartedAt: Date | null, cfg: ReadinessConfig, now: Date): ReadinessTiming {
  const batDauGiu = stageStart(p, levelStartedAt);
  const due = stageDue(p, batDauGiu, cfg);
  const late = due.han !== null && now.getTime() > due.han.getTime();
  return { batDauGiu, soNgayGiu: wholeDays(batDauGiu, now), han: due.han, nguonHan: due.nguon, soNgayQuaHan: late ? Math.max(1, wholeDays(due.han!, now)) : 0, quaHan: late };
}

/** Một khoảng thời gian duyệt mẫu (từ … đến …); thiếu mốc thì bỏ. */
export interface Span {
  from: Date | null;
  to: Date | null;
}

/**
 * Thời gian trung bình (ngày, một chữ số lẻ — chỉ để hiển thị, không phải số nghiệp vụ) của các khoảng kết thúc trong
 * [now − soNgayXet, now]. Không có mẫu nào thì null.
 */
export function averageDays(spans: readonly Span[], now: Date, windowDays: number): { soNgay: number | null; soKy: number } {
  const since = now.getTime() - windowDays * DAY_MS;
  const ms = spans
    .filter((s): s is { from: Date; to: Date } => s.from !== null && s.to !== null && s.to.getTime() >= s.from.getTime() && s.to.getTime() >= since && s.to.getTime() <= now.getTime())
    .map((s) => s.to.getTime() - s.from.getTime());
  if (ms.length === 0) return { soNgay: null, soKy: 0 };
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length / DAY_MS;
  return { soNgay: Math.round(mean * 10) / 10, soKy: ms.length };
}

export interface ReadinessRowInput {
  thieu: string[];
  timing: ReadinessTiming;
}

/** Thứ tự trên bảng: quá hạn nhiều nhất lên đầu, rồi thiếu nhiều tài liệu, rồi giữ lâu nhất. */
export function compareReadiness(a: ReadinessRowInput, b: ReadinessRowInput): number {
  return b.timing.soNgayQuaHan - a.timing.soNgayQuaHan || b.thieu.length - a.thieu.length || b.timing.soNgayGiu - a.timing.soNgayGiu;
}

export function summarize(rows: readonly ReadinessRowInput[]) {
  return {
    tongKy: rows.length,
    kyDuHoSo: rows.filter((r) => r.thieu.length === 0).length,
    kyThieuHoSo: rows.filter((r) => r.thieu.length > 0).length,
    kyQuaHan: rows.filter((r) => r.timing.quaHan).length,
  };
}

// ------------------------------------------------------------ SX-6c: gói hồ sơ nghiệm thu (biên bản M3 chờ ký)

/**
 * Thời gian chờ ký của một biên bản nghiệm thu: tính từ lúc trình ký lần hiện tại (không có thì lúc lập); hạn = mốc + số ngày
 * cấu hình `soNgayChoKyNghiemThu` (0 = không xét). Cùng cách tính "quá hạn" với kỳ thanh toán (vừa quá vài giờ vẫn là 1 ngày).
 */
export function acceptanceWaitTiming(submittedAt: Date | null, createdAt: Date, days: number, now: Date): ReadinessTiming {
  const batDauGiu = submittedAt ?? createdAt;
  const han = days > 0 ? new Date(batDauGiu.getTime() + days * DAY_MS) : null;
  const late = han !== null && now.getTime() > han.getTime();
  return { batDauGiu, soNgayGiu: wholeDays(batDauGiu, now), han, nguonHan: han ? 'CAU_HINH' : null, soNgayQuaHan: late ? Math.max(1, wholeDays(han!, now)) : 0, quaHan: late };
}

export function summarizeAcceptance(rows: readonly ReadinessRowInput[]) {
  return { tongBienBan: rows.length, bienBanQuaHan: rows.filter((r) => r.timing.quaHan).length };
}
