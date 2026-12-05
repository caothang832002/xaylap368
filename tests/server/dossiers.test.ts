// M27-1 (docs/58 mục F.8 số 1–4, 6): hồ sơ dự án — cây mẫu, phiên bản, tự gom, tài khoản ngoài, gói nén.
// Số 5 (trạng thái các bên) là việc M27-3, không thuộc bài này. Dữ liệu trong tệp đều là giả lập.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { defaultDossierNodes } from '../../app/server/src/dossiers/folder-template.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';
import { createContractViaApi, createPartner } from './helpers/fixtures.js';

/** M28-2c: nhánh dự án kiểm chữ ký đầu tệp và chống trùng — nội dung PDF thật, mỗi lần một nội dung khác. */
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n${text}-${uniq('x')}`);

const TEMPLATE_KEY = 'hoSoDuAn.cayMau';

interface FolderView {
  id: string;
  maMau: string | null;
  ten: string;
  loai: string;
  tuGom: string | null;
  quyenXem: string | null;
  chiDoc: boolean;
  vaiTroNgoai: string[];
  ngoaiDuocTaiLen: boolean;
}

interface CollectedView {
  nguon: string;
  ten: string;
  tep: { id: string; tenTep: string; sha256: string; kichThuoc: number }[];
}

interface DocumentView {
  id: string;
  ten: string;
  soVanBan: string | null;
  nhan: string[];
  trangThai: string;
  lyDoHuy: string | null;
  thuMucId: string;
  phienBan: { id: string; so: number; nguoi: string | null; tep: { id: string; tenTep: string; sha256: string; kichThuoc: number; loaiTep: string } | null }[];
}

interface TemplateNode {
  ma: string;
  ten: string;
  maCha: string | null;
  thuTu: number;
  tuGom: string | null;
  vaiTroNgoai: string[];
  quyenXem: string | null;
}

describe.skipIf(!hasDatabase)('M27-1: hồ sơ dự án (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let admin: TestUser;
  let director: TestUser;
  let chief: TestUser;
  let keeper: TestUser;
  let external: TestUser;
  let publicFileName: string;
  let internalFileName: string;
  let costFileName: string;
  let costAttachmentId: string;

  const treeOf = async (user: TestUser, id: string, status = 200) => {
    const res = await api(t.app, user).get(`/du-an/${id}/ho-so/thu-muc`);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as FolderView[];
  };

  const folderByCode = async (user: TestUser, id: string, code: string) => {
    const found = (await treeOf(user, id)).find((folder) => folder.maMau === code);
    expect(found, code).toBeTruthy();
    return found!;
  };

  const openFolder = async (user: TestUser, id: string, folderId: string, status = 200) => {
    const res = await api(t.app, user).get(`/du-an/${id}/ho-so/thu-muc/${folderId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body as { thuMuc: FolderView; taiLieu: DocumentView[]; tuGom: CollectedView[] };
  };

  const download = async (user: TestUser, url: string, status = 200) => {
    const res = await api(t.app, user).get(url).buffer(true).parse((stream, cb) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status, res.status === 200 ? '' : JSON.stringify(res.body)).toBe(status);
    return res;
  };

  beforeAll(async () => {
    t = await createTestApp();
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const created = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án hồ sơ giả lập' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    projectId = created.body.id as string;
    director = await createUser(t.prisma, [{ role: 'GIAM_DOC_DU_AN', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    keeper = await createUser(t.prisma, [{ role: 'THU_KHO', projectId }]);
    external = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: external.id }, data: { external: true } });
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập (hồ sơ)');

    const investor = await createPartner(t.prisma, 'Chủ đầu tư giả lập (hồ sơ)', ['CHU_DAU_TU']);
    const self = await createPartner(t.prisma, 'Xây lắp 368 giả lập (hồ sơ)', ['THANH_VIEN_LIEN_DANH'], true);
    const contract = await createContractViaApi(t.app, admin, projectId, {
      chieu: 'NHAN_THAU', so: uniq('HD-HS'), ngayKy: '2026-08-01', benGiaoId: investor.id, benNhanId: self.id, giaTri: '5000000000',
      phan: [{ ma: 'P1', ten: 'Phần cầu giả lập', loaiGia: 'DON_GIA_CO_DINH' }],
    });
    const acceptance = async (type: 'NOI_BO' | 'CONG_VIEC', fileName: string) => {
      const record = await t.prisma.acceptanceRecord.create({
        data: { projectId, contractId: contract.id, type, number: uniq('BB'), date: new Date('2026-10-05T00:00:00.000Z'), status: 'DA_KY', authorId: director.id },
      });
      const up = await api(t.app, admin).upload('/tep', Buffer.from(`noi-dung-gia-lap-${fileName}`), fileName, { doiTuong: 'AcceptanceRecord', doiTuongId: record.id });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      return record.number;
    };
    internalFileName = 'nghiem-thu-noi-bo-gia-lap.pdf';
    publicFileName = 'nghiem-thu-cong-viec-gia-lap.pdf';
    await acceptance('NOI_BO', internalFileName);
    await acceptance('CONG_VIEC', publicFileName);

    const budget = await t.prisma.costBudget.create({
      data: { projectId, version: 0, effectiveDate: new Date('2026-08-01T00:00:00.000Z'), createdById: director.id },
    });
    costFileName = 'du-toan-gia-lap.pdf';
    const bytes = Buffer.from('du-toan-gia-lap-khong-phai-so-that');
    const hash = sha256(bytes);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), bytes);
    const file = await t.prisma.attachment.create({
      data: {
        projectId, entityType: 'CostBudget', entityId: budget.id, fileName: costFileName, mimeType: 'application/pdf',
        size: bytes.length, sha256: hash, storageKey, uploadedById: director.id,
      },
    });
    costAttachmentId = file.id;

    await t.prisma.completionItem.create({
      data: { projectId, code: uniq('HS'), name: 'Mục hồ sơ hoàn thành giả lập', isGroup: false, createdById: director.id },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('F.8 số 2: tự gom chỉ hiện tệp người xem được xem; không ghi vào thư mục tự gom', async () => {
    const chiefTree = await treeOf(chief, projectId);
    expect(chiefTree.some((folder) => folder.maMau === '04')).toBe(false);
    expect(chiefTree.some((folder) => folder.maMau === '01')).toBe(true);
    const costFolder = await folderByCode(director, projectId, '04');
    expect(costFolder).toMatchObject({ loai: 'TU_GOM', tuGom: 'DU_TOAN', quyenXem: 'CHI_PHI_XEM', chiDoc: true });
    await api(t.app, chief).get(`/du-an/${projectId}/ho-so/thu-muc/${costFolder.id}`).expect(404);
    await api(t.app, chief).get(`/tep/${costAttachmentId}`).expect(404);

    const cost = await openFolder(director, projectId, costFolder.id);
    expect(cost.tuGom.map((item) => item.tep.map((file) => file.tenTep)).flat()).toContain(costFileName);

    const acceptanceFolder = await folderByCode(director, projectId, '10');
    const both = await openFolder(director, projectId, acceptanceFolder.id);
    const names = both.tuGom.flatMap((item) => item.tep.map((file) => file.tenTep));
    expect(names).toEqual(expect.arrayContaining([publicFileName, internalFileName]));

    const refused = await api(t.app, director).upload('/du-an/' + projectId + '/ho-so/tai-lieu', pdf('khong-duoc'), 'cam.pdf', { thuMucId: costFolder.id, ten: 'Cấm tải vào tự gom' });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe('Thư mục tự gom chỉ để xem, không tải tệp vào đây.');
    const child = await api(t.app, director).post(`/du-an/${projectId}/ho-so/thu-muc`, { ten: 'Con của tự gom', chaId: costFolder.id });
    expect(child.status).toBe(400);
    expect(child.body.message).toBe('Không tạo thư mục con trong thư mục tự gom.');

    const keeperTree = await treeOf(keeper, projectId);
    expect(keeperTree.some((folder) => folder.maMau === '01')).toBe(true);
    expect(keeperTree.some((folder) => folder.maMau === '04')).toBe(false);
    const legal = await folderByCode(director, projectId, '01');
    const keeperUpload = await api(t.app, keeper).upload(`/du-an/${projectId}/ho-so/tai-lieu`, pdf('thu-kho'), 'thu-kho.pdf', { thuMucId: legal.id, ten: 'Thủ kho không được tải' });
    expect(keeperUpload.status).toBe(403);

    await api(t.app, director).put(`/du-an/${projectId}/ho-so/mo-cho-ngoai`, { bat: true }).expect(200);
    await api(t.app, director).patch(`/du-an/${projectId}/ho-so/thu-muc/${acceptanceFolder.id}`, { vaiTroNgoai: ['TU_VAN_GIAM_SAT'] }).expect(200);
    const outside = await openFolder(external, projectId, acceptanceFolder.id);
    const outsideNames = outside.tuGom.flatMap((item) => item.tep.map((file) => file.tenTep));
    expect(outsideNames).toContain(publicFileName);
    expect(outsideNames).not.toContain(internalFileName);
    await api(t.app, external).get(`/du-an/${projectId}/ho-so/thu-muc/${costFolder.id}`).expect(404);
  });

  it('F.8 số 3: phiên bản mới giữ bản cũ và mã băm; không có API thay tệp; hủy bắt buộc lý do, tệp còn', async () => {
    const legal = await folderByCode(director, projectId, '01');
    const firstBytes = pdf('phien-ban-1-gia-lap');
    const created = await api(t.app, director).upload(`/du-an/${projectId}/ho-so/tai-lieu`, firstBytes, 'giay-phep-v1.pdf', {
      thuMucId: legal.id, ten: 'Giấy phép giả lập', soVanBan: 'CV-M27/01', nhan: 'gp-gia-lap, ho-so',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const document = created.body as DocumentView;
    expect(document.nhan).toEqual(['gp-gia-lap', 'ho-so']);
    expect(document.soVanBan).toBe('CV-M27/01');
    expect(document.phienBan).toHaveLength(1);
    expect(document.phienBan[0]!.nguoi).toBe('Người dùng giả lập');
    expect(document.phienBan[0]!.tep!.loaiTep).toBe('application/pdf');
    const firstHash = document.phienBan[0]!.tep!.sha256;
    expect(firstHash).toBe(sha256(firstBytes));

    const second = await api(t.app, director).upload(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/phien-ban`, pdf('phien-ban-2-gia-lap'), 'giay-phep-v2.pdf', { ghiChu: 'Bản thay nội dung' });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const versions = (second.body as DocumentView).phienBan;
    expect(versions.map((version) => version.so)).toEqual([1, 2]);
    expect(versions[0]!.tep!.sha256).toBe(firstHash);
    expect(versions[1]!.tep!.sha256).not.toBe(firstHash);

    await api(t.app, director).patch(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/phien-ban/${versions[0]!.id}`, { tep: 'x' }).expect(404);
    const replace = await api(t.app, director).upload('/tep', Buffer.from('de-len'), 'de-len.pdf', { doiTuong: 'ProjectDocumentVersion', doiTuongId: versions[0]!.id });
    expect(replace.status).toBe(400);
    expect(String(replace.body.message)).toMatch(/Không đính kèm tệp được vào/);

    const byLabel = await api(t.app, director).get(`/du-an/${projectId}/ho-so/tim?q=GP-GIA-LAP`).expect(200);
    expect((byLabel.body.taiLieu as DocumentView[]).map((row) => row.id)).toContain(document.id);
    const byNumber = await api(t.app, director).get(`/du-an/${projectId}/ho-so/tim?q=cv-m27`).expect(200);
    expect((byNumber.body.taiLieu as DocumentView[]).map((row) => row.id)).toContain(document.id);
    const empty = await api(t.app, director).get(`/du-an/${projectId}/ho-so/tim?q=%20`);
    expect(empty.status).toBe(400);
    expect(empty.body.message).toBe('Cần từ khóa tìm (q).');

    await api(t.app, chief).post(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/huy`, { lyDo: 'Chỉ huy trưởng không được hủy' }).expect(403);
    const replaced = await api(t.app, director).post(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/thay-the`).expect(201);
    expect(replaced.body.trangThai).toBe('THAY_THE');
    const frozen = await api(t.app, director).upload(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/phien-ban`, pdf('phien-ban-3'), 'v3.pdf');
    expect(frozen.status).toBe(400);
    expect(frozen.body.message).toMatch(/không thêm phiên bản/);

    const missingReason = await api(t.app, director).post(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/huy`, {});
    expect(missingReason.status).toBe(400);
    const cancelled = await api(t.app, director).post(`/du-an/${projectId}/ho-so/tai-lieu/${document.id}/huy`, { lyDo: 'Hết hiệu lực, giả lập' }).expect(201);
    expect(cancelled.body).toMatchObject({ trangThai: 'HUY', lyDoHuy: 'Hết hiệu lực, giả lập' });
    const still = await download(director, `/tep/${versions[0]!.tep!.id}`);
    expect(still.body).toEqual(firstBytes);
  });

  it('F.8 số 6: gói nén đủ tệp theo quyền, có mục lục; nhật ký khi có nhóm nhạy cảm', async () => {
    const costFolder = await folderByCode(director, projectId, '04');
    const legal = await folderByCode(director, projectId, '01');
    const beforeSensitive = await t.prisma.accessLog.count({ where: { projectId, kind: 'XUAT_NHAY_CAM', path: { contains: costFolder.id } } });

    const costZip = await download(director, `/du-an/${projectId}/ho-so/thu-muc/${costFolder.id}/goi`);
    expect(costZip.headers['content-type']).toContain('application/zip');
    expect(String(costZip.headers['content-disposition'])).toContain('ho-so.zip');
    const costPack = await JSZip.loadAsync(costZip.body as Buffer);
    const costCatalog = await costPack.file('MUC-LUC.txt')!.async('string');
    expect(costCatalog.startsWith('STT\tĐường dẫn\tTên tệp\tNguồn\tSHA-256\n')).toBe(true);
    expect(costCatalog).toContain(costFileName);
    expect(Object.keys(costPack.files).some((name) => name.endsWith(costFileName))).toBe(true);
    const sensitive = await t.prisma.accessLog.findMany({ where: { projectId, kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', path: { contains: costFolder.id } } });
    expect(sensitive.length).toBe(beforeSensitive + 1);
    expect(sensitive.some((row) => row.userId === director.id && row.path?.includes(`/ho-so/thu-muc/${costFolder.id}/goi`))).toBe(true);

    const plain = await download(director, `/du-an/${projectId}/ho-so/thu-muc/${legal.id}/goi`);
    const plainPack = await JSZip.loadAsync(plain.body as Buffer);
    const plainCatalog = await plainPack.file('MUC-LUC.txt')!.async('string');
    expect(plainCatalog).toContain('giay-phep-v1.pdf');
    expect(await t.prisma.accessLog.count({ where: { projectId, kind: 'XUAT_NHAY_CAM', path: { contains: legal.id } } })).toBe(0);

    const chiefBefore = await t.prisma.accessLog.count({ where: { projectId, kind: 'XUAT_NHAY_CAM', path: { contains: costFolder.id } } });
    await download(chief, `/du-an/${projectId}/ho-so/thu-muc/${costFolder.id}/goi`, 404);
    expect(await t.prisma.accessLog.count({ where: { projectId, kind: 'XUAT_NHAY_CAM', path: { contains: costFolder.id } } })).toBe(chiefBefore);

    const acceptanceFolder = await folderByCode(director, projectId, '10');
    const outside = await download(external, `/du-an/${projectId}/ho-so/thu-muc/${acceptanceFolder.id}/goi`);
    const outsidePack = await JSZip.loadAsync(outside.body as Buffer);
    const outsideCatalog = await outsidePack.file('MUC-LUC.txt')!.async('string');
    expect(outsideCatalog).toContain(publicFileName);
    expect(outsideCatalog).not.toContain(internalFileName);
    expect(Object.keys(outsidePack.files).some((name) => name.includes(internalFileName))).toBe(false);

    const child = await api(t.app, director).post(`/du-an/${projectId}/ho-so/thu-muc`, { ten: 'Công văn con', chaId: legal.id }).expect(201);
    await api(t.app, director).upload(`/du-an/${projectId}/ho-so/tai-lieu`, pdf('thu-con'), 'cong-van-con.pdf', { thuMucId: child.body.id as string, ten: 'Công văn con giả lập' }).expect(201);
    const nested = await download(director, `/du-an/${projectId}/ho-so/thu-muc/${legal.id}/goi`);
    const nestedPack = await JSZip.loadAsync(nested.body as Buffer);
    expect(Object.keys(nestedPack.files).some((name) => name.includes('Pháp lý dự án và giấy phép') && name.includes('Công văn con') && name.endsWith('cong-van-con.pdf'))).toBe(true);

    const done = await folderByCode(director, projectId, '14');
    const pointer = await download(director, `/du-an/${projectId}/ho-so/thu-muc/${done.id}/goi`);
    const pointerPack = await JSZip.loadAsync(pointer.body as Buffer);
    const pointerCatalog = await pointerPack.file('MUC-LUC.txt')!.async('string');
    expect(pointerCatalog).toContain('trỏ, không sao chép tệp');
    expect(Object.keys(pointerPack.files).filter((name) => name !== 'MUC-LUC.txt' && !pointerPack.files[name]!.dir)).toEqual([]);
    expect(await t.prisma.accessLog.count({ where: { projectId, kind: 'XUAT_NHAY_CAM', path: { contains: done.id } } })).toBe(0);
  });

  it('F.8 số 4: tài khoản ngoài chỉ vào hồ sơ khi dự án mở và thư mục ghi đúng vai trò', async () => {
    const created = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án mở hồ sơ ngoài giả lập' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id as string;
    const guest = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: id }]);
    await t.prisma.user.update({ where: { id: guest.id }, data: { external: true } });

    const closed = await api(t.app, guest).get(`/du-an/${id}/ho-so/thu-muc`);
    expect(closed.status).toBe(403);
    expect(closed.body.message).toBe('Dự án chưa mở hồ sơ cho tài khoản ngoài.');

    await api(t.app, admin).put(`/du-an/${id}/ho-so/mo-cho-ngoai`, { bat: true }).expect(200);
    expect(await treeOf(guest, id)).toEqual([]);

    const legal = await folderByCode(admin, id, '01');
    await api(t.app, admin).patch(`/du-an/${id}/ho-so/thu-muc/${legal.id}`, { vaiTroNgoai: ['TU_VAN_GIAM_SAT'] }).expect(200);
    const opened = await treeOf(guest, id);
    expect(opened.map((folder) => folder.maMau)).toEqual(['01']);

    const blocked = await api(t.app, guest).upload(`/du-an/${id}/ho-so/tai-lieu`, pdf('ngoai'), 'ngoai.pdf', { thuMucId: legal.id, ten: 'Tệp ngoài' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toBe('Thư mục này không cho tài khoản ngoài tải tệp lên.');

    await api(t.app, admin).patch(`/du-an/${id}/ho-so/thu-muc/${legal.id}`, { ngoaiDuocTaiLen: true }).expect(200);
    const uploaded = await api(t.app, guest).upload(`/du-an/${id}/ho-so/tai-lieu`, pdf('ngoai-duoc'), 'ngoai.pdf', { thuMucId: legal.id, ten: 'Tệp ngoài được phép' });
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    expect(uploaded.body.ten).toBe('Tệp ngoài được phép');

    await api(t.app, guest).get(`/du-an/${otherProjectId}/ho-so/thu-muc`).expect(404);
  });

  it('F.8 số 1: tạo dự án sinh cây từ mẫu; sửa mẫu không đổi dự án cũ; bổ sung chỉ thêm mã thiếu', async () => {
    const saved = await t.prisma.appSetting.findUnique({ where: { key: TEMPLATE_KEY } });
    try {
      const current = await api(t.app, admin).get('/cau-hinh/ho-so-du-an/cay-mau').expect(200);
      const defaults = current.body.macDinh as TemplateNode[];
      expect(defaults).toHaveLength(15);
      await api(t.app, admin).put('/cau-hinh/ho-so-du-an/cay-mau', { nut: defaults }).expect(200);
      const fresh = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án cây mẫu gốc giả lập' });
      expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
      const freshId = fresh.body.id as string;
      const rows = await t.prisma.projectFolder.findMany({ where: { projectId: freshId } });
      expect(rows).toHaveLength(defaultDossierNodes().length);
      for (const node of defaultDossierNodes()) {
        expect(rows.find((row) => row.templateCode === node.ma)).toMatchObject({
          name: node.ten,
          kind: node.tuGom ? 'TU_GOM' : 'THUONG',
          collectKind: node.tuGom,
          requiredPermission: node.quyenXem,
          externalUpload: false,
          parentId: null,
        });
      }
      const originalName = rows.find((row) => row.templateCode === '01')!.name;

      const directorPut = await api(t.app, director).put('/cau-hinh/ho-so-du-an/cay-mau', { nut: defaults });
      expect(directorPut.status).toBe(403);

      const renamed = 'Pháp lý đã đổi tên ở mẫu';
      const next = defaults.map((node) => (node.ma === '01' ? { ...node, ten: renamed } : node));
      next.push({ ma: 'M27-THEM', ten: 'Thư mục bổ sung mẫu', maCha: null, thuTu: 90, tuGom: null, vaiTroNgoai: [], quyenXem: null });
      await api(t.app, admin).put('/cau-hinh/ho-so-du-an/cay-mau', { nut: next }).expect(200);

      const oldRows = await t.prisma.projectFolder.findMany({ where: { projectId: freshId } });
      expect(oldRows.find((row) => row.templateCode === '01')?.name).toBe(originalName);
      expect(oldRows.some((row) => row.templateCode === 'M27-THEM')).toBe(false);

      const added = await api(t.app, admin).post(`/du-an/${freshId}/ho-so/bo-sung-tu-mau`).expect(201);
      expect(added.body).toEqual({ them: 1, ma: ['M27-THEM'] });
      const supplemented = await t.prisma.projectFolder.findMany({ where: { projectId: freshId } });
      expect(supplemented.find((row) => row.templateCode === '01')?.name).toBe(originalName);
      expect(supplemented.find((row) => row.templateCode === 'M27-THEM')?.name).toBe('Thư mục bổ sung mẫu');
      const again = await api(t.app, admin).post(`/du-an/${freshId}/ho-so/bo-sung-tu-mau`).expect(201);
      expect(again.body).toEqual({ them: 0, ma: [] });

      const newer = await api(t.app, admin).post('/du-an', { ma: uniq('DA'), ten: 'Dự án cây mẫu mới giả lập' });
      expect(newer.status, JSON.stringify(newer.body)).toBe(201);
      const newerRows = await t.prisma.projectFolder.findMany({ where: { projectId: newer.body.id as string } });
      expect(newerRows.find((row) => row.templateCode === '01')?.name).toBe(renamed);
      expect(newerRows.some((row) => row.templateCode === 'M27-THEM')).toBe(true);
      expect(newerRows.find((row) => row.templateCode === '04')).toMatchObject({ kind: 'TU_GOM', collectKind: 'DU_TOAN', requiredPermission: 'CHI_PHI_XEM' });
    } finally {
      if (saved) await t.prisma.appSetting.update({ where: { key: TEMPLATE_KEY }, data: { value: saved.value as object } });
      else await t.prisma.appSetting.deleteMany({ where: { key: TEMPLATE_KEY } });
    }
  });
});
