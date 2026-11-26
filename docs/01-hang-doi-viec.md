# Hàng đợi việc

Người làm tự động đọc tệp này, làm **việc đầu tiên chưa xong** theo đúng thứ tự từ trên xuống. Cách làm: `docs/02-quy-trinh-tu-dong.md`.

Trạng thái: `CHO` (chưa làm) · `DANG-LAM` (ghi kèm thời điểm nhận, giờ Việt Nam) · `XONG` · `VUONG` (bị chặn, ghi lý do; bỏ qua làm việc sau).

| Mã | Việc | Đặc tả | Trạng thái | Nhận lúc | Ghi chú |
|---|---|---|---|---|---|
| M8-1 | Form lập mới trên giao diện cho các đối tượng M1 | docs/46 | XONG | 2026-11-26 22:58 | 12 bài kiểm thử giao diện mới (toàn bộ 126 đạt). Form phụ lục đã có từ việc 9. Chưa có: form gói thầu, mục "công trình đã làm" của nhân sự, form sửa (mới chỉ lập mới). |
| M2-1 | Nhật ký: dữ liệu, API, mẫu trường bắt buộc | docs/41 | XONG | 2026-11-26 23:05 | 11 bài kiểm thử mới. Thêm vai trò Kỹ thuật hiện trường. Bộ trường bắt buộc mặc định `CHUA-DOI-CHIEU` (chưa có Phụ lục IIa bản gốc, Issue #17). Xác nhận, đính chính, sự việc, lũy kế: việc M2-2. |
| M2-2 | Nhật ký: xác nhận, đính chính, sự việc, lệnh dừng, lũy kế | docs/41 | XONG | 2026-11-26 23:15 | 11 bài kiểm thử mới (toàn bộ 148 đạt). Tư vấn giám sát, chủ đầu tư đã có trong dữ liệu vai trò xác nhận nhưng chưa có tài khoản ngoài (việc M8-2); dự án mặc định chỉ cần chỉ huy trưởng xác nhận. Lệnh dừng chỉ hiển thị và cảnh báo, không chặn. |
| M2-3 | Nhật ký: màn hình web và điện thoại, lưu nháp offline, giọng nói | docs/41 | XONG | 2026-11-26 23:58 | 21 bài kiểm thử giao diện mới (toàn bộ 169 đạt), có bài bắt buộc số 9 (lưu nháp khi mất mạng, tự gửi khi có mạng). Cài được lên điện thoại (PWA). Chưa có: màn hình cấu hình mẫu trường bắt buộc; xuất PDF riêng (đang dùng bản in của trình duyệt); xem ảnh ngay trên trang (mới tải về); tách lời nói thành dòng công việc (việc M2-4). Nhận dạng giọng nói dùng tính năng của trình duyệt, cần thử trên điện thoại thật. |
| M2-4 | Nhật ký: lớp AI đề xuất và lưu vết | docs/41 | XONG | 2026-11-27 00:14 | 11 bài kiểm thử mới (toàn bộ 180 đạt), có bài bắt buộc số 7 (PL-18, TC-PL-015). AI mặc định là bộ tách câu theo quy tắc chạy trong máy chủ, không gọi dịch vụ ngoài; chưa nối dịch vụ AI nào (chỉ có chỗ cắm, dự án phải bật mới dùng, mặc định tắt). AI chỉ đề xuất dòng công việc và sự việc từ ô ghi chú; cần có mạng. Chưa có: màn hình bật tắt cho phép gửi ra ngoài (mới có API), màn hình xem vết AI, sổ đăng ký chức năng AI (việc M8-3). PL-17, PL-18 mới làm phần của M2. |
| M3-1 | Nghiệm thu: dữ liệu, API, kéo khối lượng từ nhật ký | docs/42 | XONG | 2026-11-27 00:23 | 9 bài kiểm thử mới (toàn bộ 189 đạt), có bài bắt buộc số 3 và phần tính của bài 2, phần phạm vi dự án của bài 7. Chỉ có API, chưa có màn hình (việc M3-3). Biên bản mới lập và sửa được khi còn nháp; trình ký, ký, vai trò ký bắt buộc, nghiệm thu lại, phiên bản, sự kiện cho M5: việc M3-2. Thêm quyền lập nghiệm thu cho kỹ thuật hiện trường; chưa có vai trò QA/QC riêng. Danh mục kiểm tra theo loại công việc chưa làm. |
| M3-2 | Nghiệm thu: luồng ký, vai trò bắt buộc, nghiệm thu lại, phiên bản | docs/42 | XONG | 2026-11-27 00:58 | 14 bài kiểm thử mới (toàn bộ 203 đạt), có bài bắt buộc số 1 (PL-15, TC-PL-012), 2, 4 (PL-16, TC-PL-014), 5, 6. Chỉ có API, chưa có màn hình (việc M3-3). Thành phần ký mặc định `CHUA-DOI-CHIEU` (Issue #23), sửa được theo dự án. Tư vấn giám sát, chủ đầu tư chưa có tài khoản (việc M8-2): chỉ huy trưởng hoặc giám đốc dự án ghi nhận chữ ký của họ theo bản quét kèm tệp. "Nội bộ đạt trước" mặc định tắt. Chưa có: tồn tại của biên bản đạt có điều kiện vào bảng nhắc hạn (M7-1), phần tài khoản ngoài của bài 7, lưu thỏa thuận hồ sơ điện tử PL-02, danh mục kiểm tra. |
| M3-3 | Nghiệm thu: màn hình, bảng lũy kế, in biên bản | docs/42 | XONG | 2026-11-27 01:13 | 16 bài kiểm thử giao diện mới và 1 bài máy chủ (toàn bộ 220 đạt). Có: danh sách yêu cầu và biên bản, lập và sửa biên bản (kéo khối lượng từ nhật ký), màn ký (duyệt nội bộ, ghi nhận chữ ký bên ngoài kèm tệp, trả lại), phiên bản mới, nghiệm thu lại, bảng lũy kế theo dòng BOQ, cấu hình thành phần ký, in biên bản. Cột Thanh toán của bảng lũy kế để trống chờ M4. Mẫu in là cấu hình mặc định trong phần mềm (`CHUA-DOI-CHIEU`), chưa có màn hình cho từng dự án tự sửa mẫu in; in bằng chức năng in của trình duyệt, chưa xuất PDF riêng. Chưa lập nghiệm thu khi mất mạng. |
| M4-1 | Thanh toán: kỳ, dòng kỳ theo loại giá, lũy kế | docs/43 | XONG | 2026-11-27 01:27 | 10 bài kiểm thử mới (toàn bộ 230 đạt), có bài bắt buộc số 1, 4 (PL-03, TC-PL-009), 10 và phần xem của bài 9. Chỉ có API, chưa có màn hình (việc M4-4). Kỳ mới ở trạng thái nháp: lấy sẵn khối lượng đã nghiệm thu chưa thanh toán, sửa được trong giới hạn đó; phần trọn gói nhập tỷ lệ hoàn thành lũy kế. Chỉ sửa, xóa được kỳ mới nhất. Phòng hợp đồng lập kỳ; chưa có vai trò kỹ thuật thanh toán riêng. Chưa có: thuế, tạm ứng, giữ lại, trần, duyệt, gửi, chốt (M4-2); cột Thanh toán ở bảng lũy kế nghiệm thu (M4-4); dòng điều chỉnh khi phụ lục lùi ngày. |
| M4-2 | Thanh toán: tổng hợp, trừ tạm ứng và giữ lại thật, trần, chốt | docs/43 | XONG | 2026-11-27 01:58  14 bài kiểm thử mới (toàn bộ 244 đạt), có bài bắt buộc số 2, 3, 5 (PL-13), 6 (PL-21, TC-PL-007), 7 (TC-PL-018). Chỉ có API, chưa có màn hình (việc M4-4). Luồng: lập → trình duyệt → giám đốc dự án duyệt hoặc trả lại → gửi → kế toán ghi giá trị được chấp nhận → chốt; kế toán trưởng hủy chốt (có lý do). Chốt ghi thu hồi tạm ứng và giữ lại thật vào sổ, hủy chốt hoàn lại. Vượt trần thanh toán thì chặn (quy tắc hợp đồng); PL-21 chỉ cảnh báo. Thuế GTGT mặc định không cộng (coi đơn giá đã gồm thuế), người lập bật cho từng kỳ: cần kế toán 368 xác nhận cách tính (docs/43 mục 9). Chưa có: hạn thanh toán và nhắc hạn (M5-2), dòng điều chỉnh tự động khi phụ lục lùi ngày (mới hiện danh sách cần điều chỉnh), phân hệ phát sinh riêng (DS-1). |
| GD-1 | Giao diện: theme, phông, bộ thành phần, khung bố cục, trang đăng nhập | docs/60 | DANG-LAM | 2026-11-27 02:16 | Ưu tiên 27/11: chủ dự án chê giao diện xấu |
| GD-2 | Giao diện: áp chuẩn cho mọi màn hình đã có (M1–M4) | docs/60 | CHO | | Ưu tiên 27/11 |
| M4-3 | Thanh toán: bộ hồ sơ, xuất Excel và bản in, kỳ thầu phụ | docs/43 | CHO | | |
| M4-4 | Thanh toán: màn hình | docs/43 | CHO | | |
| M5-1 | Dòng tiền: nghĩa vụ hóa đơn, hóa đơn, thu chi, phân bổ | docs/44 | CHO | | |
| M5-2 | Dòng tiền: công nợ, tuổi nợ, nhắc hạn, thu chi hộ liên danh | docs/44 | CHO | | |
| M5-3 | Dòng tiền: màn hình, dự báo, xuất nhập Excel | docs/44 | CHO | | |
| M9-1 | Kho: danh mục, kho, sổ kho, nhập xuất hoàn điều chuyển kiểm kê | docs/45 | CHO | | |
| M9-2 | Kho: định mức, nhu cầu, cảnh báo vượt định mức | docs/45 | CHO | | |
| M9-3 | Kho: đề xuất, duyệt, đơn mua | docs/45 | CHO | | |
| M9-4 | Kho: hóa đơn nhà cung cấp, đối chiếu ba chiều, công nợ, cấp hộ | docs/45 | CHO | | |
| M9-5 | Kho: màn hình web và điện thoại | docs/45 | CHO | | |
| TQ-1 | Màn hình tổng quan lãnh đạo | docs/46 | CHO | | |
| TQ-2 | Dữ liệu giả lập toàn chuỗi, bài nghiệm thu toàn chuỗi, kịch bản trình diễn | docs/46 | CHO | | Mốc bản chạy thử |
| M10-1 | Đề trình, hỏi đáp, tồn tại: dữ liệu, API, nhắc hạn | docs/46 | CHO | | |
| M10-2 | Đề trình, hỏi đáp, tồn tại: màn hình | docs/46 | CHO | | |
| M6-1 | Hồ sơ hoàn thành: danh mục, tự gom, tỷ lệ | docs/46 | CHO | | |
| M6-2 | Hồ sơ vật liệu, bản vẽ, xuất gói, màn hình | docs/46 | CHO | | |
| M7-1 | Bảo hiểm, kiểm định, bảo hành, trung tâm nhắc hạn | docs/46 | CHO | | |
| M7-2 | Nhắc hạn: màn hình và lớp gửi nhắc | docs/46 | CHO | | |
| M8-2 | Nhật ký truy cập, tài khoản ngoài | docs/46 | CHO | | |
| M8-3 | Dữ liệu cá nhân, sổ đăng ký AI | docs/46 | CHO | | |
| DS-1 | Soạn đặc tả phát sinh, điều chỉnh giá, điều chỉnh tiến độ (PL-25–27) vào docs/47, chia việc và thêm vào cuối bảng này | docs/10, docs/11 | CHO | | Việc soạn đặc tả |
| DS-2 | Soạn đặc tả tiến độ thi công (có nhập Microsoft Project) và chi phí dự án so với dự toán vào docs/48, chia việc, thêm vào bảng | docs/11, docs/31 | CHO | | Việc soạn đặc tả |
| DS-3 | Soạn đặc tả nhân công, chấm công công trình và máy thi công (ca máy, nhiên liệu, bảo trì) vào docs/49, chia việc, thêm vào bảng | docs/11 | CHO | | Việc soạn đặc tả |
| DS-4 | Soạn đặc tả các yêu cầu còn lại của ma trận (trạm trộn, đấu thầu và hồ sơ năng lực, KPI, luồng duyệt theo hạn mức dạng cấu hình, kết nối kế toán) vào docs/51, chia việc, thêm vào bảng | docs/11 | CHO | | Việc soạn đặc tả |
| DS-5 | Soạn đặc tả nhân sự văn phòng và công trường: hồ sơ nhân sự, hợp đồng lao động, điều động giữa dự án, chấm công, bảng lương, khung năng lực và thực chứng, đào tạo (nối với nhân sự chủ chốt M1) vào docs/52, chia việc, thêm vào bảng | docs/11 | CHO | | Bổ sung 27/11 sau khi xem giải pháp VCI: chỉ học chức năng, không chép giao diện, câu chữ |
| DS-6 | Soạn đặc tả giao việc và KPI: giao, nhận, nhắc việc, đánh giá việc, KPI cá nhân và tập thể, báo cáo định kỳ vào docs/53, chia việc, thêm vào bảng | docs/11 | CHO | | Bổ sung 27/11 |
| DS-7 | Soạn đặc tả sản lượng và hiệu quả kinh doanh dự án: kế hoạch sản lượng, phân khai, thực tế (từ nhật ký, nghiệm thu), hiệu quả kinh doanh từng dự án (doanh thu phần 368 trừ chi phí vật tư, nhân công, máy, thầu phụ), hao hụt vật tư, kế hoạch huy động nguồn lực vào docs/54, chia việc, thêm vào bảng | docs/11 | CHO | | Bổ sung 27/11 |
| DS-8 | Soạn đặc tả trung tâm điều hành và trợ lý AI cho lãnh đạo: hỏi đáp bằng lời trên số liệu của hệ thống (có trích nguồn, theo quyền), dự báo chậm tiến độ, vượt chi phí, đề xuất việc cần xử lý; xem mô hình BIM gắn tiến độ (4D) để đợt sau vào docs/55, chia việc, thêm vào bảng | docs/11, docs/46 | CHO | | Bổ sung 27/11 |
