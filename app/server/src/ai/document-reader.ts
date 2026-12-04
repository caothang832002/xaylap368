// M22-7 (docs/55 mục 4.6; PL-17, PL-18): giao diện DocumentReader — đọc chữ từ ảnh hoặc PDF phiếu, hóa đơn.
// - Tiến trình OCR chạy TÁCH RỜI trong mạng của 368 (docs/55 mục 4.6); máy chủ phần mềm gọi qua HTTP (HttpDocumentReader).
//   Địa chỉ dịch vụ nằm ở cấu hình `docPhieu.dichVuOcr`; để trống = tắt chức năng đọc.
// - Bộ giả lập (SimulatedDocumentReader) KHÔNG gọi mạng: coi nội dung tệp văn bản (text/plain) là chữ đã đọc, dùng cho kiểm thử
//   và trình diễn. Văn bản mẫu tự soạn ở data/gia-lap/m22-van-ban-phieu-mau.json.
// - Dịch vụ OCR bên ngoài hệ thống của 368 phải được dự án cho phép gửi dữ liệu ra ngoài (TC-PL-016, mặc định tắt) — kiểm ở document.controller.ts.
// CHUA-DOI-CHIEU: PL-17, PL-18 chưa đối chiếu văn bản gốc (docs/10).
import { z } from 'zod';

/** Độ tin cậy tính theo phần vạn (0–10000), cùng thang với ngưỡng tô màu của cấu hình `docPhieu`. */
export interface OcrBlock {
  page: number;
  text: string;
  /** 0–10000. */
  confidence: number;
  /** Khung chữ trên ảnh, tỷ lệ 0–1 theo chiều rộng, cao của trang; null nếu dịch vụ không trả. */
  box: { x: number; y: number; w: number; h: number } | null;
}

export interface DocumentReadResult {
  text: string;
  blocks: OcrBlock[];
}

export interface DocumentFile {
  fileName: string;
  mimeType: string;
  content: Buffer;
  /** Trang thứ mấy trong lần đọc (từ 1). */
  page: number;
}

export interface DocumentReader {
  readonly code: string;
  readonly name: string;
  /** true = có gửi dữ liệu ra dịch vụ ngoài hệ thống của 368. */
  readonly external: boolean;
  /** true = nhận cả tệp văn bản (chỉ bộ giả lập và bộ kiểm thử); dịch vụ thật chỉ nhận ảnh, PDF. */
  readonly acceptsText?: boolean;
  readImage(file: DocumentFile): Promise<DocumentReadResult>;
}

/** Độ tin cậy dùng khi dịch vụ không trả độ tin cậy: coi là chưa chắc (tô vàng với ngưỡng mặc định). */
export const UNKNOWN_CONFIDENCE = 7000;
export const SIMULATED_READER_CODE = 'gia-lap';

/**
 * Bộ giả lập: nội dung tệp (UTF-8) là chữ đã đọc, mỗi dòng một khối chữ. Dòng bắt đầu bằng `[60%] ` có độ tin cậy 6000,
 * không có tiền tố thì 9500. Chỉ nhận tệp text/plain.
 */
export const SimulatedDocumentReader: DocumentReader = {
  code: SIMULATED_READER_CODE,
  name: 'Bộ đọc giả lập (chạy trong máy chủ, không gọi dịch vụ ngoài)',
  external: false,
  acceptsText: true,
  async readImage(file) {
    if (!file.mimeType.startsWith('text/')) throw new Error('Bộ đọc giả lập chỉ nhận tệp văn bản (text/plain).');
    const lines = file.content.toString('utf8').split(/\r?\n/);
    const blocks: OcrBlock[] = [];
    lines.forEach((raw, index) => {
      const match = /^\[(\d{1,3})%\]\s*(.*)$/u.exec(raw);
      const text = (match ? match[2] : raw).trim();
      if (!text) return;
      const confidence = match ? Math.min(10_000, Number(match[1]) * 100) : 9500;
      blocks.push({ page: file.page, text, confidence, box: { x: 0.05, y: Math.min(0.95, 0.04 + index * 0.03), w: 0.9, h: 0.025 } });
    });
    return { text: blocks.map((b) => b.text).join('\n'), blocks };
  },
};

const HttpResult = z.object({
  text: z.string().max(200_000).optional(),
  blocks: z
    .array(
      z.object({
        text: z.string().max(2000),
        /** Dịch vụ trả 0–1 (PaddleOCR) hoặc đã đổi sang phần vạn; ≤ 1 được hiểu là tỷ lệ. */
        confidence: z.number().min(0).max(10_000),
        page: z.number().int().min(1).optional(),
        box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable().optional(),
      }),
    )
    .max(5000),
});

/**
 * Gọi tiến trình OCR tách rời: POST tệp thô tới địa chỉ cấu hình, nhận JSON `{ text?, blocks: [{ text, confidence, page?, box? }] }`.
 * Không gửi kèm thông tin người dùng hay dự án. Quá thời gian hoặc lỗi → ném lỗi, lần đọc chuyển trạng thái LOI.
 */
export class HttpDocumentReader implements DocumentReader {
  readonly code = 'ocr-tach-roi';
  readonly name = 'Tiến trình OCR tách rời trong mạng nội bộ';
  constructor(
    private readonly url: string,
    readonly external: boolean,
    private readonly timeoutMs = 60_000,
  ) {}

  async readImage(file: DocumentFile): Promise<DocumentReadResult> {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { 'Content-Type': file.mimeType, 'X-Trang': String(file.page) },
      body: new Uint8Array(file.content),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`Dịch vụ đọc chữ trả lỗi ${response.status}.`);
    const parsed = HttpResult.safeParse(await response.json());
    if (!parsed.success) throw new Error('Dịch vụ đọc chữ trả dữ liệu không đúng dạng.');
    const blocks: OcrBlock[] = parsed.data.blocks.map((b) => ({
      page: b.page ?? file.page,
      text: b.text.trim(),
      confidence: b.confidence <= 1 ? Math.round(b.confidence * 10_000) : Math.round(b.confidence),
      box: b.box ?? null,
    })).filter((b) => b.text.length > 0);
    return { text: parsed.data.text ?? blocks.map((b) => b.text).join('\n'), blocks };
  }
}

let override: DocumentReader | null = null;

/** Chỉ cho kiểm thử: thay nhà cung cấp đọc (ví dụ nhà cung cấp "ngoài" đếm số lần gọi). Trả về hàm gỡ. */
export function overrideDocumentReader(reader: DocumentReader): () => void {
  override = reader;
  return () => {
    override = null;
  };
}

/** Chọn bộ đọc theo cấu hình: địa chỉ trống → null (chức năng đọc tắt). Địa chỉ `gia-lap` → bộ giả lập. */
export function resolveDocumentReader(config: { dichVuOcr: string; dichVuOcrNgoai: boolean }): DocumentReader | null {
  const url = config.dichVuOcr.trim();
  if (!url) return null;
  if (override) return override;
  if (url === SIMULATED_READER_CODE) return SimulatedDocumentReader;
  return new HttpDocumentReader(url, config.dichVuOcrNgoai);
}
