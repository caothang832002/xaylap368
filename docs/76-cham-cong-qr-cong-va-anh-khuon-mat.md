# Chấm công bằng mã QR ở cổng và ảnh khuôn mặt khi chấm

13/12/2026. Chủ dự án chọn: dán mã QR ở cổng, mỗi người có tài khoản tự quét bằng điện thoại của mình; khuôn mặt chỉ chụp ảnh làm bằng chứng, máy **không** nhận diện. Mở rộng chấm vào/ra theo vị trí (docs/70 mục 3), không thay nó. Mã việc: CC-QR-1.

## 1. Mã QR cổng

- Mỗi dự án có một hoặc nhiều **cổng chấm công** (ví dụ "Cổng chính", "Cổng bãi vật tư"). Mỗi cổng có một mã ngẫu nhiên, không chứa tên người hay số giấy tờ.
- Người có quyền `CHAM_CONG_DUYET` của dự án lập cổng, đổi mã (mã cũ hết tác dụng ngay), ngừng dùng cổng, in tờ mã để dán.
- Mã in ra là đường dẫn đầy đủ `https://<địa chỉ phần mềm>/#/nhan-qr/<mã>` để camera điện thoại thường cũng mở được. Trình quét trong phần mềm đọc được cả đường dẫn lẫn mã trần.
- Quét mã: phần mềm mở trang "Chấm công tại cổng" của đúng dự án, có nút Chấm vào và Chấm ra. Chưa đăng nhập thì đăng nhập trước. Người không có quyền `CHAM_CONG_LAP` ở dự án đó nhận câu "Không thấy tem này trong phạm vi của bạn" như mọi tem khác.
- Chấm qua cổng **vẫn lấy vị trí điện thoại** và gắn cờ ngoài bán kính như docs/70, vì tờ mã có thể bị chụp lại mang đi nơi khác. Lượt chấm ghi thêm tên cổng. Cổng đã ngừng hoặc mã đã đổi thì từ chối lượt chấm, báo quét lại mã đang dán.
- Mất mạng: lượt chấm qua cổng nằm trong máy và tự gửi như docs/71 (gửi kèm mã cổng). Máy chủ kiểm mã cổng lúc nhận.

## 2. Ảnh khuôn mặt khi chấm (PL-86)

Ảnh khuôn mặt là dữ liệu cá nhân của người lao động. Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 và Nghị định 356/2025 chưa có bản gốc trong `docs/van-ban-goc/` nên mọi điểm dưới đây là `CHUA-DOI-CHIEU`; pháp chế 368 phải xem trước khi bật trên dữ liệu thật.

- **Mặc định tắt.** Bật ở cấu hình chấm công (`chamCong.anhKhuonMat.bat`, quyền `MAY_CAU_HINH`). Không bật được khi chưa nhập **số ngày lưu ảnh** (`soNgayLuu`): phần mềm không tự đặt con số thời hạn lưu.
- **Chỉ chụp người đã đồng ý.** Mỗi người tự đọc thông báo và bấm Đồng ý trên trang chấm công. Thông báo nói rõ: chụp để làm gì, ai được xem, lưu bao nhiêu ngày, máy không nhận diện, rút đồng ý lúc nào cũng được. 368 sửa được nội dung thông báo (`noiDungThongBao`); để trống thì dùng câu mặc định của phần mềm. Lưu nguyên văn thông báo và mã phiên bản lúc người đó đồng ý. Đổi nội dung thông báo thì mọi người phải đồng ý lại.
- Người không đồng ý hoặc đã rút đồng ý **vẫn chấm công bình thường**, chỉ không có ảnh. Phần mềm không hỏi lý do, không đánh dấu tiêu cực.
- Người đã đồng ý: nút Chấm vào/ra mở camera trước (ưu tiên camera trước của máy), chụp xong mới lấy vị trí và gửi lượt chấm, rồi gửi ảnh. Ảnh chỉ nhận trong 30 phút sau khi máy chủ ghi lượt chấm, chỉ từ chính người chấm, mỗi lượt một ảnh, tối đa 3 MB, JPEG hoặc PNG (kiểm theo nội dung tệp). Trình duyệt thu nhỏ ảnh còn cạnh dài 960 điểm ảnh và lưu lại thành JPEG trước khi gửi, nên thông tin kèm ảnh (vị trí GPS, đời máy) bị bỏ.
- **Không nhận diện**: không trích đặc trưng khuôn mặt, không so với ảnh mẫu, không gửi ảnh cho mô hình AI nào (kể cả tại chỗ).
- **Ai xem**: chính người chấm, và người có `CHAM_CONG_DUYET` của dự án (chỉ huy). Mỗi lần mở ảnh ghi nhật ký truy cập nhóm `ANH_CHAM_CONG`. Ảnh không nằm trong xuất Excel hay báo cáo.
- **Hết hạn thì xóa**: mỗi ngày một lần xóa tệp ảnh quá số ngày lưu (tính từ lúc nhận ảnh, theo số ngày đang cấu hình lúc nhận). Lượt chấm còn lại, ghi "ảnh đã xóa theo thời hạn".
- **Rút đồng ý**: dừng chụp từ lượt sau. Ảnh đã có vẫn xóa theo thời hạn; người đó muốn xóa ngay thì gửi yêu cầu xóa dữ liệu cá nhân (M8-3), khi xử lý thì xóa hết ảnh khuôn mặt chấm công của người đó.
- Bảng kê dữ liệu cá nhân (M8-3) thêm hai dòng: ảnh khuôn mặt chấm công (xóa khi có yêu cầu) và lần đồng ý/rút đồng ý (giữ làm căn cứ).

## 3. Không có ở bản này

Nhận diện hay so khớp khuôn mặt; chấm công bằng camera cố định; công nhân không có tài khoản tự quét (bảo vệ quét thẻ hộ là cách khác, chưa làm); mã cổng tự đổi theo giờ.
