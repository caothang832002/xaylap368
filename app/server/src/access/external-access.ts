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
import type { ExternalChatFlags, ExternalFeatureFlags, ExternalScope, UserContext } from './user-context.js';

// M8-10 (docs/58 mục G.2): thêm nhà cung cấp. Nhà cung cấp KHÔNG được hưởng các đường dẫn mở cho ba bên thi công (BEN_THI_CONG_NGOAI).
export const EXTERNAL_ROLES = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU', 'NHA_CUNG_CAP'] as const satisfies readonly Role[];
export type ExternalRole = (typeof EXTERNAL_ROLES)[number];

export const EXTERNAL_ROLE_LABELS: Record<ExternalRole, string> = {
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  THAU_PHU: 'Thầu phụ',
  NHA_CUNG_CAP: 'Nhà cung cấp',
};

export function isExternalRole(role: string): role is ExternalRole {
  return (EXTERNAL_ROLES as readonly string[]).includes(role);
}

export const EXTERNAL_ALLOWED_KEY = 'xaylap368:tai-khoan-ngoai';

/** Mở một đường dẫn cho các vai trò ngoài nêu tên. Không gắn = tài khoản ngoài bị chặn. */
export const ExternalAllowed = (...roles: ExternalRole[]) => SetMetadata(EXTERNAL_ALLOWED_KEY, roles);

/** Hai bên giám sát, nghiệm thu phía chủ đầu tư. */
export const BEN_GIAM_SAT: ExternalRole[] = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'];
/** Ba bên ngoài của công trường (tư vấn giám sát, chủ đầu tư, thầu phụ). Không gồm nhà cung cấp (M8-10). */
export const BEN_THI_CONG_NGOAI: ExternalRole[] = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU', 'THAU_PHU'];
/** Mọi tài khoản ngoài, kể cả nhà cung cấp: chỉ dùng cho đường dẫn chung (thông tin mình, đổi mật khẩu, danh sách dự án, trang đầu). */
export const MOI_TAI_KHOAN_NGOAI: ExternalRole[] = [...EXTERNAL_ROLES];

/**
 * M29-9 (docs/62 mục 4.8): sự kiện kênh mà tài khoản ngoài được nhận khi dự án bật nhắn tin.
 * Đường HTTP `/lien-lac/*` không gắn @ExternalAllowed. AuthGuard chỉ mở khi cờ của dự án đang bật.
 * Cờ tắt thì danh sách này không được dùng: cổng và kênh vẫn đóng.
 */
export const EXTERNAL_CHAT_REALTIME_EVENTS: readonly string[] = [
  'TIN_MOI',
  'THU_HOI',
  'DA_XEM',
  'THANH_VIEN',
  'CUOC_GOI_DEN',
  'CUOC_GOI_KET_THUC',
  'GHI_AM_BAT_DAU',
  'GHI_AM_DUNG',
];

export function externalChatRealtimeAllowed(kind: string): boolean {
  return EXTERNAL_CHAT_REALTIME_EVENTS.includes(kind);
}

export interface ExternalConversationGate {
  kind: string;
  projectId: string | null;
  allowExternal: boolean;
}

function chatProjectIds(me: UserContext, flag: keyof ExternalChatFlags): string[] {
  if (!me.external) return [];
  const chat = me.externalScope?.chat;
  if (!chat) return [];
  const ids: string[] = [];
  for (const role of me.roles) {
    if (!role.projectId || !isExternalRole(role.role)) continue;
    if (chat[role.projectId]?.[flag] === true && !ids.includes(role.projectId)) ids.push(role.projectId);
  }
  return ids;
}

/** Có ít nhất một dự án mà tài khoản ngoài được nhắn tin. */
export function externalChatEnabled(me: UserContext): boolean {
  return chatProjectIds(me, 'nhanTin').length > 0;
}

/** Có ít nhất một dự án cho phép nhắn riêng với người trong công ty. */
export function externalDirectChatEnabled(me: UserContext): boolean {
  return chatProjectIds(me, 'nhanTinRieng').length > 0;
}

/** Cuộc trò chuyện tài khoản ngoài được đọc: nhóm hoặc đối tượng đã bật cờ, đúng dự án, hoặc 1–1 khi được nhắn riêng. */
export function externalMayReadConversation(me: UserContext, conversation: ExternalConversationGate): boolean {
  if (!me.external) return true;
  if (conversation.kind === 'MOT_MOT') return externalDirectChatEnabled(me);
  if (conversation.kind !== 'NHOM' && conversation.kind !== 'DOI_TUONG') return false;
  if (!conversation.allowExternal || !conversation.projectId) return false;
  return chatProjectIds(me, 'nhanTin').includes(conversation.projectId);
}

/** Gọi chỉ trong cuộc đã được đọc, và dự án đó bật cờ gọi. 1–1 cần thêm cờ gọi ở một dự án của họ. */
export function externalMayCallInConversation(me: UserContext, conversation: ExternalConversationGate): boolean {
  if (!me.external) return true;
  if (!externalMayReadConversation(me, conversation)) return false;
  if (conversation.kind === 'MOT_MOT') return chatProjectIds(me, 'goi').length > 0;
  if (!conversation.projectId) return false;
  return chatProjectIds(me, 'goi').includes(conversation.projectId);
}

/** Tài khoản ngoài có được gọi đường dẫn mở cho `allowed` không. */
export function externalMayCall(ctx: UserContext, allowed: readonly ExternalRole[] | undefined): boolean {
  if (!ctx.external) return true;
  if (!allowed?.length) return false;
  return ctx.roles.some((r) => (allowed as readonly string[]).includes(r.role));
}

// ------------------------------------------------------------ Phần việc mở thêm theo dự án (M8-6)

export type ExternalFeature = keyof ExternalFeatureFlags;

/** Mọi cờ, kèm vai trò ngoài được hưởng và lời giải thích để màn hình cấu hình hiển thị. Mặc định TẮT hết. */
type FeatureColumn = 'subPayments' | 'subSupplied' | 'subSiteIssues' | 'subOwnPrices' | 'supervisorContract' | 'supervisorSafety' | 'supervisorQuality' | 'ownerSchedule' | 'supervisorSchedule' | 'ownerReports' | 'externalFolders' | 'supplierPayables';
/** `MOI_TAI_KHOAN_NGOAI`: cờ áp cho mọi tài khoản ngoài của dự án (hồ sơ dự án — còn xét vai trò được xem của từng thư mục). */
export const EXTERNAL_FEATURES: readonly { ma: ExternalFeature; vaiTro: ExternalRole | 'MOI_TAI_KHOAN_NGOAI'; ten: string; cot: FeatureColumn }[] = [
  { ma: 'thauPhuXemKyThanhToan', vaiTro: 'THAU_PHU', cot: 'subPayments', ten: 'Thầu phụ xem kỳ thanh toán đã duyệt của hợp đồng mình' },
  { ma: 'thauPhuXemVatTuCapHo', vaiTro: 'THAU_PHU', cot: 'subSupplied', ten: 'Thầu phụ xem vật tư cấp hộ của hợp đồng mình' },
  { ma: 'thauPhuXemTonTai', vaiTro: 'THAU_PHU', cot: 'subSiteIssues', ten: 'Thầu phụ xem tồn tại hiện trường giao cho mình' },
  { ma: 'thauPhuXemDonGia', vaiTro: 'THAU_PHU', cot: 'subOwnPrices', ten: 'Thầu phụ thấy đơn giá, thành tiền của chính hợp đồng mình' },
  { ma: 'tuVanGiamSatXemHopDong', vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorContract', ten: 'Tư vấn giám sát xem hợp đồng nhận thầu và BOQ' },
  // M23-5b (docs/56 mục 4.8): không có chi tiết nhạy cảm, tên người báo ẩn.
  { ma: 'tuVanGiamSatXemAnToan', vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorSafety', ten: 'Tư vấn giám sát xem sự cố an toàn (không chi tiết thương tích, không tên người báo)' },
  // M31-3 (docs/64 mục 4.2, 5): NCR và trạng thái bên mình trên NCR. Chủ đầu tư không có cờ này.
  { ma: 'tuVanGiamSatXemChatLuong', vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorQuality', ten: 'Tư vấn giám sát xem dữ liệu chất lượng (kế hoạch, phiếu kiểm tra, thí nghiệm, NCR) của dự án' },
  // M12-12 (docs/58 mục A.3, A.4.4): tiến độ chỉ đọc của hợp đồng nhận thầu — không tiền, không dòng BOQ, không lịch sử chỉnh.
  { ma: 'chuDauTuXemTienDo', vaiTro: 'CHU_DAU_TU', cot: 'ownerSchedule', ten: 'Chủ đầu tư xem tiến độ đang dùng của hợp đồng nhận thầu (chỉ %, không tiền)' },
  { ma: 'tuVanGiamSatXemTienDo', vaiTro: 'TU_VAN_GIAM_SAT', cot: 'supervisorSchedule', ten: 'Tư vấn giám sát xem tiến độ đang dùng của hợp đồng nhận thầu (chỉ %, không tiền)' },
  // M8-10 (docs/58 mục G.2): màn hình đặt cờ có đủ năm cờ mới (ownerSchedule, supervisorSchedule ở trên; ownerReports, externalFolders,
  // supplierPayables dưới đây). Hai cờ ownerReports, externalFolders vẫn sửa được ở đường dẫn riêng của M25-4, M27-1.
  { ma: 'chuDauTuXemBaoCaoTuan', vaiTro: 'CHU_DAU_TU', cot: 'ownerReports', ten: 'Chủ đầu tư xem báo cáo tuần đã gửi (đã che tiền nội bộ)' },
  { ma: 'moHoSoDuAnChoNgoai', vaiTro: 'MOI_TAI_KHOAN_NGOAI', cot: 'externalFolders', ten: 'Tài khoản ngoài xem hồ sơ dự án (chỉ thư mục mở cho vai trò của mình)' },
  { ma: 'nhaCungCapXemCongNo', vaiTro: 'NHA_CUNG_CAP', cot: 'supplierPayables', ten: 'Nhà cung cấp xem hóa đơn của mình, đã trả, còn phải trả' },
];

export const EXTERNAL_FEATURES_OFF: ExternalFeatureFlags = { thauPhuXemKyThanhToan: false, thauPhuXemVatTuCapHo: false, thauPhuXemTonTai: false, thauPhuXemDonGia: false, tuVanGiamSatXemHopDong: false, tuVanGiamSatXemAnToan: false, tuVanGiamSatXemChatLuong: false, chuDauTuXemTienDo: false, tuVanGiamSatXemTienDo: false, chuDauTuXemBaoCaoTuan: false, moHoSoDuAnChoNgoai: false, nhaCungCapXemCongNo: false };

type SettingRow = Partial<Record<(typeof EXTERNAL_FEATURES)[number]['cot'], boolean>>;

/** Dòng cấu hình của dự án (hoặc chưa có) → bộ cờ. */
export function featureFlagsOf(row: SettingRow | null | undefined): ExternalFeatureFlags {
  const flags = { ...EXTERNAL_FEATURES_OFF };
  for (const f of EXTERNAL_FEATURES) flags[f.ma] = row?.[f.cot] === true;
  return flags;
}

/** Phần việc `feature` có đang bật ở dự án `projectId` cho tài khoản ngoài này không (thiếu thông tin = tắt). */
export function externalFeatureOn(ctx: UserContext, projectId: string | null | undefined, feature: ExternalFeature): boolean {
  if (!ctx.external || !projectId) return false;
  return ctx.externalScope?.features[projectId]?.[feature] === true;
}

/** Tài khoản ngoài có vai trò `role` ở dự án này không. */
export function hasExternalRole(ctx: UserContext, projectId: string, role: ExternalRole): boolean {
  return Boolean(ctx.external) && ctx.roles.some((r) => r.role === role && r.projectId === projectId);
}

/** M25-4 (docs/58 mục B.5, G.2): kiểm tra cờ `ownerReports` của dự án (mặc định tắt). */
export async function ownerReportsEnabled(
  db: { externalAccessSetting: { findUnique(args: { where: { projectId: string }; select: { ownerReports: true } }): Promise<{ ownerReports: boolean } | null> } },
  projectId: string | null | undefined,
): Promise<boolean> {
  if (!projectId) return false;
  const row = await db.externalAccessSetting.findUnique({ where: { projectId }, select: { ownerReports: true } });
  return row?.ownerReports === true;
}

/**
 * Cửa của một đường dẫn ở MỘT dự án: tài khoản ngoài phải có ở dự án đó ít nhất một vai trò trong `gates` mà cờ tương ứng
 * đang bật (`null` = vai trò đó được mở sẵn, không cần cờ). Vai trò ở dự án khác không tính. Tài khoản trong công ty: bỏ qua.
 */
export function externalGateOpen(ctx: UserContext, projectId: string, gates: Partial<Record<ExternalRole, ExternalFeature | null>>): boolean {
  if (!ctx.external) return true;
  return ctx.roles.some((r) => {
    if (r.projectId !== projectId || !isExternalRole(r.role)) return false;
    const gate = gates[r.role];
    if (gate === undefined) return false;
    return gate === null || externalFeatureOn(ctx, projectId, gate);
  });
}

/** Mã các hợp đồng của chính thầu phụ ở những dự án đang bật `feature`. */
export function ownContractIdsWith(ctx: UserContext, feature: ExternalFeature): string[] {
  const scope: ExternalScope | undefined = ctx.externalScope;
  if (!ctx.external || !scope) return [];
  return scope.ownContracts.filter((c) => hasExternalRole(ctx, c.projectId, 'THAU_PHU') && externalFeatureOn(ctx, c.projectId, feature)).map((c) => c.id);
}

/** Kỳ thanh toán thầu phụ được thấy: từ lúc 368 đã duyệt nội bộ trở đi (không thấy kỳ nháp, chờ duyệt, đã hủy). */
export const SUB_VISIBLE_PAYMENT_STATUSES = ['DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT'] as const;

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
  // M8-10: nhà cung cấp không thấy hợp đồng nào (đơn mua của mình đọc ở cổng nhà cung cấp).
  const perProject = ctx.roles.filter((r) => r.projectId !== null && isExternalRole(r.role) && r.role !== 'NHA_CUNG_CAP').map((r) =>
    r.role === 'THAU_PHU'
      ? { projectId: r.projectId, direction: 'GIAO_THAU', partyBId: ctx.partnerId ?? KHONG_KHOP }
      : { projectId: r.projectId, direction: 'NHAN_THAU' },
  );
  return perProject.length ? { OR: perProject } : { id: KHONG_KHOP };
}

function siteIssueCondition(ctx: UserContext): Where {
  const perProject: Where[] = [];
  for (const r of ctx.roles) {
    if (r.projectId === null || !isExternalRole(r.role)) continue;
    if (r.role === 'NHA_CUNG_CAP') continue; // M8-10: nhà cung cấp không thấy tồn tại hiện trường.
    if (r.role !== 'THAU_PHU') perProject.push({ projectId: r.projectId });
    else if (ctx.partnerId && externalFeatureOn(ctx, r.projectId, 'thauPhuXemTonTai')) perProject.push({ projectId: r.projectId, responsiblePartnerId: ctx.partnerId });
  }
  return perProject.length ? { OR: perProject } : { id: KHONG_KHOP };
}

/**
 * M23-5b (docs/56 mục 4.5, 4.8): sự cố an toàn. Thầu phụ thấy sự cố CHÍNH MÌNH báo hoặc gắn đối tác mình (dự án mình, không cần cờ).
 * Tư vấn giám sát thấy sự cố của dự án khi dự án bật cờ `tuVanGiamSatXemAnToan` (mặc định tắt). Chủ đầu tư: không.
 * Bảng con (người liên quan, chi tiết nhạy cảm, điều tra, nghĩa vụ, hành động, ghi chú, quan sát) đóng hẳn với tài khoản ngoài.
 */
function safetyEventCondition(ctx: UserContext): Where {
  const perProject: Where[] = [];
  for (const r of ctx.roles) {
    if (r.projectId === null || !isExternalRole(r.role)) continue;
    if (r.role === 'THAU_PHU') {
      const own: Where[] = [{ reporterId: ctx.userId }];
      if (ctx.partnerId) own.push({ partnerId: ctx.partnerId });
      perProject.push({ projectId: r.projectId, OR: own });
    } else if (r.role === 'TU_VAN_GIAM_SAT' && externalFeatureOn(ctx, r.projectId, 'tuVanGiamSatXemAnToan')) {
      perProject.push({ projectId: r.projectId });
    }
  }
  return perProject.length ? { OR: perProject } : { id: KHONG_KHOP };
}

/**
 * M31-3b (docs/64 mục 4.2, 5): dự án mà tư vấn giám sát được xem dữ liệu chất lượng (cờ `tuVanGiamSatXemChatLuong`, mặc định tắt).
 * Thầu phụ, chủ đầu tư, nhà cung cấp: không có dự án nào (kế hoạch, phiếu, thí nghiệm chất lượng là việc nội bộ với họ).
 */
function supervisorQualityProjects(ctx: UserContext): string[] {
  return ctx.roles
    .filter((r) => r.projectId !== null && r.role === 'TU_VAN_GIAM_SAT' && externalFeatureOn(ctx, r.projectId, 'tuVanGiamSatXemChatLuong'))
    .map((r) => r.projectId!);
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
    // M8-6: kỳ thanh toán — chỉ thầu phụ, chỉ hợp đồng của mình ở dự án đã bật cờ, chỉ kỳ đã duyệt trở đi. Vai trò ngoài khác,
    // dự án chưa bật: danh sách hợp đồng rỗng nên không khớp dòng nào.
    case 'PaymentPeriod':
      return { contractId: { in: ownContractIdsWith(ctx, 'thauPhuXemKyThanhToan') }, status: { in: [...SUB_VISIBLE_PAYMENT_STATUSES] } };
    case 'PaymentLine':
      return { contractId: { in: ownContractIdsWith(ctx, 'thauPhuXemKyThanhToan') }, period: { status: { in: [...SUB_VISIBLE_PAYMENT_STATUSES] } } };
    case 'PaymentDeduction':
      return { period: { contractId: { in: ownContractIdsWith(ctx, 'thauPhuXemKyThanhToan') }, status: { in: [...SUB_VISIBLE_PAYMENT_STATUSES] } } };
    // M8-6: tồn tại hiện trường — bên giám sát thấy cả dự án như M8-2; thầu phụ chỉ thấy tồn tại giao cho ĐỐI TÁC MÌNH, khi bật cờ.
    case 'SiteIssue':
      return siteIssueCondition(ctx);
    // M8-6: sổ kho không mở cho tài khoản ngoài ở lớp lọc dòng. Vật tư cấp hộ của thầu phụ đọc ở
    // src/external/external-portal.controller.ts sau khi đã kiểm hợp đồng là của chính họ và cờ đang bật.
    case 'StockVoucher':
    case 'StockVoucherLine':
    case 'StockEntry':
    case 'Warehouse':
      return { id: KHONG_KHOP };
    // M11 (docs/47): thay đổi hợp đồng, mốc hợp đồng là việc nội bộ của 368 — không mở cho tài khoản ngoài ở lớp lọc dòng.
    case 'ContractChange':
    case 'ContractChangeSource':
    case 'ContractChangeLine':
    case 'ContractChangeApproval':
    case 'ContractChangeTimeLine':
    // M11-4: dòng điều chỉnh giá, phát sinh đưa vào kỳ — kỳ thầu phụ được thấy (đã duyệt trở đi) dùng số ĐÃ CHỤP của kỳ, không cần đọc bảng này.
    case 'ContractChangePriceLine':
    case 'PaymentPeriodChange':
    case 'ContractMilestone':
    // M25-1 (docs/58 mục B.9 số 7): báo cáo dựng sẵn chỉ dành cho nội bộ.
    case 'SavedReportRun':
    // M23-5b: bảng con của sự cố an toàn không mở cho tài khoản ngoài (PL-17).
    case 'SafetyEventPerson':
    case 'SafetyEventSensitive':
    case 'SafetyInvestigation':
    case 'SafetyEventObligation':
    case 'SafetyEventAction':
    case 'SafetyEventNote':
    case 'SafetyObservation':
    // M23-7: giờ công nhập tay của chỉ số an toàn là số nội bộ.
    case 'SafetyManhourEntry':
    // M8-10 (docs/58 mục G.2): mua sắm đóng ở lớp lọc dòng. Nhà cung cấp đọc phần của mình ở src/external/supplier-portal.controller.ts
    // sau khi đã kiểm đối tác, dự án được mời và cờ; không bao giờ đi qua đường dẫn mua sắm nội bộ.
    case 'MaterialRequisition':
    case 'MaterialRequisitionLine':
    case 'QuotationRequest':
    case 'QuotationRequestLine':
    case 'QuotationInvite':
    case 'Quotation':
    case 'QuotationLine':
    case 'QuotationAward':
    case 'QuotationAwardLine':
    case 'PurchaseOrder':
    case 'PurchaseOrderLine':
    case 'PurchaseOrderDeliveryPlan':
    case 'PurchaseOrderDeliveryPlanLine':
    case 'ReceiptInspection':
    case 'ReceiptInspectionLine':
    case 'SupplierInvoice':
    case 'SupplierInvoiceLine':
    // AI-4 (docs/75): lý do chấp nhận cờ đơn giá là việc nội bộ.
    case 'PriceFlagAcceptance':
      return { id: KHONG_KHOP };
    case 'SafetyEvent':
      return safetyEventCondition(ctx);
    // M31-3 (docs/64 mục 4.4, 5): NCR đi theo tồn tại được thấy (thầu phụ: giao cho đối tác mình, cờ thauPhuXemTonTai); tư vấn giám sát còn
    // phải có cờ tuVanGiamSatXemChatLuong — kiểm ở controller. Kiểm tra lại cùng điều kiện.
    case 'NonConformance':
      return { siteIssue: siteIssueCondition(ctx) };
    case 'NonConformanceVerification':
      return { nonConformance: { siteIssue: siteIssueCondition(ctx) } };
    // M31-3b (docs/64 mục 4.2, 5): tư vấn giám sát xem kế hoạch (đã trình trở đi), phiếu kiểm tra chất lượng đã gửi, thí nghiệm và chấp thuận
    // điểm dừng của dự án đã bật cờ tuVanGiamSatXemChatLuong. Phiếu an toàn – môi trường (cùng bảng FieldInspection) giữ nguyên như M23.
    case 'QualityPlan':
      return { projectId: { in: supervisorQualityProjects(ctx) }, status: { not: 'NHAP' } };
    // Mục kế hoạch và chấp thuận điểm dừng: tư vấn giám sát của dự án luôn ghi, xem được chấp thuận điểm dừng (M31-1b, không cần cờ);
    // vai trò ngoài khác không thấy.
    case 'QualityPlanItem':
    case 'QualityHoldRelease':
      return { projectId: { in: ctx.roles.filter((r) => r.projectId !== null && r.role === 'TU_VAN_GIAM_SAT').map((r) => r.projectId!) } };
    case 'QualityTest':
    case 'QualityTestResult':
      return { projectId: { in: supervisorQualityProjects(ctx) } };
    case 'FieldInspection':
      return { OR: [{ domain: { not: 'CHAT_LUONG' } }, { domain: 'CHAT_LUONG', status: 'DA_GUI', projectId: { in: supervisorQualityProjects(ctx) } }] };
    case 'FieldInspectionResult':
      return {
        OR: [
          { inspection: { domain: { not: 'CHAT_LUONG' } } },
          { inspection: { domain: 'CHAT_LUONG', status: 'DA_GUI', projectId: { in: supervisorQualityProjects(ctx) } } },
        ],
      };
    default:
      return null;
  }
}

// ------------------------------------------------------------ Tệp đính kèm (M8-4)

const TEP_BEN_GIAM_SAT = ['SiteDiary', 'AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi', 'SiteIssue', 'SiteIssueFix', 'ProjectDocumentVersion', 'PartyStatusEvidence'] as const;

/**
 * Loại đối tượng mà tài khoản ngoài được XEM, TẢI tệp đính kèm — và chỉ khi chính đối tượng đó họ thấy được qua lớp lọc
 * (kiểm ở attachments.controller.ts). Loại không có ở đây: tài khoản ngoài không lấy được tệp, dù cùng dự án.
 */
export const EXTERNAL_ATTACHMENT_READ: Readonly<Record<ExternalRole, readonly string[]>> = {
  TU_VAN_GIAM_SAT: TEP_BEN_GIAM_SAT,
  CHU_DAU_TU: [...TEP_BEN_GIAM_SAT, 'Contract', 'ContractVersion'],
  // M8-6: ảnh tồn tại và ảnh sau sửa — chỉ lấy được khi chính tồn tại đó thầu phụ thấy được (giao cho mình, dự án đã bật cờ).
  // M27-1: tệp phiên bản hồ sơ. Thư mục có cho vai trò này hay không kiểm ở attachments.controller (documentFileVisible).
  THAU_PHU: ['Contract', 'ContractVersion', 'SiteIssue', 'SiteIssueFix', 'ProjectDocumentVersion'],
  // M8-10: nhà cung cấp không lấy tệp qua đường dẫn tệp chung (đường dẫn đó không mở cho họ).
  NHA_CUNG_CAP: [],
};

/** Loại đối tượng mà tài khoản ngoài được ĐÍNH KÈM tệp: văn bản trả lời đề trình, hỏi đáp; bản đã ký của biên bản nghiệm thu. */
export const EXTERNAL_ATTACHMENT_WRITE: Readonly<Record<ExternalRole, readonly string[]>> = {
  TU_VAN_GIAM_SAT: ['AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi'],
  CHU_DAU_TU: ['AcceptanceRecord', 'Submittal', 'SubmittalRound', 'Rfi'],
  // M8-10 (docs/58 mục G.2): ảnh sau sửa khi thầu phụ tự báo đã sửa tồn tại giao cho mình.
  THAU_PHU: ['SiteIssueFix'],
  NHA_CUNG_CAP: [],
};

export function externalAttachmentAllowed(ctx: UserContext, entityType: string, mode: 'read' | 'write'): boolean {
  if (!ctx.external) return true;
  const table = mode === 'read' ? EXTERNAL_ATTACHMENT_READ : EXTERNAL_ATTACHMENT_WRITE;
  return ctx.roles.some((r) => isExternalRole(r.role) && table[r.role].includes(entityType));
}
