// GD-9 (docs/60 mục 15.6): hàng bốn chỉ số chính ở đầu Tổng quan, kiểu bảng điều khiển hiện đại (biểu tượng tròn màu chuyển,
// số lớn rút gọn tỷ/triệu, xu hướng theo nghĩa). Số do máy chủ tính và che theo quyền; ở đây chỉ trình bày, số đầy đủ ở dòng chú thích
// và trong khối "Toàn bộ chỉ số và bảng theo từng dự án" bên dưới.
// GD-11: thẻ và hàng đã chuyển thành thành phần dùng chung HeadlineStat, HeadlineRow (components/ui/HeadlineStats.tsx).
import { Banknote, ClipboardCheck, FileText, TriangleAlert } from 'lucide-react';
import { formatCompactMoney, formatFullMoney, HeadlineRow, HeadlineStat, toBigIntValue, type KpiTrend } from '../components/ui';
import { href } from '../router';
import { OVERDUE_RECEIVABLES_PATH } from './filter-url';
import { buildMonthlyCashTrend } from './dashboard-v2';
import { partialNote, sameScope, scopedTotals, type OverviewKey, type TotalsInput } from './model';
import type { CashMonthView } from './supplement-view';

/** Phần nghìn của a trên b, làm tròn, dạng "31,4%". b = 0 thì null. Chỉ để hiển thị, không phải công thức nghiệp vụ. */
export function percentText(part: string | null | undefined, whole: string | null | undefined): string | null {
  if (part == null || whole == null) return null;
  const a = toBigIntValue(part);
  const b = toBigIntValue(whole);
  if (b <= 0n) return null;
  const tenths = (a * 1000n + b / 2n) / b;
  if (tenths === 0n && a > 0n) return 'dưới 0,1%';
  const dec = tenths % 10n;
  return dec === 0n ? `${tenths / 10n}%` : `${tenths / 10n},${dec}%`;
}

/**
 * Xu hướng tiền thu của THÁNG ĐÃ TRỌN gần nhất so với tháng trước nó. Tháng đang chạy dở bị bỏ (đầu tháng số thu gần 0, so ra
 * "−100%" là sai nghĩa). Chuỗi máy chủ trả xếp theo tháng tăng dần, phần tử cuối là tháng hiện tại.
 */
export function completedMonthCashTrend(actual: readonly CashMonthView[] | null | undefined, today: string): KpiTrend | undefined {
  if (!actual || actual.length < 3) return undefined;
  const currentMonth = today.slice(0, 7);
  const done = actual[actual.length - 1]!.thang === currentMonth ? actual.slice(0, -1) : actual;
  const trend = buildMonthlyCashTrend(done, 'thu');
  if (!trend) return undefined;
  const last = done[done.length - 1]!.thang;
  return { ...trend, text: `Tháng ${last.slice(5, 7)}/${last.slice(2, 4)}: ${trend.text}` };
}

/**
 * GD-12: dãy điểm cho đường xu hướng tiền thu của tối đa 6 THÁNG ĐÃ TRỌN gần nhất (bỏ tháng đang chạy dở). Chia số nguyên cho
 * 1 triệu đồng rồi mới đổi sang số thường: chỉ là tỷ lệ hiển thị, không phải số nghiệp vụ. Dưới 2 tháng thì không vẽ.
 */
export function completedMonthCashSpark(actual: readonly CashMonthView[] | null | undefined, today: string): number[] | undefined {
  if (!actual) return undefined;
  const currentMonth = today.slice(0, 7);
  const done = actual.length > 0 && actual[actual.length - 1]!.thang === currentMonth ? actual.slice(0, -1) : actual;
  const last = done.slice(-6);
  if (last.length < 2) return undefined;
  return last.map((m) => Number(toBigIntValue(m.thu) / 1_000_000n));
}

/**
 * Issue #52 mục 01f: ghi chú dưới ô "Phải thu đã quá hạn" — phân biệt ẩn hết ("không được xem"), thiếu một phần (ghi số dự án đã
 * cộng, không kết luận "không có khoản quá hạn") và 0 thật khi đủ quyền.
 */
export function overheadNote(totals: TotalsInput, projectCount: number): string {
  const v = scopedTotals(totals, projectCount);
  const overdue = v.phaiThuQuaHan368;
  if (overdue == null) return 'không được xem';
  const part = partialNote(totals, 'phaiThuQuaHan368', projectCount);
  const share = sameScope(totals, 'phaiThuQuaHan368', 'conPhaiThu368') ? percentText(overdue, v.conPhaiThu368) : null;
  const base = toBigIntValue(overdue) > 0n ? (share ? `${share} số còn phải thu` : 'theo hạn từng kỳ thanh toán') : part ? 'không có khoản quá hạn ở các dự án đã cộng' : 'không có khoản quá hạn';
  return part ? `${part} · ${base}` : base;
}

export function OverviewHeadline({
  totals,
  projectCount,
  today,
  cash,
  singleProjectLink,
  openingProjects = 0,
  overdueHref,
}: {
  /** Dòng toàn công ty máy chủ trả (kèm `soDuAnKhongCong`); phạm vi từng số được tính ở đây (Issue #52 mục 01). */
  totals: TotalsInput;
  projectCount: number;
  today: string;
  cash?: readonly CashMonthView[] | null;
  /** Khi chỉ xem một dự án: đường dẫn tới danh sách gốc của từng số; nhiều dự án thì mở danh sách dự án. */
  singleProjectLink?: (key: 'giaTriHopDong368' | 'daNghiemThu368' | 'daThu368' | 'phaiThuQuaHan368') => string;
  /** M32-16e: số dự án có số đầu kỳ đã cộng vào đã nghiệm thu, đã thu, còn phải thu — ghi nguồn "số đầu kỳ" ở chú thích. */
  openingProjects?: number;
  /** GD-25c: đích của ô "Phải thu đã quá hạn" khi xem nhiều dự án (bảng phải thu quá hạn, kèm bộ lọc); mặc định bảng không lọc. */
  overdueHref?: string;
}) {
  const fromOpening = (note: string | undefined) => (openingProjects > 0 ? `${note ? `${note} · ` : ''}gồm số đầu kỳ của ${openingProjects} dự án` : note);
  // Issue #52 mục 01: số bị ẩn ở MỌI dự án thành null ("không được xem"); thiếu một phần thì ghi "Đã cộng x/y dự án".
  const v = scopedTotals(totals, projectCount);
  const withScope = (key: OverviewKey, note: string | undefined) => {
    const part = partialNote(totals, key, projectCount);
    return part ? `${part}${note ? ` · ${note}` : ''}` : note;
  };
  const compact = (x: string | null) => (x == null ? null : formatCompactMoney(x));
  const full = (x: string | null) => (x == null ? null : formatFullMoney(x));
  const link = (key: 'giaTriHopDong368' | 'daNghiemThu368' | 'daThu368' | 'phaiThuQuaHan368', fallback: string) =>
    href(singleProjectLink ? singleProjectLink(key) : fallback);
  // Tỷ lệ chỉ hiện khi tử và mẫu cùng cộng trên một tập dự án.
  const accepted = sameScope(totals, 'daNghiemThu368', 'giaTriHopDong368') ? percentText(v.daNghiemThu368, v.giaTriHopDong368) : null;
  const overdue = v.phaiThuQuaHan368;
  const hasOverdue = overdue != null && toBigIntValue(overdue) > 0n;
  return (
    <HeadlineRow label="Bốn chỉ số chính">
      <HeadlineStat
        label="Giá trị hợp đồng phần 368"
        value={compact(v.giaTriHopDong368)}
        full={full(v.giaTriHopDong368)}
        note={v.giaTriHopDong368 == null ? 'không được xem' : withScope('giaTriHopDong368', `${projectCount} dự án đang theo dõi`)}
        icon={<FileText />}
        accent="tim"
        href={link('giaTriHopDong368', 'du-an')}
      />
      <HeadlineStat
        label="Đã nghiệm thu"
        value={compact(v.daNghiemThu368)}
        full={full(v.daNghiemThu368)}
        note={v.daNghiemThu368 == null ? 'không được xem' : withScope('daNghiemThu368', fromOpening(accepted ? `${accepted} giá trị hợp đồng` : 'biên bản đã ký'))}
        icon={<ClipboardCheck />}
        accent="lam"
        href={link('daNghiemThu368', 'du-an')}
      />
      <HeadlineStat
        label="Đã thu"
        value={compact(v.daThu368)}
        full={full(v.daThu368)}
        trend={v.daThu368 == null ? undefined : completedMonthCashTrend(cash, today)}
        spark={v.daThu368 == null ? undefined : completedMonthCashSpark(cash, today)}
        sparkLabel="6 tháng"
        note={v.daThu368 == null ? 'không được xem' : withScope('daThu368', fromOpening(v.conPhaiThu368 != null ? `còn phải thu ${formatCompactMoney(v.conPhaiThu368)}` : undefined))}
        icon={<Banknote />}
        accent="luc"
        href={link('daThu368', 'du-an')}
      />
      <HeadlineStat
        label="Phải thu đã quá hạn"
        value={compact(overdue)}
        full={full(overdue)}
        note={overheadNote(totals, projectCount)}
        icon={<TriangleAlert />}
        accent={hasOverdue ? 'do' : 'cam'}
        href={singleProjectLink ? link('phaiThuQuaHan368', OVERDUE_RECEIVABLES_PATH) : (overdueHref ?? href(OVERDUE_RECEIVABLES_PATH))}
      />
    </HeadlineRow>
  );
}
