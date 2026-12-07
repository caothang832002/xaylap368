// GD-11 (docs/60 mục 15.7): hàng chỉ số chính dùng chung — tối đa 4 thẻ, thẻ liên kết / nút / tĩnh, số bị che, màu theo sắc thái.
import { fireEvent, render, screen } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { HEADLINE_MAX, HeadlineRow, HeadlineStat, headlineAccentForTone } from '../../app/web/src/components/ui';
import { TodayPage } from '../../app/web/src/pages/TodayPage';
import { mockServer } from './helpers';

const TODAY = {
  kpi: { quaHan: 2, denHanHomNay: 0, choToiXuLy: 1, nhacHanChuaDoc: 0 },
  muc: [],
  nhom: { TOI_LAM: [], TOI_DUYET: [], TOI_GIAO: [], TOI_THEO_DOI: [] },
  loiNguon: [],
  keHoachTuan: { coPhanHe: false, ghiChu: null, tu: '2026-12-07T00:00:00.000Z', den: '2026-12-13T00:00:00.000Z', keHoach: [] },
  banTinSang: { coPhanHe: false, ghiChu: null },
  duAnGanDay: [],
  lamNhanh: [],
  duAnDangChon: null,
  ghiChuLamNhanh: null,
  nhacHan: { chuaDoc: 0, muc: [] },
};

beforeEach(() => {
  localStorage.clear();
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => vi.restoreAllMocks());

describe('GD-11: HeadlineRow, HeadlineStat', () => {
  it('hàng chỉ hiện tối đa 4 thẻ', () => {
    const { container } = render(
      <HeadlineRow label="Chỉ số thử">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <HeadlineStat key={n} label={`Thẻ ${n}`} value={n} icon={<FileText />} accent="tim" />
        ))}
      </HeadlineRow>,
    );
    expect(HEADLINE_MAX).toBe(4);
    expect(screen.getByRole('group', { name: 'Chỉ số thử' })).toBeTruthy();
    expect(container.querySelectorAll('.tq-dau-the')).toHaveLength(4);
    expect(screen.queryByText('Thẻ 5')).toBeNull();
  });

  it('thẻ có href là liên kết, có onClick là nút, không có thì tĩnh; nhãn đọc mặc định có số', () => {
    const click = vi.fn();
    render(
      <HeadlineRow>
        <HeadlineStat label="Liên kết" value="12" icon={<FileText />} accent="lam" href="#/nhac-han" />
        <HeadlineStat label="Nút" value={3} icon={<FileText />} accent="cam" onClick={click} />
        <HeadlineStat label="Tĩnh" value={0} icon={<FileText />} accent="luc" />
      </HeadlineRow>,
    );
    expect(screen.getByRole('link', { name: 'Liên kết: 12' })).toHaveAttribute('href', '#/nhac-han');
    fireEvent.click(screen.getByRole('button', { name: 'Nút: 3' }));
    expect(click).toHaveBeenCalledOnce();
    const still = screen.getByRole('group', { name: 'Tĩnh: 0' });
    expect(still).toHaveClass('tq-dau-tinh');
    expect(still).toHaveClass('tq-dau-luc');
  });

  it('số null hiện gạch, nhãn đọc "không được xem"; lớp thêm giữ nguyên', () => {
    render(<HeadlineStat label="Chi phí" value={null} icon={<FileText />} accent="xam" className="bo-cuc-chi-may-tinh" />);
    const card = screen.getByRole('group', { name: 'Chi phí: không được xem' });
    expect(card).toHaveTextContent('—');
    expect(card).toHaveClass('bo-cuc-chi-may-tinh');
  });

  it('đổi sắc thái trạng thái sang màu vòng biểu tượng', () => {
    expect(headlineAccentForTone('loi')).toBe('do');
    expect(headlineAccentForTone('cho')).toBe('cam');
    expect(headlineAccentForTone('dat')).toBe('luc');
    expect(headlineAccentForTone('tin')).toBe('lam');
    expect(headlineAccentForTone('nhap')).toBe('xam');
    expect(headlineAccentForTone(undefined)).toBe('tim');
  });
});

describe('GD-11: trang Hôm nay dùng hàng chỉ số chính', () => {
  it('bốn thẻ lớn ở đầu, màu theo số; lựa chọn trang đầu gập ở cuối trang', async () => {
    mockServer({
      'GET /api/trang-dau': { trang: 'HOM_NAY', macDinh: true, doiDuoc: true, luaChon: ['HOM_NAY', 'TONG_QUAN'] },
      'GET /api/hom-nay': TODAY,
      'GET /api/cuoc-hop': [],
    });
    const { container } = render(<TodayPage projectId={null} />);
    const row = await screen.findByRole('group', { name: 'Bốn chỉ số chính' });
    const cards = row.querySelectorAll('.tq-dau-the');
    expect(cards).toHaveLength(4);
    expect(screen.getByRole('button', { name: /^Quá hạn: 2/ })).toHaveClass('tq-dau-do');
    expect(screen.getByRole('button', { name: /^Đến hạn hôm nay: 0/ })).toHaveClass('tq-dau-luc');
    expect(screen.getByRole('link', { name: /^Nhắc hạn chưa đọc: 0/ })).toHaveAttribute('href', '#/nhac-han');
    // Hàng chỉ số đứng trước mọi thẻ nội dung khác của trang.
    const firstCard = container.querySelector('section .ui-the');
    expect(firstCard && row.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const select = await screen.findByLabelText('Trang đầu sau đăng nhập');
    const details = select.closest('details');
    expect(details).not.toBeNull();
    expect(details).toHaveTextContent('Cài đặt trang đầu');
    expect(details!.open).toBe(false);
  });
});
