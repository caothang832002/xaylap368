// M27-1, M28-1: lưu tệp vào UPLOAD_DIR (một bản mỗi lần tải). Từ M28-2c, tài liệu hồ sơ dự án và kho hồ sơ dùng checkStoreFile + storeOnce
// (doc-store/lifecycle.ts); hàm này còn dùng cho bản ghi âm cuộc gọi (M29-11).
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { MAX_BYTES, sha256 } from '../attachments/attachments.controller.js';
import { fileStore } from '../attachments/file-store.js';

export interface UploadedBlob {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

export interface StoredFile {
  hash: string;
  storageKey: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export async function storeUpload(file: UploadedBlob | undefined): Promise<StoredFile> {
  if (!file?.buffer?.length) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
  if (file.size > MAX_BYTES) throw new BadRequestException('Tệp vượt quá 50 MB.');
  const hash = sha256(file.buffer);
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await fileStore().put(storageKey, file.buffer, file.mimetype || 'application/octet-stream'); // SX-12
  return {
    hash,
    storageKey,
    fileName: Buffer.from(file.originalname, 'latin1').toString('utf8'),
    mimeType: file.mimetype || 'application/octet-stream',
    size: file.size,
  };
}
