// M10-2 (docs/46 mục M10): kiểu dữ liệu, nhãn và các hàm thuần của màn hình đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường.
// Giao diện không tự quyết quá hạn, quyền hay luồng: cờ quá hạn, số ngày quá hạn, "được trình lại", "người mở không tự đóng" đều
// do máy chủ trả về; ở đây chỉ kiểm tra người dùng đã điền đủ trước khi gửi.
import type { Tone } from '../components/ui';

export const FIELDWORK_TABS = [
  ['de-trinh', 'Đề trình hồ sơ'],
  ['hoi-dap', 'Hỏi đáp kỹ thuật'],
  ['ton-tai', 'Tồn tại hiện trường'],
] as const;
export type FieldworkTab = (typeof FIELDWORK_TABS)[number][0];
export const isFieldworkTab = (value: string | undefined): value is FieldworkTab => FIELDWORK_TABS.some(([code]) => code === value);

export interface HistoryRow {
  thaoTac: string;
  luc: string;
  nguoi: string | null;
  ghiChu: string | null;
}
export const HISTORY_LABELS: Record<string, string> = {
  LAP: 'Lập', SUA: 'Sửa nội dung', TRINH: 'Trình', TRINH_LAI: 'Trình lại', TRA_LOI: 'Trả lời', HUY: 'Hủy', HOI_LAI: 'Hỏi lại', DONG: 'Đóng', MO: 'Mở', DA_SUA: 'Báo đã sửa', TRA_LAI: 'Trả lại, sửa chưa đạt',
  DINH_KEM_TEP: 'Đính kèm tệp',
};

interface Due {
  quaHan: boolean;
  soNgayQuaHan: number;
}
/** Chữ báo quá hạn theo số ngày máy chủ trả về; chưa quá hạn thì không có chữ. */
export const overdueText = (row: Due) => (row.quaHan ? `quá hạn ${row.soNgayQuaHan} ngày` : null);

// ----- Đề trình

export const SUBMITTAL_KIND_LABELS: Record<string, string> = { BIEN_PHAP_THI_CONG: 'Biện pháp thi công', VAT_LIEU: 'Vật liệu', BAN_VE_THI_CONG: 'Bản vẽ thi công', NHA_THAU_PHU: 'Nhà thầu phụ', KHAC: 'Khác' };
export const SUBMITTAL_STATUS_LABELS: Record<string, string> = {
  NHAP: 'Nháp', CHO_TRA_LOI: 'Chờ trả lời', CHAP_THUAN: 'Chấp thuận', CHAP_THUAN_CO_Y_KIEN: 'Chấp thuận có ý kiến', KHONG_CHAP_THUAN: 'Không chấp thuận', TRINH_LAI: 'Yêu cầu trình lại', HUY: 'Đã hủy',
};
export const SUBMITTAL_STATUS_TONE: Record<string, Tone> = { NHAP: 'nhap', CHO_TRA_LOI: 'cho', CHAP_THUAN: 'dat', CHAP_THUAN_CO_Y_KIEN: 'dat', KHONG_CHAP_THUAN: 'loi', TRINH_LAI: 'loi', HUY: 'nhap' };
export const SUBMITTAL_RESULT_LABELS: Record<string, string> = { CHAP_THUAN: 'Chấp thuận', CHAP_THUAN_CO_Y_KIEN: 'Chấp thuận có ý kiến', KHONG_CHAP_THUAN: 'Không chấp thuận', TRINH_LAI: 'Yêu cầu trình lại' };

export interface SubmittalHeader extends Due {
  id: string;
  projectId: string;
  so: string;
  loai: string;
  tieuDe: string;
  nguoiNhan: string;
  hangMucId: string | null;
  trangThai: string;
  soVong: number;
  nguoiLapId: string | null;
  lapLuc: string;
  hanTraLoi: string | null;
}
export interface SubmittalRound {
  id: string;
  vong: number;
  noiDung: string;
  hanTraLoi: string;
  nguoiTrinhId: string | null;
  nguoiTrinh: string | null;
  trinhLuc: string;
  ketQua: string | null;
  yKien: string | null;
  nguoiTraLoi: string | null;
  nguoiGhiNhan: string | null;
  traLoiLuc: string | null;
}
export interface Submittal extends SubmittalHeader {
  nguoiLap: string | null;
  lyDoHuy: string | null;
  duocTrinhLai: boolean;
  vong: SubmittalRound[];
  lichSu: HistoryRow[];
}

export interface SubmittalDraftForm {
  loai: string;
  tieuDe: string;
  nguoiNhan: string;
  hangMucId: string;
}
export const EMPTY_SUBMITTAL_FORM: SubmittalDraftForm = { loai: '', tieuDe: '', nguoiNhan: '', hangMucId: '' };
export const submittalToForm = (s: SubmittalHeader): SubmittalDraftForm => ({ loai: s.loai, tieuDe: s.tieuDe, nguoiNhan: s.nguoiNhan, hangMucId: s.hangMucId ?? '' });

export function toSubmittalPayload(form: SubmittalDraftForm) {
  if (!form.loai) throw new Error('Cần chọn loại đề trình.');
  if (!form.tieuDe.trim()) throw new Error('Cần ghi tiêu đề đề trình.');
  if (!form.nguoiNhan.trim()) throw new Error('Cần ghi người nhận (tư vấn giám sát, chủ đầu tư…).');
  return { loai: form.loai, tieuDe: form.tieuDe.trim(), nguoiNhan: form.nguoiNhan.trim(), hangMucId: form.hangMucId || null };
}

export interface RoundForm {
  noiDung: string;
  hanTraLoi: string;
}
export const EMPTY_ROUND_FORM: RoundForm = { noiDung: '', hanTraLoi: '' };

/** Trình hoặc trình lại một vòng: phải có nội dung và hạn trả lời. Hạn không trước hôm nay do máy chủ kiểm tra. */
export function toRoundPayload(form: RoundForm, what = 'nội dung trình') {
  if (!form.noiDung.trim()) throw new Error(`Cần ghi ${what}.`);
  if (!form.hanTraLoi) throw new Error('Cần chọn hạn trả lời.');
  return { noiDung: form.noiDung.trim(), hanTraLoi: form.hanTraLoi };
}

export interface RespondForm {
  ketQua: string;
  yKien: string;
  nguoiTraLoi: string;
}
export const EMPTY_RESPOND_FORM: RespondForm = { ketQua: '', yKien: '', nguoiTraLoi: '' };

/** Ghi nhận trả lời một vòng trình. `selfRecorded`: người ghi nhận chính là người trình vòng này thì phải ghi tên người trả lời. */
export function toRespondPayload(form: RespondForm, selfRecorded: boolean) {
  if (!form.ketQua) throw new Error('Cần chọn kết quả trả lời.');
  if (form.ketQua !== 'CHAP_THUAN' && !form.yKien.trim()) throw new Error('Kết quả không phải "chấp thuận" thì cần ghi ý kiến.');
  if (selfRecorded && !form.nguoiTraLoi.trim()) throw new Error('Bạn là người trình: cần ghi tên người trả lời của bên nhận.');
  return { ketQua: form.ketQua, yKien: form.yKien.trim() || null, nguoiTraLoi: form.nguoiTraLoi.trim() || null };
}

// ----- Hỏi đáp kỹ thuật

export const RFI_STATUS_LABELS: Record<string, string> = { CHO_TRA_LOI: 'Chờ trả lời', DA_TRA_LOI: 'Đã trả lời', DONG: 'Đã đóng', HUY: 'Đã hủy' };
export const RFI_STATUS_TONE: Record<string, Tone> = { CHO_TRA_LOI: 'cho', DA_TRA_LOI: 'tin', DONG: 'dat', HUY: 'nhap' };

export interface RfiHeader extends Due {
  id: string;
  projectId: string;
  so: string;
  tieuDe: string;
  banVe: string | null;
  viTri: string | null;
  hangMucId: string | null;
  nguoiTraLoi: string;
  hanTraLoi: string;
  trangThai: string;
  anhHuongChiPhi: boolean | null;
  anhHuongTienDo: boolean | null;
  ghiChuAnhHuong: string | null;
  nguoiHoiId: string | null;
  lapLuc: string;
}
export interface Rfi extends RfiHeader {
  nguoiHoi: string | null;
  nguoiDong: string | null;
  dongLuc: string | null;
  lyDoHuy: string | null;
  luot: { id: string; loai: 'HOI' | 'TRA_LOI'; noiDung: string; nguoiTraLoi: string | null; nguoiGhi: string | null; luc: string }[];
  lichSu: HistoryRow[];
}

/** Ảnh hưởng chi phí, tiến độ: có, không, hoặc chưa đánh giá. */
export const impactText = (value: boolean | null) => (value === null ? 'chưa đánh giá' : value ? 'có' : 'không');
export type ImpactChoice = '' | 'CO' | 'KHONG';
/** Ô chọn → giá trị gửi: để trống là KHÔNG gửi (giữ đánh giá đang có ở máy chủ). */
const impactValue = (choice: ImpactChoice): { value?: boolean } => (choice === '' ? {} : { value: choice === 'CO' });

export interface RfiForm {
  tieuDe: string;
  cauHoi: string;
  banVe: string;
  viTri: string;
  hangMucId: string;
  nguoiTraLoi: string;
  hanTraLoi: string;
}
export const EMPTY_RFI_FORM: RfiForm = { tieuDe: '', cauHoi: '', banVe: '', viTri: '', hangMucId: '', nguoiTraLoi: '', hanTraLoi: '' };

export function toRfiPayload(form: RfiForm) {
  if (!form.tieuDe.trim()) throw new Error('Cần ghi tiêu đề câu hỏi.');
  if (!form.cauHoi.trim()) throw new Error('Cần ghi nội dung câu hỏi.');
  if (!form.nguoiTraLoi.trim()) throw new Error('Cần ghi người trả lời (tư vấn thiết kế, tư vấn giám sát…).');
  if (!form.hanTraLoi) throw new Error('Cần chọn hạn trả lời.');
  return { tieuDe: form.tieuDe.trim(), cauHoi: form.cauHoi.trim(), banVe: form.banVe.trim() || null, viTri: form.viTri.trim() || null, hangMucId: form.hangMucId || null, nguoiTraLoi: form.nguoiTraLoi.trim(), hanTraLoi: form.hanTraLoi };
}

export interface ImpactForm {
  anhHuongChiPhi: ImpactChoice;
  anhHuongTienDo: ImpactChoice;
  ghiChuAnhHuong: string;
}
export const EMPTY_IMPACT_FORM: ImpactForm = { anhHuongChiPhi: '', anhHuongTienDo: '', ghiChuAnhHuong: '' };

/** Phần ảnh hưởng gửi kèm khi trả lời hoặc khi đóng: chỉ gửi những gì người dùng có chọn, có ghi. */
export function toImpactPayload(form: ImpactForm) {
  const cost = impactValue(form.anhHuongChiPhi);
  const schedule = impactValue(form.anhHuongTienDo);
  return {
    ...('value' in cost ? { anhHuongChiPhi: cost.value } : {}),
    ...('value' in schedule ? { anhHuongTienDo: schedule.value } : {}),
    ...(form.ghiChuAnhHuong.trim() ? { ghiChuAnhHuong: form.ghiChuAnhHuong.trim() } : {}),
  };
}

export interface AnswerForm extends ImpactForm {
  noiDung: string;
  nguoiTraLoi: string;
}
export const EMPTY_ANSWER_FORM: AnswerForm = { noiDung: '', nguoiTraLoi: '', ...EMPTY_IMPACT_FORM };

/** Ghi nhận câu trả lời. `selfRecorded`: người ghi nhận chính là người hỏi thì phải ghi tên người trả lời. */
export function toAnswerPayload(form: AnswerForm, selfRecorded: boolean) {
  if (!form.noiDung.trim()) throw new Error('Cần ghi nội dung trả lời.');
  if (selfRecorded && !form.nguoiTraLoi.trim()) throw new Error('Bạn là người hỏi: cần ghi tên người trả lời.');
  return { noiDung: form.noiDung.trim(), nguoiTraLoi: form.nguoiTraLoi.trim() || null, ...toImpactPayload(form) };
}

// ----- Tồn tại hiện trường

export const ISSUE_KIND_LABELS: Record<string, string> = { CHAT_LUONG: 'Chất lượng', AN_TOAN: 'An toàn', MOI_TRUONG: 'Môi trường', KHAC: 'Khác' };
/** AI-3b: nhóm nhãn gợi ý từ ảnh → loại tồn tại (vệ sinh thuộc loại Môi trường). */
export const ISSUE_KIND_OF_LABEL_GROUP: Record<string, string> = { AN_TOAN: 'AN_TOAN', CHAT_LUONG: 'CHAT_LUONG', VE_SINH: 'MOI_TRUONG' };
export const ISSUE_SEVERITY_LABELS: Record<string, string> = { NHE: 'Nhẹ', TRUNG_BINH: 'Trung bình', NGHIEM_TRONG: 'Nghiêm trọng' };
export const ISSUE_SEVERITY_TONE: Record<string, Tone> = { NHE: 'nhap', TRUNG_BINH: 'cho', NGHIEM_TRONG: 'loi' };
export const ISSUE_STATUS_LABELS: Record<string, string> = { MO: 'Chưa sửa', DA_SUA: 'Đã sửa, chờ kiểm tra', DONG: 'Đã đóng', HUY: 'Đã hủy' };
export const ISSUE_STATUS_TONE: Record<string, Tone> = { MO: 'loi', DA_SUA: 'cho', DONG: 'dat', HUY: 'nhap' };

export interface IssueHeader extends Due {
  id: string;
  projectId: string;
  so: string;
  loai: string;
  mucDo: string;
  tieuDe: string;
  viTri: string;
  hangMucId: string | null;
  nguoiChiuTrachNhiem: string;
  hanSua: string;
  trangThai: string;
  soLanTraLai: number;
  nguoiMoId: string | null;
  moLuc: string;
  /** M31-7: tồn tại đã nâng thành NCR thì có số NCR. Danh sách và chi tiết cùng dạng { id, so }. */
  ncr?: { id: string; so: string } | null;
}
export interface Issue extends IssueHeader {
  moTa: string | null;
  nguoiMo: string | null;
  ghiChuSua: string | null;
  nguoiSua: string | null;
  suaLuc: string | null;
  lyDoTraLai: string | null;
  ghiChuDong: string | null;
  nguoiDong: string | null;
  dongLuc: string | null;
  lyDoHuy: string | null;
  soAnh: number;
  soAnhSauSua: number;
  nguoiMoKhongTuDong: boolean;
  lichSu: HistoryRow[];
}

export interface IssueForm {
  loai: string;
  mucDo: string;
  tieuDe: string;
  moTa: string;
  viTri: string;
  hangMucId: string;
  nguoiChiuTrachNhiem: string;
  hanSua: string;
}
export const EMPTY_ISSUE_FORM: IssueForm = { loai: '', mucDo: '', tieuDe: '', moTa: '', viTri: '', hangMucId: '', nguoiChiuTrachNhiem: '', hanSua: '' };
const day = (value: string | null | undefined) => (value ? value.slice(0, 10) : '');
export const issueToForm = (i: Issue): IssueForm => ({ loai: i.loai, mucDo: i.mucDo, tieuDe: i.tieuDe, moTa: i.moTa ?? '', viTri: i.viTri, hangMucId: i.hangMucId ?? '', nguoiChiuTrachNhiem: i.nguoiChiuTrachNhiem, hanSua: day(i.hanSua) });

export function toIssuePayload(form: IssueForm) {
  if (!form.loai) throw new Error('Cần chọn loại tồn tại.');
  if (!form.mucDo) throw new Error('Cần chọn mức độ.');
  if (!form.tieuDe.trim()) throw new Error('Cần ghi tiêu đề tồn tại.');
  if (!form.viTri.trim()) throw new Error('Cần ghi vị trí.');
  if (!form.nguoiChiuTrachNhiem.trim()) throw new Error('Cần ghi người hoặc đơn vị chịu trách nhiệm sửa.');
  if (!form.hanSua) throw new Error('Cần chọn hạn sửa.');
  return {
    loai: form.loai, mucDo: form.mucDo, tieuDe: form.tieuDe.trim(), moTa: form.moTa.trim() || null, viTri: form.viTri.trim(), hangMucId: form.hangMucId || null,
    nguoiChiuTrachNhiem: form.nguoiChiuTrachNhiem.trim(), hanSua: form.hanSua,
  };
}

/** Lý do bắt buộc (hủy, trả lại). */
export function requiredReason(text: string, what = 'lý do') {
  if (!text.trim()) throw new Error(`Cần ghi ${what}.`);
  return { lyDo: text.trim() };
}
