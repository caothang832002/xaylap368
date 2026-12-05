// M30-7 (docs/63 mục 4.4, 4.5, 6.3, 6.4): mô hình màn hình Khối lượng việc và Chuyển giao việc.
// Mọi số tải, mức tải, quyền xem, việc riêng tư đều do máy chủ quyết định (M30-5, M30-6); ở đây chỉ đổi sang chữ, màu, kích thước.
// "Chỉ để điều phối việc, không dùng đánh giá nhân sự" (docs/63 mục 4.10).
import { ApiError } from '../api';

export type LoadLevel = 'BINH_THUONG' | 'GAN_NGUONG' | 'QUA_TAI';

export interface DayLoad {
  ngay: string;
  phut: number;
  sucChua: number;
  taiPhanVan: number | null;
  nghiCoViec: boolean;
  muc: LoadLevel;
}

export interface LoadNotes {
  coNguong: boolean;
  nguongTaiPhanVan: number | null;
  nguongSoViecMo: number | null;
  phutLamMoiNgay: number;
  ghiChu: string[];
}

export interface PersonLoad {
  ngay: DayLoad[];
  soViecMo: number;
  soViecTamDung: number;
  soViecChoDuyet: number;
  soViecChuaCoGio: number;
  mucTai: LoadLevel;
}

export interface WorkloadList extends LoadNotes {
  tuNgay: string;
  denNgay: string;
  nguoi: (PersonLoad & { nguoiId: string; hoTen: string })[];
}

export interface WorkloadTaskRow {
  id: string | null;
  so: string | null;
  tieuDe: string;
  duAnId: string | null;
  riengTu: boolean;
  trangThai: string;
  han: string;
  gioUocTinhPhut: number | null;
  phanTramHieuLucPhanVan: number | null;
  phutConLai: number | null;
  phutTrongKhoang: number;
  chuaCoGio: boolean;
}

export interface WorkloadPerson extends LoadNotes, PersonLoad {
  nguoiId: string;
  hoTen: string;
  tuNgay: string;
  denNgay: string;
  viec: WorkloadTaskRow[];
}

export const LOAD_LEVEL_LABELS: Record<LoadLevel, string> = {
  BINH_THUONG: 'Bình thường',
  GAN_NGUONG: 'Gần ngưỡng',
  QUA_TAI: 'Quá tải',
};

/** Ô của lưới: nghỉ (sức chứa 0) tách riêng khỏi mức tải; "nghỉ nhưng có việc" hiện riêng. */
export type DayTone = 'trong' | 'binh-thuong' | 'gan-nguong' | 'qua-tai' | 'nghi' | 'nghi-co-viec';

export function dayTone(day: DayLoad): DayTone {
  if (day.sucChua === 0) return day.nghiCoViec ? 'nghi-co-viec' : 'nghi';
  if (day.phut === 0) return 'trong';
  if (day.muc === 'QUA_TAI') return 'qua-tai';
  if (day.muc === 'GAN_NGUONG') return 'gan-nguong';
  return 'binh-thuong';
}

/** Chiều cao cột của ô (phần trăm khung, 0–100): theo tải so với sức chứa, tối đa 100 (tải trên 100% vẫn đầy cột, màu quá tải báo). */
export function barPercent(day: DayLoad): number {
  if (day.phut <= 0) return 0;
  if (day.sucChua === 0 || day.taiPhanVan === null) return 100;
  return Math.max(4, Math.min(100, Math.round(day.taiPhanVan / 100)));
}

/** Phút → "3 giờ 20 phút", "45 phút", "0". */
export function minutesText(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes <= 0) return '0';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} phút`;
  return m === 0 ? `${h} giờ` : `${h} giờ ${m} phút`;
}

/** Phần vạn → "85%" (làm tròn đến phần trăm nguyên, nửa lên). */
export function loadPercentText(bp: number | null): string {
  return bp === null ? '—' : `${Math.round(bp / 100)}%`;
}

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** "2026-12-07" → { thu: "T2", ngay: "07/12" }. */
export function dayLabel(day: string): { thu: string; ngay: string } {
  const d = new Date(`${day}T00:00:00.000Z`);
  return { thu: WEEKDAYS[d.getUTCDay()] ?? '', ngay: `${day.slice(8, 10)}/${day.slice(5, 7)}` };
}

export function dayTitle(day: DayLoad, name?: string): string {
  const { thu, ngay } = dayLabel(day.ngay);
  const who = name ? `${name}, ` : '';
  if (day.sucChua === 0) return `${who}${thu} ${ngay}: nghỉ${day.nghiCoViec ? `, vẫn có ${minutesText(day.phut)} việc` : ''}`;
  return `${who}${thu} ${ngay}: ${minutesText(day.phut)} / ${minutesText(day.sucChua)} (${loadPercentText(day.taiPhanVan)}) — ${LOAD_LEVEL_LABELS[day.muc]}`;
}

export interface WorkloadFilter {
  cheDo: 'CUA_TOI' | 'DON_VI' | 'DU_AN';
  donViId: string;
  duAnId: string;
  soTuan: 2 | 4;
  tuNgay: string;
}

/** Truy vấn lưới người × ngày. Chế độ mặc định (chính mình và cấp dưới) không gửi tham số chọn người. */
export function workloadQuery(filter: WorkloadFilter): string {
  const params = new URLSearchParams();
  if (filter.cheDo === 'DON_VI' && filter.donViId) params.set('donViId', filter.donViId);
  if (filter.cheDo === 'DU_AN' && filter.duAnId) params.set('duAnId', filter.duAnId);
  params.set('soTuan', String(filter.soTuan));
  if (filter.tuNgay) params.set('tuNgay', filter.tuNgay);
  return `/cong-viec/khoi-luong?${params.toString()}`;
}

// ---------------------------------------------------------------- Cảnh báo quá tải khi giao (M30-5, M30-6)

export interface OverloadDay {
  ngay: string;
  taiPhanVan: number;
}

export interface OverloadWarning {
  nguoiId?: string;
  hoTen?: string | null;
  mucTai: 'QUA_TAI';
  ngayQuaTai: OverloadDay[];
  soViecMo: number;
  nguongTaiPhanVan: number | null;
  nguongSoViecMo: number | null;
}

/**
 * Lỗi 409 "quá tải" của máy chủ (tạo việc, chuyển người, chuyển giao hàng loạt): trả danh sách cảnh báo để mở hộp thoại xác nhận.
 * Lỗi khác trả null (hiện như lỗi thường).
 */
export function overloadFromError(e: unknown): OverloadWarning[] | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null;
  const body = e.body as { canXacNhanQuaTai?: unknown; canhBao?: unknown } | null;
  if (!body || body.canXacNhanQuaTai !== true || !body.canhBao) return null;
  const list = Array.isArray(body.canhBao) ? body.canhBao : [body.canhBao];
  return list.filter((w): w is OverloadWarning => Boolean(w) && typeof w === 'object' && Array.isArray((w as OverloadWarning).ngayQuaTai));
}

/** Dòng mô tả một cảnh báo (không có danh sách việc của người nhận — người giao chỉ thấy mức tải). */
export function overloadLines(w: OverloadWarning): string[] {
  const out: string[] = [];
  if (w.ngayQuaTai.length > 0) {
    const days = w.ngayQuaTai.slice(0, 7).map((d) => `${dayLabel(d.ngay).ngay} (${loadPercentText(d.taiPhanVan)})`).join(', ');
    const more = w.ngayQuaTai.length > 7 ? ` và ${w.ngayQuaTai.length - 7} ngày khác` : '';
    out.push(`Ngày vượt ngưỡng ${loadPercentText(w.nguongTaiPhanVan)}: ${days}${more}.`);
  }
  if (w.nguongSoViecMo !== null && w.soViecMo > w.nguongSoViecMo) out.push(`Số việc mở sau khi giao: ${w.soViecMo} (ngưỡng ${w.nguongSoViecMo}).`);
  return out;
}

export interface LevelHint {
  coNguong: boolean;
  mucTai: LoadLevel;
  ngayQuaTai: OverloadDay[];
}

/** Câu ngắn dưới ô người thực hiện. Ngưỡng trống thì không nói gì (mặc định không cảnh báo). */
export function levelHintText(hint: LevelHint | null): { tone: 'tin' | 'cho' | 'loi'; text: string } | null {
  if (!hint || !hint.coNguong) return null;
  if (hint.mucTai === 'QUA_TAI') return { tone: 'loi', text: 'Mức tải của người nhận: quá tải nếu giao thêm việc này.' };
  if (hint.mucTai === 'GAN_NGUONG') return { tone: 'cho', text: 'Mức tải của người nhận: gần ngưỡng.' };
  return { tone: 'tin', text: 'Mức tải của người nhận: bình thường.' };
}

/** "2,5" → 150 phút; trống → null; sai → undefined. */
export function minutesFromHours(text: string): number | null | undefined {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const [whole, frac = ''] = t.split('.');
  const minutes = Number(whole) * 60 + Math.round((Number(frac.padEnd(2, '0')) * 60) / 100);
  return minutes > 0 ? minutes : undefined;
}

// ---------------------------------------------------------------- Chuyển giao hàng loạt (M30-6)

export type TransferReason = 'NGHI_PHEP' | 'NGHI_VIEC' | 'DIEU_DONG' | 'KHAC';
export const TRANSFER_REASON_LABELS: Record<TransferReason, string> = {
  NGHI_PHEP: 'Nghỉ phép',
  NGHI_VIEC: 'Nghỉ việc',
  DIEU_DONG: 'Điều động',
  KHAC: 'Khác',
};

export type TransferKind = 'THUC_HIEN' | 'PHOI_HOP' | 'THEO_DOI' | 'MAU_DINH_KY';
export const TRANSFER_KIND_LABELS: Record<TransferKind, string> = {
  THUC_HIEN: 'Thực hiện',
  PHOI_HOP: 'Phối hợp',
  THEO_DOI: 'Theo dõi',
  MAU_DINH_KY: 'Mẫu việc định kỳ',
};

export interface TransferSource {
  nguoi: { id: string; hoTen: string; dangDung: boolean; daNghiViec: boolean };
  viec: { id: string; so: string | null; tieuDe: string; duAnId: string | null; riengTu: boolean; trangThai: string; han: string; chuyenDuoc: boolean; lyDoKhongChuyen: string | null }[];
  thanhVien: { id: string; vaiTro: 'PHOI_HOP' | 'THEO_DOI'; so: string | null; tieuDe: string; riengTu: boolean; trangThai: string; chuyenDuoc: boolean; lyDoKhongChuyen: string | null }[];
  mauDinhKy: { id: string; tieuDe: string; batDung: boolean; duAnId: string | null }[];
  donNghi: { id: string; tuNgay: string; denNgay: string }[];
  ghiChu: string[];
}

export interface TransferPreviewLine {
  loai: TransferKind;
  id: string | null;
  so: string | null;
  tieuDe: string;
  duAnId: string | null;
  nguoiCuId: string;
  nguoiCu: string | null;
  nguoiMoiId: string;
  nguoiMoi: string | null;
  ketQua: 'DA_CHUYEN' | 'BO_QUA';
  lyDoBoQua: string | null;
}

export interface TransferPreview {
  nguonId: string;
  nguon: string | null;
  lyDo: TransferReason;
  tamThoi: boolean;
  ngayTraLai: string | null;
  traLaiLoId: string | null;
  dong: TransferPreviewLine[];
  canhBao: OverloadWarning[];
  canXacNhanQuaTai: boolean;
}

export interface TransferBatchHeader {
  id: string;
  so: string;
  nguonId: string;
  nguon: string | null;
  lyDo: TransferReason;
  lyDoTen: string;
  ghiChu: string | null;
  tamThoi: boolean;
  ngayTraLai: string | null;
  nguoiLamId: string;
  nguoiLam: string | null;
  luc: string;
  traLaiLoId: string | null;
  daTraLaiBoiLo: { id: string; number: string } | null;
}

export interface TransferBatchRow extends TransferBatchHeader {
  soDaChuyen: number;
  soBoQua: number;
}

export interface TransferBatchDetail extends TransferBatchHeader {
  dong: {
    id: string;
    loai: TransferKind;
    viecId: string | null;
    mauDinhKyId: string | null;
    so: string | null;
    tieuDe: string;
    nguoiCu: string | null;
    nguoiMoi: string | null;
    ketQua: 'DA_CHUYEN' | 'BO_QUA';
    lyDoBoQua: string | null;
    trangThaiSau: string | null;
  }[];
}

/** Khóa chọn một dòng ở bước 2: loại + mã (một việc có thể vừa ở vai trò thực hiện của người khác vừa phối hợp). */
export const pickKey = (kind: TransferKind, id: string) => `${kind}:${id}`;

export interface TransferDraft {
  nguonId: string;
  lyDo: TransferReason;
  ghiChu: string;
  tamThoi: boolean;
  ngayTraLai: string;
  donNghiId: string;
  /** Khóa pickKey → người mới riêng ('' = dùng "một người cho tất cả"). */
  chon: Record<string, string>;
  nguoiMoiChoTatCa: string;
}

/** Thân yêu cầu xem trước / xác nhận lô. Trả chuỗi lỗi khi thiếu (kiểm sơ bộ; máy chủ kiểm lại). */
export function transferBody(draft: TransferDraft, xacNhanQuaTai = false): { body: Record<string, unknown> } | { error: string } {
  if (!draft.nguonId) return { error: 'Chưa chọn người nguồn.' };
  if (draft.tamThoi && !draft.ngayTraLai) return { error: 'Lô tạm thời phải có ngày dự kiến trả lại.' };
  const keys = Object.keys(draft.chon);
  if (keys.length === 0) return { error: 'Chưa chọn việc nào để chuyển.' };
  const viec: { id: string; nguoiMoiId?: string }[] = [];
  const thanhVien: { id: string; vaiTro: 'PHOI_HOP' | 'THEO_DOI'; nguoiMoiId?: string }[] = [];
  const mauDinhKy: { id: string; nguoiMoiId?: string }[] = [];
  for (const key of keys) {
    const [kind, id] = key.split(':') as [TransferKind, string];
    const own = draft.chon[key] || undefined;
    if (!own && !draft.nguoiMoiChoTatCa) return { error: 'Chưa chọn người mới cho mọi việc (chọn từng việc hoặc một người cho tất cả).' };
    if ((own ?? draft.nguoiMoiChoTatCa) === draft.nguonId) return { error: 'Người mới phải khác người nguồn.' };
    const item = own ? { id, nguoiMoiId: own } : { id };
    if (kind === 'THUC_HIEN') viec.push(item);
    else if (kind === 'MAU_DINH_KY') mauDinhKy.push(item);
    else thanhVien.push({ ...item, vaiTro: kind });
  }
  return {
    body: {
      nguonId: draft.nguonId,
      lyDo: draft.lyDo,
      ...(draft.ghiChu.trim() ? { ghiChu: draft.ghiChu.trim() } : {}),
      ...(draft.tamThoi ? { tamThoi: true, ngayTraLai: draft.ngayTraLai } : {}),
      ...(draft.donNghiId ? { donNghiId: draft.donNghiId } : {}),
      ...(draft.nguoiMoiChoTatCa ? { nguoiMoiChoTatCa: draft.nguoiMoiChoTatCa } : {}),
      ...(viec.length ? { viec } : {}),
      ...(thanhVien.length ? { thanhVien } : {}),
      ...(mauDinhKy.length ? { mauDinhKy } : {}),
      ...(xacNhanQuaTai ? { xacNhanQuaTai: true } : {}),
    },
  };
}

/** "cong-viec/chuyen-giao/lap?nguon=<id>" (mở từ lời nhắc) → người nguồn điền sẵn. */
export function transferPreset(hash: string): { nguonId: string | null; donNghiId: string | null } {
  const params = new URLSearchParams(hash.split('?')[1] ?? '');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const nguon = params.get('nguon') ?? '';
  const don = params.get('donNghi') ?? '';
  return { nguonId: uuid.test(nguon) ? nguon : null, donNghiId: uuid.test(don) ? don : null };
}
