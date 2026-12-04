// M13-7 (docs/49 mục 6.2, 6.3, 6.6): màn hình máy thi công — danh sách có KPI và lọc, chi tiết máy theo thẻ (biểu đồ giờ máy, thẻ Thuê chỉ
// với máy thuê, đơn giá chỉ khi máy chủ trả), lệnh sửa chữa theo cột trạng thái, báo hỏng trên điện thoại có ảnh, chi tiết lệnh và
// chuyển trạng thái, cấu hình mayThiCong/chamCong, đơn giá nội bộ. Giao diện không tự quyết trạng thái, đến hạn, che tiền: đều do máy chủ.
// Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import {
  barHeights, filterMachines, machineReminderPath, machineTabsFor, minutesText, ordersByStatus, scaledText, EMPTY_FILTER, type MachineBoardRow, type MachineRow, type WorkOrderRow,
} from '../../app/web/src/machines/model';
import { ConfigScreen, InternalRates, MachineDetailPage, MachineList, machinePayload, MachineSectionPage, ReportBreakdown, WorkOrderBoard, WorkOrderDetailPage } from '../../app/web/src/pages/MachinePage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (id: string, vaiTro: string, quyen: string[], duAnId: string | null = 'p1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId, quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EQUIPMENT = role('u1', 'PHONG_THIET_BI', ['MAY_SUA', 'MAY_BAO_HONG', 'MAY_SUA_CHUA_XU_LY', 'DIEU_PHOI_SUA'], null);
const CHIEF = role('u2', 'CHI_HUY_TRUONG', ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM', 'MAY_BAO_HONG']);
const ADMIN = role('u3', 'QUAN_TRI', ['MAY_CAU_HINH'], null);
const ACCOUNTANT = role('u4', 'KE_TOAN', ['DON_GIA_NOI_BO_XEM', 'CHAM_CONG_XEM']);
const SUPPLY = role('u5', 'PHONG_VAT_TU', ['VAT_TU_DE_XUAT']);

const machine = (change: Partial<MachineRow> = {}): MachineRow => ({
  id: 'm1', ma: 'MD-01', ten: 'Máy đào giả lập', loaiMay: 'Máy đào', hang: 'Hãng giả lập', doi: 2019, bienSo: null, soKhungSoMay: null, soHuu: 'CUA_368', cachDo: 'GIO_MAY', dinhMucNhienLieu: '12.5000', nhienLieuVatTuId: null,
  canKiemDinh: true, trangThai: 'DANG_LAM', ghiChu: null, dongHoHienTai: '1234.5000', dongHoLuc: '2026-11-20T10:00:00.000Z', kiemDinhConHanDen: '2027-03-01', dieuKienSuDung: { tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true, nhan: 'Còn hạn kiểm định', lyDo: [] },
  duocXemDonGia: false, donGiaHienHanh: null, donViDonGia: null, donGiaGomNhienLieu: null, ...change,
});
const MACHINES = [
  machine(),
  machine({ id: 'm2', ma: 'ML-02', ten: 'Máy lu giả lập', loaiMay: 'Máy lu', trangThai: 'HONG' }),
  machine({ id: 'm3', ma: 'MT-03', ten: 'Máy đào thuê giả lập', soHuu: 'THUE', trangThai: 'SAN_SANG', canKiemDinh: false }),
];
const BOARD = {
  kpi: { tongMay: 3, dangLam: 1, hongDangSua: 1, mayThueNamKhong: 1, baoDuongDenHan: 1, nguongNamKhong: 3 },
  may: [
    { mayId: 'm1', duAnDangO: { id: 'p1', ma: 'DA-GL-01', ten: 'Dự án giả lập' }, ngayNamKhong: null, baoDuongKeTiep: { keHoachId: 'k1', ten: 'Thay dầu giả lập', trangThai: 'DEN_HAN', conGio: null, conNgay: -3, lyDo: 'đã 33 ngày' } },
    { mayId: 'm2', duAnDangO: null, ngayNamKhong: null, baoDuongKeTiep: null },
    { mayId: 'm3', duAnDangO: { id: 'p2', ma: 'DA-GL-02', ten: 'Dự án khác giả lập' }, ngayNamKhong: 5, baoDuongKeTiep: null },
  ],
  ghiChu: 'Dự án đang ở: theo lần dùng gần nhất.',
};
const CONFIG = { danhMucLoaiMay: ['Máy đào', 'Máy lu'], phutLechDongHoChoPhep: 30, nguongLechTieuHaoPhanTram: 15, soNgayDanhGiaTieuHao: 30, soNgayNhacLenhTon: 3, soNgayNhacTruocTraMay: 7, soNgayMayThueNamKhong: 3, soTuanDieuPhoi: 4, macDinh: { x: 1 } };
const LABOR = { phutMotCong: 480, phutToiDaMotCa: 1440, buocPhut: 15, heSoLamThemPhanVan: 10000, danhMucNghe: ['Thợ sắt', 'Lái máy'], lyDoVang: ['Ốm'], lyDoMayCho: ['Chờ việc'], soNgayNhacChuaDuyet: 2, macDinh: { y: 1 } };
const order = (change: Partial<WorkOrderRow> = {}): WorkOrderRow => ({
  id: 'o1', soLenh: 'LSC-0001', duAnId: 'p1', mayId: 'm2', maMay: 'ML-02', tenMay: 'Máy lu giả lập', loai: 'SUA_CHUA', moTa: 'Gãy xích giả lập', mucDo: 'DUNG_MAY', trangThai: 'MOI', nhanTrangThai: 'Mới', doiTrangThaiLuc: '2026-11-25T02:00:00.000Z',
  baoLuc: '2026-11-25T02:00:00.000Z', tenNguoiSua: null, xongLuc: null, ketQua: null, chiPhiNgoai: null, soChungTuChiPhi: null, duocXemTien: false, phutDungMay: 150, dangDungMay: true, ...change,
});

const bodyOf = (call: { body?: unknown }) => JSON.parse(String(call.body));
const writes = (s: ReturnType<typeof mockServer>) => s.calls.filter((c) => c.method !== 'GET');

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M13-7: hàm thuần, đường dẫn, menu', () => {
  it('đổi đơn vị để hiện: phút → giờ dấu phẩy, số 4 chữ số lẻ của máy chủ → bỏ số 0 thừa, chấm ngăn nghìn; cột biểu đồ theo phần nghìn', () => {
    expect([minutesText(480), minutesText(510), minutesText(495), minutesText(0)]).toEqual(['8', '8,5', '8,25', '0']);
    expect([scaledText('1234.5000'), scaledText('12.0000'), scaledText('-3.2500'), scaledText(null)]).toEqual(['1.234,5', '12', '−3,25', '—']);
    expect(barHeights([{ ngay: 'a', phutChay: 300, phutCho: 60 }, { ngay: 'b', phutChay: 180, phutCho: 0 }, { ngay: 'c', phutChay: 0, phutCho: 0 }])).toEqual([
      { ngay: 'a', chay: 833, cho: 167 }, { ngay: 'b', chay: 500, cho: 0 }, { ngay: 'c', chay: 0, cho: 0 },
    ]);
  });

  it('lọc máy theo chữ tìm, loại, trạng thái, sở hữu, dự án đang ở; lệnh xếp vào cột theo trạng thái; thẻ Thuê chỉ với máy thuê', () => {
    const board = new Map(BOARD.may.map((b) => [b.mayId, b as MachineBoardRow]));
    const ids = (f: Partial<typeof EMPTY_FILTER>) => filterMachines(MACHINES, board, { ...EMPTY_FILTER, ...f }).map((m) => m.id);
    expect([ids({}), ids({ tim: 'lu' }), ids({ loai: 'Máy đào' }), ids({ trangThai: 'HONG' }), ids({ soHuu: 'THUE' }), ids({ duAnId: 'p1' })]).toEqual([['m1', 'm2', 'm3'], ['m2'], ['m1', 'm3'], ['m2'], ['m3'], ['m1']]);
    const groups = ordersByStatus([order(), order({ id: 'o2', trangThai: 'DANG_SUA' }), order({ id: 'o3', trangThai: 'MOI' })]);
    expect([groups.MOI.map((o) => o.id), groups.DANG_SUA.map((o) => o.id), groups.XONG]).toEqual([['o1', 'o3'], ['o2'], []]);
    expect(machineTabsFor({ soHuu: 'CUA_368' }).map(([c]) => c)).not.toContain('thue');
    expect(machineTabsFor({ soHuu: 'THUE' }).map(([c]) => c)).toContain('thue');
  });

  it('đường dẫn; mục menu không cần chọn dự án, hiện với người có quyền máy; dòng nhắc Máy thi công mở đúng nơi theo khóa nhắc', () => {
    expect(parseRoute('#/may-thi-cong')).toEqual({ page: 'may-thi-cong', section: 'danh-sach', machineId: null });
    expect(parseRoute('#/may-thi-cong/lenh-sua-chua')).toEqual({ page: 'may-thi-cong', section: 'lenh-sua-chua', machineId: null });
    expect(parseRoute('#/may-thi-cong/bao-hong/m1')).toEqual({ page: 'may-thi-cong', section: 'bao-hong', machineId: 'm1' });
    expect(parseRoute('#/may/m1/gio-may')).toEqual({ page: 'may', id: 'm1', tab: 'gio-may' });
    expect(parseRoute('#/may/m1/la')).toEqual({ page: 'may', id: 'm1', tab: 'thong-tin' });
    expect(parseRoute('#/lenh-sua-chua/o1?anhLoi=1')).toEqual({ page: 'lenh-sua-chua', id: 'o1' });
    expect(parseRoute('#/thue-may/r1')).toEqual({ page: 'thue-may', id: 'r1' });
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'may-thi-cong')!;
    expect(item.needsProject).toBeFalsy();
    const has = (me: object) => visibleMenu(me as never).some((g) => g.items.some((i) => i.id === 'may-thi-cong'));
    expect([has(EQUIPMENT), has(CHIEF), has(ACCOUNTANT), has(SUPPLY)]).toEqual([true, true, true, false]);
    expect(sourcePath('MAY_THI_CONG', 'o1', 'p1', 'MAY_THI_CONG:bao-duong:o1:QUA_HAN')).toBe('lenh-sua-chua/o1');
    expect(sourcePath('MAY_THI_CONG', 'o1', 'p1', 'MAY_THI_CONG:lenh-ton:o1:MOI:QUA_HAN')).toBe('lenh-sua-chua/o1');
    expect(sourcePath('MAY_THI_CONG', 'k1', 'p1', 'MAY_THI_CONG:sap-bao-duong:k1:m1:MOC-10')).toBe('may/m1/bao-duong');
    expect(sourcePath('MAY_THI_CONG', 'm1', 'p1', 'MAY_THI_CONG:tieu-hao:m1:p1:2026-11:QUA_HAN')).toBe('may/m1/nhien-lieu');
    expect(sourcePath('MAY_THI_CONG', 'r1', 'p1', 'MAY_THI_CONG:nam-khong:r1:2026-11-21:QUA_HAN')).toBe('thue-may/r1');
    expect(machineReminderPath('x', undefined)).toBe('may-thi-cong');
  });

  it('hồ sơ máy gửi máy chủ: đời là số, định mức dấu phẩy thành dấu chấm, lập mới gửi mã, sửa gửi trạng thái; nhập sai báo tiếng Việt', () => {
    const v = { ma: 'MD-09', ten: 'Máy đào', loaiMay: 'Máy đào', hang: '', doi: '2020', bienSo: '', soKhungSoMay: '', soHuu: 'CUA_368' as const, cachDo: 'GIO_MAY' as const, dinhMucNhienLieu: '12,5', canKiemDinh: true, ghiChu: '', trangThai: 'HONG' as const };
    expect(machinePayload(v, false)).toMatchObject({ ma: 'MD-09', doi: 2020, dinhMucNhienLieu: '12.5', hang: null, canKiemDinh: true });
    expect(machinePayload(v, false)).not.toHaveProperty('trangThai');
    expect(machinePayload(v, true)).toMatchObject({ trangThai: 'HONG' });
    expect(machinePayload(v, true)).not.toHaveProperty('ma');
    expect(() => machinePayload({ ...v, doi: '20' }, false)).toThrow('Đời máy ghi năm, ví dụ 2019.');
    expect(() => machinePayload({ ...v, dinhMucNhienLieu: 'mười' }, false)).toThrow('Định mức tiêu hao ghi số, ví dụ 12,5.');
  });
});

describe('M13-7: danh sách và chi tiết máy', () => {
  it('danh sách: KPI, cột đang ở dự án và bảo dưỡng kế tiếp do máy chủ trả, lọc theo trạng thái; "Thêm máy" chỉ với người có MAY_SUA', async () => {
    mockServer({ '/api/may': MACHINES, '/api/may-tong-quan': BOARD, '/api/cau-hinh-may-thi-cong': CONFIG });
    const { rerender } = render(<MachineList me={EQUIPMENT} />);
    const table = await screen.findByRole('table', { name: 'Máy thi công' });
    expect(screen.getByText('Máy thuê nằm không').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Bảo dưỡng đến hạn').parentElement).toHaveTextContent('1');
    const first = within(table).getByRole('link', { name: 'MD-01' }).closest('tr')!;
    expect(first).toHaveTextContent('DA-GL-01');
    expect(first).toHaveTextContent('1.234,5 giờ');
    expect(first).toHaveTextContent('Đến hạn Thay dầu giả lập');
    expect(within(table).getByRole('link', { name: 'MT-03' }).closest('tr')).toHaveTextContent('Không thuộc diện');
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'HONG' } });
    expect(within(table).queryByRole('link', { name: 'MD-01' })).toBeNull();
    expect(within(table).getByRole('link', { name: 'ML-02' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm máy' })).toBeInTheDocument();
    rerender(<MachineList me={CHIEF} />);
    expect(screen.queryByRole('button', { name: 'Thêm máy' })).toBeNull();
  });

  it('thêm máy: gửi đúng đầu vào, máy chủ từ chối thì hiện lời báo tiếng Việt', async () => {
    const s = mockServer({
      '/api/may': MACHINES, '/api/may-tong-quan': BOARD, '/api/cau-hinh-may-thi-cong': CONFIG,
      'POST /api/may': () => ({ status: 409, body: { message: 'Mã máy đã có trong danh mục.' } }),
    });
    render(<MachineList me={EQUIPMENT} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm máy' }));
    const form = screen.getByRole('form', { name: 'Thêm máy' });
    fireEvent.change(within(form).getByLabelText('Mã máy'), { target: { value: 'MD-01' } });
    fireEvent.change(within(form).getByLabelText('Tên máy'), { target: { value: 'Máy đào mới giả lập' } });
    fireEvent.change(within(form).getByLabelText('Loại máy'), { target: { value: 'Máy đào' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Lưu' }));
    expect(await within(form).findByText('Mã máy đã có trong danh mục.')).toBeInTheDocument();
    expect(bodyOf(writes(s)[0])).toMatchObject({ ma: 'MD-01', ten: 'Máy đào mới giả lập', loaiMay: 'Máy đào', soHuu: 'CUA_368', cachDo: 'GIO_MAY' });
  });

  it('chi tiết máy của 368: không có thẻ Thuê, không có khối đơn giá khi máy chủ trả null; thẻ Giờ máy vẽ biểu đồ cột và bảng đồng hồ', async () => {
    const detail = { ...machine(), dongHo: [{ id: 'd1', thoiDiem: '2026-11-20T10:00:00.000Z', soDongHo: '1234.5000', nguon: 'THE_CHAM_CONG', thayDongHo: false, lyDo: null, canhBao: null }], kiemDinh: [], donGia: null };
    mockServer({
      '/api/may/m1': detail,
      '/api/toi': EQUIPMENT,
      '/api/cau-hinh-may-thi-cong': CONFIG,
      '/api/may/m1/gio-may': { tuNgay: '2026-11-19', denNgay: '2026-11-20', ngay: [{ ngay: '2026-11-19', phutChay: 420, phutCho: 30 }, { ngay: '2026-11-20', phutChay: 0, phutCho: 0 }], tongPhutChay: 420, tongPhutCho: 30, ghiChu: 'Chỉ thẻ đã duyệt.' },
    });
    const { unmount } = render(<MachineDetailPage id="m1" tab="thong-tin" />);
    expect(await screen.findByRole('heading', { name: /^MD-01 — Máy đào giả lập/ })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Các phần của hồ sơ máy' });
    expect(within(tabs).queryByRole('link', { name: 'Thuê' })).toBeNull();
    expect(within(tabs).getByRole('link', { name: 'Giờ máy' })).toHaveAttribute('href', '#/may/m1/gio-may');
    expect(screen.queryByText('Đơn giá giờ máy nội bộ')).toBeNull();
    expect(screen.getByText('12,5 lít/giờ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ghi đồng hồ' })).toBeInTheDocument();
    unmount();
    render(<MachineDetailPage id="m1" tab="gio-may" />);
    expect(await screen.findByRole('img', { name: /chạy 7 giờ, chờ 0,5 giờ/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Lần ghi đồng hồ' })).toHaveTextContent('Thẻ chấm công');
  });

  it('chi tiết máy thuê: thẻ Thuê có hợp đồng, cảnh báo nằm không và đơn giá ẩn (máy chủ trả null); bấm xem giá trị theo chấm công', async () => {
    const detail = { ...MACHINES[2], dongHo: [], kiemDinh: [], donGia: null };
    const rental = {
      id: 'r1', duAnId: 'p1', mayId: 'm3', nhaCungCapId: 's1', soHopDong: 'HĐT-GL-01', ngayNhan: '2026-11-02', ngayTraDuKien: '2026-12-31', ngayTraThucTe: null, donGia: null, coDonGia: true, donViTinh: 'GIO',
      toiThieu: { soLuong: '8.0000', theo: 'NGAY' }, gomNguoiLai: true, gomNhienLieu: false, duocXemTien: false, trangThai: 'DANG_THUE', conNgayDenHanTra: 33, namKhong: { soNgay: 5, tuNgay: '2026-11-23', canhBao: true, tienUocTinh: null },
    };
    const s = mockServer({
      '/api/may/m3': detail, '/api/toi': CHIEF, '/api/thue-may': [rental], '/api/nha-cung-cap': [{ id: 's1', ma: 'NCC-01', ten: 'Đơn vị cho thuê giả lập' }], '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }],
      '/api/thue-may/r1/doi-chieu': { tuNgay: '2026-11-02', denNgay: '2026-11-28', donViTinh: 'GIO', soLuongThucTe: '14.0000', soLuongTinhTien: '26.0000', giaTri: null, dienGiai: ['Áp mức tối thiểu 8 giờ/ngày cho 2 ngày.'], duocXemTien: false },
    });
    render(<MachineDetailPage id="m3" tab="thue" />);
    const card = await screen.findByRole('list', { name: 'Hợp đồng thuê' });
    expect(card).toHaveTextContent('HĐT-GL-01');
    expect(card).toHaveTextContent('Đã ghi (bạn không xem được)');
    expect(card).toHaveTextContent('Máy thuê nằm không 5 ngày làm việc');
    expect(screen.queryByRole('button', { name: 'Ghi trả máy' })).toBeNull(); // chỉ huy trưởng không có MAY_SUA
    expect(screen.queryByRole('button', { name: 'Lập hợp đồng thuê' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Giá trị theo chấm công' }));
    expect(await screen.findByText(/tính tiền 26 giờ/)).toHaveTextContent('Áp mức tối thiểu 8 giờ/ngày cho 2 ngày.');
    expect(s.calls.some((c) => c.url === '/api/thue-may?mayId=m3')).toBe(true);
  });
});

describe('M13-7: lệnh sửa chữa, báo hỏng', () => {
  it('bảng lệnh: cột theo trạng thái trên máy tính, danh sách trên điện thoại; lệnh hủy chỉ hiện khi chọn', async () => {
    mockServer({ '/api/lenh-sua-chua': [order(), order({ id: 'o2', soLenh: 'LBD-0002', loai: 'BAO_DUONG', mucDo: null, trangThai: 'DANG_SUA', dangDungMay: false, phutDungMay: 0 }), order({ id: 'o3', soLenh: 'LSC-0003', trangThai: 'HUY', dangDungMay: false })] });
    render(<WorkOrderBoard />);
    const board = await screen.findByLabelText('Lệnh theo trạng thái');
    expect(within(board).getByRole('region', { name: 'Mới báo: 1 lệnh' })).toHaveTextContent('LSC-0001 · ML-02');
    expect(within(board).getByRole('region', { name: 'Đang sửa: 1 lệnh' })).toHaveTextContent('LBD-0002');
    expect(board).not.toHaveTextContent('LSC-0003');
    expect(screen.getByRole('list', { name: 'Danh sách lệnh' })).toHaveTextContent('dừng máy 2,5 giờ');
    fireEvent.click(screen.getByLabelText('Hiện lệnh đã hủy'));
    expect(within(screen.getByLabelText('Lệnh theo trạng thái')).getByRole('region', { name: 'Đã hủy: 1 lệnh' })).toHaveTextContent('LSC-0003');
  });

  it('báo hỏng trên điện thoại: chọn máy (máy ngừng dùng không có), dự án gợi ý theo nơi máy đang ở, mức dừng máy, ảnh chụp gửi vào lệnh rồi mở lệnh', async () => {
    const s = mockServer({
      '/api/may': [...MACHINES, machine({ id: 'm9', ma: 'MX-09', trangThai: 'NGUNG_DUNG' })], '/api/may-tong-quan': BOARD, '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Dự án giả lập' }, { id: 'p2', code: 'DA-GL-02', name: 'Dự án khác' }],
      'POST /api/lenh-sua-chua': () => ({ status: 201, body: { ...order({ id: 'o7' }), lichSu: [], phuTung: [] } }),
      'POST /api/tep': () => ({ status: 201, body: { id: 'f1' } }),
    });
    render(<ReportBreakdown me={CHIEF} presetMachineId={null} />);
    const machineSelect = await screen.findByLabelText('Máy');
    await waitFor(() => expect(within(machineSelect).getAllByRole('option')).toHaveLength(4));
    expect(machineSelect).not.toHaveTextContent('MX-09');
    fireEvent.change(machineSelect, { target: { value: 'm1' } });
    const projectSelect = screen.getByLabelText('Dự án nơi máy đang ở') as HTMLSelectElement;
    await waitFor(() => expect(projectSelect.value).toBe('p1'));
    expect(within(projectSelect).queryByText(/DA-GL-02/)).toBeNull(); // chỉ huy trưởng chỉ báo hỏng ở dự án mình
    fireEvent.change(screen.getByLabelText('Mô tả hỏng hóc'), { target: { value: 'Rò dầu thủy lực giả lập' } });
    const photo = new File(['anh'], 'hong.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Chụp hoặc chọn ảnh'), { target: { files: [photo] } });
    // M22-6b: tính mã băm, giờ chụp trên máy trước khi đưa vào danh sách gửi.
    expect(await screen.findByRole('list', { name: 'Ảnh sẽ gửi' })).toHaveTextContent('hong.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo hỏng' }));
    await waitFor(() => expect(window.location.hash).toBe('#/lenh-sua-chua/o7'));
    const [report, upload] = writes(s);
    expect(bodyOf(report)).toEqual({ mayId: 'm1', duAnId: 'p1', moTa: 'Rò dầu thủy lực giả lập', mucDo: 'DUNG_MAY' });
    const form = upload.body as FormData;
    expect([upload.url, form.get('doiTuong'), form.get('doiTuongId'), (form.get('tep') as File).name]).toEqual(['/api/tep', 'WorkOrder', 'o7', 'hong.jpg']);
    expect(form.get('maBamThietBi')).toMatch(/^[0-9a-f]{64}$/);
    expect(form.get('thoiDiemChup')).toBeTruthy();
  });

  it('chi tiết lệnh: dòng thời gian, phụ tùng; người xử lý ghi xong phải nhập kết quả và số đồng hồ; người không có quyền xử lý không thấy nút', async () => {
    const detail = {
      ...order({ trangThai: 'DANG_SUA' }), lichSu: [{ tuTrangThai: null, sangTrangThai: 'MOI', nguoiId: 'u2', luc: '2026-11-25T02:00:00.000Z', ghiChu: 'Báo hỏng — dừng máy' }, { tuTrangThai: 'MOI', sangTrangThai: 'DA_DUYET', nguoiId: 'u1', luc: '2026-11-25T03:00:00.000Z', ghiChu: null }],
      phuTung: [{ phieuId: 'v1', soPhieu: 'PX-0009', ngay: '2026-11-26', maVatTu: 'XICH', tenVatTu: 'Mắt xích giả lập', donVi: 'cái', soLuong: '2.0000', giaTri: null }],
    };
    let me: object = CHIEF;
    const s = mockServer({ '/api/lenh-sua-chua/o1': detail, '/api/toi': () => ({ body: me }), '/api/tep': [], 'POST /api/lenh-sua-chua/o1/chuyen': () => ({ status: 201, body: { ...detail, trangThai: 'XONG' } }) });
    const { unmount } = render(<WorkOrderDetailPage id="o1" />);
    const timeline = await screen.findByRole('list', { name: 'Lịch sử trạng thái' });
    expect(timeline).toHaveTextContent('Mới báo → Đã duyệt');
    expect(screen.getByRole('table', { name: 'Phụ tùng đã xuất cho lệnh' })).toHaveTextContent('Mắt xích giả lập');
    expect(screen.queryByRole('group', { name: 'Bước tiếp theo' })).toBeNull();
    unmount();
    me = EQUIPMENT;
    render(<WorkOrderDetailPage id="o1" />);
    const steps = await screen.findByRole('group', { name: 'Bước tiếp theo' });
    expect(within(steps).getAllByRole('button').map((b) => b.textContent)).toEqual(['Chờ phụ tùng', 'Ghi xong', 'Hủy lệnh']);
    fireEvent.click(within(steps).getByRole('button', { name: 'Ghi xong' }));
    const form = screen.getByRole('form', { name: 'Ghi xong' });
    fireEvent.change(within(form).getByLabelText('Kết quả sửa chữa, bảo dưỡng'), { target: { value: 'Thay 2 mắt xích' } });
    fireEvent.change(within(form).getByLabelText('Số đồng hồ lúc xong'), { target: { value: '1240,5' } });
    expect(within(form).queryByLabelText('Chi phí ngoài (đồng)')).toBeNull(); // máy chủ trả duocXemTien: false
    fireEvent.click(within(form).getByRole('button', { name: 'Xác nhận: Ghi xong' }));
    await waitFor(() => expect(writes(s)).toHaveLength(1));
    expect(bodyOf(writes(s)[0])).toEqual({ trangThai: 'XONG', ghiChu: null, ketQua: 'Thay 2 mắt xích', soDongHo: '1240.5' });
  });
});

describe('M13-7: cấu hình và đơn giá nội bộ', () => {
  it('cấu hình: gửi lại mayThiCong không kèm macDinh; chamCong đổi giờ thành phút; người không có MAY_CAU_HINH bị báo không có quyền', async () => {
    const s = mockServer({ '/api/cau-hinh-may-thi-cong': CONFIG, '/api/cau-hinh-cham-cong': LABOR, 'PUT /api/cau-hinh-may-thi-cong': {}, 'PUT /api/cau-hinh-cham-cong': {} });
    const { unmount } = render(<ConfigScreen me={ADMIN} />);
    const types = await screen.findByLabelText('Danh mục loại máy');
    fireEvent.change(types, { target: { value: 'Máy đào\nMáy lu\nCần cẩu\n\nMáy lu' } });
    fireEvent.change(screen.getByLabelText('Ngưỡng lệch tiêu hao (%)'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình máy' }));
    expect(await screen.findByText('Đã lưu cấu hình máy thi công.')).toBeInTheDocument();
    const machineBody = bodyOf(writes(s)[0]);
    expect(machineBody).toEqual({ ...CONFIG, macDinh: undefined, danhMucLoaiMay: ['Máy đào', 'Máy lu', 'Cần cẩu'], nguongLechTieuHaoPhanTram: 20 });
    expect(machineBody).not.toHaveProperty('macDinh');
    fireEvent.change(screen.getByLabelText('Số giờ một công'), { target: { value: '7,5' } });
    fireEvent.change(screen.getByLabelText('Lý do máy chờ'), { target: { value: 'Chờ việc\nThời tiết' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình chấm công' }));
    expect(await screen.findByText('Đã lưu cấu hình chấm công.')).toBeInTheDocument();
    const laborBody = bodyOf(writes(s)[1]);
    expect(laborBody).toMatchObject({ phutMotCong: 450, phutToiDaMotCa: 1440, lyDoMayCho: ['Chờ việc', 'Thời tiết'], danhMucNghe: ['Thợ sắt', 'Lái máy'] });
    expect(laborBody).not.toHaveProperty('macDinh');
    unmount();
    render(<ConfigScreen me={CHIEF} />);
    expect(screen.getByRole('alert')).toHaveTextContent('cần quyền MAY_CAU_HINH');
  });

  it('đơn giá nội bộ: bảng đơn giá công, thêm theo nghề × bậc; chỉ xóa được dòng chưa đến ngày hiệu lực; người không có quyền bị báo', async () => {
    const s = mockServer({
      '/api/don-gia-cong': [
        { id: 'l1', congNhanId: null, maCongNhan: null, tenCongNhan: null, nghe: 'Thợ sắt', bac: 3, tuNgay: '2026-01-01', soTien: '450000', ghiChu: null },
        { id: 'l2', congNhanId: null, maCongNhan: null, tenCongNhan: null, nghe: 'Thợ sắt', bac: null, tuNgay: '2099-01-01', soTien: '500000', ghiChu: null },
      ],
      '/api/cau-hinh-cham-cong': LABOR, '/api/cong-nhan': [], '/api/may': [machine({ duocXemDonGia: true, donGiaHienHanh: '350000', donViDonGia: 'GIO', donGiaGomNhienLieu: false })],
      'POST /api/don-gia-cong': () => ({ status: 201, body: {} }),
    });
    const { unmount } = render(<InternalRates me={ACCOUNTANT} />);
    const table = await screen.findByRole('table', { name: 'Đơn giá công' });
    expect(within(table).getByText('Thợ sắt bậc 3').closest('tr')).toHaveTextContent('450.000');
    expect(within(within(table).getByText('Thợ sắt bậc 3').closest('tr')!).queryByRole('button', { name: 'Xóa' })).toBeNull();
    expect(within(within(table).getByText('Thợ sắt (mọi bậc)').closest('tr')!).getByRole('button', { name: 'Xóa' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Đơn giá giờ máy hiện hành' })).toHaveTextContent('350.000 đồng/giờ');
    const group = screen.getByRole('group', { name: 'Thêm đơn giá công' });
    fireEvent.change(within(group).getByLabelText('Nghề'), { target: { value: 'Lái máy' } });
    fireEvent.change(within(group).getByLabelText('Bậc (để trống: mọi bậc)'), { target: { value: '4' } });
    fireEvent.change(within(group).getByLabelText('Hiệu lực từ ngày'), { target: { value: '2026-12-01' } });
    fireEvent.change(within(group).getByLabelText('Đơn giá (đồng/công)'), { target: { value: '520.000' } });
    fireEvent.click(within(group).getByRole('button', { name: 'Thêm đơn giá công' }));
    await waitFor(() => expect(writes(s)).toHaveLength(1));
    expect(bodyOf(writes(s)[0])).toEqual({ nghe: 'Lái máy', bac: 4, tuNgay: '2026-12-01', soTien: '520000' });
    unmount();
    render(<InternalRates me={CHIEF} />);
    expect(screen.getByRole('alert')).toHaveTextContent('cần quyền DON_GIA_NOI_BO_XEM');
  });
});

describe('M13-7: trang chung của mục Máy thi công', () => {
  it('quản trị chỉ có quyền cấu hình: thấy phần Cấu hình, danh sách máy báo không có quyền thay vì gọi máy chủ; phòng thiết bị thấy nút Báo hỏng', async () => {
    let me: object = ADMIN;
    const s = mockServer({ '/api/toi': () => ({ body: me }), '/api/may': MACHINES, '/api/may-tong-quan': BOARD, '/api/cau-hinh-may-thi-cong': CONFIG });
    const { unmount } = render(<MachineSectionPage section="danh-sach" />);
    expect(await screen.findByText(/Bạn chỉ có quyền cấu hình máy thi công/)).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Các phần của máy thi công' })).getByRole('link', { name: 'Cấu hình' })).toHaveAttribute('href', '#/may-thi-cong/cau-hinh');
    expect(screen.queryByRole('link', { name: 'Báo hỏng' })).toBeNull();
    expect(s.calls.some((c) => c.url === '/api/may-tong-quan')).toBe(false);
    unmount();
    me = EQUIPMENT;
    render(<MachineSectionPage section="danh-sach" />);
    expect(await screen.findByRole('table', { name: 'Máy thi công' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Báo hỏng' })).toHaveAttribute('href', '#/may-thi-cong/bao-hong');
    expect(within(screen.getByRole('navigation', { name: 'Các phần của máy thi công' })).queryByRole('link', { name: 'Cấu hình' })).toBeNull();
  });
});

describe('M13-8: thẻ Điều động của máy', () => {
  it('lịch sử điều động do máy chủ trả (mới nhất trước), dòng trùng lịch tô đỏ, dự án đích không xem được ghi "dự án khác"', async () => {
    const detail = { ...machine(), dongHo: [], kiemDinh: [], donGia: null };
    const s = mockServer({
      '/api/may/m1': detail, '/api/toi': EQUIPMENT,
      '/api/dieu-dong': { tuNgay: '2000-01-01', denNgay: '2100-12-31', dieuDong: [
        { id: 'a1', maDuAn: 'DA-GL-01', tenDuAn: 'Dự án giả lập', tuNgay: '2026-11-01', denNgay: '2026-12-04', trangThai: 'KET_THUC', nhanTrangThai: 'Kết thúc', ghiChu: 'Về làm mố M1', trungLich: [] },
        { id: 'a2', maDuAn: 'DA-GL-02', tenDuAn: 'Dự án khác giả lập', tuNgay: '2026-12-05', denNgay: null, trangThai: 'KE_HOACH', nhanTrangThai: 'Kế hoạch', ghiChu: null, trungLich: [{ duAn: 'dự án khác', tuNgay: '2026-12-01', denNgay: '2026-12-10' }] },
      ] },
    });
    render(<MachineDetailPage id="m1" tab="dieu-dong" />);
    const table = await screen.findByRole('table', { name: 'Lịch sử điều động' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('DA-GL-02');
    expect(rows[0]).toHaveTextContent('Chưa biết');
    expect(rows[0]).toHaveTextContent('dự án khác (01/12/2026–10/12/2026)');
    expect(rows[0]).toHaveClass('ui-dong-loi');
    expect(rows[1]).toHaveTextContent('Về làm mố M1');
    expect(s.calls.find((c) => c.url.startsWith('/api/dieu-dong'))!.url).toContain('loai=MAY&doiTuongId=m1');
  });
});
