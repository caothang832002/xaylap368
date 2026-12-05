// M28-6 (docs/61 mục 3.7, 4.7; PL-17, PL-18 — CHUA-DOI-CHIEU): cấu hình `khoHoSo.trichChu` — bật trích chữ, số trang OCR tối đa, mẫu nhận
// số – ngày – trích yếu (biểu thức, có mặc định), khung giờ chạy hàng đợi lớn. Địa chỉ dịch vụ OCR KHÔNG nằm ở đây: dùng chung
// `docPhieu.dichVuOcr` của M22 (trống = chỉ trích chữ có sẵn, không OCR). Dịch vụ OCR bị khai là "ngoài" thì kho hồ sơ không dùng
// (`external` luôn false — docs/61 mục 4.7).
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { parseInput } from '../../common/validation.js';
import { Prisma } from '../../generated/prisma/client.js';

export const TEXT_EXTRACT_KEY = 'khoHoSo.trichChu';
/** Số lần thử tối đa của một việc trích chữ (docs/61 mục 4.7). */
export const MAX_EXTRACT_ATTEMPTS = 3;

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải có dạng HH:mm.');

/** Biểu thức do 368 cấu hình: giới hạn độ dài, phải biên dịch được. Bắt buộc nhóm đặt tên cho ngày. */
const pattern = z.string().trim().min(1).max(300).superRefine((value, ctx) => {
  try {
    new RegExp(value, 'iu');
  } catch {
    ctx.addIssue({ code: 'custom', message: `Biểu thức không hợp lệ: ${value}` });
  }
});
const datePattern = pattern.refine((v) => v.includes('(?<d>') && v.includes('(?<m>') && v.includes('(?<y>'), {
  message: 'Mẫu ngày phải có ba nhóm đặt tên (?<d>…), (?<m>…), (?<y>…).',
});

export const TrichChuInput = z
  .object({
    bat: z.boolean(),
    /** OCR chỉ đọc đến trang này của một tệp (mặc định 200). */
    soTrangOcrToiDa: z.number().int().min(1).max(5000),
    /** PDF có chữ trung bình mỗi trang ít hơn số ký tự này được coi là bản quét. */
    kyTuToiThieuMoiTrang: z.number().int().min(1).max(5000),
    /** Tệp từ số trang này trở lên chỉ chạy trong khung giờ `gioChayLon` (giờ Việt Nam). */
    soTrangLon: z.number().int().min(1).max(100_000),
    gioChayLon: z.object({ tu: timeOfDay, den: timeOfDay }).strict(),
    /** Mẫu trên từng dòng của trang đầu; nhóm 1 là giá trị (riêng ngày: nhóm đặt tên d, m, y). */
    mau: z
      .object({
        so: z.array(pattern).min(1).max(20),
        ngay: z.array(datePattern).min(1).max(20),
        trichYeu: z.array(pattern).min(1).max(20),
        noiBanHanh: z.array(pattern).min(1).max(20),
        nguoiKy: z.array(pattern).min(1).max(20),
      })
      .strict(),
  })
  .strict();
export type TrichChuConfig = z.infer<typeof TrichChuInput>;

export const DEFAULT_TRICH_CHU_CONFIG: TrichChuConfig = {
  bat: true,
  soTrangOcrToiDa: 200,
  kyTuToiThieuMoiTrang: 20,
  soTrangLon: 50,
  gioChayLon: { tu: '19:00', den: '06:00' },
  mau: {
    so: ['^\\s*S[ốo]\\s*[:.]?\\s*([0-9A-Za-zĐđ][0-9A-Za-zĐđ./\\-]*)'],
    ngay: [
      'ng[àa]y\\s+(?<d>\\d{1,2})\\s+th[áa]ng\\s+(?<m>\\d{1,2})\\s+n[ăa]m\\s+(?<y>\\d{4})',
      '(?<d>\\d{1,2})[/.\\-](?<m>\\d{1,2})[/.\\-](?<y>\\d{4})',
    ],
    trichYeu: ['^\\s*(?:V/v|V\\.v|Về việc|Trích yếu)\\s*[:.]?\\s*(.{3,})$'],
    noiBanHanh: ['^\\s*((?:TỔNG CÔNG TY|CÔNG TY|ỦY BAN|UỶ BAN|UBND|SỞ|BỘ|BAN|CHI NHÁNH|TRUNG TÂM)\\b[^\\n]{2,})$'],
    nguoiKy: ['^\\s*(\\p{Lu}\\p{Ll}+(?:\\s+\\p{Lu}\\p{Ll}+){1,4})\\s*$'],
  },
};

export async function trichChuConfig(db: { appSetting: { findUnique(args: { where: { key: string } }): Promise<{ value: Prisma.JsonValue } | null> } }): Promise<TrichChuConfig> {
  const row = await db.appSetting.findUnique({ where: { key: TEXT_EXTRACT_KEY } });
  if (!row) return DEFAULT_TRICH_CHU_CONFIG;
  const parsed = TrichChuInput.safeParse(row.value);
  return parsed.success ? parsed.data : DEFAULT_TRICH_CHU_CONFIG;
}

export function acceptedTrichChu(value: unknown): Prisma.InputJsonValue {
  const body = parseInput(TrichChuInput, value);
  if (body.gioChayLon.tu === body.gioChayLon.den) throw new BadRequestException('Khung giờ chạy hàng đợi lớn: giờ bắt đầu và kết thúc không được trùng nhau.');
  return body as unknown as Prisma.InputJsonValue;
}

/** Giờ Việt Nam (UTC+7, không đổi giờ mùa hè) dưới dạng số phút trong ngày. */
function vnMinutes(at: Date): number {
  const total = Math.floor(at.getTime() / 60_000) + 7 * 60;
  return ((total % 1440) + 1440) % 1440;
}
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Đang trong khung giờ chạy việc lớn? Khung vắt qua nửa đêm (19:00–06:00) được hỗ trợ. */
export function inBigJobWindow(at: Date, window: { tu: string; den: string }): boolean {
  const now = vnMinutes(at);
  const from = toMinutes(window.tu);
  const to = toMinutes(window.den);
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** Thời điểm sớm nhất sau `at` bắt đầu khung giờ (nếu đang trong khung thì trả `at`). */
export function nextBigJobStart(at: Date, window: { tu: string; den: string }): Date {
  if (inBigJobWindow(at, window)) return at;
  const delta = (toMinutes(window.tu) - vnMinutes(at) + 1440) % 1440;
  const start = new Date(Math.floor(at.getTime() / 60_000) * 60_000 + delta * 60_000);
  return start;
}
