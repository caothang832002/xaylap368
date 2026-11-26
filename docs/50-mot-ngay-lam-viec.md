# Một ngày làm việc trên phần mềm — theo vai trò

Phiên bản 0.1 — 26/11/2026. Dùng làm: kịch bản bản chạy thử trình 368, tài liệu để Claude Code hiểu luồng dữ liệu giữa các phân hệ, khung đào tạo sau này. Vai trò đang đặt theo thông lệ nhà thầu cầu đường; sẽ đổi theo sơ đồ tổ chức của 368 khi nhận QC-01, QC-02.

Ký hiệu: **[AI]** là việc phần mềm làm thay, người chỉ xác nhận. **[Tự động]** là quy tắc chạy sẵn. Mã trong ngoặc là phân hệ (`20-pham-vi-giai-doan-1.md`).

## 1. Chỉ huy trưởng, kỹ sư hiện trường

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Đầu ca | Mở điện thoại xem việc hôm nay theo hạng mục, lý trình | Hiện kế hoạch ngày, vật tư còn được dùng theo định mức, tồn tại chưa xử lý (M2, M9, M10). Dùng được khi mất mạng |
| Trong ca | Thiếu vật tư: nói hoặc bấm đề xuất | **[AI]** chuyển lời nói thành đề xuất có mã vật tư, số lượng, hạng mục. **[Tự động]** báo ngay nếu vượt định mức còn lại (M9) |
| Trong ca | Phát hiện sai khác bản vẽ, vấn đề chất lượng | Chụp ảnh, ghi vị trí; tạo câu hỏi kỹ thuật hoặc tồn tại có hạn xử lý (M10) |
| Cuối ca | Đọc nhật ký bằng giọng nói: thời tiết, nhân lực, máy, khối lượng từng hạng mục, sự cố | **[AI]** điền nhật ký đúng mẫu đã thống nhất với chủ đầu tư, hiện khối lượng hợp đồng, lũy kế, còn lại; đánh dấu chỗ nghe chưa chắc để người sửa. Chỉ huy trưởng xác nhận (M2) |
| Cuối ca | Ký xác nhận | Nhật ký đã ký không sửa được; đính chính bằng bản mới có lý do (M2) |

## 2. Vật tư, mua hàng, thủ kho

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Xem đề xuất từ công trường | Xếp theo mức gấp; hiện định mức, đã nhập, đã xuất, tồn, nhà cung cấp và giá kỳ trước (M9) |
| Sáng | Lập đơn mua | Luồng duyệt và hạn mức theo quy chế 368 (cấu hình, chờ QC-02) |
| Khi hàng về | Chụp phiếu giao, phiếu cân | **[AI]** đọc phiếu, lập nháp phiếu nhập, ghép với đơn mua; thủ kho xác nhận số thực nhận (M9) |
| Khi có hóa đơn | Tải tệp hóa đơn điện tử | **[Tự động]** đối chiếu ba chiều đơn mua – phiếu nhập – hóa đơn; lệch ngoài dung sai thì giữ lại, chưa cho đề nghị chi (M9) |
| Cuối ngày | Xuất, hoàn vật tư | Tồn kho công trường cập nhật ngay; cảnh báo hai mức khi gần và khi vượt định mức |

## 3. Hợp đồng, khối lượng, hồ sơ thanh toán

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Soát khối lượng hôm qua | **[Tự động]** so khối lượng nhật ký với BOQ, phần việc của 368 trong liên danh, khối lượng đã giao thầu; tô chỗ vượt (M1, M2) |
| Trong ngày | Lập nghiệm thu công việc, giai đoạn | Lấy khối lượng từ nhật ký đã ký; kèm hồ sơ chất lượng của hạng mục; đúng thành phần ký (M3) |
| Cuối kỳ | Lập hồ sơ thanh toán | **[Tự động]** chọn bộ hồ sơ theo loại giá hợp đồng và chế độ áp dụng; tính thu hồi tạm ứng, giữ lại, khấu trừ; in đủ mẫu để nộp, có Mẫu 03.a/TT khi là vốn đầu tư công (M4) |
| Cuối kỳ | Soát trước khi trình | **[AI]** soát chéo số liệu giữa các biểu, số học, chữ ký còn thiếu, hồ sơ kèm còn thiếu; liệt kê từng lỗi kèm vị trí (M4) |
| Thường xuyên | Theo dõi đề trình, câu hỏi kỹ thuật | Nhắc khi sắp quá hạn trả lời (M10) |

## 4. Kế toán dự án

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Xem các khoản đến hạn | Ba mốc nghiệm thu – hóa đơn – thu tiền của từng kỳ; nhắc hạn xuất hóa đơn và hạn chủ đầu tư phải trả (M5) |
| Trong ngày | Ghi nhận tiền về, chi trả | Với liên danh: tách phần của 368 và phần thu hộ; công nợ chủ đầu tư, thầu phụ, nhà cung cấp cập nhật (M5) |
| Trong ngày | Theo dõi bảo lãnh, tạm ứng | Cảnh báo bảo lãnh sắp hết hạn, bảo lãnh tạm ứng thấp hơn số dư chưa thu hồi (M1, M7) |
| Cuối ngày | Chuyển số liệu sang phần mềm kế toán | Xuất chứng từ theo định dạng phần mềm 368 đang dùng (chờ QC-06) |

## 5. Giám đốc dự án, ban giám đốc

| Lúc | Việc | Phần mềm làm gì |
|---|---|---|
| Sáng | Hỏi bằng câu thường: "Dự án Hà Nội tuần này chậm ở đâu, còn bao nhiêu tiền chưa thu?" | **[AI]** trả lời kèm số liệu và đường dẫn tới chứng từ gốc; chỉ trả lời trong phạm vi quyền của người hỏi (M8) |
| Sáng | Xem việc chờ duyệt | Xếp theo số ngày chờ; nhắc khi quá hạn theo quy chế |
| Trong ngày | Duyệt phụ lục, vượt định mức, thanh toán | Người lập không tự duyệt; lưu vết đầy đủ (M8) |
| Cuối tuần | Xem tổng hợp | Chỉ cộng phần việc của 368; sản lượng, nghiệm thu, đã thu, còn nợ; vật tư vượt định mức; bảo lãnh và bảo hiểm sắp hết hạn (M1, M5, M7, M9) |

## 6. Dòng dữ liệu giữa các vai trò

Nhật ký đã ký (1) → khối lượng đủ điều kiện nghiệm thu (3) → hồ sơ thanh toán (3) → hóa đơn và công nợ (4) → tổng hợp (5).
Đề xuất vật tư (1) → đơn mua, phiếu nhập (2) → hóa đơn đối chiếu ba chiều (2) → đề nghị chi (4) → duyệt (5).
Tồn tại, câu hỏi kỹ thuật (1) → theo dõi hạn (3) → nhắc quá hạn (5).

## 7. Kịch bản bản chạy thử (15 phút)

1. Chỉ huy trưởng đọc nhật ký một ca rải cấp phối bằng giọng nói; nhật ký hiện đủ, xác nhận.
2. Đề xuất nhựa đường vượt định mức; phần mềm báo vượt, chuyển duyệt.
3. Hàng về, chụp phiếu cân; phiếu nhập nháp hiện ra, thủ kho xác nhận.
4. Lập kỳ thanh toán số 2 của hợp đồng đơn giá điều chỉnh trong liên danh; phần mềm trừ tạm ứng, giữ lại, in bộ hồ sơ.
5. AI soát hồ sơ, chỉ ra một chỗ lệch khối lượng giữa hai biểu.
6. Giám đốc hỏi một câu về tiền chưa thu; nhận câu trả lời kèm chứng từ.
