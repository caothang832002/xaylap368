# Xây lắp 368 — Phần mềm quản trị tổng thể

Phần mềm quản trị tổng thể cho Công ty Cổ phần Xây lắp 368 (Nghệ An). Chạy thử tại một dự án ở Hà Nội, sau đó nhân rộng toàn Công ty.

Hướng xây dựng: giữ cách làm tốt hiện có của 368, chuẩn hóa những khâu còn làm tay hoặc dễ thất thoát, bổ sung ứng dụng AI mới và tính năng nổi bật của các phần mềm quản lý xây dựng, quản trị doanh nghiệp tiêu biểu. Mỗi chức năng ghi rõ nguồn gốc: `368` (giữ cách làm hiện tại), `CAI-TIEN`, `THAM-KHAO` (học từ phần mềm tiêu biểu), `AI`, `PHAP-LY` (bắt buộc theo quy định).

## Giai đoạn hiện tại

Làm trước các phần do pháp luật quy định (không phụ thuộc quy chế riêng của 368). Phần luồng duyệt, hạn mức, giao khoán, biểu mẫu riêng làm dạng cấu hình, điền vào khi 368 gửi tài liệu. Xem `docs/20-pham-vi-giai-doan-1.md`.

## Thư mục

- `docs/` — đặc tả, bảng yêu cầu pháp lý, phân công.
- `app/` — mã phần mềm (Claude Code tạo).
- `tests/` — kiểm thử; mỗi yêu cầu pháp lý có ít nhất một bài kiểm thử mang mã của nó.
- `data/gia-lap/` — dữ liệu giả lập. Không đưa dữ liệu thật của 368 vào kho này.

## Quy tắc chung

1. Chỉ Claude Code viết mã vào nhánh chính. Công cụ khác góp ý bằng Issue.
2. Không dùng dữ liệu thật cho đến khi 368 duyệt bảng dữ liệu PL-17.
3. Biểu mẫu và phép tính tiền dựng theo văn bản gốc, ghi rõ điều khoản trong `docs/10-yeu-cau-phap-ly.md`.
