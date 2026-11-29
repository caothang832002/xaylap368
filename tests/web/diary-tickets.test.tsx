// M16-2 (docs/51 mục M16.4, docs/41 M2): nút "Lấy từ vé giao" ở phần vật tư của nhật ký — điền vật tư đưa vào sử dụng từ vé giao của
// trạm trộn đã nhận cùng ngày. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { applyTicketSuggestion, emptyContent } from '../../app/web/src/diary/model';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { mockServer } from './helpers';

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP'] }], quyenCapRieng: [] };
const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/du-an/p1/hang-muc': [],
  '/api/doi-tac': [{ id: 'dt1', code: 'TP-GL', name: 'Thầu phụ giả lập' }],
  '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
};
const SUGGESTION = { soVe: 3, vatTu: [{ ten: 'Bê tông mác giả lập (CP-01)', soLuong: '22.5000', donVi: 'm3', lo: 'Vé 000001, 000002, 000003' }] };

function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M16-2: nhật ký — Lấy từ vé giao', () => {
  it('gộp gợi ý: dòng cùng tên thay số lượng, đơn vị, lô; dòng khác giữ; dòng trống bỏ; tên mới thêm cuối', () => {
    const content = { ...emptyContent(), vatTu: [{ ten: 'Bê tông mác giả lập (CP-01)', soLuong: '20', donVi: '', lo: '' }, { ten: '', soLuong: '', donVi: '', lo: '' }, { ten: 'Thép D16 giả lập', soLuong: '2', donVi: 'tấn', lo: 'L1' }] };
    const next = applyTicketSuggestion(content, { soVe: 2, vatTu: [SUGGESTION.vatTu[0], { ten: 'Cấp phối đá giả lập (CP-02)', soLuong: '10.0000', donVi: 'tấn', lo: 'Vé 000009' }] });
    expect(next.vatTu).toEqual([
      { ten: 'Bê tông mác giả lập (CP-01)', soLuong: '22.5000', donVi: 'm3', lo: 'Vé 000001, 000002, 000003' },
      { ten: 'Thép D16 giả lập', soLuong: '2', donVi: 'tấn', lo: 'L1' },
      { ten: 'Cấp phối đá giả lập (CP-02)', soLuong: '10.0000', donVi: 'tấn', lo: 'Vé 000009' },
    ]);
    expect(content.vatTu[0].soLuong).toBe('20');
  });

  it('bấm "Lấy từ vé giao" gọi đúng ngày của nháp và điền vào phần vật tư; chưa có vé đã nhận thì báo, không đổi form', async () => {
    let empty = false;
    const s = mockServer({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky/tu-ve-giao': () => ({ body: empty ? { soVe: 0, vatTu: [] } : SUGGESTION }) });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-ve-giao-01" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-11-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ vé giao' }));
    expect(await screen.findByText(/Đã điền từ 3 vé giao đã nhận: 1 dòng vật tư/)).toBeInTheDocument();
    expect(s.calls.some((c) => c.url === '/api/du-an/p1/nhat-ky/tu-ve-giao?ngay=2026-11-10')).toBe(true);
    const row = screen.getByRole('group', { name: 'Vật tư 1' });
    expect(within(row).getByLabelText('Tên vật tư')).toHaveValue('Bê tông mác giả lập (CP-01)');
    expect(within(row).getByLabelText('Số lượng')).toHaveValue('22.5000');
    expect(within(row).getByLabelText('Lô')).toHaveValue('Vé 000001, 000002, 000003');
    fireEvent.change(within(row).getByLabelText('Số lượng'), { target: { value: '22' } });

    empty = true;
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ vé giao' }));
    expect(await screen.findByText('Chưa có vé giao nào đã nhận ở dự án trong ngày này.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Vật tư 1' })).getByLabelText('Số lượng')).toHaveValue('22'));
  });
});
