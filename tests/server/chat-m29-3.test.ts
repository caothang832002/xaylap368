// M29-3 (docs/62 mục 3.2, 4.2, 4.5, 4.8): tệp, ảnh thu nhỏ, vị trí, tìm bỏ dấu, tải tin theo trang.
// Kho hồ sơ (M28) chưa làm: tệp quá cỡ chỉ được gợi ý, không lưu và không tự cấp quyền.
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { LIEN_LAC_SETTING_KEY } from '../../app/server/src/chat/chat-config.js';
import { deviceMapLink, FILE_TYPE_REJECTED, fileTooLarge, inspectChatFile, WAREHOUSE_HINT } from '../../app/server/src/chat/chat-files.js';
import { coordinateText, foldVietnamese, MESSAGE_PAGE_SIZE, roundAccuracyMeters, searchTextOf } from '../../app/server/src/chat/chat-rules.js';
import { encodeSolidPng } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { Prisma } from '../../app/server/src/generated/prisma/client.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const NOT_IN = 'Bạn không ở trong cuộc trò chuyện này.';

describe('M29-3: quy tắc tệp, vị trí và tìm chữ', () => {
  it('bỏ dấu, gom khoảng trắng và đổi đ thành d', () => {
    expect(foldVietnamese('Biên bản nghiệm thu cầu')).toBe('bien ban nghiem thu cau');
    expect(foldVietnamese('  Đường   Cầu  ')).toBe('duong cau');
    expect(searchTextOf(['Cầu vượt', '  '])).toBe('cau vuot');
    expect(searchTextOf(['', '   '])).toBeNull();
  });

  it('trang tin mặc định là 30 và độ chính xác làm tròn mét', () => {
    expect(MESSAGE_PAGE_SIZE).toBe(30);
    expect(roundAccuracyMeters(15.4)).toBe(15);
    expect(roundAccuracyMeters(15.5)).toBe(16);
    expect(roundAccuracyMeters(0)).toBe(0);
  });

  it('tọa độ giữ chuỗi hợp lệ, làm tròn số thực về 6 chữ số, từ chối ngoài khoảng', () => {
    expect(coordinateText('10.762622', 90)).toBe('10.762622');
    expect(coordinateText(10.5, 90)).toBe('10.5');
    expect(coordinateText(-180, 180)).toBe('-180');
    expect(coordinateText(95, 90)).toBeNull();
    expect(coordinateText('10.7626229', 90)).toBeNull();
    expect(coordinateText('không', 90)).toBeNull();
  });

  it('liên kết bản đồ chỉ là geo và không có địa chỉ mạng', () => {
    const link = deviceMapLink('10.762622', '106.660172');
    expect(link).toBe('geo:10.762622,106.660172');
    expect(link).not.toMatch(/https?:|maps\.google|openstreetmap|mapbox/i);
  });

  it('chữ ký đúng loại thì nhận, tệp chạy được thì chặn kể cả khi đổi đuôi', () => {
    const png = encodeSolidPng(8, 8);
    expect(inspectChatFile('anh.png', png)).toMatchObject({ ok: true, kind: 'ANH', thumbnail: true, mimeType: 'image/png' });
    expect(inspectChatFile('ghi-chu.txt', Buffer.from('bien ban'))).toMatchObject({ ok: true, kind: 'TEP', thumbnail: false });
    expect(inspectChatFile('hop-dong.pdf', Buffer.from('%PDF-1.4\n'))).toMatchObject({ ok: true, kind: 'TEP' });
    expect(inspectChatFile('hop-dong.pdf', Buffer.from([0x4d, 0x5a, 0x90, 0x00]))).toMatchObject({ ok: false, message: FILE_TYPE_REJECTED });
    expect(inspectChatFile('chay.js', Buffer.from('console.log(1)'))).toMatchObject({ ok: false, message: FILE_TYPE_REJECTED });
    expect(inspectChatFile('lenh.txt', Buffer.from('#!/bin/sh\necho'))).toMatchObject({ ok: false, message: FILE_TYPE_REJECTED });
    expect(inspectChatFile('trong.txt', Buffer.alloc(0)).ok).toBe(false);
    expect(fileTooLarge(1024 * 1024 + 1, 1)).toBe(true);
    expect(fileTooLarge(1024 * 1024, 1)).toBe(false);
    expect(WAREHOUSE_HINT).toContain('Đưa vào kho hồ sơ và gửi liên kết');
  });
});

describe.skipIf(!hasDatabase)('M29-3: API tệp, vị trí, tìm và phân trang', () => {
  let ctx: TestApp;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectId = await createProject(ctx.prisma, 'Dự án tệp nhắn tin');
  }, 60_000);

  afterAll(async () => {
    await ctx.close();
  });

  async function staff(role: 'KY_THUAT_HIEN_TRUONG' | 'QUAN_TRI' | 'THU_KHO' = 'KY_THUAT_HIEN_TRUONG', onProject: string | null = projectId): Promise<TestUser> {
    const company = role === 'QUAN_TRI';
    return createUser(ctx.prisma, [{ role, projectId: company ? null : onProject }]);
  }

  async function pair(): Promise<{ a: TestUser; b: TestUser; id: string }> {
    const a = await staff();
    const b = await staff();
    const opened = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: b.id }).expect(200);
    return { a, b, id: opened.body.id as string };
  }

  async function withSetting(patch: object, run: () => Promise<void>): Promise<void> {
    const before = await ctx.prisma.appSetting.findUnique({ where: { key: LIEN_LAC_SETTING_KEY } });
    const admin = await staff('QUAN_TRI');
    try {
      await api(ctx.app, admin).put('/lien-lac/cau-hinh', patch).expect(200);
      await run();
    } finally {
      if (before) await ctx.prisma.appSetting.update({ where: { key: LIEN_LAC_SETTING_KEY }, data: { value: before.value as Prisma.InputJsonValue } });
      else await ctx.prisma.appSetting.deleteMany({ where: { key: LIEN_LAC_SETTING_KEY } });
    }
  }

  async function binary(user: TestUser, url: string) {
    return api(ctx.app, user).get(url).buffer(true).parse((incoming, cb) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => cb(null, Buffer.concat(chunks)));
    });
  }

  it('ảnh png có ảnh thu nhỏ, người ngoài cuộc và đường /tep chung không đọc được', async () => {
    const { a, b, id } = await pair();
    const stranger = await staff();
    const admin = await staff('QUAN_TRI');
    const png = encodeSolidPng(40, 24);
    const sent = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, png, 'hien-truong.png', { clientMessageId: randomUUID() }).expect(201);
    expect(sent.body.loai).toBe('ANH');
    expect(sent.body.tep).toHaveLength(1);
    const file = sent.body.tep[0];
    expect(file.coThuNho).toBe(true);
    expect(file.duongDan).toBe(`/lien-lac/cuoc-tro-chuyen/${id}/tep/${file.id}`);
    expect(file.thuNho).toBe(`${file.duongDan}/thu-nho`);
    expect(file.duongDan.startsWith('/api')).toBe(false);
    expect(JSON.stringify(file)).not.toContain('storageKey');

    const original = await binary(b, file.duongDan);
    expect(original.status).toBe(200);
    expect(sha256(original.body as Buffer)).toBe(file.sha256);
    expect(Buffer.compare(original.body as Buffer, png)).toBe(0);
    const thumb = await binary(b, file.thuNho);
    expect(thumb.status).toBe(200);
    expect(String(thumb.headers['content-type'])).toContain('image/jpeg');
    expect((thumb.body as Buffer)[0]).toBe(0xff);
    expect((thumb.body as Buffer)[1]).toBe(0xd8);

    const denied = await api(ctx.app, stranger).get(file.duongDan);
    expect(denied.status).toBe(403);
    expect(denied.body.message).toBe(NOT_IN);
    await api(ctx.app, admin).get(`/tep/${file.id}`).expect(404);
    await api(ctx.app, admin).get(`/tep/${file.id}/kiem-tra`).expect(404);
    await api(ctx.app, admin).get(`/tep?doiTuong=ChatMessage&doiTuongId=${sent.body.id}`).expect(404);

    const guest = await createUser(ctx.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await ctx.prisma.user.update({ where: { id: guest.id }, data: { external: true } });
    await api(ctx.app, guest).get(`/tep?doiTuong=ChatMessage&doiTuongId=${sent.body.id}`).expect(404);

    const otherProject = await createProject(ctx.prisma, 'Dự án kia');
    const peer = await staff('KY_THUAT_HIEN_TRUONG', otherProject);
    const direct = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: peer.id }).expect(200);
    const note = Buffer.from('bien ban 1-1');
    const dm = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${direct.body.id}/tep`, note, 'ghi-chu.txt', { clientMessageId: randomUUID() }).expect(201);
    const stored = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: dm.body.tep[0].id } });
    expect(stored.projectId).toBeNull();
    const got = await binary(peer, dm.body.tep[0].duongDan);
    expect(got.status).toBe(200);
    expect(sha256(got.body as Buffer)).toBe(dm.body.tep[0].sha256);
  }, 60_000);

  it('thủ kho của dự án không đọc tệp nhóm dự án qua nhắn tin hay đường /tep', async () => {
    const admin = await staff('QUAN_TRI');
    const site = await createProject(ctx.prisma, 'Dự án nhóm tệp');
    await ctx.prisma.project.update({ where: { id: site }, data: { phaseCode: 'THI_CONG' } });
    const engineer = await createUser(ctx.prisma, []);
    const keeper = await createUser(ctx.prisma, []);
    await api(ctx.app, admin).post(`/nguoi-dung/${engineer.id}/vai-tro`, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: site }).expect(201);
    await api(ctx.app, admin).post(`/nguoi-dung/${keeper.id}/vai-tro`, { vaiTro: 'THU_KHO', duAnId: site }).expect(201);
    const list = await api(ctx.app, engineer).get('/lien-lac/cuoc-tro-chuyen').expect(200);
    const group = list.body.cuoc.find((row: { loai: string; duAnId: string | null }) => row.loai === 'DU_AN' && row.duAnId === site);
    expect(group).toBeTruthy();
    const sent = await api(ctx.app, engineer).upload(`/lien-lac/cuoc-tro-chuyen/${group.id}/tep`, Buffer.from('%PDF-1.4\nnhom'), 'nhom.pdf', { clientMessageId: randomUUID() }).expect(201);
    const row = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: sent.body.tep[0].id } });
    expect(row.projectId).toBe(site);
    const chat = await api(ctx.app, keeper).get(sent.body.tep[0].duongDan);
    expect(chat.status).toBe(403);
    expect(chat.body.message).toBe(NOT_IN);
    await api(ctx.app, keeper).get(`/tep/${sent.body.tep[0].id}`).expect(404);
    await api(ctx.app, admin).get(`/tep/${sent.body.tep[0].id}`).expect(404);
  }, 60_000);

  it('tệp quá cỡ được gợi ý đưa vào kho, tệp chạy được quá cỡ thì bị chặn loại', async () => {
    const { a, id } = await pair();
    const beforeFiles = await ctx.prisma.attachment.count({ where: { uploadedById: a.id, entityType: 'ChatMessage' } });
    const beforeDocs = await ctx.prisma.projectDocument.count({ where: { projectId } });
    await withSetting({ kichThuocTepToiDaMb: 1 }, async () => {
      const exe = Buffer.alloc(1024 * 1024 + 64, 0x41);
      exe[0] = 0x4d;
      exe[1] = 0x5a;
      const blocked = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, exe, 'hop-dong.pdf', { clientMessageId: randomUUID() }).expect(400);
      expect(blocked.body.message).toBe(FILE_TYPE_REJECTED);
      expect(String(blocked.body.message)).not.toContain('Đưa vào kho hồ sơ');

      const big = Buffer.alloc(1024 * 1024 + 64, 0x41);
      const hinted = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, big, 'ghi-chu.txt', { clientMessageId: randomUUID() }).expect(400);
      expect(hinted.body.message).toContain('Đưa vào kho hồ sơ và gửi liên kết');
      expect(hinted.body.goiY).toBe('KHO_HO_SO');
      expect(hinted.body.tuCapQuyen).toBe(false);
    });
    expect(await ctx.prisma.attachment.count({ where: { uploadedById: a.id, entityType: 'ChatMessage' } })).toBe(beforeFiles);
    expect(await ctx.prisma.projectDocument.count({ where: { projectId } })).toBe(beforeDocs);
  }, 60_000);

  it('chặn loại tệp sai, nhận pdf và txt, gửi lại cùng mã thì một tệp', async () => {
    const { a, b, id } = await pair();
    const c = await staff();
    const other = await api(ctx.app, a).post('/lien-lac/mot-mot', { nguoiId: c.id }).expect(200);
    const mz = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from([0x4d, 0x5a, 0x00]), 'hop-dong.pdf', { clientMessageId: randomUUID() }).expect(400);
    expect(mz.body.message).toBe(FILE_TYPE_REJECTED);
    const js = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('console.log(1)'), 'chay.js', { clientMessageId: randomUUID() }).expect(400);
    expect(js.body.message).toBe(FILE_TYPE_REJECTED);
    const bang = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('#!/bin/sh\necho'), 'lenh.txt', { clientMessageId: randomUUID() }).expect(400);
    expect(bang.body.message).toBe(FILE_TYPE_REJECTED);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, {}).expect(400);

    const pdf = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('%PDF-1.4\nx'), 'hop-dong.pdf', { clientMessageId: randomUUID() }).expect(201);
    expect(pdf.body.loai).toBe('TEP');
    const txtName = `bien-ban-${uniq('tep')}.txt`;
    const clientMessageId = randomUUID();
    const firstBytes = Buffer.from('noi dung goc');
    const first = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, firstBytes, txtName, { clientMessageId }).expect(201);
    const second = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('noi dung khac'), txtName, { clientMessageId }).expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(await ctx.prisma.attachment.count({ where: { entityType: 'ChatMessage', entityId: first.body.id } })).toBe(1);
    const downloaded = await binary(b, first.body.tep[0].duongDan);
    expect(Buffer.compare(downloaded.body as Buffer, firstBytes)).toBe(0);
    const clash = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${other.body.id}/tep`, Buffer.from('khac cuoc'), 'khac.txt', { clientMessageId }).expect(409);
    expect(clash.body.message).toBe('Mã tin này đã dùng ở cuộc trò chuyện khác.');

    const found = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(txtName.slice(0, 18))}`).expect(200);
    expect(found.body.tin.some((row: { id: string }) => row.id === first.body.id)).toBe(true);
    const listed = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tep`).expect(200);
    expect(listed.body.tep.some((row: { id: string }) => row.id === first.body.tep[0].id)).toBe(true);
    const noThumb = await api(ctx.app, b).get(`${first.body.tep[0].duongDan}/thu-nho`);
    expect(noThumb.status).toBe(400);
    expect(noThumb.body.message).toBe('Tệp này không có ảnh thu nhỏ.');
  }, 60_000);

  it('chú thích ảnh là nội dung và tìm được', async () => {
    const { a, b, id } = await pair();
    const sent = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, encodeSolidPng(8, 8), 'anh.png', {
      clientMessageId: randomUUID(),
      noiDung: 'Biên bản hiện trường',
    }).expect(201);
    expect(sent.body.loai).toBe('ANH');
    expect(sent.body.noiDung).toBe('Biên bản hiện trường');
    const found = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent('bien ban hien truong')}`).expect(200);
    expect(found.body.tin.map((row: { id: string }) => row.id)).toContain(sent.body.id);
  });

  it('vị trí trả liên kết geo, tìm theo nhãn bỏ dấu, thu hồi thì mất', async () => {
    const { a, b, id } = await pair();
    const sent = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
      clientMessageId: randomUUID(),
      loai: 'VI_TRI',
      viDo: 10.762622,
      kinhDo: 106.660172,
      doChinhXac: 15.4,
      nhan: 'Cầu vượt ngã tư',
    }).expect(201);
    expect(sent.body.loai).toBe('VI_TRI');
    expect(Number(sent.body.viTri.viDo)).toBeCloseTo(10.762622, 5);
    expect(Number(sent.body.viTri.kinhDo)).toBeCloseTo(106.660172, 5);
    expect(sent.body.viTri.doChinhXac).toBe(15);
    expect(sent.body.viTri.nhan).toBe('Cầu vượt ngã tư');
    expect(sent.body.viTri.lienKet).toBe(`geo:${sent.body.viTri.viDo},${sent.body.viTri.kinhDo}`);
    expect(JSON.stringify(sent.body)).not.toMatch(/https?:|maps\.google|openstreetmap|mapbox/i);
    const reply = await api(ctx.app, b).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
      clientMessageId: randomUUID(),
      noiDung: 'đã thấy',
      traLoiId: sent.body.id,
    }).expect(201);
    expect(reply.body.traLoi.trichDan).toBe('Cầu vượt ngã tư');

    const found = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent('cau vuot')}`).expect(200);
    expect(found.body.tin.map((row: { id: string }) => row.id)).toContain(sent.body.id);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
      clientMessageId: randomUUID(),
      loai: 'VI_TRI',
      viDo: 95,
      kinhDo: 106,
    }).expect(400);

    const recalled = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${sent.body.id}/thu-hoi`).expect(200);
    expect(recalled.body.viTri).toBeNull();
    expect(recalled.body.noiDung).toBeNull();
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent('cau vuot')}`)).body.tin).toEqual([]);
  });

  it('tìm bỏ dấu trong nội dung và mất sau khi thu hồi', async () => {
    const { a, b, id } = await pair();
    const sent = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
      clientMessageId: randomUUID(),
      noiDung: 'Biên bản nghiệm thu cầu',
    }).expect(201);
    for (const q of ['bien ban', 'NGHIEM THU', 'cau']) {
      const found = await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(q)}`).expect(200);
      expect(found.body.tin.map((row: { id: string }) => row.id)).toContain(sent.body.id);
    }
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${sent.body.id}/thu-hoi`).expect(200);
    expect((await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=bien%20ban`)).body.tin).toEqual([]);
  });

  it('tải tin cũ theo trang 30, trang sau không trùng', async () => {
    const { a, id } = await pair();
    for (let index = 1; index <= 35; index += 1) {
      await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, { clientMessageId: randomUUID(), noiDung: `trang ${index}` }).expect(201);
    }
    const page = await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin`).expect(200);
    expect(page.body.tin).toHaveLength(30);
    expect(page.body.conTrang).toBe(true);
    expect(page.body.truocSeq).toBe(page.body.tin[0].seq);
    const older = await api(ctx.app, a).get(`/lien-lac/cuoc-tro-chuyen/${id}/tin?truocSeq=${page.body.truocSeq}`).expect(200);
    expect(older.body.tin).toHaveLength(5);
    expect(older.body.conTrang).toBe(false);
    expect(older.body.truocSeq).toBeNull();
    const seqs = [...older.body.tin, ...page.body.tin].map((row: { seq: number }) => row.seq);
    const ids = [...older.body.tin, ...page.body.tin].map((row: { id: string }) => row.id);
    expect(new Set(ids).size).toBe(35);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(seqs[34] - seqs[0]).toBe(34);
  }, 60_000);

  it('thu hồi tin tệp thì mất tệp, ảnh và kết quả tìm', async () => {
    const { a, b, id } = await pair();
    const name = `thu-hoi-${uniq('tep')}.txt`;
    const sent = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('se thu hoi'), name, { clientMessageId: randomUUID() }).expect(201);
    const row = await ctx.prisma.attachment.findUniqueOrThrow({ where: { id: sent.body.tep[0].id } });
    await access(join(uploadDir(), row.storageKey));
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin/${sent.body.id}/thu-hoi`).expect(200);
    await api(ctx.app, b).get(sent.body.tep[0].duongDan).expect(404);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tep`)).body.tep).toEqual([]);
    expect((await api(ctx.app, b).get(`/lien-lac/cuoc-tro-chuyen/${id}/tim?q=${encodeURIComponent(name)}`)).body.tin).toEqual([]);
    expect(await ctx.prisma.attachment.count({ where: { id: row.id } })).toBe(0);
    await expect(access(join(uploadDir(), row.storageKey))).rejects.toThrow();
  });

  it('nhóm đã lưu trữ và phân hệ tắt thì không gửi tệp hay vị trí', async () => {
    const a = await staff();
    const b = await staff();
    const group = await api(ctx.app, a).post('/lien-lac/nhom', { ten: 'Nhóm đóng tệp', thanhVienIds: [b.id] }).expect(201);
    await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/luu-tru`).expect(200);
    const archivedFile = await api(ctx.app, a).upload(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/tep`, Buffer.from('khong'), 'khong.txt', { clientMessageId: randomUUID() }).expect(400);
    expect(archivedFile.body.message).toBe('Nhóm đã lưu trữ, không gửi thêm được.');
    const archivedPlace = await api(ctx.app, a).post(`/lien-lac/cuoc-tro-chuyen/${group.body.id}/tin`, {
      clientMessageId: randomUUID(),
      loai: 'VI_TRI',
      viDo: 10,
      kinhDo: 106,
    }).expect(400);
    expect(archivedPlace.body.message).toBe('Nhóm đã lưu trữ, không gửi thêm được.');

    const { a: sender, id } = await pair();
    await withSetting({ batNhanTin: false }, async () => {
      const file = await api(ctx.app, sender).upload(`/lien-lac/cuoc-tro-chuyen/${id}/tep`, Buffer.from('tat'), 'tat.txt', { clientMessageId: randomUUID() }).expect(400);
      expect(file.body.message).toBe('Phân hệ nhắn tin đang tắt.');
      const place = await api(ctx.app, sender).post(`/lien-lac/cuoc-tro-chuyen/${id}/tin`, {
        clientMessageId: randomUUID(),
        loai: 'VI_TRI',
        viDo: '10.5',
        kinhDo: '106.5',
      }).expect(400);
      expect(place.body.message).toBe('Phân hệ nhắn tin đang tắt.');
    });
  });
});
