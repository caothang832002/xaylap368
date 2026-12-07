// M32-16f (docs/66 mục 7; docs/67 mục 4.5): tiền thu sau ngày chốt trả cho nợ trên phiếu giá đầu kỳ (không có kỳ thanh toán trong phần
// mềm) — phân bổ phiếu thu vào "nợ đầu kỳ", không vượt nợ, chỉ tiền thu sau ngày chốt; báo cáo TONG_HOP_SXKD_NAM trừ đúng nợ; Tổng quan
// trừ khỏi còn phải thu. Mọi số liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allocationProblems } from '../../app/server/src/cashflow/cashflow-calc.js';
import { openingAllocationProblems, openingEditProblems } from '../../app/server/src/projects/opening-balance-calc.js';
import { ANNUAL_BUSINESS_REPORT_CODE } from '../../app/server/src/reports/catalog/annual-business-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const M = 1_000_000n;
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M32-16f: hàm thuần — phân bổ tiền thu vào nợ phiếu giá đầu kỳ', () => {
  const OPENING = { id: 'o1', projectId: 'p1', status: 'DA_DUYET', cutoffIso: '2026-03-31', unpaidOnInvoices: 70n };
  const ENTRY = { projectId: 'p1', direction: 'THU', dateIso: '2026-06-15' };

  it('nợ đầu kỳ là một đích phân bổ hợp lệ; mỗi dòng đúng một đích; không lặp', () => {
    const base = { entryAmount: 100n, others: [], invoices: [], periods: new Map() };
    expect(allocationProblems({ ...base, proposed: [{ invoiceId: null, paymentPeriodId: null, openingBalanceId: 'o1', amount: 30n }] })).toEqual([]);
    expect(allocationProblems({ ...base, proposed: [{ invoiceId: null, paymentPeriodId: 'k1', openingBalanceId: 'o1', amount: 30n }] })[0]).toContain('nợ phiếu giá đầu kỳ');
    expect(allocationProblems({ ...base, proposed: [{ invoiceId: null, paymentPeriodId: null, openingBalanceId: 'o1', amount: 30n }, { invoiceId: null, paymentPeriodId: null, openingBalanceId: 'o1', amount: 1n }] }).join(' ')).toContain('bị lặp');
    expect(allocationProblems({ ...base, proposed: [{ invoiceId: null, paymentPeriodId: null, openingBalanceId: 'o1', amount: 130n }] }).join(' ')).toContain('vượt số tiền của lần thu chi');
  });

  it('chỉ tiền thu sau ngày chốt, của đúng dự án, số đầu kỳ đã duyệt, không vượt nợ phiếu giá đầu kỳ', () => {
    const rows = [{ openingBalanceId: 'o1', amount: 30n }];
    expect(openingAllocationProblems({ rows, entry: ENTRY, opening: OPENING, otherAllocated: 40n })).toEqual([]);
    expect(openingAllocationProblems({ rows: [{ amount: 5n }], entry: ENTRY, opening: null, otherAllocated: 0n })).toEqual([]);
    expect(openingAllocationProblems({ rows, entry: ENTRY, opening: OPENING, otherAllocated: 41n }).join(' ')).toContain('vượt nợ trên phiếu giá đầu kỳ 70 đồng');
    expect(openingAllocationProblems({ rows, entry: { ...ENTRY, dateIso: '2026-03-31' }, opening: OPENING, otherAllocated: 0n }).join(' ')).toContain('không sau ngày chốt 31/03/2026');
    expect(openingAllocationProblems({ rows, entry: ENTRY, opening: { ...OPENING, status: 'NHAP' }, otherAllocated: 0n }).join(' ')).toContain('chưa được kế toán trưởng duyệt');
    expect(openingAllocationProblems({ rows, entry: { ...ENTRY, direction: 'CHI' }, opening: OPENING, otherAllocated: 0n })[0]).toContain('Chỉ tiền thu');
    expect(openingAllocationProblems({ rows, entry: { ...ENTRY, projectId: 'p2' }, opening: OPENING, otherAllocated: 0n })[0]).toContain('Không tìm thấy số liệu đầu kỳ');
    expect(openingAllocationProblems({ rows: [{ openingBalanceId: 'khac', amount: 1n }], entry: ENTRY, opening: OPENING, otherAllocated: 0n })[0]).toContain('Không tìm thấy số liệu đầu kỳ');
  });

  it('sửa số đầu kỳ khi đã có phân bổ: nợ không nhỏ hơn số đã phân bổ, ngày chốt trước lần thu sớm nhất', () => {
    expect(openingEditProblems('2026-03-31', 70n, 30n, '2026-06-15')).toEqual([]);
    expect(openingEditProblems('2026-03-31', 20n, 30n, '2026-06-15').join(' ')).toContain('không được nhỏ hơn');
    expect(openingEditProblems('2026-06-15', 70n, 30n, '2026-06-15').join(' ')).toContain('ngày chốt phải trước');
    expect(openingEditProblems('2026-12-31', 0n, 0n, null)).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)('M32-16f: phân bổ tiền thu vào nợ đầu kỳ qua API, báo cáo, tổng quan (PostgreSQL)', () => {
  let t: TestApp;
  let project: string;
  let contractId: string;
  let openingId: string;
  let accountant: TestUser;
  let chiefAcc: TestUser;
  let director: TestUser;
  let firstEntry: string;

  const summary = async () => (await api(t.app, accountant).get(`/hop-dong/${contractId}/dong-tien/tong-hop`).expect(200)).body as { noDauKy: { id: string; noPhieuGia: string; daPhanBo: string; conLai: string } | null };
  const receive = (ngay: string, soTien: bigint, phanBo: object[]) => api(t.app, accountant).post(`/hop-dong/${contractId}/thu-chi`).send({ ngay, soTien: soTien.toString(), chungTu: uniq('BC'), phanBo });

  beforeAll(async () => {
    t = await createTestApp();
    project = await createProject(t.prisma, 'Công trình giả lập M32-16f');
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M32-16f', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M32-16f', ['THANH_VIEN_LIEN_DANH'], true);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: project }]);
    chiefAcc = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: project }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: project }]);
    const contract = await createContractViaApi(t.app, officer, project, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3216F'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    contractId = contract.id;
    await activateVersion(t.prisma, contract.versions[0].id, '2025-01-01');
    // Kỳ 2 (31/05, sau ngày chốt) 40, đã thu 25 → còn nợ 15.
    const p2 = await t.prisma.paymentPeriod.create({ data: { projectId: project, contractId, periodNo: 2, fromDate: day('2026-05-01'), toDate: day('2026-05-31'), status: 'DA_CHOT', variationAmount: 40n * M, acceptedAmount: 40n * M, applyVat: false, lockedAt: day('2026-05-31') } });
    const cash = await t.prisma.cashEntry.create({ data: { projectId: project, contractId, direction: 'THU', date: day('2026-06-10'), amount: 25n * M, partnerId: investor.id, documentRef: uniq('PT') } });
    await t.prisma.cashAllocation.create({ data: { projectId: project, contractId, cashEntryId: cash.id, paymentPeriodId: p2.id, amount: 25n * M } });
    const opening = await t.prisma.projectOpeningBalance.create({
      data: { projectId: project, cutoffDate: day('2026-03-31'), status: 'DA_DUYET', revenueBeforeYear: 280n * M, revenueInYear: 40n * M, unpaidOnInvoices: 70n * M, createdById: accountant.id, updatedById: accountant.id, approvedById: chiefAcc.id, approvedAt: new Date() },
    });
    openingId = opening.id;
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('đích "nợ đầu kỳ" có ở tổng hợp dòng tiền; phân bổ tiền thu sau ngày chốt; trước ngày chốt hoặc vượt nợ bị từ chối', async () => {
    expect((await summary()).noDauKy).toEqual({ id: openingId, ngayChot: '2026-03-31', noPhieuGia: (70n * M).toString(), daPhanBo: '0', conLai: (70n * M).toString() });
    const ok = (await receive('2026-06-15', 30n * M, [{ noDauKyId: openingId, soTien: (30n * M).toString() }]).expect(201)).body as { id: string; chuaPhanBo: string; allocations: { openingBalanceId: string; amount: string }[] };
    firstEntry = ok.id;
    expect(ok.chuaPhanBo).toBe('0');
    expect(ok.allocations[0]).toMatchObject({ openingBalanceId: openingId, amount: (30n * M).toString() });
    expect((await summary()).noDauKy).toMatchObject({ daPhanBo: (30n * M).toString(), conLai: (40n * M).toString() });

    const early = await receive('2026-03-20', 5n * M, [{ noDauKyId: openingId, soTien: (5n * M).toString() }]).expect(400);
    expect(JSON.stringify(early.body)).toContain('không sau ngày chốt');
    const over = await receive('2026-07-01', 50n * M, [{ noDauKyId: openingId, soTien: (50n * M).toString() }]).expect(400);
    expect(JSON.stringify(over.body)).toContain('vượt nợ trên phiếu giá đầu kỳ');
    // Đặt lại phân bổ của chính lần thu đó: không tính trùng phần cũ của nó.
    await api(t.app, accountant).put(`/thu-chi/${firstEntry}/phan-bo`).send({ phanBo: [{ noDauKyId: openingId, soTien: (30n * M).toString() }] }).expect(200);
    const view = (await api(t.app, chiefAcc).get(`/du-an/${project}/so-dau-ky`).expect(200)).body as { noDauKyDaPhanBo: string; noDauKyConLai: string };
    expect(view).toMatchObject({ noDauKyDaPhanBo: (30n * M).toString(), noDauKyConLai: (40n * M).toString() });
  });

  it('báo cáo tổng hợp năm trừ tiền đã phân bổ khỏi nợ trên phiếu giá; tổng quan trừ khỏi còn phải thu', async () => {
    const annual = (await api(t.app, director).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}?nam=2026&denNgay=2026-11-30&projectId=${project}`).expect(200)).body as { dong: { o: Record<string, string>; nguon: Record<string, { duongDanApi: string }> }[] };
    // 70 nợ đầu kỳ − 30 đã trả + (40 − 25) kỳ 2.
    expect(annual.dong[0]!.o.noPhieuGia).toBe((55n * M).toString());
    const src = (await api(t.app, director).get(annual.dong[0]!.nguon.noPhieuGia!.duongDanApi).expect(200)).body as { tongGiaTri: string; banGhi: { loai: string }[] };
    expect(BigInt(src.tongGiaTri)).toBe(55n * M);
    expect(src.banGhi.map((b) => b.loai)).toContain('THU_CHI');
    // Báo cáo đến trước ngày thu: chưa trừ.
    const before = (await api(t.app, director).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}?nam=2026&denNgay=2026-06-12&projectId=${project}`).expect(200)).body as { dong: { o: Record<string, string> }[] };
    expect(before.dong[0]!.o.noPhieuGia).toBe((85n * M).toString());

    const overview = (await api(t.app, director).get('/tong-quan?ngay=2026-11-30').expect(200)).body as { duAn: { duAnId: string; conPhaiThu368: string; soDauKy: { noPhieuGia: string } }[] };
    const row = overview.duAn.find((d) => d.duAnId === project)!;
    expect(row.conPhaiThu368).toBe((55n * M).toString());
    expect(row.soDauKy.noPhieuGia).toBe((40n * M).toString());
  });

  it('sửa số đầu kỳ đã có phân bổ: nợ nhỏ hơn số đã phân bổ, ngày chốt sau lần thu đều bị từ chối; hủy lần thu thì gỡ phân bổ', async () => {
    await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/mo-khoa`).send({ lyDo: 'Đối chiếu lại (giả lập)' }).expect(201);
    const body = { ngayChot: '2026-03-31', dtDenHetNamTruoc: (280n * M).toString(), dtLuyKeNam: (40n * M).toString(), noPhieuGia: (20n * M).toString() };
    expect(JSON.stringify((await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`).send(body).expect(400)).body)).toContain('không được nhỏ hơn');
    expect(JSON.stringify((await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`).send({ ...body, noPhieuGia: (70n * M).toString(), ngayChot: '2026-06-30' }).expect(400)).body)).toContain('ngày chốt phải trước');
    await api(t.app, accountant).put(`/du-an/${project}/so-dau-ky`).send({ ...body, noPhieuGia: (60n * M).toString() }).expect(200);
    // Chưa duyệt lại: không phân bổ thêm được.
    expect(JSON.stringify((await receive('2026-08-01', 1n * M, [{ noDauKyId: openingId, soTien: (1n * M).toString() }]).expect(400)).body)).toContain('chưa được kế toán trưởng duyệt');
    await api(t.app, chiefAcc).post(`/du-an/${project}/so-dau-ky/duyet`).expect(201);
    await api(t.app, accountant).post(`/thu-chi/${firstEntry}/huy`).send({ lyDo: 'Nhập sai (giả lập)' }).expect(201);
    expect((await summary()).noDauKy).toMatchObject({ noPhieuGia: (60n * M).toString(), daPhanBo: '0', conLai: (60n * M).toString() });
  });
});
