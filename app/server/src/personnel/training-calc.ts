// M19-7b (docs/52 mục 3.7, 4.9; kiểm thử M19 số 16 — phần đào tạo): hàm thuần của đào tạo.
// - Ngày buổi: ngày theo giờ Việt Nam (UTC+7) của giờ bắt đầu.
// - Hạn chứng chỉ sinh từ khóa = ngày buổi + số tháng hiệu lực (khóa ghi). Ngày không có trong tháng đích thì lấy ngày cuối tháng
//   (31/01 + 1 tháng = 28/02 hoặc 29/02). Khóa không ghi số tháng → chứng chỉ không hạn.
// - Kế hoạch năm so với thực hiện theo quý: số người dự kiến / số người đã học (có mặt), kinh phí dự kiến / thực tế (đồng, số nguyên).

const VN_OFFSET_MS = 7 * 3_600_000;

/** Ngày (00:00 UTC) theo giờ Việt Nam của một thời điểm. */
export function vnDay(at: Date): Date {
  const shifted = new Date(at.getTime() + VN_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/** Cộng số tháng; ngày vượt cuối tháng đích thì lấy ngày cuối tháng. */
export function addMonths(day: Date, months: number): Date {
  const y = day.getUTCFullYear();
  const m = day.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day.getUTCDate(), lastDay)));
}

/** Hạn chứng chỉ sinh từ khóa đào tạo (null = không hạn). */
export function trainingCertificateExpiry(sessionStart: Date, validityMonths: number | null): Date | null {
  if (validityMonths === null || validityMonths === undefined) return null;
  return addMonths(vnDay(sessionStart), validityMonths);
}

/** Quý (1–4) theo giờ Việt Nam. */
export function quarterOf(at: Date): number {
  return Math.floor(vnDay(at).getUTCMonth() / 3) + 1;
}

export interface PlanLineLike {
  id: string;
  plannedQuarter: number;
  plannedCount: number;
  plannedBudget: bigint;
  status: string;
}

export interface SessionLike {
  planLineId: string | null;
  startAt: Date;
  actualCost: bigint;
  presentCount: number;
}

export interface QuarterRow {
  quy: number;
  soNguoiDuKien: number;
  soNguoiDaHoc: number;
  kinhPhiDuKien: string;
  kinhPhiThucTe: string;
}

/**
 * Kế hoạch – thực hiện theo quý. Dòng kế hoạch HUY không tính dự kiến. Thực hiện tính theo quý của ngày buổi (không theo quý dự kiến),
 * chỉ các buổi gắn dòng kế hoạch của năm đó; buổi ngoài kế hoạch đếm riêng ở `ngoaiKeHoach`.
 */
export function planVersusActual(lines: readonly PlanLineLike[], sessions: readonly SessionLike[]): { theoQuy: QuarterRow[]; ngoaiKeHoach: { soBuoi: number; soNguoiDaHoc: number; kinhPhiThucTe: string } } {
  const rows = [1, 2, 3, 4].map((quy) => ({ quy, soNguoiDuKien: 0, soNguoiDaHoc: 0, kinhPhiDuKien: 0n, kinhPhiThucTe: 0n }));
  const planned = new Set<string>();
  for (const l of lines) {
    planned.add(l.id);
    if (l.status === 'HUY') continue;
    const r = rows[l.plannedQuarter - 1];
    if (!r) continue;
    r.soNguoiDuKien += l.plannedCount;
    r.kinhPhiDuKien += l.plannedBudget;
  }
  const outside = { soBuoi: 0, soNguoiDaHoc: 0, kinhPhiThucTe: 0n };
  for (const s of sessions) {
    if (!s.planLineId || !planned.has(s.planLineId)) {
      outside.soBuoi += 1;
      outside.soNguoiDaHoc += s.presentCount;
      outside.kinhPhiThucTe += s.actualCost;
      continue;
    }
    const r = rows[quarterOf(s.startAt) - 1]!;
    r.soNguoiDaHoc += s.presentCount;
    r.kinhPhiThucTe += s.actualCost;
  }
  return {
    theoQuy: rows.map((r) => ({ quy: r.quy, soNguoiDuKien: r.soNguoiDuKien, soNguoiDaHoc: r.soNguoiDaHoc, kinhPhiDuKien: r.kinhPhiDuKien.toString(), kinhPhiThucTe: r.kinhPhiThucTe.toString() })),
    ngoaiKeHoach: { soBuoi: outside.soBuoi, soNguoiDaHoc: outside.soNguoiDaHoc, kinhPhiThucTe: outside.kinhPhiThucTe.toString() },
  };
}
