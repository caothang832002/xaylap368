// docs/73 SX-2: điểm chụp 360 cố định trên mặt bằng, xem theo ngày, so hai ngày cạnh nhau.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('SX-2: bộ xem 360 không vào bó chính', () => {
  it('màn hình điểm chụp chỉ tải bộ xem khi bấm xem', () => {
    const source = readFileSync(new URL('../../app/web/src/photos/CapturePoints.tsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from 'three'/);
    expect(source).toContain("import('./Photo360View')");
  });
});

describe.skipIf(!hasDatabase)('SX-2: điểm chụp cố định trên mặt bằng (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let engineer: TestUser;
  let accountant: TestUser;
  let outsider: TestUser;
  let revisionId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường điểm chụp giả lập');
    const otherId = await createProject(t.prisma, 'Công trường khác giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherId }]);
    const drawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('MB'), title: 'Mặt bằng giả lập', createdById: engineer.id } })).id;
    revisionId = (await t.prisma.drawingRevision.create({ data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: engineer.id } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('ghim một lần, mỗi ngày một ảnh đúng vị trí điểm; so hai ngày; người khác dự án không thấy', async () => {
    const created = (await api(t.app, engineer).post(`/du-an/${projectId}/diem-chup-360`, { phienBanId: revisionId, ten: '  Mố   M1 ', xPhanVan: 1200, yPhanVan: 3400, ghiChu: 'Cạnh mố' }).expect(201)).body;
    expect(created.ten).toBe('Mố M1');
    expect(created.xPhanVan).toBe(1200);
    expect(created.yPhanVan).toBe(3400);
    await api(t.app, engineer).post(`/du-an/${projectId}/diem-chup-360`, { phienBanId: revisionId, ten: 'Mố M1', xPhanVan: 1, yPhanVan: 1 }).expect(409);
    await api(t.app, accountant).post(`/du-an/${projectId}/diem-chup-360`, { phienBanId: revisionId, ten: 'Điểm kế toán', xPhanVan: 1, yPhanVan: 1 }).expect(403);
    await api(t.app, outsider).get(`/du-an/${projectId}/diem-chup-360`).expect(404);

    const first = (await api(t.app, engineer).upload(`/diem-chup-360/${created.id}/anh`, png(2000, 1000), 'truoc.png', { ngay: '2026-12-01' }).expect(201)).body;
    expect(first.xPhanVan).toBe(1200);
    expect(first.yPhanVan).toBe(3400);
    expect(first.diem).toBe('Mố M1');
    expect(first.diemChupId).toBe(created.id);
    expect(first.canhBaoTyLe).toBeNull();
    const second = (await api(t.app, engineer).upload(`/diem-chup-360/${created.id}/anh`, png(800, 800), 'sau.png', { ngay: '2026-12-08' }).expect(201)).body;
    expect(second.canhBaoTyLe).toMatch(/không gần 2:1/);
    expect(second.xPhanVan).toBe(1200);
    await api(t.app, engineer).upload(`/diem-chup-360/${created.id}/anh`, png(2000, 1000), 'trung.png', { ngay: '2026-12-01' }).expect(409);
    await api(t.app, engineer).upload(`/diem-chup-360/${created.id}/anh`, Buffer.from('khong phai anh'), 'a.txt', { ngay: '2026-12-09' }).expect(400);

    const board = (await api(t.app, engineer).get(`/du-an/${projectId}/diem-chup-360`).expect(200)).body;
    expect(board.diem.map((point: { ten: string }) => point.ten)).toEqual(['Mố M1']);
    expect(board.diem[0].anh.map((shot: { id: string }) => shot.id)).toEqual([first.id, second.id]);
    const day = (await api(t.app, engineer).get(`/du-an/${projectId}/diem-chup-360/theo-ngay?ngay=2026-12-01`).expect(200)).body;
    expect(day.ngay).toBe('2026-12-01');
    expect(day.diem[0].anh.id).toBe(first.id);
    const empty = (await api(t.app, engineer).get(`/du-an/${projectId}/diem-chup-360/theo-ngay?ngay=2026-12-03`).expect(200)).body;
    expect(empty.diem[0].anh).toBeNull();

    const compared = (await api(t.app, engineer).get(`/diem-chup-360/${created.id}/so?ngayTrai=2026-12-01&ngayPhai=2026-12-08`).expect(200)).body;
    expect(compared.trai.id).toBe(first.id);
    expect(compared.phai.id).toBe(second.id);
    const missing = (await api(t.app, engineer).get(`/diem-chup-360/${created.id}/so?ngayTrai=2026-12-01&ngayPhai=2026-12-03`).expect(200)).body;
    expect(missing.trai.id).toBe(first.id);
    expect(missing.phai).toBeNull();
    await api(t.app, engineer).get(`/diem-chup-360/${created.id}/so?ngayTrai=2026-12-01&ngayPhai=2026-12-01`).expect(400);
    await api(t.app, outsider).get(`/diem-chup-360/${created.id}/so?ngayTrai=2026-12-01&ngayPhai=2026-12-08`).expect(404);
    await api(t.app, accountant).get(`/anh-360/${first.id}/tep`).expect(200);
    await api(t.app, outsider).get(`/anh-360/${first.id}/tep`).expect(404);

    const loose = (await api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), 'tay.png', { diem: 'Chỗ tự do', xPhanVan: '10', yPhanVan: '20', ngay: '2026-12-01' }).expect(201)).body;
    expect(loose.diemChupId).toBeNull();
    const again = (await api(t.app, engineer).upload(`/ban-ve/phien-ban/${revisionId}/anh-360`, png(2000, 1000), 'tay-2.png', { diem: 'Chỗ tự do', xPhanVan: '10', yPhanVan: '20', ngay: '2026-12-01' }).expect(201)).body;
    expect(again.id).not.toBe(loose.id);
  });
});
