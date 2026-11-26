// M3-3 (docs/42 mục 5): kiểu dữ liệu và hàm thuần của màn hình nghiệm thu — form lập biên bản, mẫu in theo cấu hình.
// Biên bản nghiệm thu không có đơn giá. Khối lượng gửi lên máy chủ dạng chuỗi thập phân, không qua số thực.
import { parseQuantityInput, quantityToInput } from '../diary/model';

export const ACCEPTANCE_TYPES = ['CONG_VIEC', 'GIAI_DOAN', 'HOAN_THANH', 'NOI_BO'] as const;
export const CONCLUSIONS = ['DAT', 'DAT_CO_DIEU_KIEN', 'KHONG_DAT'] as const;
export const OUTSIDE_FORMS = ['BAN_GIAY_QUET', 'KY_DIEN_TU'] as const;

export const TYPE_LABELS: Record<string, string> = {
  CONG_VIEC: 'Nghiệm thu công việc',
  GIAI_DOAN: 'Nghiệm thu giai đoạn (bộ phận)',
  HOAN_THANH: 'Nghiệm thu hoàn thành',
  NOI_BO: 'Nghiệm thu nội bộ',
};

export interface RecordLine {
  id: string;
  boqLineKey: string;
  quantity: string;
  note: string | null;
  maHieu: string | null;
  noiDung: string | null;
  donVi: string | null;
  khoiLuongHopDong: string | null;
  luyKeNghiemThu: string;
  vuotNhatKy: boolean;
  choPhatSinh: boolean;
}

export interface SignatureRow {
  id: string;
  round: number;
  role: string;
  decision: 'KY' | 'TRA_LAI';
  form: string | null;
  signerName: string;
  onBehalf: boolean;
  attachmentId: string | null;
  comment: string | null;
  at: string;
}

export interface AcceptanceRecord {
  id: string;
  projectId: string;
  contractId: string;
  requestId: string | null;
  type: string;
  number: string;
  date: string;
  wbsNodeId: string | null;
  location: string | null;
  basisDrawings: string | null;
  basisStandards: string | null;
  basisTests: string | null;
  basisMaterialCerts: string | null;
  diaryIds: string[];
  internalRecordId: string | null;
  conclusion: string | null;
  defects: string | null;
  defectsDueDate: string | null;
  status: string;
  authorId: string;
  nguoiLap: string | null;
  round: number;
  submittedAt: string | null;
  signedAt: string | null;
  cancelReason: string | null;
  version: number;
  previousVersionId: string | null;
  revisionReason: string | null;
  reacceptsId: string | null;
  signedHash: string | null;
  lines: RecordLine[];
  signatures: SignatureRow[];
  tinhVaoLuyKe: boolean;
  canhBao: string[];
  vaiTroKyBatBuoc: string[];
  conThieuChuKy: string[];
  phienBanMoi: { id: string; version: number; status: string }[];
  biThayTheBoiId: string | null;
  nghiemThuLai: { id: string; number: string; status: string; conclusion: string | null }[];
  banDaKyNguyenVen: boolean | null;
  ghiChuPhapLy: string;
}

export interface AcceptanceSetting {
  vaiTroKy: Record<string, string[]>;
  noiBoDatTruoc: boolean;
  canCu: string | null;
  laMacDinh: boolean;
  trangThaiDoiChieu: string;
  vaiTroCoThe: { ma: string; ten: string; coTaiKhoan: boolean }[];
  ghiChuPhapLy: string;
}

export interface SuggestionRow {
  lineKey: string;
  maHieu: string | null;
  noiDung: string;
  donVi: string | null;
  khoiLuongHopDong: string;
  luyKeNhatKy: string;
  luyKeNghiemThu: string;
  dangNghiemThu: string;
  goiY: string;
}

// ------------------------------------------------------------ Form lập, sửa biên bản

export interface LineDraft {
  dongBoqKey: string;
  khoiLuong: string;
  ghiChu: string;
}

export interface RecordForm {
  hopDongId: string;
  yeuCauId: string;
  loai: string;
  so: string;
  ngay: string;
  hangMucId: string;
  viTri: string;
  banVe: string;
  tieuChuan: string;
  thiNghiem: string;
  chungChiVatLieu: string;
  nhatKyIds: string[];
  bienBanNoiBoId: string;
  ketLuan: string;
  tonTai: string;
  hanSuaTonTai: string;
  dong: LineDraft[];
}

export function emptyForm(today: string): RecordForm {
  return { hopDongId: '', yeuCauId: '', loai: 'CONG_VIEC', so: '', ngay: today, hangMucId: '', viTri: '', banVe: '', tieuChuan: '', thiNghiem: '', chungChiVatLieu: '', nhatKyIds: [], bienBanNoiBoId: '', ketLuan: '', tonTai: '', hanSuaTonTai: '', dong: [] };
}

export function formFromRecord(r: AcceptanceRecord): RecordForm {
  return {
    hopDongId: r.contractId, yeuCauId: r.requestId ?? '', loai: r.type, so: r.number, ngay: r.date.slice(0, 10), hangMucId: r.wbsNodeId ?? '', viTri: r.location ?? '',
    banVe: r.basisDrawings ?? '', tieuChuan: r.basisStandards ?? '', thiNghiem: r.basisTests ?? '', chungChiVatLieu: r.basisMaterialCerts ?? '', nhatKyIds: r.diaryIds ?? [],
    bienBanNoiBoId: r.internalRecordId ?? '', ketLuan: r.conclusion ?? '', tonTai: r.defects ?? '', hanSuaTonTai: r.defectsDueDate?.slice(0, 10) ?? '',
    dong: r.lines.map((l) => ({ dongBoqKey: l.boqLineKey, khoiLuong: quantityToInput(l.quantity), ghiChu: l.note ?? '' })),
  };
}

/**
 * Kéo khối lượng từ nhật ký: mỗi dòng BOQ còn khối lượng đã làm (nhật ký đã xác nhận) mà chưa nghiệm thu thành một dòng
 * của biên bản. Dòng người dùng đã nhập tay thì giữ nguyên, không ghi đè.
 */
export function pullFromDiary(current: LineDraft[], suggestions: SuggestionRow[]): { dong: LineDraft[]; them: number } {
  const have = new Set(current.filter((l) => l.dongBoqKey).map((l) => l.dongBoqKey));
  const added = suggestions.filter((s) => !have.has(s.lineKey) && /[1-9]/.test(s.goiY)).map((s) => ({ dongBoqKey: s.lineKey, khoiLuong: quantityToInput(s.goiY), ghiChu: '' }));
  return { dong: [...current.filter((l) => l.dongBoqKey || l.khoiLuong.trim()), ...added], them: added.length };
}

/** Form → dữ liệu gửi máy chủ. Sai thì ném lỗi tiếng Việt để hiện ngay trên form. */
export function toRecordPayload(form: RecordForm, isNew: boolean): Record<string, unknown> {
  if (isNew && !form.hopDongId) throw new Error('Hãy chọn hợp đồng.');
  if (!form.so.trim()) throw new Error('Hãy nhập số biên bản.');
  if (!form.ngay) throw new Error('Hãy chọn ngày nghiệm thu.');
  const lines = form.dong.filter((l) => l.dongBoqKey || l.khoiLuong.trim());
  const keys = new Set<string>();
  const dong = lines.map((l, i) => {
    if (!l.dongBoqKey) throw new Error(`Dòng khối lượng ${i + 1}: hãy chọn dòng BOQ.`);
    if (keys.has(l.dongBoqKey)) throw new Error(`Dòng khối lượng ${i + 1}: dòng BOQ này đã có ở dòng trên. Mỗi dòng BOQ chỉ ghi một lần.`);
    keys.add(l.dongBoqKey);
    const quantity = parseQuantityInput(l.khoiLuong, `Dòng khối lượng ${i + 1}`);
    if (!quantity || !/[1-9]/.test(quantity)) throw new Error(`Dòng khối lượng ${i + 1}: khối lượng nghiệm thu phải lớn hơn 0.`);
    return { dongBoqKey: l.dongBoqKey, khoiLuong: quantity, ghiChu: l.ghiChu.trim() || null };
  });
  if ((form.ketLuan === 'KHONG_DAT' || form.ketLuan === 'DAT_CO_DIEU_KIEN') && !form.tonTai.trim()) throw new Error('Kết luận không đạt hoặc đạt có điều kiện thì cần ghi tồn tại cần sửa.');
  if (form.hanSuaTonTai && !form.tonTai.trim()) throw new Error('Có hạn sửa tồn tại thì cần ghi tồn tại cần sửa.');
  return {
    ...(isNew ? { hopDongId: form.hopDongId } : {}),
    yeuCauId: form.yeuCauId || null,
    loai: form.loai,
    so: form.so.trim(),
    ngay: form.ngay,
    hangMucId: form.hangMucId || null,
    viTri: form.viTri.trim() || null,
    canCu: {
      banVe: form.banVe.trim() || null,
      tieuChuan: form.tieuChuan.trim() || null,
      thiNghiem: form.thiNghiem.trim() || null,
      chungChiVatLieu: form.chungChiVatLieu.trim() || null,
      nhatKyIds: form.nhatKyIds,
      bienBanNoiBoId: form.loai === 'NOI_BO' ? null : form.bienBanNoiBoId || null,
    },
    ketLuan: form.ketLuan || null,
    tonTai: form.tonTai.trim() || null,
    hanSuaTonTai: form.hanSuaTonTai || null,
    dong,
  };
}

// ------------------------------------------------------------ Mẫu in theo cấu hình

export type PrintSection = 'THONG_TIN' | 'CAN_CU' | 'KHOI_LUONG' | 'KET_LUAN' | 'CHU_KY';

/**
 * Bố cục biên bản (màn hình và bản in) là CẤU HÌNH: tiêu đề theo loại nghiệm thu, thứ tự các phần, có in cột lũy kế hay không.
 * Ô chữ ký lấy theo thành phần ký bắt buộc đã cấu hình của dự án. CHUA-DOI-CHIEU: đây là bố cục mặc định của phần mềm,
 * chưa đối chiếu với mẫu biên bản của nhà nước hay của chủ đầu tư — không khẳng định là đúng mẫu.
 */
export interface PrintTemplate {
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU';
  quocHieu: boolean;
  tieuDe: Record<string, string>;
  cacPhan: PrintSection[];
  cotLuyKe: boolean;
}

export const DEFAULT_PRINT_TEMPLATE: PrintTemplate = {
  trangThaiDoiChieu: 'CHUA-DOI-CHIEU',
  quocHieu: true,
  tieuDe: {
    CONG_VIEC: 'BIÊN BẢN NGHIỆM THU CÔNG VIỆC XÂY DỰNG',
    GIAI_DOAN: 'BIÊN BẢN NGHIỆM THU GIAI ĐOẠN THI CÔNG, BỘ PHẬN CÔNG TRÌNH',
    HOAN_THANH: 'BIÊN BẢN NGHIỆM THU HOÀN THÀNH HẠNG MỤC, CÔNG TRÌNH',
    NOI_BO: 'BIÊN BẢN NGHIỆM THU NỘI BỘ',
  },
  cacPhan: ['THONG_TIN', 'CAN_CU', 'KHOI_LUONG', 'KET_LUAN', 'CHU_KY'],
  cotLuyKe: true,
};

/** Giờ Việt Nam (UTC+7) dạng "dd/mm/yyyy hh:mm". */
export function dateTimeVietnam(value: string | null | undefined): string {
  if (!value) return '—';
  const local = new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString();
  return `${local.slice(8, 10)}/${local.slice(5, 7)}/${local.slice(0, 4)} ${local.slice(11, 16)}`;
}
