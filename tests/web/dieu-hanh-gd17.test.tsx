// GD-17 (docs/60 mục 15.11): khối đầu trang Điều hành theo bản mẫu V2 — chỉ lọc, xếp và trình bày số máy chủ trả.
import { describe, expect, it } from 'vitest';
import { laggingProjects, lagText, safetyAlertCount, scheduleAlerts } from '../../app/web/src/command/ExecutiveSummary';
import type { OverviewProject } from '../../app/web/src/overview/model';

const p = (ma: string, lech: number | null | undefined) => ({ duAnId: ma, ma, ten: ma, tienDoChenhLechPhanVan: lech }) as unknown as OverviewProject;

describe('GD-17: khối đầu trang Điều hành', () => {
  it('chỉ lấy dự án có bản tiến độ và thực tế thấp hơn kế hoạch, lệch nhiều nhất lên trước', () => {
    const rows = laggingProjects([p('A', -300), p('B', null), p('C', -2149), p('D', 0), p('E', 250), p('F', undefined)]);
    expect(rows.map((r) => r.ma)).toEqual(['C', 'A']);
  });

  it('chậm tiến độ và cần chú ý lấy theo đèn tiến độ máy chủ đã tính (ngưỡng cấu hình GD-15), đỏ trước vàng', () => {
    const d = (ma: string, lech: number, mau: string, anToan: string | null = 'XANH') =>
      ({ ...p(ma, lech), den: { tong: { mau, lyDo: [] }, tienDo: { mau, lyDo: [] }, tien: null, chatLuong: null, anToan: anToan ? { mau: anToan, lyDo: [] } : null } }) as unknown as OverviewProject;
    const list = [d('V1', -900, 'VANG'), d('X', -100, 'XANH'), d('D1', -1100, 'DO', 'DO'), d('D2', -2500, 'DO', 'VANG'), d('K', -600, 'VANG', null)];
    expect(scheduleAlerts(list).map((r) => r.ma)).toEqual(['D2', 'D1', 'V1', 'K']);
    expect(safetyAlertCount(list)).toBe(2);
    expect(safetyAlertCount([d('K', 0, 'XANH', null), p('Z', null)])).toBeNull(); // không được xem an toàn ở đâu: không hiện 0
  });

  it('độ lệch âm không lặp dấu trừ ở phần lẻ', () => {
    expect(lagText(-2149)).toBe('−21,49 điểm %');
    expect(lagText(-1630)).toBe('−16,3 điểm %');
    expect(lagText(-1400)).toBe('−14 điểm %');
    expect(lagText(0)).toBe('0 điểm %');
    expect(lagText(null)).toBe('—');
  });
});
