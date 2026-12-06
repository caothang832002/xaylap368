// M9-1 (docs/45): truy vấn và khung nhìn dùng chung của phân hệ kho. Mọi truy vấn nhận client đã gắn lớp lọc phạm vi dự án.
// Che giá (docs/45 mục 4, bài kiểm thử 8): đơn giá, giá trị, giá bình quân chỉ trả cho người có quyền KHO_XEM_GIA ở dự án của
// kho (kho công ty: vai trò toàn công ty). Việc che làm Ở ĐÂY, cho cả API và tệp Excel — mọi đường ra của phân hệ kho đi qua
// các hàm ...View() bên dưới, không dựa vào giao diện ẩn đi.
import { quantityToLength } from './steel-calc.js';
import { NotFoundException } from '@nestjs/common';
import type { Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';
import { requirePermission } from '../common/guards.js';
import { zUuid } from '../common/validation.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { averageCost, stockKey, sumBalances, type Balance } from './stock-calc.js';

/** Decimal(20,4) của CSDL → số nguyên × 10.000. */
export const scaled = (quantity: { toFixed(digits: number): string } | null | undefined): bigint => (quantity ? (parseQuantity(quantity.toFixed(4)) ?? 0n) : 0n);

export type WarehouseRow = NonNullable<Awaited<ReturnType<ScopedPrisma['warehouse']['findUnique']>>>;

/** Kho người gọi thấy được (404 nếu ngoài phạm vi) và có quyền `permission` ở dự án của kho. */
export async function stockWarehouse(scoped: ScopedPrisma, me: UserContext, id: string, permission: Permission): Promise<WarehouseRow> {
  const warehouse = zUuid.safeParse(id).success ? await scoped.warehouse.findUnique({ where: { id } }) : null;
  if (!warehouse) throw new NotFoundException('Không tìm thấy kho.');
  requirePermission(me, permission, warehouse.projectId);
  return warehouse;
}

export function canSeeStockPrice(me: UserContext, projectId: string | null): boolean {
  return can(me, 'KHO_XEM_GIA', projectId);
}

/** Số dư hiện tại theo stockKey(kho, vật tư) của các kho. */
export async function loadBalances(db: ScopedPrisma, warehouseIds: readonly string[], materialIds?: readonly string[]): Promise<Map<string, Balance>> {
  if (!warehouseIds.length) return new Map();
  const groups = await db.stockEntry.groupBy({
    by: ['warehouseId', 'materialId'],
    where: { warehouseId: { in: [...warehouseIds] }, ...(materialIds ? { materialId: { in: [...materialIds] } } : {}) },
    _sum: { quantity: true, value: true },
  });
  return sumBalances(groups.map((g) => ({ key: stockKey(g.warehouseId, g.materialId), quantity: scaled(g._sum.quantity), value: g._sum.value ?? 0n })));
}

export interface MaterialInfo {
  id: string;
  code: string;
  name: string;
  unit: string;
  group: string | null;
  active: boolean;
  conformityRequired: boolean;
  /** M32-12: đơn trọng kg/m (thép quy đổi); null = không nhập theo mét dài. */
  unitWeightKgPerM?: { toFixed(d: number): string } | null;
}

export async function materialsById(db: ScopedPrisma, ids: readonly string[]): Promise<Map<string, MaterialInfo>> {
  const rows = ids.length ? await db.material.findMany({ where: { id: { in: [...new Set(ids)] } } }) : [];
  return new Map(rows.map((m) => [m.id, m]));
}

export function materialView(m: { id: string; code: string; name: string; unit: string; group: string | null; altUnit: string | null; altFactor: { toFixed(d: number): string } | null; active: boolean; conformityRequired?: boolean; diameterMm?: number | null; unitWeightKgPerM?: { toFixed(d: number): string } | null }) {
  return {
    id: m.id, ma: m.code, ten: m.name, donVi: m.unit, nhom: m.group, donViQuyDoi: m.altUnit, heSoQuyDoi: m.altFactor ? formatQuantity(scaled(m.altFactor)) : null, dangDung: m.active, thuocDienHopQuy: m.conformityRequired ?? false,
    // M32-12 (docs/67 mục 3.6): đường kính, đơn trọng (kg/m) — phần mềm không có giá trị mặc định.
    duongKinhMm: m.diameterMm ?? null,
    donTrongKgM: m.unitWeightKgPerM ? formatQuantity(scaled(m.unitWeightKgPerM)) : null,
  };
}

export function warehouseView(w: WarehouseRow) {
  return { id: w.id, projectId: w.projectId, ma: w.code, ten: w.name, loai: w.kind, cachTinhGiaXuat: w.valuation, diaDiem: w.location, dangDung: w.active };
}

/** Bảng tồn của một kho: mỗi vật tư đã từng có bút toán một dòng. */
export async function stockRows(db: ScopedPrisma, warehouse: WarehouseRow, showPrice: boolean) {
  const balances = await loadBalances(db, [warehouse.id]);
  const materialIds = [...balances.keys()].map((k) => k.split(':')[1]);
  const materials = await materialsById(db, materialIds);
  return materialIds
    .map((materialId) => {
      const b = balances.get(stockKey(warehouse.id, materialId))!;
      const m = materials.get(materialId);
      return {
        khoId: warehouse.id,
        vatTuId: materialId,
        ma: m?.code ?? '',
        ten: m?.name ?? '',
        donVi: m?.unit ?? '',
        nhom: m?.group ?? null,
        soLuong: formatQuantity(b.quantity),
        giaTri: showPrice ? b.value : null,
        giaBinhQuan: showPrice ? averageCost(b) : null,
        daCheGia: !showPrice,
      };
    })
    .sort((a, b) => a.ma.localeCompare(b.ma));
}

type VoucherWithLines = NonNullable<Awaited<ReturnType<typeof loadVoucher>>>;

export function loadVoucher(db: ScopedPrisma, id: string) {
  return db.stockVoucher.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: 'asc' } } } });
}

export async function voucherOr404(scoped: ScopedPrisma, id: string): Promise<VoucherWithLines> {
  const voucher = zUuid.safeParse(id).success ? await loadVoucher(scoped, id) : null;
  if (!voucher) throw new NotFoundException('Không tìm thấy phiếu kho.');
  return voucher;
}

export function voucherHeaderView(v: Omit<VoucherWithLines, 'lines'>) {
  return {
    id: v.id,
    projectId: v.projectId,
    khoId: v.warehouseId,
    loai: v.kind,
    soPhieu: v.number,
    trangThai: v.status,
    ngay: v.date,
    khoNhanId: v.toWarehouseId,
    nhaCungCapId: v.partnerId,
    donMuaId: v.purchaseOrderId,
    kiemNhanId: v.inspectionId,
    soChungTu: v.documentRef,
    doiTuongXuat: v.issueTarget,
    hangMucId: v.wbsNodeId,
    toDoi: v.crewName,
    toDoiId: v.crewId, // M13-1
    mayId: v.machineId, // M13-5
    hopDongThauPhuId: v.subcontractId,
    phieuGocId: v.sourceVoucherId,
    lyDo: v.reason,
    ghiChu: v.note,
    nguoiLapId: v.createdById,
    lapLuc: v.createdAt,
    nguoiGhiSoId: v.postedById,
    ghiSoLuc: v.postedAt,
    nguoiDuyetVuotDinhMucId: v.overNormApprovedById,
    duyetVuotDinhMucLuc: v.overNormApprovedAt,
    ghiChuDuyetVuotDinhMuc: v.overNormNote,
  };
}

export async function voucherView(db: ScopedPrisma, v: VoucherWithLines, showPrice: boolean) {
  const materials = await materialsById(db, v.lines.map((l) => l.materialId));
  const lines = v.lines.map((l) => {
    const m = materials.get(l.materialId);
    const quantity = scaled(l.quantity);
    return {
      id: l.id,
      vatTuId: l.materialId,
      maVatTu: m?.code ?? '',
      tenVatTu: m?.name ?? '',
      donVi: m?.unit ?? '',
      soLuong: formatQuantity(quantity),
      soLuongChungTu: l.documentQuantity ? formatQuantity(scaled(l.documentQuantity)) : null,
      // M32-12 (docs/67 mục 4.7): số mét dài đã nhập và đơn trọng đã chụp lúc lập phiếu (đổi đơn trọng ở danh mục không đổi phiếu này).
      soMetDai: l.inputLengthM ? formatQuantity(scaled(l.inputLengthM)) : null,
      donTrongDaDung: l.unitWeightUsed ? formatQuantity(scaled(l.unitWeightUsed)) : null,
      // Mét dài quy đổi ngược từ số lượng (chỉ để xem): theo đơn trọng đã chụp, không có thì theo đơn trọng hiện tại của vật tư.
      metDaiQuyDoi: (() => {
        const weight = l.unitWeightUsed ? scaled(l.unitWeightUsed) : m?.unitWeightKgPerM ? scaled(m.unitWeightKgPerM) : 0n;
        const length = weight > 0n && m ? quantityToLength(quantity, weight, m.unit) : null;
        return length === null ? null : formatQuantity(length);
      })(),
      // Thực tế cân, đếm so với chứng từ của nhà cung cấp (âm là giao thiếu).
      chenhLechChungTu: l.documentQuantity ? formatQuantity(quantity - scaled(l.documentQuantity)) : null,
      tonSo: l.bookQuantity ? formatQuantity(scaled(l.bookQuantity)) : null,
      chenhLechKiemKe: v.kind === 'KIEM_KE' && l.bookQuantity ? formatQuantity(quantity - scaled(l.bookQuantity)) : null,
      donGia: showPrice ? l.unitCost : null,
      giaTri: showPrice ? l.value : null,
      coDonGia: l.unitCost !== null,
      soLo: l.lotNumber,
      dongBoqKey: l.boqLineKey,
      dongGocId: l.sourceLineId,
      dongDonMuaId: l.purchaseOrderLineId,
      lenhSuaChuaId: l.workOrderId, // M13-5
      ghiChu: l.note,
      // M9-2: kết quả đối chiếu định mức lúc ghi sổ (null = dòng không đối chiếu định mức).
      mucVuotDinhMuc: l.normLevel,
      duocPhepLucGhiSo: l.normAllowed ? formatQuantity(scaled(l.normAllowed)) : null,
      luyKeXuatLucGhiSo: l.normCumulative ? formatQuantity(scaled(l.normCumulative)) : null,
    };
  });
  const total = v.lines.every((l) => l.value !== null) ? v.lines.reduce((a, l) => a + (l.value ?? 0n), 0n) : null;
  return { ...voucherHeaderView(v), daCheGia: !showPrice, tongGiaTri: showPrice && v.status === 'DA_GHI_SO' ? total : null, dong: lines };
}
