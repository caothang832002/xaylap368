// M23-5 (docs/56 mục 3.5, 4.5, 4.9; kiểm thử M23 số 7, 9): hàm thuần của sự cố, tai nạn, suýt xảy ra.
// - Báo ngay lãnh đạo: mọi TAI_NAN_LAO_DONG và mức từ ngưỡng cấu hình `anToan.mucSuCoBaoNgay` (luồng nội bộ, không phải quy tắc pháp lý).
// - Mặc định cần điều tra: TAI_NAN_LAO_DONG, SU_CO_CONG_TRINH, CHAY_NO và mức NGHIEM_TRONG trở lên (người tiếp nhận đổi được).
// - Phân loại theo quy định và nghĩa vụ báo cáo đọc tham số quy tắc PL-69 (liên quan PL-36): trống thì không có phân loại, không có
//   nghĩa vụ, không tính hạn — phần mềm KHÔNG tự phân loại tai nạn nặng, chết người hay sự cố công trình cấp nào (CHUA-DOI-CHIEU).
import type { SafetyConfig } from './safety-config.js';
import { EVENT_SEVERITIES } from './safety-config.js';

export const EVENT_KINDS = [
  'SUYT_XAY_RA', 'SO_CUU', 'TAI_NAN_LAO_DONG', 'SU_CO_THIET_BI', 'SU_CO_MOI_TRUONG', 'CHAY_NO', 'SU_CO_CONG_TRINH', 'GIAO_THONG_KHU_VUC_THI_CONG', 'KHAC',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export type EventSeverity = (typeof EVENT_SEVERITIES)[number];

export const EVENT_KIND_LABELS: Record<EventKind, string> = {
  SUYT_XAY_RA: 'Suýt xảy ra',
  SO_CUU: 'Sơ cứu',
  TAI_NAN_LAO_DONG: 'Tai nạn lao động',
  SU_CO_THIET_BI: 'Sự cố thiết bị',
  SU_CO_MOI_TRUONG: 'Sự cố môi trường',
  CHAY_NO: 'Cháy nổ',
  SU_CO_CONG_TRINH: 'Sự cố công trình',
  GIAO_THONG_KHU_VUC_THI_CONG: 'Giao thông khu vực thi công',
  KHAC: 'Khác',
};
export const EVENT_SEVERITY_LABELS: Record<EventSeverity, string> = { NHE: 'Nhẹ', TRUNG_BINH: 'Trung bình', NGHIEM_TRONG: 'Nghiêm trọng', RAT_NGHIEM_TRONG: 'Rất nghiêm trọng' };

/** Chữ hiện cho người không có quyền đọc chi tiết nhạy cảm (PL-17). */
export const RESTRICTED_INJURY_TEXT = 'Có người bị thương — thông tin hạn chế.';

export function numberOfEvent(seq: number): string {
  return `SC-${String(seq).padStart(4, '0')}`;
}

export function severityAtLeast(sev: EventSeverity, threshold: EventSeverity): boolean {
  return EVENT_SEVERITIES.indexOf(sev) >= EVENT_SEVERITIES.indexOf(threshold);
}

/** docs/56 mục 4.5: báo ngay người phụ trách an toàn, chỉ huy trưởng, giám đốc dự án, ban giám đốc. */
export function needsUrgentNotice(config: Pick<SafetyConfig, 'mucSuCoBaoNgay'>, kind: EventKind, severity: EventSeverity): boolean {
  return kind === 'TAI_NAN_LAO_DONG' || severityAtLeast(severity, config.mucSuCoBaoNgay);
}

/** Nội dung thông báo ngay: chỉ số hiệu, loại, mức, dự án, thời điểm — KHÔNG có mô tả hay chi tiết thương tích (PL-17). */
export function urgentNoticeText(e: { number: string; kind: EventKind; severity: EventSeverity; occurredAt: Date }, projectCode: string): string {
  const vn = new Date(e.occurredAt.getTime() + 7 * 3600 * 1000).toISOString();
  const when = `${vn.slice(11, 16)} ngày ${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)}`;
  return `Báo ngay: ${EVENT_KIND_LABELS[e.kind].toLowerCase()} ${e.number} (mức ${EVENT_SEVERITY_LABELS[e.severity].toLowerCase()}) ở dự án ${projectCode} lúc ${when}. Mở sự cố để xem và tiếp nhận.`;
}

/** Mặc định có cần điều tra (docs/56 mục 4.5); người tiếp nhận quyết cuối cùng. */
export function defaultInvestigationRequired(kind: EventKind, severity: EventSeverity): boolean {
  return kind === 'TAI_NAN_LAO_DONG' || kind === 'SU_CO_CONG_TRINH' || kind === 'CHAY_NO' || severityAtLeast(severity, 'NGHIEM_TRONG');
}

/**
 * Điều kiện đóng (luồng nội bộ, docs/56 mục 4.5): cần điều tra mà chưa có kết luận đã duyệt; còn nghĩa vụ báo cáo chưa ghi đã làm;
 * còn hành động khắc phục mở. Trả danh sách lý do (tiếng Việt); rỗng = đóng được. Người có SU_CO_XU_LY đóng kèm lý do thì bỏ qua.
 */
export function closeProblems(s: { investigationRequired: boolean | null; investigationApproved: boolean; openObligations: number; openActions: number }): string[] {
  const out: string[] = [];
  if (s.investigationRequired && !s.investigationApproved) out.push('Sự cố cần điều tra mà chưa có kết luận đã duyệt.');
  if (s.openObligations > 0) out.push(`Còn ${s.openObligations} nghĩa vụ báo cáo chưa ghi đã làm.`);
  if (s.openActions > 0) out.push(`Còn ${s.openActions} hành động khắc phục chưa xong.`);
  return out;
}

export interface RegulatoryClass { ma: string; ten: string }
export interface ObligationDraft { name: string; authority: string | null; dueAt: Date | null }

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Danh mục phân loại theo quy định từ tham số PL-69 (`phanLoaiSuCo: [{ ma, ten }]`); trống = chưa có quy định được nhập. */
export function regulatoryClasses(params: unknown): RegulatoryClass[] {
  const list = params && typeof params === 'object' ? (params as Record<string, unknown>).phanLoaiSuCo : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((x) => {
    const ma = str((x as Record<string, unknown> | null)?.ma);
    const ten = str((x as Record<string, unknown> | null)?.ten);
    return ma ? [{ ma, ten: ten ?? ma }] : [];
  });
}

/**
 * Nghĩa vụ báo cáo từ tham số PL-69 (`nghiaVuBaoCao: [{ ten, coQuanNhan, soGioKeTuKhiXayRa, apChoPhanLoai: [mã] }]`).
 * `apChoPhanLoai` trống = áp cho mọi sự cố đã tiếp nhận; có giá trị thì chỉ khi phân loại của sự cố nằm trong đó.
 * Hạn = thời điểm xảy ra + số giờ; số giờ trống = không tính hạn. Tham số trống → không có dòng nào.
 */
export function obligationsFor(params: unknown, regulatoryClass: string | null, occurredAt: Date): ObligationDraft[] {
  const list = params && typeof params === 'object' ? (params as Record<string, unknown>).nghiaVuBaoCao : null;
  if (!Array.isArray(list)) return [];
  const out: ObligationDraft[] = [];
  for (const raw of list) {
    const x = (raw ?? {}) as Record<string, unknown>;
    const name = str(x.ten);
    if (!name) continue;
    const scope = Array.isArray(x.apChoPhanLoai) ? x.apChoPhanLoai.map(str).filter((v): v is string => Boolean(v)) : [];
    if (scope.length && (!regulatoryClass || !scope.includes(regulatoryClass))) continue;
    const hours = typeof x.soGioKeTuKhiXayRa === 'number' && Number.isFinite(x.soGioKeTuKhiXayRa) && x.soGioKeTuKhiXayRa >= 0 ? x.soGioKeTuKhiXayRa : null;
    out.push({ name, authority: str(x.coQuanNhan), dueAt: hours === null ? null : new Date(occurredAt.getTime() + Math.round(hours * 3600_000)) });
  }
  return out;
}

/** Mức sự việc trong nhật ký M2 tương ứng (gợi ý vào nhật ký — người lập chấp nhận mới vào). */
export function diarySeverityOf(sev: EventSeverity): 'NHE' | 'TRUNG_BINH' | 'NANG' {
  return sev === 'NHE' ? 'NHE' : sev === 'TRUNG_BINH' ? 'TRUNG_BINH' : 'NANG';
}

/** Độ chính xác của nguồn quan sát (phần vạn): xác nhận ÷ (xác nhận + báo sai); chưa có lượt nào thì null. Làm tròn nửa lên. */
export function observationPrecision(confirmed: number, falseAlarms: number): number | null {
  const total = confirmed + falseAlarms;
  return total === 0 ? null : Math.floor((confirmed * 10000 * 2 + total) / (2 * total));
}
