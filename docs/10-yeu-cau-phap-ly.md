# Bảng yêu cầu pháp lý

Bản 0.2 — 26/11/2026, cập nhật theo góp ý GPT (issue #2).

## Cách đọc

Mỗi yêu cầu có **ba trạng thái độc lập**, vì một yêu cầu có thể đã lập trình xong mà chưa được xác nhận pháp lý, hoặc ngược lại:

| Cột | Giá trị |
|---|---|
| Pháp lý | `CHUA-DOI-CHIEU` (mới có tên văn bản), `GPT-DE-XUAT` (GPT đã dẫn điều khoản, chưa đối chiếu bản gốc), `DA-DOI-CHIEU` (đã đối chiếu, có trích dẫn trong `docs/van-ban-goc/`), `PHAP-CHE-XAC-NHAN` (cán bộ pháp chế 368 đã xác nhận) |
| Lập trình | `CHUA-LAM`, `DANG-LAM`, `DA-LAM` |
| Kiểm thử | `CHUA-KIEM-THU`, `DA-KIEM-THU` |

Quy tắc bắt buộc với Claude Code:
- Quy tắc nào dùng để **chặn** nghiệp vụ, kết luận vi phạm, hoặc tự quyết số tiền thì chỉ được bật khi cột Pháp lý là `PHAP-CHE-XAC-NHAN`. Trước đó chỉ được **cảnh báo**.
- Ngưỡng, tỷ lệ, mốc pháp lý không viết cứng trong mã. Đặt trong **bộ quy tắc pháp lý** có phiên bản, có hiệu lực từ – đến, điều kiện áp dụng (nguồn vốn, loại hợp đồng), căn cứ, người xác nhận.
- Mã PL-14 bỏ trống từ khi đánh số, giữ nguyên để không đổi các mã khác.

## Yêu cầu hiện có

Điều khoản trong cột "Căn cứ" là theo GPT ngày 26/11/2026, chưa đối chiếu bản gốc.

| Mã | Yêu cầu với phần mềm | Căn cứ | Điểm cần lưu ý | Phân hệ | Pháp lý | Lập trình | Kiểm thử |
|---|---|---|---|---|---|---|---|
| PL-01 | Nhật ký thi công: nội dung bắt buộc, xác nhận, đính chính | NĐ 207/2026 K13 Đ15, Phụ lục IIa | Hình thức nhật ký do chủ đầu tư và nhà thầu thống nhất trước khi thi công; không áp một mẫu duy nhất | M2 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-02 | Thỏa thuận dùng hồ sơ điện tử; xuất, in bản giấy khi cơ quan yêu cầu | NĐ 207/2026 K1, K2 Đ11 | Lưu văn bản thỏa thuận | M3, M6 | GPT-DE-XUAT | DANG-LAM | CHUA-KIEM-THU |
| PL-03 | Hồ sơ thanh toán, quyết toán, thanh lý theo loại hợp đồng; thời hạn | NĐ 210/2026 Đ28–29, Đ30–31 | Ba quy trình tách riêng; hồ sơ theo loại giá và nguồn vốn | M4, M5 | GPT-DE-XUAT | DANG-LAM | CHUA-KIEM-THU |
| PL-04 | Bảng xác định giá trị khối lượng hoàn thành Mẫu 03.a/TT | NĐ 254/2025, phụ lục mẫu biểu | Chỉ bắt buộc với dự án vốn đầu tư công | M4 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-05 | Danh mục hồ sơ hoàn thành công trình | NĐ 207/2026 K1–4 Đ28, Phụ lục VII | Ghi rõ bên chịu trách nhiệm từng tài liệu | M6 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-06 | Hồ sơ vật liệu: thí nghiệm, xuất xứ, hợp quy | NĐ 207/2026 Đ14; TT 32/2026/TT-BXD | Hợp quy chỉ khi vật liệu thuộc diện bắt buộc | M6 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-07 | Bản vẽ: thiết kế, điều chỉnh đã duyệt, hoàn công | NĐ 207/2026 K13 Đ15, Phụ lục IIb, VII | Không để AI hay cán bộ thi công tự hợp thức hóa thay đổi thiết kế | M6 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-08 | An toàn: người phụ trách, huấn luyện, lệnh dừng thi công, sự cố | NĐ 207/2026 K2, điểm b K3, K18 Đ15, Phụ lục III | Có điều kiện cho thi công trở lại. M23-3b: quy tắc `PL-08-AN-TOAN-CONG-TRUONG` (`CANH_BAO`) — cấp giấy phép làm việc ở hạng mục đang dừng hoặc người làm chưa phổ biến nội quy thì cảnh báo; lệnh dừng mới làm giấy phép tạm dừng. M23-5: lệnh dừng lập từ sự cố (`StopWorkOrder.safetyEventId`), sự cố gắn giấy phép làm giấy phép tạm dừng, báo ngay người phụ trách an toàn | M2, M7, M23 | GPT-DE-XUAT | DANG-LAM | CHUA-KIEM-THU |
| PL-09 | Chỉ huy trưởng: điều kiện năng lực | NĐ 212/2026 K1, K2 Đ38, mục 6 Phụ lục I | Xét trình độ, số năm kinh nghiệm, công trình đã làm; không chỉ so hạng chứng chỉ | M1 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-10 | Thời điểm lập hóa đơn xây lắp | NĐ 254/2026 điểm c K4 Đ9; TT 91/2026/TT-BTC | Hóa đơn lập khi nghiệm thu, bàn giao, không chờ thu tiền | M5 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-11 | Thiết bị phải kiểm định, nhắc hạn | Luật ATVSLĐ 84/2015 Đ31 | Không cho dùng thiết bị hết hạn kiểm định | M7 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-12 | Bảo hiểm bắt buộc trong xây dựng | NĐ 67/2023 sửa bởi NĐ 220/2026 | Ghi rõ bên có nghĩa vụ mua từng loại | M7 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |
| PL-13 | Xác định quy định áp dụng cho hợp đồng | Luật Xây dựng 135/2025 Đ94–95; NĐ 210/2026 K1, K2 Đ33; NĐ 349/2026 (đấu thầu) | Không chỉ theo ngày ký: xét nguồn vốn, mốc phát hành hồ sơ mời thầu, đóng thầu, ký, thỏa thuận chuyển tiếp | M1 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-15 | Nghiệm thu công việc, giai đoạn, hoàn thành; thành phần ký | NĐ 207/2026 K14 Đ15; Đ22–29 | Có nghiệm thu không đạt, có điều kiện, nghiệm thu lại | M3 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-16 | Ký điện tử, lưu trữ, thời hạn lưu | Luật GDĐT Đ13; Luật Kế toán Đ41; NĐ 207/2026 K4 Đ28 | Phân biệt duyệt nội bộ với ký điện tử có giá trị pháp lý; thời hạn lưu theo nhóm hồ sơ. 09/12 (docs/71): xuất PDF để ký, tải PDF đã ký, kiểm PAdES/CMS (tài liệu không đổi, thời điểm ký, chuỗi chứng thư). Chưa chọn nhà cung cấp ký từ xa. Không kết luận giá trị pháp lý. | M3, M8 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-17 | Bảo vệ dữ liệu cá nhân khi dùng phần mềm và AI | Luật 91/2025/QH15 Đ20–22; NĐ 356/2025 | Đánh giá tác động; kiểm soát dữ liệu gửi API AI nước ngoài | M8 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-18 | Hệ thống AI: phân loại rủi ro, người giám sát, xử lý sai | Luật 134/2025/QH15 Đ9; NĐ 142/2026; QĐ 33/2026/QĐ-TTg | Phân loại theo từng chức năng AI, áp cho M1–M8, không chỉ M2 | M1–M8 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |
| PL-19 | Bảo hành, hoàn trả tiền giữ lại, bảo lãnh bảo hành | NĐ 207/2026 Đ32–33; NĐ 210/2026 Đ20 | Không tự trả tiền giữ lại chỉ vì hết hạn bảo hành; cần xác nhận hoàn thành bảo hành | M1, M7 | GPT-DE-XUAT | DA-LAM | DA-KIEM-THU |

## Yêu cầu GPT đề xuất thêm (chưa duyệt)

Chưa đưa vào phạm vi. Anh Cao Thắng duyệt từng nhóm rồi mới chuyển lên bảng trên. Căn cứ theo GPT, chưa đối chiếu.

| Mã | Yêu cầu | Căn cứ theo GPT | Liên quan M1 |
|---|---|---|---|
| PL-20 | Bảo đảm thực hiện hợp đồng | NĐ 210/2026 Đ13; Luật Xây dựng Đ83 | Có |
| PL-21 | Tạm ứng, thu hồi, bảo lãnh tạm ứng, ngoại lệ | NĐ 210/2026 Đ12 | Có |
| PL-22 | Điều kiện khởi công | Luật 135/2025 Đ48; NĐ 207/2026 Đ12 | |
| PL-23 | Thành phần hồ sơ hợp đồng, thứ tự ưu tiên tài liệu | NĐ 210/2026 Đ4–7 | Có |
| PL-24 | Loại hợp đồng và hình thức giá | NĐ 210/2026 Đ6, Đ11 | Có |
| PL-25 | Khối lượng, công việc phát sinh | NĐ 210/2026 Đ22–23 | |
| PL-26 | Điều chỉnh đơn giá, giá hợp đồng | NĐ 210/2026 Đ24 | |
| PL-27 | Điều chỉnh tiến độ, gia hạn. Đề xuất dời việc kế tiếp chỉ cảnh báo khi việc gắn mốc hợp đồng, không tự lập phụ lục (`docs/71`, `CHUA-DOI-CHIEU`) | NĐ 210/2026 Đ10, Đ25 | |
| PL-28 | Nhà thầu phụ và năng lực nhà thầu phụ | NĐ 210/2026 Đ19; NĐ 207/2026 K11 Đ15 | Có |
| PL-29 | Cấm chuyển nhượng thầu | Luật Đấu thầu 22/2023 Đ16 (cần đối chiếu sửa đổi) | Có |
| PL-30 | Khiếu nại, thời hạn thông báo | NĐ 210/2026 Đ21 | |
| PL-31 | Tạm dừng, chấm dứt hợp đồng | NĐ 210/2026 Đ26–27; Luật Xây dựng Đ85 | |
| PL-32 | Phạt vi phạm, bồi thường | Luật Xây dựng Đ86 | |
| PL-33 | Rủi ro, bất khả kháng | NĐ 210/2026 Đ18 | |
| PL-34 | Giải quyết tranh chấp | NĐ 210/2026 Đ17 | |
| PL-35 | Quyết toán, thanh lý hợp đồng | NĐ 210/2026 Đ30–31 | |
| PL-36 | Sự cố công trình, tai nạn lao động | NĐ 207/2026 K9, K18 Đ15 | |
| PL-37 | Kiểm tra nghiệm thu của cơ quan nhà nước | NĐ 207/2026 Đ25–27 | |
| PL-38 | Bàn giao, đưa công trình vào sử dụng | NĐ 207/2026 Đ29 | |
| PL-39 | Bảo vệ môi trường khi thi công | Luật BVMT 72/2020 | |
| PL-40 | Hồ sơ PCCC | Luật 55/2024/QH15 | |
| PL-41 | Hóa đơn điều chỉnh, thay thế, sai sót | NĐ 254/2026; TT 91/2026 | |
| PL-42 | Hồ sơ năng lực doanh nghiệp | NĐ 212/2026 | |
| PL-43 | Quản lý hợp đồng trúng thầu, thay đổi nhân sự so với hồ sơ dự thầu | NĐ 214/2025; NĐ 349/2026 | Có |
| PL-44 | Đánh giá tác động xử lý dữ liệu cá nhân | Luật 91/2025 Đ21–22 | |
| PL-45 | Chuyển dữ liệu ra nước ngoài, kể cả API AI | Luật 91/2025 Đ20; NĐ 356/2025 | |
| PL-46 | Phân loại rủi ro từng hệ thống AI | Luật 134/2025 Đ9; QĐ 33/2026 | |
| PL-47 | An ninh mạng, xử lý sự cố dữ liệu | Luật An ninh mạng 116/2025 | |
| PL-48 | Cập nhật cơ sở dữ liệu quốc gia về xây dựng. Đã lưu mã định danh dự án, hạng mục và tổ chức, có chỗ cắm xuất JSON; chưa kết nối vì đặc tả chưa ban hành (`docs/71`) | NĐ 207/2026 K4 Đ28; NĐ 212/2026 | |
| PL-49 | Ủy quyền ký, đại diện doanh nghiệp | Bộ luật Dân sự; Luật Doanh nghiệp | Có |
| PL-50 | Quản lý phiên bản pháp luật và chứng cứ tuân thủ | Yêu cầu quản trị, không phải điều luật | Có |
| PL-51 | Cấu trúc dự toán xây dựng theo quy định quản lý chi phí đầu tư xây dựng, khi nhập hoặc đối chiếu dự toán của chủ đầu tư (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/48 mục 4.9). Đã nhập Excel giả lập Eta/GXD và giữ mã định mức; chưa đối chiếu tệp thật (`docs/71`) | Văn bản quản lý chi phí đầu tư xây dựng hiện hành — chưa xác định số hiệu | |
| PL-52 | Thời giờ làm việc, làm thêm giờ của người lao động trên công trường: giới hạn giờ làm thêm, ghi nhận (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/49 mục 4.3; quy tắc nạp sẵn mức cảnh báo, ngưỡng để trống chờ pháp chế nhập) | Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-53 | Xe máy chuyên dùng, máy thi công: đăng ký, kiểm định an toàn kỹ thuật và bảo vệ môi trường khi lưu hành (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/49 mục 4.12) | Văn bản hiện hành về xe máy chuyên dùng — chưa xác định số hiệu | |
| PL-54 | Điều kiện người vận hành máy, thiết bị thi công: chứng chỉ, giấy phép, huấn luyện (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/49 mục 4.2, 4.12) | Văn bản hiện hành về an toàn lao động và xe máy chuyên dùng — chưa xác định số hiệu | |
| PL-55 | Phương tiện đo (cân) dùng trong giao nhận vật liệu phải được kiểm định, hiệu chuẩn theo quy định về đo lường (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/51 mục M16.4) | Luật Đo lường và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-56 | Hồ sơ dự thầu: hiệu lực hồ sơ, bảo đảm dự thầu (giá trị, thời hạn), làm rõ hồ sơ (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/51 mục M17.4) | Luật Đấu thầu và nghị định hướng dẫn hiện hành — chưa đối chiếu | |
| PL-57 | Hợp đồng lao động: loại hợp đồng, thời hạn, số lần ký có thời hạn, thử việc, nội dung bắt buộc (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 4.2; quy tắc nạp sẵn mức cảnh báo, tham số để trống) | Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-58 | Thời giờ nghỉ ngơi: nghỉ hằng năm, nghỉ lễ tết, nghỉ việc riêng có hưởng lương (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 3.4; số ngày phép và danh sách ngày lễ do nhân sự nhập, phần mềm không tự tính) | Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-59 | Bảo hiểm xã hội, y tế, thất nghiệp bắt buộc: đối tượng, tiền lương làm căn cứ đóng, tỷ lệ đóng, mức trần (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 4.6; chỉ gợi ý, không tự tính tiền khi chưa `PHAP-CHE-XAC-NHAN`) | Luật Bảo hiểm xã hội, Luật Bảo hiểm y tế, Luật Việc làm và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-60 | Thuế thu nhập cá nhân từ tiền lương, tiền công: khoản chịu thuế, giảm trừ gia cảnh, biểu thuế, khấu trừ, quyết toán (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 4.6; chỉ gợi ý như PL-59) | Luật Thuế thu nhập cá nhân và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-61 | Mức lương tối thiểu theo vùng: lương theo hợp đồng không thấp hơn mức của vùng nơi làm việc (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 4.2; tham số để trống, chỉ cảnh báo) | Nghị định quy định mức lương tối thiểu hiện hành — chưa xác định số hiệu | |
| PL-62 | Quản lý lao động: sổ quản lý lao động, báo cáo tình hình sử dụng lao động định kỳ (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/52 mục 4.11; chưa làm bản in) | Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-63 | Đánh giá mức độ hoàn thành công việc và quy chế thưởng của người sử dụng lao động: tiêu chí, thủ tục ban hành, dùng kết quả đánh giá trong quyết định về người lao động (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/53 mục 4.9; chỉ gắn quy chế của 368, kết quả KPI không tự dẫn tới quyết định nhân sự) | Bộ luật Lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | |
| PL-64 | Ghi nhận doanh thu, chi phí của hợp đồng xây dựng theo chuẩn mực và chế độ kế toán doanh nghiệp, khi đối chiếu số hiệu quả quản trị với sổ kế toán (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/54 mục 4.11; M21 là số quản trị, ghi rõ "không phải số kế toán") | Chuẩn mực kế toán về hợp đồng xây dựng và chế độ kế toán doanh nghiệp hiện hành — chưa xác định số hiệu | |
| PL-65 | Báo cáo thống kê định kỳ của doanh nghiệp xây dựng (giá trị sản xuất, sản lượng) gửi cơ quan thống kê (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/54 mục 4.11; chưa làm biểu, chờ văn bản gốc) | Luật Thống kê và chế độ báo cáo thống kê hiện hành — chưa xác định số hiệu | |
| PL-66 | Hóa đơn điện tử đầu vào: định dạng dữ liệu, kiểm tra tính hợp lệ, tra cứu trên hệ thống của cơ quan thuế (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/55 mục 4.6, 4.10; Issue #37 xin văn bản gốc) | Văn bản hiện hành về hóa đơn, chứng từ và hướng dẫn định dạng dữ liệu hóa đơn điện tử — chưa xác định số hiệu | Đọc XML theo cấu trúc TT78/2021 và QĐ 1450 đang dùng rộng rãi, cô lập ở `app/server/src/einvoice/tt78-parser.ts`. Xem trước rồi mới lưu. Không tra cứu cơ quan thuế, không kiểm chữ ký số, không kết luận hợp pháp. Chưa đối chiếu văn bản gốc (Issue #37). | M9 | CHUA-DOI-CHIEU | DANG-LAM | DA-KIEM-THU |
| PL-67 | Huấn luyện an toàn, vệ sinh lao động: nhóm đối tượng, nội dung, thời gian, chu kỳ huấn luyện lại, thẻ an toàn và giấy chứng nhận huấn luyện (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/56 mục 3.6, 4.6; Issue #39; nhóm đối tượng và chu kỳ để trống, chỉ cảnh báo) | Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | Nạp sẵn ở M23-1: quy tắc `PL-67-HUAN-LUYEN-AN-TOAN`, `CANH_BAO`, tham số trống. M23-3b: kiểm khi cấp giấy phép làm việc (người làm thiếu chứng chỉ/thẻ loại việc yêu cầu hoặc hết hạn) — chỉ cảnh báo, ghi LegalCheckResult. M23-10b: thẻ Huấn luyện – Thẻ của trang An toàn (người đang ở dự án × đủ điều kiện, lọc thiếu / sắp hết hạn — chỉ cảnh báo), in thẻ có QR chỉ chứa mã ngẫu nhiên (kiểm thử `safety-m23-10b`). |
| PL-68 | Danh mục công việc có yêu cầu nghiêm ngặt về an toàn, vệ sinh lao động và danh mục máy, thiết bị, vật tư có yêu cầu nghiêm ngặt; điều kiện người làm các công việc đó (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/56 mục 3.3, 4.3; Issue #39; cờ do pháp chế đặt, phần mềm không tự suy) | Luật An toàn, vệ sinh lao động và văn bản ban hành danh mục hiện hành — chưa xác định số hiệu | Nạp sẵn ở M23-1: quy tắc `PL-68-CONG-VIEC-NGHIEM-NGAT`, `CANH_BAO`, tham số trống; cờ "yêu cầu nghiêm ngặt" trên loại việc nguy hiểm chỉ người có quyền sửa quy tắc pháp lý đặt. M23-3b: kiểm khi cấp giấy phép làm việc (loại việc nghiêm ngặt mà người cấp không phải người phụ trách an toàn của dự án) — chỉ cảnh báo, ghi LegalCheckResult. |
| PL-69 | Khai báo, điều tra, thống kê, báo cáo tai nạn lao động và sự cố kỹ thuật gây mất an toàn lao động; báo cáo định kỳ công tác an toàn, vệ sinh lao động (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/56 mục 3.5, 4.7; Issue #39; thời hạn để trống, mẫu là chỗ cắm; liên quan PL-36) | Luật An toàn, vệ sinh lao động và văn bản hướng dẫn hiện hành — chưa xác định điều khoản | Nạp sẵn ở M23-1: quy tắc `PL-69-KHAI-BAO-TAI-NAN`, `CANH_BAO`, tham số trống. M23-5: khi tiếp nhận sự cố đọc `phanLoaiSuCo`, `nghiaVuBaoCao` (trống thì không phân loại, không nghĩa vụ, không tính hạn); nhắc nghĩa vụ sắp hạn; kiểm thử `tests/server/safety-m23-5.test.ts` (TC M23 số 7). M23-7: báo cáo định kỳ — bảng số liệu an toàn xuất Excel theo tháng, 6 tháng, năm theo bố cục riêng của phần mềm (ghi rõ là chỉ số nội bộ); bản in theo mẫu nhà nước vẫn là chỗ cắm `CHUA-DOI-CHIEU`; kiểm thử `tests/server/safety-m23-7.test.ts`. |
| PL-70 | Giám sát bằng camera tại nơi làm việc: thông báo cho người lao động, nội quy hoặc quy chế về giám sát, biển báo khu vực có camera, mục đích và giới hạn sử dụng hình ảnh (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/57 mục 4.9; chỉ cảnh báo vàng trên cấu hình camera của dự án khi thiếu, không chặn; liên quan PL-17, PL-44) | Bộ luật Lao động, Luật Bảo vệ dữ liệu cá nhân và văn bản hướng dẫn hiện hành — chưa xác định điều khoản || Nạp sẵn ở M24-5: quy tắc `PL-70-GIAM-SAT-CAMERA`, `CANH_BAO`, `CHUA_DOI_CHIEU`, tham số trống. Hồ sơ theo dự án (ngày thông báo, quy chế, biển báo) ở M24-8; thiếu thì cảnh báo vàng, không chặn. M24-5 thêm năm chức năng camera vào sổ AI (PL-18), dòng "ảnh camera" vào bảng kê dữ liệu cá nhân (PL-17), quyền mở ảnh minh chứng có nhật ký truy cập; kiểm thử `tests/server/camera-m24-5.test.ts`. |
| PL-71 | Báo cáo của nhà thầu thi công cho chủ đầu tư trong quá trình thi công (tiến độ, khối lượng, chất lượng, an toàn): nội dung, kỳ báo cáo theo quy định quản lý chất lượng thi công và theo hợp đồng (luồng B đề xuất 27/11, `CHUA-DOI-CHIEU`, docs/58 mục B.5, B.8; báo cáo tuần trong phần mềm là mẫu nội bộ, không khẳng định đúng mẫu nào; chỉ nhắc hạn theo cấu hình). Đã thêm bản nháp tóm tắt bằng lời, người lập sửa, không tự gửi (`docs/71`) | Văn bản hiện hành về quản lý chất lượng, thi công xây dựng và hợp đồng thi công — chưa xác định điều khoản | |
| PL-72 | Công tác văn thư: đăng ký, quản lý văn bản đến – đi, số và ký hiệu văn bản, thể thức và kỹ thuật trình bày, quản lý văn bản điện tử, độ khẩn (luồng B đề xuất 29/11, `CHUA-DOI-CHIEU`, docs/61 mục 4.5, 4.12, Issue #40; mẫu số – ký hiệu là cấu hình, chờ xác định doanh nghiệp áp dụng bắt buộc hay tham khảo) | Văn bản hiện hành về công tác văn thư — chưa xác định số hiệu | |
| PL-73 | Lưu trữ tài liệu: thời hạn bảo quản theo nhóm hồ sơ (kế toán, đầu tư xây dựng, lao động, hành chính), lưu trữ tài liệu điện tử, thủ tục tiêu hủy tài liệu hết giá trị (luồng B đề xuất 29/11, `CHUA-DOI-CHIEU`, docs/61 mục 3.2, 4.4, Issue #40; số năm để trống = không đến hạn, không tự hủy) | Luật Lưu trữ và văn bản hướng dẫn, Luật Kế toán (lưu trữ chứng từ), văn bản về lưu trữ hồ sơ công trình — chưa xác định điều khoản | |
| PL-74 | Bảo vệ bí mật nhà nước: tài liệu bí mật nhà nước không lưu, truyền trên hệ thống chưa đủ điều kiện; độ mật trong phần mềm chỉ là phân loại nội bộ, có dòng nhắc khi tải lên (luồng B đề xuất 29/11, `CHUA-DOI-CHIEU`, docs/61 mục 2, 3.2, 4.12, Issue #40) | Luật Bảo vệ bí mật nhà nước và văn bản hướng dẫn — chưa xác định điều khoản | |
| PL-75 | Ghi âm, ghi hình cuộc gọi và cuộc họp: thông báo, sự đồng ý của người tham gia, quyền đối với hình ảnh và giọng nói, mục đích và thời hạn sử dụng bản ghi (luồng B đề xuất 29/11, `CHUA-DOI-CHIEU`, docs/62 mục 4.9, 4.10, Issue #41; mặc định tắt ghi, khi bật luôn báo trước cho mọi người) | Bộ luật Dân sự, Luật Bảo vệ dữ liệu cá nhân và văn bản hướng dẫn — chưa xác định điều khoản | |
| PL-76 | Lưu trữ dữ liệu trao đổi nội bộ và dữ liệu người dùng: thời hạn lưu tin nhắn, cuộc gọi; lưu dữ liệu tại Việt Nam khi dùng dịch vụ ngoài; cung cấp dữ liệu khi cơ quan có thẩm quyền yêu cầu (luồng B đề xuất 29/11, `CHUA-DOI-CHIEU`, docs/62 mục 4.7, 4.9, 4.10, Issue #41; thời hạn lưu để trống = giữ, nhà cung cấp gọi bên ngoài cần văn bản đồng ý của 368; cần xác định hệ thống nội bộ có thuộc đối tượng áp dụng không) | Luật An ninh mạng, Luật Dữ liệu và văn bản hướng dẫn — chưa xác định điều khoản | |
| PL-77 | Quản lý chất lượng thi công xây dựng của nhà thầu: kế hoạch và biện pháp kiểm tra, điểm dừng chờ giám sát chấp thuận, xử lý sản phẩm không phù hợp (NCR), hồ sơ quản lý chất lượng (luồng B đề xuất 30/11, `CHUA-DOI-CHIEU`, docs/64 mục 4.1, 4.4, 4.8, Issue #42; phần mềm chỉ cảnh báo khi nghiệm thu còn NCR mở, thiếu mục kiểm tra, điểm dừng chưa chấp thuận) | Luật Xây dựng, nghị định quản lý chất lượng và thi công xây dựng hiện hành — chưa xác định điều khoản | |
| PL-78 | Thí nghiệm chuyên ngành xây dựng: điều kiện phòng thí nghiệm, lấy và bảo quản mẫu, tiêu chuẩn đánh giá kết quả thí nghiệm vật liệu và kết cấu (luồng B đề xuất 30/11, `CHUA-DOI-CHIEU`, docs/64 mục 3.3, 4.3, Issue #42; phần mềm không áp công thức đánh giá nào, người có thẩm quyền kết luận) | Quy định về thí nghiệm chuyên ngành xây dựng, tiêu chuẩn quốc gia liên quan — chưa xác định văn bản | |
| PL-79 | Trách nhiệm vật chất của người lao động khi làm hư hỏng, mất dụng cụ, thiết bị: thủ tục, mức bồi thường, khấu trừ tiền lương (luồng B đề xuất 30/11, `CHUA-DOI-CHIEU`, docs/64 mục 3.7, 4.7, Issue #42; phần mềm chỉ ghi biên bản và đề nghị bồi thường, không tự trừ lương) | Bộ luật Lao động và văn bản hướng dẫn — chưa xác định điều khoản | |
| PL-80 | Khai, nộp thuế đối với hoạt động xây dựng ở địa bàn cấp tỉnh khác nơi đóng trụ sở (thuế vãng lai ngoại tỉnh): đối tượng, tỷ lệ, thời điểm, nơi khai; xác định "khác tỉnh" theo đơn vị hành chính hiện hành (**BỎ 04/12/2026: 368 trả lời phòng kế toán tự hạch toán, phần mềm không làm**; luồng B đề xuất 03/12, `CHUA-DOI-CHIEU`, docs/67 mục 4.4, 4.8, Issue #43; phần mềm chỉ cảnh báo khi trình kỳ thanh toán nhận thầu, lập hóa đơn ra cho công trình khác tỉnh trụ sở, không tính thuế, không chặn) | Luật Quản lý thuế và văn bản hướng dẫn hiện hành; văn bản sắp xếp đơn vị hành chính cấp tỉnh — chưa xác định điều khoản | |
| PL-81 | Đối chiếu ngày giữa biên bản nghiệm thu, nhật ký, thời tiết, chấm công vị trí và vé giao vật liệu. Chỉ cảnh báo, không chặn trình hồ sơ (docs/72) | Nghị định 207/2026 — chưa xác định điều khoản. Cần luật sư đối chiếu bản gốc | Danh sách quy tắc là vận hành, phòng kỹ thuật 368 cần duyệt | M3, M2 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |
| PL-82 | Đèn sẵn sàng kiểm tra của từng công trình: hồ sơ hoàn thành, chỉ huy trưởng, kiểm định, bảo hiểm bắt buộc và lỗi đối chiếu ngày. Chỉ cảnh báo (docs/72) | Gom PL-05, PL-09, PL-11, PL-12, PL-81 — các căn cứ đó chưa đối chiếu bản gốc | Ngưỡng "sắp hết hạn kiểm định" là số ngày của 368, không phải hạn luật | M6, M7 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |
| PL-83 | Dự báo vốn đầu tư công theo kế hoạch vốn năm: nghiệm thu, lập hồ sơ, gửi cơ quan thanh toán, tiền về. Cảnh báo khi khối lượng đã nghiệm thu vượt kế hoạch. Số ngày cơ quan thanh toán là cấu hình, không phải thời hạn trong nghị định (docs/72) | Nghị định 254/2025 (thay Nghị định 99/2021) — chưa xác định điều khoản về giải ngân trong kế hoạch vốn năm. Cần luật sư đối chiếu | Liên quan PL-04 | M4, M5 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |
| PL-84 | Khi có nghị định mới, liệt kê hợp đồng còn theo quy định cũ, hợp đồng theo văn bản mới và mẫu biểu cần xem, dựa trên trạng thái PL-13 và nội dung pháp chế nhập (docs/72) | Điều khoản chuyển tiếp — chưa xác định điều. Cần luật sư nhập | Không tự bịa điều khoản | M1 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |
| PL-85 | Vòng đời thông tin bốn trạng thái (Đang soạn, Chia sẻ, Phát hành, Lưu trữ) cho bản vẽ; chỉ bản Phát hành đang thi công hiện là "được dùng thi công"; bắt buộc qua Chia sẻ trước Phát hành là cấu hình của 368, mặc định tắt (VC-1, docs/74, Issue #51). VC-1c áp cho mô hình IFC (phiên bản, ghi nhận duyệt theo văn bản); VC-1d áp cho hồ sơ thiết kế trong kho M28 (loại hồ sơ là cấu hình) | TCVN 14177-1:2024 (ISO 19650-1) — chưa có văn bản gốc | Chỉ đặt tên trạng thái và khóa sửa khi đang chia sẻ; không thêm quy tắc chặn pháp lý | M6, M28 | CHUA-DOI-CHIEU | DA-LAM | DA-KIEM-THU |

## Ca kiểm thử pháp lý (theo GPT)

Dùng khi lập trình các phân hệ liên quan. Ca nào thuộc M1 đã đưa vào mục 8 của `docs/40`.

TC-PL-001 hợp đồng đầu tư công ký trước 1/7/2026 không tự áp luật mới · 002 ký sau 1/7 nhưng đóng thầu trước đó · 003 hợp đồng cũ, hóa đơn tháng 11/2026 theo luật thuế hiện hành · 004 tạm ứng 35% vốn đầu tư công cần hồ sơ ngoại lệ · 005 tạm ứng 35% vốn tư nhân không tự kết luận vi phạm · 006 tạm ứng trên 1 tỷ chưa có bảo lãnh · 007 đến mốc thu hồi mà còn dư tạm ứng · 008 đã nghiệm thu chưa thu tiền vẫn lập hóa đơn · 009 hợp đồng trọn gói không đòi xác nhận từng khối lượng · 010 chỉ huy trưởng có chứng chỉ nhưng thiếu kinh nghiệm · 011 thiết bị hết hạn kiểm định · 012 nghiệm thu thiếu người ký có thẩm quyền · 013 hết bảo hành chưa có xác nhận thì không giải phóng bảo đảm · 014 sửa hồ sơ đã ký điện tử tạo phiên bản mới · 015 AI tạo nhật ký có thông tin không có nguồn · 016 gửi dữ liệu CCCD tới API AI chưa duyệt · 017 pháp luật đổi khi hợp đồng đang thực hiện · 018 phát sinh chưa được chấp thuận không vào giá trị thanh toán · 019 nhà thầu phụ không đủ điều kiện · 020 công trình có nguy cơ mất an toàn.
