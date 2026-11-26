// IAM-01 (bản tối thiểu M8), docs/40 mục 5: phạm vi theo dự án chặn ở máy chủ qua lớp lọc dùng chung.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../app/server/src/auth/password.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('IAM-01: phạm vi theo dự án (máy chủ)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let chtA: TestUser;
  let director: TestUser;
  let admin: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án A giả lập');
    projectB = await createProject(t.prisma, 'Dự án B giả lập');
    chtA = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('IAM-01: đăng nhập đúng mật khẩu nhận mã thông báo dùng được; sai mật khẩu bị từ chối', async () => {
    const username = `dang-nhap-${projectA.slice(0, 8)}`;
    await t.prisma.user.create({
      data: {
        username,
        fullName: 'Người dùng đăng nhập',
        passwordHash: await hashPassword('mat-khau-gia-lap'),
        roles: { create: { role: 'CHI_HUY_TRUONG', projectId: projectA } },
      },
    });
    await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'sai' }).expect(401);
    const res = await api(t.app).post('/dang-nhap', { tenDangNhap: username, matKhau: 'mat-khau-gia-lap' }).expect(200);
    const me = await api(t.app, { id: '', token: res.body.token }).get('/toi').expect(200);
    expect(me.body.vaiTro[0]).toMatchObject({ vaiTro: 'CHI_HUY_TRUONG', duAnId: projectA });
  });

  it('IAM-01: chưa đăng nhập thì bị từ chối (401)', async () => {
    const res = await api(t.app).get('/du-an').expect(401);
    expect(res.body.message).toMatch(/Chưa đăng nhập/);
  });

  it('IAM-01 / T01: chỉ huy trưởng dự án A chỉ thấy dự án A trong danh sách', async () => {
    const res = await api(t.app, chtA).get('/du-an').expect(200);
    const ids = res.body.map((p: { id: string }) => p.id);
    expect(ids).toContain(projectA);
    expect(ids).not.toContain(projectB);
  });

  it('IAM-01 / T01: chỉ huy trưởng dự án A gọi thẳng API dự án B nhận 404', async () => {
    await api(t.app, chtA).get(`/du-an/${projectA}`).expect(200);
    await api(t.app, chtA).get(`/du-an/${projectB}`).expect(404);
  });

  it('IAM-01: ban giám đốc (vai trò toàn công ty) xem được mọi dự án', async () => {
    const res = await api(t.app, director).get('/du-an').expect(200);
    const ids = res.body.map((p: { id: string }) => p.id);
    expect(ids).toEqual(expect.arrayContaining([projectA, projectB]));
  });

  it('IAM-01: lớp lọc chặn ghi dữ liệu vào dự án ngoài phạm vi', async () => {
    const ctx = {
      userId: chtA.id,
      username: 'cht-a',
      fullName: 'CHT A',
      roles: [{ role: 'CHI_HUY_TRUONG' as const, projectId: projectA }],
      grants: [],
    };
    const scoped = t.prisma.forUser(ctx);
    await expect(
      scoped.auditLog.create({
        data: { entityType: 'ThuNghiem', entityId: 'x', action: 'TAO', projectId: projectB },
      }),
    ).rejects.toThrow(/không có quyền/);
    // Cập nhật dự án ngoài phạm vi: không tìm thấy bản ghi (bị lọc), không sửa được.
    await expect(scoped.project.update({ where: { id: projectB }, data: { name: 'Sửa trái phép' } })).rejects.toThrow();
    const b = await t.prisma.project.findUnique({ where: { id: projectB } });
    expect(b?.name).toBe('Dự án B giả lập');
  });

  it('IAM-01: lớp lọc chặn lấy kèm dự án từ bảng không lọc (tránh lọt qua include)', async () => {
    const ctx = {
      userId: chtA.id,
      username: 'cht-a',
      fullName: 'CHT A',
      roles: [{ role: 'CHI_HUY_TRUONG' as const, projectId: projectA }],
      grants: [],
    };
    await expect(t.prisma.forUser(ctx).roleAssignment.findMany({ include: { project: true } })).rejects.toThrow(
      /lớp lọc phạm vi/,
    );
  });

  it('IAM-01: chỉ người có quyền quản trị người dùng mới gán được vai trò', async () => {
    await api(t.app, chtA).post(`/nguoi-dung/${chtA.id}/vai-tro`, { vaiTro: 'QUAN_TRI', duAnId: null }).expect(403);
    const res = await api(t.app, admin)
      .post(`/nguoi-dung/${chtA.id}/vai-tro`, { vaiTro: 'CHI_HUY_TRUONG', duAnId: projectB })
      .expect(201);
    expect(res.body.projectId).toBe(projectB);
    // Sau khi được giao thêm dự án B, chỉ huy trưởng thấy dự án B.
    await api(t.app, chtA).get(`/du-an/${projectB}`).expect(200);
  });
});
