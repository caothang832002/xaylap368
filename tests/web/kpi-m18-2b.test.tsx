// M18-2b (docs/51 mục M18.6): phần còn lại của màn hình Chỉ tiêu — sửa dòng bộ (chỉ tiêu, mục tiêu, trọng số, bảng bậc), lập/sửa/thôi
// dùng mẫu, thêm chỉ tiêu nhập tay, lập bộ đơn vị, ô "Chỉ tiêu kỳ này" ở tổng quan lãnh đạo. Dữ liệu giả lập; số và quyền do máy chủ quyết
// (kiểm thử máy chủ tests/server/kpi-m18-2b.test.ts).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { draftWeightTotal, parsePointInput, parseWeightPercent, readDrafts, selectableKpis, toDrafts, valueToInput, type KpiCardDetail, type KpiLibraryItem, type KpiLine } from '../../app/web/src/kpi/model';
import { KpiCurrentPanel } from '../../app/web/src/pages/KpiEditors';
import { KpiCardPage, KpiPage } from '../../app/web/src/pages/KpiPage';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[], duAnId: string | null = null) => ({ vaiTro, duAnId, quyen });
const BOARD = { id: 'u-board', hoTen: 'Ban giám đốc giả lập', vaiTro: [role('BAN_GIAM_DOC', ['KPI_XEM', 'KPI_LAP', 'KPI_DIEU_CHINH'])], quyenCapRieng: [] };
const CHIEF = { id: 'u-chief', hoTen: 'Chỉ huy trưởng giả lập', vaiTro: [role('CHI_HUY_TRUONG', ['KPI_XEM', 'DU_AN_XEM'], 'p1')], quyenCapRieng: [] };

const lib = (change: Partial<KpiLibraryItem>): KpiLibraryItem => ({ ma: 'NHAT_KY_DUNG_HAN', ten: 'Nhật ký xác nhận đúng hạn', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', apDung: ['DU_AN'], nguon: 'TU_DONG', coHam: true, moTa: null, quyenXemTien: null, dangDung: true, ...change });
const LIBRARY: KpiLibraryItem[] = [
  lib({}),
  lib({ ma: 'THU_TIEN_KY', ten: 'Tiền thực thu trong kỳ', donVi: 'DONG', quyenXemTien: 'DONG_TIEN_XEM' }),
  lib({ ma: 'HO_SO_GL', ten: 'Hồ sơ đúng hạn (giả lập)', apDung: ['DU_AN', 'DON_VI'], nguon: 'NHAP_TAY', coHam: false }),
  lib({ ma: 'CU_GL', ten: 'Chỉ tiêu cũ (giả lập)', apDung: ['DON_VI'], nguon: 'NHAP_TAY', coHam: false, dangDung: false }),
];
const unitOf = (code: string) => LIBRARY.find((k) => k.ma === code)?.donVi ?? null;

const line = (change: Partial<KpiLine>): KpiLine => ({
  id: 'l1', thuTu: 1, maChiTieu: 'NHAT_KY_DUNG_HAN', tenChiTieu: 'Nhật ký xác nhận đúng hạn', donVi: 'PHAN_VAN', chieuTot: 'CAO_TOT', nguon: 'TU_DONG', mucTieu: '9250', trongSoPhanVan: 6000,
  bac: [{ nguong: '9000', diem: '10' }, { nguong: '5000', diem: '5' }], giaTri: '8000', giaTriMayTinh: '8000', giaTriNhapTay: null, minhChung: null, giaTriDieuChinh: null, lyDoDieuChinh: null,
  nguoiDieuChinh: null, biChe: false, diem: '5.0000', tinhLuc: '2026-11-30T02:00:00.000Z', ghiChu: null, chuThichSauChot: null, ...change,
});
const card = (change: Partial<KpiCardDetail> = {}): KpiCardDetail => ({
  id: 'c1', doiTuong: 'DU_AN', duAnId: 'p1', donViId: null, tenDoiTuong: 'DA-GL-01 Cầu giả lập', loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30', trangThai: 'NHAP', ghiChu: null,
  chotLuc: null, duyetLuc: null, lyDoTraLai: null, tongDiem: '3.0000', nguoiLap: 'Ban giám đốc giả lập', nguoiChot: null, nguoiDuyet: null, tongTrongSoPhanVan: 6000, dong: [line({})], cachTinh: 'Cách tính giả lập.', ...change,
});
const sent = (calls: { method: string; url: string; body: unknown }[], method: string, url: string) => calls.filter((c) => c.method === method && c.url === url).map((c) => JSON.parse(String(c.body ?? '{}')));

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M18-2b: hàm thuần sửa dòng', () => {
  it('đọc trọng số %, điểm, điền sẵn giá trị; dòng đã có → dòng đang sửa → dữ liệu gửi máy chủ', () => {
    expect([parseWeightPercent('25'), parseWeightPercent('12,5'), parseWeightPercent('33.33%'), parseWeightPercent('100')]).toEqual([2500, 1250, 3333, 10_000]);
    expect([parseWeightPercent('0'), parseWeightPercent('101'), parseWeightPercent('1,234'), parseWeightPercent('')]).toEqual([null, null, null, null]);
    expect([parsePointInput('7,5'), parsePointInput('10'), parsePointInput('0.1250'), parsePointInput('-1'), parsePointInput('1,23456')]).toEqual(['7.5', '10', '0.1250', null, null]);
    expect([valueToInput('PHAN_VAN', '9250'), valueToInput('PHAN_VAN', '-7000'), valueToInput('PHAN_VAN', '1234'), valueToInput('DONG', '50000000'), valueToInput('DONG', null)]).toEqual(['92,5', '-70', '12,34', '50000000', '']);

    const drafts = toDrafts([{ maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: '9250', trongSoPhanVan: 6000, bac: [{ nguong: '9000', diem: '10.0000' }, { nguong: '5000', diem: '7.5' }] }], unitOf);
    expect(drafts).toEqual([{ maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: '92,5', trongSo: '60', bac: [{ nguong: '90', diem: '10' }, { nguong: '50', diem: '7,5' }] }]);
    expect(readDrafts(drafts, unitOf)).toEqual({ dong: [{ maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: '9250', trongSoPhanVan: 6000, bac: [{ nguong: '9000', diem: '10' }, { nguong: '5000', diem: '7.5' }] }], loi: [] });
    expect(draftWeightTotal([...drafts, { maChiTieu: 'THU_TIEN_KY', mucTieu: '', trongSo: '40', bac: [] }])).toBe(10_000);

    const bad = readDrafts([{ maChiTieu: '', mucTieu: 'abc', trongSo: '0', bac: [] }, { maChiTieu: 'THU_TIEN_KY', mucTieu: '1.000.000', trongSo: '40', bac: [{ nguong: '12,5', diem: 'x' }] }], unitOf);
    expect(bad.loi).toEqual([
      'Dòng 1: chưa chọn chỉ tiêu.',
      'Dòng 1: mục tiêu chưa đúng dạng số.',
      'Dòng 1: trọng số là phần trăm từ 0,01 đến 100.',
      'Dòng 1: phải có ít nhất một bậc chấm điểm (phần mềm không có bảng bậc mặc định).',
      'Dòng 2, bậc 1: ngưỡng chưa đúng dạng số.',
      'Dòng 2, bậc 1: điểm là số không âm, tối đa 4 chữ số lẻ.',
    ]);
    expect(bad.dong[1]).toMatchObject({ mucTieu: '1000000', trongSoPhanVan: 4000 });

    // Chọn được: áp cho đối tượng; tự động phải có hàm; nhập tay phải đang dùng.
    expect(selectableKpis(LIBRARY, 'DU_AN').map((k) => k.ma)).toEqual(['NHAT_KY_DUNG_HAN', 'THU_TIEN_KY', 'HO_SO_GL']);
    expect(selectableKpis(LIBRARY, 'DON_VI').map((k) => k.ma)).toEqual(['HO_SO_GL']);
  });
});

describe('M18-2b: màn hình', () => {
  it('sửa dòng bộ nháp: điền sẵn theo % , thêm dòng và bậc, báo lỗi trước khi gửi, gửi đúng phần vạn', async () => {
    const { calls } = mockServer({
      '/api/chi-tieu/bo/c1': card(),
      '/api/chi-tieu/bo': [],
      '/api/chi-tieu/thu-vien': { chiTieu: LIBRARY, ghiChu: '' },
      'PUT /api/chi-tieu/bo/c1/dong': () => ({ body: card({ tongTrongSoPhanVan: 10_000 }) }),
    });
    render(<KpiCardPage id="c1" me={BOARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa dòng' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa dòng bộ chỉ tiêu' });
    expect(within(dialog).getByLabelText(/Mục tiêu dòng 1/)).toHaveValue('92,5');
    expect(within(dialog).getByLabelText(/Trọng số dòng 1/)).toHaveValue('60');
    expect(within(dialog).getByLabelText(/Ngưỡng bậc 2 dòng 1/)).toHaveValue('50');
    expect(within(dialog).getByText(/Tổng trọng số: 60%/)).toBeInTheDocument();
    // Chỉ tiêu đã thôi dùng / chỉ áp cho đơn vị không có trong danh sách chọn.
    expect(within(within(dialog).getByLabelText(/Chỉ tiêu dòng 1/)).queryByRole('option', { name: /Chỉ tiêu cũ/ })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm dòng' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi các dòng' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Dòng 2: chưa chọn chỉ tiêu.');
    fireEvent.change(within(dialog).getByLabelText(/Chỉ tiêu dòng 2/), { target: { value: 'THU_TIEN_KY' } });
    fireEvent.change(within(dialog).getByLabelText(/Mục tiêu dòng 2/), { target: { value: '50.000.000' } });
    fireEvent.change(within(dialog).getByLabelText(/Trọng số dòng 2/), { target: { value: '40' } });
    fireEvent.change(within(dialog).getByLabelText(/Ngưỡng bậc 1 dòng 2/), { target: { value: '50.000.000' } });
    fireEvent.change(within(dialog).getByLabelText(/Điểm bậc 1 dòng 2/), { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm bậc dòng 2' }));
    fireEvent.change(within(dialog).getByLabelText(/Ngưỡng bậc 2 dòng 2/), { target: { value: '0' } });
    fireEvent.change(within(dialog).getByLabelText(/Điểm bậc 2 dòng 2/), { target: { value: '2,5' } });
    expect(within(dialog).getByText('Tổng trọng số: 100%')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi các dòng' }));
    await vi.waitFor(() =>
      expect(sent(calls, 'PUT', '/api/chi-tieu/bo/c1/dong')).toEqual([
        {
          dong: [
            { maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: '9250', trongSoPhanVan: 6000, bac: [{ nguong: '9000', diem: '10' }, { nguong: '5000', diem: '5' }] },
            { maChiTieu: 'THU_TIEN_KY', mucTieu: '50000000', trongSoPhanVan: 4000, bac: [{ nguong: '50000000', diem: '10' }, { nguong: '0', diem: '2.5' }] },
          ],
        },
      ]),
    );
  });

  it('bộ đang theo dõi phải đủ 100% mới ghi; có dòng bị che tiền thì không sửa dòng; chỉ huy trưởng không có nút sửa dòng', async () => {
    const { calls } = mockServer({
      '/api/chi-tieu/bo/c1': card({ trangThai: 'DANG_THEO_DOI', tongTrongSoPhanVan: 6000 }),
      '/api/chi-tieu/bo': [],
      '/api/chi-tieu/thu-vien': { chiTieu: LIBRARY, ghiChu: '' },
    });
    const { unmount } = render(<KpiCardPage id="c1" me={BOARD} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sửa dòng' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sửa dòng bộ chỉ tiêu' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ghi các dòng' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bộ đang theo dõi: tổng trọng số phải đúng 100%.');
    expect(sent(calls, 'PUT', '/api/chi-tieu/bo/c1/dong')).toEqual([]);
    unmount();

    mockServer({ '/api/chi-tieu/bo/c1': card({ dong: [line({ biChe: true, mucTieu: null, bac: [{ nguong: null, diem: '10' }] })] }), '/api/chi-tieu/bo': [] });
    const second = render(<KpiCardPage id="c1" me={BOARD} />);
    expect(await screen.findByText(/không được xem số tiền nên không sửa dòng/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sửa dòng' })).not.toBeInTheDocument();
    second.unmount();

    mockServer({ '/api/chi-tieu/bo/c1': card(), '/api/chi-tieu/bo': [] });
    render(<KpiCardPage id="c1" me={CHIEF} />);
    expect(await screen.findByRole('heading', { name: /Bộ chỉ tiêu DA-GL-01/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sửa dòng' })).not.toBeInTheDocument();
  });

  it('mẫu: lập mẫu đơn vị, sửa, thôi dùng gửi đúng dữ liệu', async () => {
    const tpl = { id: 't1', ten: 'Mẫu dự án giả lập', doiTuong: 'DU_AN' as const, dangDung: true, dong: [{ maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: null, trongSoPhanVan: 10_000, bac: [{ nguong: '9000', diem: '10' }] }] };
    const { calls } = mockServer({
      '/api/toi': BOARD,
      '/api/chi-tieu/mau': [tpl],
      '/api/chi-tieu/thu-vien': { chiTieu: LIBRARY, ghiChu: '' },
      'POST /api/chi-tieu/mau': () => ({ status: 201, body: { ...tpl, id: 't2' } }),
      'PUT /api/chi-tieu/mau/t1': () => ({ body: tpl }),
    });
    render(<KpiPage tab="mau" />);
    const table = await screen.findByRole('table', { name: 'Dòng của mẫu Mẫu dự án giả lập' });
    expect(await within(table).findByText('ngưỡng 90,00%: 10 điểm')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Thôi dùng' }));
    await vi.waitFor(() => expect(sent(calls, 'PUT', '/api/chi-tieu/mau/t1')).toEqual([{ ten: 'Mẫu dự án giả lập', doiTuong: 'DU_AN', dangDung: false, dong: tpl.dong }]));

    fireEvent.click(screen.getByRole('button', { name: 'Sửa mẫu Mẫu dự án giả lập' }));
    const edit = await screen.findByRole('dialog', { name: 'Sửa mẫu — Mẫu dự án giả lập' });
    expect(within(edit).getByLabelText(/Ngưỡng bậc 1 dòng 1/)).toHaveValue('90');
    fireEvent.change(within(edit).getByLabelText(/Tên mẫu/), { target: { value: 'Mẫu dự án giả lập (sửa)' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Ghi mẫu' }));
    await vi.waitFor(() => expect(sent(calls, 'PUT', '/api/chi-tieu/mau/t1').at(-1)).toMatchObject({ ten: 'Mẫu dự án giả lập (sửa)', dangDung: true, dong: [{ maChiTieu: 'NHAT_KY_DUNG_HAN', mucTieu: null, trongSoPhanVan: 10_000, bac: [{ nguong: '9000', diem: '10' }] }] }));

    fireEvent.click(await screen.findByRole('button', { name: 'Lập mẫu' }));
    const create = await screen.findByRole('dialog', { name: 'Lập mẫu bộ chỉ tiêu' });
    fireEvent.click(within(create).getByRole('button', { name: 'Ghi mẫu' }));
    expect(await within(create).findByRole('alert')).toHaveTextContent('Phải đặt tên mẫu.');
    fireEvent.change(within(create).getByLabelText(/Tên mẫu/), { target: { value: 'Mẫu phòng ban giả lập' } });
    fireEvent.change(within(create).getByLabelText('Đối tượng'), { target: { value: 'DON_VI' } });
    expect(within(within(create).getByLabelText(/Chỉ tiêu dòng 1/)).queryByRole('option', { name: /Nhật ký/ })).not.toBeInTheDocument();
    fireEvent.change(within(create).getByLabelText(/Chỉ tiêu dòng 1/), { target: { value: 'HO_SO_GL' } });
    fireEvent.change(within(create).getByLabelText(/Trọng số dòng 1/), { target: { value: '100' } });
    fireEvent.change(within(create).getByLabelText(/Ngưỡng bậc 1 dòng 1/), { target: { value: '95' } });
    fireEvent.change(within(create).getByLabelText(/Điểm bậc 1 dòng 1/), { target: { value: '10' } });
    fireEvent.click(within(create).getByRole('button', { name: 'Ghi mẫu' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/mau')).toEqual([{ ten: 'Mẫu phòng ban giả lập', doiTuong: 'DON_VI', dangDung: true, dong: [{ maChiTieu: 'HO_SO_GL', mucTieu: null, trongSoPhanVan: 10_000, bac: [{ nguong: '9500', diem: '10' }] }] }]));
  });

  it('thư viện: thêm chỉ tiêu nhập tay (mã viết hoa, chọn đối tượng); lập bộ đơn vị gửi đơn vị và mẫu đơn vị', async () => {
    const { calls } = mockServer({
      '/api/toi': BOARD,
      '/api/chi-tieu/thu-vien': { chiTieu: LIBRARY, ghiChu: 'Ghi chú giả lập.' },
      'POST /api/chi-tieu/dinh-nghia': () => ({ status: 201, body: { id: 'd1', ma: 'HO_SO_MOI' } }),
      '/api/chi-tieu/bo': [],
      '/api/du-an': [{ id: 'p1', code: 'DA-GL-01', name: 'Cầu giả lập' }],
      '/api/don-vi': [{ id: 'u1', code: 'PKH', name: 'Phòng kế hoạch giả lập' }],
      '/api/chi-tieu/mau': [{ id: 't1', ten: 'Mẫu dự án giả lập', doiTuong: 'DU_AN', dangDung: true, dong: [] }, { id: 't2', ten: 'Mẫu phòng ban giả lập', doiTuong: 'DON_VI', dangDung: true, dong: [] }],
      'POST /api/chi-tieu/bo': () => ({ status: 201, body: { ...card(), id: 'c9' } }),
    });
    const first = render(<KpiPage tab="thu-vien" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm chỉ tiêu nhập tay' }));
    const add = await screen.findByRole('dialog', { name: 'Thêm chỉ tiêu nhập tay' });
    fireEvent.change(within(add).getByLabelText(/Mã chỉ tiêu/), { target: { value: 'hồ sơ' } });
    fireEvent.change(within(add).getByLabelText(/Tên chỉ tiêu/), { target: { value: 'Hồ sơ mới (giả lập)' } });
    fireEvent.click(within(add).getByRole('button', { name: 'Thêm chỉ tiêu' }));
    expect(await within(add).findByRole('alert')).toHaveTextContent('Mã chỉ tiêu viết hoa không dấu');
    fireEvent.change(within(add).getByLabelText(/Mã chỉ tiêu/), { target: { value: 'ho_so_moi' } });
    fireEvent.change(within(add).getByLabelText('Chiều tốt'), { target: { value: 'THAP_TOT' } });
    fireEvent.change(within(add).getByLabelText('Đơn vị'), { target: { value: 'NGAY' } });
    fireEvent.click(within(add).getByLabelText('Áp cho dự án'));
    fireEvent.click(within(add).getByRole('button', { name: 'Thêm chỉ tiêu' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/dinh-nghia')).toEqual([{ ma: 'HO_SO_MOI', ten: 'Hồ sơ mới (giả lập)', donVi: 'NGAY', chieuTot: 'THAP_TOT', apDung: ['DON_VI'], moTa: null }]));
    first.unmount();

    render(<KpiPage tab="bo" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Lập bộ chỉ tiêu' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lập bộ chỉ tiêu' });
    fireEvent.change(within(dialog).getByLabelText('Đối tượng'), { target: { value: 'DON_VI' } });
    await within(dialog).findByRole('option', { name: 'PKH – Phòng kế hoạch giả lập' });
    fireEvent.change(within(dialog).getByLabelText(/^Đơn vị/), { target: { value: 'u1' } });
    fireEvent.change(within(dialog).getByLabelText('Tháng trong kỳ'), { target: { value: '2026-11' } });
    expect(within(dialog).queryByRole('option', { name: 'Mẫu dự án giả lập' })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Lấy dòng từ mẫu'), { target: { value: 't2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập bộ' }));
    await vi.waitFor(() => expect(sent(calls, 'POST', '/api/chi-tieu/bo')).toEqual([{ doiTuong: 'DON_VI', donViId: 'u1', loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30', mauId: 't2' }]));
  });

  it('ô "Chỉ tiêu kỳ này" ở tổng quan: điểm bấm ra chi tiết bộ; không có bộ hoặc không có quyền thì không hiện gì', async () => {
    mockServer({
      '/api/chi-tieu/ky-nay': {
        ngay: '2026-11-30',
        duAn: [
          { duAnId: 'p1', tenDuAn: 'DA-GL-01 — Cầu giả lập', boId: 'c1', loaiKy: 'THANG', tuNgay: '2026-11-01', denNgay: '2026-11-30', trangThai: 'DANG_THEO_DOI', tongDiem: '7.2500', soChiTieu: 3 },
          { duAnId: 'p2', tenDuAn: 'DA-GL-02 — Đường giả lập', boId: 'c2', loaiKy: 'QUY', tuNgay: '2026-10-01', denNgay: '2026-12-31', trangThai: 'NHAP', tongDiem: null, soChiTieu: 0 },
        ],
      },
    });
    const first = render(<KpiCurrentPanel />);
    const table = await screen.findByRole('table', { name: 'Chỉ tiêu kỳ này theo dự án' });
    const row = within(table).getByText('DA-GL-01 — Cầu giả lập').closest('tr')!;
    expect(within(row).getByRole('link', { name: '7,25' })).toHaveAttribute('href', '#/chi-tieu/bo/c1');
    expect(within(row).getByText('Đang theo dõi')).toBeInTheDocument();
    expect(within(within(table).getByText('DA-GL-02 — Đường giả lập').closest('tr')!).getByRole('link', { name: '—' })).toHaveAttribute('href', '#/chi-tieu/bo/c2');
    first.unmount();

    mockServer({ '/api/chi-tieu/ky-nay': { ngay: '2026-11-30', duAn: [] } });
    const { container } = render(<KpiCurrentPanel />);
    await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
