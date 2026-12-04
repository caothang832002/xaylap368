// M22-5 (docs/55 mục 3.2, 4.3, 6.2, 6.5): kiểu dữ liệu và hàm thuần của màn hình TRỢ LÝ hỏi đáp và thẻ Quản trị → Trợ lý AI.
// Mọi con số do máy chủ tính, đã che theo quyền của CHÍNH người hỏi (TC-PL-015, TC-PL-016); giao diện chỉ hiển thị, không suy ra số bị che.
// Tiền là chuỗi số nguyên đồng; tỷ lệ là phần vạn (10000 = 100%); `null` = "không được xem".
import { formatDate, formatMoney, formatRateBp } from '../format';

export type ToolColumnKind = 'TIEN' | 'PHAN_VAN' | 'SO' | 'NGAY' | 'CHU';
export type ToolCell = string | number | null;

export interface ToolColumn {
  khoa: string;
  nhan: string;
  kieu: ToolColumnKind;
  caNhan?: boolean;
}

export interface ToolSource {
  loai: string;
  ma: string;
  nhan: string;
  /** Đường dẫn trong ứng dụng dạng "#/du-an/<mã>/tien-do". */
  duongDan: string;
}

export interface ToolResult {
  congCu: string;
  tieuDe: string;
  cot: ToolColumn[];
  dong: Record<string, ToolCell>[];
  nguon: ToolSource[];
  ghiChu: string[];
  tongHop: Record<string, number>;
}

export interface NumberCheck {
  hopLe: boolean;
  soKhongCoNguon: string[];
  soDaKiem: number;
}

export type Rating = 'DUNG' | 'SAI';

/** Một lượt hỏi đáp — chung cho kết quả POST /tro-ly/hoi và một dòng của GET /tro-ly/lich-su. */
export interface AssistantTurnView {
  luotId: string;
  phienId: string;
  cauHoi: string;
  traLoi: string;
  traLoiDuoc: boolean;
  bang: ToolResult[] | null;
  nguon: ToolSource[] | null;
  /** Kết quả hỏi: đối tượng nhà cung cấp; lịch sử: mã nhà cung cấp kèm cờ `guiRaNgoai` riêng. */
  nhaCungCap: { ma: string; ten: string; guiRaNgoai: boolean } | string;
  guiRaNgoai?: boolean;
  kiemSo: NumberCheck | null;
  daThay: boolean;
  danhGia?: Rating | null;
  ghiChuDanhGia?: string | null;
  luc?: string;
  goiY?: string[];
  ghiChuVet?: string[];
  boKhoiKeHoach?: { congCu: string; lyDo: string }[];
  khoangThoiGian?: { nhan: string; tuNgay: string; denNgay: string };
}

export interface SampleQuestion {
  cauHoi: string;
  congCu: string;
  tuKhoa?: string[];
}

export interface AdminSamples {
  dangDungMacDinh: boolean;
  cauHoi: SampleQuestion[];
  macDinh: SampleQuestion[];
}

export interface AdminTraceTurn extends AssistantTurnView {
  nguoiHoi: string;
  keHoach: unknown;
}

export interface AdminTrace {
  tong: number;
  trang: number;
  luot: AdminTraceTurn[];
}

export interface AssistantTerm {
  id: string;
  thuatNgu: string;
  dongNghia: string[];
  yNghia: string | null;
  congCu: string | null;
  duAnId: string | null;
  daXacNhan: boolean;
  xacNhanLuc: string | null;
}

export interface ToolSpec {
  ma: string;
  moTa: string;
  thamSo: string[];
}

export interface TroLyAiConfig {
  batDieuHanh: boolean;
  batTroLy: boolean;
  choPhepNhaCungCapNgoai: boolean;
  gioBanTinSang: string;
  soViecToiDa: number;
  uuTien: string[];
  nguongDuBao: { treDoNgayLamViec: number; soNgayNangSuat: number; vuotDoPhanVan: number };
}

export const HIDDEN_TEXT = 'không được xem';

/** Nhà cung cấp theo mẫu câu chạy trong máy chủ, không gửi gì ra ngoài (docs/55 mục 4.3). */
export const TEMPLATE_PROVIDER = 'MAU_CAU';

/** Nhãn nhà cung cấp hiện dưới mỗi câu trả lời (docs/55 mục 6.2). */
export function providerLabel(turn: Pick<AssistantTurnView, 'nhaCungCap' | 'guiRaNgoai'>): string {
  const p = turn.nhaCungCap;
  const code = typeof p === 'string' ? p : p.ma;
  const name = typeof p === 'string' ? p : p.ten || p.ma;
  const external = typeof p === 'string' ? turn.guiRaNgoai === true : p.guiRaNgoai;
  if (code === TEMPLATE_PROVIDER) return 'Trả lời theo mẫu câu, không gửi ra ngoài';
  return external ? `Trả lời bởi ${name} — đã gửi câu hỏi và số liệu đã che ra nhà cung cấp ngoài` : `Trả lời bởi ${name} — chạy tại máy chủ của công ty`;
}

/** Hiển thị một ô của bảng số liệu theo kiểu cột. `null` = bị che theo quyền. */
export function cellText(value: ToolCell | undefined, kind: ToolColumnKind): string {
  if (value === null || value === undefined) return kind === 'CHU' ? '' : HIDDEN_TEXT;
  switch (kind) {
    case 'TIEN':
      return formatMoney(String(value));
    case 'PHAN_VAN': {
      const bp = typeof value === 'number' ? value : Number(value);
      return Number.isInteger(bp) ? formatRateBp(bp) : String(value);
    }
    case 'SO':
      return typeof value === 'number' ? value.toLocaleString('vi-VN') : String(value);
    case 'NGAY':
      return formatDate(String(value));
    default:
      return String(value);
  }
}

/** Bảng có ô bị che không — để ghi chú "có số không được xem theo quyền của bạn". */
export function hasHiddenCells(result: ToolResult): boolean {
  return result.dong.some((row) => result.cot.some((c) => c.kieu !== 'CHU' && row[c.khoa] === null));
}

/** Gom nguồn của mọi bảng (trùng loại + mã thì giữ một). */
export function allSources(turn: Pick<AssistantTurnView, 'nguon' | 'bang'>): ToolSource[] {
  const list = [...(turn.nguon ?? []), ...(turn.bang ?? []).flatMap((b) => b.nguon ?? [])];
  const seen = new Set<string>();
  return list.filter((s) => {
    const key = `${s.loai}:${s.ma}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Đường dẫn nguồn luôn ở dạng "#/…" của bộ định tuyến; đường dẫn lạ (http…, javascript:) bị bỏ để tránh mở trang ngoài. */
export function sourceHref(path: string): string | null {
  const p = path.trim();
  if (p.startsWith('#/')) return p;
  if (/^[a-z0-9-]+(\/[^\s]*)?$/i.test(p) && !p.includes(':')) return `#/${p}`;
  return null;
}

/** Lịch sử máy chủ trả mới nhất trước; màn hình hiện như cuộc trò chuyện (cũ trước, mới sau). */
export function chronological<T extends { luc?: string }>(turns: readonly T[]): T[] {
  return [...turns].sort((a, b) => (a.luc ?? '').localeCompare(b.luc ?? ''));
}

/** Đổi thứ tự một phần tử trong danh sách ưu tiên (lên = -1, xuống = +1); ra ngoài biên thì giữ nguyên. */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/** Ô từ khóa nhập dạng "a, b; c" → mảng đã cắt khoảng trắng, bỏ trùng, bỏ rỗng. */
export function parseKeywords(text: string): string[] {
  return [...new Set(text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean))];
}

/** Kiểm bộ câu hỏi mẫu trước khi gửi (máy chủ kiểm lại): câu ≥ 3 ký tự, có công cụ, có ít nhất một từ khóa. */
export function sampleErrors(list: readonly SampleQuestion[], knownTools: readonly string[]): string[] {
  const errors: string[] = [];
  const known = new Set(knownTools);
  list.forEach((s, i) => {
    const n = i + 1;
    if (s.cauHoi.trim().length < 3) errors.push(`Câu ${n}: câu hỏi quá ngắn.`);
    if (!s.congCu) errors.push(`Câu ${n}: chưa chọn công cụ.`);
    else if (known.size && !known.has(s.congCu)) errors.push(`Câu ${n}: công cụ ${s.congCu} không có trong danh mục.`);
    if (!(s.tuKhoa ?? []).length) errors.push(`Câu ${n}: cần ít nhất một từ khóa.`);
  });
  return errors;
}

/** Sự kiện mở ngăn trợ lý (thanh trên lắng nghe; nút "Hỏi trợ lý" ở Điều hành phát). */
export const OPEN_ASSISTANT_EVENT = 'xaylap368:mo-tro-ly';

/** Màn hình rộng (> 900px, cùng mốc với bố cục): mở ngăn bên; điện thoại: sang trang riêng #/tro-ly. */
export function wideScreen(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(min-width: 901px)').matches;
}
