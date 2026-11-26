// Bộ đọc BOQ từ Excel kiểu cắm thêm (issue #1, bổ sung việc 4).
// Lõi (header-detection.ts, boq-parser.ts) không phụ thuộc phần mềm dự toán nào; mỗi phần mềm là một
// plugin khai báo từ khóa tiêu đề và dấu hiệu nhận dạng. Thêm mẫu mới = thêm plugin, không sửa lõi.

/** Giá trị một ô sau khi đọc: chuỗi, số (Excel lưu số dạng double), hoặc trống. */
export type CellValue = string | number | null;

export interface BoqSheet {
  name: string;
  /** Lưới ô, dòng trước cột sau, đánh số từ 0. Ô gộp được điền giá trị của ô gốc. */
  rows: CellValue[][];
}

export const BOQ_FIELDS = ['code', 'description', 'unit', 'quantity', 'unitPrice', 'amount'] as const;
export type BoqField = (typeof BOQ_FIELDS)[number];

/** Cách ghép cột: trường → chỉ số cột (từ 0). description và quantity là bắt buộc. */
export type ColumnMapping = Partial<Record<BoqField, number>>;

export interface HeaderMatch {
  /** Chỉ số dòng tiêu đề cuối cùng (dữ liệu bắt đầu sau dòng này). */
  headerRow: number;
  /** Số dòng tiêu đề (1 hoặc 2 khi tiêu đề có hai tầng). */
  headerRows: number;
  mapping: ColumnMapping;
  /** Điểm khớp tiêu đề, dùng để chọn trang tính và dòng tiêu đề tốt nhất. */
  score: number;
}

export interface BoqReaderPlugin {
  /** Mã plugin, ví dụ "g8". */
  id: string;
  /** Tên hiển thị, ví dụ "Dự toán G8". */
  name: string;
  /**
   * Trạng thái mẫu: CHUA_CO_TEP_MAU khi dấu hiệu nhận dạng mới dựa trên mô tả,
   * chưa đối chiếu tệp thật (chờ 368 gửi mục DA-13).
   */
  sampleStatus: 'CHUA_CO_TEP_MAU' | 'DA_DOI_CHIEU_TEP_MAU';
  /** Từ khóa tiêu đề cột bổ sung cho từng trường (đã bỏ dấu, chữ thường). */
  synonyms?: Partial<Record<BoqField, string[]>>;
  /** Điểm nhận dạng tệp (0 = không phải, càng cao càng chắc). */
  detect(sheet: BoqSheet, header: HeaderMatch | null): number;
  /** Bỏ qua dòng đặc thù của phần mềm (ví dụ dòng diễn giải khối lượng). */
  skipRow?(row: CellValue[], mapping: ColumnMapping): boolean;
}
