// M20-1 (docs/53 mục 3.1): loại đối tượng gắn với việc, đường dẫn và quyền xem của phân hệ gốc.
// Người không xem được đối tượng chỉ nhận nhãn, không nhận mã hay đường dẫn.
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { zUuid } from '../common/validation.js';
import { canSeeMeeting, usesMeetings, viewerUnitId } from './meeting-access.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { entrySights } from '../correspondence/access.js';
import { documentVisibility } from '../doc-store/access.js';

export const LINK_TYPES = [
  'HOP_DONG',
  'PHU_LUC',
  'NHAT_KY',
  'BIEN_BAN_NGHIEM_THU',
  'KY_THANH_TOAN',
  'TON_TAI',
  'DE_TRINH',
  'HOI_DAP',
  'DON_MUA',
  'THAY_DOI_HOP_DONG',
  'CONG_VIEC_TIEN_DO',
  'MAY',
  'NHAN_VIEN',
  'CO_HOI_DU_THAU',
  // M23-5 (docs/53, docs/56 mục 3.5): việc khắc phục không ở hiện trường gắn với sự cố an toàn.
  'SU_CO_AN_TOAN',
  // M23-5b (docs/53, docs/56 mục 10): việc gắn với giấy phép làm việc của M23-3b.
  'GIAY_PHEP_LAM_VIEC',
  // M30-9 (docs/63 mục 4.6): việc sinh từ dòng kết luận biên bản họp trỏ về cuộc họp.
  'CUOC_HOP',
  // M28-4 (docs/61 mục 4.5, mục 10): việc sinh từ chuyển xử lý văn bản đến; văn bản đi, nội bộ; tài liệu kho hồ sơ.
  'VAN_BAN_DEN',
  'VAN_BAN_DI',
  'TAI_LIEU_KHO',
  // M31-3 (docs/53, docs/64 mục 4.4): biện pháp không ở hiện trường của NCR (đào tạo lại tổ đội, sửa biện pháp thi công). Mã = NonConformance.id.
  'NCR',
  'KHAC',
] as const;

export type LinkType = (typeof LINK_TYPES)[number];

export interface LinkView {
  loai: string;
  nhan: string;
  moDuoc: boolean;
  ma?: string;
  duongDan?: string;
}

/** Đường dẫn không có dấu #. `NHAN_VIEN` và `KHAC` không mở được. Mã không phải UUID thì null. */
export function linkPath(loai: string, ref: { id: string; projectId?: string | null; contractId?: string | null }): string | null {
  if (loai === 'NHAN_VIEN' || loai === 'KHAC') return null;
  if (!zUuid.safeParse(ref.id).success) return null;
  switch (loai) {
    case 'HOP_DONG':
      return `hop-dong/${ref.id}`;
    case 'PHU_LUC':
      return ref.contractId ? `hop-dong/${ref.contractId}` : null;
    case 'NHAT_KY':
      return `nhat-ky/${ref.id}`;
    case 'BIEN_BAN_NGHIEM_THU':
      return `nghiem-thu/${ref.id}`;
    case 'KY_THANH_TOAN':
      return `thanh-toan/${ref.id}`;
    case 'TON_TAI':
      return ref.projectId ? `du-an/${ref.projectId}/hien-truong/ton-tai/${ref.id}` : null;
    case 'DE_TRINH':
      return ref.projectId ? `du-an/${ref.projectId}/hien-truong/de-trinh/${ref.id}` : null;
    case 'HOI_DAP':
      return ref.projectId ? `du-an/${ref.projectId}/hien-truong/hoi-dap/${ref.id}` : null;
    case 'DON_MUA':
      return ref.projectId ? `du-an/${ref.projectId}/kho/don-mua/${ref.id}` : null;
    case 'THAY_DOI_HOP_DONG':
      return `thay-doi/${ref.id}`;
    case 'CONG_VIEC_TIEN_DO':
      return ref.projectId ? `du-an/${ref.projectId}/tien-do/viec/${ref.id}` : null;
    case 'MAY':
      return `may/${ref.id}`;
    case 'CO_HOI_DU_THAU':
      return `dau-thau/co-hoi/${ref.id}`;
    case 'SU_CO_AN_TOAN':
      return ref.projectId ? `du-an/${ref.projectId}/an-toan/su-co/${ref.id}` : null;
    case 'GIAY_PHEP_LAM_VIEC':
      return ref.projectId ? `du-an/${ref.projectId}/an-toan/giay-phep/${ref.id}` : null;
    case 'CUOC_HOP':
      return `cuoc-hop/${ref.id}`;
    case 'NCR':
      return ref.projectId ? `du-an/${ref.projectId}/chat-luong/ncr/${ref.id}` : null;
    case 'VAN_BAN_DEN':
    case 'VAN_BAN_DI':
      return `van-thu/muc/${ref.id}`;
    case 'TAI_LIEU_KHO':
      return `kho-ho-so/tai-lieu/${ref.id}`;
    default:
      return null;
  }
}

/** Null khi người này không mở được đối tượng (kể cả đối tượng không tồn tại). */
export async function openLink(prisma: PrismaService, me: UserContext, loai: string, id: string): Promise<string | null> {
  // Tồn tại, đệ trình, hỏi đáp, đơn mua, việc tiến độ và phụ lục cần mã dự án hoặc mã hợp đồng lấy từ bản ghi.
  if (loai === 'NHAN_VIEN' || loai === 'KHAC') return null;
  if (!zUuid.safeParse(id).success) return null;
  const scoped = prisma.forUser(me);
  switch (loai) {
    case 'HOP_DONG': {
      const row = await scoped.contract.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    case 'PHU_LUC': {
      const row = await scoped.contractVersion.findUnique({ where: { id }, select: { contractId: true } });
      return row ? linkPath(loai, { id, contractId: row.contractId }) : null;
    }
    case 'NHAT_KY': {
      const row = await scoped.siteDiary.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    case 'BIEN_BAN_NGHIEM_THU': {
      const row = await scoped.acceptanceRecord.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    case 'KY_THANH_TOAN': {
      const row = await scoped.paymentPeriod.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    case 'TON_TAI': {
      const row = await scoped.siteIssue.findUnique({ where: { id }, select: { projectId: true } });
      return row ? linkPath(loai, { id, projectId: row.projectId }) : null;
    }
    case 'DE_TRINH': {
      const row = await scoped.submittal.findUnique({ where: { id }, select: { projectId: true } });
      return row ? linkPath(loai, { id, projectId: row.projectId }) : null;
    }
    case 'HOI_DAP': {
      const row = await scoped.rfi.findUnique({ where: { id }, select: { projectId: true } });
      return row ? linkPath(loai, { id, projectId: row.projectId }) : null;
    }
    case 'DON_MUA': {
      const row = await scoped.purchaseOrder.findUnique({ where: { id }, select: { projectId: true } });
      if (!row || !can(me, 'DON_MUA_XEM', row.projectId)) return null;
      return linkPath(loai, { id, projectId: row.projectId });
    }
    case 'THAY_DOI_HOP_DONG': {
      const row = await scoped.contractChange.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    case 'CONG_VIEC_TIEN_DO': {
      const row = await scoped.scheduleTask.findUnique({ where: { id }, select: { projectId: true } });
      return row ? linkPath(loai, { id, projectId: row.projectId }) : null;
    }
    case 'MAY': {
      const row = await prisma.machine.findUnique({ where: { id }, select: { id: true } });
      const allowed = canAnywhere(me, 'MAY_SUA') || canAnywhere(me, 'MAY_BAO_HONG') || canAnywhere(me, 'MAY_SUA_CHUA_XU_LY') || canAnywhere(me, 'DU_AN_XEM');
      return row && allowed ? linkPath(loai, { id }) : null;
    }
    case 'SU_CO_AN_TOAN': {
      const row = await scoped.safetyEvent.findUnique({ where: { id }, select: { projectId: true } });
      if (!row || !can(me, 'AN_TOAN_XEM', row.projectId)) return null;
      return linkPath(loai, { id, projectId: row.projectId });
    }
    case 'GIAY_PHEP_LAM_VIEC': {
      const row = await scoped.workPermit.findUnique({ where: { id }, select: { projectId: true } });
      if (!row || !can(me, 'AN_TOAN_XEM', row.projectId)) return null;
      return linkPath(loai, { id, projectId: row.projectId });
    }
    case 'NCR': {
      const row = await scoped.nonConformance.findUnique({ where: { id }, select: { projectId: true } });
      if (!row || !can(me, 'CHAT_LUONG_XEM', row.projectId)) return null;
      return linkPath(loai, { id, projectId: row.projectId });
    }
    case 'CUOC_HOP': {
      // Cuộc họp HAN_CHE: người không dự chỉ thấy nhãn, không mở được.
      if (!usesMeetings(me)) return null;
      const row = await prisma.meeting.findUnique({ where: { id }, include: { attendees: { select: { userId: true } } } });
      if (!row || !canSeeMeeting(row, me, await viewerUnitId(prisma, me))) return null;
      return linkPath(loai, { id });
    }
    case 'VAN_BAN_DEN':
    case 'VAN_BAN_DI': {
      // Mục sổ: người xem được mục (kể cả mức che "văn bản mật") mới mở được; đúng chiều (đến ↔ đi, nội bộ).
      if (me.external) return null;
      const row = await prisma.correspondence.findUnique({ where: { id }, select: { id: true, bookId: true, scope: true, projectId: true, orgUnitId: true, confidentiality: true, documentId: true, createdById: true, direction: true } });
      if (!row || (loai === 'VAN_BAN_DEN') !== (row.direction === 'DEN')) return null;
      const sight = (await entrySights(prisma, me, [row])).get(row.id);
      return sight ? linkPath(loai, { id }) : null;
    }
    case 'TAI_LIEU_KHO': {
      const seen = await documentVisibility(prisma, me, id);
      return seen.visible ? linkPath(loai, { id }) : null;
    }
    case 'CO_HOI_DU_THAU': {
      if (!canAnywhere(me, 'DAU_THAU_XEM')) return null;
      const row = await prisma.bidOpportunity.findUnique({ where: { id }, select: { id: true } });
      return row ? linkPath(loai, { id }) : null;
    }
    default:
      return null;
  }
}

export async function presentLink(prisma: PrismaService, me: UserContext, link: { objectType: string; objectId: string; label: string }): Promise<LinkView> {
  const path = await openLink(prisma, me, link.objectType, link.objectId);
  if (!path) return { loai: link.objectType, nhan: link.label, moDuoc: false };
  return { loai: link.objectType, nhan: link.label, moDuoc: true, ma: link.objectId, duongDan: path };
}
