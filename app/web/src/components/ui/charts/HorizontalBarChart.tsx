// GD-6 (docs/60 mục 15): biểu đồ cột ngang (tự vẽ SVG).
// Dùng so sánh công nợ theo chủ đầu tư, giá trị theo dự án… Trục hoành rút gọn tiền đồng,
// rê chuột hiện đủ số đồng, bấm thanh mở danh sách gốc, có bảng số thay thế và khung chờ.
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

export interface HorizontalBarItem {
  key: string;
  label: string;
  value: ChartValue;
  /** Nhãn phụ hiển thị ở vùng gợi ý và bảng số (ví dụ số hóa đơn, mã đối tác). */
  sublabel?: string;
  color?: ChartColor;
  /** Đường dẫn mở danh sách gốc khi bấm vào thanh. */
  href?: string;
}

export interface HorizontalBarChartProps {
  title: string;
  items: HorizontalBarItem[];
  valueFormat?: ChartValueFormat;
  unit?: string;
  barColor?: ChartColor;
  loading?: boolean;
  loadingLabel?: string;
  empty?: ChartEmptyConfig;
  onSelect?: (item: HorizontalBarItem) => void;
  showTableToggle?: boolean;
}

export function HorizontalBarChart({
  title,
  items,
  valueFormat = 'money',
  unit,
  barColor = 'chinh',
  loading,
  loadingLabel,
  empty,
  onSelect,
  showTableToggle = true,
}: HorizontalBarChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const isEmpty = items.length === 0;
  const maxVal = items.reduce((max, item) => Math.max(max, Math.max(0, toChartNumber(item.value))), 0);
  const scale = niceAxisScale(maxVal, 4);

  const width = 640;
  const labelWidth = 180;
  const valueWidth = 108;
  const padRight = 16;
  const padTop = 12;
  const padBottom = 34;
  const rowHeight = 44;
  const barHeight = 20;
  const plotWidth = width - labelWidth - valueWidth - padRight;
  const plotBottom = padTop + items.length * rowHeight;
  const height = plotBottom + padBottom;

  const xFor = (num: number) => labelWidth + (Math.max(0, num) / scale.max) * plotWidth;
  const hasSublabel = items.some((item) => Boolean(item.sublabel));

  const tableColumns = [
    { key: 'muc', header: 'Mục' },
    { key: 'gia-tri', header: valueFormat === 'money' ? 'Giá trị (đồng)' : 'Giá trị', numeric: true },
    ...(hasSublabel ? [{ key: 'ghi-chu', header: 'Ghi chú' }] : []),
  ];

  const tableRows = items.map((item) => {
    const fullText = formatChartValue(item.value, valueFormat, false, unit);
    const labelCell = item.href ? <a href={item.href}>{item.label}</a> : item.label;
    return {
      key: item.key,
      cells: [labelCell, fullText, ...(hasSublabel ? [item.sublabel ?? '—'] : [])],
    };
  });

  const activeItem = items.find((item) => item.key === activeKey) ?? null;
  const activeColor = activeItem
    ? chartColorVar(activeItem.color ?? barColor, items.indexOf(activeItem))
    : chartColorVar(barColor, 0);

  const tooltip = activeItem ? (
    <>
      <span className="ui-bieu-do-goi-y-muc">
        <span className="ui-bieu-do-cham" style={{ '--bd-mau': activeColor } as CSSProperties} aria-hidden="true" />
        <span className="ui-bieu-do-goi-y-tieu-de">{activeItem.label}</span>
        {activeItem.sublabel && <span className="ui-bieu-do-goi-y-phu">· {activeItem.sublabel}</span>}
      </span>
      <span className="ui-bieu-do-goi-y-gia-tri">{formatChartValue(activeItem.value, valueFormat, false, unit)}</span>
    </>
  ) : (
    <span className="ui-bieu-do-goi-y-phu">Rê chuột hoặc chọn một thanh để xem đủ số liệu.</span>
  );

  return (
    <ChartFrame
      title={title}
      loading={loading}
      loadingLabel={loadingLabel}
      isEmpty={isEmpty}
      empty={empty}
      tooltip={tooltip}
      tableColumns={tableColumns}
      tableRows={tableRows}
      showTableToggle={showTableToggle}
    >
      <div className="ui-bieu-do-cuon">
        <svg
          className="ui-bieu-do-svg"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="img"
          aria-label={title}
          onMouseLeave={() => setActiveKey(null)}
        >
          {/* Lưới dọc và vạch trục hoành (rút gọn tỷ/triệu). */}
          {scale.ticks.map((tick) => {
            const x = xFor(tick);
            return (
              <g key={tick}>
                <line className="ui-bieu-do-luoi" x1={x} y1={padTop} x2={x} y2={plotBottom} />
                <text className="ui-bieu-do-nhan-truc" x={x} y={plotBottom + 20} textAnchor="middle">
                  {formatChartValue(tick, valueFormat, true, unit)}
                </text>
              </g>
            );
          })}
          <line className="ui-bieu-do-truc" x1={labelWidth} y1={padTop} x2={labelWidth} y2={plotBottom} />

          {/* Các thanh cột ngang. */}
          {items.map((item, idx) => {
            const rowTop = padTop + idx * rowHeight;
            const barY = rowTop + (rowHeight - barHeight) / 2;
            const num = Math.max(0, toChartNumber(item.value));
            const rawBarW = (num / scale.max) * plotWidth;
            const barW = num > 0 ? Math.max(4, rawBarW) : 0;
            const colorVar = chartColorVar(item.color ?? barColor, idx);
            const fullText = formatChartValue(item.value, valueFormat, false, unit);
            const compactText = formatChartValue(item.value, valueFormat, true, unit);
            const ariaLabel = `${item.label}: ${fullText}`;

            const content = (
              <>
                <title>{ariaLabel}</title>
                <rect x={0} y={rowTop} width={width} height={rowHeight} fill="transparent" />
                <text className="ui-bieu-do-nhan-muc" x={labelWidth - 12} y={barY + barHeight / 2 + 4} textAnchor="end">
                  {truncateChartLabel(item.label, 22)}
                </text>
                <rect className="ui-bieu-do-nen-thanh" x={labelWidth} y={barY} width={plotWidth} height={barHeight} rx={6} />
                {barW > 0 && (
                  <rect
                    className="ui-bieu-do-vien-chon"
                    x={labelWidth}
                    y={barY}
                    width={barW}
                    height={barHeight}
                    rx={6}
                    fill={colorVar}
                  />
                )}
                <text
                  className="ui-bieu-do-nhan-so"
                  x={labelWidth + plotWidth + 12}
                  y={barY + barHeight / 2 + 4}
                  textAnchor="start"
                >
                  {compactText}
                </text>
              </>
            );

            if (item.href) {
              return (
                <a
                  key={item.key}
                  href={item.href}
                  className="ui-bieu-do-bam"
                  aria-label={ariaLabel}
                  onMouseEnter={() => setActiveKey(item.key)}
                  onFocus={() => setActiveKey(item.key)}
                  onClick={() => onSelect?.(item)}
                >
                  {content}
                </a>
              );
            }

            if (onSelect) {
              return (
                <g
                  key={item.key}
                  role="button"
                  tabIndex={0}
                  className="ui-bieu-do-bam"
                  aria-label={ariaLabel}
                  onMouseEnter={() => setActiveKey(item.key)}
                  onFocus={() => setActiveKey(item.key)}
                  onClick={() => onSelect(item)}
                  onKeyDown={(e) => handleSvgKeyAction(e, () => onSelect(item))}
                >
                  {content}
                </g>
              );
            }

            return (
              <g
                key={item.key}
                tabIndex={0}
                aria-label={ariaLabel}
                onMouseEnter={() => setActiveKey(item.key)}
                onFocus={() => setActiveKey(item.key)}
              >
                {content}
              </g>
            );
          })}
        </svg>
      </div>
    </ChartFrame>
  );
}
