// M18-2 (docs/51 mục M18.6): mô hình màn hình Chỉ tiêu — kiểu dữ liệu theo API /chi-tieu/*, cách hiện giá trị theo đơn vị, thanh tiến độ
// theo điểm, xếp hạng trong kỳ và chuỗi xu hướng 6 kỳ. Mọi số đều do máy chủ tính; ở đây chỉ định dạng và sắp xếp để hiện.
import type { Tone } from '../components/ui';

export type KpiTab = 'bo' | 'mau' | 'thu-vien';
export const KPI_TABS: { id: KpiTab; label: string }[] = [
  { id: 'bo', label: 'Bộ chỉ tiêu' },
  { id: 'mau', label: 'Mẫu bộ chỉ tiêu' },
  { id: 'thu-vien', label: 'Thư viện chỉ tiêu' },
];
export const isKpiTab = (v: string | undefined): v is KpiTab => KPI_TABS.some((t) => t.id === v);

/** Hiện mục menu với người có một trong các quyền này; máy chủ vẫn tự lọc bộ chỉ tiêu theo phạm vi. */
export const KPI_MENU_PERMISSIONS = ['KPI_XEM', 'KPI_LAP', 'KPI_DIEU_CHINH'];

export type KpiUnit = 'PHAN_VAN' | 'DONG' | 'SO_LUONG' | 'NGAY' | 'DIEM';
export type KpiStatus = 'NHAP' | 'DANG_THEO_DOI' | 'CHO_DUYET' | 'DA_DUYET';

export interface KpiCardHeader {
  id: string;
  doiTuong: 'DU_AN' | 'DON_VI';
  duAnId: string | null;
  donViId: string | null;
  tenDoiTuong: string | null;
  loaiKy: 'THANG' | 'QUY' | 'NAM';
  tuNgay: string;
  denNgay: string;
  trangThai: KpiStatus;
  ghiChu: string | null;
  chotLuc: string | null;
  duyetLuc: string | null;
  lyDoTraLai: string | null;
  tongDiem: string | null;
}

export interface KpiLine {
  id: string;
  thuTu: number;
  maChiTieu: string;
  tenChiTieu: string | null;
  donVi: KpiUnit | null;
  chieuTot: 'CAO_TOT' | 'THAP_TOT' | null;
  nguon: 'TU_DONG' | 'NHAP_TAY';
  mucTieu: string | null;
  trongSoPhanVan: number;
  bac: { nguong: string | null; diem: string }[];
  giaTri: string | null;
  giaTriMayTinh: string | null;
  giaTriNhapTay: string | null;
  minhChung: string | null;
  giaTriDieuChinh: string | null;
  lyDoDieuChinh: string | null;
  nguoiDieuChinh: string | null;
  biChe: boolean;
  diem: string | null;
  tinhLuc: string | null;
  ghiChu: string | null;
  chuThichSauChot: string | null;
}

export interface KpiCardDetail extends KpiCardHeader {
  nguoiLap: string | null;
  nguoiChot: string | null;
  nguoiDuyet: string | null;
  tongTrongSoPhanVan: number;
  dong: KpiLine[];
  cachTinh: string;
}

export interface KpiRecord {
  loai: string;
  id: string;
  nhan: string;
  ngay: string | null;
  giaTri: string | null;
  dat?: boolean;
  duongDan: string | null;
}

export interface KpiRecords {
  maChiTieu: string;
  tinhLuc?: string;
  banChup?: boolean;
  banGhi: KpiRecord[];
  ghiChu: string | null;
}

export interface KpiLibraryItem {
  ma: string;
  ten: string;
  donVi: KpiUnit;
  chieuTot: 'CAO_TOT' | 'THAP_TOT';
  apDung: ('DU_AN' | 'DON_VI')[];
  nguon: 'TU_DONG' | 'NHAP_TAY';
  coHam: boolean;
  moTa: string | null;
  quyenXemTien: string | null;
  dangDung: boolean;
}

export interface KpiTemplate {
  id: string;
  ten: string;
  doiTuong: 'DU_AN' | 'DON_VI';
  dangDung: boolean;
  dong: { maChiTieu: string; mucTieu: string | null; trongSoPhanVan: number; bac: { nguong: string; diem: string }[] }[];
}

export const STATUS_LABEL: Record<KpiStatus, { text: string; tone: Tone }> = {
  NHAP: { text: 'Nháp', tone: 'nhap' },
  DANG_THEO_DOI: { text: 'Đang theo dõi', tone: 'tin' },
  CHO_DUYET: { text: 'Chờ duyệt', tone: 'cho' },
  DA_DUYET: { text: 'Đã duyệt', tone: 'dat' },
};
export const PERIOD_LABEL: Record<KpiCardHeader['loaiKy'], string> = { THANG: 'Tháng', QUY: 'Quý', NAM: 'Năm' };
export const UNIT_LABEL: Record<KpiUnit, string> = { PHAN_VAN: 'Tỷ lệ (%)', DONG: 'Đồng', SO_LUONG: 'Số lượng', NGAY: 'Ngày', DIEM: 'Điểm' };
export const DIRECTION_LABEL = { CAO_TOT: 'Cao là tốt', THAP_TOT: 'Thấp là tốt' } as const;

const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Số nguyên dạng chuỗi (có thể âm) → có dấu chấm ngăn nghìn. */
export function formatInteger(text: string): string {
  const negative = text.startsWith('-');
  const digits = negative ? text.slice(1) : text;
  return `${negative ? '−' : ''}${groupThousands(digits)}`;
}

/** Giá trị chỉ tiêu theo đơn vị: phần vạn → phần trăm hai chữ số lẻ; đồng; số lượng; ngày. null → "—" (chưa có hoặc bị che). */
export function formatKpiValue(unit: KpiUnit | null, value: string | null): string {
  if (value === null || value === undefined) return '—';
  if (!/^-?\d+$/.test(value)) return value;
  if (unit === 'PHAN_VAN') {
    const n = BigInt(value);
    const negative = n < 0n;
    const abs = negative ? -n : n;
    const whole = abs / 100n;
    const frac = (abs % 100n).toString().padStart(2, '0');
    return `${negative ? '−' : ''}${groupThousands(whole.toString())},${frac}%`;
  }
  if (unit === 'DONG') return `${formatInteger(value)} đồng`;
  if (unit === 'NGAY') return `${formatInteger(value)} ngày`;
  if (unit === 'DIEM') {
    // M20-6: điểm × 100 (DIEM_CHAT_LUONG_VIEC) → "4,25 điểm".
    const n = BigInt(value);
    const abs = n < 0n ? -n : n;
    return `${n < 0n ? '−' : ''}${abs / 100n},${(abs % 100n).toString().padStart(2, '0')} điểm`;
  }
  return formatInteger(value);
}

/** Điểm dạng "7.5000" → "7,5". */
export function formatPointText(point: string | null): string {
  if (point === null || point === undefined) return '—';
  const [whole, frac = ''] = point.split('.');
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${whole},${trimmed}` : whole!;
}

/** Trọng số phần vạn → "20%" (hai chữ số lẻ khi cần). */
export function formatWeight(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = Math.abs(bp % 100);
  return frac ? `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}%` : `${whole}%`;
}

/**
 * Thanh tiến độ của một dòng: điểm đang có so với điểm cao nhất trong bảng bậc của dòng, 0–100 (phần trăm nguyên). Không có điểm hoặc
 * bảng bậc không có điểm dương → null (không vẽ thanh).
 */
export function lineProgress(line: Pick<KpiLine, 'diem' | 'bac'>): number | null {
  if (line.diem === null) return null;
  const max = Math.max(...line.bac.map((b) => Number(b.diem)).filter((n) => Number.isFinite(n)), 0);
  if (!(max > 0)) return null;
  const ratio = Number(line.diem) / max;
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

const subjectKey = (c: Pick<KpiCardHeader, 'doiTuong' | 'duAnId' | 'donViId'>) => `${c.doiTuong}:${c.duAnId ?? c.donViId ?? ''}`;
const periodKey = (c: Pick<KpiCardHeader, 'doiTuong' | 'loaiKy' | 'tuNgay' | 'denNgay'>) => `${c.doiTuong}:${c.loaiKy}:${c.tuNgay}:${c.denNgay}`;

/**
 * Xếp hạng trong cùng kỳ (cùng loại đối tượng, loại kỳ, từ ngày – đến ngày) theo tổng điểm giảm dần; bằng điểm thì cùng hạng.
 * Bộ chưa có tổng điểm không xếp hạng. Chỉ xếp trong các bộ người xem thấy.
 */
export function rankCards(cards: readonly KpiCardHeader[]): Map<string, { hang: number; tong: number }> {
  const groups = new Map<string, KpiCardHeader[]>();
  for (const c of cards) {
    if (c.tongDiem === null) continue;
    const k = periodKey(c);
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const out = new Map<string, { hang: number; tong: number }>();
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => Number(b.tongDiem) - Number(a.tongDiem));
    sorted.forEach((c, i) => {
      const prev = sorted[i - 1];
      const hang = prev && Number(prev.tongDiem) === Number(c.tongDiem) ? out.get(prev.id)!.hang : i + 1;
      out.set(c.id, { hang, tong: sorted.length });
    });
  }
  return out;
}

export interface TrendPoint {
  id: string;
  nhan: string;
  tuNgay: string;
  diem: number | null;
  hienTai: boolean;
}

/** Nhãn kỳ: "T10/2026", "Q4/2026", "2026". */
export function periodLabel(c: Pick<KpiCardHeader, 'loaiKy' | 'tuNgay'>): string {
  const [y, m] = c.tuNgay.split('-');
  if (c.loaiKy === 'NAM') return y!;
  if (c.loaiKy === 'QUY') return `Q${Math.floor((Number(m) - 1) / 3) + 1}/${y}`;
  return `T${Number(m)}/${y}`;
}

/** Xu hướng 6 kỳ: các bộ cùng đối tượng, cùng loại kỳ, kỳ không sau bộ đang xem; lấy 6 kỳ gần nhất, xếp cũ → mới. */
export function trendSeries(cards: readonly KpiCardHeader[], current: KpiCardHeader, size = 6): TrendPoint[] {
  return cards
    .filter((c) => subjectKey(c) === subjectKey(current) && c.loaiKy === current.loaiKy && c.tuNgay <= current.tuNgay)
    .sort((a, b) => a.tuNgay.localeCompare(b.tuNgay))
    .slice(-size)
    .map((c) => ({ id: c.id, nhan: periodLabel(c), tuNgay: c.tuNgay, diem: c.tongDiem === null ? null : Number(c.tongDiem), hienTai: c.id === current.id }));
}

/** Ngày đầu – cuối của kỳ chứa một tháng (YYYY-MM) theo loại kỳ. */
export function periodRange(kind: KpiCardHeader['loaiKy'], month: string): { tuNgay: string; denNgay: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  const startMonth = kind === 'NAM' ? 1 : kind === 'QUY' ? Math.floor((mon - 1) / 3) * 3 + 1 : mon;
  const months = kind === 'NAM' ? 12 : kind === 'QUY' ? 3 : 1;
  const last = new Date(Date.UTC(year, startMonth - 1 + months, 0)).getUTCDate();
  const endMonth = startMonth + months - 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { tuNgay: `${year}-${pad(startMonth)}-01`, denNgay: `${year}-${pad(endMonth)}-${pad(last)}` };
}

/** Giá trị nhập (có thể có dấu chấm ngăn nghìn, dấu trừ) → chuỗi số nguyên; sai → null. Tỷ lệ nhập theo phần trăm → phần vạn. */
export function parseKpiInput(unit: KpiUnit | null, text: string): string | null {
  const t = text.trim().replace(/\s/g, '').replace('−', '-');
  if (unit === 'PHAN_VAN') {
    const m = /^(-?)(\d{1,7})(?:[,.](\d{1,2}))?%?$/.exec(t);
    if (!m) return null;
    const bp = BigInt(m[2]!) * 100n + BigInt((m[3] ?? '').padEnd(2, '0') || '0');
    return `${m[1] && bp !== 0n ? '-' : ''}${bp}`;
  }
  const digits = t.replace(/\./g, '');
  if (!/^-?\d{1,18}$/.test(digits)) return null;
  return BigInt(digits).toString();
}

// ---------------------------------------------------------------- M18-2b: sửa dòng bộ chỉ tiêu, mẫu, ô "Chỉ tiêu kỳ này"

/** Một dòng đang sửa trên màn hình: mọi ô là chữ người dùng gõ (mục tiêu, ngưỡng theo đơn vị của chỉ tiêu; trọng số theo %). */
export interface KpiLineDraft {
  maChiTieu: string;
  mucTieu: string;
  trongSo: string;
  bac: { nguong: string; diem: string }[];
}

/** Dòng gửi máy chủ (PUT /chi-tieu/bo/:id/dong, POST/PUT /chi-tieu/mau): số nguyên dạng chuỗi, trọng số phần vạn, điểm dạng "7.5". */
export interface KpiLinePayload {
  maChiTieu: string;
  mucTieu: string | null;
  trongSoPhanVan: number;
  bac: { nguong: string; diem: string }[];
}

/** Ô "Chỉ tiêu kỳ này" của một dự án (GET /chi-tieu/ky-nay). */
export interface KpiCurrentRow {
  duAnId: string;
  tenDuAn: string | null;
  boId: string;
  loaiKy: KpiCardHeader['loaiKy'];
  tuNgay: string;
  denNgay: string;
  trangThai: KpiStatus;
  tongDiem: string | null;
  soChiTieu: number;
}

export const emptyLineDraft = (): KpiLineDraft => ({ maChiTieu: '', mucTieu: '', trongSo: '', bac: [{ nguong: '', diem: '' }] });

/** Trọng số nhập theo % (tối đa hai chữ số lẻ, dấu phẩy hoặc chấm) → phần vạn; sai hoặc ngoài 0–100% → null. */
export function parseWeightPercent(text: string): number | null {
  const m = /^(\d{1,3})(?:[,.](\d{1,2}))?%?$/.exec(text.trim().replace(/\s/g, ''));
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

/** Điểm của bậc nhập "7,5" hoặc "7.5" → "7.5" (không âm, tối đa 4 chữ số lẻ như máy chủ); sai → null. */
export function parsePointInput(text: string): string | null {
  const m = /^(\d{1,6})(?:[,.](\d{1,4}))?$/.exec(text.trim());
  if (!m) return null;
  return m[2] ? `${Number(m[1])}.${m[2]}` : String(Number(m[1]));
}

/** Giá trị máy chủ (số nguyên dạng chuỗi) → chữ để điền sẵn vào ô nhập: phần vạn → "92,5"; số khác giữ nguyên. */
export function valueToInput(unit: KpiUnit | null, value: string | null): string {
  if (value === null || value === undefined) return '';
  if (unit !== 'PHAN_VAN' || !/^-?\d+$/.test(value)) return value;
  const n = BigInt(value);
  const abs = n < 0n ? -n : n;
  const frac = (abs % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${n < 0n ? '-' : ''}${abs / 100n}${frac ? `,${frac}` : ''}`;
}

/** Trọng số phần vạn → chữ để điền sẵn: 2500 → "25", 1250 → "12,5". */
export const weightToInput = (bp: number): string => formatWeight(bp).replace('%', '');

/** Điểm máy chủ ("7.5000" hoặc "7.5") → "7,5" để điền sẵn. */
export const pointToInput = (point: string): string => formatPointText(point);

/** Dòng đã có (của bộ hoặc mẫu) → dòng đang sửa. `unitOf` cho đơn vị của chỉ tiêu theo mã (từ thư viện). */
export function toDrafts(lines: readonly { maChiTieu: string; mucTieu: string | null; trongSoPhanVan: number; bac: { nguong: string | null; diem: string }[] }[], unitOf: (code: string) => KpiUnit | null): KpiLineDraft[] {
  return lines.map((l) => {
    const unit = unitOf(l.maChiTieu);
    return { maChiTieu: l.maChiTieu, mucTieu: valueToInput(unit, l.mucTieu), trongSo: weightToInput(l.trongSoPhanVan), bac: l.bac.map((b) => ({ nguong: valueToInput(unit, b.nguong), diem: pointToInput(b.diem) })) };
  });
}

/**
 * Đọc các dòng đang sửa thành dữ liệu gửi máy chủ, kèm danh sách lỗi dễ hiểu (dòng nào, ô nào). Giao diện chỉ kiểm dạng số;
 * máy chủ vẫn kiểm lại mọi điều kiện (chỉ tiêu áp được, lặp, bảng bậc, tổng trọng số khi đang theo dõi).
 */
export function readDrafts(drafts: readonly KpiLineDraft[], unitOf: (code: string) => KpiUnit | null): { dong: KpiLinePayload[]; loi: string[] } {
  const loi: string[] = [];
  const dong: KpiLinePayload[] = [];
  drafts.forEach((d, i) => {
    const at = `Dòng ${i + 1}`;
    if (!d.maChiTieu) loi.push(`${at}: chưa chọn chỉ tiêu.`);
    const unit = unitOf(d.maChiTieu);
    let mucTieu: string | null = null;
    if (d.mucTieu.trim()) {
      mucTieu = parseKpiInput(unit, d.mucTieu);
      if (mucTieu === null) loi.push(`${at}: mục tiêu chưa đúng dạng số.`);
    }
    const bp = parseWeightPercent(d.trongSo);
    if (bp === null) loi.push(`${at}: trọng số là phần trăm từ 0,01 đến 100.`);
    const bac: KpiLinePayload['bac'] = [];
    d.bac.forEach((b, k) => {
      const nguong = parseKpiInput(unit, b.nguong);
      const diem = parsePointInput(b.diem);
      if (nguong === null) loi.push(`${at}, bậc ${k + 1}: ngưỡng chưa đúng dạng số.`);
      if (diem === null) loi.push(`${at}, bậc ${k + 1}: điểm là số không âm, tối đa 4 chữ số lẻ.`);
      if (nguong !== null && diem !== null) bac.push({ nguong, diem });
    });
    if (!d.bac.length) loi.push(`${at}: phải có ít nhất một bậc chấm điểm (phần mềm không có bảng bậc mặc định).`);
    dong.push({ maChiTieu: d.maChiTieu, mucTieu, trongSoPhanVan: bp ?? 0, bac });
  });
  return { dong, loi };
}

/** Tổng trọng số (phần vạn) của các dòng đang sửa; ô sai tính 0. */
export const draftWeightTotal = (drafts: readonly KpiLineDraft[]): number => drafts.reduce((s, d) => s + (parseWeightPercent(d.trongSo) ?? 0), 0);

/** Chỉ tiêu chọn được cho đối tượng: áp cho đối tượng đó; tự động phải có hàm; nhập tay phải đang dùng. */
export const selectableKpis = (library: readonly KpiLibraryItem[], objectKind: 'DU_AN' | 'DON_VI'): KpiLibraryItem[] =>
  library.filter((k) => k.apDung.includes(objectKind) && (k.nguon === 'TU_DONG' ? k.coHam : k.dangDung));
