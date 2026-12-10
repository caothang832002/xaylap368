// GD-16 (docs/60 mục 15.10): đổi sáng / tối, nhớ trên máy; lần đầu theo cài đặt máy.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyThemeMode, readThemeMode, saveThemeMode, THEME_KEY } from '../../app/web/src/ux/theme-mode';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

describe('GD-16: chế độ sáng / tối', () => {
  it('đã chọn thì dùng lựa chọn đã lưu', () => {
    localStorage.setItem(THEME_KEY, 'toi');
    expect(readThemeMode()).toBe('toi');
    localStorage.setItem(THEME_KEY, 'sang');
    expect(readThemeMode()).toBe('sang');
  });

  it('chưa chọn thì theo cài đặt máy; giá trị lạ bị bỏ qua', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('dark') }));
    expect(readThemeMode()).toBe('toi');
    localStorage.setItem(THEME_KEY, 'tim');
    expect(readThemeMode()).toBe('toi');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(readThemeMode()).toBe('sang');
  });

  it('áp dụng đặt hoặc gỡ data-theme trên thẻ html, lưu lại lựa chọn', () => {
    saveThemeMode('toi');
    expect(document.documentElement.dataset.theme).toBe('toi');
    expect(localStorage.getItem(THEME_KEY)).toBe('toi');
    applyThemeMode('sang');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
