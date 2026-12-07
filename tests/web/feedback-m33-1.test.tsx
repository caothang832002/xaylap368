// M33-1 (docs/68 mục 6): góp ý phía giao diện — nút nổi có số tin mới, hộp gửi (loại, nội dung, ngữ cảnh tự ghi), đường dẫn,
// phát hiện chụp màn hình được, kiểm tệp, danh sách và chi tiết phiếu. Dữ liệu giả lập; máy chủ vẫn là nơi kiểm quyền, kiểm tệp.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { FeedbackButton } from '../../app/web/src/feedback/FeedbackButton';
import { FeedbackDetailPage, FeedbackListPage } from '../../app/web/src/feedback/FeedbackPage';
import { canOfferDisplayCapture, fileProblem, mapCaptureError, statusLabel } from '../../app/web/src/feedback/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const SUMMARY = {
  id: '11111111-1111-4111-8111-111111111111',
  ma: 'GY-0007',
  loai: 'LOI',
  tieuDe: 'Không lưu được nhật ký',
  trangThai: 'MOI',
  mucUuTien: 'P1',
  anhHuong: 'NHIEU_BO_PHAN',
  coCachKhac: false,
  phienBanSua: null,
  soLanMoLai: 0,
  haiLong: null,
  chuaDoc: true,
  hanTraLoi: '2026-12-07T03:00:00.000Z',
  hanSua: null,
  traLoiDauLuc: null,
  tinCuoiLuc: '2026-12-07T02:00:00.000Z',
  taoLuc: '2026-12-07T02:00:00.000Z',
};

beforeEach(() => setToken('t'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('M33-1: phần thuần', () => {
  it('đường dẫn góp ý', () => {
    expect(parseRoute('#/gop-y')).toEqual({ page: 'gop-y', view: 'cua-toi' });
    expect(parseRoute('#/gop-y/xu-ly')).toEqual({ page: 'gop-y', view: 'xu-ly' });
    expect(parseRoute(`#/gop-y/${SUMMARY.id}`)).toEqual({ page: 'chi-tiet-gop-y', id: SUMMARY.id });
  });

  it('chỉ máy tính có getDisplayMedia mới hiện nút chụp, quay; iPhone, iPad, Android thì hướng dẫn chụp bằng máy', () => {
    const pc = { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', platform: 'Win32', maxTouchPoints: 0, hasGetDisplayMedia: true };
    expect(canOfferDisplayCapture(pc)).toBe(true);
    expect(canOfferDisplayCapture({ ...pc, hasGetDisplayMedia: false })).toBe(false);
    expect(canOfferDisplayCapture({ ...pc, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' })).toBe(false);
    expect(canOfferDisplayCapture({ ...pc, platform: 'MacIntel', maxTouchPoints: 5 })).toBe(false);
    expect(canOfferDisplayCapture({ ...pc, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130' })).toBe(false);
  });

  it('lỗi chụp màn hình ra câu tiếng Việt; tự hủy thì không báo', () => {
    expect(mapCaptureError({ name: 'AbortError' })).toBeNull();
    expect(mapCaptureError({ name: 'NotAllowedError' })).toContain('từ chối');
    expect(mapCaptureError(new Error('Something went wrong'))).not.toMatch(/Something/);
  });

  it('kiểm tệp trước khi gửi', () => {
    expect(fileProblem({ name: 'anh.png', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'quay.webm', size: 1000 })).toBeNull();
    expect(fileProblem({ name: 'chay.exe', size: 1000 })).toContain('chỉ nhận');
    expect(fileProblem({ name: 'lon.mp4', size: 31 * 1024 * 1024 })).toContain('30 MB');
  });

  it('nhãn trạng thái theo phía người xem', () => {
    expect(statusLabel('CHO_XAC_NHAN', false)).toBe('Chờ bạn xác nhận');
    expect(statusLabel('CHO_XAC_NHAN', true)).toBe('Chờ người gửi xác nhận');
  });
});

describe('M33-1: nút Góp ý và hộp gửi', () => {
  it('hiện số tin mới; gửi phiếu kèm loại, nội dung và ngữ cảnh tự ghi', async () => {
    const server = mockServer({
      '/api/gop-y/chua-doc': { cuaToi: 2, canXuLy: null, xuLy: false },
      'POST /api/gop-y': { ...SUMMARY, soTep: 0 },
    });
    window.location.hash = '#/du-an/p1/nhat-ky';
    render(<FeedbackButton routeKey="nhat-ky" />);
    const button = await screen.findByRole('button', { name: 'Góp ý: 2 phiếu có tin mới' });
    fireEvent.click(button);
    fireEvent.click(screen.getByLabelText('Hỏi cách dùng'));
    fireEvent.click(screen.getByLabelText('Báo lỗi'));
    fireEvent.change(screen.getByLabelText(/Tiêu đề ngắn/), { target: { value: 'Không lưu được nhật ký' } });
    fireEvent.change(screen.getByLabelText(/Nội dung/), { target: { value: 'Bấm Lưu thì báo lỗi đỏ.' } });
    fireEvent.change(screen.getByLabelText('Lỗi này ảnh hưởng ai?'), { target: { value: 'NHIEU_BO_PHAN' } });
    fireEvent.change(screen.getByLabelText('Có cách làm khác tạm thời không?'), { target: { value: 'false' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi góp ý' }));
    expect(await screen.findByText('GY-0007')).toBeTruthy();
    const post = server.calls.find((c) => c.method === 'POST' && c.url === '/api/gop-y');
    const form = post?.body as FormData;
    expect(form.get('loai')).toBe('LOI');
    expect(form.get('anhHuong')).toBe('NHIEU_BO_PHAN');
    expect(form.get('coCachKhac')).toBe('false');
    expect(form.get('trang')).toBe('du-an/p1/nhat-ky');
    expect(String(form.get('manHinh'))).toMatch(/^\d+x\d+$/);
  });

  it('thiếu nội dung thì báo, không gửi', async () => {
    const server = mockServer({ '/api/gop-y/chua-doc': { cuaToi: 0, canXuLy: null, xuLy: false } });
    render(<FeedbackButton routeKey="x" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Góp ý, báo lỗi, hỏi cách dùng' }));
    fireEvent.change(screen.getByLabelText(/Tiêu đề ngắn/), { target: { value: 'Lỗi' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Gửi góp ý' }).closest('form')!);
    expect(await screen.findByText(/mô tả thêm/)).toBeTruthy();
    expect(server.calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('M33-1: danh sách và chi tiết', () => {
  it('đội hỗ trợ thấy thẻ Hộp xử lý và người gửi', async () => {
    mockServer({
      '/api/gop-y/chua-doc': { cuaToi: 0, canXuLy: 3, xuLy: true },
      '/api/gop-y': { muc: [{ ...SUMMARY, nguoiGui: 'Kỹ thuật giả lập' }] },
    });
    render(<FeedbackListPage view="xu-ly" />);
    expect(await screen.findByText('Kỹ thuật giả lập', { exact: false })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Hộp xử lý (3)' })).toBeTruthy();
    expect(screen.getByText('P1')).toBeTruthy();
  });

  it('người gửi thấy trả lời, xác nhận đã ổn', async () => {
    const server = mockServer({
      [`/api/gop-y/${SUMMARY.id}`]: {
        ...SUMMARY,
        trangThai: 'CHO_XAC_NHAN',
        phienBanSua: '2026.12.07',
        noiDung: 'Bấm Lưu thì báo lỗi đỏ.',
        nguoiGui: 'Kỹ thuật giả lập',
        laNguoiGui: true,
        xuLy: false,
        tep: [],
        tin: [{ id: 'm1', noiDung: 'Đã sửa, anh thử lại nhé.', tuDoiHoTro: true, noiBo: false, nguoiViet: 'Đội hỗ trợ', luc: SUMMARY.taoLuc, tep: [] }],
      },
      [`POST /api/gop-y/${SUMMARY.id}/xac-nhan`]: { ...SUMMARY, trangThai: 'DA_DONG' },
    });
    render(<FeedbackDetailPage id={SUMMARY.id} />);
    expect(await screen.findByText('Đã sửa, anh thử lại nhé.')).toBeTruthy();
    expect(screen.queryByText('Xử lý phiếu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Đã ổn, đóng phiếu' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url.endsWith('/xac-nhan'))).toBe(true));
    const call = server.calls.find((c) => c.url.endsWith('/xac-nhan'));
    expect(JSON.parse(String(call?.body))).toEqual({ daOn: true, haiLong: 5 });
  });
});
