// docs/40 mục 5: dữ liệu dùng chung (đối tác, ngân hàng) chỉ hiện phần liên quan đến dự án người dùng
// được giao, trừ ban giám đốc, kế toán trưởng và quản trị.
// Mọi liên kết đối tác – dự án được gom ở đây; bảng mới có cột đối tác thì bổ sung vào danh sách dưới.
import { seesAllSharedData, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export type PartnerSet = 'ALL' | Set<string>;

export async function visiblePartnerIds(prisma: PrismaService, ctx: UserContext): Promise<PartnerSet> {
  if (seesAllSharedData(ctx)) return 'ALL';
  const scoped = prisma.forUser(ctx);
  const ids = new Set<string>();
  const add = (...values: (string | null | undefined)[]) => values.forEach((v) => v && ids.add(v));

  const projects = await scoped.project.findMany({ select: { investorId: true, pmuId: true, supervisorId: true } });
  for (const p of projects) add(p.investorId, p.pmuId, p.supervisorId);

  for (const extra of await relatedPartnerSources(scoped)) add(...extra);
  return ids;
}

type Scoped = ReturnType<PrismaService['forUser']>;

/** Nguồn liên kết đối tác – dự án từ các bảng nghiệp vụ (bổ sung ở các việc sau). */
async function relatedPartnerSources(scoped: Scoped): Promise<(string | null)[][]> {
  const contracts = await scoped.contract.findMany({ select: { partyAId: true, partyBId: true } });
  const members = await scoped.jvMember.findMany({ select: { partnerId: true } });
  const guarantees = await scoped.guarantee.findMany({ select: { bankId: true, beneficiaryId: true } });
  return [
    contracts.flatMap((c) => [c.partyAId, c.partyBId]),
    members.map((m) => m.partnerId),
    guarantees.flatMap((g) => [g.bankId, g.beneficiaryId]),
  ];
}

export function partnerVisible(set: PartnerSet, partnerId: string): boolean {
  return set === 'ALL' || set.has(partnerId);
}
