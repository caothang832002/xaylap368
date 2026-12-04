// M23-6b (docs/56 mục 10; docs/49 — đề xuất PL-54, PL-67, CHUA-DOI-CHIEU): chứng chỉ vận hành máy của công nhân đọc MỘT nguồn —
// bảng chứng chỉ chung EmployeeCertificate: chứng chỉ ghi theo công nhân (workerId) và chứng chỉ ở hồ sơ nhân viên đã nối (employeeId).
// Chứng chỉ vận hành máy = dòng có loại máy (machineType), không phụ thuộc mã loại chứng chỉ của cấu hình.
// Dùng PrismaService không lọc phạm vi: chứng chỉ là danh mục toàn công ty; nơi gọi đã kiểm quyền với chứng từ của mình.
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Certificate } from './machine-calc.js';

type Db = Pick<PrismaService, 'employeeCertificate'>;

/** Chứng chỉ vận hành máy theo công nhân, dạng { loaiMay, so, hetHan } cho `operatorCertificateProblem`. */
export async function operatorCertificates(db: Db, workers: readonly { id: string; employeeId: string | null }[]): Promise<Map<string, Certificate[]>> {
  const out = new Map<string, Certificate[]>(workers.map((w) => [w.id, []]));
  if (!workers.length) return out;
  const employeeIds = workers.map((w) => w.employeeId).filter((v): v is string => Boolean(v));
  const rows = await db.employeeCertificate.findMany({
    where: { machineType: { not: null }, OR: [{ workerId: { in: workers.map((w) => w.id) } }, ...(employeeIds.length ? [{ employeeId: { in: employeeIds } }] : [])] },
    select: { workerId: true, employeeId: true, machineType: true, number: true, expiryDate: true },
  });
  for (const w of workers) {
    out.set(w.id, rows
      .filter((c) => c.workerId === w.id || (w.employeeId !== null && c.employeeId === w.employeeId))
      .map((c) => ({ loaiMay: c.machineType!, so: c.number, hetHan: c.expiryDate ? c.expiryDate.toISOString().slice(0, 10) : null })));
  }
  return out;
}
