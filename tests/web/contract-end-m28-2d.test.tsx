// M28-2d (docs/61 mục 4.4; PL-73 CHUA-DOI-CHIEU): ô ngày kết thúc/thanh lý hợp đồng ở thẻ Thông tin chung. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ContractEndForm } from '../../app/web/src/pages/ContractPage';
import { mockServer } from './helpers';

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('M28-2d: ngày kết thúc hợp đồng', () => {
  it('ghi ngày kết thúc gửi đúng đường dẫn, báo số tài liệu tính lại hạn lưu; xóa ngày gửi null', async () => {
    let sent: unknown[] = [];
    mockServer({
      'POST /api/hop-dong/hd1/ket-thuc': (init: RequestInit | undefined) => {
        sent = [...sent, JSON.parse(String(init?.body))];
        return { status: 201, body: { hopDongId: 'hd1', ngayKetThuc: null, daDoi: true, soTaiLieuTinhLai: 3 } };
      },
    });
    const onChange = vi.fn();
    render(<ContractEndForm c={{ id: 'hd1', endedAt: null }} onChange={onChange} />);
    const input = screen.getByLabelText('Ngày kết thúc / thanh lý');
    fireEvent.change(input, { target: { value: '2026-11-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ngày kết thúc' }));
    expect(await screen.findByText('Đã lưu. Tính lại hạn lưu 3 tài liệu hồ sơ.')).toBeTruthy();
    expect(sent[0]).toEqual({ ngayKetThuc: '2026-11-30' });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ ngày kết thúc' }));
    await waitFor(() => expect(sent[1]).toEqual({ ngayKetThuc: null }));
  });
});
