// M5-2 (docs/44): nạp và tính công nợ của một hợp đồng. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import {
  agingGroup,
  agingTable,
  CASHFLOW_SETTING_KEY,
  cashflowConfigFrom,
  ownShare,
  paymentDue,
  periodMemberWeights,
  type CashflowConfig,
  type DebtItem,
  type JvMemberWeight,
} from './debt-calc.js';
import { loadLedgers, type Ledger } from './cashflow-queries.js';

export async function cashflowConfig(prisma: PrismaService): Promise<CashflowConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: CASHFLOW_SETTING_KEY } });
  return cashflowConfigFrom(setting?.value);
}

export interface DebtContract {
  id: string;
  projectId: string;
  number: string;
  direction: 'NHAN_THAU' | 'GIAO_THAU';
  partyAId: string;
  partyBId: string;
  paymentTermDays: number | null;
}

export async function jvMembersOf(db: ScopedPrisma, contractId: string): Promise<(JvMemberWeight & { partnerId: string; name: string })[]> {
  const members = await db.jvMember.findMany({ where: { contractId }, include: { partner: { select: { id: true, name: true, isInternal: true } } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  return members.map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal, partnerId: m.partner.id, name: m.partner.name }));
}

/** Trọng số chia tiền của từng kỳ cho thành viên liên danh, theo phần việc của kỳ (phạm vi việc gắn theo phiên bản hợp đồng). */
export async function periodWeights(db: ScopedPrisma, contractId: string, members: readonly JvMemberWeight[], periodIds: readonly string[]) {
  return (await periodWeightsMany(db, [{ contractId, members, periodIds }])).get(contractId)!;
}

/** GL-8g: như `periodWeights` cho nhiều hợp đồng, mỗi bảng đọc một lần. */
async function periodWeightsMany(db: ScopedPrisma, requests: readonly { contractId: string; members: readonly JvMemberWeight[]; periodIds: readonly string[] }[]) {
  const out = new Map<string, Map<string, ReturnType<typeof periodMemberWeights>>>();
  for (const r of requests) out.set(r.contractId, new Map());
  const asked = requests.filter((r) => r.members.length && r.periodIds.length);
  if (!asked.length) return out;
  const periodsAll = await db.paymentPeriod.findMany({ where: { OR: asked.map((r) => ({ id: { in: [...r.periodIds] }, contractId: r.contractId })) }, select: { id: true, contractId: true, contractVersionId: true, lines: { select: { boqLineKey: true, amount: true } } } });
  const versionIds = [...new Set(periodsAll.map((p) => p.contractVersionId).filter((v): v is string => Boolean(v)))];
  const scope = versionIds.length ? await db.jvScopeItem.findMany({ where: { versionId: { in: versionIds } } }) : [];
  const boq = versionIds.length ? await db.boqLine.findMany({ where: { versionId: { in: versionIds } }, select: { versionId: true, lineKey: true, wbsNodeId: true } }) : [];
  for (const r of asked) {
    const result = out.get(r.contractId)!;
    for (const p of periodsAll.filter((x) => x.contractId === r.contractId)) {
      const wbsOf = new Map(boq.filter((b) => b.versionId === p.contractVersionId).map((b) => [b.lineKey, b.wbsNodeId]));
      result.set(p.id, periodMemberWeights(p.lines.map((l) => ({ lineKey: l.boqLineKey, wbsNodeId: wbsOf.get(l.boqLineKey) ?? null, amount: l.amount })), scope.filter((s) => s.versionId === p.contractVersionId), r.members));
    }
  }
  return out;
}

const fmt = (iso: Date) => iso.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Công nợ của một hợp đồng tại ngày `at`: phải thu bên giao thầu (hợp đồng nhận thầu) hoặc phải trả thầu phụ (giao thầu).
 * Khoản nợ gồm: (1) mỗi kỳ thanh toán đã trình duyệt trở đi, chưa hủy; (2) mỗi hóa đơn còn hiệu lực CHƯA gắn với kỳ nào.
 */
export async function contractDebt(db: ScopedPrisma, prisma: PrismaService, contract: DebtContract, config: CashflowConfig, at: Date) {
  return (await contractDebts(db, prisma, [contract], config, at)).get(contract.id)!;
}

/**
 * GL-8g (docs/44 mục 3): công nợ của NHIỀU hợp đồng một lần — sổ, kỳ, thành viên liên danh, đối tác, trọng số đọc một lần cho cả
 * danh sách (không truy vấn lặp theo từng hợp đồng) rồi tính từng hợp đồng bằng đúng `debtOf`; `contractDebt` đi qua hàm này nên
 * cách tính tiền chỉ có một.
 */
export async function contractDebts(db: ScopedPrisma, prisma: PrismaService, contracts: readonly DebtContract[], config: CashflowConfig, at: Date) {
  const ids = contracts.map((c) => c.id);
  const out = new Map<string, DebtResult>();
  if (!ids.length) return out;
  const ledgers = await loadLedgers(db, ids);
  const periodDetailsAll = await db.paymentPeriod.findMany({ where: { contractId: { in: ids }, status: { notIn: ['NHAP', 'HUY'] } }, select: { id: true, contractId: true, periodNo: true, status: true, sentDate: true, paymentDueDate: true, paymentDueNote: true }, orderBy: { periodNo: 'asc' } });
  const jvIds = contracts.filter((c) => c.direction === 'NHAN_THAU').map((c) => c.id);
  const membersAll = jvIds.length ? await db.jvMember.findMany({ where: { contractId: { in: jvIds } }, include: { partner: { select: { id: true, name: true, isInternal: true } } }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }) : [];
  const partnerIds = [...new Set(contracts.flatMap((c) => [c.partyAId, c.partyBId]))];
  const partners = new Map((await prisma.partner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, isInternal: true, name: true } })).map((p) => [p.id, p]));
  const membersOf = new Map(contracts.map((c) => [c.id, membersAll.filter((m) => m.contractId === c.id).map((m) => ({ id: m.id, role: m.role, value: m.value, isInternal: m.partner.isInternal, partnerId: m.partner.id, name: m.partner.name }))]));
  const periodDetailsOf = new Map(contracts.map((c) => [c.id, periodDetailsAll.filter((p) => p.contractId === c.id)]));
  const weightsOf = await periodWeightsMany(db, contracts.map((c) => ({ contractId: c.id, members: membersOf.get(c.id)!, periodIds: periodDetailsOf.get(c.id)!.map((p) => p.id) })));
  for (const contract of contracts) {
    out.set(contract.id, debtOf(contract, config, at, {
      ledger: ledgers.get(contract.id)!, periodDetails: periodDetailsOf.get(contract.id)!, members: membersOf.get(contract.id)!,
      partyA: partners.get(contract.partyAId) ?? null, partyB: partners.get(contract.partyBId) ?? null, weights: weightsOf.get(contract.id)!,
    }));
  }
  return out;
}

interface DebtInputs {
  ledger: Ledger;
  periodDetails: { id: string; periodNo: number; status: string; sentDate: Date | null; paymentDueDate: Date | null; paymentDueNote: string | null }[];
  members: (JvMemberWeight & { partnerId: string; name: string })[];
  partyA: { name: string } | null;
  partyB: { isInternal: boolean; name: string } | null;
  weights: Map<string, ReturnType<typeof periodMemberWeights>>;
}

/** Tính công nợ của một hợp đồng từ dữ liệu đã nạp (không truy vấn). */
function debtOf(contract: DebtContract, config: CashflowConfig, at: Date, { ledger, periodDetails, members, partyA, partyB, weights }: DebtInputs) {
  const shareCtx = { direction: contract.direction, partyBIsInternal: partyB?.isInternal ?? false, members };

  // Hóa đơn điều chỉnh cộng vào công nợ của kỳ mà hóa đơn gốc gắn tới.
  const adjustmentOfPeriod = new Map<string, bigint>();
  for (const inv of ledger.invoices) {
    if (inv.kind === 'DIEU_CHINH' || !inv.paymentPeriodId) continue;
    const eff = ledger.effective.get(inv.id)!;
    if (!eff.live) continue;
    adjustmentOfPeriod.set(inv.paymentPeriodId, (adjustmentOfPeriod.get(inv.paymentPeriodId) ?? 0n) + (eff.total - inv.totalAmount));
  }

  /** Khoản đã trả đủ (hoặc thu thừa) không vào bảng tuổi nợ. */
  const aging = (remaining: bigint, due: Date | null): Pick<DebtItem, 'nhomTuoi' | 'soNgayQuaHan'> => {
    if (remaining <= 0n) return { nhomTuoi: 'DA_TRA_DU', soNgayQuaHan: null };
    const group = agingGroup(due, at, config.tuoiNoMocNgay);
    return { nhomTuoi: group.nhom, soNgayQuaHan: group.soNgayQuaHan };
  };
  const items: DebtItem[] = [];
  for (const p of periodDetails) {
    const value = ledger.periods.get(p.id)?.value;
    if (value === null || value === undefined) continue;
    const adjustment = adjustmentOfPeriod.get(p.id) ?? 0n;
    const paid = ledger.totals.periodPaid.get(p.id) ?? 0n;
    const remaining = value + adjustment - paid;
    const due = paymentDue({ manual: p.paymentDueDate, baseDate: p.sentDate, contractTermDays: contract.paymentTermDays, defaultTermDays: config.hanThanhToanNgay });
    items.push({
      loai: 'KY', id: p.id, nhan: `Kỳ thanh toán ${p.periodNo}${p.sentDate ? ` (gửi hồ sơ ${fmt(p.sentDate)})` : ' (chưa gửi hồ sơ)'}`,
      giaTri: value, dieuChinhHoaDon: adjustment, daThuChi: paid, conLai: remaining, conLai368: ownShare(remaining, shareCtx, weights.get(p.id)?.weights ?? null),
      hanThanhToan: due?.date ?? null, nguonHan: due?.source ?? null, ...aging(remaining, due?.date ?? null),
    });
  }
  const looseInvoices = ledger.invoices.filter((i) => i.kind !== 'DIEU_CHINH' && !i.paymentPeriodId && ledger.effective.get(i.id)!.live);
  for (const inv of looseInvoices) {
    const eff = ledger.effective.get(inv.id)!;
    const paid = ledger.totals.invoiceAllocated.get(inv.id) ?? 0n;
    const remaining = eff.total - paid;
    const due = paymentDue({ manual: null, baseDate: inv.date, contractTermDays: contract.paymentTermDays, defaultTermDays: config.hanThanhToanNgay });
    items.push({
      loai: 'HOA_DON', id: inv.id, nhan: `Hóa đơn ${inv.series} số ${inv.number} ngày ${fmt(inv.date)} (chưa gắn kỳ)`,
      giaTri: eff.total, dieuChinhHoaDon: eff.total - inv.totalAmount, daThuChi: paid, conLai: remaining, conLai368: ownShare(remaining, shareCtx, null),
      hanThanhToan: due?.date ?? null, nguonHan: due?.source ?? null, ...aging(remaining, due?.date ?? null),
    });
  }

  const sum = (pick: (i: DebtItem) => bigint) => items.reduce((total, i) => total + pick(i), 0n);
  const cash = ledger.liveEntries.reduce((total, e) => total + e.amount, 0n);
  const allocated = ledger.allocations.reduce((total, a) => total + a.amount, 0n);
  const prepaid = cash - allocated;
  const remaining = sum((i) => i.conLai);
  const remainingOwn = sum((i) => i.conLai368);
  const prepaidOwn = ownShare(prepaid, shareCtx, null);
  const overdue = items.filter((i) => i.conLai > 0n && i.soNgayQuaHan !== null && i.soNgayQuaHan > 0);
  const warnings: string[] = [];
  if (looseInvoices.length && periodDetails.length) warnings.push('Có hóa đơn chưa gắn kỳ thanh toán: đang tính là khoản nợ riêng. Nếu hóa đơn thuộc một kỳ đã có thì cần gắn vào kỳ để không tính trùng.');
  if (items.some((i) => i.conLai < 0n)) warnings.push('Có khoản thu (chi) nhiều hơn giá trị sau điều chỉnh hóa đơn: cần hoàn trả hoặc bù trừ.');
  return {
    hopDongId: contract.id,
    soHopDong: contract.number,
    duAnId: contract.projectId,
    loaiCongNo: contract.direction === 'NHAN_THAU' ? ('PHAI_THU' as const) : ('PHAI_TRA' as const),
    doiTac: contract.direction === 'NHAN_THAU' ? (partyA?.name ?? null) : (partyB?.name ?? null),
    laLienDanh: members.length > 0,
    ngay: at,
    soNgayThanhToan: contract.paymentTermDays ?? config.hanThanhToanNgay,
    nguonSoNgayThanhToan: contract.paymentTermDays === null ? ('MAC_DINH' as const) : ('HOP_DONG' as const),
    khoan: items,
    tong: { giaTri: sum((i) => i.giaTri + (i.loai === 'KY' ? i.dieuChinhHoaDon : 0n)), daThuChi: sum((i) => i.daThuChi), conLai: remaining, quaHan: overdue.reduce((t, i) => t + i.conLai, 0n), thuTruocChuaPhanBo: prepaid, congNoRong: remaining - prepaid },
    phan368: { conLai: remainingOwn, quaHan: overdue.reduce((t, i) => t + i.conLai368, 0n), thuTruocChuaPhanBo: prepaidOwn, congNoRong: remainingOwn - prepaidOwn },
    tuoiNo: agingTable(items, config.tuoiNoMocNgay),
    canhBao: warnings,
  };
}

type DebtResult = ReturnType<typeof debtOf>;
export type ContractDebt = DebtResult;
