// M32-8b (docs/67 mục 6.10; mục 7 số 15): phần máy chủ cho màn hình bố cục báo cáo — kết quả chạy báo cáo nhóm MAU_CONG_TY (hoặc có bố cục
// lưu) kèm bố cục rút gọn cho bảng tiêu đề nhiều tầng; cột che theo quyền không có trong bố cục, nhóm tiêu đề co lại; báo cáo khác giữ
// nguyên hình dạng API cũ; GET /bao-cao/cau-hinh kèm khai báo cột để soạn bố cục. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachScreenLayout, LayoutInput, layoutScreenView, type ReportLayout } from '../../app/server/src/reports/report-layout.js';
import type { ReportColumnDef, ReportOutputRow, ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { api, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const COLS: ReportColumnDef[] = [
  { ma: 'maDuAn', ten: 'Mã công trình', kieu: 'chu' },
  { ma: 'tenDuAn', ten: 'Tên công trình', kieu: 'chu' },
  { ma: 'doanhThu', ten: 'Doanh thu', kieu: 'tien', coTong: true, quyenXem: 'DONG_TIEN_XEM' },
  { ma: 'sanLuong', ten: 'Sản lượng', kieu: 'tien', coTong: true },
  { ma: 'ngayKy', ten: 'Ngày ký', kieu: 'ngay' },
];

const row = (key: string, nhom: string | null): ReportOutputRow => ({ key, nhom, o: { maDuAn: key, tenDuAn: `Công trình giả lập ${key}`, doanhThu: 1n, sanLuong: 2n, ngayKy: null }, nguon: {} });

function output(cot: ReportColumnDef[], extra: Partial<ReportRunOutput> = {}): ReportRunOutput {
  return {
    maBaoCao: 'BAO_CAO_GIA_LAP', tenBaoCao: 'Báo cáo giả lập', nhom: 'MAU_CONG_TY', tenNhom: 'Báo cáo theo mẫu công ty', cachTinh: '', thamSo: { nam: 2026, denNgay: '2026-12-31' },
    nhanThamSo: 'Năm 2026', projectId: null, chayLuc: new Date('2026-12-06T03:00:00.000Z'), nguoiChay: { id: 'u1', tenDangNhap: 'gia-lap', hoTen: 'Người chạy giả lập' },
    cot, daCheCot: cot.length < COLS.length, quyenCotDaMo: [], dong: [row('a', 'BAC'), row('b', 'NAM'), row('c', 'BAC'), row('d', null)], tong: {}, ghiChu: [], ...extra,
  };
}

const LAYOUT: ReportLayout = LayoutInput.parse({
  tieuDe: 'TỔNG HỢP GIẢ LẬP NĂM {nam}',
  dongPhu: ['Đến ngày {denNgay}'],
  tangTieuDe: [[{ nhan: 'Giá trị (đồng)', gomCot: ['doanhThu', 'sanLuong'] }, { nhan: 'Chỉ doanh thu', gomCot: ['doanhThu'] }]],
  thuTuCot: ['tenDuAn', 'maDuAn'],
  anCot: ['ngayKy'],
  nhanCot: { maDuAn: 'Mã CT' },
  nhomDong: [{ ma: 'BAC', nhan: 'Miền Bắc giả lập' }, { ma: 'NAM', nhan: 'Miền Nam giả lập' }],
  khoiKy: [{ chucDanh: 'Người lập', ghiChu: '(Ký, ghi rõ họ tên)' }],
});

describe('M32-8b: bố cục rút gọn cho bảng trên màn hình (hàm thuần)', () => {
  it('docs/67 mục 6.10: thứ tự, nhãn, ẩn cột, tầng nhóm, nhóm dòng theo khóa dòng, khối ký, tiêu đề thay {nam} {denNgay}', () => {
    const view = layoutScreenView(output(COLS), LAYOUT);
    expect(view.tieuDe).toBe('TỔNG HỢP GIẢ LẬP NĂM 2026');
    expect(view.dongPhu).toEqual(['Đến ngày 2026-12-31']);
    expect(view.cot).toEqual([
      { ma: 'tenDuAn', nhan: 'Tên công trình' },
      { ma: 'maDuAn', nhan: 'Mã CT' },
      { ma: 'doanhThu', nhan: 'Doanh thu' },
      { ma: 'sanLuong', nhan: 'Sản lượng' },
    ]);
    expect(view.tang).toEqual([[{ nhan: 'Giá trị (đồng)', tu: 2, den: 3 }, { nhan: 'Chỉ doanh thu', tu: 2, den: 2 }]]);
    expect(view.nhom).toEqual([
      { ma: 'BAC', nhan: 'Miền Bắc giả lập', dongKey: ['a', 'c'] },
      { ma: 'NAM', nhan: 'Miền Nam giả lập', dongKey: ['b'] },
      { ma: '__KHAC__', nhan: 'Khác', dongKey: ['d'] },
    ]);
    expect(view.khoiKy).toEqual([{ chucDanh: 'Người lập', ghiChu: '(Ký, ghi rõ họ tên)' }]);
    expect(view.daCauHinh).toBe(true);
    // Không lặp lại số liệu dòng trong bố cục gửi kèm.
    expect(JSON.stringify(view)).not.toContain('Công trình giả lập');
  });

  it('docs/67 mục 7 số 15: người không có quyền xem cột tiền — cột che không có trong bố cục, nhóm tiêu đề co lại, nhóm mất hết cột thì bỏ', () => {
    const masked = COLS.filter((c) => c.ma !== 'doanhThu');
    const view = layoutScreenView(output(masked), LAYOUT);
    expect(view.cot.map((c) => c.ma)).toEqual(['tenDuAn', 'maDuAn', 'sanLuong']);
    expect(view.tang).toEqual([[{ nhan: 'Giá trị (đồng)', tu: 2, den: 2 }]]);
    expect(JSON.stringify(view)).not.toContain('Doanh thu');
  });

  it('docs/67 mục 3.5: chưa có bố cục thì dùng bố cục mặc định (mọi cột, một tầng, tiêu đề là tên báo cáo); dòng không chia nhóm', () => {
    const view = layoutScreenView(output(COLS, { dong: [row('a', null), row('b', null)] }), null);
    expect(view.daCauHinh).toBe(false);
    expect(view.tieuDe).toBe('Báo cáo giả lập (BAO_CAO_GIA_LAP)');
    expect(view.cot.map((c) => c.nhan)).toEqual(COLS.map((c) => c.ten));
    expect(view.tang).toEqual([]);
    expect(view.nhom).toEqual([{ ma: '', nhan: null, dongKey: ['a', 'b'] }]);
    expect(view.khoiKy).toEqual([]);
  });

  it('chỉ nhóm MAU_CONG_TY hoặc báo cáo có bố cục lưu mới kèm boCuc; báo cáo khác trả nguyên đối tượng (không đổi API cũ)', () => {
    const plain = output(COLS, { nhom: 'VAT_TU' });
    expect(attachScreenLayout(plain, 'VAT_TU', null)).toBe(plain);
    expect('boCuc' in attachScreenLayout(plain, 'VAT_TU', null)).toBe(false);
    const withSaved = attachScreenLayout(plain, 'VAT_TU', LAYOUT) as ReportRunOutput & { boCuc: { daCauHinh: boolean } };
    expect(withSaved.boCuc.daCauHinh).toBe(true);
    expect(withSaved.dong).toHaveLength(4);
    const company = attachScreenLayout(output(COLS), 'MAU_CONG_TY', null) as ReportRunOutput & { boCuc: { daCauHinh: boolean } };
    expect(company.boCuc.daCauHinh).toBe(false);
  });
});

describe.skipIf(!hasDatabase)('M32-8b: GET /bao-cao/cau-hinh kèm khai báo cột (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let engineer: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: null }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/67 mục 6.10: mỗi báo cáo đăng ký có danh sách cột (mã, tên, kiểu, quyền xem, có tổng); quản trị được sửa, người thường thì không', async () => {
    const res = await api(t.app, admin).get('/bao-cao/cau-hinh').expect(200);
    expect(res.body.duocSua).toBe(true);
    const stock = (res.body.baoCaoDangKy as { ma: string; cot: { ma: string; kieu: string; quyenXem: string | null; coTong: boolean }[] }[]).find((r) => r.ma === 'TON_KHO_KY');
    expect(stock).toBeDefined();
    expect(stock!.cot.find((c) => c.ma === 'nhapGiaTri')).toMatchObject({ kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true });
    expect(stock!.cot.every((c) => typeof c.ma === 'string' && typeof c.coTong === 'boolean')).toBe(true);
    const plain = await api(t.app, engineer).get('/bao-cao/cau-hinh').expect(200);
    expect(plain.body.duocSua).toBe(false);
  });
});
