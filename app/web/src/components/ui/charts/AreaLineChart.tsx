// GD-6 (docs/60 mục 15): biểu đồ đường – vùng theo tháng/kỳ (tự vẽ SVG).
// Trục tung rút gọn tiền đồng ("tỷ", "triệu"), rê chuột hoặc chọn điểm hiện đủ số đồng,
// bấm điểm mở danh sách gốc, có khung chờ, ô trống và bảng số thay thế cho trình đọc màn hình.
import { useState, type CSSProperties } from 'react';
import { ChartFrame, handleSvgKeyAction, type ChartEmptyConfig } from './ChartFrame';
import {
  chartColorVar,
  formatChartValue,
  niceAxisScale,
  toChartNumber,
  truncateChartLabel,
  type ChartColor,
  type ChartValue,
  type ChartValueFormat,
} from './format';

export interface AreaLinePoint {
  /** null = kỳ không có số liệu (Issue #52 mục 05d): đường ngắt ở kỳ đó, bảng hiện "—" — khác số 0 thật. */
  value: ChartValue | null;
  /** Đường dẫn danh sách gốc khi bấm vào điểm này. */
  href?: string;
  /** Ghi chú thêm hiển thị ở vùng gợi ý khi rê chuột. */
  note?: string;
}

export interface AreaLineSeries {
  key: string;
  label: string;
  color?: ChartColor;
  /** Tô vùng mờ dưới đường (mặc định true). */
  area?: boolean;
  /** Nét đứt cho đường kế hoạch / so sánh. */
  dashed?: boolean;
  /** Đường dẫn mặc định của chuỗi khi điểm không có href riêng. */
  href?: string;
  points: (ChartValue | AreaLinePoint | null)[];
}

export interface AreaLinePointSelect {
  seriesKey: string;
  seriesLabel: string;
  categoryIndex: number;
  category: string;
  value: ChartValue;
  href?: string;
}

export interface AreaLineChartProps {
  title: string;
  categories: string[];
  series: AreaLineSeries[];
  valueFormat?: ChartValueFormat;
  unit?: string;
  height?: number;
  loading?: boolean;
  loadingLabel?: string;
  empty?: ChartEmptyConfig;
  onPointSelect?: (info: AreaLinePointSelect) => void;
  showTableToggle?: boolean;
}

function normalizePoint(raw: ChartValue | AreaLinePoint | null | undefined): AreaLinePoint {
  if (raw === null) return { value: null };
  if (typeof raw === 'object') return raw;
  return { value: raw ?? 0 };
}

const NO_DATA = '—';
const show = (value: ChartValue | null, fmt: ChartValueFormat, unit?: string) => (value === null ? NO_DATA : formatChartValue(value, fmt, false, unit));

/** Các đoạn liền nhau không có kỳ trống, để vẽ đường và vùng tô ngắt đúng chỗ thiếu số liệu. */
function segmentsOf<T>(items: readonly (T | null)[]): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const it of items) {
    if (it === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(it);
  }
  if (cur.length) out.push(cur);
  return out;
}

export function AreaLineChart({
  title,
  categories,
  series,
  valueFormat = 'money',
  unit,
  height = 260,
  loading,
  loadingLabel,
  empty,
  onPointSelect,
  showTableToggle = true,
}: AreaLineChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const isEmpty = categories.length === 0 || series.length === 0;
  const resolvedSeries = series.map((s, idx) => ({
    ...s,
    colorVar: chartColorVar(s.color, idx),
    normalizedPoints: categories.map((_, cIdx) => normalizePoint(s.points[cIdx])),
  }));

  const maxVal = resolvedSeries.reduce(
    (max, s) =>
      s.normalizedPoints.reduce((innerMax, pt) => (pt.value === null ? innerMax : Math.max(innerMax, Math.max(0, toChartNumber(pt.value)))), max),
    0,
  );
  const scale = niceAxisScale(maxVal, 4);

  const padLeft = 84;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 38;
  // GD-9: 12 tháng vừa khung thẻ trên máy tính (không thanh cuộn); điện thoại vẫn cuộn ngang nhờ min-width ở ui.css.
  const width = Math.max(560, padLeft + padRight + Math.max(categories.length - 1, 1) * 52);
  const plotWidth = width - padLeft - padRight;
  const plotHeight = Math.max(120, height - padTop - padBottom);
  const baseY = padTop + plotHeight;

  const xFor = (index: number) => {
    if (categories.length <= 1) return padLeft + plotWidth / 2;
    return padLeft + (index / (categories.length - 1)) * plotWidth;
  };
  const yFor = (rawValue: ChartValue) => {
    const num = Math.max(0, toChartNumber(rawValue));
    return baseY - (num / scale.max) * plotHeight;
  };

  const legend = resolvedSeries.map((s) => ({
    key: s.key,
    label: s.label,
    colorVar: s.colorVar,
  }));

  const tableColumns = [
    { key: 'ky', header: 'Kỳ' },
    ...resolvedSeries.map((s) => ({ key: s.key, header: s.label, numeric: true })),
  ];

  const tableRows = categories.map((category, cIdx) => ({
    key: `${cIdx}-${category}`,
    cells: [
      category,
      ...resolvedSeries.map((s) => {
        const pt = s.normalizedPoints[cIdx];
        const fullText = show(pt.value, valueFormat, unit);
        const pointHref = pt.href ?? s.href;
        if (pointHref && pt.value !== null) {
          return (
            <a key={s.key} href={pointHref}>
              {fullText}
            </a>
          );
        }
        return fullText;
      }),
    ],
  }));

  const activeCategory = activeIndex !== null && activeIndex < categories.length ? categories[activeIndex] : null;
  const tooltip =
    activeIndex !== null && activeCategory !== null ? (
      <>
        <span className="ui-bieu-do-goi-y-tieu-de">{activeCategory}</span>
        <div className="ui-bieu-do-goi-y-ds">
          {resolvedSeries.map((s) => {
            const pt = s.normalizedPoints[activeIndex];
            return (
              <span key={s.key} className="ui-bieu-do-goi-y-muc">
                <span className="ui-bieu-do-cham" style={{ '--bd-mau': s.colorVar } as CSSProperties} aria-hidden="true" />
                <span>{s.label}:</span>
                <span className="ui-bieu-do-goi-y-gia-tri">{show(pt.value, valueFormat, unit)}</span>
                {pt.note && <span className="ui-bieu-do-goi-y-phu">({pt.note})</span>}
              </span>
            );
          })}
        </div>
      </>
    ) : (
      <span className="ui-bieu-do-goi-y-phu">Rê chuột hoặc chọn một điểm trên biểu đồ để xem đủ số liệu.</span>
    );

  return (
    <ChartFrame
      title={title}
      loading={loading}
      loadingLabel={loadingLabel}
      isEmpty={isEmpty}
      empty={empty}
      legend={legend}
      tooltip={tooltip}
      tableColumns={tableColumns}
      tableRows={tableRows}
      showTableToggle={showTableToggle}
    >
      <div className="ui-bieu-do-cuon">
        <svg
          className="ui-bieu-do-svg"
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          role="img"
          aria-label={title}
          onMouseLeave={() => setActiveIndex(null)}
        >
          {/* Lưới ngang và vạch trục tung (rút gọn tỷ/triệu). */}
          {scale.ticks.map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line className="ui-bieu-do-luoi" x1={padLeft} y1={y} x2={width - padRight} y2={y} />
                <text className="ui-bieu-do-nhan-truc" x={padLeft - 10} y={y + 4} textAnchor="end">
                  {formatChartValue(tick, valueFormat, true, unit)}
                </text>
              </g>
            );
          })}

          {/* Trục hoành và nhãn các kỳ. */}
          <line className="ui-bieu-do-truc" x1={padLeft} y1={baseY} x2={width - padRight} y2={baseY} />
          {categories.map((cat, idx) => (
            <text key={`${idx}-${cat}`} className="ui-bieu-do-nhan-truc" x={xFor(idx)} y={baseY + 22} textAnchor="middle">
              {truncateChartLabel(cat, 12)}
            </text>
          ))}

          {/* Đường dẫn dọc tại kỳ đang rê chuột / chọn. */}
          {activeIndex !== null && (
            <line className="ui-bieu-do-chi-dan-doc" x1={xFor(activeIndex)} y1={padTop} x2={xFor(activeIndex)} y2={baseY} />
          )}

          {/* Vùng tô mờ và đường nối của từng chuỗi. */}
          {resolvedSeries.map((s) => {
            const coords = s.normalizedPoints.map((pt, idx) => (pt.value === null ? null : { x: xFor(idx), y: yFor(pt.value) }));
            const segments = segmentsOf(coords);
            if (segments.length === 0) return null;
            const showArea = s.area !== false;
            return (
              <g key={s.key}>
                {segments.map((seg, k) => {
                  const linePath = seg.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
                  const areaPath = seg.length > 1 ? `${linePath} L ${seg[seg.length - 1].x} ${baseY} L ${seg[0].x} ${baseY} Z` : '';
                  return (
                    <g key={k}>
                      {showArea && seg.length > 1 && <path className="ui-bieu-do-vung" d={areaPath} fill={s.colorVar} fillOpacity={0.14} />}
                      {seg.length > 1 && (
                        <path className={['ui-bieu-do-duong', s.dashed ? 'ui-bieu-do-duong-dut' : ''].filter(Boolean).join(' ')} d={linePath} stroke={s.colorVar} pathLength={s.dashed ? undefined : 1} />
                      )}
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Điểm dữ liệu tương tác: rê chuột/focus hiện đủ số, bấm mở danh sách gốc. */}
          {resolvedSeries.map((s) =>
            s.normalizedPoints.map((pt, cIdx) => {
              if (pt.value === null) return null;
              const cx = xFor(cIdx);
              const cy = yFor(pt.value);
              const cat = categories[cIdx];
              const fullText = formatChartValue(pt.value, valueFormat, false, unit);
              const pointLabel = `${s.label} — ${cat}: ${fullText}`;
              const pointHref = pt.href ?? s.href;
              const isActive = activeIndex === cIdx;
              const selectPayload: AreaLinePointSelect = {
                seriesKey: s.key,
                seriesLabel: s.label,
                categoryIndex: cIdx,
                category: cat,
                value: pt.value,
                href: pointHref,
              };

              const dot = (
                <>
                  <title>{pointLabel}</title>
                  <circle cx={cx} cy={cy} r={14} fill="transparent" />
                  <circle
                    className="ui-bieu-do-diem ui-bieu-do-vien-chon"
                    cx={cx}
                    cy={cy}
                    r={isActive ? 6 : 4}
                    fill={s.colorVar}
                  />
                </>
              );

              if (pointHref) {
                return (
                  <a
                    key={`${s.key}-${cIdx}`}
                    href={pointHref}
                    className="ui-bieu-do-bam"
                    aria-label={pointLabel}
                    onMouseEnter={() => setActiveIndex(cIdx)}
                    onFocus={() => setActiveIndex(cIdx)}
                    onClick={() => onPointSelect?.(selectPayload)}
                  >
                    {dot}
                  </a>
                );
              }

              if (onPointSelect) {
                return (
                  <g
                    key={`${s.key}-${cIdx}`}
                    role="button"
                    tabIndex={0}
                    className="ui-bieu-do-bam"
                    aria-label={pointLabel}
                    onMouseEnter={() => setActiveIndex(cIdx)}
                    onFocus={() => setActiveIndex(cIdx)}
                    onClick={() => onPointSelect(selectPayload)}
                    onKeyDown={(e) => handleSvgKeyAction(e, () => onPointSelect(selectPayload))}
                  >
                    {dot}
                  </g>
                );
              }

              return (
                <g
                  key={`${s.key}-${cIdx}`}
                  tabIndex={0}
                  aria-label={pointLabel}
                  onMouseEnter={() => setActiveIndex(cIdx)}
                  onFocus={() => setActiveIndex(cIdx)}
                >
                  {dot}
                </g>
              );
            }),
          )}
        </svg>
      </div>
    </ChartFrame>
  );
}
