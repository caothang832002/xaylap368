// M32-16e (docs/66 mục 7; docs/67 mục 4.5): Tổng quan cộng số đầu kỳ ĐÃ DUYỆT với số phát sinh sau ngày chốt ở các ô đã nghiệm thu
// (doanh thu), đã thu, còn phải thu; sản lượng lũy kế năm của khối công ty; ghi rõ nguồn "số đầu kỳ". Chứng từ phần mềm có ngày ≤ ngày
// chốt không cộng lại. Mọi số liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { debtAfterCutoff, openingOverview } from '../../app/server/src/overview/overview-calc.js';
import { openingOutputAdjustment } from '../../app/server/src/overview/overview-output.js';
import { openingBeforeVat, openingOutputInYear } from '../../app/server/src/projects/opening-balance-calc.js';
import { loadApprovedOpenings } from '../../app/server/src/projects/opening-balances.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const M = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M32-16e: hàm thuần — số đầu kỳ trên tổng quan', () => {
  it('phần đầu kỳ cộng vào doanh thu, đã thu, còn phải thu; ngày xem trước ngày chốt thì không cộng', () => {
    const o = { cutoffIso: '2026-03-31', revenueBeforeYear: 280n, revenueInYear: 40n, unpaidOnInvoices: 70n };
    expect(openingOverview(o, '2026-03-31')).toEqual({ doanhThu: 320n, daThu: 250n, noPhieuGia: 70n });
    expect(openingOverview(o, '2026-03-30')).toBeNull();
  });

  it('quy số đầu kỳ (sau thuế) về trước thuế: cùng thuế suất thì chia, chưa khai thì giữ, khác thuế suất thì không quy được', () => {
    expect(openingBeforeVat(1_100n, [1000])).toBe(1_000n);
    expect(openingBeforeVat(1_100n, [1000, 1000])).toBe(1_000n);
    expect(openingBeforeVat(320n * M, [1000])).toBe(290_909_091n); // 290.909.090,9 → làm tròn nửa lên đến đồng
    expect(openingBeforeVat(500n, [null])).toBe(500n);
    expect(openingBeforeVat(500n, [])).toBe(500n);
    expect(openingBeforeVat(500n, [1000, 800])).toBeNull();
    expect(openingBeforeVat(500n, [1000, null])).toBeNull();
  });

  it('sản lượng năm nay của số đầu kỳ chỉ vào lũy kế năm của năm chốt', () => {
    const o = { cutoffIso: '2026-03-31', outputInYear: 50n };
    expect(openingOutputInYear(o, 2026, '2026-11-30')).toBe(50n);
    expect(openingOutputInYear(o, 2026, '2026-03-15')).toBe(0n);
    expect(openingOutputInYear(o, 2027, '2027-02-01')).toBe(0n);
  });

  it('công nợ phải thu chỉ gồm khoản có ngày sau ngày chốt; quá hạn tính như báo cáo công nợ', () => {
    const items = [
      { id: 'k1', conLai: 20n, conLai368: 20n, soNgayQuaHan: 200 },
      { id: 'k2', conLai: 15n, conLai368: 15n, soNgayQuaHan: 10 },
      { id: 'k3', conLai: 9n, conLai368: 9n, soNgayQuaHan: null },
      { id: 'k4', conLai: -2n, conLai368: -2n, soNgayQuaHan: null },
    ];
    const dates = new Map([['k1', '2026-02-28'], ['k2', '2026-05-31'], ['k3', '2026-04-01'], ['k4', '2026-06-01']]);
    expect(debtAfterCutoff(items, dates, '2026-03-31')).toEqual({ conLai368: 22n, quaHan368: 15n });
    expect(debtAfterCutoff(items, dates, null)).toEqual({ conLai368: 42n, quaHan368: 35n });
  });
});

describe.skipIf(!hasDatabase)('M32-16e: tổng quan cộng số đầu kỳ (PostgreSQL)', () => {
  let t: TestApp;
  let project: string;
  let director: TestUser;
  let siteChief: TestUser;

  interface Row { duAnId: string; daNghiemThu368: string | null; daThu368: string | null; conPhaiThu368: string | null; phaiThuQuaHan368: string | null; soDauKy: { ngayChot: string; apDung: boolean; daNghiemThu: string | null; daThu: string | null; noPhieuGia: string | null; khongQuyDuocTruocThue: boolean } | null }
  const rowOf = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/tong-quan?ngay=${ngay}`).expect(200)).body as { duAn: Row[]; ghiChu: string[] });

  beforeAll(async () => {
    t = await createTestApp();
    project = await createProject(t.prisma, 'Công trình giả lập M32-16e');
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M32-16e', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M32-16e', ['THANH_VIEN_LIEN_DANH'], true);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project }]);
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: project }]);
    const contract = await createContractViaApi(t.app, officer, project, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3216E'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, contract.versions[0].id, '2025-01-01');
    await t.prisma.contract.update({ where: { id: contract.id }, data: { vatRateBp: 1000 } });

    // Nghiệm thu: trước ngày chốt (đã nằm trong số đầu kỳ) và sau ngày chốt.
    const record = async (date: string) => (await t.prisma.acceptanceRecord.create({ data: { projectId: project, contractId: contract.id, type: 'CONG_VIEC', number: uniq('BB-M3216E'), date: day(date), status: 'DA_KY', conclusion: 'DAT', authorId: director.id, signedAt: new Date() } })).id;
    for (const [date, amount] of [['2026-02-10', 50n * M], ['2026-05-10', 30n * M]] as const) {
      await t.prisma.acceptanceEvent.create({ data: { projectId: project, contractId: contract.id, recordId: await record(date), acceptedDate: day(date), amount, lines: [] } });
    }
    // Kỳ thanh toán và tiền thu: kỳ 1 (28/02, còn nợ 20) trước ngày chốt; kỳ 2 (31/05, còn nợ 15) sau ngày chốt.
    const period = (periodNo: number, toDate: string, amount: bigint) =>
      t.prisma.paymentPeriod.create({ data: { projectId: project, contractId: contract.id, periodNo, fromDate: day(`${toDate.slice(0, 7)}-01`), toDate: day(toDate), status: 'DUOC_CHAP_NHAN', acceptedAmount: amount, applyVat: false } });
    const p1 = await period(1, '2026-02-28', 50n * M);
    const p2 = await period(2, '2026-05-31', 40n * M);
    for (const [date, amount, periodId] of [['2026-02-15', 30n * M, p1.id], ['2026-06-10', 25n * M, p2.id]] as const) {
      const cash = await t.prisma.cashEntry.create({ data: { projectId: project, contractId: contract.id, direction: 'THU', date: day(date), amount, partnerId: investor.id, paymentPeriodId: periodId, documentRef: uniq('PT') } });
      await t.prisma.cashAllocation.create({ data: { projectId: project, contractId: contract.id, cashEntryId: cash.id, paymentPeriodId: periodId, amount } });
    }
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('chưa có số đầu kỳ đã duyệt: tổng quan giữ nguyên chứng từ phần mềm (kể cả trước ngày chốt)', async () => {
    const r = (await rowOf(director, '2026-11-30')).duAn.find((d) => d.duAnId === project)!;
    expect(r).toMatchObject({ daNghiemThu368: (80n * M).toString(), daThu368: (55n * M).toString(), conPhaiThu368: (35n * M).toString(), soDauKy: null });
  });

  it('đã duyệt: đã nghiệm thu, đã thu, còn phải thu = số đầu kỳ + chứng từ sau ngày chốt; nợ đầu kỳ không vào quá hạn; ghi nguồn', async () => {
    const user = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: project }]);
    await t.prisma.projectOpeningBalance.create({
      data: {
        projectId: project, cutoffDate: day('2026-03-31'), status: 'DA_DUYET', outputBeforeYear: 300n * M, outputInYear: 55n * M,
        revenueBeforeYear: 280n * M, revenueInYear: 40n * M, unpaidOnInvoices: 70n * M, createdById: user.id, updatedById: user.id, approvedById: director.id, approvedAt: new Date(),
      },
    });
    const body = await rowOf(director, '2026-11-30');
    const r = body.duAn.find((d) => d.duAnId === project)!;
    // Đã nghiệm thu (trước thuế): 30 (sau ngày chốt) + 320 / 1,1 = 290.909.091 — sự kiện 10/02 không cộng lại.
    expect(r.daNghiemThu368).toBe((30n * M + 290_909_091n).toString());
    // Đã thu: 25 (sau ngày chốt) + (320 − 70) — phiếu thu 15/02 không cộng lại.
    expect(r.daThu368).toBe((275n * M).toString());
    // Còn phải thu: kỳ 2 còn 15 + nợ phiếu giá đầu kỳ 70 — kỳ 1 (28/02) đã nằm trong nợ đầu kỳ.
    expect(r.conPhaiThu368).toBe((85n * M).toString());
    expect(BigInt(r.phaiThuQuaHan368!)).toBeLessThanOrEqual(15n * M);
    expect(r.soDauKy).toEqual({ ngayChot: '2026-03-31', apDung: true, daNghiemThu: '290909091', daThu: (250n * M).toString(), noPhieuGia: (70n * M).toString(), khongQuyDuocTruocThue: false });
    expect(body.ghiChu.join(' ')).toContain('số đầu kỳ đã duyệt');
  });

  it('người không có quyền xem dòng tiền: biết có số đầu kỳ nhưng không thấy số tiền', async () => {
    const r = (await rowOf(siteChief, '2026-11-30')).duAn.find((d) => d.duAnId === project)!;
    expect(r.daThu368).toBeNull();
    expect(r.soDauKy).toMatchObject({ apDung: true, daNghiemThu: null, daThu: null, noPhieuGia: null });
  });

  it('ngày xem trước ngày chốt: chưa cộng số đầu kỳ', async () => {
    const r = (await rowOf(director, '2026-03-15')).duAn.find((d) => d.duAnId === project)!;
    expect(r.soDauKy).toMatchObject({ apDung: false, daThu: null });
    // Issue #52 mục 03: xem tại 15/03 chỉ cộng chứng từ đến hết 15/03. Số đầu kỳ chưa cộng nên nghiệm thu 10/02 (50) được cộng như dự án
    // chưa có số đầu kỳ; nghiệm thu 10/05 (30) chưa phát sinh (trước đây bị cộng nhầm vào ngày xem cũ).
    expect(r.daNghiemThu368).toBe((50n * M).toString());
  });

  it('sản lượng lũy kế năm: cộng sản lượng năm nay của số đầu kỳ (trước thuế); năm sau không cộng; khác thuế suất thì không quy', async () => {
    const scoped = t.prisma.forUser({ userId: director.id, username: 'x', fullName: 'x', roles: [{ role: 'GIAM_DOC_DU_AN', projectId: project }], grants: [], external: false });
    const opening = (await loadApprovedOpenings(scoped, [project])).get(project)!;
    expect(await openingOutputAdjustment(t.prisma, scoped, opening, 'NGHIEM_THU', 2026, '2026-11-30')).toEqual({ cong: 50n * M, tru: 50n * M, khongQuyDuoc: false });
    expect(await openingOutputAdjustment(t.prisma, scoped, opening, 'NHAT_KY', 2026, '2026-11-30')).toEqual({ cong: 50n * M, tru: 0n, khongQuyDuoc: false });
    expect((await openingOutputAdjustment(t.prisma, scoped, opening, 'NGHIEM_THU', 2027, '2027-02-01')).cong).toBe(0n);
    const view = (await api(t.app, director).get('/tong-quan/san-luong?ngay=2026-11-30').expect(200)).body as { ghiChu: string[] };
    expect(view.ghiChu.join(' ')).toContain('số đầu kỳ đã duyệt');
  });
});
