// M23-5 (docs/56 mục 3.5, 3.8, 4.5, 4.8, 4.9; kiểm thử M23 số 7, 9, 10, 14): sự cố, tai nạn, suýt xảy ra — API.
// - Báo nhanh (SU_CO_BAO): chỉ cần khóa đồng bộ, loại, mô tả một dòng; ảnh là Attachment "SafetyEvent". Gửi lại cùng khóa không tạo trùng.
//   Ẩn tên người báo khi cấu hình `anToan.choPhepAnTenNguoiBao` bật: máy chủ trả reporterId = null cho người không có SU_CO_XU_LY.
// - TAI_NAN_LAO_DONG hoặc mức từ `anToan.mucSuCoBaoNgay` → thông báo ngay (ReminderNotification, kênh trong ứng dụng) tới người phụ trách
//   an toàn (KeyPersonnel PHU_TRACH_AN_TOAN còn hiệu lực, cán bộ an toàn của dự án), chỉ huy trưởng, giám đốc dự án, ban giám đốc.
//   Nội dung không có mô tả hay chi tiết thương tích (PL-17).
// - Sự cố gắn giấy phép làm việc đang cấp → giấy phép TAM_DUNG (pausePermit của M23-3b).
// - Tiếp nhận – điều tra – kết luận – đóng (SU_CO_XU_LY). Phân loại theo quy định và nghĩa vụ báo cáo đọc tham số PL-69 (trống thì không
//   có, không tính hạn — CHUA-DOI-CHIEU). Không đóng được khi cần điều tra mà chưa có kết luận đã duyệt, còn nghĩa vụ chưa làm, còn hành
//   động khắc phục mở — trừ khi người có SU_CO_XU_LY đóng kèm lý do (ghi vết). Đây là luồng nội bộ.
// - Hành động khắc phục tại hiện trường = tồn tại (SiteIssue sourceType SU_CO_AN_TOAN); việc không ở hiện trường = việc M20 gắn liên kết
//   loại SU_CO_AN_TOAN (lập ở màn hình giao việc; ở đây chỉ đọc để xét điều kiện đóng).
// - Lệnh dừng thi công từ sự cố: StopWorkOrder.safetyEventId; luật cho thi công lại giữ nguyên M2 (src/diary/stop-orders.controller.ts).
// - Chi tiết nhạy cảm (SafetyEventSensitive) chỉ người có SU_CO_NHAY_CAM_XEM đọc/ghi, mỗi lần ghi AccessLog nhóm SU_CO_AN_TOAN; không có ở
//   API nào khác, không có công cụ trợ lý M22 nào đọc bảng này (PL-17).
// - Gợi ý sự việc an toàn cho nhật ký M2 cùng ngày (người lập nhật ký chấp nhận mới vào; không tự ghi).
// - Quan sát từ nguồn ngoài (SafetyObservation): CHO_XAC_NHAN không vào chỉ số, không sinh tồn tại; xác nhận mới sinh; BAO_SAI giữ lại.
// - M23-5b (docs/56 mục 4.5, 4.8; kiểm thử M23 số 13): tài khoản ngoài. Thầu phụ (SU_CO_BAO, @ExternalAllowed THAU_PHU) báo nhanh sự cố,
//   suýt xảy ra của dự án mình (chỉ các trường báo nhanh; đối tác tự gắn là đối tác của tài khoản) và xem sự cố mình báo hoặc gắn đối tác
//   mình. Tư vấn giám sát xem sự cố của dự án khi ExternalAccessSetting.supervisorSafety bật (mặc định tắt). Cả hai chỉ nhận bản rút gọn
//   (externalOut): không người liên quan, lời khai, điều tra, nghĩa vụ, ghi chú; tên người báo luôn ẩn (trừ chính người báo) — PL-17.
//   Lọc dòng ở src/access/external-access.ts (safetyEventCondition).
// Mọi truy vấn dữ liệu dự án đi qua lớp lọc phạm vi (forUser).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { ExternalAllowed, externalGateOpen } from '../access/external-access.js';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { lockEvidence } from '../attachments/field-evidence.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { numberOf as issueNumberOf } from '../fieldwork/fieldwork-calc.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import type { SafetyEvent, SafetyEventAction, SafetyEventNote, SafetyEventObligation, SafetyEventPerson, SafetyObservation } from '../generated/prisma/client.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { EVENT_SEVERITIES, keyPersonActiveOn, NO_REGULATION_TEXT, PL69_CODE, ruleParamsEntered, safetyConfig } from './safety-config.js';
import {
  closeProblems, defaultInvestigationRequired, diarySeverityOf, EVENT_KIND_LABELS, EVENT_KINDS, EVENT_SEVERITY_LABELS, needsUrgentNotice, numberOfEvent,
  obligationsFor, observationPrecision, regulatoryClasses, RESTRICTED_INJURY_TEXT, urgentNoticeText, type EventKind, type EventSeverity,
} from './safety-event-calc.js';
import { pausePermit, pausePermitsForStopOrders } from './safety-permit-jobs.js';

export const EVENT_PHOTO = 'SafetyEvent';
/** Nhóm nhật ký truy cập của chi tiết nhạy cảm sự cố (src/access/sensitive-routes.ts). */
export const SENSITIVE_EVENT_CATEGORY = 'SU_CO_AN_TOAN' as const;
/** Loại liên kết việc M20 trỏ tới sự cố (src/work/work-links.ts). */
export const EVENT_TASK_LINK = 'SU_CO_AN_TOAN';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const zLatLng = z.string().trim().regex(/^-?\d{1,3}(\.\d{1,7})?$/, 'Tọa độ không hợp lệ.');

const Optional = {
  mucDo: z.enum(EVENT_SEVERITIES).optional(),
  thoiDiemXayRa: z.coerce.date({ message: 'Thời điểm xảy ra không hợp lệ.' }).optional(),
  viTri: zText(300),
  viDo: zLatLng.nullable().optional(),
  kinhDo: zLatLng.nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
  toDoiId: zUuid.nullable().optional(),
  doiTacId: zUuid.nullable().optional(),
  mayId: zUuid.nullable().optional(),
  thietBiId: zUuid.nullable().optional(),
  giayPhepId: zUuid.nullable().optional(),
  phanTichId: zUuid.nullable().optional(),
};
const EventCreate = z.object({
  khoaDongBo: z.string().min(8).max(100),
  loai: z.enum(EVENT_KINDS),
  moTa: z.string().trim().min(1, 'Ghi một dòng mô tả sự việc.').max(2000),
  anTen: z.boolean().optional(),
  ...Optional,
}).strict();
/** M23-5b: tài khoản ngoài (thầu phụ) chỉ gửi các trường báo nhanh; tham chiếu nội bộ (hạng mục, giấy phép, máy…) do người phụ trách bổ sung. */
const ExternalEventCreate = z.object({
  khoaDongBo: z.string().min(8).max(100),
  loai: z.enum(EVENT_KINDS),
  moTa: z.string().trim().min(1, 'Ghi một dòng mô tả sự việc.').max(2000),
  anTen: z.boolean().optional(),
  mucDo: Optional.mucDo,
  thoiDiemXayRa: Optional.thoiDiemXayRa,
  viTri: Optional.viTri,
  viDo: Optional.viDo,
  kinhDo: Optional.kinhDo,
}).strict();
const EventUpdate = z.object({ loai: z.enum(EVENT_KINDS).optional(), moTa: z.string().trim().min(1).max(2000).optional(), ...Optional }).strict();

const PersonInput = z.object({
  congNhanId: zUuid.optional(),
  nhanVienId: zUuid.optional(),
  nguoiDungId: zUuid.optional(),
  hoTenNguoiNgoai: z.string().trim().min(1).max(200).optional(),
  donViNguoiNgoai: z.string().trim().min(1).max(200).optional(),
  vaiTro: z.enum(['NGUOI_BI_NAN', 'NGUOI_CHUNG_KIEN', 'NGUOI_SO_CUU', 'KHAC']),
  loiKhai: zText(5000),
}).strict()
  .refine((v) => [v.congNhanId, v.nhanVienId, v.nguoiDungId, v.hoTenNguoiNgoai].filter(Boolean).length === 1, { message: 'Người liên quan phải là đúng một trong: công nhân, nhân viên, người dùng, người ngoài (họ tên).', path: ['congNhanId'] })
  .refine((v) => !v.donViNguoiNgoai || Boolean(v.hoTenNguoiNgoai), { message: 'Đơn vị chỉ ghi cho người ngoài.', path: ['donViNguoiNgoai'] });
const SensitiveInput = z.object({
  thuongTich: zText(5000),
  noiDieuTri: zText(500),
  soNgayNghi: z.number().int().min(0).max(3650).nullable().optional(),
  ghiChu: zText(5000),
}).strict();
const ReceiveInput = z.object({ phanLoai: zText(100), canDieuTra: z.boolean().optional(), ghiChu: zText(2000) }).strict();
const InvestigationInput = z.object({
  toDieuTraIds: z.array(zUuid).max(30).optional(),
  toDieuTraTen: zText(1000),
  tuNgay: zDate.nullable().optional(),
  denNgay: zDate.nullable().optional(),
  dienBien: zText(10000),
  nguyenNhanTrucTiep: zText(5000),
  nguyenNhanGoc: z.array(z.string().trim().min(1).max(1000)).max(5, 'Nguyên nhân gốc tối đa 5 tầng "vì sao".').optional(),
  yeuToGopPhan: z.array(z.enum(['CON_NGUOI', 'THIET_BI', 'BIEN_PHAP', 'MOI_TRUONG', 'QUAN_LY'])).max(5).optional(),
  ketLuan: zText(10000),
}).strict().refine((v) => !v.tuNgay || !v.denNgay || v.tuNgay <= v.denNgay, { message: 'Từ ngày phải trước hoặc bằng đến ngày.', path: ['denNgay'] });
const ReasonInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do.').max(2000) }).strict();
const ActionInput = z.object({
  tieuDe: z.string().trim().min(1, 'Cần ghi việc khắc phục.').max(300),
  moTa: zText(2000),
  viTri: zText(300),
  loai: z.enum(['AN_TOAN', 'MOI_TRUONG', 'KHAC']).optional(),
  mucDo: z.enum(['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG']),
  hanSua: zDate,
  nguoiChiuTrachNhiem: z.string().trim().min(1, 'Cần ghi người hoặc đơn vị chịu trách nhiệm.').max(200),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
}).strict();
const DoneInput = z.object({ ghiChu: zText(2000) }).strict();
const StopInput = z.object({ hangMucId: zUuid.nullable().optional(), lyDo: zText(2000), dieuKienThiCongLai: zText(2000) }).strict();
const CloseInput = z.object({ ghiChu: zText(2000), lyDoDongKhiConViec: zText(2000) }).strict();
const NoteInput = z.object({ noiDung: z.string().trim().min(1).max(5000) }).strict();
const ObservationCreate = z.object({
  nguon: z.enum(['CAMERA', 'KHAC']),
  khoaNguon: zText(200),
  loai: z.string().trim().min(1).max(100),
  thoiDiem: z.coerce.date(),
  viTri: zText(300),
  camera: zText(200),
  doTinCayPhanVan: z.number().int().min(0).max(10000).nullable().optional(),
  anhId: zUuid.nullable().optional(),
  ghiChu: zText(2000),
}).strict();
const ObservationConfirm = z.object({
  ketQua: z.enum(['TAO_TON_TAI', 'SU_CO_SUYT_XAY_RA', 'CHI_GHI_NHAN', 'CO_CHAY']),
  ghiChu: zText(2000),
  tonTai: ActionInput.optional(),
}).strict().refine((v) => v.ketQua !== 'TAO_TON_TAI' || Boolean(v.tonTai), { message: 'Tạo tồn tại thì phải ghi nội dung tồn tại.', path: ['tonTai'] });

type EventRow = SafetyEvent & { persons: SafetyEventPerson[]; obligations: SafetyEventObligation[]; actions: SafetyEventAction[]; notes: SafetyEventNote[] };
const WITH_ALL = {
  persons: { orderBy: { createdAt: 'asc' } },
  obligations: { orderBy: { createdAt: 'asc' } },
  actions: { orderBy: { createdAt: 'asc' } },
  notes: { orderBy: { createdAt: 'asc' } },
} as const;
const OPEN_STATUSES = ['MOI', 'DA_TIEP_NHAN', 'DANG_DIEU_TRA', 'CHO_DUYET_KET_LUAN'] as const;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

function vnDay(at: Date = new Date()): Date {
  return new Date(`${new Date(at.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}
function uniqueViolation(error: unknown): boolean {
  return error instanceof Error && /Unique constraint/i.test(error.message);
}

@Controller()
export class SafetyEventsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rules: LegalRulesService,
    private readonly accessLog: AccessLogService,
  ) {}

  // ---------------------------------------------------------------- Báo, xem

  @ExternalAllowed('THAU_PHU', 'TU_VAN_GIAM_SAT')
  @Get('du-an/:projectId/an-toan/su-co')
  async list(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string, @Query('loai') kind?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    if (me.external) this.externalGate(me, projectId);
    else requirePermission(me, 'AN_TOAN_XEM', projectId);
    const rows = await scoped.safetyEvent.findMany({
      where: {
        projectId,
        ...(['MOI', 'DA_TIEP_NHAN', 'DANG_DIEU_TRA', 'CHO_DUYET_KET_LUAN', 'DONG', 'HUY'].includes(status ?? '') ? { status: status as SafetyEvent['status'] } : {}),
        ...(EVENT_KINDS.includes(kind as EventKind) ? { kind: kind as EventKind } : {}),
      },
      include: WITH_ALL,
      orderBy: { seq: 'desc' },
      take: 1000,
    });
    return rows.map((r) => (me.external ? this.externalOut(r, me) : this.headerOut(r, me)));
  }

  @ExternalAllowed('THAU_PHU', 'TU_VAN_GIAM_SAT')
  @Get('an-toan/su-co/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const r = await this.eventOr404(scoped, id);
    if (me.external) {
      this.externalGate(me, r.projectId);
      return this.externalOut(r, me);
    }
    if (!can(me, 'AN_TOAN_XEM', r.projectId) && r.reporterId !== me.userId) throw new ForbiddenException('Bạn không có quyền xem sự cố này.');
    return this.view(scoped, r, me);
  }

  /** Báo nhanh: loại, mô tả một dòng, ảnh (tải lên sau, entityType "SafetyEvent"). Còn lại người phụ trách bổ sung. */
  @ExternalAllowed('THAU_PHU')
  @Post('du-an/:projectId/an-toan/su-co')
  async create(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'SU_CO_BAO', projectId);
    if (me.external) this.externalGate(me, projectId, true);
    const input: z.infer<typeof EventCreate> = me.external ? parseInput(ExternalEventCreate, body) : parseInput(EventCreate, body);
    const resent = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
    if (resent) return resent;
    const config = await safetyConfig(this.prisma);
    if (input.anTen && !config.choPhepAnTenNguoiBao) throw new BadRequestException('Cấu hình an toàn không cho phép báo ẩn tên.');
    // Thầu phụ: sự cố tự gắn đối tác của tài khoản (để thầu phụ xem lại được và người phụ trách biết đơn vị).
    const refs = { ...(await this.refData(scoped, projectId, input)), ...(me.external ? { partnerId: me.partnerId ?? null } : {}) };
    const severity: EventSeverity = input.mucDo ?? 'NHE';
    const occurredAt = input.thoiDiemXayRa ?? new Date();
    if (occurredAt.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException('Thời điểm xảy ra không được ở tương lai.');
    let row: EventRow;
    try {
      row = await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
        // Số tiếp theo đếm trên MỌI sự cố của dự án (truy vấn thuần: lọc dòng của tài khoản ngoài không được làm lệch số).
        const [{ m }] = await tx.$queryRaw<{ m: number | null }[]>`SELECT MAX("seq") AS m FROM "SafetyEvent" WHERE "projectId" = ${projectId}::uuid`;
        const seq = (m ?? 0) + 1;
        const r = await tx.safetyEvent.create({
          data: {
            projectId, seq, number: numberOfEvent(seq), kind: input.loai, severity, occurredAt, description: input.moTa, reporterId: me.userId,
            hideReporter: Boolean(input.anTen), syncKey: input.khoaDongBo, ...refs,
          },
          include: WITH_ALL,
        });
        await writeAudit(tx, { entityType: 'SafetyEvent', entityId: r.id, action: 'BAO', projectId, userId: me.userId, after: { ...r, reporterId: r.hideReporter ? null : r.reporterId } });
        if (r.permitId) await pausePermit(tx, { id: r.permitId, projectId }, `Có sự cố ${r.number} gắn giấy phép (docs/56 mục 4.3).`, me.userId);
        if (needsUrgentNotice(config, r.kind, r.severity)) await this.notifyUrgent(tx, r);
        return r;
      });
    } catch (error) {
      if (uniqueViolation(error)) {
        const again = await this.findBySyncKey(scoped, me, projectId, input.khoaDongBo);
        if (again) return again;
        throw new ConflictException('Số sự cố vừa được cấp cho người khác, hãy gửi lại.');
      }
      throw error;
    }
    if (me.external) return this.externalOut(await this.eventOr404(scoped, row.id), me);
    return this.view(scoped, await this.eventOr404(scoped, row.id), me);
  }

  /** Người phụ trách bổ sung thông tin (chưa đóng, chưa hủy). Tăng mức lên ngưỡng báo ngay thì báo ngay (một lần). */
  @Put('an-toan/su-co/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const before = await this.openEvent(scoped, me, id);
    const input = parseInput(EventUpdate, body);
    const refs = await this.refData(scoped, before.projectId, input);
    const config = await safetyConfig(this.prisma);
    await scoped.$transaction(async (tx) => {
      const r = await tx.safetyEvent.update({
        where: { id },
        data: {
          ...refs,
          ...(input.loai ? { kind: input.loai } : {}),
          ...(input.moTa ? { description: input.moTa } : {}),
          ...(input.mucDo ? { severity: input.mucDo } : {}),
          ...(input.thoiDiemXayRa ? { occurredAt: input.thoiDiemXayRa } : {}),
        },
        include: WITH_ALL,
      });
      await writeAudit(tx, { entityType: 'SafetyEvent', entityId: id, action: 'SUA', projectId: r.projectId, userId: me.userId, before: this.auditSafe(before), after: this.auditSafe(r) });
      if (r.permitId && r.permitId !== before.permitId) await pausePermit(tx, { id: r.permitId, projectId: r.projectId }, `Có sự cố ${r.number} gắn giấy phép (docs/56 mục 4.3).`, me.userId);
      if (!r.urgentNotifiedAt && needsUrgentNotice(config, r.kind, r.severity)) await this.notifyUrgent(tx, r);
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Người liên quan, chi tiết nhạy cảm (PL-17)

  @Post('an-toan/su-co/:id/nguoi-lien-quan')
  async addPerson(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.openEvent(scoped, me, id);
    const input = parseInput(PersonInput, body);
    if (input.congNhanId && !(await this.prisma.worker.findUnique({ where: { id: input.congNhanId }, select: { id: true } }))) throw new BadRequestException('Công nhân không tồn tại.');
    if (input.nhanVienId && !(await this.prisma.employee.findUnique({ where: { id: input.nhanVienId }, select: { id: true } }))) throw new BadRequestException('Nhân viên không tồn tại.');
    if (input.nguoiDungId && !(await this.prisma.user.findUnique({ where: { id: input.nguoiDungId }, select: { id: true } }))) throw new BadRequestException('Người dùng không tồn tại.');
    await scoped.$transaction(async (tx) => {
      const p = await tx.safetyEventPerson.create({
        data: {
          projectId: ev.projectId, eventId: id, workerId: input.congNhanId ?? null, employeeId: input.nhanVienId ?? null, userId: input.nguoiDungId ?? null,
          outsiderName: input.hoTenNguoiNgoai ?? null, outsiderOrg: input.donViNguoiNgoai ?? null, role: input.vaiTro, statement: input.loiKhai || null,
        },
      });
      await writeAudit(tx, { entityType: 'SafetyEventPerson', entityId: p.id, action: 'TAO', projectId: ev.projectId, userId: me.userId, after: p });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  /** Đọc chi tiết nhạy cảm của sự cố: chỉ SU_CO_NHAY_CAM_XEM; mỗi lần đọc ghi nhật ký truy cập. */
  @Get('an-toan/su-co/:id/nhay-cam')
  async sensitive(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_NHAY_CAM_XEM', ev.projectId);
    const rows = await scoped.safetyEventSensitive.findMany({ where: { eventId: id } });
    await this.logSensitive(me, ev, 'XEM_NHAY_CAM', `/api/an-toan/su-co/${id}/nhay-cam`, rows.length);
    return rows.map((s) => ({ nguoiLienQuanId: s.personId, thuongTich: s.injury, noiDieuTri: s.treatmentPlace, soNgayNghi: s.daysOff, ghiChu: s.note, capNhatLuc: s.updatedAt }));
  }

  @Put('an-toan/su-co/nguoi-lien-quan/:personId/nhay-cam')
  async putSensitive(@CurrentUser() me: UserContext, @Param('personId') personId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const person = zUuid.safeParse(personId).success ? await scoped.safetyEventPerson.findUnique({ where: { id: personId } }) : null;
    if (!person) throw new NotFoundException('Không tìm thấy người liên quan.');
    requirePermission(me, 'SU_CO_NHAY_CAM_XEM', person.projectId);
    const ev = await this.eventOr404(scoped, person.eventId);
    if (ev.status === 'DONG' || ev.status === 'HUY') throw new ConflictException('Sự cố đã đóng hoặc đã hủy không sửa được; bổ sung bằng ghi chú.');
    const input = parseInput(SensitiveInput, body);
    const data = {
      ...(input.thuongTich !== undefined ? { injury: input.thuongTich || null } : {}),
      ...(input.noiDieuTri !== undefined ? { treatmentPlace: input.noiDieuTri || null } : {}),
      ...(input.soNgayNghi !== undefined ? { daysOff: input.soNgayNghi } : {}),
      ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
      updatedById: me.userId,
    };
    await scoped.$transaction(async (tx) => {
      const s = await tx.safetyEventSensitive.upsert({ where: { personId }, create: { projectId: person.projectId, eventId: person.eventId, personId, ...data }, update: data });
      // Vết thao tác không chép nội dung nhạy cảm (chỉ ghi trường nào đổi).
      await writeAudit(tx, { entityType: 'SafetyEventSensitive', entityId: s.id, action: 'SUA', projectId: person.projectId, userId: me.userId, after: { truongDaDoi: Object.keys(data).filter((k) => k !== 'updatedById') } });
    });
    await this.logSensitive(me, ev, 'XEM_NHAY_CAM', `/api/an-toan/su-co/nguoi-lien-quan/${personId}/nhay-cam`, 1, 'GHI');
    return { ok: true };
  }

  // ---------------------------------------------------------------- Tiếp nhận, điều tra

  @Post('an-toan/su-co/:id/tiep-nhan')
  async receive(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    if (ev.status !== 'MOI') throw new ConflictException('Chỉ tiếp nhận được sự cố mới báo.');
    const input = parseInput(ReceiveInput, body);
    const params = await this.pl69Params(ev.projectId);
    const classes = regulatoryClasses(params);
    if (input.phanLoai && !classes.some((c) => c.ma === input.phanLoai)) {
      throw new BadRequestException(classes.length ? 'Phân loại không có trong danh mục theo quy định.' : `Chưa có danh mục phân loại theo quy định. ${NO_REGULATION_TEXT}`);
    }
    const regulatoryClass = input.phanLoai || null;
    const required = input.canDieuTra ?? defaultInvestigationRequired(ev.kind, ev.severity);
    const drafts = obligationsFor(params, regulatoryClass, ev.occurredAt);
    await scoped.$transaction(async (tx) => {
      const n = await tx.safetyEvent.updateMany({
        where: { id, status: 'MOI' },
        data: { status: 'DA_TIEP_NHAN', regulatoryClass, investigationRequired: required, receivedById: me.userId, receivedAt: new Date(), receiveNote: input.ghiChu || null },
      });
      if (n.count === 0) throw new ConflictException('Sự cố vừa được người khác tiếp nhận.');
      if (drafts.length) await tx.safetyEventObligation.createMany({ data: drafts.map((d) => ({ projectId: ev.projectId, eventId: id, name: d.name, authority: d.authority, dueAt: d.dueAt })) });
      await writeAudit(tx, { entityType: 'SafetyEvent', entityId: id, action: 'TIEP_NHAN', projectId: ev.projectId, userId: me.userId, before: { trangThai: 'MOI' }, after: { trangThai: 'DA_TIEP_NHAN', phanLoai: regulatoryClass, canDieuTra: required, soNghiaVu: drafts.length } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  /** Lập hoặc sửa bản điều tra (nháp hoặc bị trả lại). Sự cố chuyển DANG_DIEU_TRA. */
  @Put('an-toan/su-co/:id/dieu-tra')
  async putInvestigation(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    if (ev.status !== 'DA_TIEP_NHAN' && ev.status !== 'DANG_DIEU_TRA') throw new ConflictException('Chỉ điều tra sự cố đã tiếp nhận (chưa gửi kết luận, chưa đóng).');
    const input = parseInput(InvestigationInput, body);
    const before = await scoped.safetyInvestigation.findUnique({ where: { eventId: id } });
    if (before && before.status !== 'NHAP' && before.status !== 'TRA_LAI') throw new ConflictException('Kết luận điều tra đã gửi duyệt hoặc đã duyệt, không sửa được.');
    const team = [...new Set(input.toDieuTraIds ?? [])];
    if (team.length && (await this.prisma.user.count({ where: { id: { in: team } } })) !== team.length) throw new BadRequestException('Có người trong tổ điều tra không tồn tại.');
    const data = {
      ...(input.toDieuTraIds !== undefined ? { teamUserIds: team } : {}),
      ...(input.toDieuTraTen !== undefined ? { teamNames: input.toDieuTraTen || null } : {}),
      ...(input.tuNgay !== undefined ? { fromDate: input.tuNgay } : {}),
      ...(input.denNgay !== undefined ? { toDate: input.denNgay } : {}),
      ...(input.dienBien !== undefined ? { narrative: input.dienBien || null } : {}),
      ...(input.nguyenNhanTrucTiep !== undefined ? { directCause: input.nguyenNhanTrucTiep || null } : {}),
      ...(input.nguyenNhanGoc !== undefined ? { rootCauses: input.nguyenNhanGoc } : {}),
      ...(input.yeuToGopPhan !== undefined ? { factors: [...new Set(input.yeuToGopPhan)] } : {}),
      ...(input.ketLuan !== undefined ? { conclusion: input.ketLuan || null } : {}),
    };
    await scoped.$transaction(async (tx) => {
      const r = await tx.safetyInvestigation.upsert({ where: { eventId: id }, create: { projectId: ev.projectId, eventId: id, createdById: me.userId, ...data }, update: data });
      if (ev.status === 'DA_TIEP_NHAN') await tx.safetyEvent.update({ where: { id }, data: { status: 'DANG_DIEU_TRA' } });
      await writeAudit(tx, { entityType: 'SafetyInvestigation', entityId: r.id, action: before ? 'SUA' : 'TAO', projectId: ev.projectId, userId: me.userId, before, after: r });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  @Post('an-toan/su-co/:id/dieu-tra/gui')
  async submitInvestigation(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { ev, inv, scoped } = await this.investigationOf(me, id);
    if (inv.status !== 'NHAP' && inv.status !== 'TRA_LAI') throw new ConflictException('Kết luận điều tra đã gửi duyệt hoặc đã duyệt.');
    const missing = [!inv.directCause && 'nguyên nhân trực tiếp', !inv.conclusion && 'kết luận'].filter(Boolean);
    if (missing.length) throw new BadRequestException(`Chưa ghi ${missing.join(', ')} của điều tra.`);
    await scoped.$transaction(async (tx) => {
      await tx.safetyInvestigation.update({ where: { id: inv.id }, data: { status: 'CHO_DUYET', submittedById: me.userId, submittedAt: new Date(), returnReason: null, returnedById: null } });
      await tx.safetyEvent.update({ where: { id }, data: { status: 'CHO_DUYET_KET_LUAN' } });
      await writeAudit(tx, { entityType: 'SafetyInvestigation', entityId: inv.id, action: 'GUI', projectId: ev.projectId, userId: me.userId, before: { trangThai: inv.status }, after: { trangThai: 'CHO_DUYET' } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  /** Duyệt kết luận: người gửi không tự duyệt (luồng nội bộ). Sự cố trở về DA_TIEP_NHAN, đủ điều kiện đóng về phần điều tra. */
  @Post('an-toan/su-co/:id/dieu-tra/duyet')
  async approveInvestigation(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const { ev, inv, scoped } = await this.investigationOf(me, id);
    if (inv.status !== 'CHO_DUYET') throw new ConflictException('Kết luận điều tra không ở trạng thái chờ duyệt.');
    if (inv.submittedById === me.userId) throw new ForbiddenException('Người gửi kết luận không tự duyệt.');
    await scoped.$transaction(async (tx) => {
      await tx.safetyInvestigation.update({ where: { id: inv.id }, data: { status: 'DA_DUYET', approvedById: me.userId, approvedAt: new Date() } });
      await tx.safetyEvent.update({ where: { id }, data: { status: 'DA_TIEP_NHAN' } });
      await writeAudit(tx, { entityType: 'SafetyInvestigation', entityId: inv.id, action: 'DUYET', projectId: ev.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'DA_DUYET' } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  @Post('an-toan/su-co/:id/dieu-tra/tra-lai')
  async returnInvestigation(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const { ev, inv, scoped } = await this.investigationOf(me, id);
    if (inv.status !== 'CHO_DUYET') throw new ConflictException('Kết luận điều tra không ở trạng thái chờ duyệt.');
    const input = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.safetyInvestigation.update({ where: { id: inv.id }, data: { status: 'TRA_LAI', returnedById: me.userId, returnReason: input.lyDo } });
      await tx.safetyEvent.update({ where: { id }, data: { status: 'DANG_DIEU_TRA' } });
      await writeAudit(tx, { entityType: 'SafetyInvestigation', entityId: inv.id, action: 'TRA_LAI', projectId: ev.projectId, userId: me.userId, before: { trangThai: 'CHO_DUYET' }, after: { trangThai: 'TRA_LAI', lyDo: input.lyDo } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Hành động khắc phục, nghĩa vụ, lệnh dừng

  /** Hành động khắc phục tại hiện trường = tồn tại hiện trường (M10) nguồn SU_CO_AN_TOAN. */
  @Post('an-toan/su-co/:id/hanh-dong')
  async addAction(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.openEvent(scoped, me, id);
    if (ev.status === 'MOI') throw new ConflictException('Tiếp nhận sự cố trước khi giao hành động khắc phục.');
    const input = parseInput(ActionInput, body);
    if (input.doiTacChiuTrachNhiemId && !(await this.prisma.partner.findUnique({ where: { id: input.doiTacChiuTrachNhiemId }, select: { id: true } }))) throw new BadRequestException('Đối tác chịu trách nhiệm không tồn tại.');
    await scoped.$transaction(async (tx) => {
      const issue = await this.createIssue(tx, ev.projectId, input, me.userId, 'SU_CO_AN_TOAN', `Hành động khắc phục sự cố ${ev.number}.`, ev.wbsNodeId, ev.location, async (issueId) => {
        const a = await tx.safetyEventAction.create({ data: { projectId: ev.projectId, eventId: id, siteIssueId: issueId, createdById: me.userId } });
        return a.id;
      });
      await writeAudit(tx, { entityType: 'SafetyEvent', entityId: id, action: 'GIAO_KHAC_PHUC', projectId: ev.projectId, userId: me.userId, after: { tonTai: issue.number } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  @Post('an-toan/su-co/nghia-vu/:obligationId/da-lam')
  async obligationDone(@CurrentUser() me: UserContext, @Param('obligationId') obligationId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ob = zUuid.safeParse(obligationId).success ? await scoped.safetyEventObligation.findUnique({ where: { id: obligationId } }) : null;
    if (!ob) throw new NotFoundException('Không tìm thấy nghĩa vụ báo cáo.');
    requirePermission(me, 'SU_CO_XU_LY', ob.projectId);
    if (ob.doneAt) throw new ConflictException('Nghĩa vụ này đã ghi đã làm.');
    const input = parseInput(DoneInput, body);
    await scoped.$transaction(async (tx) => {
      const r = await tx.safetyEventObligation.update({ where: { id: obligationId }, data: { doneAt: new Date(), doneById: me.userId, doneNote: input.ghiChu || null } });
      await writeAudit(tx, { entityType: 'SafetyEventObligation', entityId: obligationId, action: 'DA_LAM', projectId: ob.projectId, userId: me.userId, before: ob, after: r });
    });
    return this.view(scoped, await this.eventOr404(scoped, ob.eventId), me);
  }

  /** Lập lệnh dừng thi công từ sự cố: điền sẵn hạng mục, lý do; luật cho thi công lại giữ như M2. */
  @Post('an-toan/su-co/:id/lenh-dung')
  async stopOrder(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'LENH_DUNG_SUA', ev.projectId);
    if (ev.status === 'HUY') throw new ConflictException('Sự cố đã hủy.');
    const input = parseInput(StopInput, body);
    const wbsNodeId = input.hangMucId !== undefined ? input.hangMucId : ev.wbsNodeId;
    if (wbsNodeId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: wbsNodeId }, select: { projectId: true } });
      if (!node || node.projectId !== ev.projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    const reason = input.lyDo || `Sự cố ${ev.number} (${EVENT_KIND_LABELS[ev.kind].toLowerCase()}): ${ev.description}`;
    const order = await scoped.$transaction(async (tx) => {
      const o = await tx.stopWorkOrder.create({ data: { projectId: ev.projectId, wbsNodeId: wbsNodeId ?? null, reason, resumeConditions: input.dieuKienThiCongLai || null, issuedById: me.userId, safetyEventId: id } });
      await writeAudit(tx, { entityType: 'StopWorkOrder', entityId: o.id, action: 'TAO', projectId: ev.projectId, userId: me.userId, after: o });
      // M23-3b (PL-08): lệnh dừng mới phủ hạng mục → giấy phép đang cấp tạm dừng.
      await pausePermitsForStopOrders(tx, ev.projectId, me.userId);
      return o;
    });
    return { lenhDung: order, suCo: await this.view(scoped, await this.eventOr404(scoped, id), me) };
  }

  // ---------------------------------------------------------------- Đóng, hủy, ghi chú

  @Post('an-toan/su-co/:id/dong')
  async close(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    if (ev.status !== 'DA_TIEP_NHAN') throw new ConflictException(ev.status === 'MOI' ? 'Tiếp nhận sự cố trước khi đóng.' : 'Chỉ đóng được sự cố đã tiếp nhận và không còn đang điều tra hay chờ duyệt kết luận.');
    const input = parseInput(CloseInput, body);
    const state = await this.closeState(scoped, ev);
    const problems = closeProblems(state);
    const override = input.lyDoDongKhiConViec?.trim() || null;
    if (problems.length && !override) throw new BadRequestException({ message: `Chưa đóng được: ${problems.join(' ')} Muốn đóng vẫn phải ghi lý do.`, loi: problems });
    await scoped.$transaction(async (tx) => {
      const n = await tx.safetyEvent.updateMany({
        where: { id, status: 'DA_TIEP_NHAN' },
        data: { status: 'DONG', closedById: me.userId, closedAt: new Date(), closeNote: input.ghiChu || null, closeOverrideReason: problems.length ? override : null },
      });
      if (n.count === 0) throw new ConflictException('Sự cố vừa đổi trạng thái, hãy tải lại.');
      await lockEvidence(tx, EVENT_PHOTO, id);
      await writeAudit(tx, { entityType: 'SafetyEvent', entityId: id, action: 'DONG', projectId: ev.projectId, userId: me.userId, before: { trangThai: ev.status }, after: { trangThai: 'DONG', conViec: problems, lyDoDongKhiConViec: problems.length ? override : null } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  @Post('an-toan/su-co/:id/huy')
  async cancel(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    if (ev.status !== 'MOI' && ev.status !== 'DA_TIEP_NHAN') throw new ConflictException('Chỉ hủy được sự cố mới báo hoặc đã tiếp nhận chưa điều tra (báo nhầm, báo trùng).');
    const input = parseInput(ReasonInput, body);
    await scoped.$transaction(async (tx) => {
      await tx.safetyEvent.update({ where: { id }, data: { status: 'HUY', cancelledById: me.userId, cancelledAt: new Date(), cancelReason: input.lyDo } });
      await writeAudit(tx, { entityType: 'SafetyEvent', entityId: id, action: 'HUY', projectId: ev.projectId, userId: me.userId, before: { trangThai: ev.status }, after: { trangThai: 'HUY', lyDo: input.lyDo } });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  /** Ghi chú bổ sung có thời điểm — cách duy nhất thêm thông tin sau khi đóng. */
  @Post('an-toan/su-co/:id/ghi-chu')
  async note(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    const input = parseInput(NoteInput, body);
    await scoped.$transaction(async (tx) => {
      const n = await tx.safetyEventNote.create({ data: { projectId: ev.projectId, eventId: id, text: input.noiDung, authorId: me.userId } });
      await writeAudit(tx, { entityType: 'SafetyEventNote', entityId: n.id, action: 'TAO', projectId: ev.projectId, userId: me.userId, after: n });
    });
    return this.view(scoped, await this.eventOr404(scoped, id), me);
  }

  // ---------------------------------------------------------------- Gợi ý nhật ký M2

  /** Sự cố của dự án xảy ra ngày `ngay` (giờ Việt Nam) → gợi ý sự việc loại AN_TOAN cho nhật ký; người lập nhật ký chấp nhận mới vào. */
  @Get('du-an/:projectId/an-toan/su-co-goi-y-nhat-ky')
  async diarySuggestions(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ngay') day?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    if (!can(me, 'AN_TOAN_XEM', projectId) && !can(me, 'NHAT_KY_LAP', projectId)) throw new ForbiddenException('Bạn không có quyền xem gợi ý sự việc an toàn.');
    const parsed = zDate.safeParse(day);
    if (!parsed.success) throw new BadRequestException('Ngày không hợp lệ (dạng YYYY-MM-DD).');
    const start = new Date(parsed.data.getTime() - 7 * 3600 * 1000);
    const end = new Date(start.getTime() + 86_400_000);
    const rows = await scoped.safetyEvent.findMany({ where: { projectId, status: { not: 'HUY' }, occurredAt: { gte: start, lt: end } }, orderBy: { occurredAt: 'asc' } });
    return rows.map((r) => ({
      suCoId: r.id, so: r.number, loai: 'AN_TOAN' as const, mucDo: diarySeverityOf(r.severity), hangMucId: r.wbsNodeId,
      moTa: `${EVENT_KIND_LABELS[r.kind]} ${r.number}: ${r.description}`, nhan: 'Gợi ý từ sự cố an toàn — người lập nhật ký chấp nhận mới ghi vào',
    }));
  }

  // ---------------------------------------------------------------- Quan sát từ nguồn ngoài (chỗ nối cho DS-10)

  @Get('du-an/:projectId/an-toan/quan-sat')
  async observations(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('trangThai') status?: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const rows = await scoped.safetyObservation.findMany({
      where: { projectId, ...(['CHO_XAC_NHAN', 'XAC_NHAN', 'BAO_SAI'].includes(status ?? '') ? { status: status as SafetyObservation['status'] } : {}) },
      orderBy: { observedAt: 'desc' },
      take: 1000,
    });
    return rows.map((o) => this.observationOut(o));
  }

  /** Thống kê độ chính xác của nguồn: chỉ lượt đã xác nhận hoặc báo sai; lượt chờ không tính. */
  @Get('du-an/:projectId/an-toan/quan-sat-thong-ke')
  async observationStats(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'AN_TOAN_XEM', projectId);
    const groups = await scoped.safetyObservation.groupBy({ by: ['status'], where: { projectId }, _count: { _all: true } });
    const count = (s: string) => groups.find((g) => g.status === s)?._count._all ?? 0;
    const confirmed = count('XAC_NHAN');
    const falseAlarms = count('BAO_SAI');
    return { choXacNhan: count('CHO_XAC_NHAN'), xacNhan: confirmed, baoSai: falseAlarms, doChinhXacPhanVan: observationPrecision(confirmed, falseAlarms) };
  }

  /** Ghi một quan sát (nguồn ngoài gọi qua lớp nối; ở bản này người có SU_CO_XU_LY nhập tay). Gửi lại cùng khóa nguồn không tạo trùng. */
  @Post('du-an/:projectId/an-toan/quan-sat')
  async createObservation(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.ensureProject(scoped, projectId);
    requirePermission(me, 'SU_CO_XU_LY', projectId);
    const input = parseInput(ObservationCreate, body);
    const o = await recordObservation(this.prisma, { projectId, ...input });
    return this.observationOut(o);
  }

  @Post('an-toan/quan-sat/:id/xac-nhan')
  async confirmObservation(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const o = await this.pendingObservation(scoped, me, id);
    const input = parseInput(ObservationConfirm, body);
    if (input.ketQua === 'CO_CHAY' && o.kind !== 'KHOI_LUA') {
      throw new BadRequestException('Kết quả "có cháy" chỉ áp dụng cho cảnh báo khói, lửa.');
    }
    const config = await safetyConfig(this.prisma);
    await scoped.$transaction(async (tx) => {
      let siteIssueId: string | null = null;
      let safetyEventId: string | null = null;
      if (input.ketQua === 'TAO_TON_TAI') {
        const t = input.tonTai as z.infer<typeof ActionInput>;
        const issue = await this.createIssue(tx, o.projectId, t, me.userId, 'CAMERA', `Sinh từ quan sát ${o.kind} (${o.source}) đã xác nhận.`, null, o.location, async () => o.id);
        siteIssueId = issue.id;
      } else if (input.ketQua === 'SU_CO_SUYT_XAY_RA') {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${o.projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.safetyEvent.aggregate({ where: { projectId: o.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const ev = await tx.safetyEvent.create({
          data: {
            projectId: o.projectId, seq, number: numberOfEvent(seq), kind: 'SUYT_XAY_RA', severity: 'NHE', occurredAt: o.observedAt, location: o.location,
            description: `Quan sát ${o.kind} (${o.source}${o.cameraRef ? `, ${o.cameraRef}` : ''}) đã xác nhận.${input.ghiChu ? ` ${input.ghiChu}` : ''}`,
            reporterId: me.userId, syncKey: `quan-sat:${o.id}`,
          },
        });
        await writeAudit(tx, { entityType: 'SafetyEvent', entityId: ev.id, action: 'BAO', projectId: o.projectId, userId: me.userId, after: ev });
        if (needsUrgentNotice(config, ev.kind, ev.severity)) await this.notifyUrgent(tx, ev);
        safetyEventId = ev.id;
      }
      const n = await tx.safetyObservation.updateMany({
        where: { id, status: 'CHO_XAC_NHAN' },
        data: { status: 'XAC_NHAN', confirmedById: me.userId, confirmedAt: new Date(), outcome: input.ketQua, siteIssueId, safetyEventId, note: input.ghiChu || o.note },
      });
      if (n.count === 0) throw new ConflictException('Quan sát vừa được người khác xử lý.');
      await writeAudit(tx, { entityType: 'SafetyObservation', entityId: id, action: 'XAC_NHAN', projectId: o.projectId, userId: me.userId, before: { trangThai: 'CHO_XAC_NHAN' }, after: { trangThai: 'XAC_NHAN', ketQua: input.ketQua } });
    });
    return this.observationOut(await this.observationOr404(scoped, id));
  }

  @Post('an-toan/quan-sat/:id/bao-sai')
  async falseAlarm(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const o = await this.pendingObservation(scoped, me, id);
    const input = parseInput(DoneInput, body);
    await scoped.$transaction(async (tx) => {
      const n = await tx.safetyObservation.updateMany({ where: { id, status: 'CHO_XAC_NHAN' }, data: { status: 'BAO_SAI', confirmedById: me.userId, confirmedAt: new Date(), note: input.ghiChu || o.note } });
      if (n.count === 0) throw new ConflictException('Quan sát vừa được người khác xử lý.');
      await writeAudit(tx, { entityType: 'SafetyObservation', entityId: id, action: 'BAO_SAI', projectId: o.projectId, userId: me.userId, before: { trangThai: 'CHO_XAC_NHAN' }, after: { trangThai: 'BAO_SAI' } });
    });
    return this.observationOut(await this.observationOr404(scoped, id));
  }

  // ---------------------------------------------------------------- Phần dùng chung

  /** Thông báo ngay (một lần cho mỗi sự cố, mỗi người): bốn nhóm người của docs/56 mục 4.5. Nội dung không có chi tiết thương tích. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async notifyUrgent(tx: any, ev: SafetyEvent): Promise<void> {
    const recipients = await urgentRecipients(tx, ev.projectId, ev.occurredAt);
    const project: { code: string } = await tx.project.findUnique({ where: { id: ev.projectId }, select: { code: true } });
    const message = urgentNoticeText(ev, project.code);
    const key = `AN_TOAN:SU_CO_BAO_NGAY:${ev.id}`;
    if (recipients.length) {
      await tx.reminderNotification.createMany({
        data: recipients.map((userId) => ({ userId, projectId: ev.projectId, key, kind: 'AN_TOAN', entityId: ev.id, message, dueDate: vnDay(ev.occurredAt), level: 'QUA_HAN', milestone: null, channels: ['UNG_DUNG'] })),
        skipDuplicates: true,
      });
    }
    await tx.safetyEvent.update({ where: { id: ev.id }, data: { urgentNotifiedAt: new Date() } });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async createIssue(tx: any, projectId: string, input: z.infer<typeof ActionInput>, userId: string, sourceType: 'SU_CO_AN_TOAN' | 'CAMERA', origin: string, wbsNodeId: string | null, location: string | null, sourceIdOf: (issueId: string) => Promise<string>) {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
    const seq = ((await tx.siteIssue.aggregate({ where: { projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
    const issue = await tx.siteIssue.create({
      data: {
        projectId, seq, number: issueNumberOf('TT', seq), kind: input.loai ?? 'AN_TOAN', severity: input.mucDo, title: input.tieuDe,
        description: [origin, input.moTa].filter(Boolean).join(' '), location: input.viTri || location || 'Theo sự cố', wbsNodeId,
        responsibleName: input.nguoiChiuTrachNhiem, responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null, dueDate: input.hanSua, createdById: userId,
      },
    });
    const sourceId = await sourceIdOf(issue.id);
    await tx.siteIssue.update({ where: { id: issue.id }, data: { sourceType, sourceId } });
    await seedPartyStatus(tx, projectId, 'TON_TAI', issue.id);
    await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId, userId, after: { ...issue, sourceType, sourceId } });
    return issue as { id: string; number: string };
  }

  private async closeState(scoped: ScopedPrisma, ev: EventRow) {
    const inv = await scoped.safetyInvestigation.findUnique({ where: { eventId: ev.id }, select: { status: true } });
    const issueIds = ev.actions.map((a) => a.siteIssueId);
    const openIssues = issueIds.length ? await this.prisma.siteIssue.count({ where: { id: { in: issueIds }, status: { notIn: ['DONG', 'HUY'] } } }) : 0;
    const links = await this.prisma.workTaskLink.findMany({ where: { objectType: EVENT_TASK_LINK, objectId: ev.id }, select: { taskId: true } });
    const openTasks = links.length ? await this.prisma.workTask.count({ where: { id: { in: [...new Set(links.map((l) => l.taskId))] }, status: { notIn: ['HOAN_THANH', 'HUY', 'TU_CHOI_NHAN'] } } }) : 0;
    return {
      investigationRequired: ev.investigationRequired,
      investigationApproved: inv?.status === 'DA_DUYET',
      openObligations: ev.obligations.filter((o) => !o.doneAt).length,
      openActions: openIssues + openTasks,
      openIssues,
      openTasks,
    };
  }

  private async pl69Params(projectId: string): Promise<unknown> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { fundingSource: true, workType: true } });
    const rule = await this.rules.findRule(PL69_CODE, { date: new Date(), fundingSource: project?.fundingSource ?? null, workType: project?.workType ?? null });
    return rule && ruleParamsEntered(rule.params) ? rule.params : null;
  }

  private headerOut(r: EventRow, me: UserContext) {
    const canHandle = can(me, 'SU_CO_XU_LY', r.projectId);
    return {
      id: r.id, duAnId: r.projectId, so: r.number, loai: r.kind, tenLoai: EVENT_KIND_LABELS[r.kind], mucDo: r.severity, tenMucDo: EVENT_SEVERITY_LABELS[r.severity],
      phanLoaiTheoQuyDinh: r.regulatoryClass, thoiDiemXayRa: r.occurredAt, thoiDiemBao: r.reportedAt, viTri: r.location,
      viDo: r.latitude?.toString() ?? null, kinhDo: r.longitude?.toString() ?? null, hangMucId: r.wbsNodeId, toDoiId: r.crewId, doiTacId: r.partnerId,
      moTa: r.description, mayId: r.machineId, thietBiId: r.equipmentId, giayPhepId: r.permitId, phanTichId: r.jhaId,
      // PL-17: ẩn tên người báo với người không có SU_CO_XU_LY (người báo vẫn thấy chính mình).
      nguoiBaoId: r.hideReporter && !canHandle && r.reporterId !== me.userId ? null : r.reporterId,
      anTen: r.hideReporter, trangThai: r.status, canDieuTra: r.investigationRequired, tiepNhanLuc: r.receivedAt, nguoiTiepNhanId: r.receivedById, ghiChuTiepNhan: r.receiveNote,
      lyDoHuy: r.cancelReason, dongLuc: r.closedAt, nguoiDongId: r.closedById, ghiChuDong: r.closeNote, lyDoDongKhiConViec: r.closeOverrideReason, daBaoNgay: Boolean(r.urgentNotifiedAt),
      coNguoiBiThuong: r.persons.some((p) => p.role === 'NGUOI_BI_NAN'),
    };
  }

  /**
   * M23-5b: cửa cho tài khoản ngoài ở MỘT dự án. Thầu phụ: mở sẵn (lọc dòng chỉ còn sự cố của mình). Tư vấn giám sát: chỉ khi dự án bật
   * cờ `tuVanGiamSatXemAnToan`, và không báo được. Chủ đầu tư: đóng.
   */
  private externalGate(me: UserContext, projectId: string, report = false) {
    const gates = report ? { THAU_PHU: null } : { THAU_PHU: null, TU_VAN_GIAM_SAT: 'tuVanGiamSatXemAnToan' as const };
    if (!externalGateOpen(me, projectId, gates)) throw new ForbiddenException('Dự án chưa mở phần sự cố an toàn cho tài khoản này.');
  }

  /** M23-5b: bản rút gọn cho tài khoản ngoài — không người liên quan, lời khai, điều tra, nghĩa vụ, ghi chú; tên người báo ẩn (PL-17). */
  private externalOut(r: EventRow, me: UserContext) {
    const injured = r.persons.some((p) => p.role === 'NGUOI_BI_NAN');
    return {
      id: r.id, duAnId: r.projectId, so: r.number, loai: r.kind, tenLoai: EVENT_KIND_LABELS[r.kind], mucDo: r.severity, tenMucDo: EVENT_SEVERITY_LABELS[r.severity],
      thoiDiemXayRa: r.occurredAt, thoiDiemBao: r.reportedAt, viTri: r.location, hangMucId: r.wbsNodeId, moTa: r.description, trangThai: r.status,
      nguoiBaoId: r.reporterId === me.userId ? r.reporterId : null,
      laNguoiBao: r.reporterId === me.userId,
      coNguoiBiThuong: injured,
      thongTinHanChe: injured ? { noiDung: RESTRICTED_INJURY_TEXT, xemDuoc: false } : null,
      dongLuc: r.closedAt,
      banRutGon: true,
    };
  }

  private async view(scoped: ScopedPrisma, r: EventRow, me: UserContext) {
    const canSensitive = can(me, 'SU_CO_NHAY_CAM_XEM', r.projectId);
    const canHandle = can(me, 'SU_CO_XU_LY', r.projectId);
    const inv = await scoped.safetyInvestigation.findUnique({ where: { eventId: r.id } });
    const issueIds = r.actions.map((a) => a.siteIssueId);
    const issues = issueIds.length ? await this.prisma.siteIssue.findMany({ where: { id: { in: issueIds } }, select: { id: true, number: true, title: true, status: true, dueDate: true } }) : [];
    const issueOf = new Map(issues.map((i) => [i.id, i]));
    const stops = await scoped.stopWorkOrder.findMany({ where: { safetyEventId: r.id }, select: { id: true, status: true, wbsNodeId: true, issuedAt: true } });
    const state = await this.closeState(scoped, r);
    const pl69 = await this.pl69Params(r.projectId);
    const header = this.headerOut(r, me);
    const injured = header.coNguoiBiThuong;
    return {
      ...header,
      nguoiLienQuan: r.persons.map((p) => ({
        id: p.id, congNhanId: p.workerId, nhanVienId: p.employeeId, nguoiDungId: p.userId, hoTenNguoiNgoai: p.outsiderName, donViNguoiNgoai: p.outsiderOrg, vaiTro: p.role, loiKhai: p.statement,
      })),
      // Chi tiết thương tích không bao giờ nằm ở đây; người có quyền đọc qua /nhay-cam (có nhật ký truy cập).
      thongTinHanChe: injured ? { noiDung: RESTRICTED_INJURY_TEXT, xemDuoc: canSensitive } : null,
      dieuTra: inv
        ? {
            id: inv.id, toDieuTraIds: inv.teamUserIds, toDieuTraTen: inv.teamNames, tuNgay: iso(inv.fromDate), denNgay: iso(inv.toDate), dienBien: inv.narrative,
            nguyenNhanTrucTiep: inv.directCause, nguyenNhanGoc: inv.rootCauses, yeuToGopPhan: inv.factors, ketLuan: inv.conclusion, trangThai: inv.status,
            nguoiGuiId: inv.submittedById, nguoiDuyetId: inv.approvedById, duyetLuc: inv.approvedAt, lyDoTraLai: inv.returnReason,
            mauBienBan: 'Mẫu biên bản điều tra theo quy định: chưa đối chiếu văn bản gốc (CHUA-DOI-CHIEU) — đính kèm tệp nếu có.',
          }
        : null,
      nghiaVuBaoCao: r.obligations.map((o) => ({ id: o.id, ten: o.name, coQuanNhan: o.authority, han: o.dueAt, daLamLuc: o.doneAt, nguoiLamId: o.doneById, ghiChu: o.doneNote })),
      ghiChuPhapLy: pl69 ? null : NO_REGULATION_TEXT,
      hanhDongKhacPhuc: r.actions.map((a) => {
        const i = issueOf.get(a.siteIssueId);
        return { id: a.id, tonTaiId: a.siteIssueId, so: i?.number ?? null, tieuDe: i?.title ?? null, trangThai: i?.status ?? null, hanSua: iso(i?.dueDate) };
      }),
      soViecGiaoViecMo: state.openTasks,
      lenhDung: stops.map((s) => ({ id: s.id, trangThai: s.status, hangMucId: s.wbsNodeId, lapLuc: s.issuedAt })),
      ghiChu: r.notes.map((n) => ({ id: n.id, noiDung: n.text, nguoiGhiId: n.authorId, luc: n.createdAt })),
      dieuKienDong: closeProblems(state),
      xuLyDuoc: canHandle && OPEN_STATUSES.includes(r.status as (typeof OPEN_STATUSES)[number]),
    };
  }

  private auditSafe(r: SafetyEvent) {
    return { ...r, reporterId: r.hideReporter ? null : r.reporterId };
  }

  private async refData(scoped: ScopedPrisma, projectId: string, input: Partial<z.infer<typeof EventUpdate>>) {
    if (input.hangMucId) {
      const node = await scoped.wbsNode.findUnique({ where: { id: input.hangMucId }, select: { projectId: true } });
      if (!node || node.projectId !== projectId) throw new BadRequestException('Hạng mục không thuộc dự án.');
    }
    if (input.thietBiId) {
      const e = await scoped.equipment.findUnique({ where: { id: input.thietBiId }, select: { projectId: true } });
      if (!e || e.projectId !== projectId) throw new BadRequestException('Thiết bị không thuộc dự án.');
    }
    if (input.giayPhepId) {
      const p = await scoped.workPermit.findUnique({ where: { id: input.giayPhepId }, select: { projectId: true } });
      if (!p || p.projectId !== projectId) throw new BadRequestException('Giấy phép làm việc không thuộc dự án.');
    }
    if (input.phanTichId) {
      const j = await scoped.jobHazardAnalysis.findUnique({ where: { id: input.phanTichId }, select: { projectId: true } });
      if (!j || j.projectId !== projectId) throw new BadRequestException('Phân tích rủi ro không thuộc dự án.');
    }
    if (input.mayId && !(await this.prisma.machine.findUnique({ where: { id: input.mayId }, select: { id: true } }))) throw new BadRequestException('Máy không tồn tại.');
    if (input.toDoiId && !(await this.prisma.crew.findUnique({ where: { id: input.toDoiId }, select: { id: true } }))) throw new BadRequestException('Tổ đội không tồn tại.');
    if (input.doiTacId && !(await this.prisma.partner.findUnique({ where: { id: input.doiTacId }, select: { id: true } }))) throw new BadRequestException('Đối tác không tồn tại.');
    if ((input.viDo == null) !== (input.kinhDo == null) && (input.viDo !== undefined || input.kinhDo !== undefined)) throw new BadRequestException('Tọa độ phải có cả vĩ độ và kinh độ.');
    return {
      ...(input.viTri !== undefined ? { location: input.viTri || null } : {}),
      ...(input.viDo !== undefined ? { latitude: input.viDo } : {}),
      ...(input.kinhDo !== undefined ? { longitude: input.kinhDo } : {}),
      ...(input.hangMucId !== undefined ? { wbsNodeId: input.hangMucId } : {}),
      ...(input.toDoiId !== undefined ? { crewId: input.toDoiId } : {}),
      ...(input.doiTacId !== undefined ? { partnerId: input.doiTacId } : {}),
      ...(input.mayId !== undefined ? { machineId: input.mayId } : {}),
      ...(input.thietBiId !== undefined ? { equipmentId: input.thietBiId } : {}),
      ...(input.giayPhepId !== undefined ? { permitId: input.giayPhepId } : {}),
      ...(input.phanTichId !== undefined ? { jhaId: input.phanTichId } : {}),
    };
  }

  private async logSensitive(me: UserContext, ev: SafetyEvent, kind: 'XEM_NHAY_CAM', path: string, rows: number, action = 'XEM') {
    await this.accessLog.record({ kind, userId: me.userId, username: me.username, category: SENSITIVE_EVENT_CATEGORY, projectId: ev.projectId, method: action === 'GHI' ? 'PUT' : 'GET', path, detail: { suCo: ev.number, thaoTac: action, soDong: rows } });
  }

  private async investigationOf(me: UserContext, id: string) {
    const scoped = this.prisma.forUser(me);
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    const inv = await scoped.safetyInvestigation.findUnique({ where: { eventId: id } });
    if (!inv) throw new NotFoundException('Sự cố chưa có bản điều tra.');
    return { ev, inv, scoped };
  }

  private async openEvent(scoped: ScopedPrisma, me: UserContext, id: string): Promise<EventRow> {
    const ev = await this.eventOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', ev.projectId);
    if (ev.status === 'DONG' || ev.status === 'HUY') throw new ConflictException('Sự cố đã đóng hoặc đã hủy không sửa được; bổ sung bằng ghi chú.');
    return ev;
  }

  private async findBySyncKey(scoped: ScopedPrisma, me: UserContext, projectId: string, syncKey: string) {
    const existing = await this.prisma.safetyEvent.findUnique({ where: { syncKey }, select: { id: true, reporterId: true, projectId: true } });
    if (!existing) return null;
    if (existing.reporterId !== me.userId || existing.projectId !== projectId) throw new ConflictException('Khóa đồng bộ đã được dùng cho một sự cố khác.');
    const ev = await this.eventOr404(scoped, existing.id);
    return { ...(me.external ? this.externalOut(ev, me) : await this.view(scoped, ev, me)), daCo: true };
  }

  private observationOut(o: SafetyObservation) {
    return {
      id: o.id, duAnId: o.projectId, nguon: o.source, khoaNguon: o.externalKey, loai: o.kind, thoiDiem: o.observedAt, viTri: o.location, camera: o.cameraRef,
      doTinCayPhanVan: o.confidence, anhId: o.photoAttachmentId, trangThai: o.status, nguoiXacNhanId: o.confirmedById, xacNhanLuc: o.confirmedAt, ketQua: o.outcome,
      tonTaiId: o.siteIssueId, suCoId: o.safetyEventId, ghiChu: o.note,
      laDeXuatCuaMay: o.status === 'CHO_XAC_NHAN',
    };
  }

  private async pendingObservation(scoped: ScopedPrisma, me: UserContext, id: string) {
    const o = await this.observationOr404(scoped, id);
    requirePermission(me, 'SU_CO_XU_LY', o.projectId);
    if (o.status !== 'CHO_XAC_NHAN') throw new ConflictException('Quan sát đã được xử lý.');
    return o;
  }

  private async observationOr404(scoped: ScopedPrisma, id: string) {
    const o = zUuid.safeParse(id).success ? await scoped.safetyObservation.findUnique({ where: { id } }) : null;
    if (!o) throw new NotFoundException('Không tìm thấy quan sát.');
    return o;
  }

  private async ensureProject(scoped: ScopedPrisma, projectId: string) {
    const project = zUuid.safeParse(projectId).success ? await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }) : null;
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async eventOr404(scoped: ScopedPrisma, id: string): Promise<EventRow> {
    const r = zUuid.safeParse(id).success ? await scoped.safetyEvent.findUnique({ where: { id }, include: WITH_ALL }) : null;
    if (!r) throw new NotFoundException('Không tìm thấy sự cố.');
    return r;
  }
}

/**
 * Người nhận thông báo ngay (docs/56 mục 4.5): người phụ trách an toàn (KeyPersonnel PHU_TRACH_AN_TOAN có tài khoản, còn hiệu lực
 * tại ngày xảy ra; và cán bộ an toàn gán theo dự án), chỉ huy trưởng, giám đốc dự án của dự án; ban giám đốc. Chỉ tài khoản đang hoạt động.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function urgentRecipients(db: any, projectId: string, at: Date): Promise<string[]> {
  const officers: { userId: string | null; fromDate: Date | null; toDate: Date | null }[] = await db.keyPersonnel.findMany({ where: { projectId, role: 'PHU_TRACH_AN_TOAN', userId: { not: null } }, select: { userId: true, fromDate: true, toDate: true } });
  const roles: { userId: string }[] = await db.roleAssignment.findMany({
    where: { OR: [{ projectId, role: { in: ['CHI_HUY_TRUONG', 'GIAM_DOC_DU_AN', 'CAN_BO_AN_TOAN', 'BAN_GIAM_DOC'] } }, { projectId: null, orgUnitId: null, role: 'BAN_GIAM_DOC' }] },
    select: { userId: true },
  });
  const ids = [...new Set([...officers.filter((o) => keyPersonActiveOn(o, vnDay(at))).map((o) => o.userId as string), ...roles.map((r) => r.userId)])];
  if (!ids.length) return [];
  const active: { id: string }[] = await db.user.findMany({ where: { id: { in: ids }, active: true, external: false }, select: { id: true } });
  return active.map((u) => u.id).sort();
}

/** Lớp nối cho nguồn ngoài (DS-10 camera): ghi quan sát CHO_XAC_NHAN; gửi lại cùng khóa nguồn trả bản đã có. */
export async function recordObservation(
  prisma: PrismaService,
  input: { projectId: string; nguon: 'CAMERA' | 'KHAC'; khoaNguon?: string | null; loai: string; thoiDiem: Date; viTri?: string | null; camera?: string | null; doTinCayPhanVan?: number | null; anhId?: string | null; ghiChu?: string | null },
): Promise<SafetyObservation> {
  const externalKey = input.khoaNguon?.trim() || null;
  if (externalKey) {
    const existing = await prisma.safetyObservation.findUnique({ where: { source_externalKey: { source: input.nguon, externalKey } } });
    if (existing) {
      if (existing.projectId !== input.projectId) throw new ConflictException('Khóa nguồn đã được dùng cho dự án khác.');
      return existing;
    }
  }
  return prisma.safetyObservation.create({
    data: {
      projectId: input.projectId, source: input.nguon, externalKey, kind: input.loai, observedAt: input.thoiDiem, location: input.viTri || null, cameraRef: input.camera || null,
      confidence: input.doTinCayPhanVan ?? null, photoAttachmentId: input.anhId ?? null, note: input.ghiChu || null,
    },
  });
}
