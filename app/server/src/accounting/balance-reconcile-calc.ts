// M15-3 (docs/51 mục M15.3, M15.4): đối chiếu công nợ với tệp số dư xuất từ phần mềm kế toán — hàm thuần, không đọc cơ sở dữ liệu.
// Tiền là số nguyên đồng (bigint), có dấu; không có phép chia nên không làm tròn. Phần mềm KHÔNG tự điều chỉnh số nào.
import type { BoqSheet, CellValue } from '../boq/readers/types.js';

export const BALANCE_HEADERS = { partner: 'Mã đối tượng', project: 'Mã công trình', balance: 'Số dư' } as const;
export const BALANCE_SHEET = 'So du';
const MAX_HEADER_SCAN = 10;
const MAX_CODE = 100;

export interface BalanceFileLine {
  rowNo: number;
  partnerCode: string;
  projectCode: string | null;
  balance: bigint;
}

const text = (v: CellValue | undefined): string => (v === null || v === undefined ? '' : String(v).trim());

/** Số dư: số nguyên đồng có dấu (ô số hoặc chữ số, cho phép dấu chấm, phẩy, khoảng trắng phân cách nghìn). Có phần lẻ thì sai. */
export function parseBalanceCell(v: CellValue | undefined): bigint | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? BigInt(v) : null;
  const raw = text(v).replace(/[\s.,]/g, '');
  if (!/^-?\d{1,18}$/.test(raw)) return null;
  return BigInt(raw);
}

/**
 * Đọc trang "So du" (không có thì trang đầu). Dòng tiêu đề là dòng đầu (trong 10 dòng) có đủ cột "Mã đối tượng" và "Số dư";
 * cột "Mã công trình" tùy chọn. Có lỗi ở bất kỳ dòng nào thì không nhận dòng nào (người nhập sửa tệp rồi nhập lại).
 */
export function parseBalanceSheets(sheets: readonly BoqSheet[]): { dong: BalanceFileLine[]; loi: string[] } {
  const sheet = sheets.find((s) => s.name === BALANCE_SHEET) ?? sheets[0];
  if (!sheet) return { dong: [], loi: ['Tệp không có trang nào.'] };
  let headerIndex = -1;
  let cols = { partner: -1, project: -1, balance: -1 };
  for (let i = 0; i < Math.min(MAX_HEADER_SCAN, sheet.rows.length); i++) {
    const header = (sheet.rows[i] ?? []).map((c) => text(c));
    const partner = header.indexOf(BALANCE_HEADERS.partner);
    const balance = header.indexOf(BALANCE_HEADERS.balance);
    if (partner >= 0 && balance >= 0) {
      headerIndex = i;
      cols = { partner, project: header.indexOf(BALANCE_HEADERS.project), balance };
      break;
    }
  }
  if (headerIndex < 0) return { dong: [], loi: [`Trang "${sheet.name}": không thấy dòng tiêu đề có cột "${BALANCE_HEADERS.partner}" và "${BALANCE_HEADERS.balance}" trong ${MAX_HEADER_SCAN} dòng đầu.`] };
  const dong: BalanceFileLine[] = [];
  const loi: string[] = [];
  const seen = new Map<string, number>();
  sheet.rows.slice(headerIndex + 1).forEach((cells, i) => {
    const rowNo = headerIndex + 2 + i;
    const partnerCode = text(cells[cols.partner]);
    const projectCode = cols.project >= 0 ? text(cells[cols.project]) || null : null;
    const rawBalance = cells[cols.balance];
    if (!partnerCode && !projectCode && text(rawBalance) === '') return;
    const where = `Dòng ${rowNo}`;
    if (!partnerCode) return void loi.push(`${where}: thiếu mã đối tượng.`);
    if (partnerCode.length > MAX_CODE || (projectCode?.length ?? 0) > MAX_CODE) return void loi.push(`${where}: mã dài quá ${MAX_CODE} ký tự.`);
    const balance = parseBalanceCell(rawBalance);
    if (balance === null) return void loi.push(`${where}: số dư phải là số nguyên đồng (có thể âm).`);
    const key = `${partnerCode}|${projectCode ?? ''}`;
    if (seen.has(key)) return void loi.push(`${where}: đối tượng ${partnerCode}${projectCode ? `, công trình ${projectCode}` : ''} lặp lại (đã có ở dòng ${seen.get(key)}).`);
    seen.set(key, rowNo);
    dong.push({ rowNo, partnerCode, projectCode, balance });
  });
  if (!loi.length && !dong.length) loi.push('Tệp không có dòng số dư nào.');
  return loi.length ? { dong: [], loi } : { dong, loi };
}

/** Số dư phần mềm của một đối tác (tại một công trình, hoặc cả công ty khi `projectId` null). */
export interface SoftwareBalance {
  partnerId: string;
  projectId: string | null;
  balance: bigint;
}

export interface ReconcileRow {
  /** Mã bên kế toán (null khi đối tác của phần mềm chưa ánh xạ mã đối tượng). */
  maDoiTuong: string | null;
  maCongTrinh: string | null;
  doiTacIds: string[];
  duAnId: string | null;
  soDuKeToan: bigint;
  soDuPhanMem: bigint;
  /** Phần mềm − kế toán. */
  chenh: bigint;
  /** Lý do không đối chiếu được trọn (mã chưa ánh xạ…). */
  ghiChu: string | null;
}

/**
 * Ghép dòng tệp với số dư phần mềm theo mã đã ánh xạ.
 * - `partnerOf`: mã đối tượng bên kế toán → các đối tác của phần mềm (một mã có thể ứng với nhiều đối tác).
 * - `projectOf`: mã công trình bên kế toán → dự án.
 * Dòng tệp có mã công trình thì so với số dư của đối tác tại dự án đó; không có thì so với tổng phần còn lại của đối tác (các dự án
 * chưa có dòng riêng trong tệp). Số dư phần mềm của đối tác không có trong tệp thì thành dòng kế toán = 0.
 */
export function reconcileBalances(
  fileLines: readonly BalanceFileLine[],
  software: readonly SoftwareBalance[],
  partnerOf: ReadonlyMap<string, readonly string[]>,
  projectOf: ReadonlyMap<string, string>,
  partnerCodeOf: ReadonlyMap<string, string>,
): ReconcileRow[] {
  const remaining = new Map<string, bigint>();
  const keyOf = (partnerId: string, projectId: string | null) => `${partnerId}|${projectId ?? ''}`;
  for (const s of software) remaining.set(keyOf(s.partnerId, s.projectId), (remaining.get(keyOf(s.partnerId, s.projectId)) ?? 0n) + s.balance);
  const take = (partnerIds: readonly string[], projectId: string | null): bigint => {
    let sum = 0n;
    for (const [key, value] of remaining) {
      const [partnerId, project] = key.split('|');
      if (!partnerIds.includes(partnerId!)) continue;
      if (projectId !== null && project !== projectId) continue;
      sum += value;
      remaining.delete(key);
    }
    return sum;
  };
  const rows: ReconcileRow[] = [];
  // Dòng có mã công trình trước, để dòng không có mã công trình nhận phần còn lại.
  const ordered = [...fileLines].sort((a, b) => Number(a.projectCode === null) - Number(b.projectCode === null) || a.rowNo - b.rowNo);
  for (const line of ordered) {
    const partnerIds = partnerOf.get(line.partnerCode) ?? [];
    const projectId = line.projectCode ? (projectOf.get(line.projectCode) ?? null) : null;
    let ghiChu: string | null = null;
    if (!partnerIds.length) ghiChu = `Mã đối tượng ${line.partnerCode} chưa ánh xạ với đối tác nào.`;
    else if (line.projectCode && !projectId) ghiChu = `Mã công trình ${line.projectCode} chưa ánh xạ với dự án nào.`;
    const soDuPhanMem = ghiChu ? 0n : take(partnerIds, projectId);
    rows.push({ maDoiTuong: line.partnerCode, maCongTrinh: line.projectCode, doiTacIds: [...partnerIds], duAnId: projectId, soDuKeToan: line.balance, soDuPhanMem, chenh: soDuPhanMem - line.balance, ghiChu });
  }
  // Phần mềm có số dư mà tệp không có dòng nào.
  const leftover = new Map<string, bigint>();
  for (const [key, value] of remaining) {
    const partnerId = key.split('|')[0]!;
    leftover.set(partnerId, (leftover.get(partnerId) ?? 0n) + value);
  }
  for (const [partnerId, value] of [...leftover].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (value === 0n) continue;
    const code = partnerCodeOf.get(partnerId) ?? null;
    rows.push({
      maDoiTuong: code, maCongTrinh: null, doiTacIds: [partnerId], duAnId: null, soDuKeToan: 0n, soDuPhanMem: value, chenh: value,
      ghiChu: code ? 'Tệp của kế toán không có dòng cho đối tượng này.' : 'Đối tác chưa ánh xạ mã đối tượng bên kế toán.',
    });
  }
  return rows;
}
