# GD-25b: đối chiếu tài liệu kiểm thử với dữ liệu giả lập và giao diện

Nguồn: góp ý GY-0003, GY-0004, GY-0005 (18/12/2026, gửi bằng tài khoản `phapche.gialap` trên 368.bonben.us) về tài liệu
"Hướng dẫn kiểm thử và tập trình diễn phần mềm Xây lắp 368" (bản 11/12, rev 24).

Cách đối chiếu: từng tài khoản, dự án, tên mục, thẻ, nút mà tài liệu nhắc tới được so với (a) tệp `data/gia-lap/cong-ty-gia-lap.json`
và bộ nạp `app/server/src/seed/`, (b) bản sao CSDL cục bộ `xl368video` (nạp từ bản seed 15/12, gần giống demo) chạy qua API bằng chính
các tài khoản trong tài liệu, (c) tên thật trên giao diện `app/web`. Không đọc được CSDL của demo; chỗ nào chỉ demo mới lệch thì ghi rõ.

## 1. Nguyên nhân chung

1. **Người thử dùng bộ tài khoản khác tài liệu.** Ảnh và nội dung góp ý cho thấy các bài được thử bằng tài khoản của bộ dữ liệu M1
   (`ktt.gialap`, `ketoan.gialap`, `gdda.gialap`, `cht.gialap`, `phapche.gialap`), là bộ của dự án mẫu **GL-CAU-01**. Tài liệu dùng bộ
   công ty giả lập (`tgd.cty.gialap`, `ktt.cty.gialap`, `ketoan.tonghop.gialap`, `gdda.cum1.gialap`, `cht.na01.gialap`, `kt.na01.gialap`…).
   Tài khoản M1 cấp dự án chỉ có GL-CAU-01 nên "không có NA-01, NA-04". Cần một dòng cảnh báo trong tài liệu.
2. **Tài khoản `nhacungcap.na01.gialap` thật sự thiếu trên demo** (GY-0005): thêm vào tệp ngày 05/12 (M8-10), sau khi demo đã nạp
   phần dự án GLC-NA-01. Tài khoản ngoài chỉ được tạo ở phần `du-an:<mã>`, phần bù `bo-sung:tai-khoan` chỉ lo tài khoản trong công ty,
   nên tài khoản này chưa bao giờ được tạo. Đã sửa (mục 3).
3. **Một số bước tài liệu giao cho vai trò không có quyền** (kế toán lập nhật ký, giám đốc lưu mẫu nhật ký, gán người). Đây là đúng chính
   sách quyền hiện có, giữ nguyên; sửa tài liệu.

## 2. Bảng lệch

| # | Tài liệu ghi | Thực tế (dữ liệu / giao diện) | Loại | Xử lý |
|---|---|---|---|---|
| 1 | `nhacungcap.na01.gialap`, GLC-NA-01, "Gửi báo giá, xem đơn mua" | Có trong tệp; thiếu trên demo (lý do ở mục 1.2). Yêu cầu báo giá của NA-01 (GL-8a) đã đóng, nhà cung cấp không còn yêu cầu nào để gửi báo giá | Dữ liệu thiếu | Sửa bộ nạp: phần bù `bo-sung-gd25b:cong-ty` |
| 2 | `tvgs.na01.gialap`, `cdt.na01.gialap` | Có từ GL-1 (28/11), tạo cùng dự án; có ở `xl368video`, đăng nhập được | Khớp | Phần bù cũng tạo nếu demo thiếu |
| 3 | `thukho.na01.gialap` (người thử: "không có tài khoản thủ kho") | Có từ GL-1, vai trò THU_KHO ở GLC-NA-01; đăng nhập được ở `xl368video` | Khớp dữ liệu | Phần bù tài khoản trong công ty (`addMissingAccounts`) chạy trước phần GD-25b, tạo nếu demo thiếu. Tài liệu: ghi rõ tên |
| 4 | GLC-NA-04 (người thử: "không có dự án NA-04") | Có; `gdda.cum1.gialap` thấy NA-01…NA-05, có 1 đề xuất vật tư NA-04 trong "Chờ tôi duyệt" | Khớp | Do dùng `gdda.gialap` (chỉ GL-CAU-01) |
| 5 | `ketoan.tonghop.gialap` toàn công ty | Có, KE_TOAN toàn công ty, thấy GLC-NA-01 | Khớp | Tài liệu: nói rõ không dùng `ketoan.gialap`, `ktt.gialap` |
| 6 | Bài 1.2: "Bấm vào số phải thu quá hạn → Ra bảng công nợ" | Thẻ tên **"Phải thu đã quá hạn"**, bấm vào mở **Nhắc hạn**. Bảng theo dự án: thẻ "Công nợ phải thu theo chủ đầu tư" (bấm thanh mở sổ công nợ dự án) hoặc "Toàn bộ chỉ số và bảng số liệu theo từng dự án" → bảng "Tiền theo từng dự án", cột "Phải thu quá hạn" (`xl368video`: NA-02, HP-01, LC-01, HT-02, GL-CAU-01) | Tài liệu sai | Sửa tài liệu |
| 7 | Bài 1.3: Điều hành có "phát sinh chờ chấp thuận (HT-01)", "vượt chi phí (NA-03)" | Không có tên "phát sinh chờ chấp thuận" ở Điều hành. "Việc cần xử lý" hiện tối đa 30 việc toàn công ty (Hạn thanh toán, Hóa đơn chưa lập, Mốc hợp đồng); lọc dự án GLC-NA-03 mới có thẻ nhãn **"Chi phí"** "…VL Vật liệu đã vượt dự toán". Phát sinh chỉ thành việc ở Điều hành khi gửi quá 30 ngày chưa có quyết định; HT-01 chưa tới. Tên "Phát sinh chờ chấp thuận (đồng)" là cột của bảng "Việc cần theo dõi theo từng dự án" ở Tổng quan | Tài liệu sai | Sửa tài liệu |
| 8 | Bài 2.1: kt.na01 → Nhật ký: "Lịch nhật ký các ngày trước" | Nhật ký mở thẻ **"Của tôi"** (chỉ nhật ký mình lập). Lịch ở thẻ **"Lịch"**. NA-01 có 101 nhật ký đã xác nhận, 3 chờ xác nhận ngày cuối | Tài liệu thiếu tên thẻ | Sửa tài liệu |
| 9 | Bài 2 làm bằng tài khoản kế toán (GY-0003, GY-0004): "lập nhật ký báo không có quyền" | Kế toán, kế toán trưởng không có quyền lập nhật ký — đúng chính sách. Nhưng thẻ "Của tôi" trống vẫn bảo "Bấm 'Lập nhật ký hôm nay'" (nút đã ẩn), thẻ "Lệnh dừng" trống hiện nút "Lập nhật ký hôm nay" cho mọi người → bấm vào báo không có quyền | Lỗi giao diện nhỏ | **Đã sửa** (mục 4) |
| 10 | Bài 2.4: cht.na01 → "Chờ tôi duyệt" có nhật ký | "Chờ tôi duyệt" không gồm nhật ký (23 loại, không có nhật ký). Nhật ký chờ xác nhận hiện ở **Hôm nay → nhóm "Tôi duyệt"** (mục "Nhật ký … chờ xác nhận") và **Nhật ký → thẻ Lịch** | Tài liệu sai | Sửa tài liệu |
| 11 | Bài 3.3: thukho → Vật tư kho → Nhập, xuất → Truy vết | Có thẻ, có khối "Truy vết nguồn gốc vật tư" | Khớp | — |
| 12 | Bài 4.2–4.4: kỳ "đã gửi chủ đầu tư", "chờ giám đốc dự án duyệt", thẻ Tổng hợp | Nhãn trên giao diện: **"Đã gửi"**, **"Chờ duyệt"**, "Đã chốt". Trang Thanh toán phải **chọn hợp đồng** trước. Kỳ có thẻ **"Tổng hợp"**. NA-01 hợp đồng 01/2025/HĐXD-GLC: kỳ 1, 2 Đã chốt; kỳ 3 Đã gửi; kỳ 4 Chờ duyệt | Tài liệu thiếu bước | Sửa tài liệu |
| 13 | Bài 4.4: gdda "kỳ chờ duyệt" | `gdda.cum1.gialap` → Chờ tôi duyệt có 12 kỳ thanh toán NA-01…NA-04 | Khớp | Do dùng `gdda.gialap` |
| 14 | Bài 6: HT-01 có phát sinh, gia hạn "Đã gửi" | Có PS-001, GH-002 "Đã gửi" | Khớp | — |
| 15 | Tổng quan dự án → "Khởi tạo dự án" → "Gán người theo vai trò dự án" (giám đốc bấm ra Nhật ký truy cập) | Bước mở #/quan-tri/nguoi-dung; ban giám đốc không có thẻ "Người dùng" nên trang lặng lẽ mở thẻ đầu tiên được xem (Nhật ký truy cập). Gán người là việc của Quản trị | Lỗi giao diện nhỏ + tài liệu | **Đã sửa**: trang báo rõ không có quyền (mục 4). Bước này: tài khoản `quantri` |
| 16 | "Mẫu nhật ký và thành phần ký nghiệm thu" báo không có quyền với giám đốc | Bước mở trang lập nhật ký của dự án; giám đốc không lập nhật ký — đúng chính sách | Đúng chính sách | Sửa tài liệu: bước này của chỉ huy trưởng (`cht.na01.gialap` có quyền sửa mẫu nhật ký và cấu hình nghiệm thu; khi đã lưu mẫu nhật ký, nút của bước mở Nghiệm thu → thẻ Cấu hình) |
| 17 | Điều hành: mở một việc rồi không quay lại được | Nút "Mở" chuyển trang; quay lại bằng nút Back của trình duyệt | Góp ý dễ dùng | Ghi lại, không sửa ở GD-25b |

## 3. Đã sửa trong dữ liệu giả lập (bộ nạp)

Phần nạp mới `bo-sung-gd25b:cong-ty` (`app/server/src/seed/fake-company-gd25b.ts`, gọi từ `fake-company-loader.ts`), xếp vào nhóm phần
GL-8 trở đi nên máy đã nạp xong vẫn nạp phần này ở lượt cập nhật sau; trước nó, phần bù tài khoản trong công ty (`addMissingAccounts`) cũng
chạy. Chỉ thêm, không xóa, không đổi dữ liệu đã có; chạy lại không tạo trùng.

1. Tài khoản ngoài có trong tệp mà CSDL chưa có, dự án đã có → mời bằng `POST /tai-khoan-ngoai` (một dự án, gắn đối tác), mật khẩu là mật
   khẩu giả lập của lệnh nạp (`SEED_PASSWORD`, không ghi trong kho). Trên demo: `nhacungcap.na01.gialap` (đối tác GLC-NCC-01).
2. Nhà cung cấp có tài khoản ngoài → một yêu cầu báo giá đang nhận ở dự án được mời (GLC-NA-01), mời qua cổng nhà cung cấp, hạn nhận 14 ngày
   sau lượt nạp. Đề xuất vật tư gốc do chỉ huy trưởng lập, giám đốc dự án duyệt; phòng vật tư lập và gửi yêu cầu báo giá. Số liệu giả.

Bài kiểm thử: `tests/server/fake-company-gd25b.test.ts`.

## 4. Đã sửa trong phần mềm (giao diện, không đổi quyền)

- `DiaryProjectPage`: thẻ "Của tôi" trống với người không lập nhật ký thì báo "Thẻ này chỉ có nhật ký do chính bạn lập" kèm nút "Mở thẻ
  Lịch"; thẻ "Lệnh dừng" trống chỉ hiện nút "Lập nhật ký hôm nay" với người có quyền lập nhật ký, lời nhắc "form phía trên" chỉ khi có form.
- `AdminPage`: mở thẳng một thẻ Quản trị không có quyền thì hiện lời báo "Bạn không có quyền dùng phần … của Quản trị…" thay vì lặng lẽ
  mở thẻ khác.

Bài kiểm thử: `tests/web/diary-gd25b.test.tsx`.

## 5. Đề xuất sửa tài liệu kiểm thử (người điều phối sửa trên Claude Docs)

1. **Phần "Chuẩn bị trước khi thử", ngay trên bảng tài khoản**, thêm: "Chỉ dùng đúng tên đăng nhập trong bảng dưới (bộ công ty giả lập,
   dự án GLC-…). Các tài khoản không có phần đơn vị như `ktt.gialap`, `ketoan.gialap`, `gdda.gialap`, `cht.gialap`, `phapche.gialap` là của
   dự án mẫu GL-CAU-01, không thấy GLC-NA-01 hay GLC-NA-04."
2. **Bảng tài khoản**: dòng Kế toán ghi "`ketoan.tonghop.gialap` (không phải ketoan.gialap)"; dòng Kế toán trưởng "`ktt.cty.gialap` (không
   phải ktt.gialap)"; dòng Giám đốc dự án "`gdda.cum1.gialap` (không phải gdda.gialap)"; dòng Nhà cung cấp thêm "có sau lượt cập nhật demo
   ngày 18/12 trở đi".
3. **Bài 1, bước 2**: "Bấm vào thẻ **Phải thu đã quá hạn** | Mở trang Nhắc hạn, các hạn thanh toán đã quá. Muốn xem theo dự án: kéo xuống
   thẻ **Công nợ phải thu theo chủ đầu tư** (bấm một thanh để mở sổ công nợ của dự án), hoặc mở **Toàn bộ chỉ số và bảng số liệu theo từng
   dự án** → bảng **Tiền theo từng dự án**, cột **Phải thu quá hạn** có NA-02, HP-01, LC-01, HT-02."
4. **Bài 1, bước 3**: "Điều hành | Danh sách **Việc cần xử lý** (thẻ có nhãn loại: Hạn thanh toán, Mốc hợp đồng, Tiến độ…) và bảng
   **Dự báo tiến độ**. Chọn dự án GLC-NA-03 ở ô lọc: có thẻ nhãn **Chi phí** '…Vật liệu đã vượt dự toán'." Bỏ "phát sinh chờ chấp thuận
   (HT-01)" khỏi bước này; thêm vào bài 1 một bước: "Tổng quan → Toàn bộ chỉ số và bảng số liệu theo từng dự án → bảng **Việc cần theo dõi
   theo từng dự án**, cột **Phát sinh chờ chấp thuận (đồng)** và **Gia hạn chờ chấp thuận** | GLC-HT-01 có số".
5. **Bài 2, bước 1**: "Chọn dự án GLC-NA-01 → Nhật ký → thẻ **Lịch** | Lịch nhật ký các ngày trước, ngày cuối đang chờ xác nhận. (Thẻ
   'Của tôi' chỉ có nhật ký chính mình lập.)" Thêm ghi chú: "Chỉ kỹ thuật hiện trường lập nhật ký; kế toán, giám đốc mở nhật ký chỉ để xem."
6. **Bài 2, bước 4**: "cht.na01.gialap | **Hôm nay** → nhóm **Tôi duyệt** → mục 'Nhật ký … chờ xác nhận', hoặc Nhật ký → thẻ **Lịch** →
   mở nhật ký vừa gửi → Xác nhận". Bỏ "Chờ tôi duyệt" (mục này dành cho đề xuất, đơn mua, kỳ thanh toán…, không có nhật ký).
7. **Bài 4, bước 2–4**: "Thanh toán → **chọn hợp đồng nhận thầu 01/2025/HĐXD-GLC** → danh sách kỳ | Nhãn trạng thái: Đã chốt, **Đã gửi**,
   **Chờ duyệt**"; bước 3 "Mở kỳ **Đã gửi** → thẻ **Tổng hợp**"; bước 4 "gdda.cum1.gialap → **Chờ tôi duyệt** → kỳ thanh toán GLC-NA-01
   (trạng thái Chờ duyệt) → Duyệt".
8. **Thêm mục "Khối Khởi tạo dự án"** (hoặc vào Bản đồ menu): "Trang dự án có khối Khởi tạo dự án; mỗi bước do đúng vai trò làm: **Gán người
   theo vai trò dự án** — `quantri` (Quản trị → Người dùng); **Mẫu nhật ký và thành phần ký nghiệm thu** — chỉ huy trưởng
   (`cht.na01.gialap`): lưu mẫu nhật ký ở Nhật ký thi công → thẻ Mẫu nhật ký, rồi đặt thành phần ký ở Nghiệm thu → thẻ Cấu hình. Từ GY-0004b,
   người không có quyền làm bước nào thì bước đó ghi 'Vai trò phụ trách: …' thay cho nút 'Làm bước này'."
9. **Bài 7 phần nhà cung cấp** (bảng tài khoản, dòng Nhà cung cấp, cột Dùng cho bài): "Báo giá → mở yêu cầu báo giá đang nhận của
   GLC-NA-01 (nơi giao '…hỏi giá qua cổng nhà cung cấp') → gửi báo giá; Đơn mua → xem đơn của nhà cung cấp mình."
10. **Cách ghi lỗi**: thêm "Ghi rõ tên đăng nhập đã dùng" (đã có cột) và "nếu tài khoản không thấy dự án trong bài, kiểm tra lại đúng tên
    đăng nhập trong bảng trước khi ghi lỗi".
