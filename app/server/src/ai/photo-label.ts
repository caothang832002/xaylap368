// AI-3 (docs/75 mục AI-3): gợi ý loại lỗi khi chụp ảnh hiện trường.
// - Danh mục nhãn lỗi là cấu hình của 368 (AppSetting khóa `goiYLoaiLoi`): nhóm AN_TOAN, VE_SINH, CHAT_LUONG và nhãn con, mỗi nhãn có
//   mô tả chữ (bộ thật so ảnh với mô tả này). Danh mục mặc định chỉ là ví dụ, chờ 368 chốt.
// - Nhà cung cấp phân loại ảnh đăng ký qua registerPhotoLabelProvider (giống AiProvider). Kho mã KHÔNG đăng ký sẵn nhà cung cấp nào:
//   chưa có thì nút "Gợi ý loại lỗi" ẩn. Bộ giả lập SIMULATED_PHOTO_LABEL_PROVIDER chỉ dùng cho kiểm thử, chạy thử.
// - PL-17: nhà cung cấp gửi ảnh ra ngoài (`external: true`) chỉ dùng khi dự án đã bật cho phép gửi dữ liệu ra ngoài; tắt thì chỉ dùng
//   nhà cung cấp chạy tại chỗ, không có thì không gợi ý (ảnh không rời máy chủ).
// - Người dùng chọn hoặc bỏ qua; máy không tự điền.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PrismaService } from '../prisma/prisma.service.js';
import { isLocalAddress } from '../doc-store/semantic/config.js';

export const PHOTO_LABEL_SETTING_KEY = 'goiYLoaiLoi';
export const PHOTO_LABEL_GROUPS = ['AN_TOAN', 'VE_SINH', 'CHAT_LUONG'] as const;
export type PhotoLabelGroup = (typeof PHOTO_LABEL_GROUPS)[number];

export interface PhotoLabel {
  ma: string;
  ten: string;
  nhom: PhotoLabelGroup;
  /** Mô tả chữ của nhãn: bộ phân loại so ảnh với mô tả này. */
  moTa: string;
}
export interface PhotoLabelConfig {
  /** Số nhãn gợi ý tối đa mỗi lần (đặc tả: 3). */
  soNhanToiDa: number;
  /** Nhãn có độ tin cậy dưới ngưỡng (phần vạn) thì không gợi ý. */
  doTinCayToiThieuBp: number;
  nhan: PhotoLabel[];
  /**
   * AI-3b: bộ phân loại tại chỗ thật — tiến trình mô hình so ảnh với mô tả chữ, chạy trên CHÍNH máy chủ của 368 (chỉ nhận localhost).
   * `diaChi` rỗng = chưa có. Tiến trình mô hình và giấy phép mô hình: việc AI-3c, docs/32 (CHUA-DOI-CHIEU).
   */
  taiCho: { diaChi: string; moHinh: string };
}

/** Danh mục mặc định: ví dụ để chạy thử, chờ 368 chốt danh mục lỗi và mô tả (docs/75 mục AI-3). */
export const DEFAULT_PHOTO_LABEL_CONFIG: PhotoLabelConfig = {
  soNhanToiDa: 3,
  doTinCayToiThieuBp: 3000,
  taiCho: { diaChi: '', moHinh: '' },
  nhan: [
    { ma: 'AT_KHONG_MU', ten: 'Không đội mũ bảo hộ', nhom: 'AN_TOAN', moTa: 'Người làm việc trên công trường không đội mũ bảo hộ.' },
    { ma: 'AT_THIEU_LAN_CAN', ten: 'Thiếu lan can, che chắn mép sàn', nhom: 'AN_TOAN', moTa: 'Mép sàn, lỗ mở hoặc sàn công tác không có lan can, lưới che chắn.' },
    { ma: 'AT_DIEN_TAM', ten: 'Dây điện tạm không an toàn', nhom: 'AN_TOAN', moTa: 'Dây điện kéo tạm trên mặt đất, ngâm nước hoặc không có tủ điện, cầu dao.' },
    { ma: 'VS_RAC_THAI', ten: 'Rác thải chưa thu gom', nhom: 'VE_SINH', moTa: 'Rác thải xây dựng, bao bì, phế liệu để rải rác chưa gom về nơi quy định.' },
    { ma: 'VS_VAT_TU_BUA_BAI', ten: 'Vật tư để bừa bãi', nhom: 'VE_SINH', moTa: 'Vật tư, cốp pha, thép để không gọn, lấn lối đi.' },
    { ma: 'CL_NUT_BE_TONG', ten: 'Nứt bê tông', nhom: 'CHAT_LUONG', moTa: 'Bề mặt cấu kiện bê tông có vết nứt.' },
    { ma: 'CL_RO_BE_TONG', ten: 'Rỗ bê tông', nhom: 'CHAT_LUONG', moTa: 'Bề mặt bê tông bị rỗ, lộ cốt liệu hoặc lộ cốt thép.' },
    { ma: 'CL_COT_THEP', ten: 'Cốt thép sai, thiếu', nhom: 'CHAT_LUONG', moTa: 'Cốt thép thiếu, sai khoảng cách, thiếu con kê hoặc buộc không chắc.' },
  ],
};

const zCode = z.string().trim().regex(/^[A-Z0-9_]{2,40}$/, 'Mã nhãn chỉ gồm chữ in hoa không dấu, số, dấu gạch dưới (2–40 ký tự).');
export const PhotoLabelConfigInput = z.object({
  soNhanToiDa: z.number().int().min(1).max(3),
  doTinCayToiThieuBp: z.number().int().min(0).max(10_000),
  nhan: z
    .array(z.object({ ma: zCode, ten: z.string().trim().min(1).max(120), nhom: z.enum(PHOTO_LABEL_GROUPS), moTa: z.string().trim().min(1).max(500) }).strict())
    .max(200)
    .refine((a) => new Set(a.map((x) => x.ma)).size === a.length, 'Mã nhãn không được trùng nhau.'),
  taiCho: z
    .object({
      diaChi: z.string().trim().max(200).refine((v) => v === '' || isLocalAddress(v), 'Địa chỉ bộ phân loại tại chỗ phải ở trên chính máy chủ (localhost, 127.0.0.1 hoặc ::1) — ảnh không rời máy chủ.'),
      moHinh: z.string().trim().max(120),
    })
    .strict()
    .default({ diaChi: '', moHinh: '' }),
}).strict();

export async function photoLabelConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<PhotoLabelConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: PHOTO_LABEL_SETTING_KEY } });
  const base = structuredClone(DEFAULT_PHOTO_LABEL_CONFIG);
  if (!row || typeof row.value !== 'object' || row.value === null) return base;
  const parsed = PhotoLabelConfigInput.safeParse({ ...base, ...(row.value as Record<string, unknown>) });
  return parsed.success ? parsed.data : base;
}

// ---------------------------------------------------------------- Nhà cung cấp phân loại ảnh

export interface PhotoLabelScore {
  ma: string;
  /** Độ tin cậy phần vạn (0–10000). */
  doTinCayBp: number;
}
export interface PhotoLabelInput {
  anh: Buffer;
  kieu: 'image/jpeg' | 'image/png';
  /** Điểm đang ghim trên ảnh 360 (phần vạn), nếu có — bộ thật có thể cắt vùng quanh điểm này. */
  diem?: { xPhanVan: number; yPhanVan: number } | null;
}
export interface PhotoLabelProvider {
  readonly code: string;
  readonly name: string;
  /** true = gửi ảnh ra dịch vụ ngoài hệ thống của 368. */
  readonly external: boolean;
  classifyPhoto(input: PhotoLabelInput, labels: readonly PhotoLabel[]): Promise<PhotoLabelScore[]>;
}

const providers = new Map<string, PhotoLabelProvider>();

/** Đăng ký nhà cung cấp phân loại ảnh (tại chỗ hoặc ngoài). Trả về hàm gỡ đăng ký. Kho mã không đăng ký sẵn nhà cung cấp nào. */
export function registerPhotoLabelProvider(provider: PhotoLabelProvider): () => void {
  providers.set(provider.code, provider);
  return () => void providers.delete(provider.code);
}

/**
 * PL-17: bộ tại chỗ cấu hình trong danh mục (AI-3b) trước, rồi nhà cung cấp tại chỗ đã đăng ký; nhà cung cấp ngoài chỉ khi dự án cho
 * phép gửi ra ngoài. Không có → null (nút ẩn).
 */
export function resolvePhotoLabelProvider(projectAllowsExternal: boolean, config?: Pick<PhotoLabelConfig, 'taiCho'> | null): PhotoLabelProvider | null {
  const configured = config?.taiCho.diaChi ? createLocalPhotoLabelProvider(config.taiCho.diaChi, config.taiCho.moHinh) : null;
  if (configured) return configured;
  const all = [...providers.values()];
  return all.find((p) => !p.external) ?? (projectAllowsExternal ? (all.find((p) => p.external) ?? null) : null);
}

// ---------------------------------------------------------------- AI-3b: tiến trình mô hình trên máy chủ (bộ thật)
// Giao thức (HTTP, JSON), giống tiến trình nhúng của M28-13:
//   POST {diaChi}/phan-loai-anh  thân JSON { "anh": "<base64>", "kieu": "image/jpeg"|"image/png", "diem": {xPhanVan,yPhanVan}|null,
//                                           "nhan": [{ "ma", "moTa" }] }
//   → { "nhan": [{ "ma": "...", "doTinCayBp": 0..10000 }] }   (độ tin cậy phần vạn; mã lạ bị bỏ ở pickSuggestions)
// Tiến trình mô hình (so ảnh với mô tả chữ từng nhãn) là việc AI-3c; giấy phép mô hình ghi docs/32 trước khi dùng (CHUA-DOI-CHIEU).

const LOCAL_TIMEOUT_MS = 20_000;

/** Bộ phân loại gọi tiến trình mô hình trên chính máy chủ. Địa chỉ không phải localhost → null (không bao giờ gửi ảnh ra ngoài). */
export function createLocalPhotoLabelProvider(address: string, model: string): PhotoLabelProvider | null {
  if (!isLocalAddress(address)) return null;
  const base = address.replace(/\/+$/, '');
  return {
    code: 'may-chu-tai-cho',
    name: model ? `Bộ phân loại ảnh tại chỗ (${model})` : 'Bộ phân loại ảnh tại chỗ',
    external: false,
    classifyPhoto: async (input, labels) => {
      if (labels.length === 0) return [];
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LOCAL_TIMEOUT_MS);
      try {
        const res = await fetch(`${base}/phan-loai-anh`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ anh: input.anh.toString('base64'), kieu: input.kieu, diem: input.diem ?? null, nhan: labels.map((l) => ({ ma: l.ma, moTa: l.moTa })) }),
          signal: controller.signal,
          redirect: 'error',
        });
        if (!res.ok) throw new Error(`Tiến trình mô hình trả lỗi ${res.status}.`);
        const raw = ((await res.json()) as { nhan?: unknown }).nhan;
        if (!Array.isArray(raw)) throw new Error('Tiến trình mô hình trả kết quả không hợp lệ.');
        return raw
          .slice(0, 200)
          .filter((x): x is { ma: string; doTinCayBp: number } => typeof x === 'object' && x !== null && typeof (x as { ma?: unknown }).ma === 'string' && Number.isFinite((x as { doTinCayBp?: unknown }).doTinCayBp))
          .map((x) => ({ ma: x.ma, doTinCayBp: x.doTinCayBp }));
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Bộ giả lập (chỉ kiểm thử, chạy thử): chọn nhãn theo băm SHA-256 của ảnh, cùng ảnh luôn ra cùng kết quả. Không đăng ký sẵn.
 * Độ tin cậy giảm dần 8200, 6400, 4600, 2800 phần vạn.
 */
export const SIMULATED_PHOTO_LABEL_PROVIDER: PhotoLabelProvider = {
  code: 'gia-lap-anh',
  name: 'Bộ giả lập phân loại ảnh (chỉ để kiểm thử)',
  external: false,
  classifyPhoto: async (input, labels) => {
    if (labels.length === 0) return [];
    const h = createHash('sha256').update(input.anh).digest();
    const start = h[0]! % labels.length;
    return [8200, 6400, 4600, 2800].slice(0, labels.length).map((bp, k) => ({ ma: labels[(start + k) % labels.length]!.ma, doTinCayBp: bp }));
  },
};

/** Lọc, sắp xếp kết quả nhà cung cấp: chỉ nhãn có trong danh mục (đúng nhóm nếu có), trên ngưỡng, không trùng, tối đa soNhanToiDa. */
export function pickSuggestions(scores: readonly PhotoLabelScore[], config: PhotoLabelConfig, group?: PhotoLabelGroup | null): (PhotoLabel & { doTinCayBp: number })[] {
  const byCode = new Map(config.nhan.map((l) => [l.ma, l]));
  const seen = new Set<string>();
  const out: (PhotoLabel & { doTinCayBp: number })[] = [];
  for (const s of [...scores].sort((a, b) => b.doTinCayBp - a.doTinCayBp)) {
    const label = byCode.get(s.ma);
    if (!label || seen.has(s.ma) || (group && label.nhom !== group)) continue;
    const bp = Math.max(0, Math.min(10_000, Math.round(s.doTinCayBp)));
    if (bp < config.doTinCayToiThieuBp) continue;
    seen.add(s.ma);
    out.push({ ...label, doTinCayBp: bp });
    if (out.length >= config.soNhanToiDa) break;
  }
  return out;
}
