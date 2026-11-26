/** Chạy các migration trong thư mục drizzle/. Dùng: npm run db:migrate */
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'node:path';
import { Pool } from 'pg';

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error('Thiếu biến môi trường DATABASE_URL');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: join(__dirname, '..', '..', 'drizzle') });
  await pool.end();
  console.log('Đã chạy xong migration');
}

main().catch((err) => {
  console.error('Lỗi khi chạy migration:', err);
  process.exit(1);
});
