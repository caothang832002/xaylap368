// SX-13: màn dấu vết hồ sơ — lọc nhóm, giờ Việt Nam, ô trống. Dữ liệu giả lập.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { filterTrail, formatTrailTime, trailPath, type TrailRow } from '../../app/web/src/audit/trail';
import { setToken } from '../../app/web/src/api';
import { DossierTrailPage } from '../../app/web/src/pages/DossierTrailPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const ROWS: TrailRow[] = [
  { id: '1', luc: '2026-10-05T02:30:00.000Z', nguoi: 'Hệ thống', nhom: 'SUA', hanhDong: 'TAO', nhan: 'Tạo', moTa: null },
  { id: '2', luc: '2026-10-05T03:00:00.000Z', nguoi: 'Người duyệt giả lập', nhom: 'DUYET', hanhDong: 'DUYET', nhan: 'Duyệt', moTa: 'Ý kiến: Đồng ý giả lập' },
  { id: '3', luc: '2026-10-05T04:00:00.000Z', nguoi: 'Không rõ người', nhom: 'KY', hanhDong: 'KIEM_CHU_KY', nhan: 'Kiểm chữ ký', moTa: null },
];

const VIEW = {
  loai: 'nghiem-thu',
  id: 'bb1',
  loaiNhan: 'Biên bản nghiệm thu',
  tieuDe: 'Biên bản nghiệm thu BB-GL',
  duAnId: 'p1',
  chiXem: true,
  conNua: false,
  dong: ROWS,
};

beforeEach(() => setToken('gia-lap'));
afterEach(() => {
  setToken(null);
});

describe('SX-13: đường dẫn và lọc dấu vết', () => {
  it('địa chỉ và giờ Việt Nam', () => {
    expect(trailPath('nghiem-thu', 'bb1')).toBe('dau-vet/nghiem-thu/bb1');
    expect(parseRoute('#/dau-vet/nghiem-thu/bb1')).toEqual({ page: 'dau-vet-ho-so', loai: 'nghiem-thu', id: 'bb1' });
    expect(parseRoute('#/dau-vet/tai-lieu/d1?x=1')).toEqual({ page: 'dau-vet-ho-so', loai: 'tai-lieu', id: 'd1' });
    expect(formatTrailTime('2026-10-05T02:30:00.000Z')).toBe('05/10/2026 09:30');
    expect(formatTrailTime('2026-10-05T17:30:00.000Z')).toBe('06/10/2026 00:30');
    expect(formatTrailTime(null)).toBe('—');
  });

  it('lọc ký bỏ dòng sửa; tất cả giữ cả nhóm khác', () => {
    const khac: TrailRow = { id: '4', luc: '2026-10-05T05:00:00.000Z', nguoi: 'A', nhom: 'KHAC', hanhDong: 'CHI_DINH_XEM', nhan: 'Chỉ định xem', moTa: null };
    expect(filterTrail([...ROWS, khac], 'KY').map((row) => row.hanhDong)).toEqual(['KIEM_CHU_KY']);
    expect(filterTrail([...ROWS, khac], 'TAT_CA')).toHaveLength(4);
    expect(filterTrail(ROWS, 'SUA').map((row) => row.nhom)).toEqual(['SUA']);
  });
});

describe('SX-13: màn hình dấu vết', () => {
  it('hiện nhóm việc và lọc Ký thì ẩn dòng sửa', async () => {
    mockServer({ '/api/dau-vet-ho-so/nghiem-thu/bb1': VIEW });
    render(<DossierTrailPage loai="nghiem-thu" id="bb1" />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Biên bản nghiệm thu BB-GL');
    expect(screen.getByRole('note')).toHaveTextContent('Chỉ xem: không sửa, không xóa, không đổi ngày.');
    expect(screen.getByText('05/10/2026 09:30')).toBeInTheDocument();
    expect(screen.getByText(/Đồng ý giả lập/)).toBeInTheDocument();
    expect(screen.getByText('Tạo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ký' }));
    expect(screen.getByText('Kiểm chữ ký')).toBeInTheDocument();
    expect(screen.queryByText('Tạo')).toBeNull();
    expect(screen.queryByText('Người duyệt giả lập')).toBeNull();
    expect(screen.queryByText('05/10/2026 09:30')).toBeNull();
    expect(screen.getByText('05/10/2026 11:00')).toBeInTheDocument();
  });

  it('chưa có dòng thì báo trống', async () => {
    mockServer({ '/api/dau-vet-ho-so/nhat-ky/n1': { ...VIEW, loai: 'nhat-ky', id: 'n1', loaiNhan: 'Nhật ký thi công', tieuDe: 'Nhật ký ngày 05/10/2026', dong: [] } });
    render(<DossierTrailPage loai="nhat-ky" id="n1" />);
    expect(await screen.findByText('Chưa có dấu vết.')).toBeInTheDocument();
  });
});
