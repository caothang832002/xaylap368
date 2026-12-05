// M25-2 (docs/58 mục B.4 số 2, B.5, B.6; kiểm thử B.9 số 1, 2):
// Báo cáo dựng sẵn "Sản lượng thi công tháng" (`SAN_LUONG_THANG`).
// - KHÔNG có công thức mới: mọi số lấy từ đúng hàm của M21-3 `buildOutputReport` (ba thước đo nhật ký đã xác nhận, nghiệm thu,
//   thanh toán chốt; phần 368 qua hàm chia liên danh; kế hoạch = phiên bản kế hoạch sản lượng đã duyệt M21-2). Hàm được gọi hai lần:
//   một lần cho bảng hạng mục – dòng BOQ của tháng, một lần cho bảng từ tháng 1 đến hết tháng đó (lũy kế năm).
// - Dòng tổng cộng = số tháng và lũy kế đầu năm của chính M21-3 (bảng tháng), không cộng lại các dòng hạng mục — để tổng của báo cáo
//   luôn bằng số của API gốc (B.9 số 1). Hợp đồng liên danh có thể lệch vài đồng giữa tổng và cộng các dòng do chia trên từng ô (ghi chú).
// - Che: giống M21-3 — ai xem được dự án thấy cấu trúc và %, cột giá trị chỉ có khi có SAN_LUONG_XEM ở dự án (API và Excel cùng một kết quả).
// - M25-2b: cột khối lượng theo ba thước đo (tháng và lũy kế năm) lấy từ chính lần chạy M21-3 (dữ kiện mang khối lượng của dòng gốc:
//   dòng nhật ký, dòng sự kiện nghiệm thu, dòng kỳ thanh toán). Chỉ có ở dòng BOQ (hạng mục gồm nhiều đơn vị nên không cộng khối lượng),
//   không có dòng tổng. Khối lượng không chia liên danh và không phải tiền: ai chạy được báo cáo đều thấy (như cấu trúc, % của M21-3).
// - Liên kết nguồn từng ô: danh sách nhật ký / biên bản nghiệm thu / kỳ thanh toán đã cộng nên ô (cùng cách của `…/san-luong/thuc-hien/goc`).

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { requirePermission } from '../../common/guards.js';
import { zUuid } from '../../common/validation.js';
import { formatQuantity, parseQuantity, type Money } from '../../money/money.js';
import { ACTUAL_MEASURES, completionBp, lastIsoOfMonth, type ActualMeasure } from '../../output/output-actual-calc.js';
import { buildOutputReport, mainContractsOf, type OutputReport } from '../../output/output-actual.controller.js';
import { contractShare, loadContractFacts } from '../../output/output-actual-queries.js';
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

export const MONTHLY_OUTPUT_REPORT_CODE = 'SAN_LUONG_THANG';

const MEASURE_NAMES: Record<ActualMeasure, string> = {
  NHAT_KY: 'nhật ký đã xác nhận',
  NGHIEM_THU: 'nghiệm thu đã ký',
  THANH_TOAN_CHOT: 'thanh toán đã chốt',
};

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: true },
  { ma: 'thang', ten: 'Tháng', loai: 'thang', batBuoc: true, moTa: 'Tháng báo cáo, dạng YYYY-MM (ví dụ 2026-11).' },
  { ma: 'hopDongId', ten: 'Hợp đồng nhận thầu', loai: 'hopDong', batBuoc: false, moTa: 'Để trống để cộng mọi hợp đồng nhận thầu của dự án.' },
  {
    ma: 'thuocDo',
    ten: 'Thước đo tính % đạt',
    loai: 'luaChon',
    batBuoc: false,
    moTa: 'Để trống để dùng cấu hình sản lượng (mặc định theo nhật ký).',
    luaChon: ACTUAL_MEASURES.map((m) => ({ giaTri: m, nhan: `Theo ${MEASURE_NAMES[m]}` })),
  },
];

/** Cột tiền: chỉ người có SAN_LUONG_XEM ở dự án mới thấy (như màn hình Sản lượng M21-3). */
const MONEY: Pick<ReportColumnDef, 'kieu' | 'quyenXem' | 'coTong' | 'doRong'> = { kieu: 'tien', quyenXem: 'SAN_LUONG_XEM', coTong: true, doRong: 18 };

/** M25-2b: cột khối lượng (không phải tiền, không che; chỉ dòng BOQ có số; không cộng dòng tổng). */
const QTY: Pick<ReportColumnDef, 'kieu' | 'coNguon' | 'doRong'> = { kieu: 'khoiLuong', coNguon: true, doRong: 14 };

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'loaiDong', ten: 'Loại dòng', kieu: 'chu', doRong: 12 },
  { ma: 'ma', ten: 'Mã', kieu: 'chu', doRong: 14 },
  { ma: 'noiDung', ten: 'Hạng mục / công việc', kieu: 'chu', doRong: 40 },
  { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 8 },
  { ma: 'keHoachThang', ten: 'Kế hoạch tháng', ...MONEY },
  { ma: 'klNhatKyThang', ten: 'KL tháng — theo nhật ký', ...QTY },
  { ma: 'nhatKyThang', ten: 'Tháng — theo nhật ký', coNguon: true, ...MONEY },
  { ma: 'klNghiemThuThang', ten: 'KL tháng — theo nghiệm thu', ...QTY },
  { ma: 'nghiemThuThang', ten: 'Tháng — theo nghiệm thu', coNguon: true, ...MONEY },
  { ma: 'klThanhToanThang', ten: 'KL tháng — theo thanh toán chốt', ...QTY },
  { ma: 'thanhToanThang', ten: 'Tháng — theo thanh toán chốt', coNguon: true, ...MONEY },
  { ma: 'tyLeThang', ten: '% đạt tháng', kieu: 'phanVan', doRong: 12 },
  { ma: 'keHoachLuyKe', ten: 'Kế hoạch lũy kế năm', ...MONEY },
  { ma: 'klNhatKyLuyKe', ten: 'KL lũy kế năm — theo nhật ký', ...QTY },
  { ma: 'nhatKyLuyKe', ten: 'Lũy kế năm — theo nhật ký', coNguon: true, ...MONEY },
  { ma: 'klNghiemThuLuyKe', ten: 'KL lũy kế năm — theo nghiệm thu', ...QTY },
  { ma: 'nghiemThuLuyKe', ten: 'Lũy kế năm — theo nghiệm thu', coNguon: true, ...MONEY },
  { ma: 'klThanhToanLuyKe', ten: 'KL lũy kế năm — theo thanh toán chốt', ...QTY },
  { ma: 'thanhToanLuyKe', ten: 'Lũy kế năm — theo thanh toán chốt', coNguon: true, ...MONEY },
  { ma: 'tyLeLuyKe', ten: '% đạt lũy kế năm', kieu: 'phanVan', doRong: 14 },
];

/** Cột có nguồn → (thước đo, kỳ tháng hay lũy kế năm). */
const SOURCE_COLUMNS: Record<string, { measure: ActualMeasure; ytd: boolean }> = {
  nhatKyThang: { measure: 'NHAT_KY', ytd: false },
  nghiemThuThang: { measure: 'NGHIEM_THU', ytd: false },
  thanhToanThang: { measure: 'THANH_TOAN_CHOT', ytd: false },
  nhatKyLuyKe: { measure: 'NHAT_KY', ytd: true },
  nghiemThuLuyKe: { measure: 'NGHIEM_THU', ytd: true },
  thanhToanLuyKe: { measure: 'THANH_TOAN_CHOT', ytd: true },
};

/** M25-2b: cột khối lượng có nguồn → (thước đo, lũy kế năm hay tháng). Nguồn trả khối lượng từng bản ghi, giá trị chỉ khi có SAN_LUONG_XEM. */
const QUANTITY_COLUMNS: Record<string, { measure: ActualMeasure; ytd: boolean }> = {
  klNhatKyThang: { measure: 'NHAT_KY', ytd: false },
  klNghiemThuThang: { measure: 'NGHIEM_THU', ytd: false },
  klThanhToanThang: { measure: 'THANH_TOAN_CHOT', ytd: false },
  klNhatKyLuyKe: { measure: 'NHAT_KY', ytd: true },
  klNghiemThuLuyKe: { measure: 'NGHIEM_THU', ytd: true },
  klThanhToanLuyKe: { measure: 'THANH_TOAN_CHOT', ytd: true },
};

interface ParsedParams {
  projectId: string;
  year: number;
  month: number;
  hopDongId: string | null;
  thuocDo: ActualMeasure | null;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

export function parseMonthlyOutputParams(raw: Record<string, unknown>): ParsedParams {
  const projectId = strParam(raw, 'projectId');
  if (!projectId || !zUuid.safeParse(projectId).success) throw new BadRequestException('Cần chọn dự án hợp lệ (projectId) cho báo cáo sản lượng tháng.');
  const thang = strParam(raw, 'thang');
  const m = thang ? /^(\d{4})-(\d{2})$/.exec(thang) : null;
  const year = m ? Number(m[1]) : NaN;
  const month = m ? Number(m[2]) : NaN;
  if (!m || year < 2000 || year > 2100 || month < 1 || month > 12) throw new BadRequestException('Tháng phải có dạng YYYY-MM (ví dụ 2026-11).');
  const hopDongId = strParam(raw, 'hopDongId');
  if (hopDongId && !zUuid.safeParse(hopDongId).success) throw new BadRequestException('Mã hợp đồng không hợp lệ.');
  const thuocDoRaw = strParam(raw, 'thuocDo');
  if (thuocDoRaw && !(ACTUAL_MEASURES as readonly string[]).includes(thuocDoRaw)) throw new BadRequestException('Thước đo phải là NHAT_KY, NGHIEM_THU hoặc THANH_TOAN_CHOT.');
  return { projectId, year, month, hopDongId, thuocDo: (thuocDoRaw as ActualMeasure | null) ?? null };
}

function normalizedParams(p: ParsedParams): Record<string, unknown> {
  return {
    projectId: p.projectId,
    thang: `${p.year}-${String(p.month).padStart(2, '0')}`,
    ...(p.hopDongId ? { hopDongId: p.hopDongId } : {}),
    ...(p.thuocDo ? { thuocDo: p.thuocDo } : {}),
  };
}

async function projectOrFail(ctx: ReportRunContext, projectId: string) {
  const project = await ctx.scoped.project.findUnique({ where: { id: projectId }, select: { id: true, code: true, name: true } });
  if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  requirePermission(ctx.me, 'DU_AN_XEM', project.id);
  return project;
}

type Values = { keHoach: Money; nhatKy: Money; nghiemThu: Money; thanhToan: Money };
const ZERO: Values = { keHoach: 0n, nhatKy: 0n, nghiemThu: 0n, thanhToan: 0n };
const pick = (v: Values, m: ActualMeasure): Money => (m === 'NHAT_KY' ? v.nhatKy : m === 'NGHIEM_THU' ? v.nghiemThu : v.thanhToan);
const valuesOf = (r: Values | undefined): Values => (r ? { keHoach: r.keHoach, nhatKy: r.nhatKy, nghiemThu: r.nghiemThu, thanhToan: r.thanhToan } : { ...ZERO });

/** M25-2b: khối lượng theo ba thước đo của một dòng BOQ (chuỗi 4 chữ số lẻ như M21-3 trả; null ở dòng hạng mục). */
type Quantities = { nhatKy: string; nghiemThu: string; thanhToan: string };
const ZERO_QTY: Quantities = { nhatKy: '0.0000', nghiemThu: '0.0000', thanhToan: '0.0000' };
type BoqQtySource = { khoiLuongNhatKy?: string; khoiLuongNghiemThu?: string; khoiLuongThanhToan?: string; donVi?: string | null };
const qtyOf = (b: BoqQtySource | undefined): Quantities => (b ? { nhatKy: b.khoiLuongNhatKy ?? '0.0000', nghiemThu: b.khoiLuongNghiemThu ?? '0.0000', thanhToan: b.khoiLuongThanhToan ?? '0.0000' } : { ...ZERO_QTY });
const pickQty = (q: Quantities, m: ActualMeasure): string => (m === 'NHAT_KY' ? q.nhatKy : m === 'NGHIEM_THU' ? q.nghiemThu : q.thanhToan);

/** Khóa dòng: `HM:<hạng mục|CHUNG>` hoặc `BOQ:<hạng mục|CHUNG>:<lineKey>`. */
const wbsKey = (id: string | null) => id ?? 'CHUNG';

interface MonthlyRow {
  key: string;
  loai: 'HANG_MUC' | 'DONG_BOQ';
  hangMuc: string;
  ma: string | null;
  noiDung: string;
  donVi: string | null;
  month: Values;
  ytd: Values;
  /** M25-2b: chỉ dòng BOQ có khối lượng; dòng hạng mục null. */
  monthQty: Quantities | null;
  ytdQty: Quantities | null;
}

/**
 * Ghép hai lần chạy của M21-3 (tháng; từ tháng 1 đến hết tháng) thành các dòng hạng mục – dòng BOQ.
 * Hàm thuần để kiểm thử: không tự tính tiền, chỉ đặt cạnh nhau các số đã có.
 */
export function mergeMonthlyRows(monthReport: Pick<OutputReport, 'bangHangMuc'>, ytdReport: Pick<OutputReport, 'bangHangMuc'>): MonthlyRow[] {
  const rows: MonthlyRow[] = [];
  const monthByWbs = new Map(monthReport.bangHangMuc.dong.map((d) => [wbsKey(d.hangMucId), d]));
  const order: string[] = [];
  for (const d of ytdReport.bangHangMuc.dong) order.push(wbsKey(d.hangMucId));
  for (const d of monthReport.bangHangMuc.dong) if (!order.includes(wbsKey(d.hangMucId))) order.push(wbsKey(d.hangMucId));
  const ytdByWbs = new Map(ytdReport.bangHangMuc.dong.map((d) => [wbsKey(d.hangMucId), d]));
  for (const wk of order) {
    const m = monthByWbs.get(wk);
    const y = ytdByWbs.get(wk);
    const head = (y ?? m)!;
    const label = [head.ma, head.ten].filter(Boolean).join(' ');
    rows.push({ key: `HM:${wk}`, loai: 'HANG_MUC', hangMuc: label, ma: head.ma, noiDung: head.ten, donVi: null, month: valuesOf(m), ytd: valuesOf(y), monthQty: null, ytdQty: null });
    const boqOrder: string[] = [];
    const info = new Map<string, { ma: string | null; noiDung: string | null; donVi: string | null }>();
    for (const b of [...(y?.dongBoq ?? []), ...(m?.dongBoq ?? [])] as (typeof head.dongBoq[number] & BoqQtySource)[]) {
      if (!boqOrder.includes(b.dongBoqKey)) boqOrder.push(b.dongBoqKey);
      info.set(b.dongBoqKey, { ma: b.ma, noiDung: b.noiDung, donVi: b.donVi ?? null });
    }
    const mBoq = new Map((m?.dongBoq ?? []).map((b) => [b.dongBoqKey, b]));
    const yBoq = new Map((y?.dongBoq ?? []).map((b) => [b.dongBoqKey, b]));
    for (const bk of boqOrder) {
      const i = info.get(bk)!;
      rows.push({
        key: `BOQ:${wk}:${bk}`, loai: 'DONG_BOQ', hangMuc: label, ma: i.ma, noiDung: i.noiDung ?? '', donVi: i.donVi,
        month: valuesOf(mBoq.get(bk)), ytd: valuesOf(yBoq.get(bk)),
        monthQty: qtyOf(mBoq.get(bk) as BoqQtySource | undefined), ytdQty: qtyOf(yBoq.get(bk) as BoqQtySource | undefined),
      });
    }
  }
  return rows;
}

async function runReports(ctx: ReportRunContext, p: ParsedParams) {
  const base = { year: p.year, contractId: p.hopDongId, measure: p.thuocDo };
  const monthReport = await buildOutputReport(ctx.prisma, ctx.scoped, p.projectId, { ...base, month: p.month, fromMonth: p.month });
  const ytdReport = await buildOutputReport(ctx.prisma, ctx.scoped, p.projectId, { ...base, month: p.month, fromMonth: 1 });
  return { monthReport, ytdReport };
}

function parseRowKey(dongKey: string): { wbs: string | null; boq: string | null } {
  const parts = dongKey.split(':');
  const ok = (v: string | undefined) => v !== undefined && (v === 'CHUNG' || zUuid.safeParse(v).success);
  if (parts[0] === 'HM' && parts.length === 2 && ok(parts[1])) return { wbs: parts[1] === 'CHUNG' ? null : parts[1]!, boq: null };
  if (parts[0] === 'BOQ' && parts.length === 3 && ok(parts[1]) && zUuid.safeParse(parts[2]).success) return { wbs: parts[1] === 'CHUNG' ? null : parts[1]!, boq: parts[2]! };
  throw new BadRequestException('Khóa dòng (dongKey) phải có dạng "HM:<hạng mục>" hoặc "BOQ:<hạng mục>:<dòng BOQ>".');
}

export const monthlyOutputReport: ReportDefinition = {
  ma: MONTHLY_OUTPUT_REPORT_CODE,
  ten: 'Sản lượng thi công tháng',
  nhom: 'KHOI_LUONG_SAN_LUONG',
  moTa: 'Sản lượng (phần của 368) theo hạng mục và dòng BOQ trong tháng và lũy kế năm, theo ba thước đo: nhật ký đã xác nhận, nghiệm thu đã ký, thanh toán đã chốt; so với kế hoạch sản lượng đã duyệt.',
  cachTinh:
    'Lấy đúng hàm sản lượng thực hiện của màn hình Sản lượng (M21-3): theo nhật ký = khối lượng nhật ký đã xác nhận × đơn giá phiên bản hợp đồng hiệu lực ngày nhật ký; theo nghiệm thu = biên bản đạt đã ký; theo thanh toán = kỳ đã chốt (trước thu hồi tạm ứng, giữ lại). Kế hoạch = kế hoạch sản lượng năm đã duyệt (phiên bản hiệu lực). Hợp đồng liên danh chỉ lấy phần 368. % đạt = thực hiện theo thước đo chọn ÷ kế hoạch. Lũy kế năm tính từ 01/01 đến hết tháng báo cáo. Dòng tổng cộng là số tháng và lũy kế của bảng tháng M21-3.',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DU_AN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const p = parseMonthlyOutputParams(rawParams);
    const project = await projectOrFail(ctx, p.projectId);
    const showValue = can(ctx.me, 'SAN_LUONG_XEM', project.id);
    const { monthReport, ytdReport } = await runReports(ctx, p);
    const measure = monthReport.thuocDoTinhPhanTram;
    const params = normalizedParams(p);
    const visibleColumns = ALL_COLUMNS.filter((c) => !c.quyenXem || showValue);

    const dong: ReportOutputRow[] = mergeMonthlyRows(monthReport, ytdReport).map((r) => {
      const o: ReportOutputRow['o'] = {
        loaiDong: r.loai === 'HANG_MUC' ? 'Hạng mục' : 'Dòng BOQ',
        ma: r.ma ?? '',
        noiDung: r.noiDung,
        donVi: r.donVi ?? '',
        // M25-2b: khối lượng theo ba thước đo — chỉ dòng BOQ; dòng hạng mục để trống (khác đơn vị, không cộng).
        klNhatKyThang: r.monthQty?.nhatKy ?? null, klNghiemThuThang: r.monthQty?.nghiemThu ?? null, klThanhToanThang: r.monthQty?.thanhToan ?? null,
        klNhatKyLuyKe: r.ytdQty?.nhatKy ?? null, klNghiemThuLuyKe: r.ytdQty?.nghiemThu ?? null, klThanhToanLuyKe: r.ytdQty?.thanhToan ?? null,
        tyLeThang: completionBp(pick(r.month, measure), r.month.keHoach),
        tyLeLuyKe: completionBp(pick(r.ytd, measure), r.ytd.keHoach),
      };
      const nguon: ReportOutputRow['nguon'] = {};
      if (r.monthQty && r.ytdQty) {
        for (const [cot, src] of Object.entries(QUANTITY_COLUMNS)) {
          const q = pickQty(src.ytd ? r.ytdQty : r.monthQty, src.measure);
          if (parseQuantity(q) !== 0n) nguon[cot] = { dongKey: r.key, cot, duongDanApi: buildSourceApiPath(MONTHLY_OUTPUT_REPORT_CODE, params, r.key, cot) };
        }
      }
      if (showValue) {
        Object.assign(o, {
          keHoachThang: r.month.keHoach, nhatKyThang: r.month.nhatKy, nghiemThuThang: r.month.nghiemThu, thanhToanThang: r.month.thanhToan,
          keHoachLuyKe: r.ytd.keHoach, nhatKyLuyKe: r.ytd.nhatKy, nghiemThuLuyKe: r.ytd.nghiemThu, thanhToanLuyKe: r.ytd.thanhToan,
        });
        for (const [cot, src] of Object.entries(SOURCE_COLUMNS)) {
          const v = src.ytd ? pick(r.ytd, src.measure) : pick(r.month, src.measure);
          if (v !== 0n) nguon[cot] = { dongKey: r.key, cot, duongDanApi: buildSourceApiPath(MONTHLY_OUTPUT_REPORT_CODE, params, r.key, cot) };
        }
      }
      return { key: r.key, nhom: r.hangMuc, o, nguon };
    });

    // Dòng tổng cộng: số tháng và lũy kế đầu năm của bảng tháng M21-3 (cùng hàm, cùng cách chia liên danh).
    const monthTotal = valuesOf(monthReport.thang.find((t) => t.thang === p.month));
    const ytdTotal = monthReport.thang.filter((t) => t.thang <= p.month).reduce<Values>((a, t) => ({ keHoach: a.keHoach + t.keHoach, nhatKy: a.nhatKy + t.nhatKy, nghiemThu: a.nghiemThu + t.nghiemThu, thanhToan: a.thanhToan + t.thanhToan }), { ...ZERO });
    const tong: ReportRunOutput['tong'] = showValue
      ? {
          keHoachThang: monthTotal.keHoach, nhatKyThang: monthTotal.nhatKy, nghiemThuThang: monthTotal.nghiemThu, thanhToanThang: monthTotal.thanhToan,
          keHoachLuyKe: ytdTotal.keHoach, nhatKyLuyKe: ytdTotal.nhatKy, nghiemThuLuyKe: ytdTotal.nghiemThu, thanhToanLuyKe: ytdTotal.thanhToan,
        }
      : {};

    const ghiChu: string[] = [
      `% đạt tính theo ${MEASURE_NAMES[measure]}.`,
      ...monthReport.hopDong.map((h) => `Hợp đồng ${h.so}: ${h.dangSoVoi ? `so với ${h.dangSoVoi.nhan}` : 'chưa có kế hoạch sản lượng đã duyệt'}${h.coLienDanh ? ' — liên danh, chỉ lấy phần 368' : ''}.`),
      'Hợp đồng liên danh: dòng tổng cộng lấy đúng số tháng của màn hình Sản lượng; cộng các dòng có thể lệch vài đồng do chia phần 368 trên từng ô.',
      'Khối lượng (KL) chỉ có ở dòng BOQ, theo đơn vị của dòng (hạng mục gồm nhiều đơn vị nên không cộng); là khối lượng của cả dòng, không chia liên danh. Kỳ thanh toán theo tỷ lệ % không có khối lượng.',
      ...(monthReport.nhatKyChuaGanDongBoq ? [`Có ${monthReport.nhatKyChuaGanDongBoq} dòng nhật ký đã xác nhận trong tháng chưa gắn dòng BOQ (không có giá trị).`] : []),
      ...(monthReport.nhatKyChuaCoDonGia ? [`Có ${monthReport.nhatKyChuaCoDonGia} dòng nhật ký trong tháng gắn dòng BOQ chưa có ở phiên bản hợp đồng hiệu lực ngày đó (chưa có đơn giá).`] : []),
      ...(showValue ? [] : ['Các cột giá trị đã được ẩn vì tài khoản không có quyền xem giá trị sản lượng (SAN_LUONG_XEM) ở dự án này.']),
      ...monthReport.ghiChu,
    ];
    const contractLabel = p.hopDongId ? monthReport.hopDong.find((h) => h.id === p.hopDongId)?.so : null;

    return {
      maBaoCao: MONTHLY_OUTPUT_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: params,
      nhanThamSo: [`Tháng ${String(p.month).padStart(2, '0')}/${p.year}`, `Dự án ${project.code} – ${project.name}`, contractLabel ? `Hợp đồng ${contractLabel}` : 'Mọi hợp đồng nhận thầu'].join('; '),
      projectId: project.id,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: visibleColumns,
      daCheCot: !showValue,
      quyenCotDaMo: showValue ? (['SAN_LUONG_XEM'] as Permission[]) : [],
      dong,
      tong,
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parseMonthlyOutputParams(rawParams);
    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    const isQuantity = cot in QUANTITY_COLUMNS;
    const src = SOURCE_COLUMNS[cot] ?? QUANTITY_COLUMNS[cot];
    if (!colDef || !src) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const filter = parseRowKey(dongKey);
    if (isQuantity && filter.boq === null) throw new BadRequestException('Cột khối lượng chỉ có ở dòng BOQ.');
    const project = await projectOrFail(ctx, p.projectId);
    const showValue = can(ctx.me, 'SAN_LUONG_XEM', project.id);
    // Cột khối lượng: ai chạy được báo cáo đều xem được nguồn (giá trị từng bản ghi chỉ khi có SAN_LUONG_XEM); cột tiền cần SAN_LUONG_XEM.
    if (!isQuantity && !showValue) {
      throw new ForbiddenException('Bạn không có quyền xem nguồn của cột giá trị sản lượng (cần quyền SAN_LUONG_XEM).');
    }
    const mm = String(p.month).padStart(2, '0');
    const fromIso = src.ytd ? `${p.year}-01-01` : `${p.year}-${mm}-01`;
    const toIso = lastIsoOfMonth(p.year, p.month);
    const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
    // Người chạy được báo cáo đã xem được dự án (DU_AN_XEM); bản ghi gốc của dự án mở được theo cùng quyền đó.
    const canOpen = can(ctx.me, 'DU_AN_XEM', project.id);

    const banGhi: ReportSourceRecord[] = [];
    let total = 0n;
    let totalQty = 0n;
    for (const contract of await mainContractsOf(ctx.scoped, project.id, p.hopDongId)) {
      const { share } = await contractShare(ctx.prisma, ctx.scoped, contract);
      const loaded = await loadContractFacts(ctx.scoped, contract, day(fromIso), day(toIso));
      const bySource = new Map<string, { amount: Money; qty: bigint | null }>();
      for (const f of loaded.facts) {
        if (f.measure !== src.measure) continue;
        if (f.wbsNodeId !== filter.wbs) continue;
        if (filter.boq !== null && f.boqLineKey !== filter.boq) continue;
        // Cột khối lượng: chỉ các dữ kiện có khối lượng (kỳ thanh toán theo tỷ lệ % không cộng vào khối lượng).
        if (isQuantity && f.quantity === null) continue;
        const cur = bySource.get(f.sourceId) ?? { amount: 0n, qty: null };
        cur.amount += f.amount;
        if (f.quantity !== null) cur.qty = (cur.qty ?? 0n) + f.quantity;
        bySource.set(f.sourceId, cur);
      }
      for (const [id, agg] of bySource) {
        const label = loaded.labels.get(id)!;
        const own = share(agg.amount);
        total += own;
        if (agg.qty !== null) totalQty += agg.qty;
        const path = label.loai === 'NHAT_KY' ? `nhat-ky/${id}` : label.loai === 'BIEN_BAN_NGHIEM_THU' ? `nghiem-thu/${id}` : `thanh-toan/${id}`;
        banGhi.push({
          id: canOpen ? id : null,
          loai: label.loai,
          loaiChiTiet: src.measure,
          soHieu: label.nhan,
          ngay: label.ngay,
          dienGiai: `Hợp đồng ${contract.number}`,
          soLuong: filter.boq !== null && agg.qty !== null ? formatQuantity(agg.qty) : null,
          giaTri: showValue ? own : null,
          duocMo: canOpen,
          duongDan: canOpen ? path : null,
          ghiChu: canOpen ? null : 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.',
        });
      }
    }
    banGhi.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.soHieu.localeCompare(b.soHieu, 'vi'));
    return { maBaoCao: MONTHLY_OUTPUT_REPORT_CODE, dongKey, cot, tenCot: colDef.ten, tongSoBanGhi: banGhi.length, tongSoLuong: isQuantity ? formatQuantity(totalQty) : null, tongGiaTri: showValue ? total : null, banGhi };
  },
};
