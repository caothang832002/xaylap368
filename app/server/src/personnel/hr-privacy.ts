// M19-1 (docs/52 mục 3.1, 4.10; PL-17): che dữ liệu riêng tư của nhân viên ở máy chủ. Hàm thuần để kiểm thử không cần CSDL.
// - Người có NHAN_SU_RIENG_TU_XEM (toàn công ty) hoặc chính nhân viên đó: thấy đủ.
// - Người có LUONG_LAP (toàn công ty): chỉ 4 số cuối số tài khoản và số định danh (đối chiếu chuyển khoản); trường khác null.
// - Người khác: mọi trường null.
// CHUA-DOI-CHIEU: PL-17 chưa đối chiếu văn bản gốc (docs/10).

export type PrivateAccess = 'DAY_DU' | 'BON_SO_CUOI' | 'KHONG';

/** Tên trường trả ra API (tiếng Việt không dấu) ↔ cột của EmployeePrivate. Thứ tự là thứ tự hiện trên màn hình. */
export const PRIVATE_FIELDS = {
  soDinhDanh: 'idNumber',
  ngayCap: 'idIssueDate',
  noiCap: 'idIssuePlace',
  maSoThue: 'taxCode',
  soSoBaoHiem: 'socialInsuranceNo',
  nganHang: 'bankName',
  soTaiKhoan: 'bankAccountNo',
  dienThoai: 'phone',
  thuCaNhan: 'personalEmail',
  diaChiThuongTru: 'permanentAddress',
  choOHienTai: 'currentAddress',
  lienHeKhanCapTen: 'emergencyName',
  lienHeKhanCapQuanHe: 'emergencyRelation',
  lienHeKhanCapDienThoai: 'emergencyPhone',
  soNguoiPhuThuoc: 'dependentsCount',
  phuThuocTuThang: 'dependentsFrom',
} as const;

export type PrivateKey = keyof typeof PRIVATE_FIELDS;
export type PrivateView = { duocXem: PrivateAccess } & Record<PrivateKey, string | number | null>;

export interface PrivateRow {
  idNumber: string | null;
  idIssueDate: Date | null;
  idIssuePlace: string | null;
  taxCode: string | null;
  socialInsuranceNo: string | null;
  bankName: string | null;
  bankAccountNo: string | null;
  phone: string | null;
  personalEmail: string | null;
  permanentAddress: string | null;
  currentAddress: string | null;
  emergencyName: string | null;
  emergencyRelation: string | null;
  emergencyPhone: string | null;
  dependentsCount: number | null;
  dependentsFrom: string | null;
}

export function privateAccess(opts: { self: boolean; canViewPrivate: boolean; canPayroll: boolean }): PrivateAccess {
  if (opts.self || opts.canViewPrivate) return 'DAY_DU';
  if (opts.canPayroll) return 'BON_SO_CUOI';
  return 'KHONG';
}

/** "…1234": chỉ 4 ký tự số cuối. Chuỗi ít hơn 4 chữ số thì không lộ gì. */
export function lastFour(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? `…${digits.slice(-4)}` : null;
}

export function privateView(row: PrivateRow | null, access: PrivateAccess): PrivateView {
  const empty = Object.fromEntries(Object.keys(PRIVATE_FIELDS).map((k) => [k, null])) as Record<PrivateKey, null>;
  if (access === 'KHONG' || !row) return { duocXem: access, ...empty };
  if (access === 'BON_SO_CUOI') return { duocXem: access, ...empty, soDinhDanh: lastFour(row.idNumber), soTaiKhoan: lastFour(row.bankAccountNo) };
  const full = { ...empty } as Record<PrivateKey, string | number | null>;
  for (const [key, column] of Object.entries(PRIVATE_FIELDS) as [PrivateKey, keyof PrivateRow][]) {
    const value = row[column];
    full[key] = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  }
  return { duocXem: access, ...full };
}
