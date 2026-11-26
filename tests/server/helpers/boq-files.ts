// Tệp Excel BOQ GIẢ LẬP theo các kiểu bố trí thường gặp ở phần mềm dự toán (chưa có tệp thật, chờ DA-13).
// Tên công trình, số liệu đều là giả.
import ExcelJS from 'exceljs';

type Row = (string | number | null)[];

async function build(sheetName: string, rows: Row[], merges: string[] = []): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet('Thong tin').addRow(['Trang thông tin, không phải BOQ']);
  const ws = wb.addWorksheet(sheetName);
  for (const row of rows) ws.addRow(row);
  for (const range of merges) ws.mergeCells(range);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Kiểu "G8": tiêu đề một dòng, dòng đánh số cột, dòng nhóm, dòng diễn giải khối lượng, dòng cộng và tổng cộng. */
export function g8StyleBoq(): Promise<Buffer> {
  return build('Du toan chi tiet', [
    ['CÔNG TRÌNH: CẦU SÔNG GIẢ LẬP (dữ liệu giả)'],
    ['BẢNG DỰ TOÁN CHI TIẾT'],
    ['Lập bằng phần mềm Dự toán G8'],
    [],
    ['STT', 'Mã hiệu', 'Nội dung công việc', 'Đơn vị', 'Khối lượng', 'Đơn giá', 'Thành tiền'],
    ['(1)', '(2)', '(3)', '(4)', '(5)', '(6)', '(7)'],
    ['A', null, 'PHẦN MỐ TRỤ', null, null, null, null],
    [1, 'AF.11213', 'Bê tông móng trụ T1, đá 1x2, M300', 'm3', 125.5, 1_850_000, 232_175_000],
    [null, null, '- Trụ T1: 2 x 5,5 x 11,409', null, null, null, null],
    [2, 'AF.61120', 'Cốt thép móng trụ, đường kính ≤18mm', 'tấn', 12.345, 24_500_000, 302_452_500],
    [null, null, 'Cộng hạng mục', null, null, null, 534_627_500],
    ['B', null, 'PHẦN KẾT CẤU NHỊP', null, null, null, null],
    [3, 'AG.32511', 'Lắp đặt dầm Super T, L=38,3m', 'dầm', 8, 95_000_000, 760_000_000],
    [null, null, 'TỔNG CỘNG', null, null, null, 1_294_627_500],
  ]);
}

/** Kiểu "GXD": tiêu đề hai tầng có ô gộp, chữ ký phần mềm ở cuối trang. */
export function gxdStyleBoq(): Promise<Buffer> {
  return build(
    'Bang khoi luong',
    [
      ['BẢNG KHỐI LƯỢNG MỜI THẦU (giả lập)'],
      [],
      ['STT', 'Mã hiệu', 'Tên công việc / Diễn giải khối lượng', 'Đơn vị', 'Khối lượng', 'Giá trị (đồng)', null],
      [null, null, null, null, null, 'Đơn giá', 'Thành tiền'],
      [1, 'AB.11312', 'Đào nền đường bằng máy, đất cấp II', '100m3', 45.678, 1_234_567, 56_392_551],
      [2, 'AD.11222', 'Móng cấp phối đá dăm lớp dưới', '100m3', 12.5, 35_000_001, 437_500_013],
      [null, null, 'Tổng cộng', null, null, null, 493_892_564],
      ['Phần mềm Dự toán GXD - dữ liệu giả lập'],
    ],
    ['A3:A4', 'B3:B4', 'C3:C4', 'D3:D4', 'E3:E4', 'F3:G3'],
  );
}

/** Kiểu không rõ phần mềm: tiêu đề viết tắt, số dạng chuỗi kiểu Việt Nam, một dòng lệch, một dòng lỗi. */
export function genericBoqWithProblems(): Promise<Buffer> {
  return build('BOQ', [
    ['Mã CV', 'Danh mục công việc', 'ĐVT', 'KL', 'Đ.Giá', 'T.Tiền'],
    ['DD.001', 'Đắp nền đường K95', 'm3', '1.250,5', '85.000', '106.292.500'],
    ['DD.002', 'Rải thảm bê tông nhựa hạt trung', 'm2', '3.400', '210.000', '700.000.000'],
    ['DD.003', 'Sơn kẻ vạch', 'm2', 'abc', '150.000', null],
  ]);
}
