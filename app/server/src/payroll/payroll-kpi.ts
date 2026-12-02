// M20-6c (docs/53 mục 3.3, 4.6; kiểm thử M20 số 12 phần thưởng): gợi ý thưởng từ KPI cá nhân sang kỳ lương M19.
// Đây là QUY CHẾ NỘI BỘ của 368 (bảng `kpiCaNhan.thuong`), không phải quy tắc pháp lý; không chặn gì.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02; docs/53 mục 7 câu hỏi 5 "thưởng tính bằng hệ số hay số tiền, trả theo kỳ lương nào"):
// - Bộ KPI dùng cho mỗi nhân viên: bộ cá nhân DA_DUYET có ngày cuối kỳ muộn nhất không sau ngày cuối tháng lương, CHƯA được lấy vào mục
//   thưởng của kỳ lương khác (PayrollLineItem.kpiScorecardId) — một kỳ KPI chỉ vào một kỳ lương.
// - Xếp loại: theo bảng xếp loại hiệu lực tại ngày cuối kỳ KPI và tổng điểm đã duyệt (như màn hình KPI cá nhân).
// - Số tiền: dòng bảng thưởng có `soTien` thì lấy số tiền đó; không có thì hệ số (phần vạn) × lương hợp đồng tháng của đoạn hợp đồng cuối
//   trong tháng, làm tròn MỘT lần theo quy tắc làm tròn của thành phần lương (mặc định nửa lên đến 1 đồng). Lương hợp đồng không theo tháng
//   thì không tính hệ số được — bỏ qua, báo lý do.
// - Nguồn: bảng thưởng đã được ban giám đốc duyệt (M14 loại BANG_THUONG_KPI, `thuongDaDuyet`) → TINH; chưa → GOI_Y_CHUA_XAC_NHAN.
// - Mục đã sửa tay giữ nguyên (không ghi đè); dòng của chính người lập không lấy (người lập không sửa dòng của mình).
import { roundMoney, type RoundingRule } from '../money/money.js';
import type { ContractSegment } from './payroll-calc.js';

export interface BonusEntry {
  xepLoai: string;
  heSoPhanVan: number | null;
  soTien: string | null;
}

export type BonusOutcome = { amount: bigint } | { problem: string };

/** Số tiền thưởng của một xếp loại theo bảng thưởng (hàm thuần). */
export function kpiBonusAmount(table: readonly BonusEntry[], grade: string | null, lastSegment: Pick<ContractSegment, 'luong' | 'donViLuong'> | null, rounding: RoundingRule): BonusOutcome {
  if (grade === null) return { problem: 'Bộ KPI chưa có xếp loại (bảng xếp loại trống hoặc điểm không thuộc mức nào).' };
  const entry = table.find((t) => t.xepLoai === grade);
  if (!entry) return { problem: `Bảng thưởng không có xếp loại "${grade}".` };
  if (entry.soTien !== null) return { amount: BigInt(entry.soTien) };
  if (entry.heSoPhanVan === null) return { problem: `Dòng thưởng của xếp loại "${grade}" không có hệ số hay số tiền.` };
  if (!lastSegment) return { problem: 'Không có hợp đồng trong tháng để tính thưởng theo hệ số.' };
  if (lastSegment.donViLuong !== 'THANG') return { problem: 'Lương hợp đồng không tính theo tháng — không tính được thưởng theo hệ số.' };
  return { amount: roundMoney(lastSegment.luong * BigInt(entry.heSoPhanVan), 10_000n, rounding) };
}
