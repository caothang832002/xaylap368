// M32-16c (docs/66 mục 7; docs/67 mục 4.5): nhập số liệu đầu kỳ từ tệp Excel theo mẫu báo cáo 368 "Danh sách dự án" — phần tính thuần.
// - Vị trí cột là CẤU HÌNH (`soDauKyExcel`), không viết cứng: mặc định theo cấu trúc bảng ghi ở docs/66 mục 7 (TT, tên, mã công trình,
//   chủ đầu tư, ngày bắt đầu, ngày kết thúc, giá trị hợp đồng, 3 cột sản lượng, 3 cột doanh thu, 3 cột tạm ứng, còn lại chưa thi công,
//   dở dang, nợ phiếu giá, khấu trừ khác, ghi chú, tỷ lệ BHQT). Docs/66 chỉ ghi cấu trúc, chưa có tệp mẫu thật của 368 nên mặc định ghi
//   `CHUA-DOI-CHIEU` cho tới khi đối chiếu (CLAUDE.md: không tự đặt biểu mẫu theo trí nhớ).
// - Chỉ nhận dòng có mã công trình KHỚP mã dự án (không phân biệt hoa thường, bỏ khoảng trắng hai đầu); dòng không có mã (tiêu đề, dòng
//   tổng nhóm "Các công trình đang thi công", dòng trống) và ô mã là chữ có khoảng trắng (tiêu đề cột) bị bỏ qua lặng lẽ; mã không khớp
//   dự án nào mình thấy thì báo "bỏ qua".
// - Quy đổi cột → số đầu kỳ (phiên tự động quyết, ghi ở docs/01 dòng M32-16c):
//   · sản lượng: "thực hiện đến hết năm trước" → slDenHetNamTruoc, "lũy kế năm nay" → slLuyKeNam (cột "tích lũy" là tổng, không nhập);
//   · doanh thu: "lũy kế hết năm trước" → dtDenHetNamTruoc, "tích lũy năm nay" → dtLuyKeNam;
//   · tạm ứng: "dư ứng đầu kỳ" (số ròng) → tuNhanTruocNam, tuHoanTruocNam = 0 (màn hình hiện "Dư ứng đầu năm" = nhận − hoàn, đúng
//     bằng số trong tệp); "hoàn ứng trong kỳ" → huTrongNam; tuNhanTrongNam = "còn lại" − "dư ứng đầu kỳ" + "hoàn ứng trong kỳ" (trống
//     "còn lại" thì 0; ra số âm là lỗi dòng);
//   · "nợ trên phiếu giá" → noPhieuGia; "ghi chú" → ghiChu.
//   · Trường không có trong mẫu (tổng tạm ứng theo hợp đồng, thanh toán lũy kế): giữ số của bản nháp đang có, chưa có bản thì 0 —
//     kế toán nhập thêm ở màn hình Số liệu đầu kỳ của dự án.
// - Ô tiền: số nguyên đồng. Ô số có phần lẻ (công thức Excel) làm tròn nửa lên ra đồng (làm tròn một lần, tại ô); chữ thì đọc kiểu
//   Việt Nam (dấu chấm phân nghìn). Ô trống = 0.
import type { CellValue } from '../boq/readers/types.js';
import { parseMoneyText, type Money } from '../money/money.js';
import type { OpeningApiKey } from './opening-balance-calc.js';

export const OPENING_IMPORT_SETTING_KEY = 'soDauKyExcel';

/** Trường đọc từ tệp (khóa cấu hình cột). */
export const IMPORT_COLUMN_KEYS = [
  'maCongTrinh', 'slDenHetNamTruoc', 'slLuyKeNam', 'dtDenHetNamTruoc', 'dtLuyKeNam', 'duUngDauKy', 'hoanUngTrongKy', 'tamUngConLai', 'noPhieuGia', 'ghiChu',
] as const;
export type ImportColumnKey = (typeof IMPORT_COLUMN_KEYS)[number];

export interface OpeningImportConfig {
  /** Tên trang tính; null = trang tính đầu tiên có ít nhất một mã công trình khớp. */
  trangTinh: string | null;
  /** Dòng Excel (đánh số từ 1) bắt đầu đọc. */
  dongBatDau: number;
  /** Chữ cột Excel (A, B, …, AA) của từng trường; null = mẫu không có cột này. maCongTrinh bắt buộc. */
  cot: Record<ImportColumnKey, string | null>;
  /** Trạng thái đối chiếu với tệp mẫu thật của 368. */
  doiChieu: 'CHUA-DOI-CHIEU' | 'DA-DOI-CHIEU';
}

/** Mặc định theo thứ tự cột ở docs/66 mục 7 — CHUA-DOI-CHIEU. */
export const DEFAULT_OPENING_IMPORT_CONFIG: OpeningImportConfig = {
  trangTinh: null,
  dongBatDau: 1,
  cot: {
    maCongTrinh: 'C', slDenHetNamTruoc: 'H', slLuyKeNam: 'I', dtDenHetNamTruoc: 'K', dtLuyKeNam: 'L',
    duUngDauKy: 'N', hoanUngTrongKy: 'O', tamUngConLai: 'P', noPhieuGia: 'S', ghiChu: 'U',
  },
  doiChieu: 'CHUA-DOI-CHIEU',
};

/** Chữ cột Excel → chỉ số (từ 0). Sai dạng → -1. */
export function columnIndex(letters: string): number {
  const t = letters.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(t)) return -1;
  let n = 0;
  for (const ch of t) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Đọc cấu hình đã lưu (thiếu trường thì lấy mặc định). */
export function openingImportConfigOf(value: unknown): OpeningImportConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<OpeningImportConfig>;
  return {
    trangTinh: typeof v.trangTinh === 'string' && v.trangTinh.trim() ? v.trangTinh.trim() : null,
    dongBatDau: Number.isInteger(v.dongBatDau) && (v.dongBatDau as number) >= 1 ? (v.dongBatDau as number) : DEFAULT_OPENING_IMPORT_CONFIG.dongBatDau,
    cot: { ...DEFAULT_OPENING_IMPORT_CONFIG.cot, ...(v.cot ?? {}) },
    doiChieu: v.doiChieu === 'DA-DOI-CHIEU' ? 'DA-DOI-CHIEU' : 'CHUA-DOI-CHIEU',
  };
}

/** Kiểm cấu hình: chữ cột hợp lệ, có cột mã công trình, không hai trường cùng một cột. Trả danh sách lỗi (rỗng = hợp lệ). */
export function validateImportConfig(c: OpeningImportConfig): string[] {
  const problems: string[] = [];
  if (!c.cot.maCongTrinh) problems.push('Phải có cột mã công trình.');
  const used = new Map<number, string>();
  for (const key of IMPORT_COLUMN_KEYS) {
    const letters = c.cot[key];
    if (letters === null || letters === undefined) continue;
    const idx = columnIndex(letters);
    if (idx < 0) {
      problems.push(`Cột của "${key}" phải là chữ cột Excel (A, B, …, AA), đang là "${letters}".`);
      continue;
    }
    const other = used.get(idx);
    if (other) problems.push(`"${key}" và "${other}" cùng cột ${letters.toUpperCase()}.`);
    used.set(idx, key);
  }
  return problems;
}

/** Ô tiền → số nguyên đồng. Trống → 0. Số có phần lẻ → làm tròn nửa lên (một lần, tại ô). Không đọc được → null. */
export function importMoney(value: CellValue | undefined): Money | null {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return null;
    // Làm tròn nửa lên theo trị tuyệt đối (−0,5 → −1); dấu giữ nguyên.
    const r = Math.sign(value) * Math.round(Math.abs(value));
    return BigInt(r === 0 ? 0 : r);
  }
  const t = value.trim();
  if (t === '' || t === '-') return 0n;
  return parseMoneyText(t);
}

const cellText = (v: CellValue | undefined) => (v === null || v === undefined ? '' : String(v).trim());

export interface ImportedRow {
  /** Số dòng Excel (từ 1). */
  dong: number;
  ma: string;
  soLieu: Partial<Record<OpeningApiKey, Money>>;
  ghiChu: string | null;
  loi: string[];
}

const MONEY_COLUMNS: Exclude<ImportColumnKey, 'maCongTrinh' | 'ghiChu'>[] = [
  'slDenHetNamTruoc', 'slLuyKeNam', 'dtDenHetNamTruoc', 'dtLuyKeNam', 'duUngDauKy', 'hoanUngTrongKy', 'tamUngConLai', 'noPhieuGia',
];

const COLUMN_LABELS: Record<ImportColumnKey, string> = {
  maCongTrinh: 'mã công trình', slDenHetNamTruoc: 'sản lượng đến hết năm trước', slLuyKeNam: 'sản lượng lũy kế năm nay',
  dtDenHetNamTruoc: 'doanh thu lũy kế hết năm trước', dtLuyKeNam: 'doanh thu tích lũy năm nay', duUngDauKy: 'dư ứng đầu kỳ',
  hoanUngTrongKy: 'hoàn ứng trong kỳ', tamUngConLai: 'tạm ứng còn lại', noPhieuGia: 'nợ trên phiếu giá', ghiChu: 'ghi chú',
};

/**
 * Đọc các dòng có mã công trình nằm trong `knownCodes` (mã đã chuẩn hóa chữ hoa). Dòng có mã không khớp trả về ở `khongKhop`.
 * Không kiểm quyền, trạng thái bản ghi — bộ điều khiển làm.
 */
export function readOpeningRows(rows: readonly CellValue[][], c: OpeningImportConfig, knownCodes: ReadonlySet<string>): { dong: ImportedRow[]; khongKhop: { dong: number; ma: string }[] } {
  const col = Object.fromEntries(IMPORT_COLUMN_KEYS.map((k) => [k, c.cot[k] ? columnIndex(c.cot[k]!) : -1])) as Record<ImportColumnKey, number>;
  const out: ImportedRow[] = [];
  const unmatched: { dong: number; ma: string }[] = [];
  for (let i = Math.max(0, c.dongBatDau - 1); i < rows.length; i++) {
    const cells = rows[i] ?? [];
    const ma = cellText(cells[col.maCongTrinh]);
    if (!ma) continue; // tiêu đề nhiều tầng, dòng tổng nhóm, dòng trống
    if (!knownCodes.has(ma.toUpperCase())) {
      // Chữ có khoảng trắng ("Mã công trình", "Cộng") là tiêu đề, nhãn — bỏ lặng lẽ; còn lại là mã không khớp, báo "bỏ qua".
      if (!/\s/.test(ma)) unmatched.push({ dong: i + 1, ma });
      continue;
    }
    const loi: string[] = [];
    const v: Partial<Record<ImportColumnKey, Money>> = {};
    for (const key of MONEY_COLUMNS) {
      if (col[key] < 0) continue;
      const m = importMoney(cells[col[key]]);
      if (m === null) loi.push(`Ô ${c.cot[key]!.toUpperCase()}${i + 1} (${COLUMN_LABELS[key]}) "${cellText(cells[col[key]])}" không phải số tiền.`);
      else v[key] = m;
    }
    const soLieu: Partial<Record<OpeningApiKey, Money>> = {};
    if (v.slDenHetNamTruoc !== undefined) soLieu.slDenHetNamTruoc = v.slDenHetNamTruoc;
    if (v.slLuyKeNam !== undefined) soLieu.slLuyKeNam = v.slLuyKeNam;
    if (v.dtDenHetNamTruoc !== undefined) soLieu.dtDenHetNamTruoc = v.dtDenHetNamTruoc;
    if (v.dtLuyKeNam !== undefined) soLieu.dtLuyKeNam = v.dtLuyKeNam;
    if (v.noPhieuGia !== undefined) soLieu.noPhieuGia = v.noPhieuGia;
    if (v.duUngDauKy !== undefined) {
      soLieu.tuNhanTruocNam = v.duUngDauKy;
      soLieu.tuHoanTruocNam = 0n;
    }
    if (v.hoanUngTrongKy !== undefined) soLieu.huTrongNam = v.hoanUngTrongKy;
    if (col.tamUngConLai >= 0 && v.tamUngConLai !== undefined) {
      const received = cellText(cells[col.tamUngConLai]) === '' ? 0n : v.tamUngConLai - (v.duUngDauKy ?? 0n) + (v.hoanUngTrongKy ?? 0n);
      if (received < 0n) loi.push('Tạm ứng còn lại nhỏ hơn dư ứng đầu kỳ trừ hoàn ứng trong kỳ — số tạm ứng trong tệp không khớp nhau.');
      else soLieu.tuNhanTrongNam = received;
    }
    const note = col.ghiChu >= 0 ? cellText(cells[col.ghiChu]) : '';
    out.push({ dong: i + 1, ma, soLieu, ghiChu: note ? note.slice(0, 2000) : null, loi });
  }
  return { dong: out, khongKhop: unmatched };
}

/** Chọn trang tính: theo tên cấu hình, hoặc trang đầu tiên có mã công trình khớp. */
export function pickSheet<S extends { name: string; rows: CellValue[][] }>(sheets: readonly S[], c: OpeningImportConfig, knownCodes: ReadonlySet<string>): S | null {
  if (c.trangTinh) return sheets.find((s) => s.name.trim().toLowerCase() === c.trangTinh!.toLowerCase()) ?? null;
  const idx = c.cot.maCongTrinh ? columnIndex(c.cot.maCongTrinh) : -1;
  if (idx < 0) return null;
  return sheets.find((s) => s.rows.some((r) => knownCodes.has(cellText(r[idx]).toUpperCase()))) ?? null;
}
