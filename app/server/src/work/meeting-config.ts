// M30-8 (docs/63 mục 3.4, 3.5, 6.9): cấu hình cuộc họp. Khóa AppSetting `cuocHop`.
// Mốc nhắc nằm ở đây (màn hình 9). Khóa `lich` là của M30-11.
// Giá trị hỏng hoặc thiếu thì về mặc định của từng trường, không nới quy tắc.
import type { PrismaService } from '../prisma/prisma.service.js';

export const CUOC_HOP_SETTING_KEY = 'cuocHop';

export interface MeetingKindOption {
  ma: string;
  ten: string;
}

export interface CuocHopConfig {
  loai: MeetingKindOption[];
  /** Mốc nhắc trước giờ, số phút. */
  mocNhacPhut: number[];
  /** Nhắc trước bấy nhiêu ngày lịch khi cuộc họp có người ngoài. 0 = không nhắc theo ngày. */
  mocNhacNgayCoNguoiNgoai: number;
  /** M30-9 sẽ dùng khi lưu PDF. Mặc định bật. Việc này không sinh PDF. */
  luuVaoKho: boolean;
  /** Nút Vào họp hiện từ bấy nhiêu phút trước giờ bắt đầu. */
  cuaSoVaoHopPhut: number;
  /** Quá bấy nhiêu ngày làm việc sau giờ kết thúc mà còn DU_KIEN thì nhắc ghi đã họp. */
  ngayNhacChuaGhi: number;
}

export const DEFAULT_MEETING_KINDS: readonly MeetingKindOption[] = [
  { ma: 'GIAO_BAN_TUAN', ten: 'Giao ban tuần' },
  { ma: 'HOP_DU_AN', ten: 'Họp dự án' },
  { ma: 'HOP_KY_THUAT_HIEN_TRUONG', ten: 'Họp kỹ thuật hiện trường' },
  { ma: 'HOP_CHU_DAU_TU', ten: 'Họp với chủ đầu tư – tư vấn giám sát' },
  { ma: 'HOP_NOI_BO_PHONG', ten: 'Họp nội bộ phòng' },
  { ma: 'KHAC', ten: 'Khác' },
];

export const DEFAULT_CUOC_HOP_CONFIG: CuocHopConfig = {
  loai: DEFAULT_MEETING_KINDS.map((item) => ({ ...item })),
  mocNhacPhut: [15],
  mocNhacNgayCoNguoiNgoai: 1,
  luuVaoKho: true,
  cuaSoVaoHopPhut: 15,
  ngayNhacChuaGhi: 2,
};

const KIND_CODE = /^[A-Z0-9_]{1,40}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function kindsFrom(value: unknown): MeetingKindOption[] {
  if (!Array.isArray(value)) return DEFAULT_CUOC_HOP_CONFIG.loai.map((item) => ({ ...item }));
  const out: MeetingKindOption[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.ma !== 'string' || typeof item.ten !== 'string') continue;
    const ma = item.ma.trim();
    const ten = item.ten.trim();
    if (!KIND_CODE.test(ma) || ten.length < 1 || ten.length > 200 || seen.has(ma)) continue;
    seen.add(ma);
    out.push({ ma, ten });
  }
  return out.length > 0 ? out : DEFAULT_CUOC_HOP_CONFIG.loai.map((item) => ({ ...item }));
}

function minutesFrom(value: unknown): number[] {
  if (!Array.isArray(value)) return [...DEFAULT_CUOC_HOP_CONFIG.mocNhacPhut];
  if (value.length === 0) return [];
  const minutes = value.filter((item): item is number => typeof item === 'number' && Number.isInteger(item) && item >= 1 && item <= 1440);
  if (minutes.length !== value.length) return [...DEFAULT_CUOC_HOP_CONFIG.mocNhacPhut];
  return [...new Set(minutes)].sort((a, b) => a - b);
}

/** Đọc cấu hình đã lưu. Từng trường sai kiểu thì lấy mặc định của trường đó. */
export function cuocHopConfigFrom(value: unknown): CuocHopConfig {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_CUOC_HOP_CONFIG;
  return {
    loai: kindsFrom(stored.loai),
    mocNhacPhut: minutesFrom(stored.mocNhacPhut),
    mocNhacNgayCoNguoiNgoai: intIn(stored.mocNhacNgayCoNguoiNgoai, 0, 30, base.mocNhacNgayCoNguoiNgoai),
    luuVaoKho: bool(stored.luuVaoKho, base.luuVaoKho),
    cuaSoVaoHopPhut: intIn(stored.cuaSoVaoHopPhut, 0, 240, base.cuaSoVaoHopPhut),
    ngayNhacChuaGhi: intIn(stored.ngayNhacChuaGhi, 0, 30, base.ngayNhacChuaGhi),
  };
}

export async function cuocHopConfig(db: Pick<PrismaService, 'appSetting'>): Promise<CuocHopConfig> {
  const row = await db.appSetting.findUnique({ where: { key: CUOC_HOP_SETTING_KEY } });
  return cuocHopConfigFrom(row?.value);
}
