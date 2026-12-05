// M21-3 (docs/54 mục 4.2, 4.10; kiểm thử M21 số 3, 4, 5, 15 phần sản lượng): sản lượng thực hiện theo ba thước đo, phần 368, báo cáo
// kế hoạch – thực hiện theo tháng/quý/năm và theo hạng mục – dòng BOQ, bấm ra bản ghi gốc, xuất Excel.
// - Ba thước đo: NHAT_KY (nhật ký đã xác nhận), NGHIEM_THU (sự kiện nghiệm thu M3 — cùng nguồn bảng lũy kế M3, TQ-1), THANH_TOAN_CHOT
//   (kỳ thanh toán DA_CHOT theo ngày chốt) — xem output-actual-queries.ts. Mỗi số đều là phần của 368 (hàm chia liên danh có sẵn).
// - Kế hoạch so với: mặc định phiên bản đã duyệt có hiệu lực mới nhất của từng hợp đồng (như tổng hợp M21-2); `phienBan` chọn phiên bản
//   đã duyệt khác. Báo cáo LUÔN ghi đang so với phiên bản nào.
// - % hoàn thành theo thước đo cấu hình `sanLuong.thuocDoHoanThanhKeHoach` (mặc định NHAT_KY), đổi được bằng tham số `thuocDo`.
// - Che: ai xem được dự án (lớp lọc phạm vi) thấy cấu trúc, số dòng; giá trị đồng chỉ trả cho người có SAN_LUONG_XEM, người khác nhận
//   null (API và Excel đi qua cùng một hàm). Xuất Excel ghi nhật ký truy cập (khai ở access/sensitive-routes.ts).
// - M21 không có quy tắc pháp lý chặn.
import { BadRequestException, Controller, Get, NotFoundException, Param, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { XLSX_MIME } from '../cost/cost-queries.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import { formatQuantity, type Money } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import {
  ACTUAL_MEASURES, addValues, completionBp, cumulativeByMeasure, cutoffMonth, groupedByMeasure, groupedQuantityByMeasure, lastIsoOfMonth, monthlyByMeasure, zeroValues,
  type ActualMeasure, type MeasureQuantities, type MeasureValues, type OutputFact,
} from './output-actual-calc.js';
import { boqWbsOf, contractShare, loadContractFacts, type MainContract } from './output-actual-queries.js';
import { outputConfig } from './output-config.js';
import { quarterOf } from './output-plan-calc.js';

const zYear = z.number().int().min(2000, 'Năm không hợp lệ.').max(2100, 'Năm không hợp lệ.');
const zMeasure = z.enum(ACTUAL_MEASURES, { message: 'Thước đo phải là NHAT_KY, NGHIEM_THU hoặc THANH_TOAN_CHOT.' });
const MEASURE_LABELS: Record<ActualMeasure, string> = { NHAT_KY: 'theo nhật ký đã xác nhận', NGHIEM_THU: 'theo nghiệm thu đã ký', THANH_TOAN_CHOT: 'theo thanh toán đã chốt' };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

type PlanRow = { id: string; contractId: string; year: number; version: number; effectiveDate: Date };

export interface OutputReportInput {
  year: number;
  contractId?: string | null;
  version?: number | null;
  measure?: ActualMeasure | null;
  /** Bảng hạng mục chỉ lấy một tháng (trống = cả năm). */
  month?: number | null;
  /** M25-2: bảng hạng mục lấy từ tháng này đến `month` (lũy kế năm đến hết tháng của báo cáo SAN_LUONG_THANG); trống = chỉ `month`. */
  fromMonth?: number | null;
}

interface ValueRow {
  keHoach: Money;
  nhatKy: Money;
  nghiemThu: Money;
  thanhToan: Money;
}

const toRow = (plan: Money, v: MeasureValues): ValueRow => ({ keHoach: plan, nhatKy: v.NHAT_KY, nghiemThu: v.NGHIEM_THU, thanhToan: v.THANH_TOAN_CHOT });
const pick = (r: ValueRow, m: ActualMeasure): Money => (m === 'NHAT_KY' ? r.nhatKy : m === 'NGHIEM_THU' ? r.nghiemThu : r.thanhToan);

/** Phiên bản kế hoạch đã duyệt đang dùng để so của một hợp đồng × năm: bản chọn, hoặc bản đã duyệt hiệu lực mới nhất. */
function chosenPlan(approved: readonly PlanRow[], version: number | null | undefined, now: Date): PlanRow | null {
  if (version !== null && version !== undefined) return approved.find((p) => p.version === version) ?? null;
  return approved.filter((p) => p.effectiveDate <= now).at(-1) ?? approved.at(-1) ?? null;
}

/** Các hợp đồng nhận thầu của dự án đưa vào báo cáo (một hợp đồng nếu có chọn). */
export async function mainContractsOf(scoped: ScopedPrisma, projectId: string, contractId: string | null | undefined): Promise<MainContract[]> {
  if (contractId) {
    const c = await getContractOr404(scoped, contractId);
    if (c.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    if (c.direction !== 'NHAN_THAU') throw new BadRequestException('Sản lượng tính theo hợp đồng nhận thầu (đơn giá nhận thầu).');
    return [c];
  }
  return scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' } });
}

/**
 * Báo cáo kế hoạch – thực hiện của một dự án trong năm. Trả số ĐỦ (chưa che); bên gọi che bằng `maskReport` theo quyền.
 * Dùng chung cho API, Excel và nhắc SAN_LUONG để ba nơi luôn ra cùng một số.
 */
export async function buildOutputReport(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, input: OutputReportInput) {
  const config = await outputConfig(prisma);
  const measure = input.measure ?? config.thuocDoHoanThanhKeHoach;
  const now = today();
  const todayIso = iso(now);
  const cutoff = cutoffMonth(input.year, todayIso);
  const yearStart = `${input.year}-01-01`;
  const yearEnd = `${input.year}-12-31`;
  // Lũy kế: đến hết tháng cắt (năm hiện tại: đến hôm nay); chưa tới năm thì đến hết năm trước.
  const cumulativeTo = cutoff === 0 ? `${input.year - 1}-12-31` : input.year === Number(todayIso.slice(0, 4)) && cutoff === Number(todayIso.slice(5, 7)) ? todayIso : lastIsoOfMonth(input.year, cutoff);
  const contracts = await mainContractsOf(scoped, projectId, input.contractId);

  const months = new Map<number, ValueRow>();
  for (let m = 1; m <= 12; m += 1) months.set(m, toRow(0n, zeroValues()));
  const cumulative = toRow(0n, zeroValues());
  const byWbs = new Map<string, { plan: Money; values: MeasureValues; boq: Map<string, { plan: Money; values: MeasureValues; qty: MeasureQuantities }> }>();
  const wbsRow = (wbsId: string) => {
    let row = byWbs.get(wbsId);
    if (!row) {
      row = { plan: 0n, values: zeroValues(), boq: new Map() };
      byWbs.set(wbsId, row);
    }
    return row;
  };
  const boqRow = (wbsId: string, key: string) => {
    const w = wbsRow(wbsId);
    let row = w.boq.get(key);
    if (!row) {
      row = { plan: 0n, values: zeroValues(), qty: { NHAT_KY: 0n, NGHIEM_THU: 0n, THANH_TOAN_CHOT: 0n } };
      w.boq.set(key, row);
    }
    return row;
  };
  const boqInfo = new Map<string, { ma: string | null; noiDung: string; donVi: string | null }>();
  const contractViews: { id: string; so: string; coLienDanh: boolean; dangSoVoi: { id: string; phienBan: number; ngayHieuLuc: Date; nhan: string } | null }[] = [];
  let diaryUnlinked = 0;
  let diaryUnpriced = 0;
  const firstMonth = input.month ? Math.min(input.fromMonth ?? input.month, input.month) : 1;
  const tableFrom = input.month ? `${input.year}-${String(firstMonth).padStart(2, '0')}-01` : yearStart;
  const tableTo = input.month ? lastIsoOfMonth(input.year, input.month) : yearEnd;

  for (const contract of contracts) {
    const { share, jv } = await contractShare(prisma, scoped, contract);
    // Kế hoạch: năm đang xem (phiên bản chọn) và các năm trước (bản đã duyệt hiệu lực) cho lũy kế từ đầu dự án.
    const approved = await scoped.outputPlan.findMany({ where: { projectId, contractId: contract.id, year: { lte: input.year }, status: 'DA_DUYET' }, orderBy: { version: 'asc' }, select: { id: true, contractId: true, year: true, version: true, effectiveDate: true } });
    const thisYear = approved.filter((p) => p.year === input.year);
    const plan = chosenPlan(thisYear, input.version, now);
    if (input.version !== null && input.version !== undefined && !plan) throw new NotFoundException(`Hợp đồng ${contract.number} không có phiên bản ${input.version} đã duyệt của kế hoạch sản lượng năm ${input.year}.`);
    contractViews.push({
      id: contract.id, so: contract.number, coLienDanh: jv,
      dangSoVoi: plan ? { id: plan.id, phienBan: plan.version, ngayHieuLuc: plan.effectiveDate, nhan: `Phiên bản ${plan.version}${plan.version === 0 ? ' (kế hoạch gốc)' : ''} đã duyệt, hiệu lực từ ${iso(plan.effectiveDate)}` } : null,
    });
    const pastPlans: PlanRow[] = [];
    for (const y of [...new Set(approved.filter((p) => p.year < input.year).map((p) => p.year))]) {
      const p = chosenPlan(approved.filter((a) => a.year === y), null, now);
      if (p) pastPlans.push(p);
    }
    const planLines = await scoped.outputPlanLine.findMany({ where: { planId: { in: [...(plan ? [plan.id] : []), ...pastPlans.map((p) => p.id)] } }, select: { planId: true, month: true, wbsNodeId: true, boqLineKey: true, amount: true } });
    const planMonth = new Map<number, Money>();
    const planWbs = new Map<string, Money>();
    const planBoq = new Map<string, Money>();
    let planPast = 0n;
    for (const l of planLines) {
      if (plan && l.planId === plan.id) {
        planMonth.set(l.month, (planMonth.get(l.month) ?? 0n) + l.amount);
        if (!input.month || (l.month >= firstMonth && l.month <= input.month)) {
          const wk = l.wbsNodeId ?? '';
          planWbs.set(wk, (planWbs.get(wk) ?? 0n) + l.amount);
          if (l.boqLineKey) planBoq.set(`${wk}|${l.boqLineKey}`, (planBoq.get(`${wk}|${l.boqLineKey}`) ?? 0n) + l.amount);
        }
      } else planPast += l.amount;
    }
    // Phần 368 của kế hoạch theo từng ô (như kế hoạch công ty M21-2).
    for (const [m, amount] of planMonth) months.get(m)!.keHoach += share(amount);
    for (let m = 1; m <= cutoff; m += 1) cumulative.keHoach += share(planMonth.get(m) ?? 0n);
    cumulative.keHoach += share(planPast);

    const loaded = await loadContractFacts(scoped, contract, null, day(cumulativeTo > yearEnd ? cumulativeTo : yearEnd));
    diaryUnlinked += loaded.diaryUnlinked.filter((d) => d >= tableFrom && d <= tableTo).length;
    diaryUnpriced += loaded.diaryUnpriced.filter((d) => d >= tableFrom && d <= tableTo).length;
    for (const [m, v] of monthlyByMeasure(loaded.facts, input.year, share)) {
      const row = months.get(m)!;
      row.nhatKy += v.NHAT_KY;
      row.nghiemThu += v.NGHIEM_THU;
      row.thanhToan += v.THANH_TOAN_CHOT;
    }
    const cum = cumulativeByMeasure(loaded.facts, cumulativeTo, share);
    cumulative.nhatKy += cum.NHAT_KY;
    cumulative.nghiemThu += cum.NGHIEM_THU;
    cumulative.thanhToan += cum.THANH_TOAN_CHOT;

    // Hạng mục và dòng BOQ (năm hoặc tháng chọn).
    for (const [wk, values] of groupedByMeasure(loaded.facts, tableFrom, tableTo, (f: OutputFact) => f.wbsNodeId ?? '', share)) addValues(wbsRow(wk).values, values);
    for (const [key, values] of groupedByMeasure(loaded.facts.filter((f) => f.boqLineKey), tableFrom, tableTo, (f: OutputFact) => `${f.wbsNodeId ?? ''}|${f.boqLineKey}`, share)) {
      const [wk, bk] = key.split('|') as [string, string];
      addValues(boqRow(wk, bk).values, values);
    }
    // M25-2b: khối lượng theo dòng BOQ (cùng khóa, cùng khoảng ngày; không chia liên danh — chỉ tiền mới chia).
    for (const [key, qty] of groupedQuantityByMeasure(loaded.facts.filter((f) => f.boqLineKey), tableFrom, tableTo, (f: OutputFact) => `${f.wbsNodeId ?? ''}|${f.boqLineKey}`)) {
      const [wk, bk] = key.split('|') as [string, string];
      const q = boqRow(wk, bk).qty;
      for (const m of ACTUAL_MEASURES) q[m] += qty[m];
    }
    for (const [wk, amount] of planWbs) wbsRow(wk).plan += share(amount);
    for (const [key, amount] of planBoq) {
      const [wk, bk] = key.split('|') as [string, string];
      boqRow(wk, bk).plan += share(amount);
    }
    for (const [k, info] of await boqWbsOf(scoped, contract.id)) boqInfo.set(k, { ma: info.ma, noiDung: info.noiDung, donVi: info.donVi });
  }

  const thang = [...months.entries()].map(([m, r]) => ({ thang: m, ...r, tyLeHoanThanhPhanVan: completionBp(pick(r, measure), r.keHoach) }));
  const sumRows = (rows: ValueRow[]) => rows.reduce((a, r) => ({ keHoach: a.keHoach + r.keHoach, nhatKy: a.nhatKy + r.nhatKy, nghiemThu: a.nghiemThu + r.nghiemThu, thanhToan: a.thanhToan + r.thanhToan }), toRow(0n, zeroValues()));
  const quy = [1, 2, 3, 4].map((q) => {
    const r = sumRows(thang.filter((t) => quarterOf(t.thang) === q));
    return { quy: q, ...r, tyLeHoanThanhPhanVan: completionBp(pick(r, measure), r.keHoach) };
  });
  const tongNam = sumRows(thang);
  const ytd = sumRows(thang.filter((t) => t.thang <= cutoff));
  const wbsNodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true, sortOrder: true } });
  const wbsName = new Map(wbsNodes.map((n) => [n.id, n]));
  const hangMuc = [...byWbs.entries()]
    .map(([wk, row]) => {
      const node = wk ? wbsName.get(wk) : undefined;
      const r = toRow(row.plan, row.values);
      return {
        hangMucId: wk || null,
        ma: node?.code ?? null,
        ten: node?.name ?? 'Chung toàn dự án',
        thuTu: node?.sortOrder ?? Number.MAX_SAFE_INTEGER,
        ...r,
        tyLeHoanThanhPhanVan: completionBp(pick(r, measure), r.keHoach),
        dongBoq: [...row.boq.entries()]
          .map(([bk, b]) => ({
            dongBoqKey: bk, ma: boqInfo.get(bk)?.ma ?? null, noiDung: boqInfo.get(bk)?.noiDung ?? null, ...toRow(b.plan, b.values),
            // M25-2b: khối lượng theo ba thước đo (chuỗi 4 chữ số lẻ), đơn vị của dòng BOQ.
            donVi: boqInfo.get(bk)?.donVi ?? null,
            khoiLuongNhatKy: formatQuantity(b.qty.NHAT_KY), khoiLuongNghiemThu: formatQuantity(b.qty.NGHIEM_THU), khoiLuongThanhToan: formatQuantity(b.qty.THANH_TOAN_CHOT),
          }))
          .sort((a, b) => (a.ma ?? '').localeCompare(b.ma ?? '', 'vi')),
      };
    })
    .sort((a, b) => a.thuTu - b.thuTu || (a.ma ?? '').localeCompare(b.ma ?? '', 'vi'))
    .map(({ thuTu: _t, ...rest }) => rest);

  return {
    nam: input.year,
    thuocDoTinhPhanTram: measure,
    nhanThuocDo: MEASURE_LABELS[measure],
    hopDong: contractViews,
    thang,
    quy,
    tongNam: { ...tongNam, tyLeHoanThanhPhanVan: completionBp(pick(tongNam, measure), tongNam.keHoach) },
    luyKeTuDauNam: { denThang: cutoff, ...ytd, tyLeHoanThanhPhanVan: completionBp(pick(ytd, measure), ytd.keHoach) },
    luyKeTuDauDuAn: { denNgay: cumulativeTo, ...cumulative, tyLeHoanThanhPhanVan: completionBp(pick(cumulative, measure), cumulative.keHoach) },
    bangHangMuc: { thang: input.month ?? null, tuNgay: tableFrom, denNgay: tableTo, dong: hangMuc },
    nhatKyChuaGanDongBoq: diaryUnlinked,
    nhatKyChuaCoDonGia: diaryUnpriced,
    ghiChu: [
      'Mọi giá trị là PHẦN CỦA 368 (hợp đồng liên danh chia bằng hàm phân chia liên danh có sẵn, tính trên từng ô rồi cộng).',
      'Theo nhật ký: chỉ nhật ký đã xác nhận, đơn giá của phiên bản hợp đồng hiệu lực tại ngày nhật ký. Theo nghiệm thu: biên bản đạt đã ký (như bảng lũy kế M3). Theo thanh toán: kỳ đã chốt, giá trị kỳ trước thuế cộng phát sinh và điều chỉnh giá, trước thu hồi tạm ứng và giữ lại.',
      'Đơn giá theo hợp đồng nhận thầu, chưa tách thuế GTGT.',
    ],
  };
}

export type OutputReport = Awaited<ReturnType<typeof buildOutputReport>>;

/** Che giá trị theo SAN_LUONG_XEM: người không có quyền nhận null ở mọi số tiền (giữ cấu trúc, số dòng, %). */
export function maskReport(report: OutputReport, visible: boolean) {
  if (visible) return { ...report, duocXemGiaTri: true };
  const hide = <T extends object>(r: T) => ({ ...r, keHoach: null, nhatKy: null, nghiemThu: null, thanhToan: null });
  return {
    ...report,
    duocXemGiaTri: false,
    thang: report.thang.map((r) => hide(r)),
    quy: report.quy.map((r) => hide(r)),
    tongNam: hide(report.tongNam),
    luyKeTuDauNam: hide(report.luyKeTuDauNam),
    luyKeTuDauDuAn: hide(report.luyKeTuDauDuAn),
    bangHangMuc: { ...report.bangHangMuc, dong: report.bangHangMuc.dong.map((d) => ({ hangMucId: d.hangMucId, ma: d.ma, ten: d.ten, tyLeHoanThanhPhanVan: d.tyLeHoanThanhPhanVan, keHoach: null, nhatKy: null, nghiemThu: null, thanhToan: null, dongBoq: d.dongBoq.map((r) => hide(r)) })) },
  };
}

function parseReportQuery(q: { nam?: string; hopDongId?: string; phienBan?: string; thuocDo?: string; thang?: string }): OutputReportInput {
  const year = parseInput(zYear, Number(q.nam ?? today().getUTCFullYear()));
  const contractId = q.hopDongId ? parseInput(zUuid, q.hopDongId) : null;
  const version = q.phienBan !== undefined && q.phienBan !== '' ? parseInput(z.number().int().min(0, 'Phiên bản không hợp lệ.'), Number(q.phienBan)) : null;
  const measure = q.thuocDo ? parseInput(zMeasure, q.thuocDo) : null;
  const month = q.thang ? parseInput(z.number().int().min(1, 'Tháng phải từ 1 đến 12.').max(12, 'Tháng phải từ 1 đến 12.'), Number(q.thang)) : null;
  return { year, contractId, version, measure, month };
}

const money = (v: Money | null) => (v === null ? null : Number(v));
const percent = (bp: number | null) => (bp === null ? null : bp / 100);

@Controller()
export class OutputActualController {
  constructor(private readonly prisma: PrismaService) {}

  /** Báo cáo kế hoạch – thực hiện: tháng, quý, năm, lũy kế; bảng hạng mục – dòng BOQ (cả năm hoặc `thang`). */
  @Get('du-an/:projectId/san-luong/thuc-hien')
  async report(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') nam?: string, @Query('hopDongId') hopDongId?: string, @Query('phienBan') phienBan?: string, @Query('thuocDo') thuocDo?: string, @Query('thang') thang?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const report = await buildOutputReport(this.prisma, scoped, projectId, parseReportQuery({ nam, hopDongId, phienBan, thuocDo, thang }));
    return maskReport(report, can(me, 'SAN_LUONG_XEM', projectId));
  }

  /** Bản ghi gốc của một ô thực hiện: danh sách nhật ký / biên bản nghiệm thu / kỳ thanh toán trong khoảng ngày, kèm giá trị phần 368. */
  @Get('du-an/:projectId/san-luong/thuc-hien/goc')
  async sources(
    @CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('thuocDo') thuocDo: string, @Query('tuNgay') tuNgay: string, @Query('denNgay') denNgay: string,
    @Query('hopDongId') hopDongId?: string, @Query('hangMucId') hangMucId?: string, @Query('dongBoqKey') dongBoqKey?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const measure = parseInput(zMeasure, thuocDo);
    const from = parseInput(zDate, tuNgay);
    const to = parseInput(zDate, denNgay);
    if (from > to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    // hangMucId = "CHUNG": phần không gắn hạng mục.
    const wbsFilter = hangMucId ? (hangMucId === 'CHUNG' ? null : parseInput(zUuid, hangMucId)) : undefined;
    const boqFilter = dongBoqKey ? parseInput(zUuid, dongBoqKey) : undefined;
    const visible = can(me, 'SAN_LUONG_XEM', projectId);
    const rows: { loai: string; id: string; nhan: string; ngay: string; hopDongId: string; soHopDong: string; giaTri: Money | null }[] = [];
    let total = 0n;
    for (const contract of await mainContractsOf(scoped, projectId, hopDongId ? parseInput(zUuid, hopDongId) : null)) {
      const { share } = await contractShare(this.prisma, scoped, contract);
      const loaded = await loadContractFacts(scoped, contract, from, to);
      const bySource = new Map<string, Money>();
      for (const f of loaded.facts) {
        if (f.measure !== measure) continue;
        if (wbsFilter !== undefined && f.wbsNodeId !== wbsFilter) continue;
        if (boqFilter !== undefined && f.boqLineKey !== boqFilter) continue;
        bySource.set(f.sourceId, (bySource.get(f.sourceId) ?? 0n) + f.amount);
      }
      for (const [id, amount] of bySource) {
        const label = loaded.labels.get(id)!;
        const own = share(amount);
        total += own;
        rows.push({ loai: label.loai, id, nhan: label.nhan, ngay: label.ngay, hopDongId: contract.id, soHopDong: contract.number, giaTri: visible ? own : null });
      }
    }
    rows.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.nhan.localeCompare(b.nhan, 'vi'));
    return { thuocDo: measure, tuNgay: iso(from), denNgay: iso(to), duocXemGiaTri: visible, tong: visible ? total : null, ghiChu: 'Giá trị từng bản ghi là phần của 368; với hợp đồng liên danh, tổng các bản ghi có thể lệch vài đồng so với ô báo cáo do làm tròn khi chia.', banGhi: rows };
  }

  /** Xuất Excel báo cáo kế hoạch – thực hiện, qua CÙNG lớp che với API (người không có SAN_LUONG_XEM: cột giá trị để trống). */
  @Get('du-an/:projectId/san-luong/thuc-hien/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') nam?: string, @Query('hopDongId') hopDongId?: string, @Query('phienBan') phienBan?: string, @Query('thuocDo') thuocDo?: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const view = maskReport(await buildOutputReport(this.prisma, scoped, projectId, parseReportQuery({ nam, hopDongId, phienBan, thuocDo })), can(me, 'SAN_LUONG_XEM', projectId));
    const rows: Record<string, unknown>[] = [];
    type Row = { keHoach: Money | null; nhatKy: Money | null; nghiemThu: Money | null; thanhToan: Money | null; tyLeHoanThanhPhanVan: number | null };
    const push = (ky: string, r: Row) => rows.push({ ky, keHoach: money(r.keHoach), nhatKy: money(r.nhatKy), nghiemThu: money(r.nghiemThu), thanhToan: money(r.thanhToan), tyLe: percent(r.tyLeHoanThanhPhanVan) });
    for (const q of view.quy) {
      for (const t of view.thang.filter((x) => quarterOf(x.thang) === q.quy)) push(`Tháng ${t.thang}`, t);
      push(`Cộng quý ${q.quy}`, q);
    }
    push(`Cả năm ${view.nam}`, view.tongNam);
    push(`Lũy kế từ đầu dự án đến ${view.luyKeTuDauDuAn.denNgay}`, view.luyKeTuDauDuAn);
    rows.push({});
    for (const h of view.bangHangMuc.dong) push(`Hạng mục ${[h.ma, h.ten].filter(Boolean).join(' ')}`, h);
    const buffer = await writeTableXlsx(
      'San luong',
      `Kế hoạch – thực hiện sản lượng năm ${view.nam} (phần của 368)`,
      [
        { header: 'Kỳ / hạng mục', key: 'ky', width: 40 },
        { header: 'Kế hoạch', key: 'keHoach', width: 18 },
        { header: 'Thực hiện theo nhật ký', key: 'nhatKy', width: 20 },
        { header: 'Thực hiện theo nghiệm thu', key: 'nghiemThu', width: 20 },
        { header: 'Thực hiện theo thanh toán chốt', key: 'thanhToan', width: 22 },
        { header: `% hoàn thành (${view.nhanThuocDo})`, key: 'tyLe', width: 18 },
      ],
      rows,
      [
        ...view.hopDong.map((h) => `Hợp đồng ${h.so}: ${h.dangSoVoi ? `so với ${h.dangSoVoi.nhan}` : 'chưa có kế hoạch đã duyệt'}${h.coLienDanh ? ' — liên danh, chỉ lấy phần 368' : ''}`),
        ...(view.duocXemGiaTri ? [] : ['Bạn không được xem giá trị sản lượng (quyền SAN_LUONG_XEM): các cột giá trị để trống.']),
        ...view.ghiChu,
      ],
    );
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: `attachment; filename="san-luong-${view.nam}.xlsx"` });
  }
}
