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
    elements.push({ expressId, type, globalId: root[1], name: root[2] ? root[2].replace(/''/g, "'") : null });
    if (elements.length >= limit) {
      truncated = true;
      break;
    }
  }
  return { elements, truncated };
}
