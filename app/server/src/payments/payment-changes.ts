// M11-4 (docs/47 mục 4.5, 10; PL-25, PL-26 — CHUA-DOI-CHIEU; TC-PL-018): truy vấn nối thay đổi hợp đồng sang kỳ thanh toán.
// - Phát sinh đã chấp thuận đưa vào kỳ TRƯỚC khi có phụ lục (chỉ khi hợp đồng bật cờ; mặc định của cấu hình `thayDoi` là tắt).
// - Điều chỉnh giá cách ĐƠN GIÁ: phần chênh tính theo từng dòng kỳ theo khối lượng; kỳ còn nháp tính lại lúc xem, kỳ đã trình duyệt
//   dùng số ĐÃ CHỤP (summarySnapshot.thayDoi) nên điều chỉnh chấp thuận về sau không làm đổi kỳ cũ — thay vào đó sinh bản ghi
//   "cần điều chỉnh" (PendingAdjustment) để đưa vào kỳ sau.
// - Điều chỉnh giá cách SỐ TIỀN: mỗi dòng vào đúng một kỳ.
// - Không thanh toán hai lần: khi phụ lục chứa thay đổi có hiệu lực, số đã trả trước phụ lục tính vào lũy kế kỳ trước của dòng BOQ.
// Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án. Tệp này không phụ thuộc controller nào.
import { CHANGE_SETTING_KEY, changeConfigOf, PAYABLE_CHANGE_STATUSES } from '../changes/changes-calc.js';
import { formatQuantity, parseQuantity, sumMoney, type Money, type RoundingRule } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { allocatePaidVariation, checkVariationPayment, coversPeriodEnd, priceDifference } from './payment-changes-calc.js';
import type { PriorLine } from './payment-calc.js';

type Tx = Parameters<Parameters<ScopedPrisma['$transaction']>[0]>[0];
type Db = ScopedPrisma | Tx;
const scaled = (quantity: { toFixed(digits: number): string }) => parseQuantity(quantity.toFixed(4)) ?? 0n;
const PAYABLE = [...PAYABLE_CHANGE_STATUSES];

/** Cờ "cho thanh toán phát sinh đã chấp thuận trước khi có phụ lục": theo hợp đồng nếu đã khai, không thì theo cấu hình `thayDoi`. */
export async function payBeforeAmendmentOf(prisma: PrismaService, contract: { payBeforeAmendment: boolean | null }): Promise<boolean> {
  if (contract.payBeforeAmendment !== null) return contract.payBeforeAmendment;
  return changeConfigOf((await prisma.appSetting.findUnique({ where: { key: CHANGE_SETTING_KEY } }))?.value).thanhToanTruocPhuLuc;
}

export interface PeriodForChanges {
  id: string;
  periodNo: number;
  toDate: Date;
  status: string;
  summarySnapshot: unknown;
  lines: readonly { boqLineKey: string; basis: string; quantity: { toFixed(digits: number): string }; unitPrice: bigint }[];
}

/** Tiền là bigint khi tính lúc xem, là chuỗi khi đọc từ số đã chụp; ra API đều thành chuỗi. */
type Amount = Money | string;

export interface PeriodChangeAmounts {
  /** Tổng phát sinh đưa vào kỳ theo thay đổi (chưa gồm số nhập tay của dữ liệu cũ). */
  variation: Money;
  /** Tổng điều chỉnh giá theo thay đổi: chênh đơn giá + số tiền + điều chỉnh cho kỳ trước (chưa gồm số nhập tay). */
  priceAdjustment: Money;
  phatSinh: { thayDoiId: string; so: string; tieuDe: string; soTien: Amount }[];
  chenhDonGia: { dongId: string; thayDoiId: string; so: string; dongBoqKey: string; noiDung: string; khoiLuong: string; donGiaHopDong: Amount; donGiaDieuChinh: Amount; soTien: Amount }[];
  dieuChinhSoTien: { dongId: string; thayDoiId: string; so: string; dienGiai: string; soTien: Amount }[];
  dieuChinhKyTruoc: { id: string; thayDoiId: string | null; so: string; kyBiAnhHuongId: string; lyDo: string; soTien: Amount }[];
  /** true = số đã chụp khi trình duyệt (không tính lại). */
  daChup: boolean;
}

const EMPTY: PeriodChangeAmounts = { variation: 0n, priceAdjustment: 0n, phatSinh: [], chenhDonGia: [], dieuChinhSoTien: [], dieuChinhKyTruoc: [], daChup: false };

/** Số chụp vào summarySnapshot.thayDoi khi trình duyệt (tiền dạng chuỗi). */
export function freezeChangeAmounts(a: PeriodChangeAmounts): Record<string, unknown> {
  const { daChup: _frozen, variation, priceAdjustment, ...detail } = a;
  return JSON.parse(JSON.stringify({ phatSinhTong: variation, dieuChinhGiaTong: priceAdjustment, ...detail }, (_key, value) => (typeof value === 'bigint' ? value.toString() : value)));
}

function thawChangeAmounts(snapshot: unknown): PeriodChangeAmounts | null {
  const s = (snapshot as { thayDoi?: Record<string, unknown> } | null)?.thayDoi;
  if (!s || typeof s.phatSinhTong !== 'string' || typeof s.dieuChinhGiaTong !== 'string') return null;
  const list = <T>(value: unknown) => (Array.isArray(value) ? (value as T[]) : []);
  return {
    variation: BigInt(s.phatSinhTong), priceAdjustment: BigInt(s.dieuChinhGiaTong), daChup: true,
    phatSinh: list(s.phatSinh), chenhDonGia: list(s.chenhDonGia), dieuChinhSoTien: list(s.dieuChinhSoTien), dieuChinhKyTruoc: list(s.dieuChinhKyTruoc),
  };
}

/**
 * Số phát sinh và điều chỉnh giá theo thay đổi của từng kỳ. Kỳ đã trình duyệt dùng số đã chụp; kỳ còn nháp tính lại:
 * chênh đơn giá = (đơn giá điều chỉnh được chấp thuận − đơn giá của dòng kỳ) × khối lượng kỳ này, làm tròn theo dòng (PL-26), với
 * dòng kỳ theo khối lượng thuộc dòng BOQ có đơn giá điều chỉnh phủ NGÀY CUỐI KỲ.
 */
export async function loadPeriodChangeAmounts(db: Db, contractId: string, periods: readonly PeriodForChanges[], rule: RoundingRule): Promise<Map<string, PeriodChangeAmounts>> {
  const result = new Map<string, PeriodChangeAmounts>();
  const live: PeriodForChanges[] = [];
  for (const p of periods) {
    const frozen = p.status === 'NHAP' ? null : thawChangeAmounts(p.summarySnapshot);
    if (frozen) result.set(p.id, frozen);
    else live.push(p);
  }
  if (!live.length) return result;
  const liveIds = live.map((p) => p.id);
  const draftIds = live.filter((p) => p.status === 'NHAP').map((p) => p.id);
  const variations = await db.paymentPeriodChange.findMany({ where: { contractId, periodId: { in: liveIds } }, orderBy: { createdAt: 'asc' } });
  const amountLines = await db.contractChangePriceLine.findMany({ where: { contractId, mode: 'SO_TIEN', paymentPeriodId: { in: liveIds } }, orderBy: { sortOrder: 'asc' } });
  const included = await db.pendingAdjustment.findMany({ where: { contractId, includedPeriodId: { in: liveIds }, changeId: { not: null } }, orderBy: { createdAt: 'asc' } });
  const priceLines = draftIds.length
    ? await db.contractChangePriceLine.findMany({ where: { contractId, mode: 'DON_GIA', approvedUnitPrice: { not: null }, change: { status: { in: PAYABLE } } }, include: { change: { select: { decisionDate: true, seq: true } } } })
    : [];
  // Đơn giá điều chỉnh đã thành "cần điều chỉnh" của chính kỳ này (kỳ từng trình duyệt rồi bị trả lại): không tính lần nữa.
  const excluded = draftIds.length ? await db.pendingAdjustment.findMany({ where: { contractId, periodId: { in: draftIds }, priceLineId: { not: null } }, select: { periodId: true, priceLineId: true } }) : [];
  const skip = new Set(excluded.map((e) => `${e.periodId}:${e.priceLineId}`));
  const changeIds = [...new Set([...variations.map((v) => v.changeId), ...amountLines.map((l) => l.changeId), ...included.map((i) => i.changeId!), ...priceLines.map((l) => l.changeId)])];
  const changes = new Map((changeIds.length ? await db.contractChange.findMany({ where: { id: { in: changeIds } }, select: { id: true, number: true, title: true } }) : []).map((c) => [c.id, c]));
  const numberOf = (id: string | null) => (id ? (changes.get(id)?.number ?? '') : '');

  for (const p of live) {
    const phatSinh = variations.filter((v) => v.periodId === p.id).map((v) => ({ thayDoiId: v.changeId, so: numberOf(v.changeId), tieuDe: changes.get(v.changeId)?.title ?? '', soTien: v.amount }));
    const dieuChinhSoTien = amountLines.filter((l) => l.paymentPeriodId === p.id).map((l) => ({ dongId: l.id, thayDoiId: l.changeId, so: numberOf(l.changeId), dienGiai: l.description, soTien: l.approvedAmount ?? 0n }));
    const dieuChinhKyTruoc = included.filter((i) => i.includedPeriodId === p.id).map((i) => ({ id: i.id, thayDoiId: i.changeId, so: numberOf(i.changeId), kyBiAnhHuongId: i.periodId, lyDo: i.reason, soTien: i.amount ?? 0n }));
    const chenhDonGia: PeriodChangeAmounts['chenhDonGia'] = [];
    if (p.status === 'NHAP') {
      for (const line of p.lines) {
        const quantity = scaled(line.quantity);
        if (line.basis !== 'KHOI_LUONG' || quantity <= 0n) continue;
        // Các đơn giá điều chỉnh của cùng một dòng BOQ không được giao khoảng ngày (kiểm khi lập); nếu vẫn trùng thì lấy quyết định mới nhất.
        const match = priceLines
          .filter((l) => l.boqLineKey === line.boqLineKey && l.fromDate && l.toDate && coversPeriodEnd({ fromDate: l.fromDate, toDate: l.toDate }, p.toDate) && !skip.has(`${p.id}:${l.id}`))
          .sort((a, b) => (b.change.decisionDate?.getTime() ?? 0) - (a.change.decisionDate?.getTime() ?? 0) || b.change.seq - a.change.seq)[0];
        if (!match || match.approvedUnitPrice === line.unitPrice) continue;
        chenhDonGia.push({
          dongId: match.id, thayDoiId: match.changeId, so: numberOf(match.changeId), dongBoqKey: line.boqLineKey, noiDung: match.description, khoiLuong: formatQuantity(quantity),
          donGiaHopDong: line.unitPrice, donGiaDieuChinh: match.approvedUnitPrice!, soTien: priceDifference(quantity, line.unitPrice, match.approvedUnitPrice!, rule),
        });
      }
    }
    const money = (list: readonly { soTien: Amount }[]) => sumMoney(list.map((x) => BigInt(x.soTien)));
    result.set(p.id, { variation: money(phatSinh), priceAdjustment: money(chenhDonGia) + money(dieuChinhSoTien) + money(dieuChinhKyTruoc), phatSinh, chenhDonGia, dieuChinhSoTien, dieuChinhKyTruoc, daChup: false });
  }
  return result;
}

export function changeAmountsOf(map: ReadonlyMap<string, PeriodChangeAmounts>, periodId: string): PeriodChangeAmounts {
  return map.get(periodId) ?? EMPTY;
}

/** Tổng phát sinh đã đưa vào các kỳ CHƯA HỦY theo thay đổi, có thể bỏ qua một kỳ (kỳ đang sửa). */
export async function variationPaidByChange(db: Db, contractId: string, exceptPeriodId?: string): Promise<Map<string, Money>> {
  const rows = await db.paymentPeriodChange.findMany({ where: { contractId, period: { status: { not: 'HUY' } }, ...(exceptPeriodId ? { periodId: { not: exceptPeriodId } } : {}) }, select: { changeId: true, amount: true } });
  const paid = new Map<string, Money>();
  for (const r of rows) paid.set(r.changeId, (paid.get(r.changeId) ?? 0n) + r.amount);
  return paid;
}

/**
 * Không thanh toán hai lần (docs/47 mục 4.5, kiểm thử 5): phát sinh đã trả theo đường "trước phụ lục" ở các kỳ trước, mà phụ lục
 * chứa thay đổi đã CÓ HIỆU LỰC tại ngày cuối kỳ đang xét, được tính vào lũy kế kỳ trước của các dòng BOQ tương ứng (khóa dòng có sẵn
 * hoặc khóa dòng mới sinh ra khi tạo phụ lục), chia theo tỷ trọng thành tiền chấp thuận — tổng đúng đến từng đồng.
 */
export async function paidBeforeAmendmentPriors(db: Db, contractId: string, periodNo: number, toDate: Date): Promise<PriorLine[]> {
  const rows = await db.paymentPeriodChange.findMany({ where: { contractId, period: { periodNo: { lt: periodNo }, status: { not: 'HUY' } } }, select: { changeId: true, amount: true, period: { select: { periodNo: true } } } });
  if (!rows.length) return [];
  const changes = await db.contractChange.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.changeId))] }, status: 'DA_VAO_PHU_LUC', contractVersionId: { not: null } }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
  if (!changes.length) return [];
  const versions = new Map((await db.contractVersion.findMany({ where: { id: { in: changes.map((c) => c.contractVersionId!) }, status: 'HIEU_LUC' }, select: { id: true, effectiveDate: true } })).map((v) => [v.id, v]));
  const priors: PriorLine[] = [];
  for (const change of changes) {
    const version = versions.get(change.contractVersionId!);
    if (!version?.effectiveDate || version.effectiveDate > toDate) continue;
    const lines = change.lines.map((l) => ({ targetKey: l.newLineKey ?? l.boqLineKey, approvedAmount: l.approvedAmount ?? 0n, unitPrice: l.approvedUnitPrice ?? l.unitPrice }));
    for (const row of rows.filter((r) => r.changeId === change.id)) {
      for (const share of allocatePaidVariation(row.amount, lines)) priors.push({ lineKey: share.lineKey, periodNo: row.period.periodNo, quantity: share.quantity, percentBp: null, amount: share.amount, prepaid: true });
    }
  }
  return priors;
}

/**
 * PL-26 (docs/47 mục 4.5, kiểm thử 7): đơn giá điều chỉnh được chấp thuận SAU khi kỳ trong khoảng áp dụng đã trình duyệt hoặc đã chốt
 * — không sửa kỳ cũ; mỗi kỳ, mỗi dòng sinh một bản ghi "cần điều chỉnh" với số chênh tính sẵn để người lập đưa vào kỳ sau.
 * Gọi TRONG giao dịch ghi quyết định của thay đổi. Trả về các dòng cảnh báo.
 */
export async function flagPriceAdjustmentPeriods(
  tx: Tx,
  change: { id: string; number: string; projectId: string; contractId: string },
  priceLines: readonly { id: string; boqLineKey: string | null; description: string; fromDate: Date | null; toDate: Date | null; approvedUnitPrice: bigint | null }[],
  rule: RoundingRule,
): Promise<string[]> {
  const lines = priceLines.filter((l) => l.boqLineKey && l.fromDate && l.toDate && l.approvedUnitPrice !== null);
  if (!lines.length) return [];
  const periods = await tx.paymentPeriod.findMany({ where: { contractId: change.contractId, status: { notIn: ['NHAP', 'HUY'] } }, include: { lines: true }, orderBy: { periodNo: 'asc' } });
  const warnings: string[] = [];
  for (const period of periods) {
    for (const line of lines) {
      if (!coversPeriodEnd({ fromDate: line.fromDate!, toDate: line.toDate! }, period.toDate)) continue;
      const paid = period.lines.find((l) => l.boqLineKey === line.boqLineKey && l.basis === 'KHOI_LUONG');
      if (!paid) continue;
      const amount = priceDifference(scaled(paid.quantity), paid.unitPrice, line.approvedUnitPrice!, rule);
      if (amount === 0n) continue;
      const reason = `Kỳ ${period.periodNo} đã ${period.status === 'DA_CHOT' ? 'chốt' : 'trình duyệt'} trước khi đơn giá điều chỉnh của thay đổi ${change.number} được chấp thuận (dòng "${line.description}"); không sửa kỳ cũ, cần điều chỉnh ${amount.toString()} đồng ở kỳ sau.`;
      await tx.pendingAdjustment.create({ data: { projectId: change.projectId, contractId: change.contractId, versionId: null, periodId: period.id, reason, changeId: change.id, priceLineId: line.id, amount } });
      warnings.push(reason);
    }
  }
  return warnings;
}

/**
 * Gỡ các khoản theo thay đổi khỏi một kỳ bị xóa nháp hoặc bị hủy: dòng điều chỉnh số tiền và "cần điều chỉnh" đã đưa vào kỳ này được
 * trả lại để đưa vào kỳ khác; "cần điều chỉnh" do chính kỳ này gây ra thì bỏ (kỳ không còn tính). Phát sinh đưa vào kỳ đã hủy không
 * còn được cộng (mọi phép cộng đều bỏ kỳ đã hủy).
 */
export async function releasePeriodChanges(tx: Tx, periodId: string): Promise<void> {
  await tx.contractChangePriceLine.updateMany({ where: { paymentPeriodId: periodId }, data: { paymentPeriodId: null } });
  await tx.pendingAdjustment.updateMany({ where: { includedPeriodId: periodId }, data: { includedPeriodId: null, resolvedAt: null } });
  await tx.pendingAdjustment.deleteMany({ where: { periodId, changeId: { not: null } } });
}

/** Kỳ bị trả lại về nháp: "cần điều chỉnh" do thay đổi gây ra cho CHÍNH kỳ này mà chưa đưa vào kỳ nào thì bỏ — kỳ nháp tự tính lại phần chênh. */
export async function reopenPeriodChanges(tx: Tx, periodId: string): Promise<void> {
  await tx.pendingAdjustment.deleteMany({ where: { periodId, changeId: { not: null }, includedPeriodId: null } });
}

/**
 * Kiểm tra lại các khoản theo thay đổi của một kỳ ngay trước khi trình duyệt (TC-PL-018): thay đổi phải còn ở trạng thái được thanh
 * toán, hợp đồng còn cho thanh toán trước phụ lục, tổng các kỳ không vượt giá trị chấp thuận. Trả về lỗi (tiếng Việt), rỗng = được.
 */
export async function periodChangeProblems(db: Db, prisma: PrismaService, contract: { id: string; payBeforeAmendment: boolean | null }, period: { id: string; priceAdjustmentAmount: bigint; priceAdjustmentChangeId: string | null }): Promise<string[]> {
  const problems: string[] = [];
  const rows = await db.paymentPeriodChange.findMany({ where: { periodId: period.id } });
  const amountLines = await db.contractChangePriceLine.findMany({ where: { paymentPeriodId: period.id, mode: 'SO_TIEN' } });
  const ids = [...new Set([...rows.map((r) => r.changeId), ...amountLines.map((l) => l.changeId), ...(period.priceAdjustmentChangeId ? [period.priceAdjustmentChangeId] : [])])];
  if (!ids.length) return problems;
  const changes = new Map((await db.contractChange.findMany({ where: { id: { in: ids } } })).map((c) => [c.id, c]));
  if (rows.length && !(await payBeforeAmendmentOf(prisma, contract))) problems.push('Hợp đồng không cho thanh toán phát sinh trước khi có phụ lục: bỏ khoản phát sinh theo thay đổi khỏi kỳ, hoặc bật cờ ở cấu hình thay đổi của hợp đồng.');
  const paidElsewhere = await variationPaidByChange(db, contract.id, period.id);
  for (const row of rows) {
    const change = changes.get(row.changeId);
    if (!change) problems.push('Có khoản phát sinh trỏ tới thay đổi không còn thấy.');
    else problems.push(...checkVariationPayment({ number: change.number, kind: change.kind, status: change.status, approvedAmount: change.approvedAmount, inOtherPeriods: paidElsewhere.get(change.id) ?? 0n, amount: row.amount }));
  }
  const payable = (id: string) => (PAYABLE as readonly string[]).includes(changes.get(id)?.status ?? '');
  for (const line of amountLines) if (!payable(line.changeId)) problems.push(`Khoản điều chỉnh giá "${line.description}" thuộc thay đổi ${changes.get(line.changeId)?.number ?? ''} chưa được chấp thuận nên chưa đưa vào kỳ.`);
  if (period.priceAdjustmentAmount !== 0n && period.priceAdjustmentChangeId && !payable(period.priceAdjustmentChangeId)) problems.push('Thay đổi làm căn cứ cho số điều chỉnh giá nhập tay chưa được chấp thuận.');
  return problems;
}
