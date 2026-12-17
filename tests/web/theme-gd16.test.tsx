// GD-16 (docs/60 mục 15.10): đổi sáng / tối, nhớ trên máy.
// GD-23a — THAY ĐỔI YÊU CẦU do chủ đầu tư chốt ngày 17/12/2026 (anh Thắng 13:45 "Áp dụng" bản mẫu giao diện tối): lần đầu
// (chưa chọn) dùng nền TỐI, không còn theo cài đặt máy (prefers-color-scheme). Lựa chọn đã lưu vẫn được nhớ như trước.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyThemeMode, DEFAULT_THEME_MODE, readThemeMode, saveThemeMode, THEME_KEY } from '../../app/web/src/ux/theme-mode';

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

  it('GD-23a: chưa chọn thì dùng nền tối, kể cả khi máy đặt nền sáng; giá trị lạ bị bỏ qua', () => {
    expect(DEFAULT_THEME_MODE).toBe('toi');
    expect(readThemeMode()).toBe('toi');
    vi.stubGlobal('matchMedia', () => ({ matches: false })); // máy đặt nền sáng
    expect(readThemeMode()).toBe('toi');
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('dark') }));
    expect(readThemeMode()).toBe('toi');
    localStorage.setItem(THEME_KEY, 'tim');
    expect(readThemeMode()).toBe('toi');
  });

  it('GD-23a: đã bấm chuyển sang nền sáng thì nhớ nền sáng cho lần mở sau', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('dark') }));
    saveThemeMode('sang');
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(THEME_KEY)).toBe('sang');
    expect(readThemeMode()).toBe('sang');
  });

  it('GD-23a: index.html đặt nền tối trước khi tải React (không nháy trắng), cùng khóa lưu với theme-mode.ts', () => {
    const html = readFileSync(join(process.cwd(), 'app/web/index.html'), 'utf8');
    expect(html).toContain(`localStorage.getItem('${THEME_KEY}') !== 'sang'`);
    expect(html).toContain("document.documentElement.dataset.theme = 'toi'");
  });

  it('áp dụng đặt hoặc gỡ data-theme trên thẻ html, lưu lại lựa chọn', () => {
    saveThemeMode('toi');
    expect(document.documentElement.dataset.theme).toBe('toi');
    expect(localStorage.getItem(THEME_KEY)).toBe('toi');
    applyThemeMode('sang');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
