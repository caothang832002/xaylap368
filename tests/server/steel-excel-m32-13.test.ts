// M32-13 (docs/67 mục 6.12, 4.7 điểm 4): đọc bảng Excel đường kính, đơn trọng của danh mục vật tư — kiểm tệp, không cần cơ sở dữ liệu.
// Không phải yêu cầu pháp lý (đơn trọng: CHUA-DOI-CHIEU, số do 368 nhập). Tiền không liên quan.
import { describe, expect, it } from 'vitest';
import { parseSteelExcel, type SteelMaterialRef } from '../../app/server/src/stock/steel-excel.js';

const MATERIALS = new Map<string, SteelMaterialRef>([
  ['d10', { id: 'm10', code: 'D10', unit: 'kg' }],
  ['d12', { id: 'm12', code: 'D12', unit: 'tấn' }],
  ['xm', { id: 'mxm', code: 'XM', unit: 'bao' }],
]);
const sheet = (rows: (string | number | null)[][]) => [{ name: 'Đơn trọng', rows }];

describe('M32-13: nhập đơn trọng từ Excel', () => {
  it('đọc cột Mã vật tư, Đường kính, Đơn trọng; đơn trọng dạng số nguyên ×10.000, chấp nhận dấu phẩy', () => {
    const r = parseSteelExcel(sheet([['Bảng đơn trọng giả lập'], ['Mã vật tư', 'Đường kính (mm)', 'Đơn trọng (kg/m)'], ['D10', 10, '0,617'], ['d12', '12', 0.888]]), MATERIALS);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => [x.code, x.diameterMm, x.unitWeight])).toEqual([['D10', 10, 6170n], ['D12', 12, 8880n]]);
  });

  it('kiểm như API sửa vật tư: đơn trọng lớn hơn 0 và không quá 100; đường kính 1–100; đơn vị phải là kg hoặc tấn', () => {
    const r = parseSteelExcel(
      sheet([['Mã vật tư', 'Đường kính', 'Đơn trọng'], ['D10', 0, '0,5'], ['D12', 12, 101], ['XM', 10, '1'], ['D99', 8, '0,3']]),
      MATERIALS,
    );
    expect(r.rows).toHaveLength(0);
    expect(r.errors.join('\n')).toMatch(/Dòng 2: Đường kính phải là số nguyên từ 1 đến 100 mm/);
    expect(r.errors.join('\n')).toMatch(/Dòng 3: Đơn trọng phải lớn hơn 0 và không quá 100 kg\/m/);
    expect(r.errors.join('\n')).toMatch(/Dòng 4: Vật tư có đơn trọng phải dùng đơn vị kg hoặc tấn/);
    expect(r.errors.join('\n')).toMatch(/Dòng 5: không có vật tư mã "D99"/);
    expect(parseSteelExcel(sheet([['Mã vật tư', 'Đơn trọng'], ['D12', '0,00001']]), MATERIALS).errors).toEqual(['Dòng 2: đơn trọng phải là số dương, tối đa 4 chữ số lẻ.']);
  });

  it('mã trùng trong tệp, dòng không ghi số, tệp không có cột mã đều báo lỗi; dòng trống bị bỏ qua', () => {
    const dup = parseSteelExcel(sheet([['Mã vật tư', 'Đơn trọng'], ['D10', '0,617'], [null, null], ['D10', '0,6'], ['D12', null]]), MATERIALS);
    expect(dup.rowCount).toBe(3);
    expect(dup.errors).toEqual(['Dòng 4: mã "D10" xuất hiện hai lần trong tệp.', 'Dòng 5: mã "D12" chưa ghi đường kính hay đơn trọng.']);
    expect(parseSteelExcel(sheet([['Tên', 'Số lượng'], ['a', 1]]), MATERIALS).errors[0]).toMatch(/cần cột "Mã vật tư"/);
  });
});
