# Phân công các công cụ AI

| Công cụ | Vai trò | Cách góp vào kho |
|---|---|---|
| Claude Code | Thợ chính: viết mã, kiểm thử, đưa lên GitHub | Commit, Pull Request |
| Claude (trò chuyện) | Đặc tả, bảng yêu cầu pháp lý, dữ liệu giả lập, điều phối | Commit vào `docs/`, `data/gia-lap/` |
| GPT | Soát pháp lý: đối chiếu biểu mẫu, phép tính tiền với văn bản gốc | Issue nhãn `gpt-phap-ly` |
| Grok | Soát kỹ thuật: đọc mã, tìm lỗi, bảo mật, phản biện thiết kế | Issue nhãn `grok-ky-thuat` |
| AI Studio | Giao diện mẫu để xem trước; thử đọc bản scan, giọng nói | Issue nhãn `ai-studio-mau`, đính kèm ảnh hoặc đường dẫn |

## Vòng làm việc

1. Claude cập nhật đặc tả hoặc bảng yêu cầu trong `docs/`.
2. Claude Code làm từng đầu việc trên nhánh riêng, mở Pull Request.
3. GPT soát phần pháp lý, Grok soát phần kỹ thuật của Pull Request; góp ý ghi thành Issue hoặc bình luận.
4. Claude Code sửa theo góp ý, kiểm thử đạt thì gộp vào nhánh chính.
5. Anh Cao Thắng xem bản chạy thử và duyệt.

Khi gửi cho GPT, Grok hoặc AI Studio, chỉ gửi đường dẫn tệp hoặc nội dung cần soát, không gửi dữ liệu thật của 368.
