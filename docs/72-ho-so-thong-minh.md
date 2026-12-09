# Hồ sơ thông minh

Bản này ghi những gì đã làm theo mục B của đề xuất ngày 9/12/2026, sau khi anh Thắng duyệt làm. Mọi chỗ dẫn nghị định đều **chưa đối chiếu bản gốc**. Cần luật sư xem trước khi coi là đúng mẫu nhà nước. Phần mềm chỉ cảnh báo hoặc soạn nháp, không chặn trình hồ sơ và không tự kết luận vi phạm.

## Đã làm

1. **Nói một lần, ra đủ giấy.** Ở trang Nhật ký (mục "Nói một lần, ra đủ giấy") và thẻ "Nói một lần" của Hồ sơ thông minh. Người lập nói bằng micro của trình duyệt hoặc dán chữ. Máy soạn điều kiện thi công, nhân lực, thiết bị, công việc và khối lượng, sự cố, kiến nghị, cùng phiếu yêu cầu nghiệm thu nếu lời nói có việc đã xong. Người lập bấm lưu thì mới thành nhật ký nháp và phiếu nháp. Dòng còn nhãn "AI đề xuất" thì chưa gửi xác nhận được. Khối lượng chưa ghi thẳng vào tiến độ: tiến độ vẫn lấy từ nhật ký đã xác nhận. Nhận dạng giọng nói trên máy chủ chỉ chạy khi có cả địa chỉ `NHAN_DANG_GIONG_NOI_URL` và khóa `NHAN_DANG_GIONG_NOI_KHOA`. Không có khóa thì không gửi âm thanh đi đâu, và màn hình nói rõ hãy dùng micro của trình duyệt hoặc dán chữ. Căn cứ mô tả Phụ lục IIa Nghị định 207/2026 (PL-01, PL-15, PL-17, PL-18) — **cần luật sư đối chiếu**, chưa có văn bản gốc trong `docs/van-ban-goc/`.

2. **Soi hồ sơ khớp thực tế** (PL-81). Máy so ngày biên bản nghiệm thu với nhật ký, ngày phiếu thí nghiệm, ngày đổ bê tông với câu thời tiết mưa to / mưa rào / dông trong nhật ký, người tự ký với lần chấm vào trong phạm vi công trường, và biên bản giống nghiệm thu lớp vật liệu với phiếu giao hoặc vé giao. Chưa có chấm công vị trí thì không kết luận ai vắng mặt. Chỉ cảnh báo. **Chưa xác định số điều** của Nghị định 207/2026. Phòng kỹ thuật cần duyệt danh sách quy tắc.

3. **Đèn sẵn sàng kiểm tra** (PL-82). Mỗi công trình có đèn xanh, vàng hoặc đỏ và năm dòng: hồ sơ hoàn thành (PL-05), chỉ huy trưởng (PL-09), kiểm định thiết bị (PL-11), bảo hiểm bắt buộc (PL-12), lỗi soi hồ sơ (PL-81). Thiếu chỉ cảnh báo. Ngưỡng "sắp hết hạn kiểm định" là 30 ngày do phần mềm đặt để nhắc, không phải hạn trong luật.

4. **Vốn nhà nước** (PL-83, liên quan PL-04). Với người có quyền xem dòng tiền: kế hoạch vốn năm (số nguyên đồng), bốn mốc nghiệm thu → lập hồ sơ → gửi cơ quan thanh toán → tiền về, và cảnh báo khi giá trị đã nghiệm thu trong năm vượt kế hoạch. Số ngày cơ quan thanh toán để trống thì máy không đoán ngày tiền về. Số đó do kế toán nhập, **không lấy từ nghị định**. Nghị định 254/2025 được nêu là thay Nghị định 99/2021; **chưa ghi số điều**, cần luật sư đối chiếu.

5. **Gom hồ sơ đề nghị gia hạn.** Chọn hợp đồng và khoảng ngày (hiện màn hình gom lý do mưa). Máy lấy nhật ký, ngày mưa trong nhật ký, ảnh có dấu thời gian, công văn, câu hỏi kỹ thuật chưa trả lời, việc trên đường găng (bản tiến độ đang dùng). Văn bản là bản nháp, ghi rõ cần phòng hợp đồng duyệt mẫu. Bấm lưu thì tạo thay đổi hợp đồng loại gia hạn ở trạng thái nháp, số ngày gia hạn để 0 cho đến khi phòng hợp đồng chọn mốc.

6. **Bản đồ khi luật đổi** (PL-84, dựa trên PL-13). Sẵn hai dòng do đề xuất nêu, đều gắn cờ chưa đối chiếu: Nghị định 207/2026 (hiệu lực 1/7/2026, thay 06/2021) và Nghị định 254/2025 (hiệu lực 26/9/2025, thay 99/2021). Ngày này lấy từ đề xuất, **chưa đối chiếu bản gốc**. Hợp đồng xếp vào "còn luật cũ", "theo luật mới" hoặc "cần xem xét" theo trạng thái quy định áp dụng đã có. Pháp chế toàn công ty thêm được văn bản mới. Điều khoản chuyển tiếp để trống cho đến khi luật sư nhập.

7. **Lịch việc sợ mưa.** Lấy dự báo vài ngày từ Open-Meteo (không cần khóa), cùng nguồn thời tiết của nhật ký. Việc có chữ bê tông, thảm nhựa, sơn kẻ, đắp đất được gợi ý là sợ mưa. Người có quyền sửa tiến độ đánh dấu được việc nào thật sự sợ mưa. Máy chỉ gợi ý ngày khác, **không tự dời tiến độ**. Công trình chưa có tọa độ thì báo không lấy được dự báo.

8. **Sổ tay nghiệm thu** (PL-78). Kỹ sư nhập tên việc, tên thí nghiệm và số lần tối thiểu. Ô sai số chỉ là câu nhắc, máy không so số đo. Không có số TCVN nào viết sẵn. Khi xem, máy đếm phiếu thí nghiệm đã có theo tên.

Trang vào từ mục **Hồ sơ thông minh** trong nhóm Thi công (không chiếm ô trên thanh điện thoại).

## Chưa làm

- **Zalo hai chiều.** Cần tài khoản Zalo Official đã xác thực và cách tính lương khoán theo quy chế của công ty. Phần gửi thông báo một chiều đã có ở nhánh khác. Chưa nối tin nhắn tới thành chấm công hay khối lượng.
- **AI đếm và đo từ ảnh.** Cần mô hình có giấy phép và ảnh mẫu thật ngoài kho dữ liệu giả lập. Kết quả cũng chỉ được là đề xuất. Chưa làm.

## Phụ thuộc

Nhánh này đứng trên nhánh của pull request 47 (đường găng, và bên dưới là pull request 44: thời tiết nhật ký, chấm công vị trí). Soi hồ sơ và lịch mưa dùng thời tiết cùng chấm công vị trí. Hồ sơ gia hạn dùng đường găng.

## Kiểm thử

`tests/server/unique-rules.test.ts` kiểm các quy tắc không cần cơ sở dữ liệu. `tests/server/unique-api.test.ts` kiểm lưu nháp, kế hoạch vốn và đèn trên PostgreSQL, toàn dữ liệu giả.
