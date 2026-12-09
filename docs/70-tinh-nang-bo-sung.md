# Năm tính năng bổ sung

09/12/2026. Làm trên nhánh riêng; Claude Code đã duyệt và gộp vào nhánh chính ngày 09/12/2026. Không dùng dữ liệu thật (PL-17 chưa được 368 duyệt). Tiền vẫn là số nguyên đồng.

## 1. Nhắc hạn qua email và Zalo

Hôm nay lớp gửi nhắc (M7-2) chỉ ghi trong ứng dụng. Đã thêm hai kênh cắm vào cùng giao diện `Notifier`:

- **Email** qua SMTP. Bật khi có `EMAIL_SMTP_HOST` và `EMAIL_FROM`. Thêm `EMAIL_SMTP_PORT` (mặc định 587), `EMAIL_SMTP_SECURE=1` nếu TLS ngay từ đầu (cổng 465), `EMAIL_SMTP_USER`, `EMAIL_SMTP_PASS`.
- **Zalo.** Bật khi có `ZALO_OA_ACCESS_TOKEN`. Không có `ZALO_ZNS_TEMPLATE_ID` thì gửi tin nhắn OA tới `user_id` người dùng tự nhập. Có mã mẫu thì gửi ZNS, địa chỉ là số người dùng tự gõ (không lấy từ hồ sơ nhân sự).

Thiếu thông tin đăng nhập thì kênh không được đăng ký, không gọi ra ngoài. Một kênh lỗi không làm mất thông báo trong ứng dụng.

Người dùng bật từng kênh ở trang **Nhắc hạn** (`PUT /api/thong-bao/kenh`). `bat: null` nghĩa là theo vai trò. Quản trị (`NGUOI_DUNG_QUAN_LY`) đặt vai trò được bật sẵn ở `PUT /api/cau-hinh/kenh-thong-bao` (khóa cấu hình `kenhThongBao`, mặc định không vai trò nào). Tắt tay thì tắt dù vai trò đang được bật. Thiếu địa chỉ thì không gửi.

**Thử trên dữ liệu giả:** đăng nhập một tài khoản `*.gialap`, mở Nhắc hạn, bật email với địa chỉ dạng `ten.gialap@example.com`, rồi để quản trị gọi gửi nhắc. Không cấu hình SMTP thì không có thư nào đi ra; nhật ký kênh ghi "bỏ qua" hoặc không có kênh.

## 2. Thời tiết nhật ký thi công

Thời tiết là mục bắt buộc của nhật ký (PL-01, Nghị định 207/2026 — chưa đối chiếu bản gốc). Nút **Lấy thời tiết theo tọa độ công trường** trên form lập nhật ký gọi `GET /api/du-an/:id/thoi-tiet?ngay=YYYY-MM-DD`.

Nguồn là Open-Meteo, không cần khóa. Sáng là 5–11 giờ, chiều 11–17 giờ, đêm là các giờ còn lại (giờ Việt Nam). Câu điền vào ô vẫn sửa được trước khi lưu. Dự án chưa có vĩ độ, kinh độ công trường, mất mạng, hoặc API lỗi: trả lời kèm câu tiếng Việt, không chặn lưu nhật ký.

**Thử:** mở một dự án giả đã khai báo tọa độ công trường (trang dự án, vĩ độ và kinh độ), lập nhật ký, bấm nút thời tiết. Tắt mạng của trình duyệt rồi bấm lại: ô đang nhập giữ nguyên, có báo mất mạng.

## 3. Chấm vào / ra trên điện thoại

Thẻ **Vào / ra** trong Chấm công của dự án (`#/du-an/:id/cham-cong/vi-tri`). Người có quyền lập thẻ chấm công bấm Chấm vào hoặc Chấm ra. Máy chủ so khoảng cách với tâm công trường.

Bán kính lấy từ cấu hình `chamCong.banKinhViTriM` nếu có; không thì dùng bán kính công trường của dự án (`siteRadiusM`, mặc định 2.000 m, cùng ngưỡng cảnh báo ảnh hiện trường). Ngoài bán kính thì **gắn cờ và câu cảnh báo, vẫn lưu**. Chỉ huy (`CHAM_CONG_DUYET`) ghi nhận ngoại lệ có lý do; cờ vẫn còn để còn vết. Chưa có tọa độ công trường thì ghi nhận nhưng không kết luận ngoài phạm vi. Không lấy được GPS thì điện thoại không gửi.

`POST /api/du-an/:id/cham-cong` (thẻ tổ) khi chạy song song từng trả 500 vì lỗi ràng buộc duy nhất của Prisma không được đổi thành mã HTTP. Nay các lượt cùng khóa đồng bộ được xếp hàng trong giao dịch và trả lại đúng thẻ đã có; lượt trùng tổ–ngày–ca trả 409.

**Thử:** đặt tọa độ và bán kính nhỏ cho một dự án giả, đăng nhập đội trưởng `*.gialap`, mở thẻ Vào / ra. Trên máy không ở công trường, lượt chấm sẽ có nhãn "Ngoài bán kính". Chỉ huy bấm Ghi nhận ngoại lệ.

## 4. Ghim tồn tại và hỏi đáp lên bản vẽ

Mỗi phiên bản bản vẽ có nút **Ghim trên phiên bản …**. Mở ra xem PDF hoặc ảnh (khung xem sẵn có) và bấm để thả ghim. Tọa độ lưu theo phần vạn của khung (0–10000), không dùng số thực. Ghim gắn một tồn tại hiện trường hoặc một phiếu hỏi đáp của cùng dự án, có trạng thái, người xử lý, và đếm ảnh đính kèm (tệp chung, đối tượng `DrawingPin`).

Lọc theo trạng thái hoặc loại: `GET /api/ban-ve/phien-ban/:id/ghim?trangThai=&loai=`.

**Thử:** vào Hồ sơ hoàn thành → Bản vẽ của dự án giả đã có tồn tại hoặc hỏi đáp, mở một phiên bản, bấm ghim, chọn bản ghi, lưu. Người của dự án khác không thấy.

## 5. Hóa đơn điện tử đầu vào (XML)

PL-66 vẫn **CHUA-DOI-CHIEU** (Issue #37, chưa có văn bản gốc trong `docs/van-ban-goc/`). Bộ đọc nằm riêng ở `app/server/src/einvoice/tt78-parser.ts`, theo cấu trúc Thông tư 78/2021/TT-BTC và Quyết định 1450/QĐ-TCT đang dùng rộng rãi (`HDon` / `DLHDon` / `TTChung` / `NDHDon` / `TToan`). Tệp có `DOCTYPE` hoặc `ENTITY` bị từ chối. Tiền là số nguyên đồng; phần lẻ làm tròn nửa lên và ghi cảnh báo.

`POST /api/hoa-don-dien-tu/xem-truoc` chỉ đọc, không ghi. `POST /api/du-an/:id/hoa-don-dien-tu` với `xacNhan: true` mới lưu, và máy chủ đọc lại tệp chứ không tin số liệu trình duyệt gửi kèm. Không tra cứu cơ quan thuế, không kiểm chữ ký số, không kết luận hóa đơn hợp pháp, không đổ vào sổ hóa đơn nhà cung cấp (đối chiếu ba chiều).

**Thử:** đăng nhập kế toán giả, mở **Hóa đơn điện tử**, chọn một tệp XML giả đúng cấu trúc trên, xem trước, rồi xác nhận lưu. Tệp lệch tổng thì không lưu được.

## Câu còn mở cho 368 và pháp chế

1. Email và Zalo có được dùng cho nhắc hạn không, và những vai trò nào được bật sẵn? Mẫu ZNS và tài khoản OA do ai cấp?
2. Địa chỉ email, mã Zalo, tọa độ chấm công là dữ liệu cá nhân (PL-17). Chưa gửi sang dịch vụ ngoài khi chưa được duyệt — hiện chỉ gửi khi máy chủ đã cấu hình và người dùng bật. Cần pháp chế xác nhận trước khi bật trên bản chạy thử thật.
3. Bán kính chấm công mặc định 2.000 m có đúng với công trường của 368 không? Có muốn bán kính riêng từng dự án khác với bán kính cảnh báo ảnh?
4. Thời tiết Open-Meteo là nguồn tham khảo, không thay nhật ký đã xác nhận. Có cần lưu nguồn và thời điểm lấy vào nhật ký không?
5. Ghim trên bản vẽ có phải hồ sơ chất lượng bắt buộc không, hay chỉ là công cụ nội bộ? Ai được đóng ghim?
6. PL-66: cấu trúc XML đang đọc là cấu trúc dùng rộng rãi, chưa đối chiếu văn bản gốc. Chưa tra cứu trên hệ thống của cơ quan thuế. Pháp chế cần gửi văn bản (Issue #37) trước khi coi bản ghi đã lưu là hóa đơn hợp lệ. Có nối hóa đơn này vào đối chiếu ba chiều với đơn mua không, hay để sổ riêng?
