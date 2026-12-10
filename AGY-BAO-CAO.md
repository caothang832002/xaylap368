# Báo cáo hoàn thành việc SX-1 (Làn D — Antigravity)

## Đã làm gì

Thực hiện việc **SX-1** (*Ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và tạo phiếu khắc phục: giao người, hạn, ảnh sau khắc phục*, theo `docs/73`), dùng lại bảng tồn tại hiện trường (`SiteIssue`), hệ thống quyền (`TON_TAI_MO`, `TON_TAI_SUA`, `TON_TAI_DONG`), bộ ảnh chứng cứ có dấu (`SiteIssueFix` / `EvidencePhotos`), trung tâm nhắc hạn và bộ thành phần giao diện `components/ui`, không tạo bảng phiếu hay quyền trùng lặp.

### Cơ sở dữ liệu và bảo vệ phạm vi
- Bổ sung bảng `SitePhoto360Pin`, danh mục `SitePhoto360PinKind` (`AN_TOAN`, `VE_SINH`, `CHAT_LUONG`) và nguồn `SiteIssueSourceType.ANH_360` trong `app/server/prisma/schema.prisma`.
- Viết migration tay `app/server/prisma/migrations/20261210090000_ghim_loi_anh_360/migration.sql` (đã chạy `prisma migrate deploy` và `prisma generate`).
- Đăng ký `SitePhoto360Pin` vào lớp lọc phạm vi dự án (`app/server/src/access/project-scope.ts`) và đăng ký cột tham chiếu người dùng vào sổ dữ liệu cá nhân (`app/server/src/privacy/personal-data.ts`).

### Máy chủ (API)
- `app/server/src/photos/photo360-pins.ts`: hàm thuần đổi tọa độ phần vạn equirectangular ↔ góc nhìn cầu (ngang/dọc), ánh xạ loại lỗi 360 sang `SiteIssueKind` (`AN_TOAN` → `AN_TOAN`, `VE_SINH` → `MOI_TRUONG`, `CHAT_LUONG` → `CHAT_LUONG`) và tổng hợp số liệu ghim.
- `app/server/src/photos/photo360-pins.controller.ts` (đăng ký trong `app/server/src/app.module.ts`):
  - `GET /api/du-an/:projectId/anh-360/nguoi-giao`: danh sách tài khoản nội bộ đang hoạt động để chọn người xử lý.
  - `GET /api/du-an/:projectId/anh-360/ghim`: danh sách toàn bộ ghim lỗi 360 của dự án kèm tổng hợp KPI (tổng, đang mở, chờ kiểm tra, đã đóng, quá hạn) và bộ lọc.
  - `GET /api/anh-360/:photoId/ghim`: danh sách ghim lỗi của một ảnh 360.
  - `POST /api/anh-360/:photoId/ghim`: ghim lỗi trên ảnh 360 và tạo đồng thời phiếu khắc phục `SiteIssue` trong cùng một giao dịch (hoặc gắn một tồn tại có sẵn cùng dự án); tự động ghi nhận vào danh sách Tồn tại hiện trường và Trung tâm nhắc hạn; kiểm quyền `TON_TAI_MO` và từ chối gán tài khoản ngoài.
  - `PUT /api/anh-360/ghim/:id`: chỉnh vị trí, loại, ghi chú, người xử lý khi phiếu khắc phục còn ở trạng thái `MO` (chặn khi đã báo sửa hoặc đóng).
- `app/server/src/photos/photo360.controller.ts`: bổ sung số đếm `soGhim` và `soGhimMo` trên từng ảnh trong `GET /api/du-an/:projectId/anh-360`.
- Quy trình báo đã khắc phục (bắt buộc ảnh sau khắc phục `SiteIssueFix` theo cấu hình), đóng phiếu (áp IAM-02 cấm người mở tự đóng tồn tại chất lượng), trả lại và hủy phiếu dùng trực tiếp các đường dẫn `/api/ton-tai/:id/*` và `/api/tep` sẵn có.

### Giao diện
- `app/web/src/photos/pin-model.ts` và `app/web/src/photos/photo360.css` (nạp trong `app/web/src/main.tsx`, chỉ dùng biến trong `theme.css`).
- `app/web/src/pages/Photo360Page.tsx`: mở rộng trang Ảnh 360 bằng 4 ô KPI do máy chủ tính, ba thẻ (`Ghim lỗi & khắc phục`, `So cùng một điểm`, `Đặt ảnh 360`), khung ảnh 360 đặt ghim bằng bấm trực tiếp kèm hiển thị các ghim theo màu trạng thái/loại, biểu mẫu ghim lỗi & tạo phiếu khắc phục, bảng lọc ghim, và khối chi tiết phiếu khắc phục có tải/xem ảnh sau khắc phục (`EvidencePhotos`), báo đã khắc phục, đóng phiếu (tôn trọng IAM-02), trả lại và hủy phiếu qua hộp thoại `Dialog`. Không đưa `three` vào bó chính.
- `app/web/src/photos/Photo360View.tsx` (tải lười): bổ sung chiếu điểm ghim lỗi lên khung xem cầu 360, xoay góc nhìn đến ghim đang chọn và bấm chọn tọa độ ghim mới trực tiếp trên mặt cầu 3D.

## Bài kiểm thử mới

- `tests/server/photo360-pins.test.ts` (5 bài kiểm thử: 2 bài hàm thuần + 3 bài tích hợp PostgreSQL): đổi tọa độ/góc, ánh xạ loại lỗi, ghim lỗi an toàn/vệ sinh/chất lượng sinh phiếu khắc phục & nhắc hạn quá hạn, bắt buộc ảnh sau khắc phục, IAM-02 không cho người mở tự đóng lỗi chất lượng, khóa sửa ghim sau khi báo sửa, phân quyền `403`, cách ly dự án `404` và chặn gán tài khoản ngoài.
- `tests/web/photo360-pins.test.tsx` (4 bài kiểm thử giao diện): hàm thuần tọa độ & kiểm tra biểu mẫu, hiển thị KPI và gửi tạo ghim lỗi + phiếu khắc phục, mở chi tiết phiếu để báo đã khắc phục / hiện cảnh báo IAM-02 / trả lại qua hộp thoại, và ẩn biểu mẫu tạo ghim với người chỉ có quyền xem.

## Kết quả kiểm tra

- `npm run typecheck`: **Đạt** (mã thoát `0`, không lỗi ở `app/web`, `app/server` và `tests`).
- `npm test -- --maxWorkers=2`: **Đạt hết** — `430 passed (430)` tệp kiểm thử, `3872 passed | 1 skipped (3873)` bài kiểm thử (mã thoát `0`).
