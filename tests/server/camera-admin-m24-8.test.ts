// M24-8 (docs/57 mục 4.5, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): API bổ sung cho màn hình Quản trị → Camera —
// pháp lý dự án (thiếu hồ sơ chỉ cảnh báo vàng, không chặn), ảnh mẫu từ ảnh tiến độ gần nhất, độ chính xác theo camera × loại × mô hình.
// Dữ liệu giả ghi thẳng vào cơ sở dữ liệu (không cần máy phân tích hay camera thật).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accuracyRows, legalWarnings, modelLabel } from '../../app/server/src/camera/camera-admin.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M24-8: hàm thuần', () => {
  it('PL-44, PL-70: thiếu hồ sơ thì bốn cảnh báo vàng (CANH_BAO, không có mức CHAN); đủ thì không còn cảnh báo', () => {
    const none = legalWarnings(null);
    expect(none.map((w) => w.ma)).toEqual(['PL-44', 'PL-70', 'PL-70', 'PL-70']);
    expect(none.every((w) => w.muc === 'CANH_BAO')).toBe(true);
    // Có ngày nhưng chưa có tệp hồ sơ đánh giá tác động thì vẫn cảnh báo PL-44; quy chế ghi số hoặc có tệp đều được.
    expect(legalWarnings({ dpiaDate: '2026-11-01', dpiaFiles: 0, workerNoticeDate: '2026-11-02', regulationRef: 'QC-01', regulationFiles: 0, signageConfirmed: true }).map((w) => w.ma)).toEqual(['PL-44']);
    expect(legalWarnings({ dpiaDate: '2026-11-01', dpiaFiles: 1, workerNoticeDate: '2026-11-02', regulationRef: null, regulationFiles: 1, signageConfirmed: true })).toEqual([]);
  });

  it('độ chính xác: chỉ loại cảnh báo an toàn, bỏ sự kiện BO_QUA; gom theo camera × loại × mô hình; độ tin cậy trung bình làm tròn xuống; báo sai chờ M24-5', () => {
    const base = { cameraId: 'c1', modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', status: 'DA_TONG_HOP', occurrenceCount: 1 };
    const rows = accuracyRows([
      { ...base, kind: 'KHONG_MU', confidenceBp: 7000 },
      { ...base, kind: 'KHONG_MU', confidenceBp: 7501, occurrenceCount: 3, status: 'DA_CHUYEN_M23' },
      { ...base, kind: 'KHONG_MU', confidenceBp: 9000, status: 'BO_QUA' },
      { ...base, kind: 'KHONG_MU', confidenceBp: null, modelVersion: '2.0' },
      { ...base, kind: 'XE_QUA_VACH', confidenceBp: 9000 },
      { ...base, kind: 'VAO_VUNG_CAM', confidenceBp: 8000, modelName: null, modelVersion: null },
    ]);
    expect(rows).toEqual([
      { cameraId: 'c1', loai: 'KHONG_MU', moHinh: 'mo-hinh-gia-lap 1.0', soCanhBao: 2, soLanPhatHien: 4, doTinCayTrungBinhBp: 7250, daChuyenM23: 1, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null },
      { cameraId: 'c1', loai: 'KHONG_MU', moHinh: 'mo-hinh-gia-lap 2.0', soCanhBao: 1, soLanPhatHien: 1, doTinCayTrungBinhBp: null, daChuyenM23: 0, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null },
      { cameraId: 'c1', loai: 'VAO_VUNG_CAM', moHinh: 'Không khai báo mô hình', soCanhBao: 1, soLanPhatHien: 1, doTinCayTrungBinhBp: 8000, daChuyenM23: 0, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null },
    ]);
    expect(modelLabel('m', null)).toBe('m');
  });
});

describe.skipIf(!hasDatabase)('M24-8: API Quản trị → Camera (PostgreSQL)', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let analyzerId: string;
  let cameraId: string;
  let admin: TestUser;
  let chief: TestUser;
  const vnToday = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

  const event = (kind: string, at: string, extra: Record<string, unknown> = {}) =>
    ctx.prisma.cameraEvent.create({
      data: { eventKey: uniq('ev'), analyzerId, cameraId, projectId: projectA, kind: kind as never, startedAt: new Date(at), endedAt: new Date(at), sentAt: new Date(at), data: {}, source: 'GIA_LAP', status: 'DA_TONG_HOP', ...extra },
    });

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án Camera Quản trị A');
    projectB = await createProject(ctx.prisma, 'Dự án Camera Quản trị B (chưa gắn camera)');
    analyzerId = (await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập M24-8', keyHash: uniq('bam'), keyPrefix: 'gl8' } })).id;
    cameraId = (
      await ctx.prisma.camera.create({
        data: { code: uniq('CAM'), name: 'Camera cổng giả lập M24-8', analyzerId, channelNo: 2, purposes: ['ANH_TIEN_DO', 'AN_TOAN'], periods: { create: [{ projectId: projectA, fromDate: new Date('2020-01-01') }] } },
      })
    ).id;
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chief = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('PL-44, PL-70: dự án có camera hiện trong danh sách với cảnh báo vàng; lưu hồ sơ, gắn tệp thì hết cảnh báo; dự án chưa gắn camera không hiện', async () => {
    const list = await api(ctx.app, admin).get('/camera/phap-ly');
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    const mine = list.body.find((r: { duAn: { id: string } }) => r.duAn.id === projectA);
    expect(mine).toMatchObject({ soCameraDangDung: 1, hoSoId: null, daCoBienBao: false });
    expect(mine.canhBao).toHaveLength(4);
    expect(list.body.some((r: { duAn: { id: string } }) => r.duAn.id === projectB)).toBe(false);

    const saved = await api(ctx.app, admin).put(`/camera/phap-ly/${projectA}`, { ngayDanhGiaTacDong: '2026-11-20', ngayThongBao: '2026-11-25', daCoBienBao: true, ghiChu: 'Đã dán biển ở cổng giả lập' });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body).toMatchObject({ ngayDanhGiaTacDong: '2026-11-20', ngayThongBao: '2026-11-25', daCoBienBao: true, soTepDanhGia: 0 });
    expect(saved.body.xacNhanBienBaoLuc).toBeTruthy();
    expect(saved.body.canhBao.map((w: { ma: string }) => w.ma)).toEqual(['PL-44', 'PL-70']);

    const up1 = await api(ctx.app, admin).upload('/tep', Buffer.from('%PDF-1.4 ho so gia lap'), 'danh-gia-tac-dong-gia-lap.pdf', { doiTuong: 'CameraLegalDpia', doiTuongId: saved.body.hoSoId });
    expect(up1.status, JSON.stringify(up1.body)).toBe(201);
    const up2 = await api(ctx.app, admin).upload('/tep', Buffer.from('%PDF-1.4 quy che gia lap'), 'quy-che-gia-lap.pdf', { doiTuong: 'CameraLegalRegulation', doiTuongId: saved.body.hoSoId });
    expect(up2.status, JSON.stringify(up2.body)).toBe(201);
    // Người không cấu hình camera không đính kèm được vào hồ sơ pháp lý.
    const denied = await api(ctx.app, chief).upload('/tep', Buffer.from('%PDF-1.4 x'), 'x.pdf', { doiTuong: 'CameraLegalDpia', doiTuongId: saved.body.hoSoId });
    expect([403, 404]).toContain(denied.status);

    const after = (await api(ctx.app, admin).get('/camera/phap-ly')).body.find((r: { duAn: { id: string } }) => r.duAn.id === projectA);
    expect(after).toMatchObject({ soTepDanhGia: 1, soTepQuyChe: 1, canhBao: [] });
    // Bỏ xác nhận biển báo thì cảnh báo lại và xóa thời điểm xác nhận.
    const undo = await api(ctx.app, admin).put(`/camera/phap-ly/${projectA}`, { daCoBienBao: false });
    expect(undo.body).toMatchObject({ daCoBienBao: false, xacNhanBienBaoLuc: null, ngayDanhGiaTacDong: '2026-11-20' });
    expect(undo.body.canhBao.map((w: { noiDung: string }) => w.noiDung).join(' ')).toMatch(/biển báo/);
    // Có ghi nhật ký thay đổi.
    expect(await ctx.prisma.auditLog.count({ where: { entityType: 'CameraProjectLegal', entityId: saved.body.hoSoId } })).toBe(2);
  });

  it('pháp lý: dữ liệu sai bị từ chối; dự án không có thì 404; chỉ CAMERA_CAU_HINH toàn công ty xem và sửa', async () => {
    expect((await api(ctx.app, admin).put(`/camera/phap-ly/${projectA}`, { ngayThongBao: '25/11/2026' })).status).toBe(400);
    expect((await api(ctx.app, admin).put(`/camera/phap-ly/${projectA}`, { truongLa: 1 })).status).toBe(400);
    expect((await api(ctx.app, admin).put(`/camera/phap-ly/${randomUUID()}`, { daCoBienBao: true })).status).toBe(404);
    expect((await api(ctx.app, chief).get('/camera/phap-ly')).status).toBe(403);
    expect((await api(ctx.app, chief).put(`/camera/phap-ly/${projectA}`, { daCoBienBao: true })).status).toBe(403);
  });

  it('ảnh mẫu: lấy ảnh TIẾN ĐỘ gần nhất (không lấy ảnh minh chứng cảnh báo có người); chưa có ảnh thì báo rõ; chỉ người cấu hình', async () => {
    const none = await api(ctx.app, admin).post(`/camera/camera/${cameraId}/anh-mau-moi-nhat`, {});
    expect(none.status).toBe(404);
    expect(none.body.message).toMatch(/chưa có ảnh tiến độ/);
    const attach = async (eventId: string, name: string, at: string) =>
      ctx.prisma.attachment.create({ data: { projectId: projectA, entityType: 'CameraEvent', entityId: eventId, fileName: name, mimeType: 'image/jpeg', size: 10, sha256: randomUUID().replace(/-/g, '').padEnd(64, '0'), storageKey: uniq('khoa'), captureSource: 'CAMERA', createdAt: new Date(at) } });
    const older = await event('ANH_TIEN_DO', '2026-12-01T00:00:00Z');
    const newer = await event('ANH_TIEN_DO', '2026-12-02T00:00:00Z');
    const safety = await event('KHONG_MU', '2026-12-03T00:00:00Z');
    await attach(older.id, 'cu.jpg', '2026-12-01T00:00:01Z');
    const want = await attach(newer.id, 'moi.jpg', '2026-12-02T00:00:01Z');
    await attach(safety.id, 'co-nguoi.jpg', '2026-12-03T00:00:01Z');
    expect((await api(ctx.app, chief).post(`/camera/camera/${cameraId}/anh-mau-moi-nhat`, {})).status).toBe(403);
    const res = await api(ctx.app, admin).post(`/camera/camera/${cameraId}/anh-mau-moi-nhat`, {});
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.anhMauId).toBe(want.id);
    expect((await api(ctx.app, admin).get(`/camera/camera/${cameraId}`)).body.anhMauId).toBe(want.id);
    expect((await api(ctx.app, admin).post(`/camera/camera/${randomUUID()}/anh-mau-moi-nhat`, {})).status).toBe(404);
  });

  it('độ chính xác: camera × loại × mô hình, bỏ sự kiện đã gộp và bị bỏ qua; lọc ngày theo giờ Việt Nam; ghi rõ chưa có số báo sai; chỉ người cấu hình', async () => {
    const first = await event('VAO_VUNG_CAM', '2026-11-30T17:30:00Z', { confidenceBp: 8000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', occurrenceCount: 2 });
    await event('VAO_VUNG_CAM', '2026-11-30T17:35:00Z', { confidenceBp: 9000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', mergedIntoId: first.id });
    await event('VAO_VUNG_CAM', '2026-11-30T16:30:00Z', { confidenceBp: 6000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0' });
    await event('VAO_VUNG_CAM', '2026-12-01T03:00:00Z', { confidenceBp: 5000, modelName: 'mo-hinh-gia-lap', modelVersion: '1.0', status: 'BO_QUA' });
    const res = await api(ctx.app, admin).get('/camera/do-chinh-xac?tuNgay=2026-12-01&denNgay=2026-12-01');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const row = res.body.dong.find((r: { cameraId: string; loai: string }) => r.cameraId === cameraId && r.loai === 'VAO_VUNG_CAM');
    expect(row).toMatchObject({ cameraTen: 'Camera cổng giả lập M24-8', moHinh: 'mo-hinh-gia-lap 1.0', soCanhBao: 1, soLanPhatHien: 2, doTinCayTrungBinhBp: 8000, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null });
    expect(res.body.ghiChu.join(' ')).toMatch(/M24-5/);
    const all = (await api(ctx.app, admin).get('/camera/do-chinh-xac')).body.dong.find((r: { cameraId: string; loai: string }) => r.cameraId === cameraId && r.loai === 'VAO_VUNG_CAM');
    expect(all).toMatchObject({ soCanhBao: 2, doTinCayTrungBinhBp: 7000 });
    expect((await api(ctx.app, admin).get('/camera/do-chinh-xac?tuNgay=2026-12-02&denNgay=2026-12-01')).status).toBe(400);
    expect((await api(ctx.app, chief).get('/camera/do-chinh-xac')).status).toBe(403);
    expect(vnToday).toMatch(/^\d{4}-/);
  });
});
