"""Kiem thu phan doi ket qua (khong can PaddleOCR). Chay: python3 -m unittest -v (trong thu muc nay). M22-8."""
import unittest

from chuyen_ket_qua import chuyen_ket_qua


class ChuyenKetQua(unittest.TestCase):
    def test_hop_va_ti_le(self):
        r = chuyen_ket_qua(
            [{"rec_texts": ["PHIEU GIAO HANG", "  ", "So: 0001"], "rec_scores": [0.98, 0.5, 0.42], "rec_boxes": [[100, 50, 300, 90], [0, 0, 1, 1], [100, 100, 200, 140]]}],
            width=1000, height=500, trang=2,
        )
        self.assertEqual([b["text"] for b in r["blocks"]], ["PHIEU GIAO HANG", "So: 0001"])
        self.assertEqual(r["text"], "PHIEU GIAO HANG\nSo: 0001")
        self.assertEqual(r["blocks"][0]["page"], 2)
        self.assertEqual(r["blocks"][0]["box"], {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.08})
        self.assertEqual(r["blocks"][1]["confidence"], 0.42)

    def test_khong_biet_kich_thuoc_thi_khong_khoanh(self):
        r = chuyen_ket_qua([{"rec_texts": ["A"], "rec_scores": [0.9], "rec_boxes": [[1, 2, 3, 4]]}])
        self.assertIsNone(r["blocks"][0]["box"])

    def test_da_giac_va_gioi_han(self):
        r = chuyen_ket_qua([{"rec_texts": ["B"], "rec_scores": [1.7], "rec_polys": [[[10, 20], [110, 20], [110, 60], [10, 60]]]}], width=200, height=100)
        self.assertEqual(r["blocks"][0]["confidence"], 1.0)
        self.assertEqual(r["blocks"][0]["box"], {"x": 0.05, "y": 0.2, "w": 0.5, "h": 0.4})

    def test_rong(self):
        self.assertEqual(chuyen_ket_qua([{}]), {"text": "", "blocks": []})


if __name__ == "__main__":
    unittest.main()
