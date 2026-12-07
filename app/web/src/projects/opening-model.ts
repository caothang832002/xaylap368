// M32-16b (docs/66 mục 7; docs/67 mục 4.5): mô hình màn hình "Số liệu đầu kỳ" của dự án — số lũy kế đến ngày chốt khi chuyển sang
// dùng phần mềm. Máy chủ (M32-16) kiểm lại mọi điều kiện và quyết quyền; ở đây chỉ kiểm sớm để báo lỗi dễ hiểu.
import { parseMoneyInput } from '../payments/model';

export type OpeningStatus = 'NHAP' | 'DA_DUYET';

export const OPENING_STATUS_LABELS: Record<OpeningStatus, string> = { NHAP: 'Chưa duyệt', DA_DUYET: 'Đã duyệt, đã khóa' };

export type OpeningKey =
  | 'slDenHetNamTruoc' | 'slLuyKeNam' | 'dtDenHetNamTruoc' | 'dtLuyKeNam'
  | 'tuTongHopDong' | 'tuNhanTruocNam' | 'tuHoanTruocNam' | 'tuNhanTrongNam' | 'huTrongNam'
  | 'ttDenHetNamTruoc' | 'ttLuyKeNam' | 'noPhieuGia';

/** Nhóm ô nhập theo cột báo cáo 368 "Danh sách dự án". Nhãn trùng với máy chủ (`OPENING_LABELS` của M32-16); máy chủ gửi `nhan` thì dùng `nhan`. */
export const OPENING_GROUPS: readonly { title: string; fields: readonly { key: OpeningKey; label: string }[] }[] = [
  { title: 'Sản lượng', fields: [{ key: 'slDenHetNamTruoc', label: 'Sản lượng thực hiện đến hết năm trước' }, { key: 'slLuyKeNam', label: 'Sản lượng lũy kế năm nay đến ngày chốt' }] },
  { title: 'Doanh thu nghiệm thu với chủ đầu tư (có VAT)', fields: [{ key: 'dtDenHetNamTruoc', label: 'Doanh thu nghiệm thu lũy kế hết năm trước (có VAT)' }, { key: 'dtLuyKeNam', label: 'Doanh thu nghiệm thu tích lũy năm nay đến ngày chốt (có VAT)' }] },
  {
    title: 'Tạm ứng của chủ đầu tư',
    fields: [
      { key: 'tuTongHopDong', label: 'Tổng tạm ứng theo hợp đồng (phần chưa lập khoản tạm ứng trong phần mềm)' },
      { key: 'tuNhanTruocNam', label: 'Tạm ứng đã nhận đến hết năm trước' },
      { key: 'tuHoanTruocNam', label: 'Tạm ứng đã hoàn (đã trừ) đến hết năm trước' },
      { key: 'tuNhanTrongNam', label: 'Tạm ứng nhận trong năm đến ngày chốt' },
      { key: 'huTrongNam', label: 'Hoàn ứng trong năm đến ngày chốt' },
    ],
  },
  { title: 'Thanh toán của chủ đầu tư (gồm tạm ứng)', fields: [{ key: 'ttDenHetNamTruoc', label: 'Thanh toán lũy kế hết năm trước (gồm tạm ứng)' }, { key: 'ttLuyKeNam', label: 'Thanh toán năm nay đến ngày chốt (gồm tạm ứng)' }] },
  { title: 'Công nợ', fields: [{ key: 'noPhieuGia', label: 'Nợ trên phiếu giá tại ngày chốt' }] },
];

export const OPENING_KEYS: readonly OpeningKey[] = OPENING_GROUPS.flatMap((g) => g.fields.map((f) => f.key));

export interface OpeningView {
  id: string;
  projectId: string;
  ngayChot: string;
  trangThai: OpeningStatus;
  soLieu: Record<OpeningKey, string>;
  nhan: Partial<Record<OpeningKey, string>>;
  duUngDauNam: string;
  /** M32-16f: tiền thu sau ngày chốt đã phân bổ vào nợ phiếu giá đầu kỳ, và nợ đầu kỳ còn lại (máy chủ tính). */
  noDauKyDaPhanBo?: string;
  noDauKyConLai?: string;
  ghiChu: string | null;
  nguoiLap: string;
  nguoiSuaCuoi: string;
  nguoiDuyet: string | null;
  duyetLuc: string | null;
  nhatKy: { hanhDong: string; nguoi: string | null; luc: string; chiTiet: unknown }[];
}

export const HISTORY_LABELS: Record<string, string> = { LAP: 'Lập', SUA: 'Sửa', DUYET: 'Duyệt (khóa)', MO_KHOA: 'Mở khóa' };

export interface OpeningDraft {
  ngayChot: string;
  ghiChu: string;
  values: Record<OpeningKey, string>;
}

const group = (raw: string) => raw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function emptyDraft(): OpeningDraft {
  return { ngayChot: '', ghiChu: '', values: Object.fromEntries(OPENING_KEYS.map((k) => [k, ''])) as Record<OpeningKey, string> };
}

export function draftFromView(v: OpeningView): OpeningDraft {
  return {
    ngayChot: v.ngayChot,
    ghiChu: v.ghiChu ?? '',
    values: Object.fromEntries(OPENING_KEYS.map((k) => [k, v.soLieu[k] && v.soLieu[k] !== '0' ? group(v.soLieu[k]) : ''])) as Record<OpeningKey, string>,
  };
}

export function labelOf(key: OpeningKey, view?: OpeningView | null): string {
  return view?.nhan[key] ?? OPENING_GROUPS.flatMap((g) => g.fields).find((f) => f.key === key)!.label;
}

/** Bản nháp → thân lệnh PUT. Ném lỗi tiếng Việt khi thiếu ngày chốt, số không hợp lệ hoặc số không khớp nhau. */
export function openingPayload(d: OpeningDraft): Record<string, string | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.ngayChot)) throw new Error('Cần chọn ngày chốt số liệu.');
  const out: Record<string, string | null> = { ngayChot: d.ngayChot };
  for (const k of OPENING_KEYS) out[k] = parseMoneyInput(d.values[k] ?? '', labelOf(k));
  const n = (k: OpeningKey) => BigInt(out[k]!);
  if (n('tuHoanTruocNam') > n('tuNhanTruocNam')) throw new Error('Tạm ứng đã hoàn đến hết năm trước không được lớn hơn tạm ứng đã nhận đến hết năm trước.');
  if (n('tuHoanTruocNam') + n('huTrongNam') > n('tuNhanTruocNam') + n('tuNhanTrongNam')) throw new Error('Tổng hoàn ứng đến ngày chốt không được lớn hơn tổng tạm ứng đã nhận.');
  if (n('noPhieuGia') > n('dtDenHetNamTruoc') + n('dtLuyKeNam')) throw new Error('Nợ trên phiếu giá không được lớn hơn doanh thu nghiệm thu tích lũy.');
  out.ghiChu = d.ghiChu.trim() || null;
  return out;
}

/** Nút được hiện theo trạng thái và quyền (máy chủ vẫn quyết, kể cả quy tắc người nhập không tự duyệt). */
export function openingActions(view: OpeningView | null, can: { nhap: boolean; duyet: boolean }, meId: string | null): { sua: boolean; duyet: boolean; moKhoa: boolean; tuDuyet: boolean } {
  const draft = !view || view.trangThai === 'NHAP';
  const tuDuyet = Boolean(view && meId && (view.nguoiLap === meId || view.nguoiSuaCuoi === meId));
  return {
    sua: draft && can.nhap,
    duyet: Boolean(view && view.trangThai === 'NHAP' && can.duyet && !tuDuyet),
    moKhoa: Boolean(view && view.trangThai === 'DA_DUYET' && can.duyet),
    tuDuyet,
  };
}
