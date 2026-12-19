// GD-1, GD-5, GD-6 (docs/60 mục 1, 15): bộ thành phần giao diện dùng chung. Từ sau GD-2, mọi màn hình mới phải dùng các thành phần này.
export { AVATAR_PALETTE_SIZE, Avatar, avatarColorIndex, personInitials, type AvatarProps, type AvatarSize } from './Avatar';
export { Button, ButtonLink, type ButtonVariant } from './Button';
export {
  AreaLineChart,
  CHART_PALETTE_SIZE,
  ChartFrame,
  DonutChart,
  FunnelChart,
  HorizontalBarChart,
  chartColorVar,
  formatChartValue,
  formatCompactMoney,
  formatFullMoney,
  formatPercentShare,
  niceAxisScale,
  toBigIntValue,
  toChartNumber,
  truncateChartLabel,
  type AreaLineChartProps,
  type AreaLinePoint,
  type AreaLinePointSelect,
  type AreaLineSeries,
  type ChartColor,
  type ChartEmptyConfig,
  type ChartFrameProps,
  type ChartLegendItem,
  type ChartValue,
  type ChartValueFormat,
  type DonutChartProps,
  type DonutSegment,
  type FunnelChartProps,
  type FunnelStage,
  type HorizontalBarChartProps,
  type HorizontalBarItem,
} from './charts';
export {
  Card,
  Collapsible,
  Kpi,
  KpiRow,
  PageHeader,
  resolveTrendTone,
  type KpiProps,
  type KpiTrend,
  type Tone,
  type TrendDirection,
  type TrendPolarity,
  type TrendSentiment,
} from './Card';
export { DataTable, MOBILE_PAGE_SIZE, PAGE_SIZE, PagedDataTable, pageRows, Table, type Column } from './DataTable';
export { Dialog } from './Dialog';
export { DueTaskList, dueBadgeInfo, type DueBadgeInfo, type DueTaskItem, type DueTaskListProps, type DueUrgency } from './DueTaskList';
export { EmptyState, Notice, Skeleton, StatusBadge } from './Feedback';
export { CheckInput, DateInput, Field, FormActions, FormSection, SelectInput, TextArea, TextInput } from './FormField';
export { Breadcrumb, Pagination, TabButtons, tabPanelProps, Tabs, type TabItem } from './Navigation';
export { PrintLabel, scanUrl } from './PrintLabel';
export { QrCode, qrMatrix } from './QrCode';
export { STATUS_DOMAIN_OVERRIDES, STATUS_TONES, statusTone, type StatusDomain } from './status';
export { HEADLINE_MAX, HeadlineRow, HeadlineStat, headlineAccentForTone, type HeadlineAccent, type HeadlineStatProps } from './HeadlineStats';
export { LifecycleSteps, type LifecycleData, type LifecycleStep, type LifecycleStepState } from './LifecycleSteps';
export { HEALTH_COLORS, HEALTH_SYMBOL, HEALTH_TEXT, HealthDot, HealthPanel, HealthStrip, isHealthColor, type HealthColor, type HealthCount, type HealthLightData, type ProjectHealthData } from './HealthLights';
