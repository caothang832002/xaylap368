import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '../../app/web/src/App';

describe('Trang chủ web', () => {
  it('hiển thị tiêu đề tiếng Việt và trạng thái máy chủ khi kết nối được', async () => {
    render(<App loadHealth={async () => ({ trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: '' })} />);
    expect(screen.getByRole('heading', { name: /Xây lắp 368/ })).toBeInTheDocument();
    expect(await screen.findByText('Máy chủ và cơ sở dữ liệu: hoạt động bình thường.')).toBeInTheDocument();
  });

  it('báo lỗi tiếng Việt khi không kết nối được máy chủ', async () => {
    render(
      <App
        loadHealth={async () => {
          throw new Error('Máy chủ trả lỗi 503.');
        }}
      />,
    );
    expect(await screen.findByText('Không kết nối được máy chủ: Máy chủ trả lỗi 503.')).toBeInTheDocument();
  });
});
