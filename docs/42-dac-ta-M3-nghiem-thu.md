# Đặc tả M3 — Nghiệm thu

Bản 0.1 — 26/11/2026. Căn cứ: PL-15, PL-02, PL-16, PL-06 (chưa đối chiếu bản gốc).

## 1. Mục tiêu
Lập, ký và theo dõi biên bản nghiệm thu công việc, giai đoạn (bộ phận), hoàn thành hạng mục hoặc công trình; khối lượng nghiệm thu là căn cứ thanh toán (M4) và thời điểm lập hóa đơn (M5).

## 2. Dữ liệu
- **Yêu cầu nghiệm thu**: dự án, hợp đồng, loại (`CONG_VIEC`, `GIAI_DOAN`, `HOAN_THANH`, `NOI_BO`), đối tượng (hạng mục, vị trí), ngày đề nghị, ngày hẹn, người đề nghị.
- **Biên bản nghiệm thu**: số, ngày, căn cứ (bản vẽ, tiêu chuẩn, nhật ký liên quan, kết quả thí nghiệm, chứng chỉ vật liệu), kết luận (`DAT`, `DAT_CO_DIEU_KIEN`, `KHONG_DAT`), tồn tại cần sửa và hạn, trạng thái (`NHAP`, `CHO_KY`, `DA_KY`, `HUY`).
- **Dòng khối lượng nghiệm thu**: dòng BOQ, khối lượng nghiệm thu đợt này; lấy gợi ý từ nhật ký đã xác nhận chưa nghiệm thu.
- **Thành phần ký**: vai trò bắt buộc theo loại nghiệm thu là cấu hình (mặc định theo PL-15, `CHUA-DOI-CHIEU`); mỗi chữ ký ghi người, vai trò, thời điểm, hình thức (`DUYET_NOI_BO`, `KY_DIEN_TU`, `BAN_GIAY_QUET`).
- **Nghiệm thu lại**: biên bản mới trỏ về biên bản không đạt.
- **Danh mục kiểm tra** theo loại công việc: cấu hình.

## 3. Quy tắc
- Nghiệm thu nội bộ của nhà thầu phải đạt trước khi mời nghiệm thu với tư vấn, chủ đầu tư (cấu hình bật tắt theo dự án).
- Lũy kế nghiệm thu một dòng BOQ không vượt lũy kế nhật ký đã xác nhận: cảnh báo; vượt khối lượng hợp đồng: cảnh báo và đánh dấu "chờ phát sinh".
- Biên bản chỉ sang `DA_KY` khi đủ vai trò bắt buộc (TC-PL-012). Thiếu thì giữ `CHO_KY`.
- Biên bản đã ký không sửa; sửa tạo phiên bản mới, giữ chứng cứ bản đã ký (TC-PL-014).
- `DAT_CO_DIEU_KIEN`: khối lượng được tính cho thanh toán theo cấu hình hợp đồng (mặc định có), tồn tại vào bảng nhắc hạn.
- Phân biệt duyệt nội bộ với ký điện tử có giá trị pháp lý (PL-16): phần mềm chỉ ghi nhận hình thức và lưu tệp, không tự khẳng định giá trị pháp lý. Thỏa thuận dùng hồ sơ điện tử của dự án lưu ở M1 (PL-02).
- Biên bản đã ký sinh sự kiện "đã nghiệm thu" cho M5.

## 4. Quyền
Kỹ thuật, QA/QC: lập. Chỉ huy trưởng: duyệt nội bộ, ký. Tư vấn giám sát, chủ đầu tư (tài khoản ngoài): ký, ghi ý kiến. Người lập không tự ký thay vai trò khác.

## 5. Màn hình
Danh sách yêu cầu và biên bản theo dự án; lập biên bản (kéo khối lượng từ nhật ký); màn ký; bảng lũy kế hợp đồng – nhật ký – nghiệm thu – thanh toán theo dòng BOQ; in biên bản theo mẫu cấu hình.

## 6. Kiểm thử bắt buộc
1. PL-15 (TC-PL-012): thiếu vai trò ký bắt buộc thì không sang đã ký.
2. Không đạt → nghiệm thu lại liên kết đúng, khối lượng không đạt không tính.
3. Lũy kế nghiệm thu vượt nhật ký thì cảnh báo.
4. PL-16 (TC-PL-014): sửa biên bản đã ký tạo phiên bản mới, bản cũ còn nguyên.
5. Nghiệm thu nội bộ chưa đạt thì không mời nghiệm thu chính thức khi cấu hình bật.
6. Biên bản đã ký sinh sự kiện cho M5 đúng giá trị (khối lượng × đơn giá theo phiên bản hợp đồng tại ngày nghiệm thu).
7. Tài khoản ngoài chỉ thấy biên bản dự án mình, không thấy đơn giá giao thầu.

## 7. Chia việc
M3-1 dữ liệu, API yêu cầu và biên bản, kéo khối lượng từ nhật ký · M3-2 luồng ký, vai trò bắt buộc, nghiệm thu lại, phiên bản · M3-3 màn hình, bảng lũy kế bốn cột, in biên bản.
