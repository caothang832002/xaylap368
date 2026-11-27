// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): hàm thuần của màn hình tổng quan — cộng số của các dự án thành số toàn công ty.
// - Tiền là số nguyên đồng (bigint), không qua số thực.
// - Số bị che vì người xem thiếu quyền ở một dự án là `null`: KHÔNG coi là 0. Tổng chỉ cộng các dự án xem được và ghi rõ có bao
//   nhiêu dự án không cộng được, để người xem không tưởng đó là số của cả công ty.
import type { Money } from '../money/money.js';

/** Các số tiền của một dự án; `null` = người xem không được xem số này ở dự án đó. */
export interface OverviewMoney {
  /** Giá trị hợp đồng nhận thầu, chỉ phần việc của 368 (CON-02). */
  giaTriHopDong368: Money;
  daNghiemThu368: Money | null;
  daXuatHoaDon368: Money | null;
  daThu368: Money | null;
  conPhaiThu368: Money | null;
  phaiThuQuaHan368: Money | null;
  conPhaiTra: Money | null;
  phaiTraQuaHan: Money | null;
  /** Tạm ứng đã nhận của chủ đầu tư còn chưa bị thu hồi (phần của 368). */
  tamUngNhanChuaThuHoi368: Money;
  /** Tạm ứng đã cấp cho thầu phụ còn chưa thu hồi; null khi không được xem đơn giá giao thầu. */
  tamUngGiaoChuaThuHoi: Money | null;
  /**
   * M11-7 (docs/47 mục 10): giá trị ĐỀ NGHỊ của các phát sinh đã trình mà chưa có quyết định, của các hợp đồng nhận thầu — cùng số với
   * ô "Phát sinh chờ chấp thuận" của sổ thay đổi (cả hợp đồng, chưa tách phần 368 vì thay đổi không ghi theo thành viên liên danh).
   */
  phatSinhChoChapThuan: Money;
}

export interface OverviewCounts {
  baoLanhSapHetHan: number;
  baoLanhQuaHan: number;
  nhatKyChoXacNhan: number;
  nhatKyQuaHanXacNhan: number;
  /** null = người xem không có quyền xem kho ở dự án đó. */
  vuotDinhMucCanhBao: number | null;
  vuotDinhMucCanDuyet: number | null;
  /** M11-7: số phát sinh, số gia hạn đã trình chưa có quyết định (hợp đồng nhận thầu) và tổng số ngày gia hạn đề nghị của chúng. */
  soPhatSinhChoChapThuan: number;
  giaHanChoChapThuan: number;
  soNgayGiaHanChoChapThuan: number;
  /** M11-7: mốc hợp đồng chưa đạt mà đã qua ngày hiện hành (ngày gốc + gia hạn đã chấp thuận) — cùng cách tính với thẻ Mốc và nhắc hạn. */
  mocQuaHan: number;
}

export type OverviewRow = OverviewMoney & OverviewCounts;

export const MONEY_KEYS = ['giaTriHopDong368', 'daNghiemThu368', 'daXuatHoaDon368', 'daThu368', 'conPhaiThu368', 'phaiThuQuaHan368', 'conPhaiTra', 'phaiTraQuaHan', 'tamUngNhanChuaThuHoi368', 'tamUngGiaoChuaThuHoi', 'phatSinhChoChapThuan'] as const satisfies readonly (keyof OverviewMoney)[];
export const COUNT_KEYS = ['baoLanhSapHetHan', 'baoLanhQuaHan', 'nhatKyChoXacNhan', 'nhatKyQuaHanXacNhan', 'vuotDinhMucCanhBao', 'vuotDinhMucCanDuyet', 'soPhatSinhChoChapThuan', 'giaHanChoChapThuan', 'soNgayGiaHanChoChapThuan', 'mocQuaHan'] as const satisfies readonly (keyof OverviewCounts)[];

export type OverviewTotals = { [K in (typeof MONEY_KEYS)[number]]: Money } & { [K in (typeof COUNT_KEYS)[number]]: number } & {
  /** Với mỗi số: bao nhiêu dự án KHÔNG cộng được vì người xem thiếu quyền (chỉ ghi số lớn hơn 0). */
  soDuAnKhongCong: Partial<Record<(typeof MONEY_KEYS)[number] | (typeof COUNT_KEYS)[number], number>>;
};

/** Cộng các dự án. Số `null` không cộng và được đếm vào `soDuAnKhongCong`. */
export function overviewTotals(rows: readonly OverviewRow[]): OverviewTotals {
  const hidden: OverviewTotals['soDuAnKhongCong'] = {};
  const money = Object.fromEntries(MONEY_KEYS.map((key) => [key, 0n])) as { [K in (typeof MONEY_KEYS)[number]]: Money };
  const counts = Object.fromEntries(COUNT_KEYS.map((key) => [key, 0])) as { [K in (typeof COUNT_KEYS)[number]]: number };
  for (const row of rows) {
    for (const key of MONEY_KEYS) {
      const value = row[key];
      if (value === null) hidden[key] = (hidden[key] ?? 0) + 1;
      else money[key] += value;
    }
    for (const key of COUNT_KEYS) {
      const value = row[key];
      if (value === null) hidden[key] = (hidden[key] ?? 0) + 1;
      else counts[key] += value;
    }
  }
  return { ...money, ...counts, soDuAnKhongCong: hidden };
}

/** Số dư tạm ứng chưa thu hồi của một khoản tạm ứng: đã cấp (đã duyệt) trừ đã thu hồi; dữ liệu lệch (thu hồi nhiều hơn cấp) thì coi là 0. */
export function outstandingAdvance(a: { disbursements: readonly { amount: Money; status: string }[]; recoveries: readonly { amount: Money }[] }): Money {
  const disbursed = a.disbursements.filter((d) => d.status === 'DA_DUYET').reduce((sum, d) => sum + d.amount, 0n);
  const recovered = a.recoveries.reduce((sum, r) => sum + r.amount, 0n);
  return disbursed > recovered ? disbursed - recovered : 0n;
}

/**
 * M11-7 (docs/47 mục 10): số của thay đổi hợp đồng cho tổng quan. KHÔNG có công thức mới — chỉ đếm và cộng số đề nghị đã lưu ở từng
 * thay đổi (máy chủ tính từ dòng khi lập), theo đúng định nghĩa "chờ chấp thuận" của sổ thay đổi; mốc quá hạn lấy số ngày chậm của
 * thẻ Mốc. Phần mềm không dự đoán kết quả chấp thuận, không tính phạt chậm tiến độ.
 */
export function changeOverview(
  waiting: readonly { kind: string; proposedAmount: Money; proposedDays: number }[],
  milestones: readonly { daDat: boolean; soNgayCham: number }[],
): Pick<OverviewRow, 'phatSinhChoChapThuan' | 'soPhatSinhChoChapThuan' | 'giaHanChoChapThuan' | 'soNgayGiaHanChoChapThuan' | 'mocQuaHan'> {
  const variations = waiting.filter((c) => c.kind === 'PHAT_SINH');
  const extensions = waiting.filter((c) => c.kind === 'GIA_HAN');
  return {
    phatSinhChoChapThuan: variations.reduce((sum, c) => sum + c.proposedAmount, 0n),
    soPhatSinhChoChapThuan: variations.length,
    giaHanChoChapThuan: extensions.length,
    soNgayGiaHanChoChapThuan: extensions.reduce((sum, c) => sum + c.proposedDays, 0),
    mocQuaHan: milestones.filter((m) => !m.daDat && m.soNgayCham > 0).length,
  };
}
