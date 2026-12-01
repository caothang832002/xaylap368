// M25-4 (docs/58 mục B.4 số 1, B.5; PL-71 CHUA-DOI-CHIEU):
// Hàm thuần của báo cáo dựng sẵn "Báo cáo tuần của dự án" (`TUAN_DU_AN`):
// - Giải mã tham số tuần (mã ISO "YYYY-Www" hoặc một ngày bất kỳ → thứ Hai..Chủ nhật và tuần kế tiếp).
// - Tổng hợp khối lượng nhật ký đã xác nhận theo hạng mục, so với kế hoạch tuần A.4.5 (nếu có).
// - Tổng hợp vật tư nhập chính trong tuần (bigint, không qua số thực).
// - Lớp che số liệu tiền theo quyền người xem (không hiện tiền trừ khi có quyền KHO_XEM_GIA).

import { formatQuantity } from '../../money/money.js';
import { achievementPercentBp } from '../../schedule/period-plan-calc.js';
import { addCalendarDays } from '../../work/work-calendar.js';
import { periodForDate } from '../../work/periodic-report-schedule.js';

export interface WeekWindow {
  periodKey: string;
  /** Thứ Hai (YYYY-MM-DD) */
  from: string;
  /** Chủ nhật (YYYY-MM-DD) */
  to: string;
}

const ISO_WEEK_RE = /^(\d{4})-W(\d{2})$/i;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Đọc tham số tuần: hỗ trợ mã ISO `YYYY-Www` (ví dụ `2026-W48`) hoặc ngày `YYYY-MM-DD`.
 * Luôn trả về đúng khoảng thứ Hai – Chủ nhật và mã tuần ISO khớp với `periodForDate('TUAN', ...)`.
 */
export function parseWeekParam(input: string): WeekWindow | null {
  const trimmed = input.trim();
  const dayMatch = ISO_DAY_RE.exec(trimmed);
  if (dayMatch) {
    const dt = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== trimmed) return null;
    return periodForDate('TUAN', trimmed);
  }
  const weekMatch = ISO_WEEK_RE.exec(trimmed);
  if (!weekMatch) return null;
  const year = Number(weekMatch[1]);
  const week = Number(weekMatch[2]);
  if (year < 1900 || year > 2200 || week < 1 || week > 53) return null;
  // Ngày 04/01 luôn nằm trong tuần ISO 1 (ISO-8601).
  const jan4Week = periodForDate('TUAN', `${String(year).padStart(4, '0')}-01-04`);
  const targetMonday = addCalendarDays(jan4Week.from, (week - 1) * 7);
  const resolved = periodForDate('TUAN', targetMonday);
  if (resolved.periodKey.toUpperCase() !== `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`) {
    return null;
  }
  return resolved;
}

/** Tuần kế tiếp ngay sau tuần `mondayIso` (T2 tuần sau .. CN tuần sau). */
export function nextWeekWindow(mondayIso: string): WeekWindow {
  return periodForDate('TUAN', addCalendarDays(mondayIso, 7));
}

export interface DiaryWorkLineInput {
  diaryId: string;
  wbsNodeId: string | null;
  boqLineKey: string | null;
  description: string;
  unit: string | null;
  /** Khối lượng × 10.000 */
  quantity: bigint;
}

export interface WeeklyPlanLineInput {
  wbsNodeId: string | null;
  boqLineKey: string | null;
  description: string;
  unit: string | null;
  /** Khối lượng kế hoạch tuần × 10.000 */
  plannedQuantity: bigint;
}

export interface WeeklyWorkSummaryRow {
  rowKey: string;
  hangMucId: string | null;
  dongBoqKey: string | null;
  noiDung: string;
  donVi: string | null;
  keHoach: bigint | null;
  thucHien: bigint;
  tyLeDatPhanVan: number | null;
  diaryIds: string[];
}

/**
 * Gộp khối lượng nhật ký đã xác nhận theo `(hạng mục, dòng BOQ hoặc mô tả, đơn vị)` và đối chiếu
 * với dòng kế hoạch tuần A.4.5 (nếu có). Mọi số là `bigint` × 10.000, tỷ lệ đạt dùng đúng `achievementPercentBp`.
 */
export function aggregateWeeklyWork(
  diaryLines: readonly DiaryWorkLineInput[],
  planLines: readonly WeeklyPlanLineInput[],
): WeeklyWorkSummaryRow[] {
  const map = new Map<
    string,
    {
      hangMucId: string | null;
      dongBoqKey: string | null;
      noiDung: string;
      donVi: string | null;
      keHoach: bigint | null;
      thucHien: bigint;
      diaryIds: Set<string>;
    }
  >();

  const makeKey = (wbsId: string | null, boqKey: string | null, desc: string, unit: string | null) =>
    `${wbsId ?? '__CHUNG__'}||${boqKey ? `BOQ:${boqKey}` : `DESC:${desc.trim().toLowerCase()}`}||${(unit ?? '').trim().toLowerCase()}`;

  for (const pl of planLines) {
    const key = makeKey(pl.wbsNodeId, pl.boqLineKey, pl.description, pl.unit);
    const prev = map.get(key);
    if (prev) {
      prev.keHoach = (prev.keHoach ?? 0n) + pl.plannedQuantity;
    } else {
      map.set(key, {
        hangMucId: pl.wbsNodeId,
        dongBoqKey: pl.boqLineKey,
        noiDung: pl.description.trim() || '(Chưa ghi nội dung)',
        donVi: pl.unit?.trim() || null,
        keHoach: pl.plannedQuantity,
        thucHien: 0n,
        diaryIds: new Set(),
      });
    }
  }

  for (const dl of diaryLines) {
    const key = makeKey(dl.wbsNodeId, dl.boqLineKey, dl.description, dl.unit);
    const prev = map.get(key);
    if (prev) {
      prev.thucHien += dl.quantity;
      prev.diaryIds.add(dl.diaryId);
    } else {
      map.set(key, {
        hangMucId: dl.wbsNodeId,
        dongBoqKey: dl.boqLineKey,
        noiDung: dl.description.trim() || '(Chưa ghi nội dung)',
        donVi: dl.unit?.trim() || null,
        keHoach: null,
        thucHien: dl.quantity,
        diaryIds: new Set([dl.diaryId]),
      });
    }
  }

  return [...map.entries()]
    .map(([rowKey, v]) => ({
      rowKey,
      hangMucId: v.hangMucId,
      dongBoqKey: v.dongBoqKey,
      noiDung: v.noiDung,
      donVi: v.donVi,
      keHoach: v.keHoach,
      thucHien: v.thucHien,
      tyLeDatPhanVan: v.keHoach !== null ? achievementPercentBp(v.thucHien, v.keHoach) : null,
      diaryIds: [...v.diaryIds],
    }))
    .sort((a, b) => (a.hangMucId ?? 'zzz').localeCompare(b.hangMucId ?? 'zzz') || a.noiDung.localeCompare(b.noiDung, 'vi'));
}

export interface ReceiptLineInput {
  voucherId: string;
  materialId: string;
  /** Số lượng nhập × 10.000 */
  quantity: bigint;
  /** Thành tiền nhập (đồng) */
  value: bigint;
}

export interface MaterialReceiptAggregate {
  materialId: string;
  quantity: bigint;
  value: bigint;
  voucherIds: string[];
}

/** Gộp phiếu nhập kho đã ghi sổ trong tuần theo từng vật tư (số nguyên bigint). */
export function aggregateWeeklyReceipts(lines: readonly ReceiptLineInput[]): MaterialReceiptAggregate[] {
  const byMat = new Map<string, { quantity: bigint; value: bigint; voucherIds: Set<string> }>();
  for (const l of lines) {
    const prev = byMat.get(l.materialId);
    if (prev) {
      prev.quantity += l.quantity;
      prev.value += l.value;
      prev.voucherIds.add(l.voucherId);
    } else {
      byMat.set(l.materialId, { quantity: l.quantity, value: l.value, voucherIds: new Set([l.voucherId]) });
    }
  }
  return [...byMat.entries()]
    .map(([materialId, v]) => ({
      materialId,
      quantity: v.quantity,
      value: v.value,
      voucherIds: [...v.voucherIds],
    }))
    .sort((a, b) => (b.value !== a.value ? (b.value > a.value ? 1 : -1) : b.quantity > a.quantity ? 1 : -1));
}

export interface WeeklyProjectBlocks {
  tuan: { maKy: string; tuNgay: string; denNgay: string };
  ketQuaTuan: {
    soNhatKyXacNhan: number;
    coKeHoachTuan: boolean;
    keHoachTuanId: string | null;
    dong: {
      hangMucId: string | null;
      maHangMuc: string | null;
      tenHangMuc: string;
      dongBoqKey: string | null;
      noiDung: string;
      donVi: string | null;
      keHoach: string | null;
      thucHien: string;
      tyLeDatPhanVan: number | null;
    }[];
  };
  tienDo: {
    coTienDo: boolean;
    tenBanTienDo: string | null;
    tyLeThucTePhanVan: number | null;
    tyLeKeHoachPhanVan: number | null;
    chenhLechPhanVan: number | null;
    soViecCham: number;
    viecCham: {
      id: string;
      ma: string;
      ten: string;
      tyLeThucTePhanVan: number;
      tyLeKeHoachPhanVan: number;
      chenhLechPhanVan: number;
      mucCham: string | null;
      quaHan: boolean;
    }[];
    ghiChu: string | null;
  };
  nghiemThu: {
    tongSo: number;
    daKy: number;
    dat: number;
    datCoDieuKien: number;
    khongDat: number;
    danhSach: {
      id: string;
      so: string;
      ngay: string;
      loai: string;
      trangThai: string;
      ketLuan: string | null;
    }[];
  };
  deTrinhHoiDapTonTai: {
    deTrinhMo: number;
    deTrinhQuaHan: number;
    hoiDapMo: number;
    hoiDapQuaHan: number;
    tonTaiMo: number;
    tonTaiQuaHan: number;
  };
  suViecLenhDung: {
    soSuViec: number;
    soLenhDungDangHieuLuc: number;
    suViec: { id: string; ngay: string; loai: string; mucDo: string; moTa: string }[];
    lenhDung: { id: string; lyDo: string; trangThai: string; ngayPhatHanh: string; hangMuc: string | null }[];
  };
  anToan: {
    coDuLieu: boolean;
    soHopDauCa: number | null;
    soSuCoAnToan: number | null;
    ghiChu: string;
  };
  vatTuNhapChinh: {
    coQuyenXemGia: boolean;
    daCheGiaTri: boolean;
    soPhieuNhap: number;
    tongGiaTri: string | null;
    vatTu: {
      vatTuId: string;
      ma: string;
      ten: string;
      donVi: string;
      soLuong: string;
      giaTri: string | null;
    }[];
    ghiChu: string | null;
  };
  anhTieuBieu: {
    tongSoAnhTrongTuan: number;
    soAnhDaChon: number;
    danhSach: {
      tepId: string;
      nhatKyId: string;
      ngayNhatKy: string;
      tenTep: string;
      duocChon: boolean;
    }[];
  };
  keHoachTuanToi: {
    maKy: string;
    tuNgay: string;
    denNgay: string;
    nguon: 'KE_HOACH_TUAN_DA_GIAO' | 'SINH_TU_TIEN_DO' | 'CHUA_CO';
    keHoachTuanId: string | null;
    dong: {
      hangMucId: string | null;
      tenHangMuc: string;
      dongBoqKey: string | null;
      noiDung: string;
      donVi: string | null;
      khoiLuongKeHoach: string;
    }[];
    ghiChu: string | null;
  };
}

/**
 * Che phần tiền (giá trị vật tư nhập) trong khối cấu trúc `TUAN_DU_AN` theo quyền của người xem.
 * Không tạo mới hoặc làm thay đổi bất kỳ số liệu khối lượng/tiến độ nào.
 */
export function redactWeeklyProjectBlocks(
  blocks: WeeklyProjectBlocks,
  canSeeStockPrice: boolean,
): WeeklyProjectBlocks {
  if (canSeeStockPrice) {
    return {
      ...blocks,
      vatTuNhapChinh: {
        ...blocks.vatTuNhapChinh,
        coQuyenXemGia: true,
        daCheGiaTri: false,
      },
    };
  }
  return {
    ...blocks,
    vatTuNhapChinh: {
      ...blocks.vatTuNhapChinh,
      coQuyenXemGia: false,
      daCheGiaTri: true,
      tongGiaTri: null,
      vatTu: blocks.vatTuNhapChinh.vatTu.map((v) => ({ ...v, giaTri: null })),
      ghiChu: blocks.vatTuNhapChinh.ghiChu ?? 'Giá trị vật tư đã được che theo phân quyền người xem (KHO_XEM_GIA).',
    },
  };
}

export function formatQtyOrDash(qty: bigint | null): string | null {
  return qty === null ? null : formatQuantity(qty);
}
