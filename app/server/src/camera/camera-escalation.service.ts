// CAM-2 (docs/75): hẹn giờ báo vượt cấp — mỗi phút gửi bậc kế tiếp cho thông báo ngay camera chưa ai bấm "Đã nhận" và chuyển các bậc
// mới qua kênh ngoài của lớp gửi nhắc M7-2. Tách khỏi CameraJobsService để camera-jobs.ts không nhập notifier.ts (tránh vòng nhập
// reminders ↔ camera làm hỏng tiêm phụ thuộc).
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { NOTIFIERS, type Notifier } from '../reminders/notifier.js';
import { cameraConfig } from './camera-config.js';
import { runCameraEscalations } from './camera-escalation.js';

@Injectable()
export class CameraEscalationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CameraEscalationService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFIERS) private readonly notifiers: Notifier[],
  ) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi runCameraEscalations trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run().catch((e) => this.logger.error(`Báo vượt cấp camera lỗi: ${String(e)}`)), 60_000);
    this.timer.unref();
  }

  async run(now = new Date()) {
    return runCameraEscalations(this.prisma, await cameraConfig(this.prisma), now, this.notifiers);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
