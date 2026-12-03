// M21-11b (docs/54 mục 6.4, 10; kiểm thử bắt buộc M21 số 15 — phần tổng quan lãnh đạo và chỉ tiêu M18): bốn chỉ tiêu tự động mới của thư
// viện M18 (SAN_LUONG_KY, HOAN_THANH_KE_HOACH_SAN_LUONG, TY_SUAT_LAI_GOP, HAO_HUT_VUOT) ra đúng số của màn hình Sản lượng, Hiệu quả; che theo
// SAN_LUONG_XEM, HIEU_QUA_XEM; API tổng quan sản lượng (cột tháng / kế hoạch, lãi gộp lũy kế, khối sản lượng công ty năm chỉ cho vai trò
// toàn công ty). Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { AUTO_KPI_BY_CODE, type KpiContext } from '../../app/server/src/kpi/kpi-library.js';
import { monthsCovered } from '../../app/server/src/kpi/kpi-output.js';
import { lineAmount, parseQuantity } from '../../app/server/src/money/money.js';
import { completionBp } from '../../app/server/src/output/output-actual-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe('M21-11b: hàm thuần và đăng ký', () => {
  it('các tháng kỳ phủ: trong năm, qua năm, kỳ một ngày', () => {
    expect(monthsCovered(day('2025-03-01'), day('2025-03-31'))).toEqual(['2025-03']);
    expect(monthsCovered(day('2025-11-15'), day('2026-02-01'))).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsCovered(day('2025-07-09'), day('2025-07-09'))).toEqual(['2025-07']);
  });

  it('M21 số 15: bốn chỉ tiêu mới có trong thư viện M18, có hàm tính, che đúng quyền', () => {
    expect(AUTO_KPI_BY_CODE.get('SAN_LUONG_KY')).toMatchObject({ unit: 'DONG', moneyPermission: 'SAN_LUONG_XEM', coHam: true });
    expect(AUTO_KPI_BY_CODE.get('HOAN_THANH_KE_HOACH_SAN_LUONG')).toMatchObject({ unit: 'PHAN_VAN', moneyPermission: null, coHam: true });
    expect(AUTO_KPI_BY_CODE.get('TY_SUAT_LAI_GOP')).toMatchObject({ unit: 'PHAN_VAN', moneyPermission: 'HIEU_QUA_XEM', coHam: true });
    expect(AUTO_KPI_BY_CODE.get('HAO_HUT_VUOT')).toMatchObject({ unit: 'SO_LUONG', direction: 'THAP_TOT', coHam: true });
    for (const code of ['SAN_LUONG_KY', 'HOAN_THANH_KE_HOACH_SAN_LUONG', 'TY_SUAT_LAI_GOP', 'HAO_HUT_VUOT']) expect(typeof AUTO_KPI_BY_CODE.get(code)!.compute).toBe('function');
  });

  it('xem phần sản lượng, lãi gộp của tổng quan được ghi nhật ký truy cập', () => {
    expect(findSensitiveRoute('get', '/api/tong-quan/san-luong')).toMatchObject({ kind: 'XEM_NHAY_CAM', category: 'DON_GIA' });
  });
});

interface OverviewRow { duAnId: string; sanLuongThang: string | null; keHoachThang: string | null; hoanThanhThangPhanVan: number | null; laiGopLuyKe: string | null; tySuatLaiGopLuyKePhanVan: number | null }
interface OverviewOutput { thang: number; nam: number; duAn: OverviewRow[]; congTyNam: { keHoach: string; thucHien: string; mucTieu: string | null; hoanThanhPhanVan: number | null } | null }

describe.skipIf(!hasDatabase)('M21-11b: chỉ tiêu M18 và tổng quan sản lượng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let director: TestUser;
  let chief: TestUser;
  let engineer: TestUser;
  let board: TestUser;
  let diaryAmount: bigint;
  const P1 = 2_500_333n;
  const PLAN = 10_000_000n;

  async function kpi(user: TestUser, code: string, from = '2025-03-01', to = '2025-03-31') {
    const me = (await loadUserContext(t.prisma, user.id))!;
    const ctx: KpiContext = { prisma: t.prisma, scoped: t.prisma.forUser(me), me, projectId, from: day(from), to: day(to) };
    return AUTO_KPI_BY_CODE.get(code)!.compute!(ctx);
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-11b (tổng quan sản lượng)');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-11b', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-11b', ['THANH_VIEN_LIEN_DANH'], true);
    const wbs = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Nền đường giả lập', sortOrder: 1 } })).id;
    const contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M21-11b'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '400000000',
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await t.prisma.contract.update({ where: { id: contract.id }, data: { roundingMode: 'HALF_UP', roundingUnit: 1n } });
    const bt = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'ND-01', noiDung: 'Đắp nền K95 giả lập', donVi: 'm3', khoiLuong: '1000', donGia: P1.toString(), hangMucId: wbs,
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2025-01-01');

    // Kế hoạch đã duyệt năm 2025: tháng 3 = 10.000.000 đồng.
    const plan = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2025, version: 0, status: 'DA_DUYET', effectiveDate: day('2025-01-01') } });
    await t.prisma.outputPlanLine.create({ data: { projectId, planId: plan.id, month: 3, wbsNodeId: wbs, boqLineKey: bt, quantity: '4', amount: PLAN } });
    // Nhật ký: một bản đã xác nhận (tính), một bản nháp (không tính).
    for (const [status, q] of [['DA_XAC_NHAN', '2'], ['NHAP', '9']] as const) {
      const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day('2025-03-10'), shift: status === 'NHAP' ? 'CA_DEM' : 'CA_NGAY', authorId: engineer.id, status, syncKey: uniq('NK') } });
      await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt, quantity: q, wbsNodeId: wbs, description: 'Đắp nền giả lập', sortOrder: 0 } });
    }
    diaryAmount = lineAmount(parseQuantity('2')!, P1, { mode: 'HALF_UP', unit: 1n });
    // Doanh thu (cơ sở mặc định: nghiệm thu) 4.000.000; chi phí 1.000.000 → lãi 3.000.000, tỷ suất 75%.
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId: contract.id, recordId: crypto.randomUUID(), acceptedDate: day('2025-03-20'), amount: 4_000_000n, lines: [{ lineKey: bt, quantity: '1', unitPrice: null, amount: '4000000', missingFromVersion: false }] } });
    const vl = (await t.prisma.costCode.findUniqueOrThrow({ where: { code: 'VL' } })).id;
    await t.prisma.costEntry.create({ data: { projectId, entryDate: day('2025-03-15'), costCodeId: vl, amount: 1_000_000n, source: 'NHAP_TAY', reference: uniq('CT'), description: 'Bút toán giả lập M21-11b' } });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 15: SAN_LUONG_KY bằng đúng ô tháng của báo cáo kế hoạch – thực hiện; người không có SAN_LUONG_XEM nhận null', async () => {
    const report = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/thuc-hien?nam=2025`).expect(200)).body as { thang: { thang: number; nhatKy: string }[] };
    const r = await kpi(director, 'SAN_LUONG_KY');
    expect(r.value).toBe(diaryAmount);
    expect(r.value!.toString()).toBe(report.thang[2]!.nhatKy);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]!.giaTri).toBe(diaryAmount.toString());
    const hidden = await kpi(engineer, 'SAN_LUONG_KY');
    expect(hidden.masked).toBe(true);
    expect(hidden.value).toBeNull();
    expect(hidden.records.every((x) => x.giaTri === null)).toBe(true);
    expect((await kpi(director, 'SAN_LUONG_KY', '2025-04-01', '2025-04-30')).value).toBe(0n);
  });

  it('HOAN_THANH_KE_HOACH_SAN_LUONG bằng % tháng của báo cáo; tháng chưa có kế hoạch thì trống; % không che', async () => {
    const r = await kpi(director, 'HOAN_THANH_KE_HOACH_SAN_LUONG');
    expect(Number(r.value)).toBe(completionBp(diaryAmount, PLAN));
    const eng = await kpi(engineer, 'HOAN_THANH_KE_HOACH_SAN_LUONG');
    expect(eng.value).toBe(r.value);
    expect(eng.records[0]!.nhan).not.toContain('đồng');
    expect((await kpi(director, 'HOAN_THANH_KE_HOACH_SAN_LUONG', '2025-05-01', '2025-05-31')).value).toBeNull();
  });

  it('TY_SUAT_LAI_GOP = lãi ÷ doanh thu như màn hình Hiệu quả; chỉ huy trưởng (không có HIEU_QUA_XEM) bị che', async () => {
    const r = await kpi(director, 'TY_SUAT_LAI_GOP');
    expect(r.value).toBe(7500n);
    expect(r.note).toContain('Số quản trị');
    const hidden = await kpi(chief, 'TY_SUAT_LAI_GOP');
    expect(hidden.masked).toBe(true);
    expect(hidden.value).toBeNull();
    expect(hidden.records).toEqual([]);
  });

  it('HAO_HUT_VUOT đếm vật tư vượt hao hụt cho phép (dự án chưa xuất vật tư: 0)', async () => {
    const r = await kpi(chief, 'HAO_HUT_VUOT');
    expect(r.value).toBe(0n);
    expect(r.records).toEqual([]);
  });

  it('M21 số 15: tổng quan — giám đốc dự án thấy sản lượng tháng, kế hoạch, lãi gộp lũy kế; không có khối công ty', async () => {
    const view = (await api(t.app, director).get('/tong-quan/san-luong?ngay=2025-03-31').expect(200)).body as OverviewOutput;
    expect(view.thang).toBe(3);
    const row = view.duAn.find((d) => d.duAnId === projectId)!;
    expect(row.sanLuongThang).toBe(diaryAmount.toString());
    expect(row.keHoachThang).toBe(PLAN.toString());
    expect(row.hoanThanhThangPhanVan).toBe(completionBp(diaryAmount, PLAN));
    const profit = (await api(t.app, director).get(`/du-an/${projectId}/hieu-qua?nam=2025`).expect(200)).body as { luyKeTuDauDuAn: { laiGop: string | null } };
    expect(row.laiGopLuyKe).toBe(profit.luyKeTuDauDuAn.laiGop);
    expect(row.laiGopLuyKe).toBe('3000000');
    expect(view.congTyNam).toBeNull();
  }, 120_000);

  it('M21 số 15: chỉ huy trưởng thấy sản lượng nhưng lãi gộp null; kỹ thuật thấy % nhưng số tiền null', async () => {
    const c = ((await api(t.app, chief).get('/tong-quan/san-luong?ngay=2025-03-31').expect(200)).body as OverviewOutput).duAn.find((d) => d.duAnId === projectId)!;
    expect(c.sanLuongThang).toBe(diaryAmount.toString());
    expect(c.laiGopLuyKe).toBeNull();
    expect(c.tySuatLaiGopLuyKePhanVan).toBeNull();
    const e = ((await api(t.app, engineer).get('/tong-quan/san-luong?ngay=2025-03-31').expect(200)).body as OverviewOutput).duAn.find((d) => d.duAnId === projectId)!;
    expect(e.sanLuongThang).toBeNull();
    expect(e.keHoachThang).toBeNull();
    expect(e.hoanThanhThangPhanVan).toBe(completionBp(diaryAmount, PLAN));
    expect(e.laiGopLuyKe).toBeNull();
  }, 120_000);

  it('ban giám đốc (toàn công ty) có khối sản lượng công ty năm gồm dự án này', async () => {
    const view = (await api(t.app, board).get('/tong-quan/san-luong?ngay=2025-03-31').expect(200)).body as OverviewOutput;
    expect(view.congTyNam).not.toBeNull();
    expect(BigInt(view.congTyNam!.keHoach)).toBeGreaterThanOrEqual(PLAN);
    expect(BigInt(view.congTyNam!.thucHien)).toBeGreaterThanOrEqual(diaryAmount);
    expect(view.congTyNam).toHaveProperty('mucTieu');
  }, 300_000);

  it('ngày không hợp lệ bị từ chối', async () => {
    await api(t.app, director).get('/tong-quan/san-luong?ngay=abc').expect(400);
  });
});
