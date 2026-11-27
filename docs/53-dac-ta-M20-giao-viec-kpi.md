# Đặc tả M20 — Giao việc, nhắc việc, đánh giá việc, KPI cá nhân và tập thể, báo cáo định kỳ

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-6). Nguồn: bổ sung 27/11 (giao, nhận, nhắc việc, đánh giá việc, KPI cá nhân và tập thể, báo cáo định kỳ); GOV-04 (KPI lấy số liệu từ phần mềm, `docs/11`); quy chế lương thưởng QC-13 (`docs/51` mục 7 điểm 8). Chỉ học chức năng của các phần mềm quản trị công việc, không chép giao diện hay câu chữ. **Dùng lại**: hồ sơ nhân viên, quản lý trực tiếp, đơn vị của M19 (`docs/52`); thư viện chỉ tiêu, bộ chỉ tiêu, chốt kỳ của M18 (`docs/51` mục M18) — không tạo thư viện chỉ tiêu thứ hai; luồng duyệt M14; trung tâm nhắc hạn M7; lớp AI của M8 (chỉ để đợt sau).

## 1. Mục tiêu
- Ai cũng **giao việc** được cho người khác (hoặc cho mình) có hạn, người nhận **nhận hoặc từ chối**, cập nhật tiến độ, xin gia hạn, báo xong kèm kết quả; người giao **duyệt kết quả và đánh giá** việc. Không còn giao việc qua tin nhắn rồi quên.
- Một trang **"Việc của tôi"** gom mọi thứ đang chờ mình: việc được giao, và các việc chờ của phân hệ khác (chờ tôi duyệt M14, nhật ký chờ xác nhận, tồn tại cần đóng, hỏi đáp cần trả lời, thẻ chấm công chờ duyệt, đơn nghỉ chờ duyệt…) — đọc từ phân hệ gốc, không chép dữ liệu.
- **Nhắc việc** trước hạn, đến hạn, quá hạn; việc định kỳ tự sinh.
- **KPI cá nhân và tập thể** theo kỳ: chỉ tiêu tự động lấy từ phần mềm (việc đúng hạn, điểm đánh giá việc, chỉ tiêu của dự án, đơn vị), chỉ tiêu nhập tay có minh chứng; tự đánh giá → quản lý trực tiếp đánh giá → duyệt; kết quả đưa sang bảng lương M19 dạng **gợi ý** thưởng theo quy chế của 368.
- **Báo cáo định kỳ** (tuần, tháng) của cá nhân, đơn vị, dự án theo mẫu cấu hình: phần số liệu tự điền từ phần mềm, phần viết tay (kết quả, vướng mắc, kế hoạch kỳ sau); nhắc hạn nộp; kế hoạch kỳ sau thành việc.

## 2. Phạm vi
- Có: việc, việc con, danh mục kiểm (checklist), người phối hợp, người theo dõi, liên kết tới đối tượng của phân hệ khác, luồng trạng thái, nhật ký sự kiện chỉ thêm, gia hạn có duyệt, duyệt kết quả, đánh giá việc; việc định kỳ; nhắc loại mới `CONG_VIEC`; "Việc của tôi" hợp nhất qua bộ đăng ký nguồn việc; KPI đối tượng cá nhân trên khung M18, quy trình đánh giá nhiều bước, xếp loại cấu hình, hiệu chỉnh có lý do, chuyển gợi ý thưởng sang M19; mẫu báo cáo định kỳ, kỳ báo cáo, nộp, xem, nhận xét, trả lại, tổng hợp đơn vị.
- Không có ở bản này: trò chuyện, nhóm tin nhắn (không làm); lịch họp, biên bản họp (không làm — `docs/11` bỏ đặt phòng họp; giao việc từ biên bản họp làm bằng liên kết `KHAC` + tệp); sơ đồ Gantt cho việc (dùng tiến độ M12 cho công việc thi công; M20 là việc hành chính, quản lý); tính giờ làm theo việc (giờ công trường đã ở thẻ chấm công M13); AI tóm tắt báo cáo, AI gợi ý việc (để DS-8, qua lớp AI, mặc định không gửi ra ngoài); gửi nhắc qua thư điện tử, Zalo (dùng lớp `Notifier` có sẵn khi có kênh, M20 không thêm kênh).

## 3. Dữ liệu
Tên gợi ý; tiền `BigInt` đồng (chỉ ở gợi ý thưởng), điểm `Decimal`, tỷ lệ phần vạn. Việc gắn dự án có `projectId` để đi qua lớp lọc phạm vi dự án; việc không gắn dự án lọc theo người liên quan và chuỗi quản lý (mục 4.9).

### 3.1 Việc
- **Việc** (`WorkTask`): số việc (tự đánh, toàn công ty), tiêu đề, mô tả, **người giao** (người dùng), **người thực hiện chính** (đúng một người dùng nội bộ), dự án (tùy chọn), đơn vị (`OrgUnit`, tùy chọn — mặc định đơn vị của người thực hiện theo hồ sơ M19), việc cha (tùy chọn, tối đa 3 tầng), ưu tiên (`THAP`, `BINH_THUONG`, `CAO`, `KHAN`), ngày bắt đầu, **hạn gốc**, **hạn hiệu lực** (= hạn gốc hoặc hạn sau lần gia hạn được duyệt gần nhất), cần duyệt kết quả (mặc định có khi người giao khác người thực hiện), riêng tư (mặc định không — mục 4.9), trạng thái (`CHO_NHAN`, `DA_NHAN`, `DANG_LAM`, `CHO_DUYET_KET_QUA`, `HOAN_THANH`, `TU_CHOI_NHAN`, `TAM_DUNG`, `HUY`), % hoàn thành (người thực hiện nhập, hoặc tính từ việc con/danh mục kiểm), thời điểm nhận, thời điểm báo xong, thời điểm hoàn thành, mẫu định kỳ sinh ra việc này (tùy chọn), nguồn (`TAY`, `DINH_KY`, `BAO_CAO` — từ kế hoạch kỳ sau của báo cáo, `DOI_TUONG` — giao từ màn hình của phân hệ khác).
- **Người liên quan** (`WorkTaskMember`): việc, người dùng, vai trò (`PHOI_HOP`, `THEO_DOI`).
- **Danh mục kiểm** (`WorkTaskCheckItem`): việc, thứ tự, nội dung, đã xong, người đánh dấu, thời điểm.
- **Liên kết đối tượng** (`WorkTaskLink`): việc, loại đối tượng (`HOP_DONG`, `PHU_LUC`, `NHAT_KY`, `BIEN_BAN_NGHIEM_THU`, `KY_THANH_TOAN`, `TON_TAI`, `DE_TRINH`, `HOI_DAP`, `DON_MUA`, `THAY_DOI_HOP_DONG`, `CONG_VIEC_TIEN_DO`, `MAY`, `NHAN_VIEN`, `CO_HOI_DU_THAU`, `KHAC`), mã đối tượng, nhãn chụp lúc gắn. Loại là hằng trong mã kèm hàm dựng đường dẫn và hàm kiểm quyền xem của phân hệ gốc (người không xem được đối tượng thì chỉ thấy nhãn, không mở được).
- **Sự kiện** (`WorkTaskEvent`, chỉ thêm, không sửa, không xóa): việc, loại (`GIAO`, `NHAN`, `TU_CHOI`, `CAP_NHAT`, `XIN_GIA_HAN`, `DUYET_GIA_HAN`, `KHONG_DUYET_GIA_HAN`, `BAO_XONG`, `DUYET_KET_QUA`, `TRA_LAI`, `CHUYEN_NGUOI`, `TAM_DUNG`, `TIEP_TUC`, `HUY`, `BINH_LUAN`, `SUA_THONG_TIN`), người, thời điểm, nội dung, giá trị trước – sau (hạn, người, %), tệp (`Attachment`).
- **Đánh giá việc** (`WorkTaskReview`, một việc một bản, ghi khi duyệt kết quả): người đánh giá (người giao, hoặc người được người giao chỉ định), **chất lượng** (1–5), **số ngày trễ** (tính: ngày hoàn thành − hạn hiệu lực theo lịch làm việc, âm = sớm, không nhập tay), số lần gia hạn, số lần trả lại, nhận xét. Điểm đúng hạn không do người đánh giá cho: phần mềm tính.
- **Mẫu việc định kỳ** (`RecurringTask`): tiêu đề, mô tả, người thực hiện, người giao, dự án hoặc đơn vị, quy luật lặp (`HANG_NGAY_LAM_VIEC`, `HANG_TUAN` + thứ, `HANG_THANG` + ngày, `HANG_QUY`), hạn tính từ ngày sinh (số ngày), danh mục kiểm mẫu, từ ngày – đến ngày, đang bật.

### 3.2 Nguồn việc cho "Việc của tôi"
- **Không lưu bảng.** Bộ đăng ký nguồn việc (`task-sources`, mỗi phân hệ khai một hàm `pendingFor(user)` trả danh sách mục: loại, tiêu đề, dự án, hạn, mức gấp, đường dẫn). Nguồn ban đầu: việc M20; chờ tôi duyệt (M14, khi có; trước đó các chỗ duyệt đang có: kỳ thanh toán, đơn mua, đề xuất vật tư, hóa đơn nhà cung cấp, phụ lục); nhật ký chờ tôi xác nhận (M2); biên bản chờ tôi ký (M3); đề trình, hỏi đáp chờ tôi trả lời (M10); tồn tại hiện trường chờ tôi đóng (M10); thẻ chấm công chờ tôi duyệt (M13, khi có); đơn nghỉ, bảng công chờ tôi duyệt (M19, khi có). Phân hệ chưa có thì không khai.

### 3.3 KPI cá nhân và tập thể (mở rộng M18)
- `KpiDefinition.doiTuongApDuoc` thêm `CA_NHAN`; `KpiScorecard` thêm đối tượng `CA_NHAN` + `employeeId` (hồ sơ M19). **Tập thể** = đối tượng `DU_AN` và `DON_VI` đã có của M18.
- Chỉ tiêu tự động mới (mỗi cái một hàm, chỉ đếm, cộng, chia trên số của phân hệ gốc, mô tả cách tính hiện trên màn hình):
  - `VIEC_HOAN_THANH_KY` — số việc người đó là thực hiện chính có thời điểm hoàn thành trong kỳ (không tính việc tự giao cho mình nếu cấu hình `kpiCaNhan.tinhViecTuGiao` = không, mặc định không);
  - `VIEC_DUNG_HAN` — tỷ lệ (phần vạn) việc hoàn thành trong kỳ có số ngày trễ ≤ 0 theo hạn hiệu lực; kèm số liệu phụ theo hạn gốc để xem;
  - `VIEC_QUA_HAN_TON` — số việc đang mở đã quá hạn hiệu lực tại ngày cuối kỳ;
  - `DIEM_CHAT_LUONG_VIEC` — trung bình điểm chất lượng (1–5) của việc hoàn thành trong kỳ có đánh giá;
  - `BAO_CAO_DUNG_HAN` — tỷ lệ kỳ báo cáo định kỳ nộp đúng hạn trong kỳ;
  - `NHAT_KY_DUNG_HAN_CA_NHAN`, `TON_TAI_DONG_DUNG_HAN_CA_NHAN`, `DE_TRINH_DUNG_HAN_CA_NHAN` — các chỉ tiêu M18 tương ứng, lọc theo người lập/người xử lý.
  - Chỉ tiêu của dự án hoặc đơn vị (M18) **dùng được trong bộ của cá nhân** dưới dạng "chỉ tiêu tập thể gắn cho cá nhân" (ví dụ chỉ huy trưởng nhận `TIEN_DO_CHENH` của dự án mình phụ trách), giá trị lấy từ đúng hàm M18 cho dự án/đơn vị được chọn.
- **Quy trình đánh giá cá nhân** (`KpiPersonalReview`, gắn bộ chỉ tiêu cá nhân): bước (`TU_DANH_GIA`, `QUAN_LY_DANH_GIA`, `DUYET`), người, thời điểm, điểm từng dòng ở bước đó (với chỉ tiêu nhập tay và dòng định tính), nhận xét chung, điểm tổng của bước. Các bước giữ nguyên, không ghi đè — xem được nhân viên tự chấm bao nhiêu, quản lý chấm bao nhiêu.
- **Xếp loại** (cấu hình `kpiCaNhan.xepLoai`, có hiệu lực từ ngày): danh sách mức (tên, điểm từ – đến). **Không có bảng mặc định** — trống thì chỉ hiện điểm. Tỷ lệ phân bổ xếp loại khuyến nghị theo đơn vị (ví dụ tối đa N% loại cao nhất): cấu hình, trống = không kiểm; có thì chỉ cảnh báo.
- **Gợi ý thưởng** (cấu hình `kpiCaNhan.thuong`, trống mặc định): ánh xạ xếp loại → hệ số hoặc số tiền, thành phần lương M19 nhận (`PayComponent` cách tính `NHAP_TEP` hoặc nguồn mới `KPI`). Đây là **quy chế của 368**, không phải quy định pháp luật.
- **Cấu hình** `AppSetting` khóa `kpiCaNhan`: kỳ (tháng, quý, năm — mặc định quý), có bước tự đánh giá không (mặc định có), hạn từng bước (số ngày sau cuối kỳ: tự đánh giá 5, quản lý 10, duyệt 15), tính việc tự giao (mặc định không), xếp loại, thưởng.

### 3.4 Báo cáo định kỳ
- **Mẫu báo cáo** (`ReportTemplate`): mã, tên, đối tượng (`CA_NHAN`, `DON_VI`, `DU_AN`), chu kỳ (`TUAN`, `THANG`, `QUY`), hạn nộp (ngày trong chu kỳ + giờ, ví dụ thứ sáu 17:00; theo lịch làm việc), áp cho (chức danh M19, đơn vị, vai trò trên dự án — ví dụ chỉ huy trưởng mọi dự án đang thi công), người nhận (`QUAN_LY_TRUC_TIEP`, `TRUONG_DON_VI`, `GIAM_DOC_DU_AN`, vai trò toàn công ty, danh sách người), đang bật; **phần** (`ReportTemplateSection`, thứ tự): loại (`VIEC_TRONG_KY` — việc hoàn thành, đang làm, quá hạn của người/đơn vị/dự án; `CHI_TIEU` — danh sách mã chỉ tiêu M18/M20 và giá trị trong kỳ; `SO_LIEU_DU_AN` — khối lượng nhật ký đã xác nhận, nghiệm thu đạt, kỳ thanh toán chốt, thu tiền, tiến độ, tồn tại mở — mỗi mục là một hàm đọc có sẵn của phân hệ gốc, che theo quyền người xem; `VIET_TAY` — tiêu đề và gợi ý; `KE_HOACH_KY_SAU` — danh sách dòng có người thực hiện, hạn), bắt buộc hay không.
- **Kỳ báo cáo** (`PeriodicReport`): mẫu, kỳ (từ – đến), đối tượng (người, đơn vị hoặc dự án), người lập, hạn nộp, trạng thái (`CHUA_LAP`, `NHAP`, `DA_NOP`, `DA_XEM`, `TRA_LAI`), thời điểm nộp, **nộp trễ** (tính), số liệu tự động **chụp lúc nộp** (JSON theo phần, kèm thời điểm tính), nội dung viết tay theo phần, dòng kế hoạch kỳ sau, người xem, nhận xét, lý do trả lại, tệp.

## 4. Quy tắc

### 4.1 Giao và nhận việc
- Người dùng nội bộ nào cũng giao được việc (tài khoản ngoài không dùng M20 — chặn mặc định của M8-2). Giao cho chính mình thì việc ở `DA_NHAN` ngay, không cần duyệt kết quả.
- Giao cho người khác thì việc ở `CHO_NHAN`; người thực hiện **nhận** (`DA_NHAN`) hoặc **từ chối có lý do** (`TU_CHOI_NHAN`; người giao sửa rồi giao lại cho người khác, hoặc hủy). Cấu hình `giaoViec.tuNhanKhiQuanLyGiao` (mặc định có): việc do quản lý trực tiếp (theo `managerId` của M19) hoặc chỉ huy trưởng/giám đốc dự án của dự án đó giao thì tự `DA_NHAN`, vẫn ghi sự kiện, người nhận không từ chối được nhưng **xin gia hạn** và bình luận được.
- Việc chưa được nhận quá N giờ (cấu hình, mặc định 24 giờ làm việc) thì nhắc người thực hiện và người giao.
- **Chuyển người**: người giao (hoặc quản lý trực tiếp của người thực hiện) chuyển; việc về `CHO_NHAN` với người mới; lịch sử giữ nguyên.
- Việc con: người thực hiện việc cha tạo việc con giao tiếp cho người khác; việc cha không báo xong được khi còn việc con chưa `HOAN_THANH`/`HUY` (chặn, liệt kê việc con còn mở). % việc cha tự tính theo số việc con xong nếu người thực hiện chọn "tính theo việc con".

### 4.2 Gia hạn, báo xong, duyệt kết quả
- **Xin gia hạn**: người thực hiện đề nghị hạn mới + lý do; người giao duyệt hoặc không. Duyệt thì hạn hiệu lực đổi, hạn gốc giữ nguyên. Không duyệt sau N ngày (mặc định 2) thì nhắc người giao; không tự duyệt. Việc tự giao: tự đổi hạn, vẫn ghi sự kiện và đếm số lần gia hạn.
- **Báo xong**: ghi kết quả (bắt buộc khi việc cần duyệt kết quả), tệp, danh mục kiểm phải xong hết (hoặc ghi lý do bỏ qua từng mục). Việc cần duyệt → `CHO_DUYET_KET_QUA`; không cần → `HOAN_THANH`.
- **Duyệt kết quả**: người giao (hoặc người được chỉ định khi giao) duyệt → `HOAN_THANH` và **bắt buộc ghi đánh giá** (chất lượng 1–5, nhận xét tùy chọn); hoặc **trả lại** có lý do → `DANG_LAM`, đếm số lần trả lại. Thời điểm hoàn thành để tính trễ = **thời điểm báo xong của lần được duyệt** (người giao duyệt chậm không làm người thực hiện bị trễ).
- Chưa duyệt sau N ngày làm việc (mặc định 3) thì nhắc người giao; quá 2N ngày thì việc **tự hoàn thành không có điểm chất lượng** (ghi sự kiện "tự hoàn thành do người giao không duyệt"), chỉ tiêu `DIEM_CHAT_LUONG_VIEC` bỏ qua việc đó. Cấu hình bật/tắt, mặc định bật.
- Người đánh giá không phải người thực hiện. Không sửa đánh giá đã ghi; người giao ghi thêm nhận xét bổ sung dạng sự kiện.

### 4.3 Hạn và lịch
- Số ngày trễ tính theo **lịch làm việc** của đơn vị người thực hiện (bảng lịch và ngày lễ của M19/M12; chưa có thì theo thứ hai – thứ sáu và cấu hình ngày nghỉ của M20). Hạn có giờ thì tính đến giờ; hạn chỉ có ngày thì hết ngày đó.
- `TAM_DUNG` (người giao đặt, có lý do): thời gian tạm dừng không tính trễ — hạn hiệu lực cộng thêm số ngày làm việc tạm dừng khi tiếp tục.

### 4.4 Nhắc việc
- Trung tâm nhắc hạn loại mới **`CONG_VIEC`**: việc sắp đến hạn (mốc báo trước cấu hình, mặc định 1 ngày làm việc và trong ngày đến hạn), quá hạn (mỗi ngày một lần, gộp thành **tóm tắt hằng ngày** cho mỗi người thay vì một nhắc cho mỗi việc khi quá 5 việc), chưa nhận, chờ duyệt gia hạn, chờ duyệt kết quả; người giao nhận nhắc khi việc mình giao quá hạn. Người theo dõi chỉ nhận nhắc khi việc quá hạn hoặc hoàn thành (cấu hình theo người: tắt được).
- Nhắc dùng `ReminderNotification` có sẵn (khóa chống trùng theo người + việc + mốc). Việc không gắn dự án: bảng nhắc cần `projectId` tùy chọn (mục 10).
- **Việc định kỳ**: tiến trình hằng ngày sinh việc của kỳ mới theo quy luật (một mẫu một kỳ đúng một việc — khóa mẫu + ngày sinh), không sinh bù quá 1 kỳ khi máy chủ ngừng lâu (ghi nhật ký kỳ bỏ qua). Mẫu tắt hoặc người thực hiện nghỉ việc (M19 `DA_NGHI`) thì ngừng sinh và nhắc người giao.

### 4.5 Việc của tôi
- Gộp mục từ bộ đăng ký nguồn việc (mục 3.2) cho người đang đăng nhập; sắp theo quá hạn → đến hạn hôm nay → khẩn → còn lại; nhóm theo "Tôi làm", "Tôi duyệt", "Tôi giao", "Tôi theo dõi". Bấm mục mở đúng màn hình của phân hệ gốc. Mỗi nguồn chỉ trả mục người đó **có quyền xử lý** theo phân hệ gốc; nguồn lỗi thì các nguồn khác vẫn hiện, ghi "không tải được mục của …".
- Số trên chuông của thanh trên giữ như hiện nay (nhắc hạn); "Việc của tôi" có số riêng.

### 4.6 KPI cá nhân và tập thể
- Bộ chỉ tiêu cá nhân lập từ mẫu (M18 `KpiTemplate` thêm đối tượng `CA_NHAN`, mẫu theo chức danh M19) cho mọi nhân viên trong phạm vi một lần ("tạo bộ cho cả đơn vị"); người lập là trưởng đơn vị hoặc phòng nhân sự; trọng số tổng 10.000 như M18.
- Trong kỳ: giá trị tự động tính khi xem; nhân viên xem bộ của mình. Hết kỳ: **chốt số liệu** như M18 (chụp giá trị) → bước **tự đánh giá** (nhân viên chấm chỉ tiêu nhập tay và dòng định tính, ghi minh chứng) → **quản lý trực tiếp đánh giá** (chấm lại từng dòng nhập tay; chỉ tiêu tự động không sửa, chỉ **điều chỉnh có lý do** theo quyền `KPI_DIEU_CHINH` như M18, giữ số máy tính bên cạnh) → **duyệt** qua M14 loại `KPI` (mặc định: trưởng đơn vị; với trưởng đơn vị, chỉ huy trưởng: ban giám đốc).
- **Người được đánh giá không tự duyệt, không điều chỉnh kết quả của mình**; quản lý không đánh giá chính mình; người không phải quản lý trực tiếp (hoặc người được phòng nhân sự chỉ định thay khi quản lý vắng, ghi lý do) không ghi bước quản lý.
- Quá hạn một bước thì nhắc loại `CONG_VIEC`; không tự chuyển bước, không tự chấm.
- **KPI tập thể** là bộ của dự án, đơn vị (M18 nguyên vẹn); M20 chỉ thêm: điểm tập thể dùng được làm một dòng trong bộ cá nhân (trọng số do người lập đặt), và bảng so sánh điểm cá nhân trong đơn vị với điểm của đơn vị.
- Xếp loại theo bảng cấu hình hiệu lực tại ngày cuối kỳ; tỷ lệ phân bổ vượt khuyến nghị thì **cảnh báo** người duyệt, không chặn.
- **Chuyển sang lương**: kỳ KPI đã duyệt, người có `LUONG_LAP` bấm "lấy gợi ý thưởng từ KPI" ở kỳ lương M19: dòng thành phần thưởng nhận giá trị theo bảng `kpiCaNhan.thuong` (nguồn `GOI_Y_CHUA_XAC_NHAN` khi chưa ai xác nhận bảng thưởng, hoặc `TINH` khi bảng thưởng đã được ban giám đốc duyệt — đây là quy chế nội bộ, không phải quy tắc pháp lý); người lập sửa được, có lý do. Bảng thưởng trống thì nút ẩn.
- Kết quả KPI **không tự động dẫn tới quyết định nhân sự** nào (kỷ luật, điều chuyển, chấm dứt hợp đồng); màn hình ghi rõ (đề xuất PL-63).

### 4.7 Báo cáo định kỳ
- Tiến trình hằng ngày tạo kỳ báo cáo `CHUA_LAP` cho mọi đối tượng thuộc phạm vi của mẫu khi kỳ bắt đầu (một mẫu, một đối tượng, một kỳ đúng một bản).
- Lập: phần tự động **tính khi mở** (ghi "tính lúc …"); phần viết tay soạn được nhiều lần (nháp lưu máy chủ; trên điện thoại lưu nháp trong máy khi mất mạng như nhật ký — dùng lại hàng đợi của nhật ký). **Nộp**: chụp số liệu tự động, khóa nội dung; nộp sau hạn thì đánh dấu trễ. Phần bắt buộc còn trống thì không nộp được.
- **Kế hoạch kỳ sau**: mỗi dòng có người thực hiện, hạn → khi nộp, tạo việc M20 nguồn `BAO_CAO` (người giao = người lập báo cáo; với báo cáo của đơn vị, người thực hiện là cấp dưới thì áp quy tắc tự nhận của mục 4.1). Kỳ sau, phần `VIEC_TRONG_KY` hiện trạng thái các việc đó.
- Người nhận **xem** (`DA_XEM`, ghi thời điểm), nhận xét, hoặc **trả lại** có lý do (`TRA_LAI` → người lập sửa, nộp lại; lần nộp đầu vẫn là mốc tính trễ). Chưa xem sau N ngày (mặc định 3) thì nhắc người nhận.
- **Tổng hợp đơn vị**: báo cáo của đơn vị có khối tham khảo liệt kê phần viết tay của các báo cáo cá nhân đã nộp trong đơn vị cùng kỳ (chỉ hiện, người lập tự viết phần tổng hợp). Không dùng AI ở bản này.
- Quá hạn nộp → nhắc người lập (ngày đến hạn và mỗi ngày sau), người nhận thấy danh sách chưa nộp.
- Số liệu tiền trong phần tự động che theo quyền của **người xem** (người nhận không có quyền xem tiền thì thấy `null`, như M18).

### 4.8 Quyền xem việc
- Việc **không riêng tư**: người giao, người thực hiện, người liên quan; chuỗi quản lý của người thực hiện (quản lý trực tiếp và các cấp trên theo `managerId`); người có `GIAO_VIEC_XEM_DON_VI` của đơn vị gắn với việc; với việc gắn dự án: người có vai trò ở dự án đó và `DU_AN_XEM`.
- Việc **riêng tư** (người giao đánh dấu, ví dụ việc nhân sự nhạy cảm): chỉ người giao, người thực hiện, người liên quan và người có `GIAO_VIEC_XEM_TOAN_CONG_TY`. Việc riêng tư không vào báo cáo của đơn vị, dự án (chỉ đếm số lượng).
- Bộ chỉ tiêu cá nhân và các bước đánh giá: nhân viên đó, chuỗi quản lý, người duyệt, người có `KPI_CA_NHAN_XEM_TOAN_BO`. **Không** hiện cho người theo dự án nói chung. Đây là dữ liệu cá nhân (PL-17) — đường dẫn xem bộ của người khác và xuất kết quả KPI cá nhân khai báo vào `sensitive-routes.ts` nhóm `HO_SO_NHAN_SU`.
- Mọi truy vấn việc gắn dự án đi qua lớp lọc phạm vi dự án có sẵn; việc không gắn dự án lọc bằng điều kiện người liên quan/chuỗi quản lý ở máy chủ (có bài kiểm thử).

### 4.9 Pháp lý
- **PL-17** (dữ liệu cá nhân): việc, đánh giá việc, KPI cá nhân, báo cáo cá nhân là dữ liệu về người lao động; bảng kê dữ liệu cá nhân của M8-3 phải liệt kê `WorkTaskReview`, `KpiPersonalReview`, `KpiScorecard` đối tượng cá nhân, `PeriodicReport` cá nhân; thời hạn lưu cấu hình, **để trống chờ pháp chế**. Không gửi nội dung việc, đánh giá ra AI ngoài ở bản này.
- **PL-18** (AI): M20 không có chức năng AI ở bản này; khi DS-8 thêm tóm tắt báo cáo hay gợi ý việc thì đăng ký vào sổ chức năng AI của M8-3.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, `CHUA-DOI-CHIEU`):
  - **PL-63** Đánh giá mức độ hoàn thành công việc và quy chế thưởng của người sử dụng lao động: tiêu chí đánh giá do doanh nghiệp ban hành, thủ tục ban hành (tham khảo ý kiến tổ chức đại diện người lao động, công khai), việc dùng kết quả đánh giá trong quyết định về người lao động — căn cứ: Bộ luật Lao động và văn bản hướng dẫn hiện hành, chưa xác định điều khoản. M20 chỉ ghi số hiệu, ngày ban hành của quy chế đánh giá và quy chế thưởng 368 áp dụng (cấu hình `kpiCaNhan.quyChe`, kèm tệp); quy chế trống thì màn hình KPI cá nhân ghi "chưa gắn quy chế đánh giá — kết quả chỉ để tham khảo". Không quy tắc nào chặn.
- Không có quy tắc nào của M20 ở `CHAN`.

## 5. Quyền và vai trò
Không thêm vai trò. Quyền M18 (`KPI_XEM`, `KPI_LAP`, `KPI_DIEU_CHINH`) giữ nguyên và áp cho bộ cá nhân theo phạm vi mục 4.8. Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `GIAO_VIEC` | Giao việc, nhận, cập nhật việc của mình, gửi báo cáo định kỳ | Mọi vai trò nội bộ (không cấp cho tài khoản ngoài) |
| `GIAO_VIEC_XEM_DON_VI` | Xem mọi việc không riêng tư của đơn vị mình (theo `OrgUnit` của M19, gồm đơn vị con) | Trưởng đơn vị (gán theo người), Phòng nhân sự |
| `GIAO_VIEC_XEM_TOAN_CONG_TY` | Xem mọi việc kể cả riêng tư; thống kê toàn công ty | Ban giám đốc |
| `VIEC_DINH_KY_SUA` | Lập mẫu việc định kỳ cho người khác | Trưởng đơn vị, Chỉ huy trưởng, Giám đốc dự án, Ban giám đốc |
| `BAO_CAO_MAU_SUA` | Lập, sửa, bật tắt mẫu báo cáo định kỳ | Quản trị, Phòng nhân sự, Ban giám đốc |
| `BAO_CAO_XEM_TAT_CA` | Xem mọi kỳ báo cáo đã nộp và danh sách chưa nộp toàn công ty | Ban giám đốc |
| `KPI_CA_NHAN_XEM_TOAN_BO` | Xem bộ chỉ tiêu, các bước đánh giá cá nhân của mọi người; xuất kết quả | Phòng nhân sự, Ban giám đốc |
| `KPI_CA_NHAN_CAU_HINH` | Cấu hình `kpiCaNhan` (kỳ, bước, xếp loại, tỷ lệ phân bổ, bảng thưởng, quy chế) | Phòng nhân sự (bảng thưởng: Ban giám đốc duyệt qua M14) |

"Trưởng đơn vị" là người được gán làm trưởng ở `OrgUnit` (M19 thêm `OrgUnit.headEmployeeId` — mục 10). Quản lý trực tiếp đánh giá KPI, duyệt gia hạn của việc mình giao, xem việc của cấp dưới mà không cần quyền riêng (kiểm tra theo `managerId`).

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Công việc** — nhóm menu mới "Công việc" (không cần chọn dự án), hiện với mọi người dùng nội bộ:
   - *Việc của tôi*: `KpiRow` (quá hạn, đến hạn hôm nay, chờ tôi nhận, chờ tôi duyệt); thanh thẻ "Tôi làm / Tôi duyệt / Tôi giao / Tôi theo dõi"; danh sách gộp từ các nguồn, mỗi dòng có nhãn nguồn (Việc, Duyệt, Nhật ký, Nghiệm thu, Đề trình, Tồn tại, Chấm công, Nghỉ phép), hạn, dự án, nhãn trạng thái; lọc theo dự án, mức gấp. Trên điện thoại: danh sách thẻ gọn, nút "Nhận", "Cập nhật", "Báo xong" ngay trên thẻ (không dùng thao tác vuốt); vùng bấm 44px.
   - *Giao việc* (hộp thoại hoặc trang trên điện thoại): tiêu đề, người thực hiện (ô tìm người theo tên, đơn vị; ưu tiên cấp dưới và người cùng dự án), hạn, ưu tiên, dự án, người phối hợp/theo dõi, danh mục kiểm, tệp, riêng tư. Giao nhanh **từ màn hình của phân hệ khác**: nút "Giao việc" trên chi tiết tồn tại, hỏi đáp, đề trình, biên bản nghiệm thu, kỳ thanh toán, hợp đồng, máy (M13), cơ hội dự thầu (M17) — điền sẵn liên kết đối tượng và dự án.
   - *Chi tiết việc*: đầu trang (tiêu đề, trạng thái, hạn gốc/hạn hiệu lực, %, người giao, người thực hiện); nút theo trạng thái và quyền; danh mục kiểm; việc con; liên kết đối tượng; dòng thời gian sự kiện kèm bình luận và tệp; khối đánh giá.
   - *Bảng việc* của đơn vị/dự án (cho người có quyền xem): dạng cột theo trạng thái trên máy tính, danh sách trên điện thoại; lọc người, hạn, ưu tiên; thống kê đúng hạn theo người (bảng nhỏ).
   - *Việc định kỳ*: danh sách mẫu, lập/sửa, xem các việc đã sinh.
2. **Báo cáo định kỳ** (trong nhóm "Công việc"): *Báo cáo của tôi* (kỳ cần nộp, đã nộp, bị trả lại); *lập báo cáo* (các phần theo mẫu: phần tự động hiện bảng/số với "tính lúc …", phần viết tay `TextArea`, bảng kế hoạch kỳ sau có người và hạn); *báo cáo tôi nhận* (theo kỳ: đã nộp, chưa nộp, trễ; xem, nhận xét, trả lại); *mẫu báo cáo* (cho `BAO_CAO_MAU_SUA`: danh sách phần, kéo thứ tự bằng nút lên/xuống, xem trước với dữ liệu của một đối tượng).
3. **Chỉ tiêu** (mục menu M18) thêm thẻ **"Cá nhân"**: bảng bộ chỉ tiêu cá nhân theo kỳ và đơn vị (người, điểm tự đánh giá, điểm quản lý, điểm duyệt, xếp loại, bước hiện tại); chi tiết bộ cá nhân (dòng chỉ tiêu, giá trị, điểm theo từng bước cạnh nhau, minh chứng, điều chỉnh có lý do, khung Luồng duyệt của M14-3); "tạo bộ cho cả đơn vị" từ mẫu; bảng so sánh cá nhân – tập thể; cảnh báo tỷ lệ phân bổ xếp loại; dải "chưa gắn quy chế" khi chưa cấu hình PL-63.
4. Trang **"Của tôi"** (M19) thêm khối: việc quá hạn và đến hạn, báo cáo cần nộp, KPI kỳ này (điểm tạm tính, bước đang chờ, nút tự đánh giá).
5. **Cấu hình công việc và KPI cá nhân**: `giaoViec` (tự nhận khi quản lý giao, giờ chờ nhận, ngày chờ duyệt, tự hoàn thành, mốc nhắc, ngày nghỉ dự phòng khi chưa có lịch M19), `kpiCaNhan`.
6. Trung tâm nhắc hạn thêm loại "Công việc" (`CONG_VIEC`); thanh trên có biểu tượng "Việc của tôi" kèm số mục quá hạn + đến hạn hôm nay.

## 7. Kiểm thử bắt buộc
1. Luồng việc: giao cho người khác → `CHO_NHAN`; nhận → `DA_NHAN`; từ chối bắt buộc lý do; quản lý trực tiếp giao thì tự nhận (cấu hình mặc định) và người nhận không từ chối được; giao cho chính mình thì `DA_NHAN` và không cần duyệt kết quả; mọi thao tác sinh đúng một sự kiện, sự kiện không sửa xóa được.
2. Gia hạn: duyệt thì hạn hiệu lực đổi, hạn gốc giữ nguyên, số lần gia hạn tăng; không duyệt thì giữ hạn; không ai khác người giao duyệt được.
3. Báo xong và duyệt: việc cha còn việc con mở không báo xong được; danh mục kiểm chưa xong phải ghi lý do; duyệt kết quả bắt buộc điểm chất lượng 1–5; trả lại đưa về `DANG_LAM`; người thực hiện không tự duyệt, không tự đánh giá.
4. Số ngày trễ: tính theo lịch làm việc từ thời điểm báo xong của lần được duyệt so với hạn hiệu lực; người giao duyệt chậm không làm tăng số ngày trễ; thời gian `TAM_DUNG` không tính trễ; không có ô nhập tay số ngày trễ.
5. Tự hoàn thành: chờ duyệt quá 2N ngày làm việc thì việc tự `HOAN_THANH`, không có điểm chất lượng và bị bỏ qua khi tính `DIEM_CHAT_LUONG_VIEC`.
6. Nhắc `CONG_VIEC`: mốc trước hạn, trong ngày, quá hạn không trùng (khóa chống trùng); quá 5 việc quá hạn thì gộp tóm tắt hằng ngày; việc không gắn dự án vẫn nhắc được; người theo dõi tắt nhắc thì không nhận.
7. Việc định kỳ: mỗi mẫu mỗi kỳ đúng một việc kể cả khi tiến trình chạy hai lần; máy chủ ngừng nhiều kỳ chỉ sinh bù tối đa 1 kỳ; người thực hiện nghỉ việc thì ngừng sinh và nhắc người giao.
8. Quyền xem: người ngoài (không liên quan, không thuộc chuỗi quản lý, không có vai trò ở dự án) không thấy việc qua API danh sách và chi tiết; việc riêng tư chỉ người liên quan và `GIAO_VIEC_XEM_TOAN_CONG_TY` thấy; quản lý cấp trên hai bậc thấy việc của cấp dưới; tài khoản ngoài bị chặn mọi đường dẫn M20; liên kết tới đối tượng người đó không có quyền xem chỉ hiện nhãn.
9. Việc của tôi: gộp đúng mục từ các nguồn đã khai (dữ liệu giả có kỳ thanh toán chờ duyệt, nhật ký chờ xác nhận, tồn tại chờ đóng, việc M20); mỗi nguồn chỉ trả mục người đó có quyền xử lý; một nguồn ném lỗi thì các nguồn khác vẫn trả và có ghi chú lỗi.
10. KPI cá nhân: chỉ tiêu `VIEC_DUNG_HAN`, `VIEC_HOAN_THANH_KY`, `DIEM_CHAT_LUONG_VIEC`, `BAO_CAO_DUNG_HAN` khớp bộ số giả lập tính tay, bấm số ra đúng danh sách việc/báo cáo; việc tự giao không tính khi cấu hình tắt; chốt kỳ chụp giá trị, sửa số gốc sau chốt không đổi kết quả (dùng lại cơ chế M18).
11. Bước đánh giá: các bước tự đánh giá, quản lý, duyệt lưu riêng, không ghi đè; người được đánh giá không duyệt, không điều chỉnh bộ của mình; người không phải quản lý trực tiếp (và không được chỉ định) không ghi bước quản lý; chỉ tiêu tự động chỉ đổi qua điều chỉnh có lý do và giữ số máy tính.
12. Xếp loại và thưởng: bảng xếp loại trống thì chỉ có điểm; tỷ lệ phân bổ vượt khuyến nghị chỉ cảnh báo; "lấy gợi ý thưởng từ KPI" ghi đúng giá trị theo bảng thưởng vào thành phần lương M19 với nguồn đúng (gợi ý hay tính), sửa được có lý do; bảng thưởng trống thì không có nút (cần M19-5).
13. PL-63 và PL-17: quy chế trống thì màn hình KPI cá nhân có dải "chỉ để tham khảo"; xem bộ KPI cá nhân của người khác và xuất kết quả ghi `AccessLog` nhóm `HO_SO_NHAN_SU`; người theo dự án không có quyền không thấy bộ cá nhân của người cùng dự án.
14. Báo cáo định kỳ: mỗi mẫu, đối tượng, kỳ đúng một bản; phần bắt buộc trống không nộp được; nộp chụp số liệu (đổi số gốc sau khi nộp không đổi báo cáo đã nộp); nộp sau hạn đánh dấu trễ, trả lại rồi nộp lại vẫn tính theo lần nộp đầu; kế hoạch kỳ sau tạo đúng việc nguồn `BAO_CAO`; số tiền trong phần tự động là `null` với người nhận không có quyền xem tiền.
15. Giao diện: "Việc của tôi", giao việc, chi tiết việc, lập báo cáo không tràn ngang ở 390px; nút trên thẻ việc theo đúng trạng thái và quyền; nháp báo cáo lưu trong máy khi mất mạng và tự gửi khi có mạng.

## 8. Chia việc
M20-1 giao việc — dữ liệu và API: việc, việc con, người liên quan, danh mục kiểm, liên kết đối tượng (hằng loại + hàm quyền), luồng trạng thái, sự kiện chỉ thêm, gia hạn, báo xong, duyệt kết quả, đánh giá việc, số ngày trễ theo lịch, tạm dừng, tự hoàn thành, quyền xem (người liên quan, chuỗi quản lý, dự án, riêng tư), quyền mới, cấu hình `giaoViec` · M20-2 nhắc và việc định kỳ, "Việc của tôi": loại nhắc `CONG_VIEC` (sửa `ReminderNotification.projectId` thành tùy chọn), tóm tắt hằng ngày, mẫu việc định kỳ và tiến trình sinh, bộ đăng ký nguồn việc với các nguồn đang có (M2, M3, M4, M9, M10; M13, M14, M19 tự khai khi có) · M20-3 màn hình công việc: Việc của tôi (web, điện thoại), giao việc, chi tiết việc, bảng việc đơn vị/dự án, việc định kỳ, nút "Giao việc" ở các màn hình chi tiết của phân hệ khác, biểu tượng ở thanh trên, cấu hình `giaoViec` · M20-4 báo cáo định kỳ — dữ liệu và API: mẫu và phần (hàm đọc số liệu của phân hệ gốc, che theo người xem), tiến trình tạo kỳ, lập, nộp chụp số liệu, xem, nhận xét, trả lại, trễ, kế hoạch kỳ sau thành việc, khối tham khảo của đơn vị, nhắc · M20-5 màn hình báo cáo định kỳ (của tôi, lập có lưu nháp khi mất mạng, tôi nhận, mẫu có xem trước) · M20-6 KPI cá nhân và tập thể — dữ liệu và API trên khung M18 (cần M18-1, M19-1): đối tượng `CA_NHAN`, chỉ tiêu tự động mới, dùng chỉ tiêu tập thể trong bộ cá nhân, mẫu theo chức danh, tạo bộ cho cả đơn vị, ba bước đánh giá, duyệt M14 loại `KPI`, xếp loại, tỷ lệ phân bổ, quy chế PL-63, che và nhật ký truy cập, gợi ý thưởng sang thành phần lương M19 (phần nối cần M19-5) · M20-7 màn hình KPI cá nhân (thẻ Cá nhân trong Chỉ tiêu, chi tiết bộ có điểm từng bước, so sánh cá nhân – tập thể), khối trên trang Của tôi, cấu hình `kpiCaNhan`, dữ liệu giả lập M20. Thứ tự: M20-1 → M20-2 → M20-3; M20-4 cần M20-1; M20-6 cần M18-1 và M19-1; M20-7 cần M20-6 và M18-2.

## 9. Điểm cần 368 xác nhận
1. Ai được giao việc cho ai: mọi người cho mọi người (mặc định, người nhận được từ chối) hay chỉ cấp trên cho cấp dưới; việc quản lý trực tiếp giao có được từ chối không (mặc định không, chỉ xin gia hạn).
2. Người giao không duyệt kết quả sau bao lâu thì việc tự hoàn thành (mặc định 6 ngày làm việc) — hay không bao giờ tự hoàn thành.
3. Thang điểm chất lượng việc 1–5 có hợp không; có cần thêm tiêu chí khác (thái độ, phối hợp) không.
4. **KPI cá nhân**: kỳ đánh giá (tháng, quý, năm — mặc định quý); có bước nhân viên tự đánh giá không; ai duyệt cuối; bộ chỉ tiêu mẫu theo chức danh (chỉ huy trưởng, kỹ sư hiện trường, kế toán, thủ kho…); bảng xếp loại và tỷ lệ phân bổ (nếu có).
5. **Quy chế đánh giá và quy chế thưởng** hiện hành của 368 (số, ngày ban hành, tệp — PL-63); thưởng theo KPI tính bằng hệ số hay số tiền; trả theo kỳ lương nào.
6. **Báo cáo định kỳ** đang dùng: báo cáo tuần của ban chỉ huy, báo cáo tháng của phòng ban, báo cáo giao ban — gửi ai, hạn nộp (thứ mấy, mấy giờ), nội dung các mục; có báo cáo nào gửi chủ đầu tư không (nếu có thì để DS khác, M20 chỉ báo cáo nội bộ).
7. Đơn vị nào có trưởng đơn vị; ai là quản lý trực tiếp của chỉ huy trưởng (giám đốc dự án hay ban giám đốc).
8. Có muốn nhận nhắc việc qua Zalo hoặc thư điện tử không (cần kênh gửi; hiện chỉ trong ứng dụng).
9. Thời hạn lưu dữ liệu đánh giá việc, KPI cá nhân của người đã nghỉ (PL-17 — pháp chế).

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/46` M7: `ReminderNotification.projectId` thành tùy chọn để nhắc việc không gắn dự án (màn hình nhắc hạn lọc theo dự án đang chọn hiện thêm nhóm "Không gắn dự án"); thêm loại nhắc `CONG_VIEC` — làm trong M20-2. M8: đường dẫn xem, xuất KPI cá nhân của người khác khai báo vào `sensitive-routes.ts` nhóm `HO_SO_NHAN_SU` — M20-6; M8-3 (bảng kê dữ liệu cá nhân) liệt kê các bảng của M20 — ghi chú cho M8-3.
- `docs/51` M18: `KpiDefinition`, `KpiScorecard`, `KpiTemplate` thêm đối tượng `CA_NHAN` (`employeeId`); hàm của `NHAT_KY_DUNG_HAN`, `TON_TAI_DONG_DUNG_HAN`, `DE_TRINH_DUNG_HAN` nhận thêm tham số lọc theo người; M18 nhắc "KPI cá nhân (DS-6) sẽ gắn PL-17" — đã gắn ở mục 4.8, 4.9 — làm trong M20-6. M14: thêm loại chứng từ `KPI` (bảng mặc định: trưởng đơn vị; với trưởng đơn vị và chỉ huy trưởng: ban giám đốc) và loại `BANG_THUONG_KPI` cho bảng thưởng — M20-6; "Chờ tôi duyệt" của M14-3 khai làm nguồn việc — M20-2 (nếu M14-3 làm trước thì M14-3 tự khai).
- `docs/52` M19: `OrgUnit` thêm `headEmployeeId` (trưởng đơn vị) — làm trong M20-1 nếu M19 chưa thêm; thành phần lương nhận nguồn `KPI` — M20-6; trang "Của tôi" thêm khối việc, báo cáo, KPI — M20-7; đơn nghỉ, bảng công chờ duyệt khai làm nguồn việc — M19 tự khai khi làm M19-4 nếu M20-2 đã xong, nếu chưa thì M20-2 khai.
- `docs/49` M13, `docs/45` M9, `docs/42` M3, `docs/43` M4, `docs/46` M10, `docs/41` M2: mỗi phân hệ khai hàm `pendingFor(user)` vào bộ đăng ký nguồn việc — các phân hệ đã có làm trong M20-2; các phân hệ làm sau tự khai. Nút "Giao việc" trên màn hình chi tiết của các phân hệ — M20-3.
- `docs/60`: đề xuất thêm mục "Việc" vào thanh dưới điện thoại (thay hoặc bên cạnh "Nhắc hạn") — luồng B không sửa `docs/60`; M20-3 chỉ thêm biểu tượng "Việc của tôi" ở thanh trên và mục trong phần "Thêm", để anh Cao Thắng quyết việc đổi thanh dưới.
- DS-8 (trợ lý AI): tóm tắt báo cáo định kỳ, gợi ý việc từ nhật ký, tồn tại — qua lớp AI, đăng ký sổ chức năng AI; M20 để sẵn phần `VIET_TAY` nhận văn bản đề xuất (người xem lại rồi mới lưu).
- `docs/10`: thêm đề xuất PL-63 (đã thêm trong việc DS-6).
