// Phiếu góp ý GY-0004 (mở lại 19/12/2026): "Công nợ phải thu theo chủ đầu tư" bấm "Xem theo dự án" ra danh sách dự án, không ra công nợ;
// bảng phải thu quá hạn nằm đầu trang nên bấm ô ở giữa, cuối trang trông như không có gì xảy ra.
// Phiếu góp ý GY-0017: thẻ bị đăng xuất rồi tải lại trang thì tự vào tài khoản người khác vừa đăng nhập ở thẻ kia.
// Dữ liệu trong tệp đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { ExecutiveSummary } from '../../app/web/src/command/ExecutiveSummary';
import { buildInvestorDebtBars } from '../../app/web/src/overview/dashboard-v2';
import { overdueReceivablesHref, readOverviewTable, receivablesHref, syncOverviewFilters } from '../../app/web/src/overview/filter-url';
import type { Overview, OverviewProject } from '../../app/web/src/overview/model';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const KEY = 'xaylap368.token';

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

const numbers = {
  giaTriHopDong368: '1000', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
  phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
};
const project = (id: string, ma: string, conPhaiThu: string | null, quaHan: string | null): OverviewProject =>
  ({ duAnId: id, ma, ten: `Dự án ${ma} (giả lập)`, coLienDanh: false, soHopDongGiaoThauBiChe: 0, ...numbers, conPhaiThu368: conPhaiThu, phaiThuQuaHan368: quaHan }) as OverviewProject;
const OVERVIEW = {
  ngay: '2026-12-19T00:00:00.000Z', mocNhacBaoLanhNgay: [30], nhatKyChoXacNhanNgay: 3, ghiChu: [], demDen: { DO: 0, VANG: 0, XANH: 5, CHUA_RO: 0 },
  duAn: [project('p1', 'NA-02', '900', '300'), project('p2', 'NA-05', '1500', '0'), project('p3', 'HP-01', '800', '700'), project('p4', 'LC-01', null, null), project('p5', 'QT-01', '0', '0')],
  tong: { ...numbers, conPhaiThu368: '3200', phaiThuQuaHan368: '1000', soDuAnKhongCong: { conPhaiThu368: 1, phaiThuQuaHan368: 1 } },
} as unknown as Overview;
const DENY = () => ({ status: 403, body: { message: 'Không có quyền (giả lập).' } });
const debtRow = (duAnId: string, conLai368: string) => ({ loaiCongNo: 'PHAI_THU', duAnId, doiTac: 'Ban QLDA giả lập', conLai368, quaHan368: '0' });
const routes = {
  '/api/tong-quan': OVERVIEW,
  '/api/cong-no': { dong: [debtRow('p1', '900'), debtRow('p2', '1500')] },
  '*': DENY,
};

describe('GY-0004: công nợ phải thu theo dự án', () => {
  it('GY-0004: địa chỉ bảng còn phải thu là trang Tổng quan, giữ bộ lọc; ghi bộ lọc không làm mất bảng', () => {
    expect(receivablesHref()).toBe('#/tong-quan?bang=phai-thu');
    expect(receivablesHref({ phase: 'THI_CONG', unit: { khuVucId: '', doiId: '' } })).toBe('#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu');
    expect(overdueReceivablesHref()).toBe('#/tong-quan?bang=phai-thu-qua-han');
    expect(parseRoute(receivablesHref())).toEqual({ page: 'tong-quan', tab: 'tien' });
    expect(readOverviewTable('#/tong-quan?bang=phai-thu')).toBe('phai-thu');
    window.location.hash = '#/tong-quan?bang=phai-thu';
    syncOverviewFilters({ phase: 'THI_CONG', unit: { khuVucId: '', doiId: '' } });
    expect(window.location.hash).toBe('#/tong-quan?giaiDoan=THI_CONG&bang=phai-thu');
  });

  it('GY-0004: "Xem theo dự án" mở bảng còn phải thu từng dự án; bấm tên dự án hay số tiền đều ra sổ công nợ', async () => {
    window.location.hash = '#/tong-quan';
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    mockServer(routes);
    render(<OverviewPage tab="tien" />);
    const link = await screen.findByRole('link', { name: 'Xem theo dự án' });
    expect(link).toHaveAttribute('href', '#/tong-quan?bang=phai-thu');
    expect(scroll).not.toHaveBeenCalled();
    window.location.hash = link.getAttribute('href')!;
    const table = await screen.findByRole('table', { name: 'Còn phải thu theo dự án' });
    const rows = within(table).getAllByRole('row').slice(1);
    // Số lớn trước; dự án hết nợ (QT-01) và dự án bị che số (LC-01) không có dòng.
    expect(rows.map((r) => within(r).getAllByRole('link')[0]!.textContent)).toEqual(['NA-05', 'NA-02', 'HP-01']);
    expect(within(rows[0]!).getByRole('link', { name: 'NA-05' })).toHaveAttribute('href', '#/du-an/p2/dong-tien/cong-no');
    expect(within(rows[0]!).getByRole('link', { name: '1.500' })).toHaveAttribute('href', '#/du-an/p2/dong-tien/cong-no');
    expect(screen.getByText('Chưa gồm 1 dự án bạn không được xem số này.')).toBeTruthy();
    // Mở bảng thì cuộn tới bảng; bấm lại đúng đường dẫn đó (địa chỉ không đổi) vẫn cuộn.
    expect(scroll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: 'Xem theo dự án' }));
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('GY-0004: thanh của chủ đầu tư có nhiều dự án mở bảng còn phải thu, một dự án mở thẳng sổ công nợ', () => {
    const debt = (rows: unknown[]) => ({ dong: rows }) as never;
    expect(buildInvestorDebtBars(debt([debtRow('p1', '900'), debtRow('p2', '1500')]), null)[0]!.href).toBe('#/tong-quan?bang=phai-thu');
    expect(buildInvestorDebtBars(debt([debtRow('p1', '900')]), null)[0]!.href).toBe('#/du-an/p1/dong-tien/cong-no');
  });

  it('GY-0004: ô "Còn phải thu" ở Điều hành mở bảng còn phải thu theo dự án', async () => {
    mockServer({ '/api/tong-quan': OVERVIEW, '*': DENY });
    render(<ExecutiveSummary />);
    expect(await screen.findByRole('link', { name: /Còn phải thu/ })).toHaveAttribute('href', '#/tong-quan?bang=phai-thu');
  });
});

describe('GY-0017: thẻ đã đăng xuất không tự vào tài khoản khác', () => {
  /** Tải lại trang: bộ nhớ của trang mất, sessionStorage của thẻ còn. */
  async function reloadTab() {
    vi.resetModules();
    return import('../../app/web/src/api');
  }

  it('GY-0017: thẻ khác đăng xuất cùng tài khoản rồi đăng nhập người khác; thẻ này tải lại vẫn ở màn hình đăng nhập', async () => {
    const tab = await reloadTab();
    tab.setToken('ma-phap-che');
    localStorage.removeItem(KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, oldValue: 'ma-phap-che', newValue: null }));
    await waitFor(() => expect(tab.getToken()).toBeNull());
    localStorage.setItem(KEY, 'ma-giam-doc');
    expect((await reloadTab()).getToken()).toBeNull();
  });

  it('GY-0017: tự đăng xuất trong khi thẻ khác đang đăng nhập người khác, tải lại vẫn ở màn hình đăng nhập; đăng nhập lại thì dùng bình thường', async () => {
    const tab = await reloadTab();
    tab.setToken('ma-phap-che');
    localStorage.setItem(KEY, 'ma-giam-doc');
    tab.setToken(null);
    const again = await reloadTab();
    expect(again.getToken()).toBeNull();
    expect(localStorage.getItem(KEY)).toBe('ma-giam-doc');
    again.setToken('ma-phap-che-2');
    expect((await reloadTab()).getToken()).toBe('ma-phap-che-2');
  });

  it('GY-0017: thẻ mới mở (chưa từng đăng xuất) vẫn dùng lần đăng nhập gần nhất của máy', async () => {
    localStorage.setItem(KEY, 'ma-giam-doc');
    expect((await reloadTab()).getToken()).toBe('ma-giam-doc');
  });
});
