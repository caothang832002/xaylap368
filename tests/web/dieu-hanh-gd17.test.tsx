// GD-17 (docs/60 mục 15.11): khối đầu trang Điều hành theo bản mẫu V2 — chỉ lọc, xếp và trình bày số máy chủ trả.
import { describe, expect, it } from 'vitest';
import { laggingProjects, lagText } from '../../app/web/src/command/ExecutiveSummary';
import type { OverviewProject } from '../../app/web/src/overview/model';

const p = (ma: string, lech: number | null | undefined) => ({ duAnId: ma, ma, ten: ma, tienDoChenhLechPhanVan: lech }) as unknown as OverviewProject;

describe('GD-17: khối đầu trang Điều hành', () => {
  it('chỉ lấy dự án có bản tiến độ và thực tế thấp hơn kế hoạch, lệch nhiều nhất lên trước', () => {
    const rows = laggingProjects([p('A', -300), p('B', null), p('C', -2149), p('D', 0), p('E', 250), p('F', undefined)]);
    expect(rows.map((r) => r.ma)).toEqual(['C', 'A']);
  });

  it('độ lệch âm không lặp dấu trừ ở phần lẻ', () => {
    expect(lagText(-2149)).toBe('−21,49 điểm %');
    expect(lagText(-1630)).toBe('−16,3 điểm %');
    expect(lagText(-1400)).toBe('−14 điểm %');
    expect(lagText(0)).toBe('0 điểm %');
    expect(lagText(null)).toBe('—');
  });
});
