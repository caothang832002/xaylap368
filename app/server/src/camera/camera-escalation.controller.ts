// CAM-2 (docs/75): nút "Đã nhận" của thông báo ngay camera và xem vết chuỗi báo vượt cấp.
//  - POST /api/camera/vuot-cap/:suKienId/da-nhan {ghiChu?}  chỉ người đã được gửi ở một bậc của chuỗi; dừng chuỗi, ghi người, giờ,
//    ghi chú; đánh dấu đã xem các thông báo camera của sự kiện đó của chính người bấm. Bấm lại (hoặc người khác bấm sau) trả người đã nhận.
//  - GET /api/camera/vuot-cap/:suKienId  vết: các bậc đã gửi (giờ, số người nhận), ai nhận lúc nào, lý do dừng. Người đã được gửi hoặc
//    người có CAMERA_XEM của dự án. Tài khoản ngoài không xem.
import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { escalationRecipients } from './camera-escalation.js';

const AckInput = z.object({ ghiChu: z.string().trim().max(500).nullish() });

@Controller('camera/vuot-cap')
export class CameraEscalationController {
  constructor(private readonly prisma: PrismaService) {}

  private async find(eventId: string) {
    const row = zUuid.safeParse(eventId).success ? await this.prisma.cameraEscalation.findUnique({ where: { eventId }, include: { steps: { orderBy: { level: 'asc' } } } }) : null;
    if (!row) throw new NotFoundException('Không tìm thấy chuỗi báo của cảnh báo camera này.');
    return row;
  }

  @Post(':eventId/da-nhan')
  async acknowledge(@CurrentUser() me: UserContext, @Param('eventId') eventId: string, @Body() body: unknown) {
    const input = parseInput(AckInput, body ?? {});
    const esc = await this.find(eventId);
    const recipients = await escalationRecipients(this.prisma, esc.id);
    if (me.external || !recipients.has(me.userId)) throw new ForbiddenException('Chỉ người đã nhận thông báo này mới bấm "Đã nhận" được.');
    const now = new Date();
    const changed = await this.prisma.cameraEscalation.updateMany({
      where: { id: esc.id, acknowledgedAt: null },
      data: { acknowledgedAt: now, acknowledgedById: me.userId, acknowledgedNote: input.ghiChu || null, ...(esc.closedAt ? {} : { closedAt: now, closedReason: 'DA_NHAN' }) },
    });
    await this.prisma.reminderNotification.updateMany({ where: { userId: me.userId, kind: 'CAMERA', entityId: esc.eventId, readAt: null }, data: { readAt: now } });
    return { ...(await this.view(esc.eventId)), moi: changed.count === 1 };
  }

  @Get(':eventId')
  async get(@CurrentUser() me: UserContext, @Param('eventId') eventId: string) {
    const esc = await this.find(eventId);
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được camera.');
    const recipients = await escalationRecipients(this.prisma, esc.id);
    if (!recipients.has(me.userId) && !can(me, 'CAMERA_XEM', esc.projectId)) throw new ForbiddenException('Bạn không có quyền xem cảnh báo camera của dự án này.');
    return this.view(esc.eventId);
  }

  private async view(eventId: string) {
    const esc = await this.find(eventId);
    const by = esc.acknowledgedById ? await this.prisma.user.findUnique({ where: { id: esc.acknowledgedById }, select: { fullName: true } }) : null;
    return {
      suKienId: esc.eventId,
      duAnId: esc.projectId,
      loai: esc.kind,
      mucDo: esc.severity,
      noiDung: esc.message,
      bacHienTai: esc.level,
      daNhan: esc.acknowledgedAt !== null,
      nguoiNhan: by?.fullName ?? null,
      nhanLuc: esc.acknowledgedAt,
      ghiChu: esc.acknowledgedNote,
      lyDoDung: esc.closedReason,
      dungLuc: esc.closedAt,
      cacBac: esc.steps.map((s) => ({ bac: s.level, guiLuc: s.sentAt, soNguoiNhan: s.recipientIds.length })),
    };
  }
}
