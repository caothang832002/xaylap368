// Chặn lỗi 05/12–07/12/2026: một lần gộp mã để ".ui-goi-thanh {" thiếu dấu đóng ngoặc,
// toàn bộ CSS phía sau bị lồng vào bên trong nên trang demo mất hết giao diện (chỉ còn chữ trần).
// Bài kiểm thử: mọi tệp .css trong app/web/src phải cân ngoặc nhọn và không có khối rỗng mở liền khối khác.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const goc = join(__dirname, '..', '..', 'app', 'web', 'src');

function timTepCss(thuMuc: string): string[] {
  return readdirSync(thuMuc).flatMap((ten) => {
    const duong = join(thuMuc, ten);
    if (statSync(duong).isDirectory()) return timTepCss(duong);
    return ten.endsWith('.css') ? [duong] : [];
  });
}

function boChuThich(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('CSS của giao diện', () => {
  const cacTep = timTepCss(goc);

  it('có tệp CSS để kiểm', () => {
    expect(cacTep.length).toBeGreaterThan(0);
  });

  it.each(cacTep)('%s cân ngoặc nhọn', (tep) => {
    const css = boChuThich(readFileSync(tep, 'utf8'));
    let sau = 0;
    for (const kyTu of css) {
      if (kyTu === '{') sau += 1;
      if (kyTu === '}') sau -= 1;
      expect(sau).toBeGreaterThanOrEqual(0);
    }
    expect(sau).toBe(0);
  });

  it.each(cacTep)('%s không có bộ chọn thường mở rồi bỏ dở (khối mới bắt đầu ngay sau dấu mở)', (tep) => {
    const css = boChuThich(readFileSync(tep, 'utf8'));
    // ".a {" rồi ngay dòng sau là ".b {" (không có thuộc tính nào) là dấu hiệu gộp hỏng.
    // Bỏ qua @media, @supports, @layer, @container… vì các khối đó chứa bộ chọn bên trong là đúng.
    const loi = css.match(/^[^@\s{}][^{}]*\{\s*\n\s*[.#a-zA-Z][^{};]*\{/gm) ?? [];
    expect(loi).toEqual([]);
  });
});
