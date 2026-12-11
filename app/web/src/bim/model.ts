// VC-1e (docs/74; PL-85 CHUA-DOI-CHIEU; PL-07 áp như bản vẽ): kiểu dữ liệu và hàm thuần của màn hình mô hình IFC — vòng đời thông tin
// bốn trạng thái theo API VC-1c. Giao diện không tự suy trạng thái vòng đời: chỉ hiện nhãn, cờ máy chủ trả; quyền chỉ để ẩn nút, máy chủ kiểm lại.
import type { CdeState } from '../dossier/model';

export interface ModelLifecycleFields {
  trangThaiVongDoi: CdeState;
  nhanTrangThaiVongDoi: string;
  duocDungThiCong: boolean;
  laBanHienHanh: boolean;
}

/** Một dòng danh sách mô hình (một phiên bản trong chuỗi). */
export interface ModelRow extends Partial<ModelLifecycleFields> {
  id: string;
  ten: string;
  tep: string;
  kichThuoc: number;
  soPhanTu: number;
  luc?: string;
  chuoiId?: string;
  thuTu?: number;
  kyHieu?: string | null;
  trangThai?: string;
  soPhienBanTrongChuoi?: number;
}

export interface ModelVersionBrief extends ModelLifecycleFields {
  id: string;
  thuTu: number;
  kyHieu: string | null;
  ten: string;
  trangThai: string;
  luc: string;
  ngayDuyet: string | null;
}

export interface ElementRow {
  expressId: number;
  type: string;
  globalId: string | null;
  name: string | null;
}

export interface ModelDetail extends Partial<ModelLifecycleFields> {
  id: string;
  duAnId: string;
  ten: string;
  soPhanTu: number;
  cat: boolean;
  phanTu: ElementRow[];
  ghim: { id: string; expressId: number; loai: string; tieuDe: string; trangThai: string; tonTaiId?: string | null; hoiDapId?: string | null; ghiChu?: string | null }[];
  ganTienDo: { id: string; expressId: number; congViecId: string; tenCongViec: string }[];
  chuoiId?: string;
  thuTu?: number;
  kyHieu?: string | null;
  noiDungThayDoi?: string | null;
  trangThai?: string;
  chiaSeLuc?: string | null;
  nguoiChiaSe?: string | null;
  ghiChuChiaSe?: string | null;
  nguoiDuyet?: string | null;
  vanBanDuyet?: string | null;
  ngayDuyet?: string | null;
  nguoiGhiNhanDuyet?: string | null;
  ghiNhanLuc?: string | null;
  lyDoHuy?: string | null;
  nguoiLap?: string | null;
  nguoiLapId?: string | null;
  nguoiLapKhongTuDuyet?: boolean;
  cacPhienBan?: ModelVersionBrief[];
}

export const MODEL_STATUS_LABELS: Record<string, string> = { NHAP: 'Chờ ghi nhận duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };

/** Tên phiên bản để hiện: "Bản 2 (B)"; máy chủ cũ không có số thứ tự thì để trống. */
export const versionText = (row: { thuTu?: number; kyHieu?: string | null }) => (row.thuTu ? `Bản ${row.thuTu}${row.kyHieu ? ` (${row.kyHieu})` : ''}` : '—');

export interface ModelSeries {
  chuoiId: string;
  ten: string;
  /** Phiên bản mới nhất trước. */
  phienBan: ModelRow[];
}

/** Nhóm danh sách theo chuỗi phiên bản (máy chủ trả `chuoiId`); dòng thiếu `chuoiId` (máy chủ cũ) thành một chuỗi riêng. Chuỗi có bản tải gần nhất lên trước. */
export function groupModelSeries(rows: readonly ModelRow[]): ModelSeries[] {
  const map = new Map<string, ModelRow[]>();
  for (const row of rows) {
    const key = row.chuoiId ?? row.id;
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  const latest = (list: ModelRow[]) => list.reduce((max, r) => (r.luc && r.luc > max ? r.luc : max), '');
  return [...map.entries()]
    .map(([chuoiId, list]) => {
      const phienBan = [...list].sort((a, b) => (b.thuTu ?? 0) - (a.thuTu ?? 0));
      return { chuoiId, ten: phienBan[0]!.ten, phienBan };
    })
    .sort((a, b) => latest(b.phienBan).localeCompare(latest(a.phienBan)));
}

/** Thao tác vòng đời được hiện cho người đang xem — theo đúng điều kiện máy chủ VC-1c (chỉ để ẩn nút). */
export function modelActions(
  model: Pick<ModelDetail, 'trangThai' | 'trangThaiVongDoi' | 'nguoiLapId' | 'nguoiLapKhongTuDuyet'>,
  me: { id: string | null; canEdit: boolean; canApprove: boolean },
): { chiaSe: boolean; rutVe: boolean; traLai: boolean; ghiNhanDuyet: boolean; baoKhongTuDuyet: boolean; huy: boolean } {
  const draft = model.trangThai === 'NHAP';
  const shared = draft && model.trangThaiVongDoi === 'CHIA_SE';
  const isAuthor = Boolean(me.id) && me.id === model.nguoiLapId && me.canEdit;
  return {
    chiaSe: draft && !shared && isAuthor,
    rutVe: shared && isAuthor,
    traLai: shared && !isAuthor && me.canApprove,
    ghiNhanDuyet: draft && me.canApprove && !model.nguoiLapKhongTuDuyet,
    baoKhongTuDuyet: draft && me.canApprove && Boolean(model.nguoiLapKhongTuDuyet),
    huy: (draft && isAuthor) || (model.trangThai === 'DA_DUYET' && me.canApprove),
  };
}

export interface UploadForm {
  ten: string;
  thayChoId: string;
  kyHieu: string;
  noiDungThayDoi: string;
}
export const EMPTY_UPLOAD_FORM: UploadForm = { ten: '', thayChoId: '', kyHieu: '', noiDungThayDoi: '' };

/** Gói gửi tải mô hình (multipart): phải có tệp; trường trống không gửi. Bản mới của chuỗi gửi `thayChoId`. */
export function toUploadForm(file: File | null, form: UploadForm): FormData {
  if (!file) throw new Error('Hãy chọn tệp IFC.');
  const data = new FormData();
  data.append('tep', file);
  if (form.ten.trim()) data.append('ten', form.ten.trim());
  if (form.thayChoId) data.append('thayChoId', form.thayChoId);
  if (form.kyHieu.trim()) data.append('kyHieu', form.kyHieu.trim());
  if (form.noiDungThayDoi.trim()) data.append('noiDungThayDoi', form.noiDungThayDoi.trim());
  return data;
}

// ---------------------------------------------------------------- VC-7 (docs/74): kiểm xung đột hai mô hình IFC theo hộp bao

export type ClashItemStatus = 'CHO_XEM' | 'DA_TAO_TON_TAI' | 'BO_QUA';

export interface ClashStatusCounts {
  choXem: number;
  daTaoTonTai: number;
  boQua: number;
}

export interface ClashRunSummary {
  id: string;
  duAnId: string;
  moHinhAId: string;
  moHinhBId: string;
  tenMoHinhA: string;
  tenMoHinhB: string;
  dungSaiMm: number;
  soHopBaoA: number;
  soHopBaoB: number;
  soXungDot: number;
  cat: boolean;
  ghiChu: string | null;
  nguoiKiem: string | null;
  luc: string;
  demTrangThai: ClashStatusCounts;
}

export interface ClashElementInfo {
  expressId: number;
  globalId: string | null;
  loai: string;
  ten: string | null;
}

export interface ClashItem {
  id: string;
  thuTu: number;
  trangThai: ClashItemStatus;
  cauKienA: ClashElementInfo;
  cauKienB: ClashElementInfo;
  doXamNhapMm: number;
  vungGiaoMm: { x: number; y: number; z: number };
  tamM: { x: number; y: number; z: number };
  tonTai: { id: string; so: string; tieuDe: string; trangThai: string } | null;
  ghimAId: string | null;
  ghimBId: string | null;
  lyDoBoQua: string | null;
  nguoiBoQua: string | null;
  boQuaLuc: string | null;
}

export interface ClashRunDetail extends ClashRunSummary {
  luuY: string;
  xungDot: ClashItem[];
}

export const CLASH_STATUS_LABELS: Record<ClashItemStatus, string> = {
  CHO_XEM: 'Chờ xem',
  DA_TAO_TON_TAI: 'Đã tạo tồn tại',
  BO_QUA: 'Đã bỏ qua',
};

export const CLASH_STATUS_TONE: Record<ClashItemStatus, 'cho' | 'dat' | 'nhap'> = {
  CHO_XEM: 'cho',
  DA_TAO_TON_TAI: 'dat',
  BO_QUA: 'nhap',
};

export const CLASH_ISSUE_KINDS = [
  { value: 'CHAT_LUONG', label: 'Chất lượng' },
  { value: 'AN_TOAN', label: 'An toàn' },
  { value: 'MOI_TRUONG', label: 'Môi trường' },
  { value: 'KHAC', label: 'Khác' },
] as const;

export const CLASH_ISSUE_SEVERITIES = [
  { value: 'NHE', label: 'Nhẹ' },
  { value: 'TRUNG_BINH', label: 'Trung bình' },
  { value: 'NGHIEM_TRONG', label: 'Nghiêm trọng' },
] as const;

export function clashElementText(el: ClashElementInfo): string {
  return el.ten ? `${el.ten} (#${el.expressId}, ${el.loai})` : `${el.loai} #${el.expressId}`;
}

export interface RunClashForm {
  moHinhAId: string;
  moHinhBId: string;
  dungSaiMm: string;
  ghiChu: string;
}

export const EMPTY_RUN_CLASH_FORM: RunClashForm = { moHinhAId: '', moHinhBId: '', dungSaiMm: '0', ghiChu: '' };

export function toRunClashPayload(form: RunClashForm): { moHinhAId: string; moHinhBId: string; dungSaiMm: number; ghiChu?: string } {
  if (!form.moHinhAId || !form.moHinhBId) throw new Error('Hãy chọn đủ hai mô hình để kiểm xung đột.');
  if (form.moHinhAId === form.moHinhBId) throw new Error('Hãy chọn hai mô hình khác nhau.');
  const raw = form.dungSaiMm.trim();
  const tol = raw === '' ? 0 : Number(raw);
  if (!Number.isInteger(tol) || tol < 0 || tol > 5000) throw new Error('Dung sai phải là số nguyên từ 0 đến 5000 mm.');
  return {
    moHinhAId: form.moHinhAId,
    moHinhBId: form.moHinhBId,
    dungSaiMm: tol,
    ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
  };
}

export interface ClashIssueForm {
  loai: string;
  mucDo: string;
  tieuDe: string;
  viTri: string;
  moTa: string;
  nguoiChiuTrachNhiem: string;
  hanSua: string;
}

export const EMPTY_CLASH_ISSUE_FORM: ClashIssueForm = {
  loai: 'CHAT_LUONG',
  mucDo: 'TRUNG_BINH',
  tieuDe: '',
  viTri: '',
  moTa: '',
  nguoiChiuTrachNhiem: '',
  hanSua: '',
};

export function toClashIssuePayload(form: ClashIssueForm) {
  if (!form.nguoiChiuTrachNhiem.trim()) throw new Error('Phải ghi người hoặc đơn vị chịu trách nhiệm sửa.');
  if (!form.hanSua) throw new Error('Phải chọn hạn sửa.');
  return {
    loai: form.loai,
    mucDo: form.mucDo,
    ...(form.tieuDe.trim() ? { tieuDe: form.tieuDe.trim() } : {}),
    ...(form.viTri.trim() ? { viTri: form.viTri.trim() } : {}),
    ...(form.moTa.trim() ? { moTa: form.moTa.trim() } : {}),
    nguoiChiuTrachNhiem: form.nguoiChiuTrachNhiem.trim(),
    hanSua: form.hanSua,
  };
}

export function toBatchClashIssuePayload(ids: string[], form: Pick<ClashIssueForm, 'loai' | 'mucDo' | 'nguoiChiuTrachNhiem' | 'hanSua'>) {
  if (!form.nguoiChiuTrachNhiem.trim()) throw new Error('Phải ghi người hoặc đơn vị chịu trách nhiệm sửa.');
  if (!form.hanSua) throw new Error('Phải chọn hạn sửa.');
  return {
    ...(ids.length ? { xungDotIds: ids } : {}),
    loai: form.loai,
    mucDo: form.mucDo,
    nguoiChiuTrachNhiem: form.nguoiChiuTrachNhiem.trim(),
    hanSua: form.hanSua,
  };
}
