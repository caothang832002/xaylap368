// M22-4 (docs/55 mục 3.2, 4.3): kiểu dữ liệu chung của trợ lý hỏi đáp.
// - Công cụ đọc số liệu khai báo trong mã (src/assistant/tools/*.ts), KHÔNG phải bảng; mỗi công cụ gọi đúng hàm đọc của phân hệ gốc
//   qua lớp lọc phạm vi và che trường của CHÍNH người hỏi. AI không truy vấn thẳng cơ sở dữ liệu.
// - Kết quả công cụ: các cột có kiểu + các dòng + nguồn bấm được. Tiền ghi dạng chuỗi số nguyên đồng (JSON không có BigInt);
//   số bị che theo quyền là `null` ("không được xem").
import type { Permission } from '../access/permissions.js';
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ReminderCenterService } from '../reminders/reminder-center.service.js';
import type { ForecastService } from '../command/forecast.service.js';

/** TIEN: số nguyên đồng (chuỗi). PHAN_VAN: tỷ lệ phần vạn (10000 = 100%). SO: số đếm, số ngày. NGAY: YYYY-MM-DD. CHU: chữ. */
export type ToolColumnKind = 'TIEN' | 'PHAN_VAN' | 'SO' | 'NGAY' | 'CHU';

export interface ToolColumn {
  khoa: string;
  nhan: string;
  kieu: ToolColumnKind;
  /**
   * Cột chữ có thể chứa tên người (mô tả của nhắc hạn, tiêu đề việc…). Bị bỏ khỏi dữ liệu gửi cho nhà cung cấp ngoài
   * (PL-17; bảng kê dữ liệu cá nhân M8-3).
   */
  caNhan?: boolean;
}

export type ToolCell = string | number | null;

export interface ToolSource {
  /** Loại bản ghi nguồn, ví dụ DU_AN, NHAC_HAN. */
  loai: string;
  ma: string;
  nhan: string;
  /** Đường dẫn trong ứng dụng (dạng "#/du-an/<mã>/tien-do"). */
  duongDan: string;
}

export interface ToolResult {
  congCu: string;
  tieuDe: string;
  cot: ToolColumn[];
  dong: Record<string, ToolCell>[];
  nguon: ToolSource[];
  /** Ghi chú cố định của phân hệ gốc (cách tính, phạm vi). */
  ghiChu: string[];
  /** Tổng hợp đếm (số dòng, số mục quá hạn…) — câu trả lời chỉ được nhắc số có ở đây hoặc trong các dòng. */
  tongHop: Record<string, number>;
}

export interface TimeRange {
  /** Cụm từ đã nhận ra ("tuần này"…), hoặc "hôm nay" khi câu hỏi không nói. */
  nhan: string;
  tuNgay: string;
  denNgay: string;
}

export interface ToolParams {
  duAnId?: string;
  tuNgay?: string;
  denNgay?: string;
}

export interface ToolCall {
  congCu: string;
  thamSo: ToolParams;
}

/** Một công cụ bị bỏ khỏi kế hoạch kèm lý do (ghi vết). */
export interface DroppedCall extends ToolCall {
  lyDo: string;
}

export interface ToolContext {
  prisma: PrismaService;
  center: ReminderCenterService;
  forecasts: ForecastService;
  me: UserContext;
  /** Dự án công cụ được đọc (đã giao giữa phạm vi trợ lý của người hỏi và quyền của công cụ). */
  allowed: (projectId: string | null) => boolean;
  /** Bộ nhớ đệm trong MỘT lượt (nhiều công cụ cùng đọc một bảng tổng quan). */
  memo: Map<string, Promise<unknown>>;
}

export interface ToolDefinition {
  ma: string;
  /** Mô tả cho người dùng và cho nhà cung cấp mô hình ngôn ngữ (không chứa dữ liệu). */
  moTa: string;
  phanHe: string;
  /** Quyền cần có (tất cả) ở dự án được đọc; rỗng = chỉ cần quyền trợ lý và phạm vi dự án. */
  quyen: readonly Permission[];
  /** Công cụ đọc số tiền (để ghi nhật ký truy cập khi có số tiền không bị che). */
  coTien: boolean;
  chay(ctx: ToolContext, thamSo: ToolParams): Promise<ToolResult>;
}

/** Danh mục công cụ gửi cho nhà cung cấp (chỉ mô tả, không dữ liệu). */
export interface ToolSpec {
  ma: string;
  moTa: string;
  thamSo: string[];
}
