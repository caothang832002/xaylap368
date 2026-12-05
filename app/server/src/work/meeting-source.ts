// M30-9 (docs/63 mục 6.10; docs/58 M26): hai nguồn việc trang Hôm nay — "cuộc họp chờ tôi trả lời" và
// "biên bản chờ tôi soạn/phát hành". Không lộ nội dung cuộc họp cho người không dự (chỉ lấy cuộc họp người này liên quan).
import type { TaskDraft } from '../today/task-item.js';
import { registerTaskSource, type SourceContext } from '../today/task-sources.js';
import { usesMeetings } from './meeting-access.js';

async function meetingsToAnswer(ctx: SourceContext): Promise<TaskDraft[]> {
  if (!usesMeetings(ctx.me)) return [];
  const rows = await ctx.prisma.meetingAttendee.findMany({
    where: { userId: ctx.me.userId, response: 'CHUA_TRA_LOI', meeting: { status: 'DU_KIEN', endsAt: { gt: new Date() } } },
    include: { meeting: { select: { id: true, title: true, number: true, projectId: true, startsAt: true } } },
    orderBy: { meeting: { startsAt: 'asc' } },
    take: 100,
  });
  return rows.map((row) => ({
    kind: 'CUOC_HOP_TRA_LOI',
    title: `Trả lời mời họp: ${row.meeting.title} (${row.meeting.number})`,
    projectId: row.meeting.projectId,
    due: row.meeting.startsAt,
    urgent: false,
    href: `cuoc-hop/${row.meeting.id}`,
    group: 'TOI_LAM' as const,
    entityId: row.meeting.id,
  }));
}

async function minutesToWrite(ctx: SourceContext): Promise<TaskDraft[]> {
  if (!usesMeetings(ctx.me)) return [];
  const userId = ctx.me.userId;
  const rows = await ctx.prisma.meeting.findMany({
    where: {
      status: 'DA_HOP',
      AND: [
        { OR: [{ secretaryId: userId }, { chairId: userId }, { minutesPublisherId: userId }] },
        // Chưa có bản đã phát hành, hoặc đang có bản nháp (phiên bản mới).
        { OR: [{ minutes: { none: { status: 'DA_PHAT_HANH' } } }, { minutes: { some: { status: 'NHAP' } } }] },
      ],
    },
    include: { minutes: { select: { status: true } } },
    orderBy: { endsAt: 'asc' },
    take: 100,
  });
  const drafts: TaskDraft[] = [];
  for (const row of rows) {
    const hasDraft = row.minutes.some((item) => item.status === 'NHAP');
    const publisher = row.chairId === userId || row.minutesPublisherId === userId;
    // Chưa có bản nháp: người soạn là thư ký; không có thư ký thì chủ trì. Có bản nháp: người phát hành.
    const writer = row.secretaryId ? row.secretaryId === userId : row.chairId === userId;
    if (hasDraft ? !publisher : !writer) continue;
    drafts.push({
      kind: 'BIEN_BAN_HOP',
      title: `${hasDraft ? 'Phát hành' : 'Soạn'} biên bản họp: ${row.title} (${row.number})`,
      projectId: row.projectId,
      due: null,
      urgent: false,
      href: `cuoc-hop/${row.id}`,
      group: 'TOI_LAM',
      entityId: row.id,
    });
  }
  return drafts;
}

registerTaskSource({ code: 'cuoc-hop-tra-loi', label: 'Cuộc họp chờ trả lời', pendingFor: meetingsToAnswer });
registerTaskSource({ code: 'bien-ban-hop', label: 'Biên bản họp chờ soạn, phát hành', pendingFor: minutesToWrite });
