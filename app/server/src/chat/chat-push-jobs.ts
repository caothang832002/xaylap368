// M29-5: gửi thông báo đẩy khoảng 5 giây một lần. Bài kiểm thử gọi deliverDuePushes trực tiếp.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { deliverDuePushes } from './chat-push-send.js';

@Injectable()
export class ChatPushJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatPushJobsService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void deliverDuePushes(this.prisma, new Date()).catch((error: unknown) => {
        const raw = error instanceof Error ? error.message : 'lỗi không rõ';
        const safe = raw.replace(/https?:\/\/\S+/g, '[địa chỉ]').slice(0, 200);
        this.logger.error(`Gửi thông báo đẩy lỗi: ${safe}`);
      });
    }, 5_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
