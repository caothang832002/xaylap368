// M29-7 (docs/62 mục 3.6, 4.5): nén ảnh trước khi gửi. Cạnh dài và chất lượng lấy từ cấu hình lienLac.nenAnh
// (mặc định 1.600 điểm ảnh, 80%). Ảnh chụp bằng máy ảnh trong ứng dụng giữ bản gốc (M22-6, làm chứng cứ).
// Người gửi chọn "Gửi ảnh gốc" thì không nén. Tệp không phải ảnh không đụng tới.

export const DEFAULT_LONG_EDGE = 1600;
export const DEFAULT_QUALITY_PERCENT = 80;

export type ImageSource = 'thu-vien' | 'may-anh' | 'tep';

export function fittedSize(width: number, height: number, longEdge: number): { width: number; height: number } {
  const w = Number.isFinite(width) ? Math.max(0, Math.round(width)) : 0;
  const h = Number.isFinite(height) ? Math.max(0, Math.round(height)) : 0;
  if (w <= 0 || h <= 0 || !(longEdge > 0)) return { width: w, height: h };
  const long = Math.max(w, h);
  if (long <= longEdge) return { width: w, height: h };
  const scale = longEdge / long;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** Máy ảnh trong ứng dụng luôn giữ gốc. Ảnh thư viện nén trừ khi người gửi chọn gửi gốc. Tệp khác không nén. */
export function keepsOriginal(source: ImageSource, sendOriginal: boolean): boolean {
  if (source === 'may-anh' || source === 'tep') return true;
  return sendOriginal;
}

export function isCompressibleImage(file: { type?: string; name?: string }): boolean {
  const type = (file.type ?? '').toLowerCase();
  if (type === 'image/jpeg' || type === 'image/png' || type === 'image/webp' || type === 'image/gif') return true;
  const name = (file.name ?? '').toLowerCase();
  return /\.(jpe?g|png|webp|gif)$/.test(name);
}

interface Drawable {
  width: number;
  height: number;
  draw(context: CanvasRenderingContext2D, width: number, height: number): void;
  close(): void;
}

function loadDrawable(blob: Blob): Promise<Drawable | null> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob)
      .then((bitmap) => ({
        width: bitmap.width,
        height: bitmap.height,
        draw: (context: CanvasRenderingContext2D, width: number, height: number) => context.drawImage(bitmap, 0, 0, width, height),
        close: () => bitmap.close?.(),
      }))
      .catch(() => null);
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    const finish = (value: Drawable | null) => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 400);
    image.onload = () => {
      finish({
        width: image.naturalWidth,
        height: image.naturalHeight,
        draw: (context, width, height) => context.drawImage(image, 0, 0, width, height),
        close: () => undefined,
      });
    };
    image.onerror = () => finish(null);
    image.src = url;
  });
}

/** Trả lại đúng blob đầu vào khi không vẽ được (trình duyệt không giải mã, bài kiểm thử không có canvas). */
export async function compressChatImage(file: Blob, options: { longEdge: number; qualityPercent: number }): Promise<Blob> {
  if (typeof document === 'undefined') return file;
  const drawable = await loadDrawable(file);
  if (!drawable || drawable.width <= 0 || drawable.height <= 0) return file;
  const size = fittedSize(drawable.width, drawable.height, options.longEdge);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    drawable.draw(context, size.width, size.height);
    const quality = Math.min(100, Math.max(1, Math.round(options.qualityPercent))) / 100;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((result) => resolve(result), 'image/jpeg', quality));
    return blob ?? file;
  } finally {
    drawable.close();
  }
}
