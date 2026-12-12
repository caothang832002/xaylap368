// docs/40 mục 5 (bắt buộc): mọi truy vấn dữ liệu thuộc dự án đi qua MỘT lớp lọc phạm vi dùng chung,
// không viết điều kiện lọc rải rác. Lớp này là phần mở rộng của Prisma (Prisma client extension),
// gắn vào mọi truy vấn của người dùng qua PrismaService.forUser().
//
// Bất biến (được bài kiểm thử tests/server/iam-project-scope-schema.test.ts soát lại theo schema.prisma):
// - Mọi bảng có cột projectId phải nằm trong PROJECT_SCOPED_MODELS hoặc SCOPE_EXEMPT_MODELS (có lý do).
// - Quan hệ từ bảng không lọc trỏ sang bảng có lọc phải nằm trong GUARDED_RELATIONS, để chặn include lọt dữ liệu.
//
// Truy vấn SQL thuần ($queryRaw) không đi qua lớp này: phải dùng scopeSqlProjectIds() bên dưới.

import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { ProjectSet } from './user-context.js';

/** Bảng thuộc dự án → tên cột chứa mã dự án. */
export const PROJECT_SCOPED_MODELS: Readonly<Record<string, string>> = {
  Project: 'id',
  AuditLog: 'projectId',
  BidPackage: 'projectId',
  WbsNode: 'projectId',
  Contract: 'projectId',
  ContractPart: 'projectId',
  ContractVersion: 'projectId',
  BoqLine: 'projectId',
  Attachment: 'projectId',
  PaymentPeriod: 'projectId',
  PaymentLine: 'projectId',
  PaymentDeduction: 'projectId',
  RetentionEntry: 'projectId',
  PendingAdjustment: 'projectId',
  InvoiceRequest: 'projectId',
  LegalCheckResult: 'projectId',
  JvMember: 'projectId',
  JvPendingAllocation: 'projectId',
  JvScopeItem: 'projectId',
  JvPeriodAllocation: 'projectId',
  SubcontractOverride: 'projectId',
  // SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ.
  WipHandover: 'projectId',
  WipHandoverLine: 'projectId',
  WipHandoverItem: 'projectId',
  Advance: 'projectId',
  AdvanceDisbursement: 'projectId',
  AdvanceRecovery: 'projectId',
  Retention: 'projectId',
  Guarantee: 'projectId',
  GuaranteeAmendment: 'projectId',
  KeyPersonnel: 'projectId',
  SiteDiary: 'projectId',
  SiteDiaryWorkLine: 'projectId',
  SiteDiaryResource: 'projectId',
  SiteDiaryMaterial: 'projectId',
  SiteDiaryTemplate: 'projectId',
  SiteDiaryConfirmation: 'projectId',
  SiteDiaryIncident: 'projectId',
  StopWorkOrder: 'projectId',
  AiProposal: 'projectId',
  ProjectAiSetting: 'projectId',
  AcceptanceRequest: 'projectId',
  AcceptanceRecord: 'projectId',
  AcceptanceLine: 'projectId',
  AcceptanceSignature: 'projectId',
  AcceptanceSetting: 'projectId',
  AcceptanceEvent: 'projectId',
  InvoiceObligation: 'projectId',
  Invoice: 'projectId',
  CashEntry: 'projectId',
  CashAllocation: 'projectId',
  JvDistribution: 'projectId',
  // M9 (docs/45): kho công ty có projectId = null — chỉ người thấy MỌI dự án (vai trò toàn công ty) đọc, ghi được.
  Warehouse: 'projectId',
  StockVoucher: 'projectId',
  StockVoucherLine: 'projectId',
  StockEntry: 'projectId',
  MaterialNorm: 'projectId',
  StockNormSetting: 'projectId',
  MaterialRequisition: 'projectId',
  MaterialRequisitionLine: 'projectId',
  PurchaseOrder: 'projectId',
  PurchaseOrderLine: 'projectId',
  // AI-4 (docs/75): lý do chấp nhận cờ đơn giá.
  PriceFlagAcceptance: 'projectId',
  // M8-10 (docs/58 mục G.2): lịch giao do nhà cung cấp đề xuất.
  PurchaseOrderDeliveryPlan: 'projectId',
  PurchaseOrderDeliveryPlanLine: 'projectId',
  // M9-9 (docs/58 mục E.2): yêu cầu báo giá, báo giá, chọn (cấp công ty projectId = null — chỉ người vai trò toàn công ty đọc, ghi).
  QuotationRequest: 'projectId',
  QuotationRequestLine: 'projectId',
  QuotationInvite: 'projectId',
  Quotation: 'projectId',
  QuotationLine: 'projectId',
  QuotationAward: 'projectId',
  QuotationAwardLine: 'projectId',
  // M9-10 (docs/58 mục E.2): biên bản kiểm nhận thuộc dự án của kho (kho công ty projectId = null — chỉ người vai trò toàn công ty đọc, ghi).
  ReceiptInspection: 'projectId',
  ReceiptInspectionLine: 'projectId',
  SupplierInvoice: 'projectId',
  SupplierInvoiceLine: 'projectId',
  // M12-6b: biên bản giao nhận hàng giao thẳng.
  DeliveryNote: 'projectId',
  DeliveryNoteLine: 'projectId',
  SupplierPayment: 'projectId',
  SupplierPaymentAllocation: 'projectId',
  // M10 (docs/46): đề trình, hỏi đáp kỹ thuật, tồn tại hiện trường.
  Submittal: 'projectId',
  SubmittalRound: 'projectId',
  Rfi: 'projectId',
  RfiEntry: 'projectId',
  SiteIssue: 'projectId',
  // M27-3 (docs/58 mục F.3): trạng thái theo bên và cấu hình bên được theo dõi của dự án.
  PartyStatus: 'projectId',
  ProjectPartySetting: 'projectId',
  // M6 (docs/46): danh mục hồ sơ hoàn thành.
  CompletionItem: 'projectId',
  MaterialDossier: 'projectId',
  Drawing: 'projectId',
  DrawingRevision: 'projectId',
  // SX-8 (docs/73): ghi chú và đánh dấu trên phiên bản bản vẽ thuộc dự án.
  DrawingMarkup: 'projectId',
  // M28-5 (docs/61 mục 3.6): người theo dõi bản vẽ và xác nhận đã xem phiên bản mới.
  DrawingWatcher: 'projectId',
  DrawingRevisionAck: 'projectId',
  // M7 (docs/46): bảo hiểm, thiết bị và kiểm định, bảo hành.
  InsurancePolicy: 'projectId',
  Equipment: 'projectId',
  EquipmentInspection: 'projectId',
  Warranty: 'projectId',
  WarrantyClaim: 'projectId',
  // M7-2: thông báo nhắc hạn của từng người (ngoài phạm vi dự án, truy vấn còn lọc theo người nhận).
  ReminderNotification: 'projectId',
  // M8-6: phần việc mở thêm cho tài khoản ngoài theo dự án.
  ExternalAccessSetting: 'projectId',
  // M11 (docs/47): thay đổi hợp đồng.
  ContractChange: 'projectId',
  ContractChangeSource: 'projectId',
  ContractChangeLine: 'projectId',
  ContractChangeApproval: 'projectId',
  ContractMilestone: 'projectId',
  ContractChangeTimeLine: 'projectId',
  ContractChangePriceLine: 'projectId',
  PaymentPeriodChange: 'projectId',
  // M12-1 (docs/48): tiến độ thi công.
  Schedule: 'projectId',
  ScheduleTask: 'projectId',
  ScheduleTaskQuantity: 'projectId',
  ScheduleTaskManualProgress: 'projectId',
  ScheduleDependency: 'projectId',
  ScheduleBaseline: 'projectId',
  ScheduleBaselineTask: 'projectId',
  ScheduleSetting: 'projectId',
  ScheduleImport: 'projectId',
  // M12-10: lịch sử chỉnh ngày kế hoạch.
  ScheduleTaskChange: 'projectId',
  // M12-5 (docs/48): dự toán nội bộ và sổ chi phí. Khoản mục chi phí (CostCode) dùng chung toàn công ty, không có projectId.
  CostBudget: 'projectId',
  CostBudgetLine: 'projectId',
  CostEntry: 'projectId',
  // M13-2 (docs/49 mục 4.11): thẻ chấm công thuộc dự án.
  Timesheet: 'projectId',
  TimesheetWorker: 'projectId',
  TimesheetLaborLine: 'projectId',
  TimesheetQuantity: 'projectId',
  // M13-4 (docs/49 mục 3.2): giờ máy trên thẻ chấm công thuộc dự án của thẻ.
  TimesheetMachineLine: 'projectId',
  // M13-5 (docs/49 mục 4.11): nhiên liệu, lệnh sửa chữa thuộc dự án (lệnh chưa biết dự án: projectId null — chỉ người toàn công ty).
  FuelLog: 'projectId',
  WorkOrder: 'projectId',
  WorkOrderEvent: 'projectId',
  // M13-6: hợp đồng thuê máy thuộc dự án.
  MachineRental: 'projectId',
  // M13-8: điều động thuộc dự án đến — người theo dự án chỉ thấy điều động về dự án mình; người toàn công ty thấy cả bảng.
  ResourceAssignment: 'projectId',
  // M14-1 (docs/51 mục M14.3): phiên duyệt và bước thuộc dự án của chứng từ (chứng từ không thuộc dự án: projectId null — chỉ người toàn công ty).
  ApprovalRequest: 'projectId',
  ApprovalStep: 'projectId',
  // M15-1 (docs/51 mục M15.3): chứng từ xuất sang kế toán thuộc dự án của chứng từ gốc.
  AccountingOutbox: 'projectId',
  // M15-2: chênh mã hạch toán thuộc dự án của chứng từ.
  AccountingRefMismatch: 'projectId',
  // TQ-3 (docs/58 mục D.2): chốt tháng đủ dữ liệu chi phí. Việc M21-4 sẽ bổ sung dòng.
  ProfitSnapshot: 'projectId',
  // M21-4 (docs/54 mục 3.3): dòng chốt hiệu quả tháng, cấu hình thuế của hợp đồng nhận thầu thuộc dự án.
  ProfitSnapshotLine: 'projectId',
  ContractRevenueSetting: 'projectId',
  // M21-5 (docs/54 mục 3.4): bảng giá thành ngày thuộc dự án.
  DailyUnitCost: 'projectId',
  // M22-2 (docs/55 mục 3.1): dự báo chụp hằng tuần thuộc dự án.
  ForecastSnapshot: 'projectId',
  // M22-7 (docs/55 mục 3.4): lần đọc phiếu và dòng trích thuộc dự án. Bí danh vật tư (MaterialAlias) là danh mục toàn công ty, không có projectId.
  DocumentExtraction: 'projectId',
  DocumentExtractionLine: 'projectId',
  // M21-7 (docs/54 mục 4.8): kiểm kê hiện trường thuộc dự án. Hao hụt cho phép (MaterialLossAllowance) là cấu hình toàn công ty, không có projectId.
  SiteMaterialCount: 'projectId',
  // M21-8 (docs/54 mục 3.7): ghi chú điều phối của kế hoạch huy động thuộc dự án.
  ResourcePlanNote: 'projectId',
  // M26-3 (docs/58 mục C.2): người theo dõi và bước khởi tạo đánh dấu không áp dụng thuộc dự án.
  ProjectFollower: 'projectId',
  ProjectSetupWaiver: 'projectId',
  // M26-4 (docs/58 mục C.3): thư mục hồ sơ thuộc dự án. Mẫu dự án là danh mục toàn công ty, không có projectId.
  ProjectFolder: 'projectId',
  // M27-1 (docs/58 mục F): tài liệu hồ sơ và từng phiên bản tệp thuộc dự án. Quyền thư mục kiểm thêm ở src/dossiers.
  ProjectDocument: 'projectId',
  ProjectDocumentVersion: 'projectId',
  // M21-1 (docs/54 mục 3.1): gắn dòng BOQ với loại công việc thuộc dự án của hợp đồng; định mức hao phí riêng dòng BOQ thuộc dự án (định mức theo loại công việc toàn công ty có projectId null).
  BoqLineWorkType: 'projectId',
  ProductivityNorm: 'projectId',
  ProductivityNormMachine: 'projectId',
  // M21-2 (docs/54 mục 3.2): kế hoạch sản lượng và dòng thuộc dự án. Mục tiêu sản lượng công ty (CompanyOutputTarget) không có projectId.
  OutputPlan: 'projectId',
  OutputPlanLine: 'projectId',
  // M12-13 (docs/58 mục A.3): kế hoạch kỳ (tháng, tuần) và dòng thuộc dự án.
  PeriodPlan: 'projectId',
  PeriodPlanLine: 'projectId',
  // M25-1 (docs/58 mục B.3): bản lưu báo cáo dựng sẵn (projectId null = toàn công ty / kho công ty).
  SavedReportRun: 'projectId',
  // M25-3 (docs/58 mục B.5): bảng ghép dòng BOQ giao thầu ↔ nhận thầu thuộc dự án.
  SubcontractLineMapping: 'projectId',
  // M31-10 (docs/64 mục 3.7): công cụ dụng cụ thuộc dự án (kho công ty có projectId = null — chỉ người vai trò toàn công ty đọc, ghi qua lớp lọc).
  ToolItem: 'projectId',
  CameraProjectPeriod: 'projectId', // M24-1
  CameraEvent: 'projectId', // M24-2
  CameraHourlyCount: 'projectId', // M24-3
  CameraMachineSegment: 'projectId', // M24-3
  CameraReconciliation: 'projectId', // M24-4
  CameraEscalation: 'projectId', // CAM-2: chuỗi báo vượt cấp (tác vụ định kỳ dùng prisma gốc; nút Đã nhận kiểm người nhận)
  CameraProjectLegal: 'projectId', // M24-8
  ToolLotBalance: 'projectId',
  ToolMovement: 'projectId',
  ToolIssueSlip: 'projectId',
  ToolIssueSlipLine: 'projectId',
  ToolIncidentReport: 'projectId',
  // M31-11 (docs/64 mục 3.7): kiểm kê và hiệu chuẩn công cụ thuộc dự án (kho công ty có projectId = null).
  ToolStocktake: 'projectId',
  ToolStocktakeLine: 'projectId',
  ToolCalibration: 'projectId',
  // M23-1 (docs/56 mục 3.1, 4.8): tài liệu an toàn và ghi nhận chấp thuận bên ngoài thuộc dự án.
  SafetyDocument: 'projectId',
  SafetyDocumentAcceptance: 'projectId',
  // M23-2 (docs/56 mục 3.2, 4.8): buổi họp an toàn đầu ca và người dự thuộc dự án.
  SafetyBriefing: 'projectId',
  SafetyBriefingAttendee: 'projectId',
  // M23-3 (docs/56 mục 3.3, 4.8): phân tích rủi ro công việc và các bước thuộc dự án (mẫu JhaTemplate là cấu hình toàn công ty).
  JobHazardAnalysis: 'projectId',
  JhaStep: 'projectId',
  // M23-3b (docs/56 mục 3.3, 4.8): giấy phép làm việc và gia hạn thuộc dự án.
  WorkPermit: 'projectId',
  WorkPermitExtension: 'projectId',
  // M23-4 (docs/56 mục 3.4, 4.8): kế hoạch kiểm tra, phiếu kiểm tra và kết quả, chất thải, quan trắc thuộc dự án
  // (mẫu ChecklistTemplate là cấu hình toàn công ty).
  InspectionSchedule: 'projectId',
  FieldInspection: 'projectId',
  QualityPlan: 'projectId', // M31-1 (docs/64 mục 3.1)
  QualityPlanItem: 'projectId', // M31-1
  QualityHoldRelease: 'projectId', // M31-1b (docs/64 mục 3.1): chấp thuận điểm dừng
  QualityTest: 'projectId', // M31-2 (docs/64 mục 3.3): mẫu thí nghiệm
  QualityTestResult: 'projectId', // M31-2: kết quả theo tuổi
  NonConformance: 'projectId', // M31-3 (docs/64 mục 3.4): NCR
  NonConformanceVerification: 'projectId', // M31-3: kiểm tra lại NCR
  SubcontractorEvaluation: 'projectId', // M31-8 (docs/64 mục 3.6): đánh giá thầu phụ
  SubcontractorEvaluationLine: 'projectId', // M31-8: dòng tiêu chí
  TeamReimbursement: 'projectId', // M32-15b (docs/67 mục 11 điểm 3): đề nghị hoàn ứng của đội
  TeamReimbursementItem: 'projectId', // M32-15b: khoản tự quyết trong đề nghị
  ProjectOpeningBalance: 'projectId', // M32-16 (docs/66 mục 7): số liệu đầu kỳ khi chuyển sang phần mềm
  FieldInspectionResult: 'projectId',
  WasteRecord: 'projectId',
  EnvironmentalMeasurement: 'projectId',
  // M23-5 (docs/56 mục 3.5, 3.8, 4.8): sự cố và mọi bảng con (kể cả chi tiết nhạy cảm — lọc phạm vi trước, quyền SU_CO_NHAY_CAM_XEM sau),
  // quan sát từ nguồn ngoài thuộc dự án.
  SafetyEvent: 'projectId',
  SafetyEventPerson: 'projectId',
  SafetyEventSensitive: 'projectId',
  SafetyInvestigation: 'projectId',
  SafetyEventObligation: 'projectId',
  SafetyEventAction: 'projectId',
  SafetyEventNote: 'projectId',
  SafetyObservation: 'projectId',
  // M23-7 (docs/56 mục 4.7): giờ công nhập tay theo tháng cho chỉ số an toàn thuộc dự án.
  SafetyManhourEntry: 'projectId',
  // docs/70: chấm công vào/ra theo vị trí, ghim trên bản vẽ, hóa đơn điện tử đầu vào đã lưu vào một dự án.
  SiteCheckIn: 'projectId',
  SiteGateCode: 'projectId', // CC-QR-1 (docs/76): mã QR cổng chấm công
  DrawingPin: 'projectId',
  InboundEInvoice: 'projectId',
  InboundEInvoiceLine: 'projectId',
  // Đề xuất dời việc kế tiếp sau khi sửa một công việc tiến độ (chưa duyệt thì chưa đổi ngày việc sau).
  ScheduleShiftProposal: 'projectId',
  MaterialLot: 'projectId',
  MaterialLotEvent: 'projectId',
  // docs/72: kế hoạch vốn năm, mốc gửi cơ quan thanh toán, sổ tay nghiệm thu, bộ hồ sơ gia hạn, cờ việc sợ mưa.
  PublicCapitalPlan: 'projectId',
  AgencyPaymentMark: 'projectId',
  AcceptanceHandbookRule: 'projectId',
  ExtensionBundle: 'projectId',
  RainWorkMark: 'projectId',
  // PL-16: PDF để ký và lần kiểm chữ ký thuộc dự án của biên bản hoặc kỳ thanh toán.
  SignedPdf: 'projectId',
  SignatureCheck: 'projectId',
  // docs/71: mô hình IFC và ghim / gắn tiến độ trên phần tử. VC-7 (docs/74): lượt và mục kiểm xung đột mô hình.
  BimModel: 'projectId',
  BimPin: 'projectId',
  BimElementTask: 'projectId',
  BimClashRun: 'projectId',
  BimClashItem: 'projectId',
  PhotoLabelSuggestion: 'projectId', // AI-3: vết gợi ý loại lỗi từ ảnh
  // docs/71: ảnh 360 trên bản vẽ thuộc dự án; SX-1 (docs/73): ghim lỗi trên ảnh 360 thuộc dự án.
  SitePhoto360: 'projectId',
  // docs/73 SX-2: điểm chụp cố định trên mặt bằng thuộc dự án.
  CapturePoint360: 'projectId',
  SitePhoto360Pin: 'projectId',
  // SX-5 (docs/73): album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát.
  PhotoAlbum: 'projectId',
  PhotoAlbumItem: 'projectId',
  PhotoAlbumShare: 'projectId',
  // docs/73 SX-4: tem QR vị trí và mục gắn trên tem thuộc dự án.
  LocationTag: 'projectId',
  LocationTagLink: 'projectId',
  // SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại.
  WeeklyQuickReport: 'projectId',
  WeeklyQuickReportLine: 'projectId',
  // docs/73 SX-7: bản ghi biểu mẫu, sổ theo dõi nội bộ thuộc dự án (định nghĩa biểu mẫu dùng chung, không có projectId).
  InternalFormEntry: 'projectId',
  // SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày.
  DroneSurveyBatch: 'projectId',
  DronePhoto: 'projectId',
};

/** Bảng có cột projectId nhưng không lọc theo phạm vi xem, kèm lý do. */
export const SCOPE_EXEMPT_MODELS: Readonly<Record<string, string>> = {
  DocumentTransmittal:
    'Phiếu chuyển giao tài liệu VC-3 (docs/74): projectId chỉ có khi tài liệu thuộc dự án; phiếu của kho công ty, đơn vị có projectId null. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/doc-store/transmittal.controller.ts tự kiểm KHO_HO_SO_CHIA_SE / KHO_HO_SO_QUAN_LY (dự án: ở dự án đó) và quyền xem từng tài liệu; tài khoản ngoài chỉ thấy phiếu gửi cho chính mình.',
  DocumentDisposalRequest:
    'Đề nghị hủy tài liệu kho hồ sơ M28-2b (docs/61 mục 4.4): projectId chỉ có khi mọi tài liệu thuộc một dự án; đề nghị của kho công ty, đơn vị có projectId null. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/doc-store/disposal.controller.ts tự kiểm KHO_HO_SO_QUAN_LY (dự án: KHO_HO_SO_QUAN_LY hoặc HO_SO_DU_AN_QUAN_LY ở dự án đó) và quyền xem từng tài liệu.',
  CorrespondenceBook:
    'Sổ văn thư M28-3 (docs/61 mục 3.4, 4.9): projectId chỉ có với sổ của dự án; sổ công ty, đơn vị có projectId null. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/correspondence/correspondence.controller.ts tự kiểm VAN_THU_SO (sổ công ty, đơn vị: vai trò toàn công ty; sổ dự án: ở dự án đó).',
  Correspondence:
    'Mục sổ văn thư M28-3 (docs/61 mục 3.4, 4.9): projectId tùy chọn (văn bản của công ty, đơn vị không thuộc dự án). Quyền xem mục sổ = xem được tài liệu kho của mục (ba lớp quyền src/doc-store/access.ts) hoặc là văn thư phụ trách sổ (mục MAT chỉ thấy số, ngày), người lập. Bộ điều khiển src/correspondence/correspondence.controller.ts tự lọc.',
  AssistantConversation:
    'Phiên hỏi đáp của trợ lý (M22-4): projectId chỉ là dự án đang chọn lúc hỏi. Bộ điều khiển src/assistant/assistant.controller.ts chỉ đọc phiên của chính người hỏi; quản trị AI (AI_QUAN_TRI toàn công ty) xem vết. Số liệu trong câu trả lời đã lọc theo quyền người hỏi lúc hỏi.',
  AssistantTerm:
    'Từ điển nghiệp vụ của trợ lý (M22-4): danh mục toàn công ty, projectId chỉ là bí danh dự án. Chỉ AI_QUAN_TRI toàn công ty đọc, sửa (src/assistant/assistant.controller.ts); trợ lý chỉ dùng bí danh trỏ vào dự án trong phạm vi người hỏi (kế hoạch ngoài phạm vi bị bỏ).',
  ReferenceProject:
    'Công trình đã làm của kho hồ sơ năng lực (M17-1): danh mục toàn công ty, projectId chỉ là liên kết tùy chọn tới dự án trong phần mềm. Phòng kế hoạch không có DU_AN_XEM mà vẫn lập, lọc kho. Bộ điều khiển src/bidding/capability.controller.ts kiểm quyền NANG_LUC_XEM / NANG_LUC_SUA.',
  AccessLog: 'Nhật ký truy cập (M8-2): hệ thống ghi; chỉ người có quyền NHAT_KY_TRUY_CAP_XEM toàn công ty đọc (src/access/access-log.controller.ts).',
  NotificationDelivery:
    'Nhật ký gửi kênh ngoài (email, Zalo — docs/70): projectId tùy chọn vì có nhắc không thuộc dự án. Lớp lọc chung loại dòng projectId null. Bộ điều khiển src/reminders/channels.controller.ts chỉ trả dòng của chính người nhận.',
  RoleAssignment: 'Bảng phân quyền; chỉ người có quyền NGUOI_DUNG_QUAN_LY đọc, ghi (src/users).',
  PermissionGrant: 'Bảng phân quyền; chỉ người có quyền NGUOI_DUNG_QUAN_LY đọc, ghi (src/users).',
  DeliveryTicket:
    'Vé giao của trạm trộn (M16-2): chứng từ của trạm — danh mục toàn công ty, trưởng trạm không có DU_AN_XEM mà vẫn lập vé tới mọi dự án. Bộ điều khiển src/mixing/delivery-tickets.controller.ts tự lọc theo dự án người xem có TRAM_TRON_XEM / TRAM_TRON_NHAN; đơn giá và tiền chỉ người có DON_GIA_NOI_BO_XEM thấy.',
  HaulLocation:
    'Địa điểm nhận – đổ của chuyến xe (M16-3): danh mục toàn công ty (trạm, mỏ, bãi thải, kho, công trường); projectId chỉ để gắn công trường với dự án. Không có số tiền; bộ điều khiển src/mixing/haul-trips.controller.ts kiểm quyền CHUYEN_XE_*.',
  HaulTrip:
    'Chuyến xe (M16-3): ghi theo xe — trưởng trạm, phòng thiết bị không có DU_AN_XEM mà vẫn ghi, xác nhận chuyến tới mọi dự án; chuyến có thể không thuộc dự án (đổ ở bãi thải). Bộ điều khiển src/mixing/haul-trips.controller.ts tự lọc theo dự án người xem có CHUYEN_XE_GHI / CHUYEN_XE_XAC_NHAN; không có số tiền trên chuyến.',
  WorkTask:
    'Việc M20 (docs/53 mục 4.8): projectId tùy chọn. Người được giao, người liên quan và chuỗi quản lý phải thấy việc kể cả khi không có vai trò ở dự án; việc không gắn dự án có projectId null. Lớp lọc chung loại hàng projectId null và không diễn tả được người liên quan ngoài dự án. Bộ điều khiển src/work/work.controller.ts tự lọc: việc gắn dự án không riêng tư còn hiện với người có DU_AN_XEM (visibleProjects — cùng tập dự án với lớp lọc); việc không gắn dự án lọc theo người liên quan, chuỗi quản lý và đơn vị.',
  WorkLabel:
    'Nhãn việc M30-1 (docs/63 mục 3.1, 5): projectId tùy chọn. Nhãn cá nhân, đơn vị và công ty có projectId null; người tạo nhãn cá nhân phải dùng được kể cả khi không có vai trò ở dự án. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/work/work-board.controller.ts tự lọc theo phạm vi nhãn, người tạo và quyền VIEC_NHAN_SUA.',
  KpiScorecard:
    'Bộ chỉ tiêu M18-1 (docs/51 mục M18.4): đối tượng là dự án (projectId) hoặc đơn vị (orgUnitId, projectId null). Lớp lọc chung loại hàng projectId null nên bộ của đơn vị không diễn tả được. Bộ điều khiển src/kpi/kpi.controller.ts tự lọc: bộ dự án chỉ trong visibleProjects của người xem (cùng tập với lớp lọc) và cần KPI_XEM ở dự án; bộ đơn vị chỉ người thuộc đơn vị đó (Employee.orgUnitId, trưởng đơn vị) hoặc có KPI_XEM toàn công ty.',
  EmployeeProjectHistory:
    'Công trình đã làm của nhân viên (M19-3, docs/52 mục 3.3): danh mục hồ sơ nhân sự toàn công ty, projectId chỉ là liên kết tùy chọn (công trình trước khi có phần mềm thì trống). Phòng nhân sự không có DU_AN_XEM mà vẫn xem, nhập. Bộ điều khiển src/personnel/employee-history.controller.ts kiểm NHAN_SU_HO_SO_XEM / NHAN_SU_HO_SO_SUA / NANG_LUC_DANH_GIA hoặc chính nhân viên.',
  AttendanceEntry:
    'Chấm công văn phòng M19-4 (docs/52 mục 3.4): hồ sơ nhân sự toàn công ty, projectId chỉ ghi nơi ban chỉ huy chấm (tùy chọn). Phòng nhân sự không có DU_AN_XEM mà vẫn chấm, chốt. Bộ điều khiển src/personnel/attendance.controller.ts kiểm CHAM_CONG_VP_LAP / CHAM_CONG_VP_DUYET (toàn công ty, hoặc theo dự án với dòng của dự án đó), NHAN_SU_HO_SO_XEM hoặc chính nhân viên.',
  AttendancePeriod:
    'Bảng công tháng M19-4 (docs/52 mục 3.4): phạm vi đơn vị (projectId null) hoặc dự án. Lớp lọc chung loại hàng projectId null nên bảng công đơn vị không diễn tả được. Bộ điều khiển src/personnel/attendance.controller.ts kiểm CHAM_CONG_VP_DUYET toàn công ty khi chốt, mở lại; xem cần CHAM_CONG_VP_LAP / CHAM_CONG_VP_DUYET / NHAN_SU_HO_SO_XEM.',
  PayrollCostSplit:
    'Phân bổ chi phí lương M19-6 (docs/52 mục 3.5, 4.8): projectId tùy chọn (phần về đơn vị không có dự án) và là lương từng người — không mở theo vai trò dự án. Bộ điều khiển src/payroll/payroll.controller.ts kiểm LUONG_XEM / LUONG_LAP / LUONG_CHOT toàn công ty; sổ chi phí dự án chỉ có bút toán gộp theo kỳ (nguồn BANG_LUONG).',
  RecurringTask:
    'Mẫu việc định kỳ M20-2 (docs/53 mục 3.1): projectId tùy chọn. Người giao và người thực hiện phải thấy mẫu kể cả khi không có vai trò ở dự án. Bộ điều khiển src/work/work-recurring.controller.ts tự lọc theo người giao, người thực hiện và quyền VIEC_DINH_KY_SUA.',
  TrainingCourse:
    'Khóa đào tạo M19-7b (docs/52 mục 3.7): danh mục toàn công ty; M23-6b (docs/56 mục 3.6) thêm projectId tùy chọn chỉ để gắn khóa "phổ biến nội quy công trường" với đúng một dự án (khóa thường có projectId null). Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/personnel/training.controller.ts và src/safety/safety-training.controller.ts tự kiểm DAO_TAO_SUA, NHAN_SU_HO_SO_XEM, AN_TOAN_XEM, HUAN_LUYEN_AT_SUA và phạm vi dự án.',
  TrainingSession:
    'Buổi đào tạo M19-7b (docs/52 mục 3.7, 5): projectId tùy chọn (đào tạo tại công trường), buổi ở văn phòng không thuộc dự án. Lớp lọc chung loại hàng projectId null. Phòng nhân sự không có DU_AN_XEM mà vẫn lập, xem. Bộ điều khiển src/personnel/training.controller.ts kiểm DAO_TAO_SUA (toàn công ty, hoặc theo dự án với buổi của dự án đó) hoặc NHAN_SU_HO_SO_XEM toàn công ty.',
  PeriodicReport:
    'Báo cáo định kỳ M20-4 (docs/53 mục 3.4, 4.7): projectId tùy chọn (chỉ có với báo cáo đối tượng DU_AN; báo cáo CA_NHAN và DON_VI có projectId null). Người lập và người nhận được cấu hình phải thấy báo cáo; số liệu tiền trong phần tự động được che theo quyền xem tiền của từng người xem tại bộ điều khiển src/work/periodic-reports.controller.ts.',
  ChatConversation:
    'Nhắn tin M29-1 (docs/62 mục 3.1, 4.8): projectId tùy chọn và không phải cửa đọc. Cuộc trò chuyện 1–1 không thuộc dự án; nhóm có thể gắn dự án. Quyền đọc chỉ là thành viên — quản trị, ban giám đốc không đọc trộm cuộc trò chuyện mình không tham gia. Lớp lọc chung loại hàng projectId null và không diễn tả được thành viên ngoài dự án. Bộ điều khiển src/chat/chat.controller.ts tự kiểm thành viên.',
  Meeting:
    'Cuộc họp M30-8 (docs/63 mục 3.4, 4.6): projectId tùy chọn. Người dự, chủ trì và thư ký phải thấy cuộc họp kể cả khi không có vai trò ở dự án; cuộc họp không gắn dự án có projectId null. Lớp lọc chung loại hàng projectId null và không diễn tả được người dự ngoài dự án. Bộ điều khiển src/work/meetings.controller.ts tự lọc.',
  MeetingSeries:
    'Mẫu họp M30-8 (docs/63 mục 3.4, 4.6): projectId tùy chọn. Người tạo, chủ trì và thư ký phải thấy mẫu kể cả khi không có vai trò ở dự án; mẫu không gắn dự án có projectId null. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/work/meetings.controller.ts tự lọc.',
  MeetingAction:
    'Dòng kết luận – giao việc của biên bản họp M30-9 (docs/63 mục 3.4, 4.6): projectId tùy chọn, mặc định theo cuộc họp. Chỉ đọc qua biên bản của cuộc họp; bộ điều khiển src/work/meeting-minutes.controller.ts kiểm quyền xem cuộc họp như M30-8.',
  SupplierEvaluation:
    'Đánh giá nhà cung cấp M9-10 (docs/58 mục E.2, E.3): nhà cung cấp là danh mục toàn công ty, đánh giá có thể lập ở cấp công ty (projectId null) hoặc gắn một dự án/đơn mua đã đóng; điểm đánh giá gần nhất được dùng khi so sánh báo giá giữa các dự án. Lớp lọc chung loại hàng projectId null. Bộ điều khiển src/purchasing/supplier-evaluations.controller.ts và bảng so sánh báo giá tự kiểm quyền và phạm vi dự án.',
};

/**
 * Quan hệ từ bảng KHÔNG lọc sang bảng CÓ lọc. Include/select các quan hệ này qua client của người dùng
 * bị chặn, vì Prisma không áp phần mở rộng cho truy vấn lồng nhau.
 */
export const GUARDED_RELATIONS: Readonly<Record<string, readonly string[]>> = {
  // M31-1 (docs/64 mục 3.1): dòng mẫu kế hoạch chất lượng là cấu hình toàn công ty; mục kế hoạch đã áp thuộc dự án.
  QualityPlanTemplateLine: ['planItems'],
  // docs/73 SX-7: phiên bản biểu mẫu nội bộ là cấu hình toàn công ty; bản ghi của phiên bản thuộc dự án.
  InternalFormVersion: ['entries'],
  // M15-2: nhật ký giao tiếp kế toán là của toàn công ty; chênh mã trong đó thuộc dự án.
  AccountingExchange: ['mismatches'],
  // M28-6: việc trích chữ và chữ theo trang thuộc về tệp đính kèm (tệp có thể thuộc dự án).
  TextExtractionJob: ['attachment'],
  FileTextPage: ['attachment'],
  // M28-13: chỉ mục tìm theo nghĩa.
  EmbeddingJob: ['attachment'],
  FileEmbedding: ['attachment'],
  RoleAssignment: ['project'],
  PermissionGrant: ['project'],
  // M13-4: máy là danh mục toàn công ty; kiểm định và giờ máy trên thẻ thuộc dự án.
  Machine: ['inspections', 'timesheetUse', 'fuelLogs', 'workOrders', 'rentals'],
  Partner: ['investorProjects', 'pmuProjects', 'supervisorProjects', 'contractsAsPartyA', 'contractsAsPartyB', 'jvMemberships', 'guaranteesAsBank', 'guaranteesAsBeneficiary'],
  // M17-2: cơ hội dự thầu là của công ty; bảo lãnh dự thầu đã gắn dự án (sau khi trúng) thì thuộc dự án.
  BidOpportunity: ['guarantees'],
  // M26-3: người dùng không thuộc một dự án; danh sách theo dõi và vết "không áp dụng" thì có.
  User: ['followedProjects', 'setupWaivers'],
  // M21-1: loại công việc là danh mục toàn công ty; gắn dòng BOQ và định mức hao phí thuộc dự án (hoặc toàn công ty).
  WorkType: ['boqLinks', 'productivityNorms'],
  // M18-1: bộ chỉ tiêu miễn lớp lọc (bộ đơn vị không có dự án); không include dự án qua bộ chỉ tiêu.
  KpiScorecard: ['project'],
  // M28-1 (docs/61 mục 3.1): đơn vị là danh mục toàn công ty; thư mục, tài liệu kho hồ sơ (gồm cả nhánh dự án) đọc qua src/doc-store.
  // M32-3 (docs/67 mục 3.2): dự án của khu vực/đội đọc qua src/access/region-scope.ts và lớp lọc dự án, không include qua đơn vị.
  OrgUnit: ['docFolders', 'docDocuments', 'regionProjects', 'teamProjects'],
  // M28-1 (docs/61 mục 3.3): chỉ định người xem không có projectId; tài liệu, thư mục được chỉ định có thể thuộc dự án.
  DocumentAccessGrant: ['document', 'folder'],
  // M28-8 (docs/61 mục 3.9): chia sẻ cho tài khoản ngoài không có projectId; chỉ đọc qua src/doc-store/share.controller.ts.
  DocumentShare: ['document', 'folder'],
  // M28-2: mục lục tệp nén không có projectId — chỉ đọc qua src/doc-store sau khi đã kiểm quyền xem tài liệu.
  ArchiveEntry: ['version'],
  // M24-1: camera là danh mục toàn công ty; thời kỳ thuộc dự án.
  Camera: ['periods', 'events'],
  CameraAnalyzer: ['events'],
  // CAM-2 (docs/75): bậc đã gửi của chuỗi báo vượt cấp không có projectId — chỉ đọc qua src/camera/camera-escalation*.ts.
  CameraEscalationStep: ['escalation'],
};

const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn', 'upsert']);

const DENIED = 'Bạn không có quyền với dữ liệu của dự án này.';

type Args = Record<string, unknown> & {
  where?: Record<string, unknown>;
  data?: unknown;
  create?: unknown;
  update?: unknown;
  include?: Record<string, unknown>;
  select?: Record<string, unknown>;
};

function scopeCondition(field: string, projects: ProjectSet): Record<string, unknown> | null {
  if (projects === 'ALL') return null;
  return { [field]: { in: [...projects] } };
}

/** Thêm điều kiện phạm vi, giữ nguyên các trường khóa duy nhất ở mức ngoài (findUnique cần vậy). */
function withScope(where: Record<string, unknown> | undefined, cond: Record<string, unknown>) {
  const current = where ?? {};
  const existingAnd = current.AND === undefined ? [] : Array.isArray(current.AND) ? current.AND : [current.AND];
  return { ...current, AND: [cond, ...existingAnd] };
}

function assertProjectAllowed(value: unknown, projects: ProjectSet): void {
  if (projects === 'ALL') return;
  if (typeof value !== 'string' || !projects.has(value)) throw new ForbiddenException(DENIED);
}

function checkWriteData(data: unknown, field: string, projects: ProjectSet, requireField: boolean): void {
  const rows = Array.isArray(data) ? data : [data];
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue;
    const value = (row as Record<string, unknown>)[field];
    if (value === undefined && !requireField) continue;
    assertProjectAllowed(value, projects);
  }
}

function assertNoGuardedRelations(model: string, args: Args): void {
  const guarded = GUARDED_RELATIONS[model];
  if (!guarded) return;
  for (const key of ['include', 'select'] as const) {
    const spec = args[key];
    if (!spec) continue;
    for (const relation of guarded) {
      if (spec[relation]) {
        throw new ForbiddenException(
          `Không được lấy kèm "${relation}" từ ${model}: dữ liệu dự án phải truy vấn qua lớp lọc phạm vi.`,
        );
      }
    }
  }
}

/** M8-2: điều kiện lọc dòng thêm theo bảng (tài khoản ngoài), xem src/access/external-access.ts. `null` = không thu hẹp thêm. */
export type ExtraRowCondition = (model: string) => Promise<Record<string, unknown> | null>;

/** Phần mở rộng Prisma áp phạm vi dự án `projects` cho mọi truy vấn; `extra` thu hẹp thêm theo dòng cho tài khoản ngoài. */
export function projectScopeExtension(projects: ProjectSet, extra?: ExtraRowCondition) {
  return Prisma.defineExtension({
    name: 'project-scope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = (args ?? {}) as Args;
          const field = PROJECT_SCOPED_MODELS[model];
          if (!field) {
            assertNoGuardedRelations(model, a);
            return query(args);
          }
          const cond = scopeCondition(field, projects);
          if (cond && WHERE_OPERATIONS.has(operation)) {
            a.where = withScope(a.where, cond);
          }
          if (extra && WHERE_OPERATIONS.has(operation)) {
            const rowCond = await extra(model);
            if (rowCond) a.where = withScope(a.where, rowCond);
          }
          if (CREATE_OPERATIONS.has(operation) && !(model === 'Project' && operation !== 'upsert')) {
            // Tạo dự án mới chưa có mã để so; quyền tạo dự án kiểm ở tầng nghiệp vụ.
            checkWriteData(operation === 'upsert' ? a.create : a.data, field, projects, true);
          }
          if (operation.startsWith('update') || operation === 'upsert') {
            const data = operation === 'upsert' ? a.update : a.data;
            checkWriteData(data, field, projects, false);
          }
          return query(a as typeof args);
        },
      },
    },
  });
}

/** Cho truy vấn SQL thuần: danh sách mã dự án được phép, hoặc null nếu được xem mọi dự án. */
export function scopeSqlProjectIds(projects: ProjectSet): string[] | null {
  return projects === 'ALL' ? null : [...projects];
}
