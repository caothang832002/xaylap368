# Bộ dữ liệu giả lập "công ty đầy đủ" cho bản chạy thử

Yêu cầu của anh Cao Thắng (28/11/2026): bản chạy thử 368.bonben.us đang ít dự án. Cần dữ liệu đông như một công ty thật **khoảng 100 người, 20 dự án cầu đường, làm 3 ca, đủ các loại hợp đồng và nguồn vốn, ở nhiều địa phương**, có vật liệu, nhân công, máy. Mục đích: lãnh đạo 368 xem thấy phần mềm "chạy như thật". Việc GL-1 đến GL-6 trong `docs/01` làm theo tệp này, **ưu tiên trước mọi việc khác**.

## 1. Ràng buộc bắt buộc
- **Toàn bộ là giả** (CLAUDE.md): tên người, công ty, chủ đầu tư, ngân hàng tự đặt. Chủ đầu tư và tổ chức đều có chữ "giả lập" trong tên. Mã số thuế bắt đầu `00`. Không số căn cước, số điện thoại, số tài khoản. Địa danh tỉnh, huyện thật được dùng, tên công trình tự đặt.
- **Sinh bằng tập lệnh có hạt giống cố định** (`data/gia-lap/tao-cong-ty-gia-lap.mjs` → `data/gia-lap/cong-ty-gia-lap.json`): chạy lại ra đúng kết quả cũ. Ngày tính tương đối theo ngày nạp (kiểu `HOM_NAY-n`), để dữ liệu luôn "đang diễn ra".
- **Nạp qua API bằng đúng vai trò** như bộ M1 và bộ toàn chuỗi, để mọi quy tắc nghiệp vụ và phân quyền được áp. Không ghi thẳng vào cơ sở dữ liệu, trừ tài khoản nạp như hiện có.
- **Không làm bản chạy thử ngừng lâu.** Tập lệnh cập nhật trên máy chạy thử gọi `dist/seed/cli.js` lúc ứng dụng đang tắt (luồng A không được sửa `deploy/`). Vì vậy bộ lớn phải nạp **từng phần, có giới hạn thời gian**: mỗi lần chạy nạp tối đa khoảng 3 phút (đặt bằng biến, mặc định 180 giây), đánh dấu phần đã nạp (theo mã dự án, mã giai đoạn), lần cập nhật sau nạp tiếp. Đã nạp đủ thì lần chạy sau bỏ qua trong vài giây. Đặt `SEED_CONG_TY=khong` để tắt hẳn bộ lớn.
- Không động vào bộ M1 và bộ toàn chuỗi đang có (dự án `GL-CAU-01` giữ nguyên làm dự án trình diễn chính). Bài kiểm thử cũ phải còn đạt.
- Không bật quy tắc CHAN nào. Không đổi trạng thái đối chiếu của quy tắc pháp lý nào. Chỗ nào cần "pháp chế xác nhận" để chuỗi chạy thì làm như bộ toàn chuỗi đã làm (chỉ trên dự án giả lập).

## 2. Công ty
- **Khoảng 100 cán bộ nhân viên.**
  - Ban giám đốc 4.
  - Khối văn phòng khoảng 26: kế hoạch – kỹ thuật, hợp đồng, tài chính – kế toán, vật tư – thiết bị, tổ chức – hành chính, pháp chế, an toàn.
  - Khối công trường khoảng 70: mỗi dự án đang thi công có chỉ huy trưởng, 1–3 kỹ thuật, thủ kho, an toàn; một số người phụ trách 2 dự án gần nhau.
  - Khoảng 45 người có tài khoản phần mềm theo đúng vai trò đang có. Mỗi vai trò có ít nhất một tài khoản dạng `*.gialap`. Có cả tài khoản phụ trách nhiều dự án và tài khoản chỉ xem một dự án.
- **Công nhân:** khoảng 25 tổ đội, 250–350 công nhân. Gồm tổ của 368 (biên chế, ghi chi phí theo công), tổ khoán và tổ của thầu phụ (không ghi chi phí theo công). Nghề: nề, bê tông, cốt thép, cốp pha, lái máy, phụ, khoan cọc, hàn, điện. Bậc thợ khác nhau, đơn giá công nội bộ có hiệu lực theo ngày.
- **Ba ca:** ca 1 (6–14 giờ), ca 2 (14–22 giờ), ca 3 (22–6 giờ). Khoảng 5 dự án làm 3 ca (đổ bê tông khối lớn, cọc khoan nhồi, thảm đêm trong đô thị), còn lại 1–2 ca. Nếu mô hình dữ liệu hiện chỉ có ca ngày và ca đêm, thêm danh mục ca là **cấu hình** (tên, giờ bắt đầu – kết thúc, hệ số làm đêm) cho nhật ký và chấm công. Giữ tương thích dữ liệu cũ: ca ngày ứng với ca 1, ca đêm ứng với ca 3. Hệ số làm đêm, tăng ca là giá trị cấu hình, ghi `CHUA-DOI-CHIEU` với quy định lao động, không tự đặt mức theo trí nhớ.
- **Máy:** khoảng 60 máy của 368, gồm máy đào, máy ủi, lu rung, lu bánh lốp, máy rải, ô tô tự đổ, cần cẩu, máy khoan cọc nhồi, trạm trộn, máy phát, xe bồn, máy bơm bê tông. Thêm khoảng 15 máy thuê ngoài, trong đó vài máy **đang nằm không** và vài máy **sắp đến hạn trả**. Có giờ máy, nhiên liệu, bảo dưỡng, kiểm định (vài máy sắp hết hạn kiểm định), điều động giữa các dự án, trùng lịch một hai chỗ để bảng điều phối có ô đỏ.
- **Vật liệu:** danh mục khoảng 120 vật tư cầu đường: xi măng các loại, thép theo đường kính, cáp dự ứng lực, gối cầu, khe co giãn, đá các cỡ, cát, cấp phối, nhựa đường, bê tông nhựa, phụ gia, cọc, ống cống, biển báo, sơn kẻ đường. Kho công trường mỗi dự án đang thi công, một kho tổng. Có nhập, xuất, chuyển kho, tồn. Vài vật tư vượt định mức ở mức cảnh báo, một vài ở mức chặn chờ giải trình.
- **Đối tác:** khoảng 15 chủ đầu tư hoặc ban quản lý dự án, 10 thầu phụ, 20 nhà cung cấp, 3 ngân hàng, 2 đơn vị tư vấn giám sát (tất cả tên giả), 3 nhà thầu liên danh.

## 3. Hai mươi dự án
- **Địa bàn:** Nghệ An (nhiều nhất), Hà Tĩnh, Thanh Hóa, Quảng Bình, Hà Nội, Hải Phòng, Quảng Ninh, Ninh Bình, Lào Cai, Sơn La, Điện Biên, Bắc Giang, Đắk Lắk, Quảng Trị và một hai tỉnh khác. Mỗi dự án có địa điểm, lý trình, tọa độ gần đúng.
- **Loại công trình:** cầu dầm bê tông dự ứng lực, cầu dầm thép liên hợp, cầu vượt nút giao, cầu dân sinh, đường cấp III–IV miền núi, đường đô thị, nâng cấp quốc lộ, đường cao tốc (một gói nhỏ), cải tạo mặt đường, kè chống sạt lở, hầm chui dân sinh, cống hộp.
- **Giai đoạn:** 2 đang dự thầu, 2 mới ký chưa khởi công, 11 đang thi công (vài dự án chậm, một dự án vượt chi phí), 1 tạm dừng chờ mặt bằng, 2 đã hoàn thành đang bảo hành, 2 đang quyết toán.
- **Loại giá hợp đồng:** đủ cả trọn gói, đơn giá cố định, đơn giá điều chỉnh, theo thời gian và hỗn hợp nhiều phần.
- **Hình thức:** 368 đứng đầu liên danh, 368 là thành viên liên danh, 368 làm thầu phụ cho tổng thầu khác, một hợp đồng thiết kế – thi công, một hợp đồng EPC nhỏ.
- **Nguồn vốn:** đầu tư công (ngân sách trung ương, ngân sách địa phương, vốn vay ODA hoặc vay ưu đãi nước ngoài), PPP (BOT), vốn nhà nước ngoài đầu tư công, tư nhân, hỗn hợp. Nếu trường nguồn vốn hiện chỉ có 4 giá trị, thêm **nguồn vốn chi tiết** là danh mục cấu hình gắn với nhóm hiện có. Quy tắc pháp lý theo nguồn vốn giữ nguyên trạng thái `CHUA-DOI-CHIEU`.
- **Quy mô:** giá trị hợp đồng từ 8 tỷ đến 900 tỷ đồng (phần của 368). Dự án lớn có 150–400 dòng khối lượng, dự án nhỏ 30–60 dòng.
- **Ngày ký:** trải từ 2024 đến 2026, cả trước và sau các mốc chuyển tiếp pháp lý đã có trong bộ quy tắc, để thấy hai chế độ áp dụng.
- **Mỗi dự án đang thi công có đủ:** hạng mục có lý trình, bảng khối lượng, tiến độ có baseline (một vài dự án nhập từ tệp Microsoft Project mẫu), dự toán nội bộ, hợp đồng giao thầu, tạm ứng và bảo lãnh (vài bảo lãnh sắp hết hạn), nhật ký 30–90 ngày gần nhất (dự án nhỏ ít hơn), chấm công và ca máy, nghiệm thu, 2–8 kỳ thanh toán ở các trạng thái khác nhau, hóa đơn, thu tiền (có khoản chậm thu), phát sinh và gia hạn ở các trạng thái, đề trình, tồn tại hiện trường, hồ sơ chất lượng, đề xuất vật tư, đơn mua, nhập, xuất, chi phí.

## 4. Dữ liệu phải tạo ra bức tranh "có chuyện để xem"
Tổng quan lãnh đạo phải có đủ các tình huống sau:
- vài dự án chậm tiến độ, một dự án nguy cơ trễ mốc hợp đồng, một dự án vượt chi phí ở một khoản mục;
- chủ đầu tư còn nợ quá hạn ở vài dự án; nhà cung cấp chờ trả;
- bảo lãnh và kiểm định sắp hết hạn; máy thuê nằm không;
- nhật ký còn chờ xác nhận; thẻ chấm công chờ duyệt;
- phát sinh chờ chủ đầu tư chấp thuận; đề xuất vật tư chờ duyệt.

Số liệu tiền phải **khớp nhau** giữa các màn hình: nghiệm thu, đề nghị thanh toán, thu tiền, công nợ và dòng tiền. Tiền là số nguyên đồng, làm tròn theo hợp đồng.

## 5. Kiểm tra
- Bài kiểm thử sinh dữ liệu: cùng hạt giống ra cùng tệp; không có chuỗi giống số căn cước, số điện thoại hay số tài khoản; mã số thuế đều bắt đầu `00`; mọi tên tổ chức có "giả lập".
- Bài kiểm thử nạp trên cơ sở dữ liệu thử:
  - nạp hết qua nhiều lần chạy có giới hạn thời gian thì ra đủ 20 dự án;
  - chạy lại không nhân đôi;
  - các con số tổng ở tổng quan lãnh đạo khớp với tổng tính từ tệp.
- Cập nhật `data/gia-lap/README.md` (mục mới "Công ty giả lập") và danh sách tài khoản trình diễn theo vai trò trong `docs/50-mot-ngay-lam-viec.md`. Mật khẩu vẫn lấy từ `SEED_PASSWORD`, không ghi mật khẩu vào kho.
- **GY-0005 (18/12/2026):** mỗi tài khoản ngoài của tệp có một phần nạp riêng nối sau cùng (`tai-khoan-ngoai:<tên đăng nhập>`). Máy đã nạp dự án từ trước khi tệp có thêm tài khoản (ví dụ `nhacungcap.na01.gialap`) thì lần nạp tới mời tài khoản còn thiếu bằng API mời; tài khoản đã có giữ nguyên.
