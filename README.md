# Xây lắp 368 — Phần mềm quản trị tổng thể

Phần mềm quản trị tổng thể cho Công ty Cổ phần Xây lắp 368 (Nghệ An). Chạy thử tại một dự án ở Hà Nội, sau đó nhân rộng toàn Công ty.

Hướng xây dựng: giữ cách làm tốt hiện có của 368, chuẩn hóa những khâu còn làm tay hoặc dễ thất thoát, bổ sung ứng dụng AI mới và tính năng nổi bật của các phần mềm quản lý xây dựng, quản trị doanh nghiệp tiêu biểu. Mỗi chức năng ghi rõ nguồn gốc: `368` (giữ cách làm hiện tại), `CAI-TIEN`, `THAM-KHAO` (học từ phần mềm tiêu biểu), `AI`, `PHAP-LY` (bắt buộc theo quy định).

## Giai đoạn hiện tại

Làm trước các phần do pháp luật quy định (không phụ thuộc quy chế riêng của 368). Phần luồng duyệt, hạn mức, giao khoán, biểu mẫu riêng làm dạng cấu hình, điền vào khi 368 gửi tài liệu. Xem `docs/20-pham-vi-giai-doan-1.md`.

## Thư mục

- `docs/` — đặc tả, bảng yêu cầu pháp lý, phân công. Hàng đợi việc tự động: `docs/01-hang-doi-viec.md`, cách làm: `docs/02-quy-trinh-tu-dong.md`.
- `app/` — mã phần mềm (Claude Code tạo).
  - `app/server/` — máy chủ: TypeScript, NestJS, Prisma, PostgreSQL.
  - `app/web/` — giao diện web: React, Vite.
- `tests/` — kiểm thử; mỗi yêu cầu pháp lý có ít nhất một bài kiểm thử mang mã của nó.
- `data/gia-lap/` — dữ liệu giả lập. Không đưa dữ liệu thật của 368 vào kho này.

## Chạy thử

Cần Node.js 22 (xem `.nvmrc`) và Docker.

Chạy cả hệ thống bằng một lệnh (cơ sở dữ liệu, máy chủ, web):

```bash
docker compose up --build
```

Sau đó mở http://localhost:8080. Máy chủ ở http://localhost:3000/api, kiểm tra kết nối tại `/api/suc-khoe`.

Lập trình tại máy (chỉ chạy cơ sở dữ liệu bằng Docker):

```bash
cp .env.example .env
docker compose up -d db
npm install
npm run dev:server   # cổng 3000
npm run dev:web      # cổng 5173, tự chuyển /api sang máy chủ
```

Nạp dữ liệu giả lập (xem `data/gia-lap/README.md`): bộ M1 (dự án cầu đường, liên danh, BOQ 50 dòng, bảo lãnh…) và bộ toàn chuỗi (30 ngày nhật ký, 3 đợt nghiệm thu, 2 kỳ thanh toán, hóa đơn, thu tiền một phần, vật tư có một lần vượt định mức):

```bash
npm run build -w app/server
npm run seed:gia-lap -w app/server
```

Với Docker Compose: `docker compose exec server node dist/seed/cli.js`. Đăng nhập bằng các tài khoản `*.gialap` mà lệnh in ra.

**Bản chạy thử:** nạp xong, đăng nhập `bgd.gialap` và mở mục **Tổng quan**. Kịch bản trình diễn 15 phút theo từng vai trò: `docs/50-mot-ngay-lam-viec.md` mục 7.

Kiểm thử (bài cần cơ sở dữ liệu thật tự bỏ qua nếu chưa đặt `DATABASE_URL`; trên GitHub Actions luôn chạy):

```bash
npm test
npm run typecheck
```

GitHub Actions (`.github/workflows/kiem-thu.yml`) chạy kiểm tra kiểu, build, kiểm thử với PostgreSQL và dựng image Docker mỗi lần đưa mã lên.

## Tính năng bổ sung (đã gộp 09/12/2026 sau khi Claude Code duyệt)

Năm tính năng ở `docs/70-tinh-nang-bo-sung.md`: nhắc hạn qua email và Zalo (tắt khi thiếu thông tin đăng nhập — xem `.env.example`), điền sẵn thời tiết nhật ký từ tọa độ công trường, chấm vào/ra trên điện thoại có cờ ngoài bán kính, ghim tồn tại và hỏi đáp lên bản vẽ, nhập XML hóa đơn điện tử đầu vào (PL-66, chưa đối chiếu văn bản gốc). Chỉ dùng dữ liệu giả lập.

Đợt tiếp theo ở `docs/71-tinh-nang-bo-sung-2.md`: đường găng và đề xuất dời tiến độ, nhập Primavera `.xer` (tệp `.mpp` thì xuất XML), tóm tắt báo cáo tuần, nhập dự toán Excel Eta/GXD, tem QR máy và lô vật tư, mã định danh quốc gia (chỗ cắm, chưa kết nối).

Thêm: ngoại tuyến, chữ ký số, BIM, ảnh 360 ở `docs/71-ngoai-tuyen-chu-ky-bim-360.md`; hồ sơ thông minh ở `docs/72-ho-so-thong-minh.md`; menu và Hôm nay theo vai trò ở `docs/72-de-dung-theo-vai-tro.md`. Mọi kênh gọi ra ngoài (email, Zalo, nhận dạng giọng nói, AI tóm tắt) tắt khi chưa cấu hình khóa và công ty chưa cho gửi dữ liệu ra ngoài.

## Quy tắc chung

1. Chỉ Claude Code viết mã vào nhánh chính. Công cụ khác góp ý bằng Issue.
2. Không dùng dữ liệu thật cho đến khi 368 duyệt bảng dữ liệu PL-17.
3. Biểu mẫu và phép tính tiền dựng theo văn bản gốc, ghi rõ điều khoản trong `docs/10-yeu-cau-phap-ly.md`.
