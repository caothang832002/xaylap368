// VC-5 (docs/74): kiểu dữ liệu và hàm chuyển đổi hiển thị cho bảng điều hành hồ sơ kỹ thuật.
// Toàn bộ số liệu (tổng hợp, trạng thái, đơn vị, hạng mục/lý trình, quá hạn, xu hướng tuần) do máy chủ tính;
// ở đây chỉ ánh xạ màu sắc, nhãn và dữ liệu vẽ cho bộ thành phần dùng chung trong components/ui.
import type { AreaLineSeries, ChartColor, DonutSegment, HorizontalBarItem, Tone } from '../components/ui';
import { formatDate } from '../format';

export type TechnicalItemType = 'TON_TAI' | 'HOI_DAP' | 'DE_TRINH';
export type LocationGroupKind = 'HANG_MUC' | 'LY_TRINH' | 'VI_TRI' | 'CHUA_GAN';

export interface StatusCountRow {
  trangThai: string;
  nhan: string;
  soLuong: number;
  quaHan: number;
}

export interface IssueSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  nghiemTrongDangMo: number;
}

export interface RfiSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  coAnhHuongChiPhi: number;
  coAnhHuongTienDo: number;
}

export interface SubmittalSummary {
  tong: number;
  dangMo: number;
  choXuLy: number;
  quaHan: number;
  daXong: number;
  daHuy: number;
  canTrinhLai: number;
}

export interface ResponsibleRow {
  khoa: string;
  ten: string;
  doiTacId: string | null;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  quaHanMaxNgay: number;
  daXong: number;
  tong: number;
}

export interface LocationRow {
  khoa: string;
  loaiNhom: LocationGroupKind;
  hangMucId: string | null;
  maHangMuc: string | null;
  ten: string;
  lyTrinh: string | null;
  duAnId: string | null;
  duAnMa: string | null;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  daXong: number;
  tong: number;
}

export interface OverdueItemRow {
  loai: TechnicalItemType;
  loaiNhan: string;
  id: string;
  so: string;
  tieuDe: string;
  duAnId: string;
  duAnMa: string | null;
  duAnTen: string | null;
  trangThai: string;
  trangThaiNhan: string;
  mucDo: string | null;
  donViChiuTrachNhiem: string;
  hangMucLyTrinh: string;
  han: string;
  soNgayQuaHan: number;
  duongDan: string;
}

export interface WeeklyTrendRow {
  maTuan: string;
  nhan: string;
  tuNgay: string;
  denNgay: string;
  moMoi: number;
  daDong: number;
  tonDongCuoiTuan: number;
  tonTaiMoMoi: number;
  hoiDapMoMoi: number;
  deTrinhMoMoi: number;
  tonTaiDaDong: number;
  hoiDapDaDong: number;
  deTrinhDaDong: number;
}

export interface ProjectBreakdownRow {
  duAnId: string;
  ma: string;
  ten: string;
  tonTaiMo: number;
  hoiDapMo: number;
  deTrinhMo: number;
  dangMo: number;
  quaHan: number;
  daXong: number;
  tong: number;
}

export interface TechnicalDashboardData {
  ngayTinh: string;
  duAnId: string | null;
  soTuan: number;
  tongHop: {
    tongTatCa: number;
    tongDangMo: number;
    tongQuaHan: number;
    tongDaXong: number;
    tongDaHuy: number;
    tonTai: IssueSummary;
    hoiDap: RfiSummary;
    deTrinh: SubmittalSummary;
  };
  theoTrangThai: {
    tonTai: StatusCountRow[];
    hoiDap: StatusCountRow[];
    deTrinh: StatusCountRow[];
  };
  theoDonVi: ResponsibleRow[];
  theoHangMucLyTrinh: LocationRow[];
  quaHan: OverdueItemRow[];
  xuHuongTuan: WeeklyTrendRow[];
  theoDuAn: ProjectBreakdownRow[];
}

export const TREND_WEEK_OPTIONS = [
  { value: '4', label: '4 tuần gần nhất' },
  { value: '8', label: '8 tuần gần nhất' },
  { value: '12', label: '12 tuần gần nhất' },
  { value: '16', label: '16 tuần gần nhất' },
] as const;

export const LOCATION_KIND_LABELS: Record<LocationGroupKind, string> = {
  HANG_MUC: 'Hạng mục',
  LY_TRINH: 'Lý trình',
  VI_TRI: 'Vị trí',
  CHUA_GAN: 'Chưa gắn',
};

export const ITEM_TYPE_TONE: Record<TechnicalItemType, Tone> = {
  TON_TAI: 'loi',
  HOI_DAP: 'tin',
  DE_TRINH: 'cho',
};

const STATUS_CHART_COLORS: Record<string, ChartColor> = {
  MO: 'loi',
  DA_SUA: 'cho',
  DONG: 'dat',
  HUY: 'nhap',
  CHO_TRA_LOI: 'cho',
  DA_TRA_LOI: 'tin',
  NHAP: 'nhap',
  TRINH_LAI: 'loi',
  KHONG_CHAP_THUAN: 'loi',
  CHAP_THUAN_CO_Y_KIEN: 'tin',
  CHAP_THUAN: 'dat',
};

export const MAX_BAR_ITEMS = 10;

export function technicalDashboardPath(projectId: string, weeks: string): string {
  const params = new URLSearchParams();
  if (projectId) params.set('duAnId', projectId);
  if (weeks) params.set('soTuan', weeks);
  const qs = params.toString();
  return qs ? `/bang-dieu-hanh-ky-thuat?${qs}` : '/bang-dieu-hanh-ky-thuat';
}

export function statusSegments(rows: readonly StatusCountRow[]): DonutSegment[] {
  return rows
    .filter((r) => r.soLuong > 0)
    .map((r) => ({
      key: r.trangThai,
      label: r.quaHan > 0 ? `${r.nhan} (quá hạn ${r.quaHan})` : r.nhan,
      value: r.soLuong,
      color: STATUS_CHART_COLORS[r.trangThai] ?? 'chinh',
    }));
}

export function unitBarItems(rows: readonly ResponsibleRow[]): HorizontalBarItem[] {
  return rows
    .filter((r) => r.dangMo > 0)
    .slice(0, MAX_BAR_ITEMS)
    .map((r) => ({
      key: r.khoa,
      label: r.ten,
      value: r.dangMo,
      color: r.quaHan > 0 ? 'loi' : 'chinh',
      sublabel: `Quá hạn ${r.quaHan} · Tồn tại ${r.tonTaiMo} · RFI ${r.hoiDapMo} · Đề trình ${r.deTrinhMo}`,
    }));
}

export function locationBarItems(rows: readonly LocationRow[]): HorizontalBarItem[] {
  return rows
    .filter((r) => r.dangMo > 0)
    .slice(0, MAX_BAR_ITEMS)
    .map((r) => ({
      key: r.khoa,
      label: r.ten,
      value: r.dangMo,
      color: r.quaHan > 0 ? 'cho' : 'chinh',
      sublabel: [
        r.lyTrinh && r.lyTrinh !== r.ten ? r.lyTrinh : null,
        `Quá hạn ${r.quaHan}`,
        `Tồn tại ${r.tonTaiMo} · RFI ${r.hoiDapMo} · Đề trình ${r.deTrinhMo}`,
      ]
        .filter(Boolean)
        .join(' · '),
    }));
}

export function weeklyTrendSeries(rows: readonly WeeklyTrendRow[]): { categories: string[]; series: AreaLineSeries[] } {
  return {
    categories: rows.map((w) => w.nhan),
    series: [
      {
        key: 'mo-moi',
        label: 'Mở mới trong tuần',
        color: 'cho',
        points: rows.map((w) => ({
          value: w.moMoi,
          note: `${w.maTuan} (${formatDate(w.tuNgay)} – ${formatDate(w.denNgay)}) · Tồn tại ${w.tonTaiMoMoi}, RFI ${w.hoiDapMoMoi}, Đề trình ${w.deTrinhMoMoi}`,
        })),
      },
      {
        key: 'da-dong',
        label: 'Đã đóng / chấp thuận',
        color: 'dat',
        points: rows.map((w) => ({
          value: w.daDong,
          note: `${w.maTuan} (${formatDate(w.tuNgay)} – ${formatDate(w.denNgay)}) · Tồn tại ${w.tonTaiDaDong}, RFI ${w.hoiDapDaDong}, Đề trình ${w.deTrinhDaDong}`,
        })),
      },
      {
        key: 'ton-dong',
        label: 'Tồn đọng cuối tuần',
        color: 'chinh',
        area: false,
        dashed: true,
        points: rows.map((w) => ({
          value: w.tonDongCuoiTuan,
          note: `${w.maTuan} (${formatDate(w.tuNgay)} – ${formatDate(w.denNgay)})`,
        })),
      },
    ],
  };
}
