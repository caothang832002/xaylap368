// M28-4 (docs/61 mục 4.9, mục 5): người trong chuyển xử lý văn bản đến xem được mục sổ và tệp văn bản đó.
// - "Người trong CorrespondenceRouting": người chuyển, người nhận thực tế (`receiverId`), và người thực hiện, người liên quan của việc M20
//   do chính dòng chuyển xử lý sinh ra (`workTaskId`) — để việc chuyển người (M20) vẫn mở được tệp. Còn hiệu lực cả khi việc đã xong.
//   Liên kết VAN_BAN_DEN gắn tay vào một việc khác KHÔNG mở tệp.
// - Tệp của mục (tài liệu kho) được mở như một chỉ định mức XEM_TAI cho đúng tài liệu đó (src/doc-store/access.ts).
// Không nhập src/doc-store để tránh vòng nhập (doc-store/access.ts dùng tệp này).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface RoutedAccess {
  /** Mã mục sổ người dùng có mặt trong chuyển xử lý. */
  entryIds: Set<string>;
  /** Mã tài liệu kho của các mục đó. */
  documentIds: Set<string>;
}

export async function routedAccessOf(db: Db, userId: string): Promise<RoutedAccess> {
  const tasks = (await db.workTask.findMany({
    where: {
      OR: [{ assigneeId: userId }, { members: { some: { userId } } }],
      links: { some: { objectType: 'VAN_BAN_DEN' } },
    },
    select: { id: true },
    take: 20_000,
  })) as { id: string }[];
  const or: Record<string, unknown>[] = [{ receiverId: userId }, { fromUserId: userId }];
  if (tasks.length) or.push({ workTaskId: { in: tasks.map((task) => task.id) } });
  const routings = (await db.correspondenceRouting.findMany({ where: { OR: or }, select: { correspondenceId: true }, take: 20_000 })) as { correspondenceId: string }[];
  const entryIds = new Set<string>(routings.map((row) => row.correspondenceId));
  if (entryIds.size === 0) return { entryIds, documentIds: new Set() };
  const entries = (await db.correspondence.findMany({ where: { id: { in: [...entryIds] }, documentId: { not: null } }, select: { documentId: true } })) as { documentId: string }[];
  return { entryIds, documentIds: new Set(entries.map((row) => row.documentId)) };
}
