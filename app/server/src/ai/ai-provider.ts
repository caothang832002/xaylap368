// PL-18, PL-17 (docs/41 mục 3, "AI"): lớp trừu tượng cho chức năng AI. AI CHỈ ĐỀ XUẤT; người lập là người quyết định.
// - Bản mặc định (LocalRuleProvider) KHÔNG gọi dịch vụ ngoài: tách câu theo quy tắc đơn giản, chạy ngay trong máy chủ.
// - Nhà cung cấp gọi dịch vụ ngoài (nếu sau này có) phải tự đăng ký qua registerAiProvider() và chỉ được dùng khi
//   dự án đã bật cấu hình cho phép gửi dữ liệu ra ngoài (PL-17). Kho mã không chứa khóa dịch vụ nào.
// CHUA-DOI-CHIEU: yêu cầu PL-17, PL-18 mới ở mức GPT-DE-XUAT trong docs/10, chưa đối chiếu văn bản gốc.

export interface DiaryProposalContext {
  /** Dòng BOQ của hợp đồng (không có đơn giá) để gợi ý gắn dòng. */
  boqLines: readonly { lineKey: string; code: string | null; description: string; unit: string | null }[];
  wbsNodes: readonly { id: string; name: string }[];
}

export interface ProposedWorkLine {
  moTa: string;
  /** Chuỗi thập phân dấu chấm, ví dụ "12.5"; không nhận ra thì null. */
  khoiLuong: string | null;
  donVi: string | null;
  dongBoqKey: string | null;
  hangMucId: string | null;
  /** Câu gốc mà đề xuất dựa vào, để người lập đối chiếu. */
  cauGoc: string;
}

export type ProposedIncidentType = 'AN_TOAN' | 'CHAT_LUONG' | 'DUNG_THI_CONG' | 'THAY_DOI_THIET_KE' | 'KIEN_NGHI' | 'Y_KIEN_GIAM_SAT';
export type ProposedSeverity = 'NHE' | 'TRUNG_BINH' | 'NANG';

export interface ProposedIncident {
  loai: ProposedIncidentType;
  mucDo: ProposedSeverity;
  moTa: string;
  hangMucId: string | null;
  cauGoc: string;
}

export interface DiaryProposal {
  congViec: ProposedWorkLine[];
  suViec: ProposedIncident[];
  /** Câu không tách được thành công việc hay sự việc: trả lại nguyên văn để người lập tự xử lý. */
  khongTach: string[];
}

// M22-4 (docs/55 mục 4.3): chỗ cắm mô hình ngôn ngữ cho trợ lý hỏi đáp — mở rộng AiProvider thêm planTools, writeAnswer.
/** Một mục của danh mục công cụ gửi cho nhà cung cấp: chỉ mô tả, KHÔNG dữ liệu. */
export interface AssistantToolSpec {
  ma: string;
  moTa: string;
  thamSo: string[];
}

export interface AssistantPlanContext {
  /** Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
  homNay: string;
  /** Dự án nhà cung cấp được nhắc tới trong kế hoạch (chỉ mã, mã dự án, tên — đã lọc theo phạm vi và cờ gửi ra ngoài). */
  duAn: readonly { id: string; ma: string; ten: string }[];
}

/** Kế hoạch gọi công cụ do nhà cung cấp lập (chưa tin: máy chủ kiểm lại công cụ, quyền, phạm vi trước khi chạy). */
export interface AssistantToolCallPlan {
  congCu: string;
  thamSo: Record<string, unknown>;
}

export interface AiProvider {
  readonly code: string;
  readonly name: string;
  /** true = có gửi dữ liệu ra dịch vụ ngoài hệ thống của 368. */
  readonly external: boolean;
  proposeDiary(text: string, context: DiaryProposalContext): Promise<DiaryProposal>;
  /** M22-4: lập kế hoạch gọi công cụ từ câu hỏi (trợ lý). */
  planTools?(question: string, toolCatalog: readonly AssistantToolSpec[], context: AssistantPlanContext): Promise<AssistantToolCallPlan[]>;
  /** M22-4: viết câu trả lời CHỈ từ kết quả công cụ (máy chủ kiểm số sau đó — TC-PL-015). */
  writeAnswer?(question: string, toolResults: readonly unknown[]): Promise<string>;
}

/** Nhà cung cấp dùng được cho trợ lý: có đủ planTools và writeAnswer. */
export type AssistantProvider = Pick<AiProvider, 'code' | 'name' | 'external'> & Required<Pick<AiProvider, 'planTools' | 'writeAnswer'>>;

// ---------------------------------------------------------------- Bản mặc định: quy tắc đơn giản, không gọi ra ngoài

const L = '\\p{L}';
/** Từ khóa đứng riêng (không nằm trong từ khác), không phân biệt hoa thường. */
const word = (pattern: string) => new RegExp(`(?<![${L}\\d])(?:${pattern})(?![${L}\\d])`, 'iu');

const INCIDENT_RULES: readonly [ProposedIncidentType, RegExp][] = [
  ['AN_TOAN', word('tai nạn|mất an toàn|bị thương|điện giật|ngã|sập|cháy|nổ')],
  ['DUNG_THI_CONG', word('dừng thi công|ngừng thi công|tạm dừng')],
  ['THAY_DOI_THIET_KE', word('thay đổi thiết kế|điều chỉnh thiết kế|sửa thiết kế')],
  ['Y_KIEN_GIAM_SAT', word('giám sát yêu cầu|giám sát nhắc|giám sát có ý kiến|ý kiến giám sát|ý kiến của giám sát|ý kiến tư vấn giám sát|ý kiến của tư vấn giám sát')],
  ['CHAT_LUONG', word('nứt|rỗ|không đạt|sai lệch|hư hỏng|kém chất lượng')],
  ['KIEN_NGHI', word('kiến nghị|đề nghị')],
];
const SEVERE = word('tử vong|chết|nghiêm trọng|nặng|cấp cứu|nhập viện');
const MINOR = word('nhẹ|xây xát|xây xước');

const WORK_VERBS = word(
  'đổ|lắp|lắp đặt|lắp dựng|đào|đắp|rải|lu|lu lèn|gia công|ghép|tháo|tháo dỡ|thi công|khoan|đóng|ép|xây|trát|hàn|cẩu|vận chuyển|đầm|bảo dưỡng|san|san gạt|bóc|phá dỡ|sơn|quét|căng kéo|đúc|nối|buộc',
);

const UNITS: readonly [RegExp, string][] = [
  [/^(m3|m³|khối|mét khối)$/iu, 'm3'],
  [/^(m2|m²|mét vuông)$/iu, 'm2'],
  [/^(md|mét dài)$/iu, 'md'],
  [/^(m|mét)$/iu, 'm'],
  [/^tấn$/iu, 'tấn'],
  [/^(kg|ki lô|kí lô|cân)$/iu, 'kg'],
];
const UNIT_WORDS = 'm3|m³|mét khối|khối|m2|m²|mét vuông|md|mét dài|mét|m|tấn|kg|ki lô|kí lô|cân|cái|chiếc|cọc|tấm|bao|thanh|cây|bộ|mẻ';
const QUANTITY = new RegExp(`(?<![${L}\\d.,])(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_WORDS})(?![${L}\\d])`, 'iu');

/** Tách đoạn lời nói thành câu: theo dấu câu, xuống dòng và các từ chỉ buổi (lời nói thường không có dấu câu). */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.;!?])\s+|\n+/u)
    .flatMap((part) => part.split(new RegExp(`(?<!buổi)\\s+(?=(?:buổi\\s+)?(?:sáng|trưa|tối|đêm|chiều(?!\\s+(?:dài|rộng|cao|sâu|dày)))(?![${L}\\d]))`, 'iu')))
    .map((s) => s.trim().replace(/[.;!?,]+$/u, '').trim())
    .filter((s) => s.length > 0);
}

function parseQuantity(sentence: string): { khoiLuong: string; donVi: string } | null {
  const match = QUANTITY.exec(sentence);
  if (!match) return null;
  const unit = UNITS.find(([pattern]) => pattern.test(match[2]))?.[1] ?? match[2].toLowerCase();
  return { khoiLuong: match[1].replace(',', '.'), donVi: unit };
}

const tokens = (text: string) => new Set(text.toLowerCase().split(new RegExp(`[^${L}\\d]+`, 'u')).filter((t) => t.length >= 2));

/**
 * Dòng BOQ khớp với câu: câu phải chứa ít nhất 2 từ và ít nhất 60% số từ trong nội dung dòng, và dòng đó phải trội hơn
 * hẳn dòng đứng thứ hai. Không chắc thì để trống cho người lập tự chọn (gợi ý sai dòng BOQ nguy hiểm hơn là không gợi ý).
 */
function matchBoqLine(sentence: string, context: DiaryProposalContext): DiaryProposalContext['boqLines'][number] | null {
  const said = tokens(sentence);
  const scored = context.boqLines
    .map((line) => {
      const words = [...tokens(line.description)];
      const score = words.filter((t) => said.has(t)).length;
      return { line, score: score >= 2 && score * 10 >= words.length * 6 ? score : 0 };
    })
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score === 0) return null;
  if (scored.length > 1 && scored[1].score === scored[0].score) return null;
  return scored[0].line;
}

/** Hạng mục có tên xuất hiện trong câu; nhiều hạng mục khớp thì lấy tên dài nhất. */
function matchWbs(sentence: string, context: DiaryProposalContext): string | null {
  const lower = sentence.toLowerCase();
  const found = context.wbsNodes.filter((n) => n.name.trim().length >= 2 && lower.includes(n.name.trim().toLowerCase())).sort((a, b) => b.name.length - a.name.length);
  return found[0]?.id ?? null;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function proposeByRules(text: string, context: DiaryProposalContext): DiaryProposal {
  const proposal: DiaryProposal = { congViec: [], suViec: [], khongTach: [] };
  for (const sentence of splitSentences(text)) {
    const incident = INCIDENT_RULES.find(([, pattern]) => pattern.test(sentence));
    if (incident) {
      const mucDo: ProposedSeverity = SEVERE.test(sentence) ? 'NANG' : MINOR.test(sentence) ? 'NHE' : 'TRUNG_BINH';
      proposal.suViec.push({ loai: incident[0], mucDo, moTa: capitalize(sentence), hangMucId: matchWbs(sentence, context), cauGoc: sentence });
      continue;
    }
    const quantity = parseQuantity(sentence);
    if (!quantity && !WORK_VERBS.test(sentence)) {
      proposal.khongTach.push(sentence);
      continue;
    }
    const line = matchBoqLine(sentence, context);
    proposal.congViec.push({
      moTa: capitalize(sentence),
      khoiLuong: quantity?.khoiLuong ?? null,
      donVi: quantity?.donVi ?? line?.unit ?? null,
      dongBoqKey: line?.lineKey ?? null,
      hangMucId: matchWbs(sentence, context),
      cauGoc: sentence,
    });
  }
  return proposal;
}

export const LOCAL_RULE_PROVIDER: AiProvider = {
  code: 'quy-tac-noi-bo',
  name: 'Tách câu theo quy tắc (chạy trong máy chủ, không gọi dịch vụ ngoài)',
  external: false,
  proposeDiary: async (text, context) => proposeByRules(text, context),
};

// ---------------------------------------------------------------- Chọn nhà cung cấp

const externalProviders = new Map<string, AiProvider>();

/** Đăng ký nhà cung cấp gọi dịch vụ ngoài. Trả về hàm gỡ đăng ký. Không có nhà cung cấp ngoài nào được đăng ký sẵn. */
export function registerAiProvider(provider: AiProvider): () => void {
  if (!provider.external) throw new Error('Chỉ đăng ký nhà cung cấp gọi dịch vụ ngoài; bản nội bộ đã có sẵn.');
  externalProviders.set(provider.code, provider);
  return () => void externalProviders.delete(provider.code);
}

/**
 * M19-1 (docs/52 mục 4.1; PL-17, TC-PL-016): nội dung có trường của hồ sơ nhân viên (`coDuLieuNhanSu`) thì KHÔNG BAO GIỜ gửi ra
 * dịch vụ ngoài, kể cả dự án đã bật cho phép — luôn dùng bản nội bộ. Phát hiện ở src/personnel/hr-ai-guard.ts.
 *
 * PL-17: dự án CHƯA bật cho phép gửi dữ liệu ra ngoài thì luôn dùng bản nội bộ, kể cả khi đã đăng ký nhà cung cấp ngoài.
 * Dự án đã bật và có nhà cung cấp ngoài thì dùng nhà cung cấp ngoài đăng ký đầu tiên.
 */
export function resolveAiProvider(projectAllowsExternal: boolean, options: { coDuLieuNhanSu?: boolean } = {}): AiProvider {
  if (!projectAllowsExternal || options.coDuLieuNhanSu) return LOCAL_RULE_PROVIDER;
  return externalProviders.values().next().value ?? LOCAL_RULE_PROVIDER;
}

export function registeredExternalProviders(): AiProvider[] {
  return [...externalProviders.values()];
}

// ---------------------------------------------------------------- M22-4: nhà cung cấp cho trợ lý hỏi đáp

const assistantProviders = new Map<string, AssistantProvider>();

/**
 * Quản trị đăng ký nhà cung cấp mô hình ngôn ngữ cho trợ lý: chạy TẠI CHỖ (`external: false`, máy chủ của 368) hoặc NGOÀI
 * (`external: true`). Kho mã không đăng ký sẵn nhà cung cấp nào và không chứa khóa dịch vụ; mặc định trợ lý chạy bằng MAU_CAU.
 * Trả về hàm gỡ đăng ký.
 */
export function registerAssistantProvider(provider: AssistantProvider): () => void {
  if (provider.code === 'MAU_CAU') throw new Error('Mã MAU_CAU dành cho nhà cung cấp mặc định.');
  assistantProviders.set(provider.code, provider);
  return () => void assistantProviders.delete(provider.code);
}

export function registeredAssistantProviders(): AssistantProvider[] {
  return [...assistantProviders.values()];
}

// ---------------------------------------------------------------- M30-13: nhà cung cấp soạn bản nháp giao việc từ câu nói

/** Bản nháp thô — nhà cung cấp chỉ trả TÊN người, tên dự án như trong câu; máy chủ tự ghép (src/work/voice-task.ts resolveRawDraft). */
export interface TaskDraftRaw {
  tieuDe?: string | null;
  tenNguoiThucHien?: string | null;
  han?: string | null;
  uuTien?: 'KHAN' | 'CAO' | null;
  tenDuAn?: string | null;
  tenPhoiHop?: string[] | null;
  danhMuc?: string[] | null;
}

/**
 * docs/63 mục 4.9: nhà cung cấp mô hình ngôn ngữ (tại chỗ hoặc ngoài) cho "giao việc bằng giọng nói". CHỈ nhận câu nói và ngày hôm
 * nay — KHÔNG nhận danh sách người dùng, dự án. Bản ngoài chỉ được gọi khi cấu hình `troLyAi.choPhepNhaCungCapNgoai` bật (mặc định tắt).
 */
export type TaskDraftProvider = Pick<AiProvider, 'code' | 'name' | 'external'> & {
  draftTask(text: string, context: { homNay: string }): Promise<TaskDraftRaw>;
};

const taskDraftProviders = new Map<string, TaskDraftProvider>();

export function registerTaskDraftProvider(provider: TaskDraftProvider): () => void {
  if (provider.code === 'MAU_CAU') throw new Error('Mã MAU_CAU dành cho nhà cung cấp mặc định.');
  taskDraftProviders.set(provider.code, provider);
  return () => void taskDraftProviders.delete(provider.code);
}

export function registeredTaskDraftProviders(): TaskDraftProvider[] {
  return [...taskDraftProviders.values()];
}
