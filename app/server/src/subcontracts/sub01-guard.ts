// SUB-01: chặn giao thầu vượt khối lượng của 368, gọi trong giao dịch sau khi ghi dòng BOQ giao thầu.
// Có phê duyệt điều chỉnh thì cho qua và lưu vết.
import { BadRequestException } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { checkSub01, sub01Message, type Sub01Result } from './sub01.js';

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];

export async function enforceSub01(
  tx: Tx,
  contract: { id: string; projectId: string; direction: string },
  versionId: string,
  userId: string,
): Promise<Sub01Result | null> {
  if (contract.direction !== 'GIAO_THAU') return null;
  const result = await checkSub01(tx, contract.id, versionId);
  if (result.viPham.length > 0) {
    throw new BadRequestException({ message: sub01Message(result.viPham), viPham: result.viPham });
  }
  if (result.vuotDaDuyet.length > 0) {
    await writeAudit(tx, {
      entityType: 'ContractVersion',
      entityId: versionId,
      action: 'GIAO_THAU_VUOT_DA_DUYET',
      projectId: contract.projectId,
      userId,
      after: { dong: result.vuotDaDuyet },
    });
  }
  return result;
}

/** Ghép dòng BOQ giao thầu với dòng hợp đồng cha theo (mã hiệu, nội dung, đơn vị); không khớp thì null. */
export function parentLineMatcher(parentLines: { lineKey: string; code: string | null; description: string; unit: string | null }[]) {
  const norm = (v: string | null) => (v ?? '').trim().toLowerCase();
  const byFull = new Map<string, string>();
  const byCode = new Map<string, string[]>();
  for (const l of parentLines) {
    byFull.set(`${norm(l.code)}|${norm(l.description)}|${norm(l.unit)}`, l.lineKey);
    if (l.code) byCode.set(norm(l.code), [...(byCode.get(norm(l.code)) ?? []), l.lineKey]);
  }
  return (code: string | null, description: string, unit: string | null): string | null => {
    const exact = byFull.get(`${norm(code)}|${norm(description)}|${norm(unit)}`);
    if (exact) return exact;
    const sameCode = code ? byCode.get(norm(code)) : undefined;
    return sameCode && sameCode.length === 1 ? sameCode[0] : null;
  };
}
