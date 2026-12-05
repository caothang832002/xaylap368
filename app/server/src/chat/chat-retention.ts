// M29-11 (docs/62 mục 4.9; kiểm thử 7 số 15; PL-76, PL-16 — CHUA-DOI-CHIEU): thời hạn lưu tin nhắn.
// - Cấu hình lienLac.thoiHanLuu theo loại cuộc trò chuyện (số ngày). Để trống = giữ, không xóa gì (mặc định).
// - Tiến trình hằng ngày xóa tin quá hạn TRỪ tin đã gắn căn cứ (evidenceLocked hoặc có ChatEvidenceLink): bản chụp ở đối tượng đích
//   là bản ghi riêng, không bị đụng tới. Tệp của tin bị xóa cũng xóa (byte chỉ xóa khi không còn bản ghi nào trỏ tới).
// - Ghi số lượng đã xóa vào vết thao tác (AuditLog, entityType ChatRetention). Không ghi nội dung tin.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { writeAudit } from '../common/audit.js';
import type { ChatConversationKind } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lienLacConfig, type RetentionByKind } from './chat-config.js';
import { removeStoredFile } from './chat-files.js';

const KIND_KEY: Record<ChatConversationKind, keyof RetentionByKind> = {
  MOT_MOT: 'motMot',
  NHOM: 'nhom',
  DU_AN: 'duAn',
  DON_VI: 'donVi',
  DOI_TUONG: 'doiTuong',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 500;

export interface RetentionResult {
  soTinDaXoa: number;
  theoLoai: Partial<Record<ChatConversationKind, number>>;
  soTinGiuLaiCanCu: number;
}

/** Mốc: tin tạo TRƯỚC mốc này là quá hạn. Trống = giữ. */
export function retentionCutoff(days: number | null, now: Date): Date | null {
  if (days === null || !Number.isInteger(days) || days < 1) return null;
  return new Date(now.getTime() - days * DAY_MS);
}

/**
 * Xóa tin quá hạn. Mặc định đọc cấu hình lienLac.thoiHanLuu. `options` chỉ để bài kiểm thử chạy song song không đụng nhau
 * (truyền thời hạn và giới hạn trong vài cuộc trò chuyện); tiến trình hằng ngày không truyền.
 */
export async function purgeExpiredMessages(
  prisma: PrismaService,
  now: Date,
  options: { thoiHanLuu?: RetentionByKind; conversationIds?: string[] } = {},
): Promise<RetentionResult> {
  const retention = options.thoiHanLuu ?? (await lienLacConfig(prisma)).thoiHanLuu;
  const result: RetentionResult = { soTinDaXoa: 0, theoLoai: {}, soTinGiuLaiCanCu: 0 };
  for (const kind of Object.keys(KIND_KEY) as ChatConversationKind[]) {
    const cutoff = retentionCutoff(retention[KIND_KEY[kind]], now);
    if (!cutoff) continue;
    const expired = {
      conversation: { kind },
      createdAt: { lt: cutoff },
      ...(options.conversationIds ? { conversationId: { in: options.conversationIds } } : {}),
    };
    result.soTinGiuLaiCanCu += await prisma.chatMessage.count({
      where: { ...expired, OR: [{ evidenceLocked: true }, { evidenceLinks: { some: {} } }] },
    });
    let deleted = 0;
    for (;;) {
      const batch = await prisma.chatMessage.findMany({
        where: { ...expired, evidenceLocked: false, evidenceLinks: { none: {} } },
        select: { id: true },
        take: BATCH,
      });
      if (!batch.length) break;
      const ids = batch.map((row) => row.id);
      const files = await prisma.attachment.findMany({ where: { entityType: 'ChatMessage', entityId: { in: ids } }, select: { storageKey: true } });
      const count = await prisma.$transaction(async (tx) => {
        await tx.attachment.deleteMany({ where: { entityType: 'ChatMessage', entityId: { in: ids } } });
        await tx.chatPushIntent.deleteMany({ where: { messageId: { in: ids } } });
        // Tin còn lại trích dẫn tin bị xóa: bỏ bản chụp trích dẫn (khóa ngoại tự về trống).
        await tx.chatMessage.updateMany({ where: { replyToId: { in: ids } }, data: { replySnapshot: null } });
        const removed = await tx.chatMessage.deleteMany({ where: { id: { in: ids }, evidenceLocked: false, evidenceLinks: { none: {} } } });
        return removed.count;
      });
      for (const key of new Set(files.map((row) => row.storageKey))) {
        if (await prisma.attachment.count({ where: { storageKey: key } })) continue;
        await removeStoredFile(key);
      }
      deleted += count;
      if (count === 0) break;
    }
    if (deleted) {
      result.theoLoai[kind] = deleted;
      result.soTinDaXoa += deleted;
    }
  }
  await writeAudit(prisma, {
    entityType: 'ChatRetention',
    entityId: 'TIN_NHAN',
    action: 'XOA_TIN_QUA_HAN',
    projectId: null,
    userId: null,
    after: { luc: now.toISOString(), ...result },
  });
  return result;
}

/** Chạy mỗi ngày một lần (lần đầu sau khi máy chủ lên 10 phút). Tắt khi chạy bài kiểm thử — bài gọi purgeExpiredMessages trực tiếp. */
@Injectable()
export class ChatRetentionJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatRetentionJobsService.name);
  private timers: NodeJS.Timeout[] = [];

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    const run = () => {
      void purgeExpiredMessages(this.prisma, new Date())
        .then((result) => {
          if (result.soTinDaXoa) this.logger.log(`Đã xóa ${result.soTinDaXoa} tin nhắn quá thời hạn lưu.`);
        })
        .catch((error: unknown) => {
          this.logger.error(`Xóa tin quá hạn lỗi: ${(error instanceof Error ? error.message : 'lỗi không rõ').slice(0, 200)}`);
        });
    };
    const first = setTimeout(run, 10 * 60 * 1000);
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
