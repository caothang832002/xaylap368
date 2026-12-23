// GY-0033 (bài 14; PL-07): kiểm ô "Ghi nhận đã duyệt" của phiên bản bản vẽ, để không nhận nội dung gõ cho có.
// Phần mềm không tra được văn bản của chủ đầu tư có thật hay không: người ghi nhận chịu trách nhiệm, tên và giờ ghi nhận được lưu.
// Chỉ kiểm phần chắc chắn: ngày duyệt không ở tương lai; tên lấy từ gợi ý của dự án hoặc ghi đủ từ hai chữ; số văn bản có số kèm ký hiệu.

export interface DrawingApproval {
  nguoiDuyet: string;
  vanBanDuyet: string;
  ngayDuyet: Date;
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi') === b.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

/** Câu báo lỗi đầu tiên, hoặc null nếu ghi nhận được. `todayIso` là ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
export function approvalProblem(input: DrawingApproval, known: readonly string[], todayIso: string): string | null {
  const words = input.nguoiDuyet.split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (!known.some((name) => same(name, input.nguoiDuyet)) && words.length < 2) {
    return 'Người hoặc đơn vị duyệt chưa rõ. Chọn trong danh sách gợi ý, hoặc ghi đủ họ tên, đủ tên đơn vị.';
  }
  if (!/\d/.test(input.vanBanDuyet) || !/[\p{L}/]/u.test(input.vanBanDuyet)) {
    return 'Số văn bản duyệt phải có cả số và ký hiệu, ví dụ 113/QĐ-BQLDA.';
  }
  if (input.ngayDuyet.toISOString().slice(0, 10) > todayIso) return 'Ngày duyệt không được sau hôm nay.';
  return null;
}
