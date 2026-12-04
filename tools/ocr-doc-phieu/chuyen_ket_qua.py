"""M22-8 (docs/55 muc 4.6): doi ket qua cua PaddleOCR sang dang JSON ma may chu phan mem doc duoc.

May chu goi: POST tep tho -> nhan {"text": "...", "blocks": [{"text", "confidence", "page", "box"}]}.
 - confidence: 0..1 (may chu doi sang phan van).
 - box: {x, y, w, h} theo ti le 0..1 cua anh (goc tren trai), hoac null khi khong biet kich thuoc anh (vi du PDF).
Phan nay khong phu thuoc PaddleOCR de kiem thu duoc bang unittest (xem test_chuyen_ket_qua.py).
"""
from __future__ import annotations

from typing import Any, Iterable


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def _box_from_corners(x1: float, y1: float, x2: float, y2: float, width: int | None, height: int | None) -> dict[str, float] | None:
    if not width or not height or width <= 0 or height <= 0:
        return None
    left, right = sorted((float(x1), float(x2)))
    top, bottom = sorted((float(y1), float(y2)))
    return {
        "x": round(_clamp01(left / width), 5),
        "y": round(_clamp01(top / height), 5),
        "w": round(_clamp01((right - left) / width), 5),
        "h": round(_clamp01((bottom - top) / height), 5),
    }


def _box_from_poly(poly: Iterable[Iterable[float]], width: int | None, height: int | None) -> dict[str, float] | None:
    points = [tuple(p) for p in poly]
    if not points:
        return None
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return _box_from_corners(min(xs), min(ys), max(xs), max(ys), width, height)


def chuyen_ket_qua(pages: list[dict[str, Any]], width: int | None = None, height: int | None = None, trang: int = 1) -> dict[str, Any]:
    """`pages`: danh sach ket qua moi trang, moi muc co `rec_texts`, `rec_scores`, va `rec_boxes` (x1,y1,x2,y2) hoac `rec_polys` (4 diem)."""
    blocks: list[dict[str, Any]] = []
    for page in pages:
        texts = list(page.get("rec_texts") or [])
        scores = list(page.get("rec_scores") or [])
        boxes = page.get("rec_boxes")
        polys = page.get("rec_polys")
        for i, text in enumerate(texts):
            text = str(text).strip()
            if not text:
                continue
            score = _clamp01(scores[i]) if i < len(scores) else 0.0
            box = None
            if boxes is not None and i < len(boxes):
                x1, y1, x2, y2 = (float(v) for v in boxes[i][:4])
                box = _box_from_corners(x1, y1, x2, y2, width, height)
            elif polys is not None and i < len(polys):
                box = _box_from_poly(polys[i], width, height)
            blocks.append({"text": text, "confidence": round(score, 5), "page": trang, "box": box})
    return {"text": "\n".join(b["text"] for b in blocks), "blocks": blocks}
