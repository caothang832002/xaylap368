// Kiểm tra quyền ở tầng nghiệp vụ, thông báo tiếng Việt.
import { ForbiddenException } from '@nestjs/common';
import type { Permission } from '../access/permissions.js';
import { can, type UserContext } from '../access/user-context.js';

export function requirePermission(ctx: UserContext, permission: Permission, projectId: string | null): void {
  if (!can(ctx, permission, projectId)) {
    throw new ForbiddenException(`Bạn không có quyền thực hiện thao tác này (cần quyền ${permission}).`);
  }
}

/** IAM-02 (bản tối thiểu): người lập không tự duyệt. */
export function requireDifferentApprover(creatorId: string | null | undefined, approverId: string): void {
  if (creatorId && creatorId === approverId) {
    throw new ForbiddenException('Người lập không được tự duyệt (IAM-02).');
  }
}
