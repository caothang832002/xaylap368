# Dữ liệu giả lập

Chỉ chứa dữ liệu tự tạo để thử nghiệm. Không đưa dữ liệu thật của 368 (số căn cước, tài khoản ngân hàng, số điện thoại, hợp đồng thật) vào đây cho đến khi 368 duyệt bảng dữ liệu PL-17.

## M1: dự án cầu đường giả lập (`docs/40` mục 7)

- `m1-du-an-cau-duong.json`: bộ dữ liệu, sinh bằng `node data/gia-lap/tao-du-lieu-m1.mjs`. Kết quả cố định, không ngẫu nhiên.
- **Dự án** cầu và đường dẫn, vốn đầu tư công, cấp II. Gói XL-01 có các mốc hồ sơ mời thầu và đóng thầu trước 01/07/2026, hợp đồng ký sau mốc đó.
- **Hợp đồng nhận thầu** 100 tỷ, liên danh: Gamma đứng đầu 60 tỷ, **368 nhận 40 tỷ** (kịch bản T02).
  - Hai phần: P1 cầu (trọn gói), P2 đường dẫn (đơn giá điều chỉnh).
  - **50 dòng BOQ**, gắn hạng mục có lý trình: hai cầu với mố và trụ (T1–T5, T1–T3), sáu đoạn đường dẫn.
- **Hai hợp đồng giao thầu** (cọc khoan nhồi, cốt thép thân trụ), không vượt khối lượng của 368.
- **Một tạm ứng** 15 tỷ có bảo lãnh tạm ứng.
- **Bốn bảo lãnh:** dự thầu (đã thu hồi), thực hiện hợp đồng **còn 10 ngày hết hạn**, tạm ứng, thực hiện hợp đồng của thầu phụ.
- **Nhân sự chủ chốt:** chỉ huy trưởng, phụ trách an toàn.
- Tám tài khoản giả lập, mỗi tài khoản một vai trò.
- **Tên người, công ty, ngân hàng đều là giả.** Mã số thuế giả bắt đầu bằng `00` (không có mã tỉnh 00) nên không trùng doanh nghiệp thật.
- Ngày dạng `HOM_NAY+n` tính theo ngày nạp, để luôn có bảo lãnh sắp hết hạn khi chạy thử.

## Toàn chuỗi: từ nhật ký đến thu tiền và vật tư (`docs/46`, việc TQ-2)

- `chuoi-toan-trinh.json`: nối tiếp bộ M1 trên cùng dự án và hợp đồng nhận thầu. Viết tay, kết quả cố định, không ngẫu nhiên.
- **Ba tài khoản thêm:** kỹ thuật hiện trường, thủ kho, phòng vật tư.
- **30 ngày nhật ký** (01–30/09/2026): đắp nền đoạn D1, bê tông mố M1, cấp phối đá dăm đoạn D1. Chỉ huy trưởng đã xác nhận 28 bản, **2 bản cuối còn chờ xác nhận**.
- **3 đợt nghiệm thu** (12/9, 22/9, 29/9), tổng giá trị 882.120.000 đồng.
- **2 kỳ thanh toán:** kỳ 1 đã chốt (đề nghị 192.750.000 đồng sau khi trừ thu hồi tạm ứng 20% và giữ lại 5%), kỳ 2 đã gửi chủ đầu tư, chưa chốt (có dòng trọn gói thanh toán theo tỷ lệ 50%).
- **Một hóa đơn** cho kỳ 1 và **thu tiền một phần** (60% của kỳ 1).
- **Vật tư:** kho công trình, xi măng có định mức 0,4 tấn cho 1 m3 bê tông mố; đề xuất 50 tấn → đơn mua → nhập kho → hóa đơn nhà cung cấp khớp ba chiều (chờ duyệt trả); hai lần xuất, **lần thứ hai làm lũy kế vượt định mức ở mức cảnh báo** (37 tấn so với 36 tấn được phép). Một đề xuất thứ hai (20 tấn) **đang chờ duyệt**, vượt nhu cầu theo định mức nên có giải trình.
- Để chuỗi chạy được, bộ dữ liệu cho giám đốc dự án giả lập chọn và pháp chế giả lập xác nhận quy định áp dụng của hợp đồng (PL-13), và đặt thành phần ký nghiệm thu của dự án giả lập là chỉ huy trưởng duyệt nội bộ. Đây chỉ là dữ liệu của dự án giả; **không** bật quy tắc pháp lý nào và không đổi trạng thái đối chiếu của quy tắc nào.
- **Thay đổi hợp đồng** (`docs/47`, việc M11-7): hợp đồng khai 28 ngày phải thông báo; mốc trung gian "Thông xe kỹ thuật đường dẫn đoạn D1" 31/10/2026 (chưa đạt, đang quá hạn); **một phát sinh** đắp bù 350 m3 nền đoạn D1 (44.975.000 đồng theo đơn giá hợp đồng) và **một gia hạn** 12 ngày cho mốc trên — cả hai đã duyệt nội bộ, đã gửi, **chờ chủ đầu tư chấp thuận** (gia hạn cố ý chưa ghi "đã thông báo" và chưa gắn căn cứ để thấy cảnh báo); **một điều chỉnh giá** theo số tiền 18.500.000 đồng đã được chấp thuận, chưa đưa vào kỳ thanh toán nào. Các thay đổi được nạp sau hai kỳ thanh toán nên số của hai kỳ không đổi.
- **Tiến độ và chi phí** (`docs/48`, việc M12-7e; khóa `tienDoChiPhi`): nạp cuối, sau nhật ký và mốc trung gian.
  - **Bản tiến độ đang dùng** "Tiến độ thi công gói XL-01 (giả lập)", lập tay theo đúng ba công việc của nhật ký: đắp nền K95 đoạn D1 (01/9–15/10), móng cấp phối đá dăm D1 (21/9–10/12), bê tông thân mố M1 (11/9/2026–15/01/2027), thêm trụ T1 (2027) và mốc "Thông xe kỹ thuật đoạn D1" 31/10 **gắn mốc hợp đồng TG-01**. Mỗi công việc gắn hạng mục và dòng BOQ nên % thực tế lấy từ nhật ký đã xác nhận (đắp nền 63,99%, cấp phối 42,63%, bê tông mố 59,09%). Có ba liên kết việc trước (SS, FS).
  - **Baseline 0** chỉ huy trưởng chụp, giám đốc dự án duyệt. Sau đó móng cấp phối lùi kết thúc sang 20/12 nên **lệch baseline 10 ngày**. Xem sau tháng 10/2026 sẽ thấy việc chậm và quá hạn (cố ý, để trình diễn cảnh báo).
  - **Dự toán nội bộ** phiên bản 0, hiệu lực 15/8/2026, 12.255.000.000 đồng (phòng hợp đồng lập, giám đốc dự án duyệt): vật liệu, nhân công, máy của đoạn D1; vật liệu, nhân công mố M1; thầu phụ chung 11 tỷ (chứa cam kết 10,55 tỷ của hai hợp đồng giao thầu bộ M1); chi phí chung công trường, tài chính.
  - **Sổ chi phí**: hai bút toán kho xuất tự gom từ hai phiếu xuất xi măng (55.500.000 đồng vào vật liệu mố M1 — **ô sắp vượt**, 92,5%) và bốn bút toán kế toán ghi tay tháng 9 (227.000.000 đồng), trong đó phí bảo lãnh 22.500.000 so với dự toán 20.000.000 — **ô vượt**. Tổng thực tế phần này 282.500.000 đồng (2,31% dự toán); thêm phần nhân công – máy bên dưới thì thành 294.840.000 đồng (2,41%).
  - Máy đã nạp bộ toàn chuỗi từ trước: chạy lại lệnh nạp để có thêm phần này (bỏ qua nếu dự án giả lập đã có bản tiến độ hoặc dự toán nội bộ nào).
- **Nhân công và máy thi công** (`docs/49`, việc M13-9b; khóa `nhanCongMay`): nạp cuối, sau tiến độ – chi phí.
  - **Hai tổ đội:** tổ nền đường (của 368, ghi chi phí theo công) 4 người; tổ khoán rãnh dọc 2 người (không ghi chi phí — đi qua hợp đồng khoán). Công nhân chỉ có mã, họ tên giả, nghề, bậc; **không** có số căn cước, điện thoại, tài khoản (PL-17).
  - **Đơn giá công nội bộ giả lập** từ 01/8/2026: thợ bê tông bậc 3 420.000, lao động phổ thông 300.000, lái máy bậc 4 480.000 đồng/công. **Hai máy:** máy đào của 368 (650.000 đồng/giờ, chưa gồm nhiên liệu) và lu rung thuê. Tổ, máy được điều động về dự án (đã xác nhận).
  - **Bốn thẻ chấm công** 28–30/9 (kỹ thuật hiện trường lập, chỉ huy trưởng duyệt): 28/9 và 29/9 của tổ nền đường đã duyệt, 29/9 của tổ khoán đã duyệt, **30/9 còn chờ duyệt**. Duyệt thẻ thì sổ chi phí tự ghi **nhân công 3.240.000** và **ca máy 9.100.000 đồng** (máy đào 7 giờ/ngày; giờ chờ, máy thuê, tổ khoán không ghi). Tổng thực tế của dự án giả lập thành 294.840.000 đồng (2,41% dự toán).
  - Nhật ký ngày 28–30/9 bấm "Lấy từ chấm công" để thấy số người, giờ máy điền sẵn.
  - Máy đã nạp bộ toàn chuỗi từ trước: chạy lại lệnh nạp để có thêm phần này (bỏ qua nếu tổ `GL-TO-NEN` đã có).
- Kịch bản trình diễn 15 phút trên bộ này: `docs/50-mot-ngay-lam-viec.md` mục 7. Bài nghiệm thu toàn chuỗi: `tests/server/chain-acceptance.test.ts`.

**Nạp vào cơ sở dữ liệu.** Dữ liệu đi qua API bằng đúng vai trò từng bước, nên mọi quy tắc nghiệp vụ và phân quyền đều được áp:

```bash
npm run build -w app/server
npm run seed:gia-lap -w app/server
```

Với Docker Compose:

```bash
docker compose exec server node dist/seed/cli.js
```

Một lệnh nạp cả hai bộ: bộ M1 trước, rồi bộ toàn chuỗi. Mật khẩu các tài khoản giả lập lấy từ biến `SEED_PASSWORD` (mặc định `doi-mat-khau-gia-lap`, chỉ dùng để thử). Lệnh chạy lại được nhiều lần: bỏ qua bộ M1 nếu dự án `GL-CAU-01` đã có, bỏ qua bộ toàn chuỗi nếu kho `GL-KCT-01` đã có (máy đã nạp bộ M1 từ trước chỉ cần chạy lại lệnh để có thêm bộ toàn chuỗi). Đặt `SEED_CHAIN=khong` để chỉ nạp bộ M1. Lệnh từ chối chạy khi `NODE_ENV=production`.

## Công ty giả lập: 100 người, 20 dự án cầu đường (`docs/59`, việc GL-1)

- `cong-ty-gia-lap.json`: sinh bằng `node data/gia-lap/tao-cong-ty-gia-lap.mjs` (hạt giống cố định, chạy lại ra đúng tệp cũ; thêm `--kiem-tra` để chỉ so với tệp đang có). Lệnh nạp: xem mục "Nạp bộ công ty giả lập" bên dưới (GL-3 nạp phần khung; phần vận hành, tiền – hồ sơ là việc GL-4, GL-5).
- 102 nhân viên (ban giám đốc 4, văn phòng 26, công trường 72), 46 tài khoản `*.gialap` đủ 16 vai trò (có tài khoản phụ trách nhiều dự án, tài khoản ngoài chỉ một dự án), 25 tổ đội với 301 công nhân, 60 máy của 368 và 15 máy thuê, 118 vật tư, 54 đối tác (pháp nhân 368 dùng lại `GL-XL368` của bộ M1).
- 20 dự án mã `GLC-<tỉnh>-<số>` ở 14 tỉnh (Nghệ An 5): 2 dự thầu, 2 mới ký, 11 đang thi công, 1 tạm dừng, 2 bảo hành, 2 quyết toán; 3.215 dòng khối lượng. Đủ loại giá, liên danh đứng đầu và thành viên, thầu phụ cho tổng thầu, thiết kế – thi công, EPC; nguồn vốn chi tiết gắn nhóm nguồn vốn hiện có (`CHUA-DOI-CHIEU`).
- Ba ca (ca 1, 2, 3) là cấu hình; hệ số làm đêm để trống, `CHUA-DOI-CHIEU`. Ca ngày cũ ứng với ca 1, ca đêm cũ ứng với ca 3.
- Ngày ký hợp đồng cố định (2024–2026, cả trước và sau các mốc 01/01/2026, 01/07/2026); ngày vận hành (hạn bảo lãnh, kiểm định, thuê máy, điều động, đóng thầu) dạng `HOM_NAY±n`.
- Tiền: thành tiền mỗi dòng làm tròn HALF_UP đến 1 đồng; giá hợp đồng, giá từng phần, phần liên danh, giao thầu đều bằng đúng tổng dòng. Mã hiệu công việc `GLC.xxx` là mã tự đặt.
- Trường `tinhHuong` và `kichBan` của dự án ghi các "chuyện để xem" (chậm tiến độ, nợ quá hạn, vượt chi phí, vượt định mức…) cho các việc nạp vận hành và tiền dùng.
- Bài kiểm thử: `tests/server/fake-company-data.test.ts`.

**Nạp bộ công ty giả lập (việc GL-3).** Cùng lệnh nạp ở trên (`npm run seed:gia-lap -w app/server` hoặc `node dist/seed/cli.js`), sau bộ M1 và bộ toàn chuỗi:

- Nạp **từng phần, có giới hạn thời gian**: mỗi lần chạy tối đa `SEED_CONG_TY_GIAY` giây (mặc định 180). Phần đang làm thì làm cho xong, hết giờ thì không bắt đầu phần mới; lần cập nhật sau nạp tiếp. Lần nào cũng nạp ít nhất một phần. Đã nạp đủ thì lần sau bỏ qua trong vài giây. Đặt `SEED_CONG_TY=khong` để tắt hẳn bộ này.
- 25 phần theo thứ tự: `khung:doi-tac`, `khung:nguoi-dung` (cả hạn mức ngân hàng), `khung:vat-tu`, `khung:nhan-cong` (tổ đội, công nhân, đơn giá công), `khung:may` (máy và đơn giá giờ máy của 368), rồi `du-an:<mã>` cho 20 dự án (dự án, giao vai trò theo dự án, mời tài khoản ngoài, gói thầu, hạng mục, hợp đồng nhận thầu và BOQ, liên danh, giao thầu, bảo lãnh, tạm ứng, nhân sự chủ chốt). Dự án đang dự thầu chỉ có gói thầu, hạng mục và bảo lãnh dự thầu (bảng khối lượng mời thầu dùng khi có phân hệ đấu thầu).
- Phần đã nạp ghi ở `AppSetting` khóa `seed.congTyGiaLap`. Chạy lại không nhân đôi: phần danh mục bỏ qua mã đã có; phần dự án bị ngắt giữa chừng (dự án đã có nhưng chưa đánh dấu) thì không nạp lại, lệnh in cảnh báo "dở dang".
- Danh mục nghề và loại máy là cấu hình của 368: lệnh nạp chỉ **thêm** tên còn thiếu (ví dụ "Thợ khoan cọc", "Máy rải"), không xóa, không đổi tên mục đã có.
- Trên máy sạch, cả bộ khung nạp khoảng 40 giây. Bài kiểm thử: `tests/server/fake-company-load.test.ts`.
- **Phần vận hành lõi (việc GL-4)**, 13 phần nối sau bộ khung: `van-hanh:kho-tong`, rồi `van-hanh:<mã>` cho 12 dự án có kho công trình (11 đang thi công, 1 tạm dừng). Mỗi dự án: kho công trình; điều động tổ đội, máy (2 điều động cố ý trùng lịch lưu ở trạng thái kế hoạch để bảng điều phối có ô đỏ); hợp đồng thuê máy (3 máy sắp đến hạn trả; 3 máy thuê nằm không đưa về dự án có tình huống "máy thuê nằm không"); kiểm định máy (lần gần nhất một năm trước hạn, vài máy sắp hết hạn); **nhật ký theo ca** đến hôm qua — ca 1 đủ số ngày của kịch bản (33–90 ngày), các ca khác 30 ngày gần nhất; kỹ thuật hiện trường lập, chỉ huy trưởng xác nhận, ngày cuối còn chờ xác nhận (dự án có tình huống "nhật ký chờ xác nhận": 3 ngày cuối). Khối lượng nhật ký lấy các dòng BOQ phần việc của 368 theo thứ tự, đủ để giá trị thực hiện bằng tỷ lệ thực tế của kịch bản. Ba dự án chưa có tài khoản kỹ thuật hiện trường trong tệp (HP-01, QN-01, LC-01) nên chưa có nhật ký (việc GL-4e).
- **Tiến độ và dự toán nội bộ (việc GL-4b)**, 11 phần `tien-do:<mã>` cho dự án đang thi công, nối sau: bản tiến độ đang dùng gắn hợp đồng, mỗi công việc là một hạng mục có dòng BOQ phần việc của 368 (gắn toàn bộ dòng của hạng mục, nên % thực tế lấy từ nhật ký đã xác nhận); thời lượng tỷ lệ với giá trị và mọi công việc đã qua cùng một phần thời lượng, nên % kế hoạch của dự án bằng tỷ lệ kế hoạch của kịch bản (cách dựng cho dữ liệu giả, không phải tiến độ thật). Baseline 0 chỉ huy trưởng chụp, giám đốc dự án duyệt. Dự án có tình huống "nguy cơ trễ mốc" (HT-01) có mốc hợp đồng 20 ngày nữa mà mốc tiến độ muộn hơn 15 ngày. Dự toán nội bộ đã duyệt theo hạng mục cấp 1 × vật liệu 50%, nhân công 14%, máy 16%, chi phí chung 6% của phần tự làm, cộng một dòng thầu phụ bằng tổng giao thầu. Dự án vượt chi phí (NA-03) có một bút toán vật liệu vượt 8% dự toán của hạng mục đầu tiên.
- **Chấm công, ca máy, nhiên liệu, bảo dưỡng, sửa chữa (việc GL-4c)**, nối sau: phần `cham-cong:may` (phòng thiết bị toàn công ty) ghi số đồng hồ ban đầu cho máy của 368 đo theo giờ, lập kế hoạch bảo dưỡng riêng cho mọi máy của 368 (250 giờ máy hoặc 90 ngày — chu kỳ do phần mềm chọn cho dữ liệu giả; vài máy chạy quá chu kỳ nên phần mềm tự tạo lệnh bảo dưỡng), báo hỏng và đưa vào sửa 3 máy `trangThai: DANG_SUA` (máy chuyển "đang sửa" qua lệnh sửa chữa); rồi 12 phần `cham-cong:<mã>`: 14 ngày có nhật ký gần nhất, mỗi ca × mỗi tổ đang điều động một thẻ (dự án nhiều ca thì công nhân của tổ chia vào các ca, một người một ca một ngày; 8 giờ thường phân bổ vào đúng dòng công việc nhật ký đã ghi cùng ca), máy đang điều động ghi giờ chạy, giờ chờ có lý do, số đồng hồ nối tiếp; kỹ thuật hiện trường lập, chỉ huy trưởng duyệt nên sổ chi phí tự ghi nhân công (tổ theo công) và ca máy (máy của 368); GLC-TH-01 còn thẻ 2 ngày cuối chờ duyệt; nhiên liệu đổ ngoài theo tuần ≈ định mức × giờ chạy. Máy thuê nằm không không có giờ chạy. Dự án chưa có nhật ký (GLC-HP-01, GLC-QN-01, GLC-LC-01, GLC-QB-01) chưa có thẻ.
- **Kho (việc GL-4d)**, 12 phần `kho:<mã>` nối sau: định mức vật tư theo dòng BOQ phần việc của 368 (mỗi loại công việc một vật tư chính, định mức do phần mềm chọn cho dữ liệu giả — không phải định mức nhà nước); dự án có nhật ký đã xác nhận: tối đa 4 cặp dòng BOQ – vật tư, vật tư thứ nhất đi đường mua (chỉ huy trưởng đề xuất, giám đốc dự án duyệt; phòng vật tư lập đơn mua dưới 400 triệu trước thuế để chỉ cần một cấp duyệt; nhập kho theo đơn mua), phần còn lại nhập kho tổng (tồn chuyển sang phần mềm) rồi điều chuyển về công trình, xuất cho hạng mục 90% lượng được phép đến nay; GLC-NA-03 có một lần xuất lũy kế 103% (mức cảnh báo); GLC-LC-01 (chưa có nhật ký) có phiếu xuất nháp vượt ngưỡng cần duyệt, có giải trình, chờ giám đốc dự án duyệt; GLC-NA-04 còn một đề xuất chờ duyệt; dự án chưa có nhật ký chỉ có vật tư chuyển về, chưa xuất. Kho tổng và dự án không có thủ kho trong tệp thì tài khoản nạp ghi phiếu thay. Đơn giá mua theo nhóm vật tư là số giả.
- **Bổ sung cho máy đã nạp từ trước (việc GL-4e)**: tệp có thêm tài khoản kỹ thuật hiện trường `kt.hp01.gialap`, `kt.qn01.gialap`, `kt.lc01.gialap` (mọi dự án đang thi công đều có nhật ký, chấm công; nạp mới thì có ngay ở các phần vận hành). Máy đã nạp trước đó chạy thêm 13 phần nối sau: `bo-sung:tai-khoan` (tạo tài khoản còn thiếu, gán vai trò theo dự án còn thiếu — không đổi, không xóa cái đã có) rồi `bo-sung:<mã>` (dự án có kỹ thuật hiện trường mà chưa có nhật ký thì nạp nhật ký theo ca, rồi thẻ chấm công – ca máy nếu chưa có). Kho của ba dự án này trên máy đã nạp vẫn như lúc chưa có nhật ký (chỉ có vật tư chuyển về).
- **Tiến độ nhập từ Microsoft Project (việc GL-4f)**, 2 phần `tien-do-msp:<mã>` cho dự án có `kichBan.nhapTienDoTuMsp` (NA-01, HT-01), nối sau: lệnh nạp dựng tệp XML Microsoft Project giả lập từ hạng mục – BOQ của dự án (mỗi hạng mục một việc tóm tắt, mỗi dòng BOQ phần việc của 368 một việc con chia đều khoảng ngày của hạng mục ở bản đang dùng, nối FS; mã WBS ghép đường dẫn mã hạng mục vì hai cầu trùng mã M1, T1…), rồi chỉ huy trưởng nhập qua đúng API nhập tiến độ (xem trước rồi ghi). Bản nhập để nháp, có baseline 0 nháp, không gắn dòng khối lượng; bản đang dùng của GL-4b giữ nguyên. Tệp gốc lưu ở lần nhập, tải lại được.
- **Phần tiền (việc GL-5)**, 11 phần `tien:<mã>` cho dự án đang thi công, nối sau: phòng hợp đồng đề xuất quy định áp dụng của hợp đồng, pháp chế xác nhận (PL-13); khoảng ngày có nhật ký đã xác nhận chia đều thành số kỳ của kịch bản, mỗi đợt một biên bản nghiệm thu công việc (khối lượng đúng bằng nhật ký đã xác nhận, chỉ huy trưởng duyệt nội bộ) và một kỳ thanh toán (dòng trọn gói theo tỷ lệ lũy kế nhật ký). Các kỳ trừ hai kỳ cuối đã chốt và có hóa đơn GTGT; kỳ áp chót đã gửi chờ chủ đầu tư; kỳ cuối chờ giám đốc dự án duyệt. Dự án không nợ quá hạn thu đủ các kỳ đã chốt; NA-02, HP-01, LC-01 thu 50% kỳ 1, các kỳ chốt sau chưa thu (hạn theo văn bản đề nghị giả lập khi hạn hợp đồng chưa qua) nên có nợ quá hạn. Nhà cung cấp: việc GL-5c (dưới); thầu phụ, chi phí khác, phát sinh, hồ sơ: các việc GL-5c2, GL-5c3, GL-5d.
- **Phần tiền dự án không có nhật ký (việc GL-5b)**, 5 phần `tien:<mã>` nối sau (NA-05, NB-01 hoàn thành bảo hành; HT-02, SL-01 quyết toán; QB-01 tạm dừng): nghiệm thu theo bảng khối lượng — hoàn thành/quyết toán 100% khối lượng hợp đồng từ ngày hiệu lực đến hết thời hạn hợp đồng, QB-01 22% đến lúc dừng (35% thời hạn); khối lượng chia đều cho số kỳ của kịch bản, làm tròn 3 chữ số lẻ để tổng tiền đúng bằng giá hợp đồng. Mọi kỳ đã chốt, có hóa đơn. Người lập hồ sơ là chỉ huy trưởng, kỹ thuật hiện trường của dự án đang thi công cùng cụm giám đốc dự án (được gán thêm vai trò ở dự án đã đóng). Thu đủ, trừ HT-02 kỳ cuối mới thu 50% (nợ quá hạn). NA-05, NB-01 đã xác nhận hoàn trả tiền giữ lại (đã nộp bảo lãnh bảo hành); HT-02, SL-01 còn giữ lại chờ quyết toán.
- **Nhà cung cấp (việc GL-5c)**, 11 phần `tien-ncc:<mã>` nối sau (dự án có kho công trình và nhật ký, tức có đơn mua nhập kho ở GL-4d): mỗi đơn mua đã duyệt một hóa đơn GTGT đúng số lượng đã nhập, đơn giá, thuế suất của đơn (khớp ba chiều), ngày hóa đơn 3 ngày sau ngày đơn; kế toán nhập, kế toán trưởng duyệt trả; chi trả đủ 7 ngày sau hóa đơn (hạn 30 ngày). NA-01 (tình huống nhà cung cấp chờ trả): hạn 5 ngày, đã qua, chưa chi.

## Tiến độ: tệp XML mẫu của Microsoft Project (`docs/48`, việc M12-2)

- `tien-do-mau-msp.xml`: tệp **tự soạn** theo định dạng XML công khai mà Microsoft Project lưu ra, để thử bộ đọc tiến độ. Không lấy từ tệp thật của 368; tên việc, ngày, chi phí đều là giả.
- 7 công việc (2 việc tóm tắt, 4 công việc, 1 mốc) của mố M1 và trụ T1, tháng 11/2026; 6 liên kết việc trước đủ các kiểu FS, SS, FF, có độ trễ +2 và −1 ngày; baseline 0 ở 5 việc.
- Cố ý có một dòng tổng của dự án, một dòng trống, một lịch, hai nguồn lực, hai dòng phân công và một khoản chi phí: phần mềm phải bỏ qua và báo rõ.
