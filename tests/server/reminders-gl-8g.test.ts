<<<<<<< HEAD
// GL-8g (docs/48 mục 4.3, 4.6; docs/44 mục 3): trang Nhắc hạn cả bảng không truy vấn lặp theo từng dự án, hợp đồng, bản tiến độ.
// - Mục TIEN_DO, CHI_PHI, THANH_TOAN khi tính chung nhiều dự án giữ nguyên từng mục như khi tính riêng một dự án (không lẫn số).
// - Công nợ, báo cáo chi phí tính chung nhiều hợp đồng, dự án bằng đúng số khi tính từng cái (cách tính tiền không đổi).
// - Số lần đọc các bảng chính không tăng theo số dự án người xem thấy.
// Dữ liệu giả lập; người xem chỉ có vai trò ở các dự án riêng của bài, nên bài không phụ thuộc dữ liệu các tệp kiểm thử khác.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { cashflowConfig, contractDebt, contractDebts, type DebtContract } from '../../app/server/src/cashflow/debt-queries.js';
import { loadCostReport, loadCostReports } from '../../app/server/src/cost/cost-report-queries.js';
import type { ScopedPrisma } from '../../app/server/src/prisma/prisma.service.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('GL-8g: nhắc hạn cả bảng tính chung nhiều dự án (PostgreSQL)', () => {
  let t: TestApp;
  const projects: string[] = [];
  const contracts: DebtContract[] = [];
  const users: TestUser[] = [];
  const AT = new Date('2027-03-01T00:00:00.000Z');
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
  const KINDS = 'TIEN_DO,CHI_PHI,THANH_TOAN,HOA_DON';

  /** Một dự án có: hợp đồng nhận thầu (liên danh ở dự án đầu) có kỳ quá hạn thanh toán, tiến độ đang dùng có việc chậm, dự toán bị vượt. */
  async function seedProject(i: number) {
    const projectId = await createProject(t.prisma, `Dự án nhắc hạn GL-8g số ${i} giả lập`);
    projects.push(projectId);
    const self = await createPartner(t.prisma, `Công ty 368 giả lập GL-8g ${i}`, ['THANH_VIEN_LIEN_DANH'], true);
    const investor = await createPartner(t.prisma, `Chủ đầu tư giả lập GL-8g ${i}`, ['CHU_DAU_TU']);
    const contract = await t.prisma.contract.create({ data: { projectId, direction: 'NHAN_THAU', number: uniq(`HD-GL8G-${i}`), signedDate: day('2026-12-01'), effectiveDate: day('2026-12-01'), partyAId: investor.id, partyBId: self.id, value: 5_000_000_000n } });
    contracts.push({ id: contract.id, projectId, number: contract.number, direction: 'NHAN_THAU', partyAId: investor.id, partyBId: self.id, paymentTermDays: contract.paymentTermDays });
    if (i === 0) {
      const member = await createPartner(t.prisma, 'Thành viên liên danh giả lập GL-8g', ['THANH_VIEN_LIEN_DANH']);
      await t.prisma.jvMember.create({ data: { projectId, contractId: contract.id, partnerId: self.id, role: 'DUNG_DAU', value: 3_000_000_000n } });
      await t.prisma.jvMember.create({ data: { projectId, contractId: contract.id, partnerId: member.id, role: 'THANH_VIEN', value: 2_000_000_000n } });
    }
    const part = await t.prisma.contractPart.create({ data: { projectId, contractId: contract.id, code: 'P1', name: 'Phần giả lập', priceType: 'DON_GIA_CO_DINH' } });
    const version = await t.prisma.contractVersion.create({ data: { projectId, contractId: contract.id, seq: 0, kind: 'GOC', value: 5_000_000_000n, status: 'HIEU_LUC', effectiveDate: day('2026-12-01') } });
    const lineKey = crypto.randomUUID();
    await t.prisma.boqLine.create({ data: { projectId, contractId: contract.id, versionId: version.id, partId: part.id, lineKey, description: 'Bê tông giả lập', unit: 'm3', quantity: '100', unitPrice: 2_000_000n, amount: 200_000_000n, isSubcontract: false } });
    // Kỳ 1 quá hạn, thu một phần; kỳ 2 còn hạn (mốc nhắc); số khác nhau theo dự án để lẫn là lộ.
    const p1 = await t.prisma.paymentPeriod.create({ data: { projectId, contractId: contract.id, periodNo: 1, fromDate: day('2026-12-01'), toDate: day('2026-12-31'), status: 'DUOC_CHAP_NHAN', proposedAmount: 90_000_000n + BigInt(i) * 1_000_000n, acceptedAmount: 80_000_000n + BigInt(i) * 1_000_000n, sentDate: day('2027-01-05'), paymentDueDate: day('2027-02-01') } });
    await t.prisma.paymentPeriod.create({ data: { projectId, contractId: contract.id, periodNo: 2, fromDate: day('2027-01-01'), toDate: day('2027-01-31'), status: 'DA_GUI', proposedAmount: 40_000_000n + BigInt(i) * 1_000_000n, sentDate: day('2027-02-05'), paymentDueDate: day('2027-03-05') } });
    const cash = await t.prisma.cashEntry.create({ data: { projectId, contractId: contract.id, partnerId: investor.id, direction: 'THU', date: day('2027-02-10'), amount: 30_000_000n, documentRef: uniq('PT'), paymentPeriodId: p1.id } });
    await t.prisma.cashAllocation.create({ data: { projectId, contractId: contract.id, cashEntryId: cash.id, paymentPeriodId: p1.id, amount: 30_000_000n } });

    // Tiến độ đang dùng gắn hợp đồng: một việc theo khối lượng chưa có nhật ký, một việc nhập tay, đều đã quá ngày kết thúc.
    const schedule = await t.prisma.schedule.create({ data: { projectId, contractId: contract.id, name: `Tiến độ giả lập GL-8g ${i}`, status: 'DANG_DUNG' } });
    const byQuantity = await t.prisma.scheduleTask.create({ data: { projectId, scheduleId: schedule.id, name: `Đổ bê tông giả lập ${i}`, plannedStart: day('2027-01-04'), plannedEnd: day('2027-02-15'), progressMode: 'THEO_KHOI_LUONG' } });
    await t.prisma.scheduleTaskQuantity.create({ data: { projectId, taskId: byQuantity.id, boqLineKey: lineKey, plannedQuantity: '100' } });
    await t.prisma.scheduleTask.create({ data: { projectId, scheduleId: schedule.id, name: `Lắp cốt thép giả lập ${i}`, plannedStart: day('2027-02-01'), plannedEnd: day('2027-04-30'), progressMode: 'NHAP_TAY' } });

    // Dự toán đã duyệt một ô 20.000.000; sổ chi phí ghi tay vượt (đỏ) — khác số theo dự án.
    const costCode = (await t.prisma.costCode.findFirst({ orderBy: { sortOrder: 'asc' } })) ?? (await t.prisma.costCode.create({ data: { code: uniq('KM'), name: 'Khoản mục giả lập' } }));
    const budget = await t.prisma.costBudget.create({ data: { projectId, version: 0, status: 'DA_DUYET', effectiveDate: day('2027-01-01'), approvedAt: new Date() } });
    await t.prisma.costBudgetLine.create({ data: { projectId, budgetId: budget.id, wbsNodeId: null, costCodeId: costCode.id, amount: 20_000_000n, sortOrder: 0 } });
    await t.prisma.costEntry.create({ data: { projectId, entryDate: day('2027-01-10'), costCodeId: costCode.id, amount: 21_000_000n + BigInt(i) * 500_000n, source: 'NHAP_TAY', description: 'Chi phí giả lập GL-8g' } });
  }

  const roles = (ids: string[]) => ids.flatMap((projectId) => [{ role: 'KE_TOAN' as const, projectId }, { role: 'GIAM_DOC_DU_AN' as const, projectId }]);
  const contextOf = async (u: TestUser) => (await loadUserContext(t.prisma, u.id))!;
  const sortByKey = <T extends { khoa: string }>(items: T[]) => [...items].sort((a, b) => a.khoa.localeCompare(b.khoa));

  beforeAll(async () => {
    t = await createTestApp();
    for (let i = 0; i < 3; i++) await seedProject(i);
    users.push(await createUser(t.prisma, roles([projects[0]])));
    users.push(await createUser(t.prisma, roles(projects)));
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await t?.close();
  });

  it('GL-8g: mục TIEN_DO, CHI_PHI, THANH_TOAN của một dự án giữ nguyên khi tính chung với dự án khác', async () => {
    const service = t.app.get(ReminderCenterService);
    const one = await service.board(await contextOf(users[0]), AT, undefined, KINDS, { giuSoTien: true });
    const all = await service.board(await contextOf(users[1]), AT, undefined, KINDS, { giuSoTien: true });
    expect(new Set(one.muc.map((i) => i.loai))).toEqual(new Set(['TIEN_DO', 'CHI_PHI', 'THANH_TOAN']));
    for (const projectId of projects) {
      const own = all.muc.filter((i) => i.duAnId === projectId);
      expect(new Set(own.map((i) => i.loai)), projectId).toEqual(new Set(['TIEN_DO', 'CHI_PHI', 'THANH_TOAN']));
      // Hai kỳ, hai việc chậm, một ô vượt dự toán mỗi dự án.
      expect(own.filter((i) => i.loai === 'THANH_TOAN')).toHaveLength(2);
      expect(own.filter((i) => i.loai === 'TIEN_DO')).toHaveLength(2);
    }
    expect(sortByKey(all.muc.filter((i) => i.duAnId === projects[0]))).toEqual(sortByKey(one.muc));
    // Lọc một dự án trên bảng chung cũng đúng như bảng của người chỉ thấy dự án đó.
    expect(sortByKey((await service.board(await contextOf(users[1]), AT, projects[0], KINDS, { giuSoTien: true })).muc)).toEqual(sortByKey(one.muc));
    // Số tiền còn phải thu theo đúng từng dự án (kỳ 1: chấp nhận 80/81/82 triệu − đã thu 30 triệu).
    for (const [i, projectId] of projects.entries()) {
      const overdue = all.muc.find((m) => m.duAnId === projectId && m.loai === 'THANH_TOAN' && m.muc.kind === 'QUA_HAN')!;
      expect(overdue.soTien).toBe(50_000_000n + BigInt(i) * 1_000_000n);
    }
  });

  it('GL-8g: công nợ và báo cáo chi phí tính chung bằng đúng số khi tính từng hợp đồng, từng dự án', async () => {
    const me = await contextOf(users[1]);
    const scoped = t.prisma.forUser(me);
    const config = await cashflowConfig(t.prisma);
    const together = await contractDebts(scoped, t.prisma, contracts, config, AT);
    for (const c of contracts) expect(together.get(c.id), c.number).toEqual(await contractDebt(scoped, t.prisma, c, config, AT));
    expect(together.get(contracts[0].id)!.laLienDanh).toBe(true);
    const reports = await loadCostReports(t.prisma, scoped, projects, AT, () => true);
    for (const projectId of projects) expect(reports.get(projectId)).toEqual(await loadCostReport(t.prisma, scoped, projectId, AT, true));
  });

  it('GL-8g: số lần đọc các bảng chính không tăng theo số dự án người xem thấy', async () => {
    const watched = ['scheduleTask', 'scheduleBaseline', 'scheduleDependency', 'boqLine', 'costEntry', 'costBudgetLine', 'purchaseOrder', 'invoice', 'cashEntry', 'paymentPeriod', 'jvMember', 'wbsNode'];
    const original = t.prisma.forUser.bind(t.prisma);
    const counts = new Map<string, number>();
    const counted = (client: ScopedPrisma) =>
      new Proxy(client, {
        get(target, prop) {
          const value = Reflect.get(target, prop);
          if (typeof prop !== 'string' || !watched.includes(prop)) return value;
          return new Proxy(value as object, {
            get(model, op) {
              const fn = Reflect.get(model, op);
              if (op !== 'findMany' || typeof fn !== 'function') return fn;
              return (...args: unknown[]) => {
                counts.set(prop, (counts.get(prop) ?? 0) + 1);
                return fn.apply(model, args);
              };
            },
          });
        },
      });
    vi.spyOn(t.prisma, 'forUser').mockImplementation((ctx) => counted(original(ctx)));
    const service = t.app.get(ReminderCenterService);
    const measure = async (u: TestUser) => {
      counts.clear();
      await service.board(await contextOf(u), AT, undefined, KINDS);
      return Object.fromEntries([...counts].sort());
    };
    const one = await measure(users[0]);
    const three = await measure(users[1]);
    expect(one.scheduleTask).toBeGreaterThan(0);
    expect(one.costEntry).toBeGreaterThan(0);
    expect(one.invoice).toBeGreaterThan(0);
    expect(three).toEqual(one);
=======
// GL-8g (docs/48; docs/46 mục M7): trang Nhắc hạn cả bảng chạy các nguồn, các dự án (chi phí), các bản tiến độ, các hợp đồng (công
// nợ) song song có giới hạn thay vì tuần tự. Kết quả phải giữ nguyên từng mục so với cách chạy tuần tự trước đây (giới hạn = 1):
// cùng mục, cùng thứ tự (kể cả các mục cùng hạn), cùng số tiền.
// Dữ liệu giả lập; người xem chỉ có vai trò ở các dự án riêng của bài, nên bài không phụ thuộc dữ liệu các tệp kiểm thử khác.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { reminderConcurrency } from '../../app/server/src/reminders/reminder-concurrency.js';
import { ReminderCenterService } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe.skipIf(!hasDatabase)('GL-8g: nhắc hạn chạy song song giữ nguyên từng mục (PostgreSQL)', () => {
  let t: TestApp;
  let projects: string[];
  let viewer: TestUser;
  const NGAY = '2027-03-01';
  const defaultLimit = reminderConcurrency.limit;

  beforeAll(async () => {
    t = await createTestApp();
    projects = [];
    for (const n of [1, 2, 3]) projects.push(await createProject(t.prisma, `Dự án nhắc hạn GL-8g ${n} giả lập`));
    viewer = await createUser(t.prisma, projects.flatMap((projectId) => [{ role: 'KE_TOAN' as const, projectId }, { role: 'GIAM_DOC_DU_AN' as const, projectId }]));
    const bank = await createPartner(t.prisma, 'Ngân hàng Giả lập GL-8g', ['NGAN_HANG']);
    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập GL-8g', ['CHU_DAU_TU']);
    const code = await t.prisma.costCode.create({ data: { code: uniq('VL-GL8G'), name: 'Vật liệu (giả lập GL-8g)' } });
    for (const [n, projectId] of projects.entries()) {
      await t.prisma.guarantee.create({ data: { projectId, type: 'THUC_HIEN_HD', bankId: bank.id, letterNumber: `BL-GL8G-${n}`, beneficiaryId: investor.id, amount: 1_000_000_000n, issueDate: day('2026-01-01'), expiryDate: day('2027-02-20') } });
      // Hai bản tiến độ đang dùng mỗi dự án, việc nhập tay 0% đã quá ngày kết thúc (cùng hạn: thứ tự mục phải theo thứ tự bản tiến độ).
      for (const k of [1, 2]) {
        const schedule = await t.prisma.schedule.create({ data: { projectId, name: `Tiến độ GL-8g ${n}.${k} giả lập`, status: 'DANG_DUNG' } });
        await t.prisma.scheduleTask.create({ data: { projectId, scheduleId: schedule.id, name: `Đổ bê tông móng ${n}.${k}`, kind: 'CONG_VIEC', progressMode: 'NHAP_TAY', manualPercentBp: 0, manualPercentDate: day('2027-01-05'), plannedStart: day('2027-01-04'), plannedEnd: day('2027-02-01') } });
      }
      // Bản tiến độ đang dùng chưa có công việc: không có mục (GL-8g bỏ qua không tính).
      await t.prisma.schedule.create({ data: { projectId, name: `Tiến độ rỗng GL-8g ${n} giả lập`, status: 'DANG_DUNG' } });
      // Dự án thứ nhất, thứ ba: thực tế vượt dự toán (mục CHI_PHI đỏ); dự án thứ hai: còn trong dự toán.
      await t.prisma.costBudget.create({ data: { projectId, version: 1, status: 'DA_DUYET', effectiveDate: day('2027-01-01'), lines: { create: [{ projectId, costCodeId: code.id, amount: 10_000_000n }] } } });
      await t.prisma.costEntry.create({ data: { projectId, entryDate: day('2027-02-10'), costCodeId: code.id, amount: n === 1 ? 1_000_000n : 12_000_000n, source: 'NHAP_TAY', reference: `GL8G-${n}`, description: 'Vật liệu ghi tay (giả lập)' } });
    }
  });
  afterEach(() => {
    reminderConcurrency.limit = defaultLimit;
  });
  afterAll(async () => {
    reminderConcurrency.limit = defaultLimit;
    await t?.close();
  });

  const board = async (limit: number, query = '') => {
    reminderConcurrency.limit = limit;
    const res = await api(t.app, viewer).get(`/nhac-han?ngay=${NGAY}${query}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { muc: { loai: string; duAnId: string; moTa: string; khoa: string }[]; tongHop: unknown };
  };

  it('GL-8g: cả bảng chạy song song ra đúng từng mục, đúng thứ tự như chạy tuần tự', async () => {
    const sequential = await board(1);
    const parallel = await board(defaultLimit);
    expect(defaultLimit).toBeGreaterThan(1);
    expect(parallel).toEqual(sequential);
    const mine = parallel.muc.filter((i) => projects.includes(i.duAnId));
    expect(mine.filter((i) => i.loai === 'BAO_LANH')).toHaveLength(3);
    const schedule = mine.filter((i) => i.loai === 'TIEN_DO');
    expect(schedule).toHaveLength(6);
    // Sáu mục cùng hạn: thứ tự giữa chúng do thứ tự bản tiến độ quyết định, và đã khớp cách chạy tuần tự ở phép so bên trên.
    expect(schedule.map((i) => i.moTa.match(/GL-8g (\d\.\d)/)?.[1]).sort()).toEqual(['0.1', '0.2', '1.1', '1.2', '2.1', '2.2']);
    expect(schedule.some((i) => i.moTa.includes('rỗng'))).toBe(false);
    expect(mine.filter((i) => i.loai === 'CHI_PHI').map((i) => i.duAnId).sort()).toEqual([projects[0], projects[2]].sort());
  });

  it('GL-8g: lọc theo dự án và loại vẫn khớp; số tiền giữ lại cho trung tâm điều hành (M22-1) không đổi', async () => {
    for (const query of [`&duAnId=${projects[2]}`, '&loai=TIEN_DO,CHI_PHI', '&loai=THANH_TOAN']) {
      expect(await board(defaultLimit, query), query).toEqual(await board(1, query));
    }
    const service = t.app.get(ReminderCenterService);
    const me = await loadUserContext(t.prisma, viewer.id);
    reminderConcurrency.limit = 1;
    const sequential = await service.board(me!, day(NGAY), undefined, undefined, { giuSoTien: true });
    reminderConcurrency.limit = defaultLimit;
    const parallel = await service.board(me!, day(NGAY), undefined, undefined, { giuSoTien: true });
    expect(parallel).toEqual(sequential);
>>>>>>> viec-GL-8g
  });
});
