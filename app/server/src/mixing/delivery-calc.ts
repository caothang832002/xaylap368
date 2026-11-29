// M16-2 (docs/51 mục M16.3, M16.4, M16.7; MIX-02, EQP-04): hàm thuần của vé giao, phiếu cân, nhận ở công trường và đối chiếu trạm –
// công trường. Không đọc cơ sở dữ liệu.
// Khối lượng là bigint × 10.000 (4 chữ số lẻ, module tiền) — chỉ cộng trừ, không làm tròn. Tiền là số nguyên đồng: tiền một vé =
// khối lượng nhận × đơn giá chuyển nội bộ, làm tròn MỘT lần mỗi vé, nửa lên đến đồng (`lineAmount`, docs/51 mục M16.4).
import { lineAmount, type Money } from '../money/money.js';

export type DeliveryStatus = 'DA_XUAT' | 'DA_NHAN' | 'NHAN_THIEU' | 'HUY';

/** Khối lượng hàng của phiếu cân = tổng − bì. Bì lớn hơn tổng thì null (phiếu sai). */
export function netWeight(gross: bigint, tare: bigint): bigint | null {
  return tare > gross ? null : gross - tare;
}

/**
 * Trạng thái sau khi công trường xác nhận nhận: nhận + loại không được vượt xuất. Nhận < xuất − loại → NHAN_THIEU (hiện ở đối
 * chiếu), bằng → DA_NHAN. Trả lỗi (chuỗi) khi số không hợp lệ.
 */
export function receiveOutcome(shipped: bigint, received: bigint, rejected: bigint): { status: 'DA_NHAN' | 'NHAN_THIEU'; shortfall: bigint } | { error: string } {
  if (received < 0n || rejected < 0n) return { error: 'Khối lượng nhận và loại không được âm.' };
  if (received + rejected > shipped) return { error: 'Khối lượng nhận cộng khối lượng loại vượt khối lượng xuất của vé.' };
  const shortfall = shipped - rejected - received;
  return { status: shortfall > 0n ? 'NHAN_THIEU' : 'DA_NHAN', shortfall };
}

/** Tiền một vé đã nhận (giá chuyển nội bộ). Chưa có đơn giá thì null. */
export function ticketAmount(received: bigint, unitPrice: Money | null): Money | null {
  return unitPrice === null ? null : lineAmount(received, unitPrice);
}

/** Vé chưa xác nhận nhận quá số giờ cấu hình (mặc định 24) — vào nhắc TRAM_TRON. */
export function isOverdueUnreceived(status: DeliveryStatus, departedAt: Date, now: Date, hours: number): boolean {
  return status === 'DA_XUAT' && now.getTime() - departedAt.getTime() > hours * 3_600_000;
}

/** Khối lượng còn lấy được từ một mẻ = khối lượng mẻ − phần đã gắn vào các vé chưa hủy. */
export function batchRemaining(batchQuantity: bigint, taken: readonly bigint[]): bigint {
  return taken.reduce((rest, q) => rest - q, batchQuantity);
}

export interface ReconTicket {
  day: string;
  plantId: string;
  designCode: string;
  projectId: string;
  status: DeliveryStatus;
  quantity: bigint;
  received: bigint | null;
  rejected: bigint | null;
}

export interface ReconBatch {
  day: string;
  plantId: string;
  designCode: string;
  quantity: bigint;
}

export interface ReconProjectRow {
  projectId: string;
  soVe: number;
  xuat: bigint;
  /** Vé đã xác nhận nhận. */
  nhan: bigint;
  loai: bigint;
  /** Khối lượng xuất của vé chưa xác nhận nhận. */
  chuaXacNhan: bigint;
  soVeChuaXacNhan: number;
  /** Chênh của vé đã xác nhận = xuất − loại − nhận (> 0 là nhận thiếu). */
  chenh: bigint;
  soVeNhanThieu: number;
}

export interface ReconRow {
  day: string;
  plantId: string;
  designCode: string;
  /** Tổng sản xuất (mẻ) của trạm, ngày, sản phẩm. */
  sanXuat: bigint;
  /** Tổng xuất (vé chưa hủy) — mọi dự án. */
  xuat: bigint;
  /** Sản xuất − xuất: khối lượng mẻ chưa lên vé. */
  chuaLenVe: bigint;
  duAn: ReconProjectRow[];
}

/**
 * Đối chiếu trạm – công trường theo ngày, trạm, sản phẩm, rồi theo dự án (docs/51 mục M16.4). Vé hủy không tính. `visibleProject`
 * lọc dòng dự án theo quyền người xem (tổng sản xuất, tổng xuất vẫn là của trạm).
 */
export function reconcile(batches: readonly ReconBatch[], tickets: readonly ReconTicket[], visibleProject: (projectId: string) => boolean = () => true): ReconRow[] {
  const rows = new Map<string, ReconRow & { byProject: Map<string, ReconProjectRow> }>();
  const keyOf = (x: { day: string; plantId: string; designCode: string }) => `${x.day}|${x.plantId}|${x.designCode}`;
  const rowOf = (x: { day: string; plantId: string; designCode: string }) => {
    const key = keyOf(x);
    let row = rows.get(key);
    if (!row) {
      row = { day: x.day, plantId: x.plantId, designCode: x.designCode, sanXuat: 0n, xuat: 0n, chuaLenVe: 0n, duAn: [], byProject: new Map() };
      rows.set(key, row);
    }
    return row;
  };
  for (const b of batches) rowOf(b).sanXuat += b.quantity;
  for (const t of tickets) {
    if (t.status === 'HUY') continue;
    const row = rowOf(t);
    row.xuat += t.quantity;
    if (!visibleProject(t.projectId)) continue;
    let p = row.byProject.get(t.projectId);
    if (!p) {
      p = { projectId: t.projectId, soVe: 0, xuat: 0n, nhan: 0n, loai: 0n, chuaXacNhan: 0n, soVeChuaXacNhan: 0, chenh: 0n, soVeNhanThieu: 0 };
      row.byProject.set(t.projectId, p);
    }
    p.soVe += 1;
    p.xuat += t.quantity;
    if (t.status === 'DA_XUAT') {
      p.chuaXacNhan += t.quantity;
      p.soVeChuaXacNhan += 1;
      continue;
    }
    const received = t.received ?? 0n;
    const rejected = t.rejected ?? 0n;
    p.nhan += received;
    p.loai += rejected;
    p.chenh += t.quantity - rejected - received;
    if (t.status === 'NHAN_THIEU') p.soVeNhanThieu += 1;
  }
  return [...rows.values()]
    .map(({ byProject, ...row }) => ({ ...row, chuaLenVe: row.sanXuat - row.xuat, duAn: [...byProject.values()].sort((a, b) => a.projectId.localeCompare(b.projectId)) }))
    .sort((a, b) => (a.day === b.day ? (a.plantId === b.plantId ? a.designCode.localeCompare(b.designCode) : a.plantId.localeCompare(b.plantId)) : a.day.localeCompare(b.day)));
}

export interface DiaryMaterialSuggestion {
  ten: string;
  khoiLuong: bigint;
  donVi: string;
  soLo: string | null;
}

/**
 * "Lấy từ vé giao" ở nhật ký (docs/51 mục M16.4): gom khối lượng NHẬN của các vé đã xác nhận cùng ngày, theo sản phẩm (tên sản phẩm
 * của cấp phối + mã), số vé ghi vào cột số lô để tra lại. Chỉ là gợi ý — người lập nhật ký sửa được.
 */
export function diaryMaterialsFromTickets(tickets: readonly { number: string; designCode: string; productName: string; unit: 'M3' | 'TAN'; received: bigint }[]): DiaryMaterialSuggestion[] {
  const groups = new Map<string, { ten: string; khoiLuong: bigint; donVi: string; so: string[] }>();
  for (const t of tickets) {
    if (t.received <= 0n) continue;
    const key = `${t.designCode}|${t.unit}`;
    const g = groups.get(key) ?? { ten: `${t.productName} (${t.designCode})`, khoiLuong: 0n, donVi: t.unit === 'M3' ? 'm3' : 'tấn', so: [] };
    g.khoiLuong += t.received;
    g.so.push(t.number);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ten: g.ten, khoiLuong: g.khoiLuong, donVi: g.donVi, soLo: `Vé ${g.so.join(', ')}`.slice(0, 100) }));
}
