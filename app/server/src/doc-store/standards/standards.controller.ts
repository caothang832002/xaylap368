// AI-1 (docs/75; PL-18 — CHUA-DOI-CHIEU): kho Văn bản kỹ thuật và hỏi đáp tiêu chuẩn theo văn bản gốc.
// - Văn bản là tài liệu kho hồ sơ CÔNG TY (M28, phạm vi CONG_TY) do 368 tự tải; kho mã không chứa văn bản nào. Khai báo số hiệu, tên,
//   năm, loại, hiệu lực (còn hiệu lực, hết hiệu lực, bị thay thế bởi …) cần KHO_HO_SO_SUA và phải xem được tài liệu đó.
// - Tách điều, khoản (hoặc mục) theo trang từ chữ đã trích của phiên bản mới nhất (FileTextPage, M28-6: PDF có lớp chữ; bản quét qua OCR
//   tại chỗ khi đã cấu hình). Tệp chưa trích chữ xong thì chưa tách, bấm "Tách lại" sau.
// - Hỏi đáp CHỈ trả đoạn trích nguyên văn từ văn bản còn hiệu lực trong kho mà người hỏi xem được (ba lớp quyền src/doc-store/access.ts),
//   mỗi đoạn kèm số hiệu, điều, khoản, trang. Không có thì trả "Chưa có văn bản trong kho cho câu hỏi này", không trả lời từ hiểu biết chung.
//   Văn bản hết hiệu lực, bị thay thế chỉ được trích khi người hỏi chọn. Bản mặc định không gọi mô hình ngôn ngữ ngoài.
// - Mỗi câu hỏi ghi TechnicalStandardQuery (câu hỏi, các đoạn đã trích); khai báo, sửa hiệu lực ghi AuditLog.
// - Tài khoản ngoài: đóng theo mặc định (không gắn @ExternalAllowed).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../../access/user-context.js';
import { CurrentUser } from '../../auth/auth.guard.js';
import { writeAudit } from '../../common/audit.js';
import { parseInput, zUuid } from '../../common/validation.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { TechStandardValidity } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { foldersOfScope, loadDocAccess, visibleDocumentsWhere } from '../access.js';
import { foldVietnamese } from '../text-extract/extractors.js';
import {
  citationLabel,
  detectSplitStyle,
  minimumMatches,
  NO_DOCUMENT_ANSWER,
  questionTerms,
  scoreClause,
  splitClauses,
  verbatimExcerpt,
  VERBATIM_PROVIDER,
} from './clauses.js';

export const STANDARD_QA_FEATURE = 'VAN_BAN_KY_THUAT_HOI_DAP';
export const STANDARD_KINDS = ['TCVN', 'QCVN', 'DINH_MUC', 'CHI_DAN_KY_THUAT', 'KHAC'] as const;
export const STANDARD_KIND_LABELS: Record<(typeof STANDARD_KINDS)[number], string> = {
  TCVN: 'Tiêu chuẩn quốc gia',
  QCVN: 'Quy chuẩn kỹ thuật quốc gia',
  DINH_MUC: 'Định mức',
  CHI_DAN_KY_THUAT: 'Chỉ dẫn kỹ thuật',
  KHAC: 'Khác',
};
export const VALIDITIES = ['CON_HIEU_LUC', 'HET_HIEU_LUC', 'BI_THAY_THE'] as const;
export const VALIDITY_LABELS: Record<TechStandardValidity, string> = {
  CON_HIEU_LUC: 'Còn hiệu lực',
  HET_HIEU_LUC: 'Hết hiệu lực',
  BI_THAY_THE: 'Bị thay thế',
};
const MAX_CANDIDATES = 3000;
const DEFAULT_RESULTS = 8;
const MAX_RESULTS = 20;

const currentYear = new Date().getFullYear();
const StandardFields = {
  soHieu: z.string().trim().min(1, 'Nhập số hiệu văn bản.').max(100),
  ten: z.string().trim().min(1, 'Nhập tên văn bản.').max(500),
  nam: z.number().int().min(1900).max(currentYear + 1).nullable().optional(),
  loai: z.enum(STANDARD_KINDS, { message: 'Loại văn bản không hợp lệ.' }),
  hieuLuc: z.enum(VALIDITIES, { message: 'Hiệu lực không hợp lệ.' }),
  thayBoi: z.string().trim().max(100).nullable().optional(),
};
const CreateInput = z.object({ taiLieuId: zUuid, ...StandardFields, hieuLuc: StandardFields.hieuLuc.default('CON_HIEU_LUC') });
const UpdateInput = z.object({
  soHieu: StandardFields.soHieu.optional(),
  ten: StandardFields.ten.optional(),
  nam: StandardFields.nam,
  loai: StandardFields.loai.optional(),
  hieuLuc: StandardFields.hieuLuc.optional(),
  thayBoi: StandardFields.thayBoi,
});
const AskInput = z.object({
  cauHoi: z.string().trim().min(3, 'Nhập câu hỏi.').max(1000, 'Câu hỏi tối đa 1000 ký tự.'),
  gomHetHieuLuc: z.boolean().optional().default(false),
  soDoan: z.number().int().min(1).max(MAX_RESULTS).optional().default(DEFAULT_RESULTS),
});

type StandardRow = Prisma.TechnicalStandardGetPayload<object>;

function standardView(row: StandardRow, documentName: string | null) {
  return {
    id: row.id,
    taiLieuId: row.documentId,
    tenTaiLieu: documentName,
    soHieu: row.code,
    ten: row.title,
    nam: row.year,
    loai: row.kind,
    loaiNhan: STANDARD_KIND_LABELS[row.kind as keyof typeof STANDARD_KIND_LABELS] ?? row.kind,
    hieuLuc: row.validity,
    hieuLucNhan: VALIDITY_LABELS[row.validity],
    thayBoi: row.replacedBy,
    cachTach: row.splitStyle,
    phienBanDaTachId: row.splitVersionId,
    tachLuc: row.splitAt,
    soDoan: row.clauseCount,
    capNhatLuc: row.updatedAt,
  };
}

function validityProblem(validity: TechStandardValidity, replacedBy: string | null | undefined): string | null {
  if (validity === 'BI_THAY_THE' && !replacedBy) return 'Văn bản bị thay thế: ghi số hiệu văn bản thay thế.';
  return null;
}

@Controller()
export class TechnicalStandardsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Mã tài liệu kho công ty mà người dùng xem được, trong tập cho trước. */
  private async visibleDocumentIds(me: UserContext, documentIds: readonly string[]): Promise<Set<string>> {
    if (me.external || !documentIds.length) return new Set();
    const access = await loadDocAccess(this.prisma, me);
    const folders = await foldersOfScope(this.prisma, 'CONG_TY', {});
    const rows = await this.prisma.projectDocument.findMany({
      where: { AND: [{ id: { in: [...documentIds] }, scope: 'CONG_TY' }, visibleDocumentsWhere(access, folders)] },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }

  private requireEditor(me: UserContext): void {
    if (me.external || !canAnywhere(me, 'KHO_HO_SO_SUA')) {
      throw new ForbiddenException('Bạn không có quyền khai báo văn bản kỹ thuật (cần quyền KHO_HO_SO_SUA).');
    }
  }

  private async loadVisible(me: UserContext, id: string): Promise<StandardRow> {
    const row = await this.prisma.technicalStandard.findUnique({ where: { id: parseInput(zUuid, id) } });
    if (!row || !(await this.visibleDocumentIds(me, [row.documentId])).has(row.documentId)) throw new NotFoundException('Không tìm thấy văn bản kỹ thuật.');
    return row;
  }

  /** Tách điều khoản từ chữ đã trích của phiên bản mới nhất. Tệp chưa có chữ thì giữ nguyên và trả lý do. */
  private async split(standardId: string, documentId: string): Promise<{ soDoan: number; thongBao: string | null }> {
    const version = await this.prisma.projectDocumentVersion.findFirst({ where: { documentId }, orderBy: { versionNumber: 'desc' }, select: { id: true } });
    if (!version) return { soDoan: 0, thongBao: 'Tài liệu chưa có tệp.' };
    const file = await this.prisma.attachment.findFirst({ where: { entityType: 'ProjectDocumentVersion', entityId: version.id }, select: { id: true } });
    const pages = file
      ? await this.prisma.fileTextPage.findMany({ where: { attachmentId: file.id }, orderBy: { pageNumber: 'asc' }, select: { pageNumber: true, text: true } })
      : [];
    if (!pages.some((page) => page.text.trim())) {
      return { soDoan: 0, thongBao: 'Tệp chưa trích chữ xong (hoặc là bản quét chưa nhận dạng chữ) nên chưa tách được điều khoản. Bấm "Tách lại" sau khi trích chữ xong.' };
    }
    const style = detectSplitStyle(pages);
    const pieces = splitClauses(pages, style);
    await this.prisma.$transaction(async (tx) => {
      await tx.technicalStandardClause.deleteMany({ where: { standardId } });
      if (pieces.length) {
        await tx.technicalStandardClause.createMany({
          data: pieces.map((piece, index) => ({
            standardId, seq: index + 1, article: piece.article, clause: piece.clause, heading: piece.heading, pageNumber: piece.pageNumber,
            text: piece.text, textFolded: foldVietnamese(`${piece.heading ?? ''}\n${piece.text}`),
          })),
        });
      }
      await tx.technicalStandard.update({
        where: { id: standardId },
        data: { splitStyle: style, splitVersionId: version.id, splitAt: new Date(), clauseCount: pieces.length },
      });
    });
    return { soDoan: pieces.length, thongBao: null };
  }

  @Get('van-ban-ky-thuat')
  async list(@CurrentUser() me: UserContext, @Query('hieuLuc') validity?: string) {
    const where: Prisma.TechnicalStandardWhereInput = VALIDITIES.includes(validity as TechStandardValidity) ? { validity: validity as TechStandardValidity } : {};
    const rows = await this.prisma.technicalStandard.findMany({ where, orderBy: [{ code: 'asc' }] });
    const visible = await this.visibleDocumentIds(me, rows.map((row) => row.documentId));
    const shown = rows.filter((row) => visible.has(row.documentId));
    const names = new Map((await this.prisma.projectDocument.findMany({ where: { id: { in: shown.map((row) => row.documentId) } }, select: { id: true, name: true } })).map((d) => [d.id, d.name]));
    return shown.map((row) => standardView(row, names.get(row.documentId) ?? null));
  }

  @Get('van-ban-ky-thuat/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.loadVisible(me, id);
    const [document, clauses] = await Promise.all([
      this.prisma.projectDocument.findUnique({ where: { id: row.documentId }, select: { name: true } }),
      this.prisma.technicalStandardClause.findMany({ where: { standardId: row.id }, orderBy: { seq: 'asc' }, select: { seq: true, article: true, clause: true, heading: true, pageNumber: true } }),
    ]);
    // Mục lục: mỗi điều, khoản (mục) một dòng ở trang đầu tiên của nó.
    const seen = new Set<string>();
    const outline = [];
    for (const c of clauses) {
      const key = `${c.article ?? ''}|${c.clause ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      outline.push({ dieu: c.article, khoan: c.clause, tieuDe: c.heading, trang: c.pageNumber, viTri: citationLabel(row.splitStyle, c.article, c.clause, c.pageNumber) });
    }
    return { ...standardView(row, document?.name ?? null), mucLuc: outline };
  }

  @Post('van-ban-ky-thuat')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireEditor(me);
    const input = parseInput(CreateInput, body);
    const problem = validityProblem(input.hieuLuc, input.thayBoi);
    if (problem) throw new BadRequestException(problem);
    const document = await this.prisma.projectDocument.findUnique({
      where: { id: input.taiLieuId },
      select: { id: true, scope: true, status: true, disposalStatus: true, name: true },
    });
    if (!document || !(await this.visibleDocumentIds(me, [document.id])).has(document.id)) throw new NotFoundException('Không tìm thấy tài liệu trong kho hồ sơ công ty.');
    if (document.scope !== 'CONG_TY') throw new BadRequestException('Văn bản kỹ thuật phải là tài liệu của kho hồ sơ công ty.');
    if (document.status === 'HUY' || document.disposalStatus === 'DA_HUY_TEP') throw new BadRequestException('Tài liệu đã hủy, không khai báo được.');
    if (await this.prisma.technicalStandard.findUnique({ where: { documentId: document.id }, select: { id: true } })) {
      throw new ConflictException('Tài liệu này đã được khai báo là văn bản kỹ thuật.');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.technicalStandard.create({
        data: {
          documentId: document.id, code: input.soHieu, title: input.ten, year: input.nam ?? null, kind: input.loai, validity: input.hieuLuc,
          replacedBy: input.thayBoi || null, createdById: me.userId,
        },
      });
      await writeAudit(tx, {
        entityType: 'TechnicalStandard', entityId: created.id, action: 'KHAI_BAO_VAN_BAN_KY_THUAT', projectId: null, userId: me.userId,
        after: { taiLieuId: document.id, soHieu: input.soHieu, ten: input.ten, nam: input.nam ?? null, loai: input.loai, hieuLuc: input.hieuLuc, thayBoi: input.thayBoi || null },
      });
      return created;
    });
    const result = await this.split(row.id, row.documentId);
    const fresh = await this.prisma.technicalStandard.findUniqueOrThrow({ where: { id: row.id } });
    return { ...standardView(fresh, document.name), thongBao: result.thongBao };
  }

  @Patch('van-ban-ky-thuat/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireEditor(me);
    const row = await this.loadVisible(me, id);
    const input = parseInput(UpdateInput, body ?? {});
    const validity = input.hieuLuc ?? row.validity;
    const replacedBy = input.thayBoi !== undefined ? input.thayBoi || null : row.replacedBy;
    const problem = validityProblem(validity, replacedBy);
    if (problem) throw new BadRequestException(problem);
    const data: Prisma.TechnicalStandardUpdateInput = {
      ...(input.soHieu !== undefined ? { code: input.soHieu } : {}),
      ...(input.ten !== undefined ? { title: input.ten } : {}),
      ...(input.nam !== undefined ? { year: input.nam } : {}),
      ...(input.loai !== undefined ? { kind: input.loai } : {}),
      validity,
      replacedBy,
      updatedById: me.userId,
    };
    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.technicalStandard.update({ where: { id: row.id }, data });
      await writeAudit(tx, {
        entityType: 'TechnicalStandard', entityId: row.id, action: 'SUA_VAN_BAN_KY_THUAT', projectId: null, userId: me.userId,
        before: { soHieu: row.code, ten: row.title, nam: row.year, loai: row.kind, hieuLuc: row.validity, thayBoi: row.replacedBy },
        after: { soHieu: next.code, ten: next.title, nam: next.year, loai: next.kind, hieuLuc: next.validity, thayBoi: next.replacedBy },
      });
      return next;
    });
    const document = await this.prisma.projectDocument.findUnique({ where: { id: row.documentId }, select: { name: true } });
    return standardView(updated, document?.name ?? null);
  }

  /** Tách lại điều khoản (sau khi trích chữ xong, hoặc khi tài liệu có phiên bản mới). */
  @Post('van-ban-ky-thuat/:id/tach')
  @HttpCode(200)
  async resplit(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireEditor(me);
    const row = await this.loadVisible(me, id);
    const result = await this.split(row.id, row.documentId);
    await writeAudit(this.prisma, {
      entityType: 'TechnicalStandard', entityId: row.id, action: 'TACH_DIEU_KHOAN', projectId: null, userId: me.userId,
      after: { soDoan: result.soDoan, thongBao: result.thongBao },
    });
    const fresh = await this.prisma.technicalStandard.findUniqueOrThrow({ where: { id: row.id } });
    const document = await this.prisma.projectDocument.findUnique({ where: { id: row.documentId }, select: { name: true } });
    return { ...standardView(fresh, document?.name ?? null), thongBao: result.thongBao };
  }

  /**
   * Hỏi đáp tiêu chuẩn: chỉ trả đoạn trích nguyên văn, xếp theo độ khớp, từ văn bản người hỏi xem được và còn hiệu lực (trừ khi chọn gồm
   * văn bản hết hiệu lực). Không có đoạn nào đủ khớp thì trả NO_DOCUMENT_ANSWER. Mọi câu hỏi đều ghi vết.
   */
  @Post('van-ban-ky-thuat/hoi-dap')
  @HttpCode(200)
  async ask(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng được hỏi đáp tiêu chuẩn.');
    const input = parseInput(AskInput, body ?? {});
    const registration = await this.prisma.aiFunctionRegistration.findUnique({ where: { code: STANDARD_QA_FEATURE }, select: { enabled: true } });
    if (registration && !registration.enabled) throw new ConflictException('Chức năng hỏi đáp tiêu chuẩn đang tắt (quản trị bật lại ở sổ đăng ký chức năng AI).');

    const terms = questionTerms(input.cauHoi);
    const standards = await this.prisma.technicalStandard.findMany({
      where: input.gomHetHieuLuc ? {} : { validity: 'CON_HIEU_LUC' },
      select: { id: true, documentId: true, code: true, title: true, year: true, validity: true, replacedBy: true, splitStyle: true, splitVersionId: true },
    });
    const visible = await this.visibleDocumentIds(me, standards.map((s) => s.documentId));
    const allowed = standards.filter((s) => visible.has(s.documentId));
    const byId = new Map(allowed.map((s) => [s.id, s]));

    let ranked: { clause: { id: string; standardId: string; seq: number; article: string | null; clause: string | null; heading: string | null; pageNumber: number; text: string }; score: number }[] = [];
    if (terms.length && allowed.length) {
      const candidates = await this.prisma.technicalStandardClause.findMany({
        where: { standardId: { in: allowed.map((s) => s.id) }, OR: terms.map((term) => ({ textFolded: { contains: term } })) },
        select: { id: true, standardId: true, seq: true, article: true, clause: true, heading: true, pageNumber: true, text: true, textFolded: true },
        take: MAX_CANDIDATES,
      });
      const need = minimumMatches(terms.length);
      ranked = candidates
        .map((c) => ({ clause: c, ...scoreClause(terms, c.textFolded) }))
        .filter((r) => r.matched.length >= need)
        .sort((a, b) => b.score - a.score || byId.get(a.clause.standardId)!.code.localeCompare(byId.get(b.clause.standardId)!.code) || a.clause.seq - b.clause.seq)
        .slice(0, input.soDoan);
    }

    const excerpts = ranked.map(({ clause, score }) => {
      const standard = byId.get(clause.standardId)!;
      return {
        vanBanId: standard.id,
        taiLieuId: standard.documentId,
        phienBanId: standard.splitVersionId,
        soHieu: standard.code,
        ten: standard.title,
        nam: standard.year,
        hieuLuc: standard.validity,
        hieuLucNhan: VALIDITY_LABELS[standard.validity],
        thayBoi: standard.replacedBy,
        dieu: clause.article,
        khoan: clause.clause,
        tieuDe: clause.heading,
        trang: clause.pageNumber,
        viTri: citationLabel(standard.splitStyle, clause.article, clause.clause, clause.pageNumber),
        trichDan: verbatimExcerpt(clause.text, terms),
        diem: score,
      };
    });

    await this.prisma.technicalStandardQuery.create({
      data: {
        userId: me.userId, question: input.cauHoi, includeExpired: input.gomHetHieuLuc, provider: VERBATIM_PROVIDER, resultCount: excerpts.length,
        cited: excerpts.map((e) => ({ vanBanId: e.vanBanId, soHieu: e.soHieu, dieu: e.dieu, khoan: e.khoan, trang: e.trang })),
      },
    });

    if (!excerpts.length) return { cheDo: VERBATIM_PROVIDER, traLoi: NO_DOCUMENT_ANSWER, tuKhoa: terms, doan: [] };
    const hasExpired = excerpts.some((e) => e.hieuLuc !== 'CON_HIEU_LUC');
    return {
      cheDo: VERBATIM_PROVIDER,
      traLoi: `Các đoạn trích nguyên văn từ văn bản trong kho, xếp theo độ khớp. Đọc đúng điều, trang trong văn bản gốc trước khi áp dụng.${hasExpired ? ' Có đoạn từ văn bản HẾT HIỆU LỰC hoặc BỊ THAY THẾ — chỉ để tham khảo.' : ''}`,
      tuKhoa: terms,
      doan: excerpts,
    };
  }
}
