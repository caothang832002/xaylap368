// M30-9 (docs/63 mục 3.4, 4.6): quy tắc biên bản họp — dòng nào sinh việc, dòng nào bị bỏ ở phiên bản mới.
// Hàm thuần, không đụng cơ sở dữ liệu, để kiểm thử không cần PostgreSQL.

export interface ActionLine {
  id: string;
  assigneeId: string | null;
  dueOn: Date | null;
  workTaskId: string | null;
}

/** Dòng sinh việc khi phát hành: có người thực hiện nội bộ, có hạn và chưa có việc (dòng chép từ phiên bản trước giữ việc cũ). */
export function linesToGenerate<T extends ActionLine>(lines: readonly T[]): T[] {
  return lines.filter((line) => line.assigneeId != null && line.dueOn != null && line.workTaskId == null);
}

/** Dòng "chưa giao": thiếu người nội bộ hoặc thiếu hạn, và chưa có việc. */
export function isUnassigned(line: ActionLine): boolean {
  return line.workTaskId == null && (line.assigneeId == null || line.dueOn == null);
}

/**
 * Việc đã sinh ở các phiên bản trước nhưng không còn dòng nào ở phiên bản mới. Không tự hủy việc — chỉ đánh dấu
 * "không còn trong biên bản" cho chủ trì xử lý.
 */
export function droppedTaskIds(previous: readonly { workTaskId: string | null }[], next: readonly { workTaskId: string | null }[]): string[] {
  const kept = new Set(next.map((line) => line.workTaskId).filter((id): id is string => id != null));
  const out: string[] = [];
  for (const line of previous) {
    if (line.workTaskId && !kept.has(line.workTaskId) && !out.includes(line.workTaskId)) out.push(line.workTaskId);
  }
  return out;
}

/** Người phát hành: chủ trì, hoặc người được chủ trì chỉ định. */
export function mayPublish(meeting: { chairId: string; minutesPublisherId: string | null }, userId: string): boolean {
  return meeting.chairId === userId || (meeting.minutesPublisherId != null && meeting.minutesPublisherId === userId);
}

/** Người soạn: thư ký, chủ trì hoặc người được chỉ định phát hành. */
export function mayDraft(meeting: { chairId: string; secretaryId: string | null; minutesPublisherId: string | null }, userId: string): boolean {
  return meeting.secretaryId === userId || mayPublish(meeting, userId);
}

export const DROPPED_NOTE = 'không còn trong biên bản';
export const UNASSIGNED_NOTE = 'chưa giao';
