// M30-8 (docs/63 mục 4.6): mời, đổi giờ, hủy — thông báo trong ứng dụng.
// Khóa khác khóa nhắc hạn (MOC / QUA_HAN) để hai lớp không đè nhau.
// Tiến trình sinh buổi không gọi tệp này.
import type { Prisma } from '../generated/prisma/client.js';

type Writer = Prisma.TransactionClient | { reminderNotification: Prisma.TransactionClient['reminderNotification'] };

export async function notifyMeetingUsers(
  db: Writer,
  input: { userIds: readonly string[]; projectId: string | null; key: string; entityId: string; message: string; dueDate: Date },
): Promise<void> {
  const userIds = [...new Set(input.userIds)];
  if (userIds.length === 0) return;
  await db.reminderNotification.createMany({
    data: userIds.map((userId) => ({
      userId,
      projectId: input.projectId,
      key: input.key,
      kind: 'CUOC_HOP',
      entityId: input.entityId,
      message: input.message,
      dueDate: input.dueDate,
      level: 'MOC',
      milestone: null,
      channels: ['UNG_DUNG'],
    })),
    skipDuplicates: true,
  });
}
