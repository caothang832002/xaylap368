# M30-4 — Tiến độ việc

Đã làm khối Tiến độ trên chi tiết việc (docs/63 mục 6.2) và thanh nguồn trên thẻ bảng (mục 6.1).

- Chọn cách tính: cách dùng được thì chọn được, cách chưa dùng được hiện lý do. Giờ ước tính (lưu bằng phút), khối lượng phải làm, ngày bắt đầu.
- Hai dòng cạnh nhau: người làm báo và người giao chấm. Dòng hiệu lực ghi phần trăm và nguồn (báo, chấm, máy tính). Dự kiến trễ thì báo, hạn hiệu lực không đổi.
- Nút Cập nhật tiến độ (người làm, cách mới, đang nhận hoặc đang làm) và Chấm lại (người giao hoặc người duyệt, không phải việc tự giao). Hộp thoại gửi đúng đường báo hoặc chấm. Lịch sử chỉ xem, không sửa, không xóa.
- Thẻ Kanban lấy phần trăm hiệu lực, chữ nguồn và cờ dự kiến trễ. Trên điện thoại, nút Cập nhật của cách mới gọi báo tiến độ.
- Thêm cột `estimatedMinutes` (migration `20261201200000_viec_m30_4_gio_uoc_tinh`). Người giao hoặc người làm sửa giờ, ghi sự kiện «Sửa giờ ước tính.». M30-5 dùng lại cột này, không thêm cột nữa.

Kiểm thử: `tests/web/work-progress-m30-4.test.tsx`, `tests/server/work-progress-m30-4.test.ts`, và nhãn thanh tiến độ trong `tests/web/work-kanban.test.tsx`.

`npm run typecheck` đạt.

`npm test` lần chạy đầy đủ đầu: 1.819 bài đạt, 7 bài bỏ qua. Ba tệp nạp công ty giả lập lỗi 500 và ECONNRESET khi 203 tiến trình cùng mở cơ sở dữ liệu. Chạy lại riêng ba tệp đó thì 10 bài đạt. Hai lần `npm test` sau bị quá tải (hết giờ, bài bỏ qua, đụng cấu hình dùng chung). Bài M30-4 và bảng việc đạt ở lần chạy đầy đủ đầu.
