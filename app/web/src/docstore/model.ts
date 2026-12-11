// M28-9 (docs/61 mục 6 số 1, 6): hàm thuần của màn hình Kho hồ sơ toàn công ty — phạm vi, đường dẫn, lọc, nhãn.
// Máy chủ quyết định quyền xem, tải, ban hành; ở đây chỉ xếp cây, nhãn và bộ lọc để giao diện không tự tính quyền.
// Độ mật là phân loại NỘI BỘ của công ty, không phải bí mật nhà nước (PL-74, CHUA-DOI-CHIEU).
import { formatDate } from '../format';

export type StorePham = 'cong-ty' | 'don-vi';

export interface StoreScopes {
  congTy: boolean;
  donVi: { id: string; ma: string; ten: string }[];
  duAn: { id: string; ma: string; ten: string }[];
}

export interface StoreFolder {
  id: string;
  phamVi: string;
  donViId: string | null;
  maMau: string | null;
  ten: string;
  chaId: string | null;
  thuTu: number;
  loai: string;
  tuGom: string | null;
  quyenXem: string | null;
  loaiMacDinh: string | null;
  doMatMacDinh: string | null;
  vaiTroTaiLen: string[];
  chiDoc: boolean;
}

export interface StoreFile {
  id: string;
  tenTep: string;
  sha256: string;
  kichThuoc: number;
  loaiTep?: string | null;
}

export interface StoreVersion {
  id: string;
  so: number;
  ghiChu: string | null;
  mucLucNen?: string | null;
  tep: StoreFile | null;
  nguoi: string | null;
  luc: string;
}

export interface StoreDocument {
  id: string;
  phamVi: string;
  /** Dự án của tài liệu (kho dự án); null ở kho công ty, đơn vị. */
  duAnId?: string | null;
  donViId?: string | null;
  thuMucId: string;
  ten: string;
  loai: string | null;
  doMat: string;
  moTa: string | null;
  trichYeu: string | null;
  nguoiKy: string | null;
  soVanBan: string | null;
  ngayVanBan: string | null;
  noiBanHanh: string | null;
  chieu: string | null;
  nhan: string[];
  trangThai: string;
  banHanhLuc: string | null;
  nhomThoiHan: string | null;
  hanLuu: string | null;
  giuHoSo: boolean;
  trangThaiHuy: string;
  trangThaiChu: string;
  coBanGiay: boolean;
  noiGiuBanGiay: string | null;
  thayTheBoi: string | null;
  phienBan: StoreVersion[];
  duocTai?: boolean;
  canhBao?: { trungThongTin: unknown[]; thongBao: string } | null;
  /** Người tạo tài liệu (máy chủ trả). VC-1f: người tạo hoặc người chia sẻ được tự rút tài liệu về Đang soạn. */
  nguoiTaoId?: string | null;
  /** VC-1d/VC-1f (docs/74; PL-85 CHUA-DOI-CHIEU): vòng đời thông tin, chỉ tài liệu loại hồ sơ thiết kế; loại khác hoặc máy chủ cũ là null/thiếu. */
  vongDoi?: StoreLifecycle | null;
}

/** VC-1f: phần vòng đời thông tin máy chủ trả cho tài liệu hồ sơ thiết kế. Giao diện không tự suy trạng thái. */
export interface StoreLifecycle {
  trangThai: 'DANG_SOAN' | 'CHIA_SE' | 'PHAT_HANH' | 'LUU_TRU';
  nhan: string;
  duocDungThiCong: boolean;
  chiaSeLuc: string | null;
  ghiChuChiaSe: string | null;
  nguoiChiaSeId?: string | null;
}

/** VC-1f: thao tác vòng đời được hiện cho người đang xem (chỉ để ẩn nút; máy chủ vẫn kiểm lại quyền). */
export function storeLifecycleActions(
  document: Pick<StoreDocument, 'trangThai' | 'banHanhLuc' | 'nguoiTaoId' | 'vongDoi' | 'phienBan'>,
  me: { id: string | null; canEdit: boolean; canIssue: boolean },
): { chiaSe: boolean; rutVe: boolean; traLai: boolean } {
  const life = document.vongDoi;
  const none = { chiaSe: false, rutVe: false, traLai: false };
  if (!life || document.trangThai !== 'HIEN_HANH' || document.banHanhLuc) return none;
  if (life.trangThai === 'DANG_SOAN') return { ...none, chiaSe: me.canEdit && document.phienBan.length > 0 };
  if (life.trangThai !== 'CHIA_SE') return none;
  const isAuthor = Boolean(me.id) && (me.id === life.nguoiChiaSeId || me.id === document.nguoiTaoId);
  // Máy chủ: người tạo/người chia sẻ phải có quyền sửa mới rút về; người khác cần quyền ban hành mới trả lại.
  return { chiaSe: false, rutVe: isAuthor && me.canEdit, traLai: !isAuthor && me.canIssue };
}

export interface StoreFolderContent {
  thuMuc: StoreFolder;
  taiLieu: StoreDocument[];
  tuGom: { nguon: string; ten: string; lienKet: string | null; tep: StoreFile[] }[];
}

export interface StoreDocType {
  ma: string;
  ten: string;
  doMatMacDinh: string;
  canOcr: boolean;
  truongBatBuoc: string[];
  khoaKhiBanHanh: boolean;
}

export interface StoreConfig {
  loaiHoSo: StoreDocType[];
  /** Cấu hình chung `khoHoSo` (M28-9b dùng `chiaSeToiDaNgay` cho gợi ý hạn chia sẻ). */
  chung?: { chiaSeToiDaNgay?: number };
  phapLy: { nhacBiMatNhaNuoc: string; nhacKySo: string };
}

export const CONFIDENTIALITY_LABELS: Record<string, string> = {
  BINH_THUONG: 'Bình thường',
  HAN_CHE: 'Hạn chế',
  MAT: 'Mật (nội bộ)',
};

export function confidentialityTone(code: string): 'dat' | 'cho' | 'loi' {
  if (code === 'MAT') return 'loi';
  if (code === 'HAN_CHE') return 'cho';
  return 'dat';
}

export const ISSUE_STATE_LABELS = { DA: 'Đã ban hành', CHUA: 'Chưa ban hành' } as const;

export function issueStateText(document: Pick<StoreDocument, 'banHanhLuc'>): string {
  return document.banHanhLuc ? ISSUE_STATE_LABELS.DA : ISSUE_STATE_LABELS.CHUA;
}

export const STATUS_LABELS: Record<string, string> = {
  HIEN_HANH: 'Hiện hành',
  THAY_THE: 'Đã thay thế',
  HUY: 'Đã hủy',
};

export const DISPOSAL_LABELS: Record<string, string> = {
  KHONG: '—',
  DEN_HAN: 'Đến hạn xem xét',
  DE_NGHI_HUY: 'Đã đề nghị hủy',
  DA_HUY_TEP: 'Đã hủy tệp',
};

/** Nhãn nhận dạng chữ (docs/61 mục 6 số 1). Loại hồ sơ không cần nhận dạng thì không hiện nhãn. */
export function textStatusLabel(code: string | null | undefined): string | null {
  switch (code) {
    case 'CHUA': return 'Chưa nhận dạng chữ';
    case 'DANG_XU_LY': return 'Đang nhận dạng';
    case 'XONG': return 'Đã nhận dạng';
    case 'LOI': return 'Nhận dạng chữ lỗi';
    default: return null;
  }
}

export const DRAFT_FIELD_LABELS: Record<string, string> = {
  soVanBan: 'Số',
  kyHieu: 'Ký hiệu',
  ngayVanBan: 'Ngày',
  noiBanHanh: 'Nơi ban hành',
  trichYeu: 'Trích yếu',
  nguoiKy: 'Người ký',
};

/** Đường dẫn trang kho: `kho-ho-so/cong-ty[/thu-muc/<thư mục>[/tai-lieu/<tài liệu>]]` hoặc `kho-ho-so/don-vi/<đơn vị>/…`. */
export function storePath(pham: StorePham, donViId: string | null, folderId?: string | null, documentId?: string | null): string {
  const base = pham === 'don-vi' && donViId ? `kho-ho-so/don-vi/${donViId}` : 'kho-ho-so/cong-ty';
  if (folderId && documentId) return `${base}/thu-muc/${folderId}/tai-lieu/${documentId}`;
  if (documentId) return `${base}/tai-lieu/${documentId}`;
  if (folderId) return `${base}/thu-muc/${folderId}`;
  return base;
}

export const DUE_PATH = 'kho-ho-so/den-han';

/** Giá trị ô chọn phạm vi: `cong-ty`, `don-vi:<mã>` hoặc `du-an:<mã>`. */
export function scopeValue(pham: StorePham, donViId: string | null): string {
  return pham === 'don-vi' && donViId ? `don-vi:${donViId}` : 'cong-ty';
}

/** Từ giá trị ô chọn phạm vi ra đường dẫn đích. Dự án đi thẳng sang nhánh dự án của kho (M27). */
export function scopeTarget(value: string): string {
  if (value.startsWith('du-an:')) return `du-an/${value.slice(6)}/kho-ho-so`;
  if (value.startsWith('don-vi:')) return storePath('don-vi', value.slice(7));
  return storePath('cong-ty', null);
}

/** Phạm vi mặc định khi mở `kho-ho-so` không kèm phạm vi: công ty nếu có, không thì đơn vị đầu tiên. */
export function defaultScope(scopes: StoreScopes): { pham: StorePham; donViId: string | null } | null {
  if (scopes.congTy) return { pham: 'cong-ty', donViId: null };
  const first = scopes.donVi[0];
  return first ? { pham: 'don-vi', donViId: first.id } : null;
}

function byOrder(a: StoreFolder, b: StoreFolder): number {
  return a.thuTu - b.thuTu || a.ten.localeCompare(b.ten, 'vi');
}

export function orderedStoreFolders(folders: readonly StoreFolder[]): (StoreFolder & { cap: number })[] {
  const ids = new Set(folders.map((folder) => folder.id));
  const byParent = new Map<string | null, StoreFolder[]>();
  for (const folder of folders) {
    const parent = folder.chaId && ids.has(folder.chaId) ? folder.chaId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), folder]);
  }
  for (const list of byParent.values()) list.sort(byOrder);
  const out: (StoreFolder & { cap: number })[] = [];
  const walk = (parent: string | null, cap: number) => {
    for (const folder of byParent.get(parent) ?? []) {
      out.push({ ...folder, cap });
      walk(folder.id, cap + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function storeChildren(folders: readonly StoreFolder[], parentId: string | null): StoreFolder[] {
  return folders.filter((folder) => folder.chaId === parentId).sort(byOrder);
}

export function storeAncestors(folders: readonly StoreFolder[], folderId: string | null): StoreFolder[] {
  if (!folderId) return [];
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const chain: StoreFolder[] = [];
  const seen = new Set<string>();
  let current = byId.get(folderId);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.chaId ? byId.get(current.chaId) : undefined;
  }
  return chain;
}

export function latestStoreVersion(document: Pick<StoreDocument, 'phienBan'>): StoreVersion | null {
  return document.phienBan.reduce<StoreVersion | null>((best, version) => (!best || version.so > best.so ? version : best), null);
}

export function previewKindOf(mime: string | null | undefined, fileName: string): 'anh' | 'pdf' | 'am-thanh' | 'video' | 'dxf' | null {
  const type = (mime ?? '').toLowerCase();
  const name = fileName.toLowerCase();
  // VC-6: bản vẽ DXF xem bằng bộ xem tải lười; DWG chỉ tải về.
  if (name.endsWith('.dxf') || type === 'image/vnd.dxf' || type === 'application/dxf') return 'dxf';
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/.test(name)) return 'anh';
  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  // M28-13b: ghi âm, video phát ngay trên trang (mở từ đúng giây khi tìm theo nghĩa).
  if (type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|opus)$/.test(name)) return 'am-thanh';
  if (type.startsWith('video/') || /\.(mp4|webm|mov)$/.test(name)) return 'video';
  return null;
}

/** Phiên bản mới nhất xem trực tuyến được (PDF, ảnh); không có thì phiên bản mới nhất có tệp. */
export function previewVersion(document: Pick<StoreDocument, 'phienBan'>): StoreVersion | null {
  const versions = [...document.phienBan].sort((a, b) => b.so - a.so);
  return versions.find((v) => v.tep && previewKindOf(v.tep.loaiTep, v.tep.tenTep)) ?? versions.find((v) => v.tep) ?? null;
}

export function storeDateText(document: StoreDocument): string {
  if (document.ngayVanBan) return formatDate(document.ngayVanBan);
  const latest = latestStoreVersion(document);
  if (!latest?.luc) return '—';
  const at = new Date(latest.luc);
  if (Number.isNaN(at.getTime())) return '—';
  return formatDate(new Date(at.getTime() + 7 * 60 * 60 * 1000).toISOString());
}

export function fileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export interface StoreFilter {
  loai: string;
  doMat: string;
  trangThai: string;
  nhan: string;
}

export const EMPTY_FILTER: StoreFilter = { loai: '', doMat: '', trangThai: '', nhan: '' };

/** Lọc tại chỗ danh sách một thư mục (máy chủ đã lọc quyền xem trước, ở đây chỉ thu hẹp). */
export function filterDocuments(rows: readonly StoreDocument[], filter: StoreFilter): StoreDocument[] {
  const label = filter.nhan.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter.loai && row.loai !== filter.loai) return false;
    if (filter.doMat && row.doMat !== filter.doMat) return false;
    if (filter.trangThai === 'CHUA_BAN_HANH' && row.banHanhLuc) return false;
    if (filter.trangThai === 'DA_BAN_HANH' && !row.banHanhLuc) return false;
    if (filter.trangThai && !['CHUA_BAN_HANH', 'DA_BAN_HANH'].includes(filter.trangThai) && row.trangThai !== filter.trangThai) return false;
    if (label && !row.nhan.some((item) => item.toLowerCase().includes(label))) return false;
    return true;
  });
}

export interface DraftField {
  giaTri: string;
  doTinCay: number;
  cauGoc: string;
}

export interface DraftOutput {
  truong?: Record<string, DraftField>;
  loaiDoan?: DraftField | null;
}

/** Ô tô màu theo độ tin cậy 0–10000 (cùng ngưỡng với màn hình Đọc phiếu: dưới 60% đỏ, dưới 85% vàng). */
export function confidenceTone(value: number): 'dat' | 'cho' | 'loi' {
  if (value < 6000) return 'loi';
  if (value < 8500) return 'cho';
  return 'dat';
}

export function confidencePercent(value: number): string {
  return `${Math.round(value / 100)}%`;
}

/** Trường của bản nháp có thể áp vào mô tả tài liệu bằng API sửa (số và ký hiệu gộp làm một giá trị cho "Số văn bản"). */
export const DRAFT_TO_DOCUMENT_FIELD: Record<string, 'soVanBan' | 'ngayVanBan' | 'noiBanHanh' | 'trichYeu' | 'nguoiKy'> = {
  soVanBan: 'soVanBan',
  ngayVanBan: 'ngayVanBan',
  noiBanHanh: 'noiBanHanh',
  trichYeu: 'trichYeu',
  nguoiKy: 'nguoiKy',
};

// ---------------------------------------------------------------- M28-9b: chỉ định, chia sẻ, quyền thư mục (docs/61 mục 3.1, 3.3, 3.9, 5)

/** Người trong ô chọn (máy chủ chỉ trả mã, họ tên, mã vai trò của người trong phạm vi). */
export interface PickablePerson {
  id: string;
  hoTen: string;
  vaiTro: string[];
}

/** Quyền thư mục và các lựa chọn, từ `GET /kho-ho-so/thu-muc/:id/quyen`. */
export interface FolderRights {
  thuMucId: string;
  quyenXem: string | null;
  vaiTroTaiLen: string[];
  luaChonQuyen: string[];
  luaChonVaiTro: string[];
}

/** Ngày (YYYY-MM-DD) → cuối ngày giờ Việt Nam, để hạn chỉ định, hạn chia sẻ tính trọn ngày đã chọn. */
export function endOfDayVn(date: string): string {
  return `${date}T23:59:59+07:00`;
}

/** Ngày hôm nay cộng `days` ngày, theo giờ Việt Nam, dạng YYYY-MM-DD cho ô ngày. */
export function vnDatePlus(days: number, now = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000 + days * 24 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

/** Thư mục chuyển vào được: bỏ chính nó, thư mục con cháu của nó và thư mục tự gom (máy chủ cũng chặn). */
export function moveTargets(folders: readonly StoreFolder[], folderId: string): (StoreFolder & { cap: number })[] {
  const blocked = new Set([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.chaId && blocked.has(folder.chaId) && !blocked.has(folder.id)) {
        blocked.add(folder.id);
        grew = true;
      }
    }
  }
  return orderedStoreFolders(folders).filter((folder) => !blocked.has(folder.id) && folder.loai !== 'TU_GOM');
}

/** Có hiện nút chia sẻ ra ngoài không (máy chủ vẫn kiểm): MAT không bao giờ; HAN_CHE cần quản lý kho; còn lại quyền chia sẻ hoặc quản lý. */
export function canShareOut(doMat: string, canShare: boolean, canManage: boolean): boolean {
  if (doMat === 'MAT') return false;
  if (doMat === 'HAN_CHE') return canManage;
  return canShare || canManage;
}
