// GD-9 (docs/60 mục 15.6): hàng bốn chỉ số chính ở đầu Tổng quan, kiểu bảng điều khiển hiện đại (biểu tượng tròn màu chuyển,
// số lớn rút gọn tỷ/triệu, xu hướng theo nghĩa). Số do máy chủ tính và che theo quyền; ở đây chỉ trình bày, số đầy đủ ở dòng chú thích
// và trong khối "Toàn bộ chỉ số và bảng theo từng dự án" bên dưới.
import { Banknote, ClipboardCheck, FileText, TriangleAlert, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatCompactMoney, formatFullMoney, resolveTrendTone, toBigIntValue, type KpiTrend } from '../components/ui';
import { href } from '../router';
import { buildMonthlyCashTrend } from './dashboard-v2';
import type { OverviewNumbers } from './model';
import type { CashMonthView } from './supplement-view';

type Accent = 'tim' | 'lam' | 'luc' | 'cam' | 'do';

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

function HeadlineCard({
  label,
  value,
  full,
  note,
  icon,
  accent,
  trend,
  link,
}: {
  label: string;
  value: string | null;
  full: string | null;
  note?: ReactNode;
  icon: ReactNode;
  accent: Accent;
  trend?: KpiTrend;
  link: string;
}) {
  const tone = trend ? resolveTrendTone(trend) : null;
  return (
    <a className={`tq-dau-the tq-dau-${accent}`} href={link} aria-label={`${label}: ${full ?? 'không được xem'}`}>
      <span className="tq-dau-bieu-tuong" aria-hidden="true">
        {icon}
      </span>
      <span className="tq-dau-noi-dung">
        <span className="tq-dau-nhan">{label}</span>
        <span className="tq-dau-so" title={full ?? undefined}>
          {value ?? '—'}
        </span>
        {trend && tone && (
          <span className={`tq-dau-xu-huong tq-dau-xu-huong-${tone}`}>
            {trend.direction === 'up' ? <ArrowUp aria-hidden="true" /> : trend.direction === 'down' ? <ArrowDown aria-hidden="true" /> : <Minus aria-hidden="true" />}
            {trend.text}
          </span>
        )}
        {note && <span className="tq-dau-ghi-chu">{note}</span>}
      </span>
    </a>
  );
}

export function OverviewHeadline({
  totals,
  projectCount,
  today,
  cash,
  singleProjectLink,
}: {
  totals: OverviewNumbers;
  projectCount: number;
  today: string;
  cash?: readonly CashMonthView[] | null;
  /** Khi chỉ xem một dự án: đường dẫn tới danh sách gốc của từng số; nhiều dự án thì mở danh sách dự án. */
  singleProjectLink?: (key: 'giaTriHopDong368' | 'daNghiemThu368' | 'daThu368' | 'phaiThuQuaHan368') => string;
}) {
  const compact = (v: string | null) => (v == null ? null : formatCompactMoney(v));
  const full = (v: string | null) => (v == null ? null : formatFullMoney(v));
  const link = (key: 'giaTriHopDong368' | 'daNghiemThu368' | 'daThu368' | 'phaiThuQuaHan368', fallback: string) =>
    href(singleProjectLink ? singleProjectLink(key) : fallback);
  const accepted = percentText(totals.daNghiemThu368, totals.giaTriHopDong368);
  const overdue = totals.phaiThuQuaHan368;
  const overdueShare = percentText(overdue, totals.conPhaiThu368);
  const hasOverdue = overdue != null && toBigIntValue(overdue) > 0n;
  return (
    <div className="tq-dau" aria-label="Bốn chỉ số chính">
      <HeadlineCard
        label="Giá trị hợp đồng phần 368"
        value={compact(totals.giaTriHopDong368)}
        full={full(totals.giaTriHopDong368)}
        note={`${projectCount} dự án đang theo dõi`}
        icon={<FileText />}
        accent="tim"
        link={link('giaTriHopDong368', 'du-an')}
      />
      <HeadlineCard
        label="Đã nghiệm thu"
        value={compact(totals.daNghiemThu368)}
        full={full(totals.daNghiemThu368)}
        note={totals.daNghiemThu368 == null ? 'không được xem' : accepted ? `${accepted} giá trị hợp đồng` : 'biên bản đã ký'}
        icon={<ClipboardCheck />}
        accent="lam"
        link={link('daNghiemThu368', 'du-an')}
      />
      <HeadlineCard
        label="Đã thu"
        value={compact(totals.daThu368)}
        full={full(totals.daThu368)}
        trend={completedMonthCashTrend(cash, today)}
        note={totals.daThu368 == null ? 'không được xem' : totals.conPhaiThu368 != null ? `còn phải thu ${formatCompactMoney(totals.conPhaiThu368)}` : undefined}
        icon={<Banknote />}
        accent="luc"
        link={link('daThu368', 'du-an')}
      />
      <HeadlineCard
        label="Phải thu đã quá hạn"
        value={compact(overdue)}
        full={full(overdue)}
        note={overdue == null ? 'không được xem' : hasOverdue ? (overdueShare ? `${overdueShare} số còn phải thu` : 'theo hạn từng kỳ thanh toán') : 'không có khoản quá hạn'}
        icon={<TriangleAlert />}
        accent={hasOverdue ? 'do' : 'cam'}
        link={link('phaiThuQuaHan368', 'nhac-han')}
      />
    </div>
  );
}
