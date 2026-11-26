// Lệnh nạp dữ liệu giả lập M1 vào cơ sở dữ liệu đang cấu hình (DATABASE_URL):
//   npm run build -w app/server && npm run seed:gia-lap -w app/server
//   (Docker) docker compose exec server node dist/seed/cli.js
// Chạy ứng dụng trong tiến trình, nạp dữ liệu qua chính API (đủ kiểm tra nghiệp vụ, phân quyền).
// Chỉ dùng dữ liệu GIẢ trong data/gia-lap/. Không chạy trên cơ sở dữ liệu thật.
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { httpApiClient, loadFakeData } from './fake-data-loader.js';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = resolve(here, '../../../../data/gia-lap/m1-du-an-cau-duong.json');

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.CHO_PHEP_NAP_GIA_LAP !== 'co') {
    throw new Error('Không nạp dữ liệu giả lập khi NODE_ENV=production (đặt CHO_PHEP_NAP_GIA_LAP=co nếu là máy chạy thử).');
  }
  const file = process.env.SEED_FILE ?? DEFAULT_FILE;
  const password = process.env.SEED_PASSWORD ?? 'doi-mat-khau-gia-lap';
  const data = JSON.parse(readFileSync(file, 'utf8'));

  const app = configureApp(await NestFactory.create(AppModule, { logger: ['error', 'warn'] }));
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const prisma = app.get(PrismaService);
  try {
    if (await prisma.project.findUnique({ where: { code: data.duAn.ma } })) {
      console.log(`Dự án ${data.duAn.ma} đã có trong cơ sở dữ liệu; bỏ qua.`);
      return;
    }
    // Tài khoản nạp dữ liệu: quản trị giả lập, tạo thẳng trong CSDL nếu chưa có.
    const adminName = 'nap-du-lieu.gialap';
    const admin =
      (await prisma.user.findUnique({ where: { username: adminName } })) ??
      (await prisma.user.create({
        data: {
          username: adminName,
          fullName: 'Tài khoản nạp dữ liệu giả lập',
          passwordHash: await hashPassword(password),
          roles: { create: { role: 'QUAN_TRI', projectId: null } },
        },
      }));
    const api = httpApiClient(`http://127.0.0.1:${address.port}/api`);
    const adminToken = await api.login(admin.username, password);
    const result = await loadFakeData(api, adminToken, data, { today: new Date(), suffix: '', password });
    console.log('Đã nạp dữ liệu giả lập M1.');
    console.log(`Dự án: ${result.duAnId}`);
    console.log('Tài khoản (mật khẩu theo SEED_PASSWORD):');
    for (const [role, username] of Object.entries(result.taiKhoan)) console.log(`  ${role.padEnd(16)} ${username}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
