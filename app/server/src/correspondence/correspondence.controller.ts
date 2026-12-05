// M28-3 (docs/61 mục 3.4, 3.5, 4.5, 4.9; kiểm thử mục 7 số 10 — PL-72 CHUA-DOI-CHIEU): văn thư — sổ và mục sổ (API).
// - Sổ: mỗi năm một dòng cùng mã; bộ sổ mặc định (công ty: đến, công văn đi, quyết định; dự án: đến, đi) theo cấu hình `vanThu`.
// - Văn bản đến: văn thư "vào sổ" → cấp số đến ngay trong giao dịch, trạng thái MOI_VAO_SO, hạn xử lý mặc định theo độ khẩn (ngày làm việc).
// - Văn bản đi, nội bộ: lập NHAP không có số; chỉ cấp số khi phát hành (không cấp trước để tránh số bỏ trống). Trình duyệt M14 (VAN_BAN_DI),
//   chuyển xử lý, ý kiến chỉ đạo: M28-4 (processing.controller.ts). Phát hành nhận mục đã DA_DUYET, ban hành – khóa tài liệu kho gắn với mục
//   (M28-4, issue-document.ts).
// - Hủy mục giữ số, ghi lý do. Liên kết trả lời hai chiều (đi/nội bộ ↔ đến).
// - Tệp nằm ở kho hồ sơ: mục sổ trỏ tài liệu (`taiLieuId`) người lập xem được; mục lấy độ mật của tài liệu.
// - M28-10 (docs/61 mục 6 số 2): bảng sổ có cột người xử lý chính, lọc văn bản đến quá hạn (`quaHan=true`).
// - Mẫu số, ký hiệu, độ khẩn, hạn xử lý là cấu hình do phần mềm đặt, chờ 368 xác nhận. Không có quy tắc CHAN.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { documentVisibility, loadDocAccess, type DocAccess } from '../doc-store/access.js';
import { docTypes } from '../doc-store/config.js';
import type { CorrespondenceStatus, DocumentDirection } from '../generated/prisma/enums.js';
import { Prisma, type Correspondence, type CorrespondenceBook } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { vnDate } from '../work/work-calendar.js';
import { giaoViecConfig } from '../work/work-config.js';
import { workloadCalendar } from '../work/workload.js';
import { draftsInBook, entrySights, managesBook, seesBook, type EntrySight } from './access.js';
import { assertVanThu, defaultVanThuConfig, NumberPattern, VAN_THU_KEY, vanThuConfig, VanThuInput, type DefaultBookDef } from './config.js';
import { addWorkingDays, issueNumber } from './numbering.js';
import { issueLinkedDocument } from './issue-document.js';

const BOOK_MISSING = 'Không tìm thấy sổ.';
const ENTRY_MISSING = 'Không tìm thấy mục sổ.';
const NEED_CLERK = 'Bạn không có quyền thực hiện thao tác này (cần quyền VAN_THU_SO của sổ này).';
/** Giao dịch cấp số chờ nhau theo khóa dòng sổ: cho chờ lâu hơn mặc định (2 giây) của Prisma. */
const NUMBER_TX = { maxWait: 15_000, timeout: 20_000 } as const;

type BookRow = CorrespondenceBook;
type EntryRow = Correspondence;

function uuidOr404(id: string, message: string): void {
  if (!zUuid.safeParse(id).success) throw new NotFoundException(message);
}

const code = z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Mã chỉ gồm chữ, số, gạch, tối đa 40 ký tự.');
const text = (max: number) => z.string().trim().min(1).max(max);
const RecipientInput = z.object({
  loai: z.enum(['DOI_TAC', 'DON_VI', 'KHAC']),
  id: zUuid.optional(),
  ten: text(300),
});

const BookCreateInput = z.object({
  ma: code,
  ten: text(200),
  chieu: z.enum(['DEN', 'DI', 'NOI_BO']),
  phamVi: z.enum(['CONG_TY', 'DON_VI', 'DU_AN']),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  nam: z.number().int().min(2000).max(2100).optional(),
  mauSo: NumberPattern,
  loaiVanBan: z.array(code).max(50).default([]),
});
const BookUpdateInput = z.object({
  ten: text(200).optional(),
  mauSo: NumberPattern.optional(),
  loaiVanBan: z.array(code).max(50).optional(),
  dangDung: z.boolean().optional(),
});
const DefaultBooksInput = z.object({ phamVi: z.enum(['CONG_TY', 'DU_AN']), duAnId: zUuid.optional(), nam: z.number().int().min(2000).max(2100).optional() });
const BookQuery = z.object({
  phamVi: z.enum(['CONG_TY', 'DON_VI', 'DU_AN']).optional(),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  nam: z.coerce.number().int().min(2000).max(2100).optional(),
  chieu: z.enum(['DEN', 'DI', 'NOI_BO']).optional(),
});

const EntryFields = {
  loai: code.optional(),
  ngayVanBan: zDate.optional(),
  trichYeu: text(2000),
  nguoiKy: text(200).optional(),
  doMat: z.enum(['BINH_THUONG', 'HAN_CHE', 'MAT']).optional(),
  doKhan: code.optional(),
  soTrang: z.number().int().min(0).max(100_000).optional(),
  soBan: z.number().int().min(0).max(100_000).optional(),
  hopDongId: zUuid.optional(),
  hanXuLy: zDate.optional(),
  taiLieuId: zUuid.optional(),
  traLoiChoId: zUuid.optional(),
};
const IncomingInput = z.object({
  ...EntryFields,
  soKyHieuGoc: text(200).optional(),
  ngayDen: zDate.optional(),
  noiGuiDoiTacId: zUuid.optional(),
  noiGui: text(300).optional(),
  cachNhan: code.optional(),
});
const DraftInput = z.object({
  ...EntryFields,
  noiNhan: z.array(RecipientInput).max(100).default([]),
  cachGui: code.optional(),
});
const EntryUpdateInput = z.object({
  loai: code.nullable().optional(),
  ngayVanBan: zDate.nullable().optional(),
  trichYeu: text(2000).optional(),
  nguoiKy: text(200).nullable().optional(),
  doMat: z.enum(['BINH_THUONG', 'HAN_CHE', 'MAT']).optional(),
  doKhan: code.optional(),
  soTrang: z.number().int().min(0).max(100_000).nullable().optional(),
  soBan: z.number().int().min(0).max(100_000).nullable().optional(),
  hopDongId: zUuid.nullable().optional(),
  hanXuLy: zDate.nullable().optional(),
  taiLieuId: zUuid.nullable().optional(),
  traLoiChoId: zUuid.nullable().optional(),
  soKyHieuGoc: text(200).nullable().optional(),
  noiGuiDoiTacId: zUuid.nullable().optional(),
  noiGui: text(300).nullable().optional(),
  cachNhanGui: code.nullable().optional(),
  noiNhan: z.array(RecipientInput).max(100).optional(),
  ghiChuKetQua: text(2000).nullable().optional(),
});
const IssueInput = z.object({
  ngayPhatHanh: zDate.optional(),
  /** M28-4: bản đã ký (tài liệu kho) thay cho dự thảo đang gắn với mục. */
  taiLieuId: zUuid.optional(),
  cachGui: code.optional(),
  noiNhan: z.array(RecipientInput).max(100).optional(),
});
const CancelInput = z.object({ lyDo: text(1000) });
const EntryQuery = z.object({
  soId: zUuid.optional(),
  phamVi: z.enum(['CONG_TY', 'DON_VI', 'DU_AN']).optional(),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  chieu: z.enum(['DEN', 'DI', 'NOI_BO']).optional(),
  trangThai: z.enum(['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY', 'DA_XU_LY', 'LUU_THAM_KHAO', 'NHAP', 'CHO_DUYET', 'DA_DUYET', 'DA_PHAT_HANH', 'HUY']).optional(),
  nam: z.coerce.number().int().min(2000).max(2100).optional(),
  q: z.string().trim().max(200).optional(),
  /** M28-10: chỉ văn bản đến còn mở đã quá hạn xử lý. */
  quaHan: z.enum(['true', 'false']).optional(),
  trang: z.coerce.number().int().min(1).max(10_000).default(1),
  coTrang: z.coerce.number().int().min(1).max(200).default(50),
});

const INCOMING_OPEN: readonly CorrespondenceStatus[] = ['MOI_VAO_SO', 'CHO_Y_KIEN', 'DANG_XU_LY'];

function day(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function viewBook(book: BookRow) {
  return {
    id: book.id,
    ma: book.code,
    nam: book.year,
    ten: book.name,
    chieu: book.direction,
    phamVi: book.scope,
    duAnId: book.projectId,
    donViId: book.orgUnitId,
    mauSo: book.numberPattern,
    soHienTai: book.currentNumber,
    loaiVanBan: book.docTypeCodes,
    dangDung: book.active,
  };
}

export function viewEntry(entry: EntryRow, sight: EntrySight, book: BookRow | undefined) {
  const base = {
    id: entry.id,
    soId: entry.bookId,
    tenSo: book?.name ?? null,
    namSo: book?.year ?? null,
    chieu: entry.direction,
    phamVi: entry.scope,
    duAnId: entry.projectId,
    donViId: entry.orgUnitId,
    so: entry.number,
    kyHieu: entry.reference,
    ngayDen: day(entry.receivedDate),
    ngayPhatHanh: day(entry.issuedDate),
    trangThai: entry.status,
    doMat: entry.confidentiality,
    mucXem: sight.level,
  };
  if (sight.level === 'HAN_CHE') return { ...base, trichYeu: 'Văn bản mật', hanChe: true };
  return {
    ...base,
    hanChe: false,
    soKyHieuGoc: entry.originalReference,
    loai: entry.docTypeCode,
    ngayVanBan: day(entry.documentDate),
    noiGuiDoiTacId: entry.senderPartnerId,
    noiGui: entry.senderName,
    noiNhan: entry.recipients,
    trichYeu: entry.summary,
    nguoiKy: entry.signerName,
    doKhan: entry.urgency,
    soTrang: entry.pageCount,
    soBan: entry.copyCount,
    cachNhanGui: entry.channel,
    hopDongId: entry.contractId,
    hanXuLy: day(entry.dueDate),
    taiLieuId: entry.documentId,
    duocTaiTep: sight.download,
    traLoiChoId: entry.replyToId,
    ghiChuKetQua: entry.resultNote,
    nguoiLapId: entry.createdById,
    capSoLuc: entry.numberedAt,
    lyDoHuy: entry.cancelReason,
    huyLuc: entry.cancelledAt,
    lapLuc: entry.createdAt,
  };
}

@Controller()
export class CorrespondenceController {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- cấu hình

  @Get('cau-hinh/van-thu')
  async getConfig(@CurrentUser() me: UserContext) {
    if (me.external || !(canAnywhere(me, 'VAN_THU_SO') || canAnywhere(me, 'VAN_THU_SOAN') || canAnywhere(me, 'KHO_HO_SO_XEM'))) {
      throw new ForbiddenException('Bạn không có quyền xem cấu hình văn thư.');
    }
    return {
      giaTri: await vanThuConfig(this.prisma),
      macDinh: defaultVanThuConfig(),
      phapLy: { congTacVanThu: 'PL-72 CHUA-DOI-CHIEU', ghiChu: 'Mẫu số, ký hiệu, độ khẩn và hạn xử lý là mặc định do phần mềm đặt, chờ 368 xác nhận.' },
    };
  }

  @Put('cau-hinh/van-thu')
  async putConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'KHO_HO_SO_CAU_HINH', null);
    const value = parseInput(VanThuInput, body);
    assertVanThu(value);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.appSetting.findUnique({ where: { key: VAN_THU_KEY } });
      const json = value as unknown as Prisma.InputJsonValue;
      await tx.appSetting.upsert({ where: { key: VAN_THU_KEY }, create: { key: VAN_THU_KEY, value: json }, update: { value: json } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: VAN_THU_KEY, action: 'SUA', projectId: null, userId: me.userId, before: before?.value ?? null, after: value });
    });
    return value;
  }

  // ---------------------------------------------------------------- sổ

  private async projectCode(projectId: string | null): Promise<string | undefined> {
    if (!projectId) return undefined;
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { code: true } });
    return project?.code;
  }

  private async assertScopeTarget(scope: 'CONG_TY' | 'DON_VI' | 'DU_AN', projectId: string | undefined, orgUnitId: string | undefined): Promise<void> {
    if (scope === 'DU_AN') {
      if (!projectId) throw new BadRequestException('Sổ của dự án phải chọn dự án.');
      if (!(await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
    }
    if (scope === 'DON_VI') {
      if (!orgUnitId) throw new BadRequestException('Sổ của đơn vị phải chọn đơn vị.');
      if (!(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
    }
  }

  private async bookOr404(me: UserContext, bookId: string, access?: DocAccess): Promise<BookRow> {
    uuidOr404(bookId, BOOK_MISSING);
    const book = await this.prisma.correspondenceBook.findUnique({ where: { id: bookId } });
    if (!book || !seesBook(me, book, access ?? await loadDocAccess(this.prisma, me))) throw new NotFoundException(BOOK_MISSING);
    return book;
  }

  @Get('van-thu/so')
  async books(@CurrentUser() me: UserContext, @Query() query: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng sổ văn thư.');
    const input = parseInput(BookQuery, query);
    const where: Prisma.CorrespondenceBookWhereInput = {};
    if (input.phamVi) where.scope = input.phamVi;
    if (input.duAnId) where.projectId = input.duAnId;
    if (input.donViId) where.orgUnitId = input.donViId;
    if (input.nam) where.year = input.nam;
    if (input.chieu) where.direction = input.chieu;
    const rows = await this.prisma.correspondenceBook.findMany({ where, orderBy: [{ scope: 'asc' }, { code: 'asc' }, { year: 'desc' }], take: 1000 });
    const access = await loadDocAccess(this.prisma, me);
    return rows.filter((book) => seesBook(me, book, access)).map((book) => ({
      ...viewBook(book),
      giuSo: managesBook(me, book),
      soanDuoc: draftsInBook(me, book),
    }));
  }

  @Post('van-thu/so')
  async createBook(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(BookCreateInput, body);
    const target = { scope: input.phamVi, projectId: input.phamVi === 'DU_AN' ? input.duAnId ?? null : null, orgUnitId: input.phamVi === 'DON_VI' ? input.donViId ?? null : null };
    if (!managesBook(me, target)) throw new ForbiddenException(NEED_CLERK);
    await this.assertScopeTarget(input.phamVi, input.duAnId, input.donViId);
    const year = input.nam ?? Number(vnDate(new Date()).slice(0, 4));
    if (await this.prisma.correspondenceBook.findFirst({ where: { code: input.ma }, select: { id: true } })) {
      throw new ConflictException(`Mã sổ "${input.ma}" đã có. Sổ năm mới của cùng sổ tự sinh khi cấp số đầu tiên của năm.`);
    }
    const book = await this.prisma.$transaction(async (tx) => {
      const row = await tx.correspondenceBook.create({
        data: {
          code: input.ma, year, name: input.ten, direction: input.chieu, scope: target.scope, projectId: target.projectId, orgUnitId: target.orgUnitId,
          numberPattern: input.mauSo, docTypeCodes: [...new Set(input.loaiVanBan)], createdById: me.userId,
        },
      });
      await writeAudit(tx, { entityType: 'CorrespondenceBook', entityId: row.id, action: 'TAO', projectId: row.projectId, userId: me.userId, after: viewBook(row) });
      return row;
    });
    return viewBook(book);
  }

  @Patch('van-thu/so/:bookId')
  async updateBook(@CurrentUser() me: UserContext, @Param('bookId') bookId: string, @Body() body: unknown) {
    const input = parseInput(BookUpdateInput, body);
    const book = await this.bookOr404(me, bookId);
    if (!managesBook(me, book)) throw new ForbiddenException(NEED_CLERK);
    const data: Prisma.CorrespondenceBookUpdateInput = {};
    if (input.ten !== undefined) data.name = input.ten;
    if (input.mauSo !== undefined) data.numberPattern = input.mauSo;
    if (input.loaiVanBan !== undefined) data.docTypeCodes = [...new Set(input.loaiVanBan)];
    if (input.dangDung !== undefined) data.active = input.dangDung;
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.correspondenceBook.update({ where: { id: book.id }, data });
      await writeAudit(tx, { entityType: 'CorrespondenceBook', entityId: book.id, action: 'SUA', projectId: book.projectId, userId: me.userId, before: viewBook(book), after: viewBook(row) });
      return row;
    });
    return viewBook(updated);
  }

  /** Bộ sổ mặc định (cấu hình vanThu.soCongTy / soDuAn) cho năm chọn; sổ đã có mã thì bỏ qua. */
  @Post('van-thu/so/mac-dinh')
  async defaultBooks(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(DefaultBooksInput, body);
    const projectId = input.phamVi === 'DU_AN' ? input.duAnId ?? null : null;
    const target = { scope: input.phamVi, projectId, orgUnitId: null };
    if (!managesBook(me, target)) throw new ForbiddenException(NEED_CLERK);
    await this.assertScopeTarget(input.phamVi, input.duAnId, undefined);
    const config = await vanThuConfig(this.prisma);
    const year = input.nam ?? Number(vnDate(new Date()).slice(0, 4));
    const prefix = projectId ? `${await this.projectCode(projectId)}-` : '';
    const defs: DefaultBookDef[] = input.phamVi === 'DU_AN' ? config.soDuAn : config.soCongTy;
    const added = await this.prisma.$transaction(async (tx) => {
      const out: string[] = [];
      for (const def of defs) {
        const bookCode = `${prefix}${def.ma}`.slice(0, 80);
        if (await tx.correspondenceBook.findFirst({ where: { code: bookCode }, select: { id: true } })) continue;
        const row = await tx.correspondenceBook.create({
          data: {
            code: bookCode, year, name: def.ten, direction: def.chieu, scope: input.phamVi, projectId, orgUnitId: null,
            numberPattern: def.mauSo, docTypeCodes: def.loaiVanBan, createdById: me.userId,
          },
        });
        out.push(row.code);
      }
      await writeAudit(tx, { entityType: 'CorrespondenceBook', entityId: projectId ?? 'CONG_TY', action: 'TAO_SO_MAC_DINH', projectId, userId: me.userId, after: { ma: out, nam: year } });
      return out;
    });
    return { them: added.length, ma: added };
  }

  // ---------------------------------------------------------------- mục sổ: kiểm chung

  private async checkDocType(book: BookRow, typeCode: string | undefined | null): Promise<string | null> {
    const chosen = typeCode ?? (book.docTypeCodes.length === 1 ? book.docTypeCodes[0]! : null);
    if (!chosen) return null;
    const types = await docTypes(this.prisma);
    if (!types.some((item) => item.ma === chosen)) throw new BadRequestException(`Loại văn bản "${chosen}" không có trong cấu hình loại hồ sơ.`);
    if (book.docTypeCodes.length && !book.docTypeCodes.includes(chosen)) throw new BadRequestException(`Sổ "${book.name}" không dùng cho loại văn bản "${chosen}".`);
    return chosen;
  }

  private async checkUrgency(urgency: string | undefined | null) {
    const config = await vanThuConfig(this.prisma);
    const chosen = urgency ?? config.doKhanMacDinh;
    const def = config.doKhan.find((item) => item.ma === chosen);
    if (!def) throw new BadRequestException(`Độ khẩn "${chosen}" không có trong cấu hình văn thư.`);
    return { config, def };
  }

  private async checkChannel(channel: string | undefined | null): Promise<string | null> {
    if (!channel) return null;
    const config = await vanThuConfig(this.prisma);
    if (!config.cachNhanGui.some((item) => item.ma === channel)) throw new BadRequestException(`Cách nhận/gửi "${channel}" không có trong cấu hình văn thư.`);
    return channel;
  }

  /** Tài liệu kho gắn với mục: người thao tác phải xem được; một tài liệu chỉ gắn một mục sổ. Mục lấy độ mật của tài liệu. */
  private async checkDocument(me: UserContext, documentId: string | undefined | null, entryId: string | null) {
    if (!documentId) return null;
    const seen = await documentVisibility(this.prisma, me, documentId);
    if (!seen.visible) throw new NotFoundException('Không tìm thấy tài liệu.');
    const document = await this.prisma.projectDocument.findUnique({ where: { id: documentId }, select: { id: true, confidentiality: true, correspondenceId: true, status: true } });
    if (!document) throw new NotFoundException('Không tìm thấy tài liệu.');
    if (document.correspondenceId && document.correspondenceId !== entryId) throw new ConflictException('Tài liệu này đã gắn với một mục sổ khác.');
    if (document.status === 'HUY') throw new BadRequestException('Tài liệu đã hủy, không gắn vào sổ được.');
    return document;
  }

  private async checkPartner(partnerId: string | undefined | null): Promise<string | null> {
    if (!partnerId) return null;
    if (!(await this.prisma.partner.findUnique({ where: { id: partnerId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đối tác.');
    return partnerId;
  }

  /** Hợp đồng liên quan: người thao tác thấy được (lớp lọc phạm vi); sổ dự án thì hợp đồng phải cùng dự án. */
  private async checkContract(me: UserContext, book: BookRow, contractId: string | undefined | null): Promise<string | null> {
    if (!contractId) return null;
    const contract = await this.prisma.forUser(me).contract.findFirst({ where: { id: contractId }, select: { id: true, projectId: true } });
    if (!contract || (book.projectId && contract.projectId !== book.projectId)) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return contract.id;
  }

  /** Mục trả lời: khác chiều (đi/nội bộ ↔ đến), người thao tác xem được mục kia, không tự trỏ chính mình. */
  private async checkReply(me: UserContext, direction: DocumentDirection, replyToId: string | undefined | null, selfId: string | null): Promise<string | null> {
    if (!replyToId) return null;
    if (replyToId === selfId) throw new BadRequestException('Mục sổ không trả lời chính nó.');
    const target = await this.prisma.correspondence.findUnique({ where: { id: replyToId } });
    if (!target) throw new NotFoundException('Không tìm thấy mục sổ được trả lời.');
    const sight = (await entrySights(this.prisma, me, [target])).get(target.id);
    if (!sight) throw new NotFoundException('Không tìm thấy mục sổ được trả lời.');
    const pairOk = direction === 'DEN' ? target.direction !== 'DEN' : target.direction === 'DEN';
    if (!pairOk) throw new BadRequestException('Chỉ liên kết trả lời giữa văn bản đến và văn bản đi, nội bộ.');
    return target.id;
  }

  private async recipientsChecked(list: readonly z.infer<typeof RecipientInput>[]): Promise<Prisma.InputJsonValue> {
    for (const item of list) {
      if (item.loai !== 'KHAC' && !item.id) throw new BadRequestException('Nơi nhận là đối tác hoặc đơn vị phải chọn mã.');
      if (item.loai === 'DOI_TAC') await this.checkPartner(item.id);
      if (item.loai === 'DON_VI' && !(await this.prisma.orgUnit.findUnique({ where: { id: item.id! }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị nhận.');
    }
    return list.map((item) => ({ loai: item.loai, id: item.id ?? null, ten: item.ten })) as Prisma.InputJsonValue;
  }

  private async view(me: UserContext, entry: EntryRow) {
    const sight = (await entrySights(this.prisma, me, [entry])).get(entry.id);
    if (!sight) throw new NotFoundException(ENTRY_MISSING);
    const book = await this.prisma.correspondenceBook.findUnique({ where: { id: entry.bookId } });
    return viewEntry(entry, sight, book ?? undefined);
  }

  // ---------------------------------------------------------------- văn bản đến

  /** Vào sổ văn bản đến: cấp số đến trong giao dịch có khóa dòng sổ (năm của ngày đến), MOI_VAO_SO, hạn xử lý mặc định theo độ khẩn. */
  @Post('van-thu/so/:bookId/vao-so')
  async register(@CurrentUser() me: UserContext, @Param('bookId') bookId: string, @Body() body: unknown) {
    const input = parseInput(IncomingInput, body);
    const book = await this.bookOr404(me, bookId);
    if (!managesBook(me, book)) throw new ForbiddenException(NEED_CLERK);
    if (book.direction !== 'DEN') throw new BadRequestException('Sổ này không phải sổ văn bản đến.');
    if (!book.active) throw new BadRequestException('Sổ đã ngừng dùng.');
    const today = vnDate(new Date());
    const receivedDay = input.ngayDen ? day(input.ngayDen)! : today;
    if (receivedDay > today) throw new BadRequestException('Ngày đến không được sau hôm nay.');
    const typeCode = await this.checkDocType(book, input.loai);
    const { def } = await this.checkUrgency(input.doKhan);
    const channel = await this.checkChannel(input.cachNhan);
    const document = await this.checkDocument(me, input.taiLieuId, null);
    const partnerId = await this.checkPartner(input.noiGuiDoiTacId);
    if (!partnerId && !input.noiGui) throw new BadRequestException('Phải ghi nơi gửi (chọn đối tác hoặc ghi tên).');
    const contractId = await this.checkContract(me, book, input.hopDongId);
    const replyToId = await this.checkReply(me, 'DEN', input.traLoiChoId, null);
    let dueDay = input.hanXuLy ? day(input.hanXuLy) : null;
    if (!dueDay && def.hanNgayLamViec != null) {
      const calendar = await workloadCalendar(this.prisma, await giaoViecConfig(this.prisma));
      dueDay = addWorkingDays(receivedDay, def.hanNgayLamViec, calendar);
    }
    const codeText = await this.projectCode(book.projectId);
    const created = await this.prisma.$transaction(async (tx) => {
      const issued = await issueNumber(tx, book.id, receivedDay, codeText);
      const row = await tx.correspondence.create({
        data: {
          bookId: issued.bookId, scope: book.scope, projectId: book.projectId, orgUnitId: book.orgUnitId, direction: 'DEN',
          number: issued.number, reference: issued.reference, originalReference: input.soKyHieuGoc ?? null, docTypeCode: typeCode,
          documentDate: input.ngayVanBan ?? null, receivedDate: new Date(`${receivedDay}T00:00:00.000Z`),
          senderPartnerId: partnerId, senderName: input.noiGui ?? null, summary: input.trichYeu, signerName: input.nguoiKy ?? null,
          confidentiality: document?.confidentiality ?? input.doMat ?? 'BINH_THUONG', urgency: def.ma, pageCount: input.soTrang ?? null,
          copyCount: input.soBan ?? null, channel, contractId, dueDate: dueDay ? new Date(`${dueDay}T00:00:00.000Z`) : null,
          status: 'MOI_VAO_SO', documentId: document?.id ?? null, replyToId, createdById: me.userId, numberedById: me.userId, numberedAt: new Date(),
        },
      });
      if (document) await tx.projectDocument.update({ where: { id: document.id }, data: { correspondenceId: row.id } });
      await writeAudit(tx, {
        entityType: 'Correspondence', entityId: row.id, action: 'VAO_SO', projectId: row.projectId, userId: me.userId,
        after: { soId: issued.bookId, nam: issued.year, so: issued.number, kyHieu: issued.reference, taiLieuId: document?.id ?? null },
      });
      return row;
    }, NUMBER_TX);
    return this.view(me, created);
  }

  // ---------------------------------------------------------------- văn bản đi, nội bộ

  /** Lập văn bản đi, nội bộ ở trạng thái nháp — CHƯA có số (chỉ cấp khi phát hành). */
  @Post('van-thu/so/:bookId/du-thao')
  async draft(@CurrentUser() me: UserContext, @Param('bookId') bookId: string, @Body() body: unknown) {
    const input = parseInput(DraftInput, body);
    const book = await this.bookOr404(me, bookId);
    if (!draftsInBook(me, book)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền VAN_THU_SOAN).');
    if (book.direction === 'DEN') throw new BadRequestException('Sổ văn bản đến không lập dự thảo; dùng "Vào sổ".');
    if (!book.active) throw new BadRequestException('Sổ đã ngừng dùng.');
    const typeCode = await this.checkDocType(book, input.loai);
    const { def } = await this.checkUrgency(input.doKhan);
    const channel = await this.checkChannel(input.cachGui);
    const document = await this.checkDocument(me, input.taiLieuId, null);
    const contractId = await this.checkContract(me, book, input.hopDongId);
    const replyToId = await this.checkReply(me, book.direction, input.traLoiChoId, null);
    const recipients = await this.recipientsChecked(input.noiNhan);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.correspondence.create({
        data: {
          bookId: book.id, scope: book.scope, projectId: book.projectId, orgUnitId: book.orgUnitId, direction: book.direction,
          number: null, reference: null, docTypeCode: typeCode, documentDate: input.ngayVanBan ?? null, recipients,
          summary: input.trichYeu, signerName: input.nguoiKy ?? null, confidentiality: document?.confidentiality ?? input.doMat ?? 'BINH_THUONG',
          urgency: def.ma, pageCount: input.soTrang ?? null, copyCount: input.soBan ?? null, channel, contractId,
          dueDate: input.hanXuLy ?? null, status: 'NHAP', documentId: document?.id ?? null, replyToId, createdById: me.userId,
        },
      });
      if (document) await tx.projectDocument.update({ where: { id: document.id }, data: { correspondenceId: row.id } });
      await writeAudit(tx, { entityType: 'Correspondence', entityId: row.id, action: 'LAP_NHAP', projectId: row.projectId, userId: me.userId, after: { soId: book.id, trichYeu: row.summary } });
      return row;
    });
    return this.view(me, created);
  }

  /**
   * Phát hành văn bản đi, nội bộ: cấp số (năm của ngày phát hành) trong giao dịch có khóa dòng sổ → DA_PHAT_HANH.
   * Chỉ mục đã duyệt (DA_DUYET — luồng trình duyệt M14 `VAN_BAN_DI` là việc M28-4). Ban hành – khóa tài liệu kho khi phát hành: M28-4.
   */
  @Post('van-thu/muc/:entryId/phat-hanh')
  async issue(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(IssueInput, body ?? {});
    const { entry, book } = await this.entryOr404(me, entryId);
    if (!managesBook(me, book)) throw new ForbiddenException(NEED_CLERK);
    if (entry.direction === 'DEN') throw new BadRequestException('Văn bản đến không phát hành.');
    if (entry.status !== 'DA_DUYET') throw new BadRequestException('Chỉ phát hành văn bản đã được duyệt.');
    const today = vnDate(new Date());
    const issuedDay = input.ngayPhatHanh ? day(input.ngayPhatHanh)! : today;
    if (issuedDay > today) throw new BadRequestException('Ngày phát hành không được sau hôm nay.');
    const channel = input.cachGui !== undefined ? await this.checkChannel(input.cachGui) : entry.channel;
    const recipients = input.noiNhan !== undefined ? await this.recipientsChecked(input.noiNhan) : undefined;
    const signed = input.taiLieuId ? await this.checkDocument(me, input.taiLieuId, entry.id) : null;
    const documentId = signed?.id ?? entry.documentId;
    const codeText = await this.projectCode(book.projectId);
    const issuer = (await vanThuConfig(this.prisma)).noiBanHanh;
    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // Khóa mục: hai người bấm phát hành cùng lúc thì chỉ một người cấp số.
      const locked = await tx.$queryRaw<{ status: CorrespondenceStatus }[]>`SELECT "status" FROM "Correspondence" WHERE "id" = ${entry.id}::uuid FOR UPDATE`;
      if (locked[0]?.status !== 'DA_DUYET') throw new ConflictException('Mục sổ vừa được người khác xử lý. Tải lại để xem.');
      const issued = await issueNumber(tx, book.id, issuedDay, codeText);
      const row = await tx.correspondence.update({
        where: { id: entry.id },
        data: {
          bookId: issued.bookId, number: issued.number, reference: issued.reference, issuedDate: new Date(`${issuedDay}T00:00:00.000Z`),
          status: 'DA_PHAT_HANH', channel, ...(recipients !== undefined ? { recipients } : {}), numberedById: me.userId, numberedAt: now,
          ...(signed ? { documentId: signed.id, confidentiality: signed.confidentiality } : {}),
        },
      });
      if (signed && entry.documentId && entry.documentId !== signed.id) {
        await tx.projectDocument.updateMany({ where: { id: entry.documentId, correspondenceId: entry.id }, data: { correspondenceId: null } });
      }
      if (signed) await tx.projectDocument.update({ where: { id: signed.id }, data: { correspondenceId: entry.id } });
      // M28-4 (docs/61 mục 4.3, 4.5): tài liệu ban hành và khóa khi phát hành.
      const banHanh = documentId
        ? await issueLinkedDocument(tx, documentId, {
          reference: issued.reference, issuedDay, documentDate: entry.documentDate, summary: entry.summary, signerName: entry.signerName, docTypeCode: entry.docTypeCode, issuer,
        }, me.userId, now)
        : null;
      await writeAudit(tx, {
        entityType: 'Correspondence', entityId: entry.id, action: 'PHAT_HANH', projectId: entry.projectId, userId: me.userId,
        after: { soId: issued.bookId, nam: issued.year, so: issued.number, kyHieu: issued.reference, taiLieuId: documentId ?? null, banHanhTaiLieu: banHanh?.banHanh ?? false },
      });
      return row;
    }, NUMBER_TX);
    return this.view(me, updated);
  }

  // ---------------------------------------------------------------- mục sổ: xem, sửa, hủy

  private async entryOr404(me: UserContext, entryId: string) {
    uuidOr404(entryId, ENTRY_MISSING);
    if (me.external) throw new NotFoundException(ENTRY_MISSING);
    const entry = await this.prisma.correspondence.findUnique({ where: { id: entryId } });
    if (!entry) throw new NotFoundException(ENTRY_MISSING);
    const sight = (await entrySights(this.prisma, me, [entry])).get(entry.id);
    if (!sight) throw new NotFoundException(ENTRY_MISSING);
    const book = await this.prisma.correspondenceBook.findUnique({ where: { id: entry.bookId } });
    if (!book) throw new NotFoundException(ENTRY_MISSING);
    return { entry, sight, book };
  }

  @Get('van-thu/muc')
  async entries(@CurrentUser() me: UserContext, @Query() query: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng sổ văn thư.');
    const input = parseInput(EntryQuery, query);
    const and: Prisma.CorrespondenceWhereInput[] = [];
    if (input.soId) {
      const book = await this.bookOr404(me, input.soId);
      if (input.nam) {
        and.push({ book: { code: book.code, year: input.nam } });
      } else {
        and.push({ bookId: book.id });
      }
    } else if (input.nam) {
      and.push({ book: { year: input.nam } });
    }
    if (input.phamVi) and.push({ scope: input.phamVi });
    if (input.duAnId) and.push({ projectId: input.duAnId });
    if (input.donViId) and.push({ orgUnitId: input.donViId });
    if (input.chieu) and.push({ direction: input.chieu });
    if (input.trangThai) and.push({ status: input.trangThai });
    if (input.quaHan === 'true') {
      and.push({ direction: 'DEN', status: { in: [...INCOMING_OPEN] }, dueDate: { lt: new Date(`${vnDate(new Date())}T00:00:00.000Z`) } });
    }
    if (input.q) {
      const needle = input.q;
      and.push({
        OR: [
          { summary: { contains: needle, mode: 'insensitive' } },
          { reference: { contains: needle, mode: 'insensitive' } },
          { originalReference: { contains: needle, mode: 'insensitive' } },
          { senderName: { contains: needle, mode: 'insensitive' } },
        ],
      });
    }
    const rows = await this.prisma.correspondence.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }],
      take: 5000,
    });
    const access = await loadDocAccess(this.prisma, me);
    const sights = await entrySights(this.prisma, me, rows, access);
    // Mục MAT bị che: không tìm theo chữ được (trích yếu thật không lộ qua kết quả tìm).
    const seen = rows.filter((row) => {
      const sight = sights.get(row.id);
      return sight && !(input.q && sight.level === 'HAN_CHE');
    });
    const bookIds = [...new Set(seen.map((row) => row.bookId))];
    const books = new Map((await this.prisma.correspondenceBook.findMany({ where: { id: { in: bookIds } } })).map((book) => [book.id, book]));
    const start = (input.trang - 1) * input.coTrang;
    const page = seen.slice(start, start + input.coTrang);
    const leads = await this.mainHandlers(page.filter((row) => row.direction === 'DEN' && sights.get(row.id)!.level === 'DAY_DU').map((row) => row.id));
    return {
      tong: seen.length,
      trang: input.trang,
      coTrang: input.coTrang,
      muc: page.map((row) => ({ ...viewEntry(row, sights.get(row.id)!, books.get(row.bookId)), nguoiXuLyChinh: leads.get(row.id) ?? null })),
    };
  }

  /** M28-10: người (hoặc đơn vị) xử lý chính được giao gần nhất của từng văn bản đến — cột "Người xử lý chính" của bảng sổ. */
  private async mainHandlers(entryIds: string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!entryIds.length) return out;
    const rows = await this.prisma.correspondenceRouting.findMany({
      where: { correspondenceId: { in: entryIds }, role: 'XU_LY_CHINH' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { correspondenceId: true, toUserId: true, toOrgUnitId: true, receiverId: true },
    });
    const userIds = [...new Set(rows.map((row) => row.toUserId ?? row.receiverId))];
    const unitIds = [...new Set(rows.flatMap((row) => (row.toOrgUnitId ? [row.toOrgUnitId] : [])))];
    const [users, units] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }),
      unitIds.length ? this.prisma.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, name: true } }) : [],
    ]);
    const userName = new Map(users.map((user) => [user.id, user.fullName]));
    const unitName = new Map(units.map((unit) => [unit.id, unit.name]));
    for (const row of rows) {
      const name = row.toOrgUnitId ? unitName.get(row.toOrgUnitId) : userName.get(row.toUserId ?? row.receiverId);
      if (name) out.set(row.correspondenceId, name);
    }
    return out;
  }

  @Get('van-thu/muc/:entryId')
  async entry(@CurrentUser() me: UserContext, @Param('entryId') entryId: string) {
    const { entry, sight, book } = await this.entryOr404(me, entryId);
    const view = viewEntry(entry, sight, book);
    if (sight.level === 'HAN_CHE') return { ...view, traLoiCho: null, duocTraLoiBoi: [] };
    // Liên kết trả lời hai chiều, chỉ hiện mục người xem thấy được.
    const linked = await this.prisma.correspondence.findMany({ where: { OR: [{ replyToId: entry.id }, ...(entry.replyToId ? [{ id: entry.replyToId }] : [])] } });
    const sights = await entrySights(this.prisma, me, linked);
    const brief = (row: EntryRow) => {
      const s = sights.get(row.id)!;
      return { id: row.id, chieu: row.direction, so: row.number, kyHieu: row.reference, trangThai: row.status, trichYeu: s.level === 'HAN_CHE' ? 'Văn bản mật' : row.summary };
    };
    const parent = linked.find((row) => row.id === entry.replyToId && sights.has(row.id));
    return {
      ...view,
      traLoiCho: parent ? brief(parent) : null,
      duocTraLoiBoi: linked.filter((row) => row.replyToId === entry.id && sights.has(row.id)).map(brief),
      giuSo: managesBook(me, book),
    };
  }

  /**
   * Sửa thông tin mục sổ (không đổi số, sổ, chiều). Văn thư phụ trách sổ sửa mục chưa hủy; người lập sửa văn bản đi, nội bộ còn NHAP.
   * Văn bản đã phát hành chỉ sửa ghi chú kết quả.
   */
  @Patch('van-thu/muc/:entryId')
  async updateEntry(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(EntryUpdateInput, body);
    const { entry, sight, book } = await this.entryOr404(me, entryId);
    const clerk = managesBook(me, book);
    const ownDraft = entry.direction !== 'DEN' && entry.status === 'NHAP' && entry.createdById === me.userId;
    if (!clerk && !ownDraft) throw new ForbiddenException('Bạn không có quyền sửa mục sổ này.');
    if (sight.level === 'HAN_CHE') throw new ForbiddenException('Mục sổ mật: chỉ người xem được tài liệu mới sửa được.');
    if (entry.status === 'HUY') throw new BadRequestException('Mục sổ đã hủy, không sửa được.');
    const keys = Object.keys(input).filter((key) => (input as Record<string, unknown>)[key] !== undefined);
    if (entry.status === 'DA_PHAT_HANH' && keys.some((key) => key !== 'ghiChuKetQua')) {
      throw new BadRequestException('Văn bản đã phát hành chỉ ghi thêm ghi chú kết quả.');
    }
    const data: Prisma.CorrespondenceUncheckedUpdateInput = {};
    if (input.loai !== undefined) data.docTypeCode = input.loai === null ? null : await this.checkDocType(book, input.loai);
    if (input.ngayVanBan !== undefined) data.documentDate = input.ngayVanBan;
    if (input.trichYeu !== undefined) data.summary = input.trichYeu;
    if (input.nguoiKy !== undefined) data.signerName = input.nguoiKy;
    if (input.doKhan !== undefined) data.urgency = (await this.checkUrgency(input.doKhan)).def.ma;
    if (input.soTrang !== undefined) data.pageCount = input.soTrang;
    if (input.soBan !== undefined) data.copyCount = input.soBan;
    if (input.hopDongId !== undefined) data.contractId = await this.checkContract(me, book, input.hopDongId);
    if (input.hanXuLy !== undefined) data.dueDate = input.hanXuLy;
    if (input.traLoiChoId !== undefined) data.replyToId = await this.checkReply(me, entry.direction, input.traLoiChoId, entry.id);
    if (input.cachNhanGui !== undefined) data.channel = await this.checkChannel(input.cachNhanGui);
    if (input.ghiChuKetQua !== undefined) data.resultNote = input.ghiChuKetQua;
    if (entry.direction === 'DEN') {
      if (input.soKyHieuGoc !== undefined) data.originalReference = input.soKyHieuGoc;
      if (input.noiGuiDoiTacId !== undefined) data.senderPartnerId = await this.checkPartner(input.noiGuiDoiTacId);
      if (input.noiGui !== undefined) data.senderName = input.noiGui;
    } else if (input.noiNhan !== undefined) {
      data.recipients = await this.recipientsChecked(input.noiNhan);
    }
    let newDocument: Awaited<ReturnType<CorrespondenceController['checkDocument']>> = null;
    if (input.taiLieuId !== undefined) {
      newDocument = await this.checkDocument(me, input.taiLieuId, entry.id);
      data.documentId = newDocument?.id ?? null;
    }
    if (newDocument) data.confidentiality = newDocument.confidentiality;
    else if (input.doMat !== undefined && !(input.taiLieuId === undefined && entry.documentId)) data.confidentiality = input.doMat;
    if (entry.direction === 'DEN') {
      const senderPartner = data.senderPartnerId !== undefined ? data.senderPartnerId : entry.senderPartnerId;
      const senderName = data.senderName !== undefined ? data.senderName : entry.senderName;
      if (!senderPartner && !senderName) throw new BadRequestException('Phải ghi nơi gửi (chọn đối tác hoặc ghi tên).');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      if (input.taiLieuId !== undefined && entry.documentId && entry.documentId !== (newDocument?.id ?? null)) {
        await tx.projectDocument.updateMany({ where: { id: entry.documentId, correspondenceId: entry.id }, data: { correspondenceId: null } });
      }
      if (newDocument) await tx.projectDocument.update({ where: { id: newDocument.id }, data: { correspondenceId: entry.id } });
      const row = await tx.correspondence.update({ where: { id: entry.id }, data });
      await writeAudit(tx, { entityType: 'Correspondence', entityId: entry.id, action: 'SUA', projectId: entry.projectId, userId: me.userId, before: viewEntry(entry, sight, book), after: data });
      return row;
    });
    return this.view(me, updated);
  }

  /** Hủy mục sổ: GIỮ SỐ (số không dùng lại), bắt buộc lý do. Văn thư phụ trách sổ; người lập hủy được nháp của mình. */
  @Post('van-thu/muc/:entryId/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('entryId') entryId: string, @Body() body: unknown) {
    const input = parseInput(CancelInput, body);
    const { entry, book } = await this.entryOr404(me, entryId);
    const ownDraft = entry.direction !== 'DEN' && entry.status === 'NHAP' && entry.createdById === me.userId;
    if (!managesBook(me, book) && !ownDraft) throw new ForbiddenException(NEED_CLERK);
    if (entry.status === 'HUY') throw new BadRequestException('Mục sổ đã hủy.');
    if (entry.status === 'CHO_DUYET') throw new BadRequestException('Văn bản đang trình duyệt: rút trình duyệt trước khi hủy.');
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.correspondence.update({
        where: { id: entry.id },
        data: { status: 'HUY', cancelReason: input.lyDo, cancelledAt: new Date(), cancelledById: me.userId },
      });
      await writeAudit(tx, {
        entityType: 'Correspondence', entityId: entry.id, action: 'HUY', projectId: entry.projectId, userId: me.userId,
        before: { trangThai: entry.status, so: entry.number }, after: { trangThai: 'HUY', so: entry.number, lyDo: input.lyDo },
      });
      return row;
    });
    return this.view(me, updated);
  }

  /** Văn bản đến còn mở (chưa xử lý xong) của các sổ người dùng giữ — số liệu cho màn hình văn thư (M28-10). */
  @Get('van-thu/den-dang-mo')
  async openIncoming(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng sổ văn thư.');
    const rows = await this.prisma.correspondence.findMany({ where: { direction: 'DEN', status: { in: [...INCOMING_OPEN] } }, orderBy: [{ dueDate: 'asc' }], take: 2000 });
    const sights = await entrySights(this.prisma, me, rows);
    const today = vnDate(new Date());
    const seen = rows.filter((row) => sights.has(row.id));
    return {
      tong: seen.length,
      quaHan: seen.filter((row) => row.dueDate && day(row.dueDate)! < today).length,
    };
  }
}
