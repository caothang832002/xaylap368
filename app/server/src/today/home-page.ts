// M26-1 (docs/58 mục C.1, A.3): trang đầu và dự án gần đây, lưu ở UserTablePreference.
// Trang đầu lưu { trang }, không lưu thành danh sách cột giả. M12-10 sẽ dùng cùng bảng với { cot: string[] }.

export const HOME_PREF_CODE = 'trang-dau';
export const RECENT_PREF_CODE = 'du-an-gan-day';
export const RECENT_LIMIT = 5;

export const HOME_PAGES = ['HOM_NAY', 'TONG_QUAN', 'DU_AN'] as const;
export type HomePage = (typeof HOME_PAGES)[number];

export interface HomePageView {
  trang: HomePage | 'DU_AN_RUT_GON';
  macDinh: boolean;
  doiDuoc: boolean;
  luaChon: string[];
}

/** Người nội bộ mặc định vào Hôm nay. Tài khoản ngoài giữ trang dự án rút gọn và không đổi được. */
export function resolveHomePage(external: boolean, stored: unknown): HomePageView {
  if (external) return { trang: 'DU_AN_RUT_GON', macDinh: true, doiDuoc: false, luaChon: [] };
  const saved = stored && typeof stored === 'object' && 'trang' in stored ? (stored as { trang: unknown }).trang : null;
  if (typeof saved === 'string' && (HOME_PAGES as readonly string[]).includes(saved)) {
    return { trang: saved as HomePage, macDinh: false, doiDuoc: true, luaChon: [...HOME_PAGES] };
  }
  return { trang: 'HOM_NAY', macDinh: true, doiDuoc: true, luaChon: [...HOME_PAGES] };
}

export function recentIdsFrom(value: unknown): string[] {
  if (!value || typeof value !== 'object' || !('duAnIds' in value)) return [];
  const ids = (value as { duAnIds: unknown }).duAnIds;
  if (!Array.isArray(ids)) return [];
  return ids.filter((id): id is string => typeof id === 'string');
}

/** Đưa dự án vừa mở lên đầu, bỏ trùng, bỏ dự án không còn thấy, giữ tối đa 5. */
export function rememberProject(current: readonly string[], projectId: string, stillVisible: (id: string) => boolean): string[] {
  const kept = current.filter((id) => id !== projectId && stillVisible(id));
  return [projectId, ...kept].slice(0, RECENT_LIMIT);
}

/** Khi đọc: bỏ dự án người dùng không còn được xem. */
export function visibleRecent(current: readonly string[], stillVisible: (id: string) => boolean): string[] {
  return current.filter(stillVisible).slice(0, RECENT_LIMIT);
}
