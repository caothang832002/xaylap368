// VC-8 (docs/74): so sánh hai phiên bản mô hình IFC theo GlobalId cấu kiện — thêm, bớt, đổi (loại, tên, kích thước hộp bao, vị trí,
// khối lượng IfcElementQuantity, thuộc tính IfcPropertySingleValue). Thuần TypeScript trên máy chủ, dùng lại bộ đọc của VC-7, SX-9.
// Kết quả để kỹ sư biết bản thiết kế mới đổi gì; không thay đọc thuyết minh thay đổi của tư vấn thiết kế.
import { extractIfcBoundingBoxes, type Box3 } from './ifc-clash.js';
import { decodeIfcString, readIfcElements } from './ifc-elements.js';
import { QTY_UNIT, readIfcQuantities, splitStepArgs, stepStatements, toQuantity4, type ElementQuantity } from './ifc-quantities.js';

/** Số cấu kiện tối đa đọc mỗi mô hình khi so sánh. */
export const DIFF_ELEMENT_LIMIT = 50_000;
/** Số dòng tối đa mỗi danh sách trả về (tổng vẫn đếm đủ). */
export const DIFF_LIST_LIMIT = 1000;
/** Lệch kích thước, vị trí nhỏ hơn mức này (mm) coi như không đổi (sai số làm tròn khi xuất tệp). */
export const DIFF_TOLERANCE_MM = 5;
export const DIFF_DISCLAIMER = 'So sánh theo mã cấu kiện (GlobalId) và hộp bao — để biết bản mới đổi gì; vẫn phải đọc thuyết minh thay đổi của thiết kế.';

export type ChangeKind = 'LOAI' | 'TEN' | 'KICH_THUOC' | 'VI_TRI' | 'KHOI_LUONG' | 'THUOC_TINH';
export interface ElementChange {
  loai: ChangeKind;
  /** Tên mục đổi: tên khối lượng, "Pset.Thuộc tính"... */
  muc: string | null;
  truoc: string | null;
  sau: string | null;
}
export interface DiffElement {
  globalId: string;
  expressIdTruoc: number | null;
  expressIdSau: number | null;
  loaiIfc: string;
  ten: string | null;
}
export interface IfcDiffResult {
  them: DiffElement[];
  bot: DiffElement[];
  doi: (DiffElement & { thayDoi: ElementChange[] })[];
  tong: { them: number; bot: number; doi: number; khongDoi: number; truoc: number; sau: number };
  /** Đọc chưa hết cấu kiện (quá DIFF_ELEMENT_LIMIT) hoặc danh sách bị cắt ở DIFF_LIST_LIMIT. */
  cat: boolean;
}

const STR = /^'((?:[^']|'')*)'$/;
const REF = /^#(\d+)$/;

/** Giá trị thuộc tính STEP → chữ dễ đọc: IFCLABEL('A') → A, .T. → Có, .F. → Không, số giữ nguyên. */
export function stepValueText(raw: string | undefined): string | null {
  if (raw === undefined || raw === '$' || raw === '*') return null;
  const wrapped = /^[A-Z0-9_]+\(([\s\S]*)\)$/i.exec(raw.trim());
  const inner = (wrapped ? wrapped[1] : raw).trim();
  const s = STR.exec(inner);
  if (s) return decodeIfcString(s[1]);
  if (/^\.T\.$/i.test(inner)) return 'Có';
  if (/^\.F\.$/i.test(inner)) return 'Không';
  if (/^\.U\.$/i.test(inner)) return 'Chưa rõ';
  const e = /^\.([A-Z0-9_]+)\.$/i.exec(inner);
  if (e) return e[1];
  return inner;
}

/** Thuộc tính đơn (IfcPropertySingleValue) theo cấu kiện: "Tên bộ thuộc tính.Tên thuộc tính" → giá trị chữ. */
export function readIfcProperties(text: string): Map<number, Map<string, string>> {
  const singles = new Map<number, { name: string; value: string | null }>();
  const psets = new Map<number, { name: string; props: number[] }>();
  const rels: { objects: number[]; def: number }[] = [];
  const refs = (arg: string | undefined) => {
    const raw = (arg ?? '').trim();
    if (!raw.startsWith('(')) return [];
    return splitStepArgs(raw.slice(1, -1)).map((a) => REF.exec(a)?.[1]).filter((x): x is string => !!x).map(Number);
  };
  for (const { id, type, args } of stepStatements(text)) {
    if (type === 'IFCPROPERTYSINGLEVALUE') {
      const a = splitStepArgs(args);
      const name = STR.exec(a[0] ?? '')?.[1];
      if (name) singles.set(id, { name: decodeIfcString(name), value: stepValueText(a[2]) });
    } else if (type === 'IFCPROPERTYSET') {
      const a = splitStepArgs(args);
      const name = STR.exec(a[2] ?? '')?.[1];
      psets.set(id, { name: name ? decodeIfcString(name) : '(không tên)', props: refs(a[4]) });
    } else if (type === 'IFCRELDEFINESBYPROPERTIES') {
      const a = splitStepArgs(args);
      const def = REF.exec(a[5] ?? '')?.[1];
      if (def) rels.push({ objects: refs(a[4]), def: Number(def) });
    }
  }
  const out = new Map<number, Map<string, string>>();
  for (const rel of rels) {
    const pset = psets.get(rel.def);
    if (!pset) continue;
    for (const obj of rel.objects) {
      const map = out.get(obj) ?? new Map<string, string>();
      for (const pid of pset.props) {
        const p = singles.get(pid);
        if (p && p.value !== null) map.set(`${pset.name}.${p.name}`, p.value);
      }
      out.set(obj, map);
    }
  }
  return out;
}

interface Snapshot {
  expressId: number;
  type: string;
  name: string | null;
  box: Box3 | null;
  qty: ElementQuantity[];
  props: Map<string, string>;
}

/** Đọc một mô hình thành bảng cấu kiện theo GlobalId. */
export function snapshotIfc(text: string, limit = DIFF_ELEMENT_LIMIT): { byGid: Map<string, Snapshot>; truncated: boolean } {
  const { elements, truncated } = readIfcElements(text, limit);
  const boxes = extractIfcBoundingBoxes(text, limit);
  const boxOf = new Map(boxes.boxes.map((b) => [b.expressId, b.box]));
  const qty = readIfcQuantities(text).byElement;
  const props = readIfcProperties(text);
  const byGid = new Map<string, Snapshot>();
  for (const e of elements) {
    if (!e.globalId || byGid.has(e.globalId)) continue;
    // Chỉ so cấu kiện có hình (hộp bao) hoặc có khối lượng, thuộc tính — bỏ đối tượng tổ chức (dự án, tầng không hình...).
    const box = boxOf.get(e.expressId) ?? null;
    const q = qty.get(e.expressId) ?? [];
    const p = props.get(e.expressId) ?? new Map<string, string>();
    if (!box && q.length === 0 && p.size === 0) continue;
    byGid.set(e.globalId, { expressId: e.expressId, type: e.type, name: e.name, box, qty: q, props: p });
  }
  return { byGid, truncated: truncated || boxes.truncated };
}

const mm = (m: number) => Math.round(m * 1000);
const sizeText = (b: Box3) => `${mm(b.maxX - b.minX)} × ${mm(b.maxY - b.minY)} × ${mm(b.maxZ - b.minZ)} mm`;
/** Khối lượng 4 chữ số lẻ, dấu phẩy thập phân kiểu Việt Nam. */
export function qtyText(q: ElementQuantity): string {
  const v = toQuantity4(q.value);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const int = abs / 10_000n;
  const frac = (abs % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  const intText = int.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${intText}${frac ? `,${frac}` : ''} ${QTY_UNIT[q.kind]}`;
}

export function compareElements(a: Snapshot, b: Snapshot, toleranceMm = DIFF_TOLERANCE_MM): ElementChange[] {
  const out: ElementChange[] = [];
  if (a.type !== b.type) out.push({ loai: 'LOAI', muc: null, truoc: a.type, sau: b.type });
  if ((a.name ?? '') !== (b.name ?? '')) out.push({ loai: 'TEN', muc: null, truoc: a.name, sau: b.name });
  if (a.box && b.box) {
    const dims = (x: Box3) => [x.maxX - x.minX, x.maxY - x.minY, x.maxZ - x.minZ];
    const da = dims(a.box);
    const db = dims(b.box);
    if (da.some((v, i) => Math.abs(v - db[i]!) * 1000 > toleranceMm)) out.push({ loai: 'KICH_THUOC', muc: 'Hộp bao', truoc: sizeText(a.box), sau: sizeText(b.box) });
    const center = (x: Box3) => [(x.minX + x.maxX) / 2, (x.minY + x.maxY) / 2, (x.minZ + x.maxZ) / 2];
    const ca = center(a.box);
    const cb = center(b.box);
    const dist = Math.hypot(cb[0]! - ca[0]!, cb[1]! - ca[1]!, cb[2]! - ca[2]!);
    if (dist * 1000 > toleranceMm) out.push({ loai: 'VI_TRI', muc: 'Tâm hộp bao', truoc: null, sau: `dời ${mm(dist).toLocaleString('vi-VN')} mm` });
  }
  const key = (q: ElementQuantity) => `${q.kind}|${q.name}`;
  const qa = new Map(a.qty.map((q) => [key(q), q]));
  const qb = new Map(b.qty.map((q) => [key(q), q]));
  for (const k of new Set([...qa.keys(), ...qb.keys()])) {
    const x = qa.get(k);
    const y = qb.get(k);
    if (x && y && toQuantity4(x.value) === toQuantity4(y.value)) continue;
    out.push({ loai: 'KHOI_LUONG', muc: (x ?? y)!.name, truoc: x ? qtyText(x) : null, sau: y ? qtyText(y) : null });
  }
  for (const k of [...new Set([...a.props.keys(), ...b.props.keys()])].sort()) {
    const x = a.props.get(k) ?? null;
    const y = b.props.get(k) ?? null;
    if (x === y) continue;
    out.push({ loai: 'THUOC_TINH', muc: k, truoc: x, sau: y });
  }
  return out;
}

/** So sánh bản trước (A) với bản sau (B). */
export function diffIfcModels(textBefore: string, textAfter: string, options: { toleranceMm?: number; listLimit?: number } = {}): IfcDiffResult {
  const A = snapshotIfc(textBefore);
  const B = snapshotIfc(textAfter);
  const limit = options.listLimit ?? DIFF_LIST_LIMIT;
  const them: DiffElement[] = [];
  const bot: DiffElement[] = [];
  const doi: (DiffElement & { thayDoi: ElementChange[] })[] = [];
  const tong = { them: 0, bot: 0, doi: 0, khongDoi: 0, truoc: A.byGid.size, sau: B.byGid.size };
  let cat = A.truncated || B.truncated;
  const push = <T,>(list: T[], item: T) => {
    if (list.length < limit) list.push(item);
    else cat = true;
  };
  for (const [gid, b] of B.byGid) {
    const a = A.byGid.get(gid);
    if (!a) {
      tong.them += 1;
      push(them, { globalId: gid, expressIdTruoc: null, expressIdSau: b.expressId, loaiIfc: b.type, ten: b.name });
      continue;
    }
    const changes = compareElements(a, b, options.toleranceMm);
    if (changes.length === 0) tong.khongDoi += 1;
    else {
      tong.doi += 1;
      push(doi, { globalId: gid, expressIdTruoc: a.expressId, expressIdSau: b.expressId, loaiIfc: b.type, ten: b.name ?? a.name, thayDoi: changes.slice(0, 30) });
    }
  }
  for (const [gid, a] of A.byGid) {
    if (B.byGid.has(gid)) continue;
    tong.bot += 1;
    push(bot, { globalId: gid, expressIdTruoc: a.expressId, expressIdSau: null, loaiIfc: a.type, ten: a.name });
  }
  const byTypeName = (x: DiffElement, y: DiffElement) => x.loaiIfc.localeCompare(y.loaiIfc) || (x.ten ?? '').localeCompare(y.ten ?? '', 'vi') || x.globalId.localeCompare(y.globalId);
  them.sort(byTypeName);
  bot.sort(byTypeName);
  doi.sort(byTypeName);
  return { them, bot, doi, tong, cat };
}
