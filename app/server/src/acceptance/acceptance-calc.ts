// M3-1 (docs/42 mục 2, 3): hàm thuần cho nghiệm thu — lũy kế, gợi ý khối lượng kéo từ nhật ký, cảnh báo.
// Khối lượng tính bằng số nguyên × 10.000 (bigint) như BOQ và nhật ký, không qua số thực. Không có đơn giá ở đây.
import { sumByLine, type LineQuantity } from '../diary/diary-progress.js';
import { formatQuantity } from '../money/money.js';

export type AcceptanceStatus = 'NHAP' | 'CHO_KY' | 'DA_KY' | 'HUY';
export type AcceptanceConclusion = 'DAT' | 'DAT_CO_DIEU_KIEN' | 'KHONG_DAT';
export type AcceptanceType = 'CONG_VIEC' | 'GIAI_DOAN' | 'HOAN_THANH' | 'NOI_BO';

/**
 * Biên bản được tính vào LŨY KẾ NGHIỆM THU: đã ký, kết luận đạt hoặc đạt có điều kiện, và không phải nghiệm thu nội bộ
 * (nội bộ chỉ là bước của nhà thầu trước khi mời nghiệm thu chính thức). Khối lượng không đạt không tính (docs/42 mục 6, bài 2).
 * Việc "đạt có điều kiện có được tính cho thanh toán không" là cấu hình hợp đồng của M4; ở đây mặc định có.
 */
export function countsAsAccepted(record: { status: AcceptanceStatus; conclusion: AcceptanceConclusion | null; type: AcceptanceType }): boolean {
  return record.status === 'DA_KY' && record.type !== 'NOI_BO' && (record.conclusion === 'DAT' || record.conclusion === 'DAT_CO_DIEU_KIEN');
}

/** Biên bản chính thức đang làm dở (nháp, chờ ký): khối lượng đã "giữ chỗ", không gợi ý lại lần nữa. */
export function isInProgress(record: { status: AcceptanceStatus; type: AcceptanceType }): boolean {
  return record.type !== 'NOI_BO' && (record.status === 'NHAP' || record.status === 'CHO_KY');
}

export interface SuggestionRow {
  lineKey: string;
  contractQuantity: bigint;
  /** Lũy kế theo nhật ký đã xác nhận. */
  diaryCumulative: bigint;
  /** Lũy kế đã nghiệm thu (biên bản đã ký, đạt). */
  accepted: bigint;
  /** Đang nằm trong biên bản nháp, chờ ký. */
  inProgress: bigint;
  /** Gợi ý cho đợt này = nhật ký đã xác nhận − đã nghiệm thu − đang nghiệm thu, không âm. */
  suggested: bigint;
}

/** Kéo khối lượng từ nhật ký: mỗi dòng BOQ còn bao nhiêu đã làm (nhật ký đã xác nhận) mà chưa nghiệm thu. */
export function suggestionRows(contract: readonly LineQuantity[], diaryDone: readonly LineQuantity[], accepted: readonly LineQuantity[], inProgress: readonly LineQuantity[]): SuggestionRow[] {
  const done = sumByLine(diaryDone);
  const acc = sumByLine(accepted);
  const doing = sumByLine(inProgress);
  return contract.map((c) => {
    const d = done.get(c.lineKey) ?? 0n;
    const a = acc.get(c.lineKey) ?? 0n;
    const p = doing.get(c.lineKey) ?? 0n;
    const rest = d - a - p;
    return { lineKey: c.lineKey, contractQuantity: c.quantity, diaryCumulative: d, accepted: a, inProgress: p, suggested: rest > 0n ? rest : 0n };
  });
}

export interface AcceptanceLineCheck {
  lineKey: string;
  /** Lũy kế nghiệm thu nếu tính cả biên bản này. */
  cumulative: bigint;
  overDiary: boolean;
  /** Vượt khối lượng hợp đồng: đánh dấu "chờ phát sinh". */
  pendingVariation: boolean;
  warnings: string[];
}

/**
 * Cảnh báo của một biên bản (docs/42 mục 3), KHÔNG chặn lưu:
 * - lũy kế nghiệm thu (đã ký trước đó + biên bản này) vượt lũy kế nhật ký đã xác nhận;
 * - vượt khối lượng hợp đồng: cảnh báo và đánh dấu "chờ phát sinh".
 */
export function checkAcceptanceLines(
  contract: readonly (LineQuantity & { description: string })[],
  diaryDone: readonly LineQuantity[],
  acceptedBefore: readonly LineQuantity[],
  thisRecord: readonly LineQuantity[],
): AcceptanceLineCheck[] {
  const done = sumByLine(diaryDone);
  const before = sumByLine(acceptedBefore);
  const mine = sumByLine(thisRecord);
  const info = new Map(contract.map((c) => [c.lineKey, c]));
  return [...mine.entries()].map(([lineKey, quantity]) => {
    const line = info.get(lineKey);
    const name = line?.description ?? 'Dòng BOQ không có trong phiên bản hợp đồng hiệu lực';
    const cumulative = (before.get(lineKey) ?? 0n) + quantity;
    const diary = done.get(lineKey) ?? 0n;
    const overDiary = cumulative > diary;
    const pendingVariation = line ? cumulative > line.quantity : true;
    const warnings: string[] = [];
    if (overDiary) warnings.push(`Dòng BOQ "${name}": lũy kế nghiệm thu ${formatQuantity(cumulative)} vượt lũy kế nhật ký đã xác nhận ${formatQuantity(diary)}.`);
    if (!line) warnings.push(`Dòng BOQ của biên bản không có trong phiên bản hợp đồng hiệu lực tại ngày nghiệm thu: chờ phát sinh.`);
    else if (pendingVariation) warnings.push(`Dòng BOQ "${name}": lũy kế nghiệm thu ${formatQuantity(cumulative)} vượt khối lượng hợp đồng ${formatQuantity(line.quantity)}: chờ phát sinh.`);
    return { lineKey, cumulative, overDiary, pendingVariation, warnings };
  });
}
