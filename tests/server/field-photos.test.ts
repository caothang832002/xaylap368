// TQ-4 (docs/58 D.3, D.6 số 5): thư viện ảnh hiện trường — không thấy ảnh dự án khác, ảnh camera theo M24,
// tải nén ghi nhật ký truy cập, không có đường dẫn sửa hoặc xóa. Dữ liệu trong tệp này đều là giả lập.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { encodeSolidJpeg, encodeSolidPng, ensureThumbnail, jpegSize, THUMB_MAX_EDGE } from '../../app/server/src/overview/field-photo-thumbnail.js';
import {
  canReadFieldPhoto,
  cameraPhotoClass,
  FIELD_PHOTO_ZIP_MAX,
  groupByVietnamDay,
  inShotRange,
  normalizeZipIds,
  pageDays,
  shotAt,
  shotBounds,
  sourceDocumentPath,
  vietnamDay,
} from '../../app/server/src/overview/field-photos.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const ctx = (roles: UserContext['roles'], grants: UserContext['grants'] = [], external = false): UserContext => ({
  userId: 'u', username: 'u', fullName: 'Người giả lập', roles, grants, external,
});

describe('TQ-4: hàm thuần của thư viện ảnh', () => {
  it('D.6 số 5: controller không khai báo đường dẫn sửa hoặc xóa', () => {
    const source = readFileSync(new URL('../../app/server/src/overview/field-photos.controller.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/@(Put|Patch|Delete)\(/);
  });

  it('ngày Việt Nam, thời điểm chụp thắng lúc tải, khoảng ngày tính cả ngày cuối', () => {
    expect(vietnamDay(new Date('2026-11-28T16:30:00.000Z'))).toBe('2026-11-28');
    expect(vietnamDay(new Date('2026-11-28T17:30:00.000Z'))).toBe('2026-11-29');
    const captured = { capturedAt: new Date('2026-11-28T10:00:00.000Z'), createdAt: new Date('2026-01-01T00:00:00.000Z') };
    expect(vietnamDay(shotAt(captured))).toBe('2026-11-28');
    const den28 = shotBounds({ denNgay: '2026-11-28' });
    expect(den28.lt?.toISOString()).toBe('2026-11-28T17:00:00.000Z');
    expect(inShotRange({ capturedAt: new Date('2026-11-28T16:30:00.000Z'), createdAt: new Date('2026-01-01T00:00:00.000Z') }, den28)).toBe(true);
    expect(inShotRange({ capturedAt: new Date('2026-11-28T17:30:00.000Z'), createdAt: new Date('2026-01-01T00:00:00.000Z') }, den28)).toBe(false);
    expect(inShotRange({ capturedAt: null, createdAt: new Date('2026-11-28T10:00:00.000Z') }, den28)).toBe(true);
    const both = shotBounds({ denNgay: '2026-11-30', truoc: '2026-11-29' });
    expect(both.lt?.toISOString()).toBe(shotBounds({ truoc: '2026-11-29' }).lt?.toISOString());
  });

  it('phân trang theo ngày, mốc truoc là ngày cũ nhất của trang', () => {
    const groups = groupByVietnamDay([
      { id: 'moi', shotAt: new Date('2026-11-28T17:30:00.000Z') },
      { id: 'cu', shotAt: new Date('2026-11-28T16:30:00.000Z') },
    ]);
    const page = pageDays(groups, 1);
    expect(page.groups.map((group) => group.ngay)).toEqual(['2026-11-29']);
    expect(page.trangSau).toBe('2026-11-29');
    expect(page.groups[0].anh.map((row) => row.id)).toEqual(['moi']);
  });

  it('ảnh camera: tiến độ theo quyền xem dự án, ảnh người theo quyền riêng hoặc quản trị, tài khoản ngoài không thấy', () => {
    const project = 'p1';
    // M24-5: chỉ huy trưởng có CAMERA_ANH_XEM mặc định (docs/57 mục 5); kỹ thuật hiện trường thì không.
    const chief = ctx([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: project }]);
    const granted = ctx([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: project }], [{ projectId: project, permission: 'CAMERA_ANH_XEM' }]);
    const wrongGrant = ctx([{ role: 'KY_THUAT_HIEN_TRUONG', projectId: project }], [{ projectId: 'p2', permission: 'CAMERA_ANH_XEM' }]);
    const realChief = ctx([{ role: 'CHI_HUY_TRUONG', projectId: project }]);
    const admin = ctx([{ role: 'QUAN_TRI', projectId: null }]);
    const adminProject = ctx([{ role: 'QUAN_TRI', projectId: project }]);
    const adminOther = ctx([{ role: 'QUAN_TRI', projectId: 'p2' }]);
    const outsider = ctx([{ role: 'TU_VAN_GIAM_SAT', projectId: project }], [{ projectId: project, permission: 'CAMERA_ANH_XEM' }], true);
    const photo = { projectId: project };
    expect(cameraPhotoClass('CameraProgress', null)).toBe('TIEN_DO');
    expect(cameraPhotoClass('CameraEvent', 'ANH_TIEN_DO')).toBe('TIEN_DO');
    expect(cameraPhotoClass('CameraEvent', null)).toBe('ANH_CAMERA');
    expect(cameraPhotoClass('CameraEvent', 'KHAC')).toBe('ANH_CAMERA');
    expect(cameraPhotoClass('SiteDiary', null)).toBeNull();
    expect(canReadFieldPhoto(chief, photo, 'TIEN_DO')).toBe(true);
    expect(canReadFieldPhoto(chief, photo, 'ANH_CAMERA')).toBe(false);
    expect(canReadFieldPhoto(granted, photo, 'ANH_CAMERA')).toBe(true);
    expect(canReadFieldPhoto(wrongGrant, photo, 'ANH_CAMERA')).toBe(false);
    expect(canReadFieldPhoto(admin, photo, 'ANH_CAMERA')).toBe(true);
    expect(canReadFieldPhoto(adminProject, photo, 'ANH_CAMERA')).toBe(true);
    expect(canReadFieldPhoto(adminOther, photo, 'ANH_CAMERA')).toBe(false);
    expect(canReadFieldPhoto(outsider, photo, 'TIEN_DO')).toBe(false);
    expect(canReadFieldPhoto(outsider, photo, 'ANH_CAMERA')).toBe(false);
    expect(canReadFieldPhoto(chief, photo, null)).toBe(true);
    expect(canReadFieldPhoto(realChief, photo, 'ANH_CAMERA')).toBe(true);
  });

  it('gói nén tối đa 200 ảnh và đường dẫn chứng từ', () => {
    expect(FIELD_PHOTO_ZIP_MAX).toBe(200);
    const ids = Array.from({ length: 201 }, () => randomUUID());
    expect(normalizeZipIds({ anhIds: ids })).toEqual({ error: 'Chỉ tải được tối đa 200 ảnh một lần.' });
    expect(normalizeZipIds({ anhIds: [] })).toEqual({ error: 'Chưa chọn ảnh.' });
    expect(normalizeZipIds({})).toEqual({ error: 'Chưa chọn ảnh.' });
    const one = randomUUID();
    expect(normalizeZipIds({ anhIds: [one, one] })).toEqual({ ids: [one] });
    expect(sourceDocumentPath('SiteDiary', 'd1', 'p1')).toBe('nhat-ky/d1');
    expect(sourceDocumentPath('AcceptanceRecord', 'a1', 'p1')).toBe('nghiem-thu/a1');
    expect(sourceDocumentPath('SiteIssueFix', 'i1', 'p1')).toBe('du-an/p1/hien-truong/ton-tai/i1');
    expect(sourceDocumentPath('StockVoucher', 'k1', 'p1')).toBe('phieu-kho/k1');
    expect(sourceDocumentPath('CameraEvent', 'c1', 'p1')).toBeNull();
    expect(sourceDocumentPath('SafetyBriefing', 'h1', 'p1')).toBeNull();
  });

  it('ảnh PNG và JPEG được thu nhỏ, định dạng khác thì từ chối', async () => {
    const key = `zz/${randomUUID()}`;
    const png = await ensureThumbnail(key, encodeSolidPng(640, 400), 'image/png');
    const size = jpegSize(png);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(THUMB_MAX_EDGE);
    await rm(join(uploadDir(), 'thu-nho', `${key}.jpg`), { force: true });
    await expect(ensureThumbnail(`zz/${randomUUID()}`, Buffer.from('GIF89a'), 'image/gif')).rejects.toThrow(/thu nhỏ/);
  });
});

describe.skipIf(!hasDatabase)('TQ-4: thư viện ảnh hiện trường (PostgreSQL)', () => {
  let t: TestApp;
  let projectA: string;
  let projectB: string;
  let chief: TestUser;
  let engineer: TestUser;
  let granted: TestUser;
  let admin: TestUser;
  let outsider: TestUser;
  let wbsId: string;
  let diaryPhotoId: string;
  let newerPhotoId: string;
  let draftPhotoId: string;
  let otherPhotoId: string;
  let cameraId: string;
  let progressId: string;
  let stockId: string;
  let wideId: string;
  let wideKey: string;
  const keys: string[] = [];

  const binary = async (method: 'get' | 'post', url: string, user: TestUser, body?: object) => {
    const req = method === 'get' ? api(t.app, user).get(url) : api(t.app, user).post(url, body);
    const res = await req.buffer(true).parse((incoming, cb) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    return res;
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectA = await createProject(t.prisma, 'Dự án giả lập ảnh hiện trường');
    projectB = await createProject(t.prisma, 'Dự án khác giả lập ảnh hiện trường');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    // M24-5: người không có CAMERA_ANH_XEM mặc định (kỹ thuật hiện trường) để kiểm ảnh camera bị ẩn.
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: projectA }]);
    granted = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }], [{ projectId: projectA, permission: 'CAMERA_ANH_XEM' }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    outsider = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId: projectA }]);
    await t.prisma.user.update({ where: { id: outsider.id }, data: { external: true } });
    const wbs = await t.prisma.wbsNode.create({ data: { projectId: projectA, code: uniq('HM'), name: 'Trụ T1 giả lập', kind: 'TRU' } });
    wbsId = wbs.id;
    const diary = await t.prisma.siteDiary.create({
      data: { projectId: projectA, date: new Date('2026-11-28T00:00:00.000Z'), shift: 'CA_NGAY', authorId: chief.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk') },
    });
    await t.prisma.siteDiaryWorkLine.create({ data: { projectId: projectA, diaryId: diary.id, wbsNodeId: wbs.id, description: 'Đổ bê tông giả lập' } });
    const newerDiary = await t.prisma.siteDiary.create({
      data: { projectId: projectA, date: new Date('2026-11-29T00:00:00.000Z'), shift: 'CA_NGAY', authorId: chief.id, status: 'DA_XAC_NHAN', syncKey: uniq('nk') },
    });
    const draft = await t.prisma.siteDiary.create({
      data: { projectId: projectA, date: new Date('2026-11-27T00:00:00.000Z'), shift: 'CA_NGAY', authorId: chief.id, status: 'NHAP', syncKey: uniq('nk') },
    });
    const small = encodeSolidJpeg(8, 8);
    const save = async (projectId: string, entityType: string, entityId: string, fileName: string, bytes: Buffer, capturedAt: string, mimeType = 'image/jpeg') => {
      const hash = sha256(bytes);
      const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
      await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
      await writeFile(join(uploadDir(), storageKey), bytes);
      keys.push(storageKey);
      return t.prisma.attachment.create({
        data: {
          projectId, entityType, entityId, fileName, mimeType, size: bytes.length, sha256: hash, storageKey,
          uploadedById: chief.id, capturedAt: new Date(capturedAt),
        },
      });
    };
    diaryPhotoId = (await save(projectA, 'SiteDiary', diary.id, 'be-tong.jpg', small, '2026-11-28T10:00:00.000Z')).id;
    newerPhotoId = (await save(projectA, 'SiteDiary', newerDiary.id, 'hom-sau.jpg', small, '2026-11-28T17:30:00.000Z')).id;
    draftPhotoId = (await save(projectA, 'SiteDiary', draft.id, 'nhap.jpg', small, '2026-11-27T10:00:00.000Z')).id;
    otherPhotoId = (await save(projectB, 'SiteDiary', diary.id, 'du-an-khac.jpg', small, '2026-11-28T10:00:00.000Z')).id;
    cameraId = (await save(projectA, 'CameraEvent', randomUUID(), 'mat-nguoi.jpg', small, '2026-11-28T10:00:00.000Z')).id;
    progressId = (await save(projectA, 'CameraProgress', randomUUID(), 'tien-do.jpg', small, '2026-11-28T10:00:00.000Z')).id;
    stockId = (await save(projectA, 'StockVoucher', randomUUID(), 'phieu.jpg', small, '2026-11-28T10:00:00.000Z')).id;
    await save(projectA, 'SiteDiary', diary.id, 'ghi-chu.pdf', Buffer.from('%PDF-1.4 gia lap'), '2026-11-28T10:00:00.000Z', 'application/pdf');
    const wide = await save(projectA, 'SiteDiary', diary.id, 'rong.jpg', encodeSolidJpeg(640, 400), '2026-11-28T11:00:00.000Z');
    wideId = wide.id;
    wideKey = wide.storageKey;
  });

  afterAll(async () => {
    for (const key of keys) {
      await rm(join(uploadDir(), key), { force: true });
      await rm(join(uploadDir(), 'thu-nho', `${key}.jpg`), { force: true });
    }
    await t?.close();
  });

  type PhotoPage = { trangSau: string | null; ngay: { ngay: string; anh: { id: string; tenTep: string; hangMuc: { id: string; ma: string }[]; chungTu: { nhan: string; duongDan: string | null } }[] }[] };
  const pageOf = async (user: TestUser, query = '') => (await api(t.app, user).get(`/anh-hien-truong${query}`).expect(200)).body as PhotoPage;
  const idsOf = (body: PhotoPage) => body.ngay.flatMap((day) => day.anh.map((photo) => photo.id));

  it('D.6 số 5: không thấy ảnh dự án khác; ảnh camera theo quyền M24; quản trị vẫn thấy', async () => {
    const chiefIds = idsOf(await pageOf(chief, `?duAnId=${projectA}`));
    expect(chiefIds).toContain(diaryPhotoId);
    expect(chiefIds).toContain(progressId);
    expect(chiefIds).toContain(cameraId); // M24-5: chỉ huy trưởng có CAMERA_ANH_XEM mặc định
    expect(chiefIds).not.toContain(otherPhotoId);
    expect(chiefIds).toContain(wideId);
    expect(idsOf(await pageOf(engineer, `?duAnId=${projectA}`))).not.toContain(cameraId);
    const hidden = await api(t.app, engineer).get(`/anh-hien-truong/${cameraId}/anh`).expect(404);
    expect(hidden.body.message).toBe('Không tìm thấy ảnh.');
    expect(idsOf(await pageOf(granted, `?duAnId=${projectA}`))).toContain(cameraId);
    expect(idsOf(await pageOf(admin, `?duAnId=${projectA}`))).toContain(cameraId);
    await api(t.app, engineer).get(`/tep/${cameraId}`).expect(404);
    const before = await t.prisma.accessLog.count({ where: { userId: granted.id, category: 'ANH_CAMERA', kind: 'XEM_NHAY_CAM' } });
    await api(t.app, granted).get(`/tep/${cameraId}`).expect(200);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: granted.id, category: 'ANH_CAMERA', kind: 'XEM_NHAY_CAM' }, orderBy: { at: 'asc' } });
    expect(logs).toHaveLength(before + 1);
    expect(logs.at(-1)).toMatchObject({ projectId: projectA, path: `/api/tep/${cameraId}` });
    expect(logs.at(-1)?.detail).toMatchObject({ anhId: cameraId, nhom: 'ANH_CAMERA', pl: 'PL-17' });
    await api(t.app, chief).get(`/du-an/${projectB}`).expect(404);
    await api(t.app, chief).get(`/anh-hien-truong?duAnId=${projectB}`).expect(404);
  });

  it('D.6 số 5: tài khoản ngoài chỉ thấy ảnh chứng từ mình được xem', async () => {
    const ids = idsOf(await pageOf(outsider));
    expect(ids).toContain(diaryPhotoId);
    expect(ids).toContain(newerPhotoId);
    expect(ids).not.toContain(draftPhotoId);
    expect(ids).not.toContain(progressId);
    expect(ids).not.toContain(cameraId);
    expect(ids).not.toContain(stockId);
    expect(ids).not.toContain(otherPhotoId);
  });

  it('D.6 số 5: tải nén ghi một dòng nhật ký; yêu cầu hỏng không ghi', async () => {
    const before = await t.prisma.accessLog.count({ where: { userId: chief.id, category: 'ANH_HIEN_TRUONG' } });
    await api(t.app, chief).post('/anh-hien-truong/tai-nen', { anhIds: [otherPhotoId] }).expect(404);
    await api(t.app, engineer).post('/anh-hien-truong/tai-nen', { anhIds: [cameraId] }).expect(404);
    await api(t.app, chief).post('/anh-hien-truong/tai-nen', { anhIds: [] }).expect(400);
    const tooMany = Array.from({ length: 201 }, () => randomUUID());
    const rejected = await api(t.app, chief).post('/anh-hien-truong/tai-nen', { anhIds: tooMany }).expect(400);
    expect(rejected.body.message).toBe('Chỉ tải được tối đa 200 ảnh một lần.');
    expect(await t.prisma.accessLog.count({ where: { userId: chief.id, category: 'ANH_HIEN_TRUONG' } })).toBe(before);

    const res = await binary('post', '/anh-hien-truong/tai-nen', chief, { anhIds: [diaryPhotoId, diaryPhotoId] });
    expect(res.status).toBe(200);
    expect(String(res.headers['content-type'])).toContain('application/zip');
    const zip = await JSZip.loadAsync(res.body as Buffer);
    const names = Object.values(zip.files).filter((file) => !file.dir).map((file) => file.name);
    expect(names.some((name) => name.includes('nhat-ky-be-tong.jpg'))).toBe(true);
    const logs = await t.prisma.accessLog.findMany({ where: { userId: chief.id, category: 'ANH_HIEN_TRUONG', kind: 'XUAT_NHAY_CAM' }, orderBy: { at: 'asc' } });
    expect(logs).toHaveLength(before + 1);
    expect(logs.at(-1)).toMatchObject({ method: 'POST', path: '/api/anh-hien-truong/tai-nen', projectId: projectA });
    expect(logs.at(-1)?.detail).toMatchObject({ soAnh: 1, coAnhCamera: false, pl: 'PL-17', anhIds: [diaryPhotoId] });

    const cameraZip = await binary('post', '/anh-hien-truong/tai-nen', granted, { anhIds: [cameraId] });
    expect(cameraZip.status).toBe(200);
    const cameraLog = await t.prisma.accessLog.findFirst({ where: { userId: granted.id, category: 'ANH_HIEN_TRUONG' }, orderBy: { at: 'desc' } });
    expect(cameraLog?.detail).toMatchObject({ soAnh: 1, coAnhCamera: true, pl: 'PL-17' });
  });

  it('D.6 số 5: không sửa, không xóa ảnh; chưa đăng nhập thì bị từ chối', async () => {
    await api(t.app, chief).patch('/anh-hien-truong', {}).expect(404);
    await api(t.app, chief).put(`/anh-hien-truong/${diaryPhotoId}`, {}).expect(404);
    await api(t.app, chief).delete(`/anh-hien-truong/${diaryPhotoId}`).expect(404);
    await api(t.app).post('/anh-hien-truong/tai-nen', { anhIds: [diaryPhotoId] }).expect(401);
  });

  it('lọc theo ngày, nguồn, hạng mục và phân trang từng ngày', async () => {
    const first = await pageOf(chief, '?soNgay=1');
    expect(first.ngay.map((day) => day.ngay)).toEqual(['2026-11-29']);
    expect(idsOf(first)).toContain(newerPhotoId);
    expect(idsOf(first)).not.toContain(diaryPhotoId);
    expect(first.trangSau).toBe('2026-11-29');
    const older = await pageOf(chief, '?soNgay=1&truoc=2026-11-29');
    expect(idsOf(older)).toContain(diaryPhotoId);
    expect(idsOf(older)).not.toContain(newerPhotoId);
    const on28 = idsOf(await pageOf(chief, '?tuNgay=2026-11-28&denNgay=2026-11-28'));
    expect(on28).toContain(diaryPhotoId);
    expect(on28).not.toContain(newerPhotoId);
    const on29 = idsOf(await pageOf(chief, '?tuNgay=2026-11-29&denNgay=2026-11-29'));
    expect(on29).toEqual([newerPhotoId]);
    await api(t.app, chief).get('/anh-hien-truong?tuNgay=2026-11-30&denNgay=2026-11-28').expect(400);
    const bySource = idsOf(await pageOf(chief, '?nguon=PHIEU_KHO'));
    expect(bySource).toContain(stockId);
    expect(bySource).not.toContain(diaryPhotoId);
    const byNode = await pageOf(chief, `?hangMucId=${wbsId}`);
    expect(idsOf(byNode)).toContain(diaryPhotoId);
    expect(idsOf(byNode)).not.toContain(newerPhotoId);
    expect(idsOf(byNode)).not.toContain(stockId);
    const shown = byNode.ngay.flatMap((day) => day.anh).find((photo) => photo.id === diaryPhotoId);
    expect(shown?.hangMuc.map((node) => node.id)).toEqual([wbsId]);
    expect(shown?.chungTu).toMatchObject({ nhan: 'Nhật ký 28/11/2026', duongDan: expect.stringMatching(/^nhat-ky\//) });
    expect(idsOf(await pageOf(chief, '?nguon=NHAT_KY'))).not.toContain(stockId);
  });

  it('ảnh thu nhỏ là JPEG cạnh dài không quá 320 và lần sau dùng lại tệp đã lưu', async () => {
    const first = await binary('get', `/anh-hien-truong/${wideId}/thu-nho`, chief);
    expect(first.status).toBe(200);
    expect(String(first.headers['content-type'])).toContain('image/jpeg');
    const size = jpegSize(first.body as Buffer);
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(THUMB_MAX_EDGE);
    const thumb = join(uploadDir(), 'thu-nho', `${wideKey}.jpg`);
    await writeFile(thumb, Buffer.from('da-co'));
    const second = await binary('get', `/anh-hien-truong/${wideId}/thu-nho`, chief);
    expect(second.status).toBe(200);
    expect((second.body as Buffer).toString()).toBe('da-co');
  });

  it('tệp lệch mã băm thì không tải và không ghi nhật ký xem', async () => {
    const row = await t.prisma.attachment.findUniqueOrThrow({ where: { id: wideId } });
    const original = encodeSolidJpeg(640, 400);
    await writeFile(join(uploadDir(), row.storageKey), Buffer.from('khong-con-la-anh'));
    try {
      const before = await t.prisma.accessLog.count({ where: { userId: chief.id, category: 'ANH_CAMERA' } });
      const res = await api(t.app, chief).get(`/anh-hien-truong/${wideId}/anh`).expect(400);
      expect(res.body.message).toMatch(/mã băm/);
      expect(await t.prisma.accessLog.count({ where: { userId: chief.id, category: 'ANH_CAMERA' } })).toBe(before);
    } finally {
      await writeFile(join(uploadDir(), row.storageKey), original);
    }
  });
});
