// GY-0003 (phiếu góp ý 18/12/2026): kế toán trưởng mở Nhật ký thi công thấy trang trống, lại được bảo bấm nút
// "Lập nhật ký hôm nay" mà tài khoản không có. Người chỉ xem phải được chỉ sang thẻ Lịch. Dữ liệu giả lập.
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { setToken } from '../../app/web/src/api';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { mockServer } from './helpers';

const me = (role: string) => ({
  id: 'u1',
  hoTen: 'Người dùng giả lập',
  vaiTro: [{ vaiTro: role, duAnId: null, quyen: [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]] }],
  quyenCapRieng: [],
});

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

let session = 0;
beforeEach(() => {
  localStorage.clear();
  session += 1;
  setToken(`token-gia-lap-gy-0003-${session}`);
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

const open = (role: string) => {
  mockServer({ '/api/toi': me(role), '/api/du-an/p1': { id: 'p1', code: 'GL-01', name: 'Dự án giả lập' }, '/api/du-an/p1/nhat-ky': [] });
  render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
};

describe('GY-0003: thẻ "Của tôi" của nhật ký theo quyền', () => {
  it('GY-0003: kế toán trưởng (chỉ xem) được chỉ sang thẻ Lịch, không bị bảo bấm nút lập không có', async () => {
    open('KE_TOAN_TRUONG');
    expect(await screen.findByText('Tài khoản của bạn chỉ xem nhật ký ở dự án này.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem lịch nhật ký' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lich');
    expect(screen.queryByRole('link', { name: 'Lập nhật ký hôm nay' })).toBeNull();
    expect(screen.queryByText(/Bấm “Lập nhật ký hôm nay”/)).toBeNull();
  });

  it('GY-0003: kỹ thuật hiện trường vẫn có nút lập và lời hướng dẫn như cũ', async () => {
    open('KY_THUAT_HIEN_TRUONG');
    expect(await screen.findByText(/Bấm “Lập nhật ký hôm nay”/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lập nhật ký hôm nay' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lap');
    expect(screen.queryByText('Tài khoản của bạn chỉ xem nhật ký ở dự án này.')).toBeNull();
  });
});
