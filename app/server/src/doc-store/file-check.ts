// M28-2 (docs/61 mục 3.10, 4.2): kiểm tệp tải vào kho hồ sơ — đuôi theo cấu hình khoHoSo.duoiTep, kích thước theo
// khoHoSo.kichThuocToiDaMb, và NỘI DUNG theo chữ ký đầu tệp (không tin đuôi). Tệp chạy được luôn bị từ chối dù cấu hình có ghi.
import { BadRequestException } from '@nestjs/common';
import JSZip from 'jszip';

export const FILE_TYPE_REFUSED = 'Loại tệp không được phép.';

/** Đuôi tệp chạy được — luôn từ chối (docs/61 mục 4.2). */
export const EXECUTABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  'exe', 'bat', 'cmd', 'com', 'msi', 'msp', 'scr', 'pif', 'cpl', 'dll', 'sys', 'js', 'jse', 'mjs', 'vbs', 'vbe', 'wsf', 'wsh', 'hta',
  'ps1', 'psm1', 'sh', 'bash', 'jar', 'apk', 'app', 'dmg', 'deb', 'rpm', 'lnk', 'reg', 'py', 'pl', 'rb', 'php', 'elf', 'bin', 'run',
]);

export type ContentKind = 'PDF' | 'ZIP' | 'OLE' | 'JPEG' | 'PNG' | 'TIFF' | 'HEIC' | 'RAR' | '7Z' | 'DWG' | 'THUC_THI' | 'CHU' | 'KHAC';

const starts = (buf: Buffer, bytes: readonly number[], offset = 0) => buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

/** Nhận loại nội dung theo chữ ký đầu tệp. */
export function detectContent(buf: Buffer): ContentKind {
  if (starts(buf, [0x4d, 0x5a])) return 'THUC_THI'; // MZ — exe, dll Windows
  if (starts(buf, [0x7f, 0x45, 0x4c, 0x46])) return 'THUC_THI'; // ELF
  if (starts(buf, [0xcf, 0xfa, 0xed, 0xfe]) || starts(buf, [0xce, 0xfa, 0xed, 0xfe]) || starts(buf, [0xfe, 0xed, 0xfa, 0xce]) || starts(buf, [0xfe, 0xed, 0xfa, 0xcf])) return 'THUC_THI'; // Mach-O
  if (starts(buf, [0x23, 0x21])) return 'THUC_THI'; // "#!" tập lệnh
  if (starts(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'PDF'; // %PDF-
  if (starts(buf, [0x50, 0x4b, 0x03, 0x04]) || starts(buf, [0x50, 0x4b, 0x05, 0x06])) return 'ZIP'; // docx, xlsx, pptx, zip
  if (starts(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'OLE'; // doc, xls, ppt
  if (starts(buf, [0xff, 0xd8, 0xff])) return 'JPEG';
  if (starts(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'PNG';
  if (starts(buf, [0x49, 0x49, 0x2a, 0x00]) || starts(buf, [0x4d, 0x4d, 0x00, 0x2a])) return 'TIFF';
  if (starts(buf, [0x66, 0x74, 0x79, 0x70], 4)) return 'HEIC'; // ....ftyp (heic, heif)
  if (starts(buf, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return 'RAR';
  if (starts(buf, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return '7Z';
  if (starts(buf, [0x41, 0x43, 0x31, 0x30])) return 'DWG'; // AC10xx
  const head = buf.subarray(0, 8192);
  if (head.length > 0 && !head.includes(0)) return 'CHU';
  return 'KHAC';
}

/** Đuôi → loại nội dung chấp nhận. Đuôi do 368 tự thêm vào cấu hình mà không có ở đây: chấp nhận mọi nội dung trừ tệp chạy được. */
const EXPECTED: Readonly<Record<string, readonly ContentKind[]>> = {
  pdf: ['PDF'],
  doc: ['OLE'], xls: ['OLE'], ppt: ['OLE'],
  docx: ['ZIP'], xlsx: ['ZIP'], pptx: ['ZIP'], zip: ['ZIP'],
  jpg: ['JPEG'], jpeg: ['JPEG'], png: ['PNG'], tif: ['TIFF'], tiff: ['TIFF'], heic: ['HEIC'], heif: ['HEIC'],
  rar: ['RAR'], '7z': ['7Z'], dwg: ['DWG'],
  dxf: ['CHU'], txt: ['CHU'], csv: ['CHU'],
};

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).trim().toLowerCase();
}

/** Từ chối khi đuôi không có trong cấu hình, đuôi tệp chạy được, nội dung là tệp chạy được hoặc không khớp đuôi, hoặc quá kích thước. */
export function assertAllowedFile(fileName: string, buf: Buffer, config: { duoiTep: readonly string[]; kichThuocToiDaMb: number }): ContentKind {
  if (buf.length > config.kichThuocToiDaMb * 1024 * 1024) throw new BadRequestException(`Tệp vượt quá ${config.kichThuocToiDaMb} MB.`);
  const ext = extensionOf(fileName);
  if (!ext || EXECUTABLE_EXTENSIONS.has(ext) || !config.duoiTep.includes(ext)) throw new BadRequestException(FILE_TYPE_REFUSED);
  const kind = detectContent(buf);
  if (kind === 'THUC_THI') throw new BadRequestException(FILE_TYPE_REFUSED);
  const expected = EXPECTED[ext];
  if (expected && !expected.includes(kind)) throw new BadRequestException(FILE_TYPE_REFUSED);
  return kind;
}

export interface ArchiveIndex {
  status: 'DA_DOC' | 'KHONG_DOC_DUOC';
  entries: { path: string; size: number }[];
}

const MAX_ENTRIES = 5000;

/**
 * Mục lục tệp nén (docs/61 mục 3.3, 4.2): chỉ ZIP đọc được bằng jszip; RAR, 7z chỉ lưu. Gói hỏng hoặc có mật khẩu → KHONG_DOC_DUOC,
 * tệp vẫn lưu. Không giải nén nội dung ra kho. docx, xlsx, pptx (cũng là ZIP) không lập mục lục.
 */
export async function readArchiveIndex(fileName: string, kind: ContentKind, buf: Buffer): Promise<ArchiveIndex | null> {
  const ext = extensionOf(fileName);
  if (ext === 'rar' || ext === '7z') return { status: 'KHONG_DOC_DUOC', entries: [] };
  if (ext !== 'zip' || kind !== 'ZIP') return null;
  try {
    const zip = await JSZip.loadAsync(buf);
    const entries: { path: string; size: number }[] = [];
    zip.forEach((path, entry) => {
      // jszip giữ kích thước gốc ở trường nội bộ _data (không có API công khai); thiếu thì ghi 0.
      const data = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
      if (!entry.dir && entries.length < MAX_ENTRIES) entries.push({ path, size: Math.max(0, Math.min(Number(data?.uncompressedSize ?? 0), 2_147_483_647)) });
    });
    // jszip thường đã báo lỗi với gói có mật khẩu; kiểm thêm cờ mã hóa trong bảng thư mục trung tâm cho chắc.
    if (zipIsEncrypted(buf)) return { status: 'KHONG_DOC_DUOC', entries: [] };
    return { status: 'DA_DOC', entries };
  } catch {
    return { status: 'KHONG_DOC_DUOC', entries: [] };
  }
}

/** Đọc thẳng bảng thư mục trung tâm của ZIP: có mục nào bật cờ mã hóa (bit 0) không. */
export function zipIsEncrypted(buf: Buffer): boolean {
  for (let i = 0; i + 46 <= buf.length; i++) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x01 && buf[i + 3] === 0x02) {
      const flags = buf.readUInt16LE(i + 8);
      if (flags & 0x1) return true;
      const nameLen = buf.readUInt16LE(i + 28);
      const extraLen = buf.readUInt16LE(i + 30);
      const commentLen = buf.readUInt16LE(i + 32);
      i += 45 + nameLen + extraLen + commentLen;
    }
  }
  return false;
}
