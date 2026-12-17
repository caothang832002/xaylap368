// GD-1, GD-5 (docs/60 mục 1, 3, 15): Thẻ nội dung và Thẻ chỉ số (KPI) 2.0 có biểu tượng tròn, xu hướng theo nghĩa và bấm mở nguồn.
import { PageSketch } from '../../ux/NetVe';
import { countUpNode } from '../../motion/CountUp'; // GD-23b: con số chạy lên
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react';

export function Card({ title, actions, children, tone, className, ...rest }: { title?: string; actions?: ReactNode; children: ReactNode; tone?: 'loi' | 'cho' } & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section className={['ui-the', tone ? `ui-the-${tone}` : '', className ?? ''].filter(Boolean).join(' ')} {...rest}>
      {(title || actions) && (
        <header className="ui-the-dau">
          {title && <h2>{title}</h2>}
          {actions && <div className="ui-the-nut">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export type Tone = 'dat' | 'cho' | 'loi' | 'nhap' | 'tin';

export type TrendDirection = 'up' | 'down' | 'flat';
/** Nghĩa của xu hướng: good = tích cực (xanh lá), bad = tiêu cực/vượt/trễ (đỏ), neutral = trung tính (xám). */
export type TrendSentiment = 'good' | 'bad' | 'neutral';
/** Chiều tốt của chỉ số: higherIsBetter (thu tiền, sản lượng…) hoặc lowerIsBetter (chi phí, công nợ quá hạn…). */
export type TrendPolarity = 'higherIsBetter' | 'lowerIsBetter';

export interface KpiTrend {
  direction: TrendDirection;
  /** Nội dung xu hướng so kỳ trước (ví dụ "+12% so tháng trước"). */
  text: string;
  /** Nghĩa màu đặt trực tiếp; nếu truyền thì ưu tiên hơn `polarity`. */
  sentiment?: TrendSentiment;
  /** Cách tự suy nghĩa từ chiều mũi tên khi không truyền `sentiment` (mặc định: higherIsBetter). */
  polarity?: TrendPolarity;
}

/**
 * GD-5 (docs/60 mục 15): màu xu hướng theo NGHĨA chứ không theo chiều mũi tên.
 * Ví dụ: chi phí tăng (direction: 'up', polarity: 'lowerIsBetter') → 'loi' (đỏ);
 * thu tiền tăng (direction: 'up', polarity: 'higherIsBetter') → 'dat' (xanh lá).
 */
export function resolveTrendTone(trend: Pick<KpiTrend, 'direction' | 'sentiment' | 'polarity'>): 'dat' | 'loi' | 'nhap' {
  if (trend.sentiment === 'good') return 'dat';
  if (trend.sentiment === 'bad') return 'loi';
  if (trend.sentiment === 'neutral' || trend.direction === 'flat') return 'nhap';
  const polarity = trend.polarity ?? 'higherIsBetter';
  if (polarity === 'lowerIsBetter') return trend.direction === 'up' ? 'loi' : 'dat';
  return trend.direction === 'up' ? 'dat' : 'loi';
}

export interface KpiProps {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: Tone;
  icon?: ReactNode;
  /** Màu riêng cho vòng tròn nền biểu tượng (mặc định theo `tone`, không có thì dùng màu chính). */
  iconTone?: Tone;
  /** Dòng xu hướng so kỳ trước có mũi tên và màu theo nghĩa. */
  trend?: KpiTrend;
  /** Đường dẫn danh sách gốc khi bấm thẻ (tạo thẻ <a>). */
  href?: string;
  /** Xử lý khi bấm thẻ nếu không dùng đường dẫn (tạo thẻ <button>). */
  onClick?: () => void;
  /** Nhãn hỗ trợ trình đọc màn hình cho thẻ bấm được. */
  ariaLabel?: string;
  /** Hiển thị khung chờ khi đang tải dữ liệu. */
  loading?: boolean;
}

/** GD-23c: giá trị là câu chữ, không có con số (ví dụ "không có quyền xem giá") thì được xuống dòng; số tiền vẫn giữ một dòng. */
function isTextValue(value: ReactNode): boolean {
  return typeof value === 'string' && !/\d/.test(value);
}

/** Thẻ chỉ số 2.0: biểu tượng tròn nền màu, nhãn, số lớn (chữ số đều), dòng xu hướng theo nghĩa, bấm mở danh sách gốc. */
export function Kpi({ label, value, note, tone, icon, iconTone, trend, href, onClick, ariaLabel, loading }: KpiProps) {
  const interactive = Boolean(href || onClick);
  const className = ['ui-so-lieu', tone ? `ui-so-lieu-${tone}` : '', interactive ? 'ui-so-lieu-bam' : ''].filter(Boolean).join(' ');
  const iconToneKey = iconTone ?? tone ?? 'chinh';
  const trendTone = trend ? resolveTrendTone(trend) : null;
  const trendDirText = trend?.direction === 'up' ? 'Tăng' : trend?.direction === 'down' ? 'Giảm' : 'Không đổi';
  const trendIcon =
    trend?.direction === 'up' ? (
      <ArrowUp aria-hidden="true" />
    ) : trend?.direction === 'down' ? (
      <ArrowDown aria-hidden="true" />
    ) : (
      <Minus aria-hidden="true" />
    );

  const body = (
    <>
      <div className="ui-so-lieu-nhan">
        {label}
        {icon && (
          <span className={`ui-so-lieu-bieu-tuong ui-so-lieu-bieu-tuong-${iconToneKey}`} aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      {loading ? (
        <div className="ui-so-lieu-tai" role="status" aria-label={`Đang tải ${label}`}>
          <span />
          <span />
        </div>
      ) : (
        <>
          <div className={isTextValue(value) ? 'ui-so-lieu-gia-tri ui-so-lieu-gia-tri-chu' : 'ui-so-lieu-gia-tri'}>{countUpNode(value)}</div>
          {trend && trendTone && (
            <div className={`ui-so-lieu-xu-huong ui-so-lieu-xu-huong-${trendTone}`}>
              <span className="ui-so-lieu-mui-ten" aria-hidden="true">
                {trendIcon}
              </span>
              <span className="ui-an">{trendDirText}: </span>
              <span>{trend.text}</span>
            </div>
          )}
          {note && <div className="ui-so-lieu-ghi-chu">{note}</div>}
        </>
      )}
    </>
  );

  if (href) {
    return (
      <a className={className} href={href} aria-label={ariaLabel}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} aria-label={ariaLabel}>
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="ui-hang-so-lieu">{children}</div>;
}

/** Đầu trang: tiêu đề, trạng thái, nút hành động chính bên phải. */
export function PageHeader({ title, status, actions, children }: { title: string; status?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ui-dau-trang">
      <div className="ui-dau-trang-chu">
        <h1>
          {title} {status}
        </h1>
        {children}
      </div>
      <PageSketch title={title} />
      {actions && <div className="ui-dau-trang-nut">{actions}</div>}
    </header>
  );
}

/** GD-3: khối gập mở (ví dụ form "Lập … mới" đặt ngay trên danh sách). Đóng sẵn để trang danh sách gọn. */
export function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (defaultOpen && ref.current) ref.current.open = true;
  }, [defaultOpen]);
  return (
    <details ref={ref} className="ui-the ui-gap-mo">
      <summary>{title}</summary>
      {children}
    </details>
  );
}
