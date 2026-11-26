// IAM-01: quản trị người dùng, gán vai trò theo dự án, cấp quyền riêng. Chỉ quyền NGUOI_DUNG_QUAN_LY.
import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { GRANTABLE_PERMISSIONS } from '../access/permissions.js';
import type { UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { hashPassword } from '../auth/password.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zUuid } from '../common/validation.js';
import { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CreateUserInput = z.object({
  tenDangNhap: z.string().min(3).max(64),
  hoTen: z.string().min(1),
  matKhau: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự.'),
});

const AssignRoleInput = z.object({
  vaiTro: z.enum(Object.values(Role) as [Role, ...Role[]]),
  duAnId: zUuid.nullable(),
});

const GrantInput = z.object({
  duAnId: zUuid,
  quyen: z.enum(GRANTABLE_PERMISSIONS as unknown as [string, ...string[]]),
});

@Controller('nguoi-dung')
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() me: UserContext) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    return this.prisma.user.findMany({
      select: { id: true, username: true, fullName: true, active: true, roles: true, grants: true },
      orderBy: { username: 'asc' },
    });
  }

  @Post()
  async create(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(CreateUserInput, body);
    const exists = await this.prisma.user.findUnique({ where: { username: input.tenDangNhap } });
    if (exists) throw new BadRequestException('Tên đăng nhập đã tồn tại.');
    const user = await this.prisma.user.create({
      data: { username: input.tenDangNhap, fullName: input.hoTen, passwordHash: await hashPassword(input.matKhau) },
    });
    return { id: user.id, tenDangNhap: user.username, hoTen: user.fullName };
  }

  @Post(':id/vai-tro')
  async assignRole(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(AssignRoleInput, body);
    await this.ensureUser(id);
    if (input.duAnId) await this.ensureProject(input.duAnId);
    return this.prisma.roleAssignment.create({
      data: { userId: id, role: input.vaiTro, projectId: input.duAnId },
    });
  }

  @Delete(':id/vai-tro/:assignmentId')
  async revokeRole(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('assignmentId') assignmentId: string) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const { count } = await this.prisma.roleAssignment.deleteMany({ where: { id: assignmentId, userId: id } });
    if (count === 0) throw new NotFoundException('Không tìm thấy vai trò cần gỡ.');
    return { daGo: true };
  }

  @Post(':id/quyen-cap-rieng')
  async grant(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    requirePermission(me, 'NGUOI_DUNG_QUAN_LY', null);
    const input = parseInput(GrantInput, body);
    await this.ensureUser(id);
    await this.ensureProject(input.duAnId);
    return this.prisma.permissionGrant.upsert({
      where: { userId_projectId_permission: { userId: id, projectId: input.duAnId, permission: input.quyen } },
      create: { userId: id, projectId: input.duAnId, permission: input.quyen, grantedById: me.userId },
      update: {},
    });
  }

  private async ensureUser(id: string) {
    const parsed = zUuid.safeParse(id);
    const user = parsed.success ? await this.prisma.user.findUnique({ where: { id } }) : null;
    if (!user) throw new NotFoundException('Không tìm thấy người dùng.');
  }

  private async ensureProject(id: string) {
    const project = await this.prisma.project.findUnique({ where: { id }, select: { id: true } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
  }
}
