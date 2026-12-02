// M24-2: đọc nguyên văn thân yêu cầu của /api/camera-ingest/* (cần đúng từng byte để tính mã băm ký).
// Gắn trước bộ đọc JSON của Nest; yêu cầu vượt giới hạn bị cắt ngay.
import { MAX_EVENTS_BODY_BYTES, MAX_SNAPSHOT_BYTES } from './camera-signing.js';

export const CAMERA_INGEST_PREFIX = '/api/camera-ingest';

export interface RawBodyRequest {
  method: string;
  originalUrl: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody?: Buffer;
  body?: unknown;
  _body?: boolean;
  destroy(): void;
  on(event: 'data', cb: (chunk: Buffer) => void): void;
  on(event: 'end' | 'error', cb: () => void): void;
}
interface Res {
  status(code: number): Res;
  json(body: unknown): void;
}

export function cameraRawBody(req: RawBodyRequest, res: Res, next: () => void): void {
  if (!req.originalUrl.startsWith(CAMERA_INGEST_PREFIX)) return next();
  req._body = true; // bộ đọc JSON của Nest bỏ qua yêu cầu này
  req.body = {};
  if (req.method === 'GET' || req.method === 'HEAD') {
    req.rawBody = Buffer.alloc(0);
    return next();
  }
  const type = String(req.headers['content-type'] ?? '');
  const limit = type.startsWith('image/') ? MAX_SNAPSHOT_BYTES : MAX_EVENTS_BODY_BYTES;
  const chunks: Buffer[] = [];
  let size = 0;
  let aborted = false;
  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    size += chunk.length;
    if (size > limit) {
      aborted = true;
      res.status(413).json({ statusCode: 413, message: `Thân yêu cầu vượt giới hạn ${Math.round(limit / 1024)} KB.` });
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (aborted) return;
    req.rawBody = Buffer.concat(chunks);
    next();
  });
  req.on('error', () => undefined);
}
