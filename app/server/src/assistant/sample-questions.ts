// M22-4 (docs/55 mục 3.2, 4.3): BỘ CÂU HỎI MẪU mặc định — mỗi câu gắn một công cụ đọc số liệu và một bộ từ khóa cho nhà cung cấp
// MAU_CAU. Quản trị AI sửa được (bảng AssistantSampleQuestion; bảng trống = dùng bộ mặc định này). Câu mẫu gắn công cụ chưa đăng ký
// (phân hệ chưa có) hoặc công cụ người hỏi không đủ quyền thì không hiện.
import { z } from 'zod';
import type { ToolDefinition } from './types.js';

export interface SampleQuestion {
  cauHoi: string;
  congCu: string;
  /** Cụm từ khóa (có dấu hay không dấu đều được). Cụm dài khớp được nhiều điểm hơn. */
  tuKhoa: string[];
}

export const DEFAULT_SAMPLE_QUESTIONS: readonly SampleQuestion[] = [
  { cauHoi: 'Dự án nào đang chậm tiến độ, chậm ở đâu?', congCu: 'TIEN_DO_DU_AN', tuKhoa: ['tiến độ', 'chậm', 'chậm ở đâu', 'chậm tiến độ', 'hạng mục chậm'] },
  { cauHoi: 'Mốc hợp đồng nào sắp đến hoặc đã quá hạn?', congCu: 'MOC_HOP_DONG', tuKhoa: ['mốc hợp đồng', 'mốc', 'sắp đến mốc'] },
  { cauHoi: 'Mốc hợp đồng nào có nguy cơ trễ theo dự báo?', congCu: 'DU_BAO_TIEN_DO', tuKhoa: ['nguy cơ trễ', 'dự báo tiến độ', 'dự báo', 'có kịp', 'trễ mốc'] },
  { cauHoi: 'Hạng mục nào chi phí vượt dự toán?', congCu: 'CHI_PHI_DU_AN', tuKhoa: ['chi phí', 'vượt dự toán', 'dự toán'] },
  { cauHoi: 'Dự báo chi phí: ô nào có nguy cơ vượt?', congCu: 'DU_BAO_CHI_PHI', tuKhoa: ['dự báo chi phí', 'nguy cơ vượt'] },
  { cauHoi: 'Còn bao nhiêu tiền chưa thu, bao nhiêu quá hạn?', congCu: 'CONG_NO_PHAI_THU', tuKhoa: ['chưa thu', 'phải thu', 'công nợ', 'nợ đọng', 'thu hồi nợ'] },
  { cauHoi: 'Đã thu được bao nhiêu tiền tháng này?', congCu: 'CONG_NO_PHAI_THU', tuKhoa: ['đã thu', 'thu được', 'tiền về'] },
  { cauHoi: 'Giá trị đã nghiệm thu, đã thanh toán là bao nhiêu?', congCu: 'NGHIEM_THU_THANH_TOAN', tuKhoa: ['nghiệm thu', 'thanh toán', 'giá trị hợp đồng', 'xuất hóa đơn'] },
  { cauHoi: 'Sản lượng tháng này so với kế hoạch thế nào?', congCu: 'SAN_LUONG_THANG', tuKhoa: ['sản lượng', 'kế hoạch tháng', 'giá trị thực hiện'] },
  { cauHoi: 'Lãi gộp của dự án là bao nhiêu?', congCu: 'LAI_GOP_DU_AN', tuKhoa: ['lãi gộp', 'lãi', 'lợi nhuận', 'hiệu quả'] },
  { cauHoi: 'Bảo lãnh, bảo hiểm nào sắp hết hạn?', congCu: 'BAO_LANH_BAO_HIEM', tuKhoa: ['bảo lãnh', 'bảo hiểm', 'hết hạn'] },
  { cauHoi: 'Nhật ký nào chưa xác nhận?', congCu: 'NHAT_KY_CHUA_XAC_NHAN', tuKhoa: ['nhật ký', 'chưa xác nhận', 'chờ xác nhận'] },
  { cauHoi: 'Vật tư nào vượt định mức, hao hụt?', congCu: 'VAT_TU_VUOT_DINH_MUC', tuKhoa: ['vật tư', 'định mức', 'vượt định mức', 'hao hụt'] },
  { cauHoi: 'Máy nào hỏng, máy thuê nào nằm không?', congCu: 'MAY_THI_CONG', tuKhoa: ['máy', 'máy hỏng', 'máy thuê', 'thiết bị', 'nằm không', 'kiểm định'] },
  { cauHoi: 'Tồn tại, hỏi đáp nào quá hạn?', congCu: 'TON_TAI_HOI_DAP', tuKhoa: ['tồn tại', 'hỏi đáp', 'rfi'] },
  { cauHoi: 'Thay đổi hợp đồng nào đang chờ chấp thuận?', congCu: 'THAY_DOI_CHO_CHAP_THUAN', tuKhoa: ['thay đổi hợp đồng', 'phát sinh', 'gia hạn', 'chờ chấp thuận'] },
  { cauHoi: 'Việc quá hạn của đơn vị?', congCu: 'VIEC_QUA_HAN', tuKhoa: ['việc quá hạn', 'việc được giao', 'giao việc', 'công việc quá hạn'] },
  { cauHoi: 'Hôm nay cần xử lý việc gì?', congCu: 'VIEC_CAN_XU_LY', tuKhoa: ['cần xử lý', 'việc cần làm', 'cần làm gì'] },
  // M24-5: chỉ số đếm và đối chiếu camera; không có câu hỏi nào đọc ảnh camera.
  { cauHoi: 'Đối chiếu camera có dòng nào lệch, chờ xem?', congCu: 'DOI_CHIEU_CAMERA', tuKhoa: ['camera', 'đối chiếu camera', 'số camera'] },
];

export const SampleQuestionsInput = z
  .array(
    z
      .object({
        cauHoi: z.string().trim().min(3, 'Câu hỏi mẫu quá ngắn.').max(300, 'Câu hỏi mẫu không quá 300 ký tự.'),
        congCu: z.string().trim().min(2).max(60),
        tuKhoa: z.array(z.string().trim().min(1).max(80)).min(1, 'Mỗi câu hỏi mẫu cần ít nhất một từ khóa.').max(20),
      })
      .strict(),
  )
  .max(100, 'Không quá 100 câu hỏi mẫu.');

/** Câu mẫu hiện cho người hỏi: công cụ đã đăng ký (phân hệ đã có) và người hỏi được dùng. */
export function visibleSamples(samples: readonly SampleQuestion[], usableTools: readonly ToolDefinition[]): SampleQuestion[] {
  const codes = new Set(usableTools.map((t) => t.ma));
  return samples.filter((s) => codes.has(s.congCu));
}
