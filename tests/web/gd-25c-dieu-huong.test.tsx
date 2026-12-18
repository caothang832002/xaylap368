// GD-25c (góp ý GY-0007 và GY-0004, 18/12/2026): điều hướng.
// 1. GY-0004: mở một việc "Mốc hợp đồng" trong "Việc cần xử lý" của Điều hành rồi bấm Quay lại thì không về được Điều hành — trang chuyển
//    tiếp `moc/<mã>` thêm một bước lịch sử, Quay lại rơi vào nó và bị đẩy tới thẻ Mốc lần nữa. Nay trang chuyển tiếp thay bước của chính nó.
//    Bộ lọc dự án, "Xem thêm" của Điều hành nằm trên địa chỉ trang nên Quay lại giữ nguyên.
// 2. GY-0004: "Phải thu đã quá hạn" (Tổng quan, Điều hành) toàn công ty dẫn tới Nhắc hạn, không ra bảng công nợ. Nay mở bảng phải thu quá
//    hạn theo dự án (số máy chủ trả, không tính lại), mỗi số bấm sang sổ công nợ của dự án.
// 3. GY-0007 (video 2–4): đăng nhập tài khoản khác trên cùng trình duyệt, địa chỉ còn dự án của người trước. Ô "Dự án đang làm" hiện dự án
//    đầu danh sách nhưng thực chất giữ dự án người này không xem được; menu dẫn tới dự án đó ("Không tìm thấy dự án") và chọn lại dự án
//    đầu danh sách không có tác dụng. Dữ liệu trong tệp đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ExecutiveSummary } from '../../app/web/src/command/ExecutiveSummary';
import { AppShell } from '../../app/web/src/layout/AppShell';
import { OverviewHeadline } from '../../app/web/src/overview/OverviewHeadline';
import { OVERDUE_RECEIVABLES_PATH, readOverviewTable, syncOverviewFilters } from '../../app/web/src/overview/filter-url';
import type { Overview, OverviewProject } from '../../app/web/src/overview/model';
import { MilestoneRedirect } from '../../app/web/src/pages/ContractMilestones';
import { CommandCenterPage } from '../../app/web/src/pages/CommandCenterPage';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

beforeEach(() => {
  setToken('tok-gia-lap');
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = '';
});

describe('GD-25c: Quay lại từ việc mở ở Điều hành', () => {
  it('GD-25c: trang chuyển tiếp của mốc thay bước lịch sử của chính nó — Quay lại về thẳng Điều hành', async () => {
    window.location.hash = '#/dieu-hanh';
    window.location.hash = '#/moc/m2';
    const before = window.history.length;
    mockServer({ '/api/moc/m2': { id: 'm2', hopDongId: 'c1' } });
    render(<MilestoneRedirect id="m2" />);
    await waitFor(() => expect(window.location.hash).toBe('#/hop-dong/c1/moc'));
    // Không thêm bước: bước `moc/m2` đã được thay bằng thẻ Mốc.
    expect(window.history.length).toBe(before);
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe('#/dieu-hanh'));
  });

  it('GD-25c: địa chỉ Điều hành mang bộ lọc dự án vẫn là trang Điều hành', () => {
    expect(parseRoute('#/dieu-hanh')).toEqual({ page: 'dieu-hanh' });
    expect(parseRoute('#/dieu-hanh?duAn=p2')).toEqual({ page: 'dieu-hanh' });
    expect(parseRoute('#/dieu-hanh?duAn=p2&xemHet=1')).toEqual({ page: 'dieu-hanh' });
  });

  const attention = (n: number) => ({
    ngay: '2026-12-18', quyTacXepHang: 'Đỏ trước vàng.', tongHop: { tong: n, do: n, vang: 0, dangAn: 0, hienToiDa: 30 },
    viec: Array.from({ length: n }, (_, i) => ({
      khoa: `MOC_HOP_DONG:m${i}`, loai: 'MOC_HOP_DONG', tenLoai: 'Mốc hợp đồng', nguonId: `m${i}`, khoaNhac: `moc:m${i}`, duAnId: 'p2', muc: 'DO',
      tieuDe: `Mốc giả lập số ${i + 1}`, lyDo: 'Quá hạn.', hetHan: '2026-12-01', soNgayQuaHan: 3, soTien: null, deXuat: 'Kiểm tra', soCanhBao: 1, trangThai: null,
      daXem: false, daGiaoViec: null, giaoViec: { tieuDe: 'x', han: '2026-12-20', duAnId: 'p2', duongDan: 'cong-viec/giao?duAnId=p2' },
    })),
  });
  const commandRoutes = (n = 2) => ({
    '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập 1' }, { id: 'p2', code: 'DA-GL-02', name: 'Dự án giả lập 2' }],
    '/api/dieu-hanh/viec-can-xu-ly': attention(n),
    '/api/dieu-hanh/du-bao': { ngay: '2026-12-18', nhan: 'Dự báo tham khảo', quyTac: { tienDo: '', chiPhi: '', soNgayDonGia: 30 }, nguong: { treDoNgayLamViec: 10, soNgayNangSuat: 14, vuotDoPhanVan: 500 }, tongHop: { mocNguyCoTre: 0, tienDoDo: 0, tienDoVang: 0, chiPhiDo: null, chiPhiVang: null }, duAn: [] },
    '/api/dieu-hanh/du-bao/xu-huong': { ngay: '2026-12-18', soTuan: 8, chup: [] },
  });

  it('GD-25c: mở Điều hành với bộ lọc trên địa chỉ thì lọc đúng dự án; đổi bộ lọc ghi lên địa chỉ mà không thêm bước Quay lại', async () => {
    window.location.hash = '#/dieu-hanh?duAn=p2';
    const { calls } = mockServer(commandRoutes());
    render(<CommandCenterPage />);
    const select = (await screen.findByLabelText('Dự án')) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('p2'));
    expect(calls.some((c) => c.url === '/api/dieu-hanh/viec-can-xu-ly?duAnId=p2')).toBe(true);
    const length = window.history.length;
    fireEvent.change(select, { target: { value: 'p1' } });
    await waitFor(() => expect(window.location.hash).toBe('#/dieu-hanh?duAn=p1'));
    expect(window.history.length).toBe(length);
    fireEvent.change(select, { target: { value: '' } });
    await waitFor(() => expect(window.location.hash).toBe('#/dieu-hanh'));
  });

  it('GD-25c: đã bấm "Xem thêm" thì quay lại vẫn hiện đủ danh sách (ghi trên địa chỉ)', async () => {
    window.location.hash = '#/dieu-hanh';
    mockServer(commandRoutes(12));
    const { unmount } = render(<CommandCenterPage />);
    const list = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm 2 việc' }));
    await waitFor(() => expect(window.location.hash).toBe('#/dieu-hanh?xemHet=1'));
    unmount();
    // Trang mở lại (như khi bấm Quay lại từ việc vừa mở): vẫn đủ 12 việc.
    render(<CommandCenterPage />);
    const again = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    expect(within(again).getAllByRole('listitem')).toHaveLength(12);
  });

  it('GD-25c: bấm Mở một việc thì nhớ vị trí cuộn; mở lại Điều hành cuộn về đúng chỗ sau khi tải xong danh sách', async () => {
    window.location.hash = '#/dieu-hanh';
    mockServer(commandRoutes());
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 });
    const { unmount } = render(<CommandCenterPage />);
    const list = await screen.findByRole('list', { name: 'Việc cần xử lý' });
    const open = within(list).getAllByRole('link', { name: 'Mở' })[1]!;
    expect(open.getAttribute('href')).toBe('#/moc/m1');
    fireEvent.click(open);
    unmount();
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    render(<CommandCenterPage />);
    await screen.findByRole('list', { name: 'Việc cần xử lý' });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640));
  });
});

describe('GD-25c: "Phải thu đã quá hạn" ra bảng công nợ phải thu quá hạn', () => {
  const numbers = {
    giaTriHopDong368: '1000', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0',
    tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
    phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
  };
  const project = (id: string, ma: string, conPhaiThu: string | null, quaHan: string | null): OverviewProject =>
    ({ duAnId: id, ma, ten: `Dự án ${ma} (giả lập)`, coLienDanh: false, soHopDongGiaoThauBiChe: 0, ...numbers, conPhaiThu368: conPhaiThu, phaiThuQuaHan368: quaHan }) as OverviewProject;
  const OVERVIEW = {
    ngay: '2026-12-18T00:00:00.000Z', mocNhacBaoLanhNgay: [30], nhatKyChoXacNhanNgay: 3, ghiChu: [], demDen: { DO: 0, VANG: 0, XANH: 3, CHUA_RO: 0 },
    duAn: [project('p1', 'NA-02', '900', '300'), project('p2', 'NA-05', '500', '0'), project('p3', 'HP-01', '800', '700'), project('p4', 'LC-01', null, null)],
    // Số tổng cố ý khác tổng các dòng: màn hình không tự cộng.
    tong: { ...numbers, conPhaiThu368: '2200', phaiThuQuaHan368: '1001', soDuAnKhongCong: { conPhaiThu368: 1, phaiThuQuaHan368: 1 } },
  } as unknown as Overview;
  const DENY = () => ({ status: 403, body: { message: 'Không có quyền (giả lập).' } });

  it('GD-25c: ô "Phải thu đã quá hạn" toàn công ty dẫn tới bảng phải thu quá hạn (không còn dẫn tới Nhắc hạn); một dự án vẫn mở sổ công nợ', () => {
    expect(OVERDUE_RECEIVABLES_PATH).toBe('tong-quan?bang=phai-thu-qua-han');
    const { unmount } = render(<OverviewHeadline totals={OVERVIEW.tong} projectCount={4} today="2026-12-18" />);
    expect(screen.getByRole('link', { name: /^Phải thu đã quá hạn/ })).toHaveAttribute('href', '#/tong-quan?bang=phai-thu-qua-han');
    unmount();
    render(<OverviewHeadline totals={OVERVIEW.tong} projectCount={4} today="2026-12-18" overdueHref="#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu-qua-han" />);
    expect(screen.getByRole('link', { name: /^Phải thu đã quá hạn/ })).toHaveAttribute('href', '#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu-qua-han');
  });

  it('GD-25c: địa chỉ bảng phải thu quá hạn là trang Tổng quan thẻ Tiền; đọc và giữ tham số bảng khi ghi bộ lọc', () => {
    expect(parseRoute('#/tong-quan?bang=phai-thu-qua-han')).toEqual({ page: 'tong-quan', tab: 'tien' });
    expect(readOverviewTable('#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu-qua-han')).toBe('phai-thu-qua-han');
    expect(readOverviewTable('#/tong-quan?bang=la')).toBeNull();
    expect(readOverviewTable('#/tong-quan')).toBeNull();
    window.location.hash = '#/tong-quan?bang=phai-thu-qua-han';
    syncOverviewFilters({ phase: 'THI_CONG', unit: { khuVucId: '', doiId: '' } as never });
    expect(window.location.hash).toBe('#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu-qua-han');
  });

  it('GD-25c: Tổng quan mở với bảng phải thu quá hạn: chỉ dự án có số quá hạn, số do máy chủ trả, bấm số ra sổ công nợ của dự án', async () => {
    window.location.hash = '#/tong-quan?bang=phai-thu-qua-han';
    mockServer({ '/api/tong-quan': OVERVIEW, '/api/tong-quan/bo-sung': DENY, '/api/cau-hinh-khoi-tao-du-an': DENY, '/api/tong-quan/san-luong': DENY, '/api/cong-no': DENY });
    render(<OverviewPage tab="tien" />);
    const table = await screen.findByRole('table', { name: 'Phải thu quá hạn theo dự án' });
    const rows = within(table).getAllByRole('row').slice(1);
    // Quá hạn lớn trước; dự án không quá hạn (NA-05) và dự án bị che số (LC-01) không có dòng.
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('HP-01');
    expect(rows[1]).toHaveTextContent('NA-02');
    expect(within(rows[0]!).getByRole('link', { name: '700' })).toHaveAttribute('href', '#/du-an/p3/dong-tien/cong-no');
    expect(within(rows[1]!).getByRole('link', { name: '300' })).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no');
    const card = table.closest('section.ui-the') as HTMLElement;
    expect(within(card).getByText('Chưa gồm 1 dự án bạn không được xem số này.')).toBeTruthy();
    // Ô tổng trong bảng đầy đủ cũng dẫn về bảng này, không về Nhắc hạn.
    expect(screen.getByRole('link', { name: 'Xem toàn bộ Tổng quan' })).toHaveAttribute('href', '#/tong-quan');
  });

  it('GD-25c: Tổng quan không có tham số bảng thì không hiện bảng phải thu quá hạn', async () => {
    window.location.hash = '#/tong-quan';
    mockServer({ '/api/tong-quan': OVERVIEW, '/api/tong-quan/bo-sung': DENY, '/api/cau-hinh-khoi-tao-du-an': DENY, '/api/tong-quan/san-luong': DENY, '/api/cong-no': DENY });
    render(<OverviewPage tab="tien" />);
    await screen.findByRole('table', { name: 'Tiền theo từng dự án' });
    expect(screen.queryByRole('table', { name: 'Phải thu quá hạn theo dự án' })).toBeNull();
  });

  it('GD-25c: ô "Phải thu quá hạn" ở đầu trang Điều hành cũng mở bảng phải thu quá hạn', async () => {
    mockServer({ '/api/tong-quan': OVERVIEW, '*': DENY });
    render(<ExecutiveSummary />);
    const link = await screen.findByRole('link', { name: /Phải thu quá hạn/ });
    expect(link).toHaveAttribute('href', '#/tong-quan?bang=phai-thu-qua-han');
  });
});

describe('GD-25c: ô "Dự án đang làm" sau khi đổi tài khoản trên cùng trình duyệt (GY-0007)', () => {
  const MINE = [{ id: 'p1', code: 'GLC-NA-01', name: 'Cầu giả lập (giả lập)' }];
  const shellRoutes = { '/api/du-an': MINE, '/api/tong-quan/den-suc-khoe': { ngay: '2026-12-18', duAn: [], demDen: {} }, '/api/nhac-han/dem': { chuaDoc: 0 } };

  it('GD-25c: địa chỉ còn dự án của người trước (không có trong danh sách của mình): không nhận dự án đó làm dự án đang làm; ô chọn hiện "Chọn dự án"', async () => {
    localStorage.setItem('xaylap368.du-an-dang-lam', 'p-cu');
    mockServer(shellRoutes);
    render(
      <AppShell me={{ hoTen: 'Kế toán giả lập', vaiTro: [] }} route={parseRoute('#/du-an/p-cu/nhat-ky/lich')} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    await waitFor(() => expect(within(select).getByRole('option', { name: 'GLC-NA-01 — Cầu giả lập (giả lập)' })).toBeTruthy());
    // Dự án đang làm (dùng cho menu) chuyển về dự án của mình.
    await waitFor(() => expect(localStorage.getItem('xaylap368.du-an-dang-lam')).toBe('p1'));
    // Ô chọn không giả vờ đang ở GLC-NA-01: hiện "Chọn dự án", nên chọn GLC-NA-01 có tác dụng.
    expect(select.value).toBe('');
    expect(within(select).getByRole('option', { name: 'Chọn dự án' })).toBeTruthy();
    fireEvent.change(select, { target: { value: 'p1' } });
    await waitFor(() => expect(window.location.hash).toBe('#/du-an/p1'));
  });

  it('GD-25c: dự án trên địa chỉ có trong danh sách thì vẫn theo trang đang mở như cũ (KT-VT-2)', async () => {
    localStorage.setItem('xaylap368.du-an-dang-lam', 'p-cu');
    mockServer(shellRoutes);
    render(
      <AppShell me={{ hoTen: 'Kế toán giả lập', vaiTro: [] }} route={parseRoute('#/du-an/p1/nhat-ky/lich')} onLogout={() => undefined}>
        <p>x</p>
      </AppShell>,
    );
    const select = screen.getByLabelText('Dự án đang làm') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('p1'));
    expect(within(select).queryByRole('option', { name: 'Chọn dự án' })).toBeNull();
    expect(localStorage.getItem('xaylap368.du-an-dang-lam')).toBe('p1');
  });
});
