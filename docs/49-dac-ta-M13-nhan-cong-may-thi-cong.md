# Đặc tả M13 — Nhân công, chấm công công trình và máy thi công

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-3). Nguồn: HR-02 (chấm công theo ca, theo dự án), EQP-01, EQP-02 (điều máy giữa công trình, ca máy, nhiên liệu, phân bổ chi phí) của ma trận v1.3 (`docs/11`); bổ sung 27/11 sau khi học chức năng phần mềm cầu đường của Mỹ (thẻ chấm công theo tổ đội, máy thi công là mảng riêng, bảng điều phối người và máy). Chỉ học chức năng, không chép giao diện hay câu chữ. Phần lớn là quản trị nội bộ; chỗ nào chạm quy định thì gắn mã và để `CHUA-DOI-CHIEU`. EQP-04 (chấm chuyến xe vận chuyển) và trạm trộn để DS-4; hồ sơ nhân sự, hợp đồng lao động, bảng lương để DS-5; an toàn lao động và thẻ an toàn để DS-9.

## 1. Mục tiêu
- Đội trưởng nhập **thẻ chấm công của tổ** mỗi ngày trên điện thoại, kể cả khi mất mạng: ai làm, bao nhiêu giờ, **giờ đó dành cho dòng công việc/BOQ nào**, máy nào chạy bao nhiêu giờ cho việc gì. Chỉ huy trưởng duyệt. Số liệu đã duyệt là nguồn cho chi phí nhân công, máy (sổ chi phí M12), năng suất và giá thành theo ngày (DS-7), đối chiếu camera (DS-10).
- Có **mảng máy thi công riêng**: hồ sơ từng máy (của 368 hoặc thuê), đồng hồ giờ máy, nhiên liệu, bảo dưỡng định kỳ theo giờ máy, lệnh sửa chữa từ lúc báo hỏng đến lúc xong, máy thuê có ngày thuê – ngày trả và cảnh báo máy thuê nằm không.
- Có **bảng điều phối người và máy** giữa các công trường nhìn trước 2–4 tuần; hiện trường xem được ai và máy nào sắp về, máy nào sắp bị điều đi.

## 2. Phạm vi
- Có: tổ đội, danh sách công nhân tối giản (đủ để chấm công), thẻ chấm công theo tổ – ngày – ca có chia giờ theo dòng công việc, giờ máy trên cùng thẻ, duyệt, bảng công tháng theo dự án và xuất Excel; hồ sơ máy toàn công ty, đồng hồ giờ máy, kiểm định gắn máy (nối M7), nhiên liệu, định mức tiêu hao, bảo dưỡng định kỳ, lệnh sửa chữa, máy thuê; điều động người và máy theo khoảng ngày, bảng điều phối, cảnh báo trùng lịch; ghi chi phí nhân công, máy vào sổ chi phí M12; gợi ý phần nhân lực, thiết bị của nhật ký M2 từ thẻ đã duyệt.
- Không có ở bản này: hồ sơ nhân sự đầy đủ, hợp đồng lao động, bảng lương, bảo hiểm xã hội (DS-5 — sẽ nối vào bảng công nhân của M13, không tạo bảng thứ hai); chấm công văn phòng (DS-5); chấm công bằng khuôn mặt, vân tay hay GPS bắt buộc (không làm; chỉ ghi tọa độ nếu điện thoại cho phép, như ảnh nhật ký); khấu hao máy theo kế toán (kết nối kế toán ở DS-4); chấm chuyến xe và phiếu cân trạm trộn (DS-4); tự xếp lịch điều phối tối ưu (chỉ cảnh báo trùng, người quyết); đọc thiết bị định vị, cảm biến giờ máy gắn trên máy (để đợt sau, dữ liệu vào cùng bảng đồng hồ giờ máy với nguồn `THIET_BI`).

## 3. Dữ liệu
Tên gợi ý; tiền `BigInt` đồng, khối lượng và giờ `Decimal(20,4)` (giờ ghi đến 0,25 giờ trên màn hình), tỷ lệ phần vạn (mục 4.2 `docs/40`). Mọi bảng có `projectId` khi thuộc dự án để đi qua lớp lọc phạm vi dự án có sẵn.

### 3.1 Tổ đội và công nhân
- **Tổ đội** (`Crew`): mã, tên, loại (`CUA_368`, `THAU_PHU`, `KHOAN` — tổ nhận khoán), đối tác (`Partner` vai trò `THAU_PHU`, bắt buộc khi loại `THAU_PHU`), tổ trưởng (người dùng, tùy chọn), cách ghi chi phí (`THEO_CONG` mặc định với tổ của 368; `KHONG_GHI` mặc định với tổ thầu phụ và tổ khoán — chi phí của họ đi qua hợp đồng giao thầu M4 hoặc hợp đồng khoán, tránh tính hai lần), trạng thái. Tổ đội là danh mục toàn công ty; dự án nào đang dùng tổ nào do điều động (mục 3.4) quyết định.
- **Công nhân** (`Worker`): mã, họ tên, tổ đội hiện tại, nghề (cấu hình, ví dụ thợ cốp pha, thợ sắt, thợ bê tông, lái máy, phụ), bậc (tùy chọn), loại (`BIEN_CHE`, `THOI_VU`, `THAU_PHU`), có chứng chỉ vận hành máy nào (danh sách loại máy, kèm số và hạn chứng chỉ — dữ liệu nhập, phần mềm không tự suy; liên quan đề xuất PL-54), ngày vào, ngày nghỉ, trạng thái, `employeeId` để trống (DS-5 sẽ nối với hồ sơ nhân sự). **Không** lưu số căn cước, số tài khoản, số điện thoại trong bảng này (CLAUDE.md; PL-17); dữ liệu giả lập chỉ ở `data/gia-lap/`.
- **Đơn giá công nội bộ** (`LaborRate`, có hiệu lực từ ngày): theo nghề × bậc (mặc định) hoặc riêng một công nhân (ghi đè), đồng/công. Đây là **đơn giá quản trị để tính chi phí**, không phải tiền lương trả cho người lao động (bảng lương là DS-5). Chỉ người có `DON_GIA_NOI_BO_XEM` xem và sửa.

### 3.2 Thẻ chấm công
- **Thẻ chấm công** (`Timesheet`): dự án, ngày, ca (dùng lại `DiaryShift` của M2), tổ đội, người lập, trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `TU_CHOI`), lần gửi (`round`, như nhật ký), người duyệt, thời điểm duyệt, lý do từ chối, khóa đồng bộ do máy khách sinh (`syncKey`, duy nhất — chống ghi trùng khi gửi lại, như `SiteDiary`), tọa độ lúc lập (tùy chọn), ghi chú. Mỗi dự án, ngày, ca, tổ chỉ một thẻ đang hiệu lực. Thẻ đã duyệt không sửa đè; **đính chính** tạo thẻ mới trỏ về thẻ cũ (`correctsTimesheetId`, lý do), cần duyệt lại — cùng cách của nhật ký M2.
- **Dòng công nhân** (`TimesheetWorker`): thẻ, công nhân, có mặt (`CO_MAT`, `VANG_CO_PHEP`, `VANG_KHONG_PHEP`, `NGHI_OM`, `DIEU_DI` — đang được điều sang chỗ khác), giờ vào, giờ ra (tùy chọn), tổng giờ thường, tổng giờ làm thêm, ghi chú.
- **Phân bổ giờ công** (`TimesheetLaborLine`): thẻ, công nhân, **dòng công việc**: hạng mục WBS (`WbsNode`), dòng BOQ (`boqLineKey`, tùy chọn), công việc tiến độ (`ScheduleTask` của M12, tùy chọn), mô tả ngắn; giờ thường, giờ làm thêm. Tổng phân bổ của một công nhân phải bằng tổng giờ của dòng công nhân (mục 4.2). Có thể ghi cả tổ cùng một dòng công việc bằng một thao tác (màn hình chia đều hoặc gán cùng giờ cho người được chọn).
- **Giờ máy trên thẻ** (`TimesheetMachineLine`): thẻ, máy (`Machine`), người vận hành (công nhân, tùy chọn), dòng công việc (như trên), số đồng hồ đầu ca, cuối ca (tùy chọn), giờ máy chạy, giờ máy chờ (có mặt ở công trường nhưng không chạy, kèm lý do: chờ việc, chờ vật tư, thời tiết, hỏng), ghi chú. Một máy trong một ca có thể có nhiều dòng (chạy cho nhiều việc).
- **Khối lượng trong ngày** (tùy chọn, `TimesheetQuantity`): dòng công việc, khối lượng tổ làm được trong ca. **Không** thay nhật ký: khối lượng chính thức vẫn là nhật ký đã xác nhận (M2). Số trên thẻ dùng để tính năng suất của tổ khi một dòng BOQ có nhiều tổ cùng làm; khi thẻ duyệt mà nhật ký cùng ngày chưa có dòng đó thì màn hình nhật ký gợi ý (mục 4.8).

### 3.3 Máy thi công
- **Máy** (`Machine`): mã (duy nhất toàn công ty), tên, loại máy (cấu hình, ví dụ máy đào, máy lu, cần cẩu, ô tô tự đổ, trạm phát điện), hãng, đời, biển số hoặc số khung/số máy (tùy chọn), sở hữu (`CUA_368`, `THUE`), cách đo (`GIO_MAY` theo đồng hồ, `CA` — máy không có đồng hồ thì chấm theo ca, `KM` cho xe), định mức tiêu hao nhiên liệu (lít/giờ hoặc lít/ca hoặc lít/100 km, **368 nhập theo tài liệu máy hoặc thực tế**, phần mềm không có định mức mặc định), loại nhiên liệu (vật tư trong danh mục `Material` của M9), đơn giá giờ máy nội bộ (`MachineRate`, có hiệu lực từ ngày, đồng/giờ hoặc đồng/ca, có cờ "đã gồm nhiên liệu" mặc định **không**), trạng thái (`SAN_SANG`, `DANG_LAM`, `HONG`, `DANG_SUA`, `NGUNG_DUNG`, `DA_TRA` cho máy thuê), dự án đang ở (tính từ điều động, mục 3.4), ghi chú.
- **Đồng hồ giờ máy** (`MachineMeterReading`): máy, thời điểm, số đồng hồ (giờ hoặc km), nguồn (`THE_CHAM_CONG`, `NHIEN_LIEU`, `SUA_CHUA`, `NHAP_TAY`, sau này `THIET_BI`), mã bản ghi nguồn. Chỉ thêm, không sửa; số nhỏ hơn số trước là cảnh báo (thay đồng hồ thì ghi tay kèm lý do "thay đồng hồ", tính lại từ mốc mới).
- **Kiểm định của máy**: dùng lại bảng `EquipmentInspection` của M7 — thêm cột `machineId` (tùy chọn), `equipmentId` thành tùy chọn, ràng buộc đúng một trong hai có giá trị. Thiết bị của công trường (`Equipment` của M7) giữ cho những thứ không phải máy thi công của 368 (thiết bị thầu phụ, giàn giáo, thiết bị nâng nhỏ). Máy có cờ "thuộc diện kiểm định" như `Equipment.requiresInspection`.
- **Nhiên liệu** (`FuelLog`): máy, dự án, ngày, số lượng (lít), nguồn (`KHO` — có tham chiếu dòng phiếu xuất kho M9; `NGOAI` — đổ tại cây xăng, có chứng từ tham chiếu và số tiền), số đồng hồ lúc đổ (khuyến khích), người ghi, ảnh (tùy chọn, dùng `Attachment`).
- **Kế hoạch bảo dưỡng** (`MaintenancePlan`): máy (hoặc loại máy — áp cho mọi máy loại đó), tên việc (ví dụ thay dầu máy, thay lọc), chu kỳ theo giờ máy và/hoặc theo ngày (cái nào đến trước), báo trước (giờ hoặc ngày, mặc định 10% chu kỳ), lần làm gần nhất (giờ máy, ngày — tự cập nhật khi lệnh bảo dưỡng xong).
- **Lệnh sửa chữa, bảo dưỡng** (`WorkOrder`): số lệnh, máy, dự án (nơi máy đang ở), loại (`SUA_CHUA` — hỏng đột xuất, `BAO_DUONG` — từ kế hoạch), mô tả hỏng, mức độ (`DUNG_MAY` — máy không làm được, `VAN_CHAY` — còn làm được), người báo, ảnh, trạng thái (`MOI`, `DA_DUYET`, `DANG_SUA`, `CHO_PHU_TUNG`, `XONG`, `DONG`, `HUY`), người được giao (thợ của 368 hoặc đơn vị sửa ngoài — đối tác), thời điểm bắt đầu và xong, số đồng hồ lúc xong, kết quả, chi phí ngoài (số tiền, chứng từ — đi qua hóa đơn nhà cung cấp M9-4 nếu có hóa đơn), phụ tùng (dòng phiếu xuất kho M9 gắn lệnh), lịch sử đổi trạng thái (ai, khi nào).
- **Hợp đồng thuê máy** (`MachineRental`): máy (sở hữu `THUE`), đơn vị cho thuê (`Partner` vai trò `NHA_CUNG_CAP`), dự án, số hợp đồng hoặc đơn mua (tùy chọn gắn `PurchaseOrder` của M9-3 nếu 368 thuê qua đơn mua), ngày nhận máy, ngày trả dự kiến, ngày trả thực tế, đơn giá và đơn vị tính (`GIO`, `CA`, `NGAY`, `THANG`), mức tối thiểu (ví dụ tối thiểu 8 giờ/ngày hoặc 26 ngày/tháng — nhập theo hợp đồng thuê), có gồm người lái, nhiên liệu không, tệp hợp đồng (`Attachment`).

### 3.4 Điều động và điều phối
- **Điều động** (`ResourceAssignment`): đối tượng (`MAY` + `machineId`, `TO_DOI` + `crewId`, hoặc `CONG_NHAN` + `workerId` — điều lẻ người), dự án đến, từ ngày, đến ngày (dự kiến; có thể để trống = chưa biết), trạng thái (`KE_HOACH`, `XAC_NHAN`, `DANG_O`, `KET_THUC`, `HUY`), người lập, ghi chú (ví dụ "về làm mố M2"), chi phí vận chuyển máy (tùy chọn, ghi sổ chi phí của dự án đến, khoản mục `MTC`).
- Nơi một máy, tổ, công nhân đang ở tại ngày X = điều động `XAC_NHAN` hoặc `DANG_O` phủ ngày X. Không lưu riêng "dự án hiện tại" để khỏi lệch.
- **Cấu hình** `AppSetting` khóa `chamCong`: số giờ một công (mặc định 8), giờ tối đa một người một ca để chặn nhập nhầm (mặc định 24 — chỉ chặn số vô lý, không phải giới hạn pháp lý), bước giờ (0,25), hệ số chi phí giờ làm thêm (mặc định 1,0 tức tính như giờ thường cho đến khi 368 nhập — mục 4.3), danh mục nghề, lý do vắng, lý do máy chờ, thẻ chưa duyệt quá N ngày thì nhắc (mặc định 2). Khóa `mayThiCong`: danh mục loại máy, ngưỡng lệch tiêu hao (mặc định 15%), số ngày liên tiếp không có giờ máy thì coi là "nằm không" (mặc định 3 ngày làm việc), báo trước ngày trả máy thuê (mặc định 7 ngày), tầm nhìn bảng điều phối (mặc định 4 tuần).

## 4. Quy tắc

### 4.1 Lập và đồng bộ thẻ chấm công
- Đội trưởng chọn tổ (chỉ tổ mình phụ trách, hoặc mọi tổ nếu là chỉ huy trưởng), ngày, ca; danh sách công nhân tự điền sẵn từ những người của tổ đang được điều động ở dự án ngày đó; thêm được người lẻ đang ở dự án.
- Danh sách dòng công việc để chọn: dòng BOQ của hợp đồng nhận thầu của dự án và hạng mục WBS (như màn hình lập nhật ký M2), có ô tìm; công việc tiến độ M12 nếu đã có. Ưu tiên hiện các dòng tổ đã chấm trong 7 ngày gần nhất.
- **Làm được khi mất mạng**: dùng lại cách của nhật ký (`app/web/src/diary/queue.ts`, `cache.ts`): nháp lưu trong máy, danh mục (công nhân, máy, dòng công việc) lưu đệm khi có mạng, tự gửi khi có mạng, khóa đồng bộ chống trùng, xung đột (máy chủ đã có thẻ khác cùng dự án, ngày, ca, tổ) thì giữ cả hai bản và báo người lập chọn. Nháp gắn với người lập. Luồng A tách phần hàng đợi dùng chung thành mô-đun chung nếu cần, không chép hai lần.
- Gửi duyệt thì kiểm tra (mục 4.2); lỗi chặn trả về theo dòng bằng tiếng Việt.

### 4.2 Kiểm tra trên thẻ
- Chặn: tổng phân bổ giờ công của một công nhân khác tổng giờ của người đó (sai lệch cho phép 0); giờ âm; giờ một người một ca vượt mức chặn cấu hình; công nhân vắng mà có giờ; cùng một công nhân có giờ ở hai thẻ chồng ca cùng ngày (khác dự án cũng tính) — trừ khi hai thẻ khác ca.
- Cảnh báo (vẫn gửi được): công nhân không được điều động ở dự án ngày đó; máy không được điều động ở dự án ngày đó; máy đang `HONG`, `DANG_SUA` mà có giờ chạy; máy hết hạn kiểm định (PL-11, theo trung tâm nhắc hạn M7 — chỉ cảnh báo vì PL-11 chưa được pháp chế xác nhận; không bật `CHAN`); người vận hành không có chứng chỉ cho loại máy đó hoặc chứng chỉ hết hạn (đề xuất PL-54); giờ máy chạy lệch số đồng hồ (cuối − đầu) quá 0,5 giờ; dòng BOQ đang bị lệnh dừng thi công (M2, PL-08); giờ làm thêm vượt ngưỡng pháp lý (mục 4.3).
- Mọi cảnh báo pháp lý ghi vào `LegalCheckResult` như các phân hệ khác.

### 4.3 Giờ làm thêm (đề xuất PL-52)
- Phần mềm **không** tự đặt giới hạn giờ làm thêm hay tỷ lệ trả thêm theo trí nhớ. Nạp sẵn quy tắc `PL-52` trong bộ quy tắc pháp lý, mức `CANH_BAO`, trạng thái `CHUA-DOI-CHIEU`, tham số: giới hạn giờ làm thêm theo ngày, theo tháng, theo năm, **để trống**. Tham số trống thì quy tắc không đánh giá và màn hình ghi "chưa có ngưỡng giờ làm thêm — chờ pháp chế nhập". Khi pháp chế nhập ngưỡng (có căn cứ), thẻ chấm công và bảng công tháng cảnh báo người vượt. Không chặn.
- Hệ số chi phí giờ làm thêm (để tính chi phí quản trị) là cấu hình `chamCong` của 368, mặc định 1,0, ghi rõ trên màn hình cấu hình "do 368 nhập, không phải mức trả lương theo luật".

### 4.4 Duyệt và quy đổi
- Chỉ huy trưởng (quyền `CHAM_CONG_DUYET`) duyệt hoặc từ chối có lý do; người lập không tự duyệt. Duyệt một thẻ hay duyệt nhiều thẻ cùng ngày một lần.
- **Công** của một dòng = giờ ÷ số giờ một công (cấu hình), lưu `Decimal(20,4)`, không làm tròn khi lưu. Bảng công tháng hiện công làm tròn hai chữ số lẻ khi hiển thị.
- Duyệt thẻ thì: ghi số đồng hồ cuối ca vào `MachineMeterReading` (nguồn `THE_CHAM_CONG`); ghi chi phí vào sổ M12 (mục 4.9); cập nhật lần cuối có giờ của máy (để tính nằm không). Đính chính thẻ đã duyệt: khi thẻ mới được duyệt thì ghi bút toán đảo của thẻ cũ rồi bút toán của thẻ mới, trong cùng giao dịch.

### 4.5 Nhiên liệu và tiêu hao
- Xuất kho nhiên liệu cho máy: thêm đối tượng xuất mới `MAY_THI_CONG` vào `StockIssueTarget` của M9 và cột `machineId` ở phiếu xuất; ghi sổ phiếu xuất thì tự tạo `FuelLog` nguồn `KHO` (một dòng phiếu là một lần đổ). Không tạo luồng kho riêng cho nhiên liệu.
- Đổ ngoài: ghi `FuelLog` nguồn `NGOAI` trên điện thoại; tiền đi qua hóa đơn nhà cung cấp (M9-4) hoặc ghi tay sổ chi phí (M12) — M13 không ghi tiền nhiên liệu đổ ngoài vào sổ để tránh trùng; chỉ lưu số lít để đối chiếu.
- **Tiêu hao thực tế** của máy trong khoảng ngày = tổng lít ÷ tổng giờ máy chạy (đã duyệt) cùng khoảng (hoặc ÷ số ca, ÷ km theo cách đo). So với định mức của máy: lệch quá ngưỡng (mặc định ±15%) thì cảnh báo "tiêu hao bất thường" vào trung tâm nhắc hạn loại mới `MAY_THI_CONG` cho chỉ huy trưởng và phòng thiết bị. Máy chưa có định mức: không đánh giá, hiện "chưa có định mức". Đây là phép chia do phần mềm chọn để đối chiếu, ghi rõ trên màn hình; không phải định mức nhà nước.

### 4.6 Bảo dưỡng và sửa chữa
- Kế hoạch bảo dưỡng: đến hạn khi giờ máy hiện tại − giờ lần làm gần nhất ≥ chu kỳ, hoặc số ngày ≥ chu kỳ ngày. Sắp đến hạn theo mức báo trước. Đến hạn thì tự tạo lệnh `BAO_DUONG` ở trạng thái `MOI` (một kế hoạch chỉ một lệnh mở) và nhắc loại `MAY_THI_CONG`.
- Lệnh sửa chữa: ai cũng báo hỏng được từ điện thoại (kèm ảnh); mức `DUNG_MAY` thì máy chuyển `HONG` ngay. Phòng thiết bị duyệt và giao người; `DANG_SUA` → máy `DANG_SUA`; `XONG` bắt buộc ghi số đồng hồ, kết quả; máy về `SAN_SANG` (hoặc `DANG_LAM` nếu đang được điều động). Thời gian dừng máy = từ lúc báo `DUNG_MAY` đến lúc `XONG`, tính vào báo cáo máy.
- Phụ tùng: dòng phiếu xuất kho M9 có đối tượng `MAY_THI_CONG`, gắn `workOrderId` (cột mới, tùy chọn).
- Lệnh `MOI` hoặc `CHO_PHU_TUNG` quá N ngày (mặc định 3) thì nhắc.

### 4.7 Máy thuê
- Nhắc trước ngày trả dự kiến (mặc định 7 ngày) và khi quá ngày trả mà chưa ghi trả: loại nhắc `MAY_THI_CONG`.
- **Máy thuê nằm không**: máy thuê còn trong thời gian thuê mà số ngày làm việc liên tiếp không có giờ chạy đã duyệt ≥ ngưỡng (mặc định 3) → cảnh báo đỏ ở trung tâm nhắc hạn và trên bảng điều phối, kèm số tiền thuê ước tính đã trả cho những ngày không chạy (đơn giá × số ngày, chỉ với đơn vị tính `NGAY`, `THANG`; hiển thị cho người có `DON_GIA_NOI_BO_XEM`).
- **Đối chiếu hóa đơn thuê**: khi nhập hóa đơn nhà cung cấp (M9-4) gắn hợp đồng thuê máy, màn hình hiện "giá trị theo chấm công" = số giờ/ca/ngày đã duyệt trong kỳ × đơn giá (áp mức tối thiểu của hợp đồng) cạnh số tiền hóa đơn; lệch thì cảnh báo, không chặn. Chi phí thuê vào sổ chi phí M12 **qua hóa đơn nhà cung cấp** (khoản mục `MTC` theo ánh xạ), M13 không ghi riêng tiền thuê để tránh tính hai lần.
- Ghi trả máy: trạng thái `DA_TRA`, kết thúc điều động.

### 4.8 Nối nhật ký thi công (M2)
- Khi lập nhật ký ngày X, ca Y, nút "Lấy từ chấm công" điền phần nhân lực (số người theo tổ, `partnerId` của tổ thầu phụ) và thiết bị (máy, số giờ) từ các thẻ **đã duyệt** cùng dự án, ngày, ca vào `SiteDiaryResource`. Người lập sửa được; chỉ là gợi ý, không bắt buộc.
- Màn hình xác nhận nhật ký hiện lệch giữa số người trong nhật ký và số người có mặt trên thẻ đã duyệt (chỉ hiện, không chặn).

### 4.9 Ghi chi phí vào sổ M12 (không công thức mới ngoài phép nhân dưới đây)
- Nguồn `CHAM_CONG` (khoản mục mặc định `NC` theo ánh xạ `chiPhi` của M12): khi thẻ được duyệt, với tổ có cách ghi `THEO_CONG`, mỗi dòng phân bổ giờ công → một bút toán: tiền = (giờ thường + giờ làm thêm × hệ số làm thêm) ÷ giờ một công × đơn giá công hiệu lực tại ngày thẻ của công nhân (đơn giá riêng nếu có, không thì theo nghề × bậc). **Làm tròn một lần ở mỗi bút toán, nửa lên đến đồng** (dùng hàm làm tròn của module tiền `app/server/src/money`, ghi rõ trong mã). Hạng mục WBS theo dòng. Công nhân không có đơn giá: không ghi bút toán, đưa vào danh sách "thiếu đơn giá" để kế toán bổ sung; bổ sung đơn giá thì có lệnh ghi bù.
- Nguồn `CA_MAY` (khoản mục mặc định `MTC`): khi thẻ được duyệt, mỗi dòng giờ máy của **máy của 368** → tiền = giờ chạy × đơn giá giờ máy nội bộ hiệu lực (hoặc số ca × đơn giá ca), làm tròn như trên. Giờ chờ không tính (cấu hình bật được theo tỷ lệ, mặc định tắt). Máy thuê không ghi ở đây (đã ghi qua hóa đơn, mục 4.7). Nhiên liệu từ kho đã vào sổ qua phiếu xuất (nguồn `KHO_XUAT` của M12 — với đối tượng `MAY_THI_CONG` thì khoản mục theo ánh xạ, mặc định `MTC`); vì vậy đơn giá giờ máy nội bộ mặc định **không** gồm nhiên liệu. Nếu 368 đặt cờ "đã gồm nhiên liệu" cho một máy thì phiếu xuất nhiên liệu cho máy đó ghi sổ với số tiền 0 kèm ghi chú, để không tính hai lần — ghi rõ trong mã.
- Chi phí vận chuyển máy khi điều động: ghi tay qua sổ M12 hoặc hóa đơn; ô "chi phí vận chuyển" của điều động chỉ là số dự kiến, không ghi sổ.
- Dựng lại sổ từ nguồn (lệnh của M12-6) phải tính cả hai nguồn này và ra đúng bằng sổ đang có.

### 4.10 Điều phối
- Bảng điều phối: hàng là máy (nhóm theo loại máy) hoặc tổ đội, cột là ngày hoặc tuần trong tầm nhìn (mặc định 4 tuần từ tuần này); ô tô màu theo dự án; điều động `KE_HOACH` nét đứt, `XAC_NHAN`/`DANG_O` nét liền; máy `HONG`/`DANG_SUA` có dấu; lệnh bảo dưỡng sắp đến hạn có dấu.
- **Trùng lịch**: một máy, tổ, công nhân có hai điều động không `HUY` chồng ngày → cảnh báo trên bảng và khi lưu (vẫn lưu được ở trạng thái `KE_HOACH`; không cho chuyển `XAC_NHAN` khi còn trùng).
- Đổi điều động máy hoặc tổ sang dự án khác thì chỉ huy trưởng của cả hai dự án nhận thông báo trong ứng dụng (lớp gửi nhắc M7-2).
- Hiện trường (người có `DU_AN_XEM` ở dự án): khối "Sắp về – sắp đi" trong 14 ngày tới: máy, tổ, người được điều đến hoặc điều đi khỏi dự án mình, ngày, ghi chú.
- Máy rảnh: máy `SAN_SANG` không có điều động trong khoảng chọn — lọc nhanh trên bảng.

### 4.11 Che và phạm vi
- Mọi truy vấn qua lớp lọc phạm vi dự án có sẵn. Thẻ chấm công, nhiên liệu, lệnh sửa chữa thuộc dự án. Hồ sơ máy, tổ đội, công nhân là danh mục toàn công ty: người chỉ có vai trò theo dự án chỉ thấy máy, tổ, người đang hoặc sắp điều động về dự án mình (để chọn khi chấm công).
- Đơn giá công, đơn giá giờ máy, đơn giá thuê và mọi số tiền của M13: máy chủ trả `null` cho người không có `DON_GIA_NOI_BO_XEM`, màn hình ghi "không được xem" (như cách che của tổng quan TQ-1 và M12).
- Công nhân không có tài khoản; không có màn hình cho công nhân tự xem ở bản này.

### 4.12 Pháp lý
- PL-11 (kiểm định thiết bị): máy có kiểm định qua bảng của M7; chỉ cảnh báo.
- PL-17 (dữ liệu cá nhân): bảng công nhân chỉ giữ dữ liệu tối thiểu để chấm công; tọa độ lúc lập thẻ là tùy chọn và chỉ lưu khi người lập cho phép trình duyệt; thời hạn lưu theo cấu hình của M8 khi có. Nội dung thông báo cho người lao động về việc xử lý dữ liệu: `CHUA-DOI-CHIEU`, 368 xác nhận.
- Đề xuất mã mới (thêm vào bảng đề xuất `docs/10`, đều `CHUA-DOI-CHIEU`):
  - **PL-52** Thời giờ làm việc, làm thêm giờ của người lao động trên công trường (giới hạn giờ làm thêm, ghi nhận) — căn cứ: Bộ luật Lao động và văn bản hướng dẫn hiện hành, chưa xác định điều khoản.
  - **PL-53** Xe máy chuyên dùng, máy thi công: đăng ký, kiểm định an toàn kỹ thuật và bảo vệ môi trường khi lưu hành — căn cứ: văn bản hiện hành về xe máy chuyên dùng, chưa xác định số hiệu. M13 chỉ có chỗ ghi số đăng ký, hạn kiểm định (dùng kiểm định của M7, loại kiểm định cấu hình); không tự kết luận máy nào thuộc diện.
  - **PL-54** Điều kiện của người vận hành máy, thiết bị thi công (chứng chỉ, giấy phép, huấn luyện) — căn cứ: văn bản hiện hành về an toàn lao động và xe máy chuyên dùng, chưa xác định số hiệu. Nối với huấn luyện an toàn của DS-9.
- Không có quy tắc nào của M13 ở `CHAN`.

## 5. Quyền và vai trò
Thêm hai vai trò vào enum `Role`: **`DOI_TRUONG`** (đội trưởng, tổ trưởng: lập thẻ chấm công của tổ mình trên điện thoại, báo hỏng máy, ghi nhiên liệu) và **`PHONG_THIET_BI`** (phòng thiết bị, xe máy: hồ sơ máy, bảo dưỡng, sửa chữa, máy thuê, điều phối máy). Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `CHAM_CONG_LAP` | Lập, sửa nháp, gửi duyệt thẻ chấm công (đội trưởng chỉ tổ mình là tổ trưởng) | Đội trưởng, Kỹ thuật hiện trường, Chỉ huy trưởng |
| `CHAM_CONG_DUYET` | Duyệt, từ chối thẻ chấm công (người lập không tự duyệt) | Chỉ huy trưởng, Giám đốc dự án |
| `CHAM_CONG_XEM` | Xem thẻ, bảng công tháng của dự án, xuất Excel | Chỉ huy trưởng, Giám đốc dự án, Kế toán, Kế toán trưởng, Ban giám đốc |
| `NHAN_CONG_DANH_MUC_SUA` | Tổ đội, công nhân, nghề, điều động tổ và người | Chỉ huy trưởng, Giám đốc dự án, Quản trị |
| `DON_GIA_NOI_BO_XEM` | Xem và sửa đơn giá công, đơn giá giờ máy, đơn giá thuê; xem mọi số tiền của M13 | Kế toán, Kế toán trưởng, Giám đốc dự án, Ban giám đốc |
| `MAY_SUA` | Hồ sơ máy, định mức tiêu hao, kế hoạch bảo dưỡng, hợp đồng thuê máy, ghi trả máy, kiểm định của máy | Phòng thiết bị |
| `MAY_BAO_HONG` | Báo hỏng máy, ghi nhiên liệu đổ ngoài, ghi số đồng hồ | Đội trưởng, Kỹ thuật hiện trường, Chỉ huy trưởng, Phòng thiết bị, Thủ kho |
| `MAY_SUA_CHUA_XU_LY` | Duyệt, giao, cập nhật, đóng lệnh sửa chữa và bảo dưỡng | Phòng thiết bị |
| `DIEU_PHOI_SUA` | Lập, xác nhận, kết thúc điều động máy (và tổ đội, khi điều giữa dự án) | Phòng thiết bị, Ban giám đốc |
| `MAY_CAU_HINH` | Cấu hình `chamCong`, `mayThiCong`, danh mục nghề, loại máy | Quản trị |

Xem máy, bảng điều phối (không tiền): `DU_AN_XEM` với máy liên quan dự án mình; toàn bộ bảng điều phối: người có vai trò toàn công ty. Đội trưởng mặc định chỉ có `CHAM_CONG_LAP`, `MAY_BAO_HONG`, `DU_AN_XEM`; **không** xem đơn giá.

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Chấm công** — mục menu mới "Chấm công" (nhóm thi công, cần dự án đang chọn; trên điện thoại ở phần "Thêm" và nút thêm nhanh cho người có vai trò đội trưởng mở thẻ chấm công thay cho nhật ký):
   - *Điện thoại — lập thẻ*: chọn ngày, ca, tổ; danh sách công nhân dạng thẻ gọn (có mặt/vắng bấm một chạm, giờ thường, giờ làm thêm bằng nút tăng giảm 0,5 giờ); khối "Phân bổ công việc": chọn dòng công việc, chọn người (mặc định cả tổ), nhập giờ → phần mềm hiện số giờ còn chưa phân bổ của từng người (đỏ khi lệch); khối "Máy": chọn máy, người vận hành, giờ chạy, giờ chờ và lý do, số đồng hồ; khối khối lượng (tùy chọn); trạng thái đồng bộ như nhật ký (đã lưu trong máy, đang gửi, đã gửi, xung đột). Vùng bấm tối thiểu 44px; không tràn ngang ở 390px.
   - *Web — danh sách thẻ*: lọc theo ngày, tổ, trạng thái; duyệt nhiều thẻ; chi tiết thẻ có cảnh báo; đính chính.
   - *Bảng công tháng*: hàng là công nhân (nhóm theo tổ), cột là ngày, ô là công; cột tổng công, tổng giờ làm thêm; cảnh báo PL-52 (khi có ngưỡng); thẻ thứ hai "theo dòng công việc" (giờ công, giờ máy theo hạng mục/dòng BOQ); nút "Xuất Excel" (theo bộ xuất Excel có sẵn).
2. **Máy thi công** — mục menu mới "Máy thi công" (nhóm thi công; không cần chọn dự án; người theo dự án chỉ thấy máy của dự án mình): `KpiRow` (tổng máy, đang làm, hỏng/đang sửa, máy thuê nằm không, bảo dưỡng đến hạn); bảng máy (mã, tên, loại, sở hữu, trạng thái, đang ở dự án nào, giờ máy hiện tại, kiểm định còn hạn đến, bảo dưỡng kế tiếp); lọc. *Chi tiết máy* (`Tabs`): Thông tin; Giờ máy (biểu đồ cột giờ chạy/giờ chờ theo ngày, đồng hồ); Nhiên liệu (lần đổ, tiêu hao thực tế so định mức); Bảo dưỡng – sửa chữa (kế hoạch, lệnh); Kiểm định (dùng lại phần hiển thị của M7-3); Điều động (lịch sử); Thuê (hợp đồng thuê, ngày trả, đối chiếu hóa đơn).
3. **Lệnh sửa chữa**: danh sách theo trạng thái (dạng cột theo trạng thái trên máy tính, danh sách trên điện thoại); *Báo hỏng* trên điện thoại (chọn máy, mô tả, mức độ, chụp ảnh — dùng lại thành phần ảnh của nhật ký); chi tiết lệnh có dòng thời gian trạng thái, phụ tùng đã xuất, chi phí.
4. **Điều phối** — mục menu mới "Điều phối" (nhóm thi công, cho người có vai trò toàn công ty hoặc `DIEU_PHOI_SUA`): lưới máy/tổ × ngày (tầm nhìn 2/4 tuần, chọn được), ô màu theo dự án, kéo dài thanh bằng hộp thoại sửa ngày (không kéo thả ở bản này), cảnh báo trùng tô đỏ, lọc loại máy, dự án, "chỉ máy rảnh". Vẽ bằng HTML/CSS lưới hoặc SVG trong mã của mình như Gantt của M12, không thêm thư viện lịch. Trên điện thoại: danh sách theo máy, mỗi máy một dòng thời gian gọn.
5. **Khối "Sắp về – sắp đi"** trên trang tổng quan dự án và trên màn hình Chấm công của hiện trường.
6. **Cấu hình** (quản trị): `chamCong`, `mayThiCong`, nghề, loại máy, lý do vắng, lý do chờ. **Đơn giá nội bộ** (cho `DON_GIA_NOI_BO_XEM`): đơn giá công theo nghề × bậc, theo người; đơn giá giờ máy; có hiệu lực từ ngày.
7. Trung tâm nhắc hạn có thêm loại "Chấm công" (`CHAM_CONG` — thẻ chưa duyệt quá hạn) và "Máy thi công" (`MAY_THI_CONG` — bảo dưỡng đến hạn, lệnh sửa chữa tồn, máy thuê sắp trả, quá hạn trả, nằm không, tiêu hao bất thường). Kiểm định của máy đi vào loại `KIEM_DINH` đang có.

## 7. Kiểm thử bắt buộc
1. Thẻ chấm công: gửi lại cùng khóa đồng bộ không tạo thẻ trùng; một dự án, ngày, ca, tổ chỉ một thẻ hiệu lực; thẻ đã duyệt không sửa được, đính chính tạo thẻ mới và cần duyệt lại.
2. Tổng phân bổ giờ công lệch tổng giờ của công nhân thì không gửi duyệt được, báo lỗi theo dòng bằng tiếng Việt; cùng công nhân có giờ ở hai thẻ cùng ca cùng ngày (hai dự án) bị chặn.
3. Người lập không tự duyệt; đội trưởng không lập được thẻ cho tổ mình không phụ trách; người ngoài dự án không thấy thẻ.
4. Lưu nháp khi mất mạng (giao diện): nháp và danh mục còn trong máy, có mạng thì tự gửi, xung đột giữ cả hai bản.
5. PL-52: tham số giờ làm thêm để trống thì không cảnh báo và màn hình ghi "chưa có ngưỡng"; nhập ngưỡng thì cảnh báo người vượt, vẫn duyệt được; quy tắc luôn ở `CANH_BAO`.
6. Cảnh báo (không chặn): máy hỏng có giờ chạy; máy hết hạn kiểm định (PL-11); người vận hành không có chứng chỉ loại máy (PL-54); công nhân, máy không được điều động ở dự án ngày đó.
7. Duyệt thẻ ghi sổ chi phí M12: tiền nhân công = công × đơn giá hiệu lực tại ngày thẻ, làm tròn một lần mỗi bút toán đến đồng; tổ thầu phụ và tổ khoán không ghi; máy của 368 ghi theo đơn giá giờ máy; máy thuê không ghi; đính chính ghi đảo rồi ghi mới; công nhân thiếu đơn giá vào danh sách thiếu và ghi bù được; dựng lại sổ ra đúng bằng sổ đang có.
8. Nhiên liệu: phiếu xuất kho đối tượng `MAY_THI_CONG` ghi sổ thì tạo lần đổ; tiêu hao thực tế lệch định mức quá ngưỡng thì có nhắc; máy chưa có định mức không đánh giá; máy có cờ "đã gồm nhiên liệu" thì phiếu xuất nhiên liệu không ghi thêm tiền vào sổ.
9. Bảo dưỡng: đến hạn theo giờ máy hoặc theo ngày (cái nào trước) tự tạo đúng một lệnh mở; lệnh xong cập nhật lần làm gần nhất; báo hỏng mức dừng máy chuyển máy sang `HONG`, xong chuyển về đúng trạng thái; thời gian dừng máy tính đúng.
10. Máy thuê: nhắc trước ngày trả và quá hạn trả; nằm không ≥ 3 ngày làm việc không có giờ chạy đã duyệt thì cảnh báo; đối chiếu hóa đơn thuê áp mức tối thiểu của hợp đồng, lệch thì cảnh báo, không chặn.
11. Điều phối: trùng lịch một máy hai dự án thì cảnh báo, không chuyển được `XAC_NHAN`; khối "sắp về – sắp đi" của dự án chỉ hiện điều động liên quan dự án đó trong 14 ngày; nơi máy đang ở tính đúng theo ngày.
12. Che tiền: đội trưởng, chỉ huy trưởng (không có `DON_GIA_NOI_BO_XEM`) nhận `null` ở đơn giá, tiền trong API và bảng xuất Excel; công nhân không có trường căn cước, tài khoản, điện thoại trong API.
13. "Lấy từ chấm công" ở nhật ký chỉ lấy thẻ đã duyệt cùng dự án, ngày, ca; số người và giờ máy điền đúng.

## 8. Chia việc
M13-1 danh mục nhân công: tổ đội, công nhân, nghề, đơn giá công có hiệu lực, hai vai trò mới, quyền, cấu hình `chamCong` (dữ liệu, API) · M13-2 thẻ chấm công: dữ liệu, API, khóa đồng bộ, kiểm tra, duyệt, đính chính, quy đổi công, quy tắc PL-52 nạp sẵn, nhắc `CHAM_CONG` · M13-3 màn hình chấm công: lập thẻ trên điện thoại có lưu offline (dùng lại hàng đợi của nhật ký), danh sách và duyệt trên web, bảng công tháng, xuất Excel · M13-4 máy thi công: hồ sơ máy, đơn giá giờ máy, đồng hồ giờ máy, kiểm định gắn máy (sửa bảng kiểm định M7), giờ máy trên thẻ chấm công, cảnh báo máy hỏng/hết kiểm định/chứng chỉ người vận hành · M13-5 nhiên liệu, bảo dưỡng, sửa chữa: đối tượng xuất kho `MAY_THI_CONG`, lần đổ, tiêu hao so định mức, kế hoạch bảo dưỡng, lệnh sửa chữa, phụ tùng, nhắc `MAY_THI_CONG` · M13-6 máy thuê: hợp đồng thuê, ngày trả, nằm không, đối chiếu hóa đơn thuê với M9-4 · M13-7 màn hình máy thi công: danh sách, chi tiết máy, báo hỏng trên điện thoại, lệnh sửa chữa, cấu hình và đơn giá nội bộ · M13-8 điều động và điều phối: dữ liệu, API, trùng lịch, sắp về – sắp đi, màn hình lưới · M13-9 nối: ghi sổ chi phí M12 nguồn `CHAM_CONG`, `CA_MAY`, dựng lại sổ, "lấy từ chấm công" ở nhật ký, khối sắp về ở tổng quan dự án, dữ liệu giả lập. Thứ tự: M13-1 → M13-2 → M13-3; M13-4 cần M13-2; M13-9 cần M12-5 và M12-6 xong trước.

## 9. Điểm cần 368 xác nhận
1. Ai nhập chấm công ở công trường: đội trưởng (mặc định), cán bộ kỹ thuật hay thủ kho? Đội trưởng có điện thoại thông minh không; có cần một người nhập hộ cho nhiều tổ không.
2. Chấm theo giờ (mặc định) hay theo công (cả ngày, nửa ngày); 8 giờ là một công có đúng không; ca đêm tính thế nào.
3. **Đơn giá công nội bộ** để tính chi phí: theo nghề × bậc (mặc định) hay theo từng người; ai giữ bảng này; hệ số chi phí giờ làm thêm.
4. Tổ khoán, tổ thầu phụ: có cần chấm công từng người không, hay chỉ đếm số người (mặc định: chấm từng người để có năng suất, nhưng không ghi chi phí).
5. **Đơn giá giờ máy nội bộ** của máy 368: có sẵn bảng không; có gồm khấu hao, sửa chữa, lương lái máy không; có gồm nhiên liệu không (mặc định không).
6. Định mức tiêu hao nhiên liệu từng máy: 368 có số liệu không; ngưỡng lệch 15% có hợp lý không.
7. Phòng thiết bị, xe máy có phải là một bộ phận riêng không; ai duyệt lệnh sửa chữa; ai điều máy giữa công trường.
8. Máy thuê thường tính theo giờ, ca, ngày hay tháng; có mức tối thiểu không; ngưỡng "nằm không" 3 ngày.
9. Nội dung thông báo cho người lao động về việc ghi giờ làm, tọa độ khi chấm công (PL-17) — cần pháp chế.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/46` M7: bảng `EquipmentInspection` thêm `machineId`, `equipmentId` thành tùy chọn (đúng một trong hai); trung tâm nhắc hạn loại `KIEM_DINH` tính cả máy, dự án của máy là dự án đang được điều động tới; thêm hai loại nhắc `CHAM_CONG`, `MAY_THI_CONG` — làm trong M13-2, M13-4, M13-5. Ghi chú M7-1 "chặn dùng thiết bị hết hạn ở nhật ký (chờ DS-3)": M13 chỉ **cảnh báo** trên thẻ chấm công, chưa chặn vì PL-11 chưa được pháp chế xác nhận.
- `docs/45` M9: `StockIssueTarget` thêm `MAY_THI_CONG`, phiếu xuất thêm `machineId`, dòng phiếu xuất thêm `workOrderId`; phiếu xuất cho tổ đội hiện ghi tên tổ dạng chữ (`crewName`) — thêm `crewId` tùy chọn trỏ về `Crew`, giữ `crewName` cho phiếu cũ — làm trong M13-5 (đối tượng máy) và M13-1 (tổ đội). Hóa đơn nhà cung cấp thêm liên kết tùy chọn tới hợp đồng thuê máy — M13-6.
- `docs/48` M12: hai nguồn sổ chi phí `CHAM_CONG`, `CA_MAY` đã dự kiến; ánh xạ khoản mục cho phiếu xuất đối tượng `MAY_THI_CONG` (mặc định `MTC`) thêm vào cấu hình `chiPhi` — làm trong M13-9.
- `docs/41` M2: nút "Lấy từ chấm công" và hiện lệch số người ở màn hình xác nhận — M13-9; không đổi luật của nhật ký.
- `docs/40` mục 5 (vai trò): thêm `DOI_TRUONG`, `PHONG_THIET_BI` — M13-1.
- DS-5 (nhân sự): nối `Worker.employeeId` với hồ sơ nhân sự, bảng lương đọc bảng công tháng của M13, không tạo bảng chấm công công trình thứ hai. DS-7 (sản lượng, giá thành ngày): đọc giờ công, giờ máy theo dòng công việc của thẻ đã duyệt. DS-9 (an toàn): thẻ an toàn, huấn luyện của công nhân gắn vào `Worker`; điểm danh họp an toàn có thể lấy danh sách có mặt của thẻ chấm công. DS-10 (camera): đối chiếu số người có mặt và giờ máy với thẻ đã duyệt.
- `docs/10`: thêm đề xuất PL-52, PL-53, PL-54 (đã thêm trong việc DS-3).

## 11. Ghi chú triển khai M13-1 (28/11/2026, luồng A)
Đã làm: danh mục nhân công — `app/server/src/labor/labor-calc.ts` (cấu hình `chamCong`, tra đơn giá công hiệu lực), `labor.controller.ts` (tổ đội, công nhân, đơn giá công, cấu hình); migration `20261128080000_viec_m13_1_danh_muc_nhan_cong` (bảng `Crew`, `Worker`, `LaborRate`, hai vai trò `DOI_TRUONG`, `PHONG_THIET_BI`, cột `StockVoucher.crewId`); mười quyền mới của M13 trong `permissions.ts` theo bảng mục 5; công nhân vào bảng kê dữ liệu cá nhân (M8-3). 8 bài kiểm thử (`tests/server/labor.test.ts`), có phần che của bài bắt buộc 12. Chưa có màn hình (M13-3, M13-7).

- **Đường dẫn**: `GET/POST to-doi`, `GET/PATCH to-doi/:id`; `GET/POST cong-nhan`, `GET/PATCH cong-nhan/:id`, `GET cong-nhan/:id/don-gia?ngay=`; `GET/POST don-gia-cong`, `DELETE don-gia-cong/:id`; `GET/PUT cau-hinh-cham-cong`. Phiếu xuất kho cho tổ đội nhận thêm `toDoiId` (trả về `toDoiId`).
- **Công nhân**: đầu vào từ chối mọi trường lạ (gửi số căn cước, điện thoại, tài khoản là lỗi 400), bảng không có cột nào như vậy. `employeeId` để trống chờ M19-1.
- **Đơn giá công**: chỉ thêm dòng có hiệu lực từ ngày, không sửa đè; chỉ xóa được dòng chưa đến ngày hiệu lực. Thứ tự tra: riêng công nhân → nghề × bậc → nghề (dòng không ghi bậc). Không có thì null, không đoán.

Phiên tự động quyết, cần 368 xác nhận:
1. **Giờ trong cấu hình ghi bằng phút** (một công 480 phút, bước 15 phút) để không dùng số thực; giờ tối đa một ca mặc định 24 giờ (chỉ chặn nhập nhầm).
2. **Danh mục nghề mặc định**: thợ cốp pha, thợ sắt, thợ bê tông, thợ nề, thợ hàn, lái máy, lao động phổ thông; lý do vắng: nghỉ phép, việc riêng, ốm, không báo; lý do máy chờ: chờ việc, chờ vật tư, thời tiết, hỏng. Công nhân mới phải chọn nghề trong danh mục.
3. **Ai xem danh mục**: mọi người có một trong các quyền chấm công, danh mục nhân công, đơn giá nội bộ, máy, điều phối (ở bất kỳ dự án nào) thấy cả danh mục tổ đội, công nhân (không có tiền). Lọc "chỉ tổ, người điều động về dự án mình" làm cùng bảng điều động ở M13-8.
4. **Ai sửa**: danh mục nhân công — người có `NHAN_CONG_DANH_MUC_SUA` ở bất kỳ dự án nào (chỉ huy trưởng, giám đốc dự án, quản trị), giống danh mục vật tư; đơn giá công — người có `DON_GIA_NOI_BO_XEM` ở bất kỳ dự án nào (kế toán, kế toán trưởng, giám đốc dự án, ban giám đốc).
5. Thủ kho có thêm `MAY_BAO_HONG`, kỹ thuật hiện trường có `CHAM_CONG_LAP`, `MAY_BAO_HONG` (đúng bảng mục 5). Tổ đổi loại mà không ghi cách ghi chi phí thì lấy mặc định của loại mới; tổ còn công nhân đang làm không ngừng dùng được.

Chưa có: cấu hình `mayThiCong` (M13-4), lọc danh mục theo điều động (M13-8), xuất Excel danh mục.

## 12. Ghi chú triển khai M13-2 (28/11/2026, luồng A)
Đã làm: thẻ chấm công — `app/server/src/labor/timesheets.controller.ts`, hàm thuần `timesheet-calc.ts`, nhắc `timesheet-reminders.ts`; migration `20261128090000_viec_m13_2_the_cham_cong` (bảng `Timesheet`, `TimesheetWorker`, `TimesheetLaborLine`, `TimesheetQuantity`, đi qua lớp lọc phạm vi dự án); quy tắc `PL-52-GIO-LAM-THEM` nạp sẵn (CANH_BAO, CHUA-DOI-CHIEU, ba tham số giờ trống); loại nhắc `CHAM_CONG`. 8 bài kiểm thử (`tests/server/timesheets.test.ts`) phủ bài bắt buộc 1, 2, 3, 5. Chưa có màn hình (M13-3).

- **Đường dẫn**: `GET/POST du-an/:id/cham-cong`, `GET/PUT/DELETE cham-cong/:id`, `POST cham-cong/:id/gui-duyet`, `.../duyet`, `.../tu-choi`, `.../dinh-chinh`, `POST du-an/:id/cham-cong/duyet-nhieu`. Chi tiết thẻ trả: công nhân kèm công quy đổi, phân bổ, khối lượng, `loi` (lỗi chặn — hiện ngay khi còn sửa được), `canhBao`, `gioLamThem` (có ngưỡng hay chưa), `kiemTraPhapLy`.
- **Giờ ghi bằng phút** (số nguyên) ở API và cơ sở dữ liệu; công = phút ÷ số phút một công của cấu hình lúc duyệt, lưu 4 chữ số lẻ, làm tròn nửa lên một lần; thẻ lưu số phút một công đã dùng nên đổi cấu hình sau không làm đổi công đã duyệt.

Phiên tự động quyết, cần 368 xác nhận:
1. **Một thẻ hiệu lực**: thẻ gốc (không phải bản đính chính) giữ khóa dự án – ngày – ca – tổ kể cả khi bị từ chối (sửa và gửi lại thẻ đó); bản đính chính được duyệt thì thẻ cũ hết hiệu lực. Mỗi thẻ chỉ một bản đính chính đang chờ.
2. **Phân bổ phải khớp riêng từng loại giờ**: tổng giờ thường phân bổ = giờ thường đã chấm và tổng giờ làm thêm phân bổ = giờ làm thêm đã chấm (sai lệch 0). Mỗi dòng phân bổ, khối lượng phải chọn ít nhất hạng mục, dòng BOQ hoặc công việc tiến độ.
3. **Trùng ca**: so với thẻ chờ duyệt hoặc đã duyệt còn hiệu lực của mọi dự án (nháp không tính); báo "có thể ở dự án khác" mà không lộ tên dự án người lập không được xem. Kiểm lại cả lúc duyệt.
4. **Quyền**: người có quyền xem hoặc duyệt chấm công thấy mọi thẻ của dự án; người chỉ có quyền lập (đội trưởng, kỹ thuật hiện trường) thấy thẻ mình lập và thẻ của tổ mình là tổ trưởng. Đội trưởng chỉ lập, đính chính thẻ cho tổ mình là tổ trưởng; ai có quyền lập qua vai trò khác thì lập cho mọi tổ.
5. **PL-52**: tham số ghi theo giờ (`gioiHanGioNgay`, `gioiHanGioThang`, `gioiHanGioNam`); cộng giờ làm thêm của thẻ đang xét với các thẻ đã duyệt còn hiệu lực của cùng người (mọi dự án) trong ngày, tháng, năm. Kết quả ghi vào kiểm tra pháp lý khi gửi duyệt và khi đính chính, chỉ khi đã có ngưỡng.
6. **Nhắc CHAM_CONG**: thẻ gửi quá `soNgayNhacChuaDuyet` ngày (mặc định 2) mà chưa duyệt; chỉ người có quyền duyệt ở dự án đó thấy; chưa có trang nguồn nên dòng nhắc chưa bấm sang được (M13-3).

Chưa có: giờ máy trên thẻ và cảnh báo máy (M13-4), cảnh báo công nhân không được điều động (M13-8), ghi sổ chi phí khi duyệt (M13-9), danh sách điền sẵn công nhân của tổ và dòng công việc gần đây (màn hình M13-3).

## 13. Ghi chú triển khai M13-3 (28/11/2026, luồng A)
Đã làm: màn hình chấm công — `app/web/src/pages/TimesheetPage.tsx`, hàm thuần `app/web/src/timesheet/model.ts`, hàng đợi trong máy `app/web/src/timesheet/queue.ts` (dùng lại kho lưu và hàm tự gửi `startAutoSync` của nhật ký M2-3); máy chủ thêm bảng công tháng và xuất Excel `app/server/src/labor/timesheet-report.controller.ts`. Kiểm thử: 16 bài giao diện (`tests/web/timesheet.test.tsx`, có bài bắt buộc 4) và 2 bài máy chủ (`tests/server/timesheets.test.ts`).

- **Mục menu "Chấm công"** (nhóm Thi công, cần dự án đang chọn; hiện với người có `CHAM_CONG_LAP`, `CHAM_CONG_DUYET` hoặc `CHAM_CONG_XEM`). Trên điện thoại mở từ "Thêm"; người có vai trò đội trưởng có nút thêm nhanh mở thẻ chấm công thay cho nhật ký. Đường dẫn: `du-an/<dự án>/cham-cong[/bang-cong|/theo-cong-viec]`, `du-an/<dự án>/cham-cong/lap[/<khóa>]`, `cham-cong/<thẻ>`, `cham-cong/<thẻ>/dinh-chinh`. Dòng nhắc loại Chấm công nay bấm sang đúng thẻ.
- **Lập thẻ (điện thoại)**: chọn ngày, ca, tổ (đội trưởng chỉ thấy tổ mình là tổ trưởng); công nhân đang làm của tổ điền sẵn, có mặt và đủ một công theo cấu hình; có mặt/vắng một chạm (vắng thì giờ về 0, chọn lý do vắng); giờ thường, giờ làm thêm bằng nút tăng giảm 0,5 giờ (vùng bấm 44px); dòng phân bổ chọn hạng mục và/hoặc dòng BOQ (hợp đồng nhận thầu, phiên bản tại ngày thẻ), chọn người (mặc định cả tổ có mặt), giờ mỗi người; dưới khối phân bổ hiện giờ còn chưa phân bổ của từng người (đỏ khi lệch); khối lượng tùy chọn. Nháp lưu trong máy theo từng thay đổi; mất mạng vẫn lập được nhờ bản danh mục đã giữ trong máy; bấm lưu thì chờ gửi, có mạng tự gửi và gửi duyệt; xung đột (tổ đã có thẻ ngày, ca đó) giữ cả hai bản để người lập chọn; máy chủ từ chối thì nháp ở lại kèm lời báo theo dòng.
- **Web**: danh sách thẻ lọc theo ngày, tổ, trạng thái; duyệt nhiều thẻ (thẻ do chính mình lập không có ô chọn; thẻ lỗi báo riêng); chi tiết thẻ hiện lỗi chặn, cảnh báo, PL-52 ("chưa có ngưỡng" khi trống) do máy chủ trả; gửi duyệt, duyệt, từ chối (bắt buộc lý do), sửa (chép thẻ về máy cùng khóa đồng bộ), đính chính (chép nội dung, bắt buộc lý do, gửi qua hàng đợi với khóa mới).
- **Bảng công tháng** (`GET du-an/:id/cham-cong/bang-cong?thang=YYYY-MM`, chỉ người có `CHAM_CONG_XEM` hoặc `CHAM_CONG_DUYET`): chỉ thẻ đã duyệt còn hiệu lực; theo người (nhóm theo tổ của thẻ, ô là công thường đã chốt khi duyệt, tổng công, giờ và công làm thêm, cảnh báo PL-52 theo ngày lớn nhất – tháng – năm đến hết tháng, cộng mọi dự án như lúc gửi duyệt); theo dòng công việc (giờ thường, giờ làm thêm, công = phút ÷ số phút một công của thẻ, làm tròn một lần mỗi dòng). Cộng công bằng số nguyên nhân 10.000. Xuất Excel `.../bang-cong/xuat-excel?thang=&kieu=nguoi|cong-viec` (bố cục riêng của phần mềm, ghi nhật ký thao tác). Bảng và tệp không có đơn giá, tiền.

Chưa có: giờ máy trên thẻ và theo dòng công việc (M13-4); chọn công việc tiến độ trong dòng phân bổ (máy chủ đã nhận, màn hình mới có hạng mục và dòng BOQ); giờ vào – ra và ghi chú từng người trên màn hình (máy chủ đã nhận); khối "sắp về – sắp đi" (M13-8); màn hình cấu hình chấm công và đơn giá nội bộ (M13-7); chọn hợp đồng khác khi dự án có nhiều hợp đồng nhận thầu. 9 ảnh chụp mới (`docs/anh-giao-dien/cham-cong-*`, `bang-cong-*`), kiểm tra tràn ngang thêm 9 lượt trang (tại máy làm việc).

## 14. Ghi chú triển khai M13-4 (28/11/2026, luồng A)
Đã làm: máy thi công — `app/server/src/machines/machine-calc.ts` (cấu hình `mayThiCong`, đơn giá hiệu lực, đồng hồ, lệch giờ chạy, chứng chỉ người vận hành), `machines.controller.ts`; migration `20261128103000_viec_m13_4_may_thi_cong` (bảng `Machine`, `MachineRate`, `MachineMeterReading`, `TimesheetMachineLine`; bảng kiểm định `EquipmentInspection` thêm `machineId`, `equipmentId` thành tùy chọn, ràng buộc CHECK đúng một trong hai); thẻ chấm công nhận thêm `may` (giờ máy); nhắc `KIEM_DINH` tính cả máy; hai quy tắc nạp sẵn `PL-11-KIEM-DINH-MAY` (GPT_DE_XUAT) và `PL-54-CHUNG-CHI-VAN-HANH` (CHUA_DOI_CHIEU), đều CANH_BAO. 9 bài kiểm thử (`tests/server/machines.test.ts`), phủ bài bắt buộc 6 trừ phần "không được điều động" (M13-8). Chưa có màn hình (khối Máy trên thẻ chấm công: M13-4b; màn hình máy: M13-7).

- **Đường dẫn**: `GET/PUT cau-hinh-may-thi-cong`; `GET/POST may`, `GET/PATCH may/:id` (PATCH đổi cả trạng thái); `GET/POST may/:id/don-gia`, `DELETE don-gia-may/:id`; `POST may/:id/dong-ho`; `POST may/:id/kiem-dinh` (ghi kèm `duAnId`). Thẻ chấm công: `may: [{ mayId, nguoiVanHanhId?, hangMucId?, dongBoqKey?, congViecTienDoId?, moTa?, dongHoDau?, dongHoCuoi?, phutChay, phutCho, lyDoCho?, ghiChu? }]`; chi tiết thẻ trả `may` kèm mã, tên máy, tên người vận hành.
- **Che**: đơn giá giờ máy chỉ người có `DON_GIA_NOI_BO_XEM` xem, sửa; người khác nhận `donGiaHienHanh: null`, `donGia: null` và bị từ chối ở `may/:id/don-gia`.
- **Cảnh báo trên thẻ (không chặn)**: máy `HONG`, `DANG_SUA` có giờ chạy; máy thuộc diện kiểm định mà chưa có, không đạt, hết hạn tại ngày thẻ (PL-11 — dùng lại cách tính "đủ điều kiện sử dụng" của M7); người vận hành không có chứng chỉ loại máy hoặc mọi chứng chỉ loại đó hết hạn (PL-54); giờ chạy lệch số đồng hồ (cuối − đầu) quá `phutLechDongHoChoPhep` (mặc định 30 phút), đồng hồ cuối nhỏ hơn đầu. Kết quả PL-11, PL-54 ghi vào kiểm tra pháp lý khi gửi duyệt và khi đính chính. Chặn khi lưu: máy không có, đã ngừng dùng hoặc đã trả; có giờ chờ mà không ghi lý do; dòng máy không có giờ nào.
- **Đồng hồ**: chỉ thêm. Ghi tay (`MAY_BAO_HONG` hoặc `MAY_SUA`): nhỏ hơn số trước thì vẫn ghi kèm cảnh báo; thay đồng hồ phải có lý do, không so với số cũ. Duyệt thẻ có số đồng hồ cuối ca thì thêm một lần ghi nguồn `THE_CHAM_CONG` cho mỗi máy (số lớn nhất của máy trên thẻ, thời điểm 17:00 ngày thẻ; ca đêm 06:00 hôm sau).

Phiên tự động quyết, cần 368 xác nhận:
1. **Danh mục loại máy mặc định** lấy đúng ví dụ của đặc tả: máy đào, máy lu, cần cẩu, ô tô tự đổ, trạm phát điện; máy mới phải chọn loại trong danh mục (quản trị sửa ở cấu hình).
2. **Kiểm định của máy ghi theo dự án nơi máy làm lúc kiểm định** (bảng kiểm định của M7 thuộc dự án). Dòng nhắc thuộc dự án đó, chỉ người xem được dự án đó thấy; "đủ điều kiện sử dụng" tính theo mọi lần kiểm định của máy. Khi có điều động (M13-8) sẽ chuyển dòng nhắc theo dự án máy đang ở.
3. **Ai xem danh mục máy**: mọi người có một trong các quyền chấm công, danh mục nhân công, đơn giá nội bộ, máy, sửa chữa, điều phối (không có tiền); lọc theo điều động làm ở M13-8. Sửa hồ sơ, ghi kiểm định: `MAY_SUA` ở bất kỳ đâu (phòng thiết bị).
4. **Đổi trạng thái máy** tạm làm qua sửa hồ sơ (`PATCH`), có ghi nhật ký; máy của 368 không có trạng thái "đã trả". Tự chuyển hỏng/đang sửa theo lệnh sửa chữa là M13-5.
5. **Chứng chỉ người vận hành** so theo tên loại máy (không phân biệt hoa thường); chứng chỉ không ghi hạn coi là còn hạn.

Chưa có: khối Máy trên màn hình lập thẻ và chi tiết thẻ (M13-4b); nhiên liệu, bảo dưỡng, sửa chữa (M13-5); máy thuê (M13-6); màn hình máy (M13-7); cảnh báo máy không được điều động (M13-8); ghi sổ chi phí ca máy (M13-9).

## 15. Ghi chú triển khai M13-4b (28/11/2026, luồng A)
Đã làm: khối "Máy" trên màn hình lập thẻ chấm công và bảng giờ máy trên chi tiết thẻ (`app/web/src/pages/TimesheetPage.tsx`, `app/web/src/timesheet/model.ts`). Không thêm API. 3 bài kiểm thử giao diện mới (`tests/web/timesheet.test.tsx`).

- Mỗi dòng máy: chọn máy (danh mục máy giữ một bản trong máy để chọn khi mất mạng; máy đã ngừng dùng, đã trả không hiện), người vận hành (công nhân có mặt trên thẻ), hạng mục và dòng BOQ (tùy chọn), giờ chạy và giờ chờ bằng nút ±0,5 giờ, lý do chờ chọn theo danh mục `lyDoMayCho` của cấu hình chấm công, số đồng hồ đầu – cuối ca (máy chấm theo ca không có ô đồng hồ; xe ghi km). Dưới ô chọn máy hiện lời nhắc máy đang hỏng/đang sửa và "không đủ điều kiện sử dụng (PL-11)" theo đúng số máy chủ trả; cảnh báo đầy đủ (PL-11, PL-54, lệch đồng hồ) vẫn do máy chủ trả ở chi tiết thẻ.
- Khối máy lưu trong máy theo từng thay đổi và gửi cùng thẻ qua hàng đợi như phần còn lại; nháp cũ (trước việc này) không có khối máy vẫn mở và gửi được. Sửa thẻ, đính chính giữ nguyên giờ máy (kể cả công việc tiến độ mà màn hình chưa chọn được).
- Ảnh chụp mới `docs/anh-giao-dien/cham-cong-khoi-may-dien-thoai.png`; ảnh lập thẻ, chi tiết thẻ chụp lại có khối máy. Kiểm tra tràn ngang 215 lượt trang (tại máy làm việc).

Chưa có: chọn công việc tiến độ cho dòng máy; cảnh báo máy không được điều động (M13-8).

## 16. Ghi chú triển khai M13-5 (28/11/2026, luồng A)
Đã làm: nhiên liệu, kế hoạch bảo dưỡng, lệnh sửa chữa và bảo dưỡng — `app/server/src/machines/maintenance-calc.ts` (hàm thuần: tiêu hao, kế hoạch đến hạn, luồng trạng thái lệnh, trạng thái máy khi xong, thời gian dừng máy), `machine-service.ts` (lần đổ từ phiếu kho, tiêu hao theo khoảng ngày, trạng thái kế hoạch × máy, tự tạo lệnh bảo dưỡng, nhắc `MAY_THI_CONG`), `machine-service.controller.ts`; migration `20261128120000_viec_m13_5_nhien_lieu_bao_duong` (đối tượng xuất kho `MAY_THI_CONG`, `StockVoucher.machineId`, `StockVoucherLine.workOrderId`, bảng `FuelLog`, `MaintenancePlan`, `WorkOrder`, `WorkOrderEvent`; chỉ mục duy nhất có điều kiện "một kế hoạch × máy chỉ một lệnh mở"). Cấu hình `mayThiCong` thêm `nguongLechTieuHaoPhanTram` (15), `soNgayDanhGiaTieuHao` (30), `soNgayNhacLenhTon` (3). 8 bài kiểm thử (`tests/server/machine-service.test.ts`), phủ bài bắt buộc 8 (phần nhiên liệu, tiêu hao) và 9. Chưa có màn hình (M13-7).

- **Đường dẫn**: `GET/POST may/:id/nhien-lieu` (lần đổ trong khoảng ngày kèm tiêu hao; ghi đổ ngoài `{ duAnId, ngay, soLit, soChungTu?, soTien?, soDongHo?, ghiChu? }`); `GET/POST bao-duong`, `PATCH bao-duong/:id`, `POST bao-duong/quet`; `GET/POST lenh-sua-chua` (báo hỏng `{ mayId, duAnId, moTa, mucDo }`), `GET lenh-sua-chua/:id` (lịch sử trạng thái, phụ tùng đã xuất), `POST lenh-sua-chua/:id/chuyen`. Phiếu xuất kho nhận `doiTuongXuat: 'MAY_THI_CONG'`, `mayId`, và ở dòng `lenhSuaChuaId`. Ảnh đính kèm: đối tượng `WorkOrder`, `FuelLog`.
- **Nhiên liệu**: ghi sổ phiếu xuất cho máy thì mỗi dòng không gắn lệnh là một lần đổ nguồn KHO (cùng giao dịch, không trùng khi chạy lại); phiếu hoàn của phiếu đó tạo lần đổ âm. Đổ ngoài chỉ lưu số lít; số tiền chỉ lưu, không ghi sổ chi phí, che `null` với người không có `DON_GIA_NOI_BO_XEM`. Số đồng hồ lúc đổ (nếu ghi) thêm một lần ghi đồng hồ nguồn NHIEN_LIEU.
- **Tiêu hao**: lít ÷ giờ chạy (thẻ đã duyệt, chưa bị đính chính) cùng khoảng, hoặc ÷ số ca, hoặc ÷ km × 100 (km theo đồng hồ đầu – cuối ca trên thẻ); lệch quá ±ngưỡng là "bất thường"; máy chưa có định mức không đánh giá. Trung tâm nhắc hạn đánh giá theo máy × dự án trong `soNgayDanhGiaTieuHao` ngày gần nhất.
- **Bảo dưỡng**: đến hạn theo giờ máy hoặc ngày (cái nào trước); sắp đến hạn theo mức báo trước (mặc định 10% chu kỳ). Lần làm gần nhất: lệnh bảo dưỡng xong gần nhất; không có thì mốc ghi ở kế hoạch (máy cụ thể); không có nữa thì lúc lập kế hoạch. Tự tạo lệnh khi có số đồng hồ mới (ghi tay, đổ ngoài, duyệt thẻ, lệnh xong), khi lập/sửa kế hoạch, khi bấm quét và hằng ngày cùng lượt gửi nhắc.
- **Lệnh**: MOI → DA_DUYET → DANG_SUA ⇄ CHO_PHU_TUNG → XONG → DONG; hủy được trước khi xong. Báo mức dừng máy: máy HONG ngay, bắt đầu tính dừng máy; DANG_SUA: máy DANG_SUA; XONG bắt buộc kết quả và số đồng hồ (máy có đồng hồ), ghi đồng hồ nguồn SUA_CHUA; xong hoặc hủy mà không còn lệnh nào khác giữ máy thì máy về trạng thái trước khi hỏng nếu là "đang làm", còn lại "sẵn sàng". Chi phí ngoài chỉ lưu (che như trên), chưa nối hóa đơn nhà cung cấp.
- **Nhắc `MAY_THI_CONG`** (người duyệt chấm công hoặc xử lý lệnh sửa chữa ở dự án): lệnh bảo dưỡng đến hạn chưa xử lý, kế hoạch sắp đến hạn, lệnh mới hoặc chờ phụ tùng quá `soNgayNhacLenhTon` ngày, tiêu hao bất thường.

Phiên tự động quyết, cần 368 xác nhận:
1. **Dự án của máy** (nơi máy đang ở) trước khi có điều động (M13-8): dự án của lần dùng gần nhất (thẻ chấm công đã duyệt có giờ máy, lần đổ nhiên liệu). Máy chưa dùng ở đâu thì lệnh bảo dưỡng tự tạo không gắn dự án: chỉ người toàn công ty (phòng thiết bị) thấy, không vào trung tâm nhắc hạn.
2. **Dòng nào là nhiên liệu** trên phiếu xuất cho máy: dòng không gắn lệnh sửa chữa; nếu hồ sơ máy có khai vật tư nhiên liệu thì chỉ dòng đúng vật tư đó.
3. **Kho công ty không xuất cho máy** (giữ quy tắc cũ: kho công ty chỉ xuất cho tổ đội); nhiên liệu cho máy đi qua kho công trình.
4. **Báo hỏng phải chọn dự án** nơi máy đang ở (người có `MAY_BAO_HONG` ở dự án đó); chỉ người toàn công ty có `MAY_SUA_CHUA_XU_LY` báo được không kèm dự án.
5. **Thay đồng hồ** sau lần bảo dưỡng: giờ đã chạy tính theo hiệu số đồng hồ nên sẽ âm (không đến hạn theo giờ) cho tới khi có lần bảo dưỡng mới hoặc sửa mốc lần làm gần nhất ở kế hoạch.

Chưa có: màn hình máy, lệnh sửa chữa, báo hỏng trên điện thoại, chọn máy ở phiếu xuất kho (M13-7); "máy có cờ đã gồm nhiên liệu thì phiếu xuất nhiên liệu không ghi thêm tiền" và ánh xạ phiếu xuất cho máy vào khoản mục máy (M13-9 — hiện phiếu xuất cho máy vẫn ghi sổ chi phí như vật tư xuất kho); nhắc máy thuê (M13-6).

## 17. Ghi chú triển khai M13-6 (28/11/2026, luồng A)
Đã làm: máy thuê — `app/server/src/machines/rental-calc.ts` (hàm thuần: giá trị theo chấm công áp mức tối thiểu, lệch hóa đơn, nằm không, tiền ước tính), `machine-rentals.controller.ts` (hợp đồng thuê, ghi trả, đối chiếu, nhắc); hóa đơn nhà cung cấp (M9-4) nhận thêm `thueMayId`, `kyThueTu`, `kyThueDen` và trả `doiChieuThueMay`; migration `20261128130000_viec_m13_6_may_thue` (bảng `MachineRental`; `SupplierInvoice` thêm `machineRentalId`, `rentalFrom`, `rentalTo`). Cấu hình `mayThiCong` thêm `soNgayNhacTruocTraMay` (7), `soNgayMayThueNamKhong` (3). 5 bài kiểm thử (`tests/server/machine-rentals.test.ts`), phủ bài bắt buộc 10. Chưa có màn hình (thẻ Thuê ở chi tiết máy: M13-7).

- **Đường dẫn**: `GET/POST thue-may`, `GET/PATCH thue-may/:id`, `POST thue-may/:id/tra` (`{ ngayTra, ghiChu? }`), `GET thue-may/:id/doi-chieu?tuNgay&denNgay`. Tệp hợp đồng: đối tượng đính kèm `MachineRental`.
- **Quyền**: lập, sửa, ghi trả: `MAY_SUA`. Đơn giá thuê: chỉ `DON_GIA_NOI_BO_XEM` ghi và xem (người khác nhận `null`, thấy `coDonGia`). Phòng thiết bị lập hợp đồng không có giá, kế toán ghi giá sau.
- **Giá trị theo chấm công** (kỳ cắt theo ngày nhận, ngày trả): GIO = giờ chạy đã duyệt; CA = số ca có giờ chạy; NGAY = số ngày có giờ chạy; THANG = số ngày thuê trong tháng ÷ số ngày của tháng. Mức tối thiểu theo ngày áp từng ngày thuê; theo tháng chỉ áp tháng trọn trong kỳ và trong thời gian thuê. Tiền = số lượng tính tiền × đơn giá, làm tròn một lần đến đồng (nửa lên — quy tắc mặc định của module tiền).
- **Hóa đơn thuê**: gắn hợp đồng thuê cùng dự án, cùng nhà cung cấp với đơn mua, bắt buộc kỳ thuê. Số tiền trước thuế khác giá trị theo chấm công thì thêm cảnh báo (người không xem được đơn giá chỉ thấy câu chung, không có số); không đổi trạng thái hóa đơn. Tiền thuê vào sổ chi phí qua hóa đơn như cũ.
- **Nhắc `MAY_THI_CONG`** (người có `MAY_SUA`, `MAY_SUA_CHUA_XU_LY` hoặc `CHAM_CONG_DUYET` ở dự án): sắp đến ngày trả dự kiến (trong 7 ngày), quá ngày trả mà chưa ghi trả, máy thuê nằm không (kèm tiền ước tính với người xem được đơn giá; chỉ thuê theo ngày, tháng).

Phiên tự động quyết, cần 368 xác nhận:
1. **Ngày làm việc** khi đếm máy nằm không: thứ Hai – thứ Bảy (Chủ nhật bỏ qua), đếm lùi từ hôm qua (thẻ hôm nay có thể chưa duyệt); giờ chạy đã duyệt ở bất kỳ dự án nào đều tính là có chạy. Chưa đọc lịch làm việc, ngày lễ của dự án.
2. **Tiền ước tính** của ngày nằm không: thuê theo ngày = đơn giá × số ngày; thuê theo tháng = đơn giá ÷ 30 × số ngày.
3. **Mức tối thiểu theo tháng** chỉ áp tháng trọn (tháng lẻ ở đầu, cuối kỳ không áp, không chia tỷ lệ); thuê theo tháng không có mức tối thiểu; thuê theo ngày chỉ có tối thiểu theo tháng.
4. **Một máy một hợp đồng thuê chưa trả** tại một thời điểm (trùng thời gian thì từ chối). Lập hợp đồng mới cho máy "đã trả" thì máy về "sẵn sàng".
5. **Ghi trả máy** không cho ngày sau hôm nay; đã trả thì chỉ còn sửa được đơn giá.

Chưa có: màn hình (M13-7); kết thúc điều động khi trả máy và cảnh báo nằm không trên bảng điều phối (M13-8).

## 18. Ghi chú triển khai M13-7 (28/11/2026, luồng A)
Đã làm: màn hình máy thi công — `app/web/src/pages/MachinePage.tsx`, hàm thuần `app/web/src/machines/model.ts`; máy chủ thêm `app/server/src/machines/machine-board.controller.ts` (chỉ đọc, không có tiền). Kiểm thử: 14 bài giao diện (`tests/web/machines.test.tsx`) và 3 bài máy chủ (`tests/server/machine-board.test.ts`).

- **Mục menu "Máy thi công"** (nhóm Thi công, không cần chọn dự án; hiện với người có một trong các quyền xem danh mục máy hoặc `MAY_CAU_HINH`; trên điện thoại mở từ "Thêm"). Đường dẫn: `may-thi-cong` (danh sách), `may-thi-cong/lenh-sua-chua`, `may-thi-cong/bao-hong[/<máy>]`, `may-thi-cong/cau-hinh`, `may-thi-cong/don-gia-noi-bo`; `may/<máy>[/<thẻ>]`; `lenh-sua-chua/<lệnh>`; `thue-may/<hợp đồng thuê>` (tra máy rồi mở thẻ Thuê). Dòng nhắc loại Máy thi công nay bấm sang đúng nơi (lệnh, thẻ Bảo dưỡng, thẻ Nhiên liệu, thẻ Thuê) theo khóa nhắc.
- **API mới**: `GET may-tong-quan` (KPI: tổng máy đang dùng, đang làm, hỏng/đang sửa, máy thuê nằm không, số máy có bảo dưỡng đến hạn; mỗi máy: dự án đang ở, số ngày nằm không, việc bảo dưỡng kế tiếp); `GET may/:id/gio-may?tuNgay&denNgay` (giờ chạy, giờ chờ theo ngày từ thẻ đã duyệt còn hiệu lực, qua lớp lọc phạm vi dự án, tối đa 366 ngày, mặc định 30 ngày).
- **Danh sách**: dải KPI, bảng máy (mã, tên, loại, sở hữu, trạng thái, đang ở dự án, giờ máy hiện tại, kiểm định còn hạn đến, bảo dưỡng kế tiếp), lọc theo chữ, loại, trạng thái, sở hữu, dự án đang ở; thêm máy (`MAY_SUA`).
- **Chi tiết máy** (thẻ): Thông tin (sửa hồ sơ và trạng thái, ghi đồng hồ, đơn giá giờ máy khi máy chủ trả); Giờ máy (biểu đồ cột SVG giờ chạy – giờ chờ, bảng đồng hồ); Nhiên liệu (lần đổ, tiêu hao so định mức do máy chủ tính, ghi lần đổ ngoài); Bảo dưỡng – sửa chữa (kế hoạch áp dụng có tình trạng, thêm kế hoạch theo máy hoặc loại máy, lệnh của máy); Kiểm định (kết luận PL-11 do máy chủ trả, ghi lần kiểm định); Điều động (chờ M13-8); Thuê (chỉ máy thuê: hợp đồng, cảnh báo nằm không, giá trị theo chấm công, ghi trả, lập hợp đồng).
- **Lệnh sửa chữa**: máy tính dạng cột theo trạng thái (lệnh hủy chỉ hiện khi chọn), điện thoại dạng danh sách thẻ; báo hỏng trên điện thoại (chọn máy, dự án — gợi ý theo nơi máy đang ở, mô tả, mức độ, chụp ảnh bằng ô chụp ảnh như nhật ký; ảnh gửi vào tệp đính kèm của lệnh sau khi lệnh tạo xong); chi tiết lệnh có dòng thời gian trạng thái, phụ tùng đã xuất, chi phí (che theo máy chủ), ảnh – biên bản, nút chuyển trạng thái cho người có `MAY_SUA_CHUA_XU_LY`.
- **Cấu hình** (`MAY_CAU_HINH` toàn công ty): `mayThiCong` (loại máy, ngưỡng, số ngày) và `chamCong` (giờ một công, giờ tối đa một ca, bước, số ngày nhắc, nghề, lý do vắng, lý do máy chờ). **Đơn giá nội bộ** (`DON_GIA_NOI_BO_XEM`): đơn giá công theo nghề × bậc hoặc riêng công nhân, đơn giá giờ máy theo từng máy của 368; chỉ xóa được dòng chưa đến ngày hiệu lực.

Phiên tự động quyết, cần 368 xác nhận:
1. **Báo hỏng chưa lưu được khi mất mạng** (đặc tả chỉ yêu cầu lưu offline cho chấm công, nhật ký); ảnh gửi lỗi thì lệnh vẫn tạo, màn hình lệnh nhắc đính kèm lại.
2. **"Bảo dưỡng kế tiếp"** của một máy là cặp kế hoạch × máy gần hạn nhất (đến hạn trước, rồi sắp đến hạn, rồi còn ít ngày, ít giờ nhất). **KPI "bảo dưỡng đến hạn"** đếm số máy, không đếm số kế hoạch.
3. **Người chỉ có quyền cấu hình** (quản trị) thấy mục menu để vào phần Cấu hình; danh sách máy và lệnh báo không có quyền.

Chưa có: điều động và lịch sử điều động (M13-8); chọn máy và lệnh ở phiếu xuất kho trên màn hình Vật tư kho (máy chủ đã nhận `doiTuongXuat: 'MAY_THI_CONG'`, `mayId`, `lenhSuaChuaId`); sửa, tắt kế hoạch bảo dưỡng trên màn hình (máy chủ đã có `PATCH bao-duong/:id`); sửa đơn giá hợp đồng thuê trên màn hình; xuất Excel danh sách máy; ảnh chụp màn hình mới (chưa chụp ở máy làm việc).

## 19. Ghi chú triển khai M13-8 (28/11/2026, luồng A)
Đã làm phần lõi (dữ liệu, API, cảnh báo, thông báo): `app/server/src/machines/dispatch-calc.ts` (hàm thuần: chồng ngày, trùng lịch, nơi đang ở, luồng trạng thái, sắp về – sắp đi), `dispatch-service.ts` (đọc điều động mọi dự án, cảnh báo trên thẻ chấm công, thông báo chỉ huy trưởng), `dispatch.controller.ts`; migration `20261128140000_viec_m13_8_dieu_dong` (bảng `ResourceAssignment` qua lớp lọc phạm vi dự án, ràng buộc CHECK đúng một đối tượng khớp loại và đến ngày không trước từ ngày). Thẻ Điều động ở chi tiết máy nay hiện lịch sử điều động. Kiểm thử: 7 bài máy chủ (`tests/server/dispatch.test.ts`, phủ bài bắt buộc 11 và phần "không được điều động" của bài 6), 1 bài giao diện. Màn hình lưới Điều phối và khối "Sắp về – sắp đi" trên màn hình: việc M13-8b.

- **Đường dẫn**: `GET dieu-dong?tuNgay&denNgay&loai&doiTuongId&duAnId&trangThai` (mặc định 4 tuần từ hôm nay, bỏ điều động hủy), `GET dieu-dong/:id`, `POST dieu-dong` (`{ loai, mayId|toDoiId|congNhanId, duAnId, tuNgay, denNgay?, trangThai?: KE_HOACH|XAC_NHAN, ghiChu?, chiPhiVanChuyen? }`), `PATCH dieu-dong/:id` (ngày, ghi chú, chi phí), `POST dieu-dong/:id/chuyen` (`{ trangThai, ngay?, ghiChu? }`), `GET noi-o?ngay&loai`, `GET du-an/:id/sap-ve-sap-di?ngay`. Mỗi điều động trả `trungLich` (điều động khác của cùng đối tượng chồng ngày; dự án người xem không thấy ghi "dự án khác", không có mã).
- **Quyền**: máy — `DIEU_PHOI_SUA` ở dự án đến; tổ đội, công nhân — `DIEU_PHOI_SUA` hoặc `NHAN_CONG_DANH_MUC_SUA` ở dự án đến. Xem: người có `DU_AN_XEM`, qua lớp lọc phạm vi (người theo dự án chỉ thấy điều động về dự án mình). Chi phí vận chuyển chỉ ghi cho máy, chỉ người có `DON_GIA_NOI_BO_XEM` ghi và xem (người khác nhận `null`); chưa ghi sổ chi phí (M13-9).
- **Trùng lịch**: cùng loại, cùng đối tượng, chồng ngày (tính cả hai đầu, đến ngày trống là mở), không hủy, không kết thúc. Lưu được ở kế hoạch kèm cảnh báo; lập thẳng ở XAC_NHAN, chuyển XAC_NHAN/DANG_O hoặc sửa ngày điều động đang giữ chỗ thành trùng thì từ chối (409) kèm danh sách trùng.
- **Luồng**: KE_HOACH → XAC_NHAN | HUY; XAC_NHAN → DANG_O | KE_HOACH | KET_THUC | HUY; DANG_O → KET_THUC. Kết thúc ghi đến ngày = ngày chọn (mặc định hôm nay) nếu sớm hơn đến ngày đã có. Đổi dự án đến: hủy rồi lập mới.
- **Nơi đang ở** tại ngày X: điều động XAC_NHAN/DANG_O phủ ngày X (nhiều cái thì cái bắt đầu muộn nhất). "Dự án đang ở" của máy ở tổng quan máy, lệnh bảo dưỡng tự tạo và nhắc kế hoạch sắp đến hạn (M13-5, M13-7) nay ưu tiên điều động phủ hôm nay, máy chưa có điều động thì vẫn theo lần dùng gần nhất.
- **Sắp về – sắp đi** (14 ngày tính cả hôm nay): về dự án này bắt đầu trong khoảng (đến); điều động ở đây hết hạn trong khoảng, hoặc điều động sang dự án khác bắt đầu trong khoảng của đối tượng đang ở đây ngay hôm trước (đi). Hết hạn ngày d rồi sang dự án khác ngày d + 1 chỉ hiện một dòng (dòng có dự án đích). Ghi chú của điều động sang dự án khác không hiện cho dự án đi.
- **Thông báo**: khi điều động máy hoặc tổ đội được xác nhận (lập ở XAC_NHAN hoặc chuyển sang), chỉ huy trưởng dự án đến và dự án nơi đối tượng ở ngay trước ngày bắt đầu (kể cả điều động vừa kết thúc ngày đó) nhận thông báo trong ứng dụng (bảng thông báo của trung tâm nhắc hạn, loại Máy thi công). Điều lẻ công nhân không gửi thông báo.
- **Cảnh báo trên thẻ chấm công** (không chặn): tổ, công nhân có mặt, máy có giờ trên thẻ mà không có điều động XAC_NHAN/DANG_O về dự án của thẻ vào ngày thẻ. Công nhân được coi là có điều động nếu chính người đó hoặc tổ của thẻ có điều động.

Phiên tự động quyết, cần 368 xác nhận:
1. **Chỉ cảnh báo "không được điều động" với đối tượng đã dùng điều động** (có ít nhất một điều động không hủy ở bất kỳ đâu). Đối tượng chưa từng điều động không bị báo, để dự án chưa dùng bảng điều phối không bị cảnh báo tràn lan.
2. **Chưa lọc danh mục máy, tổ, công nhân theo điều động** cho người theo dự án (docs/49 mục 4.11): nếu lọc ngay thì dự án chưa nhập điều động sẽ không chọn được máy, tổ khi chấm công. Danh mục vẫn hiện đủ, không có tiền.
3. **Trùng lịch chỉ so cùng loại đối tượng**: điều lẻ một công nhân và điều cả tổ của người đó không so với nhau.
4. **Điều động đã kết thúc không còn tính là nơi đang ở** (đúng mục 3.4: chỉ XAC_NHAN, DANG_O); điều động đang ở chưa tự chuyển KET_THUC khi qua đến ngày (người điều phối ghi kết thúc).

Chưa có: màn hình lưới Điều phối, khối "Sắp về – sắp đi" trên tổng quan dự án và màn hình Chấm công, cấu hình tầm nhìn bảng điều phối (M13-8b); kết thúc điều động khi ghi trả máy thuê; nhắc KIEM_DINH theo dự án máy đang được điều động; chi phí vận chuyển vào sổ chi phí (M13-9).

## 20. Ghi chú triển khai M13-8b (28/11/2026, luồng A)
Đã làm: màn hình bảng điều phối và khối "Sắp về – sắp đi" — `app/web/src/pages/DispatchPage.tsx`, hàm thuần `app/web/src/machines/dispatch.ts`; cấu hình `mayThiCong` thêm `soTuanDieuPhoi` (mặc định 4, có ô ở màn hình cấu hình); màu dự án là biến `--dp-mau-0` … `--dp-mau-7` trong `theme.css`. Không thêm API (dùng API của M13-8). 8 bài kiểm thử giao diện (`tests/web/dispatch.test.tsx`).

- **Mục menu "Điều phối"** (nhóm Thi công, không cần chọn dự án; hiện với người có `DIEU_PHOI_SUA` hoặc `NHAN_CONG_DANH_MUC_SUA`; trên điện thoại mở từ "Thêm"). Đường dẫn `dieu-phoi`.
- **Máy tính**: bảng HTML (không thư viện lịch) — hàng là máy nhóm theo loại (máy ngừng dùng, đã trả không hiện) hoặc tổ đội đang dùng; cột là ngày của tầm nhìn 2/4 tuần từ thứ Hai (mặc định theo cấu hình), cột tên dính bên trái, cuộn ngang trong khung; ô tô màu theo dự án, mã dự án ở ngày đầu; kế hoạch viền nét đứt; trùng lịch (máy chủ trả) viền đỏ có sọc; dấu "Hỏng", "Đang sửa", "Bảo dưỡng đến hạn", "Sắp bảo dưỡng" ở tên máy; lọc loại máy, dự án, chỉ máy (tổ) rảnh; tuần trước, tuần sau; chú giải màu.
- **Hộp thoại**: bấm ô trống lập điều động (dự án đến — chỉ dự án mình có quyền, từ ngày, đến ngày có thể trống, ghi chú, chi phí vận chuyển với người xem được đơn giá, "xác nhận luôn"); máy chủ trả kèm trùng lịch thì báo đã lưu ở kế hoạch và hiện phần trùng. Bấm thanh điều động: xem trùng lịch, sửa ngày và ghi chú, nút theo trạng thái (xác nhận, đã đến, trả về kế hoạch, kết thúc có chọn ngày, hủy); máy chủ từ chối thì hiện lời báo.
- **Điện thoại**: danh sách theo máy (tổ), mỗi hàng các đoạn điều động gọn (dự án, khoảng ngày, trạng thái, nhãn trùng lịch) và nút lập điều động.
- **Khối "Sắp về – sắp đi"** trên tổng quan dự án và thẻ "Thẻ chấm công" của màn hình Chấm công: dòng sắp về/sắp đi, ngày, loại và tên đối tượng, dự án đích (dự án người xem không thấy ghi "Dự án khác"), trạng thái, ghi chú. Máy chủ từ chối hoặc chưa có API thì khối tự ẩn.

Phiên tự động quyết, cần 368 xác nhận:
1. **Ai thấy mục Điều phối**: người có `DIEU_PHOI_SUA` (phòng thiết bị, ban giám đốc) hoặc `NHAN_CONG_DANH_MUC_SUA` (chỉ huy trưởng, giám đốc dự án — điều động tổ đội của dự án mình). Người theo dự án chỉ thấy điều động về dự án mình (máy chủ lọc).
2. **Không kéo thả** thanh (đúng mục 6 điểm 4); sửa ngày bằng hộp thoại. Tầm nhìn chọn 2 hoặc 4 tuần (cấu hình cho phép 1–8 tuần).

Chưa có: bảng theo công nhân (điều lẻ người lập được qua API, chưa có lưới riêng); lọc danh mục theo điều động (xem mục 19 điểm 2); ảnh chụp màn hình mới.

## 21. Ghi chú triển khai M13-9 (28/11/2026, luồng A)
Đã làm: sổ chi phí M12 tự gom từ thẻ chấm công đã duyệt — `app/server/src/cost/timesheet-cost.ts` (phép tính, bút toán lẽ ra phải có của một thẻ, danh sách thiếu đơn giá), nối vào `cost-posting.ts` (cùng cách "so với sổ rồi ghi phần chênh" của M12-6); nối nhật ký `app/server/src/diary/diary-timesheet.ts`; migration `20261128150000_viec_m13_9_so_chi_phi_cham_cong` (nguồn `CHAM_CONG`, `CA_MAY`; thẻ chụp `overtimeFactorBp`, `idleCostRatioBp` lúc duyệt). 13 bài kiểm thử mới (9 máy chủ `tests/server/timesheet-cost.test.ts`, 3 giao diện `tests/web/diary-timesheet.test.tsx`, 1 cấu hình chi phí ở `tests/web/cost-config.test.tsx`), phủ bài bắt buộc 7, 8 (phần sổ), 13.

- **Ghi sổ khi duyệt** (cùng giao dịch): nhân công mỗi dòng phân bổ một bút toán (tổ `THEO_CONG`; tổ thầu phụ, khoán không ghi), ca máy mỗi dòng giờ máy của máy 368 một bút toán (máy thuê không ghi). Làm tròn nửa lên đến đồng một lần mỗi bút toán (`roundMoney`, `DEFAULT_ROUNDING`). Mã nguồn bút toán `<thẻ>/<dòng>`. Đính chính được duyệt: thẻ cũ hết hiệu lực → bút toán đảo (ngày hôm nay, mô tả "Đảo: …") rồi bút toán của thẻ mới.
- **Thiếu đơn giá**: `GET du-an/:id/chi-phi/thieu-don-gia` (CHI_PHI_XEM hoặc DON_GIA_NOI_BO_XEM; không có số tiền) — công nhân, máy của 368 có giờ mà chưa có đơn giá hiệu lực tại ngày thẻ. `POST du-an/:id/chi-phi/thieu-don-gia/ghi-bu` (CHI_PHI_GHI): đồng bộ lại sổ với mọi thẻ đã duyệt còn hiệu lực của dự án, chỉ thêm phần chênh, chạy lại không ghi trùng.
- **Dựng lại sổ** (`POST du-an/:id/chi-phi/so/dung-lai`) tính cả hai nguồn mới.
- **Phiếu xuất cho máy** (`MAY_THI_CONG`): khoản mục theo cấu hình mới `chiPhi.khoanMucXuatChoMay` (mặc định MTC). Đơn giá giờ máy hiệu lực tại ngày phiếu có cờ "đã gồm nhiên liệu" thì dòng xuất đúng loại nhiên liệu của máy, không gắn lệnh sửa chữa, không ghi tiền (lần đổ nhiên liệu vẫn ghi để đối chiếu tiêu hao); phụ tùng vẫn ghi.
- **Cấu hình**: `chiPhi.khoanMucTheoNguon` thêm `CHAM_CONG` (NC), `CA_MAY` (MTC) — cấu hình lưu trước M13-9 vẫn giữ các nguồn cũ (gộp theo từng nguồn); màn hình Quản trị › Chi phí có thêm hai nguồn và ô khoản mục xuất cho máy. `mayThiCong.tyLeGioChoPhanVan` (mặc định 0) — có ô "Tính giờ máy chờ vào chi phí (%)" ở cấu hình máy.
- **Nhật ký**: `GET du-an/:id/nhat-ky/tu-cham-cong?ngay&ca` (NHAT_KY_LAP) gợi ý nhân lực (số người có mặt theo tổ, đơn vị thi công = đối tác của tổ) và thiết bị (tổng giờ chạy theo máy) từ thẻ đã duyệt còn hiệu lực cùng dự án, ngày, ca; nút "Lấy từ chấm công" trên màn hình lập nhật ký (dòng cùng tên được cập nhật, dòng tự ghi khác giữ nguyên). Chi tiết nhật ký trả `chamCong` (số người nhật ký – số người có mặt trên thẻ, lệch) và hiện lời báo "Lệch với chấm công" — không chặn xác nhận.
- Khối "Sắp về – sắp đi" ở tổng quan dự án đã làm ở M13-8b.

Phiên tự động quyết, cần 368 xác nhận:
1. **Máy tính theo ca có nhiều dòng công việc trên một thẻ**: một thẻ có giờ chạy là một ca (như đối chiếu thuê máy M13-6), chia cho các dòng theo tỷ lệ phút chạy.
2. **Thẻ chụp hệ số làm thêm và tỷ lệ giờ chờ lúc duyệt** (như số phút một công), để đổi cấu hình sau không làm lệch sổ. Đơn giá công, giờ máy thì không chụp: thêm hoặc đổi đơn giá lùi ngày thì "dựng lại sổ" báo lệch và "ghi bù" ghi phần chênh.
3. **Cách ghi chi phí của tổ** lấy theo tổ hiện tại (không chụp lúc duyệt).
4. **Số người của nhật ký** để so lệch = tổng số lượng các dòng nhân lực; số người chấm công = số công nhân khác nhau có mặt trên các thẻ đã duyệt cùng ngày, ca. Bên giám sát cũng thấy số đếm này (không có tên, tiền).
5. Bút toán 0 đồng (nhiên liệu đã gồm trong đơn giá) không ghi vào sổ thay vì ghi dòng 0 đồng kèm ghi chú như đặc tả gợi ý — sổ chỉ ghi phần chênh nên dòng 0 đồng không có tác dụng; ghi chú để ở mã.

Chưa có (chuyển sang M13-9b): màn hình danh sách thiếu đơn giá và nút ghi bù trong mục Chi phí; dữ liệu giả lập tổ đội, công nhân, máy, thẻ chấm công đã duyệt trong bộ toàn chuỗi.

## 22. Ghi chú triển khai M13-9b (28/11/2026, luồng A)
Đã làm: mục **"Chưa có đơn giá"** ở thẻ Sổ chi phí (`MissingRates` trong `app/web/src/pages/CostPage.tsx`, hàm gộp `groupMissingRates` trong `app/web/src/cost/model.ts`) — gộp theo công nhân, máy (số thẻ, tổng giờ, ngày sớm nhất bấm ra thẻ chấm công), không có số tiền; người có `CHI_PHI_GHI` bấm "Ghi bù". Bút toán nguồn chấm công, ca máy trong sổ bấm ra thẻ chấm công. **Dữ liệu giả lập** nhân công – máy trong bộ toàn chuỗi (khóa `nhanCongMay`, `app/server/src/seed/fake-labor-loader.ts`, nạp qua API; lệnh nạp nạp thêm được cho máy đã có bộ toàn chuỗi). Số người theo tổ ở "Lấy từ chấm công" không thêm chữ "Tổ" khi tên tổ đã bắt đầu bằng "Tổ". 4 bài kiểm thử mới (3 giao diện `tests/web/cost-missing-rates.test.tsx`, 1 ở bài nghiệm thu toàn chuỗi; thêm kiểm tra dữ liệu giả vào bài sẵn có); bài nghiệm thu toàn chuỗi cập nhật tổng thực tế 294.840.000 đồng (2,41%).

Chưa có: ảnh chụp màn hình; liên kết thẳng từ dòng thiếu đơn giá sang màn hình thêm đơn giá công/giờ máy.
