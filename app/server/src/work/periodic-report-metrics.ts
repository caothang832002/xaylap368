// M20-4 (docs/53 mục 3.4, 4.7, 4.8): hàm đọc số liệu tự động cho báo cáo định kỳ từ phân hệ gốc (không công thức mới)
// và lớp che theo quyền của NGƯỜI XEM (tiền thành null nếu người xem không có quyền xem tiền; việc riêng tư ẩn chi tiết).
// M25-4 (docs/58 mục B.5): bổ sung loại phần `BAO_CAO_DUNG_SAN` trỏ tới báo cáo trong danh mục M25 với tham số kỳ.
import { isPermission, type Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { activeScheduleProgress } from '../cost/progress-cost.js';
import { ratioBp } from '../kpi/kpi-calc.js';
import { AUTO_KPI_BY_CODE, type KpiContext, type KpiMoneyPermission, type KpiRecord } from '../kpi/kpi-library.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { findReport } from '../reports/catalog/index.js';
import { redactWeeklyProjectBlocks, type WeeklyProjectBlocks } from '../reports/catalog/weekly-project-calc.js';
import { WEEKLY_PROJECT_REPORT_CODE } from '../reports/catalog/weekly-project.report.js';
import { REPORT_SETTING_KEY, reportConfigOf } from '../reports/report-config.js';
import { linkPath } from './work-links.js';
import {
  averageQuality,
  endOfVnDay,
  lateWorkingDays,
  qualityPointForKpi,
  startOfVnDay,
  vnDate,
} from './work-calendar.js';
import { giaoViecConfig } from './work-config.js';
import {
  PROJECT_METRIC_CODES,
  SUBMITTED_REPORT_STATUSES,
  type PeriodicReportSubjectName,
  type ProjectMetricCode,
  type ReportSectionKindName,
} from './periodic-report-schedule.js';

export interface SectionSpec {
  id: string;
  kind: ReportSectionKindName;
  title: string;
  config: Prisma.JsonValue | null;
}

export interface ComputeAutoParams {
  subjectType: PeriodicReportSubjectName;
  subjectId: string;
  projectId: string | null;
  orgUnitId: string | null;
  from: Date;
  to: Date;
  periodKey?: string;
  selectedPhotoIds?: readonly string[];
  sections: readonly SectionSpec[];
  calculatedAt: Date;
}

export interface AutoTaskItem {
  id: string;
  so: string;
  tieuDe: string;
  trangThai: string;
  nguoiThucHienId: string;
  nguoiThucHien: string;
  hanHieuLuc: string;
  lucHoanThanh: string | null;
  nguon: string;
  phanTram: number;
  duongDan: string;
  _riengTu?: boolean;
  _lienQuanIds?: string[];
}

export interface WorkSectionData {
  loai: 'VIEC_TRONG_KY';
  tongHop: {
    hoanThanh: number;
    dangLam: number;
    quaHan: number;
    riengTu: number;
    tuKeHoachKyTruoc: number;
  };
  hoanThanh: AutoTaskItem[];
  dangLam: AutoTaskItem[];
  quaHan: AutoTaskItem[];
  tuKeHoachKyTruoc: AutoTaskItem[];
}

export interface KpiSectionItem {
  ma: string;
  ten: string;
  donVi: string | null;
  giaTri: string | null;
  daChe: boolean;
  quyenXemTien: KpiMoneyPermission | null;
  quyenGiaTriBanGhi?: 'KHO_XEM_GIA' | null;
  ghiChu: string | null;
  ghiChuChe?: string | null;
  soBanGhi: number;
}

export interface KpiSectionData {
  loai: 'CHI_TIEU';
  chiTieu: KpiSectionItem[];
}

export interface ProjectMetricItem {
  ma: ProjectMetricCode;
  ten: string;
  daChe: boolean;
  quyenXemTien: 'DONG_TIEN_XEM' | null;
  soLuong?: number;
  giaTri?: string | null;
  soQuaHan?: number;
  coTienDo?: boolean;
  tyLeThucTePhanVan?: number | null;
  tyLeKeHoachPhanVan?: number | null;
  chenhLechPhanVan?: number | null;
  soViecCham?: number | null;
  khoiLuong?: { moTa: string; donVi: string | null; tongKhoiLuong: string }[];
  chiTiet?: { id: string; nhan: string; ngay: string | null; giaTri: string | null; trangThai?: string; duongDan: string | null }[];
  ghiChu?: string | null;
}

export interface ProjectDataSectionData {
  loai: 'SO_LIEU_DU_AN';
  ghiChu: string | null;
  muc: ProjectMetricItem[];
}

export interface BuiltinReportSectionColumn {
  ma: string;
  ten: string;
  kieu: string;
  donVi?: string;
  quyenXem?: Permission;
  coTong?: boolean;
  coNguon?: boolean;
}

export interface BuiltinReportSectionRow {
  key: string;
  nhom: string | null;
  o: Record<string, string | number | null>;
  nguon: Record<string, { dongKey: string; cot: string; duongDanApi: string }>;
}

/** M25-4 (docs/58 mục B.5): dữ liệu phần `BAO_CAO_DUNG_SAN` trỏ tới báo cáo trong danh mục M25. */
export interface BuiltinReportSectionData {
  loai: 'BAO_CAO_DUNG_SAN';
  maBaoCao: string;
  tenBaoCao: string;
  nhom: string | null;
  nhanThamSo: string;
  cachTinh: string;
  cot: BuiltinReportSectionColumn[];
  dong: BuiltinReportSectionRow[];
  tong: Record<string, string | number | null>;
  daCheCot: boolean;
  ghiChu: string[];
  khoi?: Record<string, unknown> | null;
  loi?: string | null;
}

export type AutoSectionData =
  | WorkSectionData
  | KpiSectionData
  | ProjectDataSectionData
  | BuiltinReportSectionData;

export interface AutoSectionsSnapshot {
  tinhLuc: string;
  phan: Record<string, AutoSectionData>;
}

const OPEN_TASK_STATUSES = new Set(['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'CHO_DUYET_KET_QUA', 'TAM_DUNG']);

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Ngữ cảnh đọc toàn quyền khi chụp số liệu để bản chụp không phụ thuộc quyền xem tiền của người bấm nộp. */
export function reportSnapshotContext(actor: UserContext): UserContext {
  return {
    userId: actor.userId,
    username: actor.username,
    fullName: actor.fullName,
    external: false,
    roles: [{ role: 'QUAN_TRI', projectId: null }],
    grants: [],
  };
}

/** Danh sách mã đơn vị gồm đơn vị gốc và mọi đơn vị con (chặn vòng). */
export async function descendantOrgUnitIds(prisma: PrismaService, rootIds: readonly string[]): Promise<string[]> {
  if (rootIds.length === 0) return [];
  const units = await prisma.orgUnit.findMany({ select: { id: true, parentId: true } });
  const children = new Map<string, string[]>();
  for (const unit of units) {
    if (!unit.parentId) continue;
    const list = children.get(unit.parentId) ?? [];
    list.push(unit.id);
    children.set(unit.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...rootIds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (!id || out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) ?? []) stack.push(child);
  }
  return [...out];
}

function asRecord(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function taskScopeWhere(
  prisma: PrismaService,
  subjectType: PeriodicReportSubjectName,
  subjectId: string,
): Promise<Prisma.WorkTaskWhereInput> {
  if (subjectType === 'CA_NHAN') {
    return { assigneeId: subjectId };
  }
  if (subjectType === 'DU_AN') {
    return { projectId: subjectId };
  }
  const unitIds = await descendantOrgUnitIds(prisma, [subjectId]);
  const employees = await prisma.employee.findMany({
    where: { orgUnitId: { in: unitIds }, userId: { not: null } },
    select: { userId: true },
  });
  const userIds = employees.map((e) => e.userId).filter((id): id is string => Boolean(id));
  if (userIds.length === 0) return { orgUnitId: { in: unitIds } };
  return { OR: [{ orgUnitId: { in: unitIds } }, { assigneeId: { in: userIds } }] };
}

async function computeWorkSection(
  prisma: PrismaService,
  params: Pick<ComputeAutoParams, 'subjectType' | 'subjectId' | 'from' | 'to' | 'calculatedAt'>,
): Promise<WorkSectionData> {
  const fromIso = iso(params.from);
  const toIso = iso(params.to);
  const periodEndMs = endOfVnDay(toIso).getTime();
  const refMs = params.calculatedAt.getTime() >= periodEndMs ? periodEndMs : params.calculatedAt.getTime();
  const where = await taskScopeWhere(prisma, params.subjectType, params.subjectId);
  const rows = await prisma.workTask.findMany({
    where: { ...where, status: { not: 'HUY' } },
    include: { members: { select: { userId: true } } },
    orderBy: [{ effectiveDueAt: 'asc' }, { seq: 'asc' }],
    take: 1000,
  });
  const userIds = [...new Set(rows.map((r) => r.assigneeId))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.fullName]));

  const hoanThanh: AutoTaskItem[] = [];
  const dangLam: AutoTaskItem[] = [];
  const quaHan: AutoTaskItem[] = [];
  const tuKeHoachKyTruoc: AutoTaskItem[] = [];
  let riengTu = 0;

  const hidePrivateInList = params.subjectType !== 'CA_NHAN';

  for (const task of rows) {
    if (task.private) riengTu += 1;
    const completedDay = task.completedAt ? vnDate(task.completedAt) : null;
    const isCompletedInPeriod = task.status === 'HOAN_THANH' && completedDay !== null && completedDay >= fromIso && completedDay <= toIso;
    const isOpen = OPEN_TASK_STATUSES.has(task.status);
    const isOverdue = isOpen && (
      task.effectiveDueAt.getTime() < refMs ||
      (params.calculatedAt.getTime() > task.effectiveDueAt.getTime() && task.effectiveDueAt.getTime() <= periodEndMs)
    );
    const isActiveInPeriod = isOpen && !isOverdue && task.createdAt.getTime() <= periodEndMs;
    const dueDay = vnDate(task.effectiveDueAt);
    const isFromReportPlan = task.source === 'BAO_CAO' && (
      isCompletedInPeriod ||
      isOpen ||
      (dueDay >= fromIso && dueDay <= toIso)
    );

    if (!isCompletedInPeriod && !isOverdue && !isActiveInPeriod && !isFromReportPlan) continue;

    if (task.private && hidePrivateInList) continue;

    const related = task.private
      ? [...new Set([task.assignerId, task.assigneeId, ...(task.reviewerId ? [task.reviewerId] : []), ...task.members.map((m) => m.userId)])]
      : undefined;

    const item: AutoTaskItem = {
      id: task.id,
      so: task.number,
      tieuDe: task.title,
      trangThai: task.status,
      nguoiThucHienId: task.assigneeId,
      nguoiThucHien: nameOf.get(task.assigneeId) ?? '',
      hanHieuLuc: task.effectiveDueAt.toISOString(),
      lucHoanThanh: task.completedAt ? task.completedAt.toISOString() : null,
      nguon: task.source,
      phanTram: task.progressPercent,
      duongDan: `cong-viec/${task.id}`,
      ...(task.private ? { _riengTu: true, _lienQuanIds: related } : {}),
    };

    if (isCompletedInPeriod) hoanThanh.push(item);
    else if (isOverdue) quaHan.push(item);
    else if (isActiveInPeriod) dangLam.push(item);

    if (isFromReportPlan) tuKeHoachKyTruoc.push(item);
  }

  return {
    loai: 'VIEC_TRONG_KY',
    tongHop: {
      hoanThanh: hoanThanh.length,
      dangLam: dangLam.length,
      quaHan: quaHan.length,
      riengTu,
      tuKeHoachKyTruoc: tuKeHoachKyTruoc.length,
    },
    hoanThanh,
    dangLam,
    quaHan,
    tuKeHoachKyTruoc,
  };
}

async function computeWorkKpi(
  prisma: PrismaService,
  code: string,
  params: Pick<ComputeAutoParams, 'subjectType' | 'subjectId' | 'from' | 'to'>,
): Promise<KpiSectionItem | null> {
  const fromIso = iso(params.from);
  const toIso = iso(params.to);
  const periodStart = startOfVnDay(fromIso);
  const periodEnd = endOfVnDay(toIso);

  if (code === 'BAO_CAO_DUNG_HAN') {
    const reports = await prisma.periodicReport.findMany({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        dueAt: { gte: periodStart, lte: periodEnd },
      },
      select: { status: true, late: true },
    });
    const hit = reports.filter(
      (r) => (SUBMITTED_REPORT_STATUSES as readonly string[]).includes(r.status) && !r.late,
    ).length;
    const val = ratioBp(hit, reports.length);
    return {
      ma: code,
      ten: 'Báo cáo định kỳ đúng hạn',
      donVi: 'PHAN_VAN',
      giaTri: val === null ? null : val.toString(),
      daChe: false,
      quyenXemTien: null,
      ghiChu: reports.length ? `${hit}/${reports.length} kỳ nộp đúng hạn.` : 'Chưa có kỳ báo cáo đến hạn trong kỳ.',
      soBanGhi: reports.length,
    };
  }

  if (
    code !== 'VIEC_HOAN_THANH_KY' &&
    code !== 'VIEC_DUNG_HAN' &&
    code !== 'VIEC_QUA_HAN_TON' &&
    code !== 'DIEM_CHAT_LUONG_VIEC'
  ) {
    return null;
  }

  const where = await taskScopeWhere(prisma, params.subjectType, params.subjectId);
  const calendar = await giaoViecConfig(prisma);
  const tasks = await prisma.workTask.findMany({
    where: { ...where, status: { not: 'HUY' } },
    include: { review: { select: { quality: true, lateDays: true } } },
    take: 2000,
  });

  if (code === 'VIEC_QUA_HAN_TON') {
    const overdue = tasks.filter((t) => OPEN_TASK_STATUSES.has(t.status) && t.effectiveDueAt.getTime() < periodEnd.getTime());
    return {
      ma: code,
      ten: 'Việc quá hạn tồn cuối kỳ',
      donVi: 'SO_LUONG',
      giaTri: String(overdue.length),
      daChe: false,
      quyenXemTien: null,
      ghiChu: null,
      soBanGhi: overdue.length,
    };
  }

  const completed = tasks.filter(
    (t) => t.status === 'HOAN_THANH' && t.completedAt !== null && vnDate(t.completedAt) >= fromIso && vnDate(t.completedAt) <= toIso,
  );

  if (code === 'VIEC_HOAN_THANH_KY') {
    return {
      ma: code,
      ten: 'Việc hoàn thành trong kỳ',
      donVi: 'SO_LUONG',
      giaTri: String(completed.length),
      daChe: false,
      quyenXemTien: null,
      ghiChu: null,
      soBanGhi: completed.length,
    };
  }

  if (code === 'VIEC_DUNG_HAN') {
    let hit = 0;
    for (const t of completed) {
      const late = t.review
        ? t.review.lateDays
        : lateWorkingDays(t.approvedReportAt ?? t.completedAt!, t.effectiveDueAt, calendar);
      if (late <= 0) hit += 1;
    }
    const val = ratioBp(hit, completed.length);
    return {
      ma: code,
      ten: 'Tỷ lệ việc hoàn thành đúng hạn',
      donVi: 'PHAN_VAN',
      giaTri: val === null ? null : val.toString(),
      daChe: false,
      quyenXemTien: null,
      ghiChu: completed.length ? `${hit}/${completed.length} việc đúng hạn.` : 'Không có việc hoàn thành trong kỳ.',
      soBanGhi: completed.length,
    };
  }

  // DIEM_CHAT_LUONG_VIEC
  const points = completed.map((t) => qualityPointForKpi({ autoCompleted: t.autoCompleted, quality: t.review?.quality }));
  const avg = averageQuality(points);
  const ratedCount = points.filter((p) => p !== null).length;
  return {
    ma: code,
    ten: 'Điểm chất lượng việc trung bình',
    donVi: 'DIEM',
    giaTri: avg === null ? null : avg.toFixed(2),
    daChe: false,
    quyenXemTien: null,
    ghiChu: ratedCount ? `Tính trên ${ratedCount} việc có đánh giá (bỏ qua việc tự hoàn thành).` : 'Chưa có việc được đánh giá trong kỳ.',
    soBanGhi: ratedCount,
  };
}

async function computeKpiSection(
  prisma: PrismaService,
  fullCtx: UserContext,
  params: ComputeAutoParams,
  section: SectionSpec,
): Promise<KpiSectionData> {
  const cfg = asRecord(section.config);
  const codes = Array.isArray(cfg.maChiTieu)
    ? cfg.maChiTieu.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  const items: KpiSectionItem[] = [];
  const scopedFull = prisma.forUser(fullCtx);

  for (const code of codes) {
    const workItem = await computeWorkKpi(prisma, code, params);
    if (workItem) {
      items.push(workItem);
      continue;
    }
    const auto = AUTO_KPI_BY_CODE.get(code);
    if (auto) {
      if (params.subjectType !== 'DU_AN' || !params.projectId || !auto.compute) {
        items.push({
          ma: auto.code,
          ten: auto.name,
          donVi: auto.unit,
          giaTri: null,
          daChe: false,
          quyenXemTien: auto.moneyPermission,
          ghiChu: 'Chỉ tiêu tự động này chỉ áp dụng cho báo cáo đối tượng dự án.',
          soBanGhi: 0,
        });
        continue;
      }
      const kpiCtx: KpiContext = {
        prisma,
        scoped: scopedFull,
        me: fullCtx,
        projectId: params.projectId,
        from: params.from,
        to: params.to,
      };
      const res = await auto.compute(kpiCtx);
      items.push({
        ma: auto.code,
        ten: auto.name,
        donVi: auto.unit,
        giaTri: res.value === null ? null : res.value.toString(),
        daChe: false,
        quyenXemTien: auto.moneyPermission,
        quyenGiaTriBanGhi: auto.recordValuePermission ?? null,
        ghiChu: res.note ?? null,
        ghiChuChe: auto.maskedNote ?? null,
        soBanGhi: res.records.length,
      });
      continue;
    }

    // Chỉ tiêu nhập tay đã khai báo trong KpiDefinition: tra dòng bộ chỉ tiêu mới nhất trùng đối tượng và giao kỳ.
    const def = await prisma.kpiDefinition.findUnique({ where: { code } });
    if (!def) {
      items.push({
        ma: code,
        ten: code,
        donVi: null,
        giaTri: null,
        daChe: false,
        quyenXemTien: null,
        ghiChu: 'Không tìm thấy mã chỉ tiêu trong thư viện.',
        soBanGhi: 0,
      });
      continue;
    }
    let val: string | null = null;
    if (params.subjectType === 'DU_AN' || params.subjectType === 'DON_VI') {
      const line = await prisma.kpiScorecardLine.findFirst({
        where: {
          kpiCode: code,
          scorecard: {
            objectKind: params.subjectType,
            ...(params.subjectType === 'DU_AN' ? { projectId: params.subjectId } : { orgUnitId: params.subjectId }),
            fromDate: { lte: params.to },
            toDate: { gte: params.from },
          },
        },
        orderBy: { scorecard: { createdAt: 'desc' } },
        select: { adjustedValue: true, manualValue: true, computedValue: true },
      });
      const chosen = line?.adjustedValue ?? line?.manualValue ?? line?.computedValue ?? null;
      val = chosen === null ? null : chosen.toString();
    }
    items.push({
      ma: def.code,
      ten: def.name,
      donVi: def.unit,
      giaTri: val,
      daChe: false,
      quyenXemTien: null,
      ghiChu: val === null ? 'Chưa có giá trị trong bộ chỉ tiêu kỳ này.' : null,
      soBanGhi: val === null ? 0 : 1,
    });
  }

  return { loai: 'CHI_TIEU', chiTieu: items };
}

function mapKpiRecords(records: readonly KpiRecord[]) {
  return records.slice(0, 50).map((r) => ({
    id: r.id,
    nhan: r.nhan,
    ngay: r.ngay,
    giaTri: r.giaTri,
    duongDan: r.duongDan,
  }));
}

async function computeProjectDataSection(
  prisma: PrismaService,
  fullCtx: UserContext,
  params: ComputeAutoParams,
  section: SectionSpec,
): Promise<ProjectDataSectionData> {
  if (params.subjectType !== 'DU_AN' || !params.projectId) {
    return { loai: 'SO_LIEU_DU_AN', ghiChu: 'Phần số liệu dự án chỉ áp dụng cho báo cáo đối tượng dự án.', muc: [] };
  }
  const projectId = params.projectId;
  const cfg = asRecord(section.config);
  const requested = Array.isArray(cfg.muc)
    ? cfg.muc.filter((m): m is ProjectMetricCode => typeof m === 'string' && (PROJECT_METRIC_CODES as readonly string[]).includes(m))
    : [];
  const metrics: readonly ProjectMetricCode[] = requested.length > 0 ? requested : PROJECT_METRIC_CODES;

  const scopedFull = prisma.forUser(fullCtx);
  const kpiCtx: KpiContext = {
    prisma,
    scoped: scopedFull,
    me: fullCtx,
    projectId,
    from: params.from,
    to: params.to,
  };
  const out: ProjectMetricItem[] = [];

  for (const code of metrics) {
    if (code === 'NHAT_KY_XAC_NHAN') {
      const diaries = await scopedFull.siteDiary.findMany({
        where: { projectId, status: 'DA_XAC_NHAN', date: { gte: params.from, lte: params.to } },
        include: { workLines: true },
        orderBy: { date: 'asc' },
      });
      const totals = new Map<string, { moTa: string; donVi: string | null; qty: bigint }>();
      let lineCount = 0;
      for (const diary of diaries) {
        for (const line of diary.workLines) {
          lineCount += 1;
          const unit = line.unit ?? null;
          const key = `${line.boqLineKey ?? line.description.trim()}||${unit ?? ''}`;
          const parsed = line.quantity !== null ? parseQuantity(line.quantity.toString()) ?? 0n : 0n;
          const entry = totals.get(key) ?? { moTa: line.description.trim(), donVi: unit, qty: 0n };
          entry.qty += parsed;
          totals.set(key, entry);
        }
      }
      out.push({
        ma: 'NHAT_KY_XAC_NHAN',
        ten: 'Khối lượng nhật ký đã xác nhận',
        daChe: false,
        quyenXemTien: null,
        soLuong: diaries.length,
        khoiLuong: [...totals.values()].slice(0, 50).map((e) => ({
          moTa: e.moTa,
          donVi: e.donVi,
          tongKhoiLuong: formatQuantity(e.qty),
        })),
        ghiChu: `${diaries.length} nhật ký đã xác nhận, ${lineCount} dòng công việc.`,
      });
      continue;
    }

    if (code === 'NGHIEM_THU_DAT') {
      const res = await AUTO_KPI_BY_CODE.get('GIA_TRI_NGHIEM_THU_KY')!.compute!(kpiCtx);
      out.push({
        ma: 'NGHIEM_THU_DAT',
        ten: 'Nghiệm thu đạt trong kỳ (phần 368)',
        daChe: false,
        quyenXemTien: 'DONG_TIEN_XEM',
        soLuong: res.records.length,
        giaTri: (res.value ?? 0n).toString(),
        chiTiet: mapKpiRecords(res.records),
      });
      continue;
    }

    if (code === 'THANH_TOAN_CHOT') {
      const res = await AUTO_KPI_BY_CODE.get('GIA_TRI_THANH_TOAN_CHOT_KY')!.compute!(kpiCtx);
      out.push({
        ma: 'THANH_TOAN_CHOT',
        ten: 'Kỳ thanh toán đã chốt trong kỳ (phần 368)',
        daChe: false,
        quyenXemTien: 'DONG_TIEN_XEM',
        soLuong: res.records.length,
        giaTri: (res.value ?? 0n).toString(),
        chiTiet: mapKpiRecords(res.records),
      });
      continue;
    }

    if (code === 'THU_TIEN') {
      const res = await AUTO_KPI_BY_CODE.get('THU_TIEN_KY')!.compute!(kpiCtx);
      out.push({
        ma: 'THU_TIEN',
        ten: 'Tiền thực thu trong kỳ (phần 368)',
        daChe: false,
        quyenXemTien: 'DONG_TIEN_XEM',
        soLuong: res.records.length,
        giaTri: (res.value ?? 0n).toString(),
        chiTiet: mapKpiRecords(res.records),
      });
      continue;
    }

    if (code === 'TIEN_DO') {
      const progress = await activeScheduleProgress(prisma, scopedFull, projectId, params.to);
      out.push({
        ma: 'TIEN_DO',
        ten: 'Tiến độ thi công tại cuối kỳ',
        daChe: false,
        quyenXemTien: null,
        coTienDo: Boolean(progress),
        tyLeThucTePhanVan: progress ? progress.tongHop.tyLeThucTePhanVan : null,
        tyLeKeHoachPhanVan: progress ? progress.tongHop.tyLeKeHoachPhanVan : null,
        chenhLechPhanVan: progress ? progress.tongHop.chenhLechPhanVan : null,
        soViecCham: progress ? progress.tongHop.soViecCham : null,
        ghiChu: progress ? null : 'Dự án chưa có bản tiến độ đang dùng.',
      });
      continue;
    }

    if (code === 'TON_TAI_MO') {
      const issues = await scopedFull.siteIssue.findMany({
        where: { projectId, status: { notIn: ['DONG', 'HUY'] } },
        orderBy: { dueDate: 'asc' },
        take: 200,
      });
      const toIso = iso(params.to);
      const overdueCount = issues.filter((i) => iso(i.dueDate) < toIso).length;
      out.push({
        ma: 'TON_TAI_MO',
        ten: 'Tồn tại hiện trường đang mở',
        daChe: false,
        quyenXemTien: null,
        soLuong: issues.length,
        soQuaHan: overdueCount,
        chiTiet: issues.slice(0, 50).map((i) => ({
          id: i.id,
          nhan: `${i.number} — ${i.title}`,
          ngay: iso(i.dueDate),
          giaTri: null,
          trangThai: i.status,
          duongDan: linkPath('TON_TAI', { id: i.id, projectId: i.projectId }),
        })),
      });
    }
  }

  return { loai: 'SO_LIEU_DU_AN', ghiChu: null, muc: out };
}

function jsonScalar(v: string | number | bigint | null | undefined): string | number | null {
  if (v === undefined || v === null) return null;
  return typeof v === 'bigint' ? v.toString() : v;
}

/** M25-4 (docs/58 mục B.5): chạy báo cáo dựng sẵn từ danh mục M25 theo tham số kỳ để chụp hoặc xem trước. */
async function computeBuiltinReportSection(
  prisma: PrismaService,
  fullCtx: UserContext,
  params: ComputeAutoParams,
  section: SectionSpec,
): Promise<BuiltinReportSectionData> {
  const cfg = asRecord(section.config);
  const reportCode = typeof cfg.maBaoCao === 'string' ? cfg.maBaoCao.trim().toUpperCase() : '';
  const report = reportCode ? findReport(reportCode) : null;
  if (!report) {
    return {
      loai: 'BAO_CAO_DUNG_SAN',
      maBaoCao: reportCode || '(chưa chọn)',
      tenBaoCao: section.title,
      nhom: null,
      nhanThamSo: '',
      cachTinh: '',
      cot: [],
      dong: [],
      tong: {},
      daCheCot: false,
      ghiChu: [],
      khoi: null,
      loi: reportCode ? `Báo cáo mã "${reportCode}" chưa được đăng ký trong danh mục.` : 'Phần chưa cấu hình mã báo cáo dựng sẵn (maBaoCao).',
    };
  }

  const staticParams = asRecord(cfg.thamSoMacDinh as Prisma.JsonValue | null | undefined);
  const runParams: Record<string, unknown> = {
    ...staticParams,
    tuNgay: iso(params.from),
    denNgay: iso(params.to),
    ...(params.periodKey ? { tuan: params.periodKey } : {}),
    ...(params.projectId ? { projectId: params.projectId } : {}),
    ...(params.selectedPhotoIds?.length ? { anhTieuBieuIds: [...params.selectedPhotoIds] } : {}),
  };

  try {
    const settingRow = await prisma.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
    const reportConfig = reportConfigOf(settingRow?.value);
    const out = await report.chay(
      { prisma, scoped: prisma.forUser(fullCtx), me: fullCtx, config: reportConfig },
      runParams,
    );
    return {
      loai: 'BAO_CAO_DUNG_SAN',
      maBaoCao: out.maBaoCao,
      tenBaoCao: out.tenBaoCao,
      nhom: out.nhom,
      nhanThamSo: out.nhanThamSo,
      cachTinh: out.cachTinh,
      cot: out.cot.map((c) => ({
        ma: c.ma,
        ten: c.ten,
        kieu: c.kieu,
        ...(c.donVi ? { donVi: c.donVi } : {}),
        ...(c.quyenXem ? { quyenXem: c.quyenXem } : {}),
        ...(c.coTong ? { coTong: c.coTong } : {}),
        ...(c.coNguon ? { coNguon: c.coNguon } : {}),
      })),
      dong: out.dong.map((row) => {
        const o: Record<string, string | number | null> = {};
        for (const [k, v] of Object.entries(row.o)) o[k] = jsonScalar(v);
        return { key: row.key, nhom: row.nhom, o, nguon: row.nguon };
      }),
      tong: Object.fromEntries(Object.entries(out.tong).map(([k, v]) => [k, jsonScalar(v)])),
      daCheCot: out.daCheCot,
      ghiChu: [...out.ghiChu],
      khoi: out.khoi ? (JSON.parse(JSON.stringify(out.khoi)) as Record<string, unknown>) : null,
      loi: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không chạy được báo cáo dựng sẵn.';
    return {
      loai: 'BAO_CAO_DUNG_SAN',
      maBaoCao: report.ma,
      tenBaoCao: report.ten,
      nhom: report.nhom,
      nhanThamSo: '',
      cachTinh: report.cachTinh,
      cot: [],
      dong: [],
      tong: {},
      daCheCot: false,
      ghiChu: [],
      khoi: null,
      loi: message,
    };
  }
}

/** Tính toàn bộ phần tự động của một báo cáo (dữ liệu thô chưa che, dùng để chụp lúc nộp hoặc che theo người xem). */
export async function computeAutoSections(
  prisma: PrismaService,
  actor: UserContext,
  params: ComputeAutoParams,
): Promise<AutoSectionsSnapshot> {
  const fullCtx = reportSnapshotContext(actor);
  const phan: Record<string, AutoSectionData> = {};
  for (const section of params.sections) {
    if (section.kind === 'VIEC_TRONG_KY') {
      phan[section.id] = await computeWorkSection(prisma, params);
    } else if (section.kind === 'CHI_TIEU') {
      phan[section.id] = await computeKpiSection(prisma, fullCtx, params, section);
    } else if (section.kind === 'SO_LIEU_DU_AN') {
      phan[section.id] = await computeProjectDataSection(prisma, fullCtx, params, section);
    } else if (section.kind === 'BAO_CAO_DUNG_SAN') {
      phan[section.id] = await computeBuiltinReportSection(prisma, fullCtx, params, section);
    }
  }
  return { tinhLuc: params.calculatedAt.toISOString(), phan };
}

function stripTaskMeta(item: AutoTaskItem): Omit<AutoTaskItem, '_riengTu' | '_lienQuanIds'> {
  const { _riengTu: _r, _lienQuanIds: _l, ...clean } = item;
  return clean;
}

function filterTasksForViewer(
  items: readonly AutoTaskItem[],
  viewer: UserContext,
  companyWideTasks: boolean,
): Omit<AutoTaskItem, '_riengTu' | '_lienQuanIds'>[] {
  const out: Omit<AutoTaskItem, '_riengTu' | '_lienQuanIds'>[] = [];
  for (const item of items) {
    if (item._riengTu && !companyWideTasks && !(item._lienQuanIds ?? []).includes(viewer.userId)) {
      continue;
    }
    out.push(stripTaskMeta(item));
  }
  return out;
}

/**
 * Che số liệu tự động theo quyền của NGƯỜI XEM (docs/53 mục 4.7, 4.8; kiểm thử 14):
 * - Tiền (NGHIEM_THU_DAT, THANH_TOAN_CHOT, THU_TIEN và các chỉ tiêu có quyenXemTien): null nếu người xem không có quyền ở dự án đó.
 * - Việc riêng tư trong báo cáo cá nhân: chỉ người liên quan và người có GIAO_VIEC_XEM_TOAN_CONG_TY thấy chi tiết (số đếm vẫn giữ).
 */
export function redactAutoSections(
  snapshot: AutoSectionsSnapshot | null,
  viewer: UserContext,
  projectId: string | null,
): AutoSectionsSnapshot | null {
  if (!snapshot) return null;
  const companyWideTasks = can(viewer, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null);
  const phan: Record<string, AutoSectionData> = {};

  for (const [sectionId, data] of Object.entries(snapshot.phan ?? {})) {
    if (data.loai === 'VIEC_TRONG_KY') {
      phan[sectionId] = {
        loai: 'VIEC_TRONG_KY',
        tongHop: { ...data.tongHop },
        hoanThanh: filterTasksForViewer(data.hoanThanh ?? [], viewer, companyWideTasks),
        dangLam: filterTasksForViewer(data.dangLam ?? [], viewer, companyWideTasks),
        quaHan: filterTasksForViewer(data.quaHan ?? [], viewer, companyWideTasks),
        tuKeHoachKyTruoc: filterTasksForViewer(data.tuKeHoachKyTruoc ?? [], viewer, companyWideTasks),
      };
      continue;
    }

    if (data.loai === 'CHI_TIEU') {
      phan[sectionId] = {
        loai: 'CHI_TIEU',
        chiTieu: (data.chiTieu ?? []).map((item) => {
          const moneyAllowed = !item.quyenXemTien || (Boolean(projectId) && can(viewer, item.quyenXemTien, projectId));
          const recordMoneyAllowed =
            !item.quyenGiaTriBanGhi || (Boolean(projectId) && can(viewer, item.quyenGiaTriBanGhi, projectId));
          return {
            ma: item.ma,
            ten: item.ten,
            donVi: item.donVi,
            giaTri: moneyAllowed ? item.giaTri : null,
            daChe: !moneyAllowed,
            quyenXemTien: item.quyenXemTien,
            ghiChu: recordMoneyAllowed ? item.ghiChu : (item.ghiChuChe ?? item.ghiChu),
            soBanGhi: item.soBanGhi,
          };
        }),
      };
      continue;
    }

    if (data.loai === 'SO_LIEU_DU_AN') {
      phan[sectionId] = {
        loai: 'SO_LIEU_DU_AN',
        ghiChu: data.ghiChu,
        muc: (data.muc ?? []).map((m) => {
          const moneyAllowed = !m.quyenXemTien || (!viewer.external && Boolean(projectId) && can(viewer, m.quyenXemTien, projectId));
          if (moneyAllowed) return { ...m, daChe: false };
          return {
            ...m,
            daChe: true,
            giaTri: null,
            chiTiet: m.chiTiet?.map((row) => ({ ...row, giaTri: null })),
          };
        }),
      };
      continue;
    }

    if (data.loai === 'BAO_CAO_DUNG_SAN') {
      const hiddenCols = new Set<string>();
      const visibleCols: BuiltinReportSectionColumn[] = [];
      for (const col of data.cot ?? []) {
        if (col.quyenXem && isPermission(col.quyenXem)) {
          const allowed = !viewer.external && can(viewer, col.quyenXem, projectId);
          if (!allowed) {
            hiddenCols.add(col.ma);
            continue;
          }
        }
        visibleCols.push(col);
      }

      const nextDong: BuiltinReportSectionRow[] = (data.dong ?? []).map((row) => {
        const nextO: Record<string, string | number | null> = {};
        for (const [k, v] of Object.entries(row.o ?? {})) {
          if (!hiddenCols.has(k)) nextO[k] = v;
        }
        const nextNguon: BuiltinReportSectionRow['nguon'] = {};
        if (!viewer.external) {
          for (const [k, v] of Object.entries(row.nguon ?? {})) {
            if (!hiddenCols.has(k)) nextNguon[k] = v;
          }
        }
        return { key: row.key, nhom: row.nhom, o: nextO, nguon: nextNguon };
      });

      const nextTong: Record<string, string | number | null> = {};
      for (const [k, v] of Object.entries(data.tong ?? {})) {
        if (!hiddenCols.has(k)) nextTong[k] = v;
      }

      let nextKhoi = data.khoi ?? null;
      if (data.maBaoCao === WEEKLY_PROJECT_REPORT_CODE && nextKhoi && typeof nextKhoi === 'object') {
        const canSeeStockPrice = !viewer.external && Boolean(projectId) && can(viewer, 'KHO_XEM_GIA', projectId);
        nextKhoi = redactWeeklyProjectBlocks(nextKhoi as unknown as WeeklyProjectBlocks, canSeeStockPrice) as unknown as Record<string, unknown>;
      }

      phan[sectionId] = {
        ...data,
        cot: visibleCols,
        dong: nextDong,
        tong: nextTong,
        daCheCot: data.daCheCot || hiddenCols.size > 0,
        khoi: nextKhoi,
      };
    }
  }

  return { tinhLuc: snapshot.tinhLuc, phan };
}
