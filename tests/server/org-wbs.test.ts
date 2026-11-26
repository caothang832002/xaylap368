// ORG-03 (docs/40 mục 8, bài 10): khóa ổn định của hạng mục; lý trình cầu đường.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatChainage, parseChainage } from '../../app/server/src/wbs/chainage.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

describe('ORG-03: lý trình', () => {
  it('đọc và ghi lý trình dạng Km1+250', () => {
    expect(parseChainage('Km1+250')).toBe(1250);
    expect(parseChainage('km0+050')).toBe(50);
    expect(parseChainage(' KM12 + 5.6 ')).toBe(12005);
    expect(parseChainage('Km1+1250')).toBeNull();
    expect(parseChainage('1250')).toBeNull();
    expect(formatChainage(1250)).toBe('Km1+250');
    expect(formatChainage(50)).toBe('Km0+050');
  });
});

describe.skipIf(!hasDatabase)('ORG-03: hạng mục (WBS) với khóa ổn định', () => {
  let t: TestApp;
  let projectId: string;
  let editor: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cầu đường giả lập');
    editor = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  async function addNode(body: object) {
    const res = await api(t.app, editor).post(`/du-an/${projectId}/hang-muc`, body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; code: string; name: string };
  }

  it('ORG-03: đổi tên trụ không đổi khóa; hai cầu cùng có trụ T12 là hai cấu kiện riêng', async () => {
    const bridge1 = await addNode({ ma: 'CAU-1', ten: 'Cầu Sông Giả 1', loai: 'CAU', lyTrinhTu: 'Km1+200', lyTrinhDen: 'Km1+480' });
    const bridge2 = await addNode({ ma: 'CAU-2', ten: 'Cầu Sông Giả 2', loai: 'CAU', lyTrinhTu: 'Km3+100', lyTrinhDen: 'Km3+260' });
    const pier1 = await addNode({ nutChaId: bridge1.id, ma: 'T12', ten: 'Trụ T12', loai: 'TRU', lyTrinhTu: 'Km1+330' });
    const pier2 = await addNode({ nutChaId: bridge2.id, ma: 'T12', ten: 'Trụ T12', loai: 'TRU', lyTrinhTu: 'Km3+180' });

    // Hai trụ T12 là hai nút riêng, khóa khác nhau.
    expect(pier1.id).not.toBe(pier2.id);

    // Trong cùng một cầu không được trùng mã.
    await api(t.app, editor)
      .post(`/du-an/${projectId}/hang-muc`, { nutChaId: bridge1.id, ma: 'T12', ten: 'Trụ trùng', loai: 'TRU' })
      .expect(409);

    // Đổi tên và mã hiển thị: khóa giữ nguyên, có lưu vết.
    const renamed = await api(t.app, editor)
      .patch(`/hang-muc/${pier1.id}`, { ten: 'Trụ T12 (đổi tên theo hồ sơ thiết kế)', ma: 'T12A' })
      .expect(200);
    expect(renamed.body.id).toBe(pier1.id);
    expect(renamed.body.name).toBe('Trụ T12 (đổi tên theo hồ sơ thiết kế)');

    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'WbsNode', entityId: pier1.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0].before).toMatchObject({ name: 'Trụ T12' });

    // Cây trả về đúng cấu trúc và lý trình.
    const tree = await api(t.app, editor).get(`/du-an/${projectId}/hang-muc`).expect(200);
    const cau1 = tree.body.find((n: { id: string }) => n.id === bridge1.id);
    expect(cau1.lyTrinh).toBe('Km1+200 – Km1+480');
    expect(cau1.children.map((c: { id: string }) => c.id)).toEqual([pier1.id]);
    expect(cau1.children[0].lyTrinh).toBe('Km1+330');
  });

  it('ORG-03: chỉ huy trưởng xem được cây hạng mục nhưng không sửa được', async () => {
    const cht = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    await api(t.app, cht).get(`/du-an/${projectId}/hang-muc`).expect(200);
    await api(t.app, cht).post(`/du-an/${projectId}/hang-muc`, { ma: 'X', ten: 'X', loai: 'KHAC' }).expect(403);
  });
});
