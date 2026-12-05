// M22-8 (docs/55 mục 4.6, 6.3; PL-10, PL-16, PL-17 — CHUA-DOI-CHIEU): kiểu dữ liệu và hàm thuần của màn hình ĐỌC PHIẾU.
// Giao diện KHÔNG tự trích trường, tự ghép vật tư, tự tính tiền hay tự quyết độ tin cậy: mọi số do máy chủ trả; ở đây chỉ
// (1) đổi màu độ tin cậy sang nhãn, (2) gom phần người kiểm đã sửa thành nội dung gửi PUT /doc-phieu/:id.
// Lần đọc chỉ là ĐỀ XUẤT: tạo phiếu nhập nháp / hóa đơn nháp, không ghi sổ (việc ghi sổ vẫn theo luồng M9).
import type { Tone } from '../components/ui';

export type DocKind = 'PHIEU_GIAO' | 'PHIEU_CAN' | 'HOA_DON' | 'CHUA_RO' | 'DE_NGHI_VAT_TU';
export type DocStatus = 'DANG_DOC' | 'CHO_KIEM' | 'DA_TAO_NHAP' | 'BO_QUA' | 'LOI';
export type ConfidenceColor = 'XANH' | 'VANG' | 'DO';

export const DOC_KIND_LABELS: Record<DocKind, string> = { PHIEU_GIAO: 'Phiếu giao hàng', PHIEU_CAN: 'Phiếu cân', HOA_DON: 'Hóa đơn', CHUA_RO: 'Chưa rõ loại', DE_NGHI_VAT_TU: 'Phiếu đề nghị vật tư' /* M22-9 */ };
export const DOC_STATUSES: readonly DocStatus[] = ['DANG_DOC', 'CHO_KIEM', 'DA_TAO_NHAP', 'BO_QUA', 'LOI'];
export const DOC_STATUS_LABELS: Record<DocStatus, string> = { DANG_DOC: 'Đang đọc', CHO_KIEM: 'Chờ kiểm', DA_TAO_NHAP: 'Đã tạo nháp', BO_QUA: 'Đã bỏ qua', LOI: 'Lỗi' };
export const DOC_STATUS_TONE: Record<DocStatus, Tone> = { DANG_DOC: 'tin', CHO_KIEM: 'cho', DA_TAO_NHAP: 'dat', BO_QUA: 'nhap', LOI: 'loi' };
export const CONFIDENCE_LABELS: Record<ConfidenceColor, string> = { XANH: 'Tin cậy cao', VANG: 'Nên kiểm lại', DO: 'Tin cậy thấp, cần kiểm' };
export const CONFIDENCE_CLASS: Record<ConfidenceColor, string> = { XANH: 'dp-xanh', VANG: 'dp-vang', DO: 'dp-do' };

/** Nhãn các trường cấp phiếu (khóa do máy chủ quy định). Giá chỉ hiện khi máy chủ có trả (người có KHO_XEM_GIA). */
export const DOC_FIELD_LABELS: Record<string, string> = {
  nhaCungCap: 'Nhà cung cấp trên phiếu', maSoThue: 'Mã số thuế', soChungTu: 'Số phiếu / số hóa đơn', kyHieu: 'Ký hiệu', ngay: 'Ngày', bienSo: 'Biển số xe', nguoiGiao: 'Người giao',
  tienHang: 'Tiền hàng', thue: 'Tiền thuế', tongTien: 'Tổng tiền', canCaBiKg: 'Cân cả bì (kg)', canBiKg: 'Bì (kg)', canHangKg: 'Khối lượng hàng (kg)',
};
export const DOC_FIELD_ORDER = ['soChungTu', 'kyHieu', 'ngay', 'nhaCungCap', 'maSoThue', 'bienSo', 'nguoiGiao', 'canCaBiKg', 'canBiKg', 'canHangKg', 'tienHang', 'thue', 'tongTien'] as const;
export const DOC_PRICE_FIELDS: readonly string[] = ['tienHang', 'thue', 'tongTien'];

export interface DocAvailability { khaDung: boolean; lyDo: string[]; soTrangToiDa: number; kichThuocToiDaMB: number; ghiChu: string[] }

export interface DocListRow {
  id: string; loai: DocKind; trangThai: DocStatus; soTrang: number; soDong: number; nhaCungCapId: string | null; nhaCungCap: string | null;
  soChungTu: string | null; soCanhBao: number; loi: string | null; taoLuc: string; nguoiTaoId: string;
}

export interface DocField { giaTri: string; doTinCay: number; mau: ConfidenceColor; khoi: number | null; daSua: boolean }
export interface DocCell { doTinCay: number; mau: ConfidenceColor }
export interface DocLine {
  id: string; thuTu: number; tenHang: string; donVi: string | null; soLuong: string | null; donGia: string | null; thanhTien: string | null;
  doTinCay: { ten: DocCell | null; donVi: DocCell | null; soLuong: DocCell | null; donGia: DocCell | null; thanhTien: DocCell | null };
  khoi: number | null; vatTuId: string | null; cachGhep: string | null; dongDonMuaId: string | null; heSoQuyDoi: string | null; soLuongThucNhan: string | null;
}
export interface DocWarning { ma: string; noiDung: string; dong?: number | null }
export interface DocBlock { khoi: number; trang: number; chu: string; doTinCay: number; mau: ConfidenceColor; khung: { x: number; y: number; w: number; h: number } | null }
export interface DocFile { id: string; tenTep: string; loaiTep: string; kichThuoc: number; maBam: string; trang: number }
export interface DocDetail {
  id: string; duAnId: string; loai: DocKind; trangThai: DocStatus; nhaCungCapDoc: { ma: string; goiRaNgoai: boolean }; soTrang: number; tep: DocFile[];
  truong: Record<string, DocField | undefined>; cacMaSoThue: string[]; dong: DocLine[]; nhaCungCapId: string | null; nhaCungCap: string | null;
  donMuaId: string | null; donMua: { id: string; so: string } | null; khoId: string | null; canhBao: DocWarning[]; luuY: string[];
  nguong: { vang: number; do: number }; khoiChu: DocBlock[]; vanBanTho: string | null; loi: string | null; phieuNhapId: string | null; hoaDonId: string | null; taoLuc: string;
}

export const confidencePercent = (basisPoints: number): string => `${Math.round(basisPoints / 100)}%`;

/** Ô nhập đang sửa: chỉ giữ giá trị người kiểm đã gõ khác giá trị máy chủ trả. */
export interface DocEdits {
  loai?: DocKind;
  nhaCungCapId?: string | null;
  donMuaId?: string | null;
  khoId?: string | null;
  truong: Record<string, string>;
  dong: Record<string, Partial<Record<'vatTuId' | 'dongDonMuaId' | 'tenHang' | 'donVi' | 'soLuong' | 'donGia' | 'thanhTien' | 'heSoQuyDoi' | 'soLuongThucNhan', string | null>>>;
}
export const emptyDocEdits = (): DocEdits => ({ truong: {}, dong: {} });

const lineOriginal = (line: DocLine, key: keyof DocEdits['dong'][string]): string | null => {
  const map: Record<string, string | null> = {
    vatTuId: line.vatTuId, dongDonMuaId: line.dongDonMuaId, tenHang: line.tenHang, donVi: line.donVi, soLuong: line.soLuong, donGia: line.donGia,
    thanhTien: line.thanhTien, heSoQuyDoi: line.heSoQuyDoi, soLuongThucNhan: line.soLuongThucNhan,
  };
  return map[key] ?? null;
};

/** Nội dung gửi PUT /doc-phieu/:id. Trả null khi người kiểm chưa sửa gì. Máy chủ kiểm lại mọi giá trị. */
export function toReviewPayload(detail: DocDetail, edits: DocEdits): Record<string, unknown> | null {
  const payload: Record<string, unknown> = {};
  if (edits.loai && edits.loai !== detail.loai) payload.loai = edits.loai;
  if (edits.nhaCungCapId !== undefined && edits.nhaCungCapId !== detail.nhaCungCapId) payload.nhaCungCapId = edits.nhaCungCapId;
  if (edits.donMuaId !== undefined && edits.donMuaId !== detail.donMuaId) payload.donMuaId = edits.donMuaId;
  if (edits.khoId !== undefined && edits.khoId !== detail.khoId) payload.khoId = edits.khoId;
  const truong: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(edits.truong)) {
    const before = detail.truong[key]?.giaTri ?? '';
    if (value.trim() !== before) truong[key] = value.trim() === '' ? null : value.trim();
  }
  if (Object.keys(truong).length) payload.truong = truong;
  const dong: Record<string, unknown>[] = [];
  for (const line of detail.dong) {
    const e = edits.dong[line.id];
    if (!e) continue;
    const changed: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(e) as [keyof DocEdits['dong'][string], string | null | undefined][]) {
      if (value === undefined) continue;
      const normalized = value === null ? null : value.trim() === '' ? null : value.trim();
      if (normalized !== lineOriginal(line, key)) changed[key] = normalized;
    }
    if (Object.keys(changed).length) dong.push({ id: line.id, ...changed });
  }
  if (dong.length) payload.dong = dong;
  return Object.keys(payload).length ? payload : null;
}

/** Cờ "cần kiểm": có trường hoặc ô dòng độ tin cậy đỏ/vàng, hoặc có cảnh báo. Chỉ để tô màu, không chặn thao tác nào. */
export function needsAttention(detail: DocDetail): { do: number; vang: number } {
  const counts = { do: 0, vang: 0 };
  const note = (color: ConfidenceColor | undefined) => {
    if (color === 'DO') counts.do += 1;
    else if (color === 'VANG') counts.vang += 1;
  };
  for (const f of Object.values(detail.truong)) note(f?.mau);
  for (const l of detail.dong) for (const c of Object.values(l.doTinCay)) note(c?.mau);
  return counts;
}

/** Khung khoanh vùng theo phần trăm của ảnh (0–1 → 0–100%). Khối không có tọa độ thì không khoanh. */
export function boxStyle(box: DocBlock['khung']): { left: string; top: string; width: string; height: string } | null {
  if (!box) return null;
  const pct = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`;
  return { left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) };
}

/** Giờ gửi theo giờ Việt Nam, dạng "04/12/2026 15:30". */
export function formatDocTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
