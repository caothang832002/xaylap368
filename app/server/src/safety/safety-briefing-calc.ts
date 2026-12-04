// M23-2 (docs/56 mục 3.2, 4.1): họp an toàn đầu ca — hàm thuần và phần đọc dùng chung (thẻ chấm công dùng để cảnh báo).
// - "Đã dự họp ngày X" = có tên trong ít nhất một buổi DA_GHI còn hiệu lực của dự án ngày X (đủ thời lượng tối thiểu nếu cấu hình > 0).
// - "Đã phổ biến nội quy dự án" = đã dự một buổi họp có cờ phổ biến nội quy của dự án, hoặc có TrainingAttendance (có mặt) ở buổi đào tạo
//   gắn dự án của khóa loại phổ biến nội quy (M23-6 tạo khóa; trước đó chỉ cờ trên buổi họp).
// - Cảnh báo không chặn. Chỉ xét dự án ĐÃ dùng họp đầu ca (có ít nhất một buổi đã ghi), để dự án chưa dùng không bị báo tràn lan
//   (cùng cách làm với cảnh báo điều động M13-8).
// Các hàm đọc ở đây dùng PrismaService KHÔNG lọc phạm vi; nơi gọi đã kiểm quyền dự án và chỉ đưa ra kết luận của chính dự án đó.
import type { PrismaService } from '../prisma/prisma.service.js';
import { safetyConfig } from './safety-config.js';

/** Loại khóa đào tạo "phổ biến nội quy công trường" (mã loại khóa của cấu hình nhân sự — M23-6 thêm khóa theo dự án). */
export const SITE_INDUCTION_COURSE_KINDS = ['PHO_BIEN_NOI_QUY'] as const;

export interface AttendeeSubject {
  workerId?: string | null;
  employeeId?: string | null;
  userId?: string | null;
  guestName?: string | null;
}

/** Số chủ thể của một người dự (phải đúng 1 — docs/56 mục 7 số 1). */
export function subjectCount(a: AttendeeSubject): number {
  return [a.workerId, a.employeeId, a.userId, a.guestName?.trim() || null].filter((v) => v !== null && v !== undefined && v !== '').length;
}

/** Buổi họp có được tính là "đã họp" không. */
export function briefingCounts(b: { status: string; supersededAt: Date | null; durationMinutes: number }, minMinutes: number): boolean {
  return b.status === 'DA_GHI' && b.supersededAt === null && (minMinutes <= 0 || b.durationMinutes >= minMinutes);
}

export const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = Pick<PrismaService, 'safetyBriefing' | 'safetyBriefingAttendee' | 'trainingAttendance' | 'appSetting'> | any;

/** Dự án đã dùng họp đầu ca chưa (có ít nhất một buổi đã ghi). */
export async function projectUsesBriefings(db: Db, projectId: string): Promise<boolean> {
  return (await (db as PrismaService).safetyBriefing.count({ where: { projectId, status: 'DA_GHI' } })) > 0;
}

/** Công nhân đã dự họp ngày `date` ở dự án (trong số `workerIds`). */
export async function attendedWorkerIds(db: Db, projectId: string, date: Date, workerIds: readonly string[], minMinutes: number): Promise<Set<string>> {
  if (!workerIds.length) return new Set();
  const rows = await (db as PrismaService).safetyBriefingAttendee.findMany({
    where: { projectId, workerId: { in: [...workerIds] }, briefing: { date, status: 'DA_GHI', supersededAt: null, ...(minMinutes > 0 ? { durationMinutes: { gte: minMinutes } } : {}) } },
    select: { workerId: true },
  });
  return new Set(rows.map((r) => r.workerId!));
}

/** Công nhân đã được phổ biến nội quy công trường của dự án (trong số `workerIds`). */
export async function inductedWorkerIds(db: Db, projectId: string, workerIds: readonly string[]): Promise<Set<string>> {
  if (!workerIds.length) return new Set();
  const prisma = db as PrismaService;
  const [viaBriefing, viaTraining] = await Promise.all([
    prisma.safetyBriefingAttendee.findMany({
      where: { projectId, workerId: { in: [...workerIds] }, briefing: { inductionGiven: true, status: 'DA_GHI', supersededAt: null } },
      select: { workerId: true },
    }),
    prisma.trainingAttendance.findMany({
      where: { workerId: { in: [...workerIds] }, present: true, session: { projectId, course: { kind: { in: [...SITE_INDUCTION_COURSE_KINDS] } } } },
      select: { workerId: true },
    }),
  ]);
  return new Set([...viaBriefing, ...viaTraining].map((r) => r.workerId!));
}

/**
 * Cảnh báo trên thẻ chấm công (docs/56 mục 4.1; docs/49 — sửa theo docs/56 mục 10): công nhân có mặt mà chưa dự họp an toàn đầu ca ngày
 * đó; người mới chưa được phổ biến nội quy dự án. Không chặn duyệt. Tắt họp đầu ca hoặc dự án chưa dùng họp thì không cảnh báo.
 */
export async function briefingWarningsForTimesheet(
  db: Db,
  sheet: { projectId: string; date: Date; workerIds: readonly string[] },
  names: ReadonlyMap<string, string>,
): Promise<string[]> {
  if (!sheet.workerIds.length) return [];
  const config = await safetyConfig(db as PrismaService);
  if (!config.batHopDauCa || !(await projectUsesBriefings(db, sheet.projectId))) return [];
  const out: string[] = [];
  const name = (id: string) => names.get(id) ?? 'Công nhân';
  if (config.canhBaoChuaHop) {
    const attended = await attendedWorkerIds(db, sheet.projectId, sheet.date, sheet.workerIds, config.thoiLuongHopToiThieuPhut);
    for (const id of sheet.workerIds) {
      if (!attended.has(id)) out.push(`${name(id)} có mặt nhưng chưa dự họp an toàn đầu ca ngày ${vnDate(sheet.date)} (chỉ cảnh báo).`);
    }
  }
  const inducted = await inductedWorkerIds(db, sheet.projectId, sheet.workerIds);
  for (const id of sheet.workerIds) {
    if (!inducted.has(id)) out.push(`${name(id)} chưa được phổ biến nội quy công trường của dự án (người mới — chỉ cảnh báo).`);
  }
  return out;
}
