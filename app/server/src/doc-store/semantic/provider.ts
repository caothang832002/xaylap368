// M28-13 (docs/61 mục 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): giao diện `EmbeddingProvider` — biến câu tìm và tệp (trang, ảnh, đoạn ghi âm,
// cảnh video) thành véc-tơ để so nghĩa.
// - `MAY_CHU_TAI_CHO`: gọi tiến trình mô hình chạy tách rời TRÊN CHÍNH MÁY CHỦ của 368 (như OCR của M28-6). Chỉ nhận địa chỉ localhost
//   (kiểm ở cấu hình và kiểm lại ở đây), `external` luôn false. Mô hình ứng viên: EmbeddingGemma 2 (Apache 2.0 theo thẻ mô hình — xem
//   docs/32 mục "Mô hình nhúng"); tiến trình mô hình là việc M28-13c.
// - `GIA_LAP`: bộ giả lập cho kiểm thử (băm từ đã bỏ dấu vào véc-tơ 64 chiều). Không bao giờ được chọn qua cấu hình.
// Giao thức với tiến trình mô hình (HTTP, JSON trả về):
//   POST {diaChi}/nhung-cau   thân JSON { "cau": "..." }                       → { "vector": number[] }
//   POST {diaChi}/nhung-nhieu-cau thân JSON { "cau": ["...", ...] }              → { "vector": number[][] }  (chữ theo trang đã trích ở M28-6)
//   POST {diaChi}/nhung-tep?ten=<tên tệp>&loai=<TRANG|ANH|AM_THANH|VIDEO>&toiDa=<số đoạn>
//        thân là nội dung tệp (application/octet-stream) → { "doan": [{ "loai", "trang"?, "batDauMs"?, "ketThucMs"?, "vector" }] }
import { foldVietnamese } from '../text-extract/extractors.js';
import { isLocalAddress, mediaKindOf } from './config.js';

export type SegmentKind = 'TRANG' | 'ANH' | 'AM_THANH' | 'VIDEO';

export interface EmbeddingSegment {
  loai: SegmentKind;
  /** Số trang (PDF); ảnh = 1; âm thanh, video = null. */
  trang: number | null;
  /** Đoạn thời gian (mili giây) của âm thanh, video. */
  batDauMs: number | null;
  ketThucMs: number | null;
  vector: number[];
}

export interface EmbedFileInput {
  fileName: string;
  mimeType: string;
  content: Buffer;
  /** Chữ theo trang đã trích ở M28-6 (bản scan đã OCR) — mô hình dùng thêm cho trang PDF. */
  textPages: { pageNumber: number; text: string }[];
  maxSegments: number;
}

export interface EmbeddingProvider {
  readonly code: string;
  readonly model: string;
  /** Luôn false: kho hồ sơ không dùng nhà cung cấp gửi tệp ra ngoài. */
  readonly external: boolean;
  embedQuery(text: string): Promise<number[]>;
  embedFile(input: EmbedFileInput): Promise<EmbeddingSegment[]>;
}

/** Chuẩn hóa độ dài 1 (để tích vô hướng = độ giống cosin). Véc-tơ rỗng hoặc toàn 0 → null. */
export function normalizeVector(vector: readonly number[]): number[] | null {
  if (!vector.length || vector.some((value) => !Number.isFinite(value))) return null;
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) return null;
  return vector.map((value) => value / norm);
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

// ---------------------------------------------------------------- bộ giả lập (chỉ kiểm thử)

const FAKE_DIM = 64;

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** Véc-tơ giả: mỗi từ (đã bỏ dấu) băm vào một chiều. Hai câu chung nhiều từ thì giống nhau. */
export function fakeVector(text: string): number[] {
  const vector = new Array<number>(FAKE_DIM).fill(0);
  for (const token of foldVietnamese(text).split(/[^a-z0-9]+/).filter((word) => word.length > 1)) vector[fnv1a(token) % FAKE_DIM]! += 1;
  return normalizeVector(vector) ?? vector;
}

/**
 * Bộ giả lập đọc "mô tả" trong chính nội dung tệp giả lập, mỗi dòng một đoạn:
 *   `ANH: <mô tả>` · `TRANG <số>: <mô tả>` · `AM_THANH <từ ms>-<đến ms>: <lời>` · `VIDEO <từ ms>-<đến ms>: <cảnh>`
 * Trang PDF còn lấy thêm chữ đã trích (textPages). Có danh sách `calls` để kiểm thử soát đầu vào.
 */
export function createFakeEmbeddingProvider(): EmbeddingProvider & { calls: { kind: 'cau' | 'tep'; value: string }[] } {
  const calls: { kind: 'cau' | 'tep'; value: string }[] = [];
  return {
    code: 'GIA_LAP',
    model: 'gia-lap-64',
    external: false,
    calls,
    async embedQuery(text) {
      calls.push({ kind: 'cau', value: text });
      return fakeVector(text);
    },
    async embedFile(input) {
      calls.push({ kind: 'tep', value: input.fileName });
      const segments: EmbeddingSegment[] = [];
      const kind = mediaKindOf(input.fileName);
      for (const line of input.content.toString('utf8').split(/\r?\n/)) {
        const match = /^(ANH|TRANG|AM_THANH|VIDEO)(?:\s+(\d+)(?:-(\d+))?)?\s*:\s*(.+)$/.exec(line.trim());
        if (!match) continue;
        const loai = match[1] as SegmentKind;
        const a = match[2] === undefined ? null : Number(match[2]);
        const b = match[3] === undefined ? null : Number(match[3]);
        const timed = loai === 'AM_THANH' || loai === 'VIDEO';
        segments.push({
          loai,
          trang: loai === 'TRANG' ? a ?? 1 : loai === 'ANH' ? 1 : null,
          batDauMs: timed ? a ?? 0 : null,
          ketThucMs: timed ? b ?? a ?? 0 : null,
          vector: fakeVector(match[4]!),
        });
      }
      if (kind === 'TRANG') {
        for (const page of input.textPages) if (page.text.trim()) segments.push({ loai: 'TRANG', trang: page.pageNumber, batDauMs: null, ketThucMs: null, vector: fakeVector(page.text) });
      }
      return segments.slice(0, input.maxSegments);
    },
  };
}

// ---------------------------------------------------------------- tiến trình mô hình trên máy chủ

const SEGMENT_KINDS: readonly SegmentKind[] = ['TRANG', 'ANH', 'AM_THANH', 'VIDEO'];
const QUERY_TIMEOUT_MS = 15_000;
const FILE_TIMEOUT_MS = 30 * 60_000;

/**
 * M28-13c: tiến trình mô hình KHÔNG TRẢ LỜI (chưa chạy, đang nạp mô hình — trên máy demo mất 20–270 giây sau mỗi lần khởi động, hoặc vừa
 * dừng để nâng cấp). Khác lỗi của chính tệp: hàng đợi để việc nằm chờ, không đốt số lần thử (trước đây ba lần thử trong ba phút lúc tiến
 * trình đang nạp làm việc thành LỖI vĩnh viễn).
 */
export class ProviderUnavailableError extends Error {
  constructor(message = 'Tiến trình mô hình chưa trả lời (chưa chạy hoặc đang nạp mô hình).') {
    super(message);
    this.name = 'ProviderUnavailableError';
  }
}

async function postJson(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: controller.signal, redirect: 'error' });
    } catch (error) {
      // Không kết nối được (fetch ném TypeError, ví dụ ECONNREFUSED). Hết giờ chờ (AbortError) vẫn là lỗi thường của việc.
      if (error instanceof TypeError) throw new ProviderUnavailableError();
      throw error;
    }
    if (!res.ok) throw new Error(`Tiến trình mô hình trả lỗi ${res.status}.`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function asVector(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 8192 || value.some((item) => typeof item !== 'number' || !Number.isFinite(item))) {
    throw new Error('Tiến trình mô hình trả véc-tơ không hợp lệ.');
  }
  return value as number[];
}

export function createLocalEmbeddingProvider(address: string, model: string): EmbeddingProvider {
  if (!isLocalAddress(address)) throw new Error('Tiến trình mô hình phải ở trên chính máy chủ.');
  const base = address.replace(/\/+$/, '');
  return {
    code: 'MAY_CHU_TAI_CHO',
    model,
    external: false,
    async embedQuery(text) {
      const body = await postJson(`${base}/nhung-cau`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cau: text }) }, QUERY_TIMEOUT_MS);
      return asVector((body as { vector?: unknown }).vector);
    },
    async embedFile(input) {
      const kind = mediaKindOf(input.fileName);
      if (!kind) return [];
      const params = new URLSearchParams({ ten: input.fileName, loai: kind, toiDa: String(input.maxSegments) });
      const body = await postJson(
        `${base}/nhung-tep?${params.toString()}`,
        { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(input.content) },
        FILE_TIMEOUT_MS,
      );
      const raw = (body as { doan?: unknown }).doan;
      if (!Array.isArray(raw)) throw new Error('Tiến trình mô hình trả kết quả không hợp lệ.');
      const int = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
      const segments: EmbeddingSegment[] = raw.slice(0, input.maxSegments).map((item) => {
        const row = item as Record<string, unknown>;
        const loai = SEGMENT_KINDS.includes(row.loai as SegmentKind) ? (row.loai as SegmentKind) : kind;
        return { loai, trang: int(row.trang), batDauMs: int(row.batDauMs), ketThucMs: int(row.ketThucMs), vector: asVector(row.vector) };
      });
      // Trang PDF đã có chữ (lớp chữ hoặc OCR M28-6): nhúng thêm chữ của trang, từng lô 32 trang.
      const pages = kind === 'TRANG' ? input.textPages.filter((page) => page.text.trim()).slice(0, Math.max(0, input.maxSegments - segments.length)) : [];
      for (let i = 0; i < pages.length; i += 32) {
        const batch = pages.slice(i, i + 32);
        const res = await postJson(
          `${base}/nhung-nhieu-cau`,
          { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cau: batch.map((page) => page.text.slice(0, 8000)) }) },
          FILE_TIMEOUT_MS,
        );
        const vectors = (res as { vector?: unknown }).vector;
        if (!Array.isArray(vectors) || vectors.length !== batch.length) throw new Error('Tiến trình mô hình trả số véc-tơ không khớp số trang.');
        batch.forEach((page, index) => segments.push({ loai: 'TRANG', trang: page.pageNumber, batDauMs: null, ketThucMs: null, vector: asVector(vectors[index]) }));
      }
      return segments;
    },
  };
}
