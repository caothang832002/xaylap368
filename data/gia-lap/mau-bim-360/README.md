# Tệp mẫu BIM và ảnh 360 (giả lập)

Tự sinh bằng `tools/sinh-mau-bim-360/` (10/12/2026), không lấy từ nguồn ngoài, không phải hồ sơ thiết kế thật.

- `cau-mau-3-nhip-gia-lap.ifc`: IFC4, cầu dầm 3 nhịp 3×38 m: 2 mố, 2 trụ (bệ, thân, xà mũ), 15 dầm Super-T, 3 bản mặt cầu, 6 lan can (32 cấu kiện). Tên tiếng Việt mã hóa `\X2\` theo chuẩn STEP.
- `diem-1-ngay-2026-11-20-gia-lap.jpg`, `diem-1-ngay-2026-12-08-gia-lap.jpg`: ảnh 360 equirectangular 4096×2048, cùng một điểm đứng trên bờ trái; ngày 20/11 trụ T2 đang dựng giàn giáo, ngày 08/12 đã lao dầm nhịp 1.

Máy demo nạp các tệp này vào dự án giả lập GL-CAU-01 bằng `deploy/windows/nap-mau-bim-360.ps1` (một lần).
