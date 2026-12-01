// M20-6b (docs/53 mục 3.3, 4.6; kiểm thử M20 số 11, 12 phần phân bổ): ba bước đánh giá KPI cá nhân — hàm thuần.
// - Các bước TU_DANH_GIA, QUAN_LY_DANH_GIA, DUYET lưu riêng (KpiPersonalReview), mỗi vòng (mỗi lần chốt kỳ) mỗi bước đúng một bản ghi,
//   không sửa, không ghi đè. Trả lại rồi chốt lại thì sang vòng mới; các bước vòng cũ giữ nguyên để xem.
// - Hạn bước = ngày cuối kỳ + số ngày cấu hình `kpiCaNhan.hanBuoc` (hết ngày theo giờ Việt Nam). Quá hạn chỉ nhắc, không tự chuyển bước.
// - Quản lý đánh giá trước khi nhân viên tự đánh giá: chỉ được khi đã quá hạn bước tự đánh giá (để nhân viên không chặn mãi được quy trình).
// - Tỷ lệ phân bổ xếp loại (`kpiCaNhan.phanBo`) vượt khuyến nghị: chỉ cảnh báo người duyệt, không chặn.
// - M20-6d: nhắc loại CONG_VIEC khi quá hạn bước đang chờ (người phải làm bước đó), mỗi ngày một khóa; không tự chuyển bước, không tự chấm.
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
 * Người duyệt bộ cá nhân (docs/53 mục 4.6): mặc định trưởng đơn vị của nhân viên (đơn vị nhân viên, không có trưởng thì đơn vị cha gần
 * nhất). Nhân viên là trưởng một đơn vị hoặc là chỉ huy trưởng (vai trò ở dự án nào đó), hoặc không tìm được trưởng đơn vị: duyệt qua bộ
 * luồng duyệt chung M14 loại KPI (bảng mặc định: ban giám đốc).
 */
export async function personalApprovalRouteOf(db: PeopleDb, employeeId: string | null): Promise<PersonalApprovalRoute> {
  if (!employeeId) return { kind: 'M14' };
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, userId: true, orgUnitId: true } });
  if (!employee) return { kind: 'M14' };
  if (await db.orgUnit.findFirst({ where: { headEmployeeId: employee.id }, select: { id: true } })) return { kind: 'M14' };
  if (employee.userId && (await db.roleAssignment.findFirst({ where: { userId: employee.userId, role: 'CHI_HUY_TRUONG' }, select: { id: true } }))) return { kind: 'M14' };
  let unitId: string | null = employee.orgUnitId;
  for (let guard = 0; unitId && guard < 30; guard += 1) {
    const unit: { headEmployeeId: string | null; parentId: string | null } | null = await db.orgUnit.findUnique({ where: { id: unitId }, select: { headEmployeeId: true, parentId: true } });
    if (unit?.headEmployeeId && unit.headEmployeeId !== employee.id) {
      const head = await db.employee.findUnique({ where: { id: unit.headEmployeeId }, select: { userId: true, status: true } });
      if (head?.userId && head.status !== 'DA_NGHI') return { kind: 'TRUONG_DON_VI', userId: head.userId };
    }
    unitId = unit?.parentId ?? null;
  }
  return { kind: 'M14' };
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
 * chỉ định thay; duyệt — trưởng đơn vị theo quy tắc (nhánh M14 do trung tâm "Chờ tôi duyệt" nhắc, không nhắc trùng ở đây).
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
  const out: KpiReviewReminder[] = [];
  for (const card of cards) {
    const done = new Set(reviews.filter((r) => r.scorecardId === card.id && r.round === card.reviewRound).map((r) => r.step as ReviewStep));
    const step = pendingStep(config, done);
    if (!step) continue;
    const toIso = card.toDate.toISOString().slice(0, 10);
    const deadline = stepDeadlines(config, toIso)[step];
    if (at.getTime() <= deadline.getTime()) continue;
    let responsible: string[] = [];
    if (step === 'TU_DANH_GIA') {
      const employee = await prisma.employee.findUnique({ where: { id: card.employeeId! }, select: { userId: true } });
      responsible = employee?.userId ? [employee.userId] : [];
    } else if (step === 'QUAN_LY_DANH_GIA') {
      const manager = await directManagerUserIdOf(prisma, card.employeeId);
      responsible = [manager, card.managerDelegateId].filter((v): v is string => !!v);
    } else {
      const route = await personalApprovalRouteOf(prisma, card.employeeId);
      responsible = route.kind === 'TRUONG_DON_VI' ? [route.userId] : [];
    }
    if (!responsible.includes(me.userId)) continue;
    const employee = await prisma.employee.findUnique({ where: { id: card.employeeId! }, select: { fullName: true, userId: true } });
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
