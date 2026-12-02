// M20-7 (docs/53 mục 6.3): thẻ "Cá nhân" trong Chỉ tiêu — bảng bộ cá nhân (điểm tự đánh giá, quản lý, duyệt, xếp loại, bước hiện tại), dải
// "chưa gắn quy chế" (PL-63, CHUA-DOI-CHIEU), tạo bộ cho cả đơn vị, so sánh cá nhân – tập thể; chi tiết bộ cá nhân có điểm từng bước cạnh
// nhau và nút bước đang chờ. Dữ liệu giả lập; quyền, điểm, xếp loại do máy chủ quyết định (tests/server/kpi-ca-nhan-m20-6.test.ts, 6b, 6d).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { formatPointDiff, stepScoresByLine, type KpiCardDetail, type PersonalReview, type PersonalRow } from '../../app/web/src/kpi/model';
import { periodsOf } from '../../app/web/src/pages/KpiPersonal';
import { KpiCardPage, KpiPage } from '../../app/web/src/pages/KpiPage';
import { mockServer } from './helpers';

const HR = { id: 'u-hr', hoTen: 'Phòng nhân sự giả lập', vaiTro: [{ vaiTro: 'PHONG_NHAN_SU', duAnId: null, quyen: ['KPI_CA_NHAN_CAU_HINH', 'KPI_LAP'] }], quyenCapRieng: [] };
const NOTICE = { chiDeThamKhao: true, ghiChu: 'Chưa gắn quy chế đánh giá — kết quả chỉ để tham khảo. Kết quả KPI không tự động dẫn tới quyết định nhân sự nào.' };

const row = (change: Partial<PersonalRow>): PersonalRow => ({
  id: 'b1', doiTuong: 'CA_NHAN', duAnId: null, donViId: 'dv1', nhanVienId: 'nv1', tenDoiTuong: 'Nhân viên giả lập A', loaiKy: 'QUY', tuNgay: '2026-07-01', denNgay: '2026-09-30', trangThai: 'CHO_DUYET',
  ghiChu: null, chotLuc: null, duyetLuc: null, lyDoTraLai: null, tongDiem: '8.0000', laCuaToi: false, xepLoai: 'Tốt', diemTuDanhGia: '9.0000', diemQuanLy: '8.0000', diemDuyet: null, buocDangCho: 'DUYET', ...change,
});
const review = (change: Partial<PersonalReview>): PersonalReview => ({
  id: 'r1', vong: 1, buoc: 'TU_DANH_GIA', tenBuoc: 'Nhân viên tự đánh giá', nguoi: { id: 'u1', hoTen: 'Nhân viên giả lập A' }, luc: '2026-10-02T02:00:00.000Z', thayChoLyDo: null, nhanXet: null, diemTong: '9.0000',
  dong: [{ dongId: 'l1', giaTri: null, diem: '9.0000', nhanXet: 'Làm đủ việc' }], ...change,
});
const detail = (change: Partial<KpiCardDetail> = {}): KpiCardDetail => ({
  id: 'b1', doiTuong: 'CA_NHAN', duAnId: null, donViId: 'dv1', nhanVienId: 'nv1', tenDoiTuong: 'Nhân viên giả lập A', loaiKy: 'QUY', tuNgay: '2026-07-01', denNgay: '2026-09-30', trangThai: 'CHO_DUYET', ghiChu: null,
  chotLuc: '2026-10-01T02:00:00.000Z', duyetLuc: null, lyDoTraLai: null, tongDiem: '8.0000', nguoiLap: 'Phòng nhân sự giả lập', nguoiChot: null, nguoiDuyet: null, tongTrongSoPhanVan: 10_000,
  dong: [{ id: 'l1', thuTu: 1, maChiTieu: 'VIEC_DUNG_HAN', tenChiTieu: 'Việc hoàn thành đúng hạn', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', nguon: 'TU_DONG', mucTieu: null, trongSoPhanVan: 10_000, bac: [{ nguong: '9000', diem: '10' }], giaTri: '8500', giaTriMayTinh: '8500', giaTriNhapTay: null, minhChung: null, giaTriDieuChinh: null, lyDoDieuChinh: null, nguoiDieuChinh: null, biChe: false, diem: '8.0000', tinhLuc: null, ghiChu: null, chuThichSauChot: null }],
  cachTinh: 'Cách tính giả lập.',
  nhanVien: { id: 'nv1', ma: 'NV-GL-01', hoTen: 'Nhân viên giả lập A', donViId: 'dv1', chucDanhId: null }, xepLoai: 'Tốt', coBangXepLoai: true, quyChe: NOTICE, vongDanhGia: 1, buocDangCho: 'QUAN_LY_DANH_GIA',
  hanBuoc: { TU_DANH_GIA: '2026-10-05', QUAN_LY_DANH_GIA: '2026-10-10', DUYET: '2026-10-15' }, quanLyTrucTiep: { id: 'u-ql', hoTen: 'Quản lý giả lập' }, nguoiChiDinhThay: null, cachDuyet: 'TRUONG_DON_VI',
  nguoiDuyetTheoQuyTac: { id: 'u-tdv', hoTen: 'Trưởng đơn vị giả lập' }, canhBaoPhanBo: ['Xếp loại Tốt vượt tỷ lệ khuyến nghị (giả lập).'],
  danhGia: [review({}), review({ id: 'r0', vong: 0, buoc: 'QUAN_LY_DANH_GIA', dong: [{ dongId: 'l1', giaTri: null, diem: '1.0000', nhanXet: 'vòng cũ' }] })],
  ...change,
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M20-7: hàm thuần', () => {
  it('điểm từng bước theo dòng chỉ lấy vòng hiện tại; chênh lệch có dấu; kỳ để so sánh mới nhất trước, không lặp', () => {
    const map = stepScoresByLine([review({}), review({ id: 'r2', buoc: 'QUAN_LY_DANH_GIA', dong: [{ dongId: 'l1', giaTri: null, diem: '8.0000', nhanXet: null }] }), review({ id: 'r0', vong: 0, buoc: 'DUYET' })], 1);
    expect(map.get('l1')).toEqual({ TU_DANH_GIA: { diem: '9.0000', nhanXet: 'Làm đủ việc' }, QUAN_LY_DANH_GIA: { diem: '8.0000', nhanXet: null } });
    expect([formatPointDiff('-1.2500'), formatPointDiff('0.5000'), formatPointDiff('0.0000'), formatPointDiff(null)]).toEqual(['−1,25', '+0,5', '0', '—']);
    expect(periodsOf([row({}), row({ id: 'b2' }), row({ id: 'b3', tuNgay: '2026-10-01', denNgay: '2026-12-31' })]).map((p) => p.key)).toEqual(['2026-10-01_2026-12-31', '2026-07-01_2026-09-30']);
  });
});

describe('M20-7: thẻ Cá nhân', () => {
  it('bảng có điểm ba bước, xếp loại, bước hiện tại; dải chưa gắn quy chế; tạo bộ cho cả đơn vị gửi đúng kỳ; so sánh với đơn vị', async () => {
    const { calls } = mockServer({
      '/api/toi': HR,
      '/api/chi-tieu/ca-nhan': { quyChe: NOTICE, bo: [row({}), row({ id: 'b2', tenDoiTuong: 'Nhân viên giả lập B', laCuaToi: true, diemTuDanhGia: null, diemQuanLy: null, tongDiem: null, xepLoai: null, buocDangCho: null, trangThai: 'DANG_THEO_DOI' })] },
      '/api/don-vi': [{ id: 'dv1', code: 'DV-GL', name: 'Phòng giả lập' }],
      '/api/chi-tieu/mau': [{ id: 'm1', ten: 'Mẫu cá nhân giả lập', doiTuong: 'CA_NHAN', dangDung: true, dong: [] }],
      'POST /api/chi-tieu/ca-nhan/tao-cho-don-vi': () => ({ status: 201, body: { taoMoi: [{ boId: 'x' }], boQua: [{ hoTen: 'Nhân viên giả lập C', lyDo: 'Đã có bộ kỳ này.' }] } }),
      '/api/chi-tieu/ca-nhan/so-sanh': { quyChe: NOTICE, donVi: { id: 'dv1', ten: 'Phòng giả lập', boId: 'bdv', trangThai: 'DA_DUYET', tongDiem: '7.0000', ghiChu: null }, tuNgay: '2026-07-01', denNgay: '2026-09-30', dong: [{ boId: 'b1', nhanVienId: 'nv1', tenNhanVien: 'Nhân viên giả lập A', trangThai: 'CHO_DUYET', tongDiem: '8.0000', xepLoai: 'Tốt', chenhLechVoiDonVi: '1.0000' }] },
    });
    render(<KpiPage tab="ca-nhan" />);
    const table = await screen.findByRole('table', { name: 'Bộ chỉ tiêu cá nhân' });
    const first = within(table).getByRole('link', { name: 'Nhân viên giả lập A' }).closest('tr')!;
    expect(within(first).getByText('9')).toBeInTheDocument();
    expect(within(first).getByText('Tốt')).toBeInTheDocument();
    expect(within(first).getByText('Duyệt')).toBeInTheDocument();
    expect(within(table).getByText('Bộ của bạn')).toBeInTheDocument();
    expect(screen.getByText(/kết quả chỉ để tham khảo/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bộ cho cả đơn vị' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Đơn vị'), { target: { value: 'dv1' } });
    fireEvent.change(within(dialog).getByLabelText('Tháng thuộc kỳ (YYYY-MM)'), { target: { value: '2026-08' } });
    fireEvent.change(within(dialog).getByLabelText('Mẫu dùng khi chức danh chưa có mẫu'), { target: { value: 'm1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo bộ' }));
    expect(await screen.findByText(/Đã tạo 1 bộ\. Bỏ qua 1: Nhân viên giả lập C: Đã có bộ kỳ này\./)).toBeInTheDocument();
    const posted = calls.filter((c) => c.method === 'POST' && c.url === '/api/chi-tieu/ca-nhan/tao-cho-don-vi').map((c) => JSON.parse(String(c.body)));
    expect(posted).toEqual([{ donViId: 'dv1', gomDonViCon: false, loaiKy: 'QUY', tuNgay: '2026-07-01', denNgay: '2026-09-30', mauId: 'm1' }]);

    const compare = screen.getByText('So sánh cá nhân – tập thể').closest('section')!;
    fireEvent.change(within(compare).getByLabelText('Đơn vị'), { target: { value: 'dv1' } });
    fireEvent.change(within(compare).getByLabelText('Kỳ'), { target: { value: '2026-07-01_2026-09-30' } });
    const cmp = await screen.findByRole('table', { name: 'So sánh cá nhân với đơn vị' });
    expect(within(cmp).getByText('+1')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/chi-tieu/ca-nhan/so-sanh?donViId=dv1&tuNgay=2026-07-01&denNgay=2026-09-30')).toBe(true);
  });

  it('chi tiết bộ cá nhân: điểm từng bước cạnh nhau (vòng hiện tại), cảnh báo phân bổ, nút bước đang chờ gửi đúng API; không có nút Duyệt chung', async () => {
    const { calls } = mockServer({
      '/api/chi-tieu/bo/b1': detail(),
      '/api/chi-tieu/ca-nhan': { quyChe: NOTICE, bo: [row({})] },
      'POST /api/chi-tieu/bo/b1/quan-ly-danh-gia': () => ({ status: 201, body: detail({ buocDangCho: 'DUYET' }) }),
    });
    render(<KpiCardPage id="b1" me={HR} />);
    const steps = await screen.findByRole('table', { name: 'Điểm từng bước' });
    const r = within(steps).getByText('Việc hoàn thành đúng hạn').closest('tr')!;
    expect(within(r).getByText('9')).toBeInTheDocument();
    expect(within(r).getByText('Làm đủ việc')).toBeInTheDocument();
    expect(within(r).queryByText('vòng cũ')).not.toBeInTheDocument();
    expect(screen.getByText('Xếp loại Tốt vượt tỷ lệ khuyến nghị (giả lập).')).toBeInTheDocument();
    expect(screen.getByText(/hạn 2026-10-10/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Quản lý đánh giá' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nhận xét dòng'), { target: { value: 'Ổn' } });
    fireEvent.change(within(dialog).getByLabelText('Nhận xét chung'), { target: { value: 'Đạt yêu cầu' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi đánh giá' }));
    await screen.findByRole('table', { name: 'Điểm từng bước' });
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/chi-tieu/bo/b1/quan-ly-danh-gia')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.url === '/api/chi-tieu/bo/b1/quan-ly-danh-gia')!.body));
    expect(body).toEqual({ dong: [{ dongId: 'l1', nhanXet: 'Ổn' }], nhanXet: 'Đạt yêu cầu' });
  });
});
