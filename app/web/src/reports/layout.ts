// M32-8b (docs/67 mục 3.5, 6.10): kiểu dữ liệu và hàm thuần cho bố cục báo cáo theo mẫu công ty.
// - Quản trị → Bố cục báo cáo: soạn tiêu đề, dòng phụ, thứ tự, ẩn cột, nhãn, nhóm tiêu đề tối đa 3 tầng, nhóm dòng, khối ký;
//   lưu qua PUT `/bao-cao/cau-hinh` trường `boCuc` (máy chủ loại mã cột lạ); xem trước bằng số liệu giả lập.
// - Trang báo cáo: bảng tiêu đề nhiều tầng như Excel cho báo cáo có `boCuc` trong kết quả chạy, nút "Xuất Excel theo mẫu".
// Giao diện KHÔNG tự tính tiền, tổng nhóm hay tổng cộng của số liệu thật: số liệu, cột che, dòng tổng đều do máy chủ trả.
// Nhãn, nhóm, khối ký riêng của 368 nằm trong cấu hình, không viết cứng ở đây.

import { ApiError } from '../api';
import type { ReportColumnDef, ReportColumnType, ReportGroupCode, ReportOutputRow, ReportRunOutput } from './model';

/** Bố cục lưu trong cấu hình `baoCao.boCuc[maBaoCao]` (khớp `LayoutInput` của máy chủ). */
export interface ReportLayout {
  tieuDe: string;
  dongPhu: string[];
  tangTieuDe: { nhan: string; gomCot: string[] }[][];
  thuTuCot: string[];
  anCot: string[];
  nhanCot: Record<string, string>;
  nhomDong: { ma: string; nhan: string; dieuKien?: string[] }[];
  khoiKy: { chucDanh: string; ghiChu: string }[];
}

export interface RegisteredReportColumn {
  ma: string;
  ten: string;
  kieu: ReportColumnType;
  donVi: string | null;
  quyenXem: string | null;
  coTong: boolean;
}

export interface RegisteredReport {
  ma: string;
  ten: string;
  nhom: ReportGroupCode;
  quyenCan: string[];
  cot: RegisteredReportColumn[];
}

/** Trả về của GET `/bao-cao/cau-hinh`. */
export interface ReportConfigView {
  hienTheoVaiTro: Record<string, string[]>;
  soDongToiDaXuatExcel: number;
  boCuc: Record<string, ReportLayout>;
  duocSua: boolean;
  baoCaoDangKy: RegisteredReport[];
}

export interface HeaderGroupRun {
  nhan: string;
  tu: number;
  den: number;
}

/** Bố cục rút gọn máy chủ gửi kèm kết quả chạy (nhóm MAU_CONG_TY hoặc báo cáo đã có bố cục lưu). */
export interface LayoutScreenView {
  tieuDe: string;
  dongPhu: string[];
  cot: { ma: string; nhan: string }[];
  tang: HeaderGroupRun[][];
  nhom: { ma: string; nhan: string | null; dongKey: string[] }[];
  khoiKy: { chucDanh: string; ghiChu: string }[];
  daCauHinh: boolean;
}

export type ReportRunWithLayout = ReportRunOutput & { boCuc?: LayoutScreenView };

export const MAX_HEADER_TIERS = 3;
export const MAX_SUB_LINES = 5;
export const MAX_SIGNERS = 6;
export const COMPANY_TEMPLATE_GROUP: ReportGroupCode = 'MAU_CONG_TY';

// ------------------------------------------------------------ Biểu mẫu soạn bố cục

export interface LayoutColumnForm {
  ma: string;
  ten: string;
  kieu: ReportColumnType;
  quyenXem: string | null;
  coTong: boolean;
  an: boolean;
  /** Nhãn riêng; để trống thì dùng tên cột gốc. */
  nhan: string;
}

export interface LayoutGroupForm {
  nhan: string;
  gomCot: string[];
}

export interface LayoutRowGroupForm {
  ma: string;
  nhan: string;
  /** Các giá trị `nhom` của dòng, cách nhau bằng dấu phẩy; trống thì dùng chính mã nhóm. */
  dieuKien: string;
}

export interface LayoutForm {
  tieuDe: string;
  /** Mỗi dòng phụ một dòng chữ. */
  dongPhu: string;
  cot: LayoutColumnForm[];
  tang: LayoutGroupForm[][];
  nhomDong: LayoutRowGroupForm[];
  khoiKy: { chucDanh: string; ghiChu: string }[];
}

/** Dựng biểu mẫu từ bố cục đã lưu (hoặc mặc định khi chưa có): cột theo `thuTuCot`, cột còn lại giữ thứ tự khai báo. */
export function layoutToForm(columns: readonly RegisteredReportColumn[], layout: ReportLayout | null | undefined): LayoutForm {
  const plan = layout ?? null;
  const rank = new Map((plan?.thuTuCot ?? []).map((ma, index) => [ma, index]));
  const hidden = new Set(plan?.anCot ?? []);
  const ordered = columns
    .map((column, index) => ({ column, index }))
    .sort((a, b) => (rank.get(a.column.ma) ?? 1000 + a.index) - (rank.get(b.column.ma) ?? 1000 + b.index))
    .map(({ column }) => ({
      ma: column.ma,
      ten: column.ten,
      kieu: column.kieu,
      quyenXem: column.quyenXem,
      coTong: column.coTong,
      an: hidden.has(column.ma),
      nhan: plan?.nhanCot[column.ma] ?? '',
    }));
  return {
    tieuDe: plan?.tieuDe ?? '',
    dongPhu: (plan?.dongPhu ?? []).join('\n'),
    cot: ordered,
    tang: (plan?.tangTieuDe ?? []).map((tier) => tier.map((group) => ({ nhan: group.nhan, gomCot: [...group.gomCot] }))),
    nhomDong: (plan?.nhomDong ?? []).map((group) => ({ ma: group.ma, nhan: group.nhan, dieuKien: (group.dieuKien ?? []).join(', ') })),
    khoiKy: (plan?.khoiKy ?? []).map((signer) => ({ ...signer })),
  };
}

/** Kiểm biểu mẫu và dựng bố cục gửi máy chủ (máy chủ vẫn kiểm lại, loại mã cột lạ). */
export function formToLayout(form: LayoutForm): { layout: ReportLayout | null; errors: string[] } {
  const errors: string[] = [];
  const tieuDe = form.tieuDe.trim();
  if (tieuDe.length > 300) errors.push('Tiêu đề tối đa 300 ký tự.');
  const dongPhu = form.dongPhu.split('\n').map((line) => line.trim()).filter(Boolean);
  if (dongPhu.length > MAX_SUB_LINES) errors.push(`Tối đa ${MAX_SUB_LINES} dòng phụ.`);
  if (dongPhu.some((line) => line.length > 300)) errors.push('Mỗi dòng phụ tối đa 300 ký tự.');
  if (form.cot.length > 0 && form.cot.every((column) => column.an)) errors.push('Phải giữ lại ít nhất một cột.');
  const nhanCot: Record<string, string> = {};
  for (const column of form.cot) {
    const nhan = column.nhan.trim();
    if (nhan.length > 200) errors.push(`Nhãn cột "${column.ten}" tối đa 200 ký tự.`);
    if (nhan && nhan !== column.ten) nhanCot[column.ma] = nhan;
  }
  if (form.tang.length > MAX_HEADER_TIERS) errors.push(`Nhóm tiêu đề tối đa ${MAX_HEADER_TIERS} tầng.`);
  const tangTieuDe = form.tang
    .map((tier, tierIndex) =>
      tier.map((group, groupIndex) => {
        const nhan = group.nhan.trim();
        if (!nhan) errors.push(`Nhóm tiêu đề số ${groupIndex + 1} ở tầng ${tierIndex + 1} chưa có nhãn.`);
        if (group.gomCot.length === 0) errors.push(`Nhóm tiêu đề "${nhan || groupIndex + 1}" ở tầng ${tierIndex + 1} chưa chọn cột nào.`);
        return { nhan, gomCot: [...new Set(group.gomCot)] };
      }),
    )
    .filter((tier) => tier.length > 0);
  for (const [tierIndex, tier] of tangTieuDe.entries()) {
    const seen = new Set<string>();
    for (const group of tier) {
      for (const ma of group.gomCot) {
        if (seen.has(ma)) {
          const column = form.cot.find((c) => c.ma === ma);
          errors.push(`Cột "${column?.ten ?? ma}" thuộc hai nhóm cùng tầng ${tierIndex + 1}.`);
        }
        seen.add(ma);
      }
    }
  }
  const codes = new Set<string>();
  const nhomDong = form.nhomDong.map((group, index) => {
    const ma = group.ma.trim();
    const nhan = group.nhan.trim();
    if (!ma) errors.push(`Nhóm dòng số ${index + 1} chưa có mã.`);
    if (!nhan) errors.push(`Nhóm dòng số ${index + 1} chưa có nhãn.`);
    if (ma && codes.has(ma)) errors.push(`Mã nhóm dòng "${ma}" bị trùng.`);
    codes.add(ma);
    const dieuKien = group.dieuKien.split(',').map((item) => item.trim()).filter(Boolean);
    return dieuKien.length ? { ma, nhan, dieuKien } : { ma, nhan };
  });
  if (form.khoiKy.length > MAX_SIGNERS) errors.push(`Khối ký tối đa ${MAX_SIGNERS} chức danh.`);
  const khoiKy = form.khoiKy.map((signer, index) => {
    const chucDanh = signer.chucDanh.trim();
    if (!chucDanh) errors.push(`Chức danh ký số ${index + 1} chưa có tên.`);
    return { chucDanh, ghiChu: signer.ghiChu.trim() };
  });
  if (errors.length) return { layout: null, errors: [...new Set(errors)] };
  return {
    layout: {
      tieuDe,
      dongPhu,
      tangTieuDe,
      thuTuCot: form.cot.map((column) => column.ma),
      anCot: form.cot.filter((column) => column.an).map((column) => column.ma),
      nhanCot,
      nhomDong,
      khoiKy,
    },
    errors: [],
  };
}

/** Đổi chỗ cột `index` lên (−1) hoặc xuống (+1); ra ngoài biên thì giữ nguyên. */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** Thân yêu cầu PUT `/bao-cao/cau-hinh`: thay bố cục của một báo cáo (null = bỏ, về bố cục mặc định), giữ nguyên bố cục báo cáo khác. */
export function layoutSavePayload(
  current: Readonly<Record<string, ReportLayout>>,
  reportCode: string,
  layout: ReportLayout | null,
): { boCuc: Record<string, ReportLayout> } {
  const boCuc: Record<string, ReportLayout> = {};
  for (const [code, value] of Object.entries(current)) if (code !== reportCode) boCuc[code] = value;
  if (layout) boCuc[reportCode] = layout;
  return { boCuc };
}

// ------------------------------------------------------------ Dựng tiêu đề nhiều tầng (dùng chung cho xem trước và trang báo cáo)

export interface HeaderCell {
  key: string;
  nhan: string;
  colSpan: number;
  rowSpan: number;
  /** Ô lá (tên cột) hay ô nhóm. */
  la: boolean;
  /** Chỉ số cột (ô lá) — để căn phải cột số. */
  cot?: number;
}

/**
 * Dựng các dòng tiêu đề: tầng nhóm trên cùng trước, dòng cuối là tên cột. Cột không thuộc nhóm nào ở tầng hiện tại và mọi tầng
 * bên dưới thì ô tên cột kéo dài xuống (rowSpan); cột chỉ trống ở tầng trên thì để ô trống. Không có tầng nhóm thì chỉ một dòng.
 */
export function buildHeaderRows(columns: readonly { ma: string; nhan: string }[], tiers: readonly HeaderGroupRun[][]): HeaderCell[][] {
  const tierCount = tiers.length;
  const covered = tiers.map((tier) => {
    const map = new Map<number, HeaderGroupRun>();
    for (const run of tier) for (let i = run.tu; i <= run.den; i += 1) map.set(i, run);
    return map;
  });
  const emittedAt = new Map<number, number>();
  const rows: HeaderCell[][] = [];
  for (let t = 0; t < tierCount; t += 1) {
    const row: HeaderCell[] = [];
    for (let c = 0; c < columns.length; c += 1) {
      if (emittedAt.has(c)) continue;
      const run = covered[t]!.get(c);
      if (run) {
        if (run.tu === c) {
          const span = Math.min(run.den, columns.length - 1) - run.tu + 1;
          row.push({ key: `t${t}-${c}`, nhan: run.nhan, colSpan: span, rowSpan: 1, la: false });
        }
        continue;
      }
      const freeBelow = covered.slice(t).every((map) => !map.has(c));
      if (freeBelow) {
        emittedAt.set(c, t);
        row.push({ key: `c-${columns[c]!.ma}`, nhan: columns[c]!.nhan, colSpan: 1, rowSpan: tierCount - t + 1, la: true, cot: c });
      } else {
        row.push({ key: `t${t}-${c}-trong`, nhan: '', colSpan: 1, rowSpan: 1, la: false });
      }
    }
    rows.push(row);
  }
  const leaf: HeaderCell[] = [];
  columns.forEach((column, c) => {
    if (!emittedAt.has(c)) leaf.push({ key: `c-${column.ma}`, nhan: column.nhan, colSpan: 1, rowSpan: 1, la: true, cot: c });
  });
  rows.push(leaf);
  return rows;
}

/** Bố cục áp lên danh sách cột (chỉ để xem trước trong Quản trị — số thật do máy chủ ráp): cột hiện theo thứ tự, nhãn, tầng nhóm co theo cột hiện. */
export function previewColumnsAndTiers(form: LayoutForm): { cot: { ma: string; nhan: string; kieu: ReportColumnType; coTong: boolean }[]; tang: HeaderGroupRun[][] } {
  const cot = form.cot.filter((column) => !column.an).map((column) => ({ ma: column.ma, nhan: column.nhan.trim() || column.ten, kieu: column.kieu, coTong: column.coTong }));
  const position = new Map(cot.map((column, index) => [column.ma, index]));
  const tang = form.tang
    .slice(0, MAX_HEADER_TIERS)
    .map((tier) =>
      tier.flatMap((group) => {
        const indexes = [...new Set(group.gomCot.map((ma) => position.get(ma)).filter((i): i is number => i !== undefined))].sort((a, b) => a - b);
        const runs: HeaderGroupRun[] = [];
        for (const index of indexes) {
          const last = runs[runs.length - 1];
          if (last && last.den === index - 1) last.den = index;
          else runs.push({ nhan: group.nhan.trim() || '(chưa đặt nhãn)', tu: index, den: index });
        }
        return runs;
      }),
    )
    .filter((tier) => tier.length > 0);
  return { cot, tang };
}

/** Giá trị giả lập cho xem trước (không phải số liệu thật; không cộng, không tính). */
const SAMPLE_VALUES: Record<ReportColumnType, readonly (string | number)[]> = {
  chu: ['Công trình giả lập A', 'Công trình giả lập B', 'Công trình giả lập C'],
  tien: ['1250000000', '830500000', '2045000000'],
  khoiLuong: ['125.5', '80.25', '310'],
  phanVan: [500, 1000, 250],
  ngay: ['2026-03-15', '2026-06-30', '2026-09-01'],
  so: [12, 5, 30],
};

export function sampleCell(kieu: ReportColumnType, rowIndex: number): string | number {
  const values = SAMPLE_VALUES[kieu];
  return values[rowIndex % values.length]!;
}

/** Thay `{nam}`, `{denNgay}` trong tiêu đề, dòng phụ bằng tham số (xem trước dùng năm, ngày giả lập). */
export function fillLayoutText(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{(nam|denNgay)\}/g, (_, key: string) => {
    const value = params[key];
    return value === undefined || value === null || value === '' ? '' : String(value);
  });
}

// ------------------------------------------------------------ Trang báo cáo

/** Có dùng bảng tiêu đề nhiều tầng không: chỉ báo cáo nhóm MAU_CONG_TY có `boCuc` trong kết quả. */
export function usesCompanyLayoutTable(output: ReportRunWithLayout | null): output is ReportRunWithLayout & { boCuc: LayoutScreenView } {
  return !!output && output.nhom === COMPANY_TEMPLATE_GROUP && !!output.boCuc;
}

/** Có hiện nút "Xuất Excel theo mẫu" không: báo cáo nhóm MAU_CONG_TY, hoặc kết quả chạy có bố cục máy chủ gửi kèm. */
export function canExportByLayout(report: { nhom: ReportGroupCode } | null, output: ReportRunWithLayout | null): boolean {
  if (!report) return false;
  if (report.nhom === COMPANY_TEMPLATE_GROUP) return true;
  return !!output && output.maBaoCao !== undefined && !!output.boCuc;
}

/** Cột của kết quả theo bố cục máy chủ (thứ tự, nhãn); cột không còn trong kết quả (đã che) bị bỏ. */
export function layoutColumns(output: ReportRunOutput, view: LayoutScreenView): ReportColumnDef[] {
  const byCode = new Map(output.cot.map((column) => [column.ma, column]));
  return view.cot
    .map((item) => {
      const def = byCode.get(item.ma);
      return def ? { ...def, ten: item.nhan } : null;
    })
    .filter((item): item is ReportColumnDef => item !== null);
}

/** Dòng theo nhóm của bố cục (giữ thứ tự máy chủ trả); khóa dòng không tìm thấy thì bỏ qua. */
export function layoutRowGroups(output: ReportRunOutput, view: LayoutScreenView): { ma: string; nhan: string | null; dong: ReportOutputRow[] }[] {
  const byKey = new Map(output.dong.map((row) => [row.key, row]));
  return view.nhom.map((group) => ({
    ma: group.ma,
    nhan: group.nhan,
    dong: group.dongKey.map((key) => byKey.get(key)).filter((row): row is ReportOutputRow => !!row),
  }));
}

/** Kết quả chạy với cột đã sắp và đổi nhãn theo bố cục (dùng cho dạng thẻ trên điện thoại). */
export function outputInLayoutOrder(output: ReportRunWithLayout): ReportRunOutput {
  if (!output.boCuc) return output;
  return { ...output, cot: layoutColumns(output, output.boCuc) };
}

const EXPORT_ERROR_TEXTS: Record<string, string> = {
  EXCEL_SO_QUA_LON: 'Có số tiền vượt giới hạn ghi chính xác của Excel nên máy chủ không xuất để tránh làm tròn sai. Hãy thu hẹp tham số (ít dự án hoặc khoảng ngày ngắn hơn).',
  EXCEL_TONG_LECH: 'Tổng theo bố cục khác tổng của báo cáo nên máy chủ không trả tệp. Hãy báo quản trị kiểm tra bố cục (nhóm dòng) của báo cáo này.',
  EXCEL_KIEM_LAI_LOI: 'Tệp Excel không qua bước kiểm lại (ô lỗi hoặc công thức sai) nên máy chủ không trả tệp hỏng. Hãy báo quản trị kèm mã lỗi.',
};

/** Thông báo lỗi khi xuất Excel theo mẫu: lỗi có mã EXCEL_* hiện kèm mã để báo quản trị. */
export function layoutExportErrorText(error: unknown): string {
  if (error instanceof ApiError && error.body && typeof error.body === 'object') {
    const body = error.body as { ma?: unknown; message?: unknown };
    const code = typeof body.ma === 'string' ? body.ma : null;
    if (code && code.startsWith('EXCEL_')) {
      const detail = typeof body.message === 'string' ? ` Chi tiết: ${body.message}` : '';
      return `Không xuất được Excel theo mẫu (mã ${code}). ${EXPORT_ERROR_TEXTS[code] ?? 'Hãy báo quản trị kèm mã lỗi.'}${detail}`;
    }
  }
  if (error instanceof Error) return error.message;
  return 'Lỗi không xác định khi xuất Excel theo mẫu.';
}
