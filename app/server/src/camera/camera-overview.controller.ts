// M24-6 (docs/57 mục 6.1, 6.3; kiểm thử M24 số 6 phần giao diện, số 12 phần phạm vi): dữ liệu cho màn hình Camera (1).
//  - GET /api/camera/tong-quan          thẻ Tổng quan của dự án: số liệu KPI, bảng camera (trạng thái, lần có tín hiệu gần nhất, ảnh gần nhất),
//                                       đếm xe theo giờ của một ngày (XE_VAO, XE_RA từ bảng đếm theo giờ của M24-3);
//  - GET /api/camera/anh-tien-do/khoang ảnh tiến độ theo khoảng ngày (tối đa 6 tháng) cho lưới ảnh và trình chiếu tua nhanh: có mốc giờ thì
//                                       mỗi ngày mỗi camera lấy MỘT ảnh gần mốc nhất (trong độ lệch lịch chụp cấu hình), không có thì lấy mọi ảnh.
// Chỉ đọc; không sửa số liệu nào. Phạm vi theo dự án qua quyền CAMERA_XEM (tổng quan) hoặc quyền xem ảnh tiến độ (khoảng ngày);
// tài khoản ngoài không xem. Ảnh có người không đi qua đường này (chỉ ảnh tiến độ toàn cảnh).
import { BadRequestException, Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cameraConfig } from './camera-config.js';
import { NEEDS_CHECK_NOTE, needsCheckView } from './camera-tamper.js';

/** CAM-4: chú thích cố định dưới biểu đồ số người. */
export const PEOPLE_CHART_NOTE = 'Số camera — tham khảo, không thay chấm công.';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * HOUR_MS;
/** docs/57 mục 4.3: chọn khoảng ngày tùy ý tới 6 tháng. */
export const MAX_RANGE_DAYS = 184;
/** Trần số ảnh trả về một lần khi không chọn mốc giờ (lưới ảnh). */
const MAX_ALL_PHOTOS = 600;
/** Loại sự kiện an toàn chờ xác nhận (M24-5 sẽ chuyển sang hàng quan sát của M23). */
const SAFETY_KINDS = ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO'] as const;

const OverviewQuery = z.object({ duAnId: zUuid, ngay: zDate.optional() });
const RangeQuery = z.object({
  duAnId: zUuid,
  tuNgay: zDate,
  denNgay: zDate,
  cameraId: zUuid.optional(),
  moc: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Mốc giờ phải có dạng HH:MM.')
    .optional(),
});

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const vnToday = () => new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(0, 10);
/** Ngày dương lịch giờ Việt Nam của một thời điểm. */
const vnDayOf = (at: Date) => new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
const vnMinuteOf = (at: Date) => {
  const local = new Date(at.getTime() + VN_OFFSET_MS);
  return local.getUTCHours() * 60 + local.getUTCMinutes() + local.getUTCSeconds() / 60;
};

function assertView(me: UserContext, projectId: string, permissions: string[]): void {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được camera.');
  if (!permissions.some((p) => can(me, p as never, projectId))) {
    throw new ForbiddenException(permissions.includes('CAMERA_XEM') && permissions.length === 1 ? 'Bạn không có quyền xem camera của dự án này (cần quyền CAMERA_XEM).' : 'Bạn không có quyền xem ảnh tiến độ của dự án này.');
  }
}

@Controller()
export class CameraOverviewController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('camera/tong-quan')
  async overview(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(OverviewQuery, query ?? {});
    assertView(me, q.duAnId, ['CAMERA_XEM']);
    const scoped = this.prisma.forUser(me);
    const day = q.ngay ?? new Date(`${vnToday()}T00:00:00.000Z`);
    const dayIso = isoDay(day);
    const dayStart = new Date(day.getTime() - VN_OFFSET_MS); // nửa đêm giờ Việt Nam của ngày đó

    // Camera đang thuộc dự án này (thời kỳ chứa ngày xem).
    const cameras = await this.prisma.camera.findMany({
      where: { periods: { some: { projectId: q.duAnId, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gte: day } }] } } },
      orderBy: { code: 'asc' },
      take: 500,
    });
    const rows = [];
    for (const camera of cameras) {
      const event = await scoped.cameraEvent.findFirst({
        where: { cameraId: camera.id, projectId: q.duAnId, kind: 'ANH_TIEN_DO', status: { not: 'BO_QUA' }, photosExpired: false },
        orderBy: { startedAt: 'desc' },
        select: { id: true, startedAt: true },
      });
      const photo = event ? await this.prisma.attachment.findFirst({ where: { entityType: 'CameraEvent', entityId: event.id }, orderBy: { createdAt: 'asc' }, select: { id: true, fileName: true } }) : null;
      rows.push({
        id: camera.id,
        ma: camera.code,
        ten: camera.name,
        viTri: camera.positionNote,
        mucDich: camera.purposes,
        trangThai: camera.status,
        coTinHieuGanNhat: camera.lastSignalAt ? camera.lastSignalAt.toISOString() : null,
        anhGanNhat: event && photo ? { anhId: photo.id, tenTep: photo.fileName, luc: event.startedAt.toISOString() } : null,
        canKiemTra: needsCheckView(camera), // CAM-3
      });
    }

    // M24-5: cảnh báo chờ xác nhận = sự kiện đầu chưa chuyển (còn MOI) + quan sát camera đang chờ ở M23.
    const [canhBaoChuaChuyen, quanSatCho, doiChieuChoXem] = await Promise.all([
      scoped.cameraEvent.count({ where: { projectId: q.duAnId, kind: { in: [...SAFETY_KINDS] }, status: 'MOI', mergedIntoId: null } }),
      scoped.safetyObservation.count({ where: { projectId: q.duAnId, source: 'CAMERA', status: 'CHO_XAC_NHAN' } }),
      scoped.cameraReconciliation.count({ where: { projectId: q.duAnId, status: 'CHO_XEM' } }),
    ]);
    const canhBaoChoXacNhan = canhBaoChuaChuyen + quanSatCho;

    // Đếm xe theo giờ (giờ Việt Nam) của ngày xem; cộng mọi camera và mọi loại xe của dự án.
    const counts = await scoped.cameraHourlyCount.findMany({
      where: { projectId: q.duAnId, metric: { in: ['XE_VAO', 'XE_RA'] }, hourStart: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) } },
      select: { hourStart: true, metric: true, value: true },
      take: 5000,
    });
    const byHour = Array.from({ length: 24 }, (_, gio) => ({ gio, vao: 0, ra: 0 }));
    for (const c of counts) {
      const h = Math.floor((c.hourStart.getTime() - dayStart.getTime()) / HOUR_MS);
      const slot = byHour[h];
      if (!slot) continue;
      if (c.metric === 'XE_VAO') slot.vao += c.value;
      else slot.ra += c.value;
    }

    // CAM-4 (docs/75): số người theo giờ của ngày xem, từng camera có mục đích DEM_NGUOI — đọc số đã tổng hợp (NGUOI_TRUNG_VI,
    // NGUOI_LON_NHAT của bảng đếm theo giờ M24-3), không tính lại; vùng bỏ qua đã loại ở khâu tổng hợp. Nhiều vùng cùng giờ: cộng.
    const peopleCams = rows.filter((r) => r.mucDich.includes('DEM_NGUOI'));
    const peopleCounts = peopleCams.length
      ? await scoped.cameraHourlyCount.findMany({
          where: { projectId: q.duAnId, cameraId: { in: peopleCams.map((r) => r.id) }, metric: { in: ['NGUOI_TRUNG_VI', 'NGUOI_LON_NHAT'] }, hourStart: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) } },
          select: { cameraId: true, hourStart: true, metric: true, value: true },
          take: 5000,
        })
      : [];
    const demNguoiTheoGio = peopleCams.map((r) => {
      const gio = Array.from({ length: 24 }, (_, h) => ({ gio: h, trungVi: null as number | null, lonNhat: null as number | null }));
      let coSoLieu = false;
      for (const c of peopleCounts) {
        if (c.cameraId !== r.id) continue;
        const slot = gio[Math.floor((c.hourStart.getTime() - dayStart.getTime()) / HOUR_MS)];
        if (!slot) continue;
        coSoLieu = true;
        if (c.metric === 'NGUOI_TRUNG_VI') slot.trungVi = (slot.trungVi ?? 0) + c.value;
        else slot.lonNhat = (slot.lonNhat ?? 0) + c.value;
      }
      return { cameraId: r.id, ma: r.ma, ten: r.ten, coSoLieu, canKiemTra: r.canKiemTra !== null, gio };
    });

    return {
      duAnId: q.duAnId,
      ngay: dayIso,
      kpi: {
        cameraHoatDong: rows.filter((r) => r.trangThai === 'HOAT_DONG').length,
        cameraTong: rows.length,
        matTinHieu: rows.filter((r) => r.trangThai === 'MAT_TIN_HIEU').length,
        canhBaoChoXacNhan,
        doiChieuChoXem,
        canKiemTra: rows.filter((r) => r.canKiemTra !== null).length, // CAM-3
      },
      camera: rows,
      demXeTheoGio: byHour,
      demNguoiTheoGio,
      ghiChuDemNguoi: PEOPLE_CHART_NOTE,
      ghiChuCanKiemTra: NEEDS_CHECK_NOTE,
    };
  }

  @Get('camera/anh-tien-do/khoang')
  async range(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(RangeQuery, query ?? {});
    assertView(me, q.duAnId, ['DU_AN_XEM', 'NHAT_KY_LAP', 'CAMERA_XEM']);
    if (q.denNgay < q.tuNgay) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
    const days = Math.round((q.denNgay.getTime() - q.tuNgay.getTime()) / DAY_MS) + 1;
    if (days > MAX_RANGE_DAYS) throw new BadRequestException('Khoảng ngày tối đa 6 tháng (184 ngày).');
    const config = await cameraConfig(this.prisma);
    const from = new Date(q.tuNgay.getTime() - VN_OFFSET_MS);
    const to = new Date(q.denNgay.getTime() - VN_OFFSET_MS + DAY_MS);
    const scoped = this.prisma.forUser(me);
    const events = await scoped.cameraEvent.findMany({
      where: { projectId: q.duAnId, kind: 'ANH_TIEN_DO', status: { not: 'BO_QUA' }, photosExpired: false, startedAt: { gte: from, lt: to }, ...(q.cameraId ? { cameraId: q.cameraId } : {}) },
      orderBy: { startedAt: 'asc' },
      take: 20_000,
    });

    // Có mốc giờ: mỗi (ngày, camera) giữ một sự kiện gần mốc nhất, trong độ lệch lịch chụp.
    let picked = events;
    if (q.moc) {
      const [h, m] = q.moc.split(':').map(Number);
      const target = h! * 60 + m!;
      const best = new Map<string, { event: (typeof events)[number]; gap: number }>();
      for (const e of events) {
        const gap = Math.abs(vnMinuteOf(e.startedAt) - target);
        if (gap > config.lechLichChupPhut) continue;
        const key = `${vnDayOf(e.startedAt)}|${e.cameraId}`;
        const cur = best.get(key);
        if (!cur || gap < cur.gap) best.set(key, { event: e, gap });
      }
      picked = [...best.values()].map((x) => x.event).sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    }
    const catBot = !q.moc && picked.length > MAX_ALL_PHOTOS;
    if (catBot) picked = picked.slice(0, MAX_ALL_PHOTOS);

    const photos = picked.length
      ? await this.prisma.attachment.findMany({ where: { entityType: 'CameraEvent', entityId: { in: picked.map((e) => e.id) } }, orderBy: { createdAt: 'asc' }, select: { id: true, entityId: true, fileName: true } })
      : [];
    const firstPhoto = new Map<string, { id: string; fileName: string }>();
    for (const p of photos) if (!firstPhoto.has(p.entityId)) firstPhoto.set(p.entityId, { id: p.id, fileName: p.fileName });
    const cameraIds = [...new Set(picked.map((e) => e.cameraId))];
    const cameras = cameraIds.length ? await this.prisma.camera.findMany({ where: { id: { in: cameraIds } }, include: { schedule: true } }) : [];
    const cameraOf = new Map(cameras.map((c) => [c.id, c]));

    const items = [];
    for (const e of picked) {
      const photo = firstPhoto.get(e.id);
      if (!photo) continue;
      const camera = cameraOf.get(e.cameraId);
      items.push({
        suKienId: e.id,
        ngay: vnDayOf(e.startedAt),
        luc: e.startedAt.toISOString(),
        cameraId: e.cameraId,
        maCamera: camera?.code ?? null,
        tenCamera: camera?.name ?? null,
        anhId: photo.id,
        tenTep: photo.fileName,
      });
    }
    return { duAnId: q.duAnId, tuNgay: isoDay(q.tuNgay), denNgay: isoDay(q.denNgay), moc: q.moc ?? null, catBot, soAnh: items.length, anhTienDo: items };
  }
}
