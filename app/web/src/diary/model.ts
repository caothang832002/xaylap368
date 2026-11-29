// M2-3 (docs/41 mục 5): kiểu dữ liệu nhật ký thi công phía giao diện và phép đổi giữa ô nhập (chuỗi người dùng gõ)
// với dữ liệu gửi máy chủ. Khối lượng chỉ thao tác chuỗi, không qua số thực; máy chủ là nơi kiểm tra cuối cùng.

/** Mã ca của danh mục cấu hình (CA_1, CA_2, CA_3…) hoặc giá trị cũ CA_NGAY / CA_DEM (GL-2b). */
export type Shift = string;

/**
 * M2-4, PL-18: dấu của dòng do AI đề xuất. DE_XUAT = còn nhãn "AI đề xuất", chưa được người lập duyệt (không gửi xác nhận
 * được); DA_CHAP_NHAN = người lập chấp nhận nguyên văn; DA_SUA = người lập đã sửa. Không có dấu = người lập tự nhập.
 */
export interface AiMark {
  deXuatId: string;
  trangThai: 'DE_XUAT' | 'DA_CHAP_NHAN' | 'DA_SUA';
}

export interface WorkLineDraft {
  ai?: AiMark | null;
  hangMucId: string;
  dongBoqKey: string;
  viTri: string;
  lyTrinhTu: string;
  lyTrinhDen: string;
  moTa: string;
  khoiLuong: string;
  donVi: string;
}

export interface ResourceDraft {
  ten: string;
  soLuong: string;
  donVi: string;
  donViThiCongId: string;
}

export interface MaterialDraft {
  ten: string;
  soLuong: string;
  donVi: string;
  lo: string;
}

export interface IncidentDraft {
  ai?: AiMark | null;
  loai: string;
  mucDo: string;
  moTa: string;
  nguoiLienQuan: string;
  hangMucId: string;
}

/** Nội dung nhật ký đúng như người dùng gõ trong form (lưu nguyên vào nháp trong máy). */
export interface DiaryContent {
  hopDongId: string;
  thoiTiet: { sang: string; chieu: string; dem: string };
  ghiChu: string;
  congViec: WorkLineDraft[];
  nhanLuc: ResourceDraft[];
  thietBi: ResourceDraft[];
  vatTu: MaterialDraft[];
  suViec: IncidentDraft[];
}

export const emptyWorkLine = (): WorkLineDraft => ({ hangMucId: '', dongBoqKey: '', viTri: '', lyTrinhTu: '', lyTrinhDen: '', moTa: '', khoiLuong: '', donVi: '' });
export const emptyResource = (): ResourceDraft => ({ ten: '', soLuong: '', donVi: '', donViThiCongId: '' });
export const emptyMaterial = (): MaterialDraft => ({ ten: '', soLuong: '', donVi: '', lo: '' });
export const emptyIncident = (): IncidentDraft => ({ loai: 'AN_TOAN', mucDo: 'NHE', moTa: '', nguoiLienQuan: '', hangMucId: '' });

/** M13-9 (docs/49 mục 4.8): gợi ý của máy chủ từ thẻ chấm công đã duyệt cùng dự án, ngày, ca (`GET du-an/:id/nhat-ky/tu-cham-cong`). */
export interface TimesheetSuggestion {
  soThe: number;
  nhanLuc: { ten: string; soLuong: string; donVi: string; donViThiCongId: string | null }[];
  thietBi: { ten: string; soLuong: string; donVi: string }[];
}

const isBlankResource = (r: ResourceDraft) => !r.ten.trim() && !r.soLuong.trim() && !r.donVi.trim() && !r.donViThiCongId;

/**
 * Điền phần nhân lực, thiết bị từ thẻ chấm công: dòng cùng tên (tổ, máy) thì thay số lượng và đơn vị theo thẻ; dòng trống bỏ đi; dòng
 * khác người lập đã ghi giữ nguyên; tên mới thêm vào cuối. Chỉ là gợi ý — người lập sửa tiếp được.
 */
export function applyTimesheetSuggestion(content: DiaryContent, s: TimesheetSuggestion): DiaryContent {
  const merge = (rows: ResourceDraft[], items: { ten: string; soLuong: string; donVi: string; donViThiCongId?: string | null }[]) => {
    const out = rows.filter((r) => !isBlankResource(r)).map((r) => ({ ...r }));
    for (const item of items) {
      const existing = out.find((r) => r.ten.trim() === item.ten);
      const next = { ten: item.ten, soLuong: item.soLuong, donVi: item.donVi, donViThiCongId: item.donViThiCongId ?? '' };
      if (existing) Object.assign(existing, { soLuong: next.soLuong, donVi: next.donVi, donViThiCongId: next.donViThiCongId || existing.donViThiCongId });
      else out.push(next);
    }
    return out;
  };
  return { ...content, nhanLuc: merge(content.nhanLuc, s.nhanLuc), thietBi: merge(content.thietBi, s.thietBi) };
}

/** M16-2 (docs/51 mục M16.4): gợi ý vật tư từ vé giao trạm trộn đã nhận cùng ngày (`GET du-an/:id/nhat-ky/lay-tu-ve-giao`). */
export interface DeliverySuggestion {
  ngay: string;
  soVe: number;
  vatTu: { ten: string; khoiLuong: string; donVi: string; soLo: string | null }[];
}

/**
 * Điền phần vật tư đưa vào sử dụng từ vé giao đã nhận: dòng cùng tên thì thay số lượng, đơn vị, lô theo vé; dòng trống bỏ đi; dòng
 * khác người lập đã ghi giữ nguyên; tên mới thêm vào cuối. Chỉ là gợi ý — người lập sửa tiếp được.
 */
export function applyDeliverySuggestion(content: DiaryContent, s: DeliverySuggestion): DiaryContent {
  const out = content.vatTu.filter((m) => m.ten.trim() || m.soLuong.trim()).map((m) => ({ ...m }));
  for (const item of s.vatTu) {
    const next = { ten: item.ten, soLuong: quantityToInput(item.khoiLuong), donVi: item.donVi, lo: item.soLo ?? '' };
    const existing = out.find((m) => m.ten.trim() === item.ten);
    if (existing) Object.assign(existing, next);
    else out.push(next);
  }
  return { ...content, vatTu: out };
}

export function emptyContent(): DiaryContent {
  return { hopDongId: '', thoiTiet: { sang: '', chieu: '', dem: '' }, ghiChu: '', congViec: [], nhanLuc: [], thietBi: [], vatTu: [], suViec: [] };
}

export const INCIDENT_TYPES = ['AN_TOAN', 'CHAT_LUONG', 'DUNG_THI_CONG', 'THAY_DOI_THIET_KE', 'KIEN_NGHI', 'Y_KIEN_GIAM_SAT'] as const;
export const SEVERITIES = ['NHE', 'TRUNG_BINH', 'NANG'] as const;

/**
 * Khối lượng người dùng gõ → chuỗi thập phân gửi máy chủ ("12,5" → "12.5"; "1.250,5" → "1250.5"; "1250" → "1250").
 * "1.250" không có dấu phẩy thì không rõ là 1250 hay 1,25 nên không nhận, bắt người nhập viết lại cho khỏi nhầm.
 * Ô trống → null.
 */
export function parseQuantityInput(text: string, fieldName: string): string | null {
  const value = text.replace(/\s/g, '');
  if (value === '') return null;
  let normalized: string;
  if (value.includes(',')) normalized = value.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(value)) throw new Error(`${fieldName}: "${text.trim()}" dễ nhầm. Hãy viết liền (ví dụ 1250) hoặc dùng dấu phẩy cho phần lẻ (ví dụ 1,25).`);
  else normalized = value;
  if (!/^\d+(\.\d{1,4})?$/.test(normalized)) throw new Error(`${fieldName} phải là số không âm, tối đa 4 chữ số lẻ (ví dụ 12,5).`);
  return normalized;
}

/** "1250.5000" → "1250,5" để đưa lại vào ô nhập. */
export function quantityToInput(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const [intPart, frac = ''] = String(value).split('.');
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${intPart},${trimmed}` : intPart;
}

/** Lý trình tính bằng mét → "Km1+250". */
export function formatChainage(metres: number | null | undefined): string {
  if (metres === null || metres === undefined) return '';
  return `Km${Math.floor(metres / 1000)}+${String(metres % 1000).padStart(3, '0')}`;
}

const orNull = (text: string) => (text.trim() === '' ? null : text.trim());

function requiredText(text: string, fieldName: string): string {
  const value = text.trim();
  if (!value) throw new Error(`Cần nhập ${fieldName}.`);
  return value;
}

function requiredQuantity(text: string, fieldName: string): string {
  const value = parseQuantityInput(text, fieldName);
  if (value === null) throw new Error(`Cần nhập ${fieldName.charAt(0).toLowerCase()}${fieldName.slice(1)}.`);
  return value;
}

/** Nội dung form → dữ liệu gửi máy chủ. Ném lỗi tiếng Việt khi có ô sai dạng, để sửa ngay trên máy trước khi gửi. */
export function toPayload(content: DiaryContent): Record<string, unknown> {
  const resource = (kind: string) => (r: ResourceDraft, i: number) => ({
    ten: requiredText(r.ten, `tên ${kind} (dòng ${i + 1})`),
    soLuong: requiredQuantity(r.soLuong, `Số lượng ${kind} (dòng ${i + 1})`),
    donVi: orNull(r.donVi),
    donViThiCongId: orNull(r.donViThiCongId),
  });
  return {
    hopDongId: orNull(content.hopDongId),
    thoiTiet: { sang: orNull(content.thoiTiet.sang), chieu: orNull(content.thoiTiet.chieu), dem: orNull(content.thoiTiet.dem) },
    ghiChu: orNull(content.ghiChu),
    congViec: content.congViec.map((l, i) => ({
      hangMucId: orNull(l.hangMucId),
      dongBoqKey: orNull(l.dongBoqKey),
      viTri: orNull(l.viTri),
      lyTrinhTu: orNull(l.lyTrinhTu),
      lyTrinhDen: orNull(l.lyTrinhDen),
      moTa: requiredText(l.moTa, `mô tả công việc (dòng ${i + 1})`),
      khoiLuong: parseQuantityInput(l.khoiLuong, `Khối lượng công việc (dòng ${i + 1})`),
      donVi: orNull(l.donVi),
      ...(l.ai ? { ai: l.ai } : {}),
    })),
    nhanLuc: content.nhanLuc.map(resource('nhân lực')),
    thietBi: content.thietBi.map(resource('thiết bị')),
    vatTu: content.vatTu.map((m, i) => ({
      ten: requiredText(m.ten, `tên vật tư (dòng ${i + 1})`),
      soLuong: requiredQuantity(m.soLuong, `Số lượng vật tư (dòng ${i + 1})`),
      donVi: orNull(m.donVi),
      lo: orNull(m.lo),
    })),
    suViec: content.suViec.map((e, i) => ({
      loai: e.loai,
      mucDo: e.mucDo,
      moTa: requiredText(e.moTa, `mô tả sự việc (dòng ${i + 1})`),
      nguoiLienQuan: orNull(e.nguoiLienQuan),
      hangMucId: orNull(e.hangMucId),
      ...(e.ai ? { ai: e.ai } : {}),
    })),
  };
}

/** Nhật ký máy chủ trả về (GET /nhat-ky/:id). Không có đơn giá. */
export interface DiaryDetail {
  id: string;
  projectId: string;
  contractId: string | null;
  date: string;
  shift: Shift;
  /** GL-2: mã ca theo danh mục; bản ghi cũ có thể chưa có. */
  shiftCode?: string | null;
  tenCa?: string;
  authorId: string;
  status: string;
  weatherMorning: string | null;
  weatherAfternoon: string | null;
  weatherNight: string | null;
  generalNote: string | null;
  syncKey: string;
  round: number;
  submittedAt: string | null;
  confirmedAt: string | null;
  correctsDiaryId: string | null;
  correctionReason: string | null;
  workLines: { id: string; wbsNodeId: string | null; boqLineKey: string | null; location: string | null; chainageFromM: number | null; chainageToM: number | null; description: string; quantity: string | null; unit: string | null; aiProposalId?: string | null; aiStatus?: AiMark['trangThai'] | null }[];
  resources: { id: string; kind: 'NHAN_LUC' | 'THIET_BI'; name: string; quantity: string; unit: string | null; partnerId: string | null }[];
  materials: { id: string; name: string; quantity: string; unit: string | null; lotNumber: string | null }[];
  incidents: { id: string; type: string; severity: string; description: string; peopleInvolved: string | null; wbsNodeId: string | null; aiProposalId?: string | null; aiStatus?: AiMark['trangThai'] | null }[];
  confirmations: { id: string; round: number; role: string; decision: string; comment: string | null; at: string }[];
  nguoiLap?: string | null;
  thieuTruongBatBuoc?: string[];
  conThieuXacNhan?: string[];
  dinhChinhBoi?: { id: string; status: string; correctionReason: string | null }[];
  canhBao?: string[];
  /** M13-9: lệch số người với thẻ chấm công đã duyệt cùng ngày, ca (chỉ hiện); null khi chưa có thẻ đã duyệt. */
  chamCong?: { soThe: number; soNguoiNhatKy: number; soNguoiChamCong: number; lech: number; thongBao: string | null } | null;
  /** Số dòng AI đề xuất còn chờ người lập duyệt. */
  aiChoDuyet?: number;
}

const markOf = (row: { aiProposalId?: string | null; aiStatus?: AiMark['trangThai'] | null }): { ai?: AiMark } =>
  row.aiProposalId && row.aiStatus ? { ai: { deXuatId: row.aiProposalId, trangThai: row.aiStatus } } : {};

/** Còn dòng AI đề xuất chưa được người lập chấp nhận hoặc sửa. */
export function pendingAiCount(content: DiaryContent): number {
  return [...content.congViec, ...content.suViec].filter((x) => x.ai?.trangThai === 'DE_XUAT').length;
}

/** Người lập sửa một dòng AI đề xuất: dòng thành "đã sửa" (không còn chờ duyệt). */
export function touchAi<T extends { ai?: AiMark | null }>(row: T): { ai?: AiMark | null } {
  return row.ai?.trangThai === 'DE_XUAT' ? { ai: { ...row.ai, trangThai: 'DA_SUA' } } : {};
}

/** Nhật ký trên máy chủ → nội dung form (để sửa nháp hoặc lập bản đính chính). */
export function contentFromDiary(d: DiaryDetail): DiaryContent {
  const resources = (kind: string) =>
    d.resources.filter((r) => r.kind === kind).map((r) => ({ ten: r.name, soLuong: quantityToInput(r.quantity), donVi: r.unit ?? '', donViThiCongId: r.partnerId ?? '' }));
  return {
    hopDongId: d.contractId ?? '',
    thoiTiet: { sang: d.weatherMorning ?? '', chieu: d.weatherAfternoon ?? '', dem: d.weatherNight ?? '' },
    ghiChu: d.generalNote ?? '',
    congViec: d.workLines.map((l) => ({
      hangMucId: l.wbsNodeId ?? '',
      dongBoqKey: l.boqLineKey ?? '',
      viTri: l.location ?? '',
      lyTrinhTu: formatChainage(l.chainageFromM),
      lyTrinhDen: formatChainage(l.chainageToM),
      moTa: l.description,
      khoiLuong: quantityToInput(l.quantity),
      donVi: l.unit ?? '',
      ...markOf(l),
    })),
    nhanLuc: resources('NHAN_LUC'),
    thietBi: resources('THIET_BI'),
    vatTu: d.materials.map((m) => ({ ten: m.name, soLuong: quantityToInput(m.quantity), donVi: m.unit ?? '', lo: m.lotNumber ?? '' })),
    suViec: d.incidents.map((e) => ({ loai: e.type, mucDo: e.severity, moTa: e.description, nguoiLienQuan: e.peopleInvolved ?? '', hangMucId: e.wbsNodeId ?? '', ...markOf(e) })),
  };
}

/** Hôm nay theo giờ Việt Nam (UTC+7), dạng yyyy-mm-dd. */
export function todayVietnam(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Khóa đồng bộ do máy khách sinh: gửi lại cùng khóa thì máy chủ không tạo nhật ký mới. */
export function newSyncKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `nk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface WbsNode {
  id: string;
  code: string;
  name: string;
  children: WbsNode[];
}

/** Cây hạng mục → danh sách phẳng có thụt đầu dòng, cho ô chọn. */
export function flattenWbs(nodes: WbsNode[], depth = 0): { id: string; label: string; name: string }[] {
  return nodes.flatMap((n) => [{ id: n.id, label: `${'— '.repeat(depth)}${n.code} ${n.name}`, name: n.name }, ...flattenWbs(n.children ?? [], depth + 1)]);
}
