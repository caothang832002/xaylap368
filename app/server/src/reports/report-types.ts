// M25-1 (docs/58 mục B.2, B.3, B.5, B.6): kiểu dữ liệu và hằng số dùng chung của khung danh mục báo cáo dựng sẵn.
// Không tạo bảng lưu định nghĩa báo cáo — mọi báo cáo khai trong mã tại `reports/catalog/*.ts`.
// Mỗi báo cáo gọi hàm truy vấn của phân hệ gốc qua lớp lọc phạm vi dự án và che cột theo quyền ở máy chủ.

import type { Permission } from '../access/permissions.js';
import type { SensitiveCategory } from '../access/sensitive-routes.js';
import type { UserContext } from '../access/user-context.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { ReportConfig } from './report-config.js';

export type ReportGroupCode =
  | 'TIEN_DO'
  | 'KHOI_LUONG_SAN_LUONG'
  | 'VAT_TU'
  | 'NHAN_CONG_MAY'
  | 'TIEN'
  | 'DE_XUAT_MUA_SAM'
  /** M32-8 (docs/67 mục 3.5): báo cáo theo mẫu công ty — xuất Excel theo bố cục cấu hình. */
  | 'MAU_CONG_TY';

export interface ReportGroupInfo {
  ma: ReportGroupCode;
  ten: string;
  thuTu: number;
}

/** Sáu nhóm báo cáo dựng sẵn theo docs/58 mục B.2, thêm nhóm "Báo cáo theo mẫu công ty" (docs/67 mục 3.5). */
export const REPORT_GROUPS: readonly ReportGroupInfo[] = [
  { ma: 'TIEN_DO', ten: 'Tiến độ', thuTu: 1 },
  { ma: 'KHOI_LUONG_SAN_LUONG', ten: 'Khối lượng – sản lượng', thuTu: 2 },
  { ma: 'VAT_TU', ten: 'Vật tư', thuTu: 3 },
  { ma: 'NHAN_CONG_MAY', ten: 'Nhân công – máy', thuTu: 4 },
  { ma: 'TIEN', ten: 'Tiền', thuTu: 5 },
  { ma: 'DE_XUAT_MUA_SAM', ten: 'Đề xuất – mua sắm', thuTu: 6 },
  { ma: 'MAU_CONG_TY', ten: 'Báo cáo theo mẫu công ty', thuTu: 7 },
];

export const REPORT_GROUP_LABELS: Readonly<Record<ReportGroupCode, string>> = Object.fromEntries(
  REPORT_GROUPS.map((g) => [g.ma, g.ten]),
) as Record<ReportGroupCode, string>;

export type ReportParamType = 'duAn' | 'kho' | 'ngay' | 'thang' | 'tuan' | 'hopDong' | 'vatTu' | 'chuoi' | 'luaChon';

export interface ReportParamDef {
  ma: string;
  ten: string;
  loai: ReportParamType;
  batBuoc: boolean;
  macDinh?: string | null;
  moTa?: string;
  luaChon?: readonly { giaTri: string; nhan: string }[];
}

export type ReportColumnType = 'chu' | 'tien' | 'khoiLuong' | 'phanVan' | 'ngay' | 'so';

export interface ReportColumnDef {
  ma: string;
  ten: string;
  kieu: ReportColumnType;
  donVi?: string;
  /** Cột nhạy cảm (tiền, đơn giá...): người không có quyền này sẽ bị ẩn/che cột ở cả API lẫn Excel. */
  quyenXem?: Permission;
  /** Có cộng vào dòng tổng cuối bảng không. */
  coTong?: boolean;
  /** Ô của cột có hỗ trợ liên kết nguồn (bấm xem danh sách bản ghi gốc) không. */
  coNguon?: boolean;
  /** Bề rộng cột khi xuất Excel. */
  doRong?: number;
}

export interface ReportCellSourceLink {
  dongKey: string;
  cot: string;
  duongDanApi: string;
}

export interface ReportOutputRow {
  /** Khóa duy nhất của dòng (dùng cho liên kết nguồn từng ô). */
  key: string;
  /** Nhóm dòng để gom trên giao diện (ví dụ tên kho, hoặc nhóm nhận/giao thầu). */
  nhom: string | null;
  /** Giá trị từng ô theo `ma` của cột. Chỉ chứa các cột được phép xem (cột bị che không có mặt). */
  o: Record<string, string | number | bigint | null>;
  /** Liên kết nguồn cho từng ô có dữ liệu nguồn (chỉ các cột được phép xem). */
  nguon: Record<string, ReportCellSourceLink>;
}

export interface ReportSourceRecord {
  /** Mã bản ghi gốc (null nếu người xem không có quyền mở bản ghi đó). */
  id: string | null;
  /** Loại chứng từ gốc (PHIEU_KHO, NHAT_KY, BIEN_BAN_NGHIEM_THU, KY_THANH_TOAN...). */
  loai: string;
  /** Phân loại chi tiết (PHIEU_NHAP, PHIEU_XUAT, DIEU_CHUYEN...). */
  loaiChiTiet: string | null;
  /** Số hiệu chứng từ (luôn hiện để đối chiếu, kể cả khi người xem không được mở bản ghi — B.9 số 2). */
  soHieu: string;
  /** Ngày chứng từ (YYYY-MM-DD). */
  ngay: string;
  /** Mô tả ngắn của bản ghi. */
  dienGiai: string;
  /** Số lượng đóng góp vào ô (dạng chuỗi 4 chữ số lẻ, nếu có). */
  soLuong: string | null;
  /** Giá trị đóng góp vào ô (đồng, null nếu không có hoặc bị che theo quyền). */
  giaTri: bigint | null;
  /** Người xem có quyền mở chi tiết bản ghi gốc không. */
  duocMo: boolean;
  /** Đường dẫn màn hình để mở bản ghi gốc (null nếu duocMo = false). */
  duongDan: string | null;
  /** Ghi chú khi không mở được hoặc thông tin phụ. */
  ghiChu: string | null;
}

export interface ReportSourceResult {
  maBaoCao: string;
  dongKey: string;
  cot: string;
  tenCot: string;
  tongSoBanGhi: number;
  tongSoLuong: string | null;
  tongGiaTri: bigint | null;
  banGhi: ReportSourceRecord[];
}

export interface ReportRunContext {
  prisma: PrismaService;
  scoped: ScopedPrisma;
  me: UserContext;
  config: ReportConfig;
}

export interface ReportRunOutput {
  maBaoCao: string;
  tenBaoCao: string;
  nhom: ReportGroupCode;
  tenNhom: string;
  cachTinh: string;
  thamSo: Record<string, unknown>;
  nhanThamSo: string;
  /** Dự án của lần chạy (null = toàn công ty hoặc kho công ty). */
  projectId: string | null;
  chayLuc: Date;
  nguoiChay: { id: string; tenDangNhap: string; hoTen: string };
  /** Chỉ các cột người dùng được phép xem. */
  cot: ReportColumnDef[];
  /** Có cột bị che theo quyền hay không. */
  daCheCot: boolean;
  /** Danh sách quyền cột nhạy cảm đã được mở trong kết quả này (dùng để kiểm khi tải lại SavedReportRun). */
  quyenCotDaMo: Permission[];
  dong: ReportOutputRow[];
  /** Dòng tổng cộng (chỉ các cột được phép xem và có coTong = true). */
  tong: Record<string, string | number | bigint | null>;
  ghiChu: string[];
  /** M25-4: dữ liệu có cấu trúc theo từng khối của báo cáo tổng hợp (ví dụ TUAN_DU_AN), đã che theo quyền người xem. */
  khoi?: Record<string, unknown>;
}

export interface ReportDefinition {
  ma: string;
  ten: string;
  nhom: ReportGroupCode;
  moTa: string;
  cachTinh: string;
  thamSo: readonly ReportParamDef[];
  /** Quyền cần có để thấy trong danh mục và chạy báo cáo. */
  quyenCan: readonly Permission[];
  /** Toàn bộ khai báo cột (cột có `quyenXem` sẽ bị che khi thiếu quyền). */
  cot: readonly ReportColumnDef[];
  /** Nhóm nhạy cảm ghi vào AccessLog khi xuất Excel (null nếu báo cáo không có dữ liệu nhạy cảm). */
  nhomNhayCam: SensitiveCategory | null;
  /** Kiểm tra người dùng chạy được báo cáo ở ít nhất một dự án (hoặc toàn công ty). */
  coTheChay(me: UserContext): boolean;
  /** Chạy báo cáo và trả bảng kết quả đã lọc phạm vi, đã che cột, kèm liên kết nguồn từng ô. */
  chay(ctx: ReportRunContext, rawParams: Record<string, unknown>): Promise<ReportRunOutput>;
  /** Trả danh sách bản ghi nguồn tạo nên một ô (dongKey, cot). */
  nguonO(ctx: ReportRunContext, rawParams: Record<string, unknown>, dongKey: string, cot: string): Promise<ReportSourceResult>;
}

/** Dựng URL API truy vấn nguồn cho một ô của báo cáo. */
export function buildSourceApiPath(
  reportCode: string,
  params: Record<string, unknown>,
  dongKey: string,
  cot: string,
): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  qs.set('dongKey', dongKey);
  qs.set('cot', cot);
  return `/bao-cao/${encodeURIComponent(reportCode)}/nguon?${qs.toString()}`;
}
