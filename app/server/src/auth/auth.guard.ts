// IAM-01: mọi API cần đăng nhập, trừ các đường dẫn đánh dấu @Public().
import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { EXTERNAL_ALLOWED_KEY, externalChatEnabled, externalMayCall, featureFlagsOf, isExternalRole, type ExternalRole } from '../access/external-access.js';
import { canAnywhere, type ExternalScope, type UserContext } from '../access/user-context.js';
import { expandRoleScopes } from '../access/region-scope.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { verifyToken } from './token.js';

const PUBLIC_KEY = 'xaylap368:public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export interface AuthedRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: UserContext;
  originalUrl?: string;
  url?: string;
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
  // M8-2: tài khoản ngoài quá hạn mời coi như đã khóa.
  if (user.external && user.expiresAt && user.expiresAt.getTime() <= Date.now()) return null;
  return {
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    // M32-3 (docs/67 mục 4.2 điểm 1): vai trò gán theo khu vực/đội mở thành vai trò ở mọi dự án của đơn vị (tài khoản ngoài không có gán loại này).
    roles: user.external ? user.roles.filter((r) => !r.orgUnitId).map((r) => ({ role: r.role, projectId: r.projectId })) : await expandRoleScopes(prisma, user.roles),
    grants: user.grants.map((g) => ({ projectId: g.projectId, permission: g.permission })),
    external: user.external,
    partnerId: user.partnerId,
    ...(user.external ? { externalScope: await loadExternalScope(prisma, user.roles, user.partnerId) } : {}),
  };
}

/**
 * M8-6 (docs/46 mục M8): cờ mở thêm của các dự án tài khoản ngoài được mời, và các hợp đồng giao thầu của chính thầu phụ.
 * Nạp ở đây một lần để lớp lọc dòng và lớp che đơn giá đọc được mà không phải truy vấn lại.
 */
async function loadExternalScope(prisma: PrismaService, roles: { role: string; projectId: string | null }[], partnerId: string | null): Promise<ExternalScope> {
  const invited = roles.filter((r): r is { role: string; projectId: string } => r.projectId !== null && isExternalRole(r.role));
  const projectIds = [...new Set(invited.map((r) => r.projectId))];
  if (!projectIds.length) return { features: {}, ownContracts: [], chat: {} };
  const settings = await prisma.externalAccessSetting.findMany({ where: { projectId: { in: projectIds } } });
  const subProjects = [...new Set(invited.filter((r) => r.role === 'THAU_PHU').map((r) => r.projectId))];
  const ownContracts = partnerId && subProjects.length
    ? await prisma.contract.findMany({ where: { projectId: { in: subProjects }, direction: 'GIAO_THAU', partyBId: partnerId }, select: { id: true, projectId: true } })
    : [];
  return {
    features: Object.fromEntries(settings.map((s) => [s.projectId, featureFlagsOf(s)])),
    ownContracts,
    chat: Object.fromEntries(settings.map((s) => [s.projectId, {
      nhanTin: s.externalChat === true,
      nhanTinRieng: s.externalDirectChat === true,
      goi: s.externalCalls === true,
    }])),
  };
}

function requestPath(request: { originalUrl?: string; url?: string }): string {
  return (request.originalUrl ?? request.url ?? '').split('?')[0];
}

/** Đường liên lạc, không gồm đường cấu hình tài khoản ngoài (`.../tai-khoan-ngoai/lien-lac`). */
function isLienLacPath(path: string): boolean {
  return path === '/api/lien-lac' || path.startsWith('/api/lien-lac/');
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() === 'ws') {
      const client = context.switchToWs().getClient<{ user?: UserContext }>();
      const user = client?.user;
      if (!user) throw new UnauthorizedException('Chưa đăng nhập hoặc phiên đăng nhập đã hết hạn.');
      if (user.external) {
        if (!externalChatEnabled(user)) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
      } else if (!canAnywhere(user, 'LIEN_LAC_DUNG')) throw new ForbiddenException('Bạn không có quyền nhắn tin.');
      return true;
    }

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
    // VC-4 (docs/74): mã thông báo cài hai lớp chỉ gọi được thông tin của mình và các đường cài hai lớp.
    if (payload.scope === 'CAI_HAI_LOP') {
      const path = requestPath(request);
      if (path !== '/api/toi' && !path.startsWith('/api/toi/hai-lop')) {
        throw new ForbiddenException('Tài khoản của anh/chị phải cài xác thực hai lớp trước khi dùng phần mềm.');
      }
      user.twoFactorSetupOnly = true;
    }
    // M8-2 (docs/46 mục M8): tài khoản ngoài bị chặn mọi đường dẫn, trừ đường dẫn mở đích danh cho vai trò của họ.
    if (user.external) {
      const allowed = this.reflector.getAllAndOverride<ExternalRole[] | undefined>(EXTERNAL_ALLOWED_KEY, [context.getHandler(), context.getClass()]);
      const path = requestPath(request);
      const openedByFlag = isLienLacPath(path) && externalChatEnabled(user);
      if (!openedByFlag && !externalMayCall(user, allowed)) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
    }
    request.user = user;
    return true;
  }
}
