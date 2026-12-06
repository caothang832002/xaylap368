// M32-3 (docs/67 mục 3.2, 4.2; kiểm thử bắt buộc M32 số 7, 8 phần DON_VI/KHU_VUC, số 17 phần tổ chức): khu vực, đội thi công; vai trò gán
// theo khu vực mở rộng phạm vi dự án lúc nạp UserContext; người duyệt theo khu vực; bốn vai trò mới; điều kiện bậc KHU_VUC và DON_VI theo đơn
// vị cha; bộ lọc khu vực ở API. Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conditionMatches, holdsLevel, policyProblems, selectTier, type DocValues, type LevelSpec, type TierSpec } from '../../app/server/src/approvals/approval-calc.js';
import { activeRoleAssignments, docValuesFor } from '../../app/server/src/approvals/approval-service.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { loadUserContext } from '../../app/server/src/auth/auth.guard.js';
import { treeProblem } from '../../app/server/src/org/org-units.controller.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const values = (extra: Partial<DocValues>): DocValues => ({ amount: 1n, contractValue: null, days: null, fundingSource: null, unitId: null, ...extra });

describe('M32-3: hàm thuần — điều kiện bậc, cây tổ chức, quyền bốn vai trò mới', () => {
  it('bài 8 (DON_VI, KHU_VUC): DON_VI so cả đơn vị cha; KHU_VUC so khu vực của dự án; điều kiện rỗng bị từ chối', () => {
    const v = values({ unitId: 'D03', unitAncestors: ['D03', 'BAC', 'CTY'], regionUnitId: 'BAC' });
    expect(conditionMatches({ loai: 'DON_VI', thuoc: ['BAC'] }, v)).toBe(true);
    expect(conditionMatches({ loai: 'DON_VI', thuoc: ['D03'] }, v)).toBe(true);
    expect(conditionMatches({ loai: 'DON_VI', thuoc: ['NAM'] }, v)).toBe(false);
    // Phiên cũ không có unitAncestors: chỉ so unitId như trước.
    expect(conditionMatches({ loai: 'DON_VI', thuoc: ['BAC'] }, values({ unitId: 'D03' }))).toBe(false);
    expect(conditionMatches({ loai: 'KHU_VUC', thuoc: ['BAC'] }, v)).toBe(true);
    expect(conditionMatches({ loai: 'KHU_VUC', thuoc: ['NAM'] }, v)).toBe(false);
    expect(conditionMatches({ loai: 'KHU_VUC', thuoc: ['BAC'] }, values({}))).toBe(false);
    const level: LevelSpec = { cap: 1, vaiTro: ['GIAM_DOC_DU_AN'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 };
    const tiers: TierSpec[] = [{ bac: 1, dieuKien: [{ loai: 'KHU_VUC', thuoc: ['BAC'] }], cap: [level] }, { bac: 2, dieuKien: [], cap: [level] }];
    expect(selectTier(tiers, v)?.bac).toBe(1);
    expect(selectTier(tiers, values({ regionUnitId: 'NAM' }))?.bac).toBe(2);
    expect(policyProblems([{ bac: 1, dieuKien: [{ loai: 'KHU_VUC', thuoc: [] }], cap: [level] }, { bac: 2, dieuKien: [], cap: [level] }])).toContain('Bậc 1: điều kiện khu vực phải chọn ít nhất một giá trị.');
  });

  it('cây tổ chức: đội thuộc khu vực; khu vực thuộc pháp nhân hoặc chi nhánh', () => {
    expect(treeProblem('DOI_THI_CONG', { type: 'KHU_VUC' })).toBeNull();
    expect(treeProblem('DOI_THI_CONG', { type: 'PHAP_NHAN' })).toContain('thuộc một khu vực');
    expect(treeProblem('DOI_THI_CONG', null)).toContain('thuộc một khu vực');
    expect(treeProblem('KHU_VUC', { type: 'CHI_NHANH' })).toBeNull();
    expect(treeProblem('KHU_VUC', { type: 'PHONG' })).toContain('pháp nhân hoặc chi nhánh');
    expect(treeProblem('PHONG', null)).toBeNull();
  });

  it('mục 4.2 điểm 7, mục 11 điểm 6: quyền mặc định bốn vai trò mới', () => {
    expect([...ROLE_PERMISSIONS.PHO_GIAM_DOC_KHU_VUC].sort()).toEqual([...ROLE_PERMISSIONS.GIAM_DOC_DU_AN].sort());
    const tt = ROLE_PERMISSIONS.PHO_GIAM_DOC_THUONG_TRUC;
    for (const p of ROLE_PERMISSIONS.GIAM_DOC_DU_AN) if (!['HAN_MUC_DUYET', 'UY_QUYEN_QUAN_LY', 'KY_QUAN_TRI_MO'].includes(p)) expect(tt).toContain(p);
    for (const p of ['GIAO_VIEC_XEM_TOAN_CONG_TY', 'CUOC_HOP_XEM_TOAN_CONG_TY', 'BAO_CAO_XEM_TAT_CA', 'DAU_THAU_XEM'] as const) expect(tt).toContain(p);
    // Dữ liệu riêng tư, nhạy cảm của Ban giám đốc không chuyển cho PGĐ thường trực.
    for (const p of ['SU_CO_NHAY_CAM_XEM', 'NHAT_KY_TRUY_CAP_XEM', 'LUONG_XEM', 'NHAN_SU_HO_SO_XEM', 'KHO_HO_SO_XEM_HAN_CHE'] as const) {
      if (!ROLE_PERMISSIONS.GIAM_DOC_DU_AN.includes(p)) expect(tt).not.toContain(p);
    }
    expect(tt).not.toContain('SU_CO_NHAY_CAM_XEM');
    for (const p of ['HAN_MUC_DUYET', 'UY_QUYEN_QUAN_LY', 'KY_QUAN_TRI_MO'] as const) expect(tt).not.toContain(p);
    const bdh = ROLE_PERMISSIONS.BAN_DIEU_HANH_KV;
    for (const p of ['DU_AN_XEM', 'KHO_XEM', 'DON_MUA_XEM', 'SAN_LUONG_XEM', 'VAT_TU_DE_XUAT_DUYET', 'UY_QUYEN_LAP', 'GIAO_VIEC'] as const) expect(bdh).toContain(p);
    for (const p of ['KHO_XEM_GIA', 'DONG_TIEN_XEM', 'HOP_DONG_SUA', 'HAN_MUC_DUYET'] as const) expect(bdh).not.toContain(p);
    const pth = ROLE_PERMISSIONS.PHONG_TONG_HOP;
    for (const role of ['PHONG_HOP_DONG', 'PHONG_VAT_TU', 'PHONG_KE_HOACH'] as const) for (const p of ROLE_PERMISSIONS[role]) expect(pth).toContain(p);
    expect(pth).not.toContain('LUONG_XEM');
  });
});

describe.skipIf(!hasDatabase)('M32-3: khu vực và phạm vi dữ liệu (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let bdh: TestUser;
  let pgdBac: TestUser;
  let pgdNam: TestUser;
  let outsider: TestUser;
  const unit = { root: '', bac: '', nam: '', d03: '', phong: '' };
  const project = { p1: '', p2: '', p3: '', p4: '' };

  const call = async (method: 'get' | 'post' | 'put', user: TestUser, url: string, body: object | undefined, status: number) => {
    const res = method === 'get' ? await api(t.app, user).get(url) : await api(t.app, user)[method](url, body);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  };
  const projectIdsSeen = async (u: TestUser, query = '') => ((await call('get', u, `/du-an${query}`, undefined, 200)) as { id: string }[]).map((p) => p.id);
  const newUnit = async (type: string, parentId: string | null) => (await t.prisma.orgUnit.create({ data: { code: uniq('DV'), name: `Đơn vị giả lập ${type}`, type: type as never, parentId, validFrom: new Date('2020-01-01') } })).id;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    bdh = await createUser(t.prisma, []);
    pgdBac = await createUser(t.prisma, []);
    pgdNam = await createUser(t.prisma, []);
    unit.root = await newUnit('PHAP_NHAN', null);
    unit.bac = await newUnit('KHU_VUC', unit.root);
    unit.nam = await newUnit('KHU_VUC', unit.root);
    unit.d03 = await newUnit('DOI_THI_CONG', unit.bac);
    unit.phong = await newUnit('PHONG', unit.root);
    project.p1 = await createProject(t.prisma, 'Dự án giả lập khu vực Bắc');
    project.p2 = await createProject(t.prisma, 'Dự án giả lập đội D03');
    project.p3 = await createProject(t.prisma, 'Dự án giả lập khu vực Nam');
    project.p4 = await createProject(t.prisma, 'Dự án giả lập chưa gắn khu vực');
    const ext = await t.prisma.user.create({ data: { username: uniq('ngoai'), fullName: 'Tư vấn giả lập', passwordHash: 'x', external: true, roles: { create: [{ role: 'TU_VAN_GIAM_SAT', projectId: project.p1 }] } } });
    outsider = { id: ext.id, token: issueToken(ext.id) };
  });

  afterAll(async () => {
    await t?.close();
  });

  it('tạo đơn vị: đội phải thuộc khu vực, khu vực thuộc pháp nhân/chi nhánh (API)', async () => {
    const day = '2026-01-01';
    await call('post', admin, '/don-vi', { ma: uniq('D'), ten: 'Đội sai chỗ', loai: 'DOI_THI_CONG', donViChaId: unit.root, hieuLucTu: day }, 400);
    await call('post', admin, '/don-vi', { ma: uniq('K'), ten: 'Khu vực sai chỗ', loai: 'KHU_VUC', donViChaId: unit.phong, hieuLucTu: day }, 400);
    const ok = await call('post', admin, '/don-vi', { ma: uniq('D'), ten: 'Đội giả lập', loai: 'DOI_THI_CONG', donViChaId: unit.nam, hieuLucTu: day }, 201);
    expect(ok.type).toBe('DOI_THI_CONG');
  });

  it('gắn dự án vào khu vực/đội: đội phải thuộc khu vực; chỉ chọn đội thì lấy khu vực cha; đổi cần lý do và ghi AuditLog', async () => {
    await call('put', admin, `/du-an/${project.p1}/khu-vuc`, { khuVucId: unit.bac }, 200);
    await call('put', admin, `/du-an/${project.p2}/khu-vuc`, { khuVucId: unit.nam, doiId: unit.d03 }, 400);
    await call('put', admin, `/du-an/${project.p2}/khu-vuc`, { khuVucId: unit.phong }, 400);
    const p2 = await call('put', admin, `/du-an/${project.p2}/khu-vuc`, { khuVucId: null, doiId: unit.d03 }, 200);
    expect(p2).toMatchObject({ regionUnitId: unit.bac, teamUnitId: unit.d03, daDoi: true });
    await call('put', admin, `/du-an/${project.p3}/khu-vuc`, { khuVucId: unit.bac }, 200);
    await call('put', admin, `/du-an/${project.p3}/khu-vuc`, { khuVucId: unit.nam }, 400); // đổi mà không có lý do
    await call('put', admin, `/du-an/${project.p3}/khu-vuc`, { khuVucId: unit.nam, lyDo: 'Chuyển dự án sang khu vực Nam (giả lập)' }, 200);
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'Project', entityId: project.p3, action: 'DOI_KHU_VUC' }, orderBy: { at: 'desc' } });
    expect(audit?.after).toMatchObject({ khuVucId: unit.nam, lyDo: 'Chuyển dự án sang khu vực Nam (giả lập)' });
    expect(audit?.before).toMatchObject({ khuVucId: unit.bac });
    // Chưa gắn khu vực: có trong danh sách cho quản trị.
    const unassigned = (await call('get', admin, '/du-an-chua-gan-khu-vuc', undefined, 200)) as { id: string }[];
    expect(unassigned.map((p) => p.id)).toContain(project.p4);
    expect(unassigned.map((p) => p.id)).not.toContain(project.p1);
    // Dự án của khu vực Bắc gồm cả dự án của đội thuộc Bắc.
    const ofBac = await call('get', admin, `/don-vi/${unit.bac}/du-an`, undefined, 200);
    expect(ofBac.duAn.map((p: { id: string }) => p.id).sort()).toEqual([project.p1, project.p2].sort());
  });

  it('gán vai trò theo đơn vị: chỉ khu vực hoặc đội; không cùng dự án; không cho tài khoản ngoài', async () => {
    await call('post', admin, `/nguoi-dung/${bdh.id}/vai-tro`, { vaiTro: 'BAN_DIEU_HANH_KV', duAnId: null, donViId: unit.phong }, 400);
    await call('post', admin, `/nguoi-dung/${bdh.id}/vai-tro`, { vaiTro: 'BAN_DIEU_HANH_KV', duAnId: project.p1, donViId: unit.bac }, 400);
    await call('post', admin, `/nguoi-dung/${outsider.id}/vai-tro`, { vaiTro: 'TU_VAN_GIAM_SAT', duAnId: null, donViId: unit.bac }, 400);
    const a = await call('post', admin, `/nguoi-dung/${bdh.id}/vai-tro`, { vaiTro: 'BAN_DIEU_HANH_KV', duAnId: null, donViId: unit.bac }, 201);
    expect(a).toMatchObject({ orgUnitId: unit.bac, projectId: null });
    await call('post', admin, `/nguoi-dung/${pgdBac.id}/vai-tro`, { vaiTro: 'PHO_GIAM_DOC_KHU_VUC', duAnId: null, donViId: unit.bac }, 201);
    await call('post', admin, `/nguoi-dung/${pgdNam.id}/vai-tro`, { vaiTro: 'PHO_GIAM_DOC_KHU_VUC', duAnId: null, donViId: unit.nam }, 201);
    // CHECK ở CSDL: không cùng có projectId và orgUnitId.
    await expect(t.prisma.roleAssignment.create({ data: { userId: bdh.id, role: 'BAN_DIEU_HANH_KV', projectId: project.p1, orgUnitId: unit.bac } })).rejects.toThrow();
  });

  it('bài 7: BĐH khu vực Bắc thấy dự án gắn Bắc và đội thuộc Bắc, không thấy Nam hay chưa gắn; gắn thêm thì yêu cầu kế tiếp thấy', async () => {
    const seen = await projectIdsSeen(bdh);
    expect(seen).toEqual(expect.arrayContaining([project.p1, project.p2]));
    expect(seen).not.toContain(project.p3);
    expect(seen).not.toContain(project.p4);
    // Không bị coi là vai trò toàn công ty.
    const ctx = await loadUserContext(t.prisma, bdh.id);
    expect(ctx!.roles.every((r) => r.projectId !== null)).toBe(true);
    await call('get', bdh, `/du-an/${project.p3}`, undefined, 404);
    await call('put', admin, `/du-an/${project.p4}/khu-vuc`, { khuVucId: unit.bac }, 200);
    expect(await projectIdsSeen(bdh)).toContain(project.p4);
    await call('get', bdh, `/du-an/${project.p4}`, undefined, 200);
    // Đơn vị hết hiệu lực: không còn mở rộng.
    await t.prisma.orgUnit.update({ where: { id: unit.bac }, data: { validTo: new Date('2021-01-01') } });
    expect(await projectIdsSeen(bdh)).not.toContain(project.p1);
    await t.prisma.orgUnit.update({ where: { id: unit.bac }, data: { validTo: null } });
    // Người không thể sửa cây tổ chức thì không gắn được.
    await call('put', bdh, `/du-an/${project.p4}/khu-vuc`, { khuVucId: unit.nam, lyDo: 'x' }, 403);
  });

  it('bài 7 (duyệt): cấp THEO_DU_AN vai trò PGĐ khu vực nhận đúng PGĐ của khu vực dự án; cấp TOAN_CONG_TY không nhận gán theo khu vực', async () => {
    const roles = await activeRoleAssignments(t.prisma);
    const level: LevelSpec = { cap: 1, vaiTro: ['PHO_GIAM_DOC_KHU_VUC'], phamVi: 'THEO_DU_AN', cach: 'MOT_NGUOI', soGioNhac: 24 };
    expect(holdsLevel(level, pgdBac.id, project.p1, roles)).toBe(true);
    expect(holdsLevel(level, pgdBac.id, project.p2, roles)).toBe(true);
    expect(holdsLevel(level, pgdNam.id, project.p1, roles)).toBe(false);
    expect(holdsLevel(level, pgdNam.id, project.p3, roles)).toBe(true);
    expect(holdsLevel({ ...level, phamVi: 'TOAN_CONG_TY' }, pgdBac.id, project.p1, roles)).toBe(false);
    expect(roles.some((r) => r.userId === pgdBac.id && r.projectId === null)).toBe(false);
  });

  it('bài 8: giá trị chứng từ lấy đơn vị = đội ?? khu vực, kèm đơn vị cha; điều kiện DON_VI theo khu vực đúng với dự án của đội', async () => {
    const v = await docValuesFor(t.prisma, { projectId: project.p2, contractId: null, amount: 1n, days: null }, new Date());
    expect(v.unitId).toBe(unit.d03);
    expect(v.regionUnitId).toBe(unit.bac);
    expect(v.unitAncestors).toEqual([unit.d03, unit.bac, unit.root]);
    expect(conditionMatches({ loai: 'DON_VI', thuoc: [unit.bac] }, v)).toBe(true);
    expect(conditionMatches({ loai: 'KHU_VUC', thuoc: [unit.nam] }, v)).toBe(false);
    const none = await docValuesFor(t.prisma, { projectId: null, contractId: null, amount: 1n, days: null }, new Date());
    expect(none.unitId).toBeNull();
  });

  it('bộ lọc Khu vực, Đội ở API: chỉ thu hẹp trong phạm vi người xem; mã sai thì 400', async () => {
    const byBac = await projectIdsSeen(admin, `?khuVucId=${unit.bac}`);
    expect(byBac).toEqual(expect.arrayContaining([project.p1, project.p2, project.p4]));
    expect(byBac).not.toContain(project.p3);
    expect(await projectIdsSeen(admin, `?khuVucId=${unit.bac}&doiId=${unit.d03}`)).toEqual([project.p2]);
    // BĐH Bắc lọc khu vực Nam: không thấy gì thêm (không cấp quyền).
    expect(await projectIdsSeen(bdh, `?khuVucId=${unit.nam}`)).toEqual([]);
    await call('get', admin, '/du-an?khuVucId=khong-phai-uuid', undefined, 400);
    const inbox = await call('get', admin, `/cho-toi-duyet?khuVucId=${unit.nam}`, undefined, 200);
    expect(inbox.muc.every((m: { duAnId: string | null }) => m.duAnId === project.p3)).toBe(true);
    await call('get', admin, '/cho-toi-duyet?doiId=sai', undefined, 400);
  });

  it('bài 17 (tổ chức): tài khoản ngoài không gọi được API tổ chức', async () => {
    await call('get', outsider, '/du-an-chua-gan-khu-vuc', undefined, 403);
    await call('put', outsider, `/du-an/${project.p1}/khu-vuc`, { khuVucId: unit.bac }, 403);
    await call('get', outsider, `/don-vi/${unit.bac}/du-an`, undefined, 403);
  });
});
