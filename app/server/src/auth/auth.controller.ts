// IAM-01: đăng nhập và thông tin người dùng hiện tại.
import { Body, Controller, Get, HttpCode, Injectable, Logger, OnModuleInit, Post, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { ExternalAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  @Public()
  @Post('dang-nhap')
  @HttpCode(200)
  async login(@Body() body: unknown) {
    const input = parseInput(LoginInput, body);
    const user = await this.prisma.user.findUnique({ where: { username: input.tenDangNhap } });
    const expired = Boolean(user?.external && user.expiresAt && user.expiresAt.getTime() <= Date.now());
    if (!user || !user.active || expired || !(await verifyPassword(input.matKhau, user.passwordHash))) {
      // M8-2: ghi lần đăng nhập không thành công (không ghi mật khẩu). Thông báo ra ngoài vẫn chung một câu.
      const lyDo = !user ? 'KHONG_CO_TAI_KHOAN' : !user.active ? 'TAI_KHOAN_BI_KHOA' : expired ? 'HET_HAN_MOI' : 'SAI_MAT_KHAU';
      await this.accessLog.record({ kind: 'DANG_NHAP_THAT_BAI', userId: user?.id ?? null, username: input.tenDangNhap.slice(0, 64), method: 'POST', path: '/api/dang-nhap', detail: { lyDo } });
      throw new UnauthorizedException('Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    await this.accessLog.record({ kind: 'DANG_NHAP', userId: user.id, username: user.username, method: 'POST', path: '/api/dang-nhap', detail: user.external ? { taiKhoanNgoai: true } : undefined });
    return { token: issueToken(user.id), nguoiDung: { id: user.id, hoTen: user.fullName } };
  }

  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Get('toi')
  me(@CurrentUser() user: UserContext) {
    return {
      id: user.userId,
      tenDangNhap: user.username,
      hoTen: user.fullName,
      vaiTro: user.roles.map((r) => ({ vaiTro: r.role, duAnId: r.projectId, quyen: ROLE_PERMISSIONS[r.role] })),
      quyenCapRieng: user.grants,
      // M8-2: giao diện dựa vào cờ này để chỉ hiện phần việc của tài khoản ngoài; quyền thật vẫn kiểm ở máy chủ.
      taiKhoanNgoai: user.external ?? false,
    };
  }
}
