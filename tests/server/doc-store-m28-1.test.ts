// M28-1 (docs/61 mục 7 số 1, 2): kho hồ sơ toàn công ty — phạm vi và cây mẫu; quyền xem ba lớp (phạm vi, thư mục, độ mật nội bộ),
// chỉ định người xem, quản trị không mở được tài liệu MAT. Dữ liệu trong tệp đều là giả lập (tên, đơn vị, nội dung tệp tự đặt).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultCompanyNodes, defaultUnitNodes } from '../../app/server/src/doc-store/config.js';
import { api, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

interface FolderView {
  id: string;
  phamVi: string;
  maMau: string | null;
  ten: string;
  loai: string;
  quyenXem: string | null;
  doMatMacDinh: string | null;
}

interface DocView {
  id: string;
  ten: string;
  doMat: string;
  phamVi: string;
  duocTai?: boolean;
  phienBan: { id: string; tep: { id: string } | null }[];
}

describe.skipIf(!hasDatabase)('M28-1: kho hồ sơ — phạm vi và quyền ba lớp (PostgreSQL)', () => {
  let t: TestApp;
  let admin: TestUser;
  let director: TestUser;
  let chiefAccountant: TestUser;
  let clerk: TestUser;
  let member: TestUser;
  let outsider: TestUser;
  let engineer: TestUser;
  let projectId: string;
  let unitId: string;
  let otherUnitId: string;
  let companyTree: FolderView[];
  let unitTree: FolderView[];

  const companyFolder = (code: string) => {
    const found = companyTree.find((folder) => folder.maMau === code);
    expect(found, code).toBeTruthy();
    return found!;
  };

  const upload = async (user: TestUser, folderId: string, name: string, fields: Record<string, string> = {}, status = 201) => {
    const res = await api(t.app, user).upload('/kho-ho-so/tai-lieu', Buffer.from(`%PDF-1.4\nnoi-dung-gia-lap-${name}-${uniq('x')}`), `${name}.pdf`, { thuMucId: folderId, ten: name, ...fields });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as DocView;
  };

  const listing = async (user: TestUser, folderId: string) => {
    const res = await api(t.app, user).get(`/kho-ho-so/thu-muc/${folderId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { taiLieu: DocView[] }).taiLieu.map((doc) => doc.id);
  };

  const sees = async (user: TestUser, docId: string) => (await api(t.app, user).get(`/kho-ho-so/tai-lieu/${docId}`)).status === 200;

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    director = await createUser(t.prisma, [{ role: 'BAN_GIAM_DOC', projectId: null }]);
    chiefAccountant = await createUser(t.prisma, [{ role: 'KE_TOAN_TRUONG', projectId: null }]);
    clerk = await createUser(t.prisma, [{ role: 'VAN_THU', projectId: null }]);
    const created = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án kho hồ sơ giả lập' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    projectId = created.body.id as string;
    // Người có vai trò theo dự án: thấy kho công ty (KHO_HO_SO_XEM ở đâu đó) nhưng không thấy kho mọi đơn vị.
    member = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const unit = await t.prisma.orgUnit.create({ data: { code: uniq('PHONG-GL'), name: 'Phòng kỹ thuật giả lập', type: 'PHONG', validFrom: new Date('2026-01-01T00:00:00.000Z') } });
    unitId = unit.id;
    const site = await t.prisma.orgUnit.create({ data: { code: uniq('BCH-GL'), name: 'Ban chỉ huy giả lập', type: 'BAN_CHI_HUY', validFrom: new Date('2026-01-01T00:00:00.000Z') } });
    otherUnitId = site.id;
    await t.prisma.employee.create({ data: { code: uniq('NV'), fullName: 'Nhân viên phòng giả lập', orgUnitId: unitId, userId: member.id } });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('docs/61 mục 7 số 1: bật kho sinh cây công ty từ mẫu; bật đơn vị sinh cây đơn vị; sửa mẫu không đổi cây đã sinh', async () => {
    await api(t.app, member).post('/kho-ho-so/cong-ty/bo-sung-tu-mau').expect(403);
    const seeded = await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau');
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(201);
    const tree = await api(t.app, admin).get('/kho-ho-so/thu-muc?phamVi=CONG_TY');
    expect(tree.status, JSON.stringify(tree.body)).toBe(200);
    companyTree = tree.body as FolderView[];
    const codes = companyTree.map((folder) => folder.maMau);
    for (const node of defaultCompanyNodes()) expect(codes).toContain(node.ma);
    expect(companyFolder('03')).toMatchObject({ loai: 'TU_GOM' });
    expect(companyFolder('07')).toMatchObject({ doMatMacDinh: 'HAN_CHE' });
    expect(companyFolder('06')).toMatchObject({ quyenXem: 'NHAN_SU_HO_SO_XEM' });
    // Gọi lại không tạo trùng.
    const again = await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau');
    expect(again.body).toMatchObject({ them: 0 });

    // Chỉ phòng ban, chi nhánh có kho riêng.
    await api(t.app, admin).post(`/kho-ho-so/don-vi/${otherUnitId}/bat`).expect(400);
    const enabled = await api(t.app, admin).post(`/kho-ho-so/don-vi/${unitId}/bat`);
    expect(enabled.status, JSON.stringify(enabled.body)).toBe(201);
    expect(enabled.body.them).toBe(defaultUnitNodes().length);
    const unitRes = await api(t.app, member).get(`/kho-ho-so/thu-muc?phamVi=DON_VI&donViId=${unitId}`);
    expect(unitRes.status, JSON.stringify(unitRes.body)).toBe(200);
    unitTree = unitRes.body as FolderView[];
    expect(unitTree.map((folder) => folder.maMau).sort()).toEqual(defaultUnitNodes().map((node) => node.ma).sort());
    expect(unitTree.every((folder) => folder.phamVi === 'DON_VI')).toBe(true);
    const scopes = await api(t.app, member).get('/kho-ho-so/pham-vi');
    expect(scopes.body.congTy).toBe(true);
    expect(scopes.body.donVi.map((item: { id: string }) => item.id)).toContain(unitId);

    // Sửa mẫu: đổi tên 01, thêm 13. Cây đã sinh giữ tên cũ; bổ sung chỉ thêm 13.
    const nodes = defaultCompanyNodes().map((node) => (node.ma === '01' ? { ...node, ten: 'Tên mới giả lập' } : node));
    nodes.push({ ma: '13', ten: 'Thư mục thêm giả lập', maCha: null, thuTu: 13, tuGom: null, loaiMacDinh: null, doMatMacDinh: null, quyenXem: null });
    await api(t.app, member).put('/cau-hinh/kho-ho-so/cay-mau-cong-ty', { nut: nodes }).expect(403);
    const saved = await api(t.app, admin).put('/cau-hinh/kho-ho-so/cay-mau-cong-ty', { nut: nodes });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const after = (await api(t.app, admin).get('/kho-ho-so/thu-muc?phamVi=CONG_TY')).body as FolderView[];
    expect(after.find((folder) => folder.maMau === '01')?.ten).toBe('Pháp lý doanh nghiệp');
    expect(after.some((folder) => folder.maMau === '13')).toBe(false);
    const supplement = await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau');
    expect(supplement.body).toMatchObject({ them: 1, ma: ['13'] });
    await api(t.app, admin).put('/cau-hinh/kho-ho-so/cay-mau-cong-ty', { nut: defaultCompanyNodes() }).expect(200);
  });

  it('docs/61 mục 7 số 1: tài liệu DON_VI thiếu orgUnitId, DU_AN thiếu projectId bị từ chối (ràng buộc CHECK của cơ sở dữ liệu)', async () => {
    const unitFolder = unitTree[0]!;
    await expect(t.prisma.projectDocument.create({ data: { scope: 'DON_VI', folderId: unitFolder.id, name: 'Thiếu đơn vị giả lập' } })).rejects.toThrow();
    await expect(t.prisma.projectDocument.create({ data: { scope: 'DU_AN', folderId: unitFolder.id, name: 'Thiếu dự án giả lập' } })).rejects.toThrow();
    await expect(t.prisma.projectDocument.create({ data: { scope: 'CONG_TY', orgUnitId: unitId, folderId: unitFolder.id, name: 'Công ty có đơn vị giả lập' } })).rejects.toThrow();
    await expect(t.prisma.projectFolder.create({ data: { scope: 'DON_VI', name: 'Thư mục thiếu đơn vị giả lập' } })).rejects.toThrow();
    await expect(t.prisma.projectFolder.create({ data: { scope: 'DU_AN', name: 'Thư mục thiếu dự án giả lập' } })).rejects.toThrow();
    // Bản ghi M27 cũ vẫn là phạm vi dự án.
    const projectFolder = await t.prisma.projectFolder.findFirst({ where: { projectId } });
    expect(projectFolder?.scope).toBe('DU_AN');
  });

  it('docs/61 mục 7 số 2: người ngoài đơn vị không thấy tài liệu đơn vị; thành viên và vai trò toàn công ty thấy', async () => {
    const doc = await upload(member, unitTree.find((folder) => folder.maMau === '01')!.id, 'van-ban-don-vi-gia-lap');
    expect(doc).toMatchObject({ phamVi: 'DON_VI', doMat: 'BINH_THUONG' });
    expect(await sees(member, doc.id)).toBe(true);
    expect(await sees(clerk, doc.id)).toBe(true);
    expect(await sees(outsider, doc.id)).toBe(false);
    await api(t.app, outsider).get(`/kho-ho-so/thu-muc?phamVi=DON_VI&donViId=${unitId}`).expect(403);
    await api(t.app, outsider).get(`/kho-ho-so/thu-muc/${unitTree[0]!.id}`).expect(404);
    const scopes = await api(t.app, outsider).get('/kho-ho-so/pham-vi');
    expect(scopes.body.donVi.map((item: { id: string }) => item.id)).not.toContain(unitId);
    // Người ngoài đơn vị không tải được vào kho đơn vị.
    await upload(outsider, unitTree[0]!.id, 'khong-duoc-tai', {}, 404);
  });

  it('docs/61 mục 7 số 2: HAN_CHE cần KHO_HO_SO_XEM_HAN_CHE hoặc được chỉ định; chỉ định XEM không tải được; thu hồi thì mất quyền', async () => {
    const folder = companyFolder('07');
    const doc = await upload(clerk, folder.id, 'bao-cao-tai-chinh-gia-lap');
    expect(doc.doMat).toBe('HAN_CHE'); // độ mật mặc định của thư mục 07
    // Văn thư là người tạo nên vẫn xem; vai trò văn thư không có KHO_HO_SO_XEM_HAN_CHE.
    expect(await sees(clerk, doc.id)).toBe(true);
    expect(await sees(chiefAccountant, doc.id)).toBe(true);
    expect(await sees(outsider, doc.id)).toBe(false);
    expect(await listing(outsider, folder.id)).not.toContain(doc.id);
    expect(await listing(chiefAccountant, folder.id)).toContain(doc.id);

    await api(t.app, outsider).post('/kho-ho-so/chi-dinh', { taiLieuId: doc.id, nguoiDungId: engineer.id, lyDo: 'giả lập' }).expect(404);
    await api(t.app, clerk).post('/kho-ho-so/chi-dinh', { taiLieuId: doc.id, nguoiDungId: clerk.id, lyDo: 'tự cấp' }).expect(400);
    const grant = await api(t.app, clerk).post('/kho-ho-so/chi-dinh', { taiLieuId: doc.id, nguoiDungId: outsider.id, quyen: 'XEM', lyDo: 'Phối hợp kiểm tra giả lập' });
    expect(grant.status, JSON.stringify(grant.body)).toBe(201);
    const seen = await api(t.app, outsider).get(`/kho-ho-so/tai-lieu/${doc.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.duocTai).toBe(false);
    expect(await listing(outsider, folder.id)).toContain(doc.id);
    await api(t.app, outsider).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${doc.phienBan[0]!.id}/tep`).expect(403);
    await api(t.app, outsider).get(`/tep/${doc.phienBan[0]!.tep!.id}`).expect(404);
    const file = await api(t.app, chiefAccountant).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${doc.phienBan[0]!.id}/tep`);
    expect(file.status).toBe(200);

    const listGrants = await api(t.app, clerk).get(`/kho-ho-so/chi-dinh?taiLieuId=${doc.id}`);
    expect(listGrants.body).toHaveLength(1);
    await api(t.app, clerk).post(`/kho-ho-so/chi-dinh/${grant.body.id}/thu-hoi`, { lyDo: 'Xong việc giả lập' }).expect(201);
    expect(await sees(outsider, doc.id)).toBe(false);
    const audit = await t.prisma.auditLog.findMany({ where: { entityType: 'DocumentAccessGrant', entityId: grant.body.id } });
    expect(audit.map((row) => row.action).sort()).toEqual(['CHI_DINH_XEM', 'THU_HOI_CHI_DINH']);
  });

  it('docs/61 mục 7 số 2: MAT chỉ người tạo, người được chỉ định còn hạn và vai trò mặc định; QUAN_TRI không mở được nội dung MAT; chỉ định hết hạn thì mất quyền', async () => {
    const folder = companyFolder('05');
    const secret = await upload(clerk, folder.id, 'quy-che-mat-gia-lap', { doMat: 'MAT' });
    const restricted = await upload(clerk, folder.id, 'quy-che-han-che-gia-lap', { doMat: 'HAN_CHE' });
    expect(secret.doMat).toBe('MAT');
    expect(await sees(clerk, secret.id)).toBe(true); // người tạo
    expect(await sees(director, secret.id)).toBe(true); // khoHoSo.matMacDinhXem mặc định BAN_GIAM_DOC
    expect(await sees(chiefAccountant, secret.id)).toBe(false); // có HAN_CHE nhưng không có MAT
    expect(await sees(admin, secret.id)).toBe(false);
    expect(await listing(admin, folder.id)).not.toContain(secret.id);
    expect(await listing(admin, folder.id)).toContain(restricted.id);
    await api(t.app, admin).get(`/tep/${secret.phienBan[0]!.tep!.id}`).expect(404);
    await api(t.app, admin).get(`/kho-ho-so/tai-lieu/${secret.id}/phien-ban/${secret.phienBan[0]!.id}/tep`).expect(404);
    // Quản trị không tự chỉ định cho mình, cũng không chỉ định tài liệu mật mình không xem được.
    await api(t.app, admin).post('/kho-ho-so/chi-dinh', { taiLieuId: secret.id, nguoiDungId: director.id, lyDo: 'giả lập' }).expect(404);
    // Không cấu hình được quản trị vào danh sách xem mật mặc định.
    const general = (await api(t.app, admin).get('/cau-hinh/kho-ho-so')).body.chung;
    await api(t.app, admin).put('/cau-hinh/kho-ho-so/chung', { ...general, matMacDinhXem: ['BAN_GIAM_DOC', 'QUAN_TRI'] }).expect(400);
    // Quản trị chỉ thấy số lượng tài liệu mật theo thư mục.
    const counts = await api(t.app, admin).get('/kho-ho-so/quan-tri/tai-lieu-mat');
    expect(counts.status).toBe(200);
    const row = (counts.body as { thuMucId: string; soTaiLieuMat: number }[]).find((item) => item.thuMucId === folder.id);
    expect(row?.soTaiLieuMat).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(counts.body)).not.toContain('quy-che-mat-gia-lap');

    // Chỉ định thư mục mở HAN_CHE nhưng KHÔNG mở MAT.
    const folderGrant = await api(t.app, clerk).post('/kho-ho-so/chi-dinh', { thuMucId: folder.id, nguoiDungId: engineer.id, quyen: 'XEM_TAI', lyDo: 'Phối hợp giả lập' });
    expect(folderGrant.status, JSON.stringify(folderGrant.body)).toBe(201);
    expect(await sees(engineer, restricted.id)).toBe(true);
    expect(await sees(engineer, secret.id)).toBe(false);

    // Chỉ định đúng tài liệu mật, còn hạn → xem được; hết hạn → mất quyền.
    const grant = await api(t.app, clerk).post('/kho-ho-so/chi-dinh', {
      taiLieuId: secret.id, nguoiDungId: outsider.id, quyen: 'XEM_TAI', lyDo: 'Xem xét giả lập', hetHan: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(grant.status, JSON.stringify(grant.body)).toBe(201);
    expect(await sees(outsider, secret.id)).toBe(true);
    await api(t.app, outsider).get(`/kho-ho-so/tai-lieu/${secret.id}/phien-ban/${secret.phienBan[0]!.id}/tep`).expect(200);
    await t.prisma.documentAccessGrant.update({ where: { id: grant.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await sees(outsider, secret.id)).toBe(false);
  });

  it('docs/61 mục 7 số 2: lớp thư mục — thư mục yêu cầu quyền riêng ẩn với người thiếu quyền (thư mục 06 cần NHAN_SU_HO_SO_XEM)', async () => {
    const hr = companyFolder('06');
    const outsiderTree = (await api(t.app, outsider).get('/kho-ho-so/thu-muc?phamVi=CONG_TY')).body as FolderView[];
    expect(outsiderTree.some((folder) => folder.id === hr.id)).toBe(false);
    await api(t.app, outsider).get(`/kho-ho-so/thu-muc/${hr.id}`).expect(404);
    await api(t.app, director).get(`/kho-ho-so/thu-muc/${hr.id}`).expect(200);
  });

  it('docs/61 mục 4.9: nhánh dự án (M27) cũng áp lớp độ mật — tài liệu HAN_CHE ẩn với người trong dự án không có quyền', async () => {
    const tree = (await api(t.app, member).get(`/du-an/${projectId}/ho-so/thu-muc`)).body as { id: string; maMau: string | null }[];
    const legal = tree.find((folder) => folder.maMau === '01')!;
    const up = await api(t.app, member).upload(`/du-an/${projectId}/ho-so/tai-lieu`, Buffer.from(`%PDF-1.4\nho-so-du-an-han-che-${uniq('x')}`), 'giay-phep-gia-lap.pdf', {
      thuMucId: legal.id, ten: 'Giấy phép giả lập (hạn chế)', doMat: 'HAN_CHE',
    });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const docId = up.body.id as string;
    const engineerView = await api(t.app, engineer).get(`/du-an/${projectId}/ho-so/thu-muc/${legal.id}`);
    expect(engineerView.status).toBe(200);
    expect((engineerView.body.taiLieu as { id: string }[]).map((doc) => doc.id)).not.toContain(docId);
    await api(t.app, engineer).get(`/du-an/${projectId}/ho-so/tai-lieu/${docId}`).expect(404);
    await api(t.app, engineer).get(`/kho-ho-so/tai-lieu/${docId}`).expect(404);
    await api(t.app, member).get(`/du-an/${projectId}/ho-so/tai-lieu/${docId}`).expect(200);
    await api(t.app, director).get(`/kho-ho-so/tai-lieu/${docId}`).expect(200);
  });
});
