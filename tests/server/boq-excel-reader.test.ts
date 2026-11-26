// CON-01, issue #1 bổ sung việc 4: bộ đọc BOQ từ Excel tự nhận dạng tiêu đề và cột, không bắt chọn phần mềm,
// cộng lại tổng so với tệp gốc và báo dòng lệch. Dùng tệp giả lập (chưa có tệp thật, chờ DA-13).
import { describe, expect, it } from 'vitest';
import { parseBoqRows } from '../../app/server/src/boq/boq-parser.js';
import { readWorkbook } from '../../app/server/src/boq/excel.js';
import { detectBoqLayout, listBoqPlugins, registerBoqPlugin } from '../../app/server/src/boq/readers/registry.js';
import { g8StyleBoq, genericBoqWithProblems, gxdStyleBoq } from './helpers/boq-files.js';

async function analyse(buffer: Buffer) {
  const sheets = await readWorkbook(buffer);
  const detection = detectBoqLayout(sheets);
  if (!detection?.header) throw new Error('Không nhận dạng được');
  return { detection, parsed: parseBoqRows(detection.sheet, detection.header.headerRow, detection.header.mapping, detection.plugin) };
}

describe('CON-01: nhập BOQ từ Excel (bộ đọc cắm thêm)', () => {
  it('kiểu G8: nhận phần mềm, bỏ dòng đánh số, dòng nhóm, dòng diễn giải, dòng cộng; tổng khớp', async () => {
    const { detection, parsed } = await analyse(await g8StyleBoq());
    expect(detection.plugin.id).toBe('g8');
    expect(detection.sheet.name).toBe('Du toan chi tiet');
    expect(detection.header!.mapping).toEqual({ code: 1, description: 2, unit: 3, quantity: 4, unitPrice: 5, amount: 6 });
    expect(parsed.errors).toEqual([]);
    expect(parsed.lines.map((l) => l.code)).toEqual(['AF.11213', 'AF.61120', 'AG.32511']);
    expect(parsed.lines[0]).toMatchObject({ quantity: '125.5000', unitPrice: 1_850_000n, amount: 232_175_000n, section: 'PHẦN MỐ TRỤ' });
    expect(parsed.lines[2].section).toBe('PHẦN KẾT CẤU NHỊP');
    expect(parsed.computedTotal).toBe(1_294_627_500n);
    expect(parsed.fileTotal).toBe(1_294_627_500n);
    expect(parsed.mismatchedRows).toEqual([]);
  });

  it('kiểu GXD: tiêu đề hai tầng có ô gộp, chữ ký ở cuối trang; thành tiền làm tròn theo dòng', async () => {
    const { detection, parsed } = await analyse(await gxdStyleBoq());
    expect(detection.plugin.id).toBe('gxd');
    expect(detection.header!.mapping).toMatchObject({ description: 2, quantity: 4, unitPrice: 5, amount: 6 });
    expect(parsed.errors).toEqual([]);
    // 12,5 × 35.000.001 = 437.500.012,5 → 437.500.013 (nửa lên, theo dòng)
    expect(parsed.lines[1].amount).toBe(437_500_013n);
    expect(parsed.computedTotal).toBe(493_892_564n);
    expect(parsed.fileTotal).toBe(493_892_564n);
  });

  it('không rõ phần mềm: tiêu đề viết tắt, số kiểu Việt Nam; báo dòng lệch và dòng lỗi theo số dòng Excel', async () => {
    const { detection, parsed } = await analyse(await genericBoqWithProblems());
    expect(detection.plugin.id).toBe('chung');
    expect(detection.sheet.name).toBe('BOQ');
    expect(parsed.lines[0]).toMatchObject({ quantity: '1250.5000', unitPrice: 85_000n, amount: 106_292_500n, mismatch: false });
    // 3.400 × 210.000 = 714.000.000 nhưng tệp ghi 700.000.000 → dòng 3 lệch.
    expect(parsed.mismatchedRows).toEqual([3]);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].message).toMatch(/^Dòng 4: khối lượng "abc" không phải số/);
  });

  it('thêm phần mềm mới bằng plugin, không sửa lõi', async () => {
    registerBoqPlugin({
      id: 'thu-nghiem',
      name: 'Phần mềm thử nghiệm',
      sampleStatus: 'CHUA_CO_TEP_MAU',
      synonyms: { description: ['mo ta hang muc'] },
      detect: (sheet) => (sheet.rows.flat().some((c) => c === 'XUAT TU PHAN MEM THU NGHIEM') ? 80 : 0),
    });
    expect(listBoqPlugins().some((p) => p.id === 'thu-nghiem')).toBe(true);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('KL');
    ws.addRow(['XUAT TU PHAN MEM THU NGHIEM']);
    ws.addRow(['Mô tả hạng mục', 'Đơn vị', 'Khối lượng', 'Đơn giá']);
    ws.addRow(['Cọc khoan nhồi D1500', 'm', 120, 9_500_000]);
    const { detection, parsed } = await analyse(Buffer.from(await wb.xlsx.writeBuffer()));
    expect(detection.plugin.id).toBe('thu-nghiem');
    expect(parsed.lines[0]).toMatchObject({ description: 'Cọc khoan nhồi D1500', amount: 1_140_000_000n });
  });

  it('tệp .xls cũ được báo rõ cần lưu lại dạng .xlsx', async () => {
    const xls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(readWorkbook(xls)).rejects.toThrow(/lưu lại dạng \.xlsx/);
  });
});
