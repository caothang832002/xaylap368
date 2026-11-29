// TQ-5 (docs/58 mục D.5): phép tính thuần của thẻ Vật tư trên tổng quan. Không đọc cơ sở dữ liệu.
// Tiền là số nguyên đồng (bigint). Còn lại = ngân sách − đã mua, không làm tròn.
import type { Money } from '../money/money.js';

export const MATERIAL_BUDGET_CODE = 'VL';
export const TOP_MATERIAL_COUNT = 10;

export interface MaterialAmount {
  vatTuId: string;
  ma: string;
  ten: string;
  donVi: string;
  soTien: Money;
}

export interface SupplierAmount {
  doiTacId: string;
  ten: string;
  soTien: Money;
  duAnIds: string[];
}

/** Một dự án đã lọc theo quyền. Số 0n là xem được mà chưa có phát sinh; quyền thiếu thì cờ sees* = false. */
export interface MaterialProjectSlice {
  duAnId: string;
  ma: string;
  ten: string;
  seesBudget: boolean;
  seesPurchase: boolean;
  duToanVL: Money;
  daMua: Money;
  vatTu: MaterialAmount[];
  nhaCungCap: SupplierAmount[];
}

export interface MaterialProjectRow {
  duAnId: string;
  ma: string;
  ten: string;
  duToan: Money | null;
  daMua: Money | null;
  conLai: Money | null;
}

function sum(values: readonly Money[]): Money {
  return values.reduce((total, value) => total + value, 0n);
}

/** Còn lại = ngân sách vật tư − đã mua. Âm khi mua vượt dự toán. */
export function materialRemainder(duToan: Money, daMua: Money): Money {
  return duToan - daMua;
}

function byMoneyThenCode<T extends { soTien: Money; ma: string }>(rows: readonly T[], limit: number): T[] {
  return [...rows].sort((a, b) => (a.soTien === b.soTien ? a.ma.localeCompare(b.ma) : a.soTien > b.soTien ? -1 : 1)).slice(0, limit);
}

/**
 * Gộp các dự án người xem được thấy. Ngân sách và đã mua cộng riêng theo quyền.
 * Còn lại chỉ cộng dự án xem được cả hai số — không lấy hiệu của hai tổng lệch phạm vi.
 * Mười vật tư và nhà cung cấp chỉ lấy từ dự án xem được giá mua.
 */
export function assembleMaterialOverview(projects: readonly MaterialProjectSlice[]) {
  const rows: MaterialProjectRow[] = projects.map((project) => {
    const duToan = project.seesBudget ? project.duToanVL : null;
    const daMua = project.seesPurchase ? project.daMua : null;
    return {
      duAnId: project.duAnId,
      ma: project.ma,
      ten: project.ten,
      duToan,
      daMua,
      conLai: duToan !== null && daMua !== null ? materialRemainder(duToan, daMua) : null,
    };
  });
  const budgetRows = rows.filter((row) => row.duToan !== null);
  const purchaseRows = rows.filter((row) => row.daMua !== null);
  const bothRows = rows.filter((row) => row.conLai !== null);
  const materials = new Map<string, MaterialAmount>();
  const suppliers = new Map<string, SupplierAmount>();
  for (const project of projects) {
    if (!project.seesPurchase) continue;
    for (const item of project.vatTu) {
      const current = materials.get(item.vatTuId) ?? { ...item, soTien: 0n };
      current.soTien += item.soTien;
      materials.set(item.vatTuId, current);
    }
    for (const supplier of project.nhaCungCap) {
      const current = suppliers.get(supplier.doiTacId) ?? { ...supplier, soTien: 0n, duAnIds: [] };
      current.soTien += supplier.soTien;
      if (!current.duAnIds.includes(project.duAnId)) current.duAnIds.push(project.duAnId);
      current.duAnIds.sort();
      suppliers.set(supplier.doiTacId, current);
    }
  }
  const seesAnyPurchase = projects.some((project) => project.seesPurchase);
  return {
    nganSach: {
      duToan: budgetRows.length ? sum(budgetRows.map((row) => row.duToan!)) : null,
      daMua: purchaseRows.length ? sum(purchaseRows.map((row) => row.daMua!)) : null,
      conLai: bothRows.length ? sum(bothRows.map((row) => row.conLai!)) : null,
      soDuAnKhongXemDuToan: projects.filter((project) => !project.seesBudget).length,
      soDuAnKhongXemMua: projects.filter((project) => !project.seesPurchase).length,
      soDuAnKhongTinhConLai: projects.filter((project) => !project.seesBudget || !project.seesPurchase).length,
    },
    duAn: rows,
    vatTuLonNhat: seesAnyPurchase ? byMoneyThenCode([...materials.values()], TOP_MATERIAL_COUNT) : null,
    nhaCungCap: seesAnyPurchase
      ? [...suppliers.values()].sort((a, b) => (a.soTien === b.soTien ? a.ten.localeCompare(b.ten) : a.soTien > b.soTien ? -1 : 1))
      : null,
  };
}
