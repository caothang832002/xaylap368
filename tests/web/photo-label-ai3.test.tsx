// AI-3 (docs/75): nút "Gợi ý loại lỗi" — ẩn khi chưa có bộ phân loại; tối đa 3 nhãn kèm độ tin cậy; chọn thì báo về và ghi thống kê;
// bỏ qua thì không điền gì. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { confidenceText, PhotoLabelSuggest } from '../../app/web/src/ai/PhotoLabelSuggest';
import { mockServer } from './helpers';

const RESULT = {
  goiYId: 'g1',
  nhan: [
    { ma: 'CL_RO_BE_TONG', ten: 'Rỗ bê tông', nhom: 'CHAT_LUONG', doTinCayBp: 8200 },
    { ma: 'CL_NUT_BE_TONG', ten: 'Nứt bê tông', nhom: 'CHAT_LUONG', doTinCayBp: 6400 },
  ],
  ghiChu: 'Gợi ý của máy — hãy xem ảnh rồi chọn hoặc bỏ qua.',
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('AI-3: nút Gợi ý loại lỗi', () => {
  it('độ tin cậy phần vạn hiện thành phần trăm', () => {
    expect(confidenceText(8200)).toBe('82%');
    expect(confidenceText(6449)).toBe('64%');
  });

  it('máy chủ chưa có bộ phân loại: không hiện nút', async () => {
    const { calls } = mockServer({ '/api/du-an/p1/ai/goi-y-loai-loi': { coSan: false, nhaCungCap: null } });
    render(<PhotoLabelSuggest projectId="p1" source={() => ({ nguon: 'ANH_360', anhId: 'a1' })} onPick={() => undefined} />);
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Gợi ý loại lỗi' })).toBeNull();
  });

  it('bấm gợi ý: gửi ảnh 360 và điểm ghim; hiện nhãn kèm nhóm và %; chọn thì báo về, ghi chọn lên máy chủ', async () => {
    const onPick = vi.fn();
    const { calls } = mockServer({
      '/api/du-an/p1/ai/goi-y-loai-loi': { coSan: true },
      'POST /api/du-an/p1/ai/goi-y-loai-loi': () => ({ status: 201, body: RESULT }),
      'POST /api/ai/goi-y-loai-loi/g1/chon': () => ({ status: 201, body: { goiYId: 'g1', daChon: 'CL_RO_BE_TONG' } }),
    });
    render(<PhotoLabelSuggest projectId="p1" source={() => ({ nguon: 'ANH_360', anhId: 'a1', xPhanVan: 2500, yPhanVan: 4000 })} onPick={onPick} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gợi ý loại lỗi' }));
    const pick = await screen.findByRole('button', { name: 'Rỗ bê tông · Chất lượng · 82%' });
    expect(screen.getByRole('button', { name: 'Nứt bê tông · Chất lượng · 64%' })).toBeInTheDocument();
    const sent = calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/ai/goi-y-loai-loi')!;
    expect(JSON.parse(String(sent.body))).toEqual({ nguon: 'ANH_360', anhId: 'a1', xPhanVan: 2500, yPhanVan: 4000 });
    expect(onPick).not.toHaveBeenCalled(); // máy không tự điền
    fireEvent.click(pick);
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ ma: 'CL_RO_BE_TONG', nhom: 'CHAT_LUONG' })));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/ai/goi-y-loai-loi/g1/chon')!.body))).toEqual({ ma: 'CL_RO_BE_TONG' });
    expect(screen.getByText(/Đã chọn: Rỗ bê tông/)).toBeInTheDocument();
  });

  it('bỏ qua: ghi bỏ qua, không điền gì', async () => {
    const onPick = vi.fn();
    const { calls } = mockServer({
      '/api/du-an/p1/ai/goi-y-loai-loi': { coSan: true },
      'POST /api/du-an/p1/ai/goi-y-loai-loi': () => ({ status: 201, body: RESULT }),
      'POST /api/ai/goi-y-loai-loi/g1/chon': () => ({ status: 201, body: { goiYId: 'g1', daChon: null } }),
    });
    render(<PhotoLabelSuggest projectId="p1" source={() => ({ nguon: 'ANH_360', anhId: 'a1' })} onPick={onPick} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gợi ý loại lỗi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua' }));
    await screen.findByText('Đã bỏ qua gợi ý.');
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/ai/goi-y-loai-loi/g1/chon')!.body))).toEqual({ ma: null });
    expect(onPick).not.toHaveBeenCalled();
  });
});
