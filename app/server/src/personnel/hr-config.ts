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
}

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
};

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
  };
}

export async function nhanSuConfig(db: Pick<PrismaService, 'appSetting'>): Promise<NhanSuConfig> {
  const row = await db.appSetting.findUnique({ where: { key: NHAN_SU_SETTING_KEY } });
  return nhanSuConfigFrom(row?.value);
}
