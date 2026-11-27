import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { externalRowCondition } from '../access/external-access.js';
import { projectScopeExtension, scopeSqlProjectIds, type ExtraRowCondition } from '../access/project-scope.js';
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
    const projects = visibleProjects(ctx);
    return this.$extends(projectScopeExtension(projects, ctx.external ? this.externalRows(ctx, scopeSqlProjectIds(projects) ?? []) : undefined));
  }

  /**
   * M8-2 (docs/46 mục M8): tài khoản ngoài bị thu hẹp thêm theo dòng (src/access/external-access.ts). Biên bản nghiệm thu
   * không có quan hệ sang hợp đồng nên tra mã các hợp đồng tài khoản này được thấy rồi lọc theo đó.
   */
  private externalRows(ctx: UserContext, projectIds: string[]): ExtraRowCondition {
    return async (model) => {
      const cond = externalRowCondition(ctx, model);
      if (model !== 'AcceptanceRecord') return cond;
      const contracts = await this.contract.findMany({ where: { AND: [{ projectId: { in: projectIds } }, externalRowCondition(ctx, 'Contract') ?? {}] }, select: { id: true } });
      return { ...cond, contractId: { in: contracts.map((c) => c.id) } };
    };
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

export type ScopedPrisma = ReturnType<PrismaService['forUser']>;
