// GD-12 (docs/60 mục 15.7): thẻ chỉ số chính có đường xu hướng nhỏ tùy chọn; bảng màu xanh thép.
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HeadlineStat, sparkPoints } from '../../app/web/src/components/ui/HeadlineStats';
import { completedMonthCashSpark } from '../../app/web/src/overview/OverviewHeadline';

const month = (thang: string, thu: string) => ({ thang, thu, chi: '0', thuan: thu, luyKe: thu });

describe('GD-12: đường xu hướng trên thẻ chỉ số chính', () => {
  it('sparkPoints trải đều theo chiều ngang, điểm lớn nhất ở trên, dãy phẳng nằm giữa khung', () => {
    expect(sparkPoints([0, 10])).toBe('2,26 70,2');
    expect(sparkPoints([5, 5, 5])).toBe('2,14 36,14 70,14');
  });

  it('không có dãy điểm hoặc chỉ 1 điểm thì không vẽ đường', () => {
    const { container, rerender } = render(<HeadlineStat label="Đã thu" value="1 tỷ" icon={<i />} accent="luc" />);
    expect(container.querySelector('.tq-dau-duong')).toBeNull();
    rerender(<HeadlineStat label="Đã thu" value="1 tỷ" icon={<i />} accent="luc" spark={[1]} />);
    expect(container.querySelector('.tq-dau-duong')).toBeNull();
  });

  it('có dãy điểm thì vẽ đường, ẩn với trình đọc màn hình, kèm chú thích', () => {
    const { container } = render(<HeadlineStat label="Đã thu" value="1 tỷ" icon={<i />} accent="luc" spark={[1, 3, 2]} sparkLabel="6 tháng" />);
    const line = container.querySelector('.tq-dau-duong');
    expect(line?.getAttribute('aria-hidden')).toBe('true');
    expect(line?.querySelector('polyline')?.getAttribute('points')?.split(' ')).toHaveLength(3);
    expect(line?.textContent).toBe('6 tháng');
  });

  it('dãy tiền thu bỏ tháng đang chạy dở, lấy tối đa 6 tháng đã trọn, dưới 2 tháng thì không vẽ', () => {
    const data = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((t, i) => month(t, String((i + 1) * 1_000_000_000)));
    expect(completedMonthCashSpark(data, '2026-12-07')).toEqual([2000, 3000, 4000, 5000, 6000, 7000]);
    expect(completedMonthCashSpark([month('2026-11', '5'), month('2026-12', '1')], '2026-12-07')).toBeUndefined();
    expect(completedMonthCashSpark(null, '2026-12-07')).toBeUndefined();
  });
});
