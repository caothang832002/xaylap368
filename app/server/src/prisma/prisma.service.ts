import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Kết nối PostgreSQL qua Prisma 7 (bộ chuyển đổi `pg`).
 * Kết nối được mở khi có truy vấn đầu tiên, để máy chủ vẫn khởi động được
 * và báo lỗi rõ ở /api/suc-khoe khi cơ sở dữ liệu chưa sẵn sàng.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('Thiếu biến môi trường DATABASE_URL (xem tệp .env.example).');
    }
    super({ adapter: new PrismaPg({ connectionString }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
