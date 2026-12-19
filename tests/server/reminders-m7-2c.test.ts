// M7-2c (docs/53 mục 4.6, docs/46 mục M7): nhắc quá hạn bước đánh giá KPI cá nhân đọc chung một lần cho mọi bộ.
// - Người nhận không đổi: đúng bằng người tính riêng từng bộ (nhân viên, quản lý hoặc người thay, người duyệt, người được ủy quyền).
// - Số lần đọc vai trò, ủy quyền, phiên duyệt, nhân viên không tăng theo số bộ quá hạn. Dữ liệu giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { approvalWaitersOf, kpiReviewReminders } from '../../app/server/src/kpi/kpi-review.js';
import type { PrismaService } from '../../app/server/src/prisma/prisma.service.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M7-2c: nhắc đánh giá KPI cá nhân không đọc lặp theo từng bộ (PostgreSQL)', () => {
  let t: TestApp;
  let head: TestUser;
  let mid: TestUser;
  let stand: TestUser;
  let deleg: TestUser;
  let other: TestUser;
  let hr: TestUser;
  const staff: TestUser[] = [];
  const cards: string[] = [];
  const AT = new Date('2026-10-20T02:00:00Z'); // quá hạn cả ba bước của kỳ tháng 9 (hạn mặc định 5, 10, 15 ngày)
  const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

  const post = async (user: TestUser, url: string, body?: object) => {
    const res = await api(t.app, user).post(url, body);
    expect(res.status, `${url}: ${JSON.stringify(res.body)}`).toBe(201);
    return res.body;
  };

  /** Prisma đếm số lần gọi theo bảng và lệnh; cấu hình KPI luôn là mặc định để không phụ thuộc tệp kiểm thử khác đang sửa cấu hình. */
  function counting() {
    const counts = new Map<string, number>();
    const prisma = new Proxy(t.prisma, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof prop !== 'string' || prop.startsWith('$') || typeof value !== 'object' || value === null) return value;
        return new Proxy(value as object, {
          get(model, op) {
            const fn = Reflect.get(model, op);
            if (typeof fn !== 'function') return fn;
            return (...args: unknown[]) => {
              counts.set(`${prop}.${String(op)}`, (counts.get(`${prop}.${String(op)}`) ?? 0) + 1);
              if (prop === 'appSetting' && (args[0] as { where?: { key?: string } })?.where?.key === 'kpiCaNhan') return Promise.resolve(null);
              return fn.apply(model, args);
            };
          },
        });
      },
    }) as PrismaService;
    return { prisma, counts };
  }

  const run = async (user: TestUser) => {
    const { prisma, counts } = counting();
    const items = await kpiReviewReminders(prisma, (await loadUserContext(t.prisma, user.id))!, AT);
    return { keys: items.filter((i) => cards.includes(i.id)).map((i) => `${cards.indexOf(i.id)}:${i.khoaId.split(':')[3]}`).sort(), items, counts };
  };

  beforeAll(async () => {
    t = await createTestApp();
    await t.prisma.appSetting.deleteMany({ where: { key: 'kpiCaNhan' } });
    for (let i = 0; i < 5; i++) staff.push(await createUser(t.prisma, []));
    [mid, stand, deleg, other] = await Promise.all([1, 2, 3, 4].map(() => createUser(t.prisma, [])));
    head = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId: null }]);
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PHG'), name: 'Phòng giả lập M7-2c', type: 'PHONG', validFrom: day('2026-01-01') } });
    const emp = (userId: string, fullName: string, extra: object = {}) => t.prisma.employee.create({ data: { code: uniq('NV'), fullName, orgUnitId: unit.id, userId, ...extra } });
    const headEmp = await emp(head.id, 'Trưởng đơn vị giả lập');
    await t.prisma.orgUnit.update({ where: { id: unit.id }, data: { headEmployeeId: headEmp.id } });
    const midEmp = await emp(mid.id, 'Quản lý giả lập');
    for (const [i, s] of staff.entries()) {
      const e = await emp(s.id, `Nhân viên giả lập số ${i}`, { managerId: midEmp.id });
      const card = await post(hr, '/chi-tieu/bo', { doiTuong: 'CA_NHAN', nhanVienId: e.id, loaiKy: 'THANG', tuNgay: '2026-09-01', denNgay: '2026-09-30' });
      const lines = await api(t.app, hr).put(`/chi-tieu/bo/${card.id}/dong`, { dong: [{ maChiTieu: 'VIEC_HOAN_THANH_KY', trongSoPhanVan: 10000, bac: [{ nguong: '0', diem: '10' }] }] });
      expect(lines.status, JSON.stringify(lines.body)).toBe(200);
      await post(hr, `/chi-tieu/bo/${card.id}/theo-doi`);
      await post(hr, `/chi-tieu/bo/${card.id}/chot`);
      cards.push(card.id);
    }
    // Bộ 0: chờ tự đánh giá. Bộ 1: chờ quản lý, có người được chỉ định thay. Bộ 2, 3, 4: chờ duyệt; bộ 4 mất phiên M14 (người duyệt dự kiến).
    for (const i of [1, 2, 3, 4]) await post(staff[i]!, `/chi-tieu/bo/${cards[i]}/tu-danh-gia`, { nhanXet: 'Tự đánh giá giả lập' });
    await post(hr, `/chi-tieu/bo/${cards[1]}/chi-dinh-quan-ly`, { nguoiId: stand.id, lyDo: 'Quản lý trực tiếp đi công tác dài ngày' });
    for (const i of [2, 3, 4]) await post(mid, `/chi-tieu/bo/${cards[i]}/quan-ly-danh-gia`, { nhanXet: 'Quản lý đánh giá giả lập' });
    await t.prisma.approvalRequest.updateMany({ where: { docType: 'KPI', docId: cards[4] }, data: { status: 'HUY' } });
    await post(head, '/uy-quyen', { nguoiDuocUyQuyenId: deleg.id, loaiChungTu: ['KPI'], tuLuc: new Date(Date.now() - 60_000).toISOString(), denLuc: new Date(Date.now() + 7 * 86_400_000).toISOString(), lyDo: 'Đi công tác (giả lập)' });
  }, 60_000);

  afterAll(async () => {
    await t?.close();
  });

  it('M7-2c: mỗi người chỉ nhận nhắc của bước mình phải làm, kể cả người thay và người được ủy quyền; khớp người tính riêng từng bộ', async () => {
    expect((await run(staff[0]!)).keys).toEqual(['0:TU_DANH_GIA']);
    expect((await run(staff[2]!)).keys).toEqual([]);
    expect((await run(mid)).keys).toEqual(['1:QUAN_LY_DANH_GIA']);
    expect((await run(stand)).keys).toEqual(['1:QUAN_LY_DANH_GIA']);
    expect((await run(head)).keys).toEqual(['2:DUYET', '3:DUYET', '4:DUYET']);
    expect((await run(deleg)).keys).toEqual(['2:DUYET', '3:DUYET']);
    expect((await run(other)).keys).toEqual([]);
    expect((await run(hr)).keys).toEqual([]);
    // Cùng kết quả với hàm tính người đang được chờ của từng bộ (dùng ở quyền xem bộ).
    for (const i of [2, 3, 4]) {
      const card = await t.prisma.kpiScorecard.findUniqueOrThrow({ where: { id: cards[i] }, select: { id: true, employeeId: true } });
      const waiters = await approvalWaitersOf(t.prisma, card);
      for (const u of [head, deleg, other, mid]) expect((await run(u)).keys.includes(`${i}:DUYET`), `bộ ${i}`).toBe(waiters.includes(u.id));
    }
    // Câu nhắc vẫn đúng tên nhân viên của từng bộ.
    const mine = (await run(head)).items.filter((x) => cards.includes(x.id));
    for (const i of [2, 3, 4]) expect(mine.find((x) => x.id === cards[i])!.moTa).toContain(`của Nhân viên giả lập số ${i} `);
    expect((await run(staff[0]!)).items.find((x) => x.id === cards[0])!.moTa).toContain('của bạn');
  });

  it('M7-2c: vai trò, ủy quyền, phiên duyệt chỉ đọc một lần dù có nhiều bộ chờ duyệt quá hạn', async () => {
    const { counts } = await run(head);
    expect(counts.get('roleAssignment.findMany')).toBe(1);
    expect(counts.get('approvalDelegation.findMany')).toBe(1);
    expect(counts.get('approvalRequest.findMany')).toBe(1);
    expect(counts.get('kpiPersonalReview.findMany')).toBe(1);
    expect(counts.get('approvalRequest.findFirst')).toBeUndefined(); // trước đây: mỗi bộ một lượt
    expect(counts.get('employee.findMany')).toBeLessThanOrEqual(2); // nhân viên và quản lý, mỗi loại một lượt
  });
});
