// M23-6b (docs/56 mục 3.6, 4.1): phổ biến nội quy công trường theo dự án.
// - Mỗi dự án một khóa đào tạo loại "phổ biến nội quy công trường" (TrainingCourse.projectId, kind PHO_BIEN_NOI_QUY), tạo tự động khi dự án
//   dùng đến (buổi họp đầu ca có cờ phổ biến nội quy được ghi, hoặc người phụ trách bấm tạo).
// - Buổi họp đầu ca ĐÃ GHI có cờ "buổi này có phổ biến nội quy cho người mới" sinh một TrainingSession của khóa đó (safetyBriefingId, mỗi buổi
//   họp một buổi đào tạo — gửi lại không sinh trùng) và TrainingAttendance có mặt, đạt cho công nhân và nhân viên dự họp (khách, người dùng
//   không có hồ sơ thì không có dòng đào tạo). Khóa không cấp chứng chỉ.
// Dùng PrismaService không lọc phạm vi: nơi gọi đã kiểm quyền lập buổi họp ở dự án đó.
import type { PrismaService } from '../prisma/prisma.service.js';
import { SITE_INDUCTION_COURSE_KINDS } from './safety-briefing-calc.js';

export const SITE_INDUCTION_KIND = SITE_INDUCTION_COURSE_KINDS[0];

type Db = Pick<PrismaService, 'trainingCourse' | 'trainingSession' | 'trainingAttendance' | 'project'>;

/** Khóa phổ biến nội quy của dự án; chưa có thì tạo. */
export async function ensureInductionCourse(db: Db, projectId: string, userId: string | null) {
  const existing = await db.trainingCourse.findUnique({ where: { projectId } });
  if (existing) return { course: existing, created: false };
  const project = await db.project.findUniqueOrThrow({ where: { id: projectId }, select: { code: true } });
  try {
    const course = await db.trainingCourse.create({
      data: { code: `PBNQ-${project.code}`, name: `Phổ biến nội quy công trường – dự án ${project.code}`, kind: SITE_INDUCTION_KIND, projectId, createdById: userId },
    });
    return { course, created: true };
  } catch (error) {
    // Hai yêu cầu cùng lúc: lần sau vấp khóa duy nhất → dùng khóa đã có.
    const again = await db.trainingCourse.findUnique({ where: { projectId } });
    if (again) return { course: again, created: false };
    throw error;
  }
}

/** Giờ bắt đầu buổi họp (giờ Việt Nam "HH:mm" hoặc 07:00 khi không ghi) → thời điểm UTC. */
export function briefingStart(date: Date, startTime: string | null): Date {
  const hhmm = startTime && /^\d{2}:\d{2}$/.test(startTime) ? startTime : '07:00';
  return new Date(`${date.toISOString().slice(0, 10)}T${hhmm}:00.000+07:00`);
}

export interface BriefingForInduction {
  id: string;
  projectId: string;
  date: Date;
  startTime: string | null;
  durationMinutes: number;
  status: string;
  inductionGiven: boolean;
  leaderUserId: string;
  attendees: { workerId: string | null; employeeId: string | null }[];
}

/** Sinh buổi đào tạo và người học từ buổi họp đã ghi có cờ phổ biến nội quy. Không có cờ, chưa ghi hoặc đã sinh thì không làm gì. */
export async function recordInductionFromBriefing(db: Db, b: BriefingForInduction): Promise<{ sessionId: string; soNguoi: number } | null> {
  if (!b.inductionGiven || b.status !== 'DA_GHI') return null;
  const done = await db.trainingSession.findUnique({ where: { safetyBriefingId: b.id }, select: { id: true } });
  if (done) return null;
  const { course } = await ensureInductionCourse(db, b.projectId, b.leaderUserId);
  const startAt = briefingStart(b.date, b.startTime);
  const workerIds = [...new Set(b.attendees.map((a) => a.workerId).filter((v): v is string => Boolean(v)))];
  const employeeIds = [...new Set(b.attendees.map((a) => a.employeeId).filter((v): v is string => Boolean(v)))];
  const confirmedAt = new Date();
  try {
    const session = await db.trainingSession.create({
      data: {
        courseId: course.id, projectId: b.projectId, safetyBriefingId: b.id, startAt, endAt: new Date(startAt.getTime() + Math.max(b.durationMinutes, 1) * 60_000),
        note: 'Ghi từ buổi họp an toàn đầu ca có phổ biến nội quy (M23-6b).', createdById: b.leaderUserId,
        attendances: {
          create: [
            ...workerIds.map((workerId) => ({ workerId, present: true, result: 'DAT' as const, confirmedById: b.leaderUserId, confirmedAt })),
            ...employeeIds.map((employeeId) => ({ employeeId, present: true, result: 'DAT' as const, confirmedById: b.leaderUserId, confirmedAt })),
          ],
        },
      },
    });
    return { sessionId: session.id, soNguoi: workerIds.length + employeeIds.length };
  } catch (error) {
    if (await db.trainingSession.findUnique({ where: { safetyBriefingId: b.id }, select: { id: true } })) return null;
    throw error;
  }
}
