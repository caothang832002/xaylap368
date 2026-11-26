// CON-02, CON-04, docs/40 mục 4.4 — liên danh (hàm thuần).
// - Tổng giá trị các thành viên phải bằng giá trị hợp đồng; cho phép dòng chênh "chờ phân bổ" có ghi chú.
// - Báo cáo tổng chỉ cộng phần việc của 368 (thành viên là pháp nhân 368), không cộng giá trị cả gói.
// - Chia một khoản tiền theo tỷ trọng giá trị thành viên: phần lẻ dồn vào thành viên đứng đầu (mục 4.2).
import { allocate, sumMoney, type Money } from '../money/money.js';

export interface JvMemberLike {
  id: string;
  role: 'DUNG_DAU' | 'THANH_VIEN';
  value: Money;
  isInternal: boolean;
}

export interface JvBalance {
  giaTriHopDong: Money;
  tongThanhVien: Money;
  choPhanBo: Money;
  chenhLech: Money;
  hopLe: boolean;
  loi: string[];
}

export function jvBalance(
  contractValue: Money,
  members: readonly JvMemberLike[],
  pending: { amount: Money; note: string } | null,
): JvBalance {
  const errors: string[] = [];
  const total = sumMoney(members.map((m) => m.value));
  const pendingAmount = pending?.amount ?? 0n;
  const diff = contractValue - total - pendingAmount;
  const leads = members.filter((m) => m.role === 'DUNG_DAU').length;
  if (members.length > 0 && leads !== 1) errors.push(`Liên danh phải có đúng một thành viên đứng đầu (đang có ${leads}).`);
  if (diff !== 0n) {
    errors.push(`Tổng giá trị thành viên và dòng chờ phân bổ lệch ${diff.toString()} đồng so với giá trị hợp đồng.`);
  }
  if (pending && pending.amount !== 0n && !pending.note.trim()) errors.push('Dòng chờ phân bổ phải có ghi chú.');
  if (members.some((m) => m.value < 0n)) errors.push('Giá trị thành viên không được âm.');
  return { giaTriHopDong: contractValue, tongThanhVien: total, choPhanBo: pendingAmount, chenhLech: diff, hopLe: errors.length === 0, loi: errors };
}

/**
 * Giá trị thuộc về 368 của một hợp đồng nhận thầu.
 * - Có liên danh: cộng giá trị các thành viên là pháp nhân 368.
 * - Không liên danh: cả giá trị hợp đồng nếu bên nhận là pháp nhân 368, ngược lại 0.
 */
export function selfShare(contractValue: Money, members: readonly JvMemberLike[], partyBIsInternal: boolean): Money {
  if (members.length > 0) return sumMoney(members.filter((m) => m.isInternal).map((m) => m.value));
  return partyBIsInternal ? contractValue : 0n;
}

/** Chia `amount` theo tỷ trọng giá trị thành viên; phần lẻ dồn vào thành viên đứng đầu. */
export function jvAllocate(amount: Money, members: readonly JvMemberLike[]): { memberId: string; amount: Money }[] {
  if (members.length === 0) return [];
  const leadIndex = Math.max(0, members.findIndex((m) => m.role === 'DUNG_DAU'));
  const shares = allocate(amount, members.map((m) => m.value), leadIndex);
  return members.map((m, i) => ({ memberId: m.id, amount: shares[i] }));
}
