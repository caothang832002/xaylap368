// SX-12 (docs/73 mục SX-12): lưu tệp trên kho kiểu S3 đặt tại máy chủ của khách — tùy chọn cấu hình, không viết cứng.
// - Mặc định (FILE_STORE trống hoặc "local"): tệp chỉ nằm ở thư mục UPLOAD_DIR như trước.
// - FILE_STORE=s3: mỗi tệp ghi vào UPLOAD_DIR (bản đệm) VÀ kho S3 (bản giữ lâu dài tại máy chủ của khách: MinIO, Ceph, Garage… nói giao thức S3).
//   Đọc: có ở thư mục thì đọc thư mục; mất (máy chủ cài lại, đĩa hỏng) thì lấy từ S3 và ghi lại bản đệm. Xóa: xóa cả hai nơi.
// - Khóa truy cập CHỈ lấy từ biến môi trường của máy chủ (S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY), không vào kho mã, không vào CSDL,
//   không trả qua API, không ghi nhật ký.
// - Không thêm thư viện: ký yêu cầu theo chuẩn AWS Signature Version 4 bằng node:crypto, gửi bằng fetch có sẵn của Node.
// SX-12b: mọi phân hệ đọc, ghi, xóa tệp qua fileStore() (hoặc storeFile/readStoredFile/deleteStoredFile bên dưới); chép tệp cũ sang S3:
// copyLocalFilesToS3 (lệnh luu-tep-cli.ts); màn hình Quản trị → Lưu tệp. Riêng ảnh thu nhỏ (thu-nho/) là bản suy ra, chỉ để ở thư mục.
import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export function uploadDir(): string {
  return resolve(process.env.UPLOAD_DIR ?? 'uploads');
}

export type FileStoreKind = 'THU_MUC' | 'S3';

export interface S3Settings {
  endpoint: URL;
  bucket: string;
  region: string;
  /** Tiền tố đặt trước mọi khóa (ví dụ "xaylap368/"), để dùng chung một thùng với ứng dụng khác. */
  prefix: string;
  /** true: http://dia-chi/thung/khoa (MinIO mặc định); false: http://thung.dia-chi/khoa. */
  pathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface FileStoreConfig {
  kind: FileStoreKind;
  s3: S3Settings | null;
  /** Lỗi cấu hình (chỉ nêu tên biến môi trường, không bao giờ nêu giá trị khóa). */
  errors: string[];
}

const BUCKET_RE = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** Đọc cấu hình kho tệp từ biến môi trường. Không ném lỗi: lỗi trả trong `errors` để màn hình trạng thái hiện được. */
export function readFileStoreConfig(env: NodeJS.ProcessEnv = process.env): FileStoreConfig {
  const raw = (env.FILE_STORE ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'local') return { kind: 'THU_MUC', s3: null, errors: [] };
  if (raw !== 's3') return { kind: 'THU_MUC', s3: null, errors: [`FILE_STORE chỉ nhận "local" hoặc "s3" (đang là "${raw.slice(0, 20)}").`] };
  const errors: string[] = [];
  let endpoint: URL | null = null;
  const endpointRaw = (env.S3_ENDPOINT ?? '').trim();
  if (!endpointRaw) errors.push('Thiếu S3_ENDPOINT (địa chỉ kho S3, ví dụ http://10.0.0.5:9000).');
  else {
    try {
      endpoint = new URL(endpointRaw);
      if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') errors.push('S3_ENDPOINT phải bắt đầu bằng http:// hoặc https://.');
      if (endpoint.username || endpoint.password) errors.push('S3_ENDPOINT không được chứa tên đăng nhập, mật khẩu; dùng S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.');
    } catch {
      errors.push('S3_ENDPOINT không phải địa chỉ hợp lệ.');
    }
  }
  const bucket = (env.S3_BUCKET ?? '').trim();
  if (!bucket) errors.push('Thiếu S3_BUCKET (tên thùng chứa).');
  else if (!BUCKET_RE.test(bucket)) errors.push('S3_BUCKET chỉ gồm chữ thường, số, dấu chấm, gạch ngang, dài 3–63 ký tự.');
  const accessKeyId = (env.S3_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY ?? '';
  if (!accessKeyId) errors.push('Thiếu S3_ACCESS_KEY_ID.');
  if (!secretAccessKey) errors.push('Thiếu S3_SECRET_ACCESS_KEY.');
  let prefix = (env.S3_PREFIX ?? '').trim().replace(/^\/+/, '');
  if (prefix && !prefix.endsWith('/')) prefix += '/';
  if (prefix && !/^[A-Za-z0-9._\-/]+$/.test(prefix)) errors.push('S3_PREFIX chỉ gồm chữ, số, dấu chấm, gạch dưới, gạch ngang, gạch chéo.');
  const pathStyle = (env.S3_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false';
  const region = (env.S3_REGION ?? '').trim() || 'us-east-1';
  if (errors.length || !endpoint) return { kind: 'S3', s3: null, errors };
  return { kind: 'S3', s3: { endpoint, bucket, region, prefix, pathStyle, accessKeyId, secretAccessKey }, errors };
}

// ---------------------------------------------------------------- Ký yêu cầu (AWS Signature Version 4)

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/** Mã hóa theo RFC 3986 như S3 yêu cầu (giữ A-Z a-z 0-9 - _ . ~). */
function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export interface SignInput {
  method: string;
  url: URL;
  /** Các đầu mục sẽ ký (ngoài host, x-amz-date, x-amz-content-sha256 do hàm tự thêm). */
  headers?: Record<string, string>;
  payloadHash: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  now: Date;
  service?: string;
}

/** Trả bộ đầu mục cần gửi kèm (đã gồm Authorization). */
export function signV4(input: SignInput): Record<string, string> {
  const service = input.service ?? 's3';
  const amzDate = input.now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = v;
  headers.host = input.url.host;
  headers['x-amz-date'] = amzDate;
  headers['x-amz-content-sha256'] = input.payloadHash;
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n].trim().replace(/\s+/g, ' ')}\n`).join('');
  const signedHeaders = names.join(';');
  const canonicalUri = input.url.pathname.split('/').map((seg) => uriEncode(decodeURIComponent(seg))).join('/') || '/';
  const query = [...input.url.searchParams.entries()]
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalRequest = [input.method.toUpperCase(), canonicalUri, query, canonicalHeaders, signedHeaders, input.payloadHash].join('\n');
  const scope = `${day}/${input.region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${input.secretAccessKey}`, day);
  const kSigning = hmac(hmac(hmac(kDate, input.region), service), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

// ---------------------------------------------------------------- Ứng dụng khách S3 tối giản

export class S3Error extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(`Kho S3 trả lỗi ${status}${code ? ` (${code})` : ''}.`);
  }
}

const S3_TIMEOUT_MS = 60_000;

export class S3ObjectClient {
  constructor(private readonly s: S3Settings, private readonly clock: () => Date = () => new Date()) {}

  objectUrl(key: string): URL {
    const fullKey = this.s.prefix + key;
    const path = fullKey.split('/').map(uriEncode).join('/');
    const base = new URL(this.s.endpoint.toString());
    const basePath = base.pathname.replace(/\/+$/, '');
    if (this.s.pathStyle) {
      base.pathname = `${basePath}/${this.s.bucket}/${path}`;
    } else {
      base.hostname = `${this.s.bucket}.${base.hostname}`;
      base.pathname = `${basePath}/${path}`;
    }
    base.search = '';
    return base;
  }

  private async send(method: string, key: string, body?: Buffer, extra?: Record<string, string>): Promise<Response> {
    const url = this.objectUrl(key);
    const payloadHash = sha256Hex(body ?? Buffer.alloc(0));
    const headers = signV4({ method, url, headers: extra, payloadHash, region: this.s.region, accessKeyId: this.s.accessKeyId, secretAccessKey: this.s.secretAccessKey, now: this.clock() });
    delete headers.host; // fetch tự đặt host đúng như url
    return fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(S3_TIMEOUT_MS) });
  }

  private static async fail(res: Response): Promise<never> {
    const text = await res.text().catch(() => '');
    const code = /<Code>([^<]{1,64})<\/Code>/.exec(text)?.[1] ?? '';
    throw new S3Error(res.status, code);
  }

  async put(key: string, data: Buffer, contentType = 'application/octet-stream'): Promise<void> {
    const res = await this.send('PUT', key, data, { 'content-type': contentType });
    if (!res.ok) await S3ObjectClient.fail(res);
    await res.arrayBuffer().catch(() => undefined);
  }

  /** null khi không có đối tượng (404). */
  async get(key: string): Promise<Buffer | null> {
    const res = await this.send('GET', key);
    if (res.status === 404) {
      await res.arrayBuffer().catch(() => undefined);
      return null;
    }
    if (!res.ok) await S3ObjectClient.fail(res);
    return Buffer.from(await res.arrayBuffer());
  }

  /** SX-12b: có đối tượng hay chưa (HEAD), dùng khi chép tệp cũ để không chép trùng. */
  async exists(key: string): Promise<boolean> {
    const res = await this.send('HEAD', key);
    await res.arrayBuffer().catch(() => undefined);
    if (res.status === 404) return false;
    if (!res.ok) throw new S3Error(res.status, '');
    return true;
  }

  async remove(key: string): Promise<void> {
    const res = await this.send('DELETE', key);
    // S3 trả 204 cả khi không có đối tượng; một số kho trả 404 — đều coi là đã xóa.
    if (!res.ok && res.status !== 404) await S3ObjectClient.fail(res);
    await res.arrayBuffer().catch(() => undefined);
  }
}

// ---------------------------------------------------------------- Kho tệp dùng trong ứng dụng

/** Khóa lưu trữ do máy chủ tự sinh ("ab/<uuid>", "dau/<uuid>.jpg"); chặn khóa lạ để không đọc, ghi ra ngoài thư mục. */
export function assertStorageKey(key: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(key) || key.split('/').some((seg) => seg === '..' || seg === '.')) {
    throw new Error('Khóa lưu trữ tệp không hợp lệ.');
  }
}

export interface FileStore {
  readonly kind: FileStoreKind;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  /** null khi không có tệp ở đâu cả. */
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

async function readLocal(key: string): Promise<Buffer | null> {
  try {
    return await readFile(join(uploadDir(), key));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

async function writeLocal(key: string, data: Buffer): Promise<void> {
  const path = join(uploadDir(), key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

class LocalFileStore implements FileStore {
  readonly kind = 'THU_MUC' as const;
  async put(key: string, data: Buffer) {
    assertStorageKey(key);
    await writeLocal(key, data);
  }
  async get(key: string) {
    assertStorageKey(key);
    return readLocal(key);
  }
  async remove(key: string) {
    assertStorageKey(key);
    await rm(join(uploadDir(), key), { force: true });
  }
}

/** Thư mục là bản đệm, S3 là bản giữ lâu dài. Ghi S3 hỏng thì bỏ bản đệm vừa ghi và báo lỗi: không nhận tệp chỉ có một nơi. */
export class S3BackedFileStore implements FileStore {
  readonly kind = 'S3' as const;
  constructor(readonly client: S3ObjectClient) {}
  async put(key: string, data: Buffer, contentType?: string) {
    assertStorageKey(key);
    await writeLocal(key, data);
    try {
      await this.client.put(key, data, contentType);
    } catch (err) {
      await rm(join(uploadDir(), key), { force: true });
      throw err;
    }
  }
  async get(key: string) {
    assertStorageKey(key);
    const local = await readLocal(key);
    if (local) return local;
    const remote = await this.client.get(key);
    if (remote) await writeLocal(key, remote).catch(() => undefined); // không ghi được bản đệm thì vẫn trả nội dung
    return remote;
  }
  async remove(key: string) {
    assertStorageKey(key);
    await rm(join(uploadDir(), key), { force: true });
    await this.client.remove(key);
  }
}

class MisconfiguredFileStore implements FileStore {
  readonly kind = 'S3' as const;
  constructor(private readonly errors: string[]) {}
  private fail(): never {
    throw new Error(`Cấu hình kho tệp S3 chưa đúng: ${this.errors.join(' ')}`);
  }
  async put(): Promise<void> {
    this.fail();
  }
  async get(): Promise<Buffer | null> {
    this.fail();
  }
  async remove(): Promise<void> {
    this.fail();
  }
}

let cached: { signature: string; store: FileStore } | null = null;

function envSignature(env: NodeJS.ProcessEnv): string {
  return ['FILE_STORE', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_PREFIX', 'S3_PATH_STYLE', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']
    .map((k) => sha256Hex(env[k] ?? ''))
    .join('.');
}

/** Kho tệp theo cấu hình hiện tại (đọc lại khi biến môi trường đổi). */
export function fileStore(): FileStore {
  const signature = envSignature(process.env);
  if (cached?.signature === signature) return cached.store;
  const config = readFileStoreConfig();
  const store: FileStore = config.kind === 'THU_MUC'
    ? new LocalFileStore()
    : config.s3
      ? new S3BackedFileStore(new S3ObjectClient(config.s3))
      : new MisconfiguredFileStore(config.errors);
  cached = { signature, store };
  return store;
}

/** Trạng thái để quản trị xem: không bao giờ có khóa truy cập, chỉ báo đã đặt hay chưa. */
export function fileStoreStatus(env: NodeJS.ProcessEnv = process.env) {
  const config = readFileStoreConfig(env);
  const endpointRaw = (env.S3_ENDPOINT ?? '').trim();
  let diaChi: string | null = null;
  try {
    diaChi = endpointRaw ? new URL(endpointRaw).origin : null;
  } catch {
    diaChi = null;
  }
  return {
    kieu: config.kind,
    moTa: config.kind === 'THU_MUC'
      ? 'Tệp lưu ở thư mục trên máy chủ ứng dụng.'
      : 'Tệp lưu ở thư mục trên máy chủ ứng dụng (bản đệm) và kho S3 tại máy chủ của công ty (bản giữ lâu dài).',
    s3: config.kind === 'S3'
      ? {
          diaChi,
          thung: (env.S3_BUCKET ?? '').trim() || null,
          vung: (env.S3_REGION ?? '').trim() || 'us-east-1',
          tienTo: (env.S3_PREFIX ?? '').trim() || null,
          kieuDuongDan: (env.S3_PATH_STYLE ?? 'true').trim().toLowerCase() === 'false' ? 'TEN_MIEN' : 'DUONG_DAN',
          daDatKhoaTruyCap: Boolean((env.S3_ACCESS_KEY_ID ?? '').trim() && env.S3_SECRET_ACCESS_KEY),
        }
      : null,
    loiCauHinh: config.errors,
  };
}

/** Thử ghi, đọc, xóa một tệp nhỏ trên kho S3 (nút "Kiểm tra kết nối"). Lỗi chỉ nêu mã trạng thái, không nêu khóa. */
export async function probeFileStore(key: string): Promise<{ dat: boolean; thoiGianMs: number; loi: string | null }> {
  const started = Date.now();
  const config = readFileStoreConfig();
  if (config.kind !== 'S3') return { dat: false, thoiGianMs: 0, loi: 'Đang lưu tệp ở thư mục, chưa bật kho S3 (FILE_STORE=s3).' };
  if (!config.s3) return { dat: false, thoiGianMs: 0, loi: `Cấu hình chưa đúng: ${config.errors.join(' ')}` };
  const client = new S3ObjectClient(config.s3);
  const data = Buffer.from(`kiem-tra-ket-noi ${new Date().toISOString()}`);
  try {
    await client.put(key, data, 'text/plain');
    const back = await client.get(key);
    await client.remove(key);
    if (!back || !back.equals(data)) return { dat: false, thoiGianMs: Date.now() - started, loi: 'Đọc lại tệp thử không khớp nội dung đã ghi.' };
    return { dat: true, thoiGianMs: Date.now() - started, loi: null };
  } catch (err) {
    const msg = err instanceof S3Error ? err.message : 'Không kết nối được kho S3 (sai địa chỉ, cổng, hoặc kho không chạy).';
    return { dat: false, thoiGianMs: Date.now() - started, loi: msg };
  }
}

// ---------------------------------------------------------------- SX-12b: hàm dùng chung cho các phân hệ

/** Ghi tệp theo kho đang cấu hình (thay cho mkdir + writeFile vào UPLOAD_DIR). */
export async function storeFile(key: string, data: Buffer, contentType?: string): Promise<void> {
  await fileStore().put(key, data, contentType);
}

/**
 * Đọc tệp theo kho đang cấu hình (thay cho readFile(join(UPLOAD_DIR, khóa))). Không có tệp (hoặc khóa lạ) thì ném lỗi mã ENOENT
 * như readFile để các chỗ gọi cũ giữ nguyên cách báo "tệp không còn trên máy chủ".
 */
export async function readStoredFile(key: string): Promise<Buffer> {
  let content: Buffer | null = null;
  try {
    assertStorageKey(key);
  } catch {
    throw Object.assign(new Error('Không tìm thấy tệp.'), { code: 'ENOENT' });
  }
  content = await fileStore().get(key);
  if (!content) throw Object.assign(new Error('Không tìm thấy tệp.'), { code: 'ENOENT' });
  return content;
}

/** Xóa tệp ở mọi nơi đang lưu (không có thì thôi). Khóa lạ thì bỏ qua. */
export async function deleteStoredFile(key: string): Promise<void> {
  try {
    assertStorageKey(key);
  } catch {
    return;
  }
  await fileStore().remove(key);
}

// ---------------------------------------------------------------- SX-12b: chép tệp cũ ở thư mục lên S3

export interface CopyProgress {
  /** Khóa cuối cùng đã xử lý (theo thứ tự tên), để chạy lại thì đi tiếp. */
  lastKey: string | null;
  scanned: number;
  copied: number;
  skipped: number;
  failed: number;
  errors: { key: string; loi: string }[];
  done: boolean;
}

async function listLocalKeys(root: string): Promise<string[]> {
  const { readdir } = await import('node:fs/promises');
  const out: string[] = [];
  const walk = async (rel: string) => {
    const entries = await readdir(join(root, rel), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        // Ảnh thu nhỏ là bản suy ra (tạo lại được), tệp thử kết nối là tạm: không chép.
        if (!rel && (e.name === 'thu-nho' || e.name === '_kiem-tra')) continue;
        await walk(child);
      } else if (e.isFile()) {
        try {
          assertStorageKey(child);
          out.push(child);
        } catch {
          /* tên lạ (tệp tạm, tệp hệ thống) không phải tệp ứng dụng: bỏ qua */
        }
      }
    }
  };
  await walk('');
  return out.sort();
}

/**
 * Chép tệp đang có ở thư mục UPLOAD_DIR lên kho S3 theo lô. Tệp đã có trên S3 thì bỏ qua (chạy lại không chép trùng).
 * Đi theo thứ tự tên; `from` là khóa cuối của lần trước. Trả tiến độ để ghi ra tệp, chạy lần sau tiếp tục.
 */
export async function copyLocalFilesToS3(
  client: S3ObjectClient,
  opts: { from?: string | null; batchSize?: number; maxFiles?: number; onBatch?: (p: CopyProgress) => void | Promise<void> } = {},
): Promise<CopyProgress> {
  const batchSize = Math.max(1, Math.min(opts.batchSize ?? 50, 500));
  const root = uploadDir();
  const keys = (await listLocalKeys(root)).filter((k) => !opts.from || k > opts.from);
  const limit = opts.maxFiles && opts.maxFiles > 0 ? Math.min(opts.maxFiles, keys.length) : keys.length;
  const p: CopyProgress = { lastKey: opts.from ?? null, scanned: 0, copied: 0, skipped: 0, failed: 0, errors: [], done: false };
  for (let i = 0; i < limit; i += batchSize) {
    for (const key of keys.slice(i, Math.min(i + batchSize, limit))) {
      p.scanned += 1;
      try {
        if (await client.exists(key)) p.skipped += 1;
        else {
          await client.put(key, await readFile(join(root, key)));
          p.copied += 1;
        }
      } catch (err) {
        p.failed += 1;
        if (p.errors.length < 100) p.errors.push({ key, loi: err instanceof S3Error ? err.message : 'Không kết nối được kho S3 hoặc không đọc được tệp.' });
      }
      p.lastKey = key;
    }
    await opts.onBatch?.({ ...p, errors: [...p.errors] });
  }
  p.done = limit === keys.length;
  return p;
}
