// M31-11c (docs/64 mục 4.7 "Nhắc thu hồi"; kiểm thử bắt buộc M31 số 13 phần nhắc):
// nhắc THU_HOI_CONG_CU khi công nhân, nhân viên được điều động (M13-8, M19-3) sang dự án khác hoặc về đơn vị mà còn giữ đồ
// của dự án cũ, hoặc tổ đội rời dự án còn giữ đồ — nhắc thủ kho và chỉ huy trưởng dự án cũ, mỗi ngày một dòng (cùng khóa
// chống trùng theo ngày với nhắc nghỉ việc M31-11), hết nhắc khi đồ đã thu hồi.
// Dữ liệu trong tệp này đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holderMoveAway, reminderQuantity, type HolderAssignment } from '../../app/server/src/tools/tool-reminders.js';
import { vnToday } from '../../app/server/src/tools/tool-value-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);

describe('M31-11c: hàm thuần holderMoveAway', () => {
  it('số lượng trong câu nhắc bỏ số 0 thừa', () => {
    const q = (v: string) => ({ toFixed: () => v });
    expect(['6.0000', '60.0000', '100.0000', '10.5000', '0.0000', '1.2500'].map((v) => reminderQuantity(q(v)))).toEqual(['6', '60', '100', '10.5', '0', '1.25']);
  });

  const today = d('2026-12-06');
  const a = (projectId: string | null, status: HolderAssignment['status'], from: string, to: string | null, orgUnitId: string | null = null): HolderAssignment => ({
    projectId, orgUnitId, status, fromDate: d(from), toDate: to ? d(to) : null,
  });

  it('còn điều động phủ hôm nay ở dự án cũ → chưa rời (kể cả kiêm nhiệm nơi khác)', () => {
    expect(holderMoveAway([a('P1', 'DANG_O', '2026-11-01', null)], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([a('P1', 'XAC_NHAN', '2026-11-01', '2026-12-31'), a('P2', 'DANG_O', '2026-12-01', null)], 'P1', today, false)).toBeNull();
  });

  it('điều động XAC_NHAN/DANG_O phủ hôm nay ở dự án khác hoặc về đơn vị → SANG_NOI_KHAC (nơi bắt đầu muộn nhất)', () => {
    expect(holderMoveAway([a('P1', 'KET_THUC', '2026-10-01', '2026-11-30'), a('P2', 'XAC_NHAN', '2026-12-01', null)], 'P1', today, false)).toEqual({ kind: 'SANG_NOI_KHAC', projectId: 'P2', orgUnitId: null });
    expect(holderMoveAway([a('P2', 'DANG_O', '2026-11-01', null), a('P3', 'DANG_O', '2026-12-05', null)], 'P1', today, false)).toEqual({ kind: 'SANG_NOI_KHAC', projectId: 'P3', orgUnitId: null });
    expect(holderMoveAway([a(null, 'XAC_NHAN', '2026-12-06', null, 'U1')], 'P1', today, false)).toEqual({ kind: 'SANG_NOI_KHAC', projectId: null, orgUnitId: 'U1' });
  });

  it('điều động kế hoạch, đã hủy, chưa tới ngày, đã hết hạn không tính là "đang ở nơi khác"', () => {
    expect(holderMoveAway([a('P2', 'KE_HOACH', '2026-12-01', null)], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([a('P2', 'HUY', '2026-12-01', null)], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([a('P2', 'XAC_NHAN', '2026-12-07', null)], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([a('P2', 'DANG_O', '2026-11-01', '2026-12-05')], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([], 'P1', today, false)).toBeNull();
  });

  it('tổ đội rời dự án: điều động ở dự án cũ đã hết (KET_THUC hoặc quá ngày đến) và không còn điều động phủ hôm nay → ROI_DU_AN; công nhân, nhân viên thì không', () => {
    expect(holderMoveAway([a('P1', 'KET_THUC', '2026-10-01', '2026-12-31')], 'P1', today, true)).toEqual({ kind: 'ROI_DU_AN' });
    expect(holderMoveAway([a('P1', 'DANG_O', '2026-10-01', '2026-12-05')], 'P1', today, true)).toEqual({ kind: 'ROI_DU_AN' });
    expect(holderMoveAway([a('P1', 'DANG_O', '2026-10-01', '2026-12-05')], 'P1', today, false)).toBeNull();
    expect(holderMoveAway([a('P9', 'KET_THUC', '2026-10-01', '2026-11-05')], 'P1', today, true)).toBeNull();
    expect(holderMoveAway([a('P1', 'DANG_O', '2026-10-01', '2026-12-06')], 'P1', today, true)).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M31-11c: kiểm thử số 13 (nhắc thu hồi khi điều động) với PostgreSQL thật', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let storekeeperA: TestUser; // THU_KHO dự án A
  let commanderA: TestUser; // CHI_HUY_TRUONG dự án A
  let storekeeperB: TestUser; // THU_KHO dự án B — không nhận nhắc về đồ của dự án A
  let engineer: TestUser; // nhân viên giữ đồ, được điều động sang dự án B
  let drillType: string;
  let shovelType: string;
  const today = vnToday();
  const todayIso = iso(today);
  const addDays = (n: number) => iso(new Date(today.getTime() + n * 86_400_000));

  const board = async (user: TestUser, day = todayIso) =>
    (await api(ctx.app, user).get(`/nhac-han?ngay=${day}&loai=THU_HOI_CONG_CU`).expect(200)).body.muc as { id: string; khoa: string; moTa: string }[];

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án công cụ M31-11c A');
    projectB = await createProject(ctx.prisma, 'Dự án công cụ M31-11c B');
    const admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    storekeeperA = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    commanderA = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    storekeeperB = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectB }]);
    engineer = await createUser(ctx.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    drillType = (await api(ctx.app, admin).post('/cong-cu/loai', { ma: uniq('KH'), ten: 'Máy khoan', nhom: 'Dụng cụ điện cầm tay', donVi: 'cái', theoDoi: 'THEO_CAI' }).expect(201)).body.id;
    shovelType = (await api(ctx.app, admin).post('/cong-cu/loai', { ma: uniq('XE'), ten: 'Xẻng', nhom: 'Dụng cụ cầm tay', donVi: 'cái', theoDoi: 'THEO_LO' }).expect(201)).body.id;
  });

  afterAll(async () => {
    await ctx?.close();
  });

  const makeItem = async (holder: { holderUserId?: string; holderWorkerId?: string; holderCrewId?: string }, locationKind: 'NGUOI_DUNG' | 'CONG_NHAN' | 'TO_DOI') => {
    const code = uniq('CC-11C');
    return ctx.prisma.toolItem.create({ data: { toolTypeId: drillType, code, qrCode: code, locationKind, projectId: projectA, condition: 'TOT', ...holder } });
  };

  it('số 13 — nhân viên được điều động sang dự án khác còn giữ đồ: nhắc thủ kho, chỉ huy trưởng dự án cũ; mỗi ngày một dòng; người dự án khác không nhận', async () => {
    const org = await ctx.prisma.orgUnit.create({ data: { code: uniq('PB'), name: 'Phòng kỹ thuật giả lập', type: 'PHONG', validFrom: d('2026-01-01') } });
    const emp = await ctx.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Lê Văn Điều (giả lập)', orgUnitId: org.id, userId: engineer.id, status: 'CHINH_THUC' } });
    const item = await makeItem({ holderUserId: engineer.id }, 'NGUOI_DUNG');

    // Đang ở dự án A → chưa nhắc.
    const here = await ctx.prisma.resourceAssignment.create({ data: { projectId: projectA, kind: 'NHAN_VIEN', employeeId: emp.id, fromDate: d(addDays(-60)), toDate: d(addDays(-1)), status: 'DANG_O' } });
    // Điều động kế hoạch sang B chưa xác nhận → chưa nhắc (hôm nay không còn ở A, nhưng nhân viên thì không suy ra "rời dự án").
    const planned = await ctx.prisma.resourceAssignment.create({ data: { projectId: projectB, kind: 'NHAN_VIEN', employeeId: emp.id, fromDate: d(todayIso), status: 'KE_HOACH' } });
    expect((await board(storekeeperA)).filter((m) => m.id === item.id)).toEqual([]);

    await ctx.prisma.resourceAssignment.update({ where: { id: planned.id }, data: { status: 'XAC_NHAN' } });
    const rowsK = (await board(storekeeperA)).filter((m) => m.id === item.id);
    expect(rowsK).toHaveLength(1);
    expect(rowsK[0].moTa).toContain('đã được điều động sang dự án Dự án công cụ M31-11c B');
    expect(rowsK[0].khoa).toContain(todayIso);
    expect((await board(commanderA)).filter((m) => m.id === item.id)).toHaveLength(1);
    expect((await board(storekeeperB)).filter((m) => m.id === item.id)).toEqual([]);
    // Ngày mai: dòng mới (khóa theo ngày), vẫn một dòng.
    const tomorrow = (await board(storekeeperA, addDays(1))).filter((m) => m.id === item.id);
    expect(tomorrow).toHaveLength(1);
    expect(tomorrow[0].khoa).not.toBe(rowsK[0].khoa);

    // Vừa nghỉ việc vừa đã đi dự án khác → vẫn chỉ một dòng (cùng khóa chống trùng với nhắc nghỉ việc).
    await ctx.prisma.employee.update({ where: { id: emp.id }, data: { status: 'DA_NGHI' } });
    const both = (await board(storekeeperA)).filter((m) => m.id === item.id);
    expect(both).toHaveLength(1);
    expect(both[0].moTa).toContain('đã nghỉ việc');
    await ctx.prisma.employee.update({ where: { id: emp.id }, data: { status: 'CHINH_THUC' } });

    // Điều động lại về A phủ hôm nay (kiêm nhiệm) → hết nhắc.
    await ctx.prisma.resourceAssignment.update({ where: { id: here.id }, data: { toDate: null } });
    expect((await board(storekeeperA)).filter((m) => m.id === item.id)).toEqual([]);
    await ctx.prisma.resourceAssignment.update({ where: { id: here.id }, data: { toDate: d(addDays(-1)) } });

    // Đã thu hồi về kho → hết nhắc.
    await ctx.prisma.toolItem.update({ where: { id: item.id }, data: { holderUserId: null, locationKind: 'DU_AN', locationProjectId: projectA } });
    expect((await board(storekeeperA)).filter((m) => m.id === item.id)).toEqual([]);
  });

  it('số 13 — công nhân điều lẻ sang dự án khác, lô đồ của tổ đội rời dự án: đều sinh nhắc; tổ đội còn điều động ở dự án thì không', async () => {
    const crewLeft = await ctx.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ nề giả lập rời dự án', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const crewStay = await ctx.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ sắt giả lập còn ở', kind: 'CUA_368', costMode: 'THEO_CONG' } });
    const worker = await ctx.prisma.worker.create({ data: { code: uniq('CN'), fullName: 'Công nhân điều lẻ giả lập', trade: 'NE', kind: 'BIEN_CHE' } });
    await ctx.prisma.resourceAssignment.createMany({
      data: [
        { projectId: projectA, kind: 'TO_DOI', crewId: crewLeft.id, fromDate: d(addDays(-90)), toDate: d(addDays(-3)), status: 'KET_THUC' },
        { projectId: projectA, kind: 'TO_DOI', crewId: crewStay.id, fromDate: d(addDays(-90)), status: 'DANG_O' },
        { projectId: projectB, kind: 'CONG_NHAN', workerId: worker.id, fromDate: d(addDays(-2)), status: 'DANG_O' },
      ],
    });
    const workerItem = await makeItem({ holderWorkerId: worker.id }, 'CONG_NHAN');
    const stayItem = await makeItem({ holderCrewId: crewStay.id }, 'TO_DOI');
    const lot = await ctx.prisma.toolLotBalance.create({
      data: { toolTypeId: shovelType, locationKey: `TO_DOI:${crewLeft.id}:${projectA}`, locationKind: 'TO_DOI', holderCrewId: crewLeft.id, projectId: projectA, quantity: '6' },
    });

    const rows = await board(storekeeperA);
    const w = rows.filter((m) => m.id === workerItem.id);
    expect(w).toHaveLength(1);
    expect(w[0].moTa).toContain('công nhân Công nhân điều lẻ giả lập đã được điều động sang dự án');
    const l = rows.filter((m) => m.id === lot.id);
    expect(l).toHaveLength(1);
    expect(l[0].moTa).toMatch(/Thu hồi 6 Xẻng: tổ đội Tổ nề giả lập rời dự án đã rời dự án/);
    expect(rows.filter((m) => m.id === stayItem.id)).toEqual([]);
    expect((await board(storekeeperB)).filter((m) => [workerItem.id, lot.id].includes(m.id))).toEqual([]);

    // Lô đã trả hết → hết nhắc.
    await ctx.prisma.toolLotBalance.update({ where: { id: lot.id }, data: { quantity: '0' } });
    expect((await board(storekeeperA)).filter((m) => m.id === lot.id)).toEqual([]);
  });
});
