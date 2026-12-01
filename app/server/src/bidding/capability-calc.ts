// M17-1 (docs/51 mục M17.3, M17.4; BID-04): hàm thuần của kho hồ sơ năng lực — cấu hình `nangLuc`, lọc công trình đã làm theo tiêu chí của
// hồ sơ mời thầu, tách chứng chỉ (doanh nghiệp, nhân sự) và kiểm định máy còn hạn / hết hạn tại NGÀY ĐÓNG THẦU, gộp nhân sự chủ chốt theo tên.
// Liên quan PL-42 (hồ sơ năng lực doanh nghiệp — đề xuất, CHUA-DOI-CHIEU): chỉ lọc và cảnh báo, không chặn nghiệp vụ nào.
import { z } from 'zod';

export const CAPABILITY_SETTING_KEY = 'nangLuc';

/** Nhóm tệp minh chứng của công trình đã làm (docs/51 mục M17.3). */
export const REFERENCE_FILE_GROUPS = ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH', 'XAC_NHAN_GIA_TRI', 'KHAC'] as const;
export type ReferenceFileGroup = (typeof REFERENCE_FILE_GROUPS)[number];
/** Chứng chỉ doanh nghiệp, báo cáo tài chính năm chỉ có một nhóm tệp. */
export const SIMPLE_FILE_GROUP = 'TEP';

export const REFERENCE_FILE_GROUP_LABELS: Record<ReferenceFileGroup, string> = {
  HOP_DONG: 'Hợp đồng',
  BIEN_BAN_NGHIEM_THU_HOAN_THANH: 'Biên bản nghiệm thu hoàn thành',
  XAC_NHAN_GIA_TRI: 'Xác nhận giá trị',
  KHAC: 'Khác',
};

const CatalogItem = z.object({ ma: z.string().trim().min(1).max(40), ten: z.string().trim().min(1).max(200) }).strict();

/** Cấu hình `nangLuc` (cấu hình của 368, không phải quy định pháp lý): loại công trình, loại chứng chỉ, nhóm tệp bắt buộc khi lọc. */
export const CapabilityConfigInput = z
  .object({
    loaiCongTrinh: z.array(CatalogItem).min(1, 'Phải có ít nhất một loại công trình.').max(100),
    loaiChungChi: z.array(CatalogItem).min(1, 'Phải có ít nhất một loại chứng chỉ.').max(100),
    nhomTepBatBuoc: z.array(z.enum(REFERENCE_FILE_GROUPS)).max(REFERENCE_FILE_GROUPS.length),
  })
  .strict()
  .refine((c) => new Set(c.loaiCongTrinh.map((i) => i.ma)).size === c.loaiCongTrinh.length, { message: 'Mã loại công trình bị trùng.' })
  .refine((c) => new Set(c.loaiChungChi.map((i) => i.ma)).size === c.loaiChungChi.length, { message: 'Mã loại chứng chỉ bị trùng.' });
export type CapabilityConfig = z.infer<typeof CapabilityConfigInput>;

/** Giá trị mặc định do phiên tự động đặt (docs/51 mục 9), 368 sửa được ở cấu hình. Nhóm tệp bắt buộc theo đặc tả: hợp đồng + biên bản nghiệm thu hoàn thành. */
export const DEFAULT_CAPABILITY_CONFIG: CapabilityConfig = {
  loaiCongTrinh: [
    { ma: 'CAU', ten: 'Cầu' },
    { ma: 'DUONG', ten: 'Đường' },
    { ma: 'NUT_GIAO', ten: 'Nút giao' },
    { ma: 'HA_TANG_KY_THUAT', ten: 'Hạ tầng kỹ thuật' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  loaiChungChi: [
    { ma: 'NANG_LUC_HOAT_DONG_XAY_DUNG', ten: 'Chứng chỉ năng lực hoạt động xây dựng' },
    { ma: 'HE_THONG_QUAN_LY', ten: 'Chứng nhận hệ thống quản lý' },
    { ma: 'GIAY_PHEP', ten: 'Giấy phép' },
    { ma: 'KHAC', ten: 'Khác' },
  ],
  nhomTepBatBuoc: ['HOP_DONG', 'BIEN_BAN_NGHIEM_THU_HOAN_THANH'],
};

export function capabilityConfigOf(value: unknown): CapabilityConfig {
  const parsed = CapabilityConfigInput.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_CAPABILITY_CONFIG;
}

export type ValueBasis = 'PHAN_368' | 'HOP_DONG';

/** Tiêu chí lọc kho (docs/51 mục M17.4). Trường không có = không lọc theo trường đó. */
export interface CapabilityCriteria {
  loaiCongTrinh?: readonly string[];
  capCongTrinh?: readonly string[];
  /** Năm hoàn thành trong N năm gần nhất tính từ ngày lọc. */
  soNam?: number;
  /** Giá trị tối thiểu (đồng) theo `theoGiaTri`. */
  giaTriToiThieu?: bigint;
  theoGiaTri: ValueBasis;
  ngayLoc: Date;
}

/**
 * Năm hoàn thành sớm nhất được tính là "trong N năm gần nhất": năm của ngày lọc − N (phiên tự động quyết, docs/51 mục 9 — hồ sơ mời thầu
 * khác cách tính thì người lập đổi N). Ví dụ lọc ngày 30/11/2026, N = 5 → từ năm 2021.
 */
export function earliestCompletionYear(ngayLoc: Date, soNam: number): number {
  return ngayLoc.getUTCFullYear() - soNam;
}

export interface ReferenceRow {
  id: string;
  workType: string;
  workGrade: string | null;
  status: 'DANG_THI_CONG' | 'HOAN_THANH';
  completionYear: number | null;
  contractValue: bigint;
  shareValue: bigint;
  usableForBid: boolean;
}

export interface ReferenceVerdict<T> {
  row: T;
  /** Lý do không vào danh sách đề xuất dù khớp tiêu chí (không được phép dùng, thiếu tệp bắt buộc). */
  lyDo: string[];
}

/**
 * BID-04: lọc công trình đã làm. Bước 1 — khớp tiêu chí (loại, cấp, tình trạng HOAN_THANH, năm hoàn thành, giá trị ≥ X). Bước 2 — trong số
 * khớp tiêu chí, chỉ hồ sơ "được phép dùng" và đủ tệp minh chứng bắt buộc vào `dat`; còn lại vào `khongDat` kèm lý do (không vào danh sách).
 */
export function filterReferenceProjects<T extends ReferenceRow>(
  rows: readonly T[],
  criteria: CapabilityCriteria,
  fileGroupsOf: (id: string) => ReadonlySet<string>,
  requiredGroups: readonly ReferenceFileGroup[],
): { dat: T[]; khongDat: ReferenceVerdict<T>[] } {
  const fromYear = criteria.soNam === undefined ? null : earliestCompletionYear(criteria.ngayLoc, criteria.soNam);
  const types = criteria.loaiCongTrinh?.length ? new Set(criteria.loaiCongTrinh) : null;
  const grades = criteria.capCongTrinh?.length ? new Set(criteria.capCongTrinh) : null;
  const dat: T[] = [];
  const khongDat: ReferenceVerdict<T>[] = [];
  for (const row of rows) {
    if (row.status !== 'HOAN_THANH') continue;
    if (types && !types.has(row.workType)) continue;
    if (grades && (row.workGrade === null || !grades.has(row.workGrade))) continue;
    if (fromYear !== null && (row.completionYear === null || row.completionYear < fromYear)) continue;
    if (criteria.giaTriToiThieu !== undefined) {
      const value = criteria.theoGiaTri === 'HOP_DONG' ? row.contractValue : row.shareValue;
      if (value < criteria.giaTriToiThieu) continue;
    }
    const lyDo: string[] = [];
    if (!row.usableForBid) lyDo.push('Chưa được phép dùng cho hồ sơ dự thầu.');
    const groups = fileGroupsOf(row.id);
    const missing = requiredGroups.filter((g) => !groups.has(g));
    if (missing.length) lyDo.push(`Thiếu tệp minh chứng bắt buộc: ${missing.map((g) => REFERENCE_FILE_GROUP_LABELS[g]).join(', ')}.`);
    if (lyDo.length) khongDat.push({ row, lyDo });
    else dat.push(row);
  }
  return { dat, khongDat };
}

/** Còn hạn tại ngày đóng thầu: không có ngày hết hạn, hoặc hết hạn từ ngày đóng thầu trở đi (hết hạn đúng ngày đóng thầu vẫn dùng được). */
export function validOn(expiry: Date | null, closingDate: Date): boolean {
  return expiry === null || expiry.getTime() >= closingDate.getTime();
}

/** Tách danh sách theo hạn tại ngày đóng thầu: hết hạn trước ngày đóng thầu → "hết hạn, cần thay". */
export function splitByExpiry<T>(items: readonly T[], expiryOf: (item: T) => Date | null, closingDate: Date): { conHan: T[]; canThay: T[] } {
  const conHan: T[] = [];
  const canThay: T[] = [];
  for (const item of items) (validOn(expiryOf(item), closingDate) ? conHan : canThay).push(item);
  return { conHan, canThay };
}

/** Khóa gộp nhân sự theo tên: bỏ khoảng trắng thừa, không phân biệt hoa thường (KeyPersonnel lập theo từng dự án). */
export function personKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

export interface PersonnelRow {
  id: string;
  projectId: string;
  personName: string;
  role: string;
  certField: string | null;
  certGrade: string | null;
  certExpiry: Date | null;
}

export interface PersonSummary {
  ten: string;
  soDuAn: number;
  vaiTro: string[];
  /** Chứng chỉ hành nghề có hạn xa nhất (bản mới nhất người này có trên các dự án). */
  linhVuc: string | null;
  hang: string | null;
  hetHan: Date | null;
  coChungChi: boolean;
  /** M19-7c: dòng nhân sự chủ chốt đã nối hồ sơ nhân viên — đọc từ M19 (employeeCapabilityFacts); dòng chưa nối là null. */
  nhanVienId?: string | null;
  hoSo?: unknown;
}

/** Gộp nhân sự chủ chốt (M1, chỉ đọc) theo tên — bản tạm thời cho tới khi có hồ sơ nhân sự DS-5 (docs/52). */
export function groupPersonnel(rows: readonly PersonnelRow[]): PersonSummary[] {
  const groups = new Map<string, PersonnelRow[]>();
  for (const row of rows) {
    const key = personKey(row.personName);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const result: PersonSummary[] = [];
  for (const list of groups.values()) {
    const withCert = list.filter((r) => r.certField || r.certGrade || r.certExpiry);
    // Bản có hạn xa nhất thắng; không ghi hạn = không thời hạn (xa nhất).
    const best = [...withCert].sort((a, b) => (b.certExpiry?.getTime() ?? Number.MAX_SAFE_INTEGER) - (a.certExpiry?.getTime() ?? Number.MAX_SAFE_INTEGER))[0];
    result.push({
      ten: list[0].personName.trim().replace(/\s+/g, ' '),
      soDuAn: new Set(list.map((r) => r.projectId)).size,
      vaiTro: [...new Set(list.map((r) => r.role))].sort(),
      linhVuc: best?.certField ?? null,
      hang: best?.certGrade ?? null,
      hetHan: best?.certExpiry ?? null,
      coChungChi: Boolean(best),
    });
  }
  return result.sort((a, b) => a.ten.localeCompare(b.ten, 'vi'));
}

/** Máy cần kiểm định: hạn kiểm định = ngày hết hạn xa nhất trong các lần kiểm định đạt. Không cần kiểm định → không có hạn. */
export function inspectionExpiry(requiresInspection: boolean, inspections: readonly { expiryDate: Date; result: string }[]): { canKiemDinh: boolean; hetHan: Date | null; chuaKiemDinh: boolean } {
  if (!requiresInspection) return { canKiemDinh: false, hetHan: null, chuaKiemDinh: false };
  const passed = inspections.filter((i) => i.result === 'DAT');
  if (!passed.length) return { canKiemDinh: true, hetHan: null, chuaKiemDinh: true };
  return { canKiemDinh: true, hetHan: new Date(Math.max(...passed.map((i) => i.expiryDate.getTime()))), chuaKiemDinh: false };
}

/** Tên tệp an toàn trong tệp nén: bỏ ký tự đường dẫn và ký tự điều khiển. */
export function safeZipName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').trim();
  return cleaned.slice(0, 150) || 'tep';
}
