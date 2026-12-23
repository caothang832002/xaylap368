// M25-4 (docs/58 mục B.4 số 1, B.5; PL-71 CHUA-DOI-CHIEU):
// Báo cáo dựng sẵn "Báo cáo tuần của dự án" (`TUAN_DU_AN`).
// - Tuần từ thứ Hai đến Chủ nhật (theo mã tuần ISO hoặc ngày).
// - Chín khối lấy trực tiếp từ dữ liệu gốc của các phân hệ:
//   (1) Kết quả tuần (khối lượng nhật ký đã xác nhận theo hạng mục, so kế hoạch tuần A.4.5 nếu có — M2, M12-13);
//   (2) Tiến độ (% thực tế – kế hoạch toàn dự án và các việc chậm — M12-3);
//   (3) Nghiệm thu trong tuần (M3);
//   (4) Đề trình – hỏi đáp – tồn tại mở và quá hạn (M10);
//   (5) Sự việc và lệnh dừng thi công (M2, PL-08);
//   (6) An toàn (M23 chưa triển khai -> ghi rõ chưa có số liệu, không hiện 0 giả);
//   (7) Vật tư nhập chính (phiếu nhập đã ghi sổ M9; giá trị chỉ hiện với KHO_XEM_GIA);
//   (8) Ảnh tiêu biểu (ảnh nhật ký trong tuần, đánh dấu ảnh người lập chọn);
//   (9) Kế hoạch tuần tới (kế hoạch tuần đã giao M12-13, hoặc sinh động từ tiến độ qua splitQuantityByWorkdays).
// - Không có tiền trừ khi người xem có quyền (KHO_XEM_GIA). Không dùng AI.

import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { requirePermission } from '../../common/guards.js';
import { zUuid } from '../../common/validation.js';
import { activeScheduleProgress } from '../../cost/progress-cost.js';
import { formatQuantity, parseQuantity } from '../../money/money.js';
import { splitQuantityByWorkdays } from '../../schedule/period-plan-calc.js';
import { contractBoqWithPrice } from '../../schedule/period-plan-queries.js';
import { projectCalendar } from '../../schedule/schedule-queries.js';
import { canSeeStockPrice, materialsById, scaled } from '../../stock/stock-queries.js';
import { vnDate } from '../../work/work-calendar.js';
import { periodForDate } from '../../work/periodic-report-schedule.js';
import { formatVnDate } from '../report-excel.js';
import {
  buildSourceApiPath,
  REPORT_GROUP_LABELS,
  type ReportColumnDef,
  type ReportDefinition,
  type ReportOutputRow,
  type ReportParamDef,
  type ReportRunContext,
  type ReportRunOutput,
  type ReportSourceRecord,
  type ReportSourceResult,
} from '../report-types.js';
import {
  aggregateWeeklyReceipts,
  aggregateWeeklyWork,
  nextWeekWindow,
  parseWeekParam,
  type DiaryWorkLineInput,
  type ReceiptLineInput,
  type WeeklyPlanLineInput,
  type WeeklyProjectBlocks,
  type WeekWindow,
} from './weekly-project-calc.js';

export const WEEKLY_PROJECT_REPORT_CODE = 'TUAN_DU_AN';

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: true, moTa: 'Dự án cần tổng hợp báo cáo tuần.' },
  {
    ma: 'tuan',
    ten: 'Tuần',
    loai: 'tuan',
    batBuoc: false,
    moTa: 'Mã tuần ISO (ví dụ 2026-W48) hoặc một ngày YYYY-MM-DD trong tuần. Mặc định tuần hiện tại.',
  },
  { ma: 'tuNgay', ten: 'Từ ngày', loai: 'ngay', batBuoc: false, moTa: 'Ngày đầu tuần (thứ Hai, tùy chọn khi gọi từ M20).' },
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: false, moTa: 'Ngày cuối tuần (Chủ nhật, tùy chọn khi gọi từ M20).' },
];

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'khoi', ten: 'Khối nội dung', kieu: 'chu', doRong: 26 },
  { ma: 'chiTieu', ten: 'Hạng mục / Chỉ tiêu', kieu: 'chu', doRong: 42 },
  { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 12 },
  { ma: 'keHoach', ten: 'Kế hoạch', kieu: 'khoiLuong', doRong: 16 },
  { ma: 'thucHien', ten: 'Thực hiện / Số lượng', kieu: 'khoiLuong', coNguon: true, doRong: 18 },
  { ma: 'tyLePhanVan', ten: 'Tỷ lệ (%)', kieu: 'phanVan', doRong: 14 },
  { ma: 'giaTriVatTu', ten: 'Giá trị vật tư (đồng)', kieu: 'tien', quyenXem: 'KHO_XEM_GIA', coTong: true, coNguon: true, doRong: 20 },
  { ma: 'ghiChu', ten: 'Chi tiết / Ghi chú', kieu: 'chu', doRong: 46 },
];

interface ParsedWeeklyParams {
  projectId: string;
  week: WeekWindow;
  fromDate: Date;
  toDate: Date;
  selectedPhotoIds: Set<string>;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function parsePhotoIds(raw: unknown): Set<string> {
  const out = new Set<string>();
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',').map((s) => s.trim())
      : [];
  for (const item of list) {
    if (typeof item === 'string' && zUuid.safeParse(item).success) out.add(item);
  }
  return out;
}

function parseParams(raw: Record<string, unknown>): ParsedWeeklyParams {
  const projectId = strParam(raw, 'projectId');
  if (!projectId || !zUuid.safeParse(projectId).success) {
    throw new BadRequestException('Cần chọn mã dự án hợp lệ (projectId) cho báo cáo tuần của dự án.');
  }

  const rawWeek = strParam(raw, 'tuan') ?? strParam(raw, 'tuNgay') ?? strParam(raw, 'denNgay');
  let week: WeekWindow;
  if (rawWeek) {
    const parsed = parseWeekParam(rawWeek);
    if (!parsed) {
      throw new BadRequestException('Tham số tuần phải là mã tuần ISO (ví dụ 2026-W48) hoặc ngày YYYY-MM-DD hợp lệ.');
    }
    week = parsed;
  } else {
    week = periodForDate('TUAN', vnDate(new Date()));
  }

  const fromDate = new Date(`${week.from}T00:00:00.000Z`);
  const toDate = new Date(`${week.to}T00:00:00.000Z`);
  const selectedPhotoIds = parsePhotoIds(raw.anhTieuBieuIds);
  return { projectId, week, fromDate, toDate, selectedPhotoIds };
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Danh sách nhật ký đã xác nhận trong khoảng [fromDate, toDate] của dự án (loại bản đã bị bản đính chính xác nhận thay thế). */
async function loadConfirmedDiariesInWeek(ctx: ReportRunContext, projectId: string, fromDate: Date, toDate: Date) {
  const superseded = await ctx.scoped.siteDiary.findMany({
    where: { projectId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } },
    select: { correctsDiaryId: true },
  });
  const skip = superseded.map((d) => d.correctsDiaryId!).filter(Boolean);
  return ctx.scoped.siteDiary.findMany({
    where: {
      projectId,
      status: 'DA_XAC_NHAN',
      date: { gte: fromDate, lte: toDate },
      ...(skip.length ? { id: { notIn: skip } } : {}),
    },
    include: {
      workLines: { orderBy: { sortOrder: 'asc' } },
      incidents: { orderBy: { sortOrder: 'asc' } },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });
}

/** Kế hoạch tuần ưu tiên hợp đồng nhận thầu cho đúng khoảng [fromDate, toDate]. */
async function loadWeeklyPeriodPlan(
  ctx: ReportRunContext,
  projectId: string,
  fromDate: Date,
  toDate: Date,
  statuses: readonly ('DA_GIAO' | 'DA_DONG')[],
) {
  const plans = await ctx.scoped.periodPlan.findMany({
    where: {
      projectId,
      kind: 'TUAN',
      fromDate,
      toDate,
      status: { in: [...statuses] },
    },
    include: { lines: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
  });
  if (!plans.length) return null;
  const contracts = await ctx.scoped.contract.findMany({
    where: { id: { in: [...new Set(plans.map((p) => p.contractId))] } },
    select: { id: true, direction: true },
  });
  const dirOf = new Map(contracts.map((c) => [c.id, c.direction]));
  return plans.find((p) => dirOf.get(p.contractId) === 'NHAN_THAU') ?? plans[0];
}

/** Tổng hợp toàn bộ 9 khối dữ liệu nguồn cho tuần của dự án. */
async function collectWeeklyProjectData(ctx: ReportRunContext, params: ParsedWeeklyParams) {
  const { scoped, prisma, me } = ctx;
  const { projectId, week, fromDate, toDate, selectedPhotoIds } = params;

  const project = await scoped.project.findUnique({
    where: { id: projectId },
    select: { id: true, code: true, name: true },
  });
  if (!project) throw new NotFoundException('Không tìm thấy dự án hoặc bạn không có quyền xem dự án này.');
  requirePermission(me, 'DU_AN_XEM', projectId);

  const showStockPrice = canSeeStockPrice(me, projectId);
  const canViewStock = can(me, 'KHO_XEM', projectId);
  const nextWeek = nextWeekWindow(week.from);
  const nextFrom = new Date(`${nextWeek.from}T00:00:00.000Z`);
  const nextTo = new Date(`${nextWeek.to}T00:00:00.000Z`);
  const weekEndTs = new Date(`${week.to}T23:59:59.999Z`);

  const [
    wbsNodes,
    diaries,
    currentWeekPlan,
    progress,
    acceptances,
    submittals,
    rfis,
    siteIssues,
    stopOrders,
    receiptVouchers,
    nextWeekPlan,
  ] = await Promise.all([
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true } }),
    loadConfirmedDiariesInWeek(ctx, projectId, fromDate, toDate),
    loadWeeklyPeriodPlan(ctx, projectId, fromDate, toDate, ['DA_GIAO', 'DA_DONG']),
    activeScheduleProgress(prisma, scoped, projectId, toDate),
    scoped.acceptanceRecord.findMany({
      where: { projectId, date: { gte: fromDate, lte: toDate }, status: { not: 'HUY' } },
      orderBy: [{ date: 'asc' }, { number: 'asc' }],
    }),
    scoped.submittal.findMany({
      where: { projectId, status: { in: ['CHO_TRA_LOI', 'KHONG_CHAP_THUAN', 'TRINH_LAI'] } },
      include: { rounds: { orderBy: { round: 'desc' }, take: 1 } },
      orderBy: { seq: 'asc' },
    }),
    scoped.rfi.findMany({
      where: { projectId, status: { in: ['CHO_TRA_LOI', 'DA_TRA_LOI'] } },
      orderBy: { dueDate: 'asc' },
    }),
    scoped.siteIssue.findMany({
      where: { projectId, status: { in: ['MO', 'DA_SUA'] } },
      orderBy: { dueDate: 'asc' },
    }),
    scoped.stopWorkOrder.findMany({
      where: {
        projectId,
        OR: [
          { status: 'DANG_DUNG' },
          { issuedAt: { gte: fromDate, lte: weekEndTs } },
        ],
      },
      orderBy: { issuedAt: 'asc' },
    }),
    canViewStock
      ? scoped.stockVoucher.findMany({
          where: { projectId, kind: 'PHIEU_NHAP', status: 'DA_GHI_SO', date: { gte: fromDate, lte: toDate } },
          include: { lines: true },
          orderBy: [{ date: 'asc' }, { seq: 'asc' }],
        })
      : Promise.resolve([]),
    loadWeeklyPeriodPlan(ctx, projectId, nextFrom, nextTo, ['DA_GIAO']),
  ]);

  const wbsById = new Map(wbsNodes.map((w) => [w.id, w]));
  const wbsLabel = (wbsNodeId: string | null) => {
    if (!wbsNodeId) return 'Chung / chưa gắn hạng mục';
    const node = wbsById.get(wbsNodeId);
    return node ? `${node.code} – ${node.name}` : 'Chung / chưa gắn hạng mục';
  };

  // --- Khối 1: Kết quả tuần (nhật ký đã xác nhận theo hạng mục so kế hoạch tuần A.4.5 nếu có) ---
  const diaryWorkInputs: DiaryWorkLineInput[] = [];
  for (const d of diaries) {
    for (const l of d.workLines) {
      const qty = l.quantity !== null ? (parseQuantity(l.quantity.toString()) ?? 0n) : 0n;
      diaryWorkInputs.push({
        diaryId: d.id,
        wbsNodeId: l.wbsNodeId,
        boqLineKey: l.boqLineKey,
        description: l.description,
        unit: l.unit,
        quantity: qty,
      });
    }
  }
  const currentPlanInputs: WeeklyPlanLineInput[] = [];
  if (currentWeekPlan) {
    const boq = await contractBoqWithPrice(scoped, currentWeekPlan.contractId, toDate);
    for (const pl of currentWeekPlan.lines) {
      const b = pl.boqLineKey ? boq.get(pl.boqLineKey) : undefined;
      currentPlanInputs.push({
        wbsNodeId: pl.wbsNodeId ?? b?.wbsNodeId ?? null,
        boqLineKey: pl.boqLineKey,
        description: pl.description?.trim() || b?.noiDung || '(Chưa ghi nội dung)',
        unit: pl.unit?.trim() || b?.donVi || null,
        plannedQuantity: scaled(pl.plannedQuantity),
      });
    }
  }
  const weeklyWorkRows = aggregateWeeklyWork(diaryWorkInputs, currentPlanInputs);

  // --- Khối 2: Tiến độ (M12-3) ---
  const delayedTasks = progress
    ? progress.congViec.filter((t) => t.loai !== 'TOM_TAT' && (t.mucCham !== null || t.quaHan))
    : [];

  // --- Khối 3: Nghiệm thu trong tuần (M3) ---
  const accSigned = acceptances.filter((a) => a.status === 'DA_KY').length;
  const accPass = acceptances.filter((a) => a.conclusion === 'DAT').length;
  const accCond = acceptances.filter((a) => a.conclusion === 'DAT_CO_DIEU_KIEN').length;
  const accFail = acceptances.filter((a) => a.conclusion === 'KHONG_DAT').length;

  // --- Khối 4: Đề trình, hỏi đáp, tồn tại mở và quá hạn (M10) ---
  const overdueSubmittals = submittals.filter(
    (s) => s.status === 'CHO_TRA_LOI' && s.rounds[0] && iso(s.rounds[0].dueDate) < week.to,
  );
  const overdueRfis = rfis.filter((r) => r.status === 'CHO_TRA_LOI' && iso(r.dueDate) < week.to);
  const overdueIssues = siteIssues.filter((i) => iso(i.dueDate) < week.to);

  // --- Khối 5: Sự việc và lệnh dừng (M2, PL-08) ---
  const diaryById = new Map(diaries.map((d) => [d.id, d]));
  const incidents = diaries.flatMap((d) =>
    d.incidents.map((inc) => ({
      id: inc.id,
      diaryId: d.id,
      ngay: iso(d.date),
      loai: inc.type,
      mucDo: inc.severity,
      moTa: inc.description,
    })),
  );
  const activeStopOrders = stopOrders.filter((o) => o.status === 'DANG_DUNG');

  // --- Khối 7: Vật tư nhập chính (M9) ---
  const receiptInputs: ReceiptLineInput[] = [];
  for (const v of receiptVouchers) {
    for (const l of v.lines) {
      receiptInputs.push({
        voucherId: v.id,
        materialId: l.materialId,
        quantity: scaled(l.quantity),
        value: l.value ?? 0n,
      });
    }
  }
  const receiptAggs = aggregateWeeklyReceipts(receiptInputs);
  const materials = receiptAggs.length ? await materialsById(scoped, receiptAggs.map((a) => a.materialId)) : new Map();
  const totalReceiptValue = receiptAggs.reduce((sum, a) => sum + a.value, 0n);

  // --- Khối 8: Ảnh tiêu biểu (ảnh nhật ký trong tuần) ---
  const diaryIds = diaries.map((d) => d.id);
  const photoAttachments = diaryIds.length
    ? await scoped.attachment.findMany({
        where: {
          projectId,
          entityType: 'SiteDiary',
          entityId: { in: diaryIds },
          mimeType: { startsWith: 'image/' },
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, entityId: true, fileName: true, createdAt: true },
      })
    : [];
  const photos = photoAttachments.map((att) => ({
    tepId: att.id,
    nhatKyId: att.entityId,
    ngayNhatKy: diaryById.has(att.entityId) ? iso(diaryById.get(att.entityId)!.date) : iso(att.createdAt),
    tenTep: att.fileName,
    duocChon: selectedPhotoIds.has(att.id),
  }));

  // --- Khối 9: Kế hoạch tuần tới (kế hoạch tuần đã giao, hoặc sinh từ tiến độ qua splitQuantityByWorkdays) ---
  let nextWeekSource: 'KE_HOACH_TUAN_DA_GIAO' | 'SINH_TU_TIEN_DO' | 'CHUA_CO' = 'CHUA_CO';
  let nextWeekPlanId: string | null = null;
  let nextWeekLines: {
    hangMucId: string | null;
    tenHangMuc: string;
    dongBoqKey: string | null;
    noiDung: string;
    donVi: string | null;
    khoiLuongKeHoach: bigint;
    sourceTaskId: string | null;
  }[] = [];
  let nextWeekNote: string | null = null;

  if (nextWeekPlan) {
    nextWeekSource = 'KE_HOACH_TUAN_DA_GIAO';
    nextWeekPlanId = nextWeekPlan.id;
    const boq = await contractBoqWithPrice(scoped, nextWeekPlan.contractId, nextTo);
    nextWeekLines = nextWeekPlan.lines.map((pl) => {
      const b = pl.boqLineKey ? boq.get(pl.boqLineKey) : undefined;
      const wbsId = pl.wbsNodeId ?? b?.wbsNodeId ?? null;
      return {
        hangMucId: wbsId,
        tenHangMuc: wbsLabel(wbsId),
        dongBoqKey: pl.boqLineKey,
        noiDung: pl.description?.trim() || b?.noiDung || '(Chưa ghi nội dung)',
        donVi: pl.unit?.trim() || b?.donVi || null,
        khoiLuongKeHoach: scaled(pl.plannedQuantity),
        sourceTaskId: null,
      };
    });
  } else {
    const activeSchedule = await scoped.schedule.findFirst({
      where: { projectId, status: 'DANG_DUNG' },
      orderBy: { createdAt: 'asc' },
      select: { id: true, contractId: true },
    });
    if (activeSchedule) {
      const [{ calendar }, tasks, boq] = await Promise.all([
        projectCalendar(prisma, scoped, projectId),
        scoped.scheduleTask.findMany({
          where: {
            scheduleId: activeSchedule.id,
            kind: 'CONG_VIEC',
            plannedStart: { lte: nextTo },
            plannedEnd: { gte: nextFrom },
          },
          include: { quantities: true },
          orderBy: { plannedStart: 'asc' },
        }),
        activeSchedule.contractId
          ? contractBoqWithPrice(scoped, activeSchedule.contractId, nextTo)
          : Promise.resolve(new Map() as Awaited<ReturnType<typeof contractBoqWithPrice>>),
      ]);
      const generated: typeof nextWeekLines = [];
      for (const t of tasks) {
        for (const q of t.quantities) {
          const split = splitQuantityByWorkdays(
            { plannedStart: t.plannedStart, plannedEnd: t.plannedEnd, plannedQuantity: scaled(q.plannedQuantity) },
            { from: nextFrom, to: nextTo, kind: 'TUAN' },
            calendar,
          );
          if (split.quantity <= 0n) continue;
          const b = boq.get(q.boqLineKey);
          const wbsId = t.wbsNodeId ?? b?.wbsNodeId ?? null;
          generated.push({
            hangMucId: wbsId,
            tenHangMuc: wbsLabel(wbsId),
            dongBoqKey: q.boqLineKey,
            noiDung: b?.noiDung ? `${t.name} — ${b.noiDung}` : t.name,
            donVi: b?.donVi ?? null,
            khoiLuongKeHoach: split.quantity,
            sourceTaskId: t.id,
          });
        }
      }
      if (generated.length > 0) {
        nextWeekSource = 'SINH_TU_TIEN_DO';
        nextWeekLines = generated;
        nextWeekNote = 'Sinh tự động từ bản tiến độ đang dùng theo số ngày làm việc (chưa có kế hoạch tuần tới đã giao).';
      } else {
        nextWeekNote = 'Không có công việc gắn khối lượng phát sinh trong tuần kế tiếp trên bản tiến độ đang dùng.';
      }
    } else {
      nextWeekNote = 'Chưa có kế hoạch tuần tới đã giao và dự án chưa có bản tiến độ đang dùng.';
    }
  }

  const blocks: WeeklyProjectBlocks = {
    tuan: { maKy: week.periodKey, tuNgay: week.from, denNgay: week.to },
    ketQuaTuan: {
      soNhatKyXacNhan: diaries.length,
      coKeHoachTuan: Boolean(currentWeekPlan),
      keHoachTuanId: currentWeekPlan?.id ?? null,
      dong: weeklyWorkRows.map((r) => ({
        hangMucId: r.hangMucId,
        maHangMuc: r.hangMucId ? (wbsById.get(r.hangMucId)?.code ?? null) : null,
        tenHangMuc: wbsLabel(r.hangMucId),
        dongBoqKey: r.dongBoqKey,
        noiDung: r.noiDung,
        donVi: r.donVi,
        keHoach: r.keHoach !== null ? formatQuantity(r.keHoach) : null,
        thucHien: formatQuantity(r.thucHien),
        tyLeDatPhanVan: r.tyLeDatPhanVan,
      })),
    },
    tienDo: {
      coTienDo: Boolean(progress),
      tenBanTienDo: progress?.ten ?? null,
      tyLeThucTePhanVan: progress ? progress.tongHop.tyLeThucTePhanVan : null,
      tyLeKeHoachPhanVan: progress ? progress.tongHop.tyLeKeHoachPhanVan : null,
      chenhLechPhanVan: progress ? progress.tongHop.chenhLechPhanVan : null,
      soViecCham: delayedTasks.length,
      viecCham: delayedTasks.slice(0, 50).map((t) => ({
        id: t.id,
        ma: t.ma,
        ten: t.ten,
        tyLeThucTePhanVan: t.tyLeThucTePhanVan,
        tyLeKeHoachPhanVan: t.tyLeKeHoachPhanVan,
        chenhLechPhanVan: t.chenhLechPhanVan,
        mucCham: t.mucCham,
        quaHan: t.quaHan,
      })),
      ghiChu: progress ? null : 'Dự án chưa có bản tiến độ đang dùng.',
    },
    nghiemThu: {
      tongSo: acceptances.length,
      daKy: accSigned,
      dat: accPass,
      datCoDieuKien: accCond,
      khongDat: accFail,
      danhSach: acceptances.map((a) => ({
        id: a.id,
        so: a.number,
        ngay: iso(a.date),
        loai: a.type,
        trangThai: a.status,
        ketLuan: a.conclusion,
      })),
    },
    deTrinhHoiDapTonTai: {
      deTrinhMo: submittals.length,
      deTrinhQuaHan: overdueSubmittals.length,
      hoiDapMo: rfis.length,
      hoiDapQuaHan: overdueRfis.length,
      tonTaiMo: siteIssues.length,
      tonTaiQuaHan: overdueIssues.length,
    },
    suViecLenhDung: {
      soSuViec: incidents.length,
      soLenhDungDangHieuLuc: activeStopOrders.length,
      suViec: incidents.map((i) => ({
        id: i.id,
        ngay: i.ngay,
        loai: i.loai,
        mucDo: i.mucDo,
        moTa: i.moTa,
      })),
      lenhDung: stopOrders.map((o) => ({
        id: o.id,
        lyDo: o.reason,
        trangThai: o.status,
        ngayPhatHanh: iso(o.issuedAt),
        hangMuc: o.wbsNodeId ? wbsLabel(o.wbsNodeId) : 'Toàn dự án',
      })),
    },
    anToan: {
      coDuLieu: false,
      soHopDauCa: null,
      soSuCoAnToan: null,
      ghiChu: 'Chưa có số liệu (phân hệ An toàn M23 chưa triển khai).',
    },
    vatTuNhapChinh: {
      coQuyenXemGia: showStockPrice,
      daCheGiaTri: !showStockPrice,
      soPhieuNhap: receiptVouchers.length,
      tongGiaTri: showStockPrice ? totalReceiptValue.toString() : null,
      vatTu: receiptAggs.slice(0, 30).map((a) => {
        const m = materials.get(a.materialId);
        return {
          vatTuId: a.materialId,
          ma: m?.code ?? '',
          ten: m?.name ?? '',
          donVi: m?.unit ?? '',
          soLuong: formatQuantity(a.quantity),
          giaTri: showStockPrice ? a.value.toString() : null,
        };
      }),
      ghiChu: !canViewStock
        ? 'Tài khoản không có quyền xem kho (KHO_XEM).'
        : !showStockPrice
          ? 'Giá trị vật tư đã được che vì tài khoản không có quyền KHO_XEM_GIA.'
          : null,
    },
    anhTieuBieu: {
      tongSoAnhTrongTuan: photos.length,
      soAnhDaChon: photos.filter((p) => p.duocChon).length,
      danhSach: photos.slice(0, 50),
    },
    keHoachTuanToi: {
      maKy: nextWeek.periodKey,
      tuNgay: nextWeek.from,
      denNgay: nextWeek.to,
      nguon: nextWeekSource,
      keHoachTuanId: nextWeekPlanId,
      dong: nextWeekLines.map((l) => ({
        hangMucId: l.hangMucId,
        tenHangMuc: l.tenHangMuc,
        dongBoqKey: l.dongBoqKey,
        noiDung: l.noiDung,
        donVi: l.donVi,
        khoiLuongKeHoach: formatQuantity(l.khoiLuongKeHoach),
      })),
      ghiChu: nextWeekNote,
    },
  };

  return {
    project,
    showStockPrice,
    canViewStock,
    wbsLabel,
    diaries,
    weeklyWorkRows,
    currentWeekPlan,
    progress,
    delayedTasks,
    acceptances,
    submittals,
    overdueSubmittals,
    rfis,
    overdueRfis,
    siteIssues,
    overdueIssues,
    incidents,
    stopOrders,
    activeStopOrders,
    receiptVouchers,
    receiptAggs,
    materials,
    totalReceiptValue,
    photos,
    nextWeek,
    nextWeekSource,
    nextWeekPlanId,
    nextWeekLines,
    blocks,
  };
}

export const weeklyProjectReport: ReportDefinition = {
  ma: WEEKLY_PROJECT_REPORT_CODE,
  ten: 'Báo cáo tuần của dự án',
  nhom: 'TIEN_DO',
  moTa: 'Tổng hợp thi công tuần (thứ Hai – Chủ nhật) của dự án gồm 9 khối: kết quả tuần so kế hoạch, tiến độ, nghiệm thu, đề trình – hỏi đáp – tồn tại, sự việc và lệnh dừng, an toàn, vật tư nhập chính, ảnh tiêu biểu và kế hoạch tuần tới.',
  cachTinh:
    'Lấy trực tiếp từ dữ liệu gốc trong tuần (thứ Hai – Chủ nhật): nhật ký đã xác nhận (M2, bỏ bản đã bị đính chính), kế hoạch tuần A.4.5 (M12-13), tiến độ đang dùng tại cuối tuần (M12-3), biên bản nghiệm thu trong tuần (M3), đề trình – hỏi đáp – tồn tại đang mở và quá hạn tại cuối tuần (M10), sự việc và lệnh dừng PL-08 (M2), phiếu nhập kho đã ghi sổ (M9), ảnh đính kèm nhật ký (M2), kế hoạch tuần tới (đã giao hoặc sinh từ tiến độ). Phân hệ An toàn M23 chưa có nên ghi chưa có số liệu. Không hiện tiền trừ khi người xem có quyền (KHO_XEM_GIA). Mẫu quản trị nội bộ (PL-71 CHUA-DOI-CHIEU).',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DU_AN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const params = parseParams(rawParams);
    const data = await collectWeeklyProjectData(ctx, params);

    const visibleColumns = ALL_COLUMNS.filter((c) => !c.quyenXem || data.showStockPrice);
    const daCheCot = !data.showStockPrice;
    const quyenCotDaMo: Permission[] = data.showStockPrice ? ['KHO_XEM_GIA'] : [];

    const normalizedParams: Record<string, unknown> = {
      projectId: params.projectId,
      tuan: params.week.periodKey,
      tuNgay: params.week.from,
      denNgay: params.week.to,
    };

    const dong: ReportOutputRow[] = [];
    const pushRow = (
      key: string,
      nhom: string,
      o: Record<string, string | number | bigint | null>,
      sourceCols: readonly string[],
    ) => {
      const filtered: Record<string, string | number | bigint | null> = {};
      for (const col of visibleColumns) {
        filtered[col.ma] = o[col.ma] ?? null;
      }
      const nguon: ReportOutputRow['nguon'] = {};
      for (const colMa of sourceCols) {
        if (!visibleColumns.some((c) => c.ma === colMa && c.coNguon)) continue;
        nguon[colMa] = {
          dongKey: key,
          cot: colMa,
          duongDanApi: buildSourceApiPath(WEEKLY_PROJECT_REPORT_CODE, normalizedParams, key, colMa),
        };
      }
      dong.push({ key, nhom, o: filtered, nguon });
    };

    // 1. Kết quả tuần
    const K1 = '1. Kết quả tuần';
    if (data.weeklyWorkRows.length === 0) {
      pushRow(
        'ket-qua:tong',
        K1,
        {
          khoi: K1,
          chiTieu: 'Chưa có khối lượng nhật ký đã xác nhận trong tuần',
          donVi: 'nhật ký',
          keHoach: null,
          thucHien: formatQuantity(BigInt(data.diaries.length) * 10_000n),
          tyLePhanVan: null,
          giaTriVatTu: null,
          ghiChu: data.currentWeekPlan ? 'Đã có kế hoạch tuần A.4.5.' : 'Chưa có kế hoạch tuần A.4.5.',
        },
        ['thucHien'],
      );
    } else {
      data.weeklyWorkRows.forEach((r, idx) => {
        pushRow(
          `ket-qua:${idx}`,
          K1,
          {
            khoi: K1,
            chiTieu: `${data.wbsLabel(r.hangMucId)} — ${r.noiDung}`,
            donVi: r.donVi ?? '',
            keHoach: r.keHoach !== null ? formatQuantity(r.keHoach) : null,
            thucHien: formatQuantity(r.thucHien),
            tyLePhanVan: r.tyLeDatPhanVan,
            giaTriVatTu: null,
            ghiChu: r.diaryIds.length ? `${r.diaryIds.length} nhật ký đã xác nhận` : 'Chưa có nhật ký xác nhận',
          },
          ['thucHien'],
        );
      });
    }

    // 2. Tiến độ
    const K2 = '2. Tiến độ';
    pushRow(
      'tien-do:tong',
      K2,
      {
        khoi: K2,
        chiTieu: data.progress ? `Tiến độ tổng thể (${data.progress.ten})` : 'Tiến độ tổng thể',
        donVi: 'việc chậm',
        keHoach: data.progress ? `${(data.progress.tongHop.tyLeKeHoachPhanVan / 100).toFixed(2)}%` : null,
        thucHien: formatQuantity(BigInt(data.delayedTasks.length) * 10_000n),
        tyLePhanVan: data.progress ? data.progress.tongHop.tyLeThucTePhanVan : null,
        giaTriVatTu: null,
        ghiChu: data.progress
          ? `Kế hoạch ${(data.progress.tongHop.tyLeKeHoachPhanVan / 100).toFixed(2)}%, thực tế ${(data.progress.tongHop.tyLeThucTePhanVan / 100).toFixed(2)}%, chênh lệch ${(data.progress.tongHop.chenhLechPhanVan / 100).toFixed(2)} điểm %; ${data.delayedTasks.length} việc chậm.`
          : 'Dự án chưa có bản tiến độ đang dùng.',
      },
      data.progress ? ['thucHien'] : [],
    );

    // 3. Nghiệm thu trong tuần
    const K3 = '3. Nghiệm thu trong tuần';
    pushRow(
      'nghiem-thu:tong',
      K3,
      {
        khoi: K3,
        chiTieu: 'Biên bản nghiệm thu trong tuần',
        donVi: 'biên bản',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.acceptances.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Đã ký: ${data.blocks.nghiemThu.daKy}; Đạt: ${data.blocks.nghiemThu.dat}; Đạt có ĐK: ${data.blocks.nghiemThu.datCoDieuKien}; Không đạt: ${data.blocks.nghiemThu.khongDat}.`,
      },
      ['thucHien'],
    );

    // 4. Đề trình – Hỏi đáp – Tồn tại
    const K4 = '4. Đề trình – Hỏi đáp – Tồn tại';
    pushRow(
      'm10:de-trinh',
      K4,
      {
        khoi: K4,
        chiTieu: 'Đề trình hồ sơ đang mở',
        donVi: 'phiếu',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.submittals.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Quá hạn: ${data.overdueSubmittals.length}.`,
      },
      ['thucHien'],
    );
    pushRow(
      'm10:hoi-dap',
      K4,
      {
        khoi: K4,
        chiTieu: 'Hỏi đáp kỹ thuật đang mở',
        donVi: 'phiếu',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.rfis.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Quá hạn: ${data.overdueRfis.length}.`,
      },
      ['thucHien'],
    );
    pushRow(
      'm10:ton-tai',
      K4,
      {
        khoi: K4,
        chiTieu: 'Tồn tại hiện trường đang mở',
        donVi: 'tồn tại',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.siteIssues.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Quá hạn: ${data.overdueIssues.length}.`,
      },
      ['thucHien'],
    );

    // 5. Sự việc và lệnh dừng
    const K5 = '5. Sự việc và lệnh dừng';
    pushRow(
      'm2:su-viec',
      K5,
      {
        khoi: K5,
        chiTieu: 'Sự việc ghi nhận trong nhật ký tuần',
        donVi: 'sự việc',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.incidents.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: data.incidents.length ? data.incidents.slice(0, 3).map((i) => i.moTa).join('; ') : 'Không có sự việc phát sinh.',
      },
      ['thucHien'],
    );
    pushRow(
      'm2:lenh-dung',
      K5,
      {
        khoi: K5,
        chiTieu: 'Lệnh dừng thi công (PL-08)',
        donVi: 'lệnh',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.stopOrders.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Đang dừng: ${data.activeStopOrders.length}/${data.stopOrders.length}.`,
      },
      ['thucHien'],
    );

    // 6. An toàn
    const K6 = '6. An toàn';
    pushRow(
      'an-toan:tong',
      K6,
      {
        khoi: K6,
        chiTieu: 'Họp đầu ca & sự cố an toàn',
        donVi: '',
        keHoach: null,
        thucHien: null,
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: data.blocks.anToan.ghiChu,
      },
      [],
    );

    // 7. Vật tư nhập chính
    const K7 = '7. Vật tư nhập chính';
    if (data.receiptAggs.length === 0) {
      pushRow(
        'vat-tu:tong',
        K7,
        {
          khoi: K7,
          chiTieu: 'Vật tư nhập kho trong tuần',
          donVi: 'phiếu',
          keHoach: null,
          thucHien: formatQuantity(0n),
          tyLePhanVan: null,
          giaTriVatTu: data.showStockPrice ? 0n : null,
          ghiChu: data.blocks.vatTuNhapChinh.ghiChu ?? 'Không có phiếu nhập kho đã ghi sổ trong tuần.',
        },
        [],
      );
    } else {
      for (const agg of data.receiptAggs.slice(0, 30)) {
        const m = data.materials.get(agg.materialId);
        pushRow(
          `vat-tu:${agg.materialId}`,
          K7,
          {
            khoi: K7,
            chiTieu: m ? `${m.code} – ${m.name}` : agg.materialId,
            donVi: m?.unit ?? '',
            keHoach: null,
            thucHien: formatQuantity(agg.quantity),
            tyLePhanVan: null,
            giaTriVatTu: data.showStockPrice ? agg.value : null,
            ghiChu: `${agg.voucherIds.length} phiếu nhập kho đã ghi sổ.`,
          },
          data.showStockPrice ? ['thucHien', 'giaTriVatTu'] : ['thucHien'],
        );
      }
    }

    // 8. Ảnh tiêu biểu
    const K8 = '8. Ảnh tiêu biểu';
    pushRow(
      'anh:tong',
      K8,
      {
        khoi: K8,
        chiTieu: 'Ảnh nhật ký trong tuần',
        donVi: 'ảnh',
        keHoach: null,
        thucHien: formatQuantity(BigInt(data.photos.length) * 10_000n),
        tyLePhanVan: null,
        giaTriVatTu: null,
        ghiChu: `Đã chọn tiêu biểu: ${data.blocks.anhTieuBieu.soAnhDaChon}/${data.photos.length} ảnh.`,
      },
      ['thucHien'],
    );

    // 9. Kế hoạch tuần tới
    const K9 = '9. Kế hoạch tuần tới';
    if (data.nextWeekLines.length === 0) {
      pushRow(
        'tuan-toi:tong',
        K9,
        {
          khoi: K9,
          chiTieu: `Kế hoạch tuần ${data.nextWeek.periodKey} (${formatVnDate(data.nextWeek.from)} – ${formatVnDate(data.nextWeek.to)})`,
          donVi: '',
          keHoach: null,
          thucHien: null,
          tyLePhanVan: null,
          giaTriVatTu: null,
          ghiChu: data.blocks.keHoachTuanToi.ghiChu ?? 'Chưa có kế hoạch tuần tới.',
        },
        [],
      );
    } else {
      data.nextWeekLines.forEach((l, idx) => {
        pushRow(
          `tuan-toi:${idx}`,
          K9,
          {
            khoi: K9,
            chiTieu: `${l.tenHangMuc} — ${l.noiDung}`,
            donVi: l.donVi ?? '',
            keHoach: formatQuantity(l.khoiLuongKeHoach),
            thucHien: null,
            tyLePhanVan: null,
            giaTriVatTu: null,
            ghiChu: data.nextWeekSource === 'KE_HOACH_TUAN_DA_GIAO' ? 'Theo kế hoạch tuần đã giao' : 'Sinh từ bản tiến độ đang dùng',
          },
          [],
        );
      });
    }

    const tong: Record<string, string | number | bigint | null> = {};
    if (data.showStockPrice) {
      tong.giaTriVatTu = data.totalReceiptValue;
    }

    const ghiChu: string[] = [
      'PL-71 (CHUA-DOI-CHIEU): mẫu báo cáo tuần nội bộ, không khẳng định đúng biểu mẫu quy định của cơ quan hay hợp đồng cụ thể.',
    ];
    if (!data.showStockPrice) {
      ghiChu.push('Giá trị vật tư nhập đã được che vì tài khoản không có quyền xem giá kho (KHO_XEM_GIA).');
    }

    return {
      maBaoCao: WEEKLY_PROJECT_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: normalizedParams,
      nhanThamSo: `Dự án ${data.project.code} – ${data.project.name}; Tuần ${params.week.periodKey} (${formatVnDate(params.week.from)} – ${formatVnDate(params.week.to)})`,
      projectId: params.projectId,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: visibleColumns,
      daCheCot,
      quyenCotDaMo,
      dong,
      tong,
      ghiChu,
      khoi: data.blocks as unknown as Record<string, unknown>,
    };
  },

  async nguonO(
    ctx: ReportRunContext,
    rawParams: Record<string, unknown>,
    dongKey: string,
    cot: string,
  ): Promise<ReportSourceResult> {
    const params = parseParams(rawParams);
    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) {
      throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    }

    const data = await collectWeeklyProjectData(ctx, params);
    if (colDef.quyenXem === 'KHO_XEM_GIA' && !data.showStockPrice) {
      throw new BadRequestException('Bạn không có quyền xem nguồn của cột giá trị vật tư (cần quyền KHO_XEM_GIA).');
    }

    const banGhi: ReportSourceRecord[] = [];
    let tongSoLuong: string | null = null;
    let tongGiaTri: bigint | null = null;

    if (dongKey.startsWith('ket-qua:')) {
      const idxRaw = dongKey.slice('ket-qua:'.length);
      const diaryById = new Map(data.diaries.map((d) => [d.id, d]));
      const targetDiaryIds =
        idxRaw === 'tong'
          ? data.diaries.map((d) => d.id)
          : (data.weeklyWorkRows[Number(idxRaw)]?.diaryIds ?? []);
      for (const did of targetDiaryIds) {
        const d = diaryById.get(did);
        if (!d) continue;
        banGhi.push({
          id: d.id,
          loai: 'NHAT_KY',
          loaiChiTiet: d.status,
          soHieu: `NK-${iso(d.date)}`,
          ngay: iso(d.date),
          dienGiai: `Nhật ký thi công ngày ${formatVnDate(iso(d.date))}`,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `nhat-ky/${d.id}`,
          ghiChu: null,
        });
      }
      if (idxRaw !== 'tong' && data.weeklyWorkRows[Number(idxRaw)]) {
        tongSoLuong = formatQuantity(data.weeklyWorkRows[Number(idxRaw)].thucHien);
      }
    } else if (dongKey === 'tien-do:tong') {
      for (const t of data.delayedTasks) {
        banGhi.push({
          id: t.id,
          loai: 'CONG_VIEC_TIEN_DO',
          loaiChiTiet: t.mucCham,
          soHieu: t.ma,
          ngay: iso(t.ketThuc),
          dienGiai: `${t.ten} (TT ${(t.tyLeThucTePhanVan / 100).toFixed(1)}% / KH ${(t.tyLeKeHoachPhanVan / 100).toFixed(1)}%)`,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `du-an/${params.projectId}/tien-do`,
          ghiChu: t.quaHan ? 'Quá hạn' : null,
        });
      }
    } else if (dongKey === 'nghiem-thu:tong') {
      for (const a of data.acceptances) {
        banGhi.push({
          id: a.id,
          loai: 'BIEN_BAN_NGHIEM_THU',
          loaiChiTiet: a.type,
          soHieu: a.number,
          ngay: iso(a.date),
          dienGiai: `Trạng thái: ${a.status}${a.conclusion ? ` — Kết luận: ${a.conclusion}` : ''}`,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `nghiem-thu/${a.id}`,
          ghiChu: null,
        });
      }
    } else if (dongKey === 'm10:de-trinh') {
      for (const s of data.submittals) {
        const due = s.rounds[0]?.dueDate;
        banGhi.push({
          id: s.id,
          loai: 'DE_TRINH',
          loaiChiTiet: s.status,
          soHieu: s.number,
          ngay: due ? iso(due) : iso(s.createdAt),
          dienGiai: s.title,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `du-an/${params.projectId}/hien-truong/de-trinh/${s.id}`,
          ghiChu: due && iso(due) < params.week.to && s.status === 'CHO_TRA_LOI' ? 'Quá hạn trả lời' : null,
        });
      }
    } else if (dongKey === 'm10:hoi-dap') {
      for (const r of data.rfis) {
        banGhi.push({
          id: r.id,
          loai: 'HOI_DAP',
          loaiChiTiet: r.status,
          soHieu: r.number,
          ngay: iso(r.dueDate),
          dienGiai: r.subject,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `du-an/${params.projectId}/hien-truong/hoi-dap/${r.id}`,
          ghiChu: iso(r.dueDate) < params.week.to && r.status === 'CHO_TRA_LOI' ? 'Quá hạn trả lời' : null,
        });
      }
    } else if (dongKey === 'm10:ton-tai') {
      for (const i of data.siteIssues) {
        banGhi.push({
          id: i.id,
          loai: 'TON_TAI',
          loaiChiTiet: i.status,
          soHieu: i.number,
          ngay: iso(i.dueDate),
          dienGiai: i.title,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `du-an/${params.projectId}/hien-truong/ton-tai/${i.id}`,
          ghiChu: iso(i.dueDate) < params.week.to ? 'Quá hạn khắc phục' : null,
        });
      }
    } else if (dongKey === 'm2:su-viec') {
      for (const inc of data.incidents) {
        banGhi.push({
          id: inc.diaryId,
          loai: 'NHAT_KY',
          loaiChiTiet: inc.loai,
          soHieu: `NK-${inc.ngay}`,
          ngay: inc.ngay,
          dienGiai: `[${inc.mucDo}] ${inc.moTa}`,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `nhat-ky/${inc.diaryId}`,
          ghiChu: null,
        });
      }
    } else if (dongKey === 'm2:lenh-dung') {
      for (const o of data.stopOrders) {
        banGhi.push({
          id: o.id,
          loai: 'LENH_DUNG',
          loaiChiTiet: o.status,
          soHieu: `LD-${iso(o.issuedAt)}`,
          ngay: iso(o.issuedAt),
          dienGiai: o.reason,
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `du-an/${params.projectId}/nhat-ky`,
          ghiChu: o.status === 'DANG_DUNG' ? 'Đang dừng thi công (PL-08)' : 'Đã cho thi công lại',
        });
      }
    } else if (dongKey.startsWith('vat-tu:')) {
      const materialId = dongKey.slice('vat-tu:'.length);
      let sumQ = 0n;
      let sumV = 0n;
      for (const v of data.receiptVouchers) {
        const lines = v.lines.filter((l) => l.materialId === materialId);
        if (!lines.length) continue;
        const q = lines.reduce((acc, l) => acc + scaled(l.quantity), 0n);
        const val = lines.reduce((acc, l) => acc + (l.value ?? 0n), 0n);
        sumQ += q;
        sumV += val;
        banGhi.push({
          id: data.canViewStock ? v.id : null,
          loai: 'PHIEU_KHO',
          loaiChiTiet: v.kind,
          soHieu: v.number,
          ngay: iso(v.date),
          dienGiai: 'Phiếu nhập kho đã ghi sổ',
          soLuong: formatQuantity(q),
          giaTri: data.showStockPrice ? val : null,
          duocMo: data.canViewStock,
          duongDan: data.canViewStock ? `phieu-kho/${v.id}` : null,
          ghiChu: null,
        });
      }
      tongSoLuong = formatQuantity(sumQ);
      tongGiaTri = data.showStockPrice ? sumV : null;
    } else if (dongKey === 'anh:tong') {
      for (const p of data.photos) {
        banGhi.push({
          id: p.nhatKyId,
          loai: 'ANH_NHAT_KY',
          loaiChiTiet: p.duocChon ? 'DA_CHON' : 'TRONG_TUAN',
          soHieu: p.tenTep,
          ngay: p.ngayNhatKy,
          dienGiai: p.duocChon ? 'Ảnh tiêu biểu đã chọn' : 'Ảnh đính kèm nhật ký trong tuần',
          soLuong: null,
          giaTri: null,
          duocMo: true,
          duongDan: `nhat-ky/${p.nhatKyId}`,
          ghiChu: null,
        });
      }
    } else {
      throw new BadRequestException(`Không tìm thấy dòng nguồn "${dongKey}" trong báo cáo tuần của dự án.`);
    }

    return {
      maBaoCao: WEEKLY_PROJECT_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: banGhi.length,
      tongSoLuong,
      tongGiaTri,
      banGhi,
    };
  },
};
