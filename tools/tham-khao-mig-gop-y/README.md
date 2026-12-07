# Mã tham khảo: tính năng "Góp ý & Hỗ trợ" của phần mềm MIG

Chép ngày 07/12/2026 từ kho riêng `caoanh104/MIG` (cùng chủ dự án) để làm việc M33 (`docs/68`).

- Các tệp có đuôi `.txt` để không bị biên dịch hay chạy kiểm thử trong kho này.
- MIG chạy React + Firebase (Firestore, Storage, Cloud Functions). Kho này chạy NestJS + Prisma + PostgreSQL, nên:
  - **Dùng lại gần nguyên văn** phần logic thuần, không phụ thuộc Firebase: `model.ts` (loại phiếu, trạng thái, mức ưu tiên, `computePriority`, mã `GY-0001`), `sla.ts` (giờ làm việc 8:00–17:30, thứ Hai–thứ Bảy, giờ Việt Nam), `captureSupport.ts` (chụp / quay màn hình, loại tệp cho phép), `replyDraft.ts`, cùng các bài kiểm thử đi kèm.
  - **Chỉ tham khảo giao diện và luồng** ở `SupportDesk.tsx` và `supportStore.ts`; viết lại phần lưu trữ bằng API NestJS, Prisma và module tệp đính kèm sẵn có của kho này.
- Đổi chữ "MIG" thành tên đội hỗ trợ cấu hình được (mặc định "Đội hỗ trợ triển khai").
- Xong việc M33 thì có thể xóa thư mục này.
