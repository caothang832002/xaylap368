# Đặc tả M11 — Thay đổi hợp đồng: phát sinh, điều chỉnh giá, điều chỉnh tiến độ

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-1). Căn cứ: PL-25, PL-26, PL-27, PL-30 (đề xuất của GPT trong `docs/10`, **chưa đối chiếu bản gốc**, Issue #35); dùng lại TC-PL-018. Phần riêng của 368 (hạn mức duyệt, đánh số, có cho thanh toán trước phụ lục hay không) là cấu hình có giá trị mặc định. Chỉ học chức năng của phần mềm khác, không chép giao diện hay câu chữ.

## 1. Mục tiêu
Quản lý mọi thay đổi của hợp đồng sau khi ký — khối lượng và công việc phát sinh, điều chỉnh đơn giá, gia hạn tiến độ — từ lúc sự việc xảy ra ở công trường đến khi bên giao thầu chấp thuận và được ghi vào phụ lục, để:
- không bỏ sót phát sinh (mỗi phiếu hỏi đáp, sự việc nhật ký, lệnh dừng có ảnh hưởng chi phí, tiến độ đều thành đầu mối theo dõi);
- không thanh toán phát sinh chưa được chấp thuận (TC-PL-018);
- biết ngày hoàn thành hợp đồng **hiện hành** sau các lần gia hạn và còn bao nhiêu ngày;
- không lỡ hạn thông báo với bên giao thầu (PL-30).

## 2. Phạm vi
- Có: sổ thay đổi theo hợp đồng (cả nhận thầu và giao thầu); dòng phát sinh (tăng, giảm khối lượng dòng BOQ có sẵn; công việc mới chưa có trong BOQ); dòng điều chỉnh giá (đơn giá điều chỉnh đã duyệt theo khoảng thời gian; số tiền điều chỉnh theo kỳ); mốc hợp đồng và dòng gia hạn; luồng duyệt nội bộ theo hạn mức cấu hình; ghi quyết định của bên giao thầu; sinh phụ lục nháp; nối sang kỳ thanh toán M4; nhắc hạn; đẩy thay đổi xuống hợp đồng thầu phụ.
- Không có ở bản này: **công thức điều chỉnh giá theo chỉ số giá** (chờ văn bản gốc Điều 24 NĐ 210/2026, Issue #35 — không đặt công thức theo trí nhớ); tính tiền phạt chậm tiến độ (PL-32, chỉ hiện số ngày chậm); tiến độ thi công chi tiết (DS-2 làm, sẽ đọc mốc hợp đồng của M11); khiếu nại, tranh chấp đầy đủ (PL-30, PL-34 — bản này chỉ có hạn thông báo); AI.

## 3. Dữ liệu
Tên trường gợi ý; luồng A đặt tên tiếng Anh. Tiền là số nguyên đồng (`BigInt`), khối lượng `Decimal(20,4)`, tỷ lệ phần vạn — như mục 4.2 `docs/40`.

- **Hồ sơ thay đổi** (`ContractChange`): dự án, hợp đồng, số thứ tự trong hợp đồng, số hiệu (tiền tố theo loại, cấu hình: `PS-`, `DCG-`, `GH-` + số thứ tự 3 chữ số), **loại** (`PHAT_SINH`, `DIEU_CHINH_GIA`, `GIA_HAN`), tiêu đề, mô tả, **nguồn gốc** (`CDT_YEU_CAU`, `THAY_DOI_THIET_KE`, `DIEU_KIEN_HIEN_TRUONG`, `NHA_THAU_DE_XUAT`, `BIEN_DONG_GIA`, `BAT_KHA_KHANG`, `KHAC`), ngày xảy ra sự việc, hạn thông báo (tính ra, mục 4.6), ngày đã thông báo và văn bản thông báo, trạng thái (mục 4.1), giá trị đề nghị và số ngày đề nghị (tính từ dòng, chụp khi gửi), giá trị và số ngày được chấp thuận, quyết định của bên giao thầu (ngày, số văn bản, tệp đính kèm — dùng bảng `Attachment` có sẵn), phụ lục kết quả (`contractVersionId` trỏ `ContractVersion`), thay đổi cha (khi đẩy xuống thầu phụ), người lập, thời điểm, lý do hủy.
- **Căn cứ của thay đổi** (`ContractChangeSource`): thay đổi, loại nguồn (`RFI`, `SU_VIEC_NHAT_KY`, `LENH_DUNG`, `BAN_VE`, `DE_TRINH`, `TON_TAI`), mã bản ghi nguồn. Trỏ tới bảng có sẵn: `Rfi`, `SiteDiaryIncident`, `StopWorkOrder`, `DrawingRevision`, `Submittal`, `SiteIssue`. Không chép nội dung nguồn.
- **Dòng phát sinh** (`ContractChangeLine`, loại `PHAT_SINH`): phần hợp đồng; `boqLineKey` của dòng có sẵn **hoặc** trống nếu là công việc mới (khi đó có mã, nội dung, đơn vị, hạng mục WBS, mục); khối lượng tăng giảm đề nghị (có thể âm); đơn giá đề nghị; **căn cứ đơn giá** (`DON_GIA_HOP_DONG`, `DON_GIA_TUONG_TU`, `DON_GIA_MOI`) và ghi chú căn cứ; thành tiền đề nghị (làm tròn theo dòng); khối lượng, đơn giá, thành tiền được chấp thuận; `newLineKey` (khóa dòng sinh ra khi tạo phụ lục, với công việc mới).
- **Dòng điều chỉnh giá** (`ContractChangePriceLine`, loại `DIEU_CHINH_GIA`), hai cách:
  - `DON_GIA`: `boqLineKey`, áp từ ngày – đến ngày (theo ngày cuối kỳ thanh toán), đơn giá điều chỉnh đề nghị và được chấp thuận. Không lưu công thức; người lập đính kèm bảng tính của mình.
  - `SO_TIEN`: số tiền điều chỉnh (có thể âm), kỳ thanh toán sẽ nhận (chọn khi đưa vào kỳ, mục 4.5).
- **Mốc hợp đồng** (`ContractMilestone`): hợp đồng, mã, tên, loại (`KHOI_CONG`, `TRUNG_GIAN`, `HOAN_THANH`), ngày theo hợp đồng gốc, ngày thực tế đạt (ghi tay, có người ghi), thứ tự. Hợp đồng có `durationDays` mà chưa có mốc thì luồng A tạo sẵn mốc `HOAN_THANH` = ngày hiệu lực + số ngày (người dùng sửa được).
- **Dòng gia hạn** (`ContractChangeTimeLine`, loại `GIA_HAN`): mốc, số ngày đề nghị, số ngày được chấp thuận (số nguyên, có thể âm khi rút ngắn).
- **Bước duyệt nội bộ** (`ContractChangeApproval`): thay đổi, cấp (1, 2…), vai trò yêu cầu, quyết định (`DUYET`, `TRA_LAI`), người, thời điểm, ý kiến. Không sửa, không xóa.
- **Cấu hình** (bảng `AppSetting` có sẵn, khóa `thayDoi`): tiền tố số hiệu; hạn mức duyệt (mục 4.2); số ngày nhắc trước hạn thông báo (mặc định 7, 3, 1); số ngày chờ phản hồi của bên giao thầu trước khi nhắc (mặc định 30); mặc định "cho thanh toán phát sinh đã chấp thuận trước khi có phụ lục" (mặc định **tắt**). Mỗi hợp đồng có thể ghi đè hai mục: số ngày phải thông báo kể từ ngày xảy ra sự việc (`noticeDays`, mặc định trống) và cờ cho thanh toán trước phụ lục.
- Lịch sử: mọi thay đổi ghi `AuditLog` có sẵn (người, thời điểm, trước – sau).

## 4. Quy tắc

### 4.1 Trạng thái
`NHAP` → `CHO_DUYET` (trình duyệt nội bộ) → `DA_DUYET` (đủ các cấp theo hạn mức) → `DA_GUI` (đã gửi bên giao thầu) → `CHAP_THUAN` | `CHAP_THUAN_MOT_PHAN` | `KHONG_CHAP_THUAN` → `DA_VAO_PHU_LUC` (phụ lục chứa thay đổi chuyển `HIEU_LUC`). `HUY` từ mọi trạng thái trước `CHAP_THUAN`, bắt buộc lý do.
- Trả lại ở `CHO_DUYET` về `NHAP`. Dòng chỉ sửa được khi `NHAP`; số đề nghị chụp lại khi trình duyệt và khi gửi.
- Hợp đồng `GIAO_THAU` (368 là bên giao): không có bước `DA_GUI`; duyệt đủ cấp nội bộ là quyết định của 368, chuyển thẳng `CHAP_THUAN` hoặc `CHAP_THUAN_MOT_PHAN` (người duyệt ghi số được chấp thuận).
- Ghi quyết định của bên giao thầu cần số văn bản và ngày; tệp đính kèm khuyến nghị (thiếu tệp thì cảnh báo, không chặn). `CHAP_THUAN_MOT_PHAN` bắt buộc ghi số được chấp thuận từng dòng; `CHAP_THUAN` lấy nguyên số đề nghị.
- Thay đổi đã `CHAP_THUAN` không sửa. Bên giao thầu đổi ý thì lập thay đổi mới (có thể giá trị âm) trỏ lại thay đổi cũ trong mô tả.

### 4.2 Hạn mức duyệt nội bộ (cấu hình của 368)
Mặc định (sửa ở cấu hình, không viết cứng):
- Cấp 1 — giám đốc dự án: mọi thay đổi.
- Cấp 2 — ban giám đốc: thêm khi |giá trị đề nghị| > 5% giá hợp đồng hiện hành **hoặc** > 2.000.000.000 đồng, hoặc khi tổng số ngày gia hạn đề nghị > 30 ngày.
- Người lập không tự duyệt; một người không duyệt hai cấp của cùng một thay đổi (IAM-02).
- Ngưỡng tỷ lệ so với giá của phiên bản hợp đồng hiệu lực tại ngày trình (hàm `effectiveVersionAt` có sẵn). Khi DS-4 có bộ luồng duyệt dùng chung thì chuyển cấu hình này sang đó.

### 4.3 Phát sinh (PL-25)
- Dòng có sẵn: khối lượng sau thay đổi = khối lượng ở phiên bản hiện hành + khối lượng tăng giảm; không được âm (chặn).
- Công việc mới: bắt buộc nội dung, đơn vị, phần hợp đồng, căn cứ đơn giá. Phần mềm **không** tự chọn hay tự tính đơn giá; quy tắc pháp lý `PL-25-CAN-CU-DON-GIA` (`CANH_BAO`, `CHUA_DOI_CHIEU`, tham số trống) chỉ nhắc "kiểm tra căn cứ xác định đơn giá theo hợp đồng và quy định".
- Thành tiền mỗi dòng = khối lượng × đơn giá, làm tròn theo từng dòng bằng quy tắc làm tròn của hợp đồng (`roundMoney` có sẵn); giá trị thay đổi = tổng các dòng.
- Dòng thuộc phần `TRON_GOI`: cho phép, kèm cảnh báo "phần trọn gói: kiểm tra điều khoản hợp đồng về phát sinh" (quy tắc `PL-25-TRON-GOI`, `CANH_BAO`, `CHUA_DOI_CHIEU`).
- **TC-PL-018**: phát sinh chưa ở `CHAP_THUAN`, `CHAP_THUAN_MOT_PHAN` hoặc `DA_VAO_PHU_LUC` không vào giá trị đề nghị của kỳ thanh toán. Đây là quy tắc nghiệp vụ (chặn), giữ đúng như M4-2 đang làm.

### 4.4 Sinh phụ lục
- Từ một hoặc nhiều thay đổi đã chấp thuận của cùng hợp đồng, người có quyền `HOP_DONG_SUA` bấm "Tạo phụ lục": tạo `ContractVersion` loại `PHU_LUC` trạng thái `NHAP` dựa trên phiên bản hiện hành (cơ chế chép BOQ có sẵn của M1), rồi: đổi khối lượng các dòng có sẵn theo số chấp thuận; thêm dòng mới (khóa dòng mới, ghi vào `newLineKey`); áp đơn giá điều chỉnh chấp thuận nếu thay đổi là điều chỉnh giá cách `DON_GIA` mà các bên thống nhất ghi vào phụ lục; giá trị phiên bản = giá trị cũ + tổng chấp thuận. Ngày hiệu lực do người lập nhập.
- Phụ lục đi theo luồng duyệt phụ lục có sẵn (`PHU_LUC_DUYET`, trần thanh toán mục 4.3 `docs/40`). Phụ lục `HIEU_LUC` → các thay đổi gắn với nó chuyển `DA_VAO_PHU_LUC`; phụ lục bị `HUY` → các thay đổi quay về `CHAP_THUAN`.
- Một thay đổi chỉ thuộc một phụ lục chưa hủy.
- Gia hạn đã chấp thuận **không bắt buộc** có phụ lục để có hiệu lực về ngày (mục 4.7); muốn ghi vào phụ lục thì gắn như trên (phụ lục không đổi giá trị).

### 4.5 Nối sang kỳ thanh toán (M4)
- Mặc định (cờ "thanh toán trước phụ lục" tắt): phát sinh chỉ được thanh toán qua dòng BOQ khi phụ lục hiệu lực — M4 đã làm đúng việc này, không cần đổi.
- Cờ bật (theo hợp đồng): trong kỳ, người lập chọn thay đổi đã chấp thuận chưa vào phụ lục và nhập số tiền đưa vào kỳ; tổng các kỳ không vượt giá trị chấp thuận (chặn). Khoản này thay cho ô "phát sinh đã duyệt" nhập tay của M4-2 (bỏ nhập tự do, giữ tương thích dữ liệu cũ). Khi phụ lục chứa thay đổi hiệu lực, số đã thanh toán qua đường này **tính vào lũy kế kỳ trước** của các dòng BOQ tương ứng (theo `boqLineKey` hoặc `newLineKey`, chia theo tỷ trọng thành tiền chấp thuận của từng dòng, phần lẻ dồn vào dòng có thành tiền lớn nhất), để không thanh toán hai lần.
- Điều chỉnh giá cách `DON_GIA`: dòng kỳ theo khối lượng thuộc dòng BOQ có đơn giá điều chỉnh chấp thuận phủ ngày cuối kỳ thì phần chênh = (đơn giá điều chỉnh − đơn giá hợp đồng) × khối lượng kỳ này, làm tròn theo dòng, cộng vào "điều chỉnh giá" của kỳ (thay cho số nhập tay). Bảng tổng hợp kỳ hiện chi tiết theo thay đổi.
- Điều chỉnh giá cách `SO_TIEN`: người lập chọn đưa vào một kỳ chưa trình duyệt; mỗi dòng chỉ vào một kỳ.
- Điều chỉnh chấp thuận sau khi kỳ trong khoảng áp dụng đã chốt: không sửa kỳ cũ; sinh bản ghi "cần điều chỉnh" (dùng bảng `PendingAdjustment` có sẵn, thêm cột trỏ thay đổi, cho `versionId` trống) với số chênh tính sẵn; người lập đưa vào kỳ sau.
- Ô "điều chỉnh giá" nhập tay của M4-2 vẫn giữ cho dữ liệu cũ nhưng phải chọn thay đổi làm căn cứ khi số khác 0.

### 4.6 Hạn thông báo (PL-30)
- Hạn thông báo = ngày xảy ra sự việc + `noticeDays` của hợp đồng. Hợp đồng chưa khai `noticeDays`: không tính hạn, hiện cảnh báo "hợp đồng chưa khai thời hạn thông báo" trên sổ thay đổi. Không lấy số ngày từ quy định khi chưa đối chiếu; quy tắc `PL-30-HAN-THONG-BAO` (`CANH_BAO`, `CHUA_DOI_CHIEU`, tham số trống) để ghi căn cứ về sau.
- Chưa ghi "đã thông báo" mà đến các mốc nhắc → vào trung tâm nhắc hạn, loại mới `THAY_DOI`; quá hạn → nhãn đỏ "quá hạn thông báo" (chỉ cảnh báo, không chặn lập hay gửi).
- `DA_GUI` quá số ngày chờ phản hồi cấu hình mà chưa có quyết định → nhắc loại `THAY_DOI`.

### 4.7 Điều chỉnh tiến độ (PL-27)
- Ngày hiện hành của một mốc tại ngày X = ngày gốc + tổng số ngày chấp thuận của các thay đổi `GIA_HAN` ở `CHAP_THUAN`, `CHAP_THUAN_MOT_PHAN`, `DA_VAO_PHU_LUC` có ngày quyết định ≤ X. Truy được ngày hiện hành tại bất kỳ ngày nào (như trần thanh toán).
- Số ngày chậm của mốc = ngày thực tế đạt (hoặc hôm nay nếu chưa đạt) − ngày hiện hành, nếu dương. Chỉ hiện, không tính phạt (PL-32 ngoài phạm vi).
- Mốc chưa đạt sắp đến ngày hiện hành → nhắc loại mới `MOC_HOP_DONG` (mốc nhắc mặc định 30, 15, 7 ngày, dùng `reminderLevel` có sẵn).
- **Sự kiện căn cứ gợi ý** khi lập gia hạn: lệnh dừng thi công của dự án (`StopWorkOrder`; số ngày dừng = ngày cho thi công lại − ngày dừng, đang dừng thì tính đến hôm nay), sự việc nhật ký loại `DUNG_THI_CONG`, `THAY_DOI_THIET_KE`, phiếu hỏi đáp có `scheduleImpact = true`, thay đổi `PHAT_SINH` của cùng hợp đồng. Phần mềm chỉ liệt kê và cộng số ngày dừng để tham khảo; **không** tự đề xuất số ngày gia hạn.
- Gia hạn không có căn cứ nào → cảnh báo (quy tắc `PL-27-CAN-CU-GIA-HAN`, `CANH_BAO`, `CHUA_DOI_CHIEU`).
- Đánh dấu ảnh hưởng: phiếu hỏi đáp có `costImpact` hoặc `scheduleImpact` = true mà chưa gắn vào thay đổi nào → hiện trong mục "Đầu mối chưa xử lý" của sổ thay đổi (không nhắc hạn).

### 4.8 Đẩy xuống thầu phụ
- Từ thay đổi của hợp đồng nhận thầu, "Tạo thay đổi cho thầu phụ" chọn hợp đồng giao thầu con: chép các dòng có dòng giao thầu tương ứng (`parentLineKey`), đơn giá lấy theo hợp đồng giao thầu, người lập sửa được; ghi thay đổi cha.
- Tổng khối lượng phát sinh chấp thuận cho thầu phụ trên một dòng vượt khối lượng phát sinh chấp thuận của 368 trên dòng cha → cảnh báo (khi vào phụ lục, quy tắc SUB-01 có sẵn của M1 sẽ chặn nếu vượt khối lượng dòng cha).

### 4.9 Quy tắc pháp lý mới (dữ liệu ban đầu của bộ quy tắc, `initial-rules.ts`)
Bốn quy tắc, tất cả `CANH_BAO`, `CHUA_DOI_CHIEU`, tham số trống, căn cứ ghi theo `docs/10`: `PL-25-CAN-CU-DON-GIA`, `PL-25-TRON-GOI`, `PL-26-LOAI-GIA` (điều chỉnh giá cho phần không phải `DON_GIA_DIEU_CHINH` → cảnh báo "kiểm tra điều khoản điều chỉnh giá của hợp đồng"), `PL-27-CAN-CU-GIA-HAN`, `PL-30-HAN-THONG-BAO`. Kết quả kiểm tra lưu `LegalCheckResult` kèm mã và phiên bản quy tắc khi trình duyệt và khi gửi. **Không bật `CHAN`.**

## 5. Quyền
Quyền mới trong `permissions.ts`:

| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `THAY_DOI_LAP` | Lập, sửa nháp, trình duyệt, gửi, hủy thay đổi; ghi đã thông báo; lập mốc | Phòng hợp đồng, Chỉ huy trưởng (chỉ lập và sửa nháp loại `PHAT_SINH`, `GIA_HAN`; không thấy đơn giá giao thầu) |
| `THAY_DOI_DUYET` | Duyệt, trả lại một cấp nội bộ | Giám đốc dự án (cấp 1), Ban giám đốc (cấp 2) |
| `THAY_DOI_GHI_KET_QUA` | Ghi quyết định của bên giao thầu, ghi ngày thực tế đạt mốc | Phòng hợp đồng |
| `THAY_DOI_CAU_HINH` | Sửa cấu hình `thayDoi`, `noticeDays` và cờ thanh toán trước phụ lục của hợp đồng | Quản trị, Giám đốc dự án (chỉ mục của hợp đồng) |

- Xem sổ thay đổi: `DU_AN_XEM` trong phạm vi dự án (lớp lọc phạm vi có sẵn). Đơn giá, thành tiền của thay đổi trên hợp đồng giao thầu bị che với người không có `XEM_DON_GIA_GIAO_THAU` (lớp che trường có sẵn, áp cả API, Excel, bản in).
- Tạo phụ lục từ thay đổi: `HOP_DONG_SUA`; duyệt phụ lục: `PHU_LUC_DUYET` như cũ.
- Đưa phát sinh, điều chỉnh giá vào kỳ: `THANH_TOAN_LAP`.

## 6. Màn hình (theo `docs/60`, chỉ dùng bộ thành phần `components/ui`)
1. **Sổ thay đổi của dự án** — mục menu mới "Thay đổi hợp đồng" trong nhóm Hợp đồng (hiện với người có `DU_AN_XEM`, cần dự án đang chọn): `PageHeader` + nút "Lập thay đổi"; `KpiRow` 4 ô (giá trị phát sinh chờ chấp thuận, giá trị đã chấp thuận chưa vào phụ lục, số ngày gia hạn chờ chấp thuận, số thay đổi quá hạn thông báo); hàng lọc (hợp đồng, loại, trạng thái); `DataTable` (số hiệu, loại, tiêu đề, hợp đồng, giá trị đề nghị – chấp thuận, ngày đề nghị – chấp thuận, trạng thái bằng `StatusBadge`, hạn thông báo); khối "Đầu mối chưa xử lý" (phiếu hỏi đáp, lệnh dừng có ảnh hưởng chưa gắn).
2. **Chi tiết thay đổi**: đầu trang số hiệu, trạng thái, 3 ô số liệu; `Tabs`: *Nội dung* (thông tin, căn cứ — chọn từ danh sách bản ghi nguồn), *Dòng* (bảng dòng theo loại: phát sinh chọn dòng BOQ hoặc thêm công việc mới; điều chỉnh giá; gia hạn theo mốc, kèm bảng sự kiện căn cứ gợi ý và tổng ngày dừng tham khảo), *Duyệt* (các cấp cần, đã duyệt; ghi quyết định bên giao thầu), *Tệp*, *Lịch sử*. Nút theo trạng thái và quyền, lỗi máy chủ hiện cạnh nút (như M4-4). Cảnh báo pháp lý hiện bằng `Notice`, ghi rõ `CHUA-DOI-CHIEU`.
3. **Trong chi tiết hợp đồng**: thêm thẻ "Thay đổi" (danh sách thay đổi của hợp đồng, nút "Tạo phụ lục từ thay đổi đã chấp thuận") và thẻ "Mốc" (mốc, ngày gốc, ngày hiện hành, số ngày đã gia hạn, ngày thực tế, số ngày chậm; xem ngày hiện hành tại một ngày).
4. **Kỳ thanh toán** (M4-4): thẻ Tổng hợp có thêm bảng "Phát sinh và điều chỉnh giá theo thay đổi" thay cho ô nhập tự do.
5. **Điện thoại**: chỉ huy trưởng lập nhanh đề xuất phát sinh hoặc gia hạn từ công trường (tiêu đề, mô tả, ảnh, chọn căn cứ — phiếu hỏi đáp, sự việc, lệnh dừng; dòng khối lượng không bắt buộc), lưu nháp cho phòng hợp đồng hoàn thiện. Bảng vùng bấm ≥ 44px, không tràn ngang ở 390px.
6. Trung tâm nhắc hạn hiện thêm loại "Thay đổi hợp đồng" và "Mốc hợp đồng".

## 7. Kiểm thử bắt buộc
1. **TC-PL-018 (PL-25)**: phát sinh `DA_GUI` chưa chấp thuận không đưa vào kỳ được; sau `CHAP_THUAN` (cờ bật) đưa vào được, tổng các kỳ không vượt giá trị chấp thuận.
2. PL-25: thành tiền từng dòng làm tròn theo dòng rồi cộng; khối lượng sau thay đổi âm thì chặn; công việc mới thiếu căn cứ đơn giá thì không trình được.
3. Hạn mức: thay đổi dưới ngưỡng chỉ cần giám đốc dự án; vượt 5% hoặc vượt 2 tỷ hoặc gia hạn > 30 ngày cần thêm ban giám đốc; đổi cấu hình thì ngưỡng đổi theo; người lập không tự duyệt; một người không duyệt hai cấp.
4. Tạo phụ lục từ hai thay đổi đã chấp thuận: phụ lục nháp có đúng khối lượng mới và dòng mới; trần thanh toán chưa đổi khi phụ lục còn nháp; phụ lục hiệu lực → thay đổi `DA_VAO_PHU_LUC`, trần tăng đúng tổng chấp thuận; hủy phụ lục → thay đổi về `CHAP_THUAN`.
5. Không thanh toán hai lần: phát sinh đã thanh toán 40% qua đường "trước phụ lục", phụ lục hiệu lực, kỳ sau lũy kế kỳ trước của dòng mới bằng đúng số đã trả; tổng đến từng đồng.
6. PL-26: đơn giá điều chỉnh chấp thuận cho khoảng ngày → kỳ có ngày cuối trong khoảng tính chênh đúng theo dòng, kỳ ngoài khoảng không tính; điều chỉnh cho phần trọn gói hiện cảnh báo `PL-26-LOAI-GIA`, không chặn.
7. Điều chỉnh giá chấp thuận sau khi kỳ trong khoảng đã chốt: kỳ cũ không đổi, sinh bản ghi cần điều chỉnh với số chênh đúng.
8. PL-27: hai lần gia hạn 20 và 15 ngày cho mốc hoàn thành → ngày hiện hành đúng; truy tại ngày giữa hai quyết định ra ngày sau lần một; số ngày chậm đúng; gia hạn không căn cứ thì cảnh báo.
9. Sự kiện căn cứ: lệnh dừng đã cho thi công lại tính đúng số ngày dừng; lệnh đang dừng tính đến hôm nay.
10. PL-30: hợp đồng có `noticeDays` → nhắc đúng mốc, quá hạn hiện nhãn quá hạn, không chặn gửi; hợp đồng chưa khai thì có cảnh báo và không sinh nhắc; một mục không nhắc trùng trong cùng mốc.
11. Hợp đồng giao thầu: không có bước gửi, duyệt đủ cấp là chấp thuận; chỉ huy trưởng xem thay đổi của hợp đồng giao thầu không thấy đơn giá, thành tiền (cả API và Excel); đẩy xuống thầu phụ vượt khối lượng phát sinh dòng cha thì cảnh báo.
12. Phạm vi: người không thuộc dự án không thấy thay đổi; kết quả kiểm tra pháp lý lưu mã và phiên bản quy tắc; không quy tắc nào của M11 ở `CHAN`.

## 8. Chia việc
M11-1 dữ liệu chung, phát sinh, luồng duyệt theo hạn mức, ghi quyết định, căn cứ · M11-2 tạo phụ lục từ thay đổi, đẩy xuống thầu phụ · M11-3 mốc hợp đồng, gia hạn, sự kiện căn cứ, hạn thông báo, nhắc hạn · M11-4 điều chỉnh giá và nối kỳ thanh toán M4 (thanh toán trước phụ lục, chênh đơn giá, cần điều chỉnh) · M11-5 màn hình sổ thay đổi, chi tiết thay đổi, thẻ Thay đổi của hợp đồng, form điện thoại · M11-6 màn hình mốc, gia hạn, điều chỉnh giá trong kỳ thanh toán, nhắc hạn · M11-7 nối tổng quan lãnh đạo, dữ liệu giả lập, kịch bản trình diễn. Thứ tự: 1 → 2 → 3 → 4 → 5 → 6 → 7.

## 9. Điểm cần 368 xác nhận
1. **Hạn mức duyệt**: 5% giá hợp đồng, 2 tỷ đồng, 30 ngày gia hạn là mặc định do phiên tự động chọn; 368 đang phân cấp thế nào?
2. **Thanh toán phát sinh trước khi ký phụ lục**: mặc định tắt. Chủ đầu tư dự án Hà Nội có cho thanh toán theo văn bản chấp thuận trước phụ lục không?
3. **Cách điều chỉnh giá thực tế**: chủ đầu tư duyệt bảng đơn giá điều chỉnh, duyệt số tiền bù chênh lệch, hay áp công thức chỉ số trong hợp đồng? Nếu công thức, cần bản điều khoản hợp đồng và văn bản gốc (Issue #35) để làm phần tính.
4. **Thời hạn thông báo** trong hợp đồng của dự án Hà Nội (số ngày kể từ sự việc).
5. Mẫu hồ sơ đề nghị phát sinh, gia hạn mà chủ đầu tư yêu cầu (để làm bản in ở đợt sau); đánh số `PS-`, `DCG-`, `GH-` có hợp không.
6. Chỉ huy trưởng có được lập nháp đề xuất phát sinh, gia hạn từ công trường không (mặc định: có, chỉ nháp).
7. Ngày thực tế đạt mốc lấy theo biên bản nghiệm thu hoàn thành (M3) hay ghi tay (mặc định ghi tay).

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp việc cho luồng A)
- `docs/43` mục 3, 9: ô "phát sinh đã duyệt" và "điều chỉnh giá" nhập tay của kỳ thanh toán phải lấy từ thay đổi đã chấp thuận (mục 4.5); "dòng điều chỉnh khi phụ lục lùi ngày" dùng chung bảng `PendingAdjustment` mở rộng — làm trong M11-4.
- `docs/40` mục 3: hợp đồng chưa có ngày hoàn thành và mốc; M11 thêm bảng mốc riêng, không đổi bảng hợp đồng. Mục 11 của `docs/40` ghi "phát sinh, điều chỉnh giá: đợt sau" — nay là M11.
- `docs/46` M10: phiếu hỏi đáp đã có cờ ảnh hưởng chi phí, tiến độ; M11 đọc các cờ này. M7: trung tâm nhắc hạn thêm hai loại `THAY_DOI`, `MOC_HOP_DONG`. Tổng quan lãnh đạo thêm ô phát sinh chờ chấp thuận, gia hạn chờ chấp thuận, mốc quá hạn — làm trong M11-7.
- DS-2 (tiến độ thi công): dùng mốc hợp đồng và ngày hiện hành của M11 làm mốc ràng buộc, không tạo bảng mốc thứ hai. DS-4 (luồng duyệt theo hạn mức): chuyển cấu hình hạn mức mục 4.2 sang bộ dùng chung khi có.
