# M28-13c (docs/61 mục 4.8; docs/32 mục "Mô hình nhúng"): tiến trình mô hình "tìm theo nghĩa" chạy trên CHÍNH máy chủ.
# Chỉ nghe 127.0.0.1, không gửi tệp ra ngoài. Giao thức: app/server/src/doc-store/semantic/provider.ts
#   GET  /suc-khoe                         -> {"ok": true, "moHinh": "..."}
#   POST /nhung-cau       {"cau": "..."}     -> {"vector": [...]}
#   POST /nhung-nhieu-cau {"cau": [...]}     -> {"vector": [[...], ...]}
#   POST /nhung-tep?ten=&loai=TRANG|ANH|AM_THANH|VIDEO&toiDa=   (thân là nội dung tệp) -> {"doan": [...]}
#   POST /phan-loai-anh   {"anh": "<base64>", "kieu": "image/jpeg"|"image/png", "diem": {xPhanVan,yPhanVan}|null,
#                          "nhan": [{"ma", "moTa"}]}  -> {"nhan": [{"ma", "doTinCayBp"}]}
#        (AI-3c, docs/75 mục AI-3; giao thức ở app/server/src/ai/photo-label.ts): so ảnh với mô tả chữ từng nhãn bằng cùng cặp mô hình
#        CLIP ở trên (không tải thêm mô hình). Độ tin cậy phần vạn = xác suất softmax giữa các nhãn và một câu "ảnh bình thường,
#        không có lỗi" (câu này không trả về), để ảnh không có lỗi không bị ép vào nhãn nào. Ảnh không lưu lại.
# Mô hình bản cài thử (phương án dự phòng của M28-13, giấy phép Apache-2.0 / MIT, không cần đồng ý điều khoản riêng):
#   - chữ: sentence-transformers/clip-ViT-B-32-multilingual-v1 (Apache-2.0, có tiếng Việt), cùng không gian với
#   - ảnh, khung hình video: clip-ViT-B-32 (sentence-transformers, trọng số OpenAI CLIP, MIT)
#   - ghi âm: faster-whisper "small" (MIT) chuyển lời thành chữ theo đoạn 30–60 giây rồi nhúng như chữ (nạp khi cần lần đầu).
# Trang PDF: chữ của trang do máy chủ gửi qua /nhung-nhieu-cau (đã trích ở M28-6), nên /nhung-tep với TRANG trả rỗng.
# M28-13c (20/12/2026): máy có card NVIDIA và torch bản CUDA (cai-dat.ps1 cài khi có nvidia-smi) thì chạy hai mô hình CLIP trên card
# ('cuda'), có thử nhỏ lúc nạp; lỗi thì quay về CPU và ghi nhật ký. Ép thiết bị bằng biến THIET_BI_MO_HINH=cpu|cuda. Ghi âm (faster-whisper)
# vẫn chạy CPU (bản CUDA cần thêm thư viện cuBLAS/cuDNN riêng). /suc-khoe trả thêm "thietBi" và "gpu".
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
_label_cache = {}
_device = 'cpu'
_gpu = None

# AI-3c: câu mở đầu ghép trước mô tả nhãn, và câu "không có lỗi" làm mốc so sánh.
LABEL_PREFIX = 'Ảnh chụp ở công trường xây dựng: '
NO_DEFECT_TEXT = 'Ảnh chụp ở công trường xây dựng bình thường, gọn gàng, an toàn, không thấy lỗi gì.'
# Hệ số nhân độ tương đồng trước softmax, bằng hệ số của CLIP khi huấn luyện.
LOGIT_SCALE = 100.0
MAX_LABELS = 200
MAX_IMAGE_BYTES = 8 * 1024 * 1024


def ghi(msg):
    line = time.strftime('%Y-%m-%d %H:%M:%S') + ' ' + msg
    print(line, flush=True)
    if LOG:
        try:
            with open(LOG, 'a', encoding='utf-8') as f:
                f.write(line + '\n')
        except OSError:
            pass


def pick_device():
    # 'cuda' khi có card và torch bản CUDA chạy được một phép tính nhỏ; còn lại 'cpu'.
    global _gpu
    want = os.environ.get('THIET_BI_MO_HINH', 'auto').strip().lower()
    if want == 'cpu':
        return 'cpu'
    try:
        import torch
        if not torch.cuda.is_available():
            if want == 'cuda':
                ghi('THIET_BI_MO_HINH=cuda nhưng torch không thấy card (torch ' + torch.__version__ + '), dùng CPU.')
            return 'cpu'
        x = torch.ones((64, 64), device='cuda')
        float((x @ x).sum().item())
        _gpu = torch.cuda.get_device_name(0)
        return 'cuda'
    except Exception as exc:  # noqa: BLE001
        ghi(f'Không dùng được card đồ họa, dùng CPU: {exc!r}')
        return 'cpu'


def load_models(device):
    from sentence_transformers import SentenceTransformer
    text = SentenceTransformer(TEXT_MODEL, device=device)
    image = SentenceTransformer(IMAGE_MODEL, device=device)
    # Thử nhỏ trên đúng thiết bị: lỗi ở đây (thiếu nhân CUDA cho card mới...) thì quay về CPU.
    text.encode(['thử'], normalize_embeddings=True)
    from PIL import Image
    image.encode([Image.new('RGB', (64, 64), (128, 128, 128))], normalize_embeddings=True)
    return text, image


def models():
    global _text, _image, _device
    if _text is None:
        device = pick_device()
        try:
            _text, _image = load_models(device)
        except Exception as exc:  # noqa: BLE001
            if device == 'cpu':
                raise
            ghi(f'Nạp mô hình trên card lỗi, quay về CPU: {exc!r}')
            device = 'cpu'
            _text, _image = load_models(device)
        _device = device
        ghi(f'Thiết bị mô hình: {_device}' + (f' ({_gpu})' if _device == 'cuda' and _gpu else ''))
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


def label_vectors(texts):
    # Vector mô tả nhãn ít đổi: giữ trong bộ nhớ theo đúng câu, danh mục đổi thì câu mới được nhúng lại.
    missing = [t for t in dict.fromkeys(texts) if t not in _label_cache]
    if missing:
        if len(_label_cache) > 2000:
            _label_cache.clear()
        for t, v in zip(missing, embed_texts(missing)):
            _label_cache[t] = v
    return [_label_cache[t] for t in texts]


def classify_photo(data, diem, labels):
    import math
    from PIL import Image, ImageOps
    img = Image.open(io.BytesIO(data))
    img = ImageOps.exif_transpose(img).convert('RGB')
    views = []
    if isinstance(diem, dict):
        # Có điểm ghim: thêm một khung vuông quanh điểm (cạnh bằng nửa cạnh ngắn của ảnh), lấy trung bình với cả ảnh.
        try:
            x = max(0.0, min(1.0, float(diem.get('xPhanVan')) / 10000.0))
            y = max(0.0, min(1.0, float(diem.get('yPhanVan')) / 10000.0))
        except (TypeError, ValueError):
            x = y = None
        if x is not None:
            w, h = img.size
            side = max(32, int(min(w, h) * 0.5))
            left = int(min(max(0, x * w - side / 2), max(0, w - side)))
            top = int(min(max(0, y * h - side / 2), max(0, h - side)))
            crop = img.crop((left, top, left + side, top + side))
            crop.thumbnail((640, 640))
            views.append(crop)
    full = img.copy()
    full.thumbnail((1024, 1024))
    views.insert(0, full)
    vecs = embed_images(views)
    mean = [sum(col) / len(vecs) for col in zip(*vecs)]
    norm = math.sqrt(sum(v * v for v in mean)) or 1.0
    image_vec = [v / norm for v in mean]
    texts = [LABEL_PREFIX + l['moTa'] for l in labels] + [NO_DEFECT_TEXT]
    sims = [sum(a * b for a, b in zip(image_vec, t)) for t in label_vectors(texts)]
    logits = [LOGIT_SCALE * s for s in sims]
    top = max(logits)
    exps = [math.exp(v - top) for v in logits]
    total = sum(exps)
    return [{'ma': l['ma'], 'doTinCayBp': int(round(e / total * 10000))} for l, e in zip(labels, exps[:-1])]


def parse_labels(raw):
    if not isinstance(raw, list) or not raw or len(raw) > MAX_LABELS:
        return None
    out = []
    for item in raw:
        if not isinstance(item, dict):
            return None
        ma, mo_ta = item.get('ma'), item.get('moTa')
        if not isinstance(ma, str) or not ma or not isinstance(mo_ta, str) or not mo_ta.strip():
            return None
        out.append({'ma': ma[:40], 'moTa': mo_ta.strip()[:500]})
    return out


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
            return self._send(200, {'ok': True, 'moHinh': MODEL_NAME, 'daNap': _text is not None, 'thietBi': _device,
                                    'gpu': _gpu if _device == 'cuda' else None})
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
            if url.path == '/phan-loai-anh':
                import base64
                body = json.loads(self._body())
                labels = parse_labels(body.get('nhan'))
                if labels is None:
                    return self._send(400, {'loi': 'Danh sách nhãn không hợp lệ.'})
                if body.get('kieu') not in ('image/jpeg', 'image/png'):
                    return self._send(400, {'loi': 'Chỉ nhận ảnh JPEG hoặc PNG.'})
                try:
                    data = base64.b64decode(body.get('anh') or '', validate=True)
                except (ValueError, TypeError):
                    return self._send(400, {'loi': 'Ảnh không đúng dạng base64.'})
                if not data or len(data) > MAX_IMAGE_BYTES:
                    return self._send(400, {'loi': 'Ảnh rỗng hoặc quá lớn.'})
                with _lock:
                    nhan = classify_photo(data, body.get('diem'), labels)
                ghi(f'phan-loai-anh {len(data)} byte, {len(labels)} nhãn, {time.time() - started:.1f} giây')
                return self._send(200, {'nhan': nhan})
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
    if len(sys.argv) > 1 and sys.argv[1] == '--kiem-thiet-bi':
        # M28-13c: cai-dat.ps1 hỏi sau khi cài torch bản CUDA. Mã thoát 0 = card dùng được, 2 = chỉ CPU.
        import torch
        dev = pick_device()
        print(json.dumps({'torch': torch.__version__, 'cuda': getattr(torch.version, 'cuda', None), 'thietBi': dev, 'gpu': _gpu}))
        sys.exit(0 if dev == 'cuda' else 2)
    if len(sys.argv) > 1 and sys.argv[1] == '--do-thoi-gian':
        # Đo thời gian thật cho docs/61 mục 9 điểm 14: 64 câu tiếng Việt, 16 ảnh màu tổng hợp.
        from PIL import Image
        t = time.time(); models(); load = time.time() - t
        cau = [f'Biên bản nghiệm thu cốt thép dầm cầu số {i}, hạng mục mố trụ, gói thầu XL-01' for i in range(64)]
        t = time.time(); embed_texts(cau); text_s = time.time() - t
        imgs = [Image.new('RGB', (1024, 768), (i * 15 % 255, 120, 200)) for i in range(16)]
        t = time.time(); embed_images(imgs); img_s = time.time() - t
        print(json.dumps({'napMoHinhGiay': round(load, 1), 'cauMoiGiay': round(64 / text_s, 1), 'anhMoiGiay': round(16 / img_s, 1),
                          'soChieu': len(embed_texts(['thử'])[0]), 'thietBi': _device, 'gpu': _gpu if _device == 'cuda' else None}))
    else:
        main()
