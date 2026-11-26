// IAM-01: đăng nhập và thông tin người dùng hiện tại.
import { Body, Controller, Get, HttpCode, Injectable, Logger, OnModuleInit, Post, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import type { UserContext } from '../access/user-context.js';
import { parseInput } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser, Public } from './auth.guard.js';
import { hashPassword, verifyPassword } from './password.js';
import { issueToken } from './token.js';

const LoginInput = z.object({ tenDangNhap: z.string().min(1), matKhau: z.string().min(1) });

/** Tạo tài khoản quản trị đầu tiên từ biến môi trường khi cơ sở dữ liệu chưa có người dùng nào. */
@Injectable()
export class InitialAdminBootstrap implements OnModuleInit {
  private readonly logger = new Logger('KhoiTaoQuanTri');
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    const username = process.env.INITIAL_ADMIN_USERNAME;
    const password = process.env.INITIAL_ADMIN_PASSWORD;
    if (!username || !password) return;
    if ((await this.prisma.user.count()) > 0) return;
    await this.prisma.user.create({
      data: {
        username,
        fullName: 'Quản trị hệ thống',
        passwordHash: await hashPassword(password),
        roles: { create: { role: 'QUAN_TRI', projectId: null } },
      },
    });
    this.logger.log(`Đã tạo tài khoản quản trị đầu tiên "${username}".`);
  }
}

@Controller()
export class AuthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Post('dang-nhap')
  @HttpCode(200)
  async login(@Body() body: unknown) {
    const input = parseInput(LoginInput, body);
    const user = await this.prisma.user.findUnique({ where: { username: input.tenDangNhap } });
    if (!user || !user.active || !(await verifyPassword(input.matKhau, user.passwordHash))) {
      throw new UnauthorizedException('Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    return { token: issueToken(user.id), nguoiDung: { id: user.id, hoTen: user.fullName } };
  }

  @Get('toi')
  me(@CurrentUser() user: UserContext) {
    return {
      id: user.userId,
      tenDangNhap: user.username,
      hoTen: user.fullName,
      vaiTro: user.roles.map((r) => ({ vaiTro: r.role, duAnId: r.projectId, quyen: ROLE_PERMISSIONS[r.role] })),
      quyenCapRieng: user.grants,
    };
  }
}
