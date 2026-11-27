// M7-1 (docs/46 mục M7): bảo hiểm (PL-12), kiểm định thiết bị (PL-11), bảo hành (PL-19) — hàm thuần.
// - Danh mục loại bảo hiểm và số ngày nhắc trước hạn sửa chữa bảo hành là CẤU HÌNH (AppSetting "nhac-han-tong-hop.cau-hinh"),
//   không viết cứng. Bộ mặc định dưới đây do phiên tự động tạm đặt, CHUA-DOI-CHIEU với văn bản gốc.
// - Không hàm nào ở đây tự chặn nghiệp vụ theo quy định pháp luật: PL-11, PL-12 chỉ hiển thị và nhắc; PL-19 đi qua bộ quy tắc
//   pháp lý (mặc định CANH_BAO), xem deadlines-queries.ts.
import { daysBetween } from '../reminders/reminders.js';

export const DEADLINES_SETTING_KEY = 'nhac-han-tong-hop.cau-hinh';

export const INSURANCE_OBLIGORS = ['CHU_DAU_TU', 'NHA_THAU', 'NHA_THAU_PHU', 'TU_VAN', 'KHAC'] as const;
export type InsuranceObligor = (typeof INSURANCE_OBLIGORS)[number];

export interface InsuranceKind {
  ma: string;
  ten: string;
  /** Bên có nghĩa vụ mua theo mặc định của danh mục (PL-12); mỗi hợp đồng bảo hiểm vẫn ghi lại bên mua thực tế. */
  benCoNghiaVuMacDinh: InsuranceObligor;
  /** Dự án phải có loại này (thiếu thì CẢNH BÁO ở bảng tổng hợp, không chặn). */
  batBuoc: boolean;
}

export interface DeadlinesConfig {
  loaiBaoHiem: InsuranceKind[];
  /** Nhắc trước hạn sửa chữa bảo hành mấy ngày. Quá hạn thì luôn nhắc. */
  nhacSuaChuaTruocNgay: number;
}

/** Bộ mặc định TẠM (CHUA-DOI-CHIEU, chưa có văn bản gốc trong docs/van-ban-goc): quản trị sửa được qua API cấu hình. */
export const DEFAULT_DEADLINES_CONFIG: DeadlinesConfig = {
  loaiBaoHiem: [
    { ma: 'CONG_TRINH', ten: 'Bảo hiểm công trình trong thời gian xây dựng', benCoNghiaVuMacDinh: 'CHU_DAU_TU', batBuoc: true },
    { ma: 'NGUOI_LAO_DONG', ten: 'Bảo hiểm đối với người lao động thi công trên công trường', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true },
    { ma: 'BEN_THU_BA', ten: 'Bảo hiểm trách nhiệm dân sự đối với bên thứ ba', benCoNghiaVuMacDinh: 'NHA_THAU', batBuoc: true },
    { ma: 'TNNN_TU_VAN', ten: 'Bảo hiểm trách nhiệm nghề nghiệp tư vấn', benCoNghiaVuMacDinh: 'TU_VAN', batBuoc: false },
    { ma: 'KHAC', ten: 'Bảo hiểm khác', benCoNghiaVuMacDinh: 'KHAC', batBuoc: false },
  ],
  nhacSuaChuaTruocNgay: 3,
};

const isObligor = (v: unknown): v is InsuranceObligor => (INSURANCE_OBLIGORS as readonly unknown[]).includes(v);

/** Đọc cấu hình đã lưu; phần thiếu hoặc sai kiểu lấy giá trị mặc định. Mã loại trùng thì giữ dòng đầu. */
export function deadlinesConfigFrom(value: unknown): DeadlinesConfig {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const kinds: InsuranceKind[] = [];
  if (Array.isArray(v.loaiBaoHiem)) {
    for (const raw of v.loaiBaoHiem as unknown[]) {
      const k = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      if (typeof k.ma !== 'string' || !k.ma.trim() || typeof k.ten !== 'string' || !k.ten.trim() || kinds.some((x) => x.ma === k.ma)) continue;
      kinds.push({ ma: k.ma.trim(), ten: k.ten.trim(), benCoNghiaVuMacDinh: isObligor(k.benCoNghiaVuMacDinh) ? k.benCoNghiaVuMacDinh : 'KHAC', batBuoc: k.batBuoc === true });
    }
  }
  const days = v.nhacSuaChuaTruocNgay;
  return {
    loaiBaoHiem: kinds.length ? kinds : DEFAULT_DEADLINES_CONFIG.loaiBaoHiem.map((k) => ({ ...k })),
    nhacSuaChuaTruocNgay: typeof days === 'number' && Number.isInteger(days) && days >= 0 && days <= 60 ? days : DEFAULT_DEADLINES_CONFIG.nhacSuaChuaTruocNgay,
  };
}

const vnDate = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

// ---------------------------------------------------------------- Bảo hiểm (PL-12)

export interface PolicyLike {
  kindCode: string;
  status: 'HIEU_LUC' | 'DA_KET_THUC' | 'HUY';
  startDate: Date;
  endDate: Date;
}

/** Hợp đồng bảo hiểm đang có hiệu lực tại ngày `at`: chưa kết thúc, chưa hủy, ngày nằm trong thời hạn (tính cả ngày cuối). */
export function policyInForce(p: PolicyLike, at: Date): boolean {
  return p.status === 'HIEU_LUC' && daysBetween(p.startDate, at) >= 0 && daysBetween(at, p.endDate) >= 0;
}

/** Trạng thái thực tế: còn HIEU_LUC trên sổ nhưng đã qua ngày hết hạn thì là HET_HAN. */
export function effectivePolicyStatus(p: PolicyLike, at: Date): 'HIEU_LUC' | 'HET_HAN' | 'CHUA_HIEU_LUC' | 'DA_KET_THUC' | 'HUY' {
  if (p.status !== 'HIEU_LUC') return p.status;
  if (daysBetween(at, p.endDate) < 0) return 'HET_HAN';
  return daysBetween(p.startDate, at) < 0 ? 'CHUA_HIEU_LUC' : 'HIEU_LUC';
}

/** PL-12: theo từng loại trong danh mục, dự án đang có mấy hợp đồng còn hiệu lực; loại bắt buộc mà không có thì cảnh báo. */
export function insuranceCoverage(kinds: readonly InsuranceKind[], policies: readonly PolicyLike[], at: Date) {
  return kinds.map((k) => {
    const soHopDongHieuLuc = policies.filter((p) => p.kindCode === k.ma && policyInForce(p, at)).length;
    return { ...k, soHopDongHieuLuc, thieu: k.batBuoc && soHopDongHieuLuc === 0 };
  });
}

// ---------------------------------------------------------------- Kiểm định thiết bị (PL-11, TC-PL-011)

export interface InspectionLike {
  id: string;
  inspectionType: string;
  inspectedDate: Date;
  expiryDate: Date;
  result: 'DAT' | 'KHONG_DAT';
  createdAt: Date;
}

/** Lần kiểm định đang tính của từng loại kiểm định: lần có ngày kiểm định muộn nhất (cùng ngày thì lần ghi sau). */
export function latestInspections<T extends InspectionLike>(inspections: readonly T[]): T[] {
  const latest = new Map<string, T>();
  for (const i of inspections) {
    const cur = latest.get(i.inspectionType);
    if (!cur || i.inspectedDate > cur.inspectedDate || (i.inspectedDate.getTime() === cur.inspectedDate.getTime() && i.createdAt > cur.createdAt)) latest.set(i.inspectionType, i);
  }
  return [...latest.values()].sort((a, b) => a.inspectionType.localeCompare(b.inspectionType, 'vi'));
}

export const NOT_ELIGIBLE_LABEL = 'Không đủ điều kiện sử dụng';

export interface Eligibility {
  tinhTrang: 'DU_DIEU_KIEN' | 'KHONG_DU_DIEU_KIEN' | 'KHONG_CAN_KIEM_DINH';
  duDieuKienSuDung: boolean;
  nhan: string;
  lyDo: string[];
}

/**
 * PL-11, TC-PL-011: thiết bị thuộc diện kiểm định mà chưa có kiểm định, kiểm định không đạt, hoặc kiểm định HẾT HẠN thì hiện
 * "Không đủ điều kiện sử dụng". Đúng ngày hết hạn vẫn còn hạn; từ ngày hôm sau là hết hạn. Chỉ hiển thị và nhắc, không chặn.
 */
export function equipmentEligibility(equipment: { requiresInspection: boolean }, inspections: readonly InspectionLike[], at: Date): Eligibility {
  if (!equipment.requiresInspection) return { tinhTrang: 'KHONG_CAN_KIEM_DINH', duDieuKienSuDung: true, nhan: 'Không thuộc diện kiểm định', lyDo: [] };
  const latest = latestInspections(inspections);
  const reasons: string[] = [];
  if (latest.length === 0) reasons.push('Chưa có kết quả kiểm định.');
  for (const i of latest) {
    if (i.result === 'KHONG_DAT') reasons.push(`Kiểm định ${i.inspectionType} không đạt (ngày ${vnDate(i.inspectedDate)}).`);
    else if (daysBetween(at, i.expiryDate) < 0) reasons.push(`Kiểm định ${i.inspectionType} hết hạn từ ngày ${vnDate(i.expiryDate)}.`);
  }
  return reasons.length
    ? { tinhTrang: 'KHONG_DU_DIEU_KIEN', duDieuKienSuDung: false, nhan: NOT_ELIGIBLE_LABEL, lyDo: reasons }
    : { tinhTrang: 'DU_DIEU_KIEN', duDieuKienSuDung: true, nhan: 'Còn hạn kiểm định', lyDo: [] };
}

// ---------------------------------------------------------------- Bảo hành (PL-19, TC-PL-013)

export interface WarrantyLike {
  status: 'DANG_BAO_HANH' | 'DA_XAC_NHAN_HOAN_THANH' | 'HUY';
  endDate: Date;
  scope: string;
}

/** Đã qua ngày cuối của thời hạn bảo hành mà chưa có xác nhận hoàn thành. */
export function warrantyExpiredUnconfirmed(w: WarrantyLike, at: Date): boolean {
  return w.status === 'DANG_BAO_HANH' && daysBetween(at, w.endDate) < 0;
}

/**
 * PL-19, TC-PL-013: điều kiện để hoàn trả tiền giữ lại, giải tỏa bảo lãnh bảo hành của một hợp đồng.
 * Hết thời hạn bảo hành KHÔNG tự coi là xong: mọi đợt bảo hành (chưa hủy) của hợp đồng phải có xác nhận hoàn thành.
 * Hợp đồng chưa khai báo bảo hành thì không có gì để đối chiếu (`coBaoHanh: false`).
 */
export function warrantyReleaseState(warranties: readonly WarrantyLike[], at: Date) {
  const active = warranties.filter((w) => w.status !== 'HUY');
  const pending = active.filter((w) => w.status === 'DANG_BAO_HANH');
  const expired = pending.filter((w) => warrantyExpiredUnconfirmed(w, at));
  const message = !active.length
    ? 'Hợp đồng chưa khai báo thời hạn bảo hành.'
    : !pending.length
      ? 'Mọi đợt bảo hành của hợp đồng đã có xác nhận hoàn thành bảo hành.'
      : expired.length
        ? `Đã hết thời hạn bảo hành nhưng chưa có xác nhận hoàn thành bảo hành (${expired.map((w) => w.scope).join('; ')}). Hết hạn không tự coi là hoàn thành bảo hành.`
        : `Còn trong thời hạn bảo hành, chưa có xác nhận hoàn thành bảo hành (${pending.map((w) => w.scope).join('; ')}).`;
  return { coBaoHanh: active.length > 0, daXacNhanHet: active.length > 0 && pending.length === 0, soChuaXacNhan: pending.length, soHetHanChuaXacNhan: expired.length, thongDiep: message };
}

/** Khóa của một lần nhắc: cùng một mục, cùng một mốc thì cùng khóa — để lớp gửi nhắc (M7-2) không gửi trùng trong một mốc. */
export function reminderKey(loai: string, id: string, muc: { kind: 'QUA_HAN' } | { kind: 'MOC'; moc: number }): string {
  return `${loai}:${id}:${muc.kind === 'QUA_HAN' ? 'QUA_HAN' : `MOC-${muc.moc}`}`;
}
