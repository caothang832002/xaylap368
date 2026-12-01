// M12-7c (docs/48 mục 3.2, 5, 6.5): kiểu dữ liệu và hàm thuần của màn hình CẤU HÌNH CHI PHÍ VÀ LỊCH LÀM VIỆC (thẻ Quản trị).
// Cấu hình của 368 (khoản mục, ánh xạ nguồn → khoản mục, ngưỡng, lịch làm việc) là dữ liệu cấu hình, không viết cứng (CLAUDE.md);
// máy chủ kiểm lại mọi giá trị (cost-codes.controller.ts, schedule.controller.ts). Ở đây chỉ đổi chữ người nhập thành dữ liệu gửi đi.

export interface CostCodeAdminRow {
  id: string;
  ma: string;
  ten: string;
  chaId: string | null;
  cap: number;
  thuTu: number;
  dangDung: boolean;
}

export type AutoSource = 'KHO_XUAT' | 'THAU_PHU' | 'HOA_DON_NCC' | 'CHAM_CONG' | 'CA_MAY' | 'TRAM_TRON' | 'BANG_LUONG';
// M13-9: thêm nhân công và ca máy từ thẻ chấm công đã duyệt (docs/49 mục 4.9).
export const AUTO_SOURCE_LABELS: Record<AutoSource, string> = {
  KHO_XUAT: 'Kho xuất', THAU_PHU: 'Thầu phụ (kỳ đã chốt)', HOA_DON_NCC: 'Hóa đơn hàng giao thẳng', CHAM_CONG: 'Nhân công (thẻ chấm công đã duyệt)', CA_MAY: 'Ca máy của máy 368 (thẻ chấm công đã duyệt)',
  TRAM_TRON: 'Vé giao trạm trộn đã nhận (giá chuyển nội bộ)', // M16-2
  BANG_LUONG: 'Lương gián tiếp (kỳ lương đã chốt, phân bổ theo điều động)', // M19-6
};
/** Cấu hình lưu trước M13-9 chưa có hai nguồn mới: màn hình hiện mặc định của máy chủ. */
const SOURCE_DEFAULTS: Partial<Record<AutoSource, string>> = { CHAM_CONG: 'NC', CA_MAY: 'MTC', TRAM_TRON: 'VL', BANG_LUONG: 'CPC' };

export interface CostConfig {
  khoanMucTheoNguon: Record<AutoSource, string>;
  /** M13-9: khoản mục của phiếu xuất kho cho máy thi công (nhiên liệu, phụ tùng); máy chủ mặc định MTC. */
  khoanMucXuatChoMay?: string;
  khoanMucTheoNhomVatTu: Record<string, string>;
  nguongSapVuotPhanVan: number;
  nguongVuotPhanVan: number;
  giaKhoXuat: 'GIA_XUAT_SO_KHO';
}

export interface ScheduleConfig {
  ngayLamViec: number[];
  ngayNghi: string[];
  nguongChamVangDiem: number;
  nguongChamDoDiem: number;
}

/** 0 = Chủ nhật … 6 = thứ Bảy (cùng cách đánh số của máy chủ). */
export const WEEKDAYS: [number, string][] = [[1, 'Thứ Hai'], [2, 'Thứ Ba'], [3, 'Thứ Tư'], [4, 'Thứ Năm'], [5, 'Thứ Sáu'], [6, 'Thứ Bảy'], [0, 'Chủ nhật']];

/** Phần vạn → chữ % để sửa (9000 → "90", 9250 → "92,5"). */
export function bpToPercentText(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100).padStart(2, '0').replace(/0+$/, '');
  return frac ? `${whole},${frac}` : String(whole);
}

/** Chữ % → phần vạn ("90" → 9000, "92,5" → 9250); tối đa hai chữ số lẻ, từ 0,01% đến 1000%. */
export function percentTextToBp(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  const bp = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return bp >= 1 && bp <= 100_000 ? bp : null;
}

export interface CostConfigForm {
  nguon: Record<AutoSource, string>;
  xuatChoMay: string;
  nhom: { nhom: string; ma: string }[];
  sapVuot: string;
  vuot: string;
}

export function toCostConfigForm(c: CostConfig): CostConfigForm {
  return {
    nguon: { ...SOURCE_DEFAULTS, ...c.khoanMucTheoNguon } as Record<AutoSource, string>,
    xuatChoMay: c.khoanMucXuatChoMay ?? 'MTC',
    nhom: Object.entries(c.khoanMucTheoNhomVatTu).map(([nhom, ma]) => ({ nhom, ma })),
    sapVuot: bpToPercentText(c.nguongSapVuotPhanVan),
    vuot: bpToPercentText(c.nguongVuotPhanVan),
  };
}

/** Kiểm nhanh và dựng cấu hình `chiPhi` gửi `PUT cau-hinh-chi-phi`; lỗi bằng tiếng Việt. */
export function toCostConfigPayload(f: CostConfigForm): { payload: CostConfig | null; errors: string[] } {
  const errors: string[] = [];
  const sapVuot = percentTextToBp(f.sapVuot);
  const vuot = percentTextToBp(f.vuot);
  if (sapVuot === null) errors.push('Ngưỡng "sắp vượt" phải là số % (tối đa hai chữ số lẻ).');
  if (vuot === null) errors.push('Ngưỡng "vượt" phải là số % (tối đa hai chữ số lẻ).');
  if (sapVuot !== null && vuot !== null && vuot < sapVuot) errors.push('Ngưỡng "vượt" không được thấp hơn ngưỡng "sắp vượt".');
  for (const [s, label] of Object.entries(AUTO_SOURCE_LABELS) as [AutoSource, string][]) if (!f.nguon[s]) errors.push(`Chưa chọn khoản mục cho nguồn ${label}.`);
  if (!f.xuatChoMay) errors.push('Chưa chọn khoản mục cho phiếu xuất kho cho máy thi công.');
  const groups: Record<string, string> = {};
  f.nhom.forEach((r, i) => {
    const name = r.nhom.trim();
    if (!name && !r.ma) return; // dòng trống bỏ qua
    if (!name) errors.push(`Ánh xạ nhóm vật tư dòng ${i + 1}: chưa ghi tên nhóm.`);
    else if (!r.ma) errors.push(`Ánh xạ nhóm vật tư dòng ${i + 1}: chưa chọn khoản mục.`);
    else if (name in groups) errors.push(`Nhóm vật tư "${name}" ghi hai lần.`);
    else groups[name] = r.ma;
  });
  if (errors.length) return { payload: null, errors };
  return { payload: { khoanMucTheoNguon: { ...f.nguon }, khoanMucXuatChoMay: f.xuatChoMay, khoanMucTheoNhomVatTu: groups, nguongSapVuotPhanVan: sapVuot!, nguongVuotPhanVan: vuot!, giaKhoXuat: 'GIA_XUAT_SO_KHO' }, errors };
}

/** Ngày nghỉ nhập mỗi dòng một ngày, dạng 2026-09-02 hoặc 02/09/2026; bỏ trùng, xếp tăng dần. */
export function parseHolidays(text: string): { days: string[]; errors: string[] } {
  const days = new Set<string>();
  const errors: string[] = [];
  text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).forEach((s) => {
    let iso: string | null = null;
    const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    const b = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (a) iso = `${a[1]}-${a[2]}-${a[3]}`;
    else if (b) iso = `${b[3]}-${b[2].padStart(2, '0')}-${b[1].padStart(2, '0')}`;
    const d = iso ? new Date(`${iso}T00:00:00Z`) : null;
    if (!iso || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) errors.push(`"${s}" không phải ngày hợp lệ.`);
    else days.add(iso);
  });
  return { days: [...days].sort(), errors };
}

/** Ngày nghỉ hiện lại dạng dd/mm/yyyy mỗi dòng một ngày. */
export const holidaysText = (days: readonly string[]) => days.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`).join('\n');
