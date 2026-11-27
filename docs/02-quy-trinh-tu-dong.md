# Quy trình làm việc tự động

Dành cho phiên Claude chạy theo lịch. Không có người trực; không hỏi lại, tự quyết theo đặc tả và ghi lại quyết định.

## Mỗi lần chạy
1. Lấy `main` mới nhất. Đọc `CLAUDE.md`, tệp này, `docs/01-hang-doi-viec.md`.
2. Nếu có việc `DANG-LAM` nhận chưa quá 90 phút: phiên khác đang làm. **Dừng ngay**, không làm gì, báo một dòng.
3. Nếu có việc `DANG-LAM` nhận quá 90 phút: coi là phiên trước bị ngắt. Nếu có nhánh `viec-<mã>` trên kho thì tiếp tục từ nhánh đó, không thì làm lại. Ghi lại thời điểm nhận mới.
4. Nếu không: nhận việc `CHO` đầu tiên. Sửa trạng thái thành `DANG-LAM`, ghi thời điểm, commit và **đẩy lên `main` ngay** trước khi viết mã. Nếu đẩy bị từ chối vì `main` đã đổi: phiên khác vừa nhận, lấy lại `main` rồi quay về bước 2.
5. Làm việc trên nhánh `viec-<mã>`; đẩy nhánh lên kho mỗi khi xong một phần chạy được, để phiên sau tiếp tục được nếu bị ngắt.
6. Làm đúng đặc tả. Viết các bài kiểm thử bắt buộc của đặc tả thuộc việc đó, tên bài mang mã yêu cầu.
7. Chạy `bash scripts/kiem-thu-dam-may.sh` (kiểm tra kiểu, build, toàn bộ kiểm thử với PostgreSQL thật). **Chỉ gộp khi tất cả đạt.**
8. Gộp vào `main` thành một commit (squash), tiêu đề `Việc <mã>: <nội dung>`. Trong cùng commit: đổi trạng thái thành `XONG` kèm ghi chú một dòng (số bài kiểm thử, điều còn thiếu), cập nhật cột Lập trình và Kiểm thử trong `docs/10` nếu việc thuộc mã PL. Đẩy lên `main`. Xóa nhánh việc.
9. Nếu còn thời gian thì nhận việc kế tiếp, lặp lại từ bước 4. Mỗi lần chạy làm tối đa 2 việc.
10. Kết thúc: báo ngắn bằng tiếng Việt, lời lẽ cho người không làm kỹ thuật: đã xong việc gì, phần mềm làm thêm được gì, còn vướng gì.

## Ràng buộc kỹ thuật
- Máy chạy tự động không tải được lõi Prisma và không có Docker. Vì vậy: đặt `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true` khi chạy `prisma generate` (tập lệnh kiểm thử đã làm sẵn); **không chạy được `prisma migrate dev`**, nên migration viết tay: tạo thư mục `app/server/prisma/migrations/<yyyymmddHHMMSS>_<ten>/migration.sql` đúng kiểu các migration đã có, khớp từng bảng, cột, chỉ mục, khóa ngoại với `schema.prisma`. Tập lệnh kiểm thử áp các tệp SQL này vào cơ sở dữ liệu sạch rồi mới chạy kiểm thử, nên lệch là lộ ngay.
- Bài kiểm thử cần cơ sở dữ liệu không được tự bỏ qua trong tập lệnh này; nếu thấy "skipped" tăng bất thường thì coi là hỏng.
- Giữ đúng cấu trúc và cách viết đang có: `app/server/src/<phân hệ>`, `tests/server`, `tests/web`, lớp lọc phạm vi dự án, che trường, module tiền, bộ quy tắc pháp lý. Đọc mã phân hệ gần nhất trước khi viết phân hệ mới.
- Nếu phiên có công cụ mở Pull Request và xem GitHub Actions thì dùng Pull Request và chờ Actions đạt rồi gộp; nếu không thì theo bước 7–8.

## Ràng buộc nội dung
- Quy tắc pháp lý chưa được pháp chế xác nhận chỉ `CANH_BAO`. **Không bao giờ tự bật `CHAN`**, không tự đổi trạng thái pháp lý lên `DA-DOI-CHIEU` hay `PHAP-CHE-XAC-NHAN`.
- Biểu mẫu nhà nước: dựng bố cục dạng cấu hình, ghi `CHUA-DOI-CHIEU`; không khẳng định là đúng mẫu.
- Không chờ tài liệu của 368: phần riêng của 368 (luồng duyệt, hạn mức, biểu mẫu riêng) làm dạng cấu hình với giá trị mặc định hợp lý.
- Chỉ dùng dữ liệu giả trong `data/gia-lap/`. Không đưa bí mật, khóa dịch vụ, dữ liệu thật vào kho. AI gọi dịch vụ ngoài: chỉ làm lớp trừu tượng và bản mặc định không gọi ra ngoài.
- Không chép giao diện, câu chữ của phần mềm thương mại.
- Giao diện theo `docs/60-giao-dien.md`. Sau khi GD-2 xong, mọi màn hình mới phải dùng bộ thành phần trong `app/web/src/components/ui/` và biến trong `theme.css`; không viết kiểu dáng rời rạc.
- Không sửa tệp ngoài phạm vi việc, trừ sửa lỗi làm hỏng kiểm thử. Không sửa `deploy/` (triển khai bản chạy thử 368.bonben.us).

## Khi vướng
- Kiểm thử hỏng không sửa được sau 3 lần thử nghiêm túc: không gộp; đẩy nhánh, đổi trạng thái việc thành `VUONG` kèm lý do cụ thể, đẩy `main`, làm việc kế tiếp nếu không phụ thuộc.
- Việc quá lớn cho một lần chạy: làm phần lõi có kiểm thử, gộp, rồi thêm dòng việc mới ngay bên dưới cho phần còn lại.
- Việc "soạn đặc tả" (mã DS): viết đặc tả theo khuôn `docs/41`–`docs/46` (mục tiêu, dữ liệu, quy tắc, quyền, màn hình, kiểm thử, chia việc), rồi thêm các việc con vào cuối hàng đợi.
