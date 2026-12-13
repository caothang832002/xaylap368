// TQ-3 (docs/58 mục D.2): API tổng quan bổ sung — chỉ đọc. Mỗi số lấy từ hàm đã có của phân hệ (không thêm công thức).
// Lưới nhật ký, điểm chú ý, xếp hạng, tỷ lệ đề nghị/sản lượng, dòng tiền 12 tháng + 3 tháng dự báo, chuỗi giá trị,
// nhãn "chưa đủ dữ liệu chi phí", các ô số mới. Màn hình bốn thẻ là việc TQ-5.
//
// Cột giai đoạn (M26-3, docs/58 mục C.2) là `phaseCode`. Lưới vẫn liệt kê mọi dự án người xem được thấy, kể cả dự án
// chưa gán giai đoạn. Chỉ khi gọi kèm `giaiDoan` thì lọc đúng mã đó. Báo cáo tuần (M25-4) sẽ chọn giai đoạn thi công
// bằng CONSTRUCTION_PHASE_CODE trong src/projects/setup.ts; việc đó chưa làm ở đây.
// Lệnh dừng toàn dự án làm các ngày trong thời gian dừng thành NGAY_NGHI, dự án vẫn nằm trên lưới.
// Nhắc nhật ký thiếu chỉ ghi khi gọi API này (một lần cho mỗi chỉ huy trưởng của dự án). Không đưa vào bảng nhắc chung:
// hầu hết dự án giả lập không có nhật ký, quét toàn bộ sẽ nhắc nhầm hàng loạt.
// Lãi gộp khi đủ dữ liệu = sản lượng nghiệm thu trong tháng (phần 368, M3) − tổng sổ chi phí trong tháng (M12).
// M21 chưa có hàm lãi; khi có thì thay chỗ này bằng hàm đó. Không tách thuế (CHUA-DOI-CHIEU — chưa có thiết lập doanh thu).
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { unitFilterProjects } from '../access/region-scope.js';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { can, type UserContext } from '../access/user-context.js';
import { loadLedger } from '../cashflow/cashflow-queries.js';
import { ownShare } from '../cashflow/debt-calc.js';
import { cashflowConfig, contractDebt, jvMembersOf } from '../cashflow/debt-queries.js';
import type { ForecastInput } from '../cashflow/forecast.js';
import { AWAITING_DECISION_STATUSES, PAYABLE_CHANGE_STATUSES } from '../changes/changes-calc.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { pickEffectiveVersion, today } from '../contracts/versioning.js';
import { costDataCompleteness, type CostCompleteness } from '../cost/cost-completeness.js';
import { loadCostReport } from '../cost/cost-report-queries.js';
import { activeScheduleProgress } from '../cost/progress-cost.js';
import { reminderKey } from '../deadlines/deadlines-calc.js';
import { confirmedWorkLines } from '../diary/diary-queries.js';
import { selfShare } from '../jv/joint-venture.js';
import { lineAmount, roundingRuleOf, type Money } from '../money/money.js';
import { loadSummaries } from '../payments/payment-summary-queries.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { reminderThresholds } from '../reminders/reminder-center.service.js';
import { daysBetween, reminderLevel } from '../reminders/reminders.js';
import { isWorkday } from '../schedule/schedule-calc.js';
import { projectCalendar } from '../schedule/schedule-queries.js';
import { phaseCodeWhere } from '../projects/setup-queries.js';
import { outstandingAdvance } from './overview-calc.js';
import { ATTENTION_FLAGS, FLAG_LABELS, overviewConfig, type AttentionFlag, type OutputMeasure, type OverviewConfig } from './overview-config.js';
import {
  addDays, attentionScore, buildCashSeries, diaryCellStatus, fullStopCovers, isoDate, missingDiaryStreak, monthKeyOf, monthRange, rankByAmount,
  RATIO_MEANING, requestToOutputRatio, type DiaryCellStatus,
} from './overview-supplement-calc.js';

const SENT_PERIOD_STATUSES = new Set(['DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT']);
const OVERVIEW_CONCURRENCY = 4;

const QueryInput = z.object({
  ngay: zDate.optional(),
  soNgay: z.enum(['7', '14', '30']).optional(),
  duAnId: zUuid.optional(),
});

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

function sumVisible(values: readonly (Money | null)[]): Money | null {
  const visible = values.filter((value): value is Money => value !== null);
  if (!visible.length) return null;
  return visible.reduce((sum, value) => sum + value, 0n);
}

interface PartnerMoney {
  doiTacId: string;
  /** Có khi dòng là một hợp đồng giao thầu; bỏ khi đã gộp theo đối tác. */
  hopDongId?: string;
  /** Dự án của dòng, để màn hình bấm ra công nợ đúng dự án khi đối tác chỉ có ở một dự án. */
  duAnId: string;
  giaTri: Money;
  daThucHien: Money;
  daTra: Money | null;
}

interface ProjectFacts {
  duAnId: string;
  ma: string;
  ten: string;
  seesCash: boolean;
  seesCost: boolean;
  giaTriHopDong368: Money;
  phatSinh: Money;
  conPhaiThu368: Money | null;
  phaiThuQuaHan368: Money | null;
  conPhaiTra: Money | null;
  phaiTraQuaHan: Money | null;
  tuSo: Money;
  mauSo: Money | null;
  sanLuongNhatKy: Money;
  sanLuongNhatKyThang: Money;
  sanLuongNghiemThuThang: Money | null;
  daNghiemThu: Money | null;
  daXuatHoaDon: Money | null;
  daThu: Money | null;
  tamUngChuaThuHoi: Money;
  chamDo: boolean;
  flags: Partial<Record<AttentionFlag, boolean>>;
  available: AttentionFlag[];
  cells: { ngay: Date; trangThai: DiaryCellStatus }[];
  streak: number;
  warn: boolean;
  completeness: CostCompleteness | null;
  lai: Money | null;
  thauPhu: PartnerMoney[] | null;
  nhaCungCap: PartnerMoney[] | null;
  /** Hợp đồng được cộng vào sổ quỹ (đã có quyền xem giá). */
  cashContractIds: string[];
  /** Hợp đồng nhận thầu — phần đã thu của chuỗi giá trị. */
  thuContractIds: string[];
  forecast: ForecastInput[];
}

function flagView(flags: readonly AttentionFlag[]) {
  return flags.map((ma) => ({ ma, ten: FLAG_LABELS[ma] }));
}

function mergePartners(groups: readonly (readonly PartnerMoney[])[]): { doiTacId: string; giaTri: Money; daThucHien: Money; daTra: Money | null; duAnIds: string[] }[] {
  const byId = new Map<string, { doiTacId: string; giaTri: Money; daThucHien: Money; daTra: Money | null; duAnIds: Set<string> }>();
  for (const group of groups) {
    for (const row of group) {
      const current = byId.get(row.doiTacId) ?? { doiTacId: row.doiTacId, giaTri: 0n, daThucHien: 0n, daTra: 0n, duAnIds: new Set<string>() };
      current.giaTri += row.giaTri;
      current.daThucHien += row.daThucHien;
      if (row.daTra === null || current.daTra === null) current.daTra = null;
      else current.daTra += row.daTra;
      current.duAnIds.add(row.duAnId);
      byId.set(row.doiTacId, current);
    }
  }
  return [...byId.values()]
    .map((row) => ({ doiTacId: row.doiTacId, giaTri: row.giaTri, daThucHien: row.daThucHien, daTra: row.daTra, duAnIds: [...row.duAnIds].sort() }))
    .sort((a, b) => (a.giaTri === b.giaTri ? a.doiTacId.localeCompare(b.doiTacId) : a.giaTri > b.giaTri ? -1 : 1));
}

/** Giá trị đề nghị trước thu hồi và giữ lại = giá trị sau thuế − khấu trừ khác (M4: đề nghị = gross − thu hồi − giữ lại − khấu trừ khác). */
function proposedBeforeRecovery(summary: { gross: Money; otherDeductions: Money }): Money {
  return summary.gross - summary.otherDeductions;
}

export async function buildOverviewSupplement(prisma: PrismaService, me: UserContext, raw: { ngay?: string; soNgay?: string; duAnId?: string; giaiDoan?: string; khuVucId?: string; doiId?: string }) {
  const input = parseInput(QueryInput, { ngay: raw.ngay, soNgay: raw.soNgay, duAnId: raw.duAnId });
  const at = input.ngay ?? today();
  const soNgay = Number(input.soNgay ?? '7');
  const config = await overviewConfig(prisma);
  const scoped = prisma.forUser(me);
  const phase = await phaseCodeWhere(prisma, raw.giaiDoan);
  // Issue #52 mục 02 (M32-4 docs/67 mục 6.6): cùng bộ lọc Khu vực, Đội với GET /tong-quan để số bổ sung khớp tập dự án đang xem.
  const unitFilter = await unitFilterProjects(prisma, raw.khuVucId, raw.doiId);
  if (unitFilter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
  let projects = await scoped.project.findMany({ where: unitFilter.ids ? { AND: [phase, { id: { in: [...unitFilter.ids] } }] } : phase, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
  if (input.duAnId) {
    projects = projects.filter((project) => project.id === input.duAnId);
    if (!projects.length) throw new NotFoundException('Không tìm thấy dự án.');
  }

  const ids = projects.map((project) => project.id);
  const from = addDays(at, -(soNgay - 1));
  const monthStart = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0));
  const [diaries, stops, flowConfig, thresholds] = await Promise.all([
    ids.length ? scoped.siteDiary.findMany({ where: { projectId: { in: ids }, date: { gte: from, lte: at }, correctsDiaryId: null }, select: { projectId: true, date: true, status: true } }) : Promise.resolve([]),
    ids.length ? scoped.stopWorkOrder.findMany({ where: { projectId: { in: ids }, wbsNodeId: null }, select: { projectId: true, issuedAt: true, resumedAt: true } }) : Promise.resolve([]),
    cashflowConfig(prisma),
    reminderThresholds(prisma),
  ]);

  const diaryMap = new Map<string, string[]>();
  for (const diary of diaries) {
    const key = `${diary.projectId}|${isoDate(diary.date)}`;
    diaryMap.set(key, [...(diaryMap.get(key) ?? []), diary.status]);
  }
  const stopsByProject = new Map<string, { issuedAt: Date; resumedAt: Date | null }[]>();
  for (const stop of stops) stopsByProject.set(stop.projectId, [...(stopsByProject.get(stop.projectId) ?? []), stop]);
  const days = Array.from({ length: soNgay }, (_, index) => addDays(from, index));
  const out = outputContextFor(me);

  const facts = await mapLimited(projects, OVERVIEW_CONCURRENCY, (project) => projectFacts(prisma, scoped, me, out, project, {
    at, config, cashflow: flowConfig, thresholds, days, diaryMap, stops: stopsByProject.get(project.id) ?? [], monthStart, monthEnd,
  }));

  await remindMissingDiaries(prisma, facts.filter((fact) => fact.warn), at);
  const dongTien = facts.some((fact) => fact.seesCash) ? await cashFlow(scoped, facts, at) : null;
  const names = await partnerNames(prisma, facts);
  return assemble(facts, { at, soNgay, from, config, names, dongTien, month: monthKeyOf(at) });
}

async function partnerNames(prisma: PrismaService, facts: readonly ProjectFacts[]): Promise<Map<string, string>> {
  const ids = [...new Set(facts.flatMap((fact) => [...(fact.thauPhu ?? []), ...(fact.nhaCungCap ?? [])].map((row) => row.doiTacId)))];
  if (!ids.length) return new Map();
  const partners = await prisma.partner.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(partners.map((partner) => [partner.id, partner.name]));
}

/** Ghi nhắc một lần. Khóa ổn định theo dự án nên lần mở sau không tạo thêm dòng. */
async function remindMissingDiaries(prisma: PrismaService, warned: readonly ProjectFacts[], at: Date) {
  if (!warned.length) return;
  const chiefs = await prisma.roleAssignment.findMany({
    where: { role: 'CHI_HUY_TRUONG', projectId: { in: warned.map((fact) => fact.duAnId) }, user: { active: true, external: false } },
    select: { userId: true, projectId: true },
  });
  const byProject = new Map(warned.map((fact) => [fact.duAnId, fact]));
  const data = chiefs.flatMap((chief) => {
    if (!chief.projectId) return [];
    const project = byProject.get(chief.projectId);
    if (!project) return [];
    return [{
      userId: chief.userId,
      projectId: chief.projectId,
      key: reminderKey('NHAT_KY', `thieu-${chief.projectId}`, { kind: 'QUA_HAN' as const }),
      kind: 'NHAT_KY',
      entityId: chief.projectId,
      message: `Dự án ${project.ma} thiếu nhật ký ${project.streak} ngày làm việc liên tiếp.`,
      dueDate: at,
      level: 'QUA_HAN',
      channels: ['UNG_DUNG'],
    }];
  });
  if (data.length) await prisma.reminderNotification.createMany({ data, skipDuplicates: true });
}

interface FactContext {
  at: Date;
  config: OverviewConfig;
  cashflow: Awaited<ReturnType<typeof cashflowConfig>>;
  thresholds: number[];
  days: Date[];
  diaryMap: Map<string, string[]>;
  stops: { issuedAt: Date; resumedAt: Date | null }[];
  monthStart: Date;
  monthEnd: Date;
}

async function projectFacts(
  prisma: PrismaService,
  scoped: ScopedPrisma,
  me: UserContext,
  out: ReturnType<typeof outputContextFor>,
  project: { id: string; code: string; name: string },
  ctx: FactContext,
): Promise<ProjectFacts> {
  const seesCash = can(me, 'DONG_TIEN_XEM', project.id);
  const seesCost = can(me, 'CHI_PHI_XEM', project.id);
  const { calendar } = await projectCalendar(prisma, scoped, project.id);
  const cells = ctx.days.map((day) => ({
    ngay: day,
    trangThai: diaryCellStatus({
      ngayNghi: !isWorkday(calendar, day) || fullStopCovers(ctx.stops, day),
      trangThaiGoc: ctx.diaryMap.get(`${project.id}|${isoDate(day)}`) ?? [],
    }),
  }));
  const streak = missingDiaryStreak(cells.map((cell) => cell.trangThai), ctx.config.nguongThieuNhatKy);

  const contracts = await scoped.contract.findMany({ where: { projectId: project.id } });
  let giaTriHopDong368 = 0n;
  let tuSo = 0n;
  let mauSo: Money | null = seesCash || ctx.config.thuocDoSanLuong !== 'NGHIEM_THU' ? 0n : null;
  let sanLuongNhatKy = 0n;
  let sanLuongNhatKyThang = 0n;
  let sanLuongNghiemThuThang: Money | null = seesCash ? 0n : null;
  let daNghiemThu: Money | null = seesCash ? 0n : null;
  let daXuatHoaDon: Money | null = seesCash ? 0n : null;
  let tamUngChuaThuHoi = 0n;
  let conPhaiThu368: Money | null = seesCash ? 0n : null;
  let phaiThuQuaHan368: Money | null = seesCash ? 0n : null;
  let conPhaiTra: Money | null = seesCash ? 0n : null;
  let phaiTraQuaHan: Money | null = seesCash ? 0n : null;
  let chotAmount = 0n;
  let hiddenSubs = 0;
  const cashContractIds: string[] = [];
  const thuContractIds: string[] = [];
  const forecast: ForecastInput[] = [];
  const thauPhu: PartnerMoney[] = [];

  for (const contract of contracts) {
    const advances = await scoped.advance.findMany({ where: { contractId: contract.id }, include: { disbursements: { select: { amount: true, status: true } }, recoveries: { select: { amount: true } } } });
    const advanceBalance = advances.reduce((sum, advance) => sum + outstandingAdvance(advance), 0n);
    if (!canSeeContractPriceTotals(out, contract)) {
      hiddenSubs += 1;
      continue;
    }
    if (contract.direction === 'GIAO_THAU') {
      const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
      const value = pickEffectiveVersion(versions, ctx.at)?.value ?? contract.value;
      const performed = await scoped.acceptanceEvent.aggregate({ where: { contractId: contract.id, supersededAt: null, acceptedDate: { lte: ctx.at } }, _sum: { amount: true } });
      thauPhu.push({ doiTacId: contract.partyBId, hopDongId: contract.id, duAnId: project.id, giaTri: value, daThucHien: performed._sum.amount ?? 0n, daTra: seesCash ? 0n : null });
      if (seesCash) {
        cashContractIds.push(contract.id);
        const debt = await contractDebt(scoped, prisma, contract, ctx.cashflow, ctx.at);
        conPhaiTra! += debt.phan368.conLai;
        phaiTraQuaHan! += debt.phan368.quaHan;
        for (const item of debt.khoan) if (item.conLai > 0n) forecast.push({ loai: 'CHI', hanThanhToan: item.hanThanhToan, soTien: item.conLai });
      }
      continue;
    }

    const members = await jvMembersOf(scoped, contract.id);
    const partyB = await prisma.partner.findUnique({ where: { id: contract.partyBId }, select: { isInternal: true } });
    const share = { direction: 'NHAN_THAU' as const, partyBIsInternal: partyB?.isInternal ?? false, members };
    const own = (amount: Money) => ownShare(amount, share, null);
    const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
    giaTriHopDong368 += selfShare(pickEffectiveVersion(versions, ctx.at)?.value ?? contract.value, members, share.partyBIsInternal);
    tamUngChuaThuHoi += own(advanceBalance);

    const diary = await diaryAmounts(scoped, contract, ctx.at, ctx.monthStart);
    sanLuongNhatKy += own(diary.luyKe);
    sanLuongNhatKyThang += own(diary.thang);

    const events = await scoped.acceptanceEvent.findMany({
      where: { contractId: contract.id, supersededAt: null, acceptedDate: { lte: ctx.at } },
      select: { amount: true, acceptedDate: true },
    });
    const accepted = events.reduce((sum, event) => sum + event.amount, 0n);
    const acceptedMonth = events.filter((event) => event.acceptedDate >= ctx.monthStart).reduce((sum, event) => sum + event.amount, 0n);
    if (seesCash) {
      daNghiemThu! += own(accepted);
      sanLuongNghiemThuThang! += own(acceptedMonth);
      cashContractIds.push(contract.id);
      thuContractIds.push(contract.id);
      const book = await loadLedger(scoped, contract.id);
      daXuatHoaDon! += own([...book.effective.values()].filter((invoice) => invoice.live).reduce((sum, invoice) => sum + invoice.total, 0n));
      const debt = await contractDebt(scoped, prisma, contract, ctx.cashflow, ctx.at);
      conPhaiThu368! += debt.phan368.conLai;
      phaiThuQuaHan368! += debt.phan368.quaHan;
      for (const item of debt.khoan) if (item.conLai368 > 0n) forecast.push({ loai: 'THU', hanThanhToan: item.hanThanhToan, soTien: item.conLai368 });
    }

    const periods = await scoped.paymentPeriod.findMany({
      where: { contractId: contract.id, status: { not: 'HUY' } },
      select: { id: true, status: true, proposedAmount: true, acceptedAmount: true },
    });
    const sent = periods.filter((period) => SENT_PERIOD_STATUSES.has(period.status));
    if (sent.length) {
      const summaries = await loadSummaries(scoped, contract);
      for (const period of sent) {
        const summary = summaries.get(period.id);
        if (summary) tuSo += own(proposedBeforeRecovery(summary));
      }
    }
    for (const period of periods) if (period.status === 'DA_CHOT') chotAmount += own(period.acceptedAmount ?? period.proposedAmount ?? 0n);
    if (mauSo !== null && ctx.config.thuocDoSanLuong === 'NGHIEM_THU') mauSo += own(accepted);
    if (mauSo !== null && ctx.config.thuocDoSanLuong === 'NHAT_KY_XAC_NHAN') mauSo += own(diary.luyKe);
  }
  if (mauSo !== null && ctx.config.thuocDoSanLuong === 'THANH_TOAN_CHOT') mauSo = chotAmount;
  if (hiddenSubs > 0) {
    conPhaiTra = null;
    phaiTraQuaHan = null;
  }

  const changes = await scoped.contractChange.findMany({
    where: { projectId: project.id, isSubcontract: false },
    select: { status: true, proposedAmount: true, approvedAmount: true, submittedAt: true, sentAt: true, createdAt: true },
  });
  let phatSinh = 0n;
  let waitingTooLong = false;
  for (const change of changes) {
    if ((PAYABLE_CHANGE_STATUSES as readonly string[]).includes(change.status)) phatSinh += change.approvedAmount ?? change.proposedAmount;
    if ((AWAITING_DECISION_STATUSES as readonly string[]).includes(change.status)) {
      phatSinh += change.proposedAmount;
      const since = change.submittedAt ?? change.sentAt ?? change.createdAt;
      if (daysBetween(since, ctx.at) > ctx.config.soNgayChoThayDoi) waitingTooLong = true;
    }
  }

  const guarantees = await scoped.guarantee.findMany({ where: { projectId: project.id, status: 'HIEU_LUC' }, select: { expiryDate: true } });
  const baoLanhQuaHan = guarantees.some((guarantee) => reminderLevel(guarantee.expiryDate, ctx.at, ctx.thresholds)?.kind === 'QUA_HAN');
  const progress = await activeScheduleProgress(prisma, scoped, project.id, ctx.at);
  let chiPhiDo = false;
  if (seesCost) {
    const report = await loadCostReport(prisma, scoped, project.id, ctx.at, can(me, 'XEM_DON_GIA_GIAO_THAU', project.id));
    chiPhiDo = report.report.tongHop.muc === 'DO';
  }
  const available = ATTENTION_FLAGS.filter((flag) => (flag === 'noPhaiThuQuaHan' ? seesCash : flag === 'chiPhiVuotDo' ? seesCost : true));
  const completeness = seesCost ? await costDataCompleteness(prisma, scoped, project.id, monthKeyOf(ctx.at)) : null;
  let lai: Money | null = null;
  if (seesCost && seesCash && completeness?.du && sanLuongNghiemThuThang !== null) {
    const costSum = await scoped.costEntry.aggregate({ where: { projectId: project.id, entryDate: { gte: ctx.monthStart, lte: ctx.monthEnd } }, _sum: { amount: true } });
    lai = sanLuongNghiemThuThang - (costSum._sum.amount ?? 0n);
  }
  const nhaCungCap = can(me, 'DON_MUA_XEM', project.id) || can(me, 'KHO_XEM_GIA', project.id) ? await supplierBars(scoped, project.id, ctx.at) : null;

  return {
    duAnId: project.id, ma: project.code, ten: project.name, seesCash, seesCost,
    giaTriHopDong368, phatSinh, conPhaiThu368, phaiThuQuaHan368, conPhaiTra, phaiTraQuaHan,
    tuSo, mauSo, sanLuongNhatKy, sanLuongNhatKyThang, sanLuongNghiemThuThang, daNghiemThu, daXuatHoaDon, daThu: seesCash ? 0n : null,
    tamUngChuaThuHoi, chamDo: (progress?.tongHop.soViecChamDo ?? 0) > 0,
    flags: {
      noPhaiThuQuaHan: (phaiThuQuaHan368 ?? 0n) > 0n,
      mocNguyCoTre: (progress?.tongHop.soMocNguyCoTre ?? 0) > 0,
      chamTienDoDo: (progress?.tongHop.soViecChamDo ?? 0) > 0,
      chiPhiVuotDo: chiPhiDo,
      baoLanhQuaHan,
      thayDoiChoQua30Ngay: waitingTooLong,
      nhatKyThieu: streak.canhBao,
    },
    available, cells, streak: streak.daiNhat, warn: streak.canhBao, completeness, lai,
    thauPhu: hiddenSubs > 0 ? null : thauPhu, nhaCungCap, cashContractIds, thuContractIds, forecast,
  };
}

async function diaryAmounts(
  scoped: ScopedPrisma,
  contract: { id: string; roundingMode: 'HALF_UP' | 'DOWN' | 'UP'; roundingUnit: bigint },
  at: Date,
  monthStart: Date,
) {
  const lines = await confirmedWorkLines(scoped, contract.id, at);
  const versions = await scoped.contractVersion.findMany({ where: { contractId: contract.id } });
  const current = pickEffectiveVersion(versions, at);
  if (!current) return { luyKe: 0n, thang: 0n };
  const boq = await scoped.boqLine.findMany({ where: { versionId: current.id }, select: { lineKey: true, unitPrice: true } });
  const price = new Map(boq.map((line) => [line.lineKey, line.unitPrice]));
  const rule = roundingRuleOf(contract);
  let luyKe = 0n;
  let thang = 0n;
  for (const line of lines) {
    const unitPrice = price.get(line.lineKey);
    if (unitPrice === undefined) continue;
    const amount = lineAmount(line.quantity, unitPrice, rule);
    luyKe += amount;
    if (line.date >= monthStart) thang += amount;
  }
  return { luyKe, thang };
}

async function supplierBars(scoped: ScopedPrisma, projectId: string, at: Date): Promise<PartnerMoney[]> {
  const [orders, invoices, payments] = await Promise.all([
    scoped.purchaseOrder.findMany({ where: { projectId, status: { in: ['DA_DUYET', 'DA_DONG'] }, date: { lte: at } }, select: { supplierId: true, total: true } }),
    scoped.supplierInvoice.findMany({ where: { projectId, status: 'DA_DUYET', date: { lte: at } }, select: { supplierId: true, totalAmount: true } }),
    scoped.supplierPayment.findMany({ where: { projectId, cancelledAt: null, date: { lte: at } }, select: { supplierId: true, amount: true } }),
  ]);
  const byId = new Map<string, PartnerMoney>();
  const touch = (id: string) => {
    const current = byId.get(id) ?? { doiTacId: id, duAnId: projectId, giaTri: 0n, daThucHien: 0n, daTra: 0n };
    byId.set(id, current);
    return current;
  };
  for (const order of orders) touch(order.supplierId).giaTri += order.total;
  for (const invoice of invoices) touch(invoice.supplierId).daThucHien += invoice.totalAmount;
  for (const payment of payments) touch(payment.supplierId).daTra = (touch(payment.supplierId).daTra ?? 0n) + payment.amount;
  return [...byId.values()];
}

async function cashFlow(scoped: ScopedPrisma, facts: readonly ProjectFacts[], at: Date) {
  const ids = [...new Set(facts.flatMap((fact) => fact.cashContractIds))];
  const entries = ids.length
    ? await scoped.cashEntry.findMany({ where: { contractId: { in: ids }, cancelledAt: null, date: { lte: at } }, select: { contractId: true, direction: true, date: true, amount: true } })
    : [];
  const byContract = new Map<string, { thu: Money; chi: Money }>();
  for (const entry of entries) {
    const cell = byContract.get(entry.contractId) ?? { thu: 0n, chi: 0n };
    if (entry.direction === 'THU') cell.thu += entry.amount;
    else cell.chi += entry.amount;
    byContract.set(entry.contractId, cell);
  }
  for (const fact of facts) {
    if (fact.daThu !== null) for (const id of fact.thuContractIds) fact.daThu += byContract.get(id)?.thu ?? 0n;
    for (const row of fact.thauPhu ?? []) {
      if (row.daTra === null || !row.hopDongId) continue;
      row.daTra += byContract.get(row.hopDongId)?.chi ?? 0n;
    }
  }

  const actualMonths = monthRange(at, -11, 12);
  const rangeStart = new Date(`${actualMonths[0]}-01T00:00:00.000Z`);
  const actual = new Map<string, { thu: Money; chi: Money }>();
  for (const entry of entries) {
    if (entry.date < rangeStart) continue;
    const key = monthKeyOf(entry.date);
    const cell = actual.get(key) ?? { thu: 0n, chi: 0n };
    if (entry.direction === 'THU') cell.thu += entry.amount;
    else cell.chi += entry.amount;
    actual.set(key, cell);
  }
  const thucTe = buildCashSeries(actualMonths, actual, 0n);
  const forecastMonths = monthRange(at, 1, 3);
  const forecastSet = new Set(forecastMonths);
  const forecast = new Map<string, { thu: Money; chi: Money }>();
  for (const item of facts.flatMap((fact) => fact.forecast)) {
    if (!item.hanThanhToan || item.hanThanhToan < at) continue;
    const key = monthKeyOf(item.hanThanhToan);
    if (!forecastSet.has(key)) continue;
    const cell = forecast.get(key) ?? { thu: 0n, chi: 0n };
    if (item.loai === 'THU') cell.thu += item.soTien;
    else cell.chi += item.soTien;
    forecast.set(key, cell);
  }
  return { thucTe, duBao: buildCashSeries(forecastMonths, forecast, thucTe.at(-1)?.luyKe ?? 0n) };
}

function ratioOf(tuSo: Money, mauSo: Money | null) {
  if (mauSo === null) return { tuSo, mauSo: null, tyLePhanVan: null as number | null, nhan: null as string | null };
  const ratio = requestToOutputRatio(tuSo, mauSo);
  return { tuSo, mauSo, tyLePhanVan: ratio.tyLePhanVan, nhan: ratio.nhan };
}

function assemble(
  facts: readonly ProjectFacts[],
  ctx: {
    at: Date;
    soNgay: number;
    from: Date;
    config: OverviewConfig;
    names: Map<string, string>;
    dongTien: { thucTe: ReturnType<typeof buildCashSeries>; duBao: ReturnType<typeof buildCashSeries> } | null;
    month: string;
  },
) {
  const scored = facts.map((fact) => ({ fact, score: attentionScore(fact.flags, ctx.config.chuY, fact.available) }));
  const watched = scored.filter((row) => row.score.diem > 0).sort((a, b) => b.score.diem - a.score.diem || a.fact.ma.localeCompare(b.fact.ma)).slice(0, ctx.config.soDuAnXepHang);
  const used = new Set<AttentionFlag>();
  const unused = new Set<AttentionFlag>(ATTENTION_FLAGS);
  for (const fact of facts) for (const flag of fact.available) {
    used.add(flag);
    unused.delete(flag);
  }
  const named = (rows: ReturnType<typeof mergePartners> | null) =>
    rows?.map((row) => ({ doiTacId: row.doiTacId, ten: ctx.names.get(row.doiTacId) ?? '', giaTri: row.giaTri, daThucHien: row.daThucHien, daTra: row.daTra, duAnIds: row.duAnIds })) ?? null;
  const tuSoTong = sumVisible(facts.map((fact) => (fact.mauSo === null ? null : fact.tuSo))) ?? 0n;
  const mauSoTong = sumVisible(facts.map((fact) => fact.mauSo));
  const costRows = facts.filter((fact) => fact.seesCost && fact.completeness);
  const incomplete = costRows.filter((fact) => !fact.completeness!.du);
  const complete = costRows.filter((fact) => fact.completeness!.du && fact.lai !== null);
  const phaiThu = sumVisible(facts.map((fact) => fact.conPhaiThu368));
  const phaiThuQuaHan = sumVisible(facts.map((fact) => fact.phaiThuQuaHan368));
  const phaiTra = sumVisible(facts.map((fact) => fact.conPhaiTra));
  const phaiTraQuaHan = sumVisible(facts.map((fact) => fact.phaiTraQuaHan));
  const measureLabel: Record<OutputMeasure, string> = {
    NGHIEM_THU: 'nghiệm thu đã chấp nhận',
    NHAT_KY_XAC_NHAN: 'nhật ký đã xác nhận',
    THANH_TOAN_CHOT: 'kỳ thanh toán đã chốt',
  };

  return {
    ngay: ctx.at,
    soNgay: ctx.soNgay,
    thang: ctx.month,
    cauHinh: {
      trongSo: ctx.config.chuY,
      nguongThieuNhatKy: ctx.config.nguongThieuNhatKy,
      khoanMucBatBuoc: ctx.config.khoanMucBatBuoc,
      thuocDoSanLuong: ctx.config.thuocDoSanLuong,
      soNgayChoThayDoi: ctx.config.soNgayChoThayDoi,
      soDuAnXepHang: ctx.config.soDuAnXepHang,
      coDangDung: flagView([...used]),
      coKhongDung: flagView([...unused]),
    },
    oSo: {
      phatSinh: facts.reduce((sum, fact) => sum + fact.phatSinh, 0n),
      sanLuongThucHienThang: facts.reduce((sum, fact) => sum + fact.sanLuongNhatKyThang, 0n),
      sanLuongNghiemThuThang: sumVisible(facts.map((fact) => fact.sanLuongNghiemThuThang)),
      tyLeDeNghiTrenSanLuong: ratioOf(mauSoTong === null ? 0n : tuSoTong, mauSoTong),
      soDuAnChamTienDo: facts.filter((fact) => fact.chamDo).length,
      soDuAnRuiRo: scored.filter((row) => row.score.diem > 0).length,
    },
    nhatKy: {
      tuNgay: ctx.from,
      denNgay: ctx.at,
      duAn: facts.map((fact) => ({ duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten, canhBao: fact.warn, soNgayThieuLienTiep: fact.streak, o: fact.cells })),
    },
    chuY: watched.map((row) => ({
      duAnId: row.fact.duAnId, ma: row.fact.ma, ten: row.fact.ten, diem: row.score.diem,
      co: row.score.co.map((ma) => ({ ma, ten: FLAG_LABELS[ma], trongSo: ctx.config.chuY[ma] })),
    })),
    xepHang: {
      giaTriHopDong: rankByAmount(facts, (fact) => fact.giaTriHopDong368, ctx.config.soDuAnXepHang).map((fact) => ({ duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten, soTien: fact.giaTriHopDong368 })),
      phatSinh: rankByAmount(facts, (fact) => fact.phatSinh, ctx.config.soDuAnXepHang).map((fact) => ({ duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten, soTien: fact.phatSinh })),
      phaiThu: rankByAmount(facts, (fact) => fact.conPhaiThu368, ctx.config.soDuAnXepHang).map((fact) => ({ duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten, soTien: fact.conPhaiThu368! })),
    },
    tyLeDeNghi: {
      yNghia: RATIO_MEANING,
      thuocDo: measureLabel[ctx.config.thuocDoSanLuong],
      tong: ratioOf(mauSoTong === null ? 0n : tuSoTong, mauSoTong),
      duAn: facts.map((fact) => ({ duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten, ...ratioOf(fact.tuSo, fact.mauSo) })),
    },
    dongTien: ctx.dongTien,
    chuoiGiaTri: {
      thu: [
        { ma: 'GIA_TRI_HOP_DONG', ten: 'Giá trị hợp đồng hiện hành', soTien: facts.reduce((sum, fact) => sum + fact.giaTriHopDong368, 0n) },
        { ma: 'SAN_LUONG_NHAT_KY', ten: 'Sản lượng nhật ký đã xác nhận', soTien: facts.reduce((sum, fact) => sum + fact.sanLuongNhatKy, 0n) },
        { ma: 'DA_NGHIEM_THU', ten: 'Đã nghiệm thu', soTien: sumVisible(facts.map((fact) => fact.daNghiemThu)) },
        { ma: 'DE_NGHI_THANH_TOAN', ten: 'Đã đề nghị thanh toán', soTien: sumVisible(facts.map((fact) => (fact.mauSo === null ? null : fact.tuSo))) },
        { ma: 'DA_XUAT_HOA_DON', ten: 'Đã xuất hóa đơn', soTien: sumVisible(facts.map((fact) => fact.daXuatHoaDon)) },
        { ma: 'DA_THU', ten: 'Đã thu', soTien: sumVisible(facts.map((fact) => fact.daThu)) },
      ],
      tamUngChuaThuHoi: facts.reduce((sum, fact) => sum + fact.tamUngChuaThuHoi, 0n),
      chi: {
        thauPhu: named(facts.some((fact) => fact.thauPhu === null) ? null : mergePartners(facts.map((fact) => fact.thauPhu ?? []))),
        nhaCungCap: named(facts.some((fact) => fact.nhaCungCap === null) ? null : mergePartners(facts.map((fact) => fact.nhaCungCap ?? []))),
      },
      phaiThu: phaiThu === null ? null : { quaHan: phaiThuQuaHan ?? 0n, trongHan: phaiThu - (phaiThuQuaHan ?? 0n) },
      phaiTra: phaiTra === null ? null : { quaHan: phaiTraQuaHan ?? 0n, trongHan: phaiTra - (phaiTraQuaHan ?? 0n) },
    },
    duLieuChiPhi: {
      duAn: facts.map((fact) => ({
        duAnId: fact.duAnId, ma: fact.ma, ten: fact.ten,
        du: fact.completeness?.du ?? null,
        lyDo: fact.seesCost ? fact.completeness?.lyDo ?? null : null,
        nhan: fact.seesCost ? fact.completeness?.nhan ?? null : null,
        khoanMucThieu: fact.seesCost ? fact.completeness?.khoanMucThieu ?? [] : [],
        lai: fact.lai,
      })),
      tong: {
        laiGop: complete.length ? complete.reduce((sum, fact) => sum + fact.lai!, 0n) : null,
        chuaGom: incomplete.length,
        ghiChu: incomplete.length ? `chưa gồm ${incomplete.length} dự án` : null,
      },
    },
    ghiChu: [
      'Chưa có cột giai đoạn dự án: lưới nhật ký liệt kê mọi dự án bạn được xem. Lệnh dừng toàn công trình biến các ngày dừng thành ngày nghỉ.',
      'Nhắc nhật ký thiếu ngày làm việc ghi một lần cho chỉ huy trưởng khi mở tổng quan này.',
      'Tỷ lệ đề nghị trên sản lượng: dưới 100% là còn khối lượng đã nghiệm thu chưa đề nghị thanh toán. Mẫu bằng 0 thì ghi "chưa có sản lượng".',
      'Lãi gộp chỉ hiện khi đủ dữ liệu chi phí. Dòng tổng không cộng dự án chưa đủ.',
      'Số để trống là số bạn không được xem.',
    ],
  };
}
