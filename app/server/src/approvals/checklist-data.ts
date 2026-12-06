// M32-2c (docs/67 mục 3.1, 6.2; docs/51 ghi chú 9.25 điểm 6; IAM-02): số liệu đọc sẵn cho một mục việc kiểm có `lienKet` của nhánh duyệt
// song song. Người duyệt nhánh thấy ngay "công nợ nhà cung cấp", "dư tạm ứng", "hóa đơn gắn chứng từ", "bộ hồ sơ kỳ" trong hộp duyệt,
// không phải mở trang khác. Mỗi số lấy từ đúng hàm gốc của phân hệ (M9-4 `supplierLedgers` + `supplierDebt`, M1 tạm ứng, M5 hóa đơn,
// M4-3 `loadPeriodDossier`), không tính lại theo cách khác.
// Che tiền: chỉ hiện số tiền khi người hỏi xem được tiền của chứng từ đang duyệt (`canSeeAmount`, như hộp Chờ tôi duyệt) VÀ có quyền
// xem tiền của phân hệ nguồn số liệu (công nợ, hóa đơn nhà cung cấp: CONG_NO_NCC_XEM; hóa đơn ra/vào của hợp đồng: DONG_TIEN_XEM;
// tạm ứng: DONG_TIEN_XEM với hợp đồng nhận thầu, XEM_DON_GIA_GIAO_THAU với hợp đồng giao thầu). Thiếu quyền thì dòng tiền trả `null`.
// Người hỏi phải thuộc nhánh đang chờ (kiểm ở approvals.controller.ts), nên đọc bằng prisma không lọc phạm vi — người duyệt thay theo ủy
// quyền có thể không thuộc dự án.
import { can, type UserContext } from '../access/user-context.js';
import type { Permission } from '../access/permissions.js';
import { cashflowConfig } from '../cashflow/debt-queries.js';
import { today } from '../contracts/versioning.js';
import { sumMoney } from '../money/money.js';
import { loadPeriodDossier } from '../payments/payment-dossier.controller.js';
import { periodOr404 } from '../payments/payments.controller.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { supplierDebt } from '../purchasing/supplier-calc.js';
import { supplierLedgers } from '../purchasing/supplier-queries.js';
import type { ChecklistLink } from './approval-calc.js';
import { canSeeAmount } from './approval-service.js';

/** Một dòng của khối số liệu: `tien` là số đồng dạng chuỗi (null = không có quyền xem), hoặc `chu` là chữ. */
export interface ChecklistDataLine {
  nhan: string;
  tien?: string | null;
  chu?: string;
  /** Dòng cần chú ý (còn nợ quá hạn, thiếu hồ sơ…): giao diện tô màu cảnh báo. */
  canhBao?: boolean;
}

export interface ChecklistData {
  lienKet: ChecklistLink;
  tieuDe: string;
  /** false: loại chứng từ này không có số liệu đó (ví dụ đơn mua không gắn hợp đồng nên không có dư tạm ứng). */
  apDung: boolean;
  ghiChu: string | null;
  /** true khi có ít nhất một dòng tiền bị che vì thiếu quyền. */
  biChe: boolean;
  dong: ChecklistDataLine[];
}

export const CHECKLIST_LINK_TITLES: Record<ChecklistLink, string> = {
  CONG_NO_NCC: 'Công nợ nhà cung cấp',
  TAM_UNG_HOP_DONG: 'Dư tạm ứng của hợp đồng',
  HOA_DON: 'Hóa đơn gắn chứng từ',
  HO_SO_THANH_TOAN: 'Bộ hồ sơ thanh toán của kỳ',
};

const SUPPLIER_INVOICE_STATUS: Record<string, string> = { GIU_LAI: 'bị giữ lại', CHO_DUYET: 'chờ duyệt trả', DA_DUYET: 'đã duyệt trả', HUY: 'đã hủy' };

/** Phiên duyệt rút gọn: đủ để tìm chứng từ gốc. */
export interface ChecklistRequest {
  docType: string;
  docId: string;
  projectId: string | null;
  contractId: string | null;
}

function dateText(d: Date): string {
  const iso = d.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Hàm thuần: dựng dòng tiền theo quyền (null khi bị che). */
export function moneyLine(nhan: string, amount: bigint, visible: boolean, canhBao = false): ChecklistDataLine {
  return { nhan, tien: visible ? amount.toString() : null, ...(canhBao ? { canhBao } : {}) };
}

function result(lienKet: ChecklistLink, dong: ChecklistDataLine[], ghiChu: string | null = null): ChecklistData {
  return { lienKet, tieuDe: CHECKLIST_LINK_TITLES[lienKet], apDung: true, ghiChu, biChe: dong.some((d) => d.tien === null), dong };
}

function notApplicable(lienKet: ChecklistLink, ghiChu: string): ChecklistData {
  return { lienKet, tieuDe: CHECKLIST_LINK_TITLES[lienKet], apDung: false, ghiChu, biChe: false, dong: [] };
}

/** Đơn mua và nhà cung cấp gắn với chứng từ (đơn mua, hóa đơn nhà cung cấp chờ duyệt trả); loại khác: null. */
async function purchaseOrderOf(db: ScopedPrisma, r: ChecklistRequest) {
  if (r.docType === 'DON_MUA') return db.purchaseOrder.findUnique({ where: { id: r.docId }, select: { id: true, number: true, projectId: true, supplierId: true, total: true } });
  if (r.docType === 'HOA_DON_NCC_TRA') {
    const invoice = await db.supplierInvoice.findUnique({ where: { id: r.docId }, select: { purchaseOrderId: true } });
    return invoice ? db.purchaseOrder.findUnique({ where: { id: invoice.purchaseOrderId }, select: { id: true, number: true, projectId: true, supplierId: true, total: true } }) : null;
  }
  return null;
}

async function supplierDebtData(prisma: PrismaService, db: ScopedPrisma, me: UserContext, r: ChecklistRequest): Promise<ChecklistData> {
  const order = await purchaseOrderOf(db, r);
  if (!order) return notApplicable('CONG_NO_NCC', 'Chứng từ này không gắn nhà cung cấp nên không có công nợ nhà cung cấp.');
  const visible = canSeeAmount(me, r.docType, r.projectId) && can(me, 'CONG_NO_NCC_XEM', order.projectId);
  const supplier = await db.partner.findUnique({ where: { id: order.supplierId }, select: { name: true } });
  const ledger = (await supplierLedgers(db, [order.projectId])).get(order.supplierId);
  const config = await cashflowConfig(prisma);
  const debt = supplierDebt({ receivedValue: ledger?.receivedValue ?? 0n, invoices: ledger?.invoices ?? [], paid: ledger?.paid ?? 0n, allocated: ledger?.allocated ?? 0n, today: today(), agingEdges: config.tuoiNoMocNgay });
  const overdue = Object.entries(debt.tuoiNo).filter(([k]) => k !== 'CHUA_CO_HAN' && k !== 'CHUA_DEN_HAN').reduce((a, [, v]) => a + v, 0n);
  return result(
    'CONG_NO_NCC',
    [
      { nhan: 'Nhà cung cấp', chu: supplier?.name ?? '' },
      moneyLine('Hàng đã nhập kho (giá đơn mua, chưa thuế)', debt.hangDaNhap, visible),
      moneyLine('Hóa đơn được duyệt trả', debt.hoaDonDuocDuyetTra, visible),
      moneyLine('Hóa đơn chờ duyệt trả', debt.hoaDonChoDuyet, visible),
      moneyLine('Hóa đơn bị giữ lại', debt.hoaDonGiuLai, visible),
      moneyLine('Đã chi', debt.daChi, visible),
      moneyLine('Trả trước chưa phân bổ vào hóa đơn', debt.traTruoc, visible),
      moneyLine('Còn phải trả', debt.conPhaiTra, visible),
      moneyLine('Còn phải trả đã quá hạn', overdue, visible, overdue > 0n),
      moneyLine('Hàng về chưa có hóa đơn (chưa thuế)', debt.hangVeChuaHoaDon, visible),
    ],
    'Công nợ của nhà cung cấp này trong dự án của chứng từ, tính như trang Công nợ nhà cung cấp (M9-4).',
  );
}

async function contractIdOf(db: ScopedPrisma, r: ChecklistRequest): Promise<string | null> {
  if (r.docType === 'KY_THANH_TOAN') return (await db.paymentPeriod.findUnique({ where: { id: r.docId }, select: { contractId: true } }))?.contractId ?? r.contractId;
  return r.contractId;
}

async function advanceData(db: ScopedPrisma, me: UserContext, r: ChecklistRequest): Promise<ChecklistData> {
  const contractId = await contractIdOf(db, r);
  const contract = contractId ? await db.contract.findUnique({ where: { id: contractId }, select: { id: true, number: true, projectId: true, direction: true } }) : null;
  if (!contract) return notApplicable('TAM_UNG_HOP_DONG', 'Chứng từ này không gắn hợp đồng nên không có dư tạm ứng.');
  const sourcePerm: Permission = contract.direction === 'GIAO_THAU' ? 'XEM_DON_GIA_GIAO_THAU' : 'DONG_TIEN_XEM';
  const visible = canSeeAmount(me, r.docType, r.projectId) && can(me, sourcePerm, contract.projectId);
  const advances = await db.advance.findMany({ where: { contractId: contract.id }, include: { disbursements: { select: { amount: true, status: true } }, recoveries: { select: { amount: true } } } });
  const agreed = sumMoney(advances.map((a) => a.agreedAmount));
  const disbursed = sumMoney(advances.flatMap((a) => a.disbursements.filter((d) => d.status === 'DA_DUYET').map((d) => d.amount)));
  const pending = sumMoney(advances.flatMap((a) => a.disbursements.filter((d) => d.status === 'CHO_DUYET').map((d) => d.amount)));
  const recovered = sumMoney(advances.flatMap((a) => a.recoveries.map((x) => x.amount)));
  const balance = disbursed - recovered;
  return result(
    'TAM_UNG_HOP_DONG',
    [
      { nhan: 'Hợp đồng', chu: contract.number },
      { nhan: 'Số khoản tạm ứng', chu: String(advances.length) },
      moneyLine('Giá trị tạm ứng theo hợp đồng', agreed, visible),
      moneyLine('Đã cấp (đã duyệt)', disbursed, visible),
      moneyLine('Đang chờ duyệt cấp', pending, visible),
      moneyLine('Đã thu hồi', recovered, visible),
      moneyLine('Dư tạm ứng chưa thu hồi', balance, visible, balance > 0n),
    ],
    advances.length === 0 ? 'Hợp đồng chưa có khoản tạm ứng nào.' : 'Dư tạm ứng = đã cấp (đã duyệt) − đã thu hồi, như trang Tạm ứng của hợp đồng.',
  );
}

async function invoiceData(db: ScopedPrisma, me: UserContext, r: ChecklistRequest): Promise<ChecklistData> {
  const order = await purchaseOrderOf(db, r);
  if (order) {
    const visible = canSeeAmount(me, r.docType, r.projectId) && can(me, 'CONG_NO_NCC_XEM', order.projectId);
    const invoices = await db.supplierInvoice.findMany({ where: { purchaseOrderId: order.id }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], select: { id: true, number: true, series: true, date: true, status: true, totalAmount: true } });
    const live = invoices.filter((i) => i.status !== 'HUY');
    return result(
      'HOA_DON',
      [
        { nhan: 'Đơn mua', chu: order.number },
        moneyLine('Giá trị đơn mua (sau thuế)', order.total, visible),
        ...invoices.map((i) => moneyLine(`Hóa đơn ${i.series}-${i.number} ngày ${dateText(i.date)} (${SUPPLIER_INVOICE_STATUS[i.status] ?? i.status})${i.id === r.docId ? ' — hóa đơn đang duyệt' : ''}`, i.totalAmount, visible, i.status === 'GIU_LAI')),
        moneyLine('Tổng hóa đơn còn hiệu lực', sumMoney(live.map((i) => i.totalAmount)), visible),
      ],
      invoices.length === 0 ? 'Đơn mua chưa có hóa đơn nhà cung cấp nào.' : null,
    );
  }
  if (r.docType === 'KY_THANH_TOAN') {
    const period = await db.paymentPeriod.findUnique({ where: { id: r.docId }, select: { id: true, periodNo: true, projectId: true } });
    if (!period) return notApplicable('HOA_DON', 'Không tìm thấy kỳ thanh toán.');
    const visible = canSeeAmount(me, r.docType, r.projectId) && can(me, 'DONG_TIEN_XEM', period.projectId);
    const invoices = await db.invoice.findMany({ where: { paymentPeriodId: period.id, cancelledAt: null }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], select: { number: true, series: true, date: true, direction: true, totalAmount: true } });
    return result(
      'HOA_DON',
      [
        { nhan: 'Kỳ thanh toán', chu: `Kỳ ${period.periodNo}` },
        ...invoices.map((i) => moneyLine(`Hóa đơn ${i.direction === 'BAN_RA' ? 'bán ra' : 'mua vào'} ${i.series}-${i.number} ngày ${dateText(i.date)}`, i.totalAmount, visible)),
        moneyLine('Tổng hóa đơn gắn kỳ', sumMoney(invoices.map((i) => i.totalAmount)), visible),
      ],
      invoices.length === 0 ? 'Chưa có hóa đơn nào gắn với kỳ này.' : null,
    );
  }
  return notApplicable('HOA_DON', 'Loại chứng từ này chưa có hóa đơn gắn kèm trong phần mềm.');
}

async function paymentDossierData(prisma: PrismaService, db: ScopedPrisma, r: ChecklistRequest): Promise<ChecklistData> {
  if (r.docType !== 'KY_THANH_TOAN') return notApplicable('HO_SO_THANH_TOAN', 'Chỉ kỳ thanh toán mới có bộ hồ sơ thanh toán.');
  const dossier = await loadPeriodDossier(prisma, db, await periodOr404(db, r.docId));
  return result(
    'HO_SO_THANH_TOAN',
    [
      { nhan: 'Tình trạng', chu: dossier.du ? `Đủ (${dossier.taiLieu.length} tài liệu)` : `Thiếu ${dossier.thieu.length}/${dossier.taiLieu.length} tài liệu bắt buộc`, ...(dossier.du ? {} : { canhBao: true }) },
      ...dossier.thieu.map((ten) => ({ nhan: 'Còn thiếu', chu: ten, canhBao: true })),
    ],
    dossier.ghiChuPhapLy,
  );
}

/** Số liệu đọc sẵn cho mã `lienKet` của chứng từ trong phiên duyệt `r`. */
export async function checklistData(prisma: PrismaService, me: UserContext, r: ChecklistRequest, lienKet: ChecklistLink): Promise<ChecklistData> {
  const db = prisma as unknown as ScopedPrisma;
  switch (lienKet) {
    case 'CONG_NO_NCC':
      return supplierDebtData(prisma, db, me, r);
    case 'TAM_UNG_HOP_DONG':
      return advanceData(db, me, r);
    case 'HOA_DON':
      return invoiceData(db, me, r);
    case 'HO_SO_THANH_TOAN':
      return paymentDossierData(prisma, db, r);
  }
}
