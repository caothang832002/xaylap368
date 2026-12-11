// M16-4 (docs/51 mục M16.6): màn hình Trạm trộn (mẻ trộn tô màu sai số), điện thoại công trường xác nhận nhận vé giao, màn hình Chuyến xe
// (ghi chuyến theo thùng xe phải có hệ số đầy, bảng kê tháng xe thuê có cột hóa đơn và chênh). Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { componentTone, plantFormOf, plantFormProblem, plantPayload, qty, qtyInput, receiveProblem, ticketsByVehicle, todayKpis, tripFormProblem, tripPayload, type TripForm } from '../../app/web/src/mixing/model';
import { HaulPage } from '../../app/web/src/pages/HaulPage';
import { MixingPage, SiteTicketsPage } from '../../app/web/src/pages/MixingPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const STATION = { id: 'u1', vaiTro: [{ vaiTro: 'TRAM_TRUONG', duAnId: null, quyen: ['TRAM_TRON_XEM', 'TRAM_TRON_GHI', 'CAP_PHOI_SUA', 'CHUYEN_XE_GHI'] }], quyenCapRieng: [] };
const ENGINEER = { id: 'u2', vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM', 'TRAM_TRON_NHAN', 'CHUYEN_XE_GHI'] }], quyenCapRieng: [] };
const TICKET = {
  id: 't1', tramId: 'pl1', maTram: 'TRAM-GL', so: '000007', maCapPhoi: 'C30', donVi: 'M3', me: [{ meId: 'b1', soMe: 'ME-1', khoiLuong: '6.0000' }], xeMayId: null, bienSoXe: '29C-000.00', tenTaiXe: 'Tài xế giả lập',
  gioDi: '2026-11-20T01:00:00.000Z', ngay: '2026-11-20', gioDen: null, duAnId: 'p1', viTri: 'Trụ T3 giả lập', khoiLuongXuat: '6.0000', khoiLuongNhan: null, khoiLuongLoai: null, tenLyDoLoai: null,
  trangThai: 'DA_XUAT', maMauThiNghiem: null, donGia: null, thanhTien: null, canhBao: [],
};
const bodyOf = (call: { body: unknown }) => JSON.parse(String(call.body));

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M16-4: hàm thuần màn hình trạm trộn, chuyến xe', () => {
  it('số 4 chữ số lẻ hiển thị kiểu Việt Nam; ô nhập dấu phẩy gửi dấu chấm', () => {
    expect(qty('6.0000')).toBe('6');
    expect(qty('1234.2500')).toBe('1.234,25');
    expect(qty(null)).toBe('—');
    expect(qtyInput('3,25')).toBe('3.25');
    expect(qtyInput('1.234,5')).toBe('1234.5');
    expect(qtyInput('  ')).toBeNull();
  });

  it('KPI hôm nay cộng bằng số nguyên (vé hủy không tính); vé gom theo xe; tô màu sai số', () => {
    const k = todayKpis(
      [{ khoiLuong: '6.0000', trangThai: 'CAN_XU_LY' }, { khoiLuong: '0.1000', trangThai: 'BINH_THUONG' }],
      [{ khoiLuongXuat: '3.2000', khoiLuongNhan: '3.1000', trangThai: 'NHAN_THIEU' }, { khoiLuongXuat: '2.0000', khoiLuongNhan: null, trangThai: 'HUY' }],
    );
    expect(k).toEqual({ soMe: 2, sanXuat: '6.1000', daXuat: '3.2000', daNhan: '3.1000', canXuLy: 1 });
    const groups = ticketsByVehicle([{ xeMayId: 'm1', bienSoXe: null }, { xeMayId: null, bienSoXe: '29C' }, { xeMayId: 'm1', bienSoXe: null }], () => 'XB-01');
    expect(groups.map((g) => [g.xe, g.ve.length])).toEqual([['XB-01', 2], ['29C', 1]]);
    expect(componentTone({ saiSoChoPhep: 200, vuot: true })).toBe('loi');
    expect(componentTone({ saiSoChoPhep: 200, vuot: false })).toBe('dat');
    expect(componentTone({ saiSoChoPhep: null, vuot: false })).toBe('nhap');
  });

  it('kiểm form nhận vé và ghi chuyến trước khi gửi (máy chủ vẫn kiểm lại)', () => {
    expect(receiveProblem('6.0000', '5,5', '0,5', '')).toBe('Có khối lượng loại thì chọn lý do.');
    expect(receiveProblem('6.0000', '5,5', '0,6', 'HONG')).toBe('Khối lượng nhận cộng khối lượng loại vượt khối lượng xuất của vé.');
    expect(receiveProblem('6.0000', '5,5', '0,5', 'HONG')).toBeNull();
    const f: TripForm = { xeMayId: 'm1', ngay: '2026-11-20', diemNhanId: 'a', diemDoId: 'b', tenTaiXe: '', cachTinh: 'THUNG_XE', phieuCanId: '', heSoDay: '', ghiChu: '' };
    expect(tripFormProblem(f)).toBe('Chuyến tính theo thùng xe phải nhập hệ số đầy.');
    expect(tripFormProblem({ ...f, cachTinh: 'PHIEU_CAN' })).toBe('Chuyến tính theo phiếu cân phải chọn phiếu cân.');
    expect(tripFormProblem({ ...f, heSoDay: '0,85' })).toBeNull();
    expect(tripPayload({ ...f, heSoDay: '0,85' }, 'cx-khoa-01')).toMatchObject({ maYeuCau: 'cx-khoa-01', cachTinh: 'THUNG_XE', heSoDay: '0.85', tenTaiXe: null });
    expect(tripPayload({ ...f, cachTinh: 'PHIEU_CAN', phieuCanId: 'w1' }, 'k')).not.toHaveProperty('heSoDay');
  });

  it('định tuyến: tram-tron/<thẻ>, chuyen-xe/<thẻ>, du-an/<id>/nhan-ve', () => {
    expect(parseRoute('#/tram-tron/doi-chieu')).toEqual({ page: 'tram-tron', tab: 'doi-chieu' });
    expect(parseRoute('#/tram-tron')).toEqual({ page: 'tram-tron', tab: 'hom-nay' });
    expect(parseRoute('#/chuyen-xe/bang-ke')).toEqual({ page: 'chuyen-xe', tab: 'bang-ke' });
    expect(parseRoute('#/du-an/p1/nhan-ve')).toEqual({ page: 'nhan-ve', id: 'p1' });
  });
});

describe('M16-4: màn hình', () => {
  it('điện thoại công trường: vé đang đến → xác nhận nhận, có loại thì phải chọn lý do, gửi đúng số', async () => {
    const s = mockServer({ '/api/toi': ENGINEER, '/api/du-an/p1/ve-giao': [TICKET], 'POST /api/ve-giao/t1/nhan': { ...TICKET, trangThai: 'DA_NHAN' } });
    render(<SiteTicketsPage projectId="p1" />);
    expect(await screen.findByText('Vé 000007 · TRAM-GL')).toBeInTheDocument();
    expect(s.calls.some((c) => c.url === '/api/du-an/p1/ve-giao?trangThai=DA_XUAT')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận nhận' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Khối lượng nhận'), { target: { value: '5,5' } });
    fireEvent.change(within(dialog).getByLabelText('Khối lượng loại'), { target: { value: '0,5' } });
    expect(within(dialog).getByText('Có khối lượng loại thì chọn lý do.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Xác nhận' })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('Lý do loại'), { target: { value: 'QUA_GIO' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/ve-giao/t1/nhan')).toBe(true));
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ khoiLuongNhan: '5.5', khoiLuongLoai: '0.5', lyDoLoai: 'QUA_GIO', ghiChuLoai: null });
  });

  it('trạm trộn — mẻ trộn: mẻ cần xử lý tô đỏ; chi tiết hiện đặt, thực cân, lệch và "không đánh giá" khi chưa có sai số', async () => {
    mockServer({
      '/api/toi': STATION,
      '/api/tram-tron': [{ id: 'pl1', ma: 'TRAM-GL', ten: 'Trạm giả lập', loaiSanPham: 'BE_TONG_XI_MANG', dangDung: true, soMeCanXuLy: 1 }],
      '/api/tram-tron/pl1/me-tron': [
        {
          id: 'b1', so: 'ME-1', thoiDiemTron: '2026-11-20T00:00:00.000Z', ngay: '2026-11-20', capPhoi: { id: 'd1', ma: 'C30', phienBan: 2, tenSanPham: 'Bê tông C30 giả lập', donVi: 'M3' }, khoiLuong: '6.0000', nguon: 'TEP_TRAM', trangThai: 'CAN_XU_LY', xuLy: null,
          thanhPhan: [
            { vatTuId: 'x', dat: '2100.0000', thucCan: '2163.0000', soLo: 'L1', saiSoChoPhep: 200, lech: 300, vuot: true },
            { vatTuId: 'c', dat: '4.5000', thucCan: '4.6000', soLo: null, saiSoChoPhep: null, lech: null, vuot: false },
          ],
        },
      ],
      '/api/vat-tu': [{ id: 'x', ma: 'XM', ten: 'Xi măng giả lập', donVi: 'kg', nhom: null }, { id: 'c', ma: 'CAT', ten: 'Cát giả lập', donVi: 'm3', nhom: null }],
      '/api/may': [],
      '/api/du-an': [],
    });
    render(<MixingPage tab="me-tron" />);
    fireEvent.click(await screen.findByRole('button', { name: 'ME-1' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('+3%')).toBeInTheDocument();
    expect(within(dialog).getByText('Không đánh giá')).toBeInTheDocument();
    expect(within(dialog).getByText('XM – Xi măng giả lập')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Ghi cách xử lý' })).toBeInTheDocument();
  });

  it('chuyến xe: thùng xe thiếu hệ số đầy thì chưa cho lưu; đủ thì gửi kèm mã yêu cầu', async () => {
    const s = mockServer({
      '/api/toi': ENGINEER,
      '/api/dia-diem-van-chuyen': [
        { id: 'a', ma: 'MO-1', ten: 'Mỏ giả lập', loai: 'MO', duAnId: null, lyTrinh: null, dangDung: true },
        { id: 'b', ma: 'CT-1', ten: 'Công trường giả lập', loai: 'CONG_TRUONG', duAnId: 'p1', lyTrinh: 'Km1', dangDung: true },
      ],
      '/api/may': [{ id: 'm1', ma: 'XTD-1', ten: 'Xe tự đổ giả lập', loaiMay: 'Ô tô tự đổ', bienSo: null, trangThai: 'SAN_SANG' }],
      '/api/chuyen-xe': [],
      'POST /api/chuyen-xe': { id: 'tr1' },
    });
    render(<HaulPage tab="chuyen" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi chuyến' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'XTD-1 – Xe tự đổ giả lập' });
    fireEvent.change(within(dialog).getByLabelText('Xe'), { target: { value: 'm1' } });
    fireEvent.change(within(dialog).getByLabelText('Điểm nhận'), { target: { value: 'a' } });
    fireEvent.change(within(dialog).getByLabelText('Điểm đổ'), { target: { value: 'b' } });
    expect(within(dialog).getByText('Chuyến tính theo thùng xe phải nhập hệ số đầy.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Lưu chuyến' })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText(/Hệ số đầy/), { target: { value: '0,85' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu chuyến' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/chuyen-xe')).toBe(true));
    const sent = bodyOf(s.calls.find((c) => c.method === 'POST' && c.url === '/api/chuyen-xe')!);
    expect(sent).toMatchObject({ xeMayId: 'm1', diemNhanId: 'a', diemDoId: 'b', cachTinh: 'THUNG_XE', heSoDay: '0.85' });
    expect(sent.maYeuCau).toMatch(/^cx-/);
  });

  it('bảng kê tháng xe thuê: chỉ hợp đồng theo chuyến/khối lượng; cột hóa đơn, bảng kê, chênh, giải trình', async () => {
    mockServer({
      '/api/toi': STATION,
      '/api/dia-diem-van-chuyen': [],
      '/api/may': [],
      '/api/thue-may': [
        { id: 'r0', mayId: 'm0', maMay: 'MD-1', tenMay: 'Máy đào giả lập', donViTinh: 'GIO', ngayNhan: '2026-11-01' },
        { id: 'r1', mayId: 'm1', maMay: 'XTD-1', tenMay: 'Xe tự đổ giả lập', donViTinh: 'TAN_KM', ngayNhan: '2026-11-01' },
      ],
      '/api/thue-may/r1/bang-ke': {
        thang: '2026-11', donViTinh: 'TAN_KM', soChuyen: 2, soLuongTinhTien: '275.0000', giaTri: '1375275', duocXemTien: true, dienGiai: ['Bảng kê theo 2 chuyến xe đã xác nhận.'],
        hoaDon: [{ hoaDonId: 'h1', so: '0000123', kyHieu: 'GL/26X', ngay: '2026-11-30', kyThueTu: '2026-11-01', kyThueDen: '2026-11-30', trangThai: 'DA_DUYET', truocThue: '1500300', giaTriBangKe: '1375275', chenh: '125025', giaiTrinh: 'Tính thêm quay đầu (giả lập)' }],
      },
    });
    render(<HaulPage tab="bang-ke" />);
    expect(await screen.findByText(/275 tấn.km/)).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /MD-1/ })).toBeNull();
    const table = screen.getByRole('table', { name: 'Hóa đơn của hợp đồng trong tháng' });
    expect(within(table).getByText('Tính thêm quay đầu (giả lập)')).toBeInTheDocument();
    expect(within(table).getByText('125.025')).toBeInTheDocument();
  });
});

describe('TT-UI-1: lập, sửa trạm trộn trên giao diện', () => {
  const OPTIONS = {
    loaiSanPham: [{ ma: 'BE_TONG_XI_MANG', ten: 'Bê tông xi măng' }],
    kho: [{ id: 'k1', ma: 'KCTY-1', ten: 'Kho nguyên liệu giả lập' }],
    may: [{ id: 'c1', ma: 'CAN-1', ten: 'Cân giả lập' }],
    nguoi: [{ id: 'u1', hoTen: 'Trưởng trạm giả lập' }],
  };
  const PLANT = { id: 'pl1', ma: 'TRAM-GL', ten: 'Trạm giả lập', loaiSanPham: 'BE_TONG_XI_MANG', diaDiem: null, khoId: 'k1', canMayId: null, truongTramId: null, dangDung: true, soMeCanXuLy: 0 };

  it('hàm thuần: thiếu mã, tên, loại, kho thì báo; lập mới gửi mã, sửa không gửi mã mà gửi đang dùng', () => {
    const f = plantFormOf(null);
    expect(plantFormProblem(f, true)).toBe('Phải ghi mã trạm.');
    expect(plantFormProblem({ ...f, ma: 'T1', ten: 'Trạm' }, true)).toBe('Phải chọn loại sản phẩm.');
    expect(plantFormProblem({ ...f, ma: 'T1', ten: 'Trạm', loaiSanPham: 'BE_TONG_XI_MANG' }, true)).toBe('Phải chọn kho nguyên liệu (kho công ty).');
    const ok = { ...f, ma: ' T1 ', ten: ' Trạm ', loaiSanPham: 'BE_TONG_XI_MANG', khoId: 'k1' };
    expect(plantFormProblem(ok, true)).toBeNull();
    expect(plantPayload(ok, true)).toEqual({ ma: 'T1', ten: 'Trạm', loaiSanPham: 'BE_TONG_XI_MANG', diaDiem: null, khoId: 'k1', canMayId: null, truongTramId: null });
    const edit = plantFormOf(PLANT);
    expect(plantFormProblem({ ...edit, ma: '' }, false)).toBeNull();
    expect(plantPayload({ ...edit, dangDung: false }, false)).not.toHaveProperty('ma');
    expect(plantPayload({ ...edit, dangDung: false }, false)).toMatchObject({ dangDung: false, khoId: 'k1' });
  });

  it('chưa có trạm: trưởng trạm bấm "Lập trạm", chọn loại, kho công ty, cân, trưởng trạm rồi lưu', async () => {
    const s = mockServer({ '/api/toi': STATION, '/api/tram-tron': [], '/api/tram-tron/lua-chon': OPTIONS, 'POST /api/tram-tron': { ...PLANT, id: 'pl2' } });
    render(<MixingPage tab="hom-nay" />);
    expect(await screen.findByText('Chưa có trạm trộn')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Lập trạm' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('option', { name: 'KCTY-1 – Kho nguyên liệu giả lập' });
    expect(within(dialog).getByText('Phải ghi mã trạm.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Mã trạm/), { target: { value: 'TRAM-02' } });
    fireEvent.change(within(dialog).getByLabelText(/Tên trạm/), { target: { value: 'Trạm giả lập 2' } });
    fireEvent.change(within(dialog).getByLabelText(/Loại sản phẩm/), { target: { value: 'BE_TONG_XI_MANG' } });
    fireEvent.change(within(dialog).getByLabelText(/Kho nguyên liệu/), { target: { value: 'k1' } });
    fireEvent.change(within(dialog).getByLabelText('Cân'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Trưởng trạm'), { target: { value: 'u1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập trạm' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/tram-tron')).toBe(true));
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ ma: 'TRAM-02', ten: 'Trạm giả lập 2', loaiSanPham: 'BE_TONG_XI_MANG', diaDiem: null, khoId: 'k1', canMayId: 'c1', truongTramId: 'u1' });
  });

  it('sửa trạm: không đổi mã, bỏ "Đang dùng" thì gửi dangDung false; người chỉ xem không thấy nút', async () => {
    const s = mockServer({ '/api/toi': STATION, '/api/tram-tron': [PLANT], '/api/tram-tron/lua-chon': OPTIONS, '/api/tram-tron/pl1/cap-phoi': [], '/api/vat-tu': [], '/api/may': [], '/api/du-an': [], 'PATCH /api/tram-tron/pl1': { ...PLANT, dangDung: false } });
    render(<MixingPage tab="cap-phoi" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa trạm' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Mã trạm: TRAM-GL (không đổi được)')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText('Đang dùng'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PATCH')).toBe(true));
    const sent = bodyOf(s.calls.find((c) => c.method === 'PATCH')!);
    expect(sent).toMatchObject({ ten: 'Trạm giả lập', khoId: 'k1', dangDung: false });
    expect(sent).not.toHaveProperty('ma');
  });

  it('chỉ huy trưởng (chỉ xem trạm theo dự án) không thấy nút lập, sửa trạm', async () => {
    const CHIEF = { id: 'u3', vaiTro: [{ vaiTro: 'CHI_HUY_TRUONG', duAnId: 'p1', quyen: ['TRAM_TRON_XEM'] }], quyenCapRieng: [] };
    mockServer({ '/api/toi': CHIEF, '/api/tram-tron': [] });
    render(<MixingPage tab="hom-nay" />);
    expect(await screen.findByText('Chưa có trạm trộn')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Lập trạm' })).toBeNull());
  });
});
