// M21-10b (docs/54 mục 3.1, 3.5, 4.5, 4.7, 6.3): kiểu dữ liệu và hàm thuần của màn hình "Năng suất – danh mục" (toàn công ty):
// loại công việc dạng cây, gắn dòng BOQ của hợp đồng với loại công việc (có gợi ý), định mức hao phí nội bộ có phiên bản – trình – duyệt,
// nhập Excel, thư viện bộ số liệu tham khảo. Giao diện không tự quyết quyền hay số liệu: máy chủ kiểm và trả số; ở đây chỉ hiển thị,
// dựng tham số và chặn sớm ô nhập sai dạng.
import type { Tone } from '../components/ui';

export const CATALOG_TABS = [
  ['loai-cong-viec', 'Loại công việc'],
  ['gan-boq', 'Gắn dòng BOQ'],
  ['dinh-muc', 'Định mức hao phí'],
  ['bo-tham-khao', 'Bộ số liệu tham khảo'],
] as const;
export type CatalogTab = (typeof CATALOG_TABS)[number][0];
export function isCatalogTab(value: string | undefined): value is CatalogTab {
  return CATALOG_TABS.some(([id]) => id === value);
}
/** Quyền mở mục menu: có NANG_SUAT_SUA hoặc NANG_SUAT_DUYET ở ít nhất một dự án hoặc toàn công ty (docs/54 mục 5). */
export const CATALOG_MENU_PERMISSIONS = ['NANG_SUAT_SUA', 'NANG_SUAT_DUYET'];

// ---------------------------------------------------------------- Loại công việc (GET loai-cong-viec)

export interface WorkTypeRow {
  id: string;
  ma: string;
  ten: string;
  chaId: string | null;
  cap: number;
  laNhom: boolean;
  nhomId: string | null;
  nhomMa: string | null;
  nhomTen: string | null;
  donViChuan: string | null;
  thuTu: number;
  trangThai: 'DANG_DUNG' | 'NGUNG_DUNG';
  ghiChu: string | null;
}
export const WORK_TYPE_STATUS_LABELS: Record<WorkTypeRow['trangThai'], string> = { DANG_DUNG: 'Đang dùng', NGUNG_DUNG: 'Ngừng dùng' };

/** Nhãn thụt lề theo cấp của cây (máy chủ đã trả đúng thứ tự cây và `cap` bắt đầu từ 0 hoặc 1). */
export function workTypeIndentLabel(row: Pick<WorkTypeRow, 'ma' | 'ten' | 'cap'>, minLevel = 0): string {
  const depth = Math.max(0, row.cap - minLevel);
  return `${' '.repeat(depth)}${row.ma} ${row.ten}`;
}

/** Loại công việc gắn được với dòng BOQ hoặc lập định mức: không phải nhóm, đang dùng. */
export function assignableWorkTypes(rows: readonly WorkTypeRow[]): WorkTypeRow[] {
  return rows.filter((r) => !r.laNhom && r.trangThai === 'DANG_DUNG');
}

/** Mục chọn làm "cha" khi sửa: bỏ chính nó và mọi mục con của nó (máy chủ cũng chặn). */
export function parentOptions(rows: readonly WorkTypeRow[], editingId: string | null): WorkTypeRow[] {
  if (!editingId) return [...rows];
  const banned = new Set<string>([editingId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) {
      if (r.chaId && banned.has(r.chaId) && !banned.has(r.id)) {
        banned.add(r.id);
        grew = true;
      }
    }
  }
  return rows.filter((r) => !banned.has(r.id));
}

// ---------------------------------------------------------------- Gắn dòng BOQ (GET/PUT hop-dong/:id/boq-loai-cong-viec)

export interface BoqLinkRow {
  dongBoqKey: string;
  maDong: string | null;
  noiDung: string;
  donViDong: string | null;
  hangMucId: string | null;
  daGan: { id: string; loaiCongViecId: string; maLoaiCongViec: string; tenLoaiCongViec: string; donViChuan: string | null; heSoQuyDoi: string; ghiChu: string | null } | null;
  goiY: { loaiCongViecId: string; maLoaiCongViec: string; tenLoaiCongViec: string; donViChuan: string | null; heSoQuyDoiGoiY: string; lyDo: string; soLanDaDung: number; khacDonViChuan: boolean } | null;
}
export interface BoqLinkList {
  hopDongId: string;
  phienBanId: string | null;
  dong: BoqLinkRow[];
}
/** Ô đang sửa của một dòng: loại công việc ('' = chưa gắn) và hệ số quy đổi người gõ (kiểu Việt Nam). */
export interface BoqEdit {
  loaiCongViecId: string;
  heSo: string;
}

/** Bỏ số 0 thừa của chuỗi 6 chữ số lẻ máy chủ trả ("1.000000" → "1", "0.500000" → "0,5") để hiện trong ô nhập. */
export function rateToInput(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const [i, f = ''] = value.split('.');
  const frac = f.replace(/0+$/, '');
  return frac ? `${i},${frac}` : (i ?? '');
}

/**
 * Đọc số hao phí / hệ số gõ kiểu Việt Nam ("0,85", "1.234,5") hoặc có dấu chấm thập phân ("0.85"); trả chuỗi dấu chấm tối đa 6 chữ số lẻ
 * để máy chủ đọc bằng số nguyên (không qua số thực). Sai dạng trả null.
 */
export function parseRateInput(text: string, allowZero = true): string | null {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return null;
  let normalized: string;
  if (t.includes(',')) normalized = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) normalized = t.replace(/\./g, '');
  else normalized = t;
  if (!/^\d+(\.\d{1,6})?$/.test(normalized)) return null;
  const [i, f = ''] = normalized.split('.');
  const intPart = (i ?? '0').replace(/^0+(?=\d)/, '');
  const result = f ? `${intPart}.${f}` : intPart;
  if (!allowZero && /^0+(\.0+)?$/.test(result)) return null;
  return result;
}

/** Ô ban đầu của từng dòng: theo loại công việc đã gắn. */
export function initialBoqEdits(rows: readonly BoqLinkRow[]): Record<string, BoqEdit> {
  return Object.fromEntries(rows.map((r) => [r.dongBoqKey, { loaiCongViecId: r.daGan?.loaiCongViecId ?? '', heSo: rateToInput(r.daGan?.heSoQuyDoi ?? '1.000000') }]));
}

/** Điền gợi ý vào các dòng CHƯA gắn và chưa chọn gì (chỉ điền ô, người dùng phải bấm Lưu). Trả số dòng đã điền. */
export function applySuggestions(rows: readonly BoqLinkRow[], edits: Record<string, BoqEdit>): { edits: Record<string, BoqEdit>; filled: number } {
  const next = { ...edits };
  let filled = 0;
  for (const r of rows) {
    const cur = next[r.dongBoqKey];
    if (r.daGan || !r.goiY || (cur && cur.loaiCongViecId)) continue;
    next[r.dongBoqKey] = { loaiCongViecId: r.goiY.loaiCongViecId, heSo: rateToInput(r.goiY.heSoQuyDoiGoiY) };
    filled += 1;
  }
  return { edits: next, filled };
}

export interface BoqSavePayload {
  dong: { dongBoqKey: string; loaiCongViecId: string | null; heSoQuyDoi?: string }[];
}

/** Dựng phần thân PUT chỉ với dòng có thay đổi; ô hệ số sai thì báo lỗi theo mã dòng và không gửi gì. */
export function boqSavePayload(rows: readonly BoqLinkRow[], edits: Record<string, BoqEdit>): { payload: BoqSavePayload | null; errors: string[] } {
  const errors: string[] = [];
  const dong: BoqSavePayload['dong'] = [];
  for (const r of rows) {
    const e = edits[r.dongBoqKey];
    if (!e) continue;
    const label = r.maDong ?? r.noiDung;
    if (!e.loaiCongViecId) {
      if (r.daGan) dong.push({ dongBoqKey: r.dongBoqKey, loaiCongViecId: null });
      continue;
    }
    const factor = parseRateInput(e.heSo || '1', false);
    if (factor === null) {
      errors.push(`Dòng ${label}: hệ số quy đổi phải là số lớn hơn 0, tối đa 6 chữ số lẻ.`);
      continue;
    }
    const before = r.daGan ? { id: r.daGan.loaiCongViecId, f: parseRateInput(rateToInput(r.daGan.heSoQuyDoi)) } : null;
    if (before && before.id === e.loaiCongViecId && before.f === factor) continue;
    dong.push({ dongBoqKey: r.dongBoqKey, loaiCongViecId: e.loaiCongViecId, heSoQuyDoi: factor });
  }
  if (errors.length) return { payload: null, errors };
  return { payload: dong.length ? { dong } : null, errors };
}

// ---------------------------------------------------------------- Định mức hao phí nội bộ (dinh-muc-hao-phi)

export type NormStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'HUY';
export interface NormView {
  id: string;
  phamVi: 'LOAI_CONG_VIEC' | 'DONG_BOQ';
  duAnId: string | null;
  hopDongId: string | null;
  dongBoqKey: string | null;
  loaiCongViecId: string | null;
  maLoaiCongViec: string | null;
  tenLoaiCongViec: string | null;
  donViChuan: string | null;
  phienBan: number;
  trangThai: NormStatus;
  dangHieuLuc: boolean;
  tuNgay: string;
  haoPhiNhanCong: string;
  may: { id: string; loaiMay: string; donVi: 'GIO_MAY' | 'CA'; haoPhi: string; ghiChu: string | null }[];
  nguon: 'NHAP_TAY' | 'BO_THAM_KHAO';
  maBoThamKhao: string | null;
  ghiChuNguon: string | null;
  lyDo: string | null;
  ghiChu: string | null;
  nguoiLapId: string | null;
  tenNguoiLap: string | null;
  nguoiTrinhId: string | null;
  tenNguoiTrinh: string | null;
  nguoiDuyetId: string | null;
  tenNguoiDuyet: string | null;
  duyetLuc: string | null;
  lyDoTraLai: string | null;
  lyDoHuy: string | null;
}
export const NORM_STATUS_LABELS: Record<NormStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', HUY: 'Đã hủy' };
export const NORM_STATUS_TONES: Record<NormStatus, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', HUY: 'loi' };
export const MACHINE_UNIT_LABELS: Record<'GIO_MAY' | 'CA', string> = { GIO_MAY: 'giờ máy', CA: 'ca' };
export const NORM_SOURCE_LABELS: Record<NormView['nguon'], string> = { NHAP_TAY: 'Nhập tay', BO_THAM_KHAO: 'Bộ số liệu tham khảo' };

export interface NormMachineDraft {
  loaiMay: string;
  donVi: 'GIO_MAY' | 'CA';
  haoPhi: string;
}
export interface NormDraft {
  loaiCongViecId: string;
  tuNgay: string;
  haoPhiNhanCong: string;
  may: NormMachineDraft[];
  nguon: 'NHAP_TAY' | 'BO_THAM_KHAO';
  maBoThamKhao: string;
  lyDo: string;
  ghiChu: string;
}

/** Bản nháp form từ một phiên bản đang có (sửa nháp). */
export function normDraftFrom(n: NormView): NormDraft {
  return {
    loaiCongViecId: n.loaiCongViecId ?? '',
    tuNgay: n.tuNgay,
    haoPhiNhanCong: rateToInput(n.haoPhiNhanCong),
    may: n.may.map((m) => ({ loaiMay: m.loaiMay, donVi: m.donVi, haoPhi: rateToInput(m.haoPhi) })),
    nguon: n.nguon,
    maBoThamKhao: n.maBoThamKhao ?? '',
    lyDo: n.lyDo ?? '',
    ghiChu: n.ghiChu ?? '',
  };
}

/**
 * Thân gửi máy chủ của form định mức (tạo mới: có loaiCongViecId; sửa: không có). Kiểm sớm: giờ công/đv, giờ máy/đv đúng dạng, loại máy
 * không lặp, nguồn bộ tham khảo phải chọn bộ, phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do. Máy chủ vẫn kiểm lại tất cả.
 */
export function normPayload(d: NormDraft, opts: { creating: boolean; needsReason: boolean }): { body: Record<string, unknown> | null; errors: string[] } {
  const errors: string[] = [];
  if (opts.creating && !d.loaiCongViecId) errors.push('Phải chọn loại công việc.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.tuNgay)) errors.push('Phải chọn ngày hiệu lực.');
  const labor = parseRateInput(d.haoPhiNhanCong);
  if (labor === null) errors.push('Giờ công/đv phải là số không âm, tối đa 6 chữ số lẻ.');
  const seen = new Set<string>();
  const may: { loaiMay: string; donVi: 'GIO_MAY' | 'CA'; haoPhi: string }[] = [];
  d.may.forEach((m, i) => {
    if (!m.loaiMay && !m.haoPhi.trim()) return;
    if (!m.loaiMay) errors.push(`Dòng máy ${i + 1}: phải chọn loại máy.`);
    const rate = parseRateInput(m.haoPhi);
    if (rate === null) errors.push(`Dòng máy ${i + 1}: hao phí máy/đv phải là số không âm, tối đa 6 chữ số lẻ.`);
    const key = m.loaiMay.trim().toLowerCase();
    if (key && seen.has(key)) errors.push(`Dòng máy ${i + 1}: loại máy "${m.loaiMay}" bị ghi lặp.`);
    seen.add(key);
    if (m.loaiMay && rate !== null) may.push({ loaiMay: m.loaiMay, donVi: m.donVi, haoPhi: rate });
  });
  if (d.nguon === 'BO_THAM_KHAO' && !d.maBoThamKhao.trim()) errors.push('Nguồn từ bộ số liệu tham khảo phải chọn bộ đã duyệt.');
  if (opts.needsReason && !d.lyDo.trim()) errors.push('Phiên bản điều chỉnh (đã có bản duyệt) phải ghi lý do.');
  if (errors.length) return { body: null, errors };
  return {
    body: {
      ...(opts.creating ? { loaiCongViecId: d.loaiCongViecId } : {}),
      tuNgay: d.tuNgay,
      haoPhiNhanCong: labor,
      may,
      nguon: d.nguon,
      maBoThamKhao: d.nguon === 'BO_THAM_KHAO' ? d.maBoThamKhao.trim() : null,
      lyDo: d.lyDo.trim() || null,
      ghiChu: d.ghiChu.trim() || null,
    },
    errors,
  };
}

/** Người đang xem là người lập hoặc người trình của bản chờ duyệt: không được tự duyệt (IAM-02) — giao diện ẩn nút, máy chủ vẫn chặn. */
export function isOwnSubmission(item: { nguoiLapId: string | null; nguoiTrinhId: string | null }, meId: string | null): boolean {
  return meId !== null && (item.nguoiLapId === meId || item.nguoiTrinhId === meId);
}

/** Loại công việc đã có bản định mức DA_DUYET thì bản mới là điều chỉnh, phải ghi lý do (docs/54 mục 4.5). */
export function hasApprovedNorm(list: readonly Pick<NormView, 'loaiCongViecId' | 'trangThai'>[], workTypeId: string): boolean {
  return list.some((n) => n.loaiCongViecId === workTypeId && n.trangThai === 'DA_DUYET');
}

/** Dòng BOQ đã có phiên bản định mức ghi đè được duyệt: phiên bản mới là bản điều chỉnh, phải ghi lý do (docs/54 mục 4.5). */
export function hasApprovedBoqNorm(list: readonly Pick<NormView, 'dongBoqKey' | 'trangThai'>[], boqLineKey: string): boolean {
  return list.some((n) => n.dongBoqKey === boqLineKey && n.trangThai === 'DA_DUYET');
}

/** Dòng BOQ đang có phiên bản nháp hoặc chờ duyệt: máy chủ không cho lập thêm, giao diện báo trước. */
export function hasOpenBoqNorm(list: readonly Pick<NormView, 'dongBoqKey' | 'trangThai'>[], boqLineKey: string): boolean {
  return list.some((n) => n.dongBoqKey === boqLineKey && (n.trangThai === 'NHAP' || n.trangThai === 'CHO_DUYET'));
}

/**
 * M21-10c (docs/54 mục 3.1, 4.5): thân gửi máy chủ của form định mức ghi đè theo dòng BOQ của hợp đồng. Tạo mới có `dongBoqKey`
 * (không có `loaiCongViecId` — máy chủ tự lấy loại công việc đã gắn của dòng); sửa nháp dùng chung thân với định mức theo loại công việc.
 */
export function boqNormPayload(d: NormDraft, boqLineKey: string, opts: { creating: boolean; needsReason: boolean }): { body: Record<string, unknown> | null; errors: string[] } {
  const base = normPayload(d, { creating: false, needsReason: opts.needsReason });
  const errors = [...(opts.creating && !boqLineKey ? ['Phải chọn dòng BOQ.'] : []), ...base.errors];
  if (errors.length || !base.body) return { body: null, errors };
  return { body: opts.creating ? { dongBoqKey: boqLineKey, ...base.body } : base.body, errors };
}

export interface NormImportResult {
  trangTinh: string;
  soDongDoc: number;
  soDinhMuc: number;
  loi: string[];
  daGhi: boolean;
  daTaoIds: string[];
}

// ---------------------------------------------------------------- Bộ số liệu tham khảo (bo-tham-khao)

export const REFERENCE_KIND_LABELS: Record<string, string> = {
  GIO_CONG_TREN_DV: 'Giờ công/đv',
  GIO_MAY_TREN_DV: 'Giờ máy/đv',
  VAT_TU_TREN_DV: 'Vật tư/đv',
  DON_GIA_TRUC_TIEP: 'Đơn giá trực tiếp (đồng/đv)',
};
export interface ReferenceSetFull {
  id: string;
  ma: string;
  loaiCongViecId: string;
  duAnNguonId: string;
  hangMucId: string | null;
  tuNgay: string;
  denNgay: string;
  thangGia: string;
  trangThai: 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'NGUNG_DUNG';
  dieuKien: string | null;
  coToThauPhu: boolean;
  nhanToThauPhu: string | null;
  nguoiLapId: string | null;
  nguoiTrinhId: string | null;
  nguoiDuyetId: string | null;
  duyetLuc: string | null;
  lyDoTraLai: string | null;
  lyDoNgung: string | null;
  giaTri: { loai: string; loaiMay: string | null; vatTuId: string | null; haoPhi: string | null; donGia: string | null; khoiLuongCanCu: string; soNgayCoSoLieu: number; soNgayBiLoai: number }[];
  ngayBiLoai: { ngay: string; lyDo: string }[];
}
export interface ReferenceDay {
  ngay: string;
  khoiLuongChuan: string;
  gioCong: string;
  gioCongTrenDv: string | null;
  biLoai: boolean;
  lyDo: string | null;
}
export interface ReferenceSetDetail extends ReferenceSetFull {
  ngay: ReferenceDay[];
}

/** Giờ công/đv của bộ (chỉ số chính để so trong danh sách). */
export function laborRateOf(set: Pick<ReferenceSetFull, 'giaTri'>): string | null {
  return set.giaTri.find((v) => v.loai === 'GIO_CONG_TREN_DV')?.haoPhi ?? null;
}

/** Số ngày có số liệu của chỉ số giờ công (độ tin cậy); không có thì lấy số lớn nhất trong các chỉ số. */
export function daysWithDataOf(set: Pick<ReferenceSetFull, 'giaTri'>): number {
  const labor = set.giaTri.find((v) => v.loai === 'GIO_CONG_TREN_DV');
  return labor ? labor.soNgayCoSoLieu : set.giaTri.reduce((m, v) => Math.max(m, v.soNgayCoSoLieu), 0);
}

/**
 * Danh sách ngày bị loại gửi PUT bo-tham-khao/:id sau khi bật/tắt "loại" ở bảng ngày: mỗi ngày bị loại phải có lý do (docs/54 mục 4.7).
 * `marks` là ngày → lý do ('' = đã đánh dấu nhưng chưa ghi lý do); ngày không có trong `marks` là không loại.
 */
export function excludedDaysPayload(marks: Record<string, string>): { loaiNgay: { ngay: string; lyDo: string }[] | null; errors: string[] } {
  const entries = Object.entries(marks).sort(([a], [b]) => a.localeCompare(b));
  const errors = entries.filter(([, lyDo]) => !lyDo.trim()).map(([ngay]) => `Ngày ${ngay.slice(8, 10)}/${ngay.slice(5, 7)}/${ngay.slice(0, 4)}: loại ngày bất thường phải ghi lý do.`);
  if (errors.length) return { loaiNgay: null, errors };
  return { loaiNgay: entries.map(([ngay, lyDo]) => ({ ngay, lyDo: lyDo.trim() })), errors };
}
