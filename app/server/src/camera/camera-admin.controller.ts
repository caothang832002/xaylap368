// M24-8 (docs/57 mục 3.1, 4.5, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): API bổ sung cho màn hình Quản trị → Camera.
// - Pháp lý dự án: GET /camera/phap-ly (mọi dự án có camera hoặc đã có hồ sơ), PUT /camera/phap-ly/:projectId. Tệp hồ sơ đính kèm qua
//   POST /tep với doiTuong CameraLegalDpia / CameraLegalRegulation (đối tượng = mã dòng hồ sơ). Thiếu hồ sơ chỉ cảnh báo vàng, không chặn.
// - Ảnh mẫu để vẽ vùng: POST /camera/camera/:id/anh-mau-moi-nhat lấy ảnh tiến độ gần nhất của camera (ảnh toàn cảnh, không phải ảnh
//   minh chứng có người).
// - Độ chính xác: GET /camera/do-chinh-xac — camera × loại cảnh báo × mô hình; số xác nhận, báo sai từ quan sát M23 (M24-5).
// Mọi đường cần CAMERA_CAU_HINH toàn công ty (mặc định quản trị).
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import type { CameraProjectLegal } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accuracyRows, CAMERA_SAFETY_KINDS, legalWarnings, type LegalState } from './camera-admin.js';
import { cameraConfig } from './camera-config.js';
import { isHighFalseAlarm, observationStatusByEvent } from './camera-safety.js';

const LegalInput = z
  .object({
    ngayDanhGiaTacDong: zDate.nullable().optional(),
    ngayThongBao: zDate.nullable().optional(),
    quyChe: z.string().trim().max(300).nullable().optional(),
    daCoBienBao: z.boolean().optional(),
    ghiChu: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();

const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
const day = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const vnToday = (): string => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

const FALSE_POSITIVE_NOTE = 'Số xác nhận, báo sai lấy từ hàng chờ quan sát an toàn M23 (M24-5); tỷ lệ báo sai chỉ tính trên các cảnh báo đã được người phụ trách xử lý, cảnh báo còn chờ không tính.';

@Controller()
export class CameraAdminController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- Pháp lý dự án (PL-44, PL-70)

  @Get('camera/phap-ly')
  async listLegal(@CurrentUser() me: UserContext) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const [periods, records] = await Promise.all([
      this.prisma.cameraProjectPeriod.findMany({ select: { projectId: true, cameraId: true, fromDate: true, toDate: true } }),
      this.prisma.cameraProjectLegal.findMany(),
    ]);
    const projectIds = [...new Set([...periods.map((p) => p.projectId), ...records.map((r) => r.projectId)])];
    const projects = projectIds.length ? await this.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [];
    const files = await this.fileCounts(records.map((r) => r.id));
    const today = vnToday();
    return projects
      .map((p) => {
        const current = new Set(periods.filter((x) => x.projectId === p.id && day(x.fromDate)! <= today && (!x.toDate || day(x.toDate)! >= today)).map((x) => x.cameraId));
        return { duAn: { id: p.id, ma: p.code, ten: p.name }, soCameraDangDung: current.size, ...this.legalView(records.find((r) => r.projectId === p.id) ?? null, files) };
      })
      .sort((a, b) => b.soCameraDangDung - a.soCameraDangDung || a.duAn.ma.localeCompare(b.duAn.ma));
  }

  @Put('camera/phap-ly/:projectId')
  async putLegal(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    parseInput(zUuid, projectId);
    const input = parseInput(LegalInput, body);
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    const saved = await this.prisma.$transaction(async (tx) => {
      const before = await tx.cameraProjectLegal.findUnique({ where: { projectId } });
      const data = {
        ...(input.ngayDanhGiaTacDong !== undefined ? { dpiaDate: input.ngayDanhGiaTacDong } : {}),
        ...(input.ngayThongBao !== undefined ? { workerNoticeDate: input.ngayThongBao } : {}),
        ...(input.quyChe !== undefined ? { regulationRef: input.quyChe || null } : {}),
        ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
        ...(input.daCoBienBao !== undefined
          ? { signageConfirmed: input.daCoBienBao, signageConfirmedAt: input.daCoBienBao ? (before?.signageConfirmed ? before.signageConfirmedAt : new Date()) : null }
          : {}),
        updatedById: me.userId,
      };
      const row = await tx.cameraProjectLegal.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
      await writeAudit(tx, { entityType: 'CameraProjectLegal', entityId: row.id, action: before ? 'SUA' : 'TAO', projectId, userId: me.userId, before: before ?? undefined, after: row });
      return row;
    });
    return this.legalView(saved, await this.fileCounts([saved.id]));
  }

  // ---------------------------------------------------------------- Ảnh mẫu

  @Post('camera/camera/:id/anh-mau-moi-nhat')
  async useLatestSnapshot(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy camera.');
    const camera = await this.prisma.camera.findUnique({ where: { id } });
    if (!camera) throw new NotFoundException('Không tìm thấy camera.');
    // Chỉ ảnh tiến độ (ảnh toàn cảnh); ảnh minh chứng cảnh báo có người không dùng làm ảnh mẫu.
    const events = await this.prisma.cameraEvent.findMany({ where: { cameraId: id, kind: 'ANH_TIEN_DO' }, orderBy: { startedAt: 'desc' }, take: 50, select: { id: true } });
    const photo = events.length
      ? await this.prisma.attachment.findFirst({ where: { entityType: 'CameraEvent', entityId: { in: events.map((e) => e.id) }, mimeType: { startsWith: 'image/' } }, orderBy: { createdAt: 'desc' } })
      : null;
    if (!photo) throw new NotFoundException('Camera chưa có ảnh tiến độ nào để làm ảnh mẫu. Hãy chờ ảnh theo lịch chụp rồi thử lại.');
    await this.prisma.$transaction(async (tx) => {
      await tx.camera.update({ where: { id }, data: { sampleImageId: photo.id } });
      await writeAudit(tx, { entityType: 'Camera', entityId: id, action: 'DOI_ANH_MAU', projectId: null, userId: me.userId, before: { anhMauId: camera.sampleImageId }, after: { anhMauId: photo.id } });
    });
    return { cameraId: id, anhMauId: photo.id, chupLuc: photo.createdAt };
  }

  // ---------------------------------------------------------------- Độ chính xác

  @Get('camera/do-chinh-xac')
  async accuracy(@CurrentUser() me: UserContext, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    const from = tuNgay ? parseInput(zDay, tuNgay) : null;
    const to = denNgay ? parseInput(zDay, denNgay) : null;
    if (from && to && from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const startedAt = {
      ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}),
      ...(to ? { lt: new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000) } : {}),
    };
    const events = await this.prisma.cameraEvent.findMany({
      where: { kind: { in: [...CAMERA_SAFETY_KINDS] }, mergedIntoId: null, ...(from || to ? { startedAt } : {}) },
      select: { id: true, cameraId: true, kind: true, modelName: true, modelVersion: true, confidenceBp: true, status: true, occurrenceCount: true },
      take: 200_000,
    });
    const observed = await observationStatusByEvent(this.prisma, events.filter((e) => e.status === 'DA_CHUYEN_M23').map((e) => e.id));
    const config = await cameraConfig(this.prisma);
    const rows = accuracyRows(events.map((e) => ({ ...e, observationStatus: observed.get(e.id) ?? null })));
    const cameras = rows.length ? await this.prisma.camera.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.cameraId))] } }, select: { id: true, code: true, name: true } }) : [];
    const byId = new Map(cameras.map((c) => [c.id, c]));
    return {
      tuNgay: from,
      denNgay: to,
      dong: rows.map((r) => ({ ...r, baoSaiCao: isHighFalseAlarm(r.soXacNhan, r.soBaoSai, config.baoSaiCao), cameraMa: byId.get(r.cameraId)?.code ?? null, cameraTen: byId.get(r.cameraId)?.name ?? null })),
      nguongBaoSaiCao: config.baoSaiCao,
      ghiChu: [FALSE_POSITIVE_NOTE, 'Cảnh báo gộp (cùng camera, vùng, loại trong cửa sổ gộp) tính là một; sự kiện bị bỏ qua (ngoài thời kỳ, dưới độ tin cậy, trong vùng bỏ qua) không tính.'],
    };
  }

  // ---------------------------------------------------------------- Dùng chung

  private async fileCounts(ids: readonly string[]): Promise<Map<string, { dpia: number; regulation: number }>> {
    const map = new Map<string, { dpia: number; regulation: number }>();
    if (!ids.length) return map;
    const rows = await this.prisma.attachment.groupBy({ by: ['entityType', 'entityId'], where: { entityType: { in: ['CameraLegalDpia', 'CameraLegalRegulation'] }, entityId: { in: [...ids] } }, _count: { _all: true } });
    for (const r of rows) {
      const cur = map.get(r.entityId) ?? { dpia: 0, regulation: 0 };
      if (r.entityType === 'CameraLegalDpia') cur.dpia += r._count._all;
      else cur.regulation += r._count._all;
      map.set(r.entityId, cur);
    }
    return map;
  }

  private legalView(row: CameraProjectLegal | null, files: Map<string, { dpia: number; regulation: number }>) {
    const counts = row ? files.get(row.id) ?? { dpia: 0, regulation: 0 } : { dpia: 0, regulation: 0 };
    const state: LegalState | null = row
      ? { dpiaDate: day(row.dpiaDate), dpiaFiles: counts.dpia, workerNoticeDate: day(row.workerNoticeDate), regulationRef: row.regulationRef, regulationFiles: counts.regulation, signageConfirmed: row.signageConfirmed }
      : null;
    return {
      hoSoId: row?.id ?? null,
      ngayDanhGiaTacDong: day(row?.dpiaDate ?? null),
      soTepDanhGia: counts.dpia,
      ngayThongBao: day(row?.workerNoticeDate ?? null),
      quyChe: row?.regulationRef ?? null,
      soTepQuyChe: counts.regulation,
      daCoBienBao: row?.signageConfirmed ?? false,
      xacNhanBienBaoLuc: row?.signageConfirmedAt ?? null,
      ghiChu: row?.note ?? null,
      capNhatLuc: row?.updatedAt ?? null,
      canhBao: legalWarnings(state),
    };
  }
}
