// docs/72 — đèn sẵn sàng kiểm tra của một công trình.
// Gom PL-05 (hồ sơ hoàn thành), PL-09 (chỉ huy trưởng), PL-11 (kiểm định), PL-12 (bảo hiểm) và lỗi soi hồ sơ (PL-81).
// CHUA-DOI-CHIEU: các mã này trong docs/10 phần lớn là GPT-DE-XUAT hoặc chưa đối chiếu. Đèn chỉ CẢNH BÁO, không chặn.
// Ngưỡng "sắp hết hạn kiểm định" là số ngày do 368 đặt khi gọi hàm, không phải hạn trong luật.

export const READINESS_LEGAL_NOTE =
  'Đèn sẵn sàng kiểm tra gom hồ sơ hoàn thành (PL-05), chỉ huy trưởng (PL-09), kiểm định (PL-11), bảo hiểm (PL-12) và lỗi đối chiếu ngày (PL-81). CHUA-DOI-CHIEU: cần người có chuyên môn duyệt danh mục. Chỉ cảnh báo, không chặn thi công hay trình hồ sơ.';

export type Light = 'XANH' | 'VANG' | 'DO' | 'CHUA_RO';

export interface ReadinessItem {
  ma: string;
  ten: string;
  den: Light;
  chiTiet: string[];
}

export interface ReadinessInput {
  /** Số mục hồ sơ bắt buộc (không tính nhóm). 0 = chưa khởi tạo danh mục. */
  hoSoBatBuoc: number;
  hoSoThieu: number;
  coChiHuy: boolean;
  /** Cảnh báo PL-09 đã có sẵn từ hàm kiểm nhân sự. Câu chứa "hết hạn" hoặc "thấp hơn" hoặc "Chưa có" coi là đỏ. */
  canhBaoChiHuy: readonly string[];
  thietBiKhongDu: readonly { ten: string; lyDo: string }[];
  thietBiSapHetHan: readonly { ten: string; soNgay: number }[];
  baoHiemThieu: readonly string[];
  soiDo: number;
  soiVang: number;
}

function worst(colors: readonly Light[]): Light {
  if (colors.includes('DO')) return 'DO';
  if (colors.includes('VANG')) return 'VANG';
  if (colors.includes('CHUA_RO')) return 'CHUA_RO';
  return 'XANH';
}

function commanderLevel(messages: readonly string[]): Light {
  if (messages.some((text) => /hết hạn|thấp hơn|chưa có chứng chỉ|chưa có ngày hết hạn/iu.test(text))) return 'DO';
  if (messages.length > 0) return 'VANG';
  return 'XANH';
}

/** Tính đèn và danh sách việc. Không đọc cơ sở dữ liệu. */
export function inspectionReadiness(input: ReadinessInput): { den: Light; nhan: string; hangMuc: ReadinessItem[]; ghiChuPhapLy: string } {
  const hoSo: ReadinessItem = input.hoSoBatBuoc === 0
    ? { ma: 'PL-05', ten: 'Hồ sơ hoàn thành', den: 'VANG', chiTiet: ['Chưa khởi tạo danh mục hồ sơ hoàn thành.'] }
    : input.hoSoThieu > 0
      ? { ma: 'PL-05', ten: 'Hồ sơ hoàn thành', den: 'DO', chiTiet: [`Còn ${input.hoSoThieu} mục bắt buộc chưa đủ.`] }
      : { ma: 'PL-05', ten: 'Hồ sơ hoàn thành', den: 'XANH', chiTiet: ['Các mục bắt buộc đã đủ hoặc không áp dụng.'] };

  const chiHuyDen = input.coChiHuy ? commanderLevel(input.canhBaoChiHuy) : 'DO';
  const chiHuy: ReadinessItem = {
    ma: 'PL-09',
    ten: 'Chỉ huy trưởng',
    den: chiHuyDen,
    chiTiet: input.coChiHuy ? (input.canhBaoChiHuy.length ? [...input.canhBaoChiHuy] : ['Không thấy cảnh báo năng lực trên dữ liệu đã nhập. Kết luận vẫn do người có trách nhiệm.']) : ['Chưa ghi chỉ huy trưởng của công trình.'],
  };

  const thietBi: ReadinessItem = input.thietBiKhongDu.length
    ? { ma: 'PL-11', ten: 'Kiểm định thiết bị', den: 'DO', chiTiet: input.thietBiKhongDu.map((row) => `${row.ten}: ${row.lyDo}`) }
    : input.thietBiSapHetHan.length
      ? { ma: 'PL-11', ten: 'Kiểm định thiết bị', den: 'VANG', chiTiet: input.thietBiSapHetHan.map((row) => `${row.ten}: còn ${row.soNgay} ngày (ngưỡng nhắc của 368, không phải hạn luật).`) }
      : { ma: 'PL-11', ten: 'Kiểm định thiết bị', den: 'XANH', chiTiet: ['Không có thiết bị đang dùng mà hết hạn kiểm định.'] };

  const baoHiem: ReadinessItem = input.baoHiemThieu.length
    ? { ma: 'PL-12', ten: 'Bảo hiểm bắt buộc', den: 'DO', chiTiet: input.baoHiemThieu.map((name) => `Thiếu hợp đồng còn hiệu lực: ${name}.`) }
    : { ma: 'PL-12', ten: 'Bảo hiểm bắt buộc', den: 'XANH', chiTiet: ['Các loại bảo hiểm đánh dấu bắt buộc trong cấu hình đều còn hiệu lực. Danh mục loại là cấu hình, chưa đối chiếu văn bản gốc.'] };

  const soiDen: Light = input.soiDo > 0 ? 'DO' : input.soiVang > 0 ? 'VANG' : 'XANH';
  const soi: ReadinessItem = {
    ma: 'PL-81',
    ten: 'Hồ sơ khớp thực tế',
    den: soiDen,
    chiTiet: [input.soiDo + input.soiVang === 0 ? 'Không thấy lệch ngày theo các quy tắc đang bật.' : `${input.soiDo} lỗi đỏ, ${input.soiVang} lỗi vàng. Mở thẻ Soi hồ sơ để xem từng dòng.`],
  };

  const hangMuc = [hoSo, chiHuy, thietBi, baoHiem, soi];
  const den = worst(hangMuc.map((item) => item.den));
  const nhan = den === 'DO' ? 'Chưa sẵn sàng' : den === 'VANG' ? 'Cần xem lại' : den === 'CHUA_RO' ? 'Chưa đủ số liệu' : 'Sẵn sàng';
  return { den, nhan, hangMuc, ghiChuPhapLy: READINESS_LEGAL_NOTE };
}
