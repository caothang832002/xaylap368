// M32-11 (docs/67 mục 6.11): màn hình — hàng "Kế hoạch nghiệm thu" theo tháng ở lưới kế hoạch sản lượng (dòng chung dự án) và khối
// "Kế hoạch năm" ở cơ hội dự thầu khi trạng thái thuộc danh sách dự kiến trúng. Máy chủ đã có kiểm thử số (tests/server/report-annual-plan-m32-11.test.ts).
// Dữ liệu giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { annualPlanPayload, showAnnualPlan, type BidDetail } from '../../app/web/src/bidding/model';
import { ACCEPTANCE_ROW_KEY, addGridRow, buildPlanGrid, gridToLines, type PlanLine } from '../../app/web/src/output/model';
import { BidDetailPage } from '../../app/web/src/pages/BidsPage';
import { mockServer } from './helpers';

const BOQ1 = '11111111-1111-4111-8111-111111111111';
const line = (change: Partial<PlanLine>): PlanLine => ({
  id: 'l1', thang: 1, hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung toàn dự án', dongBoqKey: null, maDongBoq: null, noiDungDongBoq: null, donVi: null,
  khoiLuong: null, giaTri: '0', giaTriTuTinh: false, keHoachNghiemThu: '0', toDoiId: null, ghiChu: null, ...change,
});

beforeEach(() => setToken('tok'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M32-11: lưới kế hoạch nghiệm thu (hàm thuần)', () => {
  it('hàng nghiệm thu luôn ở cuối, cộng nghiệm thu của mọi dòng trong tháng; dòng chung chỉ mang nghiệm thu không hiện thành ô sản lượng', () => {
    const grid = buildPlanGrid([
      line({ id: 'a', thang: 3, dongBoqKey: BOQ1, maDongBoq: 'B.01', noiDungDongBoq: 'Đắp nền giả lập', donVi: 'm3', khoiLuong: '60.0000', giaTri: '60000000', giaTriTuTinh: true }),
      line({ id: 'b', thang: 6, giaTri: '20000000', keHoachNghiemThu: '50000000' }),
      line({ id: 'c', thang: 9, giaTri: '0', keHoachNghiemThu: '30000000' }),
    ]);
    expect(grid.rows.map((r) => [r.key, r.o])).toEqual([
      [`boq:${BOQ1}`, { 3: '60' }],
      ['hm:', { 6: '20.000.000' }],
      [ACCEPTANCE_ROW_KEY, { 6: '50.000.000', 9: '30.000.000' }],
    ]);
    // Thêm hàng mới chèn trước hàng nghiệm thu.
    const added = addGridRow(grid.rows, { lineKey: '22222222-2222-4222-8222-222222222222', code: 'B.02', description: 'Cấp phối giả lập', unit: 'm3', wbsNodeId: null });
    expect(added.at(-1)!.key).toBe(ACCEPTANCE_ROW_KEY);
  });

  it('lưu lưới: nghiệm thu gắn vào dòng chung cùng tháng, tháng chưa có dòng chung thì thêm dòng giá trị 0; ô sai báo lỗi tiếng Việt', () => {
    const grid = buildPlanGrid([line({ id: 'b', thang: 6, giaTri: '20000000', keHoachNghiemThu: '50000000' }), line({ id: 'c', thang: 9, keHoachNghiemThu: '30000000' })]);
    expect(gridToLines(grid.rows)).toEqual({
      dong: [
        { thang: 6, hangMucId: null, dongBoqKey: null, giaTri: '20000000', keHoachNghiemThu: '50000000', toDoiId: null, ghiChu: null },
        { thang: 9, hangMucId: null, dongBoqKey: null, giaTri: '0', keHoachNghiemThu: '30000000', toDoiId: null, ghiChu: null },
      ],
      loi: [],
    });
    const rows = grid.rows.map((r) => (r.key === ACCEPTANCE_ROW_KEY ? { ...r, o: { ...r.o, 11: '1,5' } } : r));
    expect(gridToLines(rows).loi[0]).toMatch(/^Kế hoạch nghiệm thu .*tháng 11: .*số nguyên đồng/);
    // Xóa ô nghiệm thu (để trống hoặc 0) thì không gửi nghiệm thu nữa.
    const cleared = grid.rows.map((r) => (r.key === ACCEPTANCE_ROW_KEY ? { ...r, o: { 6: '', 9: '0' } } : r));
    expect(gridToLines(cleared).dong).toEqual([{ thang: 6, hangMucId: null, dongBoqKey: null, giaTri: '20000000', toDoiId: null, ghiChu: null }]);
  });
});

describe('M32-11: kế hoạch năm của cơ hội dự thầu', () => {
  it('hàm thuần: hiện khi trạng thái thuộc danh sách dự kiến trúng hoặc đã có kế hoạch; ô nhập → thân lệnh, lỗi tiếng Việt', () => {
    expect(showAnnualPlan('DA_NOP', ['DA_NOP'], false)).toBe(true);
    expect(showAnnualPlan('THEO_DOI', ['DA_NOP'], false)).toBe(false);
    expect(showAnnualPlan('THEO_DOI', ['DA_NOP'], true)).toBe(true);
    expect(annualPlanPayload({ nam: '2026', sanLuong: '1.500.000.000', nghiemThu: '' })).toEqual({ nam: 2026, sanLuong: '1500000000', nghiemThu: null });
    expect(annualPlanPayload({ nam: '', sanLuong: '', nghiemThu: '' })).toEqual({ nam: null, sanLuong: null, nghiemThu: null });
    expect(() => annualPlanPayload({ nam: '', sanLuong: '5', nghiemThu: '' })).toThrow('Phải ghi năm kế hoạch');
    expect(() => annualPlanPayload({ nam: '26', sanLuong: '', nghiemThu: '' })).toThrow('4 chữ số');
    expect(() => annualPlanPayload({ nam: '2026', sanLuong: '1,5', nghiemThu: '' })).toThrow('số nguyên đồng');
  });

  const PLANNER = { id: 'u-kh', vaiTro: [{ vaiTro: 'PHONG_KE_HOACH', duAnId: null, quyen: ['DAU_THAU_XEM', 'DAU_THAU_SUA'] }], quyenCapRieng: [] };
  const detail = (change: Partial<BidDetail> = {}): BidDetail => ({
    id: 'b1', ma: 'CH-01', tenGoiThau: 'Gói thầu giả lập số 1', tenDuAn: null, benMoiThau: null, nguonVon: null, giaGoiThau: '95000000000',
    hanNop: '2026-12-02T02:00:00.000Z', ngayDongThau: '2026-12-02T00:00:00.000Z', trangThai: 'DA_NOP', tenTrangThai: 'Đã nộp', giaTrung: null, ngayQuyetDinh: null, duAnId: null,
    nguonTin: null, hinhThucLuaChon: null, loaiHopDong: null, ngayPhatHanh: null, moThauLuc: null, hieuLucHoSoNgay: null, baoDamDuThau: null, baoDamHieuLucNgay: null, baoLanhPhaiConHanToi: null,
    yeuCau: { hopDongTuongTu: null, doanhThuBinhQuan: null, soNamDoanhThu: null, chungChi: [], nhanSu: [], thietBi: [], ghiChu: null },
    lienDanh: [], nguoiPhuTrachId: null, ghiChuTrinh: null, lyDoDong: null, ketQua: null, phienDuyet: null, baoLanh: [], lamRo: [], hoSoNop: [], chuyenDuAn: null, keHoachNam: null,
    ...change,
  } as BidDetail);

  it('người có DAU_THAU_SUA ghi kế hoạch năm ở cơ hội đã nộp; gửi đúng thân lệnh; cơ hội đang theo dõi (ngoài cấu hình) không hiện khối', async () => {
    let current = detail();
    const { calls } = mockServer({
      '/api/toi': PLANNER,
      '/api/dau-thau/co-hoi/b1': () => ({ body: current }),
      '/api/dau-thau/co-hoi/b1/doi-chieu-nang-luc': { loc: { moTaTieuChi: 'Tiêu chí giả lập.', congTrinh: [], congTrinhKhongDat: [], chungChi: { conHan: [], canThay: [] }, nhanSu: { conHan: [], canThay: [] }, thietBi: { conHan: [], canThay: [] } }, canhBao: [] },
      '/api/dau-thau/co-hoi/b1/gia-du-thau': { ghiChuCachTinh: '', giaDuThau: [] },
      '/api/cau-hinh-dau-thau': { mocNhacHanNop: [7, 3, 1], lyDoTruot: [] },
      '/api/cau-hinh-nang-luc': { loaiCongTrinh: [], loaiChungChi: [] },
      '/api/luong-duyet': { lanTrinh: [] },
      '/api/bao-cao/cau-hinh': { keHoachSxkd: { trangThaiCoHoiDuKien: ['DA_NOP'] } },
      'PUT /api/dau-thau/co-hoi/b1/ke-hoach-nam': () => {
        current = detail({ keHoachNam: { nam: 2026, sanLuong: '500000000', nghiemThu: '300000000' } });
        return { body: current };
      },
    });
    const view = render(<BidDetailPage id="b1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ghi kế hoạch năm' }));
    fireEvent.change(screen.getByLabelText('Năm kế hoạch'), { target: { value: '2026' } });
    fireEvent.change(screen.getByLabelText('Sản lượng kế hoạch (đồng)'), { target: { value: '500.000.000' } });
    fireEvent.change(screen.getByLabelText('Nghiệm thu kế hoạch (đồng)'), { target: { value: '300.000.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu kế hoạch năm' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.url === '/api/dau-thau/co-hoi/b1/ke-hoach-nam')).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.method === 'PUT')!.body));
    expect(body).toEqual({ nam: 2026, sanLuong: '500000000', nghiemThu: '300000000' });
    const card = (await screen.findByText('Kế hoạch năm (gói thầu dự kiến trúng)')).closest('section, article, div')!;
    expect(await within(card as HTMLElement).findByText('500.000.000 đồng')).toBeTruthy();
    view.unmount();

    current = detail({ trangThai: 'THEO_DOI', tenTrangThai: 'Đang theo dõi' });
    render(<BidDetailPage id="b1" />);
    expect(await screen.findByText('Gói thầu giả lập số 1', { exact: false })).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/bao-cao/cau-hinh').length).toBeGreaterThan(1));
    expect(screen.queryByText('Kế hoạch năm (gói thầu dự kiến trúng)')).toBeNull();
  });
});
