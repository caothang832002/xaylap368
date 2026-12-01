// M12-7c (docs/48 mục 3.2, 5, 6.5): thẻ "Chi phí, lịch" của Quản trị — khoản mục chi phí, cấu hình chi phí (nguồn → khoản mục, nhóm vật
// tư → khoản mục, ngưỡng), lịch làm việc (ngày làm việc, ngày nghỉ, ngưỡng chậm). Cấu hình riêng của 368 là dữ liệu cấu hình, không viết
// cứng. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleAdminTabs } from '../../app/web/src/admin/model';
import { bpToPercentText, holidaysText, parseHolidays, percentTextToBp, toCostConfigForm, toCostConfigPayload, type CostConfig } from '../../app/web/src/cost/config';
import { AdminPage } from '../../app/web/src/pages/AdminPage';
import { mockServer } from './helpers';

const ADMIN = { id: 'u-qt', hoTen: 'Quản trị giả lập', vaiTro: [{ vaiTro: 'QUAN_TRI', duAnId: null, quyen: ['CHI_PHI_CAU_HINH'] }], quyenCapRieng: [] };
const CODES = [
  { id: 'k-vl', ma: 'VL', ten: 'Vật liệu', chaId: null, cap: 1, thuTu: 1, dangDung: true },
  { id: 'k-vl1', ma: 'VL.THEP', ten: 'Thép (giả lập)', chaId: 'k-vl', cap: 2, thuTu: 1, dangDung: true },
  { id: 'k-tp', ma: 'TP', ten: 'Thầu phụ', chaId: null, cap: 1, thuTu: 2, dangDung: true },
  { id: 'k-k', ma: 'K', ten: 'Khác', chaId: null, cap: 1, thuTu: 3, dangDung: false },
];
const CONFIG: CostConfig = { khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL', CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' }, khoanMucXuatChoMay: 'MTC', khoanMucTheoNhomVatTu: { 'Thép': 'VL.THEP' }, nguongSapVuotPhanVan: 9000, nguongVuotPhanVan: 10_000, giaKhoXuat: 'GIA_XUAT_SO_KHO' };
const SCHEDULE = { ngayLamViec: [1, 2, 3, 4, 5, 6], ngayNghi: ['2026-09-02'], nguongChamVangDiem: 10, nguongChamDoDiem: 20 };
const server = (extra: Record<string, unknown> = {}) => mockServer({ '/api/toi': ADMIN, '/api/khoan-muc-chi-phi': CODES, '/api/cau-hinh-chi-phi': CONFIG, '/api/cau-hinh-tien-do': SCHEDULE, ...extra });
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M12-7c: hàm thuần cấu hình chi phí và lịch', () => {
  it('ngưỡng % ↔ phần vạn; cấu hình gửi đi đúng dạng; lỗi bằng tiếng Việt', () => {
    expect([bpToPercentText(9000), bpToPercentText(9250), bpToPercentText(10_005)]).toEqual(['90', '92,5', '100,05']);
    expect([percentTextToBp('90'), percentTextToBp('92,5'), percentTextToBp('0'), percentTextToBp('9,123'), percentTextToBp('x')]).toEqual([9000, 9250, null, null, null]);
    const form = toCostConfigForm(CONFIG);
    expect(form.nhom).toEqual([{ nhom: 'Thép', ma: 'VL.THEP' }]);
    expect(toCostConfigPayload({ ...form, nhom: [...form.nhom, { nhom: ' ', ma: '' }] }).payload).toEqual(CONFIG);
    expect(toCostConfigPayload({ ...form, sapVuot: '95', vuot: '90' }).errors).toEqual(['Ngưỡng "vượt" không được thấp hơn ngưỡng "sắp vượt".']);
    expect(toCostConfigPayload({ ...form, nguon: { ...form.nguon, THAU_PHU: '' }, nhom: [{ nhom: 'Thép', ma: 'VL' }, { nhom: 'Thép', ma: 'TP' }, { nhom: 'Cát', ma: '' }] }).errors).toEqual([
      'Chưa chọn khoản mục cho nguồn Thầu phụ (kỳ đã chốt).', 'Nhóm vật tư "Thép" ghi hai lần.', 'Ánh xạ nhóm vật tư dòng 3: chưa chọn khoản mục.',
    ]);
  });

  it('M13-9: cấu hình lưu trước khi có nguồn chấm công, ca máy thì form điền mặc định NC, MTC và khoản mục xuất cho máy MTC', () => {
    const old = { khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL' }, khoanMucTheoNhomVatTu: {}, nguongSapVuotPhanVan: 9000, nguongVuotPhanVan: 10_000, giaKhoXuat: 'GIA_XUAT_SO_KHO' } as unknown as CostConfig;
    const form = toCostConfigForm(old);
    expect(form.nguon).toEqual({ KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'VL', CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' }); // M19-6: thêm nguồn BANG_LUONG (mặc định CPC)
    expect(form.xuatChoMay).toBe('MTC');
    expect(toCostConfigPayload({ ...form, xuatChoMay: '' }).errors).toEqual(['Chưa chọn khoản mục cho phiếu xuất kho cho máy thi công.']);
  });

  it('ngày nghỉ nhập dd/mm/yyyy hoặc yyyy-mm-dd, bỏ trùng, xếp tăng; ngày không có thật là lỗi', () => {
    expect(parseHolidays('30/4/2026\n2026-01-01\n01/01/2026\n\n')).toEqual({ days: ['2026-01-01', '2026-04-30'], errors: [] });
    expect(parseHolidays('31/02/2026, abc').errors).toEqual(['"31/02/2026" không phải ngày hợp lệ.', '"abc" không phải ngày hợp lệ.']);
    expect(holidaysText(['2026-09-02', '2026-04-30'])).toBe('02/09/2026\n30/04/2026');
  });

  it('thẻ Chi phí, lịch chỉ hiện với người có CHI_PHI_CAU_HINH toàn công ty', () => {
    expect(visibleAdminTabs(ADMIN)).toEqual(['chi-phi']);
    expect(visibleAdminTabs({ vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['CHI_PHI_CAU_HINH'] }] })).toEqual([]);
  });
});

describe('M12-7c: màn hình cấu hình chi phí và lịch làm việc', () => {
  it('khoản mục: thêm (mã, tên, cha), sửa không đổi được mã, ngừng dùng, dùng lại', async () => {
    const s = server({ 'POST /api/khoan-muc-chi-phi': CODES, 'PUT /api/khoan-muc-chi-phi/k-tp': CODES, 'PUT /api/khoan-muc-chi-phi/k-k': CODES });
    render(<AdminPage tab="chi-phi" />);
    const table = await screen.findByRole('table', { name: 'Khoản mục chi phí' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[1]).getByText('· VL.THEP')).toBeTruthy();
    expect(within(rows[3]).getByText('Ngừng dùng', { selector: '.ui-nhan, .ui-nhan *, span' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Thêm khoản mục/ }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Mã khoản mục/), { target: { value: 'vl.cat' } });
    fireEvent.change(within(dialog).getByLabelText(/Tên khoản mục/), { target: { value: 'Cát (giả lập)' } });
    fireEvent.change(within(dialog).getByLabelText(/Thuộc khoản mục/), { target: { value: 'k-vl' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'POST')!.body)).toEqual({ ma: 'vl.cat', ten: 'Cát (giả lập)', chaId: 'k-vl' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const fresh = within(await screen.findByRole('table', { name: 'Khoản mục chi phí' })).getAllByRole('row').slice(1);
    fireEvent.click(within(fresh[2]).getByRole('button', { name: 'Sửa' }));
    dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/Mã khoản mục/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Tên khoản mục/), { target: { value: 'Thầu phụ thi công' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/k-tp'))).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'PUT')!.body)).toEqual({ ten: 'Thầu phụ thi công', chaId: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const again = within(await screen.findByRole('table', { name: 'Khoản mục chi phí' })).getAllByRole('row').slice(1);
    fireEvent.click(within(again[3]).getByRole('button', { name: 'Dùng lại' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT' && c.url.endsWith('/k-k'))).toBe(true));
    expect(jsonOf(s.calls.filter((c) => c.method === 'PUT').at(-1)!.body)).toEqual({ dangDung: true });
  });

  it('xóa khoản mục hỏi lại; máy chủ từ chối (đã dùng) thì báo lỗi tiếng Việt', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    server({ 'DELETE /api/khoan-muc-chi-phi/k-tp': () => ({ status: 409, body: { message: 'Khoản mục đã dùng ở dự toán hoặc sổ chi phí nên không xóa được; hãy chuyển sang ngừng dùng.' } }) });
    render(<AdminPage tab="chi-phi" />);
    const rows = within(await screen.findByRole('table', { name: 'Khoản mục chi phí' })).getAllByRole('row').slice(1);
    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Xóa' }));
    expect(await screen.findByText(/đã dùng ở dự toán hoặc sổ chi phí/)).toBeTruthy();
    expect(window.confirm).toHaveBeenCalled();
  });

  it('cấu hình chi phí: đổi khoản mục nguồn, thêm nhóm vật tư, đổi ngưỡng rồi lưu; ngưỡng sai không gửi', async () => {
    const s = server({ 'PUT /api/cau-hinh-chi-phi': CONFIG });
    render(<AdminPage tab="chi-phi" />);
    const select = await screen.findByLabelText('Nguồn Hóa đơn hàng giao thẳng');
    expect((select as HTMLSelectElement).value).toBe('VL');
    expect(within(select).queryByRole('option', { name: /^K Khác/ })).toBeNull(); // khoản mục ngừng dùng không chọn được
    fireEvent.change(select, { target: { value: 'TP' } });
    expect((screen.getByLabelText('Nhóm vật tư dòng 1') as HTMLInputElement).value).toBe('Thép');
    fireEvent.click(screen.getByRole('button', { name: /Thêm nhóm vật tư/ }));
    fireEvent.change(screen.getByLabelText('Nhóm vật tư dòng 2'), { target: { value: 'Xi măng' } });
    fireEvent.change(screen.getByLabelText('Khoản mục dòng 2'), { target: { value: 'VL' } });
    fireEvent.change(screen.getByLabelText(/Ngưỡng sắp vượt/), { target: { value: '120' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình chi phí' }));
    expect(await screen.findByText(/Ngưỡng "vượt" không được thấp hơn/)).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(screen.getByLabelText(/Ngưỡng sắp vượt/), { target: { value: '85,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình chi phí' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT' && c.url === '/api/cau-hinh-chi-phi')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'PUT')!.body)).toEqual({
      khoanMucTheoNguon: { KHO_XUAT: 'VL', THAU_PHU: 'TP', HOA_DON_NCC: 'TP', CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' }, khoanMucXuatChoMay: 'MTC', khoanMucTheoNhomVatTu: { 'Thép': 'VL.THEP', 'Xi măng': 'VL' }, nguongSapVuotPhanVan: 8550, nguongVuotPhanVan: 10_000, giaKhoXuat: 'GIA_XUAT_SO_KHO',
    });
    expect(await screen.findByText('Đã lưu cấu hình chi phí.')).toBeTruthy();
  });

  it('lịch làm việc: bỏ thứ Bảy, thêm ngày nghỉ, đổi ngưỡng chậm rồi lưu; ngày nghỉ sai không gửi', async () => {
    const s = server({ 'PUT /api/cau-hinh-tien-do': { ...SCHEDULE, ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-04-30', '2026-09-02'] } });
    render(<AdminPage tab="chi-phi" />);
    const holidays = (await screen.findByLabelText(/Ngày nghỉ chung/)) as HTMLTextAreaElement;
    expect(holidays.value).toBe('02/09/2026');
    expect((screen.getByRole('checkbox', { name: 'Chủ nhật' }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Thứ Bảy' }));
    fireEvent.change(holidays, { target: { value: '02/09/2026\n31/04/2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lịch làm việc' }));
    expect(await screen.findByText(/"31\/04\/2026" không phải ngày hợp lệ/)).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
    fireEvent.change(holidays, { target: { value: '02/09/2026\n30/04/2026' } });
    fireEvent.change(screen.getByLabelText(/đỏ/), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu lịch làm việc' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT' && c.url === '/api/cau-hinh-tien-do')).toBe(true));
    expect(jsonOf(s.calls.find((c) => c.method === 'PUT')!.body)).toEqual({ ngayLamViec: [1, 2, 3, 4, 5], ngayNghi: ['2026-04-30', '2026-09-02'], nguongChamVangDiem: 10, nguongChamDoDiem: 25 });
    expect(await screen.findByText('Đã lưu lịch làm việc.')).toBeTruthy();
    expect(holidays.value).toBe('30/04/2026\n02/09/2026');
  });
});
