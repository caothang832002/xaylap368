// M28-9b (docs/61 mục 3.1, 3.3, 3.9, 4.9, 5): kho hồ sơ — danh sách người cho ô chọn ở hộp Chỉ định người xem (`/kho-ho-so/nguoi-chon`)
// và Chia sẻ ra ngoài (`/kho-ho-so/nguoi-nhan-chia-se`) không đòi quyền quản lý người dùng nhưng chỉ trả người trong phạm vi, chỉ trả
// mã – họ tên – vai trò; quyền thư mục (`/kho-ho-so/thu-muc/:id/quyen`). Dữ liệu đều là giả lập.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INTERNAL_ROLES } from '../../app/server/src/doc-store/people.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY = 24 * 60 * 60 * 1000;
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}\n%%EOF`);

describe('M28-9b: vai trò nội bộ cho ô "vai trò được tải lên" (hàm thuần)', () => {
  it('docs/61 mục 3.1: bỏ bốn vai trò của tài khoản ngoài, có văn thư', () => {
    expect(INTERNAL_ROLES).toContain('VAN_THU');
    expect(INTERNAL_ROLES).toContain('BAN_GIAM_DOC');
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP']) expect(INTERNAL_ROLES).not.toContain(role);
  });
});

interface Person { id: string; hoTen: string; vaiTro: string[] }

describe.skipIf(!hasDatabase)('M28-9b: ô chọn người và quyền thư mục của kho hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let tag: string;
  let clerk: TestUser; // VAN_THU toàn công ty: KHO_HO_SO_QUAN_LY, KHO_HO_SO_CHIA_SE
  let contracts: TestUser; // PHONG_HOP_DONG: KHO_HO_SO_CHIA_SE, không quản lý kho
  let accountant: TestUser; // KE_TOAN: chỉ xem kho
  let projectEngineer: TestUser; // vai trò theo dự án khác
  let projectMember: TestUser; // vai trò theo dự án của tài liệu dự án
  let inactive: TestUser;
  let supervisor: TestUser; // tài khoản ngoài của dự án
  let expiredOutsider: TestUser; // tài khoản ngoài hết hạn mời
  let supplier: TestUser; // nhà cung cấp — không nhận chia sẻ kho
  let otherProjectOutsider: TestUser;
  let projectId: string;
  let otherProjectId: string;
  let folderId: string;
  let childId: string;
  let normalId: string;
  let limitedId: string;
  let secretId: string;
  let projectFolderId: string;

  const named = async (user: TestUser, label: string) => {
    await t.prisma.user.update({ where: { id: user.id }, data: { fullName: `${label} ${tag}` } });
  };
  const pick = async (user: TestUser, path: string, query: string) => {
    const res = await api(t.app, user).get(`${path}?${query}&q=${encodeURIComponent(tag)}`);
    return res;
  };

  beforeAll(async () => {
    t = await createTestApp();
    tag = uniq('gl');
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    contracts = await createUser(t.prisma, [{ role: 'PHONG_HOP_DONG', projectId: null }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    const project = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án giả lập M28-9b' });
    expect(project.status).toBe(201);
    projectId = project.body.id as string;
    const other = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án khác giả lập M28-9b' });
    otherProjectId = other.body.id as string;
    projectEngineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherProjectId }]);
    projectMember = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    inactive = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId: null }]);
    supervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    expiredOutsider = await createUser(t.prisma, [{ role: 'CHU_DAU_TU', projectId }]);
    supplier = await createUser(t.prisma, [{ role: 'NHA_CUNG_CAP', projectId }]);
    otherProjectOutsider = await createUser(t.prisma, [{ role: 'THAU_PHU', projectId: otherProjectId }]);
    await t.prisma.user.updateMany({ where: { id: { in: [supervisor.id, expiredOutsider.id, supplier.id, otherProjectOutsider.id] } }, data: { external: true } });
    await t.prisma.user.update({ where: { id: inactive.id }, data: { active: false } });
    await t.prisma.user.update({ where: { id: expiredOutsider.id }, data: { expiresAt: new Date(Date.now() - DAY) } });
    for (const [user, label] of [
      [clerk, 'Văn thư'], [contracts, 'Hợp đồng'], [accountant, 'Kế toán'], [projectEngineer, 'Kỹ thuật dự án khác'], [projectMember, 'Chỉ huy dự án'],
      [inactive, 'Đã nghỉ'], [supervisor, 'Tư vấn giám sát'], [expiredOutsider, 'Chủ đầu tư hết hạn'], [supplier, 'Nhà cung cấp'], [otherProjectOutsider, 'Thầu phụ dự án khác'],
    ] as const) await named(user, label);

    const folder = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Chọn người giả lập ${tag}` });
    expect(folder.status, JSON.stringify(folder.body)).toBe(201);
    folderId = folder.body.id as string;
    const child = await api(t.app, clerk).post('/kho-ho-so/thu-muc', { phamVi: 'CONG_TY', ten: `Con ${tag}`, chaId: folderId });
    expect(child.status, JSON.stringify(child.body)).toBe(201);
    childId = child.body.id as string;
    const put = async (name: string, doMat: string) => {
      const res = await api(t.app, clerk).upload('/kho-ho-so/tai-lieu', pdf(name), name, { thuMucId: folderId, ten: name, doMat });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      return res.body.id as string;
    };
    normalId = await put('thong-bao-giả-lap.pdf', 'BINH_THUONG');
    limitedId = await put('bao-cao-han-che-gia-lap.pdf', 'HAN_CHE');
    secretId = await put('nghi-quyet-mat-gia-lap.pdf', 'MAT');
    const projectFolder = await t.prisma.projectFolder.create({
      data: {
        scope: 'DU_AN', projectId, orgUnitId: null, templateCode: null, name: `Hồ sơ dự án giả lập ${tag}`, parentId: null, sortOrder: 0,
        kind: 'THUONG', collectKind: null, externalRoles: [], requiredPermission: null, externalUpload: false, createdById: admin.id,
      },
    });
    projectFolderId = projectFolder.id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 3.3, 5: chỉ định — người quản lý kho nhận người nội bộ còn hoạt động (không mình, không tài khoản ngoài), chỉ mã – họ tên – vai trò', async () => {
    const res = await pick(clerk, '/kho-ho-so/nguoi-chon', `taiLieuId=${normalId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const people = res.body as Person[];
    const ids = people.map((person) => person.id);
    expect(ids).toEqual(expect.arrayContaining([contracts.id, accountant.id, projectEngineer.id, projectMember.id]));
    for (const id of [clerk.id, inactive.id, supervisor.id, expiredOutsider.id, supplier.id, otherProjectOutsider.id]) expect(ids).not.toContain(id);
    const one = people.find((person) => person.id === accountant.id)!;
    expect(one).toEqual({ id: accountant.id, hoTen: `Kế toán ${tag}`, vaiTro: ['KE_TOAN'] });
    expect(Object.keys(one).sort()).toEqual(['hoTen', 'id', 'vaiTro']); // không tên đăng nhập, không liên lạc
    // Lọc theo họ tên ở máy chủ.
    const narrowed = await api(t.app, clerk).get(`/kho-ho-so/nguoi-chon?taiLieuId=${normalId}&q=${encodeURIComponent(`Kế toán ${tag}`)}`);
    expect((narrowed.body as Person[]).map((person) => person.id)).toEqual([accountant.id]);
    // Thư mục cũng chọn được người.
    const forFolder = await pick(clerk, '/kho-ho-so/nguoi-chon', `thuMucId=${folderId}`);
    expect(forFolder.status).toBe(200);
    expect((forFolder.body as Person[]).map((person) => person.id)).toContain(accountant.id);
  });

  it('docs/61 mục 4.9, 5: chỉ định — không có KHO_HO_SO_QUAN_LY → 403; tài liệu không xem được → 404; tài khoản ngoài bị chặn; thiếu tham số → 400', async () => {
    expect((await pick(contracts, '/kho-ho-so/nguoi-chon', `taiLieuId=${normalId}`)).status).toBe(403);
    expect((await pick(accountant, '/kho-ho-so/nguoi-chon', `taiLieuId=${normalId}`)).status).toBe(403);
    // Kế toán không xem được tài liệu MAT → như không có.
    expect((await pick(accountant, '/kho-ho-so/nguoi-chon', `taiLieuId=${secretId}`)).status).toBe(404);
    expect((await pick(supervisor, '/kho-ho-so/nguoi-chon', `taiLieuId=${normalId}`)).status).toBe(403);
    expect((await api(t.app, clerk).get('/kho-ho-so/nguoi-chon')).status).toBe(400);
    expect((await api(t.app, clerk).get(`/kho-ho-so/nguoi-chon?taiLieuId=${normalId}&thuMucId=${folderId}`)).status).toBe(400);
    // Danh sách người dùng của quản trị vẫn đòi quyền quản lý người dùng.
    expect((await api(t.app, clerk).get('/nguoi-dung')).status).toBe(403);
  });

  it('docs/61 mục 4.9: chỉ định ở thư mục dự án — chỉ người có vai trò ở dự án đó hoặc toàn công ty', async () => {
    const res = await pick(clerk, '/kho-ho-so/nguoi-chon', `thuMucId=${projectFolderId}`);
    // Văn thư toàn công ty có KHO_HO_SO_QUAN_LY toàn công ty, nên quản lý được nhánh dự án.
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = (res.body as Person[]).map((person) => person.id);
    expect(ids).toEqual(expect.arrayContaining([projectMember.id, accountant.id, contracts.id]));
    expect(ids).not.toContain(projectEngineer.id); // chỉ có vai trò ở dự án khác
    const member = (res.body as Person[]).find((person) => person.id === projectMember.id)!;
    expect(member.vaiTro).toEqual(['CHI_HUY_TRUONG']);
  });

  it('docs/61 mục 3.9, 4.9: chia sẻ — chỉ tài khoản ngoài còn hạn, vai trò TVGS, CĐT, thầu phụ; MAT trả rỗng; HAN_CHE cần quản lý kho', async () => {
    const res = await pick(contracts, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${normalId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const ids = (res.body as Person[]).map((person) => person.id);
    expect(ids).toEqual(expect.arrayContaining([supervisor.id, otherProjectOutsider.id]));
    for (const id of [expiredOutsider.id, supplier.id, accountant.id, clerk.id, contracts.id]) expect(ids).not.toContain(id);
    expect((res.body as Person[]).find((person) => person.id === supervisor.id)).toEqual({ id: supervisor.id, hoTen: `Tư vấn giám sát ${tag}`, vaiTro: ['TU_VAN_GIAM_SAT'] });
    // Tài liệu dự án: chỉ tài khoản ngoài của đúng dự án.
    const project = await pick(clerk, '/kho-ho-so/nguoi-nhan-chia-se', `thuMucId=${projectFolderId}`);
    expect(project.status, JSON.stringify(project.body)).toBe(200);
    const projectIds = (project.body as Person[]).map((person) => person.id);
    expect(projectIds).toContain(supervisor.id);
    expect(projectIds).not.toContain(otherProjectOutsider.id);
    // GY-0032: gõ tên đăng nhập cũng ra đúng người, vẫn chỉ trong phạm vi của tài liệu.
    const login = (await t.prisma.user.findUniqueOrThrow({ where: { id: supervisor.id } })).username;
    const byLogin = await api(t.app, clerk).get(`/kho-ho-so/nguoi-nhan-chia-se?thuMucId=${projectFolderId}&q=${encodeURIComponent(login)}`).expect(200);
    expect((byLogin.body as Person[]).map((person) => person.id)).toEqual([supervisor.id]);
    // MAT: không chia sẻ được → rỗng (người tạo xem được tài liệu).
    const secret = await pick(clerk, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${secretId}`);
    expect(secret.status).toBe(200);
    expect(secret.body).toEqual([]);
    // HAN_CHE: phòng hợp đồng (không quản lý kho) bị từ chối hoặc không thấy tài liệu; văn thư (quản lý) được.
    expect([403, 404]).toContain((await pick(contracts, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${limitedId}`)).status);
    expect((await pick(clerk, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${limitedId}`)).status).toBe(200);
    // Không có quyền chia sẻ → 403; tài khoản ngoài → 403.
    expect((await pick(accountant, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${normalId}`)).status).toBe(403);
    expect((await pick(supervisor, '/kho-ho-so/nguoi-nhan-chia-se', `taiLieuId=${normalId}`)).status).toBe(403);
  });

  it('người được chọn từ danh sách chỉ định, chia sẻ được ngay (khớp điều kiện tạo)', async () => {
    const grant = await api(t.app, clerk).post('/kho-ho-so/chi-dinh', { taiLieuId: normalId, nguoiDungId: projectMember.id, quyen: 'XEM', lyDo: 'Xem giả lập' });
    expect(grant.status, JSON.stringify(grant.body)).toBe(201);
    const share = await api(t.app, contracts).post('/kho-ho-so/chia-se', {
      taiLieuId: normalId, nguoiDungId: supervisor.id, hetHan: new Date(Date.now() + 7 * DAY).toISOString(), lyDo: 'Gửi đối chiếu giả lập',
    });
    expect(share.status, JSON.stringify(share.body)).toBe(201);
  });

  it('docs/61 mục 3.1, 5: quyền thư mục — xem hiện trạng và lựa chọn (quản lý kho); đổi qua PATCH có nhật ký; người khác 403', async () => {
    const before = await api(t.app, clerk).get(`/kho-ho-so/thu-muc/${childId}/quyen`);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body).toMatchObject({ thuMucId: childId, quyenXem: null, vaiTroTaiLen: [] });
    expect(before.body.luaChonQuyen).toEqual(expect.arrayContaining(['KHO_HO_SO_XEM_HAN_CHE']));
    expect(before.body.luaChonVaiTro).toContain('VAN_THU');
    expect(before.body.luaChonVaiTro).not.toContain('TU_VAN_GIAM_SAT');
    expect((await api(t.app, contracts).get(`/kho-ho-so/thu-muc/${childId}/quyen`)).status).toBe(403);
    expect((await api(t.app, supervisor).get(`/kho-ho-so/thu-muc/${childId}/quyen`)).status).toBe(403);

    const patched = await api(t.app, clerk).patch(`/kho-ho-so/thu-muc/${childId}`, { quyenXem: 'KHO_HO_SO_BAN_HANH', vaiTroTaiLen: ['VAN_THU'] });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const after = await api(t.app, clerk).get(`/kho-ho-so/thu-muc/${childId}/quyen`);
    expect(after.body).toMatchObject({ quyenXem: 'KHO_HO_SO_BAN_HANH', vaiTroTaiLen: ['VAN_THU'] });
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'ProjectFolder', entityId: childId, action: 'SUA' }, orderBy: { at: 'desc' } });
    expect(audit?.userId).toBe(clerk.id);
    // Kế toán (không có KHO_HO_SO_BAN_HANH) không còn thấy thư mục con.
    expect((await api(t.app, accountant).get(`/kho-ho-so/thu-muc/${childId}`)).status).toBe(404);
    // Vai trò văn thư được tải lên; phòng hợp đồng (có quyền sửa kho) bị từ chối.
    const name = 'tai-vao-con.pdf';
    const denied = await api(t.app, contracts).upload('/kho-ho-so/tai-lieu', pdf(name), name, { thuMucId: childId, ten: name });
    expect([403, 404]).toContain(denied.status);
  });
});
