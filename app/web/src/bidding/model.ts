// M17-4 (docs/51 mục M17.6; BID-01, BID-03): kiểu dữ liệu và hàm thuần của mục menu "Đấu thầu" — danh sách cơ hội (ô số, hạn nộp tô màu,
// cột theo trạng thái) và chi tiết cơ hội. Giao diện không tự quyết quyền, không tự tính tiền: số tiền là chuỗi số nguyên đồng do máy chủ trả,
// cảnh báo khi trình quyết định tham gia do máy chủ tính (bid-calc.ts → decisionWarnings). PL-13, PL-42, PL-56 (đề xuất, CHUA-DOI-CHIEU)
// chỉ cảnh báo, không chặn.
import type { Tone } from '../components/ui';
import { parseMoneyInput } from '../payments/model';

export type BidStatus = 'THEO_DOI' | 'CHO_QUYET_DINH' | 'THAM_GIA' | 'KHONG_THAM_GIA' | 'DA_NOP' | 'TRUNG' | 'TRUOT' | 'HUY';
export const BID_STATUSES: BidStatus[] = ['THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA', 'DA_NOP', 'TRUNG', 'TRUOT', 'KHONG_THAM_GIA', 'HUY'];

export const BID_STATUS: Record<BidStatus, { text: string; tone: Tone }> = {
  THEO_DOI: { text: 'Đang theo dõi', tone: 'tin' },
  CHO_QUYET_DINH: { text: 'Chờ quyết định tham gia', tone: 'cho' },
  THAM_GIA: { text: 'Tham gia', tone: 'tin' },
  DA_NOP: { text: 'Đã nộp', tone: 'cho' },
  TRUNG: { text: 'Trúng thầu', tone: 'dat' },
  TRUOT: { text: 'Trượt thầu', tone: 'loi' },
  KHONG_THAM_GIA: { text: 'Không tham gia', tone: 'nhap' },
  HUY: { text: 'Hủy', tone: 'nhap' },
};
export const bidStatusText = (s: string) => BID_STATUS[s as BidStatus]?.text ?? s;
export const bidStatusTone = (s: string): Tone => BID_STATUS[s as BidStatus]?.tone ?? 'nhap';

/** Chưa nộp, chưa kết thúc: còn hạn nộp để nhắc (khớp OPEN_BEFORE_SUBMIT ở máy chủ). */
export const OPEN_BEFORE_SUBMIT: BidStatus[] = ['THEO_DOI', 'CHO_QUYET_DINH', 'THAM_GIA'];

/** Dạng xem danh sách cơ hội: bảng (mặc định) hoặc cột theo trạng thái (máy tính). */
export type BidListView = 'bang' | 'cot';

/** Quyền để hiện mục menu "Đấu thầu" (docs/51 mục M17.5). */
export const BID_MENU_PERMISSIONS = ['DAU_THAU_XEM', 'DAU_THAU_SUA'];

export interface PartnerRef {
  id: string;
  ten: string | null;
}

export interface BidSummary {
  id: string;
  ma: string;
  tenGoiThau: string;
  tenDuAn: string | null;
  benMoiThau: PartnerRef | null;
  nguonVon: string | null;
  giaGoiThau: string | null;
  hanNop: string;
  ngayDongThau: string;
  trangThai: BidStatus;
  tenTrangThai: string;
  giaTrung: string | null;
  ngayQuyetDinh?: string | null;
  duAnId: string | null;
}

export interface Requirements {
  hopDongTuongTu: { loaiCongTrinh: string[]; soLuong: number; giaTriToiThieu?: string | null; theoGiaTri: 'PHAN_368' | 'HOP_DONG'; soNam?: number | null } | null;
  doanhThuBinhQuan?: string | null;
  soNamDoanhThu?: number | null;
  chungChi: string[];
  nhanSu: { vaiTro: string; soLuong: number }[];
  thietBi: { loai: string; soLuong: number }[];
  ghiChu?: string | null;
}

export interface BidWarning {
  ma: string;
  noiDung: string;
}

export interface BidFile {
  id?: string;
  tenTep: string;
  kichThuoc: number;
  sha256: string;
}

export interface BidDetail extends BidSummary {
  nguonTin: string | null;
  hinhThucLuaChon: string | null;
  loaiHopDong: string | null;
  ngayPhatHanh: string | null;
  moThauLuc: string | null;
  hieuLucHoSoNgay: number | null;
  baoDamDuThau: string | null;
  baoDamHieuLucNgay: number | null;
  baoLanhPhaiConHanToi: string | null;
  yeuCau: Requirements;
  lienDanh: { doiTacId: string; tyLePhanVan: number; vaiTro: 'DUNG_DAU' | 'THANH_VIEN'; tenDoiTac: string | null }[];
  nguoiPhuTrachId: string | null;
  ghiChuTrinh: string | null;
  lyDoDong: string | null;
  ketQua: { ngayQuyetDinh: string | null; giaTrung: string | null; nhomLyDo: string | null; ghiChu: string | null; nhaThauTrung: string | null; giaNhaThauTrung: string | null } | null;
  phienDuyet: { id: string; round: number; status: string; currentLevel: number | null } | null;
  baoLanh: { id: string; soThu: string; nganHang: { id: string; name: string }; giaTri: string; ngayPhatHanh: string; ngayHetHan: string; trangThai: string; conHieuLuc: boolean; duAnId: string | null }[];
  lamRo: { id: string; ngay: string; chieu: 'BEN_MOI_HOI' | '368_HOI'; noiDung: string; traLoi: string | null; traLoiLuc: string | null; han: string | null; tep: BidFile[] }[];
  hoSoNop: { id: string; nopLuc: string; giaDuThau: string; giamGia: string | null; giaSauGiam: string; phuongAn: string | null; giaDuThauId: string | null; bienNhan: string | null; tep: BidFile; luuLuc: string }[];
  chuyenDuAn: { duAnId: string; luc: string | null; nguoiId: string | null } | null;
  /** M32-11: kế hoạch năm của gói thầu dự kiến trúng (đồng, sau thuế). */
  keHoachNam?: { nam: number; sanLuong: string | null; nghiemThu: string | null } | null;
  /** Chỉ có trong kết quả lệnh trình quyết định tham gia. */
  canhBao?: BidWarning[];
}

export interface CapabilityCheck {
  loc: {
    moTaTieuChi: string;
    congTrinh: { id: string; ma: string; ten: string; loaiCongTrinh: string | null; namHoanThanh: number | null; giaTriHopDong: string | null; giaTriPhan368: string | null }[];
    congTrinhKhongDat: { id: string; ma: string; ten: string; lyDo: string[] | string }[];
    chungChi: { conHan: CertRef[]; canThay: CertRef[] };
    nhanSu: { conHan: PersonRef[]; canThay: PersonRef[] };
    thietBi: { conHan: MachineRef[]; canThay: MachineRef[] };
  };
  canhBao: BidWarning[];
}
interface CertRef {
  id: string;
  loai: string;
  so: string;
  hang: string | null;
  ngayHetHan: string | null;
}
interface PersonRef {
  ten: string;
  vaiTro: string | null;
  hetHan: string | null;
}
interface MachineRef {
  id: string;
  ma: string;
  ten: string;
  hetHanKiemDinh: string | null;
}

export interface BidConfig {
  mocNhacHanNop: number[];
  lyDoTruot: { ma: string; ten: string }[];
}

// ---------------------------------------------------------------- Ngày, hạn nộp

const DAY_MS = 86_400_000;

/** Ngày hôm nay theo giờ Việt Nam (yyyy-mm-dd). */
export function vietnamToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Số ngày từ `from` tới `to` (chuỗi ngày yyyy-mm-dd, chỉ lấy 10 ký tự đầu); âm khi `to` đã qua. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
}

/**
 * Tô màu hạn nộp (docs/51 mục M17.6 "bảng có hạn nộp tô màu"): chỉ với cơ hội còn chưa nộp. Đã qua ngày đóng thầu hoặc còn ≤ 3 ngày → đỏ;
 * còn ≤ 7 ngày (mốc nhắc lớn nhất mặc định) → vàng; còn lại không tô.
 */
export function deadlineInfo(o: Pick<BidSummary, 'ngayDongThau' | 'trangThai'>, today: string): { tone: Tone | null; text: string; days: number } {
  const days = daysBetween(today, o.ngayDongThau);
  if (!OPEN_BEFORE_SUBMIT.includes(o.trangThai)) return { tone: null, text: '', days };
  if (days < 0) return { tone: 'loi', text: `quá hạn ${-days} ngày`, days };
  if (days === 0) return { tone: 'loi', text: 'hôm nay', days };
  if (days <= 3) return { tone: 'loi', text: `còn ${days} ngày`, days };
  if (days <= 7) return { tone: 'cho', text: `còn ${days} ngày`, days };
  return { tone: null, text: `còn ${days} ngày`, days };
}

export interface BidKpis {
  dangTheoDoi: number;
  sapHanNop: number;
  choKetQua: number;
  /** Tỷ lệ trúng năm nay theo số gói (phần vạn); null khi năm nay chưa có kết quả nào. */
  tyLeTrungPhanVan: number | null;
  trung: number;
  coKetQua: number;
}

/**
 * Ô số đầu thẻ Cơ hội (docs/51 mục M17.6): đang theo dõi (chưa nộp, chưa kết thúc), sắp hạn nộp trong 7 ngày (chưa nộp, từ hôm nay tới 7
 * ngày nữa), đã nộp chờ kết quả, tỷ lệ trúng năm nay theo số gói = trúng / (trúng + trượt) có ngày quyết định trong năm nay.
 */
export function bidKpis(rows: readonly BidSummary[], today: string): BidKpis {
  const open = rows.filter((r) => OPEN_BEFORE_SUBMIT.includes(r.trangThai));
  const year = today.slice(0, 4);
  const decided = rows.filter((r) => (r.trangThai === 'TRUNG' || r.trangThai === 'TRUOT') && (r.ngayQuyetDinh ?? '').slice(0, 4) === year);
  const won = decided.filter((r) => r.trangThai === 'TRUNG').length;
  return {
    dangTheoDoi: open.length,
    sapHanNop: open.filter((r) => {
      const d = daysBetween(today, r.ngayDongThau);
      return d >= 0 && d <= 7;
    }).length,
    choKetQua: rows.filter((r) => r.trangThai === 'DA_NOP').length,
    tyLeTrungPhanVan: decided.length ? Math.round((won * 10_000) / decided.length) : null,
    trung: won,
    coKetQua: decided.length,
  };
}

/** Gom cơ hội theo trạng thái cho dạng cột (giữ thứ tự hạn nộp của máy chủ). */
export function bidsByStatus(rows: readonly BidSummary[]): Record<BidStatus, BidSummary[]> {
  const out = Object.fromEntries(BID_STATUSES.map((s) => [s, [] as BidSummary[]])) as Record<BidStatus, BidSummary[]>;
  for (const r of rows) (out[r.trangThai] ?? (out[r.trangThai] = [])).push(r);
  return out;
}

/** Lọc theo chữ (mã, tên gói thầu, tên dự án, bên mời thầu), không phân biệt hoa thường, dấu. */
export function filterBids(rows: readonly BidSummary[], text: string): BidSummary[] {
  const q = fold(text);
  if (!q) return [...rows];
  return rows.filter((r) => [r.ma, r.tenGoiThau, r.tenDuAn, r.benMoiThau?.ten].some((v) => v && fold(v).includes(q)));
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();

// ---------------------------------------------------------------- Chi tiết

/** Các nút được hiện theo trạng thái (chỉ để ẩn bớt nút; máy chủ kiểm lại bằng statusProblem). */
export function bidActions(status: BidStatus, can: { sua: boolean; chuyen: boolean; daChuyen: boolean }) {
  const final = status === 'KHONG_THAM_GIA' || status === 'TRUNG' || status === 'TRUOT' || status === 'HUY';
  return {
    sua: can.sua && !final && status !== 'CHO_QUYET_DINH',
    trinh: can.sua && status === 'THEO_DOI',
    khongThamGia: can.sua && (status === 'THEO_DOI' || status === 'CHO_QUYET_DINH'),
    huy: can.sua && !final,
    baoLanh: !(status === 'HUY' || status === 'KHONG_THAM_GIA' || status === 'TRUOT'),
    lamRo: can.sua && status !== 'HUY' && status !== 'KHONG_THAM_GIA',
    nop: can.sua && (status === 'THAM_GIA' || status === 'DA_NOP'),
    ketQua: can.sua && status === 'DA_NOP',
    chuyen: can.chuyen && status === 'TRUNG' && !can.daChuyen,
  };
}

/** Tóm tắt yêu cầu năng lực thành các dòng chữ (tên loại công trình, chứng chỉ lấy từ cấu hình nếu có). */
export function requirementLines(r: Requirements, names: { loaiCongTrinh?: (ma: string) => string; chungChi?: (ma: string) => string } = {}): string[] {
  const out: string[] = [];
  const h = r.hopDongTuongTu;
  if (h && h.soLuong > 0) {
    const types = h.loaiCongTrinh.length ? ` loại ${h.loaiCongTrinh.map((t) => names.loaiCongTrinh?.(t) ?? t).join(', ')}` : '';
    const value = h.giaTriToiThieu ? `, ${h.theoGiaTri === 'HOP_DONG' ? 'giá trị hợp đồng' : 'giá trị phần 368'} từ ${groupDigits(h.giaTriToiThieu)} đồng` : '';
    const years = h.soNam ? `, hoàn thành trong ${h.soNam} năm gần nhất` : '';
    out.push(`Hợp đồng tương tự: ${h.soLuong} hợp đồng${types}${value}${years}.`);
  }
  if (r.doanhThuBinhQuan) out.push(`Doanh thu bình quân${r.soNamDoanhThu ? ` ${r.soNamDoanhThu} năm` : ''}: từ ${groupDigits(r.doanhThuBinhQuan)} đồng.`);
  if (r.chungChi.length) out.push(`Chứng chỉ năng lực: ${r.chungChi.map((c) => names.chungChi?.(c) ?? c).join(', ')}.`);
  if (r.nhanSu.length) out.push(`Nhân sự: ${r.nhanSu.map((n) => `${n.soLuong} ${n.vaiTro}`).join('; ')}.`);
  if (r.thietBi.length) out.push(`Thiết bị: ${r.thietBi.map((t) => `${t.soLuong} ${t.loai}`).join('; ')}.`);
  if (r.ghiChu) out.push(r.ghiChu);
  return out;
}

const groupDigits = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

// ---------------------------------------------------------------- Biểu mẫu lập cơ hội

export interface OpportunityForm {
  ma: string;
  tenGoiThau: string;
  tenDuAn: string;
  benMoiThauId: string;
  nguonTin: string;
  hinhThucLuaChon: string;
  loaiHopDong: string;
  giaGoiThau: string;
  ngayPhatHanh: string;
  /** yyyy-mm-dd */
  hanNopNgay: string;
  /** hh:mm (giờ Việt Nam) */
  hanNopGio: string;
  hieuLucHoSoNgay: string;
  baoDamDuThau: string;
  baoDamHieuLucNgay: string;
  // Yêu cầu năng lực tóm tắt
  hdSoLuong: string;
  hdLoaiCongTrinh: string[];
  hdGiaTriToiThieu: string;
  hdTheoGiaTri: 'PHAN_368' | 'HOP_DONG';
  hdSoNam: string;
  chungChi: string[];
  ghiChuYeuCau: string;
}

export const EMPTY_OPPORTUNITY_FORM: OpportunityForm = {
  ma: '',
  tenGoiThau: '',
  tenDuAn: '',
  benMoiThauId: '',
  nguonTin: '',
  hinhThucLuaChon: '',
  loaiHopDong: '',
  giaGoiThau: '',
  ngayPhatHanh: '',
  hanNopNgay: '',
  hanNopGio: '09:00',
  hieuLucHoSoNgay: '',
  baoDamDuThau: '',
  baoDamHieuLucNgay: '',
  hdSoLuong: '',
  hdLoaiCongTrinh: [],
  hdGiaTriToiThieu: '',
  hdTheoGiaTri: 'PHAN_368',
  hdSoNam: '',
  chungChi: [],
  ghiChuYeuCau: '',
};

/** Ngày + giờ Việt Nam → thời điểm ISO (UTC). Hạn nộp nhập theo giờ Việt Nam, máy chủ lưu thời điểm. */
export function vietnamDateTimeToIso(date: string, time: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Phải ghi ngày hạn nộp.');
  const t = /^\d{2}:\d{2}$/.test(time) ? time : '00:00';
  return new Date(Date.parse(`${date}T${t}:00+07:00`)).toISOString();
}

/** Giờ Việt Nam của một thời điểm ISO: "dd/mm/yyyy hh:mm". */
export function formatVietnamDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const v = new Date(Date.parse(iso) + 7 * 3_600_000).toISOString();
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 16)}`;
}

const optText = (s: string) => (s.trim() === '' ? null : s.trim());
const optMoney = (s: string, name: string) => (s.trim() === '' ? null : parseMoneyInput(s, name));
function optInt(s: string, name: string, min: number, max: number): number | null {
  if (s.trim() === '') return null;
  const n = Number(s.trim());
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} phải là số nguyên từ ${min} đến ${max}.`);
  return n;
}

/** Biểu mẫu → nội dung gửi POST /dau-thau/co-hoi. Sai dạng thì ném lỗi tiếng Việt (hiện ngay cạnh nút lưu). */
export function opportunityPayload(f: OpportunityForm) {
  if (!f.ma.trim()) throw new Error('Phải ghi mã cơ hội.');
  if (!f.tenGoiThau.trim()) throw new Error('Phải ghi tên gói thầu.');
  const soLuong = optInt(f.hdSoLuong, 'Số hợp đồng tương tự', 0, 100);
  const hopDongTuongTu =
    soLuong === null && !f.hdLoaiCongTrinh.length && !f.hdGiaTriToiThieu.trim() && !f.hdSoNam.trim()
      ? null
      : {
          loaiCongTrinh: f.hdLoaiCongTrinh,
          soLuong: soLuong ?? 0,
          giaTriToiThieu: optMoney(f.hdGiaTriToiThieu, 'Giá trị tối thiểu của hợp đồng tương tự'),
          theoGiaTri: f.hdTheoGiaTri,
          soNam: optInt(f.hdSoNam, 'Số năm gần nhất', 1, 50),
        };
  return {
    ma: f.ma.trim(),
    tenGoiThau: f.tenGoiThau.trim(),
    tenDuAn: optText(f.tenDuAn),
    benMoiThauId: f.benMoiThauId || null,
    nguonTin: optText(f.nguonTin),
    hinhThucLuaChon: optText(f.hinhThucLuaChon),
    loaiHopDong: optText(f.loaiHopDong),
    giaGoiThau: optMoney(f.giaGoiThau, 'Giá gói thầu'),
    ngayPhatHanh: f.ngayPhatHanh || null,
    hanNop: vietnamDateTimeToIso(f.hanNopNgay, f.hanNopGio),
    hieuLucHoSoNgay: optInt(f.hieuLucHoSoNgay, 'Hiệu lực hồ sơ dự thầu (ngày)', 1, 1000),
    baoDamDuThau: optMoney(f.baoDamDuThau, 'Bảo đảm dự thầu'),
    baoDamHieuLucNgay: optInt(f.baoDamHieuLucNgay, 'Hiệu lực bảo đảm dự thầu (ngày)', 0, 1000),
    yeuCau: { hopDongTuongTu, doanhThuBinhQuan: null, soNamDoanhThu: null, chungChi: f.chungChi, nhanSu: [], thietBi: [], ghiChu: optText(f.ghiChuYeuCau) },
  };
}

/** Chi tiết → biểu mẫu sửa (giữ nguyên doanh thu, nhân sự, thiết bị đã khai; biểu mẫu chỉ sửa các ô trong đó). */
export function formOfDetail(d: BidDetail): OpportunityForm {
  const v = new Date(Date.parse(d.hanNop) + 7 * 3_600_000).toISOString();
  const h = d.yeuCau.hopDongTuongTu;
  return {
    ma: d.ma,
    tenGoiThau: d.tenGoiThau,
    tenDuAn: d.tenDuAn ?? '',
    benMoiThauId: d.benMoiThau?.id ?? '',
    nguonTin: d.nguonTin ?? '',
    hinhThucLuaChon: d.hinhThucLuaChon ?? '',
    loaiHopDong: d.loaiHopDong ?? '',
    giaGoiThau: d.giaGoiThau ?? '',
    ngayPhatHanh: d.ngayPhatHanh?.slice(0, 10) ?? '',
    hanNopNgay: v.slice(0, 10),
    hanNopGio: v.slice(11, 16),
    hieuLucHoSoNgay: d.hieuLucHoSoNgay?.toString() ?? '',
    baoDamDuThau: d.baoDamDuThau ?? '',
    baoDamHieuLucNgay: d.baoDamHieuLucNgay?.toString() ?? '',
    hdSoLuong: h ? String(h.soLuong) : '',
    hdLoaiCongTrinh: h?.loaiCongTrinh ?? [],
    hdGiaTriToiThieu: h?.giaTriToiThieu ?? '',
    hdTheoGiaTri: h?.theoGiaTri ?? 'PHAN_368',
    hdSoNam: h?.soNam?.toString() ?? '',
    chungChi: d.yeuCau.chungChi,
    ghiChuYeuCau: d.yeuCau.ghiChu ?? '',
  };
}

/** Nội dung sửa (PUT): như lập nhưng không gửi mã; giữ doanh thu, nhân sự, thiết bị đã khai. */
export function updatePayload(f: OpportunityForm, before: BidDetail) {
  const { ma: _ma, ...rest } = opportunityPayload(f);
  void _ma;
  return { ...rest, yeuCau: { ...rest.yeuCau, doanhThuBinhQuan: before.yeuCau.doanhThuBinhQuan ?? null, soNamDoanhThu: before.yeuCau.soNamDoanhThu ?? null, nhanSu: before.yeuCau.nhanSu, thietBi: before.yeuCau.thietBi } };
}

/** Đường dẫn mở từ dòng nhắc loại DAU_THAU: hạn nộp → cơ hội; hạn làm rõ → danh sách cơ hội; chứng chỉ doanh nghiệp → chưa có trang (M17-4c). */
export function bidReminderPath(id: string, khoa: string | undefined): string | null {
  const kind = (khoa ?? '').split(':')[1] ?? '';
  if (kind === 'han-nop') return `dau-thau/co-hoi/${id}`;
  if (kind === 'lam-ro') return 'dau-thau';
  // M17-4c: chứng chỉ năng lực doanh nghiệp (khóa `DAU_THAU:<mã chứng chỉ>:<mốc>`) — mở thẻ Chứng chỉ doanh nghiệp, đúng chứng chỉ.
  if (kind === id) return `ho-so-nang-luc/chung-chi/${id}`;
  return null;
}

// ---------------------------------------------------------------- M32-11: kế hoạch năm của gói thầu dự kiến trúng (docs/67 mục 6.11)

/** Trạng thái không ghi kế hoạch năm được (máy chủ cũng chặn). */
export const PLAN_CLOSED_STATUSES: readonly string[] = ['KHONG_THAM_GIA', 'TRUOT', 'HUY'];

/** Hiện khối "Kế hoạch năm" khi trạng thái thuộc danh sách dự kiến trúng (cấu hình báo cáo) hoặc đã có kế hoạch. */
export function showAnnualPlan(status: string, expected: readonly string[], hasPlan: boolean): boolean {
  return hasPlan || expected.includes(status);
}

export interface AnnualPlanForm {
  nam: string;
  sanLuong: string;
  nghiemThu: string;
}

/** Ô nhập → thân lệnh `PUT dau-thau/co-hoi/:id/ke-hoach-nam`. Năm trống = xóa kế hoạch; tiền trống = không ghi. Lỗi bằng tiếng Việt. */
export function annualPlanPayload(f: AnnualPlanForm): { nam: number | null; sanLuong: string | null; nghiemThu: string | null } {
  const year = f.nam.trim();
  const money = (text: string, name: string): string | null => {
    const v = text.replace(/[\s.]/g, '');
    if (v === '') return null;
    if (!/^\d+$/.test(v)) throw new Error(`${name} phải là số nguyên đồng không âm (ví dụ 1.250.000.000).`);
    return v.replace(/^0+(?=\d)/, '');
  };
  if (year === '') {
    if (f.sanLuong.trim() || f.nghiemThu.trim()) throw new Error('Phải ghi năm kế hoạch khi ghi sản lượng hoặc nghiệm thu.');
    return { nam: null, sanLuong: null, nghiemThu: null };
  }
  if (!/^\d{4}$/.test(year)) throw new Error('Năm kế hoạch có 4 chữ số, ví dụ 2026.');
  return { nam: Number(year), sanLuong: money(f.sanLuong, 'Sản lượng kế hoạch'), nghiemThu: money(f.nghiemThu, 'Nghiệm thu kế hoạch') };
}
