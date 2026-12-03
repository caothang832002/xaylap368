// M21-7 (docs/54 mục 3.6, 4.8; kiểm thử M21 số 13): hàm thuần cho hao hụt vật tư. Không qua số thực:
// - lượng vật tư 4 chữ số lẻ (số nguyên × 10.000, như sổ kho M9); tỷ lệ phần vạn; tiền số nguyên đồng.
// - Làm tròn: lượng hao hụt cho phép cộng thêm và giá trị hao hụt làm tròn MỘT lần, nửa lên, bằng roundMoney() (một cách làm tròn chung).
//
// Quyết định của luồng A (ghi lại vì đặc tả chưa nói rõ, 368 xác nhận ở docs/54 mục 9 điểm 7 — CHUA-DOI-CHIEU):
// - Cờ "định mức M9 CHƯA gồm hao hụt": được phép = định mức × khối lượng + tỷ lệ cho phép × số đó; khi đó vượt = hao hụt > 0.
// - Cờ "định mức M9 ĐÃ gồm hao hụt" (mặc định): được phép = đúng số của M9; tỷ lệ cho phép dùng làm dung sai — vượt khi tỷ lệ hao hụt
//   lớn hơn tỷ lệ cho phép.
// - Chưa cấu hình hao hụt cho phép: tô màu và nhắc theo ngưỡng vượt định mức của M9 (mức 1 = vàng, mức 2 = đỏ và nhắc), quy về tỷ lệ
//   hao hụt: vượt mức k khi tỷ lệ hao hụt > ngưỡng mức k − 100%.
// - Tồn hiện trường trong một khoảng ngày: phần đã xuất mà còn nằm ở hiện trường thay đổi bao nhiêu trong kỳ thì trừ bấy nhiêu
//   (tồn theo kiểm kê gần nhất đến cuối kỳ − tồn theo kiểm kê gần nhất trước kỳ, trước kỳ chưa kiểm kê thì coi là 0). Chưa có lần kiểm
//   kê nào đến cuối kỳ thì không trừ và ghi "chưa trừ tồn hiện trường".
import { roundMoney, type Money } from '../money/money.js';
import type { NormThresholds } from '../stock/norm-calc.js';

export const BP = 10_000n;

export interface LossAllowanceRow {
  id: string;
  materialId: string | null;
  materialGroup: string | null;
  allowanceBp: number;
  normIncludesLoss: boolean;
  effectiveFrom: Date;
}

/**
 * Hao hụt cho phép áp dụng cho một vật tư tại ngày `at`: dòng riêng của vật tư ưu tiên hơn dòng của nhóm; trong cùng loại lấy dòng có
 * ngày hiệu lực muộn nhất (cùng ngày thì dòng đứng sau trong danh sách — tức dòng tạo sau). Không có thì null (dùng ngưỡng M9).
 */
export function allowanceFor(rows: readonly LossAllowanceRow[], material: { id: string; group: string | null }, at: Date): LossAllowanceRow | null {
  const pick = (match: (r: LossAllowanceRow) => boolean) => {
    let best: LossAllowanceRow | null = null;
    for (const r of rows) {
      if (!match(r) || r.effectiveFrom.getTime() > at.getTime()) continue;
      if (!best || r.effectiveFrom.getTime() >= best.effectiveFrom.getTime()) best = r;
    }
    return best;
  };
  return pick((r) => r.materialId === material.id) ?? (material.group ? pick((r) => r.materialId === null && r.materialGroup === material.group) : null);
}

/** Được phép dùng sau khi áp cờ "chưa gồm hao hụt": cộng tỷ lệ cho phép (làm tròn nửa lên đến 4 chữ số lẻ). */
export function allowedWithLoss(normAllowed: bigint, allowance: LossAllowanceRow | null): bigint {
  if (!allowance || allowance.normIncludesLoss || allowance.allowanceBp === 0) return normAllowed;
  return normAllowed + roundMoney(normAllowed * BigInt(allowance.allowanceBp), BP);
}

/** Tỷ lệ hao hụt so với được phép, phần vạn (làm tròn về 0); null khi được phép bằng 0. */
export function lossRateBp(loss: bigint, allowed: bigint): number | null {
  return allowed > 0n ? Number((loss * BP) / allowed) : null;
}

export type LossLevel = 'XANH' | 'VANG' | 'DO';

/**
 * Mức của tỷ lệ hao hụt: DO = vượt hao hụt cho phép (phát sinh nhắc), VANG = vượt ngưỡng mức 1 của M9 khi chưa cấu hình, XANH còn lại.
 * So bằng phép nhân số nguyên (không chia) để không lệch ở biên. Không tính được tỷ lệ (chưa có định mức) thì null.
 */
export function lossLevel(loss: bigint, allowed: bigint, allowance: LossAllowanceRow | null, m9: NormThresholds): LossLevel | null {
  if (allowed <= 0n) return null;
  if (allowance) {
    const tolerance = allowance.normIncludesLoss ? BigInt(allowance.allowanceBp) : 0n;
    return loss * BP > allowed * tolerance ? 'DO' : 'XANH';
  }
  if (loss * BP > allowed * BigInt(m9.approveBp - 10_000)) return 'DO';
  if (loss * BP > allowed * BigInt(m9.warnBp - 10_000)) return 'VANG';
  return 'XANH';
}

/** Tỷ lệ cho phép dùng để hiển thị (phần vạn): cấu hình nếu có, không thì ngưỡng mức 2 của M9 quy về tỷ lệ hao hụt. */
export function displayedAllowanceBp(allowance: LossAllowanceRow | null, m9: NormThresholds): { phanVan: number; nguon: 'CAU_HINH' | 'NGUONG_M9' } {
  return allowance ? { phanVan: allowance.allowanceBp, nguon: 'CAU_HINH' } : { phanVan: m9.approveBp - 10_000, nguon: 'NGUONG_M9' };
}

export interface SiteCount {
  /** null = kiểm kê chung cho cả dự án (không ghi hạng mục). */
  wbsNodeId: string | null;
  materialId: string;
  date: Date;
  quantity: bigint;
}

/** Lần kiểm kê gần nhất của một nhóm (hạng mục × vật tư) có ngày thỏa `ok`; cùng ngày nhiều lần thì lấy lần ghi sau cùng trong danh sách. */
function latest(counts: readonly SiteCount[], ok: (d: Date) => boolean): SiteCount | null {
  let best: SiteCount | null = null;
  for (const c of counts) if (ok(c.date) && (!best || c.date.getTime() >= best.date.getTime())) best = c;
  return best;
}

export interface SiteStockChange {
  /** true khi đã có kiểm kê hiện trường đến cuối kỳ (đã trừ tồn). */
  counted: boolean;
  /** Tồn cuối kỳ − tồn đầu kỳ (lượng trừ vào hao hụt). 0 khi chưa kiểm kê. */
  change: bigint;
  endQuantity: bigint | null;
  countDate: Date | null;
}

/** Thay đổi tồn hiện trường trong kỳ [from, to] của các lần kiểm kê CÙNG một nhóm hạng mục × vật tư. */
export function siteStockChange(counts: readonly SiteCount[], from: Date, to: Date): SiteStockChange {
  const end = latest(counts, (d) => d.getTime() <= to.getTime());
  if (!end) return { counted: false, change: 0n, endQuantity: null, countDate: null };
  const start = latest(counts, (d) => d.getTime() < from.getTime());
  return { counted: true, change: end.quantity - (start?.quantity ?? 0n), endQuantity: end.quantity, countDate: end.date };
}

export interface ConstructionLossInput {
  /** Được phép theo M9 trong kỳ (chưa cộng hao hụt cho phép). null = chưa có định mức / không gắn dòng BOQ. */
  normAllowed: bigint | null;
  netIssued: bigint;
  /** Giá trị ghi sổ của phần xuất ròng (đồng, xuất − hoàn). */
  netIssuedValue: Money;
  site: SiteStockChange;
  allowance: LossAllowanceRow | null;
}

export interface ConstructionLoss {
  allowed: bigint | null;
  loss: bigint | null;
  rateBp: number | null;
  level: LossLevel | null;
  /** Giá trị hao hụt theo giá xuất bình quân của phần xuất ròng (đồng). */
  value: Money | null;
}

/** Hao hụt thi công = đã xuất ròng − được phép − thay đổi tồn hiện trường (mục 4.8). Chưa có định mức: chỉ hiện lượng xuất. */
export function constructionLoss(input: ConstructionLossInput, m9: NormThresholds): ConstructionLoss {
  if (input.normAllowed === null) return { allowed: null, loss: null, rateBp: null, level: null, value: null };
  const allowed = allowedWithLoss(input.normAllowed, input.allowance);
  const loss = input.netIssued - allowed - input.site.change;
  return { allowed, loss, rateBp: lossRateBp(loss, allowed), level: lossLevel(loss, allowed, input.allowance, m9), value: issueValueOf(loss, input.netIssued, input.netIssuedValue) };
}

/** Giá trị của `quantity` theo giá bình quân của phần xuất ròng: quantity × giá trị ÷ lượng, làm tròn một lần đến đồng. */
export function issueValueOf(quantity: bigint, netIssued: bigint, netIssuedValue: Money): Money | null {
  if (netIssued <= 0n) return null;
  return roundMoney(quantity * netIssuedValue, netIssued);
}

/**
 * Hao hụt kho theo phiếu kiểm kê (thực tế − sổ): vượt khi chênh lệch ÂM có độ lớn trên tỷ lệ cho phép của tồn sổ. Chưa cấu hình thì
 * dùng ngưỡng mức 2 của M9 quy về tỷ lệ (như hao hụt thi công). Tồn sổ bằng 0 thì không tính tỷ lệ.
 */
export function warehouseLossOver(difference: bigint, bookQuantity: bigint, allowance: LossAllowanceRow | null, m9: NormThresholds): { rateBp: number | null; over: boolean } {
  if (bookQuantity <= 0n) return { rateBp: null, over: false };
  const rateBp = Number((difference * BP) / bookQuantity);
  const limit = BigInt(allowance ? allowance.allowanceBp : m9.approveBp - 10_000);
  return { rateBp, over: difference < 0n && -difference * BP > bookQuantity * limit };
}
