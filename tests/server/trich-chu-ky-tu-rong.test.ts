// Trích chữ PDF (M28-6): pdfjs trả ký tự U+0000 cho ký hiệu công thức không có mã chữ; PostgreSQL từ chối (lỗi 22021) nên cả việc
// trích chữ của QCVN 26:2025/BNNMT, QCVN 41:2024/BGTVT thất bại và không tách được điều khoản. Chuỗi thử dưới đây là giả lập.
import { describe, expect, it } from 'vitest';
import { cleanPageText } from '../../app/server/src/doc-store/text-extract/service.js';

describe('Trích chữ: bỏ ký tự PostgreSQL không nhận', () => {
  it('bỏ U+0000 và nửa cặp UTF-16 lẻ, giữ nguyên chữ tiếng Việt và ký hiệu có mã', () => {
    expect(cleanPageText('L A = 10lg \u0000 \u0000 (dBA) ∑ 10')).toBe('L A = 10lg   (dBA) ∑ 10');
    expect(cleanPageText('Mức âm tương đương\u0000')).toBe('Mức âm tương đương');
    expect(cleanPageText('a\uD800b\uDC00c')).toBe('abc');
    expect(cleanPageText('chữ 😀 đủ cặp')).toBe('chữ 😀 đủ cặp');
    expect(cleanPageText('')).toBe('');
  });
});
