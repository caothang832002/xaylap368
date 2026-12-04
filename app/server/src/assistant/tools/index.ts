// M22-4 (docs/55 mục 3.2): DANH MỤC công cụ đọc số liệu của trợ lý — đăng ký theo phân hệ ĐÃ CÓ. Công cụ của phân hệ chưa làm xong thì
// không đăng ký (câu hỏi mẫu gắn công cụ đó tự ẩn). Mọi công cụ chỉ đọc.
import type { ToolDefinition, ToolSpec } from '../types.js';
import { CAMERA_TOOLS } from './camera-tools.js';
import { COMMAND_TOOLS } from './command-tools.js';
import { OUTPUT_TOOLS, OVERVIEW_TOOLS } from './overview-tools.js';
import { REMINDER_TOOLS } from './reminder-tools.js';

export const ASSISTANT_TOOLS: readonly ToolDefinition[] = [...OVERVIEW_TOOLS, ...OUTPUT_TOOLS, ...REMINDER_TOOLS, ...COMMAND_TOOLS, ...CAMERA_TOOLS];

export function findTool(code: string): ToolDefinition | null {
  return ASSISTANT_TOOLS.find((t) => t.ma === code) ?? null;
}

/** Danh mục gửi cho nhà cung cấp lập kế hoạch: chỉ mã, mô tả, tham số — KHÔNG có dữ liệu. */
export function toolCatalog(tools: readonly ToolDefinition[] = ASSISTANT_TOOLS): ToolSpec[] {
  return tools.map((t) => ({ ma: t.ma, moTa: t.moTa, thamSo: ['duAnId (tùy chọn)', 'tuNgay (YYYY-MM-DD, tùy chọn)', 'denNgay (YYYY-MM-DD, tùy chọn)'] }));
}
