# Bộ kiểm thử tự động theo vai trò (Playwright)

Đặc tả: docs/60 mục 15.15. Bộ này đăng nhập lần lượt bằng 64 tài khoản giả lập của bộ công ty giả lập
(`data/gia-lap/cong-ty-gia-lap.json`, đủ 27 vai trò), rồi kiểm tra trên trình duyệt thật ở hai khung: máy tính
(1440×900) và điện thoại (390×844).

## Kiểm tra những gì

| Hạng mục | Nội dung |
|---|---|
| Đăng nhập | Đăng nhập bằng biểu mẫu (tài khoản đại diện của vai trò), đầu trang đúng họ tên và vai trò, đăng xuất xóa mã phiên. Sai mật khẩu, mã phiên giả bị từ chối. |
| Phân quyền máy chủ | Với **mọi** tài khoản của vai trò: đúng vai trò, đúng phạm vi dự án; mã 200/403 của các đường gọi (người dùng, năng lực, đấu thầu, máy, dòng tiền, số dư đầu kỳ) khớp bảng quyền máy chủ tự công bố (`GET /api/toi`); không đọc được dự án không được giao. |
| Menu | Menu khớp bảng kỳ vọng đã duyệt `ky-vong/menu.json`; tài khoản ngoài không thấy mục nội bộ; người trong công ty không thấy mục chỉ dành cho nhà cung cấp; thanh dưới điện thoại. |
| Trang trong menu, nút bấm | Mở từng trang trong menu (điện thoại: các trang ở thanh dưới và vài trang đầu): không lỗi chạy trang, không lỗi máy chủ, không báo "Bạn không có quyền", nút và đường dẫn đều có tên, không tràn ngang. |
| Chuyển dự án, số liệu | Ô chọn dự án khớp danh sách máy chủ; đổi dự án thì trang đổi theo; việc làm nhanh đúng quyền ở dự án đang chọn; mở thẳng địa chỉ dự án không được giao không lộ dữ liệu; số Tổng quan và "Chờ tôi duyệt" khớp máy chủ. |
| Quy trình nghiệp vụ | Nhật ký thi công (kỹ thuật lập trên điện thoại → chỉ huy trưởng xác nhận; chủ đầu tư, thầu phụ, dự án khác bị giới hạn đúng). Chấm công (đội trưởng lập trên điện thoại → chỉ huy trưởng duyệt; người lập không tự duyệt; thủ kho, tư vấn giám sát không xem được). |

## Chạy trên máy

Chỉ chạy trên **môi trường kiểm thử riêng** (cơ sở dữ liệu trống, nạp dữ liệu giả lập). Không trỏ vào máy demo hay máy
thật: cấu hình từ chối địa chỉ của máy thật.

```bash
# 1. Cơ sở dữ liệu trống + migration, rồi nạp dữ liệu giả lập với một mật khẩu tự chọn (không ghi vào kho)
export E2E_MAT_KHAU="$(openssl rand -hex 24)"
SEED_PASSWORD="$E2E_MAT_KHAU" SEED_CONG_TY_GIAY=3600 node app/server/dist/seed/cli.js
# 2. Máy chủ và giao diện
PORT=3000 node app/server/dist/main.js &
(cd app/web && API_URL=http://127.0.0.1:3000 npx vite preview --port 4173 --host 127.0.0.1) &
# 3. Chạy (thêm E2E_CHROME=/usr/bin/google-chrome nếu dùng Chrome có sẵn thay cho Chromium của Playwright)
npx playwright test -c tests/e2e/playwright.config.ts
# Một vai trò:      ... --grep "THU_KHO"        Một khung:  ... --project dien-thoai
# 4. Kiểm lại báo cáo không chứa mật khẩu
node scripts/e2e-quet-mat-khau.mjs bao-cao-e2e
```

Biến môi trường: `E2E_MAT_KHAU` (bắt buộc), `E2E_BASE_URL` (mặc định `http://127.0.0.1:4173`),
`E2E_THU_MUC_BAO_CAO` (mặc định `bao-cao-e2e`), `E2E_SO_LUONG` (số tiến trình, mặc định 2), `E2E_CHROME`.

## GitHub Actions

`.github/workflows/kiem-thu-vai-tro.yml` tự chạy sau mỗi lần đưa mã lên `main` và mỗi Pull Request (chạy tay được ở
Actions → "Kiểm thử vai trò"). Mỗi lần dựng môi trường mới trong máy GitHub. Mật khẩu lấy từ bí mật
`XL368_E2E_MAT_KHAU` nếu có, không có thì sinh ngẫu nhiên cho lần chạy đó.

## Báo cáo

Thư mục `bao-cao-e2e/` (trên GitHub: tệp đính kèm `bao-cao-vai-tro-<commit>` của lần chạy):

- `tong-hop.md`, `tong-hop.json`: một dòng mỗi vai trò.
- `vai-tro/<VAI_TRO>.json`: mọi phép kiểm (đạt, không đạt, mong đợi/thực tế), dữ liệu quan sát (menu, dự án, trang đã mở).
- `anh/<VAI_TRO>/`: ảnh trang đầu, menu, Tổng quan và mọi chỗ lỗi.
- `HUONG-DAN-DANH-GIA.md`: cấu trúc dữ liệu, cách đối chiếu (dùng khi đưa cho ChatGPT hoặc người khác đánh giá độc lập).
- `html/`: báo cáo HTML của Playwright.

## Khi menu đổi có chủ đích

Bài "menu đúng quyền" sẽ báo khác bảng kỳ vọng. Kiểm tra thay đổi là đúng ý, rồi:

```bash
node scripts/e2e-cap-nhat-ky-vong.mjs bao-cao-e2e [VAI_TRO ...]
git diff tests/e2e/ky-vong/menu.json   # đọc lại, ghi lý do trong commit
```

## Bảo mật

- Mật khẩu chỉ lấy từ `E2E_MAT_KHAU`; không có trong mã nguồn, tệp dữ liệu, báo cáo.
- Ô mật khẩu điền bằng `evaluate` để tên bước trong báo cáo không chứa giá trị; không ghi trace, không quay video.
- `scripts/e2e-quet-mat-khau.mjs` quét toàn bộ báo cáo sau mỗi lần chạy.
- Bộ kiểm thử không tắt cơ chế bảo mật nào (không tắt kiểm quyền, không bỏ qua đăng nhập, không đổi cấu hình hai lớp).
