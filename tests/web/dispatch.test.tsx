// M13-8b (docs/49 mục 4.10, 6.4, 6.5): bảng điều phối máy, tổ đội và khối "Sắp về – sắp đi". Lưới ngày, ô màu theo dự án, kế hoạch nét
// đứt, trùng lịch (máy chủ trả) tô đỏ, lọc máy rảnh, hộp thoại lập điều động và chuyển trạng thái. Giao diện không tự quyết trùng lịch,
// quyền hay nơi đang ở. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { todayVietnam } from '../../app/web/src/diary/model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { addDays, assignmentsOn, isFree, newAssignmentPayload, projectColors, segmentsOf, visibleDays, weekStart, type Assignment } from '../../app/web/src/machines/dispatch';
import { DispatchPage, UpcomingMovesCard } from '../../app/web/src/pages/DispatchPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EQUIPMENT = role('u1', 'PHONG_THIET_BI', ['MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'], null);
const CHIEF = role('u2', 'CHI_HUY_TRUONG', ['CHAM_CONG_LAP', 'NHAN_CONG_DANH_MUC_SUA', 'MAY_BAO_HONG']);
const ENGINEER = role('u3', 'KY_THUAT_HIEN_TRUONG', ['CHAM_CONG_LAP', 'MAY_BAO_HONG']);

const assignment = (change: Partial<Assignment>): Assignment => ({
  id: 'a1', loai: 'MAY', doiTuongId: 'm1', tenDoiTuong: 'MD-01 – Máy đào giả lập', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', tuNgay: '2026-12-01', denNgay: '2026-12-04', trangThai: 'XAC_NHAN', nhanTrangThai: 'Đã xác nhận',
  ghiChu: null, chiPhiVanChuyen: null, duocXemTien: false, trungLich: [], ...change,
});
const machine = (id: string, ma: string, loaiMay: string, trangThai = 'SAN_SANG') => ({ id, ma, ten: `${loaiMay} giả lập`, loaiMay, trangThai, soHuu: 'CUA_368', cachDo: 'GIO_MAY' });
const PROJECTS = [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }, { id: 'p2', code: 'DA-GL-02', name: 'Dự án khác giả lập' }];
const bodyOf = (call: { body?: unknown }) => JSON.parse(String(call.body));

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M13-8b: hàm thuần bảng điều phối', () => {
  it('tuần bắt đầu thứ Hai; tầm nhìn 2/4 tuần; điều động phủ ngày (đến ngày trống là mở); màu cố định theo dự án', () => {
    expect([weekStart('2026-11-28'), weekStart('2026-11-30'), weekStart('2026-12-06')]).toEqual(['2026-11-23', '2026-11-30', '2026-11-30']);
    const days = visibleDays('2026-11-30', 2);
    expect([days.length, days[0], days[13]]).toEqual([14, '2026-11-30', '2026-12-13']);
    const list = [assignment({}), assignment({ id: 'a2', duAnId: 'p2', tuNgay: '2026-12-05', denNgay: null }), assignment({ id: 'a3', tuNgay: '2026-12-01', denNgay: null, trangThai: 'HUY' })];
    expect([assignmentsOn(list, 'm1', '2026-11-30'), assignmentsOn(list, 'm1', '2026-12-04').map((a) => a.id), assignmentsOn(list, 'm1', '2027-05-01').map((a) => a.id)]).toEqual([[], ['a1'], ['a2']]);
    expect([...projectColors(['p2', 'p1', 'p2']).entries()]).toEqual([['p1', 0], ['p2', 1]]);
    expect([isFree(list, 'm1', '2026-11-23', '2026-11-30'), isFree(list, 'm1', '2026-11-23', '2026-12-01'), isFree(list, 'm9', '2026-11-23', '2026-12-31')]).toEqual([true, false, true]);
    expect(segmentsOf(list, 'm1', days).map((s) => [s.assignment.id, s.from, s.to])).toEqual([['a1', '2026-12-01', '2026-12-04'], ['a2', '2026-12-05', '2026-12-13']]);
  });

  it('đầu vào lập điều động: khóa đúng loại đối tượng, đến ngày trống là null; nhập sai báo tiếng Việt', () => {
    expect(newAssignmentPayload({ loai: 'TO_DOI', doiTuongId: 'c1', duAnId: 'p1', tuNgay: '2026-12-01', denNgay: '', xacNhan: true, ghiChu: '' })).toEqual({ loai: 'TO_DOI', toDoiId: 'c1', duAnId: 'p1', tuNgay: '2026-12-01', denNgay: null, trangThai: 'XAC_NHAN', ghiChu: null });
    expect(newAssignmentPayload({ loai: 'MAY', doiTuongId: 'm1', duAnId: 'p1', tuNgay: '2026-12-01', denNgay: '2026-12-09', xacNhan: false, ghiChu: 'Về làm mố', chiPhi: '5000000' })).toMatchObject({ mayId: 'm1', trangThai: 'KE_HOACH', chiPhiVanChuyen: '5000000' });
    expect(() => newAssignmentPayload({ loai: 'MAY', doiTuongId: 'm1', duAnId: '', tuNgay: '2026-12-01', denNgay: '', xacNhan: false, ghiChu: '' })).toThrow('Chưa chọn dự án đến.');
    expect(() => newAssignmentPayload({ loai: 'MAY', doiTuongId: 'm1', duAnId: 'p1', tuNgay: '2026-12-05', denNgay: '2026-12-01', xacNhan: false, ghiChu: '' })).toThrow('Đến ngày không được trước từ ngày.');
  });

  it('đường dẫn và mục menu: người điều phối máy, người điều động tổ đội thấy; kỹ thuật hiện trường không', () => {
    expect(parseRoute('#/dieu-phoi')).toEqual({ page: 'dieu-phoi' });
    expect(MENU.flatMap((g) => g.items).find((i) => i.id === 'dieu-phoi')!.needsProject).toBeFalsy();
    const has = (me: object) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'dieu-phoi'));
    expect([has(EQUIPMENT), has(CHIEF), has(ENGINEER)]).toEqual([true, true, false]);
  });
});

describe('M13-8b: màn hình bảng điều phối', () => {
  const start = weekStart(todayVietnam());
  const routes = (list: Assignment[], extra: Record<string, unknown> = {}) => ({
    '/api/toi': EQUIPMENT,
    '/api/cau-hinh-may-thi-cong': { soTuanDieuPhoi: 2 },
    '/api/dieu-dong': { dieuDong: list },
    '/api/may': [machine('m1', 'MD-01', 'Máy đào'), machine('m2', 'MD-02', 'Máy đào'), machine('m3', 'ML-03', 'Máy lu', 'HONG'), machine('m4', 'ML-04', 'Máy lu'), machine('m9', 'MX-09', 'Máy lu', 'NGUNG_DUNG')],
    '/api/may-tong-quan': { kpi: {}, may: [{ mayId: 'm2', duAnDangO: null, ngayNamKhong: null, baoDuongKeTiep: { keHoachId: 'k1', ten: 'Thay dầu', trangThai: 'DEN_HAN', conGio: null, conNgay: -1, lyDo: null } }], ghiChu: '' },
    '/api/du-an': PROJECTS,
    ...extra,
  });

  it('lưới theo cấu hình 2 tuần: hàng máy nhóm theo loại (máy ngừng dùng không có), ô tô màu theo dự án, kế hoạch nét đứt, trùng lịch tô đỏ, dấu hỏng và bảo dưỡng đến hạn; lọc máy rảnh', async () => {
    const list = [
      assignment({ tuNgay: addDays(start, 1), denNgay: addDays(start, 3) }),
      assignment({ id: 'a2', doiTuongId: 'm2', tenDoiTuong: 'MD-02', duAnId: 'p2', maDuAn: 'DA-GL-02', tuNgay: addDays(start, 2), denNgay: null, trangThai: 'KE_HOACH', nhanTrangThai: 'Kế hoạch', trungLich: [{ dieuDongId: null, duAn: 'dự án khác', tuNgay: addDays(start, 1), denNgay: addDays(start, 5), trangThai: 'XAC_NHAN', nhanTrangThai: 'Đã xác nhận' }] }),
    ];
    const s = mockServer(routes(list));
    render(<DispatchPage />);
    const grid = await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    await waitFor(() => expect(within(grid).getByRole('link', { name: /MD-01/ })).toBeInTheDocument());
    expect(within(grid).getAllByRole('columnheader')).toHaveLength(15); // tên + 14 ngày
    expect([...grid.querySelectorAll('th[scope="rowgroup"]')].map((h) => h.textContent)).toEqual(['Máy đào', 'Máy lu']);
    expect(grid).not.toHaveTextContent('MX-09');
    const bars = within(grid).getAllByRole('button', { name: /MD-01 – Máy đào giả lập: DA-GL-01, Đã xác nhận/ });
    expect(bars).toHaveLength(3); // 3 ngày
    const firstBar = bars[0];
    expect(firstBar).toHaveClass('ui-dp-mau-0');
    expect(firstBar).toHaveTextContent('DA-GL-01');
    const planned = within(grid).getAllByRole('button', { name: /MD-02 – Máy đào giả lập: DA-GL-02, Kế hoạch.*trùng lịch/ });
    expect(planned[0]).toHaveClass('ui-dp-ke-hoach', 'ui-dp-trung', 'ui-dp-mau-1');
    expect(within(grid).getByRole('link', { name: /ML-03/ }).closest('th')).toHaveTextContent('Hỏng');
    expect(within(grid).getByRole('link', { name: /MD-02/ }).closest('th')).toHaveTextContent('Bảo dưỡng đến hạn');
    expect(s.calls.find((c) => c.url.startsWith('/api/dieu-dong'))!.url).toBe(`/api/dieu-dong?loai=MAY&tuNgay=${start}&denNgay=${addDays(start, 13)}`);
    fireEvent.click(screen.getByLabelText('Chỉ máy rảnh'));
    const text = screen.getByRole('table', { name: /Bảng điều phối máy/ }).textContent ?? '';
    expect(text).toContain('ML-04');
    expect(text).not.toContain('MD-01'); // có điều động trong tầm nhìn
    expect(text).not.toContain('ML-03'); // đang hỏng không phải máy rảnh
    expect(screen.getByRole('list', { name: 'Điều động theo máy, tổ' })).toHaveTextContent('Rảnh trong tầm nhìn.');
  });

  it('bấm ô trống: lập điều động gửi đúng đầu vào; máy chủ trả kèm trùng lịch thì báo đã lưu kế hoạch và hiện phần trùng', async () => {
    const s = mockServer(
      routes([], {
        'POST /api/dieu-dong': () => ({ status: 201, body: assignment({ id: 'n1', trangThai: 'KE_HOACH', trungLich: [{ dieuDongId: null, duAn: 'dự án khác', tuNgay: '2026-12-01', denNgay: null, trangThai: 'XAC_NHAN', nhanTrangThai: 'Đã xác nhận' }] }) }),
      }),
    );
    render(<DispatchPage />);
    const day = addDays(start, 2);
    const [yyyy, mm, dd] = day.split('-');
    fireEvent.click(await screen.findByRole('button', { name: `Lập điều động MD-01 – Máy đào giả lập từ ${dd}/${mm}/${yyyy}` }));
    const dialog = screen.getByRole('dialog', { name: 'Lập điều động: MD-01 – Máy đào giả lập' });
    fireEvent.change(within(dialog).getByLabelText('Dự án đến'), { target: { value: 'p2' } });
    fireEvent.change(within(dialog).getByLabelText('Đến ngày (để trống nếu chưa biết)'), { target: { value: addDays(start, 9) } });
    fireEvent.change(within(dialog).getByLabelText('Ghi chú'), { target: { value: 'Về làm mố M2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu điều động' }));
    expect(await within(dialog).findByText(/Đã lưu ở trạng thái kế hoạch nhưng đang trùng lịch/)).toBeInTheDocument();
    expect(within(dialog).getByText(/dự án khác: 01\/12\/2026–chưa biết/)).toBeInTheDocument();
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ loai: 'MAY', mayId: 'm1', duAnId: 'p2', tuNgay: day, denNgay: addDays(start, 9), trangThai: 'KE_HOACH', ghiChu: 'Về làm mố M2' });
  });

  it('bấm thanh điều động: hiện trùng lịch, nút theo trạng thái; xác nhận bị máy chủ từ chối (409) thì hiện lời báo', async () => {
    const list = [assignment({ tuNgay: start, denNgay: addDays(start, 3), trangThai: 'KE_HOACH', nhanTrangThai: 'Kế hoạch', trungLich: [{ dieuDongId: 'a9', duAn: 'DA-GL-02 – Dự án khác giả lập', tuNgay: start, denNgay: null, trangThai: 'XAC_NHAN', nhanTrangThai: 'Đã xác nhận' }] })];
    const s = mockServer(routes(list, { 'POST /api/dieu-dong/a1/chuyen': () => ({ status: 409, body: { message: 'Còn trùng lịch với điều động khác của cùng đối tượng nên chưa xác nhận được.' } }) }));
    render(<DispatchPage />);
    const grid = await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    fireEvent.click(within(grid).getAllByRole('button', { name: /MD-01 – Máy đào giả lập: DA-GL-01, Kế hoạch/ })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Điều động: MD-01 – Máy đào giả lập' });
    expect(dialog).toHaveTextContent('DA-GL-02 – Dự án khác giả lập');
    const group = within(dialog).getByRole('group', { name: 'Chuyển trạng thái điều động' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Xác nhận', 'Hủy điều động']);
    fireEvent.click(within(group).getByRole('button', { name: 'Xác nhận' }));
    expect(await within(dialog).findByText(/Còn trùng lịch với điều động khác/)).toBeInTheDocument();
    expect(bodyOf(s.calls.find((c) => c.method === 'POST')!)).toEqual({ trangThai: 'XAC_NHAN' });
  });

  it('bảng tổ đội: đổi bảng thì tải tổ đội và điều động loại TO_DOI', async () => {
    const s = mockServer(routes([], { '/api/to-doi': [{ id: 'c1', ma: 'TO-01', ten: 'Tổ sắt giả lập', dangDung: true }, { id: 'c2', ma: 'TO-02', ten: 'Tổ cũ', dangDung: false }] }));
    render(<DispatchPage />);
    await screen.findByRole('table', { name: /Bảng điều phối máy/ });
    fireEvent.change(screen.getByLabelText('Bảng'), { target: { value: 'TO_DOI' } });
    const grid = await screen.findByRole('table', { name: /Bảng điều phối tổ đội/ });
    await waitFor(() => expect(grid).toHaveTextContent('TO-01 – Tổ sắt giả lập'));
    expect(grid).not.toHaveTextContent('Tổ cũ');
    expect(s.calls.some((c) => c.url.startsWith('/api/dieu-dong?loai=TO_DOI'))).toBe(true);
  });
});

describe('M13-8b: khối Sắp về – sắp đi', () => {
  it('hiện máy, tổ sắp về và sắp đi do máy chủ trả; máy chủ từ chối thì khối tự ẩn', async () => {
    mockServer({
      '/api/du-an/p1/sap-ve-sap-di': {
        tuNgay: '2026-11-28', denNgay: '2026-12-11', muc: [
          { huong: 'DEN', ngay: '2026-11-30', dieuDongId: 'a1', loai: 'MAY', doiTuongId: 'm1', tenDoiTuong: 'MD-01 – Máy đào giả lập', trangThai: 'XAC_NHAN', nhanTrangThai: 'Đã xác nhận', duAnDen: null, ghiChu: 'Về làm mố M1' },
          { huong: 'DI', ngay: '2026-12-05', dieuDongId: 'a2', loai: 'TO_DOI', doiTuongId: 'c1', tenDoiTuong: 'TO-01 – Tổ sắt giả lập', trangThai: 'KE_HOACH', nhanTrangThai: 'Kế hoạch', duAnDen: { id: null, ma: 'Dự án khác', ten: null }, ghiChu: null },
        ],
      },
      '/api/du-an/p2/sap-ve-sap-di': () => ({ status: 403, body: { message: 'Bạn không có quyền xem dự án này.' } }),
    });
    const { unmount } = render(<UpcomingMovesCard projectId="p1" />);
    const list = await screen.findByRole('list', { name: 'Sắp về – sắp đi' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Sắp về 30/11/2026 · Máy MD-01 – Máy đào giả lập · Đã xác nhận · Về làm mố M1');
    expect(items[1]).toHaveTextContent('Sắp đi 05/12/2026 · Tổ đội TO-01 – Tổ sắt giả lập → Dự án khác · Kế hoạch');
    unmount();
    const { container } = render(<UpcomingMovesCard projectId="p2" />);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
