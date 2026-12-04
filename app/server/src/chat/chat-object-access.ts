// M29-2 (docs/62 mục 4.1): cuộc trò chuyện gắn đối tượng dùng quyền xem của phân hệ gốc.
// NHAN_VIEN và KHAC không mở được. Tài khoản ngoài không được đồng bộ vào cuộc gắn đối tượng:
// họ chỉ vào nhóm đã mời khi dự án bật nhắn tin (M29-9).
import type { UserContext } from '../access/user-context.js';
import { externalFoldersEnabled, folderIsVisible, foldersOf } from '../dossiers/visibility.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, type TaskAccessRow } from '../work/work-access.js';
import { LINK_TYPES, openLink } from '../work/work-links.js';

const NOT_OPENABLE = new Set<string>(['NHAN_VIEN', 'KHAC']);

export const CHAT_OBJECT_TYPES = [
  ...LINK_TYPES.filter((loai) => !NOT_OPENABLE.has(loai)),
  'TAI_LIEU_KHO',
  'VAN_BAN_DEN',
  'CONG_VIEC',
] as const;

export type ChatObjectType = (typeof CHAT_OBJECT_TYPES)[number];

const OBJECT_LABEL: Record<string, string> = {
  HOP_DONG: 'Hợp đồng',
  PHU_LUC: 'Phụ lục',
  NHAT_KY: 'Nhật ký',
  BIEN_BAN_NGHIEM_THU: 'Biên bản nghiệm thu',
  KY_THANH_TOAN: 'Kỳ thanh toán',
  TON_TAI: 'Tồn tại',
  DE_TRINH: 'Đệ trình',
  HOI_DAP: 'Hỏi đáp',
  DON_MUA: 'Đơn mua',
  THAY_DOI_HOP_DONG: 'Thay đổi hợp đồng',
  CONG_VIEC_TIEN_DO: 'Công việc tiến độ',
  MAY: 'Máy',
  CO_HOI_DU_THAU: 'Cơ hội dự thầu',
  SU_CO_AN_TOAN: 'Sự cố an toàn', // M23-5
  GIAY_PHEP_LAM_VIEC: 'Giấy phép làm việc', // M23-5b
  TAI_LIEU_KHO: 'Tài liệu hồ sơ',
  VAN_BAN_DEN: 'Văn bản đến',
  CONG_VIEC: 'Việc',
};

export function isChatObjectType(loai: string): loai is ChatObjectType {
  return (CHAT_OBJECT_TYPES as readonly string[]).includes(loai);
}

function clip(value: string): string {
  const text = value.trim();
  return (text || 'Đối tượng').slice(0, 120);
}

function dayLabel(value: Date): string {
  return value.toISOString().slice(0, 10);
}

interface ObjectFacts {
  title: string;
  projectId: string | null;
}

async function lookupObject(prisma: PrismaService, loai: string, id: string): Promise<ObjectFacts | null> {
  switch (loai) {
    case 'HOP_DONG': {
      const row = await prisma.contract.findUnique({ where: { id }, select: { number: true, projectId: true } });
      return row ? { title: row.number, projectId: row.projectId } : null;
    }
    case 'PHU_LUC': {
      const row = await prisma.contractVersion.findUnique({ where: { id }, select: { number: true, projectId: true } });
      return row ? { title: row.number ?? 'Phụ lục', projectId: row.projectId } : null;
    }
    case 'NHAT_KY': {
      const row = await prisma.siteDiary.findUnique({ where: { id }, select: { date: true, projectId: true } });
      return row ? { title: `Nhật ký ${dayLabel(row.date)}`, projectId: row.projectId } : null;
    }
    case 'BIEN_BAN_NGHIEM_THU': {
      const row = await prisma.acceptanceRecord.findUnique({ where: { id }, select: { number: true, projectId: true } });
      return row ? { title: row.number, projectId: row.projectId } : null;
    }
    case 'KY_THANH_TOAN': {
      const row = await prisma.paymentPeriod.findUnique({ where: { id }, select: { periodNo: true, projectId: true } });
      return row ? { title: `Kỳ thanh toán ${row.periodNo}`, projectId: row.projectId } : null;
    }
    case 'TON_TAI': {
      const row = await prisma.siteIssue.findUnique({ where: { id }, select: { number: true, title: true, projectId: true } });
      return row ? { title: `${row.number} ${row.title}`, projectId: row.projectId } : null;
    }
    case 'DE_TRINH': {
      const row = await prisma.submittal.findUnique({ where: { id }, select: { number: true, title: true, projectId: true } });
      return row ? { title: `${row.number} ${row.title}`, projectId: row.projectId } : null;
    }
    case 'HOI_DAP': {
      const row = await prisma.rfi.findUnique({ where: { id }, select: { number: true, subject: true, projectId: true } });
      return row ? { title: `${row.number} ${row.subject}`, projectId: row.projectId } : null;
    }
    case 'DON_MUA': {
      const row = await prisma.purchaseOrder.findUnique({ where: { id }, select: { number: true, projectId: true } });
      return row ? { title: row.number, projectId: row.projectId } : null;
    }
    case 'THAY_DOI_HOP_DONG': {
      const row = await prisma.contractChange.findUnique({ where: { id }, select: { number: true, title: true, projectId: true } });
      return row ? { title: `${row.number} ${row.title}`, projectId: row.projectId } : null;
    }
    case 'CONG_VIEC_TIEN_DO': {
      const row = await prisma.scheduleTask.findUnique({ where: { id }, select: { name: true, projectId: true } });
      return row ? { title: row.name, projectId: row.projectId } : null;
    }
    case 'MAY': {
      const row = await prisma.machine.findUnique({ where: { id }, select: { code: true, name: true } });
      return row ? { title: `${row.code} ${row.name}`, projectId: null } : null;
    }
    case 'CO_HOI_DU_THAU': {
      const row = await prisma.bidOpportunity.findUnique({ where: { id }, select: { code: true, packageName: true } });
      return row ? { title: `${row.code} ${row.packageName}`, projectId: null } : null;
    }
    case 'CONG_VIEC': {
      const row = await prisma.workTask.findUnique({ where: { id }, select: { title: true, projectId: true } });
      return row ? { title: row.title, projectId: row.projectId } : null;
    }
    case 'TAI_LIEU_KHO':
    case 'VAN_BAN_DEN': {
      const row = await prisma.projectDocument.findUnique({ where: { id }, select: { name: true, projectId: true } });
      return row ? { title: row.name, projectId: row.projectId } : null;
    }
    default:
      return null;
  }
}

/** Tên cuộc trò chuyện và dự án gắn kèm (nếu có). Không thay cho bước kiểm quyền. */
export async function chatObjectFacts(prisma: PrismaService, loai: string, id: string): Promise<ObjectFacts> {
  const found = await lookupObject(prisma, loai, id);
  return { title: clip(found?.title ?? OBJECT_LABEL[loai] ?? 'Đối tượng'), projectId: found?.projectId ?? null };
}

async function documentVisible(prisma: PrismaService, me: UserContext, documentId: string, incomingOnly: boolean): Promise<boolean> {
  const scoped = prisma.forUser(me);
  const doc = await scoped.projectDocument.findUnique({ where: { id: documentId }, select: { projectId: true, folderId: true, direction: true } });
  if (!doc) return false;
  if (incomingOnly && doc.direction !== 'DEN') return false;
  const folders = await foldersOf(scoped, doc.projectId);
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const folder = byId.get(doc.folderId);
  if (!folder) return false;
  const open = me.external ? await externalFoldersEnabled(scoped, doc.projectId) : true;
  return folderIsVisible(me, doc.projectId, folder, byId, open);
}

/** Người này có xem được đối tượng theo phân hệ gốc hay không. Không phân biệt "không có" và "không được xem". */
async function canSeeWorkTask(prisma: PrismaService, me: UserContext, id: string): Promise<boolean> {
  const row = await prisma.workTask.findUnique({
    where: { id },
    select: {
      assignerId: true, assigneeId: true, reviewerId: true, projectId: true, orgUnitId: true, private: true,
      members: { select: { userId: true } },
    },
  });
  if (!row) return false;
  const task: TaskAccessRow = {
    assignerId: row.assignerId,
    assigneeId: row.assigneeId,
    reviewerId: row.reviewerId,
    projectId: row.projectId,
    orgUnitId: row.orgUnitId,
    private: row.private,
    memberUserIds: row.members.map((member) => member.userId),
  };
  return canSeeTask(task, me, await accessFacts(prisma, me));
}

export async function canViewChatObject(prisma: PrismaService, me: UserContext, loai: string, id: string): Promise<boolean> {
  if (!isChatObjectType(loai) || me.external) return false;
  if (loai === 'CONG_VIEC') return canSeeWorkTask(prisma, me, id);
  if (loai === 'TAI_LIEU_KHO' || loai === 'VAN_BAN_DEN') return documentVisible(prisma, me, id, loai === 'VAN_BAN_DEN');
  return (await openLink(prisma, me, loai, id)) !== null;
}
