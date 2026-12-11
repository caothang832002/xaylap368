// M24-5 (docs/57 mục 4.5, 4.8, 6.1; kiểm thử M24 số 10, 12; PL-17 — CHUA-DOI-CHIEU): hàng chờ cảnh báo an toàn của camera cho thẻ
// "Cảnh báo an toàn" (màn hình ở việc M24-7b).
//  - GET /api/camera/canh-bao-an-toan?duAnId=&trangThai=  quan sát M23 nguồn CAMERA của dự án kèm camera, vùng, số lần phát hiện, độ tin cậy.
//    Cần CAMERA_XEM của dự án. Mã ảnh minh chứng CHỈ trả cho người có CAMERA_ANH_XEM (mở ảnh qua /tep/:id, mỗi lần mở ghi nhật ký truy
//    cập nhóm ANH_CAMERA ở attachments.controller.ts); người khác nhận `anh: []` và `coAnh` để biết có ảnh.
//  - Xác nhận / báo sai dùng đường của M23: POST /an-toan/quan-sat/:id/xac-nhan, /bao-sai (quyền SU_CO_XU_LY).
//  - GET /api/camera/canh-bao-an-toan/thong-ke?duAnId=  số chờ, xác nhận, báo sai, tỷ lệ báo sai theo loại trong `baoSaiCao.soNgay` ngày.
// Tài khoản ngoài không xem (mục 4.8).
import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { groupPhotos } from './camera-aggregate.js';
import { CAMERA_ALL_SAFETY_EVENT_TYPES, cameraConfig } from './camera-config.js';
import { falseAlarmRateBp, FIRE_DISCLAIMER, FIRE_SEVERITY_LABELS, fireDurationOf, fireSeverityOf, SAFETY_KIND_LABELS } from './camera-safety.js';

const ListQuery = z.object({
  duAnId: zUuid,
  trangThai: z.enum(['CHO_XAC_NHAN', 'XAC_NHAN', 'BAO_SAI']).optional(),
  loai: z.enum(CAMERA_ALL_SAFETY_EVENT_TYPES).optional(),
});
const StatsQuery = z.object({ duAnId: zUuid });
const DAY_MS = 86_400_000;

function assertView(me: UserContext, projectId: string): void {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được camera.');
  if (!can(me, 'CAMERA_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem camera của dự án này (cần quyền CAMERA_XEM).');
}

@Controller()
export class CameraSafetyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('camera/canh-bao-an-toan')
  async list(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(ListQuery, query ?? {});
    assertView(me, q.duAnId);
    const scoped = this.prisma.forUser(me);
    const rows = await scoped.safetyObservation.findMany({
      where: {
        projectId: q.duAnId,
        source: 'CAMERA',
        ...(q.trangThai ? { status: q.trangThai } : {}),
        ...(q.loai ? { kind: q.loai } : {}),
      },
      orderBy: { observedAt: 'desc' },
      take: 500,
    });
    // CAM-1 (docs/75): dòng khói lửa đứng đầu, rồi theo thời điểm mới trước.
    rows.sort((a, b) => Number(b.kind === 'KHOI_LUA') - Number(a.kind === 'KHOI_LUA') || b.observedAt.getTime() - a.observedAt.getTime());
    const eventIds = rows.map((r) => r.externalKey).filter((k): k is string => !!k && zUuid.safeParse(k).success);
    const events = eventIds.length ? await scoped.cameraEvent.findMany({ where: { id: { in: eventIds }, projectId: q.duAnId } }) : [];
    const eventOf = new Map(events.map((e) => [e.id, e]));
    const cameras = events.length ? await this.prisma.camera.findMany({ where: { id: { in: [...new Set(events.map((e) => e.cameraId))] } }, select: { id: true, code: true, name: true } }) : [];
    const cameraOf = new Map(cameras.map((c) => [c.id, c]));
    const zoneKeys = [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))];
    const zones = zoneKeys.length ? await this.prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } }, select: { zoneKey: true, version: true, name: true, kind: true } }) : [];
    const zoneOf = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z]));
    const confirmerIds = [...new Set(rows.map((r) => r.confirmedById).filter((id): id is string => !!id))];
    const confirmers = confirmerIds.length ? await this.prisma.user.findMany({ where: { id: { in: confirmerIds } }, select: { id: true, fullName: true } }) : [];
    const confirmerOf = new Map(confirmers.map((u) => [u.id, u.fullName]));
    const seesPhotos = can(me, 'CAMERA_ANH_XEM', q.duAnId);
    const out = [];
    for (const o of rows) {
      const e = o.externalKey ? eventOf.get(o.externalKey) : undefined;
      const photos = e ? await groupPhotos(this.prisma, e.id) : [];
      const zone = e?.zoneKey && e.zoneVersion != null ? zoneOf.get(`${e.zoneKey}|${e.zoneVersion}`) : undefined;
      const camera = e ? cameraOf.get(e.cameraId) : undefined;
      const mucDo = o.kind === 'KHOI_LUA' && e ? fireSeverityOf(e.data) : null;
      const soGiayDuyTri = o.kind === 'KHOI_LUA' && e ? fireDurationOf(e.data) : null;
      out.push({
        id: o.id,
        loai: o.kind,
        tenLoai: SAFETY_KIND_LABELS[o.kind as keyof typeof SAFETY_KIND_LABELS] ?? o.kind,
        thoiDiem: o.observedAt,
        trangThai: o.status,
        ketQua: o.outcome,
        tonTaiId: o.siteIssueId,
        suCoId: o.safetyEventId,
        doTinCayPhanVan: o.confidence,
        mucDo,
        tenMucDo: mucDo ? FIRE_SEVERITY_LABELS[mucDo] : null,
        soGiayDuyTri,
        camera: camera ? { id: camera.id, ma: camera.code, ten: camera.name } : null,
        vung: zone ? { ten: zone.name, loai: zone.kind } : null,
        soLanPhatHien: e?.occurrenceCount ?? 1,
        soNguoi: e ? (Number((e.data as Record<string, unknown>).soNguoi ?? 0) || null) : null,
        moHinh: e?.modelName ? (e.modelVersion ? `${e.modelName} ${e.modelVersion}` : e.modelName) : null,
        coAnh: photos.length > 0,
        anh: seesPhotos ? photos.map((p) => ({ id: p.id, tenTep: p.fileName })) : [],
        nguoiXacNhanId: o.confirmedById,
        nguoiXacNhan: o.confirmedById ? (confirmerOf.get(o.confirmedById) ?? null) : null,
        xacNhanLuc: o.confirmedAt,
        ghiChu: o.note,
        laDeXuatCuaMay: o.status === 'CHO_XAC_NHAN',
      });
    }
    return {
      duAnId: q.duAnId,
      duocXemAnh: seesPhotos,
      duocXacNhan: can(me, 'SU_CO_XU_LY', q.duAnId),
      ghiChuKhoiLua: FIRE_DISCLAIMER,
      ghiChu: [
        'Cảnh báo của máy chỉ là đề xuất: chưa xác nhận thì không vào chỉ số an toàn, không sinh tồn tại. Không nhận diện khuôn mặt, không gắn danh tính.',
        'Cảnh báo camera là đầu vào cho người phụ trách an toàn, không thay thế kiểm tra hiện trường (PL-08).',
      ],
      dong: out,
    };
  }

  @Get('camera/canh-bao-an-toan/thong-ke')
  async stats(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(StatsQuery, query ?? {});
    assertView(me, q.duAnId);
    const config = await cameraConfig(this.prisma);
    const since = new Date(Date.now() - config.baoSaiCao.soNgay * DAY_MS);
    const groups = await this.prisma.forUser(me).safetyObservation.groupBy({
      by: ['kind', 'status'],
      where: { projectId: q.duAnId, source: 'CAMERA', observedAt: { gte: since } },
      _count: { _all: true },
    });
    const count = (kind: string, status: string) => groups.find((g) => g.kind === kind && g.status === status)?._count._all ?? 0;
    // CAM-1 (docs/75): đếm báo nhầm khói, lửa theo từng camera để quản trị chỉnh độ nhạy trên máy phân tích.
    const fireObs = await this.prisma.forUser(me).safetyObservation.findMany({
      where: { projectId: q.duAnId, source: 'CAMERA', kind: 'KHOI_LUA', observedAt: { gte: since } },
      select: { externalKey: true, status: true, cameraRef: true },
      take: 10_000,
    });
    const fireEventIds = fireObs.map((o) => o.externalKey).filter((k): k is string => !!k && zUuid.safeParse(k).success);
    const fireEvents = fireEventIds.length ? await this.prisma.forUser(me).cameraEvent.findMany({ where: { id: { in: fireEventIds }, projectId: q.duAnId }, select: { id: true, cameraId: true } }) : [];
    const camIdByEvent = new Map(fireEvents.map((e) => [e.id, e.cameraId]));
    const fireCamIds = [...new Set(fireEvents.map((e) => e.cameraId))];
    const fireCams = fireCamIds.length ? await this.prisma.camera.findMany({ where: { id: { in: fireCamIds } }, select: { id: true, code: true, name: true } }) : [];
    const fireCamOf = new Map(fireCams.map((c) => [c.id, c]));
    const byCam = new Map<string, { cameraId: string | null; cameraMa: string; cameraTen: string; choXacNhan: number; xacNhan: number; baoSai: number }>();
    for (const o of fireObs) {
      const camId = o.externalKey ? (camIdByEvent.get(o.externalKey) ?? null) : null;
      const cam = camId ? fireCamOf.get(camId) : undefined;
      const key = camId ?? o.cameraRef ?? 'KHONG_RO';
      const cur = byCam.get(key) ?? { cameraId: camId, cameraMa: cam?.code ?? o.cameraRef ?? '—', cameraTen: cam?.name ?? 'Camera không rõ', choXacNhan: 0, xacNhan: 0, baoSai: 0 };
      if (o.status === 'CHO_XAC_NHAN') cur.choXacNhan += 1;
      else if (o.status === 'XAC_NHAN') cur.xacNhan += 1;
      else if (o.status === 'BAO_SAI') cur.baoSai += 1;
      byCam.set(key, cur);
    }
    const baoNhamTheoCamera = [...byCam.values()]
      .map((r) => ({ ...r, tyLeBaoSaiBp: falseAlarmRateBp(r.xacNhan, r.baoSai) }))
      .sort((a, b) => b.baoSai - a.baoSai || a.cameraMa.localeCompare(b.cameraMa));
    return {
      soNgay: config.baoSaiCao.soNgay,
      theoLoai: CAMERA_ALL_SAFETY_EVENT_TYPES.map((loai) => {
        const xacNhan = count(loai, 'XAC_NHAN');
        const baoSai = count(loai, 'BAO_SAI');
        return { loai, tenLoai: SAFETY_KIND_LABELS[loai], choXacNhan: count(loai, 'CHO_XAC_NHAN'), xacNhan, baoSai, tyLeBaoSaiBp: falseAlarmRateBp(xacNhan, baoSai) };
      }),
      baoNhamTheoCamera,
    };
  }
}
