// M28-13 (docs/61 mục 4.8; PL-17, PL-18 — CHUA-DOI-CHIEU): quản trị kho xem trạng thái chỉ mục tìm theo nghĩa và chạy hàng đợi bằng tay.
// Chỉ người có KHO_HO_SO_CAU_HINH. Không trả nội dung tài liệu, chỉ số đếm và lỗi gần nhất (mã tệp, tên tệp).
import { Controller, Get, Post } from '@nestjs/common';
import type { UserContext } from '../../access/user-context.js';
import { CurrentUser } from '../../auth/auth.guard.js';
import { requirePermission } from '../../common/guards.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { timTheoNghiaConfig } from './config.js';
import { activeEmbeddingProvider, BACKFILL_KEY, enqueueMissingEmbeddings, inIndexWindow, requeueFailedOnce, runEmbeddingQueue } from './indexer.js';

@Controller()
export class SemanticSearchController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('kho-ho-so/tim-theo-nghia/trang-thai')
  async status(@CurrentUser() me: UserContext) {
    requirePermission(me, 'KHO_HO_SO_CAU_HINH', null);
    const config = await timTheoNghiaConfig(this.prisma);
    const active = await activeEmbeddingProvider(this.prisma);
    const [byStatus, segments, byKind, backfill, errors] = await Promise.all([
      this.prisma.embeddingJob.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.fileEmbedding.count(),
      // M28-13c: số đoạn theo loại (trang, ảnh, đoạn ghi âm, cảnh video) và dấu lập bù.
      this.prisma.fileEmbedding.groupBy({ by: ['kind'], _count: { _all: true } }),
      this.prisma.appSetting.findUnique({ where: { key: BACKFILL_KEY } }),
      this.prisma.embeddingJob.findMany({
        where: { status: 'LOI' },
        orderBy: { finishedAt: 'desc' },
        take: 20,
        select: { attachmentId: true, error: true, finishedAt: true, attachment: { select: { fileName: true } } },
      }),
    ]);
    const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
    return {
      bat: config.bat,
      daCaiTienTrinh: Boolean(config.diaChi),
      dangChay: Boolean(active),
      trongKhungGio: inIndexWindow(new Date(), config.gioChay),
      moHinh: config.moHinh,
      viec: { cho: count('CHO'), dangChay: count('DANG_CHAY'), xong: count('XONG'), loi: count('LOI') },
      soDoan: segments,
      soDoanTheoLoai: Object.fromEntries(byKind.map((row) => [row.kind, row._count._all])),
      lapBu: backfill?.value ?? null,
      loiGanNhat: errors.map((row) => ({ tepId: row.attachmentId, tenTep: row.attachment.fileName, loi: row.error, luc: row.finishedAt })),
      thongBao: active ? null : 'Tìm theo nghĩa chưa chạy: chưa bật, chưa cài tiến trình mô hình trên máy chủ, hoặc chức năng AI đang tắt. Tìm toàn văn vẫn chạy bình thường.',
    };
  }

  /** Xếp việc cho tệp còn thiếu và chạy ngay tối đa 5 việc (vẫn theo khung giờ cấu hình). */
  @Post('kho-ho-so/tim-theo-nghia/chay')
  async run(@CurrentUser() me: UserContext) {
    requirePermission(me, 'KHO_HO_SO_CAU_HINH', null);
    const active = await activeEmbeddingProvider(this.prisma);
    if (!active) return { xepViec: 0, daChay: 0, thongBao: 'Tìm theo nghĩa chưa chạy: chưa bật hoặc chưa cài tiến trình mô hình trên máy chủ.' };
    await requeueFailedOnce(this.prisma);
    const queued = await enqueueMissingEmbeddings(this.prisma);
    const summary = await runEmbeddingQueue(this.prisma, new Date());
    return { xepViec: queued, daChay: summary.processed, xong: summary.done, loi: summary.failed, thuLai: summary.retried, thongBao: null };
  }
}
