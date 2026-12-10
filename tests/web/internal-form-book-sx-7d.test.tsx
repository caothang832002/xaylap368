// SX-7d (docs/73 mục SX-7): màn hình sổ theo dõi nội bộ theo dự án — chọn biểu mẫu, bảng bản ghi, lập, sửa, hủy có lý do, xem bản ghi
// đã hủy, xuất Excel; SX-7b: trình duyệt / rút trình theo `thaoTac`, duyệt, trả lại, hiện lý do trả lại. Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InternalFormView } from '../../app/web/src/admin/internal-forms-model';
import { setToken } from '../../app/web/src/api';
import { documentPath } from '../../app/web/src/approvals/model';
import {
  catalogsNeeded, draftFromEntry, emptyEntryDraft, entryPayload, entryProblems, exportPath, quantityText, summaryFields, valueText, type EntryView,
} from '../../app/web/src/internal-forms/entries-model';
import { MENU } from '../../app/web/src/layout/menu';
import { InternalFormBookPage } from '../../app/web/src/pages/InternalFormBookPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const form: InternalFormView = {
  id: 'f1',
  ma: 'SO-BT',
  ten: 'Sổ đổ bê tông',
  loai: 'SO_THEO_DOI',
  moTa: 'Ghi mỗi lần đổ (giả lập)',
  dangDung: true,
  canDuyet: true,
  phienBan: 1,
  truong: [
    { ma: 'ngay_do', nhan: 'Ngày đổ', loai: 'NGAY', batBuoc: true },
    { ma: 'khoi_luong', nhan: 'Khối lượng', loai: 'SO', batBuoc: true, donVi: 'm3' },
    { ma: 'hang_muc', nhan: 'Hạng mục', loai: 'DANH_MUC', batBuoc: false, danhMuc: 'HANG_MUC' },
    { ma: 'dat', nhan: 'Đạt', loai: 'CO_KHONG', batBuoc: false },
    { ma: 'ca', nhan: 'Ca', loai: 'CHON', batBuoc: false, luaChon: ['Ngày', 'Đêm'] },
  ],
  vaiTroNhap: ['KY_THUAT_HIEN_TRUONG'],
  cacPhienBan: [{ phienBan: 1, ngayLap: '2026-12-01T03:00:00.000Z', soTruong: 5 }],
};

const entry: EntryView = {
  id: 'e1',
  so: 'SO-BT-0001',
  bieuMauId: 'f1',
  maBieuMau: 'SO-BT',
  tenBieuMau: 'Sổ đổ bê tông',
  phienBan: 1,
  trangThai: 'NHAP',
  lyDoHuy: null,
  canDuyet: true,
  lyDoTraLai: null,
  trinhLuc: null,
  duyetLuc: null,
  truong: form.truong,
  giaTri: { ngay_do: '2026-12-09', khoi_luong: '1234.5000', hang_muc: 'w1', dat: true, ca: null },
  tenDanhMuc: { hang_muc: 'T3 Trụ T3' },
  ngayLap: '2026-12-09T03:00:00.000Z',
  ngaySua: '2026-12-09T03:00:00.000Z',
  thaoTac: { sua: true, huy: true, trinh: true, rutTrinh: false },
};

beforeEach(() => {
  setToken('tok');
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('SX-7d: mô hình dữ liệu sổ nội bộ', () => {
  it('kiểm trước khi gửi; thân gửi: ô trống thành null, số giữ chuỗi, có/không thành true/false', () => {
    const d = emptyEntryDraft(form.truong);
    expect(entryProblems(form.truong, d)).toEqual(['Phải nhập "Ngày đổ".', 'Phải nhập "Khối lượng".']);
    d.ngay_do = '2026-12-10';
    d.khoi_luong = 'mười';
    expect(entryProblems(form.truong, d)).toEqual(['"Khối lượng" phải là số.']);
    d.khoi_luong = ' 12,5 ';
    d.dat = 'khong';
    expect(entryProblems(form.truong, d)).toEqual([]);
    expect(entryPayload(form.truong, d)).toEqual({ giaTri: { ngay_do: '2026-12-10', khoi_luong: '12,5', hang_muc: null, dat: false, ca: null } });
    expect(draftFromEntry(entry)).toEqual({ ngay_do: '2026-12-09', khoi_luong: '1234.5000', hang_muc: 'w1', dat: 'co', ca: '' });
  });

  it('hiển thị: số có dấu chấm nghìn, bỏ số 0 thừa, kèm đơn vị; ngày dd/mm/yyyy; danh mục ra tên; cột tóm tắt; danh mục cần tải', () => {
    expect(quantityText('1234.5000')).toBe('1.234,5');
    expect(quantityText('-7.0000')).toBe('-7');
    expect(valueText(form.truong[1]!, '1234.5000')).toBe('1.234,5 m3');
    expect(valueText(form.truong[0]!, '2026-12-09')).toBe('09/12/2026');
    expect(valueText(form.truong[2]!, 'w1', 'T3 Trụ T3')).toBe('T3 Trụ T3');
    expect(valueText(form.truong[3]!, false)).toBe('Không');
    expect(valueText(form.truong[4]!, null)).toBe('—');
    expect(summaryFields(form.truong).map((f) => f.ma)).toEqual(['ngay_do', 'khoi_luong', 'hang_muc']);
    expect(catalogsNeeded(form.truong)).toEqual(['HANG_MUC']);
    expect(exportPath('p1', 'f1', true)).toBe('/du-an/p1/bieu-mau-noi-bo/f1/ban-ghi/xuat-excel?huy=1');
  });

  it('đường dẫn, mục menu, liên kết từ Chờ tôi duyệt', () => {
    expect(parseRoute('#/du-an/p1/so-noi-bo')).toEqual({ page: 'so-noi-bo-du-an', id: 'p1', formId: null, entryId: null });
    expect(parseRoute('#/du-an/p1/so-noi-bo/f1')).toEqual({ page: 'so-noi-bo-du-an', id: 'p1', formId: 'f1', entryId: null });
    expect(parseRoute('#/du-an/p1/so-noi-bo/ban-ghi/e1')).toEqual({ page: 'so-noi-bo-du-an', id: 'p1', formId: null, entryId: 'e1' });
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'so-noi-bo');
    expect(item).toMatchObject({ label: 'Sổ nội bộ', needsProject: true, anyPermission: ['DU_AN_XEM'] });
    expect(item?.externalRoles).toBeUndefined();
    expect(documentPath('BIEU_MAU_NOI_BO', 'e1', 'p1')).toBe('du-an/p1/so-noi-bo/ban-ghi/e1');
  });
});

describe('SX-7d: màn hình sổ nội bộ', () => {
  it('chọn biểu mẫu đang dùng', async () => {
    mockServer({ '/api/bieu-mau-noi-bo': [form] });
    render(<InternalFormBookPage projectId="p1" formId={null} entryId={null} />);
    const link = await screen.findByRole('link', { name: 'Sổ đổ bê tông (SO-BT)' });
    expect(link.getAttribute('href')).toBe('#/du-an/p1/so-noi-bo/f1');
  });

  it('bảng sổ hiện cột trường đầu; lập bản ghi chọn hạng mục từ danh mục và gửi đúng thân; xem bản ghi đã hủy gọi ?huy=1', async () => {
    const server = mockServer({
      '/api/du-an/p1/bieu-mau-noi-bo/f1/ban-ghi': { bieuMau: form, coTheLap: true, banGhi: [entry] },
      'POST /api/du-an/p1/bieu-mau-noi-bo/f1/ban-ghi': { ...entry, id: 'e2', so: 'SO-BT-0002' },
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T3', name: 'Trụ T3', children: [{ id: 'w2', code: 'T3.1', name: 'Bệ T3', children: [] }] }],
    });
    render(<InternalFormBookPage projectId="p1" formId="f1" entryId={null} />);
    const row = (await screen.findByRole('link', { name: 'SO-BT-0001' })).closest('tr')!;
    expect(within(row).getAllByText('09/12/2026')).toHaveLength(2); // ngày lập và ngày đổ
    expect(within(row).getByText('1.234,5 m3')).toBeTruthy();
    expect(within(row).getByText('T3 Trụ T3')).toBeTruthy();
    expect(within(row).getByText('Nháp')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lập bản ghi' }));
    // Thiếu ô bắt buộc: không gửi.
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản ghi' }));
    expect(await screen.findByText('Phải nhập "Ngày đổ".')).toBeTruthy();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText(/^Ngày đổ/), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText(/^Khối lượng \(m3\)/), { target: { value: '8,25' } });
    await screen.findByRole('option', { name: '— T3.1 Bệ T3' });
    fireEvent.change(screen.getByLabelText(/^Hạng mục/), { target: { value: 'w2' } });
    fireEvent.change(screen.getByLabelText(/^Đạt/), { target: { value: 'co' } });
    fireEvent.change(screen.getByLabelText(/^Ca/), { target: { value: 'Đêm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu bản ghi' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'POST')!.body))).toEqual({ giaTri: { ngay_do: '2026-12-10', khoi_luong: '8,25', hang_muc: 'w2', dat: true, ca: 'Đêm' } });
    expect(await screen.findByText('Đã lập bản ghi SO-BT-0002.')).toBeTruthy();

    fireEvent.click(screen.getByLabelText('Xem cả bản ghi đã hủy'));
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/du-an/p1/bieu-mau-noi-bo/f1/ban-ghi?huy=1')).toBe(true));
  });

  it('vai trò chỉ xem: không có nút lập; vẫn có Xuất Excel', async () => {
    mockServer({ '/api/du-an/p1/bieu-mau-noi-bo/f1/ban-ghi': { bieuMau: form, coTheLap: false, banGhi: [] } });
    render(<InternalFormBookPage projectId="p1" formId="f1" entryId={null} />);
    expect(await screen.findByText('Chưa có bản ghi nào.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Lập bản ghi' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeTruthy();
  });

  it('bản ghi nháp bị trả lại: hiện lý do; Trình duyệt gọi đúng đường; Hủy hỏi lý do', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(window, 'prompt').mockReturnValue('Nhập nhầm');
    const server = mockServer({
      '/api/ban-ghi-bieu-mau/e1': { ...entry, lyDoTraLai: 'Thiếu ảnh mẫu thử' },
      'POST /api/ban-ghi-bieu-mau/e1/trinh-duyet': { ...entry, trangThai: 'CHO_DUYET' },
      'POST /api/ban-ghi-bieu-mau/e1/huy': { ...entry, trangThai: 'HUY' },
    });
    render(<InternalFormBookPage projectId="p1" formId={null} entryId="e1" />);
    expect(await screen.findByText(/Thiếu ảnh mẫu thử/)).toBeTruthy();
    const dl = screen.getByLabelText('Nội dung bản ghi SO-BT-0001');
    expect(within(dl).getByText('1.234,5 m3')).toBeTruthy();
    expect(within(dl).getByText('Có')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rút trình' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Trình duyệt' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/ban-ghi-bieu-mau/e1/trinh-duyet')).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy bản ghi' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/ban-ghi-bieu-mau/e1/huy')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.url === '/api/ban-ghi-bieu-mau/e1/huy')!.body))).toEqual({ lyDo: 'Nhập nhầm' });
  });

  it('sửa bản ghi: điền sẵn giá trị, gửi PUT', async () => {
    const server = mockServer({
      '/api/ban-ghi-bieu-mau/e1': entry,
      'PUT /api/ban-ghi-bieu-mau/e1': { ...entry, giaTri: { ...entry.giaTri, khoi_luong: '10.0000' } },
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'T3', name: 'Trụ T3', children: [] }],
    });
    render(<InternalFormBookPage projectId="p1" formId={null} entryId="e1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
    expect((screen.getByLabelText(/^Khối lượng \(m3\)/) as HTMLInputElement).value).toBe('1234.5000');
    fireEvent.change(screen.getByLabelText(/^Khối lượng \(m3\)/), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.method === 'PUT')!.body)).giaTri).toMatchObject({ khoi_luong: '10', hang_muc: 'w1', dat: true });
    expect(await screen.findByText('Đã lưu bản ghi SO-BT-0001.')).toBeTruthy();
  });

  it('bản ghi chờ duyệt: có Rút trình (hỏi lý do), Duyệt, Trả lại; không có Sửa, Hủy', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Cần bổ sung');
    const server = mockServer({
      '/api/ban-ghi-bieu-mau/e1': { ...entry, trangThai: 'CHO_DUYET', trinhLuc: '2026-12-09T05:00:00.000Z', thaoTac: { sua: false, huy: false, trinh: false, rutTrinh: true } },
      'POST /api/ban-ghi-bieu-mau/e1/tra-lai': { ...entry, lyDoTraLai: 'Cần bổ sung' },
      '/api/cho-toi-duyet': [],
    });
    render(<InternalFormBookPage projectId="p1" formId={null} entryId="e1" />);
    expect(await screen.findByRole('button', { name: 'Rút trình' })).toBeTruthy();
    expect(screen.getByText('Chờ duyệt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sửa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Hủy bản ghi' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Duyệt' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/ban-ghi-bieu-mau/e1/tra-lai')).toBe(true));
    expect(JSON.parse(String(server.calls.find((c) => c.url === '/api/ban-ghi-bieu-mau/e1/tra-lai')!.body))).toEqual({ lyDo: 'Cần bổ sung' });
  });
});
