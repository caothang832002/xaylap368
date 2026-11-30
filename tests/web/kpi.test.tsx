// M18-2 (docs/51 mục M18.6): màn hình Chỉ tiêu — bảng bộ chỉ tiêu theo kỳ (tổng điểm, xếp hạng), chi tiết bộ (bấm giá trị ra bản ghi gốc,
// thanh mức đạt, điều chỉnh có lý do, trả lại có lý do), xu hướng 6 kỳ, mẫu, thư viện; mục menu và đường dẫn. Dữ liệu đều là giả lập;
// số và quyền do máy chủ quyết (kiểm thử máy chủ M18-1, M18-1b).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { formatKpiValue, formatPointText, formatWeight, lineProgress, parseKpiInput, periodLabel, periodRange, rankCards, trendSeries, type KpiCardDetail, type KpiCardHeader, type KpiLine } from '../../app/web/src/kpi/model';
import { MENU, visibleMenu } from '../../app/web/src/layout/menu';
import { KpiCardPage, KpiPage } from '../../app/web/src/pages/KpiPage';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const BOARD = { id: 'u-board', hoTen: 'Ban giám đốc giả lập', vaiTro: [role('BAN_GIAM_DOC', ['KPI_XEM', 'KPI_LAP', 'KPI_DIEU_CHINH'])], quyenCapRieng: [] };
const CHIEF = { id: 'u-chief', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [role('CHI_HUY_TRUONG', ['KPI_XEM', 'DU_AN_XEM'], 'p1')], quyenCapRieng: [] };
const ENGINEER = { id: 'u-eng', hoTen: 'Kỹ thuật giả lập', vaiTro: [role('KY_THUAT_HIEN_TRUONG', ['DU_AN_XEM'], 'p1')], quyenCapRieng: [] };

const header = (change: Partial<KpiCardHeader>): KpiCardHeader => ({
  id: 'c1', doiTuong: 'DU_AN', duAnId: 'p1', donViId: null, tenDoiTuong: 'DA-GL-01 Cầu giả lập', loaiKy: 'THANG', tuNgay: '2026-10-01', denNgay: '2026-10-31',
  trangThai: 'CHO_DUYET', ghiChu: null, chotLuc: '2026-11-02T02:00:00.000Z', duyetLuc: null, lyDoTraLai: null, tongDiem: '7.5000', ...change,
});
const line = (change: Partial<KpiLine>): KpiLine => ({
  id: 'l1', thuTu: 1, maChiTieu: 'THU_TIEN_KY', tenChiTieu: 'Tiền thực thu trong kỳ', donVi: 'DONG', chieuTot: 'CAO_TOT', nguon: 'TU_DONG', mucTieu: '50000000', trongSoPhanVan: 5000,
  bac: [{ nguong: '50000000', diem: '10' }, { nguong: '0', diem: '2' }], giaTri: '60000000', giaTriMayTinh: '60000000', giaTriNhapTay: null, minhChung: null, giaTriDieuChinh: null, lyDoDieuChinh: null,
  nguoiDieuChinh: null, biChe: false, diem: '10.0000', tinhLuc: '2026-11-02T02:00:00.000Z', ghiChu: null, chuThichSauChot: null, ...change,
});
const detail = (change: Partial<KpiCardDetail> = {}): KpiCardDetail => ({
  ...header({}), nguoiLap: 'Ban giám đốc giả lập', nguoiChot: 'Ban giám đốc giả lập', nguoiDuyet: null, tongTrongSoPhanVan: 10_000,
  dong: [
    line({}),
    line({ id: 'l2', thuTu: 2, maChiTieu: 'NHAT_KY_DUNG_HAN', tenChiTieu: 'Nhật ký xác nhận đúng hạn', donVi: 'PHAN_VAN', mucTieu: null, bac: [{ nguong: '9000', diem: '10' }, { nguong: '5000', diem: '5' }], giaTri: '5000', giaTriMayTinh: '5000', diem: '5.0000' }),
  ],
  cachTinh: 'Điểm dòng = điểm của bậc chứa giá trị (so theo chiều tốt); tổng điểm = Σ điểm × trọng số ÷ 10.000.',
  ...change,
});
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M18-2: hàm thuần màn hình Chỉ tiêu', () => {
  it('hiện giá trị theo đơn vị, điểm, trọng số; đọc giá trị nhập', () => {
    expect(formatKpiValue('PHAN_VAN', '5000')).toBe('50,00%');
    expect(formatKpiValue('PHAN_VAN', '-7000')).toBe('−70,00%');
    expect(formatKpiValue('PHAN_VAN', '12345')).toBe('123,45%');
    expect(formatKpiValue('DONG', '36000000')).toBe('36.000.000 đồng');
    expect(formatKpiValue('SO_LUONG', '2')).toBe('2');
    expect(formatKpiValue('NGAY', '-3')).toBe('−3 ngày');
    expect(formatKpiValue('DONG', null)).toBe('—');
    expect(formatPointText('7.5000')).toBe('7,5');
    expect(formatPointText('10.0000')).toBe('10');
    expect(formatPointText(null)).toBe('—');
    expect([formatWeight(10_000), formatWeight(2500), formatWeight(3333), formatWeight(1050)]).toEqual(['100%', '25%', '33,33%', '10,5%']);
    expect(parseKpiInput('PHAN_VAN', '92,5')).toBe('9250');
    expect(parseKpiInput('PHAN_VAN', '-12.25%')).toBe('-1225');
    expect(parseKpiInput('PHAN_VAN', '1,234')).toBeNull();
    expect(parseKpiInput('DONG', '1.200.000')).toBe('1200000');
    expect(parseKpiInput('SO_LUONG', '-4')).toBe('-4');
    expect(parseKpiInput('DONG', '12,5')).toBeNull();
  });

  it('thanh mức đạt = điểm ÷ điểm cao nhất của bảng bậc; xếp hạng trong cùng kỳ, bằng điểm cùng hạng; kỳ chứa một tháng', () => {
    expect(lineProgress({ diem: '5.0000', bac: [{ nguong: '9000', diem: '10' }, { nguong: '5000', diem: '5' }] })).toBe(50);
    expect(lineProgress({ diem: '12.0000', bac: [{ nguong: '0', diem: '10' }] })).toBe(100);
    expect(lineProgress({ diem: null, bac: [{ nguong: '0', diem: '10' }] })).toBeNull();
    expect(lineProgress({ diem: '0.0000', bac: [{ nguong: '0', diem: '0' }] })).toBeNull();

    const ranks = rankCards([
      header({ id: 'a', tongDiem: '8.0000' }),
      header({ id: 'b', duAnId: 'p2', tongDiem: '9.5000' }),
      header({ id: 'c', duAnId: 'p3', tongDiem: '8.0000' }),
      header({ id: 'd', duAnId: 'p4', tongDiem: null }),
      header({ id: 'e', tuNgay: '2026-09-01', denNgay: '2026-09-30', tongDiem: '1.0000' }),
    ]);
    expect([ranks.get('b'), ranks.get('a'), ranks.get('c'), ranks.get('d'), ranks.get('e')]).toEqual([{ hang: 1, tong: 3 }, { hang: 2, tong: 3 }, { hang: 2, tong: 3 }, undefined, { hang: 1, tong: 1 }]);

    expect(periodRange('THANG', '2026-02')).toEqual({ tuNgay: '2026-02-01', denNgay: '2026-02-28' });
    expect(periodRange('QUY', '2026-11')).toEqual({ tuNgay: '2026-10-01', denNgay: '2026-12-31' });
    expect(periodRange('NAM', '2026-05')).toEqual({ tuNgay: '2026-01-01', denNgay: '2026-12-31' });
    expect(periodRange('THANG', '2026-13')).toBeNull();
    expect([periodLabel(header({})), periodLabel(header({ loaiKy: 'QUY', tuNgay: '2026-10-01' })), periodLabel(header({ loaiKy: 'NAM', tuNgay: '2026-01-01' }))]).toEqual(['T10/2026', 'Q4/2026', '2026']);
  });

  it('xu hướng 6 kỳ: cùng đối tượng, cùng loại kỳ, không sau kỳ đang xem, 6 kỳ gần nhất cũ → mới', () => {
    const months = ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
    const cards = months.map((m, i) => header({ id: `m${i}`, tuNgay: `${m}-01`, denNgay: `${m}-28`, tongDiem: i === 4 ? null : `${i}.0000` }));
    cards.push(header({ id: 'khac', duAnId: 'p2', tuNgay: '2026-10-01' }), header({ id: 'quy', loaiKy: 'QUY', tuNgay: '2026-10-01' }));
    const series = trendSeries(cards, cards[7]!);
    expect(series.map((p) => p.id)).toEqual(['m2', 'm3', 'm4', 'm5', 'm6', 'm7']);
    expect(series.map((p) => p.diem)).toEqual([2, 3, null, 5, 6, 7]);
    expect(series.at(-1)).toMatchObject({ nhan: 'T10/2026', hienTai: true });
  });
});

describe('M18-2: màn hình', () => {
  it('đường dẫn và mục menu "Chỉ tiêu" chỉ hiện với người có quyền chỉ tiêu', () => {
    expect(parseRoute('#/chi-tieu')).toEqual({ page: 'chi-tieu', tab: 'bo' });
    expect(parseRoute('#/chi-tieu/thu-vien')).toEqual({ page: 'chi-tieu', tab: 'thu-vien' });
    expect(parseRoute('#/chi-tieu/la')).toEqual({ page: 'chi-tieu', tab: 'bo' });
    expect(parseRoute('#/chi-tieu/bo/c1')).toEqual({ page: 'bo-chi-tieu', id: 'c1' });
    const item = MENU.flatMap((g) => g.items).find((i) => i.id === 'chi-tieu')!;
    expect(item).toMatchObject({ label: 'Chỉ tiêu', pages: ['chi-tieu', 'bo-chi-tieu'] });
    const labels = (me: object) => visibleMenu(me).flatMap((g) => g.items.map((i) => i.label));
    expect(labels(BOARD)).toContain('Chỉ tiêu');
    expect(labels(CHIEF)).toContain('Chỉ tiêu');
    expect(labels(ENGINEER)).not.toContain('Chỉ tiêu');
  });

  it('bảng bộ chỉ tiêu: tổng điểm, xếp hạng trong kỳ, lọc loại kỳ; lập bộ từ mẫu gửi đúng kỳ', async () => {
    const { calls } = mockServer({
      '/api/toi': BOARD,
      '/api/chi-tieu/bo': [header({ id: 'c1', tongDiem: '7.5000' }), header({ id: 'c2', duAnId: 'p2', tenDoiTuong: 'DA-GL-02 Đường giả lập', tongDiem: '9.0000', trangThai: 'DA_DUYET' }), header({ id: 'c3', loaiKy: 'QUY', tenDoiTuong: 'DA-GL-01 quý', tuNgay: '2026-10-01', denNgay: '2026-12-31', tongDiem: null, trangThai: 'NHAP' })],
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/chi-tieu/mau': [{ id: 't1', ten: 'Mẫu dự án cầu giả lập', doiTuong: 'DU_AN', dangDung: true, dong: [] }],
      'POST /api/chi-tieu/bo': () => ({ status: 201, body: { ...detail(), id: 'c9' } }),
    });
    render(<KpiPage tab="bo" />);
    const table = await screen.findByRole('table', { name: 'Bộ chỉ tiêu' });
    const row1 = within(table).getByText('DA-GL-01 Cầu giả lập').closest('tr')!;
    expect(within(row1).getByText('7,5')).toBeInTheDocument();
    expect(within(row1).getByText('2/2')).toBeInTheDocument();
    expect(within(row1).getByText('Chờ duyệt')).toBeInTheDocument();
    expect(within(within(table).getByText('DA-GL-02 Đường giả lập').closest('tr')!).getByText('1/2')).toBeInTheDocument();
    expect(within(within(table).getByText('DA-GL-01 quý').closest('tr')!).getAllByText('—').length).toBe(2);
    fireEvent.change(screen.getByLabelText('Loại kỳ'), { target: { value: 'QUY' } });
    expect(screen.queryByText('DA-GL-01 Cầu giả lập')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lập bộ chỉ tiêu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập bộ chỉ tiêu' });
    fireEvent.change(within(dialog).getByLabelText(/Dự án/), { target: { value: 'p1' } });
    fireEvent.change(within(dialog).getByLabelText('Loại kỳ'), { target: { value: 'QUY' } });
    fireEvent.change(within(dialog).getByLabelText('Tháng trong kỳ'), { target: { value: '2026-11' } });
    await within(dialog).findByRole('option', { name: 'Mẫu dự án cầu giả lập' });
    fireEvent.change(within(dialog).getByLabelText('Lấy dòng từ mẫu'), { target: { value: 't1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập bộ' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/bo')).toEqual([{ doiTuong: 'DU_AN', duAnId: 'p1', loaiKy: 'QUY', tuNgay: '2026-10-01', denNgay: '2026-12-31', mauId: 't1' }]));
  });

  it('chi tiết bộ chờ duyệt: bấm giá trị ra bản ghi gốc có đường dẫn; thanh mức đạt; điều chỉnh bắt buộc lý do; trả lại bắt buộc lý do; xu hướng', async () => {
    const { calls } = mockServer({
      '/api/chi-tieu/bo/c1': detail(),
      '/api/chi-tieu/bo': [header({ id: 'c0', tuNgay: '2026-09-01', denNgay: '2026-09-30', tongDiem: '6.0000', trangThai: 'DA_DUYET' }), header({ id: 'c1' })],
      '/api/chi-tieu/bo/c1/dong/l1/ban-ghi': { maChiTieu: 'THU_TIEN_KY', banChup: true, banGhi: [{ loai: 'BUT_TOAN_THU', id: 'ct1', nhan: 'Thu PT-01 — hợp đồng HĐ-GL', ngay: '2026-10-15', giaTri: '60000000', duongDan: 'hop-dong/hd1' }], ghiChu: null },
      'POST /api/chi-tieu/bo/c1/dong/l1/dieu-chinh': () => ({ status: 201, body: detail() }),
      'POST /api/chi-tieu/bo/c1/tra-lai': () => ({ status: 201, body: detail({ trangThai: 'DANG_THEO_DOI' }) }),
    });
    render(<KpiCardPage id="c1" me={BOARD} />);
    expect(await screen.findByRole('heading', { name: /Bộ chỉ tiêu DA-GL-01 Cầu giả lập — T10\/2026/ })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Đạt 50% điểm tối đa của bảng bậc' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /Xu hướng tổng điểm 2 kỳ: T9\/2026 6, T10\/2026 7,5/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '60.000.000 đồng' }));
    const recs = await screen.findByRole('dialog', { name: 'Bản ghi gốc — Tiền thực thu trong kỳ' });
    expect(within(recs).getByRole('link', { name: 'Thu PT-01 — hợp đồng HĐ-GL' })).toHaveAttribute('href', '#/hop-dong/hd1');
    expect(within(recs).getByText(/Danh sách đã chụp lúc chốt kỳ/)).toBeInTheDocument();
    fireEvent.click(within(recs).getByRole('button', { name: /Đóng/ }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Điều chỉnh' })[0]!);
    const adjust = await screen.findByRole('dialog', { name: 'Điều chỉnh — Tiền thực thu trong kỳ' });
    expect(within(adjust).getByText(/Số máy tính giữ nguyên bên cạnh: 60.000.000 đồng/)).toBeInTheDocument();
    fireEvent.change(within(adjust).getByLabelText(/Giá trị/), { target: { value: '55.000.000' } });
    fireEvent.click(within(adjust).getByRole('button', { name: 'Ghi' }));
    expect(await within(adjust).findByRole('alert')).toHaveTextContent('Phải ghi lý do điều chỉnh.');
    fireEvent.change(within(adjust).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Trừ khoản thu nhầm (giả lập)' } });
    fireEvent.click(within(adjust).getByRole('button', { name: 'Ghi' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/bo/c1/dong/l1/dieu-chinh')).toEqual([{ giaTri: '55000000', lyDo: 'Trừ khoản thu nhầm (giả lập)' }]));

    fireEvent.click(await screen.findByRole('button', { name: 'Trả lại' }));
    const back = await screen.findByRole('dialog', { name: 'Trả lại bộ chỉ tiêu' });
    fireEvent.click(within(back).getByRole('button', { name: 'Trả lại' }));
    expect(await within(back).findByRole('alert')).toHaveTextContent('Phải ghi lý do trả lại.');
    fireEvent.change(within(back).getByLabelText(/Lý do/), { target: { value: 'Thiếu minh chứng (giả lập)' } });
    fireEvent.click(within(back).getByRole('button', { name: 'Trả lại' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/bo/c1/tra-lai')).toEqual([{ lyDo: 'Thiếu minh chứng (giả lập)' }]));
  });

  it('chỉ huy trưởng: giá trị tiền bị che, không có nút điều chỉnh; bộ đang theo dõi không có nút duyệt', async () => {
    mockServer({
      '/api/chi-tieu/bo/c1': detail({ trangThai: 'DANG_THEO_DOI', dong: [line({ biChe: true, giaTri: null, giaTriMayTinh: null, mucTieu: null })] }),
      '/api/chi-tieu/bo': [],
    });
    render(<KpiCardPage id="c1" me={CHIEF} />);
    expect(await screen.findByRole('button', { name: 'Bị che' })).toBeInTheDocument();
    expect(screen.getByText('Tổng điểm (tạm tính)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Điều chỉnh' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chốt kỳ' })).not.toBeInTheDocument(); // không có KPI_LAP
    expect(screen.getByText('Chưa đủ hai kỳ cùng loại để vẽ xu hướng.')).toBeInTheDocument();
  });

  it('thư viện chỉ đọc mô tả cách tính; mẫu trống có lời nhắc không có mẫu mặc định', async () => {
    mockServer({
      '/api/toi': BOARD,
      '/api/chi-tieu/thu-vien': { chiTieu: [{ ma: 'VUOT_DINH_MUC', ten: 'Xuất vượt định mức mức 2', donVi: 'SO_LUONG', chieuTot: 'THAP_TOT', apDung: ['DU_AN'], nguon: 'TU_DONG', coHam: true, moTa: 'Đếm phiếu xuất đã ghi sổ trong kỳ có dòng vượt định mức mức 2.', quyenXemTien: null, dangDung: true }], ghiChu: 'Chỉ tiêu tự động tính từ số liệu của phân hệ gốc.' },
      '/api/chi-tieu/mau': [],
    });
    const { unmount } = render(<KpiPage tab="thu-vien" />);
    const table = await screen.findByRole('table', { name: 'Thư viện chỉ tiêu' });
    expect(within(table).getByText('Đếm phiếu xuất đã ghi sổ trong kỳ có dòng vượt định mức mức 2.')).toBeInTheDocument();
    expect(within(table).getByText('Thấp là tốt')).toBeInTheDocument();
    // M18-2b: người có KPI_LAP chỉ có thêm nút thêm chỉ tiêu nhập tay; bảng vẫn chỉ đọc.
    expect((await screen.findAllByRole('button')).map((b) => b.textContent)).toEqual(['Thêm chỉ tiêu nhập tay']);
    unmount();
    render(<KpiPage tab="mau" />);
    expect(await screen.findByText('Chưa có mẫu bộ chỉ tiêu nào.')).toBeInTheDocument();
  });
});
