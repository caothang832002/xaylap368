// M23-6b (docs/56 mục 3.7, 4.6; kiểm thử M23 số 7, 11): nhắc AN_TOAN của phần huấn luyện và thẻ, gợi ý kế hoạch đào tạo năm (M19).
// - Thẻ an toàn và chứng chỉ huấn luyện an toàn sắp hết hạn (trước `anToan.soNgayBaoTruocTheHetHan`, mặc định 30 ngày) hoặc đã hết hạn của
//   người ĐANG được điều động về dự án hôm nay (điều lẻ công nhân, tổ của công nhân, điều động nhân viên).
//   "Loại an toàn" = loại chứng chỉ mà một yêu cầu huấn luyện đang dùng đòi hỏi, cộng loại của thẻ đã cấp mã QR. Chưa có yêu cầu và chưa có
//   thẻ QR nào → không nhắc (tham số trống, kiểm thử M23 số 7).
// - Người đến chu kỳ huấn luyện lại (yêu cầu có chu kỳ, chứng chỉ còn hạn cấp gần nhất + chu kỳ ≤ hôm nay).
// - Người nhận: người có HUAN_LUYEN_AT_SUA ở dự án đó hoặc người phụ trách an toàn (KeyPersonnel PHU_TRACH_AN_TOAN) đang hiệu lực.
// - Gợi ý kế hoạch đào tạo năm: theo từng yêu cầu có chu kỳ, người sẽ đến chu kỳ trong năm (mọi công nhân đang dùng, nhân viên chưa nghỉ),
//   khóa của yêu cầu và quý dự kiến. Chỉ là gợi ý; người lập kế hoạch M19 tự thêm dòng kế hoạch.
// Chỉ cảnh báo, nhắc; không chặn chấm công hay vào cổng (PL-67, CHUA-DOI-CHIEU).
import { can, type UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { keyPersonActiveOn, type SafetyConfig } from './safety-config.js';
import { applicableRequirements, eligibility, expiringCertificates, retrainDueDate, type TrainingPersonLite, type TrainingRequirementLite } from './safety-training-calc.js';
import type { SafetyReminderItem } from './safety-reminders.js';

export interface PersonRow extends TrainingPersonLite {
  key: string;
  workerId: string | null;
  employeeId: string | null;
  fullName: string;
  crewId: string | null;
}

export interface CertRow {
  id: string;
  number: string | null;
  workerId: string | null;
  employeeId: string | null;
  certType: string;
  issueDate: Date | null;
  expiryDate: Date | null;
  qrToken: string | null;
}

const dayText = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/** Người đang được điều động về từng dự án tại ngày `day` (XAC_NHAN, DANG_O). */
export async function deployedPeople(prisma: PrismaService, projectIds: readonly string[], day: Date): Promise<Map<string, { workerIds: Set<string>; employeeIds: Set<string> }>> {
  const out = new Map(projectIds.map((p) => [p, { workerIds: new Set<string>(), employeeIds: new Set<string>() }]));
  if (!projectIds.length) return out;
  const rows = await prisma.resourceAssignment.findMany({
    where: { projectId: { in: [...projectIds] }, status: { in: ['XAC_NHAN', 'DANG_O'] }, kind: { in: ['CONG_NHAN', 'TO_DOI', 'NHAN_VIEN'] }, fromDate: { lte: day }, OR: [{ toDate: null }, { toDate: { gte: day } }] },
    select: { projectId: true, kind: true, workerId: true, crewId: true, employeeId: true },
  });
  const crewIds = [...new Set(rows.filter((r) => r.kind === 'TO_DOI' && r.crewId).map((r) => r.crewId!))];
  const crewWorkers = crewIds.length ? await prisma.worker.findMany({ where: { crewId: { in: crewIds }, active: true }, select: { id: true, crewId: true } }) : [];
  for (const r of rows) {
    const set = out.get(r.projectId!)!;
    if (r.kind === 'CONG_NHAN' && r.workerId) set.workerIds.add(r.workerId);
    if (r.kind === 'NHAN_VIEN' && r.employeeId) set.employeeIds.add(r.employeeId);
    if (r.kind === 'TO_DOI' && r.crewId) for (const w of crewWorkers) if (w.crewId === r.crewId) set.workerIds.add(w.id);
  }
  return out;
}

/**
 * Hồ sơ người (nghề, chức danh, nhóm đối tượng) và chứng chỉ của họ. Công nhân đã nối hồ sơ nhân viên gộp làm một người (khóa = công nhân);
 * nhân viên đã có công nhân nối thì không lặp lại.
 */
export async function peopleWithCerts(prisma: PrismaService, workerIds: readonly string[], employeeIds: readonly string[]) {
  const workers = workerIds.length
    ? await prisma.worker.findMany({ where: { id: { in: [...workerIds] } }, select: { id: true, fullName: true, trade: true, crewId: true, employeeId: true, employee: { select: { jobTitleId: true } } } })
    : [];
  const linked = new Set(workers.map((w) => w.employeeId).filter((v): v is string => Boolean(v)));
  const restEmployees = employeeIds.filter((e) => !linked.has(e));
  const [employees, linkedWorkers] = await Promise.all([
    restEmployees.length ? prisma.employee.findMany({ where: { id: { in: restEmployees } }, select: { id: true, fullName: true, jobTitleId: true } }) : [],
    restEmployees.length ? prisma.worker.findMany({ where: { employeeId: { in: restEmployees } }, select: { id: true, employeeId: true, trade: true, crewId: true } }) : [],
  ]);
  const allWorkerIds = [...workers.map((w) => w.id), ...linkedWorkers.map((w) => w.id)];
  const allEmployeeIds = [...linked, ...employees.map((e) => e.id)];
  const or = [...(allWorkerIds.length ? [{ workerId: { in: allWorkerIds } }] : []), ...(allEmployeeIds.length ? [{ employeeId: { in: allEmployeeIds } }] : [])];
  const [profiles, certs] = await Promise.all([
    or.length ? prisma.workerSafetyProfile.findMany({ where: { OR: or }, select: { workerId: true, employeeId: true, groupId: true } }) : [],
    or.length ? prisma.employeeCertificate.findMany({ where: { OR: or }, select: { id: true, number: true, workerId: true, employeeId: true, certType: true, issueDate: true, expiryDate: true, qrToken: true } }) : [],
  ]);
  const groupOf = (workerId: string | null, employeeId: string | null) =>
    (profiles.find((p) => workerId && p.workerId === workerId) ?? profiles.find((p) => employeeId && p.employeeId === employeeId))?.groupId ?? null;
  const people: PersonRow[] = [
    ...workers.map((w) => ({ key: `cn:${w.id}`, workerId: w.id, employeeId: w.employeeId, fullName: w.fullName, crewId: w.crewId, trade: w.trade, jobTitleId: w.employee?.jobTitleId ?? null, groupId: groupOf(w.id, w.employeeId) })),
    ...employees.map((e) => {
      const w = linkedWorkers.find((x) => x.employeeId === e.id);
      return { key: `nv:${e.id}`, workerId: w?.id ?? null, employeeId: e.id, fullName: e.fullName, crewId: w?.crewId ?? null, trade: w?.trade ?? null, jobTitleId: e.jobTitleId, groupId: groupOf(w?.id ?? null, e.id) };
    }),
  ];
  const certsOf = (p: PersonRow): CertRow[] => certs.filter((c) => (p.workerId !== null && c.workerId === p.workerId) || (p.employeeId !== null && c.employeeId === p.employeeId));
  return { people, certsOf };
}

/** Nhắc AN_TOAN: thẻ, chứng chỉ an toàn sắp hết hạn và người đến chu kỳ huấn luyện lại (docs/56 mục 3.7). */
export async function trainingReminders(prisma: PrismaService, me: UserContext, at: Date, config: SafetyConfig): Promise<SafetyReminderItem[]> {
  if (me.external) return [];
  const today = new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const [requirements, qrTypes] = await Promise.all([
    prisma.safetyTrainingRequirement.findMany({ where: { active: true } }),
    prisma.employeeCertificate.findMany({ where: { qrToken: { not: null } }, distinct: ['certType'], select: { certType: true } }),
  ]);
  const safetyTypes = new Set([...requirements.map((r) => r.certType), ...qrTypes.map((c) => c.certType)]);
  if (!safetyTypes.size) return [];
  const projects = await prisma.forUser(me).project.findMany({ select: { id: true, code: true } });
  if (!projects.length) return [];
  const officers = await prisma.keyPersonnel.findMany({ where: { projectId: { in: projects.map((p) => p.id) }, role: 'PHU_TRACH_AN_TOAN', userId: me.userId }, select: { projectId: true, fromDate: true, toDate: true } });
  const officerOf = new Set(officers.filter((o) => keyPersonActiveOn(o, today)).map((o) => o.projectId));
  const mine = projects.filter((p) => officerOf.has(p.id) || can(me, 'HUAN_LUYEN_AT_SUA', p.id));
  if (!mine.length) return [];
  const deployed = await deployedPeople(prisma, mine.map((p) => p.id), today);
  const allWorkers = new Set<string>();
  const allEmployees = new Set<string>();
  for (const d of deployed.values()) {
    d.workerIds.forEach((w) => allWorkers.add(w));
    d.employeeIds.forEach((e) => allEmployees.add(e));
  }
  const { people, certsOf } = await peopleWithCerts(prisma, [...allWorkers], [...allEmployees]);
  const items: SafetyReminderItem[] = [];
  for (const p of mine) {
    const d = deployed.get(p.id)!;
    const here = people.filter((x) => (x.workerId !== null && d.workerIds.has(x.workerId)) || (x.employeeId !== null && d.employeeIds.has(x.employeeId)));
    for (const person of here) {
      const certs = certsOf(person);
      for (const e of expiringCertificates(certs, safetyTypes, today, config.soNgayBaoTruocTheHetHan)) {
        items.push({
          loai: 'AN_TOAN', id: person.workerId ?? person.employeeId!, khoaId: `the-an-toan:${p.id}:${person.key}:${e.loai}`, duAnId: p.id,
          moTa: `Dự án ${p.code}: ${person.fullName} — thẻ/chứng chỉ an toàn loại ${e.loai} ${e.conNgay < 0 ? 'đã hết hạn' : 'sắp hết hạn'} ngày ${dayText(e.hetHan)}`,
          hetHan: e.hetHan, muc: { kind: 'QUA_HAN', daysLeft: e.conNgay },
        });
      }
      const result = eligibility(requirements as TrainingRequirementLite[], person, certs, today, null);
      for (const r of result.yeuCau.filter((y) => y.denHanHuanLuyenLai)) {
        items.push({
          loai: 'AN_TOAN', id: person.workerId ?? person.employeeId!, khoaId: `huan-luyen-lai:${p.id}:${person.key}:${r.yeuCauId}`, duAnId: p.id,
          moTa: `Dự án ${p.code}: ${person.fullName} đã đến chu kỳ huấn luyện lại theo yêu cầu "${r.ten}"`,
          hetHan: today, muc: { kind: 'QUA_HAN', daysLeft: 0 },
        });
      }
    }
  }
  return items;
}

export interface RetrainingSuggestion {
  yeuCauId: string;
  tenYeuCau: string;
  khoaId: string | null;
  tenKhoa: string | null;
  loaiChungChi: string;
  quyDuKien: number;
  soNguoi: number;
  nguoi: { congNhanId: string | null; nhanVienId: string | null; hoTen: string; hanHuanLuyenLai: string }[];
}

/**
 * Gợi ý kế hoạch đào tạo năm `year` (M19): người sẽ đến chu kỳ huấn luyện lại trong năm (đã quá chu kỳ thì tính vào quý 1 của năm hiện tại).
 * Hạn tính từ chứng chỉ cùng loại cấp gần nhất. Yêu cầu không có chu kỳ thì không gợi ý.
 */
export async function retrainingSuggestions(prisma: PrismaService, year: number, now: Date): Promise<RetrainingSuggestion[]> {
  const requirements = (await prisma.safetyTrainingRequirement.findMany({ where: { active: true, retrainMonths: { not: null } }, orderBy: { createdAt: 'asc' } }));
  if (!requirements.length) return [];
  const types = [...new Set(requirements.map((r) => r.certType))];
  const holders = await prisma.employeeCertificate.findMany({ where: { certType: { in: types } }, select: { workerId: true, employeeId: true } });
  const [activeWorkers, activeEmployees] = await Promise.all([
    prisma.worker.findMany({ where: { active: true, OR: [{ id: { in: holders.map((h) => h.workerId).filter((v): v is string => Boolean(v)) } }, { employeeId: { in: holders.map((h) => h.employeeId).filter((v): v is string => Boolean(v)) } }] }, select: { id: true } }),
    prisma.employee.findMany({ where: { status: { not: 'DA_NGHI' }, id: { in: holders.map((h) => h.employeeId).filter((v): v is string => Boolean(v)) } }, select: { id: true } }),
  ]);
  const { people, certsOf } = await peopleWithCerts(prisma, activeWorkers.map((w) => w.id), activeEmployees.map((e) => e.id));
  const courses = await prisma.trainingCourse.findMany({ where: { id: { in: requirements.map((r) => r.courseId).filter((v): v is string => Boolean(v)) } }, select: { id: true, name: true } });
  const nowYear = Number(new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 4));
  const yearStart = Date.parse(`${year}-01-01T00:00:00.000Z`);
  const yearEnd = Date.parse(`${year}-12-31T00:00:00.000Z`);
  const out: RetrainingSuggestion[] = [];
  for (const r of requirements) {
    const due: RetrainingSuggestion['nguoi'] = [];
    let firstQuarter = 4;
    for (const person of people) {
      if (!applicableRequirements([r], person, r.workTypeId).length) continue;
      const same = certsOf(person).filter((c) => c.certType === r.certType && c.issueDate);
      if (!same.length) continue;
      const latest = same.sort((a, b) => b.issueDate!.getTime() - a.issueDate!.getTime())[0];
      const when = retrainDueDate(latest.issueDate, r.retrainMonths);
      if (!when || when.getTime() > yearEnd) continue;
      if (when.getTime() < yearStart && year !== nowYear) continue;
      const quarter = when.getTime() < yearStart ? 1 : Math.floor(when.getUTCMonth() / 3) + 1;
      firstQuarter = Math.min(firstQuarter, quarter);
      due.push({ congNhanId: person.workerId, nhanVienId: person.employeeId, hoTen: person.fullName, hanHuanLuyenLai: when.toISOString().slice(0, 10) });
    }
    if (!due.length) continue;
    due.sort((a, b) => a.hanHuanLuyenLai.localeCompare(b.hanHuanLuyenLai) || a.hoTen.localeCompare(b.hoTen, 'vi'));
    out.push({
      yeuCauId: r.id, tenYeuCau: r.name, khoaId: r.courseId, tenKhoa: courses.find((c) => c.id === r.courseId)?.name ?? null, loaiChungChi: r.certType,
      quyDuKien: firstQuarter, soNguoi: due.length, nguoi: due,
    });
  }
  return out;
}

