// M32-16d (docs/66 mục 7; docs/67 mục 4.5): màn hình nhập số liệu đầu kỳ nhiều dự án từ tệp Excel — đọc thử, bảng Sẽ ghi / Bỏ qua / Lỗi,
// nút ghi chỉ bật khi không còn lỗi, cấu hình vị trí cột cho kế toán trưởng. Máy chủ đã có kiểm thử ở
// tests/server/opening-balance-import-m32-16c.test.ts. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { OpeningImportPage } from '../../app/web/src/pages/OpeningImportPage';
import { ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import {
  canCommitImport, configDraftOf, configPayload, importCounts, previewRows, UNMATCHED_REASON, type ImportConfig, type ImportResult,
} from '../../app/web/src/projects/opening-import-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const CONFIG: ImportConfig = {
  trangTinh: null, dongBatDau: 1, doiChieu: 'CHUA-DOI-CHIEU',
  cot: { maCongTrinh: 'C', slDenHetNamTruoc: 'H', slLuyKeNam: 'I', dtDenHetNamTruoc: 'K', dtLuyKeNam: 'L', duUngDauKy: 'N', hoanUngTrongKy: 'O', tamUngConLai: 'P', noPhieuGia: 'S', ghiChu: 'U' },
};
const CONFIG_VIEW = { ...CONFIG, macDinh: CONFIG };

const row = (dong: number, ma: string, trangThai: 'GHI' | 'BO_QUA' | 'LOI', lyDo: string[] = []) => ({
  dong, ma, duAnId: `p-${ma}`, tenDuAn: `Công trình giả lập ${ma}`, soLieu: { dtDenHetNamTruoc: '280000000', noPhieuGia: '70000000' }, trangThai, lyDo,
});
const OK: ImportResult = {
  trangTinh: 'DS du an', ngayChot: '2026-03-31', doiChieuMau: 'CHUA-DOI-CHIEU',
  dong: [row(6, 'G-GL01', 'GHI'), row(5, 'G-GL02', 'BO_QUA', ['Số liệu đầu kỳ đã duyệt và đã khóa — bỏ qua.'])],
  khongKhop: [{ dong: 7, ma: 'X-999' }], soDongGhi: 1, soDongBoQua: 2, loi: [], daGhi: false,
};
const BAD: ImportResult = {
  ...OK, dong: [row(6, 'G-GL01', 'GHI'), row(8, 'G-GL03', 'LOI', ['Nợ trên phiếu giá vượt doanh thu.'])],
  khongKhop: [], soDongGhi: 1, soDongBoQua: 0, loi: ['Còn dòng lỗi: sửa tệp rồi đọc thử lại, chưa ghi dòng nào.'],
};
const me = (role: 'KE_TOAN' | 'KE_TOAN_TRUONG' | 'XEM') => ({
  id: `u-${role}`,
  vaiTro: [{ vaiTro: role, duAnId: null, quyen: role === 'KE_TOAN_TRUONG' ? ['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET'] : role === 'KE_TOAN' ? ['SO_DAU_KY_NHAP'] : ['DONG_TIEN_XEM'] }],
});

function pickFile() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(['gia-lap'], 'danh-sach-du-an.xlsx')] } });
  fireEvent.change(screen.getByLabelText(/Ngày chốt số liệu/), { target: { value: '2026-03-31' } });
}

describe('M32-16d: hàm thuần', () => {
  it('đường dẫn so-dau-ky/nhap-excel mở màn hình nhập tệp', () => {
    expect(parseRoute('#/so-dau-ky/nhap-excel')).toEqual({ page: 'so-dau-ky-nhap-excel' });
  });

  it('bảng đọc thử gộp dòng mã không khớp (bỏ qua), xếp theo dòng tệp; nút ghi chỉ bật khi không còn lỗi và có dòng ghi', () => {
    const rows = previewRows(OK);
    expect(rows.map((r) => [r.dong, r.trangThai])).toEqual([[5, 'BO_QUA'], [6, 'GHI'], [7, 'BO_QUA']]);
    expect(rows[2]).toMatchObject({ ma: 'X-999', duAnId: null, lyDo: [UNMATCHED_REASON] });
    expect(importCounts(OK)).toEqual({ GHI: 1, BO_QUA: 2, LOI: 0 });
    expect(canCommitImport(OK)).toBe(true);
    expect(canCommitImport(BAD)).toBe(false);
    expect(canCommitImport({ ...OK, daGhi: true })).toBe(false);
    expect(canCommitImport({ ...OK, soDongGhi: 0 })).toBe(false);
    expect(canCommitImport(null)).toBe(false);
  });

  it('cấu hình cột: chữ cột viết hoa, ô trống = không có cột; kiểm thiếu mã công trình, trùng cột, sai chữ cột, dòng bắt đầu', () => {
    const d = configDraftOf(CONFIG);
    expect(configPayload({ ...d, cot: { ...d.cot, ghiChu: '', noPhieuGia: ' t ' }, daDoiChieu: true })).toMatchObject({
      trangTinh: null, dongBatDau: 1, doiChieu: 'DA-DOI-CHIEU', cot: { ghiChu: null, noPhieuGia: 'T', maCongTrinh: 'C' },
    });
    expect(() => configPayload({ ...d, cot: { ...d.cot, maCongTrinh: '' } })).toThrow('Phải có cột mã công trình');
    expect(() => configPayload({ ...d, cot: { ...d.cot, noPhieuGia: 'h' } })).toThrow(/Cột H đang dùng/);
    expect(() => configPayload({ ...d, cot: { ...d.cot, ghiChu: 'U1' } })).toThrow(/không phải chữ cột/);
    expect(() => configPayload({ ...d, dongBatDau: '0' })).toThrow(/Dòng bắt đầu/);
  });
});

describe('M32-16d: màn hình', () => {
  it('danh sách dự án có nút "Nhập số đầu kỳ từ Excel" cho người có SO_DAU_KY_NHAP, người chỉ xem dòng tiền không thấy', async () => {
    mockServer({ '/api/du-an': [], '/api/toi': me('KE_TOAN'), '/api/duyet/hop-thu*': [] });
    const { unmount } = render(<ProjectsPage />);
    expect(await screen.findByRole('link', { name: /Nhập số đầu kỳ từ Excel/ })).toBeTruthy();
    unmount();
    vi.unstubAllGlobals();
    mockServer({ '/api/du-an': [], '/api/toi': me('XEM'), '/api/duyet/hop-thu*': [] });
    render(<ProjectsPage />);
    await screen.findByText('Dự án');
    await waitFor(() => expect(screen.queryByRole('link', { name: /Nhập số đầu kỳ từ Excel/ })).toBeNull());
  });

  it('kế toán đọc thử: bảng Sẽ ghi / Bỏ qua / Lỗi; còn lỗi thì nút ghi bị tắt và không gửi lệnh ghi', async () => {
    const { calls } = mockServer({ '/api/toi': me('KE_TOAN'), '/api/cau-hinh/so-dau-ky-excel': CONFIG_VIEW, 'POST /api/so-dau-ky/nhap-excel': BAD });
    render(<OpeningImportPage />);
    await screen.findByText('Nhập tệp');
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: /Đọc thử/ }));
    expect(await screen.findByText(/1 dòng sẽ ghi, 0 dòng bỏ qua, 1 dòng lỗi/)).toBeTruthy();
    expect(screen.getByText('Nợ trên phiếu giá vượt doanh thu.')).toBeTruthy();
    expect(screen.getByText(/Còn dòng lỗi/)).toBeTruthy();
    const commit = screen.getByRole('button', { name: /Ghi 1 dòng thành bản nháp/ }) as HTMLButtonElement;
    expect(commit.disabled).toBe(true);
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/so-dau-ky/nhap-excel');
    const body = post.body as FormData;
    expect(body.get('ngayChot')).toBe('2026-03-31');
    expect((body.get('tep') as File).name).toBe('danh-sach-du-an.xlsx');
    // Kế toán không sửa được cấu hình cột.
    expect((screen.getByLabelText(/^Mã công trình/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /Lưu cấu hình cột/ })).toBeNull();
  });

  it('không lỗi: bấm ghi gửi ?ghi=1 rồi báo đã ghi bản nháp chờ duyệt, mã công trình mở trang số đầu kỳ của dự án', async () => {
    const { calls } = mockServer({
      '/api/toi': me('KE_TOAN'),
      '/api/cau-hinh/so-dau-ky-excel': CONFIG_VIEW,
      'POST /api/so-dau-ky/nhap-excel': (_init: RequestInit | undefined, url: string) => ({ body: url.includes('ghi=1') ? { ...OK, daGhi: true } : OK }),
    });
    render(<OpeningImportPage />);
    await screen.findByText('Nhập tệp');
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: /Đọc thử/ }));
    expect(await screen.findByText(UNMATCHED_REASON)).toBeTruthy();
    expect(screen.getByText(/chưa đối chiếu với tệp mẫu thật của 368/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Ghi 1 dòng thành bản nháp/ }));
    expect(await screen.findByText(/Đã ghi 1 dự án thành bản nháp/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(['/api/so-dau-ky/nhap-excel', '/api/so-dau-ky/nhap-excel?ghi=1']);
    expect(screen.getByRole('link', { name: 'G-GL01' }).getAttribute('href')).toBe('#/du-an/p-G-GL01/so-dau-ky');
    expect(screen.queryByRole('button', { name: /Ghi 1 dòng/ })).toBeNull();
  });

  it('đổi ngày chốt sau khi đọc thử thì phải đọc thử lại (ẩn nút ghi)', async () => {
    mockServer({ '/api/toi': me('KE_TOAN'), '/api/cau-hinh/so-dau-ky-excel': CONFIG_VIEW, 'POST /api/so-dau-ky/nhap-excel': OK });
    render(<OpeningImportPage />);
    await screen.findByText('Nhập tệp');
    pickFile();
    fireEvent.click(screen.getByRole('button', { name: /Đọc thử/ }));
    await screen.findByRole('button', { name: /Ghi 1 dòng/ });
    fireEvent.change(screen.getByLabelText(/Ngày chốt số liệu/), { target: { value: '2026-06-30' } });
    expect(screen.queryByRole('button', { name: /Ghi 1 dòng/ })).toBeNull();
  });

  it('kế toán trưởng sửa vị trí cột: gửi PUT đúng chữ cột; trùng cột báo lỗi ngay, không gửi', async () => {
    let saved: unknown = null;
    const { calls } = mockServer({
      '/api/toi': me('KE_TOAN_TRUONG'),
      '/api/cau-hinh/so-dau-ky-excel': CONFIG_VIEW,
      'PUT /api/cau-hinh/so-dau-ky-excel': (init: RequestInit | undefined) => { saved = JSON.parse(String(init?.body)); return { body: saved }; },
    });
    render(<OpeningImportPage />);
    const noCol = await screen.findByLabelText(/^Nợ trên phiếu giá/);
    fireEvent.change(noCol, { target: { value: 'h' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình cột/ }));
    expect(await screen.findByText(/Cột H đang dùng/)).toBeTruthy();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(noCol, { target: { value: 't' } });
    fireEvent.change(screen.getByLabelText(/^Ghi chú/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình cột/ }));
    await waitFor(() => expect(saved).not.toBeNull());
    expect(saved).toMatchObject({ doiChieu: 'CHUA-DOI-CHIEU', cot: { noPhieuGia: 'T', ghiChu: null, maCongTrinh: 'C' } });
  });

  it('người chỉ xem dòng tiền: báo không có quyền, không tải cấu hình cột', async () => {
    const { calls } = mockServer({ '/api/toi': me('XEM') });
    render(<OpeningImportPage />);
    expect(await screen.findByText('Bạn không có quyền nhập số liệu đầu kỳ.')).toBeTruthy();
    expect(screen.queryByText('Nhập tệp')).toBeNull();
    expect(calls.some((c) => c.url.includes('cau-hinh'))).toBe(false);
  });
});
