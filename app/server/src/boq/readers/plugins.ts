// Plugin cho các phần mềm dự toán phổ biến ở Việt Nam (issue #1, bổ sung việc 4).
//
// CHƯA CÓ TỆP MẪU THẬT (chờ 368 gửi mục DA-13): dấu hiệu nhận dạng và từ khóa dưới đây là giả định hợp lý
// về cách các phần mềm ghi tiêu đề và tên phần mềm trên trang, đã thử với tệp giả lập tự tạo.
// Khi có tệp thật: sửa hoặc thêm plugin trong tệp này, đổi sampleStatus, thêm tệp mẫu vào bài kiểm thử.
// Lõi đọc không cần sửa.
//
// Việc chọn plugin chỉ ảnh hưởng tên phần mềm hiển thị và từ khóa bổ sung; người dùng không phải chọn
// phần mềm, và luôn sửa được cách ghép cột trước khi nhận.
import { sheetSignatureText } from './text.js';
import type { BoqReaderPlugin, BoqSheet, CellValue, ColumnMapping } from './types.js';

/** Plugin chỉ khác nhau ở tên, dấu hiệu nhận dạng và từ khóa bổ sung. */
function signaturePlugin(
  id: string,
  name: string,
  signature: RegExp,
  synonyms?: BoqReaderPlugin['synonyms'],
): BoqReaderPlugin {
  return {
    id,
    name,
    sampleStatus: 'CHUA_CO_TEP_MAU',
    synonyms,
    detect(sheet: BoqSheet) {
      const text = `${sheetSignatureText(sheet.rows)} | ${sheet.name.toLowerCase()}`;
      return signature.test(text) ? 50 : 0;
    },
  };
}

/** Dòng diễn giải khối lượng (ví dụ "- Trụ T1: 2 x 3,5 x 1,2") nằm dưới dòng công việc, không phải dòng BOQ. */
function isMeasurementDetailRow(row: CellValue[], mapping: ColumnMapping): boolean {
  const description = mapping.description === undefined ? null : row[mapping.description];
  const code = mapping.code === undefined ? null : row[mapping.code];
  const unitPrice = mapping.unitPrice === undefined ? null : row[mapping.unitPrice];
  return (
    typeof description === 'string' &&
    /^\s*[-+*]\s/.test(description) &&
    (code === null || code === '') &&
    (unitPrice === null || unitPrice === '')
  );
}

export const GENERIC_PLUGIN: BoqReaderPlugin = {
  id: 'chung',
  name: 'Bảng khối lượng chung (không rõ phần mềm)',
  sampleStatus: 'DA_DOI_CHIEU_TEP_MAU',
  detect: () => 1,
  skipRow: isMeasurementDetailRow,
};

export const BUILTIN_PLUGINS: BoqReaderPlugin[] = [
  { ...signaturePlugin('g8', 'Dự toán G8', /\bg8\b|dutoang8|du toan g8/), skipRow: isMeasurementDetailRow },
  signaturePlugin('eta', 'Dự toán Eta', /\beta\b|dutoaneta|du toan eta/),
  signaturePlugin('delta', 'Dự toán Delta', /\bdelta\b/),
  signaturePlugin('f1', 'Dự toán F1', /\bf1\b|du toan f1/),
  signaturePlugin('bnsc', 'Dự toán BNSC', /\bbnsc\b/),
  {
    ...signaturePlugin('gxd', 'Dự toán GXD', /\bgxd\b|giaxaydung|gia xay dung/, {
      description: ['ten cong viec / dien giai khoi luong', 'noi dung cong viec / dien giai'],
    }),
    skipRow: isMeasurementDetailRow,
  },
  signaturePlugin('acitt', 'Dự toán Acitt', /\bacitt\b/),
  signaturePlugin('adtpro', 'Dự toán ADTPro', /\badt ?pro\b/),
  signaturePlugin('escon', 'Dự toán ESCON', /\bescon\b/),
  GENERIC_PLUGIN,
];
