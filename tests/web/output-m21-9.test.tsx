// M21-9 (docs/54 mục 6.1 ba thẻ đầu; kiểm thử M21 số 2, 8, 10, 15 phần giao diện): màn hình Sản lượng — Kế hoạch – thực hiện, Kế hoạch
// (lưới nhập), Giá thành ngày (bảng và thẻ gọn trên điện thoại). Số do máy chủ trả; giao diện chỉ hiển thị, đổi lưới ↔ dòng và che theo
// dữ liệu máy chủ. Dữ liệu trong tệp này đều là giả lập.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { visibleMenu } from '../../app/web/src/layout/menu';
import {
  addGridRow, barChart, buildPlanGrid, gridToLines, monthTableRows, parseCell, rowLevel, sourceHref, type DailyReport, type Level, type OutputReport, type PlanDetail, type PlanLine,
} from '../../app/web/src/output/model';
import { OutputProjectPage } from '../../app/web/src/pages/OutputPage';
import { sourcePath } from '../../app/web/src/reminders/model';
import { parseRoute } from '../../app/web/src/router';
import { mockServer } from './helpers';

const role = (vaiTro: string, quyen: string[]) => ({ id: 'u1', hoTen: 'Người dùng giả lập', vaiTro: [{ vaiTro, duAnId: 'p1', quyen: ['DU_AN_XEM', ...quyen] }], quyenCapRieng: [] });
const PLANNER = role('PHONG_KE_HOACH', ['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA']);
const DIRECTOR = { ...role('GIAM_DOC_DU_AN', ['SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_DUYET', 'CHI_PHI_XEM']), id: 'u9' };
const CHIEF = role('CHI_HUY_TRUONG', ['SAN_LUONG_KE_HOACH_SUA']);
const BOQ1 = '11111111-1111-4111-8111-111111111111';
const BOQ2 = '22222222-2222-4222-8222-222222222222';
const WBS1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const zero: { keHoach: string; nhatKy: string; nghiemThu: string; thanhToan: string; tyLeHoanThanhPhanVan: number | null } = { keHoach: '0', nhatKy: '0', nghiemThu: '0', thanhToan: '0', tyLeHoanThanhPhanVan: null };
function report(change: Partial<OutputReport> = {}): OutputReport {
  const thang = Array.from({ length: 12 }, (_, i) => ({ thang: i + 1, ...zero }));
  thang[0] = { thang: 1, keHoach: '1000000000', nhatKy: '800000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 8000 };
  thang[1] = { thang: 2, keHoach: '2000000000', nhatKy: '2500000000', nghiemThu: '0', thanhToan: '0', tyLeHoanThanhPhanVan: 12500 };
  return {
    nam: 2026, thuocDoTinhPhanTram: 'NHAT_KY', nhanThuocDo: 'theo nhật ký đã xác nhận', duocXemGiaTri: true,
    hopDong: [{ id: 'c1', so: 'HĐ-GL-01', coLienDanh: false, dangSoVoi: { id: 'pl1', phienBan: 1, ngayHieuLuc: '2026-03-01', nhan: 'Phiên bản 1 đã duyệt, hiệu lực từ 2026-03-01' } }],
    thang,
    quy: [{ quy: 1, keHoach: '3000000000', nhatKy: '3300000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 11000 }, ...[2, 3, 4].map((q) => ({ quy: q, ...zero }))],
    tongNam: { keHoach: '3000000000', nhatKy: '3300000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 11000 },
    luyKeTuDauNam: { denThang: 2, keHoach: '3000000000', nhatKy: '3300000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 11000 },
    luyKeTuDauDuAn: { denNgay: '2026-02-28', keHoach: '3000000000', nhatKy: '3300000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 11000 },
    bangHangMuc: { thang: null, tuNgay: '2026-01-01', denNgay: '2026-12-31', dong: [{ hangMucId: WBS1, ma: 'HM-01', ten: 'Nền đường giả lập', keHoach: '3000000000', nhatKy: '3300000000', nghiemThu: '500000000', thanhToan: '0', tyLeHoanThanhPhanVan: 11000, dongBoq: [] }] },
    nhatKyChuaGanDongBoq: 1, nhatKyChuaCoDonGia: 0, ghiChu: ['Mọi giá trị là PHẦN CỦA 368.'],
    ...change,
  };
}
const masked = (): OutputReport => {
  const hide = <T extends object>(r: T) => ({ ...r, keHoach: null, nhatKy: null, nghiemThu: null, thanhToan: null });
  const r = report();
  return { ...r, duocXemGiaTri: false, thang: r.thang.map(hide), quy: r.quy.map(hide), tongNam: hide(r.tongNam), luyKeTuDauNam: hide(r.luyKeTuDauNam), luyKeTuDauDuAn: hide(r.luyKeTuDauDuAn), bangHangMuc: { ...r.bangHangMuc, dong: r.bangHangMuc.dong.map(hide) } };
};

const line = (change: Partial<PlanLine>): PlanLine => ({
  id: 'l1', thang: 1, hangMucId: WBS1, maHangMuc: 'HM-01', tenHangMuc: 'Nền đường giả lập', dongBoqKey: BOQ1, maDongBoq: 'B.01', noiDungDongBoq: 'Đắp nền K95 giả lập', donVi: 'm3',
  khoiLuong: '1250.5000', giaTri: '125050000', giaTriTuTinh: true, toDoiId: null, ghiChu: null, ...change,
});
function plan(change: Partial<PlanDetail> = {}): PlanDetail {
  return {
    id: 'pl2', hopDongId: 'c1', nam: 2026, phienBan: 2, trangThai: 'NHAP', ngayHieuLuc: '2026-06-01', lyDo: 'Điều chỉnh theo phụ lục giả lập', ghiChu: null, nguoiLapId: 'u1', nguoiLap: 'Người lập giả lập',
    nguoiDuyet: null, duyetLuc: null, lyDoTraLai: null, lyDoHuy: null, soHopDong: 'HĐ-GL-01', duocXemGiaTri: true,
    dong: [line({}), line({ id: 'l2', thang: 2, khoiLuong: '100.0000', giaTri: '10000000', toDoiId: 'crew1', ghiChu: 'Tổ 1' }), line({ id: 'l3', thang: 3, hangMucId: null, maHangMuc: null, tenHangMuc: 'Chung toàn dự án', dongBoqKey: null, maDongBoq: null, noiDungDongBoq: null, donVi: null, khoiLuong: null, giaTri: '5000000', giaTriTuTinh: false })],
    theoThang: [{ thang: 1, giaTri: '125050000' }, { thang: 2, giaTri: '10000000' }, { thang: 3, giaTri: '5000000' }],
    tongNam: '140050000', canhBao: ['Dòng B.01: kế hoạch vượt khối lượng hợp đồng còn lại.'], ghiChuCachTinh: 'Giá trị do máy chủ tính.',
    ...change,
  };
}
const listOf = (p: PlanDetail) => ({ duocXemGiaTri: true, phienBan: [{ ...p, soDong: p.dong.length, tongGiaTri: p.tongNam }] });

const evaluation = (money: boolean) => ({
  nguonDinhMuc: 'LOAI_CONG_VIEC' as const, danhGia: true,
  nhanCong: { thucTe: '0.300000', dinhMuc: '0.200000', lechPhanVan: 5000, muc: 'DO' as const },
  may: [{ loaiMay: 'MAY_DAO', thucTe: '0.050000', dinhMuc: '0.050000', donViDinhMuc: 'GIO_MAY' as const, lechPhanVan: 0, muc: 'XANH' as const, ghiChu: null }],
  vatTu: [{ vatTuId: 'v1', soLuong: '10.0000', thucTe: '0.100000', dinhMuc: '0.090000', lechPhanVan: 1111, muc: 'VANG' as const }],
  donGia: money ? { thucTe: '85000', duToan: '80000', lechPhanVan: 625, lechTien: '5000', muc: 'XANH' as const } : { thucTe: null, duToan: null, lechPhanVan: null, lechTien: null, muc: null },
});
function daily(money: boolean): DailyReport {
  const row = {
    ngay: '2026-12-02', dongBoq: { lineKey: BOQ1, ma: 'B.01', noiDung: 'Đắp nền K95 giả lập', donVi: 'm3' }, donViChuan: 'm3', khoiLuong: '100.0000', gioCong: '30.0000', cong: '3.7500',
    gioMay: [{ loaiMay: 'MAY_DAO', gio: '5.0000' }], vatTu: [{ vatTuId: 'v1', ten: 'Đất đắp giả lập', soLuong: '10.0000' }], tongTien: money ? '8500000' : null, co: [] as DailyReport['dong'][number]['co'],
    danhGia: evaluation(money), mucHaoPhi: 'DO' as Level | null, mucDonGia: money ? ('XANH' as Level) : null,
  };
  const flagged = { ...row, dongBoq: { ...row.dongBoq, lineKey: BOQ2, ma: 'B.02', noiDung: 'Rải cấp phối giả lập' }, co: ['THIEU_GIO' as const], mucHaoPhi: null, mucDonGia: null };
  const cum = (r: typeof row) => ({ ...r, luyKe: { tuNgay: '2026-11-20', soNgay: 5, khoiLuong: '400.0000', gioCong: '100.0000', tongTien: money ? '30000000' : null, co: [], danhGia: r.danhGia, mucHaoPhi: r.mucHaoPhi, mucDonGia: r.mucDonGia } });
  return { ngay: '2026-12-02', nhan: 'Giá thành trực tiếp tự làm (giả lập).', duocXemTien: money, tinhLuc: null, nguong: { vangPhanVan: 1000, doPhanVan: 2000 }, dong: [cum(row), cum(flagged)] };
}

beforeEach(() => {
  setToken('tok');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setToken(null);
});

describe('M21-9: hàm thuần, đường dẫn, menu', () => {
  it('bảng tháng chèn dòng cộng quý sau mỗi quý; biểu đồ cột tính tỉ lệ bằng BigInt so với cột cao nhất', () => {
    const rows = monthTableRows(report());
    expect(rows.map((r) => (r.kind === 'thang' ? `T${r.thang}` : `Q${r.quy}`)).slice(0, 5)).toEqual(['T1', 'T2', 'T3', 'Q1', 'T4']);
    expect(rows).toHaveLength(16);
    const { bars, coSo } = barChart(report().thang, 'NHAT_KY');
    expect(coSo).toBe(true);
    expect(bars[1]).toEqual({ thang: 2, keHoach: 0.8, thucHien: 1 });
    expect(bars[0]).toEqual({ thang: 1, keHoach: 0.4, thucHien: 0.32 });
    // Số rất lớn (vượt số an toàn của số thực) vẫn đúng tỉ lệ.
    expect(barChart([{ thang: 1, keHoach: '90071992547409930000', nhatKy: '45035996273704965000', nghiemThu: '0', thanhToan: '0' }], 'NHAT_KY').bars[0]).toEqual({ thang: 1, keHoach: 1, thucHien: 0.5 });
    expect(barChart(masked().thang, 'NHAT_KY').coSo).toBe(false);
  });

  it('ô nhập kiểu Việt Nam: "1.250,5" → "1250.5"; giá trị đồng phải nguyên; sai thì báo lỗi tiếng Việt', () => {
    expect(parseCell('1.250,5', false)).toBe('1250.5');
    expect(parseCell('  ', false)).toBeNull();
    expect(parseCell('1250', true)).toBe('1250');
    expect(parseCell('12,5', true)).toEqual({ loi: '"12,5": giá trị là số nguyên đồng.' });
    expect(parseCell('1,23456', false)).toEqual({ loi: '"1,23456": khối lượng tối đa 4 chữ số lẻ.' });
    expect(parseCell('abc', false)).toHaveProperty('loi');
    expect(parseCell('1.5', false)).toHaveProperty('loi');
  });

  it('lưới kế hoạch: dòng BOQ ghi khối lượng, dòng chung ghi giá trị; lưu lại giữ tổ đội, ghi chú; ô nhiều dòng thì chỉ xem', () => {
    const grid = buildPlanGrid(plan().dong);
    expect(grid.nhieuDongMotO).toBe(false);
    // M32-11: hàng cuối là kế hoạch nghiệm thu (trống khi dòng chưa ghi).
    expect(grid.rows.map((r) => [r.nhan, r.o])).toEqual([['B.01 Đắp nền K95 giả lập', { 1: '1.250,5', 2: '100' }], ['Chung toàn dự án', { 3: '5.000.000' }], ['Kế hoạch nghiệm thu (doanh thu, chung toàn dự án, sau thuế)', {}]]);
    const { dong, loi } = gridToLines(grid.rows);
    expect(loi).toEqual([]);
    expect(dong).toEqual([
      { thang: 1, hangMucId: null, dongBoqKey: BOQ1, khoiLuong: '1250.5', toDoiId: null, ghiChu: null },
      { thang: 2, hangMucId: null, dongBoqKey: BOQ1, khoiLuong: '100', toDoiId: 'crew1', ghiChu: 'Tổ 1' },
      { thang: 3, hangMucId: null, dongBoqKey: null, giaTri: '5000000', toDoiId: null, ghiChu: null },
    ]);
    expect(buildPlanGrid([line({}), line({ id: 'l9', toDoiId: 'crew2' })]).nhieuDongMotO).toBe(true);
    const added = addGridRow(grid.rows, { lineKey: BOQ2, code: 'B.02', description: 'Rải cấp phối giả lập', unit: 'm3', wbsNodeId: null });
    expect(added).toHaveLength(4);
    expect(added[3]!.nghiemThu).toBe(true);
    expect(addGridRow(added, { lineKey: BOQ2, code: 'B.02', description: 'x', unit: 'm3', wbsNodeId: null })).toHaveLength(4);
    expect(gridToLines([{ ...added[2]!, o: { 4: 'mười' } }]).loi[0]).toMatch(/^B\.02 Rải cấp phối giả lập, tháng 4: /);
  });

  it('mức của dòng giá thành: lấy mức tệ hơn; có cờ thiếu số liệu thì không xếp mức', () => {
    expect(rowLevel({ co: [], mucHaoPhi: 'VANG', mucDonGia: 'DO' })).toBe('DO');
    expect(rowLevel({ co: [], mucHaoPhi: 'XANH', mucDonGia: null })).toBe('XANH');
    expect(rowLevel({ co: ['THIEU_GIO'], mucHaoPhi: 'DO', mucDonGia: null })).toBeNull();
  });

  it('đường dẫn trang, bản ghi gốc, nhắc SAN_LUONG và mục menu cho người xem dự án', () => {
    expect(parseRoute('#/du-an/p1/san-luong')).toEqual({ page: 'san-luong-du-an', id: 'p1', tab: 'ke-hoach-thuc-hien' });
    expect(parseRoute('#/du-an/p1/san-luong/gia-thanh-ngay')).toEqual({ page: 'san-luong-du-an', id: 'p1', tab: 'gia-thanh-ngay' });
    expect(sourceHref({ loai: 'BIEN_BAN_NGHIEM_THU', id: 'r1', nhan: '', ngay: '', hopDongId: 'c1', soHopDong: '', giaTri: null })).toBe('nghiem-thu/r1');
    expect(sourceHref({ loai: 'KY_THANH_TOAN', id: 'k1', nhan: '', ngay: '', hopDongId: 'c1', soHopDong: '', giaTri: null })).toBe('thanh-toan/k1');
    expect(sourcePath('SAN_LUONG', 'p1', 'p1', 'p1:2026-11')).toBe('du-an/p1/san-luong/ke-hoach-thuc-hien');
    expect(sourcePath('SAN_LUONG', 'x', 'p1', `p1:2026-12-02:${BOQ1}`)).toBe('du-an/p1/san-luong/gia-thanh-ngay');
    const ids = (me: object) => visibleMenu(me as never).flatMap((g) => g.items.map((i) => i.id));
    expect(ids(CHIEF)).toContain('san-luong');
  });
});

describe('M21-9: thẻ Kế hoạch – thực hiện', () => {
  const routes = (r: OutputReport = report()) => ({
    '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01' },
    '/api/toi': PLANNER,
    '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }, { id: 'c9', number: 'GT-GL-09', direction: 'GIAO_THAU' }],
    '/api/du-an/p1/san-luong/ke-hoach': { duocXemGiaTri: true, phienBan: [{ ...plan({ id: 'pl0', phienBan: 0, trangThai: 'DA_DUYET' }), soDong: 3, tongGiaTri: '1' }, { ...plan({ id: 'pl1', phienBan: 1, trangThai: 'DA_DUYET' }), soDong: 3, tongGiaTri: '1' }] },
    '/api/du-an/p1/san-luong/thuc-hien/goc': { thuocDo: 'NHAT_KY', tuNgay: '2026-02-01', denNgay: '2026-02-28', duocXemGiaTri: true, tong: '2500000000', ghiChu: 'Phần của 368.', banGhi: [{ loai: 'NHAT_KY', id: 'd1', nhan: 'Nhật ký ngày 03/02/2026', ngay: '2026-02-03', hopDongId: 'c1', soHopDong: 'HĐ-GL-01', giaTri: '2500000000' }] },
    '/api/du-an/p1/san-luong/thuc-hien': r,
  });

  it('ô số liệu, bảng tháng có cộng quý, biểu đồ cột SVG; bấm ô ra bản ghi gốc đúng khoảng ngày', async () => {
    const s = mockServer(routes());
    render(<OutputProjectPage projectId="p1" tab="ke-hoach-thuc-hien" />);
    expect(await screen.findByText('Kế hoạch năm 2026')).toBeTruthy();
    expect(screen.getByText(/so với Phiên bản 1 đã duyệt/)).toBeTruthy();
    expect(screen.getByText('Cộng quý 1')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Biểu đồ cột kế hoạch – thực hiện/ })).toBeTruthy();
    expect(screen.getByText(/1 ngày nhật ký có khối lượng chưa gắn dòng BOQ/)).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Kế hoạch – thực hiện theo tháng và quý' });
    fireEvent.click(within(table).getByRole('button', { name: '2.500.000.000' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('link', { name: 'Nhật ký ngày 03/02/2026' })).toBeTruthy();
    const call = s.calls.find((c) => c.url.includes('/thuc-hien/goc'))!;
    expect(call.url).toContain('thuocDo=NHAT_KY');
    expect(call.url).toContain('tuNgay=2026-02-01');
    expect(call.url).toContain('denNgay=2026-02-28');
  });

  it('kiểm thử 2: chọn phiên bản kế hoạch đang so thì gửi đúng phiên bản (chỉ sau khi chọn hợp đồng); hợp đồng giao thầu không có trong danh sách', async () => {
    const s = mockServer(routes());
    render(<OutputProjectPage projectId="p1" tab="ke-hoach-thuc-hien" />);
    await screen.findByText('Kế hoạch năm 2026');
    const contract = screen.getByLabelText('Hợp đồng nhận thầu') as HTMLSelectElement;
    expect([...contract.options].map((o) => o.text)).toEqual(['Tất cả', 'HĐ-GL-01']);
    fireEvent.change(contract, { target: { value: 'c1' } });
    await waitFor(() => expect((screen.getByLabelText('Phiên bản kế hoạch đang so') as HTMLSelectElement).options.length).toBe(3));
    fireEvent.change(screen.getByLabelText('Phiên bản kế hoạch đang so'), { target: { value: '0' } });
    await waitFor(() => expect(s.calls.some((c) => c.url.includes('/san-luong/thuc-hien?') && c.url.includes('hopDongId=c1') && c.url.includes('phienBan=0'))).toBe(true));
  });

  it('kiểm thử 15: người không có quyền xem sản lượng thấy "không được xem", không có biểu đồ, không có nút mở số tiền', async () => {
    mockServer({ ...routes(masked()), '/api/toi': CHIEF });
    render(<OutputProjectPage projectId="p1" tab="ke-hoach-thuc-hien" />);
    expect(await screen.findByText(/Bạn không được xem giá trị sản lượng/)).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Biểu đồ cột/ })).toBeNull();
    const table = screen.getByRole('table', { name: 'Kế hoạch – thực hiện theo tháng và quý' });
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
    expect(within(table).getAllByText('không được xem').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('80%').length).toBe(1);
    expect(document.body.textContent).not.toMatch(/\d{1,3}(\.\d{3}){2,}/);
  });
});

describe('M21-9: thẻ Kế hoạch', () => {
  const routes = (p: PlanDetail, me: object = PLANNER, extra: Record<string, unknown> = {}) => ({
    '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01' },
    '/api/toi': me,
    '/api/du-an/p1/hop-dong': [{ id: 'c1', number: 'HĐ-GL-01', direction: 'NHAN_THAU' }],
    '/api/du-an/p1/san-luong/ke-hoach': listOf(p),
    [`/api/ke-hoach-san-luong/${p.id}`]: p,
    '/api/hop-dong/c1/boq': { phienBan: { id: 'v1' }, dong: [{ lineKey: BOQ1, code: 'B.01', description: 'Đắp nền K95 giả lập', unit: 'm3', wbsNodeId: WBS1 }, { lineKey: BOQ2, code: 'B.02', description: 'Rải cấp phối giả lập', unit: 'm3', wbsNodeId: null }] },
    [`PUT /api/ke-hoach-san-luong/${p.id}/dong`]: p,
    ...extra,
  });

  it('mở phiên bản nháp: cảnh báo vượt khối lượng (không chặn), sửa ô, thêm dòng BOQ, lưu gửi đúng dòng', async () => {
    const p = plan();
    const s = mockServer(routes(p));
    render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    expect(await screen.findByText(/kế hoạch vượt khối lượng hợp đồng còn lại/)).toBeTruthy();
    expect(screen.getByText(/Chỉ cảnh báo, vẫn lưu được/)).toBeTruthy();
    const cell = (await screen.findByLabelText('B.01 Đắp nền K95 giả lập tháng 1')) as HTMLInputElement;
    expect(cell.value).toBe('1.250,5');
    fireEvent.change(cell, { target: { value: '1.300' } });
    await waitFor(() => expect((screen.getByLabelText('Thêm dòng') as HTMLSelectElement).options.length).toBe(3));
    fireEvent.change(screen.getByLabelText('Thêm dòng'), { target: { value: BOQ2 } });
    fireEvent.click(screen.getByRole('button', { name: /Thêm$/ }));
    fireEvent.change(await screen.findByLabelText('B.02 Rải cấp phối giả lập tháng 5'), { target: { value: '20,25' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu lưới' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'PUT')).toBe(true));
    const body = JSON.parse(String(s.calls.find((c) => c.method === 'PUT')!.body)) as { dong: unknown[] };
    expect(body.dong).toEqual([
      { thang: 1, hangMucId: null, dongBoqKey: BOQ1, khoiLuong: '1300', toDoiId: null, ghiChu: null },
      { thang: 2, hangMucId: null, dongBoqKey: BOQ1, khoiLuong: '100', toDoiId: 'crew1', ghiChu: 'Tổ 1' },
      { thang: 3, hangMucId: null, dongBoqKey: null, giaTri: '5000000', toDoiId: null, ghiChu: null },
      { thang: 5, hangMucId: null, dongBoqKey: BOQ2, khoiLuong: '20.25', toDoiId: null, ghiChu: null },
    ]);
  });

  it('ô sai định dạng: không gửi máy chủ, báo lỗi theo hàng và tháng', async () => {
    const s = mockServer(routes(plan()));
    render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    fireEvent.change(await screen.findByLabelText('Chung toàn dự án tháng 3'), { target: { value: '5,5' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu lưới' }));
    expect(await screen.findByText(/Chung toàn dự án, tháng 3: "5,5": giá trị là số nguyên đồng\./)).toBeTruthy();
    expect(s.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('kiểm thử 2: phiên bản đã duyệt chỉ xem (không ô nhập, không nút sửa)', async () => {
    mockServer(routes(plan({ trangThai: 'DA_DUYET', nguoiDuyet: 'Giám đốc giả lập', duyetLuc: '2026-06-02' })));
    render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    expect(await screen.findByText(/người duyệt: Giám đốc giả lập/)).toBeTruthy();
    expect(screen.queryByLabelText('B.01 Đắp nền K95 giả lập tháng 1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trình duyệt' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Khởi tạo từ tiến độ' })).toBeNull();
  });

  it('kiểm thử 2: người lập không thấy nút Duyệt; người duyệt khác thấy và gửi duyệt', async () => {
    const waiting = plan({ trangThai: 'CHO_DUYET' });
    mockServer(routes(waiting, { ...PLANNER, vaiTro: [{ vaiTro: 'GIAM_DOC_DU_AN', duAnId: 'p1', quyen: ['DU_AN_XEM', 'SAN_LUONG_XEM', 'SAN_LUONG_KE_HOACH_SUA', 'SAN_LUONG_KE_HOACH_DUYET'] }] }));
    const view = render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    expect(await screen.findByText('Người lập không tự duyệt.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Duyệt' })).toBeNull();
    view.unmount();
    vi.unstubAllGlobals();
    const s = mockServer(routes(waiting, DIRECTOR, { 'POST /api/ke-hoach-san-luong/pl2/duyet': { ...waiting, trangThai: 'DA_DUYET' } }));
    render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mở' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/ke-hoach-san-luong/pl2/duyet')).toBe(true));
  });

  it('lập phiên bản điều chỉnh khi đã có bản duyệt: bắt buộc lý do, gửi chép dòng', async () => {
    const approved = plan({ id: 'pl1', phienBan: 1, trangThai: 'DA_DUYET' });
    const s = mockServer(routes(approved, PLANNER, { 'POST /api/du-an/p1/san-luong/ke-hoach': { ...plan(), id: 'pl2' }, '/api/ke-hoach-san-luong/pl2': plan() }));
    render(<OutputProjectPage projectId="p1" tab="ke-hoach" />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập phiên bản điều chỉnh/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Lý do điều chỉnh/), { target: { value: 'Phụ lục giả lập' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lập phiên bản' }));
    await waitFor(() => expect(s.calls.some((c) => c.method === 'POST' && c.url === '/api/du-an/p1/san-luong/ke-hoach')).toBe(true));
    const body = JSON.parse(String(s.calls.find((c) => c.method === 'POST')!.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ hopDongId: 'c1', nam: new Date().getFullYear(), lyDo: 'Phụ lục giả lập', saoTuPhienBanDaDuyet: true });
  });
});

describe('M21-9: thẻ Giá thành ngày', () => {
  const routes = (money: boolean, me: object) => ({
    '/api/du-an/p1': { id: 'p1', code: 'DA-GL-01' },
    '/api/toi': me,
    '/api/du-an/p1/gia-thanh-ngay/goc': { nhatKy: [{ id: 'd1', ngay: '2026-12-02', ca: null, dinhChinh: false }], theChamCong: [{ id: 't1', ngay: '2026-12-02', ca: null }], phieuKho: [{ id: 'v1', so: 'PX-GL-01', loai: 'PHIEU_XUAT' }] },
    [`/api/du-an/p1/gia-thanh-ngay/dong/${BOQ1}`]: { tuNgay: '2026-11-03', denNgay: '2026-12-02', duocXemTien: money, ngay: [daily(money).dong[0], { ...daily(money).dong[0], ngay: '2026-12-01', danhGia: { ...evaluation(money), nhanCong: { thucTe: '0.250000', dinhMuc: '0.200000', lechPhanVan: 2500, muc: 'DO' } } }] },
    '/api/du-an/p1/gia-thanh-ngay': daily(money),
  });

  it('kiểm thử 10: chỉ huy trưởng (không CHI_PHI_XEM) thấy hao phí, so định mức tô màu, cờ thiếu số liệu; không có cột đơn giá hay số tiền', async () => {
    mockServer(routes(false, CHIEF));
    render(<OutputProjectPage projectId="p1" tab="gia-thanh-ngay" />);
    const table = await screen.findByRole('table', { name: 'Giá thành theo ngày từng dòng công việc' });
    expect(within(table).getAllByText('0,3 / ĐM 0,2 (+50%)')).toHaveLength(2);
    expect(within(table).getByText('Vượt định mức')).toBeTruthy();
    expect(within(table).getByText('Thiếu giờ công, giờ máy')).toBeTruthy();
    expect(within(table).getAllByText(/Đất đắp giả lập: 0,1 \/ ĐM 0,09/)).toHaveLength(2);
    expect(within(table).queryByText('Đơn giá trực tiếp/đv')).toBeNull();
    expect(screen.getByText(/đơn giá và tiền chỉ hiện với người có quyền xem chi phí/)).toBeTruthy();
    expect(table.querySelector('tr.ui-dong-loi')).toBeTruthy();
  });

  it('người có CHI_PHI_XEM thấy đơn giá trực tiếp và so dự toán; bấm dòng ra chứng từ gốc và biểu đồ đường hao phí', async () => {
    const s = mockServer(routes(true, DIRECTOR));
    render(<OutputProjectPage projectId="p1" tab="gia-thanh-ngay" />);
    const table = await screen.findByRole('table', { name: 'Giá thành theo ngày từng dòng công việc' });
    expect(within(table).getAllByText('85.000').length).toBe(2);
    expect(within(table).getAllByText(/Dự toán 80.000 \(\+6,25%\)/).length).toBe(2);
    fireEvent.click(within(table).getByRole('button', { name: 'B.01 Đắp nền K95 giả lập' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('link', { name: /Thẻ chấm công 02\/12\/2026/ })).toBeTruthy();
    expect(within(dialog).getByRole('link', { name: /Phiếu xuất PX-GL-01/ }).getAttribute('href')).toBe('#/phieu-kho/v1');
    expect(await within(dialog).findByRole('img', { name: /Giờ công trên một m3 theo ngày/ })).toBeTruthy();
    expect(s.calls.some((c) => c.url.includes(`/gia-thanh-ngay/goc?ngay=2026-12-02&dongBoq=${BOQ1}`))).toBe(true);
  });

  it('điện thoại 390px: mỗi dòng một thẻ gọn đỏ/vàng/xanh (không bảng tràn ngang); dòng thiếu số liệu không xếp mức', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('900px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    mockServer(routes(false, CHIEF));
    render(<OutputProjectPage projectId="p1" tab="gia-thanh-ngay" />);
    const red = await screen.findByRole('button', { name: 'B.01 Đắp nền K95 giả lập: Vượt định mức' });
    expect(red.className).toContain('ui-sl-the-loi');
    const flagged = screen.getByRole('button', { name: 'B.02 Rải cấp phối giả lập: thiếu số liệu' });
    expect(flagged.className).toContain('ui-sl-the-nhap');
    expect(screen.queryByRole('table', { name: 'Giá thành theo ngày từng dòng công việc' })).toBeNull();
  });
});
