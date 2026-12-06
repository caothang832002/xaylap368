// M24-1 (docs/57 mục 3.1, 5; kiểm thử M24 số 1 phần khóa, số 4 phần thời kỳ chồng, số 12 phần quyền và phạm vi):
// máy phân tích (khóa chỉ lưu băm, bí mật hiện một lần, đổi khóa, tạm tắt, thu hồi), camera, thời kỳ dự án không chồng,
// vùng có phiên bản, lịch chụp, cấu hình `camera`, bốn quyền mới, loại nhắc CAMERA. Dữ liệu giả lập.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import { DEFAULT_CAMERA_CONFIG } from '../../app/server/src/camera/camera-config.js';
import { generateCameraKey, hashCameraSecret } from '../../app/server/src/camera/camera-keys.js';
import { REMINDER_KINDS } from '../../app/server/src/reminders/reminder-center.service.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe('M24-1: quyền camera, khóa API, cấu hình mặc định, loại nhắc', () => {
  it('bốn quyền mới có trong danh sách và chia đúng vai trò theo docs/57 mục 5', () => {
    for (const p of ['CAMERA_CAU_HINH', 'CAMERA_XEM', 'CAMERA_ANH_XEM', 'CAMERA_DOI_CHIEU_XU_LY'] as const) expect(PERMISSIONS).toContain(p);
    const has = (role: keyof typeof ROLE_PERMISSIONS, p: string) => (ROLE_PERMISSIONS[role] as readonly string[]).includes(p);
    expect(has('QUAN_TRI', 'CAMERA_CAU_HINH')).toBe(true);
    for (const role of ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'KY_THUAT_HIEN_TRUONG', 'THU_KHO', 'PHONG_THIET_BI'] as const) expect(has(role, 'CAMERA_XEM')).toBe(true);
    // CAMERA_ANH_XEM: M24-5 cấp mặc định theo docs/57 mục 5 (cán bộ an toàn, chỉ huy trưởng, giám đốc dự án, ban giám đốc); vai trò khác không có.
    const photoRoles = ['QUAN_TRI', 'CAN_BO_AN_TOAN', 'CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'BAN_GIAM_DOC', 'PHO_GIAM_DOC_KHU_VUC', 'PHO_GIAM_DOC_THUONG_TRUC']; // M32-3: hai PGĐ có quyền của GĐDA
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(has(role, 'CAMERA_ANH_XEM'), role).toBe(photoRoles.includes(role));
    }
    for (const role of ['CHI_HUY_TRUONG', 'THU_KHO', 'PHONG_THIET_BI'] as const) expect(has(role, 'CAMERA_DOI_CHIEU_XU_LY')).toBe(true);
    // Chỉ quản trị cấu hình; tài khoản ngoài và thợ không thấy gì.
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      if (role !== 'QUAN_TRI') expect(has(role, 'CAMERA_CAU_HINH')).toBe(false);
    }
    for (const role of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'DOI_TRUONG', 'TRAM_TRUONG'] as const) expect(has(role, 'CAMERA_XEM')).toBe(false);
  });

  it('khóa API: bí mật khác nhau mỗi lần, chỉ băm SHA-256 và 8 ký tự đầu được lưu', () => {
    const a = generateCameraKey();
    const b = generateCameraKey();
    expect(a.secret).not.toBe(b.secret);
    expect(a.keyHash).toBe(createHash('sha256').update(a.secret).digest('hex'));
    expect(hashCameraSecret(a.secret)).toBe(a.keyHash);
    expect(a.keyHash).not.toContain(a.secret);
    expect(a.keyPrefix).toHaveLength(8);
    expect(a.secret).toContain(a.keyPrefix);
  });

  it('cấu hình mặc định đúng docs/57 mục 3.1 (độ tin cậy 60%, gộp 10 phút, ngưỡng kép, thời hạn lưu)', () => {
    const c = DEFAULT_CAMERA_CONFIG;
    expect(c.doTinCayToiThieuBp.KHONG_MU).toBe(6000);
    expect(c.cuaSoGopPhut).toBe(10);
    expect(c.gioLamViec).toEqual({ tu: '06:00', den: '18:00' });
    expect(c.khungGioDemNguoi).toEqual(['08:30', '10:00', '14:30', '16:00']);
    expect(c.nguongLechXe).toEqual({ luot: 2, tyLeBp: 2000 });
    expect(c.nguongLechNguoi).toEqual({ nguoi: 5, tyLeBp: 2500 });
    expect(c.nguongLechGioMay).toEqual({ phut: 60, tyLeBp: 2500 });
    expect(c.matNhipPhut).toBe(10);
    expect(c.nhanTreGio).toBe(72);
    expect(c.thoiHanLuu).toEqual({ suKienThoNgay: 90, anhCanhBaoChuaXacNhanNgay: 30, anhTienDoThang: 12 });
    expect(c.loaiXeDuaVaoDoiChieu).toEqual(['XE_TAI_BEN', 'XE_BON_BE_TONG']);
  });

  it('trung tâm nhắc hạn có loại CAMERA (khung)', () => {
    expect(REMINDER_KINDS).toContain('CAMERA');
  });

  it('bảng và cột không có chỗ lưu địa chỉ IP, tài khoản, mật khẩu đầu ghi hay địa chỉ luồng', () => {
    const sql = readFileSync(new URL('../../app/server/prisma/migrations/20261202140000_viec_m24_1_camera_nen/migration.sql', import.meta.url), 'utf8');
    const cols = [...sql.matchAll(/^\s+"(\w+)" /gm)].map((m) => m[1]!.toLowerCase());
    for (const banned of ['ip', 'ipaddress', 'password', 'passwordhash', 'username', 'rtsp', 'streamurl', 'url']) expect(cols).not.toContain(banned);
  });
});

describe.skipIf(!hasDatabase)('M24-1: API quản trị camera', () => {
  let ctx: TestApp;
  let admin: TestUser;
  let chiefA: TestUser;
  let chiefB: TestUser;
  let storekeeperA: TestUser;
  let outsider: TestUser;
  let projectA: string;
  let projectB: string;
  let analyzerId: string;
  let cameraId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án Camera A');
    projectB = await createProject(ctx.prisma, 'Dự án Camera B');
    admin = await createUser(ctx.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    chiefA = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    chiefB = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    storekeeperA = await createUser(ctx.prisma, [{ role: 'THU_KHO', projectId: projectA }]);
    outsider = await createUser(ctx.prisma, [{ role: 'THAU_PHU', projectId: projectA }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('M24 số 1 (khóa): tạo máy trả bí mật đúng một lần; cơ sở dữ liệu và các lần đọc chỉ có băm', async () => {
    const code = uniq('MPT');
    const created = (await api(ctx.app, admin).post('/camera/may-phan-tich', { ma: code, ten: 'Máy phân tích trụ sở' }).expect(201)).body as { id: string; biMat: string; khoaBatDau: string; noiDat: string };
    analyzerId = created.id;
    expect(created.biMat).toMatch(/^xl368cam_[0-9a-f]{64}$/);
    expect(created.noiDat).toBe('Trụ sở');
    const row = await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: analyzerId } });
    expect(row.keyHash).toBe(hashCameraSecret(created.biMat));
    expect(row.keyHash).not.toBe(created.biMat);
    expect(JSON.stringify(row)).not.toContain(created.biMat);
    expect(row.keyPrefix).toBe(created.khoaBatDau);
    // Đọc lại: không còn bí mật, không có băm.
    const list = (await api(ctx.app, admin).get('/camera/may-phan-tich').expect(200)).body as Record<string, unknown>[];
    const mine = list.find((x) => x.id === analyzerId)!;
    expect(mine.biMat).toBeUndefined();
    expect(JSON.stringify(list)).not.toContain(created.biMat);
    expect(JSON.stringify(list)).not.toContain(row.keyHash);
    // Nhật ký thay đổi không chứa bí mật hay băm.
    const audits = await ctx.prisma.auditLog.findMany({ where: { entityType: 'CameraAnalyzer', entityId: analyzerId } });
    expect(audits.length).toBeGreaterThan(0);
    expect(JSON.stringify(audits)).not.toContain(created.biMat);
    expect(JSON.stringify(audits)).not.toContain(row.keyHash);
    await api(ctx.app, admin).post('/camera/may-phan-tich', { ma: code, ten: 'Trùng mã' }).expect(409);
  });

  it('đổi khóa: bí mật mới hiện một lần, băm đổi, bí mật cũ không còn khớp', async () => {
    const before = await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: analyzerId } });
    const rotated = (await api(ctx.app, admin).post(`/camera/may-phan-tich/${analyzerId}/doi-khoa`).expect(201)).body as { biMat: string };
    const after = await ctx.prisma.cameraAnalyzer.findUniqueOrThrow({ where: { id: analyzerId } });
    expect(after.keyHash).not.toBe(before.keyHash);
    expect(after.keyHash).toBe(hashCameraSecret(rotated.biMat));
  });

  it('tạm tắt, bật lại, thu hồi; thu hồi là dứt khoát (không bật lại, không đổi khóa, không gắn camera mới)', async () => {
    const other = (await api(ctx.app, admin).post('/camera/may-phan-tich', { ma: uniq('MPT'), ten: 'Máy phụ' }).expect(201)).body as { id: string };
    const status = async (s: string) => api(ctx.app, admin).post(`/camera/may-phan-tich/${other.id}/trang-thai`, { trangThai: s });
    expect(((await status('TAM_TAT')).body as { trangThai: string }).trangThai).toBe('TAM_TAT');
    expect(((await status('HOAT_DONG')).body as { trangThai: string }).trangThai).toBe('HOAT_DONG');
    expect(((await status('THU_HOI')).body as { trangThai: string }).trangThai).toBe('THU_HOI');
    await status('HOAT_DONG').then((r) => expect(r.status).toBe(409));
    await api(ctx.app, admin).post(`/camera/may-phan-tich/${other.id}/doi-khoa`).expect(409);
    await api(ctx.app, admin).post('/camera/camera', { ma: uniq('CAM'), ten: 'Camera', mayPhanTichId: other.id, soKenh: 1, mucDich: ['ANH_TIEN_DO'] }).expect(409);
    await api(ctx.app, admin).post(`/camera/may-phan-tich/${other.id}/trang-thai`, { trangThai: 'MAT_KET_NOI' }).expect(400);
  });

  it('chỉ người có CAMERA_CAU_HINH toàn công ty quản máy phân tích; chỉ huy trưởng, thủ kho, tài khoản ngoài bị từ chối', async () => {
    for (const u of [chiefA, storekeeperA, outsider]) {
      await api(ctx.app, u).get('/camera/may-phan-tich').expect(403);
      await api(ctx.app, u).post('/camera/may-phan-tich', { ma: uniq('MPT'), ten: 'X' }).expect(403);
      await api(ctx.app, u).post(`/camera/may-phan-tich/${analyzerId}/doi-khoa`).expect(403);
    }
  });

  it('tạo camera; lọc mã sai, mục đích sai; mã camera duy nhất toàn công ty', async () => {
    const code = uniq('CAM');
    const body = { ma: code, ten: 'Camera cổng chính', mayPhanTichId: analyzerId, soKenh: 3, viTri: 'Cổng phía đông', mucDich: ['CONG_RA_VAO', 'ANH_TIEN_DO'] };
    const made = (await api(ctx.app, admin).post('/camera/camera', body).expect(201)).body as { id: string; trangThai: string; phuToanBoKhuLamViec: boolean };
    cameraId = made.id;
    expect(made.trangThai).toBe('HOAT_DONG');
    expect(made.phuToanBoKhuLamViec).toBe(false);
    await api(ctx.app, admin).post('/camera/camera', body).expect(409);
    await api(ctx.app, admin).post('/camera/camera', { ...body, ma: `${uniq('cam')} co dau cach` }).expect(400);
    await api(ctx.app, admin).post('/camera/camera', { ...body, ma: uniq('CAM'), mucDich: ['NHAN_DIEN_KHUON_MAT'] }).expect(400);
    // Không nhận trường lạ như địa chỉ luồng khi sửa.
    await api(ctx.app, admin).patch(`/camera/camera/${cameraId}`, { diaChiLuong: 'rtsp://x' }).expect(400);
    const patched = (await api(ctx.app, admin).patch(`/camera/camera/${cameraId}`, { phuToanBoKhuLamViec: true, trangThai: 'TAM_TAT' }).expect(200)).body as { phuToanBoKhuLamViec: boolean; trangThai: string };
    expect(patched).toMatchObject({ phuToanBoKhuLamViec: true, trangThai: 'TAM_TAT' });
    await api(ctx.app, admin).patch(`/camera/camera/${cameraId}`, { trangThai: 'MAT_TIN_HIEU' }).expect(400);
    await api(ctx.app, admin).patch(`/camera/camera/${cameraId}`, { trangThai: 'HOAT_DONG' }).expect(200);
  });

  it('M24 số 4 (phần thời kỳ): hai thời kỳ của cùng camera không chồng nhau; chuyển công trường bằng đóng cũ, mở mới', async () => {
    const add = (body: object) => api(ctx.app, admin).post(`/camera/camera/${cameraId}/thoi-ky`, body);
    const first = (await add({ duAnId: projectA, tuNgay: '2026-01-01' }).expect(201)).body as { id: string; denNgay: string | null };
    expect(first.denNgay).toBeNull();
    // Thời kỳ cũ đang mở nên mọi thời kỳ về sau đều chồng.
    await add({ duAnId: projectB, tuNgay: '2026-06-01' }).expect(409);
    await add({ duAnId: projectB, tuNgay: '2025-12-01', denNgay: '2026-01-01' }).expect(409);
    await api(ctx.app, admin).post(`/camera/thoi-ky/${first.id}/dong`, { denNgay: '2025-12-31' }).expect(400);
    const closed = (await api(ctx.app, admin).post(`/camera/thoi-ky/${first.id}/dong`, { denNgay: '2026-05-31' }).expect(201)).body as { denNgay: string };
    expect(closed.denNgay).toBe('2026-05-31');
    await api(ctx.app, admin).post(`/camera/thoi-ky/${first.id}/dong`, { denNgay: '2026-06-30' }).expect(409);
    await add({ duAnId: projectB, tuNgay: '2026-05-31' }).expect(409); // trùng đúng ngày đóng
    const second = (await add({ duAnId: projectB, tuNgay: '2026-06-01' }).expect(201)).body as { id: string };
    expect(second.id).toBeTruthy();
    await add({ duAnId: projectA, tuNgay: '2026-08-01', denNgay: '2026-07-01' }).expect(400);
    await add({ duAnId: '00000000-0000-4000-8000-000000000000', tuNgay: '2030-01-01' }).expect(404);
    // Khoảng giữa hai thời kỳ bị đóng vẫn trống: xen một thời kỳ có hạn vào chỗ trống thì hợp lệ.
    const camera2 = (await api(ctx.app, admin).post('/camera/camera', { ma: uniq('CAM'), ten: 'Camera hai', mayPhanTichId: analyzerId, soKenh: 4, mucDich: ['DEM_NGUOI'] }).expect(201)).body as { id: string };
    const add2 = (body: object) => api(ctx.app, admin).post(`/camera/camera/${camera2.id}/thoi-ky`, body);
    await add2({ duAnId: projectA, tuNgay: '2026-01-01', denNgay: '2026-01-31' }).expect(201);
    await add2({ duAnId: projectB, tuNgay: '2026-03-01', denNgay: '2026-03-31' }).expect(201);
    await add2({ duAnId: projectA, tuNgay: '2026-02-01', denNgay: '2026-02-28' }).expect(201);
    await add2({ duAnId: projectA, tuNgay: '2026-02-28', denNgay: '2026-03-01' }).expect(409);
    // Bảng có thêm ràng buộc CHECK ở cơ sở dữ liệu.
    await expect(ctx.prisma.$executeRaw`UPDATE "CameraProjectPeriod" SET "toDate" = '2020-01-01' WHERE "cameraId" = ${camera2.id}::uuid`).rejects.toThrow();
  });

  it('M24 số 12 (phạm vi): người dự án khác không thấy camera; thấy thời kỳ của dự án mình; tài khoản ngoài và thợ bị từ chối', async () => {
    const aList = (await api(ctx.app, chiefA).get('/camera/camera').expect(200)).body as { id: string; thoiKy: { duAnId: string }[] }[];
    const aMine = aList.find((c) => c.id === cameraId)!;
    expect(aMine).toBeTruthy();
    expect(aMine.thoiKy.map((p) => p.duAnId)).toEqual([projectA]); // thời kỳ dự án B không lộ cho A
    const bList = (await api(ctx.app, chiefB).get('/camera/camera').expect(200)).body as { id: string; thoiKy: { duAnId: string }[] }[];
    expect(bList.find((c) => c.id === cameraId)!.thoiKy.map((p) => p.duAnId)).toEqual([projectB]);
    const adminList = (await api(ctx.app, admin).get('/camera/camera').expect(200)).body as { id: string; duAnHienTaiId: string | null }[];
    expect(adminList.find((c) => c.id === cameraId)).toBeTruthy();
    await api(ctx.app, outsider).get('/camera/camera').expect(403);
    // Camera chưa từng thuộc dự án nào chỉ người cấu hình thấy.
    const lonely = (await api(ctx.app, admin).post('/camera/camera', { ma: uniq('CAM'), ten: 'Chưa gán', mayPhanTichId: analyzerId, soKenh: 9, mucDich: ['AN_TOAN'] }).expect(201)).body as { id: string };
    expect(((await api(ctx.app, chiefA).get('/camera/camera').expect(200)).body as { id: string }[]).some((c) => c.id === lonely.id)).toBe(false);
    await api(ctx.app, chiefA).get(`/camera/camera/${lonely.id}`).expect(404);
    await api(ctx.app, chiefA).get(`/camera/camera/${lonely.id}/vung`).expect(404);
    await api(ctx.app, chiefA).get(`/camera/camera/${lonely.id}/lich-chup`).expect(404);
    // Chỉ huy trưởng và thủ kho đọc được camera của dự án mình nhưng không sửa được.
    await api(ctx.app, chiefA).get(`/camera/camera/${cameraId}`).expect(200);
    await api(ctx.app, storekeeperA).get(`/camera/camera/${cameraId}`).expect(200);
    await api(ctx.app, chiefA).patch(`/camera/camera/${cameraId}`, { ten: 'Đổi tên' }).expect(403);
    await api(ctx.app, chiefA).post(`/camera/camera/${cameraId}/thoi-ky`, { duAnId: projectA, tuNgay: '2030-01-01' }).expect(403);
    await api(ctx.app, chiefB).get(`/camera/camera/${cameraId}/vung`).expect(200);
  });

  it('vùng có phiên bản: sửa tạo phiên bản mới, bản cũ thành DA_THAY; vạch cổng mặc định chỉ đếm xe tải – ben và bồn', async () => {
    const gate = {
      ten: 'Vạch cổng đông',
      loai: 'VACH_CONG',
      hinhHoc: { diem: [{ x: 0.1, y: 0.8 }, { x: 0.9, y: 0.8 }], chieuVao: 'TRAI' },
    };
    const v1 = (await api(ctx.app, admin).post(`/camera/camera/${cameraId}/vung`, gate).expect(201)).body as { id: string; vungKhoa: string; phienBan: number; loaiXe: string[]; trangThai: string };
    expect(v1).toMatchObject({ phienBan: 1, trangThai: 'HIEN_HANH', loaiXe: ['XE_TAI_BEN', 'XE_BON_BE_TONG'] });
    const v2 = (await api(ctx.app, admin).put(`/camera/vung/${v1.id}`, { ...gate, loaiXe: ['XE_TAI_BEN', 'XE_CON'] }).expect(200)).body as { id: string; vungKhoa: string; phienBan: number; loaiXe: string[] };
    expect(v2).toMatchObject({ vungKhoa: v1.vungKhoa, phienBan: 2, loaiXe: ['XE_TAI_BEN', 'XE_CON'] });
    const old = await ctx.prisma.cameraZone.findUniqueOrThrow({ where: { id: v1.id } });
    expect(old.status).toBe('DA_THAY');
    await api(ctx.app, admin).put(`/camera/vung/${v1.id}`, gate).expect(409); // chỉ sửa bản hiện hành
    const current = (await api(ctx.app, chiefA).get(`/camera/camera/${cameraId}/vung`).expect(200)).body as { id: string }[];
    expect(current.map((z) => z.id)).toEqual([v2.id]);
    const history = (await api(ctx.app, chiefA).get(`/camera/camera/${cameraId}/vung?tatCa=1`).expect(200)).body as { phienBan: number }[];
    expect(history.map((z) => z.phienBan).sort()).toEqual([1, 2]);
    await api(ctx.app, chiefA).put(`/camera/vung/${v2.id}`, gate).expect(403);
    const stopped = (await api(ctx.app, admin).post(`/camera/vung/${v2.id}/ngung`).expect(201)).body as { trangThai: string };
    expect(stopped.trangThai).toBe('NGUNG');
  });

  it('kiểm hình học vùng: vạch cổng đúng 2 điểm và có chiều vào, đa giác ≥ 3 điểm, tọa độ trong 0–1, máy chỉ gắn vùng máy', async () => {
    const post = (body: object) => api(ctx.app, admin).post(`/camera/camera/${cameraId}/vung`, body);
    const poly = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.5, y: 0.9 }];
    await post({ ten: 'Vạch thiếu chiều', loai: 'VACH_CONG', hinhHoc: { diem: poly.slice(0, 2) } }).expect(400);
    await post({ ten: 'Vạch 3 điểm', loai: 'VACH_CONG', hinhHoc: { diem: poly, chieuVao: 'TRAI' } }).expect(400);
    await post({ ten: 'Đa giác 2 điểm', loai: 'VUNG_LAM_VIEC', hinhHoc: { diem: poly.slice(0, 2) } }).expect(400);
    await post({ ten: 'Ngoài ảnh', loai: 'VUNG_CAM', hinhHoc: { diem: [{ x: 0, y: 0 }, { x: 1.5, y: 0 }, { x: 0, y: 1 }] } }).expect(400);
    await post({ ten: 'Làm việc có máy', loai: 'VUNG_LAM_VIEC', hinhHoc: { diem: poly }, loaiMay: 'Máy xúc' }).expect(400);
    await post({ ten: 'Vùng có xe', loai: 'VUNG_CAM', hinhHoc: { diem: poly }, loaiXe: ['XE_TAI_BEN'] }).expect(400);
    await post({ ten: 'Máy không có thật', loai: 'VUNG_MAY', hinhHoc: { diem: poly }, mayId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    await post({ ten: 'Chỗ máy xúc đứng', loai: 'VUNG_MAY', hinhHoc: { diem: poly }, loaiMay: 'Máy xúc', khungGio: ['07:00-17:00'] }).expect(201);
    await post({ ten: 'Khung giờ sai', loai: 'VUNG_MAY', hinhHoc: { diem: poly }, khungGio: ['7h-17h'] }).expect(400);
    await post({ ten: 'Đường công cộng', loai: 'VUNG_BO_QUA', hinhHoc: { diem: poly } }).expect(201);
  });

  it('lịch chụp: mặc định 07:00, 11:00, 16:00 mọi ngày, có gợi ý nhật ký; đặt lại, kiểm giờ và thứ', async () => {
    const def = (await api(ctx.app, chiefA).get(`/camera/camera/${cameraId}/lich-chup`).expect(200)).body as { gio: string[]; thu: number[]; goiYNhatKy: boolean; macDinh: boolean };
    expect(def).toMatchObject({ gio: ['07:00', '11:00', '16:00'], thu: [], goiYNhatKy: true, macDinh: true });
    const put = (body: object) => api(ctx.app, admin).put(`/camera/camera/${cameraId}/lich-chup`, body);
    await put({ gio: ['25:00'] }).expect(400);
    await put({ gio: [] }).expect(400);
    await put({ gio: ['08:00', '08:00'] }).expect(400);
    await put({ gio: ['08:00'], thu: [8] }).expect(400);
    const saved = (await put({ gio: ['16:00', '09:30'], thu: [3, 1], goiYNhatKy: false }).expect(200)).body as { gio: string[]; thu: number[]; goiYNhatKy: boolean; macDinh: boolean };
    expect(saved).toMatchObject({ gio: ['09:30', '16:00'], thu: [1, 3], goiYNhatKy: false, macDinh: false });
    await api(ctx.app, chiefA).put(`/camera/camera/${cameraId}/lich-chup`, { gio: ['09:00'] }).expect(403);
  });

  it('cấu hình camera: mặc định, đổi và ghi nhật ký; chỉ quản trị đổi; giờ làm việc và loại xe được kiểm', async () => {
    const got = (await api(ctx.app, chiefA).get('/camera/cau-hinh').expect(200)).body as typeof DEFAULT_CAMERA_CONFIG & { macDinh: unknown };
    expect(got.cuaSoGopPhut).toBe(10);
    expect(got.macDinh).toBeTruthy();
    await api(ctx.app, outsider).get('/camera/cau-hinh').expect(403);
    const next = { ...DEFAULT_CAMERA_CONFIG, cuaSoGopPhut: 15, nguongLechXe: { luot: 3, tyLeBp: 3000 } };
    await api(ctx.app, chiefA).put('/camera/cau-hinh', next).expect(403);
    await api(ctx.app, admin).put('/camera/cau-hinh', { ...next, gioLamViec: { tu: '18:00', den: '06:00' } }).expect(400);
    await api(ctx.app, admin).put('/camera/cau-hinh', { ...next, loaiXeDuaVaoDoiChieu: [] }).expect(400);
    await api(ctx.app, admin).put('/camera/cau-hinh', { ...next, thoiHanLuu: { ...next.thoiHanLuu, anhTienDoThang: 0 } }).expect(400);
    await api(ctx.app, admin).put('/camera/cau-hinh', next).expect(200);
    const after = (await api(ctx.app, chiefA).get('/camera/cau-hinh').expect(200)).body as { cuaSoGopPhut: number; nguongLechXe: { luot: number } };
    expect(after.cuaSoGopPhut).toBe(15);
    expect(after.nguongLechXe.luot).toBe(3);
    const audit = await ctx.prisma.auditLog.findFirst({ where: { entityType: 'AppSetting', entityId: 'camera' }, orderBy: { at: 'desc' } });
    expect(audit?.action).toBe('SUA');
    // Trả cấu hình về mặc định để các lần chạy khác không bị lệch.
    await api(ctx.app, admin).put('/camera/cau-hinh', DEFAULT_CAMERA_CONFIG).expect(200);
  });
});
