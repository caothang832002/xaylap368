// AI-4 (docs/75 mục AI-4): màn hình cờ đơn giá bất thường trên đơn mua — nhãn cờ vàng, đỏ, câu giải thích, các lần mua đem so (chứng
// từ gốc), người duyệt ghi lý do chấp nhận; cấu hình ngưỡng (quản trị sửa). Giao diện không tự tính cờ. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { PriceAnomalyConfigCard, PriceFlagNote, toPriceAnomalyPayload, type PriceFlag } from '../../app/web/src/stock/PriceFlag';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ADMIN = role('QUAN_TRI', ['NGUOI_DUNG_QUAN_LY'], null);
const SUPPLY = role('PHONG_VAT_TU', ['DON_MUA_XEM']);
const CONFIG = { nguongVangPhanVan: 2000, nguongDoPhanVan: 5000, soLanMuaToiThieu: 3, soThangSoSanh: 12 };
const RED: PriceFlag = {
  muc: 'DO',
  noiDung: 'Cờ đỏ: đơn giá cao hơn 54,54% so với trung vị 3 lần mua trong 12 tháng. Chỉ là cảnh báo, không chặn.',
  soVoiTrungVi: {
    soLanMua: 3, trungVi: '1100000', lechPhanVan: 5454, muc: 'DO',
    chungTu: [
      { donMuaId: 'dm3', soDonMua: 'DM-0003', ngay: '2026-09-10T00:00:00.000Z', donGia: '1100000', projectId: 'p1' },
      { donMuaId: 'dm2', soDonMua: 'DM-0002', ngay: '2026-06-10T00:00:00.000Z', donGia: '1200000', projectId: 'p1' },
      { donMuaId: 'dm1', soDonMua: 'DM-0001', ngay: '2026-02-10T00:00:00.000Z', donGia: '1000000', projectId: 'p1' },
    ],
  },
  soVoiDuToan: null,
  chapNhan: null,
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AI-4: cờ đơn giá trên dòng đơn mua', () => {
  it('không có số liệu thì không hiện gì; cờ đỏ hiện nhãn, câu giải thích và các lần mua đem so có liên kết tới đơn gốc', () => {
    const { container, unmount } = render(<PriceFlagNote orderId="dm9" lineId="dl1" flag={null} canAccept onDone={() => undefined} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    render(<PriceFlagNote orderId="dm9" lineId="dl1" flag={RED} canAccept={false} onDone={() => undefined} />);
    expect(screen.getByText('Cờ đỏ')).toBeInTheDocument();
    expect(screen.getByText(/cao hơn 54,54% so với trung vị 3 lần mua/)).toBeInTheDocument();
    expect(screen.getByText('Các lần mua đem so (3)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DM-0002' })).toHaveAttribute('href', expect.stringContaining('du-an/p1/kho/don-mua/dm2'));
    expect(screen.queryByRole('button', { name: /lý do chấp nhận/ })).toBeNull(); // đơn không chờ duyệt
  });

  it('chưa đủ số lần mua: chỉ hiện câu giải thích, không có nhãn cờ, không có nút chấp nhận', () => {
    render(<PriceFlagNote orderId="dm9" lineId="dl1" flag={{ ...RED, muc: null, noiDung: 'Đơn giá mới có 2 lần mua trong 12 tháng, cần ít nhất 3 lần để so trung vị. Chỉ là cảnh báo, không chặn.', soVoiTrungVi: { ...RED.soVoiTrungVi, trungVi: null, muc: null } }} canAccept onDone={() => undefined} />);
    expect(screen.queryByText('Cờ đỏ')).toBeNull();
    expect(screen.getByText(/cần ít nhất 3 lần/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('người duyệt ghi lý do chấp nhận: gửi đúng đường dẫn và lý do; đã chấp nhận thì hiện lý do và nút sửa', async () => {
    const server = mockServer({ 'POST /api/don-mua/dm9/dong/dl1/chap-nhan-gia': () => ({ status: 201, body: { muc: 'DO' } }) });
    const onDone = vi.fn();
    vi.spyOn(window, 'prompt').mockReturnValueOnce('Đá khan hiếm mùa mưa (giả lập)');
    const { unmount } = render(<PriceFlagNote orderId="dm9" lineId="dl1" flag={RED} canAccept onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi lý do chấp nhận giá' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const call = server.calls.find((c) => c.method === 'POST')!;
    expect(call.url).toBe('/api/don-mua/dm9/dong/dl1/chap-nhan-gia');
    expect(JSON.parse(String(call.body))).toEqual({ lyDo: 'Đá khan hiếm mùa mưa (giả lập)' });
    unmount();
    render(<PriceFlagNote orderId="dm9" lineId="dl1" flag={{ ...RED, chapNhan: { lyDo: 'Đá khan hiếm mùa mưa (giả lập)', mucLucChapNhan: 'DO', nguoiChapNhanId: 'u2', luc: '2026-11-06T03:00:00.000Z' } }} canAccept onDone={() => undefined} />);
    expect(screen.getByText(/Người duyệt đã chấp nhận \(Cờ đỏ, .*\): Đá khan hiếm mùa mưa \(giả lập\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa lý do chấp nhận' })).toBeInTheDocument();
  });
});

describe('AI-4: cấu hình ngưỡng cảnh báo đơn giá', () => {
  it('kiểm dạng nhập: phần trăm sang phần vạn, ngưỡng đỏ không nhỏ hơn vàng, số lần và số tháng là số nguyên dương', () => {
    expect(toPriceAnomalyPayload({ vang: '20', do: '50,5', soLan: '3', soThang: '12' })).toEqual({ nguongVangPhanVan: 2000, nguongDoPhanVan: 5050, soLanMuaToiThieu: 3, soThangSoSanh: 12 });
    expect(() => toPriceAnomalyPayload({ vang: '60', do: '50', soLan: '3', soThang: '12' })).toThrow(/Ngưỡng cờ đỏ phải lớn hơn hoặc bằng/);
    expect(() => toPriceAnomalyPayload({ vang: '20', do: '50', soLan: '0', soThang: '12' })).toThrow(/Số lần mua tối thiểu phải là số nguyên từ 1/);
    expect(() => toPriceAnomalyPayload({ vang: '20', do: '50', soLan: '3', soThang: '121' })).toThrow(/Số tháng so sánh/);
    expect(() => toPriceAnomalyPayload({ vang: '', do: '50', soLan: '3', soThang: '12' })).toThrow(/Cần nhập ngưỡng cờ vàng/);
  });

  it('quản trị thấy và lưu được cấu hình; người khác chỉ xem', async () => {
    const server = mockServer({ '/api/toi': ADMIN, '/api/cau-hinh/canh-bao-don-gia': CONFIG, 'PUT /api/cau-hinh/canh-bao-don-gia': CONFIG });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { unmount } = render(<PriceAnomalyConfigCard />);
    fireEvent.click(screen.getByText('Cấu hình cảnh báo đơn giá bất thường'));
    await screen.findByText(/lệch quá 20% gắn cờ vàng/);
    const vang = await screen.findByLabelText('Ngưỡng cờ vàng (%)');
    fireEvent.change(vang, { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình cảnh báo đơn giá' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body))).toEqual({ ...CONFIG, nguongVangPhanVan: 2500 });
    unmount();
    mockServer({ '/api/toi': SUPPLY, '/api/cau-hinh/canh-bao-don-gia': CONFIG });
    render(<PriceAnomalyConfigCard />);
    fireEvent.click(screen.getByText('Cấu hình cảnh báo đơn giá bất thường'));
    await screen.findByText(/lệch quá 20% gắn cờ vàng/);
    expect(screen.queryByLabelText('Ngưỡng cờ vàng (%)')).toBeNull();
  });
});
