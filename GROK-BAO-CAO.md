# VC-2 — Quy ước đặt tên tệp

Quy ước đặt tên tệp là cấu hình của công ty, khóa `quyUocDatTenTep` trong bảng cấu hình sẵn có. Mặc định để trống (chưa bật). Quản trị bật bằng cách chọn các phần — dự án, đơn vị lập, khu vực hoặc lý trình, loại, bộ môn, số — dấu ngăn và danh mục mã. Bỏ hết các phần thì tắt lại. Chỉ người có quyền quản trị người dùng được sửa. Mọi tài khoản đã đăng nhập được xem và thử tên.

Khi quy ước đang bật, tải tệp (đính kèm, kho hồ sơ, hồ sơ dự án, mô hình IFC) vẫn thành công. Tên lệch thì phản hồi kèm cảnh báo và tên gợi ý (`quyUocTen`). Tên khớp, hoặc quy ước đang tắt, thì thân phản hồi giữ nguyên như trước, không thêm trường.

Màn Quản trị → Bản vẽ có thẻ cấu hình (không thêm thẻ menu mới). Khi chọn tệp, giao diện lấy cấu hình bằng GET rồi so tại máy người dùng và gợi ý tên; không gửi POST thêm. Nút tải lên không bị khóa.

## Kiểm thử

- `tests/server/file-naming-vc2.test.ts` — luật so tên, cấu hình, nhật ký, tải IFC lệch tên vẫn 201.
- `tests/web/file-naming-vc2.test.tsx` — màn quản trị và gợi ý khi chọn tệp, không POST.

## Kết quả

- `npm run typecheck`: đạt (exit 0).
- `npm test -- --maxWorkers=2`: đạt. 471 tệp, 4125 bài qua, 1 bài bỏ qua.
