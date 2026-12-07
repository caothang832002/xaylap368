// M32-16 (docs/66 mục 7; docs/67 mục 4.5): số liệu đầu kỳ khi chuyển sang dùng phần mềm — nhập, duyệt (người nhập không tự duyệt),
// khóa, mở khóa có lý do và nhật ký; báo cáo TONG_HOP_SXKD_NAM (M32-9), THANH_TOAN_TAM_UNG_THANG (M32-10) cộng số đầu kỳ với số phát sinh
// sau ngày chốt, không cộng hai lần chứng từ đến ngày chốt. Mọi số liệu trong tệp này đều là giả lập.
import { BadRequestException } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { afterCutoff, openingAnnual, openingMode, openingMonthly, splitOpening, validateOpening, type OpeningAmounts, type OpeningBalance } from '../../app/server/src/projects/opening-balance-calc.js';
import { ANNUAL_BUSINESS_REPORT_CODE } from '../../app/server/src/reports/catalog/annual-business-calc.js';
import { buildPaymentAdvanceRows } from '../../app/server/src/reports/catalog/payment-advance-monthly-calc.js';
import { openingCellValue, PAYMENT_ADVANCE_MONTHLY_REPORT_CODE } from '../../app/server/src/reports/catalog/payment-advance-monthly.report.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const M = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function amounts(over: Partial<OpeningAmounts> = {}): OpeningAmounts {
  return {
    outputBeforeYear: 0n, outputInYear: 0n, revenueBeforeYear: 0n, revenueInYear: 0n, advanceAgreedTotal: 0n,
    advanceReceivedBeforeYear: 0n, advanceRecoveredBeforeYear: 0n, advanceReceivedInYear: 0n, advanceRecoveredInYear: 0n,
    paymentBeforeYear: 0n, paymentInYear: 0n, unpaidOnInvoices: 0n, ...over,
  };
}

const SAMPLE: OpeningBalance = {
  id: 'o1', projectId: 'p1', cutoffIso: '2026-03-31',
  ...amounts({
    outputBeforeYear: 300n, outputInYear: 50n, revenueBeforeYear: 280n, revenueInYear: 40n, advanceAgreedTotal: 7n,
    advanceReceivedBeforeYear: 100n, advanceRecoveredBeforeYear: 30n, advanceReceivedInYear: 60n, advanceRecoveredInYear: 5n,
    paymentBeforeYear: 250n, paymentInYear: 90n, unpaidOnInvoices: 70n,
  }),
};

describe('M32-16: hàm thuần số đầu kỳ', () => {
  it('quyền: kế toán nhập; kế toán trưởng nhập và duyệt; chỉ huy trưởng không có', () => {
    expect(ROLE_PERMISSIONS.KE_TOAN).toContain('SO_DAU_KY_NHAP');
    expect(ROLE_PERMISSIONS.KE_TOAN).not.toContain('SO_DAU_KY_DUYET');
    expect(ROLE_PERMISSIONS.KE_TOAN_TRUONG).toEqual(expect.arrayContaining(['SO_DAU_KY_NHAP', 'SO_DAU_KY_DUYET']));
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).not.toContain('SO_DAU_KY_NHAP');
  });

  it('kiểm số trước khi lưu: không âm, hoàn ứng không vượt đã nhận, nợ phiếu giá không vượt doanh thu tích lũy', () => {
    expect(() => validateOpening('2026-03-31', amounts({ revenueBeforeYear: 10n, unpaidOnInvoices: 10n }))).not.toThrow();
    expect(() => validateOpening('2026-03-31', amounts({ outputBeforeYear: -1n }))).toThrow(BadRequestException);
    expect(() => validateOpening('2026-03-31', amounts({ advanceReceivedBeforeYear: 5n, advanceRecoveredBeforeYear: 6n }))).toThrow(/hoàn đến hết năm trước/);
    expect(() => validateOpening('2026-03-31', amounts({ advanceReceivedBeforeYear: 5n, advanceRecoveredBeforeYear: 5n, advanceRecoveredInYear: 1n }))).toThrow(/Tổng hoàn ứng/);
    expect(() => validateOpening('2026-03-31', amounts({ revenueInYear: 10n, unpaidOnInvoices: 11n }))).toThrow(/Nợ trên phiếu giá/);
  });

  it('cách áp số đầu kỳ theo năm báo cáo và đến ngày; chứng từ đến ngày chốt bị bỏ', () => {
    expect(openingMode('2026-03-31', 2026, '2026-03-30')).toBe('KHONG_AP_DUNG');
    expect(openingMode('2026-03-31', 2026, '2026-03-31')).toBe('CUNG_NAM');
    expect(openingMode('2026-03-31', 2027, '2027-01-01')).toBe('NAM_SAU');
    expect(openingMode('2026-03-31', 2025, '2025-12-31')).toBe('KHONG_AP_DUNG');
    expect(splitOpening('CUNG_NAM', 3n, 4n)).toEqual({ before: 3n, inYear: 4n });
    expect(splitOpening('NAM_SAU', 3n, 4n)).toEqual({ before: 7n, inYear: 0n });
    expect(afterCutoff('2026-03-31', '2026-03-31')).toBe(false);
    expect(afterCutoff('2026-04-01', '2026-03-31')).toBe(true);
    expect(afterCutoff('2020-01-01', null)).toBe(true);
  });

  it('phần đầu kỳ của báo cáo năm (M32-9) và báo cáo theo tháng (M32-10)', () => {
    expect(openingAnnual(SAMPLE, 2026, '2026-11-30')).toEqual({
      output: { before: 300n, inYear: 50n }, revenue: { before: 280n, inYear: 40n },
      advanceIn: { before: 100n, inYear: 60n }, advanceOut: { before: 30n, inYear: 5n }, collected: 250n,
    });
    expect(openingAnnual(SAMPLE, 2026, '2026-01-31')).toBeNull();
    expect(openingAnnual(SAMPLE, 2027, '2027-06-30')!.revenue).toEqual({ before: 320n, inYear: 0n });
    expect(openingMonthly(SAMPLE, 2026, '2026-11-30')).toEqual({ ttTruoc: 250n, ttThang: 90n, tuTong: 7n, tuDaTruTruoc: 30n, huThang: 5n, month: 3 });
    expect(openingMonthly(SAMPLE, 2027, '2027-06-30')).toEqual({ ttTruoc: 340n, ttThang: 0n, tuTong: 7n, tuDaTruTruoc: 35n, huThang: 0n, month: null });

    const o = { ...openingMonthly(SAMPLE, 2026, '2026-11-30')!, id: 'o1' };
    const [row] = buildPaymentAdvanceRows({
      year: 2026, toIso: '2026-11-30', projects: [{ id: 'p1', code: 'G1', name: 'Giả lập' }], contracts: [{ id: 'c1', projectId: 'p1' }],
      cash: [{ id: 'x', projectId: 'p1', contractId: 'c1', date: '2026-06-10', amount: 25n }], advances: [], recoveries: [],
      share: new Map([['c1', (a: bigint) => a / 2n]]), openings: new Map([['p1', o]]),
    });
    // Tiền thu phần mềm chia liên danh (25 → 12), số đầu kỳ KHÔNG chia lại.
    expect(row!.o).toMatchObject({ ttTruoc: 250n, tt03: 90n, tt06: 12n, ttLuyKeNam: 102n, ttTichLuy: 352n, tuTong: 7n, tuDaTruTruoc: 30n, hu03: 5n, huLuyKeNam: 5n, tuConLai: -28n });
    expect(row!.nguon.tt03).toEqual([{ loai: 'SO_DAU_KY', id: 'o1' }]);
    expect(openingCellValue(o, 'ttTichLuy')).toBe(340n);
    expect(openingCellValue(o, 'tuConLai')).toBe(7n - 30n - 5n);
    expect(openingCellValue(o, 'tt04')).toBe(0n);
  });
});

describe.skipIf(!hasDatabase)('M32-16: số đầu kỳ qua API và báo cáo (PostgreSQL)', () => {
  let t: TestApp;
  let project: string;
  let accountant: TestUser;
  let chiefAcc: TestUser;
  let chiefAcc2: TestUser;
  let director: TestUser;
  let siteChief: TestUser;
  const BODY = {
    ngayChot: '2026-03-31',
    slDenHetNamTruoc: (300n * M).toString(), slLuyKeNam: (50n * M).toString(),
    dtDenHetNamTruoc: (280n * M).toString(), dtLuyKeNam: (40n * M).toString(),
    tuNhanTruocNam: (100n * M).toString(), tuHoanTruocNam: (30n * M).toString(), tuNhanTrongNam: (60n * M).toString(), huTrongNam: (5n * M).toString(),
    ttDenHetNamTruoc: (250n * M).toString(), ttLuyKeNam: (90n * M).toString(), noPhieuGia: (70n * M).toString(),
    ghiChu: 'Số giả lập chuyển sang phần mềm',
  };
  const runAnnual = async (qs: string) => (await api(t.app, director).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}?${qs}&projectId=${project}`).expect(200)).body as { dong: { o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[]; ghiChu: string[] };
  const runMonthly = async (qs: string) => (await api(t.app, director).get(`/bao-cao/${PAYMENT_ADVANCE_MONTHLY_REPORT_CODE}?${qs}&projectId=${project}`).expect(200)).body as { dong: { o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[]; ghiChu: string[] };
  const big = (v: unknown) => (v === null || v === undefined ? null : BigInt(v as string));

  beforeAll(async () => {
    t = await createTestApp();
    project = await createProject(t.prisma, 'Công trình giả lập M32-16');
    await t.prisma.project.update({ where: { id: project }, data: { phaseCode: 'THI_CONG' } });
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M32-16', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M32-16', ['THANH_VIEN_LIEN_DANH'], true);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: project }]);
    chiefAcc = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    chiefAcc2 = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project }]);
    siteChief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: project }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: project }]);

    const contract = await createContractViaApi(t.app, officer, project, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3216'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, contract.versions[0].id, '2025-01-01');
    // Chứng từ phần mềm: trước ngày chốt (đã nằm trong số đầu kỳ, không được cộng lại) và sau ngày chốt.
    const period = (periodNo: number, toDate: string, status: 'DUOC_CHAP_NHAN' | 'DA_CHOT', amount: bigint) =>
      t.prisma.paymentPeriod.create({ data: { projectId: project, contractId: contract.id, periodNo, fromDate: day(`${toDate.slice(0, 7)}-01`), toDate: day(toDate), status, variationAmount: amount, applyVat: false, ...(status === 'DA_CHOT' ? { lockedAt: day(toDate) } : {}) } });
    const p1 = await period(1, '2026-02-28', 'DUOC_CHAP_NHAN', 50n * M);
    const p2 = await period(2, '2026-05-31', 'DA_CHOT', 40n * M);
    for (const [date, amount, periodId] of [['2026-02-15', 30n * M, p1.id], ['2026-06-10', 25n * M, p2.id]] as const) {
      const cash = await t.prisma.cashEntry.create({ data: { projectId: project, contractId: contract.id, direction: 'THU', date: day(date), amount, partnerId: investor.id, documentRef: uniq('PT') } });
      await t.prisma.cashAllocation.create({ data: { projectId: project, contractId: contract.id, cashEntryId: cash.id, paymentPeriodId: periodId, amount } });
    }
    const adv = await t.prisma.advance.create({ data: { projectId: project, contractId: contract.id, agreedAmount: 100n * M, recoveryMethod: 'NHAP_TAY' } });
    for (const [date, amount] of [['2026-01-10', 60n * M], ['2026-04-05', 10n * M]] as const) {
      await t.prisma.advanceDisbursement.create({ data: { projectId: project, advanceId: adv.id, date: day(date), amount, document: uniq('UNC'), status: 'DA_DUYET', createdById: officer.id } });
    }
    for (const [date, amount] of [['2026-03-01', 5n * M], ['2026-06-30', 8n * M]] as const) {
      await t.prisma.advanceRecovery.create({ data: { projectId: project, advanceId: adv.id, date: day(date), amount } });
    }
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('nhập, xem theo quyền; kiểm số; chưa duyệt thì báo cáo chưa cộng số đầu kỳ', async () => {
    await api(t.app, siteChief).put(`/du-an/${project}/so-dau-ky`, BODY).expect(403);
    await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`, { ...BODY, noPhieuGia: (999n * M).toString() }).expect(400);
    await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`, { ...BODY, slLuyKeNam: '1.5' }).expect(400);
    const saved = (await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`, BODY).expect(200)).body as { trangThai: string; soLieu: Record<string, string>; duUngDauNam: string };
    expect(saved.trangThai).toBe('NHAP');
    expect(saved.soLieu.dtDenHetNamTruoc).toBe((280n * M).toString());
    expect(saved.soLieu.tuTongHopDong).toBe('0');
    expect(saved.duUngDauNam).toBe((70n * M).toString());
    expect((await api(t.app, director).get(`/du-an/${project}/so-dau-ky`).expect(200)).body).toMatchObject({ trangThai: 'NHAP' });
    await api(t.app, siteChief).get(`/du-an/${project}/so-dau-ky`).expect(403);

    // Chưa duyệt: báo cáo chỉ có chứng từ phần mềm (kể cả trước ngày chốt).
    const a = (await runAnnual('nam=2026&denNgay=2026-11-30')).dong[0]!;
    expect(a.o).toMatchObject({ dtTichLuy: (90n * M).toString(), slTichLuy: '0', tuTrongNam: (70n * M).toString() });
  });

  it('người nhập không tự duyệt; kế toán không duyệt được; kế toán trưởng khác duyệt → khóa; sửa sau duyệt bị từ chối; mở khóa phải có lý do, ghi nhật ký', async () => {
    await api(t.app, accountant).post(`/du-an/${project}/so-dau-ky/duyet`).expect(403);
    await api(t.app, chiefAcc2).put(`/du-an/${project}/so-dau-ky`, BODY).expect(200); // kế toán trưởng 2 lưu lại → không được tự duyệt
    const self = await api(t.app, chiefAcc2).post(`/du-an/${project}/so-dau-ky/duyet`).expect(403);
    expect(JSON.stringify(self.body)).toContain('IAM-02');
    const ok = (await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/duyet`).expect(201)).body as { trangThai: string; nguoiDuyet: string };
    expect(ok).toMatchObject({ trangThai: 'DA_DUYET', nguoiDuyet: chiefAcc.id });
    await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/duyet`).expect(409);
    await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`, BODY).expect(409);

    await api(t.app, accountant).post(`/du-an/${project}/so-dau-ky/mo-khoa`, { lyDo: 'Sai số' }).expect(403);
    await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/mo-khoa`, {}).expect(400);
    const unlocked = (await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/mo-khoa`, { lyDo: 'Đối chiếu lại với chủ đầu tư (giả lập)' }).expect(201)).body as { trangThai: string; nhatKy: { hanhDong: string; chiTiet: { lyDo?: string } | null }[] };
    expect(unlocked.trangThai).toBe('NHAP');
    expect(unlocked.nhatKy.map((h) => h.hanhDong)).toEqual(['LAP', 'SUA', 'DUYET', 'MO_KHOA']);
    expect(unlocked.nhatKy.at(-1)!.chiTiet?.lyDo).toBe('Đối chiếu lại với chủ đầu tư (giả lập)');
    // Duyệt lại (người lưu gần nhất là kế toán trưởng 2, người duyệt là kế toán trưởng 1).
    await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/duyet`).expect(201);
  });

  it('báo cáo tổng hợp năm: cộng số đầu kỳ với chứng từ sau ngày chốt, không cộng lại chứng từ đến ngày chốt; năm sau dồn vào "trước năm"; nguồn ô có số đầu kỳ', async () => {
    const body = await runAnnual('nam=2026&denNgay=2026-11-30');
    const o = body.dong[0]!.o;
    expect(o).toMatchObject({
      giaTriHopDong: (1000n * M).toString(),
      slDenHetNamTruoc: (300n * M).toString(), slTrongNam: (50n * M).toString(), slTichLuy: (350n * M).toString(),
      dtDenHetNamTruoc: (280n * M).toString(), dtTrongNam: (80n * M).toString(), dtTichLuy: (360n * M).toString(), // kỳ 1 (28/02) không cộng lại
      tuDauKy: (70n * M).toString(), tuTrongNam: (70n * M).toString(), huTrongNam: (13n * M).toString(), tuConLai: (127n * M).toString(),
      noPhieuGia: (85n * M).toString(), // 70 nợ đầu kỳ + (40 − 25) kỳ 2; phiếu thu 15/02 vào kỳ 1 không cộng
      doDang: (-10n * M).toString(),
    });
    expect(body.ghiChu.join(' ')).toContain('số đầu kỳ đã duyệt');
    const src = (await api(t.app, director).get(body.dong[0]!.nguon.dtTichLuy!.duongDanApi).expect(200)).body as { tongGiaTri: string; banGhi: { loai: string; giaTri: string }[] };
    expect(src.banGhi.map((b) => b.loai).sort()).toEqual(['KY_THANH_TOAN', 'SO_DAU_KY']);
    expect(big(src.tongGiaTri)).toBe(360n * M);
    expect(big((await api(t.app, director).get(body.dong[0]!.nguon.noPhieuGia!.duongDanApi).expect(200)).body.tongGiaTri)).toBe(85n * M);

    const next = (await runAnnual('nam=2027&denNgay=2027-01-31')).dong[0]!.o;
    expect(next).toMatchObject({ slDenHetNamTruoc: (350n * M).toString(), slTrongNam: '0', dtDenHetNamTruoc: (360n * M).toString(), tuDauKy: (127n * M).toString(), huTrongNam: '0' });

    const early = await runAnnual('nam=2026&denNgay=2026-03-15');
    expect(early.dong[0]!.o).toMatchObject({ dtTichLuy: '0', slTichLuy: '0' });
    expect(early.ghiChu.join(' ')).toContain('trước ngày chốt');
  });

  it('báo cáo thanh toán – tạm ứng theo tháng: số năm nay đến ngày chốt dồn vào tháng chốt; tiền thu, hoàn ứng đến ngày chốt không cộng lại', async () => {
    const body = await runMonthly('nam=2026&denNgay=2026-11-30');
    const o = body.dong[0]!.o;
    expect(o).toMatchObject({
      ttTruoc: (250n * M).toString(), tt02: '0', tt03: (90n * M).toString(), tt06: (25n * M).toString(), ttLuyKeNam: (115n * M).toString(), ttTichLuy: (365n * M).toString(),
      tuTong: (100n * M).toString(), tuDaTruTruoc: (30n * M).toString(), hu03: (5n * M).toString(), hu06: (8n * M).toString(), huLuyKeNam: (13n * M).toString(), tuConLai: (57n * M).toString(),
    });
    expect(body.ghiChu.join(' ')).toContain('tháng của ngày chốt');
    const src = (await api(t.app, director).get(body.dong[0]!.nguon.ttTichLuy!.duongDanApi).expect(200)).body as { banGhi: { loai: string; giaTri: string }[] };
    expect(src.banGhi.filter((b) => b.loai === 'SO_DAU_KY')).toHaveLength(1);
    expect(src.banGhi.reduce((s, b) => s + BigInt(b.giaTri), 0n)).toBe(365n * M);
  });
});
