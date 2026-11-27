# Đặc tả bổ sung sau khảo sát lần 2 — tiến độ mở rộng, kế hoạch kỳ, báo cáo dựng sẵn, tổng quan lãnh đạo, trang Hôm nay, khởi tạo dự án và dự án mẫu, mua sắm, hồ sơ dự án, cổng nhà cung cấp, đọc phiếu đề nghị giấy

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-11). Nguồn: `docs/34` mục 2 và mục 4 (10 đầu việc). Bổ sung cho M12 (`docs/48`), M9 (`docs/45`), M8 và tổng quan lãnh đạo (`docs/46`), M20 (`docs/53`), M22 (`docs/55`); thêm ba phân hệ mới **M25** báo cáo dựng sẵn, **M26** trang Hôm nay – khởi tạo dự án – dự án mẫu, **M27** hồ sơ dự án và trạng thái theo từng bên. Phần lớn là quản trị nội bộ; chỗ nào chạm quy định thì gắn mã PL và để `CHUA-DOI-CHIEU`. **Chỉ học cách giải quyết nghiệp vụ** của phần mềm khác: không chép giao diện, câu chữ, bố cục, tên báo cáo; mọi màn hình theo `docs/60` và bộ thành phần `components/ui`.

Quy ước chung (như các đặc tả trước): tiền `BigInt` đồng, khối lượng `Decimal(20,4)`, tỷ lệ phần vạn, làm tròn một lần theo quy tắc của hợp đồng (`roundingRuleOf`); mọi bảng có `projectId` khi thuộc dự án và đi qua lớp lọc phạm vi dự án; số tiền người không có quyền thì máy chủ trả `null`, màn hình ghi "không được xem"; mọi đường dẫn xuất Excel khai trong `access/sensitive-routes.ts` (bài kiểm thử M8-2 bắt buộc); API mới **đóng với tài khoản ngoài** cho tới khi gắn `@ExternalAllowed` (M8-2). Phần riêng của 368 là cấu hình `AppSetting` có giá trị mặc định do phiên tự động đặt.

## 0. Ánh xạ 10 đầu việc của `docs/34` mục 4

| # | Đầu việc | Phần | Việc |
|---|---|---|---|
| 1 | Công việc tiến độ là trung tâm chi phí; kéo thả có xác nhận; cột "cần đạt đến hôm nay", "chênh lệch ngày"; chia sẻ chỉ đọc; lưu thành dự án mẫu | A1–A4, C3 | M12-8 … M12-12, M26-4, M26-5 |
| 2 | Kế hoạch tháng, tuần sinh từ tiến độ tổng; so thực hiện với kế hoạch kỳ | A5 | M12-13, M12-14 |
| 3 | Danh mục báo cáo dựng sẵn, đợt 1 năm báo cáo | B | M25-1 … M25-5 |
| 4 | Tổng quan lãnh đạo bổ sung; nhãn "chưa đủ dữ liệu chi phí" | D | TQ-3, TQ-4, TQ-5 |
| 5 | Trang "Hôm nay" của mỗi người | C1 | M26-1, M26-2 |
| 6 | Bước dẫn khởi tạo dự án, nút làm nhanh theo vai trò, dự án mẫu cầu – đường | C2, C3 | M26-3, M26-4, M26-5 |
| 7 | Mua sắm: so sánh báo giá, đánh giá nhà cung cấp, biên bản kiểm nhận | E | M9-9, M9-10, M9-11 |
| 8 | Hồ sơ dự án theo cây thư mục mẫu (cấu hình); trạng thái theo từng bên ở đề trình, hỏi đáp, tồn tại | F | M27-1 … M27-4 |
| 9 | Cổng cho bên ngoài: thêm nhà cung cấp, mở thêm phần việc cho thầu phụ, bên giám sát | G | M8-10, M8-11 |
| 10 | AI đọc phiếu giấy (đề nghị mua vật tư) thành bản nháp | H | M22-9 (phiếu giao hàng đã có ở M22-7, M22-8) |

Những khác biệt của mình mà khảo sát cho thấy phần mềm kia không có (`docs/34` mục 3) giữ nguyên trong các đặc tả gốc; đặc tả này không làm yếu đi điểm nào (che đơn giá theo vai trò, dùng khi mất mạng, quy tắc pháp lý có mã…).

---

## A. Tiến độ mở rộng (bổ sung M12, `docs/48`)

### A.1 Mục tiêu
Mở một công việc của bảng tiến độ là thấy đủ: dự trù theo định mức, thực tế từng ngày, vật tư – công – máy đã dùng, tiền đã chi, nhật ký liên quan, và lập được chứng từ ngay từ đó. Bảng tiến độ trả lời "hôm nay lẽ ra phải đạt bao nhiêu, đang hụt bao nhiêu ngày". Chỉnh kế hoạch bằng kéo thả nhưng có xác nhận và vết. Chủ đầu tư, tư vấn giám sát xem được tiến độ mà không thấy tiền. Có kế hoạch tháng và tuần sinh từ tiến độ tổng để giao cho hiện trường và so thực hiện.

### A.2 Phạm vi
- Có: trang **công việc – trung tâm chi phí** (chỉ đọc số liệu từ các phân hệ gốc, không sổ mới); thêm cột vào bảng tiến độ; **ba kiểu so** (hiện tại – thực tế, hiện tại – baseline, baseline – thực tế); tùy chỉnh cột theo người; **kéo thả thanh** trên Gantt có hộp xác nhận, lý do, lịch sử, cảnh báo phụ thuộc và trễ mốc hợp đồng; **chia sẻ chỉ đọc** cho tài khoản ngoài chủ đầu tư, tư vấn giám sát; **kế hoạch kỳ** (tháng, tuần) theo hợp đồng nhận thầu hoặc giao thầu.
- Không có: tự dời các việc sau theo đường găng (vẫn như M12: chỉ cảnh báo; kéo thả không dời việc khác); liên kết chia sẻ công khai không cần đăng nhập (chỉ qua tài khoản ngoài của M8-2, vì an toàn dữ liệu); mã công việc theo mã định mức nhà nước (không tự đặt danh mục mã; nếu 368 dùng thì nhập như mã WBS từ tệp — mục A.9).

### A.3 Dữ liệu
- **Không thêm sổ**. Trang công việc đọc: `ScheduleTask`, `ScheduleTaskQuantity` (M12); định mức vật tư theo dòng BOQ (`MaterialNorm`, M9-2); định mức hao phí nội bộ công – máy theo loại công việc (M21 mục 3.1, khi có); nhật ký đã xác nhận (M2); giờ công, giờ máy từ thẻ chấm công đã duyệt (M13, khi có); phiếu xuất kho đã ghi sổ (M9); sổ chi phí `CostEntry` theo dòng BOQ (cột `boqLineKey` do M21-5 thêm) và theo hạng mục (M12-6); kỳ thầu phụ (M4).
- **Lịch sử chỉnh kế hoạch** (`ScheduleTaskChange`, chỉ thêm): bản tiến độ, `taskKey`, kiểu (`KEO_THA`, `SUA_FORM`, `NHAP_TEP`), bắt đầu và kết thúc trước – sau, lý do (bắt buộc với `KEO_THA` và `SUA_FORM` khi bản tiến độ đang `DANG_DUNG`), cảnh báo lúc lưu (JSON: phụ thuộc bị vi phạm, mốc hợp đồng có nguy cơ trễ), người, thời điểm. Lần nhập tệp ghi một dòng cho mỗi việc đổi ngày.
- **Tùy chỉnh cột** (`UserTablePreference`, dùng chung cho mọi bảng sau này): người dùng, mã bảng (ví dụ `tien-do`), danh sách cột hiện và thứ tự. Mất thì về mặc định.
- **Cờ chia sẻ**: `ExternalAccessSetting` thêm `ownerSchedule` (chủ đầu tư xem tiến độ) và `supervisorSchedule` (tư vấn giám sát xem tiến độ), mặc định tắt như năm cờ M8-6.
- **Kế hoạch kỳ** (`PeriodPlan`): dự án, hợp đồng (nhận thầu hoặc giao thầu), loại (`THANG`, `TUAN`), từ ngày – đến ngày (tuần bắt đầu thứ Hai; tháng theo lịch), phiên bản, trạng thái (`NHAP`, `DA_GIAO` — đã gửi hiện trường, `DA_DONG`), người lập, người giao (người bấm "giao"), ghi chú. Một hợp đồng, một kỳ, một bản `DA_GIAO` (giao lại = phiên bản mới, bản cũ giữ). **Dòng** (`PeriodPlanLine`): kế hoạch, `taskKey` (tùy chọn), `boqLineKey` (tùy chọn, bắt buộc khi muốn so khối lượng), hạng mục WBS, khối lượng kế hoạch kỳ, tổ đội (`Crew` M13, tùy chọn) hoặc hợp đồng giao thầu, người phụ trách (tùy chọn), ghi chú.
- **Cấu hình** `AppSetting` khóa `tienDo` thêm: `cotMacDinh` (danh sách cột mặc định), `keoTha` (bật/tắt, mặc định bật; buộc lý do khi bản đang dùng, mặc định có), `keHoachKy` (thước đo thực hiện của kế hoạch nhận thầu: `NHAT_KY` mặc định; của kế hoạch giao thầu: `KY_THAU_PHU_DA_DUYET` mặc định, hoặc `NHAT_KY` khi nhật ký ghi theo hợp đồng giao thầu).

### A.4 Quy tắc

**A.4.1 Công việc – trung tâm chi phí** (chỉ đọc; mỗi số lấy đúng hàm của phân hệ gốc, không công thức mới ngoài phép nhân và cộng ghi dưới đây)
- *Dự trù*: theo từng dòng khối lượng của công việc: khối lượng kế hoạch, đơn giá hợp đồng (che theo quyền xem đơn giá như BOQ), thành tiền; vật tư = định mức M9-2 × khối lượng kế hoạch (dùng hàm "nhu cầu" của M9-2, chỉ đổi khối lượng đầu vào); công, giờ máy = định mức hao phí nội bộ M21 × khối lượng (khi M21-1 có; chưa có thì ghi "chưa có định mức công – máy").
- *Thống kê theo ngày*: mỗi ngày có hoạt động: khối lượng nhật ký đã xác nhận, vật tư xuất (phiếu xuất ghi sổ gắn dòng BOQ hoặc hạng mục của công việc), giờ công, giờ máy (thẻ đã duyệt), so định mức tương ứng và % vượt (phần vạn). Dùng lại bảng giá thành ngày của M21-5 khi có (cùng hàm), không tính lại riêng.
- *Chi phí*: bút toán `CostEntry` có `boqLineKey` thuộc công việc (hoặc cùng hạng mục khi bút toán không có dòng BOQ — ghi rõ "theo hạng mục, có thể gồm việc khác"); chỉ người có `CHI_PHI_XEM`.
- *Nhật ký*: danh sách nhật ký có dòng gắn dòng BOQ của công việc, bấm sang M2.
- *Lập nhanh từ công việc*: nút mở form đã có của phân hệ gốc, **điền sẵn** dự án, hạng mục, dòng BOQ: lập nhật ký (M2), đề xuất vật tư (M9-3), phiếu xuất (M9), phiếu hoàn (M9), việc giao (M20, liên kết `CONG_VIEC_TIEN_DO`), thẻ chấm công (M13). Không có phiếu thu chi trực tiếp từ công việc (thu chi đi theo hợp đồng ở M5). Nút chỉ hiện khi người dùng có quyền lập ở phân hệ gốc.
- Một công việc không có dòng khối lượng thì các thẻ dự trù, thống kê ghi "công việc chưa gắn dòng BOQ — gắn ở thẻ Khối lượng".

**A.4.2 Cột của bảng tiến độ** (tại ngày xem X, theo lịch làm việc M12)
- *Số ngày đã qua* = số ngày làm việc từ bắt đầu kế hoạch đến X (0 nếu chưa bắt đầu, tối đa bằng thời lượng).
- *Khối lượng cần đạt đến hôm nay* = khối lượng kế hoạch × % kế hoạch tại X (cùng cách tuyến tính của M12 mục 4.2), làm tròn 4 chữ số.
- *Khối lượng thực tế* = lũy kế nhật ký đã xác nhận (hàm M12-3).
- *Chênh lệch khối lượng* = thực tế − cần đạt.
- *Số ngày đạt theo khối lượng* = % thực tế × thời lượng (ngày làm việc, làm tròn xuống); *chênh lệch ngày* = số ngày đạt − số ngày đã qua (âm = chậm). Việc `NHAP_TAY` dùng % nhập tay; việc tóm tắt dùng % của nó.
- *Thành tiền kế hoạch – thực tế – còn lại* = khối lượng × đơn giá hợp đồng của phiên bản hiệu lực tại X (che như BOQ; người không có quyền thì cột ẩn và máy chủ trả `null`).
- *Ba kiểu so*: (1) ngày kế hoạch hiện tại với thực tế; (2) hiện tại với baseline được chọn (lệch ngày bắt đầu, kết thúc); (3) baseline với thực tế. Màn hình luôn ghi đang so kiểu nào, baseline nào.

**A.4.3 Kéo thả**
- Kéo thanh (dời cả việc) hoặc kéo mép phải (đổi ngày kết thúc) của việc `CONG_VIEC`, `MOC`; việc tóm tắt không kéo được (tính từ việc con). Thả ra → **hộp xác nhận** hiện ngày cũ – mới, thời lượng mới, các cảnh báo (phụ thuộc bị vi phạm với việc trước/sau, mốc hợp đồng M11 có nguy cơ trễ, ngày ngoài thời hạn hợp đồng), ô lý do → "Lưu" mới ghi; "Hủy" trả thanh về chỗ cũ. Không tự dời việc khác.
- Ngày thả làm tròn về ngày làm việc gần nhất theo lịch M12. Chỉ người có `TIEN_DO_SUA`; bản `LUU_TRU` không kéo được; baseline không bao giờ đổi khi kéo.
- Trên điện thoại không có kéo thả (không có Gantt); sửa ngày bằng form, vẫn ghi `ScheduleTaskChange`.
- Cảnh báo trễ mốc dùng đúng hàm của M12-3 (ngày hiện hành của mốc qua M11), không viết lại.

**A.4.4 Chia sẻ chỉ đọc**
- Bật cờ `ownerSchedule` / `supervisorSchedule` của dự án → tài khoản ngoài vai trò tương ứng xem bản tiến độ `DANG_DUNG` của **hợp đồng nhận thầu**: cây, ngày, baseline đã duyệt, % thực tế, % kế hoạch, chênh lệch, mốc. **Không** có cột tiền, không có tiến độ của hợp đồng giao thầu, không có dòng khối lượng gắn BOQ (chỉ %), không xuất Excel, không thấy lịch sử chỉnh và lý do.
- Hai lớp chặn như M8-2: đường dẫn gắn `@ExternalAllowed('CHU_DAU_TU','TU_VAN_GIAM_SAT')` và cờ kiểm ở lớp lọc; cập nhật bài kiểm thử chốt danh sách đường dẫn mở.

**A.4.5 Kế hoạch kỳ (tháng, tuần)**
- **Sinh từ tiến độ**: chọn hợp đồng, loại kỳ, kỳ → với mỗi dòng khối lượng của công việc có ngày kế hoạch giao với kỳ, khối lượng kỳ = phần của khối lượng kế hoạch rơi vào kỳ theo số ngày làm việc. Dùng **chung một hàm chia** với "khởi tạo từ tiến độ" của M21 mục 4.1 (hàm `splitQuantityByWorkdays(task, kỳ)` đặt ở M12; M21 gọi lại, không viết hai lần); phần lẻ dồn vào kỳ cuối của công việc. Có thể trừ đi khối lượng đã thực hiện trước kỳ (tùy chọn khi sinh, mặc định có: "kế hoạch kỳ = min(phần theo lịch + phần chậm trước đó, khối lượng còn lại)" — ghi rõ cách tính trên màn hình). Kế hoạch tuần sinh được từ kế hoạch tháng đã giao (chia theo ngày làm việc của tuần).
- Hợp đồng giao thầu: dòng lấy theo BOQ của hợp đồng giao thầu; số tiền theo đơn giá giao thầu chỉ hiện với `XEM_DON_GIA_GIAO_THAU`.
- Người lập sửa dòng, thêm dòng ngoài tiến độ (ghi "ngoài tiến độ"). Cảnh báo (không chặn): tổng kế hoạch kỳ của dòng BOQ vượt khối lượng còn lại của hợp đồng; dòng đang bị lệnh dừng (M2).
- **Giao**: `TIEN_DO_SUA` lập, chỉ huy trưởng hoặc giám đốc dự án bấm giao (người có `TIEN_DO_DUYET` hoặc chỉ huy trưởng của dự án); giao xong hiện cho hiện trường và vào khối "Kế hoạch tuần này" của trang Hôm nay (C1).
- **So thực hiện**: theo dòng: kế hoạch kỳ, thực hiện trong kỳ theo thước đo cấu hình (nhật ký đã xác nhận có ngày trong kỳ; hoặc khối lượng kỳ thầu phụ đã duyệt nội bộ có ngày kỳ trong kỳ — M4), % đạt (phần vạn); tổng theo hạng mục, theo tổ đội/thầu phụ. Kỳ đã qua mà chưa đóng thì tự đóng sau 7 ngày (chụp số liệu so sánh vào `PeriodPlan`, cấu hình).
- Kế hoạch kỳ **không thay** kế hoạch sản lượng có duyệt của M21 (đó là kế hoạch tiền theo năm có phiên bản duyệt); hai bên dùng chung hàm chia và chung nguồn tiến độ.

### A.5 Quyền
Dùng lại quyền M12: xem tiến độ và kế hoạch kỳ `DU_AN_XEM`; lập, sửa, kéo thả, lập kế hoạch kỳ `TIEN_DO_SUA`; giao kế hoạch kỳ `TIEN_DO_DUYET` hoặc chỉ huy trưởng của dự án; số tiền `CHI_PHI_XEM` (chi phí) và quyền xem đơn giá của BOQ (giá trị); bật cờ chia sẻ: quyền quản lý người dùng như năm cờ M8-6. Không thêm quyền mới.

### A.6 Màn hình
1. **Tiến độ** (M12-4) thêm: nút "Cột" (chọn và sắp xếp cột, lưu theo người); ô chọn kiểu so; các cột mới; Gantt cho kéo thả (con trỏ đổi hình, bóng thanh mờ khi kéo, hộp xác nhận `Dialog`); thẻ **Lịch sử chỉnh** (ai, lúc nào, cũ – mới, lý do).
2. **Chi tiết công việc** (M12-4) thành trang có `Tabs`: *Thông tin* (như M12), *Khối lượng*, *Dự trù*, *Thống kê theo ngày* (bảng ngày × khối lượng, vật tư, công, máy, % vượt tô màu; đường SVG nhẹ), *Chi phí* (theo quyền), *Nhật ký*; dải nút "Lập nhanh". Điện thoại: các thẻ xếp dọc, bảng ngày thành thẻ gọn, không tràn ở 390px.
3. **Kế hoạch kỳ** — thẻ mới trong mục Tiến độ: chọn hợp đồng, tháng/tuần; bảng dòng (công việc, dòng BOQ, khối lượng kỳ, tổ đội/thầu phụ, thực hiện, % đạt); nút "Sinh từ tiến độ", "Giao", "Xuất Excel". Điện thoại: chỉ huy trưởng xem kế hoạch tuần dạng thẻ theo tổ đội.
4. Trang rút gọn của tài khoản ngoài (M8-7) thêm nút "Tiến độ" khi cờ bật: bảng cây và Gantt chỉ xem, không cột tiền.

### A.7 Kiểm thử bắt buộc (M12 bổ sung)
1. Trang công việc: dự trù vật tư bằng đúng hàm nhu cầu M9-2 với khối lượng kế hoạch của công việc; thống kê ngày khớp từng số với nhật ký, phiếu xuất, thẻ chấm công gốc; nguồn chưa có thì ghi "chưa có", không hiện 0.
2. Trang công việc theo quyền: chỉ huy trưởng không có `CHI_PHI_XEM` nhận `null` ở thẻ chi phí; người không xem được đơn giá không thấy thành tiền dự trù.
3. Cột mới tại ngày X: cần đạt, chênh lệch khối lượng, số ngày đạt, chênh lệch ngày đúng trên bộ giả lập có Chủ nhật và ngày nghỉ cấu hình; việc chưa bắt đầu có số ngày đã qua = 0.
4. Ba kiểu so trả đúng ngày theo baseline được chọn.
5. Kéo thả: lưu có lý do ghi `ScheduleTaskChange` đủ trước – sau và cảnh báo; không có lý do khi bản đang dùng → từ chối; baseline không đổi; việc sau không tự dời; việc tóm tắt không dời được qua API; kéo làm việc gắn mốc vượt ngày hiện hành của mốc → cảnh báo trễ mốc có trong phản hồi.
6. Chia sẻ: cờ tắt → tài khoản ngoài nhận 403; cờ bật → chỉ thấy bản đang dùng của hợp đồng nhận thầu, phản hồi không có trường tiền, không có dòng BOQ, không có lịch sử chỉnh; dự án khác không mở; thầu phụ không xem được.
7. Kế hoạch kỳ: sinh từ tiến độ dùng chung hàm chia với M21 (cùng kết quả trên cùng đầu vào); phần lẻ dồn kỳ cuối; tổng các tháng của một công việc bằng khối lượng kế hoạch; kế hoạch tuần sinh từ tháng cộng lại bằng tháng.
8. So thực hiện: chỉ nhật ký đã xác nhận trong kỳ; giao thầu theo kỳ thầu phụ đã duyệt; % đạt làm tròn một lần; giao lại tạo phiên bản mới, bản cũ giữ nguyên.

---

## B. M25 — Báo cáo dựng sẵn

### B.1 Mục tiêu
Một **danh mục báo cáo** có nhóm, mỗi báo cáo chọn tham số, xem trên màn hình, xuất Excel; mỗi số bấm ra chứng từ gốc. Đợt 1 có năm báo cáo ưu tiên: báo cáo tuần của dự án, sản lượng thi công tháng, so sánh khối lượng giao – nhận, phát sinh so hợp đồng, tồn kho trong kỳ. Báo cáo tuần **tự soạn nháp**, người duyệt rồi gửi.

### B.2 Phạm vi
- Có: khung báo cáo (đăng ký trong mã), sáu nhóm (Tiến độ, Khối lượng – sản lượng, Vật tư, Nhân công – máy, Tiền, Đề xuất – mua sắm); năm báo cáo đợt 1; xuất Excel; mẫu báo cáo tuần mặc định cho M20 (soạn nháp, duyệt, gửi).
- Không có: trình tự dựng báo cáo tự do kiểu kéo thả trường; gửi báo cáo ra ngoài bằng email (để lớp `Notifier` khi có); biểu mẫu báo cáo theo quy định nhà nước (không đặt mẫu theo trí nhớ — PL-65, PL-71 chờ bản gốc). Các báo cáo khác (khoảng 40 như khảo sát liệt kê) để các đợt sau, thêm dần bằng cách đăng ký báo cáo mới.

### B.3 Dữ liệu
- **Không có bảng báo cáo.** Báo cáo khai trong mã (`reports/catalog/*.ts`): mã, tên, nhóm, mô tả cách tính (hiện trên màn hình), tham số (dự án hoặc toàn công ty, khoảng ngày, tháng, tuần, hợp đồng, kho…), quyền cần có, hàm chạy (gọi hàm truy vấn có sẵn của phân hệ gốc qua lớp lọc phạm vi và che trường), cột (kiểu tiền, khối lượng, phần vạn, ngày; cột tiền khai quyền che), hàm dựng liên kết nguồn cho từng ô. Báo cáo của phân hệ chưa làm thì không đăng ký.
- **Báo cáo đã lưu** (`SavedReportRun`, tùy chọn): người, mã báo cáo, tham số, thời điểm, tệp Excel (Attachment) — chỉ khi người dùng bấm "Lưu bản này" (để gửi kèm, đối chiếu sau). Mặc định không lưu.
- Cấu hình `AppSetting` khóa `baoCao`: báo cáo nào hiện cho vai trò nào ngoài quyền (mặc định theo quyền), số dòng tối đa xuất Excel (mặc định 50.000).

### B.4 Năm báo cáo đợt 1 (mỗi số lấy từ đúng hàm gốc)
1. **Báo cáo tuần của dự án** (`TUAN_DU_AN`): tuần (thứ Hai – Chủ nhật); khối: kết quả tuần (khối lượng nhật ký đã xác nhận theo hạng mục, so kế hoạch tuần A.4.5 nếu có), tiến độ (% thực tế – kế hoạch toàn dự án và các việc chậm, M12-3), nghiệm thu trong tuần (M3), đề trình – hỏi đáp – tồn tại mở và quá hạn (M10), sự việc và lệnh dừng (M2), an toàn (số họp đầu ca, sự cố — M23 khi có), vật tư nhập chính (M9), ảnh tiêu biểu (ảnh nhật ký trong tuần, người lập chọn), kế hoạch tuần tới (kế hoạch tuần đã giao, hoặc sinh từ tiến độ). Không có tiền trừ khi người xem có quyền.
2. **Sản lượng thi công tháng** (`SAN_LUONG_THANG`): theo hạng mục và dòng BOQ: khối lượng và giá trị theo ba thước đo của M21 mục 4.2 (nhật ký, nghiệm thu, thanh toán chốt), kế hoạch tháng (M21 nếu có, không thì kế hoạch kỳ tháng A.4.5), % đạt, lũy kế năm. Dùng đúng hàm của M21-3; nếu M21-3 chưa có thì báo cáo chưa đăng ký.
3. **So sánh khối lượng giao – nhận** (`SO_SANH_GIAO_NHAN`): theo dự án; ghép dòng BOQ nhận thầu với dòng BOQ giao thầu (bảng ghép mục B.5); mỗi cặp: khối lượng, đơn giá (hai bên — đơn giá giao thầu chỉ với `XEM_DON_GIA_GIAO_THAU`), thực hiện (nhật ký), nghiệm thu, thanh toán chốt của từng bên, chênh lệch đơn giá và chênh lệch khối lượng đã thanh toán (nhận − giao). Dòng chưa ghép hiện riêng ở hai nhóm "chỉ có ở nhận thầu", "chỉ có ở giao thầu".
4. **Phát sinh so hợp đồng** (`PHAT_SINH_SO_HOP_DONG`): theo hợp đồng nhận thầu: giá trị ban đầu (phiên bản 0), từng phụ lục và thay đổi M11 (loại, trạng thái, giá trị đề nghị – chấp thuận), giá trị hiện hành, % tăng; khối lượng theo dòng BOQ: ban đầu – hiện hành – chênh. Phần thay đổi chờ chấp thuận ghi riêng, không cộng vào hiện hành. Cần M11-2; trước đó chỉ lấy phụ lục M1.
5. **Tồn kho trong kỳ** (`TON_KHO_KY`): theo kho, vật tư: tồn đầu, nhập, xuất, hoàn, điều chuyển đến – đi, điều chỉnh kiểm kê, tồn cuối (số lượng; giá trị theo giá sổ kho chỉ với `KHO_XEM_GIA`). Dùng hàm sổ kho M9-1; tồn cuối phải bằng tồn của sổ tại ngày cuối kỳ.

### B.5 Quy tắc chung
- Mỗi ô số có liên kết nguồn: bấm ra danh sách bản ghi gốc đã cộng nên số đó (nhật ký, biên bản, kỳ, phiếu kho…), mở được bản ghi nếu người xem có quyền xem bản ghi đó.
- Xuất Excel dùng bộ ghi Excel đã có của các phân hệ (cùng thư viện, cùng định dạng tiền, cùng phần che); dòng đầu ghi tham số, thời điểm chạy, người chạy, "số liệu quản trị, không phải báo cáo theo mẫu nhà nước". Báo cáo có tiền hoặc đơn giá: khai nhóm nhạy cảm, ghi nhật ký truy cập trước khi trả tệp.
- **Bảng ghép nhận – giao** (`SubcontractLineMapping`): dòng BOQ giao thầu (`boqLineKey` của hợp đồng giao thầu) → dòng BOQ nhận thầu, hệ số quy đổi khối lượng (mặc định 1). Gợi ý ghép theo mã, tên gần đúng (người xác nhận). Bảng này cũng dùng được cho M21 (sản lượng tự làm) — ghi ở mục "điểm cần sửa". Quyền sửa: quyền mới `GHEP_GIAO_NHAN_SUA` (mặc định phòng hợp đồng, giám đốc dự án).
- **Báo cáo tuần tự soạn, duyệt, gửi**: dùng M20 báo cáo định kỳ (không dựng luồng thứ hai). M25-4 thêm vào M20: (a) loại phần mới `BAO_CAO_DUNG_SAN` trỏ tới một báo cáo của danh mục với tham số kỳ; (b) **mẫu mặc định** "Báo cáo tuần của dự án" (đối tượng `DU_AN`, chu kỳ tuần, áp cho chỉ huy trưởng các dự án đang thi công, người nhận giám đốc dự án; các phần: báo cáo `TUAN_DU_AN`, viết tay "Khó khăn, kiến nghị", kế hoạch kỳ sau) — nạp ở trạng thái **tắt**, quản trị bật; (c) trạng thái sau khi người nhận xem có thêm "đã duyệt để gửi" và nút "Gửi" ghi người gửi, nơi gửi (ghi tay: chủ đầu tư, tư vấn giám sát), tệp Excel/PDF chụp lúc gửi — gửi qua tài khoản ngoài khi dự án bật cờ `ownerReports` (thêm vào `ExternalAccessSetting`, mặc định tắt), không thì ghi nhận đã gửi ngoài phần mềm. Nội dung soạn nháp **không dùng AI** ở bản này (chỉ số liệu và mẫu câu cố định).
- Nếu hợp đồng quy định nhà thầu báo cáo định kỳ cho chủ đầu tư, hình thức và hạn là của hợp đồng: đề xuất **PL-71** (mục B.8); phần mềm chỉ nhắc hạn theo cấu hình mẫu báo cáo.

### B.6 Quyền
Mỗi báo cáo khai quyền cần (ví dụ tồn kho `KHO_XEM`, giá trị kho `KHO_XEM_GIA`, so sánh giao – nhận `DU_AN_XEM` và cột giao thầu `XEM_DON_GIA_GIAO_THAU`, sản lượng giá trị theo quyền của M21). Danh mục chỉ hiện báo cáo người dùng chạy được ở ít nhất một dự án. Quyền mới: `GHEP_GIAO_NHAN_SUA`.

### B.7 Màn hình
**Báo cáo** — mục menu mới "Báo cáo" (nhóm Chung, không bắt buộc chọn dự án): bên trái (máy tính) hoặc trên (điện thoại) danh sách nhóm và báo cáo, ô tìm; bên phải: mô tả cách tính, ô tham số, nút "Xem", "Xuất Excel", "Lưu bản này"; kết quả là `DataTable` có dòng cộng, ô bấm được mở `Dialog` danh sách nguồn. Điện thoại: báo cáo rộng hiện dạng thẻ theo nhóm dòng, không tràn ngang ở 390px; khuyên "xem đầy đủ trên máy tính" với báo cáo quá 6 cột. Trang **Ghép nhận – giao** trong mục Hợp đồng (bảng hai cột, gợi ý, xác nhận).

### B.8 Pháp lý
- Đề xuất **PL-71** (thêm vào bảng đề xuất `docs/10`): "Báo cáo của nhà thầu thi công cho chủ đầu tư trong quá trình thi công (tiến độ, khối lượng, chất lượng, an toàn): nội dung, kỳ báo cáo theo quy định quản lý chất lượng thi công và theo hợp đồng", căn cứ: văn bản quản lý chất lượng, thi công xây dựng hiện hành và hợp đồng — **chưa xác định điều khoản**, `CHUA-DOI-CHIEU`. Báo cáo tuần là mẫu nội bộ, không khẳng định đúng mẫu nào.
- PL-65 (báo cáo thống kê): không làm trong M25.

### B.9 Kiểm thử bắt buộc (M25)
1. Mỗi báo cáo đợt 1 trên bộ giả lập: tổng của báo cáo bằng số của API gốc (sản lượng = M21-3; tồn cuối = sổ kho tại ngày; phát sinh hiện hành = giá trị phiên bản hiệu lực M1; giao – nhận = kỳ thanh toán chốt hai bên).
2. Liên kết nguồn của một ô trả đúng các bản ghi cộng nên ô đó; người không có quyền xem bản ghi chỉ thấy số hiệu, không mở được.
3. Che: thủ kho chạy tồn kho trong kỳ không có cột giá trị (API và Excel); người không có `XEM_DON_GIA_GIAO_THAU` chạy giao – nhận không thấy đơn giá, thành tiền giao thầu.
4. Xuất Excel báo cáo có tiền ghi nhật ký truy cập trước khi trả tệp; đường dẫn xuất mới có trong danh sách nhạy cảm (bài kiểm thử M8-2 không hỏng).
5. Ghép nhận – giao: dòng chưa ghép hiện đúng nhóm; hệ số quy đổi áp đúng; gợi ý không tự ghi khi người dùng chưa xác nhận.
6. Báo cáo tuần qua M20: mẫu mặc định nạp ở trạng thái tắt; bật thì sinh kỳ cho chỉ huy trưởng dự án đang thi công; nộp chụp số liệu; "Gửi" chỉ sau khi người nhận duyệt; cờ `ownerReports` tắt thì chủ đầu tư không thấy báo cáo.
7. Tài khoản ngoài không gọi được API danh mục báo cáo.

---

## C. M26 — Trang Hôm nay, khởi tạo dự án, dự án mẫu

### C.1 Trang "Hôm nay"
- **Mục tiêu**: đăng nhập là thấy việc của mình hôm nay: quá hạn, đến hạn, chờ tôi duyệt – xác nhận – ký – trả lời, nhắc hạn, kế hoạch tuần của dự án mình, nút làm nhanh theo vai trò.
- **Không dựng nguồn việc thứ hai**: dùng **bộ đăng ký nguồn việc `task-sources`** của M20 (`docs/53` mục 3.2). Nếu M20-1 chưa làm khi làm M26-1 thì M26-1 dựng bộ đăng ký đúng như `docs/53` mục 3.2 với các nguồn đã có (nhật ký chờ xác nhận, biên bản chờ ký, đề trình – hỏi đáp chờ trả lời, tồn tại chờ đóng, kỳ thanh toán – đơn mua – đề xuất vật tư – hóa đơn nhà cung cấp – phụ lục chờ duyệt); M20-1 chỉ thêm nguồn việc M20.
- **Nội dung**: `KpiRow` (quá hạn, đến hạn hôm nay, chờ tôi xử lý, nhắc hạn chưa đọc); danh sách gộp (sắp như `docs/53` mục 4.5); khối "Kế hoạch tuần này" (A.4.5, dự án mình có vai trò); khối "Bản tin sáng" (M22, khi có); khối "Dự án gần đây" (5 dự án mở gần nhất, lưu theo người); **nút làm nhanh**.
- **Nút làm nhanh theo vai trò**: cấu hình `AppSetting` khóa `trangHomNay.lamNhanh` = danh sách {vai trò → các hành động} (hành động là hằng trong mã: lập nhật ký, phiếu nhập, phiếu xuất, đề xuất vật tư, mở tồn tại, yêu cầu nghiệm thu, lập kỳ thanh toán, ghi thu, ghi chi, giao việc, thẻ chấm công, họp an toàn đầu ca…; hành động của phân hệ chưa có thì bỏ qua). Mặc định: chỉ huy trưởng — nhật ký, đề xuất vật tư, mở tồn tại, yêu cầu nghiệm thu; kỹ thuật hiện trường — nhật ký, mở tồn tại; thủ kho — phiếu nhập, phiếu xuất; phòng vật tư — đơn mua, yêu cầu báo giá; kế toán — ghi thu, ghi chi; phòng hợp đồng — kỳ thanh toán; giám đốc dự án, ban giám đốc — giao việc. Nút chỉ hiện khi người đó có quyền làm việc đó ở dự án đang chọn (máy chủ vẫn kiểm).
- **Trang đầu**: sau đăng nhập, người dùng nội bộ vào "Hôm nay" (thay "Dự án"); tài khoản ngoài giữ trang dự án rút gọn (M8-7). Người dùng đổi được trang đầu của mình (Hôm nay, Tổng quan, Dự án) — lưu ở `UserTablePreference` mã `trang-dau`.

### C.2 Bước dẫn khởi tạo dự án
- **Danh sách bước** là cấu hình `AppSetting` khóa `khoiTaoDuAn.buoc`, mỗi bước có mã kiểm tra (hằng trong mã, mỗi mã một hàm đọc dữ liệu thật), tên hiển thị, bắt buộc hay không, đường dẫn làm bước đó. Bộ mặc định: (1) thông tin dự án đủ (chủ đầu tư, địa điểm, tọa độ công trường nếu M22-6 có); (2) có hợp đồng nhận thầu đã ký có BOQ; (3) có bản tiến độ đang dùng (M12); (4) có định mức vật tư cho các dòng BOQ chính (M9-2: tỷ lệ dòng có định mức theo giá trị ≥ ngưỡng, mặc định 80%); (5) có hợp đồng giao thầu (không bắt buộc); (6) có dự toán nội bộ đã duyệt (M12-5) — là "quỹ dự án" của 368; (7) đã gán người: giám đốc dự án, chỉ huy trưởng, thủ kho (vai trò theo dự án); (8) mẫu trường nhật ký và thành phần ký nghiệm thu đã chọn (M2, M3). Bước có phân hệ chưa làm thì tự ẩn.
- Trạng thái mỗi bước **tính khi xem** (không đánh dấu tay), trừ khi người có `DU_AN_SUA` đánh dấu "không áp dụng" có lý do (lưu `ProjectSetupWaiver`: dự án, mã bước, lý do, người, thời điểm).
- Hiện ở đầu trang chi tiết dự án cho tới khi đủ các bước bắt buộc; sau đó thu gọn thành một dòng "đã khởi tạo xong", mở lại được.
- **Thông tin dự án thêm**: nhóm dự án, lĩnh vực (giao thông – cầu, giao thông – đường, dân dụng, khác), giai đoạn (chuẩn bị, thi công, bảo hành, đã đóng) — danh sách là cấu hình `khoiTaoDuAn.danhMuc`; giai đoạn dùng để lọc ở Tổng quan và để chọn "dự án đang thi công" cho báo cáo tuần (B.5). Người theo dõi dự án (`ProjectFollower`: người dùng nội bộ nhận nhắc tóm tắt, không cấp quyền xem — quyền vẫn theo vai trò).

### C.3 Dự án mẫu
- **Mẫu** (`ProjectTemplate`): mã, tên, lĩnh vực, mô tả, nguồn (`TU_DU_AN` + mã dự án gốc, hoặc `NAP_SAN`), phiên bản, trạng thái (`NHAP`, `DANG_DUNG`, `LUU_TRU`), người lập, nội dung (JSON có lược đồ kiểm bằng `zod`): cây hạng mục WBS; bản tiến độ (công việc, cây, **thời lượng và độ lệch bắt đầu tính bằng ngày làm việc kể từ ngày khởi công**, phụ thuộc, mốc; không có ngày tuyệt đối); danh mục BOQ mẫu không đơn giá (mã, tên, đơn vị, gắn hạng mục — để tham khảo khi nhập BOQ thật, không tạo hợp đồng); định mức vật tư theo mã công việc mẫu; tỷ lệ dự toán nội bộ theo khoản mục (phần vạn, không số tiền); cây thư mục hồ sơ dự án (M27); danh mục hồ sơ hoàn thành bổ sung (M6); danh mục kiểm tra an toàn đã chọn (M23, khi có); bước khởi tạo không áp dụng.
- **Lưu dự án thành mẫu**: chọn các phần muốn lấy; phần mềm **bỏ** mọi dữ liệu giao dịch và dữ liệu riêng: không đơn giá, không số tiền, không đối tác, không người, không tệp, không nhật ký, không tọa độ. Bài kiểm thử soát lược đồ không có trường tiền, đối tác, người.
- **Tạo dự án từ mẫu**: nhập mã, tên, ngày khởi công dự kiến, chủ đầu tư → xem trước (số hạng mục, số công việc, ngày kết thúc dự kiến theo lịch làm việc M12) → tạo dự án, cây hạng mục, bản tiến độ `NHAP` (ngày tính từ ngày khởi công theo lịch làm việc), cây thư mục hồ sơ, các cấu hình đã chọn. BOQ mẫu không tạo hợp đồng: chỉ dùng làm gợi ý ghép khi nhập BOQ thật (M1). Định mức mẫu áp vào dòng BOQ thật khi đã ghép mã (người xác nhận).
- **Hai mẫu nạp sẵn** cho 368 thử: "Cầu bê tông cốt thép dầm giản đơn" và "Đường bê tông nhựa cấp III" — **tự soạn, số liệu giả lập** trong `data/gia-lap/du-an-mau/`, ghi rõ "mẫu minh họa, không phải định mức hay tiến độ chuẩn"; không lấy từ tài liệu của 368 hay phần mềm khác; định mức trong mẫu là số minh họa, không phải định mức nhà nước (không đặt định mức nhà nước theo trí nhớ).

### C.4 Quyền
- Trang Hôm nay: mọi người dùng nội bộ; mỗi nguồn chỉ trả mục người đó có quyền xử lý.
- Bước dẫn: ai xem được dự án thì xem; đánh dấu không áp dụng: `DU_AN_SUA`.
- Mẫu: quyền mới `DU_AN_MAU_SUA` (lưu thành mẫu, sửa, lưu trữ mẫu — mặc định quản trị, giám đốc dự án, phòng hợp đồng); tạo dự án từ mẫu: `DU_AN_SUA`.

### C.5 Màn hình
1. **Hôm nay** — mục menu đầu tiên nhóm Chung; điện thoại: mục đầu ở thanh dưới thay "Dự án" (Dự án chuyển vào "Thêm"; ghi chú cho luồng A cập nhật `docs/60` mục 7 qua ghi chú triển khai). Thẻ danh sách gọn, vùng bấm 44px, nút làm nhanh dạng lưới 2 cột trên điện thoại.
2. **Chi tiết dự án**: khối "Khởi tạo dự án" (thanh tiến trình n/8, từng bước có dấu đạt/chưa/không áp dụng, nút "Làm bước này"); ô nhóm, lĩnh vực, giai đoạn, người theo dõi.
3. **Dự án mẫu** — trong Quản trị (hoặc nút "Tạo từ mẫu" ở danh sách dự án): danh sách mẫu, chi tiết (cây, Gantt chỉ xem theo ngày tương đối), "Lưu dự án này thành mẫu" (chọn phần), "Tạo dự án từ mẫu" (các bước: thông tin → xem trước → tạo).

### C.6 Kiểm thử bắt buộc (M26)
1. Hôm nay gộp đúng từ các nguồn đã đăng ký; nguồn lỗi thì các nguồn khác vẫn hiện kèm ghi chú; người theo dự án không thấy mục của dự án khác; nút làm nhanh chỉ hiện khi có quyền ở dự án đang chọn.
2. Trang đầu: người nội bộ vào Hôm nay; tài khoản ngoài vào trang rút gọn; đổi trang đầu được lưu.
3. Bước khởi tạo tính từ dữ liệu thật (thêm hợp đồng có BOQ → bước 2 đạt; xóa bản tiến độ đang dùng → bước 3 chưa); phân hệ chưa có thì bước ẩn; "không áp dụng" bắt buộc lý do và có vết.
4. Lưu thành mẫu: nội dung không chứa đơn giá, số tiền, đối tác, người, tệp (soát lược đồ); tạo dự án từ mẫu ra cây hạng mục và bản tiến độ đúng số lượng, ngày tính đúng theo lịch làm việc (bỏ Chủ nhật, ngày nghỉ); bản tiến độ ở trạng thái nháp.
5. Hai mẫu nạp sẵn tạo được dự án giả lập trọn vẹn; tạo hai lần không đụng mã.

---

## D. Tổng quan lãnh đạo bổ sung (TQ, `docs/46`)

### D.1 Mục tiêu
Thêm vào màn hình Tổng quan (TQ-1) những khối lãnh đạo cần mà chưa có: dự án nào chưa nộp nhật ký, thư viện ảnh hiện trường toàn công ty, 5 dự án cần chú ý, tỷ lệ đề nghị thanh toán trên sản lượng, dòng tiền 12 tháng và chuỗi giá trị từ hợp đồng tới tiền về; **không bao giờ hiện lợi nhuận ảo** khi chi phí chưa nhập đủ.

### D.2 Quy tắc (mỗi số lấy đúng hàm gốc, như TQ-1)
- **Theo dõi nộp nhật ký**: lưới dự án đang thi công × 7 ngày gần nhất (chọn được 14, 30): mỗi ô `DA_XAC_NHAN`, `CHO_XAC_NHAN`, `NHAP` (đã lập chưa gửi), `KHONG_CO`, `NGAY_NGHI` (ngày không làm việc theo lịch M12 của dự án, hoặc dự án bị lệnh dừng toàn bộ — M2). Đếm theo nhật ký gốc (bản đính chính không tính thêm). Bấm ô sang danh sách nhật ký ngày đó. Cảnh báo khi một dự án có ≥ 2 ngày làm việc liền `KHONG_CO` (cấu hình) → nhắc loại `NHAT_KY` có sẵn cho chỉ huy trưởng.
- **5 dự án cần chú ý**: điểm = tổng các cờ theo trọng số cấu hình `tongQuan.chuY` (mặc định: nợ phải thu quá hạn 3, mốc hợp đồng nguy cơ trễ 3 (M12), chậm tiến độ đỏ 2, chi phí vượt đỏ 2 (M12), bảo lãnh quá hạn 2, thay đổi hợp đồng chờ chấp thuận quá 30 ngày 1 (M11), nhật ký thiếu ≥ 2 ngày 1); cờ của phân hệ chưa có thì không tính, màn hình ghi các cờ đang dùng. Ngoài ra ba danh sách xếp sẵn: 5 dự án giá trị hợp đồng phần 368 lớn nhất; 5 dự án phát sinh (giá trị thay đổi đã chấp thuận + chờ, M11) lớn nhất; 5 dự án phải thu lớn nhất. Dự án người xem không được xem số tiền thì không vào danh sách xếp theo tiền.
- **Tỷ lệ đề nghị thanh toán trên sản lượng** (phần vạn) = lũy kế giá trị đề nghị của các kỳ thanh toán hợp đồng nhận thầu đã gửi (M4: trạng thái từ "đã gửi" trở đi, giá trị đề nghị trước thu hồi và giữ lại) ÷ lũy kế sản lượng theo thước đo cấu hình (mặc định nghiệm thu đạt — M3/M21). Phần 368 theo hàm liên danh có sẵn. Ý nghĩa ghi trên màn hình: "dưới 100% là còn khối lượng đã nghiệm thu chưa đề nghị thanh toán". Mẫu số 0 thì "chưa có sản lượng".
- **Dòng tiền 12 tháng**: thu, chi thực tế theo tháng (sổ thu chi M5) 12 tháng gần nhất và 3 tháng dự báo (dự báo M5-3), cột thuần và lũy kế; theo quyền `DONG_TIEN_XEM`.
- **Chuỗi giá trị** (thay cho sơ đồ dòng chảy): các thanh ngang lũy kế toàn công ty hoặc một dự án: giá trị hợp đồng hiện hành → sản lượng theo nhật ký → đã nghiệm thu → đã đề nghị thanh toán → đã xuất hóa đơn → đã thu; kèm tạm ứng đã nhận chưa thu hồi. Chi: giá trị hợp đồng giao thầu và đơn mua → đã thực hiện → đã trả, theo từng nhóm đối tác (thầu phụ, nhà cung cấp), bấm ra từng đối tác. Phải thu, phải trả tách quá hạn – trong hạn (M5-2, M9-4).
- **Nhãn "chưa đủ dữ liệu chi phí"**: ở mọi chỗ hiện lãi (Tổng quan, Hiệu quả M21, Điều hành M22, báo cáo): một dự án tại tháng X **đủ dữ liệu** khi mọi khoản mục trong danh sách cấu hình `tongQuan.khoanMucBatBuoc` (mặc định `VL`, `NC`, `MTC`, `TP` — chỉ các khoản mục có dự toán > 0 của dự án) có ít nhất một bút toán trong tháng X **hoặc** tháng X đã được chốt ở M21 (`HIEU_QUA_CHOT`). Không đủ → không hiện số lãi, hiện "chưa đủ dữ liệu chi phí" kèm khoản mục còn thiếu; dòng tổng không cộng lãi của dự án thiếu và ghi "chưa gồm N dự án". Dự án chưa có dự toán đã duyệt → luôn "chưa đủ dữ liệu chi phí". Hàm `costDataCompleteness(projectId, month)` đặt ở M12, M21 và M22 gọi lại.
- **Ô số mới** thêm vào hàng ô số toàn công ty: phát sinh (M11), sản lượng thực hiện tháng (nhật ký), sản lượng nghiệm thu tháng, tỷ lệ đề nghị / sản lượng, số dự án chậm tiến độ, số dự án có rủi ro (điểm chú ý > 0).

### D.3 Thư viện ảnh hiện trường toàn công ty
- Tập hợp ảnh (`Attachment` loại ảnh) của nhật ký, nghiệm thu, tồn tại, phiếu kho, họp an toàn, camera (M24) của mọi dự án người xem được xem, xếp theo ngày chụp (`capturedAt`, không có thì ngày tải), lọc dự án, khoảng ngày, nguồn chứng từ, hạng mục; hiện bản in dấu khi M22-6 có; bấm ảnh ra chứng từ gốc. Không có API sửa, xóa ở đây. Ảnh thuộc nhóm `ANH_CAMERA` theo quyền của M24. Tải nhiều ảnh: tối đa 200 ảnh một lần thành tệp nén, ghi nhật ký truy cập (ảnh có thể có người — dữ liệu cá nhân PL-17).
- Hiệu năng: chỉ trả ảnh thu nhỏ (tạo khi tải lên, hoặc lần đầu xem thì tạo và lưu); phân trang theo ngày.

### D.4 Quyền
Như TQ-1: ai đăng nhập cũng mở; mỗi người chỉ thấy dự án của mình; số cần quyền riêng trả `null`. Thư viện ảnh: `DU_AN_XEM` của dự án có ảnh. Không quyền mới.

### D.5 Màn hình
Tổng quan thêm `Tabs`: *Tiền* (như TQ-1 + ô số mới + chuỗi giá trị + dòng tiền 12 tháng — biểu đồ cột SVG trong mã của mình, như Gantt M12), *Thi công* (lưới nộp nhật ký, tiến độ từng dự án dạng thanh % thực tế – kế hoạch, 5 dự án cần chú ý kèm lý do), *Ảnh hiện trường* (lưới ảnh theo ngày, lọc, xem lớn), *Vật tư* (ngân sách vật tư từ dự toán khoản mục `VL` – đã mua theo đơn mua – còn lại; 10 vật tư giá trị mua lớn nhất; giá trị mua theo nhà cung cấp — theo `KHO_XEM_GIA`/`DON_MUA_XEM`). Điện thoại: mỗi thẻ là các khối xếp dọc, lưới nhật ký cuộn trong khung bảng, không tràn trang ở 390px.

### D.6 Kiểm thử bắt buộc (TQ bổ sung)
1. Lưới nhật ký: ô đúng trạng thái theo nhật ký gốc; ngày nghỉ theo lịch dự án hiện `NGAY_NGHI`; bản đính chính không đếm thêm; ≥ 2 ngày `KHONG_CO` sinh nhắc một lần.
2. Điểm chú ý theo trọng số cấu hình; cờ của phân hệ chưa có không tính; người không xem được tiền không thấy danh sách xếp theo tiền của dự án đó.
3. Tỷ lệ đề nghị / sản lượng: bằng phép chia hai số lấy từ API M4 và M3/M21 (bài so từng số), phần 368 với hợp đồng liên danh; mẫu số 0 ghi "chưa có sản lượng".
4. Nhãn chi phí: dự án thiếu bút toán `NC` trong tháng → không có số lãi, hiện khoản mục thiếu; chốt tháng ở M21 → hiện lãi; dòng tổng ghi "chưa gồm N dự án".
5. Thư viện ảnh: không thấy ảnh dự án khác; ảnh camera theo quyền M24; tải nén ghi nhật ký truy cập; không có đường dẫn sửa, xóa.
6. Dòng tiền 12 tháng: tổng các tháng bằng sổ thu chi M5 trong khoảng; người không có `DONG_TIEN_XEM` nhận `null`.

---

## E. Mua sắm (bổ sung M9, `docs/45`)

### E.1 Mục tiêu
Từ đề xuất đã duyệt → hỏi giá nhiều nhà cung cấp → so sánh có tiêu chí → chọn và tạo đơn mua → giao hàng → **kiểm nhận** (số lượng, tình trạng, chất lượng, không đạt thì trả lại) → nhập kho → hóa đơn và thanh toán (luồng M9 sẵn có). Có **đánh giá nhà cung cấp** từ số liệu thật để lần sau chọn.

### E.2 Dữ liệu
- **Yêu cầu báo giá** (`QuotationRequest`): dự án (hoặc công ty — mua chung cho nhiều dự án: dự án trống, các dòng mang dự án riêng), số (`YCBG-0001`), ngày, hạn nhận báo giá, điều kiện giao (nơi giao, thời gian cần), trạng thái (`NHAP`, `DA_GUI`, `DONG_NHAN`, `DA_CHON`, `HUY`), người lập. **Dòng** (`QuotationRequestLine`): vật tư, số lượng, ngày cần, dòng đề xuất gốc (`requisitionLineId`, như dòng đơn mua — giữ truy vết đề xuất → đơn mua). **Nhà cung cấp được mời** (`QuotationInvite`): `Partner` vai trò `NHA_CUNG_CAP`, thời điểm gửi, kênh (`CONG_NHA_CUNG_CAP` khi có tài khoản ngoài — G; `NGOAI_PHAN_MEM` — gửi bằng cách khác, phòng vật tư nhập hộ).
- **Báo giá** (`Quotation`): yêu cầu, nhà cung cấp, ngày nhận, hiệu lực đến, thuế suất, điều khoản thanh toán, thời gian giao (ngày), ghi chú, tệp (Attachment), người nhập (người trong công ty hoặc tài khoản nhà cung cấp), trạng thái (`HOP_LE`, `BI_LOAI` + lý do). **Dòng** (`QuotationLine`): dòng yêu cầu, đơn giá, số lượng có thể cung cấp, thành tiền (tính), vật tư thay thế đề xuất (ghi chú, không tự đổi vật tư). Báo giá **không sửa sau hạn**; nhà cung cấp gửi lại trước hạn = bản mới, bản cũ giữ.
- **Quyết định chọn** (`QuotationAward`): yêu cầu, theo cả yêu cầu hoặc theo từng dòng (dòng → báo giá được chọn), lý do (bắt buộc khi không chọn giá thấp nhất hợp lệ của dòng, hoặc khi số báo giá hợp lệ ít hơn yêu cầu tối thiểu), người chọn, thời điểm, các đơn mua nháp đã tạo.
- **Biên bản kiểm nhận** (`ReceiptInspection`): dự án, phiếu nhập (`StockVoucher` loại nhập, **ở trạng thái nháp**), đơn mua, ngày giờ, địa điểm, thành phần kiểm nhận (người trong công ty là người dùng; đại diện nhà cung cấp, tư vấn giám sát ghi tên), kết quả chung (`DAT`, `DAT_MOT_PHAN`, `KHONG_DAT`), ghi chú, ảnh (ảnh có dấu M22-6 khi có), tệp phiếu giao. **Dòng** (`ReceiptInspectionLine`): dòng phiếu nhập, số lượng theo phiếu giao, **số lượng đạt** (vào kho), **số lượng không đạt** + lý do (`SAI_QUY_CACH`, `HU_HONG`, `THIEU_CHUNG_TU`, `KHAC`), tình trạng bao bì, kiểm tra chất lượng (`DAT`, `KHONG_DAT`, `CHUA_KIEM` — chờ thí nghiệm), liên kết hồ sơ vật liệu M6 (`MaterialDossier`, chứng chỉ, thí nghiệm).
- **Phiếu trả lại nhà cung cấp**: dùng loại phiếu kho mới `TRA_NCC` không ghi nhập (số lượng không đạt không bao giờ vào kho) — chỉ là chứng từ giao trả, liên kết biên bản kiểm nhận và đơn mua; hoặc phần không đạt đã lỡ nhập thì dùng phiếu xuất trả có sẵn của M9 (nếu có) — luồng A chọn theo mã M9 hiện có, ghi trong ghi chú triển khai.
- **Đánh giá nhà cung cấp** (`SupplierEvaluation`): nhà cung cấp, kỳ (quý mặc định) hoặc theo đơn mua đã đóng, người đánh giá, điểm từng tiêu chí (1–5) cho các tiêu chí **nhập tay** trong cấu hình, nhận xét. **Chỉ số tự động** (không lưu, tính khi xem): tỷ lệ giao đúng hạn (dòng nhập có ngày phiếu nhập ≤ ngày giao dự kiến của đơn mua, theo số lần giao), tỷ lệ không đạt khi kiểm nhận (số lượng không đạt ÷ số lượng giao), tỷ lệ hóa đơn lệch đối chiếu ba chiều (M9-4), số báo giá đã gửi – đã trúng, độ lệch giá so với giá thấp nhất cùng yêu cầu.
- **Cấu hình** `AppSetting` khóa `muaSam`: số báo giá tối thiểu theo ngưỡng giá trị ước tính (mặc định: dưới 50.000.000 đồng không bắt buộc; từ 50.000.000 đồng: 3 báo giá) — **chỉ cảnh báo và buộc ghi lý do**, không chặn; trọng số so sánh (mặc định giá 60%, thời gian giao 15%, điều khoản thanh toán 10%, điểm đánh giá nhà cung cấp 15%; tổng 10.000 phần vạn); tiêu chí đánh giá nhập tay (mặc định: chất lượng hàng, hồ sơ chứng từ, phục vụ); kiểm nhận bắt buộc theo nhóm vật tư (mặc định: **cảnh báo** khi ghi sổ phiếu nhập chưa có biên bản kiểm nhận với vật tư thuộc diện hợp quy PL-06 hoặc nhóm cấu hình; không chặn).

### E.3 Quy tắc
- Yêu cầu báo giá chỉ lấy dòng từ đề xuất **đã duyệt** còn số lượng chưa đặt (cùng hàm "còn lại" mà đơn mua M9-3 dùng). Một dòng đề xuất có thể vừa ở yêu cầu báo giá vừa ở đơn mua, nhưng tổng đặt không vượt đề xuất (kiểm như M9-3).
- So sánh: theo từng dòng, giá thấp nhất hợp lệ được đánh dấu; điểm tổng hợp = Σ trọng số × điểm chuẩn hóa từng tiêu chí (giá: thấp nhất được 10.000, các báo giá khác = thấp nhất ÷ giá × 10.000; thời gian giao tương tự; điều khoản thanh toán: theo số ngày được nợ, nhiều hơn tốt hơn; đánh giá nhà cung cấp: điểm trung bình gần nhất ÷ 5 × 10.000, chưa có đánh giá thì lấy trung vị các nhà cung cấp được mời và ghi rõ). Đây là **cách tính do phần mềm chọn, chỉ để tham khảo**, hiện công thức trên màn hình; quyết định là của người chọn.
- Chọn → tạo **đơn mua nháp** theo luồng M9-3 (mỗi nhà cung cấp được chọn một đơn, giá theo báo giá, điều khoản theo báo giá, liên kết `quotationId`); duyệt đơn mua theo M9-3/M14 như cũ. Không tạo đơn mua đã duyệt.
- Kiểm nhận: lập trên phiếu nhập nháp; khi ghi sổ phiếu nhập, số lượng ghi sổ của dòng = **số lượng đạt** của biên bản (thủ kho không nhập số khác được khi đã có biên bản); phần không đạt không vào kho, đơn mua còn mở phần đó. Đối chiếu ba chiều M9-4 dùng số lượng đã ghi sổ (không đổi luật).
- `CHUA_KIEM` chất lượng (chờ thí nghiệm): vẫn ghi sổ được (cảnh báo), và vật tư dòng đó hiện cảnh báo khi xuất dùng cho nghiệm thu (nối PL-06 của M6 như hiện nay).
- Người lập yêu cầu báo giá, người chọn, người duyệt đơn mua: người chọn không phải người duyệt đơn mua (tách nhiệm vụ như M14).

### E.4 Quyền
Quyền mới: `BAO_GIA_LAP` (lập yêu cầu, nhập báo giá hộ — mặc định phòng vật tư), `BAO_GIA_CHON` (chọn — mặc định phòng vật tư, giám đốc dự án), `KIEM_NHAN_LAP` (lập biên bản kiểm nhận — mặc định thủ kho, kỹ thuật hiện trường, chỉ huy trưởng), `NCC_DANH_GIA` (đánh giá nhà cung cấp — mặc định phòng vật tư, chỉ huy trưởng, giám đốc dự án). Xem giá báo giá: `KHO_XEM_GIA` hoặc `DON_MUA_XEM` (thủ kho không thấy giá như M9).

### E.5 Màn hình
Trong **Vật tư kho** thêm thẻ *Báo giá* (danh sách yêu cầu; lập từ đề xuất đã duyệt; nhập báo giá; **bảng so sánh**: dòng × nhà cung cấp, ô giá thấp nhất tô xanh, dòng điểm tổng hợp, ô chọn theo dòng hoặc cả yêu cầu, lý do; nút "Tạo đơn mua nháp"); trong màn hình phiếu nhập: khối **Kiểm nhận** (điện thoại: từng dòng một thẻ có ô số lượng đạt / không đạt, lý do, nút chụp ảnh, ô chất lượng); thẻ *Nhà cung cấp* (danh sách, chỉ số tự động, điểm đánh giá, lịch sử báo giá và đơn mua; nút "Đánh giá").

### E.6 Kiểm thử bắt buộc (M9 bổ sung)
1. Yêu cầu báo giá chỉ lấy dòng đề xuất đã duyệt còn lại; tổng đặt qua đơn mua từ báo giá không vượt đề xuất.
2. Báo giá sau hạn không nhận; gửi lại trước hạn giữ bản cũ.
3. So sánh: giá thấp nhất đúng theo dòng; điểm tổng hợp đúng công thức cấu hình; thiếu số báo giá tối thiểu → cảnh báo và chọn bắt buộc có lý do; chọn không phải giá thấp nhất → bắt buộc lý do.
4. Chọn tạo đơn mua **nháp** theo nhà cung cấp, giá và liên kết báo giá; người chọn không duyệt được đơn mua đó.
5. Kiểm nhận: ghi sổ phiếu nhập lấy số lượng đạt; phần không đạt không vào sổ kho, đơn mua còn mở đúng phần đó; ghi sổ vật tư thuộc diện hợp quy chưa có biên bản → cảnh báo, không chặn.
6. Chỉ số nhà cung cấp tính đúng từ phiếu nhập, biên bản, đối chiếu ba chiều trên bộ giả lập.
7. Thủ kho không thấy giá báo giá qua API và Excel.

---

## F. M27 — Hồ sơ dự án và trạng thái theo từng bên

### F.1 Mục tiêu
Mỗi dự án có **kho hồ sơ theo cây thư mục** dựng từ mẫu cấu hình, tài liệu có phiên bản, và các thư mục **tự gom** tệp đã đính kèm ở các phân hệ (không tải lại hai lần). Ở tồn tại, hỏi đáp, đề trình thấy rõ **từng bên** (nhà thầu, tư vấn giám sát, chủ đầu tư) đang ở trạng thái nào.

### F.2 Phạm vi
- Có: cây thư mục mẫu (cấu hình, có mặc định), thư mục và tài liệu của dự án, phiên bản tài liệu, nhãn, tìm theo tên và nhãn, thư mục tự gom (chỉ đọc) theo loại chứng từ, quyền thư mục cho tài khoản ngoài, xuất gói nén một thư mục; trạng thái theo bên ở `SiteIssue`, `Rfi`, `Submittal`; xem dạng thẻ theo cột trạng thái và dạng danh sách có lọc.
- Không có: ký số tài liệu (PL-16 chưa đối chiếu; để đợt sau qua lớp ký số riêng); soạn thảo tài liệu trực tuyến; nhận dạng chữ trong tài liệu; đồng bộ với ổ đĩa ngoài.
- Không trùng M6: **hồ sơ hoàn thành** (danh mục theo PL-05, tỷ lệ đủ) vẫn ở M6; kho hồ sơ dự án có một thư mục tự gom trỏ sang M6.

### F.3 Dữ liệu
- **Cây mẫu**: `AppSetting` khóa `hoSoDuAn.cayMau` (danh sách nút: mã, tên, cha, thứ tự, tự gom loại nào, mở cho vai trò ngoài nào). Bộ mặc định (phần mềm tự đặt, sửa được): 01 Pháp lý dự án và giấy phép; 02 Hợp đồng và phụ lục (tự gom tệp hợp đồng, phụ lục M1); 03 Tiến độ và kế hoạch (tự gom lần nhập tiến độ M12); 04 Dự toán và chi phí (chỉ người có `CHI_PHI_XEM`); 05 Tiêu chuẩn, chỉ dẫn kỹ thuật; 06 Bản vẽ (tự gom M6 bản vẽ); 07 Hỏi đáp kỹ thuật, làm rõ thiết kế (tự gom M10 hỏi đáp); 08 Đề trình (tự gom M10); 09 Chất lượng, thí nghiệm, vật liệu (tự gom M6 hồ sơ vật liệu, biên bản kiểm nhận E); 10 Nghiệm thu (tự gom M3); 11 Thay đổi hợp đồng (tự gom M11); 12 Báo cáo (tự gom báo cáo tuần đã gửi B.5); 13 An toàn, môi trường (tự gom M23); 14 Hồ sơ hoàn thành (trỏ sang M6); 15 Thư từ, công văn đi – đến.
- **Thư mục** (`ProjectFolder`): dự án, mã mẫu (nếu sinh từ mẫu), tên, cha, thứ tự, loại (`THUONG`, `TU_GOM` + loại chứng từ), vai trò ngoài được xem (danh sách), chỉ người có quyền nào mới xem (tùy chọn, ví dụ `CHI_PHI_XEM`), người tạo.
- **Tài liệu** (`ProjectDocument`): dự án, thư mục, tên, mô tả, số văn bản – ngày văn bản – nơi ban hành (tùy chọn, cho công văn), chiều (`DEN`, `DI`, `NOI_BO`), nhãn (danh sách chuỗi), trạng thái (`HIEN_HANH`, `THAY_THE`, `HUY`), người tạo. **Phiên bản** (`ProjectDocumentVersion`): tài liệu, số phiên bản, tệp (`Attachment` entityType `ProjectDocumentVersion`, có mã băm như hiện nay), ghi chú thay đổi, người tải, thời điểm. Không sửa tệp đã tải; phiên bản mới thì cũ giữ nguyên.
- **Trạng thái theo bên** (`PartyStatus`): dự án, loại đối tượng (`TON_TAI`, `HOI_DAP`, `DE_TRINH`), mã đối tượng, bên (`NHA_THAU`, `TU_VAN_GIAM_SAT`, `CHU_DAU_TU`), trạng thái (`CHUA_XEM`, `DANG_XEM`, `DONG_Y`, `KHONG_DONG_Y`, `CAN_BO_SUNG`, `KHONG_AP_DUNG`), ghi chú, người cập nhật (người dùng — tài khoản ngoài của đúng bên hoặc người trong công ty ghi nhận hộ có ghi tên người của bên đó), thời điểm. Lịch sử: mỗi lần đổi là một dòng mới (chỉ thêm); trạng thái hiện tại = dòng mới nhất của bên đó.
- **Cấu hình theo dự án** (`ProjectPartySetting` hoặc khóa `AppSetting` theo dự án): loại đối tượng nào theo dõi bên nào (mặc định: tồn tại — nhà thầu và tư vấn giám sát; hỏi đáp và đề trình — tư vấn giám sát và chủ đầu tư).

### F.4 Quy tắc
- Tạo dự án (kể cả từ dự án mẫu C.3) thì sinh cây thư mục từ mẫu đang có; sửa mẫu không đổi cây của dự án đã có (có nút "bổ sung thư mục còn thiếu từ mẫu").
- Thư mục tự gom **chỉ đọc**, hiện tệp đính kèm của các bản ghi loại tương ứng **mà người xem được xem** (gọi hàm kiểm quyền của phân hệ gốc, như liên kết đối tượng của M20); bấm tệp ra bản ghi gốc. Không chép tệp.
- Tài liệu thư mục thường: tải lên (giới hạn kích thước như `Attachment` hiện nay), phiên bản mới, đánh dấu thay thế, hủy có lý do (không xóa tệp). Tìm theo tên, nhãn, số văn bản.
- Tài khoản ngoài chỉ thấy thư mục có vai trò của mình trong danh sách được xem **và** cờ dự án `externalFolders` bật (thêm vào `ExternalAccessSetting`, mặc định tắt); không tải lên trừ thư mục cho phép tải (cấu hình thư mục `ngoaiDuocTaiLen`, mặc định không). Hai lớp chặn như M8-2.
- Xuất gói nén một thư mục (đệ quy, gồm tự gom người xem được xem) kèm mục lục; ghi nhật ký truy cập khi thư mục có nhóm nhạy cảm.
- **Trạng thái theo bên**: khi đối tượng được tạo, sinh trạng thái `CHUA_XEM` cho các bên theo cấu hình dự án. Tài khoản ngoài chỉ đổi trạng thái **của bên mình** (tư vấn giám sát đổi cột tư vấn giám sát); người trong công ty đổi cột nhà thầu, và **ghi nhận hộ** cột bên ngoài khi bên đó chưa có tài khoản (bắt buộc ghi tên người và văn bản/tệp, như cách ghi nhận hộ của M10-1). Trạng thái theo bên **không thay** luồng trạng thái chính của M10 (mở – đã sửa – đóng; trình – trả lời): chỉ là lớp xem thêm. Quy tắc "người mở không tự đóng" của M10 giữ nguyên. Gợi ý (không tự làm): khi mọi bên `DONG_Y` thì hiện nút "Đóng" nổi bật cho người có quyền đóng.
- Thầu phụ tự báo "đã sửa" tồn tại của mình (M8-6 ghi chưa làm): làm trong G (M8-10) và ghi trạng thái bên nhà thầu là `DANG_XEM` → người trong công ty xác nhận.

### F.5 Quyền
Quyền mới: `HO_SO_DU_AN_SUA` (tạo thư mục, tải tài liệu, phiên bản, nhãn — mặc định mọi vai trò nội bộ có `DU_AN_XEM` trừ thủ kho; cấu hình được), `HO_SO_DU_AN_QUAN_LY` (sửa cây, quyền thư mục, hủy tài liệu, bật mở cho ngoài — mặc định giám đốc dự án, phòng hợp đồng, quản trị), `HO_SO_MAU_SUA` (sửa cây mẫu — quản trị). Xem: `DU_AN_XEM` + điều kiện thư mục. Trạng thái theo bên: cột nhà thầu và ghi nhận hộ — người có quyền xử lý đối tượng ở M10 (`TON_TAI_SUA`, `DE_TRINH_LAP`, `DE_TRINH_TRA_LOI`).

### F.6 Màn hình
1. **Hồ sơ dự án** — mục menu mới (nhóm Thi công, cần dự án; mục "Hồ sơ hoàn thành" giữ nguyên): cây thư mục bên trái (điện thoại: chọn thư mục bằng đường dẫn phía trên, danh sách bên dưới), danh sách tài liệu (tên, số văn bản, phiên bản, ngày, người, nhãn), ô tìm, nút "Tải lên", "Thư mục mới", "Tải gói"; chi tiết tài liệu (các phiên bản, xem trước ảnh và PDF, tải); biểu tượng riêng cho thư mục tự gom.
2. **Đề trình, tồn tại** (M10-2) thêm: cột trạng thái từng bên (nhãn màu) ở danh sách; nút chuyển **dạng thẻ theo cột** (cột theo trạng thái chính; mỗi thẻ có ba chấm màu của ba bên) trên máy tính; lọc theo bên và trạng thái bên; khối "Trạng thái theo bên" trong chi tiết (lịch sử, nút cập nhật cột của bên mình).
3. **Quản trị → Hồ sơ mẫu**: sửa cây mẫu (thêm, đổi tên, kéo thứ tự bằng nút lên/xuống, chọn tự gom, vai trò ngoài).

### F.7 Pháp lý
- Thời hạn lưu hồ sơ, ký điện tử: PL-16 (`CHUA-DOI-CHIEU`); hồ sơ hoàn thành PL-05 (M6); bản giấy khi cơ quan yêu cầu PL-02. M27 không đặt thời hạn lưu (không xóa tài liệu; chỉ hủy có lý do). Không thêm mã mới.

### F.8 Kiểm thử bắt buộc (M27)
1. Tạo dự án sinh cây từ mẫu; sửa mẫu không đổi cây dự án cũ; "bổ sung từ mẫu" chỉ thêm thư mục thiếu.
2. Thư mục tự gom chỉ hiện tệp của bản ghi người xem được xem (chỉ huy trưởng không thấy tệp ở thư mục Dự toán – chi phí; tài khoản ngoài không thấy nghiệm thu nội bộ); không có API ghi vào thư mục tự gom.
3. Phiên bản: tải phiên bản mới giữ bản cũ và mã băm; không có API thay tệp; hủy bắt buộc lý do, tệp còn.
4. Tài khoản ngoài: cờ `externalFolders` tắt → 403; bật → chỉ thư mục có vai trò mình; không tải lên khi thư mục không cho phép; dự án khác không mở.
5. Trạng thái theo bên: tạo đối tượng sinh `CHUA_XEM` đúng các bên cấu hình; tư vấn giám sát không đổi được cột chủ đầu tư hay nhà thầu; ghi nhận hộ bắt buộc tên và tệp; lịch sử chỉ thêm; luồng trạng thái chính của M10 không đổi; người mở vẫn không tự đóng tồn tại chất lượng dù mọi bên đồng ý.
6. Gói nén thư mục đủ tệp theo quyền người xuất, có mục lục; ghi nhật ký truy cập khi có nhóm nhạy cảm.

---

## G. Cổng cho bên ngoài (bổ sung M8, `docs/46`)

### G.1 Mục tiêu
Nhà cung cấp, thầu phụ, tư vấn giám sát, chủ đầu tư làm phần việc của mình ngay trên phần mềm, đúng phạm vi được mời: nhà cung cấp nhận yêu cầu báo giá, gửi báo giá, xem đơn mua đã duyệt, xác nhận ngày giao, xem kết quả kiểm nhận và tình trạng hóa đơn – thanh toán; thầu phụ tự báo đã sửa tồn tại; bên giám sát xem tiến độ chia sẻ, hồ sơ dự án được mở, cập nhật trạng thái của bên mình.

### G.2 Dữ liệu và quy tắc
- **Vai trò ngoài mới** `NHA_CUNG_CAP` (thêm vào enum `Role`, `EXTERNAL_ROLES`): mời như thầu phụ — theo **một dự án**, **bắt buộc gắn đối tác** có vai trò `NHA_CUNG_CAP`; có thể mời cùng một người vào nhiều dự án (mỗi dự án một lần mời). Yêu cầu báo giá cấp công ty (không dự án, E.2) mở cho nhà cung cấp có ít nhất một lời mời đang hiệu lực và được mời trong yêu cầu đó.
- **Đóng theo mặc định**: chỉ mở các đường dẫn sau (gắn `@ExternalAllowed('NHA_CUNG_CAP')`, cập nhật bài kiểm thử chốt danh sách) và lọc dòng theo đối tác ở `external-access.ts`:
  - yêu cầu báo giá mời đối tác mình (dòng, hạn, điều kiện — không thấy nhà cung cấp khác, không thấy báo giá khác, không thấy dự toán); gửi báo giá trước hạn (E.2);
  - đơn mua của đối tác mình **từ trạng thái đã duyệt** trở đi (không thấy đơn nháp, không thấy đề xuất gốc, không thấy hạng mục BOQ, không thấy đơn mua của nhà cung cấp khác); **xác nhận đơn** và **ngày giao dự kiến** từng đợt (`PurchaseOrderDeliveryPlan`: đơn mua, ngày, dòng, số lượng; nhà cung cấp đề xuất, phòng vật tư thấy và chấp nhận — không đổi `expectedDate` của đơn khi chưa được chấp nhận);
  - phiếu nhập đã ghi sổ và biên bản kiểm nhận của đơn mình (số lượng đạt, không đạt, lý do — không thấy giá sổ kho, không thấy kho khác);
  - hóa đơn nhà cung cấp của mình: trạng thái đối chiếu (khớp / bị giữ + lý do lệch chung, không thấy dung sai nội bộ), đã trả, còn phải trả — chỉ khi cờ dự án `supplierPayables` bật (thêm vào `ExternalAccessSetting`, mặc định tắt).
- **Thầu phụ**: tự báo "đã sửa" tồn tại giao cho đối tác mình (khi cờ `subSiteIssues` bật) kèm ảnh sau sửa; người trong công ty đóng hoặc trả lại như M10 (thầu phụ không đóng).
- **Bên giám sát** (tư vấn giám sát, chủ đầu tư): xem tiến độ chia sẻ (A.4.4); xem hồ sơ dự án được mở (F.4); cập nhật trạng thái bên mình (F.4); chủ đầu tư xem báo cáo tuần đã gửi khi cờ `ownerReports` bật (B.5).
- Màn hình đặt cờ của M8-5 thêm các cờ mới: `ownerSchedule`, `supervisorSchedule`, `ownerReports`, `externalFolders`, `supplierPayables`; mỗi lần đổi ghi vết và nhật ký truy cập như năm cờ cũ.
- Dữ liệu cá nhân của người nhà cung cấp (họ tên, điện thoại liên hệ nếu nhập): thêm vào bảng kê dữ liệu cá nhân M8-3 (PL-17); không lưu số căn cước.

### G.3 Màn hình
Trang rút gọn cho nhà cung cấp (theo khung M8-7): menu "Báo giá", "Đơn mua"; danh sách yêu cầu báo giá (còn hạn, đã gửi, đã đóng) với form nhập giá theo dòng (điện thoại: mỗi dòng một thẻ), tải tệp báo giá; danh sách đơn mua với nút "Xác nhận đơn", "Đề xuất lịch giao"; chi tiết đơn có phần đã giao, đạt, không đạt, hóa đơn (khi cờ bật). Thầu phụ: trên trang dự án rút gọn, tồn tại giao cho đơn vị có nút "Báo đã sửa". Bên giám sát: nút "Tiến độ", "Hồ sơ dự án" khi cờ bật; cột trạng thái bên mình ở trang đề trình – tồn tại.

### G.4 Kiểm thử bắt buộc (M8 bổ sung)
1. Nhà cung cấp chỉ thấy yêu cầu báo giá mời mình, không thấy báo giá của nhà cung cấp khác (API), gửi sau hạn bị từ chối.
2. Nhà cung cấp chỉ thấy đơn mua đã duyệt của đối tác mình; đơn nháp, đơn của đối tác khác, đề xuất, BOQ, giá sổ kho đều 403 hoặc không có trong phản hồi; dự án khác không mở.
3. Lịch giao do nhà cung cấp đề xuất không đổi ngày giao của đơn khi phòng vật tư chưa chấp nhận.
4. Cờ `supplierPayables` tắt → không xem hóa đơn – công nợ; bật → chỉ hóa đơn của mình.
5. Thầu phụ báo đã sửa tồn tại của đối tác mình; không báo được tồn tại của đối tác khác; không đóng được.
6. Danh sách đường dẫn mở cho tài khoản ngoài được bài kiểm thử chốt cập nhật đúng; đường dẫn mới khác của đặc tả này vẫn đóng với tài khoản ngoài.
7. Mời `NHA_CUNG_CAP` không gắn đối tác vai trò nhà cung cấp → từ chối; tài khoản nhà cung cấp không nhận vai trò trong công ty.

---

## H. AI đọc phiếu đề nghị mua vật tư bằng giấy (bổ sung M22, `docs/55`)

- **Phạm vi**: phiếu giao hàng, phiếu cân, hóa đơn đã có ở M22-7, M22-8. Thêm loại chứng từ `DE_NGHI_VAT_TU` vào `DocumentExtraction.loai`: ảnh/PDF phiếu đề nghị mua hoặc cấp vật tư viết tay hoặc in của công trường → **đề xuất vật tư nháp** (`MaterialRequisition` nháp của M9-3).
- **Quy tắc**: dùng nguyên giao diện `DocumentReader`, tiến trình OCR tách rời, bộ giả lập, quy tắc trích trường cấu hình được (tiêu đề cột mặc định: tên vật tư, đơn vị, số lượng, ngày cần, hạng mục/vị trí, ghi chú — danh sách là cấu hình `docPhieu.deNghiVatTu`); ghép vật tư qua mã, bí danh (`MaterialAlias`), tên gần đúng; ghép hạng mục theo mã/tên WBS gần đúng (gợi ý). Chữ viết tay: độ tin cậy thường thấp → ô tô đỏ, người kiểm phải chọn lại; **không tự tạo** đề xuất khi chưa có người kiểm. Tạo xong là đề xuất **nháp**, người lập là người kiểm; trình duyệt theo M9-3/M14 như cũ. Cảnh báo (không chặn): vật tư không có định mức cho dòng BOQ gắn hạng mục; số lượng đề xuất làm lũy kế vượt "được phép dùng" của M9-2; trùng ảnh với lần đọc trước.
- **AI và dữ liệu**: chức năng mới `DOC_DE_NGHI_VAT_TU` đăng ký ở sổ AI (M8-3, PL-18); dịch vụ ngoài chỉ khi `ProjectAiSetting.allowExternal` bật (TC-PL-016); mỗi lần đọc ghi `AiProposal` và phần người kiểm đã sửa (TC-PL-015). Chữ ký, họ tên trên phiếu là dữ liệu cá nhân: không trích vào trường có cấu trúc, chỉ còn trong ảnh gốc (PL-17).
- **Màn hình**: trong thẻ Đề xuất của Vật tư kho, nút "Chụp phiếu đề nghị" (điện thoại, nhiều trang) dùng lại màn hình kiểm của M22-8 với các cột của đề xuất; nút "Tạo đề xuất nháp".
- **Kiểm thử bắt buộc**: (1) bộ giả lập với văn bản phiếu đề nghị tự soạn trong `data/gia-lap/` trích đúng các dòng, ghép đúng vật tư qua bí danh sau lần chọn tay đầu; (2) chỉ tạo đề xuất nháp, không trình, không duyệt; (3) cảnh báo vượt "được phép dùng" và thiếu định mức đúng; (4) chức năng tắt ở sổ AI hoặc dịch vụ OCR chưa cấu hình → nút ẩn, API từ chối bằng lời tiếng Việt; (5) `AiProposal.reviewed` ghi các ô người kiểm đã sửa.

---

## 8. Chia việc
Mỗi việc làm xong trong một lần; việc màn hình tách khỏi việc dữ liệu – API. Thứ tự và điều kiện:

- **M12-8** trung tâm chi phí — API (sau M12-1, M12-3; nguồn M12-6, M21-5, M13 chưa có thì ghi "chưa có") · **M12-9** trung tâm chi phí — màn hình (sau M12-4, M12-8) · **M12-10** bảng tiến độ — cột mới, ba kiểu so, tùy chỉnh cột (`UserTablePreference`), API kéo thả có lý do và `ScheduleTaskChange` (sau M12-3) · **M12-11** màn hình cột, kéo thả trên Gantt, lịch sử chỉnh (sau M12-4, M12-10) · **M12-12** chia sẻ tiến độ chỉ đọc cho chủ đầu tư, tư vấn giám sát (hai cờ, API, trang rút gọn) (sau M12-3) · **M12-13** kế hoạch kỳ — dữ liệu, API, hàm chia chung với M21, giao, so thực hiện, tự đóng (sau M12-1) · **M12-14** kế hoạch kỳ — màn hình (sau M12-13).
- **M25-1** khung danh mục báo cáo + báo cáo tồn kho trong kỳ · **M25-2** báo cáo sản lượng tháng (sau M21-3) và phát sinh so hợp đồng · **M25-3** bảng ghép nhận – giao và báo cáo so sánh giao – nhận · **M25-4** báo cáo tuần dự án và nối M20 (phần `BAO_CAO_DUNG_SAN`, mẫu mặc định tắt, gửi, cờ `ownerReports`) (sau M20-4) · **M25-5** màn hình Báo cáo, trang ghép nhận – giao (sau M25-1).
- **TQ-3** tổng quan bổ sung — API (lưới nhật ký, điểm chú ý, ba danh sách xếp hạng, tỷ lệ đề nghị / sản lượng, dòng tiền 12 tháng, chuỗi giá trị, `costDataCompleteness`, ô số mới) · **TQ-4** thư viện ảnh toàn công ty (API, ảnh thu nhỏ, tải nén, nhật ký truy cập, màn hình) · **TQ-5** màn hình tổng quan bổ sung (bốn thẻ) (sau TQ-3).
- **M26-1** trang Hôm nay — API (dựng `task-sources` nếu M20-1 chưa có, nút làm nhanh cấu hình, dự án gần đây, trang đầu) · **M26-2** trang Hôm nay — màn hình (web, điện thoại, thanh dưới) · **M26-3** bước dẫn khởi tạo dự án và thông tin dự án thêm (nhóm, lĩnh vực, giai đoạn, người theo dõi) — API và khối trên trang dự án · **M26-4** dự án mẫu — dữ liệu, lưu thành mẫu, tạo dự án từ mẫu (sau M12-1) · **M26-5** dự án mẫu — màn hình và hai mẫu giả lập cầu, đường (sau M26-4).
- **M9-9** yêu cầu báo giá, báo giá, so sánh, chọn → đơn mua nháp — API · **M9-10** biên bản kiểm nhận, trả lại nhà cung cấp, đánh giá nhà cung cấp và chỉ số tự động — API · **M9-11** màn hình báo giá, kiểm nhận (điện thoại), nhà cung cấp (sau M9-9, M9-10).
- **M27-1** hồ sơ dự án — cây mẫu, thư mục, tài liệu, phiên bản, tự gom, quyền thư mục, gói nén — API · **M27-2** hồ sơ dự án — màn hình và Quản trị → Hồ sơ mẫu · **M27-3** trạng thái theo từng bên — API (sinh khi tạo, cập nhật bên mình, ghi nhận hộ, cấu hình dự án) · **M27-4** trạng thái theo bên — màn hình (cột, dạng thẻ theo cột, lọc, khối chi tiết) (sau M27-3).
- **M8-10** cổng nhà cung cấp — vai trò `NHA_CUNG_CAP`, mở đường dẫn, lọc theo đối tác, lịch giao, thầu phụ báo đã sửa tồn tại, bên giám sát cập nhật trạng thái bên mình, năm cờ mới (sau M9-9, M9-10, M27-3) · **M8-11** cổng ngoài — màn hình nhà cung cấp, nút mới cho thầu phụ và bên giám sát, màn hình đặt cờ thêm (sau M8-10).
- **M22-9** đọc phiếu đề nghị vật tư giấy → đề xuất nháp (máy chủ và màn hình) (sau M22-7, M22-8).

## 9. Điểm cần 368 xác nhận
1. **Trang đầu** sau đăng nhập là "Hôm nay" cho mọi người trong công ty có được không; nút làm nhanh mặc định theo từng vai trò (mục C.1) có đúng việc hằng ngày không.
2. **Kéo thả** thanh tiến độ: có cần lý do mỗi lần chỉnh khi bản tiến độ đang dùng không (mặc định có); có muốn dời luôn các việc sau theo phụ thuộc không (bản này không dời, chỉ cảnh báo).
3. **Chia sẻ tiến độ** cho chủ đầu tư, tư vấn giám sát: có muốn họ thấy % thực tế hằng ngày không, hay chỉ thấy bản được gửi định kỳ.
4. **Kế hoạch tháng, tuần**: 368 đang giao kế hoạch cho hiện trường theo tuần hay theo tháng; ai giao (chỉ huy trưởng hay giám đốc dự án); thầu phụ có kế hoạch tháng riêng không.
5. **Báo cáo tuần**: nội dung mặc định (mục B.4.1) có đúng mẫu báo cáo tuần 368 đang gửi chủ đầu tư không; cần một mẫu đã che thông tin nhạy cảm; hạn nộp (mặc định thứ Sáu 17:00).
6. **Năm báo cáo đợt 1** đã đúng ưu tiên chưa; báo cáo nào 368 cần tiếp theo.
7. **Mua sắm**: ngưỡng phải có 3 báo giá (mặc định từ 50 triệu đồng) và trọng số so sánh (giá 60%, giao hàng 15%, thanh toán 10%, đánh giá 15%) là quy chế nội bộ — 368 có quy chế mua sắm riêng không; biên bản kiểm nhận bắt buộc với vật tư nào; ai ký kiểm nhận (thủ kho, kỹ thuật, tư vấn giám sát).
8. **Tiêu chí đánh giá nhà cung cấp** và kỳ đánh giá (mặc định theo quý).
9. **Cây thư mục hồ sơ dự án** mặc định (15 thư mục, mục F.3) có hợp với cách 368 lưu hồ sơ không.
10. **Trạng thái theo từng bên**: loại việc nào cần theo dõi bên nào (mặc định ở mục F.3).
11. **Cổng nhà cung cấp**: có mời nhà cung cấp dùng phần mềm không; có cho họ xem tình trạng hóa đơn và tiền đã trả không (mặc định tắt).
12. **Điều kiện "đủ dữ liệu chi phí"** để hiện lãi (mặc định: mỗi khoản mục vật liệu, nhân công, máy, thầu phụ có phát sinh trong tháng hoặc tháng đã chốt).
13. **Dự án mẫu**: hai mẫu cầu và đường minh họa là số giả lập; 368 có muốn cung cấp một công trình đã làm (đã che giá) để dựng mẫu thật không.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa; đã xếp vào việc của luồng A)
- `docs/48` M12 mục 2 ghi "không có kéo thả trên Gantt": nay có kéo thả có xác nhận (A.4.3), vẫn không tự dời theo đường găng — ghi trong ghi chú triển khai M12-10, M12-11. `ExternalAccessSetting` thêm `ownerSchedule`, `supervisorSchedule` — M12-12. Hàm chia khối lượng theo ngày làm việc đặt ở M12 và dùng chung với M21 mục 4.1 — M12-13 (nếu M21-2 làm trước thì M12-13 chuyển hàm của M21 sang chỗ dùng chung, không viết lần hai).
- `docs/54` M21: dùng `costDataCompleteness` cho nhãn "chưa đủ dữ liệu chi phí" ở màn hình Hiệu quả — TQ-3 thêm hàm, M21-11 (hoặc ghi chú triển khai TQ-3 nếu M21-11 đã xong thì TQ-3 sửa luôn chỗ hiện lãi); bảng ghép nhận – giao `SubcontractLineMapping` dùng được để tính sản lượng tự làm (`docs/54` mục 9 điểm 4) — ghi trong M25-3.
- `docs/55` M22: trung tâm điều hành và trợ lý không hiện lãi khi chưa đủ dữ liệu chi phí (gọi `costDataCompleteness`) — TQ-3; thêm loại đọc phiếu `DE_NGHI_VAT_TU` và chức năng AI `DOC_DE_NGHI_VAT_TU` — M22-9.
- `docs/53` M20: bộ đăng ký `task-sources` có thể do M26-1 dựng trước; báo cáo định kỳ thêm loại phần `BAO_CAO_DUNG_SAN`, trạng thái "đã duyệt để gửi" và thao tác "Gửi" — M25-4.
- `docs/45` M9: thêm yêu cầu báo giá, báo giá, chọn; dòng đơn mua và đơn mua có `quotationId`; phiếu nhập có biên bản kiểm nhận, số lượng ghi sổ theo số lượng đạt; loại phiếu `TRA_NCC`; đánh giá nhà cung cấp — M9-9, M9-10 (đối chiếu ba chiều không đổi luật).
- `docs/46` M8: vai trò ngoài `NHA_CUNG_CAP`; năm cờ mới trong `ExternalAccessSetting`; danh sách đường dẫn mở cho tài khoản ngoài cập nhật — M8-10; tổng quan lãnh đạo thêm bốn thẻ — TQ-3, TQ-4, TQ-5. M10: trạng thái theo bên là lớp thêm, không đổi luồng trạng thái — M27-3.
- `docs/40` M1: `Project` thêm nhóm, lĩnh vực, giai đoạn; `ProjectFollower`; tạo dự án sinh cây thư mục hồ sơ — M26-3, M27-1.
- `docs/60`: thanh dưới điện thoại đổi "Dự án" thành "Hôm nay" (Dự án vào "Thêm"); menu thêm "Hôm nay", "Báo cáo", "Hồ sơ dự án" — luồng A ghi vào ghi chú triển khai `docs/60` khi làm M26-2, M25-5, M27-2 (luồng B không sửa `docs/60`).
- `docs/10`: thêm đề xuất PL-71 (đã thêm trong việc DS-11).
