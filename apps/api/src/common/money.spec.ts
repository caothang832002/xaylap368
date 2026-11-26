import { allocate, applyRate, divRound, formatVnd, lineAmount, sumMoney } from './money';

describe('Tiền – docs/40 mục 4.2', () => {
  it('divRound nửa lên, đối xứng số âm', () => {
    expect(divRound(25n, 10n)).toBe(3n);
    expect(divRound(24n, 10n)).toBe(2n);
    expect(divRound(-25n, 10n)).toBe(-3n);
    expect(divRound(25n, 10n, 'DOWN')).toBe(2n);
    expect(divRound(21n, 10n, 'UP')).toBe(3n);
    expect(() => divRound(1n, 0n)).toThrow();
  });

  it('applyRate dùng phần vạn: 10% = 1000', () => {
    expect(applyRate(1_000_000n, 1000)).toBe(100_000n);
    expect(applyRate(333n, 250)).toBe(8n); // 8,325 → 8
    expect(() => applyRate(100n, 10.5)).toThrow();
  });

  it('Bài 12: giá trị lớn 999.999.999.999 đồng không mất chính xác', () => {
    const big = 999_999_999_999n;
    expect(applyRate(big, 500)).toBe(50_000_000_000n); // 49.999.999.999,95 → làm tròn
    expect(sumMoney([big, big, big])).toBe(2_999_999_999_997n);
    expect(lineAmount(123_456_789n, 3, big)).toBe(123_456_788_999_876_543n); // 123.456,789 × 999.999.999.999
  });

  it('Thành tiền một dòng: khối lượng có phần thập phân', () => {
    // 12,345 m3 × 1.500.000 đ = 18.517.500 đ
    expect(lineAmount(12_345n, 3, 1_500_000n)).toBe(18_517_500n);
    // 0,333 × 10 đ = 3,33 → 3
    expect(lineAmount(333n, 3, 10n)).toBe(3n);
  });

  it('Bài 15: chia 1.000.000.001 đồng cho ba thành viên, tổng đúng bằng số gốc', () => {
    const parts = allocate(1_000_000_001n, [1n, 1n, 1n]);
    expect(sumMoney(parts)).toBe(1_000_000_001n);
    expect(parts).toEqual([333_333_335n, 333_333_333n, 333_333_333n]);
  });

  it('Chia theo phần việc liên danh 40/60, phần lẻ dồn vào dòng chỉ định', () => {
    const parts = allocate(100_000_000_001n, [40n, 60n], 1);
    expect(parts[0]).toBe(40_000_000_000n);
    expect(parts[1]).toBe(60_000_000_001n);
  });

  it('Hiển thị kiểu Việt Nam', () => {
    expect(formatVnd(1_234_567_890n)).toBe('1.234.567.890 đ');
    expect(formatVnd(-5_000n)).toBe('-5.000 đ');
    expect(formatVnd(0n)).toBe('0 đ');
  });
});
