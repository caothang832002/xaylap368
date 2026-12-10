// M26-1 (docs/58 mục C.1; docs/53 mục 3.2): các nguồn việc của phân hệ đã có.
// Nhật ký chờ xác nhận, biên bản chờ ký, đề trình và hỏi đáp chờ trả lời, tồn tại chờ đóng,
// kỳ thanh toán, đơn mua, đề xuất vật tư, hóa đơn nhà cung cấp, phụ lục chờ duyệt, thẻ chấm công chờ duyệt,
// và các loại chứng từ M14 còn lại. Mỗi mục là việc người này có quyền xử lý theo đúng quy tắc phân hệ gốc.
// Chưa khai: đơn nghỉ và bảng lương M19 (phân hệ chưa có). Việc M20 đăng ký ở src/work/work-source.ts.
import { inProjectSet, visibleProjects, can, type UserContext } from '../access/user-context.js';
import { missingRoles, requiredRolesFrom, SIGN_ROLE_OF_SYSTEM_ROLE, type SignRole } from '../acceptance/acceptance-signing.js';
import { pendingFor } from '../approvals/approval-service.js';
import { DOC_TYPE_DEFS, isDocType } from '../approvals/approval-doc-types.js';
import { CONFIRM_ROLE_OF_SYSTEM_ROLE, DEFAULT_CONFIRM_ROLES, type ConfirmRole } from '../diary/diary-progress.js';
import { FIELDWORK_SETTING_KEY, fieldworkConfigFrom, selfCloseBlocked, type IssueKind } from '../fieldwork/fieldwork-calc.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { approvalTier, purchasingConfigFrom, PURCHASING_SETTING_KEY, type PurchasingConfig } from '../purchasing/purchasing-calc.js';
import { isoDate, type TaskDraft } from './task-item.js';
import { registerTaskSource, type PendingApproval, type SourceContext } from './task-sources.js';

const TAKE = 200;
const M14_OWN_SOURCES = new Set(['DE_XUAT_VAT_TU', 'DON_MUA', 'HOA_DON_NCC_TRA', 'KY_THANH_TOAN']);

/** Nguồn phân hệ đã có: việc chờ người này xử lý, nhóm tôi duyệt. Việc M20 tự đăng ký nhóm còn lại. */
function task(fields: Omit<TaskDraft, 'group' | 'urgent'> & { urgent?: boolean }): TaskDraft {
  return { group: 'TOI_DUYET', urgent: false, ...fields };
}

function mappedRole<T extends string>(me: UserContext, projectId: string, table: Readonly<Record<string, T>>): T | undefined {
  for (const assignment of me.roles) {
    if (assignment.projectId !== null && assignment.projectId !== projectId) continue;
    const mapped = table[assignment.role];
    if (mapped) return mapped;
  }
  return undefined;
}

function actedBy(userId: string, ...ids: (string | null | undefined)[]): boolean {
  return ids.some((id) => id != null && id === userId);
}

function approvalHref(docType: string, docId: string, projectId: string | null): string {
  switch (docType) {
    case 'DE_XUAT_VAT_TU':
      return projectId ? `du-an/${projectId}/kho/de-xuat/${docId}` : 'cho-toi-duyet';
    case 'DON_MUA':
      return projectId ? `du-an/${projectId}/kho/don-mua/${docId}` : 'cho-toi-duyet';
    case 'HOA_DON_NCC_TRA':
      return projectId ? `du-an/${projectId}/kho/hoa-don/${docId}` : 'cho-toi-duyet';
    case 'KY_THANH_TOAN':
      return `thanh-toan/${docId}`;
    case 'THAY_DOI_HOP_DONG':
      return `thay-doi/${docId}`;
    case 'DU_TOAN_NOI_BO':
      return projectId ? `du-an/${projectId}/chi-phi/du-toan` : 'cho-toi-duyet';
    case 'BASELINE_TIEN_DO':
      return projectId ? `du-an/${projectId}/tien-do` : 'cho-toi-duyet';
    case 'KE_HOACH_SAN_LUONG': // M21-2: màn hình Sản lượng là việc M21-9; tạm về danh sách chờ duyệt.
      return 'cho-toi-duyet';
    case 'KE_HOACH_CHAT_LUONG': // M31-1b: màn hình Chất lượng là việc M31-5; tạm về danh sách chờ duyệt.
      return 'cho-toi-duyet';
    case 'DE_NGHI_HOAN_UNG': // M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội — thẻ Hoàn ứng đội ở vật tư, kho của dự án.
      return projectId ? `du-an/${projectId}/kho/hoan-ung/${docId}` : 'cho-toi-duyet';
    case 'DANH_GIA_THAU_PHU': // M31-8: màn hình đánh giá thầu phụ là việc M31-9; tạm về danh sách chờ duyệt.
      return 'cho-toi-duyet';
    case 'BIEU_MAU_NOI_BO': // SX-7b: màn hình sổ theo dõi nội bộ là việc SX-7d; tạm về danh sách chờ duyệt.
      return 'cho-toi-duyet';
    default:
      return 'cho-toi-duyet';
  }
}

function draftsFromApprovals(rows: readonly PendingApproval[], include: (docType: string) => boolean): TaskDraft[] {
  return rows.filter((row) => include(row.docType)).map((row) => task({
    kind: row.docType,
    title: row.title?.trim() || (isDocType(row.docType) ? DOC_TYPE_DEFS[row.docType].ten : row.docType),
    projectId: row.projectId,
    due: null,
    href: approvalHref(row.docType, row.docId, row.projectId),
    entityId: row.docId,
  }));
}

/** Chứng từ CHO_DUYET chưa có phiên M14 đang duyệt. Có phiên thì chỉ người pendingFor thấy, không đếm hai lần. */
async function idsWithoutActiveApproval(prisma: PrismaService, docType: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const active = await prisma.approvalRequest.findMany({
    where: { docType, status: 'DANG_DUYET', docId: { in: ids } },
    select: { docId: true },
  });
  const blocked = new Set(active.map((row) => row.docId));
  return new Set(ids.filter((id) => !blocked.has(id)));
}

export function createSourceContext(prisma: PrismaService, me: UserContext, today: Date): SourceContext {
  const scoped = prisma.forUser(me);
  let approvals: Promise<PendingApproval[]> | undefined;
  return {
    prisma,
    scoped,
    me,
    today,
    approvals: () => (approvals ??= pendingFor(prisma, me).then((rows) => rows
      .filter((row) => inProjectSet(visibleProjects(me), row.request.projectId))
      .map((row) => ({ docType: row.request.docType, docId: row.request.docId, projectId: row.request.projectId, title: row.request.title })))),
  };
}

async function diaries(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.siteDiary.findMany({
    where: { status: 'CHO_XAC_NHAN' },
    select: { id: true, projectId: true, date: true, authorId: true, round: true, confirmations: { select: { round: true, role: true } } },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const projectIds = [...new Set(rows.map((row) => row.projectId))];
  const templates = projectIds.length
    ? await ctx.scoped.siteDiaryTemplate.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, requiredConfirmRoles: true } })
    : [];
  const requiredOf = new Map(templates.map((template) => [template.projectId, template.requiredConfirmRoles]));
  const out: TaskDraft[] = [];
  for (const row of rows) {
    if (row.authorId === ctx.me.userId || !can(ctx.me, 'NHAT_KY_XAC_NHAN', row.projectId)) continue;
    const role = mappedRole(ctx.me, row.projectId, CONFIRM_ROLE_OF_SYSTEM_ROLE);
    if (!role) continue;
    const required = requiredOf.get(row.projectId);
    const needed: readonly ConfirmRole[] = required && required.length ? required : DEFAULT_CONFIRM_ROLES;
    if (!needed.some((item) => item === role)) continue;
    if (row.confirmations.some((item) => item.round === row.round && item.role === role)) continue;
    out.push(task({
      kind: 'NHAT_KY',
      title: `Nhật ký ${isoDate(row.date)} chờ xác nhận`,
      projectId: row.projectId,
      due: null,
      href: `nhat-ky/${row.id}`,
      entityId: row.id,
    }));
  }
  return out;
}

async function acceptances(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.acceptanceRecord.findMany({
    where: { status: 'CHO_KY' },
    select: {
      id: true, projectId: true, number: true, type: true, authorId: true, round: true,
      signatures: { select: { round: true, role: true, decision: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const projectIds = [...new Set(rows.map((row) => row.projectId))];
  const settings = projectIds.length
    ? await ctx.scoped.acceptanceSetting.findMany({ where: { projectId: { in: projectIds } }, select: { projectId: true, requiredSignRoles: true } })
    : [];
  const savedOf = new Map(settings.map((setting) => [setting.projectId, setting.requiredSignRoles]));
  const out: TaskDraft[] = [];
  for (const row of rows) {
    if (row.authorId === ctx.me.userId || !can(ctx.me, 'NGHIEM_THU_KY', row.projectId)) continue;
    const role = mappedRole<SignRole>(ctx.me, row.projectId, SIGN_ROLE_OF_SYSTEM_ROLE);
    if (!role) continue;
    const required = requiredRolesFrom(savedOf.get(row.projectId))[row.type];
    const signed = row.signatures
      .filter((item) => item.round === row.round)
      .map((item) => ({ role: item.role as SignRole, decision: item.decision as 'KY' | 'TRA_LAI' }));
    if (!missingRoles(required, signed).includes(role)) continue;
    out.push(task({
      kind: 'BIEN_BAN',
      title: `Biên bản nghiệm thu ${row.number} chờ ký`,
      projectId: row.projectId,
      due: null,
      href: `nghiem-thu/${row.id}`,
      entityId: row.id,
    }));
  }
  return out;
}

async function submittals(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.submittal.findMany({
    where: { status: 'CHO_TRA_LOI' },
    select: { id: true, projectId: true, title: true, rounds: { select: { dueDate: true }, orderBy: { round: 'desc' }, take: 1 } },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.filter((row) => can(ctx.me, 'DE_TRINH_TRA_LOI', row.projectId)).map((row) => task({
    kind: 'DE_TRINH',
    title: row.title,
    projectId: row.projectId,
    due: row.rounds[0]?.dueDate ?? null,
    href: `du-an/${row.projectId}/hien-truong/de-trinh/${row.id}`,
    entityId: row.id,
  }));
}

async function rfis(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.rfi.findMany({
    where: { status: 'CHO_TRA_LOI' },
    select: { id: true, projectId: true, subject: true, dueDate: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.filter((row) => can(ctx.me, 'DE_TRINH_TRA_LOI', row.projectId)).map((row) => task({
    kind: 'HOI_DAP',
    title: row.subject,
    projectId: row.projectId,
    due: row.dueDate,
    href: `du-an/${row.projectId}/hien-truong/hoi-dap/${row.id}`,
    entityId: row.id,
  }));
}

async function issues(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.siteIssue.findMany({
    // M31-4: NCR đóng qua "Ghi kiểm tra lại" (đường đóng tồn tại trả 409) — có nguồn riêng ở src/quality/quality-sources.ts.
    where: { status: 'DA_SUA', nonConformance: { is: null } },
    select: { id: true, projectId: true, title: true, kind: true, severity: true, dueDate: true, createdById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const setting = await ctx.prisma.appSetting.findUnique({ where: { key: FIELDWORK_SETTING_KEY } });
  const config = fieldworkConfigFrom(setting?.value);
  const out: TaskDraft[] = [];
  for (const row of rows) {
    if (!can(ctx.me, 'TON_TAI_DONG', row.projectId)) continue;
    if (selfCloseBlocked(row.kind as IssueKind, row.createdById, ctx.me.userId, config)) continue;
    out.push(task({
      kind: 'TON_TAI',
      title: row.title,
      projectId: row.projectId,
      due: row.dueDate,
      urgent: row.severity === 'NGHIEM_TRONG',
      href: `du-an/${row.projectId}/hien-truong/ton-tai/${row.id}`,
      entityId: row.id,
    }));
  }
  return out;
}

async function paymentPeriods(ctx: SourceContext): Promise<TaskDraft[]> {
  const pending = draftsFromApprovals(await ctx.approvals(), (docType) => docType === 'KY_THANH_TOAN');
  const pendingIds = new Set(pending.map((item) => item.entityId));
  const rows = await ctx.scoped.paymentPeriod.findMany({
    where: { status: 'CHO_DUYET' },
    select: { id: true, projectId: true, periodNo: true, toDate: true, createdById: true, submittedById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const open = await idsWithoutActiveApproval(ctx.prisma, 'KY_THANH_TOAN', rows.map((row) => row.id).filter((id) => !pendingIds.has(id)));
  const legacy = rows.filter((row) => open.has(row.id) && !actedBy(ctx.me.userId, row.createdById, row.submittedById) && can(ctx.me, 'THANH_TOAN_DUYET', row.projectId));
  return [
    ...pending,
    ...legacy.map((row) => task({
      kind: 'KY_THANH_TOAN',
      title: `Kỳ thanh toán số ${row.periodNo}`,
      projectId: row.projectId,
      due: row.toDate,
      href: `thanh-toan/${row.id}`,
      entityId: row.id,
    })),
  ];
}

async function requisitions(ctx: SourceContext): Promise<TaskDraft[]> {
  const pending = draftsFromApprovals(await ctx.approvals(), (docType) => docType === 'DE_XUAT_VAT_TU');
  const pendingIds = new Set(pending.map((item) => item.entityId));
  const rows = await ctx.scoped.materialRequisition.findMany({
    where: { status: 'CHO_DUYET' },
    select: { id: true, projectId: true, number: true, createdById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const candidates = rows.filter((row) => !pendingIds.has(row.id));
  const open = await idsWithoutActiveApproval(ctx.prisma, 'DE_XUAT_VAT_TU', candidates.map((row) => row.id));
  const visible = candidates.filter((row) => open.has(row.id) && !actedBy(ctx.me.userId, row.createdById) && can(ctx.me, 'VAT_TU_DE_XUAT_DUYET', row.projectId));
  const lines = visible.length
    ? await ctx.scoped.materialRequisitionLine.findMany({
      where: { requisitionId: { in: visible.map((row) => row.id) }, neededDate: { not: null } },
      select: { requisitionId: true, neededDate: true },
    })
    : [];
  const earliest = new Map<string, Date>();
  for (const line of lines) {
    if (!line.neededDate) continue;
    const current = earliest.get(line.requisitionId);
    if (!current || line.neededDate < current) earliest.set(line.requisitionId, line.neededDate);
  }
  return [
    ...pending,
    ...visible.map((row) => task({
      kind: 'DE_XUAT_VAT_TU',
      title: `Đề xuất vật tư ${row.number}`,
      projectId: row.projectId,
      due: earliest.get(row.id) ?? null,
      href: `du-an/${row.projectId}/kho/de-xuat/${row.id}`,
      entityId: row.id,
    })),
  ];
}

async function purchaseOrders(ctx: SourceContext): Promise<TaskDraft[]> {
  const pending = draftsFromApprovals(await ctx.approvals(), (docType) => docType === 'DON_MUA');
  const pendingIds = new Set(pending.map((item) => item.entityId));
  const rows = await ctx.scoped.purchaseOrder.findMany({
    where: { status: 'CHO_DUYET' },
    select: { id: true, projectId: true, number: true, total: true, expectedDate: true, createdById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const candidates = rows.filter((row) => !pendingIds.has(row.id));
  const open = await idsWithoutActiveApproval(ctx.prisma, 'DON_MUA', candidates.map((row) => row.id));
  const setting = await ctx.prisma.appSetting.findUnique({ where: { key: PURCHASING_SETTING_KEY } });
  const config: PurchasingConfig = purchasingConfigFrom(setting?.value);
  const legacy = candidates.filter((row) => open.has(row.id) && !actedBy(ctx.me.userId, row.createdById) && holdsPurchaseTier(ctx.me, row.projectId, row.total, config));
  return [
    ...pending,
    ...legacy.map((row) => task({
      kind: 'DON_MUA',
      title: `Đơn mua ${row.number}`,
      projectId: row.projectId,
      due: row.expectedDate,
      href: `du-an/${row.projectId}/kho/don-mua/${row.id}`,
      entityId: row.id,
    })),
  ];
}

function holdsPurchaseTier(me: UserContext, projectId: string, total: bigint, config: PurchasingConfig): boolean {
  const tier = approvalTier(total, config);
  return me.roles.some((role) => (role.projectId === null || role.projectId === projectId) && tier.vaiTro.includes(role.role));
}

async function supplierInvoices(ctx: SourceContext): Promise<TaskDraft[]> {
  const pending = draftsFromApprovals(await ctx.approvals(), (docType) => docType === 'HOA_DON_NCC_TRA');
  const pendingIds = new Set(pending.map((item) => item.entityId));
  const rows = await ctx.scoped.supplierInvoice.findMany({
    where: { status: 'CHO_DUYET' },
    select: { id: true, projectId: true, number: true, dueDate: true, createdById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  const candidates = rows.filter((row) => !pendingIds.has(row.id));
  const open = await idsWithoutActiveApproval(ctx.prisma, 'HOA_DON_NCC_TRA', candidates.map((row) => row.id));
  const legacy = candidates.filter((row) => open.has(row.id) && !actedBy(ctx.me.userId, row.createdById) && can(ctx.me, 'HOA_DON_NCC_DUYET_TRA', row.projectId));
  return [
    ...pending,
    ...legacy.map((row) => task({
      kind: 'HOA_DON_NCC_TRA',
      title: `Hóa đơn nhà cung cấp ${row.number}`,
      projectId: row.projectId,
      due: row.dueDate,
      href: `du-an/${row.projectId}/kho/hoa-don/${row.id}`,
      entityId: row.id,
    })),
  ];
}

async function amendments(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.contractVersion.findMany({
    where: { kind: 'PHU_LUC', status: 'CHO_KY' },
    select: { id: true, projectId: true, contractId: true, number: true, seq: true, createdById: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.filter((row) => !actedBy(ctx.me.userId, row.createdById) && can(ctx.me, 'PHU_LUC_DUYET', row.projectId)).map((row) => task({
    kind: 'PHU_LUC',
    title: row.number ? `Phụ lục ${row.number} chờ duyệt` : `Phụ lục lần ${row.seq} chờ duyệt`,
    projectId: row.projectId,
    due: null,
    href: `hop-dong/${row.contractId}`,
    entityId: row.id,
  }));
}

async function timesheets(ctx: SourceContext): Promise<TaskDraft[]> {
  const rows = await ctx.scoped.timesheet.findMany({
    where: { status: 'CHO_DUYET' },
    select: { id: true, projectId: true, date: true, authorId: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });
  return rows.filter((row) => row.authorId !== ctx.me.userId && can(ctx.me, 'CHAM_CONG_DUYET', row.projectId)).map((row) => task({
    kind: 'CHAM_CONG',
    title: `Thẻ chấm công ${isoDate(row.date)} chờ duyệt`,
    projectId: row.projectId,
    due: null,
    href: `cham-cong/${row.id}`,
    entityId: row.id,
  }));
}

async function otherApprovals(ctx: SourceContext): Promise<TaskDraft[]> {
  return draftsFromApprovals(await ctx.approvals(), (docType) => !M14_OWN_SOURCES.has(docType));
}

registerTaskSource({ code: 'nhat-ky', label: 'Nhật ký chờ xác nhận', pendingFor: diaries });
registerTaskSource({ code: 'bien-ban', label: 'Biên bản chờ ký', pendingFor: acceptances });
registerTaskSource({ code: 'de-trinh', label: 'Đề trình chờ trả lời', pendingFor: submittals });
registerTaskSource({ code: 'hoi-dap', label: 'Hỏi đáp chờ trả lời', pendingFor: rfis });
registerTaskSource({ code: 'ton-tai', label: 'Tồn tại chờ đóng', pendingFor: issues });
registerTaskSource({ code: 'ky-thanh-toan', label: 'Kỳ thanh toán chờ duyệt', pendingFor: paymentPeriods });
registerTaskSource({ code: 'de-xuat-vat-tu', label: 'Đề xuất vật tư chờ duyệt', pendingFor: requisitions });
registerTaskSource({ code: 'don-mua', label: 'Đơn mua chờ duyệt', pendingFor: purchaseOrders });
registerTaskSource({ code: 'hoa-don-ncc', label: 'Hóa đơn nhà cung cấp chờ duyệt', pendingFor: supplierInvoices });
registerTaskSource({ code: 'phu-luc', label: 'Phụ lục chờ duyệt', pendingFor: amendments });
registerTaskSource({ code: 'cham-cong', label: 'Thẻ chấm công chờ duyệt', pendingFor: timesheets });
registerTaskSource({ code: 'duyet-khac', label: 'Chờ tôi duyệt', pendingFor: otherApprovals });
