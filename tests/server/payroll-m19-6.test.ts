// M19-6 (docs/52 mục 3.5, 4.6, 4.8, 4.10; kiểm thử M19 số 13, 14 — phần chứng từ xuất và báo cáo chênh lệch là M19-6b): bảng lương nối
// sổ chi phí M12 (nguồn BANG_LUONG, khoản mục CPC), phân bổ chi phí theo điều động, phiếu lương, danh sách chuyển khoản (xuất nhạy cảm),
// ghi nhận đã chi. Dữ liệu đều là giả lập (tháng 4/2033 để không đụng bài khác). Kỳ lương, dòng lương tạo thẳng trong cơ sở dữ liệu (không
// tạo thành phần lương đang dùng — tránh làm đổi kỳ lương của bài kiểm thử khác chạy song song).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SENSITIVE_ROUTES } from '../../app/server/src/access/sensitive-routes.js';
import { DEFAULT_COST_CONFIG } from '../../app/server/src/cost/cost-calc.js';
import { rebuildProjectLedger } from '../../app/server/src/cost/cost-posting.js';
import { luongConfigFrom } from '../../app/server/src/payroll/payroll-config.js';
import { daysInMonth, splitAmounts, splitTargets } from '../../app/server/src/payroll/payroll-cost.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const APRIL = d('2033-04-01');

describe('M19-6: phân bổ chi phí lương theo điều động (hàm thuần, kiểm thử M19 số 13)', () => {
  it('tỷ trọng theo tỷ lệ thời gian × số ngày phủ trong tháng; phần còn lại về đơn vị của nhân viên', () => {
    expect(daysInMonth(APRIL)).toBe(30);
    const t = splitTargets(APRIL, [
      { projectId: 'p1', orgUnitId: null, from: '2033-01-01', to: null, shareBp: 5000 },
      { projectId: 'p2', orgUnitId: null, from: '2033-04-16', to: '2033-06-30', shareBp: 5000 },
      { projectId: 'p9', orgUnitId: null, from: '2033-05-01', to: null, shareBp: 10_000 }, // ngoài tháng
    ], 'dv');
    expect(t).toEqual([
      { projectId: 'p1', orgUnitId: null, weight: 150_000n, shareBp: 5000 },
      { projectId: 'p2', orgUnitId: null, weight: 75_000n, shareBp: 2500 },
      { projectId: null, orgUnitId: 'dv', weight: 75_000n, shareBp: 2500 },
    ]);
    // Không có điều động: toàn bộ về đơn vị; điều động về đơn vị khác cộng đúng chỗ.
    expect(splitTargets(APRIL, [], 'dv')).toEqual([{ projectId: null, orgUnitId: 'dv', weight: 300_000n, shareBp: 10_000 }]);
    expect(splitTargets(APRIL, [{ projectId: null, orgUnitId: 'dv2', from: '2033-04-01', to: '2033-04-10', shareBp: 10_000 }], 'dv').map((x) => [x.orgUnitId, x.shareBp])).toEqual([['dv', 6667], ['dv2', 3333]]);
    // Dữ liệu cũ kiêm nhiệm vượt 10.000: chia theo đúng trọng số, không còn phần đơn vị.
    const over = splitTargets(APRIL, [{ projectId: 'a', orgUnitId: null, from: '2033-04-01', to: null, shareBp: 10_000 }, { projectId: 'b', orgUnitId: null, from: '2033-04-01', to: null, shareBp: 10_000 }], 'dv');
    expect(over.map((x) => x.shareBp)).toEqual([5000, 5000]);
  });

  it('mỗi phần làm tròn một lần nửa lên đến đồng, phần dư dồn vào phần lớn nhất; tổng luôn đúng bằng số được chia', () => {
    const t = splitTargets(APRIL, [
      { projectId: 'p1', orgUnitId: null, from: '2033-04-01', to: null, shareBp: 5000 },
      { projectId: 'p2', orgUnitId: null, from: '2033-04-16', to: null, shareBp: 5000 },
    ], 'dv');
    expect(splitAmounts(10_000_001n, t)).toEqual([5_000_001n, 2_500_000n, 2_500_000n]);
    const three = splitTargets(APRIL, [{ projectId: 'a', orgUnitId: null, from: '2033-04-01', to: '2033-04-10', shareBp: 10_000 }, { projectId: 'b', orgUnitId: null, from: '2033-04-11', to: '2033-04-20', shareBp: 10_000 }], 'dv');
    const parts = splitAmounts(1_000_000n, three);
    expect(parts.reduce((s, x) => s + x, 0n)).toBe(1_000_000n);
    expect(parts).toEqual([333_334n, 333_333n, 333_333n]);
    expect(splitAmounts(0n, three)).toEqual([0n, 0n, 0n]);
  });

  it('cấu hình: nguồn BANG_LUONG mặc định khoản mục CPC; luong.ghiChiPhi mặc định CHI_GIAN_TIEP, giá trị lạ về mặc định; đường dẫn xuất mới khai báo nhạy cảm', () => {
    expect(DEFAULT_COST_CONFIG.khoanMucTheoNguon.BANG_LUONG).toBe('CPC');
    expect(luongConfigFrom({}).ghiChiPhi).toBe('CHI_GIAN_TIEP');
    expect(luongConfigFrom({ ghiChiPhi: 'KHONG_GHI' }).ghiChiPhi).toBe('KHONG_GHI');
    expect(luongConfigFrom({ ghiChiPhi: 'X' }).ghiChiPhi).toBe('CHI_GIAN_TIEP');
    for (const path of ['bang-luong/:id/chuyen-khoan/xuat-excel', 'bang-luong/:id/phieu-luong', 'bang-luong/:id/phan-bo']) {
      expect(SENSITIVE_ROUTES.find((r) => r.path === path)?.category, path).toBe('HO_SO_NHAN_SU');
    }
  });
});

describe.skipIf(!hasDatabase)('M19-6: chốt kỳ lương ghi sổ chi phí, phiếu lương, chuyển khoản, đã chi (PostgreSQL)', () => {
  let t: TestApp;
  let unitId = '';
  let p1 = '';
  let p2 = '';
  let maker: TestUser; // kế toán: lập, xem lương; không chốt
  let ktt: TestUser;
  let planner: TestUser; // không có quyền lương
  let selfUser: TestUser; // nhân viên A
  const emp: Record<string, string> = {};
  let periodId = '';

  async function employee(name: string, userId: string | null = null) {
    return (await t.prisma.employee.create({ data: { code: uniq('NV66'), fullName: `Nhân viên giả lập ${name}`, orgUnitId: unitId, status: 'CHINH_THUC', joinDate: d('2030-01-01'), userId } })).id;
  }

  async function assign(employeeId: string, projectId: string, from: string, to: string | null, shareBp: number) {
    await t.prisma.resourceAssignment.create({ data: { projectId, kind: 'NHAN_VIEN', employeeId, timeShareBp: shareBp, fromDate: d(from), toDate: to ? d(to) : null, status: 'XAC_NHAN' } });
  }

  async function line(employeeId: string, gross: bigint, employer: bigint, net: bigint) {
    await t.prisma.payrollLine.create({ data: { periodId, employeeId, contracts: [], work: { tamUng: [] }, payBp: 260_000, standardBp: 260_000, grossIncome: gross, employerContribution: employer, totalDeduction: gross - net, netPay: net } });
  }

  const ledger = (projectId: string) => t.prisma.costEntry.findMany({ where: { projectId, source: 'BANG_LUONG' }, orderBy: { createdAt: 'asc' } });
  const net = async (projectId: string) => (await ledger(projectId)).reduce((s, e) => s + e.amount, 0n);

  beforeAll(async () => {
    t = await createTestApp();
    unitId = (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: 'Phòng giả lập M19-6', type: 'PHONG', validFrom: d('2030-01-01') } })).id;
    p1 = await createProject(t.prisma, 'Dự án giả lập M19-6 (1)');
    p2 = await createProject(t.prisma, 'Dự án giả lập M19-6 (2)');
    maker = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    ktt = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    planner = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    selfUser = await createUser(t.prisma, [{ role: 'PHONG_KE_HOACH', projectId: null }]);
    emp.A = await employee('A', selfUser.id);
    emp.B = await employee('B');
    emp.C = await employee('C');
    emp.D = await employee('D');
    await assign(emp.A, p1, '2033-01-01', null, 10_000);
    await assign(emp.B, p1, '2033-03-01', '2033-12-31', 5000);
    await assign(emp.B, p2, '2033-04-16', null, 5000);
    await assign(emp.D, p1, '2033-04-01', '2033-04-30', 10_000);
    // D có công từ thẻ chấm công M13 đã duyệt trong tháng: chi phí nhân công đã ghi theo đơn giá nội bộ M13 — không ghi thêm.
    const worker = await t.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân biên chế giả lập M19-6', trade: 'NE', kind: 'BIEN_CHE', employeeId: emp.D } });
    const sheet = await t.prisma.timesheet.create({ data: { projectId: p1, date: d('2033-04-10'), shift: 'CA_NGAY', crewId: randomUUID(), authorId: ktt.id, status: 'DA_DUYET', syncKey: uniq('TS'), approvedAt: new Date(), minutesPerWorkday: 480 } });
    await t.prisma.timesheetWorker.create({ data: { projectId: p1, timesheetId: sheet.id, workerId: worker.id, attendance: 'CO_MAT' } });
    await t.prisma.employeePrivate.create({ data: { employeeId: emp.A, bankName: 'Ngân hàng giả lập', bankAccountNo: '0000111122223333' } });
    periodId = (await t.prisma.payrollPeriod.create({ data: { month: APRIL, scopeKey: `DV:${unitId}`, orgUnitId: unitId, status: 'DA_DUYET', standardBp: 260_000, createdById: maker.id, approvedAt: new Date() } })).id;
    await line(emp.A, 10_000_000n, 1_000_001n, 9_000_000n);
    await line(emp.B, 9_000_001n, 1_000_000n, 8_000_000n);
    await line(emp.C, 7_000_000n, 0n, 7_000_000n);
    await line(emp.D, 8_000_000n, 0n, 0n);
  });

  afterAll(async () => {
    await t?.app.close();
  });

  it('kiểm thử M19 số 14: phiếu lương, phân bổ chỉ khi đã chốt và theo quyền; người không có quyền lương bị chặn; nhân viên chỉ thấy phiếu của mình', async () => {
    expect((await api(t.app, maker).get(`/bang-luong/${periodId}/phieu-luong`)).status).toBe(409);
    expect((await api(t.app, selfUser).get('/phieu-luong-cua-toi')).body.phieu).toEqual([]);
    expect((await api(t.app, planner).get(`/bang-luong/${periodId}/phieu-luong`)).status).toBe(403);
    expect((await api(t.app, planner).get(`/bang-luong/${periodId}/phan-bo`)).status).toBe(403);
    expect((await api(t.app, ktt).get(`/bang-luong/${periodId}/chuyen-khoan/xuat-excel`)).status).toBe(409);
  });

  it('kiểm thử M19 số 13: chốt ghi sổ M12 nguồn BANG_LUONG khoản mục CPC theo điều động, chỉ người không có công thẻ M13, gộp theo dự án, không ghi tên; dựng lại sổ trùng sổ', async () => {
    const closed = await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`);
    expect(closed.status, JSON.stringify(closed.body)).toBe(201);
    expect(closed.body.trangThai).toBe('DA_CHOT');
    // A: 11.000.001 về P1. B: 10.000.001 chia P1 50% cả tháng, P2 50% từ 16/4, phần còn lại về đơn vị → P1 5.000.001 (nhận phần dư), P2 2.500.000.
    const e1 = await ledger(p1);
    expect(e1).toHaveLength(1);
    expect(e1[0]).toMatchObject({ amount: 16_000_002n, source: 'BANG_LUONG', sourceId: `${periodId}/${p1}/LUONG`, wbsNodeId: null });
    expect((await t.prisma.costCode.findUniqueOrThrow({ where: { id: e1[0]!.costCodeId } })).code).toBe('CPC');
    expect(e1[0]!.entryDate.toISOString().slice(0, 10)).toBe('2033-04-30');
    expect(e1[0]!.description).not.toMatch(/Nhân viên giả lập/);
    expect(await net(p2)).toBe(2_500_000n);
    const splits = await t.prisma.payrollCostSplit.findMany({ where: { periodId } });
    expect(splits.find((s) => s.employeeId === emp.D)).toMatchObject({ projectId: p1, timesheetWork: true, amount: 8_000_000n });
    expect(splits.find((s) => s.employeeId === emp.C)).toMatchObject({ projectId: null, orgUnitId: unitId, amount: 7_000_000n, shareBp: 10_000 });
    expect(splits.filter((s) => s.employeeId === emp.B).reduce((s, x) => s + x.amount, 0n)).toBe(10_000_001n);
    // Dựng lại sổ ra đúng bằng sổ đang có.
    expect((await rebuildProjectLedger(t.prisma, p1, false, null)).diffs).toEqual([]);
    expect((await rebuildProjectLedger(t.prisma, p2, false, null)).diffs).toEqual([]);
    // Phân bổ: gộp theo nơi cho người xem lương; theo người chỉ khi có LUONG_XEM.
    const view = await api(t.app, maker).get(`/bang-luong/${periodId}/phan-bo`);
    expect(view.status).toBe(200);
    expect(view.body.theoNoi.find((g: { duAnId: string }) => g.duAnId === p1)).toMatchObject({ soTien: '24000002', ghiSoChiPhi: '16000002', soNguoi: 3 });
    expect(view.body.theoNguoi.find((r: { nhanVienId: string }) => r.nhanVienId === emp.D).coCongTheM13).toBe(true);
  });

  it('kiểm thử M19 số 14: phiếu lương cả kỳ cho người có LUONG_XEM, của tôi sau chốt; chuyển khoản chỉ LUONG_CHOT, có nhật ký truy cập', async () => {
    const slips = await api(t.app, maker).get(`/bang-luong/${periodId}/phieu-luong`);
    expect(slips.status).toBe(200);
    expect(slips.body.phieu).toHaveLength(4);
    const mine = await api(t.app, selfUser).get('/phieu-luong-cua-toi');
    expect(mine.body.phieu).toHaveLength(1);
    expect(mine.body.phieu[0]).toMatchObject({ nhanVienId: emp.A, thucLinh: '9000000', tongThuNhap: '10000000', thang: '2033-04' });
    expect((await api(t.app, maker).get(`/bang-luong/${periodId}/chuyen-khoan/xuat-excel`)).status).toBe(403);
    const file = await api(t.app, ktt).get(`/bang-luong/${periodId}/chuyen-khoan/xuat-excel`).buffer(true);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/spreadsheetml/);
    expect(file.headers['content-disposition']).toMatch(/chuyen-khoan-luong-2033-04\.xlsx/);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: ktt.id, path: { contains: 'chuyen-khoan' } } });
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(logs[0]).toMatchObject({ category: 'HO_SO_NHAN_SU', kind: 'XUAT_NHAY_CAM' });
  });

  it('hủy chốt ghi đảo (sổ chỉ thêm), xóa phân bổ; chốt lại ghi lại; ghi nhận đã chi chuyển DA_CHI, sổ giữ nguyên, không hủy chốt được nữa', async () => {
    const reopened = await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Sai phân bổ (giả lập)' });
    expect(reopened.body.trangThai).toBe('NHAP');
    expect(await net(p1)).toBe(0n);
    expect(await net(p2)).toBe(0n);
    expect((await ledger(p1)).map((e) => e.amount)).toEqual([16_000_002n, -16_000_002n]);
    expect(await t.prisma.payrollCostSplit.count({ where: { periodId } })).toBe(0);
    expect((await rebuildProjectLedger(t.prisma, p1, false, null)).diffs).toEqual([]);
    await t.prisma.payrollPeriod.update({ where: { id: periodId }, data: { status: 'DA_DUYET' } });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/chot`)).body.trangThai).toBe('DA_CHOT');
    expect(await net(p1)).toBe(16_000_002n);
    expect((await api(t.app, maker).post(`/bang-luong/${periodId}/da-chi`, { ngay: '2033-05-05', chungTu: 'UNC-01' })).status).toBe(403);
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/da-chi`, { ngay: '2033-05-05' })).status).toBe(400);
    const paid = await api(t.app, ktt).post(`/bang-luong/${periodId}/da-chi`, { ngay: '2033-05-05', chungTu: 'UNC-01' });
    expect(paid.body).toMatchObject({ trangThai: 'DA_CHI', ngayChi: '2033-05-05', chungTuChi: 'UNC-01' });
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/da-chi`, { ngay: '2033-05-06', chungTu: 'UNC-02' })).status).toBe(409);
    expect((await api(t.app, ktt).post(`/bang-luong/${periodId}/huy-chot`, { lyDo: 'Thử' })).status).toBe(409);
    expect(await net(p1)).toBe(16_000_002n);
    expect((await rebuildProjectLedger(t.prisma, p1, false, null)).diffs).toEqual([]);
    expect((await api(t.app, selfUser).get('/phieu-luong-cua-toi')).body.phieu[0].trangThaiKy).toBe('DA_CHI');
  });
});
