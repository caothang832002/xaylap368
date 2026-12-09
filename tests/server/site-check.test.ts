// docs/70: chấm vào/ra theo GPS. Ngoài bán kính thì gắn cờ, không chặn. Chỉ huy ghi nhận ngoại lệ.
// Song song POST thẻ chấm công cùng khóa không được trả 500.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkInRadiusM, flagLocation, vietnamDayRange } from '../../app/server/src/labor/site-check.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('chấm công vị trí: hàm thuần', () => {
  it('chưa có tọa độ công trường thì không kết luận ngoài phạm vi; xa hơn bán kính thì gắn cờ', () => {
    expect(checkInRadiusM({ banKinhViTriM: null }, 2000)).toBe(2000);
    expect(checkInRadiusM({ banKinhViTriM: 300 }, 2000)).toBe(300);
    const missing = flagLocation({ latitude: 21, longitude: 105, siteLatitude: null, siteLongitude: null, radiusM: 500 });
    expect(missing).toMatchObject({ ngoaiPhamVi: false, chuaDoiChieu: true, khoangCachM: null });
    const inside = flagLocation({ latitude: 21, longitude: 105, siteLatitude: 21, siteLongitude: 105, radiusM: 500 });
    expect(inside.ngoaiPhamVi).toBe(false);
    const outside = flagLocation({ latitude: 21.02, longitude: 105, siteLatitude: 21, siteLongitude: 105, radiusM: 500 });
    expect(outside.ngoaiPhamVi).toBe(true);
    expect(outside.khoangCachM).toBeGreaterThan(500);
    expect(outside.canhBao).toMatch(/không chặn/);
    const range = vietnamDayRange(new Date('2026-12-09T00:00:00.000Z'));
    expect([range.from.toISOString(), range.to.toISOString()]).toEqual(['2026-12-08T17:00:00.000Z', '2026-12-09T17:00:00.000Z']);
  });
});

describe.skipIf(!hasDatabase)('chấm công vị trí và POST thẻ song song (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let worker: TestUser;
  let chief: TestUser;
  let outsider: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường chấm công giả lập');
    await t.prisma.project.update({ where: { id: projectId }, data: { siteLatitude: '21.000000', siteLongitude: '105.000000', siteRadiusM: 500 } });
    worker = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: await createProject(t.prisma) }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('trong bán kính không cờ; ngoài bán kính vẫn lưu và chỉ huy ghi nhận được', async () => {
    const inside = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105 }).expect(201)).body;
    expect(inside).toMatchObject({ ngoaiPhamVi: false, chuaDoiChieu: false, loai: 'VAO' });
    const far = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'RA', viDo: 21.02, kinhDo: 105, ghiChu: 'Thử định vị lệch (giả lập)' }).expect(201)).body;
    expect(far.ngoaiPhamVi).toBe(true);
    expect(far.canhBao).toMatch(/không chặn/);
    await api(t.app, worker).post(`/cham-cong-vi-tri/${far.id}/ghi-nhan`, { lyDo: 'Đúng người, định vị lệch giả lập' }).expect(403);
    const noted = (await api(t.app, chief).post(`/cham-cong-vi-tri/${far.id}/ghi-nhan`, { lyDo: 'Đúng người, định vị lệch giả lập' }).expect(201)).body;
    expect(noted).toMatchObject({ ngoaiPhamVi: true, daGhiNhan: true });
    await api(t.app, outsider).get(`/du-an/${projectId}/cham-cong-vi-tri`).expect(404);
    const mine = (await api(t.app, worker).get(`/du-an/${projectId}/cham-cong-vi-tri`).expect(200)).body as { id: string }[];
    expect(mine.map((row) => row.id)).toEqual([far.id, inside.id]);
  });

  it('nhiều POST thẻ chấm công cùng lúc không trả 500', async () => {
    const crewId = (await t.prisma.crew.create({ data: { code: uniq('TO'), name: 'Tổ giả lập', kind: 'CUA_368', costMode: 'THEO_CONG', leaderUserId: worker.id } })).id;
    const syncKey = uniq('khoa-song-song');
    const body = { khoaDongBo: syncKey, ngay: '2026-12-01', ca: 'CA_NGAY', toDoiId: crewId, congNhan: [] as [] };
    const results = await Promise.all(Array.from({ length: 8 }, () => api(t.app, worker).post(`/du-an/${projectId}/cham-cong`, body)));
    expect(results.map((res) => res.status).every((status) => status === 201)).toBe(true);
    const rows = await t.prisma.timesheet.findMany({ where: { syncKey } });
    expect(rows).toHaveLength(1);
    const otherKeys = await Promise.all(Array.from({ length: 4 }, () => api(t.app, worker).post(`/du-an/${projectId}/cham-cong`, { ...body, khoaDongBo: uniq('khoa-khac'), ngay: '2026-12-02' })));
    expect(otherKeys.filter((res) => res.status === 500)).toEqual([]);
    expect(otherKeys.filter((res) => res.status === 201)).toHaveLength(1);
    expect(otherKeys.filter((res) => res.status === 409).length).toBe(3);
  });
});
