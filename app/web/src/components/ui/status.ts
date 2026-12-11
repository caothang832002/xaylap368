// GD-5 (docs/60 mục 15): một bảng ánh xạ trạng thái → màu ngữ nghĩa dùng chung cho mọi phân hệ.
// Màu ngữ nghĩa cố định:
// - dat (xanh lá): tốt / đạt / đúng hạn / hiệu lực / hoàn thành / đã duyệt / khớp / trúng
// - cho (cam): cần chú ý / chờ / sắp hạn / cảnh báo / có điều kiện / đang xử lý
// - loi (đỏ): trễ / vượt / lỗi / không đạt / từ chối / quá hạn / hết hạn / dừng / hỏng / mất
// - nhap (xám): chưa bắt đầu / nháp / hủy / không áp dụng / lưu trữ / kết thúc / ngừng dùng
// - tin (tím – xanh dương): thông tin / đang thực hiện / đang theo dõi / đã gửi / mới
import type { Tone } from './Card';

/** Phân hệ có mã trạng thái trùng chính tả tiếng Việt không dấu nhưng khác nghĩa màu. */
export type StatusDomain = 'lenhDung' | 'kyQuanTri';

export const STATUS_DOMAIN_OVERRIDES: Readonly<Record<StatusDomain, Readonly<Record<string, Tone>>>> = {
  // Lệnh dừng thi công (M2): DANG_DUNG = "Đang dừng" (đỏ), khác với "Đang dùng" ở tiến độ/thiết bị/mẫu (xanh lá).
  lenhDung: { DANG_DUNG: 'loi' },
  // Kỳ chấm công, kỳ quản trị: MO = "Đang mở" (đang làm), khác với tồn tại/yêu cầu bảo hành đang mở (cần chú ý).
  kyQuanTri: { MO: 'tin' },
};

/** Bảng ánh xạ thống nhất mọi mã trạng thái của các phân hệ (M1–M31, TQ, GL) về màu ngữ nghĩa 2.0. */
export const STATUS_TONES: Readonly<Record<string, Tone>> = {
  // Xanh lá (dat): tốt, đạt, hiệu lực, đã duyệt, đã ký, đã chốt, hoàn thành, khớp, trúng thầu.
  HIEU_LUC: 'dat',
  DAT: 'dat',
  DA_XAC_NHAN: 'dat',
  DA_DUYET: 'dat',
  DA_GHI: 'dat', // M23-2: buổi họp an toàn đầu ca đã ghi
  DA_TAO_NHAP: 'dat', // M22-7: lần đọc phiếu đã tạo phiếu nhập nháp / hóa đơn
  DA_TAO_TON_TAI: 'dat', // VC-7: xung đột mô hình BIM đã tạo tồn tại ghim trên mô hình
  DA_CHO_THI_CONG_LAI: 'dat',
  DA_KY: 'dat',
  DA_CHOT: 'dat',
  DA_CHI: 'dat',
  DUOC_CHAP_NHAN: 'dat',
  DA_GHI_SO: 'dat',
  DA_LAP: 'dat',
  DA_TRA_LOI: 'dat',
  DA_SUA: 'dat',
  DA_DONG: 'dat',
  DA_NHAN: 'dat',
  DA_GIAO: 'dat',
  DA_XEM: 'dat',
  // M22-1: trạng thái người xem ở trung tâm điều hành.
  DA_GIAO_VIEC: 'dat',
  TAM_AN: 'tin',
  DA_HACH_TOAN: 'dat',
  DA_XU_LY: 'dat',
  DA_THU_HOI: 'dat',
  DA_XAC_NHAN_HOAN_THANH: 'dat',
  DA_VAO_PHU_LUC: 'dat',
  DA_CHON: 'dat',
  DA_GIAI_THICH: 'dat',
  DA_TRU: 'dat',
  DA_HOP: 'dat',
  DA_DUYET_GUI: 'dat',
  DA_TONG_HOP: 'dat',
  DA_CHAP_NHAN: 'dat',
  DU: 'dat',
  DONG: 'dat',
  DA_CAP: 'dat', // M23-3b: giấy phép làm việc đã cấp
  DONG_Y: 'dat',
  CHAP_NHAN: 'dat', // M8-10: đợt giao nhà cung cấp đề xuất đã được phòng vật tư chấp nhận
  CHAP_THUAN: 'dat',
  CHAP_THUAN_MOT_PHAN: 'dat',
  CHAP_THUAN_CO_Y_KIEN: 'dat',
  HOAN_THANH: 'dat',
  HOAN_TAT: 'dat',
  HOAT_DONG: 'dat',
  HIEN_HANH: 'dat',
  HOP_LE: 'dat',
  KHOP: 'dat',
  TRUNG: 'dat',
  THANH_CONG: 'dat',
  SAN_SANG: 'dat',
  CHINH_THUC: 'dat',
  BINH_THUONG: 'dat',
  CO_MAT: 'dat',
  CO_KET_QUA: 'dat', // M31-2: mẫu thí nghiệm đã có kết luận mọi tuổi
  TOT: 'dat',
  XONG: 'dat',
  THAM_DU: 'dat',
  CO_MANG: 'dat',
  CO_TIN_HIEU_LAI: 'dat',
  DANG_DUNG: 'dat',
  XAC_NHAN: 'dat',
  DUNG_HAN: 'dat',
  TRONG_HAN: 'dat',
  PHAP_CHE_XAC_NHAN: 'dat',

  // Cam (cho): cần chú ý, chờ duyệt/ký/xác nhận/trả lời, sắp đến hạn, cảnh báo, có điều kiện, giữ lại.
  CANH_BAO: 'cho',
  CAN_DUYET: 'cho',
  CAN_XEM_XET: 'cho',
  CAN_BO_SUNG: 'cho',
  CAN_XU_LY: 'cho',
  CAN_SUA: 'cho',
  CAN_HUY: 'cho',
  CHO_KY: 'cho',
  CHO_KY_NHAN: 'cho',
  CHO_DUYET: 'cho',
  CHO_DUYET_KET_QUA: 'cho',
  CHO_XAC_NHAN: 'cho',
  // M23-5: sự cố đã tiếp nhận, đang điều tra, chờ duyệt kết luận — cần chú ý.
  DA_TIEP_NHAN: 'cho',
  DANG_DIEU_TRA: 'cho',
  CHO_DUYET_KET_LUAN: 'cho',
  CHO_KIEM: 'cho', // M22-7: lần đọc phiếu chờ người kiểm
  CHO_TRA_LOI: 'cho',
  CHO_LAP: 'cho',
  CHO_DANH_GIA: 'cho',
  CHO_NGHIEM_THU: 'cho',
  CHO_QUYET_DINH: 'cho',
  CHO_NHAN: 'cho',
  CHO_PHU_TUNG: 'cho',
  CHO_XEM: 'cho',
  DANG_XEM_XET: 'cho',
  DANG_DUYET: 'cho',
  DANG_SUA: 'cho',
  DANG_CHUYEN: 'cho',
  DANG_DEM: 'cho', // M31-11: phiên kiểm kê công cụ đang đếm
  DANG_BAO_HANH: 'cho',
  CHUA_XAC_DINH: 'cho',
  CHUA_KIEM: 'cho',
  CHUA_TRA_LOI: 'cho',
  CHUA_CHAC: 'cho',
  DAT_CO_DIEU_KIEN: 'cho',
  DAT_MOT_PHAN: 'cho',
  GIU_LAI: 'cho',
  SAP_HET_HAN: 'cho',
  SAP_DEN_HAN: 'cho',
  DEN_HAN: 'cho',
  TAM_DUNG: 'cho',
  CHO_CAP: 'cho', // M23-3b: giấy phép làm việc chờ cấp
  TAM_NGHI: 'cho',
  TAM_TAT: 'cho',
  THU_VIEC: 'cho',
  TRINH_LAI: 'cho',
  NHAN_THIEU: 'cho',
  CO_LOI: 'cho',
  DE_XUAT: 'cho',
  KHAN: 'cho',
  CAO: 'cho',
  DONG_NHAN: 'cho',
  MO: 'cho',
  CHUA_DOI_CHIEU: 'cho',
  GPT_DE_XUAT: 'cho',

  // Đỏ (loi): trễ, vượt, quá hạn, hết hạn, lỗi, không đạt, từ chối, trả lại, chặn, dừng, hỏng, mất, trượt.
  KHONG_DAT: 'loi',
  BAO_SAI: 'nhap', // M23-5: quan sát nguồn ngoài bị báo sai (chỉ lưu để thống kê)
  CHAN: 'loi',
  HET_HAN: 'loi',
  TU_CHOI: 'loi',
  TU_CHOI_NHAN: 'loi',
  TRA_LAI: 'loi',
  KHONG_CHAP_THUAN: 'loi',
  KHONG_DUYET: 'loi',
  KHONG_DONG_Y: 'loi',
  KHONG_THAM_DU: 'loi',
  DUNG_THI_CONG: 'loi',
  QUA_HAN: 'loi',
  TRE_HAN: 'loi',
  CHAM: 'loi',
  LOI: 'loi',
  GUI: 'dat', // docs/70: nhật ký kênh nhắc đã gửi
  HONG: 'loi',
  MAT: 'loi',
  TRUOT: 'loi',
  BI_LOAI: 'loi',
  MAT_KET_NOI: 'loi',
  MAT_TIN_HIEU: 'loi',
  MAT_MANG: 'loi',
  NGHIEM_TRONG: 'loi',
  NANG: 'loi',
  DUNG_MAY: 'loi',
  THIEU: 'loi',
  VANG_KHONG_PHEP: 'loi',
  HUY_CHOT: 'loi',
  CHAM_DUT: 'loi',

  // Xám (nhap): chưa bắt đầu, nháp, hủy, không áp dụng, lưu trữ, ngừng dùng, kết thúc, đã nghỉ, bỏ qua.
  NHAP: 'nhap',
  HUY: 'nhap',
  // Lô vật tư có tem: còn trong kho, đã bàn giao.
  TON: 'tin',
  DA_BAN_GIAO: 'dat',
  DA_HUY: 'nhap',
  KHONG_AP_DUNG: 'nhap',
  CHUA_CO: 'nhap',
  CHUA_LAP: 'nhap',
  CHUA_XEM: 'nhap',
  CHUA_BAT_DAU: 'nhap',
  LUU_TRU: 'nhap',
  NGUNG_DUNG: 'nhap',
  NGUNG: 'nhap',
  HET_HIEU_LUC: 'nhap',
  THU_HOI: 'nhap',
  KET_THUC: 'nhap',
  DA_KET_THUC: 'nhap',
  DA_NGHI: 'nhap',
  DA_TRA: 'nhap',
  THAY_THE: 'nhap',
  DA_THAY: 'nhap',
  BO_QUA: 'nhap',
  MIEN: 'nhap',
  THANH_LY: 'nhap',
  KHONG_THAM_GIA: 'nhap',
  KHOA: 'nhap',
  THAP: 'nhap',
  NHE: 'nhap',
  VANG: 'nhap',

  // Tím – xanh dương (tin): thông tin, đang thực hiện, đang theo dõi, đã gửi, đã nộp, đã xuất, mới, kế hoạch.
  DANG_LAM: 'tin',
  DANG_DOC: 'tin', // M22-7: lần đọc phiếu đang đọc chữ
  DANG_THI_CONG: 'tin',
  DANG_LAP: 'tin',
  DANG_THEO_DOI: 'tin',
  DANG_XEM: 'tin',
  DANG_O: 'tin',
  DA_GUI: 'tin',
  DA_LAY_MAU: 'tin', // M31-2: mẫu thí nghiệm vừa lấy
  DA_NOP: 'tin',
  DA_XUAT: 'tin',
  DA_LAP_BIEN_BAN: 'tin',
  DA_CHUYEN_M23: 'tin',
  THEO_DOI: 'tin',
  THAM_GIA: 'tin',
  CHO_XUAT: 'tin',
  MOI: 'tin',
  KE_HOACH: 'tin',
  DU_KIEN: 'tin',
  VAN_CHAY: 'tin',
  VANG_CO_PHEP: 'tin',
  NGHI_OM: 'tin',
  DIEU_DI: 'tin',
  UY_QUYEN: 'tin',
  DA_DOI_CHIEU: 'tin',
  // M29-9: trạng thái cuộc gọi (CallStatus). DA_KET_THUC, TU_CHOI, LOI đã có ở trên.
  DANG_GOI_CHUONG: 'cho',
  DANG_DIEN_RA: 'tin',
  NHO: 'loi',
  // M28-1 (docs/61 mục 3.3): trạng thái hủy theo thời hạn lưu (DocDisposalStatus) và trích chữ (DocTextStatus) của kho hồ sơ.
  // DEN_HAN, XONG, LOI, KHONG_AP_DUNG đã có ở trên.
  KHONG: 'nhap',
  DE_NGHI_HUY: 'cho',
  DA_HUY_TEP: 'nhap',
  CHUA: 'nhap',
  DANG_XU_LY: 'cho',
  // M28-6: việc trích chữ (TextExtractionStatus). XONG, LOI đã có ở trên.
  CHO: 'cho',
  DANG_CHAY: 'cho',
  // M29-11: trạng thái ghi âm – ghi hình cuộc gọi (CallRecordingStatus). DANG_XU_LY, LOI đã có ở trên.
  DANG_GHI: 'loi',
  DA_LUU: 'dat',
  // M28-3 (docs/61 mục 3.4): trạng thái mục sổ văn thư (CorrespondenceStatus). DANG_XU_LY, DA_XU_LY, NHAP, CHO_DUYET, DA_DUYET, HUY đã có ở trên.
  MOI_VAO_SO: 'tin',
  CHO_Y_KIEN: 'cho',
  LUU_THAM_KHAO: 'nhap',
  DA_PHAT_HANH: 'dat',
};

/** Tra màu ngữ nghĩa cho một mã trạng thái từ bảng dùng chung. Không có trong bảng thì trả về `fallback` (mặc định xám). */
export function statusTone(code: string | null | undefined, domain?: StatusDomain, fallback: Tone = 'nhap'): Tone {
  if (!code) return fallback;
  if (domain) {
    const overridden = STATUS_DOMAIN_OVERRIDES[domain][code];
    if (overridden) return overridden;
  }
  return STATUS_TONES[code] ?? fallback;
}
