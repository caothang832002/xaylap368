// M12-9 (docs/58 mục A.6 số 2, dữ liệu từ M12-8 mục A.4.1): mô hình của trang chi tiết công việc có thẻ — công việc là trung tâm chi phí.
// Máy chủ trả mọi số (chuỗi thập phân 4 chữ số, tiền số nguyên đồng dạng chuỗi); ở đây chỉ định dạng, không tính lại.
// Nguồn chưa có thì máy chủ trả `null` → hiện "chưa có", không bao giờ hiện 0.
import type { Evaluation, Level } from "../output/model";

export const TASK_TABS = [
  ["thong-tin", "Thông tin"],
  ["khoi-luong", "Khối lượng"],
  ["du-tru", "Dự trù"],
  ["thong-ke", "Thống kê theo ngày"],
  ["chi-phi", "Chi phí"],
  ["nhat-ky", "Nhật ký"],
] as const;
export type TaskTab = (typeof TASK_TABS)[number][0];
export const isTaskTab = (value: string | undefined | null): value is TaskTab =>
  TASK_TABS.some(([code]) => code === value);

/** Thẻ hiện được: thẻ Chi phí chỉ khi máy chủ báo người dùng có CHI_PHI_XEM (chưa tải xong thì ẩn). */
export function visibleTaskTabs(
  canSeeCost: boolean | null,
): (readonly [TaskTab, string])[] {
  return TASK_TABS.filter(
    ([code]) => code !== "chi-phi" || canSeeCost === true,
  );
}

export const NOT_AVAILABLE = "chưa có";

export interface CostCenterLine {
  dongBoq: {
    lineKey: string;
    ma: string | null;
    noiDung: string | null;
    donVi: string | null;
    hopDongId: string | null;
    soHopDong: string | null;
  };
  khoiLuongKeHoach: string;
  donGia: string | null;
  thanhTien: string | null;
  vatTu:
    | {
        vatTuId: string;
        ten: string | null;
        donVi: string | null;
        soLuong: string;
      }[]
    | null;
  ghiChuVatTu: string | null;
  cong: string | null;
  gioMay: { loaiMay: string; gio: string }[] | null;
  nguonDinhMucCongMay: string | null;
  ghiChuCongMay: string | null;
}

export interface CostCenterDay {
  ngay: string;
  dongBoqKey: string;
  khoiLuong: string | null;
  gioCong: string | null;
  cong: string | null;
  gioMay: { loaiMay: string; gio: string }[] | null;
  vatTu:
    | {
        vatTuId: string;
        ten: string | null;
        donVi: string | null;
        soLuong: string;
      }[]
    | null;
  tienNhanCong: string | null;
  tienMay: string | null;
  tienVatTu: string | null;
  co: string[];
  soDinhMuc: Evaluation;
  mucHaoPhi: Level | null;
}

export interface CostBlock {
  ghiChu: string | null;
  tong: string;
  soButToan: number;
  theoKhoanMuc: {
    khoanMucId: string;
    ma: string | null;
    ten: string | null;
    soTien: string;
  }[];
  butToan: {
    id: string;
    ngay: string;
    nguon: string;
    nguonId: string | null;
    khoanMuc: string | null;
    dongBoqKey: string | null;
    soTien: string;
    dienGiai: string | null;
  }[];
}

export type QuickActionCode =
  | "NHAT_KY"
  | "DE_XUAT_VAT_TU"
  | "PHIEU_XUAT"
  | "PHIEU_HOAN"
  | "GIAO_VIEC"
  | "THE_CHAM_CONG";
export interface TaskPrefill {
  duAnId: string;
  hangMucId: string | null;
  dongBoqKey: string | null;
  dongBoqKeys: string[];
  congViecTienDoId: string;
}

export interface CostCenter {
  congViec: {
    id: string;
    taskKey: string;
    ma: string | null;
    ten: string;
    loai: string;
    batDau: string;
    ketThuc: string;
    hangMucId: string | null;
  };
  ngayXem: string;
  duocXemChiPhi: boolean;
  chuaGanDongBoq: boolean;
  ghiChu: string | null;
  duTru: { dong: CostCenterLine[]; tongThanhTien: string | null } | null;
  thongKeNgay: {
    tuNgay: string | null;
    denNgay: string | null;
    catBot: boolean;
    ghiChu: string | null;
    ngay: CostCenterDay[];
    chuaCo: string;
  } | null;
  chiPhi: {
    theoDongBoq: CostBlock | null;
    theoHangMuc: CostBlock | null;
  } | null;
  nhatKy: {
    tong: number;
    dong: {
      id: string;
      ngay: string;
      ca: string | null;
      trangThai: string;
      dinhChinh: boolean;
    }[];
  };
  lapNhanh: {
    ma: QuickActionCode;
    nhan: string;
    phanHe: string;
    dienSan: TaskPrefill;
  }[];
}

/** Đường dẫn tới form đã có của phân hệ gốc (cùng dự án). Không có phiếu thu chi từ công việc (thu chi đi theo hợp đồng ở M5). */
export function quickActionPath(
  code: QuickActionCode,
  projectId: string,
): string {
  switch (code) {
    case "NHAT_KY":
      return `du-an/${projectId}/nhat-ky/lap`;
    case "DE_XUAT_VAT_TU":
      return `du-an/${projectId}/kho/de-xuat`;
    case "PHIEU_XUAT":
    case "PHIEU_HOAN":
      return `du-an/${projectId}/kho/phieu`;
    case "GIAO_VIEC":
      return "cong-viec/giao";
    case "THE_CHAM_CONG":
      return `du-an/${projectId}/cham-cong/lap`;
  }
}

/** Khóa phiên trình duyệt giữ phần điền sẵn (dự án – hạng mục – dòng BOQ – công việc) cho form của phân hệ gốc đọc. */
export const TASK_PREFILL_KEY = "xl368.dien-san-cong-viec";

/** Ghi phần điền sẵn trước khi mở form. Trình duyệt chặn bộ nhớ phiên thì bỏ qua (form vẫn mở, người dùng tự chọn). */
export function saveTaskPrefill(
  code: QuickActionCode,
  prefill: TaskPrefill,
  storage: Pick<Storage, "setItem"> | null = typeof sessionStorage ===
  "undefined"
    ? null
    : sessionStorage,
): boolean {
  try {
    storage?.setItem(
      TASK_PREFILL_KEY,
      JSON.stringify({ ma: code, ...prefill }),
    );
    return Boolean(storage);
  } catch {
    return false;
  }
}

/** Đọc (và xóa) phần điền sẵn cho đúng loại form và đúng dự án; khác dự án hoặc khác form thì không dùng. */
export function takeTaskPrefill(
  code: QuickActionCode,
  projectId: string,
  storage: Pick<
    Storage,
    "getItem" | "removeItem"
  > | null = typeof sessionStorage === "undefined" ? null : sessionStorage,
): TaskPrefill | null {
  try {
    const raw = storage?.getItem(TASK_PREFILL_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as TaskPrefill & { ma?: string };
    if (value.ma !== code || value.duAnId !== projectId) return null;
    storage?.removeItem(TASK_PREFILL_KEY);
    const { ma: _ma, ...prefill } = value;
    return prefill;
  } catch {
    return null;
  }
}

/** % vượt lớn nhất của một ngày (nhân công, máy, vật tư; phần vạn) và mức tô màu theo đánh giá M21-5. */
export function dayOverrun(
  day: Pick<CostCenterDay, "soDinhMuc" | "mucHaoPhi">,
): { lechPhanVan: number | null; muc: Level | null } {
  const e = day.soDinhMuc;
  const all = [
    e.nhanCong.lechPhanVan,
    ...e.may.map((m) => m.lechPhanVan),
    ...e.vatTu.map((m) => m.lechPhanVan),
  ].filter((v): v is number => v !== null);
  return {
    lechPhanVan: all.length ? Math.max(...all) : null,
    muc: day.mucHaoPhi,
  };
}

/**
 * Đường SVG nhẹ của thống kê: khối lượng nhật ký đã xác nhận cộng mọi dòng BOQ của công việc theo ngày. Chỉ vẽ ngày có khối lượng
 * (ngày "chưa có" không vẽ thành 0). Cộng các dòng khác đơn vị chỉ để xem dáng; số chính xác ở bảng.
 */
export function dailyChartSeries(days: CostCenterDay[]): {
  categories: string[];
  quantity: number[];
} {
  const byDay = new Map<string, number>();
  for (const d of days)
    if (d.khoiLuong !== null)
      byDay.set(d.ngay, (byDay.get(d.ngay) ?? 0) + Number(d.khoiLuong));
  const categories = [...byDay.keys()].sort();
  return { categories, quantity: categories.map((c) => byDay.get(c)!) };
}

export const DIARY_STATUS_LABELS: Record<string, string> = {
  NHAP: "Nháp",
  CHO_XAC_NHAN: "Chờ xác nhận",
  DA_XAC_NHAN: "Đã xác nhận",
  TU_CHOI: "Bị từ chối",
};
