// GD-18 (docs/60 mục 15.12): sáu chỗ gọn giao diện — soát ở mức mã nguồn và CSS vì jsdom không dựng bố cục.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATTENTION_FIRST } from '../../app/web/src/pages/CommandCenterPage';

const src = (p: string) => readFileSync(resolve(__dirname, '../../app/web/src', p), 'utf8');

describe('GD-18: gọn giao diện', () => {
  it('Điều hành chỉ hiện sẵn 10 việc, có nút xem thêm, không còn câu ghi chú "vẫn mở ở trang này"', () => {
    expect(ATTENTION_FIRST).toBe(10);
    const page = src('pages/CommandCenterPage.tsx');
    expect(page).toContain('list.viec.slice(0, ATTENTION_FIRST)');
    expect(page).toContain('Xem thêm ${list.viec.length - ATTENTION_FIRST} việc');
    expect(page).not.toContain('MergedNotice');
  });

  it('thẻ Làm quen chỉ hiện ở trang Hôm nay; đèn sức khỏe dự án đang chọn là đường dẫn có lời giải thích', () => {
    const shell = src('layout/AppShell.tsx');
    expect(shell).toContain("route.page === 'hom-nay' && <Onboarding me={me} />");
    expect(shell).toMatch(/<a className="ui-chon-du-an-den" href=\{href\(`du-an\/\$\{projectId\}`\)\}>/);
  });

  it('nút ghim ở menu ẩn cho tới khi rê chuột, dùng bàn phím tới hoặc đã ghim; màn hình chạm vẫn hiện', () => {
    const css = src('layout/layout.css');
    const block = css.slice(css.indexOf('@media (hover: hover)'));
    expect(block).toContain('.bo-cuc-menu-nhom li .bo-cuc-nut-bieu-tuong { opacity: 0;');
    expect(block).toContain('li:focus-within .bo-cuc-nut-bieu-tuong');
    expect(block).toContain("[aria-pressed='true'] { opacity: 1; }");
  });

  it('Hôm nay của giám đốc: công trình đèn đỏ là thẻ có đèn và mã, không phải danh sách gạch chân', () => {
    const role = src('ux/RoleToday.tsx');
    expect(role).toContain('className="vt-den-do"');
    expect(role).not.toContain('{row.ma} — {row.ten}');
  });
});
