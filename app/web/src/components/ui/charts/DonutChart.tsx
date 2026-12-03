// GD-6 (docs/60 mục 15): biểu đồ vành khuyên có số ở giữa (tự vẽ SVG).
// Dùng cho dự án theo trạng thái, cơ cấu chi phí… Rê chuột hiện đủ số và tỷ trọng,
// bấm mảnh hoặc mục chú giải mở danh sách gốc, có bảng số thay thế và khung chờ.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { ChartFrame, handleSvgKeyAction, type ChartEmptyConfig } from './ChartFrame';
import {
  chartColorVar,
  formatChartValue,
  formatPercentShare,
  toBigIntValue,
  toChartNumber,
  type ChartColor,
  type ChartValue,
  type ChartValueFormat,
} from './format';

export interface DonutSegment {
  key: string;
  label: string;
  value: ChartValue;
  color?: ChartColor;
  /** Đường dẫn danh sách gốc khi bấm mảnh hoặc dòng chú giải. */
  href?: string;
}

export interface DonutChartProps {
  title: string;
  segments: DonutSegment[];
  centerLabel?: string;
  centerValue?: ReactNode;
  valueFormat?: ChartValueFormat;
  unit?: string;
  size?: number;
  loading?: boolean;
  loadingLabel?: string;
  empty?: ChartEmptyConfig;
  onSelect?: (segment: DonutSegment) => void;
  showTableToggle?: boolean;
}

function polar(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

/** Tạo đường dẫn hình quạt vành khuyên giữa góc startAngle và endAngle (tính theo radian). */
function donutSlicePath(cx: number, cy: number, rOuter: number, rInner: number, startAngle: number, endAngle: number): string {
  const sweep = endAngle - startAngle;
  // Mảnh chiếm trọn 100% vòng tròn: vẽ bằng 2 cung 180 độ để SVG luôn khép kín.
  if (sweep >= Math.PI * 2 - 1e-4) {
    const mid = startAngle + Math.PI;
    const o1 = polar(cx, cy, rOuter, startAngle);
    const o2 = polar(cx, cy, rOuter, mid);
    const i1 = polar(cx, cy, rInner, startAngle);
    const i2 = polar(cx, cy, rInner, mid);
    return [
      `M ${o1.x} ${o1.y}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${o2.x} ${o2.y}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${o1.x} ${o1.y}`,
      `M ${i1.x} ${i1.y}`,
      `A ${rInner} ${rInner} 0 1 0 ${i2.x} ${i2.y}`,
      `A ${rInner} ${rInner} 0 1 0 ${i1.x} ${i1.y}`,
      'Z',
    ].join(' ');
  }
  const largeArc = sweep > Math.PI ? 1 : 0;
  const oStart = polar(cx, cy, rOuter, startAngle);
  const oEnd = polar(cx, cy, rOuter, endAngle);
  const iEnd = polar(cx, cy, rInner, endAngle);
  const iStart = polar(cx, cy, rInner, startAngle);
  return [
    `M ${oStart.x} ${oStart.y}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${oEnd.x} ${oEnd.y}`,
    `L ${iEnd.x} ${iEnd.y}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${iStart.x} ${iStart.y}`,
    'Z',
  ].join(' ');
}

export function DonutChart({
  title,
  segments,
  centerLabel = 'Tổng',
  centerValue,
  valueFormat = 'count',
  unit,
  size = 204,
  loading,
  loadingLabel,
  empty,
  onSelect,
  showTableToggle = true,
}: DonutChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const isEmpty = segments.length === 0;
  const totalBig = segments.reduce((sum, s) => {
    const val = toBigIntValue(s.value);
    return val > 0n ? sum + val : sum;
  }, 0n);
  const totalNum = segments.reduce((sum, s) => sum + Math.max(0, toChartNumber(s.value)), 0);

  const cx = size / 2;
  const cy = size / 2;
  const rOuter = size / 2 - 8;
  const rInner = rOuter * 0.62;

  let cursor = -Math.PI / 2;
  const slices = segments.map((seg, idx) => {
    const valBig = toBigIntValue(seg.value);
    const positiveBig = valBig > 0n ? valBig : 0n;
    const valNum = Math.max(0, toChartNumber(seg.value));
    const ratio = totalNum > 0 ? valNum / totalNum : 0;
    const startAngle = cursor;
    const endAngle = cursor + ratio * Math.PI * 2;
    cursor = endAngle;
    const colorVar = chartColorVar(seg.color, idx);
    const percentText = formatPercentShare(positiveBig, totalBig);
    const fullText = formatChartValue(seg.value, valueFormat, false, unit);
    const path = valNum > 0 ? donutSlicePath(cx, cy, rOuter, rInner, startAngle, endAngle) : '';
    return {
      segment: seg,
      colorVar,
      percentText,
      fullText,
      path,
      valNum,
    };
  });

  const resolvedCenterValue =
    centerValue ?? formatChartValue(totalBig, valueFormat, valueFormat === 'money', unit);

  const tableColumns = [
    { key: 'nhom', header: 'Nhóm' },
    { key: 'gia-tri', header: valueFormat === 'money' ? 'Giá trị (đồng)' : 'Giá trị', numeric: true },
    { key: 'ty-trong', header: 'Tỷ trọng', numeric: true },
  ];

  const tableRows = slices.map((slice) => ({
    key: slice.segment.key,
    cells: [
      slice.segment.href ? <a href={slice.segment.href}>{slice.segment.label}</a> : slice.segment.label,
      slice.fullText,
      slice.percentText,
    ],
  }));

  const activeSlice = slices.find((s) => s.segment.key === activeKey) ?? null;
  const tooltip = activeSlice ? (
    <>
      <span className="ui-bieu-do-goi-y-muc">
        <span className="ui-bieu-do-cham" style={{ '--bd-mau': activeSlice.colorVar } as CSSProperties} aria-hidden="true" />
        <span className="ui-bieu-do-goi-y-tieu-de">{activeSlice.segment.label}</span>
      </span>
      <span className="ui-bieu-do-goi-y-muc">
        <span className="ui-bieu-do-goi-y-gia-tri">{activeSlice.fullText}</span>
        <span className="ui-bieu-do-goi-y-phu">({activeSlice.percentText})</span>
      </span>
    </>
  ) : (
    <span className="ui-bieu-do-goi-y-phu">Rê chuột hoặc chọn một nhóm để xem đủ số liệu.</span>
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
      <div className="ui-bieu-do-vanh-khung" onMouseLeave={() => setActiveKey(null)}>
        <div className="ui-bieu-do-vanh-hinh">
          <svg
            className="ui-bieu-do-svg"
            viewBox={`0 0 ${size} ${size}`}
            width={size}
            height={size}
            role="img"
            aria-label={title}
          >
            {/* Vòng nền khi mọi giá trị bằng 0. */}
            {totalNum <= 0 && (
              <circle
                cx={cx}
                cy={cy}
                r={(rOuter + rInner) / 2}
                fill="none"
                stroke="var(--vien)"
                strokeWidth={rOuter - rInner}
              />
            )}

            {slices.map((slice) => {
              if (!slice.path) return null;
              const { segment } = slice;
              const ariaLabel = `${segment.label}: ${slice.fullText} (${slice.percentText})`;
              const shape = (
                <>
                  <title>{ariaLabel}</title>
                  <path
                    className="ui-bieu-do-vien-chon"
                    d={slice.path}
                    fill={slice.colorVar}
                    stroke="var(--be-mat)"
                    strokeWidth={slices.filter((s) => s.valNum > 0).length > 1 ? 2 : 0}
                  />
                </>
              );

              if (segment.href) {
                return (
                  <a
                    key={segment.key}
                    href={segment.href}
                    className="ui-bieu-do-bam"
                    aria-label={ariaLabel}
                    onMouseEnter={() => setActiveKey(segment.key)}
                    onFocus={() => setActiveKey(segment.key)}
                    onClick={() => onSelect?.(segment)}
                  >
                    {shape}
                  </a>
                );
              }

              if (onSelect) {
                return (
                  <g
                    key={segment.key}
                    role="button"
                    tabIndex={0}
                    className="ui-bieu-do-bam"
                    aria-label={ariaLabel}
                    onMouseEnter={() => setActiveKey(segment.key)}
                    onFocus={() => setActiveKey(segment.key)}
                    onClick={() => onSelect(segment)}
                    onKeyDown={(e) => handleSvgKeyAction(e, () => onSelect(segment))}
                  >
                    {shape}
                  </g>
                );
              }

              return (
                <g
                  key={segment.key}
                  tabIndex={0}
                  aria-label={ariaLabel}
                  onMouseEnter={() => setActiveKey(segment.key)}
                  onFocus={() => setActiveKey(segment.key)}
                >
                  {shape}
                </g>
              );
            })}

            {/* Số và nhãn ở giữa vòng khuyên. */}
            <text className="ui-bieu-do-vanh-tam-so" x={cx} y={cy - 2} textAnchor="middle">
              {resolvedCenterValue}
            </text>
            <text className="ui-bieu-do-vanh-tam-nhan" x={cx} y={cy + 18} textAnchor="middle">
              {centerLabel}
            </text>
          </svg>
        </div>

        <ul className="ui-bieu-do-vanh-ds" aria-label={`Các nhóm của ${title}`}>
          {slices.map((slice) => {
            const { segment } = slice;
            const isSelected = activeKey === segment.key;
            const itemClass = ['ui-bieu-do-vanh-muc', isSelected ? 'ui-bieu-do-vanh-muc-chon' : ''].filter(Boolean).join(' ');
            const inner = (
              <>
                <span className="ui-bieu-do-vanh-ten">
                  <span className="ui-bieu-do-cham" style={{ '--bd-mau': slice.colorVar } as CSSProperties} aria-hidden="true" />
                  <span>{segment.label}</span>
                </span>
                <span className="ui-bieu-do-vanh-so">
                  <span>{slice.fullText}</span>
                  <span className="ui-bieu-do-goi-y-phu">{slice.percentText}</span>
                </span>
              </>
            );

            return (
              <li key={segment.key}>
                {segment.href ? (
                  <a
                    href={segment.href}
                    className={itemClass}
                    onMouseEnter={() => setActiveKey(segment.key)}
                    onFocus={() => setActiveKey(segment.key)}
                    onClick={() => onSelect?.(segment)}
                  >
                    {inner}
                  </a>
                ) : onSelect ? (
                  <button
                    type="button"
                    className={itemClass}
                    onMouseEnter={() => setActiveKey(segment.key)}
                    onFocus={() => setActiveKey(segment.key)}
                    onClick={() => onSelect(segment)}
                  >
                    {inner}
                  </button>
                ) : (
                  <div className={itemClass} onMouseEnter={() => setActiveKey(segment.key)}>
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </ChartFrame>
  );
}
