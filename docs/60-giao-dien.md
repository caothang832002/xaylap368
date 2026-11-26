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
