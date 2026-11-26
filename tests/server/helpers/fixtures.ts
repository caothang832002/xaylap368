// Dữ liệu giả lập dựng nhanh cho bài kiểm thử (tên công ty, người đều là giả).
import type { INestApplication } from '@nestjs/common';
import { expect } from 'vitest';
import type { PartnerRole } from '../../../app/server/src/generated/prisma/enums.js';
import type { PrismaService } from '../../../app/server/src/prisma/prisma.service.js';
import { api, uniq, type TestUser } from './app.js';

export async function createPartner(prisma: PrismaService, name: string, roles: PartnerRole[], isInternal = false) {
  return prisma.partner.create({ data: { code: uniq('DT'), name, roles, isInternal } });
}

export interface ContractFixture {
  id: string;
  parts: { id: string; code: string; priceType: string }[];
  versions: { id: string; seq: number; status: string }[];
}

/** Tạo hợp đồng qua API (đi qua kiểm tra quyền và lớp lọc). */
export async function createContractViaApi(
  app: INestApplication,
  user: TestUser,
  projectId: string,
  body: Record<string, unknown>,
): Promise<ContractFixture> {
  const res = await api(app, user).post(`/du-an/${projectId}/hop-dong`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ContractFixture;
}

/** Đưa phiên bản vào hiệu lực trực tiếp trong CSDL (luồng duyệt đầy đủ làm ở việc 5). */
export async function activateVersion(prisma: PrismaService, versionId: string, effectiveDate: string) {
  await prisma.contractVersion.update({
    where: { id: versionId },
    data: { status: 'HIEU_LUC', effectiveDate: new Date(`${effectiveDate}T00:00:00.000Z`) },
  });
}

/** Đưa phiên bản vào hiệu lực đúng luồng: người lập trình ký, người khác (giám đốc dự án) duyệt. */
export async function activateViaApi(
  app: INestApplication,
  creator: TestUser,
  approver: TestUser,
  versionId: string,
  body: Record<string, unknown> = {},
) {
  await api(app, creator).post(`/phien-ban/${versionId}/trinh-ky`).expect(201);
  const res = await api(app, approver).post(`/phien-ban/${versionId}/hieu-luc`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}
