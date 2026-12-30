// SX-1 (docs/73): ghim lỗi an toàn, vệ sinh, chất lượng trên ảnh 360 và tạo phiếu khắc phục (dùng lại SiteIssue M10).
// - Mọi truy vấn đi qua PrismaService.forUser(me) (IAM-01).
// - Không tạo bảng phiếu thứ hai: mỗi ghim gắn một SiteIssue thật để hưởng sẵn luồng giao người, hạn, nhắc hạn,
//   ảnh sau khắc phục (SiteIssueFix), đóng/trả lại và IAM-02 (người mở không tự đóng tồn tại chất lượng).
import { randomUUID } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { rolesWithPermission } from '../approvals/approval-doc-types.js';
import { activeRoleAssignments } from '../approvals/approval-service.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { ISSUE_SEVERITIES, numberOf, selfCloseBlocked } from '../fieldwork/fieldwork-calc.js';
import { dueView, fieldworkConfig, linkProblems, projectOr404, userNames, zOptionalText } from '../fieldwork/fieldwork-queries.js';
import { seedPartyStatus } from '../fieldwork/party-status.js';
import { ISSUE_FIX_PHOTO, ISSUE_PHOTO } from '../fieldwork/site-issues.controller.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { spotKeyOf } from './equirect.js';
import './pin-sources.js';
import { bpToSphericalDeg, defaultPinLocation, matchAssigneeByText, PIN_360_KINDS, pinKindToIssueKind, summarize360Pins, type Pin360Kind } from './photo360-pins.js';

const ISSUE_STATUSES = ['MO', 'DA_SUA', 'DONG', 'HUY'] as const;
const zBp = z.number().int().min(0).max(10_000);

const CreatePinInput = z.object({
  xPhanVan: zBp,
  yPhanVan: zBp,
  loai: z.enum(PIN_360_KINDS),
  ghiChu: zOptionalText(2000),
  /** Tùy chọn: gắn một tồn tại đã có của cùng dự án. Nếu bỏ trống thì tạo luôn phiếu khắc phục mới. */
  tonTaiId: zUuid.nullable().optional(),
  /** Các trường của phiếu khắc phục mới (bắt buộc khi không truyền tonTaiId). */
  mucDo: z.enum(ISSUE_SEVERITIES).optional(),
  tieuDe: z.string().trim().max(300).optional(),
  moTa: zOptionalText(5000),
  viTri: z.string().trim().max(300).optional(),
  hangMucId: zUuid.nullable().optional(),
  nguoiXuLyId: zUuid.nullable().optional(),
  nguoiChiuTrachNhiem: z.string().trim().max(200).optional(),
  doiTacChiuTrachNhiemId: zUuid.nullable().optional(),
  hanSua: zDate.optional(),
});

const UpdatePinInput = z.object({
  xPhanVan: zBp.optional(),
  yPhanVan: zBp.optional(),
  loai: z.enum(PIN_360_KINDS).optional(),
  ghiChu: zOptionalText(2000),
  nguoiXuLyId: zUuid.nullable().optional(),
});

type PinRowWithRelations = {
  id: string;
  projectId: string;
  photoId: string;
  xBp: number;
  yBp: number;
  kind: Pin360Kind;
  siteIssueId: string;
  assigneeUserId: string | null;
  note: string | null;
  createdById: string | null;
  createdAt: Date;
  photo: { id: string; spotKey: string; capturedOn: Date; revisionId: string };
  siteIssue: {
    id: string;
    number: string;
    kind: string;
    severity: string;
    title: string;
    description: string | null;
    location: string;
    wbsNodeId: string | null;
    responsibleName: string;
    responsiblePartnerId: string | null;
    dueDate: Date;
    status: string;
    fixNote: string | null;
    fixedById: string | null;
    fixedAt: Date | null;
    reopenCount: number;
    lastRejectNote: string | null;
    closeNote: string | null;
    closedById: string | null;
    closedAt: Date | null;
    cancelReason: string | null;
    createdById: string | null;
    createdAt: Date;
  };
};

@Controller()
export class Photo360PinsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Danh sách tài khoản nội bộ có quyền báo đã sửa ở dự án (hoặc toàn công ty) để chọn người giao khắc phục. Không trả dữ liệu nhạy cảm. */
  @Get('du-an/:projectId/anh-360/nguoi-giao')
  async assignees(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    // GY-0029: chỉ liệt kê người có quyền báo đã sửa (TON_TAI_SUA) ở dự án — giao cho người không có quyền thì phiếu không ai khắc phục được.
    const roles = await this.fixerRoles(projectId);
    const userIds = [...new Set(roles.map((r) => r.userId))];
    if (!userIds.length) return [];
    // Người có vai trò ở chính dự án lên trước, rồi mới tới người có vai trò toàn công ty; giới hạn 200 cắt sau khi xếp, để người của
    // dự án không bị tài khoản toàn công ty (có thể rất nhiều) đẩy ra khỏi danh sách.
    const members = new Set(roles.filter((r) => r.projectId === projectId).map((r) => r.userId));
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, active: true, external: false },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    });
    const ordered = [...users.filter((u) => members.has(u.id)), ...users.filter((u) => !members.has(u.id))].slice(0, 200);
    return ordered.map((u) => ({ id: u.id, hoTen: u.fullName }));
  }

  /** Toàn bộ ghim lỗi trên ảnh 360 của một dự án (lọc theo loại, trạng thái, điểm, ảnh, người xử lý) kèm tổng hợp KPI. */
  @Get('du-an/:projectId/anh-360/ghim')
  async listByProject(
    @CurrentUser() me: UserContext,
    @Param('projectId') projectId: string,
    @Query('loai') kind?: string,
    @Query('trangThai') status?: string,
    @Query('anh360Id') photoId?: string,
    @Query('diem') spot?: string,
    @Query('nguoiXuLyId') assigneeId?: string,
    @Query('ngay') ngay?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    await projectOr404(scoped, projectId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.sitePhoto360Pin.findMany({
      where: {
        projectId,
        ...(PIN_360_KINDS.includes(kind as Pin360Kind) ? { kind: kind as Pin360Kind } : {}),
        ...(photoId && zUuid.safeParse(photoId).success ? { photoId } : {}),
        ...(assigneeId && zUuid.safeParse(assigneeId).success ? { assigneeUserId: assigneeId } : {}),
        ...(spot?.trim() ? { photo: { spotKey: spotKeyOf(spot) } } : {}),
        ...(ISSUE_STATUSES.includes(status as (typeof ISSUE_STATUSES)[number])
          ? { siteIssue: { status: status as (typeof ISSUE_STATUSES)[number] } }
          : {}),
      },
      include: {
        photo: { select: { id: true, spotKey: true, capturedOn: true, revisionId: true } },
        siteIssue: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const ghim = await this.formatPins(scoped, me, rows as PinRowWithRelations[], at);
    return { ...summarize360Pins(ghim.map((g) => g.phieu)), ghim };
  }

  /** Danh sách ghim lỗi của một ảnh 360 cụ thể. */
  @Get('anh-360/:photoId/ghim')
  async listByPhoto(
    @CurrentUser() me: UserContext,
    @Param('photoId') photoId: string,
    @Query('loai') kind?: string,
    @Query('trangThai') status?: string,
    @Query('ngay') ngay?: string,
  ) {
    const scoped = this.prisma.forUser(me);
    const photo = await this.photoOr404(scoped, photoId);
    const at = ngay ? parseInput(zDate, ngay) : today();
    const rows = await scoped.sitePhoto360Pin.findMany({
      where: {
        photoId: photo.id,
        ...(PIN_360_KINDS.includes(kind as Pin360Kind) ? { kind: kind as Pin360Kind } : {}),
        ...(ISSUE_STATUSES.includes(status as (typeof ISSUE_STATUSES)[number])
          ? { siteIssue: { status: status as (typeof ISSUE_STATUSES)[number] } }
          : {}),
      },
      include: {
        photo: { select: { id: true, spotKey: true, capturedOn: true, revisionId: true } },
        siteIssue: true,
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    return this.formatPins(scoped, me, rows as PinRowWithRelations[], at);
  }

  /** Ghim lỗi lên ảnh 360 và tạo phiếu khắc phục (SiteIssue) trong cùng một giao dịch, hoặc gắn tồn tại đã có. */
  @Post('anh-360/:photoId/ghim')
  async create(@CurrentUser() me: UserContext, @Param('photoId') photoId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const photo = await this.photoOr404(scoped, photoId);
    requirePermission(me, 'TON_TAI_MO', photo.projectId);
    const input = parseInput(CreatePinInput, body);
    // GY-0047: không chọn ở ô "Giao người xử lý" nhưng gõ đúng tên (tên đăng nhập) của một người được giao thì nhận người đó.
    const typedAssignee = !input.nguoiXuLyId && !input.tonTaiId ? await this.assigneeByText(input.nguoiChiuTrachNhiem, photo.projectId) : null;
    const assignee = input.nguoiXuLyId ? await this.assigneeOr400(input.nguoiXuLyId, photo.projectId) : typedAssignee;

    let createdPinId: string;
    if (input.tonTaiId) {
      const existing = await scoped.siteIssue.findFirst({ where: { id: input.tonTaiId, projectId: photo.projectId }, select: { id: true, number: true } });
      if (!existing) throw new NotFoundException('Không tìm thấy phiếu khắc phục trong dự án này.');
      const pin = await scoped.$transaction(async (tx) => {
        const saved = await tx.sitePhoto360Pin.create({
          data: {
            projectId: photo.projectId,
            photoId: photo.id,
            xBp: input.xPhanVan,
            yBp: input.yPhanVan,
            kind: input.loai,
            siteIssueId: existing.id,
            assigneeUserId: assignee?.id ?? null,
            note: input.ghiChu || null,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, {
          entityType: 'SitePhoto360Pin',
          entityId: saved.id,
          action: 'TAO',
          projectId: photo.projectId,
          userId: me.userId,
          after: { anh360Id: photo.id, loai: saved.kind, tonTaiId: existing.id, xPhanVan: saved.xBp, yPhanVan: saved.yBp },
        });
        return saved;
      });
      createdPinId = pin.id;
    } else {
      const title = input.tieuDe?.trim();
      if (!title) throw new BadRequestException('Phải ghi tiêu đề lỗi cần khắc phục.');
      if (!input.hanSua) throw new BadRequestException('Phải chọn hạn khắc phục.');
      const responsibleName = (typedAssignee ? typedAssignee.fullName : input.nguoiChiuTrachNhiem?.trim()) || assignee?.fullName || '';
      if (!responsibleName) throw new BadRequestException('Phải chọn người xử lý hoặc ghi người/đơn vị chịu trách nhiệm khắc phục.');
      const problems = await linkProblems(scoped, this.prisma, photo.projectId, {
        wbsNodeId: input.hangMucId,
        partnerId: input.doiTacChiuTrachNhiemId,
      });
      if (problems.length) throw new BadRequestException({ message: 'Thông tin phiếu khắc phục chưa hợp lệ.', chiTiet: problems });

      const pinId = randomUUID();
      const issueKind = pinKindToIssueKind(input.loai);
      const severity = input.mucDo ?? 'TRUNG_BINH';
      const location = input.viTri?.trim() || defaultPinLocation(photo.spotKey, input.xPhanVan, input.yPhanVan);

      await scoped.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${photo.projectId}::uuid FOR UPDATE`;
        const seq = ((await tx.siteIssue.aggregate({ where: { projectId: photo.projectId }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const issue = await tx.siteIssue.create({
          data: {
            projectId: photo.projectId,
            seq,
            number: numberOf('TT', seq),
            kind: issueKind,
            severity,
            title,
            description: input.moTa || null,
            location,
            wbsNodeId: input.hangMucId ?? null,
            responsibleName,
            responsiblePartnerId: input.doiTacChiuTrachNhiemId ?? null,
            dueDate: input.hanSua!,
            sourceType: 'ANH_360',
            sourceId: pinId,
            createdById: me.userId,
          },
        });
        await seedPartyStatus(tx, photo.projectId, 'TON_TAI', issue.id);
        await writeAudit(tx, { entityType: 'SiteIssue', entityId: issue.id, action: 'MO', projectId: photo.projectId, userId: me.userId, after: issue });
        const pin = await tx.sitePhoto360Pin.create({
          data: {
            id: pinId,
            projectId: photo.projectId,
            photoId: photo.id,
            xBp: input.xPhanVan,
            yBp: input.yPhanVan,
            kind: input.loai,
            siteIssueId: issue.id,
            assigneeUserId: assignee?.id ?? null,
            note: input.ghiChu || null,
            createdById: me.userId,
          },
        });
        await writeAudit(tx, {
          entityType: 'SitePhoto360Pin',
          entityId: pin.id,
          action: 'TAO',
          projectId: photo.projectId,
          userId: me.userId,
          after: { anh360Id: photo.id, loai: pin.kind, tonTaiId: issue.id, soPhieu: issue.number, xPhanVan: pin.xBp, yPhanVan: pin.yBp },
        });
      });
      createdPinId = pinId;
    }

    const saved = await scoped.sitePhoto360Pin.findUnique({
      where: { id: createdPinId },
      include: {
        photo: { select: { id: true, spotKey: true, capturedOn: true, revisionId: true } },
        siteIssue: true,
      },
    });
    const [formatted] = await this.formatPins(scoped, me, [saved as PinRowWithRelations], today());
    return formatted;
  }

  /** Cập nhật vị trí ghim, loại, ghi chú hoặc người xử lý khi phiếu khắc phục còn đang mở. */
  @Put('anh-360/ghim/:id')
  async update(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const pin = zUuid.safeParse(id).success
      ? await scoped.sitePhoto360Pin.findUnique({
          where: { id },
          include: { siteIssue: { select: { id: true, status: true, kind: true, responsibleName: true } } },
        })
      : null;
    if (!pin) throw new NotFoundException('Không tìm thấy ghim trên ảnh 360.');
    if (pin.createdById !== me.userId && !can(me, 'TON_TAI_MO', pin.projectId)) {
      throw new ForbiddenException('Bạn không có quyền sửa ghim lỗi trên ảnh 360 này.');
    }
    if (pin.siteIssue.status !== 'MO') {
      throw new ConflictException('Chỉ sửa được ghim khi phiếu khắc phục đang mở.');
    }
    const input = parseInput(UpdatePinInput, body);
    const assignee = input.nguoiXuLyId ? await this.assigneeOr400(input.nguoiXuLyId, pin.projectId) : null;

    await scoped.$transaction(async (tx) => {
      const updated = await tx.sitePhoto360Pin.update({
        where: { id: pin.id },
        data: {
          ...(input.xPhanVan !== undefined ? { xBp: input.xPhanVan } : {}),
          ...(input.yPhanVan !== undefined ? { yBp: input.yPhanVan } : {}),
          ...(input.loai !== undefined ? { kind: input.loai } : {}),
          ...(input.ghiChu !== undefined ? { note: input.ghiChu || null } : {}),
          ...(input.nguoiXuLyId !== undefined ? { assigneeUserId: assignee?.id ?? null } : {}),
        },
      });
      if (input.loai !== undefined || assignee) {
        await tx.siteIssue.update({
          where: { id: pin.siteIssueId },
          data: {
            ...(input.loai !== undefined ? { kind: pinKindToIssueKind(input.loai) } : {}),
            ...(assignee ? { responsibleName: assignee.fullName } : {}),
          },
        });
      }
      await writeAudit(tx, {
        entityType: 'SitePhoto360Pin',
        entityId: pin.id,
        action: 'SUA',
        projectId: pin.projectId,
        userId: me.userId,
        before: { xPhanVan: pin.xBp, yPhanVan: pin.yBp, loai: pin.kind, nguoiXuLyId: pin.assigneeUserId },
        after: { xPhanVan: updated.xBp, yPhanVan: updated.yBp, loai: updated.kind, nguoiXuLyId: updated.assigneeUserId },
      });
    });

    const reloaded = await scoped.sitePhoto360Pin.findUnique({
      where: { id: pin.id },
      include: {
        photo: { select: { id: true, spotKey: true, capturedOn: true, revisionId: true } },
        siteIssue: true,
      },
    });
    const [formatted] = await this.formatPins(scoped, me, [reloaded as PinRowWithRelations], today());
    return formatted;
  }

  private async photoOr404(scoped: ScopedPrisma, id: string) {
    const row = zUuid.safeParse(id).success
      ? await scoped.sitePhoto360.findUnique({ where: { id }, select: { id: true, projectId: true, spotKey: true, capturedOn: true } })
      : null;
    if (!row) throw new NotFoundException('Không tìm thấy ảnh 360.');
    return row;
  }

  /** Vai trò (đã mở theo khu vực, đội thành từng dự án) có quyền báo đã sửa tồn tại ở dự án này. */
  private async fixerRoles(projectId: string) {
    const fixers = new Set<string>(rolesWithPermission('TON_TAI_SUA'));
    return (await activeRoleAssignments(this.prisma)).filter((r) => fixers.has(r.role) && (r.projectId === null || r.projectId === projectId));
  }

  /** GY-0047: người được giao trùng đúng chữ đã gõ (tên đăng nhập hoặc họ tên), chỉ trong danh sách người có quyền báo đã sửa ở dự án. */
  private async assigneeByText(text: string | undefined, projectId: string): Promise<{ id: string; fullName: string } | null> {
    if (!text?.trim()) return null;
    const userIds = [...new Set((await this.fixerRoles(projectId)).map((r) => r.userId))];
    if (!userIds.length) return null;
    const users = await this.prisma.user.findMany({
      where: { id: { in: userIds }, active: true, external: false },
      select: { id: true, fullName: true, username: true },
    });
    const found = matchAssigneeByText(text, users);
    return found ? { id: found.id, fullName: found.fullName } : null;
  }

  private async assigneeOr400(userId: string, projectId: string): Promise<{ id: string; fullName: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, fullName: true, active: true, external: true } });
    if (!user || !user.active || user.external) throw new BadRequestException('Người xử lý phải là tài khoản nội bộ đang dùng.');
    if (!(await this.fixerRoles(projectId)).some((r) => r.userId === user.id)) {
      throw new BadRequestException(`${user.fullName} không có quyền báo đã khắc phục ở dự án này nên không nhận việc được. Chọn chỉ huy trưởng, kỹ thuật hiện trường, cán bộ an toàn hoặc cán bộ chất lượng của dự án; tổ đội, thầu phụ thì ghi ở ô người, đơn vị chịu trách nhiệm.`);
    }
    return { id: user.id, fullName: user.fullName };
  }

  private async formatPins(scoped: ScopedPrisma, me: UserContext, rows: PinRowWithRelations[], at: Date) {
    if (!rows.length) return [];
    const issueIds = [...new Set(rows.map((r) => r.siteIssueId))];
    const [attachments, config, names] = await Promise.all([
      scoped.attachment.findMany({
        where: { entityType: { in: [ISSUE_PHOTO, ISSUE_FIX_PHOTO] }, entityId: { in: issueIds } },
        select: { entityType: true, entityId: true },
      }),
      fieldworkConfig(this.prisma),
      userNames(
        this.prisma,
        rows.flatMap((r) => [r.createdById, r.assigneeUserId, r.siteIssue.createdById, r.siteIssue.fixedById, r.siteIssue.closedById]),
      ),
    ]);
    const beforeCount = new Map<string, number>();
    const afterCount = new Map<string, number>();
    for (const att of attachments) {
      const target = att.entityType === ISSUE_FIX_PHOTO ? afterCount : beforeCount;
      target.set(att.entityId, (target.get(att.entityId) ?? 0) + 1);
    }
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);

    return rows.map((row) => {
      const i = row.siteIssue;
      const angles = bpToSphericalDeg(row.xBp, row.yBp);
      return {
        id: row.id,
        duAnId: row.projectId,
        anh360Id: row.photoId,
        diem: row.photo.spotKey,
        ngayAnh: row.photo.capturedOn,
        xPhanVan: row.xBp,
        yPhanVan: row.yBp,
        ...angles,
        loai: row.kind,
        ghiChu: row.note,
        nguoiXuLyId: row.assigneeUserId,
        nguoiXuLy: nameOf(row.assigneeUserId),
        nguoiTaoId: row.createdById,
        nguoiTao: nameOf(row.createdById),
        taoLuc: row.createdAt,
        phieu: {
          id: i.id,
          so: i.number,
          loai: i.kind,
          mucDo: i.severity,
          tieuDe: i.title,
          moTa: i.description,
          viTri: i.location,
          hangMucId: i.wbsNodeId,
          nguoiChiuTrachNhiem: i.responsibleName,
          doiTacChiuTrachNhiemId: i.responsiblePartnerId,
          hanSua: i.dueDate,
          trangThai: i.status,
          ...dueView(i.dueDate, i.status === 'MO', at),
          soAnh: beforeCount.get(i.id) ?? 0,
          soAnhSauSua: afterCount.get(i.id) ?? 0,
          ghiChuSua: i.fixNote,
          nguoiSua: nameOf(i.fixedById),
          suaLuc: i.fixedAt,
          lyDoTraLai: i.lastRejectNote,
          soLanTraLai: i.reopenCount,
          ghiChuDong: i.closeNote,
          nguoiDong: nameOf(i.closedById),
          dongLuc: i.closedAt,
          lyDoHuy: i.cancelReason,
          nguoiMoId: i.createdById,
          nguoiMo: nameOf(i.createdById),
          nguoiMoKhongTuDong: selfCloseBlocked(i.kind as 'CHAT_LUONG' | 'AN_TOAN' | 'MOI_TRUONG' | 'KHAC', i.createdById, me.userId, config),
        },
      };
    });
  }
}
