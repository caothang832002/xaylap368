// AI-4c (docs/75 mục AI-4): màn hình cờ đơn giá so với dòng BOQ (hợp đồng giao thầu, dự toán nội bộ) và giá tham khảo ở đề xuất vật tư.
// Giao diện không tự tính cờ; chỉ hiện số liệu máy chủ trả và gửi lý do chấp nhận. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { EstimateFlagNote, ReferencePriceNote, type EstimatePriceFlag } from '../../app/web/src/stock/PriceFlag';
import { mockServer } from './helpers';

const RED: EstimatePriceFlag = {
  muc: 'DO',
  noiDung: 'Cờ đỏ: đơn giá thấp hơn 60,00% so với đơn giá dòng BOQ của hợp đồng nhận thầu. Chỉ là cảnh báo, không chặn.',
  soVoiDuToan: { donGiaDuToan: '2500000', lechPhanVan: -6000, muc: 'DO' },
  dongBoq: { lineKey: 'k1', ma: 'AF.11213', noiDung: 'Bê tông thân trụ C30', hopDongId: 'hd1' },
  chapNhan: null,
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AI-4c: cờ đơn giá so với dòng BOQ', () => {
  it('không có cờ thì không hiện gì; cờ đỏ hiện nhãn, câu giải thích, dòng BOQ đem so có liên kết; không có đường dẫn chấp nhận thì không có nút', () => {
    const { container, unmount } = render(<EstimateFlagNote flag={undefined} acceptUrl="/x" onDone={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    render(<EstimateFlagNote flag={RED} acceptUrl={null} onDone={() => undefined} />);
    expect(screen.getByText('Cờ đỏ')).toBeInTheDocument();
    expect(screen.getByText(/thấp hơn 60,00% so với đơn giá dòng BOQ/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'AF.11213 Bê tông thân trụ C30' })).toHaveAttribute('href', expect.stringContaining('hop-dong/hd1/boq'));
    expect(screen.getByText(/đơn giá 2\.500\.000 đ/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('dòng trong ngưỡng: chỉ câu giải thích, không nhãn, không nút', () => {
    render(<EstimateFlagNote flag={{ ...RED, muc: null, noiDung: 'Đơn giá thấp hơn 16,00% so với đơn giá dòng BOQ đã gắn. Chỉ là cảnh báo, không chặn.' }} acceptUrl="/du-toan-chi-phi/b1/dong/d1/chap-nhan-gia" onDone={() => undefined} />);
    expect(screen.queryByText('Cờ đỏ')).toBeNull();
    expect(screen.getByText(/thấp hơn 16,00%/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('người duyệt ghi lý do: gửi đúng đường dẫn của chứng từ và lý do; đã chấp nhận thì hiện lý do và nút sửa', async () => {
    const server = mockServer({ 'POST /api/du-toan-chi-phi/b1/dong/d1/chap-nhan-gia': () => ({ status: 201, body: { muc: 'DO' } }) });
    const onDone = vi.fn();
    vi.spyOn(window, 'prompt').mockReturnValueOnce('Giá thép tăng (giả lập)');
    const { unmount } = render(<EstimateFlagNote flag={RED} acceptUrl="/du-toan-chi-phi/b1/dong/d1/chap-nhan-gia" onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi lý do chấp nhận giá' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const call = server.calls.find((c) => c.method === 'POST')!;
    expect(call.url).toBe('/api/du-toan-chi-phi/b1/dong/d1/chap-nhan-gia');
    expect(JSON.parse(String(call.body))).toEqual({ lyDo: 'Giá thép tăng (giả lập)' });
    unmount();
    render(<EstimateFlagNote flag={{ ...RED, chapNhan: { lyDo: 'Thầu phụ tự cấp vật liệu (giả lập)', mucLucChapNhan: 'DO', nguoiChapNhanId: 'u2', luc: '2026-11-06T03:00:00.000Z' } }} acceptUrl="/phien-ban/v1/dong/l1/chap-nhan-gia" onDone={() => undefined} />);
    expect(screen.getByText(/Người duyệt đã chấp nhận \(Cờ đỏ, .*\): Thầu phụ tự cấp vật liệu \(giả lập\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa lý do chấp nhận' })).toBeInTheDocument();
  });

  it('bỏ trống lý do thì không gửi', async () => {
    const server = mockServer({});
    vi.spyOn(window, 'prompt').mockReturnValueOnce('   ');
    render(<EstimateFlagNote flag={RED} acceptUrl="/phien-ban/v1/dong/l1/chap-nhan-gia" onDone={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi lý do chấp nhận giá' }));
    expect(await screen.findByText(/Cần ghi lý do chấp nhận/)).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('AI-4c: giá tham khảo ở đề xuất vật tư', () => {
  it('không có số liệu thì không hiện; đủ số lần mua hiện trung vị và các lần mua có liên kết tới đơn gốc; chưa đủ thì chỉ hiện câu báo', () => {
    const { container, unmount } = render(<ReferencePriceNote price={null} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const { unmount: u2 } = render(
      <ReferencePriceNote
        price={{
          soLanMua: 3, trungVi: '16000', noiDung: 'Giá tham khảo: trung vị 3 lần mua trong 12 tháng. Chỉ để tham khảo khi đặt mua.',
          chungTu: [
            { donMuaId: 'dm3', soDonMua: 'DM-0003', ngay: '2026-08-01T00:00:00.000Z', donGia: '18000', projectId: 'p2' },
            { donMuaId: 'dm2', soDonMua: 'DM-0002', ngay: '2026-07-01T00:00:00.000Z', donGia: '16000', projectId: 'p1' },
            { donMuaId: 'dm1', soDonMua: 'DM-0001', ngay: '2026-06-01T00:00:00.000Z', donGia: '15000', projectId: 'p1' },
          ],
        }}
      />,
    );
    expect(screen.getByText('Giá tham khảo 16.000 đ.')).toBeInTheDocument();
    expect(screen.getByText('Các lần mua (3)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DM-0003' })).toHaveAttribute('href', expect.stringContaining('du-an/p2/kho/don-mua/dm3'));
    u2();
    render(<ReferencePriceNote price={{ soLanMua: 2, trungVi: null, noiDung: 'Mới có 2 lần mua trong 12 tháng, cần ít nhất 3 lần để tính giá tham khảo.', chungTu: [] }} />);
    expect(screen.queryByText(/^Giá tham khảo \d/)).toBeNull();
    expect(screen.getByText(/cần ít nhất 3 lần/)).toBeInTheDocument();
  });
});
