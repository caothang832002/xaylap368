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

## 9. Ghi chú triển khai M9-2 (quyết định của phiên tự động, 27/11/2026)
Cách phiên tự động hiểu đặc tả; **cần phòng vật tư, phòng kỹ thuật – kế hoạch 368 xem lại**.
- **Định mức** là hao phí vật tư (theo đơn vị chính của vật tư) trên **một đơn vị khối lượng** của dòng BOQ, 6 chữ số lẻ. Ghi theo **phiên bản hợp đồng**: mỗi cặp dòng BOQ – vật tư lấy định mức của phiên bản mới nhất có ghi; phiên bản sau (phụ lục) không ghi lại thì kế thừa; ghi 0 là từ phiên bản đó không dùng vật tư ấy nữa. Định mức là số liệu quản trị nội bộ nên sửa được cả ở phiên bản đã hiệu lực, có lưu vết. Quyền `KHO_DINH_MUC_SUA`: phòng vật tư, phòng hợp đồng.
- **Nhập từ tệp Excel** (dùng bộ đọc Excel của M1): bảng ba cột "Mã công việc" (hoặc "Mã hiệu") – "Mã vật tư" – "Định mức" (hoặc "Hao phí"), tự tìm dòng tiêu đề. Là bố cục riêng của phần mềm, **chưa đọc được bảng phân tích vật tư của phần mềm dự toán** (chưa có tệp mẫu thật). Luôn đọc thử trước; có lỗi ở bất kỳ dòng nào thì không ghi dòng nào. Một mã công việc xuất hiện ở nhiều dòng BOQ thì áp cho mọi dòng mang mã đó.
- **Nhu cầu** = định mức × khối lượng hợp đồng của dòng (phiên bản tại ngày xét). **Được phép dùng đến nay** = định mức × khối lượng nhật ký **đã xác nhận** đến ngày xét. Làm tròn một lần đến 4 chữ số lẻ.
- **Ngày xét (bài kiểm thử 5)**: định mức và khối lượng hợp đồng lấy theo phiên bản hợp đồng **có hiệu lực tại ngày xét**; toàn bộ khối lượng đã làm đến ngày đó nhân với định mức của phiên bản ấy (không tách "phần làm trước phụ lục theo định mức cũ"). Với phiếu xuất, ngày xét là **ngày chứng từ**.
- **Lũy kế xuất** của một cặp dòng BOQ – vật tư = phiếu xuất đã ghi sổ có gắn dòng BOQ đó, trừ phần đã hoàn. Tính cho cả dự án (mọi kho công trình của dự án).
- **Cảnh báo hai mức (bài kiểm thử 4)** khi ghi sổ phiếu xuất: lũy kế (tính cả phiếu này) **trên** ngưỡng 1 (mặc định 100%) thì cảnh báo, vẫn ghi sổ, lưu mức vượt trên dòng; **trên** ngưỡng 2 (mặc định 105%) thì không ghi sổ được cho tới khi người có quyền `KHO_VUOT_DINH_MUC_DUYET` (mặc định **giám đốc dự án**) duyệt. Phiếu phải có giải trình (ô lý do, STK-04); người lập không tự duyệt; sửa phiếu sau khi duyệt thì phải duyệt lại. Đúng bằng ngưỡng thì chưa vượt. Phiếu nháp hiện sẵn cảnh báo để người lập biết trước.
- **Cấu hình theo dự án** (`du-an/:id/kho/cau-hinh-dinh-muc`, người có quyền duyệt vượt định mức sửa): hai ngưỡng (phần vạn) và **cơ sở so sánh** — theo nhật ký đã xác nhận (mặc định, đúng đặc tả) hoặc theo khối lượng hợp đồng.
- **Điểm cần 368 quyết**: theo mặc định của đặc tả, vật tư xuất **trước khi** nhật ký của khối lượng tương ứng được xác nhận sẽ bị coi là vượt (được phép = 0) và phải duyệt. Thực tế công trường thường xuất vật tư trước khi làm. Nếu 368 thấy vướng, đổi cơ sở so sánh sang "khối lượng hợp đồng" hoặc nới ngưỡng trong cấu hình dự án; hoặc cho biết cách 368 muốn kiểm soát (ví dụ theo kế hoạch tuần).
- **Không đối chiếu được**: dòng xuất không gắn dòng BOQ, hoặc cặp dòng BOQ – vật tư chưa có định mức. Bảng đối chiếu vẫn hiện lượng đã xuất cho dòng chưa có định mức. Chưa bắt buộc gắn dòng BOQ khi xuất.
- **Bảng đối chiếu** (`hop-dong/:id/dinh-muc/doi-chieu?ngay=`): theo từng cặp dòng BOQ – vật tư (định mức, khối lượng hợp đồng, nhu cầu, khối lượng đã xác nhận, được phép, đã xuất, còn được dùng, tỷ lệ, mức vượt) và tổng theo vật tư kèm tồn kho của dự án. Không có đơn giá.
- **Chưa làm ở M9-2**: kế hoạch vật tư theo tháng; cột "đã đề xuất", "còn được đề xuất" (M9-3); định mức theo hạng mục (đang theo dòng BOQ); hao hụt cho phép riêng từng vật tư; đọc tệp phân tích vật tư của phần mềm dự toán; bắt buộc gắn dòng BOQ; màn hình (M9-5).

## 10. Ghi chú triển khai M9-3 (quyết định của phiên tự động, 27/11/2026)
Cách phiên tự động hiểu đặc tả khi chưa có quy chế mua sắm của 368; **cần phòng vật tư và ban giám đốc 368 xem lại, nhất là hạn mức duyệt**.
- **Đề xuất vật tư** (số `DX-0001` theo dự án): dòng gồm vật tư, số lượng, ngày cần, hạng mục, dòng BOQ; không có giá. Luồng mặc định theo đặc tả: **chỉ huy trưởng** lập và gửi (`VAT_TU_DE_XUAT`) → **giám đốc dự án** duyệt hoặc từ chối có lý do (`VAT_TU_DE_XUAT_DUYET`); người lập không tự duyệt. Người duyệt có thể duyệt ít hơn số đề xuất ở từng dòng. Bị từ chối thì sửa và gửi lại; người lập hủy được khi chưa duyệt.
- **Đề xuất vượt nhu cầu (STK-04)**: dòng có gắn dòng BOQ và đã có định mức thì so lũy kế đã đề xuất (các đề xuất đang chờ duyệt và đã duyệt) với nhu cầu cả hợp đồng (định mức × khối lượng hợp đồng). Vượt thì **phải ghi giải trình mới gửi được**, người duyệt thấy rõ dòng vượt. Bảng đối chiếu định mức có thêm cột "đã đề xuất", "còn được đề xuất". Dòng không gắn dòng BOQ hoặc chưa có định mức: không xét.
- **Đơn mua** (số `DM-0001` theo dự án): nhà cung cấp phải là đối tác có vai trò nhà cung cấp; đơn giá chưa thuế, thuế suất GTGT của cả đơn, điều khoản thanh toán, giao hàng, ngày giao dự kiến. Thành tiền làm tròn theo dòng, thuế tính trên tổng và làm tròn một lần (đến đồng, nửa lên). **Mua phải theo đề xuất**: mỗi dòng đơn trỏ tới một dòng đề xuất đã duyệt; tổng đặt mua của một dòng đề xuất không vượt số được duyệt. Chưa có mua không qua đề xuất, chưa có đơn mua cho kho công ty.
- **Duyệt đơn theo hạn mức (cấu hình `cau-hinh/mua-hang`, chỉ quản trị sửa)**: phòng vật tư lập và trình; người giữ vai trò thuộc **bậc duyệt** của tổng giá trị đơn (sau thuế) duyệt hoặc trả lại có lý do; người lập không tự duyệt. Mặc định **do phiên tự động tạm đặt, chưa phải quy chế của 368**: đến 500 triệu đồng — giám đốc dự án; trên 500 triệu — ban giám đốc.
- **Nhập theo đơn mua**: thủ kho chọn đơn đã duyệt và dòng của đơn, ghi số lượng thực nhận, số lô; vật tư, nhà cung cấp và **đơn giá lấy từ đơn mua** nên thủ kho không cần và không thấy giá (danh sách "đơn mua chờ nhập" chỉ có số lượng). Lũy kế nhận của một dòng đơn không vượt số đặt cộng **dung sai nhận vượt** (cấu hình, mặc định 0%), kiểm tra lúc ghi sổ. Phiếu nhập không theo đơn mua vẫn lập được như M9-1 (người có quyền ghi giá).
- **Đóng, hủy đơn**: đơn chưa có hàng nhập thì hủy được (có lý do), phần đã đặt trả về đề xuất. Đơn đã có hàng nhập thì chỉ **đóng** (có lý do): phần chưa nhận trả về đề xuất để mua ở đơn khác; đơn đã đóng không nhập tiếp.
- **Truy vết (bài kiểm thử 7)** `phieu-kho/:id/truy-vet`: từ phiếu xuất ra các phiếu nhập đã ghi sổ trước đó của cùng vật tư vào kho đó, kèm đơn mua và đề xuất gốc (người đề xuất, người duyệt); vật tư đến bằng điều chuyển thì lần tiếp về kho đi; phiếu hoàn truy theo phiếu xuất gốc. Vì giá xuất tính bình quân, phần mềm không gắn từng đơn vị hàng với một lần nhập: kết quả là **các nguồn có thể**, mới nhất trước; nếu phiếu xuất ghi số lô thì chỉ lấy phiếu nhập cùng lô. Chiều xuôi: đề xuất hiện các đơn mua và số đã nhận; đơn mua hiện các phiếu nhập.
- **Gợi ý (theo quy tắc, không gọi dịch vụ AI ngoài, không chặn)**: gộp các dòng đề xuất đã duyệt còn chưa mua theo vật tư kèm ngày cần sớm nhất; cảnh báo đơn giá lệch quá ngưỡng (cấu hình, mặc định 10%) so với lần mua gần nhất của cùng vật tư.
- **Quyền**: `DON_MUA_LAP` (phòng vật tư); `DON_MUA_XEM` — xem đơn mua có giá (phòng vật tư, kế toán, kế toán trưởng, giám đốc dự án, ban giám đốc). Thủ kho, chỉ huy trưởng không xem được đơn mua.
- **Chưa làm ở M9-3**: so sánh báo giá nhiều nhà cung cấp; hợp đồng khung, bảng giá nhà cung cấp; kế hoạch vật tư theo tháng; trả hàng cho nhà cung cấp; hạn mức duyệt riêng cho đề xuất; đơn mua cho kho công ty; nhắc hạn giao hàng (M7); hóa đơn nhà cung cấp, đối chiếu ba chiều, công nợ, tạm ứng nhà cung cấp, cấp hộ thầu phụ (M9-4); màn hình (M9-5).

## 11. Ghi chú triển khai M9-4 (quyết định của phiên tự động, 27/11/2026)
Cách phiên tự động hiểu đặc tả khi chưa có quy chế thanh toán nhà cung cấp của 368; **cần kế toán trưởng và phòng vật tư 368 xem lại**. Đây là kiểm soát nội bộ, không phải quy tắc pháp lý.
- **Hóa đơn nhà cung cấp** nhập theo **một đơn mua đã duyệt**; mỗi dòng trỏ tới một dòng đơn mua (số lượng, đơn giá chưa thuế). Thành tiền làm tròn theo dòng, thuế tính trên tổng và làm tròn một lần; tiền thuế ghi trên hóa đơn khác số tính ra thì giữ số trên hóa đơn và cảnh báo. Không sửa, không xóa: sai thì **hủy có lý do** rồi nhập lại. Trùng ký hiệu và số hóa đơn của cùng nhà cung cấp thì không nhận (tránh trả hai lần). Đính kèm được bản quét.
- **Đối chiếu ba chiều (bài kiểm thử 3)** hóa đơn – đơn mua – phiếu nhập đã ghi sổ, làm ngay lúc nhập: lũy kế số lượng đã lên hóa đơn của một dòng đơn mua không vượt **số đã nhập kho** và không vượt **số đặt mua**; **đơn giá** hóa đơn không lệch đơn giá đơn mua (cao hơn hay thấp hơn đều tính là lệch). Khớp → **chờ duyệt trả**; lệch → **giữ lại**, ghi rõ lệch gì. Hóa đơn ít hơn hàng đã nhập (xuất hóa đơn từng phần) là bình thường.
- **Dung sai là cấu hình** (`cau-hinh/mua-hang`, chỉ quản trị sửa): `dungSaiHoaDonSoLuongPhanVan`, `dungSaiHoaDonGiaPhanVan`, **mặc định 0** (phải khớp tuyệt đối) — do phiên tự động tạm đặt, chờ 368 chốt.
- **Xử lý hóa đơn bị giữ**: hàng về thêm thì bấm "đối chiếu lại"; hóa đơn sai thì hủy và nhập lại. **Chưa có** "duyệt ngoại lệ" cho hóa đơn lệch (cố ý: chờ 368 quyết ai được duyệt ngoại lệ).
- **Duyệt trả**: máy đối chiếu lại ngay lúc duyệt; không khớp thì không duyệt được. Mặc định **kế toán nhập, kế toán trưởng duyệt trả** (`HOA_DON_NCC_DUYET_TRA`); người nhập không tự duyệt. Chưa có hạn mức duyệt trả theo số tiền.
- **Chi tiền cho nhà cung cấp**: chỉ phân bổ vào hóa đơn **đã được duyệt trả**, không vượt giá trị hóa đơn và số tiền chi. Phần chưa phân bổ là **tiền trả trước (tạm ứng nhà cung cấp)** và phải ghi theo một đơn mua đã duyệt — không có đường chi tiền mà không có đơn mua hoặc hóa đơn đã duyệt làm căn cứ. Nhập sai thì hủy có lý do. Chỉ ghi số chứng từ, không lưu số tài khoản.
- **Công nợ nhà cung cấp** theo dự án và gộp các dự án người xem có quyền: giá trị đơn mua, hàng đã nhập (theo giá đơn mua), hóa đơn (bị giữ, chờ duyệt, được duyệt trả), **hàng về chưa có hóa đơn**, đã chi, trả trước, **còn phải trả** (chỉ tính hóa đơn được duyệt trả), tuổi nợ theo **hạn thanh toán** ghi trên hóa đơn (mốc tuổi nợ dùng chung cấu hình của M5).
- **Khác đặc tả mục 2**: đặc tả ghi "dùng chung sổ hóa đơn, thu chi của M5". Sổ M5 ghi theo **hợp đồng**, còn mua vật tư đi theo **đơn mua** (không có hợp đồng trong hệ thống), nên hóa đơn và tiền chi nhà cung cấp nằm ở **sổ riêng**, cùng cách làm (không sửa đè, hủy có lý do, phân bổ không vượt). **Chưa nối** công nợ nhà cung cấp vào dự báo dòng tiền và bảng nhắc hạn.
- **Quyền**: `CONG_NO_NCC_SUA` (kế toán, kế toán trưởng), `HOA_DON_NCC_DUYET_TRA` (kế toán trưởng), `CONG_NO_NCC_XEM` (thêm phòng vật tư, giám đốc dự án, ban giám đốc). Thủ kho, chỉ huy trưởng không xem được.
- **Vật tư cấp hộ thầu phụ (bài kiểm thử 6)**: phiếu xuất kho cho thầu phụ đã ghi sổ **tự sinh khoản khấu trừ** loại "Vật tư cấp hộ" ở kỳ thanh toán **còn nháp** của hợp đồng giao thầu đó (lúc lập kỳ, lúc ghi sổ phiếu xuất, lúc trình duyệt; có nút lấy lại). Giá trị = **giá trị xuất kho** (giá bình quân) trừ phần thầu phụ đã hoàn lại kho. Mỗi phiếu chỉ khấu trừ **một lần**; phiếu có ngày sau ngày cuối kỳ để kỳ sau; kỳ bị hủy hoặc xóa thì phiếu được trả lại. Khoản do máy sinh không sửa tay được; khoản nhập tay vẫn thêm bình thường. Bảng `hop-dong/:id/cap-ho` cho thấy từng phiếu đã khấu trừ ở kỳ nào, còn bao nhiêu chưa khấu trừ.
- **Cần 368 quyết về cấp hộ**: khấu trừ theo giá xuất kho hay theo giá thỏa thuận trong hợp đồng giao thầu; có cộng thuế, phí quản lý không. Vật tư hoàn **sau khi** kỳ đã trình duyệt chưa tự điều chỉnh: bảng cấp hộ hiện số chênh để người lập trừ tay ở kỳ sau.
- **Chưa làm ở M9-4**: duyệt ngoại lệ hóa đơn lệch; trả hàng và hóa đơn điều chỉnh của nhà cung cấp; một hóa đơn cho nhiều đơn mua; chi phí vận chuyển, chiết khấu trên hóa đơn; hạn thanh toán tự tính từ điều khoản đơn mua; nhắc hạn trả tiền (M7); bù trừ công nợ; nối phần mềm kế toán; màn hình (M9-5).
