# Chuẩn giao diện

Bản 0.1 — 27/11/2026. Lý do: giao diện hiện tại đủ chức năng nhưng thô (chủ dự án nhận xét "xấu"). Mục tiêu: nhìn chuyên nghiệp ngang các phần mềm quản trị doanh nghiệp tốt hiện nay, dễ dùng trên máy tính bảng và điện thoại ở công trường. Tham khảo tinh thần bản mẫu AI Studio ở issue #4 (thanh menu tối bên trái, ô số liệu, bảng gọn). Không chép giao diện, logo, câu chữ của phần mềm thương mại nào (FastCons, VCI…).

## 1. Nền tảng
- Bộ biến thiết kế (CSS variables) dùng chung trong `app/web/src/theme.css`: màu, cỡ chữ, khoảng cách, bo góc, bóng đổ. Mọi màn hình dùng biến, không viết màu, cỡ chữ rời rạc.
- Bộ thành phần dùng chung trong `app/web/src/components/ui/`: Nút (chính, phụ, nguy hiểm, chỉ chữ), Ô nhập, Chọn, Ngày, Thẻ (card), Ô số liệu (KPI), Bảng, Nhãn trạng thái, Thanh thẻ (tabs), Hộp thoại, Thông báo, Ô trống (empty state), Khung tải (skeleton), Đường dẫn vị trí (breadcrumb), Phân trang.
- Không thêm thư viện giao diện nặng. Được thêm phông chữ tự lưu trữ qua npm (`@fontsource/be-vietnam-pro` hoặc `@fontsource/inter`), biểu tượng SVG nhẹ (`lucide-react`).

## 2. Nhận diện
- Màu chính xanh đậm tin cậy (khoảng #0B3D91), màu nhấn cam công trường (khoảng #F59E0B) dùng tiết kiệm; nền xám rất nhạt; chữ gần đen. Màu trạng thái: xanh lá (đạt, hiệu lực), vàng (sắp hạn, chờ), đỏ (quá hạn, lỗi), xám (nháp, hủy). Tương phản đạt WCAG AA.
- Phông Be Vietnam Pro (hiển thị tiếng Việt đẹp); cỡ thân 14–15px trên máy tính, 16px trên điện thoại; số trong bảng dùng chữ số đều (tabular) và căn phải.
- Biểu trưng tạm: chữ "368" trong khối vuông màu chính, tên "Xây lắp 368". Đặt trong cấu hình để thay khi có logo thật.

## 3. Bố cục
- Máy tính, máy tính bảng ngang: thanh menu trái màu tối, nhóm theo phân hệ (Tổng quan, Dự án, Hợp đồng, Nhật ký, Nghiệm thu, Thanh toán, Dòng tiền, Vật tư kho, Nhắc hạn, Quản trị), thu gọn được thành biểu tượng. Thanh trên: chọn dự án đang làm, ô tìm kiếm, chuông nhắc hạn (có số), tên người dùng và vai trò.
- Điện thoại: thanh dưới 4–5 mục chính (Nhật ký, Nghiệm thu, Nhắc hạn, Kho, Thêm), nút thêm nhanh nổi; vùng bấm tối thiểu 44px.
- Trang danh sách: tiêu đề + nút hành động chính bên phải; hàng lọc; bảng có tiêu đề cố định khi cuộn, cuộn ngang trên màn hình hẹp, cột tên không bị bẻ từng chữ, cột tiền căn phải dạng 1.234.567.890 đ; ô trống có hướng dẫn.
- Trang chi tiết: đầu trang có tên, trạng thái, 3–4 ô số liệu chính; thẻ nội dung bên dưới.
- Biểu mẫu: chia nhóm có tiêu đề, nhãn trên ô, báo lỗi ngay dưới ô bằng tiếng Việt, nút lưu cố định cuối màn hình trên điện thoại.

## 4. Trang đăng nhập
Nửa trái ảnh hoặc hình minh họa công trình cầu đường (tự vẽ SVG hoặc ảnh không bản quyền, để trong kho), nửa phải khung đăng nhập có biểu trưng; trên điện thoại chỉ còn khung đăng nhập. Ghi rõ "Bản chạy thử — dữ liệu giả" khi chạy ở chế độ thử.

## 5. Kiểm tra
- Bài kiểm thử giao diện hiện có phải vẫn đạt (đổi bộ chọn nếu cần, không bỏ bài).
- Thêm bài: mọi trang chính hiển thị được trong khung 390px và 1280px không tràn ngang ngoài bảng; tiền căn phải; thanh menu hiện đúng mục theo vai trò.
- Chụp ảnh màn hình các trang chính (đăng nhập, tổng quan dự án, chi tiết hợp đồng, nhật ký trên điện thoại, nghiệm thu, kỳ thanh toán) lưu vào `docs/anh-giao-dien/` nếu phiên có trình duyệt.

## 6. Việc
- GD-1: theme, phông, bộ thành phần, khung bố cục (menu trái, thanh trên, thanh dưới điện thoại), trang đăng nhập.
- GD-2: áp chuẩn cho mọi màn hình đã có (M1, M2, M3, M4 đã làm), sửa bảng, biểu mẫu, trạng thái.
- Từ sau GD-2: mọi màn hình mới bắt buộc dùng bộ thành phần này (ghi trong docs/02).

## 7. Ghi chú triển khai GD-1 (quyết định của phiên tự động, 27/11/2026)
- **Biến thiết kế** ở `app/web/src/theme.css` (tên tiếng Việt không dấu: `--mau-chinh`, `--mau-nhan`, `--nen`, `--chu`, `--dat`, `--cho`, `--loi`, `--nhap`…). Tên biến cũ của các màn hình M1–M4 (`--accent`, `--bg`…) trỏ sang biến mới nên màn hình cũ đổi màu, phông ngay; GD-2 chuyển hẳn sang bộ thành phần. Bài kiểm thử soát tương phản WCAG AA cho từng cặp chữ/nền.
- **Bỏ chế độ tối tự động** của bản cũ: chuẩn này chỉ định một bộ màu (nền xám rất nhạt, chữ gần đen, menu tối). Cần chế độ tối thì thêm bộ biến thứ hai sau.
- **Bộ thành phần** ở `app/web/src/components/ui/` (nhập từ `components/ui`): `Button`, `ButtonLink`, `TextInput`, `SelectInput`, `DateInput`, `FormSection`, `FormActions`, `Card`, `Kpi`, `KpiRow`, `PageHeader`, `DataTable`, `StatusBadge`, `Tabs`, `Dialog`, `Notice`, `EmptyState`, `Skeleton`, `Breadcrumb`, `Pagination`. Kiểu dáng ở `ui.css`.
- **Khung bố cục** ở `app/web/src/layout/`: danh mục menu là cấu hình một chỗ (`menu.ts`), hiện theo quyền; phân hệ chưa có màn hình (Tổng quan, Thanh toán, Dòng tiền, Vật tư kho, Quản trị) hiện mờ kèm nhãn "Sắp có" — có màn hình thì bỏ cờ `soon`. Mục Hợp đồng dẫn về trang dự án đang chọn (chưa có trang danh sách hợp đồng riêng).
- **Thanh trên**: ô chọn "dự án đang làm" (nhớ theo máy, tự đổi theo trang đang mở); ô tìm hiện chỉ tìm **dự án** theo mã, tên (chưa tìm hợp đồng, nhật ký); chuông lấy số mục từ bảng nhắc hạn.
- **Điện thoại** (dưới 900px): thanh dưới gồm Dự án, Nhật ký, Nghiệm thu, Nhắc hạn, Thêm (mở menu đầy đủ); mục Kho thêm vào khi có màn hình kho (M9-5). Nút thêm nhanh nổi dẫn tới lập nhật ký, chỉ hiện với người được lập nhật ký ở dự án đang chọn.
- **Biểu trưng tạm và chế độ thử** đặt trong `app/web/src/brand.ts`: thay logo bằng `logoUrl`; nhãn "Bản chạy thử — dữ liệu giả" hiện khi build với `VITE_BAN_CHAY_THU=1` hoặc khi tên miền bắt đầu bằng `demo`.
- **Hình trang đăng nhập** tự vẽ bằng SVG (`pages/LoginIllustration.tsx`), không dùng ảnh hay hình của bên khác.
- **Kiểm tra tràn ngang** cần trình duyệt thật: `scripts/chup-anh-giao-dien.cjs` chụp ảnh vào `docs/anh-giao-dien/` ở 1280px và 390px với máy chủ giả lập, báo lỗi nếu trang rộng hơn khung nhìn. Tập lệnh chưa chạy trong GitHub Actions (cần cài trình duyệt); GD-2 bổ sung các trang còn lại (chi tiết hợp đồng, nhật ký, nghiệm thu, kỳ thanh toán).

## 8. Ghi chú triển khai GD-2 (quyết định của phiên tự động, 27/11/2026)
GD-2 quá lớn cho một lần chạy nên chia hai phần (theo `docs/02`, mục "Khi vướng").
- **Đã làm (GD-2)**: thành phần dùng chung của mọi màn hình cũ — nhãn trạng thái theo màu chuẩn, khung tải thay dòng "Đang tải…", lỗi hiện trong khung thông báo đỏ; mọi bảng cũ (`.table-wrap`) có tiêu đề cố định khi cuộn, cuộn ngang trong khung của bảng, cột tiền căn phải; trang **danh sách dự án**, **chi tiết dự án** (đường dẫn vị trí, ô số liệu, thẻ, bảng hợp đồng, ô trống), **nhắc hạn** (ô số liệu, bảng), **sổ bảo lãnh** (hàng lọc) dùng bộ thành phần mới.
- **Còn lại (GD-3)**: chuyển phần bên trong của chi tiết hợp đồng, nhập BOQ, các form lập mới, nhật ký (danh sách, lập, chi tiết), nghiệm thu (danh sách, lập, chi tiết, ký) sang bộ thành phần mới; thêm ảnh chụp các trang đó; đưa kiểm tra tràn ngang vào GitHub Actions. Các màn hình này hiện đã theo màu, phông, bảng chuẩn và nằm trong khung mới, nhưng biểu mẫu và bố cục bên trong vẫn kiểu cũ.
- Ô số liệu tự co cỡ chữ theo bề rộng ô để số tiền không bị bẻ dòng.

## 9. Ghi chú triển khai GD-3 (quyết định của phiên tự động, 27/11/2026)
- **Đã chuyển sang bộ thành phần**: chi tiết hợp đồng (đường dẫn vị trí, tên và trạng thái, 4 ô số liệu, thanh thẻ, mỗi phần trong thẻ), nhập BOQ (các bước trong thẻ), các form lập mới (khối gập mở, nhãn trên ô, tiền hiện dạng 1.234.567.890 đồng dưới ô), nhật ký (danh sách, lịch, lũy kế, lệnh dừng, lập, đính chính, chi tiết), nghiệm thu (danh sách, yêu cầu, lũy kế, cấu hình ký, lập, chi tiết, ký). Nút lập mới của trang danh sách nằm ở đầu trang bên phải; nút lưu của biểu mẫu nằm trong thanh cố định cuối màn hình trên điện thoại.
- **Thành phần bổ sung** trong `components/ui/`: `Table` (bảng tự dựng dòng: dòng gộp ô, ô nhập trong bảng — cùng khung và kiểu với `DataTable`), `TextArea`, `Field` (ô có phần nhập tự do như chọn tệp), `CheckInput`, `Collapsible` (khối gập mở), `Notice passive` (ghi chú có sẵn khi mở trang, `role="note"`, không đọc chen ngang như vùng trạng thái). `ActionButton` (nút gọi thao tác, báo lỗi ngay cạnh) nay dùng `Button` với `variant`.
- **Lớp bố cục dùng chung** trong `ui.css` (dùng khi không cần thành phần riêng): `ui-thanh` (hàng lọc, hàng nút; thêm `ui-thanh-khung` cho hàng lọc đầu danh sách), `ui-luoi-o` (lưới ô), `ui-dong-lap` (khối dòng lặp trong lưới), `ui-ds-the` (danh sách thẻ), `ui-ds-gon` (danh sách gọn trong thẻ), `ui-thong-tin` (bảng nhãn – giá trị), `ui-canh-bao`, `ui-chu-phu`, `ui-chu-nho`, `ui-chu-loi`, `ui-giu-dong`, `ui-lich` (lịch tháng), `ui-khong-in` và `ui-chi-in` (bản in).
- **Tệp `styles.css`** chỉ còn kiểu nền cho thẻ HTML trần (tiêu đề, nút, ô nhập, bảng); mọi lớp riêng của màn hình cũ (`card`, `toolbar`, `table-wrap`, `badge`…) đã bỏ. Bài kiểm thử `tests/web/ui-gd3.test.tsx` soát mã nguồn: màn hình nào dùng lại lớp cũ, viết `<table>` hay `<button>` trần là hỏng. Tên biến cũ trong `theme.css` (`--accent`…) không còn nơi dùng, giữ lại vì bài kiểm thử GD-1 còn soát; có thể bỏ sau.
- **Kiểm tra tràn ngang** chạy trong GitHub Actions (job "Giao diện không tràn ngang" của `kiem-thu.yml`): build giao diện, mở bằng Chromium với máy chủ giả lập, soát 34 lượt trang ở 1280px và 390px; trang nào rộng hơn khung nhìn thì job hỏng. Trong Actions ảnh ghi ra thư mục tạm (`THU_MUC_ANH`), không ghi đè ảnh trong kho.
- **Ảnh chụp mới** trong `docs/anh-giao-dien/`: chi tiết hợp đồng (thông tin, BOQ, phiên bản), nhập BOQ, form lập hợp đồng, nhật ký (danh sách, lịch, lập, chi tiết), nghiệm thu (danh sách, cấu hình, lập, biên bản) — máy tính và điện thoại.
- **Cập nhật M4-4**: màn hình thanh toán (danh sách kỳ, một kỳ với bốn thẻ) làm ngay bằng bộ thành phần này; mục "Thanh toán" của menu bỏ nhãn "Sắp có"; thêm 10 ảnh chụp, kiểm tra tràn ngang nay soát 44 lượt trang.
- **Chưa làm**: ô ngày vẫn hiện theo ngôn ngữ của trình duyệt (trình duyệt đặt tiếng Việt thì hiện ngày/tháng/năm); form sửa đối tượng M1 chưa có nên chưa có gì để chuyển.
- **Cập nhật M5-3**: màn hình dòng tiền (ba mốc, hóa đơn, thu chi, công nợ, liên danh, dự báo) làm bằng bộ thành phần này; mục "Dòng tiền" của menu bỏ nhãn "Sắp có" và chỉ hiện với người có quyền xem dòng tiền; bảng nhắc hạn có thêm loại "Thanh toán", "Hóa đơn"; thêm 12 ảnh chụp, kiểm tra tràn ngang nay soát 56 lượt trang.
- **Cập nhật M9-5**: màn hình vật tư – kho (tồn kho, nhập xuất, một phiếu kho, đề xuất, định mức, đơn mua, đối chiếu ba chiều, công nợ nhà cung cấp) làm bằng bộ thành phần này; mục "Vật tư kho" của menu bỏ nhãn "Sắp có", hiện theo quyền, và có ở thanh dưới của điện thoại với tên ngắn "Kho" (mục menu có thêm `mobileLabel`). Ô nhập theo từng dòng đơn mua xếp dọc thay cho bảng để nhập được trên điện thoại không phải cuộn ngang. Thêm 16 ảnh chụp, kiểm tra tràn ngang nay soát 72 lượt trang.

## 10. Ghi chú các màn hình thay đổi hợp đồng (M11-5, M11-5b — quyết định của phiên tự động, 27–28/11/2026)
- Bốn màn hình: sổ thay đổi của dự án (`#/du-an/:id/thay-doi`), chi tiết thay đổi (`#/thay-doi/:id`, năm thẻ), thẻ "Thay đổi" trong chi tiết hợp đồng, form lập nhanh (`#/du-an/:id/thay-doi/lap`). Tất cả chỉ dùng bộ thành phần `components/ui`; có bài soát mã nguồn chặn lớp kiểu cũ.
- **Hộp thoại thay cho `window.prompt`**: bước cần ghi chữ (ý kiến duyệt, lý do trả lại, lý do hủy) mở thành phần `Dialog` có ô nhập nhiều dòng; lỗi máy chủ hiện cạnh nút xác nhận ngay trong hộp thoại, hộp thoại chỉ đóng khi làm xong. Các trang cũ còn dùng `window.prompt` (hợp đồng, nghiệm thu, kho, thanh toán, dòng tiền) chưa đổi — làm dần khi sửa tới trang đó.
- **Bảng "Sự kiện căn cứ gợi ý"** ở thẻ Dòng: bảng chuẩn tự cuộn trong khung của nó trên điện thoại; cột cuối là nhãn "Đã gắn / Chưa gắn". Chỉ để tham khảo, không có ô nào là số đề xuất.
- **Căn cứ là bản vẽ, đề trình, tồn tại**: nằm trong khối gập mở, có ô tìm, hiện tối đa 30 mục mỗi lần (mục đang chọn luôn hiện) để không kéo dài trang trên điện thoại.
- **Nháp lưu trong máy**: thẻ "Nháp lưu trong máy này" ở đầu sổ thay đổi và sau khi lưu ở form lập; nhãn "Chờ có mạng" (màu chờ) và "Máy chủ từ chối" (màu lỗi); nói rõ nháp chưa có số hiệu và người khác chưa thấy.
- **M11-6**: thẻ "Mốc" trong chi tiết hợp đồng (bảng mốc, ô "xem tại ngày", thêm – sửa mốc và ghi ngày thực tế trong hộp thoại, khối điều khoản thay đổi của hợp đồng); khung nhập dòng gia hạn và dòng điều chỉnh giá ở thẻ Dòng (mỗi dòng một khối ô xếp dọc, không nhập trong bảng để dùng được trên điện thoại); thẻ Tổng hợp của kỳ thanh toán có bảng "Phát sinh và điều chỉnh giá theo thay đổi" thay cho bốn ô nhập tự do; từ trung tâm nhắc hạn bấm sang đúng thay đổi và thẻ Mốc.
- Ảnh chụp: 19 ảnh `thay-doi-*`, `hop-dong-thay-doi-*`, `hop-dong-moc-*`, `lap-thay-doi-*` trong `docs/anh-giao-dien`; kiểm tra tràn ngang 188 lượt trang ở 1280px và 390px (28/11 chạy bằng Playwright thật tại máy làm việc: không trang nào tràn).

## 11. Ghi chú màn hình Tiến độ (M12-4 — quyết định của phiên tự động, 28/11/2026)
- Bốn màn hình: tiến độ của dự án (`#/du-an/:id/tien-do`), chi tiết công việc, nhập tiến độ từ tệp (`#/tien-do/:id/nhap-tep`), hộp thoại chụp baseline. Chỉ dùng bộ thành phần `components/ui`.
- **Gantt vẽ bằng SVG tự viết** (`pages/ScheduleGantt.tsx`), không thêm thư viện. Màu, cỡ chữ của Gantt nằm trong `ui.css` (các lớp `ui-gantt-…`) và dùng biến của `theme.css`; mã màn hình không viết màu. Bảng cây và Gantt đặt cạnh nhau trong khung `ui-gantt`: tiêu đề cao 44px, mỗi dòng cao 40px ở cả hai bên nên thẳng hàng; mỗi bên tự cuộn ngang trong khung của mình.
- **Lớp mới trong `ui.css`**: `ui-gantt`, `ui-gantt-bang`, `ui-gantt-ten` (lề theo cấp qua biến `--cap`), `ui-tien-do-ds` (danh sách cây trên điện thoại), `ui-tien-trinh` (thanh %, bề rộng qua biến `--ty-le`). Dùng lại được cho các màn hình có cây và thanh % về sau.
- **Dưới 900px** không vẽ Gantt (hook `schedule/useNarrow.ts`, cùng ngưỡng với `layout.css`).
- Ảnh chụp: 11 ảnh `tien-do-*`; `menu-dien-thoai.png` chụp lại vì menu có thêm mục Tiến độ. Kiểm tra tràn ngang nay soát 199 lượt trang.
- **Cập nhật M12-4b**: hộp thoại thêm – sửa công việc, khối gập mở "Sửa phụ thuộc", "Sửa dòng khối lượng gắn" (mỗi dòng một khối ô xếp dọc `ui-dong-lap`), "Lịch làm việc và ngày nghỉ của dự án", "Quản lý bản tiến độ này"; lỗi của máy chủ hiện cạnh nút trong hộp thoại. Thêm 6 ảnh chụp; kiểm tra tràn ngang nay soát 205 lượt trang.

## 12. Ghi chú màn hình Luồng duyệt (M14-3 — quyết định của phiên tự động, 28/11/2026)
- Màn hình **Chờ tôi duyệt** (`#/cho-toi-duyet`) và khung **Luồng duyệt** dùng chung (`approvals/ApprovalFlow.tsx`) chỉ dùng bộ thành phần `components/ui`. Khung đặt dưới phần duyệt của trang chứng từ; nút duyệt vẫn ở trang gốc.
- **Số đếm cạnh mục menu**: thuộc tính `countKey` của mục menu (`menu.ts`), lớp `bo-cuc-menu-so` trong `layout.css` (nền màu nhấn, chữ màu chữ chính; ẩn khi menu thu gọn, hiện lại trong ngăn kéo điện thoại).
- Ảnh chụp: `cho-toi-duyet-may-tinh.png`, `cho-toi-duyet-dien-thoai.png`; kiểm tra tràn ngang nay soát 217 lượt trang.

## 13. Ghi chú màn hình Hôm nay (M26-2 — Grok làm, Claude kiểm, 30/11/2026)
- **Menu**: nhóm Chung bắt đầu bằng "Hôm nay" (`#/hom-nay`, chỉ người nội bộ). Sau đăng nhập, địa chỉ trống thì người nội bộ vào trang đầu đã lưu (`GET/PUT /trang-dau`, mặc định Hôm nay; đổi được sang Tổng quan hoặc Dự án). Tài khoản ngoài vẫn vào danh sách dự án rút gọn.
- **Điện thoại** (dưới 900px): ô đầu thanh dưới là "Hôm nay", thay "Dự án"; "Dự án" mở từ nút "Thêm". Người có quyền kho vẫn thấy "Kho". Tài khoản ngoài không có "Hôm nay", không có "Dự án" trên thanh dưới; "Dự án" vẫn ở menu đầy đủ.
- **Nút làm nhanh**: lưới; dưới 900px là 2 cột. Thẻ việc trên Hôm nay dùng lớp `ui-the-gon`, `min-height: var(--vung-bam)` (44px).
- Chưa chụp ảnh giao diện mới cho trang này (`scripts/chup-anh-giao-dien.cjs`).
- **Cập nhật M27-2**: mục menu "Hồ sơ dự án" (nhóm Thi công, cần chọn dự án, ngay trước "Hồ sơ hoàn thành" — mục này giữ nguyên), đường dẫn `#/du-an/:id/kho-ho-so`, biểu tượng cây thư mục; không đặt lên thanh dưới điện thoại (mở từ "Thêm"); tài khoản ngoài chưa mở (M8-11). Quản trị có thêm thẻ "Hồ sơ mẫu" cho người có `HO_SO_MAU_SUA`.

## 14. Ghi chú màn hình Nhân sự (M19-8 — quyết định của phiên tự động, 01/12/2026)
- **Menu**: nhóm mới "Nhân sự" (sau nhóm Công việc, không cần chọn dự án): "Nhân viên" (`#/nhan-su`), "Hợp đồng lao động" (`#/nhan-su/hop-dong`) — hiện với người có `NHAN_SU_HO_SO_XEM`, `NHAN_SU_HO_SO_SUA` hoặc `HOP_DONG_LD_SUA`; "Cấu hình nhân sự" (`#/nhan-su/cau-hinh`) — chỉ `NHAN_SU_CAU_HINH`. Không đặt lên thanh dưới điện thoại (mở từ "Thêm"); tài khoản ngoài không thấy. Trang "Của tôi" ở nhóm Chung (M19-9).
- **Danh sách nhân viên**: năm ô số liệu (đang làm, thử việc, hợp đồng hết trong số ngày báo trước của cấu hình, người có chứng chỉ sắp hết hoặc đã hết, chưa có hợp đồng hiệu lực — không đếm người đã nghỉ); hàng lọc (tìm, đơn vị, chức danh, loại, trạng thái, đang ở dự án); bảng phân trang. Cột "đang ở dự án", "hợp đồng đến", "chứng chỉ" do máy chủ trả kèm danh sách (không có lương).
- **Chi tiết nhân viên** (`#/nhan-su/:id/<thẻ>`): bảy thẻ Thông tin, Hợp đồng lao động, Điều động – công trình, Năng lực – chứng chỉ, Đào tạo, Chấm công (chỉ xem, theo tháng), Lương. Ô bị máy chủ che (dữ liệu riêng tư, lương) hiện chữ "Không được xem" màu chữ phụ; người lập lương thấy 4 số cuối như máy chủ trả. Thẻ Lương hiện lương theo hợp đồng hiệu lực hôm nay; bảng lương, phiếu lương là màn hình M19-10.
- **Hợp đồng trong thẻ**: mỗi hợp đồng là một thẻ gọn, bấm "Xem chi tiết" mở phụ lục, tệp, cảnh báo PL-57/PL-61 (tham số trống thì ghi "chưa có tham số"), ô "giá trị hiệu lực tại ngày"; nút cho hiệu lực, xóa nháp, sửa nháp, lập phụ lục (hộp thoại: lương, gia hạn, nơi làm việc), chấm dứt (hộp thoại có lý do). "Lập hợp đồng tiếp" điền sẵn từ hợp đồng đã ký gần nhất (hiệu lực từ ngày sau ngày kết thúc thực tế, lương theo giá trị hiệu lực sau phụ lục; lương bị che thì để trống).
- **Biểu mẫu** lập/sửa hồ sơ và hợp đồng theo GD-3 (khối gập mở, nhãn trên ô, tiền hiện 1.234.567 đồng dưới ô, nút lưu trong thanh cuối). Sửa hồ sơ có khối "Dữ liệu riêng tư" chỉ với người có `NHAN_SU_RIENG_TU_XEM`.
- Chưa chụp ảnh và chưa thêm các trang này vào `scripts/chup-anh-giao-dien.cjs`.
- **Cập nhật M19-9**: nhóm Nhân sự thêm "Chấm công văn phòng" (`#/nhan-su/cham-cong`, người có `CHAM_CONG_VP_LAP`, `CHAM_CONG_VP_DUYET` hoặc `NHAN_SU_HO_SO_XEM`; chỉ huy trưởng chọn ban chỉ huy dự án mình) và "Đơn nghỉ" (`#/nhan-su/don-nghi`); nhóm Chung thêm "Của tôi" (`#/cua-toi`, mọi tài khoản nội bộ, trên điện thoại mở từ "Thêm"). Lưới tháng: hàng nhân viên (họ tên dính bên trái khi cuộn), cột ngày là nút nhỏ (lớp `ui-o-cong`): ô từ thẻ công trường (`ui-o-cong-the`, chữ "T") và từ đơn nghỉ (`ui-o-cong-nghi`) khác màu, khóa; ngày nghỉ tuần, lễ nền nhạt; cột tổng (công thực tế, nghỉ có lương, không lương, phút làm thêm, theo ký hiệu); bấm ô mở hộp thoại ký hiệu, phút làm thêm, xóa ô. Dưới 900px không vẽ lưới mà hiện "Chấm theo ngày": chọn ngày, mỗi người một ô chọn ký hiệu (chọn là lưu). Khối "Trước khi chốt" liệt kê ngày chưa chấm, đơn nghỉ chờ duyệt, thẻ công trường chưa duyệt, cảnh báo PL-52; chốt khi còn thiếu phải ghi lý do; đã chốt thì khóa lưới, có nút "Mở lại" có lý do. Thẻ "Ngày lễ và phép năm" chỉ cho người chốt bảng công (nhãn CHUA-DOI-CHIEU, số phép nhập dạng 12 hoặc 12,5). Đơn nghỉ: thẻ Chờ tôi duyệt (bỏ đơn của chính mình), Của tôi, Tất cả; hộp thoại duyệt hiện số phép còn lại, vượt phép chỉ cảnh báo. Trang Của tôi không dùng bảng nhiều cột (thẻ, danh sách gọn) để không tràn ngang ở 390px.
