# Báo cáo thực hiện việc M25-1 (Làn D — Antigravity)

## Đã làm gì
Triển khai **M25-1** theo `docs/58` mục B.3, B.4 số 5, B.5, B.6 và kiểm thử bắt buộc B.9 số 1–4, 7:

1. **Khung danh mục báo cáo dựng sẵn trong mã (`app/server/src/reports/`)**:
   - `report-types.ts`: định nghĩa 6 nhóm báo cáo chuẩn (`TIEN_DO`, `KHOI_LUONG_SAN_LUONG`, `VAT_TU`, `NHAN_CONG_MAY`, `TIEN`, `DE_XUAT_MUA_SAM`), tham số, cột (kèm quyền che cột `quyenXem`, cờ cộng tổng `coTong`, cờ liên kết nguồn `coNguon`), kết quả chạy và kết quả truy vấn bản ghi nguồn từng ô.
   - `catalog/index.ts`: sổ đăng ký báo cáo trong mã (không có bảng định nghĩa báo cáo), lọc danh mục theo quyền chạy ở ít nhất một dự án, theo cấu hình vai trò, theo nhóm và từ khóa tìm.
   - `report-config.ts`: cấu hình `AppSetting` khóa `baoCao` (`hienTheoVaiTro` mặc định `{}` theo quyền, `soDongToiDaXuatExcel` mặc định `50.000`).
   - `report-excel.ts`: xuất Excel dùng lại `writeTableXlsx` (`app/server/src/boq/excel.ts`, mở rộng thêm tham số dòng siêu dữ liệu tùy chọn không ảnh hưởng nơi gọi cũ); dòng đầu ghi tham số, thời điểm chạy (GMT+7), người chạy và câu `"Số liệu quản trị, không phải báo cáo theo mẫu nhà nước"`; tiền ghi dạng số nguyên đồng; cột bị che bị bỏ hẳn khỏi tệp; kiểm giới hạn số dòng tối đa.
2. **Báo cáo số 5 — Tồn kho trong kỳ (`TON_KHO_KY`)**:
   - `catalog/stock-period-calc.ts` và `catalog/stock-period.report.ts`: dùng hàm và truy vấn sổ kho M9-1 (`stock-calc.ts`, `stock-queries.ts`) qua lớp lọc phạm vi dự án (`PrismaService.forUser`).
   - Tính theo kho × vật tư: tồn đầu, nhập, xuất, hoàn, điều chuyển đến, điều chuyển đi, điều chỉnh kiểm kê, tồn cuối (khớp chính xác tồn sổ kho tại ngày cuối kỳ).
   - Cột giá trị theo giá sổ kho chỉ hiện với người có quyền `KHO_XEM_GIA`; thủ kho/người không có quyền không thấy cột giá trị ở cả API lẫn Excel và bị chặn (403) khi gọi nguồn cột giá trị.
   - Liên kết nguồn từng ô (`GET /api/bao-cao/:ma/nguon`): trả đúng các phiếu kho cộng nên ô đó; phiếu thuộc dự án người xem không có quyền (như phiếu điều chuyển từ dự án khác) chỉ hiện số hiệu (`duocMo: false`, `id: null`, `duongDan: null`).
3. **API báo cáo, `SavedReportRun` tùy chọn và nhật ký truy cập**:
   - `reports.controller.ts` (đăng ký trong `app.module.ts`, không gắn `@ExternalAllowed` nên tài khoản ngoài bị chặn 403):
     - `GET /api/bao-cao`, `GET /api/bao-cao/danh-muc` (danh mục theo nhóm, lọc quyền và cấu hình)
     - `GET /api/bao-cao/cau-hinh`, `PUT /api/bao-cao/cau-hinh` (cấu hình `AppSetting` khóa `baoCao`)
     - `GET /api/bao-cao/:ma` (chạy báo cáo, mặc định không lưu)
     - `GET /api/bao-cao/:ma/nguon` (danh sách bản ghi nguồn của một ô)
     - `GET /api/bao-cao/:ma/xuat-excel` (xuất Excel)
     - `POST /api/bao-cao/:ma/luu`, `GET /api/bao-cao/da-luu`, `GET /api/bao-cao/da-luu/:id`, `GET /api/bao-cao/da-luu/:id/tai` (bản lưu tùy chọn `SavedReportRun`, kèm `Attachment` khi có dự án, lưu danh sách quyền cột nhạy cảm đã mở `openedPermissions` để chặn tải trái quyền cả ở `/bao-cao/da-luu/:id/tai` lẫn `/tep/:id`).
   - Dữ liệu & ràng buộc toàn kho: thêm bảng `SavedReportRun` trong `schema.prisma` và migration tay `app/server/prisma/migrations/20261201000500_viec_m25_1_bao_cao_dung_san/migration.sql`; khai báo `SavedReportRun` trong `PROJECT_SCOPED_MODELS` (`project-scope.ts`), `externalRowCondition` (`external-access.ts`), và `SavedReportRun.createdById` trong `USER_DOCUMENT_REFERENCES` (`personal-data.ts`).
   - Nhật ký truy cập nhạy cảm: đăng ký `bao-cao/:ma/xuat-excel` và `bao-cao/da-luu/:id/tai` trong `SENSITIVE_ROUTES` (`sensitive-routes.ts`) và bổ sung tra cứu dự án theo query/bản lưu trong `AccessLogInterceptor` (`access-log.service.ts`) để ghi `AccessLog` trước khi trả tệp.

## Bài kiểm thử đã viết
- `tests/server/reports.test.ts` (**11 bài kiểm thử mới**):
  - **4 bài hàm thuần**: tính tồn đầu – 6 loại phát sinh – tồn cuối và lọc bút toán nguồn từng cột; cấu hình `baoCao` và lọc danh mục 6 nhóm; xuất Excel có đầy đủ dòng siêu dữ liệu, câu miễn trừ quản trị và chặn vượt giới hạn dòng; kiểm tra đăng ký đường dẫn xuất trong `SENSITIVE_ROUTES`.
  - **7 bài toàn luồng với PostgreSQL (phủ B.9 số 1, 2, 3, 4, 7)**:
    - B.9 số 1: đối chiếu `TON_KHO_KY` (giữa kỳ và cuối sổ) khớp tuyệt đối với API gốc M9-1 (`GET /kho/:id/so-kho?den=...` và `GET /kho/:id/ton`).
    - B.9 số 2: liên kết nguồn trả đúng phiếu kho cộng nên ô; thủ kho dự án B xem ô điều chuyển đến từ dự án A chỉ thấy số hiệu, `duocMo: false`, không mở được phiếu gốc.
    - B.9 số 3: thủ kho chạy `TON_KHO_KY` không có cột giá trị ở cả API lẫn Excel và nhận 403 khi gọi nguồn cột giá trị.
    - B.9 số 4: xuất Excel báo cáo có tiền ghi dòng `XUAT_NHAY_CAM` (`DON_GIA`) vào `AccessLog` trước khi trả tệp; bài kiểm thử M8-2 (`access-log.test.ts`) vẫn đạt hết.
    - B.9 số 7: cả ba loại tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ) nhận 403 trên mọi đường dẫn `/bao-cao/*`.
    - Lọc danh mục theo quyền và cấu hình `AppSetting` khóa `baoCao` (`hienTheoVaiTro`, `soDongToiDaXuatExcel`).
    - `SavedReportRun` tùy chọn: chạy bình thường không lưu; bấm Lưu tạo bản lưu + `Attachment` có SHA-256; thủ kho không tải được bản lưu có giá của kế toán qua cả `/bao-cao/da-luu/:id/tai` và `/tep/:id`.

## Kết quả kiểm tra
- `npm run typecheck`: **Đạt** (exit code 0 — `app/server`, `app/web`, `tests`).
- `npm run build`: **Đạt** (exit code 0 — `app/server`, `app/web`).
- `npm test`: **Đạt 100%** — **166 tệp kiểm thử / 1.495 bài kiểm thử đạt**, 0 hỏng, 0 bỏ qua (đã áp migration mới vào CSDL kiểm thử).
