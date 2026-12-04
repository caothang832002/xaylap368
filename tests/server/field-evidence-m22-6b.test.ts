// M22-6b (docs/55 mục 4.5, 6.4; kiểm thử M22 số 10; PL-16 chỉ CANH_BAO — CHUA-DOI-CHIEU): phần máy chủ phục vụ màn hình
// ảnh có dấu — "Thông tin ảnh" có tên người chụp, khoảng cách tới công trường; cờ được xóa chỉ khi chứng từ còn nháp.
// Dữ liệu giả lập.
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256, uploadDir } from '../../app/server/src/attachments/attachments.controller.js';
import { siteDistanceM } from '../../app/server/src/attachments/field-evidence.js';
import { encodeSolidJpeg } from '../../app/server/src/overview/field-photo-thumbnail.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M22-6b: khoảng cách tới tâm công trường', () => {
  it('M22 số 10: có tọa độ cả hai bên thì tính mét; dự án chưa có tọa độ hoặc ảnh không có vị trí thì không tính', () => {
    const site = { siteLatitude: '21.028500', siteLongitude: '105.854200', siteRadiusM: 2000 };
    expect(siteDistanceM({ latitude: '21.038500', longitude: '105.854200' }, site)).toBe(1112);
    expect(siteDistanceM({ latitude: null, longitude: null }, site)).toBeNull();
    expect(siteDistanceM({ latitude: '21.038500', longitude: '105.854200' }, null)).toBeNull();
    expect(siteDistanceM({ latitude: '21.038500', longitude: '105.854200' }, { siteLatitude: null, siteLongitude: null, siteRadiusM: 2000 })).toBeNull();
  });
});

describe.skipIf(!hasDatabase)('M22-6b: danh sách ảnh cho màn hình (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let chief: TestUser;
  let admin: TestUser;
  const keys: string[] = [];

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Cầu giả lập màn hình ảnh');
    chief = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
  });

  afterAll(async () => {
    for (const key of keys) await rm(join(uploadDir(), key), { force: true });
    await t?.close();
  });

  const diary = (status: 'NHAP' | 'DA_XAC_NHAN', day: string) => t.prisma.siteDiary.create({
    data: { projectId, date: new Date(`${day}T00:00:00.000Z`), shift: 'CA_NGAY', authorId: chief.id, status, syncKey: uniq('nk') },
  });
  const upload = async (entityId: string, bytes: Buffer, fields: Record<string, string>) => {
    const res = await api(t.app, chief).upload('/tep', bytes, 'anh-gia-lap.jpg', { doiTuong: 'SiteDiary', doiTuongId: entityId, ...fields }).expect(201);
    keys.push(res.body.storageKey);
    if (res.body.stampedStorageKey) keys.push(res.body.stampedStorageKey);
    return res.body as { id: string };
  };
  type Listed = { id: string; nguoiChup: string | null; khoangCachCongTruongM: number | null; coTheXoa: boolean; canhBao: { ma: string }[]; queuedOffline: boolean; capturedAt: string };
  const listOf = async (entityId: string) => (await api(t.app, chief).get(`/tep?doiTuong=SiteDiary&doiTuongId=${entityId}`).expect(200)).body as Listed[];

  it('M22 số 10: ảnh chụp khi mất mạng gửi sau giữ giờ chụp gốc và cờ gửi sau; quá 24 giờ thì cảnh báo gửi muộn nhưng vẫn lưu', async () => {
    const d = await diary('NHAP', '2026-11-20');
    const bytes = encodeSolidJpeg(24, 24, [10, 20, 30]);
    const taken = new Date(Date.now() - 30 * 3_600_000).toISOString();
    const row = await upload(d.id, bytes, { nguonAnh: 'UNG_DUNG', maBamThietBi: sha256(bytes), thoiDiemChup: taken, guiSauMatMang: 'true', gioThietBiGui: new Date().toISOString(), maThietBi: 'tb-gia-lap-0001' });
    const listed = (await listOf(d.id)).find((r) => r.id === row.id)!;
    expect(listed.queuedOffline).toBe(true);
    expect(new Date(listed.capturedAt).toISOString()).toBe(taken);
    expect(listed.canhBao.map((w) => w.ma)).toEqual(['GUI_MUON']);
  });

  it('Thông tin ảnh: có tên người chụp và khoảng cách tới tâm công trường; dự án chưa có tọa độ thì khoảng cách trống', async () => {
    const d = await diary('NHAP', '2026-11-21');
    const bytes = encodeSolidJpeg(24, 24, [40, 50, 60]);
    const row = await upload(d.id, bytes, { nguonAnh: 'UNG_DUNG', maBamThietBi: sha256(bytes), viDo: '21.038500', kinhDo: '105.854200' });
    let listed = (await listOf(d.id)).find((r) => r.id === row.id)!;
    expect(listed.nguoiChup).toBe('Người dùng giả lập');
    expect(listed.khoangCachCongTruongM).toBeNull();
    await api(t.app, admin).patch(`/du-an/${projectId}`, { viDoCongTruong: '21.028500', kinhDoCongTruong: '105.854200', banKinhCongTruongM: 2000 }).expect(200);
    listed = (await listOf(d.id)).find((r) => r.id === row.id)!;
    expect(listed.khoangCachCongTruongM).toBe(1112);
    expect(listed.canhBao).toEqual([]); // trong bán kính 2.000 m
    await api(t.app, admin).patch(`/du-an/${projectId}`, { viDoCongTruong: null, kinhDoCongTruong: null }).expect(200);
  });

  it('nút Xóa chỉ hiện khi chứng từ còn nháp và ảnh chưa khóa; chứng từ đã xác nhận thì không', async () => {
    const draft = await diary('NHAP', '2026-11-22');
    const done = await diary('DA_XAC_NHAN', '2026-11-23');
    await upload(draft.id, encodeSolidJpeg(16, 16, [1, 1, 1]), {});
    await upload(done.id, encodeSolidJpeg(16, 16, [2, 2, 2]), {});
    expect((await listOf(draft.id)).map((r) => r.coTheXoa)).toEqual([true]);
    expect((await listOf(done.id)).map((r) => r.coTheXoa)).toEqual([false]);
  });
});
