// M32-16e (docs/66 mục 7; docs/67 mục 4.5): Tổng quan ghi rõ nguồn "số đầu kỳ" ở các ô đã cộng số đầu kỳ đã duyệt. Số liệu giả lập.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OverviewHeadline } from '../../app/web/src/overview/OverviewHeadline';
import { openingProjectCount, type OverviewNumbers, type OverviewOpening } from '../../app/web/src/overview/model';
import { openingNote } from '../../app/web/src/overview/output';

const TOTALS = { giaTriHopDong368: '1000', daNghiemThu368: '400', daXuatHoaDon368: '0', daThu368: '300', conPhaiThu368: '100', phaiThuQuaHan368: '0' } as unknown as OverviewNumbers;
const opening = (over: Partial<OverviewOpening>): OverviewOpening => ({ ngayChot: '2026-03-31', apDung: true, daNghiemThu: '1', daThu: '1', noPhieuGia: '1', khongQuyDuocTruocThue: false, ...over });

describe('M32-16e: nguồn "số đầu kỳ" trên Tổng quan', () => {
  it('đếm dự án đã cộng số đầu kỳ: chỉ khi đã áp dụng và người xem thấy số tiền', () => {
    expect(openingProjectCount([{ soDauKy: opening({}) }, { soDauKy: opening({ apDung: false }) }, { soDauKy: opening({ daThu: null }) }, { soDauKy: null }, {}])).toBe(1);
  });

  it('thẻ Đã nghiệm thu, Đã thu ghi "gồm số đầu kỳ"; không có thì không ghi', () => {
    render(<OverviewHeadline totals={TOTALS} projectCount={3} today="2026-12-07" openingProjects={2} />);
    expect(screen.getByText('40% giá trị hợp đồng · gồm số đầu kỳ của 2 dự án')).toBeTruthy();
    expect(screen.getByText(/còn phải thu .* · gồm số đầu kỳ của 2 dự án/)).toBeTruthy();
    const plain = render(<OverviewHeadline totals={TOTALS} projectCount={3} today="2026-12-07" />);
    expect(plain.queryAllByText(/gồm số đầu kỳ/)).toHaveLength(2); // chỉ hai thẻ của lần vẽ đầu
  });

  it('chú thích sản lượng năm của khối công ty', () => {
    expect(openingNote('nhật ký đã xác nhận', undefined)).toBe('nhật ký đã xác nhận');
    expect(openingNote('nhật ký đã xác nhận', { soDuAn: 2, soDuAnKhongQuyDuoc: 0 })).toBe('nhật ký đã xác nhận · gồm số đầu kỳ của 2 dự án');
    expect(openingNote('', { soDuAn: 0, soDuAnKhongQuyDuoc: 1 })).toBe('1 dự án chưa cộng số đầu kỳ (các hợp đồng khác thuế suất)');
  });
});
