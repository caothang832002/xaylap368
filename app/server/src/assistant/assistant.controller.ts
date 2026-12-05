// M22-4 (docs/55 mục 3.2, 4.3, 4.8, 5): API trợ lý hỏi đáp.
// - Hỏi, lịch sử, đánh giá đúng/sai: người có TRO_LY_HOI (trả lời theo quyền của chính người hỏi). Lịch sử của ai người đó xem.
// - Câu hỏi mẫu, từ điển nghiệp vụ, vết hỏi đáp, câu bị đánh dấu sai: AI_QUAN_TRI toàn công ty (mặc định quản trị).
// - Tài khoản ngoài: lớp chặn M8-2 chặn mọi đường dẫn này (không thêm đường dẫn cho tài khoản ngoài); dịch vụ còn chặn lần nữa.
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { aiFunctionEnabled } from '../ai/document.controller.js';
import { isAssignIntent, VOICE_TASK_FEATURE } from '../work/voice-task.js';
import { draftTaskProposal } from '../work/voice-task.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AssistantService } from './assistant.service.js';
import { DEFAULT_SAMPLE_QUESTIONS, SampleQuestionsInput } from './sample-questions.js';
import { findTool, toolCatalog } from './tools/index.js';

const AskInput = z
  .object({
    cauHoi: z.string().trim().min(2, 'Câu hỏi quá ngắn.').max(1000, 'Câu hỏi không quá 1000 ký tự.'),
    phienId: zUuid.optional(),
    duAnId: zUuid.optional(),
  })
  .strict();

const RatingInput = z
  .object({
    danhGia: z.enum(['DUNG', 'SAI']),
    ghiChu: z.string().trim().max(1000, 'Ghi chú không quá 1000 ký tự.').optional(),
  })
  .strict();

const TermInput = z
  .object({
    thuatNgu: z.string().trim().min(2, 'Thuật ngữ quá ngắn.').max(120),
    dongNghia: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
    yNghia: z.string().trim().max(500).optional(),
    congCu: z.string().trim().max(60).optional(),
    duAnId: zUuid.optional(),
  })
  .strict()
  .refine((v) => v.congCu || v.duAnId, 'Mục từ điển phải trỏ tới một công cụ hoặc một dự án.');

const PAGE_SIZE = 50;

const turnView = (t: { id: string; conversationId: string; question: string; answer: string; providerCode: string; external: boolean; replaced: boolean; answered: boolean; rating: string | null; ratingNote: string | null; createdAt: Date; sources: unknown; toolResults: unknown; numberCheck: unknown }) => ({
  luotId: t.id,
  phienId: t.conversationId,
  cauHoi: t.question,
  traLoi: t.answer,
  nhaCungCap: t.providerCode,
  guiRaNgoai: t.external,
  daThay: t.replaced,
  traLoiDuoc: t.answered,
  danhGia: t.rating,
  ghiChuDanhGia: t.ratingNote,
  luc: t.createdAt,
  nguon: t.sources,
  bang: t.toolResults,
  kiemSo: t.numberCheck,
});

@Controller()
export class AssistantController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assistant: AssistantService,
  ) {}

  @Post('tro-ly/hoi')
  async ask(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(AskInput, body);
    // M30-13 (docs/63 mục 4.9, docs/55 — "ý định soạn"): câu lệnh giao việc → soạn bản nháp để MỞ hộp thoại Giao việc điền sẵn.
    // Trợ lý không bao giờ tạo việc; người dùng xem lại và bấm "Giao việc". Không có quyền giao việc thì xử lý như câu hỏi thường.
    if (isAssignIntent(input.cauHoi)) {
      await this.assistant.assertOpen(me);
      if (!me.external && canAnywhere(me, 'GIAO_VIEC') && (await aiFunctionEnabled(this.prisma, VOICE_TASK_FEATURE))) {
        const draft = await draftTaskProposal(this.prisma, me, { cauNoi: input.cauHoi, duAnId: input.duAnId ?? null, nguon: 'TRO_LY' });
        const unclear = draft.banNhap.moHo.length;
        return {
          yDinh: 'SOAN_GIAO_VIEC' as const,
          cauHoi: draft.cauNoi,
          traLoi: `Đã soạn sẵn hộp thoại Giao việc từ câu của bạn${unclear ? `; còn ${unclear} chỗ chưa rõ cần bạn chọn` : ''}. Trợ lý không tự giao việc — mở hộp thoại, kiểm tra các ô "AI điền" rồi bấm "Giao việc".`,
          deXuatId: draft.deXuatId,
          banNhap: draft.banNhap,
          nhaCungCap: draft.nhaCungCap,
          duongDan: `cong-viec/giao?deXuat=${draft.deXuatId}`,
        };
      }
    }
    return this.assistant.ask(me, input);
  }

  /** Câu hỏi mẫu hiện cho người hỏi (công cụ đã có và người hỏi đủ quyền). */
  @Get('tro-ly/cau-hoi-mau')
  async samples(@CurrentUser() me: UserContext) {
    await this.assistant.assertOpen(me);
    return { cauHoi: (await this.assistant.visibleSamples(me)).map((s) => ({ cauHoi: s.cauHoi, congCu: s.congCu })) };
  }

  /** Danh mục công cụ người hỏi dùng được (chỉ mô tả). */
  @Get('tro-ly/cong-cu')
  async tools(@CurrentUser() me: UserContext) {
    await this.assistant.assertOpen(me);
    return { congCu: toolCatalog(this.assistant.usableTools(me)) };
  }

  /** Lịch sử hỏi đáp của CHÍNH người hỏi (mới nhất trước). */
  @Get('tro-ly/lich-su')
  async history(@CurrentUser() me: UserContext, @Query('phienId') phienId?: string) {
    await this.assistant.assertOpen(me);
    if (phienId !== undefined) parseInput(zUuid, phienId);
    const turns = await this.prisma.assistantTurn.findMany({
      where: { conversation: { userId: me.userId, ...(phienId ? { id: phienId } : {}) } },
      orderBy: { createdAt: 'desc' },
      take: PAGE_SIZE,
    });
    return { luot: turns.map(turnView) };
  }

  @Put('tro-ly/luot/:id/danh-gia')
  async rate(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    parseInput(zUuid, id);
    const input = parseInput(RatingInput, body);
    const turn = await this.prisma.assistantTurn.findFirst({ where: { id, conversation: { userId: me.userId } } });
    if (!turn) throw new NotFoundException('Không tìm thấy lượt hỏi đáp của bạn.');
    const row = await this.prisma.assistantTurn.update({ where: { id }, data: { rating: input.danhGia, ratingNote: input.ghiChu ?? null, ratedAt: new Date() } });
    if (turn.aiProposalId) await this.prisma.aiProposal.update({ where: { id: turn.aiProposalId }, data: { reviewed: { danhGia: input.danhGia, ghiChu: input.ghiChu ?? null }, reviewedById: me.userId, reviewedAt: new Date() } });
    return turnView(row);
  }

  // ---------------------------------------------------------------- Quản trị AI

  @Get('tro-ly/quan-tri/cau-hoi-mau')
  async adminSamples(@CurrentUser() me: UserContext) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const rows = await this.prisma.assistantSampleQuestion.count();
    return { dangDungMacDinh: rows === 0, cauHoi: await this.assistant.samples(), macDinh: DEFAULT_SAMPLE_QUESTIONS };
  }

  /** Thay cả bộ câu hỏi mẫu; gửi mảng rỗng = quay về bộ mặc định. */
  @Put('tro-ly/quan-tri/cau-hoi-mau')
  async saveSamples(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const list = parseInput(SampleQuestionsInput, body);
    const unknown = list.filter((s) => !findTool(s.congCu)).map((s) => s.congCu);
    if (unknown.length) throw new BadRequestException(`Công cụ không có trong danh mục: ${[...new Set(unknown)].join(', ')}.`);
    await this.prisma.$transaction(async (tx) => {
      await tx.assistantSampleQuestion.deleteMany({});
      if (list.length) await tx.assistantSampleQuestion.createMany({ data: list.map((s, i) => ({ question: s.cauHoi, toolCode: s.congCu, keywords: s.tuKhoa, sortOrder: i })) });
      await writeAudit(tx, { entityType: 'AssistantSampleQuestion', entityId: 'bo-cau-hoi-mau', action: 'CAP_NHAT', projectId: null, userId: me.userId, after: { soCau: list.length } });
    });
    return this.adminSamples(me);
  }

  /** Vết hỏi đáp của mọi người (mới nhất trước); `sai=1` chỉ các câu bị đánh dấu sai — danh sách để sửa câu mẫu, từ điển. */
  @Get('tro-ly/quan-tri/vet')
  async trace(@CurrentUser() me: UserContext, @Query('sai') sai?: string, @Query('trang') trang?: string) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const page = trang ? parseInput(z.coerce.number().int().min(1).max(10_000), trang) : 1;
    const where = sai === '1' ? { rating: 'SAI' } : {};
    const [total, turns] = await Promise.all([
      this.prisma.assistantTurn.count({ where }),
      this.prisma.assistantTurn.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { conversation: { select: { userId: true, user: { select: { username: true, fullName: true } } } } } }),
    ]);
    return {
      tong: total,
      trang: page,
      luot: turns.map((t) => ({ ...turnView(t), nguoiHoi: t.conversation.user.fullName, keHoach: t.plan })),
    };
  }

  @Get('tro-ly/quan-tri/tu-dien')
  async terms(@CurrentUser() me: UserContext) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const rows = await this.prisma.assistantTerm.findMany({ orderBy: { term: 'asc' } });
    return {
      muc: rows.map((r) => ({ id: r.id, thuatNgu: r.term, dongNghia: r.synonyms, yNghia: r.meaning, congCu: r.toolCode, duAnId: r.projectId, daXacNhan: r.confirmedAt !== null, xacNhanLuc: r.confirmedAt })),
      ghiChu: 'Mục chưa xác nhận thì trợ lý không dùng.',
    };
  }

  @Post('tro-ly/quan-tri/tu-dien')
  async addTerm(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    const input = parseInput(TermInput, body);
    if (input.congCu && !findTool(input.congCu)) throw new BadRequestException(`Công cụ ${input.congCu} không có trong danh mục.`);
    if (input.duAnId && !(await this.prisma.project.count({ where: { id: input.duAnId } }))) throw new BadRequestException('Không tìm thấy dự án của bí danh.');
    if (await this.prisma.assistantTerm.count({ where: { term: input.thuatNgu } })) throw new BadRequestException('Thuật ngữ đã có trong từ điển.');
    const row = await this.prisma.assistantTerm.create({
      data: { term: input.thuatNgu, synonyms: input.dongNghia, meaning: input.yNghia ?? null, toolCode: input.congCu ?? null, projectId: input.duAnId ?? null, createdById: me.userId },
    });
    return { id: row.id, daXacNhan: false };
  }

  /** Xác nhận mục từ điển — từ đây trợ lý mới dùng. */
  @Put('tro-ly/quan-tri/tu-dien/:id/xac-nhan')
  async confirmTerm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    parseInput(zUuid, id);
    const row = await this.prisma.assistantTerm.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy mục từ điển.');
    await this.prisma.assistantTerm.update({ where: { id }, data: { confirmedById: me.userId, confirmedAt: new Date() } });
    await writeAudit(this.prisma, { entityType: 'AssistantTerm', entityId: id, action: 'XAC_NHAN', projectId: null, userId: me.userId, after: { thuatNgu: row.term } });
    return { id, daXacNhan: true };
  }

  @Delete('tro-ly/quan-tri/tu-dien/:id')
  async deleteTerm(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'AI_QUAN_TRI', null);
    parseInput(zUuid, id);
    const row = await this.prisma.assistantTerm.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không tìm thấy mục từ điển.');
    await this.prisma.assistantTerm.delete({ where: { id } });
    return { id, daXoa: true };
  }
}
