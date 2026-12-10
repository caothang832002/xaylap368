// SX-3b (docs/73 mục SX-3): kiểu dữ liệu, nhãn và cách dựng nội dung gửi cho màn hình biên bản bàn giao dở dang.
// Giao diện KHÔNG tự tính "còn lại", không tự quyết vượt hay không: các số đó máy chủ trả (wip-handover-calc.ts).
// Khối lượng gửi đi là chuỗi số (tối đa 4 chữ số lẻ), không đổi sang số thực.

export type PartyKind = 'TO_DOI' | 'HOP_DONG_GIAO_THAU';
export type HandoverStatus = 'NHAP' | 'CHO_XAC_NHAN' | 'DA_XAC_NHAN' | 'HUY';

export const STATUS_LABELS: Record<HandoverStatus, string> = {
  NHAP: 'Nháp',
  CHO_XAC_NHAN: 'Chờ xác nhận',
  DA_XAC_NHAN: 'Đã xác nhận, khóa',
  HUY: 'Đã hủy',
};
export const STATUS_TONES: Record<HandoverStatus, 'nhap' | 'cho' | 'dat' | 'loi'> = {
  NHAP: 'nhap',
  CHO_XAC_NHAN: 'cho',
  DA_XAC_NHAN: 'dat',
  HUY: 'loi',
};
export const PARTY_KIND_LABELS: Record<PartyKind, string> = { TO_DOI: 'Tổ đội', HOP_DONG_GIAO_THAU: 'Hợp đồng giao thầu' };
export const ITEM_KIND_LABELS: Record<'VAT_TU' | 'THIET_BI', string> = { VAT_TU: 'Vật tư', THIET_BI: 'Thiết bị' };

export interface PartyName {
  loai: PartyKind;
  id: string;
  ten: string;
}

export interface HandoverSummary {
  id: string;
  so: string;
  ngayBanGiao: string;
  trangThai: HandoverStatus;
  benGiao: PartyName | null;
  benNhan: PartyName | null;
  soDong: number;
  soVatTuThietBi: number;
  coVuot: boolean;
}

export interface HandoverLine {
  id: string;
  dongBoqLineKey: string | null;
  noiDung: string;
  donVi: string | null;
  khoiLuongGiao: string | null;
  khoiLuongDaLam: string;
  khoiLuongConLai: string | null;
  vuot: boolean;
  ghiChu: string | null;
}

export interface HandoverItem {
  id: string;
  loai: 'VAT_TU' | 'THIET_BI';
  ten: string;
  donVi: string | null;
  soLuong: string;
  tinhTrang: string | null;
  ghiChu: string | null;
}

export interface Confirmation {
  nguoiGhiNhanId: string;
  luc: string;
  nguoiDaiDien: string;
}

export interface HandoverDetail {
  id: string;
  so: string;
  tieuDe: string;
  cauCuoi: string;
  trangThaiMau: string;
  duAnId: string;
  ngayBanGiao: string;
  trangThai: HandoverStatus;
  benGiao: PartyName | null;
  benNhan: PartyName | null;
  viTri: string | null;
  lyDo: string | null;
  ghiChu: string | null;
  dong: HandoverLine[];
  vatTuThietBi: HandoverItem[];
  soAnh: number;
  soAnhToiThieuKhiTrinh: number;
  canhBao: string[];
  xacNhanBenGiao: Confirmation | null;
  xacNhanBenNhan: Confirmation | null;
  lyDoTraLai: string | null;
  lyDoHuy: string | null;
  nguoiLapId: string | null;
  khoa: boolean;
  thaoTac: { sua: boolean; trinh: boolean; xacNhanBenGiao: boolean; xacNhanBenNhan: boolean; traLai: boolean; huy: boolean };
}

export interface HandoverConfig {
  tieuDe: string;
  soAnhToiThieuKhiTrinh: number;
  cauCuoi: string;
  macDinh: { tieuDe: string; soAnhToiThieuKhiTrinh: number; cauCuoi: string };
  trangThaiMau: string;
}

/** Một lựa chọn bên: tổ đội hoặc hợp đồng giao thầu của dự án. Giá trị ô chọn: "TO_DOI:<id>" / "HOP_DONG_GIAO_THAU:<id>". */
export interface PartyOption {
  value: string;
  label: string;
}

export interface CrewOption {
  id: string;
  ma: string;
  ten: string;
  dangDung?: boolean;
}

export interface ContractOption {
  id: string;
  number: string;
  direction: string;
  partyB?: { name: string } | null;
}

export function partyOptions(crews: readonly CrewOption[], contracts: readonly ContractOption[]): PartyOption[] {
  return [
    ...crews.filter((c) => c.dangDung !== false).map((c) => ({ value: `TO_DOI:${c.id}`, label: `Tổ đội ${c.ma} — ${c.ten}` })),
    ...contracts.filter((c) => c.direction === 'GIAO_THAU').map((c) => ({ value: `HOP_DONG_GIAO_THAU:${c.id}`, label: `Hợp đồng giao thầu ${c.number}${c.partyB?.name ? ` — ${c.partyB.name}` : ''}` })),
  ];
}

export const partyValue = (p: PartyName | null) => (p ? `${p.loai}:${p.id}` : '');

export function partyPayload(value: string): { loai: PartyKind; toDoiId?: string; hopDongId?: string } | null {
  const [kind, id] = value.split(':');
  if (!id) return null;
  if (kind === 'TO_DOI') return { loai: 'TO_DOI', toDoiId: id };
  if (kind === 'HOP_DONG_GIAO_THAU') return { loai: 'HOP_DONG_GIAO_THAU', hopDongId: id };
  return null;
}

/** Hợp đồng giao thầu của bên giao (để chọn dòng BOQ, khối lượng giao do máy chủ lấy theo hợp đồng). */
export function fromContractId(value: string): string | null {
  const p = partyPayload(value);
  return p?.loai === 'HOP_DONG_GIAO_THAU' ? p.hopDongId ?? null : null;
}

export interface LineDraft {
  dongBoqLineKey: string;
  noiDung: string;
  donVi: string;
  khoiLuongGiao: string;
  khoiLuongDaLam: string;
  ghiChu: string;
}

export interface ItemDraft {
  loai: 'VAT_TU' | 'THIET_BI';
  ten: string;
  donVi: string;
  soLuong: string;
  tinhTrang: string;
  ghiChu: string;
}

export interface HandoverDraft {
  ngayBanGiao: string;
  benGiao: string;
  benNhan: string;
  viTri: string;
  lyDo: string;
  ghiChu: string;
  dong: LineDraft[];
  vatTuThietBi: ItemDraft[];
}

export const emptyLine = (): LineDraft => ({ dongBoqLineKey: '', noiDung: '', donVi: '', khoiLuongGiao: '', khoiLuongDaLam: '', ghiChu: '' });
export const emptyItem = (): ItemDraft => ({ loai: 'VAT_TU', ten: '', donVi: '', soLuong: '', tinhTrang: '', ghiChu: '' });

export function emptyDraft(today: string, fixedFrom = ''): HandoverDraft {
  return { ngayBanGiao: today, benGiao: fixedFrom, benNhan: '', viTri: '', lyDo: '', ghiChu: '', dong: [emptyLine()], vatTuThietBi: [] };
}

export function draftOf(d: HandoverDetail): HandoverDraft {
  return {
    ngayBanGiao: d.ngayBanGiao,
    benGiao: partyValue(d.benGiao),
    benNhan: partyValue(d.benNhan),
    viTri: d.viTri ?? '',
    lyDo: d.lyDo ?? '',
    ghiChu: d.ghiChu ?? '',
    dong: d.dong.map((l) => ({
      dongBoqLineKey: l.dongBoqLineKey ?? '',
      noiDung: l.noiDung,
      donVi: l.donVi ?? '',
      // Khối lượng giao theo hợp đồng giao thầu máy chủ tự điền: không gửi lại (để trống = máy chủ lấy theo hợp đồng).
      khoiLuongGiao: l.dongBoqLineKey && d.benGiao?.loai === 'HOP_DONG_GIAO_THAU' ? '' : l.khoiLuongGiao ?? '',
      khoiLuongDaLam: l.khoiLuongDaLam,
      ghiChu: l.ghiChu ?? '',
    })),
    vatTuThietBi: d.vatTuThietBi.map((it) => ({ loai: it.loai, ten: it.ten, donVi: it.donVi ?? '', soLuong: it.soLuong, tinhTrang: it.tinhTrang ?? '', ghiChu: it.ghiChu ?? '' })),
  };
}

const QTY = /^\d+(?:[.,]\d{1,4})?$/;
/** "1.234,5" hay "1234.5" → "1234.5"; chỉ đổi dấu, không làm tròn, không đổi sang số thực. */
export function normalizeQuantity(text: string): string {
  const t = text.trim().replace(/\s/g, '');
  if (t.includes(',') && t.includes('.')) return t.replace(/\./g, '').replace(',', '.');
  return t.replace(',', '.');
}

/** Lỗi nhập phát hiện được trước khi gửi (máy chủ vẫn kiểm lại). */
export function draftProblems(d: HandoverDraft): string[] {
  const out: string[] = [];
  if (!d.ngayBanGiao) out.push('Phải chọn ngày bàn giao.');
  if (!d.benGiao) out.push('Phải chọn bên giao.');
  if (!d.benNhan) out.push('Phải chọn bên nhận.');
  if (d.benGiao && d.benGiao === d.benNhan) out.push('Bên giao và bên nhận phải khác nhau.');
  d.dong.forEach((l, i) => {
    if (!l.dongBoqLineKey && !l.noiDung.trim()) out.push(`Dòng ${i + 1}: phải ghi nội dung công việc hoặc chọn dòng BOQ.`);
    if (!QTY.test(normalizeQuantity(l.khoiLuongDaLam))) out.push(`Dòng ${i + 1}: khối lượng đã làm phải là số không âm, tối đa 4 chữ số lẻ.`);
    if (l.khoiLuongGiao.trim() && !QTY.test(normalizeQuantity(l.khoiLuongGiao))) out.push(`Dòng ${i + 1}: khối lượng giao phải là số không âm, tối đa 4 chữ số lẻ.`);
  });
  d.vatTuThietBi.forEach((it, i) => {
    if (!it.ten.trim()) out.push(`Vật tư, thiết bị ${i + 1}: phải ghi tên.`);
    if (!QTY.test(normalizeQuantity(it.soLuong))) out.push(`Vật tư, thiết bị ${i + 1}: số lượng phải là số không âm, tối đa 4 chữ số lẻ.`);
  });
  return out;
}

const orNull = (s: string) => (s.trim() ? s.trim() : null);

/** Nội dung POST /du-an/:id/ban-giao-do-dang và PUT /ban-giao-do-dang/:id. */
export function draftPayload(d: HandoverDraft) {
  const fromIsContract = fromContractId(d.benGiao) !== null;
  return {
    ngayBanGiao: d.ngayBanGiao,
    benGiao: partyPayload(d.benGiao),
    benNhan: partyPayload(d.benNhan),
    viTri: orNull(d.viTri),
    lyDo: orNull(d.lyDo),
    ghiChu: orNull(d.ghiChu),
    dong: d.dong.map((l) => ({
      dongBoqLineKey: l.dongBoqLineKey || null,
      noiDung: orNull(l.noiDung),
      donVi: orNull(l.donVi),
      // Bên giao là hợp đồng giao thầu và dòng theo BOQ: khối lượng giao do máy chủ lấy theo hợp đồng, không gửi số tay.
      khoiLuongGiao: fromIsContract && l.dongBoqLineKey ? null : l.khoiLuongGiao.trim() ? normalizeQuantity(l.khoiLuongGiao) : null,
      khoiLuongDaLam: normalizeQuantity(l.khoiLuongDaLam),
      ghiChu: orNull(l.ghiChu),
    })),
    vatTuThietBi: d.vatTuThietBi.map((it) => ({
      loai: it.loai,
      ten: it.ten.trim(),
      donVi: orNull(it.donVi),
      soLuong: normalizeQuantity(it.soLuong),
      tinhTrang: orNull(it.tinhTrang),
      ghiChu: orNull(it.ghiChu),
    })),
  };
}
