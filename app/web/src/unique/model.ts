// docs/72: các thẻ của trang Hồ sơ thông minh.

export const UNIQUE_TABS = ['san-sang', 'noi', 'soi', 'von', 'gia-han', 'luat', 'mua', 'so-tay'] as const;
export type UniqueTab = (typeof UNIQUE_TABS)[number];

export const UNIQUE_TAB_LABEL: Record<UniqueTab, string> = {
  'san-sang': 'Sẵn sàng kiểm tra',
  noi: 'Nói một lần',
  soi: 'Soi hồ sơ',
  von: 'Vốn nhà nước',
  'gia-han': 'Gia hạn',
  luat: 'Luật đổi',
  mua: 'Lịch mưa',
  'so-tay': 'Sổ tay nghiệm thu',
};

export function isUniqueTab(value: string | undefined): value is UniqueTab {
  return (UNIQUE_TABS as readonly string[]).includes(value ?? '');
}

export function uniquePath(projectId: string, tab: UniqueTab = 'san-sang'): string {
  return `du-an/${projectId}/ho-so-thong-minh/${tab}`;
}
