// SX-11 (docs/73): kiểm thử giao diện ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU, projectOfRoute, visibleMenu } from '../../app/web/src/layout/menu';
import { DroneSurveyPage } from '../../app/web/src/pages/DroneSurveyPage';
import { batchChainageText, buildBatchDetailQuery, buildCompareQuery, formatBytes, photoMetaText } from '../../app/web/src/photos/drone-model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const BATCH_1 = {
  id: 'b1',
  duAnId: 'p1',
  ten: 'Đợt 1 — Trước đắp nền',
  ngayChup: '2026-12-01',
  lyTrinhTuM: 0,
  lyTrinhDenM: 2000,
  lyTrinhTu: 'Km0+000',
  lyTrinhDen: 'Km2+000',
  lyTrinh: 'Km0+000 – Km2+000',
  ghiChu: 'Nắng ráo',
  soAnh: 2,
  soAnhFlycam: 1,
  soAnhToanTuyen: 1,
  phamViAnhTuM: 0,
  phamViAnhDenM: 1000,
  phamViAnh: 'Km0+000 – Km1+000',
  luc: '2026-12-01T08:00:00.000Z',
};

const BATCH_2 = {
  id: 'b2',
  duAnId: 'p1',
  ten: 'Đợt 2 — Sau đắp K95',
  ngayChup: '2026-12-10',
  lyTrinhTuM: 0,
  lyTrinhDenM: 2500,
  lyTrinhTu: 'Km0+000',
  lyTrinhDen: 'Km2+500',
  lyTrinh: 'Km0+000 – Km2+500',
  ghiChu: null,
  soAnh: 2,
  soAnhFlycam: 1,
  soAnhToanTuyen: 1,
  phamViAnhTuM: 0,
  phamViAnhDenM: 1000,
  phamViAnh: 'Km0+000 – Km1+000',
  luc: '2026-12-10T08:00:00.000Z',
};

const PHOTO_1 = {
  id: 'ph1',
  duAnId: 'p1',
  dotId: 'b1',
  loai: 'FLYCAM' as const,
  tenLoai: 'Ảnh flycam',
  tieuDe: 'Cống hộp Km0+500',
  ngayChup: '2026-12-01',
  lyTrinhTuM: 500,
  lyTrinhDenM: null,
  lyTrinhTu: 'Km0+500',
  lyTrinhDen: null,
  lyTrinh: 'Km0+500',
  hangMucId: 'w1',
  tenHangMuc: 'Nền đường đoạn 1',
  doCaoMet: 80,
  huongDo: 90,
  tep: 'fc-km0500.png',
  kichThuoc: 204800,
  rong: 1920,
  cao: 1080,
  ghiChu: 'Trước thi công',
  luc: '2026-12-01T08:00:00.000Z',
};

const PHOTO_2 = {
  ...PHOTO_1,
  id: 'ph2',
  dotId: 'b2',
  tieuDe: 'Cống hộp sau đắp nền',
  ngayChup: '2026-12-10',
  lyTrinhTuM: 520,
  lyTrinhTu: 'Km0+520',
  lyTrinh: 'Km0+520',
  tep: 'fc-km0520.png',
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});

afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-11: định tuyến, menu và hàm hỗ trợ giao diện', () => {
  it('định tuyến đúng thẻ đợt chụp và so hai đợt; menu hiện với người nội bộ, ẩn với tài khoản ngoài', () => {
    expect(parseRoute('#/du-an/p1/anh-tuyen')).toEqual({ page: 'anh-tuyen-du-an', id: 'p1', tab: 'dot' });
    expect(parseRoute('#/du-an/p1/anh-tuyen/so-sanh')).toEqual({ page: 'anh-tuyen-du-an', id: 'p1', tab: 'so-sanh' });
    expect(projectOfRoute(parseRoute('#/du-an/p1/anh-tuyen'))).toBe('p1');

    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'anh-tuyen');
    expect(item).toBeDefined();
    expect(item!.needsProject).toBe(true);
    expect(item!.path('p1')).toBe('du-an/p1/anh-tuyen');
    expect(item!.externalRoles).toBeUndefined();

    const internalIds = visibleMenu({ vaiTro: [{ vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] }).flatMap((g) => g.items.map((i) => i.id));
    expect(internalIds).toContain('anh-tuyen');
    const externalIds = visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'TU_VAN_GIAM_SAT', duAnId: 'p1', quyen: ['DU_AN_XEM'] }] }).flatMap((g) => g.items.map((i) => i.id));
    expect(externalIds).not.toContain('anh-tuyen');
  });

  it('tạo chuỗi truy vấn lọc đợt, so sánh và định dạng kích thước, siêu dữ liệu ảnh', () => {
    expect(batchChainageText({ lyTrinh: null, phamViAnh: 'Km0+100 – Km1+000' })).toBe('Km0+100 – Km1+000');
    expect(batchChainageText({ lyTrinh: null, phamViAnh: null })).toBe('Chưa ghi lý trình');
    expect(buildBatchDetailQuery({ loai: 'TOAN_TUYEN', lyTrinhTu: ' Km0+000 ', lyTrinhDen: '' })).toBe('?loai=TOAN_TUYEN&lyTrinhTu=Km0%2B000');
    expect(buildCompareQuery({ dotTruoc: 'b1', dotSau: 'b2', loai: 'FLYCAM', lyTrinhTu: 'Km0+500', lyTrinhDen: 'Km1+500', dungSaiMet: '100' })).toBe(
      '?dotTruoc=b1&dotSau=b2&loai=FLYCAM&lyTrinhTu=Km0%2B500&lyTrinhDen=Km1%2B500&dungSaiMet=100',
    );
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2 MB');
    expect(photoMetaText(PHOTO_1)).toBe('Ngày 2026-12-01 · Hạng mục: Nền đường đoạn 1 · Cao 80 m · Hướng 90°');
  });
});

describe('SX-11: màn hình ảnh flycam, ảnh toàn tuyến theo đợt', () => {
  it('người có quyền lập đợt, xem danh sách ảnh gắn lý trình và cập nhật lý trình ảnh', async () => {
    const server = mockServer({
      '/api/du-an/p1/anh-tuyen/dot': { duocSua: true, dot: [BATCH_2, BATCH_1] },
      '/api/du-an/p1/hang-muc': [{ id: 'w1', code: 'ND1', name: 'Nền đường đoạn 1', children: [] }],
      '/api/anh-tuyen/dot/b2': { duocSua: true, dot: BATCH_2, anh: [PHOTO_2] },
      '/api/anh-tuyen/dot/b1': { duocSua: true, dot: BATCH_1, anh: [PHOTO_1] },
      'POST /api/du-an/p1/anh-tuyen/dot': { status: 201, body: { ...BATCH_2, id: 'b3', ten: 'Đợt 3 — Đầm nén K98' } },
      'PUT /api/anh-tuyen/anh/ph2': { status: 200, body: { ...PHOTO_2, lyTrinh: 'Km0+530', lyTrinhTu: 'Km0+530' } },
    });

    render(<DroneSurveyPage projectId="p1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ảnh flycam & toàn tuyến theo đợt' })).toBeInTheDocument();
    expect(await screen.findByText('Đợt 2 — Sau đắp K95')).toBeInTheDocument();
    expect(await screen.findByText('Cống hộp sau đắp nền')).toBeInTheDocument();
    expect(screen.getByText('Km0+520')).toBeInTheDocument();

    // Lập đợt chụp mới
    fireEvent.change(screen.getByLabelText(/Tên đợt chụp/), { target: { value: 'Đợt 3 — Đầm nén K98' } });
    fireEvent.change(screen.getByLabelText(/Ngày chụp của đợt/), { target: { value: '2026-12-15' } });
    fireEvent.change(screen.getByLabelText(/Lý trình đầu/), { target: { value: 'Km0+000' } });
    fireEvent.change(screen.getByLabelText(/Lý trình cuối/), { target: { value: 'Km3+000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lập đợt chụp' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/anh-tuyen/dot')).toBe(true));
    const postCall = server.calls.find((c) => c.method === 'POST' && c.url === '/api/du-an/p1/anh-tuyen/dot');
    expect(JSON.parse(String(postCall?.body))).toMatchObject({
      ten: 'Đợt 3 — Đầm nén K98',
      ngayChup: '2026-12-15',
      lyTrinhTu: 'Km0+000',
      lyTrinhDen: 'Km3+000',
    });

    // Mở hộp thoại sửa lý trình của ảnh và lưu
    fireEvent.click(screen.getByRole('button', { name: 'Sửa lý trình' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(server.calls.some((c) => c.method === 'PUT' && c.url === '/api/anh-tuyen/anh/ph2')).toBe(true));
  });

  it('người chỉ có quyền xem không thấy form lập đợt, tải ảnh hay nút sửa xóa', async () => {
    mockServer({
      '/api/du-an/p1/anh-tuyen/dot': { duocSua: false, dot: [BATCH_1] },
      '/api/du-an/p1/hang-muc': [],
      '/api/anh-tuyen/dot/b1': { duocSua: false, dot: BATCH_1, anh: [PHOTO_1] },
    });

    render(<DroneSurveyPage projectId="p1" />);
    expect(await screen.findByText('Đợt 1 — Trước đắp nền')).toBeInTheDocument();
    expect(await screen.findByText('Cống hộp Km0+500')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lập đợt chụp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tải ảnh vào đợt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa lý trình' })).toBeNull();
  });

  it('thẻ So hai đợt: gọi API so sánh theo lý trình, hiện cặp khớp và chuyển sang chế độ kéo so chồng lớp', async () => {
    const server = mockServer({
      '/api/du-an/p1/anh-tuyen/dot': { duocSua: false, dot: [BATCH_2, BATCH_1] },
      '/api/du-an/p1/hang-muc': [],
      '/api/du-an/p1/anh-tuyen/so-sanh': {
        dotTruoc: BATCH_1,
        dotSau: BATCH_2,
        thongKe: { tongDong: 2, soCapKhop: 1, chiDotTruoc: 1, chiDotSau: 0, dungSaiMet: 50 },
        cap: [
          {
            khoa: 'KHOP:ph1:ph2',
            loai: 'FLYCAM',
            tenLoai: 'Ảnh flycam',
            trangThai: 'KHOP',
            lyTrinhM: 500,
            lyTrinh: 'Km0+500 – Km0+520',
            lechMet: 20,
            trai: PHOTO_1,
            phai: PHOTO_2,
          },
          {
            khoa: 'TRAI:ph9',
            loai: 'TOAN_TUYEN',
            tenLoai: 'Ảnh toàn tuyến',
            trangThai: 'CHI_DOT_TRUOC',
            lyTrinhM: 1000,
            lyTrinh: 'Km1+000 – Km2+000',
            lechMet: null,
            trai: { ...PHOTO_1, id: 'ph9', loai: 'TOAN_TUYEN', tenLoai: 'Ảnh toàn tuyến', lyTrinh: 'Km1+000 – Km2+000' },
            phai: null,
          },
        ],
      },
    });

    render(<DroneSurveyPage projectId="p1" initialTab="so-sanh" />);
    expect(await screen.findByLabelText('Đợt trước')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'So hai đợt' }));

    await waitFor(() => expect(server.calls.some((c) => c.url.startsWith('/api/du-an/p1/anh-tuyen/so-sanh?'))).toBe(true));
    expect(await screen.findByText('Khớp lý trình hai đợt')).toBeInTheDocument();
    expect(screen.getByText('Lệch tâm 20 m')).toBeInTheDocument();
    expect(screen.getByText('Đợt sau chưa có ảnh tại lý trình này.')).toBeInTheDocument();

    // Chuyển sang chế độ kéo so chồng lớp cho cặp khớp
    fireEvent.click(screen.getByRole('button', { name: 'Kéo so chồng lớp' }));
    const slider = await screen.findByRole('slider', { name: /Thanh kéo so hai đợt/ });
    fireEvent.change(slider, { target: { value: '75' } });
    expect((slider as HTMLInputElement).value).toBe('75');
  });
});
