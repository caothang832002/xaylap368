/**
 * GD-21: ảnh hiện trường giả lập trông như ảnh chụp thật (ảnh do Ây ai tạo, có nhãn "ẢNH GIẢ LẬP – AI" ở góc), thay cho hình vẽ
 * đơn giản `fakeSitePhotoPng` và ảnh 1×1 điểm (ô xanh đặc) ở các lần nạp trước.
 *
 * Ảnh nằm ở data/gia-lap/anh-cong-truong/<loai>-<n>.jpg (xem README ở thư mục đó). Chọn ảnh theo mã băm của khóa, nên cùng khóa luôn ra
 * cùng ảnh: chạy lại không sinh ảnh khác, cổng nhận camera nhận ra ảnh đã có (cùng mã băm). Không có thư mục ảnh (ví dụ bản cài
 * thiếu dữ liệu) thì quay về ảnh PNG vẽ sẵn.
 *
 * `replaceOldFakePhotos` đổi ảnh giả lập ĐÃ NẠP trên máy chạy thử (tên tệp seed cũ, ảnh camera giả lập PNG nhỏ) sang ảnh mới. Chỉ đụng
 * bản ghi tệp do lệnh nạp giả lập tạo, không đụng ảnh người dùng tải lên.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PrismaClient } from '../generated/prisma/client.js';
import { deleteStoredFile, storeFile } from '../attachments/file-store.js';
import { thumbnailStoragePath } from '../overview/field-photo-thumbnail.js';
import { fakeSitePhotoPng } from './fake-image-draw.js';

export const FAKE_PHOTO_KINDS = ['toan-canh', 'cong', 'bai', 'may', 'ton-tai', 'sau-sua', 'an-toan', 'ban-giao'] as const;
export type FakePhotoKind = (typeof FAKE_PHOTO_KINDS)[number];

const here = dirname(fileURLToPath(import.meta.url));

/** Thư mục ảnh. SEED_ANH_CONG_TRUONG_DIR để trỏ nơi khác (kiểm thử). */
export function fakePhotoDir(): string {
  return process.env.SEED_ANH_CONG_TRUONG_DIR ?? resolve(here, '../../../../data/gia-lap/anh-cong-truong');
}

const cache = new Map<string, string[]>();
function filesOf(kind: FakePhotoKind): string[] {
  const dir = fakePhotoDir();
  const ck = `${dir}|${kind}`;
  if (!cache.has(ck)) {
    const re = new RegExp(`^${kind}-\\d+\\.jpg$`);
    const list = existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort() : [];
    cache.set(ck, list.map((f) => join(dir, f)));
  }
  return cache.get(ck)!;
}

function hashOf(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0);
}

export interface FakePhotoFile {
  name: string;
  type: 'image/jpeg' | 'image/png';
  content: Buffer;
}

/** Ảnh giả lập theo loại; cùng `key` luôn ra cùng ảnh. Thiếu thư mục ảnh thì trả ảnh PNG vẽ sẵn ghi `caption`. */
export function fakeSitePhoto(kind: FakePhotoKind, key: string, caption: string, baseName = 'anh-gia-lap'): FakePhotoFile {
  const files = filesOf(kind);
  if (!files.length) return { name: `${baseName}.png`, type: 'image/png', content: fakeSitePhotoPng(caption) };
  return { name: `${baseName}.jpg`, type: 'image/jpeg', content: readFileSync(files[hashOf(key) % files.length]!) };
}

/** Loại ảnh theo khóa sự kiện camera tuần M24 (…-anh-07-cong, …-anh-16-bai, …). */
export function cameraPhotoKind(eventKey: string): FakePhotoKind {
  if (/-may$/.test(eventKey)) return 'may';
  if (/-bai$/.test(eventKey)) return 'bai';
  if (/-cong$/.test(eventKey)) return 'cong';
  return 'toan-canh';
}

/** Tên tệp seed các lần nạp trước (SVG trước GD-20b, PNG vẽ từ GD-20b). */
export const OLD_FAKE_PHOTO_NAMES = ['anh-gia-lap.svg', 'anh-gia-lap.png', 'anh-ban-giao-gia-lap.svg', 'anh-ban-giao-gia-lap.png'];
/** Ảnh camera giả lập cũ: 1×1 điểm (vài chục byte) hoặc PNG vẽ 320×180 (dưới 40 KB). Ảnh mới là JPEG nên không lọt vào lại. */
const OLD_CAMERA_PNG_MAX_BYTES = 40_000;

function kindOfEntity(entityType: string): FakePhotoKind {
  if (entityType === 'SiteIssue') return 'ton-tai';
  if (entityType === 'SiteIssueFix') return 'sau-sua';
  if (entityType === 'WipHandover') return 'ban-giao';
  return 'toan-canh';
}

export interface ReplaceResult {
  /** Số tệp (khóa lưu) đã thay. */
  tep: number;
  /** Số bản ghi đính kèm đã trỏ sang ảnh mới (một tệp có thể dùng chung cho nhiều bản ghi, ví dụ ảnh camera đã gắn vào nhật ký). */
  banGhi: number;
}

type Db = Pick<PrismaClient, 'attachment' | 'cameraEvent'>;

/**
 * Đổi ảnh giả lập đã nạp sang ảnh mới. Chạy lại không làm gì thêm (ảnh mới là JPEG, tên .jpg). Ghi tệp mới trước, đổi bản ghi, rồi
 * mới xóa tệp cũ cùng ảnh thu nhỏ và bản in dấu cũ (bản in dấu tạo lại khi xem nếu cấu hình bật).
 */
export async function replaceOldFakePhotos(prisma: Db, opts: { log?: (m: string) => void; projectIds?: string[] } = {}): Promise<ReplaceResult> {
  const log = opts.log ?? (() => undefined);
  // projectIds: chỉ dùng cho kiểm thử (CSDL dùng chung, không đụng bản ghi của bài khác).
  const scope = opts.projectIds ? { projectId: { in: opts.projectIds } } : {};
  if (!FAKE_PHOTO_KINDS.some((k) => filesOf(k).length)) {
    log('Không thấy thư mục ảnh công trường giả lập; bỏ qua bước thay ảnh cũ.');
    return { tep: 0, banGhi: 0 };
  }
  const select = { id: true, entityType: true, entityId: true, fileName: true, storageKey: true } as const;
  const seeded = await prisma.attachment.findMany({ where: { ...scope, fileName: { in: OLD_FAKE_PHOTO_NAMES } }, select });
  const cameraRows = await prisma.attachment.findMany({
    where: { ...scope, entityType: 'CameraEvent', captureSource: 'CAMERA', mimeType: 'image/png', size: { lt: OLD_CAMERA_PNG_MAX_BYTES } },
    select,
  });
  const events = cameraRows.length
    ? await prisma.cameraEvent.findMany({ where: { id: { in: cameraRows.map((r) => r.entityId) }, source: 'GIA_LAP' }, select: { id: true, eventKey: true } })
    : [];
  const eventKeyOf = new Map(events.map((e) => [e.id, e.eventKey]));

  // Một khóa lưu → một ảnh mới (chọn theo bản ghi đầu). Ảnh camera chọn theo khóa sự kiện, như lệnh nạp camera, để gửi lại vẫn khớp.
  const plan = new Map<string, FakePhotoFile>();
  for (const row of seeded) {
    if (!plan.has(row.storageKey)) plan.set(row.storageKey, fakeSitePhoto(kindOfEntity(row.entityType), row.id, ''));
  }
  for (const row of cameraRows) {
    const key = eventKeyOf.get(row.entityId);
    if (key && !plan.has(row.storageKey)) plan.set(row.storageKey, fakeSitePhoto(cameraPhotoKind(key), key, ''));
  }

  let banGhi = 0;
  for (const [oldKey, photo] of plan) {
    if (photo.type !== 'image/jpeg') continue;
    const sha256 = createHash('sha256').update(photo.content).digest('hex');
    const newKey = `${sha256.slice(0, 2)}/${randomUUID()}`;
    await storeFile(newKey, photo.content, photo.type);
    // Mọi bản ghi dùng chung tệp cũ (ảnh camera đã chép sang nhật ký dùng chung khóa lưu) cùng trỏ sang tệp mới.
    const rows = await prisma.attachment.findMany({ where: { storageKey: oldKey }, select: { id: true, fileName: true, stampedStorageKey: true } });
    for (const row of rows) {
      await prisma.attachment.update({
        where: { id: row.id },
        data: {
          fileName: row.fileName.replace(/\.(png|svg)$/i, '.jpg'),
          mimeType: photo.type,
          size: photo.content.length,
          sha256,
          storageKey: newKey,
          stampedStorageKey: null,
          stampText: null,
        },
      });
      if (row.stampedStorageKey) await deleteStoredFile(row.stampedStorageKey);
      banGhi++;
    }
    await deleteStoredFile(oldKey);
    await rm(thumbnailStoragePath(oldKey), { force: true }).catch(() => undefined);
  }
  return { tep: plan.size, banGhi };
}
