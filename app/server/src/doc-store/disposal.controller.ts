// M28-2b (docs/61 mục 4.4, 4.10, 4.11; kiểm thử mục 7 số 9 — PL-73, PL-16 CHUA-DOI-CHIEU): hủy tài liệu kho hồ sơ hết hạn lưu trữ.
// - Đề nghị hủy: chọn nhiều tài liệu ĐẾN HẠN (DEN_HAN) cùng một phạm vi → đề nghị (loại chứng từ M14 `HUY_TAI_LIEU`, luồng mặc định
//   "trưởng đơn vị của người lập → ban giám đốc", sửa ở bảng hạn mức; chờ 368 chốt). Tài liệu chuyển DE_NGHI_HUY.
// - Chặn đề nghị: đang giữ hồ sơ (legalHold); tài liệu loại trừ (mục 4.4 gạch cuối): tài liệu ĐÃ BAN HÀNH của dự án khi dự án chưa kết thúc —
//   phần mềm chưa có mốc "dự án kết thúc" nên mọi tài liệu đã ban hành của nhánh dự án đều bị loại trừ (biên bản đã ký M3, ảnh chứng cứ M22-6
//   không phải tài liệu kho nên không vào được đề nghị).
// - Trả lại, hủy đề nghị: tài liệu về lại DEN_HAN (vẫn chờ xem xét, không bao giờ tự xóa).
// - Hủy tệp: chỉ sau khi đề nghị DA_DUYET, bắt buộc tệp biên bản hủy. Giữ bản ghi tài liệu, mô tả, mã băm, dòng Attachment và biên bản;
//   xóa tệp vật lý chỉ khi không còn dòng nào khác (chưa hủy) trỏ tới cùng tệp (lưu tệp một lần, docs/61 mục 3.3). Tài liệu → DA_HUY_TEP.
// - Mọi thao tác ghi writeAudit (mục 4.10). Không có quy tắc CHAN; thời hạn lưu là cấu hình để trống chờ đối chiếu.
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import type { DocInfo } from '../approvals/approval-doc-types.js';
import { cancelDocumentApproval, decideDocumentApproval, startDocumentApproval } from '../approvals/module-link.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { UploadedBlob } from '../dossiers/store-file.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { documentVisibility, loadDocAccess } from './access.js';
import { generalConfig } from './config.js';
import { assertAllowedFile } from './file-check.js';
import { canManageScope, decodeFileName, storeOnce } from './lifecycle.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const REQUEST_MISSING = 'Không tìm thấy đề nghị hủy.';
const NEED_MANAGE = 'Bạn không có quyền thực hiện thao tác này (cần quyền KHO_HO_SO_QUAN_LY).';
/** Giới hạn cứng của bộ nhận tệp biên bản; giới hạn thật theo cấu hình khoHoSo.kichThuocToiDaMb. */
const MINUTES_UPLOAD_LIMIT = 2048 * 1024 * 1024;
const MAX_DOCUMENTS = 500;

const CreateInput = z.object({
  taiLieuIds: z.array(zUuid).min(1, 'Chọn ít nhất một tài liệu.').max(MAX_DOCUMENTS, `Tối đa ${MAX_DOCUMENTS} tài liệu một đề nghị.`),
  lyDo: z.string().trim().min(1, 'Phải ghi lý do đề nghị hủy.').max(2000),
});
const DecideInput = z.object({ thayCho: zUuid.optional(), yKien: z.string().trim().max(1000).optional() });
const ReturnInput = z.object({ lyDo: z.string().trim().min(1, 'Trả lại phải ghi lý do.').max(1000), thayCho: zUuid.optional() });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Phải ghi lý do.').max(1000) });
const DestroyInput = z.object({ ghiChu: z.string().trim().max(1000).optional() });

type DocumentLite = { id: string; name: string; scope: 'CONG_TY' | 'DON_VI' | 'DU_AN'; projectId: string | null; orgUnitId: string | null; status: string; issuedAt: Date | null; legalHold: boolean; disposalStatus: string; retentionUntil: Date | null;
  /** M28-2c: ngày dự án kết thúc (Project.endedAt) — chỉ có nghĩa với phạm vi DU_AN. */
  projectEndedAt?: Date | null;
};

/**
 * Lý do một tài liệu KHÔNG được đưa vào đề nghị hủy (docs/61 mục 4.4); null = được.
 * Đang giữ hồ sơ; chưa đến hạn (chỉ tài liệu DEN_HAN); đã hủy tệp hoặc đang trong đề nghị khác; tài liệu loại trừ.
 */
export function disposalProblem(document: DocumentLite): string | null {
  if (document.legalHold) return 'đang giữ hồ sơ (tranh chấp, thanh tra)';
  if (document.disposalStatus === 'DE_NGHI_HUY') return 'đang nằm trong một đề nghị hủy khác';
  if (document.disposalStatus === 'DA_HUY_TEP') return 'tệp đã hủy';
  if (document.disposalStatus !== 'DEN_HAN') return 'chưa đến hạn lưu trữ';
  // Mục 4.4 gạch cuối: tài liệu đã ban hành của dự án chưa kết thúc (M28-2c: kết thúc = Project.endedAt có giá trị).
  if (document.scope === 'DU_AN' && document.issuedAt && !document.projectEndedAt) return 'tài liệu đã ban hành của dự án chưa kết thúc';
  return null;
}

/** Số đề nghị: HTL-<năm>-<số thứ tự 4 chữ số> theo năm lập. */
async function nextNumber(tx: Db, at: Date): Promise<string> {
  const prefix = `HTL-${at.getUTCFullYear()}-`;
  const last = await tx.documentDisposalRequest.findFirst({ where: { number: { startsWith: prefix } }, orderBy: { number: 'desc' }, select: { number: true } });
  const seq = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

type RequestRow = Prisma.DocumentDisposalRequestGetPayload<{ include: { items: true } }>;

@Controller()
export class DocDisposalController {
  private readonly logger = new Logger(DocDisposalController.name);

  constructor(private readonly prisma: PrismaService) {}

  private async requestOr404(me: UserContext, id: string): Promise<RequestRow> {
    if (!zUuid.safeParse(id).success || me.external) throw new NotFoundException(REQUEST_MISSING);
    const row = await this.prisma.documentDisposalRequest.findUnique({ where: { id }, include: { items: true } });
    if (!row) throw new NotFoundException(REQUEST_MISSING);
    // Người xem đề nghị: người quản lý kho của phạm vi, hoặc người đang được chờ duyệt (bộ luồng duyệt chung tự kiểm ở bước quyết định).
    if (!canManageScope(me, row) && !(await this.isApprover(me, row.id))) throw new NotFoundException(REQUEST_MISSING);
    return row;
  }

  /** Người đã hoặc đang nằm trong luồng duyệt của đề nghị (có bước duyệt, hoặc là người được chờ — kiểm ở bộ chung khi quyết định). */
  private async isApprover(me: UserContext, id: string): Promise<boolean> {
    const req = await this.prisma.approvalRequest.findFirst({ where: { docType: 'HUY_TAI_LIEU', docId: id }, orderBy: { round: 'desc' }, include: { steps: true } });
    if (!req) return false;
    if (req.steps.some((s) => s.userId === me.userId)) return true;
    const levels = (req.levels ?? []) as { cap: number; vaiTro: string[]; nguoiCuThe?: string[] }[];
    return levels.some((l) => (l.nguoiCuThe ?? []).includes(me.userId) || me.roles.some((r) => l.vaiTro.includes(r.role) && (r.projectId === null || r.projectId === req.projectId)));
  }

  private async view(row: RequestRow) {
    const documents = await this.prisma.projectDocument.findMany({
      where: { id: { in: row.items.map((item) => item.documentId) } },
      select: { id: true, name: true, documentNumber: true, retentionUntil: true, retentionGroup: true, disposalStatus: true, confidentiality: true, folder: { select: { name: true } } },
    });
    const byId = new Map(documents.map((d) => [d.id, d]));
    const approval = await this.prisma.approvalRequest.findFirst({ where: { docType: 'HUY_TAI_LIEU', docId: row.id }, orderBy: { round: 'desc' }, include: { steps: { orderBy: { decidedAt: 'asc' } } } });
    return {
      id: row.id,
      so: row.number,
      phamVi: row.scope,
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      lyDo: row.reason,
      trangThai: row.status,
      nguoiLapId: row.createdById,
      luc: row.createdAt,
      duyetLuc: row.approvedAt,
      lyDoTraLai: row.returnReason,
      lyDoHuy: row.cancelReason,
      coBienBan: Boolean(row.minutesAttachmentId),
      huyTepLuc: row.destroyedAt,
      nguoiHuyTepId: row.destroyedById,
      phienDuyet: approval ? { id: approval.id, lan: approval.round, trangThai: approval.status, capDangCho: approval.currentLevel, buoc: approval.steps.map((s) => ({ cap: s.level, quyetDinh: s.decision, nguoiId: s.userId, thayCho: s.onBehalfOfId, yKien: s.comment, luc: s.decidedAt })) } : null,
      taiLieu: row.items.map((item) => {
        const d = byId.get(item.documentId);
        // Tài liệu MAT: người quản lý kho thấy mã, không thấy tên khi không xem được — ở đây chỉ người quản lý kho mở, giữ tên như danh sách Đến hạn.
        return { id: item.documentId, ten: d?.name ?? null, soVanBan: d?.documentNumber ?? null, thuMuc: d?.folder?.name ?? null, hanLuu: d?.retentionUntil ?? null, nhomThoiHan: d?.retentionGroup ?? null, trangThaiHuy: d?.disposalStatus ?? null, daXoaTep: item.fileRemoved };
      }),
    };
  }

  /** Thông tin chứng từ cho bộ luồng duyệt: kèm hồ sơ nhân viên của người lập để tìm trưởng đơn vị (bậc mặc định). */
  private async docInfo(row: { id: string; number: string; projectId: string | null; createdById: string }, count: number): Promise<DocInfo> {
    const employee = await this.prisma.employee.findFirst({ where: { userId: row.createdById, status: { not: 'DA_NGHI' } }, select: { id: true }, orderBy: { createdAt: 'asc' } });
    return { projectId: row.projectId, contractId: null, amount: null, days: null, creatorId: row.createdById, title: `Đề nghị hủy tài liệu ${row.number} (${count} tài liệu)`, employeeId: employee?.id ?? null };
  }

  /** Danh sách đề nghị hủy người dùng quản lý được (mới nhất trước). */
  @Get('kho-ho-so/de-nghi-huy')
  async list(@CurrentUser() me: UserContext, @Query('trangThai') trangThai?: string) {
    if (me.external || (!canAnywhere(me, 'KHO_HO_SO_QUAN_LY') && !canAnywhere(me, 'HO_SO_DU_AN_QUAN_LY'))) throw new ForbiddenException(NEED_MANAGE);
    const statuses = ['CHO_DUYET', 'DA_DUYET', 'TRA_LAI', 'HUY', 'DA_HUY_TEP'] as const;
    if (trangThai && !(statuses as readonly string[]).includes(trangThai)) throw new BadRequestException('Trạng thái không hợp lệ.');
    const rows = await this.prisma.documentDisposalRequest.findMany({
      where: trangThai ? { status: trangThai as (typeof statuses)[number] } : {},
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const mine = rows.filter((row) => canManageScope(me, row));
    return Promise.all(mine.map((row) => this.view(row)));
  }

  @Get('kho-ho-so/de-nghi-huy/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    return this.view(await this.requestOr404(me, id));
  }

  /**
   * Lập đề nghị hủy (docs/61 mục 4.4): mọi tài liệu cùng phạm vi (cùng dự án / đơn vị), người lập quản lý được kho của phạm vi đó và xem được
   * từng tài liệu. Tài liệu không hợp lệ → 400 kèm danh sách lý do, không lập gì. Trình luôn vào bộ luồng duyệt M14 (HUY_TAI_LIEU).
   */
  @Post('kho-ho-so/de-nghi-huy')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException(NEED_MANAGE);
    const input = parseInput(CreateInput, body);
    const ids = [...new Set(input.taiLieuIds)];
    const access = await loadDocAccess(this.prisma, me);
    const documents: DocumentLite[] = [];
    for (const id of ids) {
      if (!(await documentVisibility(this.prisma, me, id, access)).visible) throw new NotFoundException('Không tìm thấy tài liệu.');
      const row = await this.prisma.projectDocument.findUnique({
        where: { id },
        select: {
          id: true, name: true, scope: true, projectId: true, orgUnitId: true, status: true, issuedAt: true, legalHold: true, disposalStatus: true, retentionUntil: true,
          project: { select: { endedAt: true } },
        },
      });
      if (!row) throw new NotFoundException('Không tìm thấy tài liệu.');
      const { project, ...rest } = row;
      documents.push({ ...rest, projectEndedAt: project?.endedAt ?? null });
    }
    const first = documents[0]!;
    if (documents.some((d) => d.scope !== first.scope || d.projectId !== first.projectId || d.orgUnitId !== first.orgUnitId)) {
      throw new BadRequestException('Mọi tài liệu trong một đề nghị hủy phải cùng phạm vi (cùng kho công ty, cùng đơn vị hoặc cùng dự án).');
    }
    if (!canManageScope(me, first)) throw new ForbiddenException(NEED_MANAGE);
    const problems = documents.flatMap((d) => {
      const problem = disposalProblem(d);
      return problem ? [{ taiLieuId: d.id, ten: d.name, lyDo: problem }] : [];
    });
    if (problems.length) {
      throw new BadRequestException({ statusCode: 400, message: `Có ${problems.length} tài liệu không đề nghị hủy được: ${problems.map((p) => `${p.ten} (${p.lyDo})`).join('; ')}.`, khongDuoc: problems });
    }
    const now = new Date();
    const created = await this.prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, now);
      const row = await tx.documentDisposalRequest.create({
        data: {
          number, scope: first.scope, projectId: first.projectId, orgUnitId: first.orgUnitId, reason: input.lyDo, status: 'CHO_DUYET', createdById: me.userId,
          items: { create: documents.map((d) => ({ documentId: d.id })) },
        },
      });
      // Chuyển DE_NGHI_HUY có điều kiện: tài liệu vừa bị đặt giữ hoặc đưa vào đề nghị khác thì dừng cả đề nghị.
      const moved = await tx.projectDocument.updateMany({ where: { id: { in: documents.map((d) => d.id) }, disposalStatus: 'DEN_HAN', legalHold: false }, data: { disposalStatus: 'DE_NGHI_HUY' } });
      if (moved.count !== documents.length) throw new ConflictException('Có tài liệu vừa đổi trạng thái (giữ hồ sơ hoặc đề nghị khác) — tải lại rồi lập lại.');
      for (const d of documents) {
        await writeAudit(tx, { entityType: 'ProjectDocument', entityId: d.id, action: 'DE_NGHI_HUY', projectId: d.projectId, userId: me.userId, before: { trangThaiHuy: d.disposalStatus }, after: { trangThaiHuy: 'DE_NGHI_HUY', deNghi: number } });
      }
      await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'LAP_VA_TRINH', projectId: row.projectId, userId: me.userId, after: { so: number, soTaiLieu: documents.length, lyDo: input.lyDo } });
      const submitted = await startDocumentApproval(tx, this.prisma, me, 'HUY_TAI_LIEU', row.id, await this.docInfo(row, documents.length));
      return { id: row.id, canhBao: submitted.canhBao as string[] };
    });
    const view = await this.view(await this.requestOr404(me, created.id));
    return { ...view, canhBao: created.canhBao };
  }

  /** Trả các tài liệu của đề nghị về DEN_HAN (trả lại, hủy đề nghị) — chỉ tài liệu còn DE_NGHI_HUY. */
  private async releaseDocuments(tx: Db, me: UserContext, row: RequestRow, action: string): Promise<void> {
    const ids = row.items.map((item) => item.documentId);
    await tx.projectDocument.updateMany({ where: { id: { in: ids }, disposalStatus: 'DE_NGHI_HUY' }, data: { disposalStatus: 'DEN_HAN' } });
    for (const id of ids) {
      await writeAudit(tx, { entityType: 'ProjectDocument', entityId: id, action, projectId: row.projectId, userId: me.userId, before: { trangThaiHuy: 'DE_NGHI_HUY' }, after: { trangThaiHuy: 'DEN_HAN', deNghi: row.number } });
    }
  }

  private legacy(row: RequestRow, info: DocInfo) {
    return { info, submittedById: row.createdById, submittedAt: row.createdAt };
  }

  /** Duyệt cấp đang chờ (bộ luồng duyệt chung kiểm ai duyệt được, người lập không tự duyệt). Duyệt xong mọi cấp → DA_DUYET. */
  @Post('kho-ho-so/de-nghi-huy/:id/duyet')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(DecideInput, body ?? {});
    const row = await this.requestOr404(me, id);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Đề nghị không ở trạng thái chờ duyệt.');
    const info = await this.docInfo(row, row.items.length);
    await this.prisma.$transaction(async (tx) => {
      const result = await decideDocumentApproval(tx, this.prisma, me, 'HUY_TAI_LIEU', row.id, { decision: 'DUYET', comment: input.yKien ?? null, onBehalfOfId: input.thayCho ?? null, legacy: this.legacy(row, info) });
      if (result.status !== 'DA_DUYET') {
        await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'DUYET_CAP', projectId: row.projectId, userId: me.userId, after: { phienDuyet: result.requestId, capDangCho: result.currentLevel } });
        return;
      }
      const changed = await tx.documentDisposalRequest.updateMany({ where: { id: row.id, status: 'CHO_DUYET' }, data: { status: 'DA_DUYET', approvedAt: new Date() } });
      if (changed.count !== 1) throw new ConflictException('Đề nghị vừa được người khác xử lý. Hãy tải lại.');
      await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'DUYET', projectId: row.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'DA_DUYET', phienDuyet: result.requestId } });
    });
    return this.view(await this.requestOr404(me, id));
  }

  @Post('kho-ho-so/de-nghi-huy/:id/tra-lai')
  async returnBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ReturnInput, body);
    const row = await this.requestOr404(me, id);
    if (row.status !== 'CHO_DUYET') throw new ConflictException('Chỉ trả lại được đề nghị đang chờ duyệt.');
    const info = await this.docInfo(row, row.items.length);
    await this.prisma.$transaction(async (tx) => {
      await decideDocumentApproval(tx, this.prisma, me, 'HUY_TAI_LIEU', row.id, { decision: 'TRA_LAI', comment: input.lyDo, onBehalfOfId: input.thayCho ?? null, legacy: this.legacy(row, info) });
      const changed = await tx.documentDisposalRequest.updateMany({ where: { id: row.id, status: 'CHO_DUYET' }, data: { status: 'TRA_LAI', returnReason: input.lyDo } });
      if (changed.count !== 1) throw new ConflictException('Đề nghị vừa được người khác xử lý. Hãy tải lại.');
      await this.releaseDocuments(tx, me, row, 'TRA_LAI_DE_NGHI_HUY');
      await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'TRA_LAI', projectId: row.projectId, userId: me.userId, after: { lyDo: input.lyDo } });
    });
    return this.view(await this.requestOr404(me, id));
  }

  /** Hủy đề nghị (lập nhầm) khi đang chờ duyệt hoặc đã duyệt mà chưa hủy tệp: người quản lý kho của phạm vi. Tài liệu về DEN_HAN. */
  @Post('kho-ho-so/de-nghi-huy/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const input = parseInput(ReasonInput, body);
    const row = await this.requestOr404(me, id);
    if (!canManageScope(me, row)) throw new ForbiddenException(NEED_MANAGE);
    if (row.status !== 'CHO_DUYET' && row.status !== 'DA_DUYET') throw new ConflictException('Chỉ hủy được đề nghị đang chờ duyệt hoặc đã duyệt mà chưa hủy tệp.');
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.documentDisposalRequest.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'HUY', cancelReason: input.lyDo } });
      if (changed.count !== 1) throw new ConflictException('Đề nghị vừa được người khác xử lý. Hãy tải lại.');
      if (row.status === 'CHO_DUYET') await cancelDocumentApproval(tx, me, 'HUY_TAI_LIEU', row.id, input.lyDo);
      await this.releaseDocuments(tx, me, row, 'HUY_DE_NGHI_HUY');
      await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'HUY', projectId: row.projectId, userId: me.userId, after: { lyDo: input.lyDo } });
    });
    return this.view(await this.requestOr404(me, id));
  }

  /**
   * Hủy tệp (docs/61 mục 4.4): chỉ đề nghị DA_DUYET, người quản lý kho của phạm vi, bắt buộc tệp biên bản hủy (trường "tep", kiểm loại
   * tệp như kho). Tài liệu đang bị giữ hồ sơ (đặt sau khi duyệt) → chặn cả lần hủy. Giữ bản ghi, mô tả, mã băm; tệp vật lý chỉ xóa khi không
   * còn dòng Attachment nào khác (của tài liệu chưa hủy, hoặc của phân hệ khác) trỏ tới.
   */
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MINUTES_UPLOAD_LIMIT } }))
  @Post('kho-ho-so/de-nghi-huy/:id/huy-tep')
  async destroy(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined, @Body() body: unknown) {
    const input = parseInput(DestroyInput, body ?? {});
    const row = await this.requestOr404(me, id);
    if (!canManageScope(me, row)) throw new ForbiddenException(NEED_MANAGE);
    if (row.status !== 'DA_DUYET') throw new ConflictException(row.status === 'DA_HUY_TEP' ? 'Đề nghị đã hủy tệp.' : 'Chỉ hủy tệp sau khi đề nghị đã được duyệt xong.');
    if (!file?.buffer?.length) throw new BadRequestException('Phải kèm tệp biên bản hủy (trường "tep").');
    assertAllowedFile(decodeFileName(file), file.buffer, await generalConfig(this.prisma));
    const ids = row.items.map((item) => item.documentId);
    const held = await this.prisma.projectDocument.findMany({ where: { id: { in: ids }, legalHold: true }, select: { name: true } });
    if (held.length) throw new ConflictException(`Có tài liệu đang giữ hồ sơ, không hủy tệp được: ${held.map((d) => d.name).join('; ')}. Gỡ giữ hồ sơ hoặc hủy đề nghị.`);
    const versions = await this.prisma.projectDocumentVersion.findMany({ where: { documentId: { in: ids } }, select: { id: true, documentId: true } });
    const versionIds = new Set(versions.map((v) => v.id));
    const files = versionIds.size
      ? await this.prisma.attachment.findMany({ where: { entityType: 'ProjectDocumentVersion', entityId: { in: [...versionIds] } }, select: { id: true, entityId: true, storageKey: true } })
      : [];
    const hash = sha256(file.buffer);
    const stored = await storeOnce(this.prisma, file, hash);
    const now = new Date();
    const removable = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.documentDisposalRequest.updateMany({ where: { id: row.id, status: 'DA_DUYET' }, data: { status: 'DA_HUY_TEP', destroyedAt: now, destroyedById: me.userId } });
      if (changed.count !== 1) throw new ConflictException('Đề nghị vừa được người khác xử lý. Hãy tải lại.');
      const minutes = await tx.attachment.create({
        data: { projectId: row.projectId, entityType: 'DocumentDisposalRequest', entityId: row.id, fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size, sha256: stored.hash, storageKey: stored.storageKey, uploadedById: me.userId },
      });
      await tx.documentDisposalRequest.update({ where: { id: row.id }, data: { minutesAttachmentId: minutes.id } });
      const moved = await tx.projectDocument.updateMany({ where: { id: { in: ids }, disposalStatus: 'DE_NGHI_HUY', legalHold: false }, data: { disposalStatus: 'DA_HUY_TEP' } });
      if (moved.count !== ids.length) throw new ConflictException('Có tài liệu vừa đổi trạng thái — tải lại.');
      // M28-6: tài liệu đã hủy tệp thì chữ trích từ tệp cũng bỏ (không còn tìm thấy nội dung của tệp đã hủy); dòng việc trích chữ giữ làm vết.
      if (files.length) await tx.fileTextPage.deleteMany({ where: { attachmentId: { in: files.map((f) => f.id) } } });
      // Tệp vật lý còn chỗ khác trỏ tới? (sau khi các tài liệu của đề nghị đã chuyển DA_HUY_TEP trong cùng giao dịch)
      const keys = [...new Set(files.map((f) => f.storageKey))];
      const removableKeys: string[] = [];
      for (const key of keys) {
        const refs = await tx.attachment.findMany({ where: { storageKey: key }, select: { entityType: true, entityId: true } });
        let live = false;
        for (const ref of refs) {
          if (ref.entityType !== 'ProjectDocumentVersion') { live = true; break; }
          const version = await tx.projectDocumentVersion.findUnique({ where: { id: ref.entityId }, select: { document: { select: { disposalStatus: true } } } });
          if (version && version.document.disposalStatus !== 'DA_HUY_TEP') { live = true; break; }
        }
        if (!live) removableKeys.push(key);
      }
      const removedSet = new Set(removableKeys);
      for (const item of row.items) {
        const docVersionIds = new Set(versions.filter((v) => v.documentId === item.documentId).map((v) => v.id));
        const docKeys = files.filter((f) => docVersionIds.has(f.entityId)).map((f) => f.storageKey);
        await tx.documentDisposalItem.update({ where: { id: item.id }, data: { fileRemoved: docKeys.length > 0 && docKeys.every((k) => removedSet.has(k)) } });
        await writeAudit(tx, {
          entityType: 'ProjectDocument', entityId: item.documentId, action: 'HUY_TEP', projectId: row.projectId, userId: me.userId,
          before: { trangThaiHuy: 'DE_NGHI_HUY' }, after: { trangThaiHuy: 'DA_HUY_TEP', deNghi: row.number, bienBanId: minutes.id, xoaTepVatLy: docKeys.filter((k) => removedSet.has(k)).length, giuTepDungChung: docKeys.filter((k) => !removedSet.has(k)).length },
        });
      }
      await writeAudit(tx, { entityType: 'DocumentDisposalRequest', entityId: row.id, action: 'HUY_TEP', projectId: row.projectId, userId: me.userId, after: { bienBanId: minutes.id, sha256BienBan: stored.hash, soTepXoa: removableKeys.length, ghiChu: input.ghiChu ?? null } });
      return removableKeys;
    });
    // Xóa tệp vật lý sau khi giao dịch đã ghi. Lỗi xóa (tệp đã mất) chỉ ghi nhật ký máy chủ; bản ghi vẫn DA_HUY_TEP.
    for (const key of removable) {
      if (key === stored.storageKey) continue;
      await unlink(join(uploadDir(), key)).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') this.logger.error(`Hủy tệp kho hồ sơ ${key}: ${String(e)}`);
      });
    }
    return this.view(await this.requestOr404(me, id));
  }

  /** Tải biên bản hủy (người quản lý kho của phạm vi). Kiểm lại mã băm. */
  @Get('kho-ho-so/de-nghi-huy/:id/bien-ban')
  async minutes(@CurrentUser() me: UserContext, @Param('id') id: string): Promise<StreamableFile> {
    const row = await this.requestOr404(me, id);
    if (!canManageScope(me, row)) throw new ForbiddenException(NEED_MANAGE);
    if (!row.minutesAttachmentId) throw new NotFoundException('Đề nghị chưa có biên bản hủy.');
    const file = await this.prisma.attachment.findUnique({ where: { id: row.minutesAttachmentId } });
    if (!file) throw new NotFoundException('Không tìm thấy tệp.');
    const bytes = await readFile(join(uploadDir(), file.storageKey)).catch(() => null);
    if (!bytes || sha256(bytes) !== file.sha256) throw new ConflictException('Tệp biên bản không khớp mã băm (lỗi toàn vẹn) — báo quản trị.');
    return new StreamableFile(bytes, { type: file.mimeType, disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}` });
  }
}
