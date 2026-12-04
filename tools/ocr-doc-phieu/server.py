"""M22-8 (docs/55 muc 4.6): tien trinh OCR TACH ROI cho phan "Doc phieu".

Chay trong mang noi bo cua 368. Khong goi ra ngoai luc xu ly (mo hinh tai san luc dung anh Docker, xem README.md).
May chu phan mem goi: POST /doc, Content-Type la loai tep (image/jpeg, image/png, image/webp, application/pdf), header X-Trang = so trang.
Khong ghi noi dung phieu vao nhat ky; tep tam xoa ngay sau khi doc.
"""
from __future__ import annotations

import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from chuyen_ket_qua import chuyen_ket_qua

MAX_BYTES = int(os.environ.get("OCR_MAX_MB", "20")) * 1024 * 1024
EXT = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "application/pdf": ".pdf"}
_engine = None


def engine():
    """Tai mo hinh mot lan (cham), dung chung cho moi yeu cau. Ngon ngu theo bien OCR_LANG (mac dinh vi)."""
    global _engine
    if _engine is None:
        from paddleocr import PaddleOCR  # noqa: PLC0415 - nap cham de kiem thu khong can PaddleOCR

        _engine = PaddleOCR(lang=os.environ.get("OCR_LANG", "vi"), use_doc_orientation_classify=False, use_doc_unwarping=False)
    return _engine


def doc_tep(path: str, mime: str, trang: int) -> dict:
    results = [dict(r.json["res"]) if hasattr(r, "json") else dict(r) for r in engine().predict(path)]
    width = height = None
    if mime != "application/pdf":
        import cv2  # noqa: PLC0415 - di kem PaddleOCR

        image = cv2.imread(path)
        if image is not None:
            height, width = image.shape[:2]
    return chuyen_ket_qua(results, width, height, trang)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # khong ghi dia chi, noi dung
        return

    def _send(self, status: int, payload: dict):
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/suc-khoe":
            self._send(200, {"trangThai": "ok"})
        else:
            self._send(404, {"loi": "Khong co duong dan nay."})

    def do_POST(self):
        if self.path != "/doc":
            return self._send(404, {"loi": "Khong co duong dan nay."})
        mime = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if mime not in EXT:
            return self._send(415, {"loi": "Chi nhan anh JPEG, PNG, WebP hoac PDF."})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BYTES:
            return self._send(413, {"loi": "Tep rong hoac qua lon."})
        try:
            trang = max(1, int(self.headers.get("X-Trang") or 1))
        except ValueError:
            trang = 1
        body = self.rfile.read(length)
        fd, path = tempfile.mkstemp(suffix=EXT[mime])
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(body)
            self._send(200, doc_tep(path, mime, trang))
        except Exception:  # noqa: BLE001 - tra loi chung, khong lo noi dung phieu
            self._send(500, {"loi": "Khong doc duoc tep."})
        finally:
            try:
                os.remove(path)
            except OSError:
                pass


if __name__ == "__main__":
    host = os.environ.get("OCR_HOST", "127.0.0.1")
    port = int(os.environ.get("OCR_PORT", "8868"))
    ThreadingHTTPServer((host, port), Handler).serve_forever()
