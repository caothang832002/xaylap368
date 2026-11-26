# Phạm vi giai đoạn 1

Cập nhật 26/11/2026 sau khi đối chiếu đối thủ (xem `docs/30-doi-chieu-doi-thu.md`): kéo vật tư và kho lên làm sớm, thêm đề trình hồ sơ, đặt mốc bản chạy thử.

## Phân hệ làm ngay

| Mã | Phân hệ | Nguồn |
|---|---|---|
| M1 | Dự án, gói thầu, hợp đồng nhận thầu và giao thầu (4 loại giá), phụ lục, tạm ứng, tiền giữ lại, bảo lãnh | PHAP-LY |
| M2 | Nhật ký thi công trên điện thoại (dùng được khi mất mạng), ghi bằng giọng nói | PHAP-LY, AI |
| M3 | Nghiệm thu công việc, giai đoạn, hoàn thành; luồng ký | PHAP-LY |
| M4 | Hồ sơ thanh toán theo loại hợp đồng; Mẫu 03.a/TT cho vốn đầu tư công | PHAP-LY |
| M5 | Ba mốc nghiệm thu, hóa đơn, thu tiền; nhắc hạn thanh toán; công nợ hợp đồng | PHAP-LY |
| M6 | Danh mục hồ sơ hoàn thành, lập dần trong thi công | PHAP-LY |
| M7 | Nhắc hạn: bảo hiểm, kiểm định máy, bảo lãnh, bảo hành | PHAP-LY |
| M8 | Khung người dùng, vai trò, phân quyền, nhật ký truy cập | PHAP-LY |
| M9 | Vật tư và kho: định mức, kế hoạch, đề xuất, mua, nhập – xuất – hoàn, tồn kho công trình, công nợ nhà cung cấp; đối chiếu ba chiều đơn hàng – phiếu nhận – hóa đơn; cảnh báo vượt định mức | THAM-KHAO, CAI-TIEN |
| M10 | Đề trình hồ sơ, hỏi đáp kỹ thuật, vấn đề tồn tại tại hiện trường; theo dõi hạn trả lời | THAM-KHAO, PHAP-LY |

## Thứ tự làm

1. M8, M1 — nền dữ liệu.
2. M2, M3, M4, M5 — lõi khối lượng, thanh toán, dòng tiền.
3. M9 — vật tư và kho.
4. M10, M6, M7.

## Mốc bản chạy thử

Sau bước 3, dựng bản chạy thử với dữ liệu giả lập của một gói thầu cầu đường để anh Cao Thắng trình 368 xem. Bản chạy thử phải cho thấy: lập hợp đồng, ghi nhật ký bằng giọng nói trên điện thoại, lập một kỳ thanh toán đúng mẫu, đề xuất và nhập vật tư có cảnh báo vượt định mức, màn hình tổng quan cho lãnh đạo.

## Làm dạng cấu hình, chờ tài liệu 368

Luồng duyệt và hạn mức (QC-02), quy chế tài chính (QC-03), giao khoán và thầu phụ (QC-05), biểu mẫu riêng (QC-15), báo cáo lãnh đạo (QC-16), kết nối phần mềm kế toán (QC-06).

## Đợt sau

Nhân công và chấm công công trình; máy thi công (ca máy, nhiên liệu, chấm chuyến, điều chuyển, bảo trì); KPI; chi phí dự án so với dự toán; trạm trộn; đấu thầu và hồ sơ năng lực. Xem `docs/11-yeu-cau-bo-sung.md`.

## Đề xuất kỹ thuật (chờ chốt)

Một khối phần mềm chia phân hệ rõ ràng; cơ sở dữ liệu PostgreSQL; giao diện web cho văn phòng; ứng dụng điện thoại dùng được khi mất mạng cho công trường; phần AI tách riêng để đổi được giữa dịch vụ AI và AI chạy tại chỗ.
