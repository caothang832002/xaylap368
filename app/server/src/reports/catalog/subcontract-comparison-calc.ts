// M25-3 (docs/58 mục B.4 số 3, B.5; kiểm thử B.9 số 1, 3, 5):
// Hàm thuần tổng hợp báo cáo "So sánh khối lượng giao – nhận" (`SO_SANH_GIAO_NHAN`).
// - Nhóm 1 ("Đã ghép"): mỗi dòng BOQ nhận thầu đã ghép với 1 hoặc nhiều dòng BOQ giao thầu qua SubcontractLineMapping;
//   khối lượng giao thầu được quy đổi về đơn vị nhận thầu theo hệ số quy đổi (mặc định 1).
// - Nhóm 2 ("Chỉ có ở nhận thầu"): các dòng BOQ nhận thầu chưa ghép.
// - Nhóm 3 ("Chỉ có ở giao thầu"): các dòng BOQ giao thầu chưa ghép.
// - Mỗi dòng nhận thầu và mỗi dòng giao thầu chỉ xuất hiện ĐÚNG MỘT LẦN trong báo cáo nên tổng thành tiền thanh toán
//   chốt hai bên luôn bằng chính xác tổng các kỳ thanh toán chốt ở phân hệ M4 (B.9 số 1).

import { QUANTITY_SCALE, roundMoney, type Money } from '../../money/money.js';
import {
  convertSubcontractQuantity,
  effectiveSubcontractUnitPrice,
  formatConversionFactor,
} from '../subcontract-mapping-calc.js';

export type ComparisonGroupCode = 'DA_GHEP' | 'CHI_NHAN_THAU' | 'CHI_GIAO_THAU';

export const COMPARISON_GROUP_LABELS: Readonly<Record<ComparisonGroupCode, string>> = {
  DA_GHEP: 'Đã ghép',
  CHI_NHAN_THAU: 'Chỉ có ở nhận thầu',
  CHI_GIAO_THAU: 'Chỉ có ở giao thầu',
};

export interface ComparisonBoqLineInput {
  contractId: string;
  contractNumber: string;
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  /** Khối lượng hợp đồng (bigint × 10.000). */
  quantity: bigint;
  /** Đơn giá hợp đồng (đồng). */
  unitPrice: Money;
  /** Thành tiền hợp đồng (đồng). */
  amount: Money;
  sortOrder: number;
}

export interface ComparisonMappingInput {
  id: string;
  subcontractId: string;
  subcontractLineKey: string;
  mainContractId: string;
  mainLineKey: string;
  /** Hệ số quy đổi khối lượng (bigint × 10.000, > 0). */
  conversionFactor: bigint;
}

export interface LineExecutionMetrics {
  /** Khối lượng thực hiện theo nhật ký đã xác nhận (bigint × 10.000). */
  diaryQty: bigint;
  /** Khối lượng đã nghiệm thu đạt (bigint × 10.000). */
  acceptanceQty: bigint;
  /** Khối lượng thanh toán ở các kỳ đã chốt (bigint × 10.000). */
  paidQty: bigint;
  /** Thành tiền thanh toán ở các kỳ đã chốt (đồng). */
  paidAmount: Money;
}

export const ZERO_METRICS: LineExecutionMetrics = {
  diaryQty: 0n,
  acceptanceQty: 0n,
  paidQty: 0n,
  paidAmount: 0n,
};

export interface SubcontractComparisonRow {
  key: string;
  group: ComparisonGroupCode;
  groupLabel: string;
  mainContractId: string | null;
  mainLineKey: string | null;
  subLinks: { subcontractId: string; subcontractLineKey: string; factor: bigint }[];

  maHieuNhanThau: string | null;
  noiDungNhanThau: string | null;
  donViNhanThau: string | null;
  maHieuGiaoThau: string | null;
  noiDungGiaoThau: string | null;
  donViGiaoThau: string | null;
  heSoQuyDoi: string | null;

  klHopDongNhanThau: bigint | null;
  klHopDongGiaoThau: bigint | null;
  donGiaNhanThau: Money | null;
  donGiaGiaoThau: Money | null;
  chenhLechDonGia: Money | null;

  klThucHienNhanThau: bigint;
  klThucHienGiaoThau: bigint;
  klNghiemThuNhanThau: bigint;
  klNghiemThuGiaoThau: bigint;
  klThanhToanNhanThau: bigint;
  klThanhToanGiaoThau: bigint;
  chenhLechKlThanhToan: bigint;

  thanhTienThanhToanNhanThau: Money;
  thanhTienThanhToanGiaoThau: Money;
  chenhLechThanhTienThanhToan: Money;
}

export interface SubcontractComparisonResult {
  rows: SubcontractComparisonRow[];
  totals: {
    thanhTienThanhToanNhanThau: Money;
    thanhTienThanhToanGiaoThau: Money;
    chenhLechThanhTienThanhToan: Money;
  };
  counts: {
    daGhep: number;
    chiNhanThau: number;
    chiGiaoThau: number;
  };
}

export function lineCompositeKey(contractId: string, lineKey: string): string {
  return `${contractId}:${lineKey}`;
}

export function buildComparisonRowKey(group: ComparisonGroupCode, contractId: string, lineKey: string): string {
  const prefix = group === 'DA_GHEP' ? 'GHEP' : group === 'CHI_NHAN_THAU' ? 'NHAN' : 'GIAO';
  return `${prefix}:${contractId}:${lineKey}`;
}

export function parseComparisonRowKey(
  dongKey: string,
): { group: ComparisonGroupCode; contractId: string; lineKey: string } | null {
  const parts = dongKey.split(':');
  if (parts.length !== 3) return null;
  const [prefix, contractId, lineKey] = parts;
  if (prefix === 'GHEP') return { group: 'DA_GHEP', contractId, lineKey };
  if (prefix === 'NHAN') return { group: 'CHI_NHAN_THAU', contractId, lineKey };
  if (prefix === 'GIAO') return { group: 'CHI_GIAO_THAU', contractId, lineKey };
  return null;
}

function sortBoqLines(lines: readonly ComparisonBoqLineInput[]): ComparisonBoqLineInput[] {
  return [...lines].sort((a, b) => {
    const byContract = a.contractNumber.localeCompare(b.contractNumber);
    if (byContract !== 0) return byContract;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return (a.code ?? a.description).localeCompare(b.code ?? b.description);
  });
}

function joinUnique(values: readonly (string | null | undefined)[]): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v?.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out.length ? out.join('; ') : null;
}

export function buildSubcontractComparison(input: {
  mainLines: readonly ComparisonBoqLineInput[];
  subLines: readonly ComparisonBoqLineInput[];
  mappings: readonly ComparisonMappingInput[];
  mainMetrics: ReadonlyMap<string, LineExecutionMetrics>;
  subMetrics: ReadonlyMap<string, LineExecutionMetrics>;
}): SubcontractComparisonResult {
  const sortedMain = sortBoqLines(input.mainLines);
  const sortedSub = sortBoqLines(input.subLines);

  const mainByKey = new Map(sortedMain.map((l) => [lineCompositeKey(l.contractId, l.lineKey), l]));
  const subByKey = new Map(sortedSub.map((l) => [lineCompositeKey(l.contractId, l.lineKey), l]));

  // Chỉ giữ các bản ghép mà cả hai dòng đều thuộc phạm vi hợp đồng đang tổng hợp.
  const mappingsByMain = new Map<string, ComparisonMappingInput[]>();
  const mappedSubKeys = new Set<string>();

  for (const m of input.mappings) {
    const mainKey = lineCompositeKey(m.mainContractId, m.mainLineKey);
    const subKey = lineCompositeKey(m.subcontractId, m.subcontractLineKey);
    if (!mainByKey.has(mainKey) || !subByKey.has(subKey)) continue;
    mappedSubKeys.add(subKey);
    const list = mappingsByMain.get(mainKey);
    if (list) list.push(m);
    else mappingsByMain.set(mainKey, [m]);
  }

  const mappedRows: SubcontractComparisonRow[] = [];
  const mainOnlyRows: SubcontractComparisonRow[] = [];
  const subOnlyRows: SubcontractComparisonRow[] = [];

  for (const main of sortedMain) {
    const mainComposite = lineCompositeKey(main.contractId, main.lineKey);
    const mainM = input.mainMetrics.get(mainComposite) ?? ZERO_METRICS;
    const attached = mappingsByMain.get(mainComposite);

    if (attached && attached.length > 0) {
      // Sắp các dòng giao thầu theo thứ tự ổn định.
      const ordered = [...attached].sort((a, b) => {
        const sa = subByKey.get(lineCompositeKey(a.subcontractId, a.subcontractLineKey))!;
        const sb = subByKey.get(lineCompositeKey(b.subcontractId, b.subcontractLineKey))!;
        const byContract = sa.contractNumber.localeCompare(sb.contractNumber);
        if (byContract !== 0) return byContract;
        return sa.sortOrder - sb.sortOrder;
      });

      let klHopDongGiao = 0n;
      let klThucHienGiao = 0n;
      let klNghiemThuGiao = 0n;
      let klThanhToanGiao = 0n;
      let thanhTienGiao = 0n;
      let tongThanhTienHopDongGiao = 0n;

      const subObjs: ComparisonBoqLineInput[] = [];
      const subLinks: { subcontractId: string; subcontractLineKey: string; factor: bigint }[] = [];
      const distinctFactors = new Set<string>();

      for (const m of ordered) {
        const subComposite = lineCompositeKey(m.subcontractId, m.subcontractLineKey);
        const sub = subByKey.get(subComposite)!;
        const subM = input.subMetrics.get(subComposite) ?? ZERO_METRICS;
        const factor = m.conversionFactor;

        subObjs.push(sub);
        subLinks.push({ subcontractId: m.subcontractId, subcontractLineKey: m.subcontractLineKey, factor });
        distinctFactors.add(formatConversionFactor(factor));

        klHopDongGiao += convertSubcontractQuantity(sub.quantity, factor);
        klThucHienGiao += convertSubcontractQuantity(subM.diaryQty, factor);
        klNghiemThuGiao += convertSubcontractQuantity(subM.acceptanceQty, factor);
        klThanhToanGiao += convertSubcontractQuantity(subM.paidQty, factor);
        thanhTienGiao += subM.paidAmount;
        tongThanhTienHopDongGiao += sub.amount;
      }

      // Đơn giá giao thầu quy đổi về đơn vị nhận thầu:
      // - Ghép 1–1: đơn giá giao thầu / hệ số quy đổi (bằng nguyên đơn giá giao thầu khi hệ số = 1).
      // - Nhiều dòng giao thầu cùng ghép vào 1 dòng nhận thầu: bình quân gia quyền theo KL hợp đồng đã quy đổi.
      let donGiaGiaoThau: Money | null = null;
      if (ordered.length === 1) {
        donGiaGiaoThau = effectiveSubcontractUnitPrice(subObjs[0].unitPrice, ordered[0].conversionFactor);
      } else if (klHopDongGiao > 0n) {
        donGiaGiaoThau = roundMoney(tongThanhTienHopDongGiao * QUANTITY_SCALE, klHopDongGiao);
      }

      const heSoText = distinctFactors.size === 1 ? [...distinctFactors][0] : 'Nhiều hệ số';
      const chenhLechDonGia = donGiaGiaoThau !== null ? main.unitPrice - donGiaGiaoThau : null;

      mappedRows.push({
        key: buildComparisonRowKey('DA_GHEP', main.contractId, main.lineKey),
        group: 'DA_GHEP',
        groupLabel: COMPARISON_GROUP_LABELS.DA_GHEP,
        mainContractId: main.contractId,
        mainLineKey: main.lineKey,
        subLinks,
        maHieuNhanThau: main.code,
        noiDungNhanThau: main.description,
        donViNhanThau: main.unit,
        maHieuGiaoThau: joinUnique(subObjs.map((s) => s.code)),
        noiDungGiaoThau: joinUnique(subObjs.map((s) => s.description)),
        donViGiaoThau: joinUnique(subObjs.map((s) => s.unit)),
        heSoQuyDoi: heSoText,
        klHopDongNhanThau: main.quantity,
        klHopDongGiaoThau: klHopDongGiao,
        donGiaNhanThau: main.unitPrice,
        donGiaGiaoThau,
        chenhLechDonGia,
        klThucHienNhanThau: mainM.diaryQty,
        klThucHienGiaoThau: klThucHienGiao,
        klNghiemThuNhanThau: mainM.acceptanceQty,
        klNghiemThuGiaoThau: klNghiemThuGiao,
        klThanhToanNhanThau: mainM.paidQty,
        klThanhToanGiaoThau: klThanhToanGiao,
        chenhLechKlThanhToan: mainM.paidQty - klThanhToanGiao,
        thanhTienThanhToanNhanThau: mainM.paidAmount,
        thanhTienThanhToanGiaoThau: thanhTienGiao,
        chenhLechThanhTienThanhToan: mainM.paidAmount - thanhTienGiao,
      });
    } else {
      mainOnlyRows.push({
        key: buildComparisonRowKey('CHI_NHAN_THAU', main.contractId, main.lineKey),
        group: 'CHI_NHAN_THAU',
        groupLabel: COMPARISON_GROUP_LABELS.CHI_NHAN_THAU,
        mainContractId: main.contractId,
        mainLineKey: main.lineKey,
        subLinks: [],
        maHieuNhanThau: main.code,
        noiDungNhanThau: main.description,
        donViNhanThau: main.unit,
        maHieuGiaoThau: null,
        noiDungGiaoThau: null,
        donViGiaoThau: null,
        heSoQuyDoi: null,
        klHopDongNhanThau: main.quantity,
        klHopDongGiaoThau: null,
        donGiaNhanThau: main.unitPrice,
        donGiaGiaoThau: null,
        chenhLechDonGia: null,
        klThucHienNhanThau: mainM.diaryQty,
        klThucHienGiaoThau: 0n,
        klNghiemThuNhanThau: mainM.acceptanceQty,
        klNghiemThuGiaoThau: 0n,
        klThanhToanNhanThau: mainM.paidQty,
        klThanhToanGiaoThau: 0n,
        chenhLechKlThanhToan: mainM.paidQty,
        thanhTienThanhToanNhanThau: mainM.paidAmount,
        thanhTienThanhToanGiaoThau: 0n,
        chenhLechThanhTienThanhToan: mainM.paidAmount,
      });
    }
  }

  for (const sub of sortedSub) {
    const subComposite = lineCompositeKey(sub.contractId, sub.lineKey);
    if (mappedSubKeys.has(subComposite)) continue;
    const subM = input.subMetrics.get(subComposite) ?? ZERO_METRICS;

    subOnlyRows.push({
      key: buildComparisonRowKey('CHI_GIAO_THAU', sub.contractId, sub.lineKey),
      group: 'CHI_GIAO_THAU',
      groupLabel: COMPARISON_GROUP_LABELS.CHI_GIAO_THAU,
      mainContractId: null,
      mainLineKey: null,
      subLinks: [{ subcontractId: sub.contractId, subcontractLineKey: sub.lineKey, factor: QUANTITY_SCALE }],
      maHieuNhanThau: null,
      noiDungNhanThau: null,
      donViNhanThau: null,
      maHieuGiaoThau: sub.code,
      noiDungGiaoThau: sub.description,
      donViGiaoThau: sub.unit,
      heSoQuyDoi: null,
      klHopDongNhanThau: null,
      klHopDongGiaoThau: sub.quantity,
      donGiaNhanThau: null,
      donGiaGiaoThau: sub.unitPrice,
      chenhLechDonGia: null,
      klThucHienNhanThau: 0n,
      klThucHienGiaoThau: subM.diaryQty,
      klNghiemThuNhanThau: 0n,
      klNghiemThuGiaoThau: subM.acceptanceQty,
      klThanhToanNhanThau: 0n,
      klThanhToanGiaoThau: subM.paidQty,
      chenhLechKlThanhToan: -subM.paidQty,
      thanhTienThanhToanNhanThau: 0n,
      thanhTienThanhToanGiaoThau: subM.paidAmount,
      chenhLechThanhTienThanhToan: -subM.paidAmount,
    });
  }

  const rows = [...mappedRows, ...mainOnlyRows, ...subOnlyRows];
  let tongNhan = 0n;
  let tongGiao = 0n;
  for (const r of rows) {
    tongNhan += r.thanhTienThanhToanNhanThau;
    tongGiao += r.thanhTienThanhToanGiaoThau;
  }

  return {
    rows,
    totals: {
      thanhTienThanhToanNhanThau: tongNhan,
      thanhTienThanhToanGiaoThau: tongGiao,
      chenhLechThanhTienThanhToan: tongNhan - tongGiao,
    },
    counts: {
      daGhep: mappedRows.length,
      chiNhanThau: mainOnlyRows.length,
      chiGiaoThau: subOnlyRows.length,
    },
  };
}
