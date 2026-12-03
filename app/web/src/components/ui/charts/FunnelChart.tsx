// GD-6 (docs/60 mục 15): biểu đồ phễu theo giai đoạn (tự vẽ SVG).
// Dùng cho phễu cơ hội dự thầu → nộp → trúng → ký… Hiện giá trị chính, tùy chọn tổng tiền đồng
// và tỷ lệ giữ lại qua từng giai đoạn; bấm tầng phễu mở danh sách gốc, có bảng số thay thế và khung chờ.
import { useState, type CSSProperties } from 'react';
import { ChartFrame, handleSvgKeyAction, type ChartEmptyConfig } from './ChartFrame';
import {
  chartColorVar,
  formatChartValue,
  formatCompactMoney,
  formatFullMoney,
  formatPercentShare,
  toBigIntValue,
  toChartNumber,
  truncateChartLabel,
  type ChartColor,
  type ChartValue,
  type ChartValueFormat,
} from './format';

export interface FunnelStage {
  key: string;
  label: string;
  /** Giá trị chính quyết định độ rộng tầng phễu (ví dụ số gói thầu hoặc giá trị). */
  value: ChartValue;
  /** Tổng tiền đồng đi kèm giai đoạn (tùy chọn). */
  amount?: ChartValue;
  color?: ChartColor;
  /** Đường dẫn mở danh sách gốc của giai đoạn này. */
  href?: string;
}

export interface FunnelChartProps {
  title: string;
  stages: FunnelStage[];
  valueFormat?: ChartValueFormat;
  unit?: string;
  /** Hiển thị tỷ lệ giữ lại so với giai đoạn đầu (mặc định true). */
  showConversion?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  empty?: ChartEmptyConfig;
  onSelect?: (stage: FunnelStage) => void;
  showTableToggle?: boolean;
}

export function FunnelChart({
  title,
  stages,
  valueFormat = 'count',
  unit,
  showConversion = true,
  loading,
  loadingLabel,
  empty,
  onSelect,
  showTableToggle = true,
}: FunnelChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const isEmpty = stages.length === 0;
  const maxVal = stages.reduce((max, s) => Math.max(max, Math.max(0, toChartNumber(s.value))), 0);
  const firstBig = stages.length > 0 ? toBigIntValue(stages[0].value) : 0n;
  const hasAmount = stages.some((s) => s.amount !== undefined);

  const labelWidth = 156;
  const funnelWidth = 280;
  const rightWidth = 188;
  const width = labelWidth + funnelWidth + rightWidth + 16;
  const padTop = 10;
  const padBottom = 10;
  const rowHeight = 54;
  const gapY = 6;
  const height = padTop + stages.length * rowHeight + padBottom;
  const centerX = labelWidth + funnelWidth / 2;

  const widthFor = (rawValue: ChartValue) => {
    const num = Math.max(0, toChartNumber(rawValue));
    if (maxVal <= 0 || num <= 0) return 0;
    return Math.max(funnelWidth * 0.16, (num / maxVal) * funnelWidth);
  };

  const resolvedStages = stages.map((stage, idx) => {
    const valBig = toBigIntValue(stage.value);
    const positiveBig = valBig > 0n ? valBig : 0n;
    const prevBig = idx > 0 ? toBigIntValue(stages[idx - 1].value) : positiveBig;
    const fromFirst = formatPercentShare(positiveBig, firstBig > 0n ? firstBig : 0n);
    const fromPrev = idx > 0 ? formatPercentShare(positiveBig, prevBig > 0n ? prevBig : 0n) : null;
    const colorVar = chartColorVar(stage.color, idx);
    const primaryFull = formatChartValue(stage.value, valueFormat, false, unit);
    const primaryCompact = formatChartValue(stage.value, valueFormat, valueFormat === 'money', unit);
    const amountFull = stage.amount !== undefined ? formatFullMoney(stage.amount) : null;
    const amountCompact = stage.amount !== undefined ? formatCompactMoney(stage.amount) : null;
    return {
      stage,
      idx,
      colorVar,
      fromFirst,
      fromPrev,
      primaryFull,
      primaryCompact,
      amountFull,
      amountCompact,
      topW: widthFor(stage.value),
    };
  });

  const tableColumns = [
    { key: 'giai-doan', header: 'Giai đoạn' },
    { key: 'gia-tri', header: valueFormat === 'money' ? 'Giá trị (đồng)' : 'Giá trị', numeric: true },
    ...(hasAmount ? [{ key: 'tien', header: 'Tổng tiền (đồng)', numeric: true }] : []),
    ...(showConversion ? [{ key: 'ty-le', header: 'Tỷ lệ giữ lại', numeric: true }] : []),
  ];

  const tableRows = resolvedStages.map((item) => ({
    key: item.stage.key,
    cells: [
      item.stage.href ? <a href={item.stage.href}>{item.stage.label}</a> : item.stage.label,
      item.primaryFull,
      ...(hasAmount ? [item.amountFull ?? '—'] : []),
      ...(showConversion ? [item.fromFirst] : []),
    ],
  }));

  const activeStage = resolvedStages.find((s) => s.stage.key === activeKey) ?? null;
  const tooltip = activeStage ? (
    <>
      <span className="ui-bieu-do-goi-y-muc">
        <span className="ui-bieu-do-cham" style={{ '--bd-mau': activeStage.colorVar } as CSSProperties} aria-hidden="true" />
        <span className="ui-bieu-do-goi-y-tieu-de">{activeStage.stage.label}</span>
      </span>
      <span className="ui-bieu-do-goi-y-ds">
        <span className="ui-bieu-do-goi-y-gia-tri">{activeStage.primaryFull}</span>
        {activeStage.amountFull && <span className="ui-bieu-do-goi-y-gia-tri">· {activeStage.amountFull}</span>}
        {showConversion && (
          <span className="ui-bieu-do-goi-y-phu">
            {activeStage.idx === 0
              ? 'Giai đoạn đầu (100%)'
              : `${activeStage.fromFirst} so với đầu · ${activeStage.fromPrev} so với bước trước`}
          </span>
        )}
      </span>
    </>
  ) : (
    <span className="ui-bieu-do-goi-y-phu">Rê chuột hoặc chọn một giai đoạn để xem đủ số liệu và tỷ lệ chuyển đổi.</span>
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
          {resolvedStages.map((item, idx) => {
            const { stage } = item;
            const rowTop = padTop + idx * rowHeight;
            const yTop = rowTop + gapY / 2;
            const yBot = rowTop + rowHeight - gapY / 2;
            const midY = (yTop + yBot) / 2;
            const nextTopW = idx < resolvedStages.length - 1 ? resolvedStages[idx + 1].topW : item.topW * 0.84;
            const topW = item.topW;
            const botW = topW > 0 ? Math.max(funnelWidth * 0.12, Math.min(topW, nextTopW > 0 ? nextTopW : topW * 0.72)) : 0;

            const points =
              topW > 0
                ? [
                    `${centerX - topW / 2},${yTop}`,
                    `${centerX + topW / 2},${yTop}`,
                    `${centerX + botW / 2},${yBot}`,
                    `${centerX - botW / 2},${yBot}`,
                  ].join(' ')
                : '';

            const ariaParts = [
              `${stage.label}: ${item.primaryFull}`,
              item.amountFull ? item.amountFull : null,
              showConversion ? item.fromFirst : null,
            ].filter(Boolean);
            const ariaLabel = ariaParts.join(' · ');

            const rightX = labelWidth + funnelWidth + 14;
            const rightTextTop = item.amountCompact ? midY - 3 : midY + 4;

            const content = (
              <>
                <title>{ariaLabel}</title>
                <rect x={0} y={rowTop} width={width} height={rowHeight} fill="transparent" />
                <text className="ui-bieu-do-nhan-muc" x={labelWidth - 12} y={midY + 4} textAnchor="end">
                  {truncateChartLabel(stage.label, 19)}
                </text>
                {points ? (
                  <polygon className="ui-bieu-do-vien-chon" points={points} fill={item.colorVar} />
                ) : (
                  <rect
                    className="ui-bieu-do-nen-thanh"
                    x={centerX - 18}
                    y={midY - 3}
                    width={36}
                    height={6}
                    rx={3}
                  />
                )}
                <text className="ui-bieu-do-nhan-so" x={rightX} y={rightTextTop} textAnchor="start">
                  {item.primaryCompact}
                  {showConversion ? ` (${item.fromFirst})` : ''}
                </text>
                {item.amountCompact && (
                  <text className="ui-bieu-do-nhan-phu" x={rightX} y={midY + 14} textAnchor="start">
                    {item.amountCompact}
                  </text>
                )}
              </>
            );

            if (stage.href) {
              return (
                <a
                  key={stage.key}
                  href={stage.href}
                  className="ui-bieu-do-bam"
                  aria-label={ariaLabel}
                  onMouseEnter={() => setActiveKey(stage.key)}
                  onFocus={() => setActiveKey(stage.key)}
                  onClick={() => onSelect?.(stage)}
                >
                  {content}
                </a>
              );
            }

            if (onSelect) {
              return (
                <g
                  key={stage.key}
                  role="button"
                  tabIndex={0}
                  className="ui-bieu-do-bam"
                  aria-label={ariaLabel}
                  onMouseEnter={() => setActiveKey(stage.key)}
                  onFocus={() => setActiveKey(stage.key)}
                  onClick={() => onSelect(stage)}
                  onKeyDown={(e) => handleSvgKeyAction(e, () => onSelect(stage))}
                >
                  {content}
                </g>
              );
            }

            return (
              <g
                key={stage.key}
                tabIndex={0}
                aria-label={ariaLabel}
                onMouseEnter={() => setActiveKey(stage.key)}
                onFocus={() => setActiveKey(stage.key)}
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
