// M23-9 (docs/56 mục 6.1, 6.3, 6.4): hàm thuần của màn hình An toàn trên máy tính và màn hình cấu hình an toàn.
// Giao diện không tự quyết cảnh báo, quyền hay phạm vi: máy chủ lọc theo dự án, tổ đội và quyền (kiểm thử M23 số 13); ở đây chỉ
// dựng đường dẫn, gom số liệu để hiển thị. Thẻ Rủi ro – Giấy phép, Sự cố, Huấn luyện – Thẻ là việc M23-10.

/** Các thẻ của trang An toàn (M23-9; M23-10 thêm 'rui-ro', 'su-co'; thẻ Huấn luyện – Thẻ ở M23-10b). */
export const SAFETY_TABS = ['tong-quan', 'hop-dau-ca', 'rui-ro', 'kiem-tra', 'su-co', 'huan-luyen', 'moi-truong', 'tai-lieu'] as const;
export type SafetyTab = (typeof SAFETY_TABS)[number];
export const SAFETY_TAB_LABELS: Record<SafetyTab, string> = {
  'tong-quan': 'Tổng quan',
  'hop-dau-ca': 'Họp đầu ca',
  'rui-ro': 'Rủi ro – Giấy phép',
  'kiem-tra': 'Kiểm tra',
  'su-co': 'Sự cố',
  'huan-luyen': 'Huấn luyện – Thẻ',
  'moi-truong': 'Môi trường',
  'tai-lieu': 'Tài liệu',
};
export function isSafetyTab(value: string | undefined): value is SafetyTab {
  return (SAFETY_TABS as readonly string[]).includes(value ?? '');
}

/** Phần của màn hình Quản trị → An toàn (docs/56 mục 6.3). */
export const SAFETY_CONFIG_SECTIONS = ['chung', 'chu-de', 'moi-nguy', 'loai-viec', 'mau-kiem-tra', 'huan-luyen'] as const;
export type SafetyConfigSection = (typeof SAFETY_CONFIG_SECTIONS)[number];
export const SAFETY_CONFIG_SECTION_LABELS: Record<SafetyConfigSection, string> = {
  chung: 'Cấu hình chung',
  'chu-de': 'Chủ đề họp',
  'moi-nguy': 'Mối nguy',
  'loai-viec': 'Loại việc nguy hiểm',
  'mau-kiem-tra': 'Mẫu danh mục kiểm tra',
  'huan-luyen': 'Huấn luyện',
};

/** Câu ghi rõ trên màn hình cấu hình phần theo quy định (docs/56 mục 6.3, 4.9). */
export const NOT_RECONCILED_NOTE = 'Danh mục theo quy định chưa đối chiếu văn bản gốc (CHUA-DOI-CHIEU) — pháp chế nhập. Phần mềm không tự đặt nhóm đối tượng, chu kỳ hay danh mục.';

export const HAZARD_GROUP_LABELS: Record<string, string> = {
  NGA_CAO: 'Ngã cao',
  VAT_ROI: 'Vật rơi',
  SUT_LO: 'Sụt lở',
  DIEN: 'Điện',
  MAY_MOC: 'Máy móc',
  GIAO_THONG: 'Giao thông',
  CHAY_NO: 'Cháy nổ',
  DUOI_NUOC: 'Đuối nước',
  HOA_CHAT: 'Hóa chất',
  BUI_ON: 'Bụi – ồn',
  KHAC: 'Khác',
};
export const CHECKLIST_GROUP_LABELS: Record<string, string> = {
  AN_TOAN: 'An toàn',
  VE_SINH_MOI_TRUONG: 'Vệ sinh môi trường',
  PCCC: 'Phòng cháy',
  THIET_BI: 'Thiết bị',
  DIEN: 'Điện',
  GIAN_GIAO: 'Giàn giáo',
  TRUOC_KHI_LAM: 'Trước khi làm (giấy phép)',
};
export const FREQUENCY_LABELS: Record<string, string> = { HANG_NGAY: 'Hằng ngày', HANG_TUAN: 'Hằng tuần', HANG_THANG: 'Hằng tháng', DOT_XUAT: 'Đột xuất' };
export const SEVERITY_LABELS: Record<string, string> = { NHE: 'Nhẹ', TRUNG_BINH: 'Trung bình', NGHIEM_TRONG: 'Nghiêm trọng', RAT_NGHIEM_TRONG: 'Rất nghiêm trọng' };
export const RISK_LEVEL_LABELS: Record<string, string> = { THAP: 'Thấp', TRUNG_BINH: 'Trung bình', CAO: 'Cao', RAT_CAO: 'Rất cao' };
export const CONFIRM_METHOD_LABELS: Record<string, string> = { DANH_DAU: 'Đánh dấu', KY_TREN_MAY: 'Ký trên máy', ANH_DANH_SACH: 'Ảnh danh sách giấy' };
export const ROUND_STATUS_LABELS: Record<string, string> = { DA_KIEM: 'Đã kiểm', CHUA_KIEM: 'Chưa kiểm', QUA_HAN: 'Quá hạn' };
export const APPLIES_TO_LABELS: Record<string, string> = { MOI_DU_AN: 'Mọi dự án', DANH_SACH_DU_AN: 'Danh sách dự án', LOAI_MAY: 'Một loại máy' };

/** Ngày dạng YYYY-MM-DD cộng `days` ngày (theo lịch, không qua giờ địa phương). */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Bảy ngày của tuần chứa `day`, bắt đầu từ thứ Hai. */
export function weekOf(day: string): string[] {
  const d = new Date(`${day}T00:00:00.000Z`);
  const offset = (d.getUTCDay() + 6) % 7; // thứ Hai = 0
  const monday = addDays(day, -offset);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
/** Nhãn ngày ngắn "T2 30/11". */
export function shortDay(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  return `${WEEKDAY[d.getUTCDay()]} ${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** Ngày đầu tháng của `months - 1` tháng trước tháng chứa `day` (để xem chỉ số nhiều tháng). */
export function monthsBackStart(day: string, months: number): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 - (months - 1);
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/** Tỷ lệ phần vạn (chuỗi hoặc số) → "87,5%". Không có → "—". Chỉ thao tác số nguyên. */
export function basisPointsText(bp: string | number | null | undefined): string {
  if (bp === null || bp === undefined || bp === '') return '—';
  const n = BigInt(String(bp));
  const whole = n / 100n;
  const rest = n % 100n;
  if (rest === 0n) return `${whole}%`;
  return `${whole},${rest.toString().padStart(2, '0').replace(/0$/, '')}%`;
}

/**
 * Cộng các số thập phân dạng chuỗi ("12.5", "3.25") không qua số thực: đổi sang số nguyên phần vạn (tối đa 4 chữ số lẻ, như máy chủ),
 * cộng, rồi trả chuỗi dùng dấu phẩy thập phân kiểu Việt Nam.
 */
export function sumDecimals(values: readonly string[]): string {
  let total = 0n;
  for (const v of values) {
    const m = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(v.trim());
    if (!m) continue;
    const scaled = BigInt(m[2]) * 10_000n + BigInt((m[3] ?? '').padEnd(4, '0') || '0');
    total += m[1] ? -scaled : scaled;
  }
  const negative = total < 0n;
  const abs = negative ? -total : total;
  const whole = (abs / 10_000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = (abs % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? `,${frac}` : ''}`;
}

export interface WasteLike {
  ngay: string;
  loai: string;
  tenLoai: string;
  khoiLuong: string;
  donVi: string;
}
export interface WasteMonthRow {
  thang: string;
  loai: string;
  tenLoai: string;
  donVi: string;
  tong: string;
  soLan: number;
}
/** Chất thải theo tháng, theo loại và đơn vị (đơn vị khác nhau thì tách dòng, không tự quy đổi). Tháng mới nhất trước. */
export function wasteByMonth(rows: readonly WasteLike[]): WasteMonthRow[] {
  const groups = new Map<string, { row: Omit<WasteMonthRow, 'tong'>; values: string[] }>();
  for (const w of rows) {
    const thang = w.ngay.slice(0, 7);
    const key = `${thang}|${w.loai}|${w.donVi}`;
    const g = groups.get(key) ?? { row: { thang, loai: w.loai, tenLoai: w.tenLoai, donVi: w.donVi, soLan: 0 }, values: [] };
    g.row.soLan += 1;
    g.values.push(w.khoiLuong);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g.row, tong: sumDecimals(g.values) }))
    .sort((a, b) => b.thang.localeCompare(a.thang) || a.tenLoai.localeCompare(b.tenLoai, 'vi'));
}

/** "2026-11" → "11/2026". */
export function monthLabel(thang: string): string {
  return `${thang.slice(5, 7)}/${thang.slice(0, 4)}`;
}

/**
 * Trang nguồn của một dòng nhắc loại An toàn (trung tâm nhắc hạn, docs/56 mục 6.4), theo khóa nhắc máy chủ đặt:
 * tài liệu → thẻ Tài liệu; lượt kiểm tra, kiểm tra nghiêm trọng → thẻ Kiểm tra; giấy phép quá giờ → thẻ Rủi ro – Giấy phép (M23-10);
 * sự cố chưa tiếp nhận, nghĩa vụ báo cáo → thẻ Sự cố (M23-10); còn lại (thẻ an toàn, huấn luyện lại) → Tổng quan.
 */
export function safetyReminderPath(duAnId: string, khoa?: string): string {
  const prefix = (khoa ?? '').split(':')[0];
  if (prefix === 'tai-lieu') return `du-an/${duAnId}/an-toan/tai-lieu`;
  if (prefix === 'luot-kiem-tra' || prefix === 'kiem-tra-nghiem-trong') return `du-an/${duAnId}/an-toan/kiem-tra`;
  if (prefix === 'giay-phep-het-han') return `du-an/${duAnId}/an-toan/rui-ro`;
  if (prefix === 'su-co-chua-tiep-nhan' || prefix === 'nghia-vu-bao-cao') return `du-an/${duAnId}/an-toan/su-co`;
  return `du-an/${duAnId}/an-toan/tong-quan`;
}

/** Tổ chưa họp hôm nay: tổ có người có mặt ở thẻ chấm công đã duyệt mà chưa dự họp (máy chủ đã tính danh sách người). */
export function crewsNotBriefed(people: readonly { toDoiId: string | null }[], crewName: (id: string) => string): { toDoiId: string; ten: string; soNguoi: number }[] {
  const count = new Map<string, number>();
  for (const p of people) if (p.toDoiId) count.set(p.toDoiId, (count.get(p.toDoiId) ?? 0) + 1);
  return [...count.entries()].map(([toDoiId, soNguoi]) => ({ toDoiId, ten: crewName(toDoiId), soNguoi })).sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
}

/** Ô ma trận rủi ro cho xem trước cấu hình: mức theo tích điểm và ngưỡng (cùng cách tính với máy chủ, safety-config.ts riskScore). */
export function riskLevelOf(score: number, nguong: { THAP: number; TRUNG_BINH: number; CAO: number }): 'THAP' | 'TRUNG_BINH' | 'CAO' | 'RAT_CAO' {
  return score <= nguong.THAP ? 'THAP' : score <= nguong.TRUNG_BINH ? 'TRUNG_BINH' : score <= nguong.CAO ? 'CAO' : 'RAT_CAO';
}
export const RISK_TONE: Record<string, 'dat' | 'tin' | 'cho' | 'loi'> = { THAP: 'dat', TRUNG_BINH: 'tin', CAO: 'cho', RAT_CAO: 'loi' };

/** Dòng chữ nhiều dòng → danh sách (bỏ dòng trống). */
export function linesOf(text: string): string[] {
  return text.split('\n').map((s) => s.trim()).filter(Boolean);
}

// ------------------------------------------------------------ M23-10 (docs/56 mục 6.1): Rủi ro – Giấy phép, Sự cố

export const JHA_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TRA_LAI: 'Trả lại', HET_HIEU_LUC: 'Hết hiệu lực' };
export const PERMIT_STATUS_TEXT: Record<string, string> = {
  NHAP: 'Nháp', CHO_CAP: 'Chờ cấp', DA_CAP: 'Đang hiệu lực', TAM_DUNG: 'Tạm dừng', DONG: 'Đã đóng', HET_HAN: 'Quá giờ chưa đóng', TU_CHOI: 'Từ chối', HUY: 'Hủy',
};
export const EVENT_STATUS_LABELS: Record<string, string> = {
  MOI: 'Mới báo', DA_TIEP_NHAN: 'Đã tiếp nhận', DANG_DIEU_TRA: 'Đang điều tra', CHO_DUYET_KET_LUAN: 'Chờ duyệt kết luận', DONG: 'Đã đóng', HUY: 'Hủy',
};
export const EVENT_PERSON_ROLE_LABELS: Record<string, string> = { NGUOI_BI_NAN: 'Người bị nạn', NGUOI_CHUNG_KIEN: 'Người chứng kiến', NGUOI_SO_CUU: 'Người sơ cứu', KHAC: 'Khác' };
export const FACTOR_LABELS: Record<string, string> = { CON_NGUOI: 'Con người', THIET_BI: 'Thiết bị', BIEN_PHAP: 'Biện pháp', MOI_TRUONG: 'Môi trường', QUAN_LY: 'Quản lý' };

/** Giấy phép: đang hiệu lực (và tạm dừng, quá giờ chưa đóng) đặt trên cùng, giờ hết hiệu lực gần nhất trước; còn lại theo số mới nhất. */
export function sortPermits<T extends { so: string; trangThai: string; hieuLucDen: string | null }>(rows: readonly T[]): T[] {
  const rank = (s: string) => (s === 'DA_CAP' ? 0 : s === 'HET_HAN' ? 1 : s === 'TAM_DUNG' ? 2 : s === 'CHO_CAP' ? 3 : 4);
  return [...rows].sort((a, b) => rank(a.trangThai) - rank(b.trangThai) || (rank(a.trangThai) <= 2 ? (a.hieuLucDen ?? '').localeCompare(b.hieuLucDen ?? '') : b.so.localeCompare(a.so)));
}

/** Một bước của lưới phân tích rủi ro khi soạn (giao diện). Điểm, mức tính lại khi máy chủ lưu; ở đây chỉ để tô ô ma trận. */
export interface JhaStepDraft {
  buoc: string;
  moiNguyIds: string[];
  moiNguyKhac: string;
  khaNangTruoc: number;
  hauQuaTruoc: number;
  bienPhap: string;
  khaNangSau: number | null;
  hauQuaSau: number | null;
  nguoiChiuTrachNhiem: string;
}
export const emptyJhaStep = (): JhaStepDraft => ({ buoc: '', moiNguyIds: [], moiNguyKhac: '', khaNangTruoc: 1, hauQuaTruoc: 1, bienPhap: '', khaNangSau: null, hauQuaSau: null, nguoiChiuTrachNhiem: '' });

/** Thân gửi máy chủ của lưới bước: bỏ bước trống, biện pháp mỗi dòng một mục. */
export function jhaStepsBody(steps: readonly JhaStepDraft[]) {
  return steps
    .filter((s) => s.buoc.trim())
    .map((s) => ({
      buoc: s.buoc.trim(), moiNguyIds: s.moiNguyIds, moiNguyKhac: s.moiNguyKhac.trim() || null, khaNangTruoc: s.khaNangTruoc, hauQuaTruoc: s.hauQuaTruoc,
      bienPhap: linesOf(s.bienPhap), khaNangSau: s.khaNangSau, hauQuaSau: s.hauQuaSau, nguoiChiuTrachNhiem: s.nguoiChiuTrachNhiem.trim() || null,
    }));
}

/** Ô ma trận của một cặp bậc: điểm và mức (null khi chưa chấm). */
export function cellOf(likelihood: number | null, consequence: number | null, nguong: { THAP: number; TRUNG_BINH: number; CAO: number }) {
  if (!likelihood || !consequence) return null;
  const diem = likelihood * consequence;
  return { diem, muc: riskLevelOf(diem, nguong) };
}

/** Giờ địa phương trong ô datetime-local ("2026-12-05T07:00") → ISO có múi giờ Việt Nam (máy chủ cần có offset). */
export function localToIso(value: string): string {
  return value ? `${value}:00+07:00` : '';
}

// ------------------------------------------------------------ M23-10b: thẻ Huấn luyện – Thẻ

export type EligibilityState = 'DU' | 'THIEU' | 'CHUA_CO_YEU_CAU';
export const ELIGIBILITY_TEXT: Record<EligibilityState, string> = { DU: 'Đủ', THIEU: 'Chưa đủ', CHUA_CO_YEU_CAU: 'Chưa có yêu cầu' };
export const ELIGIBILITY_TONE: Record<EligibilityState, 'dat' | 'loi' | 'nhap'> = { DU: 'dat', THIEU: 'loi', CHUA_CO_YEU_CAU: 'nhap' };
export const TRAINING_FILTERS = [
  { id: '', label: 'Tất cả' },
  { id: 'thieu', label: 'Thiếu' },
  { id: 'sap-het-han', label: 'Sắp hết hạn' },
] as const;

/** Chữ cột "Thẻ còn hạn đến". */
export function cardValidText(row: { theConHanDen: string | null; theKhongThoiHan: boolean }, fmt: (iso: string) => string): string {
  if (row.theKhongThoiHan) return 'Không thời hạn';
  return row.theConHanDen ? fmt(row.theConHanDen) : 'Chưa có thẻ còn hạn';
}

/** Chữ "còn N ngày" / "đã quá N ngày" của thẻ sắp hết hạn. */
export function daysLeftText(conNgay: number): string {
  if (conNgay < 0) return `đã quá ${-conNgay} ngày`;
  return conNgay === 0 ? 'hết hạn hôm nay' : `còn ${conNgay} ngày`;
}
