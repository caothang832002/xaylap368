// SX-12b (docs/73 mục SX-12): mọi phân hệ đọc, ghi, xóa tệp qua lớp kho tệp (thư mục hoặc kho S3 tại máy chủ công ty); lệnh chép tệp cũ
// lên S3 theo lô (ghi tiến độ, chạy lại không chép trùng); Quản trị → Lưu tệp xem tiến độ. Kho S3 là máy chủ giả lập tại 127.0.0.1.
// Dữ liệu giả lập.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PROGRESS_FILE, readCopyProgress, runCopyCommand } from '../../app/server/src/attachments/file-store-cli.js';
import {
  copyLocalFilesToS3, deleteStoredFile, readFileStoreConfig, readStoredFile, S3ObjectClient, storeFile, uploadDir,
} from '../../app/server/src/attachments/file-store.js';
import { removeStoredFile as removeChatFile, storeChatBytes } from '../../app/server/src/chat/chat-files.js';
import { storeOnce } from '../../app/server/src/doc-store/lifecycle.js';
import { api, createTestApp, createUser, hasDatabase, type TestApp } from './helpers/app.js';
import { FAKE_S3_BUCKET, FAKE_S3_KEY_ID, FAKE_S3_SECRET, fakeS3 } from './helpers/fake-s3.js';

const ENV_KEYS = ['FILE_STORE', 'S3_ENDPOINT', 'S3_BUCKET', 'S3_REGION', 'S3_PREFIX', 'S3_PATH_STYLE', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'UPLOAD_DIR'] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
function restoreEnv() {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
}
function useS3(endpoint: string) {
  Object.assign(process.env, { FILE_STORE: 's3', S3_ENDPOINT: endpoint, S3_BUCKET: FAKE_S3_BUCKET, S3_ACCESS_KEY_ID: FAKE_S3_KEY_ID, S3_SECRET_ACCESS_KEY: FAKE_S3_SECRET, S3_PREFIX: '' });
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

async function listTs(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'generated') out.push(...(await listTs(p)));
    } else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('SX-12b: các phân hệ đi qua lớp kho tệp (không cần cơ sở dữ liệu)', () => {
  const s3 = fakeS3();
  let endpoint = '';
  let dir = '';
  beforeAll(async () => {
    endpoint = await s3.start();
  });
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sx12b-'));
    process.env.UPLOAD_DIR = dir;
    useS3(endpoint);
    s3.objects.clear();
    s3.failPuts(null);
  });
  afterAll(async () => {
    restoreEnv();
    await s3.stop();
  });

  it('không còn mã nguồn nào đọc, ghi thẳng thư mục UPLOAD_DIR ngoài lớp kho tệp (trừ ảnh thu nhỏ — bản suy ra)', async () => {
    const root = join(__dirname, '../../app/server/src');
    const offenders: string[] = [];
    for (const file of await listTs(root)) {
      const rel = relative(root, file).replace(/\\/g, '/');
      if (rel === 'attachments/file-store.ts' || rel === 'attachments/file-store-cli.ts' || rel === 'overview/field-photo-thumbnail.ts') continue;
      const text = await readFile(file, 'utf8');
      if (/uploadDir\(\)/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it('đọc tệp không có hoặc khóa lạ: lỗi mã ENOENT như đọc thư mục; xóa khóa lạ thì bỏ qua', async () => {
    const missing = await readStoredFile(`ab/${randomUUID()}`).catch((e: NodeJS.ErrnoException) => e);
    expect((missing as NodeJS.ErrnoException).code).toBe('ENOENT');
    const odd = await readStoredFile('../etc/passwd').catch((e: NodeJS.ErrnoException) => e);
    expect((odd as NodeJS.ErrnoException).code).toBe('ENOENT');
    await expect(deleteStoredFile('../ngoai-thu-muc')).resolves.toBeUndefined();
    const key = `cd/${randomUUID()}`;
    await storeFile(key, Buffer.from('biên bản giả lập'), 'text/plain');
    expect(s3.objects.get(key)?.toString()).toBe('biên bản giả lập');
    await rm(join(dir, key));
    expect((await readStoredFile(key)).toString()).toBe('biên bản giả lập');
    await deleteStoredFile(key);
    expect(s3.objects.has(key)).toBe(false);
  });

  it('kho hồ sơ (lưu một lần theo mã băm): ghi lên S3; mất bản ở thư mục vẫn dùng lại được tệp cũ từ S3', async () => {
    const buffer = Buffer.from(`%PDF-1.4 hồ sơ giả lập ${randomUUID()}`);
    const hash = sha(buffer);
    const blob = { buffer, originalname: 'ho-so-gia-lap.pdf', mimetype: 'application/pdf', size: buffer.length };
    const none = { attachment: { findMany: async () => [] } };
    const first = await storeOnce(none, blob, hash);
    expect(first.reused).toBe(false);
    expect(s3.objects.get(first.storageKey)?.equals(buffer)).toBe(true);
    await rm(join(dir, first.storageKey));
    const withOld = { attachment: { findMany: async () => [{ storageKey: first.storageKey }] } };
    const second = await storeOnce(withOld, blob, hash);
    expect(second).toMatchObject({ reused: true, storageKey: first.storageKey });
  });

  it('tệp trò chuyện: ghi lên S3, xóa khi không còn bản ghi thì xóa cả trên S3', async () => {
    const stored = await storeChatBytes(Buffer.from('tin nhắn kèm tệp giả lập'));
    expect(s3.objects.has(stored.storageKey)).toBe(true);
    await removeChatFile(stored.storageKey);
    expect(s3.objects.has(stored.storageKey)).toBe(false);
    await expect(stat(join(dir, stored.storageKey))).rejects.toThrow();
  });

  it('chép tệp cũ lên S3 theo lô: bỏ ảnh thu nhỏ, tệp thử, tệp tiến độ; tệp đã có thì bỏ qua; dừng theo số tối đa rồi đi tiếp', async () => {
    const keys = ['aa/1', 'aa/2', 'bb/3', 'cc/4', 'dd/5'];
    for (const k of keys) {
      await mkdir(join(dir, k.split('/')[0]!), { recursive: true });
      await writeFile(join(dir, k), `noi-dung-${k}`);
    }
    await mkdir(join(dir, 'thu-nho', 'aa'), { recursive: true });
    await writeFile(join(dir, 'thu-nho', 'aa', '1.jpg'), 'anh-nho');
    await mkdir(join(dir, '_kiem-tra'), { recursive: true });
    await writeFile(join(dir, '_kiem-tra', 'x'), 'tam');
    await writeFile(join(dir, PROGRESS_FILE), '{}');
    s3.objects.set('bb/3', Buffer.from('noi-dung-bb/3'));
    const config = readFileStoreConfig();
    const client = new S3ObjectClient(config.s3!);
    const batches: number[] = [];
    const part = await copyLocalFilesToS3(client, { batchSize: 2, maxFiles: 3, onBatch: (p) => { batches.push(p.scanned); } });
    expect(batches).toEqual([2, 3]);
    expect(part).toMatchObject({ scanned: 3, copied: 2, skipped: 1, failed: 0, lastKey: 'bb/3', done: false });
    const rest = await copyLocalFilesToS3(client, { from: part.lastKey, batchSize: 2 });
    expect(rest).toMatchObject({ scanned: 2, copied: 2, skipped: 0, done: true });
    expect([...s3.objects.keys()].sort()).toEqual(keys);
    expect(s3.objects.get('dd/5')?.toString()).toBe('noi-dung-dd/5');
    // Chạy lại từ đầu: không PUT thêm lần nào.
    const putsBefore = s3.log.filter((l) => l.startsWith('PUT')).length;
    const again = await copyLocalFilesToS3(client);
    expect(again).toMatchObject({ scanned: 5, copied: 0, skipped: 5, done: true });
    expect(s3.log.filter((l) => l.startsWith('PUT')).length).toBe(putsBefore);
  });

  it('lệnh chép: chưa bật S3 thì không làm gì; lỗi ghi được ghi lại, chạy --tiep đi tiếp; tiến độ đọc được cho màn hình quản trị', async () => {
    const lines: string[] = [];
    delete process.env.FILE_STORE;
    expect(await runCopyCommand([], (l) => lines.push(l))).toBe(2);
    expect(lines.join(' ')).toMatch(/Chua bat kho S3/);
    useS3(endpoint);
    for (const k of ['ee/1', 'ee/2', 'ff/3']) {
      await mkdir(join(dir, k.split('/')[0]!), { recursive: true });
      await writeFile(join(dir, k), k);
    }
    s3.failPuts((k) => k === 'ee/2');
    expect(await runCopyCommand(['--lo', '1', '--toi-da', '2'], (l) => lines.push(l))).toBe(1);
    const p1 = await readCopyProgress();
    expect(p1).toMatchObject({ daXet: 2, daChep: 1, loi: 1, xong: false });
    expect(p1!.cacLoi[0]).toMatchObject({ key: 'ee/2' });
    expect(p1!.cacLoi[0]!.loi).toMatch(/507/);
    expect(JSON.stringify(p1)).not.toContain(FAKE_S3_SECRET);
    s3.failPuts(null);
    expect(await runCopyCommand(['--tiep'], (l) => lines.push(l))).toBe(0);
    expect(await readCopyProgress()).toMatchObject({ daXet: 1, daChep: 1, xong: true });
    expect(s3.objects.has('ff/3')).toBe(true);
    expect(s3.objects.has('ee/2')).toBe(false);
    // Chạy lại từ đầu (không --tiep): tệp lỗi lần trước được chép, tệp đã có bỏ qua.
    expect(await runCopyCommand([], (l) => lines.push(l))).toBe(0);
    expect(await readCopyProgress()).toMatchObject({ daXet: 3, daChep: 1, daCoSan: 2, loi: 0, xong: true });
    expect(s3.objects.has('ee/2')).toBe(true);
    expect(lines.join('\n')).not.toContain(FAKE_S3_SECRET);
  });
});

describe.skipIf(!hasDatabase)('SX-12b: kho hồ sơ qua API khi bật kho S3; Quản trị → Lưu tệp thấy tiến độ chép', () => {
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

  it('tải tài liệu lên kho hồ sơ ghi vào S3; mất bản ở thư mục vẫn tải về đúng mã băm; trạng thái có tiến độ chép', async () => {
    useS3(endpoint);
    const admin = await createUser(t.prisma, [{ role: 'QUAN_TRI', projectId: null }]);
    await api(t.app, admin).post('/kho-ho-so/cong-ty/bo-sung-tu-mau').expect(201);
    const tree = (await api(t.app, admin).get('/kho-ho-so/thu-muc?phamVi=CONG_TY').expect(200)).body as { id: string; maMau: string | null }[];
    const folder = tree.find((f) => f.maMau === '02') ?? tree[0]!;
    const bytes = Buffer.from(`%PDF-1.4\nquy-che-gia-lap-${randomUUID()}`);
    const up = await api(t.app, admin).upload('/kho-ho-so/tai-lieu', bytes, 'quy-che-gia-lap.pdf', { thuMucId: folder.id, ten: 'Quy chế giả lập' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const doc = up.body as { id: string; phienBan: { id: string }[] };
    const versionId = doc.phienBan[0]!.id;
    const row = await t.prisma.attachment.findFirstOrThrow({ where: { entityType: 'ProjectDocumentVersion', entityId: versionId } });
    expect(s3.objects.get(row.storageKey)?.equals(bytes)).toBe(true);

    await rm(join(uploadDir(), row.storageKey), { force: true });
    const down = await api(t.app, admin).get(`/kho-ho-so/tai-lieu/${doc.id}/phien-ban/${versionId}/tep`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    });
    expect(down.status).toBe(200);
    expect((down.body as Buffer).equals(bytes)).toBe(true);

    await writeFile(join(uploadDir(), PROGRESS_FILE), JSON.stringify({ scanned: 7, copied: 5, skipped: 2, failed: 0, errors: [], done: true, capNhatLuc: '2026-12-11T01:00:00.000Z' }));
    const status = await api(t.app, admin).get('/quan-tri/luu-tep').expect(200);
    expect(status.body.chepLenS3).toMatchObject({ daXet: 7, daChep: 5, daCoSan: 2, loi: 0, xong: true });
    expect(JSON.stringify(status.body)).not.toContain(FAKE_S3_SECRET);
    await rm(join(uploadDir(), PROGRESS_FILE), { force: true });
  });
});
