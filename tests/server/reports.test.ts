// M25-1 (docs/58 mục B.3, B.4 số 5, B.5, B.6; kiểm thử B.9 số 1–4, 7):
// Khung danh mục báo cáo dựng sẵn (nhóm, tham số, quyền, cột che, liên kết nguồn từng ô, xuất Excel dùng writeTableXlsx,
// nhật ký truy cập, cấu hình AppSetting `baoCao`, SavedReportRun tùy chọn) và báo cáo Tồn kho trong kỳ (`TON_KHO_KY`).
// Dữ liệu trong tệp này đều là giả lập.

import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { buildCatalogView, findReport } from '../../app/server/src/reports/catalog/index.js';
import {
  aggregateStockPeriod,
  filterEntriesForStockColumn,
  type StockPeriodEntryInput,
} from '../../app/server/src/reports/catalog/stock-period-calc.js';
import { STOCK_PERIOD_REPORT_CODE } from '../../app/server/src/reports/catalog/stock-period.report.js';
import {
  allowedByRoleConfig,
  DEFAULT_MAX_EXCEL_ROWS,
  DEFAULT_REPORT_CONFIG,
  reportConfigOf,
} from '../../app/server/src/reports/report-config.js';
import { buildReportExcel, MANAGEMENT_DISCLAIMER } from '../../app/server/src/reports/report-excel.js';
import { REPORT_GROUPS, type ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = 10_000n;

function makeCtx(roles: UserContext['roles'], external = false): UserContext {
  return { userId: 'u-1', username: 'test', fullName: 'Người dùng giả lập', roles, grants: [], external };
}

async function readXlsxRows(buffer: Buffer): Promise<(string | number | null)[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const rows: (string | number | null)[][] = [];
  ws.eachRow((row) => {
    const vals = (row.values as unknown[]).slice(1).map((v) => (v === undefined || v === null ? null : (v as string | number)));
    rows.push(vals);
  });
  return rows;
}

// ---------------------------------------------------------------------------
// 1. Kiểm thử hàm thuần (không cần CSDL)
// ---------------------------------------------------------------------------

describe('M25-1: hàm thuần khung báo cáo và Tồn kho trong kỳ', () => {
  it('tính tồn đầu, phát sinh 6 loại phiếu và tồn cuối khớp đúng bất biến sổ kho (không qua số thực)', () => {
    const entries: StockPeriodEntryInput[] = [
      // Trước kỳ (trước 2026-09-01): nhập 100 @ 100.000, xuất 20 @ 100.000 -> tồn đầu 80, giá trị 8.000.000
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v0', voucherKind: 'PHIEU_NHAP', date: '2026-08-20', quantity: 100n * Q, value: 10_000_000n, seq: 1 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v1', voucherKind: 'PHIEU_XUAT', date: '2026-08-25', quantity: -20n * Q, value: -2_000_000n, seq: 2 },
      // Trong kỳ (2026-09-01..2026-09-30):
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v2', voucherKind: 'PHIEU_NHAP', date: '2026-09-02', quantity: 50n * Q, value: 6_000_000n, seq: 3 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v3', voucherKind: 'PHIEU_XUAT', date: '2026-09-05', quantity: -30n * Q, value: -3_230_769n, seq: 4 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v4', voucherKind: 'PHIEU_HOAN', date: '2026-09-06', quantity: 5n * Q, value: 538_462n, seq: 5 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v5', voucherKind: 'DIEU_CHUYEN', date: '2026-09-10', quantity: 10n * Q, value: 1_100_000n, seq: 6 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v6', voucherKind: 'DIEU_CHUYEN', date: '2026-09-12', quantity: -15n * Q, value: -1_620_000n, seq: 7 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v7', voucherKind: 'KIEM_KE', date: '2026-09-15', quantity: -2n * Q, value: -216_000n, seq: 8 },
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v8', voucherKind: 'DIEU_CHINH', date: '2026-09-20', quantity: 1n * Q, value: 108_000n, seq: 9 },
      // Sau kỳ (2026-10-01): không tính vào kỳ tháng 9
      { warehouseId: 'k1', materialId: 'm1', voucherId: 'v9', voucherKind: 'PHIEU_NHAP', date: '2026-10-01', quantity: 99n * Q, value: 9_900_000n, seq: 10 },
    ];

    const rows = aggregateStockPeriod(entries, '2026-09-01', '2026-09-30');
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.tonDau).toEqual({ quantity: 80n * Q, value: 8_000_000n });
    expect(r.nhap).toEqual({ quantity: 50n * Q, value: 6_000_000n });
    expect(r.xuat).toEqual({ quantity: 30n * Q, value: 3_230_769n });
    expect(r.hoan).toEqual({ quantity: 5n * Q, value: 538_462n });
    expect(r.dieuChuyenDen).toEqual({ quantity: 10n * Q, value: 1_100_000n });
    expect(r.dieuChuyenDi).toEqual({ quantity: 15n * Q, value: 1_620_000n });
    expect(r.dieuChinhKiemKe).toEqual({ quantity: -1n * Q, value: -108_000n });
    // 80 + 50 - 30 + 5 + 10 - 15 - 1 = 99
    expect(r.tonCuoi).toEqual({
      quantity: 99n * Q,
      value: 8_000_000n + 6_000_000n - 3_230_769n + 538_462n + 1_100_000n - 1_620_000n - 108_000n,
    });

    // Bút toán lọc nguồn từng cột khớp chính xác
    const xuatMatched = filterEntriesForStockColumn(entries, '2026-09-01', '2026-09-30', 'xuatSoLuong')!;
    expect(xuatMatched.map((m) => m.entry.voucherId)).toEqual(['v3']);
    expect(xuatMatched[0].displayQuantity).toBe(30n * Q);
    expect(xuatMatched[0].displayValue).toBe(3_230_769n);

    const dcDen = filterEntriesForStockColumn(entries, '2026-09-01', '2026-09-30', 'dieuChuyenDenSoLuong')!;
    expect(dcDen.map((m) => m.entry.voucherId)).toEqual(['v5']);
    const dcDi = filterEntriesForStockColumn(entries, '2026-09-01', '2026-09-30', 'dieuChuyenDiSoLuong')!;
    expect(dcDi.map((m) => m.entry.voucherId)).toEqual(['v6']);
    expect(dcDi[0].displayQuantity).toBe(15n * Q);
    const kk = filterEntriesForStockColumn(entries, '2026-09-01', '2026-09-30', 'dieuChinhKiemKeSoLuong')!;
    expect(kk.map((m) => m.entry.voucherId)).toEqual(['v7', 'v8']);
    expect(filterEntriesForStockColumn(entries, '2026-09-01', '2026-09-30', 'khongTonTai')).toBeNull();
  });

  it('cấu hình baoCao và danh mục 6 nhóm lọc đúng theo quyền, vai trò cấu hình và từ khóa tìm', () => {
    // M32-8 (docs/67 mục 3.5): thêm nhóm thứ bảy "Báo cáo theo mẫu công ty" và cấu hình boCuc.
    expect(REPORT_GROUPS).toHaveLength(7);
    // M32-11 (docs/67 mục 3.5): thêm cấu hình keHoachSxkd (mặc định gói thầu dự kiến trúng = DA_NOP).
    expect(reportConfigOf(null)).toEqual({ hienTheoVaiTro: {}, soDongToiDaXuatExcel: DEFAULT_MAX_EXCEL_ROWS, boCuc: {}, keHoachSxkd: { trangThaiCoHoiDuKien: ['DA_NOP'] } });
    expect(reportConfigOf({ soDongToiDaXuatExcel: 1200, hienTheoVaiTro: { TON_KHO_KY: ['KE_TOAN', 'THAU_PHU'] } })).toEqual({
      soDongToiDaXuatExcel: 1200,
      hienTheoVaiTro: { TON_KHO_KY: ['KE_TOAN'] }, // vai trò ngoài bị loại bỏ
      boCuc: {},
      keHoachSxkd: { trangThaiCoHoiDuKien: ['DA_NOP'] },
    });

    const storekeeper = makeCtx([{ role: 'THU_KHO', projectId: 'p1' }]);
    const siteEng = makeCtx([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: 'p1' }]);
    const accountant = makeCtx([{ role: 'KE_TOAN', projectId: null }]);

    // Mặc định theo quyền: thủ kho thấy TON_KHO_KY, kỹ thuật hiện trường (không có KHO_XEM) không thấy
    expect(buildCatalogView(storekeeper, DEFAULT_REPORT_CONFIG).baoCao.map((r) => r.ma)).toContain(STOCK_PERIOD_REPORT_CODE);
    expect(buildCatalogView(siteEng, DEFAULT_REPORT_CONFIG).baoCao.map((r) => r.ma)).not.toContain(STOCK_PERIOD_REPORT_CODE);

    // Cấu hình thu hẹp vai trò chỉ cho KE_TOAN
    const restricted = { ...DEFAULT_REPORT_CONFIG, hienTheoVaiTro: { [STOCK_PERIOD_REPORT_CODE]: ['KE_TOAN' as const] } };
    expect(allowedByRoleConfig(storekeeper, STOCK_PERIOD_REPORT_CODE, restricted, 'p1')).toBe(false);
    expect(allowedByRoleConfig(accountant, STOCK_PERIOD_REPORT_CODE, restricted, 'p1')).toBe(true);
    expect(buildCatalogView(storekeeper, restricted).baoCao.map((r) => r.ma)).not.toContain(STOCK_PERIOD_REPORT_CODE);
    expect(buildCatalogView(accountant, restricted, { nhom: 'VAT_TU', tim: 'tồn kho' }).baoCao.map((r) => r.ma)).toEqual([
      STOCK_PERIOD_REPORT_CODE,
    ]);
  });

  it('M25 B.5: xuất Excel ghi tham số, thời điểm chạy, người chạy, câu miễn trừ quản trị và chặn vượt giới hạn dòng', async () => {
    const sample: ReportRunOutput = {
      maBaoCao: STOCK_PERIOD_REPORT_CODE,
      tenBaoCao: 'Tồn kho trong kỳ',
      nhom: 'VAT_TU',
      tenNhom: 'Vật tư',
      cachTinh: 'Từ sổ kho',
      thamSo: { tuNgay: '2026-09-01', denNgay: '2026-09-30' },
      nhanThamSo: 'Kỳ 01/09/2026 – 30/09/2026; Kho K01',
      projectId: null,
      chayLuc: new Date('2026-09-30T10:15:00.000Z'),
      nguoiChay: { id: 'u1', tenDangNhap: 'kt.gialap', hoTen: 'Kế toán giả lập' },
      cot: [
        { ma: 'maVatTu', ten: 'Mã vật tư', kieu: 'chu' },
        { ma: 'tonCuoiSoLuong', ten: 'Tồn cuối (SL)', kieu: 'khoiLuong' },
        { ma: 'tonCuoiGiaTri', ten: 'Tồn cuối (đồng)', kieu: 'tien', coTong: true },
      ],
      daCheCot: false,
      quyenCotDaMo: ['KHO_XEM_GIA'],
      dong: [
        { key: 'k1:m1', nhom: 'K01', o: { maVatTu: 'XM', tonCuoiSoLuong: '10.0000', tonCuoiGiaTri: 15_000_000n }, nguon: {} },
        { key: 'k1:m2', nhom: 'K01', o: { maVatTu: 'THEP', tonCuoiSoLuong: '5.0000', tonCuoiGiaTri: 95_000_000n }, nguon: {} },
      ],
      tong: { tonCuoiGiaTri: 110_000_000n },
      ghiChu: [],
    };

    const buf = await buildReportExcel(sample, 100);
    const rows = await readXlsxRows(buf);
    const flatText = rows.map((r) => r.join(' ')).join('\n');
    expect(flatText).toContain('Tồn kho trong kỳ (TON_KHO_KY)');
    expect(flatText).toContain('Kỳ 01/09/2026 – 30/09/2026; Kho K01');
    expect(flatText).toContain('Kế toán giả lập (kt.gialap)');
    expect(flatText).toContain(MANAGEMENT_DISCLAIMER);
    expect(flatText).toContain('TỔNG CỘNG');
    expect(flatText).toContain('110000000');

    await expect(buildReportExcel(sample, 1)).rejects.toThrow(/vượt giới hạn xuất Excel tối đa 1 dòng/);
  });

  it('M25 B.9 số 4: đường dẫn xuất Excel báo cáo dựng sẵn nằm trong danh sách nhạy cảm SENSITIVE_ROUTES', () => {
    expect(findReport(STOCK_PERIOD_REPORT_CODE)?.nhomNhayCam).toBe('DON_GIA');
    expect(findSensitiveRoute('GET', '/api/bao-cao/:ma/xuat-excel')).toMatchObject({
      kind: 'XUAT_NHAY_CAM',
      category: 'DON_GIA',
      project: 'reportQuery',
    });
    expect(findSensitiveRoute('GET', '/api/bao-cao/da-luu/:id/tai')).toMatchObject({
      kind: 'XUAT_NHAY_CAM',
      category: 'DON_GIA',
      project: 'savedReportRun',
    });
  });
});

// ---------------------------------------------------------------------------
// 2. Kiểm thử toàn luồng với PostgreSQL (B.9 số 1, 2, 3, 4, 7)
// ---------------------------------------------------------------------------

describe.skipIf(!hasDatabase)('M25-1: báo cáo dựng sẵn và Tồn kho trong kỳ (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let admin: TestUser;
  let accountant: TestUser; // KE_TOAN toàn công ty: có KHO_XEM và KHO_XEM_GIA ở cả hai dự án
  let supplyAll: TestUser; // PHONG_VAT_TU toàn công ty: lập/ghi sổ/duyệt phiếu kho hai dự án
  let storekeeperA: TestUser; // THU_KHO dự án A: có KHO_XEM, KHÔNG có KHO_XEM_GIA
  let storekeeperB: TestUser; // THU_KHO dự án B: chỉ thấy dự án B, KHÔNG thấy dự án A
  let siteEngA: TestUser; // KY_THUAT_HIEN_TRUONG dự án A: KHÔNG có KHO_XEM
  let tvgsExt: TestUser; // Tài khoản ngoài (tư vấn giám sát)
  let ownerExt: TestUser; // Tài khoản ngoài (chủ đầu tư)
  let subExt: TestUser; // Tài khoản ngoài (thầu phụ)

  let whA: string;
  let whB: string;
  let matCement: string;
  let matSteel: string;
  let transferAtoBId: string;
  let transferAtoBNumber: string;
  let receiptInPeriodId: string;
  let issueInPeriodId: string;

  async function postVoucher(
    creator: TestUser,
    poster: TestUser,
    warehouseId: string,
    payload: Record<string, unknown>,
  ): Promise<{ id: string; soPhieu: string; dong: { id: string }[] }> {
    const created = (await api(t.app, creator).post(`/kho/${warehouseId}/phieu`, payload).expect(201)).body;
    const posted = (await api(t.app, poster).post(`/phieu-kho/${created.id}/ghi-so`, {}).expect(201)).body;
    return posted;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án A giả lập (M25-1)');
    projectB = await createProject(t.prisma, 'Dự án B giả lập (M25-1)');

    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    supplyAll = await createUser(t.prisma, [
      { role: 'PHONG_VAT_TU', projectId: null },
      { role: 'THU_KHO', projectId: null },
    ]);
    storekeeperA = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    storekeeperB = await createUser(t.prisma, [{ role: 'THU_KHO', projectId: projectB }]);
    siteEngA = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);

    // Ba tài khoản ngoài cho B.9 số 7
    const makeExternal = async (role: 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU' | 'THAU_PHU'): Promise<TestUser> => {
      const u = await createUser(t.prisma, [{ role, projectId: projectA }]);
      await t.prisma.user.update({ where: { id: u.id }, data: { external: true } });
      return u;
    };
    tvgsExt = await makeExternal('TU_VAN_GIAM_SAT');
    ownerExt = await makeExternal('CHU_DAU_TU');
    subExt = await makeExternal('THAU_PHU');

    // Tạo vật tư và kho
    matCement = (
      await api(t.app, supplyAll)
        .post('/vat-tu', { ma: uniq('XM'), ten: 'Xi măng PCB40 giả lập (M25)', donVi: 'tấn', nhom: 'Vật liệu xây' })
        .expect(201)
    ).body.id;
    matSteel = (
      await api(t.app, supplyAll)
        .post('/vat-tu', { ma: uniq('TH'), ten: 'Thép D16 giả lập (M25)', donVi: 'kg', nhom: 'Thép' })
        .expect(201)
    ).body.id;

    whA = (
      await api(t.app, supplyAll)
        .post('/kho', { ma: uniq('KA'), ten: 'Kho dự án A giả lập', loai: 'CONG_TRINH', projectId: projectA })
        .expect(201)
    ).body.id;
    whB = (
      await api(t.app, supplyAll)
        .post('/kho', { ma: uniq('KB'), ten: 'Kho dự án B giả lập', loai: 'CONG_TRINH', projectId: projectB })
        .expect(201)
    ).body.id;

    // --- Trước kỳ (trước 2026-09-01) ---
    // Nhập kho A: 100 tấn xi măng @ 1.500.000 đ = 150.000.000 đ; 1000 kg thép @ 18.000 đ = 18.000.000 đ
    await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-08-20',
      dong: [
        { vatTuId: matCement, soLuong: '100', donGia: '1500000' },
        { vatTuId: matSteel, soLuong: '1000', donGia: '18000' },
      ],
    });
    // Xuất kho A trước kỳ: 20 tấn xi măng -> tồn đầu A: 80 tấn = 120.000.000 đ
    await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_XUAT',
      ngay: '2026-08-25',
      doiTuongXuat: 'TO_DOI',
      toDoi: 'Tổ bê tông 1',
      dong: [{ vatTuId: matCement, soLuong: '20' }],
    });

    // --- Trong kỳ (2026-09-01 .. 2026-09-15) ---
    // 1. Nhập thêm vào kho A: 40 tấn xi măng @ 1.800.000 đ = 72.000.000 đ -> bình quân (120tr + 72tr)/120 = 1.600.000 đ
    const rIn = await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-09-02',
      dong: [{ vatTuId: matCement, soLuong: '40', donGia: '1800000' }],
    });
    receiptInPeriodId = rIn.id;

    // 2. Xuất kho A: 30 tấn xi măng -> 48.000.000 đ (còn 90 tấn = 144.000.000 đ)
    const rOut = await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_XUAT',
      ngay: '2026-09-05',
      doiTuongXuat: 'TO_DOI',
      toDoi: 'Tổ bê tông 1',
      dong: [{ vatTuId: matCement, soLuong: '30' }],
    });
    issueInPeriodId = rOut.id;

    // 3. Hoàn kho A: 5 tấn từ phiếu xuất trên -> +8.000.000 đ (còn 95 tấn = 152.000.000 đ)
    await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_HOAN',
      ngay: '2026-09-07',
      phieuGocId: rOut.id,
      dong: [{ dongGocId: rOut.dong[0].id, soLuong: '5' }],
    });

    // 4. Điều chuyển từ kho A (dự án A) sang kho B (dự án B): 15 tấn xi măng -> 24.000.000 đ
    // Kho A còn 80 tấn = 128.000.000 đ; Kho B nhận 15 tấn = 24.000.000 đ.
    const rTransfer = await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'DIEU_CHUYEN',
      ngay: '2026-09-10',
      khoNhanId: whB,
      dong: [{ vatTuId: matCement, soLuong: '15' }],
    });
    transferAtoBId = rTransfer.id;
    transferAtoBNumber = rTransfer.soPhieu;

    // 5. Kiểm kê thiếu 2 tấn ở kho A (đếm thực tế 78 tấn -> giảm 2 tấn = -3.200.000 đ; còn 78 tấn = 124.800.000 đ).
    // Người lập không tự duyệt kiểm kê: storekeeperA lập, supplyAll (PHONG_VAT_TU) ghi sổ duyệt.
    await postVoucher(storekeeperA, supplyAll, whA, {
      loai: 'KIEM_KE',
      ngay: '2026-09-12',
      lyDo: 'Kiểm kê giữa tháng giả lập',
      dong: [{ vatTuId: matCement, soLuong: '78' }],
    });

    // --- Sau kỳ (sau 2026-09-15) ---
    // Nhập thêm 22 tấn ngày 2026-09-25 -> tồn hiện tại (sau 25/09) là 100 tấn, nhưng kỳ 01–15/09 vẫn phải ra 78 tấn!
    await postVoucher(supplyAll, supplyAll, whA, {
      loai: 'PHIEU_NHAP',
      ngay: '2026-09-25',
      dong: [{ vatTuId: matCement, soLuong: '22', donGia: '1600000' }],
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M25 B.9 số 1: Tồn kho trong kỳ khớp chính xác số của API sổ kho gốc M9-1 tại ngày cuối kỳ và cuối sổ', async () => {
    // 1. So với sổ kho tại ngày giữa tháng (2026-09-15): KHÔNG lẫn bút toán ngày 2026-09-25
    const repMid = (
      await api(t.app, accountant)
        .get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
        .expect(200)
    ).body;
    const ledgerMid = (await api(t.app, accountant).get(`/kho/${whA}/so-kho?den=2026-09-15`).expect(200)).body;

    // Lấy số dư cuối kỳ từng vật tư từ API sổ kho gốc M9-1
    const lastByMaterial = new Map<string, { tonSau: string; giaTriTonSau: string }>();
    for (const row of ledgerMid.dong as { vatTuId: string; tonSau: string; giaTriTonSau: string }[]) {
      lastByMaterial.set(row.vatTuId, { tonSau: row.tonSau, giaTriTonSau: row.giaTriTonSau });
    }

    expect(repMid.daCheCot).toBe(false);
    expect(repMid.dong).toHaveLength(2);
    const cementRow = repMid.dong.find((r: { key: string }) => r.key === `${whA}:${matCement}`);
    const steelRow = repMid.dong.find((r: { key: string }) => r.key === `${whA}:${matSteel}`);

    expect(cementRow.o).toMatchObject({
      tonDauSoLuong: '80.0000',
      tonDauGiaTri: '120000000',
      nhapSoLuong: '40.0000',
      nhapGiaTri: '72000000',
      xuatSoLuong: '30.0000',
      xuatGiaTri: '48000000',
      hoanSoLuong: '5.0000',
      hoanGiaTri: '8000000',
      dieuChuyenDenSoLuong: '0.0000',
      dieuChuyenDenGiaTri: '0',
      dieuChuyenDiSoLuong: '15.0000',
      dieuChuyenDiGiaTri: '24000000',
      dieuChinhKiemKeSoLuong: '-2.0000',
      dieuChinhKiemKeGiaTri: '-3200000',
      tonCuoiSoLuong: '78.0000',
      tonCuoiGiaTri: '124800000',
    });
    expect(cementRow.o.tonCuoiSoLuong).toBe(lastByMaterial.get(matCement)?.tonSau);
    expect(cementRow.o.tonCuoiGiaTri).toBe(lastByMaterial.get(matCement)?.giaTriTonSau);

    expect(steelRow.o.tonDauSoLuong).toBe('1000.0000');
    expect(steelRow.o.tonCuoiSoLuong).toBe(lastByMaterial.get(matSteel)?.tonSau);
    expect(steelRow.o.tonCuoiGiaTri).toBe(lastByMaterial.get(matSteel)?.giaTriTonSau);

    // Tổng giá trị tồn cuối bằng tổng từ sổ kho gốc
    const ledgerTotalMid = BigInt(lastByMaterial.get(matCement)!.giaTriTonSau) + BigInt(lastByMaterial.get(matSteel)!.giaTriTonSau);
    expect(repMid.tong.tonCuoiGiaTri).toBe(ledgerTotalMid.toString());

    // 2. So với API tồn kho hiện tại M9-1 (GET /kho/:id/ton) khi lấy đến 2026-09-30
    const repEnd = (
      await api(t.app, accountant)
        .get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-30`)
        .expect(200)
    ).body;
    const stockNow = (await api(t.app, accountant).get(`/kho/${whA}/ton`).expect(200)).body;
    expect(repEnd.tong.tonCuoiGiaTri).toBe(stockNow.tongGiaTri);
    const cementEnd = repEnd.dong.find((r: { key: string }) => r.key === `${whA}:${matCement}`);
    const stockCement = stockNow.dong.find((d: { vatTuId: string }) => d.vatTuId === matCement);
    expect(cementEnd.o.tonCuoiSoLuong).toBe(stockCement.soLuong);
    expect(cementEnd.o.tonCuoiGiaTri).toBe(stockCement.giaTri);
  });

  it('M25 B.9 số 2: liên kết nguồn trả đúng chứng từ cộng nên ô; người không có quyền xem chứng từ chỉ thấy số hiệu, không mở được', async () => {
    // 1. Kế toán bấm vào ô Nhập và ô Xuất của kho A: thấy đúng phiếu và được mở (duocMo = true)
    const repA = (
      await api(t.app, accountant)
        .get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
        .expect(200)
    ).body;
    const cementA = repA.dong.find((r: { key: string }) => r.key === `${whA}:${matCement}`);

    const srcReceipt = (await api(t.app, accountant).get(cementA.nguon.nhapSoLuong.duongDanApi).expect(200)).body;
    expect(srcReceipt.tongSoBanGhi).toBe(1);
    expect(srcReceipt.tongSoLuong).toBe('40.0000');
    expect(srcReceipt.tongGiaTri).toBe('72000000');
    expect(srcReceipt.banGhi[0]).toMatchObject({
      id: receiptInPeriodId,
      loai: 'PHIEU_KHO',
      loaiChiTiet: 'PHIEU_NHAP',
      soLuong: '40.0000',
      giaTri: '72000000',
      duocMo: true,
      duongDan: `phieu-kho/${receiptInPeriodId}`,
    });

    const srcIssue = (await api(t.app, accountant).get(cementA.nguon.xuatSoLuong.duongDanApi).expect(200)).body;
    expect(srcIssue.tongSoBanGhi).toBe(1);
    expect(srcIssue.banGhi[0]).toMatchObject({ id: issueInPeriodId, soLuong: '30.0000', giaTri: '48000000', duocMo: true });

    // 2. Thủ kho B (chỉ có quyền ở dự án B, KHÔNG có quyền ở dự án A) bấm ô "Điều chuyển đến" ở kho B:
    // Phiếu điều chuyển gốc thuộc dự án A -> chỉ thấy số hiệu, duocMo = false, id = null, duongDan = null, và không mở được /phieu-kho/:id!
    const repB = (
      await api(t.app, storekeeperB)
        .get(`/bao-cao/TON_KHO_KY?khoId=${whB}&tuNgay=2026-09-01&denNgay=2026-09-15`)
        .expect(200)
    ).body;
    const cementB = repB.dong.find((r: { key: string }) => r.key === `${whB}:${matCement}`);
    expect(cementB.o.dieuChuyenDenSoLuong).toBe('15.0000');

    const srcForStorekeeperB = (await api(t.app, storekeeperB).get(cementB.nguon.dieuChuyenDenSoLuong.duongDanApi).expect(200)).body;
    expect(srcForStorekeeperB.tongSoBanGhi).toBe(1);
    expect(srcForStorekeeperB.tongSoLuong).toBe('15.0000');
    expect(srcForStorekeeperB.tongGiaTri).toBeNull(); // thủ kho không có KHO_XEM_GIA
    expect(srcForStorekeeperB.banGhi[0]).toMatchObject({
      id: null,
      soHieu: transferAtoBNumber,
      loai: 'PHIEU_KHO',
      loaiChiTiet: 'DIEU_CHUYEN',
      soLuong: '15.0000',
      giaTri: null,
      duocMo: false,
      duongDan: null,
    });
    await api(t.app, storekeeperB).get(`/phieu-kho/${transferAtoBId}`).expect(404);

    // Trong khi kế toán (có quyền cả dự án A và B) mở được chính phiếu điều chuyển đó:
    const srcForAccountant = (await api(t.app, accountant).get(cementB.nguon.dieuChuyenDenSoLuong.duongDanApi).expect(200)).body;
    expect(srcForAccountant.banGhi[0]).toMatchObject({
      id: transferAtoBId,
      soHieu: transferAtoBNumber,
      giaTri: '24000000',
      duocMo: true,
      duongDan: `phieu-kho/${transferAtoBId}`,
    });
  });

  it('M25 B.9 số 3: thủ kho chạy Tồn kho trong kỳ không có cột giá trị (cả API và Excel) và bị chặn khi gọi nguồn cột giá trị', async () => {
    const res = (
      await api(t.app, storekeeperA)
        .get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
        .expect(200)
    ).body;

    expect(res.daCheCot).toBe(true);
    expect(res.cot.some((c: { kieu: string }) => c.kieu === 'tien')).toBe(false);
    expect(res.cot.some((c: { ma: string }) => c.ma.includes('GiaTri'))).toBe(false);
    expect(res.tong).toEqual({});

    const cementRow = res.dong.find((r: { key: string }) => r.key === `${whA}:${matCement}`);
    expect(cementRow.o.tonCuoiSoLuong).toBe('78.0000');
    expect(Object.keys(cementRow.o).some((k) => k.includes('GiaTri'))).toBe(false);
    expect(Object.keys(cementRow.nguon).some((k) => k.includes('GiaTri'))).toBe(false);

    // Gọi tay nguồn của cột giá trị -> 403
    await api(t.app, storekeeperA)
      .get(`/bao-cao/TON_KHO_KY/nguon?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15&dongKey=${whA}:${matCement}&cot=nhapGiaTri`)
      .expect(403);

    // Xuất Excel của thủ kho: không chứa cột giá trị hay số tiền 124800000
    const excelRes = await api(t.app, storekeeperA)
      .get(`/bao-cao/TON_KHO_KY/xuat-excel?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const rows = await readXlsxRows(excelRes.body as Buffer);
    const text = rows.map((r) => r.join(' | ')).join('\n');
    expect(text).toContain(MANAGEMENT_DISCLAIMER);
    expect(text).toContain('78.0000');
    expect(text).not.toContain('(đồng)');
    expect(text).not.toContain('124800000');
    expect(text).not.toContain('72000000');
  });

  it('M25 B.9 số 4: xuất Excel báo cáo có tiền ghi nhật ký truy cập trước khi trả tệp và đúng nội dung tệp', async () => {
    const before = new Date();
    const excelRes = await api(t.app, accountant)
      .get(`/bao-cao/TON_KHO_KY/xuat-excel?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const rows = await readXlsxRows(excelRes.body as Buffer);
    const text = rows.map((r) => r.join(' | ')).join('\n');
    expect(text).toContain('Tồn kho trong kỳ (TON_KHO_KY)');
    expect(text).toContain('01/09/2026 – 15/09/2026');
    expect(text).toContain(MANAGEMENT_DISCLAIMER);
    expect(text).toContain('Tồn cuối (đồng)');
    expect(text).toContain('124800000');
    expect(text).toContain('TỔNG CỘNG');
    expect(text).toContain('142800000'); // 124.800.000 + 18.000.000

    // Nhật ký truy cập đã ghi dòng XUAT_NHAY_CAM nhóm DON_GIA cho đúng dự án A
    const logs = (
      await api(t.app, admin)
        .get(`/nhat-ky-truy-cap?nguoiDungId=${accountant.id}&loai=XUAT_NHAY_CAM&nhom=DON_GIA`)
        .expect(200)
    ).body;
    const match = logs.dong.find((r: { duongDan: string }) => r.duongDan === '/api/bao-cao/TON_KHO_KY/xuat-excel');
    expect(match).toBeDefined();
    expect(match).toMatchObject({
      loai: 'XUAT_NHAY_CAM',
      nhom: 'DON_GIA',
      nguoiDungId: accountant.id,
      duAnId: projectA,
      phuongThuc: 'GET',
      chiTiet: { duongDan: 'bao-cao/:ma/xuat-excel', maBaoCao: 'TON_KHO_KY', duocXemGiaKho: true },
    });
    expect(new Date(match.luc).getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);

    // Người không có quyền kho không xuất được và không để lại dòng nhật ký xuất
    await api(t.app, siteEngA)
      .get(`/bao-cao/TON_KHO_KY/xuat-excel?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`)
      .expect(403);
    const siteEngLogs = (await api(t.app, admin).get(`/nhat-ky-truy-cap?nguoiDungId=${siteEngA.id}&loai=XUAT_NHAY_CAM`).expect(200)).body;
    expect(siteEngLogs.tong).toBe(0);
  });

  it('M25 B.9 số 7: tài khoản ngoài không gọi được bất kỳ API nào của danh mục báo cáo', async () => {
    for (const ext of [tvgsExt, ownerExt, subExt]) {
      await api(t.app, ext).get('/bao-cao/danh-muc').expect(403);
      await api(t.app, ext).get('/bao-cao').expect(403);
      await api(t.app, ext).get(`/bao-cao/TON_KHO_KY?projectId=${projectA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(403);
      await api(t.app, ext)
        .get(`/bao-cao/TON_KHO_KY/nguon?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15&dongKey=${whA}:${matCement}&cot=nhapSoLuong`)
        .expect(403);
      await api(t.app, ext).get(`/bao-cao/TON_KHO_KY/xuat-excel?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(403);
      await api(t.app, ext).post('/bao-cao/TON_KHO_KY/luu', { thamSo: { khoId: whA } }).expect(403);
      await api(t.app, ext).get('/bao-cao/da-luu').expect(403);
    }
  });

  it('danh mục lọc theo quyền và cấu hình AppSetting baoCao (vai trò và số dòng tối đa Excel)', async () => {
    // Kỹ thuật hiện trường không có KHO_XEM -> không thấy TON_KHO_KY trong danh mục
    const engCat = (await api(t.app, siteEngA).get('/bao-cao/danh-muc').expect(200)).body;
    expect(engCat.nhom).toHaveLength(7); // M32-8: thêm nhóm MAU_CONG_TY
    expect(engCat.baoCao.map((b: { ma: string }) => b.ma)).not.toContain('TON_KHO_KY');

    // Thủ kho thấy TON_KHO_KY
    const skCat = (await api(t.app, storekeeperA).get('/bao-cao/danh-muc').expect(200)).body;
    expect(skCat.baoCao.map((b: { ma: string }) => b.ma)).toContain('TON_KHO_KY');

    // Thủ kho không sửa được cấu hình
    await api(t.app, storekeeperA).put('/bao-cao/cau-hinh', { soDongToiDaXuatExcel: 10 }).expect(403);

    // Quản trị giới hạn TON_KHO_KY chỉ hiện cho KE_TOAN và giới hạn xuất Excel = 1 dòng
    await api(t.app, admin)
      .put('/bao-cao/cau-hinh', { hienTheoVaiTro: { TON_KHO_KY: ['KE_TOAN'] }, soDongToiDaXuatExcel: 1 })
      .expect(200);
    try {
      const skCatAfter = (await api(t.app, storekeeperA).get('/bao-cao/danh-muc').expect(200)).body;
      expect(skCatAfter.baoCao.map((b: { ma: string }) => b.ma)).not.toContain('TON_KHO_KY');
      await api(t.app, storekeeperA).get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(403);

      // Kế toán vẫn chạy được, nhưng xuất Excel 2 dòng bị chặn vì vượt giới hạn 1 dòng
      await api(t.app, accountant).get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(200);
      await api(t.app, accountant).get(`/bao-cao/TON_KHO_KY/xuat-excel?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(400);
    } finally {
      // Khôi phục cấu hình mặc định
      await api(t.app, admin).put('/bao-cao/cau-hinh', { hienTheoVaiTro: {}, soDongToiDaXuatExcel: 50_000 }).expect(200);
    }
  });

  it('SavedReportRun tùy chọn: chạy bình thường không lưu; bấm Lưu tạo bản lưu + Attachment và bảo vệ quyền che giá khi tải', async () => {
    const countBefore = await t.prisma.savedReportRun.count({ where: { projectId: projectA } });
    // Chạy báo cáo bình thường KHÔNG tạo bản lưu
    await api(t.app, accountant).get(`/bao-cao/TON_KHO_KY?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-15`).expect(200);
    expect(await t.prisma.savedReportRun.count({ where: { projectId: projectA } })).toBe(countBefore);

    // Kế toán bấm "Lưu bản này" (có giá trị, daCheCot = false, quyenCotDaMo = ['KHO_XEM_GIA'])
    const savedByAcc = (
      await api(t.app, accountant)
        .post('/bao-cao/TON_KHO_KY/luu', {
          thamSo: { khoId: whA, tuNgay: '2026-09-01', denNgay: '2026-09-15' },
          ghiChu: 'Chốt số đối chiếu giữa tháng 9 giả lập',
        })
        .expect(201)
    ).body;
    expect(savedByAcc).toMatchObject({
      maBaoCao: 'TON_KHO_KY',
      projectId: projectA,
      soDong: 2,
      daCheCot: false,
      quyenCotDaMo: ['KHO_XEM_GIA'],
      ghiChu: 'Chốt số đối chiếu giữa tháng 9 giả lập',
    });
    expect(savedByAcc.tepId).toBeTruthy();
    expect(savedByAcc.sha256).toMatch(/^[a-f0-9]{64}$/);

    // Kế toán tải lại bản lưu thành công (và kiểm tra toàn vẹn)
    const dl = await api(t.app, accountant)
      .get(`/bao-cao/da-luu/${savedByAcc.id}/tai`)
      .buffer(true)
      .parse((resStream, cb) => {
        const chunks: Buffer[] = [];
        resStream.on('data', (c: Buffer) => chunks.push(c));
        resStream.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const dlRows = await readXlsxRows(dl.body as Buffer);
    expect(dlRows.map((r) => r.join(' ')).join('\n')).toContain('124800000');

    // Thủ kho A (không có KHO_XEM_GIA) KHÔNG thấy và KHÔNG tải được bản lưu có giá của kế toán (cả /da-luu lẫn /tep)
    const listForSk = (await api(t.app, storekeeperA).get(`/bao-cao/da-luu?projectId=${projectA}`).expect(200)).body;
    expect(listForSk.some((r: { id: string }) => r.id === savedByAcc.id)).toBe(false);
    await api(t.app, storekeeperA).get(`/bao-cao/da-luu/${savedByAcc.id}/tai`).expect(403);
    await api(t.app, storekeeperA).get(`/tep/${savedByAcc.tepId}`).expect(403);

    // Thủ kho A tự lưu bản của mình (đã che giá, quyenCotDaMo = []) thì tải lại được bình thường
    const savedBySk = (
      await api(t.app, storekeeperA)
        .post('/bao-cao/TON_KHO_KY/luu', { thamSo: { khoId: whA, tuNgay: '2026-09-01', denNgay: '2026-09-15' } })
        .expect(201)
    ).body;
    expect(savedBySk).toMatchObject({ daCheCot: true, quyenCotDaMo: [] });
    await api(t.app, storekeeperA).get(`/bao-cao/da-luu/${savedBySk.id}/tai`).expect(200);
  });
});
