// M32-16d (docs/66 mục 7; docs/67 mục 4.5): mô hình màn hình "Nhập số liệu đầu kỳ từ tệp Excel" (nhiều dự án một lần), dùng API
// `POST /so-dau-ky/nhap-excel` và cấu hình cột `/cau-hinh/so-dau-ky-excel` của M32-16c. Máy chủ quyết quyền, kiểm số và chỉ ghi khi không
// còn dòng lỗi; ở đây chỉ dựng bảng đọc thử, bật / tắt nút ghi và kiểm sớm cấu hình cột để báo lỗi dễ hiểu.
// Vị trí cột mặc định theo cấu trúc docs/66 mục 7 — CHUA-DOI-CHIEU cho tới khi đối chiếu tệp mẫu thật của 368.
import type { OpeningKey } from './opening-model';

export type ImportRowStatus = 'GHI' | 'BO_QUA' | 'LOI';

export const IMPORT_ROW_LABELS: Record<ImportRowStatus, string> = { GHI: 'Sẽ ghi', BO_QUA: 'Bỏ qua', LOI: 'Lỗi' };
export const IMPORT_ROW_TONES: Record<ImportRowStatus, 'dat' | 'cho' | 'loi'> = { GHI: 'dat', BO_QUA: 'cho', LOI: 'loi' };

export interface ImportResultRow {
  dong: number;
  ma: string;
  duAnId: string;
  tenDuAn: string;
  soLieu: Partial<Record<OpeningKey, string>>;
  trangThai: ImportRowStatus;
  lyDo: string[];
}

export interface ImportResult {
  trangTinh: string;
  ngayChot: string;
  doiChieuMau: 'CHUA-DOI-CHIEU' | 'DA-DOI-CHIEU';
  dong: ImportResultRow[];
  khongKhop: { dong: number; ma: string }[];
  soDongGhi: number;
  soDongBoQua: number;
  loi: string[];
  daGhi: boolean;
}

/** Một dòng của bảng đọc thử: dòng dự án và dòng có mã không khớp dự án nào (máy chủ không lộ dự án ngoài phạm vi). */
export interface PreviewRow {
  key: string;
  dong: number;
  ma: string;
  duAnId: string | null;
  tenDuAn: string | null;
  soLieu: Partial<Record<OpeningKey, string>>;
  trangThai: ImportRowStatus;
  lyDo: string[];
}

export const UNMATCHED_REASON = 'Mã công trình không khớp dự án nào bạn xem được.';

/** Gộp dòng dự án và dòng mã không khớp, xếp theo số dòng trong tệp. */
export function previewRows(r: ImportResult): PreviewRow[] {
  const rows: PreviewRow[] = [
    ...r.dong.map((d) => ({ key: `d${d.dong}`, dong: d.dong, ma: d.ma, duAnId: d.duAnId, tenDuAn: d.tenDuAn, soLieu: d.soLieu, trangThai: d.trangThai, lyDo: d.lyDo })),
    ...r.khongKhop.map((k) => ({ key: `k${k.dong}`, dong: k.dong, ma: k.ma, duAnId: null, tenDuAn: null, soLieu: {}, trangThai: 'BO_QUA' as const, lyDo: [UNMATCHED_REASON] })),
  ];
  return rows.sort((a, b) => a.dong - b.dong);
}

/** Nút "Ghi" chỉ bật khi đã đọc thử, chưa ghi, không còn lỗi và có ít nhất một dòng sẽ ghi (máy chủ kiểm lại). */
export function canCommitImport(r: ImportResult | null): boolean {
  return Boolean(r && !r.daGhi && r.loi.length === 0 && !r.dong.some((d) => d.trangThai === 'LOI') && r.soDongGhi > 0);
}

/** Đếm dòng theo kết quả (dòng mã không khớp tính là bỏ qua). */
export function importCounts(r: ImportResult): Record<ImportRowStatus, number> {
  const out: Record<ImportRowStatus, number> = { GHI: 0, BO_QUA: r.khongKhop.length, LOI: 0 };
  for (const d of r.dong) out[d.trangThai] += 1;
  return out;
}

// ---------------------------------------------------------------- cấu hình vị trí cột

export const IMPORT_COLUMN_KEYS = [
  'maCongTrinh', 'slDenHetNamTruoc', 'slLuyKeNam', 'dtDenHetNamTruoc', 'dtLuyKeNam', 'duUngDauKy', 'hoanUngTrongKy', 'tamUngConLai', 'noPhieuGia', 'ghiChu',
] as const;
export type ImportColumnKey = (typeof IMPORT_COLUMN_KEYS)[number];

/** Nhãn cột theo mẫu báo cáo 368 "Danh sách dự án" (docs/66 mục 7). */
export const IMPORT_COLUMN_LABELS: Record<ImportColumnKey, string> = {
  maCongTrinh: 'Mã công trình',
  slDenHetNamTruoc: 'Sản lượng thực hiện đến hết năm trước',
  slLuyKeNam: 'Sản lượng lũy kế năm nay',
  dtDenHetNamTruoc: 'Doanh thu nghiệm thu lũy kế hết năm trước',
  dtLuyKeNam: 'Doanh thu nghiệm thu tích lũy năm nay',
  duUngDauKy: 'Dư ứng đầu kỳ',
  hoanUngTrongKy: 'Hoàn ứng trong kỳ',
  tamUngConLai: 'Tạm ứng còn lại',
  noPhieuGia: 'Nợ trên phiếu giá',
  ghiChu: 'Ghi chú',
};

export interface ImportConfig {
  trangTinh: string | null;
  dongBatDau: number;
  cot: Record<ImportColumnKey, string | null>;
  doiChieu: 'CHUA-DOI-CHIEU' | 'DA-DOI-CHIEU';
}

export interface ImportConfigDraft {
  trangTinh: string;
  dongBatDau: string;
  cot: Record<ImportColumnKey, string>;
  daDoiChieu: boolean;
}

export function configDraftOf(c: ImportConfig): ImportConfigDraft {
  return {
    trangTinh: c.trangTinh ?? '',
    dongBatDau: String(c.dongBatDau),
    cot: Object.fromEntries(IMPORT_COLUMN_KEYS.map((k) => [k, c.cot[k] ?? ''])) as Record<ImportColumnKey, string>,
    daDoiChieu: c.doiChieu === 'DA-DOI-CHIEU',
  };
}

/** Bản nháp → thân lệnh PUT. Kiểm như máy chủ: chữ cột A–ZZZ, phải có cột mã công trình, không hai trường cùng một cột. */
export function configPayload(d: ImportConfigDraft): ImportConfig {
  const start = d.dongBatDau.trim();
  if (!/^\d+$/.test(start) || Number(start) < 1 || Number(start) > 1000) throw new Error('Dòng bắt đầu đọc phải là số nguyên từ 1 đến 1000.');
  const cot = {} as Record<ImportColumnKey, string | null>;
  const used = new Map<string, ImportColumnKey>();
  for (const key of IMPORT_COLUMN_KEYS) {
    const letters = d.cot[key].trim().toUpperCase();
    if (!letters) { cot[key] = null; continue; }
    if (!/^[A-Z]{1,3}$/.test(letters)) throw new Error(`Cột "${IMPORT_COLUMN_LABELS[key]}": "${d.cot[key].trim()}" không phải chữ cột Excel (A, B, …, AA).`);
    const other = used.get(letters);
    if (other) throw new Error(`Cột ${letters} đang dùng cho cả "${IMPORT_COLUMN_LABELS[other]}" và "${IMPORT_COLUMN_LABELS[key]}".`);
    used.set(letters, key);
    cot[key] = letters;
  }
  if (!cot.maCongTrinh) throw new Error('Phải có cột mã công trình.');
  return { trangTinh: d.trangTinh.trim() || null, dongBatDau: Number(start), cot, doiChieu: d.daDoiChieu ? 'DA-DOI-CHIEU' : 'CHUA-DOI-CHIEU' };
}
