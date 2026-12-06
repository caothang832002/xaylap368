// M28-13 (docs/61 mục 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): lập chỉ mục tìm theo nghĩa chạy nền trong máy chủ.
// - Chỉ tệp của PHIÊN BẢN MỚI NHẤT của tài liệu kho, chưa hủy tệp, đúng loại tệp và dưới dung lượng cấu hình. Có phiên bản mới → tệp mới
//   được xếp việc, xong thì xóa chỉ mục của các phiên bản cũ (làm lại khi tệp có phiên bản mới).
// - Một việc một lúc, thử lại tối đa 3 lần, chỉ chạy trong khung giờ `gioChay` (giờ Việt Nam).
// - Chưa cài tiến trình mô hình (cấu hình tắt hoặc không có địa chỉ) hoặc chức năng AI bị tắt: việc nằm chờ, không đốt số lần thử.
// - PDF còn đang trích chữ (M28-6) thì chờ để mô hình có chữ của bản scan.
// - `external` luôn false: chỉ dùng tiến trình trên chính máy chủ (kiểm ở cấu hình và nhà cung cấp).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { sha256, uploadDir } from '../../attachments/attachments.controller.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { inBigJobWindow } from '../text-extract/config.js';
import { extensionOf, MAX_EMBED_ATTEMPTS, mediaKindOf, timTheoNghiaConfig, type TimTheoNghiaConfig } from './config.js';
import { createLocalEmbeddingProvider, normalizeVector, type EmbeddingProvider } from './provider.js';

export const SEMANTIC_FEATURE = 'KHO_HO_SO_TIM_THEO_NGHIA';
export const DOC_VERSION_ENTITY = 'ProjectDocumentVersion';
/** M28-13d: ảnh hiện trường đính kèm nhật ký thi công M2. */
export const DIARY_ENTITY = 'SiteDiary';
const QUEUE_INTERVAL_MS = 60_000;
const STUCK_AFTER_MS = 60 * 60_000;
const WAIT_TEXT_MS = 5 * 60_000;

let providerOverride: { provider: EmbeddingProvider | null } | undefined;

/** Chỉ cho kiểm thử: thay nhà cung cấp véc-tơ (null = chưa cài). Nhà cung cấp khai "ngoài" vẫn bị chặn. Trả hàm gỡ. */
export function overrideEmbeddingProvider(provider: EmbeddingProvider | null): () => void {
  providerOverride = { provider };
  return () => {
    providerOverride = undefined;
  };
}

type Db = PrismaService | Prisma.TransactionClient;

/** Nhà cung cấp véc-tơ đang dùng, hoặc null khi tìm theo nghĩa chưa bật / chưa cài / chức năng AI bị tắt. */
export async function activeEmbeddingProvider(db: Db): Promise<{ provider: EmbeddingProvider; config: TimTheoNghiaConfig } | null> {
  const config = await timTheoNghiaConfig(db);
  let provider: EmbeddingProvider | null;
  if (providerOverride) provider = config.bat ? providerOverride.provider : null;
  else provider = config.bat && config.diaChi ? createLocalEmbeddingProvider(config.diaChi, config.moHinh) : null;
  if (!provider || provider.external) return null;
  const feature = await db.aiFunctionRegistration.findUnique({ where: { code: SEMANTIC_FEATURE }, select: { enabled: true } });
  if (feature && !feature.enabled) return null;
  return { provider, config };
}

/** Khung giờ chạy; `tu` = `den` nghĩa là chạy cả ngày. */
export function inIndexWindow(at: Date, window: { tu: string; den: string }): boolean {
  return window.tu === window.den || inBigJobWindow(at, window);
}

/** Xếp việc cho tệp phiên bản mới nhất chưa có việc với đúng mã băm hiện tại. Trả số việc mới. */
export async function enqueueMissingEmbeddings(prisma: PrismaService, limit = 200, onlyAttachmentIds?: readonly string[]): Promise<number> {
  const config = await timTheoNghiaConfig(prisma);
  const maxBytes = config.dungLuongToiDaMb * 1024 * 1024;
  const rows = await prisma.$queryRaw<{ id: string; sha256: string; fileName: string }[]>(Prisma.sql`
    SELECT a."id", a."sha256", a."fileName"
    FROM "ProjectDocument" d
    JOIN LATERAL (
      SELECT v."id" FROM "ProjectDocumentVersion" v WHERE v."documentId" = d."id" ORDER BY v."versionNumber" DESC LIMIT 1
    ) lv ON true
    JOIN "Attachment" a ON a."entityType" = ${DOC_VERSION_ENTITY} AND a."entityId" = lv."id"
    WHERE d."disposalStatus" <> 'DA_HUY_TEP'
      AND a."size" <= ${maxBytes}
      AND lower(substring(a."fileName" from '\\.([A-Za-z0-9]+)$')) = ANY(${config.loaiTep}::text[])
      AND (${onlyAttachmentIds ? Prisma.sql`a."id"::text IN (${Prisma.join(onlyAttachmentIds.length ? [...onlyAttachmentIds] : ['-'])})` : Prisma.sql`TRUE`})
      AND NOT EXISTS (SELECT 1 FROM "EmbeddingJob" j WHERE j."attachmentId" = a."id" AND j."sha256" = a."sha256")
    ORDER BY a."createdAt"
    LIMIT ${limit}`);
  // M28-13d (docs/61 mục 4.8): ảnh hiện trường của nhật ký M2 — chỉ ảnh (không lập chỉ mục tệp khác của nhật ký), bỏ ảnh đã đánh dấu
  // "không dùng" (M22). Quyền xem lọc lúc tìm theo phân hệ gốc (searchDiaryPhotos), không lọc lúc lập chỉ mục.
  const imageExts = config.loaiTep.filter((ext) => mediaKindOf(`x.${ext}`) === 'ANH');
  if (config.anhNhatKy && imageExts.length && rows.length < limit) {
    const diaryRows = await prisma.$queryRaw<{ id: string; sha256: string; fileName: string }[]>(Prisma.sql`
      SELECT a."id", a."sha256", a."fileName"
      FROM "Attachment" a
      JOIN "SiteDiary" s ON s."id" = a."entityId"
      WHERE a."entityType" = ${DIARY_ENTITY}
        AND a."unusedAt" IS NULL
        AND a."size" <= ${maxBytes}
        AND lower(substring(a."fileName" from '\\.([A-Za-z0-9]+)$')) = ANY(${imageExts}::text[])
        AND (${onlyAttachmentIds ? Prisma.sql`a."id"::text IN (${Prisma.join(onlyAttachmentIds.length ? [...onlyAttachmentIds] : ['-'])})` : Prisma.sql`TRUE`})
        AND NOT EXISTS (SELECT 1 FROM "EmbeddingJob" j WHERE j."attachmentId" = a."id" AND j."sha256" = a."sha256")
      ORDER BY a."createdAt"
      LIMIT ${limit - rows.length}`);
    rows.push(...diaryRows);
  }
  let created = 0;
  for (const row of rows) {
    if (!mediaKindOf(row.fileName)) continue;
    await prisma.embeddingJob.create({ data: { attachmentId: row.id, sha256: row.sha256 } });
    created += 1;
  }
  return created;
}

export interface EmbedRunSummary {
  processed: number;
  done: number;
  failed: number;
  retried: number;
  waiting: number;
}

/** Chạy tối đa `max` việc, mỗi lần một việc. Không có nhà cung cấp hoặc ngoài khung giờ → không chạy việc nào. */
export async function runEmbeddingQueue(prisma: PrismaService, now = new Date(), max = 5, onlyAttachmentIds?: readonly string[]): Promise<EmbedRunSummary> {
  const summary: EmbedRunSummary = { processed: 0, done: 0, failed: 0, retried: 0, waiting: 0 };
  const active = await activeEmbeddingProvider(prisma);
  if (!active || !inIndexWindow(now, active.config.gioChay)) return summary;
  await prisma.embeddingJob.updateMany({ where: { status: 'DANG_CHAY', startedAt: { lt: new Date(now.getTime() - STUCK_AFTER_MS) } }, data: { status: 'CHO' } });
  for (let i = 0; i < max; i += 1) {
    const next = await prisma.embeddingJob.findFirst({
      where: { status: 'CHO', OR: [{ runAfter: null }, { runAfter: { lte: now } }], ...(onlyAttachmentIds ? { attachmentId: { in: [...onlyAttachmentIds] } } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!next) break;
    const result = await runJob(prisma, next.id, active, now);
    if (result === 'SKIP') continue;
    summary.processed += 1;
    if (result === 'DONE') summary.done += 1;
    else if (result === 'FAILED') summary.failed += 1;
    else if (result === 'RETRY') summary.retried += 1;
    else summary.waiting += 1;
  }
  return summary;
}

async function runJob(
  prisma: PrismaService,
  jobId: string,
  active: { provider: EmbeddingProvider; config: TimTheoNghiaConfig },
  now: Date,
): Promise<'DONE' | 'FAILED' | 'RETRY' | 'WAIT' | 'SKIP'> {
  const claimed = await prisma.embeddingJob.updateMany({ where: { id: jobId, status: 'CHO' }, data: { status: 'DANG_CHAY', startedAt: now, attempts: { increment: 1 } } });
  if (claimed.count !== 1) return 'SKIP';
  const job = await prisma.embeddingJob.findUniqueOrThrow({ where: { id: jobId } });
  const attachment = await prisma.attachment.findUnique({ where: { id: job.attachmentId } });
  try {
    if (!attachment) throw new Error('Tệp đính kèm không còn.');
    const kind = mediaKindOf(attachment.fileName);
    if (!kind || !active.config.loaiTep.includes(extensionOf(attachment.fileName))) throw new Error('Loại tệp không nằm trong danh sách lập chỉ mục.');
    if (attachment.sha256 !== job.sha256) throw new Error('Tệp đã đổi sau khi xếp việc.');
    if (attachment.entityType === DIARY_ENTITY && (kind !== 'ANH' || !active.config.anhNhatKy || attachment.unusedAt)) {
      throw new Error('Tệp nhật ký không còn thuộc diện lập chỉ mục (chỉ ảnh đang dùng, khi bật anhNhatKy).');
    }
    // PDF đang trích chữ (M28-6): chờ, không tính lần thử.
    if (kind === 'TRANG') {
      const pending = await prisma.textExtractionJob.findFirst({ where: { attachmentId: attachment.id, status: { in: ['CHO', 'DANG_CHAY'] } }, select: { id: true } });
      if (pending) {
        await prisma.embeddingJob.update({ where: { id: jobId }, data: { status: 'CHO', attempts: { decrement: 1 }, runAfter: new Date(now.getTime() + WAIT_TEXT_MS), error: 'Chờ trích chữ xong.' } });
        return 'WAIT';
      }
    }
    const content = await readFile(join(uploadDir(), attachment.storageKey));
    if (sha256(content) !== attachment.sha256) throw new Error('Tệp lệch mã băm — không lập chỉ mục tệp có thể đã bị thay đổi.');
    const textPages = kind === 'TRANG'
      ? await prisma.fileTextPage.findMany({ where: { attachmentId: attachment.id }, select: { pageNumber: true, text: true }, orderBy: { pageNumber: 'asc' } })
      : [];
    const segments = await active.provider.embedFile({ fileName: attachment.fileName, mimeType: attachment.mimeType, content, textPages, maxSegments: active.config.soDoanToiDaMoiTep });
    const rows: Prisma.FileEmbeddingCreateManyInput[] = [];
    for (const segment of segments.slice(0, active.config.soDoanToiDaMoiTep)) {
      const vector = normalizeVector(segment.vector);
      if (!vector) continue;
      rows.push({
        attachmentId: attachment.id,
        kind: segment.loai,
        pageNumber: segment.trang,
        startMs: segment.batDauMs,
        endMs: segment.ketThucMs,
        providerCode: active.provider.code,
        model: active.provider.model,
        dim: vector.length,
        vector,
      });
    }
    await prisma.$transaction(async (tx) => {
      await tx.fileEmbedding.deleteMany({ where: { attachmentId: attachment.id } });
      if (attachment.entityType === DOC_VERSION_ENTITY) {
        // Phiên bản cũ của cùng tài liệu: bỏ chỉ mục (tìm chỉ trên phiên bản mới nhất).
        await tx.$executeRaw`
          DELETE FROM "FileEmbedding" e USING "Attachment" a, "ProjectDocumentVersion" v, "ProjectDocumentVersion" cur
          WHERE e."attachmentId" = a."id" AND a."entityType" = ${DOC_VERSION_ENTITY} AND v."id" = a."entityId"
            AND cur."id" = ${attachment.entityId}::uuid AND v."documentId" = cur."documentId" AND v."id" <> cur."id"`;
      }
      if (rows.length) await tx.fileEmbedding.createMany({ data: rows });
      await tx.embeddingJob.update({
        where: { id: jobId },
        data: { status: 'XONG', providerCode: active.provider.code, model: active.provider.model, segmentCount: rows.length, error: null, finishedAt: now, runAfter: null },
      });
    });
    return 'DONE';
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    if (job.attempts < MAX_EMBED_ATTEMPTS) {
      await prisma.embeddingJob.update({ where: { id: jobId }, data: { status: 'CHO', error: message, runAfter: new Date(now.getTime() + job.attempts * 60_000) } });
      return 'RETRY';
    }
    await prisma.embeddingJob.update({ where: { id: jobId }, data: { status: 'LOI', error: message, finishedAt: now } });
    return 'FAILED';
  }
}

@Injectable()
export class EmbeddingJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmbeddingJobsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    // Không chạy hẹn giờ khi kiểm thử; kiểm thử gọi hàm trực tiếp.
    if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), QUEUE_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      if (!(await activeEmbeddingProvider(this.prisma))) return;
      await enqueueMissingEmbeddings(this.prisma);
      await runEmbeddingQueue(this.prisma, new Date());
    } catch (error) {
      this.logger.error(`Kho hồ sơ — lập chỉ mục tìm theo nghĩa lỗi: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
