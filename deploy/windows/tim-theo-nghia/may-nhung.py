# M28-13c (docs/61 mục 4.8; docs/32 mục "Mô hình nhúng"): tiến trình mô hình "tìm theo nghĩa" chạy trên CHÍNH máy chủ.
# Chỉ nghe 127.0.0.1, không gửi tệp ra ngoài. Giao thức: app/server/src/doc-store/semantic/provider.ts
#   GET  /suc-khoe                         -> {"ok": true, "moHinh": "..."}
#   POST /nhung-cau       {"cau": "..."}     -> {"vector": [...]}
#   POST /nhung-nhieu-cau {"cau": [...]}     -> {"vector": [[...], ...]}
#   POST /nhung-tep?ten=&loai=TRANG|ANH|AM_THANH|VIDEO&toiDa=   (thân là nội dung tệp) -> {"doan": [...]}
# Mô hình bản cài thử (phương án dự phòng của M28-13, giấy phép Apache-2.0 / MIT, không cần đồng ý điều khoản riêng):
#   - chữ: sentence-transformers/clip-ViT-B-32-multilingual-v1 (Apache-2.0, có tiếng Việt), cùng không gian với
#   - ảnh, khung hình video: clip-ViT-B-32 (sentence-transformers, trọng số OpenAI CLIP, MIT)
#   - ghi âm: faster-whisper "small" (MIT) chuyển lời thành chữ theo đoạn 30–60 giây rồi nhúng như chữ (nạp khi cần lần đầu).
# Trang PDF: chữ của trang do máy chủ gửi qua /nhung-nhieu-cau (đã trích ở M28-6), nên /nhung-tep với TRANG trả rỗng.
import io
import json
import os
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HOST = '127.0.0.1'
PORT = int(os.environ.get('CONG_MO_HINH', '8765'))
MAX_BODY = 600 * 1024 * 1024
TEXT_MODEL = 'sentence-transformers/clip-ViT-B-32-multilingual-v1'
IMAGE_MODEL = 'clip-ViT-B-32'
MODEL_NAME = 'clip-ViT-B-32-multilingual-v1+clip-ViT-B-32'
LOG = os.environ.get('NHAT_KY_MO_HINH', '')

_lock = threading.Lock()
_text = None
_image = None
_whisper = None


def ghi(msg):
    line = time.strftime('%Y-%m-%d %H:%M:%S') + ' ' + msg
    print(line, flush=True)
    if LOG:
        try:
            with open(LOG, 'a', encoding='utf-8') as f:
                f.write(line + '\n')
        except OSError:
            pass


def models():
    global _text, _image
    if _text is None:
        from sentence_transformers import SentenceTransformer
        _text = SentenceTransformer(TEXT_MODEL, device='cpu')
        _image = SentenceTransformer(IMAGE_MODEL, device='cpu')
    return _text, _image


def whisper():
    global _whisper
    if _whisper is None:
        from faster_whisper import WhisperModel
        _whisper = WhisperModel('small', device='cpu', compute_type='int8')
    return _whisper


def embed_texts(texts):
    text_model, _ = models()
    vectors = text_model.encode([t[:2000] for t in texts], normalize_embeddings=True, batch_size=16)
    return [[float(x) for x in v] for v in vectors]


def embed_images(images):
    _, image_model = models()
    vectors = image_model.encode(images, normalize_embeddings=True, batch_size=8)
    return [[float(x) for x in v] for v in vectors]


def embed_image_bytes(data):
    from PIL import Image
    img = Image.open(io.BytesIO(data))
    img = img.convert('RGB')
    img.thumbnail((1024, 1024))
    return embed_images([img])[0]


def embed_video(data, limit):
    import cv2
    from PIL import Image
    with tempfile.NamedTemporaryFile(suffix='.mp4', delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration_ms = int(frames / fps * 1000) if frames > 0 else 0
        if duration_ms <= 0:
            return []
        step = max(2000, duration_ms // max(1, limit))
        out = []
        t = 0
        while t < duration_ms and len(out) < limit:
            cap.set(cv2.CAP_PROP_POS_MSEC, t)
            ok, frame = cap.read()
            if not ok:
                break
            img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            img.thumbnail((640, 640))
            out.append({'loai': 'VIDEO', 'batDauMs': t, 'ketThucMs': min(duration_ms, t + step), 'vector': embed_images([img])[0]})
            t += step
        cap.release()
        return out
    finally:
        os.unlink(path)


def embed_audio(data, name, limit):
    suffix = os.path.splitext(name)[1] or '.mp3'
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        path = tmp.name
    try:
        segments, _ = whisper().transcribe(path, language='vi', vad_filter=True)
        chunks = []
        cur = None
        for s in segments:
            start, end = int(s.start * 1000), int(s.end * 1000)
            if cur is None:
                cur = {'batDauMs': start, 'ketThucMs': end, 'chu': s.text.strip()}
            elif end - cur['batDauMs'] <= 60_000 or cur['ketThucMs'] - cur['batDauMs'] < 30_000:
                cur['ketThucMs'] = end
                cur['chu'] += ' ' + s.text.strip()
            else:
                chunks.append(cur)
                cur = {'batDauMs': start, 'ketThucMs': end, 'chu': s.text.strip()}
            if len(chunks) >= limit:
                break
        if cur is not None and len(chunks) < limit:
            chunks.append(cur)
        chunks = [c for c in chunks if c['chu']]
        vectors = embed_texts([c['chu'] for c in chunks]) if chunks else []
        return [{'loai': 'AM_THANH', 'batDauMs': c['batDauMs'], 'ketThucMs': c['ketThucMs'], 'vector': v} for c, v in zip(chunks, vectors)]
    finally:
        os.unlink(path)


class Handler(BaseHTTPRequestHandler):
    server_version = 'MayNhung368/1'

    def log_message(self, fmt, *args):
        return

    def _send(self, code, obj):
        body = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('content-type', 'application/json; charset=utf-8')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        length = int(self.headers.get('content-length') or 0)
        if length <= 0 or length > MAX_BODY:
            raise ValueError('Thân yêu cầu rỗng hoặc quá lớn.')
        return self.rfile.read(length)

    def do_GET(self):
        if urlparse(self.path).path == '/suc-khoe':
            return self._send(200, {'ok': True, 'moHinh': MODEL_NAME, 'daNap': _text is not None})
        return self._send(404, {'loi': 'Không có đường này.'})

    def do_POST(self):
        # Chỉ nhận yêu cầu từ chính máy này (đã chỉ nghe 127.0.0.1; kiểm lại cho chắc).
        if self.client_address[0] not in ('127.0.0.1', '::1'):
            return self._send(403, {'loi': 'Chỉ nhận yêu cầu trên chính máy chủ.'})
        url = urlparse(self.path)
        started = time.time()
        try:
            if url.path == '/nhung-cau':
                cau = json.loads(self._body()).get('cau')
                if not isinstance(cau, str) or not cau.strip():
                    return self._send(400, {'loi': 'Thiếu câu.'})
                with _lock:
                    v = embed_texts([cau])[0]
                return self._send(200, {'vector': v})
            if url.path == '/nhung-nhieu-cau':
                cau = json.loads(self._body()).get('cau')
                if not isinstance(cau, list) or not cau or len(cau) > 64 or not all(isinstance(c, str) for c in cau):
                    return self._send(400, {'loi': 'Danh sách câu không hợp lệ.'})
                with _lock:
                    vs = embed_texts([c if c.strip() else '-' for c in cau])
                return self._send(200, {'vector': vs})
            if url.path == '/nhung-tep':
                q = parse_qs(url.query)
                loai = (q.get('loai') or [''])[0]
                ten = (q.get('ten') or ['tep'])[0]
                toi_da = max(1, min(20000, int((q.get('toiDa') or ['50'])[0])))
                data = self._body()
                with _lock:
                    if loai == 'ANH':
                        doan = [{'loai': 'ANH', 'trang': 1, 'vector': embed_image_bytes(data)}]
                    elif loai == 'VIDEO':
                        doan = embed_video(data, toi_da)
                    elif loai == 'AM_THANH':
                        doan = embed_audio(data, ten, toi_da)
                    else:
                        doan = []
                ghi(f'nhung-tep {loai} {len(data)} byte -> {len(doan)} đoạn, {time.time() - started:.1f} giây')
                return self._send(200, {'doan': doan})
            return self._send(404, {'loi': 'Không có đường này.'})
        except Exception as exc:  # noqa: BLE001 — trả lỗi gọn cho máy chủ, ghi nhật ký
            ghi(f'Lỗi {url.path}: {exc!r}')
            return self._send(500, {'loi': 'Tiến trình mô hình lỗi khi xử lý.'})


def main():
    ghi(f'Khởi động trên {HOST}:{PORT}, nạp mô hình...')
    t = time.time()
    models()
    ghi(f'Đã nạp mô hình trong {time.time() - t:.1f} giây.')
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--do-thoi-gian':
        # Đo thời gian thật cho docs/61 mục 9 điểm 14: 64 câu tiếng Việt, 16 ảnh màu tổng hợp.
        from PIL import Image
        t = time.time(); models(); load = time.time() - t
        cau = [f'Biên bản nghiệm thu cốt thép dầm cầu số {i}, hạng mục mố trụ, gói thầu XL-01' for i in range(64)]
        t = time.time(); embed_texts(cau); text_s = time.time() - t
        imgs = [Image.new('RGB', (1024, 768), (i * 15 % 255, 120, 200)) for i in range(16)]
        t = time.time(); embed_images(imgs); img_s = time.time() - t
        print(json.dumps({'napMoHinhGiay': round(load, 1), 'cauMoiGiay': round(64 / text_s, 1), 'anhMoiGiay': round(16 / img_s, 1), 'soChieu': len(embed_texts(['thử'])[0])}))
    else:
        main()
