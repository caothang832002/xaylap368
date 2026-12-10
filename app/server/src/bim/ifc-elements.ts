// docs/71: đọc phần tử IFC từ tệp STEP khi mỗi thực thể nằm trên một dòng.
// Bộ xem 3D (web-ifc) đọc hình học. Chỉ mục này để ghim và gắn tiến độ mà không mở WASM.

export interface IfcElement {
  expressId: number;
  type: string;
  globalId: string | null;
  name: string | null;
}

const SKIP = /^(IFCREL|IFCPROPERTY|IFCQUANTITY|IFCMATERIAL|IFCUNIT|IFCCONVERSION|IFCMEASURE|IFCOWNER|IFCPERSON|IFCORGANIZATION|IFCAPPLICATION|IFCGEOMETRIC|IFCCARTESIAN|IFCDIRECTION|IFCSHAPE|IFCSTYLED|IFCSURFACE|IFCPOLY|IFCEXTRUDED|IFCARBITRARY|IFCBOUNDING|IFCMAPPED|IFCBOOLEAN|IFCCIRCLE|IFCLINE|IFCFACE|IFCSHELL|IFCCOLOUR|IFCPRESENTATION|IFCLOCALPLACEMENT|IFCAXIS|IFCVERTEX|IFCEDGE|IFCINDEXED)/;

const LINE = /^#(\d+)\s*=\s*([A-Z0-9_]+)\((.*)\)\s*;\s*$/;
const ROOT = /^'([0-9A-Za-z_$]{22})'\s*,\s*#\d+\s*,\s*(?:'((?:[^']|'')*)'|\$)/;

export const IFC_INDEX_LIMIT = 5000;

/**
 * Giải mã chuỗi STEP (ISO 10303-21 mục 7.3.3): \X2\…\X0\ (UTF-16, 4 số hex mỗi ký tự), \X4\…\X0\ (8 số hex),
 * \X\hh (ISO 8859-1), \S\c (ký tự + 128), \P…\ (đổi bảng mã, bỏ qua), \\ và ''. Revit, Tekla xuất tên tiếng Việt theo kiểu này.
 */
export function decodeIfcString(raw: string): string {
  return raw
    .replace(/\\X2\\([0-9A-Fa-f]*)\\X0\\|\\X4\\([0-9A-Fa-f]*)\\X0\\|\\X\\([0-9A-Fa-f]{2})|\\S\\(.)|\\P[A-I]\\|\\\\/g, (whole, x2?: string, x4?: string, x?: string, sChar?: string) => {
      if (x2 !== undefined) return String.fromCharCode(...(x2.match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)));
      if (x4 !== undefined) return String.fromCodePoint(...(x4.match(/.{8}/g) ?? []).map((h) => parseInt(h, 16)).filter((c) => c <= 0x10ffff));
      if (x !== undefined) return String.fromCharCode(parseInt(x, 16));
      if (sChar !== undefined) return String.fromCharCode(sChar.charCodeAt(0) + 128);
      if (whole === '\\\\') return '\\';
      return '';
    })
    .replace(/''/g, "'");
}

export function isIfcBytes(buf: Buffer): boolean {
  return buf.subarray(0, 400).toString('utf8').includes('ISO-10303-21');
}

/** Đọc phần tử có GlobalId kiểu IfcRoot. Bỏ qua hình học và quan hệ. */
export function readIfcElements(text: string, limit = IFC_INDEX_LIMIT): { elements: IfcElement[]; truncated: boolean } {
  const elements: IfcElement[] = [];
  let truncated = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('#')) continue;
    const match = LINE.exec(line);
    if (!match) continue;
    const type = match[2];
    if (SKIP.test(type)) continue;
    const root = ROOT.exec(match[3]);
    if (!root) continue;
    const expressId = Number(match[1]);
    if (!Number.isSafeInteger(expressId) || expressId > 2_147_483_647) continue;
    elements.push({ expressId, type, globalId: root[1], name: root[2] ? decodeIfcString(root[2]) : null });
    if (elements.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { elements, truncated };
}
