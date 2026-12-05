// M30-8, M30-9 (docs/63 mục 3.4, 4.6): ai xem được nội dung một cuộc họp. Dùng chung cho API cuộc họp, biên bản,
// liên kết CUOC_HOP của việc M20 và nguồn việc Hôm nay. Người không xem được cuộc họp HAN_CHE chỉ thấy "Bận".
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export interface MeetingAccessRow {
  chairId: string;
  secretaryId: string | null;
  createdById: string;
  projectId: string | null;
  orgUnitId: string | null;
  privacy: string;
  attendees: { userId: string | null }[];
}

/** Có quyền dùng chức năng cuộc họp (lập, hoặc xem toàn công ty). Tài khoản ngoài không dùng M30. */
export function usesMeetings(me: UserContext): boolean {
  if (me.external) return false;
  return canAnywhere(me, 'CUOC_HOP_LAP') || can(me, 'CUOC_HOP_XEM_TOAN_CONG_TY', null);
}

export async function viewerUnitId(prisma: Pick<PrismaService, 'employee'>, me: UserContext): Promise<string | null> {
  const employee = await prisma.employee.findUnique({ where: { userId: me.userId }, select: { orgUnitId: true } });
  return employee?.orgUnitId ?? null;
}

export function canSeeMeeting(row: MeetingAccessRow, me: UserContext, orgUnitId: string | null): boolean {
  if (me.external) return false;
  if (can(me, 'CUOC_HOP_XEM_TOAN_CONG_TY', null)) return true;
  if (row.chairId === me.userId || row.secretaryId === me.userId || row.createdById === me.userId) return true;
  if (row.attendees.some((item) => item.userId === me.userId)) return true;
  if (row.privacy === 'HAN_CHE') return false;
  if (row.projectId && can(me, 'DU_AN_XEM', row.projectId)) return true;
  return Boolean(row.orgUnitId && orgUnitId && row.orgUnitId === orgUnitId);
}
