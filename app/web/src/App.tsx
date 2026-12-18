import { useEffect, useRef, useState } from 'react';
import { api, fetchHealth, getToken, setToken, setUnauthorizedHandler } from './api';
import { isBareLanding, landingPath } from './today/model';
import { AdminPage } from './pages/AdminPage';
import { DocStorePage } from './pages/DocStorePage';
import { IncomingTransmittalPage, TransmittalPage } from './pages/TransmittalPage';
import { DocOpenPage, DocSearchPage } from './pages/DocSearchPage';
import { CorrespondenceDraftPage, CorrespondenceEntryPage, CorrespondencePage, CorrespondenceRegisterPage } from './pages/CorrespondencePage';
import { AccountPage, ExternalContractPage, ExternalProjectPage } from './pages/ExternalPortalPage';
import { AccountingPage } from './pages/AccountingPage';
import { BidDetailPage, BidListPage } from './pages/BidsPage';
import { BidEstimatePage } from './pages/BidEstimatePage';
import { CapabilityPage } from './pages/CapabilityPage';
import { AcceptanceDetailPage } from './pages/AcceptanceDetailPage';
import { AcceptanceCreatePage, AcceptanceEditPage } from './pages/AcceptanceEditPage';
import { AcceptanceProjectPage } from './pages/AcceptanceProjectPage';
import { BoqImportPage } from './pages/BoqImportPage';
import { CashflowProjectPage } from './pages/CashflowPage';
import { ChangeCreatePage } from './pages/ChangeCreatePage';
import { MilestoneRedirect } from './pages/ContractMilestones';
import { ChangeDetailPage } from './pages/ChangeDetailPage';
import { ChangesProjectPage } from './pages/ChangeListPage';
import { ContractPage } from './pages/ContractPage';
import type { Me } from './components/common';
import { Button, Notice, Skeleton } from './components/ui';
import { createPageDenial, isCreatePage } from './access/create-page-gate';
import { externalPageAllowed } from './external/model';
import { clearCachedLists } from './diary/cache';
import { isNetworkError } from './offline/field-queue';
import { clearSavedMe, loadSavedMe, saveMe, savedAtText } from './offline/me-cache';
import { AppShell } from './layout/AppShell';
import { DiaryDetailPage } from './pages/DiaryDetailPage';
import { DiaryCorrectionPage, DiaryEditPage } from './pages/DiaryEditPage';
import { UniquePage } from './pages/UniquePage';
import { DiaryProjectPage } from './pages/DiaryProjectPage';
import { DossierProjectPage } from './pages/DossierPage';
import { BimModelPage, BimProjectPage } from './pages/BimPage';
import { Photo360Page } from './pages/Photo360Page';
import { DroneSurveyPage } from './pages/DroneSurveyPage';
import { WipHandoverProjectPage } from './pages/WipHandoverPage';
import { InternalFormBookPage } from './pages/InternalFormBookPage';
import { LocationTagsPage } from './pages/LocationTagsPage';
import { ProjectDossierPage } from './pages/ProjectDossierPage';
import { SupplierOrdersPage, SupplierQuotesPage } from './pages/SupplierPortalPage';
import { isSupplierOnly } from './external/supplier';
import { CameraProjectPage } from './pages/CameraPage';
import { CallHost } from './chat/CallHost';
import { ChatPage } from './pages/ChatPage';
import { SafetyFieldPage } from './pages/SafetyFieldPage';
import { SafetyPage } from './pages/SafetyPage';
import { QualityPage } from './pages/QualityPage';
import { MyToolsPage, ToolsPage } from './pages/ToolsPage';
import { FieldworkProjectPage } from './pages/FieldworkPage';
import { TechnicalDashboardPage } from './pages/TechnicalDashboardPage';
import { DossierReadinessPage } from './pages/DossierReadinessPage';
import { DossierTrailPage } from './pages/DossierTrailPage';
import { PhotoAlbumDetailPage, PhotoAlbumProjectPage, SharedAlbumPage } from './pages/PhotoAlbumPage';
import { GuaranteeBookPage } from './pages/GuaranteeBookPage';
import { LoginPage } from './pages/LoginPage';
import { TwoFactorRequiredPage } from './auth/TwoFactor';
import { isSetupPending, setSetupPending } from './auth/two-factor-model';
import { StandardsPage } from './pages/StandardsPage';
import { DispatchPage } from './pages/DispatchPage';
import { HaulPage } from './pages/HaulPage';
import { MixingPage, SiteTicketsPage } from './pages/MixingPage';
import { ApprovalInboxPage } from './pages/ApprovalInboxPage';
import { ApprovalDelegationsPage } from './pages/ApprovalDelegationsPage';
import { ApprovalPoliciesPage } from './pages/ApprovalPoliciesPage';
import { KpiCardRoute, KpiPage } from './pages/KpiPage';
import { MachineDetailPage, MachineSectionPage, RentalRedirectPage, WorkOrderDetailPage } from './pages/MachinePage';
import { PaymentProjectPage } from './pages/PaymentListPage';
import { PaymentPeriodPage } from './pages/PaymentPeriodPage';
import { FieldPhotoPage } from './pages/FieldPhotoPage';
import { OverviewPage } from './pages/OverviewPage';
import { ProjectDetailPage, ProjectsPage } from './pages/ProjectsPage';
import { CreateFromTemplatePage, ProjectTemplateDetailPage, ProjectTemplateListPage } from './pages/ProjectTemplatePage';
import { DeadlinesProjectPage } from './pages/DeadlinesPage';
import { RemindersPage } from './pages/RemindersPage';
import { ScheduleImportPage } from './pages/ScheduleImportPage';
import { ScheduleProjectPage } from './pages/SchedulePage';
import { WeeklyQuickReportPage } from './pages/WeeklyQuickReportPage';
import { CostProjectPage } from './pages/CostPage';
import { EstimateImportPage } from './pages/EstimateImportPage';
import { MaterialLotsPage } from './pages/MaterialLotsPage';
import { QrLabelPage } from './pages/QrLabelPage';
import { NationalIdPage } from './pages/NationalIdPage';
import { OutputProjectPage } from './pages/OutputPage';
import { ProfitListPage, ProfitProjectPage } from './pages/ProfitPage';
import { OpeningBalancePage } from './pages/OpeningBalancePage';
import { OpeningImportPage } from './pages/OpeningImportPage';
import { ProductivityCatalogPage } from './pages/ProductivityCatalogPage';
import { StockProjectPage, StockVoucherPage } from './pages/StockPage';
import { TimesheetCorrectionPage, TimesheetDetailPage, TimesheetEditPage, TimesheetProjectPage } from './pages/TimesheetPage';
import { EInvoicePage } from './pages/EInvoicePage';
import { href, useRoute } from './router';
import { projectOfRoute } from './layout/menu';
import { TodayPage } from './pages/TodayPage';
import { HoSoHubPage } from './ux/HoSoHubPage';
import { CommandCenterPage } from './pages/CommandCenterPage';
import { AssistantPage } from './assistant/AssistantShell';
import { FeedbackDetailPage, FeedbackListPage } from './feedback/FeedbackPage';
import { WorkAssignPage } from './pages/WorkAssignPage';
import { WorkBoardPage } from './pages/WorkBoardPage';
import { WorkConfigPage } from './pages/WorkConfigPage';
import { WorkloadPage } from './pages/WorkloadPage';
import { CalendarPage } from './pages/CalendarPage';
import { WorkTransferPage } from './pages/WorkTransferPage';
import { MeetingDetailPage } from './pages/MeetingDetailPage';
import { MeetingFormPage } from './pages/MeetingFormPage';
import { MeetingListPage } from './pages/MeetingListPage';
import { WorkDetailPage } from './pages/WorkDetailPage';
import { WorkInboxPage } from './pages/WorkInboxPage';
import { WorkRecurringDetailPage, WorkRecurringPage } from './pages/WorkRecurringPage';
import { EmployeesPage, LaborContractsPage } from './pages/EmployeesPage';
import { EmployeeDetailPage } from './pages/EmployeeDetailPage';
import { EmployeeEditPage, LaborContractEditPage } from './pages/EmployeeForms';
import { HrConfigPage } from './pages/HrConfigPage';
import { OfficeAttendancePage } from './pages/OfficeAttendancePage';
import { LeavePage } from './pages/LeavePage';
import { MyHrPage } from './pages/MyHrPage';
import { PayrollPeriodPage, PayrollPeriodsPage } from './pages/PayrollPage';
import { PayComponentsPage, SalaryAdvancesPage } from './pages/PayrollSetupPage';
import { TrainingPage } from './pages/TrainingPage';
import { TrainingSessionPage } from './pages/TrainingSessionPage';
import { PeriodicReportDetailPage } from './pages/PeriodicReportDetailPage';
import { PeriodicReportListPage } from './pages/PeriodicReportListPage';
import { PeriodicReportTemplatePage } from './pages/PeriodicReportTemplatePage';
import { ReportsPage } from './pages/ReportsPage';
import { SubcontractMappingPage } from './pages/SubcontractMappingPage';

type ServerState = { kind: 'dang-kiem-tra' } | { kind: 'ok' } | { kind: 'loi'; message: string };

/** Dòng trạng thái kết nối máy chủ (chân trang). */
export function ServerStatus({ loadHealth = fetchHealth }: { loadHealth?: typeof fetchHealth }) {
  const [server, setServer] = useState<ServerState>({ kind: 'dang-kiem-tra' });
  useEffect(() => {
    let cancelled = false;
    loadHealth()
      .then(() => !cancelled && setServer({ kind: 'ok' }))
      .catch((error: unknown) => {
        if (cancelled) return;
        // GD-25d: lỗi mạng của trình duyệt ("Failed to fetch") đổi sang lời dễ hiểu.
        const offline = isNetworkError(error);
        setServer({ kind: 'loi', message: offline ? 'đang mất mạng, nháp lưu trong máy sẽ tự gửi khi có mạng.' : error instanceof Error ? error.message : 'Lỗi không xác định.' });
      });
    return () => {
      cancelled = true;
    };
  }, [loadHealth]);
  return (
    <p role="status" className="ui-chu-phu ui-chu-nho">
      {server.kind === 'dang-kiem-tra' && 'Đang kiểm tra kết nối máy chủ…'}
      {server.kind === 'ok' && 'Máy chủ và cơ sở dữ liệu: hoạt động bình thường.'}
      {server.kind === 'loi' && `Không kết nối được máy chủ: ${server.message}`}
    </p>
  );
}

export function App({ loadHealth = fetchHealth }: { loadHealth?: typeof fetchHealth }) {
  const [loggedIn, setLoggedIn] = useState(() => getToken() !== null);
  // VC-4b (docs/74): đăng nhập trả `canCaiHaiLop` — mã thông báo tạm chỉ gọi được các đường cài hai lớp, nên chỉ vẽ trang cài.
  const [setupOnly, setSetupOnly] = useState(() => getToken() !== null && isSetupPending());
  const [me, setMe] = useState<(Me & { hoTen: string }) | null>(null);
  // M8-7: đã hỏi xong máy chủ "tôi là ai" chưa — trang dự án, trang hợp đồng chờ biết rồi mới chọn bản đầy đủ hay bản rút gọn.
  const [meKnown, setMeKnown] = useState(false);
  // KT-VT-10 (issue #53): tải "tôi là ai" lỗi (503, mất mạng) thì ghi nhận riêng, không coi như đã biết quyền; nút "Thử lại" tăng số này.
  const [meFailed, setMeFailed] = useState(false);
  const [meAttempt, setMeAttempt] = useState(0);
  // GD-25d (góp ý GY-0010): mất mạng thì dùng bản "tôi là ai" lưu trong máy của đúng tài khoản; ghi lại lúc lưu để hiện dải báo.
  const [meSavedAt, setMeSavedAt] = useState<string | null>(null);
  const meSavedAtRef = useRef<string | null>(null);
  meSavedAtRef.current = meSavedAt;
  const route = useRoute();
  const external = me?.taiKhoanNgoai === true;
  // M26-2: địa chỉ trống thì chờ biết trang đầu rồi mới vẽ, để người nội bộ không thấy chớp danh sách dự án.
  const [landingSettled, setLandingSettled] = useState(() => !isBareLanding(window.location.hash));

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSavedMe();
      setToken(null);
      setSetupPending(false);
      setSetupOnly(false);
      setLoggedIn(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (!loggedIn || setupOnly) return;
    // GD-25d: đang dùng bản lưu (mất mạng) thì hỏi lại máy chủ ngầm, không đóng trang đang mở (form nhật ký đang nhập dở).
    const background = meSavedAtRef.current !== null;
    if (!background) {
      setMeKnown(false);
      setMeFailed(false);
    }
    api
      .get<Me & { hoTen: string }>('/toi')
      .then((fresh) => {
        saveMe(fresh);
        setMe(fresh);
        setMeSavedAt(null);
        setMeFailed(false);
      })
      .catch((error: unknown) => {
        if (background) return; // vẫn giữ bản lưu và dải báo; lần có mạng sau hỏi lại
        // KT-VT-10: lỗi máy chủ thật (5xx khi có mạng) vẫn chặn. GD-25d: chỉ khi MẤT MẠNG mới dùng bản lưu của đúng tài khoản.
        const saved = isNetworkError(error) ? loadSavedMe<Me & { hoTen: string }>() : null;
        if (saved) {
          setMe(saved.me);
          setMeSavedAt(saved.luc);
          return;
        }
        setMe(null);
        setMeFailed(true);
      })
      .finally(() => setMeKnown(true));
  }, [loggedIn, setupOnly, meAttempt]);

  // GD-25d: có mạng trở lại khi đang dùng bản lưu (hoặc đang báo lỗi tải quyền) thì tự hỏi lại máy chủ.
  useEffect(() => {
    if (!loggedIn || setupOnly || (meSavedAt === null && !meFailed)) return;
    const retry = () => setMeAttempt((n) => n + 1);
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [loggedIn, setupOnly, meSavedAt, meFailed]);

  // M26-2 (docs/58 mục C.1): sau đăng nhập, địa chỉ trống thì người nội bộ vào trang đầu đã lưu (mặc định Hôm nay).
  // Tài khoản ngoài giữ trang dự án rút gọn. Không đọc được trang đầu thì vẫn vào Hôm nay.
  useEffect(() => {
    if (!loggedIn || !meKnown) return;
    if (external || !isBareLanding(window.location.hash)) {
      // M8-11: nhà cung cấp (chỉ có vai trò này) vào thẳng trang Báo giá.
      if (external && isSupplierOnly(me) && isBareLanding(window.location.hash)) window.location.hash = href('nha-cung-cap/bao-gia');
      setLandingSettled(true);
      return;
    }
    let cancelled = false;
    api
      .get<{ trang: string }>('/trang-dau')
      .then((home) => {
        if (cancelled) return;
        const path = landingPath(false, window.location.hash, home.trang);
        if (path) window.location.hash = href(path);
      })
      .catch(() => {
        if (cancelled) return;
        const path = landingPath(false, window.location.hash, null);
        if (path) window.location.hash = href(path);
      })
      .finally(() => {
        if (!cancelled) setLandingSettled(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, meKnown, external, me]);

  // M26-1: dự án vừa mở đưa lên "Dự án gần đây" của trang Hôm nay. Lỗi thì bỏ qua, trang dự án vẫn dùng được.
  const openedProject = projectOfRoute(route);
  useEffect(() => {
    if (!loggedIn || !meKnown || external || !openedProject) return;
    api.post('/hom-nay/du-an-gan-day', { duAnId: openedProject }).catch(() => undefined);
  }, [loggedIn, meKnown, external, openedProject]);

  if (!loggedIn) {
    return (
      <LoginPage
        onLoggedIn={() => {
          setSetupOnly(isSetupPending());
          setLoggedIn(true);
        }}
        footer={<ServerStatus loadHealth={loadHealth} />}
      />
    );
  }

  if (setupOnly) {
    return (
      <TwoFactorRequiredPage
        onFinished={(token) => {
          setSetupPending(false);
          // Mã thông báo tạm đổi sang mã đầy đủ; máy chủ không trả thì đăng nhập lại.
          if (token) setToken(token);
          else {
            setToken(null);
            setLoggedIn(false);
          }
          setSetupOnly(false);
        }}
        onLogout={() => {
          setToken(null);
          setSetupPending(false);
          setSetupOnly(false);
          setLoggedIn(false);
        }}
      />
    );
  }

  // M8-8: mọi trang ngoài bốn trang chung chờ biết loại tài khoản rồi mới vẽ, để tài khoản ngoài không gọi nhầm đường dẫn chỉ mở
  // cho người trong công ty. Trang chưa mở cho tài khoản ngoài thì hiện lời báo, không vẽ trang (đóng theo mặc định, giống máy chủ).
  const common = externalPageAllowed(route.page, null);
  const waiting = !meKnown && !common;
  const blocked = meKnown && external && !externalPageAllowed(route.page, me);
  // KT-VT-9 (issue #53): trang lập mở thẳng khi thiếu quyền lập ở dự án đó thì không vẽ biểu mẫu.
  const createDenied = meKnown && !blocked ? createPageDenial(route, me) : null;
  // KT-VT-10 (issue #53): tải quyền lỗi thì không vẽ trang lập (chưa xác nhận được quyền), báo lỗi và cho thử lại.
  const createUnverified = meKnown && meFailed && !blocked && isCreatePage(route);
  const page = waiting || blocked || createDenied || createUnverified ? null : route.page;
  const holdLanding = loggedIn && !external && !landingSettled && isBareLanding(window.location.hash);

  // GD-1 (docs/60 mục 3): khung bố cục dùng chung — menu trái, thanh trên, thanh dưới trên điện thoại.
  return (
    <AppShell
      me={me}
      route={route}
      footer={<ServerStatus loadHealth={loadHealth} />}
      onLogout={() => {
        // GD-25d: xóa bản "tôi là ai" lưu cho lúc mất mạng của tài khoản này (trước khi xóa mã để biết tài khoản nào).
        clearSavedMe();
        setMeSavedAt(null);
        setToken(null);
        setSetupPending(false);
        // Danh mục lưu trong máy để dùng khi mất mạng: xóa khi đăng xuất. Nháp nhật ký chưa gửi thì giữ lại cho người lập.
        clearCachedLists();
        setMe(null);
        setLoggedIn(false);
      }}
    >
      <CallHost />
      {(holdLanding || waiting) && <Skeleton />}
      {meSavedAt && (
        <Notice tone="cho" passive title="Đang mất mạng.">
          Đang dùng thông tin tài khoản lưu lúc {savedAtText(meSavedAt)} vì mất mạng. Nháp lưu trong máy và tự gửi khi có mạng; máy chủ kiểm tra
          quyền khi nhận.
        </Notice>
      )}
      {blocked && (
        <Notice tone="tin" passive title="Phần này không mở cho tài khoản của bạn">
          Tài khoản của bạn chỉ dùng các mục có ở menu. <a href={href('du-an')}>Về danh sách dự án</a>
        </Notice>
      )}
      {createUnverified && (
        <Notice tone="loi" title="Chưa kiểm tra được quyền của bạn">
          Không tải được thông tin tài khoản nên chưa mở trang này.{' '}
          <Button variant="phu" small onClick={() => setMeAttempt((n) => n + 1)}>
            Thử lại
          </Button>
        </Notice>
      )}
      {createDenied && (
        <Notice tone="tin" passive title="Bạn không có quyền ở trang này">
          Bạn không có quyền {createDenied.label} ở dự án này. <a href={href(`du-an/${createDenied.projectId}`)}>Về trang dự án</a>
        </Notice>
      )}
      {!holdLanding && route.page === 'du-an' && <ProjectsPage den={route.den ?? null} />}
      {route.page === 'du-an-mau' && page && <ProjectTemplateListPage />}
      {route.page === 'chi-tiet-du-an-mau' && page && <ProjectTemplateDetailPage id={route.id} tab={route.tab} />}
      {route.page === 'tao-tu-mau' && page && <CreateFromTemplatePage id={route.id} />}
      {!holdLanding && route.page === 'hom-nay' && page && <TodayPage />}
      {route.page === 'ho-so-chung' && page && <HoSoHubPage />}
      {route.page === 'tong-quan' && page && <OverviewPage tab={route.tab} />}
      {/* M22-3 (docs/55 mục 6.1): trung tâm điều hành (tài khoản ngoài bị chặn bởi `page`). */}
      {route.page === 'dieu-hanh' && page && <CommandCenterPage />}
      {/* M22-5 (docs/55 mục 6.2): trang Trợ lý (tài khoản ngoài bị chặn bởi `page`; máy chủ chặn lần nữa). */}
      {route.page === 'tro-ly' && page && <AssistantPage />}
      {/* M33-1 (docs/68 mục 6.2): góp ý (tài khoản ngoài bị chặn bởi `page`; máy chủ chặn lần nữa). */}
      {route.page === 'gop-y' && page && <FeedbackListPage view={route.view} />}
      {route.page === 'chi-tiet-gop-y' && page && <FeedbackDetailPage id={route.id} />}
      {/* M25-5 (docs/58 mục B.7): mục menu Báo cáo dựng sẵn (tài khoản ngoài bị chặn bởi `page`). */}
      {route.page === 'bao-cao' && page && <ReportsPage code={route.code} />}
      {route.page === 'anh-hien-truong' && page && <FieldPhotoPage />}
      {/* M8-7: tài khoản ngoài dùng trang dự án, trang hợp đồng rút gọn (chỉ gọi các đường dẫn máy chủ đã mở cho họ). */}
      {route.page === 'chi-tiet-du-an' && (!meKnown ? <Skeleton /> : external ? <ExternalProjectPage projectId={route.id} me={me} /> : <ProjectDetailPage id={route.id} tab={route.tab} />)}
      {route.page === 'nhat-ky-du-an' && page && <DiaryProjectPage projectId={route.id} tab={route.tab} external={external} />}
      {route.page === 'ho-so-thong-minh' && page && <UniquePage projectId={route.id} tab={route.tab} />}
      {route.page === 'lap-nhat-ky' && page && <DiaryEditPage projectId={route.id} syncKey={route.key} />}
      {route.page === 'nhat-ky' && page && <DiaryDetailPage id={route.id} external={external} />}
      {route.page === 'dinh-chinh-nhat-ky' && page && <DiaryCorrectionPage id={route.id} />}
      {route.page === 'nghiem-thu-du-an' && page && <AcceptanceProjectPage projectId={route.id} tab={route.tab} external={external} />}
      {route.page === 'lap-nghiem-thu' && page && <AcceptanceCreatePage projectId={route.id} requestId={route.requestId} />}
      {route.page === 'nghiem-thu' && page && <AcceptanceDetailPage id={route.id} external={external} />}
      {route.page === 'sua-nghiem-thu' && page && <AcceptanceEditPage id={route.id} />}
      {route.page === 'hop-dong' && (!meKnown ? <Skeleton /> : external ? <ExternalContractPage id={route.id} tab={route.tab} me={me} /> : <ContractPage id={route.id} tab={route.tab} />)}
      {route.page === 'nhap-boq' && page && <BoqImportPage id={route.id} />}
      {route.page === 'ghep-nhan-giao' && page && <SubcontractMappingPage projectId={route.id} subcontractId={route.subcontractId} />}
      {route.page === 'thanh-toan-du-an' && page && <PaymentProjectPage projectId={route.id} contractId={route.contractId} />}
      {route.page === 'ky-thanh-toan' && page && <PaymentPeriodPage id={route.id} tab={route.tab} />}
      {/* M11-5: sổ thay đổi hợp đồng, lập thay đổi (form dùng được trên điện thoại), chi tiết một thay đổi. */}
      {route.page === 'thay-doi-du-an' && page && <ChangesProjectPage projectId={route.id} />}
      {route.page === 'lap-thay-doi' && page && <ChangeCreatePage key={`${route.presetKind}:${route.presetId}`} projectId={route.id} presetKind={route.presetKind} presetId={route.presetId} />}
      {route.page === 'thay-doi' && page && <ChangeDetailPage id={route.id} tab={route.tab} />}
      {route.page === 'moc' && page && <MilestoneRedirect id={route.id} />}
      {/* M12-4, M12-14: tiến độ thi công của dự án (cây công việc, Gantt, chi tiết công việc, baseline, kế hoạch kỳ) và nhập tiến độ từ tệp. */}
      {route.page === 'tien-do-du-an' && page && <ScheduleProjectPage projectId={route.id} scheduleId={route.scheduleId} taskId={route.taskId} taskTab={route.taskTab} boardTab={route.boardTab} />}
      {route.page === 'ke-hoach-ky-du-an' && page && <ScheduleProjectPage projectId={route.id} scheduleId={null} taskId={null} tab="ke-hoach-ky" planId={route.planId} />}
      {route.page === 'bao-cao-tuan-nhanh' && page && <WeeklyQuickReportPage projectId={route.id} initialWeek={route.week} />}
      {route.page === 'nhap-tien-do' && page && <ScheduleImportPage id={route.id} />}
      {/* M12-7: chi phí dự án — dự toán – thực tế, sổ chi phí, dự toán. */}
      {route.page === 'chi-phi-du-an' && page && <CostProjectPage projectId={route.id} tab={route.tab} />}
      {route.page === 'nhap-du-toan' && page && <EstimateImportPage projectId={route.id} />}
      {route.page === 'lo-vat-tu' && page && <MaterialLotsPage projectId={route.id} />}
      {route.page === 'nhan-qr' && page && <QrLabelPage token={route.token} />}
      {route.page === 'ma-dinh-danh' && page && <NationalIdPage />}
      {/* M21-9: sản lượng dự án — kế hoạch – thực hiện, kế hoạch, giá thành ngày. */}
      {route.page === 'san-luong-du-an' && page && <OutputProjectPage projectId={route.id} tab={route.tab} />}
      {/* M21-11: hiệu quả kinh doanh — danh sách dự án, một dự án (chốt tháng, cấu hình thuế hợp đồng). */}
      {route.page === 'hieu-qua' && page && <ProfitListPage />}
      {route.page === 'hieu-qua-du-an' && page && <ProfitProjectPage projectId={route.id} />}
      {route.page === 'so-dau-ky-du-an' && page && <OpeningBalancePage projectId={route.id} />}
      {route.page === 'so-dau-ky-nhap-excel' && page && <OpeningImportPage />}
      {route.page === 'dong-tien-du-an' && page && <CashflowProjectPage projectId={route.id} tab={route.tab} contractId={route.contractId} />}
      {route.page === 'kho-du-an' && page && <StockProjectPage projectId={route.id} tab={route.tab} itemId={route.itemId} />}
      {route.page === 'phieu-kho' && page && <StockVoucherPage id={route.id} />}
      {route.page === 'hien-truong-du-an' && page && <FieldworkProjectPage projectId={route.id} tab={route.tab} itemId={route.itemId} external={external} />}
      {/* VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật (tài khoản ngoài bị chặn bởi `page`; máy chủ chặn lần nữa). */}
      {route.page === 'bang-dieu-hanh-ky-thuat' && page && <TechnicalDashboardPage initialProjectId={route.projectId} />}
      {/* M24-6: camera của dự án — Tổng quan, Ảnh tiến độ (tài khoản ngoài không xem). */}
      {route.page === 'camera-du-an' && page && <CameraProjectPage projectId={route.id} tab={route.tab} sub={route.sub} />}
      {route.page === 'ho-so-du-an' && page && <DossierProjectPage projectId={route.id} tab={route.tab} itemId={route.itemId} />}
      {route.page === 'mo-hinh-du-an' && page && <BimProjectPage projectId={route.id} />}
      {route.page === 'mo-hinh' && page && <BimModelPage projectId={route.id} modelId={route.modelId} />}
      {route.page === 'anh-360-du-an' && page && <Photo360Page projectId={route.id} />}
      {/* SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt. */}
      {route.page === 'anh-tuyen-du-an' && page && <DroneSurveyPage projectId={route.id} initialTab={route.tab} />}
      {/* SX-5b: album ảnh chia sẻ — trong công ty theo dự án; tài khoản ngoài xem album được chia sẻ cho mình. */}
      {route.page === 'album-anh-du-an' && page && <PhotoAlbumProjectPage projectId={route.id} />}
      {route.page === 'album-anh' && page && <PhotoAlbumDetailPage albumId={route.id} />}
      {route.page === 'album-duoc-chia-se' && page && <SharedAlbumPage shareId={route.shareId} />}
      {route.page === 'ban-giao-do-dang-du-an' && page && <WipHandoverProjectPage projectId={route.id} />}
      {route.page === 'so-noi-bo-du-an' && page && <InternalFormBookPage projectId={route.id} formId={route.formId} entryId={route.entryId} />}
      {route.page === 'tem-vi-tri' && page && <LocationTagsPage projectId={route.id} />}
      {/* M28-9: kho hồ sơ công ty, đơn vị (tài khoản ngoài không dùng; họ chỉ mở tài liệu được chia sẻ). */}
      {route.page === 'kho-ho-so' && page && <DocStorePage pham={route.pham} donViId={route.donViId} folderId={route.folderId} documentId={route.documentId} />}
      {/* VC-3b: phiếu chuyển giao tài liệu — trong công ty và tài khoản ngoài nhận phiếu. */}
      {route.page === 'phieu-chuyen-giao' && page && <TransmittalPage id={route.id} />}
      {/* AI-1b (docs/75): văn bản kỹ thuật và hỏi đáp tiêu chuẩn (tài khoản ngoài bị chặn bởi `page`; máy chủ chặn lần nữa). */}
      {route.page === 'van-ban-ky-thuat' && page && <StandardsPage id={route.id} />}
      {route.page === 'phieu-chuyen-giao-den' && page && <IncomingTransmittalPage id={route.id} />}
      {route.page === 'kho-ho-so-du-an' && page && <ProjectDossierPage projectId={route.id} folderId={route.folderId} documentId={route.documentId} external={external} />}
      {/* M13-3: chấm công — danh sách, duyệt nhiều thẻ, bảng công tháng; lập thẻ trên điện thoại (lưu trong máy khi mất mạng); chi tiết, đính chính. */}
      {route.page === 'cham-cong-du-an' && page && <TimesheetProjectPage projectId={route.id} tab={route.tab} />}
      {route.page === 'hoa-don-dien-tu' && page && <EInvoicePage projectId={route.id} />}
      {route.page === 'an-toan-hien-truong' && page && <SafetyFieldPage projectId={route.id} tab={route.tab} />}
      {/* M23-9: trang An toàn của dự án trên máy tính. */}
      {route.page === 'an-toan' && page && <SafetyPage projectId={route.id} tab={route.tab} />}
      {/* M31-12: công cụ dụng cụ của dự án; "Đồ tôi đang giữ" không cần chọn dự án. */}
      {route.page === 'cong-cu' && page && <ToolsPage projectId={route.id} tab={route.tab} />}
      {route.page === 'cong-cu-cua-toi' && page && <MyToolsPage />}
      {route.page === 'chat-luong' && page && <QualityPage projectId={route.id} tab={route.tab} itemId={route.itemId} />}
      {route.page === 'lap-cham-cong' && page && <TimesheetEditPage projectId={route.id} syncKey={route.key} />}
      {route.page === 'cham-cong' && page && <TimesheetDetailPage id={route.id} />}
      {route.page === 'dinh-chinh-cham-cong' && page && <TimesheetCorrectionPage id={route.id} />}
      {/* M13-7: máy thi công — danh sách, chi tiết máy theo thẻ, lệnh sửa chữa, báo hỏng trên điện thoại, cấu hình, đơn giá nội bộ. */}
      {route.page === 'may-thi-cong' && page && <MachineSectionPage key={`${route.section}:${route.machineId ?? ''}`} section={route.section} machineId={route.machineId} />}
      {route.page === 'may' && page && <MachineDetailPage id={route.id} tab={route.tab} />}
      {route.page === 'lenh-sua-chua' && page && <WorkOrderDetailPage id={route.id} />}
      {route.page === 'thue-may' && page && <RentalRedirectPage id={route.id} />}
      {/* M13-8b: bảng điều phối máy, tổ đội giữa các công trường. */}
      {route.page === 'dieu-phoi' && page && <DispatchPage />}
      {route.page === 'tram-tron' && page && <MixingPage tab={route.tab} />}
      {route.page === 'chuyen-xe' && page && <HaulPage tab={route.tab} />}
      {route.page === 'nhan-ve' && page && <SiteTicketsPage projectId={route.id} />}
      {route.page === 'bao-lanh' && page && <GuaranteeBookPage />}
      {route.page === 'muc-san-sang-ho-so' && page && <DossierReadinessPage />}
      {route.page === 'dau-vet-ho-so' && page && <DossierTrailPage loai={route.loai} id={route.id} />}
      {route.page === 'van-thu' && page && <CorrespondencePage tab={route.tab} />}
      {route.page === 'vao-so-van-thu' && page && <CorrespondenceRegisterPage />}
      {route.page === 'soan-van-thu' && page && <CorrespondenceDraftPage replyTo={route.replyTo} />}
      {route.page === 'muc-van-thu' && page && <CorrespondenceEntryPage id={route.id} />}
      {route.page === 'tim-ho-so' && page && <DocSearchPage q={route.q} />}
      {route.page === 'mo-ho-so' && page && <DocOpenPage id={route.id} trang={route.trang} giay={route.giay ?? null} />}
      {route.page === 'bao-hiem-bao-hanh-du-an' && page && <DeadlinesProjectPage projectId={route.id} tab={route.tab} itemId={route.itemId} />}
      {route.page === 'nhac-han' && page && <RemindersPage />}
      {route.page === 'cho-toi-duyet' && page && <ApprovalInboxPage />}
      {route.page === 'uy-quyen' && page && <ApprovalDelegationsPage />}
      {route.page === 'han-muc' && page && <ApprovalPoliciesPage />}
      {route.page === 'chi-tieu' && page && <KpiPage tab={route.tab} />}
      {route.page === 'bo-chi-tieu' && page && <KpiCardRoute id={route.id} />}
      {/* M15-4: kết nối kế toán — hộp thư đi, lỗi, ánh xạ, giao tiếp, kỳ quản trị, đối chiếu. */}
      {route.page === 'ke-toan' && page && <AccountingPage tab={route.tab} />}
      {route.page === 'dau-thau' && page && <BidListPage view={route.view} />}
      {route.page === 'co-hoi-du-thau' && page && <BidDetailPage id={route.id} />}
      {route.page === 'gia-du-thau' && page && <BidEstimatePage id={route.id} />}
      {/* M17-4c: hồ sơ năng lực — công trình đã làm, chứng chỉ doanh nghiệp, nhân sự, thiết bị, tài chính năm, lọc theo tiêu chí. */}
      {route.page === 'ho-so-nang-luc' && page && <CapabilityPage tab={route.tab} id={route.id} />}
      {/* M21-10b: năng suất – danh mục toàn công ty. */}
      {route.page === 'nang-suat-danh-muc' && page && <ProductivityCatalogPage tab={route.tab} id={route.id} />}
      {route.page === 'quan-tri' && page && <AdminPage tab={route.tab} />}
      {route.page === 'tai-khoan' && <AccountPage me={me} />}
      {/* M8-11 (docs/58 mục G.3): trang rút gọn của nhà cung cấp. */}
      {route.page === 'bao-gia-ncc' && page && <SupplierQuotesPage tab={route.tab} id={route.id} />}
      {route.page === 'don-mua-ncc' && page && <SupplierOrdersPage id={route.id} />}
      {/* M29-6: tin nhắn trên máy tính. Tài khoản ngoài bị chặn bởi `page` (chưa mở đến M29-9). */}
      {route.page === 'tin-nhan' && page && <ChatPage />}
      {/* M20-3: việc của tôi, giao việc, chi tiết, bảng việc, mẫu định kỳ, cấu hình. Tài khoản ngoài bị chặn bởi `page`. */}
      {route.page === 'viec-cua-toi' && page && <WorkInboxPage />}
      {route.page === 'giao-viec' && page && <WorkAssignPage />}
      {route.page === 'chi-tiet-viec' && page && <WorkDetailPage id={route.id} />}
      {route.page === 'bang-viec' && page && <WorkBoardPage />}
      {route.page === 'viec-dinh-ky' && page && <WorkRecurringPage />}
      {route.page === 'mau-viec' && page && <WorkRecurringDetailPage id={route.id} />}
      {route.page === 'cau-hinh-giao-viec' && page && <WorkConfigPage />}
      {/* M30-7: khối lượng việc, chuyển giao việc hàng loạt. */}
      {route.page === 'khoi-luong-viec' && page && <WorkloadPage />}
      {route.page === 'lich' && page && <CalendarPage />}
      {route.page === 'chuyen-giao-viec' && page && <WorkTransferPage key={`${route.id ?? ''}-${route.lap}`} id={route.id} lap={route.lap} />}
      {/* M30-10: cuộc họp. Tài khoản ngoài bị chặn bởi `page`. */}
      {route.page === 'cuoc-hop' && page && <MeetingListPage />}
      {route.page === 'lap-cuoc-hop' && page && <MeetingFormPage id={null} />}
      {route.page === 'sua-cuoc-hop' && page && <MeetingFormPage key={route.id} id={route.id} />}
      {route.page === 'chi-tiet-cuoc-hop' && page && <MeetingDetailPage key={route.id} id={route.id} />}
      {/* M19-8: nhân sự — danh sách nhân viên, chi tiết bảy thẻ, lập/sửa hồ sơ, hợp đồng lao động, cấu hình nhân sự. */}
      {route.page === 'nhan-su' && page && <EmployeesPage />}
      {route.page === 'hop-dong-lao-dong' && page && <LaborContractsPage />}
      {route.page === 'cau-hinh-nhan-su' && page && <HrConfigPage />}
      {route.page === 'lap-nhan-vien' && page && <EmployeeEditPage id={null} />}
      {route.page === 'sua-nhan-vien' && page && <EmployeeEditPage key={route.id} id={route.id} />}
      {route.page === 'nhan-vien' && page && <EmployeeDetailPage id={route.id} tab={route.tab} />}
      {/* M19-9: chấm công văn phòng, ngày lễ – phép năm, đơn nghỉ, trang Của tôi. */}
      {route.page === 'cham-cong-vp' && page && <OfficeAttendancePage tab={route.tab} />}
      {route.page === 'don-nghi' && page && <LeavePage tab={route.tab} />}
      {route.page === 'cua-toi' && page && <MyHrPage />}
      {/* M19-10: bảng lương — danh sách kỳ, một kỳ, tạm ứng lương, thành phần lương. */}
      {route.page === 'bang-luong' && page && <PayrollPeriodsPage />}
      {route.page === 'ky-luong' && page && <PayrollPeriodPage key={route.id} id={route.id} tab={route.tab} />}
      {route.page === 'tam-ung-luong' && page && <SalaryAdvancesPage />}
      {route.page === 'thanh-phan-luong' && page && <PayComponentsPage />}
      {/* M19-11: năng lực và đào tạo — khung, yêu cầu chức danh, khoảng thiếu, khóa, kế hoạch năm, buổi; một buổi (điểm danh, kết quả). */}
      {route.page === 'nang-luc-dao-tao' && page && <TrainingPage tab={route.tab} />}
      {route.page === 'buoi-dao-tao' && page && <TrainingSessionPage key={route.id} id={route.id} />}
      {route.page === 'lap-hop-dong-ld' && page && <LaborContractEditPage key={`${route.id}:${route.fromId ?? ''}:${route.editId ?? ''}`} employeeId={route.id} fromId={route.fromId} editId={route.editId} />}
      {/* M20-5: báo cáo định kỳ — của tôi, tôi nhận, toàn công ty, chi tiết/lập (lưu nháp offline), mẫu và xem trước. */}
      {route.page === 'bao-cao-dinh-ky' && page && <PeriodicReportListPage tab={route.tab} />}
      {route.page === 'chi-tiet-bao-cao-dinh-ky' && page && <PeriodicReportDetailPage id={route.id} />}
      {route.page === 'mau-bao-cao-dinh-ky' && page && <PeriodicReportTemplatePage id={route.id} />}
    </AppShell>
  );
}
