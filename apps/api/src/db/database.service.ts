import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

/** Kết nối cơ sở dữ liệu dùng chung. Mọi truy vấn nghiệp vụ đi qua đây (và lớp lọc phạm vi dự án từ việc 2). */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_MAX ?? 10),
  });

  readonly db: NodePgDatabase<typeof schema> = drizzle(this.pool, { schema });

  async ping(): Promise<boolean> {
    if (!process.env.DATABASE_URL) return false;
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
