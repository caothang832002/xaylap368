// M28-9b (docs/61 mục 3.3, 3.9, 4.9, 5): danh sách người cho ô chọn ở hộp Chỉ định người xem và Chia sẻ ra ngoài của kho hồ sơ.
// Không dùng `/nguoi-dung` (đòi quyền quản lý người dùng); ở đây người gọi đã qua kiểm quyền chỉ định/chia sẻ của đúng tài liệu,
// và chỉ nhận về mã, họ tên, mã vai trò của người trong phạm vi — không tên đăng nhập, không thông tin liên lạc.
import { EXTERNAL_ROLES } from '../access/external-access.js';
import { Role } from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Vai trò nội bộ (bỏ bốn vai trò của tài khoản ngoài) — lựa chọn "vai trò được tải lên" của thư mục. */
export const INTERNAL_ROLES: string[] = Object.values(Role).filter((role) => !(EXTERNAL_ROLES as readonly string[]).includes(role));

/** Số người tối đa trả về một lần; gõ thêm chữ để thu hẹp. */
export const PICK_LIMIT = 50;

export interface PickablePerson {
  id: string;
  hoTen: string;
  vaiTro: string[];
}

export interface PickFilter {
  /** false: tài khoản nội bộ (chỉ định); true: tài khoản ngoài (chia sẻ). */
  external: boolean;
  excludeUserId: string;
  /** Có dự án: chỉ người có vai trò ở dự án đó (nội bộ: cả vai trò toàn công ty). Trống: không giới hạn theo dự án. */
  projectId: string | null;
  /** Chỉ người có một trong các vai trò này; null = mọi vai trò. */
  roles: readonly string[] | null;
  q?: string;
  now?: Date;
}

export async function pickablePeople(prisma: PrismaService, filter: PickFilter): Promise<PickablePerson[]> {
  const now = filter.now ?? new Date();
  const text = filter.q?.trim().slice(0, 100);
  const roleWhere: Prisma.RoleAssignmentWhereInput = {
    ...(filter.roles ? { role: { in: filter.roles as Role[] } } : {}),
    ...(filter.projectId
      ? (filter.external ? { projectId: filter.projectId } : { OR: [{ projectId: filter.projectId }, { projectId: null, orgUnitId: null }] } /* M32-3: gán theo khu vực/đội không phải toàn công ty */)
      : {}),
  };
  const users = await prisma.user.findMany({
    where: {
      active: true,
      external: filter.external,
      id: { not: filter.excludeUserId },
      ...(filter.external ? { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } : {}),
      // GY-0032: gõ tên đăng nhập cũng ra người.
      ...(text ? { AND: [{ OR: [{ fullName: { contains: text, mode: 'insensitive' as const } }, { username: { contains: text, mode: 'insensitive' as const } }] }] } : {}),
      ...(filter.projectId || filter.roles ? { roles: { some: roleWhere } } : {}),
    },
    select: { id: true, fullName: true, roles: { where: roleWhere, select: { role: true } } },
    orderBy: { fullName: 'asc' },
    take: PICK_LIMIT,
  });
  return users.map((user) => ({ id: user.id, hoTen: user.fullName, vaiTro: [...new Set(user.roles.map((row) => row.role as string))].sort() }));
}
