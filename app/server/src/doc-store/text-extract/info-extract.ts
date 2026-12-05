// M28-6 (docs/61 mục 4.7; TC-PL-015): trích số, ký hiệu, ngày, nơi ban hành, trích yếu, người ký từ chữ TRANG ĐẦU bằng quy tắc cấu hình
// (`khoHoSo.trichChu.mau`) — không dùng mô hình học máy. Kết quả chỉ là BẢN NHÁP: mỗi trường có độ tin cậy (0–10000) và câu gốc để người
// kiểm đối chiếu; không bao giờ tự ghi vào bản ghi chính thức của tài liệu.
import type { TrichChuConfig } from './config.js';
import type { ExtractedPage } from './extractors.js';

export interface InfoField {
  giaTri: string;
  /** 0–10000: độ tin cậy dòng chữ gốc (OCR) nhân hệ số của quy tắc. Chữ có sẵn trong PDF, Word, Excel tính 10000. */
  doTinCay: number;
  cauGoc: string;
}

export const INFO_FIELD_NAMES = ['soVanBan', 'kyHieu', 'ngayVanBan', 'noiBanHanh', 'trichYeu', 'nguoiKy'] as const;
export type InfoFieldName = (typeof INFO_FIELD_NAMES)[number];

export interface InfoDraft {
  truong: Partial<Record<InfoFieldName, InfoField>>;
  /** Loại hồ sơ đoán theo từ khóa của loại (cấu hình `khoHoSo.loaiHoSo`). */
  loaiDoan: InfoField | null;
}

/** Hệ số (phần trăm) theo độ chắc của từng quy tắc: số và ngày chắc nhất, người ký và loại đoán chắc ít nhất. */
const FACTOR = { soVanBan: 100, kyHieu: 100, ngayVanBan: 100, trichYeu: 90, noiBanHanh: 80, nguoiKy: 60, loaiDoan: 60 } as const;
const HEAD_LINES = 15;
const TAIL_LINES = 8;

interface Line {
  text: string;
  confidence: number;
}

function linesOf(page: ExtractedPage): Line[] {
  const out: Line[] = [];
  if (page.blocks?.length) {
    for (const block of page.blocks) for (const part of block.text.split(/\r?\n/)) if (part.trim()) out.push({ text: part.trim(), confidence: block.confidence });
  } else {
    for (const part of page.text.split(/\r?\n/)) if (part.trim()) out.push({ text: part.trim(), confidence: 10_000 });
  }
  return out;
}

const scaled = (confidence: number, percent: number) => Math.round((confidence * percent) / 100);
const regex = (source: string, flags: string) => new RegExp(source, flags);

function validDate(day: number, month: number, year: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function extractDocumentInfo(
  page: ExtractedPage,
  config: Pick<TrichChuConfig, 'mau'>,
  docTypes: readonly { ma: string; tuKhoa?: readonly string[] }[] = [],
): InfoDraft {
  const lines = linesOf(page);
  const head = lines.slice(0, HEAD_LINES);
  const truong: InfoDraft['truong'] = {};

  // Số và ký hiệu: "Số: 123/QĐ-CTY" → số "123/QĐ-CTY", ký hiệu "QĐ-CTY".
  numberSearch: for (const source of config.mau.so) {
    const re = regex(source, 'iu');
    for (const line of head) {
      const m = re.exec(line.text);
      const value = m?.[1]?.replace(/[.,;:]+$/g, '');
      if (!value) continue;
      truong.soVanBan = { giaTri: value, doTinCay: scaled(line.confidence, FACTOR.soVanBan), cauGoc: line.text };
      const slash = value.indexOf('/');
      if (slash > 0 && slash < value.length - 1) truong.kyHieu = { giaTri: value.slice(slash + 1), doTinCay: scaled(line.confidence, FACTOR.kyHieu), cauGoc: line.text };
      break numberSearch;
    }
  }

  // Ngày: ưu tiên mẫu đứng trước trong cấu hình ("ngày … tháng … năm …"), tìm ở phần đầu trang.
  dateSearch: for (const source of config.mau.ngay) {
    const re = regex(source, 'iu');
    for (const line of lines.slice(0, 20)) {
      const g = re.exec(line.text)?.groups;
      if (!g?.d || !g.m || !g.y) continue;
      const value = validDate(Number(g.d), Number(g.m), Number(g.y));
      if (!value) continue;
      truong.ngayVanBan = { giaTri: value, doTinCay: scaled(line.confidence, FACTOR.ngayVanBan), cauGoc: line.text };
      break dateSearch;
    }
  }

  // Trích yếu ("V/v …", "Về việc …"): lấy dòng đầu khớp.
  subjectSearch: for (const source of config.mau.trichYeu) {
    const re = regex(source, 'iu');
    for (const line of lines.slice(0, 30)) {
      const value = re.exec(line.text)?.[1]?.trim();
      if (!value) continue;
      truong.trichYeu = { giaTri: value, doTinCay: scaled(line.confidence, FACTOR.trichYeu), cauGoc: line.text };
      break subjectSearch;
    }
  }

  // Nơi ban hành: dòng tiêu đề viết hoa ở đầu trang (phân biệt hoa, thường).
  issuerSearch: for (const source of config.mau.noiBanHanh) {
    const re = regex(source, 'u');
    for (const line of lines.slice(0, 8)) {
      const value = re.exec(line.text)?.[1]?.trim();
      if (!value) continue;
      truong.noiBanHanh = { giaTri: value, doTinCay: scaled(line.confidence, FACTOR.noiBanHanh), cauGoc: line.text };
      break issuerSearch;
    }
  }

  // Người ký: dòng cuối trang trông như họ tên (mẫu phân biệt hoa, thường); lấy dòng khớp cuối cùng.
  const tail = lines.slice(-TAIL_LINES).filter((line) => !/^(nơi nhận|kính gửi|như trên|lưu)/iu.test(line.text));
  for (const source of config.mau.nguoiKy) {
    const re = regex(source, 'u');
    for (const line of [...tail].reverse()) {
      const value = re.exec(line.text)?.[1]?.trim();
      if (!value) continue;
      truong.nguoiKy = { giaTri: value, doTinCay: scaled(line.confidence, FACTOR.nguoiKy), cauGoc: line.text };
      break;
    }
    if (truong.nguoiKy) break;
  }

  // Loại hồ sơ đoán theo từ khóa: khớp nguyên từ, không phân biệt hoa thường nhưng GIỮ DẤU (để "sổ" không khớp "Số"); nhiều từ khóa trùng nhất thì thắng.
  let loaiDoan: InfoField | null = null;
  const lowered = page.text.normalize('NFC').toLowerCase();
  const average = lines.length ? Math.round(lines.reduce((sum, l) => sum + l.confidence, 0) / lines.length) : 0;
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let best = 0;
  for (const type of docTypes) {
    const hits = (type.tuKhoa ?? [])
      .map((k) => k.normalize('NFC').toLowerCase().trim())
      .filter((k) => k && new RegExp(`(^|[^\\p{L}\\p{N}])${escape(k)}($|[^\\p{L}\\p{N}])`, 'u').test(lowered));
    if (hits.length > best) {
      best = hits.length;
      loaiDoan = { giaTri: type.ma, doTinCay: Math.min(scaled(average, FACTOR.loaiDoan), 6000), cauGoc: hits[0]! };
    }
  }
  return { truong, loaiDoan };
}
