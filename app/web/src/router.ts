// Định tuyến tối giản theo dấu # (không cần cấu hình máy chủ web, chạy được sau nginx).
import type { BidListView } from './bidding/model';
import { isCapabilityTab, type CapabilityTab } from './bidding/capability-model';
import { useEffect, useState } from 'react';
import { isAccountingTab, type AccountingTab } from './accounting/model';
import { isAdminTab, type AdminTab } from './admin/model';
import { isCashflowTab, type CashflowTab } from './cashflow/model';
import { isChangeTab, type ChangeTab } from './changes/model';
import { isCostTab, type CostTab } from './cost/model';
import { isOutputTab, type OutputTab } from './output/model';
import { isCatalogTab, type CatalogTab } from './output/catalog-model';
import { isDeadlineTab, type DeadlineTab } from './deadlines/model';
import { isDossierTab, type DossierTab } from './dossier/model';
import { isCameraTab, isReconKind, type CameraTab, type ReconKind } from './camera/model';
import { isFieldworkTab, type FieldworkTab } from './fieldwork/model';
import { isStockTab, type StockTab } from './stock/model';
import { isMachineSection, isMachineTab, type MachineSection, type MachineTab } from './machines/model';
import { isHaulTab, isMixingTab, type HaulTab, type MixingTab } from './mixing/model';
import { isOverviewTab, type OverviewTab } from './overview/tabs';
import { isKpiTab, type KpiTab } from './kpi/model';
import { isTimesheetTab, type TimesheetTab } from './timesheet/model';
import { isSafetyFieldTab, type SafetyFieldTab } from './safety/model';
import { isSafetyTab, type SafetyTab } from './safety/desk-model';
import { isQualityTab, type QualityTab } from './quality/model';
import { isToolTab, type ToolTab } from './tools/model';
import { isTemplateTab, type TemplateTab } from './projects/template-model';
import { isEmployeeTab, type EmployeeTab } from './hr/model';
import { isPayrollTab, type PayrollTab } from './hr/payroll';
import { isTrainingTab, type TrainingTab } from './hr/training';
import { isPeriodicReportTab, type PeriodicReportTab } from './work/periodic-report-model';
import { isTaskTab, type TaskTab } from './schedule/cost-center-model';
import { isQuoteTab, type QuoteTab } from './external/supplier';
import { isCorrespondenceTab, type CorrespondenceTab } from './correspondence/model';
import { isUniqueTab, type UniqueTab } from './unique/model';
import { isDroneTab, type DroneTab } from './photos/drone-model';

export type Route =
  | { page: 'du-an'; den?: 'XANH' | 'VANG' | 'DO' | 'CHUA_RO' }
  | { page: 'du-an-mau' }
  | { page: 'chi-tiet-du-an-mau'; id: string; tab: TemplateTab }
  | { page: 'tao-tu-mau'; id: string }
  | { page: 'hom-nay' }
  | { page: 'ho-so-chung' }
  | { page: 'dieu-hanh' }
  | { page: 'tro-ly' }
  // M33-1 (docs/68 mục 6.2): góp ý — phiếu của tôi, hộp xử lý của đội hỗ trợ, chi tiết một phiếu.
  | { page: 'gop-y'; view: 'cua-toi' | 'xu-ly' }
  | { page: 'chi-tiet-gop-y'; id: string }
  | { page: 'tong-quan'; tab: OverviewTab }
  | { page: 'cong-no-qua-han' }
  | { page: 'bao-cao'; code: string | null }
  | { page: 'anh-hien-truong' }
  // KT-VT-2 (issue #53): `du-an/<mã>/hop-dong` mở trang dự án ở thẻ "Hợp đồng và gói thầu" (mục menu Hợp đồng dẫn tới đây).
  | { page: 'chi-tiet-du-an'; id: string; tab?: 'hop-dong' }
  | { page: 'nhat-ky-du-an'; id: string; tab: string }
  | { page: 'ho-so-thong-minh'; id: string; tab: UniqueTab }
  | { page: 'lap-nhat-ky'; id: string; key: string | null }
  | { page: 'nhat-ky'; id: string }
  | { page: 'dinh-chinh-nhat-ky'; id: string }
  | { page: 'nghiem-thu-du-an'; id: string; tab: string }
  | { page: 'lap-nghiem-thu'; id: string; requestId: string | null }
  | { page: 'nghiem-thu'; id: string }
  | { page: 'sua-nghiem-thu'; id: string }
  | { page: 'hop-dong'; id: string; tab: string }
  | { page: 'nhap-boq'; id: string }
  | { page: 'ghep-nhan-giao'; id: string; subcontractId: string | null }
  | { page: 'thanh-toan-du-an'; id: string; contractId: string | null }
  | { page: 'ky-thanh-toan'; id: string; tab: string }
  | { page: 'thay-doi-du-an'; id: string }
  | { page: 'lap-thay-doi'; id: string; presetKind: string | null; presetId: string | null }
  | { page: 'thay-doi'; id: string; tab: ChangeTab }
  | { page: 'moc'; id: string }
  | { page: 'tien-do-du-an'; id: string; scheduleId: string | null; taskId: string | null; taskTab?: TaskTab; boardTab?: 'lich-su-chinh' | 'nhin-truoc' | 'de-xuat-dich' }
  | { page: 'ke-hoach-ky-du-an'; id: string; planId: string | null }
  // SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại theo dự án (tùy chọn mã tuần ISO ở cuối đường dẫn).
  | { page: 'bao-cao-tuan-nhanh'; id: string; week: string | null }
  | { page: 'nhap-tien-do'; id: string }
  | { page: 'chi-phi-du-an'; id: string; tab: CostTab }
  | { page: 'nhap-du-toan'; id: string }
  | { page: 'lo-vat-tu'; id: string }
  | { page: 'nhan-qr'; token: string }
  | { page: 'ma-dinh-danh' }
  | { page: 'san-luong-du-an'; id: string; tab: OutputTab }
  | { page: 'hieu-qua' }
  | { page: 'hieu-qua-du-an'; id: string }
  // M32-16b: số liệu đầu kỳ của dự án (du-an/<dự án>/so-dau-ky).
  | { page: 'so-dau-ky-du-an'; id: string }
  // M32-16d: nhập số liệu đầu kỳ nhiều dự án từ tệp Excel (so-dau-ky/nhap-excel).
  | { page: 'so-dau-ky-nhap-excel' }
  | { page: 'dong-tien-du-an'; id: string; tab: CashflowTab; contractId: string | null }
  | { page: 'kho-du-an'; id: string; tab: StockTab; itemId: string | null }
  | { page: 'phieu-kho'; id: string }
  | { page: 'hien-truong-du-an'; id: string; tab: FieldworkTab; itemId: string | null }
  // VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật — toàn bộ dự án trong phạm vi hoặc lọc một dự án.
  | { page: 'bang-dieu-hanh-ky-thuat'; projectId: string | null }
  | { page: 'camera-du-an'; id: string; tab: CameraTab; sub?: ReconKind }
  | { page: 'ho-so-du-an'; id: string; tab: DossierTab; itemId: string | null }
  | { page: 'mo-hinh-du-an'; id: string }
  | { page: 'mo-hinh'; id: string; modelId: string }
  | { page: 'anh-360-du-an'; id: string }
  // SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt.
  | { page: 'anh-tuyen-du-an'; id: string; tab: DroneTab }
  // SX-5b (docs/73 mục SX-5): album ảnh chia sẻ — danh sách của dự án, một album; trang của tài khoản ngoài (danh sách hoặc một chia sẻ).
  | { page: 'album-anh-du-an'; id: string }
  | { page: 'album-anh'; id: string }
  | { page: 'album-duoc-chia-se'; shareId: string | null }
  // VC-3b (docs/74): phiếu chuyển giao tài liệu — phía nội bộ (kho hồ sơ) và phía tài khoản ngoài nhận phiếu.
  | { page: 'phieu-chuyen-giao'; id: string | null }
  | { page: 'phieu-chuyen-giao-den'; id: string | null }
  // SX-3b (docs/73 mục SX-3): biên bản bàn giao dở dang của dự án.
  | { page: 'ban-giao-do-dang-du-an'; id: string }
  // SX-7d (docs/73 mục SX-7): sổ theo dõi nội bộ của dự án — chọn biểu mẫu, sổ của một biểu mẫu, một bản ghi.
  | { page: 'so-noi-bo-du-an'; id: string; formId: string | null; entryId: string | null }
  | { page: 'tem-vi-tri'; id: string }
  | { page: 'kho-ho-so-du-an'; id: string; folderId: string | null; documentId: string | null }
  // M28-9 (docs/61 mục 6 số 1, 6): kho hồ sơ toàn công ty. pham null = chưa chọn (trang tự chọn phạm vi mặc định); den-han = Đến hạn lưu trữ.
  | { page: 'van-ban-ky-thuat'; id: string | null }
  | { page: 'kho-ho-so'; pham: 'cong-ty' | 'don-vi' | 'den-han' | null; donViId: string | null; folderId: string | null; documentId: string | null }
  | { page: 'bao-hiem-bao-hanh-du-an'; id: string; tab: DeadlineTab; itemId: string | null }
  | { page: 'cham-cong-du-an'; id: string; tab: TimesheetTab }
  | { page: 'hoa-don-dien-tu'; id: string }
  | { page: 'an-toan-hien-truong'; id: string; tab: SafetyFieldTab }
  | { page: 'an-toan'; id: string; tab: SafetyTab }
  // M31-5 (docs/64 mục 6.1): trang Chất lượng của dự án — thẻ, rồi mã bản ghi (thẻ Hồ sơ hạng mục: mã hạng mục).
  | { page: 'chat-luong'; id: string; tab: QualityTab; itemId: string | null }
  | { page: 'cong-cu'; id: string; tab: ToolTab }
  | { page: 'cong-cu-cua-toi' }
  | { page: 'lap-cham-cong'; id: string; key: string | null }
  | { page: 'cham-cong'; id: string }
  | { page: 'dinh-chinh-cham-cong'; id: string }
  | { page: 'may-thi-cong'; section: MachineSection; machineId: string | null }
  | { page: 'may'; id: string; tab: MachineTab }
  | { page: 'lenh-sua-chua'; id: string }
  | { page: 'thue-may'; id: string }
  | { page: 'dieu-phoi' }
  | { page: 'tram-tron'; tab: MixingTab }
  | { page: 'chuyen-xe'; tab: HaulTab }
  | { page: 'nhan-ve'; id: string }
  | { page: 'bao-lanh' }
  // SX-6b (docs/43 mục SX-6): bảng mức sẵn sàng hồ sơ thanh toán, toàn công ty (lọc dự án trên trang).
  | { page: 'muc-san-sang-ho-so' }
  // SX-13: dấu vết một hồ sơ — ai sửa, duyệt, ký, chỉ đọc.
  | { page: 'dau-vet-ho-so'; loai: string; id: string }
  | { page: 'van-thu'; tab: CorrespondenceTab }
  | { page: 'vao-so-van-thu' }
  | { page: 'soan-van-thu'; replyTo: string | null }
  | { page: 'muc-van-thu'; id: string }
  // M28-12 (docs/61 mục 6 số 4): tìm hồ sơ — câu hỏi trong đường dẫn (ô tìm nhanh dẫn tới); mở một kết quả đúng trang.
  | { page: 'tim-ho-so'; q: string | null }
  | { page: 'mo-ho-so'; id: string; trang: number | null; giay?: number | null }
  | { page: 'nhac-han' }
  | { page: 'cho-toi-duyet' }
  | { page: 'uy-quyen' }
  | { page: 'han-muc' }
  | { page: 'chi-tieu'; tab: KpiTab }
  | { page: 'bo-chi-tieu'; id: string }
  | { page: 'ke-toan'; tab: AccountingTab }
  | { page: 'dau-thau'; view: BidListView }
  | { page: 'co-hoi-du-thau'; id: string }
  | { page: 'gia-du-thau'; id: string }
  | { page: 'ho-so-nang-luc'; tab: CapabilityTab; id: string | null }
  | { page: 'quan-tri'; tab: AdminTab }
  | { page: 'nang-suat-danh-muc'; tab: CatalogTab; id: string | null }
  | { page: 'tai-khoan' }
  // M8-11: trang rút gọn của nhà cung cấp.
  | { page: 'bao-gia-ncc'; tab: QuoteTab; id: string | null }
  | { page: 'don-mua-ncc'; id: string | null }
  | { page: 'viec-cua-toi' }
  | { page: 'giao-viec' }
  | { page: 'chi-tiet-viec'; id: string }
  | { page: 'bang-viec' }
  | { page: 'viec-dinh-ky' }
  | { page: 'mau-viec'; id: string }
  | { page: 'cau-hinh-giao-viec' }
  | { page: 'khoi-luong-viec' }
  | { page: 'lich' }
  | { page: 'chuyen-giao-viec'; id: string | null; lap: boolean }
  | { page: 'cuoc-hop' }
  | { page: 'lap-cuoc-hop' }
  | { page: 'sua-cuoc-hop'; id: string }
  | { page: 'chi-tiet-cuoc-hop'; id: string }
  | { page: 'nhan-su' }
  | { page: 'hop-dong-lao-dong' }
  | { page: 'cau-hinh-nhan-su' }
  | { page: 'lap-nhan-vien' }
  | { page: 'sua-nhan-vien'; id: string }
  | { page: 'nhan-vien'; id: string; tab: EmployeeTab }
  | { page: 'lap-hop-dong-ld'; id: string; fromId: string | null; editId: string | null }
  | { page: 'cham-cong-vp'; tab: 'luoi' | 'ngay-le' }
  | { page: 'don-nghi'; tab: 'cho-duyet' | 'cua-toi' | 'tat-ca' }
  | { page: 'cua-toi' }
  | { page: 'bang-luong' }
  | { page: 'ky-luong'; id: string; tab: PayrollTab }
  | { page: 'tam-ung-luong' }
  | { page: 'thanh-phan-luong' }
  | { page: 'nang-luc-dao-tao'; tab: TrainingTab }
  | { page: 'buoi-dao-tao'; id: string }
  | { page: 'bao-cao-dinh-ky'; tab: PeriodicReportTab }
  | { page: 'chi-tiet-bao-cao-dinh-ky'; id: string }
  | { page: 'mau-bao-cao-dinh-ky'; id: string | null }
  | { page: 'tin-nhan'; id: string | null };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  // M2-3: nhật ký thi công theo dự án, lập nháp (khóa nháp do máy sinh), chi tiết và đính chính.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'ho-so-thong-minh') return { page: 'ho-so-thong-minh', id: parts[1], tab: isUniqueTab(parts[3]) ? parts[3] : 'san-sang' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'nhat-ky') {
    if (parts[3] === 'lap') return { page: 'lap-nhat-ky', id: parts[1], key: parts[4] ?? null };
    return { page: 'nhat-ky-du-an', id: parts[1], tab: parts[3] ?? 'cua-toi' };
  }
  if (parts[0] === 'nhat-ky' && parts[1]) return parts[2] === 'dinh-chinh' ? { page: 'dinh-chinh-nhat-ky', id: parts[1] } : { page: 'nhat-ky', id: parts[1] };
  // M3-3: nghiệm thu theo dự án, lập biên bản (có thể từ một yêu cầu), chi tiết và sửa biên bản.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'nghiem-thu') {
    if (parts[3] === 'lap') return { page: 'lap-nghiem-thu', id: parts[1], requestId: parts[4] ?? null };
    return { page: 'nghiem-thu-du-an', id: parts[1], tab: parts[3] ?? 'bien-ban' };
  }
  if (parts[0] === 'nghiem-thu' && parts[1]) return parts[2] === 'sua' ? { page: 'sua-nghiem-thu', id: parts[1] } : { page: 'nghiem-thu', id: parts[1] };
  // M4-4: thanh toán theo dự án (chọn hợp đồng), một kỳ thanh toán theo thẻ.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'thanh-toan') return { page: 'thanh-toan-du-an', id: parts[1], contractId: parts[3] ?? null };
  if (parts[0] === 'thanh-toan' && parts[1]) return { page: 'ky-thanh-toan', id: parts[1], tab: parts[2] ?? 'khoi-luong' };
  // M11-5: sổ thay đổi hợp đồng của dự án; lập thay đổi (có thể kèm sẵn hợp đồng hoặc một đầu mối làm căn cứ: lap/hop-dong/<mã>,
  // lap/RFI/<mã>, lap/LENH_DUNG/<mã>); chi tiết một thay đổi theo thẻ.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'thay-doi') {
    if (parts[3] === 'lap') return { page: 'lap-thay-doi', id: parts[1], presetKind: parts[4] && parts[5] ? parts[4] : null, presetId: parts[4] && parts[5] ? parts[5] : null };
    return { page: 'thay-doi-du-an', id: parts[1] };
  }
  // M11-6: từ dòng nhắc loại mốc hợp đồng — tra hợp đồng của mốc rồi chuyển sang thẻ Mốc.
  if (parts[0] === 'moc' && parts[1]) return { page: 'moc', id: parts[1] };
  if (parts[0] === 'thay-doi' && parts[1]) return { page: 'thay-doi', id: parts[1], tab: isChangeTab(parts[2]) ? parts[2] : 'noi-dung' };
  // M12-4: tiến độ của dự án — du-an/<dự án>/tien-do[/<bản tiến độ>][/viec/<công việc>]; từ dòng nhắc hạn chỉ có mã công việc:
  // du-an/<dự án>/tien-do/viec/<công việc> (trang tự dò bản tiến độ). Nhập tệp vào một bản tiến độ: tien-do/<bản tiến độ>/nhap-tep.
  // M12-14: thẻ Kế hoạch kỳ trong mục Tiến độ: du-an/<dự án>/tien-do/ke-hoach-ky[/<mã kế hoạch kỳ>].
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'tien-do') {
    if (parts[3] === 'ke-hoach-ky') return { page: 'ke-hoach-ky-du-an', id: parts[1], planId: parts[4] ?? null };
    // M12-9: thẻ của trang chi tiết công việc ở cuối đường dẫn (.../viec/<công việc>/<thẻ>); không có hoặc sai thì là thẻ Thông tin.
    const withTab = (r: Extract<Route, { page: 'tien-do-du-an' }>, tab: string | undefined): Route => (isTaskTab(tab) && r.taskId ? { ...r, taskTab: tab } : r);
    // M12-11: thẻ Lịch sử chỉnh của một bản tiến độ: du-an/<dự án>/tien-do/<bản tiến độ>/lich-su-chinh.
    if (parts[3] && parts[4] === 'lich-su-chinh') return { page: 'tien-do-du-an', id: parts[1], scheduleId: parts[3], taskId: null, boardTab: 'lich-su-chinh' };
    if (parts[3] && (parts[4] === 'nhin-truoc' || parts[4] === 'de-xuat-dich')) return { page: 'tien-do-du-an', id: parts[1], scheduleId: parts[3], taskId: null, boardTab: parts[4] };
    if (parts[3] === 'viec') return withTab({ page: 'tien-do-du-an', id: parts[1], scheduleId: null, taskId: parts[4] ?? null }, parts[5]);
    return withTab({ page: 'tien-do-du-an', id: parts[1], scheduleId: parts[3] ?? null, taskId: parts[4] === 'viec' && parts[5] ? parts[5] : null }, parts[6]);
  }
  if (parts[0] === 'tien-do' && parts[1] && parts[2] === 'nhap-tep') return { page: 'nhap-tien-do', id: parts[1] };
  // SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại — du-an/<dự án>/bao-cao-tuan-nhanh[/<mã tuần ISO>].
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'bao-cao-tuan-nhanh') {
    return { page: 'bao-cao-tuan-nhanh', id: parts[1], week: parts[3] ? decodeURIComponent(parts[3]) : null };
  }
  // M12-7: chi phí của dự án — du-an/<dự án>/chi-phi[/<thẻ>] (dòng nhắc loại CHI_PHI mở thẻ đầu).
  // M21-9: sản lượng của dự án — du-an/<dự án>/san-luong[/<thẻ>] (dòng nhắc loại SAN_LUONG mở thẻ đầu).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'san-luong') return { page: 'san-luong-du-an', id: parts[1], tab: isOutputTab(parts[3]) ? parts[3] : 'ke-hoach-thuc-hien' };
  // M21-11: hiệu quả kinh doanh — danh sách dự án (hieu-qua) và một dự án (du-an/<dự án>/hieu-qua).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'hieu-qua') return { page: 'hieu-qua-du-an', id: parts[1] };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'so-dau-ky') return { page: 'so-dau-ky-du-an', id: parts[1] };
  if (parts[0] === 'hieu-qua') return { page: 'hieu-qua' };
  if (parts[0] === 'so-dau-ky' && parts[1] === 'nhap-excel') return { page: 'so-dau-ky-nhap-excel' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'nhap-du-toan') return { page: 'nhap-du-toan', id: parts[1] };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'lo-vat-tu') return { page: 'lo-vat-tu', id: parts[1] };
  if (parts[0] === 'nhan-qr' && parts[1]) return { page: 'nhan-qr', token: decodeURIComponent(parts.slice(1).join('/')) };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'chi-phi') return { page: 'chi-phi-du-an', id: parts[1], tab: isCostTab(parts[3]) ? parts[3] : 'du-toan-thuc-te' };
  // M5-3: dòng tiền theo dự án — thẻ (ba mốc, hóa đơn, thu chi, công nợ, liên danh, dự báo) rồi tới hợp đồng đang chọn.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'dong-tien') return { page: 'dong-tien-du-an', id: parts[1], tab: isCashflowTab(parts[3]) ? parts[3] : 'tong-hop', contractId: parts[4] ?? null };
  // M9-5: vật tư – kho theo dự án — thẻ (tồn kho, nhập xuất, đề xuất, định mức, đơn mua, đối chiếu ba chiều, công nợ) rồi tới mục
  // đang mở (kho, đề xuất, hợp đồng, đơn mua, hóa đơn); một phiếu kho có trang riêng.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'kho') return { page: 'kho-du-an', id: parts[1], tab: isStockTab(parts[3]) ? parts[3] : 'ton-kho', itemId: parts[4] ?? null };
  if (parts[0] === 'phieu-kho' && parts[1]) return { page: 'phieu-kho', id: parts[1] };
  // M10-2: đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường theo dự án — thẻ rồi tới phiếu đang mở.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'hien-truong') return { page: 'hien-truong-du-an', id: parts[1], tab: isFieldworkTab(parts[3]) ? parts[3] : 'de-trinh', itemId: parts[4] ?? null };
  // M24-6: camera theo dự án — thẻ Tổng quan, Ảnh tiến độ (thẻ Đối chiếu, Cảnh báo an toàn là việc M24-7).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'camera') return { page: 'camera-du-an', id: parts[1], tab: isCameraTab(parts[3]) ? parts[3] : 'tong-quan', ...(isCameraTab(parts[3]) && parts[3] === 'doi-chieu' && isReconKind(parts[4]) ? { sub: parts[4] } : {}) };
  // M6-3: hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ theo dự án — thẻ rồi tới mục, lô, bản vẽ đang mở.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'ho-so') return { page: 'ho-so-du-an', id: parts[1], tab: isDossierTab(parts[3]) ? parts[3] : 'hoan-thanh', itemId: parts[4] ?? null };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'mo-hinh') return parts[3] ? { page: 'mo-hinh', id: parts[1], modelId: parts[3] } : { page: 'mo-hinh-du-an', id: parts[1] };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'anh-360') return { page: 'anh-360-du-an', id: parts[1] };
  // SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt — du-an/<dự án>/anh-tuyen[/dot|/so-sanh].
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'anh-tuyen') return { page: 'anh-tuyen-du-an', id: parts[1], tab: isDroneTab(parts[3]) ? parts[3] : 'dot' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'album-anh') return { page: 'album-anh-du-an', id: parts[1] };
  if (parts[0] === 'album-anh' && parts[1]) return { page: 'album-anh', id: parts[1] };
  if (parts[0] === 'phieu-chuyen-giao-den') return { page: 'phieu-chuyen-giao-den', id: parts[1] ?? null };
  if (parts[0] === 'album-duoc-chia-se') return { page: 'album-duoc-chia-se', shareId: parts[1] ?? null };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'ban-giao-do-dang') return { page: 'ban-giao-do-dang-du-an', id: parts[1] };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'so-noi-bo') {
    if (parts[3] === 'ban-ghi' && parts[4]) return { page: 'so-noi-bo-du-an', id: parts[1], formId: null, entryId: parts[4] };
    return { page: 'so-noi-bo-du-an', id: parts[1], formId: parts[3] ?? null, entryId: null };
  }
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'tem-vi-tri') return { page: 'tem-vi-tri', id: parts[1] };
  // M27-2 (docs/58 mục F.6 số 1): kho hồ sơ dự án. Không dùng "ho-so" — đường dẫn đó là hồ sơ hoàn thành (M6).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'kho-ho-so') {
    if (parts[3] === 'tai-lieu' && parts[4]) return { page: 'kho-ho-so-du-an', id: parts[1], folderId: null, documentId: parts[4] };
    if (parts[3] === 'thu-muc' && parts[4]) {
      return { page: 'kho-ho-so-du-an', id: parts[1], folderId: parts[4], documentId: parts[5] === 'tai-lieu' && parts[6] ? parts[6] : null };
    }
    return { page: 'kho-ho-so-du-an', id: parts[1], folderId: null, documentId: null };
  }
  // M28-9: kho hồ sơ công ty, đơn vị — kho-ho-so[/cong-ty|/don-vi/<đơn vị>][/thu-muc/<thư mục>][/tai-lieu/<tài liệu>]; kho-ho-so/den-han.
  if (parts[0] === 'kho-ho-so') {
    // VC-3b: kho-ho-so/phieu-chuyen-giao[/<phiếu>].
    if (parts[1] === 'phieu-chuyen-giao') return { page: 'phieu-chuyen-giao', id: parts[2] ?? null };
    // AI-1b (docs/75): kho-ho-so/van-ban-ky-thuat[/<văn bản>].
    if (parts[1] === 'van-ban-ky-thuat') return { page: 'van-ban-ky-thuat', id: parts[2] ?? null };
    if (parts[1] === 'den-han') return { page: 'kho-ho-so', pham: 'den-han', donViId: null, folderId: null, documentId: null };
    const pham = parts[1] === 'cong-ty' ? 'cong-ty' : parts[1] === 'don-vi' && parts[2] ? 'don-vi' : null;
    const rest = pham === 'don-vi' ? parts.slice(3) : parts.slice(2);
    const folderId = rest[0] === 'thu-muc' && rest[1] ? rest[1] : null;
    const tail = folderId ? rest.slice(2) : rest;
    const documentId = tail[0] === 'tai-lieu' && tail[1] ? tail[1] : null;
    return { page: 'kho-ho-so', pham, donViId: pham === 'don-vi' ? (parts[2] ?? null) : null, folderId, documentId };
  }
  // M7-3: bảo hiểm, thiết bị – kiểm định, bảo hành theo dự án — thẻ rồi tới hợp đồng bảo hiểm, thiết bị, đợt bảo hành đang mở.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'bao-hiem-bao-hanh') return { page: 'bao-hiem-bao-hanh-du-an', id: parts[1], tab: isDeadlineTab(parts[3]) ? parts[3] : 'bao-hiem', itemId: parts[4] ?? null };
  // M23-8: an toàn trên điện thoại — du-an/<id>/an-toan-hien-truong/<thẻ> (họp đầu ca, báo sự cố, phiếu kiểm tra, giấy phép, quét thẻ).
  // M23-9: trang An toàn của dự án trên máy tính — du-an/<id>/an-toan/<thẻ> (tổng quan, họp đầu ca, kiểm tra, môi trường, tài liệu).
  // M31-5: trang Chất lượng — du-an/<id>/chat-luong/<thẻ>[/<mã>]; thẻ lạ về Hồ sơ hạng mục.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'chat-luong') return { page: 'chat-luong', id: parts[1], tab: isQualityTab(parts[3]) ? parts[3] : 'ho-so', itemId: isQualityTab(parts[3]) ? (parts[4] ?? null) : null };
  // M31-12: công cụ dụng cụ — du-an/<id>/cong-cu/<thẻ> (thẻ lạ về Đang ở đâu); cong-cu/cua-toi là "Đồ tôi đang giữ" (không cần chọn dự án).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'cong-cu') return { page: 'cong-cu', id: parts[1], tab: isToolTab(parts[3]) ? parts[3] : 'dang-o-dau' };
  if (parts[0] === 'cong-cu' && parts[1] === 'cua-toi') return { page: 'cong-cu-cua-toi' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'an-toan') return { page: 'an-toan', id: parts[1], tab: isSafetyTab(parts[3]) ? parts[3] : 'tong-quan' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'an-toan-hien-truong') return { page: 'an-toan-hien-truong', id: parts[1], tab: isSafetyFieldTab(parts[3]) ? parts[3] : 'hop-dau-ca' };
  // M13-3: chấm công theo dự án — thẻ (thẻ chấm công, bảng công tháng, theo dòng công việc); lập thẻ (khóa nháp do máy sinh);
  // chi tiết một thẻ và đính chính thẻ đã duyệt.
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'hoa-don-dien-tu') return { page: 'hoa-don-dien-tu', id: parts[1] };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'cham-cong') {
    if (parts[3] === 'lap') return { page: 'lap-cham-cong', id: parts[1], key: parts[4] ?? null };
    return { page: 'cham-cong-du-an', id: parts[1], tab: isTimesheetTab(parts[3]) ? parts[3] : 'the' };
  }
  if (parts[0] === 'cham-cong' && parts[1]) return parts[2] === 'dinh-chinh' ? { page: 'dinh-chinh-cham-cong', id: parts[1] } : { page: 'cham-cong', id: parts[1] };
  // M13-7: máy thi công toàn công ty (không cần chọn dự án) — may-thi-cong[/lenh-sua-chua|/bao-hong[/<máy>]|/cau-hinh|/don-gia-noi-bo];
  // chi tiết máy theo thẻ may/<máy>[/<thẻ>]; chi tiết lệnh sửa chữa; từ dòng nhắc máy thuê: thue-may/<hợp đồng thuê>.
  if (parts[0] === 'may-thi-cong') return { page: 'may-thi-cong', section: isMachineSection(parts[1]) ? parts[1] : 'danh-sach', machineId: parts[1] === 'bao-hong' ? (parts[2] ?? null) : null };
  if (parts[0] === 'may' && parts[1]) return { page: 'may', id: parts[1], tab: isMachineTab(parts[2]) ? parts[2] : 'thong-tin' };
  if (parts[0] === 'lenh-sua-chua' && parts[1]) return { page: 'lenh-sua-chua', id: parts[1].split('?')[0] };
  if (parts[0] === 'thue-may' && parts[1]) return { page: 'thue-may', id: parts[1] };
  // M13-8b: bảng điều phối máy, tổ đội (không cần chọn dự án).
  if (parts[0] === 'dieu-phoi') return { page: 'dieu-phoi' };
  // M16-4: trạm trộn (thẻ Hôm nay, Mẻ trộn, Vé giao, Cấp phối, Đối chiếu), chuyến xe (thẻ), điện thoại công trường nhận vé giao.
  if (parts[0] === 'tram-tron') return { page: 'tram-tron', tab: isMixingTab(parts[1]) ? parts[1] : 'hom-nay' };
  if (parts[0] === 'chuyen-xe') return { page: 'chuyen-xe', tab: isHaulTab(parts[1]) ? parts[1] : 'chuyen' };
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'nhan-ve') return { page: 'nhan-ve', id: parts[1] };
  // M25-5 (docs/58 mục B.7): trang Ghép nhận – giao theo dự án (thuộc mục Hợp đồng).
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'ghep-nhan-giao') {
    return { page: 'ghep-nhan-giao', id: parts[1], subcontractId: parts[3] ?? null };
  }
  // GD-15: danh sách dự án lọc theo màu đèn sức khỏe (từ dải đèn ở Tổng quan): du-an/den/<XANH|VANG|DO|CHUA_RO>.
  if (parts[0] === 'du-an' && parts[1] === 'den') {
    const den = (parts[2] ?? '').split('?')[0]; // Issue #52 X16: đường dẫn có thể kèm bộ lọc ?khuVucId=…
    return den === 'XANH' || den === 'VANG' || den === 'DO' || den === 'CHUA_RO' ? { page: 'du-an', den } : { page: 'du-an' };
  }
  if (parts[0] === 'du-an' && parts[1] && parts[2] === 'hop-dong' && !parts[3]) return { page: 'chi-tiet-du-an', id: parts[1], tab: 'hop-dong' };
  if (parts[0] === 'du-an' && parts[1]) return { page: 'chi-tiet-du-an', id: parts[1] };
  if (parts[0] === 'hop-dong' && parts[1] && parts[2] === 'nhap-boq') return { page: 'nhap-boq', id: parts[1] };
  if (parts[0] === 'hop-dong' && parts[1]) return { page: 'hop-dong', id: parts[1], tab: parts[2] ?? 'thong-tin' };
  // M26-2: trang Hôm nay của người nội bộ.
  if (parts[0] === 'hom-nay') return { page: 'hom-nay' };
  if (parts[0] === 'ho-so-tap-trung') return { page: 'ho-so-chung' };
  // M22-3 (docs/55 mục 6.1): trung tâm điều hành (việc cần xử lý, dự báo, xu hướng). Không cần chọn dự án.
  if (parts[0] === 'dieu-hanh') return { page: 'dieu-hanh' };
  // VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật (tồn tại, RFI, đề trình) — toàn phạm vi hoặc lọc một dự án.
  if (parts[0] === 'bang-dieu-hanh-ky-thuat') return { page: 'bang-dieu-hanh-ky-thuat', projectId: parts[1] ?? null };
  // M22-5 (docs/55 mục 6.2): trang Trợ lý (điện thoại; máy tính mở ngăn bên phải). Không cần chọn dự án.
  if (parts[0] === 'tro-ly') return { page: 'tro-ly' };
  // M33-1 (docs/68 mục 6.2): góp ý. Không cần chọn dự án.
  if (parts[0] === 'gop-y') {
    const second = (parts[1] ?? '').split('?')[0];
    if (!second) return { page: 'gop-y', view: 'cua-toi' };
    if (second === 'xu-ly') return { page: 'gop-y', view: 'xu-ly' };
    return { page: 'chi-tiet-gop-y', id: second };
  }
  // M20-3: việc của tôi, giao việc, bảng việc, mẫu định kỳ, cấu hình. Không cần chọn dự án.
  if (parts[0] === 'cong-viec') {
    const second = (parts[1] ?? '').split('?')[0];
    const third = (parts[2] ?? '').split('?')[0];
    if (!second) return { page: 'viec-cua-toi' };
    if (second === 'giao') return { page: 'giao-viec' };
    if (second === 'bang') return { page: 'bang-viec' };
    if (second === 'cau-hinh') return { page: 'cau-hinh-giao-viec' };
    // M30-7 (docs/63 mục 6.3, 6.4): khối lượng việc; chuyển giao việc — danh sách lô, lập lô (lap?nguon=<người>), chi tiết lô.
    if (second === 'khoi-luong') return { page: 'khoi-luong-viec' };
    // M30-12 (docs/63 mục 6.5): lịch tháng/tuần/ngày.
    if (second === 'lich') return { page: 'lich' };
    if (second === 'chuyen-giao' && third === 'lap') return { page: 'chuyen-giao-viec', id: null, lap: true };
    if (second === 'chuyen-giao') return { page: 'chuyen-giao-viec', id: third || null, lap: false };
    if (second === 'dinh-ky' && third) return { page: 'mau-viec', id: third };
    if (second === 'dinh-ky') return { page: 'viec-dinh-ky' };
    return { page: 'chi-tiet-viec', id: second };
  }
  // M19-8 (docs/52 mục 6.1, 6.2, 6.8): nhân sự toàn công ty (không cần chọn dự án) — nhan-su (danh sách), nhan-su/hop-dong (hợp đồng
  // lao động), nhan-su/cau-hinh, nhan-su/lap; một nhân viên nhan-su/<mã>[/<thẻ>], sửa nhan-su/<mã>/sua; lập hợp đồng
  // nhan-su/<mã>/hop-dong/lap[/<hợp đồng cũ để điền sẵn>], sửa nháp nhan-su/<mã>/hop-dong/sua/<hợp đồng>.
  if (parts[0] === 'nhan-su') {
    if (!parts[1]) return { page: 'nhan-su' };
    if (parts[1] === 'hop-dong') return { page: 'hop-dong-lao-dong' };
    if (parts[1] === 'cau-hinh') return { page: 'cau-hinh-nhan-su' };
    if (parts[1] === 'lap') return { page: 'lap-nhan-vien' };
    // M19-9 (docs/52 mục 6.3, 6.4): chấm công văn phòng (lưới tháng; ngày lễ và phép năm), đơn nghỉ (chờ tôi duyệt, của tôi, tất cả).
    if (parts[1] === 'cham-cong') return { page: 'cham-cong-vp', tab: parts[2] === 'ngay-le' ? 'ngay-le' : 'luoi' };
    // M19-10 (docs/52 mục 6.5): bảng lương — danh sách kỳ, tạm ứng lương, thành phần lương, một kỳ (năm thẻ).
    if (parts[1] === 'luong') {
      if (!parts[2]) return { page: 'bang-luong' };
      if (parts[2] === 'tam-ung') return { page: 'tam-ung-luong' };
      if (parts[2] === 'thanh-phan') return { page: 'thanh-phan-luong' };
      return { page: 'ky-luong', id: parts[2], tab: isPayrollTab(parts[3]) ? parts[3] : 'bang' };
    }
    // M19-11 (docs/52 mục 6.6): năng lực và đào tạo — nhan-su/nang-luc/<thẻ>; một buổi đào tạo nhan-su/dao-tao/<mã>.
    if (parts[1] === 'nang-luc') return { page: 'nang-luc-dao-tao', tab: isTrainingTab(parts[2]) ? parts[2] : 'khung' };
    if (parts[1] === 'dao-tao') return parts[2] ? { page: 'buoi-dao-tao', id: parts[2] } : { page: 'nang-luc-dao-tao', tab: 'buoi' };
    if (parts[1] === 'don-nghi') return { page: 'don-nghi', tab: parts[2] === 'cua-toi' || parts[2] === 'tat-ca' ? parts[2] : 'cho-duyet' };
    if (parts[2] === 'sua') return { page: 'sua-nhan-vien', id: parts[1] };
    if (parts[2] === 'hop-dong' && parts[3] === 'lap') return { page: 'lap-hop-dong-ld', id: parts[1], fromId: parts[4] ?? null, editId: null };
    if (parts[2] === 'hop-dong' && parts[3] === 'sua' && parts[4]) return { page: 'lap-hop-dong-ld', id: parts[1], fromId: null, editId: parts[4] };
    return { page: 'nhan-vien', id: parts[1], tab: isEmployeeTab(parts[2]) ? parts[2] : 'thong-tin' };
  }
  // M19-9 (docs/52 mục 6.7): trang Của tôi của mọi người có hồ sơ nhân viên nối tài khoản.
  if (parts[0] === 'cua-toi') return { page: 'cua-toi' };
  // M20-5 (docs/53 mục 6.2): báo cáo định kỳ — của tôi, tôi nhận, toàn công ty, mẫu báo cáo (lập/sửa/xem trước), chi tiết một kỳ.
  if (parts[0] === 'bao-cao-dinh-ky') {
    const second = (parts[1] ?? '').split('?')[0];
    const third = (parts[2] ?? '').split('?')[0];
    if (!second) return { page: 'bao-cao-dinh-ky', tab: 'cua-toi' };
    if (second === 'mau') {
      if (third === 'lap') return { page: 'mau-bao-cao-dinh-ky', id: null };
      if (third) return { page: 'mau-bao-cao-dinh-ky', id: third };
      return { page: 'bao-cao-dinh-ky', tab: 'mau' };
    }
    if (isPeriodicReportTab(second)) return { page: 'bao-cao-dinh-ky', tab: second };
    return { page: 'chi-tiet-bao-cao-dinh-ky', id: second };
  }
  // TQ-1, TQ-5: tổng quan lãnh đạo. Bốn thẻ: tiền (mặc định), thi công, ảnh hiện trường, vật tư.
  // Issue #52 X16: địa chỉ Tổng quan có thể kèm bộ lọc `?giaiDoan=…&khuVucId=…&doiId=…` (overview/filter-url.ts).
  // GY-0004: bảng công nợ phải thu quá hạn (từ ô "Phải thu đã quá hạn" ở Tổng quan), địa chỉ có thể kèm bộ lọc của Tổng quan.
  if ((parts[0] ?? '').split('?')[0] === 'cong-no-qua-han') return { page: 'cong-no-qua-han' };
  if ((parts[0] ?? '').split('?')[0] === 'tong-quan') {
    const tab = parts[0]!.includes('?') ? undefined : (parts[1] ?? '').split('?')[0];
    return { page: 'tong-quan', tab: isOverviewTab(tab) ? tab : 'tien' };
  }
  // M25-5 (docs/58 mục B.7): danh mục báo cáo dựng sẵn (nhóm Chung, không bắt buộc chọn dự án).
  if (parts[0] === 'bao-cao') return { page: 'bao-cao', code: parts[1] ? decodeURIComponent(parts[1]).toUpperCase() : null };
  // TQ-4: thư viện ảnh hiện trường. Bốn thẻ trên tổng quan là việc TQ-5.
  if (parts[0] === 'anh-hien-truong') return { page: 'anh-hien-truong' };
  if (parts[0] === 'bao-lanh') return { page: 'bao-lanh' };
  if (parts[0] === 'muc-san-sang-ho-so') return { page: 'muc-san-sang-ho-so' };
  // M28-12: tim-ho-so[/hoi/<câu hỏi>], tim-ho-so/mo/<tài liệu>[/trang/<số>]; M28-13b: tim-ho-so/mo/<tài liệu>/giay/<số> (phát từ giây đó).
  if (parts[0] === 'tim-ho-so') {
    // "Mở tài liệu thay thế" trong chi tiết: tim-ho-so/mo/tai-lieu/<tài liệu>.
    if (parts[1] === 'mo' && parts[2] === 'tai-lieu' && parts[3]) return { page: 'mo-ho-so', id: parts[3], trang: null };
    if (parts[1] === 'mo' && parts[2] && parts[3] === 'giay') {
      const s = Number(parts[4]);
      return { page: 'mo-ho-so', id: parts[2], trang: null, giay: Number.isInteger(s) && s >= 0 ? s : null };
    }
    if (parts[1] === 'mo' && parts[2]) {
      const n = parts[3] === 'trang' ? Number(parts[4]) : NaN;
      return { page: 'mo-ho-so', id: parts[2], trang: Number.isInteger(n) && n > 0 ? n : null };
    }
    if (parts[1] === 'hoi' && parts[2]) {
      let q: string;
      try {
        q = decodeURIComponent(parts.slice(2).join('/'));
      } catch {
        q = parts.slice(2).join('/');
      }
      return { page: 'tim-ho-so', q };
    }
    return { page: 'tim-ho-so', q: null };
  }
  // M28-10 (docs/61 mục 6 số 2): văn thư — van-thu[/<thẻ>], van-thu/vao-so, van-thu/soan[/tra-loi/<mã mục đến>], van-thu/muc/<mã>.
  if (parts[0] === 'van-thu') {
    if (parts[1] === 'vao-so') return { page: 'vao-so-van-thu' };
    if (parts[1] === 'soan') return { page: 'soan-van-thu', replyTo: parts[2] === 'tra-loi' && parts[3] ? parts[3] : null };
    if (parts[1] === 'muc' && parts[2]) return { page: 'muc-van-thu', id: parts[2] };
    return { page: 'van-thu', tab: isCorrespondenceTab(parts[1]) ? parts[1] : 'den' };
  }
  if (parts[0] === 'nhac-han') return { page: 'nhac-han' };
  // M14-3: hộp Chờ tôi duyệt.
  if (parts[0] === 'cho-toi-duyet') return { page: 'cho-toi-duyet' };
  // M14-3b: ủy quyền duyệt (của tôi, tôi đang nhận, quản trị xem tất cả) và cấu hình bảng hạn mức duyệt.
  if (parts[0] === 'uy-quyen') return { page: 'uy-quyen' };
  if (parts[0] === 'han-muc') return { page: 'han-muc' };
  // M18-2: chỉ tiêu toàn công ty — chi-tieu[/<thẻ>] (bộ chỉ tiêu, mẫu, thư viện); một bộ: chi-tieu/bo/<mã>.
  if (parts[0] === 'chi-tieu' && parts[1] === 'bo' && parts[2]) return { page: 'bo-chi-tieu', id: parts[2] };
  if (parts[0] === 'chi-tieu') return { page: 'chi-tieu', tab: isKpiTab(parts[1]) ? parts[1] : 'bo' };
  // M15-4: kết nối kế toán toàn công ty — ke-toan/<thẻ> (hộp thư đi, lỗi, ánh xạ, giao tiếp, kỳ quản trị, đối chiếu).
  // M17-4: đấu thầu toàn công ty (không cần chọn dự án) — dau-thau[/cot] (bảng hoặc cột theo trạng thái), dau-thau/co-hoi/<mã> (chi tiết).
  // M17-4b: một giá dự thầu (phương án, phiên bản) — dau-thau/gia-du-thau/<mã>.
  if (parts[0] === 'dau-thau' && parts[1] === 'gia-du-thau' && parts[2]) return { page: 'gia-du-thau', id: parts[2] };
  if (parts[0] === 'dau-thau') return parts[1] === 'co-hoi' && parts[2] ? { page: 'co-hoi-du-thau', id: parts[2] } : { page: 'dau-thau', view: parts[1] === 'cot' ? 'cot' : 'bang' };
  // M17-4c: hồ sơ năng lực toàn công ty — ho-so-nang-luc/<thẻ>[/<mã công trình hoặc chứng chỉ cần mở>].
  if (parts[0] === 'ho-so-nang-luc') return { page: 'ho-so-nang-luc', tab: isCapabilityTab(parts[1]) ? parts[1] : 'cong-trinh', id: isCapabilityTab(parts[1]) ? (parts[2] ?? null) : null };
  if (parts[0] === 'ke-toan') return { page: 'ke-toan', tab: isAccountingTab(parts[1]) ? parts[1] : 'hop-thu-di' };
  // M8-7: tài khoản của tôi (tự đổi mật khẩu).
  if (parts[0] === 'tai-khoan') return { page: 'tai-khoan' };
  // M8-11 (docs/58 mục G.3): nhà cung cấp — nha-cung-cap/bao-gia[/<nhóm>], nha-cung-cap/bao-gia/yeu-cau/<mã>, nha-cung-cap/don-mua[/<mã>].
  if (parts[0] === 'nha-cung-cap' && parts[1] === 'bao-gia') {
    if (parts[2] === 'yeu-cau' && parts[3]) return { page: 'bao-gia-ncc', tab: 'con-han', id: parts[3] };
    return { page: 'bao-gia-ncc', tab: isQuoteTab(parts[2]) ? parts[2] : 'con-han', id: null };
  }
  if (parts[0] === 'nha-cung-cap' && parts[1] === 'don-mua') return { page: 'don-mua-ncc', id: parts[2] ?? null };
  // M21-10b: năng suất – danh mục toàn công ty — nang-suat/<thẻ>[/<mã bộ số liệu tham khảo cần mở>].
  if (parts[0] === 'nang-suat') return { page: 'nang-suat-danh-muc', tab: isCatalogTab(parts[1]) ? parts[1] : 'loai-cong-viec', id: isCatalogTab(parts[1]) ? (parts[2] ?? null) : null };
  // M8-5: quản trị — người dùng, tài khoản ngoài, nhật ký truy cập.
  if (parts[0] === 'ma-dinh-danh') return { page: 'ma-dinh-danh' };
  if (parts[0] === 'quan-tri') return { page: 'quan-tri', tab: isAdminTab(parts[1]) ? parts[1] : 'nguoi-dung' };
  // M26-5: dự án mẫu — danh sách, chi tiết (cây, khối lượng, hồ sơ), tạo dự án theo bước.
  if (parts[0] === 'du-an-mau' && parts[1] && parts[2] === 'tao') return { page: 'tao-tu-mau', id: parts[1] };
  if (parts[0] === 'du-an-mau' && parts[1]) return { page: 'chi-tiet-du-an-mau', id: parts[1], tab: isTemplateTab(parts[2]) ? parts[2] : 'cay' };
  if (parts[0] === 'du-an-mau') return { page: 'du-an-mau' };
  // M29-6: tin nhắn trên máy tính — danh sách hoặc một cuộc.
  if (parts[0] === 'tin-nhan') return { page: 'tin-nhan', id: parts[1] ?? null };
  // M30-10 (docs/63 mục 6.6): cuộc họp — danh sách, lập, sửa, chi tiết. Query (duAnId) nằm trên hash, không thuộc route.
  if ((parts[0] ?? '').split('?')[0] === 'cuoc-hop') {
    const second = parts[1]?.split('?')[0];
    const third = parts[2]?.split('?')[0];
    if (!second) return { page: 'cuoc-hop' };
    if (second === 'lap') return { page: 'lap-cuoc-hop' };
    if (third === 'sua') return { page: 'sua-cuoc-hop', id: second };
    return { page: 'chi-tiet-cuoc-hop', id: second };
  }
  // SX-13: dau-vet/<loại>/<mã hồ sơ>.
  if (parts[0] === 'dau-vet' && parts[1] && parts[2]) return { page: 'dau-vet-ho-so', loai: parts[1].split('?')[0], id: parts[2].split('?')[0] };
  return { page: 'du-an' };
}

export function href(path: string): string {
  return `#/${path.replace(/^\//, '')}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
