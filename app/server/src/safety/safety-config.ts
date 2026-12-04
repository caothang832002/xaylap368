// M23-1 (docs/56 mục 3.1): cấu hình AppSetting khóa `anToan`. Mọi ngưỡng, thời hạn, danh mục là cấu hình, không viết cứng ở nơi dùng.
// Giá trị mặc định theo đặc tả để chạy thử, chờ 368 chốt (docs/56 mục 9). Ma trận rủi ro là CÔNG CỤ NỘI BỘ, không phải quy định.
// Danh sách loại tài liệu an toàn và việc loại nào bắt buộc: CHUA-DOI-CHIEU (PL-08, PL-40) — mặc định không loại nào bắt buộc, 368 đánh dấu.
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';

export const SAFETY_SETTING_KEY = 'anToan';
export const SAFETY_DOC_LEGAL_STATUS = 'CHUA-DOI-CHIEU';
export const ATTENDEE_CONFIRM_METHODS = ['DANH_DAU', 'KY_TREN_MAY', 'ANH_DANH_SACH'] as const;
export const RISK_LEVELS = ['THAP', 'TRUNG_BINH', 'CAO', 'RAT_CAO'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const INCIDENT_SEVERITIES = ['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'] as const;

export interface SafetyDocType {
  ma: string;
  ten: string;
  /** Bắt buộc phải có bản duyệt ở mỗi dự án đang thi công. Mặc định false (CHUA-DOI-CHIEU), 368 đánh dấu. */
  batBuoc: boolean;
}

export interface SafetyConfig {
  hopDauCa: {
    bat: boolean;
    canhBaoCoMatChuaDuHop: boolean;
    /** 0 = không xét thời lượng khi tính "đã họp". */
    thoiLuongToiThieuPhut: number;
    cachXacNhanMacDinh: (typeof ATTENDEE_CONFIRM_METHODS)[number];
  };
  maTranRuiRo: {
    /** Nhãn khả năng xảy ra, từ điểm 1 đến điểm N (N = số nhãn). */
    nhanKhaNang: string[];
    /** Nhãn hậu quả, từ điểm 1 đến điểm N (cùng số nhãn với khả năng). */
    nhanHauQua: string[];
    /** Ngưỡng theo tích điểm: mức `muc` áp dụng khi tích ≤ `den`. Tăng dần, mức cuối phủ tới N × N. */
    nguong: { muc: RiskLevel; den: number }[];
  };
  /** Rủi ro còn lại từ mức này trở lên cần người duyệt cấp cao hơn (dùng từ M23-3). */
  mucRuiRoConLaiCanDuyetCapCao: RiskLevel;
  giayPhep: {
    thoiHanToiDaGio: number;
    canPhanTichDaDuyet: boolean;
  };
  /** Hạn sửa tồn tại sinh từ kiểm tra theo mức độ (ngày; dùng từ M23-4). */
  hanSuaTonTaiNgay: { NHE: number; TRUNG_BINH: number; NGHIEM_TRONG: number };
  suCo: {
    /** Sự cố từ mức này trở lên báo ngay lãnh đạo (dùng từ M23-5). */
    mucBaoNgay: (typeof INCIDENT_SEVERITIES)[number];
    /** Mọi tai nạn lao động đều báo ngay. */
    luonBaoNgayTaiNan: boolean;
    /** Cho phép báo suýt xảy ra không hiện tên với người xem thường. */
    choPhepAnTen: boolean;
  };
  /** Hệ số của tỷ lệ tần suất nội bộ (số giờ công quy chiếu; dùng từ M23-7). */
  heSoTanSuatGio: number;
  /** Số ngày báo trước thẻ an toàn, chứng chỉ huấn luyện an toàn hết hạn (dùng từ M23-6). */
  baoTruocTheHetHanNgay: number;
  /** Nghề (trong danh mục nghề của `chamCong`) cần thẻ an toàn. Trống — 368 đánh dấu. */
  ngheCanTheAnToan: string[];
  /** Loại tài liệu an toàn. */
  loaiTaiLieu: SafetyDocType[];
}

export const DEFAULT_SAFETY_CONFIG: SafetyConfig = {
  hopDauCa: { bat: true, canhBaoCoMatChuaDuHop: true, thoiLuongToiThieuPhut: 0, cachXacNhanMacDinh: 'DANH_DAU' },
  maTranRuiRo: {
    nhanKhaNang: ['Rất hiếm', 'Hiếm', 'Có thể', 'Thường gặp', 'Gần như chắc chắn'],
    nhanHauQua: ['Không đáng kể', 'Nhẹ', 'Trung bình', 'Nặng', 'Rất nặng'],
    nguong: [
      { muc: 'THAP', den: 4 },
      { muc: 'TRUNG_BINH', den: 9 },
      { muc: 'CAO', den: 16 },
      { muc: 'RAT_CAO', den: 25 },
    ],
  },
  mucRuiRoConLaiCanDuyetCapCao: 'CAO',
  giayPhep: { thoiHanToiDaGio: 12, canPhanTichDaDuyet: true },
  hanSuaTonTaiNgay: { NHE: 7, TRUNG_BINH: 3, NGHIEM_TRONG: 1 },
  suCo: { mucBaoNgay: 'NGHIEM_TRONG', luonBaoNgayTaiNan: true, choPhepAnTen: true },
  heSoTanSuatGio: 1_000_000,
  baoTruocTheHetHanNgay: 30,
  ngheCanTheAnToan: [],
  // Ví dụ để chạy thử (docs/56 mục 3.1). CHUA-DOI-CHIEU: danh sách loại và cờ bắt buộc do 368, pháp chế sửa.
  loaiTaiLieu: [
    { ma: 'KE_HOACH_AN_TOAN', ten: 'Kế hoạch an toàn tổng thể', batBuoc: false },
    { ma: 'BIEN_PHAP_DAC_THU', ten: 'Biện pháp an toàn cho công việc đặc thù', batBuoc: false },
    { ma: 'NOI_QUY_CONG_TRUONG', ten: 'Nội quy công trường', batBuoc: false },
    { ma: 'UNG_CUU_KHAN_CAP', ten: 'Phương án ứng cứu khẩn cấp', batBuoc: false },
    { ma: 'PHONG_CHAY', ten: 'Phương án phòng cháy', batBuoc: false },
    { ma: 'BAO_VE_MOI_TRUONG', ten: 'Kế hoạch bảo vệ môi trường', batBuoc: false },
    { ma: 'MAT_BANG_AN_TOAN', ten: 'Sơ đồ mặt bằng an toàn', batBuoc: false },
  ],
};

const zDocCode = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Z0-9_]+$/, 'Mã loại chỉ gồm chữ in hoa không dấu, chữ số, gạch dưới.');
const zLabels = z.array(z.string().trim().min(1).max(60)).min(3, 'Ma trận cần ít nhất 3 mức.').max(7, 'Ma trận tối đa 7 mức.');

export const SafetyConfigInput = z
  .object({
    hopDauCa: z.object({
      bat: z.boolean(),
      canhBaoCoMatChuaDuHop: z.boolean(),
      thoiLuongToiThieuPhut: z.number().int().min(0).max(240),
      cachXacNhanMacDinh: z.enum(ATTENDEE_CONFIRM_METHODS),
    }),
    maTranRuiRo: z.object({
      nhanKhaNang: zLabels,
      nhanHauQua: zLabels,
      nguong: z.array(z.object({ muc: z.enum(RISK_LEVELS), den: z.number().int().min(1).max(49) })).min(1).max(4),
    }),
    mucRuiRoConLaiCanDuyetCapCao: z.enum(RISK_LEVELS),
    giayPhep: z.object({ thoiHanToiDaGio: z.number().int().min(1).max(168), canPhanTichDaDuyet: z.boolean() }),
    hanSuaTonTaiNgay: z.object({
      NHE: z.number().int().min(0).max(365),
      TRUNG_BINH: z.number().int().min(0).max(365),
      NGHIEM_TRONG: z.number().int().min(0).max(365),
    }),
    suCo: z.object({ mucBaoNgay: z.enum(INCIDENT_SEVERITIES), luonBaoNgayTaiNan: z.boolean(), choPhepAnTen: z.boolean() }),
    heSoTanSuatGio: z.number().int().min(1).max(100_000_000),
    baoTruocTheHetHanNgay: z.number().int().min(0).max(365),
    ngheCanTheAnToan: z.array(z.string().trim().min(1).max(100)).max(200).refine((a) => new Set(a).size === a.length, 'Nghề không được trùng nhau.'),
    loaiTaiLieu: z
      .array(z.object({ ma: zDocCode, ten: z.string().trim().min(1).max(200), batBuoc: z.boolean() }))
      .min(1, 'Cần ít nhất một loại tài liệu.')
      .max(50)
      .refine((a) => new Set(a.map((x) => x.ma)).size === a.length, 'Mã loại tài liệu không được trùng nhau.'),
  })
  .superRefine((v, ctx) => {
    const m = v.maTranRuiRo;
    if (m.nhanKhaNang.length !== m.nhanHauQua.length) {
      ctx.addIssue({ code: 'custom', message: 'Số mức khả năng và số mức hậu quả phải bằng nhau (ma trận vuông).', path: ['maTranRuiRo', 'nhanHauQua'] });
      return;
    }
    const max = m.nhanKhaNang.length * m.nhanHauQua.length;
    const err = thresholdError(m.nguong, max);
    if (err) ctx.addIssue({ code: 'custom', message: err, path: ['maTranRuiRo', 'nguong'] });
  });

/** Ngưỡng hợp lệ: mức theo đúng thứ tự THAP → RAT_CAO (có thể bỏ bớt mức), `den` tăng dần, mức cuối bằng N × N. */
export function thresholdError(nguong: { muc: RiskLevel; den: number }[], max: number): string | null {
  let lastLevel = -1;
  let lastTo = 0;
  for (const row of nguong) {
    const idx = RISK_LEVELS.indexOf(row.muc);
    if (idx <= lastLevel) return 'Các mức rủi ro phải theo thứ tự thấp → rất cao, không lặp.';
    if (row.den <= lastTo) return 'Ngưỡng tích điểm phải tăng dần.';
    lastLevel = idx;
    lastTo = row.den;
  }
  if (lastTo !== max) return `Mức cuối phải phủ tới tích điểm lớn nhất (${max}).`;
  return null;
}

/**
 * Mức rủi ro theo ma trận cấu hình: tích điểm khả năng × hậu quả, nhãn theo ngưỡng (docs/56 mục 3.3, 4.2).
 * Điểm ngoài khoảng 1..N thì báo lỗi tiếng Việt.
 */
export function riskLevel(config: Pick<SafetyConfig, 'maTranRuiRo'>, likelihood: number, consequence: number): { diem: number; muc: RiskLevel } {
  const n = config.maTranRuiRo.nhanKhaNang.length;
  const k = config.maTranRuiRo.nhanHauQua.length;
  if (!Number.isInteger(likelihood) || likelihood < 1 || likelihood > n) throw new RangeError(`Điểm khả năng phải từ 1 đến ${n}.`);
  if (!Number.isInteger(consequence) || consequence < 1 || consequence > k) throw new RangeError(`Điểm hậu quả phải từ 1 đến ${k}.`);
  const diem = likelihood * consequence;
  const row = config.maTranRuiRo.nguong.find((r) => diem <= r.den) ?? config.maTranRuiRo.nguong[config.maTranRuiRo.nguong.length - 1]!;
  return { diem, muc: row.muc };
}

/** So sánh mức rủi ro: mức `a` có từ mức `b` trở lên không. */
export function riskAtLeast(a: RiskLevel, b: RiskLevel): boolean {
  return RISK_LEVELS.indexOf(a) >= RISK_LEVELS.indexOf(b);
}

export async function safetyConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<SafetyConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: SAFETY_SETTING_KEY } });
  const base = structuredClone(DEFAULT_SAFETY_CONFIG);
  if (!row || typeof row.value !== 'object' || row.value === null) return base;
  const parsed = SafetyConfigInput.safeParse({ ...base, ...(row.value as Record<string, unknown>) });
  return parsed.success ? (parsed.data as SafetyConfig) : base;
}
