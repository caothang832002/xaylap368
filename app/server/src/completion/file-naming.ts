// VC-2 (docs/74): quy ước đặt tên tệp là cấu hình của 368. Tệp này không import gì, để giao diện dùng chung đúng một luật với máy chủ.
// Mặc định chưa bật (thuTu rỗng). Khi bật, tên (bỏ đuôi) phải có đúng các phần, đúng thứ tự, cách nhau bởi dấu ngăn.
// Phần "Số" là 1–6 chữ số. Phần "Loại" và "Bộ môn" phải thuộc danh mục nếu danh mục không rỗng (không phân biệt hoa thường;
// tên gợi ý dùng đúng mã trong danh mục). Các phần còn lại là mã gồm chữ, số hoặc dấu + (lý trình kiểu Km1+250), tối đa 24 ký tự.
// Mã dự án trong phần mềm thường chứa dấu ngăn (ví dụ DA-…): khi so và khi gợi ý thì bỏ dấu ngăn đó. Mã sau khi bỏ mà rỗng
// hoặc không còn là một mã hợp lệ thì không lấy làm mốc — không vì mã dự án mà làm tên tệp khác thành lệch.

export const FILE_NAME_SETTING_KEY = 'quyUocDatTenTep';

export const FILE_NAME_PARTS = ['DU_AN', 'DON_VI_LAP', 'KHU_VUC_LY_TRINH', 'LOAI', 'BO_MON', 'SO'] as const;
export type FileNamePart = (typeof FILE_NAME_PARTS)[number];

export const FILE_NAME_PART_LABELS: Record<FileNamePart, string> = {
  DU_AN: 'Dự án',
  DON_VI_LAP: 'Đơn vị lập',
  KHU_VUC_LY_TRINH: 'Khu vực hoặc lý trình',
  LOAI: 'Loại',
  BO_MON: 'Bộ môn',
  SO: 'Số',
};

export type FileNameSeparator = '-' | '_' | '.';

export interface FileNameCode {
  ma: string;
  ten: string;
}

export interface FileNameConvention {
  dauNgan: FileNameSeparator;
  thuTu: FileNamePart[];
  loai: FileNameCode[];
  boMon: FileNameCode[];
}

export const DEFAULT_FILE_NAME_CONVENTION: FileNameConvention = {
  dauNgan: '-',
  thuTu: [],
  loai: [],
  boMon: [],
};

export interface FileNameValues {
  duAn?: string | null;
  donViLap?: string | null;
  khuVucLyTrinh?: string | null;
  loai?: string | null;
  boMon?: string | null;
  so?: string | null;
}

export interface FileNameCheck {
  bat: boolean;
  khop: boolean;
  canhBao: string | null;
  tenGoiY: string | null;
  mau: string;
}

const PART_SET = new Set<string>(FILE_NAME_PARTS);
const SEPARATORS = new Set<string>(['-', '_', '.']);
const CODE_RE = /^[A-Z0-9]{1,12}$/;
const TOKEN_RE = /^[A-Za-z0-9+]{1,24}$/;
const SO_RE = /^\d{1,6}$/;
const EXT_RE = /\.([A-Za-z0-9]{1,8})$/;
const DEFAULT_TOKEN: Record<FileNamePart, string> = {
  DU_AN: 'DUAN',
  DON_VI_LAP: 'DV',
  KHU_VUC_LY_TRINH: 'KV',
  LOAI: 'LOAI',
  BO_MON: 'BM',
  SO: '001',
};

function codesFrom(value: unknown): FileNameCode[] {
  if (!Array.isArray(value)) return [];
  const out: FileNameCode[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const ma = String((item as { ma?: unknown }).ma ?? '').trim().toUpperCase();
    const ten = String((item as { ten?: unknown }).ten ?? '').trim();
    if (!CODE_RE.test(ma) || ten.length < 1 || ten.length > 80 || seen.has(ma)) continue;
    seen.add(ma);
    out.push({ ma, ten });
    if (out.length >= 40) break;
  }
  return out;
}

/** Đọc JSON đã lưu. Mục hỏng thì bỏ, không làm hỏng cả cấu hình. */
export function fileNameConventionFrom(value: unknown): FileNameConvention {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const dauNgan = SEPARATORS.has(String(raw.dauNgan)) ? (raw.dauNgan as FileNameSeparator) : '-';
  const thuTu: FileNamePart[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.thuTu)) {
    for (const item of raw.thuTu) {
      const code = String(item);
      if (!PART_SET.has(code) || seen.has(code)) continue;
      seen.add(code);
      thuTu.push(code as FileNamePart);
    }
  }
  return { dauNgan, thuTu, loai: codesFrom(raw.loai), boMon: codesFrom(raw.boMon) };
}

export function conventionEnabled(convention: FileNameConvention): boolean {
  return convention.thuTu.length > 0;
}

function stemAndExtension(fileName: string): { stem: string; ext: string } {
  const base = (fileName.split(/[/\\]/).pop() ?? fileName).trim();
  const match = EXT_RE.exec(base);
  if (!match) return { stem: base, ext: '' };
  return { stem: base.slice(0, base.length - match[0].length), ext: match[0] };
}

function catalogOf(convention: FileNameConvention, part: FileNamePart): FileNameCode[] {
  if (part === 'LOAI') return convention.loai;
  if (part === 'BO_MON') return convention.boMon;
  return [];
}

/** Mã dự án bỏ dấu ngăn. Rỗng hoặc không còn là mã thì trả null (không lấy làm mốc). */
export function namingToken(part: FileNamePart, raw: string | null | undefined, convention: FileNameConvention): string | null {
  if (raw == null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  if (part === 'DU_AN') text = text.split(convention.dauNgan).join('');
  if (!text) return null;
  if (part === 'SO') return SO_RE.test(text) ? text : null;
  const catalog = catalogOf(convention, part);
  if (catalog.length) {
    const hit = catalog.find((item) => item.ma.toUpperCase() === text.toUpperCase());
    return hit ? hit.ma : null;
  }
  return TOKEN_RE.test(text) ? text : null;
}

function valueOf(values: FileNameValues | undefined, part: FileNamePart): string | null | undefined {
  if (!values) return undefined;
  if (part === 'DU_AN') return values.duAn;
  if (part === 'DON_VI_LAP') return values.donViLap;
  if (part === 'KHU_VUC_LY_TRINH') return values.khuVucLyTrinh;
  if (part === 'LOAI') return values.loai;
  if (part === 'BO_MON') return values.boMon;
  return values.so;
}

function defaultToken(convention: FileNameConvention, part: FileNamePart): string {
  const catalog = catalogOf(convention, part);
  if (catalog.length) return catalog[0]!.ma;
  return DEFAULT_TOKEN[part];
}

/**
 * So tên tệp với quy ước. Không bao giờ ném lỗi: tên lệch vẫn là một kết quả, người gọi quyết định có gắn vào phản hồi hay không.
 * Khi quy ước tắt, `khop` là true và không có tên gợi ý.
 */
export function checkFileName(convention: FileNameConvention, fileName: string, values?: FileNameValues): FileNameCheck {
  if (!conventionEnabled(convention)) {
    return { bat: false, khop: true, canhBao: null, tenGoiY: null, mau: '' };
  }
  const mau = convention.thuTu.map((part) => FILE_NAME_PART_LABELS[part]).join(convention.dauNgan);
  const { stem, ext } = stemAndExtension(fileName);
  const pieces = stem.split(convention.dauNgan);
  const problems: string[] = [];
  const parsed: Partial<Record<FileNamePart, string>> = {};
  if (pieces.length !== convention.thuTu.length || pieces.some((piece) => piece.length === 0)) {
    problems.push(`Tên cần đúng ${convention.thuTu.length} phần, cách nhau bởi "${convention.dauNgan}" (${mau}).`);
  } else {
    convention.thuTu.forEach((part, index) => {
      const token = pieces[index]!;
      const label = FILE_NAME_PART_LABELS[part];
      const catalog = catalogOf(convention, part);
      let canonical: string | null = null;
      if (part === 'SO') {
        canonical = SO_RE.test(token) ? token : null;
        if (!canonical) problems.push(`Phần ${label} phải là số có từ 1 đến 6 chữ số.`);
      } else if (catalog.length) {
        const hit = catalog.find((item) => item.ma.toUpperCase() === token.toUpperCase());
        canonical = hit ? hit.ma : null;
        if (!canonical) problems.push(`Phần ${label} "${token}" không có trong danh mục.`);
      } else if (TOKEN_RE.test(token)) {
        canonical = token;
      } else {
        problems.push(`Phần ${label} chỉ gồm chữ, số hoặc dấu +, tối đa 24 ký tự.`);
      }
      const expected = namingToken(part, valueOf(values, part), convention);
      if (canonical && expected && canonical.toUpperCase() !== expected.toUpperCase()) {
        problems.push(`Phần ${label} phải là "${expected}".`);
        canonical = expected;
      }
      if (canonical) parsed[part] = canonical;
    });
  }
  if (problems.length === 0) return { bat: true, khop: true, canhBao: null, tenGoiY: null, mau };
  const tenGoiY = convention.thuTu.map((part) => namingToken(part, valueOf(values, part), convention) ?? parsed[part] ?? defaultToken(convention, part)).join(convention.dauNgan) + ext;
  return {
    bat: true,
    khop: false,
    canhBao: `Tên tệp chưa theo quy ước (${mau}). ${problems.slice(0, 3).join(' ')}`,
    tenGoiY,
    mau,
  };
}

/** Lời hiện trên màn hình. Không có cảnh báo thì null. */
export function namingNoticeText(check: Pick<FileNameCheck, 'canhBao' | 'tenGoiY'> | null | undefined): string | null {
  if (!check?.canhBao) return null;
  return check.tenGoiY ? `${check.canhBao} Tên gợi ý: ${check.tenGoiY}.` : check.canhBao;
}

/** Gắn cảnh báo vào thân phản hồi. `warning` null thì trả đúng object cũ, không thêm trường. */
export function withNamingWarning<T extends object>(body: T, warning: FileNameCheck | null): T | (T & { quyUocTen: FileNameCheck }) {
  if (!warning) return body;
  return { ...body, quyUocTen: warning };
}
