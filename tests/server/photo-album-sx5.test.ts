// SX-5 (docs/73): album ảnh theo đợt chia sẻ có hạn cho chủ đầu tư, tư vấn giám sát (dùng lại cách chia sẻ của M28-8, docs/61 mục 3.9, 4.9).
// Kiểm: chọn ảnh theo đợt (ảnh 360 + ảnh hiện trường, không lấy tệp khác loại, dự án khác); quyền lập; chỉ chia sẻ cho CĐT/TVGS của dự án;
// hạn bắt buộc, tối đa theo cấu hình; mở, xem, tải ghi nhật ký truy cập và lượt xem; hết hạn, thu hồi → 403; không lộ tọa độ. Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { issueToken } from '../../app/server/src/auth/token.js';
import type { Role } from '../../app/server/src/generated/prisma/enums.js';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { SENSITIVE_CATEGORY_LABELS } from '../../app/server/src/access/sensitive-routes.js';
import { dayRange, FIELD_PHOTO_OWNERS, vietnamDayRange } from '../../app/server/src/photos/photo-album.controller.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('SX-5: album ảnh (hàm thuần, cấu hình quyền)', () => {
  it('SX-5: khoảng ngày ảnh 360 tính cả ngày cuối; ảnh hiện trường chia ngày theo giờ Việt Nam', () => {
    const from = new Date('2026-12-01T00:00:00.000Z');
    const to = new Date('2026-12-07T00:00:00.000Z');
    expect(dayRange(from, to)).toEqual({ gte: from, lt: new Date('2026-12-08T00:00:00.000Z') });
    expect(dayRange()).toEqual({});
    expect(vietnamDayRange('2026-12-01', '2026-12-07')).toEqual({ gte: new Date('2026-11-30T17:00:00.000Z'), lt: new Date('2026-12-07T17:00:00.000Z') });
  });

  it('SX-5: chỉ ảnh nhật ký, nghiệm thu, tồn tại vào album; quyền mới mặc định cho chỉ huy trưởng; có nhóm nhật ký truy cập riêng', () => {
    expect([...FIELD_PHOTO_OWNERS].sort()).toEqual(['AcceptanceRecord', 'SiteDiary', 'SiteIssue', 'SiteIssueFix']);
    expect(FIELD_PHOTO_OWNERS).not.toContain('CameraEvent');
    expect(ROLE_PERMISSIONS.CHI_HUY_TRUONG).toContain('ALBUM_ANH_CHIA_SE');
    expect(ROLE_PERMISSIONS.KY_THUAT_HIEN_TRUONG).not.toContain('ALBUM_ANH_CHIA_SE');
    expect(SENSITIVE_CATEGORY_LABELS.ALBUM_ANH_CHIA_SE_NGOAI).toBeTruthy();
  });
});

describe.skipIf(!hasDatabase)('SX-5: album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let engineer: TestUser;
  let owner: TestUser;
  let tvgs: TestUser;
  let tvgsOther: TestUser;
  let sub: TestUser;
  let photo360Id: string;
  let photo360OutId: string;
  let diaryPhotoId: string;
  let diaryPhotoLateId: string;
  let contractFileId: string;
  let otherProjectPhotoId: string;
  let albumId: string;
  const keys: string[] = [];

  const external = async (role: Role, project: string): Promise<TestUser> => {
    const user = await t.prisma.user.create({
      data: { username: uniq('ngoai'), fullName: `Tài khoản ngoài giả lập ${role}`, passwordHash: 'khong-dang-nhap-bang-mat-khau', external: true, roles: { create: [{ role, projectId: project }] } },
    });
    return { id: user.id, token: issueToken(user.id) };
  };

  const save = async (project: string, entityType: string, fileName: string, bytes: Buffer, capturedAt: string | null, mimeType = 'image/png') => {
    const hash = sha256(bytes);
    const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
    await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
    await writeFile(join(uploadDir(), storageKey), bytes);
    keys.push(storageKey);
    return t.prisma.attachment.create({
      data: {
        projectId: project, entityType, entityId: randomUUID(), fileName, mimeType, size: bytes.length, sha256: hash, storageKey, uploadedById: chief.id,
        capturedAt: capturedAt ? new Date(capturedAt) : null, latitude: '21.028500', longitude: '105.854200',
      },
    });
  };

  const future = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Cầu giả lập album SX-5');
    otherProjectId = await createProject(t.prisma, 'Dự án khác giả lập SX-5');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    owner = await external('CHU_DAU_TU', projectId);
    tvgs = await external('TU_VAN_GIAM_SAT', projectId);
    tvgsOther = await external('TU_VAN_GIAM_SAT', otherProjectId);
    sub = await external('THAU_PHU', projectId);

    const drawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('BV'), title: 'Mặt bằng giả lập', createdById: chief.id } })).id;
    const revisionId = (await t.prisma.drawingRevision.create({ data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: chief.id } })).id;
    const up = (ngay: string, name: string) =>
      api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), name, { diem: 'Trụ T3', xPhanVan: '5000', yPhanVan: '5000', ngay }).expect(201);
    photo360Id = (await up('2026-12-03', 'tru-t3.png')).body.id;
    photo360OutId = (await up('2026-11-20', 'tru-t3-cu.png')).body.id;

    // 23:30 ngày 07/12 giờ Việt Nam = 16:30 UTC — vẫn thuộc đợt 01–07/12; 00:30 ngày 08/12 giờ Việt Nam thì ngoài đợt.
    diaryPhotoId = (await save(projectId, 'SiteDiary', 'be-tong-tru-t3.png', png(40, 30), '2026-12-07T16:30:00.000Z')).id;
    diaryPhotoLateId = (await save(projectId, 'SiteDiary', 'hom-sau.png', png(40, 30), '2026-12-07T17:30:00.000Z')).id;
    contractFileId = (await save(projectId, 'Contract', 'hop-dong.png', png(40, 30), '2026-12-03T03:00:00.000Z')).id;
    otherProjectPhotoId = (await save(otherProjectId, 'SiteDiary', 'du-an-khac.png', png(40, 30), '2026-12-03T03:00:00.000Z')).id;
  });

  afterAll(async () => {
    for (const key of keys) await rm(join(uploadDir(), key), { force: true });
    await t?.close();
  });

  it('SX-5: lập album cần quyền; ảnh ứng viên theo đợt chỉ gồm ảnh 360 và ảnh hiện trường của dự án', async () => {
    await api(t.app, engineer).post(`/du-an/${projectId}/album-anh`, { ten: 'Giao ban tuần 49' }).expect(403);
    await api(t.app, chief).post(`/du-an/${projectId}/album-anh`, { ten: 'Sai ngày', tuNgay: '2026-12-07', denNgay: '2026-12-01' }).expect(400);
    const created = (await api(t.app, chief).post(`/du-an/${projectId}/album-anh`, { ten: 'Giao ban tuần 49', tuNgay: '2026-12-01', denNgay: '2026-12-07' }).expect(201)).body;
    albumId = created.id;
    expect(created).toMatchObject({ ten: 'Giao ban tuần 49', soAnh: 0 });

    const picks = (await api(t.app, chief).get(`/du-an/${projectId}/album-anh/anh-ung-vien?tu=2026-12-01&den=2026-12-07`).expect(200)).body.anh as { loai: string; id: string }[];
    const ids = picks.map((pick) => pick.id);
    expect(ids).toEqual(expect.arrayContaining([photo360Id, diaryPhotoId]));
    for (const excluded of [photo360OutId, diaryPhotoLateId, contractFileId, otherProjectPhotoId]) expect(ids).not.toContain(excluded);
    await api(t.app, engineer).get(`/du-an/${projectId}/album-anh/anh-ung-vien`).expect(403);

    // Người cùng dự án (không quyền lập) vẫn xem danh sách album; người dự án khác không thấy.
    const listed = (await api(t.app, engineer).get(`/du-an/${projectId}/album-anh`).expect(200)).body;
    expect(listed).toMatchObject({ duocQuanLy: false });
    expect(listed.album.map((row: { id: string }) => row.id)).toContain(albumId);
    const outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    await api(t.app, outsider).get(`/album-anh/${albumId}`).expect(404);
  });

  it('SX-5: thêm ảnh — chặn tệp khác loại, ảnh dự án khác; bỏ qua ảnh trùng; chưa có ảnh thì chưa chia sẻ được', async () => {
    await api(t.app, chief).post(`/album-anh/${albumId}/chia-se`, { nguoiDungId: owner.id, hetHan: future(7), lyDo: 'Giao ban' }).expect(400);
    await api(t.app, chief).post(`/album-anh/${albumId}/anh`, { anh: [{ loai: 'ANH_HIEN_TRUONG', id: contractFileId }] }).expect(400);
    await api(t.app, chief).post(`/album-anh/${albumId}/anh`, { anh: [{ loai: 'ANH_HIEN_TRUONG', id: otherProjectPhotoId }] }).expect(400);
    await api(t.app, chief).post(`/album-anh/${albumId}/anh`, { anh: [{ loai: 'ANH_360', id: diaryPhotoId }] }).expect(400);
    await api(t.app, engineer).post(`/album-anh/${albumId}/anh`, { anh: [{ loai: 'ANH_360', id: photo360Id }] }).expect(403);
    const added = (await api(t.app, chief).post(`/album-anh/${albumId}/anh`, {
      anh: [{ loai: 'ANH_360', id: photo360Id, chuThich: 'Trụ T3 sau tháo ván khuôn' }, { loai: 'ANH_HIEN_TRUONG', id: diaryPhotoId }, { loai: 'ANH_360', id: photo360Id }],
    }).expect(201)).body;
    expect(added).toEqual({ daThem: 2, boQuaTrung: 1 });
    const again = (await api(t.app, chief).post(`/album-anh/${albumId}/anh`, { anh: [{ loai: 'ANH_HIEN_TRUONG', id: diaryPhotoId }] }).expect(201)).body;
    expect(again).toEqual({ daThem: 0, boQuaTrung: 1 });
    const detail = (await api(t.app, chief).get(`/album-anh/${albumId}`).expect(200)).body;
    expect(detail.anh).toHaveLength(2);
    expect(detail.anh[0]).toMatchObject({ loai: 'ANH_360', chuThich: 'Trụ T3 sau tháo ván khuôn', conTep: true });
    await api(t.app, engineer).get(`/album-anh/${albumId}/anh/${detail.anh[1].id}/tep`).expect(200);
  });

  it('SX-5: chỉ chia sẻ cho chủ đầu tư, tư vấn giám sát của dự án; hạn bắt buộc, tối đa theo cấu hình kho hồ sơ', async () => {
    const share = (body: object) => api(t.app, chief).post(`/album-anh/${albumId}/chia-se`, body);
    await share({ nguoiDungId: owner.id, lyDo: 'Giao ban' }).expect(400);
    await share({ nguoiDungId: owner.id, hetHan: future(-1), lyDo: 'Giao ban' }).expect(400);
    await share({ nguoiDungId: owner.id, hetHan: future(31), lyDo: 'Giao ban' }).expect(400);
    await share({ nguoiDungId: owner.id, hetHan: future(7) }).expect(400);
    await share({ nguoiDungId: sub.id, hetHan: future(7), lyDo: 'Giao ban' }).expect(400);
    await share({ nguoiDungId: tvgsOther.id, hetHan: future(7), lyDo: 'Giao ban' }).expect(400);
    await share({ nguoiDungId: engineer.id, hetHan: future(7), lyDo: 'Giao ban' }).expect(400);
    await api(t.app, engineer).post(`/album-anh/${albumId}/chia-se`, { nguoiDungId: owner.id, hetHan: future(7), lyDo: 'Giao ban' }).expect(403);

    const people = (await api(t.app, chief).get(`/album-anh/${albumId}/nguoi-nhan`).expect(200)).body.map((person: { id: string }) => person.id);
    expect(people).toEqual(expect.arrayContaining([owner.id, tvgs.id]));
    expect(people).not.toContain(sub.id);
    expect(people).not.toContain(tvgsOther.id);

    const made = (await share({ nguoiDungId: owner.id, hetHan: future(7), lyDo: 'Họp giao ban tuần 49' }).expect(201)).body;
    expect(made).toMatchObject({ nguoiDungId: owner.id, choTai: false, conHieuLuc: true, soLanMo: 0 });
    const audit = await t.prisma.auditLog.findFirst({ where: { entityType: 'PhotoAlbumShare', entityId: made.id, action: 'CHIA_SE_NGOAI' } });
    expect(audit).not.toBeNull();
  });

  it('SX-5: chủ đầu tư mở album, xem ảnh (không tải được khi chỉ cho xem); mỗi lần ghi nhật ký truy cập và lượt xem; không lộ tọa độ', async () => {
    const mine = (await api(t.app, owner).get('/album-anh/duoc-chia-se').expect(200)).body;
    expect(mine).toHaveLength(1);
    const shareId = mine[0].id as string;
    expect(mine[0]).toMatchObject({ ten: 'Giao ban tuần 49', soAnh: 2, choTai: false });

    const opened = (await api(t.app, owner).get(`/album-anh/duoc-chia-se/${shareId}`).expect(200)).body;
    expect(opened.anh).toHaveLength(2);
    const text = JSON.stringify(opened);
    expect(text).not.toMatch(/21\.0285|105\.8542|latitude|kinhDo|viDo/);
    expect(text).not.toContain(photo360Id);

    const itemId = opened.anh[1].id as string;
    const view = await api(t.app, owner).get(`/album-anh/duoc-chia-se/${shareId}/anh/${itemId}/tep?xem=1`).expect(200);
    expect(view.headers['content-type']).toMatch(/image\/png/);
    await api(t.app, owner).get(`/album-anh/duoc-chia-se/${shareId}/anh/${itemId}/tep`).expect(403);

    // Người khác (kể cả TVGS cùng dự án chưa được chia sẻ) dùng mã chia sẻ này → 403; tài khoản ngoài không gọi được đường dẫn nội bộ.
    await api(t.app, tvgs).get(`/album-anh/duoc-chia-se/${shareId}`).expect(403);
    await api(t.app, sub).get('/album-anh/duoc-chia-se').expect(403);
    await api(t.app, owner).get(`/album-anh/${albumId}`).expect(403);
    await api(t.app, owner).get(`/du-an/${projectId}/album-anh`).expect(403);

    const logs = await t.prisma.accessLog.findMany({ where: { category: 'ALBUM_ANH_CHIA_SE_NGOAI', userId: owner.id }, orderBy: { at: 'asc' } });
    expect(logs.map((row) => (row.detail as { thaoTac: string }).thaoTac)).toEqual(['MO_ALBUM', 'XEM_ANH']);
    expect(logs.every((row) => row.projectId === projectId)).toBe(true);

    const views = (await api(t.app, chief).get(`/album-anh/${albumId}/luot-xem`).expect(200)).body;
    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({ nguoiDungId: owner.id, thaoTac: 'XEM_ANH', anhId: itemId });
    await api(t.app, engineer).get(`/album-anh/${albumId}/luot-xem`).expect(403);
    const detail = (await api(t.app, chief).get(`/album-anh/${albumId}`).expect(200)).body;
    expect(detail.chiaSe[0]).toMatchObject({ soLanMo: 2, nguoiDung: expect.stringContaining('CHU_DAU_TU') });
  });

  it('SX-5: cho tải thì tải được; bỏ ảnh khỏi album thì người ngoài không mở được ảnh đó; thu hồi, hết hạn → 403', async () => {
    const made = (await api(t.app, chief).post(`/album-anh/${albumId}/chia-se`, { nguoiDungId: tvgs.id, hetHan: future(3), lyDo: 'Xác nhận khối lượng đợt 3', choTai: true }).expect(201)).body;
    const opened = (await api(t.app, tvgs).get(`/album-anh/duoc-chia-se/${made.id}`).expect(200)).body;
    const [first, second] = opened.anh as { id: string }[];
    const download = await api(t.app, tvgs).get(`/album-anh/duoc-chia-se/${made.id}/anh/${first.id}/tep`).expect(200);
    expect(download.headers['content-disposition']).toMatch(/^attachment/);

    await api(t.app, engineer).delete(`/album-anh/${albumId}/anh/${second.id}`).expect(403);
    await api(t.app, chief).delete(`/album-anh/${albumId}/anh/${second.id}`).expect(200);
    await api(t.app, tvgs).get(`/album-anh/duoc-chia-se/${made.id}/anh/${second.id}/tep?xem=1`).expect(404);

    await api(t.app, tvgs).post(`/album-anh/chia-se/${made.id}/thu-hoi`, {}).expect(403);
    await api(t.app, chief).post(`/album-anh/chia-se/${made.id}/thu-hoi`, { lyDo: 'Đã họp xong' }).expect(201);
    await api(t.app, chief).post(`/album-anh/chia-se/${made.id}/thu-hoi`, {}).expect(400);
    await api(t.app, tvgs).get(`/album-anh/duoc-chia-se/${made.id}`).expect(403);
    expect((await api(t.app, tvgs).get('/album-anh/duoc-chia-se').expect(200)).body).toEqual([]);

    const ownerShare = await t.prisma.photoAlbumShare.findFirstOrThrow({ where: { userId: owner.id, albumId } });
    await t.prisma.photoAlbumShare.update({ where: { id: ownerShare.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await api(t.app, owner).get(`/album-anh/duoc-chia-se/${ownerShare.id}`).expect(403);
  });
});
