// SX-12 (docs/73 mục SX-12): tùy chọn lưu tệp trên kho kiểu S3 đặt tại máy chủ của khách. Cấu hình bằng biến môi trường, khóa không vào kho
// mã, không trả qua API. Kho S3 trong bài là máy chủ giả lập chạy tại 127.0.0.1 (không gọi mạng ngoài). Dữ liệu giả lập.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '../../app/server/src/access/permissions.js';
import {
  S3BackedFileStore, S3ObjectClient, assertStorageKey, fileStore, uploadDir, fileStoreStatus, probeFileStore, readFileStoreConfig, sha256Hex, signV4,
  type S3Settings,
} from '../../app/server/src/attachments/file-store.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp } from './helpers/app.js';

const KEY_ID = 'KHOA-GIA-LAP';
const SECRET = 'bi-mat-gia-lap-khong-duoc-lo-ra-ngoai';
const BUCKET = 'kho-gia-lap';

/** Kho S3 giả lập: lưu đối tượng trong bộ nhớ, kiểm chữ ký bằng đúng thuật toán AWS SigV4 (khóa đúng mới nhận). */
function fakeS3() {
  const objects = new Map<string, Buffer>();
  const log: string[] = [];
  let failPuts = false;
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
    const amzDate = String(req.headers['x-amz-date'] ?? '');
    const now = new Date(`${amzDate.slice(0, 4)}-${amzDate.slice(4, 6)}-${amzDate.slice(6, 8)}T${amzDate.slice(9, 11)}:${amzDate.slice(11, 13)}:${amzDate.slice(13, 15)}Z`);
    const expected = signV4({ method: req.method ?? 'GET', url, headers, payloadHash: sha256Hex(body), region: 'us-east-1', accessKeyId: KEY_ID, secretAccessKey: SECRET, now });
    if (expected.authorization !== auth || req.headers['x-amz-content-sha256'] !== sha256Hex(body)) {
      res.writeHead(403, { 'content-type': 'application/xml' }).end('<Error><Code>SignatureDoesNotMatch</Code></Error>');
      return;
    }
    const prefix = `/${BUCKET}/`;
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404).end('<Error><Code>NoSuchBucket</Code></Error>');
      return;
    }
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (req.method === 'PUT') {
      if (failPuts) {
        res.writeHead(507, { 'content-type': 'application/xml' }).end('<Error><Code>XMinioStorageFull</Code></Error>');
        return;
      }
      objects.set(key, body);
      res.writeHead(200).end();
    } else if (req.method === 'GET') {
      const obj = objects.get(key);
      if (!obj) res.writeHead(404, { 'content-type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>');
      else res.writeHead(200, { 'content-type': 'application/octet-stream' }).end(obj);
    } else if (req.method === 'DELETE') {
      objects.delete(key);
      res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  return {
    objects,
    log,
    setFailPuts: (v: boolean) => { failPuts = v; },
    start: () => new Promise<string>((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))),
    stop: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

const ENV_KEYS = ['FILE_STORE', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_PREFIX', 'S3_PATH_STYLE', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'UPLOAD_DIR'] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
function restoreEnv() {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
}
function useS3(endpoint: string, prefix = '') {
  Object.assign(process.env, { FILE_STORE: 's3', S3_ENDPOINT: endpoint, S3_BUCKET: BUCKET, S3_ACCESS_KEY_ID: KEY_ID, S3_SECRET_ACCESS_KEY: SECRET, S3_PREFIX: prefix });
}

describe('SX-12: cấu hình và chữ ký kho S3 (không cần cơ sở dữ liệu)', () => {
  it('ký yêu cầu đúng ví dụ chuẩn của AWS Signature Version 4 (GET có Range)', () => {
    const headers = signV4({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { Range: 'bytes=0-9' },
      payloadHash: sha256Hex(''),
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(headers.authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
    );
  });

  it('mặc định lưu thư mục; bật s3 thiếu biến thì báo tên biến, không nêu giá trị khóa; khóa không có trong trạng thái', () => {
    expect(readFileStoreConfig({})).toEqual({ kind: 'THU_MUC', s3: null, errors: [] });
    expect(readFileStoreConfig({ FILE_STORE: 'ftp' }).errors.join(' ')).toMatch(/chỉ nhận "local" hoặc "s3"/);
    const missing = readFileStoreConfig({ FILE_STORE: 's3', S3_SECRET_ACCESS_KEY: SECRET });
    expect(missing.kind).toBe('S3');
    expect(missing.s3).toBeNull();
    const text = missing.errors.join(' ');
    expect(text).toMatch(/S3_ENDPOINT/);
    expect(text).toMatch(/S3_BUCKET/);
    expect(text).toMatch(/S3_ACCESS_KEY_ID/);
    expect(text).not.toContain(SECRET);
    expect(readFileStoreConfig({ FILE_STORE: 's3', S3_ENDPOINT: 'http://ai:matkhau@10.0.0.5:9000', S3_BUCKET: 'Thung_Sai', S3_ACCESS_KEY_ID: 'a', S3_SECRET_ACCESS_KEY: 'b' }).errors.join(' '))
      .toMatch(/không được chứa tên đăng nhập.*S3_BUCKET chỉ gồm/);
    const ok = readFileStoreConfig({ FILE_STORE: 'S3', S3_ENDPOINT: 'http://10.0.0.5:9000', S3_BUCKET: 'tep-368', S3_ACCESS_KEY_ID: KEY_ID, S3_SECRET_ACCESS_KEY: SECRET, S3_PREFIX: '/xaylap368' });
    expect(ok.errors).toEqual([]);
    expect(ok.s3).toMatchObject({ bucket: 'tep-368', region: 'us-east-1', prefix: 'xaylap368/', pathStyle: true });
    const status = fileStoreStatus({ FILE_STORE: 's3', S3_ENDPOINT: 'http://10.0.0.5:9000/', S3_BUCKET: 'tep-368', S3_ACCESS_KEY_ID: KEY_ID, S3_SECRET_ACCESS_KEY: SECRET });
    expect(status).toMatchObject({ kieu: 'S3', s3: { diaChi: 'http://10.0.0.5:9000', thung: 'tep-368', daDatKhoaTruyCap: true }, loiCauHinh: [] });
    const json = JSON.stringify(status);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(KEY_ID);
  });

  it('khóa lưu trữ lạ (đi ngược thư mục, đường dẫn tuyệt đối) bị chặn; địa chỉ đối tượng theo kiểu đường dẫn và kiểu tên miền', () => {
    expect(() => assertStorageKey('ab/1f0c-uuid')).not.toThrow();
    expect(() => assertStorageKey('dau/x.jpg')).not.toThrow();
    for (const bad of ['../etc/passwd', '/tuyet-doi', 'ab/../../x', 'ab//x', '']) expect(() => assertStorageKey(bad)).toThrow(/không hợp lệ/);
    const base: S3Settings = { endpoint: new URL('http://kho.noibo:9000/goc'), bucket: 'tep-368', region: 'us-east-1', prefix: 'xl/', pathStyle: true, accessKeyId: 'a', secretAccessKey: 'b' };
    expect(new S3ObjectClient(base).objectUrl('ab/c d').toString()).toBe('http://kho.noibo:9000/goc/tep-368/xl/ab/c%20d');
    expect(new S3ObjectClient({ ...base, pathStyle: false }).objectUrl('ab/c').toString()).toBe('http://tep-368.kho.noibo:9000/goc/xl/ab/c');
  });
});

describe('SX-12: ghi, đọc, xóa qua kho S3 giả lập (không cần cơ sở dữ liệu)', () => {
  const s3 = fakeS3();
  let endpoint = '';
  let dir = '';
  beforeAll(async () => {
    endpoint = await s3.start();
    dir = await mkdtemp(join(tmpdir(), 'sx12-'));
  });
  afterAll(async () => {
    restoreEnv();
    await s3.stop();
    await rm(dir, { recursive: true, force: true });
  });
  afterEach(() => {
    restoreEnv();
    s3.setFailPuts(false);
  });

  it('ghi vào thư mục và S3; mất bản ở thư mục thì đọc lại từ S3 và ghi lại bản đệm; xóa cả hai nơi', async () => {
    process.env.UPLOAD_DIR = dir;
    useS3(endpoint, 'xaylap368');
    const store = fileStore();
    expect(store).toBeInstanceOf(S3BackedFileStore);
    const key = `ab/${randomUUID()}`;
    const data = Buffer.from('biên bản nghiệm thu giả lập');
    await store.put(key, data, 'application/pdf');
    expect(s3.objects.get(`xaylap368/${key}`)?.equals(data)).toBe(true);
    await rm(join(dir, key));
    expect((await store.get(key))?.equals(data)).toBe(true);
    expect((await stat(join(dir, key))).size).toBe(data.length);
    expect(await store.get(`ab/${randomUUID()}`)).toBeNull();
    await store.remove(key);
    expect(s3.objects.has(`xaylap368/${key}`)).toBe(false);
    expect(await store.get(key)).toBeNull();
  });

  it('kho S3 từ chối ghi thì báo lỗi và không để lại bản ở thư mục; khóa sai thì kho từ chối chữ ký', async () => {
    process.env.UPLOAD_DIR = dir;
    useS3(endpoint);
    s3.setFailPuts(true);
    const key = `cd/${randomUUID()}`;
    await expect(fileStore().put(key, Buffer.from('x'))).rejects.toThrow(/507 \(XMinioStorageFull\)/);
    await expect(stat(join(dir, key))).rejects.toThrow();
    s3.setFailPuts(false);
    process.env.S3_SECRET_ACCESS_KEY = 'khoa-sai';
    const err = await fileStore().put(key, Buffer.from('x')).catch((e: Error) => e);
    expect(String(err)).toMatch(/403 \(SignatureDoesNotMatch\)/);
    expect(String(err)).not.toContain('khoa-sai');
  });

  it('thử kết nối: đạt khi đúng khóa (tệp thử được xóa), báo lỗi dễ hiểu khi chưa bật hoặc sai cấu hình', async () => {
    useS3(endpoint);
    const before = s3.objects.size;
    const ok = await probeFileStore(`_kiem-tra/${randomUUID()}`);
    expect(ok).toMatchObject({ dat: true, loi: null });
    expect(s3.objects.size).toBe(before);
    delete process.env.FILE_STORE;
    expect((await probeFileStore('_kiem-tra/a')).loi).toMatch(/chưa bật kho S3/);
    useS3('http://127.0.0.1:1');
    const down = await probeFileStore('_kiem-tra/b');
    expect(down.dat).toBe(false);
    expect(down.loi).toMatch(/Không kết nối được kho S3/);
  });

  it('đang lưu thư mục (mặc định) thì không gọi tới S3', async () => {
    process.env.UPLOAD_DIR = dir;
    delete process.env.FILE_STORE;
    const calls = s3.log.length;
    const key = `ef/${randomUUID()}`;
    await fileStore().put(key, Buffer.from('nhật ký giả lập'));
    expect((await fileStore().get(key))?.toString()).toBe('nhật ký giả lập');
    await fileStore().remove(key);
    expect(s3.log.length).toBe(calls);
  });

  it('quyền LUU_TEP_CAU_HINH chỉ thuộc Quản trị', () => {
    const holders = Object.entries(ROLE_PERMISSIONS).filter(([, perms]) => perms.includes('LUU_TEP_CAU_HINH')).map(([role]) => role);
    expect(holders).toEqual(['QUAN_TRI']);
  });
});

describe.skipIf(!hasDatabase)('SX-12: tệp đính kèm qua API khi bật kho S3', () => {
  const s3 = fakeS3();
  let t: TestApp;
  let endpoint = '';
  beforeAll(async () => {
    endpoint = await s3.start();
    t = await createTestApp();
  });
  afterAll(async () => {
    restoreEnv();
    await t?.close();
    await s3.stop();
  });

  it('tải lên ghi vào S3; mất bản ở thư mục vẫn tải về được; xóa tệp xóa luôn trên S3; quản trị xem trạng thái không thấy khóa', async () => {
    useS3(endpoint);
    const projectId = await createProject(t.prisma);
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    const engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    const diary = await t.prisma.siteDiary.create({ data: { projectId, date: new Date('2026-12-10T00:00:00.000Z'), shift: 'CA_NGAY', authorId: engineer.id, status: 'NHAP', syncKey: uniq('nk') } });
    const bytes = Buffer.from(`%PDF-1.4 biên bản giả lập ${randomUUID()}`);
    const up = await api(t.app, engineer).upload('/tep', bytes, 'bien-ban-gia-lap.pdf', { doiTuong: 'SiteDiary', doiTuongId: diary.id });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const row = await t.prisma.attachment.findUniqueOrThrow({ where: { id: up.body.id } });
    expect(s3.objects.get(row.storageKey)?.equals(bytes)).toBe(true);

    await rm(join(uploadDir(), row.storageKey), { force: true });
    const down = await api(t.app, engineer).get(`/tep/${row.id}`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(down.status).toBe(200);
    expect((down.body as Buffer).equals(bytes)).toBe(true);

    const status = await api(t.app, admin).get('/quan-tri/luu-tep').expect(200);
    expect(status.body).toMatchObject({ kieu: 'S3', s3: { thung: BUCKET, daDatKhoaTruyCap: true } });
    expect(JSON.stringify(status.body)).not.toContain(SECRET);
    await api(t.app, engineer).get('/quan-tri/luu-tep').expect(403);
    const probe = await api(t.app, admin).post('/quan-tri/luu-tep/kiem-tra').expect(201);
    expect(probe.body.dat).toBe(true);
    expect(await t.prisma.auditLog.count({ where: { entityType: 'KhoTep', action: 'KIEM_TRA_KET_NOI', userId: admin.id } })).toBe(1);

    await api(t.app, engineer).delete(`/tep/${row.id}`).expect(200);
    if (!(await t.prisma.attachment.count({ where: { storageKey: row.storageKey } }))) expect(s3.objects.has(row.storageKey)).toBe(false);
  });
});
