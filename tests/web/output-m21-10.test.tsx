// M21-10 (docs/54 mục 6.1 ba thẻ sau; kiểm thử M21 số 11, 13, 14 phần giao diện): thẻ Năng suất, Hao hụt, Huy động nguồn lực của màn hình
// Sản lượng. Số do máy chủ trả; giao diện chỉ hiển thị, tô màu và gửi đúng tham số. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  machineTypesOf, materialsOf, monthPeriod, normDeviationBp, periodLabel, type LossReport, type ProductivityReport, type ResourcePeriod, type ResourcePlanReport,
} from '../../app/web/src/output/model';
import { OutputProjectPage } from '../../app/web/src/pages/OutputPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const CHIEF = role('CHI_HUY_TRUONG', ['NANG_SUAT_SUA', 'SAN_LUONG_KE_HOACH_SUA', 'VAT_TU_DE_XUAT']);
const STOREKEEPER = role('THU_KHO', ['KHO_XEM']);
const WT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WBS = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MAT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const wt = { id: WT, ma: 'NEN-01', ten: 'Đắp nền giả lập', donViChuan: 'm3' };

const productivity: ProductivityReport = {
  tuNgay: '2026-09-04', denNgay: '2026-12-02', ghiChu: 'Không có năng suất từng người.',
  theoLoaiCongViec: [{
    loaiCongViec: wt, soNgay: 12, khoiLuongChuan: '1200.0000', cong: '150.0000', donViTrenCong: '8.0000', gioCongTrenDv: '1.000000',
    may: [{ loaiMay: 'MAY_DAO', gioChay: '60.0000', donViTrenGioMay: '20.0000', gioMayTrenDv: '0.050000', tyLeGioChoPhanVan: 1250 }],
    dinhMuc: { phienBan: 1, gioCongTrenDv: '0.800000', may: [] }, boThamKhao: [{ ma: 'TK-2026-0001', gioCongTrenDv: '0.900000', soNgay: 20 }],
  }],
  theoTo: [{ to: { id: 't1', ma: 'TO-01', ten: 'Tổ nền giả lập', loai: 'NOI_BO' }, loaiCongViec: wt, soNgay: 5, khoiLuongChuan: '500.0000', cong: '60.0000', donViTrenCong: '8.3333', gioCongTrenDv: '0.960000' }],
  khongTachDuocTheoTo: 2,
  theoMay: [{ may: { id: 'm1', ma: 'MD-01', ten: 'Máy đào giả lập', loaiMay: 'MAY_DAO' }, loaiCongViec: wt, soNgay: 6, khoiLuongChuan: '1200.0000', gioChay: '60.0000', donViTrenGioMay: '20.0000', tyLeGioChoPhanVan: 1250 }],
};

const lossRow = { hangMucId: WBS, hangMuc: 'Nền đường giả lập', vatTuId: MAT, maVatTu: 'XM-01', vatTu: 'Xi măng giả lập', donVi: 'tấn', coDinhMuc: true, duocPhep: '10.0000', daXuatRong: '12.0000', tonHienTruong: null, ngayKiemKeHienTruong: null, ghiChuTon: 'chưa trừ tồn hiện trường', haoHut: '2.0000', tyLePhanVan: 2000, muc: 'DO' as const, choPhep: { phanVan: 300, nguon: 'CAU_HINH' as const }, ghiChu: null };
const loss = (money: boolean): LossReport => ({
  tuNgay: '2026-12-01', denNgay: '2026-12-31', hangMucId: null, nhan: 'Hao hụt (giả lập).', duocXemGiaTri: money,
  thiCong: [{ ...lossRow, giaTriXuatRong: money ? '24000000' : null, giaTriHaoHut: money ? '4000000' : null }],
  tongTheoVatTu: [{ ...lossRow, hangMucId: null, hangMuc: null, giaTriXuatRong: money ? '24000000' : null, giaTriHaoHut: money ? '4000000' : null }],
  kho: [{ khoId: 'k1', kho: 'Kho công trường giả lập', vatTuId: MAT, maVatTu: 'XM-01', vatTu: 'Xi măng giả lập', donVi: 'tấn', tonSo: '5.0000', chenhLech: '-0.5000', tyLePhanVan: 1000, vuotChoPhep: true, phieuKiemKeIds: ['v1'], giaTriChenhLech: money ? '1000000' : null }],
});

const period = (loaiKy: 'THANG' | 'TUAN', tuNgay: string, short: boolean): ResourcePeriod => ({
  loaiKy, tuNgay, denNgay: tuNgay,
  nhanCong: { nhuCauCong: '100.0000', coTheCong: short ? '60.0000' : '120.0000', chenhCong: short ? '-40.0000' : '20.0000', thieu: short },
  may: [{ loaiMay: 'MAY_DAO', nhuCauGio: '50.0000', coTheGio: '80.0000', chenhGio: '30.0000', thieu: false }],
  vatTu: [{ vatTuId: MAT, maVatTu: 'XM-01', vatTu: 'Xi măng giả lập', donVi: 'tấn', nhuCau: '30.0000' }],
});
const resource: ResourcePlanReport = {
  ngay: '2026-12-03', nguon: 'NOI_BO', nhan: 'Kế hoạch huy động (giả lập).', keHoachDangDung: [{ keHoachId: 'pl1', hopDongId: 'c1', nam: 2026, phienBan: 1 }],
  ky: [period('THANG', '2026-12-01', true), period('THANG', '2027-01-01', false), period('TUAN', '2026-11-30', false)],
  keHoachVatTuThang: [{ thang: '2026-12', dong: [{ vatTuId: MAT, maVatTu: 'XM-01', vatTu: 'Xi măng giả lập', donVi: 'tấn', nhuCau: '30.0000', tonKhoDuAn: '5.0000', deXuatDangCho: '10.0000', deNghiThem: '15.0000' }] }],
  dongThieuHaoPhiNhanCong: [], keHoachChuaCoKhoiLuong: 0, boThamKhao: null, ghiChuDieuPhoi: [], duocGhiChu: true, duocLapDeXuat: true,
};

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

const base = (me: object) => ({ '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01' }, '/api/toi': me, '/api/du-an/p1/hang-muc': [{ id: WBS, code: 'HM-01', name: 'Nền đường giả lập', children: [] }] });

describe('M21-10: hàm thuần và đường dẫn', () => {
  it('lệch so định mức theo phần vạn tính bằng BigInt; lưới huy động lấy loại máy, vật tư trong tầm nhìn; nhãn kỳ', () => {
    expect(normDeviationBp('1.000000', '0.800000')).toBe(2500);
    expect(normDeviationBp('0.6', '0.8')).toBe(-2500);
    expect([normDeviationBp(null, '0.8'), normDeviationBp('1', '0'), normDeviationBp('1', null)]).toEqual([null, null, null]);
    expect(machineTypesOf(resource.ky)).toEqual(['MAY_DAO']);
    expect(materialsOf(resource.ky)).toEqual([{ vatTuId: MAT, nhan: 'XM-01 Xi măng giả lập', donVi: 'tấn' }]);
    expect([periodLabel({ loaiKy: 'THANG', tuNgay: '2026-12-01' }), periodLabel({ loaiKy: 'TUAN', tuNgay: '2026-11-30' })]).toEqual(['Th 12/2026', 'Tuần 30/11']);
    expect(monthPeriod('2027-02')).toEqual({ tuNgay: '2027-02-01', denNgay: '2027-02-28' });
    expect(parseRoute('#/du-an/p1/san-luong/huy-dong')).toEqual({ page: 'san-luong-du-an', id: 'p1', tab: 'huy-dong' });
  });
});

describe('M21-10: thẻ Năng suất', () => {
  it('kiểm thử 11: bảng theo loại công việc so định mức và bộ tham khảo; theo tổ, theo máy; không có cột từng người', async () => {
    const s = mockServer({ ...base(CHIEF), '/api/loai-cong-viec': [{ ...wt, laNhom: false }], '/api/du-an/p1/nang-suat': productivity, '/api/bo-tham-khao': [] });
    render(<OutputProjectPage projectId="p1" tab="nang-suat" />);
    const table = await screen.findByRole('table', { name: 'Năng suất theo loại công việc' });
    expect(within(table).getByText('1 / ĐM 0,8 (+25%)')).toBeTruthy();
    expect(within(table).getByText('MAY_DAO: 20 · chờ 12,5%')).toBeTruthy();
    expect(within(table).getByText('TK-2026-0001: 0,9 (20 ngày)')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Năng suất theo tổ đội' })).toBeTruthy();
    expect(screen.getByText(/2 dòng – ngày nhiều tổ cùng làm/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Năng suất theo máy' })).toBeTruthy();
    expect(screen.queryAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Công nhân');
    fireEvent.change(screen.getByLabelText('Loại công việc'), { target: { value: WT } });
    await waitFor(() => expect(s.calls.some((c) => c.url.includes(`/nang-suat?loaiCongViecId=${WT}`))).toBe(true));
  });

  it('kết thúc hạng mục: gửi đúng hạng mục, báo các bộ đã đề xuất', async () => {
    const s = mockServer({
      ...base(CHIEF), '/api/loai-cong-viec': [], '/api/du-an/p1/nang-suat': productivity, '/api/bo-tham-khao': [],
      [`POST /api/du-an/p1/hang-muc/${WBS}/ket-thuc`]: { boDeXuat: [{ id: 's1', ma: 'TK-2026-0002', loaiCongViecId: WT, hangMucId: WBS, tuNgay: '2026-10-01', denNgay: '2026-11-30', trangThai: 'NHAP', dieuKien: null, nhanToThauPhu: null, giaTri: [] }], boQua: [] },
    });
    render(<OutputProjectPage projectId="p1" tab="nang-suat" />);
    await screen.findByRole('table', { name: 'Năng suất theo loại công việc' });
    await waitFor(() => expect((screen.getByLabelText('Hạng mục kết thúc') as HTMLSelectElement).options.length).toBe(2));
    fireEvent.change(screen.getByLabelText('Hạng mục kết thúc'), { target: { value: WBS } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc hạng mục' }));
    expect(await screen.findByText('Đã đề xuất 1 bộ: TK-2026-0002.')).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'POST' && c.url.endsWith(`/hang-muc/${WBS}/ket-thuc`))).toBe(true);
  });
});

describe('M21-10: thẻ Hao hụt', () => {
  it('kiểm thử 13: thủ kho thấy lượng, "chưa trừ tồn", mức vượt tô đỏ; không có cột giá trị', async () => {
    const s = mockServer({ ...base(STOREKEEPER), '/api/du-an/p1/hao-hut': loss(false) });
    render(<OutputProjectPage projectId="p1" tab="hao-hut" />);
    const table = await screen.findByRole('table', { name: 'Hao hụt thi công theo vật tư' });
    expect(within(table).getByText('chưa trừ tồn hiện trường')).toBeTruthy();
    expect(within(table).getByText('Vượt định mức')).toBeTruthy();
    expect(table.querySelector('tr.ui-dong-loi')).toBeTruthy();
    expect(within(table).queryByText('Giá trị hao hụt')).toBeNull();
    const kho = screen.getByRole('table', { name: 'Hao hụt kho (chênh lệch kiểm kê)' });
    expect(within(kho).getByRole('link', { name: /Phiếu 1/ }).getAttribute('href')).toBe('#/phieu-kho/v1');
    expect(s.calls.some((c) => /\/hao-hut\?tuNgay=\d{4}-\d{2}-01&denNgay=/.test(c.url))).toBe(true);
  });

  it('người có quyền xem chi phí thấy giá trị hao hụt; lọc hạng mục gửi lên máy chủ', async () => {
    const s = mockServer({ ...base(role('GIAM_DOC_DU_AN', ['CHI_PHI_XEM'])), '/api/du-an/p1/hao-hut': loss(true) });
    render(<OutputProjectPage projectId="p1" tab="hao-hut" />);
    const table = await screen.findByRole('table', { name: 'Hao hụt thi công theo vật tư' });
    expect(within(table).getByText('4.000.000')).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Hạng mục') as HTMLSelectElement).options.length).toBe(2));
    fireEvent.change(screen.getByLabelText('Hạng mục'), { target: { value: WBS } });
    await waitFor(() => expect(s.calls.some((c) => c.url.includes(`hangMucId=${WBS}`))).toBe(true));
  });
});

describe('M21-10: thẻ Huy động nguồn lực', () => {
  const routes = () => ({
    ...base(CHIEF),
    '/api/du-an/p1/huy-dong/de-xuat-vat-tu': { ngay: null, ghiChu: 'Đề xuất vật tư theo kế hoạch huy động tháng 2026-12 (điền sẵn).', dong: [{ vatTuId: MAT, soLuong: '15.0000', ngayCan: '2026-12-01', ghiChu: 'Theo kế hoạch huy động tháng 2026-12' }] },
    '/api/du-an/p1/huy-dong': resource,
    '/api/vat-tu': [{ id: MAT, ma: 'XM-01', ten: 'Xi măng giả lập', donVi: 'tấn' }],
    '/api/du-an/p1/hop-dong': [],
  });

  it('kiểm thử 14: lưới tháng cần – có – chênh, thiếu tô đỏ; đổi nguồn hao phí gửi lên máy chủ; chia tuần', async () => {
    const s = mockServer(routes());
    render(<OutputProjectPage projectId="p1" tab="huy-dong" />);
    const grid = await screen.findByRole('table', { name: 'Lưới huy động nguồn lực' });
    expect(within(grid).getByText('Cần 100 · có 60 · chênh -40 · thiếu')).toBeTruthy();
    expect(within(grid).getByText('Cần 100 · có 120 · chênh 20')).toBeTruthy();
    expect(within(grid).getAllByText('Cần 50 · có 80 · chênh 30')).toHaveLength(2);
    expect(within(grid).getAllByText('Cần 30')).toHaveLength(2);
    expect(grid.querySelector('tr.ui-dong-loi')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Chia theo'), { target: { value: 'TUAN' } });
    expect(within(screen.getByRole('table', { name: 'Lưới huy động nguồn lực' })).getByText('Tuần 30/11')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Nguồn hao phí'), { target: { value: 'THUC_TE_30' } });
    await waitFor(() => expect(s.calls.some((c) => c.url.includes('/huy-dong?nguon=THUC_TE_30'))).toBe(true));
  });

  it('kiểm thử 14: "Tạo đề xuất vật tư" chỉ điền sẵn form — không tạo đề xuất khi chưa bấm lưu', async () => {
    const s = mockServer({ ...routes(), 'POST /api/du-an/p1/de-xuat-vat-tu': { id: 'r1' } });
    render(<OutputProjectPage projectId="p1" tab="huy-dong" />);
    await screen.findByRole('table', { name: 'Lưới huy động nguồn lực' });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đề xuất vật tư' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(/chưa có đề xuất nào được tạo/)).toBeTruthy();
    expect((within(dialog).getByLabelText('Số lượng 1') as HTMLInputElement).value).toBe('15');
    expect(s.calls.some((c) => c.url.includes('/huy-dong/de-xuat-vat-tu?thang=2026-12&nguon=NOI_BO'))).toBe(true);
    expect(s.calls.some((c) => c.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu nháp đề xuất' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/de-xuat-vat-tu')).toBe(true));
    const body = JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body)) as { dong: { vatTuId: string; soLuong: string }[] };
    expect(body.dong[0]).toMatchObject({ vatTuId: MAT, soLuong: '15' });
  });

  it('ghi chú điều phối: gửi đúng kỳ, đối tượng, nội dung', async () => {
    const s = mockServer({ ...routes(), 'POST /api/du-an/p1/huy-dong/ghi-chu': { id: 'n1' } });
    render(<OutputProjectPage projectId="p1" tab="huy-dong" />);
    await screen.findByRole('table', { name: 'Lưới huy động nguồn lực' });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm ghi chú điều phối' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Đối tượng'), { target: { value: 'NHAN_CONG' } });
    fireEvent.change(within(dialog).getByLabelText(/Nội dung/), { target: { value: 'Điều thêm tổ nền giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu ghi chú' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url.endsWith('/huy-dong/ghi-chu'))).toBe(true));
    expect(JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body))).toEqual({ loaiKy: 'THANG', tuNgay: '2026-12-01', doiTuong: 'NHAN_CONG', doiTuongChu: null, noiDung: 'Điều thêm tổ nền giả lập' });
  });
});
