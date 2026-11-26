// Cấu hình Prisma 7: chuỗi kết nối lấy từ biến môi trường DATABASE_URL.
import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` không cần kết nối, nên cho phép trống khi chỉ sinh mã.
    url: process.env.DATABASE_URL ?? '',
  },
});
