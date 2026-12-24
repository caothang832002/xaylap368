// Danh sách tài khoản giả lập dùng cho bộ kiểm thử vai trò (docs/60 mục 15.15).
// Nguồn: data/gia-lap/cong-ty-gia-lap.json — 64 tài khoản GIẢ, đủ 27 vai trò. Tệp này KHÔNG chứa mật khẩu:
// mật khẩu chỉ lấy từ biến môi trường E2E_MAT_KHAU (xem lib/phien.ts).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface TaiKhoan {
  tenDangNhap: string;
  hoTen: string;
  vaiTro: string;
  toanCongTy: boolean;
  /** Mã dự án được giao (rỗng nếu gán toàn công ty). */
  duAn: string[];
  taiKhoanNgoai: boolean;
  chiXem: boolean;
}

/** 27 vai trò của hệ thống, theo đúng enum Role trong app/server/prisma/schema.prisma. */
export const VAI_TRO: Record<string, { ten: string; nhom: 'noi-bo' | 'ngoai' }> = {
  QUAN_TRI: { ten: 'Quản trị', nhom: 'noi-bo' },
  PHONG_HOP_DONG: { ten: 'Phòng hợp đồng', nhom: 'noi-bo' },
  KE_TOAN: { ten: 'Kế toán', nhom: 'noi-bo' },
  KE_TOAN_TRUONG: { ten: 'Kế toán trưởng', nhom: 'noi-bo' },
  GIAM_DOC_DU_AN: { ten: 'Giám đốc dự án', nhom: 'noi-bo' },
  BAN_GIAM_DOC: { ten: 'Ban giám đốc', nhom: 'noi-bo' },
  CHI_HUY_TRUONG: { ten: 'Chỉ huy trưởng', nhom: 'noi-bo' },
  PHAP_CHE: { ten: 'Pháp chế', nhom: 'noi-bo' },
  KY_THUAT_HIEN_TRUONG: { ten: 'Kỹ thuật hiện trường', nhom: 'noi-bo' },
  THU_KHO: { ten: 'Thủ kho', nhom: 'noi-bo' },
  PHONG_VAT_TU: { ten: 'Phòng vật tư', nhom: 'noi-bo' },
  TU_VAN_GIAM_SAT: { ten: 'Tư vấn giám sát', nhom: 'ngoai' },
  CHU_DAU_TU: { ten: 'Chủ đầu tư', nhom: 'ngoai' },
  THAU_PHU: { ten: 'Thầu phụ', nhom: 'ngoai' },
  DOI_TRUONG: { ten: 'Đội trưởng', nhom: 'noi-bo' },
  PHONG_THIET_BI: { ten: 'Phòng thiết bị', nhom: 'noi-bo' },
  TRAM_TRUONG: { ten: 'Trưởng trạm trộn', nhom: 'noi-bo' },
  PHONG_KE_HOACH: { ten: 'Phòng kế hoạch – đấu thầu', nhom: 'noi-bo' },
  PHONG_NHAN_SU: { ten: 'Phòng nhân sự', nhom: 'noi-bo' },
  CAN_BO_AN_TOAN: { ten: 'Cán bộ an toàn', nhom: 'noi-bo' },
  CAN_BO_CHAT_LUONG: { ten: 'Cán bộ chất lượng', nhom: 'noi-bo' },
  NHA_CUNG_CAP: { ten: 'Nhà cung cấp', nhom: 'ngoai' },
  VAN_THU: { ten: 'Văn thư', nhom: 'noi-bo' },
  PHO_GIAM_DOC_KHU_VUC: { ten: 'Phó giám đốc khu vực', nhom: 'noi-bo' },
  PHO_GIAM_DOC_THUONG_TRUC: { ten: 'Phó giám đốc thường trực', nhom: 'noi-bo' },
  BAN_DIEU_HANH_KV: { ten: 'Ban điều hành khu vực', nhom: 'noi-bo' },
  PHONG_TONG_HOP: { ten: 'Phòng tổng hợp', nhom: 'noi-bo' },
};

const FILE = fileURLToPath(new URL('../../../data/gia-lap/cong-ty-gia-lap.json', import.meta.url));

interface NguoiDungGoc {
  tenDangNhap: string;
  hoTen: string;
  vaiTro: string;
  toanCongTy?: boolean;
  duAn?: string[];
  taiKhoanNgoai?: boolean;
  chiXem?: boolean;
}

export const TAI_KHOAN: TaiKhoan[] = (JSON.parse(readFileSync(FILE, 'utf8')).nguoiDung as NguoiDungGoc[]).map((u) => ({
  tenDangNhap: u.tenDangNhap,
  hoTen: u.hoTen,
  vaiTro: u.vaiTro,
  toanCongTy: u.toanCongTy === true,
  duAn: u.duAn ?? [],
  taiKhoanNgoai: u.taiKhoanNgoai === true,
  chiXem: u.chiXem === true,
}));

/** Tài khoản theo vai trò, giữ thứ tự trong tệp dữ liệu. */
export function taiKhoanCua(vaiTro: string): TaiKhoan[] {
  return TAI_KHOAN.filter((t) => t.vaiTro === vaiTro);
}

/**
 * Tài khoản đại diện của vai trò cho các phép kiểm giao diện. Ưu tiên tài khoản gán theo dự án có nhiều dự án nhất
 * (để thử được chuyển dự án và chặn chéo dự án); vai trò chỉ có tài khoản toàn công ty thì lấy tài khoản đầu tiên.
 */
export function daiDien(vaiTro: string): TaiKhoan {
  const ds = taiKhoanCua(vaiTro);
  if (ds.length === 0) throw new Error(`Bộ dữ liệu giả lập không có tài khoản nào cho vai trò ${vaiTro}.`);
  const theoDuAn = ds.filter((t) => !t.toanCongTy).sort((a, b) => b.duAn.length - a.duAn.length);
  return theoDuAn.find((t) => t.duAn.length >= 2) ?? ds[0];
}

/** KT-VT-6 (issue #53): tài khoản GIẢ kiêm nhiệm — vai trò khác nhau ở các dự án khác nhau (data/gia-lap, mục `kiemNhiem`). */
export interface TaiKhoanKiemNhiem {
  tenDangNhap: string;
  hoTen: string;
  kichBan: string;
  vaiTro: { vaiTro: string; duAn: string[] }[];
}

export const KIEM_NHIEM: TaiKhoanKiemNhiem[] = ((JSON.parse(readFileSync(FILE, 'utf8')).kiemNhiem ?? []) as TaiKhoanKiemNhiem[]).map((u) => ({
  tenDangNhap: u.tenDangNhap,
  hoTen: u.hoTen,
  kichBan: u.kichBan,
  vaiTro: u.vaiTro.map((r) => ({ vaiTro: r.vaiTro, duAn: [...r.duAn] })),
}));
