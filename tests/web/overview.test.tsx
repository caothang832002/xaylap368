// TQ-1 (docs/46, mục "Tổng quan lãnh đạo"): màn hình tổng quan — số toàn công ty và từng dự án; bấm vào số nào ra danh sách gốc số
// đó; số người xem không được xem hiện "không được xem" chứ không hiện 0; giao diện không tự cộng.
import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { hiddenNote, needsAttention, sourcePath, type Overview, type OverviewKey, type OverviewProject } from '../../app/web/src/overview/model';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const numbers = {
  giaTriHopDong368: '1400000000', daNghiemThu368: '320000000', daXuatHoaDon368: '200000000', daThu368: '150000000', conPhaiThu368: '150000000', phaiThuQuaHan368: '50000000', conPhaiTra: '108000000', phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '90000000', tamUngGiaoChuaThuHoi: '20000000', baoLanhSapHetHan: 1, baoLanhQuaHan: 0, nhatKyChoXacNhan: 2, nhatKyQuaHanXacNhan: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 0,
  phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
};
const P1: OverviewProject = { duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu vượt sông giả lập', coLienDanh: true, soHopDongGiaoThauBiChe: 0, ...numbers };
const P2: OverviewProject = {
  duAnId: 'p2', ma: 'DA-GL-02', ten: 'Đường nối khu công nghiệp giả lập', coLienDanh: false, soHopDongGiaoThauBiChe: 1,
  giaTriHopDong368: '500000000', daNghiemThu368: null, daXuatHoaDon368: null, daThu368: null, conPhaiThu368: null, phaiThuQuaHan368: null, conPhaiTra: null, phaiTraQuaHan: null, tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: null,
  baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: null, vuotDinhMucCanDuyet: null,
  phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
};
const OVERVIEW: Overview = {
  ngay: '2026-11-27T00:00:00.000Z', mocNhacBaoLanhNgay: [30, 15, 7], nhatKyChoXacNhanNgay: 3, duAn: [P1, P2],
  // Số tổng cố ý KHÔNG bằng tổng hai dòng trên màn hình (máy chủ mới là nơi tính): màn hình phải hiện đúng số máy chủ trả.
  tong: { ...numbers, giaTriHopDong368: '1900000007', soDuAnKhongCong: { daNghiemThu368: 1, daXuatHoaDon368: 1, daThu368: 1, conPhaiThu368: 1, phaiThuQuaHan368: 1, conPhaiTra: 1, phaiTraQuaHan: 1, tamUngGiaoChuaThuHoi: 1, vuotDinhMucCanhBao: 1, vuotDinhMucCanDuyet: 1 } },
  ghiChu: ['Số của 368 chỉ tính phần việc của 368 trong liên danh, không cộng phần của thành viên khác.'],
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TQ-1: hàm thuần và định tuyến', () => {
  it('mỗi số có đường dẫn tới danh sách gốc của nó trong dự án', () => {
    const path = (key: OverviewKey) => sourcePath(key, 'p1');
    expect([path('giaTriHopDong368'), path('daNghiemThu368'), path('daXuatHoaDon368'), path('daThu368')]).toEqual(['du-an/p1', 'du-an/p1/dong-tien/tong-hop', 'du-an/p1/dong-tien/hoa-don', 'du-an/p1/dong-tien/thu-chi']);
    expect([path('conPhaiThu368'), path('phaiThuQuaHan368'), path('conPhaiTra'), path('phaiTraQuaHan')]).toEqual(Array(4).fill('du-an/p1/dong-tien/cong-no'));
    expect([path('tamUngNhanChuaThuHoi368'), path('tamUngGiaoChuaThuHoi'), path('baoLanhSapHetHan'), path('baoLanhQuaHan')]).toEqual(['du-an/p1', 'du-an/p1', 'bao-lanh', 'bao-lanh']);
    expect([path('nhatKyChoXacNhan'), path('nhatKyQuaHanXacNhan'), path('vuotDinhMucCanhBao'), path('vuotDinhMucCanDuyet')]).toEqual(['du-an/p1/nhat-ky/lich', 'du-an/p1/nhat-ky/lich', 'du-an/p1/kho/dinh-muc', 'du-an/p1/kho/dinh-muc']);
    // Các đường dẫn này đều là trang có thật của ứng dụng.
    expect(parseRoute('#/du-an/p1/dong-tien/cong-no')).toEqual({ page: 'dong-tien-du-an', id: 'p1', tab: 'cong-no', contractId: null });
    expect(parseRoute('#/du-an/p1/kho/dinh-muc')).toMatchObject({ page: 'kho-du-an', tab: 'dinh-muc' });
    expect(parseRoute('#/du-an/p1/nhat-ky/lich')).toEqual({ page: 'nhat-ky-du-an', id: 'p1', tab: 'lich' });
    expect(parseRoute('#/tong-quan')).toEqual({ page: 'tong-quan', tab: 'tien' });
  });

  it('ghi chú dự án không cộng được; dự án cần chú ý khi có nợ quá hạn, bảo lãnh quá hạn, vượt định mức cần duyệt, nhật ký quá hạn', () => {
    expect(hiddenNote(OVERVIEW.tong, 'daThu368')).toBe('chưa gồm 1 dự án bạn không được xem số này');
    expect(hiddenNote(OVERVIEW.tong, 'giaTriHopDong368')).toBeNull();
    const calm = { ...numbers, phaiThuQuaHan368: '0', nhatKyQuaHanXacNhan: 0 };
    expect(needsAttention(calm)).toBe(false);
    expect([needsAttention({ ...calm, phaiThuQuaHan368: '1' }), needsAttention({ ...calm, phaiTraQuaHan: '5' }), needsAttention({ ...calm, baoLanhQuaHan: 1 }), needsAttention({ ...calm, vuotDinhMucCanDuyet: 1 }), needsAttention({ ...calm, nhatKyQuaHanXacNhan: 1 })]).toEqual([true, true, true, true, true]);
    expect(needsAttention({ ...calm, phaiThuQuaHan368: null, vuotDinhMucCanDuyet: null, baoLanhSapHetHan: 3, vuotDinhMucCanhBao: 2 })).toBe(false); // số bị che, số mới ở mức nhắc: chưa tô
    expect(needsAttention(P2)).toBe(false);
  });

  it('mục Tổng quan của menu đã mở được, ai đăng nhập cũng thấy (máy chủ lọc số theo quyền)', () => {
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'tong-quan')!;
    expect(item.soon).toBeUndefined();
    expect(item.path(null)).toBe('tong-quan');
    expect(item.pages).toEqual(['tong-quan']);
    expect(visibleMenu(null).flatMap((g) => g.items.map((i) => i.id))).toContain('tong-quan');
  });
});

describe('TQ-1: màn hình tổng quan', () => {
  it('hiện số toàn công ty do máy chủ trả (không tự cộng) kèm ghi chú dự án không cộng được', async () => {
    const server = mockServer({ '/api/tong-quan': OVERVIEW });
    render(<OverviewPage />);
    await screen.findByText('Toàn công ty');
    const kpi = (label: string) => screen.getAllByText(label).map((el) => el.closest('.ui-so-lieu')).find(Boolean) as HTMLElement;
    expect(kpi('Giá trị hợp đồng phần 368')).toHaveTextContent('1.900.000.007 đ'); // đúng số máy chủ, không phải 1.400.000.000 + 500.000.000
    expect(kpi('Đã nghiệm thu')).toHaveTextContent('320.000.000 đ');
    expect(kpi('Đã nghiệm thu')).toHaveTextContent('chưa gồm 1 dự án bạn không được xem số này');
    expect(kpi('Đã thu')).toHaveTextContent('150.000.000 đ');
    expect(kpi('Phải thu đã quá hạn')).toHaveTextContent('50.000.000 đ');
    expect(kpi('Phải thu đã quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(kpi('Phải trả thầu phụ đã quá hạn')).toHaveClass('ui-so-lieu-dat');
    expect(kpi('Tạm ứng đã nhận chưa thu hồi')).toHaveTextContent('90.000.000 đ');
    expect(kpi('Bảo lãnh sắp hết hạn')).toHaveTextContent('trong 30 ngày tới · đã quá hạn: 0');
    expect(within(kpi('Bảo lãnh sắp hết hạn')).getByRole('link', { name: 'mở sổ bảo lãnh' })).toHaveAttribute('href', '#/bao-lanh');
    expect(kpi('Xuất vật tư vượt định mức')).toHaveTextContent('1');
    expect(kpi('Nhật ký chưa xác nhận')).toHaveTextContent('trong đó 1 đã gửi quá 3 ngày');
    expect(screen.getByText(/Số liệu tại ngày 27\/11\/2026, gồm 2 dự án bạn được xem/)).toBeInTheDocument();
    // M18-2b, M21-11b và GD-7: các khối phụ của Tổng quan 2.0 chỉ gọi API đọc toàn công ty có sẵn, không gọi lẻ theo từng dự án để tự cộng.
    const auxReads = (u: string) =>
      u === '/api/chi-tieu/ky-nay' ||
      u === '/api/dau-thau/co-hoi' ||
      u === '/api/du-an' ||
      u.startsWith('/api/don-vi?') || // M32-4: danh mục khu vực, đội cho bộ lọc
      u === '/api/cong-no' ||
      u === '/api/nhac-han' ||
      u.startsWith('/api/san-luong/cong-ty?');
    await waitFor(() => expect(server.calls.map((c) => c.url).filter((u) => !auxReads(u)).sort()).toEqual(['/api/cau-hinh-khoi-tao-du-an', '/api/toi', '/api/tong-quan', '/api/tong-quan/bo-sung?soNgay=7', '/api/tong-quan/san-luong'])); // không gọi lẻ từng phân hệ để tự cộng
  });

  it('bấm vào số nào của một dự án ra danh sách gốc số đó; số 0 không là đường dẫn', async () => {
    mockServer({ '/api/tong-quan': OVERVIEW });
    render(<OverviewPage />);
    const table = await screen.findByRole('table', { name: 'Tiền theo từng dự án' });
    const row = within(table).getByText('DA-GL-01').closest('tr')!;
    const link = (text: string) => within(row).getByRole('link', { name: text });
    expect(link('DA-GL-01')).toHaveAttribute('href', '#/du-an/p1');
    expect(link('1.400.000.000')).toHaveAttribute('href', '#/du-an/p1');
    expect(link('320.000.000')).toHaveAttribute('href', '#/du-an/p1/dong-tien/tong-hop');
    expect(link('200.000.000')).toHaveAttribute('href', '#/du-an/p1/dong-tien/hoa-don');
    expect(within(row).getAllByRole('link', { name: '150.000.000' }).map((a) => a.getAttribute('href'))).toEqual(['#/du-an/p1/dong-tien/thu-chi', '#/du-an/p1/dong-tien/cong-no']);
    expect(link('50.000.000')).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no');
    expect(link('90.000.000')).toHaveAttribute('href', '#/du-an/p1');
    expect(within(row).getByText('Có liên danh')).toBeInTheDocument();
    expect(row).toHaveClass('ui-dong-cho'); // có nợ quá hạn, nhật ký quá hạn xác nhận

    const watch = screen.getByRole('table', { name: 'Việc cần theo dõi theo từng dự án' });
    const watchRow = within(watch).getByText('DA-GL-01').closest('tr')!;
    expect(within(watchRow).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/du-an/p1', '#/bao-lanh', '#/du-an/p1/kho/dinh-muc', '#/du-an/p1/nhat-ky/lich', '#/du-an/p1/nhat-ky/lich']);
    expect(screen.getByText(/Dự án có hợp đồng liên danh: đã nghiệm thu, đã xuất hóa đơn, đã thu/)).toBeInTheDocument();
  });

  it('số người xem không được xem hiện "không được xem", không hiện 0 và không có đường dẫn', async () => {
    mockServer({ '/api/tong-quan': OVERVIEW });
    render(<OverviewPage />);
    const row = within(await screen.findByRole('table', { name: 'Tiền theo từng dự án' })).getByText('DA-GL-02').closest('tr')!;
    expect(within(row).getAllByText('không được xem')).toHaveLength(7); // nghiệm thu, hóa đơn, đã thu, còn phải thu, phải thu quá hạn, phải trả quá hạn, tạm ứng thầu phụ
    expect(within(row).getByRole('link', { name: '500.000.000' })).toHaveAttribute('href', '#/du-an/p2');
    expect(within(row).getAllByRole('link')).toHaveLength(2); // chỉ mã dự án và giá trị hợp đồng
    expect(row).not.toHaveClass('ui-dong-cho');
    const watchRow = within(screen.getByRole('table', { name: 'Việc cần theo dõi theo từng dự án' })).getByText('DA-GL-02').closest('tr')!;
    expect(within(watchRow).getAllByText('không được xem')).toHaveLength(2); // vượt định mức: không có quyền xem kho
    expect(screen.getByText(/còn hợp đồng giao thầu bạn không được xem đơn giá/)).toBeInTheDocument();
  });

  it('chưa được giao dự án nào: nói rõ, không hiện bảng trống; máy chủ từ chối thì hiện lỗi', async () => {
    const zero = Object.fromEntries(Object.entries(numbers).map(([k, v]) => [k, typeof v === 'number' ? 0 : '0'])) as typeof numbers;
    mockServer({ '/api/tong-quan': { ...OVERVIEW, duAn: [], tong: { ...zero, soDuAnKhongCong: {} } } });
    const { unmount } = render(<OverviewPage />);
    expect(await screen.findByText('Bạn chưa được giao dự án nào.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Việc cần theo dõi theo từng dự án' })).toBeNull();
    expect(screen.queryByText(/Dự án có hợp đồng liên danh/)).toBeNull();
    unmount();
    mockServer({ '/api/tong-quan': () => ({ status: 500, body: { message: 'Máy chủ gặp lỗi giả lập.' } }) });
    render(<OverviewPage />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Máy chủ gặp lỗi giả lập.'));
  });
});

describe('M11-7: thay đổi hợp đồng trên tổng quan (docs/47 mục 10)', () => {
  const kpi = (name: string) => screen.getByText(name, { selector: '.ui-so-lieu-nhan' }).closest('.ui-so-lieu') as HTMLElement;

  it('ba số mới có đường dẫn tới danh sách gốc: phát sinh, gia hạn chờ chấp thuận mở sổ thay đổi của dự án; mốc quá hạn mở trung tâm nhắc hạn; dự án có mốc quá hạn là dự án cần chú ý', () => {
    expect((['phatSinhChoChapThuan', 'soPhatSinhChoChapThuan', 'giaHanChoChapThuan', 'soNgayGiaHanChoChapThuan'] as OverviewKey[]).map((k) => sourcePath(k, 'p1'))).toEqual(Array(4).fill('du-an/p1/thay-doi'));
    expect(sourcePath('mocQuaHan', 'p1')).toBe('nhac-han');
    expect(parseRoute('#/du-an/p1/thay-doi')).toMatchObject({ page: 'thay-doi-du-an', id: 'p1' });
    expect(parseRoute('#/nhac-han')).toEqual({ page: 'nhac-han' });
    const quiet = { ...numbers, phaiThuQuaHan368: '0', nhatKyQuaHanXacNhan: 0, mocQuaHan: 0 };
    expect(needsAttention(quiet)).toBe(false);
    expect(needsAttention({ ...quiet, mocQuaHan: 1 })).toBe(true);
    // Phát sinh, gia hạn đang chờ bên giao thầu trả lời chưa phải việc "quá hạn": không tô màu dự án chỉ vì thế.
    expect(needsAttention({ ...quiet, soPhatSinhChoChapThuan: 3, giaHanChoChapThuan: 2 })).toBe(false);
  });

  it('TC-PL-018, PL-27: ba ô số liệu và ba cột theo dự án hiện đúng số máy chủ trả; ghi rõ phát sinh chờ chấp thuận là giá trị đề nghị, chưa được thanh toán; gia hạn chưa chấp thuận thì ngày mốc chưa đổi', async () => {
    // Số tổng cố ý khác tổng các dòng: màn hình không tự cộng.
    const busy = { ...P1, phatSinhChoChapThuan: '44975000', soPhatSinhChoChapThuan: 1, giaHanChoChapThuan: 1, soNgayGiaHanChoChapThuan: 12, mocQuaHan: 1 };
    mockServer({ '/api/tong-quan': { ...OVERVIEW, duAn: [busy, P2], tong: { ...OVERVIEW.tong, phatSinhChoChapThuan: '44975007', soPhatSinhChoChapThuan: 4, giaHanChoChapThuan: 3, soNgayGiaHanChoChapThuan: 31, mocQuaHan: 2 } } });
    render(<OverviewPage />);
    await screen.findByText('Phát sinh chờ chấp thuận', { selector: '.ui-so-lieu-nhan' });
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('44.975.007 đ');
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('4 thay đổi đã trình, chưa có quyết định · giá trị đề nghị, chưa được thanh toán');
    expect(kpi('Gia hạn chờ chấp thuận')).toHaveTextContent('3tổng 31 ngày đề nghị · chưa chấp thuận thì ngày mốc chưa đổi');
    expect(kpi('Mốc hợp đồng quá hạn')).toHaveTextContent('2');
    expect(kpi('Mốc hợp đồng quá hạn')).toHaveClass('ui-so-lieu-loi');
    expect(within(kpi('Mốc hợp đồng quá hạn')).getByRole('link', { name: 'mở trung tâm nhắc hạn' })).toHaveAttribute('href', '#/nhac-han');
    const table = screen.getByRole('table', { name: 'Việc cần theo dõi theo từng dự án' });
    const first = within(table).getAllByRole('row')[1];
    expect(within(first).getByRole('link', { name: '44.975.000' })).toHaveAttribute('href', '#/du-an/p1/thay-doi');
    const links = within(first).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(links).toContain('#/nhac-han');
    // Dự án không có thay đổi nào: hiện 0, không có đường dẫn.
    const second = within(table).getAllByRole('row')[2];
    expect(within(second).queryByRole('link', { name: '0' })).toBeNull();
  });

  it('không có phát sinh, gia hạn chờ và mốc quá hạn: ba ô ở màu bình thường', async () => {
    mockServer({ '/api/tong-quan': { ...OVERVIEW, tong: { ...OVERVIEW.tong, phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0 } } });
    render(<OverviewPage />);
    await screen.findByText('Mốc hợp đồng quá hạn', { selector: '.ui-so-lieu-nhan' });
    for (const name of ['Phát sinh chờ chấp thuận', 'Gia hạn chờ chấp thuận', 'Mốc hợp đồng quá hạn']) expect(kpi(name)).toHaveClass('ui-so-lieu-dat');
    expect(kpi('Phát sinh chờ chấp thuận')).toHaveTextContent('0 đ');
  });
});


describe('M12-7d: tổng quan — tiến độ và chi phí theo từng dự án', () => {
  it('% tiến độ thực tế, kế hoạch, chênh lệch và % chi phí (vượt tô đỏ, có nhãn); dự án chưa có tiến độ hay không được xem chi phí ghi rõ', async () => {
    const withProgress = { ...P1, tienDoThucTePhanVan: 3000, tienDoKeHoachPhanVan: 4500, tienDoChenhLechPhanVan: -1500, tienDoSoViecCham: 2, chiPhiThucHienPhanVan: 10_250, chiPhiMuc: 'DO' as const };
    const without = { ...P2, tienDoThucTePhanVan: null, tienDoKeHoachPhanVan: null, tienDoChenhLechPhanVan: null, tienDoSoViecCham: null, chiPhiThucHienPhanVan: null, chiPhiMuc: null };
    mockServer({ '/api/tong-quan': { ...OVERVIEW, duAn: [withProgress, without] } });
    render(<OverviewPage />);
    const table = await screen.findByRole('table', { name: 'Tiến độ và chi phí theo từng dự án' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(within(rows[0]).getByRole('link', { name: '30%' }).getAttribute('href')).toBe('#/du-an/p1/tien-do');
    expect(within(rows[0]).getByText('45%')).toBeTruthy();
    expect(within(rows[0]).getByText('−15%')).toBeTruthy();
    expect(within(rows[0]).getByRole('link', { name: '102,5%' }).getAttribute('href')).toBe('#/du-an/p1/chi-phi');
    expect(within(rows[0]).getByText('Vượt')).toBeTruthy();
    expect(rows[0].className).toMatch(/loi/);
    expect(within(rows[1]).getByText('chưa có tiến độ')).toBeTruthy();
    expect(within(rows[1]).getByText('không có số')).toBeTruthy();
  });
});
