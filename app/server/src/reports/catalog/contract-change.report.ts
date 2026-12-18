// M25-2 (docs/58 mục B.4 số 4, B.5, B.6; kiểm thử B.9 số 1, 2):
// Báo cáo dựng sẵn "Phát sinh so hợp đồng" (`PHAT_SINH_SO_HOP_DONG`) — theo hợp đồng nhận thầu.
// - Giá trị ban đầu = phiên bản gốc (M1); từng phụ lục (trừ phụ lục đã hủy) với mức tăng/giảm so với phiên bản nó dựa vào;
//   giá trị hiện hành = phiên bản HIỆU LỰC tại ngày xem (đúng hàm `pickEffectiveVersion` của M1, như trần thanh toán) — B.9 số 1.
// - Thay đổi M11 loại phát sinh và điều chỉnh giá (không gồm gia hạn — không có tiền): loại, trạng thái, giá trị đề nghị – chấp thuận.
//   Phần chờ chấp thuận (chờ duyệt nội bộ, đã duyệt nội bộ, đã gửi bên giao thầu) và phần đã chấp thuận nhưng chưa vào phụ lục ghi riêng,
//   KHÔNG cộng vào giá trị hiện hành (giá trị hiện hành chỉ đổi khi phụ lục có hiệu lực). Thay đổi nháp, đã hủy không đưa vào.
// - Khối lượng theo dòng BOQ: ban đầu (phiên bản gốc) – hiện hành (phiên bản hiệu lực) – chênh; thành tiền hiện hành và chênh.
// - % tăng = (hiện hành − ban đầu) ÷ ban đầu theo phần vạn, làm tròn một lần nửa lên.
// - Chỉ hợp đồng nhận thầu nên không có đơn giá giao thầu cần che; giá trị hợp đồng nhận thầu xem được với DU_AN_XEM như màn hình Hợp đồng.
// - GD-25a (góp ý GY-0006): các cột tiền (thành tiền dòng BOQ suy ra từ đơn giá nhận thầu, giá trị phiên bản, thay đổi) che theo cùng
//   quy tắc với BOQ (canSeeContractPriceTotals — CONTRACT_PRICE_PERMISSIONS): người không có quyền chỉ thấy cột khối lượng, % tăng.

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { canSeeContractPriceTotals, outputContextFor } from '../../access/redaction.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { requirePermission } from '../../common/guards.js';
import { parseInput, zDate, zUuid } from '../../common/validation.js';
import { pickEffectiveVersion } from '../../contracts/versioning.js';
import { formatQuantity, roundMoney, type Money } from '../../money/money.js';
import { scaled } from '../../stock/stock-queries.js';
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

export const CONTRACT_CHANGE_REPORT_CODE = 'PHAT_SINH_SO_HOP_DONG';

const VERSION_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_KY: 'Chờ ký', HIEU_LUC: 'Hiệu lực', HUY: 'Đã hủy' };
const CHANGE_STATUS_LABELS: Record<string, string> = {
  NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt nội bộ', DA_DUYET: 'Đã duyệt nội bộ', DA_GUI: 'Đã gửi bên giao thầu', CHAP_THUAN: 'Chấp thuận',
  CHAP_THUAN_MOT_PHAN: 'Chấp thuận một phần', KHONG_CHAP_THUAN: 'Không chấp thuận', DA_VAO_PHU_LUC: 'Đã vào phụ lục', HUY: 'Đã hủy',
};
const CHANGE_KIND_LABELS: Record<string, string> = { PHAT_SINH: 'Phát sinh', DIEU_CHINH_GIA: 'Điều chỉnh giá', GIA_HAN: 'Gia hạn' };
/** Chờ chấp thuận: đã trình hoặc đã gửi, bên giao thầu chưa quyết định. */
export const PENDING_CHANGE_STATUSES = ['CHO_DUYET', 'DA_DUYET', 'DA_GUI'] as const;
/** Đã chấp thuận nhưng chưa có phụ lục hiệu lực. */
export const APPROVED_NOT_AMENDED_STATUSES = ['CHAP_THUAN', 'CHAP_THUAN_MOT_PHAN'] as const;

const PARAMS: readonly ReportParamDef[] = [
  { ma: 'projectId', ten: 'Dự án', loai: 'duAn', batBuoc: true },
  { ma: 'hopDongId', ten: 'Hợp đồng nhận thầu', loai: 'hopDong', batBuoc: false, moTa: 'Để trống để xem mọi hợp đồng nhận thầu của dự án.' },
  { ma: 'denNgay', ten: 'Giá trị hiện hành tại ngày', loai: 'ngay', batBuoc: false, moTa: 'Để trống là hôm nay.' },
];

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'loaiDong', ten: 'Loại dòng', kieu: 'chu', doRong: 22 },
  { ma: 'ma', ten: 'Số hiệu / mã', kieu: 'chu', doRong: 16 },
  { ma: 'noiDung', ten: 'Nội dung', kieu: 'chu', doRong: 40 },
  { ma: 'trangThai', ten: 'Trạng thái', kieu: 'chu', doRong: 20 },
  { ma: 'ngay', ten: 'Ngày', kieu: 'ngay', doRong: 12 },
  { ma: 'donVi', ten: 'Đơn vị', kieu: 'chu', doRong: 8 },
  { ma: 'klBanDau', ten: 'Khối lượng ban đầu', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'klHienHanh', ten: 'Khối lượng hiện hành', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'klChenh', ten: 'Khối lượng chênh', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'giaTriDeNghi', ten: 'Giá trị đề nghị', kieu: 'tien', coNguon: true, doRong: 18 },
  { ma: 'giaTriChapThuan', ten: 'Giá trị chấp thuận', kieu: 'tien', coNguon: true, doRong: 18 },
  { ma: 'giaTri', ten: 'Giá trị hợp đồng / thành tiền', kieu: 'tien', coNguon: true, doRong: 20 },
  { ma: 'giaTriChenh', ten: 'Tăng (giảm)', kieu: 'tien', coNguon: true, doRong: 18 },
  { ma: 'tyLeTang', ten: '% tăng', kieu: 'phanVan', doRong: 10 },
];

/** GD-25a: cột tiền theo đơn giá nhận thầu — che với người không có quyền xem đơn giá hợp đồng nhận thầu của dự án. */
const MONEY_COLUMNS: ReadonlySet<string> = new Set(['giaTriDeNghi', 'giaTriChapThuan', 'giaTri', 'giaTriChenh']);

function canSeeMainPrice(me: UserContext, projectId: string): boolean {
  return canSeeContractPriceTotals(outputContextFor(me), { direction: 'NHAN_THAU', projectId });
}

// ---------------------------------------------------------------- Phần tính thuần (kiểm thử không cần CSDL)

export interface VersionInput {
  id: string;
  seq: number;
  kind: 'GOC' | 'PHU_LUC';
  number: string | null;
  status: 'NHAP' | 'CHO_KY' | 'HIEU_LUC' | 'HUY';
  effectiveDate: Date | null;
  value: Money;
  basedOnVersionId: string | null;
  note: string | null;
}
export interface BoqInput {
  versionId: string;
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  /** Khối lượng nhân 10.000 (4 chữ số lẻ). */
  quantity: bigint;
  amount: Money;
  sortOrder: number;
}
export interface ChangeInput {
  id: string;
  number: string;
  kind: 'PHAT_SINH' | 'DIEU_CHINH_GIA' | 'GIA_HAN';
  title: string;
  status: string;
  eventDate: Date;
  proposedAmount: Money;
  approvedAmount: Money | null;
  contractVersionId: string | null;
}

/** Một ô có nguồn: danh sách bản ghi (loại, mã) đã tạo nên ô. */
export interface CellSource {
  loai: 'PHIEN_BAN_HOP_DONG' | 'THAY_DOI_HOP_DONG';
  id: string;
}
export interface ChangeReportRow {
  key: string;
  nhom: string;
  o: Record<string, string | number | bigint | null>;
  nguon: Record<string, CellSource[]>;
}

/** % tăng theo phần vạn, làm tròn một lần nửa lên (cả số âm, theo quy tắc chung của roundMoney); gốc không dương thì không có. */
export function increaseBp(current: Money, original: Money): number | null {
  if (original <= 0n) return null;
  return Number(roundMoney((current - original) * 10_000n, original, { mode: 'HALF_UP', unit: 1n }));
}

/** Dựng các dòng báo cáo của MỘT hợp đồng nhận thầu (hàm thuần: chỉ đặt cạnh nhau, trừ, chia các số đã lưu). */
export function buildContractChangeRows(input: {
  contract: { id: string; number: string };
  versions: readonly VersionInput[];
  boq: readonly BoqInput[];
  changes: readonly ChangeInput[];
  at: Date;
}): { rows: ChangeReportRow[]; original: VersionInput | null; effective: VersionInput | null } {
  const { contract, at } = input;
  const versions = input.versions.filter((v) => v.status !== 'HUY').sort((a, b) => a.seq - b.seq);
  const original = versions.find((v) => v.kind === 'GOC') ?? versions[0] ?? null;
  const effective = pickEffectiveVersion(versions, at);
  const rows: ChangeReportRow[] = [];
  const g1 = `Hợp đồng ${contract.number} — giá trị`;
  const g2 = `Hợp đồng ${contract.number} — thay đổi (phát sinh, điều chỉnh giá)`;
  const g3 = `Hợp đồng ${contract.number} — khối lượng theo dòng BOQ`;
  const blank = { donVi: '', klBanDau: null, klHienHanh: null, klChenh: null, giaTriDeNghi: null, giaTriChapThuan: null, giaTriChenh: null, tyLeTang: null };
  const byId = new Map(versions.map((v) => [v.id, v]));
  const ver = (v: VersionInput): CellSource[] => [{ loai: 'PHIEN_BAN_HOP_DONG', id: v.id }];

  // 1. Giá trị: ban đầu, từng phụ lục, hiện hành.
  for (const [i, v] of versions.entries()) {
    const isOriginal = v.id === original?.id;
    const base = v.basedOnVersionId ? byId.get(v.basedOnVersionId) : versions[i - 1];
    const diff = isOriginal || !base ? null : v.value - base.value;
    rows.push({
      key: `V:${v.id}`,
      nhom: g1,
      o: {
        ...blank,
        loaiDong: isOriginal ? 'Giá trị ban đầu' : 'Phụ lục',
        ma: v.number ?? (isOriginal ? 'Hợp đồng gốc' : `Phiên bản ${v.seq}`),
        noiDung: v.note ?? (isOriginal ? 'Hợp đồng ban đầu (phiên bản 0)' : `Phụ lục — phiên bản ${v.seq}`),
        trangThai: VERSION_STATUS_LABELS[v.status] ?? v.status,
        ngay: v.effectiveDate ? v.effectiveDate.toISOString().slice(0, 10) : null,
        giaTri: v.value,
        giaTriChenh: diff,
      },
      nguon: { giaTri: ver(v), ...(diff !== null && base ? { giaTriChenh: [...ver(base), ...ver(v)] } : {}) },
    });
  }
  const atIso = at.toISOString().slice(0, 10);
  rows.push({
    key: `HH:${contract.id}`,
    nhom: g1,
    o: {
      ...blank,
      loaiDong: 'Giá trị hiện hành',
      ma: effective ? (effective.number ?? (effective.id === original?.id ? 'Hợp đồng gốc' : `Phiên bản ${effective.seq}`)) : '',
      noiDung: effective ? `Phiên bản hiệu lực tại ngày ${formatVnDate(atIso)}` : `Chưa có phiên bản hiệu lực tại ngày ${formatVnDate(atIso)}`,
      trangThai: effective ? 'Hiệu lực' : '',
      ngay: effective?.effectiveDate ? effective.effectiveDate.toISOString().slice(0, 10) : null,
      giaTri: effective?.value ?? null,
      giaTriChenh: effective && original ? effective.value - original.value : null,
      tyLeTang: effective && original ? increaseBp(effective.value, original.value) : null,
    },
    nguon: effective ? { giaTri: ver(effective), ...(original ? { giaTriChenh: [...ver(original), ...(effective.id === original.id ? [] : ver(effective))] } : {}) } : {},
  });

  // 2. Thay đổi M11 có tiền (phát sinh, điều chỉnh giá), bỏ nháp và đã hủy.
  const changes = input.changes.filter((c) => c.kind !== 'GIA_HAN' && c.status !== 'NHAP' && c.status !== 'HUY');
  for (const c of changes) {
    const pending = (PENDING_CHANGE_STATUSES as readonly string[]).includes(c.status);
    const amendment = c.contractVersionId ? byId.get(c.contractVersionId) : undefined;
    rows.push({
      key: `TD:${c.id}`,
      nhom: g2,
      o: {
        ...blank,
        loaiDong: CHANGE_KIND_LABELS[c.kind] ?? c.kind,
        ma: c.number,
        noiDung: amendment ? `${c.title} (vào ${amendment.number ?? `phiên bản ${amendment.seq}`})` : c.title,
        trangThai: `${CHANGE_STATUS_LABELS[c.status] ?? c.status}${pending ? ' — chờ chấp thuận' : ''}`,
        ngay: c.eventDate.toISOString().slice(0, 10),
        giaTriDeNghi: c.proposedAmount,
        giaTriChapThuan: c.approvedAmount,
      },
      nguon: { giaTriDeNghi: [{ loai: 'THAY_DOI_HOP_DONG', id: c.id }], ...(c.approvedAmount !== null ? { giaTriChapThuan: [{ loai: 'THAY_DOI_HOP_DONG', id: c.id }] } : {}) },
    });
  }
  const sumRow = (key: string, label: string, list: readonly ChangeInput[], field: 'proposedAmount' | 'approvedAmount') => {
    rows.push({
      key: `${key}:${contract.id}`,
      nhom: g2,
      o: {
        ...blank,
        loaiDong: label,
        ma: '',
        noiDung: `${list.length} thay đổi — ghi riêng, KHÔNG cộng vào giá trị hiện hành`,
        trangThai: '',
        ngay: null,
        ...(field === 'proposedAmount' ? { giaTriDeNghi: list.reduce((s, c) => s + c.proposedAmount, 0n) } : { giaTriChapThuan: list.reduce((s, c) => s + (c.approvedAmount ?? 0n), 0n) }),
      },
      nguon: list.length ? { [field === 'proposedAmount' ? 'giaTriDeNghi' : 'giaTriChapThuan']: list.map((c) => ({ loai: 'THAY_DOI_HOP_DONG' as const, id: c.id })) } : {},
    });
  };
  sumRow('CCT', 'Cộng chờ chấp thuận', changes.filter((c) => (PENDING_CHANGE_STATUSES as readonly string[]).includes(c.status)), 'proposedAmount');
  sumRow('CTCPL', 'Cộng đã chấp thuận, chưa vào phụ lục', changes.filter((c) => (APPROVED_NOT_AMENDED_STATUSES as readonly string[]).includes(c.status)), 'approvedAmount');

  // 3. Khối lượng theo dòng BOQ: phiên bản gốc → phiên bản hiệu lực.
  const linesOf = (v: VersionInput | null) => new Map(input.boq.filter((b) => v && b.versionId === v.id).map((b) => [b.lineKey, b]));
  const origLines = linesOf(original);
  const effLines = linesOf(effective);
  const keys = [...new Set([...origLines.keys(), ...effLines.keys()])];
  const sortOf = (k: string) => (effLines.get(k) ?? origLines.get(k))!;
  keys.sort((a, b) => sortOf(a).sortOrder - sortOf(b).sortOrder || (sortOf(a).code ?? '').localeCompare(sortOf(b).code ?? '', 'vi'));
  for (const k of keys) {
    const o = origLines.get(k);
    const e = effLines.get(k);
    const info = (e ?? o)!;
    const qO = o?.quantity ?? 0n;
    const qE = e?.quantity ?? 0n;
    const srcO = original && o ? ver(original) : [];
    const srcE = effective && e ? ver(effective) : [];
    rows.push({
      key: `B:${contract.id}:${k}`,
      nhom: g3,
      o: {
        ...blank,
        loaiDong: o ? (e ? 'Dòng BOQ' : 'Dòng BOQ (đã bỏ)') : 'Dòng BOQ (mới)',
        ma: info.code ?? '',
        noiDung: info.description,
        trangThai: '',
        ngay: null,
        donVi: info.unit ?? '',
        klBanDau: formatQuantity(qO),
        klHienHanh: formatQuantity(qE),
        klChenh: formatQuantity(qE - qO),
        giaTri: e?.amount ?? 0n,
        giaTriChenh: (e?.amount ?? 0n) - (o?.amount ?? 0n),
      },
      nguon: {
        ...(srcO.length ? { klBanDau: srcO } : {}),
        ...(srcE.length ? { klHienHanh: srcE, giaTri: srcE } : {}),
        ...(srcO.length || srcE.length ? { klChenh: [...srcO, ...srcE.filter((s) => s.id !== srcO[0]?.id)], giaTriChenh: [...srcO, ...srcE.filter((s) => s.id !== srcO[0]?.id)] } : {}),
      },
    });
  }
  return { rows, original, effective };
}

// ---------------------------------------------------------------- Nạp dữ liệu qua lớp lọc phạm vi

interface ParsedParams {
  projectId: string;
  hopDongId: string | null;
  at: Date;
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

function parseParams(raw: Record<string, unknown>): ParsedParams {
  const projectId = strParam(raw, 'projectId');
  if (!projectId || !zUuid.safeParse(projectId).success) throw new BadRequestException('Cần chọn dự án hợp lệ (projectId) cho báo cáo phát sinh so hợp đồng.');
  const hopDongId = strParam(raw, 'hopDongId');
  if (hopDongId && !zUuid.safeParse(hopDongId).success) throw new BadRequestException('Mã hợp đồng không hợp lệ.');
  const at = parseInput(zDate, strParam(raw, 'denNgay') ?? vnTodayIso());
  return { projectId, hopDongId, at };
}

async function load(ctx: ReportRunContext, p: ParsedParams) {
  const project = await ctx.scoped.project.findUnique({ where: { id: p.projectId }, select: { id: true, code: true, name: true } });
  if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  requirePermission(ctx.me, 'DU_AN_XEM', project.id);
  let contracts: { id: string; number: string; direction: string; projectId: string }[];
  if (p.hopDongId) {
    const c = await ctx.scoped.contract.findUnique({ where: { id: p.hopDongId }, select: { id: true, number: true, direction: true, projectId: true } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (c.projectId !== project.id) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    if (c.direction !== 'NHAN_THAU') throw new BadRequestException('Báo cáo phát sinh so hợp đồng tính theo hợp đồng nhận thầu.');
    contracts = [c];
  } else {
    contracts = await ctx.scoped.contract.findMany({ where: { projectId: project.id, direction: 'NHAN_THAU' }, orderBy: { signedDate: 'asc' }, select: { id: true, number: true, direction: true, projectId: true } });
  }
  const results = [];
  for (const contract of contracts) {
    const versions = await ctx.scoped.contractVersion.findMany({ where: { contractId: contract.id }, orderBy: { seq: 'asc' } });
    const built0 = buildContractChangeRows({ contract, versions, boq: [], changes: [], at: p.at });
    const neededVersions = [built0.original?.id, built0.effective?.id].filter((v): v is string => Boolean(v));
    const boqRows = neededVersions.length
      ? await ctx.scoped.boqLine.findMany({ where: { versionId: { in: neededVersions } }, select: { versionId: true, lineKey: true, code: true, description: true, unit: true, quantity: true, amount: true, sortOrder: true } })
      : [];
    const changes = await ctx.scoped.contractChange.findMany({
      where: { contractId: contract.id },
      orderBy: { seq: 'asc' },
      select: { id: true, number: true, kind: true, title: true, status: true, eventDate: true, proposedAmount: true, approvedAmount: true, contractVersionId: true },
    });
    const built = buildContractChangeRows({ contract, versions, boq: boqRows.map((b) => ({ ...b, quantity: scaled(b.quantity) })), changes, at: p.at });
    results.push({ contract, versions, changes, built });
  }
  return { project, results };
}

export const contractChangeReport: ReportDefinition = {
  ma: CONTRACT_CHANGE_REPORT_CODE,
  ten: 'Phát sinh so hợp đồng',
  nhom: 'TIEN',
  moTa: 'Theo hợp đồng nhận thầu: giá trị ban đầu, từng phụ lục và thay đổi (phát sinh, điều chỉnh giá), giá trị hiện hành, % tăng; khối lượng theo dòng BOQ ban đầu – hiện hành – chênh.',
  cachTinh:
    'Giá trị ban đầu = phiên bản gốc của hợp đồng. Mỗi phụ lục ghi giá trị phiên bản và mức tăng (giảm) so với phiên bản nó dựa vào. Giá trị hiện hành = phiên bản hiệu lực tại ngày xem (như trần thanh toán). % tăng = (hiện hành − ban đầu) ÷ ban đầu. Thay đổi hợp đồng (phát sinh, điều chỉnh giá) hiện loại, trạng thái, giá trị đề nghị và chấp thuận; phần chờ chấp thuận và phần đã chấp thuận chưa vào phụ lục ghi riêng, không cộng vào giá trị hiện hành. Khối lượng theo dòng BOQ so phiên bản gốc với phiên bản hiệu lực.',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DU_AN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const p = parseParams(rawParams);
    const { project, results } = await load(ctx, p);
    const atIso = p.at.toISOString().slice(0, 10);
    const params: Record<string, unknown> = { projectId: project.id, ...(p.hopDongId ? { hopDongId: p.hopDongId } : {}), denNgay: atIso };
    const seePrice = canSeeMainPrice(ctx.me, project.id);
    const dong: ReportOutputRow[] = [];
    for (const r of results) {
      for (const row of r.built.rows) {
        const nguon: ReportOutputRow['nguon'] = {};
        for (const cot of Object.keys(row.nguon)) {
          if (!seePrice && MONEY_COLUMNS.has(cot)) continue;
          if (row.nguon[cot]!.length) nguon[cot] = { dongKey: row.key, cot, duongDanApi: buildSourceApiPath(CONTRACT_CHANGE_REPORT_CODE, params, row.key, cot) };
        }
        const o = seePrice ? row.o : Object.fromEntries(Object.entries(row.o).filter(([k]) => !MONEY_COLUMNS.has(k)));
        dong.push({ key: row.key, nhom: row.nhom, o, nguon });
      }
    }
    const ghiChu = [
      'Giá trị hiện hành chỉ thay đổi khi phụ lục có hiệu lực; thay đổi đang chờ chấp thuận hoặc đã chấp thuận nhưng chưa vào phụ lục ghi ở dòng riêng.',
      'Không gồm thay đổi nháp, thay đổi đã hủy, phụ lục đã hủy và thay đổi loại gia hạn (không có giá trị tiền).',
      ...results.filter((r) => !r.built.effective).map((r) => `Hợp đồng ${r.contract.number} chưa có phiên bản hiệu lực tại ngày ${formatVnDate(atIso)}.`),
      ...(results.length ? [] : ['Dự án chưa có hợp đồng nhận thầu.']),
      ...(seePrice ? [] : ['Các cột giá trị, thành tiền đã được ẩn vì tài khoản không có quyền xem đơn giá hợp đồng nhận thầu của dự án.']),
    ];
    const contractLabel = p.hopDongId ? results[0]?.contract.number : null;
    return {
      maBaoCao: CONTRACT_CHANGE_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: params,
      nhanThamSo: [`Dự án ${project.code} – ${project.name}`, contractLabel ? `Hợp đồng ${contractLabel}` : 'Mọi hợp đồng nhận thầu', `Hiện hành tại ngày ${formatVnDate(atIso)}`].join('; '),
      projectId: project.id,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: seePrice ? [...ALL_COLUMNS] : ALL_COLUMNS.filter((c) => !MONEY_COLUMNS.has(c.ma)),
      daCheCot: !seePrice,
      quyenCotDaMo: [],
      dong,
      tong: {},
      ghiChu,
    };
  },

  async nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult> {
    const p = parseParams(rawParams);
    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    const { project, results } = await load(ctx, p);
    if (MONEY_COLUMNS.has(cot) && !canSeeMainPrice(ctx.me, project.id)) {
      throw new ForbiddenException('Bạn không có quyền xem chứng từ nguồn của cột giá trị (cần quyền xem đơn giá hợp đồng nhận thầu của dự án).');
    }
    let found: { row: ChangeReportRow; r: (typeof results)[number] } | null = null;
    for (const r of results) {
      const row = r.built.rows.find((x) => x.key === dongKey);
      if (row) found = { row, r };
    }
    if (!found) throw new BadRequestException('Không tìm thấy dòng báo cáo (dongKey) với tham số này.');
    const sources = found.row.nguon[cot] ?? [];
    // Bản ghi gốc của dự án mở được với cùng quyền xem dự án (DU_AN_XEM) đã dùng để chạy báo cáo.
    const canOpen = can(ctx.me, 'DU_AN_XEM', project.id);
    const versionById = new Map(found.r.versions.map((v) => [v.id, v]));
    const changeById = new Map(found.r.changes.map((c) => [c.id, c]));
    const isQuantity = colDef.kieu === 'khoiLuong';
    const banGhi: ReportSourceRecord[] = sources.map((s) => {
      if (s.loai === 'PHIEN_BAN_HOP_DONG') {
        const v = versionById.get(s.id)!;
        const isOriginal = v.id === found!.r.built.original?.id;
        return {
          id: canOpen ? v.id : null,
          loai: 'PHIEN_BAN_HOP_DONG',
          loaiChiTiet: v.kind,
          soHieu: v.number ?? (isOriginal ? `${found!.r.contract.number} (gốc)` : `Phiên bản ${v.seq}`),
          ngay: v.effectiveDate ? v.effectiveDate.toISOString().slice(0, 10) : '',
          dienGiai: `${isOriginal ? 'Hợp đồng gốc' : 'Phụ lục'} — ${VERSION_STATUS_LABELS[v.status] ?? v.status}`,
          soLuong: null,
          giaTri: isQuantity ? null : v.value,
          duocMo: canOpen,
          duongDan: canOpen ? `hop-dong/${found!.r.contract.id}/phien-ban` : null,
          ghiChu: canOpen ? null : 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.',
        };
      }
      const c = changeById.get(s.id)!;
      return {
        id: canOpen ? c.id : null,
        loai: 'THAY_DOI_HOP_DONG',
        loaiChiTiet: c.kind,
        soHieu: c.number,
        ngay: c.eventDate.toISOString().slice(0, 10),
        dienGiai: `${c.title} — ${CHANGE_STATUS_LABELS[c.status] ?? c.status}`,
        soLuong: null,
        giaTri: cot === 'giaTriChapThuan' ? c.approvedAmount : c.proposedAmount,
        duocMo: canOpen,
        duongDan: canOpen ? `thay-doi/${c.id}` : null,
        ghiChu: canOpen ? null : 'Bạn không có quyền mở bản ghi này, chỉ hiện số hiệu để đối chiếu.',
      };
    });
    const cell = found.row.o[cot];
    return {
      maBaoCao: CONTRACT_CHANGE_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: banGhi.length,
      tongSoLuong: isQuantity && typeof cell === 'string' ? cell : null,
      tongGiaTri: !isQuantity && typeof cell === 'bigint' ? cell : null,
      banGhi,
    };
  },
};
