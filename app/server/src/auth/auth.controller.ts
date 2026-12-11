// IAM-01: đăng nhập và thông tin người dùng hiện tại.
import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, Logger, OnModuleInit, Post, UnauthorizedException } from '@nestjs/common';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { ExternalAllowed, MOI_TAI_KHOAN_NGOAI } from '../access/external-access.js';
import { ROLE_PERMISSIONS } from '../access/permissions.js';
import type { UserContext } from '../access/user-context.js';
import { parseInput } from '../common/validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CurrentUser, Public } from './auth.guard.js';
import { hashPassword, verifyPassword } from './password.js';
import { forgetTrustedDevices, TwoFactorService } from './two-factor.controller.js';

// VC-4c: theMay là thẻ máy đã ghi nhớ trình duyệt giữ (tùy chọn; sai hình thức thì coi như không có).
const LoginInput = z.object({ tenDangNhap: z.string().min(1), matKhau: z.string().min(1), theMay: z.string().max(200).optional() });
const ChangePasswordInput = z.object({ matKhauCu: z.string().min(1), matKhauMoi: z.string().min(8, 'Mật khẩu mới tối thiểu 8 ký tự.') });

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
    private readonly twoFactor: TwoFactorService,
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
    // VC-4 (docs/74): đã bật hai lớp thì chưa cấp mã thông báo, trả lượt hỏi mã; dòng DANG_NHAP ghi khi nhập đúng mã lớp hai.
    const result = await this.twoFactor.afterPassword(user, input.theMay);
    if ('canMaHaiLop' in result) return result;
    if ('boQuaHaiLop' in result) {
      await this.accessLog.record({
        kind: 'DANG_NHAP', userId: user.id, username: user.username, method: 'POST', path: '/api/dang-nhap',
        detail: { haiLop: 'MAY_DA_GHI_NHO', ghiChu: 'Bỏ qua bước hai nhờ máy đã ghi nhớ', tenMay: result.tenMay, ...(user.external ? { taiKhoanNgoai: true } : {}) },
      });
      return { token: result.token, nguoiDung: result.nguoiDung, boQuaHaiLop: true };
    }
    await this.accessLog.record({ kind: 'DANG_NHAP', userId: user.id, username: user.username, method: 'POST', path: '/api/dang-nhap', detail: user.external || 'canCaiHaiLop' in result ? { ...(user.external ? { taiKhoanNgoai: true } : {}), ...('canCaiHaiLop' in result ? { canCaiHaiLop: true } : {}) } : undefined });
    return result;
  }

  /**
   * M8-4: người dùng (kể cả tài khoản ngoài) tự đổi mật khẩu, phải nhập đúng mật khẩu cũ. Ghi vào nhật ký truy cập (không ghi
   * mật khẩu). Phiên đang mở ở máy khác vẫn dùng được đến khi hết hạn (tối đa 12 giờ): muốn cắt ngay thì quản trị khóa tài khoản.
   */
  @ExternalAllowed(...MOI_TAI_KHOAN_NGOAI)
  @Post('toi/doi-mat-khau')
  @HttpCode(200)
  async changePassword(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(ChangePasswordInput, body);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: me.userId }, select: { passwordHash: true } });
    if (!(await verifyPassword(input.matKhauCu, user.passwordHash))) throw new BadRequestException('Mật khẩu cũ không đúng.');
    if (input.matKhauMoi === input.matKhauCu) throw new BadRequestException('Mật khẩu mới phải khác mật khẩu cũ.');
    await this.prisma.user.update({ where: { id: me.userId }, data: { passwordHash: await hashPassword(input.matKhauMoi) } });
    // VC-4c: đổi mật khẩu thì mọi máy đã ghi nhớ hết hiệu lực.
    await forgetTrustedDevices(this.prisma, me.userId);
    await this.accessLog.record({ kind: 'DOI_MAT_KHAU', userId: me.userId, username: me.username, method: 'POST', path: '/api/toi/doi-mat-khau', detail: me.external ? { taiKhoanNgoai: true } : undefined });
    return { daDoi: true };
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
