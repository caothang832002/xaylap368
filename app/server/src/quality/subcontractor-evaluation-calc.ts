// M31-8 (docs/64 mục 3.6, 4.6; kiểm thử M31 số 8, 9, 10): đánh giá nhà thầu phụ — cấu hình và phép tính thuần (không cần cơ sở dữ liệu).
// QUY CHẾ NỘI BỘ CỦA 368, KHÔNG PHẢI QUY ĐỊNH PHÁP LUẬT: bộ mặc định do phiên tự động đặt để chạy thử (docs/64 mục 3.6), 368 sửa ở
// Quản trị → Đánh giá thầu phụ (quyền THAU_PHU_DANH_GIA_CAU_HINH). Kết quả không tự ảnh hưởng thanh toán, giữ lại, bảo lãnh hay PL-28.
// - Điểm lưu và tính theo phần trăm điểm (số nguyên): 4,25 điểm = 425; thang 1–5 = 100..500. Hệ số quy đổi cũng theo phần trăm
//   (0,25 = 25), nên điểm máy tính luôn là số nguyên đúng, không qua số thực.
// - Cấu hình có hiệu lực từ ngày (AppSetting `danhGiaThauPhu` = { phienBan: [{ phienBan, hieuLucTu, ...cấu hình }] }); bản đánh giá dùng
//   phiên bản hiệu lực tại NGÀY CUỐI KỲ và ghi số phiên bản. Chưa có phiên bản nào = bộ mặc định (phiên bản 0).
import { z } from 'zod';

export const EVAL_SETTING_KEY = 'danhGiaThauPhu';
export const EVAL_PERIODS = ['QUY', 'THANG', 'NAM'] as const;
export type EvalPeriod = (typeof EVAL_PERIODS)[number];
export const CRITERION_GROUPS = ['CHAT_LUONG', 'TIEN_DO', 'AN_TOAN', 'HO_SO', 'KHAC'] as const;
export const CRITERION_KINDS = ['TU_DONG', 'NHAP_TAY'] as const;
export const INDICATORS = ['NCR_DIEM', 'MOC_TRE_DIEM', 'AN_TOAN_DIEM'] as const;
export type IndicatorCode = (typeof INDICATORS)[number];
export const RECOMMENDATIONS = ['TIEP_TUC_HOP_TAC', 'HOP_TAC_CO_DIEU_KIEN', 'HAN_CHE', 'KHONG_HOP_TAC'] as const;

/** Các số đếm của từng chỉ số (khóa của bảng hệ số quy đổi). */
export const INDICATOR_COUNTS: Record<IndicatorCode, readonly string[]> = {
  NCR_DIEM: ['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG', 'QUA_HAN', 'TRA_LAI'],
  MOC_TRE_DIEM: ['SO_MOC_TRE', 'SO_NGAY_TRE'],
  AN_TOAN_DIEM: ['TON_TAI_AN_TOAN', 'SU_CO'],
};

export const MAX_SCORE = 500;
export const MIN_SCORE = 100;
export const WEIGHT_TOTAL = 10_000;

export interface EvalCriterion {
  ma: string;
  ten: string;
  nhom: (typeof CRITERION_GROUPS)[number];
  trongSoPhanVan: number;
  kieu: (typeof CRITERION_KINDS)[number];
  chiSo?: IndicatorCode | null;
  /** Hệ số trừ điểm (phần trăm điểm) cho mỗi đơn vị của từng số đếm; điểm = 5 − Σ hệ số × số đếm, chặn dưới 1. */
  quyDoi?: { heSo: Record<string, number> } | null;
}

export interface EvalConfig {
  ky: EvalPeriod;
  danhGiaKhiKetThuc: boolean;
  soBanGanNhat: number;
  batBuocLyDoKhiChonLoaiThap: boolean;
  tieuChi: EvalCriterion[];
  /** Bảng xếp loại: điểm từ (phần trăm điểm) — xếp loại là dòng có điểm từ lớn nhất ≤ điểm tổng. */
  xepLoai: { ten: string; tuDiem: number }[];
}

export interface EvalConfigVersion extends EvalConfig {
  phienBan: number;
  hieuLucTu: string;
}

/** Bộ mặc định (docs/64 mục 3.6) — phần mềm tự đặt để chạy thử, chưa phải quy chế của 368. */
export const DEFAULT_EVAL_CONFIG: EvalConfig = {
  ky: 'QUY',
  danhGiaKhiKetThuc: true,
  soBanGanNhat: 4,
  batBuocLyDoKhiChonLoaiThap: false,
  tieuChi: [
    { ma: 'CHAT_LUONG', ten: 'Chất lượng (NCR)', nhom: 'CHAT_LUONG', trongSoPhanVan: 3500, kieu: 'TU_DONG', chiSo: 'NCR_DIEM', quyDoi: { heSo: { NHE: 25, TRUNG_BINH: 50, NGHIEM_TRONG: 150, QUA_HAN: 50, TRA_LAI: 0 } } },
    { ma: 'TIEN_DO', ten: 'Tiến độ (mốc hợp đồng)', nhom: 'TIEN_DO', trongSoPhanVan: 3000, kieu: 'TU_DONG', chiSo: 'MOC_TRE_DIEM', quyDoi: { heSo: { SO_MOC_TRE: 50, SO_NGAY_TRE: 5 } } },
    { ma: 'AN_TOAN', ten: 'An toàn', nhom: 'AN_TOAN', trongSoPhanVan: 2000, kieu: 'TU_DONG', chiSo: 'AN_TOAN_DIEM', quyDoi: { heSo: { TON_TAI_AN_TOAN: 50, SU_CO: 100 } } },
    { ma: 'HO_SO', ten: 'Hồ sơ (đầy đủ, đúng hạn hồ sơ nghiệm thu – thanh toán)', nhom: 'HO_SO', trongSoPhanVan: 1500, kieu: 'NHAP_TAY', chiSo: null, quyDoi: null },
  ],
  xepLoai: [{ ten: 'A', tuDiem: 450 }, { ten: 'B', tuDiem: 350 }, { ten: 'C', tuDiem: 250 }, { ten: 'D', tuDiem: 0 }],
};

const zCode = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Mã tiêu chí chỉ gồm chữ không dấu, chữ số, dấu gạch ngang hoặc gạch dưới.');

const CriterionInput = z.object({
  ma: zCode,
  ten: z.string().trim().min(1, 'Tên tiêu chí không được để trống.').max(200),
  nhom: z.enum(CRITERION_GROUPS),
  trongSoPhanVan: z.number().int().min(1, 'Trọng số mỗi tiêu chí phải lớn hơn 0.').max(WEIGHT_TOTAL),
  kieu: z.enum(CRITERION_KINDS),
  chiSo: z.enum(INDICATORS).nullable().optional(),
  quyDoi: z.object({ heSo: z.record(z.string(), z.number().int().min(0, 'Hệ số quy đổi không âm.').max(MAX_SCORE)) }).nullable().optional(),
}).strict();

export const EvalConfigInput = z.object({
  ky: z.enum(EVAL_PERIODS),
  danhGiaKhiKetThuc: z.boolean(),
  soBanGanNhat: z.number().int().min(1, 'Số bản gần nhất ít nhất là 1.').max(20),
  batBuocLyDoKhiChonLoaiThap: z.boolean(),
  tieuChi: z.array(CriterionInput).min(1, 'Cần ít nhất một tiêu chí.').max(20),
  xepLoai: z.array(z.object({ ten: z.string().trim().min(1).max(20), tuDiem: z.number().int().min(0).max(MAX_SCORE) }).strict()).min(1, 'Cần ít nhất một xếp loại.').max(10),
}).strict().superRefine((c, ctx) => {
  for (const p of evalConfigProblems(c as EvalConfig)) ctx.addIssue({ code: 'custom', message: p });
});

/** Các lỗi của một cấu hình (trọng số tổng 10.000, mã không trùng, tiêu chí tự động có chỉ số và hệ số đúng khóa, bảng xếp loại). */
export function evalConfigProblems(c: EvalConfig): string[] {
  const out: string[] = [];
  const total = c.tieuChi.reduce((s, t) => s + t.trongSoPhanVan, 0);
  if (total !== WEIGHT_TOTAL) out.push(`Tổng trọng số phải bằng 10.000 phần vạn (100%), hiện là ${total}.`);
  if (new Set(c.tieuChi.map((t) => t.ma.toUpperCase())).size !== c.tieuChi.length) out.push('Mã các tiêu chí không được trùng nhau.');
  for (const t of c.tieuChi) {
    if (t.kieu === 'TU_DONG') {
      if (!t.chiSo) { out.push(`Tiêu chí tự động "${t.ten}" phải chọn mã chỉ số.`); continue; }
      const allowed = INDICATOR_COUNTS[t.chiSo];
      const keys = Object.keys(t.quyDoi?.heSo ?? {});
      const unknown = keys.filter((k) => !allowed.includes(k));
      if (unknown.length) out.push(`Bảng quy đổi của "${t.ten}" có số đếm không thuộc chỉ số ${t.chiSo}: ${unknown.join(', ')}.`);
    } else if (t.chiSo) out.push(`Tiêu chí nhập tay "${t.ten}" không có mã chỉ số.`);
  }
  if (new Set(c.xepLoai.map((x) => x.ten.toUpperCase())).size !== c.xepLoai.length) out.push('Tên các xếp loại không được trùng nhau.');
  if (new Set(c.xepLoai.map((x) => x.tuDiem)).size !== c.xepLoai.length) out.push('Điểm từ của các xếp loại không được trùng nhau.');
  if (c.xepLoai.length && Math.min(...c.xepLoai.map((x) => x.tuDiem)) > MIN_SCORE) out.push('Xếp loại thấp nhất phải có điểm từ không quá 1,00 để mọi điểm đều có xếp loại.');
  return out;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const freshDefault = (): EvalConfig => JSON.parse(JSON.stringify(DEFAULT_EVAL_CONFIG)) as EvalConfig;

/** Đọc danh sách phiên bản đã lưu (bỏ phiên bản sai dạng), xếp theo ngày hiệu lực rồi số phiên bản. */
export function evalConfigVersions(value: unknown): EvalConfigVersion[] {
  const list = typeof value === 'object' && value !== null && Array.isArray((value as { phienBan?: unknown }).phienBan) ? (value as { phienBan: unknown[] }).phienBan : [];
  const out: EvalConfigVersion[] = [];
  for (const raw of list) {
    if (typeof raw !== 'object' || raw === null) continue;
    const { phienBan, hieuLucTu, ...rest } = raw as Record<string, unknown>;
    if (typeof phienBan !== 'number' || !Number.isInteger(phienBan) || phienBan < 1 || typeof hieuLucTu !== 'string' || !ISO_DAY.test(hieuLucTu)) continue;
    const parsed = EvalConfigInput.safeParse(rest);
    if (parsed.success) out.push({ ...(parsed.data as EvalConfig), phienBan, hieuLucTu });
  }
  return out.sort((a, b) => a.hieuLucTu.localeCompare(b.hieuLucTu) || a.phienBan - b.phienBan);
}

/** Phiên bản hiệu lực tại ngày `day` (YYYY-MM-DD): phiên bản có ngày hiệu lực lớn nhất ≤ ngày đó (cùng ngày lấy số lớn hơn). */
export function evalConfigAt(value: unknown, day: string): EvalConfigVersion {
  let found: EvalConfigVersion | null = null;
  for (const v of evalConfigVersions(value)) if (v.hieuLucTu <= day) found = v;
  return found ?? { ...freshDefault(), phienBan: 0, hieuLucTu: '2000-01-01' };
}

/** Phiên bản theo số (bản đánh giá ghi số phiên bản đã dùng); 0 hoặc không tìm thấy = bộ mặc định. */
export function evalConfigByVersion(value: unknown, version: number): EvalConfigVersion {
  return evalConfigVersions(value).find((v) => v.phienBan === version) ?? { ...freshDefault(), phienBan: 0, hieuLucTu: '2000-01-01' };
}

// ------------------------------------------------------------------ kỳ đánh giá

const pad = (n: number) => String(n).padStart(2, '0');
const utcDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const iso = (d: Date) => d.toISOString().slice(0, 10);

export interface EvalPeriodRange { label: string; from: Date; to: Date }

/** Kỳ chứa ngày `day` (YYYY-MM-DD). */
export function periodContaining(kind: EvalPeriod, day: string): EvalPeriodRange {
  const [y, m] = day.split('-').map(Number) as [number, number];
  if (kind === 'NAM') return { label: String(y), from: utcDay(y, 1, 1), to: utcDay(y, 12, 31) };
  if (kind === 'THANG') return { label: `${y}-${pad(m)}`, from: utcDay(y, m, 1), to: utcDay(y, m + 1, 0) };
  const q = Math.floor((m - 1) / 3) + 1;
  return { label: `${y}-Q${q}`, from: utcDay(y, q * 3 - 2, 1), to: utcDay(y, q * 3 + 1, 0) };
}

/** Kỳ vừa qua (liền trước kỳ chứa ngày `day`) — tiến trình đầu kỳ sinh nháp cho kỳ này. */
export function previousPeriod(kind: EvalPeriod, day: string): EvalPeriodRange {
  const cur = periodContaining(kind, day);
  return periodContaining(kind, iso(new Date(cur.from.getTime() - 86_400_000)));
}

/** Đọc nhãn kỳ ("2026-Q4", "2026-11", "2026") theo đúng loại kỳ; sai dạng → null. */
export function periodFromLabel(kind: EvalPeriod, label: string): EvalPeriodRange | null {
  const m = kind === 'NAM' ? /^(\d{4})$/.exec(label) : kind === 'THANG' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(label) : /^(\d{4})-Q([1-4])$/.exec(label);
  if (!m) return null;
  const y = Number(m[1]);
  if (kind === 'NAM') return periodContaining(kind, `${y}-01-01`);
  if (kind === 'THANG') return periodContaining(kind, `${y}-${m[2]}-01`);
  return periodContaining(kind, `${y}-${pad(Number(m[2]) * 3)}-01`);
}

// ------------------------------------------------------------------ điểm

/** Điểm máy tính của tiêu chí tự động: 5 − Σ hệ số × số đếm, chặn dưới 1 (phần trăm điểm). */
export function indicatorScore(counts: Record<string, number>, heSo: Record<string, number>): number {
  const minus = Object.entries(heSo).reduce((s, [k, coef]) => s + coef * (counts[k] ?? 0), 0);
  return Math.max(MIN_SCORE, MAX_SCORE - minus);
}

/**
 * Chia lại trọng số khi có tiêu chí "chưa có số liệu" (docs/64 mục 4.6): trọng số của tiêu chí bị bỏ chia cho các tiêu chí còn lại theo
 * tỷ lệ trọng số của chúng, làm tròn phần vạn (nửa lên), phần dư cộng vào tiêu chí có trọng số lớn nhất (trùng thì tiêu chí đứng trước).
 * Tiêu chí bị bỏ nhận 0. Không còn tiêu chí nào thì mọi trọng số là 0.
 */
export function redistributeWeights(lines: readonly { weight: number; excluded: boolean }[]): number[] {
  const kept = lines.reduce((s, l) => s + (l.excluded ? 0 : l.weight), 0);
  const total = lines.reduce((s, l) => s + l.weight, 0);
  if (kept <= 0) return lines.map(() => 0);
  if (kept === total) return lines.map((l) => l.weight);
  const used = lines.map((l) => (l.excluded ? 0 : Math.floor((l.weight * total * 2 + kept) / (kept * 2))));
  const diff = total - used.reduce((s, w) => s + w, 0);
  if (diff !== 0) {
    let idx = -1;
    lines.forEach((l, i) => { if (!l.excluded && (idx < 0 || l.weight > lines[idx]!.weight)) idx = i; });
    used[idx] = used[idx]! + diff;
  }
  return used;
}

/** Điểm tổng = Σ (điểm dòng × trọng số dùng) ÷ 10.000, làm tròn 2 chữ số, nửa lên (phần trăm điểm). */
export function totalScore(lines: readonly { score: number; weight: number }[]): number {
  const sum = lines.reduce((s, l) => s + l.score * l.weight, 0);
  return Math.floor((sum + WEIGHT_TOTAL / 2) / WEIGHT_TOTAL);
}

/** Xếp loại: dòng có điểm từ lớn nhất ≤ điểm tổng. */
export function gradeOf(table: readonly { ten: string; tuDiem: number }[], score: number): string | null {
  const sorted = [...table].sort((a, b) => b.tuDiem - a.tuDiem);
  return sorted.find((g) => score >= g.tuDiem)?.ten ?? null;
}

/** Xếp loại thấp nhất của bảng (dùng cho cảnh báo khi chọn thầu phụ). */
export function lowestGrade(table: readonly { ten: string; tuDiem: number }[]): string | null {
  return table.length ? [...table].sort((a, b) => a.tuDiem - b.tuDiem)[0]!.ten : null;
}

/** Điểm dòng dùng để tính: điểm điều chỉnh nếu có, ngược lại điểm máy tính (tự động) hoặc điểm nhập tay. */
export function lineScore(l: { kind: string; computed: number | null; adjusted: number | null; manual: number | null }): number | null {
  if (l.adjusted !== null) return l.adjusted;
  return l.kind === 'TU_DONG' ? l.computed : l.manual;
}

/** Điểm của đối tác = trung bình điểm tổng của N bản đã duyệt gần nhất, làm tròn 2 chữ số nửa lên. */
export function partnerAverage(scores: readonly number[]): number | null {
  if (!scores.length) return null;
  const sum = scores.reduce((s, x) => s + x, 0);
  return Math.floor((sum * 2 + scores.length) / (scores.length * 2));
}

/** Đổi điểm phần trăm sang chuỗi hiển thị "4,25". */
export const scoreText = (h: number | null) => (h === null ? null : `${Math.floor(h / 100)},${pad(h % 100)}`);

/** Đọc điểm nhập dạng "4.25" / "4,25" / 4 (thang 1–5) → phần trăm điểm; sai dạng hoặc ngoài thang → null. */
export function parseScore(v: string | number): number | null {
  const s = String(v).trim().replace(',', '.');
  const m = /^(\d)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return h >= MIN_SCORE && h <= MAX_SCORE ? h : null;
}
