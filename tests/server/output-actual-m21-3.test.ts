// M21-3 (docs/54 mục 4.2, 4.10; kiểm thử bắt buộc M21 số 3, 4, 5 và phần sản lượng của số 15): sản lượng thực hiện theo ba thước đo,
// phần 368, báo cáo kế hoạch – thực hiện, bấm ra bản ghi gốc, nhắc SAN_LUONG, xuất Excel, che giá trị theo SAN_LUONG_XEM.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findSensitiveRoute } from '../../app/server/src/access/sensitive-routes.js';
import { ownShare } from '../../app/server/src/cashflow/debt-calc.js';
import { lineAmount, parseQuantity } from '../../app/server/src/money/money.js';
import {
  belowMonthlyThreshold, completionBp, cumulativeByMeasure, cutoffMonth, monthlyByMeasure, type OutputFact,
} from '../../app/server/src/output/output-actual-calc.js';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const qty = (text: string) => parseQuantity(text)!;
const big = (v: unknown) => BigInt(v as string);

describe('M21-3: hàm thuần sản lượng thực hiện', () => {
  const fact = (measure: OutputFact['measure'], date: string, amount: bigint, contractId = 'c1'): OutputFact => ({ measure, contractId, date, sourceId: `s-${date}`, wbsNodeId: null, boqLineKey: null, amount, quantity: null });

  it('% hoàn thành theo phần vạn làm tròn một lần nửa lên; kế hoạch 0 thì không có %; ngưỡng nhắc', () => {
    expect(completionBp(1n, 3n)).toBe(3333);
    expect(completionBp(2n, 3n)).toBe(6667);
    expect(completionBp(5n, 0n)).toBeNull();
    expect(belowMonthlyThreshold(49n, 100n, 5000)).toBe(true);
    expect(belowMonthlyThreshold(50n, 100n, 5000)).toBe(false);
    expect(belowMonthlyThreshold(0n, 0n, 5000)).toBe(false);
  });

  it('M21 số 5 (phần tính): phần 368 lấy trên từng ô tháng rồi cộng; tháng → năm cộng khớp; lũy kế đến ngày cắt', () => {
    const share = (a: bigint) => (a * 6n) / 10n;
    const facts = [fact('NHAT_KY', '2026-03-01', 100n), fact('NHAT_KY', '2026-03-31', 50n), fact('NGHIEM_THU', '2026-04-02', 1000n), fact('THANH_TOAN_CHOT', '2025-12-31', 7n), fact('NHAT_KY', '2026-05-01', 10n)];
    const m = monthlyByMeasure(facts, 2026, share);
    expect(m.get(3)).toEqual({ NHAT_KY: 90n, NGHIEM_THU: 0n, THANH_TOAN_CHOT: 0n });
    expect(m.get(4)!.NGHIEM_THU).toBe(600n);
    expect(m.has(12)).toBe(false);
    expect(cumulativeByMeasure(facts, '2026-04-30', share)).toEqual({ NHAT_KY: 90n, NGHIEM_THU: 600n, THANH_TOAN_CHOT: 4n });
    expect(cutoffMonth(2025, '2026-12-03')).toBe(12);
    expect(cutoffMonth(2026, '2026-12-03')).toBe(12);
    expect(cutoffMonth(2026, '2026-07-15')).toBe(7);
    expect(cutoffMonth(2027, '2026-12-03')).toBe(0);
  });

  it('nhắc SAN_LUONG là loại mới của trung tâm nhắc hạn; xuất Excel được ghi nhật ký truy cập', () => {
    expect(REMINDER_KINDS).toContain('SAN_LUONG');
    expect(findSensitiveRoute('get', '/api/du-an/:projectId/san-luong/thuc-hien/xuat-excel')).toMatchObject({ kind: 'XUAT_NHAY_CAM', category: 'DON_GIA' });
  });
});

interface Row { thang: number; keHoach: string | null; nhatKy: string | null; nghiemThu: string | null; thanhToan: string | null; tyLeHoanThanhPhanVan: number | null }
interface Report {
  duocXemGiaTri: boolean;
  thuocDoTinhPhanTram: string;
  hopDong: { id: string; coLienDanh: boolean; dangSoVoi: { phienBan: number; nhan: string } | null }[];
  thang: Row[];
  quy: (Omit<Row, 'thang'> & { quy: number })[];
  tongNam: Omit<Row, 'thang'>;
  luyKeTuDauDuAn: Omit<Row, 'thang'> & { denNgay: string };
  bangHangMuc: { dong: (Omit<Row, 'thang'> & { hangMucId: string | null; dongBoq: { dongBoqKey: string; nhatKy: string | null }[] })[] };
  nhatKyChuaGanDongBoq: number;
}

describe.skipIf(!hasDatabase)('M21-3: sản lượng thực hiện qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let jvProjectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let engineer: TestUser;
  let chiefAccountant: TestUser;
  let outsider: TestUser;
  let bgd: TestUser;
  let officer: TestUser;
  let contract: ContractFixture;
  let jvContract: ContractFixture;
  let bt01: string;
  let wbs1Id: string;
  let author: string;
  let closedPeriodId: string;
  const rule = { mode: 'HALF_UP' as const, unit: 1000n };
  const P1 = 2_500_333n;
  const P2 = 2_600_777n;

  async function diary(project: string, contractId: string, date: string, status: 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN' | 'TU_CHOI', lines: { boq: string | null; q: string | null; wbs?: string | null }[], correctsDiaryId: string | null = null) {
    const d = await t.prisma.siteDiary.create({ data: { projectId: project, contractId, date: day(date), shift: 'CA_NGAY', authorId: author, status, syncKey: uniq('NK'), correctsDiaryId } });
    for (const [i, l] of lines.entries()) {
      await t.prisma.siteDiaryWorkLine.create({ data: { projectId: project, diaryId: d.id, boqLineKey: l.boq, quantity: l.q, wbsNodeId: l.wbs ?? null, description: `Công việc giả lập ${i + 1}`, sortOrder: i } });
    }
    return d.id;
  }

  async function event(project: string, contractId: string, date: string, lines: { key: string; amount: bigint }[], superseded = false) {
    const amount = lines.reduce((s, l) => s + l.amount, 0n);
    return t.prisma.acceptanceEvent.create({
      data: { projectId: project, contractId, recordId: crypto.randomUUID(), acceptedDate: day(date), amount, lines: lines.map((l) => ({ lineKey: l.key, quantity: '0', unitPrice: null, amount: l.amount.toString(), missingFromVersion: false })), supersededAt: superseded ? new Date() : null },
    });
  }

  async function period(project: string, c: ContractFixture, no: number, status: 'DA_CHOT' | 'DUOC_CHAP_NHAN', lockedAt: string | null, lineKey: string, amount: bigint, variation = 0n) {
    const p = await t.prisma.paymentPeriod.create({
      data: { projectId: project, contractId: c.id, periodNo: no, fromDate: day('2026-01-01'), toDate: day('2026-12-31'), status, lockedAt: lockedAt ? new Date(lockedAt) : null, variationAmount: variation, variationBasis: variation ? 'Văn bản duyệt phát sinh giả lập' : null, contractVersionId: c.versions[0].id },
    });
    await t.prisma.paymentLine.create({ data: { projectId: project, periodId: p.id, contractId: c.id, partId: c.parts[0].id, boqLineKey: lineKey, basis: 'KHOI_LUONG', isSubcontract: false, unitPrice: P1, quantity: '1', amount } });
    return p.id;
  }

  async function report(user: TestUser, project: string, query = 'nam=2026'): Promise<Report> {
    return (await api(t.app, user).get(`/du-an/${project}/san-luong/thuc-hien?${query}`).expect(200)).body as Report;
  }

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-3 (sản lượng thực hiện)');
    jvProjectId = await createProject(t.prisma, 'Dự án liên danh giả lập M21-3');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-3');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }, { role: 'GIAM_DOC_DU_AN', projectId: jvProjectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    bgd = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }, { role: 'PHONG_HOP_DONG', projectId: jvProjectId }]);
    author = engineer.id;

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-3', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-3', ['THANH_VIEN_LIEN_DANH'], true);
    const partner = await createPartner(t.prisma, 'Công ty thành viên liên danh giả lập M21-3', ['THANH_VIEN_LIEN_DANH']);
    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu M1', sortOrder: 1 } })).id;

    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-SLTH'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '400000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await t.prisma.contract.update({ where: { id: contract.id }, data: { roundingMode: 'HALF_UP', roundingUnit: 1000n } });
    bt01 = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'BT-01', noiDung: 'Bê tông thân mố M300', donVi: 'm3', khoiLuong: '100', donGia: P1.toString(), hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2026-01-01');
    // Phụ lục giả lập hiệu lực 01/07/2026: đơn giá BT-01 đổi thành 2.600.777 đồng.
    const v2 = await t.prisma.contractVersion.create({ data: { projectId, contractId: contract.id, seq: 2, kind: 'PHU_LUC', number: 'PL-01', status: 'HIEU_LUC', effectiveDate: day('2026-07-01'), value: 400000000n } });
    for (const l of await t.prisma.boqLine.findMany({ where: { versionId: contract.versions[0].id } })) {
      const { id: _id, versionId: _v, createdAt: _c, ...rest } = l;
      await t.prisma.boqLine.create({ data: { ...rest, versionId: v2.id, unitPrice: l.lineKey === bt01 ? P2 : l.unitPrice } });
    }

    // Kế hoạch đã duyệt năm 2026: tháng 3 = 20.000.000, tháng 8 = 10.000.000 (phiên bản 0); phiên bản 1 tháng 3 = 40.000.000.
    const v0 = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2026, version: 0, status: 'DA_DUYET', effectiveDate: day('2026-01-01') } });
    await t.prisma.outputPlanLine.createMany({ data: [
      { projectId, planId: v0.id, month: 3, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '8', amount: 20_000_000n },
      { projectId, planId: v0.id, month: 8, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '4', amount: 10_000_000n },
    ] });
    const v1 = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2026, version: 1, status: 'DA_DUYET', effectiveDate: day('2026-02-01'), reason: 'Điều chỉnh giả lập' } });
    await t.prisma.outputPlanLine.createMany({ data: [
      { projectId, planId: v1.id, month: 3, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '16', amount: 40_000_000n },
      { projectId, planId: v1.id, month: 8, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '4', amount: 10_000_000n },
    ] });

    // Nhật ký: chỉ bản đã xác nhận được tính; bản bị đính chính chỉ tính bản đính chính.
    await diary(projectId, contract.id, '2026-03-10', 'DA_XAC_NHAN', [{ boq: bt01, q: '2.5' }, { boq: null, q: null }]);
    await diary(projectId, contract.id, '2026-03-11', 'NHAP', [{ boq: bt01, q: '10' }]);
    await diary(projectId, contract.id, '2026-03-12', 'CHO_XAC_NHAN', [{ boq: bt01, q: '10' }]);
    await diary(projectId, contract.id, '2026-03-13', 'TU_CHOI', [{ boq: bt01, q: '10' }]);
    const original = await diary(projectId, contract.id, '2026-03-14', 'DA_XAC_NHAN', [{ boq: bt01, q: '1' }]);
    await diary(projectId, contract.id, '2026-03-14', 'DA_XAC_NHAN', [{ boq: bt01, q: '3' }], original);
    await diary(projectId, contract.id, '2026-08-05', 'DA_XAC_NHAN', [{ boq: bt01, q: '1.5' }]);

    // Nghiệm thu: sự kiện còn hiệu lực tháng 4 và tháng 9; một sự kiện đã bị thay thế (không tính).
    await event(projectId, contract.id, '2026-04-15', [{ key: bt01, amount: 5_001_000n }]);
    await event(projectId, contract.id, '2026-04-20', [{ key: bt01, amount: 9_999_000n }], true);
    await event(projectId, contract.id, '2026-09-01', [{ key: bt01, amount: 3_000_000n }]);

    // Thanh toán: kỳ 1 đã chốt 31/05/2026 (17 giờ giờ Việt Nam), có phát sinh 500.000; kỳ 2 mới được chấp nhận (chưa chốt).
    closedPeriodId = await period(projectId, contract, 1, 'DA_CHOT', '2026-05-31T10:00:00.000Z', bt01, 4_000_000n, 500_000n);
    await period(projectId, contract, 2, 'DUOC_CHAP_NHAN', null, bt01, 7_000_000n);

    // Liên danh: 368 làm 60% (600 triệu / 1 tỷ), thành viên khác 40%.
    jvContract = await createContractViaApi(t.app, officer, jvProjectId, {
      chieu: 'NHAN_THAU', so: uniq('HDLD-SLTH'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1000000000',
      phan: [{ ma: 'P1', ten: 'Đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const jvLine = ((await api(t.app, officer).post(`/phien-ban/${jvContract.versions[0].id}/boq`, {
      phanId: jvContract.parts[0].id, maHieu: 'DD-01', noiDung: 'Đắp đất nền K95', donVi: 'm3', khoiLuong: '1000', donGia: '170333',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, jvContract.versions[0].id, '2026-01-01');
    await t.prisma.jvMember.createMany({ data: [
      { projectId: jvProjectId, contractId: jvContract.id, partnerId: self.id, role: 'DUNG_DAU', value: 600_000_000n, sortOrder: 1 },
      { projectId: jvProjectId, contractId: jvContract.id, partnerId: partner.id, role: 'THANH_VIEN', value: 400_000_000n, sortOrder: 2 },
    ] });
    await diary(jvProjectId, jvContract.id, '2026-06-03', 'DA_XAC_NHAN', [{ boq: jvLine, q: '33.3333' }]);
    await event(jvProjectId, jvContract.id, '2026-06-20', [{ key: jvLine, amount: 3_333_333n }]);
    await period(jvProjectId, jvContract, 1, 'DA_CHOT', '2026-06-25T03:00:00.000Z', jvLine, 7_777_777n);
    (jvContract as unknown as { jvLine: string }).jvLine = jvLine;
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('M21 số 3: theo nhật ký chỉ tính nhật ký đã xác nhận (bỏ nháp, chờ, từ chối, bản bị đính chính); đơn giá theo phiên bản hiệu lực tại ngày nhật ký', async () => {
    const r = await report(director, projectId);
    const march = lineAmount(qty('2.5'), P1, rule) + lineAmount(qty('3'), P1, rule);
    const august = lineAmount(qty('1.5'), P2, rule);
    expect(big(r.thang[2]!.nhatKy)).toBe(march);
    expect(big(r.thang[7]!.nhatKy)).toBe(august);
    // Dòng làm trước và sau phụ lục ra hai đơn giá khác nhau.
    expect(august).not.toBe(lineAmount(qty('1.5'), P1, rule));
    expect(big(r.tongNam.nhatKy)).toBe(march + august);
    expect(r.nhatKyChuaGanDongBoq).toBe(1);
    // So mặc định với phiên bản đã duyệt hiệu lực mới nhất (phiên bản 1); % theo nhật ký (cấu hình mặc định).
    expect(r.thuocDoTinhPhanTram).toBe('NHAT_KY');
    expect(r.hopDong[0]!.dangSoVoi!.phienBan).toBe(1);
    expect(big(r.thang[2]!.keHoach)).toBe(40_000_000n);
    expect(r.thang[2]!.tyLeHoanThanhPhanVan).toBe(completionBp(march, 40_000_000n));
    // Chọn phiên bản 0 để so với kế hoạch gốc.
    const r0 = await report(director, projectId, 'nam=2026&phienBan=0');
    expect(r0.hopDong[0]!.dangSoVoi!.nhan).toContain('Phiên bản 0 (kế hoạch gốc)');
    expect(big(r0.thang[2]!.keHoach)).toBe(20_000_000n);
    expect(big(r0.quy[0]!.keHoach)).toBe(20_000_000n);
    await api(t.app, director).get(`/du-an/${projectId}/san-luong/thuc-hien?nam=2026&phienBan=7`).expect(404);
    // Bảng hạng mục: dòng BOQ BT-01 thuộc hạng mục HM-1.
    const hm = r.bangHangMuc.dong.find((d) => d.hangMucId === wbs1Id)!;
    expect(big(hm.nhatKy)).toBe(march + august);
    expect(big(hm.keHoach)).toBe(50_000_000n);
    expect(hm.dongBoq.find((b) => b.dongBoqKey === bt01)).toBeTruthy();
    // Bấm ra bản ghi gốc: nhật ký tháng 3 (hai nhật ký đã tính, không có nháp, bản bị đính chính).
    const goc = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/thuc-hien/goc?thuocDo=NHAT_KY&tuNgay=2026-03-01&denNgay=2026-03-31`).expect(200)).body as { tong: string; banGhi: { loai: string; ngay: string }[] };
    expect(goc.banGhi.map((b) => b.ngay)).toEqual(['2026-03-10', '2026-03-14']);
    expect(goc.banGhi.every((b) => b.loai === 'NHAT_KY')).toBe(true);
    expect(big(goc.tong)).toBe(march);
  });

  it('M21 số 4: theo nghiệm thu bằng đúng bảng sự kiện M3 và ô "đã nghiệm thu phần 368" của TQ-1; theo thanh toán chỉ kỳ DA_CHOT, hủy chốt thì số giảm', async () => {
    const r = await report(bgd, projectId);
    expect(big(r.thang[3]!.nghiemThu)).toBe(5_001_000n);
    expect(big(r.thang[8]!.nghiemThu)).toBe(3_000_000n);
    const m3 = (await api(t.app, bgd).get(`/hop-dong/${contract.id}/nghiem-thu/su-kien`).expect(200)).body as { amount: string; conHieuLuc: boolean }[];
    const m3Total = m3.filter((e) => e.conHieuLuc).reduce((s, e) => s + big(e.amount), 0n);
    const tq = (await api(t.app, bgd).get('/tong-quan').expect(200)).body as { duAn: { duAnId: string; daNghiemThu368: string }[] };
    const tqRow = tq.duAn.find((d) => d.duAnId === projectId)!;
    expect(big(r.luyKeTuDauDuAn.nghiemThu)).toBe(m3Total);
    expect(big(r.luyKeTuDauDuAn.nghiemThu)).toBe(big(tqRow.daNghiemThu368));
    // Thanh toán: kỳ 1 chốt tháng 5, gồm phát sinh; kỳ 2 chưa chốt không tính.
    expect(big(r.thang[4]!.thanhToan)).toBe(4_500_000n);
    expect(big(r.tongNam.thanhToan)).toBe(4_500_000n);
    const goc = (await api(t.app, bgd).get(`/du-an/${projectId}/san-luong/thuc-hien/goc?thuocDo=THANH_TOAN_CHOT&tuNgay=2026-01-01&denNgay=2026-12-31`).expect(200)).body as { banGhi: { id: string; loai: string; giaTri: string }[] };
    expect(goc.banGhi).toEqual([expect.objectContaining({ id: closedPeriodId, loai: 'KY_THANH_TOAN', giaTri: '4500000' })]);
    // Hủy chốt kỳ 1 (kế toán trưởng, có lý do): số thanh toán tháng 5 giảm về 0.
    await api(t.app, chiefAccountant).post(`/thanh-toan/ky/${closedPeriodId}/huy-chot`, { lyDo: 'Hủy chốt giả lập để kiểm sản lượng' }).expect(201);
    const after = await report(bgd, projectId);
    expect(big(after.thang[4]!.thanhToan)).toBe(0n);
    // % theo thước đo được chọn.
    const byAcceptance = await report(bgd, projectId, 'nam=2026&thuocDo=NGHIEM_THU');
    expect(byAcceptance.thuocDoTinhPhanTram).toBe('NGHIEM_THU');
    expect(byAcceptance.tongNam.tyLeHoanThanhPhanVan).toBe(completionBp(8_001_000n, 50_000_000n));
  }, 120_000); // M21-11b: tổng quan của ban giám đốc duyệt mọi dự án của cả bộ kiểm thử — khi máy tải nặng có lúc quá 5 giây mặc định.

  it('M21 số 5: liên danh — cả ba thước đo chỉ lấy phần 368 bằng hàm chia có sẵn; hợp đồng không liên danh lấy toàn bộ', async () => {
    const members = (await t.prisma.jvMember.findMany({ where: { contractId: jvContract.id }, include: { partner: true }, orderBy: { sortOrder: 'asc' } })).map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal }));
    const own = (a: bigint) => ownShare(a, { direction: 'NHAN_THAU', partyBIsInternal: true, members }, null);
    const jvLine = (jvContract as unknown as { jvLine: string }).jvLine;
    const raw = lineAmount(qty('33.3333'), 170_333n, { mode: 'HALF_UP', unit: 1n });
    const r = await report(director, jvProjectId);
    expect(r.hopDong[0]!.coLienDanh).toBe(true);
    expect(big(r.thang[5]!.nhatKy)).toBe(own(raw));
    expect(big(r.thang[5]!.nghiemThu)).toBe(own(3_333_333n));
    expect(big(r.thang[5]!.thanhToan)).toBe(own(7_777_777n));
    expect(own(7_777_777n)).toBeLessThan(7_777_777n);
    expect(own(7_777_777n)).toBeGreaterThan(0n);
    expect(jvLine).toBeTruthy();
    // Không liên danh: lấy toàn bộ.
    const plain = await report(director, projectId);
    expect(plain.hopDong[0]!.coLienDanh).toBe(false);
    expect(big(plain.thang[3]!.nghiemThu)).toBe(5_001_000n);
  });

  it('M21 số 15 (phần sản lượng): người ngoài dự án không thấy; người không có SAN_LUONG_XEM nhận null ở API và Excel; xuất Excel ghi nhật ký truy cập', async () => {
    await api(t.app, outsider).get(`/du-an/${projectId}/san-luong/thuc-hien?nam=2026`).expect(404);
    await api(t.app, outsider).get(`/du-an/${projectId}/san-luong/thuc-hien/goc?thuocDo=NHAT_KY&tuNgay=2026-01-01&denNgay=2026-12-31`).expect(404);
    const hidden = await report(engineer, projectId);
    expect(hidden.duocXemGiaTri).toBe(false);
    expect(hidden.thang.every((m) => m.keHoach === null && m.nhatKy === null && m.nghiemThu === null && m.thanhToan === null)).toBe(true);
    expect(hidden.tongNam.nhatKy).toBeNull();
    expect(hidden.bangHangMuc.dong.every((d) => d.nhatKy === null && d.dongBoq.every((b) => b.nhatKy === null))).toBe(true);
    const goc = (await api(t.app, engineer).get(`/du-an/${projectId}/san-luong/thuc-hien/goc?thuocDo=NHAT_KY&tuNgay=2026-01-01&denNgay=2026-12-31`).expect(200)).body as { tong: unknown; banGhi: { giaTri: unknown }[] };
    expect(goc.tong).toBeNull();
    expect(goc.banGhi.length).toBeGreaterThan(0);
    expect(goc.banGhi.every((b) => b.giaTri === null)).toBe(true);
    // Chỉ huy trưởng có SAN_LUONG_XEM.
    expect((await report(chief, projectId)).duocXemGiaTri).toBe(true);

    const ExcelJS = (await import('exceljs')).default;
    const read = async (user: TestUser) => {
      const res = await api(t.app, user).get(`/du-an/${projectId}/san-luong/thuc-hien/xuat-excel?nam=2026`).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.body as ArrayBuffer);
      const values: unknown[] = [];
      wb.worksheets[0]!.eachRow((row) => row.eachCell((cell) => values.push(cell.value)));
      return values;
    };
    const full = await read(director);
    expect(full).toContain(40_000_000);
    const masked = await read(engineer);
    expect(masked).not.toContain(40_000_000);
    expect(masked.some((v) => typeof v === 'string' && v.includes('không được xem giá trị sản lượng'))).toBe(true);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: director.id, kind: 'XUAT_NHAY_CAM' } });
    expect(logs.some((l) => (l.path ?? '').includes('san-luong/thuc-hien/xuat-excel'))).toBe(true);
  });

  it('nhắc SAN_LUONG: từ ngày cấu hình (20) mà tháng theo nhật ký dưới 50% kế hoạch thì nhắc giám đốc dự án, chỉ huy trưởng; một khóa mỗi tháng mỗi dự án; không có số tiền', async () => {
    type Board = { muc: { loai: string; duAnId: string; moTa: string; khoa: string }[] };
    const board = async (user: TestUser, ngay: string) => ((await api(t.app, user).get(`/nhac-han?ngay=${ngay}&loai=SAN_LUONG`).expect(200)).body as Board).muc.filter((m) => m.duAnId === projectId);
    // Tháng 3: nhật ký ≈ 13,75 triệu / kế hoạch 40 triệu (≈ 34%) → nhắc từ ngày 20.
    expect(await board(director, '2026-03-19')).toEqual([]);
    const items = await board(director, '2026-03-25');
    expect(items).toHaveLength(1);
    expect(items[0]!.khoa).toBe(`SAN_LUONG:${projectId}:2026-03:MOC-0`);
    expect(items[0]!.moTa).toContain('03/2026');
    expect(items[0]!.moTa).not.toMatch(/\d{1,3}(\.\d{3}){2,}/);
    expect(await board(chief, '2026-03-28')).toHaveLength(1);
    // Kỹ thuật hiện trường, kế toán trưởng không nhận.
    expect(await board(engineer, '2026-03-25')).toEqual([]);
    expect(await board(chiefAccountant, '2026-03-25')).toEqual([]);
    // Tháng 8: nhật ký ≈ 3,9 triệu / 10 triệu (39%) → nhắc; tháng 6 không có kế hoạch → không nhắc.
    expect(await board(director, '2026-08-21')).toHaveLength(1);
    expect(await board(director, '2026-06-25')).toEqual([]);
  });
});
