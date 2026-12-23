// TQ-5 (docs/58 mục D.5): bốn thẻ Tổng quan. Mọi số tiền là số máy chủ trả, giao diện không cộng trừ.
// Điện thoại: lưới nhật ký và biểu đồ cột nằm trong khung cuộn, chuỗi giá trị xếp một cột dưới 720px.
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { cashBars, chainWidthPercent, isDiaryWindow, partnerDebtPath, progressBarPercent } from '../../app/web/src/overview/supplement-view';
import type { MaterialOverview, OverviewSupplement } from '../../app/web/src/overview/supplement-view';
import type { FieldPhotoPageData } from '../../app/web/src/overview/field-photos';
import type { Overview, OverviewProject } from '../../app/web/src/overview/model';
import { OverviewPage } from '../../app/web/src/pages/OverviewPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const numbers = {
  giaTriHopDong368: '1000', daNghiemThu368: '0', daXuatHoaDon368: '0', daThu368: '0', conPhaiThu368: '0', phaiThuQuaHan368: '0', conPhaiTra: '0', phaiTraQuaHan: '0',
  tamUngNhanChuaThuHoi368: '0', tamUngGiaoChuaThuHoi: '0', baoLanhSapHetHan: 0, baoLanhQuaHan: 0, nhatKyChoXacNhan: 0, nhatKyQuaHanXacNhan: 0, vuotDinhMucCanhBao: 0, vuotDinhMucCanDuyet: 0,
  phatSinhChoChapThuan: '0', soPhatSinhChoChapThuan: 0, giaHanChoChapThuan: 0, soNgayGiaHanChoChapThuan: 0, mocQuaHan: 0,
};
const PROJECT: OverviewProject = {
  duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', coLienDanh: false, soHopDongGiaoThauBiChe: 0, ...numbers,
  tienDoThucTePhanVan: 15000, tienDoKeHoachPhanVan: 4000, tienDoChenhLechPhanVan: -11000,
};
const OVERVIEW: Overview = {
  ngay: '2026-11-29T00:00:00.000Z', mocNhacBaoLanhNgay: [30], nhatKyChoXacNhanNgay: 3, duAn: [PROJECT],
  tong: { ...numbers, soDuAnKhongCong: {} },
  ghiChu: ['Ghi chú giả lập.'],
};

const SUPPLEMENT: OverviewSupplement = {
  ngay: '2026-11-29T00:00:00.000Z', soNgay: 7, thang: '2026-11',
  cauHinh: { coDangDung: [{ ma: 'nhatKyThieu', ten: 'Nhật ký thiếu' }], nguongThieuNhatKy: 2 },
  oSo: {
    phatSinh: '15', sanLuongThucHienThang: '20', sanLuongNghiemThuThang: '30',
    tyLeDeNghiTrenSanLuong: { tuSo: '10', mauSo: '20', tyLePhanVan: 5000, nhan: null },
    soDuAnChamTienDo: 1, soDuAnRuiRo: 1,
  },
  nhatKy: {
    tuNgay: '2026-11-23', denNgay: '2026-11-29',
    duAn: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', canhBao: true, soNgayThieuLienTiep: 2, o: [{ ngay: '2026-11-23', trangThai: 'DA_XAC_NHAN' }] }],
  },
  chuY: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', diem: 99, co: [{ ma: 'nhatKyThieu', ten: 'Nhật ký thiếu', trongSo: 17 }, { ma: 'chamTienDoDo', ten: 'Chậm tiến độ', trongSo: 19 }] }],
  xepHang: {
    giaTriHopDong: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', soTien: '1000' }],
    phatSinh: [],
    phaiThu: [],
  },
  tyLeDeNghi: { yNghia: 'Tử số là đề nghị, mẫu số là sản lượng.', thuocDo: 'nhật ký đã xác nhận' },
  dongTien: {
    thucTe: [{ thang: '2026-11', thu: '1000', chi: '400', thuan: '700', luyKe: '700' }],
    duBao: [{ thang: '2026-12', thu: '0', chi: '0', thuan: '0', luyKe: '700' }],
  },
  chuoiGiaTri: {
    thu: [
      { ma: 'GIA_TRI_HOP_DONG', ten: 'Giá trị hợp đồng hiện hành', soTien: '1000' },
      { ma: 'DA_THU', ten: 'Đã thu', soTien: '7' },
    ],
    tamUngChuaThuHoi: '0',
    chi: {
      thauPhu: [{ doiTacId: 'dt1', ten: 'Thầu phụ giả lập', giaTri: '1000', daThucHien: '400', daTra: '7', duAnIds: ['p1'] }],
      nhaCungCap: [{ doiTacId: 'ncc', ten: 'Nhà cung cấp hai dự án', giaTri: '5', daThucHien: '5', daTra: '5', duAnIds: ['p1', 'p2'] }],
    },
    phaiThu: { quaHan: '3', trongHan: '4' },
    phaiTra: null,
  },
  duLieuChiPhi: {
    duAn: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', du: false, nhan: 'chưa đủ dữ liệu chi phí', khoanMucThieu: [{ ma: 'NC', ten: 'Nhân công' }], lai: null }],
    tong: { laiGop: '7', chuaGom: 2, ghiChu: 'chưa gồm 2 dự án' },
  },
};

const MATERIALS: MaterialOverview = {
  ngay: '2026-11-29T00:00:00.000Z', khoanMuc: 'VL', coKhoanMuc: true,
  nganSach: { duToan: '100000', daMua: '40000', conLai: '7', soDuAnKhongXemDuToan: 0, soDuAnKhongXemMua: 0, soDuAnKhongTinhConLai: 0 },
  duAn: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', duToan: '100000', daMua: '40000', conLai: '7' }],
  vatTuLonNhat: [{ vatTuId: 'vt1', ma: 'VT-01', ten: 'Thép giả lập', donVi: 'kg', soTien: '40000' }],
  nhaCungCap: [{ doiTacId: 'ncc', ten: 'Nhà cung cấp giả lập', soTien: '40000', duAnIds: ['p1'] }],
  ghiChu: ['Còn lại do máy chủ tính.'],
};

const PHOTOS: FieldPhotoPageData = {
  soNgay: 7, truoc: null, trangSau: null, ghiChu: 'Ảnh giả lập.',
  ngay: [{
    ngay: '2026-11-28',
    anh: [{
      id: 'a1', tenTep: 'be-tong.jpg', loaiMime: 'image/jpeg', nguon: 'NHAT_KY', tenNguon: 'Nhật ký', duAnId: 'p1', maDuAn: 'DA-GL-01', tenDuAn: 'Cầu giả lập',
      hangMuc: [], thoiDiemChup: '2026-11-28T02:00:00.000Z', lucTai: '2026-11-28T03:00:00.000Z',
      thuNho: '/anh-hien-truong/a1/thu-nho', anh: '/anh-hien-truong/a1/anh',
      chungTu: { loai: 'NHAT_KY', id: 'd1', duongDan: 'nhat-ky/d1', nhan: 'Nhật ký' }, nhomCamera: null,
    }],
  }],
};

function routes(extra: Record<string, unknown> = {}) {
  return mockServer({
    '/api/tong-quan': OVERVIEW,
    '/api/tong-quan/bo-sung': SUPPLEMENT,
    '/api/tong-quan/vat-tu': MATERIALS,
    '/api/anh-hien-truong': PHOTOS,
    '/api/du-an': [],
    ...extra,
  });
}

const kpi = (label: string) => screen.getByText(label, { selector: '.ui-so-lieu-nhan', exact: true }).closest('.ui-so-lieu') as HTMLElement;

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TQ-5: định tuyến và tỷ lệ hiển thị', () => {
  it('bốn thẻ, thẻ lạ quay về Tiền', () => {
    expect(parseRoute('#/tong-quan')).toEqual({ page: 'tong-quan', tab: 'tien' });
    expect(parseRoute('#/tong-quan/tien')).toEqual({ page: 'tong-quan', tab: 'tien' });
    expect(parseRoute('#/tong-quan/thi-cong')).toEqual({ page: 'tong-quan', tab: 'thi-cong' });
    expect(parseRoute('#/tong-quan/anh')).toEqual({ page: 'tong-quan', tab: 'anh' });
    expect(parseRoute('#/tong-quan/vat-tu')).toEqual({ page: 'tong-quan', tab: 'vat-tu' });
    expect(parseRoute('#/tong-quan/khong-co')).toEqual({ page: 'tong-quan', tab: 'tien' });
  });

  it('chiều cao cột và bề rộng thanh dùng phép chia số nguyên; đối tác một dự án mới có đường dẫn công nợ', () => {
    const bars = cashBars([{ thang: '2026-11', thu: '2', chi: '0', thuan: '9', luyKe: '9' }], [{ thang: '2026-12', thu: '3', chi: '0', thuan: '0', luyKe: '9' }], 100);
    expect(bars[0]!.thuCao).toBe(66);
    expect(bars[1]!.duBao).toBe(true);
    expect(chainWidthPercent('7', '10')).toBe('70%');
    expect(chainWidthPercent(null, '10')).toBe('0%');
    expect(progressBarPercent(15000)).toBe('100%');
    expect(progressBarPercent(0)).toBe('0%');
    expect(progressBarPercent(null)).toBe('0%');
    expect(partnerDebtPath('thau-phu', ['p1'])).toBe('du-an/p1/dong-tien/cong-no');
    expect(partnerDebtPath('nha-cung-cap', ['p1'])).toBe('du-an/p1/kho/cong-no');
    expect(partnerDebtPath('nha-cung-cap', ['p1', 'p2'])).toBeNull();
    expect(isDiaryWindow('14')).toBe(true);
    expect(isDiaryWindow('8')).toBe(false);
  });

  it('khung biểu đồ cuộn ngang và chuỗi giá trị xếp một cột trên màn hẹp', () => {
    const css = readFileSync('app/web/src/components/ui/ui.css', 'utf8');
    const chart = css.slice(css.indexOf('.ui-dong-tien-khung'), css.indexOf('.ui-dong-tien-ve'));
    expect(chart).toContain('overflow-x: auto');
    expect(chart).toContain('max-width: 100%');
    expect(css).toContain('min-width: 720px');
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*\.ui-chuoi-dong[\s\S]*grid-template-columns:\s*1fr/);
    expect(css).toMatch(/\.ui-bang\s*\{[^}]*min-width:\s*640px/);
    expect(css).toMatch(/\.ui-bang-khung\s*\{[^}]*overflow:\s*auto/);
  });
});

describe('TQ-5: thẻ Tiền', () => {
  it('hiện số máy chủ trả, không hiện hiệu của các số khác trên màn hình', async () => {
    const server = routes();
    render(<OverviewPage tab="tien" />);
    await screen.findByText('Số liệu bổ sung');
    const tabs = screen.getByRole('navigation', { name: 'Các phần của tổng quan' });
    expect(within(tabs).getByRole('link', { name: 'Tiền' })).toHaveAttribute('href', '#/tong-quan');
    expect(within(tabs).getByRole('link', { name: 'Thi công' })).toHaveAttribute('href', '#/tong-quan/thi-cong');
    expect(within(tabs).getByRole('link', { name: 'Ảnh hiện trường' })).toHaveAttribute('href', '#/tong-quan/anh');
    expect(within(tabs).getByRole('link', { name: 'Vật tư' })).toHaveAttribute('href', '#/tong-quan/vat-tu');
    expect(kpi('Phát sinh')).toHaveTextContent('15 đ');
    expect(kpi('Sản lượng thực hiện tháng')).toHaveTextContent('20 đ');
    expect(kpi('Sản lượng nghiệm thu tháng')).toHaveTextContent('30 đ');
    expect(kpi('Tỷ lệ đề nghị / sản lượng')).toHaveTextContent('50%');
    expect(kpi('Dự án chậm tiến độ')).toHaveTextContent('1');
    expect(kpi('Dự án có rủi ro')).toHaveTextContent('1');
    expect(kpi('Lãi gộp các dự án đủ dữ liệu')).toHaveTextContent('7 đ');
    expect(kpi('Lãi gộp các dự án đủ dữ liệu')).toHaveTextContent('chưa gồm 2 dự án');
    const cost = screen.getByRole('table', { name: 'Đủ dữ liệu chi phí theo dự án' });
    expect(within(cost).getByText('chưa đủ dữ liệu chi phí')).toBeTruthy();
    expect(within(cost).getByText('Nhân công')).toBeTruthy();
    const cash = screen.getByRole('table', { name: 'Dòng tiền theo tháng' });
    const november = within(cash).getByText('11/26').closest('tr')!;
    expect(within(november).getByText('1.000 đ')).toBeTruthy();
    expect(within(november).getByText('400 đ')).toBeTruthy();
    expect(within(november).getAllByText('700 đ')).toHaveLength(2);
    expect(november).not.toHaveTextContent('600');
    const svg = screen.getByRole('img', { name: 'Biểu đồ cột dòng tiền 1 tháng thực tế và 1 tháng dự báo' });
    expect(svg.querySelector('.ui-dong-tien-thu')).toHaveAttribute('height', '120');
    expect(svg.querySelector('.ui-dong-tien-chi')).toHaveAttribute('height', '48');
    expect(svg.querySelector('.ui-dong-tien-du-bao')).toBeTruthy();
    expect(svg.closest('.ui-dong-tien-khung')).toBeTruthy();
    const chain = screen.getByRole('heading', { name: 'Chuỗi giá trị' }).closest('section')!;
    expect(within(chain).getByText('Đã thu').closest('.ui-chuoi-dong')).toHaveTextContent('7 đ');
    expect(screen.getByRole('link', { name: 'Thầu phụ giả lập' })).toHaveAttribute('href', '#/du-an/p1/dong-tien/cong-no');
    expect(screen.getByText('Nhà cung cấp hai dự án').closest('a')).toBeNull();
    expect(screen.getByText('Phải trả').parentElement).toHaveTextContent('không được xem');
    // M18-2b, M21-11b và GD-7: ô Chỉ tiêu kỳ này và các biểu đồ Tổng quan 2.0 gọi API đọc toàn công ty sẵn có, không cộng lẻ từng dự án.
    const auxReads = (u: string) =>
      u === '/api/chi-tieu/ky-nay' ||
      u === '/api/dau-thau/co-hoi' ||
      u === '/api/du-an' ||
      u.startsWith('/api/don-vi?') || // M32-4: danh mục khu vực, đội cho bộ lọc
      u === '/api/cong-no' ||
      u === '/api/nhac-han' ||
      u.startsWith('/api/san-luong/cong-ty?');
    await waitFor(() => expect(server.calls.map((call) => call.url).filter((u) => !auxReads(u)).sort()).toEqual(['/api/cau-hinh-khoi-tao-du-an', '/api/toi', '/api/tong-quan', '/api/tong-quan/bo-sung?soNgay=7', '/api/tong-quan/san-luong']));
  });

  it('không có quyền dòng tiền thì không vẽ biểu đồ 0', async () => {
    routes({ '/api/tong-quan/bo-sung': { ...SUPPLEMENT, dongTien: null, duLieuChiPhi: { ...SUPPLEMENT.duLieuChiPhi, tong: { laiGop: null, chuaGom: 2, ghiChu: null } } } });
    render(<OverviewPage tab="tien" />);
    await screen.findByText('Số liệu bổ sung');
    expect(screen.getByText('Dòng tiền 12 tháng').closest('section, article, div')).toHaveTextContent('không được xem');
    expect(screen.queryByRole('img', { name: /Biểu đồ cột dòng tiền/ })).toBeNull();
    expect(kpi('Lãi gộp các dự án đủ dữ liệu')).toHaveTextContent('chưa đủ dữ liệu chi phí');
  });
});

describe('TQ-5: thẻ Thi công', () => {
  it('lưới nhật ký nằm trong khung bảng, điểm chú ý là số máy chủ, đổi số ngày thì hỏi lại', async () => {
    const server = routes();
    render(<OverviewPage tab="thi-cong" />);
    const grid = await screen.findByRole('table', { name: 'Lưới nộp nhật ký' });
    expect(grid.closest('.ui-bang-khung')).toBeTruthy();
    expect(within(grid).getByRole('link', { name: 'DA-GL-01 23/11/2026 Đã xác nhận' })).toHaveAttribute('href', '#/du-an/p1/nhat-ky/lich');
    const progress = screen.getByText('Thực tế 150%').closest('li')!;
    expect(progress.querySelector('.ui-tien-trinh')?.getAttribute('style')).toContain('100%');
    expect(within(progress).getByRole('link', { name: 'DA-GL-01' })).toHaveAttribute('href', '#/du-an/p1/tien-do');
    const watch = screen.getByRole('table', { name: 'Năm dự án cần chú ý' });
    const row = within(watch).getByText('99').closest('tr')!;
    expect(within(row).getByText('Nhật ký thiếu, Chậm tiến độ')).toBeTruthy();
    expect(row).not.toHaveTextContent('17');
    expect(row).not.toHaveTextContent('19');
    expect(screen.getByRole('note')).toHaveTextContent('Cờ đang dùng: Nhật ký thiếu');
    fireEvent.change(screen.getByLabelText('Số ngày'), { target: { value: '14' } });
    await waitFor(() => expect(server.calls.some((call) => call.url === '/api/tong-quan/bo-sung?soNgay=14')).toBe(true));
    expect(server.calls.some((call) => call.url.includes('/api/tong-quan/vat-tu'))).toBe(false);
  });
});

describe('TQ-5: thẻ Vật tư và Ảnh hiện trường', () => {
  it('còn lại hiện đúng số máy chủ, không hiện ngân sách trừ đã mua', async () => {
    const server = routes();
    render(<OverviewPage tab="vat-tu" />);
    await screen.findByText('Ngân sách vật tư');
    expect(kpi('Ngân sách VL')).toHaveTextContent('100.000 đ');
    expect(kpi('Đã mua')).toHaveTextContent('40.000 đ');
    expect(kpi('Còn lại')).toHaveTextContent('7 đ');
    expect(kpi('Còn lại')).not.toHaveTextContent('60.000 đ');
    const projects = screen.getByRole('table', { name: 'Vật tư theo dự án' });
    expect(within(projects).getAllByText('7 đ').length).toBeGreaterThan(0);
    expect(screen.getByText('Thép giả lập')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nhà cung cấp giả lập' })).toHaveAttribute('href', '#/du-an/p1/kho/cong-no');
    expect(server.calls.map((call) => call.url).filter((u) => !u.startsWith('/api/don-vi?')).sort()).toEqual(['/api/cau-hinh-khoi-tao-du-an', '/api/tong-quan', '/api/tong-quan/vat-tu']); // M32-4: bỏ danh mục khu vực của bộ lọc
  });

  it('không được xem giá thì không hiện bảng 0', async () => {
    routes({
      '/api/tong-quan/vat-tu': {
        ...MATERIALS,
        nganSach: { duToan: null, daMua: null, conLai: null, soDuAnKhongXemDuToan: 1, soDuAnKhongXemMua: 1, soDuAnKhongTinhConLai: 1 },
        duAn: [{ duAnId: 'p1', ma: 'DA-GL-01', ten: 'Cầu giả lập', duToan: null, daMua: null, conLai: null }],
        vatTuLonNhat: null,
        nhaCungCap: null,
      },
    });
    render(<OverviewPage tab="vat-tu" />);
    await screen.findByText('Ngân sách vật tư');
    expect(kpi('Còn lại')).toHaveTextContent('không được xem');
    expect(screen.getByText('10 vật tư giá trị mua lớn nhất').closest('section, article, div')).toHaveTextContent('không được xem');
    expect(screen.queryByRole('table', { name: '10 vật tư giá trị mua lớn nhất' })).toBeNull();
    expect(screen.queryByRole('table', { name: 'Giá trị mua theo nhà cung cấp' })).toBeNull();
  });

  it('thẻ ảnh dùng lại lưới ảnh hiện trường', async () => {
    routes();
    render(<OverviewPage tab="anh" />);
    expect(await screen.findByRole('link', { name: 'be-tong.jpg' })).toHaveAttribute('href', '#/nhat-ky/d1');
    expect(screen.getByRole('button', { name: 'Lọc' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tải nén ảnh đã chọn' })).toBeTruthy();
    expect(screen.queryByText('Số liệu bổ sung')).toBeNull();
  });
});
