# Đặc tả M5 — Nghiệm thu, hóa đơn, thu tiền và công nợ hợp đồng

Bản 0.1 — 26/11/2026. Căn cứ: PL-10, PL-03, CON-04 (chưa đối chiếu bản gốc). Chưa kết nối phần mềm kế toán và hóa đơn điện tử; để sẵn lớp kết nối, bản này nhập tay hoặc nhập từ Excel.

## 1. Mục tiêu
Một bảng nối ba mốc cho từng kỳ: đã nghiệm thu – đã xuất hóa đơn – đã thu tiền; biết ai đang nợ ai bao nhiêu, quá hạn bao lâu; xử lý thu hộ, chi hộ trong liên danh.

## 2. Dữ liệu
- **Nghĩa vụ hóa đơn**: sinh từ biên bản nghiệm thu đã ký (PL-10): giá trị, ngày phát sinh, hạn lập, trạng thái (`CHO_LAP`, `DA_LAP`, `MIEN` có lý do).
- **Hóa đơn**: chiều (bán ra, mua vào), số, ký hiệu, ngày, đối tác, giá trị trước thuế, thuế suất (phần vạn), thuế, liên kết kỳ thanh toán và nghĩa vụ; hóa đơn điều chỉnh, thay thế trỏ về hóa đơn gốc.
- **Thu, chi**: ngày, số tiền, đối tác, hợp đồng, kỳ, chứng từ, phân bổ vào hóa đơn hoặc kỳ.
- **Công nợ**: phải thu chủ đầu tư, phải trả thầu phụ theo hợp đồng và kỳ; tuổi nợ theo hạn thanh toán.
- **Thu hộ, chi hộ liên danh**: tiền về đầu mối, phân bổ cho thành viên theo phần việc của kỳ (bảng phân bổ M1 đã chừa); phần lẻ dồn dòng chỉ định.

## 3. Quy tắc
- TC-PL-008: đã nghiệm thu mà chưa thu tiền vẫn sinh nghĩa vụ lập hóa đơn. TC-PL-003: nghĩa vụ hóa đơn theo quy định tại ngày phát sinh, không phụ thuộc quy định áp dụng cho hợp đồng.
- Hạn lập hóa đơn lấy từ bộ quy tắc pháp lý; quá hạn chỉ cảnh báo.
- Tiền thu phân bổ không vượt giá trị hóa đơn hoặc kỳ; thừa thành "thu trước chưa phân bổ".
- Báo cáo doanh thu, công nợ của 368 chỉ tính phần việc của 368 trong liên danh.
- Nhắc hạn thanh toán trước và sau hạn theo mốc cấu hình; bảng tuổi nợ 0–30, 31–60, 61–90, trên 90 ngày.
- Lớp kết nối kế toán: giao diện `AccountingConnector` với bản mặc định xuất, nhập Excel.

## 4. Quyền
Kế toán: lập hóa đơn, thu chi, phân bổ. Kế toán trưởng: duyệt phân bổ liên danh. Giám đốc dự án, ban giám đốc: xem. Chỉ huy trưởng: không thấy công nợ.

## 5. Màn hình
Bảng ba mốc theo hợp đồng; sổ hóa đơn; sổ thu chi; công nợ và tuổi nợ; phân bổ liên danh; dự báo dòng tiền 90 ngày từ hạn thanh toán các kỳ.

## 6. Kiểm thử bắt buộc
1. PL-10 (TC-PL-008): nghiệm thu ký xong sinh nghĩa vụ hóa đơn dù chưa thu tiền.
2. TC-PL-003: hợp đồng theo quy định cũ vẫn sinh nghĩa vụ hóa đơn theo quy tắc hiện hành.
3. Thu một phần, nhiều lần: công nợ và tuổi nợ đúng.
4. Thu hộ liên danh 100 tỷ chia 40/60 có số lẻ: tổng phân bổ bằng số thu.
5. Hóa đơn điều chỉnh giảm làm công nợ giảm đúng.
6. Báo cáo của 368 không cộng phần của thành viên khác.
7. Quyền: chỉ huy trưởng gọi API công nợ bị từ chối.

## 7. Chia việc
M5-1 nghĩa vụ hóa đơn, hóa đơn, thu chi, phân bổ · M5-2 công nợ, tuổi nợ, nhắc hạn, thu chi hộ liên danh · M5-3 màn hình, dự báo dòng tiền, xuất nhập Excel.
