// M29-9: giữ nguyên văn thân yêu cầu webhook cuộc gọi để kiểm chữ ký đúng từng byte.
// Gắn trước bộ đọc JSON của Nest.
export const CALL_WEBHOOK_PATH = '/api/lien-lac/goi/webhook';
const MAX_BYTES = 64 * 1024;

export interface CallRawRequest {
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

export function callWebhookRawBody(req: CallRawRequest, res: Res, next: () => void): void {
  const path = req.originalUrl.split('?')[0];
  if (path !== CALL_WEBHOOK_PATH) return next();
  req._body = true;
  req.body = {};
  if (req.method === 'GET' || req.method === 'HEAD') {
    req.rawBody = Buffer.alloc(0);
    return next();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let aborted = false;
  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    size += chunk.length;
    if (size > MAX_BYTES) {
      aborted = true;
      res.status(413).json({ statusCode: 413, message: 'Thân yêu cầu vượt giới hạn 64 KB.' });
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
