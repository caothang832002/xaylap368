// M5-2 (docs/44 mục 2, 3; CON-04) — hàm thuần cho công nợ, tuổi nợ, hạn thanh toán và phần của 368 trong liên danh.
// - Tiền là số nguyên đồng. Chia theo thành viên liên danh dùng allocate() của src/money: các phần làm tròn XUỐNG đến đồng,
//   phần lẻ dồn vào thành viên đứng đầu, nên tổng các phần luôn bằng số gốc (docs/40 mục 4.2).
// - Công nợ một kỳ = giá trị của kỳ + hóa đơn điều chỉnh của các hóa đơn gắn với kỳ − tiền đã thu (chi) của kỳ.
// - Tuổi nợ tính theo HẠN THANH TOÁN, không theo ngày hóa đơn. Mốc tuổi nợ, số ngày thanh toán mặc định, mốc nhắc là cấu hình.
// - Số ngày thanh toán mặc định là thỏa thuận hợp đồng của 368 (giá trị tạm), KHÔNG phải ngưỡng pháp lý.
import { allocate, type Money } from '../money/money.js';
import { daysBetween } from '../reminders/reminders.js';

export const CASHFLOW_SETTING_KEY = 'DONG_TIEN_CAU_HINH';

export interface CashflowConfig {
  /** Số ngày phải thanh toán kể từ ngày gửi hồ sơ kỳ, khi hợp đồng không khai riêng. */
  hanThanhToanNgay: number;
  /** Nhắc trước hạn thanh toán bao nhiêu ngày (các mốc). Sau hạn thì luôn nhắc. */
  nhacTruocNgay: number[];
  /** Mốc bảng tuổi nợ (ngày quá hạn): [30, 60, 90] → 0–30, 31–60, 61–90, trên 90. */
  tuoiNoMocNgay: number[];
}

export const DEFAULT_CASHFLOW_CONFIG: CashflowConfig = { hanThanhToanNgay: 30, nhacTruocNgay: [7, 3], tuoiNoMocNgay: [30, 60, 90] };

const isDayList = (v: unknown, max: number): v is number[] => Array.isArray(v) && v.length > 0 && v.length <= 10 && v.every((n) => Number.isInteger(n) && n >= 1 && n <= max);

/** Đọc cấu hình đã lưu; phần thiếu hoặc sai thì dùng mặc định của phần đó. */
export function cashflowConfigFrom(value: unknown): CashflowConfig {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const days = raw.hanThanhToanNgay;
  return {
    hanThanhToanNgay: typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= 3650 ? days : DEFAULT_CASHFLOW_CONFIG.hanThanhToanNgay,
    nhacTruocNgay: isDayList(raw.nhacTruocNgay, 365) ? [...new Set(raw.nhacTruocNgay)].sort((a, b) => b - a) : DEFAULT_CASHFLOW_CONFIG.nhacTruocNgay,
    tuoiNoMocNgay: isDayList(raw.tuoiNoMocNgay, 3650) ? [...new Set(raw.tuoiNoMocNgay)].sort((a, b) => a - b) : DEFAULT_CASHFLOW_CONFIG.tuoiNoMocNgay,
  };
}

const DAY_MS = 86_400_000;

export type DueSource = 'NHAP_TAY' | 'HOP_DONG' | 'MAC_DINH';

/**
 * Hạn thanh toán của một khoản: hạn ghi tay nếu có; không thì ngày gốc (ngày gửi hồ sơ kỳ, hoặc ngày hóa đơn) + số ngày của
 * hợp đồng (hoặc mặc định cấu hình). Chưa có ngày gốc (kỳ chưa gửi hồ sơ) thì chưa có hạn.
 */
export function paymentDue(args: { manual: Date | null; baseDate: Date | null; contractTermDays: number | null; defaultTermDays: number }): { date: Date; source: DueSource } | null {
  if (args.manual) return { date: args.manual, source: 'NHAP_TAY' };
  if (!args.baseDate) return null;
  const days = args.contractTermDays ?? args.defaultTermDays;
  return { date: new Date(args.baseDate.getTime() + days * DAY_MS), source: args.contractTermDays === null ? 'MAC_DINH' : 'HOP_DONG' };
}

/** Nhãn các nhóm tuổi nợ theo mốc cấu hình: ['0-30', '31-60', '61-90', 'TREN_90']. */
export function agingLabels(edges: readonly number[]): string[] {
  return [...edges.map((e, i) => `${i === 0 ? 0 : edges[i - 1] + 1}-${e}`), `TREN_${edges[edges.length - 1]}`];
}

/**
 * Nhóm tuổi nợ của một khoản theo hạn thanh toán: chưa có hạn; chưa đến hạn; hoặc quá hạn bao nhiêu ngày (ngày đến hạn tính
 * là 0 ngày, thuộc nhóm đầu).
 */
export function agingGroup(dueDate: Date | null, today: Date, edges: readonly number[]): { nhom: string; soNgayQuaHan: number | null } {
  if (!dueDate) return { nhom: 'CHUA_CO_HAN', soNgayQuaHan: null };
  const days = daysBetween(dueDate, today);
  if (days < 0) return { nhom: 'CHUA_DEN_HAN', soNgayQuaHan: null };
  const labels = agingLabels(edges);
  const index = edges.findIndex((e) => days <= e);
  return { nhom: labels[index === -1 ? edges.length : index], soNgayQuaHan: days };
}

export interface JvMemberWeight {
  id: string;
  role: 'DUNG_DAU' | 'THANH_VIEN';
  value: Money;
  isInternal: boolean;
}

/**
 * Trọng số chia tiền của một kỳ cho các thành viên "theo phần việc của kỳ": giá trị các dòng kỳ thuộc phạm vi việc của từng
 * thành viên (gắn theo dòng BOQ, không có thì theo hạng mục của dòng). Phần giá trị chưa gắn cho ai chia theo giá trị phần việc
 * của thành viên trong hợp đồng. Kỳ không có giá trị dương nào thì dùng luôn giá trị phần việc của thành viên.
 */
export function periodMemberWeights(
  lines: readonly { lineKey: string; wbsNodeId: string | null; amount: Money }[],
  scope: readonly { memberId: string; boqLineKey: string | null; wbsNodeId: string | null }[],
  members: readonly JvMemberWeight[],
): { weights: Money[]; basis: 'THEO_PHAN_VIEC_KY' | 'THEO_GIA_TRI_THANH_VIEN' } {
  const byValue = members.map((m) => m.value);
  const index = new Map(members.map((m, i) => [m.id, i]));
  const byLine = new Map<string, number>();
  const byWbs = new Map<string, number>();
  for (const s of scope) {
    const i = index.get(s.memberId);
    if (i === undefined) continue;
    if (s.boqLineKey) byLine.set(s.boqLineKey, i);
    else if (s.wbsNodeId) byWbs.set(s.wbsNodeId, i);
  }
  const weights = members.map(() => 0n);
  let unassigned = 0n;
  let assigned = 0n;
  for (const line of lines) {
    if (line.amount <= 0n) continue;
    const i = byLine.get(line.lineKey) ?? (line.wbsNodeId ? byWbs.get(line.wbsNodeId) : undefined);
    if (i === undefined) unassigned += line.amount;
    else {
      weights[i] += line.amount;
      assigned += line.amount;
    }
  }
  if (assigned === 0n) return { weights: byValue, basis: 'THEO_GIA_TRI_THANH_VIEN' };
  if (unassigned > 0n) {
    const lead = Math.max(0, members.findIndex((m) => m.role === 'DUNG_DAU'));
    if (byValue.some((v) => v > 0n)) allocate(unassigned, byValue, lead).forEach((share, i) => (weights[i] += share));
    else weights[lead] += unassigned;
  }
  return { weights, basis: 'THEO_PHAN_VIEC_KY' };
}

/** Chia `amount` cho các thành viên theo trọng số; phần lẻ dồn vào thành viên đứng đầu. Tổng luôn bằng `amount`. */
export function distribute(amount: Money, members: readonly JvMemberWeight[], weights: readonly Money[]): { memberId: string; amount: Money }[] {
  if (members.length === 0) return [];
  const usable = weights.some((w) => w > 0n) ? weights : members.map((m) => m.value);
  const lead = Math.max(0, members.findIndex((m) => m.role === 'DUNG_DAU'));
  const shares = usable.some((w) => w > 0n) ? allocate(amount, usable, lead) : members.map((_, i) => (i === lead ? amount : 0n));
  return members.map((m, i) => ({ memberId: m.id, amount: shares[i] }));
}

/**
 * Phần của 368 trong một số tiền của hợp đồng (docs/44 mục 3: báo cáo của 368 chỉ tính phần việc của 368).
 * - Hợp đồng giao thầu: 368 là bên trả, tính cả.
 * - Hợp đồng nhận thầu có liên danh: cộng phần của các thành viên là pháp nhân 368 sau khi chia theo trọng số.
 * - Hợp đồng nhận thầu không liên danh: tính cả nếu bên nhận thầu là pháp nhân 368, ngược lại 0.
 */
export function ownShare(amount: Money, ctx: { direction: 'NHAN_THAU' | 'GIAO_THAU'; partyBIsInternal: boolean; members: readonly JvMemberWeight[] }, weights: readonly Money[] | null): Money {
  if (ctx.direction === 'GIAO_THAU') return amount;
  if (ctx.members.length === 0) return ctx.partyBIsInternal ? amount : 0n;
  const shares = distribute(amount, ctx.members, weights ?? ctx.members.map((m) => m.value));
  return shares.filter((_, i) => ctx.members[i].isInternal).reduce((sum, s) => sum + s.amount, 0n);
}

export interface DebtItem {
  loai: 'KY' | 'HOA_DON';
  id: string;
  nhan: string;
  giaTri: Money;
  /** Tổng hóa đơn điều chỉnh (âm = giảm) của các hóa đơn gắn với kỳ; với khoản là hóa đơn thì đã nằm trong giá trị. */
  dieuChinhHoaDon: Money;
  daThuChi: Money;
  conLai: Money;
  conLai368: Money;
  hanThanhToan: Date | null;
  nguonHan: DueSource | null;
  nhomTuoi: string;
  soNgayQuaHan: number | null;
}

export interface AgingRow {
  nhom: string;
  soKhoan: number;
  conLai: Money;
  conLai368: Money;
}

/** Bảng tuổi nợ: chỉ các khoản còn phải thu (trả) > 0, gom theo nhóm; luôn đủ mọi nhóm theo thứ tự. */
export function agingTable(items: readonly Pick<DebtItem, 'nhomTuoi' | 'conLai' | 'conLai368'>[], edges: readonly number[]): AgingRow[] {
  const rows = new Map<string, AgingRow>(['CHUA_CO_HAN', 'CHUA_DEN_HAN', ...agingLabels(edges)].map((nhom) => [nhom, { nhom, soKhoan: 0, conLai: 0n, conLai368: 0n }]));
  for (const item of items) {
    if (item.conLai <= 0n) continue;
    const row = rows.get(item.nhomTuoi);
    if (!row) continue;
    row.soKhoan += 1;
    row.conLai += item.conLai;
    row.conLai368 += item.conLai368;
  }
  return [...rows.values()];
}

/** Cộng nhiều bảng tuổi nợ cùng bộ mốc (báo cáo nhiều hợp đồng). */
export function mergeAging(tables: readonly AgingRow[][], edges: readonly number[]): AgingRow[] {
  return agingTable(tables.flat().flatMap((r) => (r.soKhoan ? [{ nhomTuoi: r.nhom, conLai: r.conLai, conLai368: r.conLai368, soKhoan: r.soKhoan }] : [])), edges).map((row) => ({
    ...row,
    soKhoan: tables.flat().filter((r) => r.nhom === row.nhom).reduce((sum, r) => sum + r.soKhoan, 0),
  }));
}
