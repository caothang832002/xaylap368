// M8-2 (docs/46 mục M8): đường dẫn XEM và XUẤT dữ liệu nhạy cảm (đơn giá, công nợ, hồ sơ nhân sự) — mỗi lần gọi thành công
// ghi một dòng vào nhật ký truy cập (AccessLogInterceptor). Đây là cấu hình tập trung một chỗ: thêm màn hình, tệp xuất có dữ liệu
// nhạy cảm thì thêm một dòng ở đây. Bài kiểm thử tests/server/access-log.test.ts soát mọi đường dẫn xuất tệp ("xuat-excel",
// gói tệp) đều đã được phân loại ở đây hoặc ở NON_SENSITIVE_EXPORTS (có lý do).

export type SensitiveCategory = 'DON_GIA' | 'CONG_NO' | 'HO_SO_NHAN_SU' | 'ANH_HIEN_TRUONG' | 'ANH_CAMERA' | 'SU_CO_AN_TOAN' | 'GHI_AM_CUOC_GOI' | 'HO_SO_MAT' | 'HO_SO_CHIA_SE_NGOAI' | 'HO_SO_CHAT_LUONG' | 'ALBUM_ANH_CHIA_SE_NGOAI';

export const SENSITIVE_CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  DON_GIA: 'Đơn giá, giá trị',
  CONG_NO: 'Công nợ, dòng tiền',
  HO_SO_NHAN_SU: 'Hồ sơ nhân sự',
  // TQ-4 (docs/58 D.3, PL-17): ảnh hiện trường có thể có hình người. Gói nén ghi ở controller, không khai báo
  // đường dẫn ở SENSITIVE_ROUTES (tránh ghi hai lần). ANH_CAMERA để M24-5 dùng lại.
  ANH_HIEN_TRUONG: 'Ảnh hiện trường',
  ANH_CAMERA: 'Ảnh camera',
  // M23-5 (docs/56 mục 3.5, 4.8; PL-17): chi tiết thương tích, nơi điều trị, số ngày nghỉ của người liên quan sự cố. Ghi ở controller
  // (src/safety/safety-events.controller.ts), không khai báo đường dẫn ở SENSITIVE_ROUTES.
  SU_CO_AN_TOAN: 'Chi tiết nhạy cảm sự cố an toàn',
  // M29-11 (docs/62 mục 4.9; PL-75): xem danh sách bản ghi âm, ghi hình cuộc gọi. Ghi ở src/chat/chat.controller.ts.
  GHI_AM_CUOC_GOI: 'Ghi âm, ghi hình cuộc gọi',
  // M28-2c (docs/61 mục 4.10): gói tệp kho công ty, đơn vị có tài liệu độ mật nội bộ HAN_CHE hoặc MAT. Ghi ở
  // src/doc-store/doc-store.controller.ts (phụ thuộc độ mật từng tài liệu, không theo đường dẫn). M28-8: xem, tải từng tài liệu HAN_CHE/MAT
  // (kho, hồ sơ dự án M27, đường dẫn tệp chung) và gói hồ sơ dự án có tài liệu HAN_CHE/MAT — ghi bằng src/doc-store/access-log.ts.
  HO_SO_MAT: 'Hồ sơ hạn chế, mật',
  // M28-8 (docs/61 mục 4.10): tài khoản ngoài mở, tải tài liệu được chia sẻ (DocumentShare). Ghi ở src/doc-store/share.controller.ts.
  HO_SO_CHIA_SE_NGOAI: 'Hồ sơ chia sẻ cho tài khoản ngoài',
  // M31-4 (docs/64 mục 4.5): tải gói hồ sơ chất lượng hạng mục. Ghi ở src/quality/quality-dossier.controller.ts (kèm hạng mục, số tệp).
  HO_SO_CHAT_LUONG: 'Gói hồ sơ chất lượng',
  // SX-5 (docs/73): tài khoản ngoài mở album ảnh được chia sẻ, xem, tải từng ảnh. Ghi ở src/photos/photo-album.controller.ts.
  ALBUM_ANH_CHIA_SE_NGOAI: 'Album ảnh chia sẻ cho tài khoản ngoài',
};

/** Mã dự án của dòng nhật ký lấy từ đâu: tham số :projectId, hay tra theo :id của hợp đồng, phiên bản hợp đồng (AI-4b), kỳ thanh toán, kho, đơn mua, yêu cầu báo giá, báo giá, kế hoạch kỳ, báo cáo dựng sẵn. */
export type ProjectSource = 'projectId' | 'contract' | 'contractVersion' | 'paymentPeriod' | 'warehouse' | 'purchaseOrder' | 'quotationRequest' | 'quotation' | 'periodPlan' | 'reportQuery' | 'savedReportRun' | 'none';

export interface SensitiveRoute {
  method: 'GET' | 'POST';
  /** Đường dẫn khai báo ở controller, không có tiền tố /api. */
  path: string;
  kind: 'XEM_NHAY_CAM' | 'XUAT_NHAY_CAM';
  category: SensitiveCategory;
  project: ProjectSource;
}

export const SENSITIVE_ROUTES: readonly SensitiveRoute[] = [
  // Xuất tệp
  { method: 'GET', path: 'hop-dong/:id/boq/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'contract' },
  { method: 'GET', path: 'thanh-toan/ky/:id/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'paymentPeriod' },
  { method: 'GET', path: 'kho/:id/ton/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'warehouse' },
  { method: 'GET', path: 'hop-dong/:id/dong-tien/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'CONG_NO', project: 'contract' },
  // M11-2 (docs/47): sổ thay đổi hợp đồng có đơn giá, giá trị phát sinh.
  { method: 'GET', path: 'du-an/:projectId/thay-doi/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // Gói tệp hồ sơ hoàn thành có kèm tệp hợp đồng (giá trị, đơn giá) nên xếp vào nhóm đơn giá.
  { method: 'GET', path: 'du-an/:projectId/ho-so-hoan-thanh/goi', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // Xem
  { method: 'GET', path: 'hop-dong/:id/boq', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'contract' },
  { method: 'GET', path: 'thanh-toan/ky/:id/ban-in', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'paymentPeriod' },
  { method: 'GET', path: 'don-mua/:id', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'purchaseOrder' },
  // AI-4b (docs/75 mục AI-4): cờ đơn giá dòng giao thầu so với dòng BOQ cha (có đơn giá giao thầu).
  { method: 'GET', path: 'phien-ban/:id/canh-bao-don-gia', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'contractVersion' },
  // M8-6: cổng của thầu phụ — kỳ thanh toán, vật tư cấp hộ của hợp đồng mình (có giá trị khi dự án bật cờ thấy đơn giá).
  { method: 'GET', path: 'hop-dong/:id/thau-phu/thanh-toan', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'contract' },
  { method: 'GET', path: 'thau-phu/thanh-toan/:id', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'paymentPeriod' },
  { method: 'GET', path: 'hop-dong/:id/thau-phu/cap-ho', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'contract' },
  { method: 'GET', path: 'hop-dong/:id/cong-no', kind: 'XEM_NHAY_CAM', category: 'CONG_NO', project: 'contract' },
  { method: 'GET', path: 'du-an/:projectId/cong-no', kind: 'XEM_NHAY_CAM', category: 'CONG_NO', project: 'projectId' },
  { method: 'GET', path: 'cong-no', kind: 'XEM_NHAY_CAM', category: 'CONG_NO', project: 'none' },
  { method: 'GET', path: 'du-an/:projectId/cong-no-nha-cung-cap', kind: 'XEM_NHAY_CAM', category: 'CONG_NO', project: 'projectId' },
  { method: 'GET', path: 'cong-no-nha-cung-cap', kind: 'XEM_NHAY_CAM', category: 'CONG_NO', project: 'none' },
  { method: 'GET', path: 'du-an/:projectId/nhan-su', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'projectId' },
  // M30-5 (docs/63 mục 4.10, PL-17): khối lượng việc của người khác (tải từng ngày, việc góp tải). Của chính mình xem ở `cong-viec/khoi-luong/cua-toi`, không ghi.
  { method: 'GET', path: 'cong-viec/khoi-luong', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'cong-viec/khoi-luong/nguoi/:userId', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M30-6 (docs/63 mục 4.10, PL-17): việc mở của người khác để chuyển giao, lô chuyển giao (lý do nghỉ phép, nghỉ việc).
  { method: 'GET', path: 'cong-viec/chuyen-giao/nguon/:userId', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'cong-viec/chuyen-giao', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'cong-viec/chuyen-giao/:id', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M12-5 (docs/48 mục 4.8): xem dự toán nội bộ và sổ chi phí của dự án (số tiền chỉ trả cho người có quyền).
  { method: 'GET', path: 'du-an/:projectId/chi-phi/du-toan', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  { method: 'GET', path: 'du-an/:projectId/chi-phi/so', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // M12-6 (docs/48 mục 4.8): báo cáo dự toán – thực tế và tệp xuất của nó.
  { method: 'GET', path: 'du-an/:projectId/chi-phi/bao-cao', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  { method: 'GET', path: 'du-an/:projectId/chi-phi/bao-cao/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // M21-3 (docs/54 mục 4.10): báo cáo kế hoạch – thực hiện sản lượng theo đơn giá nhận thầu.
  { method: 'GET', path: 'du-an/:projectId/san-luong/thuc-hien/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // M21-4 (docs/54 mục 4.10): báo cáo hiệu quả kinh doanh (doanh thu, chi phí, lãi) và tệp xuất của nó.
  // M21-11: danh sách hiệu quả các dự án (mục menu Hiệu quả).
  { method: 'GET', path: 'hieu-qua', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'none' },
  { method: 'GET', path: 'du-an/:projectId/hieu-qua', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  { method: 'GET', path: 'du-an/:projectId/hieu-qua/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'projectId' },
  // M21-11b: phần sản lượng, lãi gộp lũy kế của tổng quan lãnh đạo.
  { method: 'GET', path: 'tong-quan/san-luong', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'none' },
  // M13-3 (docs/49 mục 6.1): bảng công tháng có họ tên công nhân, ngày công, giờ làm thêm theo người (không có tiền).
  { method: 'GET', path: 'du-an/:projectId/cham-cong/bang-cong/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'projectId' },
  // M23-7 (docs/56 mục 4.7): bảng số liệu an toàn theo kỳ có số tai nạn lao động mất ngày công theo tháng (không có chi tiết người) — ghi nhật ký truy cập khi xuất.
  { method: 'GET', path: 'du-an/:projectId/an-toan/chi-so/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'SU_CO_AN_TOAN', project: 'projectId' },
  // M8-3 (PL-17): xuất dữ liệu cá nhân của một chủ thể theo yêu cầu.
  { method: 'POST', path: 'du-lieu-ca-nhan/xuat', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M8-9: danh sách chủ thể (họ tên người dùng, nhân sự chủ chốt mọi dự án) để chọn khi xử lý yêu cầu.
  { method: 'GET', path: 'du-lieu-ca-nhan/chu-the', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M17-1 (docs/51 mục M17.4): kho hồ sơ năng lực có họ tên, chứng chỉ của nhân sự chủ chốt mọi dự án; tệp gộp có hợp đồng (giá trị).
  { method: 'GET', path: 'nang-luc/nhan-su', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'nang-luc/loc', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'nang-luc/loc/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M20-6 (docs/53 mục 4.8, PL-17): xuất kết quả KPI cá nhân. Xem bộ cá nhân của người khác ghi nhật ký ở kpi.controller.ts (xem bộ của mình không ghi).
  { method: 'GET', path: 'chi-tieu/ca-nhan/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'nang-luc/loc/goi', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'none' },
  // M17-3b (docs/51 mục M17.4): Excel bảng giá dự thầu (đơn giá, phân tích, bảng giá phương án) và phần chênh giữa hai phương án.
  { method: 'GET', path: 'dau-thau/gia-du-thau/:id/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'none' },
  { method: 'GET', path: 'dau-thau/co-hoi/:id/so-sanh-gia/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'none' },
  // M12-13 (docs/58 mục A.4.5): Excel kế hoạch kỳ có đơn giá, thành tiền (hợp đồng giao thầu che theo XEM_DON_GIA_GIAO_THAU).
  { method: 'GET', path: 'ke-hoach-ky/:id/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'periodPlan' },
  // M19-1 (docs/52 mục 3.1, 4.10; PL-17): dữ liệu riêng tư của nhân viên và tệp hồ sơ (bằng cấp, giấy khám sức khỏe…). Sửa dữ liệu
  // riêng tư (PUT) ghi nhật ký ở controller vì bộ chặn chỉ xét GET, POST.
  { method: 'GET', path: 'nhan-vien/:id/rieng-tu', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'nhan-vien/tep/:fileId', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M25-1 (docs/58 mục B.5, kiểm thử B.9 số 4): xuất Excel báo cáo dựng sẵn và tải bản báo cáo đã lưu có dữ liệu nhạy cảm.
  { method: 'GET', path: 'bao-cao/:ma/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'reportQuery' },
  // M32-8 (docs/67 mục 4.6 điểm 6): xuất Excel theo bố cục — cùng nhóm nhạy cảm như xuất Excel thường.
  { method: 'GET', path: 'bao-cao/:ma/xuat-excel-bo-cuc', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'reportQuery' },
  { method: 'GET', path: 'bao-cao/da-luu/:id/tai', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'savedReportRun' },
  // M19-2 (docs/52 mục 4.10; PL-17): xem hợp đồng lao động có lương của người khác, bản in hợp đồng.
  { method: 'GET', path: 'nhan-vien/:id/hop-dong-lao-dong', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'hop-dong-lao-dong/:id', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'hop-dong-lao-dong/:id/hieu-luc', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'hop-dong-lao-dong/:id/ban-in', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M19-5 (docs/52 mục 4.10): xem kỳ lương (lương từng người), tạm ứng lương.
  { method: 'GET', path: 'bang-luong/:id', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'tam-ung-luong', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M19-6 (docs/52 mục 4.6, 4.10): phiếu lương của cả kỳ, phân bổ chi phí theo người, danh sách chuyển khoản (họ tên, số tài khoản, số tiền).
  { method: 'GET', path: 'bang-luong/:id/phieu-luong', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'bang-luong/:id/phan-bo', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  { method: 'GET', path: 'bang-luong/:id/chuyen-khoan/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M19-10 (docs/52 mục 6.5 thẻ Xuất): bảng tổng hợp kỳ lương (lương từng người) ra Excel.
  { method: 'GET', path: 'bang-luong/:id/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M19-6b (docs/52 mục 4.8): chênh lệch lương thực trả với chi phí nhân công nội bộ M13 (theo người khi có LUONG_XEM).
  { method: 'GET', path: 'luong/chenh-lech-nhan-cong', kind: 'XEM_NHAY_CAM', category: 'HO_SO_NHAN_SU', project: 'none' },
  // M9-9 (docs/58 mục E.2, E.4): xem báo giá, bảng so sánh báo giá và xuất Excel bảng so sánh (có đơn giá; thủ kho bị che giá).
  { method: 'GET', path: 'yeu-cau-bao-gia/:id/so-sanh/xuat-excel', kind: 'XUAT_NHAY_CAM', category: 'DON_GIA', project: 'quotationRequest' },
  { method: 'GET', path: 'yeu-cau-bao-gia/:id/so-sanh', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'quotationRequest' },
  { method: 'GET', path: 'bao-gia/:id', kind: 'XEM_NHAY_CAM', category: 'DON_GIA', project: 'quotation' },
];

/** Đường dẫn xuất tệp KHÔNG coi là nhạy cảm, kèm lý do. */
export const NON_SENSITIVE_EXPORTS: Readonly<Record<string, string>> = {
  'du-an/:projectId/ho-so-hoan-thanh/muc-luc/xuat-excel': 'Mục lục hồ sơ hoàn thành: tên mục và tên tệp, không có đơn giá, công nợ, hồ sơ nhân sự.',
  'tien-do/:id/xuat-excel': 'M12-2 (docs/48 mục 4.8): bảng tiến độ chỉ có tên việc, ngày, phụ thuộc, mã dòng BOQ, mã hạng mục — không có đơn giá, giá trị, công nợ, hồ sơ nhân sự.',
  'du-an/:projectId/ho-so/thu-muc/:folderId/goi': 'M27-1 (docs/58 mục F.4): gói hồ sơ chỉ nhạy cảm khi cây xuất có hợp đồng, dự toán, thay đổi hoặc quyền CHI_PHI_XEM. Bộ điều khiển ghi XUAT_NHAY_CAM nhóm DON_GIA trước khi trả byte trong trường hợp đó; thư mục thường không ghi.',
  'du-an/:projectId/chat-luong/ho-so/goi': 'M31-4 (docs/64 mục 4.5): gói hồ sơ chất lượng hạng mục không có đơn giá, công nợ, hồ sơ nhân sự. Bộ điều khiển LUÔN ghi XUAT_NHAY_CAM nhóm HO_SO_CHAT_LUONG (kèm hạng mục, số tệp) trước khi trả byte, nên không khai ở SENSITIVE_ROUTES để tránh ghi hai lần.',
  'du-an/:projectId/bieu-mau-noi-bo/:formId/ban-ghi/xuat-excel': 'SX-7d (docs/73 mục SX-7): sổ theo dõi nội bộ không có trường tiền (trình tạo biểu mẫu không cho loại trường tiền), không có hồ sơ nhân sự; ai xem được dự án thì xem được sổ. Bộ điều khiển vẫn ghi nhật ký hệ thống XUAT_EXCEL.',
  'kho-ho-so/thu-muc/:folderId/goi': 'M28-2c (docs/61 mục 4.10): gói kho công ty, đơn vị chỉ nhạy cảm khi có tài liệu độ mật HAN_CHE hoặc MAT. Bộ điều khiển ghi XUAT_NHAY_CAM nhóm HO_SO_MAT (kèm mã tài liệu) trước khi trả byte trong trường hợp đó; gói toàn tài liệu thường không ghi.',
};

/** Bỏ dấu / đầu và tiền tố api/ của đường dẫn Express (ví dụ "/api/hop-dong/:id/boq"). */
export function normalizeRoutePath(routePath: string, prefix = 'api'): string {
  let p = routePath.replace(/^\/+/, '').replace(/\/+$/, '');
  if (p === prefix) return '';
  if (p.startsWith(`${prefix}/`)) p = p.slice(prefix.length + 1);
  return p;
}

export function findSensitiveRoute(method: string, routePath: string | undefined): SensitiveRoute | null {
  if (!routePath) return null;
  const path = normalizeRoutePath(routePath);
  return SENSITIVE_ROUTES.find((r) => r.method === method.toUpperCase() && r.path === path) ?? null;
}
