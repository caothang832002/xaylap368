// M21-2 (docs/54 mục 3.2, 4.1; kiểm thử bắt buộc M21 số 1, 2): kế hoạch sản lượng dự án — khởi tạo từ tiến độ M12 chia theo ngày làm
// việc (phần lẻ vào tháng cuối), giá trị = khối lượng × đơn giá phiên bản hiệu lực ĐẦU THÁNG làm tròn theo hợp đồng, phiên bản và duyệt
// (M14 loại KE_HOACH_SAN_LUONG, người lập không tự duyệt), phiên bản sau bắt buộc lý do, tổng hợp đúng phiên bản được chọn, cảnh báo vượt
// khối lượng hợp đồng (vẫn lưu), nhập Excel, che giá trị, mục tiêu sản lượng công ty.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { writeTableXlsx } from '../../app/server/src/boq/excel.js';
import { formatQuantity, lineAmount, parseQuantity } from '../../app/server/src/money/money.js';
import {
  monthsOutsideTerm, overContractQuantityWarnings, planLineAmount, rollUp, splitScheduleIntoMonths,
} from '../../app/server/src/output/output-plan-calc.js';
import { splitQuantityByMonths } from '../../app/server/src/schedule/period-plan-calc.js';
import { calendarOf, DEFAULT_SCHEDULE_CONFIG } from '../../app/server/src/schedule/schedule-calc.js';
import { DEFAULT_TIERS, DOC_TYPES } from '../../app/server/src/approvals/approval-doc-types.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { activateVersion, createContractViaApi, createPartner, type ContractFixture } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const qty = (text: string) => parseQuantity(text)!;

describe('M21-2: hàm thuần kế hoạch sản lượng', () => {
  it('M21 số 1 (phần tính): chia khối lượng công việc theo ngày làm việc từng tháng, phần lẻ tháng cuối, tổng các năm bằng đúng khối lượng', () => {
    const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG, ['2027-11-04']);
    const item = { taskId: 't1', plannedStart: day('2027-10-20'), plannedEnd: day('2028-02-10'), wbsNodeId: null, boqLineKey: 'k1', quantity: qty('100') };
    const y2027 = splitScheduleIntoMonths(cal, [item], 2027);
    const y2028 = splitScheduleIntoMonths(cal, [item], 2028);
    expect(y2027.map((s) => s.month)).toEqual([10, 11, 12]);
    expect(y2028.map((s) => s.month)).toEqual([1, 2]);
    const all = [...y2027, ...y2028];
    expect(all.reduce((s, x) => s + x.quantity, 0n)).toBe(qty('100'));
    // Đúng hàm dùng chung với M12-13
    const shared = splitQuantityByMonths(cal, { plannedStart: item.plannedStart, plannedEnd: item.plannedEnd, plannedQuantity: item.quantity });
    expect(all.map((s) => s.quantity)).toEqual(shared.map((s) => s.quantity));
    // Các tháng trước làm tròn xuống 0,0001; tháng cuối nhận phần lẻ
    const totalWorkdays = shared.reduce((s, x) => s + x.workdays, 0);
    for (const s of shared.slice(0, -1)) expect(s.quantity).toBe((qty('100') * BigInt(s.workdays)) / BigInt(totalWorkdays));
  });

  it('M21 số 1 (phần tính): giá trị dòng = khối lượng × đơn giá, làm tròn một lần theo quy tắc của hợp đồng', () => {
    // 33,3333 × 180.333 = 6.011.093,9889 → đến 1.000 đồng: nửa lên 6.011.000, cắt 6.011.000, lên 6.012.000
    expect(planLineAmount(qty('33.3333'), 180_333n, { mode: 'HALF_UP', unit: 1000n })).toBe(6_011_000n);
    expect(planLineAmount(qty('33.3333'), 180_333n, { mode: 'DOWN', unit: 1000n })).toBe(6_011_000n);
    expect(planLineAmount(qty('33.3333'), 180_333n, { mode: 'UP', unit: 1000n })).toBe(6_012_000n);
    expect(planLineAmount(qty('33.3333'), 180_333n, { mode: 'HALF_UP', unit: 1n })).toBe(6_011_094n);
    expect(planLineAmount(qty('2'), 2_500_000n, { mode: 'HALF_UP', unit: 1n })).toBe(5_000_000n);
  });

  it('M21 số 2 (phần tính): cảnh báo vượt khối lượng hợp đồng cộng đã thực hiện các năm trước và kế hoạch các năm sau; tháng ngoài thời hạn; cộng tháng → quý → năm', () => {
    const contractQuantity = new Map([['k1', { quantity: qty('100'), label: 'BT-01 Bê tông' }]]);
    expect(overContractQuantityWarnings({ plannedThisYear: new Map([['k1', qty('60')]]), plannedOtherYears: new Map([['k1', qty('20')]]), doneBeforeYear: new Map([['k1', qty('20')]]), contractQuantity })).toEqual([]);
    const w = overContractQuantityWarnings({ plannedThisYear: new Map([['k1', qty('60')]]), plannedOtherYears: new Map([['k1', qty('20')]]), doneBeforeYear: new Map([['k1', qty('20.0001')]]), contractQuantity });
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('vượt khối lượng hợp đồng hiện hành 100.0000');
    expect(monthsOutsideTerm(2027, [1, 5, 12], day('2027-02-15'), day('2027-11-30'))).toEqual([1, 12]);
    expect(monthsOutsideTerm(2027, [1, 12], null, null)).toEqual([]);
    const r = rollUp(new Map([[1, 10n], [3, 5n], [4, 7n], [12, 1n]]));
    expect(r.quy.map((q) => q.giaTri)).toEqual([15n, 7n, 0n, 1n]);
    expect(r.nam).toBe(23n);
  });

  it('M14: có loại chứng từ KE_HOACH_SAN_LUONG, bảng mặc định một cấp gồm giám đốc dự án và ban giám đốc', () => {
    expect(DOC_TYPES).toContain('KE_HOACH_SAN_LUONG');
    const roles = DEFAULT_TIERS.KE_HOACH_SAN_LUONG[0]!.cap[0]!.vaiTro;
    expect(roles).toEqual(expect.arrayContaining(['GIAM_DOC_DU_AN', 'BAN_GIAM_DOC']));
    expect(roles).not.toContain('CHI_HUY_TRUONG');
  });
});

interface PlanView {
  id: string;
  nam: number;
  phienBan: number;
  trangThai: string;
  duocXemGiaTri: boolean;
  dong: { thang: number; dongBoqKey: string | null; hangMucId: string | null; khoiLuong: string | null; giaTri: string | number | null; giaTriTuTinh: boolean }[];
  theoThang: { thang: number; giaTri: string | number | null }[];
  tongNam: string | number | null;
  canhBao: string[];
}

const big = (v: string | number | null) => BigInt(v as string);

describe.skipIf(!hasDatabase)('M21-2: kế hoạch sản lượng qua API (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let director: TestUser;
  let contractOfficer: TestUser;
  let engineer: TestUser;
  let outsider: TestUser;
  let bgd1: TestUser;
  let bgd2: TestUser;
  let contract: ContractFixture;
  let bt01: string;
  let dd01: string;
  let wbs1Id: string;
  let wbs2Id: string;
  let v0: PlanView;
  const rule = { mode: 'HALF_UP' as const, unit: 1000n };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án giả lập M21-2 (kế hoạch sản lượng)');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập M21-2');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    contractOfficer = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId: otherProjectId }]);
    bgd1 = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    bgd2 = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);

    const investor = await createPartner(t.prisma, 'Ban QLDA giả lập M21-2', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập M21-2', ['THANH_VIEN_LIEN_DANH'], true);
    wbs1Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-1', name: 'Mố cầu M1', sortOrder: 1 } })).id;
    wbs2Id = (await t.prisma.wbsNode.create({ data: { projectId, kind: 'HANG_MUC', code: 'HM-2', name: 'Đường dẫn', sortOrder: 2 } })).id;

    contract = await createContractViaApi(t.app, contractOfficer, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HDNT-SL'), ngayKy: '2027-01-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '400000000',
      phan: [{ ma: 'P1', ten: 'Cầu và đường', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    // Quy tắc làm tròn của hợp đồng: nửa lên đến 1.000 đồng (giả lập) để kiểm làm tròn theo hợp đồng.
    await t.prisma.contract.update({ where: { id: contract.id }, data: { roundingMode: 'HALF_UP', roundingUnit: 1000n } });
    const b1 = (await api(t.app, contractOfficer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'BT-01', noiDung: 'Bê tông thân mố M300', donVi: 'm3', khoiLuong: '100', donGia: '2500333', hangMucId: wbs1Id,
    }).expect(201)).body as { lineKey: string };
    const b2 = (await api(t.app, contractOfficer).post(`/phien-ban/${contract.versions[0].id}/boq`, {
      phanId: contract.parts[0].id, maHieu: 'DD-01', noiDung: 'Đắp đất nền đường K98', donVi: 'm3', khoiLuong: '500', donGia: '180333', hangMucId: wbs2Id,
    }).expect(201)).body as { lineKey: string };
    bt01 = b1.lineKey;
    dd01 = b2.lineKey;
    await activateVersion(t.prisma, contract.versions[0].id, '2027-01-01');
    // Phụ lục giả lập hiệu lực 01/07/2027: đơn giá BT-01 đổi thành 2.600.777 đồng.
    const v2 = await t.prisma.contractVersion.create({ data: { projectId, contractId: contract.id, seq: 2, kind: 'PHU_LUC', number: 'PL-01', status: 'HIEU_LUC', effectiveDate: day('2027-07-01'), value: 400000000n } });
    const lines = await t.prisma.boqLine.findMany({ where: { versionId: contract.versions[0].id } });
    for (const l of lines) {
      const { id: _id, versionId: _v, createdAt: _c, ...rest } = l;
      await t.prisma.boqLine.create({ data: { ...rest, versionId: v2.id, unitPrice: l.lineKey === bt01 ? 2_600_777n : l.unitPrice } });
    }

    // Tiến độ đang dùng: công việc 20/05/2027 – 10/08/2027 làm 100 m³ BT-01.
    const schedule = (await api(t.app, chief).post(`/du-an/${projectId}/tien-do`, { ten: 'Tiến độ tổng M21-2', hopDongId: contract.id }).expect(201)).body as { id: string };
    const task = (await api(t.app, chief).post(`/tien-do/${schedule.id}/cong-viec`, { ten: 'Đổ bê tông thân mố', batDau: '2027-05-20', ketThuc: '2027-08-10', hangMucId: wbs1Id }).expect(201)).body as { id: string };
    await api(t.app, chief).put(`/cong-viec-tien-do/${task.id}/khoi-luong`, { dong: [{ dongBoqKey: bt01, khoiLuong: '100' }] }).expect(200);
    await api(t.app, director).post(`/tien-do/${schedule.id}/dat-dang-dung`).expect(201);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('M21 số 1: khởi tạo từ tiến độ M12 chia theo ngày làm việc, phần lẻ vào tháng cuối, tổng bằng khối lượng; giá trị theo đơn giá phiên bản hiệu lực đầu tháng, làm tròn theo hợp đồng', async () => {
    const created = await api(t.app, chief).post(`/du-an/${projectId}/san-luong/ke-hoach`, { nam: 2027, ngayHieuLuc: '2026-01-01' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const plan = created.body as PlanView;
    expect(plan.phienBan).toBe(0);
    const init = await api(t.app, chief).post(`/ke-hoach-san-luong/${plan.id}/khoi-tao-tu-tien-do`, {});
    expect(init.status, JSON.stringify(init.body)).toBe(201);
    const body = init.body as PlanView;

    const cal = calendarOf(DEFAULT_SCHEDULE_CONFIG);
    const expected = splitQuantityByMonths(cal, { plannedStart: day('2027-05-20'), plannedEnd: day('2027-08-10'), plannedQuantity: qty('100') });
    expect(body.dong.map((d) => d.thang)).toEqual([5, 6, 7, 8]);
    expect(body.dong.map((d) => d.khoiLuong)).toEqual(expected.map((e) => formatQuantity(e.quantity)));
    expect(body.dong.reduce((s, d) => s + qty(d.khoiLuong!), 0n)).toBe(qty('100'));
    expect(body.dong.every((d) => d.hangMucId === wbs1Id && d.dongBoqKey === bt01 && d.giaTriTuTinh)).toBe(true);
    // Tháng 5, 6: đơn giá phiên bản gốc; tháng 7, 8: đơn giá phụ lục hiệu lực từ 01/07 (đầu tháng). Làm tròn đến 1.000 đồng theo hợp đồng.
    body.dong.forEach((d, i) => {
      const price = d.thang >= 7 ? 2_600_777n : 2_500_333n;
      expect(big(d.giaTri)).toBe(lineAmount(expected[i].quantity, price, rule));
      expect(big(d.giaTri) % 1000n).toBe(0n);
    });
    expect(big(body.tongNam)).toBe(body.dong.reduce((s, d) => s + big(d.giaTri), 0n));
    expect(body.canhBao).toEqual([]);
    v0 = body;
  });

  it('che giá trị: kỹ thuật hiện trường (không có SAN_LUONG_XEM) thấy khối lượng nhưng giá trị là null; dự án khác không thấy', async () => {
    const res = await api(t.app, engineer).get(`/ke-hoach-san-luong/${v0.id}`).expect(200);
    const body = res.body as PlanView;
    expect(body.duocXemGiaTri).toBe(false);
    expect(body.dong[0].khoiLuong).not.toBeNull();
    expect(body.dong.every((d) => d.giaTri === null)).toBe(true);
    expect(body.tongNam).toBeNull();
    await api(t.app, outsider).get(`/ke-hoach-san-luong/${v0.id}`).expect(404);
    await api(t.app, engineer).put(`/ke-hoach-san-luong/${v0.id}/dong`, { dong: [] }).expect(403);
  });

  it('M21 số 2: người lập không tự duyệt; bản đã duyệt không sửa; phiên bản sau bắt buộc lý do; vượt khối lượng hợp đồng thì cảnh báo, vẫn lưu; tổng hợp so đúng phiên bản được chọn', async () => {
    // Giám đốc dự án lập phiên bản 0 năm 2028 rồi tự duyệt → bị chặn (IAM-02).
    const own = (await api(t.app, director).post(`/du-an/${projectId}/san-luong/ke-hoach`, { nam: 2028 }).expect(201)).body as PlanView;
    await api(t.app, director).put(`/ke-hoach-san-luong/${own.id}/dong`, { dong: [{ thang: 1, hangMucId: wbs2Id, giaTri: '15000000' }] }).expect(200);
    await api(t.app, director).post(`/ke-hoach-san-luong/${own.id}/trinh-duyet`).expect(201);
    await api(t.app, director).post(`/ke-hoach-san-luong/${own.id}/duyet`, {}).expect(403);
    const byBgd = await api(t.app, bgd1).post(`/ke-hoach-san-luong/${own.id}/duyet`, {});
    expect(byBgd.status, JSON.stringify(byBgd.body)).toBe(201);
    expect((byBgd.body as PlanView).trangThai).toBe('DA_DUYET');

    // Năm 2027: chỉ huy trưởng lập → trình; chỉ huy trưởng không có quyền duyệt; giám đốc dự án duyệt qua M14.
    await api(t.app, chief).post(`/ke-hoach-san-luong/${v0.id}/trinh-duyet`).expect(201);
    await api(t.app, chief).post(`/ke-hoach-san-luong/${v0.id}/duyet`, {}).expect(403);
    const approved = await api(t.app, director).post(`/ke-hoach-san-luong/${v0.id}/duyet`, {});
    expect(approved.status, JSON.stringify(approved.body)).toBe(201);
    expect((approved.body as PlanView).trangThai).toBe('DA_DUYET');
    const request = await t.prisma.approvalRequest.findFirst({ where: { docType: 'KE_HOACH_SAN_LUONG', docId: v0.id } });
    expect(request?.status).toBe('DA_DUYET');

    // Bản đã duyệt không sửa.
    await api(t.app, chief).put(`/ke-hoach-san-luong/${v0.id}/dong`, { dong: [] }).expect(409);
    await api(t.app, chief).post(`/ke-hoach-san-luong/${v0.id}/huy`, { lyDo: 'thử' }).expect(409);

    // Phiên bản 1 thiếu lý do → 400; có lý do → chép dòng của bản đã duyệt.
    await api(t.app, chief).post(`/du-an/${projectId}/san-luong/ke-hoach`, { nam: 2027 }).expect(400);
    const v1res = await api(t.app, chief).post(`/du-an/${projectId}/san-luong/ke-hoach`, { nam: 2027, ngayHieuLuc: '2026-06-01', lyDo: 'Điều chỉnh theo năng lực thi công (giả lập)' });
    expect(v1res.status, JSON.stringify(v1res.body)).toBe(201);
    const v1 = v1res.body as PlanView;
    expect(v1.phienBan).toBe(1);
    expect(v1.dong).toHaveLength(v0.dong.length);

    // Sửa v1: dồn thêm 30 m³ BT-01 vào tháng 9 (tổng 130 > 100 hợp đồng) và một dòng chỉ hạng mục có giá trị nhập tay → cảnh báo, vẫn lưu.
    const lines = [
      ...v0.dong.map((d) => ({ thang: d.thang, dongBoqKey: d.dongBoqKey, khoiLuong: d.khoiLuong })),
      { thang: 9, dongBoqKey: bt01, khoiLuong: '30' },
      { thang: 10, hangMucId: wbs2Id, giaTri: '50000000', ghiChu: 'Hạng mục đường dẫn chưa tách dòng BOQ' },
      { thang: 10, dongBoqKey: dd01, khoiLuong: '33.3333' },
    ];
    const saved = await api(t.app, chief).put(`/ke-hoach-san-luong/${v1.id}/dong`, { dong: lines });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const v1Body = saved.body as PlanView;
    expect(v1Body.dong).toHaveLength(lines.length);
    expect(v1Body.canhBao.some((w) => w.includes('BT-01') && w.includes('vượt khối lượng hợp đồng hiện hành'))).toBe(true);
    const dd = v1Body.dong.find((d) => d.dongBoqKey === dd01)!;
    expect(big(dd.giaTri)).toBe(6_011_000n); // 33,3333 × 180.333 làm tròn nửa lên đến 1.000 đồng
    expect(dd.hangMucId).toBe(wbs2Id); // lấy hạng mục của dòng BOQ
    // Dòng BOQ thiếu khối lượng, dòng không BOQ thiếu giá trị → lỗi rõ ràng.
    const bad = await api(t.app, chief).put(`/ke-hoach-san-luong/${v1.id}/dong`, { dong: [{ thang: 1, dongBoqKey: bt01 }, { thang: 2, hangMucId: wbs1Id }] }).expect(400);
    expect(JSON.stringify(bad.body)).toContain('phải ghi khối lượng');
    expect(JSON.stringify(bad.body)).toContain('phải ghi giá trị');

    // Trình, giám đốc dự án duyệt v1.
    await api(t.app, chief).post(`/ke-hoach-san-luong/${v1.id}/trinh-duyet`).expect(201);
    await api(t.app, director).post(`/ke-hoach-san-luong/${v1.id}/duyet`, {}).expect(201);

    // Tổng hợp mặc định: phiên bản đã duyệt hiệu lực mới nhất (v1); chọn phiên bản 0 thì so với kế hoạch gốc.
    const def = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/ke-hoach/tong-hop?nam=2027`).expect(200)).body as { dangSoVoi: { phienBan: number; nhan: string }; tongNam: string; thang: { thang: number; giaTri: string }[] };
    expect(def.dangSoVoi.phienBan).toBe(1);
    expect(big(def.tongNam)).toBe(v1Body.dong.reduce((s, d) => s + big(d.giaTri), 0n));
    const orig = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/ke-hoach/tong-hop?nam=2027&phienBan=0`).expect(200)).body as { dangSoVoi: { phienBan: number; nhan: string }; tongNam: string };
    expect(orig.dangSoVoi.phienBan).toBe(0);
    expect(orig.dangSoVoi.nhan).toContain('kế hoạch gốc');
    expect(big(orig.tongNam)).toBe(big(v0.tongNam));
    expect(big(orig.tongNam)).not.toBe(big(def.tongNam));
    await api(t.app, director).get(`/du-an/${projectId}/san-luong/ke-hoach/tong-hop?nam=2027&phienBan=7`).expect(404);
  });

  it('nhập Excel theo mẫu: đọc thử báo lỗi theo dòng bằng tiếng Việt, không ghi; tệp đúng thì ghi và tự tính giá trị', async () => {
    await api(t.app, chief).get('/tep-mau-ke-hoach-san-luong').expect(200);
    const created = (await api(t.app, chief).post(`/du-an/${projectId}/san-luong/ke-hoach`, { nam: 2029 }).expect(201)).body as PlanView;
    const cols = [
      { header: 'Tháng', key: 'month' }, { header: 'Mã hạng mục', key: 'wbs' }, { header: 'Mã dòng BOQ', key: 'boq' }, { header: 'Khối lượng', key: 'quantity' }, { header: 'Giá trị', key: 'amount' }, { header: 'Ghi chú', key: 'note' },
    ];
    const badFile = await writeTableXlsx('Kế hoạch', 'Kế hoạch giả lập', cols, [
      { month: 13, wbs: '', boq: 'BT-01', quantity: 5 },
      { month: 2, wbs: 'HM-9', boq: '', amount: 1000 },
      { month: 3, wbs: '', boq: 'XX-99', quantity: 1 },
    ]);
    const bad = await api(t.app, chief).upload(`/ke-hoach-san-luong/${created.id}/nhap-excel?ghi=1`, badFile, 'ke-hoach.xlsx');
    expect(bad.status, JSON.stringify(bad.body)).toBe(201);
    const badBody = bad.body as { loi: string[]; daGhi: boolean };
    expect(badBody.daGhi).toBe(false);
    expect(badBody.loi.join('\n')).toContain('tháng "13" không hợp lệ');
    expect(badBody.loi.join('\n')).toContain('không có hạng mục mã "HM-9"');
    expect(badBody.loi.join('\n')).toContain('không có dòng BOQ mã "XX-99"');

    const goodFile = await writeTableXlsx('Kế hoạch', 'Kế hoạch giả lập', cols, [
      { month: 3, wbs: '', boq: 'BT-01', quantity: 2 },
      { month: 4, wbs: 'HM-2', boq: '', amount: 7000000, note: 'Chung hạng mục' },
    ]);
    const good = await api(t.app, chief).upload(`/ke-hoach-san-luong/${created.id}/nhap-excel?ghi=1`, goodFile, 'ke-hoach.xlsx');
    expect(good.status, JSON.stringify(good.body)).toBe(201);
    expect((good.body as { daGhi: boolean; loi: string[] }).loi).toEqual([]);
    const detail = (await api(t.app, chief).get(`/ke-hoach-san-luong/${created.id}`).expect(200)).body as PlanView;
    expect(detail.dong).toHaveLength(2);
    expect(big(detail.dong[0].giaTri)).toBe(lineAmount(qty('2'), 2_600_777n, rule)); // năm 2029: phụ lục đang hiệu lực
    expect(big(detail.dong[1].giaTri)).toBe(7_000_000n);
  });

  it('mục tiêu sản lượng công ty: ban giám đốc lập và duyệt (người lập không tự duyệt); báo cáo công ty cộng phần 368 của kế hoạch đã duyệt cạnh mục tiêu và phần chênh', async () => {
    await api(t.app, director).post('/san-luong/muc-tieu-cong-ty', { nam: 2027, giaTri: '1000000000' }).expect(403);
    const target = (await api(t.app, bgd1).post('/san-luong/muc-tieu-cong-ty', { nam: 2027, giaTri: '1000000000' }).expect(201)).body as { id: string; trangThai: string };
    expect(target.trangThai).toBe('NHAP');
    await api(t.app, bgd1).post(`/san-luong/muc-tieu-cong-ty/${target.id}/duyet`).expect(403);
    const ok = (await api(t.app, bgd2).post(`/san-luong/muc-tieu-cong-ty/${target.id}/duyet`).expect(201)).body as { trangThai: string };
    expect(ok.trangThai).toBe('DA_DUYET');

    const company = (await api(t.app, bgd2).get('/san-luong/cong-ty?nam=2027').expect(200)).body as {
      tongNam: { keHoach368: string; mucTieu: string; chenhLech: string };
      duAn: { duAnId: string; phienBan: number; tong368: string }[];
    };
    const mine = company.duAn.find((d) => d.duAnId === projectId)!;
    expect(mine.phienBan).toBe(1);
    const summary = (await api(t.app, director).get(`/du-an/${projectId}/san-luong/ke-hoach/tong-hop?nam=2027`).expect(200)).body as { tongNam: string };
    // Bên nhận là pháp nhân 368, không liên danh → phần 368 bằng toàn bộ.
    expect(big(mine.tong368)).toBe(big(summary.tongNam));
    expect(big(company.tongNam.mucTieu)).toBe(1_000_000_000n);
    expect(big(company.tongNam.chenhLech)).toBe(big(company.tongNam.keHoach368) - 1_000_000_000n);
  });
});
