// M32-9 (docs/67 mục 3.5, 4.5 điểm 1, mục 11 điểm 8, 9; kiểm thử mục 7 số 13–15, 17): báo cáo dựng sẵn nhóm "Báo cáo theo mẫu công ty"
// "Tổng hợp sản xuất kinh doanh năm" (`TONG_HOP_SXKD_NAM`). Không có bảng mới; mỗi số lấy từ đúng hàm của phân hệ gốc (như M25 mục B.4):
// - Sản lượng: dữ kiện M21-3 (`loadContractFacts`) theo thước đo của cấu hình `sanLuong` (mẫu 368: nhật ký đã xác nhận nội bộ), cộng thuế
//   GTGT của hợp đồng (mục 11 điểm 9: mọi cột tiền sau thuế), phần 368 qua hàm chia liên danh (`contractShare`).
// - Doanh thu nghiệm thu với chủ đầu tư: kỳ thanh toán nhận thầu `DUOC_CHAP_NHAN`, `DA_CHOT`, giá trị sau thuế của bảng tổng hợp M4
//   (`loadSummaries`, kỳ đã trình duyệt dùng số đã chụp), xếp năm theo ngày cuối kỳ.
// - Tạm ứng: lần cấp `DA_DUYET` (ngày cấp) và `AdvanceRecovery` (ngày hoàn) của các khoản tạm ứng của hợp đồng.
// - Nợ trên phiếu giá: doanh thu tích lũy − tiền thu (M5 `CashEntry` THU chưa hủy, ngày ≤ đến ngày) đã phân bổ vào các kỳ đó.
// - BHQT: tỷ lệ giữ lại (`Retention`) của hợp đồng nhận thầu (mục 11 điểm 8 — không nhập tay, không có bảng `ProjectReportValue`).
//   Cột luôn có trong khai báo; ẩn hay đổi nhãn bằng bố cục (`anCot`, `nhanCot`) — luồng A chọn thay cho cấu hình `cotTyLe` của mục 3.5.
// - Che: cột giá trị hợp đồng, sản lượng, còn lại chưa thi công theo SAN_LUONG_XEM; doanh thu, tạm ứng, nợ theo DONG_TIEN_XEM; dở dang cần
//   cả hai. Báo cáo nhiều dự án: cột hiện khi có quyền ở ít nhất một dự án trong kết quả; ô của dự án không có quyền để trống (không cộng).
// - Mỗi ô tiền có liên kết nguồn (nhật ký / biên bản / kỳ thanh toán, lần cấp – hoàn ứng, phiên bản hợp đồng, hợp đồng).

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { unitSubtrees } from '../../access/region-scope.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { milestoneRows } from '../../changes/milestone-queries.js';
import { pickEffectiveVersion } from '../../contracts/versioning.js';
import { roundingRuleOf, type Money } from '../../money/money.js';
import { outputConfig } from '../../output/output-config.js';
import type { MainContract } from '../../output/output-actual-queries.js';
import { contractShare, loadContractFacts, todayIso } from '../../output/output-actual-queries.js';
import { loadSummaries } from '../../payments/payment-summary-queries.js';
import { afterCutoff, openingAnnual } from '../../projects/opening-balance-calc.js';
import { loadApprovedOpenings, openingAllocated } from '../../projects/opening-balances.controller.js';
import { CONSTRUCTION_PHASE_CODE } from '../../projects/setup.js';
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
  addSplit,
  ANNUAL_BUSINESS_REPORT_CODE,
  GROUP_CONSTRUCTION, GROUP_OTHER,
  groupOf,
  normalizedAnnualParams,
  outputSplit,
  parseAnnualParams,
  retentionText,
  splitByYear,
  summaryValues,
  totalsOf,
  withVat,
  ZERO_SPLIT,
  type AnnualParams,
  type ProjectFigures,
} from './annual-business-calc.js';

export { ANNUAL_BUSINESS_REPORT_CODE };

const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

export const MEASURE_NAMES = { NHAT_KY: 'nhật ký đã xác nhận', NGHIEM_THU: 'nghiệm thu đã ký', THANH_TOAN_CHOT: 'thanh toán đã chốt' } as const;

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'nam', ten: 'Năm', loai: 'chuoi', batBuoc: true, moTa: 'Năm báo cáo, 4 chữ số (ví dụ 2026).' },
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: false, moTa: 'Để trống = hôm nay; không quá 31/12 của năm báo cáo.' },
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false, moTa: 'Để trống để lấy mọi dự án trong phạm vi quyền.' },
  { ma: 'khuVuc', ten: 'Mã khu vực', loai: 'chuoi', batBuoc: false, moTa: 'Mã đơn vị khu vực (Quản trị → Tổ chức); để trống = mọi khu vực.' },
  { ma: 'doi', ten: 'Mã đội thi công', loai: 'chuoi', batBuoc: false, moTa: 'Mã đội thi công (Quản trị → Tổ chức); để trống = mọi đội.' },
];

const OUT: Pick<ReportColumnDef, 'kieu' | 'quyenXem' | 'coTong' | 'coNguon' | 'doRong'> = { kieu: 'tien', quyenXem: 'SAN_LUONG_XEM', coTong: true, coNguon: true, doRong: 18 };
const CASH: Pick<ReportColumnDef, 'kieu' | 'quyenXem' | 'coTong' | 'coNguon' | 'doRong'> = { kieu: 'tien', quyenXem: 'DONG_TIEN_XEM', coTong: true, coNguon: true, doRong: 18 };

export const ANNUAL_BUSINESS_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'maCongTrinh', ten: 'Mã công trình', kieu: 'chu', doRong: 14 },
  { ma: 'tenCongTrinh', ten: 'Tên công trình', kieu: 'chu', doRong: 40 },
  { ma: 'chuDauTu', ten: 'Chủ đầu tư', kieu: 'chu', doRong: 28 },
  { ma: 'ngayBatDau', ten: 'Ngày bắt đầu', kieu: 'ngay', doRong: 12 },
  { ma: 'ngayKetThuc', ten: 'Ngày kết thúc', kieu: 'ngay', doRong: 12 },
  { ma: 'giaTriHopDong', ten: 'Giá trị xây lắp hợp đồng', ...OUT },
  { ma: 'slDenHetNamTruoc', ten: 'Sản lượng đến hết năm trước', ...OUT },
  { ma: 'slTrongNam', ten: 'Sản lượng lũy kế năm', ...OUT },
  { ma: 'slTichLuy', ten: 'Sản lượng tích lũy công trình', ...OUT },
  { ma: 'dtDenHetNamTruoc', ten: 'Doanh thu nghiệm thu đến hết năm trước', ...CASH },
  { ma: 'dtTrongNam', ten: 'Doanh thu nghiệm thu trong năm', ...CASH },
  { ma: 'dtTichLuy', ten: 'Doanh thu nghiệm thu tích lũy', ...CASH },
  { ma: 'tuDauKy', ten: 'Dư tạm ứng đầu kỳ', ...CASH },
  { ma: 'tuTrongNam', ten: 'Tạm ứng nhận trong năm', ...CASH },
  { ma: 'huTrongNam', ten: 'Hoàn ứng trong kỳ', ...CASH },
  { ma: 'tuConLai', ten: 'Tạm ứng còn lại', ...CASH, coNguon: false },
  { ma: 'conLaiChuaThiCong', ten: 'Giá trị còn lại chưa thi công', ...OUT, coNguon: false },
  { ma: 'doDang', ten: 'Dở dang (sản lượng − doanh thu)', ...CASH, coNguon: false },
  { ma: 'noPhieuGia', ten: 'Nợ trên phiếu giá', ...CASH },
  { ma: 'tyLeGiuLai', ten: 'Tỷ lệ giữ lại bảo hành (BHQT)', kieu: 'chu', coNguon: true, doRong: 14 },
  { ma: 'ghiChu', ten: 'Ghi chú', kieu: 'chu', doRong: 24 },
];

const OUTPUT_COLS = ['giaTriHopDong', 'slDenHetNamTruoc', 'slTrongNam', 'slTichLuy', 'conLaiChuaThiCong'] as const;
const CASH_COLS = ['dtDenHetNamTruoc', 'dtTrongNam', 'dtTichLuy', 'tuDauKy', 'tuTrongNam', 'huTrongNam', 'tuConLai', 'noPhieuGia'] as const;
const MONEY_COLS = ANNUAL_BUSINESS_COLUMNS.filter((c) => c.kieu === 'tien').map((c) => c.ma);

export interface ProjectRow {
  id: string;
  code: string;
  name: string;
  phaseCode: string | null;
  investorId: string | null;
}

export interface ProjectLoad {
  figures: ProjectFigures;
  start: string | null;
  end: string | null;
  investor: string | null;
  retention: string;
  noVat: string[];
  contracts: number;
  /** M32-16: số đầu kỳ đã duyệt của dự án (ngày chốt; có cộng vào kỳ báo cáo này không). */
  opening: { cutoffIso: string; applied: boolean } | null;
}

export type Collect = (cot: string, rec: Omit<ReportSourceRecord, 'duocMo' | 'duongDan' | 'ghiChu' | 'loaiChiTiet' | 'soLuong'> & { path: string; loaiChiTiet?: string | null }) => void;

/** Nạp số của một dự án: mọi hợp đồng nhận thầu (M32-11 dùng lại cho KE_HOACH_SXKD_NAM). `collect` (khi xem nguồn) nhận từng bản ghi gốc đã góp vào ô. */
export async function loadProject(ctx: ReportRunContext, project: ProjectRow, p: AnnualParams, measure: keyof typeof MEASURE_NAMES, collect: Collect | null): Promise<ProjectLoad> {
  const yearStart = `${p.year}-01-01`;
  const to = day(p.toIso);
  const contracts = (await ctx.scoped.contract.findMany({ where: { projectId: project.id, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' } })) as (MainContract & { partyAId: string; effectiveDate: Date | null })[];
  const figures: ProjectFigures = { contractValue: null, output: { ...ZERO_SPLIT }, revenue: { ...ZERO_SPLIT }, advanceIn: { ...ZERO_SPLIT }, advanceOut: { ...ZERO_SPLIT }, collected: 0n };
  const rates: (number | null)[] = [];
  const noVat: string[] = [];
  let start: string | null = null;
  let end: string | null = null;
  const inYear = (d: string) => d >= yearStart;
  // M32-16: số đầu kỳ đã duyệt — chứng từ phần mềm có ngày ≤ ngày chốt đã nằm trong số đầu kỳ nên bỏ (không cộng hai lần).
  const opening = (await loadApprovedOpenings(ctx.scoped, [project.id])).get(project.id) ?? null;
  const cutoff = opening?.cutoffIso ?? null;
  const keep = (d: string) => afterCutoff(d, cutoff);

  for (const contract of contracts) {
    const { share } = await contractShare(ctx.prisma, ctx.scoped, contract);
    const rule = roundingRuleOf(contract);
    const gross = (amount: Money) => withVat(amount, contract.vatRateBp, rule);
    if (contract.vatRateBp === null) noVat.push(contract.number);
    const contractPath = `hop-dong/${contract.id}`;

    // Ngày bắt đầu, kết thúc: ngày hiệu lực (hoặc ký) sớm nhất; ngày hoàn thành hiện hành (đã cộng gia hạn M11) muộn nhất tại đến ngày.
    const begin = iso(contract.effectiveDate ?? contract.signedDate);
    if (!start || begin < start) start = begin;
    for (const m of await milestoneRows(ctx.scoped, { contractId: contract.id }, to)) {
      if (m.loai !== 'HOAN_THANH') continue;
      const d = iso(m.ngayHienHanh);
      if (!end || d > end) end = d;
    }

    // Giá trị hợp đồng: phiên bản hiệu lực tại đến ngày (giá trị hợp đồng đã gồm thuế — là trần của lũy kế sau thuế M4).
    const versions = await ctx.scoped.contractVersion.findMany({ where: { contractId: contract.id } });
    const effective = pickEffectiveVersion(versions, to);
    if (effective) {
      const own = share(effective.value);
      figures.contractValue = (figures.contractValue ?? 0n) + own;
      collect?.('giaTriHopDong', { id: contract.id, loai: 'PHIEN_BAN_HOP_DONG', soHieu: `${contract.number}${effective.number ? ` — ${effective.number}` : ''}`, ngay: iso(effective.effectiveDate!), dienGiai: `Phiên bản hiệu lực của hợp đồng ${contract.number}`, giaTri: own, path: `${contractPath}/phien-ban` });
    }

    // Sản lượng (dữ kiện M21-3 từ đầu dự án đến đến ngày).
    const loaded = await loadContractFacts(ctx.scoped, contract, null, to);
    const facts = loaded.facts.filter((f) => keep(f.date));
    figures.output = addSplit(figures.output, outputSplit(facts, measure, yearStart, p.toIso, gross, share));
    if (collect) {
      const bySource = new Map<string, Money>();
      for (const f of facts) if (f.measure === measure) bySource.set(f.sourceId, (bySource.get(f.sourceId) ?? 0n) + f.amount);
      for (const [id, raw] of bySource) {
        const label = loaded.labels.get(id)!;
        const own = share(gross(raw));
        const path = label.loai === 'NHAT_KY' ? `nhat-ky/${id}` : label.loai === 'BIEN_BAN_NGHIEM_THU' ? `nghiem-thu/${id}` : `thanh-toan/${id}`;
        const rec = { id, loai: label.loai, soHieu: label.nhan, ngay: label.ngay, dienGiai: `Hợp đồng ${contract.number}`, giaTri: own, path };
        collect(inYear(label.ngay) ? 'slTrongNam' : 'slDenHetNamTruoc', rec);
        collect('slTichLuy', rec);
      }
    }

    // Doanh thu: kỳ được chấp nhận / đã chốt, ngày cuối kỳ ≤ đến ngày, giá trị sau thuế (số đã chụp).
    const periods = await ctx.scoped.paymentPeriod.findMany({
      where: { contractId: contract.id, status: { in: ['DUOC_CHAP_NHAN', 'DA_CHOT'] }, toDate: { lte: to } },
      select: { id: true, periodNo: true, toDate: true },
      orderBy: { periodNo: 'asc' },
    });
    if (periods.length) {
      const summaries = await loadSummaries(ctx.scoped, contract);
      const items = periods.map((x) => ({ id: x.id, periodNo: x.periodNo, date: iso(x.toDate), amount: summaries.get(x.id)?.gross ?? 0n })).filter((x) => keep(x.date));
      figures.revenue = addSplit(figures.revenue, splitByYear(items, yearStart, p.toIso, share));
      const allocations = await ctx.scoped.cashAllocation.findMany({
        where: { paymentPeriodId: { in: items.map((x) => x.id) }, cashEntry: { direction: 'THU', cancelledAt: null, date: { lte: to } } },
        select: { paymentPeriodId: true, amount: true },
      });
      const paid = new Map<string, Money>();
      for (const a of allocations) paid.set(a.paymentPeriodId!, (paid.get(a.paymentPeriodId!) ?? 0n) + a.amount);
      for (const item of items) {
        const ownPaid = share(paid.get(item.id) ?? 0n);
        figures.collected += ownPaid;
        if (collect) {
          const own = share(item.amount);
          const rec = { id: item.id, loai: 'KY_THANH_TOAN', soHieu: `Kỳ thanh toán số ${item.periodNo}`, ngay: item.date, dienGiai: `Hợp đồng ${contract.number}`, giaTri: own, path: `thanh-toan/${item.id}` };
          collect(inYear(item.date) ? 'dtTrongNam' : 'dtDenHetNamTruoc', rec);
          collect('dtTichLuy', rec);
          if (own !== ownPaid) collect('noPhieuGia', { ...rec, giaTri: own - ownPaid, dienGiai: `Hợp đồng ${contract.number}: giá trị kỳ trừ tiền đã thu phân bổ vào kỳ` });
        }
      }
    }

    // Tạm ứng – hoàn ứng.
    const advances = await ctx.scoped.advance.findMany({ where: { contractId: contract.id }, include: { disbursements: true, recoveries: true }, orderBy: { createdAt: 'asc' } });
    const ins = advances.flatMap((a) => a.disbursements.filter((d) => d.status === 'DA_DUYET').map((d) => ({ id: d.id, date: iso(d.date), amount: d.amount, document: d.document }))).filter((d) => keep(d.date));
    const outs = advances.flatMap((a) => a.recoveries.map((r) => ({ id: r.id, date: iso(r.date), amount: r.amount, document: r.periodRef ?? r.note ?? 'Hoàn ứng' }))).filter((r) => keep(r.date));
    figures.advanceIn = addSplit(figures.advanceIn, splitByYear(ins, yearStart, p.toIso, share));
    figures.advanceOut = addSplit(figures.advanceOut, splitByYear(outs, yearStart, p.toIso, share));
    if (collect) {
      for (const d of ins) {
        if (d.date > p.toIso) continue;
        const rec = { id: contract.id, loai: 'TAM_UNG', loaiChiTiet: 'CAP_TAM_UNG', soHieu: d.document, ngay: d.date, dienGiai: `Cấp tạm ứng — hợp đồng ${contract.number}`, giaTri: share(d.amount), path: contractPath };
        collect(inYear(d.date) ? 'tuTrongNam' : 'tuDauKy', rec);
      }
      for (const r of outs) {
        if (r.date > p.toIso) continue;
        const rec = { id: contract.id, loai: 'TAM_UNG', loaiChiTiet: 'HOAN_UNG', soHieu: r.document, ngay: r.date, dienGiai: `Hoàn ứng — hợp đồng ${contract.number}`, giaTri: share(r.amount), path: contractPath };
        if (inYear(r.date)) collect('huTrongNam', rec);
        else collect('tuDauKy', { ...rec, giaTri: -rec.giaTri });
      }
    }

    // BHQT: tỷ lệ giữ lại của hợp đồng (không khai = 0%).
    const retention = await ctx.scoped.retention.findUnique({ where: { contractId: contract.id }, select: { rateBp: true } });
    rates.push(retention?.rateBp ?? null);
    collect?.('tyLeGiuLai', { id: contract.id, loai: 'HOP_DONG', soHieu: contract.number, ngay: begin, dienGiai: `Tỷ lệ giữ lại ${retentionText([retention?.rateBp ?? null])}`, giaTri: null, path: contractPath });
  }

  // M32-16: cộng số đầu kỳ (đã là phần của 368, sau thuế — không chia, không cộng thuế lại).
  const add = opening ? openingAnnual(opening, p.year, p.toIso) : null;
  if (opening && add) {
    figures.output = addSplit(figures.output, add.output);
    figures.revenue = addSplit(figures.revenue, add.revenue);
    figures.advanceIn = addSplit(figures.advanceIn, add.advanceIn);
    figures.advanceOut = addSplit(figures.advanceOut, add.advanceOut);
    figures.collected += add.collected;
    // M32-16f: tiền thu sau ngày chốt (đến ngày báo cáo) đã phân bổ vào nợ phiếu giá đầu kỳ — trừ khỏi nợ (phần của 368, không chia lại).
    const paidOpening = await openingAllocated(ctx.scoped, opening.id, { toIso: p.toIso });
    figures.collected += paidOpening.amount;
    if (collect) {
      const rec = (giaTri: Money, dienGiai: string) => ({ id: opening.id, loai: 'SO_DAU_KY', soHieu: `Số đầu kỳ đến ${opening.cutoffIso.split('-').reverse().join('/')}`, ngay: opening.cutoffIso, dienGiai, giaTri, path: `du-an/${project.id}/so-dau-ky` });
      const pair = (beforeCol: string, inCol: string, totalCol: string | null, s: { before: Money; inYear: Money }, what: string) => {
        if (s.before) collect(beforeCol, rec(s.before, `${what} — số đầu kỳ, trước năm ${p.year}`));
        if (s.inYear) collect(inCol, rec(s.inYear, `${what} — số đầu kỳ, năm ${p.year} đến ngày chốt`));
        if (totalCol && s.before + s.inYear) collect(totalCol, rec(s.before + s.inYear, `${what} — số đầu kỳ`));
      };
      pair('slDenHetNamTruoc', 'slTrongNam', 'slTichLuy', add.output, 'Sản lượng');
      pair('dtDenHetNamTruoc', 'dtTrongNam', 'dtTichLuy', add.revenue, 'Doanh thu nghiệm thu');
      if (add.advanceIn.before - add.advanceOut.before) collect('tuDauKy', rec(add.advanceIn.before - add.advanceOut.before, 'Dư tạm ứng đầu năm — số đầu kỳ'));
      if (add.advanceIn.inYear) collect('tuTrongNam', rec(add.advanceIn.inYear, 'Tạm ứng nhận trong năm — số đầu kỳ'));
      if (add.advanceOut.inYear) collect('huTrongNam', rec(add.advanceOut.inYear, 'Hoàn ứng trong năm — số đầu kỳ'));
      const unpaid = add.revenue.before + add.revenue.inYear - add.collected;
      if (unpaid) collect('noPhieuGia', rec(unpaid, 'Nợ trên phiếu giá tại ngày chốt — số đầu kỳ'));
      for (const r of paidOpening.rows) {
        collect('noPhieuGia', { id: r.cashEntryId, loai: 'THU_CHI', soHieu: r.documentRef, ngay: r.dateIso, dienGiai: 'Tiền thu sau ngày chốt trả nợ phiếu giá đầu kỳ', giaTri: -r.amount, path: `du-an/${project.id}/so-dau-ky` });
      }
    }
  }

  const investorId = project.investorId ?? contracts[0]?.partyAId ?? null;
  const investor = investorId ? ((await ctx.prisma.partner.findUnique({ where: { id: investorId }, select: { name: true } }))?.name ?? null) : null;
  return { figures, start, end, investor, retention: retentionText(rates), noVat, contracts: contracts.length, opening: opening ? { cutoffIso: opening.cutoffIso, applied: add !== null } : null };
}

/** Dự án đưa vào báo cáo: trong phạm vi DU_AN_XEM, lọc dự án / khu vực / đội (đơn vị và đơn vị con còn hiệu lực). */
export async function projectsOf(ctx: ReportRunContext, p: AnnualParams): Promise<ProjectRow[]> {
  const where: Record<string, unknown> = {};
  if (p.projectId) where.id = p.projectId;
  for (const [code, field, type, label] of [[p.khuVuc, 'regionUnitId', 'KHU_VUC', 'khu vực'], [p.doi, 'teamUnitId', 'DOI_THI_CONG', 'đội thi công']] as const) {
    if (!code) continue;
    const unit = await ctx.prisma.orgUnit.findUnique({ where: { code }, select: { id: true, type: true } });
    if (!unit || unit.type !== type) throw new BadRequestException(`Không tìm thấy ${label} có mã "${code}".`);
    const tree = (await unitSubtrees(ctx.prisma, [unit.id])).get(unit.id) ?? new Set<string>();
    where[field] = { in: [...tree] };
  }
  const rows = await ctx.scoped.project.findMany({ where, select: { id: true, code: true, name: true, phaseCode: true, investorId: true }, orderBy: { code: 'asc' } });
  const visible = rows.filter((r) => can(ctx.me, 'DU_AN_XEM', r.id));
  if (p.projectId && !visible.length) throw new NotFoundException('Không tìm thấy dự án.');
  return visible;
}

export async function measureOf(ctx: ReportRunContext): Promise<keyof typeof MEASURE_NAMES> {
  return (await outputConfig(ctx.prisma)).thuocDoHoanThanhKeHoach;
}

function parseRowKey(dongKey: string): string {
  const m = /^DA:([0-9a-f-]{36})$/i.exec(dongKey);
  if (!m) throw new BadRequestException('Khóa dòng (dongKey) phải có dạng "DA:<mã dự án>".');
  return m[1]!;
}

export const annualBusinessReport: ReportDefinition = {
  ma: ANNUAL_BUSINESS_REPORT_CODE,
  ten: 'Tổng hợp sản xuất kinh doanh năm',
  nhom: 'MAU_CONG_TY',
  moTa: 'Mỗi dòng một công trình: giá trị hợp đồng, sản lượng, doanh thu nghiệm thu với chủ đầu tư, tạm ứng – hoàn ứng, giá trị còn lại, dở dang, nợ trên phiếu giá, tỷ lệ giữ lại (BHQT); nhóm theo giai đoạn dự án.',
  cachTinh:
    'Mọi cột tiền là giá trị sau thuế, phần của 368 (hợp đồng liên danh qua hàm chia có sẵn). Sản lượng = dữ kiện của màn hình Sản lượng (M21-3) theo thước đo cấu hình sản lượng, cộng thuế GTGT của hợp đồng trên từng tháng. Doanh thu = giá trị sau thuế của kỳ thanh toán nhận thầu được chấp nhận hoặc đã chốt (số đã chụp), xếp năm theo ngày cuối kỳ. Dư tạm ứng đầu kỳ = tạm ứng đã cấp − đã hoàn đến hết năm trước; còn lại = đầu kỳ + nhận trong năm − hoàn trong năm. Còn lại chưa thi công = giá hợp đồng (phiên bản hiệu lực tại đến ngày) − sản lượng tích lũy. Dở dang = sản lượng tích lũy − doanh thu tích lũy. Nợ trên phiếu giá = doanh thu tích lũy − tiền đã thu phân bổ vào các kỳ đó. BHQT = tỷ lệ giữ lại của hợp đồng nhận thầu. Năm theo ngày Việt Nam của chứng từ. Dự án có số liệu đầu kỳ đã duyệt (khi chuyển sang phần mềm): cộng số lũy kế đến ngày chốt với số phát sinh trong phần mềm sau ngày chốt; nợ trên phiếu giá đầu kỳ cộng vào nợ.',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ANNUAL_BUSINESS_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DU_AN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const p = parseAnnualParams(rawParams, todayIso());
    const params = normalizedAnnualParams(p);
    const measure = await measureOf(ctx);
    const projects = await projectsOf(ctx, p);

    const built: { group: string; code: string; row: ReportOutputRow }[] = [];
    let anyOutput = false;
    let anyCash = false;
    let hiddenOutput = 0;
    let hiddenCash = 0;
    /** GY-0040c: dự án còn trống giai đoạn; nói rõ trong ghi chú để không tưởng nhóm "đang thi công" bị mất số. */
    const noPhase: string[] = [];
    const noVat: string[] = [];
    let negativeWip = 0;
    const openingUsed: string[] = [];
    const openingLater: string[] = [];
    for (const project of projects) {
      const load = await loadProject(ctx, project, p, measure, null);
      if (!load.contracts && !load.opening) continue;
      if (load.opening) (load.opening.applied ? openingUsed : openingLater).push(`${project.code} (${load.opening.cutoffIso.split('-').reverse().join('/')})`);
      const showOut = can(ctx.me, 'SAN_LUONG_XEM', project.id);
      const showCash = can(ctx.me, 'DONG_TIEN_XEM', project.id);
      anyOutput ||= showOut;
      anyCash ||= showCash;
      if (!showOut) hiddenOutput += 1;
      if (!showCash) hiddenCash += 1;
      noVat.push(...load.noVat);
      const v = summaryValues(load.figures);
      const key = `DA:${project.id}`;
      const o: ReportOutputRow['o'] = {
        maCongTrinh: project.code, tenCongTrinh: project.name, chuDauTu: load.investor ?? '', ngayBatDau: load.start, ngayKetThuc: load.end,
        tyLeGiuLai: load.retention, ghiChu: '',
      };
      for (const c of OUTPUT_COLS) o[c] = showOut ? v[c] : null;
      for (const c of CASH_COLS) o[c] = showCash ? v[c] : null;
      o.doDang = showOut && showCash ? v.doDang : null;
      if (showOut && showCash && v.doDang < 0n) {
        o.ghiChu = 'Doanh thu vượt sản lượng';
        negativeWip += 1;
      }
      const nguon: ReportOutputRow['nguon'] = {};
      for (const c of ANNUAL_BUSINESS_COLUMNS) {
        if (!c.coNguon) continue;
        const value = o[c.ma];
        if (value === null || value === undefined || value === '' || value === 0n) continue;
        nguon[c.ma] = { dongKey: key, cot: c.ma, duongDanApi: buildSourceApiPath(ANNUAL_BUSINESS_REPORT_CODE, params, key, c.ma) };
      }
      const group = groupOf(project.phaseCode, CONSTRUCTION_PHASE_CODE);
      if (!project.phaseCode) noPhase.push(project.code);
      built.push({ group, code: project.code, row: { key, nhom: group, o, nguon } });
    }
    // Nhóm "đang thi công" lên trước, trong nhóm theo mã công trình.
    built.sort((a, b) => Number(b.group === GROUP_CONSTRUCTION) - Number(a.group === GROUP_CONSTRUCTION) || a.code.localeCompare(b.code, 'vi'));
    const dong = built.map((b) => b.row);

    const visibleColumns = ANNUAL_BUSINESS_COLUMNS.filter((c) => !c.quyenXem || (c.quyenXem === 'SAN_LUONG_XEM' ? anyOutput : anyCash));
    // Cột bị che hẳn (không có quyền ở dự án nào) không có mặt trong ô và liên kết nguồn (như các báo cáo khác).
    const visibleCodes = new Set(visibleColumns.map((c) => c.ma));
    for (const row of dong) {
      for (const k of Object.keys(row.o)) if (!visibleCodes.has(k)) delete row.o[k];
      for (const k of Object.keys(row.nguon)) if (!visibleCodes.has(k)) delete row.nguon[k];
    }
    const visibleMoney = visibleColumns.filter((c) => c.kieu === 'tien').map((c) => c.ma);
    const tong: ReportRunOutput['tong'] = totalsOf(dong, visibleMoney);
    const opened: Permission[] = [...(anyOutput ? (['SAN_LUONG_XEM'] as Permission[]) : []), ...(anyCash ? (['DONG_TIEN_XEM'] as Permission[]) : [])];

    const ghiChu: string[] = [
      `Sản lượng theo ${MEASURE_NAMES[measure]} (cấu hình sản lượng), đã cộng thuế GTGT của hợp đồng.`,
      'Mọi cột tiền là giá trị sau thuế, phần của 368. Số liệu quản trị, không phải báo cáo theo mẫu nhà nước.',
      ...(noPhase.length ? [`Dự án chưa ghi giai đoạn nên xếp vào "${GROUP_OTHER}" (ghi ở trang dự án, khung "Thông tin thêm của dự án"): ${noPhase.join(', ')}.`] : []),
      ...(noVat.length ? [`Hợp đồng chưa khai thuế suất GTGT nên sản lượng giữ theo đơn giá hợp đồng: ${[...new Set(noVat)].join(', ')}.`] : []),
      ...(openingUsed.length ? [`Có cộng số đầu kỳ đã duyệt (số lũy kế đến ngày chốt khi chuyển sang phần mềm; chứng từ phần mềm đến ngày chốt không cộng lại): ${openingUsed.join(', ')}.`] : []),
      ...(openingLater.length ? [`Đến ngày báo cáo trước ngày chốt số đầu kỳ nên chưa có số liệu: ${openingLater.join(', ')}.`] : []),
      ...(negativeWip ? [`Có ${negativeWip} công trình doanh thu vượt sản lượng (dở dang âm).`] : []),
      ...(hiddenOutput && anyOutput ? [`${hiddenOutput} công trình để trống cột giá trị hợp đồng, sản lượng vì tài khoản không có quyền xem giá trị sản lượng (SAN_LUONG_XEM) ở dự án đó.`] : []),
      ...(hiddenCash && anyCash ? [`${hiddenCash} công trình để trống cột doanh thu, tạm ứng, nợ vì tài khoản không có quyền xem dòng tiền (DONG_TIEN_XEM) ở dự án đó.`] : []),
      ...(!anyOutput ? ['Các cột giá trị hợp đồng, sản lượng đã được ẩn (cần quyền SAN_LUONG_XEM).'] : []),
      ...(!anyCash ? ['Các cột doanh thu, tạm ứng, dở dang, nợ đã được ẩn (cần quyền DONG_TIEN_XEM).'] : []),
    ];

    return {
      maBaoCao: ANNUAL_BUSINESS_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: params,
      nhanThamSo: [`Năm ${p.year}`, `đến ngày ${p.toIso.split('-').reverse().join('/')}`, ...(p.khuVuc ? [`khu vực ${p.khuVuc}`] : []), ...(p.doi ? [`đội ${p.doi}`] : []), p.projectId ? `${projects.length} dự án đã chọn` : 'mọi dự án trong phạm vi quyền'].join('; '),
      projectId: p.projectId,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: visibleColumns,
      daCheCot: visibleColumns.length < ANNUAL_BUSINESS_COLUMNS.length || hiddenOutput > 0 || hiddenCash > 0,
      quyenCotDaMo: opened,
      dong,
      tong,
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parseAnnualParams(rawParams, todayIso());
    const colDef = ANNUAL_BUSINESS_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const projectId = parseRowKey(dongKey);
    const project = (await projectsOf(ctx, p)).find((x) => x.id === projectId);
    if (!project) throw new NotFoundException('Dự án không có trong báo cáo này.');
    if (colDef.quyenXem && !can(ctx.me, colDef.quyenXem, project.id)) {
      throw new ForbiddenException(`Bạn không có quyền xem nguồn của cột này (cần quyền ${colDef.quyenXem}).`);
    }
    const canOpen = can(ctx.me, 'DU_AN_XEM', project.id);
    const banGhi: ReportSourceRecord[] = [];
    let total = 0n;
    const collect: Collect = (c, rec) => {
      if (c !== cot) return;
      const { path, loaiChiTiet, ...rest } = rec;
      if (rec.giaTri !== null) total += rec.giaTri;
      banGhi.push({ ...rest, id: canOpen ? rest.id : null, loaiChiTiet: loaiChiTiet ?? null, soLuong: null, duocMo: canOpen, duongDan: canOpen ? path : null, ghiChu: canOpen ? null : 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.' });
    };
    await loadProject(ctx, project, p, await measureOf(ctx), collect);
    banGhi.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.soHieu.localeCompare(b.soHieu, 'vi'));
    const money = MONEY_COLS.includes(cot);
    return { maBaoCao: ANNUAL_BUSINESS_REPORT_CODE, dongKey, cot, tenCot: colDef.ten, tongSoBanGhi: banGhi.length, tongSoLuong: null, tongGiaTri: money ? total : null, banGhi };
  },
};
