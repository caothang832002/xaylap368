// M32-8 (docs/67 mục 3.5, 4.6): bố cục Excel của báo cáo dựng sẵn — cấu hình `baoCao.boCuc[maBaoCao]`.
// Bố cục chỉ đổi cách trình bày (tiêu đề, thứ tự, ẩn cột, nhãn, nhóm tiêu đề nhiều tầng, nhóm dòng, khối ký); KHÔNG đổi số liệu
// và KHÔNG mở cột bị che theo quyền: cột che đã bị loại khỏi `result.cot` từ tầng truy vấn, bố cục chỉ sắp xếp những cột còn lại.
// Mọi giá trị riêng của 368 (nhãn, nhóm, khối ký) nằm trong cấu hình, không viết cứng ở đây.
import { z } from 'zod';
import type { ReportColumnDef, ReportRunOutput } from './report-types.js';

const code = z.string().trim().min(1).max(80);
const label = z.string().trim().min(1).max(200);

export const LayoutInput = z.object({
  /** Tiêu đề; `{nam}`, `{denNgay}` thay bằng tham số cùng tên của lần chạy. */
  tieuDe: z.string().trim().max(300).default(''),
  dongPhu: z.array(z.string().trim().max(300)).max(5).default([]),
  /** Tối đa 3 tầng nhóm tiêu đề, tầng trên cùng trước. */
  tangTieuDe: z.array(z.array(z.object({ nhan: label, gomCot: z.array(code).max(100) })).max(50)).max(3).default([]),
  thuTuCot: z.array(code).max(200).default([]),
  anCot: z.array(code).max(200).default([]),
  nhanCot: z.record(code, label).default({}),
  /** Nhóm dòng: dòng có `nhom` thuộc `dieuKien` (mặc định chính `ma`) vào nhóm này; còn lại vào nhóm "Khác". */
  nhomDong: z.array(z.object({ ma: code, nhan: label, dieuKien: z.array(z.string().max(200)).max(50).optional() })).max(50).default([]),
  khoiKy: z.array(z.object({ chucDanh: label, ghiChu: z.string().trim().max(200).default('') })).max(6).default([]),
});

export type ReportLayout = z.infer<typeof LayoutInput>;

export const EMPTY_LAYOUT: ReportLayout = { tieuDe: '', dongPhu: [], tangTieuDe: [], thuTuCot: [], anCot: [], nhanCot: {}, nhomDong: [], khoiKy: [] };

/** Bỏ mã cột lạ (không có trong khai báo báo cáo) khỏi bố cục; nhóm tiêu đề không còn cột thì bỏ; tầng rỗng thì bỏ. */
export function sanitizeLayout(layout: ReportLayout, columnCodes: readonly string[]): ReportLayout {
  const known = new Set(columnCodes);
  const keep = (list: readonly string[]) => [...new Set(list.filter((item) => known.has(item)))];
  return {
    ...layout,
    thuTuCot: keep(layout.thuTuCot),
    anCot: keep(layout.anCot),
    nhanCot: Object.fromEntries(Object.entries(layout.nhanCot).filter(([key]) => known.has(key))),
    tangTieuDe: layout.tangTieuDe
      .map((tier) => tier.map((group) => ({ ...group, gomCot: keep(group.gomCot) })).filter((group) => group.gomCot.length > 0))
      .filter((tier) => tier.length > 0),
  };
}

/** Đọc bố cục đã lưu (bỏ bản hỏng thay vì làm hỏng tệp xuất). */
export function parseLayout(raw: unknown): ReportLayout | null {
  const parsed = LayoutInput.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export interface LayoutColumn extends ReportColumnDef {
  /** Nhãn hiển thị (theo `nhanCot` nếu có). */
  nhan: string;
}

export interface HeaderGroupRun {
  nhan: string;
  /** Chỉ số cột đầu và cuối (tính từ 0) trong danh sách cột đã sắp — một nhóm có cột không liền nhau thì tách thành nhiều đoạn. */
  tu: number;
  den: number;
}

export interface RowGroup {
  ma: string;
  /** null = không có dòng tiêu đề nhóm (báo cáo không chia nhóm). */
  nhan: string | null;
  dong: ReportRunOutput['dong'];
}

export interface ResolvedLayout {
  tieuDe: string;
  dongPhu: string[];
  cot: LayoutColumn[];
  /** Mỗi tầng: các đoạn nhóm tiêu đề (đã co theo cột còn lại). */
  tang: HeaderGroupRun[][];
  nhom: RowGroup[];
  khoiKy: ReportLayout['khoiKy'];
}

function fill(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{(nam|denNgay)\}/g, (_, key: string) => {
    const value = params[key];
    return value === undefined || value === null || value === '' ? '' : String(value);
  });
}

/** Ráp bố cục với kết quả đã che theo quyền: cột che (không có trong `result.cot`) bị loại, nhóm tiêu đề co lại, nhóm mất hết cột thì bỏ. */
export function resolveLayout(result: ReportRunOutput, layout: ReportLayout | null): ResolvedLayout {
  const plan = layout ?? EMPTY_LAYOUT;
  const hidden = new Set(plan.anCot);
  const visible = result.cot.filter((column) => !hidden.has(column.ma));
  const rank = new Map(plan.thuTuCot.map((item, index) => [item, index]));
  const ordered = visible
    .map((column, index) => ({ column, index }))
    .sort((a, b) => (rank.get(a.column.ma) ?? plan.thuTuCot.length + a.index) - (rank.get(b.column.ma) ?? plan.thuTuCot.length + b.index))
    .map(({ column }) => ({ ...column, nhan: plan.nhanCot[column.ma] ?? column.ten }));
  const position = new Map(ordered.map((column, index) => [column.ma, index]));

  const tang = plan.tangTieuDe
    .map((tier) => tier.flatMap((group) => {
      const indexes = [...new Set(group.gomCot.map((item) => position.get(item)).filter((item): item is number => item !== undefined))].sort((a, b) => a - b);
      const runs: HeaderGroupRun[] = [];
      for (const index of indexes) {
        const last = runs[runs.length - 1];
        if (last && last.den === index - 1) last.den = index;
        else runs.push({ nhan: group.nhan, tu: index, den: index });
      }
      return runs;
    }))
    .filter((tier) => tier.length > 0);

  let nhom: RowGroup[];
  if (plan.nhomDong.length) {
    const groups: RowGroup[] = plan.nhomDong.map((group) => ({ ma: group.ma, nhan: group.nhan, dong: [] }));
    const other: RowGroup = { ma: '__KHAC__', nhan: 'Khác', dong: [] };
    for (const row of result.dong) {
      const index = plan.nhomDong.findIndex((group) => (group.dieuKien ?? [group.ma]).includes(row.nhom ?? ''));
      (index >= 0 ? groups[index]! : other).dong.push(row);
    }
    nhom = other.dong.length ? [...groups, other] : groups;
  } else {
    const byName = new Map<string, RowGroup>();
    for (const row of result.dong) {
      const key = row.nhom ?? '';
      if (!byName.has(key)) byName.set(key, { ma: key, nhan: row.nhom, dong: [] });
      byName.get(key)!.dong.push(row);
    }
    nhom = [...byName.values()];
    if (nhom.length === 1 && nhom[0]!.nhan === null) nhom = [{ ...nhom[0]!, nhan: null }];
    if (nhom.length === 0) nhom = [{ ma: '', nhan: null, dong: [] }];
  }

  return {
    tieuDe: fill(plan.tieuDe, result.thamSo) || `${result.tenBaoCao} (${result.maBaoCao})`,
    dongPhu: plan.dongPhu.map((line) => fill(line, result.thamSo)).filter(Boolean),
    cot: ordered,
    tang,
    nhom,
    khoiKy: plan.khoiKy,
  };
}

// ---------------------------------------------------------------- M32-8b (docs/67 mục 6.10): bố cục cho bảng trên màn hình

/** Bố cục rút gọn gửi kèm kết quả chạy báo cáo để màn hình dựng bảng tiêu đề nhiều tầng như Excel (không lặp lại số liệu dòng). */
export interface LayoutScreenView {
  tieuDe: string;
  dongPhu: string[];
  /** Mã cột đã sắp theo bố cục, chỉ gồm cột còn lại sau khi che theo quyền và ẩn theo bố cục. */
  cot: { ma: string; nhan: string }[];
  tang: HeaderGroupRun[][];
  /** Nhóm dòng theo bố cục; `dongKey` trỏ tới `result.dong[].key`. */
  nhom: { ma: string; nhan: string | null; dongKey: string[] }[];
  khoiKy: ReportLayout['khoiKy'];
  /** true khi đã có bố cục lưu trong cấu hình, false khi dùng bố cục mặc định. */
  daCauHinh: boolean;
}

export function layoutScreenView(result: ReportRunOutput, layout: ReportLayout | null): LayoutScreenView {
  const resolved = resolveLayout(result, layout);
  return {
    tieuDe: resolved.tieuDe,
    dongPhu: resolved.dongPhu,
    cot: resolved.cot.map((column) => ({ ma: column.ma, nhan: column.nhan })),
    tang: resolved.tang,
    nhom: resolved.nhom.map((group) => ({ ma: group.ma, nhan: group.nhan, dongKey: group.dong.map((item) => item.key) })),
    khoiKy: resolved.khoiKy,
    daCauHinh: layout !== null,
  };
}

/**
 * Báo cáo nhóm "Báo cáo theo mẫu công ty" (MAU_CONG_TY) hoặc báo cáo đã có bố cục lưu: kết quả chạy kèm `boCuc` để màn hình
 * hiện bảng tiêu đề nhiều tầng và nút "Xuất Excel theo mẫu". Báo cáo khác trả nguyên kết quả (không đổi hình dạng API cũ).
 */
export function attachScreenLayout<T extends ReportRunOutput>(
  result: T,
  reportGroup: string,
  layout: ReportLayout | null,
): T | (T & { boCuc: LayoutScreenView }) {
  if (reportGroup !== 'MAU_CONG_TY' && layout === null) return result;
  return { ...result, boCuc: layoutScreenView(result, layout) };
}
