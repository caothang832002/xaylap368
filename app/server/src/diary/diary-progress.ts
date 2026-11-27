// M2-2 (docs/41 mục 3): hàm thuần cho xác nhận, lũy kế khối lượng, lệnh dừng thi công (PL-08), nhắc xác nhận.
// Khối lượng tính bằng số nguyên × 10.000 (bigint), không qua số thực.
import { formatQuantity } from '../money/money.js';

export type ConfirmRole = 'CHI_HUY_TRUONG' | 'TU_VAN_GIAM_SAT' | 'CHU_DAU_TU';

/** Dự án chưa cấu hình: chỉ huy trưởng xác nhận là đủ. */
export const DEFAULT_CONFIRM_ROLES: readonly ConfirmRole[] = ['CHI_HUY_TRUONG'];

/**
 * Vai trò hệ thống nào được xác nhận nhật ký với tư cách gì. M8-2: tài khoản ngoài của tư vấn giám sát, chủ đầu tư
 * xác nhận với đúng tư cách của mình.
 */
export const CONFIRM_ROLE_OF_SYSTEM_ROLE: Readonly<Record<string, ConfirmRole>> = { CHI_HUY_TRUONG: 'CHI_HUY_TRUONG', TU_VAN_GIAM_SAT: 'TU_VAN_GIAM_SAT', CHU_DAU_TU: 'CHU_DAU_TU' };

export const CONFIRM_ROLE_LABELS: Record<ConfirmRole, string> = { CHI_HUY_TRUONG: 'chỉ huy trưởng', TU_VAN_GIAM_SAT: 'tư vấn giám sát', CHU_DAU_TU: 'chủ đầu tư' };

/** Trạng thái nhật ký sau các quyết định của LẦN GỬI hiện tại: một từ chối là từ chối; đủ vai trò bắt buộc thì đã xác nhận. */
export function statusAfterDecisions(required: readonly ConfirmRole[], decisions: readonly { role: ConfirmRole; decision: 'XAC_NHAN' | 'TU_CHOI' }[]): 'CHO_XAC_NHAN' | 'DA_XAC_NHAN' | 'TU_CHOI' {
  if (decisions.some((d) => d.decision === 'TU_CHOI')) return 'TU_CHOI';
  const confirmed = new Set(decisions.filter((d) => d.decision === 'XAC_NHAN').map((d) => d.role));
  const needed = required.length ? required : DEFAULT_CONFIRM_ROLES;
  return needed.every((r) => confirmed.has(r)) ? 'DA_XAC_NHAN' : 'CHO_XAC_NHAN';
}

export interface LineQuantity {
  lineKey: string;
  quantity: bigint;
}

export function sumByLine(lines: readonly LineQuantity[]): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const l of lines) totals.set(l.lineKey, (totals.get(l.lineKey) ?? 0n) + l.quantity);
  return totals;
}

export interface CumulativeRow {
  lineKey: string;
  contractQuantity: bigint;
  cumulative: bigint;
  remaining: bigint;
  over: boolean;
}

/** Lũy kế theo dòng BOQ so với khối lượng hợp đồng. Vượt chỉ là cảnh báo (có thể là phát sinh), không chặn. */
export function cumulativeRows(contract: readonly LineQuantity[], done: readonly LineQuantity[]): CumulativeRow[] {
  const totals = sumByLine(done);
  return contract.map((c) => {
    const cumulative = totals.get(c.lineKey) ?? 0n;
    return { lineKey: c.lineKey, contractQuantity: c.quantity, cumulative, remaining: c.quantity - cumulative, over: cumulative > c.quantity };
  });
}

/** Lời cảnh báo cho một nhật ký: lũy kế đã xác nhận trước đó + khối lượng của nhật ký này vượt khối lượng hợp đồng. */
export function overContractWarnings(
  contract: readonly (LineQuantity & { description: string })[],
  confirmedBefore: readonly LineQuantity[],
  thisDiary: readonly LineQuantity[],
): string[] {
  const before = sumByLine(confirmedBefore);
  const mine = sumByLine(thisDiary);
  const warnings: string[] = [];
  for (const c of contract) {
    const added = mine.get(c.lineKey);
    if (added === undefined) continue;
    const total = (before.get(c.lineKey) ?? 0n) + added;
    if (total > c.quantity) {
      warnings.push(`Dòng BOQ "${c.description}": lũy kế ${formatQuantity(total)} vượt khối lượng hợp đồng ${formatQuantity(c.quantity)} (có thể là phát sinh, cần xem xét).`);
    }
  }
  return warnings;
}

/**
 * PL-08: hạng mục đang dừng thi công = hạng mục có lệnh dừng chưa cho thi công lại, kể cả các hạng mục con.
 * Lệnh không gắn hạng mục (wbsNodeId trống) dừng toàn dự án. Trả về hạng mục → mã lệnh dừng đang áp.
 */
export function stoppedNodes(nodes: readonly { id: string; parentId: string | null }[], activeOrders: readonly { id: string; wbsNodeId: string | null }[]): Map<string, string> {
  const result = new Map<string, string>();
  const projectWide = activeOrders.find((o) => o.wbsNodeId === null);
  const direct = new Map<string, string>();
  for (const o of activeOrders) if (o.wbsNodeId && !direct.has(o.wbsNodeId)) direct.set(o.wbsNodeId, o.id);
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId]));
  for (const node of nodes) {
    let current: string | null = node.id;
    let found: string | undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      seen.add(current);
      found = direct.get(current);
      if (found) break;
      current = parentOf.get(current) ?? null;
    }
    const orderId = found ?? projectWide?.id;
    if (orderId) result.set(node.id, orderId);
  }
  return result;
}

/** Sự việc an toàn mức nặng thì phải có lệnh dừng thi công (PL-08). */
export function requiresStopOrder(incident: { type: string; severity: string }): boolean {
  return incident.type === 'AN_TOAN' && incident.severity === 'NANG';
}

export const DEFAULT_DIARY_CONFIRM_DAYS = 3;
export const DIARY_CONFIRM_SETTING_KEY = 'nhat-ky.ngay-cho-xac-nhan';

const DAY_MS = 86_400_000;

/** Nhật ký gửi đã quá `days` ngày mà chưa xác nhận: trả hạn xác nhận (ngày) để đưa vào bảng nhắc hạn; chưa quá thì null. */
export function confirmationDueDate(submittedAt: Date, at: Date, days: number = DEFAULT_DIARY_CONFIRM_DAYS): Date | null {
  const submittedDay = Date.UTC(submittedAt.getUTCFullYear(), submittedAt.getUTCMonth(), submittedAt.getUTCDate());
  const due = new Date(submittedDay + days * DAY_MS);
  return at.getTime() > due.getTime() ? due : null;
}
