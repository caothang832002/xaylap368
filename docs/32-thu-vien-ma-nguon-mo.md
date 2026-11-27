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

## Chỉ tham khảo chức năng, không lấy mã
ERPNext (GPL-3.0), OpenProject và bản BIM (GPL-3.0), OpenConstructionERP (AGPL-3.0), xeokit (AGPL-3.0).
