// M19-11 (docs/52 mục 3.6, 3.7, 4.7, 4.9, 6.6): kiểu dữ liệu và hàm thuần của màn hình năng lực và đào tạo — khung năng lực, yêu cầu
// theo chức danh, khoảng thiếu, khóa đào tạo, kế hoạch năm (kế hoạch – thực hiện theo quý), buổi đào tạo, điểm danh, kết quả.
// Quyền ở đây chỉ để ẩn bớt nút; máy chủ (competency.controller.ts, training.controller.ts) quyết định.
import { canDo, type Me } from '../components/common';
import { parseMoneyInput } from '../payments/model';

export type CompetencyGroup = 'CHUYEN_MON' | 'QUAN_LY' | 'AN_TOAN' | 'PHAN_MEM' | 'KHAC';
export type RequirementKind = 'NANG_LUC' | 'CHUNG_CHI' | 'KINH_NGHIEM' | 'CONG_TRINH';
export type PlanStatus = 'DU_KIEN' | 'DA_DUYET' | 'HUY';
export type TrainingResult = 'DAT' | 'KHONG_DAT' | 'CHUA_CO';

export const COMPETENCY_GROUP_LABELS: Record<CompetencyGroup, string> = { CHUYEN_MON: 'Chuyên môn', QUAN_LY: 'Quản lý', AN_TOAN: 'An toàn', PHAN_MEM: 'Phần mềm', KHAC: 'Khác' };
export const REQUIREMENT_KIND_LABELS: Record<RequirementKind, string> = { NANG_LUC: 'Năng lực', CHUNG_CHI: 'Chứng chỉ bắt buộc', KINH_NGHIEM: 'Kinh nghiệm', CONG_TRINH: 'Công trình tương tự' };
export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = { DU_KIEN: 'Dự kiến', DA_DUYET: 'Đã duyệt', HUY: 'Hủy' };
export const RESULT_LABELS: Record<TrainingResult, string> = { DAT: 'Đạt', KHONG_DAT: 'Không đạt', CHUA_CO: 'Chưa có kết quả' };
export const CAPABILITY_GRADES = ['I', 'II', 'III'] as const;
export const WORK_GRADES = ['DAC_BIET', 'I', 'II', 'III', 'IV'] as const;
export const WORK_GRADE_LABELS: Record<string, string> = { DAC_BIET: 'Đặc biệt', I: 'Cấp I', II: 'Cấp II', III: 'Cấp III', IV: 'Cấp IV' };

export interface Competency { id: string; ma: string; ten: string; nhom: CompetencyGroup; soCap: number; moTaCap: string[]; dangDung: boolean }

export interface Requirement {
  id?: string;
  loai: RequirementKind;
  nangLucId: string | null;
  tenNangLuc?: string | null;
  capToiThieu: number | null;
  loaiChungChi: string | null;
  tenLoaiChungChi?: string | null;
  hangToiThieu: string | null;
  soThangToiThieu: number | null;
  loaiCongTrinh: string | null;
  capCongTrinh: string | null;
  soCongTrinhToiThieu: number | null;
  ghiChu: string | null;
}

export interface RequirementsView { chucDanh: { id: string; ma: string; ten: string }; ghiChu: string; yeuCau: Requirement[] }

export interface GapRow { yeuCauId: string; loai: RequirementKind; canCo: string; nangLucId: string | null; soNguoiThieu: number }
export interface GapPerson { nhanVienId: string; ma: string; hoTen: string; donViId: string | null; chucDanhId: string | null; thieu: { yeuCauId: string; loai: RequirementKind; canCo: string; hienCo?: string | null; moTa: string; nangLucId: string | null }[] }
export interface GapTable { ngay: string; soNguoi: number; soNguoiDu: number; theoYeuCau: GapRow[]; nguoi: GapPerson[] }

export interface Course {
  id: string; ma: string; ten: string; loai: string; loaiChungChi: string | null; loaiMay: string | null; soThangHieuLuc: number | null; thoiLuongGio: number | null; dangDung: boolean;
  nangLuc: { nangLucId: string; ma: string; ten: string; cap: number }[];
}

export interface PlanLine {
  id: string; nam: number; khoa: { id: string; ma: string; ten: string }; chucDanhId: string | null; donViId: string | null; nhanVienIds: string[];
  soNguoiDuKien: number; quyDuKien: number; kinhPhiDuKien: string; trangThai: PlanStatus; ghiChu: string | null;
}
export interface PlanReportLine extends PlanLine { soBuoi: number; soNguoiDaHoc: number; kinhPhiThucTe: string }
export interface QuarterRow { quy: number; soNguoiDuKien: number; soNguoiDaHoc: number; kinhPhiDuKien: string; kinhPhiThucTe: string }
export interface PlanReport { nam: number; theoQuy: QuarterRow[]; ngoaiKeHoach: { soBuoi: number; soNguoiDaHoc: number; kinhPhiThucTe: string }; theoDong: PlanReportLine[] }

export interface SessionSummary {
  id: string; khoa: { id: string; ma: string; ten: string }; keHoachId: string | null; tu: string; den: string; ngay: string | null; diaDiem: string | null; duAnId: string | null;
  giangVienNhanVienId: string | null; giangVien: string | null; donViToChucId: string | null; chiPhiThucTe: string; ghiChu: string | null; soNguoiHoc?: number;
}
export interface Learner {
  id: string; nhanVienId: string | null; congNhanId: string | null; ma: string | null; hoTen: string | null; coMat: boolean; ketQua: TrainingResult; diem: number | null;
  chungChiId: string | null; nguoiXacNhanId: string | null; xacNhanLuc: string | null;
}
export interface SessionFile { id: string; nhom: 'TAI_LIEU' | 'DANH_SACH_KY'; tenTep: string; kichThuoc?: number }
export interface SessionDetail extends SessionSummary { nguoiHoc: Learner[]; tep: SessionFile[] }
export interface LearnerSuggestion { keHoachId: string | null; nguoiHoc: { nhanVienId: string; ma: string; hoTen: string; daCoTrongBuoi: boolean; theo: string[] }[]; ghiChu: string | null }

// ---------------------------------------------------------------- Quyền (chỉ để ẩn bớt nút)

function company(me: Me | null, permission: string): boolean {
  return me ? canDo(me, permission, null) : false;
}

export function trainingRights(me: Me | null) {
  const anyScope = (p: string) => (me ? canDo(me, p, 'BAT_KY') : false);
  return {
    /** Sửa khung năng lực, yêu cầu chức danh. */
    cauHinh: company(me, 'NHAN_SU_CAU_HINH'),
    /** Sửa khóa, kế hoạch năm; lập buổi ở mọi nơi. */
    daoTao: company(me, 'DAO_TAO_SUA'),
    /** Lập buổi ở ít nhất một dự án (chỉ huy trưởng) hoặc toàn công ty. */
    lapBuoi: anyScope('DAO_TAO_SUA'),
    xemKeHoach: company(me, 'DAO_TAO_SUA') || company(me, 'NHAN_SU_HO_SO_XEM'),
    xemKhoangThieu: company(me, 'NHAN_SU_HO_SO_XEM') || company(me, 'NHAN_SU_HO_SO_SUA') || company(me, 'NANG_LUC_DANH_GIA'),
    /** Vào mục menu: người cấu hình, người đào tạo (gồm chỉ huy trưởng), người xem hồ sơ, người đánh giá năng lực. */
    vao: Boolean(me && !me.taiKhoanNgoai) && (anyScope('DAO_TAO_SUA') || company(me, 'NHAN_SU_CAU_HINH') || company(me, 'NHAN_SU_HO_SO_XEM') || company(me, 'NHAN_SU_HO_SO_SUA') || company(me, 'NANG_LUC_DANH_GIA')),
  };
}

export const TRAINING_MENU_PERMISSIONS = ['DAO_TAO_SUA', 'NHAN_SU_CAU_HINH', 'NHAN_SU_HO_SO_XEM', 'NHAN_SU_HO_SO_SUA', 'NANG_LUC_DANH_GIA'];

/** Sửa được buổi này không: người đào tạo toàn công ty, hoặc người đào tạo của dự án nơi tổ chức buổi. */
export function canEditSession(me: Me | null, session: Pick<SessionSummary, 'duAnId'>): boolean {
  if (!me) return false;
  return canDo(me, 'DAO_TAO_SUA', null) || (session.duAnId !== null && canDo(me, 'DAO_TAO_SUA', session.duAnId));
}

// ---------------------------------------------------------------- Thẻ

export const TRAINING_TABS = [
  { id: 'khung', label: 'Khung năng lực' },
  { id: 'yeu-cau', label: 'Yêu cầu chức danh' },
  { id: 'khoang-thieu', label: 'Khoảng thiếu' },
  { id: 'khoa', label: 'Khóa đào tạo' },
  { id: 'ke-hoach', label: 'Kế hoạch năm' },
  { id: 'buoi', label: 'Buổi đào tạo' },
] as const;
export type TrainingTab = (typeof TRAINING_TABS)[number]['id'];
export const isTrainingTab = (v: string | undefined): v is TrainingTab => TRAINING_TABS.some((t) => t.id === v);

/** Thẻ người này thấy (thẻ không có quyền xem thì ẩn: máy chủ cũng từ chối). */
export function visibleTrainingTabs(rights: ReturnType<typeof trainingRights>): TrainingTab[] {
  return TRAINING_TABS.map((t) => t.id).filter((id) => (id === 'khoang-thieu' ? rights.xemKhoangThieu : id === 'ke-hoach' ? rights.xemKeHoach : true));
}

// ---------------------------------------------------------------- Chữ hiển thị

/** Một dòng yêu cầu viết thành chữ. */
export function requirementText(r: Requirement, competencies: readonly Competency[] = [], certTypes: readonly { ma: string; ten: string }[] = []): string {
  if (r.loai === 'NANG_LUC') {
    const name = r.tenNangLuc ?? competencies.find((c) => c.id === r.nangLucId)?.ten ?? 'năng lực chưa chọn';
    return `${name} từ cấp ${r.capToiThieu ?? '?'}`;
  }
  if (r.loai === 'CHUNG_CHI') {
    const name = r.tenLoaiChungChi ?? certTypes.find((t) => t.ma === r.loaiChungChi)?.ten ?? r.loaiChungChi ?? 'chứng chỉ chưa chọn';
    return `${name}${r.hangToiThieu ? ` hạng ${r.hangToiThieu} trở lên` : ''} còn hạn`;
  }
  if (r.loai === 'KINH_NGHIEM') return `Kinh nghiệm từ ${r.soThangToiThieu ?? '?'} tháng`;
  return `${r.soCongTrinhToiThieu ?? 1} công trình${r.loaiCongTrinh ? ` loại ${r.loaiCongTrinh}` : ''}${r.capCongTrinh ? ` ${WORK_GRADE_LABELS[r.capCongTrinh] ?? r.capCongTrinh}` : ''} trở lên (đã xác nhận)`;
}

export const emptyRequirement = (loai: RequirementKind = 'NANG_LUC'): Requirement => ({
  loai, nangLucId: null, capToiThieu: loai === 'NANG_LUC' ? 1 : null, loaiChungChi: null, hangToiThieu: null, soThangToiThieu: loai === 'KINH_NGHIEM' ? 12 : null, loaiCongTrinh: null, capCongTrinh: null,
  soCongTrinhToiThieu: loai === 'CONG_TRINH' ? 1 : null, ghiChu: null,
});

/** Thân gửi PUT yêu cầu: chỉ gửi trường của đúng loại (máy chủ bỏ trường khác loại, nhưng gửi gọn để dễ đọc nhật ký). */
export function requirementBody(rows: readonly Requirement[]) {
  return {
    yeuCau: rows.map((r) => ({
      loai: r.loai,
      nangLucId: r.loai === 'NANG_LUC' ? r.nangLucId : null,
      capToiThieu: r.loai === 'NANG_LUC' ? r.capToiThieu : null,
      loaiChungChi: r.loai === 'CHUNG_CHI' ? r.loaiChungChi : null,
      hangToiThieu: r.loai === 'CHUNG_CHI' ? r.hangToiThieu : null,
      soThangToiThieu: r.loai === 'KINH_NGHIEM' ? r.soThangToiThieu : null,
      loaiCongTrinh: r.loai === 'CONG_TRINH' ? r.loaiCongTrinh?.trim() || null : null,
      capCongTrinh: r.loai === 'CONG_TRINH' ? r.capCongTrinh : null,
      soCongTrinhToiThieu: r.loai === 'CONG_TRINH' ? r.soCongTrinhToiThieu ?? 1 : null,
      ghiChu: r.ghiChu?.trim() || null,
    })),
  };
}

// ---------------------------------------------------------------- Khung năng lực

export interface CompetencyDraft { ma: string; ten: string; nhom: CompetencyGroup; soCap: number; moTaCap: string[]; dangDung: boolean }
export const competencyDraft = (c: Competency | null): CompetencyDraft =>
  c ? { ma: c.ma, ten: c.ten, nhom: c.nhom, soCap: c.soCap, moTaCap: Array.from({ length: c.soCap }, (_, i) => c.moTaCap[i] ?? ''), dangDung: c.dangDung } : { ma: '', ten: '', nhom: 'CHUYEN_MON', soCap: 4, moTaCap: ['', '', '', ''], dangDung: true };

/** Đổi số cấp thì giữ mô tả các cấp đã viết, thêm ô trống hoặc bỏ cấp thừa. */
export function resizeLevels(d: CompetencyDraft, soCap: number): CompetencyDraft {
  const n = Math.max(1, Math.min(10, Math.trunc(soCap) || 1));
  return { ...d, soCap: n, moTaCap: Array.from({ length: n }, (_, i) => d.moTaCap[i] ?? '') };
}

export function competencyBody(d: CompetencyDraft, isNew: boolean) {
  const base = { ten: d.ten.trim(), nhom: d.nhom, soCap: d.soCap, moTaCap: d.moTaCap.slice(0, d.soCap).map((x) => x.trim()) };
  return isNew ? { ma: d.ma.trim().toUpperCase(), ...base } : { ...base, dangDung: d.dangDung };
}

// ---------------------------------------------------------------- Khóa đào tạo

export interface CourseDraft { ma: string; ten: string; loai: string; nangLuc: { nangLucId: string; cap: number }[]; loaiChungChi: string; loaiMay: string; soThangHieuLuc: string; thoiLuongGio: string; dangDung: boolean }
export const courseDraft = (c: Course | null): CourseDraft =>
  c
    ? { ma: c.ma, ten: c.ten, loai: c.loai, nangLuc: c.nangLuc.map((x) => ({ nangLucId: x.nangLucId, cap: x.cap })), loaiChungChi: c.loaiChungChi ?? '', loaiMay: c.loaiMay ?? '', soThangHieuLuc: c.soThangHieuLuc?.toString() ?? '', thoiLuongGio: c.thoiLuongGio?.toString() ?? '', dangDung: c.dangDung }
    : { ma: '', ten: '', loai: 'NOI_BO', nangLuc: [], loaiChungChi: '', loaiMay: '', soThangHieuLuc: '', thoiLuongGio: '', dangDung: true };

function wholeNumber(text: string, field: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) throw new Error(`${field} phải là số nguyên không âm.`);
  return Number(t);
}

export function courseBody(d: CourseDraft, isNew: boolean) {
  const cert = d.loaiChungChi.trim() || null;
  const base = {
    ten: d.ten.trim(),
    loai: d.loai,
    nangLuc: d.nangLuc.filter((x) => x.nangLucId),
    loaiChungChi: cert,
    loaiMay: cert ? d.loaiMay.trim() || null : null,
    soThangHieuLuc: cert ? wholeNumber(d.soThangHieuLuc, 'Số tháng hiệu lực') : null,
    thoiLuongGio: wholeNumber(d.thoiLuongGio, 'Thời lượng'),
  };
  return isNew ? { ma: d.ma.trim().toUpperCase(), ...base } : { ...base, dangDung: d.dangDung };
}

// ---------------------------------------------------------------- Kế hoạch năm

export interface PlanDraft { khoaId: string; chucDanhId: string; donViId: string; nhanVienIds: string[]; soNguoiDuKien: string; quyDuKien: number; kinhPhiDuKien: string; trangThai: PlanStatus; ghiChu: string }
export const planDraft = (l: PlanLine | null): PlanDraft =>
  l
    ? { khoaId: l.khoa.id, chucDanhId: l.chucDanhId ?? '', donViId: l.donViId ?? '', nhanVienIds: [...l.nhanVienIds], soNguoiDuKien: String(l.soNguoiDuKien), quyDuKien: l.quyDuKien, kinhPhiDuKien: l.kinhPhiDuKien, trangThai: l.trangThai, ghiChu: l.ghiChu ?? '' }
    : { khoaId: '', chucDanhId: '', donViId: '', nhanVienIds: [], soNguoiDuKien: '', quyDuKien: 1, kinhPhiDuKien: '0', trangThai: 'DU_KIEN', ghiChu: '' };

/** Kinh phí là số nguyên đồng gửi dạng chuỗi (không qua số thực). */
export function planBody(d: PlanDraft, nam: number) {
  return {
    nam,
    khoaId: d.khoaId,
    chucDanhId: d.chucDanhId || null,
    donViId: d.donViId || null,
    nhanVienIds: d.nhanVienIds,
    soNguoiDuKien: wholeNumber(d.soNguoiDuKien, 'Số người dự kiến') ?? 0,
    quyDuKien: d.quyDuKien,
    kinhPhiDuKien: parseMoneyInput(d.kinhPhiDuKien || '0', 'Kinh phí dự kiến'),
    trangThai: d.trangThai,
    ghiChu: d.ghiChu.trim() || null,
  };
}

/** Tỷ lệ thực hiện dạng chữ "12/20 người"; dự kiến 0 thì chỉ ghi số đã học. */
export function doneText(done: number, planned: number): string {
  return planned > 0 ? `${done}/${planned} người` : `${done} người`;
}

/** Cộng chuỗi tiền bằng BigInt (không dùng số thực). */
export function sumMoneyText(values: readonly string[]): string {
  return values.reduce((s, v) => s + BigInt(v || '0'), 0n).toString();
}

// ---------------------------------------------------------------- Buổi đào tạo

export interface SessionDraft { khoaId: string; keHoachId: string; ngay: string; tuGio: string; denGio: string; diaDiem: string; duAnId: string; giangVien: string; chiPhiThucTe: string; ghiChu: string }
export const sessionDraft = (s: SessionSummary | null, today: string): SessionDraft =>
  s
    ? { khoaId: s.khoa.id, keHoachId: s.keHoachId ?? '', ngay: s.ngay ?? today, tuGio: vnClock(s.tu), denGio: vnClock(s.den), diaDiem: s.diaDiem ?? '', duAnId: s.duAnId ?? '', giangVien: s.giangVien ?? '', chiPhiThucTe: s.chiPhiThucTe, ghiChu: s.ghiChu ?? '' }
    : { khoaId: '', keHoachId: '', ngay: today, tuGio: '08:00', denGio: '11:30', diaDiem: '', duAnId: '', giangVien: '', chiPhiThucTe: '0', ghiChu: '' };

/** Giờ Việt Nam "HH:MM" của một thời điểm. */
export function vnClock(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3_600_000);
  return d.toISOString().slice(11, 16);
}

/** Ngày + giờ Việt Nam thành chuỗi thời điểm có múi giờ +07:00 (máy chủ nhận datetime có offset). */
export function vnInstant(day: string, clock: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Chọn ngày buổi đào tạo.');
  if (!/^\d{2}:\d{2}$/.test(clock)) throw new Error('Giờ phải dạng HH:MM.');
  return `${day}T${clock}:00+07:00`;
}

export function sessionBody(d: SessionDraft) {
  const tu = vnInstant(d.ngay, d.tuGio);
  const den = vnInstant(d.ngay, d.denGio);
  if (den <= tu) throw new Error('Giờ kết thúc phải sau giờ bắt đầu.');
  return {
    khoaId: d.khoaId,
    keHoachId: d.keHoachId || null,
    tu,
    den,
    diaDiem: d.diaDiem.trim() || null,
    duAnId: d.duAnId || null,
    giangVien: d.giangVien.trim() || null,
    chiPhiThucTe: parseMoneyInput(d.chiPhiThucTe || '0', 'Chi phí thực tế'),
    ghiChu: d.ghiChu.trim() || null,
  };
}

/** Người học đã được xác nhận ĐẠT thì khóa (đã sinh chứng chỉ, đánh giá). */
export const isLocked = (l: Pick<Learner, 'ketQua' | 'xacNhanLuc'>) => l.ketQua === 'DAT' && l.xacNhanLuc !== null;

/**
 * Điểm danh: gửi có mặt/vắng của người chưa khóa, giữ nguyên kết quả đang có (chưa xác nhận đạt). Chỉ gửi dòng đổi so với máy chủ.
 * Người vắng mà đang ghi "Đạt" (chưa xác nhận) thì đổi về "Chưa có" vì máy chủ không cho đạt khi vắng.
 */
export function attendancePayload(learners: readonly Learner[], present: Readonly<Record<string, boolean>>) {
  return learners
    .filter((l) => !isLocked(l) && present[l.id] !== undefined && present[l.id] !== l.coMat)
    .map((l) => {
      const coMat = present[l.id]!;
      const ketQua: TrainingResult = !coMat && l.ketQua === 'DAT' ? 'CHUA_CO' : l.ketQua;
      return { nguoiHocId: l.id, coMat, ketQua, diem: l.diem };
    });
}

export interface ResultMark { ketQua: TrainingResult; diem: string }

/** Kết quả: chỉ gửi dòng chưa khóa; điểm 0–100 số nguyên hoặc trống; đạt mà vắng thì báo lỗi trước khi gửi. */
export function resultPayload(learners: readonly Learner[], marks: Readonly<Record<string, ResultMark>>) {
  const problems: string[] = [];
  const rows: { nguoiHocId: string; coMat: boolean; ketQua: TrainingResult; diem: number | null }[] = [];
  for (const l of learners) {
    const m = marks[l.id];
    if (!m || isLocked(l)) continue;
    const name = l.hoTen ?? l.ma ?? 'Người học';
    let diem: number | null = null;
    if (m.diem.trim()) {
      if (!/^\d+$/.test(m.diem.trim()) || Number(m.diem) > 100) problems.push(`${name}: điểm là số nguyên từ 0 đến 100.`);
      else diem = Number(m.diem);
    }
    if (m.ketQua === 'DAT' && !l.coMat) problems.push(`${name}: vắng mặt thì không ghi đạt được.`);
    // Dòng đã xác nhận không đạt mà không đổi thì không gửi lại; dòng chưa xác nhận thì gửi để xác nhận.
    if (m.ketQua === l.ketQua && diem === l.diem && (l.xacNhanLuc !== null || m.ketQua === 'CHUA_CO')) continue;
    rows.push({ nguoiHocId: l.id, coMat: l.coMat, ketQua: m.ketQua, diem });
  }
  return { rows, problems };
}

/** Chữ "cần có" của một dòng bảng thiếu theo yêu cầu: dòng năng lực ghép tên năng lực (máy chủ chỉ ghi "cấp n"). */
export function gapNeedText(r: Pick<GapRow, 'loai' | 'canCo' | 'nangLucId'>, competencies: readonly Pick<Competency, 'id' | 'ten'>[]): string {
  if (r.loai === 'NANG_LUC' && r.nangLucId) return `${competencies.find((c) => c.id === r.nangLucId)?.ten ?? 'Năng lực'} ${r.canCo}`;
  return r.canCo;
}

export function presentCount(learners: readonly Pick<Learner, 'coMat'>[]): number {
  return learners.filter((l) => l.coMat).length;
}

/** Chữ "theo" của gợi ý người học. */
export const SUGGEST_REASON_LABELS: Record<string, string> = { DANH_SACH: 'danh sách', CHUC_DANH: 'chức danh', DON_VI: 'đơn vị' };
