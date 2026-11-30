// M20-1 (docs/53 mục 3.2, 4.5): nguồn "Việc" trên trang Hôm nay. Một việc một mục.
// Ưu tiên: người thực hiện đang làm → tôi làm; chờ tôi duyệt kết quả hoặc gia hạn → tôi duyệt;
// người giao → tôi giao; người theo dõi → tôi theo dõi. Người phối hợp nằm ở tôi làm.
// Cấp dưới của quản lý không đưa vào đây (bảng đơn vị là M20-3).
import type { TaskDraft } from '../today/task-item.js';
import { registerTaskSource, type SourceContext } from '../today/task-sources.js';

const OPEN = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'TU_CHOI_NHAN', 'TAM_DUNG'] as const;
const DOING = new Set(['CHO_NHAN', 'DA_NHAN', 'DANG_LAM']);

async function pendingFor(ctx: SourceContext): Promise<TaskDraft[]> {
  const userId = ctx.me.userId;
  const tasks = await ctx.prisma.workTask.findMany({
    where: {
      status: { in: [...OPEN] },
      OR: [{ assigneeId: userId }, { assignerId: userId }, { reviewerId: userId }, { members: { some: { userId } } }],
    },
    include: {
      members: { where: { userId }, select: { role: true } },
      extensions: { where: { status: 'CHO_DUYET' }, select: { id: true }, take: 1 },
    },
    orderBy: { effectiveDueAt: 'asc' },
    take: 200,
  });
  const drafts: TaskDraft[] = [];
  for (const task of tasks) {
    const roles = new Set(task.members.map((member) => member.role));
    const approverId = task.reviewerId ?? task.assignerId;
    const pendingExtension = task.extensions.length > 0 && task.assignerId === userId;
    let group: TaskDraft['group'] | null = null;
    if (task.assigneeId === userId && DOING.has(task.status)) group = 'TOI_LAM';
    else if (task.status === 'CHO_DUYET_KET_QUA' && approverId === userId && task.assigneeId !== userId) group = 'TOI_DUYET';
    else if (pendingExtension && (task.status === 'DA_NHAN' || task.status === 'DANG_LAM')) group = 'TOI_DUYET';
    else if (roles.has('PHOI_HOP') && DOING.has(task.status)) group = 'TOI_LAM';
    else if (task.assignerId === userId) group = 'TOI_GIAO';
    else if (roles.has('THEO_DOI')) group = 'TOI_THEO_DOI';
    if (!group) continue;
    drafts.push({
      kind: 'CONG_VIEC',
      title: task.title,
      projectId: task.projectId,
      due: task.effectiveDueAt,
      urgent: task.priority === 'KHAN',
      href: `cong-viec/${task.id}`,
      group,
      entityId: task.id,
      waitingAccept: group === 'TOI_LAM' && task.status === 'CHO_NHAN' && task.assigneeId === userId,
    });
  }
  return drafts;
}

registerTaskSource({ code: 'CONG_VIEC', label: 'Việc', pendingFor });
