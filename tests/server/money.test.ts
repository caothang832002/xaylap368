// docs/40 mục 4.2 — Tiền: bigint, tỷ lệ phần vạn, làm tròn một lần qua hàm chuẩn, chia phần dồn số lẻ.
// Mục 8: bài 12 (không có số thực, giá trị lớn) và bài 15 (chia 1.000.000.001 đồng cho ba thành viên).
import { describe, expect, it } from 'vitest';
import {
  allocate,
  applyRate,
  formatQuantity,
  lineAmount,
  parseQuantity,
  roundMoney,
  splitEvenly,
  sumMoney,
} from '../../app/server/src/money/money.js';
import { cellMoney, normalizeNumericText } from '../../app/server/src/boq/boq-parser.js';

describe('Tiền (mục 8, bài 12): không có số thực trong phép tính tiền', () => {
  it('Tiền: 999.999.999.999 đồng × 1.000.000 (khối lượng) vẫn chính xác đến từng đồng', () => {
    const price = 999_999_999_999n;
    const quantity = parseQuantity('1000000.0001')!; // 1.000.000,0001
    // 999.999.999.999 × 1.000.000,0001 = 1.000.000.000.098.999.999,9999 → 1.000.000.000.099.000.000 (nửa lên)
    const exact = 1_000_000_000_099_000_000n;
    expect(lineAmount(quantity, price)).toBe(exact);
    // Cùng phép tính bằng số thực double (chỉ giữ ~15–16 chữ số có nghĩa) cho kết quả sai.
    expect(BigInt(Math.round(Number(price) * 1000000.0001))).not.toBe(exact);
  });

  it('Tiền: cộng nhiều số lớn không mất đồng nào', () => {
    const values = Array.from({ length: 1000 }, () => 999_999_999_999n);
    expect(sumMoney(values)).toBe(999_999_999_999_000n);
  });

  it('Tiền: tỷ lệ phần vạn × số lớn, nhân trước chia sau, làm tròn một lần', () => {
    // 3,33% của 999.999.999.999 = 33.299.999.999,96 → 33.300.000.000 (nửa lên)
    expect(applyRate(999_999_999_999n, 333)).toBe(33_300_000_000n);
    // Nếu làm tròn tỷ lệ trước (sai thứ tự) sẽ lệch; ở đây chỉ một lần làm tròn.
    expect(applyRate(1n, 5000)).toBe(1n); // 0,5 đồng → 1 đồng
    expect(applyRate(1n, 4999)).toBe(0n);
  });

  it('Tiền: các hàm tiền từ chối số thực (kiểu bigint bắt buộc)', () => {
    // @ts-expect-error — số thực không được phép vào hàm tiền
    expect(() => roundMoney(1.5, 1n)).toThrow();
  });
});

describe('Làm tròn: một hàm chuẩn duy nhất roundMoney', () => {
  it('HALF_UP, DOWN, UP và đơn vị làm tròn theo hợp đồng', () => {
    expect(roundMoney(25n, 10n)).toBe(3n); // 2,5 → 3
    expect(roundMoney(24n, 10n)).toBe(2n);
    expect(roundMoney(-25n, 10n)).toBe(-3n); // đối xứng
    expect(roundMoney(29n, 10n, { mode: 'DOWN', unit: 1n })).toBe(2n);
    expect(roundMoney(21n, 10n, { mode: 'UP', unit: 1n })).toBe(3n);
    expect(roundMoney(1_234_567n, 1n, { mode: 'HALF_UP', unit: 1000n })).toBe(1_235_000n);
    expect(roundMoney(1_234_499n, 1n, { mode: 'HALF_UP', unit: 1000n })).toBe(1_234_000n);
  });

  it('thành tiền làm tròn theo từng dòng rồi mới cộng', () => {
    const q = parseQuantity('0.5')!;
    const lines = [lineAmount(q, 3n), lineAmount(q, 3n)]; // 1,5 → 2 mỗi dòng
    expect(sumMoney(lines)).toBe(4n); // khác với làm tròn trên tổng (3)
  });

  it('khối lượng thập phân cố định 4 chữ số lẻ', () => {
    expect(formatQuantity(parseQuantity('12.345')!)).toBe('12.3450');
    expect(formatQuantity(parseQuantity('12,34567')!)).toBe('12.3457');
    expect(parseQuantity('abc')).toBeNull();
  });
});

describe('Làm tròn (mục 8, bài 15): chia phần, phần lẻ dồn vào dòng chỉ định', () => {
  it('Làm tròn: chia 1.000.000.001 đồng cho ba thành viên liên danh, tổng ba phần đúng bằng số gốc', () => {
    const total = 1_000_000_001n;
    const shares = allocate(total, [1n, 1n, 1n], 0); // thành viên đứng đầu (dòng 0) nhận phần lẻ
    expect(sumMoney(shares)).toBe(total);
    expect(shares).toEqual([333_333_335n, 333_333_333n, 333_333_333n]);
  });

  it('chia theo tỷ trọng phần việc (40% / 35% / 25%) và chia đều nhiều kỳ, tổng luôn bằng số gốc', () => {
    const total = 1_000_000_001n;
    const shares = allocate(total, [40n, 35n, 25n], 0);
    expect(sumMoney(shares)).toBe(total);
    expect(shares[1]).toBe(350_000_000n);
    expect(shares[2]).toBe(250_000_000n);
    const periods = splitEvenly(100n, 3); // kỳ cuối nhận phần lẻ
    expect(periods).toEqual([33n, 33n, 34n]);
  });
});

describe('Đọc số trong ô Excel', () => {
  it('số kiểu Việt Nam và quốc tế', () => {
    expect(normalizeNumericText('1.234.567')).toBe('1234567');
    expect(normalizeNumericText('1.250,5')).toBe('1250.5');
    expect(normalizeNumericText('1,250.5')).toBe('1250.5');
    expect(normalizeNumericText('12,5')).toBe('12.5');
    expect(normalizeNumericText('1,234,567')).toBe('1234567');
    expect(normalizeNumericText('abc')).toBeNull();
  });

  it('ô số thực của Excel đổi sang đồng qua roundMoney, không qua phép tính số thực', () => {
    expect(cellMoney(0.1 + 0.2)).toBe(0n);
    expect(cellMoney(1_234_567.5)).toBe(1_234_568n);
    expect(cellMoney(999_999_999_999)).toBe(999_999_999_999n);
    expect(cellMoney('106.292.500')).toBe(106_292_500n);
  });
});
