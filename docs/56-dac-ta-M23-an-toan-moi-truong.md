# Đặc tả M23 — An toàn lao động và vệ sinh môi trường công trường

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-9). Nguồn: yêu cầu DS-9 (họp an toàn đầu ca có điểm danh, phân tích rủi ro trước khi làm việc nguy hiểm, kiểm tra an toàn định kỳ theo danh mục cấu hình, ghi nhận sự cố và suýt xảy ra, huấn luyện và thẻ an toàn của công nhân, nhắc hạn kiểm định thiết bị); bổ sung 27/11 sau khi học chức năng phần mềm cầu đường của Mỹ và Trung Quốc (họp đầu ca ký trên điện thoại, giấy phép làm việc có hạn giờ, báo suýt xảy ra nhanh từ hiện trường, thẻ an toàn có mã QR). Chỉ học chức năng, không chép giao diện hay câu chữ. **Mọi yêu cầu pháp lý về an toàn lao động, vệ sinh môi trường trong đặc tả này đều `CHUA-DOI-CHIEU`**: chưa có văn bản gốc trong `docs/van-ban-goc/` (Issue xin văn bản gốc tạo cùng việc này). Phần mềm không tự đặt nhóm đối tượng huấn luyện, thời lượng, chu kỳ, danh mục công việc nghiêm ngặt, mẫu biên bản hay thời hạn khai báo theo trí nhớ: các tham số đó để trống, pháp chế hoặc 368 nhập.

**Dùng lại, không làm lại**: `KeyPersonnel` vai trò `PHU_TRACH_AN_TOAN` (người phụ trách an toàn của dự án, PL-08, M1); `StopWorkOrder` (lệnh dừng thi công, PL-08, M2); `SiteDiaryIncident` loại `AN_TOAN` (sự việc trong nhật ký, M2); `SiteIssue` loại `AN_TOAN`, `MOI_TRUONG` (tồn tại hiện trường, ảnh sau sửa, trả lại, đóng — M10); `Equipment`, `EquipmentInspection` và nhắc hạn `KIEM_DINH` (PL-11, M7; máy thi công gắn kiểm định qua M13-4); `Crew`, `Worker`, `Timesheet`, `ResourceAssignment`, `Machine` (M13, `docs/49`); `TrainingCourse`, `TrainingSession`, `TrainingAttendance`, `EmployeeCertificate` (M19, `docs/52` mục 3.6–3.7); `WorkTask` và `WorkTaskLink` (giao việc M20, `docs/53`); ảnh có dấu trên `Attachment` (M22-6, `docs/55` mục 3.3); hàng đợi lưu khi mất mạng của nhật ký (`app/web/src/diary/queue.ts`, `cache.ts`); trung tâm nhắc hạn và lớp gửi nhắc (`app/server/src/reminders`, `REMINDER_KINDS`); bộ quy tắc pháp lý (`LegalRule`, `LegalCheckResult`, chỉ `CANH_BAO`); lớp lọc phạm vi dự án, cách che trường, nhật ký truy cập M8-2; luồng duyệt chung M14 khi có; bộ thành phần `app/web/src/components/ui`.

## 1. Mục tiêu
- Mỗi sáng tổ trưởng hoặc cán bộ an toàn mở **họp an toàn đầu ca** trên điện thoại: chọn chủ đề, nhắc rủi ro của việc hôm nay, **điểm danh** công nhân (danh sách điền sẵn từ chấm công, điều động), người dự ký trên máy hoặc chụp danh sách giấy. Làm được khi mất mạng. Cuối ngày phần mềm chỉ ra ai có mặt ở thẻ chấm công mà chưa dự họp.
- Trước **việc nguy hiểm** (làm trên cao, đào hố sâu, cẩu lắp, hàn cắt, không gian hạn chế, gần đường dây điện, trên/dưới nước, trên đường đang khai thác — danh mục cấu hình) phải có **phân tích rủi ro công việc** được duyệt và **giấy phép làm việc** có hạn giờ; khi cấp, phần mềm kiểm người làm đã huấn luyện chưa, thẻ an toàn còn hạn không, thiết bị còn kiểm định không, hạng mục có đang bị lệnh dừng không — và **cảnh báo**, người cấp quyết.
- **Kiểm tra an toàn và vệ sinh môi trường định kỳ** theo danh mục 368 tự cấu hình; mục không đạt tự thành tồn tại hiện trường có hạn sửa và ảnh sau sửa (dùng lại M10).
- **Báo sự cố, tai nạn, suýt xảy ra** trong một phút từ hiện trường (có ảnh có dấu); người phụ trách an toàn phân loại, điều tra nguyên nhân, giao hành động khắc phục, đóng. Việc nghiêm trọng báo ngay lãnh đạo; có thể lập lệnh dừng thi công từ sự cố.
- Hồ sơ **huấn luyện và thẻ an toàn** của từng công nhân (cả công nhân thầu phụ), thẻ in có mã QR để kiểm nhanh ở cổng hoặc khi cấp giấy phép.
- Bảng **chỉ số an toàn** của dự án và công ty (giờ công, số ngày không tai nạn mất ngày công, sự cố theo loại, tỷ lệ họp, tỷ lệ kiểm tra đúng hạn, tồn tại an toàn quá hạn) làm nguồn cho KPI M18 và trung tâm điều hành M22.

## 2. Phạm vi
- Có: hồ sơ an toàn dự án (người phụ trách, tài liệu an toàn có phiên bản, nội quy, phương án ứng cứu); họp an toàn đầu ca có điểm danh; thư viện chủ đề họp, mối nguy, biện pháp; phân tích rủi ro công việc (JSA) có ma trận rủi ro cấu hình và mẫu dùng lại; giấy phép làm việc nguy hiểm có luồng cấp – tạm dừng – đóng; mẫu danh mục kiểm tra có phiên bản, kế hoạch kiểm tra theo tần suất, phiếu kiểm tra trên điện thoại, sinh tồn tại; sự cố, tai nạn, suýt xảy ra, điều tra, hành động khắc phục; yêu cầu huấn luyện theo nhóm đối tượng – nghề – loại việc, phổ biến nội quy khi vào công trường, thẻ an toàn có QR; ghi chất thải và kết quả quan trắc môi trường (số liệu nhập); chỉ số an toàn; nhắc hạn loại `AN_TOAN`.
- Không có ở bản này: khai báo trực tuyến với cơ quan nhà nước; mẫu biên bản điều tra tai nạn, báo cáo định kỳ công tác an toàn theo mẫu nhà nước (chỉ có chỗ cắm mẫu in và bảng số liệu theo bố cục riêng của phần mềm, nội dung mẫu `CHUA-DOI-CHIEU`); chế độ bồi thường, trợ cấp, bảo hiểm tai nạn lao động (thuộc nhân sự, kế toán); khám sức khỏe định kỳ, hồ sơ bệnh nghề nghiệp (dữ liệu sức khỏe — không làm ở bản này, xem mục 9); cấp phát phương tiện bảo vệ cá nhân theo người (để đợt sau; hiện có thể xuất kho M9 cho tổ đội); quản lý vật liệu nổ (nếu có nổ mìn, phần mềm chỉ ghi giấy phép và đơn vị thi công nổ mìn như một loại việc nguy hiểm); phân tích camera (DS-10 — M23 chỉ có chỗ nhận "quan sát" từ nguồn ngoài, mục 3.8); nhận diện khuôn mặt (không làm).

## 3. Dữ liệu
Tên gợi ý; tiền `BigInt` đồng (M23 hầu như không có tiền), tỷ lệ phần vạn. Mọi bảng thuộc dự án có `projectId` để đi qua lớp lọc phạm vi dự án. Số hiệu theo dự án dạng `XX-0001` như tồn tại hiện trường (`seq`, `number`, duy nhất theo dự án).

### 3.1 Hồ sơ an toàn dự án
- **Người phụ trách an toàn**: dùng `KeyPersonnel` vai trò `PHU_TRACH_AN_TOAN` đã có; thêm cột tùy chọn `userId` (tài khoản của người đó, để nhận nhắc và duyệt). Một dự án có thể có nhiều người (theo ca, theo mũi thi công) — mỗi người một dòng, có `fromDate`, `toDate` tùy chọn.
- **Tài liệu an toàn** (`SafetyDocument`, số `ATD-0001`): dự án, loại (cấu hình; ví dụ mặc định để chạy thử: kế hoạch an toàn tổng thể, biện pháp an toàn cho công việc đặc thù, nội quy công trường, phương án ứng cứu khẩn cấp, phương án phòng cháy, kế hoạch bảo vệ môi trường, sơ đồ mặt bằng an toàn — **danh sách loại và việc loại nào bắt buộc là `CHUA-DOI-CHIEU`**, 368 sửa), tên, phiên bản (sửa = phiên bản mới, giữ bản cũ), trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `HET_HIEU_LUC`), người lập, người duyệt nội bộ, ngày duyệt, bên ngoài đã chấp thuận (tư vấn giám sát, chủ đầu tư — ghi nhận kèm tệp như cách ghi chữ ký bên ngoài của M3), hạng mục áp dụng (WBS, tùy chọn), tệp (`Attachment`).
- **Cấu hình** `AppSetting` khóa `anToan` (mặc định ghi trong ngoặc): bật họp đầu ca (có), cảnh báo người có mặt chưa dự họp (có), thời lượng họp tối thiểu để tính "đã họp" (0 = không xét), cách xác nhận người dự mặc định (`DANH_DAU`), ma trận rủi ro (5 × 5; nhãn khả năng và hậu quả; ngưỡng mức thấp/trung bình/cao/rất cao theo tích điểm: 1–4, 5–9, 10–16, 17–25), mức rủi ro còn lại cần duyệt cấp cao hơn (từ "cao"), thời hạn tối đa một giấy phép (12 giờ), giấy phép cần phân tích rủi ro đã duyệt (có), hạn sửa tồn tại sinh từ kiểm tra theo mức độ (nhẹ 7 ngày, trung bình 3 ngày, nghiêm trọng 1 ngày), mức sự cố báo ngay lãnh đạo (`NGHIEM_TRONG` trở lên và mọi `TAI_NAN_LAO_DONG`), cho phép báo suýt xảy ra không hiện tên với người xem thường (có), hệ số của tỷ lệ tần suất nội bộ (1.000.000 giờ), số ngày báo trước thẻ an toàn hết hạn (30), danh mục nghề (dùng lại của `chamCong`) gắn cờ "nghề cần thẻ an toàn" (trống, 368 đánh dấu).

### 3.2 Họp an toàn đầu ca
- **Thư viện chủ đề** (`SafetyTopic`, cấu hình toàn công ty): mã, tiêu đề, nội dung nhắc (vài dòng, 368 viết; bộ ví dụ tự soạn để chạy thử trong `data/gia-lap/`), mối nguy liên quan, loại việc nguy hiểm liên quan, tệp minh họa.
- **Buổi họp** (`SafetyBriefing`, số `HAT-0001`): dự án, ngày, ca (`DiaryShift`), khu vực hoặc hạng mục (WBS, tùy chọn), tổ đội (một hay nhiều `Crew`), người chủ trì (người dùng), giờ bắt đầu, thời lượng (phút), chủ đề (danh sách `SafetyTopic`) và nội dung thêm, phân tích rủi ro và giấy phép liên quan (tùy chọn, để nhắc biện pháp của việc hôm nay), thời tiết (chữ, tùy chọn), ghi chú, khóa đồng bộ `syncKey` (duy nhất, chống ghi trùng khi gửi lại — như `SiteDiary`, `Timesheet`), trạng thái (`NHAP`, `DA_GHI`). Ảnh buổi họp là `Attachment` có dấu (M22-6). Buổi đã ghi không sửa đè; **đính chính** tạo bản mới trỏ về bản cũ (`correctsBriefingId`, lý do).
- **Người dự** (`SafetyBriefingAttendee`): buổi họp; đúng một trong: công nhân (`workerId`), nhân viên (`employeeId`, khi M19 có), người dùng (`userId`), khách (họ tên + đơn vị, **không** ghi số giấy tờ); cách xác nhận (`DANH_DAU` — người chủ trì đánh dấu, `KY_TREN_MAY` — người dự ký bằng ngón tay trên điện thoại, lưu ảnh chữ ký là `Attachment`, `ANH_DANH_SACH` — chụp danh sách ký giấy, gắn cả buổi); có mặt hay về sớm (ghi chú).
- Điền sẵn danh sách: công nhân của các tổ đã chọn đang được điều động về dự án ngày đó (M13-8); nếu đã có thẻ chấm công cùng ngày, ca thì lấy người `CO_MAT` của thẻ. Chưa có M13 thì chọn tay từ danh sách người dùng và khách.

### 3.3 Phân tích rủi ro công việc và giấy phép làm việc
- **Loại việc nguy hiểm** (`HazardousWorkType`, cấu hình): mã, tên, cần phân tích rủi ro (có/không), cần giấy phép (có/không), vai trò được cấp giấy phép (mặc định cán bộ an toàn, chỉ huy trưởng), thời hạn tối đa (giờ; trống = theo `anToan`), mẫu danh mục kiểm trước khi làm (`ChecklistTemplate`, mục 3.4), loại chứng chỉ hoặc khóa huấn luyện người làm phải có (danh sách loại chứng chỉ M19), có cần thiết bị còn kiểm định không (mặc định có), có thuộc danh mục công việc có yêu cầu nghiêm ngặt về an toàn theo luật không (cờ do pháp chế đặt, gắn đề xuất PL-68; phần mềm không tự suy). Bộ ví dụ để chạy thử: làm việc trên cao, đào hố móng – hố sâu, cẩu lắp, hàn – cắt bằng lửa, không gian hạn chế, gần đường dây điện, thi công trên hoặc dưới nước, thi công trên đường đang khai thác, căng kéo cáp dự ứng lực, nổ mìn (chỉ ghi nhận). Danh sách thật do 368 xác nhận.
- **Thư viện mối nguy** (`Hazard`, cấu hình): mã, tên, nhóm (ngã cao, vật rơi, sụt lở, điện, máy móc, giao thông, cháy nổ, đuối nước, hóa chất, bụi – ồn, khác), biện pháp gợi ý (danh sách dòng chữ).
- **Phân tích rủi ro công việc** (`JobHazardAnalysis`, số `PTR-0001`): dự án, loại việc nguy hiểm, hạng mục (WBS), mô tả công việc, từ ngày – đến ngày áp dụng, tổ đội hoặc thầu phụ thực hiện, người lập, người duyệt, trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `TRA_LAI`, `HET_HIEU_LUC`), phiên bản (sửa bản đã duyệt = phiên bản mới cần duyệt lại), lập từ mẫu (`templateId` — một phân tích được đánh dấu "mẫu" ở cấp công ty, chép sang khi lập).
- **Bước công việc** (`JhaStep`): phân tích, thứ tự, bước, mối nguy (danh sách `Hazard` + chữ), khả năng và hậu quả trước biện pháp (điểm theo ma trận `anToan`), biện pháp kiểm soát, khả năng và hậu quả sau biện pháp, người chịu trách nhiệm. Mức rủi ro = tích điểm, nhãn theo ngưỡng cấu hình (ma trận là **công cụ nội bộ**, không phải quy định).
- **Giấy phép làm việc** (`WorkPermit`, số `GP-0001`): dự án, loại việc nguy hiểm, phân tích rủi ro (bắt buộc khi loại cần), vị trí, hạng mục (WBS), hiệu lực từ – đến (không quá thời hạn tối đa), tổ đội hoặc thầu phụ, người làm (danh sách `Worker`/nhân viên), người giám sát tại chỗ, thiết bị và máy dùng (`Equipment`, `Machine`), kết quả danh mục kiểm trước khi làm (mỗi mục đạt/không đạt/không áp dụng, ảnh), người đề nghị, người cấp, trạng thái (`NHAP`, `CHO_CAP`, `DA_CAP`, `TAM_DUNG`, `DONG`, `HET_HAN`, `TU_CHOI`, `HUY`), lý do tạm dừng, kết thúc (người đóng, giờ đóng, xác nhận "hiện trường đã an toàn, đã thu dọn", ảnh), kết quả kiểm khi cấp (bản chụp các cảnh báo tại thời điểm cấp, mục 4.3), gia hạn (một bản ghi `WorkPermitExtension`: đến giờ mới, lý do, người duyệt — không sửa đè giờ gốc).

### 3.4 Kiểm tra an toàn và vệ sinh môi trường
- **Mẫu danh mục kiểm tra** (`ChecklistTemplate`, cấu hình, có phiên bản): mã, tên, nhóm (`AN_TOAN`, `VE_SINH_MOI_TRUONG`, `PCCC`, `THIET_BI`, `DIEN`, `GIAN_GIAO`, `TRUOC_KHI_LAM` — dùng cho giấy phép), tần suất gợi ý (`HANG_NGAY`, `HANG_TUAN`, `HANG_THANG`, `DOT_XUAT`), áp cho (mọi dự án / danh sách dự án / một loại máy — cho kiểm tra máy trước ca), trạng thái (`NHAP`, `HIEU_LUC`, `NGUNG`). Sửa mẫu đang hiệu lực = phiên bản mới; phiếu cũ giữ phiên bản đã dùng.
- **Mục kiểm tra** (`ChecklistItem`): mẫu, thứ tự, nhóm con, nội dung, mức độ khi không đạt (`NHE`, `TRUNG_BINH`, `NGHIEM_TRONG` — dùng lại `SiteIssueSeverity`), bắt buộc ảnh khi không đạt (mặc định có), mã yêu cầu pháp lý tham chiếu (tùy chọn, chỉ để tra ngược). Bộ mẫu ví dụ tự soạn để chạy thử (an toàn chung hằng tuần, vệ sinh môi trường hằng tuần, kiểm tra cẩu trước ca); nội dung thật 368 nhập.
- **Kế hoạch kiểm tra** (`InspectionSchedule`): dự án, mẫu, tần suất, ngày bắt đầu, người được giao (người dùng hoặc vai trò), trạng thái. Tiến trình hằng ngày sinh "lượt kiểm tra đến hạn"; quá hạn chưa có phiếu → nhắc `AN_TOAN`.
- **Phiếu kiểm tra** (`SafetyInspection`, số `KT-0001`): dự án, mẫu và phiên bản, lượt kế hoạch (tùy chọn), ngày giờ, người kiểm tra, người cùng kiểm tra (chữ hoặc người dùng; tư vấn giám sát có thể cùng kiểm tra), khu vực, hạng mục, máy hoặc thiết bị (khi nhóm `THIET_BI`), kết quả từng mục (`SafetyInspectionResult`: mục, `DAT`/`KHONG_DAT`/`KHONG_AP_DUNG`, ghi chú, ảnh có dấu), tỷ lệ đạt (mục 4.4), khóa đồng bộ, trạng thái (`NHAP`, `DA_GUI`). Phiếu đã gửi không sửa; ghi bổ sung bằng phiếu mới.
- **Chất thải** (`WasteRecord`): dự án, ngày, loại (cấu hình: chất thải rắn thông thường, đất đá thải, chất thải nguy hại như dầu nhớt thải – giẻ dầu, nước thải; danh sách thật `CHUA-DOI-CHIEU`), khối lượng và đơn vị, nơi đổ hoặc đơn vị thu gom (`Partner`, tùy chọn), số chứng từ, tệp. Chỉ ghi nhận số liệu; phần mềm không tự kết luận đúng sai.
- **Quan trắc môi trường** (`EnvironmentalMeasurement`): dự án, ngày, vị trí, thông số (cấu hình: bụi, tiếng ồn, độ rung, chất lượng nước…), giá trị, đơn vị, ngưỡng so sánh (nhập tay từ hồ sơ môi trường của dự án, trống = không so), đơn vị đo (`Partner`, tùy chọn), tệp kết quả. Vượt ngưỡng đã nhập thì cảnh báo và gợi ý mở sự cố môi trường.

### 3.5 Sự cố, tai nạn, suýt xảy ra
- **Sự cố** (`SafetyEvent`, số `SC-0001`): dự án, loại (`SUYT_XAY_RA`, `SO_CUU`, `TAI_NAN_LAO_DONG`, `SU_CO_THIET_BI`, `SU_CO_MOI_TRUONG`, `CHAY_NO`, `SU_CO_CONG_TRINH`, `GIAO_THONG_KHU_VUC_THI_CONG`, `KHAC`), mức độ nội bộ (`NHE`, `TRUNG_BINH`, `NGHIEM_TRONG`, `RAT_NGHIEM_TRONG` — cấu hình nhãn), **phân loại theo quy định** (danh mục để trống, pháp chế nhập; người phụ trách an toàn chọn khi tiếp nhận — phần mềm không tự phân loại tai nạn nặng, chết người hay sự cố công trình cấp nào; PL-36, đề xuất PL-69), thời điểm xảy ra, thời điểm báo, vị trí, tọa độ (tùy chọn), hạng mục, tổ đội hoặc thầu phụ, mô tả ngắn (người báo), máy hoặc thiết bị liên quan, giấy phép và phân tích rủi ro liên quan, người báo, cờ "ẩn tên người báo" (chỉ cán bộ an toàn và người có `SU_CO_XU_LY` thấy tên), khóa đồng bộ, trạng thái (`MOI`, `DA_TIEP_NHAN`, `DANG_DIEU_TRA`, `CHO_DUYET_KET_LUAN`, `DONG`, `HUY`), lý do hủy. Ảnh là `Attachment` có dấu.
- **Người liên quan** (`SafetyEventPerson`): sự cố, đúng một trong công nhân / nhân viên / người dùng / người ngoài (họ tên + đơn vị), vai trò (`NGUOI_BI_NAN`, `NGUOI_CHUNG_KIEN`, `NGUOI_SO_CUU`, `KHAC`), lời khai (tệp hoặc chữ).
- **Chi tiết nhạy cảm** (`SafetyEventSensitive`, tách bảng như dữ liệu riêng tư của M19-1): người liên quan, mô tả thương tích, nơi điều trị, số ngày nghỉ việc (dùng cho chỉ số), ghi chú. Chỉ người có `SU_CO_NHAY_CAM_XEM` đọc; mỗi lần đọc ghi nhật ký truy cập nhóm `SU_CO_AN_TOAN`; **không bao giờ** gửi vào lớp AI hay trợ lý M22 (PL-17). Màn hình người khác chỉ thấy "có người bị thương — thông tin hạn chế".
- **Điều tra** (`SafetyInvestigation`): sự cố, tổ điều tra (danh sách người), từ ngày – đến ngày, diễn biến, nguyên nhân trực tiếp, nguyên nhân gốc (tối đa 5 tầng "vì sao", chữ), yếu tố góp phần (danh mục cấu hình: con người, thiết bị, biện pháp, môi trường, quản lý), kết luận, người duyệt kết luận, tệp (biên bản theo mẫu nhà nước nếu có — mẫu là chỗ cắm `CHUA-DOI-CHIEU`).
- **Hành động khắc phục**: không tạo bảng mới. Việc tại hiện trường (rào chắn, sửa giàn giáo) là `SiteIssue` loại `AN_TOAN`/`MOI_TRUONG` sinh từ sự cố; việc không ở hiện trường (huấn luyện lại, sửa quy trình, sửa mẫu phân tích rủi ro) là `WorkTask` của M20 với liên kết loại mới `SU_CO_AN_TOAN` (khi M20 chưa có thì dùng `SiteIssue` loại `KHAC`). `SiteIssue` thêm `sourceType` (`KIEM_TRA_AN_TOAN`, `SU_CO_AN_TOAN`, `CAMERA` — DS-10), `sourceId`.
- **Nghĩa vụ báo cáo** (`SafetyEventObligation`): sự cố, tên nghĩa vụ (lấy từ tham số quy tắc PL-36/PL-69 khi pháp chế nhập; trống thì không có dòng nào), cơ quan nhận (chữ), hạn (tính từ thời điểm xảy ra + số giờ trong tham số; trống = không tính hạn), đã làm lúc, người làm, tệp. Phần mềm chỉ nhắc, không gửi thay.
- **Lệnh dừng từ sự cố**: `StopWorkOrder` thêm `safetyEventId` (tùy chọn). Nút "Lập lệnh dừng thi công" trên sự cố điền sẵn hạng mục, lý do; luật cho thi công lại giữ như M2 (điều kiện và chứng cứ).

### 3.6 Huấn luyện và thẻ an toàn
- **Yêu cầu huấn luyện** (`SafetyTrainingRequirement`, cấu hình): nhóm đối tượng (danh mục `SafetyTrainingGroup` — **để trống**, pháp chế nhập theo văn bản gốc; dữ liệu giả lập có nhóm "Nhóm thử A/B" ghi rõ giả lập), áp cho (nghề / chức danh / loại việc nguy hiểm), khóa huấn luyện (`TrainingCourse` loại an toàn lao động của M19), chu kỳ huấn luyện lại (tháng, trống = không nhắc), loại chứng chỉ hoặc thẻ được cấp (loại chứng chỉ M19, có số tháng hiệu lực do 368 nhập), mã quy tắc (đề xuất PL-67).
- **Hồ sơ an toàn của người lao động** (`WorkerSafetyProfile`): đúng một trong công nhân hoặc nhân viên; nhóm đối tượng huấn luyện (người phụ trách an toàn chọn), ghi chú. Không có trường sức khỏe.
- **Chứng chỉ, thẻ an toàn của công nhân**: dùng `EmployeeCertificate` của M19, mở rộng để chủ thể là nhân viên **hoặc** công nhân (`workerId`, đúng một trong hai) — công nhân thầu phụ không có hồ sơ nhân viên vẫn có thẻ. Chứng chỉ vận hành máy của công nhân ở M13 chuyển về cùng bảng này (mục 10). Thẻ sinh từ `TrainingAttendance` đạt (nguồn `DAO_TAO`) hoặc nhập tay kèm bản quét (thẻ do đơn vị huấn luyện bên ngoài cấp).
- **Phổ biến nội quy khi vào công trường**: là `TrainingSession` của một khóa loại "phổ biến nội quy công trường" gắn dự án (mỗi dự án một khóa, tạo tự động khi bật M23 cho dự án). Có thể ghi gọn ngay trong buổi họp đầu ca bằng cờ "buổi này có phổ biến nội quy cho người mới" — hệ thống sinh `TrainingAttendance` tương ứng.
- **Mã QR của thẻ**: mỗi chứng chỉ loại thẻ an toàn có `qrToken` ngẫu nhiên (không chứa họ tên hay số giấy tờ). Quét bằng ứng dụng (người đã đăng nhập, có quyền xem dự án nơi người đó đang được điều động) → trang gọn: ảnh thẻ (nếu có), họ tên, tổ, thẻ còn hạn/hết hạn, đã phổ biến nội quy dự án này chưa, các loại việc nguy hiểm đủ điều kiện. Quét khi chưa đăng nhập chỉ hiện "Cần đăng nhập". Thu hồi thẻ = đổi `qrToken`.

### 3.7 Nhắc hạn
Thêm loại `AN_TOAN` vào `REMINDER_KINDS`: lượt kiểm tra quá hạn; tồn tại an toàn, môi trường quá hạn sửa (đang có ở `TON_TAI`, giữ nguyên, chỉ lọc thêm theo nguồn); giấy phép sắp hết giờ (trước 1 giờ) và giấy phép quá giờ chưa đóng; phân tích rủi ro sắp hết hiệu lực; thẻ an toàn và chứng chỉ huấn luyện an toàn sắp hết hạn (trước `anToan` 30 ngày) của người đang được điều động về dự án; người đến chu kỳ huấn luyện lại; sự cố chưa tiếp nhận quá 24 giờ; nghĩa vụ báo cáo sắp hạn (khi có tham số); tài liệu an toàn bắt buộc chưa có bản duyệt (khi 368 đã đánh dấu loại bắt buộc). Kiểm định thiết bị, máy vẫn ở loại `KIEM_DINH` đang có; M23 chỉ thêm người phụ trách an toàn của dự án vào danh sách người nhận.

### 3.8 Quan sát từ nguồn ngoài (chỗ nối cho DS-10)
`SafetyObservation`: dự án, nguồn (`CAMERA`, sau này nguồn khác), loại (không đội mũ, không áo phản quang, vào vùng cấm, người ngoài giờ… — danh mục do DS-10 định nghĩa), thời điểm, vị trí hoặc camera, độ tin cậy, ảnh minh chứng, trạng thái (`CHO_XAC_NHAN`, `XAC_NHAN`, `BAO_SAI`), người xác nhận, kết quả (đã tạo tồn tại / sự cố suýt xảy ra / chỉ ghi nhận). **Kết quả máy chỉ là đề xuất**: chưa xác nhận thì không vào chỉ số, không thành tồn tại hay sự cố. Phần nhận sự kiện, cấu hình camera do DS-10 đặc tả.

## 4. Quy tắc

### 4.1 Họp đầu ca
- Một buổi họp gắn được nhiều tổ; một công nhân có thể dự nhiều buổi trong ngày. "Đã dự họp ngày X" = có tên trong ít nhất một buổi `DA_GHI` của dự án ngày X (và đủ thời lượng tối thiểu nếu cấu hình > 0).
- Cảnh báo (không chặn): khi duyệt thẻ chấm công, công nhân `CO_MAT` chưa dự họp ngày đó → hiện danh sách trên màn hình duyệt và trên bảng an toàn. Chưa có M13 thì bỏ qua cảnh báo này.
- Người mới lần đầu có mặt ở dự án (chưa có `TrainingAttendance` phổ biến nội quy của dự án) → cảnh báo trên thẻ chấm công, buổi họp và khi cấp giấy phép.
- Lưu khi mất mạng như nhật ký: khóa đồng bộ, gửi lại không tạo trùng; ảnh chữ ký và ảnh buổi họp xếp hàng gửi sau.

### 4.2 Phân tích rủi ro
- Không gửi duyệt được khi chưa có bước nào, hoặc bước có mối nguy mà thiếu biện pháp (kiểm tra nghiệp vụ nội bộ, báo lỗi theo dòng bằng tiếng Việt).
- Mức rủi ro còn lại từ ngưỡng "cần duyệt cấp cao hơn" trở lên → người duyệt phải có vai trò cao hơn (mặc định giám đốc dự án); khi M14 có thì đi qua luồng duyệt chung loại `PHAN_TICH_RUI_RO`, bậc theo mức rủi ro (cấu hình). Đây là luồng duyệt nội bộ, không phải quy tắc pháp lý.
- Người lập không tự duyệt. Hết ngày "đến ngày" → `HET_HIEU_LUC`; giấy phép mới không chọn được phân tích đã hết hiệu lực.

### 4.3 Giấy phép làm việc
- Luồng: `NHAP` → (gửi) `CHO_CAP` → (cấp) `DA_CAP` hoặc `TU_CHOI` (lý do) → `DONG` (người giám sát hoặc người cấp đóng, xác nhận hiện trường an toàn). `DA_CAP` quá giờ hiệu lực chưa đóng → `HET_HAN` (tiến trình mỗi 15 phút) và nhắc. `TAM_DUNG` khi: có lệnh dừng thi công mới phủ hạng mục của giấy phép, hoặc có sự cố gắn giấy phép đó; mở lại cần người cấp ghi lý do.
- Bắt buộc phân tích rủi ro **đã duyệt** khi loại việc cần và cấu hình `anToan` bật (quy tắc quy trình nội bộ — chặn được vì không phải quy tắc pháp lý; 368 tắt được).
- Kiểm khi cấp (tất cả **chỉ cảnh báo**, ghi kết quả vào `LegalCheckResult` và bản chụp trên giấy phép; người cấp bấm "Đã xem cảnh báo, vẫn cấp" kèm lý do):
  - người làm thiếu chứng chỉ, thẻ hoặc huấn luyện mà loại việc yêu cầu, hoặc đã hết hạn (đề xuất PL-67; PL-54 với người vận hành máy);
  - người làm chưa phổ biến nội quy dự án (PL-08);
  - thiết bị, máy hết hạn kiểm định hoặc kiểm định không đạt (PL-11, đọc của M7/M13);
  - có lệnh dừng thi công đang hiệu lực phủ hạng mục (PL-08) — cảnh báo đỏ;
  - mục "không đạt" trong danh mục kiểm trước khi làm;
  - loại việc có cờ "yêu cầu nghiêm ngặt" mà người cấp không phải người phụ trách an toàn của dự án (đề xuất PL-68).
- Hai giấy phép cùng loại, cùng vị trí, chồng giờ → cảnh báo.

### 4.4 Kiểm tra
- Tỷ lệ đạt (chỉ số nội bộ) = số mục `DAT` ÷ (tổng mục − số mục `KHONG_AP_DUNG`), lưu phần vạn, làm tròn nửa lên; ghi rõ công thức trong mã và trên màn hình.
- Mục `KHONG_DAT` bắt buộc ảnh (khi mục yêu cầu) và tự sinh một `SiteIssue` (loại theo nhóm mẫu: `VE_SINH_MOI_TRUONG` → `MOI_TRUONG`, còn lại → `AN_TOAN`; mức độ theo mục; hạn theo cấu hình; người chịu trách nhiệm người kiểm tra chọn) với `sourceType = KIEM_TRA_AN_TOAN`. Không sinh trùng khi gửi lại.
- Mục `NGHIEM_TRONG` không đạt → báo ngay người phụ trách an toàn và chỉ huy trưởng, gợi ý lập lệnh dừng (không tự lập).
- Kiểm tra máy trước ca có mục nghiêm trọng không đạt → cảnh báo trên thẻ chấm công khi máy đó có giờ chạy cùng ngày (nối M13-4), không chặn.

### 4.5 Sự cố
- Ai thuộc dự án cũng báo được (kể cả đội trưởng; tài khoản ngoài thầu phụ báo được sự cố của dự án mình). Báo nhanh chỉ cần loại, mô tả một dòng, ảnh hoặc không; còn lại người phụ trách bổ sung.
- Loại `TAI_NAN_LAO_DONG` hoặc mức từ ngưỡng cấu hình → gửi ngay thông báo (kênh ứng dụng, sau này email/Zalo qua lớp gửi nhắc) tới người phụ trách an toàn, chỉ huy trưởng, giám đốc dự án, ban giám đốc; nội dung **không** có chi tiết thương tích.
- Tiếp nhận: người phụ trách chọn phân loại theo quy định (nếu danh mục đã có), quyết có điều tra không (mặc định bắt buộc với `TAI_NAN_LAO_DONG`, `SU_CO_CONG_TRINH`, `CHAY_NO` và mức `NGHIEM_TRONG` trở lên; suýt xảy ra mức nhẹ có thể đóng ngay với ghi chú).
- Không đóng được khi: cần điều tra mà chưa có kết luận đã duyệt; còn nghĩa vụ báo cáo chưa ghi đã làm; còn hành động khắc phục mở — **trừ khi** người có `SU_CO_XU_LY` đóng kèm lý do (ghi vết). Đây là luồng nội bộ.
- Sự cố gắn dự án và ngày → nhật ký M2 ngày đó hiện gợi ý thêm sự việc loại `AN_TOAN` (người lập nhật ký chấp nhận mới vào; không tự ghi vào nhật ký đã xác nhận).
- Sự cố đã đóng không sửa; bổ sung bằng ghi chú có thời điểm.

### 4.6 Huấn luyện và thẻ
- Tính "đủ điều kiện" của một người cho một loại việc tại ngày X: mọi yêu cầu huấn luyện áp cho nghề, chức danh, loại việc của người đó có chứng chỉ còn hạn tại X; chưa có yêu cầu nào được nhập thì trả "chưa có yêu cầu" (không cảnh báo, màn hình ghi rõ).
- Đến chu kỳ huấn luyện lại (khi tham số có) → nhắc và đưa vào danh sách gợi ý của kế hoạch đào tạo năm M19.
- Không có quy tắc nào chặn chấm công hay chặn vào cổng; chỉ cảnh báo.

### 4.7 Chỉ số an toàn (chỉ số nội bộ, không phải báo cáo theo quy định)
- Tổng giờ công = tổng giờ thường + làm thêm của thẻ chấm công đã duyệt (M13) trong kỳ; chưa có M13 thì nhập tay theo tháng (`SafetyManhourEntry`).
- Số ngày không có tai nạn mất ngày công = số ngày lịch từ ngày xảy ra của `TAI_NAN_LAO_DONG` gần nhất có số ngày nghỉ > 0 (hoặc từ ngày bắt đầu dự án).
- Tỷ lệ tần suất nội bộ = số tai nạn có ngày nghỉ > 0 × hệ số `anToan` ÷ tổng giờ công; số thập phân 2 chữ số, chỉ để so sánh nội bộ. Chi tiết số ngày nghỉ nằm ở bảng nhạy cảm; hàm chỉ số đọc phía máy chủ và chỉ trả số đếm.
- Tỷ lệ họp = số ngày – tổ có họp ÷ số ngày – tổ có thẻ chấm công; tỷ lệ kiểm tra đúng hạn; số tồn tại an toàn quá hạn; số suýt xảy ra được báo (khuyến khích báo — hiển thị như chỉ số tích cực).
- Khai báo nguồn chỉ tiêu tự động cho M18 (mã `AT_GIO_CONG`, `AT_NGAY_KHONG_TAI_NAN`, `AT_TAN_SUAT`, `AT_TY_LE_HOP`, `AT_KIEM_TRA_DUNG_HAN`, `AT_TON_TAI_QUA_HAN`) và nguồn "việc cần xử lý" cho M22 (sự cố chưa tiếp nhận, giấy phép quá giờ, tồn tại an toàn nghiêm trọng quá hạn).
- Bảng số liệu xuất Excel theo kỳ (tháng, 6 tháng, năm) bố cục riêng của phần mềm để cán bộ an toàn lập báo cáo định kỳ; bản in theo mẫu nhà nước là chỗ cắm (đề xuất PL-69, `CHUA-DOI-CHIEU`).

### 4.8 Che và phạm vi
- Mọi truy vấn qua lớp lọc phạm vi dự án. Tài liệu, họp, phân tích, giấy phép, kiểm tra, sự cố thuộc dự án. Thư viện chủ đề, mối nguy, loại việc, mẫu danh mục là cấu hình toàn công ty.
- Tên người báo khi bật "ẩn tên": máy chủ trả `null` cho người không có `SU_CO_XU_LY`.
- Bảng nhạy cảm: máy chủ không trả cho người không có `SU_CO_NHAY_CAM_XEM`; danh mục công cụ của trợ lý M22 không có công cụ đọc bảng này; sổ đăng ký chức năng AI (M8-3) ghi M23 không có chức năng AI ở bản này.
- Tài khoản ngoài: tư vấn giám sát xem tài liệu an toàn đã duyệt, giấy phép, phiếu kiểm tra, sự cố (không chi tiết nhạy cảm) của dự án mình nếu `ExternalAccessSetting` bật (mặc định tắt); thầu phụ xem và báo sự cố, xem giấy phép của tổ mình.

### 4.9 Pháp lý
Mọi quy tắc dưới đây nạp sẵn ở mức `CANH_BAO`, `legalStatus = CHUA_DOI_CHIEU`, tham số trống. **Không quy tắc nào của M23 ở `CHAN`.**
- **PL-08** (người phụ trách an toàn, huấn luyện, lệnh dừng, sự cố): người phụ trách lấy từ `KeyPersonnel`; dự án đang thi công không có người phụ trách còn hiệu lực → cảnh báo trên tổng quan an toàn; lệnh dừng từ sự cố; cảnh báo giấy phép ở hạng mục bị dừng.
- **PL-11** (kiểm định thiết bị): đọc trạng thái kiểm định của M7/M13; chỉ cảnh báo.
- **PL-17** (dữ liệu cá nhân): bảng nhạy cảm tách riêng, nhật ký truy cập, chặn AI; không lưu số giấy tờ của người dự họp, khách, người bị nạn; ảnh chữ ký chỉ dùng cho buổi họp; thời hạn lưu theo cấu hình M8. Nội dung thông báo cho người lao động về việc xử lý dữ liệu (ký trên máy, ảnh, tọa độ): `CHUA-DOI-CHIEU`.
- **PL-36** (sự cố công trình, tai nạn lao động — đã có trong bảng đề xuất): phân loại theo quy định và nghĩa vụ báo cáo đọc tham số của quy tắc; trống thì không tính hạn.
- **PL-39** (bảo vệ môi trường khi thi công — đã có trong bảng đề xuất): loại chất thải, thông số quan trắc, ngưỡng là dữ liệu nhập; phần mềm không có ngưỡng mặc định.
- **PL-40** (phòng cháy — đã có trong bảng đề xuất): chỉ có loại tài liệu "phương án phòng cháy" và nhóm mẫu kiểm tra `PCCC`; nội dung 368 nhập.
- **PL-54** (người vận hành máy): kiểm khi cấp giấy phép, như M13.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, đều `CHUA-DOI-CHIEU`):
  - **PL-67** Huấn luyện an toàn, vệ sinh lao động: nhóm đối tượng, nội dung, thời gian, chu kỳ huấn luyện lại, thẻ an toàn và giấy chứng nhận huấn luyện — căn cứ: Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành, chưa xác định điều khoản.
  - **PL-68** Danh mục công việc có yêu cầu nghiêm ngặt về an toàn, vệ sinh lao động và danh mục máy, thiết bị, vật tư có yêu cầu nghiêm ngặt; điều kiện người làm các công việc đó — căn cứ: Luật An toàn, vệ sinh lao động và văn bản ban hành danh mục hiện hành, chưa xác định số hiệu.
  - **PL-69** Khai báo, điều tra, thống kê, báo cáo tai nạn lao động và sự cố kỹ thuật gây mất an toàn lao động; báo cáo định kỳ công tác an toàn, vệ sinh lao động — căn cứ: Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành, chưa xác định điều khoản. Liên quan PL-36 (phần xây dựng).

## 5. Quyền và vai trò
Thêm vai trò **`CAN_BO_AN_TOAN`** vào enum `Role` (cán bộ an toàn: gán theo dự án cho người phụ trách an toàn ở công trường, hoặc toàn công ty cho phòng an toàn). Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `AN_TOAN_XEM` | Xem tài liệu, họp, phân tích, giấy phép, kiểm tra, sự cố (không chi tiết nhạy cảm), chỉ số của dự án | Mọi vai trò nội bộ có `DU_AN_XEM`; Đội trưởng (tổ mình) |
| `AN_TOAN_TAI_LIEU_SUA` | Lập, sửa, duyệt tài liệu an toàn; ghi nhận chấp thuận bên ngoài | Cán bộ an toàn, Chỉ huy trưởng |
| `HOP_AN_TOAN_LAP` | Lập, ghi, đính chính buổi họp đầu ca | Đội trưởng, Kỹ thuật hiện trường, Cán bộ an toàn, Chỉ huy trưởng |
| `PHAN_TICH_RUI_RO_LAP` | Lập, gửi phân tích rủi ro; đề nghị giấy phép | Kỹ thuật hiện trường, Đội trưởng, Cán bộ an toàn, Chỉ huy trưởng |
| `PHAN_TICH_RUI_RO_DUYET` | Duyệt, trả lại phân tích rủi ro (không tự duyệt bản mình lập) | Cán bộ an toàn, Chỉ huy trưởng, Giám đốc dự án |
| `GIAY_PHEP_CAP` | Cấp, từ chối, tạm dừng, mở lại, gia hạn, đóng giấy phép | Cán bộ an toàn, Chỉ huy trưởng (theo cấu hình loại việc) |
| `KIEM_TRA_AN_TOAN_LAP` | Lập, gửi phiếu kiểm tra; ghi chất thải, quan trắc | Cán bộ an toàn, Chỉ huy trưởng, Kỹ thuật hiện trường |
| `SU_CO_BAO` | Báo sự cố, suýt xảy ra | Mọi vai trò thuộc dự án, kể cả Đội trưởng và tài khoản ngoài Thầu phụ |
| `SU_CO_XU_LY` | Tiếp nhận, phân loại, điều tra, kết luận, đóng sự cố; thấy tên người báo ẩn danh | Cán bộ an toàn, Chỉ huy trưởng, Giám đốc dự án |
| `SU_CO_NHAY_CAM_XEM` | Đọc chi tiết thương tích, số ngày nghỉ (có nhật ký truy cập) | Cán bộ an toàn, Ban giám đốc; Phòng nhân sự khi M19 có |
| `HUAN_LUYEN_AT_SUA` | Yêu cầu huấn luyện, hồ sơ an toàn người lao động, thẻ an toàn, thu hồi QR | Cán bộ an toàn; Phòng nhân sự khi M19 có |
| `AN_TOAN_CAU_HINH` | Cấu hình `anToan`, thư viện chủ đề, mối nguy, loại việc nguy hiểm, mẫu danh mục, danh mục nhóm đối tượng và phân loại sự cố | Quản trị, Cán bộ an toàn cấp công ty |

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **An toàn** — mục menu mới "An toàn" (nhóm thi công, cần dự án đang chọn; trên điện thoại ở "Thêm", và nút thêm nhanh có hai lối "Họp đầu ca", "Báo sự cố"). Trang chính `Tabs`:
   - *Tổng quan*: `KpiRow` (số ngày không tai nạn mất ngày công, giờ công tháng, tỷ lệ họp 7 ngày, kiểm tra đúng hạn, tồn tại an toàn đang mở/quá hạn, giấy phép đang hiệu lực); cảnh báo đầu trang (không có người phụ trách an toàn, tài liệu bắt buộc chưa duyệt, thiết bị hết kiểm định đang ở dự án); danh sách "Hôm nay" (buổi họp đã ghi, tổ chưa họp, giấy phép đang mở và giờ hết hạn, lượt kiểm tra đến hạn); biểu đồ cột SVG sự cố theo loại theo tháng (vẽ trong mã của mình như các biểu đồ đã có).
   - *Họp đầu ca*: danh sách theo ngày (lịch tuần), lọc tổ; chi tiết buổi (chủ đề, người dự kèm cách xác nhận, ảnh).
   - *Rủi ro – Giấy phép*: bảng phân tích rủi ro (trạng thái, mức rủi ro còn lại bằng nhãn màu); bảng giấy phép đang hiệu lực đặt trên cùng, giờ còn lại; chi tiết giấy phép có khối "Cảnh báo khi cấp" và nút theo trạng thái; lập phân tích có lưới bước công việc, chọn điểm khả năng/hậu quả hiện ô màu của ma trận.
   - *Kiểm tra*: kế hoạch và lượt đến hạn, danh sách phiếu (tỷ lệ đạt), chi tiết phiếu với mục không đạt liên kết tới tồn tại sinh ra.
   - *Sự cố*: danh sách theo trạng thái; chi tiết (đầu trang trạng thái, phân loại, dòng thời gian; người liên quan; khối "thông tin hạn chế" theo quyền; điều tra; hành động khắc phục — tồn tại và việc M20; nghĩa vụ báo cáo; nút lập lệnh dừng).
   - *Huấn luyện – Thẻ*: bảng người đang ở dự án × trạng thái (đã phổ biến nội quy, nhóm, thẻ còn hạn đến, đủ điều kiện các loại việc nguy hiểm), lọc "thiếu" / "sắp hết hạn"; in thẻ an toàn có QR (khổ thẻ, in bằng trình duyệt).
   - *Môi trường*: chất thải theo tháng, kết quả quan trắc (dòng vượt ngưỡng tô đỏ), phiếu kiểm tra nhóm vệ sinh môi trường.
   - *Tài liệu*: tài liệu an toàn theo loại, phiên bản, trạng thái; người phụ trách an toàn (đọc từ nhân sự chủ chốt, có nút tới M1).
2. **Điện thoại** (390px, vùng bấm ≥ 44px, lưu khi mất mạng dùng lại hàng đợi của nhật ký, hiện trạng thái đồng bộ):
   - *Họp đầu ca*: chọn tổ → danh sách điền sẵn, bấm một chạm có mặt; chọn chủ đề từ thư viện (đọc to bằng giọng nói của trình duyệt — dùng lại `voice.tsx` nếu phù hợp); nút "Ký" mở khung ký bằng ngón tay cho từng người; chụp ảnh buổi họp hoặc danh sách giấy; cờ "có người mới — phổ biến nội quy".
   - *Báo sự cố / suýt xảy ra*: ba bước (loại → chụp ảnh → một dòng mô tả), nút "Gửi" lớn; tùy chọn ẩn tên khi cấu hình cho phép.
   - *Phiếu kiểm tra*: từng mục một thẻ, ba nút Đạt / Không đạt / Không áp dụng; không đạt mở máy ảnh và chọn người chịu trách nhiệm.
   - *Giấy phép*: xem giấy phép của tổ mình, giờ còn lại, nút "Đóng giấy phép" cho người giám sát.
   - *Quét thẻ*: dùng máy ảnh đọc QR (thư viện đọc QR giấy phép MIT/Apache theo `docs/32`, hoặc `BarcodeDetector` của trình duyệt khi có) → trang trạng thái gọn.
3. **Cấu hình an toàn** (quản trị): `anToan`, thư viện chủ đề, mối nguy, loại việc nguy hiểm, mẫu danh mục kiểm tra (soạn mục, xem trước, phát hành phiên bản), yêu cầu huấn luyện và nhóm đối tượng (màn hình ghi rõ "danh mục theo quy định chưa đối chiếu — pháp chế nhập"), danh mục phân loại sự cố theo quy định, loại tài liệu và cờ bắt buộc.
4. Trung tâm nhắc hạn có thêm loại "An toàn" (`AN_TOAN`). Trên trang tổng quan dự án thêm ô "Số ngày không tai nạn" và số tồn tại an toàn quá hạn.

## 7. Kiểm thử bắt buộc
1. Họp đầu ca: gửi lại cùng khóa đồng bộ không tạo buổi trùng; buổi đã ghi không sửa được, đính chính tạo bản mới; người dự đúng một chủ thể; khách không có trường số giấy tờ.
2. Danh sách điền sẵn lấy đúng công nhân `CO_MAT` của thẻ cùng ngày, ca (hoặc người được điều động khi chưa có thẻ); công nhân có mặt ở thẻ đã duyệt mà chưa dự họp hiện trong cảnh báo, không chặn duyệt (cần M13-2; chưa có thì bài kiểm thử cảnh báo bỏ qua có ghi lý do trong tên bài — không tính là bỏ qua bất thường).
3. Lưu khi mất mạng (giao diện): buổi họp, báo sự cố, phiếu kiểm tra lưu trong máy, có mạng tự gửi, ảnh chữ ký gửi kèm.
4. Phân tích rủi ro: thiếu biện pháp không gửi được, báo lỗi theo dòng tiếng Việt; mức rủi ro tính đúng theo ma trận cấu hình; rủi ro còn lại cao cần người duyệt cấp cao hơn; người lập không tự duyệt; sửa bản đã duyệt tạo phiên bản mới.
5. Giấy phép: thiếu phân tích đã duyệt (cấu hình bật) không chuyển `CHO_CAP` được; vượt thời hạn tối đa bị từ chối; quá giờ chuyển `HET_HAN` và có nhắc; lệnh dừng mới phủ hạng mục chuyển giấy phép `TAM_DUNG`; gia hạn không sửa giờ gốc.
6. Kiểm khi cấp — PL-67, PL-54, PL-11, PL-08, PL-68: người thiếu thẻ hoặc thẻ hết hạn, người vận hành thiếu chứng chỉ, thiết bị hết kiểm định, hạng mục đang dừng đều ra **cảnh báo** (không chặn), có `LegalCheckResult` ghi mã và phiên bản quy tắc; cấp vẫn được khi ghi lý do; quy tắc luôn `CANH_BAO`, cố bật `CHAN` khi chưa `PHAP_CHE_XAC_NHAN` bị ràng buộc cơ sở dữ liệu từ chối.
7. Tham số trống: chưa có yêu cầu huấn luyện, nhóm đối tượng, phân loại sự cố, thời hạn báo cáo → không cảnh báo, không tính hạn, màn hình ghi "chưa có quy định được nhập"; nhập tham số thì cảnh báo và nhắc đúng.
8. Kiểm tra: tỷ lệ đạt tính đúng khi có mục không áp dụng; mục không đạt sinh đúng một tồn tại (loại theo nhóm, hạn theo mức độ, `sourceType`), gửi lại không sinh trùng; mục không đạt thiếu ảnh bị từ chối khi mục yêu cầu; lượt kiểm tra quá hạn có nhắc `AN_TOAN`.
9. Sự cố: báo nhanh với ba trường; tai nạn lao động gửi thông báo ngay đến đúng bốn nhóm người và nội dung không có chi tiết thương tích; không đóng được khi cần điều tra mà chưa có kết luận duyệt hoặc còn hành động mở, trừ khi đóng có lý do bởi người có quyền; lệnh dừng lập từ sự cố có `safetyEventId` và luật cho thi công lại như M2.
10. Dữ liệu nhạy cảm (PL-17): người không có `SU_CO_NHAY_CAM_XEM` không nhận bảng nhạy cảm qua mọi API (kể cả xuất Excel và chỉ số); mỗi lần đọc có nhật ký truy cập; trợ lý M22 không có công cụ đọc bảng này; tên người báo ẩn danh trả `null` cho người không có `SU_CO_XU_LY`.
11. Huấn luyện – thẻ: "đủ điều kiện" tính đúng theo ngày; chứng chỉ chủ thể là công nhân thầu phụ (không có hồ sơ nhân viên) lưu được; QR không chứa họ tên; quét khi chưa đăng nhập không lộ thông tin; người ngoài dự án quét không thấy; thu hồi QR làm mã cũ hết dùng.
12. Chỉ số: giờ công lấy đúng từ thẻ đã duyệt; số ngày không tai nạn tính đúng (tai nạn không có ngày nghỉ không đặt lại); tỷ lệ tần suất đúng công thức và hệ số cấu hình; chỉ số không làm lộ số ngày nghỉ từng người.
13. Phạm vi: người dự án khác không thấy họp, giấy phép, sự cố; đội trưởng chỉ thấy tổ mình; tư vấn giám sát chỉ thấy khi `ExternalAccessSetting` bật và không thấy chi tiết nhạy cảm.
14. Quan sát từ nguồn ngoài: quan sát `CHO_XAC_NHAN` không vào chỉ số, không sinh tồn tại; xác nhận mới sinh; `BAO_SAI` lưu lại để thống kê độ chính xác.

## 8. Chia việc
M23-1 nền an toàn: vai trò `CAN_BO_AN_TOAN`, quyền, cấu hình `anToan`, `KeyPersonnel.userId` và khoảng ngày, tài liệu an toàn có phiên bản, thư viện chủ đề – mối nguy – loại việc nguy hiểm, quy tắc PL-67/68/69 nạp sẵn (`CANH_BAO`, tham số trống), loại nhắc `AN_TOAN` (khung) · M23-2 họp đầu ca: dữ liệu, API, khóa đồng bộ, người dự bốn loại chủ thể, ảnh chữ ký, đính chính, điền sẵn từ chấm công/điều động, cảnh báo người có mặt chưa họp và người mới chưa phổ biến nội quy · M23-3 phân tích rủi ro và giấy phép: ma trận, bước, mẫu, duyệt theo mức rủi ro, luồng giấy phép, kiểm khi cấp, hết hạn tự động, tạm dừng theo lệnh dừng và sự cố, gia hạn · M23-4 kiểm tra và môi trường: mẫu danh mục có phiên bản, kế hoạch và lượt đến hạn, phiếu kiểm tra, tỷ lệ đạt, sinh tồn tại (`SiteIssue.sourceType/sourceId`), chất thải, quan trắc, nhắc · M23-5 sự cố: dữ liệu, API, báo nhanh, bảng nhạy cảm tách riêng (che, nhật ký truy cập, chặn AI), tiếp nhận – điều tra – kết luận – đóng, hành động khắc phục (tồn tại; việc M20 khi có), nghĩa vụ báo cáo theo tham số, thông báo ngay, lệnh dừng từ sự cố (`StopWorkOrder.safetyEventId`), gợi ý vào nhật ký, `SafetyObservation` · M23-6 huấn luyện và thẻ: yêu cầu huấn luyện, nhóm đối tượng, hồ sơ an toàn người lao động, `EmployeeCertificate` nhận chủ thể công nhân, phổ biến nội quy theo dự án, đủ điều kiện theo ngày, QR và trang tra, nhắc hạn thẻ và huấn luyện lại · M23-7 chỉ số và báo cáo: giờ công, ngày không tai nạn, tần suất nội bộ, tỷ lệ họp, kiểm tra đúng hạn, nhập giờ công tay khi chưa có M13, nguồn chỉ tiêu M18 và việc cần xử lý M22, xuất Excel theo kỳ, thêm người nhận nhắc kiểm định · M23-8 màn hình điện thoại: họp đầu ca có ký, báo sự cố ba bước, phiếu kiểm tra, giấy phép của tổ, quét QR, lưu khi mất mạng · M23-9 màn hình web (1): mục menu An toàn, thẻ Tổng quan, Họp đầu ca, Kiểm tra, Môi trường, Tài liệu; cấu hình an toàn · M23-10 màn hình web (2): thẻ Rủi ro – Giấy phép, Sự cố (điều tra, thông tin hạn chế), Huấn luyện – Thẻ (in thẻ QR); ô "số ngày không tai nạn" ở tổng quan dự án; dữ liệu giả lập M23 trong `data/gia-lap/`. Thứ tự: M23-1 → M23-2, M23-3, M23-4, M23-5; M23-6 cần M19-7 và M13-1; phần cảnh báo theo chấm công của M23-2 cần M13-2; M23-7 sau M23-5; màn hình sau phần dữ liệu tương ứng.

## 9. Điểm cần 368 xác nhận
1. 368 có cán bộ an toàn chuyên trách ở từng công trường không, hay chỉ huy trưởng kiêm; có phòng an toàn ở công ty không.
2. Ai chủ trì họp đầu ca (tổ trưởng, cán bộ an toàn, kỹ thuật); có họp mọi ca không; cách xác nhận người dự mong muốn: đánh dấu, ký trên máy, hay vẫn ký giấy rồi chụp.
3. Danh sách **việc nguy hiểm** cần phân tích rủi ro và giấy phép ở công trình cầu đường của 368; ai được cấp giấy phép; thời hạn một giấy phép (mặc định 12 giờ).
4. Ma trận rủi ro 5 × 5 và ngưỡng mức có phù hợp với cách 368 đang làm không; mức nào cần giám đốc dự án duyệt.
5. Các mẫu danh mục kiểm tra an toàn, vệ sinh môi trường, kiểm tra máy trước ca 368 đang dùng (để nhập làm mẫu); tần suất.
6. **Pháp chế**: nhóm đối tượng huấn luyện, chu kỳ, loại thẻ; danh mục công việc và thiết bị có yêu cầu nghiêm ngặt; cách phân loại tai nạn, sự cố; nghĩa vụ và thời hạn khai báo, báo cáo; mẫu biên bản, báo cáo định kỳ (PL-36, PL-67, PL-68, PL-69 — Issue xin văn bản gốc).
7. Có muốn cho báo suýt xảy ra ẩn tên không (mặc định có, chỉ cán bộ an toàn thấy tên).
8. Ai được xem chi tiết thương tích, số ngày nghỉ (mặc định cán bộ an toàn, ban giám đốc, phòng nhân sự); có cần ghi khám sức khỏe định kỳ trong phần mềm không (bản này không làm vì là dữ liệu sức khỏe).
9. Thẻ an toàn: 368 tự in thẻ có QR hay dùng thẻ của đơn vị huấn luyện; có kiểm thẻ ở cổng công trường không.
10. Chất thải và quan trắc môi trường: dự án nào có yêu cầu quan trắc; ai giữ hồ sơ môi trường của dự án; có cần ghi lượng chất thải nguy hại không.
11. Tư vấn giám sát có cần xem phần an toàn trên phần mềm không (mặc định tắt).
12. Nội dung thông báo cho người lao động về việc ký trên điện thoại, chụp ảnh, ghi tọa độ (PL-17) — cần pháp chế.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/40` M1: `KeyPersonnel` thêm `userId`, `fromDate`, `toDate` tùy chọn (người phụ trách an toàn nhận nhắc, duyệt) — làm trong M23-1; mục 5 thêm vai trò `CAN_BO_AN_TOAN`.
- `docs/41` M2: `StopWorkOrder` thêm `safetyEventId`; nhật ký hiện gợi ý sự việc an toàn từ sự cố M23 cùng ngày (người lập chấp nhận mới vào) — làm trong M23-5, không đổi luật của nhật ký.
- `docs/46` M10: `SiteIssue` thêm `sourceType`, `sourceId` (nguồn kiểm tra an toàn, sự cố, camera) — làm trong M23-4; M7: nhắc `KIEM_DINH` thêm người phụ trách an toàn làm người nhận — M23-7; thêm loại `AN_TOAN` vào `REMINDER_KINDS` — M23-1.
- `docs/49` M13: chứng chỉ vận hành máy của công nhân (đang dự kiến lưu ngay trên `Worker`) chuyển về bảng chứng chỉ chung (mục 3.6) để PL-54 và PL-67 đọc một nguồn; màn hình duyệt thẻ chấm công hiện cảnh báo chưa họp đầu ca, người mới chưa phổ biến nội quy, máy có kiểm tra trước ca không đạt — làm trong M23-2, M23-6 (nếu M13-4 đã làm theo cách cũ thì M23-6 chuyển dữ liệu sang).
- `docs/52` M19: `EmployeeCertificate` nhận chủ thể là nhân viên hoặc công nhân (`workerId`, đúng một trong hai), thêm `qrToken` cho loại thẻ an toàn; loại khóa "phổ biến nội quy công trường" — làm trong M23-6.
- `docs/53` M20: thêm loại liên kết `SU_CO_AN_TOAN`, `GIAY_PHEP_LAM_VIEC` cho `WorkTaskLink`; nguồn việc từ M23 khai vào bộ đăng ký nguồn việc — làm trong M23-5.
- `docs/51` M14, M18: loại duyệt `PHAN_TICH_RUI_RO` (khi M14 có); sáu chỉ tiêu tự động `AT_*` — M23-3, M23-7.
- `docs/55` M22: nguồn "việc cần xử lý" từ M23; danh mục công cụ trợ lý không gồm bảng nhạy cảm của sự cố — M23-7; loại chứng từ cần ảnh chụp trong ứng dụng thêm "sự cố an toàn", "phiếu kiểm tra an toàn" — M23-5, M23-4.
- DS-10 (camera): dùng `SafetyObservation` (mục 3.8) làm chỗ nhận cảnh báo an toàn; không tạo bảng sự cố thứ hai.
- `docs/10`: thêm đề xuất PL-67, PL-68, PL-69 (đã thêm trong việc DS-9).
