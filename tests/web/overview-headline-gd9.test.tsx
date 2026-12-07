// GD-9 (docs/60 mục 15.6): hàng bốn chỉ số chính đầu Tổng quan — số rút gọn, phần trăm hiển thị, xu hướng tháng đã trọn, số bị che.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { completedMonthCashTrend, OverviewHeadline, percentText } from '../../app/web/src/overview/OverviewHeadline';
import type { OverviewNumbers } from '../../app/web/src/overview/model';

const TOTALS = {
  giaTriHopDong368: '3021615407483',
  daNghiemThu368: '950720602559',
  daXuatHoaDon368: '477220181420',
  daThu368: '249552204743',
  conPhaiThu368: '588550465378',
  phaiThuQuaHan368: '124445342391',
} as unknown as OverviewNumbers;

const month = (thang: string, thu: string) => ({ thang, thu, chi: '0', thuan: '0', luyKe: '0' });

describe('GD-9: hàng chỉ số chính', () => {
  it('phần trăm hiển thị một chữ số thập phân, mẫu số 0 hoặc số bị che thì không có', () => {
    expect(percentText('950720602559', '3021615407483')).toBe('31,5%');
    expect(percentText('1', '4')).toBe('25%');
    expect(percentText('1', '0')).toBeNull();
    expect(percentText('352850000', '3021615407483')).toBe('dưới 0,1%');
    expect(percentText(null, '10')).toBeNull();
  });

  it('xu hướng tiền thu bỏ tháng đang chạy dở', () => {
    const cash = [month('2026-10', '98367771479'), month('2026-11', '95786526986'), month('2026-12', '0')];
    const trend = completedMonthCashTrend(cash, '2026-12-07');
    expect(trend?.direction).toBe('down');
    expect(trend?.text).toBe('Tháng 11/26: −2,6% so tháng 10/26');
    expect(completedMonthCashTrend(cash.slice(0, 2), '2026-12-07')).toBeUndefined();
  });

  it('bốn thẻ có số rút gọn, số đầy đủ trong nhãn đọc, phải thu quá hạn tô đỏ; số bị che hiện gạch', () => {
    const { container } = render(<OverviewHeadline totals={TOTALS} projectCount={21} today="2026-12-07" />);
    expect(screen.getByRole('link', { name: /Giá trị hợp đồng phần 368: 3\.021\.615\.407\.483/ })).toBeTruthy();
    expect(screen.getByText('21 dự án đang theo dõi')).toBeTruthy();
    expect(screen.getByText('31,5% giá trị hợp đồng')).toBeTruthy();
    expect(screen.getByText('21,1% số còn phải thu')).toBeTruthy();
    expect(container.querySelector('.tq-dau-do')).not.toBeNull();

    const hidden = render(<OverviewHeadline totals={{ ...TOTALS, daThu368: null, phaiThuQuaHan368: '0' } as OverviewNumbers} projectCount={1} today="2026-12-07" />);
    expect(hidden.getByRole('link', { name: 'Đã thu: không được xem' })).toBeTruthy();
    expect(hidden.getByText('không có khoản quá hạn')).toBeTruthy();
    expect(hidden.container.querySelector('.tq-dau-do')).toBeNull();
  });
});
