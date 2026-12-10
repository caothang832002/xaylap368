// SUB-01, docs/40 mục 4.5: tổng khối lượng giao thầu trên mỗi dòng BOQ không được vượt khối lượng của 368
// ở dòng đó. Vượt thì chặn, trừ khi có phê duyệt điều chỉnh được ghi lại (SubcontractOverride DA_DUYET).
//
// Cách tính:
// - Dòng cha: phiên bản hiệu lực hôm nay của hợp đồng nhận thầu (hợp đồng cha).
// - Khối lượng của 368 trên dòng cha: cả khối lượng dòng, trừ khi hợp đồng cha có liên danh và đã khai báo phạm vi
//   việc của 368 trong phiên bản đó — khi ấy dòng ngoài phạm vi của 368 tính là 0.
// - Khối lượng đã giao thầu: cộng mọi hợp đồng giao thầu của cùng hợp đồng cha; với hợp đồng đang kiểm tra dùng
//   phiên bản đang sửa, với hợp đồng khác dùng phiên bản hiệu lực hôm nay (hoặc phiên bản hiệu lực mới nhất).
// Chạy trong cùng giao dịch với thao tác ghi để kiểm trên dữ liệu sau khi ghi; vi phạm thì hoàn tác.
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';

type Db = Pick<ScopedPrisma, 'contract' | 'contractVersion' | 'boqLine' | 'jvMember' | 'jvScopeItem' | 'subcontractOverride'>;

export interface Sub01Violation {
  dongChaLineKey: string;
  noiDung: string;
  khoiLuong368: string;
  khoiLuongGiaoThau: string;
  gioiHanDaDuyet: string | null;
}

export interface Sub01Result {
  viPham: Sub01Violation[];
  /** Dòng vượt khối lượng 368 nhưng nằm trong giới hạn đã duyệt (cho qua, cần lưu vết). */
  vuotDaDuyet: Sub01Violation[];
  dongKhongCoDongCha: number;
}

function qty(value: { toFixed(n: number): string }): bigint {
  return parseQuantity(value.toFixed(4)) ?? 0n;
}

export async function currentVersionId(db: Pick<Db, 'contractVersion'>, contractId: string): Promise<string | null> {
  const versions = await db.contractVersion.findMany({ where: { contractId } });
  const effective =
    pickEffectiveVersion(versions, today()) ??
    [...versions].filter((v) => v.status === 'HIEU_LUC').sort((a, b) => b.seq - a.seq)[0] ??
    null;
  return effective?.id ?? null;
}

/** Khối lượng của 368 theo lineKey trên phiên bản hiệu lực của hợp đồng cha. */
export async function selfQuantities(db: Db, parentContractId: string) {
  const parentVersionId = await currentVersionId(db, parentContractId);
  const result = new Map<string, { quantity: bigint; description: string }>();
  if (!parentVersionId) return { parentVersionId, lines: result };
  const lines = await db.boqLine.findMany({ where: { versionId: parentVersionId } });
  const members = await db.jvMember.findMany({ where: { contractId: parentContractId }, include: { partner: true } });
  const selfMember = members.find((m) => m.partner.isInternal);
  let allowed: Set<string> | null = null;
  if (selfMember) {
    const scope = await db.jvScopeItem.findMany({ where: { versionId: parentVersionId, memberId: selfMember.id } });
    if (scope.length > 0) {
      const wbs = new Set(scope.map((s) => s.wbsNodeId).filter((v): v is string => !!v));
      allowed = new Set([
        ...scope.map((s) => s.boqLineKey).filter((v): v is string => !!v),
        ...lines.filter((l) => l.wbsNodeId && wbs.has(l.wbsNodeId)).map((l) => l.lineKey),
      ]);
    }
  }
  for (const line of lines) {
    result.set(line.lineKey, {
      quantity: allowed && !allowed.has(line.lineKey) ? 0n : qty(line.quantity),
      description: line.description,
    });
  }
  return { parentVersionId, lines: result };
}

export async function checkSub01(db: Db, subcontractId: string, versionId: string): Promise<Sub01Result> {
  const sub = await db.contract.findUnique({ where: { id: subcontractId } });
  if (!sub || sub.direction !== 'GIAO_THAU' || !sub.parentContractId) {
    return { viPham: [], vuotDaDuyet: [], dongKhongCoDongCha: 0 };
  }
  const { lines: self } = await selfQuantities(db, sub.parentContractId);
  const siblings = await db.contract.findMany({ where: { parentContractId: sub.parentContractId, direction: 'GIAO_THAU' } });

  const totals = new Map<string, bigint>();
  let orphan = 0;
  for (const sibling of siblings) {
    const vId = sibling.id === subcontractId ? versionId : await currentVersionId(db, sibling.id);
    if (!vId) continue;
    const lines = await db.boqLine.findMany({ where: { versionId: vId } });
    for (const line of lines) {
      if (!line.parentLineKey) {
        if (sibling.id === subcontractId) orphan += 1;
        continue;
      }
      totals.set(line.parentLineKey, (totals.get(line.parentLineKey) ?? 0n) + qty(line.quantity));
    }
  }

  const overrides = await db.subcontractOverride.findMany({
    where: { status: 'DA_DUYET', subcontractId: { in: siblings.map((s) => s.id) } },
  });
  const ownLines = await db.boqLine.findMany({ where: { versionId }, select: { parentLineKey: true } });
  const ownKeys = new Set(ownLines.map((l) => l.parentLineKey).filter((v): v is string => !!v));

  const violations: Sub01Violation[] = [];
  const approvedExcess: Sub01Violation[] = [];
  for (const key of ownKeys) {
    const total = totals.get(key) ?? 0n;
    const selfLine = self.get(key);
    const selfQty = selfLine?.quantity ?? 0n;
    if (total <= selfQty) continue;
    const limits = overrides.filter((o) => o.parentLineKey === key).map((o) => qty(o.approvedQuantity));
    const limit = limits.length ? limits.reduce((a, b) => (a > b ? a : b)) : null;
    const item: Sub01Violation = {
      dongChaLineKey: key,
      noiDung: selfLine?.description ?? '(không tìm thấy dòng trong hợp đồng cha)',
      khoiLuong368: formatQuantity(selfQty),
      khoiLuongGiaoThau: formatQuantity(total),
      gioiHanDaDuyet: limit === null ? null : formatQuantity(limit),
    };
    (limit !== null && total <= limit ? approvedExcess : violations).push(item);
  }
  return { viPham: violations, vuotDaDuyet: approvedExcess, dongKhongCoDongCha: orphan };
}

export function sub01Message(violations: Sub01Violation[]): string {
  const detail = violations
    .map((v) => `"${v.noiDung}": giao thầu ${v.khoiLuongGiaoThau} > khối lượng của 368 ${v.khoiLuong368}`)
    .join('; ');
  return `Giao thầu vượt khối lượng của 368 (SUB-01): ${detail}. Cần đề nghị và được duyệt điều chỉnh trước.`;
}
