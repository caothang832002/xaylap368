// IAM-01: quản trị người dùng, gán vai trò theo dự án, cấp quyền riêng. Chỉ quyền NGUOI_DUNG_QUAN_LY.
// M8-2 (docs/46 mục M8): mọi thay đổi quyền ghi vào nhật ký truy cập; khóa, mở khóa tài khoản; mời tài khoản ngoài.
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { EXTERNAL_ROLE_LABELS, EXTERNAL_ROLES, isExternalRole } from '../access/external-access.js';
import { GRANT_COMPANIONS, GRANTABLE_PERMISSIONS, type Permission } from '../access/permissions.js';
import { expandUserAssignments } from '../access/region-scope.js';
import { REGION_UNIT_TYPES } from '../access/region-scope.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { forgetTrustedDevices } from '../auth/two-factor.controller.js';
import { hashPassword } from '../auth/password.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { Role } from '../generated/prisma/enums.js';
import { evictLostObjectAccess, onRoleChanged, onUserAccessChanged } from '../chat/chat-groups.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CreateUserInput = z.object({
  tenDangNhap: z.string().min(3).max(64),
  hoTen: z.string().min(1),
  matKhau: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự.'),
});

const AssignRoleInput = z.object({
  vaiTro: z.enum(Object.values(Role) as [Role, ...Role[]]),
  duAnId: zUuid.nullable(),
  /** M32-3 (docs/67 mục 3.2, 4.2 điểm 3): gán theo khu vực hoặc đội thi công. Không cùng có với duAnId. */
  donViId: zUuid.nullable().optional(),
});

const GrantInput = z.object({
  duAnId: zUuid,
  quyen: z.enum(GRANTABLE_PERMISSIONS as unknown as [string, ...string[]]),
});

const ResetPasswordInput = z.object({ matKhauMoi: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự.') });
const LockInput = z.object({ lyDo: z.string().trim().min(1, 'Cần ghi lý do khóa tài khoản.') });

const InviteExternalInput = z.object({
  tenDangNhap: z.string().min(3).max(64),
  hoTen: z.string().min(1),
  matKhau: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự.'),
  vaiTro: z.enum(EXTERNAL_ROLES),
  duAnId: zUuid,
  doiTacId: zUuid.nullable().optional(),
  hetHan: zDate.nullable().optional(),
});

const UpdateExternalInput = z.object({
  hoTen: z.string().min(1).optional(),
  doiTacId: zUuid.nullable().optional(),
  hetHan: zDate.nullable().optional(),
});

// M8-9: personalDataErasedAt để bảng người dùng hiện "đã xử lý xóa dữ liệu" (tài khoản khóa vĩnh viễn, PL-17).
const USER_VIEW = { id: true, username: true, fullName: true, active: true, external: true, partnerId: true, expiresAt: true, personalDataErasedAt: true, roles: true, grants: true } as const;

@Controller()
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  @Get('nguoi-dung')
  async list(@CurrentUser() me: UserContext) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    return this.prisma.user.findMany({ select: USER_VIEW, orderBy: { username: 'asc' } });
  }

  @Post('nguoi-dung')
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(CreateUserInput, body);
    await this.ensureUsernameFree(input.tenDangNhap);
    const user = await this.prisma.user.create({
      data: { username: input.tenDangNhap, fullName: input.hoTen, passwordHash: await hashPassword(input.matKhau) },
    });
    await this.accessLog.recordPermissionChange(me, 'TAO_TAI_KHOAN', user);
    return { id: user.id, tenDangNhap: user.username, hoTen: user.fullName };
  }

  @Post('nguoi-dung/:id/vai-tro')
  async assignRole(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(AssignRoleInput, body);
    const user = await this.usableUserOr404(id);
    if (input.duAnId) await this.ensureProject(input.duAnId);
    if (input.donViId) {
      if (input.duAnId) throw new BadRequestException('Vai trò gán theo dự án hoặc theo khu vực/đội, không cả hai.');
      if (user.external || isExternalRole(input.vaiTro)) throw new BadRequestException('Vai trò tài khoản ngoài không gán theo khu vực.');
      const unit = await this.prisma.orgUnit.findUnique({ where: { id: input.donViId }, select: { type: true } });
      if (!unit) throw new NotFoundException('Không tìm thấy đơn vị.');
      if (!(REGION_UNIT_TYPES as readonly string[]).includes(unit.type)) throw new BadRequestException('Chỉ gán vai trò theo khu vực hoặc đội thi công.');
    }
    // M8-2: vai trò ngoài chỉ gán cho tài khoản ngoài và luôn theo một dự án; tài khoản ngoài không nhận vai trò trong công ty.
    const externalRole = isExternalRole(input.vaiTro);
    if (externalRole !== user.external) {
      throw new BadRequestException(user.external ? 'Tài khoản ngoài chỉ nhận vai trò tư vấn giám sát, chủ đầu tư, thầu phụ hoặc nhà cung cấp.' : 'Vai trò này chỉ dành cho tài khoản ngoài. Hãy mời tài khoản ngoài riêng.');
    }
    if (externalRole && !input.duAnId) throw new BadRequestException('Vai trò của tài khoản ngoài phải gắn với một dự án cụ thể.');
    if (input.vaiTro === 'THAU_PHU' && !user.partnerId) throw new BadRequestException('Tài khoản thầu phụ phải gắn với đối tác là thầu phụ đó.');
    if (input.vaiTro === 'NHA_CUNG_CAP') await this.ensureSupplierPartner(user.partnerId);
    const assignment = await this.prisma.roleAssignment.create({
      data: { userId: id, role: input.vaiTro, projectId: input.duAnId, orgUnitId: input.donViId ?? null },
    });
    await this.accessLog.recordPermissionChange(me, 'GAN_VAI_TRO', user, { vaiTro: input.vaiTro, ...(input.donViId ? { donViId: input.donViId } : {}) }, input.duAnId);
    await onRoleChanged(this.prisma, id, input.duAnId, me.userId);
    return assignment;
  }

  @Delete('nguoi-dung/:id/vai-tro/:assignmentId')
  async revokeRole(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('assignmentId') assignmentId: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const user = await this.userOr404(id);
    const assignment = zUuid.safeParse(assignmentId).success ? await this.prisma.roleAssignment.findFirst({ where: { id: assignmentId, userId: id } }) : null;
    if (!assignment) throw new NotFoundException('Không tìm thấy vai trò cần gỡ.');
    await this.prisma.roleAssignment.delete({ where: { id: assignment.id } });
    await this.accessLog.recordPermissionChange(me, 'GO_VAI_TRO', user, { vaiTro: assignment.role, ...(assignment.orgUnitId ? { donViId: assignment.orgUnitId } : {}) }, assignment.projectId);
    if (assignment.role === 'DOI_TRUONG') await this.dropTeamPurchaseGrants(me, user);
    await onRoleChanged(this.prisma, id, assignment.projectId, me.userId);
    return { daGo: true };
  }

  private async teamProjects(userId: string): Promise<Set<string>> {
    const rows = await this.prisma.roleAssignment.findMany({ where: { userId, role: 'DOI_TRUONG' }, select: { userId: true, role: true, projectId: true, orgUnitId: true } });
    return new Set((await expandUserAssignments(this.prisma, rows)).map((r) => r.projectId).filter((p): p is string => p !== null));
  }

  private async leadsTeamAt(userId: string, projectId: string): Promise<boolean> {
    return (await this.teamProjects(userId)).has(projectId);
  }

  /** M32-15c: thôi làm đội trưởng của dự án thì quyền lập đơn mua cấp riêng ở dự án đó hết theo, có ghi nhật ký. */
  private async dropTeamPurchaseGrants(me: UserContext, user: { id: string; username: string }): Promise<void> {
    const still = await this.teamProjects(user.id);
    const grants = await this.prisma.permissionGrant.findMany({ where: { userId: user.id, permission: 'DON_MUA_LAP' } });
    for (const grant of grants.filter((g) => !still.has(g.projectId))) {
      await this.prisma.permissionGrant.deleteMany({ where: { userId: user.id, projectId: grant.projectId, permission: { in: ['DON_MUA_LAP', ...(GRANT_COMPANIONS.DON_MUA_LAP ?? [])] } } });
      await this.accessLog.recordPermissionChange(me, 'THU_QUYEN_RIENG', user, { quyen: 'DON_MUA_LAP' }, grant.projectId);
    }
  }

  @Post('nguoi-dung/:id/quyen-cap-rieng')
  async grant(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(GrantInput, body);
    const user = await this.usableUserOr404(id);
    // M8-2: tài khoản ngoài không được cấp riêng quyền xem đơn giá giao thầu, giá kho.
    if (user.external) throw new BadRequestException('Không cấp quyền riêng cho tài khoản ngoài.');
    await this.ensureProject(input.duAnId);
    // M32-15c: quyền lập đơn mua chỉ cấp cho đội trưởng của chính dự án (bậc "đội tự quyết" cũng chỉ nhận đội trưởng của dự án).
    if (input.quyen === 'DON_MUA_LAP' && !(await this.leadsTeamAt(id, input.duAnId))) {
      throw new BadRequestException('Chỉ cấp quyền lập đơn mua cho đội trưởng của chính dự án này. Hãy gán vai trò Đội trưởng ở dự án trước.');
    }
    const [grant] = await this.prisma.$transaction(
      [input.quyen, ...(GRANT_COMPANIONS[input.quyen as Permission] ?? [])].map((permission) =>
        this.prisma.permissionGrant.upsert({
          where: { userId_projectId_permission: { userId: id, projectId: input.duAnId, permission } },
          create: { userId: id, projectId: input.duAnId, permission, grantedById: me.userId },
          update: {},
        }),
      ),
    );
    await this.accessLog.recordPermissionChange(me, 'CAP_QUYEN_RIENG', user, { quyen: input.quyen }, input.duAnId);
    return grant;
  }

  @Delete('nguoi-dung/:id/quyen-cap-rieng/:grantId')
  async revokeGrant(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('grantId') grantId: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const user = await this.userOr404(id);
    const grant = zUuid.safeParse(grantId).success ? await this.prisma.permissionGrant.findFirst({ where: { id: grantId, userId: id } }) : null;
    if (!grant) throw new NotFoundException('Không tìm thấy quyền cần thu.');
    // Quyền đi kèm thu cùng quyền chính; thu riêng quyền đi kèm thì quyền chính cũng hết.
    const main = (Object.keys(GRANT_COMPANIONS) as Permission[]).find((p) => p === grant.permission || GRANT_COMPANIONS[p]?.includes(grant.permission as Permission));
    await this.prisma.permissionGrant.deleteMany({ where: { userId: id, projectId: grant.projectId, permission: { in: main ? [main, ...(GRANT_COMPANIONS[main] ?? [])] : [grant.permission] } } });
    await this.accessLog.recordPermissionChange(me, 'THU_QUYEN_RIENG', user, { quyen: grant.permission }, grant.projectId);
    await evictLostObjectAccess(this.prisma, id, me.userId);
    return { daThu: true };
  }

  /** Khóa tài khoản: người bị khóa không đăng nhập, không gọi API được nữa (kể cả phiên đang mở). Dữ liệu họ đã lập giữ nguyên. */
  @Post('nguoi-dung/:id/khoa')
  async lock(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(LockInput, body);
    const user = await this.userOr404(id);
    if (user.id === me.userId) throw new ForbiddenException('Không tự khóa tài khoản của chính mình.');
    await this.prisma.user.update({ where: { id }, data: { active: false } });
    await this.accessLog.recordPermissionChange(me, 'KHOA_TAI_KHOAN', user, { lyDo: input.lyDo });
    await onUserAccessChanged(this.prisma, id, me.userId);
    return { id, hoatDong: false };
  }

  @Post('nguoi-dung/:id/mo-khoa')
  async unlock(@CurrentUser() me: UserContext, @Param('id') id: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const user = await this.usableUserOr404(id);
    await this.prisma.user.update({ where: { id }, data: { active: true } });
    await this.accessLog.recordPermissionChange(me, 'MO_KHOA_TAI_KHOAN', user);
    await onUserAccessChanged(this.prisma, id, me.userId);
    return { id, hoatDong: true };
  }

  /** M8-4: quản trị đặt lại mật khẩu cho người quên mật khẩu (không tự đặt lại cho mình — dùng "đổi mật khẩu"). Có ghi nhật ký. */
  @Post('nguoi-dung/:id/dat-lai-mat-khau')
  async resetPassword(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(ResetPasswordInput, body);
    const user = await this.usableUserOr404(id);
    if (user.id === me.userId) throw new ForbiddenException('Hãy dùng chức năng đổi mật khẩu cho tài khoản của chính mình.');
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(input.matKhauMoi) } });
    // VC-4c: mật khẩu đổi thì máy đã ghi nhớ hết hiệu lực.
    await forgetTrustedDevices(this.prisma, id);
    await this.accessLog.recordPermissionChange(me, 'DAT_LAI_MAT_KHAU', user);
    return { id, daDatLai: true };
  }

  // ------------------------------------------------------------ Tài khoản ngoài (M8-2)

  /** Vai trò ngoài và phạm vi mặc định, để màn hình mời hiển thị. */
  @Get('tai-khoan-ngoai/vai-tro')
  externalRoles(@CurrentUser() me: UserContext) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    return EXTERNAL_ROLES.map((ma) => ({ ma, ten: EXTERNAL_ROLE_LABELS[ma], canDoiTac: ma === 'THAU_PHU' || ma === 'NHA_CUNG_CAP' }));
  }

  @Get('tai-khoan-ngoai')
  async listExternal(@CurrentUser() me: UserContext, @Query('duAnId') projectId?: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const byProject = projectId && zUuid.safeParse(projectId).success ? { roles: { some: { projectId } } } : {};
    const users = await this.prisma.user.findMany({ where: { external: true, ...byProject }, select: USER_VIEW, orderBy: { username: 'asc' } });
    const partnerIds = [...new Set(users.map((u) => u.partnerId).filter((p): p is string => Boolean(p)))];
    const partners = partnerIds.length ? await this.prisma.partner.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map(partners.map((p) => [p.id, p.name]));
    const now = Date.now();
    return users.map((u) => ({ ...u, tenDoiTac: u.partnerId ? (nameOf.get(u.partnerId) ?? null) : null, daHetHan: Boolean(u.expiresAt && u.expiresAt.getTime() <= now) }));
  }

  /**
   * Mời một tài khoản ngoài vào MỘT dự án với một vai trò ngoài. Tài khoản ngoài bị chặn mọi chức năng trừ phần mở đích danh
   * cho vai trò đó (src/access/external-access.ts). Thầu phụ bắt buộc gắn đối tác: chỉ thấy hợp đồng giao thầu của đối tác đó.
   */
  @Post('tai-khoan-ngoai')
  async inviteExternal(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(InviteExternalInput, body);
    await this.ensureUsernameFree(input.tenDangNhap);
    await this.ensureProject(input.duAnId);
    if (input.vaiTro === 'THAU_PHU' && !input.doiTacId) throw new BadRequestException('Tài khoản thầu phụ phải gắn với đối tác là thầu phụ đó.');
    // M8-10 (docs/58 mục G.2; kiểm thử G.4 số 7): nhà cung cấp bắt buộc gắn đối tác có vai trò nhà cung cấp.
    if (input.vaiTro === 'NHA_CUNG_CAP') await this.ensureSupplierPartner(input.doiTacId ?? null);
    if (input.doiTacId) await this.ensurePartner(input.doiTacId);
    this.assertFutureExpiry(input.hetHan);
    const user = await this.prisma.user.create({
      data: {
        username: input.tenDangNhap,
        fullName: input.hoTen,
        passwordHash: await hashPassword(input.matKhau),
        external: true,
        partnerId: input.doiTacId ?? null,
        expiresAt: input.hetHan ? endOfDay(input.hetHan) : null,
        invitedById: me.userId,
        roles: { create: { role: input.vaiTro, projectId: input.duAnId } },
      },
      select: USER_VIEW,
    });
    await this.accessLog.recordPermissionChange(me, 'MOI_TAI_KHOAN_NGOAI', user, { vaiTro: input.vaiTro, doiTacId: input.doiTacId ?? null, hetHan: user.expiresAt }, input.duAnId);
    return user;
  }

  /** Sửa họ tên, đối tác, hạn mời của tài khoản ngoài (gia hạn hoặc rút ngắn). */
  @Put('tai-khoan-ngoai/:id')
  async updateExternal(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(UpdateExternalInput, body);
    const user = await this.usableUserOr404(id);
    if (!user.external) throw new BadRequestException('Đây không phải tài khoản ngoài.');
    if (input.doiTacId) await this.ensurePartner(input.doiTacId);
    if (input.doiTacId === null && (await this.prisma.roleAssignment.count({ where: { userId: id, role: 'THAU_PHU' } })) > 0) {
      throw new BadRequestException('Tài khoản thầu phụ phải gắn với đối tác là thầu phụ đó.');
    }
    if (input.doiTacId !== undefined && (await this.prisma.roleAssignment.count({ where: { userId: id, role: 'NHA_CUNG_CAP' } })) > 0) {
      await this.ensureSupplierPartner(input.doiTacId);
    }
    const after = await this.prisma.user.update({
      where: { id },
      data: {
        ...(input.hoTen !== undefined ? { fullName: input.hoTen } : {}),
        ...(input.doiTacId !== undefined ? { partnerId: input.doiTacId } : {}),
        ...(input.hetHan !== undefined ? { expiresAt: input.hetHan ? endOfDay(input.hetHan) : null } : {}),
      },
      select: USER_VIEW,
    });
    await this.accessLog.recordPermissionChange(me, 'SUA_TAI_KHOAN_NGOAI', user, {
      truoc: { doiTacId: user.partnerId, hetHan: user.expiresAt },
      sau: { doiTacId: after.partnerId, hetHan: after.expiresAt },
    });
    return after;
  }

  private assertFutureExpiry(date: Date | null | undefined): void {
    if (date && endOfDay(date).getTime() <= Date.now()) throw new BadRequestException('Hạn mời phải từ hôm nay trở đi.');
  }

  private async ensureUsernameFree(username: string) {
    const exists = await this.prisma.user.findUnique({ where: { username } });
    if (exists) throw new BadRequestException('Tên đăng nhập đã tồn tại.');
  }

  private async userOr404(id: string) {
    const parsed = zUuid.safeParse(id);
    const user = parsed.success ? await this.prisma.user.findUnique({ where: { id }, select: { id: true, username: true, external: true, partnerId: true, expiresAt: true, personalDataErasedAt: true } }) : null;
    if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
    return user;
  }

  /** M8-3 (PL-17): tài khoản đã xử lý yêu cầu xóa dữ liệu cá nhân thì khóa vĩnh viễn — không mở khóa, không đặt lại mật khẩu, không gán quyền. */
  private async usableUserOr404(id: string) {
    const user = await this.userOr404(id);
    if (user.personalDataErasedAt) throw new ConflictException('Tài khoản này đã được xử lý yêu cầu xóa dữ liệu cá nhân nên không dùng lại được.');
    return user;
  }

  private async ensureProject(id: string) {
    const project = await this.prisma.project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }

  /** M8-10: đối tác của tài khoản nhà cung cấp phải có và phải mang vai trò NHA_CUNG_CAP. */
  private async ensureSupplierPartner(id: string | null) {
    if (!id) throw new BadRequestException('Tài khoản nhà cung cấp phải gắn với đối tác là nhà cung cấp đó.');
    const partner = await this.prisma.partner.findUnique({ where: { id }, select: { roles: true } });
    if (!partner) throw new NotFoundException('Không tìm thấy đối tác.');
    if (!partner.roles.includes('NHA_CUNG_CAP')) throw new BadRequestException('Đối tác gắn với tài khoản nhà cung cấp phải có vai trò nhà cung cấp.');
  }

  private async ensurePartner(id: string) {
    const partner = await this.prisma.partner.findUnique({ where: { id }, select: { id: true } });
    if (!partner) throw new NotFoundException('Không tìm thấy đối tác.');
  }
}

/** Hạn mời tính hết ngày ghi (giờ UTC). */
function endOfDay(date: Date): Date {
  return new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
}
