// docs/72 — nói một lần, ra nhật ký đủ các mục mô tả ở Phụ lục IIa Nghị định 207/2026 và phiếu yêu cầu nghiệm thu nháp.
// PL-01, PL-15, PL-17, PL-18 — CHUA-DOI-CHIEU: bộ mục dưới đây theo đề xuất (điều kiện thi công, nhân lực, thiết bị,
// công việc và khối lượng, sự cố, kiến nghị). Chưa có văn bản gốc trong docs/van-ban-goc/. Cần luật sư xem lại trước khi
// coi đây là đúng mẫu nhà nước. Không bịa số điều. AI CHỈ ĐỀ XUẤT; người lập xem lại rồi mới lưu nháp.
import { proposeByRules, type DiaryProposal, type DiaryProposalContext, type ProposedIncident } from '../ai/ai-provider.js';

export const AI_FEATURE_VOICE_PACK = 'NHAT_KY_GOI_GIAY';
export const VOICE_PACK_LEGAL_NOTE =
  'Bản máy soạn theo mô tả Phụ lục IIa Nghị định 207/2026 trong đề xuất (PL-01, PL-15). CHUA-DOI-CHIEU: cần luật sư đối chiếu bản gốc trước khi dùng làm mẫu chính thức. Đây là đề xuất, chưa phải nhật ký đã lưu.';

export interface SpokenHeadcount {
  ten: string;
  soLuong: string;
}

export interface SpokenWeather {
  sang: string | null;
  chieu: string | null;
  dem: string | null;
}

export interface SpokenAcceptance {
  loai: 'CONG_VIEC';
  moTa: string;
  khoiLuong: string | null;
  donVi: string | null;
  dongBoqKey: string | null;
  hangMucId: string | null;
}

export interface VoicePack {
  nhan: 'AI đề xuất';
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU';
  ghiChuPhapLy: string;
  dieuKienThiCong: string | null;
  thoiTiet: SpokenWeather;
  nhanLuc: SpokenHeadcount[];
  thietBi: SpokenHeadcount[];
  congViec: DiaryProposal['congViec'];
  suCo: ProposedIncident[];
  kienNghi: ProposedIncident[];
  khongCoSuCo: boolean;
  phieuYeuCauNghiemThu: SpokenAcceptance | null;
  /** Khối lượng đề xuất cho tiến độ. Chưa ghi vào tiến độ: tiến độ lấy từ nhật ký đã xác nhận. */
  khoiLuongTienDo: { moTa: string; khoiLuong: string; donVi: string | null; dongBoqKey: string | null }[];
  thieu: string[];
  khongTach: string[];
}

const WORD = (pattern: string) => new RegExp(`(?<![\\p{L}\\d])(?:${pattern})(?![\\p{L}\\d])`, 'iu');
const COUNT = '(\\d+|một|hai|ba|bốn|năm|sáu|bảy|tám|chín|mười)';
const COUNT_VALUE: Record<string, string> = {
  một: '1', hai: '2', ba: '3', bốn: '4', năm: '5', sáu: '6', bảy: '7', tám: '8', chín: '9', mười: '10',
};

const LABOR = new RegExp(`${COUNT}\\s*(công nhân|người|lao động)`, 'giu');
const EQUIP = new RegExp(`${COUNT}\\s*(máy xúc|máy ủi|máy lu|máy đào|máy san|xe lu|xe ben|xe tải|cần trục|xe bơm|lu rung)`, 'giu');
const WEATHER = WORD('mưa|nắng|quang|gió|nóng|rét|dông|sương');
const NO_INCIDENT = WORD('không có sự cố|không sự cố');
const ACCEPT = WORD('nghiệm thu|xin nghiệm thu|đề nghị nghiệm thu|đã xong|thi công xong|làm xong');

function countOf(raw: string): string {
  const lower = raw.toLowerCase();
  return COUNT_VALUE[lower] ?? lower;
}

function collect(text: string, pattern: RegExp): SpokenHeadcount[] {
  const rows: SpokenHeadcount[] = [];
  for (const match of text.matchAll(pattern)) {
    const qty = countOf(match[1] ?? '');
    const name = (match[2] ?? '').trim();
    if (!qty || !name) continue;
    rows.push({ ten: name.charAt(0).toUpperCase() + name.slice(1), soLuong: qty });
  }
  return rows;
}

function weatherOf(text: string): { dieuKien: string | null; thoiTiet: SpokenWeather } {
  const slots: SpokenWeather = { sang: null, chieu: null, dem: null };
  const bits: string[] = [];
  for (const sentence of text.split(/(?<=[.;!?])\s+|\n+/u)) {
    const clean = sentence.trim().replace(/[.;!?]+$/u, '').trim();
    if (!clean || !WEATHER.test(clean)) continue;
    bits.push(clean);
    const lower = clean.toLowerCase();
    const slot = /\bbuổi đêm\b|\bđêm\b|\btối\b/u.test(lower) ? 'dem' : /\bchiều\b/u.test(lower) ? 'chieu' : /\bsáng\b/u.test(lower) ? 'sang' : null;
    if (slot && !slots[slot]) slots[slot] = clean;
    else if (!slot && !slots.sang) slots.sang = clean;
  }
  return { dieuKien: bits.length ? bits.join('. ') : null, thoiTiet: slots };
}

const INCIDENT_AS_EVENT = new Set<ProposedIncident['loai']>(['AN_TOAN', 'CHAT_LUONG', 'DUNG_THI_CONG']);

/** Ghép lời nói thành một bộ giấy tờ để người lập xem. Không ghi cơ sở dữ liệu. */
export function composeVoicePack(text: string, context: DiaryProposalContext, proposal: DiaryProposal = proposeByRules(text, context)): VoicePack {
  const { dieuKien, thoiTiet } = weatherOf(text);
  const nhanLuc = collect(text, LABOR);
  const thietBi = collect(text, EQUIP);
  const suCo = proposal.suViec.filter((item) => INCIDENT_AS_EVENT.has(item.loai));
  const kienNghi = proposal.suViec.filter((item) => !INCIDENT_AS_EVENT.has(item.loai));
  const khongCoSuCo = NO_INCIDENT.test(text);
  const withQty = proposal.congViec.filter((line) => line.khoiLuong);
  const askAcceptance = ACCEPT.test(text) && (withQty.length > 0 || proposal.congViec.length > 0);
  const chosen = withQty[0] ?? proposal.congViec[0] ?? null;
  const phieu: SpokenAcceptance | null = askAcceptance && chosen
    ? { loai: 'CONG_VIEC', moTa: chosen.moTa, khoiLuong: chosen.khoiLuong, donVi: chosen.donVi, dongBoqKey: chosen.dongBoqKey, hangMucId: chosen.hangMucId }
    : null;
  const thieu: string[] = [];
  if (!dieuKien) thieu.push('Chưa nghe điều kiện thi công (thời tiết).');
  if (!nhanLuc.length) thieu.push('Chưa nghe nhân lực.');
  if (!thietBi.length) thieu.push('Chưa nghe thiết bị.');
  if (!proposal.congViec.length) thieu.push('Chưa nghe công việc và khối lượng.');
  if (!suCo.length && !khongCoSuCo) thieu.push('Chưa nghe sự cố (nói "không có sự cố" nếu không có).');
  if (!kienNghi.length) thieu.push('Chưa nghe kiến nghị.');
  return {
    nhan: 'AI đề xuất',
    trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
    ghiChuPhapLy: VOICE_PACK_LEGAL_NOTE,
    dieuKienThiCong: dieuKien,
    thoiTiet,
    nhanLuc,
    thietBi,
    congViec: proposal.congViec,
    suCo,
    kienNghi,
    khongCoSuCo,
    phieuYeuCauNghiemThu: phieu,
    khoiLuongTienDo: withQty.map((line) => ({ moTa: line.moTa, khoiLuong: line.khoiLuong ?? '', donVi: line.donVi, dongBoqKey: line.dongBoqKey })),
    thieu,
    khongTach: proposal.khongTach,
  };
}
