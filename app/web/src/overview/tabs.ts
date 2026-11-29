// TQ-5 (docs/58 mục D.5): bốn thẻ của màn hình Tổng quan. Địa chỉ là #/tong-quan/<thẻ>, thẻ Tiền là mặc định.

export const OVERVIEW_TABS = [
  ['tien', 'Tiền'],
  ['thi-cong', 'Thi công'],
  ['anh', 'Ảnh hiện trường'],
  ['vat-tu', 'Vật tư'],
] as const;

export type OverviewTab = (typeof OVERVIEW_TABS)[number][0];

export function isOverviewTab(value: string | undefined): value is OverviewTab {
  return OVERVIEW_TABS.some(([id]) => id === value);
}
