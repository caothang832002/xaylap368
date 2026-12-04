# Tiến trình đọc chữ (OCR) cho "Đọc phiếu" — M22-8

Chạy **tách rời** với máy chủ phần mềm, trong mạng nội bộ của 368. Máy chủ phần mềm gọi qua cấu hình `docPhieu.dichVuOcr` (docs/55 mục 4.6); địa chỉ để trống thì nút "Đọc phiếu" ẩn.

## Giao thức
`POST http://<máy>:8868/doc` — thân là tệp thô, `Content-Type` là loại tệp (JPEG, PNG, WebP, PDF), `X-Trang` là số trang. Trả `{ "text", "blocks": [{ "text", "confidence" 0..1, "page", "box": {x,y,w,h} tỉ lệ 0..1 | null }] }`. `GET /suc-khoe` kiểm tra sống. Không gửi kèm tên người dùng hay dự án. PDF không có vùng khoanh (`box` = null).

## Cài và chạy
1. Ở nơi có mạng: `docker build -t ocr-doc-phieu tools/ocr-doc-phieu` (đã tải sẵn mô hình tiếng Việt vào ảnh).
2. Ở máy chủ nội bộ: `docker run -d --restart unless-stopped -p 127.0.0.1:8868:8868 ocr-doc-phieu`.
3. Quản trị đặt `docPhieu.dichVuOcr` = `http://127.0.0.1:8868/doc` (qua `PUT /api/cau-hinh/doc-phieu`). Đây là dịch vụ **trong** hệ thống nên `dichVuOcrNgoai` = false; đặt true chỉ khi dịch vụ nằm ngoài công ty (khi đó từng dự án phải bật cho phép — TC-PL-016).
4. Thử: `curl -H "Content-Type: image/jpeg" --data-binary @phieu-mau.jpg http://127.0.0.1:8868/doc` với **ảnh phiếu mẫu đã che thông tin**, không dùng phiếu thật khi thử.

Kiểm thử phần đổi kết quả (không cần PaddleOCR): `cd tools/ocr-doc-phieu && python3 -m unittest -v` (cũng được `tests/server/ocr-doc-phieu.test.ts` gọi).

## Cấu hình máy tối thiểu (ƯỚC LƯỢNG, chưa đo trong phiên tự động)
- CPU x86-64 4 nhân trở lên, RAM 8 GB, đĩa trống 10 GB (ảnh Docker kèm mô hình), không bắt buộc card đồ họa.
- Mỗi trang đọc trên CPU mất vài giây tới vài chục giây tùy cỡ ảnh; ảnh chụp nên dưới 10 MB. Người triển khai đo thực tế bằng ảnh mẫu rồi ghi lại vào đây.
- Chỉ lắng nghe `127.0.0.1` khi chạy cùng máy chủ phần mềm; nếu máy riêng thì chỉ mở cổng cho máy chủ phần mềm trong mạng nội bộ.

## Giấy phép (xem `docs/33-danh-sach-thu-vien.md`)
PaddleOCR 3.8.0 và PaddlePaddle 3.3.1: Apache-2.0 (đã đọc tệp LICENSE trong gói). **Chưa đối chiếu**: giấy phép từng tệp mô hình tiếng Việt tải về và các phụ thuộc gián tiếp (paddlex, opencv…) — người triển khai kiểm trước khi đưa vào máy thật, ghi kết quả vào docs/33. Mô hình SenOCR-Vi nêu ở docs/32 **chưa kiểm được giấy phép nên không dùng** (CHUA-DOI-CHIEU).

## Chưa làm
Chưa chạy thử với PaddleOCR và mô hình thật (không có Docker, không tải được mô hình trong phiên tự động); chưa đo độ chính xác trên phiếu thật của 368 (cần ảnh mẫu đã che — docs/55 mục 9 số 5).
