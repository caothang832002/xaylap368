# Thư viện mã nguồn mở có thể dùng lại

Lập 27/11/2026 sau khi khảo sát. Mục đích: không tự viết lại thứ đã có sẵn và tốt, nhưng không để giấy phép của thư viện ràng buộc phần mềm của mình.

## Quy tắc giấy phép (bắt buộc với cả hai luồng)
- **Được dùng:** MIT, Apache-2.0, BSD, ISC, MPL-2.0 (MPL: không sửa trực tiếp tệp của thư viện).
- **Không đưa vào sản phẩm:** GPL, AGPL, SSPL và các giấy phép "phi thương mại". Chỉ được đọc để học ý tưởng chức năng, không chép mã.
- **LGPL:** chỉ dùng dạng dịch vụ hoặc tiến trình tách rời, không sửa mã thư viện; ghi rõ trong đặc tả.
- Trước khi thêm một thư viện: mở tệp LICENSE của đúng phiên bản định dùng để kiểm lại (giấy phép có thể đổi giữa các phiên bản), ghi tên, phiên bản, giấy phép vào `docs/33-danh-sach-thu-vien.md` (tạo khi cần). Chưa kiểm được thì ghi `CHUA-DOI-CHIEU` và không dùng.
- Mọi thư viện AI/OCR chạy trong máy chủ của mình, mặc định không gửi dữ liệu ra ngoài (theo lớp AI đã có).

## Ứng viên theo phân hệ (cần kiểm lại giấy phép khi dùng)
| Nhu cầu | Ứng viên | Giấy phép ghi nhận 27/11 | Ghi chú |
|---|---|---|---|
| Biểu đồ Gantt (M12-4) | SVAR React Gantt (bản mã nguồn mở), Frappe Gantt, gantt-task-react | MIT | SVAR hợp React, có phụ thuộc và kéo thả; tính năng tự xếp lịch nằm ở bản trả tiền, không dùng |
| Đọc tệp Microsoft Project .mpp, Primavera .xer (M12) | MPXJ (joniles/mpxj) | LGPL theo trang dự án — phải kiểm lại | Thư viện Java, có gói Python và .NET; nếu dùng thì chạy thành tiến trình chuyển đổi tách rời. Tệp XML của Microsoft Project (MSPDI) tự đọc được, không cần thư viện |
| Đọc phiếu giao hàng, hóa đơn bằng ảnh (DS-8) | PaddleOCR; mô hình tiếng Việt SenOCR-Vi | Apache-2.0 | Chạy tại chỗ; kết quả chỉ là đề xuất, người kiểm rồi mới ghi sổ |
| Đọc tệp mô hình IFC (BIM, đợt sau) | web-ifc (That Open Company) | MPL-2.0 — kiểm lại | xeokit là AGPL: không dùng nếu không mua giấy phép |
| Hỏi đáp bằng lời trên số liệu (DS-8) | Vanna | MIT, nhưng kho đã ngừng phát triển (lưu trữ 29/3/2026) | Không phụ thuộc; chỉ học cách làm: câu hỏi → truy vấn chỉ đọc qua lớp quyền của mình |
| Excel | ExcelJS (đang dùng hay chưa: xem package.json) | MIT | |

## Tìm hồ sơ theo nghĩa (M28-13, 30/11)
- Ứng viên mô hình: **EmbeddingGemma 2** (Google DeepMind) — một mô hình đặt chữ, ảnh, âm thanh, video vào chung không gian véc-tơ, chạy tại chỗ. **Giấy phép CHƯA KIỂM**: có nguồn nói Apache-2.0, nhưng các bản Gemma trước dùng điều khoản riêng của Google — đọc đúng tệp giấy phép của bản dùng trước khi viết mã.
- Chạy mô hình: ONNX Runtime (MIT). Lưu véc-tơ: pgvector (giấy phép PostgreSQL).
- Tham khảo chức năng (không lấy mã khi chưa kiểm giấy phép): DigUp (digup.arahim.dev), Semantra.

## Phân tích camera công trường (DS-10) — đầu ghi Hikvision
368 dùng đầu ghi Hikvision (anh Cao Thắng báo 27/11; còn thiếu mã máy và số camera). Ba đường lấy dữ liệu, dùng theo thứ tự từ dễ đến khó:

1. **Sự kiện có sẵn của đầu ghi/camera qua ISAPI** (vượt vạch, vào vùng, đếm người, đọc biển số nếu máy hỗ trợ): máy phân tích nghe luồng sự kiện rồi chuyển về phần mềm. Không cần card đồ họa. Tùy đời máy và bản phần mềm của thiết bị — phải thử trên máy thật.
2. **Ảnh chụp theo giờ** qua ISAPI hoặc cắt từ luồng RTSP: cho ảnh tiến độ và ảnh tua nhanh.
3. **Tự phân tích luồng RTSP** (dùng luồng phụ độ phân giải thấp để nhận dạng): cho mũ, áo phản quang, máy hoạt động, đếm xe khi thiết bị không tự làm được.

| Nhu cầu | Ứng viên | Giấy phép ghi nhận 27/11 | Ghi chú |
|---|---|---|---|
| Bộ khung nhận luồng camera, vùng, phát sự kiện | Frigate (blakeblackshear/frigate) | MIT (tên và biểu trưng là nhãn hiệu, không dùng) | Chạy tách rời tại trụ sở, phát sự kiện qua MQTT/API; phần mềm 368 chỉ nhận sự kiện. Vốn làm cho nhà ở, cần thử với số camera lớn |
| Đếm theo vùng, đếm qua vạch, theo vết | Roboflow Supervision | MIT | Dùng khi tự viết bộ phân tích |
| Mô hình nhận dạng | RF-DETR (kiểm lại giấy phép từng cỡ mô hình), D-FINE, RT-DETR | Apache-2.0 — kiểm lại | **Không dùng** Ultralytics YOLO và các mô hình huấn luyện/xuất từ nó (AGPL-3.0) |
| Dữ liệu mũ, áo phản quang | Các bộ trên Roboflow Universe ghi CC BY 4.0 | CC BY 4.0 (ghi nguồn) | Phải tự huấn luyện lại bằng mô hình giấy phép thoáng và bổ sung ảnh công trường Việt Nam; bộ Construction-PPE của Ultralytics: kiểm giấy phép trước khi dùng |
| Chuyển tiếp luồng | go2rtc, MediaMTX | MIT | Giảm số kết nối vào đầu ghi |

Mật khẩu đầu ghi chỉ nằm trên máy phân tích tại trụ sở, không đưa vào kho mã hay phần mềm.

## Liên lạc nội bộ (DS-13)
| Nhu cầu | Ứng viên | Giấy phép ghi nhận 29/11 | Ghi chú |
|---|---|---|---|
| Gọi thoại, video, chia sẻ màn hình | LiveKit server và SDK (livekit/livekit, client-sdk-js, components-react) | Apache-2.0 — kiểm lại từng gói | Tự đặt máy chủ; có TURN sẵn; cần cổng UDP hoặc TURN/TLS 443; không chạy qua đường hầm Cloudflare hiện tại |

## Chỉ tham khảo chức năng, không lấy mã
ERPNext (GPL-3.0), OpenProject và bản BIM (GPL-3.0), OpenConstructionERP (AGPL-3.0), xeokit (AGPL-3.0).
