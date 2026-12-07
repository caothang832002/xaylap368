// M32-15b (docs/67 mục 11 điểm 3): hàm thuần của đề nghị hoàn ứng của đội — chọn khoản tự quyết được gom, đánh số đề nghị, cộng tiền.
// Tiền là số nguyên đồng (bigint), không làm tròn: tổng là cộng đúng các khoản (mỗi khoản đã là số nguyên đồng, gồm thuế GTGT).

/** Phiên duyệt "tự quyết" ứng viên (ApprovalRequest DA_DUYET có values.tuQuyet) kèm trạng thái chứng từ gốc. */
export interface SelfDecidedCandidate {
  requestId: string;
  docType: string;
  docId: string;
  creatorId: string | null;
  status: string;
  tuQuyet: boolean;
  amount: bigint | null;
  /** Ngày trình (ghi nhận ngay) — so với kỳ của đề nghị. */
  submittedDate: Date;
  /** Chứng từ gốc đã hủy (đơn mua HUY, đề nghị chi HUY) thì không hoàn ứng. */
  sourceCancelled: boolean;
  /** Khoản đã nằm trong một đề nghị hoàn ứng khác (chưa hủy). */
  takenBy: string | null;
}

export type CandidateReason = 'KHAC_NGUOI_LAP' | 'KHONG_TU_QUYET' | 'NGOAI_KY' | 'DA_HUY' | 'DA_GOM' | 'KHONG_CO_TIEN';

/**
 * Khoản được gom vào đề nghị hoàn ứng `ownId` (null = đề nghị mới) của người lập `leaderId` trong kỳ [from, to] (tính cả hai đầu):
 * phiên DA_DUYET theo bậc tự quyết, người lập là đội trưởng đó, chứng từ gốc chưa hủy, chưa nằm trong đề nghị khác, có số tiền.
 */
export function whyNotReimbursable(c: SelfDecidedCandidate, leaderId: string, from: Date, to: Date, ownId: string | null): CandidateReason | null {
  if (c.creatorId !== leaderId) return 'KHAC_NGUOI_LAP';
  if (c.status !== 'DA_DUYET' || !c.tuQuyet) return 'KHONG_TU_QUYET';
  const day = c.submittedDate.toISOString().slice(0, 10);
  if (day < from.toISOString().slice(0, 10) || day > to.toISOString().slice(0, 10)) return 'NGOAI_KY';
  if (c.sourceCancelled) return 'DA_HUY';
  if (c.takenBy !== null && c.takenBy !== ownId) return 'DA_GOM';
  if (c.amount === null) return 'KHONG_CO_TIEN';
  return null;
}

export function reimbursableItems(cands: readonly SelfDecidedCandidate[], leaderId: string, from: Date, to: Date, ownId: string | null): SelfDecidedCandidate[] {
  return cands.filter((c) => whyNotReimbursable(c, leaderId, from, to, ownId) === null).sort((a, b) => a.submittedDate.getTime() - b.submittedDate.getTime() || a.requestId.localeCompare(b.requestId));
}

/** Tổng tiền các khoản (số nguyên đồng). */
export const sumAmounts = (items: readonly { amount: bigint | null }[]): bigint => items.reduce((s, i) => s + (i.amount ?? 0n), 0n);

/** Số đề nghị kế tiếp trong dự án: HU-0001, HU-0002… (bỏ qua số không đúng dạng). */
export function nextReimbursementNumber(existing: readonly string[]): string {
  const max = existing.reduce((m, n) => {
    const hit = /^HU-(\d+)$/.exec(n);
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `HU-${String(max + 1).padStart(4, '0')}`;
}
