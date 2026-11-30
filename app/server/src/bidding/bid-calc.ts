// M17-2 (docs/51 mục M17.3, M17.4; BID-01, BID-03; PL-42, PL-56 — đề xuất, CHUA-DOI-CHIEU): hàm thuần của cơ hội dự thầu.
// - Yêu cầu năng lực, liên danh dự kiến: JSON có lược đồ zod.
// - Cảnh báo khi trình quyết định tham gia: KHÔNG chặn (docs/51 mục M17.4). Không quy tắc nào ở CHAN.
// - Bảo đảm dự thầu: chỉ so với số người dùng nhập từ hồ sơ mời thầu; phần mềm không tự tính theo tỷ lệ luật định (PL-56 chưa đối chiếu).
// - Tiền là số nguyên đồng; tỷ lệ liên danh là phần vạn; chia giá trúng cho thành viên dùng `allocate` (phần lẻ dồn thành viên đứng đầu).
import { z } from 'zod';
import { vietnamDayOf } from '../mixing/mixing-calc.js';
import { allocate, type Money } from '../money/money.js';
import { daysBetween, reminderLevel, type ReminderLevel } from '../reminders/reminders.js';
import { validOn } from './capability-calc.js';

export const BID_SETTING_KEY = 'dauThau';

export const BID_STATUSES = ['THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA', 'KHONG_THAM_GIA', 'DA_NOP', 'TRUNG', 'TRUOT', 'HUY'] as const;
export type BidStatus = (typeof BID_STATUSES)[number];

export const BID_STATUS_LABELS: Record<BidStatus, string> = {
  THEO_DOI: 'Đang theo dõi',
  CHO_QUYET_DINH: 'Chờ quyết định tham gia',
  THAM_GIA: 'Tham gia',
  KHONG_THAM_GIA: 'Không tham gia',
  DA_NOP: 'Đã nộp',
  TRUNG: 'Trúng thầu',
  TRUOT: 'Trượt thầu',
  HUY: 'Hủy',
};

/** Trạng thái còn mở (còn nhắc hạn nộp): chưa nộp, chưa kết thúc. */
export const OPEN_BEFORE_SUBMIT: readonly BidStatus[] = ['THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA'];
/** Trạng thái kết thúc: không đổi được nữa (trừ TRUNG → chuyển thành dự án). */
export const FINAL_STATUSES: readonly BidStatus[] = ['KHONG_THAM_GIA', 'TRUNG', 'TRUOT', 'HUY'];

export const CLARIFICATION_DIRECTIONS = ['BEN_MOI_HOI', '368_HOI'] as const;

const zMoneyStr = z.string().regex(/^\d+$/, 'Số tiền phải là số nguyên đồng, không âm.');
const zCode = z.string().trim().min(1).max(40);

/** Yêu cầu năng lực tóm tắt (ô có cấu trúc để lọc kho năng lực M17-1). */
export const RequirementsInput = z
  .object({
    hopDongTuongTu: z
      .object({
        loaiCongTrinh: z.array(zCode).max(20).default([]),
        soLuong: z.number().int().min(0).max(100),
        giaTriToiThieu: zMoneyStr.nullable().optional(),
        theoGiaTri: z.enum(['PHAN_368', 'HOP_DONG']).default('PHAN_368'),
        soNam: z.number().int().min(1).max(50).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    doanhThuBinhQuan: zMoneyStr.nullable().optional(),
    soNamDoanhThu: z.number().int().min(1).max(20).nullable().optional(),
    /** Loại chứng chỉ năng lực doanh nghiệp yêu cầu (mã trong cấu hình `nangLuc.loaiChungChi`). */
    chungChi: z.array(zCode).max(20).default([]),
    nhanSu: z.array(z.object({ vaiTro: z.string().trim().min(1).max(200), soLuong: z.number().int().min(1).max(100) }).strict()).max(50).default([]),
    thietBi: z.array(z.object({ loai: z.string().trim().min(1).max(200), soLuong: z.number().int().min(1).max(100) }).strict()).max(50).default([]),
    ghiChu: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
export type Requirements = z.infer<typeof RequirementsInput>;

export const EMPTY_REQUIREMENTS: Requirements = { hopDongTuongTu: null, doanhThuBinhQuan: null, soNamDoanhThu: null, chungChi: [], nhanSu: [], thietBi: [], ghiChu: null };

export function requirementsOf(value: unknown): Requirements {
  const parsed = RequirementsInput.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_REQUIREMENTS;
}

export const JvPlanMemberInput = z
  .object({
    doiTacId: z.string().uuid('Mã đối tác không hợp lệ.'),
    tyLePhanVan: z.number().int().min(1, 'Tỷ lệ phải lớn hơn 0.').max(10_000),
    vaiTro: z.enum(['DUNG_DAU', 'THANH_VIEN']),
  })
  .strict();
export type JvPlanMember = z.infer<typeof JvPlanMemberInput>;

/** Liên danh dự kiến: rỗng (368 dự thầu độc lập) hoặc đủ các thành viên (kể cả 368), tổng đúng 10.000 phần vạn, một thành viên đứng đầu. */
export const JvPlanInput = z
  .array(JvPlanMemberInput)
  .max(10)
  .superRefine((members, ctx) => {
    if (!members.length) return;
    if (new Set(members.map((m) => m.doiTacId)).size !== members.length) ctx.addIssue({ code: 'custom', message: 'Một đối tác chỉ ghi một lần trong liên danh.' });
    const leads = members.filter((m) => m.vaiTro === 'DUNG_DAU').length;
    if (leads !== 1) ctx.addIssue({ code: 'custom', message: `Liên danh phải có đúng một thành viên đứng đầu (đang có ${leads}).` });
    const total = members.reduce((s, m) => s + m.tyLePhanVan, 0);
    if (total !== 10_000) ctx.addIssue({ code: 'custom', message: `Tổng tỷ lệ liên danh phải đúng 10.000 phần vạn (đang ${total}).` });
  });

export function jvPlanOf(value: unknown): JvPlanMember[] {
  const parsed = JvPlanInput.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** Chia giá trúng cho thành viên theo tỷ lệ phần vạn; phần lẻ dồn vào thành viên đứng đầu. Tổng luôn đúng bằng giá trúng. */
export function splitJvValue(price: Money, members: readonly JvPlanMember[]): { doiTacId: string; vaiTro: JvPlanMember['vaiTro']; giaTri: Money }[] {
  if (!members.length) return [];
  const leadIndex = Math.max(0, members.findIndex((m) => m.vaiTro === 'DUNG_DAU'));
  const shares = allocate(price, members.map((m) => BigInt(m.tyLePhanVan)), leadIndex);
  return members.map((m, i) => ({ doiTacId: m.doiTacId, vaiTro: m.vaiTro, giaTri: shares[i]! }));
}

/** Cấu hình `dauThau` (cấu hình của 368): mốc nhắc hạn nộp, nhóm lý do trượt. Giá trị mặc định do phiên tự động đặt theo đặc tả. */
export const BidConfigInput = z
  .object({
    mocNhacHanNop: z.array(z.number().int().min(0).max(365)).min(1).max(10),
    lyDoTruot: z.array(z.object({ ma: zCode, ten: z.string().trim().min(1).max(200) }).strict()).min(1).max(50),
    // M17-2b (docs/51 mục M17.4, mục 9.19): loại chi phí của phân tích giá dự thầu → mã khoản mục (CostCode) của dự toán nội bộ khi chuyển trúng.
    khoanMucTheoLoai: z
      .object({ VAT_LIEU: zCode, NHAN_CONG: zCode, MAY: zCode, VAN_CHUYEN: zCode, THAU_PHU: zCode, KHAC: zCode })
      .strict()
      .default({ VAT_LIEU: 'VL', NHAN_CONG: 'NC', MAY: 'MTC', VAN_CHUYEN: 'VL', THAU_PHU: 'TP', KHAC: 'K' }),
  })
  .strict()
  .refine((c) => new Set(c.lyDoTruot.map((i) => i.ma)).size === c.lyDoTruot.length, { message: 'Mã lý do trượt bị trùng.' });
export type BidConfig = z.infer<typeof BidConfigInput>;

export const DEFAULT_BID_CONFIG: BidConfig = {
  // docs/51 mục M17.4: hạn nộp nhắc trước 7, 3, 1 ngày.
  mocNhacHanNop: [7, 3, 1],
  lyDoTruot: [
    { ma: 'GIA_CAO', ten: 'Giá dự thầu cao hơn' },
    { ma: 'KHONG_DAT_KY_THUAT', ten: 'Không đạt yêu cầu kỹ thuật' },
    { ma: 'KHONG_DAT_NANG_LUC', ten: 'Không đạt yêu cầu năng lực, kinh nghiệm' },
    { ma: 'HO_SO_KHONG_HOP_LE', ten: 'Hồ sơ không hợp lệ' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  // docs/51 mục M17.4: vật liệu VL, nhân công NC, máy MTC, thầu phụ TP, khác K. Vận chuyển (đặc tả không ghi) phiên tự động đặt VL — cước đưa
  // vật liệu tới công trình tính vào chi phí vật liệu (mục 9.19, cần 368 xác nhận).
  khoanMucTheoLoai: { VAT_LIEU: 'VL', NHAN_CONG: 'NC', MAY: 'MTC', VAN_CHUYEN: 'VL', THAU_PHU: 'TP', KHAC: 'K' },
};

export function bidConfigOf(value: unknown): BidConfig {
  const parsed = BidConfigInput.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_BID_CONFIG;
}

/** Ngày đóng thầu = ngày theo giờ Việt Nam của hạn nộp. */
export function closingDay(deadline: Date): Date {
  return vietnamDayOf(deadline);
}

/** Bảo lãnh dự thầu phải còn hiệu lực tới ngày này: ngày đóng thầu + số ngày hiệu lực yêu cầu (không ghi số ngày thì chính ngày đóng thầu). */
export function requiredSecurityUntil(deadline: Date, validityDays: number | null): Date {
  const day = closingDay(deadline);
  return new Date(day.getTime() + (validityDays ?? 0) * 86_400_000);
}

export interface WarningFacts {
  deadline: Date;
  requirements: Requirements;
  securityAmount: Money | null;
  securityValidityDays: number | null;
  /** Chứng chỉ doanh nghiệp đang dùng (loại, hạn). */
  certificates: readonly { type: string; expiryDate: Date | null }[];
  certificateTypeName: (code: string) => string;
  /** Số công trình đã làm đạt yêu cầu hợp đồng tương tự (kết quả lọc kho M17-1); null khi không khai yêu cầu. */
  similarCount: number | null;
  /** Bảo lãnh dự thầu còn hiệu lực trên sổ của cơ hội. */
  guarantees: readonly { amount: Money; expiryDate: Date; bankId: string; bankName: string }[];
  /** Hạn mức còn lại theo ngân hàng (đã trừ mọi bảo lãnh còn hiệu lực, kể cả của cơ hội này); null = chưa đặt hạn mức. */
  creditRemaining: readonly { bankId: string; bankName: string; remaining: Money | null }[];
}

export interface BidWarning {
  ma: 'CHUNG_CHI_THIEU' | 'CHUNG_CHI_HET_HAN' | 'HOP_DONG_TUONG_TU' | 'BAO_LANH_CHUA_CO' | 'BAO_LANH_HET_HAN' | 'BAO_LANH_THIEU_TIEN' | 'HAN_MUC_NGAN_HANG';
  noiDung: string;
}

const vn = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * docs/51 mục M17.4: kiểm tra khi trình quyết định tham gia. Chỉ CẢNH BÁO, không chặn (kiểm thử M17 số 2).
 * - Chứng chỉ yêu cầu: không có chứng chỉ đang dùng của loại đó, hoặc mọi chứng chỉ loại đó hết hạn trước ngày đóng thầu.
 * - Kho không đủ số hợp đồng tương tự theo yêu cầu đã khai.
 * - Bảo đảm dự thầu yêu cầu > 0: chưa có bảo lãnh; bảo lãnh hết hạn trước (ngày đóng thầu + số ngày hiệu lực yêu cầu); tổng giá trị thấp hơn yêu cầu.
 * - Hạn mức ngân hàng: đã có bảo lãnh thì ngân hàng phát hành bị vượt hạn mức; chưa có thì không ngân hàng nào còn đủ hạn mức (ngân hàng chưa
 *   đặt hạn mức không tính là đủ).
 */
export function decisionWarnings(f: WarningFacts): BidWarning[] {
  const out: BidWarning[] = [];
  const closing = closingDay(f.deadline);
  for (const type of f.requirements.chungChi) {
    const ofType = f.certificates.filter((c) => c.type === type);
    const name = f.certificateTypeName(type);
    if (!ofType.length) out.push({ ma: 'CHUNG_CHI_THIEU', noiDung: `Chưa có chứng chỉ "${name}" theo yêu cầu của hồ sơ mời thầu.` });
    else if (!ofType.some((c) => validOn(c.expiryDate, closing))) out.push({ ma: 'CHUNG_CHI_HET_HAN', noiDung: `Chứng chỉ "${name}" hết hạn trước ngày đóng thầu ${vn(closing)}, cần gia hạn hoặc thay.` });
  }
  const similar = f.requirements.hopDongTuongTu;
  if (similar && similar.soLuong > 0 && f.similarCount !== null && f.similarCount < similar.soLuong) {
    out.push({ ma: 'HOP_DONG_TUONG_TU', noiDung: `Kho năng lực có ${f.similarCount} hợp đồng tương tự đạt yêu cầu, hồ sơ mời thầu yêu cầu ${similar.soLuong}.` });
  }
  if (f.securityAmount !== null && f.securityAmount > 0n) {
    const until = requiredSecurityUntil(f.deadline, f.securityValidityDays);
    if (!f.guarantees.length) {
      out.push({ ma: 'BAO_LANH_CHUA_CO', noiDung: `Chưa có bảo lãnh dự thầu (yêu cầu ${f.securityAmount.toString()} đồng, hiệu lực tới ít nhất ${vn(until)}).` });
    } else {
      const valid = f.guarantees.filter((g) => g.expiryDate.getTime() >= until.getTime());
      if (!valid.length) out.push({ ma: 'BAO_LANH_HET_HAN', noiDung: `Bảo lãnh dự thầu hết hạn trước ${vn(until)} (ngày đóng thầu + ${f.securityValidityDays ?? 0} ngày hiệu lực yêu cầu).` });
      const total = valid.reduce((s, g) => s + g.amount, 0n);
      if (valid.length && total < f.securityAmount) out.push({ ma: 'BAO_LANH_THIEU_TIEN', noiDung: `Bảo lãnh dự thầu còn hiệu lực ${total.toString()} đồng, thấp hơn yêu cầu ${f.securityAmount.toString()} đồng.` });
    }
    if (f.guarantees.length) {
      for (const bankId of new Set(f.guarantees.map((g) => g.bankId))) {
        const line = f.creditRemaining.find((c) => c.bankId === bankId);
        if (line && line.remaining !== null && line.remaining < 0n) out.push({ ma: 'HAN_MUC_NGAN_HANG', noiDung: `Hạn mức bảo lãnh tại ${line.bankName} đã vượt ${(-line.remaining).toString()} đồng.` });
      }
    } else if (!f.creditRemaining.some((c) => c.remaining !== null && c.remaining >= f.securityAmount!)) {
      out.push({ ma: 'HAN_MUC_NGAN_HANG', noiDung: `Không ngân hàng nào còn đủ hạn mức bảo lãnh cho ${f.securityAmount.toString()} đồng bảo đảm dự thầu.` });
    }
  }
  return out;
}

export interface DeadlineItem {
  id: string;
  hetHan: Date;
  muc: ReminderLevel;
}

/** Mức nhắc của hạn nộp theo mốc cấu hình (mặc định 7, 3, 1 ngày); quá hạn khi đã qua ngày đóng thầu. */
export function deadlineLevel(deadline: Date, at: Date, thresholds: readonly number[]): ReminderLevel {
  return reminderLevel(closingDay(deadline), at, thresholds);
}

/** Số ngày còn lại tới ngày đóng thầu (âm khi đã qua). */
export function daysToClosing(deadline: Date, at: Date): number {
  return daysBetween(at, closingDay(deadline));
}

/** Chuyển trạng thái hợp lệ (ngoài các lệnh trình, duyệt). */
export function statusProblem(from: BidStatus, action: 'SUA' | 'TRINH' | 'KHONG_THAM_GIA' | 'NOP' | 'KET_QUA' | 'HUY' | 'CHUYEN_DU_AN'): string | null {
  switch (action) {
    case 'SUA':
      return FINAL_STATUSES.includes(from) ? `Cơ hội đã ở trạng thái "${BID_STATUS_LABELS[from]}", không sửa được.` : null;
    case 'TRINH':
      return from === 'THEO_DOI' ? null : `Chỉ trình quyết định tham gia khi cơ hội đang theo dõi (hiện: ${BID_STATUS_LABELS[from]}).`;
    case 'KHONG_THAM_GIA':
      return from === 'THEO_DOI' || from === 'CHO_QUYET_DINH' ? null : `Không ghi "không tham gia" được khi cơ hội đang ở trạng thái "${BID_STATUS_LABELS[from]}".`;
    case 'NOP':
      return from === 'THAM_GIA' || from === 'DA_NOP' ? null : 'Chỉ lưu hồ sơ nộp sau khi đã quyết định tham gia.';
    case 'KET_QUA':
      return from === 'DA_NOP' ? null : 'Chỉ ghi kết quả khi đã nộp hồ sơ.';
    case 'HUY':
      return FINAL_STATUSES.includes(from) ? `Cơ hội đã ở trạng thái "${BID_STATUS_LABELS[from]}".` : null;
    case 'CHUYEN_DU_AN':
      return from === 'TRUNG' ? null : 'Chỉ chuyển thành dự án khi cơ hội đã trúng thầu.';
  }
}
