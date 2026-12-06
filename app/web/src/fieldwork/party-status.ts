// M27-4 (docs/58 mục F.6 số 2): nhãn, lọc và nút cập nhật trạng thái theo từng bên.
// Máy chủ vẫn là nơi quyết định quyền (decidePartyUpdate). Ở đây chỉ ẩn bớt nút và kiểm tra ô trống trước khi gửi.
import type { Tone } from '../components/ui';

export const PARTY_SIDES = ['NHA_THAU', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;
export const PARTY_STATES = ['CHUA_XEM', 'DANG_XEM', 'DONG_Y', 'KHONG_DONG_Y', 'CAN_BO_SUNG', 'KHONG_AP_DUNG'] as const;
export type PartySide = (typeof PARTY_SIDES)[number];
export type PartyState = (typeof PARTY_STATES)[number];
export type PartyObjectType = 'TON_TAI' | 'HOI_DAP' | 'DE_TRINH' | 'NCR';
export type PartyUpdateMode = 'tu-cap-nhat' | 'nha-thau' | 'ghi-nhan-ho';

export const PARTY_LABELS: Record<PartySide, string> = {
  NHA_THAU: 'Nhà thầu',
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
};

export const PARTY_STATE_LABELS: Record<PartyState, string> = {
  CHUA_XEM: 'Chưa xem',
  DANG_XEM: 'Đang xem',
  DONG_Y: 'Đồng ý',
  KHONG_DONG_Y: 'Không đồng ý',
  CAN_BO_SUNG: 'Cần bổ sung',
  KHONG_AP_DUNG: 'Không áp dụng',
};

export const PARTY_STATE_TONE: Record<PartyState, Tone> = {
  CHUA_XEM: 'nhap',
  DANG_XEM: 'cho',
  DONG_Y: 'dat',
  KHONG_DONG_Y: 'loi',
  CAN_BO_SUNG: 'cho',
  KHONG_AP_DUNG: 'nhap',
};

/** Quyền xử lý đối tượng ở M10, cùng bảng với máy chủ (không thêm quyền mới). */
const PROCESS: Record<PartyObjectType, readonly string[]> = {
  TON_TAI: ['TON_TAI_SUA'],
  HOI_DAP: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
  DE_TRINH: ['DE_TRINH_LAP', 'DE_TRINH_TRA_LOI'],
  // M31-7: cùng quyền với máy chủ (party-status.ts NCR: CHAT_LUONG_LAP). Không thêm quyền mới.
  NCR: ['CHAT_LUONG_LAP'],
};

export interface PartyCurrent {
  ben: string;
  trangThai: string;
}

export interface PartyFilter {
  ben: '' | PartySide;
  trangThai: '' | PartyState;
}

export const EMPTY_PARTY_FILTER: PartyFilter = { ben: '', trangThai: '' };

export interface PartyViewer {
  external: boolean;
  roles: readonly string[];
  permissions: readonly string[];
}

export interface PartyTarget {
  ben: PartySide;
  mode: PartyUpdateMode;
}

export interface PartyAccountFlags {
  TU_VAN_GIAM_SAT: boolean;
  CHU_DAU_TU: boolean;
}

export function partyStateLabel(state: string): string {
  return (PARTY_STATE_LABELS as Record<string, string>)[state] ?? state;
}

export function partyStateTone(state: string): Tone {
  return (PARTY_STATE_TONE as Record<string, Tone>)[state] ?? 'nhap';
}

/** Chưa tải xong thì `undefined` (chưa lọc). Đã tải mà không có dòng thì mảng rỗng. */
export function rowParties(ready: boolean, byId: ReadonlyMap<string, PartyCurrent[]>, id: string): PartyCurrent[] | undefined {
  if (!ready) return undefined;
  return byId.get(id) ?? [];
}

/** Lọc theo bên và trạng thái hiện tại của bên đó. Chưa tải thì giữ nguyên danh sách. */
export function matchesPartyFilter(current: readonly PartyCurrent[] | undefined, filter: PartyFilter): boolean {
  if (!filter.ben && !filter.trangThai) return true;
  if (!current) return true;
  if (filter.ben && filter.trangThai) return current.some((row) => row.ben === filter.ben && row.trangThai === filter.trangThai);
  if (filter.ben) return current.some((row) => row.ben === filter.ben);
  return current.some((row) => row.trangThai === filter.trangThai);
}

/** Cột thẻ theo trạng thái chính: đủ các trạng thái đã biết, rồi trạng thái lạ nếu có. */
export function columnsOf(rows: readonly { trangThai: string }[], order: readonly string[]): string[] {
  const known = order.filter((status, index) => order.indexOf(status) === index);
  const extra = [...new Set(rows.map((row) => row.trangThai))].filter((status) => !known.includes(status));
  return [...known, ...extra];
}

export function allPartiesAgreed(current: readonly { trangThai: string }[]): boolean {
  return current.length > 0 && current.every((row) => row.trangThai === 'DONG_Y');
}

/** Ba chấm: bên không có dòng thì "Không theo dõi". */
export function partyDotText(current: readonly PartyCurrent[] | undefined): string {
  return PARTY_SIDES.map((party) => {
    const state = current?.find((row) => row.ben === party)?.trangThai;
    return `${PARTY_LABELS[party]}: ${state ? partyStateLabel(state) : 'Không theo dõi'}`;
  }).join(', ');
}

export function partyActionLabel(target: PartyTarget): string {
  const name = PARTY_LABELS[target.ben].toLowerCase();
  return target.mode === 'ghi-nhan-ho' ? `Ghi nhận hộ cột ${name}` : `Cập nhật cột ${name}`;
}

/**
 * Nút trên chi tiết. Tài khoản ngoài chỉ cột của bên mình.
 * Người trong công ty: cột nhà thầu (cập nhật trực tiếp) và ghi nhận hộ bên ngoài khi bên đó chưa có tài khoản.
 */
export function partyUpdateTargets(viewer: PartyViewer, objectType: PartyObjectType, tracked: readonly string[], accounts: PartyAccountFlags | null): PartyTarget[] {
  if (viewer.external) {
    return PARTY_SIDES.filter((party) => party !== 'NHA_THAU' && viewer.roles.includes(party) && tracked.includes(party)).map((ben) => ({ ben, mode: 'tu-cap-nhat' as const }));
  }
  if (!PROCESS[objectType].some((permission) => viewer.permissions.includes(permission))) return [];
  const targets: PartyTarget[] = [];
  if (tracked.includes('NHA_THAU')) targets.push({ ben: 'NHA_THAU', mode: 'nha-thau' });
  if (!accounts) return targets;
  for (const party of ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const) {
    if (tracked.includes(party) && accounts[party] === false) targets.push({ ben: party, mode: 'ghi-nhan-ho' });
  }
  return targets;
}

export interface PartyUpdateForm {
  ben: PartySide;
  trangThai: string;
  ghiChu: string;
  tenNguoi: string;
}

/** Thân yêu cầu cập nhật. Cột tự cập nhật không gửi tên người hay tệp. */
export function toPartyPayload(form: PartyUpdateForm, mode: PartyUpdateMode, tepDinhKemId: string | null): { ben: PartySide; trangThai: string; ghiChu: string | null; tenNguoi?: string; tepDinhKemId?: string } {
  if (!form.trangThai) throw new Error('Cần chọn trạng thái.');
  const ghiChu = form.ghiChu.trim() || null;
  if (mode === 'ghi-nhan-ho') {
    if (!form.tenNguoi.trim()) throw new Error('Ghi nhận hộ phải ghi tên người của bên đó.');
    if (!tepDinhKemId) throw new Error('Ghi nhận hộ phải đính kèm văn bản hoặc tệp.');
    return { ben: form.ben, trangThai: form.trangThai, ghiChu, tenNguoi: form.tenNguoi.trim(), tepDinhKemId };
  }
  return { ben: form.ben, trangThai: form.trangThai, ghiChu };
}
