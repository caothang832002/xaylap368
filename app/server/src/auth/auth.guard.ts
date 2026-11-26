// IAM-01: mọi API cần đăng nhập, trừ các đường dẫn đánh dấu @Public().
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserContext } from '../access/user-context.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { verifyToken } from './token.js';

const PUBLIC_KEY = 'xaylap368:public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: UserContext;
}

/** Lấy ngữ cảnh quyền của người dùng đang gọi (đã được AuthGuard nạp). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): UserContext => {
  const request = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!request.user) throw new UnauthorizedException('Chưa đăng nhập.');
  return request.user;
});

export async function loadUserContext(prisma: PrismaService, userId: string): Promise<UserContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { roles: true, grants: true },
  });
  if (!user || !user.active) return null;
  return {
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    roles: user.roles.map((r) => ({ role: r.role, projectId: r.projectId })),
    grants: user.grants.map((g) => ({ projectId: g.projectId, permission: g.permission })),
  };
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const header = request.headers.authorization;
    const token = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
    const payload = token ? verifyToken(token) : null;
    if (!payload) throw new UnauthorizedException('Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.');

    const user = await loadUserContext(this.prisma, payload.sub);
    if (!user) throw new UnauthorizedException('Tài khoản không tồn tại hoặc đã bị khóa.');
    request.user = user;
    return true;
  }
}
