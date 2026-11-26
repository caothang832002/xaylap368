# Dữ liệu giả lập

Chỉ chứa dữ liệu tự tạo để thử nghiệm. Không đưa dữ liệu thật của 368 (số căn cước, tài khoản ngân hàng, số điện thoại, hợp đồng thật) vào đây cho đến khi 368 duyệt bảng dữ liệu PL-17.

## M1: dự án cầu đường giả lập (`docs/40` mục 7)

- `m1-du-an-cau-duong.json`: bộ dữ liệu, sinh bằng `node data/gia-lap/tao-du-lieu-m1.mjs`. Kết quả cố định, không ngẫu nhiên.
- **Dự án** cầu và đường dẫn, vốn đầu tư công, cấp II. Gói XL-01 có các mốc hồ sơ mời thầu và đóng thầu trước 01/07/2026, hợp đồng ký sau mốc đó.
- **Hợp đồng nhận thầu** 100 tỷ, liên danh: Gamma đứng đầu 60 tỷ, **368 nhận 40 tỷ** (kịch bản T02).
  - Hai phần: P1 cầu (trọn gói), P2 đường dẫn (đơn giá điều chỉnh).
  - **50 dòng BOQ**, gắn hạng mục có lý trình: hai cầu với mố và trụ (T1–T5, T1–T3), sáu đoạn đường dẫn.
- **Hai hợp đồng giao thầu** (cọc khoan nhồi, cốt thép thân trụ), không vượt khối lượng của 368.
- **Một tạm ứng** 15 tỷ có bảo lãnh tạm ứng.
- **Bốn bảo lãnh:** dự thầu (đã thu hồi), thực hiện hợp đồng **còn 10 ngày hết hạn**, tạm ứng, thực hiện hợp đồng của thầu phụ.
- **Nhân sự chủ chốt:** chỉ huy trưởng, phụ trách an toàn.
- Tám tài khoản giả lập, mỗi tài khoản một vai trò.
- **Tên người, công ty, ngân hàng đều là giả.** Mã số thuế giả bắt đầu bằng `00` (không có mã tỉnh 00) nên không trùng doanh nghiệp thật.
- Ngày dạng `HOM_NAY+n` tính theo ngày nạp, để luôn có bảo lãnh sắp hết hạn khi chạy thử.

**Nạp vào cơ sở dữ liệu.** Dữ liệu đi qua API bằng đúng vai trò từng bước, nên mọi quy tắc nghiệp vụ và phân quyền đều được áp:

```bash
npm run build -w app/server
npm run seed:gia-lap -w app/server
```

Với Docker Compose:

```bash
docker compose exec server node dist/seed/cli.js
```

Mật khẩu các tài khoản giả lập lấy từ biến `SEED_PASSWORD` (mặc định `doi-mat-khau-gia-lap`, chỉ dùng để thử). Lệnh tự bỏ qua nếu dự án `GL-CAU-01` đã có, và từ chối chạy khi `NODE_ENV=production`.
