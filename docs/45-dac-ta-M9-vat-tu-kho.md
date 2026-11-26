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

## 8. Ghi chú triển khai M9-1 (quyết định của phiên tự động, 27/11/2026)
Cách phiên tự động hiểu đặc tả khi chưa có quy chế kho của 368; **cần phòng vật tư và kế toán 368 xem lại**.
- **Danh mục vật tư** dùng chung toàn công ty: mã (không trùng), tên, đơn vị chính, nhóm, đơn vị quy đổi kèm hệ số. Danh mục không chứa giá. Ai đăng nhập cũng tra được; sửa cần quyền `KHO_DANH_MUC_SUA`. Vật tư đã có trên sổ thì không đổi được đơn vị chính (lập mã mới); ngừng dùng thì không lập phiếu mới được. Mọi số lượng trên phiếu đang ghi theo **đơn vị chính**; hệ số quy đổi mới lưu để hiển thị, chưa tự quy đổi khi nhập.
- **Kho**: kho công trình gắn một dự án; kho công ty không gắn dự án và **chỉ người có vai trò toàn công ty** thấy, dùng được (đi qua lớp lọc phạm vi dự án dùng chung). "Kho mình" của thủ kho = các kho của dự án mà thủ kho được giao; chưa phân thủ kho theo từng kho trong cùng một dự án.
- **Phiếu kho** sáu loại: nhập, xuất, hoàn, điều chuyển, kiểm kê, điều chỉnh. Lập ở trạng thái nháp (sửa, xóa được), **ghi sổ** rồi thì không sửa, không xóa; sai thì lập phiếu điều chỉnh (phải ghi lý do, có thể chỉ ra phiếu gốc). Số phiếu đánh riêng từng kho, từng loại (ví dụ `PX-<mã kho>-0001`), số đã cấp không dùng lại.
- **Sổ kho** chỉ thêm bút toán; tồn = tổng bút toán, không lưu số tồn riêng. **Tồn không âm**: phiếu làm âm thì không ghi sổ được; hai người cùng xuất một lúc được máy chủ xếp hàng theo kho. Kiểm tra theo tồn tại thời điểm ghi sổ (không dựng lại theo ngày chứng từ: phiếu ghi lùi ngày vẫn tính theo thứ tự ghi sổ).
- **Số lượng** 4 chữ số lẻ như khối lượng BOQ (lưu số thập phân cố định, tính bằng số nguyên × 10.000); nhập quá 4 chữ số lẻ thì báo lỗi, không tự làm tròn.
- **Giá xuất: bình quân gia quyền theo kho** (cấu hình trên từng kho; hiện chỉ có một cách). Giá trị xuất = giá trị tồn × số lượng xuất ÷ số lượng tồn, làm tròn một lần đến đồng, nửa lên; xuất hết tồn thì lấy hết giá trị tồn nên sổ không còn lẻ. Giá trị nhập = số lượng × đơn giá, làm tròn theo dòng.
- **Phiếu nhập**: nhà cung cấp, số chứng từ, số lô, số lượng thực tế (cân, đếm) và số lượng theo chứng từ (hiện chênh lệch). Phải có đơn giá mới ghi sổ được. Ảnh phiếu cân, chứng chỉ chất lượng đính kèm vào phiếu (kho công trình); nối đơn mua: M9-3; nối hồ sơ vật liệu M6: M6-2.
- **Phiếu xuất** cho hạng mục, tổ đội hoặc thầu phụ (cấp hộ: ghi hợp đồng giao thầu; sinh khoản khấu trừ ở M4 là việc M9-4). Dòng xuất gắn được dòng BOQ để đối chiếu định mức (M9-2). Kho công ty chỉ xuất cho bộ phận, tổ đội; vật tư cho công trình phải điều chuyển về kho công trình rồi xuất.
- **Phiếu hoàn** phải theo dòng của phiếu xuất gốc đã ghi sổ: không hoàn quá số đã xuất, nhập lại theo đúng giá đã xuất.
- **Điều chuyển một bước**: ra khỏi kho đi và vào kho nhận cùng lúc, cùng giá trị; người lập phải có quyền nhập xuất ở cả hai kho. Chưa có điều chuyển hai bước (xuất – hàng đi đường – nhận).
- **Kiểm kê**: ghi số đếm được; khi ghi sổ máy lưu tồn sổ lúc đó và sinh bút toán chênh lệch (thiếu: xuất theo giá bình quân; thừa: nhập theo giá bình quân, kho hết tồn thì phải có đơn giá). **Phiếu kiểm kê và điều chỉnh phải do người khác có quyền `KHO_DIEU_CHINH_DUYET` ghi sổ** (mặc định giám đốc dự án, phòng vật tư; người lập không tự duyệt) — vì hai loại này đổi sổ theo số do chính người giữ kho ghi.
- **Che giá (bài kiểm thử 8)**: đơn giá, giá trị, giá bình quân chỉ trả cho người có quyền `KHO_XEM_GIA` (phòng vật tư, kế toán, giám đốc dự án, ban giám đốc; cấp riêng được cho từng người theo dự án). Thủ kho, chỉ huy trưởng thấy số lượng, không thấy tiền — ở API tồn, sổ kho, phiếu và tệp Excel tồn kho (tệp không có cột giá). Thủ kho lập phiếu nhập không ghi giá; người có quyền ghi giá (`phieu-kho/:id/gia`) rồi mới ghi sổ. Từ M9-3 giá lấy từ đơn mua.
- **Vai trò mới**: Thủ kho (`THU_KHO`: xem kho, nhập xuất), Phòng vật tư (`PHONG_VAT_TU`: danh mục, kho, xem giá, duyệt kiểm kê và điều chỉnh). Chỉ huy trưởng thêm quyền xem tồn công trình. Kỹ thuật hiện trường, phòng hợp đồng, pháp chế không xem kho.
- **Chưa làm ở M9-1**: tồn theo từng lô (số lô mới ghi trên phiếu); vật tư thừa, phế liệu (STK-01); hủy phiếu đã ghi sổ bằng phiếu đảo tự động; kỳ khóa sổ kho; điều chuyển hai bước; định mức và cảnh báo vượt (M9-2); đề xuất, đơn mua (M9-3); hóa đơn, đối chiếu ba chiều, cấp hộ khấu trừ (M9-4); màn hình (M9-5); AI đọc phiếu cân (AI-STK).
