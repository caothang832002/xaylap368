# 68. Đặc tả M33: Góp ý của người dùng (báo lỗi, hỏi cách dùng, đề xuất)

Ngày: 07/12/2026. Người yêu cầu: chủ dự án. Nguồn: tính năng "Góp ý & Hỗ trợ" của phần mềm MIG (kho `caoanh104/MIG`, cùng chủ dự án). Mã tham khảo chép tại `tools/tham-khao-mig-gop-y/`.

## 1. Mục đích

Người dùng thấy lỗi, chưa hiểu quy trình, hoặc muốn đề xuất thì bấm nút **Góp ý** ở góc màn hình, ghi vài dòng, chụp hoặc quay màn hình, đính kèm tệp rồi gửi. Đội hỗ trợ đọc ngay, trả lời (hướng dẫn nếu người dùng chưa hiểu quy trình, sửa nếu phần mềm lỗi), người gửi xác nhận đã ổn thì đóng phiếu.

Không có mã yêu cầu pháp lý riêng. Liên quan PL-17 (dữ liệu cá nhân): ảnh chụp màn hình có thể chứa thông tin cá nhân của người khác, nên tệp góp ý là tệp riêng (mục 5).

## 2. Khác với MIG

| MIG | Phần mềm 368 |
|---|---|
| Firebase (Firestore, Storage, Cloud Functions) | NestJS + Prisma + PostgreSQL; tệp ở `UPLOAD_DIR` như tệp đính kèm thường |
| Khách hàng, đối tác cũng gửi được | Chỉ người trong công ty (tài khoản ngoài chưa mở) |
| Nhóm nhận là "Đội ngũ triển khai MIG" | "Đội hỗ trợ" = người có quyền `GOP_Y_XU_LY` |
| Mã trạng thái tiếng Anh | Mã tiếng Việt không dấu như cả kho |

Giữ nguyên từ MIG: bốn loại phiếu, sáu trạng thái, cách tính mức ưu tiên P1–P4, hạn theo giờ làm việc, chụp và quay màn hình, người gửi xác nhận ổn hoặc mở lại, ghi chú nội bộ.

## 3. Dữ liệu

- `Feedback`: loại (`LOI`, `HOI`, `DE_XUAT`, `DU_LIEU`), tiêu đề, nội dung, trạng thái (`MOI`, `DA_TIEP_NHAN`, `DANG_XU_LY`, `CHO_XAC_NHAN`, `DA_DONG`, `MO_LAI`), mức ưu tiên, mức ảnh hưởng, có cách làm khác không, ngữ cảnh máy tự ghi (trang đang mở, địa chỉ, trình duyệt, cỡ màn hình, phiên bản), người gửi, người xử lý, bản có bản sửa, số lần mở lại, mức hài lòng 1–5, cờ chưa đọc hai phía, các mốc giờ, hạn trả lời, hạn sửa. Mã hiển thị `GY-0001`.
- `FeedbackMessage`: tin trong phiếu; `fromHandler` (đội hỗ trợ viết), `internal` (ghi chú nội bộ, người gửi không thấy).
- Tệp: bảng `Attachment`, `entityType` = `GopY` (tệp của phiếu) hoặc `GopYTinNhan` (tệp của tin), `projectId` trống.

## 4. Quy tắc

1. Mức ưu tiên tự tính: hỏi, đề xuất là P4; lỗi ảnh hưởng nhiều bộ phận, không có cách khác là P1; nhiều bộ phận có cách khác, hoặc cả bộ phận không có cách khác là P2; còn lại P3. Đội hỗ trợ đổi tay được, hạn tính lại.
2. Hạn theo giờ làm việc 8:00–17:30, thứ Hai đến thứ Bảy, giờ Việt Nam: trả lời P1 trong 1 giờ, P2 trong 4 giờ, P3 trong 1 ngày, P4 trong 2 ngày; sửa P1 trong 1 ngày, P2 trong 3 ngày, P3 trong 10 ngày, P4 không hạn. Số liệu lấy nguyên từ MIG, **chờ chủ dự án chốt** cho 368.
3. Đội hỗ trợ trả lời lần đầu thì phiếu Mới sang Đã tiếp nhận. Không đặt lại về Mới. Phiếu đã đóng chỉ mở lại được.
4. Đội hỗ trợ chuyển "Chờ người gửi xác nhận" (ghi bản có bản sửa nếu có). Người gửi bấm "Đã ổn" (chấm 1–5 sao) thì đóng; "Chưa ổn" phải ghi lý do, phiếu sang Mở lại.
5. Người gửi không nhắn thêm vào phiếu đã đóng (gửi góp ý mới). Ghi chú nội bộ chỉ có chữ, không kèm tệp.
6. Tệp: tối đa 5 tệp mỗi lần gửi, mỗi tệp 30 MB. Nhận PNG, JPG, WEBP, HEIC, MP4, WEBM, MOV, PDF, DOCX, XLSX, TXT, CSV. Máy chủ kiểm cả đuôi và chữ ký đầu tệp; tệp chạy được thì chặn.

## 5. Quyền

| Quyền | Việc | Mặc định |
|---|---|---|
| (mọi người trong công ty) | Gửi góp ý, xem và nhắn trong phiếu của mình, xác nhận đã ổn | Mọi vai trò nội bộ |
| `GOP_Y_XU_LY` (mới) | Xem mọi phiếu, trả lời, ghi chú nội bộ, đổi trạng thái, mức ưu tiên, bản sửa; xem ngữ cảnh máy | Quản trị (vai trò toàn công ty) |

Tệp góp ý chỉ tải qua `/gop-y/:id/tep/:tepId` (người gửi hoặc `GOP_Y_XU_LY`); đường dẫn `/tep` chung trả "không tìm thấy". Người khác mở phiếu không phải của mình cũng nhận "không tìm thấy", không lộ là phiếu có tồn tại.

## 6. Màn hình

1. **Nút Góp ý** nổi ở góc dưới mọi trang (máy tính: góc phải, có chữ; điện thoại: nút tròn góc trái, trên thanh dưới). Số đỏ = phiếu của tôi có trả lời mới, cộng phiếu cần xử lý nếu là đội hỗ trợ. Bấm mở hộp: chọn loại, tiêu đề, nội dung (gợi ý theo loại), mức ảnh hưởng và có cách khác không (chỉ khi báo lỗi), ô đính kèm (chọn tệp, kéo thả, dán ảnh; máy tính có thêm Chụp màn hình, Quay màn hình — hộp góp ý tự ẩn trong lúc chụp, quay để ảnh thấy đúng trang lỗi). Gửi xong hiện mã phiếu và hạn trả lời.
2. **#/gop-y**: góp ý tôi đã gửi. **#/gop-y/xu-ly**: hộp xử lý của đội hỗ trợ, lọc Còn mở / Chờ xác nhận / Đã đóng / Tất cả, hiện người gửi và mức ưu tiên. **#/gop-y/:id**: nội dung, ảnh và video xem ngay trong trang, các tin trao đổi, ô trả lời có đính kèm; đội hỗ trợ có khung Xử lý phiếu và thông tin máy (trang lúc gửi, cỡ màn hình, trình duyệt); người gửi có khung xác nhận khi chờ xác nhận.

## 7. API

`GET /gop-y/chua-doc`, `GET /gop-y/cua-toi`, `GET /gop-y?trangThai=MO|TAT_CA|<trạng thái>`, `POST /gop-y` (biểu mẫu nhiều phần, trường tệp `tep`), `GET /gop-y/:id`, `POST /gop-y/:id/tin-nhan`, `PATCH /gop-y/:id`, `POST /gop-y/:id/xac-nhan`, `GET /gop-y/:id/tep/:tepId`.

## 8. Chưa làm (việc sau)

- Báo cho đội hỗ trợ qua Zalo, email hoặc thông báo đẩy khi có phiếu mới (hiện chỉ có số trên nút Góp ý, cập nhật mỗi phút).
- Trợ lý AI gợi ý câu trả lời từ tài liệu quy trình (docs/66, docs/67) cho phiếu loại "Hỏi cách dùng".
- Mở cho tài khoản ngoài (tư vấn giám sát, thầu phụ).
- Chốt số giờ hạn trả lời, hạn sửa cho 368 (mục 4 điểm 2).
