// SX-9 (docs/73): khối "Tiến độ trên mô hình" và "Bóc khối lượng từ mô hình" trên trang chi tiết mô hình IFC.
// Giao diện không tự tính trạng thái hay khối lượng: chỉ hiện số máy chủ trả. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { BimProgressSection, colorMapOf, type ModelProgress, type ModelTakeoff } from '../../app/web/src/bim/BimProgressSection';
import { mockServer } from './helpers';

const PROGRESS: ModelProgress = {
  id: 'm1',
  ngay: '2026-12-11T00:00:00.000Z',
  ghiChu: 'Màu theo công việc tiến độ đã gắn với cấu kiện (giả lập).',
  chuThich: [
    { trangThai: 'CHUA_GAN', nhan: 'Chưa gắn tiến độ', mau: '#c7ccd3', soPhanTu: 3 },
    { trangThai: 'CHUA_LAM', nhan: 'Chưa làm', mau: '#9aa5b1', soPhanTu: 0 },
    { trangThai: 'DANG_LAM', nhan: 'Đang làm', mau: '#f0b429', soPhanTu: 1 },
    { trangThai: 'DA_XONG', nhan: 'Làm xong, chưa nghiệm thu', mau: '#3b82f6', soPhanTu: 0 },
    { trangThai: 'DA_NGHIEM_THU', nhan: 'Đã nghiệm thu', mau: '#2f9e44', soPhanTu: 1 },
  ],
  phanTu: [
    { expressId: 10, globalId: '0a1b2c3d4e5f6g7h8i9j0k', trangThai: 'DA_NGHIEM_THU', mau: '#2f9e44', congViec: [{ id: 't1', ten: '1 Xây tường đợt 1', tienDo: 'Tiến độ giả lập', trangThai: 'DA_NGHIEM_THU', tyLeThucTePhanVan: 10_000 }] },
    { expressId: 11, globalId: null, trangThai: 'DANG_LAM', mau: '#f0b429', congViec: [{ id: 't2', ten: '2 Xây tường đợt 2', tienDo: 'Tiến độ giả lập', trangThai: 'DANG_LAM', tyLeThucTePhanVan: 5_000 }] },
  ],
};

const TAKEOFF: ModelTakeoff = {
  id: 'm1',
  ngay: '2026-12-11T00:00:00.000Z',
  ghiChu: 'Số bóc từ mô hình chỉ để đối chiếu. Không thay số nghiệm thu, không dùng làm căn cứ thanh toán.',
  cachChia: '…',
  coKhoiLuong: true,
  canhBao: ['Có 1 khối lượng bỏ qua vì đơn vị không phải hệ mét (SI) hoặc giá trị không đọc được.'],
  nhom: [{ loaiIfc: 'IFCWALL', tenKhoiLuong: 'NetVolume', loai: 'THE_TICH', donVi: 'm³', soPhanTu: 2, soPhanTuDaNghiemThu: 1, toanMoHinh: '4.5000', daGanTienDo: '4.5000', daNghiemThu: '2.2500' }],
  theoCongViec: [{
    congViecId: 't1', ten: '1 Xây tường đợt 1', tienDo: 'Tiến độ giả lập', trangThai: 'DA_NGHIEM_THU', soPhanTu: 1,
    khoiLuongMoHinh: [{ tenKhoiLuong: 'NetVolume', loai: 'THE_TICH', donVi: 'm³', soPhanTu: 1, tong: '2.2500' }],
    dongBoq: [{ dongBoqKey: 'l1', maDong: 'AE.22', noiDung: 'Xây tường', donVi: 'm3', keHoach: '10.0000', daNghiemThu: '10.0000' }],
  }],
};

describe('SX-9: tiến độ và bóc khối lượng trên mô hình', () => {
  beforeEach(() => setToken('token-gia-lap'));
  afterEach(() => {
    setToken(null);
    vi.unstubAllGlobals();
  });

  it('bảng màu cho bộ xem chỉ gồm cấu kiện đã gắn', () => {
    expect([...colorMapOf(PROGRESS)]).toEqual([[10, '#2f9e44'], [11, '#f0b429']]);
  });

  it('hiện chú thích, danh sách cấu kiện; bật tô màu gửi bảng màu cho bộ xem; xem tại ngày gửi tham số ngay', async () => {
    const s = mockServer({ '/api/mo-hinh/m1/tien-do': PROGRESS });
    const onColors = vi.fn();
    render(<BimProgressSection modelId="m1" onColors={onColors} />);
    const legend = await screen.findByRole('list', { name: 'Chú thích màu tiến độ' });
    expect(within(legend).getByText(/Đã nghiệm thu: 1 cấu kiện/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Cấu kiện đã gắn tiến độ' });
    expect(within(table).getByText(/1 Xây tường đợt 1 — Tiến độ giả lập \(100%, Đã nghiệm thu\)/)).toBeInTheDocument();
    expect(within(table).getByText(/\(50%, Đang làm\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Tô màu theo tiến độ trên bộ xem 3D'));
    expect(onColors).toHaveBeenLastCalledWith(new Map([[10, '#2f9e44'], [11, '#f0b429']]));
    fireEvent.click(screen.getByLabelText('Tô màu theo tiến độ trên bộ xem 3D'));
    expect(onColors).toHaveBeenLastCalledWith(null);

    fireEvent.change(screen.getByLabelText(/Xem tại ngày/), { target: { value: '2026-11-11' } });
    await screen.findByRole('list', { name: 'Chú thích màu tiến độ' });
    expect(s.calls.some((c) => c.url === '/api/mo-hinh/m1/tien-do?ngay=2026-11-11')).toBe(true);
  });

  it('bấm Bóc khối lượng mới gọi máy chủ, hiện lưu ý chỉ để đối chiếu, nhóm và đối chiếu theo công việc', async () => {
    const s = mockServer({ '/api/mo-hinh/m1/tien-do': PROGRESS, '/api/mo-hinh/m1/boc-khoi-luong': TAKEOFF });
    render(<BimProgressSection modelId="m1" onColors={() => undefined} />);
    await screen.findByRole('list', { name: 'Chú thích màu tiến độ' });
    expect(s.calls.some((c) => c.url.includes('boc-khoi-luong'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Bóc khối lượng' }));
    const groups = await screen.findByRole('table', { name: 'Khối lượng theo loại cấu kiện' });
    expect(screen.getByText(/chỉ để đối chiếu/)).toBeInTheDocument();
    expect(screen.getByText(/1 khối lượng bỏ qua/)).toBeInTheDocument();
    expect(within(groups).getAllByText('4,5')).toHaveLength(2);
    expect(within(groups).getByText('2,25 (1 cấu kiện)')).toBeInTheDocument();
    const tasks = screen.getByRole('table', { name: 'Đối chiếu theo công việc tiến độ' });
    expect(within(tasks).getByText('NetVolume: 2,25 m³')).toBeInTheDocument();
    expect(within(tasks).getByText('AE.22: 10 / 10 m3')).toBeInTheDocument();
  });
});
