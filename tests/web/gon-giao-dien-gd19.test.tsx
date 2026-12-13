// GD-19 (docs/60 mục 15.13): rà giao diện toàn bộ — các sửa dùng chung.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DataTable } from '../../app/web/src/components/ui';
import { chartColorVar } from '../../app/web/src/components/ui/charts/format';
import { buildProjectStatusDonut } from '../../app/web/src/overview/dashboard-v2';
import type { OverviewProject } from '../../app/web/src/overview/model';

const src = (p: string) => readFileSync(resolve(__dirname, '../../app/web/src', p), 'utf8');

describe('GD-19: rà giao diện', () => {
  it('bảng DataTable gắn nhãn cột cho từng ô để điện thoại hiện dạng thẻ', () => {
    render(<DataTable caption="Thử" columns={[{ key: 'a', header: 'Tên', render: (r: { a: string }) => r.a }, { key: 'b', header: '', render: () => 'x' }]} rows={[{ a: 'Một' }]} rowKey={(r) => r.a} />);
    expect(document.querySelector('table.ui-bang-the')).toBeTruthy();
    const cells = document.querySelectorAll('tbody td');
    expect(cells[0].getAttribute('data-nhan')).toBe('Tên');
    expect(cells[1].hasAttribute('data-nhan')).toBe(false);
    expect(src('components/ui/ui.css')).toContain('.ui-bang-the td::before { content: attr(data-nhan);');
  });

  it('vành khuyên Tổng quan dùng đúng đèn tổng máy chủ tính, cùng số với hàng "Sức khỏe dự án"', () => {
    const p = (id: string, mau: string) => ({ duAnId: id, den: { tong: { mau, lyDo: [] }, tienDo: { mau, lyDo: [] }, tien: null, chatLuong: null, anToan: null } }) as unknown as OverviewProject;
    const donut = buildProjectStatusDonut([p('a', 'DO'), p('b', 'DO'), p('c', 'VANG'), p('d', 'XANH'), p('e', 'CHUA_RO')], null, []);
    expect(donut.segments.map((s) => [s.label, s.value, s.color])).toEqual([
      ['Chậm hoặc vượt', 2, 'loi'], ['Cần chú ý', 1, 'cho'], ['Ổn', 1, 'dat'], ['Chưa đủ số liệu', 1, 'nhap'],
    ]);
  });

  it('màu "cần chú ý" trên biểu đồ là vàng nâu riêng, không trùng sắc đỏ', () => {
    expect(chartColorVar('cho', 0)).toBe('var(--bd-cho, var(--cho))');
    expect(src('theme.css')).toMatch(/--bd-cho: #b7791f;/);
  });

  it('bỏ câu "… vẫn mở ở trang này" ở mọi trang', () => {
    for (const f of ['pages/OverviewPage.tsx', 'pages/ApprovalInboxPage.tsx', 'pages/MyHrPage.tsx', 'pages/WorkInboxPage.tsx']) expect(src(f)).not.toContain('MergedNotice');
  });
});
