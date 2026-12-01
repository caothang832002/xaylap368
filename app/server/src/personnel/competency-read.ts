// M19-7 (docs/52 mục 4.7): đọc hồ sơ năng lực của nhân viên — dùng cho khoảng thiếu và cho kho hồ sơ năng lực dự thầu M17-1.
// Hàm đọc cho M17-1 (`employeeCapabilityFacts`) chỉ trả: chức danh, trình độ, tổng kinh nghiệm, chứng chỉ còn hạn, công trình đã làm
// ĐÃ XÁC NHẬN. Không đọc dữ liệu riêng tư (EmployeePrivate), không đọc lương.
import type { PrismaService } from '../prisma/prisma.service.js';
import { currentLevels, type ProfileLike } from './competency-calc.js';
import { STATUS_HISTORY_SELECT, totalExperienceMonths } from './employee-dispatch.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = PrismaService | any;

const DAY_MS = 86_400_000;
const validAt = (expiry: Date | null, at: Date) => !expiry || Math.floor(expiry.getTime() / DAY_MS) >= Math.floor(at.getTime() / DAY_MS);
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Hồ sơ để so khoảng thiếu (cấp hiện tại, chứng chỉ, kinh nghiệm, công trình) của nhiều nhân viên. */
export async function loadProfiles(db: Db, employeeIds: readonly string[], at: Date): Promise<Map<string, ProfileLike>> {
  const p = db as PrismaService;
  const ids = [...new Set(employeeIds)];
  const out = new Map<string, ProfileLike>();
  if (!ids.length) return out;
  const [employees, assessments, certificates, history] = await Promise.all([
    p.employee.findMany({ where: { id: { in: ids } }, select: { id: true, priorExperienceMonths: true, joinDate: true, leaveDate: true, statusHistory: STATUS_HISTORY_SELECT } }),
    p.competencyAssessment.findMany({ where: { employeeId: { in: ids }, assessedOn: { lte: at } }, select: { employeeId: true, competencyId: true, level: true, assessedOn: true, createdAt: true } }),
    p.employeeCertificate.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, certType: true, grade: true, expiryDate: true } }),
    p.employeeProjectHistory.findMany({ where: { employeeId: { in: ids } }, select: { employeeId: true, workTypeCode: true, grade: true, confirmedAt: true } }),
  ]);
  for (const e of employees) {
    const levels = new Map<string, number>();
    for (const [k, v] of currentLevels(assessments.filter((a) => a.employeeId === e.id))) levels.set(k, v.level);
    out.set(e.id, {
      levels,
      certificates: certificates.filter((c) => c.employeeId === e.id),
      experienceMonths: totalExperienceMonths(e, at),
      history: history.filter((h) => h.employeeId === e.id).map((h) => ({ workTypeCode: h.workTypeCode, grade: h.grade, confirmed: h.confirmedAt !== null })),
    });
  }
  return out;
}

/** Hàm đọc nhân sự cho kho hồ sơ năng lực dự thầu M17-1 (docs/52 mục 4.7). */
export async function employeeCapabilityFacts(db: Db, employeeIds: readonly string[], at: Date) {
  const p = db as PrismaService;
  const ids = [...new Set(employeeIds)];
  if (!ids.length) return [];
  const [employees, certificates, history] = await Promise.all([
    p.employee.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, fullName: true, education: true, major: true, priorExperienceMonths: true, joinDate: true, leaveDate: true, statusHistory: STATUS_HISTORY_SELECT, jobTitle: { select: { code: true, name: true } } } }),
    p.employeeCertificate.findMany({ where: { employeeId: { in: ids } }, orderBy: { expiryDate: 'asc' } }),
    p.employeeProjectHistory.findMany({ where: { employeeId: { in: ids }, confirmedAt: { not: null } }, orderBy: { fromDate: 'desc' } }),
  ]);
  return employees.map((e) => ({
    nhanVienId: e.id,
    ma: e.code,
    hoTen: e.fullName,
    chucDanh: e.jobTitle ? { ma: e.jobTitle.code, ten: e.jobTitle.name } : null,
    trinhDo: e.education,
    chuyenNganh: e.major,
    kinhNghiemThang: totalExperienceMonths(e, at),
    chungChiConHan: certificates
      .filter((c) => c.employeeId === e.id && validAt(c.expiryDate, at))
      .map((c) => ({ loai: c.certType, linhVuc: c.field, hang: c.grade, so: c.number, ngayHetHan: day(c.expiryDate) })),
    congTrinhDaLam: history
      .filter((h) => h.employeeId === e.id)
      .map((h) => ({ duAnId: h.projectId, tenCongTrinh: h.projectName, loaiCongTrinh: h.workTypeCode, cap: h.grade, vaiTro: h.role, tuNgay: day(h.fromDate), denNgay: day(h.toDate) })),
  }));
}
