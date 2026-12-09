// Nhập dự toán Eta/GXD: ghép cột linh hoạt, giữ mã định mức. Bố cục là giả lập (PL-51, chưa đối chiếu tệp thật).
import { describe, expect, it } from 'vitest';
import { estimatePreview, mapEstimateHeader } from '../../app/server/src/cost/estimate-import.js';
import type { BoqSheet } from '../../app/server/src/boq/readers/types.js';

const eta: BoqSheet = {
  name: 'Du toan Eta',
  rows: [
    ['DỰ TOÁN ETA — tệp giả lập, chưa đối chiếu bản xuất thật'],
    ['STT', 'Mã định mức', 'Mã hiệu', 'Tên công tác', 'Đơn vị', 'Khối lượng', 'Đơn giá VL', 'Đơn giá NC', 'Đơn giá máy', 'Đơn giá tổng hợp', 'Thành tiền'],
    [1, 'AB.12345', 'BT01', 'Bê tông móng', 'm3', 10, 1_000_000, 200_000, 300_000, 1_500_000, 15_000_000],
    [2, 'AF.10001', 'DAT01', 'Đào đất móng', 'm3', 4, 0, 50_000, 80_000, 130_000, 520_000],
  ],
};

describe('nhập dự toán Excel', () => {
  it('nhận Eta, giữ mã định mức khác mã hiệu, tính thành tiền', () => {
    const preview = estimatePreview([eta]);
    expect(preview.phanMem).toBe('eta');
    expect(preview.loi).toEqual([]);
    expect(preview.dong).toHaveLength(2);
    expect(preview.dong[0].normCode).toBe('AB.12345');
    expect(preview.dong[0].code).toBe('BT01');
    expect(preview.dong[0].amount).toBe(15_000_000n);
    expect(preview.dong[0].lech).toBe(false);
    expect(preview.ghiChu).toContain('chưa đối chiếu');
  });

  it('dòng nhóm và ô trống cuối dòng không làm hỏng lần đọc', () => {
    const sheet: BoqSheet = {
      name: 'Du toan',
      rows: [
        ['Mã định mức', 'Mã hiệu', 'Tên công tác', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền'],
        ['', '', 'Phần móng'],
        ['AB.1', 'BT01', 'Bê tông', 'm3', 2, 1000],
      ],
    };
    const preview = estimatePreview([sheet]);
    expect(preview.loi).toEqual([]);
    expect(preview.dong).toHaveLength(1);
    expect(preview.dong[0].normCode).toBe('AB.1');
    expect(preview.dong[0].code).toBe('BT01');
    expect(preview.dong[0].amount).toBe(2_000n);
    expect(preview.canhBao.some((w) => w.includes('Phần móng'))).toBe(true);
  });

  it('cho ghép cột tay khi tiêu đề lạ', () => {
    const sheet: BoqSheet = {
      name: 'Sheet1',
      rows: [
        ['c1', 'c2', 'c3', 'c4', 'c5'],
        ['DM-9', 'Công tác giả', 'm', 2, 1000],
      ],
    };
    const header = mapEstimateHeader(['Mã định mức', 'Nội dung', 'ĐVT', 'KL', 'Thành tiền']);
    expect(header.mapping.normCode).toBe(0);
    const preview = estimatePreview([sheet], { headerRow: 1, mapping: { normCode: 0, description: 1, unit: 2, quantity: 3, unitPrice: 4 } });
    expect(preview.dong[0].normCode).toBe('DM-9');
    expect(preview.dong[0].description).toBe('Công tác giả');
  });

  it('nhận dấu hiệu GXD', () => {
    const sheet: BoqSheet = {
      name: 'GXD',
      rows: [
        ['Phần mềm GXD — giả lập'],
        ['Mã định mức', 'Tên công việc / Diễn giải khối lượng', 'ĐVT', 'Khối lượng', 'Đơn giá', 'Thành tiền'],
        ['GD.01', 'Xây tường', 'm2', 8, 250_000, 2_000_000],
      ],
    };
    const preview = estimatePreview([sheet]);
    expect(preview.phanMem).toBe('gxd');
    expect(preview.dong[0].normCode).toBe('GD.01');
    expect(preview.dong[0].amount).toBe(2_000_000n);
  });
});
