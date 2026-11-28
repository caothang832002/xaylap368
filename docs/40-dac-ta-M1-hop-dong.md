# Đặc tả phân hệ M1 — Dự án, hợp đồng, tạm ứng, tiền giữ lại, bảo lãnh

Phiên bản 0.2 — 26/11/2026. Việc đầu tiên giao Claude Code. Đọc kèm `CLAUDE.md`, `docs/10-yeu-cau-phap-ly.md`, ma trận yêu cầu v1.3.

Bản 0.2 sửa theo góp ý của GPT (issue #2) và Grok (issue #3): chế độ áp dụng (4.1), làm tròn (4.2), phiên bản và trần (4.3), BOQ theo phiên bản, tạm ứng (4.6), chỉ huy trưởng (4.9), quyền chặn ở máy chủ (5), bộ quy tắc pháp lý (4.11), kiểm thử (8).

## 1. Mục tiêu

Nhập một gói thầu cầu đường từ đầu: dự án, gói thầu, hợp đồng nhận thầu với chủ đầu tư, phần việc của 368 trong liên danh, hợp đồng giao thầu cho thầu phụ, phụ lục, tạm ứng, tiền giữ lại và bảo lãnh. Mọi phân hệ sau (nhật ký, nghiệm thu, thanh toán, vật tư) dựa trên dữ liệu này.

## 2. Yêu cầu nguồn

| Mã | Nội dung dùng trong M1 |
|---|---|
| ORG-01, ORG-02, ORG-03 | Đơn vị, đối tác, mã dự án và hạng mục (khóa ổn định) |
| IAM-01 (tối thiểu) | Người dùng, vai trò, phạm vi theo dự án |
| CON-01 | Sổ hợp đồng, loại giá, điều khoản |
| CON-02 | Phần việc từng thành viên liên danh |
| CON-03 | Phụ lục và trần thanh toán theo phiên bản |
| CON-04 (dữ liệu) | Đầu mối thu hộ, chi hộ (phần tính toán ở M5) |
| SUB-01 (phần hợp đồng) | Hợp đồng giao thầu không vượt phần việc của 368 |
| CASH-03 (phần bảo lãnh) | Sổ bảo lãnh, nhắc hạn |
| PL-09 | Chỉ huy trưởng và điều kiện năng lực |
| PL-13 | Xác định quy định áp dụng cho hợp đồng |
| PL-21, PL-24, PL-43, PL-50 (đề xuất) | Tạm ứng và ngoại lệ; loại giá; nhân sự so với hồ sơ dự thầu; quản lý phiên bản quy tắc pháp lý |
| PL-19 (dữ liệu) | Điều kiện hoàn trả tiền giữ lại, bảo lãnh bảo hành |

## 3. Đối tượng dữ liệu

Tên trường dưới đây là gợi ý; Claude Code đặt tên tiếng Anh trong mã.

- **Đơn vị** (ORG-01): pháp nhân, chi nhánh, phòng, ban chỉ huy; có ngày hiệu lực.
- **Đối tác** (ORG-02): mã, tên, mã số thuế, vai trò (chủ đầu tư, tư vấn, thành viên liên danh, thầu phụ, nhà cung cấp, ngân hàng). Một đối tác nhiều vai trò. Trùng mã số thuế thì gợi ý hợp nhất.
- **Dự án**: mã, tên, địa điểm, loại công trình, cấp công trình, nguồn vốn (đầu tư công, PPP, tư nhân, hỗn hợp), chủ đầu tư, ban quản lý, tư vấn giám sát, ngày quyết định đầu tư.
- **Gói thầu**: thuộc dự án; mã, tên, hình thức lựa chọn nhà thầu, ngày phê duyệt hồ sơ mời thầu, ngày phát hành hồ sơ mời thầu, ngày đóng thầu. Các mốc này dùng cho mục 4.1.
- **Hạng mục (WBS)** (ORG-03): cây hạng mục với khóa ổn định; có lý trình, cấu kiện cho cầu đường. Đổi tên không đổi khóa.
- **Hợp đồng**: chiều (`NHAN_THAU` với chủ đầu tư hoặc `GIAO_THAU` cho thầu phụ), số, ngày ký, ngày hiệu lực, bên giao, bên nhận, giá trị, thuế, thời hạn, điều khoản thanh toán (văn bản), chế độ áp dụng (mục 4.1), hợp đồng cha (với hợp đồng giao thầu).
- **Phần hợp đồng**: một hợp đồng có thể có nhiều phần, mỗi phần một loại giá: `TRON_GOI`, `DON_GIA_CO_DINH`, `DON_GIA_DIEU_CHINH`, `THEO_THOI_GIAN`.
- **Dòng khối lượng – đơn giá (BOQ)**: thuộc phần hợp đồng **và một phiên bản hợp đồng**; khóa dòng ổn định (cùng một dòng qua các phiên bản giữ cùng khóa), mã, nội dung, đơn vị, khối lượng, đơn giá, thành tiền, gắn hạng mục WBS. Nhập từ Excel. **Không sửa đè** dòng của phiên bản đã `HIEU_LUC`: phụ lục tạo phiên bản mới, chép các dòng liên quan rồi sửa trên bản chép. Khối lượng thực hiện và điều chỉnh từng kỳ để ở bảng riêng (M4), không ghi vào BOQ gốc.
- **Phiên bản hợp đồng**: bản gốc và mỗi phụ lục là một phiên bản; trạng thái `NHAP`, `CHO_KY`, `HIEU_LUC`, `HUY`; ngày ký, ngày hiệu lực (có thể trước ngày ký), người duyệt; phiên bản bị thay thế hoặc hủy ghi lý do.
- **Thành viên liên danh**: đối tác, vai trò (đứng đầu hoặc thành viên), giá trị, đầu mối nhận tiền. **Phạm vi việc** (các dòng BOQ hoặc hạng mục) gắn theo phiên bản hợp đồng như BOQ. Chừa sẵn chỗ cho bảng phân bổ tiền theo thành viên và kỳ (M5 làm), không gộp vào bảng thành viên.
- **Tạm ứng**: thuộc hợp đồng; giá trị, các lần cấp (ngày, số tiền, chứng từ), cách thu hồi (theo tỷ lệ trên giá trị mỗi kỳ, theo mốc, hoặc nhập tay theo kỳ), thời điểm bắt đầu và kết thúc thu hồi, bảo lãnh tạm ứng liên kết.
- **Tiền giữ lại**: thuộc hợp đồng; tỷ lệ mỗi kỳ, trần, điều kiện hoàn trả (văn bản và loại: khi bàn giao, khi hết bảo hành, khi nộp bảo lãnh bảo hành thay thế).
- **Bảo lãnh** (CASH-03): loại (`DU_THAU`, `THUC_HIEN_HD`, `TAM_UNG`, `BAO_HANH`), ngân hàng, số thư, bên nhận, giá trị, ngày phát hành, ngày hết hạn, các lần gia hạn hoặc điều chỉnh giá trị, trạng thái (`HIEU_LUC`, `DA_THU_HOI`, `HET_HAN`), tệp đính kèm.
- **Nhân sự chủ chốt** (PL-09, PL-43): người, vai trò trên dự án (chỉ huy trưởng, phụ trách an toàn…), quyết định giao, trình độ, chuyên ngành, số tháng kinh nghiệm, các công trình đã làm (tên, loại, cấp, vai trò), chứng chỉ hành nghề (lĩnh vực, hạng, ngày hết hạn), hạng năng lực đánh giá được, hạng yêu cầu của công trình, yêu cầu nhân sự trong hồ sơ dự thầu (có khớp không), kết quả đánh giá (`CHO_DANH_GIA`, `DAT`, `KHONG_DAT`), người đánh giá, ngày, chứng cứ.
- **Bộ quy tắc pháp lý** (PL-50): xem mục 4.11.
- **Tệp đính kèm**: hợp đồng ký, phụ lục, thư bảo lãnh; có mã băm để kiểm toàn vẹn.

## 4. Quy tắc nghiệp vụ

### 4.1 Quy định áp dụng cho hợp đồng (PL-13)
Theo GPT (khoản 1, 2 Điều 33 NĐ 210/2026; Điều 94–95 Luật Xây dựng 135/2025; NĐ 349/2026 cho đấu thầu), chưa đối chiếu bản gốc: cách áp dụng phụ thuộc **nguồn vốn** và **mốc** (đã duyệt hồ sơ mời thầu, đã phát hành, đã đóng thầu, đã ký, thỏa thuận các bên), không chỉ ngày ký.
- Hợp đồng có khối **xác định quy định áp dụng**: nguồn vốn (lấy từ dự án, sửa được), các mốc (lấy từ gói thầu và hợp đồng), bộ quy tắc được chọn (mục 4.11), điều khoản chuyển tiếp áp dụng, văn bản thỏa thuận kèm theo, trạng thái (`CHUA_XAC_DINH`, `DANG_XEM_XET`, `DA_XAC_NHAN`), người xác nhận, ngày, căn cứ.
- Phần mềm **gợi ý** từ nguồn vốn và các mốc; người có quyền (giám đốc dự án hoặc pháp chế) xác nhận. Không tự quyết.
- Phạm vi của khối này là **quy định về hợp đồng xây dựng**. Các nghĩa vụ khác (hóa đơn, thuế, an toàn) luôn theo quy định có hiệu lực tại ngày phát sinh nghĩa vụ, không theo khối này.
- Khi chưa `DA_XAC_NHAN`: M4 không cho phát hành hồ sơ thanh toán. **Không được** chặn lập hóa đơn, ghi nhận sự cố an toàn hay các nghĩa vụ pháp lý khác.

### 4.2 Tiền
- Tiền lưu bằng số nguyên đồng. Tỷ lệ lưu bằng số nguyên phần vạn (10% = 1000). Không dùng số thực.
- Kiểu dữ liệu: `bigint` trong PostgreSQL, `bigint` trong TypeScript (không dùng `number` cho tiền).
- Phép tính có tỷ lệ: nhân trước, chia sau, **làm tròn một lần ở bước cuối**, qua một hàm chuẩn duy nhất (ví dụ `roundMoney`). Cách làm tròn cấu hình theo hợp đồng (mặc định đến đồng, nửa lên).
- Thứ tự làm tròn phải ghi rõ cho từng phép tính: thành tiền tính và làm tròn **theo từng dòng BOQ** rồi cộng; tỷ lệ giữ lại, thu hồi tạm ứng, chia liên danh tính trên **tổng** rồi làm tròn một lần.
- Khi chia một số tiền cho nhiều phần (liên danh, nhiều kỳ), phần lẻ do làm tròn dồn vào một dòng chỉ định (ví dụ thành viên đứng đầu hoặc kỳ cuối), để tổng các phần luôn bằng số gốc.

### 4.3 Phiên bản và trần (CON-03)
- Trần thanh toán tại ngày X = giá trị của phiên bản có trạng thái `HIEU_LUC` và **ngày hiệu lực ≤ X**, lấy phiên bản có ngày hiệu lực muộn nhất. Không dùng ngày tạo bản ghi.
- Phụ lục `NHAP`, `CHO_KY`, `HUY` không làm đổi trần.
- Hủy một phụ lục đã `HIEU_LUC`: chuyển `HUY`, ghi lý do và văn bản; trần tự quay về theo quy tắc trên; lưu vết đầy đủ. Không xóa bản ghi.
- Phụ lục có ngày hiệu lực **trước** ngày ký (ký lùi ngày): cho phép, nhưng nếu đã có kỳ thanh toán được chốt trong khoảng bị ảnh hưởng thì không sửa kỳ cũ; hiện cảnh báo và ghi cần điều chỉnh ở kỳ sau (M4 xử lý).
- Truy được trần tại bất kỳ ngày nào, trước và sau mỗi phụ lục.

### 4.4 Liên danh (CON-02, CON-04)
- Báo cáo tổng chỉ cộng phần việc của 368, không cộng giá trị cả gói.
- Tổng giá trị các thành viên phải bằng giá trị hợp đồng (cho phép dòng chênh "chờ phân bổ" có ghi chú).

### 4.5 Hợp đồng giao thầu (SUB-01)
- Tổng khối lượng giao thầu trên mỗi dòng BOQ không được vượt khối lượng của 368 ở dòng đó. Vượt thì chặn, trừ khi có phê duyệt điều chỉnh được ghi lại.

### 4.6 Tạm ứng
- Số dư tạm ứng chưa thu hồi = tổng đã cấp − tổng đã thu hồi. Không được âm.
- M1 chỉ lưu cách thu hồi và tính **dự kiến** thu hồi cho một kỳ có giá trị cho trước (hàm thuần, có kiểm thử). Việc trừ thật vào kỳ thanh toán là của M4.
- Mức và cách thu hồi lấy **theo hợp đồng** nhập vào.
- Kiểm tra với quy định (PL-21, đề xuất): đặt trong bộ quy tắc pháp lý (mục 4.11), chỉ áp khi nguồn vốn là đầu tư công hoặc PPP. Các ngưỡng GPT nêu theo Điều 12 NĐ 210/2026, **chưa đối chiếu**, dùng làm dữ liệu ban đầu của bộ quy tắc: tối đa thông thường 30% giá hợp đồng (vượt cần quyết định của người có thẩm quyền); tối thiểu 20% với hợp đồng dưới 10 tỷ, 15% từ 10 đến 50 tỷ, 10% trên 50 tỷ; tạm ứng trên 1 tỷ cần bảo lãnh tạm ứng (trừ trường hợp được miễn); thu hồi hết khi tổng thanh toán, kể cả tạm ứng, đạt 80% giá hợp đồng.
- Khi chưa `PHAP-CHE-XAC-NHAN`, vi phạm các ngưỡng trên chỉ **cảnh báo**, không chặn. Vốn tư nhân không áp các ngưỡng này.
- Tạm ứng vượt mức thông thường: cho đính kèm quyết định cho phép.

### 4.7 Tiền giữ lại
- Giữ lại dự kiến của một kỳ = tỷ lệ × giá trị kỳ, không vượt trần còn lại. Hàm thuần, có kiểm thử. Trừ thật ở M4.

### 4.8 Bảo lãnh (CASH-03, M7)
- Nhắc trước hạn theo các mốc cấu hình (mặc định 30, 15, 7 ngày).
- Bảo lãnh tạm ứng: hiển thị cảnh báo khi giá trị bảo lãnh thấp hơn số dư tạm ứng chưa thu hồi.
- Thu hồi bảo lãnh làm giảm số hạn mức đã dùng tại ngân hàng tương ứng.

### 4.9 Nhân sự chủ chốt (PL-09)
- Tách riêng bốn thứ, không đồng nhất: hạng chứng chỉ hành nghề; hạng năng lực đảm nhận chỉ huy trưởng; cấp công trình; yêu cầu nhân sự trong hồ sơ dự thầu.
- Điều kiện theo hạng (GPT dẫn khoản 1, 2 Điều 38 và mục 6 Phụ lục I NĐ 212/2026, **chưa đối chiếu**): hạng I đại học, 7 năm kinh nghiệm; hạng II đại học, 4 năm; hạng III 2 năm (đại học) hoặc 3 năm (cao đẳng); kèm kinh nghiệm công trình tương ứng. Đặt trong bộ quy tắc pháp lý, không viết cứng.
- Cảnh báo khi: thiếu số năm hoặc trình độ so với hạng yêu cầu; chứng chỉ hết hạn hoặc sắp hết hạn; người được giao khác người trong hồ sơ dự thầu (PL-43).
- Phần mềm (kể cả AI) chỉ đề xuất; kết luận `DAT` hoặc `KHONG_DAT` do người có trách nhiệm ghi.

### 4.10 Lịch sử
- Mọi thay đổi hợp đồng, phụ lục, tạm ứng, bảo lãnh lưu người sửa, thời điểm, giá trị trước và sau.

### 4.11 Bộ quy tắc pháp lý (PL-50, đề xuất)
- Mỗi quy tắc: mã, mô tả, căn cứ (văn bản, điều, khoản, điểm, phụ lục, đường dẫn nguồn), hiệu lực từ – đến, điều kiện áp dụng (nguồn vốn, loại hợp đồng, loại công trình), tham số (ngưỡng, tỷ lệ, mốc), cách xử lý (`CANH_BAO`, `CAN_DUYET`, `CHAN`), trạng thái pháp lý (như cột Pháp lý của `docs/10`), người xác nhận.
- Quy tắc chỉ được dùng cách xử lý `CHAN` khi trạng thái là `PHAP-CHE-XAC-NHAN`.
- Sửa quy tắc tạo phiên bản mới, không sửa đè. Mỗi kết quả kiểm tra lưu mã và phiên bản quy tắc đã dùng, để sau này giải thích được.
- M1 làm bản tối thiểu: bảng quy tắc, tra theo ngày và điều kiện, dữ liệu ban đầu cho tạm ứng (4.6) và chỉ huy trưởng (4.9).

## 5. Quyền tối thiểu

| Vai trò | Quyền |
|---|---|
| Quản trị | Mọi quyền, cấu hình |
| Phòng hợp đồng | Lập, sửa hợp đồng, phụ lục, liên danh, giao thầu trong dự án được giao |
| Kế toán | Xem hợp đồng; lập, sửa tạm ứng, bảo lãnh |
| Giám đốc dự án | Xem toàn bộ dự án được giao; duyệt phụ lục, chế độ áp dụng |
| Ban giám đốc | Xem mọi dự án |
| Chỉ huy trưởng | Xem hợp đồng, BOQ dự án mình; không thấy đơn giá giao thầu nếu không được cấp |
| Đội trưởng (M13-1, `docs/49` mục 5) | Lập thẻ chấm công của tổ mình, báo hỏng máy; không thấy đơn giá nội bộ |
| Phòng thiết bị (M13-1, `docs/49` mục 5) | Hồ sơ máy, bảo dưỡng, sửa chữa, máy thuê, điều phối máy |

Người lập không tự duyệt (IAM-02, bản tối thiểu): áp cho duyệt phụ lục, xác nhận quy định áp dụng, cấp tạm ứng, đánh giá chỉ huy trưởng.

Cách thực thi (bắt buộc):
- Phạm vi theo dự án và che trường (đơn giá giao thầu) **chặn ở máy chủ**, không dựa vào giao diện ẩn đi. Áp cho mọi đường ra: màn hình, API, xuất Excel, báo cáo.
- Mọi truy vấn dữ liệu thuộc dự án đi qua một lớp lọc phạm vi dùng chung (lớp trung gian của Prisma hoặc chính sách theo dòng của PostgreSQL); không viết điều kiện lọc rải rác.
- Dữ liệu dùng chung (đối tác, ngân hàng, sổ bảo lãnh toàn công ty): chỉ hiện phần liên quan đến dự án người dùng được giao, trừ ban giám đốc, kế toán trưởng và quản trị.

## 6. Màn hình web

1. Danh sách dự án → chi tiết dự án (gói thầu, hợp đồng, nhân sự chủ chốt).
2. Chi tiết hợp đồng: thông tin chung, phần hợp đồng và BOQ, phiên bản và phụ lục, liên danh, giao thầu, tạm ứng, tiền giữ lại, bảo lãnh, tệp, lịch sử.
3. Nhập BOQ từ Excel: tải tệp, ghép cột, xem trước, báo lỗi theo dòng.
4. Sổ bảo lãnh toàn công ty: lọc theo hạn, ngân hàng, loại.
5. Bảng nhắc hạn (bảo lãnh, chứng chỉ chỉ huy trưởng).

Giao diện tiếng Việt, dùng được trên máy tính bảng.

## 7. Dữ liệu giả lập

Tạo trong `data/gia-lap/`: một dự án cầu đường giả, gói 100 tỷ, liên danh 368 nhận 40 tỷ (theo kịch bản T02), hai phần hợp đồng (một trọn gói, một đơn giá điều chỉnh), khoảng 50 dòng BOQ có lý trình và trụ cầu, hai hợp đồng giao thầu, một tạm ứng, bốn bảo lãnh trong đó một bảo lãnh còn 10 ngày hết hạn. Tên người, công ty, ngân hàng là tên giả.

## 8. Kiểm thử bắt buộc

Mỗi bài ghi mã yêu cầu trong tên.

1. CON-01: một hợp đồng hai phần với hai loại giá, tính thành tiền từng dòng đúng.
2. CON-03: phụ lục nháp không đổi trần; sau khi hiệu lực, trần mới đúng; truy được trần cũ.
3. CON-02 / T02: gói 100 tỷ, 368 nhận 40 tỷ, báo cáo chỉ hiện 40 tỷ.
4. SUB-01: giao thầu vượt khối lượng 368 bị chặn; có phê duyệt thì cho qua và lưu vết.
5. Tạm ứng: số dư không âm; thu hồi dự kiến đúng với 3 cách thu hồi.
6. Tiền giữ lại: không vượt trần.
7. CASH-03: nhắc đúng mốc; thu hồi bảo lãnh giảm hạn mức đã dùng; cảnh báo bảo lãnh tạm ứng thấp hơn số dư.
8. PL-13: hợp đồng `CHUA_XAC_DINH` bị đánh dấu chặn phát hành hồ sơ thanh toán.
9. PL-09: chỉ huy trưởng hạng thấp hơn yêu cầu hoặc chứng chỉ hết hạn thì cảnh báo.
10. ORG-03: đổi tên trụ không đổi khóa; hai cầu cùng có trụ T12 là hai cấu kiện riêng.
11. IAM-01 / T01: chỉ huy trưởng dự án A không xem được hợp đồng dự án B.
12. Tiền: không có số thực trong phép tính tiền (kiểm bằng bài thử với giá trị lớn, ví dụ 999.999.999.999 đồng).
13. CON-03: hủy phụ lục đã hiệu lực thì trần quay về đúng phiên bản trước; phụ lục ký lùi ngày có kỳ đã chốt thì cảnh báo, không sửa kỳ cũ.
14. BOQ theo phiên bản: phụ lục đổi khối lượng một dòng, truy vấn tại ngày trước phụ lục vẫn ra khối lượng cũ.
15. Làm tròn: chia 1.000.000.001 đồng cho ba thành viên liên danh, tổng ba phần đúng bằng số gốc.
16. IAM: chỉ huy trưởng gọi thẳng API và xuất Excel đều không thấy đơn giá giao thầu.
17. PL-13: hợp đồng chưa xác nhận quy định áp dụng vẫn được tạo yêu cầu lập hóa đơn (không bị chặn).
18. PL-21 (TC-PL-005): tạm ứng 35% với dự án vốn tư nhân không cảnh báo vượt ngưỡng; với vốn đầu tư công thì cảnh báo, không chặn khi quy tắc chưa được pháp chế xác nhận.
19. PL-21 (TC-PL-006): tạm ứng trên 1 tỷ, vốn đầu tư công, chưa có bảo lãnh tạm ứng thì cảnh báo.
20. PL-09 (TC-PL-010): chỉ huy trưởng có chứng chỉ đúng hạng nhưng thiếu số năm kinh nghiệm thì cảnh báo.

## 9. Đề xuất kỹ thuật cho việc khởi đầu

Mặc định để Claude Code dựng ngay; anh Cao Thắng có thể đổi trước khi bắt đầu.

- Máy chủ: TypeScript, NestJS, PostgreSQL, Prisma.
- Web: React, giao diện tiếng Việt.
- Kiểm thử: Vitest hoặc Jest; chạy tự động trên GitHub Actions mỗi lần đưa mã lên.
- Truy vấn theo ngày (trần, BOQ theo phiên bản, báo cáo liên danh) được phép dùng SQL thuần hoặc view khi Prisma không đủ. Grok đã soát: giữ nguyên bộ công nghệ này.
- Chạy thử tại máy: Docker Compose (một lệnh dựng cả cơ sở dữ liệu và ứng dụng).
- Ứng dụng điện thoại làm ở M2, không thuộc M1.

## 10. Thứ tự việc cho Claude Code

1. Khung dự án, Docker Compose, GitHub Actions chạy kiểm thử.
2. Người dùng, vai trò, phạm vi theo dự án (bản tối thiểu của M8).
3. Đơn vị, đối tác, dự án, gói thầu, hạng mục.
4. Hợp đồng, phần hợp đồng, BOQ, nhập Excel.
5. Phiên bản, phụ lục, trần thanh toán, bộ quy tắc pháp lý tối thiểu (4.11).
6. Liên danh, hợp đồng giao thầu.
7. Tạm ứng, tiền giữ lại.
8. Bảo lãnh, nhân sự chủ chốt, nhắc hạn.
9. Màn hình web cho các mục trên.
10. Dữ liệu giả lập và bộ kiểm thử mục 8 chạy đạt.

Mỗi việc một nhánh và một Pull Request. Việc 2 phải có lớp lọc phạm vi dùng chung ở máy chủ ngay từ đầu (mục 5). Việc 4 phải có BOQ theo phiên bản ngay từ đầu (mục 3). Việc 1 làm được ngay, không phụ thuộc các sửa đổi bản 0.2.

## 11. Ngoài phạm vi M1

Kỳ thanh toán, trừ tạm ứng và giữ lại thật (M4); thu hộ, chi hộ liên danh (M5); phát sinh, điều chỉnh giá (CHG, đợt sau); luồng duyệt theo hạn mức của 368 (chờ QC-02).

## 12. Câu hỏi còn mở

- Hợp đồng nhận thầu của dự án Hà Nội thuộc loại giá nào (chờ TT-05).
- Cách 368 đang thu hồi tạm ứng và giữ lại thực tế (chờ DA-01, DA-04).
- Phạm vi đảm nhận chỉ huy trưởng theo từng hạng và cấp công trình (GPT chưa xác minh đủ; chờ đối chiếu bản gốc NĐ 212/2026).
- Các ngưỡng tạm ứng (Điều 12 NĐ 210/2026) và mốc chuyển tiếp (Điều 33): chờ đối chiếu bản gốc và pháp chế 368 xác nhận.
- Dự án Hà Nội thuộc nguồn vốn nào, đã qua những mốc đấu thầu nào (chờ DA-01, TT-05).
