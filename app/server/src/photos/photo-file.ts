// docs/71 và docs/73: lưu tệp ảnh 360 và dạng trả về dùng chung cho ảnh đặt tay và điểm chụp cố định.
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { imageSize, ratioNote } from './equirect.js';

export interface PhotoRow {
  id: string;
  projectId: string;
  drawingId: string;
  revisionId: string;
  xBp: number;
  yBp: number;
  spotKey: string;
  capturedOn: Date;
  fileName: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  ratioNote: string | null;
  note: string | null;
  createdAt: Date;
  capturePointId: string | null;
}

export function photoView(row: PhotoRow) {
  return {
    id: row.id,
    duAnId: row.projectId,
    banVeId: row.drawingId,
    phienBanId: row.revisionId,
    xPhanVan: row.xBp,
    yPhanVan: row.yBp,
    diem: row.spotKey,
    diemChupId: row.capturePointId,
    ngay: row.capturedOn,
    tep: row.fileName,
    kichThuoc: row.byteSize,
    rong: row.width,
    cao: row.height,
    canhBaoTyLe: row.ratioNote,
    ghiChu: row.note,
    luc: row.createdAt,
  };
}

export async function storePhotoFile(buffer: Buffer, originalName: string) {
  const size = imageSize(buffer);
  const hash = sha256(buffer);
  const storageKey = `${hash.slice(0, 2)}/${randomUUID()}`;
  await mkdir(join(uploadDir(), hash.slice(0, 2)), { recursive: true });
  await writeFile(join(uploadDir(), storageKey), buffer);
  return {
    storageKey,
    sha256: hash,
    byteSize: buffer.length,
    width: size?.width ?? null,
    height: size?.height ?? null,
    ratioNote: ratioNote(size?.width ?? null, size?.height ?? null),
    fileName: (originalName || 'anh-360.jpg').slice(0, 200),
  };
}
