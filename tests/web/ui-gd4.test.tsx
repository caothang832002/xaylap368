// GD-4 (docs/60 mục 15): nền Giao diện 2.0 — bảng màu, nền xám tím rất nhạt, thanh menu xanh đen đậm với mục đang chọn
// là khối tím bo tròn chữ trắng, thẻ bo góc 16px bóng mềm khoảng thở rộng tiêu đề đậm, tương phản WCAG AA (cả chế độ
// sáng và chế độ tối tùy chọn), không đổi chức năng hay đường dẫn.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { Card } from '../../app/web/src/components/ui';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const SRC = join(process.cwd(), 'app/web/src');
const themeCss = readFileSync(join(SRC, 'theme.css'), 'utf8');
const layoutCss = readFileSync(join(SRC, 'layout/layout.css'), 'utf8');
const uiCss = readFileSync(join(SRC, 'components/ui/ui.css'), 'utf8');

function extractBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start < 0) throw new Error(`Không thấy khối ${selector} trong theme.css`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error(`Khối ${selector} chưa đóng ngoặc`);
}

function tokenFrom(block: string, name: string): string {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(block);
  if (!match) throw new Error(`Thiếu biến --${name}`);
  return match[1].trim();
}

function hexRgb(hex: string): [number, number, number] {
  const clean = hex.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(clean)) throw new Error(`Không phải mã màu #rrggbb: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(clean.slice(i, i + 2), 16)) as [number, number, number];
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = hexRgb(hex)
      .map((v) => v / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const lightBlock = extractBlock(themeCss, ':root {');
const darkBlock = extractBlock(themeCss, "[data-theme='toi']");

const ALL_PAIRS: [string, string][] = [
  ['chu', 'nen'],
  ['chu', 'be-mat'],
  ['chu-phu', 'be-mat'],
  ['chu-phu', 'nen'],
  ['chu-phu', 'be-mat-phu'],
  ['mau-chinh', 'be-mat'],
  ['mau-chinh', 'mau-chinh-nhat'],
  ['mau-chinh', 'nen'],
  ['chu-tren-chinh', 'mau-chinh'],
  ['chu-tren-nhan', 'mau-nhan'],
  ['dat', 'dat-nen'],
  ['dat', 'be-mat'],
  ['cho', 'cho-nen'],
  ['cho', 'be-mat'],
  ['loi', 'loi-nen'],
  ['loi', 'be-mat'],
  ['chu-tren-loi', 'loi'],
  ['nhap', 'nhap-nen'],
  ['tin', 'tin-nen'],
  ['menu-chu', 'menu-nen'],
  ['menu-chu-noi', 'menu-nen-noi'],
  ['menu-tieu-de', 'menu-nen'],
  ['menu-chu', 'menu-nen-noi'],
  ['menu-chon-chu', 'menu-chon-nen'],
];

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GD-4: bảng màu, nền, thanh menu, thẻ, bo góc, bóng, khoảng cách (docs/60 mục 15)', () => {
  it('nền nội dung kem rất nhạt, màu nhấn chính xanh lá đậm, menu xanh lá đen đậm (GD-17, docs/60 mục 15.11)', () => {
    const [nr, ng, nb] = hexRgb(tokenFrom(lightBlock, 'nen'));
    expect(nr).toBeGreaterThanOrEqual(238);
    expect(nb).toBeLessThan(ng); // sắc kem ấm: xanh dương thấp hơn hai kênh còn lại
    expect(nb).toBeLessThan(nr);

    const [pr, pg, pb] = hexRgb(tokenFrom(lightBlock, 'mau-chinh'));
    expect(pg).toBeGreaterThan(pr); // sắc xanh lá
    expect(pg).toBeGreaterThan(pb);

    const [mr, mg, mb] = hexRgb(tokenFrom(lightBlock, 'menu-nen'));
    expect(mr).toBeLessThan(30); // nền menu xanh lá đen đậm
    expect(mg).toBeLessThan(60);
    expect(mg).toBeGreaterThan(mr);
    expect(mb).toBeGreaterThan(mr);

    const [ar, ag, ab] = hexRgb(tokenFrom(lightBlock, 'menu-chon-nen'));
    expect(ab).toBeGreaterThan(ar); // khối tím – xanh dương bo tròn
    expect(ag).toBeGreaterThan(ar); // GD-12: xanh thép (trước là tím)
    expect(tokenFrom(lightBlock, 'menu-chon-chu').toLowerCase()).toBe('#ffffff');

    // Màu ngữ nghĩa cố định: xanh lá (đạt), cam (cần chú ý), đỏ (lỗi/trễ), xám (nháp/chưa bắt đầu).
    const [dr, dg, db] = hexRgb(tokenFrom(lightBlock, 'dat'));
    expect(dg).toBeGreaterThan(dr);
    expect(dg).toBeGreaterThan(db);
    const [cr, cg, cb] = hexRgb(tokenFrom(lightBlock, 'cho'));
    expect(cr).toBeGreaterThan(cg);
    expect(cg).toBeGreaterThan(cb);
    const [lr, lg, lb] = hexRgb(tokenFrom(lightBlock, 'loi'));
    expect(lr).toBeGreaterThan(lg * 2);
    expect(lr).toBeGreaterThan(lb * 2);
  });

  it('mọi cặp chữ/nền ở cả chế độ sáng (:root) và chế độ tối tùy chọn ([data-theme="toi"]) đều đạt WCAG AA (≥ 4,5:1)', () => {
    for (const [text, bg] of ALL_PAIRS) {
      expect(contrast(tokenFrom(lightBlock, text), tokenFrom(lightBlock, bg)), `sáng: ${text} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tokenFrom(darkBlock, text), tokenFrom(darkBlock, bg)), `tối: ${text} trên ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('thẻ bo góc 16px, bóng mềm, khoảng thở rộng và tiêu đề thẻ đậm; mục menu đang chọn dùng khối tím bo tròn', () => {
    expect(tokenFrom(lightBlock, 'bo-goc-lon')).toBe('16px');
    expect(tokenFrom(lightBlock, 'bo-goc-menu')).toBe('12px');
    expect(tokenFrom(lightBlock, 'the-dem')).toBe('20px');
    expect(tokenFrom(lightBlock, 'bong-nhe')).toContain('rgba(');

    expect(uiCss).toMatch(/\.ui-the\s*\{[^}]*border-radius:\s*var\(--bo-goc-lon\)/);
    expect(uiCss).toMatch(/\.ui-the\s*\{[^}]*box-shadow:\s*var\(--bong-nhe\)/);
    expect(uiCss).toMatch(/\.ui-the\s*\{[^}]*padding:\s*var\(--the-dem\)/);
    expect(uiCss).toMatch(/\.ui-the-dau h2\s*\{[^}]*font-weight:\s*700/);

    expect(layoutCss).toMatch(/\.bo-cuc-menu-muc\.active[^{]*\{[^}]*background:\s*var\(--menu-chon-nen\)/);
    expect(layoutCss).toMatch(/\.bo-cuc-menu-muc\.active[^{]*\{[^}]*color:\s*var\(--menu-chon-chu\)/);
    expect(layoutCss).toMatch(/\.bo-cuc-menu-muc\s*\{[^}]*border-radius:\s*var\(--bo-goc-menu\)/);
  });

  it('không đổi đường dẫn hay cấu trúc khung bố cục và thẻ trên trang Hôm nay, Dự án, Tổng quan', async () => {
    expect(parseRoute('#/hom-nay')).toEqual({ page: 'hom-nay' });
    expect(parseRoute('#/du-an')).toEqual({ page: 'du-an' });
    expect(parseRoute('#/tong-quan')).toEqual({ page: 'tong-quan', tab: 'tien' });

    mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu vượt giả lập' }],
      '/api/nhac-han': { muc: [] },
      '/api/cho-toi-duyet': { tong: 0 },
      '/api/viec-cua-toi': { so: 0 },
    });
    const me = { hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['DU_AN_XEM'] }] };
    render(
      <AppShell me={me} route={{ page: 'hom-nay' }} onLogout={() => undefined}>
        <Card title="Khối thử nghiệm">Nội dung thẻ</Card>
      </AppShell>,
    );
    const nav = screen.getByRole('navigation', { name: 'Chức năng chính' });
    const activeLink = within(nav).getByRole('link', { name: 'Hôm nay' });
    expect(activeLink).toHaveClass('bo-cuc-menu-muc', 'active');
    expect(activeLink).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Tất cả chức năng' })); // GY-0025b: vai trò nào cũng mở menu gọn trước
    expect(within(nav).getByRole('link', { name: 'Tổng quan' })).toHaveAttribute('href', '#/tong-quan');
    expect(within(nav).getByRole('link', { name: 'Dự án' })).toHaveAttribute('href', '#/du-an');
    const cardHeading = screen.getByRole('heading', { level: 2, name: 'Khối thử nghiệm' });
    expect(cardHeading.closest('.ui-the')).not.toBeNull();
  });
});
