// M11-6 (docs/47 mục 6.3 thẻ Mốc, 6.4, 6.6, 4.5, 4.7; PL-26, PL-27, PL-30 — CHUA-DOI-CHIEU; TC-PL-018): thẻ Mốc của hợp đồng, nhập dòng gia
// hạn và dòng điều chỉnh giá trong chi tiết thay đổi, bảng "Phát sinh và điều chỉnh giá theo thay đổi" ở thẻ Tổng hợp của kỳ thanh
// toán, hai loại mới ở trung tâm nhắc hạn. Giao diện không tự tính ngày, tiền; mọi tên, số là dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import {
  delayText, emptyPriceDraft, toContractSettingPayload, toMilestonePayload, toPriceLinesPayload, toTimeLinesPayload, type ChangeDetail, type ChangeHeader, type Milestone, type MilestoneBoard,
} from '../../app/web/src/changes/model';
import { ChangeDetailPage } from '../../app/web/src/pages/ChangeDetailPage';
import { ContractMilestonesTab, MilestoneRedirect } from '../../app/web/src/pages/ContractMilestones';
import { PaymentPeriodPage } from '../../app/web/src/pages/PaymentPeriodPage';
import { changeAmountRows, initialPeriodChangeForm, toPeriodChangePayload, type PeriodChangeAmounts, type PeriodChangeChoices, type PeriodDetail, type PeriodSummary } from '../../app/web/src/payments/model';
import { kindLabel, sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], id = 'u1') => ({ id, hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const EDITOR = role('PHONG_HOP_DONG', ['XEM_DON_GIA_GIAO_THAU', 'THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA', 'THANH_TOAN_LAP']);
const ADMIN = role('QUAN_TRI', ['THAY_DOI_LAP', 'THAY_DOI_GHI_KET_QUA', 'THAY_DOI_CAU_HINH']);
const VIEWER = role('KE_TOAN', [], 'u4');

const milestone = (over: Partial<Milestone> = {}): Milestone => ({
  id: 'm1', hopDongId: 'c1', ma: 'HT', ten: 'Hoàn thành toàn bộ công trình', loai: 'HOAN_THANH', thuTu: 100, ngayGoc: '2027-06-30T00:00:00.000Z', ngayHienHanh: '2027-07-12T00:00:00.000Z', soNgayDaGiaHan: 12,
  ngayThucTe: null, daDat: false, soNgayCham: 0, giaHan: [{ thayDoiId: 'td3', so: 'GH-003', ngayQuyetDinh: '2026-11-20T00:00:00.000Z', soNgay: 12, daTinh: true }], ...over,
});
const BOARD: MilestoneBoard = {
  ngay: '2026-11-28T00:00:00.000Z', soNgayThongBao: null, thanhToanTruocPhuLuc: null,
  moc: [milestone(), milestone({ id: 'm2', ma: 'TG-01', ten: 'Xong kết cấu phần dưới', loai: 'TRUNG_GIAN', thuTu: 10, ngayGoc: '2026-10-31T00:00:00.000Z', ngayHienHanh: '2026-10-31T00:00:00.000Z', soNgayDaGiaHan: 0, soNgayCham: 28, giaHan: [] })],
};
const header = (change: Partial<ChangeHeader> = {}): ChangeHeader => ({
  id: 'td3', projectId: 'p1', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', chieuHopDong: 'NHAN_THAU', so: 'GH-003', loai: 'GIA_HAN', tieuDe: 'Gia hạn do mưa lũ', moTa: null, nguonGoc: 'BAT_KHA_KHANG',
  ngaySuViec: '2026-10-20T00:00:00.000Z', hanThongBao: null, ngayThongBao: null, vanBanThongBao: null, trangThai: 'NHAP', quaHanThongBao: false, hopDongChuaKhaiHanThongBao: true,
  giaTriDeNghi: '0', soNgayDeNghi: 0, giaTriChapThuan: null, soNgayChapThuan: null, ngayQuyetDinh: null, soVanBanQuyetDinh: null, ghiChuQuyetDinh: null, phuLucId: null, thayDoiChaId: null,
  nguoiLapId: 'u1', lapLuc: '2026-11-03T02:00:00.000Z', trinhLuc: null, guiLuc: null, lyDoHuy: null, huyLuc: null, duocThanhToan: false, ...change,
});
const detail = (change: Partial<ChangeDetail> = {}): ChangeDetail => ({
  ...header(), nguoiLap: 'Phòng hợp đồng giả lập', nguoiTrinh: null, nguoiGui: null, nguoiGhiQuyetDinh: null, capDuyet: [], lichSuDuyet: [], canCu: [{ loai: 'LENH_DUNG', banGhiId: 's1', nhan: 'Lệnh dừng thi công: Mưa lũ ngập hố móng' }],
  dong: [], dieuChinhGia: [], canDieuChinhKyThanhToan: [], giaHan: [], phuLuc: null, thayDoiThauPhu: [], soTepDinhKem: 0, kiemTraPhapLy: [], canhBao: [], ...change,
});
const BOQ = { dong: [{ id: 'b1', lineKey: 'k1', code: 'AF.GL-01', description: 'Bê tông thân trụ', unit: 'm3', quantity: '800.0000', unitPrice: '2500000', amount: '2000000000' }] };
const EVENTS = { tongNgayDungThamKhao: 6, lenhDung: [], suViec: [], hoiDap: [], phatSinh: [] };
const detailBase = { '/api/toi': EDITOR, '/api/hop-dong/c1/boq': BOQ, '/api/hop-dong/c1/thay-doi/su-kien-can-cu': EVENTS, '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU', subcontracts: [], parts: [] }, '/api/du-an/p1/thay-doi/dau-moi': { hoiDap: [], lenhDung: [] }, '/api/hop-dong/c1/moc': BOARD };
const jsonOf = (body: unknown) => JSON.parse(String(body)) as Record<string, unknown>;

const AMOUNTS: PeriodChangeAmounts = {
  daChup: false, phatSinhTong: '40000000', dieuChinhGiaTong: '15500000',
  phatSinh: [{ thayDoiId: 'td1', so: 'PS-001', tieuDe: 'Bổ sung bê tông thân trụ T3', soTien: '40000000' }],
  chenhDonGia: [{ dongId: 'p1', thayDoiId: 'td5', so: 'DCG-005', noiDung: 'Bê tông thân trụ', khoiLuong: '70.0000', donGiaHopDong: '2500000', donGiaDieuChinh: '2650000', soTien: '10500000' }],
  dieuChinhSoTien: [{ dongId: 'p2', thayDoiId: 'td5', so: 'DCG-005', dienGiai: 'Bù giá thép quý 4', soTien: '8000000' }],
  dieuChinhKyTruoc: [{ id: 'pa1', thayDoiId: 'td5', so: 'DCG-005', lyDo: 'Chênh đơn giá của kỳ 1', soTien: '-3000000' }],
};
const SUMMARY: PeriodSummary = {
  giaTriThucHien: '508400001', phatSinhDaDuyet: '45000000', canCuPhatSinh: 'QĐ giả lập cũ 01', dieuChinhGia: '15500000', canCuDieuChinhGia: null, phatSinhNhapTay: '5000000', dieuChinhGiaNhapTay: '0', thayDoi: AMOUNTS,
  giaTriKy: '568900001', congThueGtgt: false, thueSuatHopDongPhanVan: 800, thueGtgt: '0', giaTriSauThue: '568900001',
  tamUng: { soDuTruocKy: '900000000', thuHoiDuKien: '50840000', lyDoDuKien: [], thuHoi: '50840000', suaTay: false, lyDoSuaTay: null, soDuSauKy: '849160000' },
  giuLai: { daGiuLaiTruocKy: '26665000', duKien: '25420000', giuLai: '25420000', suaTay: false, lyDoSuaTay: null, tran: '250000000' },
  khauTruKhac: [], tongKhauTruKhac: '0', giaTriDeNghi: '492640001', giaTriDuocChapNhan: null,
  luyKe: { giaTriSauThueKyTruoc: '533300000', giaTriSauThueDenKyNay: '1102200001', deNghiDenKyNay: '945940001' }, tranThanhToan: '5000000000', vuotTran: false, loi: [], canhBao: [], canDieuChinh: [],
};
const period = (change: Partial<PeriodDetail> = {}): PeriodDetail => ({
  id: 'ky2', projectId: 'p1', contractId: 'c1', periodNo: 2, fromDate: '2026-10-01T00:00:00.000Z', toDate: '2026-10-31T00:00:00.000Z', status: 'NHAP', note: null, phienBan: { seq: 0, number: 'HĐ-GL-01' },
  dong: [], tong: { giaTriKyNay: '508400001', luyKeKyTruoc: '533300000', luyKeDenKyNay: '1041700001' }, tongHop: SUMMARY, ...change,
});
const CHOICES: PeriodChangeChoices = {
  kyId: 'ky2', trangThai: 'NHAP', choThanhToanTruocPhuLuc: true, daDua: AMOUNTS,
  coTheDua: {
    phatSinh: [
      { thayDoiId: 'td1', so: 'PS-001', tieuDe: 'Bổ sung bê tông thân trụ T3', giaTriChapThuan: '100000000', daDuaVaoCacKy: '0', conLai: '100000000' },
      { thayDoiId: 'td8', so: 'PS-008', tieuDe: 'Khoan cấy thép chờ', giaTriChapThuan: '6000000', daDuaVaoCacKy: '0', conLai: '6000000' },
    ],
    dieuChinhSoTien: [{ dongId: 'p2', thayDoiId: 'td5', so: 'DCG-005', dienGiai: 'Bù giá thép quý 4', soTien: '8000000', daChon: true }, { dongId: 'p3', thayDoiId: 'td5', so: 'DCG-005', dienGiai: 'Bù giá xi măng', soTien: '-1200000', daChon: false }],
    dieuChinhKyTruoc: [{ id: 'pa1', thayDoiId: 'td5', kyBiAnhHuong: 1, lyDo: 'Chênh đơn giá của kỳ 1', soTien: '-3000000', daChon: true }],
  },
};

beforeEach(() => {
  setToken('tok');
  window.location.hash = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M11-6: hàm thuần và đường dẫn', () => {
  it('PL-27: dòng gia hạn gửi nguyên số ngày người lập ghi (âm khi rút ngắn), khác 0, mỗi mốc một dòng; mốc và điều khoản hợp đồng kiểm ô bắt buộc; số ngày chậm chỉ là câu chữ', () => {
    expect(toTimeLinesPayload([{ mocId: 'm1', soNgay: ' 20 ' }, { mocId: 'm2', soNgay: '-5' }])).toEqual([{ mocId: 'm1', soNgay: 20 }, { mocId: 'm2', soNgay: -5 }]);
    expect(() => toTimeLinesPayload([{ mocId: '', soNgay: '3' }])).toThrow('Cần chọn mốc hợp đồng cho dòng 1.');
    expect(() => toTimeLinesPayload([{ mocId: 'm1', soNgay: '0' }])).toThrow('phải là số nguyên khác 0');
    expect(() => toTimeLinesPayload([{ mocId: 'm1', soNgay: '2,5' }])).toThrow('phải là số nguyên khác 0');
    expect(() => toTimeLinesPayload([{ mocId: 'm1', soNgay: '3' }, { mocId: 'm1', soNgay: '4' }])).toThrow('mỗi mốc chỉ ghi một dòng gia hạn');
    expect(toMilestonePayload({ ma: ' TG-02 ', ten: ' Thông xe kỹ thuật ', loai: 'TRUNG_GIAN', ngayGoc: '2027-03-31', thuTu: '20' })).toEqual({ ma: 'TG-02', ten: 'Thông xe kỹ thuật', loai: 'TRUNG_GIAN', ngayGoc: '2027-03-31', thuTu: 20 });
    expect(toMilestonePayload({ ma: 'A', ten: 'B', loai: 'KHOI_CONG', ngayGoc: '2026-08-01', thuTu: '' })).not.toHaveProperty('thuTu');
    expect(() => toMilestonePayload({ ma: 'A', ten: 'B', loai: 'KHOI_CONG', ngayGoc: '', thuTu: '' })).toThrow('Cần ghi ngày gốc');
    // PL-30: số ngày phải thông báo là điều khoản hợp đồng — để trống = chưa khai (null), không tự điền số nào.
    expect(toContractSettingPayload({ soNgayThongBao: '', thanhToanTruocPhuLuc: '' })).toEqual({ soNgayThongBao: null, thanhToanTruocPhuLuc: null });
    expect(toContractSettingPayload({ soNgayThongBao: '28', thanhToanTruocPhuLuc: 'TAT' })).toEqual({ soNgayThongBao: 28, thanhToanTruocPhuLuc: false });
    expect(() => toContractSettingPayload({ soNgayThongBao: '0', thanhToanTruocPhuLuc: 'BAT' })).toThrow('từ 1 trở lên');
    expect([delayText({ soNgayCham: 28, daDat: false }), delayText({ soNgayCham: 3, daDat: true }), delayText({ soNgayCham: 0, daDat: true }), delayText({ soNgayCham: 0, daDat: false })]).toEqual(['Đang chậm 28 ngày', 'Đạt chậm 3 ngày', 'Đạt đúng hạn', 'Chưa đến hạn']);
  });

  it('PL-26: dòng điều chỉnh giá hai cách — theo đơn giá cần dòng BOQ, khoảng ngày, đơn giá người lập ghi; theo số tiền cần diễn giải, số khác 0 (có thể âm); tiền là chuỗi số nguyên, không qua số thực', () => {
    const unit = { ...emptyPriceDraft('DON_GIA'), dongBoqKey: 'k1', tuNgay: '2026-10-01', denNgay: '2026-12-31', donGia: '123456789012345678901' };
    const amount = { ...emptyPriceDraft('SO_TIEN'), dienGiai: ' Bù giá thép ', soTien: '-1.200.000' };
    expect(toPriceLinesPayload([unit, amount])).toEqual([
      { cach: 'DON_GIA', dongBoqKey: 'k1', tuNgay: '2026-10-01', denNgay: '2026-12-31', donGia: '123456789012345678901', dienGiai: null },
      { cach: 'SO_TIEN', soTien: '-1200000', dienGiai: 'Bù giá thép' },
    ]);
    expect(() => toPriceLinesPayload([{ ...unit, donGia: '' }])).toThrow('phần mềm không tự tính đơn giá');
    expect(() => toPriceLinesPayload([{ ...unit, tuNgay: '2027-01-01' }])).toThrow('không được sau ngày kết thúc');
    expect(() => toPriceLinesPayload([{ ...unit, dongBoqKey: '' }])).toThrow('Cần chọn dòng BOQ cho dòng 1.');
    expect(() => toPriceLinesPayload([{ ...amount, soTien: '0' }])).toThrow('phải khác 0');
    expect(() => toPriceLinesPayload([{ ...amount, dienGiai: ' ' }])).toThrow('Cần ghi diễn giải cho dòng 1.');
  });

  it('TC-PL-018: khoản theo thay đổi đưa vào kỳ — chỉ chọn trong danh sách đã chấp thuận máy chủ trả; hợp đồng chưa bật thanh toán trước phụ lục thì không gửi phát sinh; bảng chỉ xếp hàng số máy chủ tính', () => {
    expect(changeAmountRows(AMOUNTS).map((r) => [r.loai, r.so, r.soTien])).toEqual([
      ['Phát sinh đã chấp thuận, chưa vào phụ lục', 'PS-001', '40000000'], ['Chênh đơn giá điều chỉnh', 'DCG-005', '10500000'], ['Điều chỉnh giá theo số tiền', 'DCG-005', '8000000'], ['Điều chỉnh cho kỳ trước', 'DCG-005', '-3000000'],
    ]);
    expect(changeAmountRows(AMOUNTS)[1].dienGiai).toBe('Bê tông thân trụ: khối lượng kỳ 70, đơn giá 2.500.000 → 2.650.000');
    const form = initialPeriodChangeForm(CHOICES);
    expect(form).toEqual({ phatSinh: { td1: '40000000' }, dieuChinhSoTien: ['p2'], dieuChinhKyTruoc: ['pa1'] });
    expect(toPeriodChangePayload(CHOICES, { ...form, phatSinh: { td1: '60.000.000', td8: '', khac: '999' } })).toEqual({ phatSinh: [{ thayDoiId: 'td1', soTien: '60000000' }], dieuChinhSoTien: ['p2'], dieuChinhKyTruoc: ['pa1'] });
    expect(toPeriodChangePayload({ ...CHOICES, choThanhToanTruocPhuLuc: false }, form)).toEqual({ dieuChinhSoTien: ['p2'], dieuChinhKyTruoc: ['pa1'] });
  });

  it('mục 6.6: trung tâm nhắc hạn có hai loại mới, bấm sang đúng thay đổi và thẻ Mốc; đường dẫn thẻ Mốc và trang chuyển tiếp của mốc', async () => {
    expect([kindLabel('THAY_DOI'), kindLabel('MOC_HOP_DONG')]).toEqual(['Thay đổi hợp đồng', 'Mốc hợp đồng']);
    expect(sourcePath('THAY_DOI', 'td3', 'p1')).toBe('thay-doi/td3');
    expect(sourcePath('MOC_HOP_DONG', 'm2', 'p1')).toBe('moc/m2');
    expect(parseRoute('#/hop-dong/c1/moc')).toEqual({ page: 'hop-dong', id: 'c1', tab: 'moc' });
    expect(parseRoute('#/moc/m2')).toEqual({ page: 'moc', id: 'm2' });
    mockServer({ '/api/moc/m2': BOARD.moc[1] });
    render(<MilestoneRedirect id="m2" />);
    await waitFor(() => expect(window.location.hash).toBe('#/hop-dong/c1/moc'));
  });
});

describe('M11-6: thẻ Mốc của hợp đồng (docs/47 mục 6.3)', () => {
  it('PL-27, PL-30: bảng mốc hiện số máy chủ tính (ngày gốc, đã gia hạn, hiện hành, chậm) kèm từng lần gia hạn; xem tại một ngày gọi lại máy chủ; chưa khai số ngày thông báo thì cảnh báo CHUA-DOI-CHIEU; người chỉ xem không có nút', async () => {
    const past: MilestoneBoard = { ...BOARD, ngay: '2026-11-10T00:00:00.000Z', moc: [milestone({ ngayHienHanh: '2027-06-30T00:00:00.000Z', soNgayDaGiaHan: 0, giaHan: [{ ...milestone().giaHan[0], daTinh: false }] })] };
    const { calls } = mockServer({ '/api/toi': VIEWER, '/api/hop-dong/c1/moc': (_init: unknown, url: string) => ({ body: url.includes('ngay=2026-11-10') ? past : BOARD }) });
    render(<ContractMilestonesTab contractId="c1" projectId="p1" />);
    const table = await screen.findByRole('table', { name: 'Mốc hợp đồng' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('HTHoàn thành toàn bộ công trìnhHoàn thànhGH-003: +12 ngày, quyết định 20/11/202630/06/20271212/07/2027—Chưa đến hạn');
    expect(rows[1]).toHaveTextContent('TG-01Xong kết cấu phần dướiMốc trung gian31/10/2026031/10/2026—Đang chậm 28 ngày');
    expect(within(rows[1]).getByText('Đang chậm 28 ngày')).toHaveClass('ui-nhan-loi');
    expect(within(rows[0]).getByRole('link', { name: 'GH-003' })).toHaveAttribute('href', '#/thay-doi/td3');
    expect(screen.getByText(/phần mềm không tính tiền phạt chậm tiến độ/)).toHaveTextContent('Đang xem tại ngày 28/11/2026');
    expect(screen.getByText('Chưa khai số ngày phải thông báo:').closest('.ui-thong-bao')).toHaveTextContent('PL-30-HAN-THONG-BAO, CHUA-DOI-CHIEU — chỉ cảnh báo');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Thêm mốc' })).toBeNull());
    expect(screen.queryByRole('button', { name: /Sửa mốc|Ghi ngày thực tế/ })).toBeNull();
    expect(screen.queryByRole('form', { name: 'Điều khoản thay đổi của hợp đồng' })).toBeNull();
    expect(screen.getByText('Chưa khai')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Xem ngày hiện hành tại ngày'), { target: { value: '2026-11-10' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/hop-dong/c1/moc?ngay=2026-11-10')).toBe(true));
    const pastRow = (await screen.findByText(/chưa tính tại ngày đang xem/)).closest('tr')!;
    expect(pastRow).toHaveTextContent('30/06/2027030/06/2027'); // gia hạn quyết định 20/11 chưa có hiệu lực ở ngày 10/11
    fireEvent.click(screen.getByRole('button', { name: 'Về hôm nay' }));
    expect(await screen.findByText('Đang chậm 28 ngày')).toBeInTheDocument();
  });

  it('thêm mốc, sửa mốc, ghi ngày thực tế trong hộp thoại (lỗi máy chủ hiện cạnh nút); lưu điều khoản thay đổi của hợp đồng — số ngày thông báo và cờ thanh toán trước phụ lục', async () => {
    let reject = true;
    const { calls } = mockServer({
      '/api/toi': ADMIN, '/api/hop-dong/c1/moc': BOARD, 'POST /api/hop-dong/c1/moc': () => (reject ? { status: 409, body: { message: 'Mã mốc "TG-01" đã có trong hợp đồng.' } } : { body: BOARD.moc[1] }),
      'PUT /api/moc/m2': BOARD.moc[1], 'POST /api/moc/m2/thuc-te': BOARD.moc[1], 'PUT /api/hop-dong/c1/cau-hinh-thay-doi': { hopDongId: 'c1' },
    });
    render(<ContractMilestonesTab contractId="c1" projectId="p1" />);
    await screen.findByRole('table', { name: 'Mốc hợp đồng' });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mốc' }));
    const add = within(screen.getByRole('dialog', { name: 'Thêm mốc hợp đồng' }));
    fireEvent.click(add.getByRole('button', { name: 'Lưu mốc' }));
    expect(await add.findByRole('alert')).toHaveTextContent('Cần ghi mã mốc.');
    fireEvent.change(add.getByLabelText(/Mã mốc/), { target: { value: 'TG-01' } });
    fireEvent.change(add.getByLabelText(/Tên mốc/), { target: { value: 'Thông xe kỹ thuật' } });
    fireEvent.change(add.getByLabelText(/Ngày gốc theo hợp đồng/), { target: { value: '2027-03-31' } });
    fireEvent.click(add.getByRole('button', { name: 'Lưu mốc' }));
    expect(await add.findByRole('alert')).toHaveTextContent('Mã mốc "TG-01" đã có trong hợp đồng.');
    reject = false;
    fireEvent.change(add.getByLabelText(/Mã mốc/), { target: { value: 'TG-02' } });
    fireEvent.click(add.getByRole('button', { name: 'Lưu mốc' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(jsonOf(calls.filter((c) => c.url === '/api/hop-dong/c1/moc' && c.method === 'POST')[1].body)).toEqual({ ma: 'TG-02', ten: 'Thông xe kỹ thuật', loai: 'TRUNG_GIAN', ngayGoc: '2027-03-31' });

    fireEvent.click(await screen.findByRole('button', { name: 'Sửa mốc TG-01' }));
    const edit = within(screen.getByRole('dialog', { name: 'Sửa mốc TG-01' }));
    expect(edit.getByLabelText(/Ngày gốc theo hợp đồng/)).toHaveValue('2026-10-31');
    fireEvent.change(edit.getByLabelText(/Tên mốc/), { target: { value: 'Xong kết cấu phần dưới các trụ' } });
    fireEvent.click(edit.getByRole('button', { name: 'Lưu mốc' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/moc/m2')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT' && c.url === '/api/moc/m2')!.body)).toEqual({ ma: 'TG-01', ten: 'Xong kết cấu phần dưới các trụ', loai: 'TRUNG_GIAN', ngayGoc: '2026-10-31', thuTu: 10 });

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi ngày thực tế TG-01' }));
    const actual = within(screen.getByRole('dialog', { name: 'Ngày thực tế đạt mốc TG-01' }));
    fireEvent.click(actual.getByRole('button', { name: 'Ghi ngày thực tế' }));
    expect(await actual.findByRole('alert')).toHaveTextContent('Cần ghi ngày thực tế đạt mốc.');
    fireEvent.change(actual.getByLabelText(/Ngày thực tế đạt mốc/, { selector: 'input' }), { target: { value: '2026-11-20' } });
    fireEvent.click(actual.getByRole('button', { name: 'Ghi ngày thực tế' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/moc/m2/thuc-te')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/moc/m2/thuc-te')!.body)).toEqual({ ngay: '2026-11-20' });

    const setting = within(screen.getByRole('form', { name: 'Điều khoản thay đổi của hợp đồng' }));
    expect(setting.getByLabelText('Số ngày phải thông báo kể từ ngày xảy ra sự việc')).toHaveValue(''); // chưa khai thì để trống, không tự điền
    fireEvent.change(setting.getByLabelText('Số ngày phải thông báo kể từ ngày xảy ra sự việc'), { target: { value: '28' } });
    fireEvent.change(setting.getByLabelText('Thanh toán phát sinh đã chấp thuận trước khi có phụ lục'), { target: { value: 'BAT' } });
    fireEvent.click(setting.getByRole('button', { name: 'Lưu điều khoản' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/hop-dong/c1/cau-hinh-thay-doi')).toBe(true));
    expect(jsonOf(calls.find((c) => c.url === '/api/hop-dong/c1/cau-hinh-thay-doi')!.body)).toEqual({ soNgayThongBao: 28, thanhToanTruocPhuLuc: true });
  });
});

describe('M11-6: dòng gia hạn và điều chỉnh giá trong chi tiết thay đổi (docs/47 mục 6.2)', () => {
  it('PL-27: nháp gia hạn nhập được số ngày theo mốc — ô số ngày để trống sẵn (không lấy tổng ngày dừng), lưu gửi đúng mốc và số ngày kèm phần đầu; hợp đồng chưa có mốc thì chỉ dẫn sang thẻ Mốc', async () => {
    const draft = detail();
    const { calls } = mockServer({ ...detailBase, '/api/thay-doi/td3': draft, 'PUT /api/thay-doi/td3': draft });
    const view = render(<ChangeDetailPage id="td3" tab="dong" />);
    const form = within(await screen.findByRole('form', { name: 'Sửa dòng gia hạn' }));
    fireEvent.click(form.getByRole('button', { name: 'Thêm dòng gia hạn' }));
    await waitFor(() => expect(within(form.getByLabelText(/Mốc hợp đồng 1/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['Chọn mốc', 'HT — Hoàn thành toàn bộ công trình', 'TG-01 — Xong kết cấu phần dưới']));
    expect(form.getByLabelText(/Số ngày gia hạn 1/)).toHaveValue('');
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng gia hạn' }));
    expect(await form.findByRole('alert')).toHaveTextContent('Cần chọn mốc hợp đồng cho dòng 1.');
    fireEvent.change(form.getByLabelText(/Mốc hợp đồng 1/), { target: { value: 'm1' } });
    expect(form.getByText('Ngày hiện hành 12/07/2027, đã gia hạn 12 ngày')).toBeInTheDocument();
    fireEvent.change(form.getByLabelText(/Số ngày gia hạn 1/), { target: { value: '20' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng gia hạn' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ tieuDe: 'Gia hạn do mưa lũ', moTa: null, nguonGoc: 'BAT_KHA_KHANG', ngaySuViec: '2026-10-20', canCu: [{ loai: 'LENH_DUNG', banGhiId: 's1' }], giaHan: [{ mocId: 'm1', soNgay: 20 }] });
    view.unmount();

    mockServer({ ...detailBase, '/api/hop-dong/c1/moc': { ...BOARD, moc: [] }, '/api/thay-doi/td3': draft });
    const emptyView = render(<ChangeDetailPage id="td3" tab="dong" />);
    expect(await screen.findByRole('link', { name: 'thẻ Mốc của hợp đồng' })).toHaveAttribute('href', '#/hop-dong/c1/moc');
    emptyView.unmount();
    // Đã trình duyệt: không còn khung sửa.
    mockServer({ ...detailBase, '/api/thay-doi/td3': detail({ trangThai: 'CHO_DUYET', giaHan: [{ id: 'g1', mocId: 'm1', maMoc: 'HT', tenMoc: 'Hoàn thành toàn bộ công trình', soNgay: 20, soNgayChapThuan: null }] }) });
    render(<ChangeDetailPage id="td3" tab="dong" />);
    await screen.findByRole('table', { name: 'Dòng gia hạn theo mốc' });
    expect(screen.queryByRole('form', { name: 'Sửa dòng gia hạn' })).toBeNull();
  });

  it('PL-26: nháp điều chỉnh giá nhập được dòng theo đơn giá (dòng BOQ, khoảng ngày, đơn giá) và theo số tiền; lưu gửi đúng thân yêu cầu; người bị che đơn giá giao thầu không có khung sửa', async () => {
    const draft = detail({ id: 'td5', so: 'DCG-005', loai: 'DIEU_CHINH_GIA', tieuDe: 'Điều chỉnh giá quý 4', nguonGoc: 'BIEN_DONG_GIA' });
    const { calls } = mockServer({ ...detailBase, '/api/thay-doi/td5': draft, 'PUT /api/thay-doi/td5': draft });
    const view = render(<ChangeDetailPage id="td5" tab="dong" />);
    const form = within(await screen.findByRole('form', { name: 'Sửa dòng điều chỉnh giá' }));
    fireEvent.click(form.getByRole('button', { name: 'Thêm dòng theo đơn giá' }));
    fireEvent.click(form.getByRole('button', { name: 'Thêm dòng theo số tiền' }));
    await waitFor(() => expect(within(form.getByLabelText(/Dòng BOQ điều chỉnh 1/)).getAllByRole('option')).toHaveLength(2));
    fireEvent.change(form.getByLabelText(/Dòng BOQ điều chỉnh 1/), { target: { value: 'k1' } });
    expect(form.getByText('Đơn giá hợp đồng 2.500.000 đồng/m3')).toBeInTheDocument();
    expect(form.getByLabelText(/Đơn giá điều chỉnh 1/)).toHaveValue(''); // không điền sẵn đơn giá nào
    fireEvent.change(form.getByLabelText(/Áp dụng từ ngày 1/), { target: { value: '2026-10-01' } });
    fireEvent.change(form.getByLabelText(/Áp dụng đến ngày 1/), { target: { value: '2026-12-31' } });
    fireEvent.change(form.getByLabelText(/Đơn giá điều chỉnh 1/), { target: { value: '2.650.000' } });
    fireEvent.change(form.getByLabelText(/Diễn giải 2/), { target: { value: 'Bù giá thép quý 4' } });
    fireEvent.change(form.getByLabelText(/Số tiền điều chỉnh 2/), { target: { value: '-1200000' } });
    fireEvent.click(form.getByRole('button', { name: 'Lưu dòng điều chỉnh giá' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body).dieuChinhGia).toEqual([
      { cach: 'DON_GIA', dongBoqKey: 'k1', tuNgay: '2026-10-01', denNgay: '2026-12-31', donGia: '2650000', dienGiai: null },
      { cach: 'SO_TIEN', soTien: '-1200000', dienGiai: 'Bù giá thép quý 4' },
    ]);
    view.unmount();

    mockServer({ ...detailBase, '/api/thay-doi/td5': { ...draft, chieuHopDong: 'GIAO_THAU', daCheDonGia: true, giaTriDeNghi: null } });
    render(<ChangeDetailPage id="td5" tab="dong" />);
    expect(await screen.findByText('Bạn không được xem đơn giá giao thầu nên không sửa được dòng điều chỉnh giá của hợp đồng giao thầu.')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Sửa dòng điều chỉnh giá' })).toBeNull();
  });
});

describe('M11-6: bảng phát sinh và điều chỉnh giá theo thay đổi ở kỳ thanh toán (docs/47 mục 6.4)', () => {
  const routes = (p: PeriodDetail, extra: Record<string, unknown> = {}) => ({ '/api/toi': EDITOR, '/api/thanh-toan/ky/ky2': p, '/api/hop-dong/c1': { id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }, '/api/cau-hinh/thanh-toan/khau-tru': { danhMuc: [] }, ...extra });

  it('TC-PL-018: bảng hiện từng khoản theo thay đổi và tổng do máy chủ tính, số nhập tay cũ ghi riêng; kỳ nháp chọn khoản đưa vào kỳ — lưu gửi đúng thân yêu cầu; không còn ô nhập tự do', async () => {
    const { calls } = mockServer(routes(period(), { '/api/thanh-toan/ky/ky2/thay-doi': CHOICES, 'PUT /api/thanh-toan/ky/ky2/thay-doi': CHOICES }));
    render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    const table = await screen.findByRole('table', { name: 'Phát sinh và điều chỉnh giá theo thay đổi' });
    expect(within(table).getAllByRole('row').slice(1).map((r) => r.textContent)).toEqual([
      'Phát sinh đã chấp thuận, chưa vào phụ lụcPS-001Bổ sung bê tông thân trụ T340.000.000',
      'Chênh đơn giá điều chỉnhDCG-005Bê tông thân trụ: khối lượng kỳ 70, đơn giá 2.500.000 → 2.650.00010.500.000',
      'Điều chỉnh giá theo số tiềnDCG-005Bù giá thép quý 48.000.000',
      'Điều chỉnh cho kỳ trướcDCG-005Chênh đơn giá của kỳ 1-3.000.000',
      'Phát sinh nhập tay trước đây—QĐ giả lập cũ 015.000.000',
      'Tổng phát sinh của kỳ45.000.000',
      'Tổng điều chỉnh giá của kỳ15.500.000',
    ]);
    expect(within(table).getByRole('link', { name: 'PS-001' })).toHaveAttribute('href', '#/thay-doi/td1');
    const form = within(await screen.findByRole('form', { name: 'Đưa phát sinh, điều chỉnh giá vào kỳ' }));
    const first = form.getByLabelText('Đưa vào kỳ — PS-001: Bổ sung bê tông thân trụ T3 (đồng)');
    expect(first).toHaveValue('40000000');
    expect(form.getByText(/Chấp thuận 100.000.000; đã đưa vào các kỳ 0; còn lại 100.000.000/)).toBeInTheDocument();
    expect(form.getByLabelText('Đưa vào kỳ — PS-008: Khoan cấy thép chờ (đồng)')).toHaveValue(''); // không tự điền số còn lại
    fireEvent.change(first, { target: { value: '60000000' } });
    expect(form.getByLabelText('DCG-005: Bù giá thép quý 4 — 8.000.000 đồng')).toBeChecked();
    fireEvent.click(form.getByLabelText('DCG-005: Bù giá xi măng — -1.200.000 đồng'));
    fireEvent.click(form.getByLabelText('Kỳ 1: Chênh đơn giá của kỳ 1 — -3.000.000 đồng'));
    fireEvent.click(form.getByRole('button', { name: 'Lưu khoản theo thay đổi' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ phatSinh: [{ thayDoiId: 'td1', soTien: '60000000' }], dieuChinhSoTien: ['p2', 'p3'], dieuChinhKyTruoc: [] });
    const manual = within(screen.getByRole('form', { name: 'Số nhập tay của kỳ' }));
    expect(manual.queryByLabelText(/Phát sinh đã duyệt|Điều chỉnh giá/)).toBeNull();
  });

  it('hợp đồng chưa bật thanh toán trước phụ lục: báo rõ, không có ô phát sinh, lưu không gửi phát sinh; lỗi máy chủ hiện cạnh nút; kỳ đã trình duyệt chỉ xem số đã chụp, không có form', async () => {
    const off: PeriodChangeChoices = { ...CHOICES, choThanhToanTruocPhuLuc: false, coTheDua: { ...CHOICES.coTheDua, phatSinh: [] } };
    const { calls } = mockServer(routes(period(), { '/api/thanh-toan/ky/ky2/thay-doi': off, 'PUT /api/thanh-toan/ky/ky2/thay-doi': () => ({ status: 400, body: { message: 'Chưa đưa được phát sinh, điều chỉnh giá vào kỳ.', chiTiet: ['Dòng "Bù giá thép quý 4" của thay đổi DCG-005 đã đưa vào một kỳ khác; mỗi dòng chỉ vào một kỳ.'] } }) }));
    const view = render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    const form = within(await screen.findByRole('form', { name: 'Đưa phát sinh, điều chỉnh giá vào kỳ' }));
    expect(form.getByText(/Hợp đồng chưa cho thanh toán phát sinh trước khi có phụ lục/)).toBeInTheDocument();
    expect(form.queryByLabelText(/Đưa vào kỳ —/)).toBeNull();
    fireEvent.click(form.getByRole('button', { name: 'Lưu khoản theo thay đổi' }));
    expect(await form.findByRole('alert')).toHaveTextContent('mỗi dòng chỉ vào một kỳ');
    expect(jsonOf(calls.find((c) => c.method === 'PUT')!.body)).toEqual({ dieuChinhSoTien: ['p2'], dieuChinhKyTruoc: ['pa1'] });
    view.unmount();

    const sent = mockServer(routes(period({ status: 'CHO_DUYET', tongHop: { ...SUMMARY, thayDoi: { ...AMOUNTS, daChup: true } } })));
    render(<PaymentPeriodPage id="ky2" tab="tong-hop" />);
    await screen.findByRole('table', { name: 'Phát sinh và điều chỉnh giá theo thay đổi' });
    expect(screen.getByText(/Kỳ đã trình duyệt: đây là số đã chụp lại\./)).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Đưa phát sinh, điều chỉnh giá vào kỳ' })).toBeNull();
    expect(sent.calls.some((c) => c.url === '/api/thanh-toan/ky/ky2/thay-doi')).toBe(false);
  });
});
