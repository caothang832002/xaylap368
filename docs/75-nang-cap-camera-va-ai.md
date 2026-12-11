# 75. Nâng cấp camera và AI (chủ dự án duyệt 10/12/2026)

Ý tưởng rút từ trang giới thiệu CW AI Vision (CO-WELL Asia) và khóa học AI doanh nghiệp của VNK EDU. Chỉ lấy ý tưởng chức năng, không chép chữ, hình, giao diện. Ràng buộc của `docs/57` giữ nguyên: không nhận diện khuôn mặt, không lưu video, mọi kết quả máy là đề xuất hoặc cảnh báo, người xác nhận mới thành số liệu.

## Camera (bổ sung M24, docs/57)

### CAM-1. Cảnh báo khói, lửa
- Loại sự kiện mới `KHOI_LUA` trong `CAMERA_EVENT_KINDS` (`camera-event-schema.ts`), dữ liệu kèm theo chặt: `mucDo` (`THAP`, `TRUNG_BINH`, `CAO`), `soGiayDuyTri` (số nguyên ≥ 0: dấu hiệu đã kéo dài bao lâu trên máy phân tích), độ tin cậy và ảnh minh chứng như các loại khác. Máy phân tích chịu trách nhiệm theo dõi nhiều khung hình; phần mềm chỉ nhận sự kiện đã qua ngưỡng.
- Cấu hình `AppSetting` khóa `camera`: bật/tắt khói lửa (mặc định tắt), mức thấp nhất được gửi thông báo ngay (mặc định `TRUNG_BINH`). Camera có mục đích mới `KHOI_LUA`; vùng `VUNG_BO_QUA` vẫn áp dụng (khu hàn cắt, bếp lán trại).
- Không gộp cảnh báo khói lửa theo cửa sổ 10 phút như cảnh báo an toàn khác: mỗi sự kiện mức từ ngưỡng trở lên gửi thông báo ngay qua đường `notifyImmediate` sẵn có, tới người nhận cấu hình (mặc định chỉ huy trưởng và người phụ trách an toàn của dự án). Nội dung: camera, vùng, giờ, mức độ, ảnh. Không có suy đoán nguyên nhân.
- Màn hình Camera → Cảnh báo an toàn: lọc theo loại, dòng khói lửa đứng đầu, nhãn mức độ có chữ (không chỉ màu), nút "Đã kiểm tra – có cháy", "Đã kiểm tra – báo nhầm" (lưu người, giờ, ghi chú). Báo nhầm đếm theo camera để quản trị chỉnh độ nhạy trên máy phân tích.
- Chữ cố định trên màn hình và trong thông báo: "Cảnh báo sớm bằng hình ảnh, không thay hệ thống báo cháy và phương án PCCC bắt buộc." Không điều khiển thiết bị nào.
- Máy giả lập `camera-simulator` sinh được sự kiện `KHOI_LUA`; dữ liệu giả lập M24-8b thêm vài sự kiện.

### CAM-2. Báo vượt cấp khi không ai xem
- Áp cho thông báo ngay của camera (`KHOI_LUA`, `VAO_VUNG_CAM`, `NGUOI_NGOAI_GIO`). Thông báo có nút "Đã nhận". Sau N phút (cấu hình, mặc định 5 với khói lửa mức CAO, 15 với loại khác) chưa ai trong nhóm nhận bấm thì gửi tiếp tới cấp kế tiếp (mặc định giám đốc dự án, rồi ban giám đốc); tối đa 2 bậc. Ai bấm "Đã nhận" thì dừng chuỗi và ghi vết.
- Chuỗi bậc nhận và số phút là cấu hình của 368, không viết cứng. Kênh ngoài ứng dụng (email, Zalo) đi theo lớp gửi nhắc M7-2 khi người nhận đã bật.
- Tác vụ định kỳ chạy mỗi phút, gọi lại an toàn (không gửi trùng bậc).

### CAM-3. Camera bị che, xoay lệch, mờ hình
- Loại sự kiện mới `CAMERA_BI_CHE`, `CAMERA_LECH_GOC`, `CAMERA_MO_HINH` (dữ liệu kèm theo rỗng, có ảnh minh chứng nếu có). Đầu ghi Hikvision thường có sẵn tín hiệu phát hiện che camera; máy phân tích chỉ chuyển tiếp, không cần AI. Lệch góc: máy phân tích so ảnh hiện tại với ảnh mẫu dùng vẽ vùng.
- Camera mang trạng thái phụ "cần kiểm tra" cho tới khi quản trị bấm "Đã chỉnh"; trong thời gian đó số đếm và đối chiếu của camera đó ghi chú "camera cần kiểm tra" để người xem không tin nhầm số liệu.
- Thông báo cho người quản trị camera (quyền quản trị M24-8), không gửi người trực an toàn. Thẻ Tổng quan camera có ô đếm camera cần kiểm tra.
- Đã làm (CAM-3, 11/12/2026): ba loại sự kiện `CAMERA_BI_CHE`, `CAMERA_LECH_GOC`, `CAMERA_MO_HINH` (số liệu rỗng, lược đồ chặt) qua cổng nhận ký HMAC; camera có cột `needsCheckKind`, `needsCheckSince`, `needsCheckEventId` (bắt đầu từ sự kiện sớm nhất, loại theo sự kiện muộn nhất; không đổi trạng thái tín hiệu, không đổi tổng hợp số đếm). `POST /camera/camera/:id/da-chinh` (CAMERA_CAU_HINH toàn công ty) xóa trạng thái, ghi nhật ký thay đổi `DA_CHINH_CAMERA` và nhật ký tín hiệu; sự kiện đến trễ bắt đầu trước lúc bấm không mở lại. Nhắc loại CAMERA chỉ cho người quản trị camera. Tổng quan: `kpi.canKiemTra`, `camera[].canKiemTra`, ô "Camera cần kiểm tra" và nhãn trên bảng; Đối chiếu: `cameraCanKiemTra`, cờ `canKiemTra` trên dòng từ ngày camera bắt đầu cần kiểm tra; Quản trị → Camera: nhãn và nút "Đã chỉnh". Kịch bản giả lập `data/gia-lap/m24-kich-ban-su-kien-camera.json` thêm ba sự kiện. Mã: `app/server/src/camera/camera-tamper*.ts`, `app/web/src/camera/PeopleChart.tsx` (`NeedsCheckBadge`).

### CAM-4. Biểu đồ số người theo giờ trên Tổng quan
- Chạy thử 10/12/2026 với 2 đoạn camera thật của chủ dự án: phần mềm đã lưu `NGUOI_LON_NHAT`, `NGUOI_TRUNG_VI` theo giờ (bảng đếm theo giờ M24-3) nhưng thẻ Tổng quan chỉ có biểu đồ xe; số người chỉ hiện ở Đối chiếu tại khung giờ cố định.
- Thêm vào API tổng quan camera (`camera-overview.controller.ts`, cạnh phần đếm xe theo giờ) số người theo giờ của ngày đang xem, theo từng camera có mục đích `DEM_NGUOI`: trung vị và lớn nhất mỗi giờ. Vùng bỏ qua đã được loại ở khâu tổng hợp, không tính lại.
- Thẻ Tổng quan (`CameraPage.tsx`): card "Số người theo giờ — <ngày>" dưới card số xe, chọn camera (mặc định camera đầu tiên có số liệu), cột trung vị, vạch hoặc chấm cho số lớn nhất, chú thích chữ "Số camera — tham khảo, không thay chấm công". Không có số liệu thì hiện "Chưa có số đếm người trong ngày". Trên điện thoại không tràn ngang ở 390px.
- Quyền như phần xem tổng quan camera hiện có. Bài kiểm thử máy chủ (giờ, trung vị, lớn nhất, camera không có mục đích đếm người không xuất hiện) và giao diện.
- Đã làm (CAM-4, 11/12/2026): `GET /camera/tong-quan` thêm `demNguoiTheoGio` (mỗi camera có mục đích `DEM_NGUOI`: 24 giờ, `trungVi`, `lonNhat`, `coSoLieu`; nhiều vùng cùng giờ thì cộng) và `ghiChuDemNguoi`; card "Số người theo giờ — <ngày>" dưới card số xe, chọn camera, cột trung vị, vạch lớn nhất. Mã: `camera-overview.controller.ts`, `app/web/src/camera/PeopleChart.tsx`.

### Gói máy phân tích (chưa xếp việc)
Phần mềm đã nhận sự kiện nhưng chưa có máy phân tích thật tại trụ sở (docs/57 mục 8). Cần 368 cho mã đầu ghi, số camera; làm thử 2–4 camera ở một kho vật tư trước.

## AI (bổ sung M22, docs/55)

### AI-1. Hỏi đáp tiêu chuẩn theo văn bản gốc
- Kho "Văn bản kỹ thuật" trong kho hồ sơ số M28: 368 tự tải bản TCVN, QCVN, định mức, chỉ dẫn kỹ thuật mà 368 có quyền dùng (kho mã không chứa văn bản nào). Mỗi văn bản: số hiệu, tên, năm, hiệu lực (còn hiệu lực, hết hiệu lực, thay bởi), tệp gốc. Tách điều, khoản, trang khi tải lên (tệp PDF có chữ; bản quét dùng OCR tại chỗ của M22-7).
- Trợ lý trả lời câu hỏi về tiêu chuẩn CHỈ từ các văn bản còn hiệu lực trong kho, mỗi ý kèm số hiệu, điều, trang và nút mở đúng trang. Không tìm thấy thì trả "Chưa có văn bản trong kho cho câu hỏi này", không trả lời từ hiểu biết chung. Văn bản hết hiệu lực chỉ hiện khi người hỏi chọn.
- Tìm đoạn liên quan bằng tìm theo chữ có sẵn; khi tiến trình tìm theo nghĩa M28-13c chạy được thì dùng thêm. Mô hình ngôn ngữ ngoài vẫn theo cờ công ty (mặc định tắt); bản mặc định trả về các đoạn trích nguyên văn xếp theo độ khớp.
- Quyền xem kho theo M28. Ghi vết câu hỏi và văn bản đã trích.

### AI-3. Gợi ý loại lỗi khi chụp ảnh hiện trường
- Khi người dùng tạo tồn tại, ghim lỗi trên ảnh 360 (SX-1) hoặc quan sát an toàn từ ảnh: nút "Gợi ý loại lỗi" trả tối đa 3 nhãn trong danh mục lỗi cấu hình của 368 (an toàn, vệ sinh, chất lượng và nhãn con), mỗi nhãn có độ tin cậy. Người dùng chọn hoặc bỏ qua; không tự điền.
- Qua giao diện `AiProvider` (thêm hàm phân loại ảnh). Bản mặc định trong máy chủ không có mô hình ảnh: nút ẩn. Có bộ giả lập cho kiểm thử. Bộ thật dùng sau qua tiến trình mô hình chạy tại chỗ (so ảnh với mô tả chữ của từng nhãn), không gửi ảnh ra ngoài khi cờ dịch vụ ngoài tắt.
- Thống kê tỷ lệ gợi ý được chọn theo nhãn để 368 sửa mô tả nhãn.
- Đã làm (AI-3, 11/12/2026): danh mục nhãn là cấu hình AppSetting `goiYLoaiLoi` (nhóm AN_TOAN, VE_SINH, CHAT_LUONG; mã, tên, mô tả chữ; tối đa 3 nhãn; ngưỡng tin cậy phần vạn). Danh mục mặc định 8 nhãn chỉ là ví dụ, CHỜ 368 CHỐT. Nhà cung cấp `PhotoLabelProvider` đăng ký qua `registerPhotoLabelProvider`; kho mã không đăng ký sẵn ⇒ nút ẩn; bản tại chỗ dùng trước, bản ngoài chỉ khi dự án bật gửi ra ngoài (PL-17); `SIMULATED_PHOTO_LABEL_PROVIDER` chỉ cho kiểm thử. API: `GET|POST /du-an/:id/ai/goi-y-loai-loi` (nguồn ANH_360 theo mã ảnh và điểm ghim, hoặc TAI_LEN base64 ≤ 6 MB), `POST /ai/goi-y-loai-loi/:id/chon` (chọn một nhãn đã gợi ý hoặc bỏ qua, một lần, chỉ người bấm), `GET /ai/goi-y-loai-loi/thong-ke`, `GET|PUT /ai/goi-y-loai-loi/cau-hinh` (AI_CAU_HINH_SUA, có vết). Bảng `PhotoLabelSuggestion` không lưu ảnh. Giao diện: nút "Gợi ý loại lỗi" trong khung "Ghim lỗi & tạo phiếu" của ảnh 360; chọn thì điền loại và tiêu đề còn trống. Mã: `app/server/src/ai/photo-label*.ts`, `app/web/src/ai/PhotoLabelSuggest.tsx`.
- Còn lại (AI-3b): gắn nút vào form mở tồn tại có ảnh và quan sát an toàn từ ảnh (nguồn TAI_LEN đã có ở máy chủ); thẻ thống kê và sửa danh mục nhãn trên giao diện quản trị AI; bộ phân loại tại chỗ thật (tiến trình mô hình so ảnh với mô tả chữ), cần giấy phép mô hình ghi docs/32.

### AI-4. Cảnh báo đơn giá bất thường
- Khi lập dự toán, đề nghị mua, đơn mua, hợp đồng thầu phụ: so đơn giá từng dòng với (a) các lần mua cùng vật tư, cùng đơn vị tính trong 12 tháng (trung vị), (b) đơn giá dự toán của dòng BOQ đã gắn, nếu có. Lệch quá ngưỡng cấu hình (mặc định ±20% so với trung vị, cần ít nhất 3 lần mua) thì gắn cờ vàng; quá ±50% cờ đỏ.
- Cờ chỉ là cảnh báo cho người lập và người duyệt, kèm số liệu so sánh và danh sách chứng từ gốc; không chặn lưu, không chặn duyệt. Người duyệt thấy cờ trong màn hình duyệt và có thể ghi lý do chấp nhận.
- Tiền là số nguyên đồng; tỷ lệ lưu phần vạn. Người không có quyền xem giá không thấy cờ, số liệu so sánh.
- Đã làm (AI-4, 11/12/2026): **đơn mua** — cờ trên từng dòng (`canhBaoGia` trong `GET /don-mua/:id`), danh sách đơn mua đem so, người đang duyệt ghi lý do chấp nhận (`POST /don-mua/:id/dong/:dongId/chap-nhan-gia`, bảng `PriceFlagAcceptance`, có lưu vết), cấu hình `GET/PUT /cau-hinh/canh-bao-don-gia` (khóa `CANH_BAO_DON_GIA`). Trung vị chỉ tính đơn mua ở dự án người xem có quyền DON_MUA_XEM, để không lộ giá dự án khác. Mã: `app/server/src/ai/price-anomaly*.ts`, `app/web/src/stock/PriceFlag.tsx`.
- Đã làm (AI-4b, 11/12/2026, phần máy chủ): **hợp đồng giao thầu** — `GET /phien-ban/:id/canh-bao-don-gia` so đơn giá dòng giao thầu với đơn giá dòng BOQ cha (phiên bản hiệu lực hôm nay của hợp đồng nhận thầu), chỉ người có XEM_DON_GIA_GIAO_THAU thấy, xem có ghi nhật ký truy cập nhóm đơn giá; người duyệt phụ lục (không phải người lập) ghi lý do khi phiên bản chờ ký: `POST /phien-ban/:id/dong/:dongId/chap-nhan-gia`. **Dự toán chi phí nội bộ** — `canhBaoGia` từng dòng trong `GET /du-toan-chi-phi/:id` (đơn giá nội bộ so đơn giá dòng BOQ đã gắn; chỉ người xem được số tiền dự toán; dòng BOQ giao thầu cần thêm XEM_DON_GIA_GIAO_THAU); người đang duyệt ghi lý do: `POST /du-toan-chi-phi/:id/dong/:dongId/chap-nhan-gia`. **Đề xuất vật tư** — không gắn cờ (chưa có đơn giá); `giaThamKhao` từng dòng trong `GET /de-xuat-vat-tu/:id` (trung vị các lần mua trong cửa sổ cấu hình, tính tới ngày đề xuất) cho người có DON_MUA_XEM. Ngưỡng dùng chung cấu hình `CANH_BAO_DON_GIA`. Mã: `app/server/src/ai/price-anomaly-docs.controller.ts`.
- Đã làm (AI-4c, 11/12/2026, màn hình): thẻ BOQ của hợp đồng giao thầu hiện cờ dưới từng dòng và nút ghi lý do khi phiên bản chờ ký; dự toán nội bộ có cột "Cảnh báo đơn giá" (khi có cờ) và nút ghi lý do khi phiên bản chờ duyệt; chi tiết đề xuất vật tư hiện giá tham khảo dưới tên vật tư. Thành phần `EstimateFlagNote`, `ReferencePriceNote` ở `app/web/src/stock/PriceFlag.tsx`.

### Không làm
- AI-2 (soạn nháp nhật ký từ ghi chú, lời nói): đã có (`DiaryProposal` trong `ai-provider.ts`, gói giọng nói M30).
- Nhận diện khuôn mặt để chấm công qua camera: không làm (docs/57 ràng buộc; dữ liệu sinh trắc học là dữ liệu nhạy cảm theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, CHUA-DOI-CHIEU điều khoản). Nếu 368 cần, phương án là máy chấm công riêng ở cổng, người lao động đồng ý, phần mềm chỉ nhập giờ vào M13.
