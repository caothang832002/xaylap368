// M30-13 (docs/63 mục 3.6, 4.9, 4.10, 6.8; PL-17, PL-18 — CHUA-DOI-CHIEU): giao việc bằng giọng nói — máy chủ.
// - `POST cong-viec/soan-tu-loi-noi`: soạn BẢN NHÁP trường từ câu nói, ghi một AiProposal (GIAO_VIEC_GIONG_NOI). KHÔNG tạo việc.
//   Việc chỉ được tạo khi người giao bấm "Giao việc" ở hộp thoại → `POST cong-viec` kèm `aiDeXuatId` (work.controller.ts), máy chủ
//   kiểm quyền, kiểm dữ liệu như giao tay và ghi vào `AiProposal.reviewed` trường nào người giao đã sửa.
// - Trợ lý M22 nhận ý định "giao việc" (assistant.controller.ts) gọi cùng hàm `draftTaskProposal` — loại "ý định soạn", không phải
//   công cụ đọc số liệu; trợ lý không bao giờ gọi API tạo việc.
// - Nhà cung cấp mặc định MAU_CAU chạy trong máy chủ. Nhà cung cấp đăng ký (registerTaskDraftProvider): bản tại chỗ dùng được ngay;
//   bản ngoài chỉ khi `troLyAi.choPhepNhaCungCapNgoai` bật (mặc định tắt), chỉ nhận câu nói đã lọc số điện thoại, căn cước, thư —
//   không nhận danh sách người dùng; máy chủ tự ghép tên.
// - Không lưu âm thanh. Câu nói đã thành chữ lưu trong AiProposal (dữ liệu cá nhân, bảng kê M8-3 mục GIAO_VIEC_GIONG_NOI).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { registeredTaskDraftProviders, type TaskDraftProvider } from '../ai/ai-provider.js';
import { aiFunctionEnabled } from '../ai/document.controller.js';
import { scrubText } from '../assistant/privacy-filter.js';
import { vietnamToday } from '../assistant/text.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { troLyAiConfig } from '../command/attention.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { giaoViecConfig } from './work-config.js';
import { rankPeople } from './work-people.js';
import { MAU_CAU_PROVIDER, VOICE_TASK_FEATURE, draftTaskFromText, resolveRawDraft, type DraftContext, type DraftPerson, type TaskDraft } from './voice-task.js';

export const VOICE_SETTING_KEY = 'giaoViecGiongNoi';
/** Dòng ghi cạnh nút micro (docs/63 mục 4.10, PL-17). */
export const BROWSER_SPEECH_NOTE = 'Nhận dạng giọng nói do trình duyệt làm; tùy trình duyệt, âm thanh có thể được gửi tới máy chủ của hãng trình duyệt. Phần mềm 368 không lưu âm thanh.';

export interface VoiceConfig {
  /** Hiện nút micro ở hộp thoại Giao việc và ô hỏi trợ lý (mặc định bật, như nhật ký). Tắt thì vẫn gõ câu được. */
  batNutMicro: boolean;
}
const DEFAULT_VOICE_CONFIG: VoiceConfig = { batNutMicro: true };
const VoiceConfigInput = z.object({ batNutMicro: z.boolean() }).strict();

export async function voiceConfig(prisma: Pick<PrismaService, 'appSetting'>): Promise<VoiceConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: VOICE_SETTING_KEY } });
  const parsed = VoiceConfigInput.safeParse(row?.value ?? {});
  return parsed.success ? parsed.data : DEFAULT_VOICE_CONFIG;
}

const DraftInput = z
  .object({
    cauNoi: z.string().trim().min(2, 'Câu nói quá ngắn.').max(1000, 'Câu nói không quá 1000 ký tự.'),
    duAnId: zUuid.optional(),
  })
  .strict();

export interface StoredVoiceOutput {
  banNhap: TaskDraft;
  homNay: string;
  ghiChu: string[];
}

export interface DraftResult {
  deXuatId: string;
  cauNoi: string;
  banNhap: TaskDraft;
  nhaCungCap: { ma: string; ten: string; guiRaNgoai: boolean };
  ghiChu: string[];
}

/** Người người nói giao việc được: nội bộ, đang dùng, chưa nghỉ việc; cấp dưới trước, người cùng dự án sau (như ô tìm người M20-3). */
async function assignablePeople(prisma: PrismaService, me: UserContext, projectId: string | null): Promise<DraftPerson[]> {
  const users = await prisma.user.findMany({
    where: { active: true, external: false },
    select: { id: true, fullName: true, employee: { select: { status: true, orgUnit: { select: { name: true } }, manager: { select: { userId: true } } } } },
    orderBy: { fullName: 'asc' },
    take: 3000,
  });
  const alive = users.filter((u) => u.employee?.status !== 'DA_NGHI');
  const myProjects = projectId ? [projectId] : [...new Set(me.roles.map((r) => r.projectId).filter((id): id is string => Boolean(id)))];
  const sameProject = myProjects.length
    ? new Set((await prisma.roleAssignment.findMany({ where: { projectId: { in: myProjects }, userId: { in: alive.map((u) => u.id) } }, select: { userId: true } })).map((r) => r.userId))
    : new Set<string>();
  return rankPeople(alive.map((u) => ({ id: u.id, hoTen: u.fullName, capDuoi: u.employee?.manager?.userId === me.userId, cungDuAn: sameProject.has(u.id), tenDonVi: u.employee?.orgUnit.name ?? null })));
}

/** Chọn nhà cung cấp: bản tại chỗ đăng ký trước; bản ngoài chỉ khi cấu hình công ty cho phép; còn lại MAU_CAU. */
async function chooseProvider(prisma: PrismaService): Promise<{ provider: TaskDraftProvider | null; note: string | null }> {
  const registered = registeredTaskDraftProviders();
  const local = registered.find((p) => !p.external);
  if (local) return { provider: local, note: null };
  const external = registered.find((p) => p.external);
  if (!external) return { provider: null, note: null };
  if (!(await troLyAiConfig(prisma)).choPhepNhaCungCapNgoai) return { provider: null, note: 'Cấu hình công ty chưa cho phép nhà cung cấp AI ngoài: soạn bằng mẫu câu.' };
  return { provider: external, note: null };
}

export async function assertVoiceTaskOpen(prisma: PrismaService, me: UserContext): Promise<void> {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
  if (!(await aiFunctionEnabled(prisma, VOICE_TASK_FEATURE))) throw new ForbiddenException('Chức năng giao việc bằng giọng nói đã bị người giám sát tắt trong sổ đăng ký AI.');
}

/**
 * Soạn bản nháp giao việc và ghi một AiProposal. KHÔNG tạo việc (docs/63 mục 4.9: trợ lý không bao giờ gọi API tạo việc).
 * `homNay` chỉ để kiểm thử.
 */
export async function draftTaskProposal(prisma: PrismaService, me: UserContext, input: { cauNoi: string; duAnId?: string | null; homNay?: string; nguon: 'HOP_THOAI' | 'TRO_LY' }): Promise<DraftResult> {
  await assertVoiceTaskOpen(prisma, me);
  const text = input.cauNoi.trim();
  const homNay = input.homNay ?? vietnamToday();
  const [people, projects, calendar] = await Promise.all([
    assignablePeople(prisma, me, input.duAnId ?? null),
    prisma.forUser(me).project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    giaoViecConfig(prisma),
  ]);
  const visibleProjects = projects.filter((p) => can(me, 'DU_AN_XEM', p.id)).map((p) => ({ id: p.id, ma: p.code, ten: p.name }));
  const ctx: DraftContext = { homNay, nguoi: people, duAn: visibleProjects, lich: { ngayLamViec: calendar.ngayLamViec, ngayNghi: calendar.ngayNghi } };
  const notes: string[] = [];
  const choice = await chooseProvider(prisma);
  if (choice.note) notes.push(choice.note);
  let provider: { code: string; name: string; external: boolean } = MAU_CAU_PROVIDER;
  let draft: TaskDraft | null = null;
  if (choice.provider) {
    try {
      const sent = choice.provider.external ? scrubText(text) : text;
      draft = resolveRawDraft(await choice.provider.draftTask(sent, { homNay }), ctx);
      provider = choice.provider;
    } catch {
      notes.push(`Nhà cung cấp ${choice.provider.code} không soạn được: soạn bằng mẫu câu.`);
    }
  }
  draft ??= draftTaskFromText(text, ctx);
  // Dự án đang chọn ở màn hình gốc mà câu không nói dự án → không tự điền (người giao tự chọn); chỉ ghi chú.
  const output: StoredVoiceOutput & { nguon: string } = { banNhap: draft, homNay, ghiChu: notes, nguon: input.nguon };
  const proposal = await prisma.aiProposal.create({
    data: {
      projectId: draft.duAn.giaTri?.id ?? null,
      feature: VOICE_TASK_FEATURE,
      providerCode: provider.code,
      external: provider.external,
      requestedById: me.userId,
      inputText: text,
      output: output as unknown as Prisma.InputJsonValue,
    },
  });
  return { deXuatId: proposal.id, cauNoi: text, banNhap: draft, nhaCungCap: { ma: provider.code, ten: provider.name, guiRaNgoai: provider.external }, ghiChu: notes };
}

/** Đề xuất GIAO_VIEC_GIONG_NOI của CHÍNH người gọi (người khác: không tìm thấy). */
export async function ownVoiceProposal(prisma: PrismaService, me: UserContext, id: string) {
  const row = await prisma.aiProposal.findUnique({ where: { id } });
  if (!row || row.feature !== VOICE_TASK_FEATURE || row.requestedById !== me.userId) throw new NotFoundException('Không tìm thấy bản nháp giao việc của bạn.');
  return row;
}

@Controller()
export class VoiceTaskController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh/giao-viec-giong-noi')
  async getConfig(@CurrentUser() me: UserContext) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    const config = await voiceConfig(this.prisma);
    const reasons: string[] = [];
    if (!canAnywhere(me, 'GIAO_VIEC')) reasons.push('Bạn không có quyền giao việc.');
    if (!(await aiFunctionEnabled(this.prisma, VOICE_TASK_FEATURE))) reasons.push('Chức năng giao việc bằng giọng nói đã bị người giám sát tắt trong sổ đăng ký AI.');
    return { ...config, khaDung: reasons.length === 0, lyDo: reasons, ghiChuNhanDang: BROWSER_SPEECH_NOTE };
  }

  @Put('cau-hinh/giao-viec-giong-noi')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    if (!can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) throw new ForbiddenException('Chỉ người xem việc toàn công ty đổi được cấu hình giao việc bằng giọng nói.');
    const input = parseInput(VoiceConfigInput, body);
    const before = await voiceConfig(this.prisma);
    await this.prisma.appSetting.upsert({ where: { key: VOICE_SETTING_KEY }, create: { key: VOICE_SETTING_KEY, value: input }, update: { value: input } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: VOICE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: input });
    return input;
  }

  /** Soạn bản nháp từ câu nói — KHÔNG tạo việc. */
  @Post('cong-viec/soan-tu-loi-noi')
  async draft(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(DraftInput, body);
    if (input.duAnId && !can(me, 'DU_AN_XEM', input.duAnId)) throw new BadRequestException('Không tìm thấy dự án.');
    return draftTaskProposal(this.prisma, me, { cauNoi: input.cauNoi, duAnId: input.duAnId ?? null, nguon: 'HOP_THOAI' });
  }

  /** Mở lại bản nháp (trợ lý chuyển sang hộp thoại Giao việc). Chỉ người đã nói xem được. */
  @Get('cong-viec/soan-tu-loi-noi/:id')
  async get(@CurrentUser() me: UserContext, @Param('id') id: string) {
    parseInput(zUuid, id);
    await assertVoiceTaskOpen(this.prisma, me);
    const row = await ownVoiceProposal(this.prisma, me, id);
    const output = row.output as unknown as StoredVoiceOutput;
    return {
      deXuatId: row.id,
      cauNoi: row.inputText,
      banNhap: output.banNhap,
      ghiChu: output.ghiChu ?? [],
      nhaCungCap: { ma: row.providerCode, guiRaNgoai: row.external },
      daXemLai: row.reviewedAt !== null,
      ketQua: (row.reviewed as { ketQua?: string } | null)?.ketQua ?? null,
    };
  }

  /** Đóng hộp thoại không giao → đề xuất ghi "bỏ qua". Đã giao hoặc đã bỏ qua thì giữ nguyên. */
  @Post('cong-viec/soan-tu-loi-noi/:id/bo-qua')
  async dismiss(@CurrentUser() me: UserContext, @Param('id') id: string) {
    parseInput(zUuid, id);
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    await ownVoiceProposal(this.prisma, me, id);
    const changed = await this.prisma.aiProposal.updateMany({
      where: { id, reviewedAt: null },
      data: { reviewed: { ketQua: 'BO_QUA' }, reviewedById: me.userId, reviewedAt: new Date() },
    });
    return { deXuatId: id, daBoQua: changed.count === 1 };
  }
}
