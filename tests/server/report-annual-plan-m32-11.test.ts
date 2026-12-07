// M32-11 (docs/67 mục 3.5, 4.5 điểm 3, 6.11; kiểm thử bắt buộc mục 7 số 13, 14, 17): kế hoạch nghiệm thu tháng trong kế hoạch sản lượng M21,
// kế hoạch năm của gói thầu dự kiến trúng (M17), cấu hình `baoCao.keHoachSxkd.trangThaiCoHoiDuKien`, báo cáo "Kế hoạch sản xuất kinh doanh
// năm" (KE_HOACH_SXKD_NAM, nhóm MAU_CONG_TY) hai nhóm và khối ký. Dữ liệu trong tệp này đều là giả lập.
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withVat } from '../../app/server/src/reports/catalog/annual-business-calc.js';
import {
  ANNUAL_PLAN_REPORT_CODE, bidValue, bidValues, GROUP_EXPECTED, GROUP_PLANNED, pickPlanVersion, planGroupOf, planTotals, planValues,
} from '../../app/server/src/reports/catalog/annual-plan-calc.js';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import { annualPlanConfigOf, reportConfigOf } from '../../app/server/src/reports/report-config.js';
import { writeLayoutXlsx } from '../../app/server/src/reports/report-layout-excel.js';
import { parseLayout, sanitizeLayout } from '../../app/server/src/reports/report-layout.js';
import type { ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const M = 1_000_000n;
const RULE = { mode: 'HALF_UP' as const, unit: 1n };
const template = () => JSON.parse(readFileSync(new URL('../../app/server/config-templates/mau-368.json', import.meta.url), 'utf8')) as { baoCao: { boCuc: Record<string, unknown> } };

describe('M32-11: hàm thuần, cấu hình và đăng ký báo cáo KE_HOACH_SXKD_NAM', () => {
  it('đã đăng ký nhóm MAU_CONG_TY; cột sản lượng che theo SAN_LUONG_XEM, cột doanh thu theo DONG_TIEN_XEM', () => {
    const report = findReport(ANNUAL_PLAN_REPORT_CODE)!;
    expect(report).toMatchObject({ nhom: 'MAU_CONG_TY', quyenCan: ['DU_AN_XEM'], nhomNhayCam: 'DON_GIA' });
    const perm = (ma: string) => report.cot.find((c) => c.ma === ma)?.quyenXem;
    for (const c of ['giaTriHopDong', 'slDenHetNamTruoc', 'slConLaiDauNam', 'slKeHoachNam', 'slLuyKeNam', 'slConLaiKeHoach']) expect(perm(c)).toBe('SAN_LUONG_XEM');
    for (const c of ['dtDenHetNamTruoc', 'dtDoDangDauNam', 'dtKeHoachNam', 'dtLuyKeNam', 'dtConLaiKeHoach']) expect(perm(c)).toBe('DONG_TIEN_XEM');
  });

  it('cấu hình trangThaiCoHoiDuKien: mặc định DA_NOP; trạng thái lạ bị loại; mảng rỗng giữ nguyên', () => {
    expect(annualPlanConfigOf(undefined)).toEqual({ trangThaiCoHoiDuKien: ['DA_NOP'] });
    expect(annualPlanConfigOf({ trangThaiCoHoiDuKien: ['DA_NOP', 'TRUNG', 'LA', 'TRUNG'] })).toEqual({ trangThaiCoHoiDuKien: ['DA_NOP', 'TRUNG'] });
    expect(annualPlanConfigOf({ trangThaiCoHoiDuKien: [] })).toEqual({ trangThaiCoHoiDuKien: [] });
    expect(reportConfigOf({ keHoachSxkd: { trangThaiCoHoiDuKien: ['THAM_GIA'] } }).keHoachSxkd).toEqual({ trangThaiCoHoiDuKien: ['THAM_GIA'] });
  });

  it('kiểm thử 13 (hàm thuần): kế hoạch năm = tổng dòng của phiên bản; sản lượng cộng thuế trên ô tháng, nghiệm thu không cộng thuế; phần 368', () => {
    const lines = [
      { month: 3, amount: 15n, acceptance: 0n },
      { month: 3, amount: 0n, acceptance: 7n },
      { month: 6, amount: 100n, acceptance: 50n },
    ];
    const gross = (a: bigint) => withVat(a, 1000, RULE);
    // Tháng 3: 15 → 17 (1,5 làm tròn nửa lên một lần); tháng 6: 100 → 110. Nghiệm thu 57 giữ nguyên.
    expect(planTotals(lines, gross, (a) => a)).toEqual({ output: 127n, acceptance: 57n });
    expect(planTotals(lines, (a) => a, (a) => a)).toEqual({ output: 115n, acceptance: 57n }); // hợp đồng chưa khai thuế: đúng bằng tổng dòng
    expect(planTotals(lines, gross, (a) => a / 2n)).toEqual({ output: 8n + 55n, acceptance: 3n + 25n });
    expect(planTotals([], gross, (a) => a)).toEqual({ output: 0n, acceptance: 0n });
  });

  it('phiên bản hiệu lực: bản đã duyệt mới nhất có ngày hiệu lực ≤ đến ngày; chưa bản nào hiệu lực thì bản mới nhất', () => {
    const v = (version: number, iso: string) => ({ version, effectiveDate: day(iso) });
    expect(pickPlanVersion([v(1, '2026-07-01'), v(0, '2026-01-01'), v(2, '2026-12-01')], '2026-11-30')?.version).toBe(1);
    expect(pickPlanVersion([v(0, '2026-12-15')], '2026-11-30')?.version).toBe(0);
    expect(pickPlanVersion([], '2026-11-30')).toBeNull();
  });

  it('cột dẫn xuất, nhóm và dòng gói thầu', () => {
    const base = { giaTriHopDong: 1_000n, slDenHetNamTruoc: 300n, slTrongNam: 120n, dtDenHetNamTruoc: 250n, dtTrongNam: 90n };
    expect(planValues(base, { output: 200n, acceptance: 150n })).toEqual({
      giaTriHopDong: 1_000n, slDenHetNamTruoc: 300n, slConLaiDauNam: 700n, slKeHoachNam: 200n, slLuyKeNam: 120n, slConLaiKeHoach: 80n,
      dtDenHetNamTruoc: 250n, dtDoDangDauNam: 50n, dtKeHoachNam: 150n, dtLuyKeNam: 90n, dtConLaiKeHoach: 60n,
    });
    expect(planValues({ ...base, giaTriHopDong: null }, null)).toMatchObject({ slConLaiDauNam: null, slKeHoachNam: null, slConLaiKeHoach: null, dtKeHoachNam: null, dtConLaiKeHoach: null });
    expect(planGroupOf(true, false, false)).toBe(GROUP_EXPECTED);
    expect(planGroupOf(true, true, false)).toBe(GROUP_EXPECTED);
    expect(planGroupOf(true, false, true)).toBe(GROUP_PLANNED);
    expect(planGroupOf(false, true, false)).toBe(GROUP_PLANNED);
    expect(planGroupOf(false, false, true)).toBeNull();
    expect(bidValue({ winningPrice: 9n, packagePrice: 10n })).toBe(9n);
    expect(bidValue({ winningPrice: null, packagePrice: 10n })).toBe(10n);
    expect(bidValues({ winningPrice: null, packagePrice: 10n, plannedOutputAmount: 4n, plannedAcceptanceAmount: null })).toMatchObject({
      giaTriHopDong: 10n, slDenHetNamTruoc: null, slLuyKeNam: null, slConLaiDauNam: 10n, slKeHoachNam: 4n, slConLaiKeHoach: 4n, dtKeHoachNam: null, dtLuyKeNam: null,
    });
  });

  it('bố cục mẫu 368: không có mã cột lạ, hai nhóm theo tên nhóm của báo cáo, khối ký Phòng Tổng hợp lập – Giám đốc duyệt', () => {
    const layout = parseLayout(template().baoCao.boCuc[ANNUAL_PLAN_REPORT_CODE])!;
    expect(layout).not.toBeNull();
    expect(sanitizeLayout(layout, findReport(ANNUAL_PLAN_REPORT_CODE)!.cot.map((c) => c.ma))).toEqual(layout);
    expect(layout.nhomDong.map((g) => g.dieuKien)).toEqual([[GROUP_PLANNED], [GROUP_EXPECTED]]);
    expect(layout.khoiKy).toEqual([{ chucDanh: 'Phòng Tổng hợp', ghiChu: 'Lập' }, { chucDanh: 'Giám đốc', ghiChu: 'Duyệt' }]);
  });
});

interface RunBody {
  cot: { ma: string }[];
  daCheCot: boolean;
  dong: { key: string; nhom: string | null; o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[];
  tong: Record<string, unknown>;
  ghiChu: string[];
  chayLuc: string;
}

describe.skipIf(!hasDatabase)('M32-11: kế hoạch nghiệm thu, kế hoạch năm gói thầu và KE_HOACH_SXKD_NAM qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let projectC: string;
  let director: TestUser;
  let chief: TestUser;
  let planner: TestUser;
  let bidder: TestUser;
  let admin: TestUser;
  let contractA: ContractFixture;
  let lineKey: string;
  let planA: string;
  let bidDaNop: string;
  let bidTheoDoi: string;
  let bidOtherYear: string;
  let bidHuy: string;
  const Q = 'nam=2026&denNgay=2026-11-30';

  const run = async (user: TestUser, qs: string, expected = 200) => (await api(t.app, user).get(`/bao-cao/${ANNUAL_PLAN_REPORT_CODE}?${qs}`).expect(expected)).body as RunBody;
  const big = (v: unknown) => (v === null || v === undefined ? null : BigInt(v as string));
  const row = (body: RunBody, key: string) => body.dong.find((r) => r.key === key);

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Công trình giả lập M32-11 A');
    projectB = await createProject(t.prisma, 'Công trình giả lập M32-11 B');
    projectC = await createProject(t.prisma, 'Công trình giả lập M32-11 C');
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M32-11', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M32-11', ['THANH_VIEN_LIEN_DANH'], true);
    await t.prisma.project.update({ where: { id: projectA }, data: { phaseCode: 'THI_CONG', investorId: investor.id } });

    const scoped = (role: 'GIAM_DOC_DU_AN' | 'PHONG_HOP_DONG') => [projectA, projectB, projectC].map((projectId) => ({ role, projectId }));
    director = await createUser(t.prisma, [...scoped('GIAM_DOC_DU_AN'), { role: 'PHONG_KE_HOACH', projectId: null }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    planner = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    bidder = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    const officer = await createUser(t.prisma, scoped('PHONG_HOP_DONG'));

    // Hợp đồng A: 1.100 triệu (sau thuế), thuế GTGT 10%, đơn giá 1 triệu/m3 (trước thuế).
    contractA = await createContractViaApi(t.app, officer, projectA, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3211-A'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1100000000', thueGtgtPhanVan: 1000,
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    lineKey = ((await api(t.app, officer).post(`/phien-ban/${contractA.versions[0].id}/boq`, {
      phanId: contractA.parts[0].id, maHieu: 'DD-01', noiDung: 'Đắp nền K95', donVi: 'm3', khoiLuong: '1000', donGia: '1000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contractA.versions[0].id, '2025-01-01');
    for (const [date, qty] of [['2025-11-10', '100'], ['2026-03-05', '50']] as const) {
      const d = await t.prisma.siteDiary.create({ data: { projectId: projectA, contractId: contractA.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
      await t.prisma.siteDiaryWorkLine.create({ data: { projectId: projectA, diaryId: d.id, boqLineKey: lineKey, quantity: qty, description: 'Công việc giả lập', sortOrder: 0 } });
    }
    // Kỳ 1 (31/12/2025, được chấp nhận) 80 tr + thuế; kỳ 2 (30/06/2026, đã chốt) 40 tr + thuế.
    for (const [periodNo, toDate, status, amount] of [[1, '2025-12-31', 'DUOC_CHAP_NHAN', 80n * M], [2, '2026-06-30', 'DA_CHOT', 40n * M]] as const) {
      await t.prisma.paymentPeriod.create({ data: { projectId: projectA, contractId: contractA.id, periodNo, fromDate: day(`${toDate.slice(0, 7)}-01`), toDate: day(toDate), status, variationAmount: amount, applyVat: true, ...(status === 'DA_CHOT' ? { lockedAt: day(toDate) } : {}) } });
    }

    // Công trình B: chưa thi công, có hợp đồng 500 tr chưa khai thuế và kế hoạch năm đã duyệt nhưng chưa có thực hiện → nhóm II.
    const contractB = await createContractViaApi(t.app, officer, projectB, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3211-B'), ngayKy: '2026-02-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '500000000',
      phan: [{ ma: 'P1', ten: 'Cống', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, contractB.versions[0].id, '2026-02-01');
    const planB = await t.prisma.outputPlan.create({ data: { projectId: projectB, contractId: contractB.id, year: 2026, version: 0, status: 'DA_DUYET', effectiveDate: day('2026-02-01') } });
    await t.prisma.outputPlanLine.createMany({ data: [
      { projectId: projectB, planId: planB.id, month: 10, amount: 120n * M, plannedAcceptanceAmount: 0n },
      { projectId: projectB, planId: planB.id, month: 12, amount: 0n, plannedAcceptanceAmount: 100n * M },
    ] });
    // Công trình C: chưa thi công, có hợp đồng nhưng không có kế hoạch → không vào báo cáo.
    await createContractViaApi(t.app, officer, projectC, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M3211-C'), ngayKy: '2026-02-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '300000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });

    // Cơ hội dự thầu.
    const bid = (code: string, status: 'DA_NOP' | 'THEO_DOI' | 'HUY', planYear: number | null, extra: Record<string, unknown> = {}) =>
      t.prisma.bidOpportunity.create({ data: { code: uniq(code), packageName: `Gói thầu giả lập ${code}`, inviterId: investor.id, submissionDeadline: day('2026-05-10'), requirements: {}, jvPlan: [], status, planYear, ...extra } });
    bidDaNop = (await bid('CH-M3211-NOP', 'DA_NOP', null, { packagePrice: 2_000n * M })).id;
    bidTheoDoi = (await bid('CH-M3211-TD', 'THEO_DOI', 2026, { packagePrice: 700n * M, plannedOutputAmount: 100n * M })).id;
    bidOtherYear = (await bid('CH-M3211-27', 'DA_NOP', 2027, { packagePrice: 900n * M, plannedOutputAmount: 900n * M })).id;
    bidHuy = (await bid('CH-M3211-HUY', 'HUY', null)).id;
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('kế hoạch nghiệm thu trong kế hoạch sản lượng: ghi theo tháng ở dòng chung, dòng chỉ ghi nghiệm thu có giá trị sản lượng 0, cộng tháng – năm; âm bị từ chối', async () => {
    const created = (await api(t.app, planner).post(`/du-an/${projectA}/san-luong/ke-hoach`, { nam: 2026, ngayHieuLuc: '2026-01-01' }).expect(201)).body as { id: string };
    planA = created.id;
    const put = (dong: object[]) => api(t.app, planner).put(`/ke-hoach-san-luong/${planA}/dong`, { dong });
    await put([{ thang: 6, giaTri: '1', keHoachNghiemThu: '-5' }]).expect(400);
    await put([{ thang: 6 }]).expect(400); // dòng không BOQ thiếu cả giá trị lẫn nghiệm thu
    const detail = (await put([
      { thang: 3, dongBoqKey: lineKey, khoiLuong: '60' },
      { thang: 6, giaTri: '20000000', keHoachNghiemThu: '50000000' },
      { thang: 9, keHoachNghiemThu: '30000000' },
    ]).expect(200)).body as { dong: { thang: number; giaTri: string; keHoachNghiemThu: string }[]; tongNam: string; tongNamNghiemThu: string; theoThangNghiemThu: { thang: number; giaTri: string }[] };
    expect(detail.tongNam).toBe((80n * M).toString()); // 60 m3 × 1 tr + 20 tr (trước thuế, theo đơn giá hợp đồng)
    expect(detail.tongNamNghiemThu).toBe((80n * M).toString());
    expect(detail.dong.find((l) => l.thang === 9)).toMatchObject({ giaTri: '0', keHoachNghiemThu: (30n * M).toString() });
    expect(detail.theoThangNghiemThu.find((m) => m.thang === 6)?.giaTri).toBe((50n * M).toString());
    // Phiên bản điều chỉnh sao từ bản đã duyệt mang theo kế hoạch nghiệm thu (cùng phiên bản, cùng duyệt — không có luồng thứ hai).
    await t.prisma.outputPlan.update({ where: { id: planA }, data: { status: 'DA_DUYET', approvedAt: new Date() } });
    const v1 = (await api(t.app, planner).post(`/du-an/${projectA}/san-luong/ke-hoach`, { nam: 2026, lyDo: 'Điều chỉnh giả lập', ngayHieuLuc: '2026-12-15' }).expect(201)).body as { id: string; tongNamNghiemThu: string };
    expect(v1.tongNamNghiemThu).toBe((80n * M).toString());
    await api(t.app, planner).put(`/ke-hoach-san-luong/${v1.id}/dong`, { dong: [{ thang: 12, giaTri: '999000000', keHoachNghiemThu: '999000000' }] }).expect(200);
    await t.prisma.outputPlan.update({ where: { id: v1.id }, data: { status: 'DA_DUYET', approvedAt: new Date() } });
  });

  it('kế hoạch năm của cơ hội dự thầu: ghi, xem lại, xóa; thiếu năm thì 400; cơ hội đã hủy thì 409; không có DAU_THAU_SUA thì 403', async () => {
    const put = (user: TestUser, id: string, body: object) => api(t.app, user).put(`/dau-thau/co-hoi/${id}/ke-hoach-nam`, body);
    const saved = (await put(bidder, bidDaNop, { nam: 2026, sanLuong: '500000000', nghiemThu: '300000000' }).expect(200)).body as { keHoachNam: unknown; trangThai: string };
    expect(saved.keHoachNam).toEqual({ nam: 2026, sanLuong: '500000000', nghiemThu: '300000000' });
    expect(saved.trangThai).toBe('DA_NOP');
    expect(((await api(t.app, bidder).get(`/dau-thau/co-hoi/${bidDaNop}`).expect(200)).body as { keHoachNam: unknown }).keHoachNam).toEqual({ nam: 2026, sanLuong: '500000000', nghiemThu: '300000000' });
    await put(bidder, bidDaNop, { nam: null, sanLuong: '1' }).expect(400);
    await put(bidder, bidDaNop, { nam: 2026, sanLuong: '-1' }).expect(400);
    await put(bidder, bidHuy, { nam: 2026 }).expect(409);
    await put(chief, bidDaNop, { nam: 2026 }).expect(403);
    const cleared = (await put(bidder, bidTheoDoi, { nam: null }).expect(200)).body as { keHoachNam: unknown };
    expect(cleared.keHoachNam).toBeNull();
    await put(bidder, bidTheoDoi, { nam: 2026, sanLuong: '100000000' }).expect(200);
  });

  it('kiểm thử 13: số đúng nguồn — thực hiện như báo cáo tổng hợp, kế hoạch bằng tổng dòng phiên bản hiệu lực (cộng thuế sản lượng), nhóm I – II, gói thầu dự kiến trúng theo cấu hình', async () => {
    const body = await run(director, Q);
    const keys = body.dong.map((r) => r.key);
    expect(keys.filter((k) => k.startsWith('DA:'))).toEqual([`DA:${projectA}`, `DA:${projectB}`]);
    expect(keys).toContain(`CH:${bidDaNop}`);
    expect(keys).not.toContain(`CH:${bidTheoDoi}`); // THEO_DOI ngoài cấu hình mặc định
    expect(keys).not.toContain(`CH:${bidOtherYear}`); // kế hoạch năm khác
    const a = row(body, `DA:${projectA}`)!;
    expect(a.nhom).toBe(GROUP_PLANNED);
    const o = Object.fromEntries(Object.entries(a.o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+$/.test(v) ? BigInt(v) : v]));
    // Phiên bản 1 hiệu lực 15/12 (sau đến ngày) → dùng phiên bản 0: tháng 3 60 tr → 66 tr, tháng 6 20 tr → 22 tr (cộng 10% thuế); nghiệm thu 80 tr.
    expect(o).toMatchObject({
      giaTriHopDong: 1_100n * M, slDenHetNamTruoc: 110n * M, slConLaiDauNam: 990n * M, slKeHoachNam: 88n * M, slLuyKeNam: 55n * M, slConLaiKeHoach: 33n * M,
      dtDenHetNamTruoc: 88n * M, dtDoDangDauNam: 22n * M, dtKeHoachNam: 80n * M, dtLuyKeNam: 44n * M, dtConLaiKeHoach: 36n * M, ghiChu: '',
    });
    const b = row(body, `DA:${projectB}`)!;
    expect(b.nhom).toBe(GROUP_EXPECTED);
    expect(b.o).toMatchObject({ giaTriHopDong: (500n * M).toString(), slKeHoachNam: (120n * M).toString(), dtKeHoachNam: (100n * M).toString(), slLuyKeNam: '0' }); // chưa khai thuế: đúng tổng dòng
    const bid = row(body, `CH:${bidDaNop}`)!;
    expect(bid.nhom).toBe(GROUP_EXPECTED);
    expect(bid.o).toMatchObject({ giaTriHopDong: (2_000n * M).toString(), slKeHoachNam: (500n * M).toString(), dtKeHoachNam: (300n * M).toString(), slLuyKeNam: null, dtLuyKeNam: null, chuDauTu: 'Ban QLDA giả lập M32-11' });
    // Nhóm I trước nhóm II.
    expect(body.dong.findIndex((r) => r.nhom === GROUP_EXPECTED)).toBeGreaterThan(body.dong.findIndex((r) => r.key === `DA:${projectA}`));
    // Tổng chỉ cộng ô có số (dòng gói thầu không có thực hiện).
    const mine = body.dong.filter((r) => [`DA:${projectA}`, `DA:${projectB}`, `CH:${bidDaNop}`].includes(r.key));
    if (mine.length === body.dong.length) {
      expect(big(body.tong.slKeHoachNam)).toBe(88n * M + 120n * M + 500n * M);
      expect(big(body.tong.slLuyKeNam)).toBe(55n * M);
    }

    // Đổi cấu hình: THEO_DOI cũng là dự kiến trúng → gói thầu đang theo dõi vào nhóm II.
    try {
      await api(t.app, admin).put('/bao-cao/cau-hinh', { keHoachSxkd: { trangThaiCoHoiDuKien: ['DA_NOP', 'THEO_DOI'] } }).expect(200);
      const more = await run(director, Q);
      expect(row(more, `CH:${bidTheoDoi}`)?.o).toMatchObject({ giaTriHopDong: (700n * M).toString(), slKeHoachNam: (100n * M).toString() });
      await api(t.app, admin).put('/bao-cao/cau-hinh', { keHoachSxkd: { trangThaiCoHoiDuKien: ['KHONG_CO'] } }).expect(400);
    } finally {
      await api(t.app, admin).put('/bao-cao/cau-hinh', { keHoachSxkd: { trangThaiCoHoiDuKien: ['DA_NOP'] } }).expect(200);
    }
  });

  it('liên kết nguồn: kế hoạch dẫn tới phiên bản kế hoạch sản lượng, thực hiện dẫn tới nhật ký – kỳ thanh toán, gói thầu dẫn tới cơ hội; tổng nguồn bằng ô', async () => {
    const body = await run(director, Q);
    const a = row(body, `DA:${projectA}`)!;
    const src = async (link: { duongDanApi: string }) => (await api(t.app, director).get(link.duongDanApi).expect(200)).body as { tongGiaTri: string | null; banGhi: { loai: string; id: string | null; duongDan: string | null }[] };
    const plan = await src(a.nguon.slKeHoachNam!);
    expect(plan.banGhi).toEqual([expect.objectContaining({ loai: 'KE_HOACH_SAN_LUONG', id: planA, duongDan: `du-an/${projectA}/san-luong` })]);
    expect(big(plan.tongGiaTri)).toBe(88n * M);
    expect(big((await src(a.nguon.dtKeHoachNam!)).tongGiaTri)).toBe(80n * M);
    const sl = await src(a.nguon.slLuyKeNam!);
    expect(sl.banGhi.map((x) => x.loai)).toEqual(['NHAT_KY']);
    expect(big(sl.tongGiaTri)).toBe(55n * M);
    expect(big((await src(a.nguon.dtDenHetNamTruoc!)).tongGiaTri)).toBe(88n * M);
    const bid = await src(row(body, `CH:${bidDaNop}`)!.nguon.giaTriHopDong!);
    expect(bid.banGhi[0]).toMatchObject({ loai: 'CO_HOI_DU_THAU', duongDan: `dau-thau/co-hoi/${bidDaNop}` });
    expect(big(bid.tongGiaTri)).toBe(2_000n * M);
    await api(t.app, director).get(`/bao-cao/${ANNUAL_PLAN_REPORT_CODE}/nguon?${Q}&dongKey=DA:${projectA}&cot=slConLaiKeHoach`).expect(400);
  });

  it('che theo quyền: không có DONG_TIEN_XEM thì không có cột doanh thu, không xem nguồn; không có quyền xem cơ hội thì không có dòng gói thầu; lọc dự án thì không có gói thầu', async () => {
    const body = await run(chief, Q);
    const cols = body.cot.map((c) => c.ma);
    expect(cols).toContain('slKeHoachNam');
    for (const c of ['dtKeHoachNam', 'dtLuyKeNam', 'dtDoDangDauNam']) expect(cols).not.toContain(c);
    expect(body.dong.map((r) => r.key)).toEqual([`DA:${projectA}`]);
    expect(body.ghiChu.join(' ')).toContain('DAU_THAU_XEM');
    await api(t.app, chief).get(`/bao-cao/${ANNUAL_PLAN_REPORT_CODE}/nguon?${Q}&dongKey=DA:${projectA}&cot=dtKeHoachNam`).expect(403);
    const single = await run(director, `${Q}&projectId=${projectB}`);
    expect(single.dong.map((r) => r.key)).toEqual([`DA:${projectB}`]);
  });

  it('kiểm thử 14: Excel theo bố cục mẫu 368 đọc lại không ô lỗi, tiền là ô số, SUM đúng dải nhóm, có khối ký; xuất có nhật ký truy cập', async () => {
    const body = await run(director, Q);
    const result = { ...body, chayLuc: new Date(body.chayLuc) } as unknown as ReportRunOutput;
    const buffer = await writeLayoutXlsx(result, parseLayout(template().baoCao.boCuc[ANNUAL_PLAN_REPORT_CODE]));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const cells: ExcelJS.Cell[] = [];
    wb.worksheets[0]!.eachRow((r) => r.eachCell((cell) => cells.push(cell)));
    expect(cells.some((c) => typeof c.value === 'object' && c.value !== null && 'error' in c.value)).toBe(false);
    const texts = cells.map((c) => String(typeof c.value === 'object' && c.value && 'formula' in c.value ? '' : (c.value ?? '')));
    expect(texts.some((x) => x.includes('Kế hoạch sản xuất kinh doanh năm 2026'))).toBe(true);
    expect(texts.some((x) => x.includes('Phòng Tổng hợp'))).toBe(true);
    expect(texts.some((x) => x.includes('Giám đốc'))).toBe(true);
    expect(texts.some((x) => x.includes(`Cộng ${GROUP_EXPECTED}`))).toBe(true);
    const formulas = cells.filter((c) => typeof c.value === 'object' && c.value !== null && 'formula' in c.value).map((c) => c.value as ExcelJS.CellFormulaValue);
    expect(formulas.length).toBeGreaterThan(0);
    expect(formulas.every((f) => /^(SUM\([A-Z]+\d+:[A-Z]+\d+\)|[A-Z]+\d+(\+[A-Z]+\d+)*)$/.test(f.formula))).toBe(true);
    expect(cells.some((c) => c.value === 88_000_000)).toBe(true); // kế hoạch thi công năm của A là ô số

    const before = await t.prisma.accessLog.count({ where: { userId: director.id } });
    const res = await api(t.app, director).get(`/bao-cao/${ANNUAL_PLAN_REPORT_CODE}/xuat-excel-bo-cuc?${Q}`).buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(res.status, Buffer.from(res.body as Buffer).toString()).toBe(200);
    expect(await t.prisma.accessLog.count({ where: { userId: director.id } })).toBeGreaterThan(before);
  });

  it('kiểm thử 17: tài khoản ngoài không gọi được báo cáo', async () => {
    const ext = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: ext.id }, data: { external: true } });
    await api(t.app, ext).get(`/bao-cao/${ANNUAL_PLAN_REPORT_CODE}?${Q}`).expect(403);
  });
});
