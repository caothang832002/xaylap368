// M22-4 (docs/55 mục 3.2, 4.3, 4.7, 4.8) — luồng MỘT LƯỢT hỏi đáp của trợ lý:
//   câu hỏi → nhà cung cấp lập KẾ HOẠCH gọi công cụ → máy chủ KIỂM KẾ HOẠCH (công cụ có tồn tại, người hỏi đủ quyền, dự án trong phạm
//   vi; không thì bỏ và ghi lý do) → máy chủ CHẠY CÔNG CỤ bằng hàm của phân hệ gốc với quyền của CHÍNH người hỏi → nhà cung cấp viết
//   câu trả lời CHỈ từ kết quả công cụ → máy chủ KIỂM SỐ (TC-PL-015) → trả câu trả lời + bảng số liệu + nguồn bấm được.
// - Không gọi được công cụ nào → "Chưa trả lời được câu này bằng số liệu trong phần mềm" + gợi ý câu mẫu gần nhất; không trả lời theo
//   hiểu biết chung.
// - Nhà cung cấp (TC-PL-016, PL-17, PL-45): mặc định MAU_CAU (trong máy chủ). Nhà cung cấp mô hình ngôn ngữ do quản trị đăng ký:
//   bản TẠI CHỖ dùng được ngay; bản NGOÀI chỉ khi cấu hình `troLyAi.choPhepNhaCungCapNgoai` bật VÀ mọi dự án mà lượt hỏi có thể chạm
//   tới đều bật `ProjectAiSetting.allowExternal` — thiếu một là chạy bằng MAU_CAU, KHÔNG gọi ra ngoài lần nào. Phiên tự động quyết
//   (cần 368 xác nhận): "dự án có thể chạm tới" xác định TRƯỚC khi gọi ra ngoài = dự án nêu trong câu (mã, tên, bí danh đã xác nhận),
//   không nêu thì dự án đang chọn, không chọn thì mọi dự án trong phạm vi trợ lý của người hỏi; kế hoạch của nhà cung cấp ngoài chạm
//   dự án khác bị bỏ, công cụ chạy chung chỉ đọc các dự án đó. Có cả bản tại chỗ và bản ngoài thì ưu tiên bản tại chỗ.
// - Dữ liệu gửi ra ngoài: câu hỏi (đã thay số điện thoại, căn cước, thư điện tử), danh mục công cụ (không dữ liệu), kết quả công cụ đã
//   che và đã lọc theo bảng kê dữ liệu cá nhân M8-3.
// - Vết: AssistantTurn + một dòng AiProposal (TRO_LY_HOI_DAP). Lượt có số tiền không bị che ghi nhật ký truy cập M8-2.
// Không có quy tắc pháp lý nào của M22 ở CHAN (docs/55 mục 4.10).
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { canAnywhere, inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { registeredAssistantProviders, type AssistantProvider } from '../ai/ai-provider.js';
import { aiFunctionEnabled } from '../ai/document.controller.js';
import { troLyAiConfig } from '../command/attention.js';
import { ForecastService } from '../command/forecast.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReminderCenterService } from '../reminders/reminder-center.service.js';
import { checkNumbers, type NumberCheck } from './number-check.js';
import { filterForExternal, scrubText } from './privacy-filter.js';
import { DEFAULT_SAMPLE_QUESTIONS, visibleSamples, type SampleQuestion } from './sample-questions.js';
import { CANNOT_ANSWER, planByTemplate, TEMPLATE_PROVIDER, writeByTemplate, type DictionaryTerm, type ProjectRef } from './template-provider.js';
import { vietnamToday } from './text.js';
import { ASSISTANT_TOOLS, findTool, toolCatalog } from './tools/index.js';
import type { DroppedCall, TimeRange, ToolCall, ToolContext, ToolDefinition, ToolResult, ToolSource } from './types.js';

export const ASSISTANT_FEATURE = 'TRO_LY_HOI_DAP';
export const REPLACED_NOTE = 'Đã thay câu trả lời vì có số không có nguồn.';
const MAX_CALLS = 6;

const zIsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CallShape = z.object({
  congCu: z.string().min(1).max(60),
  thamSo: z.object({ duAnId: z.string().uuid().optional(), tuNgay: zIsoDate.optional(), denNgay: zIsoDate.optional() }).strip().default({}),
});

export interface AskInput {
  cauHoi: string;
  phienId?: string;
  duAnId?: string;
  /** Ngày "hôm nay" (giờ Việt Nam) — chỉ để kiểm thử; mặc định ngày hiện tại. */
  homNay?: string;
}

export interface AskResult {
  luotId: string;
  phienId: string;
  cauHoi: string;
  traLoi: string;
  traLoiDuoc: boolean;
  bang: ToolResult[];
  nguon: ToolSource[];
  nhaCungCap: { ma: string; ten: string; guiRaNgoai: boolean };
  kiemSo: NumberCheck;
  daThay: boolean;
  ghiChuVet: string[];
  keHoach: ToolCall[];
  boKhoiKeHoach: DroppedCall[];
  khoangThoiGian: TimeRange;
  goiY: string[];
}

const intersect = (sets: ProjectSet[]): ((id: string | null) => boolean) => (id) => id === null || sets.every((s) => inProjectSet(s, id));

@Injectable()
export class AssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly center: ReminderCenterService,
    private readonly forecasts: ForecastService,
    private readonly accessLog: AccessLogService,
  ) {}

  /** Câu hỏi mẫu hiệu lực: bảng của quản trị, trống thì bộ mặc định. */
  async samples(): Promise<SampleQuestion[]> {
    const rows = await this.prisma.assistantSampleQuestion.findMany({ orderBy: { sortOrder: 'asc' } });
    if (!rows.length) return DEFAULT_SAMPLE_QUESTIONS.map((s) => ({ ...s, tuKhoa: [...s.tuKhoa] }));
    return rows.map((r) => ({ cauHoi: r.question, congCu: r.toolCode, tuKhoa: r.keywords }));
  }

  /** Từ điển nghiệp vụ: CHỈ mục đã xác nhận. */
  async confirmedTerms(): Promise<DictionaryTerm[]> {
    const rows = await this.prisma.assistantTerm.findMany({ where: { confirmedAt: { not: null } } });
    return rows.map((r) => ({ thuatNgu: r.term, dongNghia: r.synonyms, congCu: r.toolCode, duAnId: r.projectId }));
  }

  /** Công cụ người hỏi dùng được ở ít nhất một dự án trong phạm vi trợ lý. */
  usableTools(me: UserContext): ToolDefinition[] {
    return ASSISTANT_TOOLS.filter((t) => t.quyen.every((p) => canAnywhere(me, p)));
  }

  async visibleSamples(me: UserContext): Promise<SampleQuestion[]> {
    return visibleSamples(await this.samples(), this.usableTools(me));
  }

  /** Chặn chung: tài khoản ngoài, thiếu TRO_LY_HOI, trợ lý tắt trong cấu hình, chức năng bị người giám sát tắt trong sổ AI. */
  async assertOpen(me: UserContext): Promise<void> {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng được trợ lý.');
    if (!canAnywhere(me, 'TRO_LY_HOI')) throw new ForbiddenException('Bạn không có quyền dùng trợ lý (cần quyền TRO_LY_HOI).');
    if (!(await troLyAiConfig(this.prisma)).batTroLy) throw new ForbiddenException('Trợ lý hỏi đáp đang tắt trong cấu hình.');
    if (!(await aiFunctionEnabled(this.prisma, ASSISTANT_FEATURE))) throw new ForbiddenException('Trợ lý hỏi đáp đã bị người giám sát tắt trong sổ đăng ký AI.');
  }

  /** Dự án trong phạm vi trợ lý của người hỏi (quyền TRO_LY_HOI). */
  private async scopeProjects(me: UserContext, all: readonly ProjectRef[]): Promise<ProjectRef[]> {
    const scope = projectsWith(me, 'TRO_LY_HOI');
    return all.filter((p) => inProjectSet(scope, p.id));
  }

  /**
   * Chọn nhà cung cấp. Bản ngoài chỉ khi cấu hình công ty cho phép VÀ mọi dự án có thể chạm tới đều bật allowExternal
   * (TC-PL-016). Trả kèm tập dự án bản ngoài được chạm.
   */
  private async chooseProvider(touched: readonly string[]): Promise<{ provider: AssistantProvider | null; externalProjects: Set<string> | null; note: string | null }> {
    const registered = registeredAssistantProviders();
    const local = registered.find((p) => !p.external);
    if (local) return { provider: local, externalProjects: null, note: null };
    const external = registered.find((p) => p.external);
    if (!external) return { provider: null, externalProjects: null, note: null };
    const config = await troLyAiConfig(this.prisma);
    if (!config.choPhepNhaCungCapNgoai) return { provider: null, externalProjects: null, note: 'Cấu hình công ty chưa cho phép trợ lý dùng nhà cung cấp ngoài: chạy bằng mẫu câu.' };
    if (!touched.length) return { provider: null, externalProjects: null, note: 'Không xác định được dự án liên quan: chạy bằng mẫu câu.' };
    const settings = await this.prisma.projectAiSetting.findMany({ where: { projectId: { in: [...touched] }, allowExternal: true }, select: { projectId: true } });
    if (settings.length < new Set(touched).size) return { provider: null, externalProjects: null, note: 'Có dự án liên quan chưa bật cho phép gửi dữ liệu ra ngoài: chạy bằng mẫu câu.' };
    return { provider: external, externalProjects: new Set(touched), note: null };
  }

  /** Kiểm kế hoạch: công cụ tồn tại, đủ quyền, dự án trong phạm vi (và trong tập được gửi ra ngoài khi dùng bản ngoài). */
  private checkPlan(me: UserContext, raw: readonly unknown[], externalProjects: Set<string> | null): { run: ToolCall[]; dropped: DroppedCall[] } {
    const scope = projectsWith(me, 'TRO_LY_HOI');
    const run: ToolCall[] = [];
    const dropped: DroppedCall[] = [];
    for (const item of raw) {
      const parsed = CallShape.safeParse(item);
      if (!parsed.success) {
        const congCu = typeof (item as { congCu?: unknown })?.congCu === 'string' ? String((item as { congCu: string }).congCu) : '?';
        dropped.push({ congCu, thamSo: {}, lyDo: 'Kế hoạch gọi công cụ sai dạng tham số.' });
        continue;
      }
      const call: ToolCall = { congCu: parsed.data.congCu, thamSo: parsed.data.thamSo };
      const tool = findTool(call.congCu);
      const duAnId = call.thamSo.duAnId;
      if (!tool) dropped.push({ ...call, lyDo: `Công cụ ${call.congCu} không tồn tại trong danh mục.` });
      else if (duAnId && !inProjectSet(scope, duAnId)) dropped.push({ ...call, lyDo: 'Dự án nằm ngoài phạm vi của người hỏi.' });
      else if (duAnId && externalProjects && !externalProjects.has(duAnId)) dropped.push({ ...call, lyDo: 'Dự án chưa được phép gửi dữ liệu ra nhà cung cấp ngoài.' });
      else if (tool.quyen.some((p) => (duAnId ? !inProjectSet(projectsWith(me, p), duAnId) : !canAnywhere(me, p)))) dropped.push({ ...call, lyDo: `Người hỏi không đủ quyền ${tool.quyen.join(', ')} cho công cụ ${tool.ma}.` });
      else if (run.some((r) => r.congCu === call.congCu && r.thamSo.duAnId === duAnId)) continue;
      else if (run.length >= MAX_CALLS) dropped.push({ ...call, lyDo: `Quá ${MAX_CALLS} công cụ trong một lượt.` });
      else run.push(call);
    }
    return { run, dropped };
  }

  async ask(me: UserContext, input: AskInput): Promise<AskResult> {
    await this.assertOpen(me);
    const question = input.cauHoi.trim();
    const conversation = input.phienId
      ? await this.prisma.assistantConversation.findFirst({ where: { id: input.phienId, userId: me.userId } })
      : await this.prisma.assistantConversation.create({ data: { userId: me.userId, projectId: input.duAnId ?? null } });
    if (!conversation) throw new NotFoundException('Không tìm thấy phiên hỏi đáp của bạn.');
    const selected = input.duAnId ?? conversation.projectId ?? null;
    const todayIso = input.homNay ?? vietnamToday();

    const [samples, terms, allProjects] = await Promise.all([
      this.visibleSamples(me),
      this.confirmedTerms(),
      this.prisma.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    ]);
    const scopeProjects = await this.scopeProjects(me, allProjects);
    const template = planByTemplate(question, { samples, terms, projects: allProjects, todayIso, selectedProjectId: selected });
    const notes: string[] = [];

    // Dự án có thể chạm tới — xác định TRƯỚC khi gọi bất kỳ nhà cung cấp nào ngoài máy chủ.
    const touched = template.duAnNhanRa.length ? template.duAnNhanRa : selected ? [selected] : scopeProjects.map((p) => p.id);
    const choice = await this.chooseProvider(touched.filter((id) => scopeProjects.some((p) => p.id === id)).length === touched.length ? touched : []);
    if (choice.note) notes.push(choice.note);
    let provider: { code: string; name: string; external: boolean } = TEMPLATE_PROVIDER;
    let rawPlan: unknown[] = template.calls;
    if (choice.provider) {
      try {
        const sentQuestion = choice.provider.external ? scrubText(question) : question;
        const allowedRefs = scopeProjects.filter((p) => !choice.externalProjects || choice.externalProjects.has(p.id));
        rawPlan = await choice.provider.planTools(sentQuestion, toolCatalog(this.usableTools(me)), { homNay: todayIso, duAn: allowedRefs.map((p) => ({ id: p.id, ma: p.code, ten: p.name })) });
        provider = choice.provider;
      } catch {
        notes.push(`Nhà cung cấp ${choice.provider.code} không lập được kế hoạch: chạy bằng mẫu câu.`);
        rawPlan = template.calls;
      }
    }
    const { run, dropped } = this.checkPlan(me, rawPlan, provider.external ? choice.externalProjects : null);

    // Chạy công cụ với quyền của chính người hỏi.
    const results: ToolResult[] = [];
    const memo = new Map<string, Promise<unknown>>();
    for (const call of run) {
      const tool = findTool(call.congCu)!;
      const sets: ProjectSet[] = [projectsWith(me, 'TRO_LY_HOI'), ...tool.quyen.map((p) => projectsWith(me, p))];
      if (provider.external && choice.externalProjects) sets.push(choice.externalProjects);
      const ctx: ToolContext = { prisma: this.prisma, center: this.center, forecasts: this.forecasts, me, allowed: intersect(sets), memo };
      try {
        results.push(await tool.chay(ctx, call.thamSo));
      } catch {
        dropped.push({ ...call, lyDo: `Lỗi khi đọc số liệu của công cụ ${tool.ma}.` });
      }
    }

    // Viết câu trả lời và kiểm số.
    let answer: string;
    let replaced = false;
    let check: NumberCheck = { hopLe: true, soKhongCoNguon: [], soDaKiem: 0 };
    const answered = results.length > 0;
    if (!answered) {
      answer = template.goiY.length || !rawPlan.length
        ? `${CANNOT_ANSWER} Không có công cụ đọc số liệu nào phủ câu hỏi này${dropped.length ? ' trong phạm vi và quyền của bạn' : ''}.${template.goiY.length ? ` Bạn có thể hỏi: ${template.goiY.map((g) => `"${g}"`).join('; ')}.` : ''}`
        : `${CANNOT_ANSWER} Các công cụ cần dùng nằm ngoài phạm vi hoặc quyền của bạn.`;
    } else if (provider.code === TEMPLATE_PROVIDER.code) {
      answer = writeByTemplate(results, template.khoangThoiGian);
      check = checkNumbers(answer, results);
    } else {
      const fallback = writeByTemplate(results, template.khoangThoiGian);
      try {
        const sent = provider.external ? filterForExternal(results) : results;
        answer = await choice.provider!.writeAnswer(provider.external ? scrubText(question) : question, sent);
        check = checkNumbers(answer, results);
        if (!check.hopLe) {
          notes.push(`${REPLACED_NOTE} Số không khớp: ${check.soKhongCoNguon.join(', ')}.`);
          answer = fallback;
          replaced = true;
        }
      } catch {
        notes.push(`Nhà cung cấp ${provider.code} không viết được câu trả lời: dùng câu do mẫu sinh.`);
        answer = fallback;
        replaced = true;
      }
    }

    const sources = results.flatMap((r) => r.nguon);
    const projectIds = [...new Set(run.map((c) => c.thamSo.duAnId).filter((v): v is string => !!v))];
    const output = { keHoach: run, bo: dropped, traLoi: answer, daThay: replaced, kiemSo: check };
    const proposal = await this.prisma.aiProposal.create({
      data: {
        projectId: projectIds.length === 1 ? projectIds[0]! : null,
        feature: ASSISTANT_FEATURE,
        providerCode: provider.code,
        external: provider.external,
        requestedById: me.userId,
        inputText: question,
        output: output as unknown as Prisma.InputJsonValue,
      },
    });
    const turn = await this.prisma.assistantTurn.create({
      data: {
        conversationId: conversation.id,
        question,
        providerCode: provider.code,
        external: provider.external,
        plan: { chay: run, bo: dropped, ghiChu: notes } as unknown as Prisma.InputJsonValue,
        toolResults: results as unknown as Prisma.InputJsonValue,
        answer,
        sources: sources as unknown as Prisma.InputJsonValue,
        numberCheck: check as unknown as Prisma.InputJsonValue,
        replaced,
        answered,
        aiProposalId: proposal.id,
      },
    });

    // Nhật ký truy cập M8-2: lượt có số tiền không bị che.
    const moneyTools = results.filter((r) => r.cot.some((c) => c.kieu === 'TIEN' && r.dong.some((row) => row[c.khoa] !== null)));
    if (moneyTools.length) {
      await this.accessLog.record({
        kind: 'XEM_NHAY_CAM',
        userId: me.userId,
        username: me.username,
        category: 'CONG_NO',
        projectId: projectIds.length === 1 ? projectIds[0]! : null,
        method: 'POST',
        path: 'tro-ly/hoi',
        detail: { luotId: turn.id, congCu: moneyTools.map((r) => r.congCu), duAn: projectIds },
      });
    }

    return {
      luotId: turn.id,
      phienId: conversation.id,
      cauHoi: question,
      traLoi: answer,
      traLoiDuoc: answered,
      bang: results,
      nguon: sources,
      nhaCungCap: { ma: provider.code, ten: provider.name, guiRaNgoai: provider.external },
      kiemSo: check,
      daThay: replaced,
      ghiChuVet: notes,
      keHoach: run,
      boKhoiKeHoach: dropped,
      khoangThoiGian: template.khoangThoiGian,
      goiY: answered ? [] : template.goiY,
    };
  }
}
