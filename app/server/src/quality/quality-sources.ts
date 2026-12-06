// M31-4 (docs/64 mục 6.1 số 8; docs/58 M26): nguồn việc trang Hôm nay của phân hệ chất lượng.
// - NCR tôi chịu trách nhiệm xử lý (đang MO): nhóm Tôi làm, hạn = hạn sửa, khẩn khi mức NGHIEM_TRONG.
// - NCR chờ tôi kiểm tra lại (DA_SUA): người có CHAT_LUONG_KET_LUAN và TON_TAI_DONG ở dự án, trừ người mở NCR và người chịu trách nhiệm xử lý
//   (đúng quy tắc không tự đóng của M31-3 — ncrSelfCloseBlocked). NCR không còn hiện ở nguồn "Tồn tại chờ đóng" (đóng tồn tại thường trả 409).
// - Thí nghiệm chờ kết quả: mẫu chưa hủy có dòng kết quả hiện hành chưa kết luận đã đến ngày dự kiến; người có CHAT_LUONG_LAP hoặc
//   CHAT_LUONG_KET_LUAN ở dự án. Mỗi mẫu một mục, hạn = ngày dự kiến sớm nhất.
// Tài khoản ngoài không có mục nào ở đây.
import { can } from '../access/user-context.js';
import type { TaskDraft } from '../today/task-item.js';
import { registerTaskSource, type SourceContext } from '../today/task-sources.js';
import { ncrSelfCloseBlocked } from './ncr-calc.js';

const TAKE = 200;

async function ncrsToHandle(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const rows = await ctx.scoped.nonConformance.findMany({
    where: { handlerUserId: ctx.me.userId, siteIssue: { status: 'MO' } },
    select: { id: true, number: true, projectId: true, siteIssue: { select: { title: true, dueDate: true, severity: true, reopenCount: true } } },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.map((r) => ({
    kind: 'NCR_XU_LY',
    title: `${r.number}: ${r.siteIssue.title}${r.siteIssue.reopenCount > 0 ? ' (bị trả lại sau kiểm tra)' : ''}`,
    projectId: r.projectId,
    due: r.siteIssue.dueDate,
    urgent: r.siteIssue.severity === 'NGHIEM_TRONG',
    href: `du-an/${r.projectId}/chat-luong/ncr/${r.id}`,
    group: 'TOI_LAM' as const,
    entityId: r.id,
  }));
}

async function ncrsToVerify(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const rows = await ctx.scoped.nonConformance.findMany({
    where: { siteIssue: { status: 'DA_SUA' } },
    select: { id: true, number: true, projectId: true, handlerUserId: true, siteIssue: { select: { title: true, dueDate: true, severity: true, createdById: true } } },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows
    .filter((r) => can(ctx.me, 'CHAT_LUONG_KET_LUAN', r.projectId) && can(ctx.me, 'TON_TAI_DONG', r.projectId))
    .filter((r) => ncrSelfCloseBlocked(ctx.me.userId, r.siteIssue.createdById, r.handlerUserId) === null)
    .map((r) => ({
      kind: 'NCR_KIEM_TRA_LAI',
      title: `Kiểm tra lại ${r.number}: ${r.siteIssue.title}`,
      projectId: r.projectId,
      due: r.siteIssue.dueDate,
      urgent: r.siteIssue.severity === 'NGHIEM_TRONG',
      href: `du-an/${r.projectId}/chat-luong/ncr/${r.id}`,
      group: 'TOI_DUYET' as const,
      entityId: r.id,
    }));
}

async function testsAwaitingResults(ctx: SourceContext): Promise<TaskDraft[]> {
  if (ctx.me.external) return [];
  const rows = await ctx.scoped.qualityTestResult.findMany({
    where: { supersededAt: null, conclusion: null, expectedDate: { lte: ctx.today }, test: { status: { not: 'HUY' } } },
    select: { expectedDate: true, value: true, ageDays: true, projectId: true, test: { select: { id: true, number: true, sampleCode: true } } },
    orderBy: { expectedDate: 'asc' },
    take: TAKE * 5,
  });
  const byTest = new Map<string, { projectId: string; number: string; sampleCode: string; due: Date; waitingConclusion: boolean }>();
  for (const r of rows) {
    if (!can(ctx.me, 'CHAT_LUONG_LAP', r.projectId) && !can(ctx.me, 'CHAT_LUONG_KET_LUAN', r.projectId)) continue;
    const cur = byTest.get(r.test.id);
    if (cur) {
      cur.waitingConclusion &&= r.value !== null;
      continue;
    }
    byTest.set(r.test.id, { projectId: r.projectId, number: r.test.number, sampleCode: r.test.sampleCode, due: r.expectedDate, waitingConclusion: r.value !== null });
  }
  return [...byTest.entries()].slice(0, TAKE).map(([id, t]) => ({
    kind: 'THI_NGHIEM',
    title: `Thí nghiệm ${t.number} (mẫu ${t.sampleCode}): ${t.waitingConclusion ? 'đã có giá trị, chờ kết luận' : 'chờ kết quả'}`,
    projectId: t.projectId,
    due: t.due,
    urgent: false,
    href: `du-an/${t.projectId}/chat-luong/thi-nghiem/${id}`,
    group: 'TOI_LAM' as const,
    entityId: id,
  }));
}

registerTaskSource({ code: 'ncr-xu-ly', label: 'NCR tôi chịu trách nhiệm xử lý', pendingFor: ncrsToHandle });
registerTaskSource({ code: 'ncr-kiem-tra-lai', label: 'NCR chờ tôi kiểm tra lại', pendingFor: ncrsToVerify });
registerTaskSource({ code: 'thi-nghiem-cho-ket-qua', label: 'Thí nghiệm chờ kết quả', pendingFor: testsAwaitingResults });
