// SX-8 (docs/73): màn hình chồng lớp và ghi chú trên bản vẽ. Chỗ khác do máy chủ giả lập trả.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { boxFromCorners, markTooSmall, overlayPair, pageNumber, percentBox } from '../../app/web/src/dossier/drawing-compare';
import { DrawingsTab } from '../../app/web/src/pages/DossierPage';
import { DrawingMarkup, DrawingOverlayCompare } from '../../app/web/src/pages/DrawingOverlay';
import { mockServer, type Handler } from './helpers';

vi.mock('../../app/web/src/pages/PdfPageCanvas', () => ({ PdfPageCanvas: ({ path, label }: { path: string; label: string }) => <div role="img" aria-label={label} data-duong-dan={path} /> }));

const REVS = [
  { id: 'r1', thuTu: 1, kyHieu: 'A', trangThai: 'DA_DUYET' },
  { id: 'r2', thuTu: 2, kyHieu: 'B', trangThai: 'DA_DUYET' },
];

const perms = (id: string, quyen: string[]) => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });

beforeEach(() => {
  setToken('token-thu');
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 1000, width: 1000, height: 1000, toJSON() { return {}; },
  } as DOMRect);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('SX-8: hàm thuần trên màn hình', () => {
  it('hộp theo phần trăm, khung từ hai góc, khung nhỏ, số trang và cặp phiên bản', () => {
    expect(percentBox(2500, 5000, 1000, 200)).toEqual({ left: '25%', top: '50%', width: '10%', height: '2%' });
    expect(boxFromCorners({ xPhanVan: 8000, yPhanVan: 1000 }, { xPhanVan: 2000, yPhanVan: 4000 })).toEqual({ xPhanVan: 2000, yPhanVan: 1000, rongPhanVan: 6000, caoPhanVan: 3000 });
    expect(markTooSmall('GHI_CHU', { rongPhanVan: 0, caoPhanVan: 0 })).toBe(false);
    expect(markTooSmall('KHUNG', { rongPhanVan: 49, caoPhanVan: 200 })).toBe(true);
    expect(markTooSmall('TO', { rongPhanVan: 50, caoPhanVan: 50 })).toBe(false);
    expect(markTooSmall('MUI_TEN', { rongPhanVan: 40, caoPhanVan: 40 })).toBe(true);
    expect(markTooSmall('MUI_TEN', { rongPhanVan: 50, caoPhanVan: 0 })).toBe(false);
    expect(pageNumber('0')).toBe(1);
    expect(pageNumber('12')).toBe(12);
    expect(pageNumber('900')).toBe(500);
    expect(pageNumber('abc')).toBe(1);
    expect(overlayPair([
      { id: 'a', thuTu: 1, kyHieu: 'A', trangThai: 'NHAP' },
      { id: 'b', thuTu: 2, kyHieu: 'B', trangThai: 'HUY' },
      { id: 'c', thuTu: 3, kyHieu: 'C', trangThai: 'NHAP' },
    ])).toEqual(['a', 'c']);
    expect(overlayPair(REVS)).toEqual(['r1', 'r2']);
    expect(overlayPair([{ id: 'a', thuTu: 1, kyHieu: 'A', trangThai: 'NHAP' }])).toBeNull();
  });
});

describe('SX-8: tô chỗ khác', () => {
  const open = () => {
    const summary = screen.getByText('So sánh chồng lớp (tô chỗ khác)');
    const box = summary.closest('details')!;
    box.open = true;
    fireEvent(box, new Event('toggle', { bubbles: true }));
  };

  it('chưa bấm thì chưa gọi máy chủ; mở ra thấy thêm, mất, dời và câu tệp gốc không bị sửa', async () => {
    const server = mockServer({
      '/api/ban-ve/bv1/so-sanh-pdf': {
        phienA: { id: 'r1', kyHieu: 'A', tenTep: 'a.pdf' },
        phienB: { id: 'r2', kyHieu: 'B', tenTep: 'b.pdf' },
        coLopChu: true,
        ghiChu: 'Thêm 1 chỗ, mất 1 chỗ, dời 1 chỗ. Tệp gốc không bị sửa.',
        tomTat: { them: 1, mat: 1, doi: 1 },
        trang: [{
          soTrang: 1,
          rong: 595,
          cao: 842,
          vung: [
            { loai: 'THEM', chu: 'COT MOI', xPhanVan: 1000, yPhanVan: 1000, rongPhanVan: 400, caoPhanVan: 200, tuXPhanVan: null, tuYPhanVan: null },
            { loai: 'MAT', chu: 'COT CU', xPhanVan: 2000, yPhanVan: 1500, rongPhanVan: 400, caoPhanVan: 200, tuXPhanVan: null, tuYPhanVan: null },
            { loai: 'DOI', chu: 'M200', xPhanVan: 5000, yPhanVan: 2000, rongPhanVan: 300, caoPhanVan: 200, tuXPhanVan: 1000, tuYPhanVan: 2000 },
          ],
        }],
      },
    });
    render(<DrawingOverlayCompare drawingId="bv1" revisions={REVS} />);
    expect(screen.queryByRole('button', { name: 'Tô chỗ khác' })).toBeNull();
    expect(server.calls.some((call) => call.url.includes('so-sanh-pdf'))).toBe(false);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Tô chỗ khác' }));
    expect(await screen.findByRole('img', { name: 'Thêm: COT MOI' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Mất: COT CU' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Dời: M200' })).toBeInTheDocument();
    expect(screen.getByText(/Tệp gốc không bị sửa/)).toBeInTheDocument();
    expect(server.calls.filter((call) => call.url.includes('so-sanh-pdf'))).toHaveLength(1);
  });

  it('GY-0033: các ô tô màu nằm trên hình bản vẽ mới; đổi được sang bản cũ để xem chữ đã mất', async () => {
    mockServer({
      '/api/ban-ve/bv1/so-sanh-pdf': {
        phienA: { id: 'r1', kyHieu: 'A', tepId: 'f1', tenTep: 'a.pdf' },
        phienB: { id: 'r2', kyHieu: 'B', tepId: 'f2', tenTep: 'b.pdf' },
        coLopChu: true,
        ghiChu: 'Thêm 0 chỗ, mất 1 chỗ, dời 0 chỗ. Tệp gốc không bị sửa.',
        tomTat: { them: 0, mat: 1, doi: 0 },
        trang: [{ soTrang: 1, rong: 595, cao: 842, vung: [{ loai: 'MAT', chu: 'COT CU', xPhanVan: 2000, yPhanVan: 1500, rongPhanVan: 400, caoPhanVan: 200, tuXPhanVan: null, tuYPhanVan: null }] }],
      },
    });
    render(<DrawingOverlayCompare drawingId="bv1" revisions={REVS} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Tô chỗ khác' }));
    expect(await screen.findByRole('img', { name: 'Hình bản vẽ phiên bản B, trang 1' })).toHaveAttribute('data-duong-dan', '/ban-ve/phien-ban/r2/tep/f2/xem');
    expect(screen.queryByRole('img', { name: 'Mất: COT CU' })).toBeNull(); // chữ đã mất chỉ tô trên bản cũ
    fireEvent.click(screen.getByRole('button', { name: 'Bản cũ (A): chỗ đã mất' }));
    expect(screen.getByRole('img', { name: 'Hình bản vẽ phiên bản A, trang 1' })).toHaveAttribute('data-duong-dan', '/ban-ve/phien-ban/r1/tep/f1/xem');
    expect(screen.getByRole('img', { name: 'Mất: COT CU' })).toBeInTheDocument();
  });

  it('không có lớp chữ thì hiện cảnh báo của máy chủ', async () => {
    mockServer({
      '/api/ban-ve/bv1/so-sanh-pdf': {
        phienA: { id: 'r1', kyHieu: 'A', tenTep: 'a.pdf' },
        phienB: { id: 'r2', kyHieu: 'B', tenTep: 'b.pdf' },
        coLopChu: false,
        ghiChu: 'Hai tệp PDF không có lớp chữ (có thể là bản quét). Phần mềm không tô chỗ khác khi không đọc được chữ. Tệp gốc không bị sửa.',
        tomTat: { them: 0, mat: 0, doi: 0 },
        trang: [],
      },
    });
    render(<DrawingOverlayCompare drawingId="bv1" revisions={REVS} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Tô chỗ khác' }));
    expect(await screen.findByText(/không có lớp chữ/)).toBeInTheDocument();
    expect(screen.getByText(/Tệp gốc không bị sửa/)).toBeInTheDocument();
  });
});

describe('SX-8: ghi chú và đánh dấu', () => {
  it('bấm ghi chú mở hộp thoại, gửi đúng chỗ, hiện ghi chú rồi xóa; khung quá nhỏ thì không gửi', async () => {
    let rows: { id: string; loai: string; mau: string; trang: number; xPhanVan: number; yPhanVan: number; rongPhanVan: number; caoPhanVan: number; x2PhanVan: number | null; y2PhanVan: number | null; noiDung: string | null; nguoiTao: string; xoaDuoc: boolean }[] = [];
    const server = mockServer({
      '/api/ban-ve/phien-ban/r1/danh-dau': () => ({ body: rows }),
      '/api/ban-ve/phien-ban/r1/tep': { tep: [], daBiThayThe: false },
      'POST /api/ban-ve/phien-ban/r1/danh-dau': ((init) => {
        const body = JSON.parse(String(init?.body)) as { loai: string; xPhanVan: number; yPhanVan: number; noiDung?: string };
        rows = [{
          id: 'm1', loai: body.loai, mau: 'VANG', trang: 1, xPhanVan: body.xPhanVan, yPhanVan: body.yPhanVan, rongPhanVan: 0, caoPhanVan: 0, x2PhanVan: null, y2PhanVan: null,
          noiDung: body.noiDung ?? null, nguoiTao: 'Kỹ thuật giả lập', xoaDuoc: true,
        }];
        return { status: 201, body: rows[0] };
      }) as Handler,
      'DELETE /api/danh-dau-ban-ve/m1': () => {
        rows = [];
        return { body: { daXoa: true } };
      },
    });
    const { unmount } = render(<DrawingMarkup revisionId="r1" label="A" canMark />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Vẽ khung' }));
    const layer = screen.getByRole('button', { name: 'Chọn góc thứ nhất trên bản vẽ' });
    fireEvent.click(layer, { clientX: 100, clientY: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Chọn góc còn lại trên bản vẽ' }), { clientX: 102, clientY: 102 });
    expect(await screen.findByText('Khung quá nhỏ. Hãy kéo rộng hơn.')).toBeInTheDocument();
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
    unmount();

    rows = [];
    render(<DrawingMarkup revisionId="r1" label="A" canMark />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm ghi chú' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chọn vị trí ghi chú trên bản vẽ' }), { clientX: 250, clientY: 250 });
    await screen.findByRole('dialog', { name: 'Ghi chú trên bản vẽ' });
    fireEvent.change(screen.getByLabelText('Nội dung ghi chú'), { target: { value: 'Kiểm tra trụ T3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ghi chú' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findAllByText('Kiểm tra trụ T3')).toHaveLength(2);
    const posted = server.calls.filter((call) => call.method === 'POST');
    expect(JSON.parse(String(posted[0]!.body))).toMatchObject({ loai: 'GHI_CHU', trang: 1, xPhanVan: 2500, yPhanVan: 2500, noiDung: 'Kiểm tra trụ T3' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa Ghi chú: Kiểm tra trụ T3' }));
    await waitFor(() => expect(server.calls.some((call) => call.method === 'DELETE' && call.url === '/api/danh-dau-ban-ve/m1')).toBe(true));
    await waitFor(() => expect(screen.queryAllByText('Kiểm tra trụ T3')).toHaveLength(0));
    confirm.mockRestore();
  });

  it('người chỉ xem không thấy công cụ thêm ghi chú', async () => {
    mockServer({
      '/api/ban-ve/phien-ban/r1/danh-dau': [],
      '/api/ban-ve/phien-ban/r1/tep': { tep: [], daBiThayThe: false },
    });
    render(<DrawingMarkup revisionId="r1" label="A" canMark={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' }));
    expect(await screen.findByText(/Bạn chỉ xem được ghi chú và đánh dấu/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thêm ghi chú' })).toBeNull();
  });
});

describe('SX-8: gắn vào trang bản vẽ', () => {
  const rev = (id: string, kyHieu: string, thuTu: number) => ({
    id, thuTu, kyHieu, loai: 'THIET_KE', trangThai: 'DA_DUYET', noiDungThayDoi: null, nguoiDuyet: 'Chủ đầu tư giả lập', vanBanDuyet: 'QĐ-01 (giả lập)', ngayDuyet: '2026-08-15T00:00:00.000Z', lyDoHuy: null, nguoiLapId: 'u-kt', lapLuc: '2026-08-10T02:00:00.000Z',
    nguoiLap: 'Kỹ thuật giả lập', nguoiGhiNhanDuyet: 'Chỉ huy giả lập', ghiNhanLuc: '2026-08-16T02:00:00.000Z', soTep: 1, laBanHienHanh: kyHieu === 'B', laBanHoanCongHienHanh: false, nguoiLapKhongTuDuyet: false,
  });
  const detail = { id: 'bv1', soHieu: 'KC-T2-01', ten: 'Bản vẽ giả lập', boMon: 'Kết cấu', hangMucId: null, banHienHanh: { kyHieu: 'B', loai: 'THIET_KE' }, banHoanCong: null, soBanChoDuyet: 0, nguoiLap: 'Kỹ thuật giả lập', phienBan: [rev('r1', 'A', 1), rev('r2', 'B', 2)], lichSu: [] };
  const flags = { phienBanId: 'r1', kyHieu: 'A', trangThaiSuDung: 'DANG_THI_CONG', nhanTrangThai: 'Đang thi công', daBiThayThe: false, thayBoi: null, canhBaoThayThe: '', tep: [], canhBao: [] };
  const routes = (me: unknown) => ({
    '/api/toi': me,
    '/api/du-an/p1/ban-ve': [{ id: 'bv1', soHieu: 'KC-T2-01', ten: 'Bản vẽ giả lập', boMon: 'Kết cấu', hangMucId: null, soPhienBan: 2, banHienHanh: null, banHoanCong: null, soBanChoDuyet: 0 }],
    '/api/ban-ve/bv1': detail,
    '/api/du-an/p1/hang-muc': [],
    '/api/tep': [],
    '/api/ban-ve/phien-ban/r1/tep': flags,
    '/api/ban-ve/phien-ban/r2/tep': { ...flags, phienBanId: 'r2', kyHieu: 'B' },
    '/api/ban-ve/phien-ban/r1/danh-dau': [],
    '/api/ban-ve/phien-ban/r2/danh-dau': [],
  });

  it('hai lối vào hiện trên trang bản vẽ và chưa mở thì chưa gọi so sánh hay đánh dấu', async () => {
    const server = mockServer(routes(perms('u-kt', ['BAN_VE_SUA'])));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    expect(await screen.findByText('So sánh hai phiên bản (đặt cạnh nhau)')).toBeInTheDocument();
    expect(screen.getByText('So sánh chồng lớp (tô chỗ khác)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' })).toBeInTheDocument();
    expect(server.calls.some((call) => call.url.includes('so-sanh-pdf') || call.url.includes('danh-dau'))).toBe(false);
  });

  it('sau khi biết người chỉ xem thì không hiện công cụ thêm ghi chú', async () => {
    const server = mockServer(routes(perms('u-xem', [])));
    render(<DrawingsTab projectId="p1" itemId="bv1" />);
    await screen.findByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' });
    await waitFor(() => expect(server.calls.some((call) => call.url === '/api/toi')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Ghi chú và đánh dấu trên phiên bản A' }));
    expect(await screen.findByText(/Bạn chỉ xem được ghi chú và đánh dấu/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thêm ghi chú' })).toBeNull();
  });
});
