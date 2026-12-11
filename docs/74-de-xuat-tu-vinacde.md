# 74. Đề xuất tính năng sau khi xem VinaCDE (10/12/2026)

Chủ dự án gửi quảng cáo VinaCDE (nền tảng môi trường dữ liệu chung CDE của TGL Solutions, Coteccons dùng cho dự án Metropole Plot 14). Tài liệu này chỉ ghi Ý TƯỞNG chức năng rút từ trang giới thiệu công khai vina-cde.com, đối chiếu với phần mềm 368. Không chép chữ, hình, giao diện của họ. Số liệu trong quảng cáo (425 xung đột, tiết kiệm trên 20 tỷ đồng) là lời của bên bán, chưa kiểm.

## Họ có gì (theo trang giới thiệu)

- Môi trường dữ liệu chung theo ISO 19650 và TCVN 14177-1:2024: thông tin đi qua bốn trạng thái Đang soạn, Chia sẻ, Phát hành, Lưu trữ; đặt tên tệp theo quy ước; phân quyền và lịch sử phiên bản.
- Theo dõi Issues, RFI, Submittals (đệ trình), Transmittals (phiếu chuyển giao tài liệu), có người chịu trách nhiệm, hạn, chứng cứ.
- Trình xem 2D/3D trên trình duyệt (DWG, DXF, DGN, IFC, RVT…), so sánh và phát hiện xung đột mô hình.
- Bảng điều hành: số Issues đang chờ, theo trạng thái, theo đơn vị, theo thời gian và khu vực.
- Xác thực hai lớp qua email, nhật ký hoạt động người dùng, máy chủ đặt tại Việt Nam (Nghị định 53/2022).
- Bản thi công hiện trường (VinaBuild): quan sát, nhật ký, nghiệm thu, tiến độ, công văn, cuộc họp.

## 368 đã có

Kho hồ sơ có phân quyền, chia sẻ có hạn, nhật ký ai xem gì (M28); bản vẽ có phiên bản thiết kế, điều chỉnh, hoàn công, ghi nhận duyệt, bản hiện hành và bản bị thay (M6, M28-5); RFI, đệ trình, tồn tại (M10); xem mô hình IFC, ghim tồn tại, gắn tiến độ (TN-8); ảnh 360 (TN-15, SX-2); nhật ký thi công, nghiệm thu, văn thư, cuộc họp, tiến độ; trợ lý AI; cài tại máy chủ của 368.

## Việc đề xuất làm thêm (mã VC-)

| Mã | Ý tưởng | Vì sao |
|---|---|---|
| VC-1 | Vòng đời thông tin bốn trạng thái (Đang soạn → Chia sẻ → Phát hành → Lưu trữ) cho bản vẽ, mô hình, hồ sơ thiết kế; chuyển trạng thái phải qua người duyệt; chỉ bản Phát hành mới hiện là "được dùng thi công" | Tránh dùng nhầm bản chưa duyệt. Nối với trạng thái sẵn có (NHAP, DA_DUYET, HUY), không làm lại. Căn cứ TCVN 14177-1:2024 CHUA-DOI-CHIEU |
| VC-2 | Quy ước đặt tên tệp (dự án, đơn vị lập, khu vực hoặc lý trình, loại, bộ môn, số) là cấu hình của 368; kiểm khi tải lên và gợi ý tên đúng | Tìm và lọc nhanh, khớp yêu cầu BIM của chủ đầu tư |
| VC-3 | Phiếu chuyển giao tài liệu: gửi một bộ bản vẽ, tài liệu cho chủ đầu tư, tư vấn, thầu phụ với số phiếu, danh mục, mục đích (để thi công, để duyệt, để biết); bên nhận bấm xác nhận đã nhận | Có bằng chứng đã giao bản nào cho ai, ngày nào |
| VC-4 | Xác thực hai lớp (mã gửi email hoặc ứng dụng sinh mã) bắt buộc cho quản trị và tài khoản ngoài, tùy chọn cho người khác | Bảo vệ hồ sơ khi cho chủ đầu tư, thầu phụ vào xem |
| VC-5 | Bảng điều hành hồ sơ kỹ thuật: tồn tại, RFI, đệ trình theo trạng thái, theo đơn vị chịu trách nhiệm, theo hạng mục hoặc lý trình, quá hạn, xu hướng theo tuần | Lãnh đạo thấy chỗ tắc mà không mở từng phiếu |
| VC-6 | Xem bản vẽ DXF trên trình duyệt bằng thư viện mã nguồn mở (giấy phép ghi docs/32); DWG chỉ xem khi có công cụ chuyển đổi hợp pháp | Kỹ sư hiện trường không cài AutoCAD vẫn xem được |
| VC-7 | Kiểm xung đột giữa hai mô hình IFC (kết cấu với hạ tầng kỹ thuật, đường ống): cặp cấu kiện chồng nhau, mỗi xung đột thành một tồn tại ghim trên mô hình | Phát hiện sớm trước khi thi công; chỉ làm khi 368 có mô hình BIM |
| VC-8 | So sánh hai phiên bản mô hình IFC: cấu kiện thêm, bớt, đổi kích thước hoặc thuộc tính | Biết bản thiết kế mới đổi gì |

Không làm: bộ cài thêm cho Revit, AutoCAD; chạy trên SharePoint (368 chưa dùng); đọc tệp RVT (định dạng đóng, cần giấy phép).

## VC-4c. Ghi nhớ máy quen khi đăng nhập hai lớp (chủ dự án duyệt 11/12/2026)

Mục đích: người dùng hai lớp không phải nhập mã mỗi ngày trên máy, điện thoại quen của mình.
- Bước nhập mã có ô "Ghi nhớ máy này 30 ngày", mặc định không chọn. Không hiện ô này khi đăng nhập bằng mã khôi phục.
- Chọn ô và nhập mã đúng: máy chủ tạo thẻ thiết bị ngẫu nhiên (32 byte), chỉ lưu băm SHA-256 kèm người dùng, tên máy rút gọn từ trình duyệt (ví dụ "Chrome trên Windows"), ngày ghi nhớ, lần dùng cuối, hạn. Trình duyệt giữ thẻ (khóa `xaylap368.may-quen`, bọc try/catch) và gửi kèm lần đăng nhập sau.
- Đăng nhập: mật khẩu đúng và thẻ hợp lệ, đúng người, còn hạn thì bỏ qua bước hai; nhật ký truy cập ghi "bỏ qua bước hai nhờ máy đã ghi nhớ". Thẻ sai hoặc hết hạn thì hỏi mã như thường, không báo lý do.
- Thẻ hết hiệu lực khi: quá hạn; người dùng đổi mật khẩu; tắt hoặc cài lại hai lớp; tạo lại mã khôi phục; quản trị bấm Đặt lại; người dùng xóa máy đó hoặc bấm "Quên mọi máy" trong trang Bảo mật tài khoản; quản trị bấm "Xóa máy đã ghi nhớ" của người đó.
- Cấu hình `xacThucHaiLop.soNgayGhiNhoMay`: mặc định 30, cho 0–90; 0 là tắt hẳn ô ghi nhớ. Tối đa 10 máy mỗi người, quá thì bỏ máy dùng lâu nhất.
- Trang Bảo mật tài khoản: danh sách máy đã ghi nhớ (tên máy, ngày ghi nhớ, lần dùng cuối), nút xóa từng máy, nút "Quên mọi máy". Quản trị → danh sách hai lớp: cột số máy đã ghi nhớ, nút xóa.
- Bảng kê dữ liệu cá nhân thêm tên máy và thời điểm dùng. Kiểm thử máy chủ cho từng trường hợp hết hiệu lực ở trên và giao diện.


## VC-6. Xem bản vẽ DXF trên trình duyệt (đã làm 11/12/2026, luồng A)

- Kho hồ sơ: phiên bản tài liệu có tệp `.dxf` có nút "Xem"; khung "Xem trực tuyến" mở bộ xem DXF (tải lười, gói riêng ~36 kB, chỉ nạp khi mở). Thư viện đọc: dxf-parser 1.1.2 (MIT, docs/33).
- Hiện: đường, đa tuyến (cả đoạn cong), tròn, cung, elip, spline (nối điểm), điểm, mặt đặc, chữ TEXT/MTEXT/ATTDEF, khối (INSERT, lồng tối đa 4 tầng, hàng × cột). Màu theo lớp hoặc theo đối tượng; màu trắng/đen dùng màu chữ hiện hành (thấy được cả nền sáng, nền tối). Chỉ không gian mô hình.
- Phóng to, thu nhỏ, vừa khung, kéo để di chuyển, cuộn chuột; bật tắt từng lớp. Loại chưa hiện (kích thước, mặt tô...) ghi số lượng dưới khung: "bản xem để tham khảo; bản vẽ gốc là tệp tải về".
- Bảng mã chữ: bản từ AutoCAD 2007 là UTF-8; bản cũ đọc theo `$DWGCODEPAGE` (tiếng Việt ANSI_1258 → windows-1258).
- Tệp trên 25 MB không đọc trên trình duyệt (báo dùng nút Tải). Mọi quyền xem, nhật ký xem tài liệu nhạy cảm giữ nguyên như xem PDF (cùng đường `?xem=1`).
- DWG: chỉ tải về; khung xem ghi hướng dẫn xuất DXF hoặc PDF rồi tải lên làm phiên bản mới. Không dùng thư viện đọc DWG (LibreDWG là GPL).
- Kiểm thử: `tests/web/dxf-viewer-vc6.test.tsx` với bản vẽ giả lập viết tay `data/gia-lap/vc6-ban-ve-gia-lap.dxf`.

## VC-8. So sánh hai phiên bản mô hình IFC (đã làm 11/12/2026, luồng A)

- `GET /mo-hinh/:id/so-sanh?voi=:id` (không ghi `voi` thì lấy bản liền trước cùng chuỗi phiên bản VC-1c). Hai mô hình phải cùng dự án; quyền xem như xem mô hình (forUser). Không lưu kết quả. Tệp trên 80 MB không so trên máy chủ.
- Ghép cấu kiện theo GlobalId. Thêm, bớt; đổi gồm: loại IFC, tên, kích thước hộp bao, vị trí (tâm hộp bao dời), khối lượng IfcElementQuantity (đọc như SX-9, đơn vị SI, 4 chữ số lẻ), thuộc tính IfcPropertySingleValue ("Bộ thuộc tính.Tên"). Lệch dưới 5 mm coi như không đổi (sai số làm tròn khi xuất tệp), chỉnh được bằng `dungSaiMm`.
- Chỉ so cấu kiện có hình, khối lượng hoặc thuộc tính; mỗi mô hình đọc tối đa 50.000 cấu kiện; mỗi danh sách trả tối đa 1.000 dòng (tổng đếm đủ, có cờ `cat`).
- Giao diện: trang chi tiết mô hình có khung "So sánh phiên bản" (chọn bản so, tổng thêm, bớt, đổi, giữ nguyên; bảng Đổi, Thêm, Bớt). Chữ cố định: so theo mã cấu kiện và hộp bao, vẫn phải đọc thuyết minh thay đổi của thiết kế.
- Chưa làm: tô màu cấu kiện thêm, bớt, đổi trong bộ xem 3D (có thể dùng lại đường tô màu của SX-9).
- Kiểm thử: `tests/server/bim-diff-vc8.test.ts` (hai bản IFC giả lập viết tay), `tests/web/bim-diff-vc8.test.tsx`.
