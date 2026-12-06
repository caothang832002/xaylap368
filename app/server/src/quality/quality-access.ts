// M31-3b (docs/64 mục 4.2, 5): quyền đọc dữ liệu chất lượng (kế hoạch, phiếu kiểm tra, thí nghiệm) của một dự án.
// Người trong công ty: CHAT_LUONG_XEM. Tư vấn giám sát (tài khoản ngoài): chỉ khi dự án bật cờ `tuVanGiamSatXemChatLuong` (mặc định tắt);
// dòng được thấy còn lọc ở src/access/external-access.ts (kế hoạch đã trình trở đi, phiếu đã gửi). Thầu phụ, chủ đầu tư: không.
import { ForbiddenException } from '@nestjs/common';
import { externalFeatureOn, externalGateOpen } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { requirePermission } from '../common/guards.js';

export function requireQualityRead(me: UserContext, projectId: string): void {
  if (me.external) {
    if (!externalGateOpen(me, projectId, { TU_VAN_GIAM_SAT: 'tuVanGiamSatXemChatLuong' })) {
      throw new ForbiddenException('Dự án chưa mở dữ liệu chất lượng cho tài khoản của bạn.');
    }
    return;
  }
  requirePermission(me, 'CHAT_LUONG_XEM', projectId);
}

/** Trước khi tải một bản ghi theo mã: tài khoản ngoài không có dự án nào bật cờ chất lượng thì từ chối luôn (403, không lộ có hay không). */
export function requireQualityReadSomewhere(me: UserContext): void {
  if (!me.external) return;
  const open = me.roles.some((r) => r.role === 'TU_VAN_GIAM_SAT' && r.projectId !== null && externalFeatureOn(me, r.projectId, 'tuVanGiamSatXemChatLuong'));
  if (!open) throw new ForbiddenException('Dự án chưa mở dữ liệu chất lượng cho tài khoản của bạn.');
}
