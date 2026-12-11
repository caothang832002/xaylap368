// M24-6 (docs/57 mục 6.1, 6.3; kiểm thử M24 số 6 và số 12): API phục vụ màn hình Camera (1) — tổng quan và ảnh tiến độ theo khoảng ngày.
// Dữ liệu là dữ liệu giả ghi thẳng vào cơ sở dữ liệu (không cần máy phân tích hay camera thật).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const HOUR = 3_600_000;
const VN = 7 * HOUR;
const vnDay = (offsetDays: number) => new Date(Date.now() + VN + offsetDays * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!hasDatabase)('M24-6: tổng quan và ảnh tiến độ theo khoảng ngày', () => {
  let ctx: TestApp;
  let projectA: string;
  let projectB: string;
  let analyzerId: string;
  let cam1: { id: string; code: string };
  let cam2: { id: string; code: string };
  let viewer: TestUser;
  let other: TestUser;
  let noCamera: TestUser;
  const day = vnDay(-1);

  async function makeCamera(name: string, status: 'HOAT_DONG' | 'MAT_TIN_HIEU' = 'HOAT_DONG') {
    const row = await ctx.prisma.camera.create({
      data: {
        code: uniq('CAM'),
        name,
        analyzerId,
        channelNo: 1,
        purposes: ['ANH_TIEN_DO', 'CONG_RA_VAO'],
        status,
        lastSignalAt: new Date(),
        periods: { create: [{ projectId: projectA, fromDate: new Date('2020-01-01') }] },
      },
    });
    return { id: row.id, code: row.code };
  }
  /** Ghi sự kiện ảnh tiến độ lúc `time` (giờ Việt Nam) của ngày `d`, kèm một ảnh giả. */
  async function progressPhoto(camera: { id: string }, d: string, time: string, projectId = projectA) {
    const event = await ctx.prisma.cameraEvent.create({
      data: {
        eventKey: uniq('ev'),
        analyzerId,
        cameraId: camera.id,
        projectId,
        kind: 'ANH_TIEN_DO',
        startedAt: new Date(`${d}T${time}:00+07:00`),
        endedAt: new Date(`${d}T${time}:00+07:00`),
        sentAt: new Date(),
        data: {},
        source: 'GIA_LAP',
        status: 'DA_TONG_HOP',
      },
    });
    const photo = await ctx.prisma.attachment.create({
      data: { projectId, entityType: 'CameraEvent', entityId: event.id, fileName: `anh-${time.replace(':', '')}.png`, mimeType: 'image/png', size: 10, sha256: randomUUID().replace(/-/g, '').padEnd(64, '0'), storageKey: uniq('khoa'), captureSource: 'CAMERA' },
    });
    return { eventId: event.id, photoId: photo.id };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    projectA = await createProject(ctx.prisma, 'Dự án Camera Màn hình A');
    projectB = await createProject(ctx.prisma, 'Dự án Camera Màn hình B');
    const analyzer = await ctx.prisma.cameraAnalyzer.create({ data: { code: uniq('MPT'), name: 'Máy giả lập M24-6', keyHash: uniq('bam'), keyPrefix: 'gl6' } });
    analyzerId = analyzer.id;
    cam1 = await makeCamera('Camera cổng chính');
    cam2 = await makeCamera('Camera bãi vật liệu', 'MAT_TIN_HIEU');
    viewer = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectA }]);
    other = await createUser(ctx.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: projectB }]);
    // Kế toán có xem dự án nhưng không có CAMERA_XEM.
    noCamera = await createUser(ctx.prisma, [{ role: 'KE_TOAN', projectId: projectA }]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('số 12 (quyền): tổng quan cần CAMERA_XEM của đúng dự án; người dự án khác và người không có quyền bị từ chối', async () => {
    await api(ctx.app, viewer).get(`/camera/tong-quan?duAnId=${projectA}`).expect(200);
    await api(ctx.app, other).get(`/camera/tong-quan?duAnId=${projectA}`).expect(403);
    await api(ctx.app, noCamera).get(`/camera/tong-quan?duAnId=${projectA}`).expect(403);
  });

  it('tổng quan: KPI, bảng camera có trạng thái và ảnh gần nhất, camera của dự án khác không lẫn vào', async () => {
    const latest = await progressPhoto(cam1, day, '11:00');
    await progressPhoto(cam1, day, '07:00');
    // Hai sự kiện an toàn chờ xác nhận (một đã chuyển nên không tính), một dòng đối chiếu chờ xem.
    const base = { analyzerId, cameraId: cam1.id, projectId: projectA, startedAt: new Date(), endedAt: new Date(), sentAt: new Date(), data: {}, source: 'GIA_LAP' as const };
    await ctx.prisma.cameraEvent.createMany({
      data: [
        { ...base, eventKey: uniq('ev'), kind: 'KHONG_MU', status: 'MOI' },
        { ...base, eventKey: uniq('ev'), kind: 'VAO_VUNG_CAM', status: 'MOI' },
        { ...base, eventKey: uniq('ev'), kind: 'KHONG_MU', status: 'DA_CHUYEN_M23' },
      ],
    });
    await ctx.prisma.cameraReconciliation.create({ data: { projectId: projectA, day: new Date(`${day}T00:00:00.000Z`), kind: 'XE_KHO', subjectKey: 'TONG', subjectLabel: 'Tổng', cameraValue: 10, systemValue: 3, diffAbs: 7, status: 'CHO_XEM' } });
    const foreign = await ctx.prisma.camera.create({ data: { code: uniq('CAM'), name: 'Camera dự án khác', analyzerId, channelNo: 9, purposes: [], periods: { create: [{ projectId: projectB, fromDate: new Date('2020-01-01') }] } } });

    const res = await api(ctx.app, viewer).get(`/camera/tong-quan?duAnId=${projectA}`);
    expect(res.status).toBe(200);
    expect(res.body.kpi).toEqual({ cameraHoatDong: 1, cameraTong: 2, matTinHieu: 1, canhBaoChoXacNhan: 2, doiChieuChoXem: 1, canKiemTra: 0 });
    const names = res.body.camera.map((c: { ten: string }) => c.ten);
    expect(names).toContain('Camera cổng chính');
    expect(names).not.toContain('Camera dự án khác');
    expect(foreign.id).toBeTruthy();
    const row = res.body.camera.find((c: { id: string }) => c.id === cam1.id);
    expect(row.trangThai).toBe('HOAT_DONG');
    expect(row.anhGanNhat.anhId).toBe(latest.photoId);
    expect(res.body.camera.find((c: { id: string }) => c.id === cam2.id).anhGanNhat).toBeNull();
    // Chỉ ảnh tiến độ toàn cảnh được đưa ra: không có đường dẫn ảnh cảnh báo.
    expect(JSON.stringify(res.body)).not.toContain('KHONG_MU');
  });

  it('tổng quan: đếm xe theo giờ Việt Nam của ngày chọn, cộng mọi loại xe; ngày khác không lẫn', async () => {
    const dayStart = new Date(`${day}T00:00:00+07:00`).getTime();
    const hour = (h: number) => new Date(dayStart + h * HOUR);
    await ctx.prisma.cameraHourlyCount.createMany({
      data: [
        { projectId: projectA, cameraId: cam1.id, hourStart: hour(8), metric: 'XE_VAO', vehicleType: 'XE_TAI', value: 5 },
        { projectId: projectA, cameraId: cam1.id, hourStart: hour(8), metric: 'XE_VAO', vehicleType: 'XE_CON', value: 2 },
        { projectId: projectA, cameraId: cam1.id, hourStart: hour(8), metric: 'XE_RA', vehicleType: 'XE_TAI', value: 4 },
        { projectId: projectA, cameraId: cam1.id, hourStart: hour(23), metric: 'XE_RA', vehicleType: 'XE_TAI', value: 1 },
        { projectId: projectA, cameraId: cam1.id, hourStart: new Date(dayStart + 24 * HOUR), metric: 'XE_VAO', vehicleType: 'XE_TAI', value: 99 },
        { projectId: projectA, cameraId: cam1.id, hourStart: hour(9), metric: 'NGUOI_LON_NHAT', value: 50 },
      ],
    });
    const res = await api(ctx.app, viewer).get(`/camera/tong-quan?duAnId=${projectA}&ngay=${day}`);
    expect(res.body.ngay).toBe(day);
    expect(res.body.demXeTheoGio).toHaveLength(24);
    expect(res.body.demXeTheoGio[8]).toEqual({ gio: 8, vao: 7, ra: 4 });
    expect(res.body.demXeTheoGio[23]).toEqual({ gio: 23, vao: 0, ra: 1 });
    expect(res.body.demXeTheoGio[9]).toEqual({ gio: 9, vao: 0, ra: 0 });
    const total = res.body.demXeTheoGio.reduce((s: number, h: { vao: number; ra: number }) => s + h.vao + h.ra, 0);
    expect(total).toBe(12);
  });

  describe('số 6 (trình chiếu tuần): ảnh theo khoảng ngày và mốc giờ', () => {
    const d1 = vnDay(-3);
    const d2 = vnDay(-2);
    let ids: Record<string, string>;
    let cam3: { id: string; code: string };

    beforeAll(async () => {
      cam3 = await makeCamera('Camera trình chiếu');
      ids = {};
      for (const [d, t] of [[d1, '07:00'], [d1, '11:02'], [d1, '16:00'], [d2, '10:55'], [d2, '14:00'], [d2, '11:40']] as const) {
        ids[`${d}|${t}`] = (await progressPhoto(cam3, d, t)).photoId;
      }
      // Ảnh của dự án khác và ảnh bị bỏ qua không được lẫn vào.
      const foreignCam = await ctx.prisma.camera.create({ data: { code: uniq('CAM'), name: 'Camera khác', analyzerId, channelNo: 3, purposes: [] } });
      await progressPhoto(foreignCam, d1, '11:00', projectB);
    });

    it('có mốc 11:00: mỗi ngày mỗi camera đúng MỘT ảnh gần mốc nhất, trong độ lệch lịch chụp; ngày không có ảnh gần mốc thì bị bỏ', async () => {
      const res = await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}&cameraId=${cam3.id}&moc=11:00`);
      expect(res.status).toBe(200);
      expect(res.body.moc).toBe('11:00');
      expect(res.body.anhTienDo.map((x: { anhId: string }) => x.anhId)).toEqual([ids[`${d1}|11:02`], ids[`${d2}|10:55`]]);
      // Ngày 2 chỉ có 10:55 trong ±15 phút (11:40 và 14:00 nằm ngoài).
      expect(res.body.anhTienDo.map((x: { ngay: string }) => x.ngay)).toEqual([d1, d2]);
      expect(res.body.soAnh).toBe(2);
    });

    it('không có mốc: trả mọi ảnh tiến độ trong khoảng, theo thứ tự thời gian; mốc khác chọn ảnh khác', async () => {
      const all = await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}&cameraId=${cam3.id}`);
      expect(all.body.soAnh).toBe(6);
      const times = all.body.anhTienDo.map((x: { luc: string }) => x.luc);
      expect([...times].sort()).toEqual(times);
      const seven = await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}&cameraId=${cam3.id}&moc=07:00`);
      expect(seven.body.anhTienDo.map((x: { anhId: string }) => x.anhId)).toEqual([ids[`${d1}|07:00`]]);
    });

    it('khoảng ngày tối đa 6 tháng; ngày ngược; mốc sai định dạng đều bị từ chối', async () => {
      await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${vnDay(-300)}&denNgay=${vnDay(0)}`).expect(400);
      await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${vnDay(-183)}&denNgay=${vnDay(0)}`).expect(200);
      await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d2}&denNgay=${d1}`).expect(400);
      await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}&moc=25:99`).expect(400);
    });

    it('số 12: người dự án khác không thấy ảnh của dự án này; ảnh dự án khác không lẫn vào kết quả', async () => {
      await api(ctx.app, other).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}`).expect(403);
      const res = await api(ctx.app, viewer).get(`/camera/anh-tien-do/khoang?duAnId=${projectA}&tuNgay=${d1}&denNgay=${d2}&moc=11:00`);
      expect(res.body.anhTienDo.every((x: { cameraId: string }) => x.cameraId === cam3.id)).toBe(true);
    });
  });
});
