import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface HealthStatus {
  trangThai: 'ok';
  coSoDuLieu: 'ok';
  thoiDiem: string;
}

/** Kiểm tra máy chủ và cơ sở dữ liệu còn hoạt động (dùng cho Docker Compose và giám sát). */
@Public()
@Controller('suc-khoe')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<HealthStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Không kết nối được cơ sở dữ liệu.');
    }
    return { trangThai: 'ok', coSoDuLieu: 'ok', thoiDiem: new Date().toISOString() };
  }
}
