// M16-2 (docs/51 mục M16.3, M16.4; MIX-02, EQP-04): hàm thuần của vé giao, phiếu cân, nhận ở công trường, đối chiếu trạm – công trường.
// Khối lượng là bigint × 10.000 (4 chữ số lẻ, module tiền). Tiền là số nguyên đồng.
import { DEFAULT_ROUNDING, lineAmount, type Money } from '../money/money.js';

export type ReceiptStatus = 'DA_NHAN' | 'NHAN_THIEU';
export const REJECT_REASONS = ['TRA_VE', 'HONG', 'QUA_GIO'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const REJECT_REASON_LABELS: Record<RejectReason, string> = { TRA_VE: 'Trả về', HONG: 'Hỏng', QUA_GIO: 'Quá giờ' };

/**
 * Trạng thái vé khi công trường xác nhận (docs/51 M16.4): nhận < xuất − loại → NHAN_THIEU, còn lại DA_NHAN.
 * Nhận + loại không được vượt xuất (lỗi: trả chuỗi thông báo). Khối lượng không âm.
 */
export function receiptStatus(issued: bigint, received: bigint, rejected: bigint): { status: ReceiptStatus; shortage: bigint } | { error: string } {
  if (received < 0n || rejected < 0n) return { error: 'Khối lượng nhận, loại không được âm.' };
  if (received + rejected > issued) return { error: 'Khối lượng nhận cộng khối lượng loại vượt khối lượng xuất của vé.' };
  const shortage = issued - rejected - received;
  return { status: shortage > 0n ? 'NHAN_THIEU' : 'DA_NHAN', shortage };
}

/** Phiếu cân: khối lượng hàng = cân vào (tổng) − cân ra (bì); phải lớn hơn 0. */
export function weighNet(gross: bigint, tare: bigint): bigint | null {
  const net = gross - tare;
  return net > 0n ? net : null;
}

/**
 * Tiền chi phí (hoặc khấu trừ cấp hộ) của một vé = khối lượng nhận × đơn giá chuyển nội bộ hiệu lực tại ngày nhận, LÀM TRÒN MỘT LẦN
 * mỗi vé, nửa lên đến đồng (module tiền `lineAmount`, quy tắc mặc định HALF_UP đơn vị 1 đồng — docs/51 M16.4).
 */
export function ticketAmount(received: bigint, unitPrice: Money): Money {
  return lineAmount(received, unitPrice, DEFAULT_ROUNDING);
}

/** Số vé tự tăng của trạm: 6 chữ số, thêm số 0 đằng trước. */
export function autoTicketNumber(seq: number): string {
  return String(seq).padStart(6, '0');
}

/** Vé đã xuất chưa xác nhận nhận quá `hours` giờ tính từ giờ đi (nhắc). */
export function unreceivedOverdue(departedAt: Date, at: Date, hours: number): boolean {
  return at.getTime() - departedAt.getTime() > hours * 3_600_000;
}

/**
 * Phân khối lượng lấy từ mẻ: tổng đã lấy (các vé chưa hủy khác) + lấy lần này không vượt khối lượng mẻ. Trả phần còn lại sau khi lấy
 * (âm = vượt).
 */
export function batchRemaining(batchQuantity: bigint, alreadyTaken: bigint, take: bigint): bigint {
  return batchQuantity - alreadyTaken - take;
}

export interface ReconTicket {
  day: string;
  plantId: string;
  designCode: string;
  projectId: string;
  status: 'DA_XUAT' | 'DA_NHAN' | 'NHAN_THIEU' | 'HUY';
  issued: bigint;
  received: bigint | null;
  rejected: bigint | null;
}

export interface ReconProduction {
  day: string;
  plantId: string;
  designCode: string;
  quantity: bigint;
}

export interface ReconProjectRow {
  projectId: string;
  soVe: number;
  xuat: bigint;
  nhan: bigint;
  loai: bigint;
  /** Chênh của các vé đã xác nhận = xuất − loại − nhận (dương = nhận thiếu). */
  chenh: bigint;
  veChuaNhan: number;
  xuatChuaNhan: bigint;
  veNhanThieu: number;
}

export interface ReconGroup {
  day: string;
  plantId: string;
  designCode: string;
  /** Tổng sản xuất (mẻ) của trạm, ngày, sản phẩm — không chia theo dự án. */
  sanXuat: bigint;
  /** Tổng xuất của mọi vé chưa hủy (kể cả dự án người xem không được xem). */
  xuat: bigint;
  /** Sản xuất − xuất (phần còn ở trạm, hao hụt, đổ bỏ). */
  chenhTram: bigint;
  duAn: ReconProjectRow[];
}

/**
 * Đối chiếu trạm – công trường theo ngày, trạm, sản phẩm (nhóm) và dự án (dòng): sản xuất, xuất, nhận, loại, chênh (docs/51 M16.4).
 * Vé hủy không tính. `visible(projectId)` = người xem được thấy dòng của dự án đó; tổng sản xuất, tổng xuất của nhóm luôn tính đủ.
 */
export function reconcile(production: readonly ReconProduction[], tickets: readonly ReconTicket[], visible: (projectId: string) => boolean): ReconGroup[] {
  const groups = new Map<string, ReconGroup>();
  const keyOf = (r: { day: string; plantId: string; designCode: string }) => `${r.day}|${r.plantId}|${r.designCode}`;
  const groupOf = (r: { day: string; plantId: string; designCode: string }) => {
    const k = keyOf(r);
    let g = groups.get(k);
    if (!g) {
      g = { day: r.day, plantId: r.plantId, designCode: r.designCode, sanXuat: 0n, xuat: 0n, chenhTram: 0n, duAn: [] };
      groups.set(k, g);
    }
    return g;
  };
  for (const p of production) groupOf(p).sanXuat += p.quantity;
  for (const t of tickets) {
    if (t.status === 'HUY') continue;
    const g = groupOf(t);
    g.xuat += t.issued;
    if (!visible(t.projectId)) continue;
    let row = g.duAn.find((r) => r.projectId === t.projectId);
    if (!row) {
      row = { projectId: t.projectId, soVe: 0, xuat: 0n, nhan: 0n, loai: 0n, chenh: 0n, veChuaNhan: 0, xuatChuaNhan: 0n, veNhanThieu: 0 };
      g.duAn.push(row);
    }
    row.soVe += 1;
    row.xuat += t.issued;
    if (t.status === 'DA_XUAT') {
      row.veChuaNhan += 1;
      row.xuatChuaNhan += t.issued;
      continue;
    }
    const received = t.received ?? 0n;
    const rejected = t.rejected ?? 0n;
    row.nhan += received;
    row.loai += rejected;
    row.chenh += t.issued - rejected - received;
    if (t.status === 'NHAN_THIEU') row.veNhanThieu += 1;
  }
  const out = [...groups.values()];
  for (const g of out) g.chenhTram = g.sanXuat - g.xuat;
  out.sort((a, b) => (a.day === b.day ? (a.plantId === b.plantId ? a.designCode.localeCompare(b.designCode) : a.plantId.localeCompare(b.plantId)) : a.day.localeCompare(b.day)));
  return out;
}
