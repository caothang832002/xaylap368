# Đặc tả M12 — Tiến độ thi công và chi phí dự án so với dự toán

Bản 0.1 — 27/11/2026 (luồng B soạn, việc DS-2). Nguồn: PLN-01 (nhập tiến độ từ Microsoft Project, baseline), COST-01, COST-02 (chi phí theo khoản mục và hạng mục) của ma trận v1.3; `docs/31` mục 5.7 (lãnh đạo 368 sẽ so đúng hai màn hình này). Phần lớn là quản trị nội bộ, không phải biểu mẫu nhà nước; chỗ nào chạm quy định thì gắn mã và để `CHUA-DOI-CHIEU`. Chỉ học chức năng của phần mềm khác, không chép giao diện hay câu chữ.

## 1. Mục tiêu
- Có tiến độ thi công của từng dự án trong phần mềm (nhập từ Microsoft Project hoặc Excel, hoặc lập tay), có bản kế hoạch gốc (baseline) để so, và **% thực tế tự lấy từ nhật ký đã xác nhận** chứ không gõ tay — trả lời được "đang chậm ở hạng mục nào, chậm bao nhiêu, có ảnh hưởng mốc hợp đồng không".
- Có dự toán chi phí nội bộ của 368 cho từng dự án theo hạng mục và khoản mục, và **chi phí thực tế tự gom từ các phân hệ đã có** (kho, thầu phụ, nhà cung cấp) cộng phần ghi tay — trả lời được "hạng mục nào, khoản mục nào đang vượt dự toán".

## 2. Phạm vi
- Có: tiến độ (công việc dạng cây, ngày kế hoạch, phụ thuộc, baseline có phiên bản, % thực tế từ nhật ký hoặc nhập tay, so kế hoạch – thực tế, cảnh báo chậm, nối mốc hợp đồng M11); nhập tệp XML của Microsoft Project và tệp Excel theo mẫu; xuất Excel; biểu đồ thanh ngang (Gantt) chỉ xem. Dự toán nội bộ theo hạng mục × khoản mục có phiên bản và duyệt; sổ chi phí thực tế (tự gom và ghi tay); chi phí cam kết; báo cáo dự toán – cam kết – thực tế – đã trả – còn lại – % vượt; cảnh báo vượt.
- Không có ở bản này: tự tính lại lịch theo đường găng (sửa một việc không tự dời các việc sau — chỉ cảnh báo phụ thuộc bị vi phạm); đọc trực tiếp tệp `.mpp` (định dạng đóng; người dùng lưu thành XML từ Microsoft Project); xuất ngược ra Microsoft Project; kéo thả trên Gantt; phân bổ nguồn lực; kế hoạch sản lượng tháng và hiệu quả kinh doanh (DS-7 làm trên số liệu của M12); chi phí nhân công, máy chi tiết (DS-3 làm, đổ vào sổ chi phí của M12); dự toán theo cấu trúc của nhà nước (đề xuất PL-51, mục 4.9).
- Bổ sung 09/12/2026 (`docs/71`): tính đường găng để tô và nhìn trước vài tuần; sửa một việc có thể lập **đề xuất** dời việc sau, người khác duyệt mới ghi ngày. Vẫn không tự dời. Đọc thêm tệp Primavera `.xer`. Tệp `.mpp` vẫn không đọc. Nhập Excel dự toán Eta/GXD giữ mã định mức là chỗ thử trên tệp giả, chưa đối chiếu tệp thật (PL-51).

## 3. Dữ liệu
Tên gợi ý; tiền `BigInt` đồng, khối lượng `Decimal(20,4)`, tỷ lệ phần vạn (mục 4.2 `docs/40`).

### 3.1 Tiến độ
- **Bản tiến độ** (`Schedule`): dự án, hợp đồng (tùy chọn — thường là hợp đồng nhận thầu), tên, lịch làm việc (mục 3.1 cuối), trạng thái (`NHAP`, `DANG_DUNG`, `LUU_TRU`); mỗi dự án tối đa một bản `DANG_DUNG` cho mỗi hợp đồng.
- **Công việc** (`ScheduleTask`): bản tiến độ, khóa ổn định (`taskKey`, giữ qua các lần nhập lại và các baseline), mã WBS hiển thị (ví dụ 1.2.3), tên, cha, thứ tự, loại (`TOM_TAT` — có việc con, `CONG_VIEC`, `MOC` — thời lượng 0), bắt đầu và kết thúc kế hoạch (ngày), thời lượng (ngày làm việc, tính ra), gắn hạng mục WBS dự án (`WbsNode`, tùy chọn), cờ găng (lấy từ tệp nhập, không tự tính), mã ngoài (UID của Microsoft Project, để nhập lại khớp), cách lấy % thực tế (`THEO_KHOI_LUONG`, `NHAP_TAY`, `THEO_VIEC_CON`), % thực tế nhập tay, bắt đầu và kết thúc thực tế (ghi tay hoặc tự lấy ngày nhật ký đầu tiên, ngày đạt 100%), mốc hợp đồng gắn (`ContractMilestone` của M11, tùy chọn).
- **Dòng khối lượng của công việc** (`ScheduleTaskQuantity`): công việc, `boqLineKey` (dòng BOQ của hợp đồng), khối lượng kế hoạch của công việc trên dòng đó (mặc định = khối lượng BOQ hiện hành nếu một dòng chỉ gắn một công việc).
- **Phụ thuộc** (`ScheduleDependency`): việc trước, việc sau, kiểu (`FS`, `SS`, `FF`, `SF`), độ trễ (ngày, có thể âm).
- **Baseline** (`ScheduleBaseline`): bản tiến độ, số thứ tự, tên (Baseline 0, 1…), ngày chụp, người chụp, người duyệt, lý do (bắt buộc từ baseline 1), trạng thái (`NHAP`, `DA_DUYET`). **Dòng baseline** (`ScheduleBaselineTask`): `taskKey`, bắt đầu, kết thúc, khối lượng kế hoạch. Baseline đã duyệt không sửa.
- **Lịch làm việc**: cấu hình `AppSetting` khóa `tienDo` — ngày làm việc trong tuần (mặc định thứ Hai đến thứ Bảy), danh sách ngày nghỉ theo năm (mặc định trống, quản trị nhập), ngưỡng cảnh báo (mục 4.3). Dự án ghi đè được ngày nghỉ.
- **Lần nhập** (`ScheduleImport`): tệp (bảng `Attachment` có sẵn, có mã băm), loại (`MSP_XML`, `EXCEL`), số việc thêm, sửa, xóa, cảnh báo, người, thời điểm.

### 3.2 Chi phí
- **Khoản mục chi phí** (`CostCode`): cây dùng chung toàn công ty, cấu hình. Bộ mặc định của 368 (sửa được): `VL` Vật liệu, `NC` Nhân công, `MTC` Máy thi công, `TP` Thầu phụ, `CPC` Chi phí chung công trường (lán trại, điện nước, quản lý), `TC` Tài chính (lãi vay, phí bảo lãnh), `K` Khác. Đây là khoản mục quản trị nội bộ, **không** phải cấu trúc dự toán của nhà nước.
- **Dự toán nội bộ** (`CostBudget`): dự án, phiên bản (0 = ban đầu, các bản điều chỉnh), trạng thái (`NHAP`, `CHO_DUYET`, `DA_DUYET`, `HUY`), ngày hiệu lực, lý do điều chỉnh, người lập, người duyệt. **Dòng dự toán** (`CostBudgetLine`): hạng mục WBS (trống = chung toàn dự án), khoản mục, số tiền, ghi chú; tùy chọn gắn `boqLineKey` và khối lượng, đơn giá nội bộ (để so theo khối lượng).
- **Sổ chi phí** (`CostEntry`, chỉ thêm, không sửa, không xóa; sai thì ghi bút toán đảo): dự án, ngày, hạng mục WBS (tùy chọn), khoản mục, số tiền (có thể âm khi đảo), **nguồn** (`KHO_XUAT`, `THAU_PHU`, `HOA_DON_NCC`, `NHAP_TAY`, sau này `CHAM_CONG`, `CA_MAY` của DS-3), mã bản ghi nguồn, mô tả, người ghi.
- **Chi phí cam kết** không lưu riêng, tính khi xem (mục 4.6).
- **Cấu hình** `AppSetting` khóa `chiPhi`: bộ khoản mục mặc định cho từng nguồn tự gom (kho xuất → `VL`, thầu phụ → `TP`, hóa đơn nhà cung cấp không qua kho → `VL`); ngưỡng cảnh báo (mặc định 90% "sắp vượt", 100% "vượt"); quy tắc lấy giá trị kho xuất (theo giá xuất của sổ kho M9 — không có công thức mới).

## 4. Quy tắc

### 4.1 Nhập tiến độ
- **Microsoft Project**: nhận tệp XML do Microsoft Project lưu (định dạng XML công khai của Project). Đọc: UID, tên, cấp lề (outline level), mã WBS, bắt đầu, kết thúc, thời lượng, mốc, tóm tắt, găng, % hoàn thành, các liên kết việc trước (kiểu và độ trễ), baseline 0 nếu có. Lịch, nguồn lực, chi phí trong tệp: bỏ qua, báo trong kết quả nhập. Dùng thư viện đọc XML nhẹ (luồng A chọn, ví dụ `fast-xml-parser`); chặn thực thể ngoài (XXE), giới hạn kích thước tệp (mặc định 20 MB).
- **Excel**: theo mẫu tải về từ phần mềm (cột: mã WBS, tên, cấp, bắt đầu, kết thúc, việc trước dạng "3FS+2", mã dòng BOQ, mã hạng mục). Dùng bộ đọc Excel có sẵn của M1 (`boq/readers`), cùng cách ghép cột và báo lỗi theo dòng.
- Luôn **xem trước** rồi mới ghi: số việc thêm, sửa, xóa; lỗi chặn (ngày kết thúc trước ngày bắt đầu, vòng lặp phụ thuộc, việc trước không tồn tại); cảnh báo (việc không gắn hạng mục, ngày ngoài thời hạn hợp đồng).
- Nhập lại vào bản đã có: khớp theo mã ngoài (UID) rồi theo mã WBS; việc khớp giữ `taskKey`, nên % thực tế, dòng khối lượng và baseline cũ vẫn nối đúng. Việc biến mất khỏi tệp: hỏi xóa hay giữ (mặc định giữ, đánh dấu "không còn trong tệp").
- Tự gợi ý gắn hạng mục WBS và dòng BOQ theo mã và tên trùng (chỉ gợi ý, người dùng xác nhận). Không dùng AI ở bản này.

### 4.2 % thực tế và kế hoạch
- `THEO_KHOI_LUONG`: % thực tế = Σ khối lượng nhật ký **đã xác nhận** đến ngày X của các dòng BOQ gắn với công việc ÷ Σ khối lượng kế hoạch của công việc, tính bằng số nguyên × 10.000 như `diary-progress.ts`, tối đa 100%. Dùng lại hàm lũy kế của M2, không viết hàm tính khối lượng mới. Một dòng BOQ gắn nhiều công việc: khối lượng nhật ký chia theo hạng mục WBS của nhật ký nếu có; không phân định được thì cảnh báo và cho chọn `NHAP_TAY`.
- `THEO_VIEC_CON` (mặc định của việc tóm tắt): bình quân gia quyền % của việc con theo thời lượng kế hoạch (cấu hình được thành theo giá trị BOQ khi mọi việc con đều có dòng khối lượng).
- `NHAP_TAY`: người có quyền ghi %, kèm ngày ghi; lưu lịch sử.
- % kế hoạch tại ngày X = số ngày làm việc đã qua ÷ thời lượng (theo baseline đang so, mặc định baseline đã duyệt mới nhất; chưa có baseline thì theo ngày kế hoạch hiện tại), từ 0 đến 100%. Đây là cách tính tuyến tính do phần mềm chọn; ghi rõ trên màn hình.
- Chênh lệch tiến độ của một việc = % thực tế − % kế hoạch. Dự kiến kết thúc (chỉ để tham khảo) = hôm nay + thời lượng còn lại × (1 − % thực tế) khi % thực tế > 0.

### 4.3 Cảnh báo tiến độ
- Việc chậm: chênh lệch ≤ −10 điểm % (cấu hình) → vàng; ≤ −20 → đỏ; quá ngày kết thúc kế hoạch chưa 100% → đỏ.
- Phụ thuộc bị vi phạm (việc sau đã có khối lượng khi việc trước kiểu FS chưa xong): cảnh báo, không chặn nhật ký.
- Việc gắn mốc hợp đồng M11 có ngày kết thúc kế hoạch (hoặc dự kiến) sau ngày hiện hành của mốc → cảnh báo "có nguy cơ trễ mốc hợp đồng" (dùng hàm ngày hiện hành của M11; liên quan PL-27).
- Việc chậm và mốc nguy cơ trễ vào trung tâm nhắc hạn loại mới `TIEN_DO` (một mục không nhắc trùng trong cùng mức).

### 4.4 Baseline
- Chụp baseline từ ngày kế hoạch hiện tại; duyệt bởi người có `TIEN_DO_DUYET` khác người chụp. Baseline 0 là kế hoạch gốc; baseline sau phải có lý do (ví dụ "gia hạn GH-002 đã chấp thuận" — chọn được thay đổi `GIA_HAN` của M11 làm căn cứ).
- So sánh luôn chỉ rõ đang so với baseline nào.

### 4.5 Sổ chi phí tự gom (không công thức mới — mỗi số lấy đúng từ phân hệ gốc)
- **Kho xuất** (M9): phiếu xuất đã ghi sổ cho dự án → một bút toán theo dòng phiếu, giá trị theo giá xuất của sổ kho, hạng mục lấy từ phiếu, khoản mục theo cấu hình (hoặc theo nhóm vật tư nếu cấu hình ánh xạ nhóm → khoản mục). Phiếu hoàn ghi âm. Phiếu xuất cấp hộ thầu phụ (đã khấu trừ ở kỳ thầu phụ, M9-4) **không** ghi để tránh tính hai lần với chi phí thầu phụ — ghi chú rõ trong mã.
- **Thầu phụ** (M4): kỳ thanh toán hợp đồng `GIAO_THAU` khi `DA_CHOT` → bút toán theo dòng kỳ (giá trị thực hiện của dòng, trước thuế, trước thu hồi tạm ứng và giữ lại), hạng mục theo dòng BOQ; phát sinh và điều chỉnh giá của kỳ ghi dòng chung. Hủy chốt → bút toán đảo.
- **Hóa đơn nhà cung cấp** (M9-4) cho dòng đơn mua **không nhập kho** (giao thẳng công trình, dịch vụ): khi hóa đơn được duyệt trả → bút toán theo dòng, giá trước thuế. Dòng có nhập kho thì không ghi (đã tính khi xuất).
- **Ghi tay**: kế toán ghi các chi phí chưa có phân hệ (nhân công, máy cho đến khi có DS-3, chi phí chung, tài chính), bắt buộc chứng từ tham chiếu; có nhập Excel.
- Ghi bút toán đồng bộ khi sự kiện gốc xảy ra (trong cùng giao dịch cơ sở dữ liệu); có lệnh dựng lại sổ từ nguồn cho một dự án (để kiểm), kết quả dựng lại phải trùng sổ đang có.

### 4.6 Báo cáo dự toán – thực tế
- Theo ô (hạng mục × khoản mục), cộng dần lên cây hạng mục và cây khoản mục, tại ngày X:
  - **Dự toán** = dòng của phiên bản dự toán `DA_DUYET` có ngày hiệu lực ≤ X, muộn nhất (cùng cách chọn như trần thanh toán M1).
  - **Cam kết** = phần còn lại chưa thực hiện của đơn mua đã duyệt (M9-3: số lượng chưa nhập × đơn giá) + phần còn lại của hợp đồng giao thầu (giá trị phiên bản hiệu lực − lũy kế đã chốt), theo hạng mục nếu dòng có hạng mục.
  - **Thực tế** = tổng sổ chi phí đến ngày X.
  - **Đã trả** = phần đã chi: thầu phụ theo phân bổ chi M5, nhà cung cấp theo M9-4; ghi tay thì bằng thực tế. Chỉ cho các khoản có nguồn trả tiền rõ.
  - **Còn lại** = dự toán − thực tế; **dự báo cuối** = thực tế + cam kết; **% thực hiện** = thực tế ÷ dự toán (phần vạn, làm tròn một lần).
- Ô có thực tế mà không có dự toán → hiện "ngoài dự toán". Chi phí không gắn hạng mục → dòng "Chung toàn dự án".
- Cảnh báo: % thực hiện ≥ 90% → vàng; ≥ 100% hoặc dự báo cuối > dự toán → đỏ (ngưỡng cấu hình). Vào trung tâm nhắc hạn loại mới `CHI_PHI` cho người có quyền xem chi phí.
- So tiến độ – chi phí (chỉ hiện, không kết luận): theo hạng mục, % thực tế của tiến độ cạnh % thực hiện chi phí.

### 4.7 Dự toán
- Lập tay, nhập Excel (mẫu: mã hạng mục, mã khoản mục, số tiền, ghi chú), hoặc **khởi tạo từ BOQ hợp đồng** (mỗi dòng BOQ thành dòng dự toán theo hạng mục của dòng, số tiền = thành tiền BOQ × tỷ lệ chi phí mục tiêu nhập vào, khoản mục do người lập chọn — chỉ là điểm khởi đầu, người lập sửa).
- Người lập không tự duyệt; duyệt theo hạn mức của DS-4 khi có, tạm thời giám đốc dự án duyệt (mặc định).
- Phiên bản đã duyệt không sửa; điều chỉnh = phiên bản mới có lý do (chọn được thay đổi M11 làm căn cứ).

### 4.8 Che và phạm vi
- Mọi truy vấn qua lớp lọc phạm vi dự án có sẵn. Số tiền chi phí, dự toán, giá trị trên Gantt (nếu hiện) chỉ trả cho người có `CHI_PHI_XEM`; người không có thì máy chủ trả `null`, màn hình ghi "không được xem" (như tổng quan TQ-1). Dòng thầu phụ vẫn tuân `XEM_DON_GIA_GIAO_THAU`.
- Truy cập báo cáo chi phí và xuất Excel ghi vào nhật ký truy cập khi M8-2 có.

### 4.9 Pháp lý
- Tiến độ thi công so với mốc hợp đồng: dùng PL-27 qua M11, không thêm quy tắc.
- Đề xuất mã mới **PL-51** (thêm vào bảng đề xuất `docs/10`): "Cấu trúc dự toán xây dựng theo quy định về quản lý chi phí đầu tư xây dựng, khi cần nhập hoặc đối chiếu dự toán của chủ đầu tư", căn cứ: văn bản quản lý chi phí đầu tư xây dựng hiện hành, **chưa xác định số hiệu**, `CHUA-DOI-CHIEU`. M12 không dựng cấu trúc này; khoản mục là cấu hình nội bộ. Không có quy tắc nào của M12 ở `CHAN`.

## 5. Quyền
| Quyền | Việc | Vai trò mặc định |
|---|---|---|
| `TIEN_DO_SUA` | Lập, nhập, sửa bản tiến độ, gắn hạng mục và dòng BOQ, ghi % tay, chụp baseline | Chỉ huy trưởng, Giám đốc dự án |
| `TIEN_DO_DUYET` | Duyệt baseline (người chụp không tự duyệt), đặt bản đang dùng | Giám đốc dự án |
| `CHI_PHI_XEM` | Xem dự toán, sổ chi phí, báo cáo dự toán – thực tế | Giám đốc dự án, Ban giám đốc, Kế toán, Kế toán trưởng |
| `CHI_PHI_DU_TOAN_SUA` | Lập, nhập, điều chỉnh dự toán nội bộ | Phòng hợp đồng, Giám đốc dự án |
| `CHI_PHI_DU_TOAN_DUYET` | Duyệt phiên bản dự toán | Giám đốc dự án, Ban giám đốc |
| `CHI_PHI_GHI` | Ghi tay, đảo bút toán, nhập Excel sổ chi phí | Kế toán, Kế toán trưởng |
| `CHI_PHI_CAU_HINH` | Sửa khoản mục, ánh xạ nguồn → khoản mục, ngưỡng; lịch làm việc | Quản trị |

Xem tiến độ (không tiền): `DU_AN_XEM`. Chỉ huy trưởng mặc định **không** xem chi phí (368 xác nhận, mục 9).

## 6. Màn hình (theo `docs/60`, bộ thành phần `components/ui`)
1. **Tiến độ** — mục menu mới "Tiến độ" (nhóm thi công, cần dự án đang chọn; có ở menu điện thoại phần "Thêm"): `PageHeader` (chọn bản tiến độ, baseline đang so, nút "Nhập tệp", "Xuất Excel", "Chụp baseline"); `KpiRow` (% thực tế toàn dự án, % kế hoạch, số việc chậm, mốc hợp đồng nguy cơ trễ); bảng cây công việc (mã, tên, bắt đầu – kết thúc kế hoạch, baseline, % kế hoạch, % thực tế, chênh lệch tô màu) bên trái và **Gantt** bên phải: thanh kế hoạch, thanh baseline mảnh bên dưới, phần đã làm tô đậm, đường "hôm nay", mốc hình thoi; tỷ lệ ngày, tuần, tháng. Gantt vẽ bằng SVG trong mã của mình, không thêm thư viện Gantt nặng. Trên điện thoại (dưới 900px) chỉ hiện danh sách cây có thanh % gọn, không có Gantt, không tràn ngang ở 390px.
2. **Chi tiết công việc** (`Dialog` hoặc trang): thông tin, phụ thuộc, dòng khối lượng gắn (dòng BOQ, khối lượng kế hoạch, khối lượng nhật ký đã xác nhận, %), lịch sử % tay, nhật ký liên quan (liên kết sang M2).
3. **Nhập tệp**: các bước tải tệp → ghép cột (Excel) → xem trước (thêm, sửa, xóa, lỗi, cảnh báo) → ghi. Giống luồng nhập BOQ đã có.
4. **Chi phí** — mục menu mới "Chi phí" (nhóm tài chính, chỉ hiện với `CHI_PHI_XEM`): thẻ *Dự toán – thực tế* (`KpiRow`: dự toán, thực tế, cam kết, dự báo cuối; bảng cây hạng mục × cột khoản mục hoặc ngược lại, chọn ngày xem; ô vượt tô đỏ; bấm một ô ra danh sách bút toán gốc, bấm bút toán ra chứng từ gốc ở M4, M9); thẻ *Sổ chi phí* (lọc theo nguồn, khoản mục, hạng mục, ngày; ghi tay, đảo, nhập Excel); thẻ *Dự toán* (các phiên bản, lập, nhập, khởi tạo từ BOQ, trình duyệt, duyệt); nút "Xuất Excel".
5. **Cấu hình** (quản trị): khoản mục, ánh xạ nguồn → khoản mục, ngưỡng, lịch làm việc và ngày nghỉ.
6. Trung tâm nhắc hạn có thêm loại "Tiến độ", "Chi phí".

## 7. Kiểm thử bắt buộc
1. Nhập tệp XML mẫu của Microsoft Project (tệp giả lập trong `data/gia-lap/`, tự soạn, không lấy tệp thật của 368): đúng số việc, cây, ngày, mốc, phụ thuộc kiểu và độ trễ, baseline 0; phần lịch, nguồn lực bị bỏ qua có báo.
2. Tệp có thực thể ngoài (XXE) hoặc vượt kích thước bị từ chối; vòng lặp phụ thuộc và kết thúc trước bắt đầu là lỗi chặn ở bước xem trước, không ghi gì.
3. Nhập lại tệp đã sửa: việc khớp UID giữ `taskKey`, % thực tế và dòng khối lượng còn nguyên; việc bị bỏ khỏi tệp mặc định được giữ và đánh dấu.
4. Nhập Excel theo mẫu: cột "việc trước" dạng "3FS+2" đọc đúng; lỗi theo dòng bằng tiếng Việt.
5. % thực tế theo khối lượng chỉ tính nhật ký đã xác nhận (nhật ký nháp, chờ xác nhận, bị từ chối không tính); tối đa 100%; việc tóm tắt bình quân theo thời lượng đúng.
6. % kế hoạch theo ngày làm việc: bỏ Chủ nhật và ngày nghỉ cấu hình; chênh lệch và mức cảnh báo đúng ngưỡng; đổi ngưỡng cấu hình thì đổi theo.
7. Việc gắn mốc hợp đồng M11: sau khi gia hạn được chấp thuận, cảnh báo nguy cơ trễ mốc tự hết nếu ngày kết thúc kế hoạch ≤ ngày hiện hành mới.
8. Baseline: người chụp không tự duyệt; baseline đã duyệt không sửa; so sánh theo baseline được chọn.
9. Sổ chi phí tự gom: phiếu xuất kho ghi đúng giá trị sổ kho và hạng mục; phiếu hoàn ghi âm; xuất cấp hộ thầu phụ không ghi; kỳ thầu phụ chốt ghi theo dòng, hủy chốt ghi đảo; hóa đơn nhà cung cấp hàng giao thẳng ghi, hàng có nhập kho không ghi.
10. Dựng lại sổ từ nguồn cho dự án giả lập ra đúng bằng sổ đang có, đến từng đồng.
11. Báo cáo: dự toán theo phiên bản hiệu lực tại ngày xem; cam kết đúng (đơn mua còn lại, hợp đồng giao thầu còn lại); tổng các ô bằng tổng sổ; ô ngoài dự toán hiện đúng; vượt 90% và 100% đúng màu.
12. Quyền: chỉ huy trưởng xem được tiến độ nhưng số tiền chi phí là `null` (API, Excel); người ngoài dự án không thấy gì; sổ chi phí không sửa, không xóa được qua API.

## 8. Chia việc
M12-1 tiến độ: dữ liệu, API, lập tay, phụ thuộc, lịch làm việc · M12-2 nhập tệp XML Microsoft Project và Excel, xem trước, nhập lại khớp việc, xuất Excel · M12-3 % thực tế từ nhật ký, % kế hoạch, baseline, cảnh báo chậm, nối mốc hợp đồng M11, nhắc hạn · M12-4 màn hình tiến độ: cây, Gantt SVG, chi tiết công việc, nhập tệp, điện thoại · M12-5 chi phí: khoản mục, dự toán có phiên bản và duyệt, sổ chi phí ghi tay, khởi tạo từ BOQ, nhập Excel · M12-6 sổ chi phí tự gom từ kho, thầu phụ, hóa đơn nhà cung cấp, dựng lại sổ; báo cáo dự toán – cam kết – thực tế, cảnh báo · M12-7 màn hình chi phí, cấu hình, hai loại nhắc mới, nối tổng quan lãnh đạo và dữ liệu giả lập. Thứ tự: M12-3 cần M11-3 (mốc hợp đồng) xong trước; các việc khác không phụ thuộc M11.

## 9. Điểm cần 368 xác nhận
1. 368 đang lập tiến độ bằng Microsoft Project hay Excel? Cần một tệp mẫu (đã xóa thông tin nhạy cảm) để thử bộ đọc.
2. Ngày làm việc: thứ Hai đến thứ Bảy có đúng cho công trường không; danh sách ngày nghỉ lễ hằng năm do ai nhập.
3. % thực tế lấy theo khối lượng nhật ký đã xác nhận (mặc định) có hợp với cách báo cáo tiến độ hiện nay của 368 không; % kế hoạch tuyến tính theo ngày có chấp nhận được không.
4. **Khoản mục chi phí nội bộ**: bộ mặc định VL, NC, MTC, TP, CPC, TC, K có khớp sổ sách quản trị của 368 không; có cần nhập dự toán theo cấu trúc của nhà nước (PL-51) không.
5. Ngưỡng cảnh báo chậm (10, 20 điểm %) và vượt chi phí (90%, 100%).
6. Chỉ huy trưởng có được xem chi phí của công trình mình không (mặc định: không).
7. Giá trị kỳ thầu phụ ghi vào chi phí khi chốt kỳ (mặc định) hay khi ký biên bản nghiệm thu với thầu phụ.

## 10. Điểm cần sửa ở đặc tả khác (luồng B không sửa)
- `docs/45` M9: phiếu xuất và đề xuất đã có hạng mục và dòng BOQ; dòng đơn mua hiện **chưa** có cờ "nhập kho hay giao thẳng" (mọi dòng đều đối chiếu với phiếu nhập), nên M12-6 thêm cột này vào dòng đơn mua, mặc định "nhập kho" để không đổi hành vi của M9; dòng giao thẳng thì đối chiếu ba chiều dùng biên bản giao nhận thay phiếu nhập — điểm này cần sửa `docs/45` mục 3, ghi trong ghi chú triển khai của M12-6.
- `docs/43` M4 và `docs/45` M9-4: khi chốt, hủy chốt kỳ thầu phụ và khi duyệt trả hóa đơn nhà cung cấp phải gọi hàm ghi sổ chi phí của M12 trong cùng giao dịch — làm trong M12-6, không đổi luật của M4, M9.
- `docs/46` tổng quan lãnh đạo: thêm % tiến độ thực tế – kế hoạch và % thực hiện chi phí từng dự án — làm trong M12-7.
- `docs/47` M11: mốc hợp đồng là nguồn duy nhất của mốc; tiến độ chỉ gắn vào. DS-3 (nhân công, máy) ghi vào sổ chi phí của M12 với nguồn `CHAM_CONG`, `CA_MAY`; DS-7 (sản lượng, hiệu quả kinh doanh) đọc tiến độ và sổ chi phí của M12, không tạo sổ chi phí thứ hai.
- `docs/10`: thêm đề xuất PL-51 (đã thêm trong việc DS-2).

## 11. Ghi chú triển khai M12-1 (28/11/2026, luồng A)
Đã làm: dữ liệu và API lập, sửa tay tiến độ (`app/server/src/schedule/`), 15 bài kiểm thử (`tests/server/schedule.test.ts`). Chưa có màn hình (M12-4), nhập tệp (M12-2), % thực tế và cảnh báo chậm (M12-3).

- **Bảng**: `Schedule`, `ScheduleTask`, `ScheduleTaskQuantity`, `ScheduleTaskManualProgress` (lịch sử % tay), `ScheduleDependency`, `ScheduleBaseline`, `ScheduleBaselineTask`, `ScheduleSetting` (ngày nghỉ riêng của dự án). `ScheduleImport` để việc M12-2 thêm.
- **Đường dẫn**: `GET/POST du-an/:id/tien-do`, `GET/PUT/DELETE tien-do/:id`, `POST tien-do/:id/dat-dang-dung`, `…/luu-tru`, `POST tien-do/:id/cong-viec`, `PUT/DELETE cong-viec-tien-do/:id`, `PUT cong-viec-tien-do/:id/khoi-luong`, `GET/POST cong-viec-tien-do/:id/phan-tram-tay`, `POST tien-do/:id/phu-thuoc`, `PUT/DELETE phu-thuoc-tien-do/:id`, `POST tien-do/:id/baseline`, `GET/PUT/DELETE baseline-tien-do/:id`, `POST baseline-tien-do/:id/duyet`, `GET/PUT cau-hinh-tien-do`, `GET du-an/:id/tien-do/lich`, `PUT du-an/:id/tien-do/ngay-nghi`.
- **Quyền**: thêm `TIEN_DO_SUA` (chỉ huy trưởng, giám đốc dự án), `TIEN_DO_DUYET` (giám đốc dự án), `CHI_PHI_CAU_HINH` (chỉ quản trị — thêm sớm vì mục 5 giao lịch làm việc cho quyền này; M12-5 dùng tiếp). Tài khoản ngoài chưa được mở đường dẫn nào (M12-12).

Phiên tự động quyết, cần 368 xác nhận:
1. **Việc tóm tắt** không khai tay: việc có việc con tự thành việc tóm tắt, ngày bắt đầu – kết thúc lấy theo việc con; hết việc con thì trở lại công việc thường (giữ ngày vừa lấy theo việc con).
2. **Độ trễ của phụ thuộc** tính bằng ngày làm việc. FS: việc sau bắt đầu sớm nhất vào ngày làm việc kế tiếp sau khi việc trước xong. Vi phạm chỉ cảnh báo, không dời việc nào; chỉ chặn vòng lặp, phụ thuộc trùng, phụ thuộc giữa việc tóm tắt và việc con của nó.
3. **Một bản đang dùng cho mỗi hợp đồng**: đặt bản mới thì bản đang dùng cũ tự sang lưu trữ; bản tiến độ không gắn hợp đồng tính là một nhóm riêng. Bản lưu trữ chỉ để xem; đặt lại làm bản đang dùng được.
4. **Ngày nghỉ riêng của dự án** thay hẳn danh sách ngày nghỉ chung (không cộng thêm); người ghi là người có `TIEN_DO_DUYET` (giám đốc dự án). Ngày làm việc trong tuần chỉ có ở cấu hình chung.
5. **Dòng khối lượng**: dòng BOQ phải thuộc phiên bản hợp đồng hiện hành; không ghi khối lượng thì lấy khối lượng BOQ khi dòng chưa gắn công việc khác. Tổng kế hoạch của các công việc lớn hơn khối lượng hợp đồng: chỉ cảnh báo. Việc đang gắn dòng khối lượng không nhận việc con.
6. **Baseline** lưu khối lượng kế hoạch theo từng dòng BOQ (đơn vị khác nhau nên không cộng thành một số). Baseline nháp sửa được tên, lý do, căn cứ và xóa được; ngày đã chụp không sửa. Căn cứ (tùy chọn) phải là thay đổi `GIA_HAN` đã được chấp thuận.
7. **% nhập tay** chỉ ghi được khi cách lấy % của việc là `NHAP_TAY`; mặc định công việc là `THEO_KHOI_LUONG`, mốc là `NHAP_TAY`, việc tóm tắt là `THEO_VIEC_CON`.
8. Mã hiển thị: không ghi mã WBS thì hiện số thứ tự theo cây (1.2.3). Thời lượng không lưu, tính khi xem theo lịch đang áp dụng (đổi ngày nghỉ thì thời lượng đổi theo).

## 12. Ghi chú triển khai M12-2 (28/11/2026, luồng A)
Đã làm: nhập tiến độ từ tệp XML của Microsoft Project và Excel theo mẫu, xem trước rồi mới ghi, nhập lại khớp việc, xuất Excel (`schedule-import-files.ts`, `schedule-import-plan.ts`, `schedule-import.controller.ts`); 9 bài kiểm thử (`tests/server/schedule-import.test.ts`) phủ bài bắt buộc 1, 2, 3, 4. Tệp mẫu giả lập: `data/gia-lap/tien-do-mau-msp.xml`. Chưa có màn hình (M12-4).

- **Đường dẫn**: `POST tien-do/:id/nhap-tep/doc-thu` (xem trước, không ghi), `POST tien-do/:id/nhap-tep/ghi` (gửi lại đúng tệp đó; trường `xoaViecVang=true` để xóa việc không còn trong tệp; Excel thêm `trangTinh`, `dongTieuDe`, `banGhep`), `GET tien-do/:id/lan-nhap`, `GET tien-do/:id/xuat-excel`, `GET tep-mau-tien-do`. Tệp gốc của mỗi lần nhập lưu ở bảng `Attachment` (loại `ScheduleImport`, có mã băm), tải lại qua `GET tep/:id`.
- **Bảng**: thêm `ScheduleImport`; `ScheduleTask.missingFromFile` (việc không còn trong tệp ở lần nhập lại gần nhất).
- **Thư viện**: `fast-xml-parser` 5.12.1 (MIT) — ghi ở `docs/33-danh-sach-thu-vien.md`. Tệp có `DOCTYPE` hoặc `ENTITY` bị từ chối trước khi đọc. Giới hạn tệp 20 MB (hằng số, chưa là cấu hình), tối đa 5.000 công việc một tệp.

Phiên tự động quyết, cần 368 xác nhận:
1. **Thứ tự khớp khi nhập lại**: cột "Khóa (không sửa)" của tệp Excel do phần mềm xuất → UID của Microsoft Project → mã WBS. Việc khớp giữ `taskKey`, dòng khối lượng, % tay, ngày thực tế, hạng mục, mốc hợp đồng; tệp ghi đè tên, mã, cha, thứ tự, ngày, loại, cờ găng.
2. **Việc không còn trong tệp** mặc định được giữ và đánh dấu; cha của nó vẫn là việc tóm tắt. Phụ thuộc cũ của việc được giữ cũng giữ, trừ khi tạo vòng lặp với phụ thuộc mới (khi đó gỡ, có cảnh báo). Phụ thuộc giữa các việc có trong tệp luôn thay bằng phụ thuộc của tệp.
3. **% hoàn thành trong tệp Microsoft Project** chỉ nhận cho việc lấy % bằng cách nhập tay (mốc, hoặc việc người dùng đã chọn nhập tay); việc lấy % theo khối lượng nhật ký thì bỏ qua và báo rõ — đúng mục tiêu "% thực tế không gõ tay".
4. **Baseline 0 trong tệp** được ghi thành baseline NHÁP (vẫn phải có người khác duyệt) khi bản tiến độ chưa có baseline nào; đã có thì bỏ qua, không ghi đè.
5. **Độ trễ liên kết** đổi ra ngày làm việc theo số phút một ngày ghi trong tệp (mặc định 480); lẻ thì làm tròn và cảnh báo; độ trễ theo phần trăm không đọc được, coi là 0 và cảnh báo.
6. **Excel**: ngày ghi dạng ngày/tháng/năm; có ngày bắt đầu mà để trống ngày kết thúc là mốc; cột Cấp trống thì suy từ số dấu chấm của mã WBS; "việc trước" trỏ theo số thứ tự hoặc mã WBS. Cột mã hạng mục, mã dòng BOQ được gắn khi ghi nếu mã khớp đúng một hạng mục, một dòng; dòng BOQ gắn nhiều công việc thì không tự chia khối lượng (cảnh báo, người dùng ghi tay).
7. **Gợi ý** hạng mục và dòng BOQ theo mã hoặc tên trùng chỉ hiện ở bước xem trước, không tự gắn. Việc đang gắn dòng khối lượng mà trong tệp thành việc tóm tắt hoặc mốc: dòng khối lượng bị gỡ, có cảnh báo trước.
8. Cảnh báo "ngày ngoài thời hạn hợp đồng" tính từ ngày hiệu lực hợp đồng đến ngày hiện hành của mốc hoàn thành (hàm của M11).

Chưa có: đọc tệp `.mpp` và `.xls`; cấu hình giới hạn kích thước; chọn giữ hay xóa từng việc vắng mặt (hiện chọn chung cho cả lần nhập).

## 13. Ghi chú triển khai M12-3 (28/11/2026, luồng A)
Đã làm: tình hình thực hiện của bản tiến độ (`schedule-progress.ts`, `schedule-progress-queries.ts`, `schedule-progress.controller.ts`); 10 bài kiểm thử (`tests/server/schedule-progress.test.ts`) phủ bài bắt buộc 5, 6, 7 và phần so sánh của bài 8. Chưa có màn hình (M12-4).

- **Đường dẫn**: `GET tien-do/:id/tinh-hinh?ngay=&baselineId=` — chỉ đọc, ai xem được dự án thì xem được, không có số tiền. Trả từng công việc: % thực tế, % kế hoạch, chênh lệch (phần vạn), mức chậm (`VANG`, `DO`), quá ngày, dự kiến kết thúc, ngày thực tế, ngày theo baseline và số ngày lệch, mốc hợp đồng gắn và nguy cơ trễ, khối lượng kế hoạch – đã xác nhận – không phân định được; tổng hợp toàn bản; phụ thuộc bị vi phạm theo thực tế; `soVoi` nói rõ đang so với baseline nào hay với kế hoạch hiện tại.
- **Nhắc hạn**: thêm loại `TIEN_DO` vào trung tâm nhắc hạn (và tên loại "Tiến độ" ở giao diện); chỉ tính bản tiến độ **đang dùng**.
- **Dùng lại, không viết mới**: khối lượng thực hiện lấy từ hàm "nhật ký đã xác nhận" của M2 (tách thêm `confirmedWorkLines` trong `diary-queries.ts`, hàm cũ gọi lại hàm này); ngày hiện hành của mốc lấy từ hàm của M11. Không có bảng mới, không có quy tắc pháp lý mới.

Phiên tự động quyết, cần 368 xác nhận:
1. **% kế hoạch** tính cả ngày đang xem (đến hết ngày kết thúc là 100%); mốc đến ngày mốc là 100%. Làm tròn xuống một lần ở phần vạn.
2. **% thực tế theo khối lượng** = tổng khối lượng nhật ký đã xác nhận ÷ tổng khối lượng kế hoạch của các dòng BOQ gắn với công việc (đúng công thức mục 4.2, kể cả khi các dòng khác đơn vị), tối đa 100%.
3. **Một dòng BOQ gắn nhiều công việc**: khối lượng nhật ký về công việc có hạng mục trùng với hạng mục của dòng nhật ký, hoặc là cấp trên gần nhất của nó; không có hoặc có hơn một công việc như vậy thì không tính cho việc nào và cảnh báo ở từng việc.
4. **Việc tóm tắt**: % kế hoạch và % thực tế cùng là bình quân việc con theo thời lượng kế hoạch (chưa có lựa chọn "theo giá trị BOQ" — cần quyền xem đơn giá, để M12-7 nếu 368 cần). Toàn bản tiến độ: bình quân các việc gốc theo thời lượng.
5. **So với baseline**: mặc định baseline đã duyệt mới nhất; việc không có trong baseline thì so theo ngày kế hoạch hiện tại của chính nó, có đánh dấu. Mức chậm và "quá ngày" tính theo ngày của baseline đang so.
6. **Dự kiến kết thúc** = ngày xem + (thời lượng kế hoạch × phần chưa làm), theo ngày làm việc, làm tròn lên; chỉ có khi 0% < thực tế < 100%. **Nguy cơ trễ mốc**: ngày muộn hơn giữa kế hoạch và dự kiến sau ngày hiện hành của mốc, việc chưa xong, mốc chưa đạt.
7. **% nhập tay** có hiệu lực từ ngày ghi (xem tại ngày trước đó thì chưa tính). Ngày bắt đầu, kết thúc thực tế chưa ghi tay thì tự lấy ngày nhật ký đầu tiên và ngày lũy kế đạt đủ khối lượng kế hoạch.
8. **Mục nhắc `TIEN_DO`**: mỗi công việc chậm một mục, hạn là ngày kết thúc kế hoạch (theo baseline đang so); khóa gồm mức chậm (vàng, đỏ, quá ngày) nên chỉ nhắc lại khi mức đổi; việc chậm còn xa hạn hơn mốc nhắc lớn nhất vẫn nhắc, theo nấc 30 ngày. Nguy cơ trễ mốc hợp đồng là một mục riêng, hạn là ngày hiện hành của mốc. Việc tóm tắt không nhắc riêng.
9. Đổi ngưỡng chậm (10, 20 điểm %) ở cấu hình `tienDo` thì mức đổi theo (kiểm ở bài hàm thuần; bài qua API dùng ngưỡng mặc định để không đụng cấu hình chung khi các bài chạy song song).

Chưa có: lưu kết quả theo ngày để vẽ xu hướng; trang nguồn khi bấm dòng nhắc `TIEN_DO` (M12-4); lựa chọn bình quân theo giá trị BOQ.

## 14. Ghi chú triển khai M12-4 (28/11/2026, luồng A)
Đã làm: màn hình Tiến độ (mục 6.1–6.3) — `app/web/src/pages/SchedulePage.tsx`, `ScheduleGantt.tsx`, `ScheduleTask.tsx`, `ScheduleImportPage.tsx`, hàm thuần ở `app/web/src/schedule/model.ts`; 26 bài kiểm thử giao diện (`tests/web/schedule.test.tsx`) phủ phần giao diện của bài bắt buộc 2, 3, 5, 6, 7, 8, 12. Mười một ảnh chụp `tien-do-*` trong `docs/anh-giao-dien`; kiểm tra tràn ngang 199 lượt trang ở 1280px và 390px (chạy bằng Chromium thật tại máy làm việc: không trang nào tràn).

- **Đường dẫn giao diện**: `#/du-an/<dự án>/tien-do[/<bản tiến độ>]` (cây và Gantt), `…/tien-do/<bản tiến độ>/viec/<công việc>` (chi tiết công việc), `#/du-an/<dự án>/tien-do/viec/<công việc>` (từ dòng nhắc hạn loại `TIEN_DO` — trang tự dò bản tiến độ, bản đang dùng trước), `#/tien-do/<bản tiến độ>/nhap-tep` (nhập tệp).
- **Menu**: mục "Tiến độ" ở nhóm Thi công, ngay sau Nghiệm thu; ai xem được dự án thì thấy; tài khoản ngoài chưa thấy (M12-12). Trên điện thoại mở từ nút "Thêm".
- **Máy chủ**: `GET tien-do/:id/tinh-hinh` trả thêm `tyLePhanVan` cho từng dòng khối lượng (cùng hàm với % của công việc) để màn hình không tự tính. Không có bảng mới, không có quy tắc pháp lý mới.
- **Thêm vào tập lệnh chụp ảnh**: biến `CHI_CHUP=<biểu thức chính quy>` để chỉ chụp các ảnh có tên khớp khi đang làm một màn hình.

Phiên tự động quyết, cần 368 xác nhận:
1. **Chi tiết công việc là một trang** (không phải hộp thoại) để bảng dòng khối lượng đủ chỗ trên điện thoại; M12-9 thêm các thẻ khác vào chính trang này.
2. **Bảng cây**: cột % kế hoạch, % thực tế, chênh lệch đứng trước cột ngày để không phải cuộn ngang mới thấy; dòng chậm tô vàng, chậm nhiều hoặc quá ngày tô đỏ theo đúng mức máy chủ trả.
3. **Gantt**: ba tỷ lệ Ngày (22 điểm ảnh một ngày), Tuần (7), Tháng (2,4), mặc định Tuần; mở ra tự cuộn tới ngày đang xem. Thanh kế hoạch viền xanh, phần đã làm tô đậm (xong 100% tô xanh lá), thanh baseline xám mảnh bên dưới, mốc hình thoi màu cam, việc găng viền đậm, việc chậm đổi màu vàng hoặc đỏ. Việc tóm tắt vẽ thanh mảnh và không vẽ baseline riêng. Chưa vẽ mũi tên phụ thuộc (phụ thuộc xem ở chi tiết công việc).
4. **Điện thoại** (dưới 900px, cùng ngưỡng với khung bố cục): chỉ có danh sách cây, mỗi việc một thanh % và một dòng "thực tế · kế hoạch · chênh"; không vẽ Gantt, không có bảng rộng.
5. **Xem tại ngày** và **so với baseline** là hai ô chọn ở đầu trang; đổi là hỏi lại máy chủ. Câu "Đang so với …" luôn hiện ngay dưới ô số liệu.
6. **Baseline**: người chụp nhìn thấy dòng "Bạn là người chụp nên không tự duyệt" thay cho nút Duyệt. Ô "căn cứ" chỉ liệt kê thay đổi gia hạn đã được chấp thuận. Chưa có nút sửa, xóa baseline nháp trên màn hình.
7. **Nhập tệp**: bản xem trước hiện tối đa 300 dòng đầu (khi ghi vẫn ghi cả tệp); ô "xóa các công việc không còn trong tệp" mặc định không đánh dấu; còn lỗi chặn thì nút ghi bị khóa.
8. **Đổi cách lấy % thực tế** (theo khối lượng ↔ nhập tay) làm được ở chi tiết công việc; ghi % tay chỉ hiện khi việc đang là nhập tay.

Chưa có (đã thêm việc M12-4b vào hàng đợi): thêm, sửa, xóa công việc và phụ thuộc bằng tay trên màn hình; gắn hạng mục, dòng BOQ, mốc hợp đồng trên màn hình (hiện gắn dòng BOQ, hạng mục qua tệp Excel hoặc API); ngày nghỉ riêng của dự án; sửa tên, lưu trữ, xóa bản tiến độ; sửa, xóa baseline nháp. Màn hình cấu hình lịch làm việc và ngưỡng chậm của quản trị thuộc mục 6.5 (M12-7).

## 15. Ghi chú triển khai M12-4b (28/11/2026, luồng A)
Đã làm: sửa tay bản tiến độ trên màn hình (`app/web/src/pages/ScheduleEdit.tsx`, hàm thuần thêm vào `schedule/model.ts`); 15 bài kiểm thử giao diện (`tests/web/schedule-edit.test.tsx`). Chỉ là biểu mẫu trên API đã có từ M12-1; máy chủ không đổi. Sáu ảnh chụp mới (`tien-do-them-cong-viec-*`, `tien-do-sua-phu-thuoc-khoi-luong-*`, `tien-do-ngay-nghi-quan-ly-*`); kiểm tra tràn ngang 205 lượt trang, không trang nào tràn.

- **Công việc**: nút "Thêm công việc" ở đầu trang tiến độ; ở chi tiết công việc có "Sửa công việc", "Thêm việc con", "Xóa công việc" (hỏi lại trước khi xóa). Hộp thoại gồm tên, mã WBS, việc cha, loại (công việc, mốc), ngày kế hoạch, hạng mục của dự án, mốc hợp đồng (chỉ khi bản tiến độ gắn hợp đồng), ngày thực tế, cờ găng.
- **Phụ thuộc**: khối "Sửa phụ thuộc" trong thẻ Phụ thuộc — thêm việc trước (kiểu, độ trễ), sửa kiểu và độ trễ, gỡ. Vòng lặp, phụ thuộc trùng do máy chủ báo, hiện nguyên văn.
- **Dòng khối lượng**: khối "Sửa dòng khối lượng gắn" — chọn dòng BOQ của hợp đồng (chỉ mã, nội dung, đơn vị, khối lượng; không có đơn giá), ghi khối lượng kế hoạch; bỏ trống thì máy chủ lấy khối lượng hợp đồng.
- **Ngày nghỉ của dự án**, **quản lý bản tiến độ** (đổi tên, lưu trữ, xóa bản nháp), **baseline nháp** (sửa tên – lý do – căn cứ, xóa): ở cuối trang tiến độ và trong bảng baseline.

Phiên tự động quyết, cần 368 xác nhận:
1. **Việc cha chọn được** không gồm mốc, việc đang gắn dòng khối lượng, chính nó và các việc bên dưới nó (đúng điều kiện máy chủ kiểm). Việc tóm tắt không sửa ngày, không đổi loại, không có nút xóa (phải xóa việc con trước).
2. **Thêm phụ thuộc theo chiều "việc trước của việc đang xem"**; muốn thêm việc sau thì mở việc sau rồi thêm việc trước.
3. **Ngày nghỉ**: sửa trên một danh sách nháp, bấm "Lưu ngày nghỉ riêng của dự án" mới ghi; danh sách riêng thay hẳn danh sách chung (quyết định 4 của mục 11). Chỉ người có `TIEN_DO_DUYET` sửa; ai xem được dự án thì xem được.
4. **Xóa bản tiến độ** chỉ hiện với bản nháp; bản đang dùng thì lưu trữ.

Chưa có: kéo thả thanh trên Gantt và sắp cột (M12-11); đổi thứ tự công việc bằng kéo thả (hiện việc mới xếp cuối trong việc cha); ghi ngày nghỉ nhiều ngày một lần.


## 16. Ghi chú triển khai M12-5 (28/11/2026, luồng A)
Đã làm: khoản mục chi phí, cấu hình `chiPhi`, dự toán nội bộ có phiên bản và duyệt, khởi tạo từ BOQ, nhập Excel, sổ chi phí ghi tay và đảo (`app/server/src/cost/`); 19 bài kiểm thử (`tests/server/cost.test.ts`) phủ phần quyền của bài bắt buộc số 12 và phần chọn phiên bản dự toán của bài 11. Chỉ có API, chưa có màn hình (M12-7). Sổ tự gom từ kho, thầu phụ, hóa đơn nhà cung cấp và báo cáo dự toán – thực tế là việc M12-6.

- **Bảng**: `CostCode` (cây khoản mục dùng chung toàn công ty, không có `projectId`), `CostBudget`, `CostBudgetLine`, `CostEntry`. Migration nạp sẵn bộ khoản mục mặc định VL, NC, MTC, TP, CPC, TC, K. `CostEntry` có trigger ở cơ sở dữ liệu chặn sửa, xóa (sổ chỉ thêm).
- **Đường dẫn**: `GET/POST khoan-muc-chi-phi`, `PUT/DELETE khoan-muc-chi-phi/:id`, `GET/PUT cau-hinh-chi-phi`; `GET/POST du-an/:id/chi-phi/du-toan` (`?ngay=` để biết phiên bản áp dụng tại ngày đó), `GET/PUT du-toan-chi-phi/:id`, `PUT du-toan-chi-phi/:id/dong`, `POST du-toan-chi-phi/:id/khoi-tao-tu-boq`, `…/nhap-excel` (`?ghi=1`, `?them=1`), `…/trinh-duyet`, `…/duyet`, `…/tra-lai`, `…/huy`; `GET/POST du-an/:id/chi-phi/so` (lọc `tuNgay`, `denNgay`, `nguon`, `khoanMucId`, `hangMucId`, `chung=1`), `POST but-toan-chi-phi/:id/dao`, `POST du-an/:id/chi-phi/so/nhap-excel` (`?ghi=1`); `GET tep-mau-du-toan-chi-phi`, `GET tep-mau-so-chi-phi`.
- **Quyền**: thêm `CHI_PHI_XEM` (giám đốc dự án, ban giám đốc, kế toán, kế toán trưởng), `CHI_PHI_DU_TOAN_SUA` (phòng hợp đồng, giám đốc dự án), `CHI_PHI_DU_TOAN_DUYET` (giám đốc dự án, ban giám đốc), `CHI_PHI_GHI` (kế toán, kế toán trưởng) — đúng bảng mục 5. Khoản mục và cấu hình: `CHI_PHI_CAU_HINH` toàn công ty (quản trị). Tài khoản ngoài không được mở đường dẫn nào.
- **Nhật ký truy cập**: xem danh sách dự toán và sổ chi phí của dự án được ghi vào nhật ký truy cập (nhóm đơn giá, giá trị).
- Không có quy tắc pháp lý nào; không dựng cấu trúc dự toán của nhà nước (PL-51 vẫn là đề xuất `CHUA-DOI-CHIEU`). Tệp Excel theo bố cục riêng của phần mềm, không phải biểu mẫu nhà nước.

Phiên tự động quyết, cần 368 xác nhận:
1. **Ai thấy số tiền** (mục 4.8): dự toán — người có `CHI_PHI_XEM`, và người lập, người duyệt dự toán (không thấy số thì không lập, không duyệt được); sổ chi phí — người có `CHI_PHI_XEM`, và người ghi sổ. Hệ quả: phòng hợp đồng thấy dự toán nhưng **không** thấy số của sổ chi phí thực tế. Người khác xem được dự án (chỉ huy trưởng, kỹ thuật, thủ kho…) vẫn thấy danh sách phiên bản, khoản mục, mô tả bút toán nhưng mọi số tiền là `null`. Bút toán nguồn thầu phụ còn cần quyền xem đơn giá giao thầu; tổng có lẫn dòng bị che thì không trả tổng.
2. **Số phiên bản** tăng dần theo thứ tự lập, bản đã hủy vẫn giữ số (có thể có 0, 1 hủy, 2). **Lý do bắt buộc** khi dự án đã có một phiên bản được duyệt (tức là bản điều chỉnh), không tính theo số phiên bản. Bản điều chỉnh mặc định chép sẵn dòng của bản đã duyệt mới nhất. Mỗi dự án chỉ một bản đang soạn (nháp hoặc chờ duyệt).
3. **Duyệt**: người lập không tự duyệt; giám đốc dự án lập thì ban giám đốc (hoặc giám đốc dự án khác) duyệt. Ngày hiệu lực của bản được duyệt không được trước ngày hiệu lực của bản đã duyệt gần nhất. Bản đã duyệt không sửa, không hủy. Có bước "trả lại" (kèm lý do) và "hủy" (kèm lý do) cho bản chưa duyệt. Hạn mức duyệt theo số tiền chờ M14.
4. **Căn cứ điều chỉnh** (tùy chọn): một thay đổi hợp đồng M11 của dự án, loại nào cũng được, miễn không còn là nháp và chưa hủy.
5. **Dòng dự toán**: số tiền không âm; một ô hạng mục × khoản mục có thể có nhiều dòng (cộng lại); chọn được cả khoản mục cha lẫn con, miễn đang dùng. Có khối lượng và đơn giá nội bộ thì số tiền = khối lượng × đơn giá, làm tròn nửa lên đến 1 đồng; gửi kèm số tiền khác số đó thì báo lỗi.
6. **Khởi tạo từ BOQ**: chỉ từ hợp đồng **nhận thầu**, lấy phiên bản đang hiệu lực hôm nay; mỗi dòng BOQ có thành tiền thành một dòng (số tiền = thành tiền × tỷ lệ, làm tròn nửa lên đến 1 đồng **từng dòng**; tỷ lệ 0,01% – 100%), ghi khối lượng BOQ, không ghi đơn giá nội bộ; một khoản mục cho cả lần khởi tạo (muốn tách vật liệu, nhân công, máy thì khởi tạo nhiều lần với tỷ lệ riêng, chế độ "thêm").
7. **Sổ ghi tay**: số tiền phải lớn hơn 0, ngày không sau hôm nay, bắt buộc chứng từ tham chiếu và mô tả. Đảo: một bút toán âm đúng bằng bút toán gốc, cùng khoản mục, hạng mục, chứng từ; ngày đảo từ ngày bút toán gốc đến hôm nay; mỗi bút toán đảo một lần, bút toán đảo không đảo tiếp; bút toán tự gom không đảo tay.
8. **Excel**: số tiền trong ô phải là số nguyên đồng (ô có phần lẻ bị báo lỗi, không tự làm tròn); mã hạng mục trùng ở nhiều nhánh của cây thì báo lỗi; mã khoản mục, hạng mục không phân biệt chữ hoa thường. Nhập dự toán mặc định **thay toàn bộ** dòng của bản nháp.
9. **Khoản mục**: mã viết hoa, không dấu, không đổi sau khi lập; khoản mục đã dùng thì chỉ ngừng dùng, không xóa; khoản mục đang là mặc định của một nguồn trong cấu hình thì không ngừng dùng, không xóa được.

Chưa có: xuất Excel dự toán và sổ (cùng báo cáo, M12-6/M12-7); giới hạn kích thước tệp là hằng số 20 MB, tối đa 5.000 dòng một lần; ánh xạ nhóm vật tư → khoản mục (M12-6); sửa một dòng dự toán riêng lẻ (hiện ghi lại cả bảng dòng).

## 17. Ghi chú triển khai M12-6 (28/11/2026, luồng A)
Đã làm: sổ chi phí tự gom từ kho xuất, kỳ thầu phụ chốt, hóa đơn nhà cung cấp hàng giao thẳng (`app/server/src/cost/cost-posting.ts`), cờ giao thẳng ở dòng đơn mua, dựng lại sổ, báo cáo dự toán – cam kết – thực tế – đã trả, xuất Excel báo cáo, mục nhắc loại `CHI_PHI` (`cost-report-calc.ts`, `cost-report-queries.ts`, `cost-report.controller.ts`); 8 bài kiểm thử (`tests/server/cost-ledger.test.ts`) phủ bài bắt buộc số 9, 10, 11 và phần quyền báo cáo của bài 12. Chỉ có API; màn hình chi phí là việc M12-7.

- **Bảng**: thêm cột `PurchaseOrderLine.directDelivery` (mặc định `false` = nhập kho, không đổi hành vi của M9). Cấu hình `chiPhi` thêm `khoanMucTheoNhomVatTu` (nhóm vật tư → mã khoản mục, mặc định trống).
- **Đường dẫn**: `GET du-an/:id/chi-phi/bao-cao?ngay=`, `GET du-an/:id/chi-phi/bao-cao/xuat-excel?ngay=` (cả hai ghi nhật ký truy cập nhóm đơn giá, giá trị), `POST du-an/:id/chi-phi/so/dung-lai` (`?ghi=1` để ghi bù). Đơn mua nhận `giaoThang` ở từng dòng và trả `giaoThang` khi xem. Bút toán tự gom xem ở `GET du-an/:id/chi-phi/so` như cũ (lọc `nguon`).
- **Ghi sổ đồng bộ** trong cùng giao dịch với: ghi sổ phiếu xuất, phiếu hoàn (M9-1); chốt, hủy chốt kỳ thanh toán hợp đồng giao thầu (M4-2); duyệt trả, hủy hóa đơn nhà cung cấp (M9-4). Không đổi luật nào của M4, M9.

Phiên tự động quyết, cần 368 xác nhận:
1. **Một cách ghi cho mọi nguồn**: với mỗi chứng từ gốc, máy tính bút toán lẽ ra phải có theo trạng thái hiện tại, so với số ròng trên sổ theo khóa (dòng gốc, hạng mục, khoản mục) rồi chỉ ghi thêm phần chênh. Hủy chốt kỳ, hủy hóa đơn đã duyệt → bút toán đảo **ngày hôm nay** (không sửa lùi số các ngày đã qua); bút toán ghi mới mang ngày chứng từ (ngày phiếu, ngày cuối kỳ, ngày hóa đơn). Dòng đã ghi giữ khoản mục lúc ghi, đổi cấu hình chỉ áp cho dòng mới.
2. **Kho**: chỉ phiếu xuất và phiếu hoàn của kho công trình; điều chuyển, kiểm kê, điều chỉnh không phải chi phí dự án. Xuất cho tổ đội (có hoặc không gắn hạng mục) vẫn ghi; cấp hộ thầu phụ và phiếu hoàn của nó không ghi.
3. **Thầu phụ**: giá trị theo dòng kỳ là thành tiền kỳ này (trước thuế, trước thu hồi tạm ứng, giữ lại, khấu trừ cấp hộ); phát sinh, điều chỉnh giá lấy đúng số của tổng hợp kỳ M4 (gồm phần theo thay đổi M11) ghi dòng chung. Ghi khi chốt kỳ (mục 9 điểm 7 vẫn chờ 368).
4. **Hàng giao thẳng**: dòng giao thẳng không nhập kho được; hóa đơn của dòng này đối chiếu với biên bản giao nhận đã xác nhận thay phiếu nhập (việc M12-6b, mục 18).
5. **Cam kết** tính tại ngày xem: đơn mua đã duyệt (chưa đóng) có ngày ≤ ngày xem — dòng nhập kho = số chưa nhập × đơn giá (làm tròn nửa lên theo dòng), dòng giao thẳng = thành tiền − hóa đơn đã duyệt trả; hợp đồng giao thầu = giá trị phiên bản hiệu lực − lũy kế các kỳ đã chốt (thực hiện + phát sinh + điều chỉnh giá), chia theo dòng BOQ để có hạng mục, phần chênh ghi dòng chung (có thể âm khi phát sinh đã chốt vượt phần dư của các dòng).
6. **Đã trả** = phần chi phí × min(đã chi, phải trả) ÷ phải trả, làm tròn xuống, chia về các ô của chứng từ theo tỷ trọng (phần lẻ vào ô lớn nhất). Phải trả: tổng hóa đơn sau thuế (nhà cung cấp); giá trị được chấp nhận của kỳ, không có thì giá trị đề nghị (thầu phụ). Đã chi thầu phụ: phân bổ chi M5 vào kỳ hoặc hóa đơn của kỳ. Ghi tay: đã trả = thực tế. Kho xuất không tính đã trả.
7. **Báo cáo**: số tiền chỉ trả cho người có `CHI_PHI_XEM` (người có `CHI_PHI_GHI` hay `CHI_PHI_DU_TOAN_SUA` mà không có `CHI_PHI_XEM` cũng nhận `null`); số có lẫn phần thầu phụ cần thêm `XEM_DON_GIA_GIAO_THAU`, không thì `null` cả số suy ra và mức cảnh báo. Ô ngoài dự toán không có mức cảnh báo. Mức đỏ khi % thực hiện ≥ ngưỡng vượt **hoặc** dự báo cuối > dự toán.
8. **Nhắc `CHI_PHI`**: mỗi ô hạng mục × khoản mục đang vàng hoặc đỏ một mục cho người có `CHI_PHI_XEM`, chỉ ở dự án có dự toán đã duyệt; đỏ xếp như "quá hạn", vàng như mốc 0 ngày; khóa gồm cả mức nên chỉ nhắc lại khi mức đổi. Bấm sang `du-an/<mã>/chi-phi` (trang làm ở M12-7).
9. **Dựng lại sổ**: xem kết quả cần `CHI_PHI_XEM`; ghi bù cần `CHI_PHI_GHI` (vẫn chỉ thêm bút toán, có nhật ký). Dùng để kiểm, và để ghi bù chứng từ đã ghi sổ trước khi có M12-6.

Chưa có: so tiến độ – chi phí theo hạng mục (mục 4.6 dòng cuối — để M12-7 hiện cạnh báo cáo); màn hình (M12-7).

## 18. Ghi chú triển khai M12-6b (28/11/2026, luồng A)
Đã làm: biên bản giao nhận hàng giao thẳng công trình (`app/server/src/purchasing/delivery-notes.controller.ts`, bảng `DeliveryNote`, `DeliveryNoteLine`); 2 bài kiểm thử (`tests/server/delivery-notes.test.ts`), bài sổ chi phí của M12-6 dùng biên bản thật. Chỉ có API; màn hình gộp vào màn hình đơn mua, hóa đơn khi làm M12-7 hoặc việc màn hình vật tư sau.

- **Đường dẫn**: `GET du-an/:id/bien-ban-giao-nhan` (`?donMuaId=`, `?trangThai=`), `GET bien-ban-giao-nhan/:id`, `POST du-an/:id/bien-ban-giao-nhan`, `POST bien-ban-giao-nhan/:id/xac-nhan`, `POST bien-ban-giao-nhan/:id/huy` (lý do), `DELETE bien-ban-giao-nhan/:id` (nháp). Xem đơn mua trả thêm `bienBanGiaoNhan`.
- **Số đã nhận** của một dòng đơn mua (`receivedByOrderLine`) = phiếu nhập kho đã ghi sổ + biên bản giao nhận ĐÃ XÁC NHẬN — một dòng chỉ là nhập kho hoặc giao thẳng nên không cộng trùng. Đối chiếu ba chiều, tiến độ đơn mua, số còn nhận dùng chung số này; câu báo lệch của dòng giao thẳng nói "số đã giao nhận tại công trình".

Phiên tự động quyết, cần 368 xác nhận:
1. **Ai lập, ai xác nhận**: thủ kho (quyền `KHO_NHAP_XUAT`) lập; người khác người lập có quyền đề xuất vật tư (chỉ huy trưởng) hoặc nhập xuất kho xác nhận. Biên bản không có đơn giá.
2. Lũy kế đã giao không vượt số đặt cộng dung sai nhận vượt (cùng cấu hình với phiếu nhập M9-3), kiểm lúc xác nhận sau khi khóa đơn mua.
3. **Hủy** biên bản đã xác nhận (có lý do) bị chặn nếu lũy kế hóa đơn chờ duyệt, đã duyệt của dòng vượt số đã giao còn lại cộng dung sai hóa đơn — hủy hóa đơn trước. Không sửa biên bản: sai thì hủy, lập lại; nháp thì xóa.
4. **Cam kết** của dòng giao thẳng vẫn tính theo hóa đơn (thành tiền dòng − hóa đơn đã duyệt trả), vì chi phí thực tế của hàng giao thẳng ghi khi hóa đơn được duyệt trả (mục 17 điểm 5).

## 19. Ghi chú triển khai M12-7 — phần lõi (28/11/2026, luồng A)
Đã làm: màn hình **Chi phí** (`app/web/src/pages/CostPage.tsx`, `app/web/src/cost/model.ts`), mục menu "Chi phí" ở nhóm Hợp đồng và tiền (chỉ hiện với `CHI_PHI_XEM`, trên điện thoại mở từ nút "Thêm"), đường dẫn `du-an/<mã>/chi-phi[/du-toan-thuc-te|so|du-toan]`; dòng nhắc loại Chi phí bấm sang thẻ đầu. 6 bài kiểm thử giao diện (`tests/web/cost.test.tsx`).

- **Dự toán – thực tế**: chọn ngày xem; ô số liệu dự toán, thực tế (kèm %), cam kết, dự báo cuối; bảng ô hạng mục × khoản mục (đỏ: vượt, vàng: sắp vượt, nhãn "Ngoài dự toán"); nút "Bút toán" mở danh sách bút toán gốc của ô đến ngày xem; nút "Xuất Excel" (chỉ hiện khi được xem số tiền). Người không được xem số tiền thấy thông báo và chữ "không được xem".
- **Sổ chi phí**: lọc nguồn, khoản mục, từ ngày, đến ngày; "Ghi tay" (ngày, khoản mục, hạng mục, số tiền nguyên đồng, chứng từ, mô tả); "Đảo" chỉ hiện ở bút toán ghi tay chưa đảo.
- **Dự toán**: danh sách phiên bản (đang áp dụng, trạng thái, hiệu lực, lý do, tổng), trình duyệt, duyệt, trả lại có lý do; nút duyệt ẩn với chính người lập (máy chủ vẫn chặn).

Còn lại chuyển sang việc M12-7b: lập, sửa dòng, nhập Excel, khởi tạo từ BOQ dự toán trên màn hình; bấm bút toán ra chứng từ gốc ở M4, M9; màn hình cấu hình chi phí (khoản mục, ánh xạ nguồn và nhóm vật tư, ngưỡng) và lịch làm việc; dựng lại sổ trên màn hình; % tiến độ và % chi phí ở tổng quan lãnh đạo; so tiến độ – chi phí theo hạng mục; dữ liệu giả lập (tệp XML tiến độ mẫu tự soạn, dự toán, chi phí).

## 20. Ghi chú triển khai M12-7b (28/11/2026, luồng A)
Đã làm: thẻ **Dự toán** đầy đủ (`app/web/src/pages/CostBudget.tsx`), bút toán ra chứng từ gốc và nút **Dựng lại sổ** ở thẻ Sổ chi phí (`CostPage.tsx`), hàm thuần ở `app/web/src/cost/model.ts`; 11 bài kiểm thử giao diện mới (`tests/web/cost.test.tsx`), có phần giao diện của bài bắt buộc số 10. Không đổi máy chủ.

- **Dự toán**: nút "Lập dự toán" (dự án đã có bản duyệt thì là "Lập phiên bản điều chỉnh", bắt buộc lý do, mặc định chép dòng của bản đã duyệt mới nhất); nút bị khóa khi đang có bản nháp hoặc chờ duyệt. Nút "Mở" ở mỗi phiên bản ra hộp chi tiết: trạng thái, lý do, căn cứ, bảng dòng. Bản **nháp** và người có `CHI_PHI_DU_TOAN_SUA` thì có: "Sửa dòng" (bảng ô nhập, thêm, xóa dòng, "Lưu dòng" ghi lại cả bảng), "Nhập Excel" (chọn tệp → "Đọc thử" xem số dòng, tổng, lỗi theo dòng → "Ghi vào dự toán" chỉ bật khi không lỗi; tùy chọn thêm vào thay vì thay toàn bộ), "Khởi tạo từ BOQ" (chỉ liệt kê hợp đồng nhận thầu; tỷ lệ % nhập "70" hoặc "70,5"; chọn thay hay thêm khi đã có dòng), "Hủy phiên bản" (lý do). Nút "Tệp mẫu Excel".
- **Chứng từ gốc**: cột Chứng từ của bút toán tự gom là liên kết — kho xuất → trang phiếu kho, thầu phụ → trang kỳ thanh toán, hóa đơn giao thẳng → hóa đơn ở thẻ Đối chiếu ba chiều. Bút toán ghi tay chỉ có chứng từ tham chiếu (chữ).
- **Dựng lại sổ**: so sổ tự gom với chứng từ nguồn, báo khớp hoặc bảng chênh lệch (có liên kết chứng từ), khoản mục thiếu trong cấu hình; người có `CHI_PHI_GHI` bấm "Ghi bù" (hỏi lại trước khi ghi).
- Sửa lỗi cũ: danh sách hạng mục ở hộp "Ghi tay" đọc sai dạng cây của máy chủ (chỉ hiện cấp đầu, mất mã và tên) — nay hiện đủ cây.

Phiên tự động quyết, cần 368 xác nhận:
1. **Sửa số tiền của dòng có khối lượng và đơn giá nội bộ**: màn hình giữ khối lượng và dòng BOQ, bỏ đơn giá nội bộ (để số tiền mới không bị máy chủ báo lệch khối lượng × đơn giá). Muốn giữ đơn giá thì sửa qua Excel/API.
2. Màn hình không sửa riêng ngày hiệu lực, lý do của bản nháp (API có); lập nhầm thì hủy, lập lại.

Còn lại chuyển sang việc M12-7c: màn hình cấu hình chi phí và lịch làm việc; % tiến độ và % chi phí ở tổng quan lãnh đạo; so tiến độ – chi phí theo hạng mục; dữ liệu giả lập.

## 21. Ghi chú triển khai M12-7c (28/11/2026, luồng A)
Đã làm: thẻ **Chi phí, lịch** ở trang Quản trị (`app/web/src/pages/AdminCostConfig.tsx`, hàm thuần `app/web/src/cost/config.ts`), chỉ hiện với người có `CHI_PHI_CAU_HINH` **toàn công ty** (quản trị); 7 bài kiểm thử giao diện (`tests/web/cost-config.test.tsx`). Dùng các đường dẫn máy chủ đã có (M12-1, M12-5, M12-6), không đổi máy chủ.

- **Khoản mục chi phí**: bảng cây (mã thụt theo cấp, tên, trạng thái); thêm (mã, tên, khoản mục cha), sửa tên và cha (mã khóa, không đổi), ngừng dùng / dùng lại, xóa (hỏi lại; máy chủ chặn khoản mục đã dùng hoặc đang nằm trong cấu hình, lời báo hiện ngay cạnh nút).
- **Cấu hình chi phí**: khoản mục mặc định cho kho xuất, thầu phụ, hóa đơn hàng giao thẳng (chỉ chọn khoản mục đang dùng); ánh xạ nhóm vật tư → khoản mục (thêm, bỏ dòng; dòng trống bỏ qua; nhóm trùng là lỗi); ngưỡng sắp vượt và vượt nhập theo % (tối đa hai chữ số lẻ, gửi phần vạn).
- **Lịch làm việc**: ô chọn từng ngày trong tuần, ngày nghỉ chung nhập mỗi dòng một ngày (dd/mm/yyyy hoặc yyyy-mm-dd; ngày không có thật là lỗi; bỏ trùng, xếp tăng), ngưỡng chậm vàng – đỏ (điểm %). Ngày nghỉ riêng của một dự án vẫn đặt theo dự án (API M12-1, quyền `TIEN_DO_DUYET`) — màn hình riêng cho phần này chưa làm.

Phiên tự động quyết, cần 368 xác nhận: đặt màn hình cấu hình ở trang Quản trị (thẻ mới) thay vì trong trang Chi phí của từng dự án, vì khoản mục, ánh xạ, ngưỡng và lịch là cấu hình toàn công ty.

Còn lại chuyển sang việc M12-7d: % tiến độ và % chi phí ở tổng quan lãnh đạo; so tiến độ – chi phí theo hạng mục; dữ liệu giả lập.

## 22. Ghi chú triển khai M12-7d (28/11/2026, luồng A)
Đã làm: so tiến độ – chi phí (`app/server/src/cost/progress-cost.ts`, đường dẫn `GET du-an/:id/chi-phi/so-tien-do?ngay=` ở `cost-report.controller.ts`), thêm % tiến độ và % chi phí vào `GET tong-quan` (`overview.controller.ts`); màn hình: mục "So tiến độ – chi phí theo hạng mục" dưới báo cáo ở thẻ Dự toán – thực tế (`CostPage.tsx`), bảng "Tiến độ và chi phí theo từng dự án" ở Tổng quan (`OverviewPage.tsx`). 4 bài kiểm thử máy chủ (`tests/server/progress-cost.test.ts`, có phần so sánh của bài bắt buộc 12), 2 bài giao diện (`tests/web/cost.test.tsx`, `tests/web/overview.test.tsx`).

- **Không công thức mới**: % tiến độ lấy đúng từ tình hình thực hiện của M12-3 (`scheduleProgress`), % chi phí lấy đúng từ báo cáo M12-6 (`loadCostReport`). Theo hạng mục: % các công việc (không tính việc tóm tắt) gắn vào hạng mục đó **hoặc hạng mục con**, bình quân theo thời lượng bằng đúng hàm bình quân của M12-3. Hạng mục hiện khi có chi phí (dự toán, cam kết, thực tế) hoặc có công việc tiến độ, xếp theo cây.
- **Tổng quan**: mỗi dự án thêm `tienDoThucTePhanVan`, `tienDoKeHoachPhanVan`, `tienDoChenhLechPhanVan`, `tienDoSoViecCham` (null khi chưa có bản tiến độ đang dùng) và `chiPhiThucHienPhanVan`, `chiPhiMuc` (null khi không có `CHI_PHI_XEM` hoặc chưa có dự toán đã duyệt áp dụng tại ngày xem; phần thầu phụ theo quyền đơn giá giao thầu như báo cáo). Không cộng thành số toàn công ty.
- **Quyền**: % tiến độ không có tiền nên ai xem được dự án thì thấy; % chi phí theo đúng luật che của báo cáo chi phí.

Phiên tự động quyết, cần 368 xác nhận:
1. Dự án có nhiều bản tiến độ đang dùng (ví dụ theo từng hợp đồng) thì tổng quan và so sánh lấy **bản lập sớm nhất**. Nếu 368 cần gộp nhiều bản thì làm việc riêng.
2. Chỉ hiện, không kết luận (không có chỉ số kiểu "hiệu suất chi phí"); tô màu chỉ theo mức cảnh báo chi phí đã có.
3. Mỗi lần mở Tổng quan tính lại tiến độ và chi phí của từng dự án; với nhiều dự án có thể chậm — khi cần sẽ thêm bộ nhớ đệm.

Còn lại chuyển sang việc M12-7e: dữ liệu giả lập tiến độ, dự toán, chi phí trong bộ toàn chuỗi.


## 23. Ghi chú triển khai M12-7e (28/11/2026, luồng A)
Đã làm: phần tiến độ – chi phí của bộ dữ liệu giả lập toàn chuỗi — khóa `tienDoChiPhi` trong `data/gia-lap/chuoi-toan-trinh.json`, bộ nạp `app/server/src/seed/fake-schedule-cost-loader.ts` (gọi ở cuối `loadChainData`, và ở `seed/cli.ts` để máy đã nạp bộ toàn chuỗi từ trước nạp thêm được), cập nhật `data/gia-lap/README.md`. 3 bài kiểm thử mới/mở rộng trong `tests/server/chain-acceptance.test.ts` (một bài kiểm dữ liệu không cần cơ sở dữ liệu, hai bài trên PostgreSQL). Không đổi máy chủ, không đổi màn hình.

- Mọi bước đi qua API bằng đúng vai trò: chỉ huy trưởng lập tiến độ và chụp baseline, giám đốc dự án duyệt baseline, đặt bản đang dùng, duyệt dự toán; phòng hợp đồng lập và trình dự toán; kế toán ghi tay sổ chi phí. Bút toán kho xuất đã tự ghi khi thủ kho ghi sổ phiếu xuất (M12-6), không ghi lại.
- Không bật quy tắc pháp lý nào, không đổi trạng thái đối chiếu.

Phiên tự động quyết, cần 368 xác nhận:
1. **Lập tay thay vì nhập tệp XML mẫu**: tệp `tien-do-mau-msp.xml` (M12-2) là của tháng 11/2026 cho mố M1 và trụ T1, không khớp nhật ký giả lập tháng 9; lập tay theo đúng ba công việc của nhật ký thì % thực tế có số ngay. Tệp XML vẫn dùng để thử chức năng nhập.
2. **Dự toán thầu phụ đặt ở dòng chung** (11 tỷ) vì cam kết của hai hợp đồng giao thầu bộ M1 hiện ghi ở dòng chung khoản mục thầu phụ; đặt theo hạng mục thì báo cáo sẽ báo "dự báo vượt" sai cho cả dự án.
3. Cố ý có việc chậm, một việc lệch baseline 10 ngày, một ô sắp vượt và một ô vượt để trình diễn cảnh báo; ngày của bộ toàn chuỗi cố định (tháng 9/2026) nên xem càng muộn càng nhiều việc quá hạn.
