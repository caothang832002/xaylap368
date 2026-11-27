# Đặc tả M24 — Phân tích camera công trường

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-10). Nguồn: yêu cầu DS-10 (368 đã có camera ở mọi công trường, xem tập trung tại trụ sở bằng đầu ghi Hikvision); `docs/32` mục "Phân tích camera công trường" (ba đường lấy dữ liệu, ứng viên mã nguồn mở và giấy phép, không dùng mô hình AGPL); `docs/55` mục 3.3 (ảnh có dấu), `docs/56` mục 3.8 (chỗ nhận quan sát an toàn). Chỉ học chức năng của phần mềm khác, không chép giao diện hay câu chữ.

**Kiến trúc chốt**: một **máy phân tích** đặt tại trụ sở 368 đọc luồng RTSP (hoặc sự kiện ISAPI có sẵn) từ đầu ghi; tự nhận dạng tại chỗ; **chỉ gửi sự kiện và ảnh chụp minh chứng** về phần mềm qua API HTTPS chiều đi ra. Phần mềm **không nhận, không truyền, không lưu video**; không cần mở cổng vào mạng trụ sở; mật khẩu đầu ghi và địa chỉ luồng chỉ nằm trên máy phân tích. Phần mềm chỉ có: lớp nhận sự kiện, cấu hình camera – vùng – dự án, tổng hợp, đối chiếu, báo cáo. Máy phân tích là **gói riêng** (mục 8), luồng A chỉ làm phần trong phần mềm và **bộ giả lập phát sự kiện** để kiểm thử.

**Ràng buộc không đổi**: không nhận diện khuôn mặt, không gắn người trong ảnh với danh tính (chỉ đếm); mọi kết quả máy là **đề xuất hoặc cảnh báo** — người xác nhận mới thành số liệu; mỗi kết quả có độ tin cậy và ảnh minh chứng (trừ số đếm tổng hợp); quyền xem ảnh theo dự án; thời hạn lưu ảnh là cấu hình; mô hình nhận dạng chỉ dùng giấy phép cho phép theo `docs/32` (không Ultralytics YOLO hay mô hình xuất từ nó, không AGPL).

**Dùng lại, không làm lại**: `Attachment` có dấu và khóa chứng cứ (M22-6; thêm `captureSource = CAMERA`); `SafetyObservation` của M23 (`docs/56` mục 3.8) cho cảnh báo an toàn; `SiteDiary` và thành phần ảnh của nhật ký (M2) cho ảnh tiến độ; phiếu nhập kho `StockVoucher` (M9), vé giao, chuyến xe, phiếu cân (M16, `docs/51`) cho đối chiếu xe; `Timesheet`, `TimesheetWorker`, `TimesheetMachineLine`, `Machine`, cảnh báo "nằm không" (M13, `docs/49`) cho đối chiếu người và máy; sổ đăng ký chức năng AI và bảng kê dữ liệu cá nhân (M8-3; PL-17, PL-18); trung tâm nhắc hạn và lớp gửi nhắc (`REMINDER_KINDS`, `notifier.ts`); cách ký HMAC-SHA256 bằng `node:crypto` như `app/server/src/auth/token.ts`; lớp lọc phạm vi dự án, nhật ký truy cập M8-2; bộ thành phần `components/ui`; cách vẽ biểu đồ SVG trong mã của mình (M12, M21).

## 1. Mục tiêu
- **Ảnh tiến độ tự động**: mỗi camera được chọn tự chụp theo giờ cố định (mặc định 7:00, 11:00, 16:00); ảnh vào thư viện ảnh tiến độ của dự án, gợi ý gắn vào nhật ký ngày đó (người lập chọn), xem **tua nhanh theo tuần** bằng trình chiếu ảnh ngay trên trình duyệt.
- **Đếm xe ra vào cổng** theo giờ và loại xe; mỗi ngày đối chiếu số lượt xe chở vật tư vào với số phiếu nhập kho M9 và vé giao/chuyến M16 nhận ở công trường; lệch quá ngưỡng thì cảnh báo người kiểm.
- **Số người có mặt theo khung giờ** (chỉ đếm, không nhận diện) đối chiếu số công nhân có mặt của thẻ chấm công M13.
- **Giờ máy hoạt động và nằm không theo vùng** đối chiếu giờ chạy, giờ chờ trên thẻ chấm công M13.
- **Cảnh báo an toàn**: không đội mũ, không mặc áo phản quang, vào vùng cấm, có người ngoài giờ — thành quan sát chờ xác nhận ở M23.
- Đợt sau (chỉ ghi hướng, không xếp việc): đọc biển số xe để ghép chuyến với phiếu.

## 2. Phạm vi
- Có: danh mục máy phân tích và khóa API; camera, thời kỳ camera thuộc dự án, vùng và vạch đếm vẽ trên ảnh mẫu, lịch chụp; cổng nhận sự kiện có ký, chống gửi trùng, chống phát lại; nhịp sống của máy phân tích và camera mất tín hiệu; lưu sự kiện thô có thời hạn; tổng hợp theo giờ; ảnh tiến độ và trình chiếu tuần; ba bảng đối chiếu (xe – kho, người – chấm công, máy – ca máy) có giải thích của người kiểm; chuyển cảnh báo an toàn sang M23; thống kê báo sai; bộ giả lập phát sự kiện; hợp đồng API cho gói máy phân tích.
- Không có ở bản này: xem video trực tiếp hay xem lại trong phần mềm (vẫn xem trên phần mềm của đầu ghi tại trụ sở); lưu video; nhận diện khuôn mặt, nhận lại một người giữa các camera, theo dõi cá nhân; đọc biển số (đợt sau); điều khiển camera (quay, phóng); tự sửa thẻ chấm công, phiếu kho hay ca máy theo số camera (chỉ đối chiếu); tự kết luận gian lận.

## 3. Dữ liệu
Tên gợi ý; tỷ lệ và độ tin cậy lưu phần vạn; thời điểm lưu UTC, hiển thị giờ Việt Nam. Bảng thuộc dự án có `projectId` để đi qua lớp lọc phạm vi dự án; bảng máy phân tích, camera là danh mục toàn công ty.

### 3.1 Máy phân tích và camera
- **Máy phân tích** (`CameraAnalyzer`): mã, tên, nơi đặt (chữ, mặc định "Trụ sở"), trạng thái (`HOAT_DONG`, `MAT_KET_NOI`, `TAM_TAT`, `THU_HOI`), **khóa API** (chỉ lưu mã băm SHA-256 của bí mật và 8 ký tự đầu để nhận biết; bí mật hiện **một lần** khi tạo hoặc đổi khóa), thời điểm nhịp gần nhất, phiên bản gói, khả năng khai báo (đường lấy dữ liệu: `ISAPI`, `ANH_CHUP`, `TU_PHAN_TICH`; các loại sự kiện hỗ trợ; mô hình nhận dạng và phiên bản kèm giấy phép), ghi chú. Không lưu địa chỉ IP nội bộ, tài khoản, mật khẩu đầu ghi.
- **Camera** (`Camera`): mã (duy nhất toàn công ty), tên, máy phân tích, số kênh trên đầu ghi (chỉ số kênh, không có địa chỉ luồng), mô tả vị trí và hướng nhìn, mục đích (danh sách: `ANH_TIEN_DO`, `CONG_RA_VAO`, `DEM_NGUOI`, `MAY_THI_CONG`, `AN_TOAN`), ảnh mẫu (ảnh chụp gần nhất dùng để vẽ vùng — `Attachment`), "phủ toàn bộ khu làm việc" (cờ, mặc định không — dùng ở mục 4.4), trạng thái (`HOAT_DONG`, `MAT_TIN_HIEU`, `TAM_TAT`), lần có tín hiệu gần nhất.
- **Thời kỳ camera thuộc dự án** (`CameraProjectPeriod`): camera, dự án, từ ngày, đến ngày (trống = đang dùng). Camera chuyển công trường thì đóng thời kỳ cũ, mở thời kỳ mới; sự kiện được gán dự án theo thời điểm xảy ra. Hai thời kỳ của cùng camera không chồng nhau.
- **Vùng** (`CameraZone`, có phiên bản): camera, tên, loại (`VUNG_CAM`, `VUNG_LAM_VIEC` — đếm người, `VUNG_MAY` — một chỗ máy hay đứng, `VACH_CONG` — vạch đếm có chiều vào/ra, `VUNG_BO_QUA` — đường công cộng, nhà dân bị che, không phân tích), đa giác hoặc đoạn thẳng theo tọa độ chuẩn hóa 0–1 trên ảnh mẫu, máy gắn vùng (`machineId`, tùy chọn) hoặc loại máy (tùy chọn), loại xe được đếm ở vạch (danh sách: xe tải – xe ben, xe bồn bê tông, xe con, xe máy, khác; mặc định chỉ đếm xe tải – xe ben và xe bồn vào phần đối chiếu), khung giờ áp dụng, trạng thái. Sửa vùng = phiên bản mới, sự kiện ghi phiên bản vùng.
- **Lịch chụp** (`CameraSnapshotSchedule`): camera, các giờ chụp (mặc định 07:00, 11:00, 16:00), ngày áp dụng (mặc định mọi ngày), có gợi ý vào nhật ký không (mặc định có).
- **Cấu hình** `AppSetting` khóa `camera` (mặc định trong ngoặc): độ tin cậy tối thiểu để tạo cảnh báo an toàn theo loại (0,60), cửa sổ gộp cảnh báo trùng cùng camera – vùng – loại (10 phút), giờ làm việc để xét "người ngoài giờ" (06:00–18:00, ngày lễ lấy từ lịch làm việc khi có), khung giờ đếm người (08:30, 10:00, 14:30, 16:00 — mỗi khung lấy số lớn nhất trong 15 phút), ngưỡng lệch xe (lệch ≥ 2 lượt **và** ≥ 20%), ngưỡng lệch người (≥ 5 người **và** ≥ 25%), ngưỡng lệch giờ máy (≥ 1 giờ **và** ≥ 25%), mất nhịp bao lâu thì coi là mất kết nối (10 phút), camera không có sự kiện hay ảnh bao lâu thì nhắc mất tín hiệu (2 giờ trong giờ làm việc), thời hạn lưu (mục 4.7), có gửi thông báo ngay khi có người ngoài giờ không (có, tới chỉ huy trưởng và người phụ trách an toàn), kích thước ảnh minh chứng tối đa (cạnh dài 1280 px, cắt quanh vật thể nếu là cảnh báo).

### 3.2 Sự kiện
- **Sự kiện** (`CameraEvent`): khóa sự kiện do máy phân tích sinh (`eventKey`, duy nhất theo máy phân tích — gửi lại không tạo trùng), máy phân tích, camera, dự án (gán theo thời kỳ; ngoài mọi thời kỳ thì `null` và trạng thái `BO_QUA`), loại (`ANH_TIEN_DO`, `XE_QUA_VACH`, `DEM_NGUOI`, `MAY_HOAT_DONG`, `KHONG_MU`, `KHONG_AO_PHAN_QUANG`, `VAO_VUNG_CAM`, `NGUOI_NGOAI_GIO`, `MAT_TIN_HIEU`, `CO_TIN_HIEU_LAI`), thời điểm bắt đầu và kết thúc (sự kiện tức thời thì bằng nhau), giờ máy phân tích lúc gửi, giờ máy chủ nhận, vùng và phiên bản vùng, số liệu theo loại (JSON có lược đồ kiểm: xe — chiều vào/ra, loại xe; người — số đếm; máy — trạng thái `CHAY`/`DUNG_YEN`, số giây), độ tin cậy, mô hình và phiên bản, nguồn (`ISAPI`, `MAY_PHAN_TICH`, `GIA_LAP`), ảnh minh chứng (`Attachment` với `captureSource = CAMERA`, `entityType = CameraEvent`), trạng thái xử lý (`MOI`, `DA_TONG_HOP`, `DA_CHUYEN_M23`, `BO_QUA`), lý do bỏ qua (dưới độ tin cậy tối thiểu, gộp vào sự kiện trước, ngoài thời kỳ, trong vùng bỏ qua).
- **Nhịp** (`CameraHeartbeat`, chỉ giữ bản gần nhất mỗi máy và nhật ký đổi trạng thái): máy phân tích, thời điểm, trạng thái từng camera (có tín hiệu, khung hình/giây đo được), tải máy (CPU, GPU, đĩa — số phần trăm), số sự kiện đang chờ gửi.

### 3.3 Tổng hợp và đối chiếu
- **Đếm theo giờ** (`CameraHourlyCount`): dự án, camera, vùng, giờ (đầu giờ), chỉ số (`XE_VAO`, `XE_RA` theo loại xe; `NGUOI_LON_NHAT`, `NGUOI_TRUNG_VI`), giá trị. Dựng lại được từ sự kiện thô còn trong thời hạn.
- **Đoạn hoạt động máy** (`CameraMachineSegment`): dự án, camera, vùng, máy hoặc loại máy, từ – đến, trạng thái (`CHAY`, `DUNG_YEN`, `KHONG_THAY` — vùng trống). Ghép các sự kiện liền nhau cùng trạng thái (khe hở ≤ 5 phút coi là liền).
- **Đối chiếu** (`CameraReconciliation`): dự án, ngày, loại (`XE_KHO`, `NGUOI_CHAM_CONG`, `MAY_CA_MAY`), đối tượng (cổng, khung giờ, máy), số theo camera, số theo hệ thống (kèm danh sách chứng từ nguồn), lệch tuyệt đối và tỷ lệ, vượt ngưỡng hay không, trạng thái (`KHOP`, `CHO_XEM`, `DA_GIAI_THICH`, `BO_QUA`), lý do giải thích (danh mục cấu hình: xe không chở vật tư, xe giao chưa lập phiếu, camera bị che, ngoài vùng camera, người của thầu phụ chưa chấm công, máy làm ngoài vùng, khác + chữ), người xem, thời điểm. Tính lại khi chứng từ nguồn đổi trong 7 ngày (bản ghi `DA_GIAI_THICH` giữ giải thích, đánh dấu "số đã đổi sau khi giải thích").
- **Ảnh tiến độ** không tạo bảng riêng: là `Attachment` của sự kiện `ANH_TIEN_DO`; danh sách theo dự án – camera – ngày đọc qua sự kiện. Khi người lập nhật ký chọn ảnh, hệ thống tạo `Attachment` mới gắn `SiteDiary` trỏ cùng tệp (cùng `sha256`, `storageKey`), giữ nguồn `CAMERA`.

## 4. Quy tắc

### 4.1 Cổng nhận sự kiện (máy phân tích gọi vào)
- Đường dẫn riêng `/api/camera-ingest/*`, **không** dùng mã đăng nhập người dùng. Mỗi yêu cầu có tiêu đề mã máy phân tích, dấu thời gian, chữ ký HMAC-SHA256 của (phương thức + đường dẫn + dấu thời gian + mã băm thân yêu cầu) bằng bí mật của máy; máy chủ so bằng `timingSafeEqual`. Dấu thời gian lệch quá 5 phút → từ chối (chống phát lại); chữ ký trùng trong 10 phút → từ chối.
- `POST events` (lô tối đa 500 sự kiện, thân ≤ 1 MB): kiểm lược đồ từng sự kiện; sự kiện lỗi trả về trong danh sách lỗi, sự kiện đúng vẫn nhận; `eventKey` đã có → trả "đã nhận" (không tạo trùng). `POST snapshots` (ảnh JPEG/PNG ≤ 2 MB, gắn `eventKey`): tính `sha256`, kiểm định dạng thật của tệp, lưu theo cách lưu tệp đang có. `POST heartbeat`. `GET config`: trả danh sách camera của máy đó, thời kỳ, vùng (phiên bản hiện hành), lịch chụp, ngưỡng độ tin cậy — **không** có bất kỳ mật khẩu hay địa chỉ luồng nào.
- Máy phân tích bị `TAM_TAT`/`THU_HOI` → từ chối mọi yêu cầu. Giới hạn tần suất theo máy (mặc định 20 yêu cầu/giây). Mọi lần từ chối ghi nhật ký kỹ thuật (không ghi thân yêu cầu).
- Máy phân tích gửi được khi mất mạng một lúc: máy giữ hàng đợi và gửi bù; máy chủ chấp nhận sự kiện trễ tới 72 giờ (cấu hình), tổng hợp của giờ đó tự tính lại.

### 4.2 Gán dự án, gộp, bỏ qua
- Dự án = thời kỳ camera phủ thời điểm bắt đầu sự kiện. Sự kiện có tâm vật thể trong `VUNG_BO_QUA` (máy phân tích báo) → `BO_QUA`.
- Cảnh báo an toàn dưới độ tin cậy tối thiểu của loại → lưu với `BO_QUA` (để thống kê), không chuyển M23. Cùng camera – vùng – loại trong cửa sổ gộp → gộp vào sự kiện đầu (tăng số lần, giữ ảnh có độ tin cậy cao nhất, tối đa 3 ảnh).
- `NGUOI_NGOAI_GIO`: máy chủ tự xét lại theo giờ làm việc cấu hình và lịch ngày lễ của dự án (máy phân tích có thể gửi `DEM_NGUOI` thường); ngoài giờ có người trong `VUNG_LAM_VIEC` hoặc `VUNG_CAM` → cảnh báo.

### 4.3 Ảnh tiến độ (a)
- Ảnh đúng lịch (±15 phút) gắn nhãn "ảnh tiến độ"; thiếu ảnh của một mốc trong giờ làm việc → không nhắc riêng, tính vào "camera mất tín hiệu" nếu kéo dài.
- Màn hình nhật ký ngày X của dự án có khối "Ảnh camera hôm nay" (gợi ý); người lập chọn ảnh đưa vào nhật ký. **Không tự gắn** vào nhật ký. Ảnh đã vào nhật ký được xác nhận thì khóa chứng cứ theo M22-6.
- Tua nhanh theo tuần: trình chiếu các ảnh cùng camera, cùng mốc giờ (mặc định 11:00) theo thứ tự ngày, hoặc mọi ảnh trong tuần; điều khiển phát, dừng, tốc độ, kéo thanh thời gian; tải ảnh lần lượt (không dựng tệp video). Chọn khoảng ngày tùy ý tới 6 tháng (lấy một ảnh mỗi ngày).

### 4.4 Đối chiếu (b), (c), (d) — chỉ cảnh báo, không sửa số liệu nguồn
- **Xe – kho (b)**: số theo camera = tổng lượt `XE_VAO` ở các vạch cổng của dự án trong ngày, chỉ các loại xe được chọn đưa vào đối chiếu. Số theo hệ thống = số phiếu nhập kho M9 đã ghi sổ của kho thuộc dự án có ngày nhập là ngày đó **cộng** số vé giao/chuyến M16 nhận ở công trường dự án ngày đó (khi M16 có; một chuyến có cả vé và phiếu nhập thì chỉ đếm một lần theo liên kết đã có). Vượt cả hai ngưỡng → `CHO_XEM`, nhắc thủ kho và chỉ huy trưởng. Màn hình ghi rõ: "Xe vào công trường không chỉ là xe chở vật tư; lệch là việc cần kiểm, không phải kết luận."
- **Người – chấm công (c)**: số theo camera = tổng `NGUOI_LON_NHAT` của các `VUNG_LAM_VIEC` trong khung giờ (lấy số lớn nhất trong 15 phút quanh mốc). Số theo hệ thống = số công nhân `CO_MAT` trên các thẻ chấm công đã duyệt của dự án ngày đó, ca bao trùm khung giờ. Chỉ tạo cảnh báo khi **mọi** camera đếm người của dự án có cờ "phủ toàn bộ khu làm việc"; nếu không, chỉ hiện hai số để tham khảo (trạng thái `BO_QUA`, lý do "camera không phủ hết"). Camera đếm cả cán bộ, khách: ngưỡng cấu hình đã tính đến; màn hình ghi chú điều này.
- **Máy – ca máy (d)**: theo từng máy có vùng gắn `machineId` (hoặc vùng gắn loại máy mà ngày đó dự án chỉ có một máy loại đó được điều động — M13-8): giờ chạy theo camera = tổng đoạn `CHAY`; giờ chạy theo hệ thống = tổng giờ chạy trên dòng máy của thẻ chấm công đã duyệt. Vượt ngưỡng → `CHO_XEM`, nhắc chỉ huy trưởng và phòng thiết bị. Máy thuê có ≥ N ngày liền không có đoạn `CHAY` (N lấy cấu hình "nằm không" của M13) → thêm "camera cũng thấy máy nằm không" vào cảnh báo nằm không của M13 (không tạo cảnh báo thứ hai).
- Đối chiếu chạy lúc 21:00 hằng ngày cho ngày đó và chạy lại khi có sự kiện trễ hoặc chứng từ nguồn đổi. Nguồn nào chưa có phân hệ (M13, M16) thì bỏ qua loại đối chiếu đó, màn hình ghi "chưa có số liệu hệ thống".
- Mọi số camera ghi nhãn **"số camera — tham khảo"**; không chỉ số KPI nào (M18) lấy trực tiếp số camera ở bản này.

### 4.5 Cảnh báo an toàn (e)
- Sự kiện `KHONG_MU`, `KHONG_AO_PHAN_QUANG`, `VAO_VUNG_CAM`, `NGUOI_NGOAI_GIO` đạt độ tin cậy, sau gộp → tạo `SafetyObservation` (nguồn `CAMERA`, trạng thái `CHO_XAC_NHAN`, ảnh minh chứng, độ tin cậy, mã sự kiện) theo `docs/56` mục 3.8. Chưa có M23-5 thì giữ ở hàng chờ riêng của M24 và chuyển khi M23 có.
- Người xác nhận (cán bộ an toàn, chỉ huy trưởng): `XAC_NHAN` → chọn tạo tồn tại an toàn (M10, `sourceType = CAMERA`), tạo sự cố suýt xảy ra (M23), hoặc chỉ ghi nhận; `BAO_SAI` → lưu để thống kê. Quan sát chưa xác nhận không vào chỉ số an toàn, không sinh tồn tại.
- `NGUOI_NGOAI_GIO` và `VAO_VUNG_CAM` gửi thông báo ngay (kênh ứng dụng; email/Zalo khi lớp gửi nhắc có) tới người nhận cấu hình; nội dung chỉ có camera, vùng, giờ, ảnh — không có suy đoán danh tính.
- **Thống kê độ chính xác**: theo camera × loại cảnh báo × mô hình: số xác nhận, số báo sai, tỷ lệ báo sai 30 ngày. Tỷ lệ báo sai > 50% với ≥ 20 lượt → nhắc quản trị xem lại vùng, ngưỡng hoặc tắt loại cảnh báo đó cho camera (không tự tắt).

### 4.6 Nhịp và mất tín hiệu
- Không có nhịp quá ngưỡng → máy phân tích `MAT_KET_NOI`, nhắc quản trị (loại nhắc mới `CAMERA`). Camera báo mất tín hiệu hoặc không có sự kiện/ảnh quá ngưỡng trong giờ làm việc → `MAT_TIN_HIEU`, nhắc quản trị và chỉ huy trưởng dự án. Khoảng mất tín hiệu ghi lên đối chiếu của ngày đó ("camera mất tín hiệu từ … đến …") và làm đối chiếu chuyển `BO_QUA` nếu mất > 25% giờ làm việc.

### 4.7 Thời hạn lưu (cấu hình, tiến trình xóa hằng ngày)
Mặc định (368 xác nhận ở mục 10): sự kiện thô 90 ngày; ảnh minh chứng cảnh báo an toàn **chưa xác nhận hoặc báo sai** 30 ngày; ảnh của quan sát đã xác nhận theo thời hạn của bản ghi được tạo (tồn tại, sự cố — theo M8); ảnh tiến độ không gắn nhật ký 12 tháng hoặc đến khi dự án đóng + 3 tháng (cái nào muộn hơn); ảnh đã vào nhật ký theo thời hạn lưu của nhật ký (PL-16); tổng hợp theo giờ và đối chiếu giữ cùng dự án. Ảnh đã khóa chứng cứ không bị xóa bởi tiến trình này. Xóa là xóa tệp và bản ghi `Attachment`, giữ dòng sự kiện đã tổng hợp với cờ "ảnh đã hết hạn lưu".

### 4.8 Che, phạm vi, nhật ký truy cập
- Sự kiện, tổng hợp, đối chiếu, ảnh đi qua lớp lọc phạm vi dự án (theo `projectId` đã gán). Danh mục máy phân tích, camera, vùng: quản trị và người có `CAMERA_CAU_HINH`; người theo dự án chỉ thấy camera của dự án mình.
- Ảnh minh chứng cảnh báo an toàn và ảnh có người: chỉ người có `CAMERA_ANH_XEM` của dự án; mỗi lần mở ảnh minh chứng cảnh báo ghi nhật ký truy cập nhóm `ANH_CAMERA`. Ảnh tiến độ: ai có `NHAT_KY_XEM`/`DU_AN_XEM` của dự án xem được (ảnh toàn cảnh).
- Tài khoản ngoài không xem ảnh camera ở bản này (mặc định tắt, không có công tắc).
- Ảnh camera **không** gửi vào lớp AI ngoài hay trợ lý M22; công cụ của trợ lý chỉ đọc số tổng hợp (đếm xe, đối chiếu) theo quyền người hỏi.

### 4.9 Pháp lý
Mọi quy tắc nạp sẵn ở mức `CANH_BAO`, `CHUA_DOI_CHIEU`. **Không quy tắc nào của M24 ở `CHAN`.**
- **PL-17** (dữ liệu cá nhân) và **PL-44** (đánh giá tác động xử lý dữ liệu cá nhân — đã có trong bảng đề xuất): hình ảnh người lao động trên camera là dữ liệu cá nhân; M24 giảm thiểu (không nhận diện, chỉ đếm, ảnh cắt nhỏ, thời hạn lưu ngắn, nhật ký truy cập); bảng kê dữ liệu cá nhân của M8-3 thêm dòng "ảnh camera". Hồ sơ đánh giá tác động là việc của pháp chế 368, phần mềm chỉ có chỗ gắn tệp và ngày (cấu hình `camera.hoSoDanhGiaTacDong`); chưa có thì màn hình cấu hình hiện cảnh báo vàng, **không** chặn bật camera.
- **PL-18** (AI: phân loại rủi ro từng chức năng, người giám sát, xử lý sai) và **PL-46** (đã có trong bảng đề xuất): sổ đăng ký chức năng AI thêm năm chức năng — đếm xe, đếm người, trạng thái máy, phát hiện thiếu mũ/áo, vào vùng cấm — mỗi chức năng có mô hình, phiên bản, giấy phép, người giám sát, mức rủi ro (pháp chế chọn), tỷ lệ báo sai đo được (mục 4.5).
- **PL-45** (chuyển dữ liệu ra nước ngoài): ảnh và sự kiện chỉ đi từ trụ sở tới máy chủ phần mềm; nếu máy chủ đặt ngoài Việt Nam thì đây là chuyển dữ liệu ra nước ngoài — ghi vào điểm cần xác nhận (mục 10), không tự kết luận.
- **PL-08** (an toàn — người phụ trách, sự cố): cảnh báo camera chỉ là đầu vào cho người phụ trách an toàn; không thay thế kiểm tra hiện trường.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, `CHUA-DOI-CHIEU`):
  - **PL-70** Giám sát bằng camera tại nơi làm việc: thông báo cho người lao động, nội quy lao động hoặc quy chế về giám sát, biển báo khu vực có camera, mục đích và giới hạn sử dụng hình ảnh — căn cứ: Bộ luật Lao động, Luật Bảo vệ dữ liệu cá nhân và văn bản hướng dẫn hiện hành, chưa xác định điều khoản. Phần mềm có chỗ ghi ngày thông báo, tệp quy chế, xác nhận đã có biển báo theo từng dự án; chưa có thì cảnh báo vàng trên cấu hình camera của dự án.

## 5. Quyền
Không thêm vai trò mới. Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `CAMERA_CAU_HINH` | Máy phân tích (tạo, đổi khóa, tạm tắt, thu hồi), camera, thời kỳ dự án, vùng, lịch chụp, ngưỡng, thời hạn lưu, hồ sơ PL-44/PL-70 | Quản trị |
| `CAMERA_XEM` | Xem trạng thái camera, ảnh tiến độ, số đếm, đối chiếu của dự án | Chỉ huy trưởng, Giám đốc dự án, Ban giám đốc, Kỹ thuật hiện trường, Thủ kho, Phòng thiết bị, Cán bộ an toàn |
| `CAMERA_ANH_XEM` | Mở ảnh minh chứng cảnh báo an toàn và ảnh có người (có nhật ký truy cập) | Cán bộ an toàn, Chỉ huy trưởng, Giám đốc dự án, Ban giám đốc |
| `CAMERA_DOI_CHIEU_XU_LY` | Giải thích, bỏ qua dòng đối chiếu | Chỉ huy trưởng; Thủ kho (loại xe – kho); Phòng thiết bị (loại máy) |

Xác nhận hoặc báo sai quan sát an toàn: quyền `SU_CO_XU_LY` của M23 (hoặc chỉ huy trưởng khi M23 chưa có). Máy phân tích không phải người dùng, không có vai trò; quyền của nó chỉ là bốn đường `/api/camera-ingest/*` cho camera của chính nó.

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Camera** — mục menu mới "Camera" (nhóm thi công, cần dự án đang chọn; người có `CAMERA_XEM`). `Tabs`:
   - *Tổng quan*: `KpiRow` (camera đang hoạt động/tổng, mất tín hiệu, cảnh báo chờ xác nhận, đối chiếu chờ xem); bảng camera của dự án (tên, mục đích, trạng thái, lần có tín hiệu gần nhất, ảnh gần nhất thu nhỏ); dải "đếm xe hôm nay theo giờ" (biểu đồ cột SVG).
   - *Ảnh tiến độ*: lưới ảnh theo ngày × camera; bấm ảnh mở lớn; nút "Tua nhanh tuần" mở trình chiếu (phát, dừng, tốc độ 1–10 ảnh/giây, thanh thời gian, chọn mốc giờ, chọn khoảng ngày); nút "Đưa vào nhật ký ngày này" (người có quyền lập nhật ký).
   - *Đối chiếu*: ba thẻ con Xe – Kho, Người – Chấm công, Máy – Ca máy; bảng theo ngày (số camera, số hệ thống, lệch, trạng thái màu); bấm dòng xem chi tiết: biểu đồ theo giờ, danh sách chứng từ nguồn có liên kết, khoảng mất tín hiệu, nút "Giải thích" (chọn lý do + chữ) và "Bỏ qua"; nhãn cố định "số camera — tham khảo".
   - *Cảnh báo an toàn*: hàng chờ xác nhận (ảnh, loại, camera, vùng, giờ, độ tin cậy); ba nút Xác nhận – tạo tồn tại / Xác nhận – ghi suýt xảy ra / Báo sai; khi M23 có thì thẻ này mở thẳng hàng quan sát của M23 lọc nguồn camera.
   - Điện thoại (390px): Tổng quan rút gọn, Cảnh báo an toàn (thẻ ảnh lớn, ba nút ≥ 44px), Ảnh tiến độ (cuộn dọc theo ngày, trình chiếu toàn màn hình).
2. **Quản trị → Camera**: *Máy phân tích* (danh sách, trạng thái nhịp, tải máy, nút tạo/đổi khóa — hộp thoại hiện bí mật một lần với nút chép và câu "đóng hộp thoại này sẽ không xem lại được"); *Camera* (danh sách toàn công ty, lọc dự án, máy phân tích; form camera; thời kỳ dự án); *Vùng* (ảnh mẫu với lớp SVG vẽ đa giác bằng bấm điểm, vạch cổng có mũi tên chiều vào; danh sách vùng và phiên bản); *Lịch chụp*; *Ngưỡng và thời hạn lưu*; *Pháp lý dự án* (hồ sơ đánh giá tác động PL-44, ngày thông báo người lao động, tệp quy chế, đã có biển báo — PL-70; cảnh báo vàng khi thiếu); *Độ chính xác* (bảng tỷ lệ báo sai theo camera × loại × mô hình).
3. Nhật ký (M2): khối "Ảnh camera hôm nay" trên màn hình lập nhật ký web (điện thoại: nút "Ảnh camera" mở danh sách chọn).
4. Trung tâm nhắc hạn thêm loại "Camera" (`CAMERA`: máy phân tích mất kết nối, camera mất tín hiệu, đối chiếu chờ xem quá 3 ngày, tỷ lệ báo sai cao).

## 7. Kiểm thử bắt buộc
1. Cổng nhận: chữ ký sai, dấu thời gian lệch quá 5 phút, chữ ký dùng lại, máy phân tích tạm tắt hoặc thu hồi đều bị từ chối; khóa API chỉ lưu dạng băm, bí mật trả đúng một lần.
2. Gửi lại cùng `eventKey` không tạo trùng; lô có sự kiện sai lược đồ vẫn nhận các sự kiện đúng và trả danh sách lỗi; ảnh giả định dạng (đuôi .jpg nhưng không phải ảnh) bị từ chối; sự kiện trễ trong 72 giờ được nhận và tổng hợp giờ đó tính lại.
3. `GET config` không chứa mật khẩu, tài khoản, địa chỉ luồng hay IP; chỉ trả camera của chính máy gọi.
4. Gán dự án theo thời kỳ: camera chuyển dự án giữa ngày, sự kiện trước và sau mốc vào đúng dự án; sự kiện ngoài mọi thời kỳ bị `BO_QUA`; hai thời kỳ chồng nhau bị từ chối.
5. Gộp và ngưỡng: hai cảnh báo cùng camera – vùng – loại trong 10 phút gộp làm một (tối đa 3 ảnh); dưới độ tin cậy tối thiểu không tạo quan sát; sự kiện trong vùng bỏ qua không tính.
6. Ảnh tiến độ (a): ảnh theo lịch hiện ở khối gợi ý của nhật ký đúng ngày, đúng dự án; không tự gắn vào nhật ký; chọn đưa vào nhật ký tạo tệp đính kèm cùng mã băm, nguồn `CAMERA`; trình chiếu tuần lấy đúng ảnh theo mốc giờ (giao diện).
7. Đối chiếu xe – kho (b): số camera chỉ tính loại xe được chọn; số hệ thống cộng phiếu nhập ghi sổ và vé/chuyến M16 không đếm trùng chuyến có cả hai; vượt cả hai ngưỡng mới `CHO_XEM`; lệch chỉ một ngưỡng thì `KHOP`; không sửa phiếu kho nào.
8. Đối chiếu người (c): dự án có camera không phủ toàn bộ thì chỉ hiện số tham khảo, không cảnh báo; phủ toàn bộ và vượt ngưỡng thì `CHO_XEM`; số hệ thống chỉ lấy thẻ đã duyệt.
9. Đối chiếu máy (d): giờ chạy camera ghép đoạn đúng (khe ≤ 5 phút); vượt ngưỡng thì `CHO_XEM`; máy thuê nằm không thêm ghi chú vào cảnh báo M13, không tạo cảnh báo thứ hai; nguồn chưa có (M13 chưa làm) thì đối chiếu ghi "chưa có số liệu hệ thống".
10. Cảnh báo an toàn (e): quan sát `CHO_XAC_NHAN` không vào chỉ số an toàn, không sinh tồn tại; xác nhận mới sinh tồn tại có `sourceType = CAMERA`; báo sai được đếm vào tỷ lệ; người ngoài giờ xét theo giờ làm việc và ngày lễ của máy chủ; thông báo ngay không chứa suy đoán danh tính.
11. Không nhận diện khuôn mặt: lược đồ sự kiện không có trường danh tính, mã người, đặc trưng khuôn mặt; máy chủ từ chối sự kiện có trường lạ ngoài lược đồ.
12. Quyền và phạm vi: người dự án khác không thấy sự kiện, ảnh, đối chiếu; người thiếu `CAMERA_ANH_XEM` không mở được ảnh minh chứng cảnh báo; mỗi lần mở có nhật ký truy cập; tài khoản ngoài không xem được ảnh camera; trợ lý M22 không có công cụ đọc ảnh camera.
13. Thời hạn lưu: tiến trình xóa ảnh cảnh báo chưa xác nhận sau 30 ngày (theo cấu hình), không xóa ảnh đã khóa chứng cứ hay ảnh đã vào nhật ký; sự kiện đã tổng hợp còn lại với cờ "ảnh đã hết hạn lưu".
14. Nhịp: không có nhịp quá ngưỡng → máy `MAT_KET_NOI` và có nhắc `CAMERA`; camera mất tín hiệu > 25% giờ làm việc làm đối chiếu ngày đó `BO_QUA` với lý do.
15. Bộ giả lập: chạy kịch bản mẫu trong `data/gia-lap/` sinh đủ mười loại sự kiện có ký đúng, chạy lại cùng kịch bản không tạo trùng; mọi bài kiểm thử trên dùng bộ giả lập, không cần camera thật.

## 8. Gói máy phân tích (gói riêng — không xếp việc cho luồng A ở bản này)
Phần mềm chỉ phụ thuộc **hợp đồng API** (mục 4.1, tài liệu OpenAPI sinh từ mã trong việc M24-2). Gói máy phân tích là dự án riêng, làm sau khi có thiết bị thử và 368 xác nhận mục 10; ghi lại để chuẩn bị mua sắm:
- **Thành phần** (theo `docs/32`, đều MIT/Apache, kiểm lại giấy phép trước khi dùng): chuyển tiếp luồng go2rtc hoặc MediaMTX (giảm số kết nối vào đầu ghi); lấy sự kiện có sẵn của đầu ghi/camera qua ISAPI (vượt vạch, vào vùng, đếm người) — dùng trước vì không cần card đồ họa; chụp ảnh theo lịch qua ISAPI hoặc cắt từ luồng; tự phân tích luồng phụ độ phân giải thấp (640 px, 2–5 khung hình/giây) bằng mô hình RF-DETR, D-FINE hoặc RT-DETR (Apache-2.0, kiểm lại từng cỡ) và Roboflow Supervision (đếm vùng, qua vạch, theo vết) hoặc khung Frigate (MIT; không dùng tên, biểu trưng); mô hình mũ, áo phản quang tự huấn luyện lại từ bộ dữ liệu CC BY 4.0 (ghi nguồn) và ảnh công trường của 368; hàng đợi gửi bù khi mất mạng; tự ký HMAC; tự cập nhật cấu hình qua `GET config` mỗi 5 phút.
- **Không** có trong gói: nhận diện khuôn mặt, lưu video lâu dài (chỉ đệm tối đa vài phút trong bộ nhớ để cắt ảnh), Ultralytics YOLO hay mô hình xuất từ nó.
- **Cấu hình máy tối thiểu** (ước lượng, phải đo thử trên đầu ghi thật của 368):
  - *Mức 1 — chỉ sự kiện ISAPI và ảnh chụp theo giờ* (ảnh tiến độ, đếm xe/người nếu camera tự làm): máy tính nhỏ 4 nhân, RAM 8 GB, SSD 256 GB, mạng dây 1 Gbps cùng mạng với đầu ghi, Ubuntu Server LTS, Docker; không cần card đồ họa.
  - *Mức 2 — tự phân tích tới khoảng 16 luồng phụ* (mũ, áo, máy hoạt động, đếm khi camera không tự làm): CPU 8 nhân, RAM 32 GB, card đồ họa NVIDIA ≥ 8 GB bộ nhớ (hỗ trợ CUDA), SSD 1 TB (đệm ảnh và hàng đợi), mạng dây 1 Gbps; thêm luồng thì thêm card hoặc máy thứ hai (mỗi máy một khóa API riêng).
  - Cả hai mức: bộ lưu điện, đặt trong phòng máy trụ sở, chỉ mở chiều đi ra tới địa chỉ máy chủ phần mềm qua HTTPS 443, mật khẩu đầu ghi lưu trong tệp cấu hình chỉ người quản trị đọc được trên máy đó, không đưa vào kho mã.
- Băng thông: luồng camera từ công trường về trụ sở đã có sẵn (đầu ghi tại trụ sở); chiều từ máy phân tích lên máy chủ phần mềm chỉ có sự kiện và ảnh — ước lượng dưới 1 GB/ngày cho 50 camera với lịch chụp mặc định.

## 9. Chia việc
M24-1 camera — nền: dữ liệu máy phân tích (khóa API băm, bí mật hiện một lần, đổi khóa, tạm tắt, thu hồi), camera, thời kỳ dự án (không chồng), vùng có phiên bản, lịch chụp, cấu hình `camera`, bốn quyền mới, loại nhắc `CAMERA` (khung), dữ liệu và API quản trị · M24-2 cổng nhận sự kiện: `/api/camera-ingest/*` (ký HMAC, chống phát lại, giới hạn tần suất, lô, lược đồ chặt không trường lạ, `eventKey` duy nhất, ảnh minh chứng `captureSource = CAMERA` kiểm định dạng thật, nhận trễ 72 giờ, `GET config` không bí mật), nhịp và mất tín hiệu, tiến trình thời hạn lưu, tài liệu OpenAPI, **bộ giả lập phát sự kiện** đọc kịch bản trong `data/gia-lap/` · M24-3 tổng hợp: gán dự án theo thời kỳ, vùng bỏ qua, gộp cảnh báo, đếm theo giờ, đoạn hoạt động máy, dựng lại từ sự kiện thô, ảnh tiến độ và gợi ý vào nhật ký (tạo tệp đính kèm cùng mã băm khi người lập chọn) · M24-4 đối chiếu: xe – kho (M9 ghi sổ, M16 khi có, không đếm trùng), người – chấm công (chỉ khi camera phủ toàn bộ), máy – ca máy (ghép đoạn, nối cảnh báo nằm không của M13), ngưỡng kép, giải thích, tính lại khi nguồn đổi, chạy 21:00, nguồn chưa có thì bỏ qua · M24-5 cảnh báo an toàn: chuyển `SafetyObservation` M23 (hàng chờ riêng khi M23-5 chưa có), xác nhận – báo sai, thông báo ngay ngoài giờ và vùng cấm, thống kê độ chính xác, sổ đăng ký chức năng AI và bảng kê dữ liệu cá nhân (M8-3), quy tắc PL-70 nạp sẵn, hồ sơ PL-44/PL-70 theo dự án, nhật ký truy cập ảnh · M24-6 màn hình Camera (1): mục menu Camera, thẻ Tổng quan, Ảnh tiến độ có trình chiếu tuần, khối "Ảnh camera hôm nay" trong nhật ký; điện thoại 390px · M24-7 màn hình Camera (2): thẻ Đối chiếu (ba thẻ con, chi tiết, giải thích), thẻ Cảnh báo an toàn (web và điện thoại), loại Camera trong trung tâm nhắc hạn · M24-8 màn hình Quản trị → Camera: máy phân tích (bí mật hiện một lần), camera và thời kỳ, vẽ vùng SVG trên ảnh mẫu, lịch chụp, ngưỡng và thời hạn lưu, pháp lý dự án, độ chính xác; dữ liệu giả lập M24 (camera, vùng, kịch bản sự kiện một tuần). Thứ tự: M24-1 → M24-2 → M24-3 → M24-4, M24-5; M24-4 phần chấm công và ca máy cần M13-2, M13-4, phần chuyến cần M16-2 (chưa có thì bỏ qua); M24-5 nối M23 cần M23-5; màn hình sau phần dữ liệu tương ứng.

## 10. Điểm cần 368 xác nhận
1. **Thiết bị**: mã đầu ghi Hikvision, số kênh, số camera mỗi công trường, đời camera (có tự đếm người, vượt vạch không); luồng từ công trường về trụ sở là luồng chính hay luồng phụ; băng thông hiện có.
2. Máy phân tích: 368 có sẵn máy chủ tại trụ sở không (dùng chung với máy OCR của M22 được không) hay mua mới; bắt đầu từ mức 1 (không card đồ họa) rồi mới lên mức 2 có được không (đề xuất: có).
3. Camera nào nhìn cổng, nhìn khu làm việc, nhìn chỗ máy đứng; có camera nào **phủ toàn bộ** khu làm việc để đối chiếu người không (nếu không, phần (c) chỉ để tham khảo).
4. Giờ chụp ảnh tiến độ (mặc định 7:00, 11:00, 16:00); ai được chọn ảnh vào nhật ký.
5. Loại xe đưa vào đối chiếu kho (mặc định xe tải – xe ben và xe bồn); ngưỡng lệch xe, người, giờ máy.
6. Giờ làm việc để xét "người ngoài giờ"; ai nhận thông báo ngay (mặc định chỉ huy trưởng, người phụ trách an toàn); có bảo vệ trực đêm cần nhận không.
7. **Thời hạn lưu**: sự kiện thô 90 ngày, ảnh cảnh báo chưa xác nhận 30 ngày, ảnh tiến độ 12 tháng — có phù hợp không.
8. **Pháp chế**: thông báo cho người lao động về camera và phân tích hình ảnh, nội quy hoặc quy chế giám sát, biển báo (PL-70); hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (PL-44); mức rủi ro từng chức năng AI (PL-18).
9. Máy chủ phần mềm đặt ở đâu (trong nước hay nước ngoài) — nếu ngoài nước thì ảnh camera là dữ liệu chuyển ra nước ngoài (PL-45).
10. Tư vấn giám sát, chủ đầu tư có cần xem ảnh tiến độ camera không (bản này: không).

## 11. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/55` M22: `Attachment.captureSource` thêm giá trị `CAMERA` — làm trong M24-2; trợ lý M22 có công cụ chỉ đọc số đếm và đối chiếu camera theo quyền, không có công cụ đọc ảnh camera — M24-5.
- `docs/56` M23: `SafetyObservation` nhận nguồn `CAMERA` với danh mục loại của M24 (`KHONG_MU`, `KHONG_AO_PHAN_QUANG`, `VAO_VUNG_CAM`, `NGUOI_NGOAI_GIO`); `SiteIssue.sourceType = CAMERA` đã dự kiến — M24-5.
- `docs/41` M2: khối "Ảnh camera hôm nay" trên màn hình lập nhật ký (gợi ý, người lập chọn) — M24-3, M24-6; không đổi luật của nhật ký.
- `docs/49` M13: cảnh báo máy thuê nằm không thêm ghi chú "camera cũng thấy máy nằm không" khi có — M24-4; không đổi cách tính của M13.
- `docs/46` M8: sổ đăng ký chức năng AI thêm năm chức năng camera; bảng kê dữ liệu cá nhân thêm "ảnh camera"; nhật ký truy cập thêm nhóm `ANH_CAMERA` — M24-5. M7: thêm loại nhắc `CAMERA` vào `REMINDER_KINDS` — M24-1.
- `docs/45` M9, `docs/51` M16: chỉ đọc, không đổi (đối chiếu dùng phiếu nhập đã ghi sổ và vé/chuyến đã nhận).
- `docs/32`: bảng thư viện camera đủ dùng; khi làm gói máy phân tích phải kiểm lại giấy phép từng cỡ mô hình và bộ dữ liệu, ghi kết quả vào `docs/32`.
- `docs/10`: thêm đề xuất PL-70 (đã thêm trong việc DS-10).
