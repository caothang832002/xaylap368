// M28-13e (docs/61 mục 4.8, 6; PL-17, PL-18 — CHUA-DOI-CHIEU): màn hình Tìm hồ sơ hiện khối "Ảnh hiện trường nhật ký" từ trường `anhNhatKy`
// (ảnh thu nhỏ qua /api/tep/<tepId>, tên dự án, ngày, nút mở nhật ký); Quản trị → Kho hồ sơ → Tìm theo nghĩa có ô "Lập chỉ mục ảnh nhật ký".
// Giao diện chỉ hiện đúng danh sách máy chủ đã lọc quyền (không lọc, không đếm thêm). Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import type { TimTheoNghiaConfig } from '../../app/web/src/admin/docstore-admin';
import { diaryPhotoDate, diaryPhotoPath, type DiaryPhotoHit, type ParsedFilters, type SearchResponse } from '../../app/web/src/docstore/search-model';
import { DocStoreAdminTab } from '../../app/web/src/pages/DocStoreAdmin';
import { DocSearchPage } from '../../app/web/src/pages/DocSearchPage';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('gia-lap');
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:anh-gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  setToken(null);
  vi.unstubAllGlobals();
  window.location.hash = '';
});

const FILTERS: ParsedFilters = { loai: null, duAn: null, hangMuc: null, donVi: null, chieu: null, tuNgay: null, denNgay: null, noiGui: null, tuKhoa: ['đổ bê tông', 'ban đêm'] };
const PHOTOS: DiaryPhotoHit[] = [
  { nhatKyId: 'nk-1', duAnId: 'p1', tenDuAn: 'Cầu giả lập', ngay: '2026-11-20', tepId: 'tep-1', tenTep: 'do-be-tong.jpg', diem: 8200 },
  { nhatKyId: 'nk-2', duAnId: 'p2', tenDuAn: 'Đường giả lập', ngay: '2026-11-21', tepId: 'tep-2', tenTep: 'ban-dem.png', diem: 7100 },
];

function response(patch: Partial<SearchResponse> = {}): SearchResponse {
  return {
    nhatKyId: '33333333-3333-4333-8333-333333333333', nhaCungCap: 'MAU_CAU', boLoc: FILTERS, boLocDaHieu: ['Từ khóa: đổ bê tông, ban đêm'],
    tong: 0, trang: 1, soDong: 20, ketQua: [], thongBao: null, nhaCungCapNghia: 'MAY_CHU_TAI_CHO', anhNhatKy: PHOTOS, ...patch,
  };
}

const ROUTES = { 'GET /api/cau-hinh/kho-ho-so': { loaiHoSo: [] }, '/api/tep/*': { ok: true } };

describe('M28-13e tìm theo nghĩa — ảnh nhật ký, hàm thuần', () => {
  it('đường dẫn mở nhật ký và ngày dạng dd/mm/yyyy', () => {
    expect(diaryPhotoPath(PHOTOS[0])).toBe('nhat-ky/nk-1');
    expect(diaryPhotoDate('2026-11-20')).toBe('20/11/2026');
    expect(diaryPhotoDate('khong-phai-ngay')).toBe('khong-phai-ngay');
  });
});

describe('M28-13e tìm theo nghĩa — màn hình Tìm hồ sơ', () => {
  it('hiện khối ảnh nhật ký: ảnh qua /api/tep, tên dự án, ngày, nút Mở nhật ký (kể cả khi không có tài liệu nào khớp)', async () => {
    const server = mockServer({ ...ROUTES, 'POST /api/kho-ho-so/tim-bang-loi': response() });
    render(<DocSearchPage q="đổ bê tông ban đêm" />);
    const group = await screen.findByRole('list', { name: 'Ảnh hiện trường nhật ký' });
    expect(screen.getByRole('heading', { name: 'Ảnh hiện trường nhật ký' })).toBeInTheDocument();
    const items = within(group).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText(/Cầu giả lập · Ngày 20\/11\/2026/)).toBeInTheDocument();
    expect(within(items[1]).getByText(/Đường giả lập · Ngày 21\/11\/2026/)).toBeInTheDocument();
    const open = within(items[0]).getByRole('link', { name: 'Mở nhật ký' });
    expect(open).toHaveAttribute('href', '#/nhat-ky/nk-1');
    expect(within(items[1]).getByRole('link', { name: 'Mở nhật ký' })).toHaveAttribute('href', '#/nhat-ky/nk-2');
    await waitFor(() => expect(within(items[0]).getByRole('img')).toHaveAttribute('src', 'blob:anh-gia-lap'));
    expect(within(items[0]).getByRole('img')).toHaveAccessibleName(/do-be-tong\.jpg — Cầu giả lập, ngày 20\/11\/2026/);
    const imageCalls = server.calls.filter((call) => call.url.startsWith('/api/tep/')).map((call) => call.url);
    expect(imageCalls.sort()).toEqual(['/api/tep/tep-1', '/api/tep/tep-2']);
  });

  it('máy chủ không trả ảnh nhật ký (tắt, hoặc không có quyền) thì không hiện khối và không gọi /api/tep', async () => {
    const server = mockServer({ ...ROUTES, 'POST /api/kho-ho-so/tim-bang-loi': response({ anhNhatKy: undefined, thongBao: 'Không tìm thấy hồ sơ phù hợp.' }) });
    render(<DocSearchPage q="đổ bê tông ban đêm" />);
    expect(await screen.findByText('Không tìm thấy hồ sơ phù hợp.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ảnh hiện trường nhật ký' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Ảnh hiện trường nhật ký' })).toBeNull();
    expect(server.calls.some((call) => call.url.startsWith('/api/tep/'))).toBe(false);
  });

  it('danh sách ảnh rỗng thì không hiện khối', async () => {
    mockServer({ ...ROUTES, 'POST /api/kho-ho-so/tim-bang-loi': response({ anhNhatKy: [], thongBao: 'Không tìm thấy hồ sơ phù hợp.' }) });
    render(<DocSearchPage q="đổ bê tông ban đêm" />);
    expect(await screen.findByText('Không tìm thấy hồ sơ phù hợp.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ảnh hiện trường nhật ký' })).toBeNull();
  });
});

describe('M28-13e tìm theo nghĩa — Quản trị → Kho hồ sơ', () => {
  const NODES = [{ ma: '01', ten: 'Pháp lý doanh nghiệp', maCha: null, thuTu: 1, tuGom: null, loaiMacDinh: null, doMatMacDinh: null, quyenXem: null }];
  const TRICH = { bat: true, soTrangOcrToiDa: 200, kyTuToiThieuMoiTrang: 20, soTrangLon: 50, gioChayLon: { tu: '19:00', den: '06:00' }, mau: { so: ['^So (.+)$'], ngay: ['(?<d>\\d+)/(?<m>\\d+)/(?<y>\\d+)'], trichYeu: ['^V/v (.+)$'], noiBanHanh: ['^(.+)$'], nguoiKy: ['^(.+)$'] } };
  const VAN_THU = { doKhan: [{ ma: 'THUONG', ten: 'Thường', hanNgayLamViec: 7 }], doKhanMacDinh: 'THUONG', cachNhanGui: [], soCongTy: [], soDuAn: [], noiBanHanh: 'Công ty giả lập' };
  const CONFIG: TimTheoNghiaConfig = {
    bat: true, diaChi: 'http://127.0.0.1:8765', moHinh: 'google/embeddinggemma-2', loaiTep: ['pdf', 'png'], dungLuongToiDaMb: 500,
    gioChay: { tu: '19:00', den: '06:00' }, soDoanToiDaMoiTep: 2000, diemToiThieu: 3500, soKetQuaNghiaToiDa: 200, anhNhatKy: true,
  };
  const STATUS = {
    bat: true, daCaiTienTrinh: true, dangChay: false, trongKhungGio: true, moHinh: 'google/embeddinggemma-2',
    viec: { cho: 0, dangChay: 0, xong: 3, loi: 0 }, soDoan: 9, loiGanNhat: [], thongBao: null,
  };
  const serverFor = (config: TimTheoNghiaConfig) => {
    const base = { cayMauCongTy: NODES, cayMauDonVi: NODES, loaiHoSo: [], thoiHanLuu: [], trichChu: TRICH, tuDienTim: [], timTheoNghia: config };
    return mockServer({
      'GET /api/cau-hinh/kho-ho-so': { ...base, macDinh: { ...base, timTheoNghia: CONFIG } },
      'GET /api/cau-hinh/van-thu': { giaTri: VAN_THU, macDinh: VAN_THU },
      'GET /api/kho-ho-so/quan-tri/tai-lieu-mat': [],
      'GET /api/kho-ho-so/tim-theo-nghia/trang-thai': STATUS,
      'PUT /api/cau-hinh/kho-ho-so/tim-theo-nghia': { khoa: 'khoHoSo.timTheoNghia' },
    });
  };
  const putBody = (server: ReturnType<typeof serverFor>) => JSON.parse(String(server.calls.find((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))!.body));

  it('ô "Lập chỉ mục ảnh nhật ký": tắt rồi lưu thì gửi anhNhatKy=false', async () => {
    const server = serverFor(CONFIG);
    render(<DocStoreAdminTab />);
    const box = await screen.findByLabelText('Lập chỉ mục ảnh nhật ký');
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình tìm theo nghĩa' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))).toBe(true));
    expect(putBody(server)).toEqual({ ...CONFIG, anhNhatKy: false });
  });

  it('cấu hình cũ chưa có trường anhNhatKy thì ô hiện đã bật và lưu gửi anhNhatKy=true', async () => {
    const { anhNhatKy: _bo, ...old } = CONFIG;
    const server = serverFor(old);
    render(<DocStoreAdminTab />);
    expect(await screen.findByLabelText('Lập chỉ mục ảnh nhật ký')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình tìm theo nghĩa' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/tim-theo-nghia'))).toBe(true));
    expect(putBody(server)).toEqual({ ...CONFIG, anhNhatKy: true });
  });
});
