// SX-8 (docs/73): so sánh lớp chữ của hai phiên bản bản vẽ PDF và kiểm ghi chú, đánh dấu.
// Tọa độ là phần vạn của trang (0 = mép trái / mép trên, 10000 = mép phải / mép dưới), cùng quy ước với ghim bản vẽ.
// Không vẽ trang PDF, không dùng canvas: chỉ so hộp chữ. Tiền không nằm ở phần này.

export const SAME_PLACE_BP = 200;
export const MIN_MARK_BP = 50;
export const MAX_COMPARE_PAGES = 30;
export const MAX_TEXT_CHARS = 180;

export type DiffKind = 'THEM' | 'MAT' | 'DOI';

export interface TextBox {
  text: string;
  xBp: number;
  yBp: number;
  wBp: number;
  hBp: number;
}

export interface PdfPageBoxes {
  page: number;
  widthPt: number;
  heightPt: number;
  boxes: TextBox[];
  truncated: boolean;
}

export interface DiffRegion {
  kind: DiffKind;
  text: string;
  xBp: number;
  yBp: number;
  wBp: number;
  hBp: number;
  fromXBp: number | null;
  fromYBp: number | null;
}

export interface PageDiff {
  page: number;
  widthPt: number;
  heightPt: number;
  sizeDiffers: boolean;
  regions: DiffRegion[];
  truncated: boolean;
}

export interface DrawingDiff {
  pages: PageDiff[];
  truncatedPages: boolean;
  hasText: boolean;
  added: number;
  removed: number;
  moved: number;
  sizeDiffers: boolean;
  /** GY-0033: số mảnh chữ có ở cả hai tệp. */
  kept: number;
  pageCountA: number;
  pageCountB: number;
}

export type MarkupKind = 'GHI_CHU' | 'KHUNG' | 'TO' | 'MUI_TEN';

export interface MarkupDraft {
  kind: MarkupKind;
  xBp: number;
  yBp: number;
  wBp: number;
  hBp: number;
  x2Bp: number | null;
  y2Bp: number | null;
  text: string | null;
}

const SAME_PLACE_BP2 = SAME_PLACE_BP * SAME_PLACE_BP;
const MIN_MARK_BP2 = MIN_MARK_BP * MIN_MARK_BP;
/** Nhóm chữ lặp lại nhiều thì ghép theo cặp gần nhất toàn cục (đủ cho số lần lặp trên một bản vẽ). */
const GLOBAL_MATCH_LIMIT = 40;

export function normalizeDrawingText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function clampBp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(10_000, Math.max(0, Math.round(value)));
}

function dist2(a: { xBp: number; yBp: number }, b: { xBp: number; yBp: number }): number {
  const dx = a.xBp - b.xBp;
  const dy = a.yBp - b.yBp;
  return dx * dx + dy * dy;
}

function clipText(text: string): string {
  return text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}…` : text;
}

function regionOf(kind: DiffKind, box: TextBox, from: { xBp: number; yBp: number } | null): DiffRegion {
  const xBp = clampBp(box.xBp);
  const yBp = clampBp(box.yBp);
  const wBp = Math.min(Math.max(clampBp(box.wBp), 40), 10_000 - xBp);
  const hBp = Math.min(Math.max(clampBp(box.hBp), 40), 10_000 - yBp);
  return {
    kind,
    text: clipText(box.text),
    xBp,
    yBp,
    wBp,
    hBp,
    fromXBp: from ? clampBp(from.xBp) : null,
    fromYBp: from ? clampBp(from.yBp) : null,
  };
}

interface Pair {
  a: number;
  b: number;
  d: number;
}

/** Ghép các hộp cùng chữ. Ưu tiên cặp gần nhau nhất để nhãn lặp (cùng một số) không bị nhận nhầm là dời chỗ. */
function matchBoxes(aIndexes: number[], bIndexes: number[], aBoxes: TextBox[], bBoxes: TextBox[]): { pairs: Pair[]; leftA: number[]; leftB: number[] } {
  const openA = [...aIndexes];
  const openB = [...bIndexes];
  const pairs: Pair[] = [];
  const global = openA.length <= GLOBAL_MATCH_LIMIT && openB.length <= GLOBAL_MATCH_LIMIT;
  while (openA.length && openB.length) {
    let bestI = 0;
    let bestJ = 0;
    let bestD = Number.POSITIVE_INFINITY;
    const aScan = global ? openA.length : 1;
    for (let i = 0; i < aScan; i += 1) {
      for (let j = 0; j < openB.length; j += 1) {
        const d = dist2(aBoxes[openA[i]]!, bBoxes[openB[j]]!);
        if (d < bestD) {
          bestD = d;
          bestI = i;
          bestJ = j;
        }
      }
    }
    pairs.push({ a: openA[bestI]!, b: openB[bestJ]!, d: bestD });
    openA.splice(bestI, 1);
    openB.splice(bestJ, 1);
  }
  return { pairs, leftA: openA, leftB: openB };
}

export function comparePageBoxes(aRaw: TextBox[], bRaw: TextBox[]): DiffRegion[] {
  const aBoxes = aRaw.map((box) => ({ ...box, text: normalizeDrawingText(box.text) })).filter((box) => box.text.length > 0);
  const bBoxes = bRaw.map((box) => ({ ...box, text: normalizeDrawingText(box.text) })).filter((box) => box.text.length > 0);
  const group = (boxes: TextBox[]) => {
    const map = new Map<string, number[]>();
    boxes.forEach((box, index) => {
      const list = map.get(box.text) ?? [];
      list.push(index);
      map.set(box.text, list);
    });
    return map;
  };
  const aByText = group(aBoxes);
  const bByText = group(bBoxes);
  const regions: DiffRegion[] = [];
  const texts = new Set([...aByText.keys(), ...bByText.keys()]);
  for (const text of texts) {
    const { pairs, leftA, leftB } = matchBoxes(aByText.get(text) ?? [], bByText.get(text) ?? [], aBoxes, bBoxes);
    for (const pair of pairs) {
      if (pair.d > SAME_PLACE_BP2) regions.push(regionOf('DOI', bBoxes[pair.b]!, aBoxes[pair.a]!));
    }
    for (const index of leftA) regions.push(regionOf('MAT', aBoxes[index]!, null));
    for (const index of leftB) regions.push(regionOf('THEM', bBoxes[index]!, null));
  }
  regions.sort((p, q) => p.yBp - q.yBp || p.xBp - q.xBp || p.kind.localeCompare(q.kind));
  return regions;
}

function fullPage(kind: 'THEM' | 'MAT', text: string): DiffRegion {
  return { kind, text, xBp: 0, yBp: 0, wBp: 10_000, hBp: 10_000, fromXBp: null, fromYBp: null };
}

function sizeDiffers(a: PdfPageBoxes | undefined, b: PdfPageBoxes | undefined): boolean {
  if (!a || !b) return false;
  return Math.abs(a.widthPt - b.widthPt) > 2 || Math.abs(a.heightPt - b.heightPt) > 2;
}

/** So từng trang theo số trang. Trang chỉ có một bên mà không có chữ thì tô cả trang. */
export function compareDrawingPages(aPages: PdfPageBoxes[], bPages: PdfPageBoxes[]): DrawingDiff {
  const limit = Math.min(MAX_COMPARE_PAGES, Math.max(aPages.length, bPages.length));
  const pages: PageDiff[] = [];
  let added = 0;
  let removed = 0;
  let moved = 0;
  let hasText = false;
  let anySize = false;
  let textsB = 0;
  for (let index = 0; index < limit; index += 1) {
    const a = aPages[index];
    const b = bPages[index];
    if (a?.boxes.some((box) => normalizeDrawingText(box.text)) || b?.boxes.some((box) => normalizeDrawingText(box.text))) hasText = true;
    const differs = sizeDiffers(a, b);
    if (differs) anySize = true;
    textsB += (b?.boxes ?? []).filter((box) => normalizeDrawingText(box.text)).length;
    let regions = comparePageBoxes(a?.boxes ?? [], b?.boxes ?? []);
    if (!a && b && regions.length === 0) regions = [fullPage('THEM', '(trang chỉ có ở phiên bản mới)')];
    if (a && !b && regions.length === 0) regions = [fullPage('MAT', '(trang chỉ có ở phiên bản cũ)')];
    for (const region of regions) {
      if (region.kind === 'THEM') added += 1;
      else if (region.kind === 'MAT') removed += 1;
      else moved += 1;
    }
    const basis = b ?? a;
    pages.push({
      page: index + 1,
      widthPt: basis?.widthPt ?? 0,
      heightPt: basis?.heightPt ?? 0,
      sizeDiffers: differs,
      regions,
      truncated: Boolean(a?.truncated || b?.truncated),
    });
  }
  return {
    pages,
    truncatedPages: aPages.length > MAX_COMPARE_PAGES || bPages.length > MAX_COMPARE_PAGES,
    hasText,
    added,
    removed,
    moved,
    sizeDiffers: anySize,
    kept: Math.max(0, textsB - pages.reduce((sum, page) => sum + page.regions.filter((region) => region.kind === 'THEM').length, 0)),
    pageCountA: aPages.length,
    pageCountB: bPages.length,
  };
}

/** GY-0033: hai tệp khác hẳn nhau (giống dưới 5% số mảnh chữ, có từ 20 chỗ khác) thì nhiều khả năng là đính nhầm tệp. */
export function unrelatedFiles(diff: DrawingDiff): boolean {
  const changed = diff.added + diff.removed;
  return changed >= 20 && diff.kept * 20 < diff.kept + changed;
}

export function comparisonNote(diff: DrawingDiff): string {
  if (!diff.hasText) {
    return 'Hai tệp PDF không có lớp chữ (có thể là bản quét). Phần mềm không tô chỗ khác khi không đọc được chữ. Tệp gốc không bị sửa.';
  }
  const parts: string[] = [];
  if (diff.added + diff.removed + diff.moved === 0) parts.push('Không thấy chữ khác giữa hai phiên bản. Nét vẽ không nằm trong lớp chữ thì không được tô.');
  else parts.push(`Thêm ${diff.added} chỗ, mất ${diff.removed} chỗ, dời ${diff.moved} chỗ.`);
  if (unrelatedFiles(diff)) parts.push('Hai tệp gần như không có chữ nào giống nhau, có thể đã đính nhầm tệp không phải bản vẽ này.');
  if (diff.sizeDiffers) parts.push('Có trang khác khổ giấy; vị trí tính theo phần trăm từng trang.');
  if (diff.truncatedPages) parts.push(`Chỉ so ${MAX_COMPARE_PAGES} trang đầu.`);
  if (diff.pages.some((page) => page.truncated)) parts.push('Một trang có quá nhiều mảnh chữ, chỉ so phần đầu trang đó.');
  parts.push('Tệp gốc không bị sửa.');
  return parts.join(' ');
}

/** Lý do từ chối đánh dấu, hoặc null nếu ghi được. Không sửa tệp bản vẽ. */
export function markupRejection(draft: MarkupDraft): string | null {
  if (draft.kind === 'GHI_CHU') {
    if (!draft.text || !normalizeDrawingText(draft.text)) return 'Phải ghi nội dung ghi chú.';
    return null;
  }
  if (draft.kind === 'MUI_TEN') {
    if (draft.x2Bp === null || draft.y2Bp === null) return 'Mũi tên cần điểm cuối.';
    if (dist2({ xBp: draft.xBp, yBp: draft.yBp }, { xBp: draft.x2Bp, yBp: draft.y2Bp }) < MIN_MARK_BP2) return 'Mũi tên quá ngắn.';
    return null;
  }
  if (draft.wBp < MIN_MARK_BP || draft.hBp < MIN_MARK_BP) return 'Khung quá nhỏ. Hãy kéo rộng hơn.';
  if (draft.xBp + draft.wBp > 10_000 || draft.yBp + draft.hBp > 10_000) return 'Khung tràn ra ngoài trang.';
  return null;
}
