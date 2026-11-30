// M26-5 (docs/58 mục C.5 số 3): nhãn và hình học của màn hình dự án mẫu.
// Chín phần trùng TEMPLATE_PARTS ở máy chủ. Web không nhập zod của máy chủ.
import type { CSSProperties } from 'react';
import { formatMoney, formatRateBp } from '../format';

export const TEMPLATE_PARTS = [
  'CAY_HANG_MUC', 'TIEN_DO', 'BOQ_MAU', 'DINH_MUC', 'TY_LE_DU_TOAN', 'CAY_THU_MUC', 'HO_SO_HOAN_THANH', 'KIEM_TRA_AN_TOAN', 'BUOC_KHONG_AP_DUNG',
] as const;
export type TemplatePart = (typeof TEMPLATE_PARTS)[number];

export const PART_LABELS: Record<TemplatePart, string> = {
  CAY_HANG_MUC: 'Cây hạng mục',
  TIEN_DO: 'Tiến độ',
  BOQ_MAU: 'Khối lượng mẫu',
  DINH_MUC: 'Định mức minh họa',
  TY_LE_DU_TOAN: 'Tỷ lệ dự toán',
  CAY_THU_MUC: 'Cây thư mục',
  HO_SO_HOAN_THANH: 'Hồ sơ hoàn thành',
  KIEM_TRA_AN_TOAN: 'Kiểm tra an toàn',
  BUOC_KHONG_AP_DUNG: 'Bước không áp dụng',
};

/** Cùng câu với máy chủ: phân hệ an toàn (M23) chưa có. */
export const SAFETY_SECTION_NOTE = 'Mục kiểm tra an toàn để trống: phân hệ an toàn (M23) chưa có trong phần mềm.';

export const TEMPLATE_DISCLAIMER = 'Mẫu minh họa, không phải định mức hay tiến độ chuẩn. Mẫu không chứa đơn giá, tiền, đối tác, người hay tệp.';

export type TemplateStatus = 'NHAP' | 'DANG_DUNG' | 'LUU_TRU';
export type TemplateSource = 'TU_DU_AN' | 'NAP_SAN';

export const STATUS_LABEL: Record<TemplateStatus, string> = { NHAP: 'Nháp', DANG_DUNG: 'Đang dùng', LUU_TRU: 'Lưu trữ' };
export const STATUS_TONE: Record<TemplateStatus, 'dat' | 'cho' | 'loi' | 'nhap' | 'tin'> = { NHAP: 'nhap', DANG_DUNG: 'dat', LUU_TRU: 'nhap' };
export const SOURCE_LABEL: Record<TemplateSource, string> = { TU_DU_AN: 'Từ dự án', NAP_SAN: 'Nạp sẵn' };

export const WBS_KIND_LABEL: Record<string, string> = {
  HANG_MUC: 'Hạng mục', CAU: 'Cầu', DUONG: 'Đường', TRU: 'Trụ', MO: 'Mố', NHIP: 'Nhịp', DOAN_TUYEN: 'Đoạn tuyến', CAU_KIEN: 'Cấu kiện', KHAC: 'Khác',
};
export const TASK_KIND_LABEL: Record<string, string> = { TOM_TAT: 'Tóm tắt', CONG_VIEC: 'Công việc', MOC: 'Mốc' };
export const DEP_KIND_LABEL: Record<string, string> = { FS: 'Kết thúc – bắt đầu', SS: 'Bắt đầu – bắt đầu', FF: 'Kết thúc – kết thúc', SF: 'Bắt đầu – kết thúc' };
export const SIDE_LABEL: Record<string, string> = {
  NHA_THAU: 'Nhà thầu', CHU_DAU_TU: 'Chủ đầu tư', TU_VAN_GIAM_SAT: 'Tư vấn giám sát', TU_VAN_THIET_KE: 'Tư vấn thiết kế', THAU_PHU: 'Thầu phụ', KHAC: 'Khác',
};

export const TEMPLATE_TABS = ['cay', 'boq', 'ho-so'] as const;
export type TemplateTab = (typeof TEMPLATE_TABS)[number];
export const TEMPLATE_TAB_LABELS: Record<TemplateTab, string> = {
  cay: 'Hạng mục và tiến độ',
  boq: 'Khối lượng mẫu',
  'ho-so': 'Hồ sơ',
};

export function isTemplateTab(value: string | undefined): value is TemplateTab {
  return value === 'cay' || value === 'boq' || value === 'ho-so';
}

export interface TemplateNode {
  ma: string;
  maCha: string | null;
  ten: string;
  thuTu: number;
}

export interface WbsTemplateNode extends TemplateNode {
  maNut: string;
  loai: string;
  lyTrinhTuM: number | null;
  lyTrinhDenM: number | null;
}

export interface TaskTemplateNode extends TemplateNode {
  loai: 'TOM_TAT' | 'CONG_VIEC' | 'MOC' | string;
  lechBatDauNgayLamViec: number;
  thoiLuongNgayLamViec: number;
  maHangMuc: string | null;
  gang: boolean;
}

export interface TemplateContent {
  cayHangMuc: WbsTemplateNode[];
  tienDo: {
    congViec: TaskTemplateNode[];
    phuThuoc: { viecTruoc: string; viecSau: string; kieu: string; doTreNgayLamViec: number }[];
  };
  boqMau: { ma: string; ten: string; donVi: string | null; maHangMuc: string | null }[];
  dinhMuc: { maCongViecMau: string; maVatTu: string; tenVatTu: string; donVi: string; haoPhi: string }[];
  tyLeDuToan: { maKhoanMuc: string; tenKhoanMuc: string; tyLePhanVan: number }[];
  cayThuMuc: TemplateNode[];
  hoSoHoanThanh: (TemplateNode & { laNhom: boolean; ben: string; batBuoc: boolean; maHangMuc: string | null; nguonTuGom: string | null })[];
  kiemTraAnToan: { ma: string; ten: string }[];
  buocKhongApDung: { maBuoc: string; lyDo: string }[];
}

export interface TemplateListRow {
  id: string;
  ma: string;
  ten: string;
  linhVuc: string | null;
  moTa: string | null;
  nguon: TemplateSource;
  trangThai: TemplateStatus;
  phienBan: number;
  hopLe: boolean;
  soHangMuc: number;
  soCongViec: number;
  soThuMuc: number;
}

export interface TemplateDetail extends TemplateListRow {
  maDuAnGoc: string | null;
  noiDung: TemplateContent;
}

/** Cha trước con. Anh em sắp theo thứ tự rồi theo mã. Nút không có cha trong danh sách là gốc. */
export function orderTree<T extends TemplateNode>(nodes: readonly T[]): (T & { cap: number })[] {
  const ids = new Set(nodes.map((node) => node.ma));
  const byParent = new Map<string | null, T[]>();
  for (const node of nodes) {
    const parent = node.maCha && ids.has(node.maCha) ? node.maCha : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), node]);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.thuTu - b.thuTu || a.ma.localeCompare(b.ma));
  const ordered: (T & { cap: number })[] = [];
  const walk = (parent: string | null, cap: number) => {
    for (const node of byParent.get(parent) ?? []) {
      ordered.push({ ...node, cap });
      walk(node.ma, cap + 1);
    }
  };
  walk(null, 0);
  return ordered;
}

export function levelStyle(cap: number): CSSProperties {
  return { '--cap': cap } as CSSProperties;
}

export function catalogLabel(code: string | null | undefined, items: readonly { ma: string; ten: string }[]): string {
  if (!code) return '—';
  return items.find((item) => item.ma === code)?.ten ?? code;
}

/** Một ngày làm việc trên biểu đồ tương đối. */
export const DAY_PX = 18;

export function barGeometry(task: Pick<TaskTemplateNode, 'loai' | 'lechBatDauNgayLamViec' | 'thoiLuongNgayLamViec'>): { x: number; width: number } {
  return {
    x: task.lechBatDauNgayLamViec * DAY_PX,
    width: task.loai === 'MOC' ? 0 : Math.max(task.thoiLuongNgayLamViec, 0) * DAY_PX,
  };
}

/** Ngày làm việc cuối cùng mà thanh hoặc mốc chạm tới (mốc nằm đúng ngày lệch). */
export function taskSpanEnd(task: Pick<TaskTemplateNode, 'loai' | 'lechBatDauNgayLamViec' | 'thoiLuongNgayLamViec'>): number {
  if (task.loai === 'MOC') return task.lechBatDauNgayLamViec;
  return task.lechBatDauNgayLamViec + Math.max(task.thoiLuongNgayLamViec, 1) - 1;
}

export function relativeGanttWidth(tasks: readonly Pick<TaskTemplateNode, 'loai' | 'lechBatDauNgayLamViec' | 'thoiLuongNgayLamViec'>[]): number {
  const end = tasks.reduce((max, task) => Math.max(max, taskSpanEnd(task)), 0);
  return (end + 2) * DAY_PX;
}

/** "45% (4.500 phần vạn)". Không kèm đơn vị tiền. */
export function ratioText(bp: number): string {
  return `${formatRateBp(bp)} (${formatMoney(bp)} phần vạn)`;
}
