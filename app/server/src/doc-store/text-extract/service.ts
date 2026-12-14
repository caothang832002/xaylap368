// M28-6 (docs/61 mục 4.7; PL-15, PL-16, PL-17, PL-18 — CHUA-DOI-CHIEU): hàng đợi trích chữ chạy nền trong máy chủ.
// - Tệp mới của tài liệu kho (ProjectDocumentVersion) và phiên bản bản vẽ (DrawingRevision, chỉ PDF) được xếp việc `TextExtractionJob`.
// - Một việc một lúc; thử lại tối đa 3 lần; tệp từ `soTrangLon` trang chỉ chạy trong khung giờ `gioChayLon`.
// - PDF: lấy lớp chữ bằng pdfjs-dist; không có chữ (bản quét) thì OCR qua DocumentReader. Ảnh: OCR. Word, Excel: đọc trực tiếp.
// - OCR chưa cấu hình (docPhieu.dichVuOcr trống) hoặc dịch vụ khai là "ngoài": bỏ qua OCR, không lỗi, tài liệu vẫn tìm theo mô tả.
// - `external` luôn false: tài liệu kho không gửi ra dịch vụ ngoài kể cả khi dự án cho phép (TC-PL-016).
// - Số, ngày, trích yếu chỉ thành BẢN NHÁP (AiProposal), không tự ghi vào tài liệu (TC-PL-015).
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DOC_PHIEU_SETTING_KEY, mergeDocPhieuConfig } from '../../ai/document-extract.js';
import { resolveDocumentReader, type DocumentReader } from '../../ai/document-reader.js';
import { sha256 } from '../../attachments/attachments.controller.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { DocTextStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { docTypes } from '../config.js';
import { inBigJobWindow, MAX_EXTRACT_ATTEMPTS, nextBigJobStart, trichChuConfig, type TrichChuConfig } from './config.js';
import {
  extractByOcr,
  extractDocxText,
  extractExcelText,
  extractPdfTextLayer,
  foldVietnamese,
  methodForFile,
  mimeOfImage,
  pdfPageCount,
  type ExtractedPage,
} from './extractors.js';
import { extractDocumentInfo } from './info-extract.js';
import { readStoredFile } from '../../attachments/file-store.js';

export const OCR_FEATURE = 'KHO_HO_SO_NHAN_DANG_CHU';
export const INFO_FEATURE = 'KHO_HO_SO_TRICH_THONG_TIN';
export const INFO_PROVIDER = 'MAU_QUY_TAC';
export const DOC_VERSION_ENTITY = 'ProjectDocumentVersion';
export const DRAWING_ENTITY = 'DrawingRevision';
export const OCR_NOT_CONFIGURED = 'Chưa cấu hình dịch vụ nhận dạng chữ (docPhieu.dichVuOcr) nên bỏ qua OCR — chưa nhận dạng chữ.';
export const QUEUE_INTERVAL_MS = 30_000;
/** Việc DANG_CHAY quá lâu (máy chủ tắt giữa chừng) được trả về hàng đợi. */
const STUCK_AFTER_MS = 15 * 60_000;

type Db = PrismaService | Prisma.TransactionClient;

async function aiEnabled(db: Db, code: string): Promise<boolean> {
  const row = await db.aiFunctionRegistration.findUnique({ where: { code }, select: { enabled: true } });
  return row?.enabled ?? true;
}

let readerOverride: { reader: DocumentReader | null } | undefined;

/** Chỉ cho kiểm thử: thay bộ đọc OCR của kho (null = chưa cấu hình dịch vụ). Vẫn bị chặn nếu bộ đọc khai là "ngoài". Trả về hàm gỡ. */
export function overrideStoreOcr(reader: DocumentReader | null): () => void {
  readerOverride = { reader };
  return () => {
    readerOverride = undefined;
  };
}

/** Bộ đọc OCR dùng cho kho hồ sơ: dùng chung dịch vụ của docPhieu, nhưng KHÔNG bao giờ dùng bộ đọc "ngoài". */
export async function storeOcrReader(db: Db): Promise<DocumentReader | null> {
  let reader: DocumentReader | null;
  if (readerOverride) reader = readerOverride.reader;
  else {
    const row = await db.appSetting.findUnique({ where: { key: DOC_PHIEU_SETTING_KEY } });
    reader = resolveDocumentReader(mergeDocPhieuConfig(row?.value));
  }
  if (!reader || reader.external) return null;
  if (!(await aiEnabled(db, OCR_FEATURE))) return null;
  return reader;
}

/** Xếp việc cho một tệp. Đã có việc đang chờ hoặc đang chạy thì trả việc đó. Tệp không trích được (DWG, nén, .doc…) → null. */
export async function enqueueExtraction(db: Db, attachmentId: string, requestedById: string | null = null): Promise<{ id: string; created: boolean } | null> {
  const attachment = await db.attachment.findUnique({ where: { id: attachmentId }, select: { id: true, fileName: true } });
  if (!attachment) return null;
  const method = methodForFile(attachment.fileName);
  if (!method) return null;
  const open = await db.textExtractionJob.findFirst({ where: { attachmentId, status: { in: ['CHO', 'DANG_CHAY'] } }, select: { id: true } });
  if (open) return { id: open.id, created: false };
  const job = await db.textExtractionJob.create({ data: { attachmentId, method, requestedById } });
  return { id: job.id, created: true };
}

/**
 * Quét tệp của tài liệu kho và bản vẽ chưa có việc nào, xếp việc. Bỏ tài liệu loại không cần chữ (KHONG_AP_DUNG) và tài liệu đã hủy tệp.
 * Bản vẽ chỉ PDF. Trả số việc mới.
 */
export async function enqueueMissingJobs(prisma: PrismaService, limit = 200, onlyIds?: readonly string[]): Promise<number> {
  const rows = await prisma.$queryRaw<{ id: string; uploadedById: string | null }[]>(Prisma.sql`
    SELECT a."id", a."uploadedById"
    FROM "Attachment" a
    LEFT JOIN "ProjectDocumentVersion" v ON a."entityType" = ${DOC_VERSION_ENTITY} AND v."id" = a."entityId"
    LEFT JOIN "ProjectDocument" d ON d."id" = v."documentId"
    WHERE a."entityType" IN (${DOC_VERSION_ENTITY}, ${DRAWING_ENTITY})
      AND NOT EXISTS (SELECT 1 FROM "TextExtractionJob" j WHERE j."attachmentId" = a."id")
      AND (${onlyIds ? Prisma.sql`a."id"::text IN (${Prisma.join(onlyIds.length ? [...onlyIds] : ['-'])})` : Prisma.sql`TRUE`})
      AND lower(a."fileName") ~ '\\.(pdf|docx|xlsx|jpe?g|png|tiff?)$'
      AND (a."entityType" <> ${DRAWING_ENTITY} OR lower(a."fileName") LIKE '%.pdf')
      AND (a."entityType" <> ${DOC_VERSION_ENTITY} OR (d."id" IS NOT NULL AND d."textStatus" <> 'KHONG_AP_DUNG' AND d."disposalStatus" <> 'DA_HUY_TEP'))
    ORDER BY a."createdAt"
    LIMIT ${limit}`);
  let created = 0;
  for (const row of rows) {
    const result = await enqueueExtraction(prisma, row.id, row.uploadedById);
    if (result?.created) created += 1;
  }
  return created;
}

interface DocumentOfAttachment {
  documentId: string;
  projectId: string | null;
  createdById: string | null;
}

async function documentOf(db: Db, attachment: { entityType: string; entityId: string }): Promise<DocumentOfAttachment | null> {
  if (attachment.entityType !== DOC_VERSION_ENTITY) return null;
  const version = await db.projectDocumentVersion.findUnique({
    where: { id: attachment.entityId },
    select: { documentId: true, document: { select: { projectId: true, createdById: true } } },
  });
  return version ? { documentId: version.documentId, projectId: version.document.projectId, createdById: version.document.createdById } : null;
}

async function setDocumentText(db: Db, documentId: string | undefined, status: DocTextStatus): Promise<void> {
  if (!documentId) return;
  await db.projectDocument.updateMany({ where: { id: documentId, textStatus: { not: 'KHONG_AP_DUNG' } }, data: { textStatus: status } });
}

export interface JobOutcome {
  pages: ExtractedPage[];
  method: 'LOP_CHU_PDF' | 'WORD' | 'EXCEL' | 'OCR';
  providerCode: string | null;
  usedOcr: boolean;
  /** Ghi chú không phải lỗi (OCR chưa cấu hình, trang bị bỏ). */
  note: string | null;
  deferUntil?: Date;
  pageCount: number | null;
}

/** Trích chữ của một tệp theo cách của đuôi tệp. Không đụng cơ sở dữ liệu (kiểm thử gọi trực tiếp). */
export async function extractFile(
  file: { fileName: string; content: Buffer },
  context: { config: TrichChuConfig; reader: DocumentReader | null; now: Date; checkWindow?: boolean },
): Promise<JobOutcome> {
  const method = methodForFile(file.fileName);
  if (!method) throw new Error('Loại tệp này không trích chữ được.');
  const { config, reader } = context;
  if (method === 'WORD') return { pages: await extractDocxText(file.content), method, providerCode: null, usedOcr: false, note: null, pageCount: 1 };
  if (method === 'EXCEL') {
    const pages = await extractExcelText(file.content);
    return { pages, method, providerCode: null, usedOcr: false, note: null, pageCount: pages.length };
  }
  if (method === 'LOP_CHU_PDF') {
    const pageCount = await pdfPageCount(file.content);
    if (context.checkWindow !== false && pageCount >= config.soTrangLon && !inBigJobWindow(context.now, config.gioChayLon)) {
      return { pages: [], method, providerCode: null, usedOcr: false, note: null, deferUntil: nextBigJobStart(context.now, config.gioChayLon), pageCount };
    }
    const layer = await extractPdfTextLayer(file.content);
    const characters = layer.reduce((sum, page) => sum + page.text.replace(/\s/g, '').length, 0);
    if (layer.length > 0 && characters / layer.length >= config.kyTuToiThieuMoiTrang) {
      return { pages: layer, method, providerCode: null, usedOcr: false, note: null, pageCount };
    }
    // Bản quét: OCR.
    if (!reader) return { pages: [], method: 'OCR', providerCode: null, usedOcr: false, note: OCR_NOT_CONFIGURED, pageCount };
    const ocr = await extractByOcr(reader, { fileName: file.fileName, mimeType: 'application/pdf', content: file.content }, config.soTrangOcrToiDa);
    return { pages: ocr.pages, method: 'OCR', providerCode: reader.code, usedOcr: true, note: ocr.skippedPages ? `Bỏ ${ocr.skippedPages} trang vượt số trang OCR tối đa (${config.soTrangOcrToiDa}).` : null, pageCount };
  }
  // Ảnh.
  if (!reader) return { pages: [], method: 'OCR', providerCode: null, usedOcr: false, note: OCR_NOT_CONFIGURED, pageCount: 1 };
  const mimeType = mimeOfImage(file.fileName) ?? 'application/octet-stream';
  const ocr = await extractByOcr(reader, { fileName: file.fileName, mimeType, content: file.content }, config.soTrangOcrToiDa);
  return { pages: ocr.pages, method: 'OCR', providerCode: reader.code, usedOcr: true, note: ocr.skippedPages ? `Bỏ ${ocr.skippedPages} trang vượt số trang OCR tối đa.` : null, pageCount: 1 };
}

export interface RunSummary {
  processed: number;
  done: number;
  failed: number;
  retried: number;
  deferred: number;
}

/** Trả việc DANG_CHAY bị bỏ dở (máy chủ tắt) về hàng đợi. */
async function releaseStuck(prisma: PrismaService, now: Date): Promise<void> {
  await prisma.textExtractionJob.updateMany({
    where: { status: 'DANG_CHAY', startedAt: { lt: new Date(now.getTime() - STUCK_AFTER_MS) } },
    data: { status: 'CHO' },
  });
}

/** Chạy tối đa `max` việc, mỗi lần một việc (docs/61 mục 4.7). */
export async function runExtractionQueue(prisma: PrismaService, now = new Date(), max = 5, onlyAttachmentIds?: readonly string[]): Promise<RunSummary> {
  const summary: RunSummary = { processed: 0, done: 0, failed: 0, retried: 0, deferred: 0 };
  const config = await trichChuConfig(prisma);
  if (!config.bat) return summary;
  await releaseStuck(prisma, now);
  for (let i = 0; i < max; i += 1) {
    const next = await prisma.textExtractionJob.findFirst({
      where: { status: 'CHO', OR: [{ runAfter: null }, { runAfter: { lte: now } }], ...(onlyAttachmentIds ? { attachmentId: { in: [...onlyAttachmentIds] } } : {}) },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!next) break;
    const result = await runJob(prisma, next.id, config, now);
    if (result === 'SKIP') continue;
    summary.processed += 1;
    if (result === 'DONE') summary.done += 1;
    else if (result === 'FAILED') summary.failed += 1;
    else if (result === 'RETRY') summary.retried += 1;
    else summary.deferred += 1;
  }
  return summary;
}

async function runJob(prisma: PrismaService, jobId: string, config: TrichChuConfig, now: Date): Promise<'DONE' | 'FAILED' | 'RETRY' | 'DEFERRED' | 'SKIP'> {
  const claimed = await prisma.textExtractionJob.updateMany({ where: { id: jobId, status: 'CHO' }, data: { status: 'DANG_CHAY', startedAt: now, attempts: { increment: 1 } } });
  if (claimed.count !== 1) return 'SKIP';
  const job = await prisma.textExtractionJob.findUniqueOrThrow({ where: { id: jobId } });
  const attachment = await prisma.attachment.findUnique({ where: { id: job.attachmentId } });
  const doc = attachment ? await documentOf(prisma, attachment) : null;
  try {
    if (!attachment) throw new Error('Tệp đính kèm không còn.');
    await setDocumentText(prisma, doc?.documentId, 'DANG_XU_LY');
    const content = await readStoredFile(attachment.storageKey);
    if (sha256(content) !== attachment.sha256) throw new Error('Tệp lệch mã băm — không trích chữ từ tệp có thể đã bị thay đổi.');
    const reader = methodForFile(attachment.fileName) === 'WORD' || methodForFile(attachment.fileName) === 'EXCEL' ? null : await storeOcrReader(prisma);
    const outcome = await extractFile({ fileName: attachment.fileName, content }, { config, reader, now });
    if (outcome.deferUntil) {
      await prisma.textExtractionJob.update({
        where: { id: jobId },
        data: { status: 'CHO', attempts: { decrement: 1 }, runAfter: outcome.deferUntil, pageCount: outcome.pageCount, error: `Tệp lớn (${outcome.pageCount} trang) chờ khung giờ chạy hàng đợi lớn.` },
      });
      await setDocumentText(prisma, doc?.documentId, 'CHUA');
      return 'DEFERRED';
    }
    await saveOutcome(prisma, job, attachment, doc, outcome, now);
    return 'DONE';
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // `job` đọc sau khi nhận việc nên job.attempts đã là số lần thử hiện tại (kể cả lần này).
    const attemptsNow = job.attempts;
    if (attemptsNow < MAX_EXTRACT_ATTEMPTS) {
      await prisma.textExtractionJob.update({
        where: { id: jobId },
        data: { status: 'CHO', error: message.slice(0, 500), runAfter: new Date(now.getTime() + attemptsNow * 60_000) },
      });
      await setDocumentText(prisma, doc?.documentId, 'CHUA');
      return 'RETRY';
    }
    await prisma.textExtractionJob.update({ where: { id: jobId }, data: { status: 'LOI', error: message.slice(0, 500), finishedAt: now } });
    await setDocumentText(prisma, doc?.documentId, 'LOI');
    return 'FAILED';
  }
}

/**
 * PostgreSQL không nhận ký tự U+0000 trong cột chữ và JSON (lỗi 22021 "invalid byte sequence for encoding UTF8"). pdfjs trả U+0000 cho
 * ký hiệu công thức không có mã chữ (QCVN 26:2025, QCVN 41:2024 có rất nhiều) nên cả việc trích chữ thất bại. Bỏ các ký tự đó và nửa
 * cặp UTF-16 lẻ; phần chữ còn lại giữ nguyên.
 */
export function cleanPageText(text: string): string {
  return text.replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function cleanJson(value: unknown): unknown {
  if (typeof value === 'string') return cleanPageText(value);
  if (Array.isArray(value)) return value.map(cleanJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [cleanPageText(k), cleanJson(v)]));
  return value;
}

async function saveOutcome(
  prisma: PrismaService,
  job: { id: string; requestedById: string | null },
  attachment: { id: string; fileName: string; sha256: string; entityType: string; entityId: string; projectId: string | null; uploadedById: string | null },
  doc: DocumentOfAttachment | null,
  outcome: JobOutcome,
  now: Date,
): Promise<void> {
  const requester = job.requestedById ?? attachment.uploadedById ?? doc?.createdById ?? null;
  const types = doc ? await docTypes(prisma) : [];
  const config = await trichChuConfig(prisma);
  const infoOn = Boolean(doc) && (await aiEnabled(prisma, INFO_FEATURE));
  await prisma.$transaction(async (tx) => {
    await tx.fileTextPage.deleteMany({ where: { attachmentId: attachment.id } });
    if (outcome.pages.length) {
      await tx.fileTextPage.createMany({
        data: outcome.pages.map((page) => {
          const text = cleanPageText(page.text);
          return {
            attachmentId: attachment.id,
            pageNumber: page.pageNumber,
            text,
            textFolded: foldVietnamese(text),
            confidence: page.confidence,
            blocks: page.blocks ? (cleanJson(page.blocks) as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          };
        }),
      });
    }
    await tx.textExtractionJob.update({
      where: { id: job.id },
      data: { status: 'XONG', method: outcome.method, providerCode: outcome.providerCode, external: false, pageCount: outcome.pageCount, error: outcome.note, finishedAt: now, runAfter: null },
    });
    // Không có chữ vì OCR chưa cấu hình: để "chưa nhận dạng chữ" (CHUA), không báo XONG.
    await setDocumentText(tx, doc?.documentId, outcome.pages.length ? 'XONG' : outcome.note === OCR_NOT_CONFIGURED ? 'CHUA' : 'XONG');
    if (!requester) return;
    if (outcome.usedOcr && outcome.pages.length) {
      const average = Math.round(outcome.pages.reduce((sum, p) => sum + (p.confidence ?? 0), 0) / outcome.pages.length);
      await tx.aiProposal.create({
        data: {
          projectId: null,
          feature: OCR_FEATURE,
          providerCode: outcome.providerCode ?? 'khong-ro',
          external: false,
          requestedById: requester,
          inputText: `Tệp ${attachment.fileName} (mã băm ${attachment.sha256.slice(0, 12)}) — ${outcome.pages.length} trang`,
          output: { attachmentId: attachment.id, documentId: doc?.documentId ?? null, soTrang: outcome.pages.length, doTinCayTrungBinh: average } as Prisma.InputJsonValue,
        },
      });
    }
    const first = outcome.pages.find((page) => page.pageNumber === 1) ?? outcome.pages[0];
    if (infoOn && doc && first && first.text.trim()) {
      const draft = extractDocumentInfo(first, config, types);
      await tx.aiProposal.create({
        data: {
          projectId: null,
          feature: INFO_FEATURE,
          providerCode: INFO_PROVIDER,
          external: false,
          requestedById: requester,
          inputText: first.text.slice(0, 20_000),
          output: { attachmentId: attachment.id, documentId: doc.documentId, trang: first.pageNumber, truong: draft.truong, loaiDoan: draft.loaiDoan } as unknown as Prisma.InputJsonValue,
        },
      });
    }
  });
}

@Injectable()
export class TextExtractionJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TextExtractionJobsService.name);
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
      const config = await trichChuConfig(this.prisma);
      if (!config.bat) return;
      await enqueueMissingJobs(this.prisma);
      await runExtractionQueue(this.prisma, new Date());
    } catch (error) {
      this.logger.error(`Kho hồ sơ — trích chữ lỗi: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
