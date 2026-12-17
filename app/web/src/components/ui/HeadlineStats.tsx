// GD-11 (docs/60 mục 15.6, 15.7): hàng chỉ số chính dùng chung cho đầu trang Tổng quan, Hôm nay, Điều hành.
// Thẻ lớn, biểu tượng tròn màu chuyển, số lớn; tối đa 4 thẻ một hàng (thẻ thứ năm trở đi không hiện — đưa xuống phần dưới trang).
// Chỉ trình bày: số do máy chủ tính và che theo quyền; số null hiện gạch và nhãn đọc "không được xem".
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { Children, type ReactNode } from 'react';
import { resolveTrendTone, type KpiTrend, type Tone } from './Card';
import { countUpNode } from '../../motion/CountUp'; // GD-23b: con số chạy lên

/** Màu vòng biểu tượng: tím, lam, lục, cam, đỏ, xám. */
export type HeadlineAccent = 'tim' | 'lam' | 'luc' | 'cam' | 'do' | 'xam';

/** Số thẻ tối đa trên hàng chỉ số chính (docs/60 mục 15.7). */
export const HEADLINE_MAX = 4;

/** Đổi sắc thái trạng thái (dat, cho, loi, tin, nhap) sang màu vòng biểu tượng. */
export function headlineAccentForTone(tone: Tone | undefined): HeadlineAccent {
  switch (tone) {
    case 'loi':
      return 'do';
    case 'cho':
      return 'cam';
    case 'dat':
      return 'luc';
    case 'tin':
      return 'lam';
    case 'nhap':
      return 'xam';
    default:
      return 'tim';
  }
}

export interface HeadlineStatProps {
  label: string;
  /** Số hiển thị (đã rút gọn nếu cần). null = không được xem (hiện "—"). */
  value: ReactNode | null;
  /** Số đầy đủ cho nhãn đọc và chú thích khi rê chuột; mặc định là `value` nếu là chữ hoặc số. */
  full?: string | null;
  note?: ReactNode;
  icon: ReactNode;
  accent: HeadlineAccent;
  trend?: KpiTrend;
  /** Đường dẫn danh sách gốc (tạo thẻ <a>). */
  href?: string;
  /** Xử lý khi bấm nếu không dùng đường dẫn (tạo thẻ <button>). */
  onClick?: () => void;
  /** Nhãn đọc màn hình; mặc định "<nhãn>: <số đầy đủ>". */
  ariaLabel?: string;
  /**
   * GD-12: đường xu hướng nhỏ ở góc thẻ (tùy chọn). Dãy điểm theo thứ tự thời gian, chỉ là tỷ lệ hiển thị (không phải số nghiệp vụ);
   * cần ít nhất 2 điểm. `sparkLabel` là chú thích ngắn dưới đường, ví dụ "6 tháng".
   */
  spark?: readonly number[];
  sparkLabel?: string;
  /** Lớp thêm, ví dụ `bo-cuc-chi-may-tinh` để ẩn thẻ trên điện thoại. */
  className?: string;
}

/** Tọa độ đường xu hướng trong khung 72×28 (chừa lề 2). Dãy phẳng vẽ đường ngang giữa khung. Chỉ để hiển thị. */
export function sparkPoints(values: readonly number[]): string {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const step = 68 / (values.length - 1);
  return values
    .map((v, i) => {
      const y = span === 0 ? 14 : 26 - ((v - min) / span) * 24;
      return `${Math.round((2 + i * step) * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(' ');
}

export function HeadlineStat({ label, value, full, note, icon, accent, trend, spark, sparkLabel, href, onClick, ariaLabel, className }: HeadlineStatProps) {
  const tone = trend ? resolveTrendTone(trend) : null;
  const fullText = full !== undefined ? full : typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  const shown = value ?? '—';
  const label2 = ariaLabel ?? `${label}: ${value == null ? 'không được xem' : (fullText ?? '')}`.trim();
  const cls = ['tq-dau-the', `tq-dau-${accent}`, href || onClick ? '' : 'tq-dau-tinh', spark && spark.length >= 2 ? 'tq-dau-co-duong' : '', className ?? ''].filter(Boolean).join(' ');
  const body = (
    <>
      <span className="tq-dau-bieu-tuong" aria-hidden="true">
        {icon}
      </span>
      <span className="tq-dau-noi-dung">
        <span className="tq-dau-nhan">{label}</span>
        <span className="tq-dau-so" title={fullText ?? undefined}>
          {countUpNode(shown)}
        </span>
        {trend && tone && (
          <span className={`tq-dau-xu-huong tq-dau-xu-huong-${tone}`}>
            {trend.direction === 'up' ? <ArrowUp aria-hidden="true" /> : trend.direction === 'down' ? <ArrowDown aria-hidden="true" /> : <Minus aria-hidden="true" />}
            {trend.text}
          </span>
        )}
        {note && <span className="tq-dau-ghi-chu">{note}</span>}
      </span>
      {spark && spark.length >= 2 && (
        <span className={`tq-dau-duong tq-dau-duong-${tone ?? 'nhap'}`} aria-hidden="true">
          <svg viewBox="0 0 72 28" preserveAspectRatio="none">
            <polyline pathLength={1} points={sparkPoints(spark)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {sparkLabel && <span className="tq-dau-duong-nhan">{sparkLabel}</span>}
        </span>
      )}
    </>
  );
  if (href) {
    return (
      <a className={cls} href={href} aria-label={label2}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} aria-label={label2}>
        {body}
      </button>
    );
  }
  return (
    <div className={cls} role="group" aria-label={label2}>
      {body}
    </div>
  );
}

/** Hàng chỉ số chính: lưới 4 cột (2 cột dưới 1200px, 1 cột dưới 560px). Chỉ hiện tối đa HEADLINE_MAX thẻ. */
export function HeadlineRow({ label = 'Chỉ số chính', children }: { label?: string; children: ReactNode }) {
  const items = Children.toArray(children).slice(0, HEADLINE_MAX);
  return (
    <div className="tq-dau" role="group" aria-label={label}>
      {items}
    </div>
  );
}
