// SX-6c (docs/43 mục SX-6; docs/73): gói hồ sơ nghiệm thu trên bảng mức sẵn sàng hồ sơ — biên bản M3 chờ ký: còn thiếu vai trò
// nào, ai giữ, chờ bao lâu, quá hạn (có chữ, không chỉ màu); bấm mở biên bản. Giao diện chỉ hiện số máy chủ tính.
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { DossierReadinessPage, type ReadinessBoard } from '../../app/web/src/pages/DossierReadinessPage';
import { mockServer } from './helpers';

const base: ReadinessBoard = {
  ngayTinh: '2026-12-10T03:00:00.000Z',
  cauHinh: { soNgayXetTrungBinh: 180 },
  tongHop: { tongKy: 0, kyDuHoSo: 0, kyThieuHoSo: 0, kyQuaHan: 0 },
  trungBinh: { trinhDenDuyet: { soNgay: null, soKy: 0 }, guiDenChapNhan: { soNgay: null, soKy: 0 }, cuoiKyDenGui: { soNgay: null, soKy: 0 } },
  ky: [],
  ghiChu: 'Vai trò ký biên bản nghiệm thu theo cấu hình của dự án (PL-15, CHUA-DOI-CHIEU).',
};

const withAcceptance: ReadinessBoard = {
  ...base,
  nghiemThu: {
    tongHop: { tongBienBan: 2, bienBanQuaHan: 1 },
    bienBan: [
      {
        bienBanId: 'bb1',
        duAn: { id: 'p1', ma: 'DA01', ten: 'Dự án giả lập' },
        hopDong: { id: 'c1', so: 'HĐ-01' },
        so: 'BB-07',
        phienBan: 2,
        loai: 'GIAI_DOAN',
        ngay: '2026-11-20',
        lanTrinh: 1,
        daKy: ['Chỉ huy trưởng'],
        conThieu: ['Tư vấn giám sát', 'Chủ đầu tư'],
        dangGiu: { vaiTro: 'Người ký còn thiếu', nguoi: ['Tư vấn giả lập (tư vấn giám sát)'], soNguoiKhac: 0 },
        batDauGiu: '2026-12-01T00:00:00.000Z',
        soNgayGiu: 9,
        han: '2026-12-06',
        quaHan: true,
        soNgayQuaHan: 4,
      },
      {
        bienBanId: 'bb2',
        duAn: { id: 'p1', ma: 'DA01', ten: 'Dự án giả lập' },
        hopDong: { id: 'c1', so: 'HĐ-01' },
        so: 'BB-08',
        phienBan: 1,
        loai: 'CONG_VIEC',
        ngay: '2026-12-08',
        lanTrinh: 2,
        daKy: [],
        conThieu: ['Chỉ huy trưởng'],
        dangGiu: { vaiTro: 'Người ký còn thiếu', nguoi: [], soNguoiKhac: 0 },
        batDauGiu: '2026-12-09T00:00:00.000Z',
        soNgayGiu: 1,
        han: '2026-12-14',
        quaHan: false,
        soNgayQuaHan: 0,
      },
    ],
  },
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  setToken(null);
});

describe('SX-6c: gói hồ sơ nghiệm thu trên bảng mức sẵn sàng hồ sơ', () => {
  it('hiện biên bản chờ ký theo thứ tự máy chủ: còn thiếu ai ký, người giữ, quá hạn có chữ; bấm mở biên bản', async () => {
    mockServer({ '/api/du-an': [], '/api/muc-san-sang-ho-so': withAcceptance });
    render(<DossierReadinessPage />);
    const table = await screen.findByRole('table', { name: 'Biên bản nghiệm thu đang chờ ký' });
    const rows = within(table).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('BB-07 (bản 2)');
    expect(rows[1]).toHaveTextContent('Giai đoạn · HĐ HĐ-01 · DA01 — Dự án giả lập');
    expect(within(rows[1]!).getByText('Còn thiếu: Tư vấn giám sát, Chủ đầu tư')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Đã ký: Chỉ huy trưởng')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Tư vấn giả lập (tư vấn giám sát)')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Quá hạn 4 ngày')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('link', { name: 'BB-07 (bản 2)' })).toHaveAttribute('href', '#/nghiem-thu/bb1');
    expect(within(rows[2]!).queryByText(/Quá hạn/)).toBeNull();
    expect(within(rows[2]!).getByText('—')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Lần trình ký 2')).toBeInTheDocument();
    expect(screen.getByText('Biên bản nghiệm thu chờ ký (2, quá hạn 1)')).toBeInTheDocument();
    expect(screen.getByText(/PL-15, CHUA-DOI-CHIEU/)).toBeInTheDocument();
  });

  it('không có biên bản chờ ký thì báo trống; máy chủ chưa có phần nghiệm thu thì không hiện thẻ', async () => {
    mockServer({ '/api/du-an': [], '/api/muc-san-sang-ho-so': { ...base, nghiemThu: { tongHop: { tongBienBan: 0, bienBanQuaHan: 0 }, bienBan: [] } } });
    const view = render(<DossierReadinessPage />);
    expect(await screen.findByText('Không có biên bản nghiệm thu nào đang chờ ký.')).toBeInTheDocument();
    view.unmount();
    mockServer({ '/api/du-an': [], '/api/muc-san-sang-ho-so': base });
    render(<DossierReadinessPage />);
    expect(await screen.findByText('Không có kỳ thanh toán nào đang mở.')).toBeInTheDocument();
    expect(screen.queryByText(/Biên bản nghiệm thu chờ ký/)).toBeNull();
  });
});
