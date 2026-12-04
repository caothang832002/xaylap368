// M23-1 (docs/56 mục 3.1, 4.9 — PL-08, CHUA-DOI-CHIEU): người phụ trách an toàn của dự án lấy từ nhân sự chủ chốt vai trò
// PHU_TRACH_AN_TOAN, còn hiệu lực tại một ngày (fromDate ≤ ngày ≤ toDate; trống = không giới hạn phía đó). Một dự án có thể có
// nhiều người (theo ca, theo mũi thi công). Dùng chung cho nhắc hạn (người nhận), tổng quan an toàn và các việc M23 sau.

import type { ScopedPrisma } from '../prisma/prisma.service.js';

export interface SafetyOfficerRow {
  id: string;
  projectId: string;
  personName: string;
  userId: string | null;
  fromDate: Date | null;
  toDate: Date | null;
}

/** Dòng nhân sự chủ chốt còn hiệu lực tại ngày `at` (so theo ngày, giờ UTC 00:00 như mọi cột @db.Date). */
export function activeAt(row: { fromDate: Date | null; toDate: Date | null }, at: Date): boolean {
  const day = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  if (row.fromDate && row.fromDate.getTime() > day) return false;
  if (row.toDate && row.toDate.getTime() < day) return false;
  return true;
}

/** Người phụ trách an toàn còn hiệu lực của một dự án tại ngày `at`. */
export async function activeSafetyOfficers(db: Pick<ScopedPrisma, 'keyPersonnel'>, projectId: string, at: Date): Promise<SafetyOfficerRow[]> {
  const rows = await db.keyPersonnel.findMany({
    where: { projectId, role: 'PHU_TRACH_AN_TOAN' },
    select: { id: true, projectId: true, personName: true, userId: true, fromDate: true, toDate: true },
  });
  return rows.filter((r) => activeAt(r, at));
}
