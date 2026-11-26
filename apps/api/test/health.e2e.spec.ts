import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';

describe('Kiểm tra sức khỏe máy chủ', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health trả trạng thái ứng dụng', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.ung_dung).toBe('chay');
    // Có DATABASE_URL (máy chạy thử, GitHub Actions) thì phải kết nối được.
    if (process.env.DATABASE_URL) expect(res.body.co_so_du_lieu).toBe('ket_noi');
  });
});
