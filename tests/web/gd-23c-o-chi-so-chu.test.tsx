// GD-23c (docs/60 mục 15.15): ô chỉ số hiện câu chữ ("không có quyền xem giá") được xuống dòng để trang Vật tư kho không tràn ngang
// trên điện thoại; con số, số tiền vẫn nằm một dòng. Bề rộng thật do bộ kiểm thử vai trò (Playwright) đo.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Kpi } from '../../app/web/src/components/ui';

describe('GD-23c: ô chỉ số chứa câu chữ', () => {
  it('câu chữ không có số thì được xuống dòng', () => {
    render(<Kpi label="Giá trị tồn kho" value="không có quyền xem giá" />);
    expect(screen.getByText('không có quyền xem giá')).toHaveClass('ui-so-lieu-gia-tri', 'ui-so-lieu-gia-tri-chu');
  });

  it('số tiền, số đếm giữ một dòng', () => {
    render(
      <>
        <Kpi label="Giá trị" value="100.000.000.000 đ" />
        <Kpi label="Số kho" value={12} />
      </>,
    );
    expect(screen.getByText('100.000.000.000 đ')).not.toHaveClass('ui-so-lieu-gia-tri-chu');
    expect(screen.getByText('12')).not.toHaveClass('ui-so-lieu-gia-tri-chu');
  });

  it('kiểu dáng: ô chữ cho xuống dòng, ô số không', () => {
    const css = readFileSync(resolve(__dirname, '../../app/web/src/components/ui/ui.css'), 'utf8');
    expect(css).toMatch(/\.ui-so-lieu-gia-tri \{[^}]*white-space: nowrap;/);
    expect(css).toMatch(/\.ui-so-lieu-gia-tri-chu \{[^}]*white-space: normal;/);
  });
});
