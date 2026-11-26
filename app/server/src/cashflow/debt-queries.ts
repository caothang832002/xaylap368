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
import { loadLedger } from './cashflow-queries.js';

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
  const result = new Map<string, ReturnType<typeof periodMemberWeights>>();
  if (!members.length || !periodIds.length) return result;
  const periods = await db.paymentPeriod.findMany({ where: { id: { in: [...periodIds] }, contractId }, select: { id: true, contractVersionId: true, lines: { select: { boqLineKey: true, amount: true } } } });
  const versionIds = [...new Set(periods.map((p) => p.contractVersionId).filter((v): v is string => Boolean(v)))];
  const scope = versionIds.length ? await db.jvScopeItem.findMany({ where: { versionId: { in: versionIds } } }) : [];
  const boq = versionIds.length ? await db.boqLine.findMany({ where: { versionId: { in: versionIds } }, select: { versionId: true, lineKey: true, wbsNodeId: true } }) : [];
  for (const p of periods) {
    const wbsOf = new Map(boq.filter((b) => b.versionId === p.contractVersionId).map((b) => [b.lineKey, b.wbsNodeId]));
    result.set(p.id, periodMemberWeights(p.lines.map((l) => ({ lineKey: l.boqLineKey, wbsNodeId: wbsOf.get(l.boqLineKey) ?? null, amount: l.amount })), scope.filter((s) => s.versionId === p.contractVersionId), members));
  }
  return result;
}

const fmt = (iso: Date) => iso.toISOString().slice(0, 10).split('-').reverse().join('/');

/**
 * Công nợ của một hợp đồng tại ngày `at`: phải thu bên giao thầu (hợp đồng nhận thầu) hoặc phải trả thầu phụ (giao thầu).
 * Khoản nợ gồm: (1) mỗi kỳ thanh toán đã trình duyệt trở đi, chưa hủy; (2) mỗi hóa đơn còn hiệu lực CHƯA gắn với kỳ nào.
 */
export async function contractDebt(db: ScopedPrisma, prisma: PrismaService, contract: DebtContract, config: CashflowConfig, at: Date) {
  const ledger = await loadLedger(db, contract.id);
  const periodDetails = await db.paymentPeriod.findMany({ where: { contractId: contract.id, status: { notIn: ['NHAP', 'HUY'] } }, select: { id: true, periodNo: true, status: true, sentDate: true, paymentDueDate: true, paymentDueNote: true }, orderBy: { periodNo: 'asc' } });
  const members = contract.direction === 'NHAN_THAU' ? await jvMembersOf(db, contract.id) : [];
  const partyB = await prisma.partner.findUnique({ where: { id: contract.partyBId }, select: { isInternal: true, name: true } });
  const partyA = await prisma.partner.findUnique({ where: { id: contract.partyAId }, select: { name: true } });
  const shareCtx = { direction: contract.direction, partyBIsInternal: partyB?.isInternal ?? false, members };
  const weights = await periodWeights(db, contract.id, members, periodDetails.map((p) => p.id));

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

export type ContractDebt = Awaited<ReturnType<typeof contractDebt>>;
