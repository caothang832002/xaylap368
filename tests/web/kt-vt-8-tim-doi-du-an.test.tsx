// KT-VT-8 (issue #53, kiểm tra độc lập của GPT 14/12/2026 03:18 trên 71b723b4):
// 1) Ô tìm chung: đổi dự án A → B thì xóa kết quả của A; phản hồi tìm của A về muộn sau khi đã sang B không được hiện ở B.
// 2) Chưa tải xong quyền người dùng (me = null) mà gõ lệnh lập cần quyền thì không mở trang lập, báo chờ và thử lại.
// Dữ liệu giả lập. Không đổi quyền máy chủ.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { GlobalSearch } from '../../app/web/src/ux/GlobalSearch';
import { pendingCommand } from '../../app/web/src/ux/search';
import { mockServer } from './helpers';

const kiemNhiem = {
  id: 'nv-gia-lap-kn',
  hoTen: 'Người kiêm nhiệm giả lập',
  vaiTro: [
    { vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'THANH_TOAN_XEM', 'DONG_TIEN_XEM'] },
    { vaiTro: 'DOI_TRUONG', duAnId: 'p2', quyen: ['DU_AN_XEM', 'CHAM_CONG_LAP', 'CHAM_CONG_XEM'] },
  ],
};
const projects = [
  { id: 'p1', code: 'GL-01', name: 'Dự án cầu giả lập' },
  { id: 'p2', code: 'GL-02', name: 'Dự án đường giả lập' },
];
const menuItems = [
  { id: 'dong-tien', label: 'Dòng tiền', pages: [], path: (id: string | null) => (id ? `du-an/${id}/dong-tien` : 'du-an') },
] as never[];

beforeEach(() => {
  localStorage.clear();
  setToken('token-gia-lap-kt-vt-8');
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
  vi.unstubAllGlobals();
});

function submit(text: string) {
  const box = screen.getByLabelText('Tìm dự án');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest('form')!);
}

describe('KT-VT-8: ô tìm chung khi đổi dự án', () => {
  it('đổi A → B thì danh sách kết quả của A biến mất', async () => {
    mockServer({ '/api/nhan-vien': [], '/api/vat-tu': [], '/api/du-an/p1/hop-dong': [], '/api/du-an/p1/nghiem-thu/bien-ban': [] });
    const go = vi.fn();
    const { rerender } = render(<GlobalSearch projects={projects} projectId="p1" items={menuItems} go={go} me={kiemNhiem} />);
    submit('Dòng tiền');
    expect(await screen.findByRole('list', { name: 'Kết quả tìm' })).toBeInTheDocument();
    rerender(<GlobalSearch projects={projects} projectId="p2" items={[]} go={go} me={kiemNhiem} />);
    expect(screen.queryByRole('list', { name: 'Kết quả tìm' })).not.toBeInTheDocument();
  });

  it('phản hồi tìm hợp đồng của A về sau khi đã sang B thì không hiện ở B', async () => {
    let releaseA: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/du-an/p1/hop-dong')) {
          await gate;
          return new Response(JSON.stringify([{ id: 'hd-a', ten: 'Hợp đồng giả lập A' }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
    const go = vi.fn();
    const { rerender } = render(<GlobalSearch projects={projects} projectId="p1" items={[]} go={go} me={kiemNhiem} />);
    submit('Hợp đồng giả lập');
    rerender(<GlobalSearch projects={projects} projectId="p2" items={[]} go={go} me={kiemNhiem} />);
    await act(async () => {
      releaseA!();
      await gate;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText('Hợp đồng giả lập A')).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Kết quả tìm' })).not.toBeInTheDocument();
  });
});

describe('KT-VT-8: chưa tải xong quyền', () => {
  it('pendingCommand chỉ báo khi me = null và lệnh cần quyền', () => {
    expect(pendingCommand('lập nhật ký', null)).toBe('Lập nhật ký');
    expect(pendingCommand('chấm công', null)).toBe('Chấm công');
    expect(pendingCommand('chụp ảnh', null)).toBeNull();
    expect(pendingCommand('lập nhật ký', undefined)).toBeNull();
    expect(pendingCommand('lập nhật ký', kiemNhiem)).toBeNull();
  });

  it('gõ "Lập nhật ký" rồi Enter khi me = null: không chuyển trang, báo chờ tải quyền', async () => {
    mockServer({ '/api/nhan-vien': [], '/api/vat-tu': [] });
    const go = vi.fn();
    render(<GlobalSearch projects={projects} projectId="p2" items={[]} go={go} me={null} />);
    submit('Lập nhật ký');
    expect(go).not.toHaveBeenCalled();
    expect(await screen.findByText('Đang tải quyền của bạn, chưa mở được "Lập nhật ký". Thử lại sau giây lát.')).toBeInTheDocument();
  });

  it('sau khi tải quyền đội trưởng ở B: Lập nhật ký vẫn bị chặn, Chấm công mở được', async () => {
    mockServer({ '/api/nhan-vien': [], '/api/vat-tu': [], '/api/du-an/p2/hop-dong': [], '/api/du-an/p2/nghiem-thu/bien-ban': [] });
    const go = vi.fn();
    const { rerender } = render(<GlobalSearch projects={projects} projectId="p2" items={[]} go={go} me={null} />);
    rerender(<GlobalSearch projects={projects} projectId="p2" items={[]} go={go} me={kiemNhiem} />);
    submit('Lập nhật ký');
    expect(go).not.toHaveBeenCalled();
    expect(await screen.findByText('Bạn không có quyền "Lập nhật ký" ở dự án đang chọn.')).toBeInTheDocument();
    submit('Chấm công');
    await waitFor(() => expect(go).toHaveBeenCalledWith('du-an/p2/cham-cong/lap'));
  });
});
