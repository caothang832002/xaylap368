// M13-1 (docs/49 mục 3.1, 3.4 cấu hình, 4.11): hàm thuần của danh mục nhân công — cấu hình chamCong, tra đơn giá công hiệu lực tại ngày.
// Không có công thức tiền ở đây: đơn giá chỉ được TRA, phép nhân công × đơn giá để ở việc M13-9 (ghi sổ chi phí).
import { z } from 'zod';

export const LABOR_SETTING_KEY = 'chamCong';

const zList = (label: string) =>
  z
    .array(z.string().trim().min(1, `Mục ${label} không được để trống.`).max(100))
    .max(200)
    .transform((items) => [...new Set(items)]);

/**
 * Cấu hình chấm công (AppSetting khóa `chamCong`). Giờ ghi bằng PHÚT (số nguyên) để không dùng số thực:
 * một công = 480 phút (8 giờ), bước nhập 15 phút (0,25 giờ). Hệ số chi phí giờ làm thêm theo phần vạn (10000 = 1,0).
 */
export const LaborConfigInput = z.object({
  /** Số phút của một công (mặc định 8 giờ). Mục 9 điểm 2: 368 xác nhận. */
  phutMotCong: z.number().int().min(60).max(1440),
  /** Số phút tối đa một người trong một ca — chỉ chặn số nhập nhầm, KHÔNG phải giới hạn pháp lý (PL-52 là việc M13-2). */
  phutToiDaMotCa: z.number().int().min(60).max(1440),
  /** Bước nhập giờ (phút). */
  buocPhut: z.number().int().min(1).max(60),
  /** Hệ số chi phí giờ làm thêm (phần vạn); mặc định 1,0 — tính như giờ thường cho đến khi 368 nhập (docs/49 mục 4.3). */
  heSoLamThemPhanVan: z.number().int().min(0).max(100_000),
  danhMucNghe: zList('nghề').refine((l) => l.length > 0, 'Phải có ít nhất một nghề.'),
  lyDoVang: zList('lý do vắng'),
  lyDoMayCho: zList('lý do máy chờ'),
  /** Thẻ chưa duyệt quá số ngày này thì nhắc (dùng ở M13-2). */
  soNgayNhacChuaDuyet: z.number().int().min(1).max(60),
  /**
   * Bán kính (m) để gắn cờ chấm công ngoài công trường (docs/70). null = dùng bán kính công trường của từng dự án
   * (`siteRadiusM`, mặc định 2.000 m — cùng ngưỡng cảnh báo ảnh hiện trường). Không chặn.
   */
  banKinhViTriM: z.number().int().min(20).max(100_000).nullable().default(null),
  /**
   * CC-QR-1 (docs/76 mục 2; PL-86 CHUA-DOI-CHIEU): ảnh khuôn mặt khi chấm công. Mặc định tắt. Không bật được khi chưa có số ngày lưu
   * (phần mềm không tự đặt thời hạn lưu). noiDungThongBao trống thì dùng câu mặc định ở face-photo.ts.
   */
  anhKhuonMat: z
    .object({
      bat: z.boolean(),
      soNgayLuu: z.number().int().min(1).max(3650).nullable(),
      noiDungThongBao: z.string().trim().max(3000).nullable(),
    })
    .default({ bat: false, soNgayLuu: null, noiDungThongBao: null }),
});
export type LaborConfig = z.infer<typeof LaborConfigInput>;

/** Mặc định hợp lý do phiên tự động đặt (docs/49 mục 3.4), 368 sửa ở màn hình cấu hình. */
export const DEFAULT_LABOR_CONFIG: LaborConfig = {
  phutMotCong: 480,
  phutToiDaMotCa: 1440,
  buocPhut: 15,
  heSoLamThemPhanVan: 10_000,
  danhMucNghe: ['Thợ cốp pha', 'Thợ sắt', 'Thợ bê tông', 'Thợ nề', 'Thợ hàn', 'Lái máy', 'Lao động phổ thông'],
  lyDoVang: ['Nghỉ phép', 'Việc riêng', 'Ốm', 'Không báo'],
  lyDoMayCho: ['Chờ việc', 'Chờ vật tư', 'Thời tiết', 'Hỏng'],
  soNgayNhacChuaDuyet: 2,
  banKinhViTriM: null,
  anhKhuonMat: { bat: false, soNgayLuu: null, noiDungThongBao: null },
};

/** Đọc cấu hình đã lưu; thiếu trường thì lấy mặc định, hỏng thì dùng mặc định. */
export function laborConfigOf(stored: unknown): LaborConfig {
  const parsed = LaborConfigInput.safeParse({ ...DEFAULT_LABOR_CONFIG, ...(stored && typeof stored === 'object' ? stored : {}) });
  return parsed.success ? parsed.data : DEFAULT_LABOR_CONFIG;
}

export interface RateRow {
  id: string;
  trade: string | null;
  grade: number | null;
  workerId: string | null;
  effectiveFrom: Date;
  amount: bigint;
}

export type RateSource = 'RIENG_CONG_NHAN' | 'NGHE_BAC' | 'NGHE';

/** Dòng hiệu lực mới nhất (ngày hiệu lực ≤ ngày tra) trong một nhóm; cùng ngày thì dòng ghi sau thắng (thứ tự đầu vào). */
function latestAt(rows: readonly RateRow[], at: Date): RateRow | null {
  let best: RateRow | null = null;
  for (const r of rows) {
    if (r.effectiveFrom.getTime() > at.getTime()) continue;
    if (!best || r.effectiveFrom.getTime() >= best.effectiveFrom.getTime()) best = r;
  }
  return best;
}

/**
 * Đơn giá công hiệu lực của một công nhân tại ngày `at` (docs/49 mục 3.1): đơn giá riêng của công nhân (ghi đè) → theo nghề × bậc
 * → theo nghề (dòng không ghi bậc, áp mọi bậc). Không có thì null (M13-9 đưa vào danh sách thiếu đơn giá, không tự đoán).
 */
export function laborRateAt(rates: readonly RateRow[], worker: { id: string; trade: string; grade: number | null }, at: Date): { rate: RateRow; source: RateSource } | null {
  const own = latestAt(rates.filter((r) => r.workerId === worker.id), at);
  if (own) return { rate: own, source: 'RIENG_CONG_NHAN' };
  if (worker.grade !== null) {
    const graded = latestAt(rates.filter((r) => r.workerId === null && r.trade === worker.trade && r.grade === worker.grade), at);
    if (graded) return { rate: graded, source: 'NGHE_BAC' };
  }
  const trade = latestAt(rates.filter((r) => r.workerId === null && r.trade === worker.trade && r.grade === null), at);
  return trade ? { rate: trade, source: 'NGHE' } : null;
}

/** Cách ghi chi phí mặc định theo loại tổ: tổ của 368 theo công; tổ thầu phụ, tổ khoán không ghi (tránh tính hai lần với M4). */
export function defaultCostMode(kind: 'CUA_368' | 'THAU_PHU' | 'KHOAN'): 'THEO_CONG' | 'KHONG_GHI' {
  return kind === 'CUA_368' ? 'THEO_CONG' : 'KHONG_GHI';
}
