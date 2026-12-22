// SX-6b (docs/43 mục SX-6; docs/73): màn hình mức sẵn sàng hồ sơ thanh toán — giao diện chỉ hiện số máy chủ tính,
// dòng quá hạn có chữ (không chỉ màu), bấm mở kỳ thanh toán, lọc theo dự án, mục menu theo quyền đọc của máy chủ.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import { averageText, DossierReadinessPage, holderText, type ReadinessBoard } from '../../app/web/src/pages/DossierReadinessPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const board: ReadinessBoard = {
  ngayTinh: '2026-12-10T03:00:00.000Z',
  cauHinh: { soNgayXetTrungBinh: 180 },
  tongHop: { tongKy: 2, kyDuHoSo: 1, kyThieuHoSo: 1, kyQuaHan: 1 },
  trungBinh: { trinhDenDuyet: { soNgay: 2.5, soKy: 4 }, guiDenChapNhan: { soNgay: null, soKy: 0 }, cuoiKyDenGui: { soNgay: 12, soKy: 3 } },
  ky: [
    {
      kyId: 'k1',
      duAn: { id: 'p1', ma: 'DA01', ten: 'Dự án giả lập' },
      hopDong: { id: 'c1', so: 'HĐ-01', chieu: 'NHAN_THAU' },
      soKy: 3,
      tuNgay: '2026-10-01',
      denNgay: '2026-10-31',
      trangThai: 'CHO_DUYET',
      khau: 'Chờ duyệt nội bộ',
      duHoSo: false,
      thieu: ['Bảng xác định khối lượng', 'Biên bản nghiệm thu'],
      soTaiLieuBatBuoc: 4,
      dangGiu: { vaiTro: 'Người duyệt cấp 1', nguoi: ['Người duyệt A', 'Người duyệt B'], soNguoiKhac: 2 },
      batDauGiu: '2026-11-20T00:00:00.000Z',
      soNgayGiu: 20,
      han: '2026-11-23',
      nguonHan: 'CAU_HINH',
      quaHan: true,
      soNgayQuaHan: 17,
    },
    {
      kyId: 'k2',
      duAn: { id: 'p1', ma: 'DA01', ten: 'Dự án giả lập' },
      hopDong: { id: 'c1', so: 'HĐ-01', chieu: 'NHAN_THAU' },
      soKy: 4,
      tuNgay: '2026-11-01',
      denNgay: '2026-11-30',
      trangThai: 'NHAP',
      khau: 'Đang lập hồ sơ',
      duHoSo: true,
      thieu: [],
      soTaiLieuBatBuoc: 4,
      dangGiu: { vaiTro: 'Người lập kỳ', nguoi: ['Người lập C'], soNguoiKhac: 0 },
      batDauGiu: '2026-11-30T00:00:00.000Z',
      soNgayGiu: 10,
      han: null,
      nguonHan: null,
      quaHan: false,
      soNgayQuaHan: 0,
    },
  ],
  ghiChu: 'Quá hạn tính theo ngưỡng cấu hình của bảng (mặc định hợp lý, không phải quy định).',
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-6b: hàm hiển thị, đường dẫn và menu', () => {
  it('chỉ đổi cách viết số máy chủ trả; tên người giữ kèm số người khác', () => {
    expect(averageText({ soNgay: 2.5, soKy: 4 })).toBe('2,5 ngày');
    expect(averageText({ soNgay: null, soKy: 0 })).toBe('Chưa có số liệu');
    expect(holderText({ vaiTro: 'x', nguoi: ['A', 'B'], soNguoiKhac: 2 })).toBe('A, B và 2 người khác');
    expect(holderText({ vaiTro: 'x', nguoi: [], soNguoiKhac: 0 })).toBe('—');
  });

  it('đường dẫn trang; mục menu chỉ hiện với người có quyền đọc bảng của máy chủ, ẩn với tài khoản ngoài', () => {
    expect(parseRoute('#/muc-san-sang-ho-so')).toEqual({ page: 'muc-san-sang-ho-so' });
    const ids = (quyen: string[]) => visibleMenu({ vaiTro: [{ vaiTro: 'X', duAnId: 'p1', quyen }] }).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(['THANH_TOAN_DUYET'])).toContain('muc-san-sang-ho-so');
    expect(ids(['DIEU_HANH_XEM'])).toContain('muc-san-sang-ho-so');
    expect(ids(['DU_AN_XEM'])).not.toContain('muc-san-sang-ho-so');
    expect(visibleMenu({ taiKhoanNgoai: true, vaiTro: [{ vaiTro: 'THAU_PHU', duAnId: 'p1', quyen: ['THANH_TOAN_LAP'] }] }).flatMap((g) => g.items.map((i) => i.id))).not.toContain('muc-san-sang-ho-so');
  });
});

describe('SX-6b: màn hình bảng', () => {
  it('hiện tổng hợp, thiếu gì, ai giữ; dòng quá hạn có chữ; bấm mở kỳ; lọc theo dự án gọi lại máy chủ', async () => {
    const server = mockServer({
      '/api/du-an': [{ id: 'p1', code: 'DA01', name: 'Dự án giả lập' }],
      '/api/muc-san-sang-ho-so': board,
    });
    render(<DossierReadinessPage />);
    const table = await screen.findByRole('table', { name: /Mức sẵn sàng hồ sơ/ });
    const rows = within(table).getAllByRole('row');
    // Giữ đúng thứ tự máy chủ trả (quá hạn lên đầu).
    expect(rows[1]).toHaveTextContent('Kỳ 3 — HĐ HĐ-01');
    expect(within(rows[1]!).getByText('Quá hạn 17 ngày')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Thiếu 2/4')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Bảng xác định khối lượng')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Người duyệt A, Người duyệt B và 2 người khác')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('link', { name: 'Kỳ 3 — HĐ HĐ-01' })).toHaveAttribute('href', '#/thanh-toan/k1/ho-so'); // GY-0034: kỳ còn thiếu mở thẳng thẻ Hồ sơ
    expect(within(rows[2]!).getByText('Đủ hồ sơ')).toBeInTheDocument();
    expect(within(rows[2]!).queryByText(/Quá hạn/)).toBeNull();
    expect(within(rows[2]!).getByText('Không xét')).toBeInTheDocument();
    expect(screen.getByText('2,5 ngày')).toBeInTheDocument();
    expect(screen.getByText('Chưa có số liệu')).toBeInTheDocument();
    expect(screen.getByText(/không phải quy định/)).toBeInTheDocument();
    expect(screen.queryByText(/đ$|VNĐ|₫/)).toBeNull();

    await waitFor(() => expect(screen.getByRole('option', { name: 'DA01 — Dự án giả lập' })).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^Dự án/), { target: { value: 'p1' } });
    await waitFor(() => expect(server.calls.some((c) => c.url === '/api/muc-san-sang-ho-so?duAnId=p1')).toBe(true));
  });

  it('không có kỳ nào đang mở', async () => {
    mockServer({
      '/api/du-an': [],
      '/api/muc-san-sang-ho-so': { ...board, ky: [], tongHop: { tongKy: 0, kyDuHoSo: 0, kyThieuHoSo: 0, kyQuaHan: 0 } },
    });
    render(<DossierReadinessPage />);
    expect(await screen.findByText('Không có kỳ thanh toán nào đang mở.')).toBeInTheDocument();
  });
});
