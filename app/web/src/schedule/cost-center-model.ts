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
  /** M12-9b: hợp đồng của các dòng BOQ (máy chủ cũ có thể chưa gửi) — form gốc chọn hợp đồng này để hiện đúng dòng BOQ. */
  hopDongId?: string | null;
  /** M12-9b: "mã tên" công việc, làm nhãn liên kết khi giao việc. */
  tenCongViec?: string | null;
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
      // M12-9b: kèm dự án để trang giao việc đọc đúng phần điền sẵn (giao việc không nằm trong đường dẫn dự án).
      return `cong-viec/giao?duAnId=${encodeURIComponent(projectId)}`;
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

const defaultStorage = (): Pick<Storage, "getItem" | "removeItem"> | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

/** Chỉ đọc (không xóa) phần điền sẵn cho đúng loại form và đúng dự án; khác dự án, khác form, hỏng dữ liệu thì không dùng. */
export function peekTaskPrefill(
  code: QuickActionCode,
  projectId: string,
  storage: Pick<Storage, "getItem"> | null = defaultStorage(),
): TaskPrefill | null {
  try {
    const raw = storage?.getItem(TASK_PREFILL_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as TaskPrefill & { ma?: string };
    if (!value || value.ma !== code || value.duAnId !== projectId || typeof value.congViecTienDoId !== "string") return null;
    const { ma: _ma, ...prefill } = value;
    return { ...prefill, dongBoqKeys: Array.isArray(prefill.dongBoqKeys) ? prefill.dongBoqKeys.filter((k) => typeof k === "string") : [] };
  } catch {
    return null;
  }
}

/** Xóa phần điền sẵn (đã dùng một lần). Trình duyệt chặn bộ nhớ phiên thì bỏ qua. */
export function clearTaskPrefill(storage: Pick<Storage, "removeItem"> | null = defaultStorage()): void {
  try {
    storage?.removeItem(TASK_PREFILL_KEY);
  } catch {
    // bỏ qua
  }
}

/** Đọc (và xóa) phần điền sẵn cho đúng loại form và đúng dự án; khác dự án hoặc khác form thì không dùng. */
export function takeTaskPrefill(
  code: QuickActionCode,
  projectId: string,
  storage: Pick<Storage, "getItem" | "removeItem"> | null = defaultStorage(),
): TaskPrefill | null {
  const prefill = peekTaskPrefill(code, projectId, storage);
  if (prefill) clearTaskPrefill(storage);
  return prefill;
}

// ---- M12-9b (docs/58 mục A.4.1 "Lập nhanh từ công việc"): form của phân hệ gốc dựng giá trị ban đầu từ phần điền sẵn.
// Chỉ chọn sẵn hạng mục, dòng BOQ, công việc; không điền số lượng, giờ, tiền. Người dùng vẫn sửa, bỏ được mọi ô.

/** Cặp hạng mục – dòng BOQ cần điền: mỗi dòng BOQ của công việc một dòng; công việc chưa gắn dòng BOQ thì một dòng chỉ có hạng mục. */
export function prefillLinks(prefill: TaskPrefill): { hangMucId: string; dongBoqKey: string }[] {
  const wbs = prefill.hangMucId ?? "";
  if (prefill.dongBoqKeys.length) return prefill.dongBoqKeys.map((dongBoqKey) => ({ hangMucId: wbs, dongBoqKey }));
  return [{ hangMucId: wbs, dongBoqKey: prefill.dongBoqKey ?? "" }];
}

/** Đề xuất vật tư (M9-3): mỗi dòng BOQ một dòng vật tư trống (chưa chọn vật tư, chưa ghi số lượng — dòng trống không gửi đi). */
export function requisitionLinesFromTask(prefill: TaskPrefill): { vatTuId: string; soLuong: string; ngayCan: string; hangMucId: string | null; dongBoqKey: string | null }[] {
  return prefillLinks(prefill).map((l) => ({ vatTuId: "", soLuong: "", ngayCan: "", hangMucId: l.hangMucId || null, dongBoqKey: l.dongBoqKey || null }));
}

/** Phiếu xuất (M9): xuất cho hạng mục của công việc (nếu có), mỗi dòng BOQ một dòng vật tư trống. */
export function issueDefaultsFromTask(prefill: TaskPrefill): { doiTuong: "" | "HANG_MUC"; hangMucId: string; dong: { vatTuId: string; soLuong: string; dongBoqKey: string }[] } {
  return {
    doiTuong: prefill.hangMucId ? "HANG_MUC" : "",
    hangMucId: prefill.hangMucId ?? "",
    dong: prefillLinks(prefill).map((l) => ({ vatTuId: "", soLuong: "", dongBoqKey: l.dongBoqKey })),
  };
}

/** Liên kết việc giao (M20) tới công việc tiến độ: loại `CONG_VIEC_TIEN_DO`, nhãn là tên công việc. */
export function workLinkFromTask(prefill: TaskPrefill): { loai: "CONG_VIEC_TIEN_DO"; ma: string; nhan: string } {
  return { loai: "CONG_VIEC_TIEN_DO", ma: prefill.congViecTienDoId, nhan: prefill.tenCongViec?.trim() || "Công việc tiến độ" };
}

/** Thẻ chấm công (M13): phần chọn sẵn của dòng phân bổ — một dòng BOQ thì chọn luôn dòng đó; nhiều dòng thì chỉ hạng mục và công việc. */
export function allocationDefaultsFromTask(prefill: TaskPrefill): { hangMucId: string; dongBoqKey: string; congViecTienDoId: string } {
  const single = prefill.dongBoqKeys.length === 1 ? prefill.dongBoqKeys[0]! : (prefill.dongBoqKey ?? "");
  return { hangMucId: prefill.hangMucId ?? "", dongBoqKey: single, congViecTienDoId: prefill.congViecTienDoId };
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
