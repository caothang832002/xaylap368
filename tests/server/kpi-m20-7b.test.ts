// M20-7b (docs/53 mục 6.3): danh sách người để phòng nhân sự chỉ định người đánh giá thay — chỉ người có KPI_CA_NHAN_CAU_HINH; chỉ tài
// khoản nội bộ đang hoạt động; chỉ mã và họ tên. Tài khoản ngoài và người thường không gọi được.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M20-7b: API người đánh giá thay (PostgreSQL)', () => {
  let t: TestApp;
  let hr: TestUser;
  let staff: TestUser;
  let outsider: TestUser;
  let inactive: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    hr = await createUser(t.prisma, [{ role: 'PHONG_NHAN_SU', projectId: null }]);
    staff = await createUser(t.prisma, []);
    outsider = await createUser(t.prisma, []);
    inactive = await createUser(t.prisma, []);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    await t.prisma.user.update({ where: { id: inactive.id }, data: { active: false } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('phòng nhân sự lấy được danh sách nội bộ đang hoạt động (chỉ id, họ tên); người thường và tài khoản ngoài bị chặn', async () => {
    const res = await api(t.app, hr).get('/chi-tieu/ca-nhan/nguoi-danh-gia-thay');
    expect(res.status).toBe(200);
    const ids = (res.body as { id: string; hoTen: string }[]).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining([hr.id, staff.id]));
    expect(ids).not.toContain(outsider.id);
    expect(ids).not.toContain(inactive.id);
    expect(Object.keys((res.body as object[])[0]!).sort()).toEqual(['hoTen', 'id']);
    expect((await api(t.app, staff).get('/chi-tieu/ca-nhan/nguoi-danh-gia-thay')).status).toBe(403);
    expect((await api(t.app, outsider).get('/chi-tieu/ca-nhan/nguoi-danh-gia-thay')).status).toBe(403);
  });
});
