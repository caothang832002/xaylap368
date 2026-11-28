// M13-4 (docs/49 mục 3.3, 4.2, 4.12): hàm thuần của máy thi công — cấu hình mayThiCong, đơn giá giờ máy hiệu lực, đồng hồ giờ máy,
// lệch giờ chạy so với đồng hồ, chứng chỉ người vận hành (đề xuất PL-54). Không có công thức tiền ở đây (ghi sổ chi phí là M13-9).
import { z } from 'zod';
import { formatQuantity, parseQuantity } from '../money/money.js';

export const MACHINE_SETTING_KEY = 'mayThiCong';

export const MachineConfigInput = z
  .object({
    /** Danh mục loại máy (docs/49 mục 3.3 nêu ví dụ). 368 sửa ở màn hình cấu hình. */
    danhMucLoaiMay: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
    /** Giờ chạy lệch số đồng hồ (cuối − đầu) quá mức này thì cảnh báo (docs/49 mục 4.2: 0,5 giờ). Ghi bằng phút. */
    phutLechDongHoChoPhep: z.number().int().min(0).max(1440),
    /** M13-5 (docs/49 mục 4.5): tiêu hao thực tế lệch định mức quá ± mức này (phần trăm) thì cảnh báo "tiêu hao bất thường". */
    nguongLechTieuHaoPhanTram: z.number().int().min(1).max(500),
    /** M13-5: khoảng ngày (tính lùi từ hôm nay) dùng để đánh giá tiêu hao ở trung tâm nhắc hạn. */
    soNgayDanhGiaTieuHao: z.number().int().min(1).max(366),
    /** M13-5 (docs/49 mục 4.6): lệnh MOI hoặc CHO_PHU_TUNG quá số ngày này thì nhắc. */
    soNgayNhacLenhTon: z.number().int().min(1).max(365),
    /** M13-6 (docs/49 mục 4.7): nhắc trước ngày trả máy thuê dự kiến bao nhiêu ngày. */
    soNgayNhacTruocTraMay: z.number().int().min(0).max(365),
    /** M13-6: máy thuê không có giờ chạy đã duyệt từ bấy nhiêu ngày làm việc liên tiếp thì cảnh báo "nằm không". */
    soNgayMayThueNamKhong: z.number().int().min(1).max(365),
    /** M13-8b (docs/49 mục 3.4, 4.10): tầm nhìn mặc định của bảng điều phối (số tuần, từ tuần này). */
    soTuanDieuPhoi: z.number().int().min(1).max(8),
    /**
     * M13-9 (docs/49 mục 4.9): tỷ lệ tính giờ máy CHỜ vào chi phí ca máy (phần vạn của đơn giá giờ). Mặc định 0 = giờ chờ không tính.
     * Cấu hình của 368, không phải quy định.
     */
    tyLeGioChoPhanVan: z.number().int().min(0).max(10_000).default(0),
  })
  .strict();
export type MachineConfig = z.infer<typeof MachineConfigInput>;

/** Mặc định hợp lý do phiên tự động đặt theo ví dụ của đặc tả; 368 sửa ở cấu hình (MAY_CAU_HINH). */
export const DEFAULT_MACHINE_CONFIG: MachineConfig = {
  danhMucLoaiMay: ['Máy đào', 'Máy lu', 'Cần cẩu', 'Ô tô tự đổ', 'Trạm phát điện'],
  phutLechDongHoChoPhep: 30,
  nguongLechTieuHaoPhanTram: 15,
  soNgayDanhGiaTieuHao: 30,
  soNgayNhacLenhTon: 3,
  soNgayNhacTruocTraMay: 7,
  soNgayMayThueNamKhong: 3,
  soTuanDieuPhoi: 4,
  tyLeGioChoPhanVan: 0,
};

export function machineConfigOf(stored: unknown): MachineConfig {
  const parsed = MachineConfigInput.safeParse({ ...DEFAULT_MACHINE_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) });
  return parsed.success ? parsed.data : DEFAULT_MACHINE_CONFIG;
}

export interface MachineRateRow {
  id: string;
  effectiveFrom: Date;
  amount: bigint;
  createdAt: Date;
}

/** Dòng đơn giá hiệu lực tại ngày: ngày hiệu lực ≤ ngày tra, mới nhất; cùng ngày thì dòng ghi sau thắng. Không có thì null. */
export function machineRateAt<T extends MachineRateRow>(rates: readonly T[], at: Date): T | null {
  let found: T | null = null;
  for (const r of rates) {
    if (r.effectiveFrom.getTime() > at.getTime()) continue;
    if (!found || r.effectiveFrom > found.effectiveFrom || (r.effectiveFrom.getTime() === found.effectiveFrom.getTime() && r.createdAt >= found.createdAt)) found = r;
  }
  return found;
}

/** Số đồng hồ (giờ hoặc km) dạng chuỗi tối đa 4 chữ số lẻ → số nguyên nhân 10.000; sai dạng thì null. */
export function parseMeter(text: string | number): bigint | null {
  const scaled = parseQuantity(String(text).trim().replace(',', '.'));
  return scaled === null || scaled < 0n ? null : scaled;
}

const meterText = (scaled: bigint) => formatQuantity(scaled).replace(/\.?0+$/, '').replace('.', ',');

/**
 * Cảnh báo khi ghi số đồng hồ: nhỏ hơn số trước (tính từ lần thay đồng hồ gần nhất). Thay đồng hồ (`isReset`) thì không so —
 * tính lại từ mốc mới. Không chặn: số vẫn được ghi kèm cảnh báo (docs/49 mục 3.3).
 */
export function meterWarning(previous: bigint | null, value: bigint, isReset: boolean): string | null {
  if (isReset || previous === null || value >= previous) return null;
  return `Số đồng hồ ${meterText(value)} nhỏ hơn số trước ${meterText(previous)}. Nếu đã thay đồng hồ, hãy ghi lại với lý do "thay đồng hồ".`;
}

/**
 * Lệch giữa giờ chạy ghi trên thẻ và số đồng hồ (cuối − đầu) của máy đo theo giờ (docs/49 mục 4.2). Đồng hồ ghi theo giờ (4 chữ số
 * lẻ) nên đổi ra phút: (cuối − đầu) × 60, làm tròn đến phút. Chỉ cảnh báo.
 */
export function meterMismatch(line: { meterStart: bigint | null; meterEnd: bigint | null; runMinutes: number }, measure: 'GIO_MAY' | 'CA' | 'KM', toleranceMinutes: number): string | null {
  if (line.meterStart === null || line.meterEnd === null) return null;
  if (line.meterEnd < line.meterStart) return `số đồng hồ cuối ca ${meterText(line.meterEnd)} nhỏ hơn đầu ca ${meterText(line.meterStart)}`;
  if (measure !== 'GIO_MAY') return null;
  const meterMinutes = Number(((line.meterEnd - line.meterStart) * 60n + 5_000n) / 10_000n);
  if (Math.abs(meterMinutes - line.runMinutes) <= toleranceMinutes) return null;
  return `giờ chạy ${hours(line.runMinutes)} giờ lệch số đồng hồ (cuối − đầu) ${hours(meterMinutes)} giờ`;
}

const hours = (minutes: number) => {
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? String(whole) : `${whole},${String(Math.round((rest / 60) * 100)).padStart(2, '0').replace(/0+$/, '')}`;
};

export interface Certificate {
  loaiMay: string;
  so?: string | null;
  hetHan?: string | null;
}

const norm = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('vi');

/**
 * Đề xuất PL-54 (CHUA-DOI-CHIEU): người vận hành không có chứng chỉ cho loại máy, hoặc mọi chứng chỉ loại đó đã hết hạn tại ngày thẻ.
 * Chứng chỉ không ghi hạn coi là còn hạn. Trả câu cảnh báo, hoặc null khi đủ. Không tự kết luận loại máy nào cần chứng chỉ gì.
 */
export function operatorCertificateProblem(certificates: unknown, machineType: string, date: Date): string | null {
  const list = (Array.isArray(certificates) ? certificates : []).filter((c): c is Certificate => Boolean(c) && typeof (c as Certificate).loaiMay === 'string');
  const matching = list.filter((c) => norm(c.loaiMay) === norm(machineType));
  if (matching.length === 0) return `không có chứng chỉ vận hành loại máy "${machineType}"`;
  const day = date.toISOString().slice(0, 10);
  if (matching.some((c) => !c.hetHan || c.hetHan >= day)) return null;
  const last = matching.map((c) => c.hetHan!).sort().at(-1)!;
  return `chứng chỉ vận hành loại máy "${machineType}" đã hết hạn từ ngày ${last.split('-').reverse().join('/')}`;
}
