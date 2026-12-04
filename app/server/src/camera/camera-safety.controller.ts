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
import { CAMERA_SAFETY_EVENT_TYPES, cameraConfig } from './camera-config.js';
import { falseAlarmRateBp, SAFETY_KIND_LABELS } from './camera-safety.js';

const ListQuery = z.object({ duAnId: zUuid, trangThai: z.enum(['CHO_XAC_NHAN', 'XAC_NHAN', 'BAO_SAI']).optional() });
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
      where: { projectId: q.duAnId, source: 'CAMERA', ...(q.trangThai ? { status: q.trangThai } : {}) },
      orderBy: { observedAt: 'desc' },
      take: 500,
    });
    const eventIds = rows.map((r) => r.externalKey).filter((k): k is string => !!k && zUuid.safeParse(k).success);
    const events = eventIds.length ? await scoped.cameraEvent.findMany({ where: { id: { in: eventIds }, projectId: q.duAnId } }) : [];
    const eventOf = new Map(events.map((e) => [e.id, e]));
    const cameras = events.length ? await this.prisma.camera.findMany({ where: { id: { in: [...new Set(events.map((e) => e.cameraId))] } }, select: { id: true, code: true, name: true } }) : [];
    const cameraOf = new Map(cameras.map((c) => [c.id, c]));
    const zoneKeys = [...new Set(events.map((e) => e.zoneKey).filter((k): k is string => k !== null))];
    const zones = zoneKeys.length ? await this.prisma.cameraZone.findMany({ where: { zoneKey: { in: zoneKeys } }, select: { zoneKey: true, version: true, name: true, kind: true } }) : [];
    const zoneOf = new Map(zones.map((z) => [`${z.zoneKey}|${z.version}`, z]));
    const seesPhotos = can(me, 'CAMERA_ANH_XEM', q.duAnId);
    const out = [];
    for (const o of rows) {
      const e = o.externalKey ? eventOf.get(o.externalKey) : undefined;
      const photos = e ? await groupPhotos(this.prisma, e.id) : [];
      const zone = e?.zoneKey && e.zoneVersion != null ? zoneOf.get(`${e.zoneKey}|${e.zoneVersion}`) : undefined;
      const camera = e ? cameraOf.get(e.cameraId) : undefined;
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
        camera: camera ? { id: camera.id, ma: camera.code, ten: camera.name } : null,
        vung: zone ? { ten: zone.name, loai: zone.kind } : null,
        soLanPhatHien: e?.occurrenceCount ?? 1,
        soNguoi: e ? (Number((e.data as Record<string, unknown>).soNguoi ?? 0) || null) : null,
        moHinh: e?.modelName ? (e.modelVersion ? `${e.modelName} ${e.modelVersion}` : e.modelName) : null,
        coAnh: photos.length > 0,
        anh: seesPhotos ? photos.map((p) => ({ id: p.id, tenTep: p.fileName })) : [],
        xacNhanLuc: o.confirmedAt,
        ghiChu: o.note,
        laDeXuatCuaMay: o.status === 'CHO_XAC_NHAN',
      });
    }
    return {
      duAnId: q.duAnId,
      duocXemAnh: seesPhotos,
      duocXacNhan: can(me, 'SU_CO_XU_LY', q.duAnId),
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
    return {
      soNgay: config.baoSaiCao.soNgay,
      theoLoai: CAMERA_SAFETY_EVENT_TYPES.map((loai) => {
        const xacNhan = count(loai, 'XAC_NHAN');
        const baoSai = count(loai, 'BAO_SAI');
        return { loai, tenLoai: SAFETY_KIND_LABELS[loai], choXacNhan: count(loai, 'CHO_XAC_NHAN'), xacNhan, baoSai, tyLeBaoSaiBp: falseAlarmRateBp(xacNhan, baoSai) };
      }),
    };
  }
}
