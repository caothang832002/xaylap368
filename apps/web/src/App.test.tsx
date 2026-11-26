import { render, screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { App } from './App';

afterEach(() => vi.restoreAllMocks());

it('hiện tình trạng máy chủ và cơ sở dữ liệu', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ ung_dung: 'chay', co_so_du_lieu: 'ket_noi', phien_ban: '0.1.0' }), { status: 200 }),
  );
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Phần mềm quản trị Xây lắp 368' })).toBeInTheDocument();
  expect(await screen.findByText('Máy chủ: đang chạy')).toBeInTheDocument();
  expect(screen.getByText('Cơ sở dữ liệu: đã kết nối')).toBeInTheDocument();
});

it('báo lỗi khi không gọi được máy chủ', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('mất mạng'));
  render(<App />);
  expect(await screen.findByText('Không kết nối được máy chủ.')).toBeInTheDocument();
});
