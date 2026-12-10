// GD-16 (docs/60 mục 15.10): chế độ sáng / tối do người dùng chọn, nhớ trên máy (chỉ là tiện ích hiển thị).
// Chưa chọn lần nào thì theo cài đặt của máy (prefers-color-scheme).
export type ThemeMode = 'sang' | 'toi';

export const THEME_KEY = 'xaylap368.giao-dien';

export function readThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'sang' || saved === 'toi') return saved;
  } catch {
    // Trình duyệt chặn lưu trữ: dùng cài đặt của máy.
  }
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'toi' : 'sang';
  } catch {
    return 'sang';
  }
}

export function applyThemeMode(mode: ThemeMode): void {
  if (mode === 'toi') document.documentElement.dataset.theme = 'toi';
  else delete document.documentElement.dataset.theme;
}

export function saveThemeMode(mode: ThemeMode): void {
  applyThemeMode(mode);
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // Không lưu được thì chỉ áp dụng cho lần mở này.
  }
}
