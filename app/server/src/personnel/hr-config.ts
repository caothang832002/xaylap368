// M19-1 (docs/52 mục 3.1, 4.1, 6.8): cấu hình nhân sự — khóa AppSetting `nhanSu`. Phần riêng của 368 (nhóm tệp, lý do nghỉ)
// là cấu hình, không viết cứng (CLAUDE.md). Giá trị hỏng hoặc thiếu thì về mặc định của từng trường.
import type { PrismaService } from '../prisma/prisma.service.js';

export const NHAN_SU_SETTING_KEY = 'nhanSu';

export interface CodeName {
  ma: string;
  ten: string;
}

export interface NhanSuConfig {
  /** Nhóm tệp hồ sơ: bằng cấp, sơ yếu lý lịch, giấy khám sức khỏe, quyết định, khác. */
  nhomTep: CodeName[];
  /** Lý do nghỉ việc. */
  lyDoNghi: CodeName[];
  /**
   * M19-2 (docs/52 mục 3.2; đề xuất PL-57): loại hợp đồng. Bộ mặc định chỉ để chạy thử — CHUA-DOI-CHIEU, pháp chế 368 sửa theo văn bản.
   * `tinhBaoHiemBatBuoc` là cờ mặc định cho bảng lương (M19-5), sửa được.
   */
  loaiHopDong: LaborContractType[];
  /** M19-2 (docs/52 mục 4.2): nhắc hợp đồng có thời hạn sắp hết trước số ngày này. */
  baoTruocHetHanNgay: number;
  /** M19-2: nhắc thử việc sắp kết thúc trước số ngày này. */
  baoTruocHetThuViecNgay: number;
  /**
   * M19-2 (docs/52 mục 4.2): chỗ cắm mẫu in hợp đồng lao động — tên mẫu do pháp chế 368 cung cấp (CHUA-DOI-CHIEU).
   * null: chỉ in trang tóm tắt thông tin hợp đồng theo bố cục riêng của phần mềm. Phần mềm KHÔNG soạn nội dung mẫu.
   */
  mauInHopDong: string | null;
  /**
   * M19-3 (docs/52 mục 4.3): ánh xạ chức danh → vai trò theo dự án. Xác nhận điều động người có tài khoản thì phần mềm chỉ ĐỀ XUẤT
   * vai trò theo bảng này; người có NGUOI_DUNG_QUAN_LY bấm áp. Không tự gán, tự gỡ quyền.
   */
  anhXaChucDanhVaiTro: TitleRoleMapping[];
  /**
   * M19-4 (docs/52 mục 3.4): ký hiệu công. Bộ mặc định chỉ để chạy thử, 368 sửa. Công quy đổi ghi PHẦN VẠN (10.000 = 1 công).
   */
  kyHieuCong: AttendanceSymbol[];
  /** M19-7 (docs/52 mục 3.6): loại chứng chỉ. Bộ mặc định chỉ để chạy thử, 368 sửa. */
  loaiChungChi: CertificateType[];
  /** M19-7 (docs/52 mục 3.4, 4.7): nhắc chứng chỉ sắp hết hạn trước số ngày này (mặc định 60). */
  baoTruocHetHanChungChiNgay: number;
  /** M19-7 (docs/52 mục 4.7): đánh giá năng lực đạt từ cấp này trở lên bắt buộc có ít nhất một thực chứng (mặc định 3). */
  capCanThucChung: number;
  /** M19-7b (docs/52 mục 3.7): loại khóa đào tạo. Bộ mặc định chỉ để chạy thử, 368 sửa. */
  loaiKhoaDaoTao: CodeName[];
}

export interface CertificateType {
  ma: string;
  ten: string;
  /** Chứng chỉ hành nghề hoạt động xây dựng: có hạng (I, II, III). */
  hanhNghe: boolean;
  /** Chứng chỉ vận hành máy: ghi loại máy (M13). */
  vanHanhMay: boolean;
}

export const ATTENDANCE_SYMBOL_KINDS = ['DI_LAM', 'NGHI_CO_LUONG', 'NGHI_KHONG_LUONG', 'CONG_TAC', 'LE'] as const;
export type AttendanceSymbolKind = (typeof ATTENDANCE_SYMBOL_KINDS)[number];

export interface AttendanceSymbol {
  ma: string;
  ten: string;
  /** Số công quy đổi, phần vạn (đi làm 10.000, nửa ngày 5.000). */
  congPhanVan: number;
  tinhLuong: boolean;
  truPhepNam: boolean;
  loai: AttendanceSymbolKind;
}

export interface TitleRoleMapping {
  /** Mã chức danh (JobTitle.code). */
  chucDanh: string;
  /** Vai trò nội bộ (enum Role) đề xuất gán theo dự án. */
  vaiTro: string;
}

/** M19-3: vai trò được phép đề xuất theo dự án — vai trò nội bộ gán theo dự án (không gồm quản trị, vai trò tài khoản ngoài). */
export const PROJECT_SUGGESTABLE_ROLES = ['CHI_HUY_TRUONG', 'KY_THUAT_HIEN_TRUONG', 'GIAM_DOC_DU_AN', 'KE_TOAN', 'THU_KHO', 'DOI_TRUONG', 'PHONG_HOP_DONG', 'PHONG_VAT_TU', 'PHONG_THIET_BI'] as const;

export interface LaborContractType {
  ma: string;
  ten: string;
  coThoiHan: boolean;
  laHopDongLaoDong: boolean;
  tinhBaoHiemBatBuoc: boolean;
}

/** Trạng thái đối chiếu của bộ loại hợp đồng mặc định và mẫu in (hiện trên màn hình cấu hình). */
export const LOAI_HOP_DONG_DOI_CHIEU = 'CHUA-DOI-CHIEU';

export const DEFAULT_NHAN_SU_CONFIG: NhanSuConfig = {
  nhomTep: [
    { ma: 'BANG_CAP', ten: 'Bằng cấp' },
    { ma: 'SO_YEU_LY_LICH', ten: 'Sơ yếu lý lịch' },
    { ma: 'GIAY_KHAM_SUC_KHOE', ten: 'Giấy khám sức khỏe' },
    { ma: 'QUYET_DINH', ten: 'Quyết định' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  lyDoNghi: [
    { ma: 'XIN_NGHI', ten: 'Xin nghỉ' },
    { ma: 'HET_HOP_DONG', ten: 'Hết hợp đồng' },
    { ma: 'NGHI_HUU', ten: 'Nghỉ hưu' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  // CHUA-DOI-CHIEU: bộ mặc định để chạy thử, không khẳng định đúng phân loại của văn bản (PL-57).
  loaiHopDong: [
    { ma: 'KHONG_XAC_DINH_THOI_HAN', ten: 'Hợp đồng lao động không xác định thời hạn', coThoiHan: false, laHopDongLaoDong: true, tinhBaoHiemBatBuoc: true },
    { ma: 'XAC_DINH_THOI_HAN', ten: 'Hợp đồng lao động xác định thời hạn', coThoiHan: true, laHopDongLaoDong: true, tinhBaoHiemBatBuoc: true },
    { ma: 'KHOAN_VIEC', ten: 'Hợp đồng khoán việc', coThoiHan: true, laHopDongLaoDong: false, tinhBaoHiemBatBuoc: false },
    { ma: 'DICH_VU', ten: 'Hợp đồng dịch vụ', coThoiHan: true, laHopDongLaoDong: false, tinhBaoHiemBatBuoc: false },
  ],
  baoTruocHetHanNgay: 30,
  baoTruocHetThuViecNgay: 7,
  mauInHopDong: null,
  // Mặc định hợp lý để chạy thử; 368 sửa ở Cấu hình nhân sự theo mã chức danh thật của mình.
  anhXaChucDanhVaiTro: [
    { chucDanh: 'CHI_HUY_TRUONG', vaiTro: 'CHI_HUY_TRUONG' },
    { chucDanh: 'KY_SU', vaiTro: 'KY_THUAT_HIEN_TRUONG' },
    { chucDanh: 'KY_SU_CAU', vaiTro: 'KY_THUAT_HIEN_TRUONG' },
    { chucDanh: 'KY_SU_DUONG', vaiTro: 'KY_THUAT_HIEN_TRUONG' },
    { chucDanh: 'THU_KHO', vaiTro: 'THU_KHO' },
  ],
  // M19-4: bộ mặc định để chạy thử (docs/52 mục 3.4). Nghỉ ốm để "không tính lương công ty" — 368 sửa theo quy chế của mình.
  kyHieuCong: [
    { ma: 'DI_LAM', ten: 'Đi làm', congPhanVan: 10_000, tinhLuong: true, truPhepNam: false, loai: 'DI_LAM' },
    { ma: 'NUA_NGAY', ten: 'Đi làm nửa ngày', congPhanVan: 5_000, tinhLuong: true, truPhepNam: false, loai: 'DI_LAM' },
    { ma: 'CONG_TAC', ten: 'Công tác', congPhanVan: 10_000, tinhLuong: true, truPhepNam: false, loai: 'CONG_TAC' },
    { ma: 'PHEP_NAM', ten: 'Nghỉ phép năm', congPhanVan: 10_000, tinhLuong: true, truPhepNam: true, loai: 'NGHI_CO_LUONG' },
    { ma: 'NGHI_OM', ten: 'Nghỉ ốm', congPhanVan: 10_000, tinhLuong: false, truPhepNam: false, loai: 'NGHI_KHONG_LUONG' },
    { ma: 'NGHI_KHONG_LUONG', ten: 'Nghỉ không lương', congPhanVan: 10_000, tinhLuong: false, truPhepNam: false, loai: 'NGHI_KHONG_LUONG' },
    { ma: 'NGHI_LE', ten: 'Nghỉ lễ', congPhanVan: 10_000, tinhLuong: true, truPhepNam: false, loai: 'LE' },
  ],
  // M19-7: bộ mặc định để chạy thử (docs/52 mục 3.6), 368 sửa.
  loaiChungChi: [
    { ma: 'HANH_NGHE_XD', ten: 'Chứng chỉ hành nghề hoạt động xây dựng', hanhNghe: true, vanHanhMay: false },
    { ma: 'AN_TOAN', ten: 'Chứng chỉ an toàn', hanhNghe: false, vanHanhMay: false },
    { ma: 'VAN_HANH_MAY', ten: 'Chứng chỉ vận hành máy', hanhNghe: false, vanHanhMay: true },
    { ma: 'NGOAI_NGU', ten: 'Ngoại ngữ', hanhNghe: false, vanHanhMay: false },
    { ma: 'TIN_HOC', ten: 'Tin học', hanhNghe: false, vanHanhMay: false },
    { ma: 'KHAC', ten: 'Khác', hanhNghe: false, vanHanhMay: false },
  ],
  baoTruocHetHanChungChiNgay: 60,
  capCanThucChung: 3,
  // M19-7b: bộ mặc định để chạy thử (docs/52 mục 3.7), 368 sửa. Huấn luyện an toàn lao động theo luật là việc của DS-9 (PL-08).
  loaiKhoaDaoTao: [
    { ma: 'NOI_BO', ten: 'Nội bộ' },
    { ma: 'BEN_NGOAI', ten: 'Bên ngoài' },
    { ma: 'AN_TOAN_LAO_DONG', ten: 'An toàn lao động' },
    { ma: 'CHUYEN_MON', ten: 'Chuyên môn' },
    { ma: 'PHAN_MEM', ten: 'Phần mềm' },
  ],
};

function certificateTypes(value: unknown): CertificateType[] {
  const fallback = () => DEFAULT_NHAN_SU_CONFIG.loaiChungChi.map((x) => ({ ...x }));
  if (!Array.isArray(value)) return fallback();
  const seen = new Set<string>();
  const out: CertificateType[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { ma, ten, hanhNghe, vanHanhMay } = item as Record<string, unknown>;
    if (typeof ma !== 'string' || !CODE.test(ma) || typeof ten !== 'string' || !ten.trim() || seen.has(ma)) continue;
    seen.add(ma);
    out.push({ ma, ten: ten.trim().slice(0, 200), hanhNghe: hanhNghe === true, vanHanhMay: vanHanhMay === true });
  }
  return out.length > 0 ? out : fallback();
}

const CODE = /^[A-Z0-9_]{1,40}$/;

function codeNames(value: unknown, fallback: readonly CodeName[]): CodeName[] {
  if (!Array.isArray(value)) return fallback.map((x) => ({ ...x }));
  const seen = new Set<string>();
  const out: CodeName[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { ma, ten } = item as Record<string, unknown>;
    if (typeof ma !== 'string' || !CODE.test(ma) || typeof ten !== 'string' || !ten.trim() || seen.has(ma)) continue;
    seen.add(ma);
    out.push({ ma, ten: ten.trim().slice(0, 100) });
  }
  return out.length > 0 ? out : fallback.map((x) => ({ ...x }));
}

function contractTypes(value: unknown): LaborContractType[] {
  const fallback = () => DEFAULT_NHAN_SU_CONFIG.loaiHopDong.map((x) => ({ ...x }));
  if (!Array.isArray(value)) return fallback();
  const seen = new Set<string>();
  const out: LaborContractType[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { ma, ten, coThoiHan, laHopDongLaoDong, tinhBaoHiemBatBuoc } = item as Record<string, unknown>;
    if (typeof ma !== 'string' || !CODE.test(ma) || typeof ten !== 'string' || !ten.trim() || seen.has(ma)) continue;
    seen.add(ma);
    const laborContract = laHopDongLaoDong !== false;
    out.push({
      ma,
      ten: ten.trim().slice(0, 200),
      coThoiHan: coThoiHan === true,
      laHopDongLaoDong: laborContract,
      tinhBaoHiemBatBuoc: typeof tinhBaoHiemBatBuoc === 'boolean' ? tinhBaoHiemBatBuoc : laborContract,
    });
  }
  return out.length > 0 ? out : fallback();
}

function titleRoles(value: unknown): TitleRoleMapping[] {
  const fallback = () => DEFAULT_NHAN_SU_CONFIG.anhXaChucDanhVaiTro.map((x) => ({ ...x }));
  if (!Array.isArray(value)) return fallback();
  const out: TitleRoleMapping[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { chucDanh, vaiTro } = item as Record<string, unknown>;
    if (typeof chucDanh !== 'string' || !CODE.test(chucDanh) || typeof vaiTro !== 'string' || !(PROJECT_SUGGESTABLE_ROLES as readonly string[]).includes(vaiTro)) continue;
    const key = `${chucDanh}:${vaiTro}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ chucDanh, vaiTro });
  }
  // Mảng rỗng là lựa chọn hợp lệ (368 không muốn đề xuất); chỉ về mặc định khi giá trị hỏng hẳn.
  return value.length === 0 || out.length > 0 ? out : fallback();
}

function attendanceSymbols(value: unknown): AttendanceSymbol[] {
  const fallback = () => DEFAULT_NHAN_SU_CONFIG.kyHieuCong.map((x) => ({ ...x }));
  if (!Array.isArray(value)) return fallback();
  const seen = new Set<string>();
  const out: AttendanceSymbol[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const { ma, ten, congPhanVan, tinhLuong, truPhepNam, loai } = item as Record<string, unknown>;
    if (typeof ma !== 'string' || !CODE.test(ma) || typeof ten !== 'string' || !ten.trim() || seen.has(ma)) continue;
    if (typeof congPhanVan !== 'number' || !Number.isInteger(congPhanVan) || congPhanVan < 0 || congPhanVan > 10_000) continue;
    if (typeof loai !== 'string' || !(ATTENDANCE_SYMBOL_KINDS as readonly string[]).includes(loai)) continue;
    seen.add(ma);
    out.push({ ma, ten: ten.trim().slice(0, 100), congPhanVan, tinhLuong: tinhLuong === true, truPhepNam: truPhepNam === true, loai: loai as AttendanceSymbolKind });
  }
  return out.length > 0 ? out : fallback();
}

function days(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 365 ? value : fallback;
}

export function nhanSuConfigFrom(value: unknown): NhanSuConfig {
  const stored = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const template = typeof stored.mauInHopDong === 'string' && stored.mauInHopDong.trim() ? stored.mauInHopDong.trim().slice(0, 200) : null;
  return {
    nhomTep: codeNames(stored.nhomTep, DEFAULT_NHAN_SU_CONFIG.nhomTep),
    lyDoNghi: codeNames(stored.lyDoNghi, DEFAULT_NHAN_SU_CONFIG.lyDoNghi),
    loaiHopDong: contractTypes(stored.loaiHopDong),
    baoTruocHetHanNgay: days(stored.baoTruocHetHanNgay, DEFAULT_NHAN_SU_CONFIG.baoTruocHetHanNgay),
    baoTruocHetThuViecNgay: days(stored.baoTruocHetThuViecNgay, DEFAULT_NHAN_SU_CONFIG.baoTruocHetThuViecNgay),
    mauInHopDong: template,
    anhXaChucDanhVaiTro: titleRoles(stored.anhXaChucDanhVaiTro),
    kyHieuCong: attendanceSymbols(stored.kyHieuCong),
    loaiChungChi: certificateTypes(stored.loaiChungChi),
    baoTruocHetHanChungChiNgay: days(stored.baoTruocHetHanChungChiNgay, DEFAULT_NHAN_SU_CONFIG.baoTruocHetHanChungChiNgay),
    capCanThucChung: typeof stored.capCanThucChung === 'number' && Number.isInteger(stored.capCanThucChung) && stored.capCanThucChung >= 1 && stored.capCanThucChung <= 10 ? stored.capCanThucChung : DEFAULT_NHAN_SU_CONFIG.capCanThucChung,
    loaiKhoaDaoTao: codeNames(stored.loaiKhoaDaoTao, DEFAULT_NHAN_SU_CONFIG.loaiKhoaDaoTao),
  };
}

export async function nhanSuConfig(db: Pick<PrismaService, 'appSetting'>): Promise<NhanSuConfig> {
  const row = await db.appSetting.findUnique({ where: { key: NHAN_SU_SETTING_KEY } });
  return nhanSuConfigFrom(row?.value);
}
