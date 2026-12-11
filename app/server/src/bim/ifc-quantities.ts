// SX-9 (docs/73): bóc khối lượng từ mô hình IFC — đọc bộ khối lượng (IfcElementQuantity: dài, diện tích, thể tích, trọng lượng,
// số lượng) gắn với cấu kiện qua IfcRelDefinesByProperties, đổi về đơn vị SI cơ bản (m, m², m³, kg) theo đơn vị của dự án IFC.
// Không qua số thực: giá trị giữ bằng số nguyên (bigint) theo phần nghìn tỷ (10^-12) rồi làm tròn 4 chữ số lẻ khi in ra
// (làm tròn nửa lên, cùng cách với parseQuantity của module tiền).
// Số bóc từ mô hình CHỈ ĐỂ ĐỐI CHIẾU, không thay số nghiệm thu, không dùng để thanh toán.

export const QTY_KINDS = ['DAI', 'DIEN_TICH', 'THE_TICH', 'TRONG_LUONG', 'SO_LUONG'] as const;
export type QtyKind = (typeof QTY_KINDS)[number];

export const QTY_UNIT: Record<QtyKind, string> = { DAI: 'm', DIEN_TICH: 'm²', THE_TICH: 'm³', TRONG_LUONG: 'kg', SO_LUONG: 'cái' };

/** Số chữ số lẻ khi giữ giá trị trong lúc cộng (10^-12 của đơn vị SI). */
export const IFC_QTY_SCALE_POW = 12;
const ROUND_TO_4 = 10n ** BigInt(IFC_QTY_SCALE_POW - 4);

const QTY_ENTITY: Record<string, QtyKind> = {
  IFCQUANTITYLENGTH: 'DAI',
  IFCQUANTITYAREA: 'DIEN_TICH',
  IFCQUANTITYVOLUME: 'THE_TICH',
  IFCQUANTITYWEIGHT: 'TRONG_LUONG',
  IFCQUANTITYCOUNT: 'SO_LUONG',
};
const UNIT_TYPE: Record<string, QtyKind> = { LENGTHUNIT: 'DAI', AREAUNIT: 'DIEN_TICH', VOLUMEUNIT: 'THE_TICH', MASSUNIT: 'TRONG_LUONG' };
const DIMENSION: Record<QtyKind, number> = { DAI: 1, DIEN_TICH: 2, THE_TICH: 3, TRONG_LUONG: 1, SO_LUONG: 0 };
const PREFIX_POW: Record<string, number> = { EXA: 18, PETA: 15, TERA: 12, GIGA: 9, MEGA: 6, KILO: 3, HECTO: 2, DECA: 1, DECI: -1, CENTI: -2, MILLI: -3, MICRO: -6, NANO: -9, PICO: -12, FEMTO: -15, ATTO: -18 };
const SI_NAME: Record<QtyKind, string | null> = { DAI: 'METRE', DIEN_TICH: 'SQUARE_METRE', THE_TICH: 'CUBIC_METRE', TRONG_LUONG: 'GRAM', SO_LUONG: null };

export interface ElementQuantity {
  /** Tên khối lượng trong tệp, ví dụ NetVolume, GrossArea, Length. */
  name: string;
  kind: QtyKind;
  /** Giá trị theo đơn vị SI cơ bản × 10^12. */
  value: bigint;
}

export interface IfcQuantityResult {
  /** Theo expressId cấu kiện. */
  byElement: Map<number, ElementQuantity[]>;
  /** Loại IFC (IFCWALL…) của cấu kiện có khối lượng. */
  typeOf: Map<number, string>;
  /** Số khối lượng bỏ qua vì đơn vị không phải SI (inch, foot…) hoặc giá trị không đọc được. */
  skipped: number;
}

/** Tách các câu lệnh STEP của phần DATA (kết thúc bằng `;` nằm ngoài chuỗi), kể cả câu lệnh viết trên nhiều dòng. */
export function* stepStatements(text: string): Generator<{ id: number; type: string; args: string }> {
  const start = text.search(/\bDATA\s*;/);
  let i = start < 0 ? 0 : text.indexOf(';', start) + 1;
  let from = i;
  let inString = false;
  for (; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "'") {
        if (text[i + 1] === "'") i += 1;
        else inString = false;
      }
      continue;
    }
    if (ch === "'") inString = true;
    else if (ch === ';') {
      const statement = text.slice(from, i).trim();
      from = i + 1;
      if (/^ENDSEC$/i.test(statement)) return;
      const match = /^#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(([\s\S]*)\)$/.exec(statement);
      if (match) yield { id: Number(match[1]), type: match[2].toUpperCase(), args: match[3] };
    }
  }
}

/** Tách tham số cấp ngoài cùng của một thực thể STEP (bỏ qua dấu phẩy trong ngoặc và trong chuỗi). */
export function splitStepArgs(args: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inString = false;
  let from = 0;
  for (let i = 0; i < args.length; i += 1) {
    const ch = args[i];
    if (inString) {
      if (ch === "'") {
        if (args[i + 1] === "'") i += 1;
        else inString = false;
      }
      continue;
    }
    if (ch === "'") inString = true;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      out.push(args.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(args.slice(from).trim());
  return out;
}

const refOf = (arg: string | undefined): number | null => {
  const m = /^#(\d+)$/.exec(arg ?? '');
  return m ? Number(m[1]) : null;
};
const refsOf = (arg: string | undefined): number[] => {
  const raw = (arg ?? '').trim();
  if (raw.startsWith('(') && raw.endsWith(')')) return splitStepArgs(raw.slice(1, -1)).map(refOf).filter((r): r is number => r !== null);
  const one = refOf(raw);
  return one === null ? [] : [one];
};
const enumOf = (arg: string | undefined): string | null => {
  const m = /^\.([A-Z0-9_]+)\.$/i.exec(arg ?? '');
  return m ? m[1].toUpperCase() : null;
};
const stringOf = (arg: string | undefined): string | null => {
  const m = /^'((?:[^']|'')*)'$/.exec(arg ?? '');
  return m ? m[1].replace(/''/g, "'") : null;
};

/**
 * Số thực STEP (`12.5`, `1.E-3`, `-0.25`, `3.`) nhân 10^`pow` → bigint, làm tròn nửa lên (theo trị tuyệt đối).
 * Bọc kiểu (`IFCVOLUMEMEASURE(1.5)`) cũng đọc được. Không đọc được thì `null`.
 */
export function stepRealScaled(arg: string, pow: number): bigint | null {
  const inner = /^[A-Z0-9_]+\((.*)\)$/i.exec(arg.trim());
  const raw = (inner ? inner[1] : arg).trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m || (!m[2] && !m[3])) return null;
  const [, sign, intPart = '', frac = '', exp = '0'] = m;
  const digits = BigInt(`${intPart}${frac}` || '0');
  const shift = Number(exp) - frac.length + pow;
  let value: bigint;
  if (shift >= 0) value = digits * 10n ** BigInt(shift);
  else {
    const div = 10n ** BigInt(-shift);
    value = (digits + div / 2n) / div;
  }
  return sign === '-' ? -value : value;
}

/** Giá trị × 10^12 → khối lượng 4 chữ số lẻ (bigint × 10.000), làm tròn nửa lên theo trị tuyệt đối. */
export function toQuantity4(value: bigint): bigint {
  const negative = value < 0n;
  const a = negative ? -value : value;
  const q = (a + ROUND_TO_4 / 2n) / ROUND_TO_4;
  return negative ? -q : q;
}

interface UnitInfo {
  kind: QtyKind;
  /** Lũy thừa 10 để đổi về đơn vị SI cơ bản (m, m², m³, kg); `null` khi không phải đơn vị SI. */
  pow: number | null;
}

function siUnit(args: string[]): UnitInfo | null {
  const kind = UNIT_TYPE[enumOf(args[1]) ?? ''];
  if (!kind) return null;
  const prefix = enumOf(args[2]);
  const name = enumOf(args[3]);
  if (name !== SI_NAME[kind]) return { kind, pow: null };
  const prefixPow = prefix ? PREFIX_POW[prefix] : 0;
  if (prefixPow === undefined) return { kind, pow: null };
  // Gam là đơn vị gốc của IfcSIUnit nhưng đơn vị in ra là kg.
  return { kind, pow: prefixPow * DIMENSION[kind] - (kind === 'TRONG_LUONG' ? 3 : 0) };
}

/** Đọc khối lượng của mọi cấu kiện trong tệp IFC (IFC2x3 và IFC4: giá trị là tham số thứ tư của IfcQuantity…). */
export function readIfcQuantities(text: string): IfcQuantityResult {
  const types = new Map<number, string>();
  const quantities = new Map<number, { kind: QtyKind; name: string; unitRef: number | null; raw: string }>();
  const elementQuantities = new Map<number, number[]>();
  const rels: { objects: number[]; defs: number[] }[] = [];
  const units = new Map<number, UnitInfo>();
  const assignments: number[][] = [];
  for (const { id, type, args } of stepStatements(text)) {
    types.set(id, type);
    const qtyKind = QTY_ENTITY[type];
    if (qtyKind) {
      const a = splitStepArgs(args);
      quantities.set(id, { kind: qtyKind, name: stringOf(a[0]) ?? '(không tên)', unitRef: refOf(a[2]), raw: a[3] ?? '' });
    } else if (type === 'IFCELEMENTQUANTITY') {
      elementQuantities.set(id, refsOf(splitStepArgs(args)[5]));
    } else if (type === 'IFCRELDEFINESBYPROPERTIES') {
      const a = splitStepArgs(args);
      rels.push({ objects: refsOf(a[4]), defs: refsOf(a[5]) });
    } else if (type === 'IFCSIUNIT') {
      const unit = siUnit(splitStepArgs(args));
      if (unit) units.set(id, unit);
    } else if (type === 'IFCCONVERSIONBASEDUNIT' || type === 'IFCCONVERSIONBASEDUNITWITHOFFSET') {
      const kind = UNIT_TYPE[enumOf(splitStepArgs(args)[1]) ?? ''];
      if (kind) units.set(id, { kind, pow: null });
    } else if (type === 'IFCUNITASSIGNMENT') {
      assignments.push(refsOf(splitStepArgs(args)[0]));
    }
  }
  // Đơn vị mặc định của dự án IFC; không khai báo thì coi là SI cơ bản (m, m², m³, kg).
  const projectPow: Record<QtyKind, number | null> = { DAI: 0, DIEN_TICH: 0, THE_TICH: 0, TRONG_LUONG: 0, SO_LUONG: 0 };
  for (const list of assignments) for (const ref of list) {
    const unit = units.get(ref);
    if (unit) projectPow[unit.kind] = unit.pow;
  }
  const byElement = new Map<number, ElementQuantity[]>();
  const typeOf = new Map<number, string>();
  let skipped = 0;
  const counted = new Set<number>();
  for (const rel of rels) {
    const qtyIds = rel.defs.flatMap((def) => elementQuantities.get(def) ?? []);
    if (!qtyIds.length) continue;
    for (const element of rel.objects) {
      const list = byElement.get(element) ?? [];
      for (const qid of qtyIds) {
        const q = quantities.get(qid);
        if (!q) continue;
        const own = q.unitRef !== null ? units.get(q.unitRef) : undefined;
        const pow = q.kind === 'SO_LUONG' ? 0 : own && own.kind === q.kind ? own.pow : projectPow[q.kind];
        const value = pow === null ? null : stepRealScaled(q.raw, IFC_QTY_SCALE_POW + pow);
        if (value === null) {
          if (!counted.has(qid)) skipped += 1;
          counted.add(qid);
          continue;
        }
        // Một cấu kiện có hai bộ khối lượng cùng tên khối lượng (ví dụ bộ chuẩn và bộ riêng): giữ cái đọc trước, không cộng trùng.
        if (list.some((item) => item.name === q.name && item.kind === q.kind)) continue;
        list.push({ name: q.name, kind: q.kind, value });
      }
      if (list.length) {
        byElement.set(element, list);
        typeOf.set(element, types.get(element) ?? 'KHONG_RO');
      }
    }
  }
  return { byElement, typeOf, skipped };
}
