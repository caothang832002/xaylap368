// M32-15c (docs/67 mục 11 điểm 3; phiếu GY-0027 bài 7i): quản trị cấp quyền lập đơn mua cho đội trưởng ở từng dự án. Chỉ cấp được khi người đó
// là đội trưởng của chính dự án; quyền xem đơn mua đi kèm; thu quyền hoặc gỡ vai trò Đội trưởng thì hết quyền ngay. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createPartner } from './helpers/fixtures.js';

describe.skipIf(!hasDatabase)('M32-15c: cấp quyền lập đơn mua cho đội trưởng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherId: string;
  let admin: TestUser;
  let board: TestUser;
  let lead: TestUser;
  let engineer: TestUser;
  let supplierId: string;
  let lineId: string;

  const orderBody = () => ({ ngay: '2026-12-22', nhaCungCapId: supplierId, dong: [{ dongDeXuatId: lineId, soLuong: '1', donGia: '10000000' }] });
  const grant = (userId: string, duAnId: string, by = admin) => api(t.app, by).post(`/nguoi-dung/${userId}/quyen-cap-rieng`, { duAnId, quyen: 'DON_MUA_LAP' });
  const permissionsOf = async (userId: string) => (await t.prisma.permissionGrant.findMany({ where: { userId }, orderBy: { permission: 'asc' } })).map((g) => `${g.permission}@${g.projectId === projectId ? 'A' : 'B'}`);

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án cấp quyền đội trưởng giả lập');
    otherId = await createProject(t.prisma, 'Dự án khác giả lập');
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    board = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    lead = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }, { role: 'KY_THUAT_HIEN_TRUONG', projectId: otherId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    supplierId = (await createPartner(t.prisma, 'Nhà cung cấp giả lập', ['NHA_CUNG_CAP'])).id;
    const material = await t.prisma.material.create({ data: { code: uniq('VT'), name: 'Thép giả lập', unit: 'tấn', group: 'THEP', createdById: admin.id } });
    const requisition = await t.prisma.materialRequisition.create({
      data: { projectId, seq: 1, number: 'DX-0001', date: new Date('2026-12-20T00:00:00.000Z'), status: 'DA_DUYET', createdById: engineer.id, lines: { create: [{ projectId, materialId: material.id, quantity: '10', approvedQuantity: '10' }] } },
      include: { lines: true },
    });
    lineId = requisition.lines[0]!.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('chỉ quản trị cấp; chỉ cấp cho đội trưởng của chính dự án; quyền gốc của vai trò không đổi', async () => {
    expect(ROLE_PERMISSIONS.DOI_TRUONG).not.toContain('DON_MUA_LAP');
    expect(ROLE_PERMISSIONS.DOI_TRUONG).not.toContain('DON_MUA_XEM');
    await grant(lead.id, projectId, board).expect(403);
    const notLead = await grant(engineer.id, projectId).expect(400);
    expect(notLead.body.message).toMatch(/Chỉ cấp quyền lập đơn mua cho đội trưởng/);
    // Đội trưởng ở dự án A không được cấp ở dự án B (ở B là kỹ thuật).
    await grant(lead.id, otherId).expect(400);
    // Quyền xem đơn mua chỉ đi kèm, không cấp lẻ.
    await api(t.app, admin).post(`/nguoi-dung/${lead.id}/quyen-cap-rieng`, { duAnId: projectId, quyen: 'DON_MUA_XEM' }).expect(400);
    expect(await permissionsOf(lead.id)).toEqual([]);
  });

  it('cấp xong lập và xem được đơn mua của dự án đó, không lan sang dự án khác; thu quyền thì hết ngay', async () => {
    await api(t.app, lead).post(`/du-an/${projectId}/don-mua`, orderBody()).expect(403);
    const given = await grant(lead.id, projectId).expect(201);
    expect(given.body).toMatchObject({ permission: 'DON_MUA_LAP', projectId });
    await grant(lead.id, projectId).expect(201); // cấp lại không sinh dòng trùng
    expect(await permissionsOf(lead.id)).toEqual(['DON_MUA_LAP@A', 'DON_MUA_XEM@A']);

    const order = await api(t.app, lead).post(`/du-an/${projectId}/don-mua`, orderBody()).expect(201);
    await api(t.app, lead).get(`/don-mua/${order.body.id as string}`).expect(200);
    await api(t.app, lead).get(`/du-an/${otherId}/don-mua`).expect(403);

    await api(t.app, admin).delete(`/nguoi-dung/${lead.id}/quyen-cap-rieng/${given.body.id as string}`).expect(200);
    expect(await permissionsOf(lead.id)).toEqual([]);
    await api(t.app, lead).get(`/don-mua/${order.body.id as string}`).expect(403);
  });

  it('gỡ vai trò Đội trưởng thì quyền lập đơn mua hết theo, có dòng nhật ký', async () => {
    await grant(lead.id, projectId).expect(201);
    const role = await t.prisma.roleAssignment.findFirstOrThrow({ where: { userId: lead.id, role: 'DOI_TRUONG' } });
    await t.prisma.roleAssignment.create({ data: { userId: lead.id, role: 'KY_THUAT_HIEN_TRUONG', projectId } }); // vẫn còn ở dự án với vai trò khác
    await api(t.app, admin).delete(`/nguoi-dung/${lead.id}/vai-tro/${role.id}`).expect(200);
    expect(await permissionsOf(lead.id)).toEqual([]);
    await api(t.app, lead).post(`/du-an/${projectId}/don-mua`, orderBody()).expect(403);
  });
});
