// Issue #52 ca X16: bộ lọc của Tổng quan (giai đoạn, khu vực, đội) nằm trên địa chỉ trang (#/tong-quan[/<thẻ>]?giaiDoan=…&khuVucId=…&doiId=…).
// Nhờ vậy bấm đèn đỏ hay "Xem thi công" (đổi thẻ), bấm Quay lại / Tiến tới, tải lại trang hoặc gửi đường dẫn cho người khác đều giữ
// nguyên bộ lọc. Trước đây bộ lọc chỉ nằm trong bộ nhớ của trang và đường dẫn của đèn đỏ không mang theo.
import { EMPTY_UNIT_FILTER, unitFilterParams, type UnitFilter } from '../org/model';
import { href } from '../router';

export interface OverviewFilters {
  phase: string;
  unit: UnitFilter;
}

const ID = /^[0-9A-Za-z_-]{1,64}$/;

/** Đọc bộ lọc từ phần `?…` của địa chỉ (giá trị lạ thì bỏ qua). */
export function readOverviewFilters(hash: string): OverviewFilters {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const pick = (key: string) => {
    const value = params.get(key) ?? '';
    return ID.test(value) ? value : '';
  };
  return { phase: pick('giaiDoan'), unit: { ...EMPTY_UNIT_FILTER, khuVucId: pick('khuVucId'), doiId: pick('doiId') } };
}

/** Chuỗi `?…` của bộ lọc (rỗng khi không lọc). */
export function overviewFilterQuery(f: OverviewFilters): string {
  const params = new URLSearchParams([...(f.phase ? [['giaiDoan', f.phase]] : []), ...unitFilterParams(f.unit)]);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Đường dẫn tới một thẻ của Tổng quan, giữ bộ lọc. */
export function overviewHref(tab: 'tien' | 'thi-cong' | 'vat-tu' | string, f: OverviewFilters): string {
  return href(`tong-quan${tab && tab !== 'tien' ? `/${tab}` : ''}${overviewFilterQuery(f)}`);
}

/**
 * GD-25c (góp ý GY-0004, 18/12/2026): bảng mở sẵn ở đầu Tổng quan qua tham số `bang`. Hiện có một bảng: phải thu quá hạn theo dự án,
 * đích của ô "Phải thu đã quá hạn" toàn công ty (trước đây ô này dẫn tới Nhắc hạn, không ra bảng công nợ).
 */
export const OVERDUE_RECEIVABLES_TABLE = 'phai-thu-qua-han';
export const OVERDUE_RECEIVABLES_PATH = `tong-quan?bang=${OVERDUE_RECEIVABLES_TABLE}`;
/** Góp ý GY-0004 (mở lại 19/12/2026): bảng còn phải thu theo dự án — đích của "Xem theo dự án" ở khối công nợ theo chủ đầu tư. */
export const RECEIVABLES_TABLE = 'phai-thu';
export const RECEIVABLES_PATH = `tong-quan?bang=${RECEIVABLES_TABLE}`;
const OVERVIEW_TABLES = [OVERDUE_RECEIVABLES_TABLE, RECEIVABLES_TABLE] as const;
export type OverviewTable = (typeof OVERVIEW_TABLES)[number];

/** Bảng mở sẵn theo địa chỉ (giá trị lạ thì null). */
export function readOverviewTable(hash: string): OverviewTable | null {
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const value = new URLSearchParams(query).get('bang');
  return OVERVIEW_TABLES.find((table) => table === value) ?? null;
}

/** Đường dẫn tới bảng phải thu quá hạn, giữ bộ lọc Giai đoạn, Khu vực, Đội. */
export function overdueReceivablesHref(f?: OverviewFilters): string {
  return tableHref(OVERDUE_RECEIVABLES_TABLE, f);
}

/** Đường dẫn tới bảng còn phải thu theo dự án, giữ bộ lọc (GY-0004). */
export function receivablesHref(f?: OverviewFilters): string {
  return tableHref(RECEIVABLES_TABLE, f);
}

function tableHref(table: OverviewTable, f?: OverviewFilters): string {
  const query = f ? overviewFilterQuery(f) : '';
  return href(`tong-quan${query ? `${query}&` : '?'}bang=${table}`);
}

/** Ghi bộ lọc lên địa chỉ trang hiện tại mà không tạo thêm bước Quay lại và không phát sự kiện đổi trang. */
export function syncOverviewFilters(f: OverviewFilters): void {
  if (typeof window === 'undefined') return;
  const hash = window.location.hash || '#/tong-quan';
  const base = hash.includes('?') ? hash.slice(0, hash.indexOf('?')) : hash;
  // GD-25c: giữ tham số bảng đang mở (bảng phải thu quá hạn) để Quay lại từ sổ công nợ vẫn về bảng đó.
  const query = overviewFilterQuery(f);
  const table = readOverviewTable(hash);
  const next = `${base}${query}${table ? `${query ? '&' : '?'}bang=${table}` : ''}`;
  if (next !== hash) window.history.replaceState(window.history.state, '', next);
}
