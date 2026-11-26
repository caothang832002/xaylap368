# Đặc tả M2 — Nhật ký thi công

Bản 0.1 — 26/11/2026. Căn cứ: PL-01, PL-08, PL-18 (`docs/10`), đều chưa đối chiếu bản gốc. Dựng theo quy định pháp luật; mẫu riêng của 368 (nếu có) nạp sau dạng cấu hình.

## 1. Mục tiêu
Cán bộ công trường ghi nhật ký hằng ngày trên điện thoại, kể cả khi mất mạng, nói thay cho gõ; chỉ huy trưởng và tư vấn giám sát xác nhận; khối lượng trong nhật ký là nguồn cho nghiệm thu (M3) và thanh toán (M4).

## 2. Dữ liệu
- **Nhật ký ngày**: dự án, hợp đồng, ngày, ca, người lập, trạng thái (`NHAP`, `CHO_XAC_NHAN`, `DA_XAC_NHAN`, `TU_CHOI`), thời tiết (sáng, chiều, đêm), khóa đồng bộ do máy khách sinh (chống ghi trùng khi gửi lại).
- **Dòng công việc**: hạng mục WBS, dòng BOQ (khóa dòng ổn định), vị trí (lý trình, cấu kiện), mô tả, khối lượng thực hiện trong ngày (số nguyên kèm số chữ số thập phân như M1), đơn vị.
- **Nhân lực, thiết bị** trong ngày: loại, số lượng, đơn vị thi công (368 hoặc thầu phụ).
- **Vật tư đưa vào sử dụng**: vật tư, số lượng, lô (liên kết M9 khi có).
- **Sự việc**: loại (an toàn, chất lượng, dừng thi công, thay đổi thiết kế, kiến nghị, ý kiến giám sát), mô tả, mức độ, người liên quan. Sự việc an toàn mức nặng tạo lệnh dừng thi công (PL-08) cần điều kiện cho thi công lại.
- **Ảnh, tệp**: có mã băm, thời điểm chụp, tọa độ nếu thiết bị cho phép.
- **Xác nhận**: người, vai trò (chỉ huy trưởng, tư vấn giám sát, chủ đầu tư), thời điểm, ý kiến.
- **Đính chính**: nhật ký đã xác nhận không sửa đè; đính chính tạo bản ghi mới trỏ về bản cũ, có lý do, cần xác nhận lại. Giữ nguyên bản cũ.
- **Mẫu nhật ký**: danh sách trường bắt buộc là cấu hình theo dự án (hình thức do chủ đầu tư và nhà thầu thống nhất, PL-01); có bộ mặc định theo Phụ lục IIa, đánh dấu `CHUA-DOI-CHIEU`.

## 3. Quy tắc
- Mỗi dự án, ngày, ca, người lập chỉ một nhật ký; gửi lại cùng khóa đồng bộ không tạo bản mới.
- Khối lượng lũy kế theo nhật ký đã xác nhận của một dòng BOQ vượt khối lượng hợp đồng (phiên bản hiệu lực tại ngày đó): cảnh báo, không chặn (có thể là phát sinh).
- Người lập không tự xác nhận. Nhật ký chưa xác nhận quá số ngày cấu hình (mặc định 3) vào bảng nhắc hạn.
- Ghi offline: ứng dụng web cài được lên điện thoại (PWA), lưu nháp và ảnh trong máy, tự gửi khi có mạng; xung đột thì giữ cả hai bản và báo người lập chọn.
- Giọng nói: dùng nhận dạng giọng nói của trình duyệt khi có; văn bản nhận được chỉ điền vào nháp.
- AI (PL-18): lớp trừu tượng `AiProvider` có bản mặc định không gọi dịch vụ ngoài (tách câu theo quy tắc đơn giản). AI chỉ đề xuất tách lời nói thành dòng công việc, khối lượng, sự việc; mọi nội dung AI sinh gắn nhãn "AI đề xuất" cho tới khi người lập sửa hoặc chấp nhận; lưu vết bản AI đề xuất và bản người duyệt. Không gửi dữ liệu ra ngoài khi dự án chưa bật cấu hình cho phép (PL-17).
- Phạm vi dự án và che đơn giá theo lớp lọc dùng chung của M1.

## 4. Quyền
Kỹ thuật hiện trường: lập, sửa nháp của mình. Chỉ huy trưởng: xác nhận, từ chối, lập lệnh dừng và cho thi công lại. Tư vấn giám sát (tài khoản ngoài, chỉ thấy nhật ký dự án mình): xác nhận, ghi ý kiến. Giám đốc dự án, ban giám đốc: xem.

## 5. Màn hình
Điện thoại: danh sách nhật ký của tôi, lập nhật ký (chọn công việc từ BOQ, nói để nhập, chụp ảnh), trạng thái đồng bộ. Web: lịch nhật ký theo dự án, chi tiết và xác nhận, lũy kế khối lượng theo dòng BOQ, in nhật ký (PDF hoặc bản in trình duyệt).

## 6. Kiểm thử bắt buộc
1. PL-01: thiếu trường bắt buộc theo mẫu của dự án thì không gửi xác nhận được.
2. Gửi lại cùng khóa đồng bộ không tạo nhật ký trùng.
3. Đính chính nhật ký đã xác nhận giữ nguyên bản cũ, bản mới cần xác nhận lại.
4. Người lập không tự xác nhận.
5. Lũy kế vượt khối lượng hợp đồng thì cảnh báo, vẫn lưu được.
6. PL-08: sự việc an toàn mức nặng tạo lệnh dừng; chưa có điều kiện thi công lại thì hạng mục đó hiện trạng thái dừng.
7. PL-18 (TC-PL-015): nội dung AI đề xuất chưa duyệt thì không vào nhật ký đã xác nhận nếu chưa được người lập chấp nhận.
8. Tư vấn giám sát không thấy nhật ký dự án khác, không thấy đơn giá.
9. Web: lưu nháp khi mất mạng rồi tự gửi khi có mạng (kiểm thử trong jsdom với hàng đợi giả lập).

## 7. Chia việc
M2-1 dữ liệu, API nhật ký, mẫu trường bắt buộc · M2-2 xác nhận, đính chính, sự việc, lệnh dừng, lũy kế · M2-3 màn hình web và điện thoại, PWA lưu nháp offline, giọng nói · M2-4 lớp AI đề xuất và lưu vết.
