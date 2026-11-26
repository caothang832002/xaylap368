# Đặc tả M9 — Vật tư và kho

Bản 0.1 — 26/11/2026. Nguồn: BUY-01–03, STK-01–04 (`docs/11`), tham khảo cách làm phổ biến; không thuộc biểu mẫu nhà nước nên tự thiết kế, quy trình duyệt là cấu hình.

## 1. Mục tiêu
Từ định mức và kế hoạch biết cần mua gì, đã mua, đã nhập, đã xuất, còn tồn bao nhiêu ở từng công trình; chống thất thoát bằng đối chiếu ba chiều và cảnh báo vượt định mức.

## 2. Dữ liệu
- **Danh mục vật tư**: mã, tên, đơn vị, nhóm, đơn vị quy đổi.
- **Định mức vật tư** theo dòng BOQ (hao phí trên một đơn vị khối lượng), nhập tay hoặc nhập từ tệp dự toán (dùng bộ đọc Excel của M1); **nhu cầu** = định mức × khối lượng hợp đồng, **được phép dùng đến nay** = định mức × khối lượng nhật ký đã xác nhận.
- **Kế hoạch vật tư** theo tháng. **Đề xuất vật tư** từ công trường (dòng: vật tư, số lượng, ngày cần, hạng mục). **Đơn mua** (nhà cung cấp, giá, thuế, điều khoản). **Phiếu nhập** (theo đơn mua, có cân hoặc đếm thực tế, ảnh, lô, chứng chỉ chất lượng liên kết M6). **Phiếu xuất** (cho hạng mục, tổ đội hoặc thầu phụ; cấp hộ thầu phụ ghi để khấu trừ ở M4). **Phiếu hoàn**, **điều chuyển** giữa kho, **kiểm kê**.
- **Kho**: kho công ty, kho công trình. **Sổ kho**: bút toán nhập xuất không sửa đè; tồn = tổng bút toán. Giá xuất: bình quân gia quyền theo kho (cấu hình).
- **Hóa đơn nhà cung cấp** và **công nợ nhà cung cấp** (dùng chung sổ hóa đơn, thu chi của M5), tạm ứng nhà cung cấp.

## 3. Quy tắc
- Đối chiếu ba chiều: hóa đơn chỉ được duyệt trả khi số lượng và giá khớp đơn mua và phiếu nhập trong dung sai cấu hình; lệch thì giữ lại chờ xử lý.
- Cảnh báo hai mức khi lũy kế xuất của một vật tư cho một dòng BOQ vượt "được phép dùng đến nay": mức 1 (mặc định trên 100%) cảnh báo; mức 2 (mặc định trên 105%) cần giám đốc dự án duyệt mới xuất được. Ngưỡng là cấu hình theo dự án.
- Tồn kho không âm. Phiếu đã ghi sổ không sửa, chỉ lập phiếu điều chỉnh.
- Đề xuất → duyệt → đơn mua → nhập → xuất: mỗi bước truy được bước trước. Luồng duyệt theo hạn mức là cấu hình (mặc định: chỉ huy trưởng đề xuất, giám đốc dự án duyệt, phòng vật tư mua).
- Số lượng: số nguyên kèm số chữ số thập phân; tiền theo module tiền.
- AI: gợi ý gộp đề xuất, phát hiện giá mua lệch so với lịch sử; chỉ đề xuất.

## 4. Quyền
Thủ kho: nhập, xuất, kiểm kê kho mình. Chỉ huy trưởng: đề xuất, xem tồn công trình. Phòng vật tư: đơn mua. Kế toán: hóa đơn, công nợ. Thủ kho không thấy giá mua nếu không được cấp.

## 5. Màn hình
Tồn kho theo công trình; đề xuất và duyệt; đơn mua; nhập, xuất trên điện thoại (chụp ảnh phiếu cân); bảng định mức – đã dùng – còn được dùng theo dòng BOQ; đối chiếu ba chiều; công nợ nhà cung cấp.

## 6. Kiểm thử bắt buộc
1. Nhập, xuất, hoàn, điều chuyển: tồn đúng, không âm.
2. Giá bình quân gia quyền sau hai lần nhập khác giá.
3. Đối chiếu ba chiều: hóa đơn lệch số lượng quá dung sai bị giữ.
4. Vượt định mức mức 1 cảnh báo, mức 2 cần duyệt.
5. Định mức đổi theo phụ lục (BOQ phiên bản mới) thì "được phép dùng" tính theo phiên bản tại ngày xét.
6. Cấp hộ thầu phụ sinh khoản khấu trừ cho kỳ thanh toán thầu phụ.
7. Truy vết: từ phiếu xuất ra đơn mua và đề xuất gốc.
8. Thủ kho không thấy giá mua qua API và xuất Excel.

## 7. Chia việc
M9-1 danh mục, kho, sổ kho, nhập xuất hoàn điều chuyển kiểm kê · M9-2 định mức, nhu cầu, cảnh báo vượt định mức · M9-3 đề xuất, duyệt, đơn mua · M9-4 hóa đơn nhà cung cấp, đối chiếu ba chiều, công nợ, cấp hộ · M9-5 màn hình web và điện thoại.
