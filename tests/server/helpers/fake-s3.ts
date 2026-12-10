// SX-12b: kho S3 giả lập chạy tại 127.0.0.1 (không gọi mạng ngoài) — lưu đối tượng trong bộ nhớ, kiểm chữ ký AWS SigV4 (khóa đúng mới nhận).
// Hỗ trợ PUT, GET, HEAD, DELETE như các thao tác phần mềm dùng.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sha256Hex, signV4 } from '../../../app/server/src/attachments/file-store.js';

export const FAKE_S3_KEY_ID = 'KHOA-GIA-LAP';
export const FAKE_S3_SECRET = 'bi-mat-gia-lap-khong-duoc-lo-ra-ngoai';
export const FAKE_S3_BUCKET = 'kho-gia-lap';

export function fakeS3() {
  const objects = new Map<string, Buffer>();
  const log: string[] = [];
  let failPutsFor: ((key: string) => boolean) | null = null;
  const read = (req: IncomingMessage) => new Promise<Buffer>((ok) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => ok(Buffer.concat(parts)));
  });
  const server: Server = createServer(async (req, res) => {
    const body = await read(req);
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    log.push(`${req.method} ${url.pathname}`);
    const auth = String(req.headers.authorization ?? '');
    const signed = /SignedHeaders=([^,]+)/.exec(auth)?.[1]?.split(';') ?? [];
    const headers: Record<string, string> = {};
    for (const h of signed) if (!['host', 'x-amz-date', 'x-amz-content-sha256'].includes(h)) headers[h] = String(req.headers[h] ?? '');
    const d = String(req.headers['x-amz-date'] ?? '');
    const now = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${d.slice(9, 11)}:${d.slice(11, 13)}:${d.slice(13, 15)}Z`);
    const expected = signV4({ method: req.method ?? 'GET', url, headers, payloadHash: sha256Hex(body), region: 'us-east-1', accessKeyId: FAKE_S3_KEY_ID, secretAccessKey: FAKE_S3_SECRET, now });
    if (expected.authorization !== auth) {
      res.writeHead(403, { 'content-type': 'application/xml' }).end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
      return;
    }
    const prefix = `/${FAKE_S3_BUCKET}/`;
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404).end();
      return;
    }
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (req.method === 'PUT') {
      if (failPutsFor?.(key)) {
        res.writeHead(507, { 'content-type': 'application/xml' }).end('<Error><Code>XMinioStorageFull</Code></Error>');
        return;
      }
      objects.set(key, body);
      res.writeHead(200).end();
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      const obj = objects.get(key);
      if (!obj) res.writeHead(404).end(req.method === 'GET' ? '<Error><Code>NoSuchKey</Code></Error>' : undefined);
      else res.writeHead(200, { 'content-length': obj.length }).end(req.method === 'GET' ? obj : undefined);
    } else if (req.method === 'DELETE') {
      objects.delete(key);
      res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  return {
    objects,
    log,
    failPuts: (fn: ((key: string) => boolean) | null) => { failPutsFor = fn; },
    start: () => new Promise<string>((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))),
    stop: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}
