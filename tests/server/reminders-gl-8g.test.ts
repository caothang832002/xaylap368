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
  });
});
