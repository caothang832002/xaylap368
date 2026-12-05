// M21-3 (docs/54 mục 4.2, 4.10; kiểm thử M21 số 3, 4, 5): nạp dữ kiện sản lượng thực hiện của một hợp đồng nhận thầu theo ba thước đo,
// và dựng báo cáo kế hoạch – thực hiện của dự án. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
// - NHAT_KY: dòng nhật ký ĐÃ XÁC NHẬN (bỏ bản đã bị đính chính — cùng cách lọc với confirmedWorkLines của M2), giá trị = khối lượng ×
//   đơn giá dòng BOQ của phiên bản hợp đồng hiệu lực TẠI NGÀY NHẬT KÝ (contractBoqWithPrice, như M9 "ngày xét"), mỗi dòng làm tròn một
//   lần theo quy tắc của hợp đồng (lineAmount, roundingRuleOf). Dòng không gắn dòng BOQ: không có giá trị, đếm vào "chưa gắn dòng BOQ";
//   dòng BOQ chưa có ở phiên bản hiệu lực ngày đó: không có giá trị, đếm vào "chưa có đơn giá".
// - NGHIEM_THU: sự kiện nghiệm thu M3 còn hiệu lực (supersededAt trống) — đúng nguồn của bảng lũy kế M3 và ô "đã nghiệm thu" của TQ-1;
//   giá trị theo dòng lấy từ chính sự kiện (đã làm tròn theo dòng khi ký), không tính lại.
// - THANH_TOAN_CHOT: kỳ thanh toán DA_CHOT, ngày chốt (lockedAt, giờ Việt Nam) trong kỳ; giá trị = giá trị kỳ trước thuế của bảng tổng
//   hợp M4 (thực hiện theo dòng + phát sinh + điều chỉnh giá M11), tức TRƯỚC thu hồi tạm ứng, giữ lại và khấu trừ. Không dùng "giá trị
//   được chấp nhận" kế toán ghi vì số đó là số đề nghị sau thu hồi, giữ lại (luồng A chọn, ghi ở đây). Hủy chốt → kỳ về DUOC_CHAP_NHAN →
//   tự ra khỏi thước đo.
// - M25-2b: mỗi dữ kiện mang thêm khối lượng của chính dòng gốc (nhật ký: khối lượng dòng; nghiệm thu: khối lượng dòng sự kiện;
//   thanh toán: khối lượng dòng kỳ, dòng theo tỷ lệ % không có khối lượng). Mọi số tiền giữ nguyên.
// - Thuế: cả ba thước đo theo đơn giá hợp đồng như M3, M4; không tách thuế (việc M21-4).
import { ownShare } from '../cashflow/debt-calc.js';
import { jvMembersOf } from '../cashflow/debt-queries.js';
import { today } from '../contracts/versioning.js';
import { lineAmount, parseQuantity, roundingRuleOf, type Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { loadSummaries, type ContractForSummary } from '../payments/payment-summary-queries.js';
import { scaled } from '../purchasing/purchasing-queries.js';
import { contractBoqWithPrice, type BoqPriceInfo } from '../schedule/period-plan-queries.js';
import { vnDate } from '../work/work-calendar.js';
import type { OutputFact } from './output-actual-calc.js';

const iso = (d: Date) => d.toISOString().slice(0, 10);

export type MainContract = ContractForSummary & { number: string; partyBId: string; roundingMode: ContractForSummary['roundingMode']; roundingUnit: bigint };

export interface ContractFacts {
  facts: OutputFact[];
  /** Ngày của từng dòng nhật ký đã xác nhận không gắn dòng BOQ (hoặc không ghi khối lượng) — đếm "chưa gắn dòng BOQ". */
  diaryUnlinked: string[];
  /** Ngày của từng dòng nhật ký gắn dòng BOQ mà phiên bản hợp đồng hiệu lực ngày đó chưa có dòng này (chưa có đơn giá). */
  diaryUnpriced: string[];
  /** Nhãn bản ghi gốc theo mã: nhật ký, biên bản nghiệm thu, kỳ thanh toán. */
  labels: Map<string, { loai: 'NHAT_KY' | 'BIEN_BAN_NGHIEM_THU' | 'KY_THANH_TOAN'; nhan: string; ngay: string }>;
}

/** Hạng mục của từng dòng BOQ của hợp đồng: theo phiên bản mới nhất có dòng đó (không tính phiên bản hủy). */
export async function boqWbsOf(scoped: ScopedPrisma, contractId: string): Promise<Map<string, { wbsNodeId: string | null; ma: string | null; noiDung: string; donVi: string | null }>> {
  const lines = await scoped.boqLine.findMany({
    where: { version: { contractId, status: { not: 'HUY' } } },
    select: { lineKey: true, wbsNodeId: true, code: true, description: true, unit: true, version: { select: { seq: true } } },
  });
  lines.sort((a, b) => a.version.seq - b.version.seq);
  return new Map(lines.map((l) => [l.lineKey, { wbsNodeId: l.wbsNodeId, ma: l.code, noiDung: l.description, donVi: l.unit }]));
}

/** Hàm lấy phần 368 của một số tiền theo hợp đồng nhận thầu (hàm chia liên danh có sẵn, như TQ-1, M18 THU_TIEN_KY). */
export async function contractShare(prisma: PrismaService, scoped: ScopedPrisma, contract: { id: string; partyBId: string }): Promise<{ share: (amount: Money) => Money; jv: boolean }> {
  const members = await jvMembersOf(scoped, contract.id);
  const partyB = await prisma.partner.findUnique({ where: { id: contract.partyBId }, select: { isInternal: true } });
  const ctx = { direction: 'NHAN_THAU' as const, partyBIsInternal: partyB?.isInternal ?? false, members };
  return { share: (amount: Money) => ownShare(amount, ctx, null), jv: members.length > 0 };
}

/** Dữ kiện của ba thước đo của một hợp đồng nhận thầu, ngày trong [from, to] (from trống = từ đầu). */
export async function loadContractFacts(scoped: ScopedPrisma, contract: MainContract, from: Date | null, to: Date): Promise<ContractFacts> {
  const facts: OutputFact[] = [];
  const labels: ContractFacts['labels'] = new Map();
  const wbsOf = await boqWbsOf(scoped, contract.id);
  const rule = roundingRuleOf(contract);
  const dateRange = { ...(from ? { gte: from } : {}), lte: to };

  // ---- Nhật ký đã xác nhận (bỏ bản đã bị đính chính bằng bản đã xác nhận khác — như confirmedWorkLines của M2).
  const superseded = await scoped.siteDiary.findMany({ where: { contractId: contract.id, status: 'DA_XAC_NHAN', correctsDiaryId: { not: null } }, select: { correctsDiaryId: true } });
  const skip = superseded.map((d) => d.correctsDiaryId!);
  const diaryLines = await scoped.siteDiaryWorkLine.findMany({
    where: { diary: { contractId: contract.id, status: 'DA_XAC_NHAN', date: dateRange, id: { notIn: skip } } },
    select: { boqLineKey: true, quantity: true, wbsNodeId: true, diary: { select: { id: true, date: true } } },
  });
  const diaryUnlinked: string[] = [];
  const diaryUnpriced: string[] = [];
  const priceByDate = new Map<string, Map<string, BoqPriceInfo>>();
  for (const l of diaryLines) {
    const date = iso(l.diary.date);
    labels.set(l.diary.id, { loai: 'NHAT_KY', nhan: `Nhật ký ngày ${date.split('-').reverse().join('/')}`, ngay: date });
    if (!l.boqLineKey || l.quantity === null) {
      diaryUnlinked.push(date);
      continue;
    }
    let prices = priceByDate.get(date);
    if (!prices) {
      prices = await contractBoqWithPrice(scoped, contract.id, l.diary.date);
      priceByDate.set(date, prices);
    }
    const price = prices.get(l.boqLineKey);
    if (!price) {
      diaryUnpriced.push(date);
      continue;
    }
    facts.push({ measure: 'NHAT_KY', contractId: contract.id, date, sourceId: l.diary.id, wbsNodeId: l.wbsNodeId ?? price.wbsNodeId ?? wbsOf.get(l.boqLineKey)?.wbsNodeId ?? null, boqLineKey: l.boqLineKey, amount: lineAmount(scaled(l.quantity), price.unitPrice, rule), quantity: scaled(l.quantity) });
  }

  // ---- Nghiệm thu: sự kiện còn hiệu lực theo ngày nghiệm thu.
  const events = await scoped.acceptanceEvent.findMany({ where: { contractId: contract.id, supersededAt: null, acceptedDate: dateRange }, orderBy: { acceptedDate: 'asc' } });
  const recordNumbers = new Map((events.length ? await scoped.acceptanceRecord.findMany({ where: { id: { in: events.map((e) => e.recordId) } }, select: { id: true, number: true } }) : []).map((r) => [r.id, r.number]));
  for (const e of events) {
    const date = iso(e.acceptedDate);
    labels.set(e.recordId, { loai: 'BIEN_BAN_NGHIEM_THU', nhan: `Biên bản nghiệm thu ${recordNumbers.get(e.recordId) ?? ''}`.trim(), ngay: date });
    let placed = 0n;
    for (const line of eventLines(e.lines)) {
      placed += line.amount;
      facts.push({ measure: 'NGHIEM_THU', contractId: contract.id, date, sourceId: e.recordId, wbsNodeId: wbsOf.get(line.lineKey)?.wbsNodeId ?? null, boqLineKey: line.lineKey, amount: line.amount, quantity: line.quantity });
    }
    // Phần không chia được theo dòng (nếu có) vào "chung" để tổng luôn bằng đúng giá trị sự kiện.
    if (e.amount !== placed) facts.push({ measure: 'NGHIEM_THU', contractId: contract.id, date, sourceId: e.recordId, wbsNodeId: null, boqLineKey: null, amount: e.amount - placed, quantity: null });
  }

  // ---- Thanh toán: kỳ đã chốt, theo ngày chốt (giờ Việt Nam).
  const periods = await scoped.paymentPeriod.findMany({
    where: { contractId: contract.id, status: 'DA_CHOT', lockedAt: { not: null } },
    select: { id: true, periodNo: true, lockedAt: true, lines: { select: { boqLineKey: true, amount: true, basis: true, quantity: true } } },
    orderBy: { periodNo: 'asc' },
  });
  const fromIso = from ? iso(from) : null;
  const toIso = iso(to);
  const inRange = periods.filter((p) => {
    const d = vnDate(p.lockedAt!);
    return (!fromIso || d >= fromIso) && d <= toIso;
  });
  if (inRange.length) {
    const summaries = await loadSummaries(scoped, contract);
    for (const p of inRange) {
      const date = vnDate(p.lockedAt!);
      labels.set(p.id, { loai: 'KY_THANH_TOAN', nhan: `Kỳ thanh toán số ${p.periodNo}`, ngay: date });
      const value = summaries.get(p.id)?.periodValue ?? p.lines.reduce((s, l) => s + l.amount, 0n);
      let placed = 0n;
      for (const l of p.lines) {
        placed += l.amount;
        facts.push({ measure: 'THANH_TOAN_CHOT', contractId: contract.id, date, sourceId: p.id, wbsNodeId: wbsOf.get(l.boqLineKey)?.wbsNodeId ?? null, boqLineKey: l.boqLineKey, amount: l.amount, quantity: l.basis === 'TY_LE' ? null : scaled(l.quantity) });
      }
      // Phát sinh, điều chỉnh giá của kỳ (M11) không gắn dòng BOQ: vào "chung".
      if (value !== placed) facts.push({ measure: 'THANH_TOAN_CHOT', contractId: contract.id, date, sourceId: p.id, wbsNodeId: null, boqLineKey: null, amount: value - placed, quantity: null });
    }
  }
  return { facts, diaryUnlinked, diaryUnpriced, labels };
}

/** Dòng của sự kiện nghiệm thu (JSON lưu khi ký): tiền có thể là chuỗi hoặc số. */
function eventLines(value: unknown): { lineKey: string; amount: Money; quantity: bigint | null }[] {
  if (!Array.isArray(value)) return [];
  const out: { lineKey: string; amount: Money; quantity: bigint | null }[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as { lineKey?: unknown; amount?: unknown; quantity?: unknown };
    if (typeof r.lineKey !== 'string') continue;
    // M25-2b: khối lượng dòng sự kiện lưu dạng chuỗi "12.3400" khi ký (formatQuantity); không đọc được thì không có khối lượng.
    const quantity = typeof r.quantity === 'string' || typeof r.quantity === 'number' ? parseQuantity(String(r.quantity)) : null;
    try {
      out.push({ lineKey: r.lineKey, quantity, amount: BigInt(typeof r.amount === 'number' || typeof r.amount === 'string' || typeof r.amount === 'bigint' ? r.amount : 0) });
    } catch {
      // Số không đọc được: bỏ qua dòng, phần chênh vào "chung" ở bên gọi.
    }
  }
  return out;
}

/** Hôm nay theo lịch Việt Nam (YYYY-MM-DD). */
export function todayIso(): string {
  return iso(today());
}
