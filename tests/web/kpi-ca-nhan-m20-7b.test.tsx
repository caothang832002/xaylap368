// M20-7b (docs/53 mục 6.3, 6.4, 6.5; PL-63 CHUA-DOI-CHIEU): khối "KPI kỳ này" trên trang Của tôi (điểm tạm tính, bước đang chờ, nút tự
// đánh giá), thẻ cấu hình `kpiCaNhan` (kỳ, bước, hạn, bảng xếp loại theo hiệu lực, tỷ lệ phân bổ, bảng thưởng trình – duyệt – trả lại, quy
// chế), chỉ định người đánh giá thay (phòng nhân sự). Dữ liệu giả lập; quyền, điểm, kiểm cấu hình do máy chủ quyết định.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  bpToCoefficient,
  coefficientToBp,
  percentToBp,
  personalConfigBody,
  personalConfigProblems,
  pickCurrentPersonal,
  type KpiCardDetail,
  type PersonalConfig,
  type PersonalRow,
} from '../../app/web/src/kpi/model';
import { KpiCardPage, KpiPage } from '../../app/web/src/pages/KpiPage';
import { MyHrPage } from '../../app/web/src/pages/MyHrPage';
import { mockServer } from './helpers';

const HR = { id: 'u-hr', hoTen: 'Phòng nhân sự giả lập', vaiTro: [{ vaiTro: 'PHONG_NHAN_SU', duAnId: null, quyen: ['KPI_CA_NHAN_CAU_HINH', 'KPI_LAP'] }], quyenCapRieng: [] };
const NOTICE = { chiDeThamKhao: true, ghiChu: 'Chưa gắn quy chế đánh giá — kết quả chỉ để tham khảo.' };

const row = (change: Partial<PersonalRow>): PersonalRow => ({
  id: 'b1', doiTuong: 'CA_NHAN', duAnId: null, donViId: 'dv1', nhanVienId: 'nv1', tenDoiTuong: 'Nhân viên giả lập A', loaiKy: 'QUY', tuNgay: '2026-07-01', denNgay: '2026-09-30', trangThai: 'DANG_THEO_DOI',
  ghiChu: null, chotLuc: null, duyetLuc: null, lyDoTraLai: null, tongDiem: null, laCuaToi: true, xepLoai: null, diemTuDanhGia: null, diemQuanLy: null, diemDuyet: null, buocDangCho: null, ...change,
});
const detail = (change: Partial<KpiCardDetail> = {}): KpiCardDetail => ({
  id: 'b1', doiTuong: 'CA_NHAN', duAnId: null, donViId: 'dv1', nhanVienId: 'nv1', tenDoiTuong: 'Nhân viên giả lập A', loaiKy: 'QUY', tuNgay: '2026-07-01', denNgay: '2026-09-30', trangThai: 'CHO_DUYET', ghiChu: null,
  chotLuc: '2026-10-01T02:00:00.000Z', duyetLuc: null, lyDoTraLai: null, tongDiem: '8.2500', nguoiLap: 'Phòng nhân sự giả lập', nguoiChot: null, nguoiDuyet: null, tongTrongSoPhanVan: 10_000,
  dong: [{ id: 'l1', thuTu: 1, maChiTieu: 'VIEC_DUNG_HAN', tenChiTieu: 'Việc hoàn thành đúng hạn', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', nguon: 'TU_DONG', mucTieu: null, trongSoPhanVan: 10_000, bac: [{ nguong: '9000', diem: '10' }], giaTri: '8500', giaTriMayTinh: '8500', giaTriNhapTay: null, minhChung: null, giaTriDieuChinh: null, lyDoDieuChinh: null, nguoiDieuChinh: null, biChe: false, diem: '8.2500', tinhLuc: null, ghiChu: null, chuThichSauChot: null }],
  cachTinh: 'Cách tính giả lập.',
  nhanVien: { id: 'nv1', ma: 'NV-GL-01', hoTen: 'Nhân viên giả lập A', donViId: 'dv1', chucDanhId: null }, xepLoai: null, coBangXepLoai: false, quyChe: NOTICE, vongDanhGia: 1, buocDangCho: 'TU_DANH_GIA',
  hanBuoc: { TU_DANH_GIA: '2026-10-05', QUAN_LY_DANH_GIA: '2026-10-10', DUYET: '2026-10-15' }, quanLyTrucTiep: { id: 'u-ql', hoTen: 'Quản lý giả lập' }, nguoiChiDinhThay: null, cachDuyet: 'TRUONG_DON_VI',
  nguoiDuyetTheoQuyTac: { id: 'u-tdv', hoTen: 'Trưởng đơn vị giả lập' }, canhBaoPhanBo: [], danhGia: [],
  ...change,
});
const CONFIG: PersonalConfig = {
  ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 10, duyet: 15 }, tinhViecTuGiao: false,
  xepLoai: [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'Tốt', tu: '8', den: '10' }, { ten: 'Đạt', tu: '0', den: '7.9999' }] }],
  phanBo: [{ xepLoai: 'Tốt', toiDaPhanVan: 3000 }], thuong: [{ xepLoai: 'Tốt', heSoPhanVan: 15_000, soTien: null }], thuongDaDuyet: false,
  quyChe: { danhGia: null, thuong: null }, quyCheThongBao: NOTICE, coTheSua: true,
};

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M20-7b: hàm thuần', () => {
  it('bộ "kỳ này": ưu tiên bộ của mình đang chờ bước, rồi kỳ chứa hôm nay, rồi bộ chưa duyệt gần nhất; bỏ bộ người khác', () => {
    const rows = [
      row({ id: 'cu', tuNgay: '2026-04-01', denNgay: '2026-06-30', trangThai: 'DA_DUYET' }),
      row({ id: 'nay', tuNgay: '2026-10-01', denNgay: '2026-12-31' }),
      row({ id: 'khac', laCuaToi: false, trangThai: 'CHO_DUYET', buocDangCho: 'TU_DANH_GIA' }),
    ];
    expect(pickCurrentPersonal(rows, '2026-12-03')?.id).toBe('nay');
    expect(pickCurrentPersonal([...rows, row({ id: 'cho', trangThai: 'CHO_DUYET', buocDangCho: 'TU_DANH_GIA' })], '2026-12-03')?.id).toBe('cho');
    expect(pickCurrentPersonal([rows[0]!], '2026-12-03')?.id).toBe('cu');
    expect(pickCurrentPersonal([rows[2]!], '2026-12-03')).toBeNull();
  });

  it('hệ số, phần trăm sang phần vạn (số nguyên); lỗi cấu hình giống máy chủ (chồng nhau, lặp tên, từ > đến, thưởng thiếu giá trị, trùng ngày hiệu lực)', () => {
    expect([coefficientToBp('1,5'), coefficientToBp('2'), coefficientToBp('0.0001'), coefficientToBp('1,23456'), coefficientToBp('abc')]).toEqual([15_000, 20_000, 1, null, null]);
    expect([bpToCoefficient(15_000), bpToCoefficient(20_000), bpToCoefficient(null)]).toEqual(['1,5', '2', '']);
    expect([percentToBp('20'), percentToBp('12,5'), percentToBp('100'), percentToBp('101'), percentToBp('1,234')]).toEqual([2000, 1250, 10_000, null, null]);
    expect(personalConfigProblems(CONFIG)).toEqual([]);
    const bad = personalConfigProblems({
      xepLoai: [
        { hieuLucTu: '2026-01-01', muc: [{ ten: 'A', tu: '8', den: '10' }, { ten: 'B', tu: '5', den: '8' }, { ten: 'A', tu: '0', den: '1' }] },
        { hieuLucTu: '2026-01-01', muc: [{ ten: 'C', tu: '9', den: '8' }] },
      ],
      phanBo: [],
      thuong: [{ xepLoai: 'Tốt', heSoPhanVan: null, soTien: null }],
    });
    expect(bad).toEqual(expect.arrayContaining([expect.stringContaining('chồng nhau'), expect.stringContaining('bị lặp'), expect.stringContaining('lớn hơn'), expect.stringContaining('Hai bảng xếp loại cùng hiệu lực'), expect.stringContaining('phải ghi hệ số hoặc số tiền')]));
    const body = personalConfigBody({ ...CONFIG, quyChe: { danhGia: { so: ' 01/QC ', ngayBanHanh: '2026-01-05' }, thuong: { so: '', ngayBanHanh: '' } } });
    expect(body).not.toHaveProperty('quyCheThongBao');
    expect(body).not.toHaveProperty('thuongDaDuyet');
    expect(body.quyChe).toEqual({ danhGia: { so: '01/QC', ngayBanHanh: '2026-01-05', tepId: null }, thuong: null });
  });
});

describe('M20-7b: cấu hình KPI cá nhân', () => {
  it('báo lỗi sớm khi mức chồng nhau (không gửi); sửa xong gửi PUT đúng dạng máy chủ; bảng thưởng đổi thì báo phải trình lại', async () => {
    const { calls } = mockServer({
      '/api/toi': HR,
      '/api/chi-tieu/ca-nhan/cau-hinh': CONFIG,
      'PUT /api/chi-tieu/ca-nhan/cau-hinh': () => ({ body: CONFIG }),
      '/api/chi-tieu/ca-nhan/bang-thuong': { bangHienTai: CONFIG.thuong, daDuyet: false, lanTrinh: [] },
    });
    render(<KpiPage tab="cau-hinh-ca-nhan" />);
    expect(await screen.findByLabelText('Kỳ đánh giá mặc định')).toHaveValue('QUY');
    expect(screen.getAllByText(/chỉ để tham khảo/).length).toBeGreaterThan(0);
    // Mức "Đạt" sửa thành 0 – 8,5 → chồng với "Tốt" (8 – 10).
    const dens = screen.getAllByLabelText('Điểm đến');
    expect(dens[1]).toHaveValue('7,9999');
    fireEvent.change(dens[1]!, { target: { value: '8,5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByText(/chồng nhau/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    fireEvent.change(dens[1]!, { target: { value: '7,9' } });
    fireEvent.change(screen.getByLabelText('Tối đa (%)'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Hệ số'), { target: { value: '1,2' } });
    fireEvent.change(screen.getByLabelText('Số quy chế đánh giá'), { target: { value: '05/QC-GL' } });
    fireEvent.change(screen.getByLabelText('Ngày ban hành quy chế đánh giá'), { target: { value: '2026-02-01' } });
    fireEvent.change(screen.getByLabelText('Hạn quản lý đánh giá (ngày)'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(await screen.findByText(/phải trình lại|trình ban giám đốc duyệt/)).toBeInTheDocument();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(JSON.parse(String(put.body))).toEqual({
      ky: 'QUY', coTuDanhGia: true, hanBuoc: { tuDanhGia: 5, quanLy: 12, duyet: 15 }, tinhViecTuGiao: false,
      xepLoai: [{ hieuLucTu: '2026-01-01', muc: [{ ten: 'Tốt', tu: '8', den: '10' }, { ten: 'Đạt', tu: '0', den: '7.9' }] }],
      phanBo: [{ xepLoai: 'Tốt', toiDaPhanVan: 2500 }],
      thuong: [{ xepLoai: 'Tốt', heSoPhanVan: 12_000, soTien: null }],
      quyChe: { danhGia: { so: '05/QC-GL', ngayBanHanh: '2026-02-01', tepId: null }, thuong: null },
    });
  });

  it('M20-7d: dữ liệu tải lại (trình bảng thưởng) không xóa chữ đang gõ dở trong form cấu hình', async () => {
    const { calls } = mockServer({
      '/api/toi': HR,
      '/api/chi-tieu/ca-nhan/cau-hinh': () => ({ body: structuredClone(CONFIG) }),
      '/api/chi-tieu/ca-nhan/bang-thuong': { bangHienTai: CONFIG.thuong, daDuyet: false, lanTrinh: [] },
      'POST /api/chi-tieu/ca-nhan/bang-thuong/trinh': { trangThai: 'CHO_DUYET' },
    });
    render(<KpiPage tab="cau-hinh-ca-nhan" />);
    fireEvent.change(await screen.findByLabelText('Hạn quản lý đánh giá (ngày)'), { target: { value: '12' } });
    const loads = () => calls.filter((c) => c.method === 'GET' && c.url === '/api/chi-tieu/ca-nhan/cau-hinh').length;
    const before = loads();
    fireEvent.click(await screen.findByRole('button', { name: 'Trình duyệt bảng thưởng' }));
    await waitFor(() => expect(loads()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Trình duyệt bảng thưởng' })).toBeEnabled());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByLabelText('Hạn quản lý đánh giá (ngày)')).toHaveValue('12');
  });

  it('M20-7d: lưu xong, máy chủ trả cấu hình mới thì form theo cấu hình mới và vẫn hiện câu "Đã lưu"', async () => {
    let current = structuredClone(CONFIG);
    mockServer({
      '/api/toi': HR,
      '/api/chi-tieu/ca-nhan/cau-hinh': () => ({ body: structuredClone(current) }),
      'PUT /api/chi-tieu/ca-nhan/cau-hinh': () => { current = { ...current, hanBuoc: { ...current.hanBuoc, quanLy: 12 } }; return { body: current }; },
      '/api/chi-tieu/ca-nhan/bang-thuong': { bangHienTai: CONFIG.thuong, daDuyet: false, lanTrinh: [] },
    });
    render(<KpiPage tab="cau-hinh-ca-nhan" />);
    const typed = await screen.findByLabelText('Hạn quản lý đánh giá (ngày)');
    fireEvent.change(typed, { target: { value: '012' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    await waitFor(() => expect(screen.getByLabelText('Hạn quản lý đánh giá (ngày)')).toHaveValue('12'));
    expect(screen.getByText('Đã lưu cấu hình KPI cá nhân.')).toBeInTheDocument();
  });

  it('bảng thưởng: trình duyệt khi chưa duyệt; bản chờ duyệt có Duyệt và Trả lại (bắt buộc lý do) gửi đúng API', async () => {
    let pending = false;
    const tables = () => ({
      bangHienTai: CONFIG.thuong, daDuyet: false,
      lanTrinh: pending ? [{ id: 'bt1', trangThai: 'CHO_DUYET', bang: CONFIG.thuong, laBangHienTai: true, ghiChu: 'Trình quý 4', nguoiTrinhId: 'u-hr', trinhLuc: '2026-12-01T02:00:00.000Z', nguoiQuyetDinhId: null, quyetDinhLuc: null, lyDoTraLai: null }] : [],
    });
    const { calls } = mockServer({
      '/api/toi': HR,
      '/api/chi-tieu/ca-nhan/cau-hinh': CONFIG,
      '/api/chi-tieu/ca-nhan/bang-thuong': () => ({ body: tables() }),
      'POST /api/chi-tieu/ca-nhan/bang-thuong/trinh': () => { pending = true; return { status: 201, body: {} }; },
      'POST /api/chi-tieu/ca-nhan/bang-thuong/bt1/tra-lai': () => ({ status: 201, body: tables() }),
      'POST /api/chi-tieu/ca-nhan/bang-thuong/bt1/duyet': () => ({ status: 201, body: tables() }),
    });
    render(<KpiPage tab="cau-hinh-ca-nhan" />);
    const card = (await screen.findByText('Bảng thưởng — trình và duyệt')).closest('section')!;
    fireEvent.change(within(card).getByLabelText('Ghi chú khi trình'), { target: { value: 'Trình quý 4' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Trình duyệt bảng thưởng' }));
    expect(await screen.findByRole('button', { name: 'Duyệt bảng thưởng' })).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/chi-tieu/ca-nhan/bang-thuong/trinh')!.body))).toEqual({ ghiChu: 'Trình quý 4' });

    fireEvent.click(screen.getByRole('button', { name: 'Trả lại bảng thưởng' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Trả lại' })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Lý do trả lại'), { target: { value: 'Hệ số quá cao' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trả lại' }));
    await vi.waitFor(() => expect(calls.some((c) => c.url === '/api/chi-tieu/ca-nhan/bang-thuong/bt1/tra-lai')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/chi-tieu/ca-nhan/bang-thuong/bt1/tra-lai')!.body))).toEqual({ lyDo: 'Hệ số quá cao' });

    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt bảng thưởng' }));
    await vi.waitFor(() => expect(calls.some((c) => c.url === '/api/chi-tieu/ca-nhan/bang-thuong/bt1/duyet')).toBe(true));
  });

  it('người không có quyền cấu hình chỉ xem: không có nút lưu, ô bị khóa', async () => {
    mockServer({ '/api/toi': { ...HR, vaiTro: [] }, '/api/chi-tieu/ca-nhan/cau-hinh': { ...CONFIG, coTheSua: false } });
    render(<KpiPage tab="cau-hinh-ca-nhan" />);
    expect(await screen.findByLabelText('Kỳ đánh giá mặc định')).toBeDisabled();
    expect(screen.getByText(/Bạn chỉ xem được cấu hình/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).not.toBeInTheDocument();
  });
});

describe('M20-7b: chỉ định người đánh giá thay', () => {
  it('phòng nhân sự chọn người (không có quản lý trực tiếp trong danh sách), bắt buộc lý do, gửi đúng API', async () => {
    const { calls } = mockServer({
      '/api/chi-tieu/bo/b1': detail({ buocDangCho: 'QUAN_LY_DANH_GIA' }),
      '/api/chi-tieu/ca-nhan/nguoi-danh-gia-thay': [{ id: 'u-ql', hoTen: 'Quản lý giả lập' }, { id: 'u-thay', hoTen: 'Phó phòng giả lập' }],
      'POST /api/chi-tieu/bo/b1/chi-dinh-quan-ly': () => ({ status: 201, body: detail({ buocDangCho: 'QUAN_LY_DANH_GIA', nguoiChiDinhThay: { id: 'u-thay', hoTen: 'Phó phòng giả lập', lyDo: 'Quản lý nghỉ phép' } }) }),
    });
    render(<KpiCardPage id="b1" me={HR} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Chỉ định người đánh giá thay' }));
    const dialog = await screen.findByRole('dialog');
    const select = await within(dialog).findByLabelText('Người đánh giá thay');
    expect(within(select).queryByText('Quản lý giả lập')).not.toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'u-thay' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉ định' }));
    expect(await within(dialog).findByText(/Phải ghi lý do/)).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Lý do chỉ định'), { target: { value: 'Quản lý nghỉ phép' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chỉ định' }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chi-tieu/bo/b1/chi-dinh-quan-ly')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/chi-tieu/bo/b1/chi-dinh-quan-ly')!.body))).toEqual({ nguoiId: 'u-thay', lyDo: 'Quản lý nghỉ phép' });
  });

  it('người không có quyền cấu hình, hoặc bước quản lý vòng này đã ghi: không có nút chỉ định', async () => {
    mockServer({ '/api/chi-tieu/bo/b1': detail({ buocDangCho: 'DUYET', danhGia: [{ id: 'r1', vong: 1, buoc: 'QUAN_LY_DANH_GIA', tenBuoc: 'Quản lý đánh giá', nguoi: { id: 'u-ql', hoTen: 'Quản lý giả lập' }, luc: '2026-10-08T02:00:00.000Z', thayChoLyDo: null, nhanXet: null, diemTong: '8.0000', dong: [] }] }) });
    render(<KpiCardPage id="b1" me={HR} />);
    await screen.findByRole('table', { name: 'Điểm từng bước' });
    expect(screen.queryByRole('button', { name: /người đánh giá thay/ })).not.toBeInTheDocument();
  });
});

describe('M20-7b: khối KPI kỳ này trên trang Của tôi', () => {
  const employee = { id: 'nv1', ma: 'NV-GL-01', hoTen: 'Nhân viên giả lập A', chucDanh: null, donVi: { id: 'dv1', ten: 'Phòng giả lập' }, trangThai: 'DANG_LAM' };
  const base = {
    '/api/nhan-vien/cua-toi': employee,
    '/api/cham-cong-vp': { congChuan: '26', ngay: [] },
    '/api/nhan-vien/nv1/phep-nam': { conLai: '12', daNhap: true },
    '/api/don-nghi': [],
    '/api/cham-cong-vp/ky-hieu': [],
    '/api/phieu-luong-cua-toi': { phieu: [] },
    '/api/nhan-vien/nv1/hop-dong-lao-dong': [],
    '/api/nhan-vien/nv1/chung-chi': [],
    '/api/nhan-vien/nv1/dao-tao': [],
  };

  it('hiện điểm, bước đang chờ kèm hạn; nút Tự đánh giá gửi đúng API của bộ của mình', async () => {
    const { calls } = mockServer({
      ...base,
      '/api/chi-tieu/ca-nhan': { quyChe: NOTICE, bo: [row({ trangThai: 'CHO_DUYET', buocDangCho: 'TU_DANH_GIA' }), row({ id: 'khac', laCuaToi: false })] },
      '/api/chi-tieu/bo/b1': detail(),
      'POST /api/chi-tieu/bo/b1/tu-danh-gia': () => ({ status: 201, body: detail({ buocDangCho: 'QUAN_LY_DANH_GIA' }) }),
    });
    render(<MyHrPage />);
    const card = (await screen.findByText(/^KPI kỳ này/)).closest('section')!;
    expect(await within(card).findByText('8,25')).toBeInTheDocument();
    expect(within(card).getByText('Tự đánh giá', { selector: '.ui-so-lieu *' })).toBeInTheDocument();
    expect(within(card).getByText(/Hạn/)).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/chi-tieu/ca-nhan?nhanVienId=nv1')).toBe(true);
    fireEvent.click(within(card).getByRole('button', { name: 'Tự đánh giá' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nhận xét chung'), { target: { value: 'Hoàn thành đủ việc' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi đánh giá' }));
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chi-tieu/bo/b1/tu-danh-gia')).toBe(true));
    expect(JSON.parse(String(calls.find((c) => c.url === '/api/chi-tieu/bo/b1/tu-danh-gia')!.body))).toEqual({ dong: [], nhanXet: 'Hoàn thành đủ việc' });
  });

  it('chưa có bộ của mình thì ghi rõ; đang theo dõi thì là điểm tạm tính, không có nút tự đánh giá', async () => {
    mockServer({ ...base, '/api/chi-tieu/ca-nhan': { quyChe: NOTICE, bo: [] } });
    const first = render(<MyHrPage />);
    expect(await screen.findByText('Bạn chưa có bộ chỉ tiêu cá nhân nào.')).toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();
    mockServer({ ...base, '/api/chi-tieu/ca-nhan': { quyChe: NOTICE, bo: [row({ tuNgay: '2026-10-01', denNgay: '2026-12-31' })] }, '/api/chi-tieu/bo/b1': detail({ trangThai: 'DANG_THEO_DOI', buocDangCho: null, tongDiem: '6.5000' }) });
    render(<MyHrPage />);
    expect(await screen.findByText('Điểm tạm tính')).toBeInTheDocument();
    expect(await screen.findByText('6,5')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tự đánh giá' })).not.toBeInTheDocument();
  });
});
