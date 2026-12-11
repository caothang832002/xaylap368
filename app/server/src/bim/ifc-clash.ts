// VC-7 (docs/74): đọc hộp bao cấu kiện (AABB) từ tệp IFC STEP và kiểm xung đột giữa hai mô hình.
// Thuần TypeScript trên máy chủ, không cần WASM hay thư viện ngoài.
// Lưu ý nghiệp vụ: kiểm xung đột theo hộp bao chỉ là gợi ý để kỹ sư xem lại (hộp bao có thể giao nhau ngay cả khi khối thật không chạm).
import { decodeIfcString, IFC_INDEX_LIMIT } from './ifc-elements.js';

export const CLASH_LIMIT = 500;
export const CLASH_DISCLAIMER =
  'Kết quả kiểm xung đột theo hộp bao cấu kiện chỉ là gợi ý để kỹ sư xem lại, không thay thế kiểm tra thiết kế chi tiết.';

export interface Box3 {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface IfcElementBox {
  expressId: number;
  type: string;
  globalId: string | null;
  name: string | null;
  box: Box3;
}

export interface DetectedClash {
  expressIdA: number;
  globalIdA: string | null;
  typeA: string;
  nameA: string | null;
  expressIdB: number;
  globalIdB: string | null;
  typeB: string;
  nameB: string | null;
  penetrationMm: number;
  overlapXMm: number;
  overlapYMm: number;
  overlapZMm: number;
  centerXM: number;
  centerYM: number;
  centerZM: number;
}

interface StepEntity {
  id: number;
  type: string;
  rawArgs: string;
  args?: string[];
}

type Vec3 = [number, number, number];
interface Mat4 {
  /** Ma trận 3x3 theo hàng (row-major). */
  m: [number, number, number, number, number, number, number, number, number];
  t: Vec3;
}

const IDENTITY: Mat4 = { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };

const SKIP_NON_PHYSICAL = new Set([
  'IFCPROJECT',
  'IFCSITE',
  'IFCBUILDING',
  'IFCBUILDINGSTOREY',
  'IFCSPACE',
  'IFCOPENINGELEMENT',
  'IFCOPENINGSTANDARDCASE',
  'IFCFEATUREELEMENTSUBTRACTION',
  'IFCGRID',
  'IFCANNOTATION',
  'IFCVIRTUALELEMENT',
]);

const SKIP_TYPE_PREFIX =
  /^(IFCREL|IFCPROPERTY|IFCQUANTITY|IFCMATERIAL|IFCUNIT|IFCCONVERSION|IFCMEASURE|IFCOWNER|IFCPERSON|IFCORGANIZATION|IFCAPPLICATION|IFCGEOMETRIC|IFCCARTESIAN|IFCDIRECTION|IFCSHAPE|IFCSTYLED|IFCSURFACE|IFCPOLY|IFCEXTRUDED|IFCARBITRARY|IFCBOUNDING|IFCMAPPED|IFCBOOLEAN|IFCCIRCLE|IFCLINE|IFCFACE|IFCSHELL|IFCCOLOUR|IFCPRESENTATION|IFCLOCALPLACEMENT|IFCAXIS|IFCVERTEX|IFCEDGE|IFCINDEXED|IFCRECTANGLE|IFCTRIANGULATED|IFCSWEPT|IFCREPRESENTATION|IFCCLOSED|IFCOPEN|IFCCOMPOSITE|IFCTYPE|IFCSYSTEM|IFCGROUP|IFCZONE|IFCPRODUCTDEFINITION)/;

const SKIP_REP_IDENTIFIERS = new Set(['AXIS', 'ANNOTATION', 'SURVEYPOINTS', 'COG', 'REFERENCE']);

// --------------------------------------------------------------------------- Tách thực thể STEP

function parseStepEntities(text: string): Map<number, StepEntity> {
  const entities = new Map<number, StepEntity>();
  const dataIdx = text.indexOf('DATA;');
  const start = dataIdx >= 0 ? dataIdx + 5 : 0;
  const endIdx = dataIdx >= 0 ? text.indexOf('ENDSEC;', start) : -1;
  const body = endIdx >= 0 ? text.slice(start, endIdx) : text.slice(start);

  const len = body.length;
  let i = 0;
  while (i < len) {
    // Bỏ khoảng trắng và chú thích /* ... */
    while (i < len) {
      const ch = body.charCodeAt(i);
      if (ch <= 32) {
        i += 1;
        continue;
      }
      if (ch === 47 && body.charCodeAt(i + 1) === 42) {
        const close = body.indexOf('*/', i + 2);
        i = close >= 0 ? close + 2 : len;
        continue;
      }
      break;
    }
    if (i >= len) break;
    if (body.charCodeAt(i) !== 35) {
      // Không bắt đầu bằng '#', nhảy tới dấu ';' tiếp theo ngoài chuỗi
      i = advanceToSemicolon(body, i) + 1;
      continue;
    }
    const stmtEnd = advanceToSemicolon(body, i);
    const stmt = body.slice(i, stmtEnd).trim();
    i = stmtEnd + 1;

    const eq = stmt.indexOf('=');
    if (eq < 2) continue;
    const id = Number(stmt.slice(1, eq).trim());
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2_147_483_647) continue;
    const rest = stmt.slice(eq + 1).trim();
    const open = rest.indexOf('(');
    const close = rest.lastIndexOf(')');
    if (open <= 0 || close <= open) continue;
    const type = rest.slice(0, open).trim().toUpperCase();
    const rawArgs = rest.slice(open + 1, close);
    entities.set(id, { id, type, rawArgs });
  }
  return entities;
}

function advanceToSemicolon(src: string, from: number): number {
  let inStr = false;
  for (let i = from; i < src.length; i += 1) {
    const ch = src.charCodeAt(i);
    if (inStr) {
      if (ch === 39) {
        if (src.charCodeAt(i + 1) === 39) i += 1;
        else inStr = false;
      }
    } else if (ch === 39) {
      inStr = true;
    } else if (ch === 47 && src.charCodeAt(i + 1) === 42) {
      const close = src.indexOf('*/', i + 2);
      if (close < 0) return src.length;
      i = close + 1;
    } else if (ch === 59) {
      return i;
    }
  }
  return src.length;
}

function splitStepArgs(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inStr = false;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    if (inStr) {
      if (ch === 39) {
        if (raw.charCodeAt(i + 1) === 39) i += 1;
        else inStr = false;
      }
    } else if (ch === 39) {
      inStr = true;
    } else if (ch === 40) {
      depth += 1;
    } else if (ch === 41) {
      depth -= 1;
    } else if (ch === 44 && depth === 0) {
      out.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (start <= raw.length) out.push(raw.slice(start).trim());
  return out;
}

function entityArgs(ent: StepEntity): string[] {
  if (!ent.args) ent.args = splitStepArgs(ent.rawArgs);
  return ent.args;
}

function parseRef(tok: string | undefined): number | null {
  if (!tok || tok[0] !== '#') return null;
  const n = Number(tok.slice(1));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseRefList(tok: string | undefined): number[] {
  if (!tok || tok === '$' || tok === '*') return [];
  const inner = stripParens(tok);
  if (!inner) return [];
  const refs: number[] = [];
  for (const part of splitStepArgs(inner)) {
    const r = parseRef(part);
    if (r !== null) refs.push(r);
  }
  return refs;
}

function parseNum(tok: string | undefined): number | null {
  if (!tok || tok === '$' || tok === '*') return null;
  // Có thể bọc kiểu như IFCLENGTHMEASURE(1.5)
  const wrapped = tok.indexOf('(');
  const s = wrapped > 0 && tok.endsWith(')') ? tok.slice(wrapped + 1, -1).trim() : tok;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseNumList(tok: string | undefined): number[] {
  if (!tok || tok === '$' || tok === '*') return [];
  const inner = stripParens(tok);
  if (!inner) return [];
  const nums: number[] = [];
  for (const part of splitStepArgs(inner)) {
    const n = parseNum(part);
    if (n !== null) nums.push(n);
  }
  return nums;
}

function parseStr(tok: string | undefined): string | null {
  if (!tok || tok.length < 2 || tok[0] !== "'" || tok[tok.length - 1] !== "'") return null;
  return decodeIfcString(tok.slice(1, -1));
}

function stripParens(tok: string): string {
  const s = tok.trim();
  return s.startsWith('(') && s.endsWith(')') ? s.slice(1, -1).trim() : s;
}

// --------------------------------------------------------------------------- Đơn vị chiều dài → mét

const SI_PREFIX_SCALE: Record<string, number> = {
  '.MILLI.': 0.001,
  '.CENTI.': 0.01,
  '.DECI.': 0.1,
  '.DECA.': 10,
  '.HECTO.': 100,
  '.KILO.': 1000,
};

function detectLengthScaleToMetres(entities: Map<number, StepEntity>): number {
  const checkUnit = (id: number): number | null => {
    const ent = entities.get(id);
    if (!ent) return null;
    const args = entityArgs(ent);
    if (ent.type === 'IFCSIUNIT' && args[1]?.toUpperCase() === '.LENGTHUNIT.' && args[3]?.toUpperCase() === '.METRE.') {
      const prefix = args[2]?.toUpperCase() ?? '$';
      return prefix === '$' ? 1 : (SI_PREFIX_SCALE[prefix] ?? 1);
    }
    if (ent.type === 'IFCCONVERSIONBASEDUNIT' && args[1]?.toUpperCase() === '.LENGTHUNIT.') {
      const measureRef = parseRef(args[3]);
      if (measureRef !== null) {
        const mwu = entities.get(measureRef);
        if (mwu?.type === 'IFCMEASUREWITHUNIT') {
          const mArgs = entityArgs(mwu);
          const factor = parseNum(mArgs[0]);
          const baseRef = parseRef(mArgs[1]);
          const baseScale = baseRef !== null ? (checkUnit(baseRef) ?? 1) : 1;
          if (factor !== null && factor > 0) return factor * baseScale;
        }
      }
      const name = (parseStr(args[2]) ?? '').toUpperCase();
      if (name.includes('FOOT') || name.includes('FEET')) return 0.3048;
      if (name.includes('INCH')) return 0.0254;
    }
    return null;
  };

  for (const ent of entities.values()) {
    if (ent.type === 'IFCUNITASSIGNMENT') {
      for (const uid of parseRefList(entityArgs(ent)[0])) {
        const s = checkUnit(uid);
        if (s !== null) return s;
      }
    }
  }
  for (const ent of entities.values()) {
    if (ent.type === 'IFCSIUNIT' || ent.type === 'IFCCONVERSIONBASEDUNIT') {
      const s = checkUnit(ent.id);
      if (s !== null) return s;
    }
  }
  return 1;
}

// --------------------------------------------------------------------------- Toán học 3D & hộp bao

function normalize(v: Vec3): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-12) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function composeMat(a: Mat4, b: Mat4): Mat4 {
  const am = a.m;
  const bm = b.m;
  return {
    m: [
      am[0] * bm[0] + am[1] * bm[3] + am[2] * bm[6],
      am[0] * bm[1] + am[1] * bm[4] + am[2] * bm[7],
      am[0] * bm[2] + am[1] * bm[5] + am[2] * bm[8],
      am[3] * bm[0] + am[4] * bm[3] + am[5] * bm[6],
      am[3] * bm[1] + am[4] * bm[4] + am[5] * bm[7],
      am[3] * bm[2] + am[4] * bm[5] + am[5] * bm[8],
      am[6] * bm[0] + am[7] * bm[3] + am[8] * bm[6],
      am[6] * bm[1] + am[7] * bm[4] + am[8] * bm[7],
      am[6] * bm[2] + am[7] * bm[5] + am[8] * bm[8],
    ],
    t: [
      am[0] * b.t[0] + am[1] * b.t[1] + am[2] * b.t[2] + a.t[0],
      am[3] * b.t[0] + am[4] * b.t[1] + am[5] * b.t[2] + a.t[1],
      am[6] * b.t[0] + am[7] * b.t[1] + am[8] * b.t[2] + a.t[2],
    ],
  };
}

function applyMat(mat: Mat4, p: Vec3): Vec3 {
  const m = mat.m;
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + mat.t[0],
    m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + mat.t[1],
    m[6] * p[0] + m[7] * p[1] + m[8] * p[2] + mat.t[2],
  ];
}

function emptyBox(): Box3 {
  return { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
}

function expandPoint(box: Box3, p: Vec3): void {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(p[2])) return;
  if (p[0] < box.minX) box.minX = p[0];
  if (p[1] < box.minY) box.minY = p[1];
  if (p[2] < box.minZ) box.minZ = p[2];
  if (p[0] > box.maxX) box.maxX = p[0];
  if (p[1] > box.maxY) box.maxY = p[1];
  if (p[2] > box.maxZ) box.maxZ = p[2];
}

function isValidBox(box: Box3): boolean {
  return (
    Number.isFinite(box.minX) &&
    Number.isFinite(box.minY) &&
    Number.isFinite(box.minZ) &&
    Number.isFinite(box.maxX) &&
    Number.isFinite(box.maxY) &&
    Number.isFinite(box.maxZ) &&
    box.maxX >= box.minX &&
    box.maxY >= box.minY &&
    box.maxZ >= box.minZ
  );
}

// --------------------------------------------------------------------------- Đọc vị trí & hình học IFC

class IfcGeometryReader {
  private readonly placementCache = new Map<number, Mat4>();

  constructor(private readonly entities: Map<number, StepEntity>) {}

  point3(id: number | null): Vec3 | null {
    if (id === null) return null;
    const ent = this.entities.get(id);
    if (!ent || ent.type !== 'IFCCARTESIANPOINT') return null;
    const nums = parseNumList(entityArgs(ent)[0]);
    if (nums.length < 2) return null;
    return [nums[0]!, nums[1]!, nums[2] ?? 0];
  }

  dir3(id: number | null): Vec3 | null {
    if (id === null) return null;
    const ent = this.entities.get(id);
    if (!ent || ent.type !== 'IFCDIRECTION') return null;
    const nums = parseNumList(entityArgs(ent)[0]);
    if (nums.length < 2) return null;
    return normalize([nums[0]!, nums[1]!, nums[2] ?? 0]);
  }

  axisPlacement(id: number | null): Mat4 {
    if (id === null) return IDENTITY;
    const ent = this.entities.get(id);
    if (!ent) return IDENTITY;
    const args = entityArgs(ent);
    if (ent.type === 'IFCAXIS2PLACEMENT3D') {
      const origin = this.point3(parseRef(args[0])) ?? [0, 0, 0];
      const axis = this.dir3(parseRef(args[1]));
      const refDir = this.dir3(parseRef(args[2]));
      const z: Vec3 = axis ?? [0, 0, 1];
      let x: Vec3 | null = null;
      if (refDir) {
        const proj = dot(refDir, z);
        x = normalize([refDir[0] - proj * z[0], refDir[1] - proj * z[1], refDir[2] - proj * z[2]]);
      }
      if (!x) {
        const fallback: Vec3 = !axis ? [1, 0, 0] : Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        const proj = dot(fallback, z);
        x = normalize([fallback[0] - proj * z[0], fallback[1] - proj * z[1], fallback[2] - proj * z[2]]) ?? [1, 0, 0];
      }
      const y = cross(z, x);
      return { m: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: origin };
    }
    if (ent.type === 'IFCAXIS2PLACEMENT2D') {
      const origin = this.point3(parseRef(args[0])) ?? [0, 0, 0];
      const refDir = this.dir3(parseRef(args[1]));
      const x: Vec3 = refDir ? (normalize([refDir[0], refDir[1], 0]) ?? [1, 0, 0]) : [1, 0, 0];
      const y: Vec3 = [-x[1], x[0], 0];
      return { m: [x[0], y[0], 0, x[1], y[1], 0, 0, 0, 1], t: [origin[0], origin[1], 0] };
    }
    return IDENTITY;
  }

  transformOperator(id: number | null): Mat4 {
    if (id === null) return IDENTITY;
    const ent = this.entities.get(id);
    if (!ent) return IDENTITY;
    const args = entityArgs(ent);
    if (ent.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3D' || ent.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM') {
      const ax1 = this.dir3(parseRef(args[0])) ?? [1, 0, 0];
      const ax2Raw = this.dir3(parseRef(args[1]));
      const origin = this.point3(parseRef(args[2])) ?? [0, 0, 0];
      const s1 = parseNum(args[3]) ?? 1;
      const ax3Raw = this.dir3(parseRef(args[4]));
      const isNonUniform = ent.type === 'IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM';
      const s2 = isNonUniform ? (parseNum(args[5]) ?? s1) : s1;
      const s3 = isNonUniform ? (parseNum(args[6]) ?? s1) : s1;
      let y: Vec3;
      if (ax2Raw) {
        const proj = dot(ax2Raw, ax1);
        y = normalize([ax2Raw[0] - proj * ax1[0], ax2Raw[1] - proj * ax1[1], ax2Raw[2] - proj * ax1[2]]) ?? [0, 1, 0];
      } else {
        const fallback: Vec3 = Math.abs(ax1[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
        const proj = dot(fallback, ax1);
        y = normalize([fallback[0] - proj * ax1[0], fallback[1] - proj * ax1[1], fallback[2] - proj * ax1[2]]) ?? [0, 1, 0];
      }
      const zCross = cross(ax1, y);
      const z: Vec3 = ax3Raw && dot(ax3Raw, zCross) < 0 ? [-zCross[0], -zCross[1], -zCross[2]] : zCross;
      return {
        m: [ax1[0] * s1, y[0] * s2, z[0] * s3, ax1[1] * s1, y[1] * s2, z[1] * s3, ax1[2] * s1, y[2] * s2, z[2] * s3],
        t: origin,
      };
    }
    return IDENTITY;
  }

  localPlacement(id: number | null, visiting = new Set<number>()): Mat4 {
    if (id === null) return IDENTITY;
    const cached = this.placementCache.get(id);
    if (cached) return cached;
    if (visiting.has(id)) return IDENTITY;
    const ent = this.entities.get(id);
    if (!ent || ent.type !== 'IFCLOCALPLACEMENT') return IDENTITY;
    visiting.add(id);
    const args = entityArgs(ent);
    const parent = this.localPlacement(parseRef(args[0]), visiting);
    const rel = this.axisPlacement(parseRef(args[1]));
    const result = composeMat(parent, rel);
    this.placementCache.set(id, result);
    return result;
  }

  private profilePoints2D(profileId: number | null): [number, number][] {
    if (profileId === null) return [];
    const ent = this.entities.get(profileId);
    if (!ent) return [];
    const args = entityArgs(ent);
    const pos = this.axisPlacement(parseRef(args[2]));
    const xform2D = (pts: [number, number][]): [number, number][] =>
      pts.map(([x, y]) => {
        const p = applyMat(pos, [x, y, 0]);
        return [p[0], p[1]];
      });

    switch (ent.type) {
      case 'IFCRECTANGLEPROFILEDEF':
      case 'IFCRECTANGLEHOLLOWPROFILEDEF': {
        const dx = parseNum(args[3]);
        const dy = parseNum(args[4]);
        if (dx === null || dy === null) return [];
        const hx = Math.abs(dx) / 2;
        const hy = Math.abs(dy) / 2;
        return xform2D([
          [-hx, -hy],
          [hx, -hy],
          [hx, hy],
          [-hx, hy],
        ]);
      }
      case 'IFCCIRCLEPROFILEDEF':
      case 'IFCCIRCLEHOLLOWPROFILEDEF': {
        const r = parseNum(args[3]);
        if (r === null) return [];
        const ar = Math.abs(r);
        return xform2D([
          [-ar, -ar],
          [ar, -ar],
          [ar, ar],
          [-ar, ar],
        ]);
      }
      case 'IFCELLIPSEPROFILEDEF': {
        const a = parseNum(args[3]);
        const b = parseNum(args[4]);
        if (a === null || b === null) return [];
        return xform2D([
          [-Math.abs(a), -Math.abs(b)],
          [Math.abs(a), -Math.abs(b)],
          [Math.abs(a), Math.abs(b)],
          [-Math.abs(a), Math.abs(b)],
        ]);
      }
      case 'IFCISHAPEPROFILEDEF': {
        const w = parseNum(args[3]);
        const d = parseNum(args[4]);
        if (w === null || d === null) return [];
        const hw = Math.abs(w) / 2;
        const hd = Math.abs(d) / 2;
        return xform2D([
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ]);
      }
      case 'IFCLSHAPEPROFILEDEF':
      case 'IFCTSHAPEPROFILEDEF':
      case 'IFCUSHAPEPROFILEDEF':
      case 'IFCCSHAPEPROFILEDEF': {
        const d = parseNum(args[3]);
        const w = parseNum(args[4]) ?? d;
        if (d === null || w === null) return [];
        const hw = Math.abs(w) / 2;
        const hd = Math.abs(d) / 2;
        return xform2D([
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ]);
      }
      case 'IFCZSHAPEPROFILEDEF': {
        const d = parseNum(args[3]);
        const fw = parseNum(args[4]);
        if (d === null || fw === null) return [];
        const hw = Math.abs(fw);
        const hd = Math.abs(d) / 2;
        return xform2D([
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ]);
      }
      case 'IFCARBITRARYCLOSEDPROFILEDEF':
      case 'IFCARBITRARYPROFILEDEFWITHVOIDS': {
        const curvePts = this.curvePoints(parseRef(args[2]));
        return curvePts.map(([x, y]) => [x, y]);
      }
      default:
        return [];
    }
  }

  private pointList(id: number | null): Vec3[] {
    if (id === null) return [];
    const ent = this.entities.get(id);
    if (!ent) return [];
    if (ent.type === 'IFCCARTESIANPOINTLIST3D' || ent.type === 'IFCCARTESIANPOINTLIST2D') {
      const inner = stripParens(entityArgs(ent)[0] ?? '');
      if (!inner) return [];
      const out: Vec3[] = [];
      for (const tuple of splitStepArgs(inner)) {
        const nums = parseNumList(tuple);
        if (nums.length >= 2) out.push([nums[0]!, nums[1]!, nums[2] ?? 0]);
      }
      return out;
    }
    return [];
  }

  private curvePoints(curveId: number | null, depth = 0): Vec3[] {
    if (curveId === null || depth > 6) return [];
    const ent = this.entities.get(curveId);
    if (!ent) return [];
    const args = entityArgs(ent);
    if (ent.type === 'IFCPOLYLINE') {
      const out: Vec3[] = [];
      for (const pid of parseRefList(args[0])) {
        const p = this.point3(pid);
        if (p) out.push(p);
      }
      return out;
    }
    if (ent.type === 'IFCINDEXEDPOLYCURVE') {
      return this.pointList(parseRef(args[0]));
    }
    if (ent.type === 'IFCCOMPOSITECURVE') {
      const out: Vec3[] = [];
      for (const segId of parseRefList(args[0])) {
        const seg = this.entities.get(segId);
        if (!seg) continue;
        const parentCurve = parseRef(entityArgs(seg)[2]);
        for (const p of this.curvePoints(parentCurve, depth + 1)) out.push(p);
      }
      return out;
    }
    if (ent.type === 'IFCTRIMMEDCURVE') {
      const out: Vec3[] = [];
      for (const idx of [1, 2]) {
        const inner = stripParens(args[idx] ?? '');
        for (const tok of splitStepArgs(inner)) {
          const p = this.point3(parseRef(tok));
          if (p) out.push(p);
        }
      }
      if (out.length) return out;
      return this.curvePoints(parseRef(args[0]), depth + 1);
    }
    return [];
  }

  private collectFaces(shellId: number | null, mat: Mat4, box: Box3): void {
    if (shellId === null) return;
    const shell = this.entities.get(shellId);
    if (!shell) return;
    for (const faceId of parseRefList(entityArgs(shell)[0])) {
      const face = this.entities.get(faceId);
      if (!face) continue;
      for (const boundId of parseRefList(entityArgs(face)[0])) {
        const bound = this.entities.get(boundId);
        if (!bound) continue;
        const loopId = parseRef(entityArgs(bound)[0]);
        if (loopId === null) continue;
        const loop = this.entities.get(loopId);
        if (!loop) continue;
        if (loop.type === 'IFCPOLYLOOP') {
          for (const pid of parseRefList(entityArgs(loop)[0])) {
            const p = this.point3(pid);
            if (p) expandPoint(box, applyMat(mat, p));
          }
        }
      }
    }
  }

  private collectItem(itemId: number | null, mat: Mat4, box: Box3, depth = 0): void {
    if (itemId === null || depth > 8) return;
    const ent = this.entities.get(itemId);
    if (!ent) return;
    const args = entityArgs(ent);

    switch (ent.type) {
      case 'IFCBOUNDINGBOX': {
        const c = this.point3(parseRef(args[0]));
        const dx = parseNum(args[1]);
        const dy = parseNum(args[2]);
        const dz = parseNum(args[3]);
        if (!c || dx === null || dy === null || dz === null) return;
        for (const ox of [0, dx]) {
          for (const oy of [0, dy]) {
            for (const oz of [0, dz]) {
              expandPoint(box, applyMat(mat, [c[0] + ox, c[1] + oy, c[2] + oz]));
            }
          }
        }
        return;
      }
      case 'IFCEXTRUDEDAREASOLID': {
        const pts2d = this.profilePoints2D(parseRef(args[0]));
        if (!pts2d.length) return;
        const solidPos = this.axisPlacement(parseRef(args[1]));
        const dir = this.dir3(parseRef(args[2])) ?? [0, 0, 1];
        const extDepth = parseNum(args[3]);
        if (extDepth === null) return;
        const totalMat = composeMat(mat, solidPos);
        const shift: Vec3 = [dir[0] * extDepth, dir[1] * extDepth, dir[2] * extDepth];
        for (const [px, py] of pts2d) {
          expandPoint(box, applyMat(totalMat, [px, py, 0]));
          expandPoint(box, applyMat(totalMat, [px + shift[0], py + shift[1], shift[2]]));
        }
        return;
      }
      case 'IFCSWEPTDISKSOLID': {
        const pts = this.curvePoints(parseRef(args[0]));
        const r = Math.abs(parseNum(args[1]) ?? 0);
        if (!pts.length) return;
        const m = mat.m;
        const sx = Math.hypot(m[0], m[3], m[6]) * r;
        const sy = Math.hypot(m[1], m[4], m[7]) * r;
        const sz = Math.hypot(m[2], m[5], m[8]) * r;
        const rad = Math.max(sx, sy, sz);
        for (const p of pts) {
          const wp = applyMat(mat, p);
          expandPoint(box, [wp[0] - rad, wp[1] - rad, wp[2] - rad]);
          expandPoint(box, [wp[0] + rad, wp[1] + rad, wp[2] + rad]);
        }
        return;
      }
      case 'IFCFACETEDBREP': {
        this.collectFaces(parseRef(args[0]), mat, box);
        return;
      }
      case 'IFCSHELLBASEDSURFACEMODEL':
      case 'IFCFACEBASEDSURFACEMODEL': {
        for (const sid of parseRefList(args[0])) this.collectFaces(sid, mat, box);
        return;
      }
      case 'IFCTRIANGULATEDFACESET':
      case 'IFCPOLYGONALFACESET': {
        for (const p of this.pointList(parseRef(args[0]))) expandPoint(box, applyMat(mat, p));
        return;
      }
      case 'IFCBOOLEANRESULT':
      case 'IFCBOOLEANCLIPPINGRESULT': {
        const op = (args[0] ?? '').toUpperCase();
        this.collectItem(parseRef(args[1]), mat, box, depth + 1);
        if (op === '.UNION.') this.collectItem(parseRef(args[2]), mat, box, depth + 1);
        return;
      }
      case 'IFCMAPPEDITEM': {
        const mapId = parseRef(args[0]);
        if (mapId === null) return;
        const repMap = this.entities.get(mapId);
        if (!repMap || repMap.type !== 'IFCREPRESENTATIONMAP') return;
        const rmArgs = entityArgs(repMap);
        const originMat = this.axisPlacement(parseRef(rmArgs[0]));
        const targetMat = this.transformOperator(parseRef(args[1]));
        const nextMat = composeMat(composeMat(mat, targetMat), originMat);
        this.collectShapeRep(parseRef(rmArgs[1]), nextMat, box, depth + 1);
        return;
      }
      default:
        return;
    }
  }

  private collectShapeRep(repId: number | null, mat: Mat4, box: Box3, depth = 0): void {
    if (repId === null || depth > 8) return;
    const rep = this.entities.get(repId);
    if (!rep || rep.type !== 'IFCSHAPEREPRESENTATION') return;
    const args = entityArgs(rep);
    const identifier = (parseStr(args[1]) ?? '').toUpperCase();
    if (SKIP_REP_IDENTIFIERS.has(identifier)) return;
    for (const itemId of parseRefList(args[3])) {
      this.collectItem(itemId, mat, box, depth + 1);
    }
  }

  productBox(placementId: number | null, shapeId: number | null, scaleToM: number): Box3 | null {
    if (shapeId === null) return null;
    const shape = this.entities.get(shapeId);
    if (!shape || shape.type !== 'IFCPRODUCTDEFINITIONSHAPE') return null;
    const mat = this.localPlacement(placementId);
    const box = emptyBox();
    for (const repId of parseRefList(entityArgs(shape)[2])) {
      this.collectShapeRep(repId, mat, box, 0);
    }
    if (!isValidBox(box)) return null;
    return {
      minX: box.minX * scaleToM,
      minY: box.minY * scaleToM,
      minZ: box.minZ * scaleToM,
      maxX: box.maxX * scaleToM,
      maxY: box.maxY * scaleToM,
      maxZ: box.maxZ * scaleToM,
    };
  }
}

/** Đọc hộp bao cấu kiện vật lý (theo mét) từ văn bản IFC STEP. Bỏ qua cấu trúc không gian và lỗ mở. */
export function extractIfcBoundingBoxes(
  text: string,
  limit = IFC_INDEX_LIMIT,
): { boxes: IfcElementBox[]; totalElements: number; unitScaleToM: number; truncated: boolean } {
  const entities = parseStepEntities(text);
  const unitScaleToM = detectLengthScaleToMetres(entities);
  const reader = new IfcGeometryReader(entities);
  const boxes: IfcElementBox[] = [];
  let totalElements = 0;
  let truncated = false;

  for (const ent of entities.values()) {
    if (SKIP_NON_PHYSICAL.has(ent.type) || SKIP_TYPE_PREFIX.test(ent.type)) continue;
    const args = entityArgs(ent);
    if (args.length < 7) continue;
    const globalId = parseStr(args[0]);
    if (!globalId || !/^[0-9A-Za-z_$]{22}$/.test(globalId)) continue;
    const shapeId = parseRef(args[6]);
    if (shapeId === null) continue;
    totalElements += 1;
    const box = reader.productBox(parseRef(args[5]), shapeId, unitScaleToM);
    if (!box) continue;
    boxes.push({
      expressId: ent.id,
      type: ent.type,
      globalId,
      name: parseStr(args[2]),
      box,
    });
    if (boxes.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { boxes, totalElements, unitScaleToM, truncated };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const toMm = (v: number) => Math.max(1, Math.round(v * 1000));

/**
 * Kiểm xung đột giữa hai tập hộp bao cấu kiện (theo mét) bằng quét theo trục X (sweep-and-prune).
 * Hai cấu kiện chỉ chạm mặt (độ chồng ≤ 0 hoặc ≤ dung sai) không tính là xung đột.
 */
export function detectBoxClashes(
  boxesA: readonly IfcElementBox[],
  boxesB: readonly IfcElementBox[],
  options: { toleranceMm?: number; limit?: number } = {},
): { clashes: DetectedClash[]; truncated: boolean } {
  const toleranceMm = Math.max(0, Math.round(options.toleranceMm ?? 0));
  const limit = Math.max(1, Math.min(options.limit ?? CLASH_LIMIT, 2000));
  // Ngưỡng tối thiểu 0,1 mm để tránh báo nhầm các cấu kiện đặt sát mặt nhau do sai số dấu phẩy động.
  const eps = Math.max(toleranceMm / 1000, 1e-4);

  const sortedA = [...boxesA].sort((a, b) => a.box.minX - b.box.minX);
  const sortedB = [...boxesB].sort((a, b) => a.box.minX - b.box.minX);

  const internalCap = Math.max(limit * 4, 2000);
  const found: DetectedClash[] = [];
  let truncated = false;

  for (let i = 0; i < sortedA.length; i += 1) {
    const a = sortedA[i]!;
    const ab = a.box;
    for (let j = 0; j < sortedB.length; j += 1) {
      const b = sortedB[j]!;
      const bb = b.box;
      if (bb.minX >= ab.maxX - eps) break;
      if (bb.maxX <= ab.minX + eps) continue;

      const ox = Math.min(ab.maxX, bb.maxX) - Math.max(ab.minX, bb.minX);
      if (ox <= eps) continue;
      const oy = Math.min(ab.maxY, bb.maxY) - Math.max(ab.minY, bb.minY);
      if (oy <= eps) continue;
      const oz = Math.min(ab.maxZ, bb.maxZ) - Math.max(ab.minZ, bb.minZ);
      if (oz <= eps) continue;

      const ix0 = Math.max(ab.minX, bb.minX);
      const ix1 = Math.min(ab.maxX, bb.maxX);
      const iy0 = Math.max(ab.minY, bb.minY);
      const iy1 = Math.min(ab.maxY, bb.maxY);
      const iz0 = Math.max(ab.minZ, bb.minZ);
      const iz1 = Math.min(ab.maxZ, bb.maxZ);

      found.push({
        expressIdA: a.expressId,
        globalIdA: a.globalId,
        typeA: a.type,
        nameA: a.name,
        expressIdB: b.expressId,
        globalIdB: b.globalId,
        typeB: b.type,
        nameB: b.name,
        penetrationMm: toMm(Math.min(ox, oy, oz)),
        overlapXMm: toMm(ox),
        overlapYMm: toMm(oy),
        overlapZMm: toMm(oz),
        centerXM: round3((ix0 + ix1) / 2),
        centerYM: round3((iy0 + iy1) / 2),
        centerZM: round3((iz0 + iz1) / 2),
      });
      if (found.length > internalCap) {
        truncated = true;
        break;
      }
    }
    if (truncated) break;
  }

  found.sort((x, y) => y.penetrationMm - x.penetrationMm || x.expressIdA - y.expressIdA || x.expressIdB - y.expressIdB);
  if (found.length > limit) {
    truncated = true;
    return { clashes: found.slice(0, limit), truncated };
  }
  return { clashes: found, truncated };
}
