// M29-3 (docs/62 mục 4.2; kiểm loại tệp như docs/61 mục 4.2): chữ ký đầu tệp, chặn tệp chạy được,
// ảnh thu nhỏ JPEG/PNG, gợi ý đưa tệp quá cỡ vào kho hồ sơ. Không gửi tọa độ cho dịch vụ bản đồ ngoài.
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { ensureThumbnail, thumbnailStoragePath } from '../overview/field-photo-thumbnail.js';

export const CHAT_FILE_TYPE = 'ChatMessage';

/** Câu gợi ý khi tệp vượt kích thước tin. Không tự tạo tài liệu kho và không tự cấp quyền xem. */
export const WAREHOUSE_HINT = 'Tệp lớn hơn mức cho phép trong tin nhắn. Đưa vào kho hồ sơ và gửi liên kết. Liên kết chỉ mở được với người có quyền xem tài liệu kho — phần mềm không tự cấp quyền.';

export const FILE_TYPE_REJECTED = 'Loại tệp không được phép.';

/** Trần của cấu hình kichThuocTepToiDaMb. Multer nhận tới mức này rồi đối chiếu cấu hình đang lưu. */
export const CHAT_UPLOAD_CEILING_BYTES = 500 * 1024 * 1024;

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'com', 'bat', 'cmd', 'msi', 'msp', 'js', 'jse', 'mjs', 'cjs', 'vbs', 'vbe', 'ps1', 'psm1',
  'sh', 'bash', 'dll', 'scr', 'jar', 'app', 'deb', 'rpm', 'dmg', 'apk', 'hta', 'html', 'htm', 'svg',
  'xhtml', 'cpl', 'msc', 'reg', 'lnk', 'wsf', 'wsh', 'py', 'rb', 'pl', 'php', 'asp', 'aspx', 'cgi',
]);

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic', 'heif']);

const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic', 'heif',
  'dwg', 'dxf', 'zip', 'rar', '7z', 'txt', 'csv',
]);

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  dwg: 'application/acad',
  dxf: 'image/vnd.dxf',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  txt: 'text/plain',
  csv: 'text/csv',
};

export interface AcceptedChatFile {
  ok: true;
  fileName: string;
  extension: string;
  mimeType: string;
  kind: 'ANH' | 'TEP';
  thumbnail: boolean;
}

export interface RejectedChatFile {
  ok: false;
  message: string;
}

/** Liên kết mở ứng dụng bản đồ của máy. Không có máy chủ, không gửi tọa độ ra ngoài. */
export function deviceMapLink(latitude: string, longitude: string): string {
  return `geo:${latitude},${longitude}`;
}

export function fileTooLarge(size: number, maxMb: number): boolean {
  return size > maxMb * 1024 * 1024;
}

export function hasChatThumbnail(mimeType: string): boolean {
  return mimeType === 'image/jpeg' || mimeType === 'image/png';
}

/** Tên tệp từ trình duyệt (multer đọc tên theo latin1) — bỏ đường dẫn. */
export function chatFileName(original: string): string {
  const decoded = Buffer.from(original, 'latin1').toString('utf8');
  const base = decoded.split(/[/\\]/).pop()?.replace(/\0/g, '').trim() || 'tep';
  return base.slice(0, 200);
}

export function inspectChatFile(fileName: string, bytes: Buffer): AcceptedChatFile | RejectedChatFile {
  if (!bytes.length) return { ok: false, message: FILE_TYPE_REJECTED };
  const extension = extensionOf(fileName);
  if (!extension || BLOCKED_EXTENSIONS.has(extension) || isExecutable(bytes) || !ALLOWED_EXTENSIONS.has(extension)) {
    return { ok: false, message: FILE_TYPE_REJECTED };
  }
  if (!signatureMatches(extension, bytes)) return { ok: false, message: FILE_TYPE_REJECTED };
  const mimeType = MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
  const image = IMAGE_EXTENSIONS.has(extension);
  return {
    ok: true,
    fileName,
    extension,
    mimeType,
    kind: image ? 'ANH' : 'TEP',
    thumbnail: mimeType === 'image/jpeg' || mimeType === 'image/png',
  };
}

export async function storeChatBytes(bytes: Buffer): Promise<{ sha256: string; storageKey: string }> {
  const hash = sha256(bytes);
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
  await writeFile(join(uploadDir(), storageKey), bytes);
  return { sha256: hash, storageKey };
}

export async function prepareChatThumbnail(storageKey: string, bytes: Buffer, mimeType: string): Promise<Buffer> {
  return ensureThumbnail(storageKey, bytes, mimeType);
}

const SAFE_KEY = /^[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Xóa byte khi không còn bản ghi nào trỏ cùng khóa lưu. */
export async function removeStoredFile(storageKey: string): Promise<void> {
  if (!SAFE_KEY.test(storageKey)) return;
  await rm(join(uploadDir(), storageKey), { force: true });
  try {
    await rm(thumbnailStoragePath(storageKey), { force: true });
  } catch {
    // Khóa không tạo được ảnh thu nhỏ thì bỏ qua.
  }
}

function extensionOf(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) return '';
  return base.slice(dot + 1).toLowerCase();
}

function startsWith(bytes: Buffer, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((byte, index) => bytes[index] === byte);
}

function isExecutable(bytes: Buffer): boolean {
  if (startsWith(bytes, [0x4d, 0x5a])) return true;
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return true;
  if (startsWith(bytes, [0x23, 0x21])) return true;
  if (startsWith(bytes, [0xca, 0xfe, 0xba, 0xbe])) return true;
  if (bytes.length >= 4) {
    const mark = bytes.readUInt32BE(0);
    if (mark === 0xfeedface || mark === 0xfeedfacf || mark === 0xcafebabe) return true;
  }
  return false;
}

function isZip(bytes: Buffer): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
}

function isOle(bytes: Buffer): boolean {
  return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
}

function isHeic(bytes: Buffer): boolean {
  if (bytes.length < 12 || bytes.subarray(4, 8).toString('latin1') !== 'ftyp') return false;
  const brand = bytes.subarray(8, 12).toString('latin1');
  return ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand);
}

function isTiff(bytes: Buffer): boolean {
  return startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]);
}

function isDwg(bytes: Buffer): boolean {
  return bytes.length >= 4 && bytes.subarray(0, 4).toString('latin1').startsWith('AC10');
}

function isDxf(bytes: Buffer): boolean {
  const head = bytes.subarray(0, Math.min(bytes.length, 220)).toString('latin1').replace(/^\uFEFF/, '');
  if (head.startsWith('AutoCAD Binary DXF')) return true;
  return /^\s*0\s*\r?\n\s*SECTION/i.test(head);
}

function isText(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  if (sample.includes(0)) return false;
  let odd = 0;
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32)) odd += 1;
  }
  return odd / sample.length < 0.05;
}

function signatureMatches(extension: string, bytes: Buffer): boolean {
  switch (extension) {
    case 'pdf':
      return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
    case 'jpg':
    case 'jpeg':
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case 'png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'tif':
    case 'tiff':
      return isTiff(bytes);
    case 'heic':
    case 'heif':
      return isHeic(bytes);
    case 'doc':
    case 'xls':
    case 'ppt':
      return isOle(bytes);
    case 'docx':
    case 'xlsx':
    case 'pptx':
    case 'zip':
      return isZip(bytes);
    case 'rar':
      return bytes.subarray(0, 6).toString('latin1') === 'Rar!\x1a\x07';
    case '7z':
      return startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    case 'dwg':
      return isDwg(bytes);
    case 'dxf':
      return isDxf(bytes);
    case 'txt':
    case 'csv':
      return isText(bytes);
    default:
      return false;
  }
}
