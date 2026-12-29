// M7-2 (docs/46 mục M7): trung tâm nhắc hạn — kiểu dữ liệu, tên loại, đường dẫn sang mục gốc, tham số lọc.
// Giao diện không tự tính hạn hay mốc: mức nhắc, số ngày, bảng đếm theo loại đều do máy chủ trả.
import { documentPath } from '../approvals/model';
import { bidReminderPath } from '../bidding/model';
import { machineReminderPath } from '../machines/model';
import { safetyReminderPath } from '../safety/desk-model';

export type ReminderKind =
  | 'BAO_LANH' | 'CHUNG_CHI' | 'BAO_HIEM' | 'KIEM_DINH' | 'BAO_HANH' | 'SUA_CHUA_BAO_HANH' | 'NHAT_KY' | 'TON_TAI_NGHIEM_THU' | 'DE_TRINH' | 'HOI_DAP' | 'TON_TAI' | 'THANH_TOAN' | 'HOA_DON'
  // M11-3 (docs/47 mục 6.6): hạn thông báo, chờ phản hồi của thay đổi hợp đồng; mốc hợp đồng chưa đạt. Màn hình nguồn: việc M11-5, M11-6.
  | 'THAY_DOI' | 'MOC_HOP_DONG'
  // M12-3 (docs/48 mục 4.3): công việc chậm, nguy cơ trễ mốc hợp đồng. Mới thêm tên loại; màn hình nguồn: việc M12-4, M12-7.
  | 'TIEN_DO'
  // M12-6 (docs/48 mục 4.6): ô hạng mục × khoản mục sắp vượt, vượt dự toán. Màn hình nguồn: việc M12-7.
  | 'CHI_PHI'
  // M13-2 (docs/49 mục 6.7): thẻ chấm công chưa duyệt quá hạn. Màn hình nguồn: việc M13-3 (chưa có trang thì không có đường dẫn).
  | 'CHAM_CONG'
  | 'MAY_THI_CONG'
  // M14-1 (docs/51 mục M14.4): chứng từ chờ duyệt quá số giờ của cấp. Màn hình nguồn (Chờ tôi duyệt): việc M14-3.
  | 'CHO_DUYET'
  // M16-1b (docs/51 mục M16.4): mẻ trộn vượt sai số cân chưa ghi cách xử lý — không thuộc dự án. Màn hình nguồn (Trạm trộn): việc M16-4.
  | 'TRAM_TRON'
  // M17-1 (docs/51 mục M17.4): chứng chỉ năng lực doanh nghiệp sắp hết hạn — không thuộc dự án. Màn hình nguồn (Hồ sơ năng lực): việc M17-4.
  | 'DAU_THAU'
  // M20-2 (docs/53 mục 4.4): nhắc việc. Việc không gắn dự án vẫn mở được. Màn hình nguồn: việc M20-3.
  | 'CONG_VIEC'
  // M19-1 (docs/52 mục 4.1, 6.9): nhân viên đã nghỉ còn tài khoản hoạt động — không thuộc dự án; mở trang Quản trị để khóa tài khoản.
  | 'NHAN_SU'
  // M21-3 (docs/54 mục 4.2): sản lượng tháng theo nhật ký dưới ngưỡng kế hoạch. Màn hình nguồn (Sản lượng): việc M21-9.
  | 'SAN_LUONG'
  // M24-7 (docs/57 mục 6.4): máy phân tích mất kết nối, camera mất tín hiệu, đối chiếu chờ xem quá 3 ngày. Màn hình nguồn: Camera của dự án.
  | 'CAMERA'
  // M23-1 (docs/56 mục 3.7): an toàn lao động (khung) — tài liệu an toàn bắt buộc chưa có bản duyệt. Màn hình nguồn (An toàn): việc M23-9.
  | 'AN_TOAN'
  // M28-5 (docs/61 mục 4.6): phiên bản bản vẽ mới duyệt còn người chưa xác nhận đã xem. Màn hình nguồn (thẻ Bản vẽ): việc M28-11.
  | 'BAN_VE'
  // Rà soát 23/12: năm loại máy chủ đã trả từ lâu mà giao diện chưa có tên (người dùng thấy mã CUOC_HOP, KHO_HO_SO…) và chưa có đường dẫn.
  // M20-7b cuộc họp; M28-14 kho hồ sơ đến hạn lưu trữ; M31 thí nghiệm chờ kết quả, công cụ dụng cụ đến hạn hiệu chuẩn, đến hạn thu hồi.
  | 'CUOC_HOP' | 'KHO_HO_SO' | 'THI_NGHIEM' | 'HIEU_CHUAN_CONG_CU' | 'THU_HOI_CONG_CU';

export type Level = { kind: 'QUA_HAN'; daysLeft: number } | { kind: 'MOC'; moc: number; daysLeft: number };

export interface Item {
  loai: ReminderKind;
  id: string;
  /** null: mục không thuộc dự án (TRAM_TRON). */
  duAnId?: string | null;
  moTa: string;
  hetHan: string;
  khoa?: string;
  muc: Level;
}

export interface Board {
  mocNgay: number[];
  cacLoai?: ReminderKind[];
  tongHop?: { tong: number; quaHan: number; sapDenHan: number; theoLoai: Partial<Record<ReminderKind, { quaHan: number; sapDenHan: number }>> };
  muc: Item[];
}

export interface NotificationRow {
  id: string;
  /** Khóa lần nhắc (loại + mục + mốc) do máy chủ trả. */
  khoa?: string;
  loai: ReminderKind;
  doiTuongId: string;
  duAnId: string | null;
  noiDung: string;
  hetHan: string;
  mucNhac: 'QUA_HAN' | 'MOC';
  moc: number | null;
  soNgayConLai: number;
  guiLuc: string;
  daDocLuc: string | null;
  /** GY-0048, GY-0049: chứng từ của phiên duyệt (chỉ thông báo "Kết quả duyệt", "Đội tự quyết"; máy chủ bản cũ không trả). */
  chungTu?: { loai: string; id: string } | null;
}

export interface Inbox {
  chuaDoc: number;
  /** GY-0048: số thông báo chưa xem theo loại (máy chủ bản cũ không trả). */
  theoLoai?: Record<string, number>;
  muc: NotificationRow[];
}

/**
 * GY-0048, GY-0049 (mở lại 29/12): đường dẫn mở từ một thông báo. "Kết quả duyệt", "Đội tự quyết" mở trang chứng từ của phiên duyệt
 * (đơn mua: dòng hàng, số tiền, khung Luồng duyệt ghi ai duyệt/trả lại, lúc nào, ý kiến); loại khác như dòng nhắc hạn.
 */
export function notificationPath(n: Pick<NotificationRow, 'loai' | 'doiTuongId' | 'duAnId' | 'khoa' | 'chungTu'>): string | null {
  if (isNotificationOnlyKind(n.loai)) return n.chungTu ? documentPath(n.chungTu.loai, n.chungTu.id, n.duAnId) : null;
  return sourcePath(n.loai, n.doiTuongId, n.duAnId, n.khoa);
}

export function isNotificationOnlyKind(loai: string): boolean {
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_ONLY_LABELS, loai);
}

/**
 * GY-0048, GY-0049: thứ tự loại ở ô lọc thông báo — "Kết quả duyệt", "Đội tự quyết" (chỉ có ở hộp thông báo) đứng đầu để người nhiều nhắc
 * hạn tìm ra ngay; các loại khác theo số chưa xem giảm dần. Loại đang chọn mà hết thông báo chưa xem vẫn giữ trong danh sách.
 */
export function notificationKindOptions(counts: Record<string, number> | undefined, selected: string): { loai: string; soLuong: number }[] {
  const entries = Object.entries(counts ?? {}).filter(([, n]) => n > 0);
  if (selected && !entries.some(([k]) => k === selected)) entries.push([selected, 0]);
  const first = Object.keys(NOTIFICATION_ONLY_LABELS);
  const rank = (k: string) => (first.includes(k) ? first.indexOf(k) : first.length);
  return entries.sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0])).map(([loai, soLuong]) => ({ loai, soLuong }));
}

export const KIND_LABELS: Record<ReminderKind, string> = {
  BAO_LANH: 'Bảo lãnh', CHUNG_CHI: 'Chứng chỉ', BAO_HIEM: 'Bảo hiểm', KIEM_DINH: 'Kiểm định thiết bị', BAO_HANH: 'Bảo hành', SUA_CHUA_BAO_HANH: 'Sửa chữa bảo hành',
  NHAT_KY: 'Nhật ký', TON_TAI_NGHIEM_THU: 'Tồn tại nghiệm thu', DE_TRINH: 'Đề trình', HOI_DAP: 'Hỏi đáp kỹ thuật', TON_TAI: 'Tồn tại', THANH_TOAN: 'Thanh toán', HOA_DON: 'Hóa đơn',
  THAY_DOI: 'Thay đổi hợp đồng', MOC_HOP_DONG: 'Mốc hợp đồng', TIEN_DO: 'Tiến độ', CHI_PHI: 'Chi phí', CHAM_CONG: 'Chấm công',
  CHO_DUYET: 'Chờ duyệt', // M14-1: chứng từ chờ duyệt quá số giờ của cấp; màn hình Chờ tôi duyệt ở việc M14-3
  TRAM_TRON: 'Trạm trộn', // M16-1b: mẻ trộn vượt sai số cân chưa xử lý (không thuộc dự án); màn hình M16-4
  DAU_THAU: 'Đấu thầu', // M17-1, M17-2: chứng chỉ năng lực doanh nghiệp, hạn nộp thầu, hạn làm rõ (không thuộc dự án); màn hình M17-4
  MAY_THI_CONG: 'Máy thi công', // M13-5: bảo dưỡng, lệnh sửa chữa, tiêu hao nhiên liệu; M13-6: máy thuê; màn hình M13-7
  CONG_VIEC: 'Công việc', // M20-2: nhắc việc; màn hình M20-3
  SAN_LUONG: 'Sản lượng', // M21-3: sản lượng tháng dưới kế hoạch; màn hình M21-9
  AN_TOAN: 'An toàn', // M23-1: tài liệu an toàn bắt buộc chưa duyệt; M23-2…M23-6 thêm nguồn; M23-9 mở trang An toàn
  BAN_VE: 'Bản vẽ', // M28-5: chưa xác nhận đã xem bản vẽ mới duyệt; màn hình M28-11
  CAMERA: 'Camera', // M24-7: máy phân tích mất kết nối, camera mất tín hiệu, đối chiếu chờ xem quá 3 ngày
  NHAN_SU: 'Nhân sự', // M19-1: nhân viên đã nghỉ còn tài khoản; M19-2 thêm hợp đồng lao động, thử việc
  CUOC_HOP: 'Cuộc họp', KHO_HO_SO: 'Kho hồ sơ', THI_NGHIEM: 'Thí nghiệm', HIEU_CHUAN_CONG_CU: 'Hiệu chuẩn công cụ', THU_HOI_CONG_CU: 'Thu hồi công cụ',
};
/**
 * Loại chỉ có ở hộp thông báo (không phải mục nhắc của trung tâm nhắc hạn, không có ô lọc). M32-15 (docs/67 mục 11 điểm 3): thông báo
 * "báo cáo" khoản đội trưởng tự quyết theo hạn mức tới Phòng Tổng hợp, PGĐ khu vực — chỉ để biết, không có trang nguồn.
 */
// GY-0041: KET_QUA_DUYET — chứng từ của mình đã duyệt xong mọi cấp hoặc bị trả lại (thông báo cho người lập, người trình).
export const NOTIFICATION_ONLY_LABELS: Record<string, string> = { TU_QUYET: 'Đội tự quyết', KET_QUA_DUYET: 'Kết quả duyệt' };
export const kindLabel = (kind: string): string => KIND_LABELS[kind as ReminderKind] ?? NOTIFICATION_ONLY_LABELS[kind] ?? kind;

/** Thứ tự loại ở ô lọc khi máy chủ (bản cũ) không trả `cacLoai`. */
export const KIND_ORDER = Object.keys(KIND_LABELS) as ReminderKind[];

/**
 * Đường dẫn sang mục gốc của một dòng nhắc (để bấm từ trung tâm nhắc hạn sang đúng phiếu). Dòng thiếu mã dự án thì trả null.
 * M7-3: bảo hiểm và bảo hành mở đúng hợp đồng bảo hiểm, đợt bảo hành; kiểm định và yêu cầu sửa chữa bảo hành mở thẻ danh sách (mã
 * của dòng nhắc là mã lần kiểm định, mã yêu cầu — không phải mã thiết bị, mã đợt bảo hành).
 */
export function sourcePath(loai: ReminderKind, id: string, duAnId?: string | null, khoa?: string): string | null {
  // M32-15: thông báo đội tự quyết chỉ để biết — mã là phiên duyệt, không có trang riêng.
  // GY-0041: thông báo kết quả duyệt — mã là phiên duyệt, không có trang riêng (nội dung đã ghi tên chứng từ).
  if ((loai as string) === 'TU_QUYET' || (loai as string) === 'KET_QUA_DUYET') return null;
  if (loai === 'BAO_LANH') return 'bao-lanh';
  if (loai === 'NHAT_KY') return `nhat-ky/${id}`;
  if (loai === 'TON_TAI_NGHIEM_THU') return `nghiem-thu/${id}`;
  // M13-3: thẻ chấm công chưa duyệt quá hạn — mở đúng thẻ.
  if (loai === 'CHAM_CONG') return `cham-cong/${id}`;
  // M13-7: máy thi công — lệnh, kế hoạch bảo dưỡng, tiêu hao, máy thuê; phân biệt theo khóa nhắc (machines/model.ts).
  if (loai === 'MAY_THI_CONG') return machineReminderPath(id, khoa);
  // M11-6: thay đổi hợp đồng mở đúng thay đổi; mốc hợp đồng mở thẻ Mốc của hợp đồng (trang `moc/<mã>` tra hợp đồng rồi chuyển tiếp).
  if (loai === 'THAY_DOI') return `thay-doi/${id}`;
  if (loai === 'MOC_HOP_DONG') return `moc/${id}`;
  // M17-4: đấu thầu — hạn nộp mở cơ hội, hạn làm rõ mở danh sách cơ hội; chứng chỉ doanh nghiệp chờ màn hình Hồ sơ năng lực (M17-4c).
  if (loai === 'DAU_THAU') return bidReminderPath(id, khoa);
  // M20-2, M20-5: việc và báo cáo định kỳ mở được cả khi không gắn dự án. Tóm tắt về Việc của tôi; mẫu định kỳ về đúng mẫu; báo cáo định kỳ về đúng kỳ báo cáo.
  if (loai === 'CONG_VIEC') {
    if (id === 'tom-tat' || khoa?.includes(':tom-tat:')) return 'cong-viec';
    // Nhắc bước đánh giá chỉ tiêu (khóa `kpi:`): mã là bộ chỉ tiêu, không phải mã việc.
    if (khoa?.includes(':kpi:') || khoa?.startsWith('kpi:')) return `chi-tieu/bo/${id}`;
    if (khoa?.startsWith('bc:')) return `bao-cao-dinh-ky/${id}`;
    if (khoa?.includes(':mau:')) return `cong-viec/dinh-ky/${id}`;
    // M30-7: nhắc chuyển giao (M30-6, khóa `cg:`) — lô tạm thời đến ngày trả lại mở chi tiết lô (nút "Trả lại"); đơn nghỉ dài ngày và
    // nhân viên đã nghỉ mở màn hình chuyển giao điền sẵn người nguồn.
    if (khoa?.includes(':cg:')) return khoa.includes(':tra-lai:') ? `cong-viec/chuyen-giao/${id}` : `cong-viec/chuyen-giao/lap?nguon=${id}`;
    return `cong-viec/${id}`;
  }
  if (loai === 'NHAN_SU') return 'quan-tri/nguoi-dung';
  // M24-7: camera mất tín hiệu và đối chiếu mở thẻ tương ứng của dự án; máy phân tích (không thuộc dự án) chưa có màn hình quản trị (M24-8).
  // M24-7b: nhắc "tỷ lệ báo sai cao" (khóa bao-sai:, chỉ người cấu hình camera nhận) mở Quản trị → Camera (phần Độ chính xác).
  if (loai === 'CAMERA' && khoa?.includes(':bao-sai:')) return 'quan-tri/camera';
  if (loai === 'CAMERA') return duAnId ? `du-an/${duAnId}/camera/${khoa?.includes('doi-chieu:') ? 'doi-chieu' : 'tong-quan'}` : null;
  if (loai === 'CUOC_HOP') return `cuoc-hop/${id}`;
  // Mã của dòng nhắc kho hồ sơ là mã dự án, mã đơn vị hoặc "cong-ty": đều xem xét ở trang Đến hạn lưu trữ.
  if (loai === 'KHO_HO_SO') return 'kho-ho-so/den-han';
  if (!duAnId) return null;
  if (loai === 'THI_NGHIEM') return `du-an/${duAnId}/chat-luong/thi-nghiem/${id}`;
  if (loai === 'HIEU_CHUAN_CONG_CU') return `du-an/${duAnId}/cong-cu/hieu-chuan`;
  if (loai === 'THU_HOI_CONG_CU') return `du-an/${duAnId}/cong-cu/dang-o-dau`;
  // M28-5: mở thẻ Bản vẽ của trang Hồ sơ hoàn thành (trước 23/12 đường dẫn sai nên rơi về trang dự án).
  // M23-9: an toàn mở thẻ tương ứng của trang An toàn theo khóa nhắc (safety/desk-model.ts).
  if (loai === 'AN_TOAN') return safetyReminderPath(duAnId, khoa);
  if (loai === 'BAN_VE') return `du-an/${duAnId}/ho-so/ban-ve`;
  if (loai === 'CHUNG_CHI') return `du-an/${duAnId}`;
  // M12-4: việc chậm, việc có nguy cơ trễ mốc hợp đồng — mở chi tiết công việc (mã của dòng nhắc là mã công việc; trang tự dò bản tiến độ).
  if (loai === 'TIEN_DO') return `du-an/${duAnId}/tien-do/viec/${id}`;
  // M12-6: mã của dòng nhắc chi phí là mã dự án; trang chi phí làm ở việc M12-7.
  if (loai === 'CHI_PHI') return `du-an/${duAnId}/chi-phi`;
  // M21-9: sản lượng tháng dưới kế hoạch mở thẻ Kế hoạch – thực hiện; lệch giá thành ngày (khóa <dự án>:<ngày>:<dòng BOQ>) mở thẻ Giá thành
  // ngày; hao hụt (màn hình ở M21-10) tạm mở thẻ đầu.
  if (loai === 'SAN_LUONG') return `du-an/${duAnId}/san-luong/${/:\d{4}-\d{2}-\d{2}:/.test(khoa ?? '') ? 'gia-thanh-ngay' : 'ke-hoach-thuc-hien'}`;
  if (loai === 'DE_TRINH') return `du-an/${duAnId}/hien-truong/de-trinh/${id}`;
  if (loai === 'HOI_DAP') return `du-an/${duAnId}/hien-truong/hoi-dap/${id}`;
  if (loai === 'TON_TAI') return `du-an/${duAnId}/hien-truong/ton-tai/${id}`;
  if (loai === 'THANH_TOAN') return `du-an/${duAnId}/dong-tien/cong-no`;
  if (loai === 'HOA_DON') return `du-an/${duAnId}/dong-tien/hoa-don`;
  if (loai === 'BAO_HIEM') return `du-an/${duAnId}/bao-hiem-bao-hanh/bao-hiem/${id}`;
  if (loai === 'KIEM_DINH') return `du-an/${duAnId}/bao-hiem-bao-hanh/thiet-bi`;
  if (loai === 'BAO_HANH') return `du-an/${duAnId}/bao-hiem-bao-hanh/bao-hanh/${id}`;
  if (loai === 'SUA_CHUA_BAO_HANH') return `du-an/${duAnId}/bao-hiem-bao-hanh/bao-hanh`;
  return null;
}

/** Tham số lọc gửi máy chủ (máy chủ lọc, giao diện không tự lọc). */
export function boardQuery(filters: { loai: string; duAnId: string }): string {
  const params = [filters.loai ? `loai=${encodeURIComponent(filters.loai)}` : '', filters.duAnId ? `duAnId=${encodeURIComponent(filters.duAnId)}` : ''].filter(Boolean);
  return params.length ? `?${params.join('&')}` : '';
}

/** Câu "còn lại" của một dòng nhắc, theo số ngày máy chủ trả. */
export function remainingText(muc: Level): string {
  return muc.kind === 'QUA_HAN' ? `quá hạn ${-muc.daysLeft} ngày` : `còn ${muc.daysLeft} ngày, mốc ${muc.moc} ngày`;
}

/** Tên loại kèm số mục ở ô lọc, ví dụ "Bảo hiểm (1 quá hạn, 2 sắp đến hạn)". Loại không có mục nào thì chỉ có tên. */
export function kindOption(kind: ReminderKind, counts: { quaHan: number; sapDenHan: number } | undefined): string {
  if (!counts || counts.quaHan + counts.sapDenHan === 0) return kindLabel(kind);
  const parts = [counts.quaHan ? `${counts.quaHan} quá hạn` : '', counts.sapDenHan ? `${counts.sapDenHan} sắp đến hạn` : ''].filter(Boolean);
  return `${kindLabel(kind)} (${parts.join(', ')})`;
}

/**
 * CAM-2 (docs/75): thông báo ngay hoặc báo vượt cấp của camera có nút "Đã nhận" — trả mã sự kiện để gọi
 * POST /camera/vuot-cap/:suKienId/da-nhan; thông báo khác trả null.
 */
export function cameraAckEventId(n: { loai: string; khoa?: string; doiTuongId: string }): string | null {
  if (n.loai !== 'CAMERA') return null;
  const khoa = n.khoa ?? '';
  return khoa.startsWith('CAMERA:CANH_BAO_NGAY:') || khoa.startsWith('CAMERA:VUOT_CAP:') ? n.doiTuongId : null;
}
