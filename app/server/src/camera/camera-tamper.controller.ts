// CAM-3 (docs/75): người quản trị camera (CAMERA_CAU_HINH toàn công ty) bấm "Đã chỉnh" sau khi lau, chỉnh lại camera bị che, lệch, mờ.
//  - POST /api/camera/camera/:id/da-chinh   { ghiChu? }   xóa trạng thái phụ "cần kiểm tra"; vết ở nhật ký thay đổi và nhật ký tín hiệu.
// Sự kiện che, lệch, mờ đến trễ (bắt đầu trước lúc bấm) không mở lại trạng thái.
import { BadRequestException, Body, Controller, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CHECKED_STATUS, NEEDS_CHECK_STATUS } from './camera-tamper-apply.js';
import { isTamperKind, TAMPER_KIND_LABELS } from './camera-tamper.js';

const CheckedInput = z.object({ ghiChu: z.string().trim().max(500).optional() }).strict();

@Controller()
export class CameraTamperController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('camera/camera/:id/da-chinh')
  async markChecked(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'CAMERA_CAU_HINH', null);
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy camera.');
    const input = parseInput(CheckedInput, body ?? {});
    const camera = await this.prisma.camera.findUnique({ where: { id } });
    if (!camera) throw new NotFoundException('Không tìm thấy camera.');
    if (!camera.needsCheckKind) throw new BadRequestException('Camera này không ở trạng thái cần kiểm tra.');
    const now = new Date();
    const label = isTamperKind(camera.needsCheckKind) ? TAMPER_KIND_LABELS[camera.needsCheckKind] : camera.needsCheckKind;
    await this.prisma.$transaction(async (tx) => {
      await tx.camera.update({ where: { id }, data: { needsCheckKind: null, needsCheckSince: null, needsCheckEventId: null } });
      await tx.cameraSignalLog.create({ data: { subjectType: 'CAMERA', subjectId: id, fromStatus: NEEDS_CHECK_STATUS, toStatus: CHECKED_STATUS, reminder: false, note: input.ghiChu ? `Đã chỉnh: ${input.ghiChu}` : `Đã chỉnh (${label})`, at: now } });
      await writeAudit(tx, {
        entityType: 'Camera',
        entityId: id,
        action: 'DA_CHINH_CAMERA',
        projectId: null,
        userId: me.userId,
        before: { canKiemTra: camera.needsCheckKind, tuLuc: camera.needsCheckSince },
        after: { canKiemTra: null, ghiChu: input.ghiChu ?? null },
      });
    });
    return { cameraId: id, daChinhLuc: now.toISOString() };
  }
}
