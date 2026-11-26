# Yêu cầu bổ sung sau đối chiếu đối thủ (cập nhật 26/11/2026)

Sau khi soát lại ma trận yêu cầu v1.2, phần lớn tính năng của đối thủ **đã có sẵn**, chỉ xếp chặng muộn. Ma trận v1.3 (Drive, `Ma_tran_yeu_cau_Xay_lap_368_v1.3.xlsx`, 105 yêu cầu) xử lý như sau.

## Đã có, kéo lên sớm

| Mã v1.3 | Nội dung | Trước | Sau |
|---|---|---|---|
| CDE-02 | Đề trình hồ sơ, hỏi đáp kỹ thuật (RFI), hạn trả lời | Chặng 4 / Để sau | Chặng 2 / Phải có |
| BUY-01, BUY-02, BUY-03 | Đề nghị mua, đơn hàng đến giao nhận, đối soát ba chứng từ | Chặng 3 / Nên có | Chặng 2 / Phải có |
| STK-01 | Nhập xuất theo lô, phiếu cân, thừa và phế liệu | Chặng 3 / Nên có | Chặng 2 / Phải có |
| STK-02, STK-03 | Điều chuyển kho, kiểm kê | Chặng 3 / Nên có | Chặng 2 / Nên có |
| GOV-02 | Đánh giá nhà cung cấp và tổ đội | Chặng 4 / Để sau | Chặng 3 / Nên có |

## Đã có, giữ nguyên

| Mã v1.3 | Nội dung |
|---|---|
| QA-03 | Vấn đề không phù hợp tại hiện trường, xử lý, nghiệm thu khắc phục |
| SITE-01 | Nhật ký ca có nhân lực, thiết bị (thay cho báo cáo quân số riêng) |
| EQP-01, EQP-02 | Điều máy giữa công trình, ca máy, nhiên liệu, phân bổ chi phí |
| HR-02 | Chấm công theo ca, theo dự án |
| AI-STK, AI-BUY, AI-FIN | AI đọc phiếu kho, phiếu cân, hóa đơn |
| MIX-02 | Vé giao và chuyến xe của trạm trộn |

## Mới thêm

| Mã v1.3 | Nội dung | Chặng |
|---|---|---|
| STK-04 | Định mức – đã đề xuất – đã nhập – đã xuất – tồn – còn được đề xuất theo vật tư và hạng mục; đề xuất vượt phải giải trình và duyệt | Chặng 2 / Phải có |
| EQP-04 | Chấm chuyến xe vận chuyển ngoài trạm trộn, đối chiếu phiếu cân, nhiên liệu, hóa đơn thuê xe | Chặng 3 / Nên có |
| GOV-04 | Chỉ tiêu hiệu quả (KPI) lấy số liệu từ phần mềm | Chặng 4 / Để sau |

Không làm: tuyển dụng, đặt phòng họp.

## Ghép với phân hệ giai đoạn 1

M9 (vật tư và kho) = BUY-01–03, STK-01–04, AI-STK. M10 (đề trình) = CDE-02, QA-03.
