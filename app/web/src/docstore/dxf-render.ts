// VC-6 (docs/74): dựng hình vẽ từ tệp DXF đã đọc (thư viện dxf-parser, MIT — docs/33) thành các nét SVG để xem trên trình duyệt.
// Hàm thuần, không vẽ lên màn hình: cung, tròn, elip, đoạn cong (bulge) đổi thành đường gấp khúc nên đúng cả khi khối bị co giãn lệch.
// Hỗ trợ: LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, ELLIPSE, SPLINE (nối điểm điều khiển/điểm khớp), POINT, SOLID, 3DFACE, TEXT, MTEXT,
// ATTDEF, INSERT (khối lồng nhau tối đa 4 tầng, có hàng cột). Loại khác (kích thước, mặt tô...) đếm vào "chưa hiện" để báo người xem.
// Đây là bản xem tham khảo; bản vẽ gốc vẫn là tệp tải về.
import type { IDxf, IEntity, IPoint } from 'dxf-parser';

/** Ma trận biến đổi 2 chiều [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type M = [number, number, number, number, number, number];
const IDENTITY: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const rad = (deg: number) => (deg * Math.PI) / 180;

export interface DxfText {
  x: number;
  y: number;
  /** Chiều cao chữ theo đơn vị bản vẽ. */
  h: number;
  /** Góc quay theo độ, đã đổi chiều cho tọa độ SVG (trục y hướng xuống). */
  rot: number;
  value: string;
}
export interface DxfLayerGroup {
  layer: string;
  color: string;
  /** Các nét gộp chung một chuỗi đường SVG. */
  d: string;
  fills: string[];
  texts: DxfText[];
}
export interface DxfScene {
  groups: DxfLayerGroup[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  layers: { name: string; count: number }[];
  /** Số đối tượng chưa hiện theo loại. */
  skipped: Record<string, number>;
  drawn: number;
  /** Dừng sớm vì quá nhiều đối tượng. */
  truncated: boolean;
}

/** Màu số nguyên 0xRRGGBB → CSS; trắng hoặc đen (màu 7 của AutoCAD) dùng màu chữ hiện hành để thấy trên cả nền sáng và tối. */
export function cssColor(value: number | undefined | null): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return 'currentColor';
  const v = value & 0xffffff;
  if (v === 0xffffff || v === 0) return 'currentColor';
  return `#${v.toString(16).padStart(6, '0')}`;
}

/** Bỏ mã định dạng của MTEXT (\P xuống dòng, {\f...;}, \H...;, \U+XXXX). */
export function plainMtext(raw: string): string {
  return decodeUnicodeEscapes(raw)
    .replace(/\\P/g, '\n')
    .replace(/\\[~]/g, ' ')
    .replace(/\\[ACcFfHhQTWp][^;\\{}]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, '$1/$2')
    .replace(/[{}]/g, '')
    .replace(/\\\\/g, '\\')
    .trim();
}
export function decodeUnicodeEscapes(raw: string): string {
  return raw.replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))).replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±');
}

/** Điểm trên cung tròn (góc theo radian, ngược chiều kim đồng hồ từ a0 tới a1). */
function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number): [number, number][] {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += Math.PI * 2;
  const n = Math.max(8, Math.ceil((sweep / (Math.PI * 2)) * 72));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + (sweep * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as [number, number];
  });
}

/** Điểm của đoạn có độ phình (bulge) giữa hai đỉnh đa tuyến; bulge = tan(góc ở tâm / 4), dương là ngược chiều kim đồng hồ. */
export function bulgePoints(x1: number, y1: number, x2: number, y2: number, bulge: number): [number, number][] {
  if (!bulge || Math.abs(bulge) < 1e-9) return [[x2, y2]];
  const chord = Math.hypot(x2 - x1, y2 - y1);
  if (chord < 1e-12) return [[x2, y2]];
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const d = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * (Math.abs(theta) > Math.PI ? -1 : 1);
  const nx = -(y2 - y1) / chord;
  const ny = (x2 - x1) / chord;
  const sign = bulge > 0 ? 1 : -1;
  const cx = mx + sign * nx * d;
  const cy = my + sign * ny * d;
  const a0 = Math.atan2(y1 - cy, x1 - cx);
  const n = Math.max(4, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * 72));
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + (theta * (i + 1)) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as [number, number];
  });
}

interface Ctx {
  dxf: IDxf;
  groups: Map<string, DxfLayerGroup>;
  layerCount: Map<string, number>;
  skipped: Record<string, number>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  drawn: number;
  limit: number;
  truncated: boolean;
}

/** Tọa độ SVG: lật trục y (DXF hướng lên, SVG hướng xuống). */
const FLIP: M = [1, 0, 0, -1, 0, 0];

export function sceneFromDxf(dxf: IDxf, options: { maxEntities?: number; maxDepth?: number } = {}): DxfScene {
  const ctx: Ctx = { dxf, groups: new Map(), layerCount: new Map(), skipped: {}, bounds: null, drawn: 0, limit: options.maxEntities ?? 300_000, truncated: false };
  for (const e of dxf.entities ?? []) {
    if (ctx.truncated) break;
    if ((e as { inPaperSpace?: boolean }).inPaperSpace) continue; // chỉ không gian mô hình
    drawEntity(ctx, e, FLIP, null, 0, options.maxDepth ?? 4);
  }
  const layers = [...ctx.layerCount.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return { groups: [...ctx.groups.values()], bounds: ctx.bounds, layers, skipped: ctx.skipped, drawn: ctx.drawn, truncated: ctx.truncated };
}

function layerColor(ctx: Ctx, layer: string): number | undefined {
  return ctx.dxf.tables?.layer?.layers?.[layer]?.color;
}

function groupOf(ctx: Ctx, e: IEntity, parentLayer: string | null): DxfLayerGroup {
  // Lớp "0" trong khối lấy lớp của khối cha (quy ước AutoCAD).
  const layer = e.layer && !(e.layer === '0' && parentLayer) ? e.layer : (parentLayer ?? e.layer ?? '0');
  const byLayer = e.colorIndex === undefined || e.colorIndex === 256 || (e.colorIndex === 0 && parentLayer !== null);
  const color = cssColor(byLayer ? layerColor(ctx, layer) : e.color);
  const key = `${layer}\u0000${color}`;
  let g = ctx.groups.get(key);
  if (!g) {
    g = { layer, color, d: '', fills: [], texts: [] };
    ctx.groups.set(key, g);
  }
  return g;
}

function grow(ctx: Ctx, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const b = ctx.bounds;
  if (!b) ctx.bounds = { minX: x, minY: y, maxX: x, maxY: y };
  else {
    if (x < b.minX) b.minX = x;
    if (y < b.minY) b.minY = y;
    if (x > b.maxX) b.maxX = x;
    if (y > b.maxY) b.maxY = y;
  }
}

const fmt = (v: number) => (Math.abs(v) < 1e-9 ? '0' : Number(v.toFixed(4)).toString());

function polyline(ctx: Ctx, g: DxfLayerGroup, m: M, pts: [number, number][], closed: boolean) {
  if (pts.length < 2) return;
  let d = '';
  pts.forEach(([x, y], i) => {
    const [tx, ty] = apply(m, x, y);
    grow(ctx, tx, ty);
    d += `${i ? 'L' : 'M'}${fmt(tx)} ${fmt(ty)}`;
  });
  g.d += closed ? `${d}Z` : d;
}

function countLayer(ctx: Ctx, layer: string) {
  ctx.layerCount.set(layer, (ctx.layerCount.get(layer) ?? 0) + 1);
}

function drawEntity(ctx: Ctx, e: IEntity, m: M, parentLayer: string | null, depth: number, maxDepth: number) {
  if (ctx.drawn >= ctx.limit) {
    ctx.truncated = true;
    return;
  }
  const any = e as unknown as Record<string, unknown>;
  const g = () => groupOf(ctx, e, parentLayer);
  const done = (grp: DxfLayerGroup) => {
    ctx.drawn += 1;
    countLayer(ctx, grp.layer);
  };
  const p = (pt: IPoint | undefined) => [pt?.x ?? 0, pt?.y ?? 0] as [number, number];
  switch (e.type) {
    case 'LINE': {
      const v = (any.vertices as IPoint[]) ?? [];
      const grp = g();
      polyline(ctx, grp, m, v.map(p), false);
      done(grp);
      return;
    }
    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const v = ((any.vertices as (IPoint & { bulge?: number })[]) ?? []).filter((x) => x && Number.isFinite(x.x));
      if (v.length < 2) return;
      const closed = Boolean(any.shape);
      const pts: [number, number][] = [[v[0]!.x, v[0]!.y]];
      const last = closed ? v.length : v.length - 1;
      for (let i = 0; i < last; i++) {
        const a = v[i]!;
        const b = v[(i + 1) % v.length]!;
        pts.push(...bulgePoints(a.x, a.y, b.x, b.y, a.bulge ?? 0));
      }
      const grp = g();
      polyline(ctx, grp, m, pts, closed);
      done(grp);
      return;
    }
    case 'CIRCLE':
    case 'ARC': {
      const c = p(any.center as IPoint);
      const r = Number(any.radius) || 0;
      if (r <= 0) return;
      const full = e.type === 'CIRCLE';
      const pts = arcPoints(c[0], c[1], r, full ? 0 : Number(any.startAngle) || 0, full ? Math.PI * 2 : Number(any.endAngle) || 0);
      const grp = g();
      polyline(ctx, grp, m, pts, full);
      done(grp);
      return;
    }
    case 'ELLIPSE': {
      const c = p(any.center as IPoint);
      const major = p(any.majorAxisEndPoint as IPoint);
      const ratio = Number(any.axisRatio) || 1;
      const a = Math.hypot(major[0], major[1]);
      if (a <= 0) return;
      const rot = Math.atan2(major[1], major[0]);
      const s0 = Number(any.startAngle) || 0;
      let s1 = Number(any.endAngle);
      if (!Number.isFinite(s1) || s1 === s0) s1 = s0 + Math.PI * 2;
      const local = arcPoints(0, 0, 1, s0, s1).map(([x, y]) => [x * a, y * a * ratio] as [number, number]);
      const em: M = [Math.cos(rot), Math.sin(rot), -Math.sin(rot), Math.cos(rot), c[0], c[1]];
      const grp = g();
      polyline(ctx, grp, mul(m, em), local, Math.abs(s1 - s0 - Math.PI * 2) < 1e-6);
      done(grp);
      return;
    }
    case 'SPLINE': {
      const pts = ((any.fitPoints as IPoint[] | undefined)?.length ? (any.fitPoints as IPoint[]) : ((any.controlPoints as IPoint[]) ?? [])).map(p);
      if (pts.length < 2) return;
      const grp = g();
      polyline(ctx, grp, m, pts, Boolean(any.closed));
      done(grp);
      return;
    }
    case 'POINT': {
      const [x, y] = apply(m, ...p(any.position as IPoint));
      grow(ctx, x, y);
      const grp = g();
      grp.d += `M${fmt(x)} ${fmt(y)}h0.0001`;
      done(grp);
      return;
    }
    case 'SOLID':
    case '3DFACE': {
      const raw = ((any.points as IPoint[]) ?? (any.vertices as IPoint[]) ?? []).map(p);
      // SOLID lưu đỉnh theo thứ tự 1-2-4-3.
      const pts = e.type === 'SOLID' && raw.length === 4 ? [raw[0]!, raw[1]!, raw[3]!, raw[2]!] : raw;
      if (pts.length < 3) return;
      const grp = g();
      let d = '';
      pts.forEach(([x0, y0], i) => {
        const [x, y] = apply(m, x0, y0);
        grow(ctx, x, y);
        d += `${i ? 'L' : 'M'}${fmt(x)} ${fmt(y)}`;
      });
      grp.fills.push(`${d}Z`);
      done(grp);
      return;
    }
    case 'TEXT':
    case 'MTEXT':
    case 'ATTDEF': {
      const isM = e.type === 'MTEXT';
      const value = isM ? plainMtext(String(any.text ?? '')) : decodeUnicodeEscapes(String(any.text ?? ''));
      if (!value) return;
      const pos = p((isM ? any.position : (any.startPoint ?? any.position)) as IPoint);
      const h0 = Number(isM ? any.height : any.textHeight) || 1;
      let rotDeg = Number(any.rotation) || 0;
      if (isM && any.directionVector) {
        const dv = any.directionVector as IPoint;
        if (dv.x || dv.y) rotDeg = (Math.atan2(dv.y, dv.x) * 180) / Math.PI;
      }
      const [x, y] = apply(m, pos[0], pos[1]);
      // Hướng chữ sau biến đổi: lấy véc-tơ đơn vị theo góc chữ qua ma trận.
      const [ux, uy] = [m[0] * Math.cos(rad(rotDeg)) + m[2] * Math.sin(rad(rotDeg)), m[1] * Math.cos(rad(rotDeg)) + m[3] * Math.sin(rad(rotDeg))];
      const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      grow(ctx, x, y);
      const grp = g();
      grp.texts.push({ x, y, h: h0 * scale, rot: (Math.atan2(uy, ux) * 180) / Math.PI, value });
      done(grp);
      return;
    }
    case 'INSERT': {
      if (depth >= maxDepth) {
        ctx.skipped['KHOI_LONG_QUA_SAU'] = (ctx.skipped['KHOI_LONG_QUA_SAU'] ?? 0) + 1;
        return;
      }
      const block = ctx.dxf.blocks?.[String(any.name)];
      if (!block) {
        ctx.skipped['KHOI_KHONG_CO'] = (ctx.skipped['KHOI_KHONG_CO'] ?? 0) + 1;
        return;
      }
      const pos = p(any.position as IPoint);
      const sx = Number(any.xScale ?? 1) || 1;
      const sy = Number(any.yScale ?? 1) || 1;
      const r = rad(Number(any.rotation) || 0);
      const base = p(block.position);
      const cols = Math.max(1, Number(any.columnCount) || 1);
      const rows = Math.max(1, Number(any.rowCount) || 1);
      const layer = e.layer && !(e.layer === '0' && parentLayer) ? e.layer : (parentLayer ?? e.layer ?? '0');
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          const ox = j * (Number(any.columnSpacing) || 0);
          const oy = i * (Number(any.rowSpacing) || 0);
          // vị trí → quay → co giãn → trừ điểm gốc khối; hàng cột dịch trong hệ đã quay.
          const t: M = mul(mul([1, 0, 0, 1, pos[0], pos[1]], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [sx, 0, 0, sy, ox - base[0] * sx, oy - base[1] * sy]);
          const child = mul(m, t);
          for (const be of block.entities ?? []) {
            if (ctx.truncated) return;
            drawEntity(ctx, be, child, layer, depth + 1, maxDepth);
          }
        }
      }
      return;
    }
    default:
      ctx.skipped[e.type] = (ctx.skipped[e.type] ?? 0) + 1;
  }
}

/** Khung nhìn vừa bản vẽ, chừa lề 2%. */
export function fitViewBox(bounds: DxfScene['bounds']): { x: number; y: number; w: number; h: number } {
  if (!bounds) return { x: 0, y: 0, w: 100, h: 100 };
  const w = Math.max(bounds.maxX - bounds.minX, 1e-6);
  const h = Math.max(bounds.maxY - bounds.minY, 1e-6);
  const pad = Math.max(w, h) * 0.02;
  return { x: bounds.minX - pad, y: bounds.minY - pad, w: w + pad * 2, h: h + pad * 2 };
}

/** Chọn bảng mã đọc tệp: bản từ AutoCAD 2007 (AC1021) trở đi là UTF-8; cũ hơn theo $DWGCODEPAGE (ANSI_1258 tiếng Việt). */
export function dxfEncoding(head: string): string {
  const ver = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(head)?.[1];
  if (ver && ver >= 'AC1021') return 'utf-8';
  const cp = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*ANSI_(\d{3,4})/i.exec(head)?.[1];
  return cp ? `windows-${cp}` : 'utf-8';
}

export function decodeDxf(bytes: ArrayBuffer): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 8192));
  const enc = dxfEncoding(head);
  try {
    return new TextDecoder(enc).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export const SKIPPED_LABELS: Record<string, string> = {
  DIMENSION: 'kích thước',
  HATCH: 'mặt tô',
  KHOI_KHONG_CO: 'khối không tìm thấy',
  KHOI_LONG_QUA_SAU: 'khối lồng quá 4 tầng',
};
