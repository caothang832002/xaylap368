// M22-6 (docs/55 mục 3.3, 4.5, 4.10; PL-16, PL-17 — CHUA-DOI-CHIEU): ẢNH HIỆN TRƯỜNG CÓ DẤU.
// - Cấu hình `anhHienTruong` (AppSetting): loại chứng từ cần ảnh chụp trong ứng dụng, ngưỡng lệch giờ, giờ gửi muộn, mẫu dấu, có in dấu bản xem.
//   Giá trị mặc định chờ 368 xác nhận (docs/55 mục 9 điểm 4).
// - Bản in dấu: chữ in lên góc dưới trái của BẢN SAO (JPEG mã hóa lại nên không còn siêu dữ liệu của tệp gốc); tệp gốc giữ nguyên để giữ mã băm.
//   Chữ in trên ảnh bỏ dấu tiếng Việt (bộ chữ điểm ảnh 5×7 tự vẽ, không dùng thư viện ngoài); nội dung đủ dấu lưu ở `stampText`.
// - Độ tin cậy ảnh: chỉ CẢNH BÁO, không chặn lưu. Ghi vào LegalCheckResult dưới PL-16 khi chứng từ chủ được trình, xác nhận.
// - Khóa chứng cứ: bản ghi chủ đã xác nhận, ký, ghi sổ → ảnh không xóa được (chỉ đánh dấu "không dùng" có lý do).
// Dấu thời gian do phần mềm ghi, không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực (PL-16, CHUA-DOI-CHIEU).
import { createRequire } from 'node:module';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { pickRule, checkResult, type LegalRuleRow } from '../legal/rules.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';

type ScopedTx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
/** Đủ để khóa chứng cứ: PrismaService, ScopedPrisma hoặc giao dịch của chúng. */
interface AttachmentUpdater {
  attachment: { updateMany(args: { where: { entityType: string; entityId: string; evidenceLocked: boolean }; data: { evidenceLocked: boolean } }): Promise<{ count: number }> };
}

const require = createRequire(import.meta.url);

export const ANH_HIEN_TRUONG_SETTING_KEY = 'anhHienTruong';
export const PL16_PHOTO_RULE = 'PL-16-ANH-HIEN-TRUONG';
export const TIMESTAMP_NOTE = 'Dấu thời gian do phần mềm ghi, không phải dấu thời gian của tổ chức cung cấp dịch vụ chứng thực (PL-16, CHUA-DOI-CHIEU).';

/** Nguồn ảnh người dùng được gửi. AI_TRICH (đọc phiếu) và CAMERA (M24) chỉ máy chủ đặt. */
export const CLIENT_CAPTURE_SOURCES = ['UNG_DUNG', 'THU_VIEN', 'TAI_LEN'] as const;
export type ClientCaptureSource = (typeof CLIENT_CAPTURE_SOURCES)[number];

export const STAMP_PARTS = ['TEN_DU_AN', 'GIO_CHUP', 'TOA_DO', 'NGUOI_CHUP', 'MA_BAM'] as const;
export type StampPart = (typeof STAMP_PARTS)[number];

export const AnhHienTruongConfigInput = z
  .object({
    /** Loại chứng từ (entityType) cần ảnh chụp trong ứng dụng — ảnh thư viện, tải lên chỉ bị cảnh báo. */
    loaiCanChupTrongUngDung: z.array(z.string().regex(/^[A-Za-z]{1,60}$/)).max(50),
    /** Lệch giờ điện thoại so với máy chủ (giây) vượt ngưỡng thì cảnh báo. */
    nguongLechGioGiay: z.number().int().min(0).max(86_400),
    /** Ảnh chụp khi mất mạng, gửi sau quá số giờ này thì cảnh báo "gửi muộn". */
    guiMuonSauGio: z.number().int().min(1).max(720),
    /** Các phần in lên ảnh, theo thứ tự. */
    mauDau: z.array(z.enum(STAMP_PARTS)).min(1).max(STAMP_PARTS.length),
    /** Có in dấu lên bản xem hay không. */
    inDauBanXem: z.boolean(),
  })
  .strict();
export type AnhHienTruongConfig = z.infer<typeof AnhHienTruongConfigInput>;

export const DEFAULT_ANH_HIEN_TRUONG_CONFIG: AnhHienTruongConfig = {
  // Nhật ký, nghiệm thu, phiếu kho, tồn tại (và ảnh sau sửa), báo hỏng máy.
  loaiCanChupTrongUngDung: ['SiteDiary', 'AcceptanceRecord', 'StockVoucher', 'SiteIssue', 'SiteIssueFix', 'WorkOrder'],
  nguongLechGioGiay: 300,
  guiMuonSauGio: 24,
  mauDau: [...STAMP_PARTS],
  inDauBanXem: true,
};

export function anhHienTruongConfigOf(value: unknown): AnhHienTruongConfig {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const parsed = AnhHienTruongConfigInput.safeParse({ ...DEFAULT_ANH_HIEN_TRUONG_CONFIG, ...stored });
  return parsed.success ? parsed.data : DEFAULT_ANH_HIEN_TRUONG_CONFIG;
}

export async function anhHienTruongConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<AnhHienTruongConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: ANH_HIEN_TRUONG_SETTING_KEY } });
  return anhHienTruongConfigOf(row?.value);
}

// ------------------------------------------------------------------ Lệch giờ, khoảng cách, độ tin cậy

/** Lệch giờ (giây, làm tròn): giờ điện thoại lúc gửi trừ giờ máy chủ nhận. Dương = điện thoại nhanh. */
export function clockSkewSeconds(deviceSentAt: Date | null, serverReceivedAt: Date): number | null {
  if (!deviceSentAt) return null;
  return Math.round((deviceSentAt.getTime() - serverReceivedAt.getTime()) / 1000);
}

/** Khoảng cách theo đường tròn lớn (mét, làm tròn), bán kính Trái Đất 6.371.000 m. */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a))));
}

export interface PhotoTrustInput {
  entityType: string;
  mimeType: string;
  captureSource: string;
  capturedAt: Date | null;
  receivedAt: Date;
  clockSkewSeconds: number | null;
  queuedOffline: boolean;
  latitude: unknown;
  longitude: unknown;
}

export interface ProjectSite {
  siteLatitude: unknown;
  siteLongitude: unknown;
  siteRadiusM: number;
}

export type PhotoTrustCode = 'KHONG_CHUP_TRONG_UNG_DUNG' | 'LECH_GIO' | 'GUI_MUON' | 'NGOAI_CONG_TRUONG' | 'KHONG_VI_TRI';
export interface PhotoTrustWarning {
  ma: PhotoTrustCode;
  noiDung: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(String(value));
  return Number.isFinite(n) ? n : null;
}

/** Cảnh báo độ tin cậy của một ảnh (docs/55 mục 4.5). Không cảnh báo nào chặn việc lưu. Tệp không phải ảnh thì không xét. */
export function photoTrustWarnings(photo: PhotoTrustInput, site: ProjectSite | null, cfg: AnhHienTruongConfig): PhotoTrustWarning[] {
  if (!photo.mimeType.startsWith('image/')) return [];
  if (photo.captureSource === 'CAMERA' || photo.captureSource === 'AI_TRICH') return [];
  const out: PhotoTrustWarning[] = [];
  if ((photo.captureSource === 'THU_VIEN' || photo.captureSource === 'TAI_LEN') && cfg.loaiCanChupTrongUngDung.includes(photo.entityType)) {
    out.push({ ma: 'KHONG_CHUP_TRONG_UNG_DUNG', noiDung: 'Ảnh không chụp trong ứng dụng.' });
  }
  if (photo.clockSkewSeconds !== null && Math.abs(photo.clockSkewSeconds) > cfg.nguongLechGioGiay) {
    out.push({ ma: 'LECH_GIO', noiDung: `Giờ điện thoại lệch ${Math.abs(photo.clockSkewSeconds)} giây so với máy chủ.` });
  }
  if (photo.queuedOffline && photo.capturedAt && photo.receivedAt.getTime() - photo.capturedAt.getTime() > cfg.guiMuonSauGio * 3_600_000) {
    out.push({ ma: 'GUI_MUON', noiDung: `Ảnh chụp khi mất mạng, gửi muộn quá ${cfg.guiMuonSauGio} giờ.` });
  }
  const siteLat = num(site?.siteLatitude);
  const siteLon = num(site?.siteLongitude);
  if (site && siteLat !== null && siteLon !== null) {
    const lat = num(photo.latitude);
    const lon = num(photo.longitude);
    if (lat === null || lon === null) {
      out.push({ ma: 'KHONG_VI_TRI', noiDung: 'Ảnh không có vị trí.' });
    } else {
      const distance = distanceMeters(siteLat, siteLon, lat, lon);
      if (distance > site.siteRadiusM) {
        out.push({ ma: 'NGOAI_CONG_TRUONG', noiDung: `Chụp ngoài công trường (cách ${distance.toLocaleString('vi-VN')} m).` });
      }
    }
  }
  return out;
}

/** M22-6b: khoảng cách (m) từ ảnh tới tâm công trường; dự án chưa có tọa độ hoặc ảnh không có vị trí thì null. */
export function siteDistanceM(photo: Pick<PhotoTrustInput, 'latitude' | 'longitude'>, site: ProjectSite | null): number | null {
  const siteLat = num(site?.siteLatitude);
  const siteLon = num(site?.siteLongitude);
  const lat = num(photo.latitude);
  const lon = num(photo.longitude);
  if (siteLat === null || siteLon === null || lat === null || lon === null) return null;
  return distanceMeters(siteLat, siteLon, lat, lon);
}

// ------------------------------------------------------------------ Nội dung dấu

/** Giờ Việt Nam dạng dd/MM/yyyy HH:mm:ss. */
export function vietnamTime(at: Date): string {
  const v = new Date(at.getTime() + 7 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(v.getUTCDate())}/${p(v.getUTCMonth() + 1)}/${v.getUTCFullYear()} ${p(v.getUTCHours())}:${p(v.getUTCMinutes())}:${p(v.getUTCSeconds())}`;
}

export interface StampSource {
  projectName: string | null;
  capturedAt: Date | null;
  receivedAt: Date;
  latitude: unknown;
  longitude: unknown;
  capturedByName: string | null;
  sha256: string;
}

/** Nội dung dấu theo mẫu cấu hình, mỗi phần một dòng. */
export function stampLines(src: StampSource, parts: readonly StampPart[]): string[] {
  return parts.map((part) => {
    switch (part) {
      case 'TEN_DU_AN':
        return `Dự án: ${src.projectName ?? '—'}`;
      case 'GIO_CHUP':
        return src.capturedAt ? `Chụp: ${vietnamTime(src.capturedAt)}` : `Nhận: ${vietnamTime(src.receivedAt)} (không có giờ chụp)`;
      case 'TOA_DO': {
        const lat = num(src.latitude);
        const lon = num(src.longitude);
        return lat !== null && lon !== null ? `Tọa độ: ${lat.toFixed(6)}, ${lon.toFixed(6)}` : 'Tọa độ: không có';
      }
      case 'NGUOI_CHUP':
        return `Người chụp: ${src.capturedByName ?? '—'}`;
      case 'MA_BAM':
        return `Mã băm: ${src.sha256.slice(0, 8)}`;
    }
  });
}

/** Bỏ dấu tiếng Việt, viết hoa để in bằng bộ chữ 5×7. */
export function asciiStamp(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase().replace(/—/g, '-');
}

// ------------------------------------------------------------------ In dấu lên ảnh (JPEG/PNG)

// Bộ chữ điểm ảnh 5×7 tự vẽ (mỗi ký tự 7 hàng, 5 bit).
const FONT: Record<string, string> = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110',
  D: '11110100011000110001100011000111110', E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001', I: '01110001000010000100001000010001110',
  J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000', Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100', U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111',
  '0': '01110100011001110101110011000101110', '1': '00100011000010000100001000010001110', '2': '01110100010000100010001000100011111',
  '3': '11111000100010000010000011000101110', '4': '00010001100101010010111110001000010', '5': '11111100001111000001000011000101110',
  '6': '00110010001000011110100011000101110', '7': '11111000010001000100010000100001000', '8': '01110100011000101110100011000101110',
  '9': '01110100011000101111000010001001100',
  ' ': '00000000000000000000000000000000000', ':': '00000011000110000000011000110000000', '.': '00000000000000000000000000110001100',
  ',': '00000000000000000000011000010001000', '-': '00000000000000011111000000000000000', '/': '00001000100001000100010000100010000',
  '(': '00010001000100001000010000010000010', ')': '01000001000001000010000100010001000', '?': '01110100010000100010001000000000100',
  '+': '00000001000010011111001000010000000', '_': '00000000000000000000000000000011111', '=': '00000000001111100000111110000000000',
};

interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}
interface JpegApi {
  decode(buf: Buffer, opts: { useTArray: boolean; formatAsRGBA: boolean; maxResolutionInMP?: number }): Rgba;
  encode(img: Rgba, quality: number): { data: Uint8Array };
}
interface PngApi {
  sync: { read(buf: Buffer): Rgba };
}
const jpeg = require('jpeg-js') as JpegApi;
const { PNG } = require('pngjs') as { PNG: PngApi };

const STAMP_MAX_PIXELS = 24_000_000;

function sniffImage(buf: Buffer): 'jpeg' | 'png' | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  return null;
}

/** Thước chữ theo cạnh ngắn của ảnh: mỗi điểm chữ là s×s điểm ảnh. */
export function stampScale(width: number, height: number): number {
  return Math.max(1, Math.round(Math.min(width, height) / 360));
}

/** Vùng nền tối của dấu (góc dưới trái), để kiểm thử biết chỗ in. */
export function stampBox(width: number, height: number, lines: readonly string[]): { x: number; y: number; w: number; h: number; scale: number } {
  const s = stampScale(width, height);
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const w = Math.min(width, longest * 6 * s + 4 * s);
  const h = Math.min(height, lines.length * 9 * s + 3 * s);
  return { x: 0, y: height - h, w, h, scale: s };
}

/**
 * In dấu lên bản sao: nền tối mờ ở góc dưới trái, chữ trắng. Trả JPEG mới (không còn siêu dữ liệu gốc) hoặc null khi không đọc được ảnh
 * (định dạng khác JPEG/PNG, ảnh quá lớn) — khi đó bản xem dùng tệp gốc, nội dung dấu vẫn lưu ở `stampText`.
 */
export function stampImage(bytes: Buffer, text: string): Buffer | null {
  const kind = sniffImage(bytes);
  if (!kind) return null;
  let img: Rgba;
  try {
    img = kind === 'jpeg' ? jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 24 }) : PNG.sync.read(bytes);
  } catch {
    return null;
  }
  const { width, height } = img;
  if (width < 1 || height < 1 || width * height > STAMP_MAX_PIXELS) return null;
  const data = new Uint8Array(width * height * 4);
  // Ghép nền trắng cho điểm ảnh trong suốt (PNG).
  for (let i = 0; i < width * height; i++) {
    const a = img.data[i * 4 + 3] / 255;
    data[i * 4] = Math.round(img.data[i * 4] * a + 255 * (1 - a));
    data[i * 4 + 1] = Math.round(img.data[i * 4 + 1] * a + 255 * (1 - a));
    data[i * 4 + 2] = Math.round(img.data[i * 4 + 2] * a + 255 * (1 - a));
    data[i * 4 + 3] = 255;
  }
  const lines = asciiStamp(text).split('\n');
  const box = stampBox(width, height, lines);
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const o = (y * width + x) * 4;
      data[o] = Math.round(data[o] * 0.3);
      data[o + 1] = Math.round(data[o + 1] * 0.3);
      data[o + 2] = Math.round(data[o + 2] * 0.3);
    }
  }
  const s = box.scale;
  lines.forEach((line, row) => {
    const top = box.y + 2 * s + row * 9 * s;
    [...line].forEach((ch, col) => {
      const glyph = FONT[ch] ?? FONT['?'];
      const left = box.x + 2 * s + col * 6 * s;
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy * 5 + gx] !== '1') continue;
          for (let dy = 0; dy < s; dy++) {
            for (let dx = 0; dx < s; dx++) {
              const px = left + gx * s + dx;
              const py = top + gy * s + dy;
              if (px >= width || py >= height || px < 0 || py < 0) continue;
              const o = (py * width + px) * 4;
              data[o] = 255;
              data[o + 1] = 255;
              data[o + 2] = 255;
            }
          }
        }
      }
    });
  });
  return Buffer.from(jpeg.encode({ data, width, height }, 85).data);
}

// ------------------------------------------------------------------ Khóa chứng cứ theo trạng thái bản ghi chủ

/** NHAP: còn sửa được, xóa ảnh được. DANG_XU_LY: đã trình/đang xử lý, không xóa. KHOA: đã xác nhận, ký, ghi sổ — khóa chứng cứ. */
export type OwnerState = 'NHAP' | 'DANG_XU_LY' | 'KHOA';

type StateReader = (prisma: PrismaService, id: string) => Promise<OwnerState | null>;

const SITE_ISSUE_STATE: StateReader = async (p, id) => {
  const row = await p.siteIssue.findUnique({ where: { id }, select: { status: true } });
  if (!row) return null;
  return row.status === 'DONG' ? 'KHOA' : row.status === 'MO' ? 'NHAP' : 'DANG_XU_LY';
};

/**
 * Chứng từ có ảnh hiện trường (docs/55 mục 10: nhật ký, biên bản nghiệm thu, phiếu kho, tồn tại, lệnh sửa chữa).
 * Chỉ ảnh của các loại này xóa được qua DELETE /tep/:id (khi chứng từ còn nháp) hoặc đánh dấu "không dùng".
 */
export const EVIDENCE_OWNERS: Record<string, StateReader> = {
  SiteDiary: async (p, id) => {
    const row = await p.siteDiary.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DA_XAC_NHAN' ? 'KHOA' : row.status === 'CHO_XAC_NHAN' ? 'DANG_XU_LY' : 'NHAP';
  },
  AcceptanceRecord: async (p, id) => {
    const row = await p.acceptanceRecord.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DA_KY' ? 'KHOA' : row.status === 'NHAP' ? 'NHAP' : 'DANG_XU_LY';
  },
  // M23-4: phiếu kiểm tra an toàn đã gửi thì ảnh là chứng cứ đã khóa.
  SafetyInspection: async (p, id) => {
    const row = await p.fieldInspection.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DA_GUI' ? 'KHOA' : 'NHAP';
  },
  // M31-2: ảnh phiếu kiểm tra chất lượng (bảng phiếu dùng chung) khóa khi phiếu đã gửi.
  QualityInspection: async (p, id) => {
    const row = await p.fieldInspection.findUnique({ where: { id }, select: { status: true, domain: true } });
    if (!row || row.domain !== 'CHAT_LUONG') return null;
    return row.status === 'DA_GUI' ? 'KHOA' : 'NHAP';
  },
  // M23-5: ảnh sự cố khóa khi sự cố đã đóng hoặc hủy.
  SafetyEvent: async (p, id) => {
    const row = await p.safetyEvent.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DONG' || row.status === 'HUY' ? 'KHOA' : row.status === 'MOI' ? 'NHAP' : 'DANG_XU_LY';
  },
  StockVoucher: async (p, id) => {
    const row = await p.stockVoucher.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DA_GHI_SO' ? 'KHOA' : 'NHAP';
  },
  SiteIssue: SITE_ISSUE_STATE,
  // Ảnh sau sửa: thêm khi tồn tại đã báo sửa, khóa khi đóng.
  SiteIssueFix: async (p, id) => {
    const row = await p.siteIssue.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'DONG' ? 'KHOA' : row.status === 'HUY' ? 'DANG_XU_LY' : 'NHAP';
  },
  WorkOrder: async (p, id) => {
    const row = await p.workOrder.findUnique({ where: { id }, select: { status: true } });
    if (!row) return null;
    return row.status === 'XONG' || row.status === 'DONG' ? 'KHOA' : row.status === 'HUY' ? 'DANG_XU_LY' : 'NHAP';
  },
};

export async function ownerState(prisma: PrismaService, entityType: string, entityId: string): Promise<OwnerState | null> {
  const reader = EVIDENCE_OWNERS[entityType];
  return reader ? reader(prisma, entityId) : null;
}

/** Đặt evidenceLocked cho ảnh của chứng từ đã khóa (gọi khi chứng từ chuyển trạng thái và khi đọc danh sách tệp). Trả số ảnh vừa khóa. */
export async function syncEvidenceLock(prisma: PrismaService, entityType: string, entityId: string): Promise<number> {
  if ((await ownerState(prisma, entityType, entityId)) !== 'KHOA') return 0;
  return lockEvidence(prisma, entityType, entityId);
}

/** Khóa chứng cứ của mọi tệp gắn vào bản ghi chủ (dùng được trong giao dịch). */
export async function lockEvidence(db: AttachmentUpdater, entityType: string, entityId: string): Promise<number> {
  const res = await db.attachment.updateMany({ where: { entityType, entityId, evidenceLocked: false }, data: { evidenceLocked: true } });
  return res.count;
}

// ------------------------------------------------------------------ PL-16: ghi cảnh báo độ tin cậy khi chứng từ được trình, xác nhận

/**
 * Ghi LegalCheckResult dưới PL-16 (CANH_BAO) cho từng ảnh có cảnh báo độ tin cậy của chứng từ. Không chặn.
 * Quy tắc chưa có (hoặc ngoài hiệu lực) thì bỏ qua. Trả danh sách ảnh có cảnh báo.
 */
export async function recordPhotoTrustChecks(
  tx: ScopedTx,
  target: { projectId: string; entityType: string; entityId: string },
  userId: string | null,
  at: Date = new Date(),
): Promise<{ anhId: string; canhBao: PhotoTrustWarning[] }[]> {
  const [photos, project, setting, rules] = await Promise.all([
    tx.attachment.findMany({ where: { entityType: target.entityType, entityId: target.entityId, unusedAt: null } }),
    tx.project.findUnique({ where: { id: target.projectId }, select: { siteLatitude: true, siteLongitude: true, siteRadiusM: true } }),
    tx.appSetting.findUnique({ where: { key: ANH_HIEN_TRUONG_SETTING_KEY } }),
    tx.legalRule.findMany({ where: { code: PL16_PHOTO_RULE, supersededAt: null } }),
  ]);
  const cfg = anhHienTruongConfigOf(setting?.value);
  const rule = pickRule(rules as unknown as LegalRuleRow[], PL16_PHOTO_RULE, { date: at, fundingSource: null });
  const flagged = photos
    .map((photo) => ({ anhId: photo.id, tenTep: photo.fileName, canhBao: photoTrustWarnings(photo, project, cfg) }))
    .filter((row) => row.canhBao.length > 0);
  if (!rule) return flagged;
  for (const row of flagged) {
    const check = checkResult(PL16_PHOTO_RULE, rule, true, `Ảnh "${row.tenTep}": ${row.canhBao.map((w) => w.noiDung).join(' ')}`, {
      anhId: row.anhId,
      canhBao: row.canhBao.map((w) => w.ma),
    });
    await tx.legalCheckResult.create({
      data: {
        projectId: target.projectId,
        entityType: target.entityType,
        entityId: target.entityId,
        ruleId: rule.id,
        ruleCode: rule.code,
        ruleVersion: rule.version,
        outcome: check.outcome,
        message: check.message,
        details: check.details as Prisma.InputJsonValue,
        checkedById: userId,
      },
    });
  }
  return flagged.map(({ anhId, canhBao }) => ({ anhId, canhBao }));
}
