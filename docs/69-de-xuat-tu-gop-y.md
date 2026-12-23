# 69. Đề xuất từ phiếu Góp ý (chờ chủ dự án duyệt)

Luồng G (trợ lý AI, docs/02 mục "Luồng G") ghi vào đây các phiếu loại Đề xuất. Trợ lý **không tự làm** đề xuất. Chủ dự án ghi "Duyệt" hoặc "Không" ở cột cuối; đề xuất được duyệt thì luồng G thêm việc vào docs/01 và báo người gửi.

| Mã phiếu | Ngày | Người gửi (vai trò) | Đề xuất (tóm tắt) | Ý kiến của trợ lý | Chủ dự án duyệt |
|---|---|---|---|---|---|
| GY-0039 | 23/12/2026 | Pháp chế giả lập (PHAP_CHE) | Nút ghim ở menu bên trái: mục nào người dùng hay dùng thì bấm ghim để mục đó vào nhóm "Việc của bạn" (menu gọn), mỗi người tự chọn theo việc của mình | Nên làm, việc nhỏ, chỉ đổi giao diện (`app/web/src/layout/AppShell.tsx`). Hiện nút ghim chỉ đưa mục xuống thanh dưới trên điện thoại (tối đa 5, lưu theo trình duyệt), trên máy tính bấm ghim không thấy gì thay đổi nên dễ tưởng hỏng. Đề nghị: mục đã ghim hiện thêm ở đầu "Việc của bạn", vẫn giữ thanh dưới; không đổi quyền (chỉ ghim được mục đã thấy). | |
