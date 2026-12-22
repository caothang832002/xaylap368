// GY-0029 (docs/73 SX-1; docs/58 M26): nguồn việc "Lỗi giao tôi khắc phục" của trang Hôm nay và Việc của tôi.
// Người được chọn ở ô "Giao người xử lý" khi ghim lỗi lên ảnh 360 hoặc lên bản vẽ thấy phiếu khắc phục (TT-) ở nhóm Tôi làm, tới khi phiếu
// không còn mở. Trước đây chỉ lưu tên trên phiếu nên người được giao không biết mình có việc.
// - Đọc qua lớp lọc phạm vi dự án: người không xem được dự án thì không có mục nào.
// - NCR có nguồn riêng (src/quality/quality-sources.ts) nên bỏ ra để không hiện hai lần. Một phiếu nhiều ghim chỉ hiện một mục.
import type { TaskDraft } from '../today/task-item.js';
import { registerTaskSource, type SourceContext } from '../today/task-sources.js';

const TAKE = 200;

async function pinnedIssuesToFix(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const [photoPins, drawingPins] = await Promise.all([
    ctx.scoped.sitePhoto360Pin.findMany({ where: { assigneeUserId: ctx.me.userId, siteIssue: { status: 'MO' } }, select: { siteIssueId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
    ctx.scoped.drawingPin.findMany({ where: { assigneeUserId: ctx.me.userId, status: 'MO', siteIssueId: { not: null } }, select: { siteIssueId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
  ]);
  const ids = [...new Set([...photoPins, ...drawingPins].map((pin) => pin.siteIssueId).filter((id): id is string => id !== null))];
  if (ids.length === 0) return [];
  const rows = await ctx.scoped.siteIssue.findMany({
    where: { id: { in: ids }, status: 'MO', nonConformance: { is: null } },
    select: { id: true, number: true, projectId: true, title: true, severity: true, dueDate: true, reopenCount: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.map((row) => ({
    kind: 'TON_TAI_XU_LY',
    title: `${row.number}: ${row.title}${row.reopenCount > 0 ? ' (bị trả lại sau kiểm tra)' : ''}`,
    projectId: row.projectId,
    due: row.dueDate,
    urgent: row.severity === 'NGHIEM_TRONG',
    href: `du-an/${row.projectId}/hien-truong/ton-tai/${row.id}`,
    group: 'TOI_LAM' as const,
    entityId: row.id,
  }));
}

registerTaskSource({ code: 'ghim-loi-xu-ly', label: 'Lỗi giao tôi khắc phục', pendingFor: pinnedIssuesToFix });
