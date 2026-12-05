// M23-10b (docs/56 mục 3.6, 4.6, 6.1; kiểm thử M23 số 11): bảng "người đang ở dự án × trạng thái huấn luyện" của thẻ Huấn luyện – Thẻ.
// - Người đang ở dự án = người được điều động (XAC_NHAN, DANG_O) phủ ngày xem: điều lẻ công nhân, tổ của công nhân, điều động nhân viên
//   (dùng lại deployedPeople của nhắc hạn M23-6b).
// - Mọi số liệu tính một lần cho cả danh sách: một truy vấn hồ sơ và chứng chỉ (peopleWithCerts), một truy vấn yêu cầu, một truy vấn loại việc,
//   một lượt tra phổ biến nội quy cho cả công nhân và nhân viên; "đủ điều kiện" gọi hàm thuần eligibility của M23-6 trong bộ nhớ
//   (không gọi API từng người).
// - "Thiếu" = chưa được phổ biến nội quy dự án, hoặc thiếu chứng chỉ theo yêu cầu chung (yêu cầu không gắn loại việc).
//   Cột loại việc nguy hiểm chỉ cho biết đủ hay chưa đủ để giao việc đó, KHÔNG tính vào "thiếu" (người không làm việc đó không bị coi là thiếu).
//   Chưa có yêu cầu nào được nhập → không ai thiếu chứng chỉ, màn hình ghi "chưa có quy định được nhập" (kiểm thử M23 số 7).
// - "Sắp hết hạn" = thẻ, chứng chỉ an toàn hết hạn trong `anToan.soNgayBaoTruocTheHetHan` ngày tới hoặc đã hết hạn (cùng hàm của nhắc hạn).
//   Loại an toàn = loại chứng chỉ mà một yêu cầu đang dùng đòi hỏi, cộng loại của thẻ đã cấp mã QR.
// Chỉ cảnh báo, không chặn chấm công hay vào cổng (PL-67, CHUA-DOI-CHIEU).
import { certificateValidOn, eligibility, expiringCertificates, type EligibilityState, type TrainingRequirementLite } from './safety-training-calc.js';
import type { CertRow, PersonRow } from './safety-training-reminders.js';

export type RosterFilter = 'thieu' | 'sap-het-han';
export const ROSTER_FILTERS: readonly RosterFilter[] = ['thieu', 'sap-het-han'];

export interface RosterCard {
  id: string;
  loai: string;
  tenLoai: string;
  so: string | null;
  ngayHetHan: string | null;
  conHan: boolean;
  coMaQr: boolean;
}

export interface RosterRow {
  khoa: string;
  congNhanId: string | null;
  nhanVienId: string | null;
  hoTen: string;
  loai: 'CONG_NHAN' | 'NHAN_VIEN';
  toDoiId: string | null;
  nhomId: string | null;
  daPhoBienNoiQuy: boolean;
  the: RosterCard[];
  /** Ngày hết hạn xa nhất của thẻ an toàn còn hạn; null khi không có thẻ còn hạn hoặc thẻ không thời hạn (xem theKhongThoiHan). */
  theConHanDen: string | null;
  theKhongThoiHan: boolean;
  sapHetHan: { loai: string; tenLoai: string; hetHan: string; conNgay: number }[];
  duDieuKienChung: EligibilityState;
  loaiViec: Record<string, EligibilityState>;
  thieu: string[];
}

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Một dòng của bảng huấn luyện – thẻ. Hàm thuần: mọi dữ liệu đã nạp sẵn. */
export function rosterRow(input: {
  person: PersonRow;
  certs: readonly CertRow[];
  requirements: readonly TrainingRequirementLite[];
  workTypeIds: readonly string[];
  safetyTypes: ReadonlySet<string>;
  inducted: boolean;
  day: Date;
  warnDays: number;
  label: (code: string) => string;
}): RosterRow {
  const { person, certs, requirements, workTypeIds, safetyTypes, inducted, day, warnDays, label } = input;
  const safetyCerts = certs.filter((c) => safetyTypes.has(c.certType));
  const valid = safetyCerts.filter((c) => certificateValidOn(c, day));
  const noExpiry = valid.some((c) => !c.expiryDate);
  const latest = valid.filter((c) => c.expiryDate).sort((a, b) => b.expiryDate!.getTime() - a.expiryDate!.getTime())[0];
  const general = eligibility(requirements, person, certs, day, null, label);
  const byWork: Record<string, EligibilityState> = {};
  for (const id of workTypeIds) byWork[id] = eligibility(requirements, person, certs, day, id, label).trangThai;
  const thieu: string[] = [];
  if (!inducted) thieu.push('Chưa được phổ biến nội quy dự án.');
  for (const y of general.yeuCau) if (!y.dat && y.lyDo) thieu.push(y.lyDo);
  return {
    khoa: person.key,
    congNhanId: person.workerId,
    nhanVienId: person.employeeId,
    hoTen: person.fullName,
    loai: person.key.startsWith('cn:') ? 'CONG_NHAN' : 'NHAN_VIEN',
    toDoiId: person.crewId,
    nhomId: person.groupId,
    daPhoBienNoiQuy: inducted,
    the: safetyCerts
      .map((c) => ({ id: c.id, loai: c.certType, tenLoai: label(c.certType), so: c.number, ngayHetHan: iso(c.expiryDate), conHan: certificateValidOn(c, day), coMaQr: Boolean(c.qrToken) }))
      .sort((a, b) => Number(b.conHan) - Number(a.conHan) || (b.ngayHetHan ?? '9999').localeCompare(a.ngayHetHan ?? '9999')),
    theConHanDen: noExpiry ? null : iso(latest?.expiryDate ?? null),
    theKhongThoiHan: noExpiry,
    sapHetHan: expiringCertificates(certs, safetyTypes, day, warnDays).map((e) => ({ loai: e.loai, tenLoai: label(e.loai), hetHan: iso(e.hetHan)!, conNgay: e.conNgay })),
    duDieuKienChung: general.trangThai,
    loaiViec: byWork,
    thieu,
  };
}

export function matchesFilter(row: RosterRow, filter: RosterFilter | null): boolean {
  if (filter === 'thieu') return row.thieu.length > 0;
  if (filter === 'sap-het-han') return row.sapHetHan.length > 0;
  return true;
}
