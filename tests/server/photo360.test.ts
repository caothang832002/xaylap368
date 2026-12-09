// docs/71: ảnh 360 đặt tay trên bản vẽ, cảnh báo tỷ lệ, so cùng điểm qua ngày. Bộ xem không chạy ở đây.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { imageSize, ratioNote, spotKeyOf } from '../../app/server/src/photos/equirect.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('ảnh 360: hàm thuần', () => {
  it('đọc kích thước PNG và cảnh báo khi không gần 2:1', () => {
    expect(imageSize(png(2000, 1000))).toEqual({ width: 2000, height: 1000 });
    expect(ratioNote(2000, 1000)).toBeNull();
    expect(ratioNote(1000, 1000)).toMatch(/không gần 2:1/);
    expect(spotKeyOf('  Mố  M1  ')).toBe('Mố M1');
  });

  it('trang ảnh 360 không kéo three vào bó chính', () => {
    const page = readFileSync(new URL('../../app/web/src/pages/Photo360Page.tsx', import.meta.url), 'utf8');
    const app = readFileSync(new URL('../../app/web/src/App.tsx', import.meta.url), 'utf8');
    expect(page).not.toMatch(/from 'three'/);
    expect(page).toContain("import('../photos/Photo360View')");
    expect(app).not.toMatch(/from 'three'|web-ifc/);
  });
});

describe.skipIf(!hasDatabase)('ảnh 360 trên bản vẽ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let revisionId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường ảnh 360 giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const drawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('BV'), title: 'Mặt bằng giả lập', createdById: engineer.id } })).id;
    revisionId = (await t.prisma.drawingRevision.create({ data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: engineer.id } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('hai ngày cùng điểm thì nhóm được; tỷ lệ lệch vẫn lưu; người dự án khác không thấy', async () => {
    const first = (await api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), 'a.png', { diem: 'Mố M1', xPhanVan: '1000', yPhanVan: '2000', ngay: '2026-12-01' }).expect(201)).body;
    expect(first.canhBaoTyLe).toBeNull();
    const second = (await api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(800, 800), 'b.png', { diem: '  Mố   M1 ', xPhanVan: '1000', yPhanVan: '2000', ngay: '2026-12-08' }).expect(201)).body;
    expect(second.canhBaoTyLe).toMatch(/không gần 2:1/);
    expect(second.diem).toBe('Mố M1');
    const board = (await api(t.app, engineer).get(`/du-an/${projectId}/anh-360?diem=${encodeURIComponent('Mố M1')}`).expect(200)).body;
    expect(board.diem).toHaveLength(1);
    expect(board.diem[0].anh.map((shot: { id: string }) => shot.id)).toEqual([first.id, second.id]);
    const outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: await createProject(t.prisma) }]);
    await api(t.app, outsider).get(`/anh-360/${first.id}/tep`).expect(404);
  });
});
