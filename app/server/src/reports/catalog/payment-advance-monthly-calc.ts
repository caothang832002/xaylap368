// M32-10 (docs/67 mục 4.5 điểm 2, mục 7 số 13, 14): phần tính thuần của báo cáo "Thanh toán và tạm ứng – hoàn ứng theo tháng"
// (`THANH_TOAN_TAM_UNG_THANG`). Không truy vấn CSDL — nhận dữ kiện đã lọc phạm vi, trả các dòng theo dự án.
// - Phần A: tiền THU (M5 `CashEntry`, chưa hủy) của hợp đồng nhận thầu theo NGÀY THU (ngày Việt Nam của chứng từ, cột `@db.Date`),
//   gồm cả tiền tạm ứng chủ đầu tư chuyển. KHÔNG cộng thêm `AdvanceDisbursement` — tạm ứng đã nằm trong tiền thu, cộng nữa là hai lần.
// - Phần B: tổng tạm ứng theo hợp đồng (`Advance.agreedAmount`), đã trừ đến hết năm trước, hoàn ứng tháng 1…12 (`AdvanceRecovery.date`),
//   lũy kế hoàn ứng năm, còn lại = tổng tạm ứng − đã trừ trước − lũy kế năm.
// - Tháng sau `denNgay` để trống (null); chứng từ sau `denNgay` không tính.
// - Liên danh: lấy phần của 368 bằng hàm chia có sẵn (`contractShare` → `ownShare`) cho TỪNG Ô (hợp đồng × cột), rồi mới cộng lên dự án;
//   ô lũy kế, tích lũy, còn lại tính từ các ô đã chia (để dòng luôn tự khớp: lũy kế năm = Σ 12 tháng).
// Tiền là số nguyên đồng (bigint), không dùng số thực.
// M32-16: dự án có số liệu đầu kỳ đã duyệt — số lũy kế đến ngày chốt cộng vào ô "trước năm" / tháng của ngày chốt (số năm nay không có
// chia tháng nên dồn vào tháng chốt, nguồn ghi "số đầu kỳ"); chứng từ có ngày ≤ ngày chốt do nơi nạp dữ liệu bỏ trước khi gọi hàm này.
// Số đầu kỳ đã là phần của 368 nên KHÔNG chia liên danh lại.
import type { Money } from '../../money/money.js';
import type { OpeningMonthly } from '../../projects/opening-balance-calc.js';

export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const pad2 = (m: number) => String(m).padStart(2, '0');
export const cashMonthCol = (m: number) => `tt${pad2(m)}`;
export const recoveryMonthCol = (m: number) => `hu${pad2(m)}`;

export interface PaCashInput { id: string; projectId: string; contractId: string; /** YYYY-MM-DD */ date: string; amount: Money }
export interface PaAdvanceInput { id: string; projectId: string; contractId: string; agreedAmount: Money }
export interface PaRecoveryInput { id: string; projectId: string; contractId: string; advanceId: string; date: string; amount: Money }
export interface PaProjectInput { id: string; code: string; name: string }

export type PaSourceKind = 'TIEN_THU' | 'TAM_UNG' | 'HOAN_UNG' | 'SO_DAU_KY';
export interface PaCellSource { loai: PaSourceKind; id: string }

export interface PaRow {
  key: string;
  projectId: string;
  o: Record<string, string | bigint | null>;
  nguon: Record<string, PaCellSource[]>;
}

export interface PaInput {
  year: number;
  /** Ngày xem (YYYY-MM-DD), trong năm `year`. */
  toIso: string;
  projects: readonly PaProjectInput[];
  /** Hợp đồng nhận thầu của từng dự án (chỉ để biết hợp đồng nào thuộc dự án nào). */
  contracts: readonly { id: string; projectId: string }[];
  cash: readonly PaCashInput[];
  advances: readonly PaAdvanceInput[];
  recoveries: readonly PaRecoveryInput[];
  /** Phần của 368 theo hợp đồng (liên danh); thiếu thì lấy nguyên số. */
  share: ReadonlyMap<string, (amount: Money) => Money>;
  /** M32-16: phần đầu kỳ theo dự án (đã tính theo năm, đến ngày); khóa = mã dự án, `id` = mã bản số đầu kỳ. */
  openings?: ReadonlyMap<string, OpeningMonthly & { id: string }>;
}

/** Cột tiền của báo cáo theo thứ tự (dùng cho cả khai báo cột và kiểm thử). */
export const MONEY_COLUMNS = [
  'ttTruoc', ...MONTHS.map(cashMonthCol), 'ttLuyKeNam', 'ttTichLuy',
  'tuTong', 'tuDaTruTruoc', ...MONTHS.map(recoveryMonthCol), 'huLuyKeNam', 'tuConLai',
] as const;

type Bucket = 'TRUOC' | number | null;

/** Xếp một ngày vào: trước năm, tháng 1–12 của năm (đến `toIso`), hoặc không tính (sau `toIso`, hay năm sau). */
export function bucketOf(dateIso: string, year: number, toIso: string): Bucket {
  if (dateIso > toIso) return null;
  const y = Number(dateIso.slice(0, 4));
  if (y < year) return 'TRUOC';
  if (y > year) return null;
  return Number(dateIso.slice(5, 7));
}

/** Tháng cuối cùng có số (tháng của `toIso`); tháng sau đó để trống. */
export function lastMonthShown(toIso: string): number {
  return Number(toIso.slice(5, 7));
}

export function buildPaymentAdvanceRows(input: PaInput): PaRow[] {
  const { year, toIso } = input;
  const lastMonth = lastMonthShown(toIso);
  const shareOf = (contractId: string) => input.share.get(contractId) ?? ((amount: Money) => amount);

  // Gom số gốc theo hợp đồng × ô, kèm nguồn.
  type Cell = { raw: Money; src: PaCellSource[] };
  const perContract = new Map<string, Map<string, Cell>>();
  const add = (contractId: string, col: string, amount: Money, src: PaCellSource) => {
    let cells = perContract.get(contractId);
    if (!cells) perContract.set(contractId, (cells = new Map()));
    const cell = cells.get(col) ?? { raw: 0n, src: [] };
    cell.raw += amount;
    cell.src.push(src);
    cells.set(col, cell);
  };

  for (const c of input.cash) {
    const b = bucketOf(c.date, year, toIso);
    if (b === null) continue;
    add(c.contractId, b === 'TRUOC' ? 'ttTruoc' : cashMonthCol(b), c.amount, { loai: 'TIEN_THU', id: c.id });
  }
  for (const a of input.advances) add(a.contractId, 'tuTong', a.agreedAmount, { loai: 'TAM_UNG', id: a.id });
  for (const r of input.recoveries) {
    const b = bucketOf(r.date, year, toIso);
    if (b === null) continue;
    add(r.contractId, b === 'TRUOC' ? 'tuDaTruTruoc' : recoveryMonthCol(b), r.amount, { loai: 'HOAN_UNG', id: r.id });
  }

  const contractsByProject = new Map<string, string[]>();
  for (const c of input.contracts) {
    const list = contractsByProject.get(c.projectId) ?? [];
    list.push(c.id);
    contractsByProject.set(c.projectId, list);
  }

  const rows: PaRow[] = [];
  for (const p of input.projects) {
    const sums = new Map<string, Money>();
    const src = new Map<string, PaCellSource[]>();
    for (const contractId of contractsByProject.get(p.id) ?? []) {
      const share = shareOf(contractId);
      for (const [col, cell] of perContract.get(contractId) ?? []) {
        sums.set(col, (sums.get(col) ?? 0n) + share(cell.raw));
        src.set(col, [...(src.get(col) ?? []), ...cell.src]);
      }
    }
    const opening = input.openings?.get(p.id);
    if (opening) {
      const src0: PaCellSource = { loai: 'SO_DAU_KY', id: opening.id };
      const addOpen = (col: string, amount: Money) => {
        if (!amount) return;
        sums.set(col, (sums.get(col) ?? 0n) + amount);
        src.set(col, [...(src.get(col) ?? []), src0]);
      };
      addOpen('ttTruoc', opening.ttTruoc);
      addOpen('tuTong', opening.tuTong);
      addOpen('tuDaTruTruoc', opening.tuDaTruTruoc);
      if (opening.month !== null) {
        addOpen(cashMonthCol(opening.month), opening.ttThang);
        addOpen(recoveryMonthCol(opening.month), opening.huThang);
      }
    }
    const v = (col: string) => sums.get(col) ?? 0n;
    const s = (...cols: string[]) => cols.flatMap((col) => src.get(col) ?? []);
    const o: PaRow['o'] = { maCongTrinh: p.code, tenCongTrinh: p.name };
    const nguon: PaRow['nguon'] = {};
    const put = (col: string, value: Money | null, sources: PaCellSource[]) => {
      o[col] = value;
      if (value !== null && sources.length) nguon[col] = sources;
    };

    // Phần A — thanh toán (tiền thu).
    put('ttTruoc', v('ttTruoc'), s('ttTruoc'));
    let cashYear = 0n;
    for (const m of MONTHS) {
      if (m > lastMonth) { put(cashMonthCol(m), null, []); continue; }
      cashYear += v(cashMonthCol(m));
      put(cashMonthCol(m), v(cashMonthCol(m)), s(cashMonthCol(m)));
    }
    const cashYearCols = MONTHS.filter((m) => m <= lastMonth).map(cashMonthCol);
    put('ttLuyKeNam', cashYear, s(...cashYearCols));
    put('ttTichLuy', v('ttTruoc') + cashYear, s('ttTruoc', ...cashYearCols));

    // Phần B — tạm ứng, hoàn ứng.
    put('tuTong', v('tuTong'), s('tuTong'));
    put('tuDaTruTruoc', v('tuDaTruTruoc'), s('tuDaTruTruoc'));
    let recYear = 0n;
    for (const m of MONTHS) {
      if (m > lastMonth) { put(recoveryMonthCol(m), null, []); continue; }
      recYear += v(recoveryMonthCol(m));
      put(recoveryMonthCol(m), v(recoveryMonthCol(m)), s(recoveryMonthCol(m)));
    }
    const recYearCols = MONTHS.filter((m) => m <= lastMonth).map(recoveryMonthCol);
    put('huLuyKeNam', recYear, s(...recYearCols));
    put('tuConLai', v('tuTong') - v('tuDaTruTruoc') - recYear, s('tuTong', 'tuDaTruTruoc', ...recYearCols));

    rows.push({ key: p.id, projectId: p.id, o, nguon });
  }
  return rows;
}

/** Dòng tổng cộng: cộng từng cột tiền (bigint); tháng để trống ở mọi dòng thì tổng cũng trống. */
export function totalsOf(rows: readonly PaRow[]): Record<string, bigint | null> {
  const out: Record<string, bigint | null> = {};
  for (const col of MONEY_COLUMNS) {
    let any = false;
    let sum = 0n;
    for (const row of rows) {
      const value = row.o[col];
      if (typeof value === 'bigint') { any = true; sum += value; }
    }
    out[col] = any ? sum : null;
  }
  return out;
}
