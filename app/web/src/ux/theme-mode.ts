// GD-16 (docs/60 mục 15.10): chế độ sáng / tối do người dùng chọn, nhớ trên máy (chỉ là tiện ích hiển thị).
// GD-23a (chủ đầu tư chốt 17/12/2026, "Áp dụng" bản mẫu giao diện tối): chưa chọn lần nào thì dùng nền TỐI, không còn theo
// cài đặt của máy. Người dùng vẫn bấm nút để chuyển sang nền sáng và lựa chọn đó được nhớ.
export type ThemeMode = 'sang' | 'toi';

export const THEME_KEY = 'xaylap368.giao-dien';
/** GD-23a: chế độ mặc định khi người dùng chưa chọn. */
export const DEFAULT_THEME_MODE: ThemeMode = 'toi';

export function readThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'sang' || saved === 'toi') return saved;
  } catch {
    // Trình duyệt chặn lưu trữ: dùng mặc định.
  }
  return DEFAULT_THEME_MODE;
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
