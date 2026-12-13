// KT-VT-6: che thông tin nhạy cảm trong nhật ký và báo cáo của bộ kiểm thử vai trò trước khi đưa lên GitHub Actions.
// Chuỗi dưới đây là GIẢ, dựng ra để thử.
import { describe, expect, it } from 'vitest';
// @ts-expect-error tệp .mjs không có khai báo kiểu
import { lamSach } from '../../scripts/e2e-lam-sach-nhat-ky.mjs';

describe('KT-VT-6: làm sạch nhật ký kiểm thử', () => {
  it('che mã phiên JWT, Bearer, chuỗi kết nối có mật khẩu, tham số token và bí mật môi trường; giữ phần còn lại', () => {
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiJnaWEtbGFwIn0', 'c2lnbmF0dXJlLWdpYS1sYXA'].join('.');
    const text = [
      `GET /api/toi Authorization: Bearer ${jwt}`,
      `token=${jwt}`,
      'DATABASE_URL=postgresql://xaylap368:matkhau_thu_nghiem@127.0.0.1:5432/db',
      'GET /tep?token=abcdef123456&x=1',
      'mat khau la mk-gia-lap-123456 trong dong nay',
      'Đăng nhập cht.na01.gialap thành công',
    ].join('\n');
    const { out, dem } = lamSach(text, ['mk-gia-lap-123456']);
    expect(out).not.toContain(jwt);
    expect(out).not.toContain('matkhau_thu_nghiem');
    expect(out).not.toContain('abcdef123456');
    expect(out).not.toContain('mk-gia-lap-123456');
    expect(out).toContain('Đăng nhập cht.na01.gialap thành công');
    expect(out).toContain('postgresql://xaylap368:[đã che]@127.0.0.1:5432/db');
    expect(out).toContain('GET /tep?token=[đã che]&x=1');
    expect(dem.bearer).toBe(1);
    expect(dem['bi-mat-moi-truong']).toBe(1);
  });

  it('văn bản không có gì nhạy cảm thì giữ nguyên', () => {
    const text = 'Trang "Vật tư kho" mở được, không lỗi';
    expect(lamSach(text, []).out).toBe(text);
  });
});
