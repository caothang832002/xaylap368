// GY-0029 (docs/73 SX-1; docs/58 M26): nguồn việc "Lỗi giao tôi khắc phục" của trang Hôm nay và Việc của tôi.
// Người được chọn ở ô "Giao người xử lý" khi ghim lỗi lên ảnh 360 hoặc lên bản vẽ thấy phiếu khắc phục (TT-) ở nhóm Tôi làm, tới khi phiếu
// không còn mở. Trước đây chỉ lưu tên trên phiếu nên người được giao không biết mình có việc.
// GY-0040b (phiếu GY-0040 mở lại; docs/53 mục 3.2): mở rộng cho mọi ghim còn mở giao cho tôi:
// - ghim bản vẽ và ghim mô hình BIM ở trạng thái "Mở" hoặc "Đang xử lý" (trước chỉ "Mở": chuyển sang đang xử lý là mất việc);
// - ghim hỏi đáp (bản vẽ, BIM) giao cho tôi khi phiếu hỏi đáp còn chờ trả lời: nguồn "Hỏi đáp giao tôi theo ghim", mở trang phiếu hỏi đáp.
// - Đọc qua lớp lọc phạm vi dự án: người không xem được dự án thì không có mục nào. Không đổi quyền: chỉ hiện việc người đó đã được giao.
// - NCR có nguồn riêng (src/quality/quality-sources.ts) nên bỏ ra để không hiện hai lần. Một phiếu nhiều ghim chỉ hiện một mục.
import type { TaskDraft } from '../today/task-item.js';
import { registerTaskSource, type SourceContext } from '../today/task-sources.js';

const TAKE = 200;
/** Ghim bản vẽ, BIM còn mở: chưa đóng, chưa hủy. */
const OPEN_PIN_STATUSES = ['MO', 'DANG_XU_LY'] as const;

async function pinnedIssuesToFix(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const mine = { assigneeUserId: ctx.me.userId, status: { in: [...OPEN_PIN_STATUSES] }, siteIssueId: { not: null } };
  const [photoPins, drawingPins, bimPins] = await Promise.all([
    ctx.scoped.sitePhoto360Pin.findMany({ where: { assigneeUserId: ctx.me.userId, siteIssue: { status: 'MO' } }, select: { siteIssueId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
    ctx.scoped.drawingPin.findMany({ where: mine, select: { siteIssueId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
    ctx.scoped.bimPin.findMany({ where: mine, select: { siteIssueId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
  ]);
  const ids = [...new Set([...photoPins, ...drawingPins, ...bimPins].map((pin) => pin.siteIssueId).filter((id): id is string => id !== null))];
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

/** GY-0040b: ghim hỏi đáp trên bản vẽ hoặc mô hình BIM giao cho tôi, phiếu hỏi đáp còn chờ trả lời. */
async function pinnedRfisToHandle(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const mine = { assigneeUserId: ctx.me.userId, status: { in: [...OPEN_PIN_STATUSES] }, rfiId: { not: null } };
  const [drawingPins, bimPins] = await Promise.all([
    ctx.scoped.drawingPin.findMany({ where: mine, select: { rfiId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
    ctx.scoped.bimPin.findMany({ where: mine, select: { rfiId: true }, orderBy: { createdAt: 'desc' }, take: TAKE }),
  ]);
  const ids = [...new Set([...drawingPins, ...bimPins].map((pin) => pin.rfiId).filter((id): id is string => id !== null))];
  if (ids.length === 0) return [];
  const rows = await ctx.scoped.rfi.findMany({
    where: { id: { in: ids }, status: 'CHO_TRA_LOI' },
    select: { id: true, number: true, projectId: true, subject: true, dueDate: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.map((row) => ({
    kind: 'HOI_DAP_XU_LY',
    title: `${row.number}: ${row.subject}`,
    projectId: row.projectId,
    due: row.dueDate,
    urgent: false,
    href: `du-an/${row.projectId}/hien-truong/hoi-dap/${row.id}`,
    group: 'TOI_LAM' as const,
    entityId: row.id,
  }));
}

registerTaskSource({ code: 'ghim-loi-xu-ly', label: 'Lỗi giao tôi khắc phục', pendingFor: pinnedIssuesToFix });
registerTaskSource({ code: 'ghim-hoi-dap-xu-ly', label: 'Hỏi đáp giao tôi theo ghim', pendingFor: pinnedRfisToHandle });
