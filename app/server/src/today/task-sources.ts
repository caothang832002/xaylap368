// M26-1 (docs/53 mục 3.2; docs/58 mục C.1): bộ đăng ký nguồn việc. Không lưu bảng.
// Mỗi phân hệ khai một hàm trả mục người đang đăng nhập có quyền xử lý. Nguồn lỗi không làm mất các nguồn khác.
// M20-1 khi có chỉ đăng ký thêm nguồn việc của mình vào đây.
import type { UserContext } from '../access/user-context.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { TaskDraft } from './task-item.js';

/** Một phiên duyệt M14 đang chờ đúng người này, đã lọc dự án họ được xem. */
export interface PendingApproval {
  docType: string;
  docId: string;
  projectId: string | null;
  title: string | null;
}

export interface SourceContext {
  prisma: PrismaService;
  scoped: ScopedPrisma;
  me: UserContext;
  today: Date;
  /** Gọi một lần cho cả trang; các nguồn duyệt dùng chung kết quả. */
  approvals(): Promise<PendingApproval[]>;
}

export interface TaskSource {
  code: string;
  /** Tên hiện trên ghi chú khi nguồn lỗi. */
  label: string;
  pendingFor(ctx: SourceContext): Promise<TaskDraft[]>;
}

export interface CollectedTask extends TaskDraft {
  sourceCode: string;
  sourceLabel: string;
}

export interface SourceFailure {
  ma: string;
  ten: string;
  ghiChu: string;
}

const sources: TaskSource[] = [];

/** Đăng ký hoặc thay nguồn cùng mã (bài kiểm thử dùng mã riêng rồi gỡ). */
export function registerTaskSource(source: TaskSource): void {
  const index = sources.findIndex((item) => item.code === source.code);
  if (index >= 0) sources[index] = source;
  else sources.push(source);
}

export function unregisterTaskSource(code: string): void {
  const index = sources.findIndex((item) => item.code === code);
  if (index >= 0) sources.splice(index, 1);
}

const PER_SOURCE_LIMIT = 200;

/** Gộp mọi nguồn. Một nguồn ném lỗi thì các nguồn khác vẫn trả mục, kèm ghi chú không có vết lỗi. */
export async function collectTasks(ctx: SourceContext): Promise<{ tasks: CollectedTask[]; failures: SourceFailure[] }> {
  const tasks: CollectedTask[] = [];
  const failures: SourceFailure[] = [];
  for (const source of [...sources]) {
    try {
      const rows = await source.pendingFor(ctx);
      for (const row of rows.slice(0, PER_SOURCE_LIMIT)) {
        tasks.push({ ...row, sourceCode: source.code, sourceLabel: source.label });
      }
    } catch {
      failures.push({ ma: source.code, ten: source.label, ghiChu: `Không tải được mục của ${source.label}.` });
    }
  }
  return { tasks, failures };
}
