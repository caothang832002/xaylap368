# M22-8: gói chạy tiến trình OCR tách rời. Dựng ảnh MỘT LẦN ở nơi có mạng, rồi chạy ở máy chủ trong mạng nội bộ không cần mạng.
# Chưa dựng thử trong phiên tự động (không có Docker): người triển khai dựng, chạy thử bằng ảnh phiếu mẫu đã che thông tin.
FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# Tải sẵn mô hình tiếng Việt vào ảnh để lúc chạy không cần mạng; kiểm giấy phép của đúng tệp mô hình tải về (docs/33).
RUN python -c "from paddleocr import PaddleOCR; PaddleOCR(lang='vi')"
COPY chuyen_ket_qua.py server.py ./
ENV OCR_HOST=0.0.0.0 OCR_PORT=8868
EXPOSE 8868
USER nobody
CMD ["python", "server.py"]
