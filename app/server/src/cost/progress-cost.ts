// M12-7d (docs/48 mục 4.6 dòng cuối, mục 10): so tiến độ – chi phí, chỉ để HIỆN cạnh nhau, không kết luận, không công thức mới.
// - % tiến độ lấy đúng từ tình hình thực hiện của M12-3 (scheduleProgress) của bản tiến độ ĐANG DÙNG (bản lập sớm nhất nếu có nhiều).
// - % thực hiện chi phí lấy đúng từ báo cáo dự toán – thực tế của M12-6 (loadCostReport).
// - Theo hạng mục: % của các công việc (không tính việc tóm tắt) gắn vào hạng mục đó hoặc hạng mục con, bình quân theo thời lượng
//   bằng đúng hàm bình quân của M12-3 (weightedPercentBp).
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { scheduleProgress, scheduleProgresses } from '../schedule/schedule-progress-queries.js';
import { weightedPercentBp } from '../schedule/schedule-progress.js';

export type ProjectProgress = NonNullable<Awaited<ReturnType<typeof activeScheduleProgress>>>;

/** Tình hình thực hiện của bản tiến độ đang dùng của dự án tại ngày `at`; dự án chưa có bản đang dùng thì null. */
export async function activeScheduleProgress(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, at: Date) {
  const schedule = await scoped.schedule.findFirst({ where: { projectId, status: 'DANG_DUNG' }, orderBy: { createdAt: 'asc' }, select: { id: true, projectId: true, contractId: true, name: true, status: true } });
  return schedule ? scheduleProgress(prisma, scoped, schedule, at) : null;
}

/**
 * RS-2312c: như `activeScheduleProgress` cho nhiều dự án — đọc các bản đang dùng một lần (mỗi dự án lấy bản lập sớm nhất, cùng thứ
 * tự sắp như khi đọc một dự án), nạp dữ liệu tiến độ một lần. Dự án không có bản đang dùng: null.
 */
export async function activeScheduleProgresses(prisma: PrismaService, scoped: ScopedPrisma, projectIds: readonly string[], at: Date) {
  const out = new Map<string, ProjectProgress | null>(projectIds.map((id) => [id, null]));
  if (!projectIds.length) return out;
  const all = await scoped.schedule.findMany({ where: { projectId: { in: [...new Set(projectIds)] }, status: 'DANG_DUNG' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, projectId: true, contractId: true, name: true, status: true } });
  const first = new Map<string, (typeof all)[number]>();
  for (const s of all) if (!first.has(s.projectId)) first.set(s.projectId, s);
  const progress = await scheduleProgresses(prisma, scoped, [...first.values()], at);
  for (const [projectId, s] of first) out.set(projectId, progress.get(s.id) ?? null);
  return out;
}

export interface WbsProgress {
  hangMucId: string;
  soCongViec: number;
  tyLeThucTePhanVan: number | null;
  tyLeKeHoachPhanVan: number | null;
}

/** % tiến độ thực tế, kế hoạch theo hạng mục (gồm cả công việc gắn vào hạng mục con). Hạng mục không có công việc nào: % là null. */
export function progressByWbs(
  tasks: readonly { loai: string; hangMucId: string | null; thoiLuongNgay: number; tyLeThucTePhanVan: number; tyLeKeHoachPhanVan: number }[],
  wbs: readonly { id: string; parentId: string | null }[],
): WbsProgress[] {
  const parent = new Map(wbs.map((w) => [w.id, w.parentId]));
  const byNode = new Map<string, typeof tasks[number][]>();
  for (const t of tasks) {
    if (t.loai === 'TOM_TAT' || !t.hangMucId) continue;
    // Cộng công việc vào hạng mục của nó và mọi hạng mục cha (chặn vòng lặp nếu dữ liệu cây hỏng).
    const seen = new Set<string>();
    for (let node: string | null | undefined = t.hangMucId; node && !seen.has(node); node = parent.get(node)) {
      seen.add(node);
      byNode.set(node, [...(byNode.get(node) ?? []), t]);
    }
  }
  return wbs.map((w) => {
    const own = byNode.get(w.id) ?? [];
    return {
      hangMucId: w.id, soCongViec: own.length,
      tyLeThucTePhanVan: weightedPercentBp(own.map((t) => ({ percentBp: t.tyLeThucTePhanVan, weight: t.thoiLuongNgay }))),
      tyLeKeHoachPhanVan: weightedPercentBp(own.map((t) => ({ percentBp: t.tyLeKeHoachPhanVan, weight: t.thoiLuongNgay }))),
    };
  });
}
