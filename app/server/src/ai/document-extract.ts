// M22-7 (docs/55 mục 3.4, 4.6; PL-10, PL-41 — CHUA-DOI-CHIEU): TRÍCH TRƯỜNG từ văn bản OCR của phiếu giao hàng, phiếu cân, hóa đơn
// bằng QUY TẮC CẤU HÌNH (khóa AppSetting `docPhieu`). Hàm thuần: không đọc CSDL, không gọi mạng.
// - Không đặt ra cấu trúc hóa đơn, phiếu theo trí nhớ: các tiêu đề cột, từ khóa nhận trường, mẫu biển số, độ dài mã số thuế đều
//   là cấu hình đổi được; giá trị mặc định chỉ là điểm xuất phát, 368 chỉnh theo mẫu thật của nhà cung cấp (docs/55 mục 9, điểm 5).
// - Độ tin cậy trường = độ tin cậy OCR của khối chữ × hệ số khớp mẫu (phần vạn, số nguyên). Không dùng số thực để lưu.
// - Tiền là số nguyên đồng (chuỗi trong JSON); khối lượng chuỗi thập phân 4 chữ số lẻ (QUANTITY_DECIMALS).
// - Kết quả chỉ là ĐỀ XUẤT; người kiểm sửa rồi mới tạo phiếu nháp (TC-PL-015).
import { z } from 'zod';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { UNKNOWN_CONFIDENCE, type OcrBlock } from './document-reader.js';

export const DOC_PHIEU_SETTING_KEY = 'docPhieu';
export type DocumentKind = 'PHIEU_GIAO' | 'PHIEU_CAN' | 'HOA_DON' | 'CHUA_RO' | 'DE_NGHI_VAT_TU';

const zWords = z.array(z.string().trim().min(1).max(80)).min(1).max(40);

export const DocPhieuConfigInput = z
  .object({
    /** Độ tin cậy dưới ngưỡng này tô vàng (phần vạn, mặc định 8000 = 80%). */
    nguongVang: z.number().int().min(0).max(10_000),
    /** Dưới ngưỡng này tô đỏ (mặc định 5000). */
    nguongDo: z.number().int().min(0).max(10_000),
    kichThuocToiDaMB: z.number().int().min(1).max(50),
    soTrangToiDa: z.number().int().min(1).max(50),
    /** Địa chỉ tiến trình OCR tách rời trong mạng nội bộ. Trống = tắt chức năng đọc phiếu. `gia-lap` = bộ giả lập. */
    dichVuOcr: z.string().trim().max(500),
    /** Dịch vụ OCR nằm NGOÀI hệ thống của 368: cần dự án bật cho phép gửi dữ liệu ra ngoài (TC-PL-016). Mặc định tắt. */
    dichVuOcrNgoai: z.boolean(),
    /** Các độ dài (số chữ số) chấp nhận của mã số thuế. */
    doDaiMaSoThue: z.array(z.number().int().min(8).max(15)).min(1).max(5),
    /** Mẫu biển số xe (biểu thức chính quy, so khớp trên chữ in hoa). */
    mauBienSo: z.string().max(300).refine((v) => {
      try {
        new RegExp(v, 'u');
        return true;
      } catch {
        return false;
      }
    }, 'Mẫu biển số không phải biểu thức chính quy hợp lệ.'),
    /** Tiêu đề cột của bảng hàng (không phân biệt hoa thường, dấu). */
    tieuDeCot: z.object({ tenHang: zWords, donVi: zWords, soLuong: zWords, donGia: zWords, thanhTien: zWords }).strict(),
    /** Từ khóa nhận trường và loại chứng từ. */
    tuKhoa: z
      .object({
        loaiPhieuGiao: zWords,
        loaiPhieuCan: zWords,
        loaiHoaDon: zWords,
        soChungTu: zWords,
        kyHieu: zWords,
        ngay: zWords,
        maSoThue: zWords,
        nhaCungCap: zWords,
        nguoiGiao: zWords,
        bienSo: zWords,
        tienHang: zWords,
        thue: zWords,
        tongTien: zWords,
        canCaBi: zWords,
        canHang: zWords,
        canBi: zWords,
        /** Dòng bắt đầu bằng các từ này là hết bảng hàng. */
        ketThucBang: zWords,
      })
      .strict(),
    /** Các nhóm đơn vị viết khác nhau của cùng một đơn vị (dùng để so đơn vị trên phiếu với đơn vị vật tư). */
    donViTuongDuong: z.array(z.array(z.string().trim().min(1).max(30)).min(2).max(10)).max(40),
    /** Dung sai khi so tổng tiền với tổng các dòng (đồng). */
    dungSaiTienDong: z.number().int().min(0).max(1_000_000),
    /** Dung sai khi so đơn giá trên phiếu với đơn giá đơn mua (đồng). */
    dungSaiDonGiaDong: z.number().int().min(0).max(1_000_000),
    /** Dung sai khi so khối lượng hàng với cả bì − bì (kg). */
    dungSaiCanKg: z.number().int().min(0).max(100_000),
    /** Độ giống tên tối thiểu (phần vạn) để ghép tên gần đúng, và chênh tối thiểu so với ứng viên thứ hai. */
    nguongGhepTen: z.number().int().min(5000).max(10_000),
    chenhGhepTen: z.number().int().min(0).max(5000),
    /**
     * M22-9 (docs/58 mục H): phiếu đề nghị mua/cấp vật tư bằng giấy của công trường. Từ khóa nhận loại phiếu và tiêu đề cột là cấu hình
     * (mẫu phiếu của từng công trường khác nhau); KHÔNG có cột người đề nghị, chữ ký (dữ liệu cá nhân chỉ còn trong ảnh gốc — PL-17).
     */
    deNghiVatTu: z
      .object({
        tuKhoaLoai: zWords,
        tieuDeCot: z.object({ tenVatTu: zWords, donVi: zWords, soLuong: zWords, ngayCan: zWords, hangMuc: zWords, ghiChu: zWords }).strict(),
        /** Độ giống tên tối thiểu (phần vạn) để gợi ý hạng mục theo tên gần đúng. */
        nguongGhepHangMuc: z.number().int().min(5000).max(10_000),
      })
      .strict(),
  })
  .strict()
  .refine((c) => c.nguongDo <= c.nguongVang, { message: 'Ngưỡng đỏ không được lớn hơn ngưỡng vàng.', path: ['nguongDo'] });
export type DocPhieuConfig = z.infer<typeof DocPhieuConfigInput>;

export const DEFAULT_DOC_PHIEU_CONFIG: DocPhieuConfig = {
  nguongVang: 8000,
  nguongDo: 5000,
  kichThuocToiDaMB: 15,
  soTrangToiDa: 10,
  dichVuOcr: '',
  dichVuOcrNgoai: false,
  doDaiMaSoThue: [10, 13],
  mauBienSo: '\\b\\d{2}[A-Z]{1,2}[- ]?\\d{3,5}(?:\\.\\d{2})?\\b',
  tieuDeCot: {
    tenHang: ['ten hang', 'ten hang hoa', 'ten vat tu', 'mat hang'],
    donVi: ['don vi', 'dvt', 'dvt.'],
    soLuong: ['so luong', 'sl', 'khoi luong'],
    donGia: ['don gia'],
    thanhTien: ['thanh tien'],
  },
  tuKhoa: {
    loaiPhieuGiao: ['phieu giao hang', 'phieu giao', 'giao nhan hang', 'phieu xuat kho'],
    loaiPhieuCan: ['phieu can', 'phieu can xe', 'tram can'],
    loaiHoaDon: ['hoa don'],
    soChungTu: ['so phieu can', 'so phieu', 'so hoa don', 'so chung tu', 'so ct'],
    kyHieu: ['ky hieu'],
    ngay: ['ngay'],
    maSoThue: ['ma so thue', 'mst'],
    nhaCungCap: ['nha cung cap', 'don vi ban hang', 'don vi ban', 'nguoi ban'],
    nguoiGiao: ['nguoi giao hang', 'nguoi giao', 'lai xe'],
    bienSo: ['bien so xe', 'bien so', 'bks'],
    tienHang: ['cong tien hang', 'tong tien hang', 'tong tien chua thue'],
    thue: ['tien thue', 'thue gtgt'],
    tongTien: ['tong cong tien thanh toan', 'tong tien thanh toan', 'tong cong', 'tong tien'],
    canCaBi: ['khoi luong ca bi', 'trong luong ca bi', 'tong trong luong', 'ca bi'],
    canHang: ['khoi luong hang', 'trong luong hang', 'khoi luong tinh', 'hang hoa'],
    canBi: ['trong luong bi', 'khoi luong bi', 'bi xe', 'bi'],
    ketThucBang: ['cong tien hang', 'tong tien', 'tong cong', 'cong', 'thue', 'nguoi ', 'ghi chu'],
  },
  donViTuongDuong: [
    ['m3', 'm³', 'khoi', 'met khoi'],
    ['tan', 't', 'tấn'],
    ['kg', 'ki lo', 'kilogam'],
    ['bao', 'bao (50kg)'],
    ['cai', 'chiec'],
    ['md', 'met dai', 'm'],
  ],
  dungSaiTienDong: 0,
  dungSaiDonGiaDong: 0,
  dungSaiCanKg: 0,
  nguongGhepTen: 7500,
  chenhGhepTen: 1000,
  deNghiVatTu: {
    tuKhoaLoai: ['phieu de nghi vat tu', 'de nghi cap vat tu', 'de nghi mua vat tu', 'phieu de nghi cap', 'phieu de nghi mua'],
    tieuDeCot: {
      tenVatTu: ['ten vat tu', 'ten vat tu hang hoa', 'ten hang', 'vat tu'],
      donVi: ['don vi', 'dvt', 'dvt.'],
      soLuong: ['so luong', 'sl', 'khoi luong'],
      ngayCan: ['ngay can', 'ngay can co', 'thoi gian can', 'can ngay'],
      hangMuc: ['hang muc', 'vi tri', 'vi tri su dung', 'hang muc su dung'],
      ghiChu: ['ghi chu'],
    },
    nguongGhepHangMuc: 7000,
  },
};

/** Đọc cấu hình đã lưu; thiếu trường thì dùng mặc định cho trường đó, bản hỏng thì dùng mặc định. */
export function mergeDocPhieuConfig(stored: unknown): DocPhieuConfig {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  const merged = {
    ...DEFAULT_DOC_PHIEU_CONFIG,
    ...s,
    tieuDeCot: { ...DEFAULT_DOC_PHIEU_CONFIG.tieuDeCot, ...((s.tieuDeCot as object | undefined) ?? {}) },
    tuKhoa: { ...DEFAULT_DOC_PHIEU_CONFIG.tuKhoa, ...((s.tuKhoa as object | undefined) ?? {}) },
    deNghiVatTu: mergeRequisitionConfig(s.deNghiVatTu),
  };
  const parsed = DocPhieuConfigInput.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_DOC_PHIEU_CONFIG;
}

function mergeRequisitionConfig(stored: unknown): DocPhieuConfig['deNghiVatTu'] {
  const d = DEFAULT_DOC_PHIEU_CONFIG.deNghiVatTu;
  const s = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
  return { ...d, ...s, tieuDeCot: { ...d.tieuDeCot, ...((s.tieuDeCot as object | undefined) ?? {}) } } as DocPhieuConfig['deNghiVatTu'];
}

// ---------------------------------------------------------------- Chuẩn hóa chữ

/** Bỏ dấu, hạ chữ thường, giữ nguyên độ dài chuỗi (từng ký tự đổi một ký tự) để lấy lại giá trị từ bản gốc theo vị trí. */
export function foldChar(c: string): string {
  const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
  const mapped = base === 'đ' || base === 'Đ' ? 'd' : base;
  return (mapped.toLowerCase() || c.toLowerCase()).slice(0, 1);
}
export const fold = (text: string): string => [...text.normalize('NFC')].map(foldChar).join('');
/** Chuẩn hóa để so khớp tên: bỏ dấu, chữ thường, bỏ ký tự lạ, gộp khoảng trắng. */
export const normalizeName = (text: string): string => fold(text).replace(/[^a-z0-9]+/g, ' ').trim();

// ---------------------------------------------------------------- Số, ngày

/** Tiền VN: "1.250.000", "1,250,000", "1250000 đ" → số nguyên đồng dạng chuỗi; không phải số thì null. */
export function parseVnMoney(text: string): string | null {
  const cleaned = text.trim().replace(/(?:đ|vnđ|vnd|d)\.?$/iu, '').trim();
  if (!/^\d{1,3}(?:[.,\s]\d{3})*$|^\d+$/.test(cleaned)) return null;
  return cleaned.replace(/[.,\s]/g, '').replace(/^0+(?=\d)/, '');
}

/**
 * Khối lượng: "12,5" = 12.5; "12.5" = 12.5; "1.250" (dấu chấm + đúng 3 chữ số) hiểu là hàng nghìn kiểu Việt Nam nhưng đánh dấu
 * mơ hồ (độ tin cậy giảm, người kiểm xác nhận). Trả về chuỗi 4 chữ số lẻ.
 */
export function parseVnQuantity(text: string): { value: string; ambiguous: boolean } | null {
  const t = text.trim();
  if (!/^\d[\d.,]*$/.test(t)) return null;
  let ambiguous = false;
  let normalized: string;
  const dots = (t.match(/\./g) ?? []).length;
  const commas = (t.match(/,/g) ?? []).length;
  if (dots && commas) {
    const lastDot = t.lastIndexOf('.');
    const lastComma = t.lastIndexOf(',');
    normalized = lastComma > lastDot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  } else if (commas) {
    normalized = commas === 1 && !/^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(',', '.') : commas === 1 ? (ambiguous = true, t.replace(',', '')) : t.replace(/,/g, '');
  } else if (dots) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
      ambiguous = true;
      normalized = t.replace(/\./g, '');
    } else normalized = dots === 1 ? t : t.replace(/\./g, '');
  } else normalized = t;
  const scaled = parseQuantity(normalized);
  return scaled === null ? null : { value: formatQuantity(scaled), ambiguous };
}

/** Ngày dạng dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy hoặc "ngày 5 tháng 12 năm 2026" → YYYY-MM-DD (ngày phải có thật). */
export function parseVnDate(text: string): string | null {
  const t = fold(text);
  const m = /(?<![\d])(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})(?!\d)/.exec(t) ?? /ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})\s*nam\s*(\d{4})/.exec(t);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

// ---------------------------------------------------------------- Kết quả trích

export interface ExtractedField {
  giaTri: string;
  /** Phần vạn. */
  doTinCay: number;
  /** Chỉ số khối chữ (để khoanh vùng trên ảnh). */
  khoi: number | null;
}

export interface ExtractedLine {
  tenHang: string;
  donVi: string | null;
  soLuong: string | null;
  donGia: string | null;
  thanhTien: string | null;
  doTinCay: { ten: number; donVi: number; soLuong: number; donGia: number; thanhTien: number };
  khoi: number | null;
}

export interface ExtractionResult {
  loai: DocumentKind;
  truong: {
    nhaCungCap?: ExtractedField;
    maSoThue?: ExtractedField;
    /** Mọi mã số thuế đọc được (người bán, người mua…) để ghép nhà cung cấp. */
    cacMaSoThue: string[];
    soChungTu?: ExtractedField;
    kyHieu?: ExtractedField;
    ngay?: ExtractedField;
    bienSo?: ExtractedField;
    nguoiGiao?: ExtractedField;
    tienHang?: ExtractedField;
    thue?: ExtractedField;
    tongTien?: ExtractedField;
    /** Phiếu cân: kg, 4 chữ số lẻ. */
    canCaBiKg?: ExtractedField;
    canBiKg?: ExtractedField;
    canHangKg?: ExtractedField;
  };
  dong: ExtractedLine[];
  /** Dòng nằm trong bảng nhưng không đọc được thành dòng hàng — để người kiểm xem ảnh. */
  dongKhongDoc: string[];
}

interface Row {
  index: number;
  text: string;
  folded: string;
  confidence: number;
}

const scale = (confidence: number, percent: number) => Math.max(0, Math.min(10_000, Math.round((confidence * percent) / 100)));
const phrase = (words: readonly string[]) => new RegExp(`(?<![a-z0-9])(?:${words.map((w) => fold(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![a-z0-9])`);

function toRows(blocks: readonly OcrBlock[]): Row[] {
  return blocks.map((b, index) => {
    const text = b.text.normalize('NFC').trim();
    return { index, text, folded: fold(text), confidence: Number.isFinite(b.confidence) ? b.confidence : UNKNOWN_CONFIDENCE };
  });
}

/** Giá trị sau từ khóa (từ khóa ở đầu dòng hoặc sau dấu cách/ngăn cách). Trả về chuỗi gốc sau từ khóa và dấu ":". */
function valueAfter(row: Row, words: readonly string[]): string | null {
  const sorted = [...words].map(fold).sort((a, b) => b.length - a.length);
  for (const word of sorted) {
    const re = new RegExp(`(?<![a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`);
    const m = re.exec(row.folded);
    if (!m) continue;
    const rest = row.text.slice(m.index + m[0].length).replace(/^\s*[:：\-–.]?\s*(?:\([^)]*\)\s*[:：]?\s*)?/u, '').trim();
    if (rest) return rest;
  }
  return null;
}

function splitCells(text: string): string[] {
  return text
    .split(/\s*\|\s*|\t+|\s{2,}/u)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
}

/** Số cuối cùng trong chuỗi (dạng tiền), bỏ phần trăm. */
function lastMoney(text: string): string | null {
  const withoutPercent = text.replace(/\d+(?:[.,]\d+)?\s*%/g, '');
  const all = [...withoutPercent.matchAll(/\d{1,3}(?:[.,\s]\d{3})+|\d+/g)].map((m) => m[0]);
  for (let i = all.length - 1; i >= 0; i--) {
    const v = parseVnMoney(all[i]!);
    if (v !== null) return v;
  }
  return null;
}

function weightKg(text: string): string | null {
  const m = /(\d[\d.,]*)\s*(kg|kgs|tấn|tan|t)?\b/iu.exec(text);
  if (!m) return null;
  const q = parseVnQuantity(m[1]!);
  if (!q) return null;
  const unit = fold(m[2] ?? 'kg');
  const scaled = parseQuantity(q.value)!;
  return formatQuantity(unit === 'kg' || unit === 'kgs' ? scaled : scaled * 1000n);
}

export function detectKind(rows: readonly Row[], config: DocPhieuConfig): DocumentKind {
  const groups: [DocumentKind, RegExp][] = [
    // M22-9: phiếu đề nghị vật tư xét trước (tiêu đề "phiếu đề nghị cấp vật tư" không lẫn với phiếu giao, phiếu cân, hóa đơn).
    ['DE_NGHI_VAT_TU', phrase(config.deNghiVatTu.tuKhoaLoai)],
    ['PHIEU_CAN', phrase(config.tuKhoa.loaiPhieuCan)],
    ['HOA_DON', phrase(config.tuKhoa.loaiHoaDon)],
    ['PHIEU_GIAO', phrase(config.tuKhoa.loaiPhieuGiao)],
  ];
  // Từ khóa nào xuất hiện sớm nhất (dòng đầu là tiêu đề) thì chọn loại đó.
  for (const row of rows) for (const [kind, re] of groups) if (re.test(row.folded)) return kind;
  return 'CHUA_RO';
}

/** Trích trường và dòng hàng từ các khối chữ của lần đọc. */
export function extractDocument(blocks: readonly OcrBlock[], config: DocPhieuConfig): ExtractionResult {
  const rows = toRows(blocks);
  const kind = detectKind(rows, config);
  const result: ExtractionResult = { loai: kind, truong: { cacMaSoThue: [] }, dong: [], dongKhongDoc: [] };
  const t = result.truong;
  const field = (row: Row, giaTri: string, percent = 100): ExtractedField => ({ giaTri, doTinCay: scale(row.confidence, percent), khoi: row.index });

  // ---- Bảng hàng: tìm dòng tiêu đề, rồi các dòng cho tới dòng kết thúc.
  const columnRe = (Object.keys(config.tieuDeCot) as (keyof DocPhieuConfig['tieuDeCot'])[]).map((key) => [key, phrase(config.tieuDeCot[key])] as const);
  let tableStart = -1;
  let tableEnd = rows.length;
  let columns: Record<string, number> = {};
  let headerCells = 0;
  for (const row of rows) {
    const cells = splitCells(row.text);
    if (cells.length < 3) continue;
    const mapping: Record<string, number> = {};
    cells.forEach((cell, i) => {
      const f = fold(cell);
      for (const [key, re] of columnRe) if (!(key in mapping) && re.test(f)) mapping[key] = i;
    });
    if ('tenHang' in mapping && 'soLuong' in mapping && Object.keys(mapping).length >= 3) {
      tableStart = row.index;
      columns = mapping;
      headerCells = cells.length;
      break;
    }
  }
  if (tableStart >= 0) {
    const stop = phrase(config.tuKhoa.ketThucBang);
    for (let i = tableStart + 1; i < rows.length; i++) {
      const row = rows[i]!;
      const startsWithStop = stop.exec(row.folded)?.index === 0;
      if (startsWithStop) {
        tableEnd = i;
        break;
      }
      const cells = splitCells(row.text);
      const cell = (key: string) => (key in columns ? cells[columns[key]!] ?? null : null);
      const name = cell('tenHang');
      const qty = cell('soLuong') ? parseVnQuantity(cell('soLuong')!.replace(/\s*(kg|tấn|tan|m3|m³|bao|cái)\.?$/iu, '')) : null;
      if (!name || !qty || cells.length < Math.min(headerCells, Math.max(...Object.values(columns)) + 1)) {
        result.dongKhongDoc.push(row.text);
        continue;
      }
      const full = cells.length === headerCells ? 100 : 70;
      const priceText = cell('donGia');
      const amountText = cell('thanhTien');
      const price = priceText ? parseVnMoney(priceText) : null;
      const amount = amountText ? parseVnMoney(amountText) : null;
      const qtyPercent = qty.ambiguous ? 60 : full;
      result.dong.push({
        tenHang: name,
        donVi: cell('donVi'),
        soLuong: qty.value,
        donGia: price,
        thanhTien: amount,
        doTinCay: {
          ten: scale(row.confidence, full),
          donVi: scale(row.confidence, full),
          soLuong: scale(row.confidence, qtyPercent),
          donGia: price === null ? 0 : scale(row.confidence, full),
          thanhTien: amount === null ? 0 : scale(row.confidence, full),
        },
        khoi: row.index,
      });
    }
  }
  const inTable = (row: Row) => tableStart >= 0 && row.index >= tableStart && row.index < tableEnd;

  // ---- Trường nhãn: lấy dòng đầu tiên khớp (ngoài bảng hàng).
  const labeled = (words: readonly string[], pick: (value: string) => string | null, percent = 100): ExtractedField | undefined => {
    for (const row of rows) {
      if (inTable(row)) continue;
      const value = valueAfter(row, words);
      const picked = value === null ? null : pick(value);
      if (picked) return field(row, picked, percent);
    }
    return undefined;
  };
  const firstToken = (v: string) => /^[^\s,;|]+/.exec(v)?.[0] ?? null;
  const rest = (v: string) => v.replace(/\s+(?:ngay|ky hieu|mst)\b.*$/iu, '').trim() || null;
  t.soChungTu = labeled(config.tuKhoa.soChungTu, (v) => (/\d/.test(v) ? firstToken(v) : null));
  t.kyHieu = labeled(config.tuKhoa.kyHieu, firstToken);
  t.nguoiGiao = labeled(config.tuKhoa.nguoiGiao, rest);
  t.nhaCungCap = labeled(config.tuKhoa.nhaCungCap, rest);
  if (!t.nhaCungCap) {
    // Dòng đầu phiếu thường là tên đơn vị bán (tiêu đề in sẵn): khớp mẫu yếu hơn nên hệ số thấp.
    const head = rows.find((r) => /(cong ty|doanh nghiep|htx|co so|xi nghiep)/.test(r.folded));
    if (head) t.nhaCungCap = field(head, head.text, 80);
  }

  // Ngày: ưu tiên dòng có từ khóa ngày, rồi dòng bất kỳ có ngày hợp lệ.
  for (const pass of [0, 1]) {
    if (t.ngay) break;
    for (const row of rows) {
      if (inTable(row)) continue;
      if (pass === 0 && !phrase(config.tuKhoa.ngay).test(row.folded)) continue;
      const date = parseVnDate(row.text);
      if (date) {
        t.ngay = field(row, date, pass === 0 ? 100 : 80);
        break;
      }
    }
  }

  // Mã số thuế: theo từ khóa, đủ độ dài cấu hình.
  const taxRe = phrase(config.tuKhoa.maSoThue);
  for (const row of rows) {
    if (inTable(row) || !taxRe.test(row.folded)) continue;
    const value = valueAfter(row, config.tuKhoa.maSoThue);
    const digits = value?.replace(/\D/g, '') ?? '';
    if (digits && config.doDaiMaSoThue.includes(digits.length) && !t.cacMaSoThue.includes(digits)) {
      t.cacMaSoThue.push(digits);
      if (!t.maSoThue) t.maSoThue = field(row, digits);
    }
  }

  // Biển số xe: theo mẫu cấu hình trên chữ in hoa; có từ khóa "biển số" thì chắc hơn.
  const plateRe = new RegExp(config.mauBienSo, 'u');
  const plateLabel = phrase(config.tuKhoa.bienSo);
  for (const row of rows) {
    if (inTable(row)) continue;
    const m = plateRe.exec(row.text.toUpperCase());
    if (m) {
      t.bienSo = field(row, m[0].replace(/\s+/g, ' ').trim(), plateLabel.test(row.folded) ? 100 : 70);
      break;
    }
  }

  // Tiền: lấy dòng cuối cùng khớp mỗi từ khóa (cộng dồn xuống cuối phiếu).
  const money = (words: readonly string[]): ExtractedField | undefined => {
    const re = phrase(words);
    let found: ExtractedField | undefined;
    for (const row of rows) {
      if (inTable(row) || !re.test(row.folded)) continue;
      const v = lastMoney(valueAfter(row, words) ?? '');
      if (v !== null) found = field(row, v);
    }
    return found;
  };
  t.tienHang = money(config.tuKhoa.tienHang);
  t.thue = money(config.tuKhoa.thue);
  t.tongTien = money(config.tuKhoa.tongTien);
  if (t.tongTien && t.tienHang && t.tongTien.khoi === t.tienHang.khoi) t.tongTien = undefined;

  // Phiếu cân: cả bì, bì, hàng — kiểm theo thứ tự cả bì → hàng → bì vì "bì" nằm trong "cả bì".
  if (kind === 'PHIEU_CAN') {
    const reCaBi = phrase(config.tuKhoa.canCaBi);
    const reHang = phrase(config.tuKhoa.canHang);
    const reBi = phrase(config.tuKhoa.canBi);
    for (const row of rows) {
      const slot = reCaBi.test(row.folded) ? 'canCaBiKg' : reHang.test(row.folded) ? 'canHangKg' : reBi.test(row.folded) ? 'canBiKg' : null;
      if (!slot || t[slot]) continue;
      const words = slot === 'canCaBiKg' ? config.tuKhoa.canCaBi : slot === 'canHangKg' ? config.tuKhoa.canHang : config.tuKhoa.canBi;
      const kg = weightKg(valueAfter(row, words) ?? '');
      if (kg !== null) t[slot] = field(row, kg);
    }
  }
  return result;
}

// ---------------------------------------------------------------- M22-9: phiếu đề nghị vật tư

export interface RequisitionLineExtract {
  tenHang: string;
  donVi: string | null;
  soLuong: string | null;
  /** YYYY-MM-DD. */
  ngayCan: string | null;
  /** Chữ hạng mục / vị trí như trên phiếu (để gợi ý hạng mục). */
  hangMuc: string | null;
  ghiChu: string | null;
  doTinCay: { ten: number; donVi: number; soLuong: number; ngayCan: number; hangMuc: number; ghiChu: number };
  khoi: number | null;
}

export interface RequisitionExtraction {
  loai: 'DE_NGHI_VAT_TU';
  truong: { soChungTu?: ExtractedField; ngay?: ExtractedField };
  dong: RequisitionLineExtract[];
  dongKhongDoc: string[];
}

/**
 * M22-9 (docs/58 mục H; PL-17, PL-18 — CHUA-DOI-CHIEU): trích phiếu đề nghị mua/cấp vật tư. Chỉ lấy số phiếu, ngày phiếu và bảng vật tư
 * theo tiêu đề cột cấu hình (`docPhieu.deNghiVatTu`). KHÔNG trích người đề nghị, người duyệt, chữ ký (dữ liệu cá nhân chỉ còn trong ảnh).
 * Ngày cần viết tắt "dd/mm" lấy năm của ngày phiếu. Chữ viết tay có độ tin cậy OCR thấp nên ô tự tô đỏ theo ngưỡng cấu hình.
 */
export function extractRequisition(blocks: readonly OcrBlock[], config: DocPhieuConfig): RequisitionExtraction {
  const rows = toRows(blocks);
  const cfg = config.deNghiVatTu;
  const result: RequisitionExtraction = { loai: 'DE_NGHI_VAT_TU', truong: {}, dong: [], dongKhongDoc: [] };
  const field = (row: Row, giaTri: string, percent = 100): ExtractedField => ({ giaTri, doTinCay: scale(row.confidence, percent), khoi: row.index });
  const keys = Object.keys(cfg.tieuDeCot) as (keyof DocPhieuConfig['deNghiVatTu']['tieuDeCot'])[];
  // Tiêu đề dài khớp trước ("ten vat tu" trước "vat tu"); mỗi ô chỉ gán cho MỘT cột.
  const columnRe = keys.map((key) => [key, phrase(cfg.tieuDeCot[key])] as const);
  let tableStart = -1;
  let tableEnd = rows.length;
  let columns: Partial<Record<(typeof keys)[number], number>> = {};
  let headerCells = 0;
  for (const row of rows) {
    const cells = splitCells(row.text);
    if (cells.length < 3) continue;
    const mapping: Partial<Record<(typeof keys)[number], number>> = {};
    cells.forEach((cell, i) => {
      const f = fold(cell);
      for (const [key, re] of columnRe) {
        if (mapping[key] === undefined && re.test(f)) {
          mapping[key] = i;
          break;
        }
      }
    });
    if (mapping.tenVatTu !== undefined && mapping.soLuong !== undefined) {
      tableStart = row.index;
      columns = mapping;
      headerCells = cells.length;
      break;
    }
  }
  const inTable = (row: Row) => tableStart >= 0 && row.index >= tableStart && row.index < tableEnd;
  if (tableStart >= 0) {
    const stop = phrase(config.tuKhoa.ketThucBang);
    for (let i = tableStart + 1; i < rows.length; i++) {
      const row = rows[i]!;
      // Hết bảng: dòng bắt đầu bằng từ khóa kết thúc, hoặc dòng không còn chia cột (chân phiếu: người đề nghị, chữ ký — không đưa vào
      // "dòng không đọc được" để họ tên không lọt ra ngoài ảnh gốc).
      if (stop.exec(row.folded)?.index === 0 || splitCells(row.text).length < 3) {
        tableEnd = i;
        break;
      }
    }
  }

  // Đầu phiếu: số phiếu và ngày phiếu (ngoài bảng). Không lấy tên người.
  for (const row of rows) {
    if (inTable(row)) continue;
    if (!result.truong.soChungTu) {
      const v = valueAfter(row, config.tuKhoa.soChungTu);
      const token = v && /\d/.test(v) ? /^[^\s,;|]+/.exec(v)?.[0] ?? null : null;
      if (token) result.truong.soChungTu = field(row, token);
    }
    if (!result.truong.ngay && phrase(config.tuKhoa.ngay).test(row.folded) && !/ngay can/.test(row.folded)) {
      const date = parseVnDate(row.text);
      if (date) result.truong.ngay = field(row, date);
    }
  }
  const slipYear = result.truong.ngay?.giaTri.slice(0, 4) ?? null;
  const neededDate = (text: string): string | null => {
    const full = parseVnDate(text);
    if (full) return full;
    const m = /(?<!\d)(\d{1,2})\s*[/.\-]\s*(\d{1,2})(?![\d/.\-])/.exec(text);
    return m && slipYear ? parseVnDate(`${m[1]}/${m[2]}/${slipYear}`) : null;
  };

  if (tableStart >= 0) {
    for (let i = tableStart + 1; i < tableEnd; i++) {
      const row = rows[i]!;
      const cells = splitCells(row.text);
      const cell = (key: (typeof keys)[number]) => (columns[key] !== undefined ? cells[columns[key]!] ?? null : null);
      const name = cell('tenVatTu');
      const qtyText = cell('soLuong');
      const qty = qtyText ? parseVnQuantity(qtyText.replace(/\s*(kg|tấn|tan|m3|m³|bao|cái|cay|cây|md|m)\.?$/iu, '')) : null;
      if (!name || !qty) {
        result.dongKhongDoc.push(row.text);
        continue;
      }
      // Ô ghi chú ở cột cuối để trống thì dòng vẫn đủ cột.
      const full = cells.length === headerCells || (cells.length === headerCells - 1 && columns.ghiChu === headerCells - 1) ? 100 : 70;
      const dateText = cell('ngayCan');
      const date = dateText ? neededDate(dateText) : null;
      const location = cell('hangMuc');
      const note = cell('ghiChu');
      result.dong.push({
        tenHang: name,
        donVi: cell('donVi'),
        soLuong: qty.value,
        ngayCan: date,
        hangMuc: location,
        ghiChu: note,
        doTinCay: {
          ten: scale(row.confidence, full),
          donVi: scale(row.confidence, full),
          soLuong: scale(row.confidence, qty.ambiguous ? 60 : full),
          ngayCan: date === null ? 0 : scale(row.confidence, full),
          hangMuc: location === null ? 0 : scale(row.confidence, full),
          ghiChu: note === null ? 0 : scale(row.confidence, full),
        },
        khoi: row.index,
      });
    }
  }
  return result;
}
