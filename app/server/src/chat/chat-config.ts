// M29-1 (docs/62 mục 3.6, 4.7, 4.9): cấu hình lienLac. Giá trị hỏng về mặc định.
// LIVEKIT_CLOUD thiếu văn bản đồng ý thì khi đọc coi như tắt — không giữ nhà cung cấp ngoài.
// Khóa API và khóa bí mật không nằm trong cấu hình (chỉ biến môi trường, việc M29-9).
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import { isExternalRole } from '../access/external-access.js';
import type { Role } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const LIEN_LAC_SETTING_KEY = 'lienLac';

export const CALL_PROVIDERS = ['TAT', 'GIA_LAP', 'LIVEKIT_TU_DAT', 'LIVEKIT_CLOUD'] as const;
export type CallProvider = (typeof CALL_PROVIDERS)[number];

export interface ConsentDocument {
  so: string;
  ngay: string;
  nguoiKy: string;
  tep?: string;
}

export interface RetentionByKind {
  motMot: number | null;
  nhom: number | null;
  duAn: number | null;
  donVi: number | null;
  doiTuong: number | null;
}

export interface LienLacConfig {
  batNhanTin: boolean;
  batGoi: boolean;
  thoiHanThuHoiGio: number;
  thoiHanLuu: RetentionByKind;
  kichThuocTepToiDaMb: number;
  nenAnh: { canhDai: number; chatLuong: number };
  anNoiDungDay: boolean;
  nhaCungCapGoi: CallProvider;
  diaChiMayChu: string | null;
  soNguoiToiDaVideo: number;
  soNguoiToiDaThoai: number;
  choPhepGhi: boolean;
  vanBanDongY: ConsentDocument | null;
  nhomTuGom: { batNhomDuAn: boolean; batNhomPhong: boolean; vaiTroGom: string[] };
  xemTinTruocKhiRoi: { nhom: boolean; tuGom: boolean };
  nguongNhacTatCa: number;
  /** Nội dung pháp lý CHUA-DOI-CHIEU. Bản mặc định chỉ liệt kê việc xử lý dữ liệu. */
  thongBaoXuLy: string;
  /** M29-9: số phút mã vào phòng còn hiệu lực. Mặc định 10. */
  thoiHanMaVaoPhongPhut: number;
  /** Tên viết tắt gửi nhà cung cấp gọi. Trống thì dùng mã ngẫu nhiên. Không phải họ tên. */
  tenVietTat: string | null;
}

export const DEFAULT_DATA_NOTICE =
  'Phần mềm lưu trên máy chủ của công ty: tin nhắn, tệp gửi kèm, vị trí trong tin, mốc đã xem và cài đặt thông báo. Chỉ thành viên cuộc trò chuyện đọc được nội dung. Thời hạn lưu để trống nghĩa là giữ. Ghi âm và ghi hình cuộc gọi đang tắt; khi được bật, mọi người được báo trước khi ghi. Nội dung pháp lý của thông báo này CHUA-DOI-CHIEU.';

/** Mọi vai trò nội bộ trừ thủ kho (docs/62 mục 3.1). Tài khoản ngoài không bao giờ được gom. */
export function defaultGroupRoles(): Role[] {
  return (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((role) => !isExternalRole(role) && role !== 'THU_KHO');
}

export const DEFAULT_LIEN_LAC: LienLacConfig = {
  batNhanTin: true,
  batGoi: false,
  thoiHanThuHoiGio: 24,
  thoiHanLuu: { motMot: null, nhom: null, duAn: null, donVi: null, doiTuong: null },
  kichThuocTepToiDaMb: 25,
  nenAnh: { canhDai: 1600, chatLuong: 80 },
  anNoiDungDay: true,
  nhaCungCapGoi: 'TAT',
  diaChiMayChu: null,
  soNguoiToiDaVideo: 16,
  soNguoiToiDaThoai: 50,
  choPhepGhi: false,
  vanBanDongY: null,
  nhomTuGom: { batNhomDuAn: true, batNhomPhong: true, vaiTroGom: defaultGroupRoles() },
  xemTinTruocKhiRoi: { nhom: true, tuGom: false },
  nguongNhacTatCa: 20,
  thongBaoXuLy: DEFAULT_DATA_NOTICE,
  thoiHanMaVaoPhongPhut: 10,
  tenVietTat: null,
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR_CAP = 720;
const RETENTION_CAP = 36_500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

function intOrNull(value: unknown, max: number): number | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}

export function knownRole(role: string): role is Role {
  return Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role);
}

export function consentComplete(value: ConsentDocument | null): boolean {
  if (!value) return false;
  if (!value.so.trim() || !value.nguoiKy.trim()) return false;
  if (!ISO_DAY.test(value.ngay)) return false;
  const date = new Date(`${value.ngay}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value.ngay;
}

function consentFrom(value: unknown): ConsentDocument | null {
  if (!isRecord(value)) return null;
  const so = typeof value.so === 'string' ? value.so.trim() : '';
  const ngay = typeof value.ngay === 'string' ? value.ngay.trim() : '';
  const nguoiKy = typeof value.nguoiKy === 'string' ? value.nguoiKy.trim() : '';
  const tep = typeof value.tep === 'string' && value.tep.length > 0 ? value.tep : undefined;
  const doc: ConsentDocument = tep ? { so, ngay, nguoiKy, tep } : { so, ngay, nguoiKy };
  return consentComplete(doc) ? doc : null;
}

function groupRoles(value: unknown): string[] {
  if (!Array.isArray(value)) return [...defaultGroupRoles()];
  const out: string[] = [];
  for (const role of value) {
    if (typeof role !== 'string' || !knownRole(role) || isExternalRole(role) || out.includes(role)) continue;
    out.push(role);
  }
  return out;
}

function retentionFrom(value: unknown): RetentionByKind {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_LIEN_LAC.thoiHanLuu;
  return {
    motMot: intOrNull(stored.motMot, RETENTION_CAP) ?? (stored.motMot === undefined ? base.motMot : null),
    nhom: intOrNull(stored.nhom, RETENTION_CAP) ?? (stored.nhom === undefined ? base.nhom : null),
    duAn: intOrNull(stored.duAn, RETENTION_CAP) ?? (stored.duAn === undefined ? base.duAn : null),
    donVi: intOrNull(stored.donVi, RETENTION_CAP) ?? (stored.donVi === undefined ? base.donVi : null),
    doiTuong: intOrNull(stored.doiTuong, RETENTION_CAP) ?? (stored.doiTuong === undefined ? base.doiTuong : null),
  };
}

/** Đọc cấu hình đã lưu. Nhà cung cấp ngoài thiếu văn bản đồng ý thì trả về TAT. */
export function lienLacConfigFrom(value: unknown): LienLacConfig {
  const stored = isRecord(value) ? value : {};
  const base = DEFAULT_LIEN_LAC;
  const image = isRecord(stored.nenAnh) ? stored.nenAnh : {};
  const groups = isRecord(stored.nhomTuGom) ? stored.nhomTuGom : {};
  const history = isRecord(stored.xemTinTruocKhiRoi) ? stored.xemTinTruocKhiRoi : {};
  const provider = CALL_PROVIDERS.includes(stored.nhaCungCapGoi as CallProvider) ? (stored.nhaCungCapGoi as CallProvider) : base.nhaCungCapGoi;
  const consent = consentFrom(stored.vanBanDongY);
  const server = typeof stored.diaChiMayChu === 'string' && stored.diaChiMayChu.trim() ? stored.diaChiMayChu.trim().slice(0, 300) : null;
  const notice = typeof stored.thongBaoXuLy === 'string' && stored.thongBaoXuLy.trim() ? stored.thongBaoXuLy.trim().slice(0, 8000) : base.thongBaoXuLy;
  return {
    batNhanTin: bool(stored.batNhanTin, base.batNhanTin),
    batGoi: bool(stored.batGoi, base.batGoi),
    thoiHanThuHoiGio: intIn(stored.thoiHanThuHoiGio, 1, HOUR_CAP, base.thoiHanThuHoiGio),
    thoiHanLuu: retentionFrom(stored.thoiHanLuu),
    kichThuocTepToiDaMb: intIn(stored.kichThuocTepToiDaMb, 1, 500, base.kichThuocTepToiDaMb),
    nenAnh: { canhDai: intIn(image.canhDai, 100, 8000, base.nenAnh.canhDai), chatLuong: intIn(image.chatLuong, 1, 100, base.nenAnh.chatLuong) },
    anNoiDungDay: bool(stored.anNoiDungDay, base.anNoiDungDay),
    nhaCungCapGoi: provider === 'LIVEKIT_CLOUD' && !consent ? 'TAT' : provider,
    diaChiMayChu: server,
    soNguoiToiDaVideo: intIn(stored.soNguoiToiDaVideo, 1, 100, base.soNguoiToiDaVideo),
    soNguoiToiDaThoai: intIn(stored.soNguoiToiDaThoai, 1, 200, base.soNguoiToiDaThoai),
    choPhepGhi: bool(stored.choPhepGhi, base.choPhepGhi),
    vanBanDongY: consent,
    nhomTuGom: {
      batNhomDuAn: bool(groups.batNhomDuAn, base.nhomTuGom.batNhomDuAn),
      batNhomPhong: bool(groups.batNhomPhong, base.nhomTuGom.batNhomPhong),
      vaiTroGom: groupRoles(groups.vaiTroGom),
    },
    xemTinTruocKhiRoi: {
      nhom: bool(history.nhom, base.xemTinTruocKhiRoi.nhom),
      tuGom: bool(history.tuGom, base.xemTinTruocKhiRoi.tuGom),
    },
    nguongNhacTatCa: intIn(stored.nguongNhacTatCa, 1, 10_000, base.nguongNhacTatCa),
    thongBaoXuLy: notice,
    thoiHanMaVaoPhongPhut: intIn(stored.thoiHanMaVaoPhongPhut, 1, 60, base.thoiHanMaVaoPhongPhut),
    tenVietTat: typeof stored.tenVietTat === 'string' && stored.tenVietTat.trim() ? stored.tenVietTat.trim().slice(0, 20) : null,
  };
}

export interface LienLacPatch {
  batNhanTin?: boolean;
  batGoi?: boolean;
  thoiHanThuHoiGio?: number;
  thoiHanLuu?: Partial<RetentionByKind>;
  kichThuocTepToiDaMb?: number;
  nenAnh?: Partial<LienLacConfig['nenAnh']>;
  anNoiDungDay?: boolean;
  nhaCungCapGoi?: CallProvider;
  diaChiMayChu?: string | null;
  soNguoiToiDaVideo?: number;
  soNguoiToiDaThoai?: number;
  choPhepGhi?: boolean;
  vanBanDongY?: ConsentDocument | null;
  nhomTuGom?: { batNhomDuAn?: boolean; batNhomPhong?: boolean; vaiTroGom?: string[] };
  xemTinTruocKhiRoi?: Partial<LienLacConfig['xemTinTruocKhiRoi']>;
  nguongNhacTatCa?: number;
  thongBaoXuLy?: string;
  thoiHanMaVaoPhongPhut?: number;
  tenVietTat?: string | null;
}

/** Ghép phần gửi lên vào cấu hình hiện tại. Từ chối nhà cung cấp ngoài khi thiếu văn bản, và vai trò ngoài. */
export function applyLienLacPatch(current: LienLacConfig, patch: LienLacPatch): { value: LienLacConfig } | { error: string } {
  const roles = patch.nhomTuGom?.vaiTroGom;
  if (roles) {
    for (const role of roles) {
      if (isExternalRole(role)) return { error: 'Vai trò tài khoản ngoài không được gom vào nhóm.' };
      if (!knownRole(role)) return { error: 'Vai trò không có trong hệ thống.' };
    }
  }
  const merged: LienLacConfig = {
    ...current,
    ...(patch.batNhanTin !== undefined ? { batNhanTin: patch.batNhanTin } : {}),
    ...(patch.batGoi !== undefined ? { batGoi: patch.batGoi } : {}),
    ...(patch.thoiHanThuHoiGio !== undefined ? { thoiHanThuHoiGio: patch.thoiHanThuHoiGio } : {}),
    ...(patch.kichThuocTepToiDaMb !== undefined ? { kichThuocTepToiDaMb: patch.kichThuocTepToiDaMb } : {}),
    ...(patch.anNoiDungDay !== undefined ? { anNoiDungDay: patch.anNoiDungDay } : {}),
    ...(patch.nhaCungCapGoi !== undefined ? { nhaCungCapGoi: patch.nhaCungCapGoi } : {}),
    ...(patch.diaChiMayChu !== undefined ? { diaChiMayChu: patch.diaChiMayChu?.trim() ? patch.diaChiMayChu.trim() : null } : {}),
    ...(patch.soNguoiToiDaVideo !== undefined ? { soNguoiToiDaVideo: patch.soNguoiToiDaVideo } : {}),
    ...(patch.soNguoiToiDaThoai !== undefined ? { soNguoiToiDaThoai: patch.soNguoiToiDaThoai } : {}),
    ...(patch.choPhepGhi !== undefined ? { choPhepGhi: patch.choPhepGhi } : {}),
    ...(patch.nguongNhacTatCa !== undefined ? { nguongNhacTatCa: patch.nguongNhacTatCa } : {}),
    ...(patch.thongBaoXuLy !== undefined ? { thongBaoXuLy: patch.thongBaoXuLy } : {}),
    ...(patch.thoiHanMaVaoPhongPhut !== undefined ? { thoiHanMaVaoPhongPhut: patch.thoiHanMaVaoPhongPhut } : {}),
    ...(patch.tenVietTat !== undefined ? { tenVietTat: patch.tenVietTat?.trim() ? patch.tenVietTat.trim().slice(0, 20) : null } : {}),
    ...(patch.vanBanDongY !== undefined ? { vanBanDongY: patch.vanBanDongY } : {}),
    thoiHanLuu: { ...current.thoiHanLuu, ...patch.thoiHanLuu },
    nenAnh: { ...current.nenAnh, ...patch.nenAnh },
    nhomTuGom: {
      batNhomDuAn: patch.nhomTuGom?.batNhomDuAn ?? current.nhomTuGom.batNhomDuAn,
      batNhomPhong: patch.nhomTuGom?.batNhomPhong ?? current.nhomTuGom.batNhomPhong,
      vaiTroGom: patch.nhomTuGom?.vaiTroGom ?? current.nhomTuGom.vaiTroGom,
    },
    xemTinTruocKhiRoi: { ...current.xemTinTruocKhiRoi, ...patch.xemTinTruocKhiRoi },
  };
  if (merged.nhaCungCapGoi === 'LIVEKIT_CLOUD' && !consentComplete(merged.vanBanDongY)) {
    return { error: 'Chọn máy chủ gọi bên ngoài cần văn bản đồng ý của công ty (số, ngày, người ký).' };
  }
  return { value: lienLacConfigFrom(merged) };
}

export async function lienLacConfig(db: Pick<PrismaService, 'appSetting'>): Promise<LienLacConfig> {
  const row = await db.appSetting.findUnique({ where: { key: LIEN_LAC_SETTING_KEY } });
  return lienLacConfigFrom(row?.value);
}

export function lienLacJson(config: LienLacConfig): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(config)) as Prisma.InputJsonValue;
}
