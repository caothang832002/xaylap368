// M13-8 (docs/49 mục 3.4, 4.10; kiểm thử 11): hàm thuần của điều động — chồng ngày, trùng lịch, nơi đang ở theo ngày, luồng trạng
// thái, khối "sắp về – sắp đi" của một dự án. Không truy cập cơ sở dữ liệu.

export type ResourceKind = 'MAY' | 'TO_DOI' | 'CONG_NHAN' | 'NHAN_VIEN';
export type AssignmentStatus = 'KE_HOACH' | 'XAC_NHAN' | 'DANG_O' | 'KET_THUC' | 'HUY';

export const DAY_MS = 86_400_000;
export const dayNo = (d: Date) => Math.floor(d.getTime() / DAY_MS);

export interface AssignmentLike {
  id: string;
  projectId: string;
  kind: ResourceKind;
  /** Mã đối tượng (máy, tổ, công nhân). */
  targetId: string;
  fromDate: Date;
  toDate: Date | null;
  status: AssignmentStatus;
  /** M19-3: tỷ lệ thời gian (phần vạn) — chỉ điều động NHAN_VIEN dùng; thiếu = 10.000. */
  timeShareBp?: number;
}

/** M19-3 (docs/52 mục 4.3): toàn thời gian = 10.000 phần vạn. */
export const FULL_TIME_SHARE_BP = 10_000;
const shareOf = (a: { timeShareBp?: number }) => a.timeShareBp ?? FULL_TIME_SHARE_BP;

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = { KE_HOACH: 'Kế hoạch', XAC_NHAN: 'Đã xác nhận', DANG_O: 'Đang ở', KET_THUC: 'Kết thúc', HUY: 'Đã hủy' };
/** Điều động "giữ chỗ" của đối tượng: tính vào nơi đang ở. */
export const HOLDING_STATUSES: readonly AssignmentStatus[] = ['XAC_NHAN', 'DANG_O'];

/**
 * Luồng trạng thái. KE_HOACH → XAC_NHAN (khi không còn trùng) hoặc HUY; XAC_NHAN → DANG_O (đã đến), KE_HOACH (trả về kế hoạch để sửa),
 * KET_THUC, HUY; DANG_O → KET_THUC. KET_THUC, HUY là trạng thái cuối.
 */
export const ASSIGNMENT_TRANSITIONS: Record<AssignmentStatus, readonly AssignmentStatus[]> = {
  KE_HOACH: ['XAC_NHAN', 'HUY'],
  XAC_NHAN: ['DANG_O', 'KE_HOACH', 'KET_THUC', 'HUY'],
  DANG_O: ['KET_THUC'],
  KET_THUC: [],
  HUY: [],
};

export function assignmentTransitionProblem(from: AssignmentStatus, to: AssignmentStatus): string | null {
  if (from === to) return `Điều động đang ở trạng thái "${ASSIGNMENT_STATUS_LABELS[from]}".`;
  return ASSIGNMENT_TRANSITIONS[from].includes(to) ? null : `Không chuyển được điều động từ "${ASSIGNMENT_STATUS_LABELS[from]}" sang "${ASSIGNMENT_STATUS_LABELS[to]}".`;
}

/** Hai khoảng ngày (tính cả hai đầu; đến ngày null = mở) có chung ít nhất một ngày không. */
export function rangesOverlap(a: { fromDate: Date; toDate: Date | null }, b: { fromDate: Date; toDate: Date | null }): boolean {
  const aEnd = a.toDate ? dayNo(a.toDate) : Number.MAX_SAFE_INTEGER;
  const bEnd = b.toDate ? dayNo(b.toDate) : Number.MAX_SAFE_INTEGER;
  return dayNo(a.fromDate) <= bEnd && dayNo(b.fromDate) <= aEnd;
}

/**
 * Trùng lịch (docs/49 mục 4.10): điều động khác của CÙNG đối tượng (cùng loại, cùng mã), không HUY, không KET_THUC, chồng ngày.
 * Điều động đã kết thúc không còn giữ đối tượng nên không tính. Điều lẻ một công nhân và điều cả tổ của người đó không so với nhau.
 */
export function conflictsOf<T extends AssignmentLike>(target: Pick<AssignmentLike, 'id' | 'kind' | 'targetId' | 'fromDate' | 'toDate' | 'timeShareBp'>, others: readonly T[]): T[] {
  const overlapping = others.filter((o) => o.id !== target.id && o.kind === target.kind && o.targetId === target.targetId && o.status !== 'HUY' && o.status !== 'KET_THUC' && rangesOverlap(o, target));
  // M19-3 (docs/52 mục 4.3): nhân viên được kiêm nhiệm — chỉ trùng khi tổng tỷ lệ thời gian của các điều động phủ cùng một ngày > 10.000.
  if (target.kind === 'NHAN_VIEN' && maxShareSum(target, overlapping) <= FULL_TIME_SHARE_BP) return [];
  return overlapping;
}

/**
 * M19-3: tổng tỷ lệ thời gian lớn nhất trong khoảng ngày của `target` (gồm chính nó) khi cộng các điều động chồng ngày `overlapping`.
 * Tổng chỉ tăng ở ngày bắt đầu của một điều động nên chỉ cần xét các ngày bắt đầu nằm trong khoảng của `target`.
 */
export function maxShareSum(target: Pick<AssignmentLike, 'fromDate' | 'toDate' | 'timeShareBp'>, overlapping: readonly Pick<AssignmentLike, 'fromDate' | 'toDate' | 'timeShareBp'>[]): number {
  const start = dayNo(target.fromDate);
  const end = target.toDate ? dayNo(target.toDate) : Number.MAX_SAFE_INTEGER;
  const points = [start, ...overlapping.map((o) => dayNo(o.fromDate))].filter((n) => n >= start && n <= end);
  let max = 0;
  for (const n of points) {
    let sum = shareOf(target);
    for (const o of overlapping) if (dayNo(o.fromDate) <= n && (o.toDate === null || dayNo(o.toDate) >= n)) sum += shareOf(o);
    max = Math.max(max, sum);
  }
  return max;
}

/** Nơi đối tượng đang ở tại ngày `at`: dự án của điều động XAC_NHAN/DANG_O phủ ngày đó (nhiều cái thì cái bắt đầu muộn nhất). */
export function locationAt(assignments: readonly AssignmentLike[], at: Date): string | null {
  const n = dayNo(at);
  const covering = assignments
    .filter((a) => HOLDING_STATUSES.includes(a.status) && dayNo(a.fromDate) <= n && (a.toDate === null || dayNo(a.toDate) >= n))
    .sort((a, b) => b.fromDate.getTime() - a.fromDate.getTime());
  return covering[0]?.projectId ?? null;
}

export interface Movement<T extends AssignmentLike> {
  huong: 'DEN' | 'DI';
  ngay: Date;
  assignment: T;
}

/**
 * Khối "Sắp về – sắp đi" của dự án trong `days` ngày kể từ `at` (tính cả hai đầu), chỉ điều động không HUY, không KET_THUC:
 * - DEN: điều động về dự án này bắt đầu trong khoảng;
 * - DI: điều động về dự án này kết thúc (đến ngày) trong khoảng; hoặc điều động sang dự án KHÁC bắt đầu trong khoảng của một đối tượng
 *   đang ở dự án này vào ngày trước khi đi.
 * Xếp theo ngày, rồi đến trước đi. Hết hạn ở đây ngày d rồi sang dự án khác ngày d + 1 chỉ hiện một dòng (dòng có dự án đích).
 */
export function upcomingMovements<T extends AssignmentLike>(all: readonly T[], projectId: string, at: Date, days: number): Movement<T>[] {
  const start = dayNo(at);
  const end = start + days - 1;
  const inWindow = (d: Date | null) => d !== null && dayNo(d) >= start && dayNo(d) <= end;
  const live = all.filter((a) => a.status !== 'HUY' && a.status !== 'KET_THUC');
  const out: Movement<T>[] = [];
  for (const a of live) {
    if (a.projectId === projectId) {
      if (inWindow(a.fromDate)) out.push({ huong: 'DEN', ngay: a.fromDate, assignment: a });
      if (inWindow(a.toDate)) out.push({ huong: 'DI', ngay: a.toDate!, assignment: a });
    } else if (inWindow(a.fromDate)) {
      const same = all.filter((o) => o.kind === a.kind && o.targetId === a.targetId);
      const before = new Date((dayNo(a.fromDate) - 1) * DAY_MS);
      if (locationAt(same, before) === projectId) out.push({ huong: 'DI', ngay: a.fromDate, assignment: a });
    }
  }
  // Một lần chuyển đi có thể hiện hai lần: điều động ở đây hết hạn ngày d và điều động sang dự án khác bắt đầu ngày d + 1 — giữ dòng có
  // dự án đích, bỏ dòng "hết hạn".
  const deduped = out.filter(
    (m) =>
      !(m.huong === 'DI' && m.assignment.projectId === projectId && out.some((o) => o.huong === 'DI' && o.assignment.projectId !== projectId && o.assignment.kind === m.assignment.kind && o.assignment.targetId === m.assignment.targetId && dayNo(o.ngay) === dayNo(m.ngay) + 1)),
  );
  return deduped.sort((x, y) => x.ngay.getTime() - y.ngay.getTime() || (x.huong === y.huong ? 0 : x.huong === 'DEN' ? -1 : 1));
}
