// M32-16b (docs/66 mục 7; docs/67 mục 4.5): màn hình "Số liệu đầu kỳ" của dự án — nhập, duyệt, mở khóa có lý do, nhật ký.
// Máy chủ đã có kiểm thử quyền, khóa và cách báo cáo cộng số (tests/server/opening-balance-m32-16.test.ts). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { OpeningBalancePage } from '../../app/web/src/pages/OpeningBalancePage';
import { draftFromView, emptyDraft, OPENING_KEYS, openingActions, openingPayload, type OpeningView } from '../../app/web/src/projects/opening-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const P = 'p-1';
const zero = Object.fromEntries(OPENING_KEYS.map((k) => [k, '0'])) as OpeningView['soLieu'];
const VIEW: OpeningView = {
  id: 'o1', projectId: P, ngayChot: '2026-03-31', trangThai: 'DA_DUYET',
  soLieu: { ...zero, dtDenHetNamTruoc: '280000000', noPhieuGia: '70000000' }, nhan: {}, duUngDauNam: '0', ghiChu: null,
  nguoiLap: 'u-kt', nguoiSuaCuoi: 'u-kt', nguoiDuyet: 'u-ktt', duyetLuc: '2026-12-07T03:00:00.000Z',
  nhatKy: [
    { hanhDong: 'LAP', nguoi: 'u-kt', luc: '2026-12-07T02:00:00.000Z', chiTiet: null },
    { hanhDong: 'DUYET', nguoi: 'u-ktt', luc: '2026-12-07T03:00:00.000Z', chiTiet: { trangThai: 'DA_DUYET' } },
  ],
};
const me = (id: string, role: string) => ({ id, vaiTro: [{ vaiTro: role, duAnId: null, quyen: role === 'KE_TOAN_TRUONG' ? ['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET'] : ['SO_DAU_KY_NHAP'] }] });

describe('M32-16b: hàm thuần', () => {
  it('đường dẫn du-an/<mã>/so-dau-ky mở màn hình số đầu kỳ (nguồn ô báo cáo trỏ tới)', () => {
    expect(parseRoute('#/du-an/p-1/so-dau-ky')).toEqual({ page: 'so-dau-ky-du-an', id: 'p-1' });
  });

  it('bản nháp → thân lệnh: cần ngày chốt; số có dấu chấm nhóm nghìn; ô trống = 0; kiểm hoàn ứng, nợ phiếu giá như máy chủ', () => {
    const d = emptyDraft();
    expect(() => openingPayload(d)).toThrow('Cần chọn ngày chốt');
    d.ngayChot = '2026-03-31';
    d.values.dtDenHetNamTruoc = '280.000.000';
    d.values.noPhieuGia = '70.000.000';
    const body = openingPayload(d);
    expect(body).toMatchObject({ ngayChot: '2026-03-31', dtDenHetNamTruoc: '280000000', noPhieuGia: '70000000', slLuyKeNam: '0', ghiChu: null });
    expect(() => openingPayload({ ...d, values: { ...d.values, slLuyKeNam: '1,5' } })).toThrow(/số nguyên đồng/);
    expect(() => openingPayload({ ...d, values: { ...d.values, noPhieuGia: '999.000.000' } })).toThrow(/Nợ trên phiếu giá/);
    expect(() => openingPayload({ ...d, values: { ...d.values, tuHoanTruocNam: '5' } })).toThrow(/hoàn đến hết năm trước/);
    expect(draftFromView(VIEW).values).toMatchObject({ dtDenHetNamTruoc: '280.000.000', slLuyKeNam: '' });
  });

  it('nút theo trạng thái và quyền: người lập / người sửa cuối không thấy nút duyệt', () => {
    const draft = { ...VIEW, trangThai: 'NHAP' as const };
    expect(openingActions(null, { nhap: true, duyet: false }, 'u-kt')).toEqual({ sua: true, duyet: false, moKhoa: false, tuDuyet: false });
    expect(openingActions(draft, { nhap: true, duyet: true }, 'u-kt')).toMatchObject({ sua: true, duyet: false, tuDuyet: true });
    expect(openingActions(draft, { nhap: true, duyet: true }, 'u-ktt')).toMatchObject({ duyet: true, moKhoa: false });
    expect(openingActions(VIEW, { nhap: true, duyet: true }, 'u-ktt')).toMatchObject({ sua: false, duyet: false, moKhoa: true });
    expect(openingActions(VIEW, { nhap: true, duyet: false }, 'u-kt')).toMatchObject({ sua: false, moKhoa: false });
  });
});

describe('M32-16b: màn hình', () => {
  it('dự án chưa có số đầu kỳ: kế toán nhập và lưu → gửi PUT đúng số', async () => {
    let saved: unknown = null;
    const { calls } = mockServer({
      [`/api/du-an/${P}`]: { code: 'G-GL01', name: 'Công trình giả lập' },
      '/api/toi': me('u-kt', 'KE_TOAN'),
      [`/api/du-an/${P}/so-dau-ky`]: () => ({ body: saved }),
      [`PUT /api/du-an/${P}/so-dau-ky`]: (init: RequestInit | undefined) => { saved = { ...VIEW, trangThai: 'NHAP', ...JSON.parse(String(init?.body)), soLieu: zero, nhatKy: [] }; return { body: saved }; },
    });
    render(<OpeningBalancePage projectId={P} />);
    expect(await screen.findByText(/Dự án chưa có số liệu đầu kỳ/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Ngày chốt số liệu/), { target: { value: '2026-03-31' } });
    fireEvent.change(screen.getByLabelText('Doanh thu nghiệm thu lũy kế hết năm trước (có VAT) (đồng)'), { target: { value: '280.000.000' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu số liệu đầu kỳ/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(JSON.parse(String(put.body))).toMatchObject({ ngayChot: '2026-03-31', dtDenHetNamTruoc: '280000000', noPhieuGia: '0' });
    expect(screen.queryByRole('button', { name: /Duyệt và khóa/ })).toBeNull();
  });

  it('đã duyệt: ô nhập bị khóa, kế toán trưởng mở khóa phải ghi lý do; nhật ký hiện lập, duyệt', async () => {
    const { calls } = mockServer({
      [`/api/du-an/${P}`]: { code: 'G-GL01', name: 'Công trình giả lập' },
      '/api/toi': me('u-ktt', 'KE_TOAN_TRUONG'),
      [`/api/du-an/${P}/so-dau-ky`]: VIEW,
      [`POST /api/du-an/${P}/so-dau-ky/mo-khoa`]: { ...VIEW, trangThai: 'NHAP' },
    });
    render(<OpeningBalancePage projectId={P} />);
    expect(await screen.findByText('Đã duyệt, đã khóa')).toBeTruthy();
    expect((screen.getByLabelText(/Ngày chốt số liệu/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Lưu số liệu đầu kỳ/ })).toBeNull();
    expect(screen.getByText('Duyệt (khóa)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Mở khóa để sửa/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Mở khóa' }));
    expect(await screen.findByText('Phải ghi lý do mở khóa.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.change(screen.getByLabelText(/Lý do mở khóa/), { target: { value: 'Đối chiếu lại (giả lập)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mở khóa' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/mo-khoa'))).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.method === 'POST')!.body))).toEqual({ lyDo: 'Đối chiếu lại (giả lập)' });
  });

  it('chưa duyệt, kế toán trưởng là người sửa cuối: không có nút duyệt, có lời nhắc cần người khác duyệt', async () => {
    mockServer({
      [`/api/du-an/${P}`]: { code: 'G-GL01', name: 'Công trình giả lập' },
      '/api/toi': me('u-kt', 'KE_TOAN_TRUONG'),
      [`/api/du-an/${P}/so-dau-ky`]: { ...VIEW, trangThai: 'NHAP', nguoiDuyet: null, duyetLuc: null },
    });
    render(<OpeningBalancePage projectId={P} />);
    expect(await screen.findByText(/không tự duyệt được/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Duyệt và khóa/ })).toBeNull();
  });
});
