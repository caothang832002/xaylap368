// M32-10 (docs/67 mục 4.5 điểm 2; mục 7 số 13, 14, 17): báo cáo "Thanh toán và tạm ứng – hoàn ứng theo tháng" (THANH_TOAN_TAM_UNG_THANG).
// Kiểm: hoàn ứng 12 tháng cộng lại bằng tổng AdvanceRecovery trong năm; thanh toán tháng bằng tổng thu M5; tiền tạm ứng không bị cộng
// hai lần (không cộng AdvanceDisbursement); tháng sau denNgay để trống; liên danh chỉ lấy phần 368; Excel theo bố cục không ô lỗi,
// SUM có giá trị sẵn bằng tổng bigint của máy chủ, số lớn ghi đúng từng đồng; quyền DONG_TIEN_XEM; tài khoản ngoài bị chặn.
// Mọi dữ liệu là giả lập.
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bucketOf,
  buildPaymentAdvanceRows,
  MONEY_COLUMNS,
  totalsOf,
} from '../../app/server/src/reports/catalog/payment-advance-monthly-calc.js';
import { parsePaymentAdvanceParams } from '../../app/server/src/reports/catalog/payment-advance-monthly.report.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import { columnLetter } from '../../app/server/src/reports/report-layout-excel.js';
import { LayoutInput, sanitizeLayout } from '../../app/server/src/reports/report-layout.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const TR = 1_000_000n;

describe('M32-10: thanh toán và tạm ứng – hoàn ứng theo tháng (hàm thuần)', () => {
  it('docs/67 mục 4.5: xếp ngày vào trước năm / tháng / không tính (sau denNgay hoặc năm sau)', () => {
    expect(bucketOf('2025-12-31', 2026, '2026-10-31')).toBe('TRUOC');
    expect(bucketOf('2026-01-01', 2026, '2026-10-31')).toBe(1);
    expect(bucketOf('2026-10-31', 2026, '2026-10-31')).toBe(10);
    expect(bucketOf('2026-11-01', 2026, '2026-10-31')).toBeNull();
  });

  it('docs/67 mục 4.5: tham số năm bắt buộc, denNgay trong năm, mặc định hôm nay hoặc 31/12 khi xem năm cũ', () => {
    expect(() => parsePaymentAdvanceParams({})).toThrow();
    expect(() => parsePaymentAdvanceParams({ nam: '2026', denNgay: '2027-01-01' })).toThrow();
    expect(() => parsePaymentAdvanceParams({ nam: '2026', denNgay: '2026-02-30' })).toThrow();
    expect(parsePaymentAdvanceParams({ nam: '2025' }, '2026-12-07').toIso).toBe('2025-12-31');
    expect(parsePaymentAdvanceParams({ nam: '2026' }, '2026-12-07').toIso).toBe('2026-12-07');
    expect(() => parsePaymentAdvanceParams({ nam: '2026', projectId: 'khong-phai-uuid' })).toThrow();
  });

  it('docs/67 mục 4.5 điểm 2, 7 số 13: lũy kế = Σ tháng, tích lũy = trước + năm, còn lại = tạm ứng − đã trừ − lũy kế; liên danh lấy phần 368 từng ô', () => {
    const rows = buildPaymentAdvanceRows({
      year: 2026,
      toIso: '2026-03-15',
      projects: [{ id: 'p1', code: 'CT-1', name: 'Công trình giả lập 1' }],
      contracts: [{ id: 'c1', projectId: 'p1' }, { id: 'cj', projectId: 'p1' }],
      cash: [
        { id: 'k0', projectId: 'p1', contractId: 'c1', date: '2025-06-01', amount: 7n * TR },
        { id: 'k1', projectId: 'p1', contractId: 'c1', date: '2026-01-10', amount: 5n * TR },
        { id: 'k2', projectId: 'p1', contractId: 'cj', date: '2026-03-01', amount: 10n * TR },
        { id: 'k3', projectId: 'p1', contractId: 'c1', date: '2026-03-16', amount: 99n * TR },
      ],
      advances: [{ id: 'a1', projectId: 'p1', contractId: 'c1', agreedAmount: 30n * TR }],
      recoveries: [
        { id: 'r0', projectId: 'p1', contractId: 'c1', advanceId: 'a1', date: '2025-12-20', amount: 4n * TR },
        { id: 'r1', projectId: 'p1', contractId: 'c1', advanceId: 'a1', date: '2026-02-05', amount: 3n * TR },
      ],
      share: new Map([['cj', (amount: bigint) => (amount * 4n) / 10n]]),
    });
    const o = rows[0]!.o;
    expect(o.ttTruoc).toBe(7n * TR);
    expect(o.tt01).toBe(5n * TR);
    expect(o.tt03).toBe(4n * TR); // liên danh: 40% của 10 triệu; phiếu 16/03 sau ngày xem không tính
    expect(o.tt04).toBeNull();
    expect(o.tt12).toBeNull();
    expect(o.ttLuyKeNam).toBe(9n * TR);
    expect(o.ttTichLuy).toBe(16n * TR);
    expect(o.tuTong).toBe(30n * TR);
    expect(o.tuDaTruTruoc).toBe(4n * TR);
    expect(o.hu02).toBe(3n * TR);
    expect(o.hu04).toBeNull();
    expect(o.huLuyKeNam).toBe(3n * TR);
    expect(o.tuConLai).toBe(23n * TR);
    expect(rows[0]!.nguon.tt03).toEqual([{ loai: 'TIEN_THU', id: 'k2' }]);
    expect(rows[0]!.nguon.tt04).toBeUndefined();
    const totals = totalsOf(rows);
    expect(totals.tt04).toBeNull();
    expect(totals.tuConLai).toBe(23n * TR);
    expect(Object.keys(totals)).toEqual([...MONEY_COLUMNS]);
  });

  it('docs/67 mục 3.5: bố cục mẫu 368 của báo cáo chỉ dùng mã cột có thật (hai tầng tiêu đề A/B và tháng)', () => {
    const template = JSON.parse(readFileSync(join(__dirname, '../../app/server/config-templates/mau-368.json'), 'utf8'));
    const layout = LayoutInput.parse(template.baoCao.boCuc.THANH_TOAN_TAM_UNG_THANG);
    const codes = findReport('THANH_TOAN_TAM_UNG_THANG')!.cot.map((c) => c.ma);
    expect(sanitizeLayout(layout, codes)).toEqual(layout);
    expect(layout.tangTieuDe).toHaveLength(2);
  });

  it('docs/67 mục 3.5: báo cáo đăng ký trong nhóm "Báo cáo theo mẫu công ty", cần DONG_TIEN_XEM', () => {
    const report = findReport('THANH_TOAN_TAM_UNG_THANG');
    expect(report?.nhom).toBe('MAU_CONG_TY');
    expect(report?.quyenCan).toEqual(['DONG_TIEN_XEM']);
  });
});

describe.skipIf(!hasDatabase)('M32-10: thanh toán và tạm ứng – hoàn ứng theo tháng (PostgreSQL)', () => {
  let t: TestApp;
  let accountant: TestUser;
  let commander: TestUser;
  let pA: string;
  let pB: string;
  let pOther: string;
  let cA: string;
  const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const Q = 'nam=2026&denNgay=2026-10-31';

  const xlsx = (user: TestUser, url: string) => api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => cb(null, Buffer.concat(chunks)));
  });

  beforeAll(async () => {
    t = await createTestApp();
    pA = await createProject(t.prisma, 'Dự án giả lập M32-10 A');
    pB = await createProject(t.prisma, 'Dự án giả lập M32-10 B');
    pOther = await createProject(t.prisma, 'Dự án giả lập M32-10 ngoài phạm vi');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: pA }, { role: 'KE_TOAN', projectId: pB }]);
    commander = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: pA }]);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập M32-10', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Pháp nhân 368 giả lập M32-10', ['THANH_VIEN_LIEN_DANH'], true);
    const lead = await createPartner(t.prisma, 'Thành viên đứng đầu giả lập M32-10', ['THANH_VIEN_LIEN_DANH']);
    const contract = (projectId: string, partyBId: string) => t.prisma.contract.create({
      data: { projectId, direction: 'NHAN_THAU', number: uniq('HĐ-M32-10'), signedDate: day('2025-01-10'), partyAId: investor.id, partyBId, value: 1_000_000_000_000_000n },
    });
    cA = (await contract(pA, self.id)).id;
    const cJ = (await contract(pA, lead.id)).id;
    const cB = (await contract(pB, self.id)).id;
    const cO = (await contract(pOther, self.id)).id;
    await t.prisma.jvMember.create({ data: { projectId: pA, contractId: cJ, partnerId: lead.id, role: 'DUNG_DAU', value: 600n * TR } });
    await t.prisma.jvMember.create({ data: { projectId: pA, contractId: cJ, partnerId: self.id, role: 'THANH_VIEN', value: 400n * TR } });

    const cash = (projectId: string, contractId: string, date: string, amount: bigint, extra: Record<string, unknown> = {}) =>
      t.prisma.cashEntry.create({ data: { projectId, contractId, partnerId: investor.id, direction: 'THU', date: day(date), amount, documentRef: uniq('PT-M32-10'), ...extra } });
    await cash(pA, cA, '2025-12-31', 70n * TR); // trước năm
    await cash(pA, cA, '2026-01-05', 150n * TR, { note: 'Chủ đầu tư chuyển tiền tạm ứng (giả lập)' }); // tạm ứng nằm trong tiền thu
    await cash(pA, cA, '2026-03-10', 200n * TR);
    await cash(pA, cA, '2026-03-20', 25n * TR);
    await cash(pA, cA, '2026-06-01', 3n * TR, { cancelledAt: new Date(), cancelReason: 'Hủy giả lập' }); // đã hủy
    await cash(pA, cA, '2026-11-02', 99n * TR); // sau ngày xem
    await cash(pA, cA, '2026-07-07', 8n * TR, { direction: 'CHI' }); // không phải tiền thu
    await cash(pA, cJ, '2026-04-15', 100n * TR); // liên danh: 368 được 40%
    await cash(pB, cB, '2026-03-03', 900_000_000_000_000n); // số lớn
    await cash(pOther, cO, '2026-03-03', 11n * TR); // ngoài phạm vi người xem

    const advance = await t.prisma.advance.create({ data: { projectId: pA, contractId: cA, agreedAmount: 150n * TR, recoveryMethod: 'NHAP_TAY' } });
    await t.prisma.advanceDisbursement.create({ data: { projectId: pA, advanceId: advance.id, date: day('2026-01-05'), amount: 150n * TR, document: 'GN-GIA-LAP', status: 'DA_DUYET', createdById: accountant.id } });
    const recovery = (date: string, amount: bigint) => t.prisma.advanceRecovery.create({ data: { projectId: pA, advanceId: advance.id, date: day(date), amount } });
    await recovery('2025-11-30', 10n * TR);
    await recovery('2026-03-31', 30n * TR);
    await recovery('2026-08-15', 20n * TR);
    await recovery('2026-12-01', 40n * TR); // sau ngày xem
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('docs/67 mục 7 số 13: thanh toán tháng = tổng thu M5; hoàn ứng 12 tháng = tổng AdvanceRecovery trong năm; tạm ứng không cộng hai lần', async () => {
    const res = await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.nhom).toBe('MAU_CONG_TY');
    expect(res.body.boCuc).toBeDefined();
    const rows = res.body.dong as { key: string; o: Record<string, string | null> }[];
    expect(rows.map((r) => r.key).sort()).toEqual([pA, pB].sort());
    const a = rows.find((r) => r.key === pA)!.o;
    const n = (v: string | null | undefined) => (v === null || v === undefined ? null : BigInt(v));
    expect(n(a.ttTruoc)).toBe(70n * TR);
    expect(n(a.tt01)).toBe(150n * TR); // tiền tạm ứng đã nằm trong tiền thu, không cộng giải ngân
    expect(n(a.tt03)).toBe(225n * TR);
    expect(n(a.tt04)).toBe(40n * TR);
    expect(n(a.tt06)).toBe(0n);
    expect(n(a.tt11)).toBeNull();
    expect(n(a.tt12)).toBeNull();
    expect(n(a.ttLuyKeNam)).toBe(415n * TR);
    expect(n(a.ttTichLuy)).toBe(485n * TR);

    // Đối chiếu trực tiếp với bảng gốc (hợp đồng không liên danh).
    const months = Array.from({ length: 10 }, (_, i) => `tt${String(i + 1).padStart(2, '0')}`);
    const cashDb = await t.prisma.cashEntry.aggregate({ _sum: { amount: true }, where: { contractId: cA, direction: 'THU', cancelledAt: null, date: { gte: day('2026-01-01'), lte: day('2026-10-31') } } });
    expect(months.reduce((s, m) => s + (n(a[m]) ?? 0n), 0n) - 40n * TR).toBe(cashDb._sum.amount);

    expect(n(a.tuTong)).toBe(150n * TR);
    expect(n(a.tuDaTruTruoc)).toBe(10n * TR);
    expect(n(a.hu03)).toBe(30n * TR);
    expect(n(a.hu08)).toBe(20n * TR);
    expect(n(a.hu12)).toBeNull();
    const recDb = await t.prisma.advanceRecovery.aggregate({ _sum: { amount: true }, where: { projectId: pA, date: { gte: day('2026-01-01'), lte: day('2026-10-31') } } });
    const recMonths = Array.from({ length: 10 }, (_, i) => n(a[`hu${String(i + 1).padStart(2, '0')}`]) ?? 0n).reduce((s, v) => s + v, 0n);
    expect(recMonths).toBe(recDb._sum.amount);
    expect(n(a.huLuyKeNam)).toBe(recDb._sum.amount);
    expect(n(a.tuConLai)).toBe(90n * TR);
    expect(BigInt(res.body.tong.tt03)).toBe(225n * TR + 900_000_000_000_000n);
  });

  it('docs/67 mục 4.5: liên kết nguồn của ô trả đúng phiếu gốc, cộng lại bằng ô', async () => {
    const res = await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG/nguon?${Q}&dongKey=${pA}&cot=tt03`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.tongSoBanGhi).toBe(2);
    expect(res.body.banGhi.reduce((s: bigint, r: { giaTri: string }) => s + BigInt(r.giaTri), 0n)).toBe(225n * TR);
    const rec = await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG/nguon?${Q}&dongKey=${pA}&cot=hu03`);
    expect(rec.body.banGhi.map((r: { loai: string }) => r.loai)).toEqual(['HOAN_UNG']);
  });

  it('docs/67 mục 7 số 14: Excel theo bố cục không ô lỗi, tiền là ô số, SUM có giá trị sẵn bằng tổng máy chủ, số lớn đúng từng đồng', async () => {
    const res = await xlsx(accountant, `/bao-cao/THANH_TOAN_TAM_UNG_THANG/xuat-excel-bo-cuc?${Q}`);
    expect(res.status, String(res.body)).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0]!;
    let header = -1;
    let grand = -1;
    sheet.eachRow((row, r) => {
      const values = (row.values as unknown[]).slice(1);
      if (header < 0 && (values.includes('Thanh toán tháng 3') || values.includes('Tháng 3'))) header = r; // nhãn mặc định hoặc nhãn bố cục mẫu 368 (nếu đã nạp)
      if (values.includes('TỔNG CỘNG')) grand = r;
      for (const value of values) {
        expect(typeof value === 'string' && /^#(REF!|VALUE!|DIV\/0!|N\/A|NAME\?)/.test(value)).toBe(false);
      }
    });
    expect(header).toBeGreaterThan(0);
    expect(grand).toBeGreaterThan(header);
    const headers = (sheet.getRow(header).values as unknown[]).slice(1);
    const at = (label: string, short: string) => (headers.includes(label) ? headers.indexOf(label) : headers.indexOf(short)) + 1; // cột thanh toán đứng trước cột hoàn ứng
    const col = columnLetter(at('Thanh toán tháng 3', 'Tháng 3'));
    let bigFound = false;
    for (let r = header + 1; r < grand; r++) if (sheet.getCell(`${col}${r}`).value === 900_000_000_000_000) bigFound = true;
    expect(bigFound).toBe(true);
    const total = sheet.getCell(`${col}${grand}`).value as { formula: string; result: number };
    expect(total.formula).toMatch(/^SUM\(/);
    expect(BigInt(total.result)).toBe(225n * TR + 900_000_000_000_000n);
    const nov = sheet.getCell(`${columnLetter(at('Thanh toán tháng 11', 'Tháng 11'))}${header + 1}`).value;
    expect(nov === null || nov === undefined).toBe(true);
    const log = await t.prisma.accessLog.findFirst({ where: { userId: accountant.id, kind: 'XUAT_NHAY_CAM' }, orderBy: { at: 'desc' } });
    expect(log).not.toBeNull();
    expect(await t.prisma.auditLog.findFirst({ where: { entityType: 'Report', entityId: 'THANH_TOAN_TAM_UNG_THANG', userId: accountant.id, action: 'XUAT_EXCEL_BAO_CAO' } })).not.toBeNull();
    // Xuất Excel thường (M25) của báo cáo nhiều dự án cũng chạy được với người chỉ có vai trò theo dự án.
    expect((await xlsx(accountant, `/bao-cao/THANH_TOAN_TAM_UNG_THANG/xuat-excel?${Q}`)).status).toBe(200);
  });

  it('docs/67 mục 4.5: lọc theo dự án, khu vực (mã đơn vị, M32-3); mã khu vực lạ 400', async () => {
    const one = await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}&projectId=${pB}`);
    expect(one.status, JSON.stringify(one.body)).toBe(200);
    expect(one.body.dong.map((r: { key: string }) => r.key)).toEqual([pB]);
    expect((await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}&projectId=${pOther}`)).status).toBe(404);
    const code = uniq('KV-M32-10');
    const region = await t.prisma.orgUnit.create({ data: { code, name: 'Khu vực giả lập M32-10', type: 'KHU_VUC', validFrom: day('2024-01-01') } });
    await t.prisma.project.update({ where: { id: pA }, data: { regionUnitId: region.id } });
    const byRegion = await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}&khuVuc=${code}`);
    expect(byRegion.status, JSON.stringify(byRegion.body)).toBe(200);
    expect(byRegion.body.dong.map((r: { key: string }) => r.key)).toEqual([pA]);
    expect((await api(t.app, accountant).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}&khuVuc=KHONG-CO-${code}`)).status).toBe(400);
  });

  it('docs/67 mục 4.5, 7 số 17: người không có DONG_TIEN_XEM bị chặn; tham số sai 400; tài khoản ngoài 403', async () => {
    expect((await api(t.app, commander).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}`)).status).toBe(403);
    expect((await api(t.app, accountant).get('/bao-cao/THANH_TOAN_TAM_UNG_THANG?nam=2026&denNgay=2027-01-02')).status).toBe(400);
    expect((await api(t.app, accountant).get('/bao-cao/THANH_TOAN_TAM_UNG_THANG')).status).toBe(400);
    const outsider = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: pA }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    expect((await api(t.app, outsider).get(`/bao-cao/THANH_TOAN_TAM_UNG_THANG?${Q}`)).status).toBe(403);
  });
});
