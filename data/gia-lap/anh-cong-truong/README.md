# Ảnh công trường giả lập (GD-21)

Ảnh do Ây ai tạo (mô hình ảnh GPT qua ElevenLabs, 15/12/2026), không phải ảnh chụp công trình thật nào, không có người thật nhận ra được.
Mỗi ảnh có nhãn đỏ "ẢNH GIẢ LẬP – AI" ở góc dưới trái. JPEG 1280×720, chất lượng 78.

| Tệp | Dùng cho |
|---|---|
| `toan-canh-*.jpg` | Camera toàn cảnh hố móng mố, ảnh camera không rõ loại |
| `cong-*.jpg` | Camera cổng công trường |
| `bai-*.jpg` | Camera bãi đắp nền |
| `may-*.jpg` | Camera máy đào |
| `ton-tai-*.jpg` | Ảnh tồn tại (bê tông rỗ, nứt) |
| `sau-sua-*.jpg` | Ảnh sau sửa tồn tại |
| `an-toan-*.jpg` | Ảnh sau gia cường, rào chắn hố đào |
| `ban-giao-*.jpg` | Ảnh bàn giao phần việc dở dang |

Lệnh nạp chọn ảnh theo mã băm của khóa (`app/server/src/seed/fake-site-photos.ts`): cùng khóa ra cùng ảnh.
Thêm ảnh: đặt tên `<loai>-<số>.jpg`, giữ nhãn ẢNH GIẢ LẬP.
