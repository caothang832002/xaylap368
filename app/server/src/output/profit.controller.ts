// M21-4 (docs/54 mục 3.3, 4.3, 4.10, 4.11; kiểm thử M21 số 6, 7, 15): hiệu quả kinh doanh dự án — doanh thu phần 368 theo cơ sở cấu hình
// (tách thuế khi kế toán nhập thuế suất), chi phí từ sổ M12 theo khoản mục và hạng mục, lãi gộp và tỷ suất theo tháng, lũy kế năm và
// từ đầu dự án, dự báo cuối hai cột, chốt và hủy chốt tháng (chụp số), cấu hình thuế của hợp đồng, xuất Excel.
// - SỐ QUẢN TRỊ, không phải số kế toán (PL-64, CHUA-DOI-CHIEU). M21 không có quy tắc pháp lý chặn.
// - Che: ai xem được dự án (lớp lọc phạm vi) gọi được; doanh thu, chi phí, lãi, bản chốt, dự báo chỉ trả cho người có HIEU_QUA_XEM
//   (người khác nhận null — API và Excel đi qua cùng một hàm). Cột "sản lượng theo nhật ký" theo SAN_LUONG_XEM. Dự án có chi phí thầu phụ
//   mà người xem không có XEM_DON_GIA_GIAO_THAU thì chi phí và lãi là null (như báo cáo M12). Xem và xuất Excel ghi nhật ký truy cập.
// - Lãi của một tháng chỉ hiện khi tháng "đủ dữ liệu chi phí" (TQ-3, `costDataCompleteness`); chưa đủ thì null kèm nhãn và khoản thiếu.
// - Chốt tháng (HIEU_QUA_CHOT): chỉ tháng đã kết thúc, sau khi kỳ quản trị M15-3 của tháng đã khóa; chụp số vào ProfitSnapshot và dòng.
//   Hủy chốt bắt buộc lý do. Tháng đã chốt đọc từ bản chốt; số gốc đổi sau khi chốt thì bật cờ "số gốc đã đổi sau khi chốt".
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { z } from 'zod';
import { monthEnded, monthText, parseMonth } from '../accounting/management-period.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeTableXlsx } from '../boq/excel.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { today } from '../contracts/versioning.js';
import { COST_INCOMPLETE_LABEL, costDataCompleteness } from '../cost/cost-completeness.js';
import { costCodes, XLSX_MIME } from '../cost/cost-queries.js';
import { projectOr404 } from '../fieldwork/fieldwork-queries.js';
import type { Money } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { lastIsoOfMonth } from './output-actual-calc.js';
import { outputConfig, type RevenueBasis } from './output-config.js';
import {
  BASIS_LABELS, costOf, emptyMonth, figuresDiffer, MANAGEMENT_FIGURES_LABEL, mergeCells, profitOf, VAT_NOT_SPLIT_LABEL, type MonthFigures, type ProfitCell,
} from './profit-calc.js';
import { closedMonths, forecastOf, liveMonths, vatSettingOf } from './profit-queries.js';

const zYear = z.number().int().min(2000, 'Năm không hợp lệ.').max(2100, 'Năm không hợp lệ.');
const zMonthText = z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải có dạng YYYY-MM.');
const CloseInput = z.object({ thang: zMonthText }).strict();
const CancelInput = z.object({ thang: zMonthText, lyDo: z.string().trim().min(5, 'Hủy chốt phải ghi lý do (ít nhất 5 ký tự).').max(1000) }).strict();
const VatInput = z
  .object({
    /** null = theo cờ thuế của kỳ thanh toán M4. */
    donGiaGomThue: z.boolean().nullable(),
    /** Phần vạn (1000 = 10%); null = chưa nhập (báo cáo ghi "chưa tách thuế"). Không có mặc định. */
    thueSuatPhanVan: z.number().int('Thuế suất là số nguyên phần vạn.').min(0, 'Thuế suất không âm.').max(10_000, 'Thuế suất không quá 100%.').nullable(),
  })
  .strict();

const iso = (d: Date) => d.toISOString().slice(0, 10);
const mk = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

export interface ProfitVisibility {
  /** HIEU_QUA_XEM */
  money: boolean;
  /** Chi phí và lãi (null khi có thầu phụ mà không có XEM_DON_GIA_GIAO_THAU). */
  cost: boolean;
  /** SAN_LUONG_XEM — cột sản lượng theo nhật ký. */
  output: boolean;
}

export async function profitVisibility(scoped: ScopedPrisma, me: UserContext, projectId: string): Promise<ProfitVisibility & { anThauPhu: boolean }> {
  const money = can(me, 'HIEU_QUA_XEM', projectId);
  const hasSub = money && !can(me, 'XEM_DON_GIA_GIAO_THAU', projectId) ? (await scoped.costEntry.count({ where: { projectId, source: 'THAU_PHU' } })) > 0 : false;
  return { money, cost: money && !hasSub, output: can(me, 'SAN_LUONG_XEM', projectId), anThauPhu: hasSub };
}

/** Số dùng cho một tháng: bản chốt nếu có, không thì tính trực tiếp. */
function effectiveOf(key: string, live: ReadonlyMap<string, MonthFigures>, closed: ReadonlyMap<string, { figures: MonthFigures }>): MonthFigures {
  return closed.get(key)?.figures ?? live.get(key) ?? emptyMonth(key);
}

type FigureTotals = { outputDiary: Money; revenue: Money; cost: Money; vatNotSplit: boolean };

function sumFigures(list: readonly MonthFigures[]): FigureTotals {
  return list.reduce<FigureTotals>((a, m) => ({ outputDiary: a.outputDiary + m.outputDiary, revenue: a.revenue + m.revenue, cost: a.cost + costOf(m), vatNotSplit: a.vatNotSplit || m.vatNotSplit }), { outputDiary: 0n, revenue: 0n, cost: 0n, vatNotSplit: false });
}

/**
 * Báo cáo hiệu quả kinh doanh của một dự án trong năm (bảng hạng mục cả năm hoặc `month`). Đã che theo `vis` — API và Excel dùng chung.
 */
export async function buildProfitReport(prisma: PrismaService, scoped: ScopedPrisma, projectId: string, year: number, month: number | null, vis: ProfitVisibility, opts: { onlyTotals?: boolean } = {}) {
  const config = await outputConfig(prisma);
  const basis: RevenueBasis = config.coSoDoanhThu;
  const toIso = `${year}-12-31`;
  const [live, closed, codes, wbsNodes, snapshots] = await Promise.all([
    liveMonths(prisma, scoped, projectId, toIso, basis),
    closedMonths(scoped, projectId),
    costCodes(prisma),
    scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, code: true, name: true, sortOrder: true } }),
    scoped.profitSnapshot.findMany({ where: { projectId, month: { gte: new Date(`${year}-01-01T00:00:00.000Z`), lte: new Date(`${year}-12-01T00:00:00.000Z`) } } }),
  ]);
  const codeById = new Map(codes.map((c) => [c.id, c]));
  const wbsById = new Map(wbsNodes.map((n) => [n.id, n]));
  const snapshotOf = new Map(snapshots.map((s) => [iso(s.month).slice(0, 7), s]));
  const money = (v: Money) => (vis.money ? v : null);
  const costMoney = (v: Money) => (vis.cost ? v : null);
  const outputMoney = (v: Money) => (vis.output ? v : null);

  const thang = [];
  for (let m = 1; m <= 12; m += 1) {
    const key = mk(year, m);
    const fig = effectiveOf(key, live, closed);
    const cost = costOf(fig);
    const byCode = new Map<string, Money>();
    for (const c of fig.cells) if (c.costCodeId) byCode.set(c.costCodeId, (byCode.get(c.costCodeId) ?? 0n) + c.amount);
    // M21-11: danh sách dự án chỉ cần số lũy kế — bỏ phần kiểm đủ dữ liệu chi phí từng tháng (số lũy kế không phụ thuộc phần này).
    const completeness = vis.money && !opts.onlyTotals ? await costDataCompleteness(prisma, scoped, projectId, key) : null;
    const showProfit = vis.cost && completeness !== null && completeness.du;
    const p = profitOf(fig.revenue, cost);
    const snap = snapshotOf.get(key);
    const closedRow = closed.get(key);
    thang.push({
      thang: m,
      sanLuongNhatKy: outputMoney(fig.outputDiary),
      doanhThu: money(fig.revenue),
      chuaTachThue: fig.vatNotSplit,
      chiPhi: costMoney(cost),
      chiPhiTheoKhoanMuc: vis.cost
        ? [...byCode.entries()].filter(([, v]) => v !== 0n).map(([id, v]) => ({ khoanMucId: id, ma: codeById.get(id)?.code ?? null, ten: codeById.get(id)?.name ?? null, soTien: v })).sort((a, b) => (a.ma ?? '').localeCompare(b.ma ?? ''))
        : null,
      laiGop: showProfit ? p.laiGop : null,
      tySuatLaiGopPhanVan: showProfit ? p.tySuatLaiGopPhanVan : null,
      duLieuChiPhi: completeness ? { du: completeness.du, nhan: completeness.nhan, khoanMucThieu: completeness.khoanMucThieu } : null,
      chot: vis.money && snap
        ? {
          trangThai: snap.status, luc: snap.lockedAt, nguoiChotId: snap.lockedById, coSoDoanhThu: snap.revenueBasis,
          lyDoHuy: snap.cancelReason, lucHuy: snap.cancelledAt,
          soGocDaDoi: closedRow ? figuresDiffer(closedRow.figures, live.get(key) ?? emptyMonth(key)) : false,
        }
        : null,
    });
  }

  const yearFigs = Array.from({ length: 12 }, (_, i) => effectiveOf(mk(year, i + 1), live, closed));
  const allKeys = [...new Set([...live.keys(), ...closed.keys()])].filter((k) => k <= mk(year, 12)).sort();
  const projectFigs = allKeys.map((k) => effectiveOf(k, live, closed));
  const totalView = (s: ReturnType<typeof sumFigures>) => {
    const p = profitOf(s.revenue, s.cost);
    return { sanLuongNhatKy: outputMoney(s.outputDiary), doanhThu: money(s.revenue), chiPhi: costMoney(s.cost), laiGop: vis.cost ? p.laiGop : null, tySuatLaiGopPhanVan: vis.cost ? p.tySuatLaiGopPhanVan : null, chuaTachThue: s.vatNotSplit };
  };
  const ytd = sumFigures(yearFigs);
  const cumulative = sumFigures(projectFigs);

  // Bảng hạng mục (năm hoặc tháng chọn): doanh thu theo hạng mục của dòng BOQ, chi phí theo hạng mục của bút toán; dòng chung.
  const tableFigs = month ? [yearFigs[month - 1]!] : yearFigs;
  const byWbs = new Map<string, { revenue: Money; cost: Money }>();
  for (const c of tableFigs.flatMap((f) => f.cells)) {
    const k = c.wbsNodeId ?? '';
    const row = byWbs.get(k) ?? { revenue: 0n, cost: 0n };
    if (c.costCodeId) row.cost += c.amount;
    else row.revenue += c.amount;
    byWbs.set(k, row);
  }
  const hangMuc = [...byWbs.entries()]
    .map(([k, r]) => {
      const node = k ? wbsById.get(k) : undefined;
      const p = profitOf(r.revenue, r.cost);
      return { hangMucId: k || null, ma: node?.code ?? null, ten: node?.name ?? 'Chung toàn dự án', thuTu: node ? node.sortOrder : Number.MAX_SAFE_INTEGER, doanhThu: money(r.revenue), chiPhi: costMoney(r.cost), laiGop: vis.cost ? p.laiGop : null, tySuatLaiGopPhanVan: vis.cost ? p.tySuatLaiGopPhanVan : null };
    })
    .sort((a, b) => a.thuTu - b.thuTu || (a.ma ?? '').localeCompare(b.ma ?? ''))
    .map(({ thuTu: _t, ...rest }) => rest);

  const forecast = vis.money ? await forecastOf(prisma, scoped, projectId, vis.cost) : null;
  const canhBao: { ma: string; noiDung: string }[] = [];
  if (vis.cost) {
    const p = profitOf(cumulative.revenue, cumulative.cost);
    if (p.laiGop < 0n) canhBao.push({ ma: 'LAI_LUY_KE_AM', noiDung: 'Lãi gộp lũy kế từ đầu dự án đang âm.' });
    const min = config.tySuatLaiGopToiThieuPhanVan;
    if (min !== null && p.tySuatLaiGopPhanVan !== null && p.tySuatLaiGopPhanVan < min) canhBao.push({ ma: 'TY_SUAT_DUOI_NGUONG', noiDung: `Tỷ suất lãi gộp lũy kế dưới ngưỡng cấu hình ${(min / 100).toString().replace('.', ',')}%.` });
    if (forecast && cumulative.cost > forecast.doanhThuDuKien) canhBao.push({ ma: 'CHI_PHI_VUOT_DOANH_THU_DU_KIEN', noiDung: 'Chi phí lũy kế đã vượt doanh thu dự kiến cuối dự án.' });
  }

  return {
    nam: year,
    nhan: MANAGEMENT_FIGURES_LABEL,
    coSoDoanhThu: basis,
    nhanCoSoDoanhThu: `Doanh thu ${BASIS_LABELS[basis]}, phần của 368`,
    duocXemSoTien: vis.money,
    duocXemChiPhi: vis.cost,
    thang,
    luyKeNam: totalView(ytd),
    luyKeTuDauDuAn: { denThang: allKeys.at(-1) ?? null, ...totalView(cumulative) },
    bangHangMuc: { thang: month, dong: hangMuc },
    duBaoCuoi: forecast,
    canhBao,
    ghiChu: [
      `${MANAGEMENT_FIGURES_LABEL} (PL-64, chưa đối chiếu với sổ kế toán).`,
      'Doanh thu là phần của 368 (hợp đồng liên danh chia bằng hàm phân chia có sẵn). Khi hợp đồng có cấu hình thuế và đơn giá đã gồm thuế, doanh thu trước thuế = giá trị × 10.000 ÷ (10.000 + thuế suất), làm tròn một lần mỗi tháng mỗi hợp đồng.',
      `Hợp đồng chưa nhập thuế suất: doanh thu ${VAT_NOT_SPLIT_LABEL}.`,
      'Chi phí là tổng sổ chi phí của dự án trong kỳ (như báo cáo chi phí). Chi phí chung công ty không phân bổ về dự án. Phần mềm không tự ghi doanh thu dở dang: xem thêm cột sản lượng theo nhật ký.',
      `Lãi của một tháng chỉ hiện khi tháng đủ dữ liệu chi phí; chưa đủ thì ghi "${COST_INCOMPLETE_LABEL}".`,
    ],
  };
}

export type ProfitReport = Awaited<ReturnType<typeof buildProfitReport>>;

const num = (v: Money | null | undefined) => (v === null || v === undefined ? null : Number(v));
const pct = (bp: number | null) => (bp === null ? null : bp / 100);

@Controller()
export class ProfitController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * M21-11 (docs/54 mục 6.2, 4.10): danh sách dự án cho mục menu Hiệu quả — mỗi dự án người xem có HIEU_QUA_XEM một dòng: doanh thu, chi phí,
   * lãi gộp, tỷ suất lũy kế từ đầu dự án đến hết năm `nam`, dự báo lãi cuối (hai cột), trạng thái chốt tháng gần nhất. Mỗi dòng đi qua CÙNG
   * hàm `buildProfitReport` với màn hình một dự án (cùng lớp che). Dòng tổng các dự án chỉ trả cho vai trò toàn công ty (mục 4.10).
   */
  @Get('hieu-qua')
  async list(@CurrentUser() me: UserContext, @Query('nam') nam?: string) {
    if (!canAnywhere(me, 'HIEU_QUA_XEM')) throw new ForbiddenException('Bạn không có quyền xem hiệu quả kinh doanh (cần quyền HIEU_QUA_XEM).');
    const scoped = this.prisma.forUser(me);
    const { year } = this.parseQuery(nam, undefined);
    const projects = (await scoped.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } })).filter((p) => can(me, 'HIEU_QUA_XEM', p.id));
    const rows = await Promise.all(projects.map(async (p) => {
      const vis = await profitVisibility(scoped, me, p.id);
      const report = await buildProfitReport(this.prisma, scoped, p.id, year, null, vis, { onlyTotals: true });
      const last = await scoped.profitSnapshot.findFirst({ where: { projectId: p.id }, orderBy: { month: 'desc' }, select: { month: true, status: true } });
      const f = report.duBaoCuoi;
      return {
        duAnId: p.id,
        ma: p.code,
        ten: p.name,
        ...report.luyKeTuDauDuAn,
        duocXemChiPhi: vis.cost,
        duBaoLaiCuoi: f && vis.cost ? { theoDuToanNoiBo: f.theoDuToanNoiBo.laiDuKien, theoDuBaoM12: f.theoDuBaoM12.laiDuKien } : null,
        chotGanNhat: last ? { thang: iso(last.month).slice(0, 7), trangThai: last.status } : null,
        soCanhBao: report.canhBao.length,
      };
    }));
    // Dòng tổng: chỉ vai trò toàn công ty; cộng cột chỉ khi mọi dòng đều xem được cột đó (không cộng lẫn số bị che).
    const sumOf = (pick: (r: (typeof rows)[number]) => Money | null): Money | null => (rows.every((r) => pick(r) !== null) ? rows.reduce((s, r) => s + (pick(r) ?? 0n), 0n) : null);
    const tong = can(me, 'HIEU_QUA_XEM', null) && rows.length
      ? (() => {
        const doanhThu = sumOf((r) => r.doanhThu);
        const chiPhi = sumOf((r) => r.chiPhi);
        const p = doanhThu !== null && chiPhi !== null ? profitOf(doanhThu, chiPhi) : null;
        return { doanhThu, chiPhi, laiGop: p?.laiGop ?? null, tySuatLaiGopPhanVan: p?.tySuatLaiGopPhanVan ?? null };
      })()
      : null;
    return { nam: year, nhan: MANAGEMENT_FIGURES_LABEL, duAn: rows, tong };
  }

  /** Hiệu quả kinh doanh của dự án theo năm (`nam`, mặc định năm nay); bảng hạng mục cả năm hoặc tháng `thang`. */
  @Get('du-an/:projectId/hieu-qua')
  async report(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') nam?: string, @Query('thang') thang?: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const { year, month } = this.parseQuery(nam, thang);
    const vis = await profitVisibility(scoped, me, projectId);
    const report = await buildProfitReport(this.prisma, scoped, projectId, year, month, vis);
    return { ...report, ...(vis.anThauPhu ? { ghiChuChe: 'Dự án có chi phí thầu phụ mà bạn không được xem đơn giá giao thầu (XEM_DON_GIA_GIAO_THAU): chi phí và lãi để trống.' } : {}) };
  }

  /** Xuất Excel qua CÙNG lớp che (người không có HIEU_QUA_XEM: cột doanh thu, chi phí, lãi để trống). Ghi nhật ký truy cập. */
  @Get('du-an/:projectId/hieu-qua/xuat-excel')
  async exportExcel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') nam?: string): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const { year } = this.parseQuery(nam, undefined);
    const vis = await profitVisibility(scoped, me, projectId);
    const view = await buildProfitReport(this.prisma, scoped, projectId, year, null, vis);
    const rows: Record<string, unknown>[] = view.thang.map((t) => ({
      ky: `Tháng ${t.thang}/${view.nam}${t.chot?.trangThai === 'DA_CHOT' ? ' (đã chốt)' : ''}`,
      sanLuong: num(t.sanLuongNhatKy), doanhThu: num(t.doanhThu), chiPhi: num(t.chiPhi), laiGop: num(t.laiGop), tySuat: pct(t.tySuatLaiGopPhanVan),
      ghiChu: [t.duLieuChiPhi && !t.duLieuChiPhi.du ? COST_INCOMPLETE_LABEL : '', t.chuaTachThue ? 'chưa tách thuế GTGT' : '', t.chot?.soGocDaDoi ? 'số gốc đã đổi sau khi chốt' : ''].filter(Boolean).join('; '),
    }));
    const total = (label: string, r: ProfitReport['luyKeNam']) => rows.push({ ky: label, sanLuong: num(r.sanLuongNhatKy), doanhThu: num(r.doanhThu), chiPhi: num(r.chiPhi), laiGop: num(r.laiGop), tySuat: pct(r.tySuatLaiGopPhanVan), ghiChu: r.chuaTachThue ? 'có tháng chưa tách thuế GTGT' : '' });
    total(`Cả năm ${view.nam}`, view.luyKeNam);
    total('Lũy kế từ đầu dự án', view.luyKeTuDauDuAn);
    rows.push({});
    for (const h of view.bangHangMuc.dong) rows.push({ ky: `Hạng mục ${[h.ma, h.ten].filter(Boolean).join(' ')}`, doanhThu: num(h.doanhThu), chiPhi: num(h.chiPhi), laiGop: num(h.laiGop), tySuat: pct(h.tySuatLaiGopPhanVan) });
    const buffer = await writeTableXlsx(
      'Hieu qua',
      `Hiệu quả kinh doanh năm ${view.nam} — ${view.nhan}`,
      [
        { header: 'Kỳ / hạng mục', key: 'ky', width: 36 },
        { header: 'Sản lượng theo nhật ký', key: 'sanLuong', width: 20 },
        { header: 'Doanh thu', key: 'doanhThu', width: 18 },
        { header: 'Chi phí', key: 'chiPhi', width: 18 },
        { header: 'Lãi gộp', key: 'laiGop', width: 18 },
        { header: 'Tỷ suất lãi gộp (%)', key: 'tySuat', width: 16 },
        { header: 'Ghi chú', key: 'ghiChu', width: 36 },
      ],
      rows,
      [
        view.nhanCoSoDoanhThu,
        ...(view.duocXemSoTien ? [] : ['Bạn không được xem doanh thu, chi phí, lãi (quyền HIEU_QUA_XEM): các cột này để trống.']),
        ...(view.duocXemSoTien && !view.duocXemChiPhi ? ['Dự án có chi phí thầu phụ mà bạn không được xem đơn giá giao thầu: chi phí và lãi để trống.'] : []),
        ...view.ghiChu,
      ],
    );
    return new StreamableFile(buffer, { type: XLSX_MIME, disposition: `attachment; filename="hieu-qua-${view.nam}.xlsx"` });
  }

  /** Chốt hiệu quả một tháng đã kết thúc (HIEU_QUA_CHOT), sau khi kỳ quản trị tháng đó đã khóa (M15-3): chụp số tháng và lũy kế. */
  @Post('du-an/:projectId/hieu-qua/chot')
  async close(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'HIEU_QUA_CHOT', projectId);
    const input = parseInput(CloseInput, body);
    const month = parseMonth(input.thang)!;
    if (!monthEnded(month, today())) throw new BadRequestException(`Tháng ${monthText(month)} chưa kết thúc: chỉ chốt được tháng đã qua.`);
    const period = await this.prisma.managementPeriod.findUnique({ where: { month } });
    if (period?.status !== 'KHOA') throw new ConflictException(`Kỳ quản trị tháng ${monthText(month)} chưa khóa: kế toán trưởng khóa kỳ quản trị (Kế toán → Kỳ quản trị) rồi mới chốt hiệu quả tháng.`);
    const existing = await scoped.profitSnapshot.findUnique({ where: { projectId_month: { projectId, month } } });
    if (existing?.status === 'DA_CHOT' && existing.revenueAmount !== null) throw new ConflictException(`Hiệu quả tháng ${monthText(month)} đã chốt; muốn chốt lại thì hủy chốt (có lý do) trước.`);

    const config = await outputConfig(this.prisma);
    const key = input.thang;
    const live = await liveMonths(this.prisma, scoped, projectId, lastIsoOfMonth(month.getUTCFullYear(), month.getUTCMonth() + 1), config.coSoDoanhThu);
    const closed = await closedMonths(scoped, projectId);
    closed.delete(key);
    const fig = live.get(key) ?? emptyMonth(key);
    // Lũy kế từng ô đến cuối tháng: các tháng trước dùng bản chốt nếu có (như báo cáo), tháng này dùng số vừa tính.
    const keys = [...new Set([...live.keys(), ...closed.keys()])].filter((k) => k <= key);
    const cumulative = mergeCells(keys.flatMap((k) => (k === key ? fig : effectiveOf(k, live, closed)).cells));
    const cellKey = (c: ProfitCell) => `${c.wbsNodeId ?? ''}|${c.costCodeId ?? ''}`;
    const monthCells = new Map(fig.cells.map((c) => [cellKey(c), c]));
    const cumCells = new Map(cumulative.map((c) => [cellKey(c), c]));
    const lineKeys = [...new Set([...monthCells.keys(), ...cumCells.keys()])];

    const saved = await scoped.$transaction(async (tx) => {
      const data = {
        status: 'DA_CHOT' as const, revenueBasis: config.coSoDoanhThu, revenueAmount: fig.revenue, costAmount: costOf(fig), outputDiaryAmount: fig.outputDiary, vatNotSplit: fig.vatNotSplit,
        lockedById: me.userId, lockedAt: new Date(), cancelledById: null, cancelledAt: null, cancelReason: null,
      };
      const row = existing ? await tx.profitSnapshot.update({ where: { id: existing.id }, data }) : await tx.profitSnapshot.create({ data: { projectId, month, ...data } });
      await tx.profitSnapshotLine.deleteMany({ where: { snapshotId: row.id } });
      if (lineKeys.length) {
        await tx.profitSnapshotLine.createMany({
          data: lineKeys.map((k) => {
            const c = monthCells.get(k) ?? cumCells.get(k)!;
            return { projectId, snapshotId: row.id, wbsNodeId: c.wbsNodeId, costCodeId: c.costCodeId, amount: monthCells.get(k)?.amount ?? 0n, cumulativeAmount: cumCells.get(k)?.amount ?? 0n };
          }),
        });
      }
      await writeAudit(tx, { entityType: 'ProfitSnapshot', entityId: row.id, action: 'CHOT', projectId, userId: me.userId, before: existing, after: { ...row, soDong: lineKeys.length } });
      return row;
    });
    return { id: saved.id, thang: key, trangThai: saved.status, doanhThu: saved.revenueAmount, chiPhi: saved.costAmount, sanLuongNhatKy: saved.outputDiaryAmount, soDong: lineKeys.length };
  }

  /** Hủy chốt hiệu quả một tháng (HIEU_QUA_CHOT), bắt buộc lý do. Tháng trở về tính trực tiếp từ số gốc. */
  @Post('du-an/:projectId/hieu-qua/huy-chot')
  async cancel(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    requirePermission(me, 'HIEU_QUA_CHOT', projectId);
    const input = parseInput(CancelInput, body);
    const month = parseMonth(input.thang)!;
    const existing = await scoped.profitSnapshot.findUnique({ where: { projectId_month: { projectId, month } } });
    if (!existing || existing.status !== 'DA_CHOT') throw new NotFoundException(`Hiệu quả tháng ${monthText(month)} chưa chốt.`);
    const saved = await scoped.$transaction(async (tx) => {
      const row = await tx.profitSnapshot.update({ where: { id: existing.id }, data: { status: 'HUY_CHOT', cancelledById: me.userId, cancelledAt: new Date(), cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'ProfitSnapshot', entityId: row.id, action: 'HUY_CHOT', projectId, userId: me.userId, before: existing, after: row });
      return row;
    });
    return { id: saved.id, thang: input.thang, trangThai: saved.status, lyDoHuy: saved.cancelReason };
  }

  /** Cấu hình thuế của hợp đồng nhận thầu (xem: HIEU_QUA_XEM hoặc HIEU_QUA_CHOT). */
  @Get('hop-dong/:id/cau-hinh-thue-doanh-thu')
  async vatSetting(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.mainContract(scoped, id);
    if (!can(me, 'HIEU_QUA_XEM', contract.projectId) && !can(me, 'HIEU_QUA_CHOT', contract.projectId)) throw new ForbiddenException('Bạn không có quyền xem cấu hình thuế của hợp đồng (cần quyền HIEU_QUA_XEM).');
    return this.vatView(scoped, contract.id);
  }

  /** Kế toán trưởng (HIEU_QUA_CHOT) nhập thuế suất và cờ đơn giá đã gồm thuế. Thuế suất không có mặc định. */
  @Put('hop-dong/:id/cau-hinh-thue-doanh-thu')
  async updateVatSetting(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const contract = await this.mainContract(scoped, id);
    requirePermission(me, 'HIEU_QUA_CHOT', contract.projectId);
    const input = parseInput(VatInput, body);
    const before = await scoped.contractRevenueSetting.findUnique({ where: { contractId: contract.id } });
    await scoped.$transaction(async (tx) => {
      const data = { priceIncludesVat: input.donGiaGomThue, vatRateBp: input.thueSuatPhanVan, updatedById: me.userId };
      const row = before ? await tx.contractRevenueSetting.update({ where: { id: before.id }, data }) : await tx.contractRevenueSetting.create({ data: { projectId: contract.projectId, contractId: contract.id, ...data } });
      await writeAudit(tx, { entityType: 'ContractRevenueSetting', entityId: row.id, action: before ? 'SUA' : 'LAP', projectId: contract.projectId, userId: me.userId, before, after: row });
    });
    return this.vatView(scoped, contract.id);
  }

  private async vatView(scoped: ScopedPrisma, contractId: string) {
    const row = await scoped.contractRevenueSetting.findUnique({ where: { contractId } });
    const applied = await vatSettingOf(scoped, contractId);
    return {
      hopDongId: contractId,
      donGiaGomThue: row?.priceIncludesVat ?? null,
      thueSuatPhanVan: row?.vatRateBp ?? null,
      apDung: { donGiaGomThue: applied.priceIncludesVat, theoKyThanhToan: applied.theoKyThanhToan, thueSuatPhanVan: applied.vatRateBp },
      nhan: applied.vatRateBp === null ? `Chưa nhập thuế suất: doanh thu ${VAT_NOT_SPLIT_LABEL}.` : null,
      capNhatLuc: row?.updatedAt ?? null,
    };
  }

  private async mainContract(scoped: ScopedPrisma, id: string) {
    const contract = await getContractOr404(scoped, id);
    if (contract.direction !== 'NHAN_THAU') throw new BadRequestException('Cấu hình thuế doanh thu chỉ áp dụng cho hợp đồng nhận thầu.');
    return contract;
  }

  private parseQuery(nam: string | undefined, thang: string | undefined): { year: number; month: number | null } {
    const year = parseInput(zYear, Number(nam ?? today().getUTCFullYear()));
    const month = thang ? parseInput(z.number().int().min(1, 'Tháng phải từ 1 đến 12.').max(12, 'Tháng phải từ 1 đến 12.'), Number(thang)) : null;
    return { year, month };
  }
}
