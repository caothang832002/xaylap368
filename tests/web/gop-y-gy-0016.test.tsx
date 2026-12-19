// GY-0016 (docs/68 mục 5, 6.2): mở phiếu góp ý không phải của tài khoản đang dùng — trang ghi rõ tài khoản đang đăng nhập và
// nút về danh sách của mình, không cho biết phiếu có tồn tại hay không. Quyền vẫn do máy chủ kiểm (feedback-m33-1.test.ts).
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { FeedbackDetailPage } from '../../app/web/src/feedback/FeedbackPage';
import { mockServer } from './helpers';

const ID = '11111111-1111-4111-8111-111111111111';
const NOT_FOUND = () => ({ status: 404, body: { message: 'Không tìm thấy phiếu góp ý.' } });
const ME = { id: 'u1', tenDangNhap: 'phapche.gialap', hoTen: 'Pháp chế giả lập', vaiTro: [{ vaiTro: 'PHAP_CHE', duAnId: null, quyen: [] }] };

beforeEach(() => setToken('t'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('GY-0016: phiếu góp ý không mở được', () => {
  it('ghi tài khoản đang đăng nhập, cách mở và nút về Góp ý tôi đã gửi; không khẳng định phiếu có tồn tại', async () => {
    mockServer({ [`/api/gop-y/${ID}`]: NOT_FOUND, '/api/toi': ME });
    render(<FeedbackDetailPage id={ID} />);
    expect((await screen.findByRole('alert')).textContent).toContain('chỉ mở được bằng chính tài khoản đã gửi');
    expect(screen.getByText('Pháp chế giả lập (phapche.gialap)')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Xem Góp ý tôi đã gửi' }).getAttribute('href')).toBe('#/gop-y');
    expect(document.body.textContent).toContain('Nếu phiếu được gửi bằng tài khoản khác');
    expect(document.body.textContent).not.toMatch(/phiếu (này )?(là )?của (người|tài khoản) khác/i);
  });

  it('không tải được thông tin tài khoản thì vẫn có lời hướng dẫn và nút', async () => {
    mockServer({ [`/api/gop-y/${ID}`]: NOT_FOUND, '/api/toi': () => ({ status: 500, body: { message: 'Lỗi máy chủ.' } }) });
    render(<FeedbackDetailPage id={ID} />);
    expect(await screen.findByRole('link', { name: 'Xem Góp ý tôi đã gửi' })).toBeTruthy();
    expect(screen.queryByText(/Đang đăng nhập bằng/)).toBeNull();
  });

  it('đội hỗ trợ xem được mọi phiếu nên chỉ báo không tìm thấy, dẫn về Hộp xử lý', async () => {
    mockServer({ [`/api/gop-y/${ID}`]: NOT_FOUND, '/api/toi': { ...ME, vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['GOP_Y_XU_LY'] }] } });
    render(<FeedbackDetailPage id={ID} />);
    expect((await screen.findByRole('link', { name: 'Mở Hộp xử lý' })).getAttribute('href')).toBe('#/gop-y/xu-ly');
    expect(document.body.textContent).not.toContain('chính tài khoản đã gửi');
  });

  it('lỗi khác (máy chủ hỏng) vẫn báo đúng lỗi đó, không nói về tài khoản', async () => {
    const server = mockServer({ [`/api/gop-y/${ID}`]: () => ({ status: 500, body: { message: 'Lỗi máy chủ.' } }), '/api/toi': ME });
    render(<FeedbackDetailPage id={ID} />);
    expect((await screen.findByRole('alert')).textContent).not.toContain('tài khoản');
    expect(server.calls.some((c) => c.url === '/api/toi')).toBe(false);
  });
});
