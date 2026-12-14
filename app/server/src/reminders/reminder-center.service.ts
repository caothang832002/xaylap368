// docs/46 mục M7 — TRUNG TÂM NHẮC HẠN: dựng bảng nhắc hạn của một người (dùng cho API `nhac-han` và lớp gửi nhắc M7-2).
// docs/40 mục 4.8, 6.5 — bảo lãnh, chứng chỉ chỉ huy trưởng theo mốc cấu hình. docs/41 mục 3 — nhật ký chờ xác nhận quá số ngày cấu hình.
// docs/44 mục 3 (M5-2) — hạn thanh toán và nghĩa vụ lập hóa đơn còn chờ (PL-10, chỉ cảnh báo): CHỈ hiện với người có quyền xem
// dòng tiền ở dự án đó. docs/46 (M10-1) — đề trình, hỏi đáp chờ trả lời, tồn tại chưa sửa. docs/46 (M7-1) — bảo hiểm (PL-12),
// kiểm định (PL-11), bảo hành (PL-19), tồn tại nghiệm thu. docs/48 (M12-3) — tiến độ chậm, nguy cơ trễ mốc hợp đồng. Mỗi mục có `khoa` theo mốc để không gửi nhắc trùng trong cùng một mốc.
// Đi qua lớp lọc phạm vi: mỗi người chỉ thấy hạn của dự án mình được xem.
import { Injectable } from '@nestjs/common';
import { canSeeContractPriceTotals, outputContextFor } from '../access/redaction.js';
import { inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { cashflowConfig, contractDebts } from '../cashflow/debt-queries.js';
import { changeReminders } from '../changes/changes-reminders.js';
import { reminderKey } from '../deadlines/deadlines-calc.js';
import { deadlineReminders, safetyOfficerInspectionReminders } from '../deadlines/deadlines-queries.js';
import { confirmationDueDate, DEFAULT_DIARY_CONFIRM_DAYS, DIARY_CONFIRM_SETTING_KEY } from '../diary/diary-progress.js';
import { fieldworkReminders } from '../fieldwork/fieldwork-queries.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { scheduleReminders } from '../schedule/schedule-progress-queries.js';
import { costReminders } from '../cost/cost-report-queries.js';
import { daysBetween, DEFAULT_REMINDER_DAYS, effectiveGuaranteeStatus, REMINDER_SETTING_KEY, reminderLevel, type ReminderLevel } from './reminders.js';
import { timesheetReminders } from '../labor/timesheet-reminders.js';
import { machineReminders } from '../machines/machine-service.js';
import { rentalReminders } from '../machines/machine-rentals.controller.js';
import { approvalReminders } from '../approvals/approval-service.js';
import { mixingReminders } from '../mixing/mixing-reminders.js';
import { haulFuelReminders } from '../mixing/haul-trips.controller.js';
import { bidReminders } from '../bidding/bid-reminders.js';
import { capabilityReminders } from '../bidding/capability-reminders.js';
import { workReminders } from '../work/work-reminders.js';
import { meetingReminders } from '../work/meeting-reminders.js';
import { hrReminders, keyPersonnelCertificateReminders } from '../personnel/hr-reminders.js';
import { cameraReminders } from '../camera/camera-reminders.js';
import { safetyReminders } from '../safety/safety-reminders.js';
import { qualityTestReminders } from '../quality/quality-reminders.js';
import { toolReminders } from '../tools/tool-reminders.js';
import { drawingReminders } from '../completion/drawing-tracking.js';
import { docStoreReminders } from '../doc-store/lifecycle.js';
import { dailyCostReminders, lossReminders, outputReminders } from '../output/output-reminders.js';
import { mapLimited } from '../overview/overview-concurrency.js';
import { reminderConcurrency } from './reminder-concurrency.js';

const GUARANTEE_LABELS: Record<string, string> = {
  DU_THAU: 'dự thầu',
  THUC_HIEN_HD: 'thực hiện hợp đồng',
  TAM_UNG: 'tạm ứng',
  BAO_HANH: 'bảo hành',
};
const ROLE_LABELS: Record<string, string> = {
  CHI_HUY_TRUONG: 'chỉ huy trưởng',
  PHU_TRACH_AN_TOAN: 'phụ trách an toàn',
  PHU_TRACH_KY_THUAT: 'phụ trách kỹ thuật',
  PHU_TRACH_CHAT_LUONG: 'phụ trách chất lượng',
  KHAC: 'nhân sự chủ chốt',
};

/** Các loại mục của trung tâm nhắc hạn (docs/46 mục M7). */
export const REMINDER_KINDS = ['BAO_LANH', 'CHUNG_CHI', 'BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH', 'NHAT_KY', 'TON_TAI_NGHIEM_THU', 'DE_TRINH', 'HOI_DAP', 'TON_TAI', 'THANH_TOAN', 'HOA_DON', 'THAY_DOI', 'MOC_HOP_DONG', 'TIEN_DO', 'CHI_PHI', 'CHAM_CONG', 'MAY_THI_CONG', 'CHO_DUYET', 'TRAM_TRON', 'DAU_THAU', 'CONG_VIEC', 'NHAN_SU', 'CUOC_HOP', 'CAMERA', 'SAN_LUONG', 'AN_TOAN', 'BAN_VE', 'KHO_HO_SO', 'THI_NGHIEM', 'HIEU_CHUAN_CONG_CU', 'THU_HOI_CONG_CU'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export async function diaryConfirmDays(prisma: PrismaService): Promise<number> {
  const setting = await prisma.appSetting.findUnique({ where: { key: DIARY_CONFIRM_SETTING_KEY } });
  return typeof setting?.value === 'number' && setting.value >= 1 ? setting.value : DEFAULT_DIARY_CONFIRM_DAYS;
}

export async function reminderThresholds(prisma: PrismaService): Promise<number[]> {
  const setting = await prisma.appSetting.findUnique({ where: { key: REMINDER_SETTING_KEY } });
  const value = setting?.value as number[] | undefined;
  return Array.isArray(value) && value.length ? value : [...DEFAULT_REMINDER_DAYS];
}

@Injectable()
export class ReminderCenterService {
  constructor(private readonly prisma: PrismaService) {}

  /** Bảng nhắc hạn của một người tại ngày `at`; lọc theo dự án, theo loại (nhiều loại cách nhau dấu phẩy). */
  // M22-1 (docs/55 mục 4.1): trung tâm điều hành gọi với `giuSoTien` để xếp hạng theo số tiền còn phải thu, phải trả
  // (chỉ có ở mục THANH_TOAN — vốn chỉ hiện với người có DONG_TIEN_XEM ở dự án đó). API nhắc hạn không trả trường này.
  async board(me: UserContext, at: Date, duAnId?: string, loai?: string, opts: { giuSoTien?: boolean } = {}) {
    const thresholds = await reminderThresholds(this.prisma);
    const confirmDays = await diaryConfirmDays(this.prisma);
    const kinds = (loai ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    // GL-8f (docs/48): chỉ tính nguồn có loại được hỏi. Trước đây mọi nguồn đều chạy rồi mới lọc, nên lọc một loại vẫn chậm như cả
    // bảng. Mỗi nguồn khai các loại nó trả về; kiểu `source` bắt kiểu `loai` của hàm nằm trong danh sách đã khai (khai thiếu là lỗi biên dịch).
    const wanted = (declared: readonly ReminderKind[]) => kinds.length === 0 || declared.some((k) => kinds.includes(k));
    const scoped = this.prisma.forUser(me);
    // duAnId null: mục không thuộc dự án (TRAM_TRON — trạm trộn là danh mục toàn công ty, M16-1b).
    type Row = { loai: ReminderKind; id: string; khoaId?: string; duAnId: string | null; moTa: string; hetHan: Date; muc: ReminderLevel; soTien?: bigint };
    const source = <K extends ReminderKind>(declared: readonly K[], run: () => Promise<(Row & { loai: NoInfer<K> })[]>) => ({ declared, run });
    const sources = [
      // M11-3 (docs/47 mục 4.6, 4.7): hạn thông báo và chờ phản hồi của thay đổi hợp đồng; mốc hợp đồng chưa đạt.
      source(['THAY_DOI', 'MOC_HOP_DONG'], () => changeReminders(this.prisma, me, at, thresholds)),
      // M12-3 (docs/48 mục 4.3): công việc chậm và công việc có nguy cơ trễ mốc hợp đồng của các bản tiến độ đang dùng.
      source(['TIEN_DO'], () => scheduleReminders(this.prisma, me, at, thresholds)),
      // M12-6 (docs/48 mục 4.6): ô hạng mục × khoản mục sắp vượt, vượt dự toán (người có CHI_PHI_XEM).
      source(['CHI_PHI'], () => costReminders(this.prisma, me, at)),
      // M28-5 (docs/61 mục 4.6): phiên bản bản vẽ mới duyệt còn người chưa xác nhận đã xem quá số ngày cấu hình (giám đốc dự án).
      source(['BAN_VE'], () => drawingReminders(this.prisma, me, at)),
      // M28-2b (docs/61 mục 4.11): tài liệu kho hồ sơ đến hạn lưu trữ chờ xem xét (người quản lý kho của phạm vi) — một dòng một phạm vi.
      source(['KHO_HO_SO'], () => docStoreReminders(this.prisma, me, at)),
      // M21-3 (docs/54 mục 4.2): sản lượng tháng theo nhật ký dưới ngưỡng kế hoạch (giám đốc dự án, chỉ huy trưởng; một lần mỗi tháng mỗi dự án).
      source(['SAN_LUONG'], () => outputReminders(this.prisma, me, at)),
      // M21-5 (docs/54 mục 4.4): lệch giá thành ngày (đỏ, hoặc vàng liên tiếp) — một dòng một ngày một nhắc; không có tiền với người không có CHI_PHI_XEM.
      source(['SAN_LUONG'], () => dailyCostReminders(this.prisma, me, at)),
      // M24-7 (docs/57 mục 4.6, 6.4): máy phân tích mất kết nối, camera mất tín hiệu, đối chiếu chờ xem quá 3 ngày.
      source(['CAMERA'], () => cameraReminders(this.prisma, me, at)),
      // M23-1 (docs/56 mục 3.7): khung nhắc AN_TOAN — tài liệu an toàn bắt buộc chưa có bản duyệt (khi 368 đã đánh dấu loại bắt buộc).
      source(['AN_TOAN'], () => safetyReminders(this.prisma, me, at)),
      // M31-2 (docs/64 mục 4.3): thí nghiệm đến ngày dự kiến (trước 1 ngày) và quá ngày chưa có kết quả.
      source(['THI_NGHIEM'], () => qualityTestReminders(this.prisma, me, at)),
      // M31-11 (docs/64 mục 4.7): hiệu chuẩn thiết bị đo trước hạn và quá hạn; thu hồi công cụ khi người giữ nghỉ việc (mỗi ngày một lần).
      source(['HIEU_CHUAN_CONG_CU', 'THU_HOI_CONG_CU'], () => toolReminders(this.prisma, me, at)),
      // M21-7 (docs/54 mục 4.8): hao hụt thi công vượt cho phép theo tháng (chỉ huy trưởng, phòng vật tư); kiểm kê kho thiếu vượt cho phép (phòng vật tư, kế toán).
      source(['SAN_LUONG'], () => lossReminders(this.prisma, me, at)),
      // M13-2 (docs/49 mục 6.7): thẻ chấm công chưa duyệt quá số ngày cấu hình (người có CHAM_CONG_DUYET).
      source(['CHAM_CONG'], () => timesheetReminders(this.prisma, me, at)),
      // M13-5 (docs/49 mục 6.7): bảo dưỡng đến hạn, sắp đến hạn, lệnh sửa chữa tồn, tiêu hao nhiên liệu bất thường.
      source(['MAY_THI_CONG'], () => machineReminders(this.prisma, me, at)),
      // M13-6 (docs/49 mục 4.7): máy thuê sắp trả, quá ngày trả, nằm không.
      source(['MAY_THI_CONG'], () => rentalReminders(this.prisma, me, at)),
      // M14-1 (docs/51 mục M14.4): chứng từ chờ đúng người này duyệt (kể cả duyệt thay theo ủy quyền) quá số giờ của cấp.
      source(['CHO_DUYET'], () => approvalReminders(this.prisma, me, at)),
      // M16-1b (docs/51 mục M16.4): mẻ trộn vượt sai số cân chưa ghi cách xử lý (người có TRAM_TRON_GHI; không thuộc dự án).
      source(['TRAM_TRON'], () => mixingReminders(this.prisma, me, at)),
      // M16-3 (docs/51 mục M16.4): tiêu hao nhiên liệu theo chuyến xe lệch định mức quá ngưỡng (người có CHUYEN_XE_XAC_NHAN).
      source(['MAY_THI_CONG'], () => haulFuelReminders(this.prisma, me, at)),
      // M17-1 (docs/51 mục M17.4): chứng chỉ năng lực doanh nghiệp sắp hết hạn (người có NANG_LUC_SUA toàn công ty; không thuộc dự án).
      source(['DAU_THAU'], () => capabilityReminders(this.prisma, me, at, thresholds)),
      // M17-2 (docs/51 mục M17.4): hạn nộp thầu (mặc định 7, 3, 1 ngày), hạn làm rõ chưa trả lời (DAU_THAU_SUA toàn công ty hoặc người phụ trách).
      source(['DAU_THAU'], () => bidReminders(this.prisma, me, at)),
      // M20-2 (docs/53 mục 4.4): việc sắp đến hạn, quá hạn, chưa nhận, chờ duyệt. Việc không gắn dự án có duAnId null.
      source(['CONG_VIEC'], () => workReminders(this.prisma, me, at)),
      // M30-8 (docs/63 mục 4.6): nhắc cuộc họp. Người từ chối không được nhắc. Cuộc họp không gắn dự án có duAnId null.
      source(['CUOC_HOP'], () => meetingReminders(this.prisma, me, at)),
      // M19-1 (docs/52 mục 4.1): nhân viên đã nghỉ còn tài khoản hoạt động (người có NGUOI_DUNG_QUAN_LY toàn công ty; không thuộc dự án).
      source(['NHAN_SU', 'CHUNG_CHI'], () => hrReminders(this.prisma, me, at)),
      // M19-7b (docs/52 mục 4.7): chứng chỉ hành nghề ở hồ sơ của nhân sự chủ chốt đã nối (chỉ huy trưởng, giám đốc dự án).
      source(['CHUNG_CHI', 'NHAN_SU'], () => keyPersonnelCertificateReminders(this.prisma, me, at, thresholds)),
      // M7-1 (docs/46 mục M7): bảo hiểm, kiểm định, bảo hành, sửa chữa bảo hành, tồn tại nghiệm thu.
      source(['BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH', 'TON_TAI_NGHIEM_THU'], () => deadlineReminders(this.prisma, me, at, thresholds)),
      // M23-7 (docs/56 mục 3.7): người phụ trách an toàn nhận nhắc kiểm định của dự án mình phụ trách (kể cả khi không có vai trò ở dự án).
      source(['BAO_HIEM', 'KIEM_DINH', 'BAO_HANH', 'SUA_CHUA_BAO_HANH', 'TON_TAI_NGHIEM_THU'], () => safetyOfficerInspectionReminders(this.prisma, me, at, thresholds)),
      // M5-2 (docs/44 mục 3): hạn thanh toán, nghĩa vụ lập hóa đơn (chỉ người có DONG_TIEN_XEM ở dự án đó).
      source(['THANH_TOAN', 'HOA_DON'], () => this.cashflowItems(me, at)),
      // M10-1 (docs/46): đề trình, hỏi đáp chờ trả lời và tồn tại chưa sửa đến gần hoặc quá hạn.
      source(['DE_TRINH', 'HOI_DAP', 'TON_TAI'], () => fieldworkReminders(this.prisma, me, at)),
      // docs/41 mục 3: nhật ký thi công gửi quá số ngày cấu hình mà chưa xác nhận.
      source(['NHAT_KY'], async () => {
        const waiting = await scoped.siteDiary.findMany({ where: { status: 'CHO_XAC_NHAN', submittedAt: { not: null } }, select: { id: true, projectId: true, date: true, submittedAt: true } });
        return waiting.flatMap((d) => {
          const due = confirmationDueDate(d.submittedAt!, at, confirmDays);
          if (!due) return [];
          const ngay = d.date.toISOString().slice(0, 10).split('-').reverse().join('/');
          return [{ loai: 'NHAT_KY' as const, id: d.id, duAnId: d.projectId, moTa: `Nhật ký thi công ngày ${ngay} chưa được xác nhận`, hetHan: due, muc: { kind: 'QUA_HAN' as const, daysLeft: daysBetween(at, due) } }];
        });
      }),
      // docs/40 mục 4.8: bảo lãnh còn hiệu lực.
      source(['BAO_LANH'], async () => {
        const guarantees = await scoped.guarantee.findMany({ where: { status: 'HIEU_LUC' }, include: { bank: { select: { name: true } } }, orderBy: { expiryDate: 'asc' } });
        return guarantees
          .filter((g) => effectiveGuaranteeStatus(g, at) !== 'DA_THU_HOI')
          .map((g) => ({ loai: 'BAO_LANH' as const, id: g.id, duAnId: g.projectId, moTa: `Bảo lãnh ${GUARANTEE_LABELS[g.type] ?? g.type} số ${g.letterNumber} (${g.bank.name})`, hetHan: g.expiryDate, muc: reminderLevel(g.expiryDate, at, thresholds) }));
      }),
      // docs/40 mục 6.5: chứng chỉ chỉ huy trưởng. M19-7b: dòng đã nối hồ sơ nhân viên nhắc theo chứng chỉ ở hồ sơ, không theo certExpiry.
      source(['CHUNG_CHI'], async () => {
        const people = await scoped.keyPersonnel.findMany({ where: { certExpiry: { not: null }, employeeId: null }, orderBy: { certExpiry: 'asc' } });
        return people.map((p) => ({ loai: 'CHUNG_CHI' as const, id: p.id, duAnId: p.projectId, moTa: `Chứng chỉ hành nghề của ${p.personName} (${ROLE_LABELS[p.role] ?? p.role})`, hetHan: p.certExpiry!, muc: reminderLevel(p.certExpiry!, at, thresholds) }));
      }),
    ];
    // GL-8g (docs/48): các nguồn chạy song song có giới hạn (trước đây tuần tự nên cả bảng bằng tổng thời gian mọi nguồn); kết quả
    // ghép theo đúng thứ tự nguồn nên thứ tự mục (cả khi cùng hạn) như trước.
    const all: Row[] = (await mapLimited(sources.filter((s) => wanted(s.declared)), reminderConcurrency.limit, async (s): Promise<Row[]> => s.run())).flat();
    const items = all
      .filter((i): i is typeof i & { muc: NonNullable<ReminderLevel> } => i.muc !== null)
      .filter((i) => (!duAnId || i.duAnId === duAnId) && (kinds.length === 0 || kinds.includes(i.loai)))
      // Mỗi mục chỉ ra một dòng ở một thời điểm; `khoa` giống nhau khi cùng mục, cùng mốc (TC: không nhắc trùng trong cùng mốc).
      .map(({ khoaId, soTien, ...i }) => ({ ...i, ...(opts.giuSoTien && soTien !== undefined ? { soTien } : {}), khoa: reminderKey(i.loai, khoaId ?? i.id, i.muc) }));
    items.sort((a, b) => a.hetHan.getTime() - b.hetHan.getTime());
    const theoLoai: Partial<Record<ReminderKind, { quaHan: number; sapDenHan: number }>> = {};
    for (const i of items) {
      const row = (theoLoai[i.loai] ??= { quaHan: 0, sapDenHan: 0 });
      if (i.muc.kind === 'QUA_HAN') row.quaHan += 1;
      else row.sapDenHan += 1;
    }
    const quaHan = items.filter((i) => i.muc.kind === 'QUA_HAN').length;
    return { ngay: at, mocNgay: thresholds, nhatKyChoXacNhanNgay: confirmDays, cacLoai: REMINDER_KINDS, tongHop: { tong: items.length, quaHan, sapDenHan: items.length - quaHan, theoLoai }, muc: items };
  }

  /** M5-2 (docs/44 mục 3): khoản còn phải thu, phải trả đến gần hoặc quá hạn thanh toán; nghĩa vụ lập hóa đơn còn chờ lập. */
  private async cashflowItems(me: UserContext, at: Date) {
    const allowed = projectsWith(me, 'DONG_TIEN_XEM');
    if (allowed !== 'ALL' && allowed.size === 0) return [];
    const scoped = this.prisma.forUser(me);
    const config = await cashflowConfig(this.prisma);
    const out = outputContextFor(me);
    const inScope = allowed === 'ALL' ? {} : { projectId: { in: [...allowed] } };
    const money = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const items: { loai: 'THANH_TOAN' | 'HOA_DON'; id: string; duAnId: string; moTa: string; hetHan: Date; muc: ReminderLevel; soTien?: bigint }[] = [];
    const contracts = await scoped.contract.findMany({ where: { ...inScope, OR: [{ paymentPeriods: { some: { status: { notIn: ['NHAP', 'HUY'] } } } }, { id: { in: (await scoped.invoice.findMany({ where: { ...inScope, cancelledAt: null }, select: { contractId: true }, distinct: ['contractId'] })).map((i) => i.contractId) } }] } });
<<<<<<< HEAD
    // GL-8g: công nợ mọi hợp đồng tính một lần (không truy vấn lặp theo hợp đồng), cùng hàm tính với trang công nợ.
    const visible = contracts.filter((contract) => inProjectSet(allowed, contract.projectId) && canSeeContractPriceTotals(out, contract));
    const debts = await contractDebts(scoped, this.prisma, visible, config, at);
    for (const contract of visible) {
      const debt = debts.get(contract.id)!;
=======
    // GL-8g (docs/48): công nợ từng hợp đồng tính song song có giới hạn; mục ghi theo đúng thứ tự hợp đồng như trước. Cách tính không đổi.
    const visible = contracts.filter((contract) => inProjectSet(allowed, contract.projectId) && canSeeContractPriceTotals(out, contract));
    const debts = await mapLimited(visible, reminderConcurrency.limit, (contract) => contractDebt(scoped, this.prisma, contract, config, at));
    for (const [n, contract] of visible.entries()) {
      const debt = debts[n];
>>>>>>> viec-GL-8g
      for (const k of debt.khoan) {
        if (k.conLai <= 0n || !k.hanThanhToan) continue;
        items.push({ loai: 'THANH_TOAN', id: k.id, duAnId: contract.projectId, moTa: `${debt.loaiCongNo === 'PHAI_THU' ? 'Còn phải thu' : 'Còn phải trả'} ${money(k.conLai)} đồng — hợp đồng ${contract.number}, ${k.nhan}`, hetHan: k.hanThanhToan, muc: reminderLevel(k.hanThanhToan, at, config.nhacTruocNgay), soTien: k.conLai });
      }
    }
    const obligations = await scoped.invoiceObligation.findMany({ where: { ...inScope, status: 'CHO_LAP', supersededAt: null, dueDate: { not: null } } });
    const numbers = new Map((await scoped.contract.findMany({ where: { id: { in: [...new Set(obligations.map((o) => o.contractId))] } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    for (const o of obligations) {
      if (!inProjectSet(allowed, o.projectId)) continue;
      const ngay = o.arisenDate.toISOString().slice(0, 10).split('-').reverse().join('/');
      items.push({ loai: 'HOA_DON', id: o.id, duAnId: o.projectId, moTa: `Chưa lập hóa đơn cho giá trị nghiệm thu ngày ${ngay} — hợp đồng ${numbers.get(o.contractId) ?? ''} (chỉ cảnh báo)`, hetHan: o.dueDate!, muc: reminderLevel(o.dueDate!, at, config.nhacTruocNgay) });
    }
    return items;
  }
}
