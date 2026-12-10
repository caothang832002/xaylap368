// Sửa lỗi GD-16 (docs/60 mục 15.10, UX A.7): bật "Chữ to" ở chế độ tối thì chữ phải sáng hơn, không được thành chữ tối trên
// nền tối (luật chữ to có độ ưu tiên cao hơn khối chế độ tối nên phải có luật riêng cho cả hai).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(process.cwd(), 'app/web/src/theme.css'), 'utf8');

function block(selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Không thấy khối ${selector}`);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
}
const token = (b: string, name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6});`).exec(b)![1];
function lum(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('Sửa lỗi GD-16: chữ to ở chế độ tối', () => {
  it('có luật riêng cho chế độ tối + chữ to, chữ và chữ phụ đạt WCAG AA trên nền, bề mặt thẻ tối', () => {
    const dark = block("[data-theme='toi'] {");
    const both = block("html[data-theme='toi'][data-chu-to='1']");
    for (const bg of ['nen', 'be-mat', 'be-mat-phu']) {
      expect(contrast(token(both, 'chu'), token(dark, bg)), `chu trên ${bg}`).toBeGreaterThanOrEqual(7);
      expect(contrast(token(both, 'chu-phu'), token(dark, bg)), `chu-phu trên ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // Luật kết hợp đứng sau luật chữ to của chế độ sáng.
    expect(css.lastIndexOf("html[data-theme='toi'][data-chu-to='1']")).toBeGreaterThan(css.indexOf("html[data-chu-to='1'] {"));
  });
});
