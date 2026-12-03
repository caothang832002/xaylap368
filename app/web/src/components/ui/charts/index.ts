// GD-6 (docs/60 mục 15): xuất tập trung bốn biểu đồ SVG (đường–vùng, cột ngang, vành khuyên, phễu) và hàm định dạng.
export {
  AreaLineChart,
  type AreaLineChartProps,
  type AreaLinePoint,
  type AreaLinePointSelect,
  type AreaLineSeries,
} from './AreaLineChart';
export { ChartFrame, type ChartEmptyConfig, type ChartFrameProps, type ChartLegendItem } from './ChartFrame';
export { DonutChart, type DonutChartProps, type DonutSegment } from './DonutChart';
export { FunnelChart, type FunnelChartProps, type FunnelStage } from './FunnelChart';
export { HorizontalBarChart, type HorizontalBarChartProps, type HorizontalBarItem } from './HorizontalBarChart';
export {
  CHART_PALETTE_SIZE,
  chartColorVar,
  formatChartValue,
  formatCompactMoney,
  formatFullMoney,
  formatPercentShare,
  niceAxisScale,
  toBigIntValue,
  toChartNumber,
  truncateChartLabel,
  type ChartColor,
  type ChartValue,
  type ChartValueFormat,
} from './format';
