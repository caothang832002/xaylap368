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
