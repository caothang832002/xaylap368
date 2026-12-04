// M18-1 (docs/51 mục M18.3): thư viện chỉ tiêu tự động — mỗi chỉ tiêu một hàm, chỉ đọc số của phân hệ gốc, không công thức mới ngoài
// phép đếm, cộng, chia ghi trong mô tả. Mỗi hàm trả giá trị và danh sách bản ghi gốc (bấm số ra danh sách).
// - Đọc qua client đã lọc phạm vi của người xem (`scoped`). Chỉ tiêu tiền che theo quyền xem tiền của phân hệ gốc: không có quyền thì
//   giá trị và số tiền từng bản ghi là null (bộ chỉ tiêu vẫn hiện điểm đã chấm lúc chốt).
// - Số của 368 chỉ tính phần việc của 368 trong liên danh (CON-02), cùng hàm chia phần với tổng quan lãnh đạo (ownShare).
// - Chỉ tiêu tự động áp cho đối tượng DU_AN. Bộ của đơn vị dùng chỉ tiêu nhập tay (bản này chưa gom số liệu theo đơn vị).
// - M18-1b: thêm GIA_TRI_THANH_TOAN_CHOT_KY (M4) và VUOT_DINH_MUC (M9-2); mọi chỉ tiêu tự động đều có hàm tính.
// - M21-11b (docs/54 mục 10): thêm SAN_LUONG_KY, HOAN_THANH_KE_HOACH_SAN_LUONG, TY_SUAT_LAI_GOP, HAO_HUT_VUOT (hàm ở kpi-output.ts).
// - M23-7 (docs/56 mục 4.7; docs/51 M18): sáu chỉ tiêu an toàn AT_* đọc hàm của src/safety/safety-metrics.ts (chỉ số nội bộ; không trả số
//   ngày nghỉ của ai — PL-17). Chỉ số "tại một ngày" (ngày không tai nạn, tồn tại quá hạn) tính ở cuối kỳ, không quá hôm nay.
import { can, type UserContext } from '../access/user-context.js';
import { periodValueOf } from '../cashflow/cashflow-queries.js';
import { ownShare } from '../cashflow/debt-calc.js';
import { cashflowConfig, contractDebt, jvMembersOf, periodWeights } from '../cashflow/debt-queries.js';
import { loadCostReport } from '../cost/cost-report-queries.js';
import { roundMoney } from '../money/money.js';
import { activeScheduleProgress } from '../cost/progress-cost.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { diaryConfirmDays } from '../reminders/reminder-center.service.js';
import { scaled } from '../stock/stock-queries.js';
import { linkPath } from '../work/work-links.js';
import { ratioBp, type KpiDirection, type KpiUnit } from './kpi-calc.js';
import { haoHutVuot, hoanThanhKeHoachSanLuong, sanLuongKy, tySuatLaiGop } from './kpi-output.js';
import { safetyConfig } from '../safety/safety-config.js';
import { asOfDay, briefingRateOf, daysWithoutAccidentOf, frequencyOf, inspectionOnTimeOf, manhoursOf, overdueSafetyIssuesOf } from '../safety/safety-metrics.js';
import { vnIsoDay } from '../safety/safety-metrics-calc.js';

export interface KpiRecord {
  loai: string;
  id: string;
  nhan: string;
  ngay: string | null;
  /** Số tiền / giá trị của bản ghi (chuỗi số nguyên); null khi bị che hoặc không có. */
  giaTri: string | null;
  /** Bản ghi này có được tính là "đạt" (với chỉ tiêu tỷ lệ) không. */
  dat?: boolean;
  duongDan: string | null;
}

export interface KpiResult {
  value: bigint | null;
  records: KpiRecord[];
  /** Giá trị bị che vì người xem không có quyền xem tiền của phân hệ gốc. */
  masked: boolean;
  note?: string;
}

export interface KpiContext {
  prisma: PrismaService;
  scoped: ScopedPrisma;
  me: UserContext;
  projectId: string;
  /** Ngày đầu, ngày cuối kỳ (UTC 00:00, kiểu @db.Date). */
  from: Date;
  to: Date;
}

/** Quyền xem tiền của phân hệ gốc. M21-11b: thêm SAN_LUONG_XEM (giá trị sản lượng) và HIEU_QUA_XEM (lãi gộp). */
export type KpiMoneyPermission = 'DONG_TIEN_XEM' | 'CHI_PHI_XEM' | 'SAN_LUONG_XEM' | 'HIEU_QUA_XEM';

export interface AutoKpi {
  code: string;
  name: string;
  unit: KpiUnit;
  direction: KpiDirection;
  appliesTo: readonly ('DU_AN' | 'DON_VI')[];
  description: string;
  /** Quyền xem tiền của phân hệ gốc (chỉ tiêu tiền). */
  moneyPermission: KpiMoneyPermission | null;
  coHam: boolean;
  compute?: (ctx: KpiContext) => Promise<KpiResult>;
  /**
   * M18-1b: quyền cần để xem số tiền của TỪNG BẢN GHI và ghi chú (giá trị chỉ tiêu vẫn hiện). Bộ điều khiển che theo người xem, vì hàm
   * tính chạy bằng quyền đọc đầy đủ khi chốt kỳ và khi chấm điểm.
   */
  recordValuePermission?: 'KHO_XEM_GIA';
  /** Ghi chú thay thế khi người xem không có recordValuePermission. */
  maskedNote?: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const DAY_MS = 86_400_000;
const endOfDay = (d: Date) => new Date(d.getTime() + DAY_MS - 1);

/** Ngày lịch Việt Nam (UTC+7) của một thời điểm, dạng YYYY-MM-DD — để so với hạn kiểu @db.Date. */
const vnDay = (instant: Date) => new Date(instant.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

async function mainContracts(ctx: KpiContext) {
  const contracts = await ctx.scoped.contract.findMany({ where: { projectId: ctx.projectId, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' } });
  const out = [];
  for (const c of contracts) {
    const members = await jvMembersOf(ctx.scoped, c.id);
    const partyB = await ctx.prisma.partner.findUnique({ where: { id: c.partyBId }, select: { isInternal: true } });
    const share = { direction: 'NHAN_THAU' as const, partyBIsInternal: partyB?.isInternal ?? false, members };
    out.push({ contract: c, own: (amount: bigint) => ownShare(amount, share, null) });
  }
  return out;
}

const hidden = (records: KpiRecord[]): KpiResult => ({ value: null, records: records.map((r) => ({ ...r, giaTri: null })), masked: true });

/** THU_TIEN_KY: tổng tiền thực thu (bút toán thu M5 không hủy, ngày trong kỳ) của hợp đồng nhận thầu, phần 368. */
async function thuTienKy(ctx: KpiContext): Promise<KpiResult> {
  const records: KpiRecord[] = [];
  let total = 0n;
  for (const { contract, own } of await mainContracts(ctx)) {
    const entries = await ctx.scoped.cashEntry.findMany({ where: { contractId: contract.id, direction: 'THU', cancelledAt: null, date: { gte: ctx.from, lte: ctx.to } }, orderBy: { date: 'asc' } });
    for (const e of entries) {
      const part = own(e.amount);
      total += part;
      records.push({ loai: 'BUT_TOAN_THU', id: e.id, nhan: `Thu ${e.documentRef} — hợp đồng ${contract.number}`, ngay: iso(e.date), giaTri: part.toString(), duongDan: linkPath('HOP_DONG', { id: contract.id }) });
    }
  }
  if (!can(ctx.me, 'DONG_TIEN_XEM', ctx.projectId)) return hidden(records);
  return { value: total, records, masked: false };
}

/** GIA_TRI_NGHIEM_THU_KY: giá trị biên bản nghiệm thu đạt đã ký có ngày nghiệm thu trong kỳ (sự kiện nghiệm thu M3 còn hiệu lực), phần 368. */
async function giaTriNghiemThuKy(ctx: KpiContext): Promise<KpiResult> {
  const records: KpiRecord[] = [];
  let total = 0n;
  for (const { contract, own } of await mainContracts(ctx)) {
    const events = await ctx.scoped.acceptanceEvent.findMany({ where: { contractId: contract.id, supersededAt: null, acceptedDate: { gte: ctx.from, lte: ctx.to } }, orderBy: { acceptedDate: 'asc' } });
    const numbers = new Map((await ctx.scoped.acceptanceRecord.findMany({ where: { id: { in: events.map((e) => e.recordId) } }, select: { id: true, number: true } })).map((r) => [r.id, r.number]));
    for (const e of events) {
      const part = own(e.amount);
      total += part;
      records.push({ loai: 'BIEN_BAN_NGHIEM_THU', id: e.recordId, nhan: `Biên bản ${numbers.get(e.recordId) ?? ''} — hợp đồng ${contract.number}`.trim(), ngay: iso(e.acceptedDate), giaTri: part.toString(), duongDan: linkPath('BIEN_BAN_NGHIEM_THU', { id: e.recordId }) });
    }
  }
  if (!can(ctx.me, 'DONG_TIEN_XEM', ctx.projectId)) return hidden(records);
  return { value: total, records, masked: false };
}

/** NO_QUA_HAN: công nợ phải thu quá hạn tại ngày cuối kỳ (báo cáo công nợ M5-2), phần 368. */
async function noQuaHan(ctx: KpiContext): Promise<KpiResult> {
  const config = await cashflowConfig(ctx.prisma);
  const records: KpiRecord[] = [];
  let total = 0n;
  for (const { contract } of await mainContracts(ctx)) {
    const debt = await contractDebt(ctx.scoped, ctx.prisma, contract, config, ctx.to);
    if (debt.phan368.quaHan <= 0n) continue;
    total += debt.phan368.quaHan;
    records.push({ loai: 'HOP_DONG', id: contract.id, nhan: `Hợp đồng ${contract.number} — quá hạn tại ${iso(ctx.to)}`, ngay: iso(ctx.to), giaTri: debt.phan368.quaHan.toString(), duongDan: linkPath('HOP_DONG', { id: contract.id }) });
  }
  if (!can(ctx.me, 'DONG_TIEN_XEM', ctx.projectId)) return hidden(records);
  return { value: total, records, masked: false };
}

/**
 * GIA_TRI_THANH_TOAN_CHOT_KY: các kỳ thanh toán của hợp đồng nhận thầu đang ở trạng thái đã chốt, có thời điểm chốt (ngày giờ Việt Nam)
 * trong kỳ. Giá trị mỗi kỳ = giá trị được chấp nhận, chưa ghi thì giá trị đề nghị (cùng cách báo cáo dòng tiền M5 đọc giá trị kỳ), phần 368
 * theo tỷ trọng phần việc của kỳ (cùng hàm báo cáo công nợ). Kỳ đã hủy chốt rồi chốt lại tính theo lần chốt sau cùng.
 */
async function giaTriThanhToanChotKy(ctx: KpiContext): Promise<KpiResult> {
  const records: KpiRecord[] = [];
  let total = 0n;
  const fromIso = iso(ctx.from);
  const toIso = iso(ctx.to);
  for (const { contract } of await mainContracts(ctx)) {
    // Lọc rộng theo UTC rồi so đúng ngày Việt Nam (UTC+7).
    const periods = await ctx.scoped.paymentPeriod.findMany({
      where: { contractId: contract.id, status: 'DA_CHOT', lockedAt: { gte: new Date(ctx.from.getTime() - DAY_MS), lte: new Date(ctx.to.getTime() + 2 * DAY_MS) } },
      select: { id: true, periodNo: true, status: true, lockedAt: true, proposedAmount: true, acceptedAmount: true },
    });
    const inPeriod = periods.filter((p) => p.lockedAt && vnDay(p.lockedAt) >= fromIso && vnDay(p.lockedAt) <= toIso);
    if (!inPeriod.length) continue;
    const members = await jvMembersOf(ctx.scoped, contract.id);
    const partyB = await ctx.prisma.partner.findUnique({ where: { id: contract.partyBId }, select: { isInternal: true } });
    const share = { direction: 'NHAN_THAU' as const, partyBIsInternal: partyB?.isInternal ?? false, members };
    const weights = await periodWeights(ctx.scoped, contract.id, members, inPeriod.map((p) => p.id));
    for (const p of inPeriod) {
      const value = periodValueOf(p).value ?? 0n;
      const part = ownShare(value, share, weights.get(p.id)?.weights ?? null);
      total += part;
      records.push({ loai: 'KY_THANH_TOAN', id: p.id, nhan: `Kỳ thanh toán ${p.periodNo} — hợp đồng ${contract.number}`, ngay: vnDay(p.lockedAt!), giaTri: part.toString(), duongDan: linkPath('KY_THANH_TOAN', { id: p.id }) });
    }
  }
  records.sort((a, b) => (a.ngay ?? '').localeCompare(b.ngay ?? ''));
  if (!can(ctx.me, 'DONG_TIEN_XEM', ctx.projectId)) return hidden(records);
  return { value: total, records, masked: false };
}

/**
 * Phần vượt định mức của một dòng phiếu xuất (số lượng 4 chữ số lẻ dạng số nguyên × 10.000): lũy kế xuất lúc ghi sổ trừ lượng được phép,
 * không quá số xuất của chính dòng. Giá trị vượt = giá trị ghi sổ của dòng × phần vượt ÷ số xuất, làm tròn xuống đến đồng.
 */
export function excessOfLine(quantity: bigint, cumulative: bigint, allowed: bigint, value: bigint | null): { quantity: bigint; value: bigint | null } {
  let excess = cumulative - allowed;
  if (excess < 0n) excess = 0n;
  if (excess > quantity) excess = quantity;
  if (value === null) return { quantity: excess, value: null };
  if (quantity <= 0n || excess === 0n) return { quantity: excess, value: 0n };
  return { quantity: excess, value: roundMoney(value * excess, quantity, { mode: 'DOWN', unit: 1n }) };
}

const formatDong = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * VUOT_DINH_MUC: số phiếu xuất của kho dự án đã ghi sổ, có ngày chứng từ trong kỳ, có ít nhất một dòng vượt định mức mức 2 (đã được duyệt
 * mới ghi sổ được — M9-2). Giá trị vượt của phiếu = cộng giá trị vượt các dòng mức 2 (hàm excessOfLine). Giá trị vượt che với người không có KHO_XEM_GIA ở bộ điều khiển (recordValuePermission).
 */
async function vuotDinhMuc(ctx: KpiContext): Promise<KpiResult> {
  const vouchers = await ctx.scoped.stockVoucher.findMany({
    where: { projectId: ctx.projectId, kind: 'PHIEU_XUAT', status: 'DA_GHI_SO', date: { gte: ctx.from, lte: ctx.to }, lines: { some: { normLevel: 2 } } },
    include: { lines: { where: { normLevel: 2 } } },
    orderBy: [{ date: 'asc' }, { seq: 'asc' }],
  });
  let totalValue = 0n;
  let unknown = false;
  const records: KpiRecord[] = vouchers.map((v) => {
    let value: bigint | null = 0n;
    for (const l of v.lines) {
      const e = excessOfLine(scaled(l.quantity), scaled(l.normCumulative), scaled(l.normAllowed), l.value);
      value = value === null || e.value === null ? null : value + e.value;
    }
    if (value === null) unknown = true;
    else totalValue += value;
    return { loai: 'PHIEU_XUAT', id: v.id, nhan: `Phiếu xuất ${v.number} — ${v.lines.length} dòng vượt định mức mức 2`, ngay: iso(v.date), giaTri: value === null ? null : value.toString(), duongDan: `phieu-kho/${v.id}` };
  });
  const note = `Giá trị vượt: ${formatDong(totalValue)} đồng${unknown ? ' (có dòng chưa có giá trị ghi sổ, không cộng)' : ''}.`;
  return { value: BigInt(vouchers.length), records, masked: false, note };
}

/** TIEN_DO_CHENH: chênh lệch % thực tế − % kế hoạch (phần vạn) của bản tiến độ đang dùng tại ngày cuối kỳ (M12-3). */
async function tienDoChenh(ctx: KpiContext): Promise<KpiResult> {
  const progress = await activeScheduleProgress(ctx.prisma, ctx.scoped, ctx.projectId, ctx.to);
  if (!progress) return { value: null, records: [], masked: false, note: 'Dự án chưa có bản tiến độ đang dùng.' };
  const v = progress.tongHop.chenhLechPhanVan;
  return {
    value: BigInt(v),
    records: [{ loai: 'TIEN_DO', id: ctx.projectId, nhan: `Tiến độ đang dùng tại ${iso(ctx.to)}: thực tế ${progress.tongHop.tyLeThucTePhanVan ?? '—'}, kế hoạch ${progress.tongHop.tyLeKeHoachPhanVan ?? '—'} (phần vạn)`, ngay: iso(ctx.to), giaTri: String(v), duongDan: `du-an/${ctx.projectId}/tien-do` }],
    masked: false,
  };
}

/** CHI_PHI_THUC_HIEN: % thực hiện chi phí so dự toán (phần vạn) tại ngày cuối kỳ (báo cáo chi phí M12-6). */
async function chiPhiThucHien(ctx: KpiContext): Promise<KpiResult> {
  if (!can(ctx.me, 'CHI_PHI_XEM', ctx.projectId)) return { value: null, records: [], masked: true };
  const { budget, report } = await loadCostReport(ctx.prisma, ctx.scoped, ctx.projectId, ctx.to, can(ctx.me, 'XEM_DON_GIA_GIAO_THAU', ctx.projectId));
  if (!budget) return { value: null, records: [], masked: false, note: 'Dự án chưa có dự toán nội bộ đã duyệt.' };
  const v = report.tongHop.tyLeThucHienPhanVan;
  return { value: v === null ? null : BigInt(v), records: [{ loai: 'BAO_CAO_CHI_PHI', id: ctx.projectId, nhan: `Báo cáo chi phí tại ${iso(ctx.to)}`, ngay: iso(ctx.to), giaTri: v === null ? null : String(v), duongDan: `du-an/${ctx.projectId}/chi-phi` }], masked: false };
}

/**
 * NHAT_KY_DUNG_HAN: trong các nhật ký có ngày trong kỳ đã gửi xác nhận (không tính nháp), tỷ lệ phần vạn được xác nhận trong số ngày
 * quy định (ngưỡng nhắc của M2) tính từ ngày gửi.
 */
async function nhatKyDungHan(ctx: KpiContext): Promise<KpiResult> {
  const days = await diaryConfirmDays(ctx.prisma);
  const diaries = await ctx.scoped.siteDiary.findMany({ where: { projectId: ctx.projectId, date: { gte: ctx.from, lte: ctx.to }, submittedAt: { not: null }, status: { not: 'NHAP' } }, orderBy: { date: 'asc' } });
  let hit = 0;
  const records = diaries.map((d) => {
    const submittedDay = Date.UTC(d.submittedAt!.getUTCFullYear(), d.submittedAt!.getUTCMonth(), d.submittedAt!.getUTCDate());
    const due = new Date(submittedDay + days * DAY_MS);
    const ok = d.status === 'DA_XAC_NHAN' && d.confirmedAt !== null && d.confirmedAt.getTime() <= endOfDay(due).getTime();
    if (ok) hit += 1;
    return { loai: 'NHAT_KY', id: d.id, nhan: `Nhật ký ngày ${iso(d.date)} (${d.shift})`, ngay: iso(d.date), giaTri: null, dat: ok, duongDan: linkPath('NHAT_KY', { id: d.id }) };
  });
  return { value: ratioBp(hit, diaries.length), records, masked: false, note: `Đúng hạn: xác nhận trong ${days} ngày kể từ ngày gửi.` };
}

/** TON_TAI_DONG_DUNG_HAN: trong các tồn tại hiện trường có hạn trong kỳ (không tính đã hủy), tỷ lệ phần vạn được đóng đến hết ngày hạn. */
async function tonTaiDongDungHan(ctx: KpiContext): Promise<KpiResult> {
  const issues = await ctx.scoped.siteIssue.findMany({ where: { projectId: ctx.projectId, dueDate: { gte: ctx.from, lte: ctx.to }, status: { not: 'HUY' } }, orderBy: { dueDate: 'asc' } });
  let hit = 0;
  const records = issues.map((i) => {
    const ok = i.status === 'DONG' && i.closedAt !== null && vnDay(i.closedAt) <= iso(i.dueDate);
    if (ok) hit += 1;
    return { loai: 'TON_TAI', id: i.id, nhan: `Tồn tại ${i.number} — ${i.title}`, ngay: iso(i.dueDate), giaTri: null, dat: ok, duongDan: linkPath('TON_TAI', { id: i.id, projectId: i.projectId }) };
  });
  return { value: ratioBp(hit, issues.length), records, masked: false };
}

/**
 * DE_TRINH_DUNG_HAN: các lượt trình đề trình và phiếu hỏi đáp có hạn trả lời trong kỳ (không tính đã hủy); tỷ lệ phần vạn được trả lời
 * đến hết ngày hạn (đề trình: lượt có kết quả; hỏi đáp: lượt trả lời đầu tiên).
 */
async function deTrinhDungHan(ctx: KpiContext): Promise<KpiResult> {
  const rounds = await ctx.scoped.submittalRound.findMany({ where: { projectId: ctx.projectId, dueDate: { gte: ctx.from, lte: ctx.to }, submittal: { status: { not: 'HUY' } } }, include: { submittal: { select: { number: true, title: true } } }, orderBy: { dueDate: 'asc' } });
  const rfis = await ctx.scoped.rfi.findMany({ where: { projectId: ctx.projectId, dueDate: { gte: ctx.from, lte: ctx.to }, status: { not: 'HUY' } }, include: { entries: { where: { kind: 'TRA_LOI' }, orderBy: { createdAt: 'asc' }, take: 1 } }, orderBy: { dueDate: 'asc' } });
  let hit = 0;
  const records: KpiRecord[] = [];
  for (const r of rounds) {
    const ok = r.result !== null && r.respondedAt !== null && vnDay(r.respondedAt) <= iso(r.dueDate);
    if (ok) hit += 1;
    records.push({ loai: 'DE_TRINH', id: r.submittalId, nhan: `Đề trình ${r.submittal.number} lượt ${r.round} — ${r.submittal.title}`, ngay: iso(r.dueDate), giaTri: null, dat: ok, duongDan: linkPath('DE_TRINH', { id: r.submittalId, projectId: r.projectId }) });
  }
  for (const q of rfis) {
    const answer = q.entries[0];
    const ok = answer !== undefined && vnDay(answer.createdAt) <= iso(q.dueDate);
    if (ok) hit += 1;
    records.push({ loai: 'HOI_DAP', id: q.id, nhan: `Hỏi đáp ${q.number} — ${q.subject}`, ngay: iso(q.dueDate), giaTri: null, dat: ok, duongDan: linkPath('HOI_DAP', { id: q.id, projectId: q.projectId }) });
  }
  return { value: ratioBp(hit, records.length), records, masked: false };
}

/** SU_CO_AN_TOAN: số sự việc loại an toàn ghi trong nhật ký có ngày trong kỳ (không tính nhật ký nháp), kèm mức. */
async function suCoAnToan(ctx: KpiContext): Promise<KpiResult> {
  const incidents = await ctx.scoped.siteDiaryIncident.findMany({
    where: { projectId: ctx.projectId, type: 'AN_TOAN', diary: { date: { gte: ctx.from, lte: ctx.to }, status: { not: 'NHAP' } } },
    include: { diary: { select: { id: true, date: true } } },
    orderBy: { sortOrder: 'asc' },
  });
  const bySeverity = { NHE: 0, TRUNG_BINH: 0, NANG: 0 } as Record<string, number>;
  const records = incidents.map((i) => {
    bySeverity[i.severity] = (bySeverity[i.severity] ?? 0) + 1;
    return { loai: 'NHAT_KY', id: i.diary.id, nhan: `Sự việc an toàn mức ${i.severity}: ${i.description.slice(0, 120)}`, ngay: iso(i.diary.date), giaTri: null, duongDan: linkPath('NHAT_KY', { id: i.diary.id }) };
  });
  records.sort((a, b) => (a.ngay ?? '').localeCompare(b.ngay ?? ''));
  return { value: BigInt(incidents.length), records, masked: false, note: `Theo mức: nhẹ ${bySeverity.NHE}, trung bình ${bySeverity.TRUNG_BINH}, nặng ${bySeverity.NANG}.` };
}

// ---------------------------------------------------------------- M23-7: chỉ tiêu an toàn (docs/56 mục 4.7)

const vnTodayDate = () => new Date(`${vnIsoDay(new Date())}T00:00:00.000Z`);

/** AT_GIO_CONG: tổng giờ công (giờ, làm tròn nửa lên) của thẻ chấm công đã duyệt trong kỳ; tháng chưa có thẻ thì giờ nhập tay. */
async function atGioCong(ctx: KpiContext): Promise<KpiResult> {
  const h = await manhoursOf(ctx.scoped, ctx.projectId, ctx.from, ctx.to);
  const note = h.thangBoQuaNhapTay.length ? `Bỏ qua giờ nhập tay của tháng ${h.thangBoQuaNhapTay.join(', ')} vì đã có thẻ chấm công đã duyệt.` : undefined;
  return { value: BigInt(h.gio), records: h.records, masked: false, ...(note ? { note } : {}) };
}

async function atNgayKhongTaiNan(ctx: KpiContext): Promise<KpiResult> {
  const r = await daysWithoutAccidentOf(ctx.scoped, ctx.projectId, asOfDay(ctx.to, vnTodayDate()));
  const note = r.soNgay === null ? 'Chưa có tai nạn mất ngày công và chưa biết ngày bắt đầu dự án (mốc khởi công hoặc ngày ký hợp đồng nhận thầu).' : `Tính từ ngày ${r.tinhTu}${r.coTaiNan ? ' (tai nạn mất ngày công gần nhất)' : ' (ngày bắt đầu dự án)'}.`;
  return { value: r.soNgay === null ? null : BigInt(r.soNgay), records: r.records, masked: false, note };
}

async function atTanSuat(ctx: KpiContext): Promise<KpiResult> {
  const config = await safetyConfig(ctx.prisma);
  const r = await frequencyOf(ctx.scoped, ctx.projectId, ctx.from, ctx.to, config.heSoTanSuatGio);
  const note = r.value === null ? 'Chưa có giờ công trong kỳ nên chưa tính được.' : `${r.soTaiNan} tai nạn mất ngày công × ${config.heSoTanSuatGio} ÷ giờ công.`;
  return { value: r.value, records: r.records, masked: false, note };
}

async function atTyLeHop(ctx: KpiContext): Promise<KpiResult> {
  const names = async (ids: string[]) => new Map((ids.length ? await ctx.prisma.crew.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));
  const r = await briefingRateOf(ctx.scoped, names, ctx.projectId, ctx.from, ctx.to);
  return { value: ratioBp(r.hit, r.total), records: r.records, masked: false };
}

async function atKiemTraDungHan(ctx: KpiContext): Promise<KpiResult> {
  const r = await inspectionOnTimeOf(ctx.scoped, ctx.projectId, ctx.from, ctx.to, vnTodayDate());
  return { value: ratioBp(r.hit, r.total), records: r.records, masked: false };
}

async function atTonTaiQuaHan(ctx: KpiContext): Promise<KpiResult> {
  const r = await overdueSafetyIssuesOf(ctx.scoped, ctx.projectId, asOfDay(ctx.to, vnTodayDate()));
  return { value: BigInt(r.tong), records: r.records, masked: false, note: `Trong đó nghiêm trọng: ${r.nghiemTrong}.` };
}

export const AUTO_KPIS: readonly AutoKpi[] = [
  { code: 'THU_TIEN_KY', name: 'Tiền thực thu trong kỳ', unit: 'DONG', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: 'DONG_TIEN_XEM', coHam: true, compute: thuTienKy, description: 'Cộng các bút toán thu (không hủy) có ngày trong kỳ của hợp đồng nhận thầu, chỉ phần việc của 368 trong liên danh. Không lấy số đề nghị thanh toán.' },
  { code: 'GIA_TRI_NGHIEM_THU_KY', name: 'Giá trị nghiệm thu trong kỳ', unit: 'DONG', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: 'DONG_TIEN_XEM', coHam: true, compute: giaTriNghiemThuKy, description: 'Cộng giá trị các biên bản nghiệm thu đạt đã ký có ngày nghiệm thu trong kỳ (theo đơn giá hợp đồng hiệu lực như bảng lũy kế nghiệm thu), phần 368.' },
  { code: 'GIA_TRI_THANH_TOAN_CHOT_KY', name: 'Giá trị thanh toán chốt trong kỳ', unit: 'DONG', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: 'DONG_TIEN_XEM', coHam: true, compute: giaTriThanhToanChotKy, description: 'Cộng giá trị các kỳ thanh toán của hợp đồng nhận thầu được chốt trong kỳ (giá trị được chấp nhận, chưa ghi thì giá trị đề nghị), phần 368.' },
  { code: 'TIEN_DO_CHENH', name: 'Chênh lệch tiến độ', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: tienDoChenh, description: 'Phần trăm thực tế trừ phần trăm kế hoạch của bản tiến độ đang dùng tại ngày cuối kỳ (âm là chậm).' },
  { code: 'CHI_PHI_THUC_HIEN', name: 'Thực hiện chi phí so dự toán', unit: 'PHAN_VAN', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: 'CHI_PHI_XEM', coHam: true, compute: chiPhiThucHien, description: 'Chi phí thực tế chia dự toán nội bộ đã duyệt tại ngày cuối kỳ, theo báo cáo chi phí.' },
  { code: 'VUOT_DINH_MUC', name: 'Xuất vượt định mức mức 2', unit: 'SO_LUONG', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: vuotDinhMuc, description: 'Đếm phiếu xuất đã ghi sổ trong kỳ có dòng vượt định mức mức 2. Giá trị vượt mỗi dòng = giá trị ghi sổ × (lũy kế xuất − lượng được phép, không quá số xuất của dòng) ÷ số xuất, làm tròn xuống.', recordValuePermission: 'KHO_XEM_GIA', maskedNote: 'Giá trị vượt bị che (cần quyền xem giá kho).' },
  { code: 'NHAT_KY_DUNG_HAN', name: 'Nhật ký xác nhận đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: nhatKyDungHan, description: 'Số nhật ký (ngày trong kỳ, đã gửi) được xác nhận trong số ngày quy định kể từ ngày gửi, chia tổng số nhật ký đã gửi.' },
  { code: 'TON_TAI_DONG_DUNG_HAN', name: 'Tồn tại đóng đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: tonTaiDongDungHan, description: 'Số tồn tại hiện trường có hạn trong kỳ được đóng đến hết ngày hạn, chia tổng số tồn tại có hạn trong kỳ (không tính đã hủy).' },
  { code: 'DE_TRINH_DUNG_HAN', name: 'Đề trình, hỏi đáp trả lời đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: deTrinhDungHan, description: 'Số lượt đề trình và phiếu hỏi đáp có hạn trong kỳ được trả lời đến hết ngày hạn, chia tổng số (không tính đã hủy).' },
  { code: 'SU_CO_AN_TOAN', name: 'Sự việc an toàn', unit: 'SO_LUONG', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: suCoAnToan, description: 'Đếm sự việc loại an toàn ghi trong nhật ký có ngày trong kỳ, kèm số theo mức.' },
  { code: 'NO_QUA_HAN', name: 'Công nợ phải thu quá hạn', unit: 'DONG', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: 'DONG_TIEN_XEM', coHam: true, compute: noQuaHan, description: 'Công nợ phải thu quá hạn tại ngày cuối kỳ theo báo cáo công nợ, phần 368.' },
  // M21-11b (docs/54 mục 10): chỉ tiêu đọc số của M21.
  { code: 'SAN_LUONG_KY', name: 'Sản lượng trong kỳ (theo nhật ký)', unit: 'DONG', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: 'SAN_LUONG_XEM', coHam: true, compute: sanLuongKy, description: 'Cộng khối lượng các dòng nhật ký đã xác nhận có ngày trong kỳ nhân đơn giá phiên bản hợp đồng nhận thầu hiệu lực tại ngày nhật ký, phần của 368 (như màn hình Sản lượng).' },
  { code: 'HOAN_THANH_KE_HOACH_SAN_LUONG', name: 'Hoàn thành kế hoạch sản lượng', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: hoanThanhKeHoachSanLuong, description: 'Sản lượng thực hiện (thước đo cấu hình, mặc định theo nhật ký) chia kế hoạch sản lượng đã duyệt của các tháng trong kỳ, phần của 368.' },
  { code: 'TY_SUAT_LAI_GOP', name: 'Tỷ suất lãi gộp', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: 'HIEU_QUA_XEM', coHam: true, compute: tySuatLaiGop, description: 'Lãi gộp chia doanh thu phần 368 của các tháng trong kỳ (tháng đã chốt lấy bản chốt), như màn hình Hiệu quả. Số quản trị, không phải số kế toán.' },
  { code: 'HAO_HUT_VUOT', name: 'Vật tư vượt hao hụt cho phép', unit: 'SO_LUONG', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: haoHutVuot, description: 'Đếm vật tư có tỷ lệ hao hụt thi công trong kỳ vượt hao hụt cho phép (chưa cấu hình thì vượt ngưỡng mức 2 của định mức kho), như bảng Hao hụt.' },
  // M23-7 (docs/56 mục 4.7): chỉ số an toàn nội bộ.
  { code: 'AT_GIO_CONG', name: 'Giờ công (an toàn)', unit: 'SO_LUONG', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atGioCong, description: 'Tổng giờ thường và làm thêm của thẻ chấm công đã duyệt trong kỳ (giờ, làm tròn nửa lên); tháng chưa có thẻ đã duyệt thì lấy giờ công nhập tay của tháng. Mẫu số của tỷ lệ tần suất.' },
  { code: 'AT_NGAY_KHONG_TAI_NAN', name: 'Số ngày không có tai nạn mất ngày công', unit: 'NGAY', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atNgayKhongTaiNan, description: 'Số ngày lịch từ tai nạn lao động gần nhất có số ngày nghỉ > 0 (chưa có thì từ ngày bắt đầu dự án) đến cuối kỳ (không quá hôm nay). Tai nạn không có ngày nghỉ không đặt lại.' },
  { code: 'AT_TAN_SUAT', name: 'Tỷ lệ tần suất tai nạn (nội bộ)', unit: 'HE_SO', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atTanSuat, description: 'Số tai nạn lao động có ngày nghỉ > 0 trong kỳ × hệ số cấu hình an toàn ÷ tổng giờ công; hai chữ số lẻ, chỉ để so sánh nội bộ (không phải chỉ số theo quy định).' },
  { code: 'AT_TY_LE_HOP', name: 'Tỷ lệ họp an toàn đầu ca', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atTyLeHop, description: 'Số ngày – tổ có buổi họp đầu ca đã ghi chia số ngày – tổ có thẻ chấm công đã duyệt trong kỳ.' },
  { code: 'AT_KIEM_TRA_DUNG_HAN', name: 'Kiểm tra an toàn đúng hạn', unit: 'PHAN_VAN', direction: 'CAO_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atKiemTraDungHan, description: 'Số lượt kiểm tra theo kế hoạch có hạn trong kỳ (đã qua hạn) được gửi phiếu đến hết ngày hạn, chia tổng số lượt đó.' },
  { code: 'AT_TON_TAI_QUA_HAN', name: 'Tồn tại an toàn quá hạn', unit: 'SO_LUONG', direction: 'THAP_TOT', appliesTo: ['DU_AN'], moneyPermission: null, coHam: true, compute: atTonTaiQuaHan, description: 'Số tồn tại loại an toàn, môi trường (không hủy) quá hạn sửa mà chưa ghi đã sửa tại cuối kỳ (không quá hôm nay).' },
];

export const AUTO_KPI_BY_CODE = new Map(AUTO_KPIS.map((k) => [k.code, k]));
