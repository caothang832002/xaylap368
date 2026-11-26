import 'reflect-metadata';
import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { HealthController } from '../../app/server/src/health/health.controller.js';
import { PrismaService } from '../../app/server/src/prisma/prisma.service.js';

// Việc 1 (khung dự án): kiểm tra dependency injection của NestJS chạy được trong Vitest.
async function createController(queryRaw: () => Promise<unknown>) {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: PrismaService, useValue: { $queryRaw: vi.fn(queryRaw) } }],
  }).compile();
  return moduleRef.get(HealthController);
}

describe('HealthController /api/suc-khoe', () => {
  it('trả về ok khi cơ sở dữ liệu phản hồi', async () => {
    const controller = await createController(async () => [{ '?column?': 1 }]);
    await expect(controller.check()).resolves.toMatchObject({ trangThai: 'ok', coSoDuLieu: 'ok' });
  });

  it('báo 503 bằng tiếng Việt khi mất kết nối cơ sở dữ liệu', async () => {
    const controller = await createController(async () => {
      throw new Error('connection refused');
    });
    await expect(controller.check()).rejects.toThrow(ServiceUnavailableException);
    await expect(controller.check()).rejects.toThrow('Không kết nối được cơ sở dữ liệu.');
  });
});
