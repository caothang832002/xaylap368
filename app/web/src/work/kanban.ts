// M30-2 (docs/63 mục 4.1, 6.1): quy tắc kéo thả và đường dẫn bảng việc.
// Máy chủ quyết bước hợp lệ. Các hàm này chỉ đọc `buocChuyen`, không tự suy quyền.
import { TASK_STATUS_LABELS } from './model';

/** Cùng thứ tự `BOARD_COLUMNS` của máy chủ. */
export const KANBAN_COLUMN_ORDER = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'HOAN_THANH', 'TAM_DUNG', 'TU_CHOI_NHAN', 'HUY'] as const;

const FOLDED = new Set<string>(['TAM_DUNG', 'TU_CHOI_NHAN', 'HUY']);

/** Cùng 8 mã màu với `LABEL_COLORS` của máy chủ. */
export const LABEL_COLORS = ['dp-mau-0', 'dp-mau-1', 'dp-mau-2', 'dp-mau-3', 'dp-mau-4', 'dp-mau-5', 'dp-mau-6', 'dp-mau-7'] as const;

export const LABEL_COLOR_NAMES: Record<(typeof LABEL_COLORS)[number], string> = {
  'dp-mau-0': 'Xanh nhạt',
  'dp-mau-1': 'Lục nhạt',
  'dp-mau-2': 'Vàng nhạt',
  'dp-mau-3': 'Hồng nhạt',
  'dp-mau-4': 'Chàm nhạt',
  'dp-mau-5': 'Lam ngọc',
  'dp-mau-6': 'Cam nhạt',
  'dp-mau-7': 'Tím nhạt',
};

export const LABEL_SCOPE_LABELS: Record<string, string> = {
  CA_NHAN: 'Cá nhân',
  DON_VI: 'Đơn vị',
  DU_AN: 'Dự án',
  CONG_TY: 'Công ty',
};

export const DRAG_THRESHOLD = 8;
export const INVALID_DROP = 'Không chuyển được sang trạng thái này.';

const ACTION_PATH: Record<string, string> = {
  NHAN: 'nhan',
  TU_CHOI: 'tu-choi',
  BAT_DAU: 'bat-dau',
  BAO_XONG: 'bao-xong',
  DUYET_KET_QUA: 'duyet-ket-qua',
  TRA_LAI: 'tra-lai',
  TAM_DUNG: 'tam-dung',
  TIEP_TUC: 'tiep-tuc',
  HUY: 'huy',
};

export const STEP_DIALOG_TITLE: Record<string, string> = {
  BAO_XONG: 'Báo xong',
  TU_CHOI: 'Từ chối nhận',
  TRA_LAI: 'Trả lại',
  TAM_DUNG: 'Tạm dừng',
  HUY: 'Hủy việc',
  DUYET_KET_QUA: 'Duyệt kết quả',
};

export function isFoldedColumn(status: string): boolean {
  return FOLDED.has(status);
}

export function columnLabel(status: string): string {
  return TASK_STATUS_LABELS[status] ?? status;
}

export interface KanbanStep {
  den: string;
  ma: string;
  batBuoc: string[];
}

export interface KanbanBlock {
  den: string;
  ma: string;
  lyDo: string;
}

export interface KanbanMoves {
  buoc: KanbanStep[];
  chan: KanbanBlock[];
}

export interface KanbanLabel {
  id: string;
  ten: string;
  mau: string;
  dangDung: boolean;
}

export interface KanbanCard {
  id: string;
  so: string;
  tieuDe: string;
  trangThai: string;
  uuTien: string;
  nguoiThucHien: { id: string; hoTen: string };
  nguoiGiao: { id: string; hoTen: string };
  hanHieuLuc: string;
  hanChiNgay?: boolean;
  quaHan: boolean;
  duAnId: string | null;
  donViId: string | null;
  nhan: KanbanLabel[];
  buocChuyen: KanbanMoves;
  phanTram?: number;
  /** Phần vạn. Khi có thì ưu tiên hơn `phanTram`. Bảng việc gửi kèm nguồn (M30-4). */
  phanTramHieuLuc?: number;
  nguonTienDo?: string;
  duKienTre?: boolean;
  viecCon?: { xong: number; tong: number };
  danhMuc?: { xong: number; tong: number };
}

export interface KanbanColumn {
  trangThai: string;
  the: KanbanCard[];
  an: number;
}

export interface KanbanRow {
  nguoiThucHien: { id: string; hoTen: string };
  soViec: number;
  cot: KanbanColumn[];
}

export interface KanbanBoard {
  cat: boolean;
  thongBao: string | null;
  tong: number;
  gioiHan: number;
  anTheoCot?: Record<string, number>;
  cot: KanbanColumn[];
  hang: KanbanRow[] | null;
}

export interface LabelCatalogItem {
  id: string;
  ten: string;
  mau: string;
  phamVi: string;
  dangDung: boolean;
}

export type DueFilter = '' | 'QUA_HAN' | 'HOM_NAY' | 'TUAN_NAY' | 'KHOANG';
export type PriorityFilter = '' | 'THAP' | 'BINH_THUONG' | 'CAO' | 'KHAN';
export type ProjectLinkFilter = '' | 'CO' | 'KHONG';
export type ScopeFilter = '' | 'TOI' | 'DON_VI' | 'DU_AN';
export type LabelMatchFilter = '' | 'BAT_KY' | 'TAT_CA';

/** `gomNguoi` và `tenBoLoc` là trạng thái màn hình, không nằm trong bộ lọc đã lưu. */
export interface KanbanFilter {
  duAnId: string;
  nguoiThucHienId: string;
  nguoiGiaoId: string;
  nhanIds: string[];
  kieuNhan: LabelMatchFilter;
  han: DueFilter;
  tuNgay: string;
  denNgay: string;
  uuTien: PriorityFilter;
  ganDuAn: ProjectLinkFilter;
  phamVi: ScopeFilter;
  hoanThanhNgay: string;
  gomNguoi: boolean;
  tenBoLoc: string;
}

export interface SavedKanbanFilter {
  ten: string;
  duAnId?: string;
  nguoiThucHienId?: string;
  nguoiGiaoId?: string;
  nhanIds?: string[];
  kieuNhan?: 'BAT_KY' | 'TAT_CA';
  han?: Exclude<DueFilter, ''>;
  tuNgay?: string;
  denNgay?: string;
  uuTien?: Exclude<PriorityFilter, ''>;
  ganDuAn?: Exclude<ProjectLinkFilter, ''>;
  phamVi?: Exclude<ScopeFilter, ''>;
  hoanThanhNgay?: number;
}

export interface PersonOption {
  id: string;
  hoTen: string;
}

export type DropDecision =
  | { kind: 'goi-ngay'; step: KanbanStep; path: string }
  | { kind: 'hop-thoai'; step: KanbanStep }
  | { kind: 'o-lai'; lyDo: string };

export function emptyKanbanFilter(): KanbanFilter {
  return {
    duAnId: '',
    nguoiThucHienId: '',
    nguoiGiaoId: '',
    nhanIds: [],
    kieuNhan: '',
    han: '',
    tuNgay: '',
    denNgay: '',
    uuTien: '',
    ganDuAn: '',
    phamVi: '',
    hoanThanhNgay: '14',
    gomNguoi: false,
    tenBoLoc: '',
  };
}

export function actionPath(ma: string): string | null {
  return ACTION_PATH[ma] ?? null;
}

/** Báo xong luôn mở hộp thoại. Bước có dữ liệu bắt buộc cũng vậy. */
export function stepNeedsDialog(step: KanbanStep): boolean {
  return step.ma === 'BAO_XONG' || step.batBuoc.length > 0;
}

export function decideDrop(moves: KanbanMoves, targetStatus: string): DropDecision {
  const step = moves.buoc.find((item) => item.den === targetStatus);
  if (step) {
    if (stepNeedsDialog(step)) return { kind: 'hop-thoai', step };
    const path = actionPath(step.ma);
    if (!path) return { kind: 'o-lai', lyDo: INVALID_DROP };
    return { kind: 'goi-ngay', step, path };
  }
  const blocked = moves.chan.filter((item) => item.den === targetStatus);
  if (blocked.length > 0) return { kind: 'o-lai', lyDo: blocked.map((item) => item.lyDo).join(' ') };
  return { kind: 'o-lai', lyDo: INVALID_DROP };
}

/** Cột đang cầm thẻ được thả vào. Cùng cột thì giao diện bỏ qua, không hỏi hàm này. */
export function droppableStatuses(moves: KanbanMoves): Set<string> {
  return new Set(moves.buoc.map((step) => step.den));
}

const BLOCK_DRAG = 'button, input, select, textarea, label, [role="menu"]';

/** Liên kết vẫn kéo được. Nút, ô nhập và menu thì không. */
export function blocksDrag(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(BLOCK_DRAG));
}

/**
 * Cột dưới con trỏ. Bỏ qua chính thẻ đang kéo.
 * `elementFromPoint` trước, rồi `elementsFromPoint` (jsdom thường không bố trí được phần tử).
 */
export function columnFromPoint(x: number, y: number, ignore: Element | null): Element | null {
  const nodes: Element[] = [];
  const top = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null;
  if (top) nodes.push(top);
  const list = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(x, y) : [];
  for (const node of list) nodes.push(node);
  const seen = new Set<Element>();
  for (const node of nodes) {
    if (seen.has(node)) continue;
    seen.add(node);
    if (ignore && (node === ignore || ignore.contains(node))) continue;
    const column = node.closest('[data-cot]');
    if (!column) continue;
    if (ignore && (column === ignore || ignore.contains(column))) continue;
    return column;
  }
  return null;
}

/** Chữ cái đầu theo cụm ký tự, hoa tiếng Việt. Tên trống thì "?". */
export function nameInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const first = [...trimmed][0] ?? '';
  return first ? first.toLocaleUpperCase('vi') : '?';
}

export function visibleLabels(labels: readonly KanbanLabel[], max = 3): { shown: KanbanLabel[]; extra: number } {
  return { shown: labels.slice(0, max), extra: Math.max(0, labels.length - max) };
}

/** Phần trăm 0–100 để vẽ thanh. Không có số thì `null` (không vẽ 0% giả). */
export function barPercent(card: { phanTramHieuLuc?: number; phanTram?: number }): number | null {
  if (typeof card.phanTramHieuLuc === 'number' && Number.isFinite(card.phanTramHieuLuc)) {
    return Math.min(100, Math.max(0, Math.round(card.phanTramHieuLuc / 100)));
  }
  if (typeof card.phanTram === 'number' && Number.isFinite(card.phanTram)) {
    return Math.min(100, Math.max(0, Math.round(card.phanTram)));
  }
  return null;
}

export function progressSourceLabel(source: string | undefined): string | null {
  if (source === 'BAO') return 'báo';
  if (source === 'CHAM') return 'chấm';
  if (source === 'MAY_TINH') return 'máy tính';
  return null;
}

const LABEL_COLOR = /^dp-mau-[0-7]$/;

export function labelClass(mau: string): string {
  return LABEL_COLOR.test(mau) ? `ui-kanban-nhan ui-${mau}` : 'ui-kanban-nhan';
}

function setParam(params: URLSearchParams, key: string, value: string): void {
  if (value) params.set(key, value);
}

/** Bỏ trường trống. Không gửi khoảng hạn khi thiếu một ngày. Bỏ `hoanThanhNgay` khi là 14. */
export function boardPath(filter: KanbanFilter): string {
  const params = new URLSearchParams();
  setParam(params, 'duAnId', filter.duAnId);
  setParam(params, 'nguoiThucHienId', filter.nguoiThucHienId);
  setParam(params, 'nguoiGiaoId', filter.nguoiGiaoId);
  if (filter.nhanIds.length > 0) {
    params.set('nhanIds', filter.nhanIds.join(','));
    params.set('kieuNhan', filter.kieuNhan === 'TAT_CA' ? 'TAT_CA' : 'BAT_KY');
  }
  if (filter.han === 'KHOANG') {
    if (filter.tuNgay && filter.denNgay && filter.tuNgay <= filter.denNgay) {
      params.set('han', 'KHOANG');
      params.set('tuNgay', filter.tuNgay);
      params.set('denNgay', filter.denNgay);
    }
  } else {
    setParam(params, 'han', filter.han);
  }
  setParam(params, 'uuTien', filter.uuTien);
  setParam(params, 'ganDuAn', filter.ganDuAn);
  setParam(params, 'phamVi', filter.phamVi);
  if (/^\d+$/.test(filter.hoanThanhNgay) && filter.hoanThanhNgay !== '14') params.set('hoanThanhNgay', String(Number(filter.hoanThanhNgay)));
  if (filter.gomNguoi) params.set('gomNguoi', '1');
  const query = params.toString();
  return query ? `/cong-viec/bang?${query}` : '/cong-viec/bang';
}

export function applySaved(current: KanbanFilter, saved: SavedKanbanFilter): KanbanFilter {
  return {
    ...emptyKanbanFilter(),
    gomNguoi: current.gomNguoi,
    tenBoLoc: saved.ten,
    duAnId: saved.duAnId ?? '',
    nguoiThucHienId: saved.nguoiThucHienId ?? '',
    nguoiGiaoId: saved.nguoiGiaoId ?? '',
    nhanIds: saved.nhanIds ? [...saved.nhanIds] : [],
    kieuNhan: saved.kieuNhan ?? '',
    han: saved.han ?? '',
    tuNgay: saved.tuNgay ?? '',
    denNgay: saved.denNgay ?? '',
    uuTien: saved.uuTien ?? '',
    ganDuAn: saved.ganDuAn ?? '',
    phamVi: saved.phamVi ?? '',
    hoanThanhNgay: saved.hoanThanhNgay === undefined ? '14' : String(saved.hoanThanhNgay),
  };
}

export function toSavedBody(filter: KanbanFilter, ten: string): SavedKanbanFilter {
  const body: SavedKanbanFilter = { ten: ten.trim() };
  if (filter.duAnId) body.duAnId = filter.duAnId;
  if (filter.nguoiThucHienId) body.nguoiThucHienId = filter.nguoiThucHienId;
  if (filter.nguoiGiaoId) body.nguoiGiaoId = filter.nguoiGiaoId;
  if (filter.nhanIds.length > 0) {
    body.nhanIds = [...filter.nhanIds];
    body.kieuNhan = filter.kieuNhan === 'TAT_CA' ? 'TAT_CA' : 'BAT_KY';
  }
  if (filter.han === 'KHOANG') {
    if (filter.tuNgay && filter.denNgay && filter.tuNgay <= filter.denNgay) {
      body.han = 'KHOANG';
      body.tuNgay = filter.tuNgay;
      body.denNgay = filter.denNgay;
    }
  } else if (filter.han) body.han = filter.han;
  if (filter.uuTien) body.uuTien = filter.uuTien;
  if (filter.ganDuAn) body.ganDuAn = filter.ganDuAn;
  if (filter.phamVi) body.phamVi = filter.phamVi;
  if (/^\d+$/.test(filter.hoanThanhNgay)) {
    const days = Number(filter.hoanThanhNgay);
    if (days !== 14) body.hoanThanhNgay = days;
  }
  return body;
}

export function peopleOptions(people: readonly PersonOption[], cards: readonly KanbanCard[]): PersonOption[] {
  const map = new Map<string, string>();
  for (const person of people) if (person.id) map.set(person.id, person.hoTen);
  for (const card of cards) {
    if (!map.has(card.nguoiThucHien.id)) map.set(card.nguoiThucHien.id, card.nguoiThucHien.hoTen);
    if (!map.has(card.nguoiGiao.id)) map.set(card.nguoiGiao.id, card.nguoiGiao.hoTen);
  }
  return [...map.entries()]
    .map(([id, hoTen]) => ({ id, hoTen }))
    .sort((a, b) => a.hoTen.localeCompare(b.hoTen, 'vi') || a.id.localeCompare(b.id));
}

/** Thẻ lấy từ `cot` (máy chủ luôn trả cột, kể cả khi có `hang`). */
export function cardsOf(board: KanbanBoard): KanbanCard[] {
  return board.cot.flatMap((column) => column.the);
}

export interface ColumnGroup {
  key: string;
  title: string | null;
  cot: KanbanColumn[];
}

export function columnGroups(board: KanbanBoard): ColumnGroup[] {
  if (board.hang && board.hang.length > 0) {
    return board.hang.map((row) => ({
      key: row.nguoiThucHien.id,
      title: `${row.nguoiThucHien.hoTen} — ${row.soViec} việc`,
      cot: row.cot,
    }));
  }
  return [{ key: 'bang', title: null, cot: board.cot }];
}
