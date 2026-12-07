// Lệnh nhập công trình từ tệp JSON nằm ngoài kho (xem import-projects.ts). Máy chạy thử gọi qua deploy/windows/nhap-cong-trinh.ps1:
//   NHAP_CONG_TRINH_FILE=D:\...\nhap-cong-trinh.json SEED_PASSWORD=... node dist/seed/import-projects-cli.js
// Từ chối tệp nằm trong thư mục kho (số liệu thật không vào kho mã) và khi chạy ở máy thật (NODE_ENV=production mà không có
// CHO_PHEP_NAP_GIA_LAP=co, như lệnh nạp giả lập).
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { httpApiClient } from './fake-data-loader.js';
import { ImportFile, importProjects } from './import-projects.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

export function insideRepo(file: string, repoRoot = REPO_ROOT): boolean {
  const rel = relative(resolve(repoRoot), resolve(file));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

async function ensureUser(prisma: PrismaService, username: string, fullName: string, password: string, companyRole: 'QUAN_TRI' | null) {
  const found = await prisma.user.findUnique({ where: { username } });
  if (found) return found;
  return prisma.user.create({
    data: { username, fullName, passwordHash: await hashPassword(password), ...(companyRole ? { roles: { create: { role: companyRole, projectId: null } } } : {}) },
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.CHO_PHEP_NAP_GIA_LAP !== 'co') throw new Error('Chỉ dùng trên máy chạy thử (CHO_PHEP_NAP_GIA_LAP=co).');
  const file = process.env.NHAP_CONG_TRINH_FILE;
  if (!file) throw new Error('Thiếu NHAP_CONG_TRINH_FILE.');
  if (insideRepo(file)) throw new Error('Tệp số liệu nằm trong thư mục kho mã: không nhập (số liệu thật không được vào kho).');
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('Thiếu SEED_PASSWORD.');
  const data = ImportFile.parse(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));

  const app = configureApp(await NestFactory.create(AppModule, { logger: ['error', 'warn'] }));
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as { port: number }).port;
  const prisma = app.get(PrismaService);
  try {
    const admin = await ensureUser(prisma, 'nap-du-lieu.gialap', 'Tài khoản nạp dữ liệu giả lập', password, 'QUAN_TRI');
    const editor = await ensureUser(prisma, 'nhap-hop-dong.may', 'Tài khoản nhập hợp đồng (máy)', password, null);
    const approver = await ensureUser(prisma, 'duyet-hop-dong.may', 'Tài khoản duyệt hợp đồng nhập (máy)', password, null);
    const api = httpApiClient(`http://127.0.0.1:${port}/api`);
    const rows = await importProjects(
      api,
      {
        admin: await api.login(admin.username, password),
        contractEditor: { id: editor.id, token: await api.login(editor.username, password) },
        contractApprover: { id: approver.id, token: await api.login(approver.username, password) },
      },
      data,
    );
    for (const r of rows) console.log(`${r.ma}: ${r.ketQua}, hợp đồng ${r.hopDong}`);
    console.log(`Xong: ${rows.filter((r) => r.ketQua === 'DA_TAO').length} công trình mới, ${rows.filter((r) => r.ketQua === 'DA_CO').length} đã có.`);
  } finally {
    await app.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
