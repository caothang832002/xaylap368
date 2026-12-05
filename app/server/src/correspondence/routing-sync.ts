// M28-4 (docs/61 mục 4.5 "Theo dõi"): việc M20 của người xử lý chính xong (được duyệt kết quả, hoặc tự hoàn thành khi không cần duyệt)
// → mục sổ văn bản đến DANG_XU_LY chuyển DA_XU_LY, ghi kết quả (ghi chú kết quả của mục còn trống thì lấy kết quả của việc).
// Chỉ tính việc của lần giao xử lý chính MỚI NHẤT của mục (chuyển tiếp nhiều lần thì lần sau thay lần trước).
// Nhắc hạn, quá hạn đi qua nhắc việc M20 và trung tâm nhắc hạn M7-2 — không có bộ nhắc thứ hai ở đây.
import { writeAudit } from '../common/audit.js';
import type { Prisma } from '../generated/prisma/client.js';

export async function syncCorrespondenceOnTaskDone(tx: Prisma.TransactionClient, taskId: string, actorId: string): Promise<number> {
  const routings = await tx.correspondenceRouting.findMany({ where: { workTaskId: taskId, role: 'XU_LY_CHINH' }, select: { correspondenceId: true, createdAt: true, id: true } });
  let changed = 0;
  for (const routing of routings) {
    const latest = await tx.correspondenceRouting.findFirst({
      where: { correspondenceId: routing.correspondenceId, role: 'XU_LY_CHINH' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (latest?.id !== routing.id) continue;
    const entry = await tx.correspondence.findUnique({ where: { id: routing.correspondenceId }, select: { id: true, status: true, resultNote: true, projectId: true } });
    if (!entry || entry.status !== 'DANG_XU_LY') continue;
    const task = await tx.workTask.findUnique({ where: { id: taskId }, select: { number: true, resultText: true } });
    const note = entry.resultNote ?? (task?.resultText ? `${task.number}: ${task.resultText}`.slice(0, 2000) : null);
    const r = await tx.correspondence.updateMany({ where: { id: entry.id, status: 'DANG_XU_LY' }, data: { status: 'DA_XU_LY', resultNote: note } });
    if (!r.count) continue;
    changed += 1;
    await writeAudit(tx, {
      entityType: 'Correspondence', entityId: entry.id, action: 'DA_XU_LY', projectId: entry.projectId, userId: actorId,
      before: { trangThai: 'DANG_XU_LY' }, after: { trangThai: 'DA_XU_LY', viec: task?.number ?? taskId },
    });
  }
  return changed;
}
