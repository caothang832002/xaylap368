# Ngoại tuyến, chữ ký số, BIM, ảnh 360

09/12/2026. Làm trên nhánh riêng, xếp chồng lên nhánh của PR #44 (`cursor/tinh-nang-moi-5-c5e6`). Không dùng dữ liệu thật. Tiền vẫn là số nguyên đồng.

## 6. Lập thêm khi mất mạng, và cài như ứng dụng

Hôm nay nhật ký và ảnh hiện trường đã lưu trong máy. Thêm ba việc làm được khi mất mạng, tự gửi khi có mạng:

- **Chấm vào / ra** (`POST /api/du-an/:id/cham-cong-vi-tri` kèm `khoaDongBo` và `luc` là giờ máy).
- **Biên bản nghiệm thu** mới (`POST /api/du-an/:id/nghiem-thu/bien-ban`).
- **Đề xuất vật tư** nháp (`POST /api/du-an/:id/de-xuat-vat-tu`).

Mỗi bản trong máy có khóa đồng bộ. Gửi lại cùng khóa thì máy chủ trả bản đã có (`daCo: true`), không tạo thêm. Trùng với bản khóa khác thì `409` mã `XUNG_DOT` và `banTrungId`. Thanh **trạng thái đồng bộ** trên đầu trang hiện Mất mạng / Chờ gửi / Xung đột / Lỗi / Đã đồng bộ.

Cách xử lý xung đột:

- Chấm công và đề xuất: **Bỏ bản trong máy** hoặc **Giữ cả hai** (gửi lại với `chapNhanTrung: true`). Chấm công coi là trùng khi cùng người, cùng loại, trong cùng một phút.
- Nghiệm thu: số biên bản trên một hợp đồng không được trùng. **Bỏ bản trong máy**, **Đổi số rồi gửi**, hoặc **Ghi đè bản nháp trên máy chủ** (`ghiDeNhap: true`, chỉ khi bản trên máy chủ còn nháp của chính người lập).

Service worker lên v4. Vẫn không lưu `/api`. Có mạng nền thì chỉ báo trang tự gửi. Tệp `mobile/capacitor.config.json` là cấu hình sẵn cho Android / iOS, **chưa cài gói Capacitor và không đăng cửa hàng**.

**Cài trên điện thoại (PWA, không cần cửa hàng):** mở bản chạy bằng Chrome hoặc Safari, chọn thêm vào màn hình chính. iPhone cần thêm ra màn hình chính thì mở được khi mất mạng.

**Đóng gói Android / iOS khi nào muốn (chưa làm trong nhánh này):**

1. `npm run build -w app/web` để có `app/web/dist`.
2. Trong thư mục `mobile/`: `npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios`, rồi `npx cap add android`. Máy không có Mac thì **không** chạy `npx cap add ios` tại chỗ.
3. iOS: dùng máy chủ đám mây (Codemagic, GitHub với runner macOS, hoặc dịch vụ tương đương) kéo cùng repo, cài Xcode trên runner, chạy `npx cap sync ios` rồi lưu trữ. Cần tài khoản Apple Developer của công ty. Nhánh này không tạo chứng thư, không đẩy lên App Store.
4. Android: `npx cap open android` trên máy có Android Studio, xuất APK nội bộ. Không đẩy lên CH Play trong nhánh này.

**Thử trên dữ liệu giả:** đăng nhập `*.gialap`, mở một dự án, tắt mạng của trình duyệt, chấm vào (cần định vị — bài kiểm thử giả lập tọa độ), lập biên bản, lưu đề xuất. Bật mạng: thanh đồng bộ chuyển sang Đã đồng bộ. Lập hai biên bản cùng số khi mất mạng rồi bật mạng: một bản lên trước, bản kia hiện Xung đột.

## Câu còn mở

1. Bán kính và cách xử lý chấm trùng trong một phút có đúng cách công trường muốn không? Hiện cùng phút thì hỏi, không tự gộp.
2. Ghi đè biên bản nháp từ máy có được phép khi người khác đã mở biên bản đó không? Hiện chỉ người lập, và chỉ khi còn nháp.
3. Có đăng cửa hàng không, hay chỉ cài PWA và APK nội bộ? iOS bắt buộc tài khoản Apple và máy Mac hoặc runner đám mây — chủ dự án không có Mac.
