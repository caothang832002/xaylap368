// M28-13 (docs/61 mục 3.8, 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): cấu hình `khoHoSo.timTheoNghia` — tìm theo nghĩa (câu mô tả → ảnh, trang
// bản scan, bản vẽ PDF, đoạn ghi âm, cảnh video). Mặc định TẮT: 368 bật khi đã cài tiến trình mô hình trên máy chủ của mình.
// - `diaChi`: địa chỉ tiến trình mô hình nhúng chạy tách rời TRÊN CHÍNH MÁY CHỦ (chỉ chấp nhận máy này: localhost, 127.x, ::1) —
//   không gửi tệp ra ngoài. Trống = chưa cài, tìm theo nghĩa không chạy, tìm toàn văn M28-7 vẫn chạy như cũ.
// - Giới hạn lập chỉ mục: loại tệp, dung lượng, khung giờ chạy (giờ Việt Nam), số đoạn tối đa mỗi tệp.
// - Điểm tối thiểu (0–10.000, theo độ giống cosin × 10.000): dưới mức này không coi là khớp nghĩa.
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { parseInput } from '../../common/validation.js';
import type { Prisma } from '../../generated/prisma/client.js';

export const SEMANTIC_KEY = 'khoHoSo.timTheoNghia';
export const MAX_EMBED_ATTEMPTS = 3;

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải có dạng HH:mm.');
const extension = z.string().trim().toLowerCase().regex(/^[a-z0-9]{2,5}$/, 'Đuôi tệp chỉ gồm chữ và số, không có dấu chấm.');

export const TimTheoNghiaInput = z
  .object({
    bat: z.boolean(),
    /** Địa chỉ tiến trình mô hình trên chính máy chủ, ví dụ http://127.0.0.1:8765. Trống = chưa cài. */
    diaChi: z.string().trim().max(200).default(''),
    /** Tên mô hình đã cài (ghi vào chỉ mục để biết phải lập lại khi đổi mô hình). */
    moHinh: z.string().trim().min(1).max(100),
    loaiTep: z.array(extension).min(1).max(40),
    dungLuongToiDaMb: z.number().int().min(1).max(4096),
    /** Lập chỉ mục chỉ chạy trong khung giờ này (giờ Việt Nam); tu = den nghĩa là chạy cả ngày. */
    gioChay: z.object({ tu: timeOfDay, den: timeOfDay }).strict(),
    soDoanToiDaMoiTep: z.number().int().min(1).max(20_000),
    diemToiThieu: z.number().int().min(0).max(10_000),
    /**
     * M28-13c: điểm tối thiểu riêng cho đoạn ẢNH và CẢNH VIDEO (so câu chữ với hình). Mô hình chữ – ảnh (CLIP) cho độ giống chữ–ảnh thấp
     * hơn hẳn chữ–chữ (ảnh đúng nghĩa thường chỉ 0,25–0,33), nên dùng chung ngưỡng chữ thì ảnh không bao giờ ra. Trống = dùng `diemToiThieu`.
     */
    diemToiThieuAnh: z.number().int().min(0).max(10_000).optional(),
    /**
     * RS-2312b: khoảng cách tối đa (0–10.000) tới điểm cao nhất của CÙNG NHÓM đoạn trong một lượt tìm (nhóm chữ: trang, ghi âm; nhóm hình:
     * ảnh, cảnh video). Tài liệu có điểm thấp hơn điểm cao nhất quá mức này thì không coi là khớp nghĩa, dù đã trên ngưỡng tối thiểu
     * (mô hình chữ đang chạy cho mọi tài liệu điểm 0,91–0,98 nên ngưỡng cố định không phân biệt được). Trống = không cắt (như cũ).
     * Không đặt sẵn giá trị: chọn theo phân bố điểm thật trong tệp tự kiểm (`timThu[].theoLoai.*`).
     */
    khoangCachToiDa: z.number().int().min(0).max(10_000).optional(),
    /** Số tài liệu khớp nghĩa tối đa đưa vào xếp hạng lai mỗi lượt tìm. */
    soKetQuaNghiaToiDa: z.number().int().min(1).max(1000),
    /** M28-13d: lập chỉ mục cả ảnh hiện trường đính kèm nhật ký thi công M2 (chỉ đuôi ảnh có trong `loaiTep`). Cấu hình cũ chưa có → bật. */
    anhNhatKy: z.boolean().default(true),
  })
  .strict();
export type TimTheoNghiaConfig = z.infer<typeof TimTheoNghiaInput>;

export const DEFAULT_TIM_THEO_NGHIA: TimTheoNghiaConfig = {
  bat: false,
  diaChi: '',
  moHinh: 'google/embeddinggemma-2',
  loaiTep: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'mp3', 'm4a', 'wav', 'ogg', 'mp4', 'mov', 'webm'],
  dungLuongToiDaMb: 500,
  gioChay: { tu: '19:00', den: '06:00' },
  soDoanToiDaMoiTep: 2000,
  diemToiThieu: 3500,
  soKetQuaNghiaToiDa: 200,
  anhNhatKy: true,
};

/** Chỉ chấp nhận địa chỉ trên chính máy chủ (không gửi tệp kho hồ sơ ra ngoài — docs/61 mục 4.7, 4.8). */
export function isLocalAddress(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

type SettingReader = { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: Prisma.JsonValue } | null> } };

export async function timTheoNghiaConfig(db: SettingReader): Promise<TimTheoNghiaConfig> {
  const row = await db.appSetting.findUnique({ where: { key: SEMANTIC_KEY } });
  if (!row) return DEFAULT_TIM_THEO_NGHIA;
  const parsed = TimTheoNghiaInput.safeParse(row.value);
  if (!parsed.success) return DEFAULT_TIM_THEO_NGHIA;
  // Cấu hình cũ bị sửa tay sang địa chỉ ngoài: coi như chưa cài.
  return parsed.data.diaChi && !isLocalAddress(parsed.data.diaChi) ? { ...parsed.data, diaChi: '' } : parsed.data;
}

export function acceptedTimTheoNghia(value: unknown): Prisma.InputJsonValue {
  const body = parseInput(TimTheoNghiaInput, value);
  if (body.diaChi && !isLocalAddress(body.diaChi)) {
    throw new BadRequestException('Địa chỉ tiến trình mô hình phải ở trên chính máy chủ (localhost, 127.0.0.1 hoặc ::1) — tài liệu kho không gửi ra ngoài.');
  }
  if (body.bat && !body.diaChi) throw new BadRequestException('Muốn bật tìm theo nghĩa phải ghi địa chỉ tiến trình mô hình đã cài trên máy chủ.');
  return { ...body, loaiTep: [...new Set(body.loaiTep)] } as unknown as Prisma.InputJsonValue;
}

/** M28-13c: điểm tối thiểu (0–10.000) theo loại đoạn: ảnh, cảnh video dùng `diemToiThieuAnh` nếu có. */
export function minScoreOf(config: Pick<TimTheoNghiaConfig, 'diemToiThieu' | 'diemToiThieuAnh'>, kind: 'TRANG' | 'ANH' | 'AM_THANH' | 'VIDEO'): number {
  return (kind === 'ANH' || kind === 'VIDEO') && config.diemToiThieuAnh !== undefined ? config.diemToiThieuAnh : config.diemToiThieu;
}

/** RS-2312b: nhóm so điểm cao nhất — chữ (trang, ghi âm) hay hình (ảnh, cảnh video). */
export function scoreGroupOf(kind: 'TRANG' | 'ANH' | 'AM_THANH' | 'VIDEO'): 'CHU' | 'HINH' {
  return kind === 'ANH' || kind === 'VIDEO' ? 'HINH' : 'CHU';
}

/**
 * RS-2312b: khoảng cách tối đa dạng độ giống cosin (−1…1) để đưa vào câu truy vấn. Trống = 2, tức không cắt gì (mọi điểm đều cách điểm cao
 * nhất không quá 2).
 */
export function maxGapOf(config: Pick<TimTheoNghiaConfig, 'khoangCachToiDa'>): number {
  return config.khoangCachToiDa === undefined ? 2 : config.khoangCachToiDa / 10_000;
}

/** Đuôi tệp (chữ thường, không dấu chấm). */
export function extensionOf(fileName: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(fileName);
  return match ? match[1]!.toLowerCase() : '';
}

/** Loại đoạn theo đuôi tệp: trang (PDF), ảnh, âm thanh, video. */
export function mediaKindOf(fileName: string): 'TRANG' | 'ANH' | 'AM_THANH' | 'VIDEO' | null {
  const ext = extensionOf(fileName);
  if (ext === 'pdf') return 'TRANG';
  if (['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'heic'].includes(ext)) return 'ANH';
  if (['mp3', 'm4a', 'wav', 'ogg', 'aac', 'flac', 'amr', 'opus'].includes(ext)) return 'AM_THANH';
  if (['mp4', 'mov', 'webm', 'mkv', 'avi', '3gp'].includes(ext)) return 'VIDEO';
  return null;
}
