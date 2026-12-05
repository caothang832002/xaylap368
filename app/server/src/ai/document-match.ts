// M22-7 (docs/55 mục 4.6): GHÉP kết quả đọc phiếu với danh mục — nhà cung cấp, đơn mua, vật tư (mã, bí danh, tên gần đúng), dòng đơn
// mua — và dựng CẢNH BÁO (không chặn). Hàm thuần: không đọc CSDL; dữ liệu danh mục do máy chủ nạp rồi đưa vào.
// Ghép chỉ là ĐỀ XUẤT: chỗ không chắc thì để trống cho người kiểm chọn (ghép sai nguy hiểm hơn không ghép).
import { QUANTITY_SCALE, formatQuantity, parseQuantity } from '../money/money.js';
import { fold, normalizeName, type DocPhieuConfig, type ExtractedLine, type ExtractionResult } from './document-extract.js';

export interface PartnerLite {
  id: string;
  name: string;
  taxCode: string | null;
}
export interface MaterialLite {
  id: string;
  code: string;
  name: string;
  unit: string;
  altUnit: string | null;
  /** 1 đơn vị quy đổi = altFactor đơn vị chính (chuỗi 4 chữ số lẻ). */
  altFactor: string | null;
}
export interface AliasLite {
  materialId: string;
  normalized: string;
  partnerId: string | null;
}
export interface OrderLineLite {
  id: string;
  materialId: string;
  sortOrder: number;
  /** Số lượng đặt, đã nhận, còn lại — nhân 10.000. */
  quantity: bigint;
  received: bigint;
  remaining: bigint;
  unitCost: bigint;
  directDelivery: boolean;
}
export interface OrderLite {
  id: string;
  number: string;
  supplierId: string;
  lines: OrderLineLite[];
}

/** Độ giống hai chuỗi tên (phần vạn): hệ số Dice trên tập từ đã chuẩn hóa. */
export function similarity(a: string, b: string): number {
  const ta = new Set(normalizeName(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeName(b).split(' ').filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return Math.round((2 * common * 10_000) / (ta.size + tb.size));
}

export interface SupplierMatch {
  id: string;
  cach: 'MA_SO_THUE' | 'TEN_GAN_DUNG';
}

/** Nhà cung cấp: theo mã số thuế (mọi mã đọc được) rồi theo tên gần đúng. Nhiều ứng viên ngang nhau thì để trống. */
export function matchSupplier(taxCodes: readonly string[], name: string | null, suppliers: readonly PartnerLite[], config: DocPhieuConfig): SupplierMatch | null {
  const digits = (v: string | null) => (v ?? '').replace(/\D/g, '');
  for (const tax of taxCodes) {
    const hit = suppliers.filter((s) => digits(s.taxCode) === tax);
    if (hit.length === 1) return { id: hit[0]!.id, cach: 'MA_SO_THUE' };
  }
  if (!name) return null;
  const scored = suppliers.map((s) => ({ s, score: similarity(name, s.name) })).sort((x, y) => y.score - x.score);
  const [best, second] = scored;
  if (!best || best.score < config.nguongGhepTen) return null;
  if (second && best.score - second.score < config.chenhGhepTen) return null;
  return { id: best.s.id, cach: 'TEN_GAN_DUNG' };
}

/** Đơn mua theo nhà cung cấp, còn hàng chưa nhập; ưu tiên đơn có số xuất hiện trên phiếu. Nhiều đơn mà không phân biệt được thì null. */
export function pickOrder(orders: readonly OrderLite[], supplierId: string | null, rawText: string): { order: OrderLite | null; ungVien: OrderLite[] } {
  const open = orders.filter((o) => (!supplierId || o.supplierId === supplierId) && o.lines.some((l) => !l.directDelivery && l.remaining > 0n));
  const text = normalizeName(rawText);
  const referenced = open.filter((o) => normalizeName(o.number).length >= 3 && ` ${text} `.includes(` ${normalizeName(o.number)} `));
  if (referenced.length === 1) return { order: referenced[0]!, ungVien: open };
  if (!referenced.length && open.length === 1) return { order: open[0]!, ungVien: open };
  return { order: null, ungVien: referenced.length ? referenced : open };
}

export interface MaterialMatch {
  materialId: string;
  cach: 'MA' | 'TEN_GAN_DUNG' | 'BI_DANH';
}

/** Vật tư cho một dòng: mã (nguyên từ trong tên hàng) → bí danh → tên gần đúng. */
export function matchMaterial(name: string, materials: readonly MaterialLite[], aliases: readonly AliasLite[], supplierId: string | null, config: DocPhieuConfig): MaterialMatch | null {
  const norm = normalizeName(name);
  if (!norm) return null;
  const padded = ` ${norm} `;
  const byCode = materials.filter((m) => normalizeName(m.code).length >= 2 && padded.includes(` ${normalizeName(m.code)} `));
  if (byCode.length === 1) return { materialId: byCode[0]!.id, cach: 'MA' };
  // Bí danh riêng của nhà cung cấp thắng bí danh chung.
  const alias = aliases.filter((a) => a.normalized === norm && (a.partnerId === null || a.partnerId === supplierId)).sort((x, y) => Number(y.partnerId !== null) - Number(x.partnerId !== null))[0];
  if (alias) return { materialId: alias.materialId, cach: 'BI_DANH' };
  const scored = materials.map((m) => ({ m, score: similarity(name, m.name) })).sort((x, y) => y.score - x.score);
  const [best, second] = scored;
  if (!best || best.score < config.nguongGhepTen) return null;
  if (second && best.score - second.score < config.chenhGhepTen) return null;
  return { materialId: best.m.id, cach: 'TEN_GAN_DUNG' };
}

/** Đơn vị viết khác nhau của cùng một đơn vị → một dạng chuẩn (theo nhóm cấu hình). */
export function canonicalUnit(unit: string | null, config: DocPhieuConfig): string {
  const f = fold(unit ?? '').replace(/[^a-z0-9³]+/g, '');
  if (!f) return '';
  for (const group of config.donViTuongDuong) {
    const folded = group.map((g) => fold(g).replace(/[^a-z0-9³]+/g, ''));
    if (folded.includes(f)) return folded[0]!;
  }
  return f;
}

export interface UnitConversion {
  /** Hệ số quy đổi: 1 đơn vị trên phiếu = factor đơn vị chính. null = chưa xác định. */
  factor: string | null;
  /** true = đơn vị trên phiếu khác đơn vị chính mà danh mục không có quy đổi — người kiểm phải chọn. */
  canNguoiChon: boolean;
}

/** Đơn vị trên phiếu so với đơn vị chính của vật tư; khác thì dùng quy đổi của danh mục M9 (altUnit, altFactor) nếu có. */
export function conversionFor(unit: string | null, material: MaterialLite, config: DocPhieuConfig): UnitConversion {
  if (!unit) return { factor: null, canNguoiChon: false };
  const lineUnit = canonicalUnit(unit, config);
  if (lineUnit === canonicalUnit(material.unit, config)) return { factor: '1.0000', canNguoiChon: false };
  if (material.altUnit && material.altFactor && canonicalUnit(material.altUnit, config) === lineUnit) return { factor: material.altFactor, canNguoiChon: false };
  return { factor: null, canNguoiChon: true };
}

/** a × b với b có 4 chữ số lẻ (cả hai nhân 10.000), làm tròn nửa lên. */
export function mulQuantity(a: bigint, factor: bigint): bigint {
  const product = a * factor;
  const half = QUANTITY_SCALE / 2n;
  return (product + (product >= 0n ? half : -half)) / QUANTITY_SCALE;
}

/** Dòng đơn mua cùng vật tư còn nhận được, chưa bị dòng khác của phiếu chiếm; nhiều dòng thì lấy dòng còn nhiều nhất. */
export function pickOrderLine(order: OrderLite, materialId: string, taken: ReadonlySet<string>): OrderLineLite | null {
  const candidates = order.lines.filter((l) => l.materialId === materialId && !l.directDelivery && l.remaining > 0n && !taken.has(l.id));
  candidates.sort((a, b) => (a.remaining === b.remaining ? a.sortOrder - b.sortOrder : a.remaining > b.remaining ? -1 : 1));
  return candidates[0] ?? null;
}

// ---------------------------------------------------------------- Cảnh báo

export type WarningCode = 'TRUNG_SO_PHIEU' | 'TRUNG_MA_BAM_ANH' | 'VUOT_DON_MUA' | 'LECH_DON_GIA' | 'LECH_TONG_TIEN' | 'KHAC_NHA_CUNG_CAP' | 'PHIEU_CAN_LECH' | 'KHAC_DON_VI' | 'CHUA_GHEP' | 'THIEU_DINH_MUC' | 'VUOT_DUOC_PHEP_DUNG';

export interface DocWarning {
  ma: WarningCode;
  muc: 'CANH_BAO';
  noiDung: string;
  /** Thứ tự dòng (từ 1) nếu cảnh báo của một dòng. */
  dong?: number;
}

export interface WarningLine {
  tenHang: string;
  donVi: string | null;
  soLuong: bigint | null;
  donGia: bigint | null;
  thanhTien: bigint | null;
  materialId: string | null;
  materialUnit: string | null;
  orderLine: OrderLineLite | null;
  /** Hệ số quy đổi (đã nhân 10.000); null = chưa xác định. */
  conversion: bigint | null;
  needsConversion: boolean;
}

export interface WarningInput {
  loai: ExtractionResult['loai'];
  soChungTu: string | null;
  supplierId: string | null;
  supplierName: string | null;
  order: OrderLite | null;
  lines: readonly WarningLine[];
  tongTien: bigint | null;
  tienHang: bigint | null;
  thue: bigint | null;
  canCaBi: bigint | null;
  canBi: bigint | null;
  canHang: bigint | null;
  /** Tên các nơi đã có chứng từ cùng số của cùng nhà cung cấp (lần đọc trước, phiếu nhập, hóa đơn). */
  trungSo: readonly string[];
  /** Tên các lần đọc trước có cùng mã băm ảnh. */
  trungAnh: readonly string[];
  orderSupplierName: string | null;
}

/** Dựng toàn bộ cảnh báo của một lần đọc. Mọi cảnh báo chỉ để người kiểm xem, không chặn việc nào. */
export function buildWarnings(input: WarningInput, config: DocPhieuConfig): DocWarning[] {
  const out: DocWarning[] = [];
  const add = (ma: WarningCode, noiDung: string, dong?: number) => out.push({ ma, muc: 'CANH_BAO', noiDung, ...(dong ? { dong } : {}) });
  const money = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  if (input.trungSo.length) add('TRUNG_SO_PHIEU', `Số ${input.soChungTu ?? ''} của cùng nhà cung cấp đã có ở: ${input.trungSo.join('; ')}.`);
  if (input.trungAnh.length) add('TRUNG_MA_BAM_ANH', `Ảnh này trùng (cùng mã băm) với ảnh của lần đọc: ${input.trungAnh.join('; ')}.`);
  if (input.order && input.supplierId && input.order.supplierId !== input.supplierId) {
    add('KHAC_NHA_CUNG_CAP', `Nhà cung cấp trên phiếu${input.supplierName ? ` (${input.supplierName})` : ''} khác nhà cung cấp của đơn mua ${input.order.number}${input.orderSupplierName ? ` (${input.orderSupplierName})` : ''}.`);
  }

  // Dòng: vượt phần còn lại của đơn mua, lệch đơn giá, đơn vị chưa quy đổi.
  const demand = new Map<string, bigint>();
  input.lines.forEach((line, i) => {
    const n = i + 1;
    if (line.needsConversion && line.materialId) add('KHAC_DON_VI', `Dòng ${n}: đơn vị trên phiếu (${line.donVi ?? '?'}) khác đơn vị chính của vật tư (${line.materialUnit ?? '?'}) và danh mục chưa có quy đổi — hãy chọn hệ số quy đổi.`, n);
    if (!line.orderLine) return;
    const qty = line.soLuong === null ? null : line.conversion === null ? (line.needsConversion ? null : line.soLuong) : mulQuantity(line.soLuong, line.conversion);
    if (qty !== null) demand.set(line.orderLine.id, (demand.get(line.orderLine.id) ?? 0n) + qty);
    if (line.donGia !== null && !line.needsConversion) {
      const expected = line.conversion === null ? line.orderLine.unitCost : mulQuantity(line.orderLine.unitCost * QUANTITY_SCALE, line.conversion) / QUANTITY_SCALE;
      const diff = line.donGia > expected ? line.donGia - expected : expected - line.donGia;
      if (diff > BigInt(config.dungSaiDonGiaDong)) add('LECH_DON_GIA', `Dòng ${n} (${line.tenHang}): đơn giá trên phiếu ${money(line.donGia)} đ khác đơn giá đơn mua ${money(expected)} đ.`, n);
    }
  });
  const seen = new Set<string>();
  input.lines.forEach((line, i) => {
    const ol = line.orderLine;
    if (!ol || seen.has(ol.id)) return;
    seen.add(ol.id);
    const need = demand.get(ol.id) ?? 0n;
    if (need > ol.remaining) add('VUOT_DON_MUA', `Dòng ${i + 1} (${line.tenHang}): số lượng ${formatQuantity(need)} vượt phần còn lại của đơn mua ${input.order?.number ?? ''} (${formatQuantity(ol.remaining)}).`, i + 1);
  });

  // Tổng tiền đọc được so với tổng các dòng.
  const lineSum = input.lines.every((l) => l.thanhTien !== null || (l.soLuong !== null && l.donGia !== null))
    ? input.lines.reduce((sum, l) => sum + (l.thanhTien ?? (l.soLuong! * l.donGia!) / QUANTITY_SCALE), 0n)
    : null;
  const tol = BigInt(config.dungSaiTienDong);
  const differs = (a: bigint, b: bigint) => (a > b ? a - b : b - a) > tol;
  if (lineSum !== null && input.lines.length) {
    if (input.tienHang !== null && differs(lineSum, input.tienHang)) add('LECH_TONG_TIEN', `Cộng tiền hàng đọc được ${money(input.tienHang)} đ khác tổng các dòng ${money(lineSum)} đ.`);
    else if (input.tienHang === null && input.tongTien !== null && differs(lineSum, input.tongTien) && (input.thue === null || differs(lineSum + input.thue, input.tongTien))) {
      add('LECH_TONG_TIEN', `Tổng tiền đọc được ${money(input.tongTien)} đ khác tổng các dòng ${money(lineSum)} đ${input.thue !== null ? ` (cộng thuế ${money(lineSum + input.thue)} đ)` : ''}.`);
    }
  }
  if (input.tienHang !== null && input.thue !== null && input.tongTien !== null && differs(input.tienHang + input.thue, input.tongTien)) {
    add('LECH_TONG_TIEN', `Tiền hàng ${money(input.tienHang)} đ cộng thuế ${money(input.thue)} đ khác tổng tiền ${money(input.tongTien)} đ.`);
  }

  // Phiếu cân: hàng phải bằng cả bì trừ bì.
  if (input.canCaBi !== null && input.canBi !== null && input.canHang !== null) {
    const expected = input.canCaBi - input.canBi;
    const diff = input.canHang > expected ? input.canHang - expected : expected - input.canHang;
    if (diff > BigInt(config.dungSaiCanKg) * QUANTITY_SCALE) add('PHIEU_CAN_LECH', `Khối lượng hàng ${formatQuantity(input.canHang)} kg khác cả bì ${formatQuantity(input.canCaBi)} − bì ${formatQuantity(input.canBi)} = ${formatQuantity(expected)} kg.`);
  }
  return out;
}

export const toScaled = (text: string | null): bigint | null => (text === null ? null : parseQuantity(text));
export const lineKey = (line: ExtractedLine): string => normalizeName(line.tenHang);

// ---------------------------------------------------------------- M22-9: phiếu đề nghị vật tư

export interface WbsLite {
  id: string;
  code: string | null;
  name: string;
}

/**
 * M22-9 (docs/58 mục H): GỢI Ý hạng mục cho chữ "hạng mục / vị trí" trên phiếu đề nghị: mã hạng mục có trong chữ (đúng một) → MA; không thì
 * tên gần đúng (độ giống ≥ `deNghiVatTu.nguongGhepHangMuc`, hơn ứng viên thứ hai ít nhất `chenhGhepTen`) → TEN_GAN_DUNG. Chỉ là gợi ý,
 * người kiểm chọn lại được.
 */
export function matchWbs(text: string | null, nodes: readonly WbsLite[], config: DocPhieuConfig): { wbsNodeId: string; cach: 'MA' | 'TEN_GAN_DUNG' } | null {
  const norm = normalizeName(text ?? '');
  if (!norm) return null;
  const padded = ` ${norm} `;
  const byCode = nodes.filter((n) => n.code && normalizeName(n.code).length >= 2 && padded.includes(` ${normalizeName(n.code)} `));
  if (byCode.length === 1) return { wbsNodeId: byCode[0]!.id, cach: 'MA' };
  const scored = nodes.map((n) => ({ n, score: similarity(text ?? '', n.name) })).sort((x, y) => y.score - x.score);
  const [best, second] = scored;
  if (!best || best.score < config.deNghiVatTu.nguongGhepHangMuc) return null;
  if (second && best.score - second.score < config.chenhGhepTen) return null;
  return { wbsNodeId: best.n.id, cach: 'TEN_GAN_DUNG' };
}

export interface RequisitionWarningLine {
  tenHang: string;
  materialId: string | null;
  materialName: string | null;
  wbsNodeId: string | null;
  wbsName: string | null;
  boqLineKey: string | null;
  /** Số lượng đã quy ra đơn vị chính của vật tư (× 10.000); null khi chưa quy đổi được. */
  mainQuantity: bigint | null;
  /** Số dòng BOQ của hạng mục có định mức cho vật tư này (khi chưa gắn dòng BOQ). */
  normCandidates: number;
}

/**
 * M22-9: cảnh báo KHÔNG CHẶN của phiếu đề nghị (docs/58 mục H, cùng cách tính với M9-3 STK-04):
 * - THIEU_DINH_MUC: vật tư không có định mức cho dòng BOQ đã gắn, hoặc cho dòng BOQ nào của hạng mục gắn;
 * - VUOT_DUOC_PHEP_DUNG: lũy kế đã đề xuất (đề xuất khác chờ duyệt, đã duyệt) + các dòng trước của phiếu này + dòng này > nhu cầu theo định mức.
 * `demand` và `requested` theo khóa normKey (dòng BOQ:vật tư), như M9-3.
 */
export function requisitionWarnings(lines: readonly RequisitionWarningLine[], demand: ReadonlyMap<string, bigint>, requested: ReadonlyMap<string, bigint>): DocWarning[] {
  const out: DocWarning[] = [];
  const running = new Map(requested);
  lines.forEach((l, i) => {
    const at = `Dòng ${i + 1} (${l.tenHang})`;
    if (!l.materialId) return;
    if (l.boqLineKey) {
      const key = `${l.boqLineKey}:${l.materialId}`;
      const need = demand.get(key);
      if (need === undefined) {
        out.push({ ma: 'THIEU_DINH_MUC', muc: 'CANH_BAO', noiDung: `${at}: vật tư${l.materialName ? ` ${l.materialName}` : ''} chưa có định mức cho dòng BOQ đã gắn.`, dong: i + 1 });
        return;
      }
      if (l.mainQuantity === null) return;
      const total = (running.get(key) ?? 0n) + l.mainQuantity;
      running.set(key, total);
      if (total > need) out.push({ ma: 'VUOT_DUOC_PHEP_DUNG', muc: 'CANH_BAO', noiDung: `${at}: lũy kế đề xuất ${formatQuantity(total)} vượt được phép dùng theo định mức ${formatQuantity(need)}.`, dong: i + 1 });
    } else if (l.wbsNodeId && l.normCandidates === 0) {
      out.push({ ma: 'THIEU_DINH_MUC', muc: 'CANH_BAO', noiDung: `${at}: vật tư không có định mức cho dòng BOQ nào của hạng mục${l.wbsName ? ` ${l.wbsName}` : ''}.`, dong: i + 1 });
    }
  });
  return out;
}
