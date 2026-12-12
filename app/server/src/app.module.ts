import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AcceptanceController } from './acceptance/acceptance.controller.js';
import { AcceptanceSigningController } from './acceptance/acceptance-signing.controller.js';
import { AiController } from './ai/ai.controller.js';
import { AiRegistryController } from './ai/ai-registry.controller.js';
import { PersonalDataController } from './privacy/personal-data.controller.js';
import { AdvancesController } from './advances/advances.controller.js';
import { AttachmentsController } from './attachments/attachments.controller.js';
import { FileStoreController } from './attachments/file-store.controller.js';
import { AccessLogController } from './access/access-log.controller.js';
import { DossierTrailController } from './audit/dossier-trail.controller.js';
import { AccessLogInterceptor, AccessLogService } from './access/access-log.service.js';
import { AuthController, InitialAdminBootstrap } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { TwoFactorController, TwoFactorService } from './auth/two-factor.controller.js';
import { TwoFactorMailer } from './auth/two-factor.js';
import { BoqController } from './boq/boq.controller.js';
import { AccountingController } from './cashflow/accounting.controller.js';
import { CashController } from './cashflow/cash.controller.js';
import { DebtsController } from './cashflow/debts.controller.js';
import { InvoicesController } from './cashflow/invoices.controller.js';
import { JvDistributionController } from './cashflow/jv-distribution.controller.js';
import { ChangesController } from './changes/changes.controller.js';
import { ChatController } from './chat/chat.controller.js';
import { ChatGateway } from './chat/chat.gateway.js';
import { ChatPushJobsService } from './chat/chat-push-jobs.js';
import { ChatRetentionJobsService } from './chat/chat-retention.js';
import { MilestonesController } from './changes/milestones.controller.js';
import { ScheduleController } from './schedule/schedule.controller.js';
import { ScheduleBaselinesController } from './schedule/schedule-baselines.controller.js';
import { ScheduleImportController } from './schedule/schedule-import.controller.js';
import { ScheduleProgressController } from './schedule/schedule-progress.controller.js';
import { ScheduleShareController } from './schedule/schedule-share.controller.js';
import { TaskCostCenterController } from './schedule/task-cost-center.controller.js';
import { ScheduleChangesController } from './schedule/schedule-changes.controller.js';
import { ScheduleCpmController } from './schedule/schedule-cpm.controller.js';
import { WeeklySummaryController } from './reports/weekly-summary.controller.js';
import { PeriodPlansController } from './schedule/period-plans.controller.js';
import { WeeklyQuickController } from './schedule/weekly-quick.controller.js';
import { CostBudgetsController } from './cost/cost-budgets.controller.js';
import { EstimateImportController } from './cost/estimate-import.controller.js';
import { AssetLabelsController } from './labels/asset-labels.controller.js';
import { LocationTagsController } from './labels/location-tags.controller.js';
import { NationalIdController } from './projects/national-id.controller.js';
import { CostCodesController } from './cost/cost-codes.controller.js';
import { CostEntriesController } from './cost/cost-entries.controller.js';
import { CostReportController } from './cost/cost-report.controller.js';
import { CompletionController } from './completion/completion.controller.js';
import { CompletionExportController } from './completion/completion-export.controller.js';
import { DrawingsController } from './completion/drawings.controller.js';
import { DrawingOverlayController } from './completion/drawing-overlay.controller.js';
import { DrawingPinsController } from './completion/drawing-pins.controller.js';
import { DrawingTrackingController } from './completion/drawing-tracking.controller.js';
import { FileNamingController } from './completion/file-naming.controller.js';
import { MaterialDossiersController } from './completion/material-dossiers.controller.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { ResponseInterceptor } from './common/response.interceptor.js';
import { ContractsController } from './contracts/contracts.controller.js';
import { RegimeController } from './contracts/regime.controller.js';
import { VersionsController } from './contracts/versions.controller.js';
import { DiaryController } from './diary/diary.controller.js';
import { UniqueController } from './unique/unique.controller.js';
import { WeatherController } from './diary/weather.controller.js';
import { StopOrdersController } from './diary/stop-orders.controller.js';
import { GuaranteesController } from './guarantees/guarantees.controller.js';
import { HealthController } from './health/health.controller.js';
import { JvController } from './jv/jv.controller.js';
import { LegalRulesController } from './legal/legal-rules.controller.js';
import { LegalRulesService } from './legal/legal-rules.service.js';
import { OrgUnitsController } from './org/org-units.controller.js';
import { FieldPhotosController } from './overview/field-photos.controller.js';
import { MixingController } from './mixing/mixing.controller.js';
import { DeliveryTicketsController } from './mixing/delivery-tickets.controller.js';
import { HaulTripsController } from './mixing/haul-trips.controller.js';
import { BidsController } from './bidding/bids.controller.js';
import { EstimatesController } from './bidding/estimates.controller.js';
import { CapabilityController } from './bidding/capability.controller.js';
import { OverviewController } from './overview/overview.controller.js';
import { PartyStatusController } from './fieldwork/party-status.controller.js';
import { RfisController } from './fieldwork/rfis.controller.js';
import { SiteIssuesController } from './fieldwork/site-issues.controller.js';
import { EquipmentController } from './deadlines/equipment.controller.js';
import { InsuranceController } from './deadlines/insurance.controller.js';
import { WarrantyController } from './deadlines/warranty.controller.js';
import { SubmittalsController } from './fieldwork/submittals.controller.js';
import { TechnicalDashboardController } from './fieldwork/technical-dashboard.controller.js';
import { PaymentDossierController } from './payments/payment-dossier.controller.js';
import { DossierReadinessController } from './payments/dossier-readiness.controller.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentChangesController } from './payments/payment-changes.controller.js';
import { PaymentWorkflowController } from './payments/payment-workflow.controller.js';
import { PartnersController } from './partners/partners.controller.js';
import { PurchaseOrdersController } from './purchasing/purchase-orders.controller.js';
import { PriceAnomalyController } from './ai/price-anomaly.js';
import { PriceAnomalyDocsController } from './ai/price-anomaly-docs.controller.js';
import { TeamReimbursementsController } from './purchasing/team-reimbursements.controller.js';
import { OpeningBalancesController } from './projects/opening-balances.controller.js';
import { QuotationsController } from './purchasing/quotations.controller.js';
import { InspectionsController } from './purchasing/inspections.controller.js';
import { SupplierEvaluationsController } from './purchasing/supplier-evaluations.controller.js';
import { RequisitionsController } from './purchasing/requisitions.controller.js';
import { SupplierInvoicesController } from './purchasing/supplier-invoices.controller.js';
import { DeliveryNotesController } from './purchasing/delivery-notes.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PrismaService } from './prisma/prisma.service.js';
import { LaborController } from './labor/labor.controller.js';
import { TimesheetReportController } from './labor/timesheet-report.controller.js';
import { MachinesController } from './machines/machines.controller.js';
import { MachineServiceController } from './machines/machine-service.controller.js';
import { MachineRentalsController } from './machines/machine-rentals.controller.js';
import { ApprovalPoliciesController } from './approvals/approval-policies.controller.js';
import { ConfigTemplatesController } from './config-templates/config-templates.controller.js';
import { ApprovalsController } from './approvals/approvals.controller.js';
import { DelegationsController } from './approvals/delegations.controller.js';
import { AccountingLinkController } from './accounting/accounting-link.controller.js';
import { AccountingExchangeController } from './accounting/accounting-exchange.controller.js';
import { AccountingPeriodController } from './accounting/accounting-period.controller.js';
import { MachineBoardController } from './machines/machine-board.controller.js';
import { DispatchController } from './machines/dispatch.controller.js';
import { TimesheetsController } from './labor/timesheets.controller.js';
import { SiteCheckController } from './labor/site-check.controller.js';
import { GateCodesController } from './labor/gate-codes.controller.js';
import { FacePhotoRetentionJobsService } from './labor/face-photo.js';
import { SignatureController } from './signature/signature.controller.js';
import { BimController } from './bim/bim.controller.js';
import { BimClashController } from './bim/bim-clash.controller.js';
import { BimDiffController } from './bim/bim-diff.controller.js';
import { BimProgressController } from './bim/bim-progress.controller.js';
import { Photo360Controller } from './photos/photo360.controller.js';
import { PhotoAlbumController } from './photos/photo-album.controller.js';
import { CapturePointController } from './photos/capture-point.controller.js';
import { Photo360PinsController } from './photos/photo360-pins.controller.js';
import { DronePhotoController } from './photos/drone-photo.controller.js';
import { TodayController } from './today/today.controller.js';
import { WorkInboxController } from './work/work-inbox.controller.js';
import { WorkRecurringController } from './work/work-recurring.controller.js';
import { PeriodicReportsController } from './work/periodic-reports.controller.js';
import { WorkBoardController } from './work/work-board.controller.js';
import { WorkTasksController } from './work/work.controller.js';
import { VoiceTaskController } from './work/voice-task.controller.js';
import { WorkloadController } from './work/workload.controller.js';
import { WorkTransferController } from './work/work-transfer.controller.js';
import { MeetingsController } from './work/meetings.controller.js';
import { MeetingMinutesController } from './work/meeting-minutes.controller.js';
import { CalendarController } from './work/calendar.controller.js';
import { KpiController } from './kpi/kpi.controller.js';
import { OutputConfigController } from './output/output-config.controller.js';
import { DailyUnitCostController, DailyUnitCostJobsService } from './output/daily-unit-cost.controller.js';
import { MaterialLossController } from './output/material-loss.controller.js';
import { ResourcePlanController } from './output/resource-plan.controller.js';
import { ProductivityReferenceController } from './output/productivity-reference.controller.js';
import { ProductivityNormsController } from './output/productivity-norms.controller.js';
import { OutputPlansController } from './output/output-plans.controller.js';
import { OutputActualController } from './output/output-actual.controller.js';
import { ProfitController } from './output/profit.controller.js';
import { WorkTypesController } from './output/work-types.controller.js';
import { PersonnelController } from './personnel/personnel.controller.js';
import { SafetyBaseController } from './safety/safety-base.controller.js';
import { SafetyMetricsController } from './safety/safety-metrics.controller.js';
import { SafetyBriefingsController } from './safety/safety-briefings.controller.js';
import { SafetyEventsController } from './safety/safety-events.controller.js';
import { SafetyTrainingController } from './safety/safety-training.controller.js';
import { SafetyInspectionsController } from './safety/safety-inspections.controller.js';
import { QualityPlansController } from './quality/quality-plans.controller.js';
import { QualityDossierController } from './quality/quality-dossier.controller.js';
import { QualityInspectionsController } from './quality/quality-inspections.controller.js';
import { QualityTestsController } from './quality/quality-tests.controller.js';
import { SubcontractorEvaluationsController } from './quality/subcontractor-evaluations.controller.js';
import { WipHandoverController } from './subcontracts/wip-handover.controller.js';
import { InternalFormsController } from './internal-forms/internal-forms.controller.js';
import { NonConformanceController } from './quality/ncr.controller.js';
import { SafetyJhaController } from './safety/safety-jha.controller.js';
import { SafetyPermitJobsService } from './safety/safety-permit-jobs.js';
import { DocRetentionJobsService } from './doc-store/lifecycle.js';
import { TextExtractController } from './doc-store/text-extract/text-extract.controller.js';
import { TextExtractionJobsService } from './doc-store/text-extract/service.js';
import { EmbeddingJobsService } from './doc-store/semantic/indexer.js';
import { SemanticSearchController } from './doc-store/semantic/semantic.controller.js';
import { SafetyPermitsController } from './safety/safety-permits.controller.js';
import { EmployeesController } from './personnel/employees.controller.js';
import { LaborContractsController } from './personnel/labor-contracts.controller.js';
import { AttendanceController } from './personnel/attendance.controller.js';
import { PayrollController } from './payroll/payroll.controller.js';
import { SalaryAdvancesController } from './payroll/salary-advances.controller.js';
import { EmployeeHistoryController } from './personnel/employee-history.controller.js';
import { CompetencyController } from './personnel/competency.controller.js';
import { TrainingController } from './personnel/training.controller.js';
import { DossiersController } from './dossiers/dossiers.controller.js';
import { DocStoreController } from './doc-store/doc-store.controller.js';
import { DocSearchController } from './doc-store/search/search.controller.js';
import { CorrespondenceController } from './correspondence/correspondence.controller.js';
import { CorrespondenceProcessingController } from './correspondence/processing.controller.js';
import { DocDisposalController } from './doc-store/disposal.controller.js';
import { DocShareController } from './doc-store/share.controller.js';
import { DocTransmittalController } from './doc-store/transmittal.controller.js';
import { TechnicalStandardsController } from './doc-store/standards/standards.controller.js';
import { ProjectsController } from './projects/projects.controller.js';
import { ProjectSetupController } from './projects/setup.controller.js';
import { ProjectTemplatesController } from './projects/templates.controller.js';
import { InAppNotifier, NOTIFIERS, ReminderNotificationService } from './reminders/notifier.js';
import { NotificationChannelsController } from './reminders/channels.controller.js';
import { emailNotifierFromEnv, zaloNotifierFromEnv } from './reminders/outbound-channels.js';
import { EInvoiceController } from './einvoice/einvoice.controller.js';
import { NotificationsController } from './reminders/notifications.controller.js';
import { FeedbackController } from './feedback/feedback.controller.js';
import { ReminderCenterService } from './reminders/reminder-center.service.js';
import { RemindersController } from './reminders/reminders.controller.js';
import { CommandCenterController } from './command/command.controller.js';
import { ForecastController } from './command/forecast.controller.js';
import { AssistantController } from './assistant/assistant.controller.js';
import { AssistantService } from './assistant/assistant.service.js';
import { CommandJobsService, DailyBriefService, ForecastService } from './command/forecast.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { CameraController } from './camera/camera.controller.js';
import { CameraAdminController } from './camera/camera-admin.controller.js';
import { SubcontractMappingsController } from './reports/subcontract-mappings.controller.js';
import { CameraIngestController } from './camera/camera-ingest.controller.js';
import { CameraJobsController, CameraJobsService } from './camera/camera-jobs.js';
import { CameraReconcileController } from './camera/camera-reconcile.controller.js';
import { CameraProgressController } from './camera/camera-progress.controller.js';
import { CameraOverviewController } from './camera/camera-overview.controller.js';
import { CameraSafetyController } from './camera/camera-safety.controller.js';
import { CameraEscalationController } from './camera/camera-escalation.controller.js';
import { CameraTamperController } from './camera/camera-tamper.controller.js';
import { PhotoLabelController } from './ai/photo-label.controller.js';
import { CameraEscalationService } from './camera/camera-escalation.service.js';
import { ToolCatalogController } from './tools/tool-catalog.controller.js';
import { ToolIssuesController } from './tools/tool-issues.controller.js';
import { ToolTransfersController } from './tools/tool-transfers.controller.js';
import { ToolIncidentsController } from './tools/tool-incidents.controller.js';
import { ToolStocktakesController } from './tools/tool-stocktakes.controller.js';
import { ToolCalibrationValueController } from './tools/tool-calibration-value.controller.js';
import { NormsController } from './stock/norms.controller.js';
import { StockVouchersController } from './stock/stock-vouchers.controller.js';
import { DocumentExtractionController } from './ai/document.controller.js';
import { WarehousesController } from './stock/warehouses.controller.js';
import { SubcontractsController } from './subcontracts/subcontracts.controller.js';
import { ExternalPortalController } from './external/external-portal.controller.js';
import { SupplierPortalController } from './external/supplier-portal.controller.js';
import { DeliveryPlansController } from './purchasing/delivery-plans.controller.js';
import { UsersController } from './users/users.controller.js';
import { WbsController } from './wbs/wbs.controller.js';

@Module({
  imports: [PrismaModule],
  controllers: [
    HealthController,
    AuthController,
    TwoFactorController,
    UsersController,
    ExternalPortalController,
    SupplierPortalController, // M8-10: cổng nhà cung cấp — báo giá, đơn mua, lịch giao, kiểm nhận, hóa đơn khi bật cờ
    ProjectsController,
    ProjectSetupController, // M26-3: bước khởi tạo dự án, danh mục nhóm – lĩnh vực – giai đoạn, người theo dõi
    ProjectTemplatesController, // M26-4: dự án mẫu — lưu theo phần, xem trước, tạo dự án từ mẫu
    DossiersController, // M27-1: hồ sơ dự án — cây mẫu, tài liệu có phiên bản, tự gom, gói nén
    DocDisposalController, // M28-2b: đề nghị hủy tài liệu đến hạn lưu trữ (M14 HUY_TAI_LIEU), hủy tệp có biên bản
    CorrespondenceController, // M28-3: văn thư — sổ, vào sổ đến, dự thảo và phát hành văn bản đi (cấp số có khóa dòng sổ), hủy giữ số
    CorrespondenceProcessingController, // M28-4: chuyển xử lý văn bản đến (sinh việc M20), trình duyệt văn bản đi M14 (VAN_BAN_DI)
    TextExtractController, // M28-6: trích chữ, nhận dạng chữ, bản nháp thông tin của tài liệu kho
    DocShareController, // M28-8: chia sẻ tài liệu kho có hạn cho tài khoản ngoài, nhật ký mở
    DocTransmittalController, // VC-3: phiếu chuyển giao tài liệu cho bên ngoài, bên nhận xác nhận đã nhận
    TechnicalStandardsController, // AI-1 (docs/75): kho Văn bản kỹ thuật, hỏi đáp tiêu chuẩn chỉ trích nguyên văn từ văn bản trong kho
    SemanticSearchController, // M28-13: trạng thái chỉ mục tìm theo nghĩa, chạy hàng đợi bằng tay (quản trị kho)
    DocSearchController, // M28-7: tìm hồ sơ — tìm toàn văn có/không dấu, tìm bằng lời (MAU_CAU), lọc quyền trong câu truy vấn, nhật ký tìm
    DocStoreController, // M28-1: kho hồ sơ toàn công ty — phạm vi, cây mẫu, ba lớp quyền xem, chỉ định người xem
    OrgUnitsController,
    PartnersController,
    WbsController,
    ContractsController,
    BoqController,
    AttachmentsController,
    FileStoreController,
    VersionsController,
    RegimeController,
    LegalRulesController,
    JvController,
    SubcontractsController,
    AdvancesController,
    GuaranteesController,
    PersonnelController,
    SafetyMetricsController, // M23-7: chỉ số an toàn — giờ công, ngày không tai nạn, tần suất nội bộ, tỷ lệ họp, kiểm tra đúng hạn, xuất Excel theo kỳ, giờ công nhập tay
    SafetyTrainingController, // M23-6: huấn luyện an toàn và thẻ — nhóm đối tượng (trống), yêu cầu, hồ sơ, thẻ công nhân, QR, đủ điều kiện theo ngày
    SafetyEventsController, // M23-5: sự cố, tai nạn, suýt xảy ra — báo nhanh, báo ngay, bảng nhạy cảm (PL-17), điều tra, nghĩa vụ theo tham số, lệnh dừng, quan sát nguồn ngoài
    QualityDossierController, // M31-4: hồ sơ chất lượng theo hạng mục (cây có số đếm, hồ sơ một hạng mục, tải gói có bảng kê, AccessLog)
    QualityPlansController, // M31-1: kế hoạch kiểm tra – thử nghiệm — loại thí nghiệm, mẫu có phiên bản, kế hoạch dự án, áp mẫu, số lần yêu cầu – đã làm – còn thiếu
    QualityInspectionsController, // M31-2: phiếu kiểm tra chất lượng KTCL- trên bảng phiếu dùng chung, cảnh báo điểm dừng, tự mở tồn tại theo cấu hình
    NonConformanceController, // M31-3: NCR — mở rộng tồn tại chất lượng, phân tích, chấp thuận nhượng bộ, kiểm tra lại, cảnh báo PL-77 khi nghiệm thu
    InternalFormsController, // SX-7 (docs/73): trình tạo biểu mẫu, sổ theo dõi nội bộ — định nghĩa có phiên bản, bản ghi theo dự án
    WipHandoverController, // SX-3 (docs/73): biên bản bàn giao dở dang giữa tổ đội, thầu phụ — hai bên xác nhận, khóa
    SubcontractorEvaluationsController, // M31-8: đánh giá nhà thầu phụ — cấu hình có hiệu lực, chỉ số NCR/mốc/an toàn, chia lại trọng số, chụp số khi trình, duyệt M14, điểm đối tác, gợi ý
    QualityTestsController, // M31-2: thí nghiệm TN-, kết quả theo tuổi, gợi ý so yêu cầu người nhập, kết luận có tệp, đính chính
    SafetyInspectionsController, // M23-4: kiểm tra an toàn, vệ sinh môi trường — mẫu có phiên bản, kế hoạch và lượt, phiếu, tỷ lệ đạt, sinh tồn tại, chất thải, quan trắc
    SafetyPermitsController, // M23-3b: giấy phép làm việc — cấp/từ chối/tạm dừng/mở lại/gia hạn/đóng, hết hạn tự động, kiểm khi cấp chỉ cảnh báo
    SafetyJhaController, // M23-3: phân tích rủi ro công việc — ma trận cấu hình, bước, mẫu dùng lại, duyệt theo mức rủi ro còn lại, phiên bản
    SafetyBriefingsController, // M23-2: họp an toàn đầu ca — khóa đồng bộ, người dự bốn loại chủ thể, đính chính, điền sẵn, cảnh báo chưa họp
    SafetyBaseController, // M23-1: nền an toàn — cấu hình anToan, thư viện chủ đề, mối nguy, loại việc nguy hiểm, tài liệu an toàn
    EmployeesController, // M19-1: hồ sơ nhân viên, chức danh, dữ liệu riêng tư, tệp hồ sơ, cấu hình nhanSu
    PayrollController, // M19-5: thành phần lương, kỳ lương, tính theo công, PL-59/PL-60 chỉ gợi ý, duyệt M14 BANG_LUONG, chốt, hủy chốt
    SalaryAdvancesController, // M19-5: tạm ứng lương, duyệt M14 DE_NGHI_CHI
    AttendanceController, // M19-4: chấm công văn phòng, ngày lễ, đơn nghỉ, phép năm, bảng công tháng hợp nhất (PL-52 cảnh báo)
    LaborContractsController, // M19-2: hợp đồng lao động, phụ lục, giá trị hiệu lực tại ngày, PL-57, PL-61 (cảnh báo)
    EmployeeHistoryController, // M19-3: công trình đã làm, tổng kinh nghiệm
    CompetencyController, // M19-7: khung năng lực, yêu cầu chức danh, chứng chỉ, đánh giá, khoảng thiếu
    TrainingController, // M19-7b: khóa, kế hoạch năm, buổi, người học, kết quả sinh chứng chỉ và đánh giá
    RemindersController,
    NotificationChannelsController,
    DocumentExtractionController, // M22-7: đọc phiếu giao hàng, phiếu cân, hóa đơn (AI chỉ đề xuất)
    CommandCenterController, // M22-1: trung tâm điều hành — việc cần xử lý, trạng thái người xem, cấu hình troLyAi
    ForecastController, // M22-2: dự báo tiến độ, chi phí; chụp hằng tuần; bản tin sáng
    AssistantController, // M22-4: trợ lý hỏi đáp — công cụ đọc số liệu, kế hoạch, kiểm số, vết
    DiaryController,
    UniqueController, // docs/72: nói một lần ra giấy tờ, soi hồ sơ, đèn kiểm tra, vốn năm, gia hạn, luật đổi, lịch mưa, sổ tay nghiệm thu
    WeatherController, // docs/70, PL-01: gợi ý thời tiết nhật ký từ tọa độ công trường
    StopOrdersController,
    AiController,
    AiRegistryController,
    PersonalDataController,
    AcceptanceController,
    AcceptanceSigningController,
    PaymentsController,
    PaymentDossierController,
    DossierReadinessController,
    PaymentWorkflowController,
    PaymentChangesController,
    InvoicesController,
    CashController,
    DebtsController,
    JvDistributionController,
    AccountingController,
    WarehousesController,
    StockVouchersController,
    NormsController,
    RequisitionsController,
    SupplierInvoicesController,
    EInvoiceController, // PL-66: nhập XML hóa đơn điện tử đầu vào, xem trước rồi mới lưu
    DeliveryNotesController,
    PurchaseOrdersController,
    PriceAnomalyController,
    PriceAnomalyDocsController, // AI-4b: cờ đơn giá ở hợp đồng giao thầu, dự toán nội bộ; giá tham khảo ở đề xuất vật tư
    TeamReimbursementsController,
    OpeningBalancesController, // M32-16: số liệu đầu kỳ
    DeliveryPlansController, // M8-10: phòng vật tư xử lý lịch giao nhà cung cấp đề xuất
    QuotationsController, // M9-9: yêu cầu báo giá, báo giá, so sánh, chọn → đơn mua nháp, cấu hình muaSam
    InspectionsController, // M9-10: biên bản kiểm nhận hàng về trên phiếu nhập nháp và lập phiếu trả nhà cung cấp (TRA_NCC)
    SupplierEvaluationsController, // M9-10: đánh giá nhà cung cấp và 5 chỉ số tự động
    OverviewController,
    FieldPhotosController,
    MixingController,
    CapabilityController,
    BidsController,
    EstimatesController,
    DeliveryTicketsController,
    HaulTripsController,
    SubmittalsController,
    RfisController,
    SiteIssuesController,
    TechnicalDashboardController, // VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật (tồn tại, RFI, đề trình)
    PartyStatusController, // M27-3: trạng thái theo từng bên — sinh khi tạo, cập nhật bên mình, ghi nhận hộ, cấu hình dự án
    CompletionController,
    CompletionExportController,
    MaterialDossiersController,
    // M28-5: đường dẫn cố định (ban-ve/can-xac-nhan) phải đăng ký TRƯỚC ban-ve/:id của DrawingsController.
    DrawingTrackingController,
    FileNamingController, // VC-2: quy ước đặt tên tệp (cấu hình, không chặn khi tải lên)
    DrawingsController,
    DrawingPinsController, // docs/70: ghim tồn tại và hỏi đáp lên bản vẽ
    DrawingOverlayController, // SX-8: so sánh chồng lớp PDF và ghi chú, đánh dấu trên bản vẽ
    InsuranceController,
    EquipmentController,
    WarrantyController,
    NotificationsController,
    FeedbackController,
    AccessLogController,
    DossierTrailController,
    ChangesController,
    MilestonesController,
    ScheduleController,
    ScheduleBaselinesController,
    ScheduleImportController,
    ScheduleProgressController,
    ScheduleShareController,
    TaskCostCenterController,
    ScheduleChangesController, // M12-10: kéo thả qua API có lý do và cảnh báo, lịch sử chỉnh ngày kế hoạch, tùy chỉnh cột bảng
    ScheduleCpmController, // Đường găng CPM, nhìn trước vài tuần, duyệt đề xuất dời việc kế tiếp
    WeeklySummaryController, // Bản nháp tóm tắt báo cáo tuần; không tự gửi
    PeriodPlansController, // M12-13: kế hoạch kỳ (tháng, tuần), chia theo ngày làm việc dùng chung với M21, so thực hiện, tự đóng, xuất Excel
    WeeklyQuickController, // SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại — điền khối lượng theo hạng mục, so kế hoạch – thực tế và ước tính ngày xong
    CostCodesController,
    CostBudgetsController,
    EstimateImportController, // Nhập dự toán Excel Eta/GXD, giữ mã định mức (PL-51, chưa đối chiếu tệp thật)
    AssetLabelsController, // Tem QR máy thi công và lô vật tư
    LocationTagsController, // docs/73 SX-4: tem QR vị trí (trụ, nhịp, lý trình)
    NationalIdController, // PL-48: mã định danh quốc gia, chỉ lưu và xuất chỗ cắm
    CostEntriesController,
    CostReportController,
    LaborController, // M13-1
    TimesheetsController, // M13-2
    SiteCheckController, // docs/70: chấm công vào/ra theo GPS
    GateCodesController, // CC-QR-1 (docs/76): mã QR cổng chấm công, ảnh khuôn mặt có đồng ý
    SignatureController, // PL-16: xuất PDF để ký, tải PDF đã ký, kiểm PAdES/CMS; nhà cung cấp ký từ xa chưa chọn
    BimController, // docs/71: mô hình IFC, ghim phần tử, gắn tiến độ
    BimClashController, // VC-7 (docs/74): kiểm xung đột giữa hai mô hình IFC theo hộp bao cấu kiện, tạo tồn tại ghim trên mô hình
    BimDiffController, // VC-8 (docs/74): so sánh hai phiên bản mô hình IFC
    BimProgressController, // SX-9 (docs/73): tô màu tiến độ trên mô hình IFC, bóc khối lượng đã nghiệm thu để đối chiếu
    Photo360Controller, // docs/71: ảnh 360 trên bản vẽ, so theo ngày
    CapturePointController, // docs/73 SX-2: điểm chụp cố định trên mặt bằng, xem theo ngày, so hai ngày
    Photo360PinsController, // SX-1 (docs/73): ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và phiếu khắc phục
    PhotoAlbumController, // SX-5 (docs/73): album ảnh chia sẻ có hạn cho chủ đầu tư, tư vấn giám sát
    DronePhotoController, // SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt
    TimesheetReportController, // M13-3: bảng công tháng, xuất Excel
    MachinesController, // M13-4: máy thi công, đơn giá giờ máy, đồng hồ, kiểm định của máy
    MachineServiceController, // M13-5: nhiên liệu, kế hoạch bảo dưỡng, lệnh sửa chữa và bảo dưỡng
    MachineRentalsController, // M13-6: hợp đồng thuê máy, ghi trả, đối chiếu hóa đơn thuê
    ApprovalPoliciesController, // M14-1: bảng hạn mức duyệt có phiên bản, xem trước
    ConfigTemplatesController, // M32-5: bộ cấu hình mẫu (xem trước, nạp, lịch sử), quy ước mã công trình
    ApprovalsController, // M14-1: hộp Chờ tôi duyệt, truy vết phiên duyệt, tờ trình KHAC
    DelegationsController, // M14-1: ủy quyền duyệt có thời hạn và trần
    AccountingLinkController, // M15-1: ánh xạ kế toán, hộp thư đi chứng từ
    AccountingExchangeController, // M15-2: xuất tệp chứng từ, nhập kết quả, nhật ký giao tiếp, phát lại, chênh mã
    AccountingPeriodController, // M15-3: kỳ quản trị (khóa, mở lại), đối chiếu công nợ với tệp số dư từ kế toán
    MachineBoardController, // M13-7: số liệu màn hình máy thi công (KPI, dự án đang ở, bảo dưỡng kế tiếp, giờ máy theo ngày)
    DispatchController, // M13-8: điều động máy, tổ đội, công nhân; nơi đang ở; sắp về – sắp đi
    TodayController, // M26-1: trang Hôm nay — nguồn việc, nhắc hạn, nút làm nhanh, dự án gần đây, trang đầu
    KpiController, // M18-1: bộ chỉ tiêu KPI dự án và đơn vị — thư viện, mẫu, bộ, chốt kỳ, điều chỉnh, duyệt M14 loại KPI
    WorkRecurringController, // M20-2: mẫu định kỳ — đăng ký trước `cong-viec/:id`
    WorkInboxController, // M20-2, M20-3: Việc của tôi, tắt nhắc theo dõi, tìm người (`cong-viec/nguoi` trước `cong-viec/:id`)
    WorkBoardController, // M30-1: bảng Kanban, nhãn, bước chuyển (`cong-viec/bang`, `cong-viec/nhan` trước `cong-viec/:id`)
    WorkloadController, // M30-5: khối lượng việc (`cong-viec/khoi-luong` trước `cong-viec/:id`)
    WorkTransferController, // M30-6: chuyển giao hàng loạt (`cong-viec/chuyen-giao` trước `cong-viec/:id`)
    VoiceTaskController, // M30-13: giao việc bằng giọng nói (`cong-viec/soan-tu-loi-noi` trước `cong-viec/:id`)
    WorkTasksController, // M20-1: giao việc — dữ liệu và API
    MeetingsController, // M30-8: cuộc họp — dữ liệu và API
    MeetingMinutesController, // M30-9: biên bản họp, giao việc từ biên bản
    CalendarController, // M30-11: lịch, đường dẫn lịch iCalendar
    PeriodicReportsController, // M20-4: báo cáo định kỳ — mẫu, tạo kỳ, lập, nộp chụp số liệu, xem, nhận xét, trả lại, kế hoạch kỳ sau thành việc, tổng hợp đơn vị
    OutputConfigController, // M21-1: cấu hình sanLuong
    DailyUnitCostController, // M21-5: giá thành theo ngày, dựng lại
    ResourcePlanController, // M21-8: kế hoạch huy động nguồn lực (nhu cầu, khả năng đáp ứng, vật tư tháng), ghi chú điều phối
    MaterialLossController, // M21-7: hao hụt cho phép, kiểm kê hiện trường, bảng hao hụt thi công và hao hụt kho
    ProductivityReferenceController, // M21-6: năng suất thực tế, bộ số liệu tham khảo, tra cứu cho M17-3
    WorkTypesController, // M21-1: danh mục loại công việc (cây), gắn dòng BOQ kèm hệ số quy đổi và gợi ý
    ProductivityNormsController, // M21-1: định mức hao phí nội bộ có hiệu lực, phiên bản, duyệt và nhập Excel
    OutputPlansController, // M21-2: kế hoạch sản lượng dự án (phiên bản, duyệt M14), mục tiêu sản lượng công ty
    OutputActualController, // M21-3: sản lượng thực hiện ba thước đo, phần 368, báo cáo kế hoạch – thực hiện, xuất Excel
    ProfitController, // M21-4: hiệu quả kinh doanh dự án — doanh thu phần 368, chi phí sổ M12, lãi, dự báo cuối, chốt tháng, cấu hình thuế
    ReportsController, // M25-1: khung danh mục báo cáo dựng sẵn, cấu hình baoCao, SavedReportRun và báo cáo tồn kho trong kỳ
    CameraIngestController, // M24-2: cổng nhận sự kiện camera (ký HMAC, không dùng mã đăng nhập)
    CameraJobsController, // M24-2: chạy tiến trình mất tín hiệu và thời hạn lưu theo yêu cầu
    CameraProgressController, // M24-3: ảnh tiến độ camera, chọn ảnh vào nhật ký
    CameraOverviewController, // M24-6: tổng quan camera, ảnh tiến độ theo khoảng ngày
    CameraReconcileController, // M24-4: đối chiếu camera (xe – kho, người – chấm công, máy – ca máy)
    CameraController, // M24-1: camera — máy phân tích, camera, thời kỳ dự án, vùng, lịch chụp, cấu hình camera
    CameraAdminController, // M24-8: pháp lý camera theo dự án (PL-44, PL-70), ảnh mẫu, độ chính xác
    CameraEscalationController, // CAM-2: nút Đã nhận và vết báo vượt cấp của thông báo ngay camera
    CameraTamperController, // CAM-3: nút Đã chỉnh cho camera bị che, lệch, mờ
    PhotoLabelController, // AI-3: gợi ý loại lỗi từ ảnh hiện trường
    CameraSafetyController, // M24-5: hàng chờ cảnh báo an toàn camera (quan sát M23 nguồn CAMERA), thống kê báo sai
    SubcontractMappingsController, // M25-3: bảng ghép nhận – giao (SubcontractLineMapping, gợi ý theo mã/tên, quyền GHEP_GIAO_NHAN_SUA)
    ToolCatalogController, // M31-10: công cụ dụng cụ — cấu hình congCu, danh mục loại, nhập đầu kỳ (tay/Excel), đang ở đâu, sổ biến động
    ToolIssuesController, // M31-10: công cụ dụng cụ — phiếu cấp phát và thu hồi (ba cách ký nhận)
    ToolTransfersController, // M31-10: công cụ dụng cụ — phiếu điều chuyển hai bước (gửi – nhận, xử lý thiếu)
    ToolIncidentsController, // M31-11: biên bản hỏng – mất (lập, xác nhận, tìm thấy, sửa xong, thanh lý; PL-79 chỉ ghi nhận)
    ToolStocktakesController, // M31-11: kiểm kê công cụ (chụp danh sách, quét QR, trình, duyệt, cái thiếu → biên bản mất nháp)
    ToolCalibrationValueController, // M31-11: hiệu chuẩn (chỉ thêm), giá trị ghi nhận và phân bổ tham khảo (che CONG_CU_XEM_GIA)
    ChatController, // M29-1: nhắn tin nội bộ — dữ liệu và API
  ],
  providers: [
    ChatGateway, // M29-4: kênh WebSocket nhắn tin
    ChatPushJobsService, // M29-5: gửi thông báo đẩy (tắt khi chạy bài kiểm thử)
    ChatRetentionJobsService, // M29-11: xóa tin quá thời hạn lưu mỗi ngày (tắt khi chạy bài kiểm thử)
    FacePhotoRetentionJobsService, // CC-QR-1: xóa ảnh khuôn mặt chấm công quá hạn lưu mỗi ngày (tắt khi chạy bài kiểm thử)
    InitialAdminBootstrap,
    TwoFactorService, // VC-4: xác thực hai lớp
    TwoFactorMailer, // VC-4: gửi mã qua email (chỉ khi có SMTP)
    TextExtractionJobsService, // M28-6: hàng đợi trích chữ chạy nền (30 giây), một việc một lúc
    EmbeddingJobsService, // M28-13: hàng đợi lập chỉ mục tìm theo nghĩa (1 phút), chỉ khi đã bật và đã cài tiến trình mô hình trên máy chủ
    DocRetentionJobsService, // M28-2: hằng ngày — tài liệu kho qua hạn lưu → DEN_HAN (không bao giờ tự xóa)
    SafetyPermitJobsService, // M23-3b: mỗi 15 phút — giấy phép quá giờ → HET_HAN, lệnh dừng mới → TAM_DUNG
    CameraJobsService, // M24-2: hẹn giờ kiểm mất tín hiệu và xóa ảnh hết hạn lưu
    CameraEscalationService, // CAM-2: hẹn giờ báo vượt cấp thông báo ngay camera (mỗi phút)
    DailyUnitCostJobsService, // M21-5: tính giá thành ngày theo giờ cấu hình
    ForecastService, // M22-2: dự báo tiến độ, chi phí và chụp hằng tuần
    AssistantService, // M22-4: luồng một lượt hỏi đáp của trợ lý
    DailyBriefService, // M22-2: bản tin sáng (gửi qua lớp gửi nhắc M7-2)
    CommandJobsService, // M22-2: hẹn giờ chụp dự báo thứ Hai và bản tin sáng (tắt khi kiểm thử)
    LegalRulesService,
    ReminderCenterService,
    InAppNotifier,
    // M7-2, docs/70: mặc định chỉ kênh trong ứng dụng. Email và Zalo chỉ được thêm khi biến môi trường đủ (không gọi dịch vụ nếu thiếu).
    { provide: NOTIFIERS, useFactory: (inApp: InAppNotifier, prisma: PrismaService) => {
      const list = [inApp, emailNotifierFromEnv(prisma, process.env), zaloNotifierFromEnv(prisma, process.env)].filter((item) => item !== null);
      return list;
    }, inject: [InAppNotifier, PrismaService] },
    ReminderNotificationService,
    { provide: APP_GUARD, useClass: AuthGuard },
    AccessLogService,
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    // M8-2: ghi nhật ký truy cập cho đường dẫn nhạy cảm (src/access/sensitive-routes.ts).
    { provide: APP_INTERCEPTOR, useClass: AccessLogInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
