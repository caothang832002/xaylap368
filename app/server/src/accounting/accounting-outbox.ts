// M15-1 (docs/51 mục M15.3, M15.4; FIN-01, INT-01): sinh chứng từ xuất sang kế toán từ chứng từ gốc — gọi TRONG CÙNG GIAO DỊCH với sự
// kiện gốc (như ghi sổ chi phí M12-6). Thiếu ánh xạ thì bản ghi vào LOI kèm danh sách lỗi, KHÔNG chặn nghiệp vụ gốc.
//
// Cách ghi (một cách cho mọi nguồn): máy tính NỘI DUNG LẼ RA PHẢI XUẤT theo trạng thái hiện tại của chứng từ gốc (null nếu chưa đủ điều
// kiện hoặc đã hủy), so với bản ghi còn hiệu lực của chứng từ đó rồi theo `planSync`:
// - chưa có → tạo (số lần thay đổi = lớn nhất đã dùng + 1); có rồi, nội dung như cũ → không làm gì;
// - nội dung đổi khi CHƯA xuất → thay tại chỗ (cùng khóa); khi ĐÃ xuất → bản cũ CAN_HUY, sinh bản mới số lần thay đổi + 1;
// - chứng từ gốc hết đủ điều kiện → đã xuất thì CAN_HUY (kế toán hủy bên mình), chưa xuất thì DA_HUY.
//
// Nguồn đã nối (việc M15-1): HOA_DON_RA (hóa đơn bán ra của M5 còn hiệu lực — chưa hủy, chưa bị thay thế), THU / CHI (thu chi của M5
// chưa hủy), HOA_DON_VAO (hóa đơn nhà cung cấp M9-4 đã duyệt trả), KY_THAU_PHU (kỳ thanh toán hợp đồng giao thầu đã chốt, M4).
// Việc M15-1b: CHI_NCC (chi trả nhà cung cấp M9-4 chưa hủy, kèm phân bổ vào hóa đơn), NHAP_KHO / XUAT_KHO (phiếu nhập, phiếu hoàn →
// nhập; phiếu xuất → xuất; đã ghi sổ, của KHO CÔNG TRÌNH — có dự án), CHI_PHI_GHI_TAY (bút toán ghi tay của sổ chi phí M12, kể cả bút
// toán đảo — sổ chỉ thêm nên bút toán đảo là chứng từ riêng, số âm).
// Việc M19-6b (docs/52 mục 4.6): BANG_LUONG — kỳ lương DA_CHOT / DA_CHI. Khóa nghiệp vụ = kỳ + lần thay đổi (như mọi nguồn). Hủy chốt
// thì chứng từ hết đủ điều kiện → đã xuất thì CAN_HUY, chưa xuất thì DA_HUY (bên kế toán chưa nhận gì); chốt lại sinh bản mới số lần thay
// đổi + 1. Quyết định (ghi theo docs/02): chứng từ lương KHÔNG thuộc dự án nên AccountingOutbox.projectId = null; lớp lọc phạm vi loại
// hàng null với người chỉ có vai trò theo dự án — chỉ người có phạm vi toàn công ty (kế toán công ty) thấy. Nội dung chỉ có số gộp theo
// thành phần lương và theo nơi chịu chi phí (dự án / đơn vị, lấy từ PayrollCostSplit), không có tên, số tài khoản từng người.
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { ACCOUNT_SETTING_KEY, accountDefaultsOf, ACTIVE_STATUSES, businessKey, planSync, resolveMappings, type ActiveRecord, type MappingKind, type MappingRow, type OutboxStatus, type SourceType, type VoucherContent } from './accounting-calc.js';

type Db = ScopedPrisma | PrismaService;
/** Loại chứng từ gốc gọi đồng bộ (một chứng từ thu chi sinh THU hoặc CHI theo chiều). */
export type AccountingDocKind = 'HOA_DON' | 'THU_CHI' | 'HOA_DON_NCC' | 'KY_THANH_TOAN' | 'CHI_NCC' | 'PHIEU_KHO' | 'CHI_PHI_GHI_TAY' | 'BANG_LUONG';

export interface ExpectedVoucher {
  type: SourceType;
  /** null: chứng từ không thuộc dự án (BANG_LUONG). */
  projectId: string | null;
  content: VoucherContent;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const money = (v: bigint | null | undefined) => (v ?? 0n).toString();

async function partnerRef(p: PrismaService, id: string) {
  const partner = await p.partner.findUnique({ where: { id }, select: { id: true, code: true, name: true } });
  return { doiTuong: partner ? { id: partner.id, ma: partner.code, ten: partner.name } : { id, ma: null, ten: null }, ref: { loai: 'DOI_TUONG' as MappingKind, maNoiBo: id, ten: partner?.name ?? id } };
}

async function projectRef(p: PrismaService, id: string) {
  const project = await p.project.findUnique({ where: { id }, select: { id: true, code: true, name: true } });
  return { congTrinh: project ? { id: project.id, ma: project.code, ten: project.name } : { id, ma: null, ten: null }, ref: { loai: 'CONG_TRINH' as MappingKind, maNoiBo: id, ten: project ? `${project.code} – ${project.name}` : id } };
}

// ---------------------------------------------------------------- Nội dung lẽ ra phải xuất của từng loại chứng từ gốc

async function invoiceExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const inv = await p.invoice.findUnique({ where: { id } });
  if (!inv) return { projectId: null, expected: null };
  // Chỉ hóa đơn bán ra (hợp đồng nhận thầu) còn hiệu lực. Hóa đơn bị thay thế: hóa đơn thay thế là chứng từ mới; bản cũ cần hủy bên kế toán.
  if (inv.direction !== 'BAN_RA' || inv.cancelledAt || inv.replacedById) return { projectId: inv.projectId, expected: null };
  const contract = await p.contract.findUnique({ where: { id: inv.contractId }, select: { number: true } });
  const original = inv.originalInvoiceId ? await p.invoice.findUnique({ where: { id: inv.originalInvoiceId }, select: { series: true, number: true } }) : null;
  const partner = await partnerRef(p, inv.partnerId);
  const project = await projectRef(p, inv.projectId);
  const kindText = inv.kind === 'GOC' ? 'Hóa đơn' : inv.kind === 'DIEU_CHINH' ? 'Hóa đơn điều chỉnh' : 'Hóa đơn thay thế';
  return {
    projectId: inv.projectId,
    expected: {
      type: 'HOA_DON_RA',
      projectId: inv.projectId,
      content: {
        loai: 'HOA_DON_RA',
        ngay: day(inv.date),
        so: `${inv.series}-${inv.number}`,
        dienGiai: `${kindText} ${inv.series} số ${inv.number}, hợp đồng ${contract?.number ?? ''}`.trim(),
        kyHieu: inv.series,
        soHoaDon: inv.number,
        loaiHoaDon: inv.kind,
        hoaDonGoc: original ? `${original.series}-${original.number}` : null,
        hopDong: contract?.number ?? null,
        doiTuong: partner.doiTuong,
        congTrinh: project.congTrinh,
        truocThue: money(inv.amountBeforeTax),
        thueSuatPhanVan: inv.vatRateBp,
        thue: money(inv.vatAmount),
        tong: money(inv.totalAmount),
        canAnhXa: [partner.ref, project.ref],
      },
    },
  };
}

async function cashExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const entry = await p.cashEntry.findUnique({ where: { id } });
  if (!entry) return { projectId: null, expected: null };
  if (entry.cancelledAt) return { projectId: entry.projectId, expected: null };
  const contract = await p.contract.findUnique({ where: { id: entry.contractId }, select: { number: true } });
  const partner = await partnerRef(p, entry.partnerId);
  const project = await projectRef(p, entry.projectId);
  const type: SourceType = entry.direction === 'THU' ? 'THU' : 'CHI';
  return {
    projectId: entry.projectId,
    expected: {
      type,
      projectId: entry.projectId,
      content: {
        loai: type,
        ngay: day(entry.date),
        so: entry.documentRef,
        dienGiai: `${type === 'THU' ? 'Thu' : 'Chi'} theo hợp đồng ${contract?.number ?? ''}${entry.note ? ` — ${entry.note}` : ''}`,
        hopDong: contract?.number ?? null,
        doiTuong: partner.doiTuong,
        congTrinh: project.congTrinh,
        soTien: money(entry.amount),
        canAnhXa: [partner.ref, project.ref],
      },
    },
  };
}

async function supplierInvoiceExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const inv = await p.supplierInvoice.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
  if (!inv) return { projectId: null, expected: null };
  if (inv.status !== 'DA_DUYET') return { projectId: inv.projectId, expected: null };
  const order = await p.purchaseOrder.findUnique({ where: { id: inv.purchaseOrderId }, select: { number: true } });
  const materials = new Map((await p.material.findMany({ where: { id: { in: [...new Set(inv.lines.map((l) => l.materialId))] } }, select: { id: true, code: true, name: true, unit: true } })).map((m) => [m.id, m]));
  const partner = await partnerRef(p, inv.supplierId);
  const project = await projectRef(p, inv.projectId);
  const materialRefs = [...materials.values()].map((m) => ({ loai: 'VAT_TU' as MappingKind, maNoiBo: m.id, ten: `${m.code} – ${m.name}` }));
  return {
    projectId: inv.projectId,
    expected: {
      type: 'HOA_DON_VAO',
      projectId: inv.projectId,
      content: {
        loai: 'HOA_DON_VAO',
        ngay: day(inv.date),
        so: `${inv.series}-${inv.number}`,
        dienGiai: `Hóa đơn ${inv.series} số ${inv.number} của nhà cung cấp, đơn mua ${order?.number ?? ''}`.trim(),
        kyHieu: inv.series,
        soHoaDon: inv.number,
        donMua: order?.number ?? null,
        doiTuong: partner.doiTuong,
        congTrinh: project.congTrinh,
        hanThanhToan: inv.dueDate ? day(inv.dueDate) : null,
        truocThue: money(inv.amountBeforeTax),
        thueSuatPhanVan: inv.vatRateBp,
        thue: money(inv.vatAmount),
        tong: money(inv.totalAmount),
        dong: inv.lines.map((l) => {
          const m = materials.get(l.materialId);
          return { vatTuId: l.materialId, maVatTu: m?.code ?? null, tenVatTu: m?.name ?? null, donVi: m?.unit ?? null, soLuong: l.quantity.toString(), donGia: money(l.unitPrice), thanhTien: money(l.lineTotal) };
        }),
        canAnhXa: [partner.ref, project.ref, ...materialRefs],
      },
    },
  };
}

interface FrozenPeriod {
  giaTriKy?: string;
  thue?: string;
  thueSuatPhanVan?: number | null;
  thuHoi?: { soTien: string }[];
  giuLai?: string;
  khauTruKhac?: string;
  deNghi?: string;
}

async function periodExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const period = await p.paymentPeriod.findUnique({ where: { id }, include: { contract: { select: { number: true, direction: true, partyBId: true } } } });
  if (!period) return { projectId: null, expected: null };
  // Chỉ kỳ của hợp đồng GIAO_THAU đã chốt (số liệu đã chụp lúc trình duyệt, không tính lại).
  if (period.contract.direction !== 'GIAO_THAU' || period.status !== 'DA_CHOT') return { projectId: period.projectId, expected: null };
  const s = (period.summarySnapshot ?? {}) as FrozenPeriod;
  const value = BigInt(s.giaTriKy ?? '0');
  const vat = BigInt(s.thue ?? '0');
  const recovery = (s.thuHoi ?? []).reduce((sum, r) => sum + BigInt(r.soTien), 0n);
  const partner = await partnerRef(p, period.contract.partyBId);
  const project = await projectRef(p, period.projectId);
  return {
    projectId: period.projectId,
    expected: {
      type: 'KY_THAU_PHU',
      projectId: period.projectId,
      content: {
        loai: 'KY_THAU_PHU',
        ngay: day(period.toDate),
        so: `${period.contract.number}/K${period.periodNo}`,
        dienGiai: `Kỳ thanh toán ${period.periodNo} (${day(period.fromDate)} – ${day(period.toDate)}), hợp đồng giao thầu ${period.contract.number}`,
        hopDong: period.contract.number,
        kyThu: period.periodNo,
        tuNgay: day(period.fromDate),
        denNgay: day(period.toDate),
        doiTuong: partner.doiTuong,
        congTrinh: project.congTrinh,
        giaTriKy: value.toString(),
        thueSuatPhanVan: s.thueSuatPhanVan ?? null,
        thue: vat.toString(),
        tong: (value + vat).toString(),
        thuHoiTamUng: recovery.toString(),
        giuLai: s.giuLai ?? '0',
        khauTruKhac: s.khauTruKhac ?? '0',
        deNghiThanhToan: s.deNghi ?? null,
        canAnhXa: [partner.ref, project.ref],
      },
    },
  };
}

async function supplierPaymentExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const pay = await p.supplierPayment.findUnique({ where: { id }, include: { allocations: { orderBy: { createdAt: 'asc' } } } });
  if (!pay) return { projectId: null, expected: null };
  if (pay.cancelledAt) return { projectId: pay.projectId, expected: null };
  const invoices = new Map((await p.supplierInvoice.findMany({ where: { id: { in: pay.allocations.map((a) => a.invoiceId) } }, select: { id: true, series: true, number: true } })).map((i) => [i.id, i]));
  const order = pay.purchaseOrderId ? await p.purchaseOrder.findUnique({ where: { id: pay.purchaseOrderId }, select: { number: true } }) : null;
  const partner = await partnerRef(p, pay.supplierId);
  const project = await projectRef(p, pay.projectId);
  const allocated = pay.allocations.reduce((sum, a) => sum + a.amount, 0n);
  return {
    projectId: pay.projectId,
    expected: {
      type: 'CHI_NCC',
      projectId: pay.projectId,
      content: {
        loai: 'CHI_NCC',
        ngay: day(pay.date),
        so: pay.documentRef,
        dienGiai: `Chi trả nhà cung cấp${order ? `, đơn mua ${order.number}` : ''}${pay.note ? ` — ${pay.note}` : ''}`,
        donMua: order?.number ?? null,
        doiTuong: partner.doiTuong,
        congTrinh: project.congTrinh,
        soTien: money(pay.amount),
        // Phân bổ vào hóa đơn (để kế toán trừ công nợ theo hóa đơn); phần chưa phân bổ là trả trước.
        hoaDon: pay.allocations.map((a) => ({ hoaDonId: a.invoiceId, soHoaDon: invoices.has(a.invoiceId) ? `${invoices.get(a.invoiceId)!.series}-${invoices.get(a.invoiceId)!.number}` : null, soTien: money(a.amount) })),
        traTruoc: money(pay.amount - allocated),
        canAnhXa: [partner.ref, project.ref],
      },
    },
  };
}

async function stockVoucherExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const v = await p.stockVoucher.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
  if (!v) return { projectId: null, expected: null };
  // Chỉ phiếu đã ghi sổ của kho công trình; điều chuyển, kiểm kê, điều chỉnh và kho công ty chưa xuất (chờ 368 xác nhận — docs/51 mục 9.9).
  const type: SourceType | null = v.kind === 'PHIEU_XUAT' ? 'XUAT_KHO' : v.kind === 'PHIEU_NHAP' || v.kind === 'PHIEU_HOAN' ? 'NHAP_KHO' : null;
  if (!type || !v.projectId || v.status !== 'DA_GHI_SO') return { projectId: v.projectId, expected: null };
  const warehouse = await p.warehouse.findUnique({ where: { id: v.warehouseId }, select: { id: true, code: true, name: true } });
  const materials = new Map((await p.material.findMany({ where: { id: { in: [...new Set(v.lines.map((l) => l.materialId))] } }, select: { id: true, code: true, name: true, unit: true } })).map((m) => [m.id, m]));
  const order = v.purchaseOrderId ? await p.purchaseOrder.findUnique({ where: { id: v.purchaseOrderId }, select: { number: true, supplierId: true } }) : null;
  const source = v.sourceVoucherId ? await p.stockVoucher.findUnique({ where: { id: v.sourceVoucherId }, select: { number: true } }) : null;
  const wbs = v.wbsNodeId ? await p.wbsNode.findUnique({ where: { id: v.wbsNodeId }, select: { code: true, name: true } }) : null;
  const partnerId = v.partnerId ?? order?.supplierId ?? null;
  const partner = partnerId ? await partnerRef(p, partnerId) : null;
  const project = await projectRef(p, v.projectId);
  const total = v.lines.reduce((sum, l) => sum + (l.value ?? 0n), 0n);
  const kindText = v.kind === 'PHIEU_XUAT' ? 'Phiếu xuất kho' : v.kind === 'PHIEU_HOAN' ? 'Phiếu hoàn kho' : 'Phiếu nhập kho';
  const refs: { loai: MappingKind; maNoiBo: string; ten: string }[] = [
    { loai: 'KHO', maNoiBo: v.warehouseId, ten: warehouse ? `${warehouse.code} – ${warehouse.name}` : v.warehouseId },
    project.ref,
    ...(partner ? [partner.ref] : []),
    ...[...materials.values()].map((m) => ({ loai: 'VAT_TU' as MappingKind, maNoiBo: m.id, ten: `${m.code} – ${m.name}` })),
  ];
  return {
    projectId: v.projectId,
    expected: {
      type,
      projectId: v.projectId,
      content: {
        loai: type,
        ngay: day(v.date),
        so: v.number,
        dienGiai: `${kindText} ${v.number}${order ? `, đơn mua ${order.number}` : ''}${source ? `, hoàn từ phiếu ${source.number}` : ''}${v.reason ? ` — ${v.reason}` : ''}`,
        loaiPhieu: v.kind,
        kho: warehouse ? { id: warehouse.id, ma: warehouse.code, ten: warehouse.name } : { id: v.warehouseId, ma: null, ten: null },
        congTrinh: project.congTrinh,
        doiTuong: partner?.doiTuong ?? null,
        donMua: order?.number ?? null,
        phieuGoc: source?.number ?? null,
        doiTuongXuat: v.issueTarget ?? null,
        hangMuc: wbs ? { ma: wbs.code, ten: wbs.name } : null,
        chungTuKem: v.documentRef ?? null,
        // Giá trị theo sổ kho lúc ghi sổ (giá nhập hoặc giá xuất bình quân của sổ kho), số nguyên đồng.
        tongGiaTri: total.toString(),
        dong: v.lines.map((l) => {
          const m = materials.get(l.materialId);
          return { vatTuId: l.materialId, maVatTu: m?.code ?? null, tenVatTu: m?.name ?? null, donVi: m?.unit ?? null, soLuong: l.quantity.toString(), donGia: l.unitCost === null ? null : money(l.unitCost), giaTri: l.value === null ? null : money(l.value) };
        }),
        canAnhXa: refs,
      },
    },
  };
}

async function manualCostExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const e = await p.costEntry.findUnique({ where: { id } });
  if (!e) return { projectId: null, expected: null };
  if (e.source !== 'NHAP_TAY') return { projectId: e.projectId, expected: null };
  const code = await p.costCode.findUnique({ where: { id: e.costCodeId }, select: { code: true, name: true } });
  const wbs = e.wbsNodeId ? await p.wbsNode.findUnique({ where: { id: e.wbsNodeId }, select: { code: true, name: true } }) : null;
  const project = await projectRef(p, e.projectId);
  const codeText = code ? `${code.code} – ${code.name}` : e.costCodeId;
  return {
    projectId: e.projectId,
    expected: {
      type: 'CHI_PHI_GHI_TAY',
      projectId: e.projectId,
      content: {
        loai: 'CHI_PHI_GHI_TAY',
        ngay: day(e.entryDate),
        so: e.reference ?? e.id,
        dienGiai: e.description,
        khoanMuc: code ? { ma: code.code, ten: code.name } : null,
        hangMuc: wbs ? { ma: wbs.code, ten: wbs.name } : null,
        congTrinh: project.congTrinh,
        soTien: money(e.amount),
        daoButToanId: e.reversesId,
        canAnhXa: [project.ref, ...(code ? [{ loai: 'KHOAN_MUC' as MappingKind, maNoiBo: code.code, ten: codeText }] : [])],
      },
    },
  };
}

async function payrollExpected(p: PrismaService, id: string): Promise<{ projectId: string | null; expected: ExpectedVoucher | null }> {
  const period = await p.payrollPeriod.findUnique({ where: { id }, select: { id: true, month: true, orgUnitId: true, status: true, round: true } });
  if (!period || (period.status !== 'DA_CHOT' && period.status !== 'DA_CHI')) return { projectId: null, expected: null };
  const [lines, items, splits, unit] = await Promise.all([
    p.payrollLine.findMany({ where: { periodId: id }, select: { grossIncome: true, totalDeduction: true, advanceDeduction: true, netPay: true, employerContribution: true } }),
    p.payrollLineItem.findMany({ where: { line: { periodId: id }, amount: { not: null } }, select: { amount: true, component: { select: { id: true, code: true, name: true, kind: true, seq: true } } } }),
    p.payrollCostSplit.findMany({ where: { periodId: id }, select: { projectId: true, orgUnitId: true, amount: true, timesheetWork: true } }),
    period.orgUnitId ? p.orgUnit.findUnique({ where: { id: period.orgUnitId }, select: { code: true, name: true } }) : null,
  ]);
  const month = period.month.toISOString().slice(0, 7);
  const lastDay = new Date(Date.UTC(period.month.getUTCFullYear(), period.month.getUTCMonth() + 1, 0));
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
  // Theo thành phần lương (xếp theo thứ tự tính, rồi mã); khoản bằng 0 vẫn giữ để kế toán đối chiếu đủ thành phần.
  const byComponent = new Map<string, { id: string; code: string; name: string; kind: string; seq: number; amount: bigint }>();
  for (const it of items) {
    const c = it.component;
    const cur = byComponent.get(c.id) ?? { id: c.id, code: c.code, name: c.name, kind: c.kind, seq: c.seq, amount: 0n };
    cur.amount += it.amount ?? 0n;
    byComponent.set(c.id, cur);
  }
  const components = [...byComponent.values()].sort((a, b) => a.seq - b.seq || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  // Theo nơi chịu chi phí (cộng các phần đã làm tròn của PayrollCostSplit — không làm tròn lại).
  const byTarget = new Map<string, { projectId: string | null; orgUnitId: string | null; amount: bigint; sheet: bigint }>();
  for (const s of splits) {
    const key = s.projectId ? `DA:${s.projectId}` : `DV:${s.orgUnitId ?? ''}`;
    const cur = byTarget.get(key) ?? { projectId: s.projectId, orgUnitId: s.projectId ? null : s.orgUnitId, amount: 0n, sheet: 0n };
    cur.amount += s.amount;
    if (s.timesheetWork) cur.sheet += s.amount;
    byTarget.set(key, cur);
  }
  const targets = [...byTarget.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, t]) => t);
  const projectIds = [...new Set(targets.map((t) => t.projectId).filter((x): x is string => Boolean(x)))];
  const unitIds = [...new Set(targets.map((t) => t.orgUnitId).filter((x): x is string => Boolean(x)))];
  const [projects, units] = await Promise.all([
    projectIds.length ? p.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true, name: true } }) : [],
    unitIds.length ? p.orgUnit.findMany({ where: { id: { in: unitIds } }, select: { id: true, code: true, name: true } }) : [],
  ]);
  const projectOf = new Map(projects.map((x) => [x.id, x]));
  const unitOf = new Map(units.map((x) => [x.id, x]));
  const refs: { loai: MappingKind; maNoiBo: string; ten: string }[] = [
    ...components.map((c) => ({ loai: 'THANH_PHAN_LUONG' as MappingKind, maNoiBo: c.code, ten: `${c.code} – ${c.name}` })),
    ...projectIds.map((pid) => ({ loai: 'CONG_TRINH' as MappingKind, maNoiBo: pid, ten: projectOf.has(pid) ? `${projectOf.get(pid)!.code} – ${projectOf.get(pid)!.name}` : pid })),
    ...unitIds.map((uid) => ({ loai: 'DON_VI' as MappingKind, maNoiBo: uid, ten: unitOf.has(uid) ? `${unitOf.get(uid)!.code} – ${unitOf.get(uid)!.name}` : uid })),
  ];
  const gross = sum(lines.map((l) => l.grossIncome));
  const employer = sum(lines.map((l) => l.employerContribution));
  const scopeText = unit ? `đơn vị ${unit.code} – ${unit.name}` : 'toàn công ty';
  return {
    projectId: null,
    expected: {
      type: 'BANG_LUONG',
      projectId: null,
      content: {
        loai: 'BANG_LUONG',
        ngay: day(lastDay),
        so: `BL-${month}${unit ? `-${unit.code}` : ''}`,
        dienGiai: `Bảng lương tháng ${Number(month.slice(5, 7))}/${month.slice(0, 4)}, ${scopeText}, chốt lần ${period.round}`,
        kyLuong: { thang: month, donVi: unit ? { id: period.orgUnitId, ma: unit.code, ten: unit.name } : null, lanChot: period.round },
        soNguoi: lines.length,
        tongThuNhap: gross.toString(),
        tongKhauTru: sum(lines.map((l) => l.totalDeduction)).toString(),
        tongTruTamUng: sum(lines.map((l) => l.advanceDeduction)).toString(),
        tongThucLinh: sum(lines.map((l) => l.netPay)).toString(),
        tongCongTyDong: employer.toString(),
        // Tổng chi phí lương của kỳ = thu nhập + phần công ty đóng (bằng tổng các phần phân bổ).
        tong: (gross + employer).toString(),
        thanhPhan: components.map((c) => ({ thanhPhanId: c.id, ma: c.code, ten: c.name, loai: c.kind, soTien: c.amount.toString() })),
        phanBo: targets.map((t) => {
          const pr = t.projectId ? projectOf.get(t.projectId) : null;
          const un = t.orgUnitId ? unitOf.get(t.orgUnitId) : null;
          return {
            duAn: t.projectId ? { id: t.projectId, ma: pr?.code ?? null, ten: pr?.name ?? null } : null,
            donVi: !t.projectId && t.orgUnitId ? { id: t.orgUnitId, ma: un?.code ?? null, ten: un?.name ?? null } : null,
            soTien: t.amount.toString(),
            // Phần của người có công từ thẻ chấm công M13 (sổ chi phí quản trị đã ghi theo đơn giá nội bộ; kế toán vẫn hạch toán lương thực trả).
            trongDoCoTheChamCong: t.sheet.toString(),
          };
        }),
        canAnhXa: refs,
      },
    },
  };
}

/** Nội dung lẽ ra phải xuất của chứng từ gốc (null nếu chưa đủ điều kiện, đã hủy hoặc không phải loại xuất sang kế toán). */
export async function expectedVoucher(db: Db, kind: AccountingDocKind, id: string) {
  const p = db as PrismaService;
  switch (kind) {
    case 'HOA_DON':
      return invoiceExpected(p, id);
    case 'THU_CHI':
      return cashExpected(p, id);
    case 'HOA_DON_NCC':
      return supplierInvoiceExpected(p, id);
    case 'KY_THANH_TOAN':
      return periodExpected(p, id);
    case 'CHI_NCC':
      return supplierPaymentExpected(p, id);
    case 'PHIEU_KHO':
      return stockVoucherExpected(p, id);
    case 'CHI_PHI_GHI_TAY':
      return manualCostExpected(p, id);
    case 'BANG_LUONG':
      return payrollExpected(p, id);
  }
}

/** Nguồn có thể có bản ghi của một chứng từ gốc (thu chi: THU hoặc CHI; hóa đơn: chỉ bán ra). */
export const SOURCES_OF: Record<AccountingDocKind, SourceType[]> = { HOA_DON: ['HOA_DON_RA'], THU_CHI: ['THU', 'CHI'], HOA_DON_NCC: ['HOA_DON_VAO'], KY_THANH_TOAN: ['KY_THAU_PHU'], CHI_NCC: ['CHI_NCC'], PHIEU_KHO: ['NHAP_KHO', 'XUAT_KHO'], CHI_PHI_GHI_TAY: ['CHI_PHI_GHI_TAY'], BANG_LUONG: ['BANG_LUONG'] };

export async function loadMappingContext(db: Db) {
  const p = db as PrismaService;
  const rows = (await p.accountingMapping.findMany({ select: { kind: true, internalId: true, externalCode: true, externalName: true, effectiveFrom: true } })) as MappingRow[];
  const setting = await p.appSetting.findUnique({ where: { key: ACCOUNT_SETTING_KEY } });
  return { rows, accounts: accountDefaultsOf(setting?.value) };
}

/**
 * Đồng bộ hộp thư đi với trạng thái hiện tại của một chứng từ gốc. Gọi trong cùng giao dịch với sự kiện gốc (client của người thao
 * tác — bản ghi thuộc dự án của chứng từ). Trả về kế hoạch đã làm (để kiểm thử, nhật ký).
 */
export async function syncAccountingDocument(db: Db, kind: AccountingDocKind, id: string, userId: string | null) {
  const p = db as PrismaService;
  const { projectId, expected } = await expectedVoucher(db, kind, id);
  const types = SOURCES_OF[kind];
  const existing = await p.accountingOutbox.findMany({ where: { sourceType: { in: types }, sourceId: id }, select: { id: true, status: true, revision: true, content: true }, orderBy: { revision: 'desc' } });
  const active = (existing.find((r) => (ACTIVE_STATUSES as readonly string[]).includes(r.status)) ?? null) as ActiveRecord | null;
  const maxRevision = existing.reduce((m, r) => Math.max(m, r.revision), 0);
  const plan = planSync(active, maxRevision, expected?.content ?? null);
  if (plan.kind === 'NONE') return plan;
  const now = new Date();
  const markCancel = async (recordId: string, status: 'CAN_HUY' | 'DA_HUY') => {
    await p.accountingOutbox.update({ where: { id: recordId }, data: status === 'CAN_HUY' ? { status, cancelRequestedAt: now } : { status, cancelledAt: now, cancelledById: userId } });
  };
  if (plan.kind === 'CANCEL') {
    await markCancel(plan.id, plan.status);
    return plan;
  }
  const exp = expected!;
  const { rows, accounts } = await loadMappingContext(db);
  const { mapped, errors } = resolveMappings(exp.content, rows, accounts);
  const status: OutboxStatus = errors.length ? 'LOI' : 'CHO_XUAT';
  const fields = { voucherDate: new Date(`${exp.content.ngay}T00:00:00.000Z`), voucherNo: exp.content.so, content: exp.content as object, mapped: mapped as object, errors, status };
  if (plan.kind === 'UPDATE') {
    await p.accountingOutbox.update({ where: { id: plan.id }, data: { ...fields, sourceType: exp.type } });
    return plan;
  }
  if (plan.kind === 'REPLACE') await markCancel(plan.cancelId, 'CAN_HUY');
  await p.accountingOutbox.create({ data: { projectId: projectId ?? exp.projectId, sourceType: exp.type, sourceId: id, revision: plan.revision, businessKey: businessKey(exp.type, id, plan.revision), ...fields, createdById: userId } });
  return plan;
}

/**
 * "Kiểm lại": tra lại ánh xạ cho các bản ghi CHƯA xuất (CHO_XUAT, LOI) — sau khi bổ sung ánh xạ, bản ghi đủ mã về CHO_XUAT. Bản ghi đã
 * xuất giữ nguyên mã đã gửi đi. Trả về số bản ghi đổi trạng thái lỗi → chờ xuất và ngược lại.
 */
export async function recheckOutbox(db: Db, where: { ids?: string[]; projectId?: string } = {}) {
  const p = db as PrismaService;
  const { rows, accounts } = await loadMappingContext(db);
  const records = await p.accountingOutbox.findMany({ where: { status: { in: ['CHO_XUAT', 'LOI'] }, ...(where.ids ? { id: { in: where.ids } } : {}), ...(where.projectId ? { projectId: where.projectId } : {}) } });
  let fixed = 0;
  let broken = 0;
  for (const r of records) {
    const { mapped, errors } = resolveMappings(r.content as unknown as VoucherContent, rows, accounts);
    const status: OutboxStatus = errors.length ? 'LOI' : 'CHO_XUAT';
    if (status !== r.status) (status === 'CHO_XUAT' ? fixed++ : broken++);
    await p.accountingOutbox.updateMany({ where: { id: r.id, status: { in: ['CHO_XUAT', 'LOI'] } }, data: { mapped: mapped as object, errors, status } });
  }
  return { soBanGhi: records.length, hetLoi: fixed, moiLoi: broken };
}
