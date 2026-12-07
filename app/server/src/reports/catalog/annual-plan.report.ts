// M32-11 (docs/67 mục 3.5, 4.5 điểm 3, 6.11; kiểm thử mục 7 số 13, 14, 17): báo cáo dựng sẵn nhóm "Báo cáo theo mẫu công ty"
// "Kế hoạch sản xuất kinh doanh năm" (`KE_HOACH_SXKD_NAM`). Không có bảng báo cáo mới; mỗi số lấy từ đúng hàm của phân hệ gốc:
// - Thực hiện (giá trị hợp đồng, sản lượng, doanh thu đến hết năm trước và lũy kế năm): dùng lại `loadProject` của báo cáo tổng hợp
//   M32-9 (sản lượng M21-3 theo thước đo cấu hình, doanh thu kỳ được chấp nhận M4) — cùng số, cùng quy ước sau thuế, phần 368.
// - Kế hoạch thi công năm = Σ `amount`, kế hoạch nghiệm thu năm = Σ `plannedAcceptanceAmount` của dòng phiên bản kế hoạch sản lượng
//   đã duyệt có hiệu lực (M21) của từng hợp đồng nhận thầu.
// - Nhóm I: dự án có kế hoạch năm đã duyệt hoặc đang thi công; nhóm II "Công trình dự kiến thực hiện trong năm": dự án có kế hoạch nhưng
//   chưa có thực hiện, và gói thầu dự kiến trúng (cơ hội có trạng thái trong cấu hình `baoCao.keHoachSxkd.trangThaiCoHoiDuKien`,
//   `planYear = nam`, chưa chuyển thành dự án). Gói thầu chỉ hiện cho người xem được cơ hội dự thầu (DAU_THAU_XEM / DAU_THAU_SUA) và khi
//   không lọc theo dự án, khu vực, đội (cơ hội chưa gắn dự án, khu vực).
// - Khối ký (Phòng Tổng hợp lập, Giám đốc duyệt) nằm trong bố cục mẫu 368 — chỉ là dòng chữ trong tệp, không phải chữ ký số.
// - Che: giá trị hợp đồng, sản lượng theo SAN_LUONG_XEM; doanh thu theo DONG_TIEN_XEM; dở dang đầu năm cần cả hai (như M32-9). Dòng gói
//   thầu: cột sản lượng hiện khi người xem có SAN_LUONG_XEM ở bất kỳ phạm vi nào, cột doanh thu khi có DONG_TIEN_XEM ở bất kỳ phạm vi nào.

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { roundingRuleOf, type Money } from '../../money/money.js';
import type { MainContract } from '../../output/output-actual-queries.js';
import { contractShare, todayIso } from '../../output/output-actual-queries.js';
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
import { normalizedAnnualParams, parseAnnualParams, summaryValues, totalsOf, withVat, type AnnualParams } from './annual-business-calc.js';
import { loadProject, measureOf, MEASURE_NAMES, projectsOf, type Collect, type ProjectRow } from './annual-business.report.js';
import { ANNUAL_PLAN_REPORT_CODE, bidValues, GROUP_EXPECTED, GROUP_PLANNED, pickPlanVersion, planGroupOf, planTotals, planValues, type PlanTotals } from './annual-plan-calc.js';

export { ANNUAL_PLAN_REPORT_CODE };

const iso = (d: Date) => d.toISOString().slice(0, 10);

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'nam', ten: 'Năm', loai: 'chuoi', batBuoc: true, moTa: 'Năm kế hoạch, 4 chữ số (ví dụ 2026).' },
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: false, moTa: 'Ngày chốt số thực hiện; để trống = hôm nay; không quá 31/12 của năm.' },
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false, moTa: 'Để trống để lấy mọi dự án trong phạm vi quyền (và gói thầu dự kiến trúng).' },
  { ma: 'khuVuc', ten: 'Mã khu vực', loai: 'chuoi', batBuoc: false, moTa: 'Mã đơn vị khu vực (Quản trị → Tổ chức); để trống = mọi khu vực.' },
  { ma: 'doi', ten: 'Mã đội thi công', loai: 'chuoi', batBuoc: false, moTa: 'Mã đội thi công (Quản trị → Tổ chức); để trống = mọi đội.' },
];

type MoneyCol = Pick<ReportColumnDef, 'kieu' | 'quyenXem' | 'coTong' | 'coNguon' | 'doRong'>;
const OUT: MoneyCol = { kieu: 'tien', quyenXem: 'SAN_LUONG_XEM', coTong: true, coNguon: true, doRong: 18 };
const CASH: MoneyCol = { kieu: 'tien', quyenXem: 'DONG_TIEN_XEM', coTong: true, coNguon: true, doRong: 18 };

export const ANNUAL_PLAN_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'maCongTrinh', ten: 'Mã công trình', kieu: 'chu', doRong: 14 },
  { ma: 'tenCongTrinh', ten: 'Tên công trình', kieu: 'chu', doRong: 40 },
  { ma: 'chuDauTu', ten: 'Chủ đầu tư', kieu: 'chu', doRong: 28 },
  { ma: 'giaTriHopDong', ten: 'Giá trị hợp đồng', ...OUT },
  { ma: 'slDenHetNamTruoc', ten: 'Sản lượng thực hiện đến hết năm trước', ...OUT },
  { ma: 'slConLaiDauNam', ten: 'Sản lượng còn lại chưa thi công đầu năm', ...OUT, coNguon: false },
  { ma: 'slKeHoachNam', ten: 'Kế hoạch thi công năm', ...OUT },
  { ma: 'slLuyKeNam', ten: 'Sản lượng lũy kế thực hiện năm', ...OUT },
  { ma: 'slConLaiKeHoach', ten: 'Sản lượng còn lại so kế hoạch', ...OUT, coNguon: false },
  { ma: 'dtDenHetNamTruoc', ten: 'Doanh thu thực hiện đến hết năm trước', ...CASH },
  { ma: 'dtDoDangDauNam', ten: 'Dở dang đầu năm (sản lượng − doanh thu)', ...CASH, coNguon: false },
  { ma: 'dtKeHoachNam', ten: 'Kế hoạch nghiệm thu năm', ...CASH },
  { ma: 'dtLuyKeNam', ten: 'Doanh thu lũy kế năm', ...CASH },
  { ma: 'dtConLaiKeHoach', ten: 'Doanh thu còn lại so kế hoạch', ...CASH, coNguon: false },
  { ma: 'ghiChu', ten: 'Ghi chú', kieu: 'chu', doRong: 24 },
];

const OUTPUT_COLS = ['giaTriHopDong', 'slDenHetNamTruoc', 'slConLaiDauNam', 'slKeHoachNam', 'slLuyKeNam', 'slConLaiKeHoach'] as const;
const CASH_COLS = ['dtDenHetNamTruoc', 'dtKeHoachNam', 'dtLuyKeNam', 'dtConLaiKeHoach'] as const;
const MONEY_COLS = ANNUAL_PLAN_COLUMNS.filter((c) => c.kieu === 'tien').map((c) => c.ma);
/** Cột của báo cáo tổng hợp M32-9 → cột của báo cáo này (cùng nguồn). */
const FROM_ANNUAL: Record<string, string> = { giaTriHopDong: 'giaTriHopDong', slDenHetNamTruoc: 'slDenHetNamTruoc', slTrongNam: 'slLuyKeNam', dtDenHetNamTruoc: 'dtDenHetNamTruoc', dtTrongNam: 'dtLuyKeNam' };

/** Kế hoạch năm của một dự án: cộng phiên bản hiệu lực của từng hợp đồng nhận thầu; null khi không hợp đồng nào có kế hoạch đã duyệt. */
async function loadPlan(ctx: ReportRunContext, project: ProjectRow, p: AnnualParams, collect: Collect | null): Promise<PlanTotals | null> {
  const contracts = (await ctx.scoped.contract.findMany({ where: { projectId: project.id, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' } })) as MainContract[];
  const total: PlanTotals = { output: 0n, acceptance: 0n };
  let found = false;
  for (const contract of contracts) {
    const approved = await ctx.scoped.outputPlan.findMany({ where: { projectId: project.id, contractId: contract.id, year: p.year, status: 'DA_DUYET' }, select: { id: true, version: true, effectiveDate: true } });
    const plan = pickPlanVersion(approved, p.toIso);
    if (!plan) continue;
    const { share } = await contractShare(ctx.prisma, ctx.scoped, contract);
    const rule = roundingRuleOf(contract);
    const lines = await ctx.scoped.outputPlanLine.findMany({ where: { planId: plan.id }, select: { month: true, amount: true, plannedAcceptanceAmount: true } });
    const t = planTotals(lines.map((l) => ({ month: l.month, amount: l.amount, acceptance: l.plannedAcceptanceAmount })), (a) => withVat(a, contract.vatRateBp, rule), share);
    total.output += t.output;
    total.acceptance += t.acceptance;
    found = true;
    if (collect) {
      const rec = { id: plan.id, loai: 'KE_HOACH_SAN_LUONG', soHieu: `Kế hoạch sản lượng năm ${p.year} phiên bản ${plan.version}`, ngay: iso(plan.effectiveDate), dienGiai: `Hợp đồng ${contract.number}`, path: `du-an/${project.id}/san-luong` };
      collect('slKeHoachNam', { ...rec, giaTri: t.output });
      collect('dtKeHoachNam', { ...rec, giaTri: t.acceptance });
    }
  }
  return found ? total : null;
}

interface ExpectedBid {
  id: string;
  code: string;
  packageName: string;
  inviterId: string | null;
  status: string;
  submissionDeadline: Date;
  packagePrice: Money | null;
  winningPrice: Money | null;
  plannedOutputAmount: Money | null;
  plannedAcceptanceAmount: Money | null;
}

const canSeeBids = (me: UserContext) => canAnywhere(me, 'DAU_THAU_XEM') || canAnywhere(me, 'DAU_THAU_SUA');

/** Gói thầu dự kiến trúng của năm: chỉ khi không lọc dự án / khu vực / đội và người xem được cơ hội dự thầu. */
async function expectedBids(ctx: ReportRunContext, p: AnnualParams): Promise<ExpectedBid[]> {
  if (p.projectId || p.khuVuc || p.doi || !canSeeBids(ctx.me)) return [];
  const statuses = ctx.config.keHoachSxkd.trangThaiCoHoiDuKien;
  if (!statuses.length) return [];
  return ctx.prisma.bidOpportunity.findMany({
    where: { status: { in: statuses }, planYear: p.year, convertedProjectId: null },
    select: { id: true, code: true, packageName: true, inviterId: true, status: true, submissionDeadline: true, packagePrice: true, winningPrice: true, plannedOutputAmount: true, plannedAcceptanceAmount: true },
    orderBy: { code: 'asc' },
  });
}

function parseRowKey(dongKey: string): { kind: 'DA' | 'CH'; id: string } {
  const m = /^(DA|CH):([0-9a-f-]{36})$/i.exec(dongKey);
  if (!m) throw new BadRequestException('Khóa dòng (dongKey) phải có dạng "DA:<mã dự án>" hoặc "CH:<mã cơ hội dự thầu>".');
  return { kind: m[1]!.toUpperCase() as 'DA' | 'CH', id: m[2]! };
}

export const annualPlanReport: ReportDefinition = {
  ma: ANNUAL_PLAN_REPORT_CODE,
  ten: 'Kế hoạch sản xuất kinh doanh năm',
  nhom: 'MAU_CONG_TY',
  moTa: 'Nhóm I: công trình có kế hoạch năm hoặc đang thi công — giá trị hợp đồng; sản lượng (đến hết năm trước, còn lại đầu năm, kế hoạch năm, lũy kế, còn lại so kế hoạch); doanh thu (đến hết năm trước, dở dang đầu năm, kế hoạch nghiệm thu, lũy kế, còn lại). Nhóm II: công trình dự kiến thực hiện trong năm và gói thầu dự kiến trúng.',
  cachTinh:
    'Mọi cột tiền là giá trị sau thuế, phần của 368. Số thực hiện lấy như báo cáo Tổng hợp sản xuất kinh doanh năm (sản lượng theo thước đo cấu hình sản lượng, doanh thu = kỳ thanh toán nhận thầu được chấp nhận hoặc đã chốt). Kế hoạch thi công năm = tổng giá trị các tháng của phiên bản kế hoạch sản lượng đã duyệt có hiệu lực (giá trị theo đơn giá hợp đồng, cộng thuế GTGT của hợp đồng trên từng tháng); kế hoạch nghiệm thu năm = tổng ô "Kế hoạch nghiệm thu" các tháng của cùng phiên bản (người lập nhập số sau thuế). Còn lại đầu năm = giá hợp đồng − sản lượng đến hết năm trước; dở dang đầu năm = sản lượng − doanh thu đến hết năm trước; còn lại so kế hoạch = kế hoạch năm − lũy kế năm. Gói thầu dự kiến trúng: giá trị = giá trúng nếu có, không thì giá gói thầu; kế hoạch lấy từ khối "Kế hoạch năm" của cơ hội dự thầu (số sau thuế). Năm theo ngày Việt Nam của chứng từ.',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ANNUAL_PLAN_COLUMNS,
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
    let noPlan = 0;
    const noVat: string[] = [];
    const addNguon = (o: ReportOutputRow['o'], key: string): ReportOutputRow['nguon'] => {
      const nguon: ReportOutputRow['nguon'] = {};
      for (const c of ANNUAL_PLAN_COLUMNS) {
        if (!c.coNguon) continue;
        const value = o[c.ma];
        if (value === null || value === undefined || value === '' || value === 0n) continue;
        nguon[c.ma] = { dongKey: key, cot: c.ma, duongDanApi: buildSourceApiPath(ANNUAL_PLAN_REPORT_CODE, params, key, c.ma) };
      }
      return nguon;
    };

    for (const project of projects) {
      const plan = await loadPlan(ctx, project, p, null);
      const constructing = project.phaseCode === CONSTRUCTION_PHASE_CODE;
      if (!plan && !constructing) continue;
      const load = await loadProject(ctx, project, p, measure, null);
      if (!load.contracts) continue;
      const s = summaryValues(load.figures);
      const realized = s.slTichLuy !== 0n || s.dtTichLuy !== 0n;
      const group = planGroupOf(plan !== null, constructing, realized);
      if (!group) continue;
      const v = planValues(s, plan);
      const showOut = can(ctx.me, 'SAN_LUONG_XEM', project.id);
      const showCash = can(ctx.me, 'DONG_TIEN_XEM', project.id);
      anyOutput ||= showOut;
      anyCash ||= showCash;
      if (!showOut) hiddenOutput += 1;
      if (!showCash) hiddenCash += 1;
      if (!plan) noPlan += 1;
      noVat.push(...load.noVat);
      const key = `DA:${project.id}`;
      const o: ReportOutputRow['o'] = { maCongTrinh: project.code, tenCongTrinh: project.name, chuDauTu: load.investor ?? '', ghiChu: plan ? '' : 'Chưa có kế hoạch năm đã duyệt' };
      for (const c of OUTPUT_COLS) o[c] = showOut ? v[c] : null;
      for (const c of CASH_COLS) o[c] = showCash ? v[c] : null;
      o.dtDoDangDauNam = showOut && showCash ? v.dtDoDangDauNam : null;
      built.push({ group, code: project.code, row: { key, nhom: group, o, nguon: addNguon(o, key) } });
    }

    // Gói thầu dự kiến trúng (nhóm II).
    const bids = await expectedBids(ctx, p);
    const bidOut = canAnywhere(ctx.me, 'SAN_LUONG_XEM');
    const bidCash = canAnywhere(ctx.me, 'DONG_TIEN_XEM');
    if (bids.length) {
      anyOutput ||= bidOut;
      anyCash ||= bidCash;
      const inviterIds = [...new Set(bids.map((b) => b.inviterId).filter((x): x is string => !!x))];
      const inviters = new Map((inviterIds.length ? await ctx.prisma.partner.findMany({ where: { id: { in: inviterIds } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
      for (const b of bids) {
        const v = bidValues(b);
        const key = `CH:${b.id}`;
        const o: ReportOutputRow['o'] = { maCongTrinh: b.code, tenCongTrinh: b.packageName, chuDauTu: b.inviterId ? (inviters.get(b.inviterId) ?? '') : '', ghiChu: b.winningPrice !== null ? 'Gói thầu đã trúng, chưa chuyển dự án' : 'Gói thầu dự kiến trúng' };
        for (const c of OUTPUT_COLS) o[c] = bidOut ? v[c] : null;
        for (const c of CASH_COLS) o[c] = bidCash ? v[c] : null;
        o.dtDoDangDauNam = null;
        built.push({ group: GROUP_EXPECTED, code: `~${b.code}`, row: { key, nhom: GROUP_EXPECTED, o, nguon: addNguon(o, key) } });
      }
    }

    // Nhóm I trước nhóm II; trong nhóm theo mã (dự án trước gói thầu).
    built.sort((a, b) => Number(b.group === GROUP_PLANNED) - Number(a.group === GROUP_PLANNED) || a.code.localeCompare(b.code, 'vi'));
    const dong = built.map((b) => b.row);

    const visibleColumns = ANNUAL_PLAN_COLUMNS.filter((c) => !c.quyenXem || (c.quyenXem === 'SAN_LUONG_XEM' ? anyOutput : anyCash));
    const visibleCodes = new Set(visibleColumns.map((c) => c.ma));
    for (const row of dong) {
      for (const k of Object.keys(row.o)) if (!visibleCodes.has(k)) delete row.o[k];
      for (const k of Object.keys(row.nguon)) if (!visibleCodes.has(k)) delete row.nguon[k];
    }
    const visibleMoney = visibleColumns.filter((c) => c.kieu === 'tien').map((c) => c.ma);
    const tong: ReportRunOutput['tong'] = totalsOf(dong, visibleMoney);
    const opened: Permission[] = [...(anyOutput ? (['SAN_LUONG_XEM'] as Permission[]) : []), ...(anyCash ? (['DONG_TIEN_XEM'] as Permission[]) : [])];
    const statuses = ctx.config.keHoachSxkd.trangThaiCoHoiDuKien;

    const ghiChu: string[] = [
      `Sản lượng thực hiện theo ${MEASURE_NAMES[measure]} (cấu hình sản lượng). Mọi cột tiền là giá trị sau thuế, phần của 368. Số liệu quản trị, không phải báo cáo theo mẫu nhà nước.`,
      `Gói thầu dự kiến trúng: cơ hội dự thầu ở trạng thái ${statuses.length ? statuses.join(', ') : '(cấu hình trống — không lấy gói thầu nào)'} có kế hoạch năm ${p.year}, chưa chuyển thành dự án.`,
      ...(p.projectId || p.khuVuc || p.doi ? ['Đang lọc theo dự án / khu vực / đội nên không có dòng gói thầu dự kiến trúng (cơ hội chưa gắn dự án, khu vực).'] : []),
      ...(!canSeeBids(ctx.me) ? ['Tài khoản không có quyền xem cơ hội dự thầu (DAU_THAU_XEM) nên không có dòng gói thầu.'] : []),
      ...(noPlan ? [`${noPlan} công trình đang thi công chưa có kế hoạch sản lượng năm ${p.year} đã duyệt: cột kế hoạch để trống.`] : []),
      ...(noVat.length ? [`Hợp đồng chưa khai thuế suất GTGT nên sản lượng giữ theo đơn giá hợp đồng: ${[...new Set(noVat)].join(', ')}.`] : []),
      ...(hiddenOutput && anyOutput ? [`${hiddenOutput} công trình để trống cột giá trị hợp đồng, sản lượng vì tài khoản không có quyền xem giá trị sản lượng (SAN_LUONG_XEM) ở dự án đó.`] : []),
      ...(hiddenCash && anyCash ? [`${hiddenCash} công trình để trống cột doanh thu vì tài khoản không có quyền xem dòng tiền (DONG_TIEN_XEM) ở dự án đó.`] : []),
      ...(!anyOutput ? ['Các cột giá trị hợp đồng, sản lượng đã được ẩn (cần quyền SAN_LUONG_XEM).'] : []),
      ...(!anyCash ? ['Các cột doanh thu, dở dang đã được ẩn (cần quyền DONG_TIEN_XEM).'] : []),
    ];

    return {
      maBaoCao: ANNUAL_PLAN_REPORT_CODE,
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
      daCheCot: visibleColumns.length < ANNUAL_PLAN_COLUMNS.length || hiddenOutput > 0 || hiddenCash > 0,
      quyenCotDaMo: opened,
      dong,
      tong,
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parseAnnualParams(rawParams, todayIso());
    const colDef = ANNUAL_PLAN_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const rowKey = parseRowKey(dongKey);
    const banGhi: ReportSourceRecord[] = [];
    let total = 0n;
    const money = MONEY_COLS.includes(cot);

    if (rowKey.kind === 'CH') {
      const bid = (await expectedBids(ctx, p)).find((b) => b.id === rowKey.id);
      if (!bid) throw new NotFoundException('Gói thầu không có trong báo cáo này.');
      if (colDef.quyenXem && !canAnywhere(ctx.me, colDef.quyenXem)) throw new ForbiddenException(`Bạn không có quyền xem nguồn của cột này (cần quyền ${colDef.quyenXem}).`);
      const value = bidValues(bid)[cot as keyof ReturnType<typeof bidValues>] ?? null;
      if (value !== null) total += value;
      banGhi.push({
        id: bid.id, loai: 'CO_HOI_DU_THAU', loaiChiTiet: bid.status, soHieu: bid.code, ngay: iso(bid.submissionDeadline),
        dienGiai: cot === 'giaTriHopDong' ? (bid.winningPrice !== null ? 'Giá trúng thầu' : 'Giá gói thầu') : `Kế hoạch năm ${p.year} của gói thầu ${bid.packageName}`,
        soLuong: null, giaTri: value, duocMo: true, duongDan: `dau-thau/co-hoi/${bid.id}`, ghiChu: null,
      });
      return { maBaoCao: ANNUAL_PLAN_REPORT_CODE, dongKey, cot, tenCot: colDef.ten, tongSoBanGhi: banGhi.length, tongSoLuong: null, tongGiaTri: money ? total : null, banGhi };
    }

    const project = (await projectsOf(ctx, p)).find((x) => x.id === rowKey.id);
    if (!project) throw new NotFoundException('Dự án không có trong báo cáo này.');
    if (colDef.quyenXem && !can(ctx.me, colDef.quyenXem, project.id)) {
      throw new ForbiddenException(`Bạn không có quyền xem nguồn của cột này (cần quyền ${colDef.quyenXem}).`);
    }
    const canOpen = can(ctx.me, 'DU_AN_XEM', project.id);
    const collect: Collect = (c, rec) => {
      const mapped = FROM_ANNUAL[c] ?? (c === 'slKeHoachNam' || c === 'dtKeHoachNam' ? c : null);
      if (mapped !== cot) return;
      const { path, loaiChiTiet, ...rest } = rec;
      if (rec.giaTri !== null) total += rec.giaTri;
      banGhi.push({ ...rest, id: canOpen ? rest.id : null, loaiChiTiet: loaiChiTiet ?? null, soLuong: null, duocMo: canOpen, duongDan: canOpen ? path : null, ghiChu: canOpen ? null : 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.' });
    };
    if (cot === 'slKeHoachNam' || cot === 'dtKeHoachNam') {
      // Kế hoạch được gọi riêng (collect của loadPlan dùng mã cột của báo cáo này).
      await loadPlan(ctx, project, p, collect);
    } else {
      await loadProject(ctx, project, p, await measureOf(ctx), collect);
    }
    banGhi.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.soHieu.localeCompare(b.soHieu, 'vi'));
    return { maBaoCao: ANNUAL_PLAN_REPORT_CODE, dongKey, cot, tenCot: colDef.ten, tongSoBanGhi: banGhi.length, tongSoLuong: null, tongGiaTri: money ? total : null, banGhi };
  },
};
