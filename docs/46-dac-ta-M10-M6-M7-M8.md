# Đặc tả M10, M6, M7, phần còn lại của M8, tổng quan lãnh đạo

Bản 0.1 — 26/11/2026. Các căn cứ pháp lý đều chưa đối chiếu bản gốc.

## M10 — Đề trình, hỏi đáp kỹ thuật, tồn tại hiện trường
- **Đề trình hồ sơ** (biện pháp thi công, vật liệu, bản vẽ thi công, nhà thầu phụ): loại, nội dung, tệp, người nhận, hạn trả lời, kết quả (`CHAP_THUAN`, `CHAP_THUAN_CO_Y_KIEN`, `KHONG_CHAP_THUAN`, `TRINH_LAI`), các vòng trình lại.
- **Hỏi đáp kỹ thuật**: câu hỏi gắn bản vẽ, vị trí; người trả lời; hạn; ảnh hưởng chi phí hoặc tiến độ (có, không) để nối sang phát sinh sau này.
- **Tồn tại hiện trường**: vị trí, ảnh, mức độ, người chịu trách nhiệm, hạn sửa, ảnh sau sửa, người đóng.
- Quy tắc: quá hạn vào bảng nhắc hạn; người mở không tự đóng tồn tại chất lượng; tài khoản ngoài (tư vấn, chủ đầu tư) trả lời được trong phạm vi dự án.
- Kiểm thử: quá hạn sinh nhắc; trình lại giữ lịch sử các vòng; người mở không tự đóng; tài khoản ngoài không thấy dự án khác.
- Việc: M10-1 dữ liệu, API, nhắc hạn · M10-2 màn hình web và điện thoại.

## M6 — Hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ
- **Danh mục hồ sơ hoàn thành** theo dự án: cây mục theo PL-05 (bộ mặc định theo Phụ lục VII, `CHUA-DOI-CHIEU`, sửa được), mỗi mục có bên chịu trách nhiệm, bắt buộc hay không, trạng thái (`CHUA_CO`, `DANG_LAP`, `DU`, `KHONG_AP_DUNG` có lý do).
- Tự gom tài liệu đã có: hợp đồng, nhật ký, biên bản nghiệm thu, chứng chỉ vật liệu, bản vẽ hoàn công; báo tỷ lệ hoàn thành hồ sơ theo hạng mục.
- **Hồ sơ vật liệu** (PL-06): lô, nhà cung cấp, chứng từ xuất xứ, chất lượng, kết quả thí nghiệm, hợp quy (chỉ bắt buộc khi vật tư được đánh dấu thuộc diện); liên kết phiếu nhập M9 và biên bản nghiệm thu.
- **Bản vẽ** (PL-07): loại (thiết kế, điều chỉnh đã duyệt, hoàn công), phiên bản, người duyệt; bản cũ giữ nguyên, bản hiện hành rõ ràng.
- Xuất mục lục và gói tệp nén theo cây; in khi cơ quan yêu cầu (PL-02).
- Kiểm thử: PL-05 mục bắt buộc thiếu thì hồ sơ chưa đủ; PL-06 vật tư thuộc diện hợp quy thiếu chứng nhận thì cảnh báo ở nghiệm thu; PL-07 bản vẽ điều chỉnh chưa duyệt không thành bản hiện hành; gói xuất đúng cây và đủ tệp.
- Việc: M6-1 danh mục, tự gom, tỷ lệ hoàn thành · M6-2 hồ sơ vật liệu, bản vẽ, xuất gói, màn hình.

## M7 — Nhắc hạn tổng hợp: bảo hiểm, kiểm định, bảo hành
- Mở rộng bảng nhắc hạn của M1 thành một trung tâm nhắc hạn: bảo lãnh, chứng chỉ, bảo hiểm (PL-12: loại, bên có nghĩa vụ mua, số hợp đồng, hiệu lực), kiểm định thiết bị (PL-11: thiết bị, loại kiểm định, hạn; thiết bị hết hạn hiện "không đủ điều kiện sử dụng", TC-PL-011), bảo hành công trình (PL-19: thời hạn, yêu cầu sửa chữa, xác nhận hoàn thành bảo hành; TC-PL-013 hết hạn chưa có xác nhận thì không cho hoàn trả tiền giữ lại hay giải phóng bảo lãnh bảo hành), nhật ký chưa xác nhận, tồn tại nghiệm thu, đề trình quá hạn, hạn thanh toán.
- Gửi nhắc trong ứng dụng; lớp `Notifier` để sau thêm email, Zalo (bản mặc định chỉ ghi trong ứng dụng).
- Kiểm thử: TC-PL-011, TC-PL-013; một mục không nhắc trùng trong cùng mốc; người dùng chỉ nhận nhắc của dự án mình.
- Việc: M7-1 bảo hiểm, kiểm định, bảo hành, trung tâm nhắc hạn · M7-2 màn hình và lớp gửi nhắc.

## M8 (phần còn lại) — Nhật ký truy cập, tài khoản ngoài, dữ liệu cá nhân, AI
- Nhật ký truy cập: đăng nhập, xem và xuất dữ liệu nhạy cảm (đơn giá, công nợ, hồ sơ nhân sự), thay đổi quyền; không sửa xóa được; tra theo người, thời gian.
- Tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ): chỉ thấy đúng phần việc được mời.
- PL-17: bảng kê dữ liệu cá nhân hệ thống giữ (trường, mục đích, thời hạn lưu), chức năng xuất và xóa theo yêu cầu chủ thể, cờ cho phép gửi dữ liệu ra dịch vụ ngoài theo dự án (mặc định tắt).
- PL-18: sổ đăng ký chức năng AI (mục đích, mức rủi ro tự đánh giá, người giám sát), nhật ký mỗi lần AI đề xuất và người duyệt.
- Form lập mới trên giao diện cho các đối tượng M1 còn thiếu (dự án, hợp đồng, phụ lục, tạm ứng, bảo lãnh, nhân sự).
- Kiểm thử: nhật ký truy cập ghi đủ khi xuất Excel có đơn giá; thầu phụ không thấy hợp đồng nhận thầu; TC-PL-016 dự án chưa bật cờ thì lời gọi AI ngoài bị chặn; xóa dữ liệu cá nhân theo yêu cầu giữ lại phần pháp luật buộc lưu (đánh dấu, không xóa chứng từ).
- Việc: M8-1 form lập mới M1 · M8-2 nhật ký truy cập, tài khoản ngoài · M8-3 dữ liệu cá nhân, sổ AI.

## Tổng quan lãnh đạo và bản chạy thử
- Một màn hình cho ban giám đốc: giá trị hợp đồng phần 368, đã nghiệm thu, đã xuất hóa đơn, đã thu, công nợ quá hạn, tạm ứng chưa thu hồi, bảo lãnh sắp hết hạn, cảnh báo vượt định mức, nhật ký chưa xác nhận, theo từng dự án và toàn công ty; bấm vào số nào ra danh sách gốc số đó.
- Bộ dữ liệu giả lập toàn chuỗi (nối tiếp bộ M1): 30 ngày nhật ký, 3 đợt nghiệm thu, 2 kỳ thanh toán, hóa đơn, thu tiền một phần, vật tư có một trường hợp vượt định mức; kịch bản trình diễn 15 phút trong `docs/50`.
- Việc: TQ-1 màn hình tổng quan · TQ-2 dữ liệu giả lập toàn chuỗi, bài nghiệm thu toàn chuỗi, cập nhật `docs/50` và README.

## Ghi chú triển khai TQ-1 (quyết định của phiên tự động, 27/11/2026)
- **API `GET tong-quan`** (chỉ đọc; `?ngay=YYYY-MM-DD` để xem tại một ngày): mỗi dự án người gọi được xem một dòng, kèm dòng tổng. **Không có công thức mới** — mỗi số lấy đúng từ nơi đã tính nó: giá trị hợp đồng phần 368 (báo cáo giá trị M1, theo phiên bản đang hiệu lực); đã nghiệm thu, đã xuất hóa đơn, đã thu (ba mốc M5-1); còn phải thu, phải thu quá hạn, còn phải trả và phải trả thầu phụ quá hạn (báo cáo công nợ M5-2); tạm ứng chưa thu hồi (đã cấp đã duyệt trừ đã thu hồi, M1 và M4-2); bảo lãnh sắp hết hạn và đã quá hạn (cùng mốc với bảng nhắc hạn); vượt định mức mức cảnh báo và mức cần duyệt (bảng định mức M9-2); nhật ký chờ xác nhận và quá hạn xác nhận (M2). Bài kiểm thử so từng số với API gốc.
- **"Tạm ứng chưa thu hồi" tách hai số** vì đặc tả không nói rõ: tạm ứng 368 đã nhận của chủ đầu tư còn bị trừ dần, và tạm ứng 368 đã cấp cho thầu phụ chưa thu hồi. Tương tự "công nợ quá hạn" có cả phải thu và phải trả thầu phụ.
- **Phần của 368 trong liên danh**: công nợ theo phần việc từng kỳ (như M5-2). Đã nghiệm thu, đã xuất hóa đơn, đã thu, tạm ứng đã nhận của hợp đồng liên danh **chia theo tỷ trọng giá trị thành viên**, vì hệ thống chưa ghi các số này theo từng thành viên; dòng dự án có nhãn "Có liên danh" và màn hình có ghi chú. Cần 368 xác nhận cách chia này có dùng được cho báo cáo lãnh đạo không.
- **Quyền**: ai đăng nhập cũng mở được màn hình; mỗi người chỉ thấy dự án của mình. Trong một dự án, số cần quyền riêng mà người xem không có thì máy chủ trả `null` và màn hình ghi "không được xem" (không hiện 0): các số dòng tiền cần quyền xem dòng tiền (chỉ huy trưởng không thấy công nợ); số của hợp đồng giao thầu cần quyền xem đơn giá giao thầu; vượt định mức cần quyền xem kho. Dòng tổng chỉ cộng dự án xem được và ghi "chưa gồm N dự án".
- **Màn hình** (mục "Tổng quan" của menu, bỏ nhãn "Sắp có"): 11 ô số liệu toàn công ty; bảng tiền theo từng dự án; bảng việc cần theo dõi theo từng dự án; dòng dự án có nợ quá hạn, bảo lãnh quá hạn, vượt định mức cần duyệt hoặc nhật ký quá hạn xác nhận được tô màu. **Bấm vào số nào của một dự án ra danh sách gốc**: giá trị hợp đồng và tạm ứng → trang dự án (danh sách hợp đồng, tạm ứng ở thẻ Tạm ứng của hợp đồng); đã nghiệm thu → thẻ Ba mốc; hóa đơn → thẻ Hóa đơn; đã thu → thẻ Thu chi; công nợ → thẻ Công nợ; bảo lãnh → sổ bảo lãnh; vượt định mức → thẻ Định mức của kho; nhật ký → lịch nhật ký. Giao diện không tự cộng: cả số toàn công ty cũng là số máy chủ trả.
- **Chưa làm**: số toàn công ty chưa bấm ra danh sách gộp nhiều dự án (chỉ bảo lãnh có sổ toàn công ty; các số khác bấm theo từng dự án); biểu đồ, so sánh theo thời gian; công nợ nhà cung cấp vật tư (M9-4) chưa đưa vào tổng quan vì đặc tả không liệt kê; trang mở đầu sau đăng nhập vẫn là danh sách dự án; chưa tối ưu tốc độ cho hàng trăm hợp đồng (đang tính lần lượt từng hợp đồng mỗi lần mở).
