// M17-3b (docs/51 mục M17.3 "Giá dự thầu", M17.4, mục 9.18; BID-02; PL-51 — đề xuất, CHUA-DOI-CHIEU): hàm thuần cho nhập BOQ mời thầu,
// xuất Excel bảng giá phương án và phần chênh, ô tham khảo khi nhập hao phí.
// - Nhập BOQ mời thầu: đọc bằng bộ đọc chung `boq/readers` ở chế độ chỉ khối lượng (bỏ qua cột đơn giá, thành tiền). Dòng không có mã
//   hiệu nhận mã "D<số dòng Excel>"; mã trùng thêm hậu tố "#2", "#3"… Dòng cũ cùng mã giữ nguyên phân tích đơn giá (nhập lại tệp sửa
//   khối lượng không mất phân tích); dòng cũ không còn trong tệp bị bỏ.
// - Xuất Excel: số tiền ghi dạng số nguyên đồng (tính bằng bigint ở máy chủ, không tính lại trong Excel).
// - Tham khảo thực tế (DS-7 / M21-6 `referenceFor`): chưa có hàm nên luôn trả "chưa có số liệu thực tế".
import ExcelJS from 'exceljs';
import type { ParsedBoqLine } from '../boq/boq-parser.js';
import type { Money } from '../money/money.js';
import { COST_KIND_LABELS, COST_KINDS, ESTIMATE_NOTE, type CostKind, type EstimateTotals, type PriceSource } from './estimate-calc.js';

export const MAX_CODE_LENGTH = 50;

export interface InvitationLine {
  ma: string;
  noiDung: string;
  donVi: string;
  khoiLuong: string;
  hangMuc: string | null;
  dongExcel: number;
  /** Mã do phần mềm đặt (tệp không có mã, hoặc mã trùng). */
  maTuDat: boolean;
}

export interface InvitationResult {
  dong: InvitationLine[];
  loi: { sourceRow: number; message: string }[];
}

/** Dòng BOQ đã đọc → dòng giá dự thầu (mã duy nhất, bắt buộc có đơn vị). */
export function invitationLines(parsed: readonly ParsedBoqLine[]): InvitationResult {
  const dong: InvitationLine[] = [];
  const loi: InvitationResult['loi'] = [];
  const used = new Set<string>();
  for (const l of parsed) {
    if (!l.unit) {
      loi.push({ sourceRow: l.sourceRow, message: `Dòng ${l.sourceRow}: thiếu đơn vị tính.` });
      continue;
    }
    const base = (l.code ?? `D${l.sourceRow}`).slice(0, MAX_CODE_LENGTH - 4);
    let ma = base;
    for (let k = 2; used.has(ma); k++) ma = `${base}#${k}`;
    used.add(ma);
    dong.push({ ma, noiDung: l.description.slice(0, 1000), donVi: l.unit.slice(0, 50), khoiLuong: l.quantity, hangMuc: l.section?.slice(0, 300) ?? null, dongExcel: l.sourceRow, maTuDat: ma !== l.code });
  }
  return { dong, loi };
}

/** Ghép với dòng đang có: cùng mã thì giữ phân tích. Trả mã các dòng giữ phân tích và các dòng cũ bị bỏ. */
export function mergePlan(existingCodes: readonly string[], imported: readonly InvitationLine[]) {
  const incoming = new Set(imported.map((l) => l.ma));
  const old = new Set(existingCodes);
  return {
    giuPhanTich: imported.filter((l) => old.has(l.ma)).map((l) => l.ma),
    dongMoi: imported.filter((l) => !old.has(l.ma)).map((l) => l.ma),
    dongBo: existingCodes.filter((c) => !incoming.has(c)),
  };
}

// ---------------------------------------------------------------- Tham khảo khi nhập hao phí

export const NO_ACTUAL_DATA = 'Chưa có số liệu thực tế';
export const ACTUAL_HINT = 'Nên dùng hao phí thực tế × giá hiện tại của bảng giá phương án, không dùng đơn giá thực tế cũ.';

export interface PurchaseRef {
  donMuaId: string;
  dongId: string;
  soDon: string;
  ngay: Date;
  duAnId: string;
  nhaCungCapId: string;
  nhaCungCap: string | null;
  donGia: Money;
  donVi: string;
}

/** Gói "dùng số này": nguồn và mã nguồn người lập gửi kèm thành phần khi bấm nút (phần mềm không tự điền). */
export function useThisNumber(ref: PurchaseRef): { nguon: PriceSource; maNguon: string; donGia: Money } {
  return { nguon: 'GIA_MUA_GAN_NHAT', maNguon: `DON_MUA:${ref.soDon}:${ref.dongId}`, donGia: ref.donGia };
}

// ---------------------------------------------------------------- Excel

type Row = (string | number | null)[];

/** bigint → số trong Excel khi còn chính xác (≤ 2^53), không thì chuỗi để không mất chữ số. */
export function moneyCell(v: Money | null): string | number | null {
  if (v === null) return null;
  return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= -BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString();
}

function addSheet(wb: ExcelJS.Workbook, name: string, title: string, headers: string[], rows: Row[], widths: number[] = []) {
  const ws = wb.addWorksheet(name);
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([ESTIMATE_NOTE]).font = { italic: true };
  ws.addRow([]);
  ws.addRow(headers).font = { bold: true };
  headers.forEach((_, i) => (ws.getColumn(i + 1).width = widths[i] ?? 16));
  for (const r of rows) ws.addRow(r);
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  return ws;
}

export interface EstimateForExport {
  coHoi: string;
  phuongAn: string;
  phienBan: number;
  trangThai: string;
  rates: { overheadBp: number | null; contingencyBp: number | null; profitBp: number | null; vatEnabled: boolean; vatRateBp: number | null };
  lines: { code: string; content: string; unit: string; quantity: string; wbsName: string | null; costs: { kind: CostKind; objectKey: string; objectName: string; norm: string; priceUsed: Money | null; priceSource: PriceSource; sourceRef: string | null }[] }[];
  prices: { kind: CostKind; objectKey: string; name: string; unit: string | null; unitPrice: Money }[];
  totals: EstimateTotals;
}

const pct = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toFixed(2)}%`);
const SOURCE_LABELS: Record<PriceSource, string> = { NHAP_TAY: 'Nhập tay', GIA_MUA_GAN_NHAT: 'Giá mua gần nhất', THUC_TE_CONG_TRINH: 'Thực tế công trình', BANG_GIA_PHUONG_AN: 'Bảng giá phương án' };

/** Excel bảng giá một phương án: Tổng hợp, Dòng (đơn giá, thành tiền), Phân tích đơn giá, Bảng giá phương án. */
export function estimateWorkbook(e: EstimateForExport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const t = e.totals;
  const head = `Giá dự thầu ${e.coHoi} — phương án ${e.phuongAn}, phiên bản ${e.phienBan} (${e.trangThai})`;
  addSheet(
    wb,
    'Tong hop',
    head,
    ['Khoản', 'Tỷ lệ', 'Giá trị (đồng)'],
    [
      ['Tổng chi phí trực tiếp', '', moneyCell(t.tongTrucTiep)],
      ...COST_KINDS.map((k): Row => [`  trong đó: ${COST_KIND_LABELS[k]}`, '', moneyCell(t.theoLoai[k])]),
      ['Chi phí chung', pct(e.rates.overheadBp), moneyCell(t.chiPhiChung)],
      ['Dự phòng', pct(e.rates.contingencyBp), moneyCell(t.duPhong)],
      ['Lợi nhuận dự kiến', pct(e.rates.profitBp), moneyCell(t.loiNhuan)],
      ['Tổng trước thuế', '', moneyCell(t.tongTruocThue)],
      ['Thuế GTGT', e.rates.vatEnabled ? pct(e.rates.vatRateBp) : 'không tính', moneyCell(t.thueGtgt)],
      ['Tổng giá dự thầu', '', moneyCell(t.tongGia)],
      ['Thành phần chưa có đơn giá (tính như 0)', '', t.thieuGia],
    ],
    [42, 14, 20],
  );
  const byCode = new Map(t.dong.map((d) => [d.code, d]));
  addSheet(
    wb,
    'Dong',
    head,
    ['Mã', 'Nội dung', 'Đơn vị', 'Khối lượng', 'Hạng mục', 'Đơn giá (đồng)', 'Thành tiền (đồng)'],
    e.lines.map((l) => [l.code, l.content, l.unit, l.quantity, l.wbsName, moneyCell(byCode.get(l.code)?.donGia ?? null), moneyCell(byCode.get(l.code)?.thanhTien ?? null)]),
    [12, 48, 10, 14, 24, 18, 20],
  );
  addSheet(
    wb,
    'Phan tich',
    head,
    ['Mã dòng', 'Loại', 'Mã đối tượng', 'Tên', 'Hao phí', 'Đơn giá dùng (đồng)', 'Nguồn', 'Mã nguồn'],
    e.lines.flatMap((l) => l.costs.map((c): Row => [l.code, COST_KIND_LABELS[c.kind], c.objectKey, c.objectName, c.norm, moneyCell(c.priceUsed), SOURCE_LABELS[c.priceSource], c.sourceRef])),
    [12, 12, 16, 36, 14, 18, 20, 24],
  );
  addSheet(
    wb,
    'Bang gia',
    head,
    ['Loại', 'Mã', 'Tên', 'Đơn vị', 'Đơn giá (đồng)'],
    e.prices.map((p) => [COST_KIND_LABELS[p.kind], p.objectKey, p.name, p.unit, moneyCell(p.unitPrice)]),
    [12, 16, 40, 10, 18],
  );
  return wb;
}

export interface ComparisonForExport {
  coHoi: string;
  a: string;
  b: string;
  tong: Record<'tongTrucTiep' | 'chiPhiChung' | 'duPhong' | 'loiNhuan' | 'tongTruocThue' | 'thueGtgt' | 'tongGia', { a: Money; b: Money; chenhLech: Money }>;
  theoLoai: Record<CostKind, { a: Money; b: Money; chenhLech: Money }>;
  dong: { ma: string; noiDung?: string; donVi?: string; co: 'CA_HAI' | 'CHI_A' | 'CHI_B'; donGiaA: Money | null; donGiaB: Money | null; thanhTienA: Money | null; thanhTienB: Money | null; chenhLech: Money }[];
}

const TOTAL_LABELS = { tongTrucTiep: 'Tổng chi phí trực tiếp', chiPhiChung: 'Chi phí chung', duPhong: 'Dự phòng', loiNhuan: 'Lợi nhuận dự kiến', tongTruocThue: 'Tổng trước thuế', thueGtgt: 'Thuế GTGT', tongGia: 'Tổng giá dự thầu' } as const;
const PRESENCE = { CA_HAI: 'Cả hai', CHI_A: 'Chỉ ở A', CHI_B: 'Chỉ ở B' } as const;

/** Excel so sánh B − A: tổng, theo loại chi phí, phần chênh tới dòng (chỉ dòng khác nhau hoặc chỉ có ở một bên). */
export function comparisonWorkbook(c: ComparisonForExport): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const head = `So sánh giá dự thầu ${c.coHoi}: ${c.b} so với ${c.a} (chênh = B − A)`;
  const h3 = [`A: ${c.a} (đồng)`, `B: ${c.b} (đồng)`, 'Chênh B − A (đồng)'];
  addSheet(
    wb,
    'Tong',
    head,
    ['Khoản', ...h3],
    [
      ...(Object.keys(TOTAL_LABELS) as (keyof typeof TOTAL_LABELS)[]).map((k): Row => [TOTAL_LABELS[k], moneyCell(c.tong[k].a), moneyCell(c.tong[k].b), moneyCell(c.tong[k].chenhLech)]),
      [],
      ...COST_KINDS.map((k): Row => [`Chi phí trực tiếp — ${COST_KIND_LABELS[k]}`, moneyCell(c.theoLoai[k].a), moneyCell(c.theoLoai[k].b), moneyCell(c.theoLoai[k].chenhLech)]),
    ],
    [40, 20, 20, 20],
  );
  addSheet(
    wb,
    'Chenh theo dong',
    head,
    ['Mã', 'Nội dung', 'Đơn vị', 'Có ở', 'Đơn giá A', 'Đơn giá B', 'Thành tiền A', 'Thành tiền B', 'Chênh B − A'],
    c.dong.map((d) => [d.ma, d.noiDung ?? '', d.donVi ?? '', PRESENCE[d.co], moneyCell(d.donGiaA), moneyCell(d.donGiaB), moneyCell(d.thanhTienA), moneyCell(d.thanhTienB), moneyCell(d.chenhLech)]),
    [12, 44, 10, 10, 16, 16, 18, 18, 18],
  );
  return wb;
}
