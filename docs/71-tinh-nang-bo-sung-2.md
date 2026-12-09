# Năm tính năng bổ sung (đợt 2)

09/12/2026. Nhánh xếp chồng lên nhánh của PR #44 (`cursor/tinh-nang-moi-5-c5e6`), đã gộp vào nhánh chính ngày 09/12/2026. Không dùng dữ liệu thật. Tiền vẫn là số nguyên đồng.

## 9. Tiến độ: đường găng, đề xuất dời, nhìn trước, tệp .xer

Đường găng (CPM) tính theo thời lượng ngày làm việc và phụ thuộc FS, SS, FF, SF. Việc không bị kéo sớm hơn ngày kế hoạch đang ghi. Việc có dự phòng ≤ 0 ngày là đường găng và được tô trên Gantt. Cờ găng nhập từ tệp giữ nguyên, không bị ghi đè.

Sửa ngày một việc (form hoặc kéo thả) **không** tự dời việc sau. Nếu phụ thuộc buộc việc sau phải muộn hơn, phần mềm lập **đề xuất**. Người có quyền duyệt tiến độ, khác người đề xuất, bấm duyệt thì ngày mới được ghi. Lý do: ngày có thể gắn mốc hợp đồng (PL-27, chưa đối chiếu). Từ chối thì ngày việc sau giữ nguyên.

Thẻ **Nhìn trước** trên tiến độ liệt kê việc có ngày kế hoạch giao với 1–8 tuần tới (mặc định 3).

Nhập tệp: thêm `.xer` của Primavera (văn bản tab, bảng TASK / TASKPRED / PROJWBS). Độ trễ đổi từ giờ sang ngày theo `day_hr_cnt`, mặc định 8 giờ. Tệp `.mpp` là định dạng nhị phân đóng — phần mềm từ chối và yêu cầu lưu Microsoft Project thành XML rồi nhập XML (đã có từ trước).

**Thử:** đăng nhập chỉ huy `*.gialap`, mở Tiến độ của dự án giả, thêm hai việc nối FS khít nhau — cả hai nằm trên đường găng. Kéo việc trước kết thúc muộn hơn: việc sau chưa đổi ngày, thẻ Đề xuất dời hiện ra. Đăng nhập giám đốc dự án, duyệt. Nhập một tệp `.xer` giả ở Nhập tệp. Đưa tệp `.mpp` sẽ bị từ chối.

## 10. Tóm tắt báo cáo tuần cho chủ đầu tư

Trên báo cáo định kỳ của dự án có khối **Tóm tắt cho chủ đầu tư và giám sát**. Nút lập bản nháp đọc báo cáo tuần sẵn có (nhật ký, khối lượng, tiến độ, nghiệm thu, tồn tại, ảnh, vật tư, kế hoạch tuần tới) và viết câu tiếng Việt. Người lập sửa rồi lưu. **Không tự gửi.** Gửi vẫn là nút gửi của báo cáo.

Không có `AI_TOM_TAT_API_KEY` và `AI_TOM_TAT_URL`, hoặc công ty chưa cho trợ lý gọi ra ngoài, hoặc dự án chưa bật gửi dữ liệu ra ngoài: giữ câu mẫu, không gọi mạng. Có đủ thì viết lại từ đúng đoạn mẫu (PL-17). PL-71 vẫn chưa đối chiếu — đây là mẫu nội bộ.

**Thử:** mở một kỳ báo cáo tuần của dự án giả (người lập), bấm Lập bản nháp. Sửa vài câu, Lưu. Không có thư nào được gửi.

## 11. Nhập dự toán Excel Eta và GXD

Trang **Nhập dự toán Excel** của dự án (`#/du-an/:id/nhap-du-toan`). Đọc Excel bằng bộ đọc BOQ sẵn có. Tự gợi ý cột; người dùng xem trước rồi mới ghi. Mã định mức lưu riêng (`normCode`), không trộn vào mã hiệu. Ghi được vào BOQ của phiên bản hợp đồng còn nháp (thay dòng của phần đã chọn) và/hoặc vào dự toán nội bộ còn nháp (tách vật liệu VL, nhân công NC, máy MTC khi tệp có đơn giá thành phần).

Tệp mẫu giả: `data/gia-lap/du-toan/eta-gia-lap.xlsx` và `gxd-gia-lap.xlsx`. **Chưa đối chiếu tệp xuất thật** (PL-51). Phải thử lại khi 368 gửi một tệp đã xóa thông tin nhạy cảm.

**Thử:** kế toán hoặc phòng hợp đồng mở trang nhập, chọn tệp mẫu, xem trước mã định mức, ghi vào phiên bản nháp.

## 12. Tem QR máy và lô vật tư

Máy thi công (thẻ Tem QR) và lô vật tư (`#/du-an/:id/lo-vat-tu`) cấp mã QR ngẫu nhiên, cùng cách thẻ an toàn: mã không chứa biển số, số khung hay tên nhà cung cấp. In tem trên trình duyệt. Quét mở `#/nhan-qr/<mã>`: lịch sử, bàn giao, hạn kiểm định hoặc hạn kiểm tra. Hết hạn chỉ cảnh báo, không tự cấm dùng.

**Thử:** phòng thiết bị mở một máy giả, cấp tem, in. Thủ kho lập một lô vật tư giả, in tem, dán mã vào ô quét.

## 14. Mã định danh quốc gia (Nghị định 212/2026)

PL-48. Chỉ thêm ô lưu mã cho dự án, hạng mục (công trình) và tổ chức (đối tác, đơn vị). Sửa ở `#/ma-dinh-danh` và thấy trên trang dự án. Nút **Xuất tệp chỗ cắm** tải JSON. Không gọi hệ thống nhà nước — đặc tả chưa ban hành.

**Thử:** người sửa dự án mở Mã định danh, ghi một mã giả (ví dụ `ND212-DEMO-01`), lưu, xuất tệp, mở ra thấy đúng mã và câu ghi chú chưa kết nối.

## Câu còn mở

1. Đường găng lấy ngày kế hoạch làm mốc "không sớm hơn". 368 có muốn tính lại toàn bộ lịch theo logic (kéo sớm phần chờ) không? Hiện chỉ đề xuất dời muộn.
2. Ai được duyệt đề xuất dời khi việc gắn mốc hợp đồng — giám đốc dự án hay phải qua phụ lục tiến độ (PL-27)?
3. Tệp `.xer` thật của 368 dùng tên cột và số giờ/ngày nào? Bản đọc đang theo tên trường P6 phổ biến và 8 giờ/ngày nếu tệp không ghi.
4. Tệp `.mpp` có cần đọc trực tiếp không? Hiện yêu cầu xuất XML. Chưa thấy thư viện Node đủ chắc để đọc `.mpp` đời mới.
5. Báo cáo tuần gửi chủ đầu tư theo mẫu nào (PL-71)? Bản tóm tắt là lời nội bộ, chưa phải biểu mẫu nhà nước.
6. Khi nào được bật khóa AI cho tóm tắt? Cần pháp chế xác nhận vì có thể gửi số liệu công trường ra ngoài (PL-17).
7. Bố cục Excel Eta và GXD trong kho là giả lập. Cần một tệp xuất thật (đã xóa giá trị nhạy cảm) để chỉnh cột và mã định mức.
8. Tem QR máy và lô có phải hồ sơ bắt buộc không, hay chỉ công cụ nội bộ? Hết hạn kiểm định có được chặn điều động không (hiện chỉ cảnh báo)?
9. Mã định danh quốc gia gồm những trường nào khi Nghị định 212/2026 ban hành hướng dẫn? Hiện một ô chữ cho mỗi đối tượng.
