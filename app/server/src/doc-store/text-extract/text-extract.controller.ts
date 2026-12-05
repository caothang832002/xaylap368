// M28-6 (docs/61 mục 3.7, 4.7, 4.9; PL-15, PL-17, PL-18 — CHUA-DOI-CHIEU): API xem trạng thái trích chữ của tài liệu kho, chữ theo trang,
// bản nháp thông tin (số, ngày, trích yếu…) và ghi nhận kết quả người kiểm. Mọi đường dẫn đi qua quyền xem tài liệu ba lớp của kho
// (`documentVisibility`): người không xem được tài liệu thì không biết cả việc có chữ hay không (404). Tài khoản ngoài không dùng.
// Bản nháp KHÔNG tự điền vào tài liệu (TC-PL-015); ghi nhận người kiểm chỉ ghi `AiProposal.reviewed`, việc sửa tài liệu vẫn qua API sửa mô tả.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { CurrentUser } from '../../auth/auth.guard.js';
import { writeAudit } from '../../common/audit.js';
import { requirePermission } from '../../common/guards.js';
import { parseInput, zUuid } from '../../common/validation.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { documentVisibility } from '../access.js';
import { INFO_FIELD_NAMES } from './info-extract.js';
import { enqueueExtraction, enqueueMissingJobs, INFO_FEATURE, OCR_NOT_CONFIGURED, runExtractionQueue, storeOcrReader } from './service.js';

const DOCUMENT_MISSING = 'Không tìm thấy tài liệu.';
const NOT_FOR_EXTERNAL = 'Tài khoản ngoài không dùng phần chữ trích từ tài liệu kho.';

const ReviewInput = z
  .object({
    truong: z
      .partialRecord(
        z.enum(INFO_FIELD_NAMES),
        z.object({ giaTri: z.string().trim().max(2000).nullable(), chapNhan: z.boolean() }).strict(),
      )
      .refine((v) => Object.keys(v).length > 0, { message: 'Chưa có trường nào được kiểm.' }),
  })
  .strict();

@Controller()
export class TextExtractController {
  constructor(private readonly prisma: PrismaService) {}

  private async documentOr404(me: UserContext, id: string) {
    if (me.external) throw new ForbiddenException(NOT_FOR_EXTERNAL);
    if (!zUuid.safeParse(id).success) throw new NotFoundException(DOCUMENT_MISSING);
    const seen = await documentVisibility(this.prisma, me, id);
    if (!seen.visible) throw new NotFoundException(DOCUMENT_MISSING);
    const document = await this.prisma.projectDocument.findUnique({
      where: { id },
      select: { id: true, scope: true, projectId: true, orgUnitId: true, textStatus: true, versions: { orderBy: { versionNumber: 'desc' }, select: { id: true, versionNumber: true } } },
    });
    if (!document) throw new NotFoundException(DOCUMENT_MISSING);
    return document;
  }

  /** Tệp của các phiên bản (mới nhất trước). */
  private async attachmentsOf(versionIds: string[]) {
    if (!versionIds.length) return [];
    const rows = await this.prisma.attachment.findMany({
      where: { entityType: 'ProjectDocumentVersion', entityId: { in: versionIds } },
      select: { id: true, entityId: true, fileName: true },
    });
    return versionIds.flatMap((versionId) => rows.filter((row) => row.entityId === versionId));
  }

  private canEdit(me: UserContext, document: { scope: string; projectId: string | null }): boolean {
    if (document.scope === 'DU_AN') return can(me, 'HO_SO_DU_AN_SUA', document.projectId);
    return canAnywhere(me, 'KHO_HO_SO_SUA');
  }

  /** Trạng thái trích chữ, các trang có chữ và bản nháp thông tin mới nhất của tài liệu. */
  @Get('kho-ho-so/tai-lieu/:id/chu')
  async status(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const document = await this.documentOr404(me, id);
    const files = await this.attachmentsOf(document.versions.map((v) => v.id));
    const ids = files.map((f) => f.id);
    const [jobs, pages, proposal, reader] = await Promise.all([
      this.prisma.textExtractionJob.findMany({ where: { attachmentId: { in: ids } }, orderBy: { createdAt: 'desc' }, take: 20 }),
      this.prisma.fileTextPage.findMany({ where: { attachmentId: { in: ids } }, orderBy: [{ attachmentId: 'asc' }, { pageNumber: 'asc' }], select: { attachmentId: true, pageNumber: true, confidence: true, text: true } }),
      this.prisma.aiProposal.findFirst({
        where: { feature: INFO_FEATURE, output: { path: ['documentId'], equals: document.id } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, output: true, reviewed: true, reviewedAt: true, createdAt: true, external: true, providerCode: true },
      }),
      storeOcrReader(this.prisma),
    ]);
    return {
      trangThaiChu: document.textStatus,
      nhanDangChu: reader ? { sanSang: true, nhaCungCap: reader.code } : { sanSang: false, lyDo: OCR_NOT_CONFIGURED },
      viec: jobs.map((job) => ({
        id: job.id,
        tepId: job.attachmentId,
        tenTep: files.find((f) => f.id === job.attachmentId)?.fileName ?? null,
        cach: job.method,
        trangThai: job.status,
        soLanThu: job.attempts,
        loi: job.error,
        nhaCungCap: job.providerCode,
        goiRaNgoai: job.external,
        soTrang: job.pageCount,
        chayTu: job.runAfter,
        xongLuc: job.finishedAt,
      })),
      trang: pages.map((page) => ({ tepId: page.attachmentId, so: page.pageNumber, doTinCay: page.confidence, soKyTu: page.text.length })),
      banNhap: proposal
        ? { id: proposal.id, luc: proposal.createdAt, nhaCungCap: proposal.providerCode, goiRaNgoai: proposal.external, deXuat: proposal.output, nguoiKiem: proposal.reviewed, kiemLuc: proposal.reviewedAt }
        : null,
      luuY: 'Số, ngày, trích yếu chỉ là bản nháp để người kiểm đối chiếu; phần mềm không tự điền vào tài liệu.',
    };
  }

  /** Chữ một trang của phiên bản mới nhất có chữ (kèm khối chữ có tọa độ nếu là OCR). */
  @Get('kho-ho-so/tai-lieu/:id/chu/trang/:so')
  async page(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('so') so: string) {
    const document = await this.documentOr404(me, id);
    const number = Number.parseInt(so, 10);
    if (!Number.isInteger(number) || number < 1) throw new BadRequestException('Số trang không hợp lệ.');
    const files = await this.attachmentsOf(document.versions.map((v) => v.id));
    for (const file of files) {
      const row = await this.prisma.fileTextPage.findUnique({ where: { attachmentId_pageNumber: { attachmentId: file.id, pageNumber: number } } });
      if (row) return { tepId: file.id, tenTep: file.fileName, so: row.pageNumber, chu: row.text, doTinCay: row.confidence, khoiChu: row.blocks };
    }
    throw new NotFoundException('Không có chữ ở trang này.');
  }

  /** Xếp lại việc trích chữ cho tệp của phiên bản mới nhất (ví dụ sau khi cấu hình dịch vụ OCR). */
  @Post('kho-ho-so/tai-lieu/:id/chu/chay-lai')
  async rerun(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const document = await this.documentOr404(me, id);
    if (!this.canEdit(me, document)) throw new ForbiddenException('Bạn không có quyền sửa tài liệu này.');
    const files = await this.attachmentsOf(document.versions.map((v) => v.id));
    const target = files[0];
    if (!target) throw new BadRequestException('Tài liệu chưa có tệp.');
    const queued = await enqueueExtraction(this.prisma, target.id, me.userId);
    if (!queued) throw new BadRequestException('Loại tệp này không trích chữ được (chỉ PDF, Word .docx, Excel .xlsx và ảnh).');
    await writeAudit(this.prisma, { entityType: 'ProjectDocument', entityId: document.id, action: 'XEP_LAI_TRICH_CHU', projectId: document.projectId, userId: me.userId, after: { tepId: target.id, viecId: queued.id } });
    return { viecId: queued.id, moiTao: queued.created };
  }

  /**
   * Người kiểm chấp nhận hoặc sửa TỪNG trường của bản nháp: ghi vào `AiProposal.reviewed` (TC-PL-015). Không sửa tài liệu — người kiểm
   * áp các giá trị vào tài liệu bằng API sửa mô tả (đã có khóa khi ban hành).
   */
  @Put('kho-ho-so/tai-lieu/:id/chu/ban-nhap/:deXuatId/kiem')
  async review(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('deXuatId') proposalId: string, @Body() body: unknown) {
    const document = await this.documentOr404(me, id);
    if (!this.canEdit(me, document)) throw new ForbiddenException('Bạn không có quyền sửa tài liệu này.');
    const input = parseInput(ReviewInput, body);
    if (!zUuid.safeParse(proposalId).success) throw new NotFoundException('Không tìm thấy bản nháp.');
    const proposal = await this.prisma.aiProposal.findFirst({ where: { id: proposalId, feature: INFO_FEATURE, output: { path: ['documentId'], equals: document.id } } });
    if (!proposal) throw new NotFoundException('Không tìm thấy bản nháp.');
    const now = new Date();
    const reviewed = { truong: input.truong, nguoiKiemId: me.userId, luc: now.toISOString() };
    await this.prisma.$transaction(async (tx) => {
      await tx.aiProposal.update({ where: { id: proposal.id }, data: { reviewed: reviewed as unknown as Prisma.InputJsonValue, reviewedById: me.userId, reviewedAt: now } });
      await writeAudit(tx, {
        entityType: 'ProjectDocument', entityId: document.id, action: 'KIEM_BAN_NHAP_TRICH_CHU', projectId: document.projectId, userId: me.userId,
        after: { deXuatId: proposal.id, truong: Object.fromEntries(Object.entries(input.truong).map(([k, v]) => [k, { chapNhan: v.chapNhan, sua: v.giaTri }])) },
      });
    });
    return { deXuatId: proposal.id, nguoiKiem: reviewed };
  }

  /** Quản trị: quét tệp chưa có việc, xếp việc và chạy hàng đợi ngay (hàng đợi nền vẫn tự chạy mỗi 30 giây). */
  @Post('kho-ho-so/trich-chu/chay')
  async runNow(@CurrentUser() me: UserContext) {
    requirePermission(me, 'KHO_HO_SO_CAU_HINH', null);
    const queued = await enqueueMissingJobs(this.prisma);
    const summary = await runExtractionQueue(this.prisma, new Date());
    return { xepViecMoi: queued, ...summary };
  }
}
