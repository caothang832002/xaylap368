# Đặc tả phân hệ M1 — Dự án, hợp đồng, tạm ứng, tiền giữ lại, bảo lãnh

Phiên bản 0.1 — 26/11/2026. Việc đầu tiên giao Claude Code. Đọc kèm `CLAUDE.md`, `docs/10-yeu-cau-phap-ly.md`, ma trận yêu cầu v1.3.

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
| PL-13 | Chế độ áp dụng theo ngày ký hợp đồng |
| PL-19 (dữ liệu) | Điều kiện hoàn trả tiền giữ lại, bảo lãnh bảo hành |

## 3. Đối tượng dữ liệu

Tên trường dưới đây là gợi ý; Claude Code đặt tên tiếng Anh trong mã.

- **Đơn vị** (ORG-01): pháp nhân, chi nhánh, phòng, ban chỉ huy; có ngày hiệu lực.
- **Đối tác** (ORG-02): mã, tên, mã số thuế, vai trò (chủ đầu tư, tư vấn, thành viên liên danh, thầu phụ, nhà cung cấp, ngân hàng). Một đối tác nhiều vai trò. Trùng mã số thuế thì gợi ý hợp nhất.
- **Dự án**: mã, tên, địa điểm, loại công trình, cấp công trình, nguồn vốn (đầu tư công, PPP, tư nhân, hỗn hợp), chủ đầu tư, ban quản lý, tư vấn giám sát, ngày quyết định đầu tư.
- **Gói thầu**: thuộc dự án; mã, tên, hình thức lựa chọn nhà thầu, ngày phát hành hồ sơ mời thầu, ngày đóng thầu.
- **Hạng mục (WBS)** (ORG-03): cây hạng mục với khóa ổn định; có lý trình, cấu kiện cho cầu đường. Đổi tên không đổi khóa.
- **Hợp đồng**: chiều (`NHAN_THAU` với chủ đầu tư hoặc `GIAO_THAU` cho thầu phụ), số, ngày ký, ngày hiệu lực, bên giao, bên nhận, giá trị, thuế, thời hạn, điều khoản thanh toán (văn bản), chế độ áp dụng (mục 4.1), hợp đồng cha (với hợp đồng giao thầu).
- **Phần hợp đồng**: một hợp đồng có thể có nhiều phần, mỗi phần một loại giá: `TRON_GOI`, `DON_GIA_CO_DINH`, `DON_GIA_DIEU_CHINH`, `THEO_THOI_GIAN`.
- **Dòng khối lượng – đơn giá (BOQ)**: thuộc phần hợp đồng; mã, nội dung, đơn vị, khối lượng, đơn giá, thành tiền, gắn hạng mục WBS. Nhập từ Excel.
- **Phiên bản hợp đồng**: bản gốc và mỗi phụ lục là một phiên bản; trạng thái `NHAP`, `CHO_KY`, `HIEU_LUC`; ngày hiệu lực.
- **Thành viên liên danh**: đối tác, vai trò (đứng đầu hoặc thành viên), phạm vi việc (các dòng BOQ hoặc hạng mục), giá trị, đầu mối nhận tiền.
- **Tạm ứng**: thuộc hợp đồng; giá trị, các lần cấp (ngày, số tiền, chứng từ), cách thu hồi (theo tỷ lệ trên giá trị mỗi kỳ, theo mốc, hoặc nhập tay theo kỳ), thời điểm bắt đầu và kết thúc thu hồi, bảo lãnh tạm ứng liên kết.
- **Tiền giữ lại**: thuộc hợp đồng; tỷ lệ mỗi kỳ, trần, điều kiện hoàn trả (văn bản và loại: khi bàn giao, khi hết bảo hành, khi nộp bảo lãnh bảo hành thay thế).
- **Bảo lãnh** (CASH-03): loại (`DU_THAU`, `THUC_HIEN_HD`, `TAM_UNG`, `BAO_HANH`), ngân hàng, số thư, bên nhận, giá trị, ngày phát hành, ngày hết hạn, các lần gia hạn hoặc điều chỉnh giá trị, trạng thái (`HIEU_LUC`, `DA_THU_HOI`, `HET_HAN`), tệp đính kèm.
- **Nhân sự chủ chốt** (PL-09): người, vai trò trên dự án (chỉ huy trưởng, phụ trách an toàn…), quyết định giao, chứng chỉ và hạng đang có, hạng công trình yêu cầu.
- **Tệp đính kèm**: hợp đồng ký, phụ lục, thư bảo lãnh; có mã băm để kiểm toàn vẹn.

## 4. Quy tắc nghiệp vụ

### 4.1 Chế độ áp dụng (PL-13)
- Mỗi hợp đồng có trường `che_do_ap_dung`: `TRUOC_01_07_2026`, `TU_01_07_2026`, hoặc `CHUA_XAC_DINH`.
- Phần mềm **gợi ý** theo ngày ký hợp đồng, nhưng người có quyền phải chọn và ghi căn cứ (văn bản hoặc thỏa thuận). Không tự quyết, vì có ngoại lệ theo nguồn vốn và thỏa thuận các bên.
- Khi `CHUA_XAC_DINH`, M4 (hồ sơ thanh toán) không cho phát hành hồ sơ.

### 4.2 Tiền
- Tiền lưu bằng số nguyên đồng. Tỷ lệ lưu bằng số nguyên phần vạn (10% = 1000). Không dùng số thực.
- Làm tròn: cấu hình theo hợp đồng (mặc định làm tròn đến đồng, nửa lên), ghi rõ trong mã.

### 4.3 Phiên bản và trần (CON-03)
- Trần thanh toán của hợp đồng = giá trị của phiên bản `HIEU_LUC` mới nhất tính đến ngày xét.
- Phụ lục `NHAP` hoặc `CHO_KY` không làm đổi trần.
- Truy được trần trước và sau mỗi phụ lục.

### 4.4 Liên danh (CON-02, CON-04)
- Báo cáo tổng chỉ cộng phần việc của 368, không cộng giá trị cả gói.
- Tổng giá trị các thành viên phải bằng giá trị hợp đồng (cho phép dòng chênh "chờ phân bổ" có ghi chú).

### 4.5 Hợp đồng giao thầu (SUB-01)
- Tổng khối lượng giao thầu trên mỗi dòng BOQ không được vượt khối lượng của 368 ở dòng đó. Vượt thì chặn, trừ khi có phê duyệt điều chỉnh được ghi lại.

### 4.6 Tạm ứng
- Số dư tạm ứng chưa thu hồi = tổng đã cấp − tổng đã thu hồi. Không được âm.
- M1 chỉ lưu cách thu hồi và tính **dự kiến** thu hồi cho một kỳ có giá trị cho trước (hàm thuần, có kiểm thử). Việc trừ thật vào kỳ thanh toán là của M4.
- Mức tạm ứng tối đa và cách thu hồi theo quy định: `CHUA-DOI-CHIEU` với Nghị định 210/2026. Trong giai đoạn này, chỉ lấy theo hợp đồng nhập vào; không viết cứng giới hạn pháp lý vào mã.

### 4.7 Tiền giữ lại
- Giữ lại dự kiến của một kỳ = tỷ lệ × giá trị kỳ, không vượt trần còn lại. Hàm thuần, có kiểm thử. Trừ thật ở M4.

### 4.8 Bảo lãnh (CASH-03, M7)
- Nhắc trước hạn theo các mốc cấu hình (mặc định 30, 15, 7 ngày).
- Bảo lãnh tạm ứng: hiển thị cảnh báo khi giá trị bảo lãnh thấp hơn số dư tạm ứng chưa thu hồi.
- Thu hồi bảo lãnh làm giảm số hạn mức đã dùng tại ngân hàng tương ứng.

### 4.9 Nhân sự chủ chốt (PL-09)
- Cảnh báo khi hạng chứng chỉ hoặc năng lực của chỉ huy trưởng thấp hơn hạng công trình yêu cầu, hoặc chứng chỉ đã hết hạn.
- Bảng đối chiếu hạng: cấu hình, đánh dấu `CHUA-DOI-CHIEU` với Nghị định 212/2026 cho đến khi GPT và pháp chế xác nhận.

### 4.10 Lịch sử
- Mọi thay đổi hợp đồng, phụ lục, tạm ứng, bảo lãnh lưu người sửa, thời điểm, giá trị trước và sau.

## 5. Quyền tối thiểu

| Vai trò | Quyền |
|---|---|
| Quản trị | Mọi quyền, cấu hình |
| Phòng hợp đồng | Lập, sửa hợp đồng, phụ lục, liên danh, giao thầu trong dự án được giao |
| Kế toán | Xem hợp đồng; lập, sửa tạm ứng, bảo lãnh |
| Giám đốc dự án | Xem toàn bộ dự án được giao; duyệt phụ lục, chế độ áp dụng |
| Ban giám đốc | Xem mọi dự án |
| Chỉ huy trưởng | Xem hợp đồng, BOQ dự án mình; không thấy đơn giá giao thầu nếu không được cấp |

Người lập không tự duyệt (IAM-02, bản tối thiểu).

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

## 9. Đề xuất kỹ thuật cho việc khởi đầu

Mặc định để Claude Code dựng ngay; anh Cao Thắng có thể đổi trước khi bắt đầu.

- Máy chủ: TypeScript, NestJS, PostgreSQL, Prisma.
- Web: React, giao diện tiếng Việt.
- Kiểm thử: Vitest hoặc Jest; chạy tự động trên GitHub Actions mỗi lần đưa mã lên.
- Chạy thử tại máy: Docker Compose (một lệnh dựng cả cơ sở dữ liệu và ứng dụng).
- Ứng dụng điện thoại làm ở M2, không thuộc M1.

## 10. Thứ tự việc cho Claude Code

1. Khung dự án, Docker Compose, GitHub Actions chạy kiểm thử.
2. Người dùng, vai trò, phạm vi theo dự án (bản tối thiểu của M8).
3. Đơn vị, đối tác, dự án, gói thầu, hạng mục.
4. Hợp đồng, phần hợp đồng, BOQ, nhập Excel.
5. Phiên bản, phụ lục, trần thanh toán.
6. Liên danh, hợp đồng giao thầu.
7. Tạm ứng, tiền giữ lại.
8. Bảo lãnh, nhân sự chủ chốt, nhắc hạn.
9. Màn hình web cho các mục trên.
10. Dữ liệu giả lập và bộ kiểm thử mục 8 chạy đạt.

Mỗi việc một nhánh và một Pull Request. GPT soát mục 4.1, 4.6, 4.9; Grok soát quyền và tính tiền.

## 11. Ngoài phạm vi M1

Kỳ thanh toán, trừ tạm ứng và giữ lại thật (M4); thu hộ, chi hộ liên danh (M5); phát sinh, điều chỉnh giá (CHG, đợt sau); luồng duyệt theo hạn mức của 368 (chờ QC-02).

## 12. Câu hỏi còn mở

- Hợp đồng nhận thầu của dự án Hà Nội thuộc loại giá nào (chờ TT-05).
- Cách 368 đang thu hồi tạm ứng và giữ lại thực tế (chờ DA-01, DA-04).
- Hạng chỉ huy trưởng theo loại và cấp công trình (chờ GPT đối chiếu PL-09).
