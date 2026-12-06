// M22-1 (docs/55 mục 3.1, 3.5, 4.1): trung tâm điều hành — việc cần xử lý (hàm thuần).
// - Việc cần xử lý KHÔNG lưu riêng: tính khi xem từ trung tâm nhắc hạn (đã gom nhắc hạn, M11 thay đổi và mốc hợp đồng, M12 tiến độ
//   và chi phí, M21 sản lượng và giá thành ngày, M5 công nợ, M14 chờ tôi duyệt, M20 việc…) — nguồn chưa có thì không có mục.
// - Một bản ghi nguồn (loại + mã bản ghi) chỉ thành MỘT việc; nhiều cảnh báo của cùng bản ghi gộp lại, lấy mức cao nhất.
// - Mức: quá hạn hoặc đã vượt → DO; sắp đến hạn hoặc sắp vượt → VANG (theo mốc của trung tâm nhắc hạn).
// - Xếp hạng (ghi rõ trên màn hình): mức (đỏ trước vàng) → thứ tự loại theo cấu hình `troLyAi.uuTien` (mặc định loại có tiền và
//   mốc hợp đồng trước) → số ngày quá hạn nhiều trước → số tiền lớn trước (CHỈ với việc mà người xem được xem tiền; việc không có
//   số tiền xếp sau) → hạn sớm trước.
// - Lý do là câu do mẫu sinh từ số liệu nguồn (mô tả của nhắc hạn + số ngày), không do AI viết. Đề xuất hành động cố định theo loại.
// Không có quy tắc pháp lý nào của M22 ở CHAN (docs/55 mục 4.10).
import { z } from 'zod';
import { REMINDER_KINDS, type ReminderKind } from '../reminders/reminder-center.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const TRO_LY_AI_SETTING_KEY = 'troLyAi';

/** Thứ tự loại mặc định: tiền và mốc hợp đồng trước (docs/55 mục 4.1; 368 xác nhận ở mục 9 điểm 3). */
export const DEFAULT_PRIORITY: readonly ReminderKind[] = [
  'MOC_HOP_DONG',
  'THANH_TOAN',
  'HOA_DON',
  'BAO_LANH',
  'THAY_DOI',
  'CHI_PHI',
  // M23-7 (docs/56 mục 4.7): sự cố chưa tiếp nhận, giấy phép quá giờ, tồn tại an toàn nghiêm trọng quá hạn — sau tiền và mốc hợp đồng.
  'AN_TOAN',
  'TIEN_DO',
  'CHO_DUYET',
  'SAN_LUONG',
  'BAO_HIEM',
  'NHAT_KY',
  'TON_TAI_NGHIEM_THU',
  'TON_TAI',
  'DE_TRINH',
  'HOI_DAP',
  'KIEM_DINH',
  'CHUNG_CHI',
  'BAO_HANH',
  'SUA_CHUA_BAO_HANH',
  'CHAM_CONG',
  'MAY_THI_CONG',
  'TRAM_TRON',
  'DAU_THAU',
  'CONG_VIEC',
  'CUOC_HOP',
  'NHAN_SU',
  'CAMERA',
];

const zHourMinute = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ tạo bản tin sáng phải theo dạng HH:MM (00:00 đến 23:59).');

/** Cấu hình `troLyAi` (docs/55 mục 3.5). Giá trị mặc định chờ 368 xác nhận (mục 9). */
export const TroLyAiConfigInput = z
  .object({
    /** Bật trung tâm điều hành (mặc định bật). */
    batDieuHanh: z.boolean(),
    /** Bật trợ lý hỏi đáp (mặc định bật, nhà cung cấp theo mẫu câu). */
    batTroLy: z.boolean(),
    /** Cho phép trợ lý dùng nhà cung cấp mô hình ngôn ngữ NGOÀI ở phạm vi công ty — mặc định TẮT (PL-17, PL-45). */
    choPhepNhaCungCapNgoai: z.boolean(),
    /** Giờ tạo bản tin sáng theo giờ Việt Nam (mặc định 06:30). */
    gioBanTinSang: zHourMinute,
    /** Số việc tối đa hiện ở trung tâm điều hành (mặc định 30). */
    soViecToiDa: z.number().int().min(1, 'Số việc tối đa phải từ 1.').max(500, 'Số việc tối đa không quá 500.'),
    /** Thứ tự ưu tiên loại việc; loại không có trong danh sách xếp sau cùng. */
    uuTien: z
      .array(z.enum(REMINDER_KINDS))
      .max(REMINDER_KINDS.length)
      .refine((list) => new Set(list).size === list.length, 'Danh sách ưu tiên có loại bị lặp.'),
    /** Ngưỡng dự báo (mục 4.2) — dùng ở M22-2. */
    nguongDuBao: z.object({
      /** Trễ quá số ngày làm việc này → đỏ (mặc định 10). */
      treDoNgayLamViec: z.number().int().min(1).max(365),
      /** Số ngày làm việc lấy năng suất gần đây (mặc định 14). */
      soNgayNangSuat: z.number().int().min(1).max(90),
      /** Vượt dự toán quá ngưỡng này (phần vạn) → đỏ (mặc định 500 = 5%). */
      vuotDoPhanVan: z.number().int().min(1).max(100_000),
    }),
  })
  .strict();
export type TroLyAiConfig = z.infer<typeof TroLyAiConfigInput>;

export const DEFAULT_TRO_LY_AI_CONFIG: TroLyAiConfig = {
  batDieuHanh: true,
  batTroLy: true,
  choPhepNhaCungCapNgoai: false,
  gioBanTinSang: '06:30',
  soViecToiDa: 30,
  uuTien: [...DEFAULT_PRIORITY],
  nguongDuBao: { treDoNgayLamViec: 10, soNgayNangSuat: 14, vuotDoPhanVan: 500 },
};

/** Đọc cấu hình; bản lưu hỏng hoặc thiếu trường thì dùng mặc định cho trường đó. */
export async function troLyAiConfig(prisma: PrismaService): Promise<TroLyAiConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: TRO_LY_AI_SETTING_KEY } });
  const stored = (row?.value ?? {}) as Record<string, unknown>;
  const merged = {
    ...DEFAULT_TRO_LY_AI_CONFIG,
    ...stored,
    nguongDuBao: { ...DEFAULT_TRO_LY_AI_CONFIG.nguongDuBao, ...((stored.nguongDuBao as object | undefined) ?? {}) },
  };
  const parsed = TroLyAiConfigInput.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_TRO_LY_AI_CONFIG;
}

export type AttentionLevel = 'DO' | 'VANG';
const LEVEL_RANK: Record<AttentionLevel, number> = { DO: 2, VANG: 1 };

/** Mục của trung tâm nhắc hạn (đầu vào). */
export interface ReminderLike {
  loai: ReminderKind;
  id: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };
  khoa: string;
  soTien?: bigint;
}

export interface AttentionItem {
  /** Khóa việc = loại + mã bản ghi nguồn (một bản ghi một việc). */
  khoa: string;
  loai: ReminderKind;
  nguonId: string;
  duAnId: string | null;
  muc: AttentionLevel;
  tieuDe: string;
  lyDo: string;
  hetHan: Date;
  /** Số ngày quá hạn (0 khi chưa quá hạn). */
  soNgayQuaHan: number;
  /** Số ngày còn lại tới hạn (âm khi quá hạn). */
  soNgayConLai: number;
  /** Số tiền chính (đồng). null khi việc không có số tiền hoặc người xem không được xem tiền. */
  soTien: bigint | null;
  deXuat: string;
  /** Số cảnh báo nguồn đã gộp vào việc này. */
  soCanhBao: number;
  /** Khóa nhắc của cảnh báo nặng nhất (để mở mục gốc như trung tâm nhắc hạn). */
  khoaNhac: string;
}

export const KIND_LABELS: Record<ReminderKind, string> = {
  BAO_LANH: 'Bảo lãnh',
  CHUNG_CHI: 'Chứng chỉ hành nghề',
  BAO_HIEM: 'Bảo hiểm',
  KIEM_DINH: 'Kiểm định thiết bị',
  BAO_HANH: 'Bảo hành',
  SUA_CHUA_BAO_HANH: 'Sửa chữa bảo hành',
  NHAT_KY: 'Nhật ký chờ xác nhận',
  TON_TAI_NGHIEM_THU: 'Tồn tại nghiệm thu',
  DE_TRINH: 'Đề trình',
  HOI_DAP: 'Hỏi đáp kỹ thuật',
  TON_TAI: 'Tồn tại hiện trường',
  THANH_TOAN: 'Hạn thanh toán',
  HOA_DON: 'Hóa đơn chưa lập',
  THAY_DOI: 'Thay đổi hợp đồng',
  MOC_HOP_DONG: 'Mốc hợp đồng',
  TIEN_DO: 'Tiến độ',
  CHI_PHI: 'Chi phí',
  CHAM_CONG: 'Chấm công',
  MAY_THI_CONG: 'Máy thi công',
  CHO_DUYET: 'Chờ tôi duyệt',
  TRAM_TRON: 'Trạm trộn',
  DAU_THAU: 'Dự thầu',
  CONG_VIEC: 'Việc được giao',
  NHAN_SU: 'Nhân sự',
  CUOC_HOP: 'Cuộc họp',
  CAMERA: 'Camera công trường',
  SAN_LUONG: 'Sản lượng',
  AN_TOAN: 'An toàn lao động', // M23-1
  BAN_VE: 'Bản vẽ',
  KHO_HO_SO: 'Kho hồ sơ — đến hạn lưu trữ', // M28-2b
  THI_NGHIEM: 'Thí nghiệm — chờ kết quả', // M31-2
  HIEU_CHUAN_CONG_CU: 'Hiệu chuẩn thiết bị đo', // M31-11
  THU_HOI_CONG_CU: 'Thu hồi công cụ dụng cụ', // M31-11
};

/** Đề xuất hành động cố định theo loại (docs/55 mục 4.1) — không do AI viết. */
export const SUGGESTIONS: Record<ReminderKind, string> = {
  BAO_LANH: 'Giao phòng hợp đồng làm gia hạn hoặc thu hồi bảo lãnh',
  CHUNG_CHI: 'Giao phòng hợp đồng nhắc gia hạn chứng chỉ hoặc thay người',
  BAO_HIEM: 'Giao phòng hợp đồng gia hạn bảo hiểm',
  KIEM_DINH: 'Giao phòng thiết bị đặt lịch kiểm định',
  BAO_HANH: 'Giao phòng hợp đồng kiểm tra hồ sơ bảo hành',
  SUA_CHUA_BAO_HANH: 'Giao chỉ huy trưởng xử lý yêu cầu sửa chữa bảo hành',
  NHAT_KY: 'Nhắc chỉ huy trưởng xác nhận nhật ký',
  TON_TAI_NGHIEM_THU: 'Giao chỉ huy trưởng khắc phục tồn tại nghiệm thu',
  DE_TRINH: 'Nhắc người phụ trách trả lời đề trình',
  HOI_DAP: 'Nhắc người phụ trách trả lời hỏi đáp kỹ thuật',
  TON_TAI: 'Giao chỉ huy trưởng sửa tồn tại hiện trường',
  THANH_TOAN: 'Giao kế toán đôn đốc thu (hoặc lên kế hoạch trả) khoản này',
  HOA_DON: 'Giao kế toán lập hóa đơn',
  THAY_DOI: 'Giao phòng hợp đồng đôn đốc chấp thuận thay đổi',
  MOC_HOP_DONG: 'Giao giám đốc dự án lập phương án bám mốc hoặc trình gia hạn',
  TIEN_DO: 'Giao chỉ huy trưởng tăng cường lực lượng cho công việc chậm',
  CHI_PHI: 'Giao giám đốc dự án rà soát chi phí hạng mục',
  CHAM_CONG: 'Nhắc người duyệt chấm công',
  MAY_THI_CONG: 'Giao phòng thiết bị xử lý máy',
  CHO_DUYET: 'Mở chứng từ để duyệt',
  TRAM_TRON: 'Giao trạm trưởng ghi cách xử lý mẻ trộn',
  DAU_THAU: 'Giao phòng kế hoạch chuẩn bị hồ sơ dự thầu',
  CONG_VIEC: 'Mở việc để xử lý hoặc gia hạn',
  NHAN_SU: 'Giao quản trị khóa tài khoản hoặc cập nhật hồ sơ',
  CUOC_HOP: 'Mở cuộc họp',
  CAMERA: 'Giao phòng thiết bị kiểm tra camera',
  SAN_LUONG: 'Giao giám đốc dự án rà soát sản lượng tháng',
  AN_TOAN: 'Giao cán bộ an toàn lập và trình duyệt tài liệu an toàn', // M23-1
  BAN_VE: 'Nhắc người nhận mở bản vẽ mới duyệt và bấm Đã xem',
  KHO_HO_SO: 'Xem danh sách Đến hạn xem xét: giữ lại, đặt giữ hồ sơ hoặc lập đề nghị hủy', // M28-2b
  THI_NGHIEM: 'Giao cán bộ chất lượng liên hệ phòng thí nghiệm lấy kết quả và nhập vào phần mềm', // M31-2
  HIEU_CHUAN_CONG_CU: 'Giao phòng thiết bị đặt lịch hiệu chuẩn, kiểm định thiết bị đo; tạm không dùng thiết bị quá hạn để đo nghiệm thu', // M31-11
  THU_HOI_CONG_CU: 'Giao thủ kho thu hồi công cụ còn giữ hoặc lập biên bản mất', // M31-11
};

/**
 * M23-7 (docs/56 mục 4.7; docs/55 mục 4.1): nguồn "việc cần xử lý" của an toàn. Trong các nhắc AN_TOAN chỉ ba loại thành việc ở trung
 * tâm điều hành — sự cố chưa tiếp nhận quá 24 giờ, giấy phép làm việc quá giờ chưa đóng, tồn tại an toàn nghiêm trọng đã quá hạn sửa —
 * mỗi loại có đề xuất hành động riêng. Các nhắc an toàn khác (thẻ sắp hết hạn, lượt kiểm tra…) vẫn ở trung tâm nhắc hạn.
 */
export const SAFETY_ATTENTION_SOURCES: readonly { tienTo: string; chiKhiQuaHan: boolean; deXuat: string }[] = [
  { tienTo: 'su-co-chua-tiep-nhan:', chiKhiQuaHan: false, deXuat: 'Giao cán bộ an toàn tiếp nhận, phân loại sự cố ngay' },
  { tienTo: 'giay-phep-het-han:', chiKhiQuaHan: false, deXuat: 'Nhắc người cấp giấy phép đóng hoặc gia hạn giấy phép làm việc' },
  { tienTo: 'kiem-tra-nghiem-trong:', chiKhiQuaHan: true, deXuat: 'Giao chỉ huy trưởng khắc phục tồn tại an toàn nghiêm trọng; cân nhắc lập lệnh dừng' },
];

/** Nguồn an toàn của một nhắc AN_TOAN (theo khóa nhắc `AN_TOAN:<tiền tố><mã>:...`); null khi nhắc đó không thành việc cần xử lý. */
export function safetyAttentionSource(r: Pick<ReminderLike, 'loai' | 'khoa' | 'muc'>): (typeof SAFETY_ATTENTION_SOURCES)[number] | null {
  if (r.loai !== 'AN_TOAN') return null;
  const source = SAFETY_ATTENTION_SOURCES.find((s) => r.khoa.startsWith(`AN_TOAN:${s.tienTo}`));
  if (!source) return null;
  if (source.chiKhiQuaHan && r.muc.daysLeft >= 0) return null;
  return source;
}

export function attentionKey(loai: string, sourceId: string): string {
  return `${loai}:${sourceId}`;
}

function levelOf(r: ReminderLike): AttentionLevel {
  return r.muc.kind === 'QUA_HAN' ? 'DO' : 'VANG';
}

function reasonOf(r: ReminderLike): string {
  const d = r.muc.daysLeft;
  if (r.muc.kind === 'QUA_HAN') return `${r.moTa} — quá hạn ${-d} ngày.`;
  if (d === 0) return `${r.moTa} — đến hạn hôm nay.`;
  return `${r.moTa} — còn ${d} ngày đến hạn.`;
}

/**
 * Gom mục nhắc hạn thành việc cần xử lý: một bản ghi nguồn một việc, lấy cảnh báo nặng nhất (mức cao hơn, rồi quá hạn lâu hơn).
 * `canSeeMoney(duAnId)` false thì số tiền là null (không dùng để xếp hạng).
 */
export function buildAttentionItems(reminders: readonly ReminderLike[], canSeeMoney: (duAnId: string | null) => boolean): AttentionItem[] {
  const groups = new Map<string, ReminderLike[]>();
  for (const r of reminders) {
    if (r.loai === 'AN_TOAN' && !safetyAttentionSource(r)) continue; // M23-7
    const key = attentionKey(r.loai, r.id);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  const out: AttentionItem[] = [];
  for (const [khoa, list] of groups) {
    const worst = [...list].sort((a, b) => LEVEL_RANK[levelOf(b)] - LEVEL_RANK[levelOf(a)] || a.muc.daysLeft - b.muc.daysLeft)[0]!;
    const moneyValues = list.map((r) => r.soTien).filter((v): v is bigint => typeof v === 'bigint');
    const money = moneyValues.length && canSeeMoney(worst.duAnId) ? moneyValues.reduce((a, b) => (a > b ? a : b)) : null;
    out.push({
      khoa,
      loai: worst.loai,
      nguonId: worst.id,
      duAnId: worst.duAnId,
      muc: levelOf(worst),
      tieuDe: `${KIND_LABELS[worst.loai]}: ${worst.moTa}`,
      lyDo: reasonOf(worst),
      hetHan: worst.hetHan,
      soNgayQuaHan: Math.max(0, -worst.muc.daysLeft),
      soNgayConLai: worst.muc.daysLeft,
      soTien: money,
      deXuat: safetyAttentionSource(worst)?.deXuat ?? SUGGESTIONS[worst.loai],
      soCanhBao: list.length,
      khoaNhac: worst.khoa,
    });
  }
  return out;
}

/** Quy tắc xếp hạng hiện trên màn hình (docs/55 mục 4.1). */
export const RANKING_RULE =
  'Xếp theo: mức (đỏ trước vàng) → loại theo thứ tự ưu tiên cấu hình (mặc định việc có tiền và mốc hợp đồng trước) → quá hạn lâu hơn trước → số tiền lớn hơn trước (chỉ khi bạn được xem tiền) → hạn sớm hơn trước.';

export function rankAttentionItems(items: readonly AttentionItem[], priority: readonly ReminderKind[]): AttentionItem[] {
  const order = new Map(priority.map((k, i) => [k, i]));
  const rankOf = (k: ReminderKind) => order.get(k) ?? priority.length;
  return [...items].sort((a, b) => {
    if (a.muc !== b.muc) return LEVEL_RANK[b.muc] - LEVEL_RANK[a.muc];
    if (rankOf(a.loai) !== rankOf(b.loai)) return rankOf(a.loai) - rankOf(b.loai);
    if (a.soNgayQuaHan !== b.soNgayQuaHan) return b.soNgayQuaHan - a.soNgayQuaHan;
    if (a.soTien !== null || b.soTien !== null) {
      if (a.soTien === null) return 1;
      if (b.soTien === null) return -1;
      if (a.soTien !== b.soTien) return a.soTien > b.soTien ? -1 : 1;
    }
    if (a.hetHan.getTime() !== b.hetHan.getTime()) return a.hetHan.getTime() - b.hetHan.getTime();
    return a.khoa.localeCompare(b.khoa);
  });
}

export type ViewerStatus = 'DA_XEM' | 'TAM_AN' | 'DA_GIAO_VIEC';
export interface ViewerState {
  itemKey: string;
  level: AttentionLevel;
  status: ViewerStatus;
  hiddenUntil: Date | null;
  workTaskId: string | null;
}

/**
 * Ẩn tạm không làm mất việc: còn ẩn khi hôm nay < ngày hết ẩn VÀ mức hiện tại không nặng hơn mức lúc ẩn.
 * Đến ngày hoặc mức nặng lên thì hiện lại (docs/55 mục 3.1; kiểm thử M22 số 1).
 */
export function isHidden(state: ViewerState | undefined, current: AttentionLevel, at: Date): boolean {
  if (!state || state.status !== 'TAM_AN' || !state.hiddenUntil) return false;
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (day(at) >= day(state.hiddenUntil)) return false;
  return LEVEL_RANK[current] <= LEVEL_RANK[state.level];
}
