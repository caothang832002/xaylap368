// GD-1, GD-5 (docs/60 mục 1, 15): bộ thành phần giao diện dùng chung. Từ sau GD-2, mọi màn hình mới phải dùng các thành phần này.
export { AVATAR_PALETTE_SIZE, Avatar, avatarColorIndex, personInitials, type AvatarProps, type AvatarSize } from './Avatar';
export { Button, ButtonLink, type ButtonVariant } from './Button';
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
export { DataTable, PAGE_SIZE, PagedDataTable, pageRows, Table, type Column } from './DataTable';
export { Dialog } from './Dialog';
export { DueTaskList, dueBadgeInfo, type DueBadgeInfo, type DueTaskItem, type DueTaskListProps, type DueUrgency } from './DueTaskList';
export { EmptyState, Notice, Skeleton, StatusBadge } from './Feedback';
export { CheckInput, DateInput, Field, FormActions, FormSection, SelectInput, TextArea, TextInput } from './FormField';
export { Breadcrumb, Pagination, Tabs, type TabItem } from './Navigation';
export { STATUS_DOMAIN_OVERRIDES, STATUS_TONES, statusTone, type StatusDomain } from './status';
