// M13-9b (docs/49 mục 4.9, 21): mục "Chưa có đơn giá" ở thẻ Sổ chi phí — công nhân, máy có giờ trên thẻ chấm công đã duyệt mà chưa có
// đơn giá nội bộ (chưa vào sổ), gộp theo người/máy, bấm ra thẻ; kế toán bấm Ghi bù. Bút toán chấm công, ca máy bấm ra thẻ chấm công.
// Không có số tiền ở mục này. Dữ liệu đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { groupMissingRates, sourceHref, type MissingRateRow } from '../../app/web/src/cost/model';
import { MissingRates } from '../../app/web/src/pages/CostPage';
import { mockServer } from './helpers';

const role = (quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro: 'KE_TOAN', duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const ROWS: MissingRateRow[] = [
  { loai: 'MAY', theChamCongId: 't2', ngay: '2026-11-11T00:00:00.000Z', doiTuongId: 'm1', ma: 'MAY-GL-01', ten: 'Máy đào giả lập', nhom: 'Máy đào', gio: 7 },
  { loai: 'CONG_NHAN', theChamCongId: 't2', ngay: '2026-11-11T00:00:00.000Z', doiTuongId: 'c1', ma: 'CN-GL-02', ten: 'Công nhân giả lập', nhom: 'Thợ hàn bậc 3', gio: 8 },
  { loai: 'CONG_NHAN', theChamCongId: 't1', ngay: '2026-11-10T00:00:00.000Z', doiTuongId: 'c1', ma: 'CN-GL-02', ten: 'Công nhân giả lập', nhom: 'Thợ hàn bậc 3', gio: 4.5 },
];

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M13-9b: chưa có đơn giá, ghi bù', () => {
  it('hàm thuần: gộp theo người/máy (số thẻ, tổng giờ, ngày sớm nhất trỏ về thẻ đó), công nhân trước máy; bút toán chấm công, ca máy ra thẻ chấm công', () => {
    expect(groupMissingRates(ROWS)).toEqual([
      { loai: 'CONG_NHAN', doiTuongId: 'c1', ma: 'CN-GL-02', ten: 'Công nhân giả lập', nhom: 'Thợ hàn bậc 3', soThe: 2, gio: 12.5, tuNgay: '2026-11-10', theDau: 't1' },
      { loai: 'MAY', doiTuongId: 'm1', ma: 'MAY-GL-01', ten: 'Máy đào giả lập', nhom: 'Máy đào', soThe: 1, gio: 7, tuNgay: '2026-11-11', theDau: 't2' },
    ]);
    expect(sourceHref({ nguon: 'CHAM_CONG', maNguon: 't1/l1' }, 'p1')).toBe('cham-cong/t1');
    expect(sourceHref({ nguon: 'CA_MAY', maNguon: 't1/l2' }, 'p1')).toBe('cham-cong/t1');
  });

  it('kế toán thấy danh sách và bấm Ghi bù; xong thì báo số bút toán và tải lại danh sách', async () => {
    let done = false;
    const onWritten = vi.fn();
    const s = mockServer({
      '/api/toi': role(['CHI_PHI_XEM', 'CHI_PHI_GHI']),
      '/api/du-an/p1/chi-phi/thieu-don-gia': () => ({ body: done ? [] : ROWS }),
      'POST /api/du-an/p1/chi-phi/thieu-don-gia/ghi-bu': () => {
        done = true;
        return { status: 201, body: { soThe: 2, soButToanGhiBu: 3, conThieuDonGia: 0 } };
      },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<MissingRates projectId="p1" canWrite onWritten={onWritten} />);
    const table = await screen.findByRole('table', { name: 'Công nhân, máy chưa có đơn giá' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('CN-GL-02 Công nhân giả lập')).toBeInTheDocument();
    expect(within(rows[0]).getByText('12,5')).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '#/cham-cong/t1');
    expect(screen.getByText('Chưa có đơn giá (2)')).toBeInTheDocument();
    expect(table.textContent).not.toMatch(/đồng|Số tiền/);
    fireEvent.click(screen.getByRole('button', { name: 'Ghi bù' }));
    expect(await screen.findByText(/Đã ghi bù 3 bút toán/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('table', { name: 'Công nhân, máy chưa có đơn giá' })).toBeNull());
    expect(onWritten).toHaveBeenCalled();
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('không có quyền ghi thì không có nút Ghi bù; máy chủ từ chối hoặc danh sách trống thì mục ẩn', async () => {
    mockServer({ '/api/toi': role(['CHI_PHI_XEM']), '/api/du-an/p1/chi-phi/thieu-don-gia': ROWS });
    const view = render(<MissingRates projectId="p1" canWrite={false} onWritten={() => {}} />);
    await screen.findByRole('table', { name: 'Công nhân, máy chưa có đơn giá' });
    expect(screen.queryByRole('button', { name: 'Ghi bù' })).toBeNull();
    view.unmount();
    vi.unstubAllGlobals();
    const s = mockServer({ '/api/toi': role([]), '/api/du-an/p1/chi-phi/thieu-don-gia': () => ({ status: 403, body: { message: 'Không có quyền.' } }) });
    const { container } = render(<MissingRates projectId="p1" canWrite={false} onWritten={() => {}} />);
    await waitFor(() => expect(s.calls.some((c) => c.url === '/api/du-an/p1/chi-phi/thieu-don-gia')).toBe(true));
    expect(container.textContent).toBe('');
  });
});
