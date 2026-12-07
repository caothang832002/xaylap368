// M32-9 (docs/67 mục 4.5 điểm 1, mục 11 điểm 8, 9; kiểm thử bắt buộc mục 7 số 13, 14, 15, 17): báo cáo "Tổng hợp sản xuất kinh doanh năm"
// (TONG_HOP_SXKD_NAM, nhóm MAU_CONG_TY). Dữ liệu trong tệp này đều là giả lập.
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import {
  ANNUAL_BUSINESS_REPORT_CODE, GROUP_CONSTRUCTION, GROUP_OTHER, groupOf, outputSplit, parseAnnualParams, percentText, retentionText, splitByYear, summaryValues, totalsOf, withVat,
} from '../../app/server/src/reports/catalog/annual-business-calc.js';
import { writeLayoutXlsx } from '../../app/server/src/reports/report-layout-excel.js';
import { parseLayout, sanitizeLayout } from '../../app/server/src/reports/report-layout.js';
import type { ReportRunOutput } from '../../app/server/src/reports/report-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const M = 1_000_000n;
const RULE = { mode: 'HALF_UP' as const, unit: 1n };

describe('M32-9: hàm thuần và đăng ký báo cáo TONG_HOP_SXKD_NAM', () => {
  it('đã đăng ký nhóm MAU_CONG_TY; cột sản lượng che theo SAN_LUONG_XEM, cột doanh thu – tạm ứng theo DONG_TIEN_XEM; không có cột khấu trừ khác (mục 11 điểm 9)', () => {
    const report = findReport(ANNUAL_BUSINESS_REPORT_CODE)!;
    expect(report).toMatchObject({ nhom: 'MAU_CONG_TY', quyenCan: ['DU_AN_XEM'], nhomNhayCam: 'DON_GIA' });
    const perm = (ma: string) => report.cot.find((c) => c.ma === ma)?.quyenXem;
    for (const c of ['giaTriHopDong', 'slDenHetNamTruoc', 'slTrongNam', 'slTichLuy', 'conLaiChuaThiCong']) expect(perm(c)).toBe('SAN_LUONG_XEM');
    for (const c of ['dtDenHetNamTruoc', 'dtTrongNam', 'dtTichLuy', 'tuDauKy', 'tuTrongNam', 'huTrongNam', 'tuConLai', 'doDang', 'noPhieuGia']) expect(perm(c)).toBe('DONG_TIEN_XEM');
    expect(report.cot.some((c) => /khauTru/i.test(c.ma))).toBe(false);
    expect(report.cot.find((c) => c.ma === 'tyLeGiuLai')).toMatchObject({ kieu: 'chu', coNguon: true });
  });

  it('tham số: năm bắt buộc 4 chữ số; đến ngày mặc định hôm nay kẹp trong năm, không quá 31/12, không trước 01/01', () => {
    expect(parseAnnualParams({ nam: '2026' }, '2026-11-15')).toMatchObject({ year: 2026, toIso: '2026-11-15', projectId: null });
    expect(parseAnnualParams({ nam: '2025' }, '2026-11-15').toIso).toBe('2025-12-31');
    expect(parseAnnualParams({ nam: '2027' }, '2026-11-15').toIso).toBe('2027-01-01');
    expect(parseAnnualParams({ nam: 2026, denNgay: '2026-06-30', khuVuc: 'KV-BAC' }, '2026-11-15')).toMatchObject({ toIso: '2026-06-30', khuVuc: 'KV-BAC' });
    expect(() => parseAnnualParams({}, '2026-11-15')).toThrow();
    expect(() => parseAnnualParams({ nam: '26' }, '2026-11-15')).toThrow();
    expect(() => parseAnnualParams({ nam: '2026', denNgay: '2027-01-01' }, '2026-11-15')).toThrow(/31\/12\/2026/);
    expect(() => parseAnnualParams({ nam: '2026', denNgay: '2025-12-31' }, '2026-11-15')).toThrow();
    expect(() => parseAnnualParams({ nam: '2026', denNgay: '2026-02-30' }, '2026-11-15')).toThrow();
    expect(() => parseAnnualParams({ nam: '2026', projectId: 'abc' }, '2026-11-15')).toThrow();
  });

  it('sản lượng sau thuế: cộng theo tháng, thuế làm tròn một lần trên ô tháng, lấy phần 368 từng ô, xếp năm theo ngày Việt Nam', () => {
    expect(withVat(100n, 1000, RULE)).toBe(110n);
    expect(withVat(15n, 1000, RULE)).toBe(17n); // 1,5 → 2 (nửa lên), một lần
    expect(withVat(15n, null, RULE)).toBe(15n);
    const f = (date: string, amount: bigint, measure: 'NHAT_KY' | 'NGHIEM_THU' = 'NHAT_KY') => ({ measure, contractId: 'c', date, sourceId: date, wbsNodeId: null, boqLineKey: null, amount, quantity: null });
    const facts = [f('2025-12-31', 5n), f('2025-12-01', 10n), f('2026-01-01', 7n), f('2026-01-20', 8n), f('2026-02-01', 100n, 'NGHIEM_THU'), f('2026-03-02', 999n)];
    const gross = (a: bigint) => withVat(a, 1000, RULE);
    // Tháng 12/2025: 15 → 17; tháng 01/2026: 15 → 17; tháng 03 sau đến ngày → bỏ; nghiệm thu khác thước đo → bỏ.
    expect(outputSplit(facts, 'NHAT_KY', '2026-01-01', '2026-02-28', gross, (a) => a)).toEqual({ before: 17n, inYear: 17n });
    expect(outputSplit(facts, 'NHAT_KY', '2026-01-01', '2026-02-28', gross, (a) => a / 2n)).toEqual({ before: 8n, inYear: 8n });
    expect(splitByYear([{ date: '2025-12-31', amount: 10n }, { date: '2026-01-01', amount: 20n }, { date: '2026-12-01', amount: 30n }], '2026-01-01', '2026-11-30', (a) => a)).toEqual({ before: 10n, inYear: 20n });
  });

  it('cột dẫn xuất đúng định nghĩa: còn lại, dở dang (âm vẫn hiện), nợ trên phiếu giá, tạm ứng còn lại; BHQT một mức / nhiều mức; nhóm theo giai đoạn; tổng cộng đúng các ô', () => {
    const v = summaryValues({ contractValue: 1_000n, output: { before: 100n, inYear: 50n }, revenue: { before: 120n, inYear: 60n }, advanceIn: { before: 70n, inYear: 20n }, advanceOut: { before: 10n, inYear: 15n }, collected: 80n });
    expect(v).toMatchObject({ slTichLuy: 150n, dtTichLuy: 180n, conLaiChuaThiCong: 850n, doDang: -30n, noPhieuGia: 100n, tuDauKy: 60n, tuConLai: 65n });
    expect(summaryValues({ contractValue: null, output: { before: 0n, inYear: 0n }, revenue: { before: 0n, inYear: 0n }, advanceIn: { before: 0n, inYear: 0n }, advanceOut: { before: 0n, inYear: 0n }, collected: 0n }).conLaiChuaThiCong).toBeNull();
    expect(percentText(500)).toBe('5%');
    expect(percentText(250)).toBe('2,5%');
    expect(percentText(1234)).toBe('12,34%');
    expect(retentionText([500, 500])).toBe('5%');
    expect(retentionText([500, null, 300])).toBe('Nhiều mức (5%, 0%, 3%)');
    expect(retentionText([])).toBe('');
    expect(groupOf('THI_CONG', 'THI_CONG')).toBe(GROUP_CONSTRUCTION);
    expect(groupOf(null, 'THI_CONG')).toBe(GROUP_OTHER);
    expect(totalsOf([{ o: { a: 5n, b: null } }, { o: { a: 7n, b: 3n } }], ['a', 'b'])).toEqual({ a: 12n, b: 3n });
  });

  it('bố cục mẫu 368 của báo cáo này không có mã cột lạ (nạp mẫu không bị loại cột)', () => {
    const template = JSON.parse(readFileSync(new URL('../../app/server/config-templates/mau-368.json', import.meta.url), 'utf8')) as { baoCao: { boCuc: Record<string, unknown> } };
    const layout = parseLayout(template.baoCao.boCuc[ANNUAL_BUSINESS_REPORT_CODE])!;
    expect(layout).not.toBeNull();
    const codes = findReport(ANNUAL_BUSINESS_REPORT_CODE)!.cot.map((c) => c.ma);
    expect(sanitizeLayout(layout, codes)).toEqual(layout);
    expect(layout.nhanCot.tyLeGiuLai).toBe('BHQT');
    expect(layout.nhomDong.map((g) => g.dieuKien)).toEqual([[GROUP_CONSTRUCTION], [GROUP_OTHER]]);
  });
});

interface RunBody {
  cot: { ma: string }[];
  daCheCot: boolean;
  dong: { key: string; nhom: string | null; o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[];
  tong: Record<string, unknown>;
  ghiChu: string[];
  boCuc?: { nhom: { nhan: string | null }[] };
  chayLuc: string;
}

describe.skipIf(!hasDatabase)('M32-9: TONG_HOP_SXKD_NAM qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let director: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let contractA: ContractFixture;
  let regionCode: string;
  const Q = 'nam=2026&denNgay=2026-11-30';

  const run = async (user: TestUser, qs: string, expected = 200) => (await api(t.app, user).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}?${qs}`).expect(expected)).body as RunBody;
  const big = (v: unknown) => (v === null || v === undefined ? null : BigInt(v as string));

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Công trình giả lập M32-9 A');
    projectB = await createProject(t.prisma, 'Công trình giả lập M32-9 B');
    regionCode = uniq('KV-M329');
    const region = await t.prisma.orgUnit.create({ data: { code: regionCode, name: 'Khu vực giả lập M32-9', type: 'KHU_VUC', validFrom: day('2020-01-01') } });
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M32-9', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M32-9', ['THANH_VIEN_LIEN_DANH'], true);
    await t.prisma.project.update({ where: { id: projectA }, data: { phaseCode: 'THI_CONG', regionUnitId: region.id, investorId: investor.id } });

    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }, { role: 'GIAM_DOC_DU_AN', projectId: projectB }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectB }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    const officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: projectA }, { role: 'PHONG_HOP_DONG', projectId: projectB }]);

    // Hợp đồng A: 1.100 triệu (sau thuế), thuế GTGT 10%, đơn giá 1 triệu/m3 (trước thuế).
    contractA = await createContractViaApi(t.app, officer, projectA, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M329-A'), ngayKy: '2025-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '1100000000', thueGtgtPhanVan: 1000,
      phan: [{ ma: 'P1', ten: 'Nền đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const line = ((await api(t.app, officer).post(`/phien-ban/${contractA.versions[0].id}/boq`, {
      phanId: contractA.parts[0].id, maHieu: 'DD-01', noiDung: 'Đắp nền K95', donVi: 'm3', khoiLuong: '1000', donGia: '1000000',
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contractA.versions[0].id, '2025-01-01');
    for (const [date, qty] of [['2025-11-10', '100'], ['2026-03-05', '50'], ['2026-12-20', '10']] as const) {
      const d = await t.prisma.siteDiary.create({ data: { projectId: projectA, contractId: contractA.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
      await t.prisma.siteDiaryWorkLine.create({ data: { projectId: projectA, diaryId: d.id, boqLineKey: line, quantity: qty, description: 'Công việc giả lập', sortOrder: 0 } });
    }
    // Kỳ thanh toán: 1 (cuối kỳ 31/12/2025, được chấp nhận) 80 tr + thuế; 2 (30/06/2026, đã chốt) 40 tr + thuế; 3 nháp → không tính.
    const period = (periodNo: number, toDate: string, status: 'DUOC_CHAP_NHAN' | 'DA_CHOT' | 'NHAP', amount: bigint) =>
      t.prisma.paymentPeriod.create({ data: { projectId: projectA, contractId: contractA.id, periodNo, fromDate: day(`${toDate.slice(0, 7)}-01`), toDate: day(toDate), status, variationAmount: amount, applyVat: true, ...(status === 'DA_CHOT' ? { lockedAt: day(toDate) } : {}) } });
    const p1 = await period(1, '2025-12-31', 'DUOC_CHAP_NHAN', 80n * M);
    const p2 = await period(2, '2026-06-30', 'DA_CHOT', 40n * M);
    await period(3, '2026-10-31', 'NHAP', 99n * M);
    // Tạm ứng: cấp 60 tr (2025), 20 tr (2026), 5 tr chờ duyệt; hoàn 10 tr (2025), 15 tr (2026), 7 tr sau đến ngày.
    const adv = await t.prisma.advance.create({ data: { projectId: projectA, contractId: contractA.id, agreedAmount: 100n * M, recoveryMethod: 'NHAP_TAY' } });
    for (const [date, amount, status] of [['2025-06-01', 60n * M, 'DA_DUYET'], ['2026-02-01', 20n * M, 'DA_DUYET'], ['2026-03-01', 5n * M, 'CHO_DUYET']] as const) {
      await t.prisma.advanceDisbursement.create({ data: { projectId: projectA, advanceId: adv.id, date: day(date), amount, document: uniq('UNC'), status, createdById: officer.id } });
    }
    for (const [date, amount] of [['2025-12-31', 10n * M], ['2026-06-30', 15n * M], ['2026-12-15', 7n * M]] as const) {
      await t.prisma.advanceRecovery.create({ data: { projectId: projectA, advanceId: adv.id, date: day(date), amount } });
    }
    // Thu tiền: 50 tr vào kỳ 1, 30 tr vào kỳ 2, một phiếu thu đã hủy 10 tr vào kỳ 2 (không tính).
    for (const [date, amount, periodId, cancelled] of [['2026-01-15', 50n * M, p1.id, false], ['2026-07-10', 30n * M, p2.id, false], ['2026-07-11', 10n * M, p2.id, true]] as const) {
      const cash = await t.prisma.cashEntry.create({ data: { projectId: projectA, contractId: contractA.id, direction: 'THU', date: day(date), amount, partnerId: investor.id, documentRef: uniq('PT'), ...(cancelled ? { cancelledAt: new Date(), cancelReason: 'Giả lập hủy' } : {}) } });
      await t.prisma.cashAllocation.create({ data: { projectId: projectA, contractId: contractA.id, cashEntryId: cash.id, paymentPeriodId: periodId, amount } });
    }
    await t.prisma.retention.create({ data: { projectId: projectA, contractId: contractA.id, rateBp: 500, releaseType: 'KHI_HET_BAO_HANH', releaseConditionText: 'Hết thời hạn bảo hành (giả lập)' } });

    // Công trình B: hợp đồng 500 tr chưa khai thuế suất, giữ lại 3%, chưa có số liệu.
    const contractB = await createContractViaApi(t.app, officer, projectB, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M329-B'), ngayKy: '2026-02-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '500000000',
      phan: [{ ma: 'P1', ten: 'Cống', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    await activateVersion(t.prisma, contractB.versions[0].id, '2026-02-01');
    await t.prisma.retention.create({ data: { projectId: projectB, contractId: contractB.id, rateBp: 300, releaseType: 'KHI_HET_BAO_HANH', releaseConditionText: 'Hết thời hạn bảo hành (giả lập)' } });
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  it('kiểm thử 13: số của từng cột đúng nguồn (sản lượng sau thuế theo nhật ký đã xác nhận, doanh thu kỳ được chấp nhận, tạm ứng không cộng hai lần, nợ trên phiếu giá); nhóm theo giai đoạn', async () => {
    const body = await run(director, Q);
    expect(body.dong.map((r) => r.key)).toEqual([`DA:${projectA}`, `DA:${projectB}`]);
    const a = body.dong[0]!;
    expect(a.nhom).toBe(GROUP_CONSTRUCTION);
    expect(body.dong[1]!.nhom).toBe(GROUP_OTHER);
    const o = Object.fromEntries(Object.entries(a.o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+$/.test(v) && !['maCongTrinh'].includes(k) ? BigInt(v) : v]));
    expect(o).toMatchObject({
      chuDauTu: 'Ban QLDA giả lập M32-9', ngayBatDau: '2025-01-01', tyLeGiuLai: '5%', ghiChu: '',
      giaTriHopDong: 1_100n * M,
      slDenHetNamTruoc: 110n * M, slTrongNam: 55n * M, slTichLuy: 165n * M, // 100 m3 và 50 m3 × 1 tr, cộng 10% thuế; nhật ký 20/12 sau đến ngày
      dtDenHetNamTruoc: 88n * M, dtTrongNam: 44n * M, dtTichLuy: 132n * M, // kỳ nháp không tính
      tuDauKy: 50n * M, tuTrongNam: 20n * M, huTrongNam: 15n * M, tuConLai: 55n * M, // lần cấp chờ duyệt, hoàn ứng sau đến ngày không tính
      conLaiChuaThiCong: 935n * M, doDang: 33n * M, noPhieuGia: 52n * M, // phiếu thu đã hủy không trừ nợ
    });
    expect(body.dong[1]!.o).toMatchObject({ tyLeGiuLai: '3%', giaTriHopDong: (500n * M).toString(), slTichLuy: '0' });
    expect(big(body.tong.giaTriHopDong)).toBe(1_600n * M);
    expect(big(body.tong.dtTichLuy)).toBe(132n * M);
    expect(body.ghiChu.join(' ')).toContain('chưa khai thuế suất');
    expect(body.boCuc?.nhom.map((g) => g.nhan)).toEqual([GROUP_CONSTRUCTION, GROUP_OTHER]);

    // Đến hết năm 2025: mọi số "trong năm" dời sang năm báo cáo 2025.
    const y2025 = await run(director, 'nam=2025');
    const a25 = y2025.dong.find((r) => r.key === `DA:${projectA}`)!;
    expect(a25.o).toMatchObject({ slDenHetNamTruoc: '0', slTrongNam: (110n * M).toString(), dtTrongNam: (88n * M).toString(), tuDauKy: '0', tuTrongNam: (60n * M).toString(), huTrongNam: (10n * M).toString() });
  });

  it('liên kết nguồn: kỳ thanh toán, nhật ký, lần cấp – hoàn ứng, hợp đồng; tổng nguồn bằng ô', async () => {
    const body = await run(director, Q);
    const a = body.dong[0]!;
    const src = async (cot: string) => (await api(t.app, director).get(a.nguon[cot]!.duongDanApi).expect(200)).body as { tongGiaTri: string | null; banGhi: { loai: string; giaTri: string | null; duongDan: string | null }[] };
    const dt = await src('dtTichLuy');
    expect(dt.banGhi.map((b) => b.loai)).toEqual(['KY_THANH_TOAN', 'KY_THANH_TOAN']);
    expect(big(dt.tongGiaTri)).toBe(132n * M);
    const sl = await src('slTrongNam');
    expect(sl.banGhi).toHaveLength(1);
    expect(big(sl.tongGiaTri)).toBe(55n * M);
    expect(big((await src('tuDauKy')).tongGiaTri)).toBe(50n * M);
    expect(big((await src('noPhieuGia')).tongGiaTri)).toBe(52n * M);
    const hd = await src('tyLeGiuLai');
    expect(hd.banGhi[0]).toMatchObject({ loai: 'HOP_DONG', duongDan: `hop-dong/${contractA.id}` });
    await api(t.app, director).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}/nguon?${Q}&dongKey=DA:${projectA}&cot=tuConLai`).expect(400);
  });

  it('kiểm thử 15: người không có DONG_TIEN_XEM không có cột doanh thu – tạm ứng – dở dang – nợ, không xem được nguồn; lọc khu vực theo mã đơn vị; người ngoài dự án không thấy dự án', async () => {
    const body = await run(chief, Q);
    const cols = body.cot.map((c) => c.ma);
    expect(cols).toContain('slTichLuy');
    for (const c of ['dtTichLuy', 'tuConLai', 'doDang', 'noPhieuGia']) expect(cols).not.toContain(c);
    expect(body.daCheCot).toBe(true);
    expect(body.dong.map((r) => r.key)).toEqual([`DA:${projectA}`]);
    expect(body.dong[0]!.o.dtTichLuy).toBeUndefined();
    await api(t.app, chief).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}/nguon?${Q}&dongKey=DA:${projectA}&cot=dtTichLuy`).expect(403);

    const region = await run(director, `${Q}&khuVuc=${regionCode}`);
    expect(region.dong.map((r) => r.key)).toEqual([`DA:${projectA}`]);
    await run(director, `${Q}&khuVuc=${uniq('KHONG-CO')}`, 400);
    const single = await run(director, `${Q}&projectId=${projectB}`);
    expect(single.dong.map((r) => r.key)).toEqual([`DA:${projectB}`]);
    expect((await run(outsider, Q)).dong.some((r) => r.key === `DA:${projectA}`)).toBe(false);
  });

  it('kiểm thử 14: Excel theo bố cục mẫu 368 đọc lại không ô lỗi, tiền là ô số, SUM đúng dải nhóm, result bằng tổng máy chủ; xuất có nhật ký truy cập', async () => {
    const body = await run(director, Q);
    const result = { ...body, chayLuc: new Date(body.chayLuc) } as unknown as ReportRunOutput;
    const template = JSON.parse(readFileSync(new URL('../../app/server/config-templates/mau-368.json', import.meta.url), 'utf8')) as { baoCao: { boCuc: Record<string, unknown> } };
    const buffer = await writeLayoutXlsx(result, parseLayout(template.baoCao.boCuc[ANNUAL_BUSINESS_REPORT_CODE]));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0]!;
    const cells: ExcelJS.Cell[] = [];
    sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell)));
    expect(cells.some((c) => typeof c.value === 'object' && c.value !== null && 'error' in c.value)).toBe(false);
    const texts = cells.map((c) => String(typeof c.value === 'object' && c.value && 'formula' in c.value ? '' : (c.value ?? '')));
    expect(texts).toContain('BHQT');
    expect(texts.some((x) => x.includes('Cộng Các công trình đang thi công'))).toBe(true);
    const formulas = cells.filter((c) => typeof c.value === 'object' && c.value !== null && 'formula' in c.value).map((c) => c.value as ExcelJS.CellFormulaValue);
    expect(formulas.length).toBeGreaterThan(0);
    expect(formulas.every((f) => /^(SUM\([A-Z]+\d+:[A-Z]+\d+\)|[A-Z]+\d+(\+[A-Z]+\d+)*)$/.test(f.formula))).toBe(true);
    // Ô tiền của dòng chi tiết là số; tổng cộng giá trị hợp đồng = 1.600 triệu (result của công thức).
    expect(cells.some((c) => c.value === 1_100_000_000)).toBe(true);
    expect(formulas.some((f) => f.result === 1_600_000_000)).toBe(true);

    const before = await t.prisma.accessLog.count({ where: { userId: director.id } });
    const res = await api(t.app, director).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}/xuat-excel-bo-cuc?${Q}`).buffer(true).parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(res.status, Buffer.from(res.body as Buffer).toString()).toBe(200);
    expect(await t.prisma.accessLog.count({ where: { userId: director.id } })).toBeGreaterThan(before);
  });

  it('kiểm thử 17: tài khoản ngoài không gọi được báo cáo', async () => {
    const ext = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: ext.id }, data: { external: true } });
    await api(t.app, ext).get(`/bao-cao/${ANNUAL_BUSINESS_REPORT_CODE}?${Q}`).expect(403);
  });
});
