// GD-21: ảnh hiện trường giả lập giống ảnh chụp thật (data/gia-lap/anh-cong-truong) thay cho hình vẽ và ảnh 1×1 điểm; bước thay ảnh cũ
// đã nạp chỉ đụng tệp do lệnh nạp tạo, mọi bản ghi dùng chung tệp cùng đổi, chạy lại không làm gì thêm.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readStoredFile, storeFile } from '../../app/server/src/attachments/file-store.js';
import { thumbnailStoragePath } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { fakeSitePhotoPng } from '../../app/server/src/seed/fake-image-draw.js';
import { cameraPhotoKind, FAKE_PHOTO_KINDS, fakeSitePhoto, replaceOldFakePhotos } from '../../app/server/src/seed/fake-site-photos.js';
import { createProject, createTestApp, hasDatabase, type TestApp } from './helpers/app.js';

const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('GD-21: ảnh công trường giả lập (không cần cơ sở dữ liệu)', () => {
  it('đủ 8 loại, mỗi loại ít nhất 3 ảnh JPEG; cùng khóa ra cùng ảnh, khóa khác nhau ra nhiều ảnh khác nhau', () => {
    for (const kind of FAKE_PHOTO_KINDS) {
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const f = fakeSitePhoto(kind, `${kind}:${i}`, 'x');
        expect(f.type).toBe('image/jpeg');
        expect(f.name).toBe('anh-gia-lap.jpg');
        expect(isJpeg(f.content)).toBe(true);
        expect(f.content.length).toBeLessThan(2 * 1024 * 1024); // giới hạn ảnh camera của cổng nhận
        seen.add(sha(f.content));
      }
      expect(seen.size, kind).toBeGreaterThanOrEqual(3);
      expect(sha(fakeSitePhoto(kind, 'cung-khoa', 'x').content)).toBe(sha(fakeSitePhoto(kind, 'cung-khoa', 'y').content));
    }
  });

  it('ảnh camera theo loại camera trong khóa sự kiện tuần M24', () => {
    expect(cameraPhotoKind('GL-M24-TUAN-2026-12-10-anh-07-cong')).toBe('cong');
    expect(cameraPhotoKind('GL-M24-TUAN-2026-12-10-anh-16-bai')).toBe('bai');
    expect(cameraPhotoKind('GL-M24-TUAN-2026-12-10-anh-07-may')).toBe('may');
    expect(cameraPhotoKind('GL-M24-TUAN-2026-12-10-anh-11-toan-canh')).toBe('toan-canh');
    expect(cameraPhotoKind('GL-M24-TUAN-2026-12-10-khong-mu-0912')).toBe('toan-canh');
  });

  it('thiếu thư mục ảnh thì quay về ảnh PNG vẽ sẵn', () => {
    const old = process.env.SEED_ANH_CONG_TRUONG_DIR;
    process.env.SEED_ANH_CONG_TRUONG_DIR = `/tmp/khong-co-${randomUUID()}`;
    try {
      const f = fakeSitePhoto('ton-tai', 'k', 'Tồn tại');
      expect(f).toMatchObject({ name: 'anh-gia-lap.png', type: 'image/png' });
      expect(f.content.equals(fakeSitePhotoPng('Tồn tại'))).toBe(true);
    } finally {
      if (old === undefined) delete process.env.SEED_ANH_CONG_TRUONG_DIR;
      else process.env.SEED_ANH_CONG_TRUONG_DIR = old;
    }
  });
});

describe.skipIf(!hasDatabase)('GD-21: thay ảnh giả lập đã nạp', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t?.close();
  });

  async function addFile(projectId: string, fileName: string, mimeType: string, content: Buffer, entityType = 'SiteIssue', storageKey?: string) {
    const key = storageKey ?? `${sha(content).slice(0, 2)}/${randomUUID()}`;
    if (!storageKey) await storeFile(key, content, mimeType);
    return t.prisma.attachment.create({
      data: { projectId, entityType, entityId: randomUUID(), fileName, mimeType, size: content.length, sha256: sha(content), storageKey: key },
    });
  }

  it('ảnh seed cũ (SVG, PNG vẽ) đổi sang JPEG; bản ghi dùng chung tệp cùng đổi; ảnh người dùng tải lên giữ nguyên; chạy lại không đổi gì', async () => {
    const projectId = await createProject(t.prisma);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    const issue = await addFile(projectId, 'anh-gia-lap.svg', 'image/svg+xml', svg, 'SiteIssue');
    const handover = await addFile(projectId, 'anh-ban-giao-gia-lap.png', 'image/png', fakeSitePhotoPng('Bàn giao'), 'WipHandover');
    // Bản ghi khác dùng chung khóa lưu với ảnh bàn giao (như ảnh camera được chép sang nhật ký).
    const copy = await addFile(projectId, 'anh-ban-giao-gia-lap.png', 'image/png', fakeSitePhotoPng('Bàn giao'), 'SiteDiary', handover.storageKey);
    const user = await addFile(projectId, 'anh-gia-lap.jpg', 'image/jpeg', Buffer.from(`ảnh người dùng ${randomUUID()}`), 'SiteIssue');
    // Ảnh thu nhỏ cũ của ảnh bàn giao phải bị xóa.
    const thumb = thumbnailStoragePath(handover.storageKey);
    mkdirSync(dirname(thumb), { recursive: true });
    writeFileSync(thumb, 'cu');

    const first = await replaceOldFakePhotos(t.prisma, { projectIds: [projectId] });
    expect(first).toEqual({ tep: 2, banGhi: 3 });

    const rows = await t.prisma.attachment.findMany({ where: { projectId }, orderBy: { id: 'asc' } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of [issue.id, handover.id, copy.id]) {
      const r = byId.get(id)!;
      expect(r.mimeType).toBe('image/jpeg');
      expect(r.fileName).toMatch(/\.jpg$/);
      const content = await readStoredFile(r.storageKey);
      expect(isJpeg(content)).toBe(true);
      expect(sha(content)).toBe(r.sha256);
      expect(content.length).toBe(r.size);
    }
    expect(byId.get(issue.id)!.fileName).toBe('anh-gia-lap.jpg');
    expect(byId.get(handover.id)!.fileName).toBe('anh-ban-giao-gia-lap.jpg');
    expect(byId.get(copy.id)!.storageKey).toBe(byId.get(handover.id)!.storageKey);
    expect(byId.get(user.id)).toEqual(user);
    // Tệp cũ và ảnh thu nhỏ cũ đã xóa.
    await expect(readStoredFile(issue.storageKey)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readStoredFile(handover.storageKey)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(existsSync(thumb)).toBe(false);

    expect(await replaceOldFakePhotos(t.prisma, { projectIds: [projectId] })).toEqual({ tep: 0, banGhi: 0 });
    expect(await t.prisma.attachment.findMany({ where: { projectId }, orderBy: { id: 'asc' } })).toEqual(rows);
  });
});
