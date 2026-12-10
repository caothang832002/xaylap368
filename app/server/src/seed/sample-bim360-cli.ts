// Nạp tệp mẫu BIM và ảnh 360 (giả lập, data/gia-lap/mau-bim-360) vào dự án giả lập GL-CAU-01 trên máy chạy thử, để xem thử
// chức năng TN-8 (mô hình IFC) và TN-15 (ảnh 360 trên bản vẽ). Chủ dự án yêu cầu 10/12/2026. Chạy lại không tạo trùng.
// Máy chạy thử gọi qua deploy/windows/nap-mau-bim-360.ps1:
//   SEED_PASSWORD=... node dist/seed/sample-bim360-cli.js
// Từ chối chạy ở máy thật (NODE_ENV=production mà không có CHO_PHEP_NAP_GIA_LAP=co), như lệnh nạp giả lập.
import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { httpApiClient } from './fake-data-loader.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export const SAMPLE_DIR = join(REPO_ROOT, 'data', 'gia-lap', 'mau-bim-360');
export const SAMPLE_PROJECT = 'GL-CAU-01';
export const IFC_FILE = 'cau-mau-3-nhip-gia-lap.ifc';
export const SPOT = 'Điểm 1 – bờ trái gần mố M1';
export const DRAWING_NUMBER = 'GL-CAU-01/MB-01';
export const PHOTOS = [
  { file: 'diem-1-ngay-2026-11-20-gia-lap.jpg', day: '2026-11-20' },
  { file: 'diem-1-ngay-2026-12-08-gia-lap.jpg', day: '2026-12-08' },
] as const;

async function ensureUser(prisma: PrismaService, username: string, fullName: string, password: string, companyRole: 'QUAN_TRI' | null) {
  const found = await prisma.user.findUnique({ where: { username } });
  if (found) return found;
  return prisma.user.create({
    data: { username, fullName, passwordHash: await hashPassword(password), ...(companyRole ? { roles: { create: { role: companyRole, projectId: null } } } : {}) },
  });
}

async function postFile(baseUrl: string, path: string, token: string, file: string, type: string, fields: Record<string, string>): Promise<unknown> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('tep', new Blob([readFileSync(join(SAMPLE_DIR, file))], { type }), file);
  const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function loadSamples(prisma: PrismaService, baseUrl: string, password: string): Promise<string[]> {
  const log: string[] = [];
  const project = await prisma.project.findUnique({ where: { code: SAMPLE_PROJECT } });
  if (!project) return [`Không có dự án ${SAMPLE_PROJECT} (chưa nạp dữ liệu giả lập): bỏ qua.`];
  const api = httpApiClient(baseUrl);
  const admin = await ensureUser(prisma, 'nap-du-lieu.gialap', 'Tài khoản nạp dữ liệu giả lập', password, 'QUAN_TRI');
  const worker = await ensureUser(prisma, 'nap-mau-ban-ve.may', 'Tài khoản nạp bản vẽ mẫu (máy)', password, null);
  const adminToken = await api.login(admin.username, password);
  const hasRole = await prisma.roleAssignment.findFirst({ where: { userId: worker.id, projectId: project.id, role: 'KY_THUAT_HIEN_TRUONG' } });
  if (!hasRole) await api.call('POST', `/nguoi-dung/${worker.id}/vai-tro`, { vaiTro: 'KY_THUAT_HIEN_TRUONG', duAnId: project.id }, adminToken);
  const token = await api.login(worker.username, password);

  if (await prisma.bimModel.findFirst({ where: { projectId: project.id, fileName: IFC_FILE } })) log.push('Mô hình mẫu: đã có.');
  else {
    await postFile(baseUrl, `/du-an/${project.id}/mo-hinh`, token, IFC_FILE, 'application/octet-stream', { ten: 'Cầu mẫu 3 nhịp (giả lập)' });
    log.push('Mô hình mẫu: đã tải.');
  }

  let drawing = await prisma.drawing.findFirst({ where: { projectId: project.id, number: DRAWING_NUMBER } });
  if (!drawing) {
    await api.call('POST', `/du-an/${project.id}/ban-ve`, { soHieu: DRAWING_NUMBER, ten: 'Mặt bằng bố trí chung cầu (giả lập)', boMon: 'Cầu' }, token);
    drawing = await prisma.drawing.findFirstOrThrow({ where: { projectId: project.id, number: DRAWING_NUMBER } });
    log.push('Bản vẽ mặt bằng mẫu: đã tạo.');
  }
  let revision = await prisma.drawingRevision.findFirst({ where: { drawingId: drawing.id, status: { not: 'HUY' } }, orderBy: { seq: 'asc' } });
  if (!revision) {
    await api.call('POST', `/ban-ve/${drawing.id}/phien-ban`, { kyHieu: 'A', loai: 'THIET_KE', noiDungThayDoi: 'Phiên bản mẫu để đặt ảnh 360' }, token);
    revision = await prisma.drawingRevision.findFirstOrThrow({ where: { drawingId: drawing.id }, orderBy: { seq: 'asc' } });
  }
  for (const photo of PHOTOS) {
    const exists = await prisma.sitePhoto360.findFirst({ where: { projectId: project.id, spotKey: SPOT, fileName: photo.file } });
    if (exists) {
      log.push(`Ảnh 360 ngày ${photo.day}: đã có.`);
      continue;
    }
    await postFile(baseUrl, `/ban-ve/phien-ban/${revision.id}/anh-360`, token, photo.file, 'image/jpeg', { diem: SPOT, xPhanVan: '1800', yPhanVan: '6400', ngay: photo.day });
    log.push(`Ảnh 360 ngày ${photo.day}: đã tải.`);
  }
  return log;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.CHO_PHEP_NAP_GIA_LAP !== 'co') throw new Error('Chỉ dùng trên máy chạy thử (CHO_PHEP_NAP_GIA_LAP=co).');
  const password = process.env.SEED_PASSWORD;
  if (!password) throw new Error('Thiếu SEED_PASSWORD.');
  const app = configureApp(await NestFactory.create(AppModule, { logger: ['error', 'warn'] }));
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as { port: number }).port;
  try {
    for (const line of await loadSamples(app.get(PrismaService), `http://127.0.0.1:${port}/api`, password)) console.log(line);
  } finally {
    await app.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
