// M20-1 (docs/53 mục 3.1, 4.1–4.3, 4.8, 5): API giao việc.
// WorkTask miễn lọc phạm vi (projectId tùy chọn, người ngoài dự án vẫn thấy việc của mình). Mọi danh sách lọc bằng canSeeTask.
// Một thao tác của người dùng ghi đúng một sự kiện. Tự hoàn thành là tiến trình, không phải màn hình.
import './work-source.js';
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { expandRoleScopes } from '../access/region-scope.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import type { WorkTaskStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, commandsProject, isRelated, visibleTaskWhere, type AccessFacts, type TaskAccessRow } from './work-access.js';
import { approvalWaitExceeded, lateWorkingDays, parseDue, pausedWorkingDays, shiftDue, vnDate, type WorkCalendar } from './work-calendar.js';
import {
  computerPercentBp, decimalToScaled, effectiveOf, inForceExpectedOn, inclusiveWorkingDays, isForecastLate, isNewProgressMode, modeChoiceList, percentFromBp, progressAppendOnlyMessage, rejectProgressMode, scaledToText, type ModeFacts, type ProgressNode,
} from './work-progress.js';
import { GIAO_VIEC_SETTING_KEY, giaoViecConfig, giaoViecConfigFrom, type GiaoViecConfig } from './work-config.js';
import { generatePeriodicReports } from './periodic-report-generate.js';
import { generateRecurringTasks } from './work-generate.js';
import { LINK_TYPES, presentLink } from './work-links.js';
import { syncCorrespondenceOnTaskDone } from '../correspondence/routing-sync.js';
import { OVERLOAD_EVENT_NOTE, OVERLOAD_MESSAGE, taskAssignWarning } from './workload.controller.js';
import { VOICE_TASK_FEATURE, editedFields } from './voice-task.js';
import type { StoredVoiceOutput } from './voice-task.controller.js';

const PRIORITIES = ['THAP', 'BINH_THUONG', 'CAO', 'KHAN'] as const;
const MODES = ['NHAP_TAY', 'THEO_VIEC_CON', 'THEO_DANH_MUC', 'TU_NHAP', 'KHOI_LUONG', 'DANH_MUC_KIEM', 'VIEC_CON_TY_TRONG', 'THOI_GIAN'] as const;
const QTY_TEXT = /^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;
const zQty = z.string().trim().regex(QTY_TEXT, 'Khối lượng phải là số không âm, tối đa 4 chữ số lẻ.');
const zOptionalDay = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.'), z.null()]).optional();
const SOURCES = ['TAY', 'DINH_KY', 'BAO_CAO', 'DOI_TUONG'] as const;
const DOING = ['DA_NHAN', 'DANG_LAM'] as const;
const TRANSFERABLE = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM', 'TU_CHOI_NHAN'] as const;
const PAUSABLE = ['CHO_NHAN', 'DA_NHAN', 'DANG_LAM'] as const;

const zText = (max: number, empty: string) => z.string().trim().min(1, empty).max(max);
const zNote = (max: number) => z.string().trim().max(max).optional();
const zDue = z.string().transform((value, ctx) => {
  const due = parseDue(value);
  if (!due) {
    ctx.addIssue({ code: 'custom', message: 'Hạn phải là ngày YYYY-MM-DD hoặc thời điểm ISO.' });
    return z.NEVER;
  }
  return due;
});
const CheckInput = z.object({ noiDung: zText(500, 'Phải ghi nội dung mục kiểm.'), tyTrong: z.number().int().min(1).max(1_000_000).optional() });
const LinkInput = z.object({
  loai: z.enum(LINK_TYPES),
  ma: z.string().trim().min(1).max(200),
  nhan: zText(300, 'Phải ghi nhãn liên kết.'),
});
const CreateInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề việc.'),
  moTa: zNote(5000),
  nguoiThucHienId: zUuid,
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  viecChaId: zUuid.optional(),
  uuTien: z.enum(PRIORITIES).optional(),
  ngayBatDau: zDate.optional(),
  han: zDue,
  canDuyetKetQua: z.boolean().optional(),
  riengTu: z.boolean().optional(),
  cheDoTienDo: z.enum(MODES).optional(),
  khoiLuongPhaiLam: zQty.optional(),
  donViKhoiLuong: z.string().trim().min(1).max(40).optional(),
  tyTrongViecCha: z.number().int().min(1).max(1_000_000).optional(),
  nguoiDuyetKetQuaId: zUuid.optional(),
  phoiHop: z.array(zUuid).max(30).optional(),
  theoDoi: z.array(zUuid).max(30).optional(),
  danhMuc: z.array(CheckInput).max(50).optional(),
  lienKet: z.array(LinkInput).max(20).optional(),
  nguon: z.enum(SOURCES).optional(),
  mauDinhKyId: zUuid.optional(),
  // M30-5 (docs/63 mục 3.1, 4.4): giờ ước tính (phút) và xác nhận giao khi người nhận quá tải.
  gioUocTinhPhut: z.number().int().min(1, 'Giờ ước tính phải lớn hơn 0.').max(1_000_000, 'Giờ ước tính quá lớn.').optional(),
  xacNhanQuaTai: z.boolean().optional(),
  // M30-13 (docs/63 mục 3.6, 4.9): bản nháp "giao việc bằng giọng nói" người giao đã xem lại.
  aiDeXuatId: zUuid.optional(),
});
const EditInput = z.object({
  tieuDe: zText(300, 'Phải ghi tiêu đề việc.').optional(),
  moTa: z.string().trim().max(5000).nullable().optional(),
  uuTien: z.enum(PRIORITIES).optional(),
  riengTu: z.boolean().optional(),
  cheDoTienDo: z.enum(MODES).optional(),
  khoiLuongPhaiLam: zQty.nullable().optional(),
  donViKhoiLuong: z.string().trim().min(1).max(40).nullable().optional(),
  tyTrongViecCha: z.number().int().min(1).max(1_000_000).optional(),
  gioUocTinhPhut: z.number().int().min(1, 'Giờ ước tính phải lớn hơn 0.').max(1_000_000, 'Giờ ước tính quá lớn.').nullable().optional(),
  ngayBatDau: zDate.optional(),
  nguoiDuyetKetQuaId: zUuid.nullable().optional(),
  phoiHop: z.array(zUuid).max(30).optional(),
  theoDoi: z.array(zUuid).max(30).optional(),
  danhMuc: z.array(CheckInput).max(50).optional(),
  lienKet: z.array(LinkInput).max(20).optional(),
});
const ReasonInput = z.object({ lyDo: zText(2000, 'Phải ghi lý do.') });
const ProgressInput = z.object({ phanTram: z.number().int().min(0).max(100).optional(), noiDung: zNote(2000) });
const TickInput = z.object({ xong: z.boolean().optional(), boQua: z.boolean().optional(), lyDo: z.string().trim().max(500).optional() });
const ProgressReportInput = z.object({
  phanTramPhanVan: z.number().int().min(0).max(10000).optional(),
  khoiLuongDaLam: zQty.optional(),
  ngayDuKienXong: zOptionalDay,
  ghiChu: zNote(2000),
});
const ProgressAssessInput = z.object({
  baoCaoId: zUuid.optional(),
  phanTramPhanVan: z.number().int().min(0).max(10000),
  ngayDuKienXong: zOptionalDay,
  nhanXet: zNote(2000),
});
const ExtendInput = z.object({ hanMoi: zDue, lyDo: zText(2000, 'Phải ghi lý do gia hạn.') });
const DecideInput = z.object({ dongY: z.boolean(), lyDo: zNote(2000) });
const ReportInput = z.object({
  ketQua: zNote(5000),
  boQua: z.array(z.object({ mucId: zUuid, lyDo: zText(500, 'Phải ghi lý do bỏ qua.') })).max(50).optional(),
});
const ReviewInput = z.object({ chatLuong: z.number().int().min(1).max(5), nhanXet: zNote(2000) });
const TransferInput = z.object({ nguoiThucHienId: zUuid, xacNhanQuaTai: z.boolean().optional() });
const CommentInput = z.object({ noiDung: zText(5000, 'Phải ghi nội dung.') });
const RunInput = z.object({ luc: z.string().optional() });
const ConfigInput = z.object({
  tuNhanKhiQuanLyGiao: z.boolean(),
  gioChoNhan: z.number().int().min(0).max(240),
  ngayChoDuyetGiaHan: z.number().int().min(0).max(60),
  ngayChoDuyetKetQua: z.number().int().min(0).max(60),
  tuHoanThanh: z.boolean(),
  mocNhacNgay: z.number().int().min(0).max(60),
  nhacBaoTienDoSauNgay: z.number().int().min(1).max(60).nullable().optional(),
  ngayLamViec: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  ngayNghi: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày nghỉ phải có dạng YYYY-MM-DD.')).max(400),
});

const CHECK_PROGRESS = { select: { weight: true, done: true, skipped: true, skipReason: true } };
const PROGRESS_TREE = {
  checks: CHECK_PROGRESS,
  children: {
    orderBy: { number: 'asc' as const },
    include: {
      checks: CHECK_PROGRESS,
      children: { orderBy: { number: 'asc' as const }, include: { checks: CHECK_PROGRESS } },
    },
  },
};

interface ProgressRow {
  progressMode: string;
  status: string;
  progressPercent: number;
  plannedQty: Prisma.Decimal | null;
  reportedDoneQty: Prisma.Decimal | null;
  weightInParent: number;
  startDate: Date | null;
  effectiveDueAt: Date;
  reportedDoneAt: Date | null;
  reportedPercentBp: number | null;
  reportedAt: Date | null;
  assessedPercentBp: number | null;
  assessedAt: Date | null;
  reportedExpectedOn: Date | null;
  assessedExpectedOn: Date | null;
  checks: { weight: number; done: boolean; skipped: boolean; skipReason: string | null }[];
  children?: ProgressRow[];
}

function isoDay(value: Date | null | undefined): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function qtyText(value: Prisma.Decimal | null | undefined): string | null {
  if (value == null) return null;
  const scaled = decimalToScaled(value.toFixed(4));
  return scaled == null ? value.toString() : scaledToText(scaled);
}

const TASK_INCLUDE = {
  members: true,
  checks: { orderBy: { sortOrder: 'asc' as const } },
  links: { orderBy: { id: 'asc' as const } },
  events: { orderBy: [{ at: 'asc' as const }, { id: 'asc' as const }] },
  children: { orderBy: { number: 'asc' as const }, select: { id: true, number: true, title: true, status: true, progressPercent: true } },
  review: true,
  extensions: { where: { status: 'CHO_DUYET' as const }, take: 1 },
};

type Tx = Prisma.TransactionClient;
type TaskRow = Prisma.WorkTaskGetPayload<{ include: typeof TASK_INCLUDE }>;

function taskNumber(seq: number): string {
  return `CV-${String(seq).padStart(5, '0')}`;
}

function childPercent(children: { status: string }[]): number {
  const counted = children.filter((child) => child.status !== 'HUY');
  if (counted.length === 0) return 0;
  return Math.round((counted.filter((child) => child.status === 'HOAN_THANH').length * 100) / counted.length);
}

function checklistPercent(items: { done: boolean; skipReason: string | null }[]): number {
  if (items.length === 0) return 0;
  const finished = items.filter((item) => item.done || Boolean(item.skipReason)).length;
  return Math.round((finished * 100) / items.length);
}

function memberPlan(assigneeId: string, helpers: string[] | undefined, watchers: string[] | undefined) {
  const help = helpers ?? [];
  const watch = watchers ?? [];
  if (help.length + watch.length > 30) throw new BadRequestException('Một việc có tối đa 30 người phối hợp và theo dõi.');
  if (help.some((id) => watch.includes(id))) throw new BadRequestException('Một người không vừa phối hợp vừa theo dõi.');
  if (help.includes(assigneeId) || watch.includes(assigneeId)) throw new BadRequestException('Người thực hiện không ghi thêm vào danh sách phối hợp hay theo dõi.');
  if (new Set(help).size !== help.length || new Set(watch).size !== watch.length) throw new BadRequestException('Danh sách người liên quan bị trùng.');
  return [
    ...help.map((userId) => ({ userId, role: 'PHOI_HOP' as const })),
    ...watch.map((userId) => ({ userId, role: 'THEO_DOI' as const })),
  ];
}

function assertLinks(links: { loai: string; ma: string }[]): void {
  for (const link of links) {
    if (link.loai !== 'KHAC' && !zUuid.safeParse(link.ma).success) throw new BadRequestException(`Mã liên kết ${link.loai} không hợp lệ.`);
  }
}

function accessRow(task: { assignerId: string; assigneeId: string; reviewerId: string | null; projectId: string | null; orgUnitId: string | null; private: boolean; members: { userId: string }[] }): TaskAccessRow {
  return { ...task, memberUserIds: task.members.map((member) => member.userId) };
}

@Controller()
export class WorkTasksController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('cau-hinh/giao-viec')
  async getConfig(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return giaoViecConfig(this.prisma);
  }

  @Put('cau-hinh/giao-viec')
  async setConfig(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) throw new ForbiddenException('Chỉ người xem việc toàn công ty đổi được cấu hình giao việc.');
    const input = parseInput(ConfigInput, body);
    const value = giaoViecConfigFrom(input);
    const stored = { ...value, ngayLamViec: [...value.ngayLamViec], ngayNghi: [...value.ngayNghi] };
    const before = await giaoViecConfig(this.prisma);
    await this.prisma.appSetting.upsert({ where: { key: GIAO_VIEC_SETTING_KEY }, create: { key: GIAO_VIEC_SETTING_KEY, value: stored }, update: { value: stored } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: GIAO_VIEC_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after: stored });
    return stored;
  }

  /** Tiến trình tự hoàn thành. `luc` chỉ để kiểm thử đồng hồ; việc làm dở không nhận giờ từ máy khách. */
  @Post('cong-viec/tien-trinh')
  async run(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'GIAO_VIEC_XEM_TOAN_CONG_TY', null)) throw new ForbiddenException('Chỉ người xem việc toàn công ty chạy được tiến trình giao việc.');
    const input = parseInput(RunInput, body ?? {});
    const now = input.luc ? parseDue(input.luc)?.at : new Date();
    if (!now) throw new BadRequestException('Thời điểm chạy phải là thời điểm ISO.');
    const config = await giaoViecConfig(this.prisma);
    let done = 0;
    if (config.tuHoanThanh) {
      const waiting = await this.prisma.workTask.findMany({
        where: { status: 'CHO_DUYET_KET_QUA', reportedDoneAt: { not: null } },
        select: { id: true, reportedDoneAt: true },
        take: 1000,
      });
      for (const row of waiting) {
        if (!row.reportedDoneAt || !approvalWaitExceeded(row.reportedDoneAt, now, config.ngayChoDuyetKetQua, config)) continue;
        const changed = await this.prisma.$transaction(async (tx) => {
          const updated = await tx.workTask.updateMany({
            where: { id: row.id, status: 'CHO_DUYET_KET_QUA' },
            data: { status: 'HOAN_THANH', autoCompleted: true, completedAt: now, progressPercent: 100 },
          });
          if (updated.count !== 1) return false;
          await tx.workTaskEvent.create({
            data: { taskId: row.id, kind: 'TU_HOAN_THANH', actorId: null, at: now, content: 'Tự hoàn thành do người giao không duyệt' },
          });
          await this.refreshParent(tx, row.id);
          return true;
        });
        if (changed) done += 1;
      }
    }
    // Sinh việc định kỳ và kỳ báo cáo định kỳ kể cả khi tắt tự hoàn thành. Việc mới không ở trạng thái chờ duyệt nên không bị đóng ngay.
    const generated = await generateRecurringTasks(this.prisma, now);
    const reports = await generatePeriodicReports(this.prisma, now);
    return { daXuLy: done, sinhMoi: generated.sinhMoi, boQua: generated.boQua, baoCaoSinhMoi: reports.sinhMoi };
  }

  @Get('cong-viec')
  async list(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    const facts = await accessFacts(this.prisma, me);
    const rows = await this.prisma.workTask.findMany({
      where: this.visibleWhere(me, facts),
      include: { members: { select: { userId: true } } },
      orderBy: { effectiveDueAt: 'asc' },
      take: 1000,
    });
    return rows.filter((row) => canSeeTask(accessRow(row), me, facts)).map((row) => ({
      id: row.id,
      so: row.number,
      tieuDe: row.title,
      trangThai: row.status,
      uuTien: row.priority,
      riengTu: row.private,
      duAnId: row.projectId,
      donViId: row.orgUnitId,
      hanHieuLuc: row.effectiveDueAt,
      phanTram: row.progressPercent,
      nguoiGiaoId: row.assignerId,
      nguoiThucHienId: row.assigneeId,
    }));
  }

  @Post('cong-viec')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(CreateInput, body);
    await this.assertPerson(input.nguoiThucHienId, 'Người thực hiện', true);
    if (input.nguoiDuyetKetQuaId) {
      if (input.nguoiDuyetKetQuaId === input.nguoiThucHienId) throw new BadRequestException('Người duyệt kết quả không được là người thực hiện.');
      await this.assertPerson(input.nguoiDuyetKetQuaId, 'Người duyệt kết quả', true);
    }
    const members = memberPlan(input.nguoiThucHienId, input.phoiHop, input.theoDoi);
    for (const member of members) await this.assertPerson(member.userId, 'Người liên quan', false);
    assertLinks(input.lienKet ?? []);
    if (input.duAnId && !(await this.prisma.project.findUnique({ where: { id: input.duAnId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy dự án.');
    if (input.donViId && !(await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { id: true } }))) throw new BadRequestException('Không tìm thấy đơn vị.');
    const mode = input.cheDoTienDo ?? 'NHAP_TAY';
    const plannedScaled = this.parsePlannedQty(input.khoiLuongPhaiLam);
    const calendar = await this.progressCalendar();
    const startIso = input.ngayBatDau ? input.ngayBatDau.toISOString().slice(0, 10) : null;
    this.assertMode(mode, {
      plannedScaled,
      countableChecks: (input.danhMuc ?? []).length,
      validChildren: 0,
      startDate: startIso,
      workingSpan: startIso ? inclusiveWorkingDays(startIso, vnDate(input.han.at), calendar) : 0,
    });
    // M30-5 (docs/63 mục 4.4): người nhận quá tải sau khi thêm việc này → trả cảnh báo (chỉ mức tải, ngày vượt), chỉ tạo khi gửi lại
    // có xacNhanQuaTai. Không chặn. Tự giao cho mình thì không cảnh báo. Ngưỡng trống (mặc định) thì không bao giờ cảnh báo.
    const overload = input.nguoiThucHienId === me.userId ? null : await taskAssignWarning(this.prisma, input.nguoiThucHienId, { estimatedMinutes: input.gioUocTinhPhut ?? null, startDay: startIso, dueAt: input.han.at });
    if (overload && input.xacNhanQuaTai !== true) throw new ConflictException({ message: OVERLOAD_MESSAGE, canhBao: overload, canXacNhanQuaTai: true });
    // M30-13 (docs/63 mục 4.9; PL-18): việc giao từ bản nháp AI — đề xuất phải là của chính người giao, chưa dùng, đúng chức năng.
    let voice: StoredVoiceOutput | null = null;
    if (input.aiDeXuatId) {
      const proposal = await this.prisma.aiProposal.findUnique({ where: { id: input.aiDeXuatId } });
      if (!proposal || proposal.feature !== VOICE_TASK_FEATURE || proposal.requestedById !== me.userId) throw new BadRequestException('Không tìm thấy bản nháp giao việc của bạn.');
      if (proposal.reviewedAt) throw new ConflictException('Bản nháp giao việc này đã được dùng hoặc đã bỏ qua.');
      voice = proposal.output as unknown as StoredVoiceOutput;
    }
    const config = await giaoViecConfig(this.prisma);
    const created = await this.prisma.$transaction(async (tx) => {
      let projectId = input.duAnId ?? null;
      let orgUnitId = input.donViId ?? null;
      if (input.viecChaId) {
        const parent = await this.parentForChild(tx, input.viecChaId, me.userId);
        if (!input.duAnId) projectId = parent.projectId;
        if (!input.donViId) orgUnitId = parent.orgUnitId;
      }
      if (!orgUnitId) {
        const employee = await tx.employee.findUnique({ where: { userId: input.nguoiThucHienId }, select: { orgUnitId: true } });
        orgUnitId = employee?.orgUnitId ?? null;
      }
      const reception = await this.reception(tx, me, input.nguoiThucHienId, projectId, config, input.canDuyetKetQua);
      const seq = await this.nextSeq(tx);
      const task = await tx.workTask.create({
        data: {
          seq,
          number: taskNumber(seq),
          title: input.tieuDe,
          description: input.moTa || null,
          assignerId: me.userId,
          assigneeId: input.nguoiThucHienId,
          projectId,
          orgUnitId,
          parentId: input.viecChaId ?? null,
          priority: input.uuTien ?? 'BINH_THUONG',
          startDate: input.ngayBatDau ?? null,
          originalDueAt: input.han.at,
          effectiveDueAt: input.han.at,
          dueDateOnly: input.han.dateOnly,
          needsResultApproval: reception.needsResultApproval,
          private: input.riengTu ?? false,
          status: reception.status,
          progressMode: mode,
          plannedQty: plannedScaled == null ? null : scaledToText(plannedScaled),
          qtyUnit: input.donViKhoiLuong ?? null,
          weightInParent: input.tyTrongViecCha ?? 1,
          estimatedMinutes: input.gioUocTinhPhut ?? null,
          acceptedAt: reception.acceptedAt,
          source: input.nguon ?? 'TAY',
          reviewerId: input.nguoiDuyetKetQuaId ?? null,
          recurringTaskId: input.mauDinhKyId ?? null,
          aiProposalId: input.aiDeXuatId ?? null,
          members: { create: members },
          checks: { create: (input.danhMuc ?? []).map((item, index) => ({ sortOrder: index, content: item.noiDung, weight: item.tyTrong ?? 1 })) },
          links: { create: (input.lienKet ?? []).map((link) => ({ objectType: link.loai, objectId: link.ma, label: link.nhan })) },
        },
      });
      await tx.workTaskEvent.create({
        data: { taskId: task.id, kind: 'GIAO', actorId: me.userId, content: overload ? `${reception.note ? `${reception.note} ` : ''}${OVERLOAD_EVENT_NOTE}` : reception.note, after: { trangThai: reception.status, ...(overload ? { quaTai: true } : {}) } },
      });
      if (task.parentId) await this.refreshParent(tx, task.id);
      if (input.aiDeXuatId && voice) {
        // Ghi vào AiProposal.reviewed trường nào người giao đã sửa (giá trị AI → giá trị người). Gửi hai lần → lần sau bị từ chối.
        const edits = editedFields(voice.banNhap, {
          tieuDe: input.tieuDe,
          nguoiThucHienId: input.nguoiThucHienId,
          han: vnDate(input.han.at),
          uuTien: input.uuTien ?? 'BINH_THUONG',
          duAnId: input.duAnId ?? null,
          phoiHop: input.phoiHop ?? [],
          danhMuc: (input.danhMuc ?? []).map((item) => item.noiDung),
        });
        const marked = await tx.aiProposal.updateMany({
          where: { id: input.aiDeXuatId, reviewedAt: null },
          data: { reviewed: { ketQua: 'GIAO_VIEC', viecId: task.id, soViec: task.number, ...edits } as unknown as Prisma.InputJsonValue, reviewedById: me.userId, reviewedAt: new Date() },
        });
        if (marked.count !== 1) throw new ConflictException('Bản nháp giao việc này đã được dùng hoặc đã bỏ qua.');
      }
      return task.id;
    });
    return this.detail(me, created);
  }

  @Get('cong-viec/:id')
  async getOne(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    return this.detail(me, id);
  }

  @Put('cong-viec/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(EditInput, body);
    if (Object.keys(input).length === 0) throw new BadRequestException('Chưa có thông tin cần sửa.');
    const task = await this.visible(me, id);
    const onlyHours = input.gioUocTinhPhut !== undefined && Object.keys(input).every((key) => key === 'gioUocTinhPhut');
    const assigneeHours = onlyHours && task.assigneeId === me.userId;
    if (task.assignerId !== me.userId && !assigneeHours) throw new ForbiddenException('Chỉ người giao mới sửa thông tin việc.');
    if (task.status === 'HOAN_THANH' || task.status === 'HUY') throw new ConflictException('Không sửa được việc đã kết thúc.');
    if (assigneeHours && task.assignerId !== me.userId) {
      await this.prisma.$transaction(async (tx) => {
        await tx.workTask.update({ where: { id }, data: { estimatedMinutes: input.gioUocTinhPhut } });
        await tx.workTaskEvent.create({ data: { taskId: id, kind: 'SUA_THONG_TIN', actorId: me.userId, content: 'Sửa giờ ước tính.' } });
      });
      return this.detail(me, id);
    }
    if (input.nguoiDuyetKetQuaId && input.nguoiDuyetKetQuaId === task.assigneeId) throw new BadRequestException('Người duyệt kết quả không được là người thực hiện.');
    if (input.nguoiDuyetKetQuaId) await this.assertPerson(input.nguoiDuyetKetQuaId, 'Người duyệt kết quả', true);
    const replaceMembers = input.phoiHop !== undefined || input.theoDoi !== undefined;
    const members = replaceMembers ? memberPlan(task.assigneeId, input.phoiHop ?? task.members.filter((member) => member.role === 'PHOI_HOP').map((member) => member.userId), input.theoDoi ?? task.members.filter((member) => member.role === 'THEO_DOI').map((member) => member.userId)) : [];
    for (const member of members) await this.assertPerson(member.userId, 'Người liên quan', false);
    if (input.lienKet) assertLinks(input.lienKet);
    if (input.danhMuc) {
      if (task.status !== 'CHO_NHAN' && task.status !== 'DA_NHAN') throw new BadRequestException('Chỉ thay danh mục kiểm khi việc còn chờ nhận hoặc đã nhận.');
      if (task.checks.some((item) => item.done || item.skipReason || item.skipped)) throw new BadRequestException('Danh mục kiểm đã có mục xong, không thay cả danh sách.');
    }
    const mode = input.cheDoTienDo ?? task.progressMode;
    const plannedScaled = input.khoiLuongPhaiLam === undefined ? this.decimalScaled(task.plannedQty) : this.parsePlannedQty(input.khoiLuongPhaiLam);
    const shouldCheckMode = input.cheDoTienDo !== undefined
      || (mode === 'KHOI_LUONG' && input.khoiLuongPhaiLam !== undefined)
      || (mode === 'DANH_MUC_KIEM' && input.danhMuc !== undefined)
      || (mode === 'THOI_GIAN' && input.ngayBatDau !== undefined);
    if (shouldCheckMode && isNewProgressMode(mode)) {
      const calendar = await this.progressCalendar();
      const startIso = input.ngayBatDau ? input.ngayBatDau.toISOString().slice(0, 10) : (task.startDate ? task.startDate.toISOString().slice(0, 10) : null);
      const countableChecks = input.danhMuc ? input.danhMuc.length : task.checks.filter((item) => !item.skipped).length;
      const children = mode === 'VIEC_CON_TY_TRONG'
        ? await this.prisma.workTask.findMany({ where: { parentId: id }, select: { status: true } })
        : [];
      this.assertMode(mode, {
        plannedScaled,
        countableChecks,
        validChildren: children.filter((child) => child.status !== 'HUY' && child.status !== 'TU_CHOI_NHAN').length,
        startDate: startIso,
        workingSpan: startIso ? inclusiveWorkingDays(startIso, vnDate(task.effectiveDueAt), calendar) : 0,
      });
    }
    await this.prisma.$transaction(async (tx) => {
      if (replaceMembers) {
        await tx.workTaskMember.deleteMany({ where: { taskId: id } });
        if (members.length) await tx.workTaskMember.createMany({ data: members.map((member) => ({ ...member, taskId: id })) });
      }
      if (input.lienKet) {
        await tx.workTaskLink.deleteMany({ where: { taskId: id } });
        if (input.lienKet.length) await tx.workTaskLink.createMany({ data: input.lienKet.map((link) => ({ taskId: id, objectType: link.loai, objectId: link.ma, label: link.nhan })) });
      }
      if (input.danhMuc) {
        await tx.workTaskCheckItem.deleteMany({ where: { taskId: id } });
        if (input.danhMuc.length) await tx.workTaskCheckItem.createMany({ data: input.danhMuc.map((item, index) => ({ taskId: id, sortOrder: index, content: item.noiDung, weight: item.tyTrong ?? 1 })) });
      }
      let progressPercent = task.progressPercent;
      if (mode === 'THEO_VIEC_CON') {
        const children = await tx.workTask.findMany({ where: { parentId: id }, select: { status: true } });
        progressPercent = childPercent(children);
      } else if (mode === 'THEO_DANH_MUC') {
        const items = input.danhMuc ? input.danhMuc.map(() => ({ done: false, skipReason: null })) : await tx.workTaskCheckItem.findMany({ where: { taskId: id }, select: { done: true, skipReason: true } });
        progressPercent = checklistPercent(items);
      } else if (isNewProgressMode(mode) && input.cheDoTienDo !== undefined) {
        const node = await this.loadProgressNode(tx, id);
        node.mode = mode;
        if (input.khoiLuongPhaiLam !== undefined) node.plannedQtyScaled = plannedScaled;
        if (input.ngayBatDau) node.startDate = input.ngayBatDau.toISOString().slice(0, 10);
        const calendar = await this.progressCalendar(tx);
        progressPercent = percentFromBp(effectiveOf(node, calendar, vnDate(new Date())).bp);
      }
      await tx.workTask.update({
        where: { id },
        data: {
          title: input.tieuDe ?? task.title,
          description: input.moTa === undefined ? task.description : input.moTa || null,
          priority: input.uuTien ?? task.priority,
          private: input.riengTu ?? task.private,
          progressMode: mode,
          progressPercent,
          plannedQty: input.khoiLuongPhaiLam === undefined ? undefined : plannedScaled == null ? null : scaledToText(plannedScaled),
          qtyUnit: input.donViKhoiLuong === undefined ? undefined : input.donViKhoiLuong,
          weightInParent: input.tyTrongViecCha,
          estimatedMinutes: input.gioUocTinhPhut === undefined ? undefined : input.gioUocTinhPhut,
          startDate: input.ngayBatDau,
          reviewerId: input.nguoiDuyetKetQuaId === undefined ? task.reviewerId : input.nguoiDuyetKetQuaId,
        },
      });
      const content = onlyHours ? 'Sửa giờ ước tính.' : 'Sửa thông tin việc.';
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'SUA_THONG_TIN', actorId: me.userId, content } });
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/nhan')
  async accept(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const task = await this.actorTask(me, id);
    if (task.assigneeId !== me.userId) throw new ForbiddenException('Chỉ người thực hiện mới nhận hoặc từ chối việc.');
    if (task.status !== 'CHO_NHAN') throw new ConflictException('Việc đã được nhận, không nhận lại được.');
    await this.change(id, 'CHO_NHAN', { status: 'DA_NHAN', acceptedAt: new Date() }, 'NHAN', me.userId, 'Nhận việc.');
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/tu-choi')
  async refuse(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const { lyDo } = parseInput(ReasonInput, body);
    if (task.assigneeId !== me.userId) throw new ForbiddenException('Chỉ người thực hiện mới nhận hoặc từ chối việc.');
    if (task.status !== 'CHO_NHAN') {
      const auto = task.status === 'DA_NHAN' && task.assignerId !== task.assigneeId && !task.events.some((event) => event.kind === 'NHAN');
      throw new ConflictException(auto ? 'Việc do quản lý giao đã được nhận, không từ chối được.' : 'Việc đã được nhận, không từ chối được.');
    }
    await this.change(id, 'CHO_NHAN', { status: 'TU_CHOI_NHAN' }, 'TU_CHOI', me.userId, lyDo);
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/bat-dau')
  async start(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const task = await this.actorTask(me, id);
    if (task.assigneeId !== me.userId) throw new ForbiddenException('Chỉ người thực hiện mới bắt đầu được việc.');
    if (task.status === 'TAM_DUNG') throw new ConflictException('Việc đang tạm dừng.');
    if (task.status !== 'DA_NHAN') throw new ConflictException('Chỉ bắt đầu được việc đã nhận.');
    await this.change(id, 'DA_NHAN', { status: 'DANG_LAM' }, 'BAT_DAU', me.userId, 'Bắt đầu làm.');
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/cap-nhat')
  async progress(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ProgressInput, body ?? {});
    this.assertAssignee(task, me);
    this.assertOpenWork(task);
    if (isNewProgressMode(task.progressMode)) throw new BadRequestException('Cách tính này báo bằng đường báo tiến độ.');
    if (task.progressMode === 'THEO_VIEC_CON' && input.phanTram !== undefined) throw new BadRequestException('Phần trăm đang tính theo việc con.');
    if (task.progressMode === 'THEO_DANH_MUC' && input.phanTram !== undefined) throw new BadRequestException('Phần trăm đang tính theo danh mục kiểm.');
    if (task.progressMode === 'NHAP_TAY' && input.phanTram === undefined) throw new BadRequestException('Phải nhập phần trăm.');
    const status = task.status === 'DA_NHAN' ? 'DANG_LAM' : task.status;
    await this.change(id, task.status, { status, progressPercent: input.phanTram ?? task.progressPercent }, 'CAP_NHAT', me.userId, input.noiDung || 'Cập nhật tiến độ.');
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/muc/:mucId')
  async tick(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('mucId') itemId: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(TickInput, body ?? {});
    this.assertAssignee(task, me);
    this.assertOpenWork(task);
    const item = task.checks.find((check) => check.id === itemId);
    if (!item) throw new NotFoundException('Không tìm thấy mục kiểm.');
    if (input.boQua && input.xong) throw new BadRequestException('Không vừa đánh dấu xong vừa bỏ qua.');
    if (input.boQua && !input.lyDo) throw new BadRequestException('Phải ghi lý do bỏ qua.');
    const done = input.boQua ? false : (input.xong ?? true);
    await this.prisma.$transaction(async (tx) => {
      await tx.workTaskCheckItem.update({
        where: { id: itemId },
        data: input.boQua
          ? { done: false, doneById: null, doneAt: null, skipReason: input.lyDo, skipped: true }
          : { done, doneById: done ? me.userId : null, doneAt: done ? new Date() : null, skipReason: done ? null : item.skipReason, skipped: done ? false : item.skipped },
      });
      const items = await tx.workTaskCheckItem.findMany({ where: { taskId: id }, select: { done: true, skipReason: true } });
      const status = task.status === 'DA_NHAN' ? 'DANG_LAM' : task.status;
      await this.mark(tx, id, task.status, { status, ...(task.progressMode === 'THEO_DANH_MUC' ? { progressPercent: checklistPercent(items) } : {}) });
      const content = input.boQua ? `Bỏ qua mục: ${item.content}` : done ? `Xong mục: ${item.content}` : `Bỏ đánh dấu: ${item.content}`;
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'CAP_NHAT', actorId: me.userId, content } });
      if (task.progressMode === 'DANH_MUC_KIEM') await this.syncEffectivePercent(tx, id);
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/binh-luan')
  async comment(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const { noiDung } = parseInput(CommentInput, body);
    await this.prisma.workTaskEvent.create({ data: { taskId: task.id, kind: 'BINH_LUAN', actorId: me.userId, content: noiDung } });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/gia-han')
  async extend(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ExtendInput, body);
    this.assertAssignee(task, me);
    this.assertOpenWork(task);
    if (task.extensions.length > 0) throw new ConflictException('Đang có đề nghị gia hạn chờ duyệt.');
    await this.prisma.$transaction(async (tx) => {
      if (task.assignerId === task.assigneeId) {
        await this.mark(tx, id, task.status, { effectiveDueAt: input.hanMoi.at, dueDateOnly: input.hanMoi.dateOnly, extensionCount: task.extensionCount + 1 });
        await tx.workTaskExtension.create({
          data: { taskId: id, requestedDueAt: input.hanMoi.at, requestedDateOnly: input.hanMoi.dateOnly, reason: input.lyDo, status: 'DA_DUYET', requestedById: me.userId, decidedById: me.userId, decidedAt: new Date() },
        });
        await tx.workTaskEvent.create({ data: { taskId: id, kind: 'DUYET_GIA_HAN', actorId: me.userId, content: input.lyDo, after: { han: input.hanMoi.at.toISOString() } } });
        return;
      }
      try {
        await tx.workTaskExtension.create({
          data: { taskId: id, requestedDueAt: input.hanMoi.at, requestedDateOnly: input.hanMoi.dateOnly, reason: input.lyDo, status: 'CHO_DUYET', requestedById: me.userId },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Đang có đề nghị gia hạn chờ duyệt.');
        throw error;
      }
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'XIN_GIA_HAN', actorId: me.userId, content: input.lyDo, after: { han: input.hanMoi.at.toISOString() } } });
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/duyet-gia-han')
  async decideExtension(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(DecideInput, body);
    if (task.assignerId !== me.userId) throw new ForbiddenException('Chỉ người giao mới duyệt gia hạn.');
    const pending = task.extensions[0];
    if (!pending) throw new ConflictException('Không có đề nghị gia hạn chờ duyệt.');
    await this.prisma.$transaction(async (tx) => {
      if (input.dongY) {
        await this.mark(tx, id, task.status, { effectiveDueAt: pending.requestedDueAt, dueDateOnly: pending.requestedDateOnly, extensionCount: task.extensionCount + 1 });
        await tx.workTaskExtension.update({ where: { id: pending.id }, data: { status: 'DA_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.lyDo || null } });
        await tx.workTaskEvent.create({ data: { taskId: id, kind: 'DUYET_GIA_HAN', actorId: me.userId, content: input.lyDo || pending.reason, after: { han: pending.requestedDueAt.toISOString() } } });
      } else {
        await tx.workTaskExtension.update({ where: { id: pending.id }, data: { status: 'KHONG_DUYET', decidedById: me.userId, decidedAt: new Date(), decisionNote: input.lyDo || null } });
        await tx.workTaskEvent.create({ data: { taskId: id, kind: 'KHONG_DUYET_GIA_HAN', actorId: me.userId, content: input.lyDo || null } });
      }
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/bao-xong')
  async report(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ReportInput, body ?? {});
    this.assertAssignee(task, me);
    this.assertOpenWork(task);
    const open = task.children.filter((child) => child.status !== 'HOAN_THANH' && child.status !== 'HUY');
    if (open.length > 0) throw new ConflictException(`Còn việc con chưa xong: ${open.map((child) => `${child.number} — ${child.title}`).join('; ')}.`);
    const skips = new Map((input.boQua ?? []).map((item) => [item.mucId, item.lyDo]));
    for (const key of skips.keys()) {
      if (!task.checks.some((item) => item.id === key)) throw new BadRequestException('Mục bỏ qua không thuộc việc này.');
    }
    for (const item of task.checks) {
      if (item.done || item.skipReason) continue;
      if (!skips.get(item.id)) throw new BadRequestException(`Mục "${item.content}" chưa xong. Hãy hoàn thành hoặc ghi lý do bỏ qua.`);
    }
    if (task.needsResultApproval && !input.ketQua) throw new BadRequestException('Việc cần duyệt kết quả thì phải ghi kết quả.');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const [itemId, reason] of skips) {
        await tx.workTaskCheckItem.updateMany({ where: { id: itemId, taskId: id, done: false }, data: { skipReason: reason, skipped: true } });
      }
      const data = task.needsResultApproval
        ? { status: 'CHO_DUYET_KET_QUA' as const, reportedDoneAt: now, resultText: input.ketQua ?? null, progressPercent: 100 }
        : { status: 'HOAN_THANH' as const, reportedDoneAt: now, approvedReportAt: now, completedAt: now, resultText: input.ketQua ?? null, progressPercent: 100 };
      await this.mark(tx, id, [...DOING], data);
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'BAO_XONG', actorId: me.userId, content: input.ketQua || 'Báo xong.', after: { trangThai: data.status } } });
      // M28-4: việc xử lý chính văn bản đến xong (không cần duyệt) → mục sổ DA_XU_LY.
      if (data.status === 'HOAN_THANH') await syncCorrespondenceOnTaskDone(tx, id, me.userId);
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/duyet-ket-qua')
  async approve(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ReviewInput, body);
    this.assertResultReviewer(task, me);
    if (task.status !== 'CHO_DUYET_KET_QUA' || !task.reportedDoneAt) throw new ConflictException('Việc không đang chờ duyệt kết quả.');
    const config = await giaoViecConfig(this.prisma);
    const lateDays = lateWorkingDays(task.reportedDoneAt, task.effectiveDueAt, config);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await this.mark(tx, id, 'CHO_DUYET_KET_QUA', { status: 'HOAN_THANH', completedAt: now, approvedReportAt: task.reportedDoneAt, progressPercent: 100 });
      await tx.workTaskReview.create({
        data: { taskId: id, reviewerId: me.userId, quality: input.chatLuong, lateDays, extensionCount: task.extensionCount, returnCount: task.returnCount, comment: input.nhanXet || null },
      });
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'DUYET_KET_QUA', actorId: me.userId, content: input.nhanXet || `Đánh giá ${input.chatLuong}/5.`, after: { chatLuong: input.chatLuong, soNgayTre: lateDays } } });
      // M28-4 (docs/61 mục 4.5): việc xử lý chính văn bản đến được duyệt xong → mục sổ DA_XU_LY.
      await syncCorrespondenceOnTaskDone(tx, id, me.userId);
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/tra-lai')
  async sendBack(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const { lyDo } = parseInput(ReasonInput, body);
    this.assertResultReviewer(task, me);
    if (task.status !== 'CHO_DUYET_KET_QUA') throw new ConflictException('Chỉ trả lại được việc đang chờ duyệt kết quả.');
    await this.change(id, 'CHO_DUYET_KET_QUA', { status: 'DANG_LAM', returnCount: task.returnCount + 1 }, 'TRA_LAI', me.userId, lyDo);
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/chuyen-nguoi')
  async transfer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(TransferInput, body);
    if (task.status === 'TAM_DUNG') throw new ConflictException('Việc đang tạm dừng. Hãy cho tiếp tục trước khi chuyển người.');
    if (!TRANSFERABLE.includes(task.status as (typeof TRANSFERABLE)[number])) throw new ConflictException('Không chuyển được người ở trạng thái này.');
    const manager = await this.isDirectManager(me.userId, task.assigneeId);
    if (task.assignerId !== me.userId && !manager) throw new ForbiddenException('Chỉ người giao hoặc quản lý trực tiếp của người thực hiện mới chuyển được người.');
    if (input.nguoiThucHienId === task.assigneeId) throw new BadRequestException('Người thực hiện mới phải khác người hiện tại.');
    if (task.extensions.length > 0) throw new ConflictException('Đang có đề nghị gia hạn chờ duyệt.');
    await this.assertPerson(input.nguoiThucHienId, 'Người thực hiện', true);
    // M30-5: cảnh báo quá tải người nhận mới như khi tạo việc.
    const overload = input.nguoiThucHienId === me.userId ? null : await taskAssignWarning(this.prisma, input.nguoiThucHienId, { existingTaskId: id });
    if (overload && input.xacNhanQuaTai !== true) throw new ConflictException({ message: OVERLOAD_MESSAGE, canhBao: overload, canXacNhanQuaTai: true });
    const assigner = task.assignerId === me.userId ? me : await this.userContext(task.assignerId);
    const config = await giaoViecConfig(this.prisma);
    await this.prisma.$transaction(async (tx) => {
      const reception = await this.reception(tx, assigner, input.nguoiThucHienId, task.projectId, config, task.needsResultApproval);
      const reviewerId = task.reviewerId === input.nguoiThucHienId ? null : task.reviewerId;
      await this.mark(tx, id, [...TRANSFERABLE], {
        assigneeId: input.nguoiThucHienId,
        status: reception.status,
        acceptedAt: reception.acceptedAt,
        needsResultApproval: task.assignerId === input.nguoiThucHienId ? false : reception.needsResultApproval,
        reviewerId,
      });
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'CHUYEN_NGUOI', actorId: me.userId, content: overload ? `Chuyển người thực hiện. ${OVERLOAD_EVENT_NOTE}` : 'Chuyển người thực hiện.', before: { nguoiThucHienId: task.assigneeId }, after: { nguoiThucHienId: input.nguoiThucHienId, trangThai: reception.status, ...(overload ? { quaTai: true } : {}) } } });
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/tam-dung')
  async pause(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const { lyDo } = parseInput(ReasonInput, body);
    if (task.assignerId !== me.userId) throw new ForbiddenException('Chỉ người giao mới tạm dừng việc.');
    if (!PAUSABLE.includes(task.status as (typeof PAUSABLE)[number])) throw new ConflictException('Chỉ tạm dừng được việc đang chờ nhận, đã nhận hoặc đang làm.');
    await this.change(id, task.status, { status: 'TAM_DUNG', statusBeforePause: task.status, pausedAt: new Date() }, 'TAM_DUNG', me.userId, lyDo);
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/tiep-tuc')
  async resume(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const task = await this.actorTask(me, id);
    if (task.assignerId !== me.userId) throw new ForbiddenException('Chỉ người giao mới cho việc tiếp tục.');
    if (task.status !== 'TAM_DUNG') throw new ConflictException('Việc không đang tạm dừng.');
    const config = await giaoViecConfig(this.prisma);
    const now = new Date();
    const pausedAt = task.pausedAt ?? now;
    const due = shiftDue(task.effectiveDueAt, task.dueDateOnly, pausedWorkingDays(pausedAt, now, config), config);
    const status = task.statusBeforePause && PAUSABLE.includes(task.statusBeforePause as (typeof PAUSABLE)[number]) ? task.statusBeforePause : 'DANG_LAM';
    await this.change(id, 'TAM_DUNG', { status, effectiveDueAt: due, pausedAt: null, statusBeforePause: null }, 'TIEP_TUC', me.userId, 'Cho tiếp tục.');
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const { lyDo } = parseInput(ReasonInput, body);
    if (task.assignerId !== me.userId) throw new ForbiddenException('Chỉ người giao mới hủy việc.');
    if (task.status === 'HUY' || task.status === 'HOAN_THANH') throw new ConflictException('Không hủy được việc đã kết thúc.');
    await this.prisma.$transaction(async (tx) => {
      await this.mark(tx, id, task.status, { status: 'HUY' });
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'HUY', actorId: me.userId, content: lyDo } });
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/bao-tien-do')
  async reportProgress(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ProgressReportInput, body ?? {});
    this.assertAssignee(task, me);
    this.assertOpenWork(task);
    if (!isNewProgressMode(task.progressMode)) throw new BadRequestException('Cách tính này cập nhật bằng đường cập nhật cũ.');
    const now = new Date();
    const expected = this.dayOrNull(input.ngayDuKienXong);
    await this.prisma.$transaction(async (tx) => {
      const node = await this.loadProgressNode(tx, id);
      const calendar = await this.progressCalendar(tx);
      const today = vnDate(now);
      let doneScaled: bigint | null = null;
      if (task.progressMode === 'KHOI_LUONG') {
        if (input.khoiLuongDaLam === undefined) throw new BadRequestException('Phải nhập khối lượng đã làm.');
        doneScaled = decimalToScaled(input.khoiLuongDaLam);
        if (doneScaled == null) throw new BadRequestException('Khối lượng phải là số không âm, tối đa 4 chữ số lẻ.');
        node.doneQtyScaled = doneScaled;
      }
      let snapshot: number | null;
      if (task.progressMode === 'TU_NHAP') {
        if (input.phanTramPhanVan === undefined) throw new BadRequestException('Phải nhập phần trăm phần vạn.');
        snapshot = input.phanTramPhanVan;
      } else {
        snapshot = computerPercentBp(node, calendar, today);
      }
      if (snapshot == null) throw new BadRequestException(this.modeBlockReason(node, calendar) ?? 'Chưa tính được tiến độ.');
      const status = task.status === 'DA_NHAN' ? 'DANG_LAM' : task.status;
      node.reportedPercentBp = snapshot;
      node.reportedAt = now;
      node.status = status;
      const effective = effectiveOf(node, calendar, today);
      await this.mark(tx, id, task.status, {
        status,
        progressPercent: percentFromBp(effective.bp),
        reportedPercentBp: snapshot,
        reportedAt: now,
        reportedExpectedOn: expected,
        reportedDoneQty: task.progressMode === 'KHOI_LUONG' && doneScaled != null ? scaledToText(doneScaled) : null,
      });
      await tx.workTaskProgressReport.create({
        data: {
          taskId: id,
          reportedById: me.userId,
          at: now,
          progressMode: task.progressMode,
          percentBp: snapshot,
          doneQty: doneScaled == null ? null : scaledToText(doneScaled),
          expectedOn: expected,
          note: input.ghiChu || null,
        },
      });
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'CAP_NHAT', actorId: me.userId, at: now, content: input.ghiChu || 'Cập nhật tiến độ.' } });
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Post('cong-viec/:id/cham-tien-do')
  async assessProgress(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const task = await this.actorTask(me, id);
    const input = parseInput(ProgressAssessInput, body ?? {});
    if (task.status === 'HUY' || task.status === 'TU_CHOI_NHAN') throw new ConflictException('Không chấm được việc đã hủy hoặc đã từ chối nhận.');
    if (task.assignerId === task.assigneeId) throw new ForbiddenException('Việc tự giao không có bước chấm.');
    if (task.assigneeId === me.userId) throw new ForbiddenException('Người thực hiện không chấm việc của mình.');
    if (me.userId !== task.assignerId && me.userId !== task.reviewerId) throw new ForbiddenException('Chỉ người giao hoặc người duyệt kết quả mới chấm tiến độ.');
    const now = new Date();
    const expected = this.dayOrNull(input.ngayDuKienXong);
    await this.prisma.$transaction(async (tx) => {
      if (input.baoCaoId) {
        const report = await tx.workTaskProgressReport.findFirst({ where: { id: input.baoCaoId, taskId: id }, select: { id: true } });
        if (!report) throw new BadRequestException('Báo cáo được chấm không thuộc việc này.');
      }
      const node = await this.loadProgressNode(tx, id);
      node.assessedPercentBp = input.phanTramPhanVan;
      node.assessedAt = now;
      const calendar = await this.progressCalendar(tx);
      const effective = effectiveOf(node, calendar, vnDate(now));
      await tx.workTaskProgressAssessment.create({
        data: {
          taskId: id,
          reportId: input.baoCaoId ?? null,
          assessedById: me.userId,
          at: now,
          percentBp: input.phanTramPhanVan,
          expectedOn: expected,
          comment: input.nhanXet || null,
        },
      });
      await tx.workTask.update({
        where: { id },
        data: {
          assessedPercentBp: input.phanTramPhanVan,
          assessedAt: now,
          assessedExpectedOn: expected,
          progressPercent: percentFromBp(effective.bp),
        },
      });
      await tx.workTaskEvent.create({ data: { taskId: id, kind: 'CAP_NHAT', actorId: me.userId, at: now, content: input.nhanXet || 'Người giao chấm tiến độ.' } });
      await this.refreshParent(tx, id);
    });
    return this.detail(me, id);
  }

  @Put('cong-viec/:id/bao-tien-do/:baoCaoId')
  rejectReportPut(@CurrentUser() me: UserContext) {
    this.rejectProgressEdit(me);
  }

  @Delete('cong-viec/:id/bao-tien-do/:baoCaoId')
  rejectReportDelete(@CurrentUser() me: UserContext) {
    this.rejectProgressEdit(me);
  }

  @Put('cong-viec/:id/cham-tien-do/:chamId')
  rejectAssessPut(@CurrentUser() me: UserContext) {
    this.rejectProgressEdit(me);
  }

  @Delete('cong-viec/:id/cham-tien-do/:chamId')
  rejectAssessDelete(@CurrentUser() me: UserContext) {
    this.rejectProgressEdit(me);
  }

  // ----------------------------------------------------------------

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireUse(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'GIAO_VIEC')) throw new ForbiddenException('Bạn không có quyền giao việc.');
  }

  private async assertPerson(id: string, label: string, mustBeActive: boolean): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { active: true, external: true } });
    if (!user || user.external || (mustBeActive && !user.active)) throw new BadRequestException(`${label} phải là người dùng nội bộ đang dùng được.`);
  }

  private async userContext(id: string): Promise<UserContext> {
    const user = await this.prisma.user.findUnique({ where: { id }, include: { roles: true, grants: true } });
    if (!user || !user.active || user.external) throw new BadRequestException('Không tìm thấy người giao.');
    return {
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      external: user.external,
      roles: await expandRoleScopes(this.prisma, user.roles), // M32-3: vai trò theo khu vực/đội
      grants: user.grants.map((grant) => ({ projectId: grant.projectId, permission: grant.permission })),
    };
  }

  private async isDirectManager(managerUserId: string, assigneeUserId: string): Promise<boolean> {
    const employee = await this.prisma.employee.findUnique({ where: { userId: assigneeUserId }, select: { manager: { select: { userId: true } } } });
    return employee?.manager?.userId === managerUserId;
  }

  private async reception(tx: Tx, assigner: UserContext, assigneeId: string, projectId: string | null, config: GiaoViecConfig, explicitApproval: boolean | undefined) {
    if (assigner.userId === assigneeId) return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval: false, note: 'Tự giao, đã nhận.' };
    let auto = false;
    if (config.tuNhanKhiQuanLyGiao) {
      const employee = await tx.employee.findUnique({ where: { userId: assigneeId }, select: { manager: { select: { userId: true } } } });
      if (employee?.manager?.userId === assigner.userId) auto = true;
      if (projectId && commandsProject(assigner, projectId)) auto = true;
    }
    const needsResultApproval = explicitApproval ?? true;
    if (auto) return { status: 'DA_NHAN' as const, acceptedAt: new Date(), needsResultApproval, note: 'Quản lý giao, việc được nhận ngay.' };
    return { status: 'CHO_NHAN' as const, acceptedAt: null, needsResultApproval, note: 'Giao việc.' };
  }

  private async parentForChild(tx: Tx, parentId: string, actorId: string) {
    const seen = new Set<string>();
    let current: string | null = parentId;
    let depth = 0;
    let projectId: string | null = null;
    let orgUnitId: string | null = null;
    while (current) {
      if (seen.has(current) || seen.size > 10) throw new BadRequestException('Việc cha tạo thành vòng.');
      seen.add(current);
      const row: { parentId: string | null; projectId: string | null; orgUnitId: string | null; assigneeId: string; status: string } | null = await tx.workTask.findUnique({
        where: { id: current },
        select: { parentId: true, projectId: true, orgUnitId: true, assigneeId: true, status: true },
      });
      if (!row) throw new NotFoundException('Không tìm thấy việc cha.');
      depth += 1;
      if (depth === 1) {
        if (row.assigneeId !== actorId) throw new ForbiddenException('Chỉ người thực hiện việc cha mới giao được việc con.');
        if (row.status === 'TAM_DUNG') throw new ConflictException('Việc cha đang tạm dừng.');
        if (row.status === 'HOAN_THANH' || row.status === 'HUY') throw new ConflictException('Không giao việc con cho việc đã kết thúc.');
        projectId = row.projectId;
        orgUnitId = row.orgUnitId;
      }
      current = row.parentId;
    }
    if (depth >= 3) throw new BadRequestException('Việc chỉ có tối đa 3 tầng.');
    return { projectId, orgUnitId };
  }

  private async nextSeq(tx: Tx): Promise<number> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cong-viec-m20'))`;
    await tx.$queryRaw`SELECT "seq" FROM "WorkTask" ORDER BY "seq" DESC LIMIT 1 FOR UPDATE`;
    const max = await tx.workTask.aggregate({ _max: { seq: true } });
    return (max._max.seq ?? 0) + 1;
  }

  private visibleWhere(me: UserContext, facts: AccessFacts): Prisma.WorkTaskWhereInput {
    return visibleTaskWhere(me, facts);
  }

  private async load(id: string): Promise<TaskRow | null> {
    if (!zUuid.safeParse(id).success) return null;
    return this.prisma.workTask.findUnique({ where: { id }, include: TASK_INCLUDE });
  }

  private async visible(me: UserContext, id: string): Promise<TaskRow> {
    const task = await this.load(id);
    if (!task) throw new NotFoundException('Không tìm thấy việc.');
    const facts = await accessFacts(this.prisma, me);
    if (!canSeeTask(accessRow(task), me, facts)) throw new NotFoundException('Không tìm thấy việc.');
    return task;
  }

  private async actorTask(me: UserContext, id: string): Promise<TaskRow> {
    this.requireUse(me);
    return this.visible(me, id);
  }

  private assertAssignee(task: TaskRow, me: UserContext): void {
    if (task.assigneeId !== me.userId) throw new ForbiddenException('Chỉ người thực hiện mới cập nhật việc này.');
  }

  private assertOpenWork(task: TaskRow): void {
    if (task.status === 'TAM_DUNG') throw new ConflictException('Việc đang tạm dừng.');
    if (task.status !== 'DA_NHAN' && task.status !== 'DANG_LAM') throw new ConflictException('Chỉ cập nhật được việc đã nhận hoặc đang làm.');
  }

  private assertResultReviewer(task: TaskRow, me: UserContext): void {
    if (task.assigneeId === me.userId) throw new ForbiddenException('Người thực hiện không tự duyệt kết quả và không tự đánh giá.');
    const approverId = task.reviewerId ?? task.assignerId;
    if (approverId !== me.userId) throw new ForbiddenException('Chỉ người được chỉ định mới duyệt kết quả.');
  }

  private async mark(tx: Tx, id: string, from: WorkTaskStatus | readonly WorkTaskStatus[], data: Prisma.WorkTaskUpdateManyMutationInput): Promise<void> {
    const status = typeof from === 'string' ? from : { in: [...from] };
    const changed = await tx.workTask.updateMany({ where: { id, status }, data });
    if (changed.count !== 1) throw new ConflictException('Việc vừa được người khác thay đổi. Hãy tải lại.');
  }

  private async change(id: string, from: WorkTaskStatus | readonly WorkTaskStatus[], data: Prisma.WorkTaskUpdateManyMutationInput, kind: Prisma.WorkTaskEventCreateInput['kind'], actorId: string, content: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.mark(tx, id, from, data);
      await tx.workTaskEvent.create({ data: { taskId: id, kind, actorId, content } });
    });
  }

  private async refreshParent(tx: Tx, childId: string, depth = 0): Promise<void> {
    if (depth >= 3) return;
    const child = await tx.workTask.findUnique({ where: { id: childId }, select: { parentId: true } });
    if (!child?.parentId) return;
    const parent = await tx.workTask.findUnique({ where: { id: child.parentId }, select: { id: true, progressMode: true, status: true } });
    if (!parent || parent.status === 'HOAN_THANH' || parent.status === 'HUY') return;
    if (parent.progressMode === 'THEO_VIEC_CON') {
      const children = await tx.workTask.findMany({ where: { parentId: parent.id }, select: { status: true } });
      await tx.workTask.update({ where: { id: parent.id }, data: { progressPercent: childPercent(children) } });
      return;
    }
    if (parent.progressMode === 'VIEC_CON_TY_TRONG') {
      await this.syncEffectivePercent(tx, parent.id);
      await this.refreshParent(tx, parent.id, depth + 1);
    }
  }

  private async syncEffectivePercent(tx: Tx, id: string): Promise<void> {
    const node = await this.loadProgressNode(tx, id);
    const calendar = await this.progressCalendar(tx);
    const effective = effectiveOf(node, calendar, vnDate(new Date()));
    await tx.workTask.update({ where: { id }, data: { progressPercent: percentFromBp(effective.bp) } });
  }

  private async progressCalendar(db: Tx | PrismaService = this.prisma): Promise<WorkCalendar> {
    const config = await giaoViecConfig(db);
    const holidays = await db.holiday.findMany({ select: { date: true } });
    const off = holidays.map((row) => row.date.toISOString().slice(0, 10));
    return { ngayLamViec: [...config.ngayLamViec], ngayNghi: [...new Set([...config.ngayNghi, ...off])] };
  }

  private async loadProgressNode(db: Tx | PrismaService, id: string): Promise<ProgressNode> {
    const row = await db.workTask.findUniqueOrThrow({ where: { id }, include: PROGRESS_TREE });
    return this.toProgressNode(row as ProgressRow);
  }

  private toProgressNode(row: ProgressRow): ProgressNode {
    return {
      mode: row.progressMode,
      status: row.status,
      progressPercent: row.progressPercent,
      plannedQtyScaled: this.decimalScaled(row.plannedQty),
      doneQtyScaled: this.decimalScaled(row.reportedDoneQty),
      weight: row.weightInParent,
      startDate: isoDay(row.startDate),
      dueDate: vnDate(row.effectiveDueAt),
      reportedDone: row.reportedDoneAt != null || row.status === 'CHO_DUYET_KET_QUA' || row.status === 'HOAN_THANH',
      reportedPercentBp: row.reportedPercentBp,
      reportedAt: row.reportedAt,
      assessedPercentBp: row.assessedPercentBp,
      assessedAt: row.assessedAt,
      reportedExpectedOn: isoDay(row.reportedExpectedOn),
      assessedExpectedOn: isoDay(row.assessedExpectedOn),
      checks: row.checks.map((item) => ({ weight: item.weight, done: item.done, skipped: item.skipped, hasSkipReason: Boolean(item.skipReason) })),
      children: (row.children ?? []).map((child) => this.toProgressNode(child)),
    };
  }

  private decimalScaled(value: Prisma.Decimal | null): bigint | null {
    if (value == null) return null;
    return decimalToScaled(value.toFixed(4));
  }

  private parsePlannedQty(text: string | null | undefined): bigint | null {
    if (text == null) return null;
    const scaled = decimalToScaled(text);
    if (scaled == null || scaled <= 0n) throw new BadRequestException('Khối lượng phải làm phải lớn hơn 0.');
    return scaled;
  }

  private assertMode(mode: string, facts: ModeFacts): void {
    const reason = rejectProgressMode(mode, facts);
    if (reason) throw new BadRequestException(reason);
  }

  private dayOrNull(value: string | null | undefined): Date | null {
    if (value == null) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Ngày không tồn tại.');
    return date;
  }

  private rejectProgressEdit(me: UserContext): never {
    this.requireUse(me);
    throw new BadRequestException(progressAppendOnlyMessage());
  }

  private modeBlockReason(node: ProgressNode, calendar: WorkCalendar): string | null {
    return rejectProgressMode(node.mode, {
      plannedScaled: node.plannedQtyScaled,
      countableChecks: node.checks.filter((item) => !item.skipped).length,
      validChildren: node.children.filter((child) => child.status !== 'HUY' && child.status !== 'TU_CHOI_NHAN').length,
      startDate: node.startDate,
      workingSpan: node.startDate && node.dueDate ? inclusiveWorkingDays(node.startDate, node.dueDate, calendar) : 0,
    });
  }

  private async detail(me: UserContext, id: string) {
    const task = await this.visible(me, id);
    const ids = [task.assignerId, task.assigneeId, ...task.events.map((event) => event.actorId).filter((actorId): actorId is string => Boolean(actorId))];
    const users = await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, fullName: true } });
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    const person = (userId: string) => ({ id: userId, hoTen: names.get(userId) ?? '' });
    const pending = task.extensions[0] ?? null;
    const links = await Promise.all(task.links.map((link) => presentLink(this.prisma, me, link)));
    const [reports, assessments, node, calendar] = await Promise.all([
      this.prisma.workTaskProgressReport.findMany({ where: { taskId: task.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
      this.prisma.workTaskProgressAssessment.findMany({ where: { taskId: task.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
      this.loadProgressNode(this.prisma, task.id),
      this.progressCalendar(),
    ]);
    const today = vnDate(new Date());
    const computer = computerPercentBp(node, calendar, today);
    const effective = effectiveOf(node, calendar, today);
    const expectedOn = inForceExpectedOn(node);
    const latestReport = reports.at(-1) ?? null;
    const latestAssess = assessments.at(-1) ?? null;
    return {
      id: task.id,
      so: task.number,
      tieuDe: task.title,
      moTa: task.description,
      trangThai: task.status,
      uuTien: task.priority,
      nguoiGiao: person(task.assignerId),
      nguoiThucHien: person(task.assigneeId),
      duAnId: task.projectId,
      donViId: task.orgUnitId,
      viecChaId: task.parentId,
      hanGoc: task.originalDueAt,
      hanHieuLuc: task.effectiveDueAt,
      hanChiNgay: task.dueDateOnly,
      canDuyetKetQua: task.needsResultApproval,
      riengTu: task.private,
      phanTram: task.progressPercent,
      cheDoTienDo: task.progressMode,
      khoiLuongPhaiLam: qtyText(task.plannedQty),
      donViKhoiLuong: task.qtyUnit,
      tyTrongViecCha: task.weightInParent,
      ngayBatDau: isoDay(task.startDate),
      gioUocTinhPhut: task.estimatedMinutes,
      tienDo: {
        cachTinh: task.progressMode,
        phanTramMayTinh: computer,
        phanTramHieuLuc: effective.bp,
        nguon: effective.source,
        duKienTre: isForecastLate(expectedOn, task.effectiveDueAt),
        ngayDuKienXong: expectedOn,
        cach: modeChoiceList({
          plannedScaled: node.plannedQtyScaled,
          countableChecks: node.checks.filter((item) => !item.skipped).length,
          validChildren: node.children.filter((child) => child.status !== 'HUY' && child.status !== 'TU_CHOI_NHAN').length,
          startDate: node.startDate,
          workingSpan: node.startDate && node.dueDate ? inclusiveWorkingDays(node.startDate, node.dueDate, calendar) : 0,
        }),
        bao: latestReport ? { id: latestReport.id, phanTramPhanVan: latestReport.percentBp, luc: latestReport.at, ngayDuKienXong: isoDay(latestReport.expectedOn), ghiChu: latestReport.note, khoiLuongDaLam: qtyText(latestReport.doneQty) } : null,
        cham: latestAssess ? { id: latestAssess.id, baoCaoId: latestAssess.reportId, phanTramPhanVan: latestAssess.percentBp, luc: latestAssess.at, ngayDuKienXong: isoDay(latestAssess.expectedOn), nhanXet: latestAssess.comment } : null,
        lichSuBao: reports.map((row) => ({ id: row.id, phanTramPhanVan: row.percentBp, luc: row.at, ngayDuKienXong: isoDay(row.expectedOn), ghiChu: row.note, khoiLuongDaLam: qtyText(row.doneQty), cachTinh: row.progressMode })),
        lichSuCham: assessments.map((row) => ({ id: row.id, baoCaoId: row.reportId, phanTramPhanVan: row.percentBp, luc: row.at, ngayDuKienXong: isoDay(row.expectedOn), nhanXet: row.comment })),
      },
      lucNhan: task.acceptedAt,
      lucBaoXong: task.reportedDoneAt,
      lucHoanThanh: task.completedAt,
      lucBaoXongDuocDuyet: task.approvedReportAt,
      tuHoanThanh: task.autoCompleted,
      soLanGiaHan: task.extensionCount,
      soLanTraLai: task.returnCount,
      nguon: task.source,
      aiDeXuatId: task.aiProposalId,
      nguoiDuyetKetQuaId: task.reviewerId,
      ketQua: task.resultText,
      danhMuc: task.checks.map((item) => ({ id: item.id, thuTu: item.sortOrder, noiDung: item.content, xong: item.done, lyDoBoQua: item.skipReason, tyTrong: item.weight, boQua: item.skipped })),
      viecCon: task.children.map((child) => ({ id: child.id, so: child.number, tieuDe: child.title, trangThai: child.status, phanTram: child.progressPercent })),
      lienKet: links,
      suKien: task.events.map((event) => ({ id: event.id, loai: event.kind, nguoiId: event.actorId, luc: event.at, noiDung: event.content })),
      danhGia: task.review ? { chatLuong: task.review.quality, soNgayTre: task.review.lateDays, soLanGiaHan: task.review.extensionCount, soLanTraLai: task.review.returnCount, nhanXet: task.review.comment, nguoiDanhGiaId: task.review.reviewerId } : null,
      giaHanCho: pending ? { id: pending.id, hanMoi: pending.requestedDueAt, lyDo: pending.reason } : null,
      lienQuan: isRelated(accessRow(task), me.userId),
    };
  }
}
