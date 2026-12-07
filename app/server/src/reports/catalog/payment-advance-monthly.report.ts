// M32-10 (docs/67 mục 4.5 điểm 2, mục 11; kiểm thử mục 7 số 13, 14, 17): báo cáo theo mẫu công ty
// "Thanh toán và tạm ứng – hoàn ứng theo tháng" (`THANH_TOAN_TAM_UNG_THANG`), nhóm MAU_CONG_TY.
// - Tham số: `nam` (bắt buộc), `denNgay` (mặc định hôm nay theo giờ Việt Nam, không quá 31/12 của năm), bộ lọc khu vực/đội (M32-3).
// - Chỉ dự án người chạy có quyền `DONG_TIEN_XEM` (phân hệ gốc M5); lọc qua lớp phạm vi dự án; tài khoản ngoài bị chặn ở cổng.
// - Mỗi dòng một dự án (gộp các hợp đồng nhận thầu). Số lấy từ đúng bảng gốc: tiền thu M5 (`CashEntry` THU chưa hủy), tạm ứng
//   (`Advance.agreedAmount`), hoàn ứng (`AdvanceRecovery`). Không cộng `AdvanceDisbursement` (tránh cộng tạm ứng hai lần).
// - Mỗi ô có liên kết nguồn (M25 mục B.5); xuất Excel thường và theo bố cục (M32-8) dùng khung chung.
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { unitFilterProjects } from '../../access/region-scope.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { zUuid } from '../../common/validation.js';
import type { Money } from '../../money/money.js';
import { contractShare } from '../../output/output-actual-queries.js';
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
  buildPaymentAdvanceRows,
  cashMonthCol,
  MONTHS,
  recoveryMonthCol,
  totalsOf,
  type PaCashInput,
  type PaRecoveryInput,
  type PaRow,
} from './payment-advance-monthly-calc.js';

export const PAYMENT_ADVANCE_MONTHLY_REPORT_CODE = 'THANH_TOAN_TAM_UNG_THANG';

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'nam', ten: 'Năm', loai: 'chuoi', batBuoc: true, moTa: 'Năm báo cáo, ví dụ 2026.' },
  { ma: 'denNgay', ten: 'Đến ngày', loai: 'ngay', batBuoc: false, moTa: 'Để trống là hôm nay (không quá 31/12 của năm). Tháng sau ngày này để trống.' },
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: false, moTa: 'Để trống để lấy mọi dự án trong phạm vi quyền.' },
  { ma: 'khuVuc', ten: 'Mã khu vực', loai: 'chuoi', batBuoc: false, moTa: 'Mã đơn vị khu vực (Quản trị → Tổ chức); để trống = mọi khu vực.' },
  { ma: 'doi', ten: 'Mã đội thi công', loai: 'chuoi', batBuoc: false, moTa: 'Mã đội thi công (Quản trị → Tổ chức); để trống = mọi đội.' },
];

const money = (ma: string, ten: string, doRong = 16): ReportColumnDef => ({ ma, ten, kieu: 'tien', coTong: true, coNguon: true, doRong });

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'maCongTrinh', ten: 'Mã công trình', kieu: 'chu', doRong: 14 },
  { ma: 'tenCongTrinh', ten: 'Tên công trình', kieu: 'chu', doRong: 36 },
  money('ttTruoc', 'Thanh toán lũy kế hết năm trước', 18),
  ...MONTHS.map((m) => money(cashMonthCol(m), `Thanh toán tháng ${m}`)),
  money('ttLuyKeNam', 'Thanh toán lũy kế năm', 18),
  money('ttTichLuy', 'Thanh toán tích lũy công trình', 18),
  money('tuTong', 'Tạm ứng theo hợp đồng', 18),
  money('tuDaTruTruoc', 'Đã hoàn ứng hết năm trước', 18),
  ...MONTHS.map((m) => money(recoveryMonthCol(m), `Hoàn ứng tháng ${m}`)),
  money('huLuyKeNam', 'Hoàn ứng lũy kế năm', 18),
  money('tuConLai', 'Tạm ứng còn lại', 18),
];

const SOURCE_LABELS: Record<string, string> = { TIEN_THU: 'Tiền thu', TAM_UNG: 'Tạm ứng theo hợp đồng', HOAN_UNG: 'Hoàn ứng' };

// ---------------------------------------------------------------- Tham số

interface ParsedParams {
  year: number;
  toIso: string;
  projectId: string | null;
  khuVuc: string | null;
  doi: string | null;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function vnTodayIso(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function validIso(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

export function parsePaymentAdvanceParams(raw: Record<string, unknown>, today: string = vnTodayIso()): ParsedParams {
  const yearText = strParam(raw, 'nam');
  if (!yearText || !/^\d{4}$/.test(yearText)) throw new BadRequestException('Cần nhập năm báo cáo (nam), ví dụ 2026.');
  const year = Number(yearText);
  if (year < 2000 || year > 2100) throw new BadRequestException('Năm báo cáo phải trong khoảng 2000–2100.');
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const given = strParam(raw, 'denNgay');
  let toIso: string;
  if (given) {
    if (!validIso(given)) throw new BadRequestException('Ngày xem (denNgay) không hợp lệ, dạng YYYY-MM-DD.');
    if (given < start || given > end) throw new BadRequestException(`Ngày xem phải trong năm ${year} (từ 01/01 đến 31/12).`);
    toIso = given;
  } else {
    toIso = today < start || today > end ? end : today;
  }
  const projectId = strParam(raw, 'projectId');
  if (projectId && !zUuid.safeParse(projectId).success) throw new BadRequestException('Mã dự án không hợp lệ.');
  const khuVuc = strParam(raw, 'khuVuc');
  const doi = strParam(raw, 'doi');
  for (const code of [khuVuc, doi]) if (code && code.length > 80) throw new BadRequestException('Mã khu vực, đội quá dài.');
  return { year, toIso, projectId, khuVuc, doi };
}

// ---------------------------------------------------------------- Nạp dữ liệu qua lớp lọc phạm vi

const day = (d: Date) => d.toISOString().slice(0, 10);

async function load(ctx: ReportRunContext, p: ParsedParams) {
  if (!canAnywhere(ctx.me, 'DONG_TIEN_XEM')) throw new ForbiddenException('Cần quyền xem dòng tiền (DONG_TIEN_XEM) để chạy báo cáo thanh toán và tạm ứng.');
  // Khu vực, đội nhập theo mã đơn vị (như báo cáo M32-9); lọc bằng hàm M32-3 (gồm đơn vị con còn hiệu lực), chỉ thu hẹp phạm vi đã có.
  const unitIds: (string | undefined)[] = [];
  for (const [code, type, label] of [[p.khuVuc, 'KHU_VUC', 'khu vực'], [p.doi, 'DOI_THI_CONG', 'đội thi công']] as const) {
    if (!code) { unitIds.push(undefined); continue; }
    const unit = await ctx.prisma.orgUnit.findUnique({ where: { code }, select: { id: true, type: true } });
    if (!unit || unit.type !== type) throw new BadRequestException(`Không tìm thấy ${label} có mã "${code}".`);
    unitIds.push(unit.id);
  }
  const filter = await unitFilterProjects(ctx.prisma, unitIds[0], unitIds[1]);
  if (filter.invalid) throw new BadRequestException('Mã khu vực, đội không hợp lệ.');
  const ids = filter.ids ? [...filter.ids].filter((id) => !p.projectId || id === p.projectId) : p.projectId ? [p.projectId] : null;
  const visible = await ctx.scoped.project.findMany({
    ...(ids ? { where: { id: { in: ids } } } : {}),
    orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true },
  });
  const allowed = visible.filter((project) => can(ctx.me, 'DONG_TIEN_XEM', project.id));
  if (p.projectId && !allowed.length) throw new NotFoundException('Không tìm thấy dự án.');
  const projectIds = allowed.map((project) => project.id);
  const contracts = projectIds.length
    ? await ctx.scoped.contract.findMany({ where: { projectId: { in: projectIds }, direction: 'NHAN_THAU' }, select: { id: true, projectId: true, number: true, partyBId: true } })
    : [];
  const contractIds = contracts.map((c) => c.id);
  const toDate = new Date(`${p.toIso}T00:00:00.000Z`);
  const [cashRows, advanceRows, recoveryRows] = contractIds.length
    ? await Promise.all([
      ctx.scoped.cashEntry.findMany({
        where: { contractId: { in: contractIds }, direction: 'THU', cancelledAt: null, date: { lte: toDate } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, projectId: true, contractId: true, date: true, amount: true, documentRef: true, note: true },
      }),
      ctx.scoped.advance.findMany({ where: { contractId: { in: contractIds } }, select: { id: true, projectId: true, contractId: true, agreedAmount: true, note: true } }),
      ctx.scoped.advanceRecovery.findMany({
        where: { advance: { contractId: { in: contractIds } }, date: { lte: toDate } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, projectId: true, advanceId: true, date: true, amount: true, periodRef: true, note: true, advance: { select: { contractId: true } } },
      }),
    ])
    : [[], [], []];
  const share = new Map<string, (amount: Money) => Money>();
  const jvContracts: string[] = [];
  for (const c of contracts) {
    const s = await contractShare(ctx.prisma, ctx.scoped, c);
    share.set(c.id, s.share);
    if (s.jv) jvContracts.push(c.number);
  }
  const cash: PaCashInput[] = cashRows.map((r) => ({ id: r.id, projectId: r.projectId, contractId: r.contractId, date: day(r.date), amount: r.amount }));
  const recoveries: PaRecoveryInput[] = recoveryRows.map((r) => ({ id: r.id, projectId: r.projectId, contractId: r.advance.contractId, advanceId: r.advanceId, date: day(r.date), amount: r.amount }));
  // Chỉ hiện dự án có hợp đồng nhận thầu (dự án chưa có hợp đồng thì không có tiền thu, tạm ứng).
  const withContracts = new Set(contracts.map((c) => c.projectId));
  const projects = allowed.filter((project) => withContracts.has(project.id));
  const rows = buildPaymentAdvanceRows({ year: p.year, toIso: p.toIso, projects, contracts, cash, advances: advanceRows, recoveries, share });
  return { projects, contracts, cashRows, advanceRows, recoveryRows, rows, jvContracts };
}

function paramsOf(p: ParsedParams): Record<string, unknown> {
  return { nam: p.year, denNgay: p.toIso, ...(p.projectId ? { projectId: p.projectId } : {}), ...(p.khuVuc ? { khuVuc: p.khuVuc } : {}), ...(p.doi ? { doi: p.doi } : {}) };
}

export const paymentAdvanceMonthlyReport: ReportDefinition = {
  ma: PAYMENT_ADVANCE_MONTHLY_REPORT_CODE,
  ten: 'Thanh toán và tạm ứng – hoàn ứng theo tháng',
  nhom: 'MAU_CONG_TY',
  moTa: 'Mỗi dự án một dòng: phần A tiền chủ đầu tư thanh toán lũy kế hết năm trước, từng tháng 1–12, lũy kế năm, tích lũy công trình; phần B tạm ứng theo hợp đồng, đã hoàn ứng hết năm trước, hoàn ứng từng tháng, lũy kế năm, còn lại.',
  cachTinh:
    'Thanh toán tháng = tổng tiền thu (phân hệ dòng tiền, phiếu thu chưa hủy) của các hợp đồng nhận thầu của dự án theo ngày thu, gồm cả tiền tạm ứng chủ đầu tư chuyển. Không cộng thêm khoản giải ngân tạm ứng, để tiền tạm ứng không bị tính hai lần. Tạm ứng theo hợp đồng = tổng giá trị tạm ứng đã thỏa thuận. Hoàn ứng tháng = tổng khoản thu hồi tạm ứng theo ngày thu hồi. Còn lại = tạm ứng theo hợp đồng − đã hoàn ứng hết năm trước − hoàn ứng lũy kế năm. Tháng sau ngày xem để trống. Hợp đồng liên danh chỉ lấy phần của 368.',
  thamSo: PARAMS,
  quyenCan: ['DONG_TIEN_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'CONG_NO',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DONG_TIEN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const p = parsePaymentAdvanceParams(rawParams);
    const { rows, jvContracts } = await load(ctx, p);
    const params = paramsOf(p);
    const dong: ReportOutputRow[] = rows.map((row) => {
      const nguon: ReportOutputRow['nguon'] = {};
      for (const cot of Object.keys(row.nguon)) nguon[cot] = { dongKey: row.key, cot, duongDanApi: buildSourceApiPath(PAYMENT_ADVANCE_MONTHLY_REPORT_CODE, params, row.key, cot) };
      return { key: row.key, nhom: null, o: row.o, nguon };
    });
    const lastMonth = Number(p.toIso.slice(5, 7));
    const ghiChu = [
      'Thanh toán gồm cả tiền tạm ứng chủ đầu tư chuyển (theo phiếu thu); không cộng thêm khoản giải ngân tạm ứng nên tạm ứng không bị tính hai lần.',
      ...(lastMonth < 12 ? [`Tháng ${lastMonth + 1}–12 để trống vì sau ngày xem ${formatVnDate(p.toIso)}.`] : []),
      ...(jvContracts.length ? [`Hợp đồng liên danh (${jvContracts.join(', ')}): chỉ lấy phần của 368.`] : []),
      ...(rows.length ? [] : ['Không có dự án nào có hợp đồng nhận thầu trong phạm vi bạn được xem.']),
    ];
    return {
      maBaoCao: PAYMENT_ADVANCE_MONTHLY_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: params,
      nhanThamSo: [`Năm ${p.year}`, `Đến ngày ${formatVnDate(p.toIso)}`, ...(p.khuVuc ? [`Khu vực ${p.khuVuc}`] : []), ...(p.doi ? [`Đội ${p.doi}`] : []), p.projectId ? 'Một dự án đã chọn' : 'Mọi dự án trong phạm vi quyền'].join('; '),
      projectId: p.projectId,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: [...ALL_COLUMNS],
      daCheCot: false,
      quyenCotDaMo: [],
      dong,
      tong: totalsOf(rows),
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parsePaymentAdvanceParams(rawParams);
    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const data = await load(ctx, p);
    const row: PaRow | undefined = data.rows.find((r) => r.key === dongKey);
    if (!row) throw new BadRequestException('Không tìm thấy dòng báo cáo (dongKey) với tham số này.');
    const contractNo = new Map(data.contracts.map((c) => [c.id, c.number]));
    const cashById = new Map(data.cashRows.map((r) => [r.id, r]));
    const advById = new Map(data.advanceRows.map((r) => [r.id, r]));
    const recById = new Map(data.recoveryRows.map((r) => [r.id, r]));
    const canOpen = can(ctx.me, 'DONG_TIEN_XEM', row.projectId);
    const noOpen = 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.';
    const banGhi: ReportSourceRecord[] = (row.nguon[cot] ?? []).map((s) => {
      if (s.loai === 'TIEN_THU') {
        const r = cashById.get(s.id)!;
        return {
          id: canOpen ? r.id : null, loai: 'TIEN_THU', loaiChiTiet: 'THU', soHieu: r.documentRef, ngay: day(r.date),
          dienGiai: `${SOURCE_LABELS.TIEN_THU} — hợp đồng ${contractNo.get(r.contractId) ?? ''}${r.note ? ` — ${r.note}` : ''}`,
          soLuong: null, giaTri: r.amount, duocMo: canOpen, duongDan: canOpen ? `du-an/${r.projectId}/dong-tien/thu-chi/${r.contractId}` : null, ghiChu: canOpen ? null : noOpen,
        };
      }
      if (s.loai === 'TAM_UNG') {
        const r = advById.get(s.id)!;
        return {
          id: canOpen ? r.id : null, loai: 'TAM_UNG', loaiChiTiet: null, soHieu: `Tạm ứng hợp đồng ${contractNo.get(r.contractId) ?? ''}`, ngay: '',
          dienGiai: `${SOURCE_LABELS.TAM_UNG}${r.note ? ` — ${r.note}` : ''}`,
          soLuong: null, giaTri: r.agreedAmount, duocMo: canOpen, duongDan: canOpen ? `hop-dong/${r.contractId}/tam-ung` : null, ghiChu: canOpen ? null : noOpen,
        };
      }
      const r = recById.get(s.id)!;
      return {
        id: canOpen ? r.id : null, loai: 'HOAN_UNG', loaiChiTiet: null, soHieu: r.periodRef ?? `Hoàn ứng hợp đồng ${contractNo.get(r.advance.contractId) ?? ''}`, ngay: day(r.date),
        dienGiai: `${SOURCE_LABELS.HOAN_UNG}${r.note ? ` — ${r.note}` : ''}`,
        soLuong: null, giaTri: r.amount, duocMo: canOpen, duongDan: canOpen ? `hop-dong/${r.advance.contractId}/tam-ung` : null, ghiChu: canOpen ? null : noOpen,
      };
    });
    const cell = row.o[cot];
    return {
      maBaoCao: PAYMENT_ADVANCE_MONTHLY_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: banGhi.length,
      tongSoLuong: null,
      tongGiaTri: typeof cell === 'bigint' ? cell : null,
      banGhi,
    };
  },
};
