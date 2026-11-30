// M12-14 (docs/58 mục A.4.5, A.5, A.6 số 3): kiểu dữ liệu và hàm thuần cho thẻ Kế hoạch kỳ trong mục Tiến độ.
// - Mọi con số (khối lượng thực hiện, % đạt, thành tiền, tổng hợp theo hạng mục và tổ đội/thầu phụ) đều do máy chủ
//   tính và trả về (M12-13). Giao diện không tự tính tiền hay % đạt; tiền của hợp đồng giao thầu khi người xem không
//   có quyền XEM_DON_GIA_GIAO_THAU sẽ nhận null và hiển thị "không được xem".
// - Quyền chỉ dùng để ẩn bớt nút trên giao diện; máy chủ vẫn là nơi quyết định.
import { canDo, type Me } from '../components/common';
import type { Tone } from '../components/ui';
import { parseQuantityInput, quantityToInput, todayVietnam } from '../diary/model';
import { formatDate, formatMoney } from '../format';

export type PeriodPlanKind = 'THANG' | 'TUAN';
export type PeriodPlanStatus = 'NHAP' | 'DA_GIAO' | 'DA_DONG';
export type PeriodPlanActualSource = 'NHAT_KY' | 'KY_THAU_PHU_DA_DUYET';
export type ContractDirection = 'NHAN_THAU' | 'GIAO_THAU';

export interface ContractBrief {
  id: string;
  number: string;
  title?: string | null;
  direction?: ContractDirection;
}

export interface CrewBrief {
  id: string;
  ma: string;
  ten: string;
}

export interface PeriodPlanSummary {
  id: string;
  duAnId: string;
  hopDongId: string;
  soHopDong: string | null;
  chieuHopDong: ContractDirection | null;
  loai: PeriodPlanKind;
  tuNgay: string;
  denNgay: string;
  phienBan: number;
  trangThai: PeriodPlanStatus;
  soDong: number;
  ghiChu: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  nguoiGiaoId: string | null;
  nguoiGiao: string | null;
  giaoLuc: string | null;
  dongLuc: string | null;
  tuDongDong: boolean;
  thayTheBoiId: string | null;
  tongThanhTienKeHoach: string | null;
  daCheDonGia: boolean;
  lapLuc: string;
}

export interface PeriodPlanLineView {
  id: string;
  taskKey: string | null;
  dongBoqKey: string | null;
  maDong: string | null;
  noiDung: string;
  donVi: string | null;
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string | null;
  toDoiId: string | null;
  tenToDoi: string | null;
  hopDongGiaoThauId: string | null;
  soHopDongGiaoThau: string | null;
  nguoiPhuTrachId: string | null;
  nguoiPhuTrach: string | null;
  ngoaiTienDo: boolean;
  khoiLuongKeHoach: string;
  khoiLuongThucHien: string | null;
  chenhLechKhoiLuong: string | null;
  tyLeDatPhanVan: number | null;
  donGia: string | null;
  thanhTienKeHoach: string | null;
  thanhTienThucHien: string | null;
  dangBiLenhDung: boolean;
  ghiChu: string | null;
}

export interface UnitAggregate {
  donVi: string;
  keHoach: string;
  thucHien: string;
  tyLeDatPhanVan: number | null;
}

export interface GroupAggregate {
  soDong: number;
  soDongCoBoq: number;
  soDongDat: number;
  theoDonVi: UnitAggregate[];
  tongThanhTienKeHoach: string | null;
  tongThanhTienThucHien: string | null;
  tyLeDatGiaTriPhanVan: number | null;
}

export interface WbsGroupAggregate extends GroupAggregate {
  hangMucId: string | null;
  maHangMuc: string | null;
  tenHangMuc: string;
}

export interface ExecutorGroupAggregate extends GroupAggregate {
  loai: 'TO_DOI' | 'THAU_PHU' | 'CHUA_PHAN';
  toDoiId: string | null;
  hopDongGiaoThauId: string | null;
  ten: string;
}

export interface PeriodPlanVersionItem {
  id: string;
  phienBan: number;
  trangThai: PeriodPlanStatus;
  giaoLuc: string | null;
  dongLuc: string | null;
  tuDongDong: boolean;
  thayTheBoiId: string | null;
}

export interface PeriodPlanDetail {
  id: string;
  duAnId: string;
  hopDongId: string;
  soHopDong: string;
  chieuHopDong: ContractDirection;
  loai: PeriodPlanKind;
  tuNgay: string;
  denNgay: string;
  phienBan: number;
  trangThai: PeriodPlanStatus;
  nguonTienDoId: string | null;
  nguonKeHoachThangId: string | null;
  truDaThucHienTruocKy: boolean;
  cachTinh: string;
  thuocDoThucHien: PeriodPlanActualSource;
  ghiChu: string | null;
  nguoiLapId: string | null;
  nguoiLap: string | null;
  nguoiGiaoId: string | null;
  nguoiGiao: string | null;
  giaoLuc: string | null;
  nguoiDongId: string | null;
  nguoiDong: string | null;
  dongLuc: string | null;
  tuDongDong: boolean;
  thayTheBoiId: string | null;
  duLieuChotTuSnapshot: boolean;
  chupSoLieuLuc: string;
  daCheDonGia: boolean;
  lapLuc: string;
  dong: PeriodPlanLineView[];
  tongHop: GroupAggregate & { soDongNgoaiTienDo: number };
  theoHangMuc: WbsGroupAggregate[];
  theoDonViThucHien: ExecutorGroupAggregate[];
  canhBao: string[];
  cacPhienBan: PeriodPlanVersionItem[];
}

export const PLAN_KIND_LABELS: Record<PeriodPlanKind, string> = {
  THANG: 'Kế hoạch tháng',
  TUAN: 'Kế hoạch tuần',
};

export const PLAN_KIND_SHORT: Record<PeriodPlanKind, string> = {
  THANG: 'Tháng',
  TUAN: 'Tuần',
};

export const PLAN_STATUS_LABELS: Record<PeriodPlanStatus, string> = {
  NHAP: 'Nháp',
  DA_GIAO: 'Đã giao',
  DA_DONG: 'Đã đóng',
};

export const PLAN_STATUS_TONE: Record<PeriodPlanStatus, Tone> = {
  NHAP: 'nhap',
  DA_GIAO: 'dat',
  DA_DONG: 'tin',
};

export const MEASURE_LABELS: Record<PeriodPlanActualSource, string> = {
  NHAT_KY: 'Nhật ký thi công đã xác nhận trong kỳ',
  KY_THAU_PHU_DA_DUYET: 'Kỳ thanh toán thầu phụ đã duyệt nội bộ trong kỳ',
};

export const DIRECTION_LABELS: Record<ContractDirection, string> = {
  NHAN_THAU: 'Nhận thầu',
  GIAO_THAU: 'Giao thầu',
};

/**
 * Quyền bấm "Giao" hoặc "Đóng kỳ" (docs/58 mục A.4.5, A.5):
 * người có quyền `TIEN_DO_DUYET` hoặc vai trò `CHI_HUY_TRUONG` của dự án (hoặc toàn công ty).
 */
export function canIssuePeriodPlanUi(me: Me | null, projectId: string): boolean {
  if (!me) return false;
  if (canDo(me, 'TIEN_DO_DUYET', projectId)) return true;
  return (me.vaiTro ?? []).some((r) => r.vaiTro === 'CHI_HUY_TRUONG' && (r.duAnId === null || r.duAnId === projectId));
}

const DAY_MS = 86_400_000;

function parseIsoUtc(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

function toIsoDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

/** Tháng hiện tại theo giờ Việt Nam dạng "YYYY-MM". */
export function currentMonthInput(now: Date = new Date()): string {
  return todayVietnam(now).slice(0, 7);
}

/** Thứ Hai của tuần chứa `isoDate` (theo UTC, dạng YYYY-MM-DD). Sai dạng thì trả chuỗi rỗng. */
export function mondayOfWeek(isoDate: string): string {
  const dt = parseIsoUtc(isoDate);
  if (!dt) return '';
  const wd = dt.getUTCDay();
  const offset = wd === 0 ? -6 : 1 - wd;
  return toIsoDate(new Date(dt.getTime() + offset * DAY_MS));
}

/** Thứ Hai của tuần hiện tại theo giờ Việt Nam. */
export function currentWeekMonday(now: Date = new Date()): string {
  return mondayOfWeek(todayVietnam(now));
}

/** Chủ nhật liền sau thứ Hai `mondayIso` (+6 ngày). */
export function sundayOfWeek(mondayIso: string): string {
  const dt = parseIsoUtc(mondayIso);
  if (!dt) return '';
  return toIsoDate(new Date(dt.getTime() + 6 * DAY_MS));
}

/** Kiểm tra chuỗi ngày ISO có phải đúng thứ Hai không. */
export function isMondayIso(isoDate: string): boolean {
  const dt = parseIsoUtc(isoDate);
  return dt !== null && dt.getUTCDay() === 1;
}

/** Nhãn hiển thị kỳ (ví dụ "Tháng 11/2026" hoặc "Tuần 02/11/2026 – 08/11/2026"). */
export function periodRangeLabel(loai: PeriodPlanKind, tuNgay: string, denNgay: string): string {
  if (loai === 'THANG') {
    const [y, m] = tuNgay.slice(0, 10).split('-');
    return y && m ? `Tháng ${m}/${y} (${formatDate(tuNgay)} – ${formatDate(denNgay)})` : `${formatDate(tuNgay)} – ${formatDate(denNgay)}`;
  }
  return `Tuần ${formatDate(tuNgay)} – ${formatDate(denNgay)}`;
}

/** Tất cả các tuần lịch (thứ Hai .. Chủ nhật) giao với khoảng ngày của kế hoạch tháng. */
export function weeksInMonthRange(fromIso: string, toIso: string): { tuNgay: string; denNgay: string; label: string }[] {
  const from = parseIsoUtc(fromIso);
  const to = parseIsoUtc(toIso);
  if (!from || !to || to < from) return [];
  const firstMondayIso = mondayOfWeek(toIsoDate(from));
  let cur = parseIsoUtc(firstMondayIso)!;
  const out: { tuNgay: string; denNgay: string; label: string }[] = [];
  while (cur.getTime() <= to.getTime()) {
    const sun = new Date(cur.getTime() + 6 * DAY_MS);
    const tuNgay = toIsoDate(cur);
    const denNgay = toIsoDate(sun);
    out.push({ tuNgay, denNgay, label: `Tuần ${formatDate(tuNgay)} – ${formatDate(denNgay)}` });
    cur = new Date(cur.getTime() + 7 * DAY_MS);
  }
  return out;
}

export interface PeriodPlanFilters {
  hopDongId: string;
  loai: '' | PeriodPlanKind;
  trangThai: '' | PeriodPlanStatus;
  chiMoiNhat: boolean;
}

/** Chuỗi truy vấn GET /du-an/:projectId/ke-hoach-ky. */
export function periodPlanListQuery(filters: PeriodPlanFilters): string {
  const params = new URLSearchParams();
  if (filters.hopDongId) params.set('hopDongId', filters.hopDongId);
  if (filters.loai) params.set('loai', filters.loai);
  if (filters.trangThai) params.set('trangThai', filters.trangThai);
  if (filters.chiMoiNhat) params.set('chiMoiNhat', 'true');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/** Chọn kế hoạch kỳ mở sẵn: ưu tiên mã trên địa chỉ, rồi bản đang Đã giao đầu tiên, rồi bản đầu tiên. */
export function defaultPeriodPlan(rows: readonly PeriodPlanSummary[], preferredId: string | null): PeriodPlanSummary | null {
  if (preferredId) {
    const found = rows.find((r) => r.id === preferredId);
    if (found) return found;
  }
  return rows.find((r) => r.trangThai === 'DA_GIAO') ?? rows[0] ?? null;
}

/** Giá trị tiền hiển thị: người không có quyền xem đơn giá giao thầu thấy "không được xem" (docs/58 mục đầu). */
export function moneyDisplay(value: string | null, redacted: boolean, withUnit = false): string {
  if (redacted) return 'không được xem';
  if (value === null) return '—';
  return withUnit ? `${formatMoney(value)} đ` : formatMoney(value);
}

/** Tỷ lệ chiều rộng thanh tiến trình (0..100%) chỉ dùng cho thanh CSS; con số chữ vẫn lấy nguyên từ máy chủ. */
export function progressBarPct(bp: number | null): number {
  if (bp === null || bp <= 0) return 0;
  return Math.min(100, Math.round(bp / 100));
}

export function excelFileName(detail: Pick<PeriodPlanDetail, 'loai' | 'tuNgay' | 'phienBan'>): string {
  return `ke-hoach-ky-${detail.loai.toLowerCase()}-${detail.tuNgay.slice(0, 10)}-pb${detail.phienBan}.xlsx`;
}

export function contractOptionLabel(c: ContractBrief): string {
  const dir = c.direction ? ` (${DIRECTION_LABELS[c.direction]})` : '';
  return `${c.number}${dir}${c.title ? ` — ${c.title}` : ''}`;
}

export function executorText(line: Pick<PeriodPlanLineView, 'tenToDoi' | 'soHopDongGiaoThau'>): string {
  if (line.tenToDoi) return line.tenToDoi;
  if (line.soHopDongGiaoThau) return `Thầu phụ ${line.soHopDongGiaoThau}`;
  return 'Chưa phân';
}

export interface ExecutorCardGroup {
  key: string;
  group: ExecutorGroupAggregate;
  lines: PeriodPlanLineView[];
}

/**
 * Nhóm các dòng của kế hoạch kỳ theo tổ đội / thầu phụ để hiển thị dạng thẻ trên điện thoại (docs/58 mục A.6 số 3).
 * Giữ nguyên thứ tự và số tổng hợp do máy chủ trả trong `theoDonViThucHien`.
 */
export function groupLinesByExecutor(detail: Pick<PeriodPlanDetail, 'dong' | 'theoDonViThucHien'>): ExecutorCardGroup[] {
  const keyOfLine = (l: Pick<PeriodPlanLineView, 'toDoiId' | 'hopDongGiaoThauId'>) =>
    l.toDoiId ? `TO_DOI:${l.toDoiId}` : l.hopDongGiaoThauId ? `THAU_PHU:${l.hopDongGiaoThauId}` : 'CHUA_PHAN';
  const keyOfGroup = (g: Pick<ExecutorGroupAggregate, 'loai' | 'toDoiId' | 'hopDongGiaoThauId'>) =>
    g.loai === 'TO_DOI' && g.toDoiId ? `TO_DOI:${g.toDoiId}` : g.loai === 'THAU_PHU' && g.hopDongGiaoThauId ? `THAU_PHU:${g.hopDongGiaoThauId}` : 'CHUA_PHAN';

  const byKey = new Map<string, PeriodPlanLineView[]>();
  for (const l of detail.dong) {
    const k = keyOfLine(l);
    byKey.set(k, [...(byKey.get(k) ?? []), l]);
  }
  return detail.theoDonViThucHien.map((group) => {
    const key = keyOfGroup(group);
    return { key, group, lines: byKey.get(key) ?? [] };
  });
}

// ---------------------------------------------------------------- Form & kiểm dữ liệu trước khi gửi máy chủ

export interface GenerateForm {
  hopDongId: string;
  tienDoId: string;
  loai: PeriodPlanKind;
  thang: string;
  tuNgay: string;
  truDaThucHienTruocKy: boolean;
  ghiChu: string;
}

export function toGeneratePayload(form: GenerateForm) {
  if (!form.hopDongId) throw new Error('Phải chọn hợp đồng.');
  if (form.loai === 'THANG') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.thang.trim())) {
      throw new Error('Phải chọn tháng hợp lệ (dạng YYYY-MM, ví dụ 2026-11).');
    }
    return {
      hopDongId: form.hopDongId,
      ...(form.tienDoId ? { tienDoId: form.tienDoId } : {}),
      loai: 'THANG' as const,
      thang: form.thang.trim(),
      truDaThucHienTruocKy: form.truDaThucHienTruocKy,
      ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
    };
  }
  if (!form.tuNgay) throw new Error('Phải chọn ngày bắt đầu tuần (thứ Hai).');
  if (!isMondayIso(form.tuNgay)) throw new Error('Kỳ tuần phải bắt đầu từ thứ Hai.');
  return {
    hopDongId: form.hopDongId,
    ...(form.tienDoId ? { tienDoId: form.tienDoId } : {}),
    loai: 'TUAN' as const,
    tuNgay: form.tuNgay,
    denNgay: sundayOfWeek(form.tuNgay),
    truDaThucHienTruocKy: form.truDaThucHienTruocKy,
    ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
  };
}

export interface ManualCreateForm {
  hopDongId: string;
  loai: PeriodPlanKind;
  thang: string;
  tuNgay: string;
  ghiChu: string;
}

export function toManualCreatePayload(form: ManualCreateForm) {
  if (!form.hopDongId) throw new Error('Phải chọn hợp đồng.');
  if (form.loai === 'THANG') {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.thang.trim())) {
      throw new Error('Phải chọn tháng hợp lệ (dạng YYYY-MM, ví dụ 2026-11).');
    }
    return {
      hopDongId: form.hopDongId,
      loai: 'THANG' as const,
      thang: form.thang.trim(),
      ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
    };
  }
  if (!form.tuNgay) throw new Error('Phải chọn ngày bắt đầu tuần (thứ Hai).');
  if (!isMondayIso(form.tuNgay)) throw new Error('Kỳ tuần phải bắt đầu từ thứ Hai.');
  return {
    hopDongId: form.hopDongId,
    loai: 'TUAN' as const,
    tuNgay: form.tuNgay,
    denNgay: sundayOfWeek(form.tuNgay),
    ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
  };
}

export function toWeekFromMonthPayload(form: { tuNgay: string; ghiChu: string }) {
  if (!form.tuNgay) throw new Error('Phải chọn tuần cần sinh (ngày bắt đầu là thứ Hai).');
  if (!isMondayIso(form.tuNgay)) throw new Error('Kỳ tuần phải bắt đầu từ thứ Hai.');
  return {
    tuNgay: form.tuNgay,
    denNgay: sundayOfWeek(form.tuNgay),
    ...(form.ghiChu.trim() ? { ghiChu: form.ghiChu.trim() } : {}),
  };
}

export interface PeriodPlanLineForm {
  taskKey: string;
  dongBoqKey: string;
  hangMucId: string;
  noiDung: string;
  donVi: string;
  khoiLuongKeHoach: string;
  toDoiId: string;
  hopDongGiaoThauId: string;
  ngoaiTienDo: boolean;
  ghiChu: string;
}

export function emptyLineForm(outsideSchedule = false): PeriodPlanLineForm {
  return {
    taskKey: '',
    dongBoqKey: '',
    hangMucId: '',
    noiDung: '',
    donVi: '',
    khoiLuongKeHoach: '',
    toDoiId: '',
    hopDongGiaoThauId: '',
    ngoaiTienDo: outsideSchedule,
    ghiChu: '',
  };
}

export function linesToForm(lines: readonly PeriodPlanLineView[]): PeriodPlanLineForm[] {
  return lines.map((l) => ({
    taskKey: l.taskKey ?? '',
    dongBoqKey: l.dongBoqKey ?? '',
    hangMucId: l.hangMucId ?? '',
    noiDung: l.noiDung,
    donVi: l.donVi ?? '',
    khoiLuongKeHoach: quantityToInput(l.khoiLuongKeHoach),
    toDoiId: l.toDoiId ?? '',
    hopDongGiaoThauId: l.hopDongGiaoThauId ?? '',
    ngoaiTienDo: l.ngoaiTienDo,
    ghiChu: l.ghiChu ?? '',
  }));
}

export function toUpdatePlanPayload(ghiChu: string, rows: readonly PeriodPlanLineForm[]) {
  const dong = rows.map((r, i) => {
    const label = `Dòng ${i + 1}`;
    if (!r.dongBoqKey && !r.noiDung.trim()) {
      throw new Error(`${label}: dòng không gắn dòng BOQ phải ghi nội dung công việc.`);
    }
    const qty = parseQuantityInput(r.khoiLuongKeHoach, `${label}: khối lượng kế hoạch`);
    if (qty === null || /^0+(\.0+)?$/.test(qty)) {
      throw new Error(`${label}: khối lượng kế hoạch phải lớn hơn 0.`);
    }
    return {
      taskKey: r.taskKey || null,
      dongBoqKey: r.dongBoqKey || null,
      hangMucId: r.hangMucId || null,
      noiDung: r.noiDung.trim() || null,
      donVi: r.donVi.trim() || null,
      khoiLuongKeHoach: qty,
      toDoiId: r.toDoiId || null,
      hopDongGiaoThauId: r.hopDongGiaoThauId || null,
      ngoaiTienDo: r.ngoaiTienDo,
      ghiChu: r.ghiChu.trim() || null,
    };
  });
  return { ghiChu: ghiChu.trim() || null, dong };
}
