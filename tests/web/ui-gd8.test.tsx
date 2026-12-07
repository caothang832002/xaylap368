// GD-8 (docs/60 mục 15): Giao diện 2.0 áp vào trang Hôm nay và danh sách dự án — không đổi chức năng.
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { TodayPage } from '../../app/web/src/pages/TodayPage';
import { mockServer } from './helpers';

const TASK = {
  maNguon: 'ton-tai', tenNguon: 'Tồn tại', loai: 'TON_TAI', tieuDe: 'Tồn tại giả lập', duAnId: 'p1', tenDuAn: 'Dự án cầu giả lập',
  han: '2026-11-01', mucGap: 'QUA_HAN', duongDan: 'du-an/p1/hien-truong/ton-tai/t1', nhom: 'TOI_DUYET', doiTuongId: 't1',
};
const VIEW = {
  kpi: { quaHan: 1, denHanHomNay: 0, choToiXuLy: 1, nhacHanChuaDoc: 2 },
  muc: [TASK],
  nhom: { TOI_LAM: [], TOI_DUYET: [TASK], TOI_GIAO: [], TOI_THEO_DOI: [] },
  loiNguon: [],
  keHoachTuan: { coPhanHe: false, ghiChu: null, tu: '2026-11-23T00:00:00.000Z', den: '2026-11-29T00:00:00.000Z', keHoach: [] },
  banTinSang: { coPhanHe: false, ghiChu: null },
  duAnGanDay: [{ id: 'p1', ma: 'DA-GL-01', ten: 'Dự án cầu giả lập' }],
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

describe('GD-8 trang Hôm nay 2.0', () => {
  it('thẻ chỉ số có biểu tượng tròn và bấm được; việc có vòng chữ viết tắt', async () => {
    mockServer({ 'GET /api/trang-dau': { trang: 'HOM_NAY', macDinh: true, doiDuoc: false, luaChon: [] }, 'GET /api/hom-nay': VIEW });
    render(<TodayPage projectId={null} />);
    // GD-11: đầu trang Hôm nay dùng hàng chỉ số chính (HeadlineStat) thay thẻ Kpi; vẫn có biểu tượng tròn và bấm được.
    await screen.findByText('Quá hạn', { selector: '.tq-dau-nhan' });
    const kpi = screen.getByText('Quá hạn', { selector: '.tq-dau-nhan' }).closest('.tq-dau-the')!;
    expect(kpi.querySelector('.tq-dau-bieu-tuong')).not.toBeNull();
    expect(kpi.tagName).toBe('BUTTON');
    const reminders = screen.getByText('Nhắc hạn chưa đọc', { selector: '.tq-dau-nhan' }).closest('a')!;
    expect(reminders).toHaveAttribute('href', '#/nhac-han');
    const card = screen.getByRole('link', { name: /Tồn tại giả lập/ });
    expect(card.querySelector('.ui-vong-nguoi')).not.toBeNull();
    expect(card).toHaveTextContent('Quá hạn');
  });
});

describe('GD-8 danh sách dự án 2.0', () => {
  it('có thẻ tổng số, vòng chữ viết tắt ở tên dự án và nhãn giai đoạn', async () => {
    mockServer({
      'GET /api/du-an': [
        { id: 'p1', code: 'DA-GL-01', name: 'Dự án cầu giả lập', location: null, fundingSource: null, workGrade: null, investor: { name: 'Chủ đầu tư giả lập' }, phaseCode: 'THI_CONG' },
        { id: 'p2', code: 'DA-GL-02', name: 'Dự án đường giả lập', location: null, fundingSource: null, workGrade: null, investor: { name: 'Chủ đầu tư giả lập' } },
      ],
      'GET /api/toi': { id: 'u1', roles: [], permissions: [] },
    });
    render(<ProjectsPage />);
    const total = (await screen.findByText('Tổng số dự án', { selector: '.ui-so-lieu-nhan' })).closest('.ui-so-lieu')!;
    expect(total).toHaveTextContent('2');
    const owners = screen.getByText('Chủ đầu tư', { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu')!;
    expect(owners).toHaveTextContent('1');
    const table = screen.getByRole('table', { name: 'Danh sách dự án' });
    await waitFor(() => expect(within(table).getByText('Dự án cầu giả lập')).toBeInTheDocument());
    expect(table.querySelector('.ui-vong-nguoi')).not.toBeNull();
    expect(within(table).getByRole('columnheader', { name: 'Giai đoạn' })).toBeInTheDocument();
  });
});
