// M24-3 (docs/57 mục 4.3, 4.8; kiểm thử M24 số 6, phần máy chủ): ảnh tiến độ từ camera.
//  - GET  /api/camera/anh-tien-do          danh sách ảnh tiến độ của dự án trong một ngày (loc=GOI_Y: chỉ ảnh đúng lịch, dùng cho khối
//                                          "Ảnh camera hôm nay" ở màn hình nhật ký);
//  - POST /api/camera/anh-tien-do/chon-vao-nhat-ky   người lập nhật ký CHỌN ảnh đưa vào nhật ký (không tự gắn): tạo tệp đính kèm mới
//                                          gắn SiteDiary, cùng sha256 và storageKey, giữ nguồn CAMERA.
// Ảnh tiến độ là ảnh toàn cảnh: ai có DU_AN_XEM hoặc NHAT_KY_LAP của dự án xem được; tài khoản ngoài không xem (mặc định tắt).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { groupPhotos, isOnSchedule } from './camera-aggregate.js';
import { cameraConfig } from './camera-config.js';

const ListQuery = z.object({ duAnId: zUuid, ngay: zDate, cameraId: zUuid.optional(), loc: z.enum(['TAT_CA', 'GOI_Y']).default('TAT_CA') });
const PickInput = z.object({ nhatKyId: zUuid, anhId: zUuid });

function assertMayViewProgress(me: UserContext, projectId: string): void {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được ảnh camera.');
  if (!can(me, 'DU_AN_XEM', projectId) && !can(me, 'NHAT_KY_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem ảnh tiến độ của dự án này.');
}

@Controller()
export class CameraProgressController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('camera/anh-tien-do')
  async list(@CurrentUser() me: UserContext, @Query() query: unknown) {
    const q = parseInput(ListQuery, query ?? {});
    assertMayViewProgress(me, q.duAnId);
    const config = await cameraConfig(this.prisma);
    // q.ngay là nửa đêm UTC của ngày dương lịch; nửa đêm giờ Việt Nam của ngày đó sớm hơn 7 giờ.
    const from = new Date(q.ngay.getTime() - 7 * 3_600_000);
    const to = new Date(from.getTime() + 86_400_000);
    const scoped = this.prisma.forUser(me);
    const events = await scoped.cameraEvent.findMany({
      where: { projectId: q.duAnId, kind: 'ANH_TIEN_DO', status: { not: 'BO_QUA' }, photosExpired: false, startedAt: { gte: from, lt: to }, ...(q.cameraId ? { cameraId: q.cameraId } : {}) },
      orderBy: { startedAt: 'asc' },
      take: 500,
    });
    const cameraIds = [...new Set(events.map((e) => e.cameraId))];
    const cameras = cameraIds.length ? await this.prisma.camera.findMany({ where: { id: { in: cameraIds } }, include: { schedule: true } }) : [];
    const cameraOf = new Map(cameras.map((c) => [c.id, c]));
    const items = [];
    for (const event of events) {
      const camera = cameraOf.get(event.cameraId);
      const schedule = camera?.schedule ?? null;
      const theoLich = isOnSchedule(schedule, event.startedAt, config.lechLichChupPhut);
      const goiY = theoLich && (schedule?.suggestToDiary ?? false);
      if (q.loc === 'GOI_Y' && !goiY) continue;
      const photos = await groupPhotos(this.prisma, event.id);
      if (photos.length === 0) continue;
      items.push({
        suKienId: event.id,
        maCamera: camera?.code ?? null,
        tenCamera: camera?.name ?? null,
        luc: event.startedAt.toISOString(),
        theoLich,
        goiYVaoNhatKy: goiY,
        nhan: theoLich ? 'Ảnh tiến độ' : 'Ảnh camera',
        anh: photos.map((p) => ({ id: p.id, sha256: p.sha256, tenTep: p.fileName, loaiTep: p.mimeType, kichThuoc: p.size })),
      });
    }
    return { duAnId: q.duAnId, ngay: q.ngay.toISOString().slice(0, 10), loc: q.loc, anhTienDo: items };
  }

  /** Người lập chọn ảnh đưa vào nhật ký: không tự gắn, không đổi ảnh gốc. Gọi lại với cùng ảnh không tạo bản thứ hai. */
  @Post('camera/anh-tien-do/chon-vao-nhat-ky')
  async pick(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(PickInput, body);
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được ảnh camera.');
    const scoped = this.prisma.forUser(me);
    const diary = await scoped.siteDiary.findUnique({ where: { id: input.nhatKyId }, select: { id: true, projectId: true, status: true } });
    if (!diary) throw new NotFoundException('Không tìm thấy nhật ký.');
    if (!can(me, 'NHAT_KY_LAP', diary.projectId)) throw new ForbiddenException('Cần quyền lập nhật ký của dự án để đưa ảnh vào nhật ký.');
    if (diary.status !== 'NHAP') throw new ConflictException('Chỉ đưa ảnh vào được nhật ký còn ở trạng thái nháp.');
    const photo = await scoped.attachment.findUnique({ where: { id: input.anhId } });
    if (!photo || photo.entityType !== 'CameraEvent' || photo.captureSource !== 'CAMERA') throw new NotFoundException('Không tìm thấy ảnh camera.');
    const event = await scoped.cameraEvent.findUnique({ where: { id: photo.entityId } });
    if (!event || event.kind !== 'ANH_TIEN_DO') throw new BadRequestException('Chỉ chọn được ảnh tiến độ (ảnh toàn cảnh); ảnh cảnh báo hay ảnh có người không đưa vào nhật ký bằng đường này.');
    if (event.projectId !== diary.projectId) throw new BadRequestException('Ảnh thuộc dự án khác với nhật ký.');
    const already = await scoped.attachment.findFirst({ where: { entityType: 'SiteDiary', entityId: diary.id, sha256: photo.sha256, captureSource: 'CAMERA' } });
    if (already) return { id: already.id, daCo: true };
    return scoped.$transaction(async (tx) => {
      const created = await tx.attachment.create({
        data: {
          projectId: diary.projectId,
          entityType: 'SiteDiary',
          entityId: diary.id,
          fileName: photo.fileName,
          mimeType: photo.mimeType,
          size: photo.size,
          sha256: photo.sha256,
          storageKey: photo.storageKey, // cùng tệp: không sao chép byte; tiến trình thời hạn lưu giữ tệp khi còn bản ghi khác dùng chung
          capturedAt: event.startedAt,
          captureSource: 'CAMERA',
          uploadedById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: diary.id, action: 'DINH_KEM_TEP', projectId: diary.projectId, userId: me.userId, after: { tep: photo.fileName, sha256: photo.sha256, nguon: 'CAMERA', suKienCamera: event.id } });
      return { id: created.id, daCo: false };
    });
  }
}
