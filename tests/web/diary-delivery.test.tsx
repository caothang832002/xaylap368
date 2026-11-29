// M16-2 (docs/51 mục M16.4): nút "Lấy từ vé giao" ở màn hình lập nhật ký — điền vật tư đưa vào sử dụng từ vé giao trạm trộn đã nhận
// cùng ngày (gợi ý, sửa được). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { applyDeliverySuggestion, emptyContent, emptyMaterial } from '../../app/web/src/diary/model';
import { DiaryQueue, memoryPhotoStore, type KeyValueStore } from '../../app/web/src/diary/queue';
import { DiaryEditPage } from '../../app/web/src/pages/DiaryEditPage';
import { mockServer } from './helpers';

const ME = { id: 'u1', hoTen: 'Kỹ thuật giả lập', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'NHAT_KY_LAP', 'TRAM_TRON_NHAN'] }], quyenCapRieng: [] };
const LISTS = {
  '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập' },
  '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01' }],
  '/api/du-an/p1/hang-muc': [],
  '/api/doi-tac': [],
  '/api/du-an/p1/nhat-ky/mau': { truongBatBuoc: [], trangThaiDoiChieu: 'CHUA-DOI-CHIEU', cacTruong: [] },
};
const SUGGESTION = { ngay: '2026-11-20', soVe: 2, vatTu: [{ ten: 'Bê tông C30 giả lập (C30)', khoiLuong: '3.2500', donVi: 'm3', soLo: 'Vé 000001, 000002' }] };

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

describe('M16-2: lấy vật tư nhật ký từ vé giao', () => {
  it('hàm thuần: dòng cùng tên cập nhật số lượng và lô, dòng trống bỏ đi, dòng tự ghi giữ nguyên, tên mới thêm cuối', () => {
    const content = { ...emptyContent(), vatTu: [{ ten: 'Bê tông C30 giả lập (C30)', soLuong: '1', donVi: '', lo: '' }, emptyMaterial(), { ten: 'Thép D16 giả lập', soLuong: '2', donVi: 'tấn', lo: 'L1' }] };
    const next = applyDeliverySuggestion(content, { ...SUGGESTION, vatTu: [...SUGGESTION.vatTu, { ten: 'Cấp phối đá giả lập (CP)', khoiLuong: '12.0000', donVi: 'tấn', soLo: null }] });
    expect(next.vatTu).toEqual([
      { ten: 'Bê tông C30 giả lập (C30)', soLuong: '3,25', donVi: 'm3', lo: 'Vé 000001, 000002' },
      { ten: 'Thép D16 giả lập', soLuong: '2', donVi: 'tấn', lo: 'L1' },
      { ten: 'Cấp phối đá giả lập (CP)', soLuong: '12', donVi: 'tấn', lo: '' },
    ]);
    expect(content.vatTu[0].soLuong).toBe('1'); // không sửa nội dung cũ
  });

  it('bấm "Lấy từ vé giao" gọi đúng ngày của nháp và điền vào form; chưa có vé đã nhận thì báo, không đổi form', async () => {
    let empty = false;
    const s = mockServer({ '/api/toi': ME, ...LISTS, '/api/du-an/p1/nhat-ky/lay-tu-ve-giao': () => ({ body: empty ? { ngay: '2026-11-20', soVe: 0, vatTu: [] } : SUGGESTION }) });
    render(<DiaryEditPage projectId="p1" syncKey="khoa-ve-giao-01" queue={new DiaryQueue(memoryStore(), memoryPhotoStore())} />);
    await screen.findByRole('option', { name: 'HĐ-GL-01' });
    fireEvent.change(screen.getByLabelText('Ngày'), { target: { value: '2026-11-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ vé giao' }));
    expect(await screen.findByText(/Đã điền từ 2 vé giao đã nhận: 1 dòng vật tư/)).toBeInTheDocument();
    expect(s.calls.some((c) => c.url === '/api/du-an/p1/nhat-ky/lay-tu-ve-giao?ngay=2026-11-20')).toBe(true);
    const row = screen.getByRole('group', { name: 'Vật tư 1' });
    expect(within(row).getByLabelText('Tên vật tư')).toHaveValue('Bê tông C30 giả lập (C30)');
    expect(within(row).getByLabelText('Số lượng')).toHaveValue('3,25');
    expect(within(row).getByLabelText('Lô')).toHaveValue('Vé 000001, 000002');
    fireEvent.change(within(row).getByLabelText('Số lượng'), { target: { value: '3' } });

    empty = true;
    fireEvent.click(screen.getByRole('button', { name: 'Lấy từ vé giao' }));
    expect(await screen.findByText('Chưa có vé giao trạm trộn nào được xác nhận nhận trong ngày này.')).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Vật tư 1' })).getByLabelText('Số lượng')).toHaveValue('3'));
  });
});
