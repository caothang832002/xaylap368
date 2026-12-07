// M32-14 (docs/67 mục 4.5 điểm 4, mục 4.7 điểm 5; mục 7 số 13, 14, 15, 17): báo cáo "Tồn kho vật tư kỹ thuật theo công trình"
// (TON_KHO_VAT_TU_CONG_TRINH). Kiểm: tồn kho bằng sổ kho tại denNgay (gộp các kho công trình của dự án); thép có mét dài quy đổi,
// đơn trọng, khối lượng tấn; tổng chỉ cộng thành tiền và khối lượng tấn; người không có KHO_XEM_GIA không có cột giá; Excel theo
// bố cục không ô lỗi, SUM đúng; nhóm vật tư kỹ thuật theo cấu hình; tài khoản ngoài bị chặn. Dữ liệu đều là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TECH_MATERIAL_SETTING_KEY } from '../../app/server/src/config-templates/config-templates.controller.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import { buildTechnicalStockRows, isTechnical, lengthForDisplay, technicalStockTotals, tonsOf, type TsMaterial } from '../../app/server/src/reports/catalog/technical-stock-calc.js';
import { parseTechnicalStockParams, TECH_MATERIAL_KEY } from '../../app/server/src/reports/catalog/technical-stock.report.js';
import { columnLetter } from '../../app/server/src/reports/report-layout-excel.js';
import { LayoutInput, resolveLayout, sanitizeLayout } from '../../app/server/src/reports/report-layout.js';
import type { ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const Q = (n: string) => BigInt(n.replace('.', '')) * (n.includes('.') ? 10n ** BigInt(4 - n.split('.')[1]!.length) : 10_000n);

describe('M32-14: tồn kho vật tư kỹ thuật theo công trình (hàm thuần)', () => {
  it('docs/67 mục 4.7 điểm 5: mét dài quy đổi làm tròn 2 chữ số; tấn từ kg làm tròn một lần; đơn vị khác kg/tấn thì không có', () => {
    expect(lengthForDisplay(Q('1096.2360'), Q('0.888'), 'kg')).toBe('1234.50');
    expect(lengthForDisplay(Q('1.0962'), Q('0.888'), 'tấn')).toBe('1234.46');
    expect(lengthForDisplay(Q('10'), Q('0.888'), 'cây')).toBeNull();
    expect(tonsOf(Q('1596.2360'), 'kg')).toBe(Q('1.5962'));
    expect(tonsOf(Q('2.5'), 'tấn')).toBe(Q('2.5'));
    expect(tonsOf(Q('3'), 'm3')).toBeNull();
  });

  it('docs/67 mục 4.5 điểm 4: nhóm vật tư kỹ thuật theo cấu hình (trống = mọi vật tư, không phân biệt hoa thường)', () => {
    expect(isTechnical('Văn phòng phẩm', [])).toBe(true);
    expect(isTechnical(' thép ', ['Thép', 'Cát'])).toBe(true);
    expect(isTechnical('Văn phòng phẩm', ['Thép'])).toBe(false);
    expect(isTechnical(null, ['Thép'])).toBe(false);
  });

  it('docs/67 mục 4.5 điểm 4: gộp kho công trình của dự án; che giá thì không có ô giá; tổng chỉ thành tiền và tấn thép', () => {
    const materials = new Map<string, TsMaterial>([
      ['s', { id: 's', code: 'VT-THEP', name: 'Thép giả lập', unit: 'kg', group: 'Thép', unitWeight: Q('0.888') }],
      ['c', { id: 'c', code: 'VT-CAT', name: 'Cát giả lập', unit: 'm3', group: 'Cát', unitWeight: null }],
      ['z', { id: 'z', code: 'VT-HET', name: 'Đã hết tồn', unit: 'kg', group: 'Thép', unitWeight: null }],
    ]);
    const input = {
      projects: [{ id: 'p', code: 'CT-1', name: 'Công trình giả lập' }],
      warehouses: [{ id: 'w1', projectId: 'p' }, { id: 'w2', projectId: 'p' }],
      balances: [
        { warehouseId: 'w1', materialId: 's', quantity: Q('1096.2360'), value: 16_443_540n },
        { warehouseId: 'w2', materialId: 's', quantity: Q('500'), value: 8_000_000n },
        { warehouseId: 'w1', materialId: 'c', quantity: Q('100'), value: 30_000_000n },
        { warehouseId: 'w1', materialId: 'z', quantity: 0n, value: 0n },
        { warehouseId: 'khac', materialId: 'c', quantity: Q('999'), value: 1n },
      ],
      materials,
      groups: [],
    };
    const rows = buildTechnicalStockRows({ ...input, showPrice: true });
    expect(rows.map((r) => r.o.maVatTu)).toEqual(['VT-CAT', 'VT-THEP']);
    const steel = rows.find((r) => r.materialId === 's')!.o;
    expect(steel).toMatchObject({ khoiLuongTon: '1596.2360', thanhTien: 24_443_540n, donGiaBinhQuan: 15_313n, metDaiQuyDoi: '1797.56', donTrong: '0.8880', khoiLuongTan: '1.5962' });
    expect(rows.find((r) => r.materialId === 'c')!.o).toMatchObject({ metDaiQuyDoi: null, khoiLuongTan: null });
    expect(technicalStockTotals(rows, true)).toEqual({ thanhTien: 54_443_540n, khoiLuongTan: '1.5962' });
    const hidden = buildTechnicalStockRows({ ...input, showPrice: false });
    expect('thanhTien' in hidden[0]!.o).toBe(false);
    expect('donGiaBinhQuan' in hidden[0]!.o).toBe(false);
    expect(technicalStockTotals(hidden, false)).toEqual({ khoiLuongTan: '1.5962' });
  });

  it('docs/67 mục 3.5, 4.6 điểm 5: bố cục mẫu 368 chỉ dùng mã cột có thật; che giá thì nhóm "Tồn kho" co còn một cột', () => {
    const template = JSON.parse(readFileSync(join(__dirname, '../../app/server/config-templates/mau-368.json'), 'utf8'));
    const layout = LayoutInput.parse(template.baoCao.boCuc.TON_KHO_VAT_TU_CONG_TRINH);
    const report = findReport('TON_KHO_VAT_TU_CONG_TRINH')!;
    expect(sanitizeLayout(layout, report.cot.map((c) => c.ma))).toEqual(layout);
    const masked = { maBaoCao: report.ma, tenBaoCao: report.ten, thamSo: { denNgay: '2026-09-30' }, cot: report.cot.filter((c) => !c.quyenXem), dong: [] } as unknown as ReportRunOutput;
    const resolved = resolveLayout(masked, layout);
    const stock = resolved.tang[0]!.find((g) => g.nhan === 'Tồn kho')!;
    expect(stock.den - stock.tu).toBe(0);
    expect(resolved.tieuDe).toBe('Tồn kho vật tư kỹ thuật theo công trình đến ngày 2026-09-30');
  });

  it('docs/67 mục 3.5: báo cáo thuộc nhóm MAU_CONG_TY, cần KHO_XEM, khóa cấu hình nhóm vật tư trùng bộ cấu hình mẫu', () => {
    const report = findReport('TON_KHO_VAT_TU_CONG_TRINH');
    expect(report?.nhom).toBe('MAU_CONG_TY');
    expect(report?.quyenCan).toEqual(['KHO_XEM']);
    expect(TECH_MATERIAL_KEY).toBe(TECH_MATERIAL_SETTING_KEY);
    expect(() => parseTechnicalStockParams({ denNgay: '2026-13-01' })).toThrow();
    expect(parseTechnicalStockParams({}, '2026-12-07').toIso).toBe('2026-12-07');
  });
});

describe.skipIf(!hasDatabase)('M32-14: tồn kho vật tư kỹ thuật theo công trình (PostgreSQL)', () => {
  let t: TestApp;
  let supply: TestUser;
  let priced: TestUser; // PHONG_VAT_TU + THU_KHO theo dự án: xem giá kho
  let storekeeper: TestUser; // THU_KHO theo dự án: KHO_XEM, không có KHO_XEM_GIA
  let projectId: string;
  let otherProject: string;
  let steelId: string;
  let techGroups: string[];
  const QUERY = () => `denNgay=2026-09-30&projectId=${projectId}`;

  const xlsx = (user: TestUser, url: string) => api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => cb(null, Buffer.concat(chunks)));
  });

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M32-14');
    otherProject = await createProject(t.prisma, 'Dự án giả lập M32-14 khác');
    supply = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId: null }, { role: 'THU_KHO', projectId: null }]);
    priced = await createUser(t.prisma, [{ role: 'PHONG_VAT_TU', projectId }, { role: 'THU_KHO', projectId }]);
    storekeeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    const material = async (body: Record<string, unknown>) => (await api(t.app, supply).post('/vat-tu', { ma: uniq('VT-M32-14'), ...body }).expect(201)).body.id as string;
    steelId = await material({ ten: 'Thép D12 giả lập M32-14', donVi: 'kg', nhom: 'Thép', duongKinhMm: 12, donTrongKgM: '0.888' });
    const sand = await material({ ten: 'Cát giả lập M32-14', donVi: 'm3', nhom: 'Cát' });
    const stationery = await material({ ten: 'Giấy giả lập M32-14', donVi: 'ram', nhom: 'Văn phòng phẩm giả lập M32-14' });
    const warehouse = async (pid: string, label: string) => (await api(t.app, supply).post('/kho', { ma: uniq('K'), ten: `Kho ${label} giả lập M32-14`, loai: 'CONG_TRINH', projectId: pid }).expect(201)).body.id as string;
    const whA = await warehouse(projectId, 'A');
    const whB = await warehouse(projectId, 'B');
    const whO = await warehouse(otherProject, 'O');
    const post = async (wh: string, ngay: string, dong: Record<string, unknown>[]) => {
      const res = await api(t.app, supply).post(`/kho/${wh}/phieu`, { loai: 'PHIEU_NHAP', ngay, dong });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      await api(t.app, supply).post(`/phieu-kho/${res.body.id}/ghi-so`, {}).expect(201);
    };
    await post(whA, '2026-09-02', [{ vatTuId: steelId, soMetDai: '1234,5', donGia: '15000' }, { vatTuId: sand, soLuong: '100', donGia: '300000' }, { vatTuId: stationery, soLuong: '10', donGia: '5000' }]);
    await post(whB, '2026-09-03', [{ vatTuId: steelId, soLuong: '500', donGia: '16000' }]);
    await post(whA, '2026-10-05', [{ vatTuId: sand, soLuong: '50', donGia: '300000' }]); // sau ngày xem
    await post(whO, '2026-09-02', [{ vatTuId: sand, soLuong: '7', donGia: '300000' }]); // dự án khác
    const setting = await t.prisma.appSetting.findUnique({ where: { key: TECH_MATERIAL_SETTING_KEY } });
    const list = (setting?.value as { nhom?: unknown } | null)?.nhom;
    techGroups = Array.isArray(list) ? (list as string[]) : [];
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('docs/67 mục 7 số 13: tồn kho bằng sổ kho tại denNgay, gộp hai kho công trình; thép có mét dài, đơn trọng, tấn', async () => {
    const res = await api(t.app, priced).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?${QUERY()}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = res.body.dong as { key: string; nhom: string; o: Record<string, string | null> }[];
    const steel = rows.find((r) => r.key === `${projectId}:${steelId}`)!.o;
    expect(steel.khoiLuongTon).toBe('1596.2360');
    expect(steel.thanhTien).toBe(String(16_443_540 + 8_000_000));
    expect(steel.metDaiQuyDoi).toBe('1797.56');
    expect(steel.donTrong).toBe('0.8880');
    expect(steel.khoiLuongTan).toBe('1.5962');
    const sand = rows.find((r) => r.o.tenVatTu === 'Cát giả lập M32-14')!.o;
    expect(sand.khoiLuongTon).toBe('100.0000'); // phiếu 05/10 sau ngày xem không tính; kho dự án khác không tính
    // Đối chiếu sổ kho M9 trực tiếp.
    const ledger = await t.prisma.stockEntry.aggregate({ _sum: { value: true }, where: { materialId: steelId, date: { lte: new Date('2026-09-30T00:00:00.000Z') } } });
    expect(BigInt(steel.thanhTien!)).toBe(ledger._sum.value);
    const hasStationery = rows.some((r) => r.o.tenVatTu === 'Giấy giả lập M32-14');
    expect(hasStationery).toBe(techGroups.length === 0); // cấu hình trống = mọi vật tư; mẫu 368 không có nhóm này
    expect(BigInt(res.body.tong.thanhTien)).toBe(rows.reduce((s, r) => s + BigInt(r.o.thanhTien!), 0n));
    expect(res.body.tong.khoiLuongTan).toBe('1.5962');
    // Liên kết nguồn: hai phiếu nhập thép, cộng lại bằng ô.
    const src = await api(t.app, priced).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH/nguon?${QUERY()}&dongKey=${projectId}:${steelId}&cot=khoiLuongTon`);
    expect(src.status, JSON.stringify(src.body)).toBe(200);
    expect(src.body.tongSoBanGhi).toBe(2);
    expect(src.body.tongSoLuong).toBe('1596.2360');
  });

  it('docs/67 mục 7 số 14: Excel theo bố cục — nhóm theo công trình, SUM thành tiền có giá trị sẵn bằng tổng máy chủ, tổng tấn thép, không ô lỗi', async () => {
    const run = (await api(t.app, priced).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?${QUERY()}`)).body;
    const res = await xlsx(priced, `/bao-cao/TON_KHO_VAT_TU_CONG_TRINH/xuat-excel-bo-cuc?${QUERY()}`);
    expect(res.status, String(res.body)).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    let header = -1;
    let grand = -1;
    sheet.eachRow((row, r) => {
      const values = (row.values as unknown[]).slice(1);
      if (values.includes('Thành tiền')) header = r;
      if (values.includes('TỔNG CỘNG')) grand = r;
      for (const v of values) expect(typeof v === 'string' && /^#(REF!|VALUE!|DIV\/0!|N\/A|NAME\?)/.test(v)).toBe(false);
    });
    expect(header).toBeGreaterThan(0);
    expect(grand).toBeGreaterThan(header);
    const headers = (sheet.getRow(header).values as unknown[]).slice(1);
    const money = sheet.getCell(`${columnLetter(headers.indexOf('Thành tiền') + 1)}${grand}`).value as { formula: string; result: number };
    expect(BigInt(money.result)).toBe(BigInt(run.tong.thanhTien));
    const tons = sheet.getCell(`${columnLetter(headers.indexOf('Khối lượng thép (tấn)') + 1)}${grand}`).value as { result: number };
    expect(tons.result).toBeCloseTo(1.5962, 4);
    const qtyTotal = sheet.getCell(`${columnLetter(headers.indexOf('Khối lượng tồn') + 1)}${grand}`).value;
    expect(qtyTotal === null || qtyTotal === undefined || qtyTotal === '').toBe(true); // không cộng khối lượng khác đơn vị
  });

  it('docs/67 mục 7 số 15: thủ kho không có KHO_XEM_GIA — không có cột giá ở API và Excel, vẫn có tổng tấn thép', async () => {
    const res = await api(t.app, storekeeper).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?${QUERY()}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.daCheCot).toBe(true);
    expect(res.body.cot.map((c: { ma: string }) => c.ma)).not.toContain('thanhTien');
    expect(res.body.dong.every((r: { o: Record<string, unknown> }) => !('thanhTien' in r.o) && !('donGiaBinhQuan' in r.o))).toBe(true);
    expect((await api(t.app, storekeeper).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH/nguon?${QUERY()}&dongKey=${projectId}:${steelId}&cot=thanhTien`)).status).toBe(403);
    const file = await xlsx(storekeeper, `/bao-cao/TON_KHO_VAT_TU_CONG_TRINH/xuat-excel-bo-cuc?${QUERY()}`);
    expect(file.status).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(file.body as unknown as ArrayBuffer);
    const all: unknown[] = [];
    workbook.worksheets[0]!.eachRow((row) => all.push(...(row.values as unknown[])));
    expect(all).not.toContain('Thành tiền');
    expect(all).not.toContain('Đơn giá bình quân');
    expect(all).toContain('Khối lượng thép (tấn)');
  });

  it('docs/67 mục 4.5, 7 số 17: không chọn dự án thì chỉ dự án được xem; dự án ngoài phạm vi 404; tài khoản ngoài 403', async () => {
    const res = await api(t.app, storekeeper).get('/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?denNgay=2026-09-30');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(new Set(res.body.dong.map((r: { key: string }) => r.key.split(':')[0]))).toEqual(new Set([projectId]));
    expect((await api(t.app, storekeeper).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?denNgay=2026-09-30&projectId=${otherProject}`)).status).toBe(404);
    const outsider = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    expect((await api(t.app, outsider).get(`/bao-cao/TON_KHO_VAT_TU_CONG_TRINH?${QUERY()}`)).status).toBe(403);
  });
});
