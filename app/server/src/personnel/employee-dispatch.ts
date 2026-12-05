// M19-3 (docs/52 mục 3.3, 4.3; PL-09, PL-43): phần nhân sự của điều động nhân viên — tổng kinh nghiệm, công trình đã làm sinh từ điều
// động kết thúc, nối nhân sự chủ chốt (KeyPersonnel) với hồ sơ, đề xuất vai trò theo dự án (không tự gán).
// Các hàm đọc ghi ở đây dùng PrismaService KHÔNG lọc phạm vi (hồ sơ nhân viên là danh mục toàn công ty); nơi gọi đã kiểm quyền.
import { writeAudit } from '../common/audit.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { DAY_MS, dayNo, HOLDING_STATUSES } from '../machines/dispatch-calc.js';
import type { TitleRoleMapping } from './hr-config.js';
import { revokeFeedsOfEmployee } from '../work/calendar-feed.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export const KEY_ROLE_LABELS: Record<string, string> = {
  CHI_HUY_TRUONG: 'Chỉ huy trưởng',
  PHU_TRACH_AN_TOAN: 'Phụ trách an toàn',
  PHU_TRACH_KY_THUAT: 'Phụ trách kỹ thuật',
  PHU_TRACH_CHAT_LUONG: 'Phụ trách chất lượng',
  KHAC: 'Khác',
};

/** Số tháng tròn từ `from` đến `to` (không âm; tháng chưa đủ ngày không tính). */
export function wholeMonthsBetween(from: Date, to: Date): number {
  if (to <= from) return 0;
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() < from.getUTCDate()) months -= 1;
  return Math.max(0, months);
}

/** M19-3c: khoảng tạm nghỉ [fromDate, toDate) — toDate null = còn đang tạm nghỉ. */
export interface PauseRange {
  fromDate: Date;
  toDate: Date | null;
}

/** M19-3c: một dòng lịch sử trạng thái (bảng EmployeeStatusHistory, chỉ thêm). */
export interface StatusHistoryEntry {
  status: string;
  effectiveDate: Date;
  createdAt?: Date;
}

/** Cách đọc lịch sử trạng thái kèm hồ sơ (Prisma include/select), đúng thứ tự để dựng khoảng tạm nghỉ. */
export const STATUS_HISTORY_SELECT = {
  select: { status: true, effectiveDate: true, createdAt: true },
  orderBy: [{ effectiveDate: 'asc' as const }, { createdAt: 'asc' as const }],
};

/**
 * M19-3c: khoảng TAM_NGHI dựng từ lịch sử trạng thái: mỗi dòng có hiệu lực từ ngày của nó đến ngày của dòng kế tiếp (không tính ngày đó).
 * Cùng ngày có nhiều dòng thì dòng ghi sau cùng là trạng thái của ngày đó.
 */
export function pauseRangesFromHistory(rows: readonly StatusHistoryEntry[]): PauseRange[] {
  const sorted = [...rows].sort((a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime() || (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
  // Mỗi ngày một trạng thái: dòng ghi sau cùng của ngày đó.
  const byDay = new Map<number, StatusHistoryEntry>();
  for (const r of sorted) byDay.set(dayNo(r.effectiveDate), r);
  const days = [...byDay.entries()].sort((x, y) => x[0] - y[0]);
  const out: PauseRange[] = [];
  days.forEach(([, r], i) => {
    if (r.status !== 'TAM_NGHI') return;
    const next = days[i + 1]?.[1].effectiveDate ?? null;
    const last = out[out.length - 1];
    // Hai dòng TAM_NGHI liền nhau (không có trạng thái khác xen giữa) gộp một khoảng.
    if (last && last.toDate && dayNo(last.toDate) === dayNo(r.effectiveDate)) last.toDate = next;
    else out.push({ fromDate: r.effectiveDate, toDate: next });
  });
  return out;
}

/** Số ngày tạm nghỉ nằm trong [from, to) (khoảng tạm nghỉ chồng nhau chỉ tính một lần). */
export function pausedDaysWithin(pauses: readonly PauseRange[], from: Date, to: Date): number {
  const start = dayNo(from);
  const end = dayNo(to);
  const days = new Set<number>();
  for (const p of pauses) {
    const a = Math.max(start, dayNo(p.fromDate));
    const b = Math.min(end, p.toDate ? dayNo(p.toDate) : end);
    for (let n = a; n < b; n += 1) days.add(n);
  }
  return days.size;
}

/**
 * Tổng kinh nghiệm (docs/52 mục 4.3) = số tháng trước khi vào 368 (nhập) + số tháng tròn từ ngày vào đến hôm nay (hoặc ngày nghỉ nếu đã
 * nghỉ) trừ thời gian TAM_NGHI. Đây là cách tính do phần mềm chọn, hiển thị rõ; không thay cách xét kinh nghiệm theo luật của PL-09.
 * M19-3c — cách trừ (phiên tự động quyết): đếm số ngày tạm nghỉ trong khoảng ở 368 (lịch sử trạng thái), lùi ngày cuối đúng số ngày đó,
 * rồi đếm tháng tròn từ ngày vào. Không có lịch sử (dữ liệu cũ) thì không trừ.
 */
export function totalExperienceMonths(e: { priorExperienceMonths: number; joinDate: Date | null; leaveDate: Date | null; statusHistory?: readonly StatusHistoryEntry[] }, at: Date, pauses?: readonly PauseRange[]): number {
  const prior = Math.max(0, e.priorExperienceMonths);
  if (!e.joinDate) return prior;
  const end = e.leaveDate && e.leaveDate < at ? e.leaveDate : at;
  const ranges = pauses ?? pauseRangesFromHistory(e.statusHistory ?? []);
  const paused = end > e.joinDate ? pausedDaysWithin(ranges, e.joinDate, end) : 0;
  return prior + wholeMonthsBetween(e.joinDate, new Date(end.getTime() - paused * DAY_MS));
}

/** Câu giải thích cách tính tổng kinh nghiệm (hiện trên màn hình, API). */
export const EXPERIENCE_RULE_TEXT =
  'Số tháng trước khi vào 368 cộng số tháng tròn từ ngày vào đến hôm nay (hoặc ngày nghỉ), trừ thời gian tạm nghỉ theo lịch sử trạng thái (lùi ngày cuối đúng số ngày tạm nghỉ). Cách tính của phần mềm, không thay cách xét theo PL-09.';

/** Ghi thêm một dòng lịch sử trạng thái (bảng chỉ thêm). */
export async function appendStatusHistory(db: Db, input: { employeeId: string; status: string; effectiveDate: Date; userId: string | null; note?: string | null }): Promise<void> {
  await (db as PrismaService).employeeStatusHistory.create({
    data: { employeeId: input.employeeId, status: input.status as 'CHINH_THUC', effectiveDate: input.effectiveDate, createdById: input.userId, note: input.note ?? null },
  });
  // M30-11 (docs/63 mục 4.8; PL-17): nghỉ việc thì tự thu hồi đường dẫn lịch riêng.
  if (input.status === 'DA_NGHI') await revokeFeedsOfEmployee(db as PrismaService, input.employeeId);
}

export interface HistorySegment {
  role: string | null;
  fromDate: Date;
  toDate: Date;
}

/** Vai trò ghi vào công trình đã làm: vai trò chủ chốt (nhãn) hoặc vai trò ghi chữ. */
export function assignmentRoleText(a: { keyRole: string | null; roleText: string | null }): string | null {
  if (a.keyRole) return KEY_ROLE_LABELS[a.keyRole] ?? a.keyRole;
  return a.roleText?.trim() || null;
}

/**
 * Gộp các điều động đã kết thúc của MỘT nhân viên ở MỘT dự án thành dòng công trình đã làm: cùng vai trò và liền nhau (điều động sau bắt
 * đầu không muộn hơn ngày kế tiếp ngày kết thúc của điều động trước) thì gộp một dòng.
 */
export function mergeHistory(assignments: readonly { keyRole: string | null; roleText: string | null; fromDate: Date; toDate: Date | null }[]): HistorySegment[] {
  const ended = assignments.filter((a): a is typeof a & { toDate: Date } => a.toDate !== null);
  const byRole = new Map<string, HistorySegment[]>();
  for (const a of [...ended].sort((x, y) => x.fromDate.getTime() - y.fromDate.getTime())) {
    const role = assignmentRoleText(a);
    const key = role ?? '';
    const list = byRole.get(key) ?? [];
    const last = list[list.length - 1];
    if (last && dayNo(a.fromDate) <= dayNo(last.toDate) + 1) {
      if (a.toDate > last.toDate) last.toDate = a.toDate;
    } else {
      list.push({ role, fromDate: a.fromDate, toDate: a.toDate });
    }
    byRole.set(key, list);
  }
  return [...byRole.values()].flat().sort((x, y) => x.fromDate.getTime() - y.fromDate.getTime());
}

/** Vai trò đề xuất theo chức danh (cấu hình `nhanSu.anhXaChucDanhVaiTro`), bỏ vai trò người đó đã có ở dự án. */
export function suggestedRoles(mapping: readonly TitleRoleMapping[], jobTitleCode: string | null, existing: readonly string[]): string[] {
  if (!jobTitleCode) return [];
  const roles = mapping.filter((m) => m.chucDanh === jobTitleCode).map((m) => m.vaiTro);
  return [...new Set(roles)].filter((r) => !existing.includes(r));
}

/**
 * Sinh lại các dòng công trình đã làm nguồn DIEU_DONG của nhân viên ở dự án (dòng nguồn điều động không sửa tay, sửa điều động thì sinh
 * lại). Tính từ các điều động KET_THUC và — M19-3b (docs/52 mục 4.3) — các điều động đã xác nhận (XAC_NHAN, DANG_O) mà ĐÃ QUA ngày kết
 * thúc (đến ngày `at` chưa ai bấm kết thúc). Kết quả gộp giống hệt các dòng đang có thì không ghi lại (giữ xác nhận, không đổi mã dòng).
 * Trả số dòng.
 */
export async function rebuildDispatchHistory(db: Db, input: { employeeId: string; projectId: string; userId: string | null; at?: Date }): Promise<number> {
  const p = db as PrismaService;
  const at = input.at ?? null;
  const rows = await p.resourceAssignment.findMany({
    where: {
      kind: 'NHAN_VIEN', employeeId: input.employeeId, projectId: input.projectId,
      OR: [{ status: 'KET_THUC' }, ...(at ? [{ status: { in: [...HOLDING_STATUSES] }, toDate: { lt: at } }] : [])],
    },
    select: { keyRole: true, roleText: true, fromDate: true, toDate: true },
  });
  const segments = mergeHistory(rows);
  const existing = await p.employeeProjectHistory.findMany({ where: { employeeId: input.employeeId, projectId: input.projectId, source: 'DIEU_DONG' }, select: { role: true, fromDate: true, toDate: true } });
  if (sameSegments(existing, segments)) return segments.length;
  const project = await p.project.findUnique({ where: { id: input.projectId }, select: { name: true, workType: true, workGrade: true, investor: { select: { name: true } } } });
  await p.employeeProjectHistory.deleteMany({ where: { employeeId: input.employeeId, projectId: input.projectId, source: 'DIEU_DONG' } });
  for (const s of segments) {
    await p.employeeProjectHistory.create({
      data: {
        employeeId: input.employeeId, projectId: input.projectId, projectName: project?.name ?? null, workTypeCode: project?.workType ?? null, grade: project?.workGrade ?? null,
        role: s.role, fromDate: s.fromDate, toDate: s.toDate, investorName: project?.investor?.name ?? null, source: 'DIEU_DONG', createdById: input.userId,
      },
    });
  }
  return segments.length;
}

/** Hai bộ dòng công trình đã làm giống nhau (vai trò, từ – đến), không kể thứ tự. */
export function sameSegments(a: readonly { role: string | null; fromDate: Date; toDate: Date | null }[], b: readonly HistorySegment[]): boolean {
  const key = (x: { role: string | null; fromDate: Date; toDate: Date | null }) => `${x.role ?? ''}|${dayNo(x.fromDate)}|${x.toDate ? dayNo(x.toDate) : ''}`;
  if (a.length !== b.length) return false;
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.every((k, i) => k === right[i]);
}

/**
 * M19-3b (docs/52 mục 4.3): chạy hằng ngày cùng lượt gửi nhắc — điều động nhân viên đã xác nhận mà đã qua ngày kết thúc (chưa ai bấm kết
 * thúc) vẫn sinh công trình đã làm. Không đổi trạng thái điều động (người điều động vẫn bấm kết thúc như M13). Chạy lại không sinh trùng.
 * Trả số cặp nhân viên × dự án đã xét.
 */
export async function syncElapsedDispatchHistory(db: Db, at: Date): Promise<number> {
  const p = db as PrismaService;
  const due = await p.resourceAssignment.findMany({
    // M19-3c: điều động về đơn vị (projectId trống) không sinh công trình đã làm.
    where: { kind: 'NHAN_VIEN', employeeId: { not: null }, projectId: { not: null }, status: { in: [...HOLDING_STATUSES] }, toDate: { lt: at } },
    select: { employeeId: true, projectId: true },
  });
  const pairs = new Map<string, { employeeId: string; projectId: string }>();
  for (const d of due) if (d.employeeId && d.projectId) pairs.set(`${d.employeeId}|${d.projectId}`, { employeeId: d.employeeId, projectId: d.projectId });
  for (const pair of pairs.values()) await rebuildDispatchHistory(p, { ...pair, userId: null, at });
  return pairs.size;
}

/** Công trình đã làm dạng cột `pastProjects` của KeyPersonnel ([{ ten, loai, cap, vaiTro }]). */
export async function pastProjectsOf(db: Db, employeeId: string): Promise<{ ten: string; loai?: string; cap?: string; vaiTro?: string }[]> {
  const rows = await (db as PrismaService).employeeProjectHistory.findMany({ where: { employeeId }, orderBy: [{ fromDate: 'asc' }] });
  return rows.map((r) => ({ ten: r.projectName ?? '', ...(r.workTypeCode ? { loai: r.workTypeCode } : {}), ...(r.grade ? { cap: r.grade } : {}), ...(r.role ? { vaiTro: r.role } : {}) }));
}

/**
 * Dữ liệu PL-09, PL-43 của một dòng nhân sự chủ chốt: dòng đã nối hồ sơ (employeeId) thì họ tên, trình độ, kinh nghiệm lấy từ hồ sơ;
 * dòng chưa nối giữ các cột chữ cũ. Chứng chỉ hành nghề vẫn đọc từ dòng (chứng chỉ của hồ sơ là việc M19-7).
 */
export async function keyPersonnelFacts<T extends { employeeId: string | null; personName: string; education: string | null; experienceMonths: number | null }>(db: Db, row: T, at: Date): Promise<T> {
  if (!row.employeeId) return row;
  const e = await (db as PrismaService).employee.findUnique({ where: { id: row.employeeId }, select: { fullName: true, education: true, priorExperienceMonths: true, joinDate: true, leaveDate: true, statusHistory: STATUS_HISTORY_SELECT } });
  if (!e) return row;
  return { ...row, personName: e.fullName, education: e.education ?? null, experienceMonths: totalExperienceMonths(e, at) } as T;
}

/**
 * Xác nhận điều động có vai trò chủ chốt: tạo hoặc cập nhật dòng KeyPersonnel của dự án với employeeId, điền sẵn từ hồ sơ. Kết luận đánh
 * giá PL-09 vẫn do người có NHAN_SU_DANH_GIA ghi: dòng cập nhật đưa về CHO_DANH_GIA. Thứ tự tìm dòng: cùng dự án, cùng vai trò, cùng
 * nhân viên; rồi dòng chưa nối cùng vai trò, cùng họ tên (nối dòng nhập tay cũ); không có thì tạo mới.
 */
export async function syncKeyPersonnel(db: Db, input: { projectId: string; employeeId: string; keyRole: string; decisionNo: string | null; userId: string; at: Date }): Promise<string> {
  const p = db as PrismaService;
  const e = await p.employee.findUniqueOrThrow({ where: { id: input.employeeId }, select: { fullName: true, education: true, major: true, priorExperienceMonths: true, joinDate: true, leaveDate: true, statusHistory: STATUS_HISTORY_SELECT } });
  const data = {
    personName: e.fullName,
    education: e.education ?? null,
    major: e.major ?? null,
    experienceMonths: totalExperienceMonths(e, input.at),
    pastProjects: await pastProjectsOf(p, input.employeeId),
    ...(input.decisionNo ? { assignmentDecision: input.decisionNo } : {}),
  };
  const role = input.keyRole as 'CHI_HUY_TRUONG';
  const norm = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
  let existing = await p.keyPersonnel.findFirst({ where: { projectId: input.projectId, role, employeeId: input.employeeId } });
  if (!existing) {
    const loose = await p.keyPersonnel.findMany({ where: { projectId: input.projectId, role, employeeId: null } });
    existing = loose.find((k) => norm(k.personName) === norm(e.fullName)) ?? null;
  }
  if (existing) {
    const after = await p.keyPersonnel.update({ where: { id: existing.id }, data: { ...data, employeeId: input.employeeId, assessment: 'CHO_DANH_GIA', assessorId: null, assessedAt: null } });
    await writeAudit(p, { entityType: 'KeyPersonnel', entityId: existing.id, action: 'SUA', projectId: input.projectId, userId: input.userId, before: existing, after });
    return existing.id;
  }
  const created = await p.keyPersonnel.create({ data: { ...data, projectId: input.projectId, role, employeeId: input.employeeId, createdById: input.userId } });
  await writeAudit(p, { entityType: 'KeyPersonnel', entityId: created.id, action: 'TAO', projectId: input.projectId, userId: input.userId, after: created });
  return created.id;
}

/** Ngày kế tiếp (dùng khi so liền nhau). */
export const nextDay = (d: Date) => new Date((dayNo(d) + 1) * DAY_MS);
