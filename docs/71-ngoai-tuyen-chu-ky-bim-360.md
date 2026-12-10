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

## 7. Chữ ký số — chỗ cắm, chưa chọn nhà cung cấp (PL-16)

Phần mềm **không kết luận** chữ ký có giá trị pháp lý. Pháp lý của PL-16 vẫn `GPT-DE-XUAT`. Nhà cung cấp ký từ xa **chưa được chọn**.

Đã làm:

- Tải PDF biên bản nghiệm thu (`GET /api/nghiem-thu/bien-ban/:id/pdf-de-ky`) và PDF kỳ thanh toán (`GET /api/thanh-toan/ky/:id/pdf-de-ky`). Bản này là tệp để mang đi ký, mẫu `CHUA-DOI-CHIEU`, không phải mẫu nhà nước, biên bản không có đơn giá. Tiền trên kỳ thanh toán là số nguyên đồng.
- Tải PDF đã ký lên (`POST .../pdf-da-ky`, trường `tep`). Máy chủ kiểm chữ ký PAdES/CMS tách rời: phần ByteRange có còn khớp không (tài liệu không đổi), thời điểm ký trong CMS, chuỗi chứng thư so với `CHU_KY_CA_PEM` nếu có. Chưa cấu hình chứng thư tin cậy thì chuỗi là `CHUA_CAU_HINH`, không gắn nhãn hợp lệ về kỹ thuật.
- Chỗ cắm `POST /api/chu-ky/ky-tu-xa` với `nhaCungCap`: `VNPT_SMARTCA`, `VIETTEL_MYSIGN` trả 501 mã `CHUA_CHON_NHA_CUNG_CAP`. `GIA` chỉ ký khi biến `CHU_KY_CHO_PHEP_GIA=1` (kiểm thử), chứng thư tự ký, không dùng trên bản chạy.

Màn hình biên bản và kỳ thanh toán có thẻ **Chữ ký số (PL-16)**.

**Thử:** đăng nhập kỹ thuật hiện trường giả, mở một biên bản, bấm Tải PDF để ký. Nút ký từ xa báo chưa chọn nhà cung cấp. Muốn thấy kết quả kiểm: ký tệp đó bằng công cụ tạo CMS/PAdES rồi tải lên. Không có `CHU_KY_CA_PEM` thì thấy "tài liệu không đổi" và "chưa cấu hình chứng thư tin cậy".

## 13. Mô hình BIM

Tải tệp IFC (`POST /api/du-an/:id/mo-hinh`, trường `tep`). Máy chủ đọc các phần tử IFC nằm trên một dòng (tường, sàn, …) để ghim và gắn tiến độ. Bộ xem 3D dùng web-ifc và three.js, chỉ tải khi bấm **Mở bộ xem 3D** (`import()` lười). Tệp WASM không vào bó trang chính và không đưa vào git; Vite chép `web-ifc.wasm` vào `/web-ifc/` lúc dựng. Khi kiểm kiểu, `three` và `web-ifc` trỏ tới tệp khai báo mỏng trong `app/web/src/types/` để `tsc` không nạp vài MB kiểu của hai thư viện (dễ vượt 4 GB). Lúc dựng, Vite ánh xạ lại về gói thật.

Ghim tồn tại hoặc hỏi đáp lên số phần tử (`POST /api/mo-hinh/:id/ghim`), cùng loại với ghim bản vẽ, bảng riêng vì không có phiên bản bản vẽ. Gắn công việc tiến độ (`POST /api/mo-hinh/:id/gan-tien-do`) kiểm công việc thuộc đúng dự án, không sửa bảng tiến độ.

**Thử:** vào Mô hình BIM của dự án giả, tải một tệp `.ifc`, mở mô hình, chọn phần tử, ghim một tồn tại đã có, dán mã một công việc tiến độ của dự án đó rồi bấm Gắn tiến độ. Bấm Mở bộ xem 3D để xem khối (cần mạng nội bộ tới máy chủ vì tệp đi qua API).

## 15. Ảnh 360 trên bản vẽ

Tải ảnh JPEG hoặc PNG equirectangular, đặt tay lên một phiên bản bản vẽ (phần vạn 0–10000, cùng cách với ghim). Không tự định vị. Cùng tên điểm thì so các ngày. Tỷ lệ không gần 2:1 thì cảnh báo và vẫn lưu.

`POST /api/ban-ve/phien-ban/:id/anh-360` (trường `tep`, `diem`, `xPhanVan`, `yPhanVan`, `ngay`). `GET /api/du-an/:id/anh-360` nhóm theo điểm. Bộ xem cầu three.js chỉ tải khi bấm **Mở bộ xem 360**.

**Thử:** mở Ảnh 360 của dự án giả đã có phiên bản bản vẽ, dán mã phiên bản, bấm trên khung để đặt điểm, tải hai ảnh cùng tên điểm khác ngày, chọn hai ngày và mở bộ xem.

## Câu còn mở

1. Bán kính và cách xử lý chấm trùng trong một phút có đúng cách công trường muốn không? Hiện cùng phút thì hỏi, không tự gộp.
2. Ghi đè biên bản nháp từ máy có được phép khi người khác đã mở biên bản đó không? Hiện chỉ người lập, và chỉ khi còn nháp.
3. Có đăng cửa hàng không, hay chỉ cài PWA và APK nội bộ? iOS bắt buộc tài khoản Apple và máy Mac hoặc runner đám mây — chủ dự án không có Mac.
4. Pháp chế chọn nhà cung cấp ký từ xa nào (VNPT SmartCA, Viettel MySign, hay khác), và chứng thư nào được tin? Trước khi xác nhận, phần mềm không coi chữ ký là có giá trị pháp lý (PL-16).
5. PDF để ký có cần đúng mẫu biên bản / mẫu thanh toán của 368 không? Bản hiện tại là bản chữ để mang đi ký, ghi `CHUA-DOI-CHIEU`.
6. Chỉ mục IFC chỉ đọc thực thể nằm trên một dòng. Tệp IFC xuống dòng giữa thực thể thì bộ xem 3D vẫn mở, nhưng danh sách ghim có thể thiếu phần tử. Có cần đọc đủ mọi cách xuống dòng không?
7. Ghim trên mô hình có phải hồ sơ chất lượng không, hay chỉ công cụ nội bộ như ghim bản vẽ?
8. Ảnh 360 có cần gắn vào hồ sơ hoàn thành không, hay chỉ để xem hiện trường? Định vị tự động chưa làm.

## Tệp mẫu và cải tiến bộ xem (10/12/2026)

- Tệp mẫu giả lập ở `data/gia-lap/mau-bim-360` (sinh bằng `tools/sinh-mau-bim-360`): mô hình cầu 3 nhịp IFC4 (32 cấu kiện) và hai ảnh 360 cùng một điểm, ngày 20/11 và 08/12/2026. Máy demo nạp một lần vào dự án GL-CAU-01 bằng `deploy/windows/nap-mau-bim-360.ps1` (lệnh `dist/seed/sample-bim360-cli.js`, chỉ chạy khi `CHO_PHEP_NAP_GIA_LAP=co`).
- Chỉ mục cấu kiện giải mã chuỗi STEP (`\X2\`, `\X4\`, `\X\`, `\S\`) nên tên tiếng Việt từ Revit, Tekla hiện đúng dấu.
- Bộ xem 3D: khung tự ôm theo chiều dài mô hình, xoay quanh tâm mô hình, giữ màu bề mặt trong tệp IFC, kéo chuột để xoay, lăn chuột để phóng to (bấm không kéo vẫn chọn cấu kiện).
