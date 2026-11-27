// M8-2 (docs/46 mục M8): tài khoản ngoài (tư vấn giám sát, chủ đầu tư, thầu phụ) "chỉ thấy đúng phần việc được mời".
//
// Hai lớp, đều ở máy chủ:
// 1. ĐÓNG THEO MẶC ĐỊNH ở cổng: tài khoản ngoài bị từ chối MỌI đường dẫn, trừ đường dẫn có @ExternalAllowed(...) nêu đúng
//    vai trò ngoài của họ (AuthGuard kiểm). API mới thêm sau này tự động bị chặn với tài khoản ngoài cho đến khi có người
//    chủ động mở. Danh sách đang mở được bài kiểm thử tests/server/external-accounts.test.ts chốt lại.
// 2. LỌC DÒNG trong lớp lọc phạm vi dùng chung (project-scope.ts): ngoài điều kiện dự án, tài khoản ngoài còn bị thu hẹp
//    theo bảng EXTERNAL_ROW_RULES dưới đây (thầu phụ chỉ thấy hợp đồng giao thầu của chính đối tác mình, v.v.).
//
// Phạm vi mặc định ở đây do phiên tự động đặt, chờ 368 chốt (docs/46 mục "Ghi chú triển khai M8-2").

import { SetMetadata } from '@nestjs/common';
import type { Role } from '../generated/prisma/enums.js';
import type { UserContext } from './user-context.js';

export const EXTERNAL_ROLES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'] as const satisfies readonly Role[];
export type ExternalRole = (typeof EXTERNAL_ROLES)[number];

export const EXTERNAL_ROLE_LABELS: Record<ExternalRole, string> = {
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  THAU_PHU: 'Thầu phụ',
};

export function isExternalRole(role: string): role is ExternalRole {
  return (EXTERNAL_ROLES as readonly string[]).includes(role);
}

export const EXTERNAL_ALLOWED_KEY = 'xaylap368:tai-khoan-ngoai';

/** Mở một đường dẫn cho các vai trò ngoài nêu tên. Không gắn = tài khoản ngoài bị chặn. */
export const ExternalAllowed = (...roles: ExternalRole[]) => SetMetadata(EXTERNAL_ALLOWED_KEY, roles);

/** Hai bên giám sát, nghiệm thu phía chủ đầu tư. */
export const BEN_GIAM_SAT: ExternalRole[] = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'];
export const MOI_TAI_KHOAN_NGOAI: ExternalRole[] = [...EXTERNAL_ROLES];

/** Tài khoản ngoài có được gọi đường dẫn mở cho `allowed` không. */
export function externalMayCall(ctx: UserContext, allowed: readonly ExternalRole[] | undefined): boolean {
  if (!ctx.external) return true;
  if (!allowed?.length) return false;
  return ctx.roles.some((r) => (allowed as readonly string[]).includes(r.role));
}

/** Mã không tồn tại: điều kiện không bao giờ khớp (tài khoản thầu phụ chưa gắn đối tác thì không thấy hợp đồng nào). */
const KHONG_KHOP = '00000000-0000-0000-0000-000000000000';

type Where = Record<string, unknown>;

/**
 * Điều kiện lọc dòng thêm cho tài khoản ngoài, theo bảng và theo vai trò ở từng dự án. Trả `null` = không thu hẹp thêm.
 * - Hợp đồng: thầu phụ chỉ thấy hợp đồng GIAO THẦU mà bên nhận là đối tác của mình (không thấy hợp đồng nhận thầu của 368
 *   với chủ đầu tư, không thấy hợp đồng của thầu phụ khác). Tư vấn giám sát, chủ đầu tư chỉ thấy hợp đồng NHẬN THẦU.
 * - Phiên bản hợp đồng, dòng BOQ: chỉ của phiên bản đã hiệu lực.
 * - Nhật ký thi công, đề trình: không thấy bản nháp chưa gửi.
 * - Biên bản nghiệm thu: không thấy bản nháp, không thấy nghiệm thu nội bộ; thu hẹp theo hợp đồng nhận thầu làm ở
 *   project-scope.ts (cần tra hợp đồng).
 */
function contractCondition(ctx: UserContext): Where {
  const perProject = ctx.roles.filter((r) => r.projectId !== null && isExternalRole(r.role)).map((r) =>
    r.role === 'THAU_PHU'
      ? { projectId: r.projectId, direction: 'GIAO_THAU', partyBId: ctx.partnerId ?? KHONG_KHOP }
      : { projectId: r.projectId, direction: 'NHAN_THAU' },
  );
  return perProject.length ? { OR: perProject } : { id: KHONG_KHOP };
}

export function externalRowCondition(ctx: UserContext, model: string): Where | null {
  if (!ctx.external) return null;
  switch (model) {
    case 'Contract':
      return contractCondition(ctx);
    // Phần, phiên bản, dòng BOQ đi theo hợp đồng được thấy. M8-4: chỉ phiên bản ĐÃ HIỆU LỰC (không thấy phụ lục đang soạn, chờ ký).
    case 'ContractPart':
      return { contract: contractCondition(ctx) };
    case 'ContractVersion':
      return { status: 'HIEU_LUC', contract: contractCondition(ctx) };
    case 'BoqLine':
      return { contract: contractCondition(ctx), version: { status: 'HIEU_LUC' } };
    case 'SiteDiary':
      return { status: { not: 'NHAP' } };
    case 'Submittal':
      return { status: { not: 'NHAP' } };
    case 'AcceptanceRecord':
      return { status: { not: 'NHAP' }, type: { not: 'NOI_BO' } };
    default:
      return null;
  }
}

// ------------------------------------------------------------ Tệp đính kèm (M8-4)

const TEP_BEN_GIAM_SAT = ['SiteDiary', 'AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi', 'SiteIssue', 'SiteIssueFix'] as const;

/**
 * Loại đối tượng mà tài khoản ngoài được XEM, TẢI tệp đính kèm — và chỉ khi chính đối tượng đó họ thấy được qua lớp lọc
 * (kiểm ở attachments.controller.ts). Loại không có ở đây: tài khoản ngoài không lấy được tệp, dù cùng dự án.
 */
export const EXTERNAL_ATTACHMENT_READ: Readonly<Record<ExternalRole, readonly string[]>> = {
  TU_VAN_GIAM_SAT: TEP_BEN_GIAM_SAT,
  CHU_DAU_TU: [...TEP_BEN_GIAM_SAT, 'Contract', 'ContractVersion'],
  THAU_PHU: ['Contract', 'ContractVersion'],
};

/** Loại đối tượng mà tài khoản ngoài được ĐÍNH KÈM tệp: văn bản trả lời đề trình, hỏi đáp; bản đã ký của biên bản nghiệm thu. */
export const EXTERNAL_ATTACHMENT_WRITE: Readonly<Record<ExternalRole, readonly string[]>> = {
  TU_VAN_GIAM_SAT: ['AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi'],
  CHU_DAU_TU: ['AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi'],
  THAU_PHU: [],
};

export function externalAttachmentAllowed(ctx: UserContext, entityType: string, mode: 'read' | 'write'): boolean {
  if (!ctx.external) return true;
  const table = mode === 'read' ? EXTERNAL_ATTACHMENT_READ : EXTERNAL_ATTACHMENT_WRITE;
  return ctx.roles.some((r) => isExternalRole(r.role) && table[r.role].includes(entityType));
}
