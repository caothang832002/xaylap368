# Hướng dẫn cho Claude Code

- Trả lời, ghi chú, thông báo lỗi giao diện bằng tiếng Việt. Tên biến, hàm bằng tiếng Anh.
- Mỗi yêu cầu pháp lý có mã `PL-xx` hoặc `LG-xx` trong `docs/10-yeu-cau-phap-ly.md`. Mã nguồn và bài kiểm thử liên quan ghi mã đó trong chú thích, để tra ngược "chức năng này theo quy định nào".
- Không tự đặt ra nội dung biểu mẫu hay công thức theo trí nhớ. Nếu văn bản gốc chưa có trong `docs/van-ban-goc/`, ghi `CHUA-DOI-CHIEU` và tạo Issue.
- Chỉ dùng dữ liệu trong `data/gia-lap/`. Không đưa số căn cước, tài khoản ngân hàng, số điện thoại thật vào kho.
- Luồng duyệt, hạn mức tiền, danh mục biểu mẫu riêng của 368 phải là cấu hình, không viết cứng vào mã.
- Tiền tính bằng số nguyên đồng (không dùng số thực). Làm tròn theo quy định trong hợp đồng, ghi rõ trong mã.
- Trước khi đóng một đầu việc: chạy toàn bộ kiểm thử, cập nhật cột "Trạng thái" trong bảng yêu cầu.
