// GY-0044 (phiếu góp ý 24/12/2026): chỉ huy trưởng mở "Chờ tôi duyệt" và thẻ "Của tôi" của Nhật ký đều không thấy nhật ký kỹ thuật
// vừa gửi, trang còn báo "chỉ xem nhật ký"; phải vào Lịch mới thấy. Thẻ "Của tôi" của người xác nhận nay liệt kê nhật ký chờ xác nhận
// do người khác lập. Dữ liệu giả lập.
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions';
import { setToken } from '../../app/web/src/api';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryProjectPage } from '../../app/web/src/pages/DiaryProjectPage';
import { mockServer } from './helpers';

const me = (role: string) => ({
  id: 'u-cht',
  hoTen: 'Chỉ huy trưởng giả lập',
  vaiTro: [{ vaiTro: role, duAnId: null, quyen: [...(ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]] }],
  quyenCapRieng: [],
});

const row = (id: string, authorId: string, status: string, date: string) => ({ id, date, shift: 'CA_NGAY', shiftCode: null, status, authorId, nguoiLap: authorId === 'u-cht' ? 'Chỉ huy trưởng giả lập' : 'Kỹ thuật giả lập', correctsDiaryId: null, soDong: { congViec: 1, nhanLucThietBi: 0, vatTu: 0 } });

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

let session = 0;
beforeEach(() => {
  localStorage.clear();
  session += 1;
  setToken(`token-gia-lap-gy-0044-${session}`);
});
afterEach(() => {
  localStorage.clear();
  setToken(null);
});

const open = (role: string, waiting: unknown[]) => {
  const server = mockServer({
    '/api/toi': me(role),
    '/api/du-an/p1': { id: 'p1', code: 'GL-01', name: 'Dự án giả lập' },
    '/api/du-an/p1/nhat-ky': (_init: unknown, url: string) => ({ body: url.includes('trangThai=CHO_XAC_NHAN') ? waiting : [] }),
  });
  render(<DiaryProjectPage projectId="p1" tab="cua-toi" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
  return server;
};

describe('GY-0044: nhật ký chờ xác nhận ở thẻ "Của tôi"', () => {
  it('GY-0044: chỉ huy trưởng thấy nhật ký người khác gửi đang chờ xác nhận, bấm mở được; không bị báo "chỉ xem"', async () => {
    open('CHI_HUY_TRUONG', [row('nk1', 'u-kt', 'CHO_XAC_NHAN', '2026-12-24T00:00:00.000Z'), row('nk2', 'u-cht', 'CHO_XAC_NHAN', '2026-12-23T00:00:00.000Z')]);
    const list = await screen.findByRole('list', { name: 'Nhật ký chờ xác nhận' });
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(1); // không liệt kê nhật ký chính mình lập
    expect(links[0]).toHaveAttribute('href', '#/nhat-ky/nk1');
    expect(list).toHaveTextContent('Kỹ thuật giả lập lập');
    expect(await screen.findByText('Bạn không lập nhật ký ở dự án này.')).toBeInTheDocument();
    expect(screen.queryByText('Tài khoản của bạn chỉ xem nhật ký ở dự án này.')).toBeNull();
    expect(screen.getByText(/mục "Chờ tôi duyệt" chỉ gom chứng từ duyệt theo hạn mức/)).toBeInTheDocument();
  });

  it('GY-0044: không có nhật ký chờ thì không hiện phần này; người không có quyền xác nhận không gọi danh sách chờ', async () => {
    open('CHI_HUY_TRUONG', []);
    expect(await screen.findByText('Bạn không lập nhật ký ở dự án này.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Nhật ký chờ xác nhận' })).toBeNull();

    document.body.innerHTML = '';
    const server = open('KE_TOAN_TRUONG', [row('nk1', 'u-kt', 'CHO_XAC_NHAN', '2026-12-24T00:00:00.000Z')]);
    expect(await screen.findByText('Tài khoản của bạn chỉ xem nhật ký ở dự án này.')).toBeInTheDocument();
    expect(server.calls.some((c) => c.url.includes('trangThai=CHO_XAC_NHAN'))).toBe(false);
  });
});
