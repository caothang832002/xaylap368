// M23-1 (docs/56 mục 3.1, 3.3, 4.9): cấu hình AppSetting khóa `anToan` và hàm thuần của nền an toàn.
// Mọi ngưỡng, thời hạn là cấu hình (mặc định theo đặc tả, chờ 368 chốt — docs/56 mục 9). Ma trận rủi ro là CÔNG CỤ NỘI BỘ,
// không phải quy định. Danh sách loại tài liệu an toàn và việc loại nào bắt buộc là CHUA-DOI-CHIEU (368 sửa).
// Không có tham số pháp lý nào ở đây: nhóm đối tượng huấn luyện, chu kỳ, danh mục nghiêm ngặt, thời hạn khai báo nằm ở tham số
// quy tắc PL-67, PL-68, PL-69 (để trống, pháp chế nhập).
import { z } from 'zod';
import { Role } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const SAFETY_SETTING_KEY = 'anToan';

/** Mã quy tắc pháp lý M23 nạp sẵn (docs/56 mục 4.9; docs/10 bảng đề xuất). Luôn CANH_BAO, CHUA_DOI_CHIEU, tham số trống. */
export const PL67_CODE = 'PL-67-HUAN-LUYEN-AN-TOAN';
export const PL68_CODE = 'PL-68-CONG-VIEC-NGHIEM-NGAT';
export const PL69_CODE = 'PL-69-KHAI-BAO-TAI-NAN';
export const SAFETY_RULE_CODES = [PL67_CODE, PL68_CODE, PL69_CODE] as const;

export const ATTENDEE_CONFIRM_METHODS = ['DANH_DAU', 'KY_TREN_MAY', 'ANH_DANH_SACH'] as const;
export const RISK_LEVELS = ['THAP', 'TRUNG_BINH', 'CAO', 'RAT_CAO'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];
export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = { THAP: 'Thấp', TRUNG_BINH: 'Trung bình', CAO: 'Cao', RAT_CAO: 'Rất cao' };
export const EVENT_SEVERITIES = ['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'] as const;

const zCode = z
  .string()
  .trim()
  .min(1, 'Mã không được để trống.')
  .max(40, 'Mã tối đa 40 ký tự.')
  .regex(/^[A-Z0-9_]+$/, 'Mã chỉ gồm chữ in hoa không dấu, chữ số và dấu gạch dưới.');
const zLabel = z.string().trim().min(1, 'Nhãn không được để trống.').max(100);
const zDays = z.number().int().min(0).max(365);

const DocTypeInput = z.object({ ma: zCode, ten: z.string().trim().min(1).max(200), batBuoc: z.boolean() });
/** Mục danh mục đơn giản (mã, tên, đơn vị gợi ý) — M23-4. */
const CatalogInput = z.object({ ma: zCode, ten: z.string().trim().min(1).max(200), donVi: z.string().trim().min(1).max(30) });

export const SafetyConfigInput = z
  .object({
    /** Bật họp an toàn đầu ca (M23-2). */
    batHopDauCa: z.boolean(),
    /** Cảnh báo người có mặt ở thẻ chấm công mà chưa dự họp (M23-2). */
    canhBaoChuaHop: z.boolean(),
    /** Thời lượng họp tối thiểu (phút) để tính "đã họp"; 0 = không xét. */
    thoiLuongHopToiThieuPhut: z.number().int().min(0).max(240),
    cachXacNhanMacDinh: z.enum(ATTENDEE_CONFIRM_METHODS),
    /**
     * Ma trận rủi ro (công cụ nội bộ): số bậc khả năng và hậu quả, nhãn từng bậc, ngưỡng mức theo tích điểm.
     * `nguong` là điểm CAO NHẤT của mỗi mức Thấp, Trung bình, Cao; trên ngưỡng Cao là Rất cao (mặc định 1–4, 5–9, 10–16, 17–25).
     */
    maTranRuiRo: z.object({
      nhanKhaNang: z.array(zLabel).min(2).max(10),
      nhanHauQua: z.array(zLabel).min(2).max(10),
      nguong: z.object({ THAP: z.number().int().min(1), TRUNG_BINH: z.number().int().min(1), CAO: z.number().int().min(1) }),
    }),
    /** Mức rủi ro còn lại từ mức này trở lên cần người duyệt cấp cao hơn (M23-3). */
    mucCanDuyetCapCao: z.enum(RISK_LEVELS),
    /** M23-3 (docs/56 mục 4.2): vai trò được duyệt phân tích có rủi ro còn lại từ mức trên — luồng duyệt nội bộ, 368 sửa. */
    vaiTroDuyetCapCao: z.array(z.enum(Object.values(Role) as [Role, ...Role[]])).min(1, 'Cần ít nhất một vai trò duyệt cấp cao.').max(20),
    /** Thời hạn tối đa một giấy phép làm việc (giờ) khi loại việc không đặt riêng. */
    thoiHanGiayPhepGio: z.number().int().min(1).max(168),
    /** Giấy phép cần phân tích rủi ro đã duyệt (quy trình nội bộ, 368 tắt được). */
    giayPhepCanPhanTichDaDuyet: z.boolean(),
    /** Hạn sửa (ngày) của tồn tại sinh từ kiểm tra theo mức độ (M23-4). */
    hanSuaTonTaiNgay: z.object({ NHE: zDays, TRUNG_BINH: zDays, NGHIEM_TRONG: zDays }),
    /** Sự cố từ mức này trở lên báo ngay lãnh đạo; mọi TAI_NAN_LAO_DONG luôn báo ngay (M23-5). */
    mucSuCoBaoNgay: z.enum(EVENT_SEVERITIES),
    /** Cho phép báo suýt xảy ra không hiện tên với người xem thường (M23-5). */
    choPhepAnTenNguoiBao: z.boolean(),
    /** Hệ số của tỷ lệ tần suất nội bộ (giờ công) — chỉ số nội bộ, không phải báo cáo theo quy định (M23-7). */
    heSoTanSuatGio: z.number().int().min(1).max(100_000_000),
    /** Số ngày báo trước thẻ an toàn hết hạn (M23-6). */
    soNgayBaoTruocTheHetHan: z.number().int().min(1).max(365),
    /** Nghề (danh mục của chamCong) cần thẻ an toàn — trống, 368 đánh dấu. */
    ngheCanTheAnToan: z.array(z.string().trim().min(1).max(100)).max(200),
    /** Loại tài liệu an toàn; danh sách và cờ bắt buộc là CHUA-DOI-CHIEU (ví dụ để chạy thử, 368 sửa). */
    loaiTaiLieu: z.array(DocTypeInput).min(1).max(50),
    /** M23-4 (docs/56 mục 3.4): loại chất thải — danh sách thật CHUA-DOI-CHIEU (ví dụ để chạy thử, 368 sửa). */
    loaiChatThai: z.array(CatalogInput).min(1).max(50),
    /** M23-4: thông số quan trắc môi trường và đơn vị gợi ý — không có ngưỡng ở đây (ngưỡng nhập tay theo hồ sơ môi trường dự án). */
    thongSoQuanTrac: z.array(CatalogInput).min(1).max(50),
  })
  .superRefine((v, ctx) => {
    const n = v.maTranRuiRo.nhanKhaNang.length * v.maTranRuiRo.nhanHauQua.length;
    const g = v.maTranRuiRo.nguong;
    if (!(g.THAP < g.TRUNG_BINH && g.TRUNG_BINH < g.CAO && g.CAO < n)) {
      ctx.addIssue({ code: 'custom', path: ['maTranRuiRo', 'nguong'], message: `Ngưỡng phải tăng dần: Thấp < Trung bình < Cao < ${n} (điểm lớn nhất của ma trận).` });
    }
    const codes = v.loaiTaiLieu.map((t) => t.ma);
    if (new Set(codes).size !== codes.length) ctx.addIssue({ code: 'custom', path: ['loaiTaiLieu'], message: 'Mã loại tài liệu không được trùng nhau.' });
    for (const key of ['loaiChatThai', 'thongSoQuanTrac'] as const) {
      const ma = v[key].map((t) => t.ma);
      if (new Set(ma).size !== ma.length) ctx.addIssue({ code: 'custom', path: [key], message: 'Mã trong danh mục không được trùng nhau.' });
    }
    if (new Set(v.ngheCanTheAnToan).size !== v.ngheCanTheAnToan.length) ctx.addIssue({ code: 'custom', path: ['ngheCanTheAnToan'], message: 'Nghề không được trùng nhau.' });
  });
export type SafetyConfig = z.infer<typeof SafetyConfigInput>;

export const DEFAULT_SAFETY_CONFIG: SafetyConfig = {
  batHopDauCa: true,
  canhBaoChuaHop: true,
  thoiLuongHopToiThieuPhut: 0,
  cachXacNhanMacDinh: 'DANH_DAU',
  maTranRuiRo: {
    nhanKhaNang: ['Rất hiếm', 'Hiếm', 'Có thể', 'Thường xảy ra', 'Gần như chắc chắn'],
    nhanHauQua: ['Không đáng kể', 'Nhẹ', 'Trung bình', 'Nặng', 'Rất nặng'],
    nguong: { THAP: 4, TRUNG_BINH: 9, CAO: 16 },
  },
  mucCanDuyetCapCao: 'CAO',
  vaiTroDuyetCapCao: ['GIAM_DOC_DU_AN'],
  thoiHanGiayPhepGio: 12,
  giayPhepCanPhanTichDaDuyet: true,
  hanSuaTonTaiNgay: { NHE: 7, TRUNG_BINH: 3, NGHIEM_TRONG: 1 },
  mucSuCoBaoNgay: 'NGHIEM_TRONG',
  choPhepAnTenNguoiBao: true,
  heSoTanSuatGio: 1_000_000,
  soNgayBaoTruocTheHetHan: 30,
  ngheCanTheAnToan: [],
  // CHUA-DOI-CHIEU: ví dụ để chạy thử; danh sách loại và loại nào bắt buộc do 368 (và pháp chế) xác nhận. Mặc định chưa loại nào bắt buộc.
  loaiTaiLieu: [
    { ma: 'KE_HOACH_AN_TOAN', ten: 'Kế hoạch an toàn tổng thể', batBuoc: false },
    { ma: 'BIEN_PHAP_DAC_THU', ten: 'Biện pháp an toàn cho công việc đặc thù', batBuoc: false },
    { ma: 'NOI_QUY', ten: 'Nội quy công trường', batBuoc: false },
    { ma: 'UNG_CUU_KHAN_CAP', ten: 'Phương án ứng cứu khẩn cấp', batBuoc: false },
    { ma: 'PHONG_CHAY', ten: 'Phương án phòng cháy', batBuoc: false },
    { ma: 'BAO_VE_MOI_TRUONG', ten: 'Kế hoạch bảo vệ môi trường', batBuoc: false },
    { ma: 'MAT_BANG_AN_TOAN', ten: 'Sơ đồ mặt bằng an toàn', batBuoc: false },
  ],
  // CHUA-DOI-CHIEU (M23-4): ví dụ để chạy thử; phân loại chất thải thật theo văn bản gốc do pháp chế, 368 nhập.
  loaiChatThai: [
    { ma: 'RAN_THONG_THUONG', ten: 'Chất thải rắn thông thường', donVi: 'tấn' },
    { ma: 'DAT_DA_THAI', ten: 'Đất đá thải', donVi: 'm3' },
    { ma: 'NGUY_HAI_DAU_NHOT', ten: 'Chất thải nguy hại (dầu nhớt thải, giẻ dầu)', donVi: 'kg' },
    { ma: 'NUOC_THAI', ten: 'Nước thải', donVi: 'm3' },
  ],
  // M23-4: thông số quan trắc (không kèm ngưỡng — ngưỡng nhập tay theo hồ sơ môi trường của từng dự án).
  thongSoQuanTrac: [
    { ma: 'BUI', ten: 'Bụi', donVi: 'mg/m3' },
    { ma: 'TIENG_ON', ten: 'Tiếng ồn', donVi: 'dBA' },
    { ma: 'DO_RUNG', ten: 'Độ rung', donVi: 'dB' },
    { ma: 'NUOC', ten: 'Chất lượng nước', donVi: 'mg/l' },
  ],
};

/** Đọc cấu hình đã lưu; giá trị lỗi hoặc thiếu thì dùng mặc định (từng khóa). */
export function safetyConfigOf(stored: unknown): SafetyConfig {
  const base = structuredClone(DEFAULT_SAFETY_CONFIG);
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return base;
  const parsed = SafetyConfigInput.safeParse({ ...base, ...(stored as Record<string, unknown>) });
  return parsed.success ? parsed.data : base;
}

export async function safetyConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<SafetyConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: SAFETY_SETTING_KEY } });
  return safetyConfigOf(row?.value);
}

/**
 * Mức rủi ro theo ma trận cấu hình (docs/56 mục 3.3 — dùng ở M23-3): điểm = khả năng × hậu quả (bậc tính từ 1),
 * nhãn theo ngưỡng. Bậc ngoài ma trận thì báo lỗi tiếng Việt.
 */
export function riskScore(config: SafetyConfig, likelihood: number, consequence: number): { diem: number; muc: RiskLevel } {
  const m = config.maTranRuiRo;
  if (!Number.isInteger(likelihood) || likelihood < 1 || likelihood > m.nhanKhaNang.length) throw new Error(`Khả năng phải từ 1 đến ${m.nhanKhaNang.length}.`);
  if (!Number.isInteger(consequence) || consequence < 1 || consequence > m.nhanHauQua.length) throw new Error(`Hậu quả phải từ 1 đến ${m.nhanHauQua.length}.`);
  const diem = likelihood * consequence;
  const muc: RiskLevel = diem <= m.nguong.THAP ? 'THAP' : diem <= m.nguong.TRUNG_BINH ? 'TRUNG_BINH' : diem <= m.nguong.CAO ? 'CAO' : 'RAT_CAO';
  return { diem, muc };
}

/** Mức rủi ro `muc` có từ ngưỡng `nguong` trở lên không. */
export function riskAtLeast(muc: RiskLevel, nguong: RiskLevel): boolean {
  return RISK_LEVELS.indexOf(muc) >= RISK_LEVELS.indexOf(nguong);
}

/** Dòng nhân sự chủ chốt có hiệu lực tại ngày `at` (khoảng ngày trống = không giới hạn) — docs/56 mục 3.1. */
export function keyPersonActiveOn(p: { fromDate: Date | null; toDate: Date | null }, at: Date): boolean {
  const day = at.toISOString().slice(0, 10);
  if (p.fromDate && p.fromDate.toISOString().slice(0, 10) > day) return false;
  if (p.toDate && p.toDate.toISOString().slice(0, 10) < day) return false;
  return true;
}

/**
 * Tham số của quy tắc pháp lý M23 có giá trị nào được nhập chưa (docs/56 mục 7 số 7): mọi giá trị null, chuỗi rỗng,
 * mảng rỗng, đối tượng rỗng đều coi là trống → không cảnh báo, không tính hạn, màn hình ghi "chưa có quy định được nhập".
 */
export function ruleParamsEntered(params: unknown): boolean {
  if (params === null || params === undefined) return false;
  if (typeof params === 'string') return params.trim().length > 0;
  if (Array.isArray(params)) return params.some(ruleParamsEntered);
  if (typeof params === 'object') return Object.values(params as Record<string, unknown>).some(ruleParamsEntered);
  return true;
}

export const NO_REGULATION_TEXT = 'Chưa có quy định được nhập (pháp chế nhập tham số của quy tắc).';
