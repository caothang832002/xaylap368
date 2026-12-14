// GL-8g (docs/48): số việc chạy cùng lúc của trung tâm nhắc hạn (nguồn nhắc, và trong một nguồn: dự án, bản tiến độ, hợp đồng).
// Nhỏ hơn số kết nối mặc định của bộ kết nối PostgreSQL (10) để không chiếm hết kết nối của các yêu cầu khác.
// Để dạng đối tượng để bài kiểm thử đặt 1 (chạy tuần tự như trước GL-8g) rồi so từng mục với cách chạy song song.
export const reminderConcurrency = { limit: 4 };
