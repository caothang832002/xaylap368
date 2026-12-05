// M25-2 (docs/58 mục B.4 số 2, 4, B.5; kiểm thử bắt buộc B.9 số 1, 2): báo cáo dựng sẵn "Sản lượng thi công tháng" (SAN_LUONG_THANG,
// dùng đúng hàm M21-3) và "Phát sinh so hợp đồng" (PHAT_SINH_SO_HOP_DONG, phụ lục M1 và thay đổi M11).
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findReport } from '../../app/server/src/reports/catalog/index.js';
import {
  buildContractChangeRows, CONTRACT_CHANGE_REPORT_CODE, increaseBp, type BoqInput, type ChangeInput, type VersionInput,
} from '../../app/server/src/reports/catalog/contract-change.report.js';
import { mergeMonthlyRows, MONTHLY_OUTPUT_REPORT_CODE, parseMonthlyOutputParams } from '../../app/server/src/reports/catalog/monthly-output.report.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const big = (v: unknown) => BigInt(v as string);
const Q = 10_000n;

describe('M25-2: hàm thuần và đăng ký báo cáo', () => {
  it('hai báo cáo đã đăng ký đúng nhóm, quyền, nhóm nhạy cảm', () => {
    const monthly = findReport(MONTHLY_OUTPUT_REPORT_CODE);
    expect(monthly).toMatchObject({ nhom: 'KHOI_LUONG_SAN_LUONG', quyenCan: ['DU_AN_XEM'], nhomNhayCam: 'DON_GIA' });
    expect(monthly!.cot.filter((c) => c.kieu === 'tien').every((c) => c.quyenXem === 'SAN_LUONG_XEM')).toBe(true);
    const change = findReport(CONTRACT_CHANGE_REPORT_CODE);
    expect(change).toMatchObject({ nhom: 'TIEN', quyenCan: ['DU_AN_XEM'], nhomNhayCam: 'DON_GIA' });
  });

  it('tham số tháng phải dạng YYYY-MM; thước đo chỉ nhận ba giá trị', () => {
    const projectId = crypto.randomUUID();
    expect(parseMonthlyOutputParams({ projectId, thang: '2026-03' })).toMatchObject({ year: 2026, month: 3, thuocDo: null });
    expect(() => parseMonthlyOutputParams({ projectId, thang: '2026-13' })).toThrow();
    expect(() => parseMonthlyOutputParams({ projectId, thang: '03/2026' })).toThrow();
    expect(() => parseMonthlyOutputParams({ projectId, thang: '2026-03', thuocDo: 'KHAC' })).toThrow();
  });

  it('B.9 số 1 (phần ghép): dòng hạng mục – dòng BOQ đặt cạnh nhau số tháng và số lũy kế năm, không tính lại', () => {
    const v = (keHoach: bigint, nhatKy: bigint) => ({ keHoach, nhatKy, nghiemThu: 0n, thanhToan: 0n });
    const month = { bangHangMuc: { thang: 3, tuNgay: '', denNgay: '', dong: [{ hangMucId: 'w1', ma: 'HM-1', ten: 'Mố', ...v(10n, 4n), tyLeHoanThanhPhanVan: null, dongBoq: [{ dongBoqKey: 'b1', ma: 'BT', noiDung: 'Bê tông', ...v(10n, 4n) }] }] } };
    const ytd = { bangHangMuc: { thang: 3, tuNgay: '', denNgay: '', dong: [
      { hangMucId: 'w1', ma: 'HM-1', ten: 'Mố', ...v(30n, 9n), tyLeHoanThanhPhanVan: null, dongBoq: [{ dongBoqKey: 'b1', ma: 'BT', noiDung: 'Bê tông', ...v(20n, 5n) }, { dongBoqKey: 'b2', ma: 'CT', noiDung: 'Cốt thép', ...v(10n, 4n) }] },
      { hangMucId: null, ma: null, ten: 'Chung toàn dự án', ...v(0n, 7n), tyLeHoanThanhPhanVan: null, dongBoq: [] },
    ] } };
    const rows = mergeMonthlyRows(month as never, ytd as never);
    expect(rows.map((r) => r.key)).toEqual(['HM:w1', 'BOQ:w1:b1', 'BOQ:w1:b2', 'HM:CHUNG']);
    expect(rows[1]).toMatchObject({ month: v(10n, 4n), ytd: v(20n, 5n) });
    expect(rows[2]).toMatchObject({ month: v(0n, 0n), ytd: v(10n, 4n) });
    expect(rows[3]).toMatchObject({ month: v(0n, 0n), ytd: v(0n, 7n), noiDung: 'Chung toàn dự án' });
  });

  it('phát sinh so hợp đồng: hiện hành = phiên bản hiệu lực, chờ chấp thuận ghi riêng, % tăng làm tròn một lần, dòng BOQ mới/bỏ', () => {
    expect(increaseBp(1_050n, 1_000n)).toBe(500);
    expect(increaseBp(1_000n, 3_000n)).toBe(-6667);
    expect(increaseBp(5n, 0n)).toBeNull();
    const ver = (id: string, seq: number, kind: 'GOC' | 'PHU_LUC', status: VersionInput['status'], eff: string | null, value: bigint, number: string | null = null): VersionInput => ({ id, seq, kind, number, status, effectiveDate: eff ? day(eff) : null, value, basedOnVersionId: null, note: null });
    const versions = [ver('v0', 0, 'GOC', 'HIEU_LUC', '2026-01-01', 1_000_000n), ver('v1', 1, 'PHU_LUC', 'HIEU_LUC', '2026-06-01', 1_200_000n, 'PL-01'), ver('v2', 2, 'PHU_LUC', 'HUY', '2026-07-01', 9_999_999n, 'PL-HUY'), ver('v3', 3, 'PHU_LUC', 'CHO_KY', null, 1_300_000n, 'PL-02')];
    const boq: BoqInput[] = [
      { versionId: 'v0', lineKey: 'a', code: 'A', description: 'Đào đất', unit: 'm3', quantity: 10n * Q, amount: 600_000n, sortOrder: 1 },
      { versionId: 'v0', lineKey: 'b', code: 'B', description: 'Đắp đất', unit: 'm3', quantity: 4n * Q, amount: 400_000n, sortOrder: 2 },
      { versionId: 'v1', lineKey: 'a', code: 'A', description: 'Đào đất', unit: 'm3', quantity: 15n * Q, amount: 900_000n, sortOrder: 1 },
      { versionId: 'v1', lineKey: 'c', code: 'C', description: 'Rọ đá', unit: 'rọ', quantity: 3n * Q, amount: 300_000n, sortOrder: 3 },
    ];
    const ch = (id: string, status: string, kind: ChangeInput['kind'], proposed: bigint, approved: bigint | null): ChangeInput => ({ id, number: id.toUpperCase(), kind, title: `Thay đổi ${id}`, status, eventDate: day('2026-05-01'), proposedAmount: proposed, approvedAmount: approved, contractVersionId: null });
    const changes = [ch('ps1', 'DA_VAO_PHU_LUC', 'PHAT_SINH', 250_000n, 200_000n), ch('ps2', 'DA_GUI', 'PHAT_SINH', 70_000n, null), ch('ps3', 'CHO_DUYET', 'DIEU_CHINH_GIA', 30_000n, null), ch('ps4', 'CHAP_THUAN_MOT_PHAN', 'PHAT_SINH', 90_000n, 80_000n), ch('ps5', 'NHAP', 'PHAT_SINH', 1n, null), ch('gh1', 'DA_GUI', 'GIA_HAN', 0n, null)];

    const before = buildContractChangeRows({ contract: { id: 'c', number: 'HD-1' }, versions, boq, changes, at: day('2026-05-31') });
    expect(before.effective?.id).toBe('v0');
    const after = buildContractChangeRows({ contract: { id: 'c', number: 'HD-1' }, versions, boq, changes, at: day('2026-06-30') });
    const row = (k: string) => after.rows.find((r) => r.key === k)!;
    expect(after.effective?.id).toBe('v1');
    expect(after.rows.some((r) => r.key === 'V:v2')).toBe(false); // phụ lục đã hủy không đưa vào
    expect(row('V:v1').o).toMatchObject({ giaTri: 1_200_000n, giaTriChenh: 200_000n });
    expect(row('V:v3').o).toMatchObject({ giaTri: 1_300_000n, giaTriChenh: 100_000n, trangThai: 'Chờ ký' });
    expect(row('HH:c').o).toMatchObject({ giaTri: 1_200_000n, giaTriChenh: 200_000n, tyLeTang: 2000 });
    // Chờ chấp thuận (đã gửi + chờ duyệt) và đã chấp thuận chưa vào phụ lục ghi riêng; nháp, gia hạn không có dòng.
    expect(row('CCT:c').o.giaTriDeNghi).toBe(100_000n);
    expect(row('CCT:c').nguon.giaTriDeNghi!.map((s) => s.id)).toEqual(['ps2', 'ps3']);
    expect(row('CTCPL:c').o.giaTriChapThuan).toBe(80_000n);
    expect(after.rows.some((r) => r.key === 'TD:ps5' || r.key === 'TD:gh1')).toBe(false);
    expect(row('TD:ps2').o.trangThai).toContain('chờ chấp thuận');
    // Dòng BOQ: tăng, bỏ, mới.
    expect(row('B:c:a').o).toMatchObject({ klBanDau: '10.0000', klHienHanh: '15.0000', klChenh: '5.0000', giaTri: 900_000n, giaTriChenh: 300_000n });
    expect(row('B:c:b').o).toMatchObject({ loaiDong: 'Dòng BOQ (đã bỏ)', klHienHanh: '0.0000', klChenh: '-4.0000', giaTriChenh: -400_000n });
    expect(row('B:c:c').o).toMatchObject({ loaiDong: 'Dòng BOQ (mới)', klBanDau: '0.0000', klChenh: '3.0000' });
  });
});

interface RunResult {
  cot: { ma: string }[];
  daCheCot: boolean;
  dong: { key: string; nhom: string | null; o: Record<string, unknown>; nguon: Record<string, { duongDanApi: string }> }[];
  tong: Record<string, unknown>;
}
interface SourceResult { tongGiaTri: string | null; tongSoBanGhi: number; banGhi: { id: string | null; loai: string; giaTri: string | null; duocMo: boolean; duongDan: string | null; soHieu: string }[] }

describe.skipIf(!hasDatabase)('M25-2: hai báo cáo qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let director: TestUser;
  let engineer: TestUser;
  let officer: TestUser;
  let outsider: TestUser;
  let contract: ContractFixture;
  let bt01: string;
  let wbs1Id: string;
  let amendmentId: string;
  const P1 = 2_500_000n;

  async function diary(date: string, q: string) {
    const d = await t.prisma.siteDiary.create({ data: { projectId, contractId: contract.id, date: day(date), shift: 'CA_NGAY', authorId: engineer.id, status: 'DA_XAC_NHAN', syncKey: uniq('NK') } });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId, diaryId: d.id, boqLineKey: bt01, quantity: q, wbsNodeId: wbs1Id, description: 'Công việc giả lập', sortOrder: 0 } });
    return d.id;
  }

  async function change(seq: number, status: string, proposed: bigint, approved: bigint | null, versionId: string | null = null) {
    return t.prisma.contractChange.create({
      data: { projectId, contractId: contract.id, seq, number: `PS-${String(seq).padStart(3, '0')}`, kind: 'PHAT_SINH', title: `Phát sinh giả lập ${seq}`, origin: 'CDT_YEU_CAU', eventDate: day('2026-02-10'), status: status as never, isSubcontract: false, proposedAmount: proposed, approvedAmount: approved, contractVersionId: versionId },
    });
  }

  const run = async (user: TestUser, code: string, qs: string, expected = 200) => (await api(t.app, user).get(`/bao-cao/${code}?${qs}`).expect(expected)).body as RunResult;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M25-2');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M25-2');
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    officer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M25-2', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M25-2', ['THANH_VIEN_LIEN_DANH'], true);
    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu M1', sortOrder: 1 } })).id;

    contract = await createContractViaApi(t.app, officer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-M25-2'), ngayKy: '2026-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '250000000',
      phan: [{ ma: 'P1', ten: 'Cầu', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    bt01 = ((await api(t.app, officer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'BT-01', noiDung: 'Bê tông thân mố M300', donVi: 'm3', khoiLuong: '100', donGia: P1.toString(), hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string }).lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2026-01-01');

    // Kế hoạch sản lượng đã duyệt 2026: tháng 2 = 5.000.000, tháng 3 = 20.000.000.
    const plan = await t.prisma.outputPlan.create({ data: { projectId, contractId: contract.id, year: 2026, version: 0, status: 'DA_DUYET', effectiveDate: day('2026-01-01') } });
    await t.prisma.outputPlanLine.createMany({ data: [
      { projectId, planId: plan.id, month: 2, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '2', amount: 5_000_000n },
      { projectId, planId: plan.id, month: 3, wbsNodeId: wbs1Id, boqLineKey: bt01, quantity: '8', amount: 20_000_000n },
    ] });
    await diary('2026-02-10', '1');
    await diary('2026-03-05', '2');
    await diary('2026-03-20', '0.5');
    await t.prisma.acceptanceEvent.create({ data: { projectId, contractId: contract.id, recordId: crypto.randomUUID(), acceptedDate: day('2026-03-25'), amount: 6_000_000n, lines: [{ lineKey: bt01, quantity: '2.4', unitPrice: null, amount: '6000000', missingFromVersion: false }] } });

    // Phụ lục hiệu lực 01/04/2026: khối lượng BT-01 tăng lên 120 m3, giá trị hợp đồng 300 triệu (phát sinh PS-001 đã vào phụ lục).
    const v1 = await t.prisma.contractVersion.create({ data: { projectId, contractId: contract.id, seq: 1, kind: 'PHU_LUC', number: 'PL-01', status: 'HIEU_LUC', effectiveDate: day('2026-04-01'), value: 300_000_000n, basedOnVersionId: contract.versions[0].id } });
    amendmentId = v1.id;
    for (const l of await t.prisma.boqLine.findMany({ where: { versionId: contract.versions[0].id } })) {
      const { id: _id, versionId: _v, createdAt: _c, ...rest } = l;
      await t.prisma.boqLine.create({ data: { ...rest, versionId: v1.id, quantity: '120', amount: 120n * P1 } });
    }
    await change(1, 'DA_VAO_PHU_LUC', 55_000_000n, 50_000_000n, v1.id);
    await change(2, 'DA_GUI', 12_000_000n, null);
    await change(3, 'CHO_DUYET', 3_000_000n, null);
    await change(4, 'NHAP', 999n, null);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('B.9 số 1: SAN_LUONG_THANG — tổng tháng và lũy kế năm bằng số của API sản lượng M21-3; dòng BOQ bằng bảng hạng mục M21-3', async () => {
    const r = await run(director, MONTHLY_OUTPUT_REPORT_CODE, `projectId=${projectId}&thang=2026-03`);
    const m21 = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/thuc-hien?nam=2026&thang=3`).expect(200)).body as {
      thang: { thang: number; keHoach: string; nhatKy: string; nghiemThu: string; thanhToan: string }[];
      bangHangMuc: { dong: { hangMucId: string | null; nhatKy: string; dongBoq: { dongBoqKey: string; nhatKy: string; keHoach: string }[] }[] };
    };
    const march = m21.thang.find((x) => x.thang === 3)!;
    expect(big(r.tong.nhatKyThang)).toBe(big(march.nhatKy));
    expect(big(r.tong.nhatKyThang)).toBe(25n * P1 / 10n); // 2,5 m3 × 2.500.000
    expect(big(r.tong.nghiemThuThang)).toBe(big(march.nghiemThu));
    expect(big(r.tong.keHoachThang)).toBe(20_000_000n);
    const ytd = m21.thang.filter((x) => x.thang <= 3).reduce((s, x) => s + big(x.nhatKy), 0n);
    expect(big(r.tong.nhatKyLuyKe)).toBe(ytd);
    expect(big(r.tong.keHoachLuyKe)).toBe(25_000_000n);

    const boqRow = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    const m21Boq = m21.bangHangMuc.dong.find((d) => d.hangMucId === wbs1Id)!.dongBoq.find((b) => b.dongBoqKey === bt01)!;
    expect(big(boqRow.o.nhatKyThang)).toBe(big(m21Boq.nhatKy));
    expect(big(boqRow.o.nhatKyLuyKe)).toBe(35n * P1 / 10n);
    expect(boqRow.o.tyLeThang).toBe(3125); // 6.250.000 / 20.000.000
    expect(boqRow.nhom).toContain('HM-1');
  });

  it('B.9 số 2: SAN_LUONG_THANG — liên kết nguồn của ô trả đúng các nhật ký cộng nên ô, mở được bản ghi', async () => {
    const r = await run(director, MONTHLY_OUTPUT_REPORT_CODE, `projectId=${projectId}&thang=2026-03`);
    const row = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    const src = (await api(t.app, director).get(row.nguon.nhatKyThang!.duongDanApi).expect(200)).body as SourceResult;
    expect(src.tongSoBanGhi).toBe(2);
    expect(big(src.tongGiaTri)).toBe(big(row.o.nhatKyThang));
    expect(src.banGhi.reduce((s, b) => s + big(b.giaTri), 0n)).toBe(big(row.o.nhatKyThang));
    expect(src.banGhi.every((b) => b.loai === 'NHAT_KY' && b.duocMo && b.duongDan?.startsWith('nhat-ky/'))).toBe(true);
    const ytd = (await api(t.app, director).get(row.nguon.nhatKyLuyKe!.duongDanApi).expect(200)).body as SourceResult;
    expect(ytd.tongSoBanGhi).toBe(3);
    const nt = (await api(t.app, director).get(row.nguon.nghiemThuThang!.duongDanApi).expect(200)).body as SourceResult;
    expect(nt.banGhi[0]).toMatchObject({ loai: 'BIEN_BAN_NGHIEM_THU', duocMo: true });
    expect(nt.banGhi[0]!.duongDan).toMatch(/^nghiem-thu\//);
  });

  it('che: người không có SAN_LUONG_XEM không có cột giá trị, không xem được nguồn; người ngoài dự án không chạy được', async () => {
    const r = await run(engineer, MONTHLY_OUTPUT_REPORT_CODE, `projectId=${projectId}&thang=2026-03`);
    expect(r.daCheCot).toBe(true);
    expect(r.cot.map((c) => c.ma)).not.toContain('nhatKyThang');
    const row = r.dong.find((d) => d.key === `BOQ:${wbs1Id}:${bt01}`)!;
    expect(row.o.nhatKyThang).toBeUndefined();
    expect(row.o.tyLeThang).toBe(3125);
    expect(r.tong).toEqual({});
    await api(t.app, engineer).get(`/bao-cao/${MONTHLY_OUTPUT_REPORT_CODE}/nguon?projectId=${projectId}&thang=2026-03&dongKey=HM:${wbs1Id}&cot=nhatKyThang`).expect(403);
    const res = await api(t.app, outsider).get(`/bao-cao/${MONTHLY_OUTPUT_REPORT_CODE}?projectId=${projectId}&thang=2026-03`);
    expect([403, 404]).toContain(res.status);
  });

  it('B.9 số 1: PHAT_SINH_SO_HOP_DONG — giá trị hiện hành bằng giá trị phiên bản hiệu lực M1 (trần thanh toán); trước phụ lục là giá trị gốc', async () => {
    const r = await run(director, CONTRACT_CHANGE_REPORT_CODE, `projectId=${projectId}&hopDongId=${contract.id}&denNgay=2026-06-30`);
    const tran = (await api(t.app, director).get(`/hop-dong/${contract.id}/tran?ngay=2026-06-30`).expect(200)).body as { tran: string };
    const hh = r.dong.find((d) => d.key === `HH:${contract.id}`)!;
    expect(big(hh.o.giaTri)).toBe(big(tran.tran));
    expect(big(hh.o.giaTri)).toBe(300_000_000n);
    expect(big(hh.o.giaTriChenh)).toBe(50_000_000n);
    expect(hh.o.tyLeTang).toBe(2000);
    expect(big(r.dong.find((d) => d.key === `V:${amendmentId}`)!.o.giaTriChenh)).toBe(50_000_000n);
    // Chờ chấp thuận: PS-002 (đã gửi) + PS-003 (chờ duyệt), không cộng vào hiện hành; nháp không có dòng.
    expect(big(r.dong.find((d) => d.key === `CCT:${contract.id}`)!.o.giaTriDeNghi)).toBe(15_000_000n);
    expect(r.dong.filter((d) => d.key.startsWith('TD:')).map((d) => d.o.ma)).toEqual(['PS-001', 'PS-002', 'PS-003']);
    const line = r.dong.find((d) => d.key === `B:${contract.id}:${bt01}`)!;
    expect(line.o).toMatchObject({ klBanDau: '100.0000', klHienHanh: '120.0000', klChenh: '20.0000' });
    expect(big(line.o.giaTriChenh)).toBe(20n * P1);

    const early = await run(director, CONTRACT_CHANGE_REPORT_CODE, `projectId=${projectId}&denNgay=2026-03-31`);
    expect(big(early.dong.find((d) => d.key === `HH:${contract.id}`)!.o.giaTri)).toBe(250_000_000n);
  });

  it('B.9 số 2: PHAT_SINH_SO_HOP_DONG — nguồn của ô chờ chấp thuận là đúng các thay đổi cộng nên ô; người ngoài dự án không chạy được', async () => {
    const r = await run(director, CONTRACT_CHANGE_REPORT_CODE, `projectId=${projectId}&hopDongId=${contract.id}&denNgay=2026-06-30`);
    const pending = r.dong.find((d) => d.key === `CCT:${contract.id}`)!;
    const src = (await api(t.app, director).get(pending.nguon.giaTriDeNghi!.duongDanApi).expect(200)).body as SourceResult;
    expect(src.banGhi.map((b) => b.soHieu)).toEqual(['PS-002', 'PS-003']);
    expect(src.banGhi.reduce((s, b) => s + big(b.giaTri), 0n)).toBe(big(pending.o.giaTriDeNghi));
    expect(src.banGhi.every((b) => b.duocMo && b.duongDan?.startsWith('thay-doi/'))).toBe(true);
    const hh = r.dong.find((d) => d.key === `HH:${contract.id}`)!;
    const hhSrc = (await api(t.app, director).get(hh.nguon.giaTri!.duongDanApi).expect(200)).body as SourceResult;
    expect(hhSrc.banGhi).toHaveLength(1);
    expect(hhSrc.banGhi[0]).toMatchObject({ id: amendmentId, loai: 'PHIEN_BAN_HOP_DONG', soHieu: 'PL-01' });
    const res = await api(t.app, outsider).get(`/bao-cao/${CONTRACT_CHANGE_REPORT_CODE}?projectId=${projectId}`);
    expect([403, 404]).toContain(res.status);
  });

  it('xuất Excel hai báo cáo có tiền chạy được (đường dẫn xuất đã khai nhạy cảm từ M25-1)', async () => {
    for (const [code, qs] of [[MONTHLY_OUTPUT_REPORT_CODE, `projectId=${projectId}&thang=2026-03`], [CONTRACT_CHANGE_REPORT_CODE, `projectId=${projectId}`]] as const) {
      const res = await api(t.app, director)
        .get(`/bao-cao/${code}/xuat-excel?${qs}`)
        .buffer(true)
        .parse((resStream, cb) => {
          const chunks: Buffer[] = [];
          resStream.on('data', (c: Buffer) => chunks.push(c));
          resStream.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toContain('spreadsheetml');
    }
    const logs = await t.prisma.accessLog.count({ where: { userId: director.id, kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', projectId } });
    expect(logs).toBeGreaterThanOrEqual(2);
  });
});
