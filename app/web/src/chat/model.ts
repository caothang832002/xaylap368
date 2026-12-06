// M29-6 (docs/62 mục 6 số 1): hàm thuần của màn hình Tin nhắn trên máy tính.
// Máy chủ quyết quyền, thứ tự tin và thu hồi. Ở đây chỉ xếp chữ để giao diện không tự tính.

export const CHAT_MENU_PERMISSIONS = ['LIEN_LAC_DUNG'] as const;

/** Phần mở rộng máy chủ cho phép trong tin (docs/62 mục 4.2, chat-files.ts). */
export const CHAT_FILE_ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.tif,.tiff,.heic,.heif,.dwg,.dxf,.zip,.rar,.7z,.txt,.csv';

export const RECALLED_TEXT = 'Tin nhắn đã được thu hồi';

const FOLD_FROM = 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ';
const FOLD_TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd';

export interface ChatPreview {
  noiDung: string | null;
  daThuHoi: boolean;
  nhan: string | null;
  loai: string;
}

export interface ChatListItem {
  id: string;
  loai: string;
  ten: string;
  nhan: string | null;
  duAnId: string | null;
  donViId: string | null;
  doiTuong: { loai: string; ma: string } | null;
  daLuuTru: boolean;
  tinCuoiLuc: string | null;
  soChuaDoc: number;
  daGhim: boolean;
  tatTiengDen: string | null;
  daRoi: boolean;
  xemTruoc: ChatPreview | null;
  /** M29-9 mới trả. Khi có người ngoài công ty thì hiện nhãn. */
  coNguoiNgoai?: boolean;
}

export interface ChatMember {
  id: string;
  hoTen: string;
  vaiTro: string;
  nguon: string;
  daRoi: boolean;
  roiLuc: string | null;
}

export interface ChatDetail {
  id: string;
  loai: string;
  ten: string;
  nhan: string | null;
  duAnId: string | null;
  donViId: string | null;
  doiTuong: { loai: string; ma: string } | null;
  daLuuTru: boolean;
  soThuTuCuoi: number;
  tinCuoiLuc: string | null;
  thanhVien: ChatMember[];
  cuaToi: { vaiTro: string; nguon: string; daGhim: boolean; tatTiengDen: string | null; docDen: number; daRoi: boolean };
}

export interface ChatFile {
  id: string;
  tenTep: string;
  loaiTep: string;
  kichThuoc: number;
  sha256: string;
  coThuNho: boolean;
  duongDan: string;
  thuNho: string | null;
  tinId?: string;
  seq?: number;
  taoLuc?: string;
}

export interface ChatMessage {
  id: string;
  seq: number;
  loai: string;
  nguoiGui: { id: string; hoTen: string } | null;
  noiDung: string | null;
  daThuHoi: boolean;
  nhan: string | null;
  traLoi: { id: string; trichDan: string | null; an: boolean } | null;
  nhac: string[];
  nhacTatCa: boolean;
  viTri: { viDo: string; kinhDo: string; doChinhXac: number | null; nhan: string | null; lienKet: string } | null;
  tep: ChatFile[];
  taoLuc: string;
  soanLuc: string | null;
  guiKhiMatMang: boolean;
  thuHoiLuc: string | null;
}

export interface MessageGroup<T> {
  key: string;
  label: string;
  items: T[];
}

export interface MentionChoice {
  id: string;
  label: string;
  all: boolean;
}

const OBJECT_LABELS: Record<string, string> = {
  HOP_DONG: 'Hợp đồng',
  PHU_LUC: 'Phụ lục',
  NHAT_KY: 'Nhật ký',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  KY_THANH_TOAN: 'Kỳ thanh toán',
  TON_TAI: 'Tồn tại',
  DE_TRINH: 'Đề trình',
  HOI_DAP: 'Hỏi đáp',
  DON_MUA: 'Đơn mua',
  THAY_DOI_HOP_DONG: 'Thay đổi hợp đồng',
  CONG_VIEC_TIEN_DO: 'Công việc tiến độ',
  MAY: 'Máy',
  CO_HOI_DU_THAU: 'Cơ hội dự thầu',
  TAI_LIEU_KHO: 'Tài liệu hồ sơ',
  VAN_BAN_DEN: 'Văn bản đến',
  NCR: 'NCR',
};

export function foldText(value: string): string {
  const lower = value.toLowerCase();
  let out = '';
  for (const char of lower) {
    const index = FOLD_FROM.indexOf(char);
    out += index >= 0 ? FOLD_TO[index]! : char;
  }
  return out;
}

export function unreadTotal(rows: { soChuaDoc?: number | null }[]): number {
  return rows.reduce((sum, row) => {
    const value = row.soChuaDoc ?? 0;
    return sum + (Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0);
  }, 0);
}

export function badgeLabels(row: { nhan: string | null; coNguoiNgoai?: boolean; daLuuTru?: boolean; daRoi?: boolean }): string[] {
  const labels: string[] = [];
  if (row.nhan) labels.push(row.nhan);
  if (row.coNguoiNgoai) labels.push('Có người ngoài');
  if (row.daLuuTru) labels.push('Đã lưu trữ');
  if (row.daRoi) labels.push('Đã rời');
  return labels;
}

export function previewText(preview: ChatPreview | null): string {
  if (!preview) return 'Chưa có tin';
  if (preview.daThuHoi) return preview.nhan ?? RECALLED_TEXT;
  const text = preview.noiDung?.trim();
  if (text) return text;
  if (preview.loai === 'ANH') return 'Ảnh';
  if (preview.loai === 'TEP') return 'Tệp';
  if (preview.loai === 'VI_TRI') return 'Vị trí';
  if (preview.loai === 'HE_THONG') return 'Tin hệ thống';
  if (preview.loai === 'CUOC_GOI') return 'Cuộc gọi';
  return 'Tin nhắn';
}

export function isMuted(until: string | null | undefined, now = new Date()): boolean {
  if (!until) return false;
  const time = new Date(until).getTime();
  return Number.isFinite(time) && time > now.getTime();
}

export function muteUntil(hours: number, now = new Date()): string {
  return new Date(now.getTime() + hours * 3_600_000).toISOString();
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Tin từ hàng đợi: hiện giờ soạn và giờ gửi khi lệch hơn 5 phút (docs/62 mục 4.2). */
export function queuedClockLabel(composedAt: string | null | undefined, sentAt: string | null | undefined): string | null {
  if (!composedAt || !sentAt) return null;
  const composed = new Date(composedAt).getTime();
  const sent = new Date(sentAt).getTime();
  if (!Number.isFinite(composed) || !Number.isFinite(sent) || Math.abs(sent - composed) <= 5 * 60_000) return null;
  const clock = (iso: string) => {
    const date = new Date(iso);
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  return `soạn lúc ${clock(composedAt)}, gửi lúc ${clock(sentAt)}`;
}

/** Giờ trong ngày nếu cùng ngày với `now`, không thì ngày/tháng. */
export function chatWhen(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const same = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  if (same) return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'khong-ro';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Không rõ ngày';
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((start(now) - start(date)) / 86_400_000);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function groupMessages<T extends { taoLuc: string }>(rows: T[], now = new Date()): MessageGroup<T>[] {
  const groups: MessageGroup<T>[] = [];
  for (const row of rows) {
    const key = dayKey(row.taoLuc);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(row);
    else groups.push({ key, label: dayLabel(row.taoLuc, now), items: [row] });
  }
  return groups;
}

export function filterByName<T extends { ten: string }>(rows: T[], query: string): T[] {
  const needle = foldText(query.trim());
  if (!needle) return rows;
  return rows.filter((row) => foldText(row.ten).includes(needle));
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.trunc(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

export function nameInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const first = [...trimmed][0] ?? '';
  return first ? first.toLocaleUpperCase('vi') : '?';
}

export function objectLabel(loai: string): string {
  return OBJECT_LABELS[loai] ?? loai;
}

/** Đường dẫn mở đối tượng khi biết chắc. Không đoán đường dẫn của loại chưa có trang. */
export function objectHref(loai: string, ma: string, duAnId: string | null): string | null {
  if (loai === 'NHAT_KY') return `nhat-ky/${ma}`;
  if (loai === 'BIEN_BAN_NGHIEM_THU') return `nghiem-thu/${ma}`;
  if (loai === 'THAY_DOI_HOP_DONG') return `thay-doi/${ma}`;
  if (loai === 'HOP_DONG') return `hop-dong/${ma}`;
  if (loai === 'KY_THANH_TOAN') return `thanh-toan/${ma}`;
  if (loai === 'MAY') return `may/${ma}`;
  if (loai === 'CO_HOI_DU_THAU') return `dau-thau/co-hoi/${ma}`;
  if (!duAnId) return null;
  if (loai === 'TON_TAI') return `du-an/${duAnId}/hien-truong/ton-tai/${ma}`;
  if (loai === 'DE_TRINH') return `du-an/${duAnId}/hien-truong/de-trinh/${ma}`;
  if (loai === 'HOI_DAP') return `du-an/${duAnId}/hien-truong/hoi-dap/${ma}`;
  if (loai === 'TAI_LIEU_KHO') return `du-an/${duAnId}/kho-ho-so/tai-lieu/${ma}`;
  return null;
}

export function memberRoleLabel(role: string): string {
  if (role === 'QUAN_TRI_NHOM') return 'Quản trị nhóm';
  if (role === 'THANH_VIEN') return 'Thành viên';
  return role;
}

export function activeMembers(members: ChatMember[]): ChatMember[] {
  return members.filter((member) => !member.daRoi);
}

/** `@tất cả` chỉ quản trị nhóm, khi số người đang ở nhóm vượt ngưỡng cấu hình (mặc định 20). */
export function allowMentionAll(role: string, activeCount: number, threshold: number): boolean {
  return role === 'QUAN_TRI_NHOM' && activeCount > threshold;
}

export function mentionQuery(text: string, cursor: number, names: string[]): string | null {
  const upto = text.slice(0, Math.max(0, cursor));
  const at = upto.lastIndexOf('@');
  if (at < 0) return null;
  const prev = at === 0 ? '' : (upto[at - 1] ?? '');
  if (prev && !/\s/.test(prev)) return null;
  const query = upto.slice(at + 1);
  if (query.includes('\n') || query.length > 80) return null;
  const trimmed = query.trimEnd();
  if (query.endsWith(' ') || query.endsWith('\t')) {
    const folded = foldText(trimmed);
    const exact = names.some((name) => foldText(name) === folded) || folded === foldText('tất cả');
    const prefix = names.some((name) => foldText(name).startsWith(folded));
    if (exact || !prefix) return null;
  }
  return trimmed;
}

export function mentionSuggestions(
  members: { id: string; hoTen: string; daRoi?: boolean }[],
  query: string,
  selfId: string,
  allowAll: boolean,
): MentionChoice[] {
  const needle = foldText(query.trim());
  const people = members
    .filter((member) => !member.daRoi && member.id !== selfId && (!needle || foldText(member.hoTen).includes(needle)))
    .slice(0, 8)
    .map((member) => ({ id: member.id, label: member.hoTen, all: false }));
  const allNeedle = !needle || foldText('tất cả').includes(needle) || foldText('tat ca').startsWith(needle) || needle.startsWith('tat');
  if (allowAll && allNeedle) return [{ id: '*', label: 'tất cả', all: true }, ...people];
  return people;
}

export function insertMention(text: string, cursor: number, label: string): { text: string; cursor: number } {
  const upto = text.slice(0, Math.max(0, cursor));
  const at = upto.lastIndexOf('@');
  const start = at >= 0 ? at : cursor;
  const next = `${text.slice(0, start)}@${label} ${text.slice(cursor)}`;
  const caret = start + label.length + 2;
  return { text: next, cursor: caret };
}

export function mentionsIn(text: string, members: { id: string; hoTen: string }[], selfId: string, allowAll: boolean): { ids: string[]; all: boolean } {
  const all = allowAll && (text.includes('@tất cả') || foldText(text).includes('@tat ca'));
  const ids = members.filter((member) => member.id !== selfId && member.hoTen && text.includes(`@${member.hoTen}`)).map((member) => member.id);
  return { ids, all };
}

export function parseCoordinate(value: string, limit: number): string | null {
  const text = value.trim().replace(',', '.');
  if (!/^-?\d+(\.\d{1,6})?$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < -limit || parsed > limit) return null;
  return text;
}

export function formatCoordinate(value: number, limit: number): string | null {
  if (!Number.isFinite(value) || value < -limit || value > limit) return null;
  const text = value.toFixed(6).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return parseCoordinate(text, limit);
}

export function copyableText(message: ChatMessage): string {
  if (message.daThuHoi) return message.nhan ?? RECALLED_TEXT;
  if (message.noiDung?.trim()) return message.noiDung;
  if (message.viTri) return [message.viTri.nhan, `${message.viTri.viDo}, ${message.viTri.kinhDo}`].filter(Boolean).join(' — ');
  if (message.tep.length) return message.tep.map((file) => file.tenTep).join(', ');
  return '';
}

export function isImageFile(file: ChatFile): boolean {
  return file.coThuNho || file.loaiTep.startsWith('image/');
}

export function canManageMembers(detail: ChatDetail): boolean {
  return detail.cuaToi.vaiTro === 'QUAN_TRI_NHOM' && !detail.cuaToi.daRoi && !detail.daLuuTru && (detail.loai === 'NHOM' || detail.loai === 'DOI_TUONG');
}

export const NOTIFY_LEVELS: { id: 'TAT_CA' | 'CHI_NHAC_TEN' | 'TAT'; label: string }[] = [
  { id: 'TAT_CA', label: 'Tất cả tin' },
  { id: 'CHI_NHAC_TEN', label: 'Chỉ khi được nhắc tên' },
  { id: 'TAT', label: 'Tắt' },
];
