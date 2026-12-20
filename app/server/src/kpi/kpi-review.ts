// M20-6b (docs/53 mục 3.3, 4.6; kiểm thử M20 số 11, 12 phần phân bổ): ba bước đánh giá KPI cá nhân — hàm thuần.
// - Các bước TU_DANH_GIA, QUAN_LY_DANH_GIA, DUYET lưu riêng (KpiPersonalReview), mỗi vòng (mỗi lần chốt kỳ) mỗi bước đúng một bản ghi,
//   không sửa, không ghi đè. Trả lại rồi chốt lại thì sang vòng mới; các bước vòng cũ giữ nguyên để xem.
// - Hạn bước = ngày cuối kỳ + số ngày cấu hình `kpiCaNhan.hanBuoc` (hết ngày theo giờ Việt Nam). Quá hạn chỉ nhắc, không tự chuyển bước.
// - Quản lý đánh giá trước khi nhân viên tự đánh giá: chỉ được khi đã quá hạn bước tự đánh giá (để nhân viên không chặn mãi được quy trình).
// - Tỷ lệ phân bổ xếp loại (`kpiCaNhan.phanBo`) vượt khuyến nghị: chỉ cảnh báo người duyệt, không chặn.
// - M20-6d: nhắc loại CONG_VIEC khi quá hạn bước đang chờ (người phải làm bước đó), mỗi ngày một khóa; không tự chuyển bước, không tự chấm.
import { subjectEmployeeOf } from '../approvals/approval-people.js';
import { activeRoleAssignments, waitingUsers } from '../approvals/approval-service.js';
import type { UserContext } from '../access/user-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { addCalendarDays, endOfVnDay, vnDate } from '../work/work-calendar.js';
import { kpiCaNhanConfig, type KpiCaNhanConfig } from './kpi-personal.js';

export const REVIEW_STEPS = ['TU_DANH_GIA', 'QUAN_LY_DANH_GIA', 'DUYET'] as const;
export type ReviewStep = (typeof REVIEW_STEPS)[number];

export const REVIEW_STEP_LABELS: Record<ReviewStep, string> = {
  TU_DANH_GIA: 'Nhân viên tự đánh giá',
  QUAN_LY_DANH_GIA: 'Quản lý trực tiếp đánh giá',
  DUYET: 'Duyệt',
};

/** Hạn của các bước: hết ngày (giờ Việt Nam) của ngày cuối kỳ + số ngày cấu hình. */
export function stepDeadlines(config: KpiCaNhanConfig, toIso: string): Record<ReviewStep, Date> {
  return {
    TU_DANH_GIA: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.tuDanhGia)),
    QUAN_LY_DANH_GIA: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.quanLy)),
    DUYET: endOfVnDay(addCalendarDays(toIso, config.hanBuoc.duyet)),
  };
}

/**
 * Lý do chưa ghi được bước quản lý (null = được). Có bước tự đánh giá (cấu hình) mà nhân viên chưa làm ở vòng này thì phải chờ đến hết hạn
 * bước tự đánh giá.
 */
export function managerStepBlocked(config: KpiCaNhanConfig, toIso: string, selfDone: boolean, now: Date): string | null {
  if (!config.coTuDanhGia || selfDone) return null;
  const deadline = stepDeadlines(config, toIso).TU_DANH_GIA;
  if (now.getTime() > deadline.getTime()) return null;
  return `Nhân viên chưa tự đánh giá; quản lý đánh giá được sau khi nhân viên tự đánh giá hoặc sau hạn tự đánh giá (${addCalendarDays(toIso, config.hanBuoc.tuDanhGia)}).`;
}

/** Bước đang chờ của một vòng (để nhắc quá hạn và hiện trên màn hình). null = đã xong cả ba bước. */
export function pendingStep(config: KpiCaNhanConfig, done: ReadonlySet<ReviewStep>): ReviewStep | null {
  if (config.coTuDanhGia && !done.has('TU_DANH_GIA') && !done.has('QUAN_LY_DANH_GIA')) return 'TU_DANH_GIA';
  if (!done.has('QUAN_LY_DANH_GIA')) return 'QUAN_LY_DANH_GIA';
  if (!done.has('DUYET')) return 'DUYET';
  return null;
}

/**
 * Cảnh báo tỷ lệ phân bổ xếp loại trong một đơn vị, một kỳ: số người ở một mức × 10.000 vượt (tối đa phần vạn × tổng số người có xếp
 * loại) thì cảnh báo. Người chưa có xếp loại không tính vào tổng. Cấu hình trống thì không kiểm.
 */
export function allocationWarnings(phanBo: KpiCaNhanConfig['phanBo'], grades: readonly (string | null)[]): string[] {
  const graded = grades.filter((g): g is string => g !== null);
  if (!phanBo.length || !graded.length) return [];
  const count = new Map<string, number>();
  for (const g of graded) count.set(g, (count.get(g) ?? 0) + 1);
  const out: string[] = [];
  for (const rule of phanBo) {
    const n = count.get(rule.xepLoai) ?? 0;
    if (n * 10_000 > rule.toiDaPhanVan * graded.length) {
      const pct = (rule.toiDaPhanVan / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
      out.push(`Mức "${rule.xepLoai}": ${n}/${graded.length} người, vượt tỷ lệ khuyến nghị tối đa ${pct}% (chỉ cảnh báo, không chặn).`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------- M20-6d: người của từng bước, nhắc quá hạn bước

type PeopleDb = Pick<PrismaService, 'employee' | 'orgUnit' | 'roleAssignment'>;

/** Tài khoản của quản lý trực tiếp (Employee.managerId) của nhân viên; không có thì null. */
export async function directManagerUserIdOf(db: PeopleDb, employeeId: string | null): Promise<string | null> {
  if (!employeeId) return null;
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { managerId: true } });
  if (!employee?.managerId) return null;
  return (await db.employee.findUnique({ where: { id: employee.managerId }, select: { userId: true } }))?.userId ?? null;
}

export type PersonalApprovalRoute = { kind: 'TRUONG_DON_VI'; userId: string } | { kind: 'M14' };

/**
 * Người duyệt dự kiến của bộ cá nhân theo bảng mặc định loại KPI (docs/53 mục 4.6; M20-6e): nhân viên thường (không là trưởng đơn vị, không
 * là chỉ huy trưởng) có trưởng đơn vị → trưởng đơn vị của nhân viên (đơn vị nhân viên, không có trưởng thì đơn vị cha gần nhất; trưởng đã nghỉ
 * thì bỏ qua); còn lại → ban giám đốc qua bảng hạn mức. Việc duyệt thật luôn qua phiên M14 (cấp TRUONG_DON_VI_NHAN_VIEN chụp người lúc trình).
 */
export async function personalApprovalRouteOf(db: PeopleDb, employeeId: string | null): Promise<PersonalApprovalRoute> {
  const subject = await subjectEmployeeOf(db, employeeId);
  if (subject.isManagerial || !subject.headUserId) return { kind: 'M14' };
  return { kind: 'TRUONG_DON_VI', userId: subject.headUserId };
}

/** Người đang được chờ duyệt ở phiên M14 của bộ (trực tiếp và người được ủy quyền); chưa có phiên thì người duyệt dự kiến. */
export async function approvalWaitersOf(prisma: PrismaService, card: { id: string; employeeId: string | null }): Promise<string[]> {
  const request = await prisma.approvalRequest.findFirst({ where: { docType: 'KPI', docId: card.id, status: 'DANG_DUYET' }, include: { steps: true } });
  if (!request) {
    const route = await personalApprovalRouteOf(prisma, card.employeeId);
    return route.kind === 'TRUONG_DON_VI' ? [route.userId] : [];
  }
  const waiting = await waitingUsers(prisma, request as Parameters<typeof waitingUsers>[1], await activeRoleAssignments(prisma));
  return [...new Set([...waiting.direct, ...waiting.delegates.map((d) => d.userId)])];
}

/**
 * M7-2c: trong các bộ `cardIds`, bộ nào đang có phiên M14 mở (`open`) và phiên nào đang chờ `userId` (`waiting`), trực tiếp hoặc được ủy quyền
 * — cùng quy tắc với `approvalWaitersOf` nhưng vai trò và ủy quyền chỉ đọc một lần. Chỉ cần ủy quyền giao cho chính người này.
 */
async function openApprovalsOf(prisma: PrismaService, userId: string, cardIds: string[]): Promise<{ open: Set<string>; waiting: Set<string> }> {
  const open = new Set<string>();
  const waiting = new Set<string>();
  if (!cardIds.length) return { open, waiting };
  const requests = await prisma.approvalRequest.findMany({ where: { docType: 'KPI', docId: { in: cardIds }, status: 'DANG_DUYET' }, include: { steps: true } });
  if (!requests.length) return { open, waiting };
  const roles = await activeRoleAssignments(prisma);
  const delegations = await prisma.approvalDelegation.findMany({ where: { delegateId: userId, status: 'HIEU_LUC' } });
  for (const request of requests) {
    open.add(request.docId);
    const people = await waitingUsers(prisma, request as Parameters<typeof waitingUsers>[1], roles, undefined, delegations as Parameters<typeof waitingUsers>[4]);
    if (people.direct.includes(userId) || people.delegates.some((d) => d.userId === userId)) waiting.add(request.docId);
  }
  return { open, waiting };
}

export interface KpiReviewReminder {
  loai: 'CONG_VIEC';
  id: string;
  khoaId: string;
  duAnId: null;
  moTa: string;
  hetHan: Date;
  muc: { kind: 'QUA_HAN'; daysLeft: number };
}

/**
 * Nhắc quá hạn bước đánh giá KPI cá nhân cho người đang đăng nhập (docs/53 mục 4.6): bộ đã chốt (CHO_DUYET), bước đang chờ của vòng hiện
 * tại đã quá hạn (hết ngày cuối kỳ + số ngày cấu hình). Người nhận: tự đánh giá — chính nhân viên; quản lý — quản lý trực tiếp và người được
 * chỉ định thay; duyệt — người đang được chờ ở phiên M14 của bộ (trực tiếp hoặc được ủy quyền; M20-6e). Trung tâm nhắc CHO_DUYET của M14 không
 * nhắc chứng từ không thuộc dự án nên không trùng.
 * Khóa chống trùng: bộ + vòng + bước + ngày (mỗi ngày tối đa một nhắc cho một bước). Chỉ nhắc: không tự chuyển bước, không tự chấm.
 */
export async function kpiReviewReminders(prisma: PrismaService, me: UserContext, at: Date): Promise<KpiReviewReminder[]> {
  if (me.external) return [];
  const cards = await prisma.kpiScorecard.findMany({
    where: { objectKind: 'CA_NHAN', status: 'CHO_DUYET', employeeId: { not: null } },
    select: { id: true, employeeId: true, fromDate: true, toDate: true, reviewRound: true, managerDelegateId: true },
    orderBy: [{ toDate: 'asc' }, { id: 'asc' }],
    take: 2000,
  });
  if (!cards.length) return [];
  const config = await kpiCaNhanConfig(prisma);
  const day = vnDate(at);
  const reviews = await prisma.kpiPersonalReview.findMany({ where: { scorecardId: { in: cards.map((c) => c.id) } }, select: { scorecardId: true, round: true, step: true } });
  const doneOf = new Map<string, Set<ReviewStep>>();
  for (const r of reviews) {
    const key = `${r.scorecardId}:${r.round}`;
    doneOf.set(key, (doneOf.get(key) ?? new Set()).add(r.step as ReviewStep));
  }
  const overdue = cards.flatMap((card) => {
    const step = pendingStep(config, doneOf.get(`${card.id}:${card.reviewRound}`) ?? new Set());
    if (!step) return [];
    const toIso = card.toDate.toISOString().slice(0, 10);
    const deadline = stepDeadlines(config, toIso)[step];
    return at.getTime() <= deadline.getTime() ? [] : [{ card, step, toIso, deadline }];
  });
  if (!overdue.length) return [];
  // M7-2c: hàm này chạy cho TỪNG người nhận nhắc và xét bộ quá hạn của cả công ty, nên nhân viên, quản lý, phiên duyệt, vai trò, ủy quyền
  // đọc chung một lần, không đọc lại theo từng bộ.
  const employees = new Map((await prisma.employee.findMany({ where: { id: { in: [...new Set(overdue.map((o) => o.card.employeeId!))] } }, select: { id: true, fullName: true, userId: true, managerId: true } })).map((e) => [e.id, e]));
  const managerIds = [...new Set(overdue.filter((o) => o.step === 'QUAN_LY_DANH_GIA').flatMap((o) => employees.get(o.card.employeeId!)?.managerId ?? []))];
  const managerUsers = new Map(managerIds.length ? (await prisma.employee.findMany({ where: { id: { in: managerIds } }, select: { id: true, userId: true } })).map((e) => [e.id, e.userId]) : []);
  const approvals = await openApprovalsOf(prisma, me.userId, overdue.filter((o) => o.step === 'DUYET').map((o) => o.card.id));
  const out: KpiReviewReminder[] = [];
  for (const { card, step, toIso, deadline } of overdue) {
    const employee = employees.get(card.employeeId!);
    let mine: boolean;
    if (step === 'TU_DANH_GIA') mine = employee?.userId === me.userId;
    else if (step === 'QUAN_LY_DANH_GIA') mine = card.managerDelegateId === me.userId || (!!employee?.managerId && managerUsers.get(employee.managerId) === me.userId);
    else if (approvals.open.has(card.id)) mine = approvals.waiting.has(card.id);
    else {
      // Chưa có phiên M14 (hiếm): người duyệt dự kiến, như `approvalWaitersOf`.
      const route = await personalApprovalRouteOf(prisma, card.employeeId);
      mine = route.kind === 'TRUONG_DON_VI' && route.userId === me.userId;
    }
    if (!mine) continue;
    const whose = employee?.userId === me.userId ? 'của bạn' : `của ${employee?.fullName ?? 'nhân viên'}`;
    const fromIso = card.fromDate.toISOString().slice(0, 10);
    out.push({
      loai: 'CONG_VIEC',
      id: card.id,
      khoaId: `kpi:${card.id}:v${card.reviewRound}:${step}:${day}`,
      duAnId: null,
      moTa: `Bộ chỉ tiêu cá nhân ${whose} (${fromIso} – ${toIso}): quá hạn bước "${REVIEW_STEP_LABELS[step]}"`,
      hetHan: deadline,
      muc: { kind: 'QUA_HAN', daysLeft: daysBetween(at, deadline) },
    });
  }
  return out;
}
