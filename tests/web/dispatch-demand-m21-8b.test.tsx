// M21-8b (docs/54 mục 4.9 gạch cuối; kiểm thử M21 số 14): bảng điều phối M13 có hàng "nhu cầu" theo tuần dưới mỗi loại máy và ở đầu
// bảng tổ đội; tuần thiếu tô đỏ kèm dự án thiếu. Số do máy chủ tính; giao diện chỉ hiển thị. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { todayVietnam } from '../../app/web/src/diary/model';
import { addDays, demandCellHasData, demandCellText, weekStart, type BoardDemand, type DemandCell } from '../../app/web/src/machines/dispatch';
import { formatQuantity } from '../../app/web/src/format';
import { DispatchPage } from '../../app/web/src/pages/DispatchPage';
import { mockServer } from './helpers';

const EQUIPMENT = { id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'PHONG_THIET_BI', duAnId: null, quyen: ['DU_AN_XEM', 'MAY_SUA', 'DIEU_PHOI_SUA'] }], quyenCapRieng: [] };
const machine = (id: string, ma: string, loaiMay: string) => ({ id, ma, ten: `${loaiMay} giả lập`, loaiMay, trangThai: 'SAN_SANG', soHuu: 'CUA_368', cachDo: 'GIO_MAY' });
const cell = (tuNgay: string, change: Partial<DemandCell> = {}): DemandCell => ({ tuNgay, nhuCau: '0.0000', coThe: '0.0000', thieu: '0.0000', coThieu: false, thieuTheoDuAn: [], ...change });

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M21-8b: chữ ô nhu cầu', () => {
  it('cần – có, thêm phần thiếu và dự án thiếu; tuần trống nhận ra được', () => {
    const short = cell('2026-12-07', { nhuCau: '14.4000', coThe: '0.0000', thieu: '14.4000', coThieu: true, thieuTheoDuAn: [{ duAnId: 'p1', maDuAn: 'DA-GL-01', thieu: '9.6000' }, { duAnId: 'p2', maDuAn: null, thieu: '4.8000' }] });
    expect(demandCellText(short, 'giờ', formatQuantity)).toBe('Cần 14,4 giờ · có 0 · thiếu 14,4 (DA-GL-01 9,6, dự án khác 4,8)');
    expect(demandCellText(cell('2026-12-07', { nhuCau: '2.4000', coThe: '48.0000' }), 'giờ', formatQuantity)).toBe('Cần 2,4 giờ · có 48');
    expect([demandCellHasData(cell('2026-12-07')), demandCellHasData(cell('2026-12-07', { coThe: '48.0000' }))]).toEqual([false, true]);
  });
});

describe('M21-8b: hàng nhu cầu trên bảng điều phối', () => {
  const start = weekStart(todayVietnam());
  const w2 = addDays(start, 7);
  const demand: BoardDemand = {
    tuNgay: start, soTuan: 2, tuan: [start, w2], nhan: 'Nhu cầu theo kế hoạch sản lượng đã duyệt × định mức nội bộ (M21).', duAnDaTinh: [], vuotGioiHan: false,
    may: [
      { loaiMay: 'Máy đào', donVi: 'GIO', tuan: [cell(start, { nhuCau: '40.0000', coThe: '32.0000', thieu: '8.0000', coThieu: true, thieuTheoDuAn: [{ duAnId: 'p1', maDuAn: 'DA-GL-01', thieu: '8.0000' }] }), cell(w2, { nhuCau: '10.0000', coThe: '48.0000' })] },
      { loaiMay: 'Cần cẩu', donVi: 'GIO', tuan: [cell(start, { nhuCau: '16.0000', thieu: '16.0000', coThieu: true, thieuTheoDuAn: [{ duAnId: 'p2', maDuAn: 'DA-GL-02', thieu: '16.0000' }] }), cell(w2)] },
    ],
    nhanCong: { donVi: 'CONG', tuan: [cell(start, { nhuCau: '31.2500', coThe: '25.0000', thieu: '6.2500', coThieu: true, thieuTheoDuAn: [{ duAnId: 'p1', maDuAn: 'DA-GL-01', thieu: '6.2500' }] }), cell(w2, { nhuCau: '5.0000', coThe: '25.0000' })] },
  };
  const routes = (extra: Record<string, unknown> = {}) => ({
    '/api/toi': EQUIPMENT,
    '/api/cau-hinh-may-thi-cong': { soTuanDieuPhoi: 2 },
    '/api/dieu-dong': { dieuDong: [] },
    '/api/may': [machine('m1', 'MD-01', 'Máy đào'), machine('m4', 'ML-04', 'Máy lu')],
    '/api/may-tong-quan': { kpi: {}, may: [], ghiChu: '' },
    '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }],
    '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', dangDung: true }],
    '/api/dieu-phoi/nhu-cau': demand,
    ...extra,
  });

  it('M21 số 14: dưới loại máy có hàng nhu cầu theo tuần (mỗi ô 7 ngày), tuần thiếu tô đỏ; loại máy không có trên bảng báo riêng', async () => {
    const s = mockServer(routes());
    render(<DispatchPage />);
    const grid = await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    const row = await within(grid).findByRole('rowheader', { name: 'Nhu cầu Máy đào (giờ)' });
    const cells = within(row.closest('tr')!).getAllByRole('cell');
    expect(cells).toHaveLength(2);
    expect(cells[0]).toHaveAttribute('colspan', '7');
    expect(cells[0]).toHaveClass('ui-dp-thieu');
    expect(cells[0]).toHaveTextContent('Cần 40 giờ · có 32 · thiếu 8 (DA-GL-01 8)');
    expect(cells[1]).not.toHaveClass('ui-dp-thieu');
    expect(cells[1]).toHaveTextContent('Cần 10 giờ · có 48');
    // Hàng nhu cầu nằm ngay dưới tên nhóm, trước các máy; nhóm không có nhu cầu (Máy lu) không có hàng.
    expect(within(grid).queryByRole('rowheader', { name: /Nhu cầu Máy lu/ })).toBeNull();
    // Cần cẩu không có máy nào trên bảng: báo riêng dưới bảng.
    expect(screen.getByText(/Loại máy có nhu cầu nhưng không có máy trên bảng/)).toBeInTheDocument();
    expect(screen.getByText(/Cần cẩu: tuần .* Cần 16 giờ · có 0 · thiếu 16 \(DA-GL-02 16\)/)).toBeInTheDocument();
    // Điện thoại: danh sách tuần thiếu.
    const phone = screen.getByRole('list', { name: 'Tuần thiếu nguồn lực' });
    expect(within(phone).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Máy đào: Cần 40 giờ'),
      expect.stringContaining('Cần cẩu: Cần 16 giờ'),
    ]);
    expect(s.calls.find((c) => c.url.startsWith('/api/dieu-phoi/nhu-cau'))!.url).toBe(`/api/dieu-phoi/nhu-cau?tuNgay=${start}&soTuan=2`);
    // Lọc dự án thì tải lại nhu cầu của dự án đó.
    fireEvent.change(screen.getByLabelText('Dự án'), { target: { value: 'p1' } });
    await waitFor(() => expect(s.calls.some((c) => c.url === `/api/dieu-phoi/nhu-cau?tuNgay=${start}&soTuan=2&duAnId=p1`)).toBe(true));
  });

  it('M21 số 14: bảng tổ đội có hàng nhu cầu nhân công ở đầu; máy chủ từ chối thì bảng vẫn hiện, không có hàng nhu cầu', async () => {
    mockServer(routes());
    render(<DispatchPage />);
    await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    fireEvent.change(screen.getByLabelText('Bảng'), { target: { value: 'TO_DOI' } });
    const grid = await screen.findByRole('table', { name: /Bảng điều phối tổ đội/ });
    const row = await within(grid).findByRole('rowheader', { name: 'Nhu cầu nhân công (công)' });
    expect(within(row.closest('tr')!).getAllByRole('cell')[0]).toHaveTextContent('Cần 31,25 công · có 25 · thiếu 6,25 (DA-GL-01 6,25)');
    expect(within(grid).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Nhu cầu nhân công (công)', 'TO-01 – Tổ sắt giả lập']);
  });

  it('máy chủ từ chối (403) thì bảng điều phối vẫn hiện bình thường, không có hàng nhu cầu', async () => {
    mockServer(routes({ '/api/dieu-phoi/nhu-cau': () => ({ status: 403, body: { message: 'Bạn không có quyền xem nhu cầu nguồn lực.' } }) }));
    render(<DispatchPage />);
    const grid = await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    await waitFor(() => expect(within(grid).getByRole('link', { name: /MD-01/ })).toBeInTheDocument());
    expect(within(grid).queryByRole('rowheader', { name: /^Nhu cầu/ })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Tuần thiếu nguồn lực' })).toBeNull();
  });
});
