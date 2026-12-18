// M25-3 (docs/58 mục B.4 số 3, B.5, B.6; kiểm thử B.9 số 1–5, 7):
// Báo cáo dựng sẵn "So sánh khối lượng giao – nhận" (`SO_SANH_GIAO_NHAN`).
// - Theo dự án (có thể lọc theo hợp đồng nhận thầu, hợp đồng giao thầu, đến ngày).
// - Ghép dòng BOQ nhận thầu với dòng BOQ giao thầu qua bảng `SubcontractLineMapping` kèm hệ số quy đổi khối lượng.
// - Mỗi cặp gồm: khối lượng hợp đồng, đơn giá hai bên (đơn giá và thành tiền giao thầu, chênh lệch đơn giá và
//   chênh lệch thành tiền CHỈ hiện với quyền `XEM_DON_GIA_GIAO_THAU`), khối lượng thực hiện (nhật ký đã xác nhận M2),
//   nghiệm thu đạt (M3), thanh toán chốt (M4), chênh lệch đơn giá và chênh lệch khối lượng thanh toán (nhận − giao).
// - Dòng chưa ghép hiện riêng ở hai nhóm: "Chỉ có ở nhận thầu", "Chỉ có ở giao thầu".
// - Liên kết nguồn từng ô (nhật ký, biên bản nghiệm thu, kỳ thanh toán chốt); xuất Excel ghi nhật ký truy cập (`DON_GIA`).

import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Permission } from '../../access/permissions.js';
import { canSeeContractPriceTotals, outputContextFor } from '../../access/redaction.js';
import { can, canAnywhere, type UserContext } from '../../access/user-context.js';
import { countsAsAccepted } from '../../acceptance/acceptance-calc.js';
import { recordQuantities } from '../../acceptance/acceptance-queries.js';
import { requirePermission } from '../../common/guards.js';
import { parseInput, zDate, zUuid } from '../../common/validation.js';
import { today } from '../../contracts/versioning.js';
import { confirmedWorkLines } from '../../diary/diary-queries.js';
import { formatQuantity, QUANTITY_SCALE, type Money } from '../../money/money.js';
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
  convertSubcontractQuantity,
  decimalToScaled,
  formatConversionFactor,
} from '../subcontract-mapping-calc.js';
import { resolveBoqVersionForMapping } from '../subcontract-mappings.controller.js';
import {
  buildSubcontractComparison,
  lineCompositeKey,
  parseComparisonRowKey,
  type ComparisonBoqLineInput,
  type ComparisonMappingInput,
  type LineExecutionMetrics,
} from './subcontract-comparison-calc.js';

export const SUBCONTRACT_COMPARISON_REPORT_CODE = 'SO_SANH_GIAO_NHAN';

const FAR_FUTURE = new Date('9999-12-31T00:00:00.000Z');

const PARAMS: readonly ReportParamDef[] = [
  {
    ma: 'projectId',
    ten: 'Dự án',
    loai: 'duAn',
    batBuoc: true,
    moTa: 'Chọn dự án cần so sánh khối lượng giữa hợp đồng nhận thầu và hợp đồng giao thầu.',
  },
  {
    ma: 'hopDongNhanThauId',
    ten: 'Hợp đồng nhận thầu',
    loai: 'hopDong',
    batBuoc: false,
    moTa: 'Để trống để tổng hợp tất cả hợp đồng nhận thầu của dự án.',
  },
  {
    ma: 'hopDongGiaoThauId',
    ten: 'Hợp đồng giao thầu',
    loai: 'hopDong',
    batBuoc: false,
    moTa: 'Để trống để tổng hợp tất cả hợp đồng giao thầu của dự án.',
  },
  {
    ma: 'denNgay',
    ten: 'Đến ngày',
    loai: 'ngay',
    batBuoc: false,
    moTa: 'Lọc nhật ký, nghiệm thu, kỳ thanh toán chốt đến ngày này (YYYY-MM-DD); để trống để lấy toàn bộ.',
  },
];

const ALL_COLUMNS: readonly ReportColumnDef[] = [
  { ma: 'nhomGhep', ten: 'Nhóm đối chiếu', kieu: 'chu', doRong: 20 },
  { ma: 'maHieuNhanThau', ten: 'Mã hiệu (nhận)', kieu: 'chu', doRong: 14 },
  { ma: 'noiDungNhanThau', ten: 'Nội dung nhận thầu', kieu: 'chu', doRong: 34 },
  { ma: 'donViNhanThau', ten: 'ĐVT (nhận)', kieu: 'chu', doRong: 11 },
  { ma: 'maHieuGiaoThau', ten: 'Mã hiệu (giao)', kieu: 'chu', doRong: 14 },
  { ma: 'noiDungGiaoThau', ten: 'Nội dung giao thầu', kieu: 'chu', doRong: 34 },
  { ma: 'donViGiaoThau', ten: 'ĐVT (giao)', kieu: 'chu', doRong: 11 },
  { ma: 'heSoQuyDoi', ten: 'Hệ số quy đổi', kieu: 'chu', doRong: 13 },
  { ma: 'klHopDongNhanThau', ten: 'KL HĐ nhận', kieu: 'khoiLuong', doRong: 15 },
  { ma: 'klHopDongGiaoThau', ten: 'KL HĐ giao (QĐ)', kieu: 'khoiLuong', doRong: 16 },
  { ma: 'donGiaNhanThau', ten: 'Đơn giá nhận (đ)', kieu: 'tien', doRong: 18 },
  {
    ma: 'donGiaGiaoThau',
    ten: 'Đơn giá giao QĐ (đ)',
    kieu: 'tien',
    quyenXem: 'XEM_DON_GIA_GIAO_THAU',
    doRong: 19,
  },
  {
    ma: 'chenhLechDonGia',
    ten: 'Chênh đơn giá (đ)',
    kieu: 'tien',
    quyenXem: 'XEM_DON_GIA_GIAO_THAU',
    doRong: 18,
  },
  { ma: 'klThucHienNhanThau', ten: 'Thực hiện nhận (NK)', kieu: 'khoiLuong', coNguon: true, doRong: 17 },
  { ma: 'klThucHienGiaoThau', ten: 'Thực hiện giao (NK)', kieu: 'khoiLuong', coNguon: true, doRong: 17 },
  { ma: 'klNghiemThuNhanThau', ten: 'Nghiệm thu nhận', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'klNghiemThuGiaoThau', ten: 'Nghiệm thu giao', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'klThanhToanNhanThau', ten: 'TT chốt nhận (KL)', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'klThanhToanGiaoThau', ten: 'TT chốt giao (KL)', kieu: 'khoiLuong', coNguon: true, doRong: 16 },
  { ma: 'chenhLechKlThanhToan', ten: 'Chênh KL TT (nhận − giao)', kieu: 'khoiLuong', doRong: 20 },
  {
    ma: 'thanhTienThanhToanNhanThau',
    ten: 'Tiền TT chốt nhận (đ)',
    kieu: 'tien',
    coTong: true,
    coNguon: true,
    doRong: 20,
  },
  {
    ma: 'thanhTienThanhToanGiaoThau',
    ten: 'Tiền TT chốt giao (đ)',
    kieu: 'tien',
    quyenXem: 'XEM_DON_GIA_GIAO_THAU',
    coTong: true,
    coNguon: true,
    doRong: 20,
  },
  {
    ma: 'chenhLechThanhTienThanhToan',
    ten: 'Chênh tiền TT (đ)',
    kieu: 'tien',
    quyenXem: 'XEM_DON_GIA_GIAO_THAU',
    coTong: true,
    doRong: 20,
  },
];

/** GD-25a: cột tiền theo đơn giá nhận thầu (che theo canSeeContractPriceTotals của hợp đồng nhận thầu). */
const MAIN_PRICE_COLS: ReadonlySet<string> = new Set(['donGiaNhanThau', 'thanhTienThanhToanNhanThau']);

const MAIN_SOURCE_COLS = new Set([
  'klThucHienNhanThau',
  'klNghiemThuNhanThau',
  'klThanhToanNhanThau',
  'thanhTienThanhToanNhanThau',
]);

const SUB_SOURCE_COLS = new Set([
  'klThucHienGiaoThau',
  'klNghiemThuGiaoThau',
  'klThanhToanGiaoThau',
  'thanhTienThanhToanGiaoThau',
]);

interface ParsedParams {
  projectId: string;
  hopDongNhanThauId: string | null;
  hopDongGiaoThauId: string | null;
  denNgay: string | null;
  denNgayDate: Date | null;
}

function strParam(raw: Record<string, unknown>, key: string): string | null {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function parseParams(raw: Record<string, unknown>): ParsedParams {
  const projectId = strParam(raw, 'projectId');
  if (!projectId || !zUuid.safeParse(projectId).success) {
    throw new BadRequestException('Cần chọn mã dự án hợp lệ (projectId) cho báo cáo so sánh giao – nhận.');
  }
  const hopDongNhanThauId = strParam(raw, 'hopDongNhanThauId');
  const hopDongGiaoThauId = strParam(raw, 'hopDongGiaoThauId');
  if (hopDongNhanThauId && !zUuid.safeParse(hopDongNhanThauId).success) {
    throw new BadRequestException('Mã hợp đồng nhận thầu không hợp lệ.');
  }
  if (hopDongGiaoThauId && !zUuid.safeParse(hopDongGiaoThauId).success) {
    throw new BadRequestException('Mã hợp đồng giao thầu không hợp lệ.');
  }
  const rawDate = strParam(raw, 'denNgay');
  const denNgayDate = rawDate ? parseInput(zDate, rawDate) : null;
  const denNgay = denNgayDate ? denNgayDate.toISOString().slice(0, 10) : null;

  return { projectId, hopDongNhanThauId, hopDongGiaoThauId, denNgay, denNgayDate };
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

interface ContractMeta {
  id: string;
  number: string;
  direction: 'NHAN_THAU' | 'GIAO_THAU';
}

async function resolveScope(ctx: ReportRunContext, params: ParsedParams) {
  const project = await ctx.scoped.project.findUnique({
    where: { id: params.projectId },
    select: { id: true, code: true, name: true },
  });
  if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  requirePermission(ctx.me, 'DU_AN_XEM', project.id);

  const contracts = await ctx.scoped.contract.findMany({
    where: { projectId: project.id },
    select: { id: true, number: true, direction: true },
    orderBy: [{ number: 'asc' }, { createdAt: 'asc' }],
  });

  let mainContracts = contracts.filter((c): c is ContractMeta => c.direction === 'NHAN_THAU');
  let subContracts = contracts.filter((c): c is ContractMeta => c.direction === 'GIAO_THAU');

  if (params.hopDongNhanThauId) {
    const found = mainContracts.find((c) => c.id === params.hopDongNhanThauId);
    if (!found) {
      throw new BadRequestException('Hợp đồng nhận thầu được chọn không thuộc dự án hoặc không phải hợp đồng nhận thầu.');
    }
    mainContracts = [found];
  }
  if (params.hopDongGiaoThauId) {
    const found = subContracts.find((c) => c.id === params.hopDongGiaoThauId);
    if (!found) {
      throw new BadRequestException('Hợp đồng giao thầu được chọn không thuộc dự án hoặc không phải hợp đồng giao thầu.');
    }
    subContracts = [found];
  }

  return { project, mainContracts, subContracts };
}

async function loadContractData(
  ctx: ReportRunContext,
  contracts: readonly ContractMeta[],
  denNgayDate: Date | null,
): Promise<{
  boqLines: ComparisonBoqLineInput[];
  metrics: Map<string, LineExecutionMetrics>;
}> {
  if (!contracts.length) return { boqLines: [], metrics: new Map() };

  const boqAt = denNgayDate ?? today();
  const diaryAt = denNgayDate ?? FAR_FUTURE;
  const contractIds = contracts.map((c) => c.id);
  const contractMap = new Map(contracts.map((c) => [c.id, c]));

  const metrics = new Map<string, LineExecutionMetrics>();
  const ensureMetric = (contractId: string, lineKey: string): LineExecutionMetrics => {
    const k = lineCompositeKey(contractId, lineKey);
    let m = metrics.get(k);
    if (!m) {
      m = { diaryQty: 0n, acceptanceQty: 0n, paidQty: 0n, paidAmount: 0n };
      metrics.set(k, m);
    }
    return m;
  };

  // 1. Nạp BOQ phiên bản hiệu lực (hoặc mới nhất chưa hủy) + nhật ký đã xác nhận + nghiệm thu đạt cho từng hợp đồng.
  const boqLines: ComparisonBoqLineInput[] = [];
  const presentKeys = new Set<string>();

  await Promise.all(
    contracts.map(async (contract) => {
      const [version, diaryLines, acceptedLines] = await Promise.all([
        resolveBoqVersionForMapping(ctx.scoped, contract.id, boqAt),
        confirmedWorkLines(ctx.scoped, contract.id, diaryAt),
        recordQuantities(ctx.scoped, contract.id, denNgayDate, countsAsAccepted),
      ]);

      if (version) {
        const lines = await ctx.scoped.boqLine.findMany({
          where: { versionId: version.id },
          orderBy: [{ part: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
          select: {
            lineKey: true,
            code: true,
            description: true,
            unit: true,
            quantity: true,
            unitPrice: true,
            amount: true,
            sortOrder: true,
          },
        });
        for (const l of lines) {
          const composite = lineCompositeKey(contract.id, l.lineKey);
          presentKeys.add(composite);
          boqLines.push({
            contractId: contract.id,
            contractNumber: contract.number,
            lineKey: l.lineKey,
            code: l.code,
            description: l.description,
            unit: l.unit,
            quantity: decimalToScaled(l.quantity),
            unitPrice: l.unitPrice,
            amount: l.amount,
            sortOrder: l.sortOrder,
          });
        }
      }

      for (const d of diaryLines) {
        ensureMetric(contract.id, d.lineKey).diaryQty += d.quantity;
      }
      for (const a of acceptedLines) {
        ensureMetric(contract.id, a.lineKey).acceptanceQty += a.quantity;
      }
    }),
  );

  // 2. Nạp dòng kỳ thanh toán đã chốt (DA_CHOT — M4).
  const paidRows = await ctx.scoped.paymentLine.findMany({
    where: {
      contractId: { in: contractIds },
      period: {
        status: 'DA_CHOT',
        ...(denNgayDate ? { toDate: { lte: denNgayDate } } : {}),
      },
    },
    select: {
      contractId: true,
      boqLineKey: true,
      quantity: true,
      amount: true,
    },
  });
  for (const row of paidRows) {
    const m = ensureMetric(row.contractId, row.boqLineKey);
    m.paidQty += decimalToScaled(row.quantity);
    m.paidAmount += row.amount;
  }

  // 3. Nếu có dòng đã phát sinh (nhật ký / nghiệm thu / thanh toán chốt) nhưng đã bị lược khỏi phiên bản BOQ hiện hành,
  //    vẫn giữ dòng đó trong báo cáo bằng thông tin từ phiên bản chưa hủy gần nhất để tổng thanh toán chốt luôn khớp 100% M4.
  const missingPairs: { contractId: string; lineKey: string }[] = [];
  for (const composite of metrics.keys()) {
    if (!presentKeys.has(composite)) {
      const [contractId, lineKey] = composite.split(':');
      missingPairs.push({ contractId, lineKey });
    }
  }
  if (missingPairs.length > 0) {
    const fallbackLines = await ctx.scoped.boqLine.findMany({
      where: {
        OR: missingPairs.map((p) => ({ contractId: p.contractId, lineKey: p.lineKey })),
        version: { status: { not: 'HUY' } },
      },
      orderBy: [{ version: { seq: 'desc' } }, { sortOrder: 'asc' }],
      select: {
        contractId: true,
        lineKey: true,
        code: true,
        description: true,
        unit: true,
        unitPrice: true,
        sortOrder: true,
      },
    });
    for (const fl of fallbackLines) {
      const composite = lineCompositeKey(fl.contractId, fl.lineKey);
      if (presentKeys.has(composite)) continue;
      presentKeys.add(composite);
      boqLines.push({
        contractId: fl.contractId,
        contractNumber: contractMap.get(fl.contractId)?.number ?? '',
        lineKey: fl.lineKey,
        code: fl.code,
        description: fl.description,
        unit: fl.unit,
        quantity: 0n,
        unitPrice: fl.unitPrice,
        amount: 0n,
        sortOrder: fl.sortOrder + 100_000,
      });
    }
  }

  return { boqLines, metrics };
}

/** Tải danh sách chứng từ nguồn cho một tập các cặp (contractId, lineKey, factor). */
async function loadSourcesForSide(
  ctx: ReportRunContext,
  targets: readonly { contractId: string; lineKey: string; factor: bigint }[],
  kind: 'NHAT_KY' | 'NGHIEM_THU' | 'THANH_TOAN',
  denNgayDate: Date | null,
  includeMoney: boolean,
): Promise<{ records: ReportSourceRecord[]; totalQty: bigint; totalValue: Money | null }> {
  const records: ReportSourceRecord[] = [];
  let totalQty = 0n;
  let totalValue = 0n;

  if (!targets.length) {
    return { records, totalQty: 0n, totalValue: includeMoney ? 0n : null };
  }

  const contractIds = [...new Set(targets.map((t) => t.contractId))];
  const contracts = await ctx.scoped.contract.findMany({
    where: { id: { in: contractIds } },
    select: { id: true, number: true, projectId: true },
  });
  const contractMap = new Map(contracts.map((c) => [c.id, c]));

  if (kind === 'NHAT_KY') {
    const diaryAt = denNgayDate ?? FAR_FUTURE;
    for (const t of targets) {
      const superseded = await ctx.scoped.siteDiary.findMany({
        where: { contractId: t.contractId, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } },
        select: { correctsDiaryId: true },
      });
      const skip = superseded.map((d) => d.correctsDiaryId!).filter(Boolean);
      const workLines = await ctx.scoped.siteDiaryWorkLine.findMany({
        where: {
          boqLineKey: t.lineKey,
          quantity: { not: null },
          diary: {
            contractId: t.contractId,
            status: 'DA_XAC_NHAN',
            date: { lte: diaryAt },
            ...(skip.length ? { id: { notIn: skip } } : {}),
          },
        },
        select: {
          quantity: true,
          description: true,
          diary: { select: { id: true, projectId: true, date: true, shift: true } },
        },
        orderBy: [{ diary: { date: 'asc' } }, { sortOrder: 'asc' }],
      });

      // Gom theo từng nhật ký để mỗi chứng từ hiện một dòng rõ ràng.
      const byDiary = new Map<
        string,
        { id: string; projectId: string; date: string; shift: string; rawQty: bigint; desc: string }
      >();
      for (const wl of workLines) {
        const q = decimalToScaled(wl.quantity!);
        const prev = byDiary.get(wl.diary.id);
        if (prev) {
          prev.rawQty += q;
        } else {
          byDiary.set(wl.diary.id, {
            id: wl.diary.id,
            projectId: wl.diary.projectId,
            date: isoDate(wl.diary.date),
            shift: wl.diary.shift,
            rawQty: q,
            desc: wl.description,
          });
        }
      }

      for (const item of byDiary.values()) {
        const converted = convertSubcontractQuantity(item.rawQty, t.factor);
        totalQty += converted;
        const canOpen = can(ctx.me, 'DU_AN_XEM', item.projectId);
        const factorNote =
          t.factor !== QUANTITY_SCALE
            ? `KL gốc ${formatQuantity(item.rawQty)} × hệ số ${formatConversionFactor(t.factor)}`
            : null;
        records.push({
          id: canOpen ? item.id : null,
          loai: 'NHAT_KY',
          loaiChiTiet: item.shift,
          soHieu: `NK-${item.date}-${item.shift}`,
          ngay: item.date,
          dienGiai: `${contractMap.get(t.contractId)?.number ?? ''}: ${item.desc}`.replace(/^:\s*/, ''),
          soLuong: formatQuantity(converted),
          giaTri: null,
          duocMo: canOpen,
          duongDan: canOpen ? `nhat-ky/${item.id}` : null,
          ghiChu: factorNote,
        });
      }
    }
    return { records, totalQty, totalValue: null };
  }

  if (kind === 'NGHIEM_THU') {
    for (const t of targets) {
      const allRecs = await ctx.scoped.acceptanceRecord.findMany({
        where: { contractId: t.contractId },
        select: {
          id: true,
          projectId: true,
          number: true,
          version: true,
          type: true,
          status: true,
          conclusion: true,
          date: true,
          previousVersionId: true,
          lines: { where: { boqLineKey: t.lineKey }, select: { quantity: true } },
        },
        orderBy: [{ date: 'asc' }, { number: 'asc' }],
      });
      const skip = new Set<string>();
      for (const r of allRecs) {
        if (r.status === 'DA_KY' && r.previousVersionId) skip.add(r.previousVersionId);
      }
      for (const r of allRecs) {
        if (skip.has(r.id)) continue;
        if (denNgayDate && r.date > denNgayDate) continue;
        if (!countsAsAccepted(r)) continue;
        if (!r.lines.length) continue;
        const rawQty = r.lines.reduce((acc, l) => acc + decimalToScaled(l.quantity), 0n);
        const converted = convertSubcontractQuantity(rawQty, t.factor);
        totalQty += converted;
        const canOpen = can(ctx.me, 'DU_AN_XEM', r.projectId);
        const factorNote =
          t.factor !== QUANTITY_SCALE
            ? `KL gốc ${formatQuantity(rawQty)} × hệ số ${formatConversionFactor(t.factor)}`
            : null;
        records.push({
          id: canOpen ? r.id : null,
          loai: 'BIEN_BAN_NGHIEM_THU',
          loaiChiTiet: r.type,
          soHieu: r.number,
          ngay: isoDate(r.date),
          dienGiai: `${contractMap.get(t.contractId)?.number ?? ''} — Biên bản nghiệm thu (v${r.version})`.trim(),
          soLuong: formatQuantity(converted),
          giaTri: null,
          duocMo: canOpen,
          duongDan: canOpen ? `nghiem-thu/${r.id}` : null,
          ghiChu: factorNote,
        });
      }
    }
    return { records, totalQty, totalValue: null };
  }

  // kind === 'THANH_TOAN'
  for (const t of targets) {
    const lines = await ctx.scoped.paymentLine.findMany({
      where: {
        contractId: t.contractId,
        boqLineKey: t.lineKey,
        period: {
          status: 'DA_CHOT',
          ...(denNgayDate ? { toDate: { lte: denNgayDate } } : {}),
        },
      },
      select: {
        basis: true,
        quantity: true,
        amount: true,
        period: {
          select: {
            id: true,
            projectId: true,
            periodNo: true,
            fromDate: true,
            toDate: true,
          },
        },
      },
      orderBy: { period: { periodNo: 'asc' } },
    });

    for (const l of lines) {
      const rawQty = decimalToScaled(l.quantity);
      const converted = convertSubcontractQuantity(rawQty, t.factor);
      totalQty += converted;
      totalValue += l.amount;
      const canOpen = can(ctx.me, 'DU_AN_XEM', l.period.projectId);
      const cNum = contractMap.get(t.contractId)?.number ?? '';
      const factorNote =
        t.factor !== QUANTITY_SCALE
          ? `KL gốc ${formatQuantity(rawQty)} × hệ số ${formatConversionFactor(t.factor)}`
          : null;
      records.push({
        id: canOpen ? l.period.id : null,
        loai: 'KY_THANH_TOAN',
        loaiChiTiet: l.basis,
        soHieu: `Kỳ ${l.period.periodNo}${cNum ? ` (${cNum})` : ''}`,
        ngay: isoDate(l.period.toDate),
        dienGiai: `Kỳ thanh toán chốt số ${l.period.periodNo} (${formatVnDate(isoDate(l.period.fromDate))} – ${formatVnDate(isoDate(l.period.toDate))})`,
        soLuong: formatQuantity(converted),
        giaTri: includeMoney ? l.amount : null,
        duocMo: canOpen,
        duongDan: canOpen ? `thanh-toan/${l.period.id}` : null,
        ghiChu: factorNote,
      });
    }
  }

  return { records, totalQty, totalValue: includeMoney ? totalValue : null };
}

export const subcontractComparisonReport: ReportDefinition = {
  ma: SUBCONTRACT_COMPARISON_REPORT_CODE,
  ten: 'So sánh khối lượng giao – nhận',
  nhom: 'KHOI_LUONG_SAN_LUONG',
  moTa: 'Đối chiếu từng dòng BOQ nhận thầu với dòng BOQ giao thầu theo bảng ghép nhận – giao: khối lượng hợp đồng, đơn giá, thực hiện (nhật ký), nghiệm thu, thanh toán chốt và chênh lệch.',
  cachTinh:
    'Ghép dòng BOQ nhận thầu và giao thầu theo bảng ghép nhận – giao đã xác nhận (SubcontractLineMapping) kèm hệ số quy đổi khối lượng (KL giao thầu quy đổi = KL giao thầu × hệ số; đơn giá giao thầu quy đổi = đơn giá giao thầu / hệ số). Khối lượng thực hiện lấy từ nhật ký đã xác nhận (M2), nghiệm thu lấy từ biên bản đạt (M3), thanh toán lấy từ các kỳ đã chốt (M4). Dòng chưa ghép tách riêng hai nhóm "Chỉ có ở nhận thầu" và "Chỉ có ở giao thầu". Đơn giá, thành tiền giao thầu và phần chênh lệch giá trị chỉ hiện với quyền XEM_DON_GIA_GIAO_THAU.',
  thamSo: PARAMS,
  quyenCan: ['DU_AN_XEM'],
  cot: ALL_COLUMNS,
  nhomNhayCam: 'DON_GIA',

  coTheChay(me: UserContext): boolean {
    return canAnywhere(me, 'DU_AN_XEM');
  },

  async chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput> {
    const params = parseParams(rawParams);
    const { project, mainContracts, subContracts } = await resolveScope(ctx, params);

    const canSeeSubPrice = can(ctx.me, 'XEM_DON_GIA_GIAO_THAU', project.id);
    // GD-25a (góp ý GY-0006): đơn giá, thành tiền nhận thầu che theo quyền xem đơn giá hợp đồng nhận thầu (như API BOQ).
    const canSeeMainPrice = canSeeContractPriceTotals(outputContextFor(ctx.me), { direction: 'NHAN_THAU', projectId: project.id });
    const visibleColumns = ALL_COLUMNS.filter((c) => (!c.quyenXem || canSeeSubPrice) && (canSeeMainPrice || !MAIN_PRICE_COLS.has(c.ma)));
    const daCheCot = !canSeeSubPrice || !canSeeMainPrice;
    const quyenCotDaMo: Permission[] = canSeeSubPrice ? ['XEM_DON_GIA_GIAO_THAU'] : [];

    const [mainData, subData, mappingRows] = await Promise.all([
      loadContractData(ctx, mainContracts, params.denNgayDate),
      loadContractData(ctx, subContracts, params.denNgayDate),
      mainContracts.length && subContracts.length
        ? ctx.scoped.subcontractLineMapping.findMany({
            where: {
              projectId: project.id,
              mainContractId: { in: mainContracts.map((c) => c.id) },
              subcontractId: { in: subContracts.map((c) => c.id) },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : Promise.resolve([]),
    ]);

    const mappings: ComparisonMappingInput[] = mappingRows.map((m) => ({
      id: m.id,
      subcontractId: m.subcontractId,
      subcontractLineKey: m.subcontractLineKey,
      mainContractId: m.mainContractId,
      mainLineKey: m.mainLineKey,
      conversionFactor: decimalToScaled(m.conversionFactor),
    }));

    const comparison = buildSubcontractComparison({
      mainLines: mainData.boqLines,
      subLines: subData.boqLines,
      mappings,
      mainMetrics: mainData.metrics,
      subMetrics: subData.metrics,
    });

    const normalizedParams: Record<string, unknown> = {
      projectId: project.id,
      ...(params.hopDongNhanThauId ? { hopDongNhanThauId: params.hopDongNhanThauId } : {}),
      ...(params.hopDongGiaoThauId ? { hopDongGiaoThauId: params.hopDongGiaoThauId } : {}),
      ...(params.denNgay ? { denNgay: params.denNgay } : {}),
    };

    const dong: ReportOutputRow[] = comparison.rows.map((r) => {
      const o: Record<string, string | number | bigint | null> = {
        nhomGhep: r.groupLabel,
        maHieuNhanThau: r.maHieuNhanThau,
        noiDungNhanThau: r.noiDungNhanThau,
        donViNhanThau: r.donViNhanThau,
        maHieuGiaoThau: r.maHieuGiaoThau,
        noiDungGiaoThau: r.noiDungGiaoThau,
        donViGiaoThau: r.donViGiaoThau,
        heSoQuyDoi: r.heSoQuyDoi,
        klHopDongNhanThau: r.klHopDongNhanThau !== null ? formatQuantity(r.klHopDongNhanThau) : null,
        klHopDongGiaoThau: r.klHopDongGiaoThau !== null ? formatQuantity(r.klHopDongGiaoThau) : null,
        donGiaNhanThau: r.donGiaNhanThau,
        klThucHienNhanThau: formatQuantity(r.klThucHienNhanThau),
        klThucHienGiaoThau: formatQuantity(r.klThucHienGiaoThau),
        klNghiemThuNhanThau: formatQuantity(r.klNghiemThuNhanThau),
        klNghiemThuGiaoThau: formatQuantity(r.klNghiemThuGiaoThau),
        klThanhToanNhanThau: formatQuantity(r.klThanhToanNhanThau),
        klThanhToanGiaoThau: formatQuantity(r.klThanhToanGiaoThau),
        chenhLechKlThanhToan: formatQuantity(r.chenhLechKlThanhToan),
        thanhTienThanhToanNhanThau: r.thanhTienThanhToanNhanThau,
      };
      if (!canSeeMainPrice) for (const k of MAIN_PRICE_COLS) delete o[k];

      if (canSeeSubPrice) {
        o.donGiaGiaoThau = r.donGiaGiaoThau;
        o.chenhLechDonGia = r.chenhLechDonGia;
        o.thanhTienThanhToanGiaoThau = r.thanhTienThanhToanGiaoThau;
        o.chenhLechThanhTienThanhToan = r.chenhLechThanhTienThanhToan;
      }

      const nguon: ReportOutputRow['nguon'] = {};
      const hasMain = r.group === 'DA_GHEP' || r.group === 'CHI_NHAN_THAU';
      const hasSub = r.group === 'DA_GHEP' || r.group === 'CHI_GIAO_THAU';

      for (const col of visibleColumns) {
        if (!col.coNguon) continue;
        if (MAIN_SOURCE_COLS.has(col.ma) && !hasMain) continue;
        if (SUB_SOURCE_COLS.has(col.ma) && !hasSub) continue;
        nguon[col.ma] = {
          dongKey: r.key,
          cot: col.ma,
          duongDanApi: buildSourceApiPath(SUBCONTRACT_COMPARISON_REPORT_CODE, normalizedParams, r.key, col.ma),
        };
      }

      return {
        key: r.key,
        nhom: r.groupLabel,
        o,
        nguon,
      };
    });

    const tong: Record<string, string | number | bigint | null> = canSeeMainPrice ? { thanhTienThanhToanNhanThau: comparison.totals.thanhTienThanhToanNhanThau } : {};
    if (canSeeSubPrice) {
      tong.thanhTienThanhToanGiaoThau = comparison.totals.thanhTienThanhToanGiaoThau;
      tong.chenhLechThanhTienThanhToan = comparison.totals.chenhLechThanhTienThanhToan;
    }

    const labelParts: string[] = [`Dự án ${project.code} – ${project.name}`];
    if (params.hopDongNhanThauId && mainContracts[0]) {
      labelParts.push(`HĐ nhận thầu ${mainContracts[0].number}`);
    }
    if (params.hopDongGiaoThauId && subContracts[0]) {
      labelParts.push(`HĐ giao thầu ${subContracts[0].number}`);
    }
    if (params.denNgay) {
      labelParts.push(`Đến ngày ${formatVnDate(params.denNgay)}`);
    }

    const ghiChu: string[] = [
      `Tổng hợp: ${comparison.counts.daGhep} cặp đã ghép, ${comparison.counts.chiNhanThau} dòng chỉ có ở nhận thầu, ${comparison.counts.chiGiaoThau} dòng chỉ có ở giao thầu.`,
    ];
    if (!canSeeMainPrice) {
      ghiChu.push('Các cột đơn giá nhận thầu, thành tiền thanh toán nhận thầu đã được ẩn vì tài khoản không có quyền xem đơn giá hợp đồng nhận thầu của dự án.');
    }
    if (!canSeeSubPrice) {
      ghiChu.push(
        'Các cột đơn giá giao thầu, thành tiền thanh toán giao thầu và phần chênh lệch giá trị đã được ẩn vì tài khoản không có quyền xem đơn giá giao thầu (XEM_DON_GIA_GIAO_THAU).',
      );
    }

    return {
      maBaoCao: SUBCONTRACT_COMPARISON_REPORT_CODE,
      tenBaoCao: this.ten,
      nhom: this.nhom,
      tenNhom: REPORT_GROUP_LABELS[this.nhom],
      cachTinh: this.cachTinh,
      thamSo: normalizedParams,
      nhanThamSo: labelParts.join('; '),
      projectId: project.id,
      chayLuc: new Date(),
      nguoiChay: { id: ctx.me.userId, tenDangNhap: ctx.me.username, hoTen: ctx.me.fullName },
      cot: visibleColumns,
      daCheCot,
      quyenCotDaMo,
      dong,
      tong,
      ghiChu,
    };
  },

  async nguonO(
    ctx: ReportRunContext,
    rawParams: Record<string, unknown>,
    dongKey: string,
    cot: string,
  ): Promise<ReportSourceResult> {
    const params = parseParams(rawParams);
    const { project, mainContracts, subContracts } = await resolveScope(ctx, params);

    const colDef = ALL_COLUMNS.find((c) => c.ma === cot && c.coNguon);
    if (!colDef) {
      throw new BadRequestException(`Cột "${cot}" không tồn tại hoặc không có liên kết nguồn.`);
    }

    if (MAIN_PRICE_COLS.has(cot) && !canSeeContractPriceTotals(outputContextFor(ctx.me), { direction: 'NHAN_THAU', projectId: project.id })) {
      throw new ForbiddenException('Bạn không có quyền xem chứng từ nguồn của cột thành tiền nhận thầu (cần quyền xem đơn giá hợp đồng nhận thầu của dự án).');
    }
    const canSeeSubPrice = can(ctx.me, 'XEM_DON_GIA_GIAO_THAU', project.id);
    if (colDef.quyenXem === 'XEM_DON_GIA_GIAO_THAU' && !canSeeSubPrice) {
      throw new ForbiddenException(
        'Bạn không có quyền xem chứng từ nguồn của cột đơn giá / thành tiền giao thầu (cần quyền XEM_DON_GIA_GIAO_THAU).',
      );
    }

    const parsedKey = parseComparisonRowKey(dongKey);
    if (!parsedKey || !zUuid.safeParse(parsedKey.contractId).success || !zUuid.safeParse(parsedKey.lineKey).success) {
      throw new BadRequestException('Khóa dòng (dongKey) không hợp lệ.');
    }

    const isMainCol = MAIN_SOURCE_COLS.has(cot);
    const isSubCol = SUB_SOURCE_COLS.has(cot);

    if (isMainCol && parsedKey.group === 'CHI_GIAO_THAU') {
      throw new BadRequestException('Dòng chỉ có ở giao thầu không có chứng từ nguồn phía nhận thầu.');
    }
    if (isSubCol && parsedKey.group === 'CHI_NHAN_THAU') {
      throw new BadRequestException('Dòng chỉ có ở nhận thầu không có chứng từ nguồn phía giao thầu.');
    }

    let targets: { contractId: string; lineKey: string; factor: bigint }[] = [];

    if (isMainCol) {
      if (!mainContracts.some((c) => c.id === parsedKey.contractId)) {
        throw new BadRequestException('Hợp đồng nhận thầu của dòng không thuộc phạm vi báo cáo.');
      }
      targets = [{ contractId: parsedKey.contractId, lineKey: parsedKey.lineKey, factor: QUANTITY_SCALE }];
    } else if (parsedKey.group === 'CHI_GIAO_THAU') {
      if (!subContracts.some((c) => c.id === parsedKey.contractId)) {
        throw new BadRequestException('Hợp đồng giao thầu của dòng không thuộc phạm vi báo cáo.');
      }
      targets = [{ contractId: parsedKey.contractId, lineKey: parsedKey.lineKey, factor: QUANTITY_SCALE }];
    } else {
      // DA_GHEP + cột phía giao thầu: lấy mọi dòng giao thầu đang ghép vào (mainContractId, mainLineKey) trong phạm vi lọc.
      const subIds = subContracts.map((c) => c.id);
      const mappings = subIds.length
        ? await ctx.scoped.subcontractLineMapping.findMany({
            where: {
              projectId: project.id,
              mainContractId: parsedKey.contractId,
              mainLineKey: parsedKey.lineKey,
              subcontractId: { in: subIds },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          })
        : [];
      targets = mappings.map((m) => ({
        contractId: m.subcontractId,
        lineKey: m.subcontractLineKey,
        factor: decimalToScaled(m.conversionFactor),
      }));
    }

    const sourceKind: 'NHAT_KY' | 'NGHIEM_THU' | 'THANH_TOAN' =
      cot === 'klThucHienNhanThau' || cot === 'klThucHienGiaoThau'
        ? 'NHAT_KY'
        : cot === 'klNghiemThuNhanThau' || cot === 'klNghiemThuGiaoThau'
          ? 'NGHIEM_THU'
          : 'THANH_TOAN';

    const includeMoney =
      sourceKind === 'THANH_TOAN' && (isMainCol || canSeeSubPrice);

    const { records, totalQty, totalValue } = await loadSourcesForSide(
      ctx,
      targets,
      sourceKind,
      params.denNgayDate,
      includeMoney,
    );

    return {
      maBaoCao: SUBCONTRACT_COMPARISON_REPORT_CODE,
      dongKey,
      cot,
      tenCot: colDef.ten,
      tongSoBanGhi: records.length,
      tongSoLuong: formatQuantity(totalQty),
      tongGiaTri: includeMoney ? totalValue : null,
      banGhi: records,
    };
  },
};
