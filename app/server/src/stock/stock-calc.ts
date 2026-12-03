// M9-1 (docs/45 mục 2, 3): hàm thuần của sổ kho — tồn, giá bình quân gia quyền, dựng bút toán khi ghi sổ một phiếu.
// - Số lượng là số nguyên × 10.000 (bigint, 4 chữ số lẻ) như khối lượng BOQ; tiền là số nguyên đồng. Không qua số thực.
// - Tồn = tổng bút toán. Tồn kho không âm: phiếu làm tồn âm thì không ghi sổ được.
// - Giá xuất: BÌNH QUÂN GIA QUYỀN THEO KHO. Giá trị xuất = giá trị tồn × số lượng xuất ÷ số lượng tồn, làm tròn MỘT lần
//   đến đồng, nửa lên (roundMoney, quy tắc mặc định; kho không gắn với một hợp đồng nên không có quy tắc làm tròn riêng).
//   Xuất hết tồn thì lấy hết giá trị tồn, nên sổ không bao giờ còn lẻ vài đồng khi số lượng đã về 0.
import { formatQuantity, lineAmount, roundMoney, QUANTITY_SCALE } from '../money/money.js';

export type VoucherKind = 'PHIEU_NHAP' | 'PHIEU_XUAT' | 'PHIEU_HOAN' | 'DIEU_CHUYEN' | 'KIEM_KE' | 'DIEU_CHINH' | 'TRA_NCC';

export interface Balance {
  quantity: bigint;
  value: bigint;
}

export const ZERO: Balance = { quantity: 0n, value: 0n };

/** Giá trị của `quantity` xuất ra từ số dư `balance` theo bình quân gia quyền. */
export function issueValue(balance: Balance, quantity: bigint): bigint {
  if (quantity <= 0n || balance.quantity <= 0n) return 0n;
  if (quantity >= balance.quantity) return balance.value;
  return roundMoney(balance.value * quantity, balance.quantity);
}

/** Đơn giá bình quân hiện tại (đồng trên một đơn vị), chỉ để hiển thị; null khi hết tồn. */
export function averageCost(balance: Balance): bigint | null {
  return balance.quantity > 0n ? roundMoney(balance.value * QUANTITY_SCALE, balance.quantity) : null;
}

/** Cộng các bút toán thành số dư theo khóa (kho + vật tư). */
export function sumBalances(entries: readonly { key: string; quantity: bigint; value: bigint }[]): Map<string, Balance> {
  const totals = new Map<string, Balance>();
  for (const e of entries) {
    const b = totals.get(e.key) ?? ZERO;
    totals.set(e.key, { quantity: b.quantity + e.quantity, value: b.value + e.value });
  }
  return totals;
}

export const stockKey = (warehouseId: string, materialId: string) => `${warehouseId}:${materialId}`;

export interface PostingLine {
  id: string;
  materialId: string;
  materialName: string;
  /** Số lượng của dòng. Kiểm kê: số đếm được. Điều chỉnh: có dấu. */
  quantity: bigint;
  /** Đơn giá nhập (đồng); null nếu không có. */
  unitCost: bigint | null;
  /** Phiếu hoàn: dòng phiếu xuất gốc và số đã hoàn trước đó. */
  source?: { lineId: string; quantity: bigint; value: bigint; returnedQuantity: bigint; returnedValue: bigint } | null;
}

export interface PostingEntry {
  warehouseId: string;
  materialId: string;
  lineId: string;
  quantity: bigint;
  value: bigint;
}

export interface PostingResult {
  entries: PostingEntry[];
  /** Giá trị ghi sổ (không dấu) và tồn sổ lúc ghi của từng dòng. */
  lines: Map<string, { value: bigint; bookQuantity: bigint }>;
  problems: string[];
}

/**
 * Dựng bút toán cho một phiếu. `balances` là số dư hiện tại theo stockKey (hàm không sửa bản gốc). Các dòng áp lần lượt, nên
 * hai dòng cùng vật tư trong một phiếu dùng số dư đã cập nhật của dòng trước.
 * Có vấn đề (âm kho, thiếu giá, hoàn quá số đã xuất…) thì trả `problems` và phiếu không được ghi sổ.
 */
export function buildPosting(
  kind: VoucherKind,
  warehouseId: string,
  toWarehouseId: string | null,
  lines: readonly PostingLine[],
  balances: ReadonlyMap<string, Balance>,
  options?: { hasInspection?: boolean },
): PostingResult {
  const live = new Map(balances);
  const entries: PostingEntry[] = [];
  const lineResults = new Map<string, { value: bigint; bookQuantity: bigint }>();
  const problems: string[] = [];
  const returned = new Map<string, { quantity: bigint; value: bigint }>();

  const move = (wh: string, line: PostingLine, quantity: bigint, value: bigint) => {
    const key = stockKey(wh, line.materialId);
    const b = live.get(key) ?? ZERO;
    live.set(key, { quantity: b.quantity + quantity, value: b.value + value });
    entries.push({ warehouseId: wh, materialId: line.materialId, lineId: line.id, quantity, value });
  };
  const takeOut = (line: PostingLine, quantity: bigint, book: Balance): bigint | null => {
    if (quantity > book.quantity) {
      problems.push(`${line.materialName}: tồn ${formatQuantity(book.quantity)}, không đủ để xuất ${formatQuantity(quantity)} (tồn kho không được âm).`);
      return null;
    }
    const value = issueValue(book, quantity);
    move(warehouseId, line, -quantity, -value);
    return value;
  };
  /** Giá trị nhập thêm: theo đơn giá nếu có, không thì theo giá bình quân đang có. */
  const inValue = (line: PostingLine, quantity: bigint, book: Balance): bigint | null => {
    if (line.unitCost !== null) return lineAmount(quantity, line.unitCost);
    if (book.quantity > 0n) return roundMoney(book.value * quantity, book.quantity);
    problems.push(`${line.materialName}: kho đang hết tồn nên không có giá bình quân, phải ghi đơn giá cho phần tăng thêm.`);
    return null;
  };

  for (const line of lines) {
    const book = live.get(stockKey(warehouseId, line.materialId)) ?? ZERO;
    let value: bigint | null = 0n;
    const allowZeroAccepted = kind === 'PHIEU_NHAP' && Boolean(options?.hasInspection) && line.quantity === 0n;
    if (!allowZeroAccepted && kind !== 'KIEM_KE' && kind !== 'DIEU_CHINH' && line.quantity <= 0n) {
      problems.push(`${line.materialName}: số lượng phải lớn hơn 0.`);
      continue;
    }
    switch (kind) {
      case 'PHIEU_NHAP':
        if (allowZeroAccepted) {
          // M9-10 (docs/58 mục E.3): dòng không đạt 100% trên biên bản kiểm nhận không vào sổ kho.
          value = 0n;
          break;
        }
        if (line.unitCost === null) {
          problems.push(`${line.materialName}: phiếu nhập chưa có đơn giá (người có quyền xem giá ghi giá trước khi ghi sổ).`);
          continue;
        }
        value = lineAmount(line.quantity, line.unitCost);
        move(warehouseId, line, line.quantity, value);
        break;
      case 'TRA_NCC':
        // M9-10 (docs/58 mục E.2): chứng từ trả lại nhà cung cấp phần không đạt khi kiểm nhận — không ghi bút toán nhập/xuất sổ kho.
        value = line.unitCost !== null ? lineAmount(line.quantity, line.unitCost) : 0n;
        break;
      case 'PHIEU_XUAT':
        value = takeOut(line, line.quantity, book);
        break;
      case 'DIEU_CHUYEN':
        value = takeOut(line, line.quantity, book);
        if (value !== null && toWarehouseId) move(toWarehouseId, line, line.quantity, value);
        break;
      case 'PHIEU_HOAN': {
        const src = line.source;
        if (!src) {
          problems.push(`${line.materialName}: phiếu hoàn phải chỉ ra dòng phiếu xuất gốc.`);
          continue;
        }
        const soFar = returned.get(src.lineId) ?? { quantity: src.returnedQuantity, value: src.returnedValue };
        const left = src.quantity - soFar.quantity;
        if (line.quantity > left) {
          problems.push(`${line.materialName}: chỉ còn hoàn được ${formatQuantity(left > 0n ? left : 0n)} (đã xuất ${formatQuantity(src.quantity)}, đã hoàn ${formatQuantity(soFar.quantity)}).`);
          continue;
        }
        // Hoàn theo đúng giá đã xuất; hoàn nốt phần còn lại thì lấy nốt giá trị còn lại để không lệch đồng nào.
        value = line.quantity === left ? src.value - soFar.value : roundMoney(src.value * line.quantity, src.quantity);
        move(warehouseId, line, line.quantity, value);
        returned.set(src.lineId, { quantity: soFar.quantity + line.quantity, value: soFar.value + value });
        break;
      }
      case 'KIEM_KE': {
        if (line.quantity < 0n) {
          problems.push(`${line.materialName}: số kiểm kê không được âm.`);
          continue;
        }
        const diff = line.quantity - book.quantity;
        if (diff > 0n) {
          value = inValue(line, diff, book);
          if (value !== null) move(warehouseId, line, diff, value);
        } else if (diff < 0n) {
          value = takeOut(line, -diff, book);
        }
        break;
      }
      case 'DIEU_CHINH':
        if (line.quantity === 0n) {
          problems.push(`${line.materialName}: số lượng điều chỉnh phải khác 0.`);
          continue;
        }
        if (line.quantity > 0n) {
          value = inValue(line, line.quantity, book);
          if (value !== null) move(warehouseId, line, line.quantity, value);
        } else {
          value = takeOut(line, -line.quantity, book);
        }
        break;
    }
    if (value !== null) lineResults.set(line.id, { value, bookQuantity: book.quantity });
  }
  return { entries, lines: lineResults, problems };
}

export interface LedgerRow<T> {
  entry: T;
  balanceQuantity: bigint;
  balanceValue: bigint;
}

/** Sổ kho của một vật tư: số dư sau từng bút toán, theo thứ tự ghi sổ. */
export function runningBalances<T extends { quantity: bigint; value: bigint }>(entries: readonly T[], opening: Balance = ZERO): LedgerRow<T>[] {
  let quantity = opening.quantity;
  let value = opening.value;
  return entries.map((entry) => {
    quantity += entry.quantity;
    value += entry.value;
    return { entry, balanceQuantity: quantity, balanceValue: value };
  });
}
