import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { projectScopeExtension } from '../access/project-scope.js';
import { visibleProjects, type UserContext } from '../access/user-context.js';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * Kết nối PostgreSQL qua Prisma 7 (bộ chuyển đổi `pg`).
 *
 * Quy ước truy cập (docs/40 mục 5):
 * - Truy vấn thay cho một người dùng: LUÔN dùng `forUser(ctx)`, đã gắn lớp lọc phạm vi dự án dùng chung.
 * - Dùng thẳng `this` (không lọc) chỉ cho việc của hệ thống: đăng nhập, quản trị người dùng, kiểm tra
 *   ràng buộc cần nhìn toàn bộ dữ liệu (ví dụ tổng khối lượng giao thầu), và chỉ trả ra kết quả tổng hợp.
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

  /** Client đã gắn lớp lọc phạm vi theo các dự án người dùng được xem. */
  forUser(ctx: UserContext) {
    return this.$extends(projectScopeExtension(visibleProjects(ctx)));
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

export type ScopedPrisma = ReturnType<PrismaService['forUser']>;
