// M22-4 (docs/55 mục 3.2): tiện ích chung của các công cụ đọc số liệu.
import { parseInput, zDate } from '../../common/validation.js';
import { today } from '../../contracts/versioning.js';
import type { ToolCell, ToolContext, ToolParams } from '../types.js';

export const money = (v: bigint | null | undefined): ToolCell => (v === null || v === undefined ? null : v.toString());
export const num = (v: number | null | undefined): ToolCell => (v === null || v === undefined ? null : v);

/** Ngày "tính đến" của công cụ: `denNgay` của câu hỏi, không có thì hôm nay. */
export function asOf(p: ToolParams): Date {
  return p.denNgay ? parseInput(zDate, p.denNgay) : today();
}

export function asOfIso(p: ToolParams): string {
  return asOf(p).toISOString().slice(0, 10);
}

/** Đọc một lần trong lượt (nhiều công cụ cùng dùng bảng tổng quan của phân hệ gốc). */
export function memo<T>(ctx: ToolContext, key: string, load: () => Promise<T>): Promise<T> {
  let hit = ctx.memo.get(key) as Promise<T> | undefined;
  if (!hit) {
    hit = load();
    ctx.memo.set(key, hit);
  }
  return hit;
}

/** Dòng thuộc dự án công cụ được đọc và (nếu câu hỏi nêu) đúng dự án đó. */
export function inScope(ctx: ToolContext, p: ToolParams, projectId: string | null): boolean {
  if (p.duAnId && projectId !== p.duAnId) return false;
  return ctx.allowed(projectId);
}
