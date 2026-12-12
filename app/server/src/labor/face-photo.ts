// CC-QR-1 (docs/76 mục 2; PL-86 — CHUA-DOI-CHIEU: Luật 91/2025/QH15, NĐ 356/2025 chưa có bản gốc trong docs/van-ban-goc/).
// Ảnh khuôn mặt khi chấm công: chỉ là ảnh bằng chứng. KHÔNG trích đặc trưng, KHÔNG so khớp, KHÔNG gửi cho mô hình AI nào.
// Chỉ chụp người đã đồng ý; mặc định tắt; không bật được khi 368 chưa nhập số ngày lưu (không tự đặt thời hạn).
import { createHash } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import { deleteStoredFile } from '../attachments/file-store.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LaborConfig } from './labor-calc.js';

export const FACE_PHOTO_MAX_BYTES = 3 * 1024 * 1024;
/** Ảnh chỉ nhận trong khoảng này sau khi máy chủ ghi lượt chấm, để không ai thay ảnh về sau. */
export const FACE_PHOTO_WINDOW_MS = 30 * 60_000;
export const FACE_PHOTO_LOG_CATEGORY = 'ANH_CHAM_CONG';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Câu thông báo mặc định của phần mềm khi 368 chưa tự soạn. Nêu sự thật về cách phần mềm xử lý, không thay ý kiến pháp chế. */
export function defaultFaceNotice(days: number | null): string {
  const keep = days === null ? 'số ngày do công ty quy định' : `${days} ngày`;
  return [
    'Khi bạn bấm Chấm vào hoặc Chấm ra, phần mềm chụp một ảnh khuôn mặt bằng camera điện thoại của bạn và lưu kèm lượt chấm đó.',
    'Mục đích: làm bằng chứng đúng người chấm công tại công trường. Máy không nhận diện, không so khớp khuôn mặt, không gửi ảnh cho dịch vụ trí tuệ nhân tạo nào.',
    'Người được xem ảnh: chính bạn và chỉ huy có quyền duyệt chấm công của dự án. Mỗi lần mở ảnh đều được ghi lại.',
    `Ảnh tự xóa sau ${keep} kể từ lúc chụp.`,
    'Bạn không đồng ý thì vẫn chấm công bình thường, chỉ không có ảnh. Bạn rút đồng ý lúc nào cũng được ngay trên trang chấm công; muốn xóa ngay ảnh đã có thì gửi yêu cầu xóa dữ liệu cá nhân.',
  ].join(' ');
}

export interface FaceNotice {
  bat: boolean;
  soNgayLuu: number | null;
  noiDung: string;
  phienBan: string;
}

/** Nội dung thông báo đang dùng và mã phiên bản (băm nội dung). Đổi nội dung hoặc số ngày lưu thì phiên bản đổi → phải đồng ý lại. */
export function faceNotice(config: LaborConfig): FaceNotice {
  const face = config.anhKhuonMat;
  const noiDung = face.noiDungThongBao?.trim() || defaultFaceNotice(face.soNgayLuu);
  const phienBan = createHash('sha256').update(`${face.soNgayLuu ?? ''}\n${noiDung}`).digest('hex').slice(0, 16);
  return { bat: face.bat && face.soNgayLuu !== null, soNgayLuu: face.soNgayLuu, noiDung, phienBan };
}

type ConsentDb = Pick<PrismaService, 'facePhotoConsent'>;

/** Lần đồng ý còn hiệu lực với ĐÚNG phiên bản thông báo hiện tại; không có thì null. */
export async function activeConsent(db: ConsentDb, userId: string, notice: FaceNotice) {
  const latest = await db.facePhotoConsent.findFirst({ where: { userId }, orderBy: { consentedAt: 'desc' } });
  if (!latest || latest.withdrawnAt || latest.noticeVersion !== notice.phienBan) return null;
  return latest;
}

/** Hạn xóa ảnh: lúc nhận ảnh + số ngày lưu đang cấu hình. */
export function photoDeleteAfter(receivedAt: Date, days: number): Date {
  return new Date(receivedAt.getTime() + days * DAY_MS);
}

/** Xóa tệp ảnh quá hạn lưu. Lượt chấm còn lại, ghi lúc xóa ảnh. Trả số ảnh đã xóa. */
export async function purgeExpiredFacePhotos(prisma: PrismaService, now: Date): Promise<{ soAnhDaXoa: number }> {
  const due = await prisma.siteCheckIn.findMany({
    where: { photoStorageKey: { not: null }, photoDeleteAfter: { lte: now } },
    select: { id: true, photoStorageKey: true },
    take: 5000,
  });
  for (const row of due) {
    if (row.photoStorageKey) await deleteStoredFile(row.photoStorageKey);
    await prisma.siteCheckIn.update({ where: { id: row.id }, data: { photoStorageKey: null, photoSha256: null, photoDeletedAt: now } });
  }
  if (due.length) {
    await writeAudit(prisma, { entityType: 'SiteCheckIn', entityId: 'ANH_KHUON_MAT', action: 'XOA_ANH_QUA_HAN', projectId: null, userId: null, after: { luc: now.toISOString(), soAnh: due.length } });
  }
  return { soAnhDaXoa: due.length };
}

/** Xóa mọi ảnh khuôn mặt chấm công của một người (xử lý yêu cầu xóa dữ liệu cá nhân M8-3). */
export async function eraseFacePhotosOf(prisma: PrismaService, userId: string, now: Date): Promise<number> {
  const rows = await prisma.siteCheckIn.findMany({ where: { userId, photoStorageKey: { not: null } }, select: { id: true, photoStorageKey: true } });
  for (const row of rows) {
    if (row.photoStorageKey) await deleteStoredFile(row.photoStorageKey);
    await prisma.siteCheckIn.update({ where: { id: row.id }, data: { photoStorageKey: null, photoSha256: null, photoDeletedAt: now } });
  }
  return rows.length;
}

/** Chạy mỗi ngày một lần (lần đầu sau khi máy chủ lên 15 phút). Tắt khi chạy bài kiểm thử — bài gọi purgeExpiredFacePhotos trực tiếp. */
@Injectable()
export class FacePhotoRetentionJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FacePhotoRetentionJobsService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    const run = () => {
      void purgeExpiredFacePhotos(this.prisma, new Date())
        .then((result) => {
          if (result.soAnhDaXoa) this.logger.log(`Đã xóa ${result.soAnhDaXoa} ảnh khuôn mặt chấm công quá thời hạn lưu.`);
        })
        .catch((error: unknown) => {
          this.logger.error(`Xóa ảnh chấm công quá hạn lỗi: ${(error instanceof Error ? error.message : 'lỗi không rõ').slice(0, 200)}`);
        });
    };
    const first = setTimeout(run, 15 * 60 * 1000);
    const daily = setInterval(run, DAY_MS);
    first.unref();
    daily.unref();
    this.timers = [first, daily];
  }

  onModuleDestroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }
}
