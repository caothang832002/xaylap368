// M24-1 (docs/57 mục 3.1, 5): API quản trị camera — máy phân tích (khóa API băm, bí mật hiện một lần, đổi khóa,
// tạm tắt, thu hồi), camera, thời kỳ dự án (không chồng), vùng có phiên bản, lịch chụp, cấu hình `camera`.
// Không có đường nhận sự kiện (việc M24-2). Máy phân tích không phải người dùng. Không lưu địa chỉ luồng, IP, mật khẩu đầu ghi.
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { Camera, CameraAnalyzer, CameraProjectPeriod, CameraSnapshotSchedule, CameraZone } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CAMERA_PURPOSES, CAMERA_SETTING_KEY, CAMERA_VEHICLE_TYPES, CameraConfigInput, DEFAULT_CAMERA_CONFIG, DEFAULT_SNAPSHOT_TIMES, cameraConfig } from './camera-config.js';
import { generateCameraKey } from './camera-keys.js';
import { needsCheckView } from './camera-tamper.js';

const zCode = z
  .string()
  .trim()
  .min(1, 'Mã không được để trống.')
  .max(40, 'Mã tối đa 40 ký tự.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Mã chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.');
const zText = (max: number) => z.string().trim().min(1).max(max);
const zClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải có dạng HH:MM.');
const zPoint = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

const AnalyzerCreateInput = z.object({
  ma: zCode,
  ten: zText(200),
  noiDat: zText(200).optional(),
  ghiChu: z.string().trim().max(1000).optional(),
  khaNang: z
    .object({
      duongLayDuLieu: z.array(z.enum(['ISAPI', 'ANH_CHUP', 'TU_PHAN_TICH'])).max(3).optional(),
      loaiSuKien: z.array(zText(60)).max(30).optional(),
      moHinh: z.array(z.object({ ten: zText(100), phienBan: zText(50), giayPhep: zText(100) }).strict()).max(20).optional(),
    })
    .strict()
    .optional(),
});
const AnalyzerPatchInput = z.object({ ten: zText(200).optional(), noiDat: zText(200).optional(), ghiChu: z.string().trim().max(1000).nullable().optional() }).strict();
const AnalyzerStatusInput = z.object({ trangThai: z.enum(['HOAT_DONG', 'TAM_TAT', 'THU_HOI']) });

const CameraCreateInput = z.object({
  ma: zCode,
  ten: zText(200),
  mayPhanTichId: zUuid,
  soKenh: z.number().int().min(0).max(4096),
  viTri: z.string().trim().max(500).optional(),
  mucDich: z.array(z.enum(CAMERA_PURPOSES)).min(1, 'Cần ít nhất một mục đích.').refine((a) => new Set(a).size === a.length, 'Mục đích không được trùng nhau.'),
  phuToanBoKhuLamViec: z.boolean().optional(),
});
const CameraPatchInput = z
  .object({
    ten: zText(200).optional(),
    mayPhanTichId: zUuid.optional(),
    soKenh: z.number().int().min(0).max(4096).optional(),
    viTri: z.string().trim().max(500).nullable().optional(),
    mucDich: z.array(z.enum(CAMERA_PURPOSES)).min(1).refine((a) => new Set(a).size === a.length, 'Mục đích không được trùng nhau.').optional(),
    phuToanBoKhuLamViec: z.boolean().optional(),
    anhMauId: zUuid.nullable().optional(),
    trangThai: z.enum(['HOAT_DONG', 'TAM_TAT']).optional(),
  })
  .strict();

const PeriodCreateInput = z.object({ duAnId: zUuid, tuNgay: zDate, denNgay: zDate.optional() });
const PeriodCloseInput = z.object({ denNgay: zDate });

const GeometryInput = z.object({ diem: z.array(zPoint).min(2).max(100), chieuVao: z.enum(['TRAI', 'PHAI']).optional() }).strict();
const ZoneInput = z
  .object({
    ten: zText(200),
    loai: z.enum(['VUNG_CAM', 'VUNG_LAM_VIEC', 'VUNG_MAY', 'VACH_CONG', 'VUNG_BO_QUA']),
    hinhHoc: GeometryInput,
    mayId: zUuid.optional(),
    loaiMay: zText(100).optional(),
    loaiXe: z.array(z.enum(CAMERA_VEHICLE_TYPES)).max(5).optional(),
    khungGio: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, 'Khung giờ phải có dạng HH:MM-HH:MM.')).max(12).optional(),
  })
  .superRefine((v, ctx) => {
    const n = v.hinhHoc.diem.length;
    if (v.loai === 'VACH_CONG') {
      if (n !== 2) ctx.addIssue({ code: 'custom', message: 'Vạch cổng là đoạn thẳng gồm đúng 2 điểm.', path: ['hinhHoc', 'diem'] });
      if (!v.hinhHoc.chieuVao) ctx.addIssue({ code: 'custom', message: 'Vạch cổng cần chiều "vào".', path: ['hinhHoc', 'chieuVao'] });
    } else if (n < 3) {
      ctx.addIssue({ code: 'custom', message: 'Vùng là đa giác, cần ít nhất 3 điểm.', path: ['hinhHoc', 'diem'] });
    }
    if (v.loai !== 'VUNG_MAY' && (v.mayId || v.loaiMay)) {
      ctx.addIssue({ code: 'custom', message: 'Chỉ vùng máy mới gắn máy hoặc loại máy.', path: ['mayId'] });
    }
    if (v.loai !== 'VACH_CONG' && v.loaiXe?.length) {
      ctx.addIssue({ code: 'custom', message: 'Chỉ vạch cổng mới chọn loại xe đếm.', path: ['loaiXe'] });
    }
  });

const ScheduleInput = z.object({
  gio: z.array(zClock).min(1, 'Cần ít nhất một giờ chụp.').max(24).refine((a) => new Set(a).size === a.length, 'Giờ chụp không được trùng nhau.'),
  thu: z.array(z.number().int().min(1).max(7)).max(7).refine((a) => new Set(a).size === a.length, 'Thứ không được trùng nhau.').optional(),
  goiYNhatKy: z.boolean().optional(),
});

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

function dateOnly(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function vnToday(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Dạng trả về của máy phân tích: KHÔNG có mã băm khóa. */
export function analyzerView(a: CameraAnalyzer) {
  return {
    id: a.id,
    ma: a.code,
    ten: a.name,
    noiDat: a.location,
    trangThai: a.status,
    khoaBatDau: a.keyPrefix,
    doiKhoaLuc: a.keyRotatedAt,
    nhipGanNhat: a.lastHeartbeatAt,
    phienBanGoi: a.packageVersion,
    khaNang: a.capabilities,
    ghiChu: a.note,
    taoLuc: a.createdAt,
  };
}

function cameraView(c: Camera, periods: CameraProjectPeriod[] = []) {
  const today = vnToday();
  const current = periods.find((p) => dateOnly(p.fromDate)! <= today && (!p.toDate || dateOnly(p.toDate)! >= today)) ?? null;
  return {
    id: c.id,
    ma: c.code,
    ten: c.name,
    mayPhanTichId: c.analyzerId,
    soKenh: c.channelNo,
    viTri: c.positionNote,
    mucDich: c.purposes,
    anhMauId: c.sampleImageId,
    phuToanBoKhuLamViec: c.coversWholeSite,
    trangThai: c.status,
    coTinHieuGanNhat: c.lastSignalAt,
    duAnHienTaiId: current?.projectId ?? null,
    canKiemTra: needsCheckView(c), // CAM-3
  };
}

function periodView(p: CameraProjectPeriod) {
  return { id: p.id, cameraId: p.cameraId, duAnId: p.projectId, tuNgay: dateOnly(p.fromDate), denNgay: dateOnly(p.toDate) };
}

function zoneView(z: CameraZone) {
  return {
    id: z.id,
    vungKhoa: z.zoneKey,
    phienBan: z.version,
    cameraId: z.cameraId,
    ten: z.name,
    loai: z.kind,
    hinhHoc: z.geometry,
    mayId: z.machineId,
    loaiMay: z.machineType,
    loaiXe: z.vehicleTypes,
    khungGio: z.activeWindows,
    trangThai: z.status,
  };
}

function scheduleView(cameraId: string, s: CameraSnapshotSchedule | null) {
  return {
    cameraId,
    gio: s?.times ?? [...DEFAULT_SNAPSHOT_TIMES],
    thu: s?.weekdays ?? [],
    goiYNhatKy: s?.suggestToDiary ?? true,
    macDinh: !s,
  };
}

@Controller()
export class CameraController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Cấu hình `camera`

  @Get('camera/cau-hinh')
  async getConfig(@CurrentUser() me: UserContext) {
    if (!canAnywhere(me, 'CAMERA_XEM') && !can(me, 'CAMERA_CAU_HINH', null)) {
      throw new ForbiddenException('Bạn không có quyền xem cấu hình camera (cần quyền CAMERA_XEM).');
    }
    return { ...(await cameraConfig(this.prisma)), macDinh: DEFAULT_CAMERA_CONFIG };
  }

  @Put('camera/cau-hinh')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const before = await cameraConfig(this.prisma);
    const value = parseInput(CameraConfigInput, body);
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: CAMERA_SETTING_KEY }, create: { key: CAMERA_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: CAMERA_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- Máy phân tích

  @Get('camera/may-phan-tich')
  async listAnalyzers(@CurrentUser() me: UserContext) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const rows = await this.prisma.cameraAnalyzer.findMany({ orderBy: { code: 'asc' }, take: 500 });
    return rows.map(analyzerView);
  }

  @Post('camera/may-phan-tich')
  async createAnalyzer(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(AnalyzerCreateInput, body);
    const key = generateCameraKey();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.cameraAnalyzer.create({
          data: {
            code: input.ma,
            name: input.ten,
            location: input.noiDat ?? 'Trụ sở',
            note: input.ghiChu ?? null,
            capabilities: input.khaNang ?? undefined,
            keyHash: key.keyHash,
            keyPrefix: key.keyPrefix,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'CameraAnalyzer', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: analyzerView(created) });
        // Bí mật chỉ có ở phản hồi này; không lưu, không ghi nhật ký.
        return { ...analyzerView(created), biMat: key.secret, luuY: 'Bí mật chỉ hiện một lần. Đóng hộp thoại này sẽ không xem lại được.' };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã máy phân tích "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Patch('camera/may-phan-tich/:id')
  async patchAnalyzer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(AnalyzerPatchInput, body);
    const current = await this.requireAnalyzer(id);
    if (current.status === 'THU_HOI') throw new ConflictException('Máy phân tích đã thu hồi, không sửa được.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraAnalyzer.update({
        where: { id },
        data: { ...(input.ten !== undefined ? { name: input.ten } : {}), ...(input.noiDat !== undefined ? { location: input.noiDat } : {}), ...(input.ghiChu !== undefined ? { note: input.ghiChu } : {}) },
      });
      await writeAudit(tx, { entityType: 'CameraAnalyzer', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: analyzerView(current), after: analyzerView(updated) });
      return analyzerView(updated);
    });
  }

  @Post('camera/may-phan-tich/:id/doi-khoa')
  async rotateKey(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const current = await this.requireAnalyzer(id);
    if (current.status === 'THU_HOI') throw new ConflictException('Máy phân tích đã thu hồi, không đổi khóa được.');
    const key = generateCameraKey();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraAnalyzer.update({ where: { id }, data: { keyHash: key.keyHash, keyPrefix: key.keyPrefix, keyRotatedAt: new Date() } });
      await writeAudit(tx, { entityType: 'CameraAnalyzer', entityId: id, action: 'DOI_KHOA', projectId: null, userId: me.userId, before: analyzerView(current), after: analyzerView(updated) });
      return { ...analyzerView(updated), biMat: key.secret, luuY: 'Bí mật chỉ hiện một lần. Khóa cũ không còn dùng được.' };
    });
  }

  @Post('camera/may-phan-tich/:id/trang-thai')
  async setAnalyzerStatus(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(AnalyzerStatusInput, body);
    const current = await this.requireAnalyzer(id);
    if (current.status === 'THU_HOI') throw new ConflictException('Máy phân tích đã thu hồi, không đổi trạng thái được.');
    if (current.status === input.trangThai) return analyzerView(current);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraAnalyzer.update({ where: { id }, data: { status: input.trangThai } });
      await writeAudit(tx, { entityType: 'CameraAnalyzer', entityId: id, action: input.trangThai === 'THU_HOI' ? 'THU_HOI' : 'DOI_TRANG_THAI', projectId: null, userId: me.userId, before: analyzerView(current), after: analyzerView(updated) });
      return analyzerView(updated);
    });
  }

  // ---------------------------------------------------------------- Camera

  @Get('camera/camera')
  async listCameras(@CurrentUser() me: UserContext, @Query('duAnId') projectId?: string, @Query('mayPhanTichId') analyzerId?: string) {
    const all = can(me, 'CAMERA_CAU_HINH', null);
    const scope = projectsWith(me, 'CAMERA_XEM');
    if (!all && scope !== 'ALL' && scope.size === 0) throw new ForbiddenException('Bạn không có quyền xem camera (cần quyền CAMERA_XEM).');
    if (projectId) parseInput(zUuid, projectId);
    if (analyzerId) parseInput(zUuid, analyzerId);
    const cameras = await this.prisma.camera.findMany({
      where: {
        ...(analyzerId ? { analyzerId } : {}),
        ...(projectId ? { periods: { some: { projectId } } } : {}),
      },
      include: { periods: true },
      orderBy: { code: 'asc' },
      take: 2000,
    });
    return cameras
      .filter((c) => all || c.periods.some((p) => inProjectSet(scope, p.projectId)))
      .map((c) => ({
        ...cameraView(c, c.periods),
        // Người chỉ có CAMERA_XEM chỉ thấy thời kỳ của dự án mình được xem.
        thoiKy: c.periods.filter((p) => all || inProjectSet(scope, p.projectId)).map(periodView),
      }));
  }

  @Post('camera/camera')
  async createCamera(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(CameraCreateInput, body);
    const analyzer = await this.requireAnalyzer(input.mayPhanTichId);
    if (analyzer.status === 'THU_HOI') throw new ConflictException('Máy phân tích đã thu hồi, không gắn camera mới được.');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.camera.create({
          data: {
            code: input.ma,
            name: input.ten,
            analyzerId: input.mayPhanTichId,
            channelNo: input.soKenh,
            positionNote: input.viTri ?? null,
            purposes: input.mucDich,
            coversWholeSite: input.phuToanBoKhuLamViec ?? false,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, { entityType: 'Camera', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: cameraView(created) });
        return cameraView(created);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Mã camera "${input.ma}" đã tồn tại.`);
      throw error;
    }
  }

  @Get('camera/camera/:id')
  async getCamera(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const camera = await this.requireVisibleCamera(me, id);
    const all = can(me, 'CAMERA_CAU_HINH', null);
    const scope = projectsWith(me, 'CAMERA_XEM');
    const periods = await this.prisma.cameraProjectPeriod.findMany({ where: { cameraId: id }, orderBy: { fromDate: 'asc' } });
    const visible = periods.filter((p) => all || inProjectSet(scope, p.projectId));
    return { ...cameraView(camera, visible), thoiKy: visible.map(periodView) };
  }

  @Patch('camera/camera/:id')
  async patchCamera(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(CameraPatchInput, body);
    const current = await this.prisma.camera.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Không tìm thấy camera.');
    if (input.mayPhanTichId) {
      const analyzer = await this.requireAnalyzer(input.mayPhanTichId);
      if (analyzer.status === 'THU_HOI') throw new ConflictException('Máy phân tích đã thu hồi, không chuyển camera sang được.');
    }
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.camera.update({
        where: { id },
        data: {
          ...(input.ten !== undefined ? { name: input.ten } : {}),
          ...(input.mayPhanTichId !== undefined ? { analyzerId: input.mayPhanTichId } : {}),
          ...(input.soKenh !== undefined ? { channelNo: input.soKenh } : {}),
          ...(input.viTri !== undefined ? { positionNote: input.viTri } : {}),
          ...(input.mucDich !== undefined ? { purposes: input.mucDich } : {}),
          ...(input.phuToanBoKhuLamViec !== undefined ? { coversWholeSite: input.phuToanBoKhuLamViec } : {}),
          ...(input.anhMauId !== undefined ? { sampleImageId: input.anhMauId } : {}),
          ...(input.trangThai !== undefined ? { status: input.trangThai } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'Camera', entityId: id, action: 'SUA', projectId: null, userId: me.userId, before: cameraView(current), after: cameraView(updated) });
      return cameraView(updated);
    });
  }

  // ---------------------------------------------------------------- Thời kỳ camera thuộc dự án

  @Post('camera/camera/:id/thoi-ky')
  async createPeriod(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(PeriodCreateInput, body);
    if (input.denNgay && input.denNgay < input.tuNgay) throw new BadRequestException('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.');
    const project = await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return this.prisma.$transaction(async (tx) => {
      // Khóa dòng camera để hai yêu cầu cùng lúc không tạo hai thời kỳ chồng nhau.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Camera" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Không tìm thấy camera.');
      const existing = await tx.cameraProjectPeriod.findMany({ where: { cameraId: id } });
      const clash = existing.find((p) => p.fromDate <= (input.denNgay ?? new Date('9999-12-31T00:00:00.000Z')) && (!p.toDate || p.toDate >= input.tuNgay));
      if (clash) {
        throw new ConflictException(
          `Thời kỳ chồng với thời kỳ có sẵn (${dateOnly(clash.fromDate)} – ${dateOnly(clash.toDate) ?? 'đang dùng'}). Hãy đóng thời kỳ cũ trước khi mở thời kỳ mới.`,
        );
      }
      const created = await tx.cameraProjectPeriod.create({ data: { cameraId: id, projectId: input.duAnId, fromDate: input.tuNgay, toDate: input.denNgay ?? null, createdById: me.userId } });
      await writeAudit(tx, { entityType: 'CameraProjectPeriod', entityId: created.id, action: 'TAO', projectId: input.duAnId, userId: me.userId, after: periodView(created) });
      return periodView(created);
    });
  }

  @Post('camera/thoi-ky/:periodId/dong')
  async closePeriod(@CurrentUser() me: UserContext, @Param('periodId') periodId: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(PeriodCloseInput, body);
    const current = await this.prisma.cameraProjectPeriod.findUnique({ where: { id: periodId } });
    if (!current) throw new NotFoundException('Không tìm thấy thời kỳ.');
    if (current.toDate) throw new ConflictException('Thời kỳ này đã đóng.');
    if (input.denNgay < current.fromDate) throw new BadRequestException('Ngày đóng không được trước ngày bắt đầu.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraProjectPeriod.update({ where: { id: periodId }, data: { toDate: input.denNgay } });
      await writeAudit(tx, { entityType: 'CameraProjectPeriod', entityId: periodId, action: 'DONG', projectId: current.projectId, userId: me.userId, before: periodView(current), after: periodView(updated) });
      return periodView(updated);
    });
  }

  // ---------------------------------------------------------------- Vùng có phiên bản

  @Get('camera/camera/:id/vung')
  async listZones(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tatCa') all?: string) {
    await this.requireVisibleCamera(me, id);
    const rows = await this.prisma.cameraZone.findMany({
      where: { cameraId: id, ...(all === '1' ? {} : { status: 'HIEN_HANH' }) },
      orderBy: [{ name: 'asc' }, { version: 'desc' }],
      take: 2000,
    });
    return rows.map(zoneView);
  }

  @Post('camera/camera/:id/vung')
  async createZone(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(ZoneInput, body);
    const camera = await this.prisma.camera.findUnique({ where: { id }, select: { id: true } });
    if (!camera) throw new NotFoundException('Không tìm thấy camera.');
    await this.assertMachine(input.mayId);
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.cameraZone.create({ data: this.zoneData(input, id, randomUUID(), 1, me.userId) });
      await writeAudit(tx, { entityType: 'CameraZone', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: zoneView(created) });
      return zoneView(created);
    });
  }

  /** Sửa vùng = phiên bản mới; sự kiện về sau ghi phiên bản mới, sự kiện cũ giữ phiên bản cũ. */
  @Put('camera/vung/:zoneId')
  async reviseZone(@CurrentUser() me: UserContext, @Param('zoneId') zoneId: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(ZoneInput, body);
    await this.assertMachine(input.mayId);
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CameraZone" WHERE "id" = ${zoneId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Không tìm thấy vùng.');
      const current = await tx.cameraZone.findUniqueOrThrow({ where: { id: zoneId } });
      if (current.status !== 'HIEN_HANH') throw new ConflictException('Chỉ sửa được phiên bản hiện hành của vùng. Vùng đã thay hoặc đã ngừng không sửa nữa.');
      await tx.cameraZone.update({ where: { id: zoneId }, data: { status: 'DA_THAY' } });
      const created = await tx.cameraZone.create({ data: this.zoneData(input, current.cameraId, current.zoneKey, current.version + 1, me.userId) });
      await writeAudit(tx, { entityType: 'CameraZone', entityId: created.id, action: 'SUA', projectId: null, userId: me.userId, before: zoneView(current), after: zoneView(created) });
      return zoneView(created);
    });
  }

  @Post('camera/vung/:zoneId/ngung')
  async stopZone(@CurrentUser() me: UserContext, @Param('zoneId') zoneId: string) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const current = await this.prisma.cameraZone.findUnique({ where: { id: zoneId } });
    if (!current) throw new NotFoundException('Không tìm thấy vùng.');
    if (current.status !== 'HIEN_HANH') throw new ConflictException('Vùng này không còn là phiên bản hiện hành.');
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cameraZone.update({ where: { id: zoneId }, data: { status: 'NGUNG' } });
      await writeAudit(tx, { entityType: 'CameraZone', entityId: zoneId, action: 'NGUNG', projectId: null, userId: me.userId, before: zoneView(current), after: zoneView(updated) });
      return zoneView(updated);
    });
  }

  // ---------------------------------------------------------------- Lịch chụp

  @Get('camera/camera/:id/lich-chup')
  async getSchedule(@CurrentUser() me: UserContext, @Param('id') id: string) {
    await this.requireVisibleCamera(me, id);
    return scheduleView(id, await this.prisma.cameraSnapshotSchedule.findUnique({ where: { cameraId: id } }));
  }

  @Put('camera/camera/:id/lich-chup')
  async putSchedule(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const input = parseInput(ScheduleInput, body);
    const camera = await this.prisma.camera.findUnique({ where: { id }, select: { id: true } });
    if (!camera) throw new NotFoundException('Không tìm thấy camera.');
    const times = [...input.gio].sort();
    const weekdays = [...(input.thu ?? [])].sort();
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.cameraSnapshotSchedule.findUnique({ where: { cameraId: id } });
      const saved = await tx.cameraSnapshotSchedule.upsert({
        where: { cameraId: id },
        create: { cameraId: id, times, weekdays, suggestToDiary: input.goiYNhatKy ?? true, updatedById: me.userId },
        update: { times, weekdays, suggestToDiary: input.goiYNhatKy ?? true, updatedById: me.userId },
      });
      await writeAudit(tx, { entityType: 'CameraSnapshotSchedule', entityId: saved.id, action: before ? 'SUA' : 'TAO', projectId: null, userId: me.userId, before: before ? scheduleView(id, before) : undefined, after: scheduleView(id, saved) });
      return scheduleView(id, saved);
    });
  }

  // ---------------------------------------------------------------- Dùng chung

  private async requireAnalyzer(id: string): Promise<CameraAnalyzer> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy máy phân tích.');
    const row = await this.prisma.cameraAnalyzer.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy máy phân tích.');
    return row;
  }

  /** Camera là danh mục toàn công ty; người chỉ có CAMERA_XEM thấy camera đã từng thuộc dự án mình được xem. */
  private async requireVisibleCamera(me: UserContext, id: string): Promise<Camera> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy camera.');
    const camera = await this.prisma.camera.findUnique({ where: { id }, include: { periods: { select: { projectId: true } } } });
    if (!camera) throw new NotFoundException('Không tìm thấy camera.');
    if (can(me, 'CAMERA_CAU_HINH', null)) return camera;
    const scope = projectsWith(me, 'CAMERA_XEM');
    if (!camera.periods.some((p) => inProjectSet(scope, p.projectId))) {
      // Không phân biệt "không có" với "không được xem" để khỏi lộ camera của dự án khác.
      throw new NotFoundException('Không tìm thấy camera.');
    }
    return camera;
  }

  private async assertMachine(machineId: string | undefined): Promise<void> {
    if (!machineId) return;
    const machine = await this.prisma.machine.findUnique({ where: { id: machineId }, select: { id: true } });
    if (!machine) throw new NotFoundException('Không tìm thấy máy thi công đã chọn cho vùng.');
  }

  private zoneData(input: z.infer<typeof ZoneInput>, cameraId: string, zoneKey: string, version: number, userId: string) {
    return {
      zoneKey,
      version,
      cameraId,
      name: input.ten,
      kind: input.loai,
      geometry: input.hinhHoc,
      machineId: input.mayId ?? null,
      machineType: input.loaiMay ?? null,
      // Vạch cổng mặc định chỉ đếm xe tải – xe ben và xe bồn bê tông (docs/57 mục 3.1).
      vehicleTypes: input.loai === 'VACH_CONG' ? (input.loaiXe?.length ? input.loaiXe : ['XE_TAI_BEN', 'XE_BON_BE_TONG']) : [],
      activeWindows: input.khungGio ?? [],
      createdById: userId,
    };
  }
}
