// TQ-4 (docs/58 D.3): màn hình lưới ảnh hiện trường — lọc, mở chứng từ, chọn ảnh để tải nén.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { EMPTY_FIELD_PHOTO_FILTERS, fieldPhotoQuery, zipSelectionError, type FieldPhotoPageData } from '../../app/web/src/overview/field-photos';
import { FieldPhotoPage } from '../../app/web/src/pages/FieldPhotoPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const PAGE: FieldPhotoPageData = {
  soNgay: 7,
  truoc: null,
  trangSau: '2026-11-20',
  ghiChu: 'Ảnh có thể có hình người. Mỗi lần tải nén được ghi vào nhật ký truy cập.',
  ngay: [{
    ngay: '2026-11-28',
    anh: [
      {
        id: 'a1', tenTep: 'be-tong.jpg', loaiMime: 'image/jpeg', nguon: 'NHAT_KY', tenNguon: 'Nhật ký', duAnId: 'p1', maDuAn: 'DA-01', tenDuAn: 'Cầu giả lập',
        hangMuc: [{ id: 'w1', ma: 'T1', ten: 'Trụ T1' }], thoiDiemChup: '2026-11-28T02:00:00.000Z', lucTai: '2026-11-28T03:00:00.000Z',
        thuNho: '/anh-hien-truong/a1/thu-nho', anh: '/anh-hien-truong/a1/anh',
        chungTu: { loai: 'NHAT_KY', id: 'd1', duongDan: 'nhat-ky/d1', nhan: 'Nhật ký 28/11/2026' }, nhomCamera: null,
      },
      {
        id: 'a2', tenTep: 'camera-mat.jpg', loaiMime: 'image/jpeg', nguon: 'CAMERA', tenNguon: 'Camera', duAnId: 'p1', maDuAn: 'DA-01', tenDuAn: 'Cầu giả lập',
        hangMuc: [], thoiDiemChup: '2026-11-28T04:00:00.000Z', lucTai: '2026-11-28T04:00:00.000Z',
        thuNho: '/anh-hien-truong/a2/thu-nho', anh: '/anh-hien-truong/a2/anh',
        chungTu: { loai: 'CAMERA', id: 'c1', duongDan: null, nhan: 'Ảnh camera' }, nhomCamera: 'ANH_CAMERA',
      },
    ],
  }],
};

const PROJECTS = [{ id: 'p1', code: 'DA-01', name: 'Cầu giả lập' }];
const WBS = [{ id: 'w1', code: 'T1', name: 'Trụ T1', children: [] }];

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:gia-lap'), revokeObjectURL: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TQ-4: định tuyến và tham số', () => {
  it('mở đúng trang ảnh hiện trường', () => {
    expect(parseRoute('#/anh-hien-truong')).toEqual({ page: 'anh-hien-truong' });
  });

  it('ghép câu lọc và chặn gói rỗng hoặc quá 200 ảnh trước khi gọi máy chủ', () => {
    expect(fieldPhotoQuery({ ...EMPTY_FIELD_PHOTO_FILTERS, duAnId: 'p1', nguon: 'CAMERA' }, '2026-11-20')).toBe('/anh-hien-truong?duAnId=p1&nguon=CAMERA&truoc=2026-11-20');
    expect(fieldPhotoQuery(EMPTY_FIELD_PHOTO_FILTERS, null)).toBe('/anh-hien-truong');
    expect(zipSelectionError(0)).toBe('Chưa chọn ảnh.');
    expect(zipSelectionError(201)).toBe('Chỉ tải được tối đa 200 ảnh một lần.');
    expect(zipSelectionError(2)).toBeNull();
  });
});

describe('TQ-4: màn hình lưới ảnh', () => {
  it('hiện ảnh theo ngày, mở chứng từ, ảnh không có chứng từ thì xem lớn', async () => {
    mockServer({ '/api/anh-hien-truong': PAGE, '/api/du-an': PROJECTS });
    render(<FieldPhotoPage />);
    expect(await screen.findByRole('link', { name: 'be-tong.jpg' })).toHaveAttribute('href', '#/nhat-ky/d1');
    expect(screen.getByText('Ngày 28/11/2026')).toBeTruthy();
    expect(screen.getByText(/Ảnh có thể có hình người/)).toBeTruthy();
    expect(screen.getByLabelText('Hạng mục')).toBeDisabled();
    expect(screen.getByText('Chọn dự án để lọc hạng mục.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem lớn' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('camera-mat.jpg');
  });

  it('bấm Lọc mới đổi câu truy vấn; chọn ảnh thì tải nén bằng POST', async () => {
    const server = mockServer({
      '/api/anh-hien-truong': PAGE,
      '/api/du-an': PROJECTS,
      '/api/du-an/p1/hang-muc': WBS,
      'POST /api/anh-hien-truong/tai-nen': { status: 200, body: {} },
    });
    render(<FieldPhotoPage />);
    await screen.findByText('be-tong.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Tải nén ảnh đã chọn' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Chưa chọn ảnh.');
    expect(server.calls.filter((call) => call.method === 'POST')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    expect(await screen.findByRole('option', { name: 'T1 Trụ T1' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nguồn'), { target: { value: 'NHAT_KY' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lọc' }));
    await waitFor(() => expect(server.calls.some((call) => call.url.includes('/api/anh-hien-truong?') && call.url.includes('nguon=NHAT_KY') && call.url.includes('duAnId=p1'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Xem các ngày cũ hơn' }));
    await waitFor(() => expect(server.calls.some((call) => call.url.includes('truoc=2026-11-20'))).toBe(true));

    fireEvent.click(screen.getByLabelText('Chọn cả trang'));
    fireEvent.click(screen.getByRole('button', { name: 'Tải nén ảnh đã chọn' }));
    await waitFor(() => {
      const post = server.calls.find((call) => call.method === 'POST');
      expect(post?.url).toBe('/api/anh-hien-truong/tai-nen');
      expect(JSON.parse(String(post?.body))).toEqual({ anhIds: ['a1', 'a2'] });
    });
  });

  it('không có ảnh thì hiện trạng thái trống', async () => {
    mockServer({ '/api/anh-hien-truong': { ...PAGE, ngay: [], trangSau: null }, '/api/du-an': [] });
    render(<FieldPhotoPage />);
    expect(await screen.findByText('Chưa có ảnh hiện trường')).toBeTruthy();
  });
});
