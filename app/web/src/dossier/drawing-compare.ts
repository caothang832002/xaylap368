// SX-8 (docs/73): hàm thuần của màn hình so sánh chồng lớp và đánh dấu trên bản vẽ.
// Tọa độ là phần vạn (0–10000). Giao diện không tự tìm chỗ khác: máy chủ trả vùng tô.

import { defaultComparePair } from './drawing-catalog';

export const DIFF_LABELS: Record<string, string> = { THEM: 'Thêm', MAT: 'Mất', DOI: 'Dời' };
export const MARKUP_KIND_LABELS: Record<string, string> = { GHI_CHU: 'Ghi chú', KHUNG: 'Khung', TO: 'Tô', MUI_TEN: 'Mũi tên' };
export const MARKUP_COLOR_LABELS: Record<string, string> = { DO: 'Đỏ', VANG: 'Vàng', XANH: 'Xanh', XANH_DAM: 'Xanh đậm' };
export const MARKUP_COLOR_CLASS: Record<string, string> = { DO: 'ui-danh-dau-do', VANG: 'ui-danh-dau-vang', XANH: 'ui-danh-dau-xanh', XANH_DAM: 'ui-danh-dau-xanh-dam' };

export const MIN_MARK_BP = 50;

export interface OverlayRevision {
  id: string;
  thuTu: number;
  kyHieu: string;
  trangThai: string;
}

/** Cặp so sánh: hai bản đã duyệt mới nhất; chưa đủ thì hai phiên bản còn lại mới nhất (bỏ bản hủy). */
export function overlayPair(revisions: OverlayRevision[]): [string, string] | null {
  const [older, newer] = defaultComparePair(revisions);
  if (older && newer) return [older, newer];
  const live = revisions.filter((row) => row.trangThai !== 'HUY').sort((a, b) => a.thuTu - b.thuTu);
  if (live.length < 2) return null;
  return [live[live.length - 2]!.id, live[live.length - 1]!.id];
}

export function percentBox(xBp: number, yBp: number, wBp: number, hBp: number): { left: string; top: string; width: string; height: string } {
  return { left: `${xBp / 100}%`, top: `${yBp / 100}%`, width: `${wBp / 100}%`, height: `${hBp / 100}%` };
}

export function boxFromCorners(
  a: { xPhanVan: number; yPhanVan: number },
  b: { xPhanVan: number; yPhanVan: number },
): { xPhanVan: number; yPhanVan: number; rongPhanVan: number; caoPhanVan: number } {
  const xPhanVan = Math.min(a.xPhanVan, b.xPhanVan);
  const yPhanVan = Math.min(a.yPhanVan, b.yPhanVan);
  return { xPhanVan, yPhanVan, rongPhanVan: Math.abs(a.xPhanVan - b.xPhanVan), caoPhanVan: Math.abs(a.yPhanVan - b.yPhanVan) };
}

export function markTooSmall(kind: string, box: { rongPhanVan: number; caoPhanVan: number }): boolean {
  if (kind === 'GHI_CHU') return false;
  if (kind === 'MUI_TEN') return box.rongPhanVan < MIN_MARK_BP && box.caoPhanVan < MIN_MARK_BP;
  return box.rongPhanVan < MIN_MARK_BP || box.caoPhanVan < MIN_MARK_BP;
}

export function pageNumber(value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n < 1) return 1;
  return Math.min(n, 500);
}
