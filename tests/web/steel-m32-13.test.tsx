// M32-13 (docs/67 mục 6.12, 4.7): thép quy đổi ở màn hình — công tắc "Nhập theo mét dài", dòng quy đổi tức thời, đường kính và đơn trọng
// ở danh mục, nhập đơn trọng từ Excel. Màn hình chỉ xem trước; số ghi vào phiếu do máy chủ tính (làm tròn một lần). Không dính tiền.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { OtherVoucherFormCard } from '../../app/web/src/pages/StockForms';
import { SteelCatalog } from '../../app/web/src/stock/SteelCatalog';
import { EMPTY_OTHER_VOUCHER_FORM, steelFieldsPayload, steelPreviewText, steelQuantity, toIssuePayload, toOtherVoucherPayload, type Material } from '../../app/web/src/stock/model';
import { mockServer } from './helpers';

const THEP: Material = { id: 'd10', ma: 'D10', ten: 'Thép D10 giả lập', donVi: 'kg', nhom: 'Thép', duongKinhMm: 10, donTrongKgM: '0.8880' };
const THEP_TAN: Material = { ...THEP, id: 'd12', ma: 'D12', donVi: 'tấn' };
const XIMANG: Material = { id: 'xm', ma: 'XM', ten: 'Xi măng giả lập', donVi: 'tấn', nhom: null };
const WAREHOUSE = { id: 'k1', ma: 'KCT-01', ten: 'Kho giả lập', loai: 'CONG_TRINH', projectId: 'p1', diaDiem: null, dangDung: true };

beforeEach(() => setToken('t'));
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
});

describe('M32-13: quy đổi xem trước (khớp bài M32-12)', () => {
  it('1.234,5 m × 0,888 kg/m = 1.096,236 kg và 1,0962 tấn; làm tròn một lần nửa lên', () => {
    expect(steelQuantity('1234,5', THEP)).toBe('1096.2360');
    expect(steelQuantity('1234.5', THEP_TAN)).toBe('1.0962');
    expect(steelPreviewText('1234,5', THEP)).toBe('= 1.096,236 kg (1,0962 tấn), đơn trọng 0,888 kg/m');
    // 0,0001 m × 0,888 = 0,0000888 kg → làm tròn về 0,0001 theo một lần (không làm tròn từng bước)
    expect(steelQuantity('0.0001', THEP)).toBe('0.0001');
  });
  it('vật tư không có đơn trọng hoặc đơn vị không phải kg/tấn thì không quy đổi; mét không hợp lệ thì nhắc', () => {
    expect(steelQuantity('10', XIMANG)).toBeNull();
    expect(steelQuantity('10', { ...THEP, donVi: 'cây' })).toBeNull();
    expect(steelPreviewText('abc', THEP)).toBe('Nhập số mét dài hợp lệ để xem số quy đổi.');
    expect(steelPreviewText('', THEP)).toBe('');
  });
  it('dòng theo mét gửi soMetDai thay cho soLuong; phiếu điều chỉnh không nhập theo mét', () => {
    const issue = toIssuePayload({ ngay: '2026-12-01', doiTuong: 'TO_DOI', hangMucId: '', toDoi: 'Tổ 1', hopDongThauPhuId: '', lyDo: '', dong: [{ vatTuId: 'd10', soLuong: '', theoMet: true, soMetDai: '1234,5' }, { vatTuId: 'xm', soLuong: '2' }] });
    expect(issue.dong).toEqual([{ vatTuId: 'd10', soMetDai: '1234.5' }, { vatTuId: 'xm', soLuong: '2' }]);
    expect(() => toIssuePayload({ ngay: '2026-12-01', doiTuong: 'TO_DOI', hangMucId: '', toDoi: 'Tổ 1', hopDongThauPhuId: '', lyDo: '', dong: [{ vatTuId: 'd10', soLuong: '', theoMet: true, soMetDai: '' }] })).toThrow(/số mét dài/);
    expect(() => toOtherVoucherPayload({ ...EMPTY_OTHER_VOUCHER_FORM, loai: 'DIEU_CHINH', ngay: '2026-12-01', lyDo: 'x', dong: [{ vatTuId: 'd10', soLuong: '', theoMet: true, soMetDai: '5' }] })).toThrow(/không nhập theo mét dài/);
  });
  it('đường kính, đơn trọng ở danh mục được kiểm trước khi gửi', () => {
    expect(steelFieldsPayload('', '')).toEqual({});
    expect(steelFieldsPayload('16', '1,578')).toEqual({ duongKinhMm: 16, donTrongKgM: '1.578' });
    expect(() => steelFieldsPayload('0', '')).toThrow(/Đường kính/);
    expect(() => steelFieldsPayload('', '101')).toThrow(/Đơn trọng/);
    expect(() => steelFieldsPayload('', '0')).toThrow(/Đơn trọng/);
  });
});

describe('M32-13: màn hình', () => {
  it('phiếu điều chuyển: vật tư có đơn trọng hiện công tắc, bật thì hiện ô mét và dòng quy đổi tức thời; vật tư khác không có công tắc', async () => {
    const server = mockServer({ '/api/vat-tu': [THEP, XIMANG], '/api/kho?projectId=p1': [WAREHOUSE], 'POST /api/kho/k1/phieu': () => ({ status: 201, body: { id: 'dc1' } }) });
    render(<OtherVoucherFormCard projectId="p1" warehouse={WAREHOUSE as never} />);
    fireEvent.click(screen.getByText('Điều chuyển, kiểm kê, điều chỉnh'));
    fireEvent.change(screen.getByLabelText('Loại phiếu'), { target: { value: 'KIEM_KE' } });
    fireEvent.change(screen.getByLabelText('Ngày phiếu'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(screen.getByLabelText('Vật tư trên phiếu 1').querySelectorAll('option')).toHaveLength(3));
    fireEvent.change(screen.getByLabelText('Vật tư trên phiếu 1'), { target: { value: 'xm' } });
    expect(screen.queryByLabelText('Nhập theo mét dài 1')).toBeNull();
    fireEvent.change(screen.getByLabelText('Vật tư trên phiếu 1'), { target: { value: 'd10' } });
    fireEvent.click(screen.getByLabelText('Nhập theo mét dài 1'));
    expect(screen.queryByLabelText(/Số đếm được 1/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Số mét dài 1'), { target: { value: '1234,5' } });
    expect(screen.getByText('= 1.096,236 kg (1,0962 tấn), đơn trọng 0,888 kg/m')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu' }));
    await waitFor(() => expect(window.location.hash).toBe('#/phieu-kho/dc1'));
    const sent = server.calls.find((c) => c.method === 'POST');
    expect(JSON.parse(String(sent?.body)).dong).toEqual([{ vatTuId: 'd10', soMetDai: '1234.5' }]);
  });

  it('danh mục: hiện cột đường kính, đơn trọng, dòng nhắc không có giá trị mặc định; sửa đơn trọng gửi PATCH, để trống thì xóa', async () => {
    const server = mockServer({ '/api/vat-tu': [THEP, XIMANG], 'PATCH /api/vat-tu/d10': () => ({ body: {} }) });
    render(<SteelCatalog />);
    expect(await screen.findByText('Thép D10 giả lập (kg)')).toBeInTheDocument();
    expect(screen.getAllByText(/phần mềm không có giá trị mặc định/).length).toBeGreaterThan(0);
    expect(screen.getByText('0,888')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa D10' }));
    expect((screen.getByLabelText('Đơn trọng của D10') as HTMLInputElement).value).toBe('0.888');
    fireEvent.change(screen.getByLabelText('Đơn trọng của D10'), { target: { value: '0,89' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PATCH')?.body))).toEqual({ duongKinhMm: 10, donTrongKgM: '0.89' });
  });

  it('nhập từ Excel: xem trước chưa ghi; còn lỗi thì không cho ghi; hết lỗi mới ghi', async () => {
    const preview = (loi: string[], daGhi = false) => ({ trangTinh: 'Đơn trọng', soDongDoc: 2, soDongHopLe: loi.length ? 1 : 2, loi, daGhi, soCapNhat: daGhi ? 2 : 0, xemTruoc: [{ dong: 2, ma: 'D10', ten: 'Thép D10 giả lập', donVi: 'kg', duongKinhMm: 10, donTrongKgM: '0.6170', donTrongCu: null }] });
    let mode: 'loi' | 'tot' = 'loi';
    const server = mockServer({
      '/api/vat-tu': [THEP],
      'POST /api/vat-tu/nhap-don-trong/excel': (_i: RequestInit | undefined, url: string) => ({ body: mode === 'loi' ? preview(['Dòng 3: không có vật tư mã "D99" trong danh mục.']) : preview([], url.includes('ghi=1')) }),
    });
    render(<SteelCatalog />);
    await screen.findByText('Thép D10 giả lập (kg)');
    const file = new File(['x'], 'don-trong.xlsx');
    fireEvent.change(screen.getByLabelText('Chọn tệp Excel đơn trọng'), { target: { files: [file] } });
    expect(screen.getByRole('button', { name: 'Ghi đơn trọng' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    expect(await screen.findByText(/không có vật tư mã "D99"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ghi đơn trọng' })).toBeDisabled();
    mode = 'tot';
    fireEvent.click(screen.getByRole('button', { name: 'Xem trước' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ghi đơn trọng' })).toBeEnabled());
    expect(server.calls.filter((c) => c.url.includes('ghi=1'))).toHaveLength(0); // xem trước chưa ghi
    fireEvent.click(screen.getByRole('button', { name: 'Ghi đơn trọng' }));
    expect(await screen.findByText('Đã cập nhật 2 vật tư.')).toBeInTheDocument();
  });
});
