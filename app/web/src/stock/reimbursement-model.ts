// M32-15b (docs/67 mục 11 điểm 3): kiểu dữ liệu và hàm thuần của thẻ "Hoàn ứng đội" — đề nghị hoàn ứng gom các khoản đội trưởng tự quyết.
// Mọi số tiền là chuỗi số nguyên đồng máy chủ trả (gồm thuế GTGT); giao diện không tự cộng, không tự chọn khoản.
import type { Tone } from '../components/ui';
import { documentPath } from '../approvals/model';

export type ReimbursementStatus = 'NHAP' | 'CHO_DUYET' | 'DA_DUYET' | 'TRA_LAI' | 'HUY';

export const REIMBURSEMENT_STATUS_LABELS: Record<ReimbursementStatus, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TRA_LAI: 'Bị trả lại', HUY: 'Đã hủy' };
export const REIMBURSEMENT_STATUS_TONE: Record<ReimbursementStatus, Tone> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', TRA_LAI: 'loi', HUY: 'nhap' };

export interface ReimbursementItem {
  phienDuyetId: string;
  loai: string;
  tenLoai: string;
  chungTuId: string;
  tieuDe: string | null;
  soTien: string;
  ngay: string | null;
}

export interface ReimbursementHeader {
  id: string;
  so: string;
  tuNgay: string;
  denNgay: string;
  trangThai: ReimbursementStatus;
  tongTien: string;
  nguoiLap: { id: string; hoTen: string | null };
  trinhLuc: string | null;
}

export interface Reimbursement extends Omit<ReimbursementHeader, 'nguoiLap'> {
  duAnId: string;
  ghiChu: string | null;
  nguoiLap: { id: string; hoTen: string | null };
  nguoiQuyetDinh: { id: string; hoTen: string | null } | null;
  quyetDinhLuc: string | null;
  yKien: string | null;
  khoan: ReimbursementItem[];
  laNguoiLap: boolean;
  suaDuoc: boolean;
}

export interface ReimbursementPreview {
  khoan: ReimbursementItem[];
  tongTien: string;
}

/** Liên kết sang chứng từ gốc của một khoản (null khi loại chứng từ chưa có trang riêng, ví dụ tạm ứng lương). */
export const itemLink = (item: Pick<ReimbursementItem, 'loai' | 'chungTuId'>, projectId: string): string | null => documentPath(item.loai, item.chungTuId, projectId);

/** Kiểm kỳ trước khi gửi: đủ hai ngày, ngày đầu không sau ngày cuối. Trả lỗi tiếng Việt hoặc null. */
export function periodProblem(tuNgay: string, denNgay: string): string | null {
  if (!tuNgay || !denNgay) return 'Cần chọn ngày bắt đầu và ngày kết thúc kỳ.';
  if (tuNgay > denNgay) return 'Ngày bắt đầu kỳ phải trước hoặc bằng ngày kết thúc.';
  return null;
}
