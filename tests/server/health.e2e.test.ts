import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app/server/src/app.module.js';
import { configureApp } from '../../app/server/src/app.setup.js';

// Chạy với PostgreSQL thật. Trên GitHub Actions luôn có DATABASE_URL;
// trên máy cá nhân, bài này bỏ qua nếu chưa đặt DATABASE_URL.
const hasDatabase = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabase)('GET /api/suc-khoe (PostgreSQL thật)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('máy chủ kết nối được cơ sở dữ liệu', async () => {
    const response = await request(app.getHttpServer()).get('/api/suc-khoe').expect(200);
    expect(response.body).toMatchObject({ trangThai: 'ok', coSoDuLieu: 'ok' });
  });
});
