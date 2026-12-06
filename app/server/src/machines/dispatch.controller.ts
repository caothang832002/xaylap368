// M13-8 (docs/49 mục 3.4, 4.10, 5; kiểm thử 11): điều động máy, tổ đội, công nhân theo khoảng ngày.
// - Xem: qua lớp lọc phạm vi dự án (người theo dự án thấy điều động về dự án mình; người toàn công ty thấy cả bảng). Cần quyền xem dự án.
// - Lập, sửa, chuyển trạng thái: máy — DIEU_PHOI_SUA ở dự án đến; tổ đội, công nhân — DIEU_PHOI_SUA hoặc NHAN_CONG_DANH_MUC_SUA ở dự án đến.
// - Trùng lịch (cùng đối tượng, chồng ngày, không hủy, không kết thúc): cảnh báo khi lưu, vẫn lưu được ở KE_HOACH; không cho XAC_NHAN,
//   DANG_O khi còn trùng. Trùng xét mọi dự án; dự án người xem không thấy chỉ ghi "dự án khác".
// - Xác nhận điều động máy hoặc tổ sang dự án khác: chỉ huy trưởng của dự án đi và dự án đến nhận thông báo trong ứng dụng.
// - Chi phí vận chuyển: chỉ người có DON_GIA_NOI_BO_XEM ghi, xem (người khác nhận null); ghi sổ chi phí là việc M13-9.
// M19-3 (docs/52 mục 3.3, 4.3; PL-09, PL-43): điều động NHAN_VIEN trên cùng bảng — quyền DIEU_DONG_NHAN_VIEN ở dự án đến; tỷ lệ thời gian
//   (kiêm nhiệm: tổng các điều động phủ cùng ngày ≤ 10.000 thì không trùng); xác nhận có vai trò chủ chốt thì tạo/cập nhật KeyPersonnel
//   nối hồ sơ; người có tài khoản thì ĐỀ XUẤT vai trò theo dự án (người có NGUOI_DUNG_QUAN_LY bấm áp); kết thúc thì sinh công trình đã làm
//   và nhắc gỡ vai trò. Phòng nhân sự (DIEU_DONG_NHAN_VIEN toàn công ty) không có DU_AN_XEM: bộ điều khiển đọc điều động NHAN_VIEN không
//   qua lớp lọc cho người đó (chỉ loại NHAN_VIEN), mọi loại khác vẫn qua lớp lọc.
// M19-3c (docs/52 mục 3.3): điều động NHAN_VIEN về ĐƠN VỊ (trụ sở, phòng ban): donViId thay cho duAnId (projectId trống) — chỉ người có
//   DIEU_DONG_NHAN_VIEN toàn công ty lập, sửa; không có vai trò chủ chốt, không đề xuất vai trò, không sinh công trình đã làm. Nơi đang ở,
//   trùng lịch, kiêm nhiệm tính chung với điều động về dự án (khóa nơi đến `DON_VI:<mã>`). Tệp quyết định điều động lưu ở bảng tệp hồ sơ
//   nhân viên (kiểm quyền theo hồ sơ), tải qua `nhan-vien/tep/:fileId` (có nhật ký truy cập).
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import { can, canAnywhere, inProjectSet, projectsWith, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput, zDate, zMoney, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { onRoleChanged } from '../chat/chat-groups.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { KeyRole } from '../generated/prisma/enums.js';
import { nhanSuConfig } from '../personnel/hr-config.js';
import { KEY_ROLE_LABELS, rebuildDispatchHistory, suggestedRoles, syncKeyPersonnel } from '../personnel/employee-dispatch.js';
import { canSeeDecisionFiles, DECISION_FILE_GROUP, EMPLOYEE_FILE_MAX_BYTES, employeeFileView, storeEmployeeFile, type UploadedBlob } from '../personnel/employee-files.js';
import { ASSIGNMENT_STATUS_LABELS, assignmentTransitionProblem, conflictsOf, FULL_TIME_SHARE_BP, HOLDING_STATUSES, locationAt, upcomingMovements, type AssignmentLike, type AssignmentStatus, type ResourceKind } from './dispatch-calc.js';
import { assignmentsOf, dayBefore, notifyChiefs, orgUnitOfKey, targetIdOf, toLike, type AssignmentRow } from './dispatch-service.js';

const zText = (max: number) => z.string().trim().max(max).nullable().optional();
const KINDS = ['MAY', 'TO_DOI', 'CONG_NHAN', 'NHAN_VIEN'] as const;
const STATUSES = ['KE_HOACH', 'XAC_NHAN', 'DANG_O', 'KET_THUC', 'HUY'] as const;
const KIND_LABELS: Record<ResourceKind, string> = { MAY: 'máy', TO_DOI: 'tổ đội', CONG_NHAN: 'công nhân', NHAN_VIEN: 'nhân viên' };
const zKeyRole = z.enum(Object.values(KeyRole) as [KeyRole, ...KeyRole[]]);
const zShare = z.number().int().min(1, 'Tỷ lệ thời gian phải lớn hơn 0.').max(FULL_TIME_SHARE_BP, 'Tỷ lệ thời gian tối đa 10.000 phần vạn (100%).');
/** Khối "Sắp về – sắp đi": số ngày tới (docs/49 mục 4.10). */
export const UPCOMING_DAYS = 14;

const CreateInput = z
  .object({
    loai: z.enum(KINDS),
    mayId: zUuid.nullable().optional(),
    toDoiId: zUuid.nullable().optional(),
    congNhanId: zUuid.nullable().optional(),
    nhanVienId: zUuid.nullable().optional(),
    // M19-3c: đúng một nơi đến — dự án, hoặc đơn vị (chỉ điều động nhân viên).
    duAnId: zUuid.nullable().optional(),
    donViId: zUuid.nullable().optional(),
    tuNgay: zDate,
    denNgay: zDate.nullable().optional(),
    trangThai: z.enum(['KE_HOACH', 'XAC_NHAN']).optional(),
    ghiChu: zText(1000),
    chiPhiVanChuyen: zMoney.nullable().optional(),
    // M19-3: chỉ điều động NHAN_VIEN.
    tyLeThoiGian: zShare.optional(),
    vaiTroChuChot: zKeyRole.nullable().optional(),
    vaiTroGhiChu: zText(200),
    soQuyetDinh: zText(100),
  })
  .strict();
const UpdateInput = z
  .object({
    tuNgay: zDate.optional(), denNgay: zDate.nullable().optional(), ghiChu: zText(1000), chiPhiVanChuyen: zMoney.nullable().optional(),
    tyLeThoiGian: zShare.optional(), vaiTroChuChot: zKeyRole.nullable().optional(), vaiTroGhiChu: zText(200), soQuyetDinh: zText(100),
  })
  .strict();
const ApplyRoleInput = z.object({ vaiTro: z.string() }).strict();
const EMPLOYEE_FIELDS = ['tyLeThoiGian', 'vaiTroChuChot', 'vaiTroGhiChu', 'soQuyetDinh'] as const;
const TransitionInput = z.object({ trangThai: z.enum(STATUSES), ngay: zDate.optional(), ghiChu: zText(1000) }).strict();

const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const vnDate = (d: Date) => iso(d)!.split('-').reverse().join('/');

@Controller()
export class DispatchController {
  constructor(private readonly prisma: PrismaService) {}

  private requireView(me: UserContext): void {
    if (!canAnywhere(me, 'DU_AN_XEM') && !this.hrWide(me)) throw new ForbiddenException('Bạn không có quyền xem điều động.');
  }

  /** M19-3: người điều động nhân viên toàn công ty (phòng nhân sự, ban giám đốc) — xem mọi điều động NHAN_VIEN. */
  private hrWide(me: UserContext): boolean {
    return !me.external && can(me, 'DIEU_DONG_NHAN_VIEN', null);
  }

  private requireEdit(me: UserContext, kind: ResourceKind, projectId: string | null): void {
    if (kind === 'NHAN_VIEN') {
      if (projectId === null) {
        // M19-3c: điều động về đơn vị — chỉ người điều động nhân viên toàn công ty.
        if (me.external || !can(me, 'DIEU_DONG_NHAN_VIEN', null)) throw new ForbiddenException('Bạn không có quyền điều động nhân viên về đơn vị (cần quyền DIEU_DONG_NHAN_VIEN toàn công ty).');
        return;
      }
      if (!can(me, 'DIEU_DONG_NHAN_VIEN', projectId)) throw new ForbiddenException('Bạn không có quyền điều động nhân viên về dự án này (cần quyền DIEU_DONG_NHAN_VIEN).');
      return;
    }
    if (projectId === null) throw new BadRequestException('Điều động máy, tổ đội, công nhân phải về một dự án.');
    const ok = can(me, 'DIEU_PHOI_SUA', projectId) || (kind !== 'MAY' && can(me, 'NHAN_CONG_DANH_MUC_SUA', projectId));
    if (!ok) throw new ForbiddenException(kind === 'MAY' ? 'Bạn không có quyền điều động máy về dự án này (cần quyền DIEU_PHOI_SUA).' : 'Bạn không có quyền điều động tổ đội, công nhân về dự án này.');
  }

  // ---------------------------------------------------------------- Danh sách, chi tiết

  /** Điều động chồng lên khoảng [tuNgay, denNgay] (mặc định 4 tuần từ hôm nay), lọc theo loại, đối tượng, dự án, trạng thái. */
  @Get('dieu-dong')
  async list(
    @CurrentUser() me: UserContext,
    @Query('tuNgay') fromText?: string,
    @Query('denNgay') toText?: string,
    @Query('loai') kind?: string,
    @Query('doiTuongId') targetId?: string,
    @Query('duAnId') projectId?: string,
    @Query('trangThai') status?: string,
    @Query('donViId') orgUnitId?: string,
  ) {
    this.requireView(me);
    const from = fromText ? zDate.parse(fromText) : today();
    const to = toText ? zDate.parse(toText) : new Date(from.getTime() + 27 * 86_400_000);
    if (from > to) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    const k = (KINDS as readonly string[]).includes(kind ?? '') ? (kind as ResourceKind) : null;
    const statuses = (status ?? '').split(',').filter((s): s is AssignmentStatus => (STATUSES as readonly string[]).includes(s));
    const rows: AssignmentRow[] = await this.prisma.forUser(me).resourceAssignment.findMany({
      where: {
        fromDate: { lte: to },
        AND: [
          { OR: [{ toDate: null }, { toDate: { gte: from } }] },
          ...(targetId && zUuid.safeParse(targetId).success ? [{ OR: [{ machineId: targetId }, { crewId: targetId }, { workerId: targetId }, { employeeId: targetId }] }] : []),
        ],
        ...(k ? { kind: k } : {}),
        ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
        ...(orgUnitId && zUuid.safeParse(orgUnitId).success ? { orgUnitId } : {}),
        ...(statuses.length ? { status: { in: statuses } } : { status: { not: 'HUY' } }),
      },
      orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
      take: 5000,
    });
    if (this.hrWide(me) && (!k || k === 'NHAN_VIEN')) {
      // Phòng nhân sự: điều động NHAN_VIEN mọi dự án (đọc không qua lớp lọc, chỉ loại NHAN_VIEN).
      const seen = new Set(rows.map((r) => r.id));
      const extra: AssignmentRow[] = await this.prisma.resourceAssignment.findMany({
        where: {
          kind: 'NHAN_VIEN', fromDate: { lte: to },
          AND: [{ OR: [{ toDate: null }, { toDate: { gte: from } }] }, ...(targetId && zUuid.safeParse(targetId).success ? [{ employeeId: targetId }] : [])],
          ...(projectId && zUuid.safeParse(projectId).success ? { projectId } : {}),
          ...(orgUnitId && zUuid.safeParse(orgUnitId).success ? { orgUnitId } : {}),
          ...(statuses.length ? { status: { in: statuses } } : { status: { not: 'HUY' } }),
        },
        orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
        take: 5000,
      });
      rows.push(...extra.filter((r) => !seen.has(r.id)));
      rows.sort((x, y) => x.fromDate.getTime() - y.fromDate.getTime() || x.createdAt.getTime() - y.createdAt.getTime());
    }
    return { tuNgay: iso(from), denNgay: iso(to), dieuDong: await this.views(me, rows) };
  }

  @Get('dieu-dong/:id')
  async detail(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireView(me);
    const row = await this.rowOr404(me, id);
    return (await this.views(me, [row]))[0];
  }

  // ---------------------------------------------------------------- Lập, sửa, chuyển trạng thái

  @Post('dieu-dong')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(CreateInput, body);
    const projectId = input.duAnId ?? null;
    const orgUnitId = input.donViId ?? null;
    if ((projectId === null) === (orgUnitId === null)) throw new BadRequestException('Phải chọn đúng một nơi đến: dự án hoặc đơn vị.');
    if (orgUnitId && input.loai !== 'NHAN_VIEN') throw new BadRequestException('Chỉ điều động nhân viên mới về đơn vị được; máy, tổ đội, công nhân điều động về dự án.');
    this.requireEdit(me, input.loai, projectId);
    const target = input.loai === 'MAY' ? input.mayId : input.loai === 'TO_DOI' ? input.toDoiId : input.loai === 'NHAN_VIEN' ? input.nhanVienId : input.congNhanId;
    const extra = [input.mayId, input.toDoiId, input.congNhanId, input.nhanVienId].filter(Boolean).length;
    if (!target || extra !== 1) throw new BadRequestException(`Điều động ${KIND_LABELS[input.loai]} phải chọn đúng một ${KIND_LABELS[input.loai]}.`);
    const problems: string[] = [];
    if (input.denNgay && input.denNgay < input.tuNgay) problems.push('Đến ngày không được trước từ ngày.');
    if (input.chiPhiVanChuyen != null && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) problems.push('Bạn không có quyền ghi chi phí vận chuyển (cần quyền DON_GIA_NOI_BO_XEM).');
    if (input.chiPhiVanChuyen != null && input.chiPhiVanChuyen < 0n) problems.push('Chi phí vận chuyển không được âm.');
    if (input.chiPhiVanChuyen != null && input.loai !== 'MAY') problems.push('Chi phí vận chuyển chỉ ghi cho điều động máy.');
    if (input.loai !== 'NHAN_VIEN' && EMPLOYEE_FIELDS.some((f) => input[f] != null)) problems.push('Tỷ lệ thời gian, vai trò, số quyết định chỉ ghi cho điều động nhân viên.');
    if (orgUnitId && input.vaiTroChuChot) problems.push('Vai trò chủ chốt chỉ ghi cho điều động về dự án.');
    problems.push(...(await this.targetProblems(input.loai, target)));
    if (projectId) {
      // Gọi riêng từng client (không gộp kiểu hợp) — kiểu hợp của hai client vượt độ sâu so sánh kiểu của TypeScript.
      const found = input.loai === 'NHAN_VIEN' && this.hrWide(me)
        ? await this.prisma.project.findUnique({ where: { id: projectId }, select: { id: true } })
        : await this.prisma.forUser(me).project.findUnique({ where: { id: projectId }, select: { id: true } });
      if (!found) throw new NotFoundException('Không tìm thấy dự án.');
    } else if (!(await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId! }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy đơn vị.');
    if (problems.length) throw new BadRequestException({ message: 'Điều động chưa hợp lệ.', chiTiet: problems });
    const status = input.trangThai ?? 'KE_HOACH';
    const draft = { id: '', kind: input.loai, targetId: target, fromDate: input.tuNgay, toDate: input.denNgay ?? null, timeShareBp: input.tyLeThoiGian ?? FULL_TIME_SHARE_BP };
    const conflicts = conflictsOf(draft, await assignmentsOf(this.prisma, input.loai, [target]));
    if (conflicts.length && status !== 'KE_HOACH') throw new ConflictException({ message: 'Còn trùng lịch nên chưa xác nhận được; lưu ở trạng thái kế hoạch rồi xử lý trùng trước.', trungLich: await this.conflictViews(me, conflicts) });
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.create({
        data: {
          projectId, orgUnitId, kind: input.loai, machineId: input.loai === 'MAY' ? target : null, crewId: input.loai === 'TO_DOI' ? target : null, workerId: input.loai === 'CONG_NHAN' ? target : null,
          employeeId: input.loai === 'NHAN_VIEN' ? target : null,
          fromDate: input.tuNgay, toDate: input.denNgay ?? null, status, note: input.ghiChu || null, transportCost: input.chiPhiVanChuyen ?? null, createdById: me.userId,
          ...(input.loai === 'NHAN_VIEN'
            ? { timeShareBp: input.tyLeThoiGian ?? FULL_TIME_SHARE_BP, keyRole: input.vaiTroChuChot ?? null, roleText: input.vaiTroGhiChu || null, decisionNo: input.soQuyetDinh || null }
            : {}),
        },
      });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: row.id, action: 'TAO', projectId, userId: me.userId, after: row });
      if (status === 'XAC_NHAN') await this.onEmployeeConfirmed(tx, row, me);
      return row;
    });
    if (status === 'XAC_NHAN') await this.notifyMove(created);
    return (await this.views(me, [created]))[0];
  }

  /** Sửa ngày, ghi chú, chi phí vận chuyển. Đổi dự án đến thì hủy và lập điều động mới. Điều động đang giữ chỗ không được sửa thành trùng. */
  @Patch('dieu-dong/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.rowOr404(me, id);
    this.requireEdit(me, before.kind, before.projectId);
    if (before.status === 'KET_THUC' || before.status === 'HUY') throw new ConflictException('Điều động đã kết thúc hoặc đã hủy nên không sửa được.');
    const input = parseInput(UpdateInput, body);
    const from = input.tuNgay ?? before.fromDate;
    const to = 'denNgay' in input ? (input.denNgay ?? null) : before.toDate;
    const problems: string[] = [];
    if (to && to < from) problems.push('Đến ngày không được trước từ ngày.');
    if (input.chiPhiVanChuyen !== undefined && !canAnywhere(me, 'DON_GIA_NOI_BO_XEM')) problems.push('Bạn không có quyền ghi chi phí vận chuyển (cần quyền DON_GIA_NOI_BO_XEM).');
    if (input.chiPhiVanChuyen != null && before.kind !== 'MAY') problems.push('Chi phí vận chuyển chỉ ghi cho điều động máy.');
    if (input.chiPhiVanChuyen != null && input.chiPhiVanChuyen < 0n) problems.push('Chi phí vận chuyển không được âm.');
    if (before.kind !== 'NHAN_VIEN' && EMPLOYEE_FIELDS.some((f) => input[f] != null)) problems.push('Tỷ lệ thời gian, vai trò, số quyết định chỉ ghi cho điều động nhân viên.');
    if (!before.projectId && input.vaiTroChuChot) problems.push('Vai trò chủ chốt chỉ ghi cho điều động về dự án.');
    if (problems.length) throw new BadRequestException({ message: 'Điều động chưa hợp lệ.', chiTiet: problems });
    const share = input.tyLeThoiGian ?? before.timeShareBp;
    if (HOLDING_STATUSES.includes(before.status)) {
      const conflicts = conflictsOf({ id, kind: before.kind, targetId: targetIdOf(before), fromDate: from, toDate: to, timeShareBp: share }, await assignmentsOf(this.prisma, before.kind, [targetIdOf(before)]));
      if (conflicts.length) throw new ConflictException({ message: 'Ngày mới trùng lịch với điều động khác của cùng đối tượng; điều động đã xác nhận không sửa thành trùng được.', trungLich: await this.conflictViews(me, conflicts) });
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.update({
        where: { id },
        data: {
          fromDate: from, toDate: to, ...('ghiChu' in input ? { note: input.ghiChu || null } : {}), ...(input.chiPhiVanChuyen !== undefined ? { transportCost: input.chiPhiVanChuyen } : {}),
          ...(input.tyLeThoiGian !== undefined ? { timeShareBp: input.tyLeThoiGian } : {}), ...('vaiTroChuChot' in input ? { keyRole: input.vaiTroChuChot ?? null } : {}),
          ...('vaiTroGhiChu' in input ? { roleText: input.vaiTroGhiChu || null } : {}), ...('soQuyetDinh' in input ? { decisionNo: input.soQuyetDinh || null } : {}),
        },
      });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: id, action: 'SUA', projectId: before.projectId, userId: me.userId, before, after: row });
      await this.onEmployeeEdited(tx, before, row, me);
      return row;
    });
    return (await this.views(me, [after]))[0];
  }

  /**
   * Chuyển trạng thái. XAC_NHAN, DANG_O: không còn trùng lịch. KET_THUC: ghi đến ngày (mặc định hôm nay, không sau đến ngày đã có).
   * Xác nhận điều động máy, tổ đội: báo chỉ huy trưởng dự án đi và dự án đến.
   */
  @Post('dieu-dong/:id/chuyen')
  async transition(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const before = await this.rowOr404(me, id);
    this.requireEdit(me, before.kind, before.projectId);
    const input = parseInput(TransitionInput, body);
    const to = input.trangThai as AssignmentStatus;
    const problem = assignmentTransitionProblem(before.status, to);
    if (problem) throw new ConflictException(problem);
    let toDate = before.toDate;
    if (to === 'KET_THUC') {
      const end = input.ngay ?? today();
      if (end < before.fromDate) throw new BadRequestException('Ngày kết thúc không được trước từ ngày của điều động.');
      if (!toDate || end < toDate) toDate = end;
    }
    if (to === 'XAC_NHAN' || to === 'DANG_O') {
      const conflicts = conflictsOf(toLike(before), await assignmentsOf(this.prisma, before.kind, [targetIdOf(before)]));
      if (conflicts.length) throw new ConflictException({ message: 'Còn trùng lịch với điều động khác của cùng đối tượng nên chưa xác nhận được.', trungLich: await this.conflictViews(me, conflicts) });
    }
    const after = await this.prisma.$transaction(async (tx) => {
      const row = await tx.resourceAssignment.update({ where: { id }, data: { status: to, toDate, ...(input.ghiChu ? { note: input.ghiChu } : {}) } });
      await writeAudit(tx, { entityType: 'ResourceAssignment', entityId: id, action: 'DOI_TRANG_THAI', projectId: before.projectId, userId: me.userId, before: { trangThai: before.status }, after: { trangThai: to, denNgay: iso(toDate) } });
      if (to === 'XAC_NHAN') await this.onEmployeeConfirmed(tx, row, me);
      if (to === 'KET_THUC') await this.onEmployeeEnded(tx, row, me);
      return row;
    });
    if (to === 'XAC_NHAN') await this.notifyMove(after);
    return (await this.views(me, [after]))[0];
  }

  /**
   * M19-3 (docs/52 mục 4.3, kiểm thử M19 số 7): áp vai trò ĐỀ XUẤT cho tài khoản của nhân viên ở dự án của điều động. Chỉ người có
   * NGUOI_DUNG_QUAN_LY (toàn công ty) bấm áp; chỉ áp được vai trò đang được đề xuất. Phần mềm không tự gán.
   */
  @Post('dieu-dong/:id/ap-vai-tro')
  async applyRole(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    if (me.external || !can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ người quản lý người dùng (toàn công ty) áp được vai trò.');
    const input = parseInput(ApplyRoleInput, body);
    const row = zUuid.safeParse(id).success ? await this.prisma.resourceAssignment.findUnique({ where: { id } }) : null;
    if (!row || row.kind !== 'NHAN_VIEN') throw new NotFoundException('Không tìm thấy điều động nhân viên.');
    if (!row.projectId) throw new ConflictException('Điều động về đơn vị không có vai trò theo dự án để áp.');
    const suggestion = await this.roleSuggestion(row);
    if (!suggestion || !suggestion.vaiTro.includes(input.vaiTro)) throw new ConflictException('Vai trò này không nằm trong đề xuất của điều động (điều động chưa xác nhận, nhân viên chưa có tài khoản, hoặc đã có vai trò).');
    const created = await this.prisma.$transaction(async (tx) => {
      const ra = await tx.roleAssignment.create({ data: { userId: suggestion.taiKhoanId, role: input.vaiTro as 'CHI_HUY_TRUONG', projectId: row.projectId } });
      await writeAudit(tx, { entityType: 'RoleAssignment', entityId: ra.id, action: 'TAO', projectId: row.projectId, userId: me.userId, after: { ...ra, tuDieuDong: row.id } });
      return ra;
    });
    await onRoleChanged(this.prisma, created.userId, created.projectId, me.userId);
    return { id: created.id, taiKhoanId: created.userId, vaiTro: created.role, duAnId: created.projectId };
  }

  // ---------------------------------------------------------------- M19-3c: tệp quyết định điều động nhân viên

  /**
   * Đính tệp quyết định điều động (docs/52 mục 3.3) vào điều động NHAN_VIEN. Người lập, sửa được điều động đó đính được. Tệp lưu ở bảng
   * tệp hồ sơ của nhân viên (nhóm QUYET_DINH), không thuộc dự án — tải qua `nhan-vien/tep/:fileId` (có nhật ký truy cập HO_SO_NHAN_SU).
   */
  @Post('dieu-dong/:id/tep-quyet-dinh')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: EMPLOYEE_FILE_MAX_BYTES } }))
  async uploadDecision(@CurrentUser() me: UserContext, @Param('id') id: string, @UploadedFile() file: UploadedBlob | undefined) {
    const row = await this.rowOr404(me, id);
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId) throw new BadRequestException('Tệp quyết định điều động chỉ đính vào điều động nhân viên.');
    this.requireEdit(me, row.kind, row.projectId);
    if (row.status === 'HUY') throw new ConflictException('Điều động đã hủy nên không đính tệp được.');
    const saved = await storeEmployeeFile(this.prisma, { employeeId: row.employeeId, fileGroup: DECISION_FILE_GROUP, file, userId: me.userId, assignmentId: row.id, projectId: row.projectId });
    return employeeFileView(saved);
  }

  /** Danh sách tệp quyết định của điều động NHAN_VIEN: người lập, sửa được điều động, người xem hồ sơ toàn công ty, hoặc chính nhân viên. */
  @Get('dieu-dong/:id/tep-quyet-dinh')
  async decisionFiles(@CurrentUser() me: UserContext, @Param('id') id: string) {
    const row = await this.rowOr404(me, id);
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId) return [];
    if (!(await canSeeDecisionFiles(this.prisma, me, row))) throw new ForbiddenException('Bạn không có quyền xem tệp quyết định của điều động này.');
    const rows = await this.prisma.employeeFile.findMany({ where: { assignmentId: row.id }, orderBy: { createdAt: 'desc' } });
    return rows.map(employeeFileView);
  }

  // ---------------------------------------------------------------- Nơi đang ở, sắp về – sắp đi

  /** Nơi máy, tổ, công nhân đang ở tại ngày (mặc định hôm nay) — chỉ đối tượng đang ở dự án người xem được thấy. */
  @Get('noi-o')
  async whereabouts(@CurrentUser() me: UserContext, @Query('ngay') dayText?: string, @Query('loai') kind?: string) {
    this.requireView(me);
    const at = dayText ? zDate.parse(dayText) : today();
    const k = (KINDS as readonly string[]).includes(kind ?? '') ? (kind as ResourceKind) : null;
    const rows: AssignmentRow[] = await this.prisma.forUser(me).resourceAssignment.findMany({
      where: { status: { in: [...HOLDING_STATUSES] }, fromDate: { lte: at }, OR: [{ toDate: null }, { toDate: { gte: at } }], ...(k ? { kind: k } : {}) },
    });
    const likes = rows.map(toLike);
    const seen = new Map<string, AssignmentLike>();
    for (const a of likes) {
      const key = `${a.kind}:${a.targetId}`;
      if (seen.has(key)) continue;
      const projectId = locationAt(likes.filter((x) => x.kind === a.kind && x.targetId === a.targetId), at);
      if (projectId) seen.set(key, { ...a, projectId });
    }
    return { ngay: iso(at), noiO: [...seen.values()].map((a) => ({ loai: a.kind, doiTuongId: a.targetId, duAnId: orgUnitOfKey(a.projectId) ? null : a.projectId, donViId: orgUnitOfKey(a.projectId) })) };
  }

  /** Khối "Sắp về – sắp đi" của một dự án: máy, tổ, người được điều đến hoặc điều đi khỏi dự án trong 14 ngày tới (tính cả hôm nay). */
  @Get('du-an/:id/sap-ve-sap-di')
  async upcoming(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('ngay') dayText?: string) {
    if (!zUuid.safeParse(projectId).success || !can(me, 'DU_AN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem dự án này.');
    const at = dayText ? zDate.parse(dayText) : today();
    const end = new Date(at.getTime() + (UPCOMING_DAYS - 1) * 86_400_000);
    // Điều động liên quan: về dự án này, hoặc của đối tượng đang ở dự án này (để biết sắp điều đi đâu). Đọc không lọc phạm vi, chỉ đưa ra
    // kết luận; dự án đích người xem không thấy thì ghi "dự án khác".
    const mine: AssignmentRow[] = await this.prisma.resourceAssignment.findMany({ where: { projectId, status: { notIn: ['HUY'] }, fromDate: { lte: end } } });
    const targets = (k: ResourceKind) => [...new Set(mine.filter((a) => a.kind === k).map(targetIdOf))];
    const related = [
      ...(await assignmentsOf(this.prisma, 'MAY', targets('MAY'))), ...(await assignmentsOf(this.prisma, 'TO_DOI', targets('TO_DOI'))), ...(await assignmentsOf(this.prisma, 'CONG_NHAN', targets('CONG_NHAN'))),
      ...(await assignmentsOf(this.prisma, 'NHAN_VIEN', targets('NHAN_VIEN'))),
    ];
    const moves = upcomingMovements(related, projectId, at, UPCOMING_DAYS);
    const names = await this.targetNames(moves.map((m) => m.assignment.row));
    const projects = await this.projectNames(me, moves.map((m) => m.assignment.projectId));
    const units = await this.orgUnitNames(moves.map((m) => m.assignment.projectId));
    return {
      tuNgay: iso(at),
      denNgay: iso(end),
      muc: moves.map((m) => ({
        huong: m.huong, ngay: iso(m.ngay), dieuDongId: m.assignment.id, loai: m.assignment.kind, doiTuongId: m.assignment.targetId, tenDoiTuong: names.get(`${m.assignment.kind}:${m.assignment.targetId}`) ?? '',
        trangThai: m.assignment.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[m.assignment.status], duAnDen: m.assignment.projectId === projectId ? null : (projects.get(m.assignment.projectId) ?? { id: null, ma: 'Dự án khác', ten: null }),
        donViDen: units.get(m.assignment.projectId) ?? null,
        ghiChu: m.assignment.projectId === projectId ? m.assignment.row.note : null,
      })),
    };
  }

  /**
   * M19-3b (docs/52 mục 4.10): thẻ gọn nhân viên cho người có vai trò ở dự án — những người ĐANG hoặc SẮP điều động về dự án (điều động
   * đã xác nhận hoặc đang ở, chưa qua ngày kết thúc). Chỉ họ tên, mã, chức danh, khoảng ngày, vai trò, tỷ lệ thời gian; không có dữ liệu
   * riêng tư, lương. Chứng chỉ còn hạn đọc từ hồ sơ chứng chỉ (việc M19-7) — chưa có thì trả null.
   */
  @Get('du-an/:id/nhan-vien-the-gon')
  async employeeCards(@CurrentUser() me: UserContext, @Param('id') projectId: string, @Query('ngay') dayText?: string) {
    if (me.external || !zUuid.safeParse(projectId).success || !can(me, 'DU_AN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem dự án này.');
    const at = dayText ? zDate.parse(dayText) : today();
    const rows = await this.prisma.resourceAssignment.findMany({
      where: { projectId, kind: 'NHAN_VIEN', employeeId: { not: null }, status: { in: [...HOLDING_STATUSES] }, OR: [{ toDate: null }, { toDate: { gte: at } }] },
      orderBy: [{ fromDate: 'asc' }],
      select: { id: true, employeeId: true, fromDate: true, toDate: true, status: true, keyRole: true, roleText: true, timeShareBp: true },
    });
    const employeeIds = [...new Set(rows.map((r) => r.employeeId!))];
    const employees = await this.prisma.employee.findMany({ where: { id: { in: employeeIds } }, select: { id: true, code: true, fullName: true, jobTitle: { select: { name: true } } } });
    const byId = new Map(employees.map((e) => [e.id, e]));
    return {
      ngay: iso(at),
      nhanVien: employeeIds.flatMap((eid) => {
        const e = byId.get(eid);
        if (!e) return [];
        const mine = rows.filter((r) => r.employeeId === eid);
        return [{
          nhanVienId: e.id, ma: e.code, hoTen: e.fullName, chucDanh: e.jobTitle?.name ?? null,
          dangO: mine.some((r) => r.fromDate <= at),
          dieuDong: mine.map((r) => ({
            dieuDongId: r.id, tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[r.status],
            vaiTro: r.keyRole ? (KEY_ROLE_LABELS[r.keyRole] ?? r.keyRole) : r.roleText, tyLeThoiGian: r.timeShareBp,
          })),
          chungChiConHan: null,
        }];
      }),
      ghiChu: 'Chứng chỉ còn hạn hiện khi có hồ sơ chứng chỉ nhân viên (việc M19-7).',
    };
  }

  // ---------------------------------------------------------------- Nội bộ

  private async rowOr404(me: UserContext, id: string): Promise<AssignmentRow> {
    if (!zUuid.safeParse(id).success) throw new NotFoundException('Không tìm thấy điều động.');
    let row: AssignmentRow | null = await this.prisma.forUser(me).resourceAssignment.findUnique({ where: { id } });
    if (!row && this.hrWide(me)) {
      const any = await this.prisma.resourceAssignment.findUnique({ where: { id } });
      row = any?.kind === 'NHAN_VIEN' ? any : null;
    }
    if (!row) throw new NotFoundException('Không tìm thấy điều động.');
    return row;
  }

  private async targetProblems(kind: ResourceKind, id: string): Promise<string[]> {
    if (kind === 'MAY') {
      const m = await this.prisma.machine.findUnique({ where: { id }, select: { status: true } });
      if (!m) return ['Không tìm thấy máy.'];
      return m.status === 'NGUNG_DUNG' || m.status === 'DA_TRA' ? ['Máy đã ngừng dùng hoặc đã trả nên không điều động được.'] : [];
    }
    if (kind === 'TO_DOI') {
      const c = await this.prisma.crew.findUnique({ where: { id }, select: { active: true } });
      if (!c) return ['Không tìm thấy tổ đội.'];
      return c.active ? [] : ['Tổ đội đã ngừng dùng nên không điều động được.'];
    }
    if (kind === 'NHAN_VIEN') {
      const e = await this.prisma.employee.findUnique({ where: { id }, select: { status: true } });
      if (!e) return ['Không tìm thấy nhân viên.'];
      return e.status === 'DA_NGHI' ? ['Nhân viên đã nghỉ việc nên không điều động được.'] : [];
    }
    const w = await this.prisma.worker.findUnique({ where: { id }, select: { id: true } });
    return w ? [] : ['Không tìm thấy công nhân.'];
  }

  private async targetNames(rows: readonly AssignmentRow[]): Promise<Map<string, string>> {
    const ids = (k: ResourceKind) => [...new Set(rows.filter((r) => r.kind === k).map(targetIdOf))];
    const [machines, crews, workers, employees] = await Promise.all([
      ids('MAY').length ? this.prisma.machine.findMany({ where: { id: { in: ids('MAY') } }, select: { id: true, code: true, name: true } }) : [],
      ids('TO_DOI').length ? this.prisma.crew.findMany({ where: { id: { in: ids('TO_DOI') } }, select: { id: true, code: true, name: true } }) : [],
      ids('CONG_NHAN').length ? this.prisma.worker.findMany({ where: { id: { in: ids('CONG_NHAN') } }, select: { id: true, code: true, fullName: true } }) : [],
      ids('NHAN_VIEN').length ? this.prisma.employee.findMany({ where: { id: { in: ids('NHAN_VIEN') } }, select: { id: true, code: true, fullName: true } }) : [],
    ]);
    return new Map([
      ...machines.map((m) => [`MAY:${m.id}`, `${m.code} – ${m.name}`] as const),
      ...crews.map((c) => [`TO_DOI:${c.id}`, `${c.code} – ${c.name}`] as const),
      ...workers.map((w) => [`CONG_NHAN:${w.id}`, `${w.code} – ${w.fullName}`] as const),
      ...employees.map((e) => [`NHAN_VIEN:${e.id}`, `${e.code} – ${e.fullName}`] as const),
    ]);
  }

  /** Mã, tên dự án — chỉ dự án người xem được thấy (còn lại không có trong bảng, nơi gọi ghi "dự án khác"). */
  private async projectNames(me: UserContext, ids: readonly (string | null)[]): Promise<Map<string, { id: string; ma: string; ten: string }>> {
    const visible = this.hrWide(me) ? 'ALL' : projectsWith(me, 'DU_AN_XEM');
    const wanted = [...new Set(ids)].filter((id): id is string => id !== null && !orgUnitOfKey(id) && inProjectSet(visible, id));
    if (!wanted.length) return new Map();
    const rows = await this.prisma.project.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((p) => [p.id, { id: p.id, ma: p.code, ten: p.name }]));
  }

  /**
   * M19-3c: tên đơn vị của các khóa nơi đến `DON_VI:<mã>` (đơn vị là danh mục toàn công ty, không thuộc dự án). Khóa → { id, ma, ten }.
   */
  private async orgUnitNames(keys: readonly string[]): Promise<Map<string, { id: string; ma: string; ten: string }>> {
    const ids = [...new Set(keys.map(orgUnitOfKey).filter((x): x is string => x !== null))];
    if (!ids.length) return new Map();
    const rows = await this.prisma.orgUnit.findMany({ where: { id: { in: ids } }, select: { id: true, code: true, name: true } });
    return new Map(rows.map((u) => [`DON_VI:${u.id}`, { id: u.id, ma: u.code, ten: u.name }]));
  }

  private async conflictViews(me: UserContext, conflicts: readonly (AssignmentLike & { row: AssignmentRow })[]) {
    const projects = await this.projectNames(me, conflicts.map((c) => c.projectId));
    const units = await this.orgUnitNames(conflicts.map((c) => c.projectId));
    return conflicts.map((c) => {
      const p = projects.get(c.projectId);
      const u = units.get(c.projectId);
      // Điều động về đơn vị: người được xem điều động nhân viên toàn công ty thấy mã điều động; người khác chỉ thấy tên đơn vị.
      if (u) return { dieuDongId: this.hrWide(me) ? c.id : null, duAn: `đơn vị ${u.ma} – ${u.ten}`, tuNgay: iso(c.fromDate), denNgay: iso(c.toDate), trangThai: c.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[c.status] };
      return { dieuDongId: p ? c.id : null, duAn: p ? `${p.ma} – ${p.ten}` : 'dự án khác', tuNgay: iso(c.fromDate), denNgay: iso(c.toDate), trangThai: c.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[c.status] };
    });
  }

  private async views(me: UserContext, rows: readonly AssignmentRow[]) {
    const showMoney = canAnywhere(me, 'DON_GIA_NOI_BO_XEM');
    const names = await this.targetNames(rows);
    const projects = await this.projectNames(me, rows.map((r) => r.projectId));
    const units = await this.orgUnitNames(rows.map((r) => (r.orgUnitId ? `DON_VI:${r.orgUnitId}` : '')));
    const byKind = async (k: ResourceKind) => assignmentsOf(this.prisma, k, [...new Set(rows.filter((r) => r.kind === k).map(targetIdOf))]);
    const all = [...(await byKind('MAY')), ...(await byKind('TO_DOI')), ...(await byKind('CONG_NHAN')), ...(await byKind('NHAN_VIEN'))];
    return Promise.all(
      rows.map(async (r) => {
        const like = toLike(r);
        const conflicts = r.status === 'HUY' || r.status === 'KET_THUC' ? [] : conflictsOf(like, all);
        const p = r.projectId ? projects.get(r.projectId) : undefined;
        const u = r.orgUnitId ? units.get(`DON_VI:${r.orgUnitId}`) : undefined;
        return {
          id: r.id, loai: r.kind, doiTuongId: like.targetId, tenDoiTuong: names.get(`${r.kind}:${like.targetId}`) ?? '', duAnId: r.projectId, maDuAn: p?.ma ?? null, tenDuAn: p?.ten ?? null,
          donViId: r.orgUnitId, maDonVi: u?.ma ?? null, tenDonVi: u?.ten ?? null,
          tuNgay: iso(r.fromDate), denNgay: iso(r.toDate), trangThai: r.status, nhanTrangThai: ASSIGNMENT_STATUS_LABELS[r.status], ghiChu: r.note,
          chiPhiVanChuyen: showMoney ? r.transportCost : null, duocXemTien: showMoney, trungLich: await this.conflictViews(me, conflicts), ghiLuc: r.createdAt,
          ...(r.kind === 'NHAN_VIEN'
            ? {
              tyLeThoiGian: r.timeShareBp, vaiTroChuChot: r.keyRole, nhanVaiTroChuChot: r.keyRole ? (KEY_ROLE_LABELS[r.keyRole] ?? r.keyRole) : null, vaiTroGhiChu: r.roleText, soQuyetDinh: r.decisionNo,
              deXuatVaiTro: await this.roleSuggestion(r), nhacGoVaiTro: await this.roleRemovalHint(r),
            }
            : {}),
        };
      }),
    );
  }

  /** Máy, tổ đội vừa được xác nhận về dự án: báo chỉ huy trưởng dự án đến và dự án nơi đối tượng ở ngay trước ngày bắt đầu (nếu khác). */
  private async notifyMove(row: AssignmentRow): Promise<void> {
    if (row.kind === 'CONG_NHAN' || row.kind === 'NHAN_VIEN' || !row.projectId) return;
    const toProject = row.projectId;
    // Dự án đi: nơi đối tượng ở ngay trước ngày bắt đầu — kể cả điều động vừa kết thúc ngày đó (kết thúc để đi nơi khác).
    const others = (await assignmentsOf(this.prisma, row.kind, [targetIdOf(row)])).filter((a) => a.id !== row.id).map((a) => (a.status === 'KET_THUC' ? { ...a, status: 'DANG_O' as const } : a));
    const fromProject = locationAt(others, dayBefore(row.fromDate));
    if (fromProject === toProject) return;
    const names = await this.targetNames([row]);
    const projects = await this.prisma.project.findMany({ where: { id: { in: [toProject, ...(fromProject ? [fromProject] : [])] } }, select: { id: true, code: true } });
    const code = (id: string) => projects.find((p) => p.id === id)?.code ?? '';
    const what = `${row.kind === 'MAY' ? 'Máy' : 'Tổ'} ${names.get(`${row.kind}:${targetIdOf(row)}`) ?? ''}`;
    const message = `${what} được điều động ${fromProject ? `từ dự án ${code(fromProject)} ` : ''}về dự án ${code(toProject)} từ ngày ${vnDate(row.fromDate)}${row.toDate ? ` đến ${vnDate(row.toDate)}` : ''}.`;
    await notifyChiefs(this.prisma, { projectIds: [toProject, ...(fromProject ? [fromProject] : [])], assignmentId: row.id, message, dueDate: row.fromDate, eventKey: `XAC_NHAN:${row.updatedAt.getTime()}` });
  }

  // ---------------------------------------------------------------- M19-3: điều động nhân viên

  /** Xác nhận điều động NHAN_VIEN có vai trò chủ chốt: tạo/cập nhật KeyPersonnel nối hồ sơ (PL-09, PL-43 đọc từ hồ sơ). */
  private async onEmployeeConfirmed(tx: unknown, row: AssignmentRow, me: UserContext): Promise<void> {
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId || !row.keyRole || !row.projectId) return;
    await syncKeyPersonnel(tx, { projectId: row.projectId, employeeId: row.employeeId, keyRole: row.keyRole, decisionNo: row.decisionNo, userId: me.userId, at: today() });
  }

  /**
   * M19-3b (docs/52 mục 4.3): sửa điều động NHAN_VIEN đang giữ chỗ (XAC_NHAN, DANG_O).
   * - Đổi vai trò chủ chốt hoặc số quyết định: đồng bộ lại dòng KeyPersonnel của vai trò mới (điền lại từ hồ sơ, đưa về CHO_DANH_GIA như
   *   khi xác nhận). Dòng của vai trò cũ GIỮ NGUYÊN (là hồ sơ đánh giá PL-09 đã có); người có NHAN_SU_DANH_GIA xử lý dòng đó — phần mềm không
   *   tự xóa hay gỡ nối.
   * - Đổi ngày hoặc vai trò: sinh lại công trình đã làm (dòng nguồn điều động không sửa tay, sửa điều động thì sinh lại).
   */
  private async onEmployeeEdited(tx: unknown, before: AssignmentRow, row: AssignmentRow, me: UserContext): Promise<void> {
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId || !row.projectId || !HOLDING_STATUSES.includes(row.status)) return;
    const keyChanged = before.keyRole !== row.keyRole || before.decisionNo !== row.decisionNo;
    if (keyChanged && row.keyRole) {
      await syncKeyPersonnel(tx, { projectId: row.projectId, employeeId: row.employeeId, keyRole: row.keyRole, decisionNo: row.decisionNo, userId: me.userId, at: today() });
    }
    await rebuildDispatchHistory(tx, { employeeId: row.employeeId, projectId: row.projectId, userId: me.userId, at: today() });
  }

  /**
   * Kết thúc điều động NHAN_VIEN: sinh lại công trình đã làm nguồn DIEU_DONG của nhân viên ở dự án (gộp điều động liền nhau cùng vai trò);
   * người có tài khoản còn vai trò ở dự án thì nhắc người quản lý người dùng gỡ (không tự gỡ).
   */
  private async onEmployeeEnded(tx: unknown, row: AssignmentRow, me: UserContext): Promise<void> {
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId || !row.projectId) return;
    const projectId = row.projectId;
    await rebuildDispatchHistory(tx, { employeeId: row.employeeId, projectId, userId: me.userId, at: today() });
    const hint = await this.roleRemovalHint(row, tx as PrismaService);
    if (!hint) return;
    const db = tx as PrismaService;
    const managerRoles = (Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]).filter((r) => ROLE_PERMISSIONS[r].includes('NGUOI_DUNG_QUAN_LY'));
    const admins = await db.roleAssignment.findMany({ where: { projectId: null, orgUnitId: null, role: { in: managerRoles } }, select: { userId: true } });
    const project = await db.project.findUnique({ where: { id: projectId }, select: { code: true } });
    for (const userId of [...new Set(admins.map((a) => a.userId))]) {
      const key = `DIEU_DONG_GO_VAI_TRO:${row.id}`;
      if (await db.reminderNotification.findUnique({ where: { userId_key: { userId, key } }, select: { id: true } })) continue;
      await db.reminderNotification.create({
        data: {
          userId, projectId, key, kind: 'NHAN_SU', entityId: row.id, level: 'MOC', milestone: null, channels: ['UNG_DUNG'], dueDate: row.toDate ?? today(),
          message: `${hint.hoTen} đã kết thúc điều động ở dự án ${project?.code ?? ''}; tài khoản còn vai trò ${hint.vaiTro.join(', ')} ở dự án này — xem xét gỡ (phần mềm không tự gỡ).`,
        },
      });
    }
  }

  /** Vai trò ĐỀ XUẤT theo chức danh cho điều động NHAN_VIEN đã xác nhận hoặc đang ở, khi nhân viên có tài khoản (không tự gán). */
  private async roleSuggestion(row: AssignmentRow): Promise<{ taiKhoanId: string; vaiTro: string[] } | null> {
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId || !row.projectId || !HOLDING_STATUSES.includes(row.status)) return null;
    const e = await this.prisma.employee.findUnique({ where: { id: row.employeeId }, select: { userId: true, jobTitle: { select: { code: true } } } });
    if (!e?.userId) return null;
    const existing = await this.prisma.roleAssignment.findMany({ where: { userId: e.userId, projectId: row.projectId }, select: { role: true } });
    const roles = suggestedRoles((await nhanSuConfig(this.prisma)).anhXaChucDanhVaiTro, e.jobTitle?.code ?? null, existing.map((r) => r.role));
    return roles.length ? { taiKhoanId: e.userId, vaiTro: roles } : null;
  }

  /** Điều động NHAN_VIEN đã kết thúc mà tài khoản còn vai trò ở dự án (và không còn điều động khác giữ chỗ ở đó): nhắc gỡ. */
  private async roleRemovalHint(row: AssignmentRow, db: PrismaService = this.prisma): Promise<{ hoTen: string; vaiTro: string[] } | null> {
    if (row.kind !== 'NHAN_VIEN' || !row.employeeId || !row.projectId || row.status !== 'KET_THUC') return null;
    const e = await db.employee.findUnique({ where: { id: row.employeeId }, select: { userId: true, fullName: true } });
    if (!e?.userId) return null;
    const still = await db.resourceAssignment.count({ where: { kind: 'NHAN_VIEN', employeeId: row.employeeId, projectId: row.projectId, status: { in: [...HOLDING_STATUSES] } } });
    if (still) return null;
    const roles = await db.roleAssignment.findMany({ where: { userId: e.userId, projectId: row.projectId }, select: { role: true } });
    return roles.length ? { hoTen: e.fullName, vaiTro: roles.map((r) => r.role) } : null;
  }
}

