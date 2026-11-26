// Tiện ích kiểm thử: dựng ứng dụng NestJS với PostgreSQL thật, tạo người dùng giả lập và gọi API.
// Bài dùng tiện ích này chỉ chạy khi có DATABASE_URL (trên GitHub Actions luôn có).
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../../app/server/src/app.module.js';
import { configureApp } from '../../../app/server/src/app.setup.js';
import { issueToken } from '../../../app/server/src/auth/token.js';
import type { Role } from '../../../app/server/src/generated/prisma/enums.js';
import { PrismaService } from '../../../app/server/src/prisma/prisma.service.js';

export const hasDatabase = Boolean(process.env.DATABASE_URL);

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  close(): Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return { app, prisma: app.get(PrismaService), close: () => app.close() };
}

/** Chuỗi duy nhất cho mã, tên đăng nhập giả lập (các tệp kiểm thử chạy song song trên cùng CSDL). */
export function uniq(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export interface TestUser {
  id: string;
  token: string;
}

export async function createUser(
  prisma: PrismaService,
  roles: { role: Role; projectId: string | null }[],
  grants: { projectId: string; permission: string }[] = [],
): Promise<TestUser> {
  const user = await prisma.user.create({
    data: {
      username: uniq('nguoi-dung'),
      fullName: 'Người dùng giả lập',
      passwordHash: 'khong-dang-nhap-bang-mat-khau',
      roles: { create: roles },
      grants: { create: grants },
    },
  });
  return { id: user.id, token: issueToken(user.id) };
}

export async function createProject(prisma: PrismaService, name = 'Dự án giả lập'): Promise<string> {
  const project = await prisma.project.create({ data: { code: uniq('DA'), name } });
  return project.id;
}

/** Gọi API với mã thông báo của người dùng. */
export function api(app: INestApplication, user?: TestUser) {
  const server = app.getHttpServer();
  const auth = (req: request.Test) => (user ? req.set('Authorization', `Bearer ${user.token}`) : req);
  return {
    get: (url: string) => auth(request(server).get(`/api${url}`)),
    post: (url: string, body?: object) => auth(request(server).post(`/api${url}`).send(body ?? {})),
    put: (url: string, body?: object) => auth(request(server).put(`/api${url}`).send(body ?? {})),
    patch: (url: string, body?: object) => auth(request(server).patch(`/api${url}`).send(body ?? {})),
    delete: (url: string) => auth(request(server).delete(`/api${url}`)),
    upload: (url: string, file: Buffer, fileName: string, fields: Record<string, string> = {}) => {
      let req = auth(request(server).post(`/api${url}`)).attach('tep', file, fileName);
      for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
      return req;
    },
  };
}
