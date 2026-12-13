// Issue #52 ca X09 (TQ-1 docs/46: `?ngay=` là xem số liệu TẠI một ngày): ô "đã xuất hóa đơn" của tổng quan chỉ cộng hóa đơn
// đã lập đến hết ngày xem, và tính trạng thái hóa đơn như tại ngày đó:
// - hóa đơn lập sau ngày xem: chưa tồn tại, không cộng;
// - hóa đơn bị hủy sau ngày xem: tại ngày xem vẫn còn hiệu lực, vẫn cộng;
// - hóa đơn bị thay thế bởi hóa đơn lập sau ngày xem: tại ngày xem vẫn còn hiệu lực, vẫn cộng (hóa đơn thay thế thì chưa);
// - hóa đơn điều chỉnh lập sau ngày xem: chưa cộng vào hóa đơn gốc.
// Xem hôm nay thì cho cùng kết quả với effectiveInvoices (cashflow-calc.ts) trừ hóa đơn ghi ngày tương lai.
// Tiền là số nguyên đồng (bigint).
import type { InvoiceRow } from '../cashflow/cashflow-calc.js';
import type { Money } from '../money/money.js';

export type DatedInvoice = InvoiceRow & { date: Date };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Tổng giá trị sau thuế của các hóa đơn còn hiệu lực tại hết ngày `viewDay` (yyyy-mm-dd), kể cả điều chỉnh đã lập đến ngày đó. */
export function invoicedTotalAsOf(rows: readonly DatedInvoice[], viewDay: string): Money {
  const existing = rows.filter((r) => isoDay(r.date) <= viewDay);
  const ids = new Set(existing.map((r) => r.id));
  const cancelledBy = (r: DatedInvoice) => r.cancelledAt !== null && isoDay(r.cancelledAt) <= viewDay;
  // Bị thay thế tại ngày xem chỉ khi hóa đơn thay thế đã lập đến ngày xem.
  const replacedBy = (r: DatedInvoice) => r.replacedById !== null && ids.has(r.replacedById);
  const live = new Map<string, boolean>();
  let total = 0n;
  for (const r of existing) {
    if (r.kind === 'DIEU_CHINH') continue;
    const isLive = !cancelledBy(r) && !replacedBy(r);
    live.set(r.id, isLive);
    if (isLive) total += r.totalAmount;
  }
  for (const r of existing) {
    if (r.kind !== 'DIEU_CHINH' || cancelledBy(r) || !r.originalInvoiceId) continue;
    if (live.get(r.originalInvoiceId) !== true) continue;
    total += r.totalAmount;
  }
  return total;
}
