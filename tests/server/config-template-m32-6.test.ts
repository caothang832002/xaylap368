// M32-6 (docs/67 mục 6.6, 6.8; kiểm thử bắt buộc M32 số 11, 17): API đọc quy ước mã công trình cho form dự án — người lập dự án đọc được
// (để ô mã cảnh báo ngay khi gõ), không lộ danh sách dự án; người không có quyền và tài khoản ngoài bị chặn. Dữ liệu đều là giả lập.
// Bài này chỉ ĐỌC cấu hình maCongTrinh (tệp M32-5 chạy song song có đặt và trả về cấu hình đó), nên không kiểm giá trị cụ thể.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { issueToken } from '../../app/server/src/auth/token.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('M32-6: GET /cau-hinh/ma-cong-trinh/quy-uoc', () => {
  let t: TestApp;
  let projectEditor: TestUser;
  let admin: TestUser;
  let plain: TestUser;
  let projectScoped: TestUser;
  let outsider: { id: string; token: string };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    projectEditor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    plain = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const p = await t.prisma.project.create({ data: { code: uniq('DA-M32-6'), name: 'Dự án giả lập M32-6' } });
    projectScoped = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: p.id }]);
    const ext = await t.prisma.user.create({ data: { username: uniq('ngoai'), fullName: 'Tư vấn giả lập', passwordHash: 'x', external: true } });
    outsider = { id: ext.id, token: issueToken(ext.id) };
  });

  afterAll(async () => {
    await t?.close();
  });

  it('người có DU_AN_SUA toàn công ty và người cấu hình mẫu đọc được quy ước; không kèm danh sách dự án', async () => {
    for (const u of [projectEditor, admin]) {
      const res = await api(t.app, u).get('/cau-hinh/ma-cong-trinh/quy-uoc');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(['batBuoc', 'mauRegex', 'moTa', 'viDu']);
      expect(res.body).not.toHaveProperty('duAnChuaTheoQuyUoc');
    }
  });

  it('bài 17: người không có quyền, quyền chỉ ở một dự án, tài khoản ngoài bị chặn', async () => {
    expect((await api(t.app, plain).get('/cau-hinh/ma-cong-trinh/quy-uoc')).status).toBe(403);
    expect((await api(t.app, projectScoped).get('/cau-hinh/ma-cong-trinh/quy-uoc')).status).toBe(403);
    expect((await api(t.app, outsider).get('/cau-hinh/ma-cong-trinh/quy-uoc')).status).toBe(403);
  });
});
