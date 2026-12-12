// CC-QR-1 (docs/76): mã QR cổng chấm công (mục 1) và ảnh khuôn mặt khi chấm (mục 2; PL-86 CHUA-DOI-CHIEU).
// Ảnh chỉ nhận khi người chấm đã đồng ý đúng phiên bản thông báo; chỉ người chấm và chỉ huy xem, có nhật ký; quá hạn thì xóa tệp.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultFaceNotice, eraseFacePhotosOf, faceNotice, photoDeleteAfter, purgeExpiredFacePhotos } from '../../app/server/src/labor/face-photo.js';
import { DEFAULT_LABOR_CONFIG } from '../../app/server/src/labor/labor-calc.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

/** Ảnh JPEG giả lập tối thiểu: đủ dấu đầu FFD8FF và dấu cuối FFD9 (không phải ảnh người thật). */
const FAKE_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 0x11), Buffer.from([0xff, 0xd9])]);

describe('ảnh khuôn mặt: hàm thuần', () => {
  it('mặc định tắt; chưa có số ngày lưu thì coi như tắt; đổi nội dung hoặc số ngày thì đổi phiên bản', () => {
    expect(DEFAULT_LABOR_CONFIG.anhKhuonMat).toEqual({ bat: false, soNgayLuu: null, noiDungThongBao: null });
    const noDays = faceNotice({ ...DEFAULT_LABOR_CONFIG, anhKhuonMat: { bat: true, soNgayLuu: null, noiDungThongBao: null } });
    expect(noDays.bat).toBe(false);
    const a = faceNotice({ ...DEFAULT_LABOR_CONFIG, anhKhuonMat: { bat: true, soNgayLuu: 30, noiDungThongBao: null } });
    const b = faceNotice({ ...DEFAULT_LABOR_CONFIG, anhKhuonMat: { bat: true, soNgayLuu: 60, noiDungThongBao: null } });
    const c = faceNotice({ ...DEFAULT_LABOR_CONFIG, anhKhuonMat: { bat: true, soNgayLuu: 30, noiDungThongBao: 'Thông báo giả lập của 368.' } });
    expect(a.bat).toBe(true);
    expect(a.noiDung).toBe(defaultFaceNotice(30));
    expect(a.noiDung).toMatch(/không nhận diện/);
    expect(new Set([a.phienBan, b.phienBan, c.phienBan]).size).toBe(3);
    expect(photoDeleteAfter(new Date('2026-12-01T00:00:00.000Z'), 30).toISOString()).toBe('2026-12-31T00:00:00.000Z');
  });
});

describe.skipIf(!hasDatabase)('chấm công qua mã QR cổng và ảnh khuôn mặt (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let worker: TestUser;
  let worker2: TestUser;
  let chief: TestUser;
  let outsider: TestUser;
  let admin: TestUser;
  let savedConfig: Record<string, unknown>;

  const setFace = async (anhKhuonMat: { bat: boolean; soNgayLuu: number | null; noiDungThongBao: string | null }) => {
    const { macDinh: _m, ...config } = (await api(t.app, admin).get('/cau-hinh-cham-cong').expect(200)).body;
    return api(t.app, admin).put('/cau-hinh-cham-cong', { ...config, anhKhuonMat });
  };

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường cổng QR giả lập');
    otherProjectId = await createProject(t.prisma, 'Công trường khác giả lập');
    await t.prisma.project.update({ where: { id: projectId }, data: { siteLatitude: '21.000000', siteLongitude: '105.000000', siteRadiusM: 500 } });
    worker = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    worker2 = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }, { role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId: otherProjectId }]);
    admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const { macDinh: _m, ...config } = (await api(t.app, admin).get('/cau-hinh-cham-cong').expect(200)).body;
    savedConfig = config;
  });

  afterAll(async () => {
    if (t && savedConfig) await api(t.app, admin).put('/cau-hinh-cham-cong', { ...savedConfig, anhKhuonMat: { bat: false, soNgayLuu: null, noiDungThongBao: null } });
    await t?.close();
  });

  it('chỉ huy lập cổng, in mã; người được chấm quét thấy trang chấm; người ngoài dự án nhận 404; chấm qua cổng ghi tên cổng và vẫn gắn cờ vị trí', async () => {
    await api(t.app, worker).post(`/du-an/${projectId}/cong-cham-cong`, { ten: 'Cổng chính' }).expect(403);
    const gate = (await api(t.app, chief).post(`/du-an/${projectId}/cong-cham-cong`, { ten: 'Cổng chính' }).expect(201)).body;
    expect(gate.maQr).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(gate.duongDan).toBe(`nhan-qr/${gate.maQr}`);
    await api(t.app, chief).post(`/du-an/${projectId}/cong-cham-cong`, { ten: 'cổng CHÍNH' }).expect(409);

    const scan = (await api(t.app, worker).get(`/nhan-qr/${gate.maQr}`).expect(200)).body;
    expect(scan).toMatchObject({ loai: 'CONG_CHAM_CONG', tenCong: 'Cổng chính', duAnId: projectId, dangDung: true, anhKhuonMat: { bat: false, daDongY: false } });
    await api(t.app, outsider).get(`/nhan-qr/${gate.maQr}`).expect(404);

    const inside = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105, maCong: gate.maQr }).expect(201)).body;
    expect(inside).toMatchObject({ quaCong: 'Cổng chính', ngoaiPhamVi: false, coAnhMat: false });
    // Tờ mã bị chụp lại mang đi chỗ khác: vẫn ghi, vẫn gắn cờ ngoài bán kính.
    const far = (await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'RA', viDo: 21.05, kinhDo: 105, maCong: gate.maQr }).expect(201)).body;
    expect(far).toMatchObject({ quaCong: 'Cổng chính', ngoaiPhamVi: true });

    // Mã của dự án khác không dùng được ở dự án này.
    const otherGate = (await api(t.app, chief).post(`/du-an/${otherProjectId}/cong-cham-cong`, { ten: 'Cổng chính' }).expect(201)).body;
    await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105, maCong: otherGate.maQr }).expect(400);

    // Đổi mã: mã cũ hết tác dụng; ngừng cổng: mã mới cũng bị từ chối.
    const reissued = (await api(t.app, chief).post(`/cong-cham-cong/${gate.id}/doi-ma`).expect(201)).body;
    expect(reissued.maQr).not.toBe(gate.maQr);
    await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105, maCong: gate.maQr }).expect(400);
    await api(t.app, worker).get(`/nhan-qr/${gate.maQr}`).expect(404);
    await api(t.app, chief).patch(`/cong-cham-cong/${gate.id}`, { dangDung: false }).expect(200);
    const stopped = await api(t.app, worker).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105, maCong: reissued.maQr }).expect(400);
    expect(stopped.body.message).toMatch(/ngừng/);

    const list = (await api(t.app, chief).get(`/du-an/${projectId}/cham-cong-vi-tri`).expect(200)).body as { id: string; quaCong: string | null }[];
    expect(list.filter((row) => row.quaCong === 'Cổng chính').map((row) => row.id).sort()).toEqual([inside.id, far.id].sort());
    await api(t.app, worker).get(`/du-an/${projectId}/cong-cham-cong`).expect(403); // đội trưởng chỉ quét, không quản lý cổng
    const gates = (await api(t.app, chief).get(`/du-an/${projectId}/cong-cham-cong`).expect(200)).body as { ten: string; dangDung: boolean; maQr: string | null }[];
    expect(gates).toMatchObject([{ ten: 'Cổng chính', dangDung: false, maQr: reissued.maQr }]);
  });

  it('ảnh khuôn mặt: chưa có số ngày lưu không bật được; chỉ người đã đồng ý gửi ảnh; chỉ người chấm và chỉ huy xem, có nhật ký; rút đồng ý thì dừng', async () => {
    expect((await setFace({ bat: true, soNgayLuu: null, noiDungThongBao: null })).status).toBe(400);
    expect((await setFace({ bat: true, soNgayLuu: 30, noiDungThongBao: null })).status).toBe(200);

    const punch = async (user: TestUser) => (await api(t.app, user).post(`/du-an/${projectId}/cham-cong-vi-tri`, { loai: 'VAO', viDo: 21, kinhDo: 105 }).expect(201)).body as { id: string };
    const status = (await api(t.app, worker).get('/cham-cong-anh-khuon-mat').expect(200)).body;
    expect(status).toMatchObject({ bat: true, soNgayLuu: 30, daDongY: false });
    expect(status.noiDungThongBao).toMatch(/30 ngày/);

    // Chưa đồng ý: lượt chấm vẫn ghi, ảnh bị từ chối.
    const first = await punch(worker);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${first.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(403);
    await api(t.app, worker).post('/cham-cong-anh-khuon-mat/dong-y', { phienBan: 'phien-ban-cu' }).expect(409);
    await api(t.app, worker).post('/cham-cong-anh-khuon-mat/dong-y', { phienBan: status.phienBan }).expect(201);
    // Người khác không gửi ảnh vào lượt chấm của mình được; tệp không phải ảnh bị từ chối.
    await api(t.app, worker2).upload(`/cham-cong-vi-tri/${first.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(404);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${first.id}/anh-mat`, Buffer.from('khong phai anh gia lap'), 'mat.jpg').expect(400);
    const sent = (await api(t.app, worker).upload(`/cham-cong-vi-tri/${first.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(201)).body;
    expect(sent.coAnhMat).toBe(true);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${first.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(409);

    // Xem: chính người chấm và chỉ huy; đội trưởng khác bị chặn. Mỗi lần mở ghi nhật ký nhóm ANH_CHAM_CONG.
    const own = await api(t.app, worker).get(`/cham-cong-vi-tri/${first.id}/anh-mat`).expect(200);
    expect(Buffer.from(own.body as Buffer).equals(FAKE_JPEG)).toBe(true);
    expect(own.headers['cache-control']).toBe('no-store');
    await api(t.app, chief).get(`/cham-cong-vi-tri/${first.id}/anh-mat`).expect(200);
    await api(t.app, worker2).get(`/cham-cong-vi-tri/${first.id}/anh-mat`).expect(403);
    const logs = await t.prisma.accessLog.findMany({ where: { category: 'ANH_CHAM_CONG', path: `/api/cham-cong-vi-tri/${first.id}/anh-mat` } });
    expect(logs.map((row) => row.userId).sort()).toEqual([worker.id, chief.id].sort());
    const row = (await api(t.app, chief).get(`/du-an/${projectId}/cham-cong-vi-tri`).expect(200)).body.find((r: { id: string }) => r.id === first.id);
    expect(row).toMatchObject({ coAnhMat: true, anhMatDaXoa: false });

    // Quá 30 phút sau lượt chấm thì không gắn ảnh.
    const late = await punch(worker);
    await t.prisma.siteCheckIn.update({ where: { id: late.id }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${late.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(400);

    // Đổi nội dung thông báo: phải đồng ý lại.
    expect((await setFace({ bat: true, soNgayLuu: 30, noiDungThongBao: 'Thông báo giả lập đã sửa.' })).status).toBe(200);
    const again = await punch(worker);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${again.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(403);
    const changed = (await api(t.app, worker).get('/cham-cong-anh-khuon-mat').expect(200)).body;
    expect(changed).toMatchObject({ daDongY: false, noiDungThongBao: 'Thông báo giả lập đã sửa.' });
    await api(t.app, worker).post('/cham-cong-anh-khuon-mat/dong-y', { phienBan: changed.phienBan }).expect(201);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${again.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(201);

    // Rút đồng ý: lượt sau không gửi ảnh được, lượt chấm vẫn ghi.
    await api(t.app, worker).post('/cham-cong-anh-khuon-mat/rut-dong-y').expect(201);
    expect((await api(t.app, worker).get('/cham-cong-anh-khuon-mat').expect(200)).body.daDongY).toBe(false);
    const afterWithdraw = await punch(worker);
    await api(t.app, worker).upload(`/cham-cong-vi-tri/${afterWithdraw.id}/anh-mat`, FAKE_JPEG, 'mat.jpg').expect(403);
    const consents = await t.prisma.facePhotoConsent.findMany({ where: { userId: worker.id } });
    expect(consents).toHaveLength(2);
    expect(consents.every((c) => c.withdrawnAt !== null)).toBe(true);

    // Quá hạn lưu: tác vụ xóa tệp, lượt chấm còn, xem ảnh báo đã xóa.
    await t.prisma.siteCheckIn.update({ where: { id: first.id }, data: { photoDeleteAfter: new Date(Date.now() - 1000) } });
    const purged = await purgeExpiredFacePhotos(t.prisma, new Date());
    expect(purged.soAnhDaXoa).toBeGreaterThanOrEqual(1);
    const gone = await api(t.app, worker).get(`/cham-cong-vi-tri/${first.id}/anh-mat`).expect(404);
    expect(gone.body.message).toMatch(/xóa theo thời hạn/);
    const kept = await t.prisma.siteCheckIn.findUnique({ where: { id: first.id } });
    expect(kept).toMatchObject({ photoStorageKey: null, kind: 'VAO' });
    expect(kept?.photoDeletedAt).not.toBeNull();

    // Yêu cầu xóa dữ liệu cá nhân: xóa hết ảnh còn lại của người đó.
    expect(await eraseFacePhotosOf(t.prisma, worker.id, new Date())).toBe(1);
    expect(await t.prisma.siteCheckIn.count({ where: { userId: worker.id, photoStorageKey: { not: null } } })).toBe(0);
  });

  it('màn hình cấu hình cũ không gửi anhKhuonMat thì giữ nguyên cấu hình ảnh, không lặng lẽ tắt', async () => {
    expect((await setFace({ bat: true, soNgayLuu: 15, noiDungThongBao: null })).status).toBe(200);
    const { macDinh: _m, anhKhuonMat: _a, ...legacy } = (await api(t.app, admin).get('/cau-hinh-cham-cong').expect(200)).body;
    const saved = (await api(t.app, admin).put('/cau-hinh-cham-cong', legacy).expect(200)).body;
    expect(saved.anhKhuonMat).toEqual({ bat: true, soNgayLuu: 15, noiDungThongBao: null });
  });
});
