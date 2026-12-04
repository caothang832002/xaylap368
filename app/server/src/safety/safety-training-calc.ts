// M23-6 (docs/56 mục 3.6, 4.6; kiểm thử M23 số 7, 11): hàm thuần của huấn luyện an toàn và thẻ.
// - "Đủ điều kiện" của một người cho một loại việc tại ngày X: mọi yêu cầu huấn luyện áp cho người đó (nhóm đối tượng, nghề, chức danh,
//   loại việc) có chứng chỉ cùng loại còn hạn tại X. Chưa có yêu cầu nào áp được → "chưa có yêu cầu" (không cảnh báo). Chỉ cảnh báo,
//   không chặn chấm công hay vào cổng (PL-67, CHUA-DOI-CHIEU).
// - Mã QR: chuỗi ngẫu nhiên, không chứa họ tên hay số giấy tờ.
import { randomBytes } from 'node:crypto';

export interface TrainingRequirementLite {
  id: string;
  name: string;
  groupId: string | null;
  trade: string | null;
  jobTitleId: string | null;
  workTypeId: string | null;
  certType: string;
  retrainMonths: number | null;
  active: boolean;
}

export interface TrainingPersonLite {
  groupId: string | null;
  trade: string | null;
  jobTitleId: string | null;
}

export interface CertificateLite {
  certType: string;
  issueDate: Date | null;
  expiryDate: Date | null;
}

export type EligibilityState = 'CHUA_CO_YEU_CAU' | 'DU' | 'THIEU';

export interface EligibilityResult {
  trangThai: EligibilityState;
  yeuCau: { yeuCauId: string; ten: string; loaiChungChi: string; dat: boolean; lyDo: string | null; denHanHuanLuyenLai: boolean }[];
}

/**
 * Yêu cầu áp cho người này. Một điều kiện trống thì không giới hạn theo điều kiện đó. Yêu cầu gắn loại việc chỉ áp khi hỏi đúng loại việc;
 * hỏi không kèm loại việc thì chỉ xét yêu cầu chung.
 */
export function applicableRequirements<T extends TrainingRequirementLite>(reqs: readonly T[], person: TrainingPersonLite, workTypeId: string | null): T[] {
  return reqs.filter((r) =>
    r.active
    && (r.groupId === null || r.groupId === person.groupId)
    && (r.trade === null || r.trade === person.trade)
    && (r.jobTitleId === null || r.jobTitleId === person.jobTitleId)
    && (r.workTypeId === null || r.workTypeId === workTypeId));
}

/** Chứng chỉ còn hạn tại ngày `day` (ngày cấp trống coi như đã cấp; hạn trống = không hạn). So theo ngày. */
export function certificateValidOn(c: CertificateLite, day: Date): boolean {
  const d = dayKey(day);
  return (!c.issueDate || dayKey(c.issueDate) <= d) && (!c.expiryDate || dayKey(c.expiryDate) >= d);
}

/** Đến chu kỳ huấn luyện lại: ngày cấp + số tháng ≤ ngày xét. Chu kỳ trống hoặc chưa có ngày cấp thì không nhắc. */
export function dueForRetraining(issueDate: Date | null, months: number | null, day: Date): boolean {
  const due = retrainDueDate(issueDate, months);
  return due !== null && dayKey(due) <= dayKey(day);
}

/** M23-6b: ngày đến chu kỳ huấn luyện lại = ngày cấp + số tháng; trống khi không có chu kỳ hoặc ngày cấp. */
export function retrainDueDate(issueDate: Date | null, months: number | null): Date | null {
  if (!issueDate || !months || months <= 0) return null;
  const due = new Date(issueDate.getTime());
  due.setUTCMonth(due.getUTCMonth() + months);
  return due;
}

/**
 * M23-6b (docs/56 mục 3.7): thẻ, chứng chỉ an toàn cần nhắc — lấy chứng chỉ có hạn xa nhất của từng loại; hết hạn trong vòng `days` ngày tới
 * (hoặc đã hết hạn) thì nhắc. Có một chứng chỉ cùng loại không hạn thì không nhắc. Trả { loai, hetHan, conNgay } (conNgay âm = đã quá).
 */
export function expiringCertificates(certs: readonly CertificateLite[], types: ReadonlySet<string>, day: Date, days: number): { loai: string; hetHan: Date; conNgay: number }[] {
  const out: { loai: string; hetHan: Date; conNgay: number }[] = [];
  const today = Date.parse(`${dayKey(day)}T00:00:00.000Z`);
  for (const type of types) {
    const same = certs.filter((c) => c.certType === type);
    if (!same.length || same.some((c) => !c.expiryDate)) continue;
    const last = same.map((c) => c.expiryDate!).sort((a, b) => b.getTime() - a.getTime())[0];
    const left = Math.round((Date.parse(`${dayKey(last)}T00:00:00.000Z`) - today) / 86_400_000);
    if (left <= days) out.push({ loai: type, hetHan: last, conNgay: left });
  }
  return out;
}

export function eligibility(
  reqs: readonly TrainingRequirementLite[],
  person: TrainingPersonLite,
  certs: readonly CertificateLite[],
  day: Date,
  workTypeId: string | null,
  certLabel: (code: string) => string = (code) => code,
): EligibilityResult {
  const applied = applicableRequirements(reqs, person, workTypeId);
  if (!applied.length) return { trangThai: 'CHUA_CO_YEU_CAU', yeuCau: [] };
  const rows = applied.map((r) => {
    const same = certs.filter((c) => c.certType === r.certType);
    const valid = same.filter((c) => certificateValidOn(c, day));
    // Chứng chỉ còn hạn cấp gần nhất quyết định chu kỳ huấn luyện lại.
    const latest = [...valid].sort((a, b) => (b.issueDate?.getTime() ?? 0) - (a.issueDate?.getTime() ?? 0))[0];
    const expired = same.filter((c) => c.expiryDate && dayKey(c.expiryDate) < dayKey(day)).sort((a, b) => b.expiryDate!.getTime() - a.expiryDate!.getTime())[0];
    const lyDo = valid.length
      ? null
      : expired
        ? `${certLabel(r.certType)} đã hết hạn ngày ${vnDate(expired.expiryDate!)}.`
        : `Chưa có ${certLabel(r.certType)}.`;
    return { yeuCauId: r.id, ten: r.name, loaiChungChi: r.certType, dat: valid.length > 0, lyDo, denHanHuanLuyenLai: Boolean(latest && dueForRetraining(latest.issueDate, r.retrainMonths, day)) };
  });
  return { trangThai: rows.every((r) => r.dat) ? 'DU' : 'THIEU', yeuCau: rows };
}

/** Mã QR mới: 24 ký tự ngẫu nhiên an toàn cho đường dẫn, không mang thông tin người. */
export function newQrToken(): string {
  return randomBytes(18).toString('base64url');
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function vnDate(d: Date): string {
  const [y, m, dd] = dayKey(d).split('-');
  return `${dd}/${m}/${y}`;
}
