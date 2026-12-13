// KT-VT (issue #53, 13/12/2026): chọn thẻ mở khi vào một trang từ menu. Đường dẫn của menu không ghi thẻ, nên bộ định tuyến
// đặt thẻ mặc định (ví dụ "Tồn kho", "Đang ở đâu", "Hộp thư đi"). Người không có quyền ở thẻ mặc định nhưng có quyền ở thẻ khác
// thì mở thẻ đầu tiên họ được thấy, thay vì mở thẻ mặc định rồi nhận lỗi không có quyền. Chỉ để chọn thẻ hiển thị; máy chủ vẫn
// kiểm quyền từng lệnh gọi, không nới quyền nào.

/**
 * Thẻ sẽ hiển thị: giữ thẻ đang chọn nếu người dùng được thấy; không thì thẻ đầu tiên được thấy.
 * Trả `null` khi người dùng không được thấy thẻ nào (trang báo không có quyền ở dự án này, không gọi dữ liệu).
 */
export function chooseTab<T extends string>(active: T, visible: readonly T[]): T | null {
  if (visible.includes(active)) return active;
  return visible[0] ?? null;
}
