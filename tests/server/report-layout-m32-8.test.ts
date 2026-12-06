// M32-8 (docs/67 mục 3.5, 4.6; mục 7 số 14, 15): bộ ghi Excel theo bố cục — tiền dạng số, tiêu đề nhiều tầng, nhóm dòng, dòng tổng SUM
// có giá trị sẵn bằng tổng bigint của máy chủ, khối ký, đọc lại kiểm không ô lỗi; cấu hình baoCao.boCuc (mã cột lạ bị loại khi lưu);
// cột che theo quyền bị loại và nhóm tiêu đề co lại; xuất có tiền ghi nhật ký truy cập. Dữ liệu đều là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { reportConfigOf } from '../../app/server/src/reports/report-config.js';
import { buildLayoutWorkbook, columnLetter, LayoutExportError, quantityScaled, verifyLayoutWorkbook, writeLayoutXlsx } from '../../app/server/src/reports/report-layout-excel.js';
import { LayoutInput, resolveLayout, sanitizeLayout, type ReportLayout } from '../../app/server/src/reports/report-layout.js';
import type { ReportColumnDef, ReportOutputRow, ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const COLS: ReportColumnDef[] = [
  { ma: 'maDuAn', ten: 'Mã công trình', kieu: 'chu' },
  { ma: 'tenDuAn', ten: 'Tên công trình', kieu: 'chu' },
  { ma: 'giaTriHopDong', ten: 'Giá trị hợp đồng', kieu: 'tien', coTong: true },
  { ma: 'sanLuongNam', ten: 'Sản lượng năm', kieu: 'tien', coTong: true },
  { ma: 'khoiLuong', ten: 'Khối lượng', kieu: 'khoiLuong', coTong: true, donVi: 'tấn' },
  { ma: 'tyLe', ten: 'Tỷ lệ', kieu: 'phanVan', coTong: true },
  { ma: 'ngayKy', ten: 'Ngày ký', kieu: 'ngay' },
];

const row = (key: string, nhom: string | null, o: ReportOutputRow['o']): ReportOutputRow => ({ key, nhom, o, nguon: {} });

function sumOf(rows: ReportOutputRow[], ma: string): bigint {
  return rows.reduce((acc, item) => acc + BigInt(item.o[ma] as bigint), 0n);
}

function output(rows: ReportOutputRow[], cot: ReportColumnDef[] = COLS, extra: Partial<ReportRunOutput> = {}): ReportRunOutput {
  return {
    maBaoCao: 'BAO_CAO_GIA_LAP', tenBaoCao: 'Báo cáo giả lập', nhom: 'MAU_CONG_TY', tenNhom: 'Báo cáo theo mẫu công ty', cachTinh: '', thamSo: { nam: 2026, denNgay: '2026-12-06' },
    nhanThamSo: 'Năm 2026', projectId: null, chayLuc: new Date('2026-12-06T03:00:00.000Z'), nguoiChay: { id: 'u1', tenDangNhap: 'gia-lap', hoTen: 'Người chạy giả lập' },
    cot, daCheCot: false, quyenCotDaMo: [], dong: rows,
    tong: Object.fromEntries(cot.filter((c) => c.coTong && c.kieu === 'tien').map((c) => [c.ma, sumOf(rows, c.ma)])),
    ghiChu: [], ...extra,
  };
}

const ROWS: ReportOutputRow[] = [
  row('a', 'THI_CONG', { maDuAn: 'CT-01', tenDuAn: 'Cầu giả lập 1', giaTriHopDong: 900_000_000_000_000n, sanLuongNam: 1_234_567_891n, khoiLuong: '12.3456', tyLe: 500, ngayKy: '2026-03-01' }),
  row('b', 'THI_CONG', { maDuAn: 'CT-02', tenDuAn: 'Cầu giả lập 2', giaTriHopDong: 7n, sanLuongNam: 2_000n, khoiLuong: '0.0004', tyLe: null, ngayKy: null }),
  row('c', 'KHAC', { maDuAn: 'CT-03', tenDuAn: 'Đường giả lập', giaTriHopDong: 1_000_000n, sanLuongNam: 0n, khoiLuong: '1', tyLe: 10_000, ngayKy: '2026-05-02' }),
];

const LAYOUT: ReportLayout = LayoutInput.parse({
  tieuDe: 'TỔNG HỢP GIẢ LẬP NĂM {nam}',
  dongPhu: ['Đến ngày {denNgay}'],
  tangTieuDe: [
    [{ nhan: 'Giá trị', gomCot: ['giaTriHopDong', 'sanLuongNam'] }],
    [{ nhan: 'Hợp đồng', gomCot: ['giaTriHopDong'] }],
  ],
  thuTuCot: ['tenDuAn', 'maDuAn'],
  anCot: ['ngayKy'],
  nhanCot: { maDuAn: 'Mã CT' },
  nhomDong: [
    { ma: 'DANG', nhan: 'Các công trình đang thi công', dieuKien: ['THI_CONG'] },
    { ma: 'RONG', nhan: 'Nhóm rỗng giả lập', dieuKien: ['KHONG_CO'] },
    { ma: 'KHAC', nhan: 'Công trình khác' },
  ],
  khoiKy: [{ chucDanh: 'Người lập', ghiChu: '(Ký, ghi rõ họ tên)' }, { chucDanh: 'Giám đốc', ghiChu: '' }],
});

async function sheetOf(buffer: Buffer): Promise<ExcelJS.Worksheet> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook.worksheets[0]!;
}

function findRow(sheet: ExcelJS.Worksheet, text: string): number {
  for (let r = 1; r <= sheet.rowCount; r++) {
    const values = (sheet.getRow(r).values as unknown[]).slice(1);
    if (values.some((value) => value === text)) return r;
  }
  return -1;
}

describe('M32-8: bố cục và bộ ghi Excel theo bố cục (hàm thuần)', () => {
  it('docs/67 mục 3.5: mã cột lạ trong bố cục bị loại; nhóm tiêu đề mất hết cột thì bỏ; bố cục hỏng khi đọc cấu hình thì bỏ qua', () => {
    const dirty = LayoutInput.parse({
      thuTuCot: ['tenDuAn', 'cotLa'], anCot: ['cotLa'], nhanCot: { cotLa: 'X', maDuAn: 'Mã' },
      tangTieuDe: [[{ nhan: 'Lạ', gomCot: ['cotLa'] }, { nhan: 'Giá trị', gomCot: ['giaTriHopDong', 'cotLa'] }]],
    });
    const clean = sanitizeLayout(dirty, COLS.map((c) => c.ma));
    expect(clean.thuTuCot).toEqual(['tenDuAn']);
    expect(clean.anCot).toEqual([]);
    expect(clean.nhanCot).toEqual({ maDuAn: 'Mã' });
    expect(clean.tangTieuDe).toEqual([[{ nhan: 'Giá trị', gomCot: ['giaTriHopDong'] }]]);
    expect(LayoutInput.safeParse({ tangTieuDe: [[], [], [], []] }).success).toBe(false); // tối đa 3 tầng
    const config = reportConfigOf({ boCuc: { A: { tieuDe: 'Được' }, B: { tangTieuDe: 'hỏng' } } });
    expect(Object.keys(config.boCuc)).toEqual(['A']);
  });

  it('docs/67 mục 4.6 điểm 5: cột che theo quyền bị loại khỏi bố cục, nhóm tiêu đề co lại; nhóm mất hết cột thì bỏ', () => {
    const masked = COLS.filter((c) => c.kieu !== 'tien'); // người không có quyền xem tiền
    const plan = resolveLayout(output(ROWS.map((r) => ({ ...r, o: { ...r.o, giaTriHopDong: null, sanLuongNam: null } })), masked, { tong: {} }), LAYOUT);
    expect(plan.cot.map((c) => c.ma)).toEqual(['tenDuAn', 'maDuAn', 'khoiLuong', 'tyLe']);
    expect(plan.tang).toEqual([]);
    const partial = resolveLayout(output(ROWS, COLS.filter((c) => c.ma !== 'sanLuongNam')), LAYOUT);
    expect(partial.tang).toEqual([[{ nhan: 'Giá trị', tu: 2, den: 2 }], [{ nhan: 'Hợp đồng', tu: 2, den: 2 }]]);
    expect(partial.tieuDe).toBe('TỔNG HỢP GIẢ LẬP NĂM 2026');
    expect(partial.dongPhu).toEqual(['Đến ngày 2026-12-06']);
    expect(partial.cot.find((c) => c.ma === 'maDuAn')?.nhan).toBe('Mã CT');
  });

  it('khối lượng cộng chính xác theo phần vạn; chữ cột Excel', () => {
    expect(quantityScaled('12.3456')).toBe(123_456n);
    expect(quantityScaled('-0.5')).toBe(-5_000n);
    expect(quantityScaled('1,25')).toBe(12_500n);
    expect(quantityScaled('1.23456')).toBeNull();
    expect([1, 26, 27, 52, 703].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AZ', 'AAA']);
  });

  it('docs/67 mục 7 số 14: không ô lỗi; SUM đúng dải dòng chi tiết từng nhóm; result = tổng bigint; tiền là ô số đúng từng đồng; nhóm rỗng không sinh SUM', async () => {
    const buffer = await writeLayoutXlsx(output(ROWS), LAYOUT);
    const sheet = await sheetOf(buffer);
    expect(sheet.getCell('A1').value).toBe('TỔNG HỢP GIẢ LẬP NĂM 2026');
    expect(findRow(sheet, 'Số liệu quản trị, không phải báo cáo theo mẫu nhà nước.')).toBeGreaterThan(0);
    // Hai tầng nhóm + dòng tiêu đề gốc; cột ẩn (Ngày ký) không có trong tệp.
    const base = findRow(sheet, 'Giá trị hợp đồng');
    // Cột không thuộc nhóm nào: ô tiêu đề gộp dọc từ tầng trên cùng xuống dòng tiêu đề gốc.
    expect(sheet.getCell(`A${base - 2}`).value).toBe('Tên công trình');
    expect(sheet.getCell(`A${base}`).isMerged).toBe(true);
    expect(sheet.getCell(`C${base - 2}`).value).toBe('Giá trị');
    expect(sheet.getCell(`C${base - 1}`).value).toBe('Hợp đồng');
    expect(sheet.getCell(`C${base}`).value).toBe('Giá trị hợp đồng');
    expect(sheet.getCell(`D${base}`).value).toBe('Sản lượng năm');
    expect(sheet.getCell(`E${base}`).value).toBe('Khối lượng (tấn)');
    expect(findRow(sheet, 'Ngày ký')).toBe(-1);
    // Nhóm "đang thi công": hai dòng chi tiết, tổng SUM đúng dải.
    const g1 = findRow(sheet, 'Các công trình đang thi công');
    expect(sheet.getCell(`A${g1 + 1}`).value).toBe('Cầu giả lập 1');
    expect(sheet.getCell(`C${g1 + 1}`).value).toBe(900_000_000_000_000); // ghi đúng từng đồng, dạng số
    expect(sheet.getCell(`C${g1 + 1}`).numFmt).toBe('#,##0');
    expect(sheet.getCell(`E${g1 + 1}`).value).toBe(12.3456);
    expect(sheet.getCell(`F${g1 + 1}`).value).toBe(0.05); // 500 phần vạn = 5%
    expect(sheet.getCell(`F${g1 + 2}`).value).toBeNull(); // tỷ lệ trống, không ghi công thức chia
    const t1 = g1 + 3;
    expect(sheet.getCell(`A${t1}`).value).toBe('Cộng Các công trình đang thi công');
    expect(sheet.getCell(`C${t1}`).value).toEqual({ formula: `SUM(C${g1 + 1}:C${g1 + 2})`, result: 900_000_000_000_007 });
    expect(sheet.getCell(`E${t1}`).value).toEqual({ formula: `SUM(E${g1 + 1}:E${g1 + 2})`, result: 12.346 });
    expect(sheet.getCell(`F${t1}`).value).toBeNull(); // tỷ lệ không cộng
    // Nhóm rỗng: dòng cộng ghi 0, không có công thức.
    const g2 = findRow(sheet, 'Nhóm rỗng giả lập');
    expect(sheet.getCell(`C${g2 + 1}`).value).toBe(0);
    // Tổng cộng = cộng các ô tổng nhóm có dòng (không cộng chồng).
    const g3 = findRow(sheet, 'Công trình khác');
    const t3 = g3 + 2;
    const grand = findRow(sheet, 'TỔNG CỘNG');
    expect(grand).toBe(t3 + 1);
    expect(sheet.getCell(`C${grand}`).value).toEqual({ formula: `C${t1}+C${t3}`, result: 900_000_001_000_007 });
    expect(sheet.getCell(`D${grand}`).value).toEqual({ formula: `D${t1}+D${t3}`, result: 1_234_569_891 });
    // Khối ký là dòng chữ dưới bảng.
    expect(findRow(sheet, 'Người lập')).toBeGreaterThan(grand);
    expect(findRow(sheet, 'Giám đốc')).toBeGreaterThan(grand);
    // Khổ in ngang A3, cố định dòng tiêu đề.
    expect(sheet.pageSetup.orientation).toBe('landscape');
    expect(sheet.views[0]).toMatchObject({ state: 'frozen', ySplit: base });
  });

  it('không nhóm dòng (bố cục mặc định): một dòng tổng cộng là SUM toàn dải; không có dòng nào thì ghi 0', async () => {
    const flat = ROWS.map((r) => ({ ...r, nhom: null }));
    const sheet = await sheetOf(await writeLayoutXlsx(output(flat), null));
    const base = findRow(sheet, 'Mã công trình');
    const grand = findRow(sheet, 'TỔNG CỘNG');
    expect(grand).toBe(base + 4);
    expect(sheet.getCell(`C${grand}`).value).toEqual({ formula: `SUM(C${base + 1}:C${base + 3})`, result: 900_000_001_000_007 });
    const empty = await sheetOf(await writeLayoutXlsx(output([]), null));
    const emptyGrand = findRow(empty, 'TỔNG CỘNG');
    expect(empty.getCell(`C${emptyGrand}`).value).toBe(0);
  });

  it('docs/67 mục 4.6 điểm 2: vượt 9.007.199.254.740.991 đồng thì báo lỗi xuất, không làm tròn; tổng vượt cũng báo lỗi', async () => {
    const huge = [row('x', null, { maDuAn: 'CT', tenDuAn: 'Lớn', giaTriHopDong: 9_007_199_254_740_992n, sanLuongNam: 0n, khoiLuong: '0', tyLe: null, ngayKy: null })];
    await expect(writeLayoutXlsx(output(huge), null)).rejects.toMatchObject({ ma: 'EXCEL_SO_QUA_LON' });
    const near = [1n, 2n].map((k) => row(`n${k}`, null, { maDuAn: 'CT', tenDuAn: 'Gần', giaTriHopDong: 9_000_000_000_000_000n, sanLuongNam: 0n, khoiLuong: '0', tyLe: null, ngayKy: null }));
    await expect(writeLayoutXlsx(output(near), null)).rejects.toBeInstanceOf(LayoutExportError);
  });

  it('tổng theo bố cục phải khớp dòng tổng của báo cáo; lệch thì báo lỗi, không trả tệp', async () => {
    await expect(writeLayoutXlsx(output(ROWS, COLS, { tong: { giaTriHopDong: 1n, sanLuongNam: sumOf(ROWS, 'sanLuongNam') } }), LAYOUT)).rejects.toMatchObject({ ma: 'EXCEL_TONG_LECH' });
  });

  it('docs/67 mục 4.6 điểm 4: bộ kiểm lại bắt được ô lỗi, SUM sai dải, tham chiếu trang khác, result lệch, thiếu ô tổng', async () => {
    const built = await buildLayoutWorkbook(output(ROWS), LAYOUT);
    expect(await verifyLayoutWorkbook(built.buffer, built.expectation)).toEqual([]);
    const [address, value] = [...built.expectation.totals.entries()][0]!;
    const tamper = async (change: (sheet: ExcelJS.Worksheet) => void) => {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(built.buffer as unknown as ArrayBuffer);
      change(workbook.worksheets[0]!);
      return verifyLayoutWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()), built.expectation);
    };
    const column = address.replace(/\d+$/, '');
    expect((await tamper((s) => { s.getCell(address).value = { formula: `SUM(${column}1:${column}2)`, result: value }; })).join(' ')).toMatch(/ngoài vùng dữ liệu/);
    expect((await tamper((s) => { s.getCell(address).value = { formula: 'Khac!C5', result: value }; })).join(' ')).toMatch(/trang khác/);
    expect((await tamper((s) => { s.getCell(address).value = { formula: `INDIRECT("${address}")`, result: value }; })).join(' ')).toMatch(/không được phép/);
    expect((await tamper((s) => { s.getCell(address).value = { formula: `SUM(${column}${built.expectation.dataStart}:${column}${built.expectation.dataStart})`, result: value + 1 }; })).join(' ')).toMatch(/khác tổng máy chủ/);
    expect((await tamper((s) => { s.getCell(address).value = value; })).join(' ')).toMatch(/thiếu ô tổng/);
    expect((await tamper((s) => { s.getCell('A1').value = { error: '#REF!' } as ExcelJS.CellErrorValue; })).join(' ')).toMatch(/ô lỗi/);
  });

  it('docs/67 mục 4.6 điểm 6: đường xuất theo bố cục là đường xuất nhạy cảm (ghi nhật ký truy cập)', () => {
    expect(findSensitiveRoute('GET', '/api/bao-cao/:ma/xuat-excel-bo-cuc')).toMatchObject({ kind: 'XUAT_NHAY_CAM' });
  });
});

describe.skipIf(!hasDatabase)('M32-8: cấu hình boCuc và xuất Excel theo bố cục (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let supply: TestUser; // PHONG_VAT_TU + THU_KHO: xem giá kho
  let storekeeper: TestUser; // THU_KHO theo dự án: có KHO_XEM, không có KHO_XEM_GIA
  let whA: string;
  let whB: string;
  let projectId: string;
  const DEFAULTS = { hienTheoVaiTro: {}, soDongToiDaXuatExcel: 50_000 };

  const xlsx = (user: TestUser, url: string) => api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => cb(null, Buffer.concat(chunks)));
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M32-8');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    storekeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    const material = (await api(t.app, supply).post('/vat-tu', { ma: uniq('TH'), ten: 'Thép giả lập M32-8', donVi: 'kg', nhom: 'Thép' }).expect(201)).body.id as string;
    whA = (await api(t.app, supply).post('/kho', { ma: uniq('KA'), ten: 'Kho A giả lập M32-8', loai: 'CONG_TRINH', projectId }).expect(201)).body.id as string;
    whB = (await api(t.app, supply).post('/kho', { ma: uniq('KB'), ten: 'Kho B giả lập M32-8', loai: 'CONG_TRINH', projectId }).expect(201)).body.id as string;
    for (const [warehouse, qty, price] of [[whA, '1000', '18000'], [whB, '250.5', '20000']] as const) {
      const created = (await api(t.app, supply).post(`/kho/${warehouse}/phieu`, { loai: 'PHIEU_NHAP', ngay: '2026-09-02', dong: [{ vatTuId: material, soLuong: qty, donGia: price }] }).expect(201)).body;
      await api(t.app, supply).post(`/phieu-kho/${created.id}/ghi-so`, {}).expect(201);
    }
  });

  afterAll(async () => {
    if (t) await api(t.app, admin).put('/bao-cao/cau-hinh', { ...DEFAULTS, boCuc: {} });
    await t?.close();
  });

  it('docs/67 mục 3.5, 7 số 15: lưu bố cục loại mã cột lạ; mã báo cáo lạ 400; người không cấu hình 403; xuất theo bố cục có nhóm theo kho, SUM đúng, nhật ký truy cập', async () => {
    await api(t.app, storekeeper).put('/bao-cao/cau-hinh', { ...DEFAULTS, boCuc: {} }).expect(403);
    await api(t.app, admin).put('/bao-cao/cau-hinh', { ...DEFAULTS, boCuc: { KHONG_CO: {} } }).expect(400);
    const saved = await api(t.app, admin).put('/bao-cao/cau-hinh', {
      ...DEFAULTS,
      boCuc: {
        TON_KHO_KY: {
          tieuDe: 'TỒN KHO GIẢ LẬP',
          anCot: ['maKho', 'tenKho', 'cotLa'],
          tangTieuDe: [[{ nhan: 'Nhập', gomCot: ['nhapSoLuong', 'nhapGiaTri', 'cotLa'] }, { nhan: 'Lạ', gomCot: ['cotLa'] }]],
          khoiKy: [{ chucDanh: 'Thủ kho', ghiChu: '(Ký, ghi rõ họ tên)' }],
        },
      },
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.boCuc.TON_KHO_KY.anCot).toEqual(['maKho', 'tenKho']);
    expect(saved.body.boCuc.TON_KHO_KY.tangTieuDe).toEqual([[{ nhan: 'Nhập', gomCot: ['nhapSoLuong', 'nhapGiaTri'] }]]);
    expect((await api(t.app, admin).get('/bao-cao/cau-hinh')).body.boCuc.TON_KHO_KY.tieuDe).toBe('TỒN KHO GIẢ LẬP');

    const query = `projectId=${projectId}&tuNgay=2026-09-01&denNgay=2026-09-30`;
    const res = await xlsx(supply, `/bao-cao/TON_KHO_KY/xuat-excel-bo-cuc?${query}`);
    expect(res.status, String(res.body)).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/theo-mau/);
    const sheet = await sheetOf(res.body as Buffer);
    expect(sheet.getCell('A1').value).toBe('TỒN KHO GIẢ LẬP');
    expect(findRow(sheet, 'Mã kho')).toBe(-1);
    const base = findRow(sheet, 'Nhập (SL)');
    expect(base).toBeGreaterThan(0);
    const headerValues = (sheet.getRow(base).values as unknown[]).slice(1);
    const importCol = columnLetter(headerValues.indexOf('Nhập (đồng)') + 1);
    expect(sheet.getCell(`${importCol}${base - 1}`).value).toBe('Nhập');
    const grand = findRow(sheet, 'TỔNG CỘNG');
    const total = sheet.getCell(`${importCol}${grand}`).value as { formula: string; result: number };
    expect(total.result).toBe(18_000_000 + 5_010_000);
    expect(total.formula).toMatch(/^[A-Z]+\d+\+[A-Z]+\d+$/); // hai nhóm (hai kho) — cộng hai ô tổng nhóm
    expect(findRow(sheet, 'Thủ kho')).toBeGreaterThan(grand);
    // Nhật ký truy cập ghi trước khi trả tệp.
    const log = await t.prisma.accessLog.findFirst({ where: { userId: supply.id, kind: 'XUAT_NHAY_CAM' }, orderBy: { at: 'desc' } });
    expect(log).not.toBeNull();
    expect(await t.prisma.auditLog.findFirst({ where: { entityType: 'Report', entityId: 'TON_KHO_KY', userId: supply.id, action: 'XUAT_EXCEL_BAO_CAO' } })).not.toBeNull();
  });

  it('docs/67 mục 7 số 15: thủ kho (không có KHO_XEM_GIA) xuất theo bố cục không có cột giá, nhóm tiêu đề co lại, không có dòng tổng tiền', async () => {
    const res = await xlsx(storekeeper, `/bao-cao/TON_KHO_KY/xuat-excel-bo-cuc?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-30`);
    expect(res.status, String(res.body)).toBe(200);
    const sheet = await sheetOf(res.body as Buffer);
    const base = findRow(sheet, 'Nhập (SL)');
    const headerValues = (sheet.getRow(base).values as unknown[]).slice(1);
    expect(headerValues).not.toContain('Nhập (đồng)');
    expect(headerValues).not.toContain('Tồn cuối (đồng)');
    const importCol = columnLetter(headerValues.indexOf('Nhập (SL)') + 1);
    expect(sheet.getCell(`${importCol}${base - 1}`).value).toBe('Nhập'); // nhóm "Nhập" co lại còn một cột
    expect(findRow(sheet, 'Lưu ý: Một số cột nhạy cảm (giá trị, đơn giá) đã được che theo phân quyền người xem.')).toBeGreaterThan(0);
    expect(findRow(sheet, 'TỔNG CỘNG')).toBe(-1); // không còn cột tiền nào có tổng
  });

  it('docs/67 mục 5: tài khoản ngoài không gọi được xuất theo bố cục', async () => {
    const outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    expect((await api(t.app, outsider).get(`/bao-cao/TON_KHO_KY/xuat-excel-bo-cuc?khoId=${whA}&tuNgay=2026-09-01&denNgay=2026-09-30`)).status).toBe(403);
  });
});
