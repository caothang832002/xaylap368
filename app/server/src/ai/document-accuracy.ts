// M22-5b (docs/55 mục 4.6 "Vết", 6.5; PL-18 — CHUA-DOI-CHIEU): TỶ LỆ ĐỌC ĐÚNG của chức năng đọc phiếu, theo nhà cung cấp đọc (dịch vụ OCR)
// và theo nhà cung cấp hàng (mẫu phiếu khác nhau theo nhà cung cấp). Hàm thuần: không đọc CSDL.
// Cách đo (ghi rõ để 368 hiểu con số, không phải chỉ số chuẩn của ngành):
// - Chỉ tính lần đọc ĐÃ ĐƯỢC NGƯỜI KIỂM tạo phiếu nhập nháp hoặc hóa đơn (AiProposal.reviewed có `cacTruongDaSua`). Lần bỏ qua, lỗi, chờ kiểm
//   chỉ đếm số lần, không vào tỷ lệ (chưa biết đúng sai).
// - "Ô kiểm" = mỗi trường đầu phiếu, ghép nhà cung cấp, ghép đơn mua, mỗi ô của từng dòng hàng mà AI có đọc ra giá trị HOẶC người kiểm đã điền
//   (ô cả hai đều trống không tính). Ô người kiểm sửa = ô sai. Tỷ lệ đúng = (ô kiểm − ô sai) / ô kiểm, phần vạn, làm tròn xuống.

/** Một lần đọc phiếu như máy chủ lưu (AiProposal đọc phiếu nối với DocumentExtraction). */
export interface AccuracyInput {
  providerCode: string;
  external: boolean;
  supplierId: string | null;
  status: string | null;
  /** AiProposal.output: { truong: { k: { giaTri } }, ghep: { nhaCungCapId, donMuaId }, dong: [{ ...ô }] }. */
  output: unknown;
  /** AiProposal.reviewed: { cacTruongDaSua: [{ truong, giaTriAi, giaTriNguoi }] } hoặc null khi chưa kiểm. */
  reviewed: unknown;
}

export interface AccuracyGroup {
  ma: string | null;
  goiRaNgoai?: boolean;
  soLanDoc: number;
  daKiem: number;
  boQua: number;
  khongPhaiSua: number;
  soOKiem: number;
  soOSai: number;
  /** Phần vạn (10000 = 100%); null khi chưa có lần nào được kiểm. */
  tyLeDung: number | null;
  /** Các trường hay bị sửa nhất (dòng hàng gộp theo tên ô: "dong.soLuong"). */
  truongHaySai: { truong: string; soLan: number }[];
}

const LINE_CELLS = ['tenHang', 'donVi', 'soLuong', 'donGia', 'thanhTien', 'vatTuId', 'dongDonMuaId', 'heSoQuyDoi'] as const;

const filled = (v: unknown): boolean => v !== null && v !== undefined && v !== '';

/** Số ô AI có đọc ra giá trị trong bản đề xuất gốc. */
export function aiFilledCells(output: unknown): number {
  const o = (output && typeof output === 'object' ? output : {}) as { truong?: Record<string, unknown>; ghep?: Record<string, unknown>; dong?: unknown[] };
  let n = 0;
  for (const [key, f] of Object.entries(o.truong ?? {})) {
    if (key === 'cacMaSoThue') continue;
    if (f && typeof f === 'object' && filled((f as { giaTri?: unknown }).giaTri)) n++;
  }
  if (filled(o.ghep?.nhaCungCapId)) n++;
  if (filled(o.ghep?.donMuaId)) n++;
  for (const line of o.dong ?? []) {
    if (!line || typeof line !== 'object') continue;
    for (const cell of LINE_CELLS) if (filled((line as Record<string, unknown>)[cell])) n++;
  }
  return n;
}

interface Edit {
  truong: string;
  giaTriAi: unknown;
}

function editsOf(reviewed: unknown): Edit[] | null {
  if (!reviewed || typeof reviewed !== 'object') return null;
  const list = (reviewed as { cacTruongDaSua?: unknown }).cacTruongDaSua;
  if (!Array.isArray(list)) return null;
  return list.filter((e): e is Edit => Boolean(e) && typeof (e as Edit).truong === 'string');
}

/** "dong[3].soLuong" → "dong.soLuong" để gộp theo loại ô. */
export const fieldGroupOf = (field: string): string => field.replace(/^dong\[\d+\]\./, 'dong.');

/** Ô kiểm và ô sai của một lần đọc đã kiểm; null khi chưa kiểm. */
export function scoreOne(output: unknown, reviewed: unknown): { soOKiem: number; soOSai: number; truong: string[] } | null {
  const edits = editsOf(reviewed);
  if (!edits) return null;
  const fromEmpty = edits.filter((e) => !filled(e.giaTriAi)).length;
  return { soOKiem: aiFilledCells(output) + fromEmpty, soOSai: edits.length, truong: edits.map((e) => fieldGroupOf(e.truong)) };
}

const rateOf = (cells: number, wrong: number): number | null => (cells > 0 ? Math.floor(((cells - Math.min(wrong, cells)) * 10_000) / cells) : null);

/** Gom theo khóa (nhà cung cấp đọc hoặc nhà cung cấp hàng). Sắp xếp: nhiều lần đọc trước. */
export function accuracyBy(rows: readonly AccuracyInput[], keyOf: (r: AccuracyInput) => string | null, topFields = 5): AccuracyGroup[] {
  const groups = new Map<string | null, AccuracyGroup & { counts: Map<string, number> }>();
  for (const r of rows) {
    const key = keyOf(r);
    let g = groups.get(key);
    if (!g) {
      g = { ma: key, soLanDoc: 0, daKiem: 0, boQua: 0, khongPhaiSua: 0, soOKiem: 0, soOSai: 0, tyLeDung: null, truongHaySai: [], counts: new Map() };
      groups.set(key, g);
    }
    g.soLanDoc++;
    if (r.status === 'BO_QUA') g.boQua++;
    const s = scoreOne(r.output, r.reviewed);
    if (!s) continue;
    g.daKiem++;
    if (s.soOSai === 0) g.khongPhaiSua++;
    g.soOKiem += s.soOKiem;
    g.soOSai += s.soOSai;
    for (const f of s.truong) g.counts.set(f, (g.counts.get(f) ?? 0) + 1);
  }
  return [...groups.values()]
    .map(({ counts, ...g }) => ({
      ...g,
      tyLeDung: rateOf(g.soOKiem, g.soOSai),
      truongHaySai: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, topFields).map(([truong, soLan]) => ({ truong, soLan })),
    }))
    .sort((a, b) => b.soLanDoc - a.soLanDoc || String(a.ma).localeCompare(String(b.ma)));
}
