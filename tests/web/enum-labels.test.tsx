// GL-7 (docs/59): mọi giá trị danh mục (enum) hiện trên giao diện phải có nhãn tiếng Việt, không hiện mã thô như `DAC_BIET`.
// Bài này đọc danh mục từ app/server/prisma/schema.prisma rồi đối chiếu với các bảng nhãn của giao diện, nên thêm giá trị
// mới vào danh mục mà quên nhãn thì bài hỏng ngay. Dữ liệu trong tệp này đều là giả lập.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setToken } from '../../app/web/src/api';
import { LABELS, label } from '../../app/web/src/format';
import { ProjectDetailPage, ProjectsPage } from '../../app/web/src/pages/ProjectsPage';
import { REQUEST_KIND_LABELS } from '../../app/web/src/admin/privacy-model';
import { TYPE_LABELS as ACCEPTANCE_TYPE_LABELS } from '../../app/web/src/acceptance/model';
import { INVOICE_KIND_LABELS, OBLIGATION_LABELS } from '../../app/web/src/cashflow/model';
import * as changes from '../../app/web/src/changes/model';
import { SOURCE_LABELS as COST_SOURCE_LABELS } from '../../app/web/src/cost/model';
import { CLAIM_STATUS_LABELS, OBLIGOR_LABELS, POLICY_STATUS_LABELS, WARRANTY_STATUS_LABELS } from '../../app/web/src/deadlines/model';
import * as dossier from '../../app/web/src/dossier/model';
import * as fieldwork from '../../app/web/src/fieldwork/model';
import { PARTY_LABELS, PARTY_STATE_LABELS } from '../../app/web/src/fieldwork/party-status';
import { ROLE_LABELS } from '../../app/web/src/layout/menu';
import { KIND_LABELS as RESOURCE_KIND_LABELS } from '../../app/web/src/machines/dispatch';
import * as machines from '../../app/web/src/machines/model';
import * as schedule from '../../app/web/src/schedule/model';
import * as stock from '../../app/web/src/stock/model';
import { ATTENDANCE_LABELS, MACHINE_STATUS_LABELS } from '../../app/web/src/timesheet/model';
import * as work from '../../app/web/src/work/model';
import * as periodicReports from '../../app/web/src/work/periodic-report-model';
import { mockServer } from './helpers';

// Bỏ CR để lời chú thích `//` vẫn bị cắt khi tệp xuống dòng kiểu CR LF (Windows).
const schema = readFileSync(join(__dirname, '../../app/server/prisma/schema.prisma'), 'utf8').replace(/\r/g, '');
function enumValues(name: string): string[] {
  const m = schema.match(new RegExp(`enum ${name} \\{([^}]*)\\}`));
  if (!m) throw new Error(`Không thấy danh mục ${name} trong schema.prisma`);
  return m[1].split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter(Boolean);
}
// Cấp công trình I–IV, hạng năng lực I–III là số La Mã, hiện nguyên là đúng.
const ROMAN = new Set(['I', 'II', 'III', 'IV']);
const missing = (map: Record<string, string>, name: string) => enumValues(name).filter((v) => !ROMAN.has(v) && (!map[v] || map[v] === v));

describe('GL-7 nhãn tiếng Việt cho danh mục', () => {
  it('GL-7 các danh mục hiện qua hàm label() chung đều có nhãn trong LABELS', () => {
    // Danh mục mà các màn hình đưa thẳng vào label() hoặc <Badge code>.
    const generic = [
      'WorkGrade', 'FundingSource', 'ContractDirection', 'PriceType', 'VersionKind', 'VersionStatus', 'RegimeStatus', 'RegimeChoice',
      'GuaranteeType', 'GuaranteeStatus', 'JvMemberRole', 'KeyRole', 'AcceptanceStatus', 'AcceptanceConclusion', 'AcceptanceSignRole',
      'SignatureForm', 'DiaryStatus', 'DiaryShift', 'IncidentType', 'IncidentSeverity', 'DiaryConfirmRole', 'PaymentStatus',
      'AdvanceRecoveryMethod', 'RetentionReleaseType', 'ApprovalStatus', 'StopOrderStatus',
      // M19-1 (docs/52 mục 3.1): trình độ, nhóm chức danh, loại nhân viên.
      'Education', 'JobTitleGroup', 'EmployeeKind',
    ];
    const gaps = Object.fromEntries(generic.map((n) => [n, missing(LABELS, n)]).filter(([, v]) => v.length > 0));
    expect(gaps).toEqual({});
    expect(label('DAC_BIET')).toBe('Đặc biệt');
  });

  it('GL-7 bảng nhãn riêng của từng phân hệ phủ đủ giá trị danh mục tương ứng', () => {
    const pairs: [string, Record<string, string>, string][] = [
      ['vai trò', ROLE_LABELS, 'Role'],
      ['loại nghiệm thu', ACCEPTANCE_TYPE_LABELS, 'AcceptanceType'],
      ['yêu cầu dữ liệu cá nhân', REQUEST_KIND_LABELS, 'PersonalDataRequestKind'],
      ['nghĩa vụ hóa đơn', OBLIGATION_LABELS, 'InvoiceObligationStatus'],
      ['loại hóa đơn', INVOICE_KIND_LABELS, 'InvoiceKind'],
      ['loại thay đổi', changes.KIND_LABELS, 'ContractChangeKind'],
      ['trạng thái thay đổi', changes.STATUS_LABELS, 'ContractChangeStatus'],
      ['nguồn gốc thay đổi', changes.ORIGIN_LABELS, 'ContractChangeOrigin'],
      ['căn cứ thay đổi', changes.SOURCE_KIND_LABELS, 'ContractChangeSourceKind'],
      ['cơ sở đơn giá', changes.PRICE_BASIS_LABELS, 'ContractChangePriceBasis'],
      ['cách điều chỉnh giá', changes.PRICE_MODE_LABELS, 'ContractChangePriceMode'],
      ['loại mốc hợp đồng', changes.MILESTONE_KIND_LABELS, 'ContractMilestoneKind'],
      ['nguồn chi phí', COST_SOURCE_LABELS, 'CostEntrySource'],
      ['bên mua bảo hiểm', OBLIGOR_LABELS, 'InsuranceObligor'],
      ['trạng thái bảo hiểm', POLICY_STATUS_LABELS, 'InsuranceStatus'],
      ['trạng thái bảo hành', WARRANTY_STATUS_LABELS, 'WarrantyStatus'],
      ['yêu cầu sửa bảo hành', CLAIM_STATUS_LABELS, 'WarrantyClaimStatus'],
      ['mục hồ sơ hoàn công', dossier.ITEM_STATUS_LABELS, 'CompletionItemStatus'],
      ['bên lập hồ sơ', dossier.PARTY_LABELS, 'CompletionParty'],
      ['nguồn hồ sơ', dossier.SOURCE_LABELS, 'CompletionSource'],
      ['loại bản vẽ', dossier.DRAWING_KIND_LABELS, 'DrawingKind'],
      ['trạng thái bản vẽ', dossier.REVISION_STATUS_LABELS, 'DrawingRevisionStatus'],
      ['loại đề trình', fieldwork.SUBMITTAL_KIND_LABELS, 'SubmittalKind'],
      ['trạng thái đề trình', fieldwork.SUBMITTAL_STATUS_LABELS, 'SubmittalStatus'],
      ['kết quả đề trình', fieldwork.SUBMITTAL_RESULT_LABELS, 'SubmittalResult'],
      ['trạng thái hỏi đáp', fieldwork.RFI_STATUS_LABELS, 'RfiStatus'],
      ['loại tồn tại', fieldwork.ISSUE_KIND_LABELS, 'SiteIssueKind'],
      ['mức tồn tại', fieldwork.ISSUE_SEVERITY_LABELS, 'SiteIssueSeverity'],
      ['trạng thái tồn tại', fieldwork.ISSUE_STATUS_LABELS, 'SiteIssueStatus'],
      ['bên theo dõi', PARTY_LABELS as Record<string, string>, 'PartySide'],
      ['trạng thái theo bên', PARTY_STATE_LABELS as Record<string, string>, 'PartyState'],
      ['loại điều động', RESOURCE_KIND_LABELS, 'ResourceKind'],
      ['sở hữu máy', machines.OWNERSHIP_LABELS, 'MachineOwnership'],
      ['cách đo máy', machines.MEASURE_LABELS, 'MachineMeasure'],
      ['nguồn số đồng hồ', machines.METER_SOURCE_LABELS, 'MachineMeterSource'],
      ['đơn vị thuê máy', machines.RENTAL_UNIT_LABELS, 'MachineRentalUnit'],
      ['mức hỏng máy', machines.SEVERITY_LABELS, 'WorkOrderSeverity'],
      ['loại lệnh sửa chữa', machines.KIND_LABELS, 'WorkOrderKind'],
      ['trạng thái máy', MACHINE_STATUS_LABELS, 'MachineStatus'],
      ['điểm danh', ATTENDANCE_LABELS, 'AttendanceKind'],
      ['trạng thái tiến độ', schedule.STATUS_LABELS, 'ScheduleStatus'],
      ['loại công việc tiến độ', schedule.KIND_LABELS, 'ScheduleTaskKind'],
      ['cách tính tiến độ', schedule.MODE_LABELS, 'ScheduleProgressMode'],
      ['loại tệp tiến độ', schedule.FILE_KIND_LABELS, 'ScheduleImportKind'],
      ['loại phiếu kho', stock.VOUCHER_KIND_LABELS, 'StockVoucherKind'],
      ['trạng thái phiếu kho', stock.VOUCHER_STATUS_LABELS, 'StockVoucherStatus'],
      ['đối tượng xuất kho', stock.ISSUE_TARGET_LABELS, 'StockIssueTarget'],
      ['cơ sở định mức', stock.NORM_BASIS_LABELS, 'StockNormBasis'],
      ['trạng thái việc', work.TASK_STATUS_LABELS, 'WorkTaskStatus'],
      ['mức ưu tiên việc', work.TASK_PRIORITY_LABELS, 'WorkTaskPriority'],
      ['nguồn việc', work.TASK_SOURCE_LABELS, 'WorkTaskSource'],
      ['cách tính tiến độ việc', work.PROGRESS_MODE_LABELS, 'WorkTaskProgressMode'],
      ['vai trò người liên quan việc', work.MEMBER_ROLE_LABELS, 'WorkTaskMemberRole'],
      ['loại sự kiện việc', work.EVENT_LABELS, 'WorkTaskEventKind'],
      ['trạng thái gia hạn việc', work.EXTENSION_STATUS_LABELS, 'WorkTaskExtensionStatus'],
      ['quy luật việc định kỳ', work.RECURRING_RULE_LABELS, 'RecurringRule'],
      ['đối tượng báo cáo định kỳ', periodicReports.REPORT_SUBJECT_LABELS, 'PeriodicReportSubject'],
      ['chu kỳ báo cáo định kỳ', periodicReports.REPORT_CYCLE_LABELS, 'PeriodicReportCycle'],
      ['loại phần báo cáo định kỳ', periodicReports.REPORT_SECTION_KIND_LABELS, 'ReportSectionKind'],
      ['trạng thái báo cáo định kỳ', periodicReports.REPORT_STATUS_LABELS, 'PeriodicReportStatus'],
      ['loại nhận xét báo cáo định kỳ', periodicReports.REPORT_COMMENT_KIND_LABELS, 'PeriodicReportCommentKind'],
    ];
    const gaps = Object.fromEntries(pairs.map(([ten, map, n]) => [`${ten} (${n})`, missing(map, n)]).filter(([, v]) => v.length > 0));
    expect(gaps).toEqual({});
  });
});

describe('GL-7 danh sách dự án hiện nhãn cấp công trình', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setToken(null);
  });
  const project = { id: 'p1', code: 'GLC-TH-01', name: 'Gói nền đường cao tốc (giả lập)', location: 'Khu vực Nghi Sơn, tỉnh Thanh Hóa', fundingSource: 'DAU_TU_CONG', workGrade: 'DAC_BIET', investor: { name: 'Ban QLDA giả lập' } };

  it('GL-7 cột cấp công trình hiện "Đặc biệt", không hiện mã DAC_BIET', async () => {
    mockServer({ '/api/toi': { vaiTro: [] }, '/api/du-an': [project, { ...project, id: 'p2', code: 'GLC-NA-02', workGrade: 'IV' }] });
    setToken('t');
    render(<ProjectsPage />);
    expect(await screen.findAllByText('Đặc biệt')).toHaveLength(1);
    expect(screen.getByText('IV')).toBeTruthy();
    expect(document.body.textContent).not.toContain('DAC_BIET');
  });

  it('GL-7 trang chi tiết dự án hiện "Đặc biệt" ở cấp công trình', async () => {
    mockServer({
      '/api/toi': { vaiTro: [] },
      '/api/du-an/p1': { ...project, pmu: null, supervisor: null, investmentDecisionDate: null, bidPackages: [] },
      '/api/du-an/p1/hop-dong': [],
      '/api/du-an/p1/nhan-su': [],
      '/api/du-an/p1/bao-cao/gia-tri': { tongGiaTri368: '0' },
    });
    setToken('t');
    render(<ProjectDetailPage id="p1" />);
    // GD-13: cấp công trình nằm ở thẻ "Thông tin dự án".
    fireEvent.click(await screen.findByRole('tab', { name: 'Thông tin dự án' }));
    expect(await screen.findByText('Đặc biệt')).toBeTruthy();
    expect(document.body.textContent).not.toContain('DAC_BIET');
  });
});
