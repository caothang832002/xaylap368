// M29-8 (docs/62 mục 3.3, 4.6, mục 6 số 3): gắn tin làm căn cứ.
// Bản chụp bất biến có mã băm. Tệp trỏ cùng byte (cùng sha256 và storageKey) sau khi đối chiếu mã băm trên đĩa.
// Không tự tạo nhật ký, tồn tại, thay đổi. Lập mới chỉ trả nội dung điền sẵn.
// Giờ máy chủ: chứng cứ nội bộ CHUA-DOI-CHIEU (PL-16). Không bật quy tắc CHAN.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { can, inProjectSet, projectsWith, type ProjectSet, type UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { requirePermission } from '../common/guards.js';
import { writeAudit } from '../common/audit.js';
import { confidentialityWhere, loadDocAccess } from '../doc-store/access.js';
import { folderIsVisible, type DossierFolderRow } from '../dossiers/visibility.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { accessFacts, canSeeTask, isRelated, type AccessFacts } from '../work/work-access.js';
import { CHAT_FILE_TYPE } from './chat-files.js';
import { lienLacConfig } from './chat-config.js';
import { ghiSuKienLienLac, phatSuKienLienLac } from './chat-realtime.js';
import { foldVietnamese, searchTextOf } from './chat-rules.js';
import {
  CLOCK_LABEL, evidenceCreatePath, evidenceTimelineNote, formatServerTimeVn, hashEvidenceSnapshot, isEvidenceTarget, LEGAL_VALUE, MAX_EVIDENCE_MESSAGES, TARGET_LABEL,
  type EvidenceTarget,
} from './chat-evidence-snapshot.js';

const TX = { timeout: 20_000, maxWait: 20_000 };
const NOT_IN_CONVERSATION = 'Bạn không ở trong cuộc trò chuyện này.';
const MODULE_OFF = 'Phân hệ nhắn tin đang tắt.';
const SAME_TARGET = 'Tin này đã gắn vào đối tượng này.';
const NOT_CONTIGUOUS = 'Chỉ gắn được các tin liên tiếp.';
const HIDDEN = 'Không tìm thấy đối tượng.';

type Db = PrismaService | Prisma.TransactionClient;

interface MessageFile {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
  storageKey: string;
  capturedAt: Date | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
  captureSource: string;
}

interface EvidenceMessage {
  id: string;
  seq: number;
  senderId: string | null;
  kind: string;
  body: string | null;
  replyToId: string | null;
  replySnapshot: string | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
  accuracyMeters: number | null;
  locationLabel: string | null;
  createdAt: Date;
  recalledAt: Date | null;
  replyTo: { id: string; recalledAt: Date | null } | null;
}

interface TargetHit {
  id: string;
  projectId: string | null;
  so: string | null;
  ten: string;
  attachType: string;
  attachId: string;
  auditType: string;
  auditId: string;
  timeline: 'audit' | 'event';
}

export interface EvidenceListItem {
  id: string;
  so: string | null;
  ten: string;
}

function isUnique(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002';
}

function lockConversation(tx: Prisma.TransactionClient, id: string): Promise<unknown> {
  return tx.$queryRaw`SELECT id FROM "ChatConversation" WHERE id = ${id}::uuid FOR UPDATE`;
}

function dateOnly(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getUTCFullYear()}`;
}

function shiftLabel(shift: string): string {
  if (shift === 'CA_NGAY') return 'Ca ngày';
  if (shift === 'CA_DEM') return 'Ca đêm';
  return shift;
}

function clip(value: string, max: number): string {
  const text = value.trim();
  return text.length <= max ? text : text.slice(0, max);
}

function matchesSearch(term: string, parts: Array<string | null | undefined>): boolean {
  const folded = foldVietnamese(term);
  if (!folded) return true;
  return foldVietnamese(parts.filter((part): part is string => Boolean(part && part.trim())).join(' ')).includes(folded);
}

function takeMatches(rows: EvidenceListItem[], term: string): EvidenceListItem[] {
  return rows.filter((row) => matchesSearch(term, [row.so, row.ten])).slice(0, 50);
}

function unionProjects(sets: ProjectSet[]): ProjectSet {
  if (sets.some((set) => set === 'ALL')) return 'ALL';
  const ids = new Set<string>();
  for (const set of sets) {
    if (set === 'ALL') continue;
    for (const id of set) ids.add(id);
  }
  return ids;
}

function projectClause(
  conversationProjectId: string | null,
  allowed: ProjectSet,
): { ok: false } | { ok: true; where: { projectId?: string | { in: string[] } } } {
  if (conversationProjectId) {
    if (!inProjectSet(allowed, conversationProjectId)) return { ok: false };
    return { ok: true, where: { projectId: conversationProjectId } };
  }
  if (allowed === 'ALL') return { ok: true, where: {} };
  if (allowed.size === 0) return { ok: false };
  return { ok: true, where: { projectId: { in: [...allowed] } } };
}

async function requireMember(prisma: PrismaService, me: UserContext, conversationId: string): Promise<{ projectId: string | null }> {
  const config = await lienLacConfig(prisma);
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  const conversation = await prisma.chatConversation.findUnique({ where: { id: conversationId }, select: { id: true, projectId: true } });
  const member = conversation
    ? await prisma.chatMember.findFirst({ where: { conversationId, userId: me.userId, leftAt: null }, select: { id: true } })
    : null;
  if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
  return { projectId: conversation.projectId };
}

function sameProject(conversationProjectId: string | null, entityProjectId: string | null): boolean {
  if (!conversationProjectId) return true;
  return entityProjectId === conversationProjectId;
}

function assertCanCreate(me: UserContext, loai: EvidenceTarget, projectId: string): void {
  if (loai === 'NHAT_KY') requirePermission(me, 'NHAT_KY_LAP', projectId);
  else if (loai === 'TON_TAI') {
    if (!can(me, 'TON_TAI_MO', projectId) && !can(me, 'TON_TAI_SUA', projectId)) requirePermission(me, 'TON_TAI_MO', projectId);
  } else if (loai === 'HOI_DAP' || loai === 'DE_TRINH') requirePermission(me, 'DE_TRINH_LAP', projectId);
  else if (loai === 'THAY_DOI_HOP_DONG') {
    if (!can(me, 'THAY_DOI_LAP', projectId) && !can(me, 'THAY_DOI_LAP_NHAP', projectId)) requirePermission(me, 'THAY_DOI_LAP', projectId);
  } else if (loai === 'CONG_VIEC') requirePermission(me, 'GIAO_VIEC', projectId);
  else requirePermission(me, 'HO_SO_DU_AN_SUA', projectId);
}

function projectForNew(conversationProjectId: string | null, requested: string | null): string {
  if (conversationProjectId) {
    if (requested && requested !== conversationProjectId) throw new BadRequestException('Cuộc trò chuyện này thuộc dự án khác.');
    return conversationProjectId;
  }
  if (!requested) throw new BadRequestException('Chọn dự án để lập mới.');
  return requested;
}

async function loadMessages(db: Db, conversationId: string, ids: string[]): Promise<EvidenceMessage[]> {
  return db.chatMessage.findMany({
    where: { id: { in: ids }, conversationId },
    include: { replyTo: { select: { id: true, recalledAt: true } } },
  });
}

function assertLinkable(ids: string[], rows: EvidenceMessage[]): EvidenceMessage[] {
  if (new Set(ids).size !== ids.length) throw new BadRequestException('Danh sách tin bị trùng.');
  if (ids.length < 1 || ids.length > MAX_EVIDENCE_MESSAGES) throw new BadRequestException('Chỉ gắn từ 1 đến 20 tin một lần.');
  if (rows.length !== ids.length) throw new NotFoundException('Không tìm thấy tin nhắn.');
  if (rows.some((row) => row.kind === 'HE_THONG')) throw new BadRequestException('Tin hệ thống không gắn làm căn cứ được.');
  if (rows.some((row) => row.recalledAt)) throw new BadRequestException('Tin đã thu hồi không gắn làm căn cứ được.');
  const ordered = [...rows].sort((a, b) => a.seq - b.seq);
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i]!.seq !== ordered[i - 1]!.seq + 1) throw new BadRequestException(NOT_CONTIGUOUS);
  }
  return ordered;
}

async function namesOf(db: Db, ids: Array<string | null>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map();
  const rows = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

async function filesOf(db: Db, messageIds: string[]): Promise<Map<string, MessageFile[]>> {
  const grouped = new Map<string, MessageFile[]>();
  if (!messageIds.length) return grouped;
  const files = await db.attachment.findMany({
    where: { entityType: CHAT_FILE_TYPE, entityId: { in: messageIds } },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, entityId: true, fileName: true, mimeType: true, size: true, sha256: true, storageKey: true,
      capturedAt: true, latitude: true, longitude: true, captureSource: true,
    },
  });
  for (const file of files) {
    const list = grouped.get(file.entityId) ?? [];
    list.push(file);
    grouped.set(file.entityId, list);
  }
  return grouped;
}

async function verifyFile(file: MessageFile): Promise<void> {
  let content: Buffer;
  try {
    content = await readFile(join(uploadDir(), file.storageKey));
  } catch {
    throw new BadRequestException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
  }
  if (sha256(content) !== file.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
}

function snapshotOf(conversationId: string, message: EvidenceMessage, senderName: string, files: MessageFile[]) {
  const quotedHidden = Boolean(message.replyTo?.recalledAt);
  return {
    cuocTroChuyenId: conversationId,
    nguoiGuiId: message.senderId,
    nguoiGui: senderName,
    gioMayChu: message.createdAt.toISOString(),
    noiDung: message.body,
    viTri: message.latitude != null && message.longitude != null
      ? {
        viDo: message.latitude.toString(),
        kinhDo: message.longitude.toString(),
        doChinhXac: message.accuracyMeters,
        nhan: message.locationLabel,
      }
      : null,
    tep: files.map((file) => ({ tenTep: file.fileName, maBam: file.sha256, kichThuoc: file.size })),
    tinTrich: message.replyToId
      ? { id: message.replyToId, noiDung: quotedHidden ? null : message.replySnapshot, an: quotedHidden }
      : null,
    giaTriChungCu: LEGAL_VALUE,
    ghiGio: CLOCK_LABEL,
  };
}

function systemBody(senders: string[], times: string[], loai: EvidenceTarget, title: string): string {
  const label = TARGET_LABEL[loai];
  const head = senders.length === 1
    ? `Đã gắn tin nhắn của ${senders[0]} lúc ${times[0]} làm căn cứ cho ${label} ${title}.`
    : `Đã gắn ${senders.length} tin làm căn cứ cho ${label} ${title}.`;
  return head.slice(0, 4_000);
}

function canDraftChange(me: UserContext, row: { projectId: string; kind: string; createdById: string | null }): boolean {
  if (can(me, 'THAY_DOI_LAP', row.projectId)) return true;
  return can(me, 'THAY_DOI_LAP_NHAP', row.projectId)
    && (row.kind === 'PHAT_SINH' || row.kind === 'GIA_HAN')
    && row.createdById === me.userId;
}

async function resolveTarget(
  tx: Prisma.TransactionClient,
  me: UserContext,
  facts: AccessFacts | null,
  conversationProjectId: string | null,
  loai: EvidenceTarget,
  targetId: string,
): Promise<TargetHit> {
  if (loai === 'NHAT_KY') {
    const diary = await tx.siteDiary.findUnique({ where: { id: targetId } });
    if (!diary || !sameProject(conversationProjectId, diary.projectId)) throw new NotFoundException(HIDDEN);
    if ((diary.status === 'NHAP' || diary.status === 'TU_CHOI') && diary.authorId !== me.userId) throw new NotFoundException(HIDDEN);
    requirePermission(me, 'NHAT_KY_LAP', diary.projectId);
    if (diary.authorId !== me.userId) throw new ForbiddenException('Chỉ người lập được sửa nhật ký của mình.');
    if (diary.status === 'DA_XAC_NHAN') throw new ConflictException('Nhật ký đã xác nhận không sửa đè được. Hãy lập bản đính chính.');
    if (diary.status === 'CHO_XAC_NHAN') throw new ConflictException('Nhật ký đã gửi xác nhận nên không sửa đè được.');
    return {
      id: diary.id, projectId: diary.projectId, so: dateOnly(diary.date), ten: clip(diary.generalNote || 'Nhật ký', 200),
      attachType: 'SiteDiary', attachId: diary.id, auditType: 'SiteDiary', auditId: diary.id, timeline: 'audit',
    };
  }
  if (loai === 'TON_TAI') {
    const issue = await tx.siteIssue.findUnique({ where: { id: targetId } });
    if (!issue || !sameProject(conversationProjectId, issue.projectId)) throw new NotFoundException(HIDDEN);
    if (!can(me, 'TON_TAI_MO', issue.projectId) && !can(me, 'TON_TAI_SUA', issue.projectId)) requirePermission(me, 'TON_TAI_MO', issue.projectId);
    if (issue.status === 'DONG' || issue.status === 'HUY') throw new ConflictException('Tồn tại đã đóng hoặc đã hủy, không gắn căn cứ được.');
    return {
      id: issue.id, projectId: issue.projectId, so: issue.number, ten: issue.title,
      attachType: 'SiteIssue', attachId: issue.id, auditType: 'SiteIssue', auditId: issue.id, timeline: 'audit',
    };
  }
  if (loai === 'HOI_DAP') {
    const rfi = await tx.rfi.findUnique({ where: { id: targetId } });
    if (!rfi || !sameProject(conversationProjectId, rfi.projectId)) throw new NotFoundException(HIDDEN);
    requirePermission(me, 'DE_TRINH_LAP', rfi.projectId);
    if (rfi.status === 'HUY') throw new ConflictException('Phiếu đã hủy, không gắn căn cứ được.');
    return {
      id: rfi.id, projectId: rfi.projectId, so: rfi.number, ten: rfi.subject,
      attachType: 'Rfi', attachId: rfi.id, auditType: 'Rfi', auditId: rfi.id, timeline: 'audit',
    };
  }
  if (loai === 'DE_TRINH') {
    const submittal = await tx.submittal.findUnique({ where: { id: targetId } });
    if (!submittal || !sameProject(conversationProjectId, submittal.projectId)) throw new NotFoundException(HIDDEN);
    requirePermission(me, 'DE_TRINH_LAP', submittal.projectId);
    if (submittal.status === 'HUY') throw new ConflictException('Phiếu đã hủy, không gắn căn cứ được.');
    return {
      id: submittal.id, projectId: submittal.projectId, so: submittal.number, ten: submittal.title,
      attachType: 'Submittal', attachId: submittal.id, auditType: 'Submittal', auditId: submittal.id, timeline: 'audit',
    };
  }
  if (loai === 'THAY_DOI_HOP_DONG') {
    const change = await tx.contractChange.findUnique({ where: { id: targetId } });
    if (!change || !sameProject(conversationProjectId, change.projectId)) throw new NotFoundException(HIDDEN);
    if (!canDraftChange(me, change)) requirePermission(me, 'THAY_DOI_LAP', change.projectId);
    if (change.status !== 'NHAP') throw new ConflictException('Chỉ gắn căn cứ vào thay đổi đang nháp.');
    return {
      id: change.id, projectId: change.projectId, so: change.number, ten: change.title,
      attachType: 'ContractChange', attachId: change.id, auditType: 'ContractChange', auditId: change.id, timeline: 'audit',
    };
  }
  if (loai === 'CONG_VIEC') {
    const task = await tx.workTask.findUnique({ where: { id: targetId }, include: { members: { select: { userId: true } } } });
    if (!task || !sameProject(conversationProjectId, task.projectId)) throw new NotFoundException(HIDDEN);
    const row = {
      assignerId: task.assignerId, assigneeId: task.assigneeId, reviewerId: task.reviewerId, projectId: task.projectId,
      orgUnitId: task.orgUnitId, private: task.private, memberUserIds: task.members.map((member) => member.userId),
    };
    if (!facts || !canSeeTask(row, me, facts)) throw new NotFoundException(HIDDEN);
    if (!isRelated(row, me.userId)) throw new ForbiddenException('Chỉ người liên quan được gắn căn cứ vào việc này.');
    if (task.status === 'HUY') throw new ConflictException('Việc đã hủy, không gắn căn cứ được.');
    return {
      id: task.id, projectId: task.projectId, so: task.number, ten: task.title,
      attachType: 'WorkTaskEvent', attachId: '', auditType: 'WorkTask', auditId: task.id, timeline: 'event',
    };
  }
  const found = await tx.projectDocument.findUnique({ where: { id: targetId } });
  // M28-1: chỉ tài liệu nhánh dự án gắn được làm căn cứ; độ mật nội bộ kiểm như kho hồ sơ (docs/61 mục 4.9).
  if (!found || found.projectId === null || !sameProject(conversationProjectId, found.projectId)) throw new NotFoundException(HIDDEN);
  const document = { ...found, projectId: found.projectId };
  const folders = await tx.projectFolder.findMany({ where: { projectId: document.projectId } });
  const byId = new Map(folders.map((folder) => [folder.id, folder as DossierFolderRow]));
  const folder = byId.get(document.folderId);
  if (!folder || !folderIsVisible(me, document.projectId, folder, byId, false)) throw new NotFoundException(HIDDEN);
  if (document.confidentiality !== 'BINH_THUONG') {
    const allowed = await tx.projectDocument.count({ where: { AND: [{ id: document.id }, confidentialityWhere(await loadDocAccess(tx, me))] } });
    if (!allowed) throw new NotFoundException(HIDDEN);
  }
  if (folder.kind === 'TU_GOM') throw new BadRequestException('Thư mục tự gom chỉ để xem, không tải tệp vào đây.');
  requirePermission(me, 'HO_SO_DU_AN_SUA', document.projectId);
  if (document.status !== 'HIEN_HANH') throw new ConflictException('Tài liệu không còn hiện hành, không gắn căn cứ được.');
  const version = await tx.projectDocumentVersion.findFirst({ where: { documentId: document.id }, orderBy: { versionNumber: 'desc' } });
  if (!version) throw new ConflictException('Tài liệu chưa có phiên bản tệp để gắn.');
  return {
    id: document.id, projectId: document.projectId, so: document.documentNumber, ten: document.name,
    attachType: 'ProjectDocumentVersion', attachId: version.id, auditType: 'ProjectDocument', auditId: document.id, timeline: 'audit',
  };
}

async function listDiary(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, projectsWith(me, 'NHAT_KY_LAP'));
  if (!clause.ok) return [];
  const rows = await prisma.siteDiary.findMany({
    where: { authorId: me.userId, status: { in: ['NHAP', 'TU_CHOI'] }, ...clause.where },
    orderBy: { date: 'desc' },
    take: 200,
    select: { id: true, date: true, shift: true, generalNote: true },
  });
  return takeMatches(rows.map((row) => ({ id: row.id, so: `${dateOnly(row.date)} ${shiftLabel(row.shift)}`, ten: clip(row.generalNote || 'Nhật ký', 200) })), term);
}

async function listIssues(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, unionProjects([projectsWith(me, 'TON_TAI_MO'), projectsWith(me, 'TON_TAI_SUA')]));
  if (!clause.ok) return [];
  const rows = await prisma.siteIssue.findMany({
    where: { status: { in: ['MO', 'DA_SUA'] }, ...clause.where },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, number: true, title: true },
  });
  return takeMatches(rows.map((row) => ({ id: row.id, so: row.number, ten: row.title })), term);
}

async function listRfi(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, projectsWith(me, 'DE_TRINH_LAP'));
  if (!clause.ok) return [];
  const rows = await prisma.rfi.findMany({
    where: { status: { not: 'HUY' }, ...clause.where },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, number: true, subject: true },
  });
  return takeMatches(rows.map((row) => ({ id: row.id, so: row.number, ten: row.subject })), term);
}

async function listSubmittals(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, projectsWith(me, 'DE_TRINH_LAP'));
  if (!clause.ok) return [];
  const rows = await prisma.submittal.findMany({
    where: { status: { not: 'HUY' }, ...clause.where },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, number: true, title: true },
  });
  return takeMatches(rows.map((row) => ({ id: row.id, so: row.number, ten: row.title })), term);
}

async function listChanges(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, unionProjects([projectsWith(me, 'THAY_DOI_LAP'), projectsWith(me, 'THAY_DOI_LAP_NHAP')]));
  if (!clause.ok) return [];
  const rows = await prisma.contractChange.findMany({
    where: { status: 'NHAP', ...clause.where },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, number: true, title: true, projectId: true, kind: true, createdById: true },
  });
  return takeMatches(
    rows.filter((row) => canDraftChange(me, row)).map((row) => ({ id: row.id, so: row.number, ten: row.title })),
    term,
  );
}

async function listTasks(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const rows = await prisma.workTask.findMany({
    where: {
      status: { not: 'HUY' },
      ...(conversationProjectId ? { projectId: conversationProjectId } : {}),
      OR: [
        { assignerId: me.userId },
        { assigneeId: me.userId },
        { reviewerId: me.userId },
        { members: { some: { userId: me.userId } } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { id: true, number: true, title: true },
  });
  return takeMatches(rows.map((row) => ({ id: row.id, so: row.number, ten: row.title })), term);
}

async function listDocuments(prisma: PrismaService, me: UserContext, conversationProjectId: string | null, term: string): Promise<EvidenceListItem[]> {
  const clause = projectClause(conversationProjectId, projectsWith(me, 'HO_SO_DU_AN_SUA'));
  if (!clause.ok) return [];
  const access = await loadDocAccess(prisma, me);
  const found = await prisma.projectDocument.findMany({
    // M28-1: chỉ nhánh dự án của kho hồ sơ; lớp độ mật nội bộ như docs/61 mục 4.9.
    where: { status: 'HIEN_HANH', scope: 'DU_AN', ...clause.where, AND: [confidentialityWhere(access)] },
    orderBy: { updatedAt: 'desc' },
    take: 200,
    select: { id: true, name: true, documentNumber: true, projectId: true, folderId: true },
  });
  const rows = found.flatMap((row) => (row.projectId ? [{ ...row, projectId: row.projectId }] : []));
  const projectIds = [...new Set(rows.map((row) => row.projectId))];
  const folders = projectIds.length
    ? await prisma.projectFolder.findMany({ where: { projectId: { in: projectIds } } })
    : [];
  const byProject = new Map<string, DossierFolderRow[]>();
  for (const folder of folders) {
    if (!folder.projectId) continue;
    const list = byProject.get(folder.projectId) ?? [];
    list.push(folder as DossierFolderRow);
    byProject.set(folder.projectId, list);
  }
  const visible = rows.filter((row) => {
    const list = byProject.get(row.projectId) ?? [];
    const byId = new Map(list.map((folder) => [folder.id, folder]));
    const folder = byId.get(row.folderId);
    return Boolean(folder && folder.kind !== 'TU_GOM' && folderIsVisible(me, row.projectId, folder, byId, false));
  });
  return takeMatches(visible.map((row) => ({ id: row.id, so: row.documentNumber, ten: row.name })), term);
}

export async function listEvidenceTargets(prisma: PrismaService, me: UserContext, conversationId: string, loai: string, term: string): Promise<{ doiTuong: EvidenceListItem[] }> {
  if (!isEvidenceTarget(loai)) throw new BadRequestException('Loại đối tượng không gắn được căn cứ.');
  const conversation = await requireMember(prisma, me, conversationId);
  const doiTuong = loai === 'NHAT_KY' ? await listDiary(prisma, me, conversation.projectId, term)
    : loai === 'TON_TAI' ? await listIssues(prisma, me, conversation.projectId, term)
      : loai === 'HOI_DAP' ? await listRfi(prisma, me, conversation.projectId, term)
        : loai === 'DE_TRINH' ? await listSubmittals(prisma, me, conversation.projectId, term)
          : loai === 'THAY_DOI_HOP_DONG' ? await listChanges(prisma, me, conversation.projectId, term)
            : loai === 'CONG_VIEC' ? await listTasks(prisma, me, conversation.projectId, term)
              : await listDocuments(prisma, me, conversation.projectId, term);
  return { doiTuong };
}

async function prepared(prisma: PrismaService, me: UserContext, conversationId: string, ids: string[]) {
  const conversation = await requireMember(prisma, me, conversationId);
  const rows = assertLinkable(ids, await loadMessages(prisma, conversationId, ids));
  const names = await namesOf(prisma, rows.map((row) => row.senderId));
  const files = await filesOf(prisma, rows.map((row) => row.id));
  const banChup = rows.map((row) => {
    const snapshot = snapshotOf(conversationId, row, row.senderId ? (names.get(row.senderId) ?? 'Người dùng') : 'Người dùng', files.get(row.id) ?? []);
    return { id: row.id, gioMayChu: snapshot.gioMayChu, nguoiGui: snapshot.nguoiGui, maBam: hashEvidenceSnapshot(snapshot), snapshot };
  });
  return { conversation, rows, banChup, files };
}

export async function previewEvidence(prisma: PrismaService, me: UserContext, conversationId: string, ids: string[]) {
  const { banChup } = await prepared(prisma, me, conversationId, ids);
  return {
    ghiGio: CLOCK_LABEL,
    giaTriChungCu: LEGAL_VALUE,
    tin: banChup.map((row) => ({ id: row.id, gioMayChu: row.gioMayChu, nguoiGui: row.nguoiGui, maBam: row.maBam })),
  };
}

export async function prefillEvidence(prisma: PrismaService, me: UserContext, conversationId: string, loai: string, ids: string[], duAnId: string | null) {
  if (!isEvidenceTarget(loai)) throw new BadRequestException('Loại đối tượng không gắn được căn cứ.');
  const { conversation, banChup } = await prepared(prisma, me, conversationId, ids);
  const projectId = projectForNew(conversation.projectId, duAnId);
  assertCanCreate(me, loai, projectId);
  const firstLine = banChup.map((row) => row.snapshot.noiDung?.split('\n')[0] ?? '').find((line) => line.trim()) ?? '';
  const body = banChup.map((row) => {
    const files = row.snapshot.tep.map((file) => `Tệp: ${file.tenTep} (mã băm ${file.maBam})`);
    return [row.snapshot.noiDung, row.snapshot.viTri?.nhan, ...files].filter((part) => part && part.trim()).join('\n');
  }).filter(Boolean).join('\n\n');
  return {
    loai,
    duAnId: projectId,
    tieuDe: clip(firstLine, 200) || 'Căn cứ từ tin nhắn',
    noiDung: clip(body, 4_000),
    tep: banChup.flatMap((row) => row.snapshot.tep.map((file) => ({ tenTep: file.tenTep, maBam: file.maBam }))),
    ghiGio: CLOCK_LABEL,
    giaTriChungCu: LEGAL_VALUE,
    duongDan: evidenceCreatePath(loai, projectId),
  };
}

function presentSystem(id: string, seq: number, senderId: string, senderName: string, body: string, at: Date) {
  return {
    id,
    seq,
    loai: 'HE_THONG',
    nguoiGui: { id: senderId, hoTen: senderName },
    noiDung: body,
    daThuHoi: false,
    nhan: null,
    traLoi: null,
    nhac: [],
    nhacTatCa: false,
    viTri: null,
    tep: [],
    taoLuc: at,
    soanLuc: null,
    guiKhiMatMang: false,
    thuHoiLuc: null,
  };
}

export async function linkEvidence(
  prisma: PrismaService,
  me: UserContext,
  conversationId: string,
  input: { tinIds: string[]; loai: string; doiTuongId: string; ghiChu: string | null },
) {
  if (!isEvidenceTarget(input.loai)) throw new BadRequestException('Loại đối tượng không gắn được căn cứ.');
  const loai = input.loai;
  await requireMember(prisma, me, conversationId);
  const facts = loai === 'CONG_VIEC' ? await accessFacts(prisma, me) : null;
  const meRow = await prisma.user.findUnique({ where: { id: me.userId }, select: { fullName: true } });
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockConversation(tx, conversationId);
      const conversation = await tx.chatConversation.findUnique({ where: { id: conversationId }, select: { projectId: true } });
      const member = await tx.chatMember.findFirst({ where: { conversationId, userId: me.userId, leftAt: null }, select: { id: true } });
      if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
      const ordered = assertLinkable(input.tinIds, await loadMessages(tx, conversationId, input.tinIds));
      const target = await resolveTarget(tx, me, facts, conversation.projectId, loai, input.doiTuongId);
      const already = await tx.chatEvidenceLink.findFirst({
        where: { messageId: { in: ordered.map((row) => row.id) }, targetType: loai, targetId: target.id },
        select: { id: true },
      });
      if (already) throw new ConflictException(SAME_TARGET);
      const names = await namesOf(tx, ordered.map((row) => row.senderId));
      const files = await filesOf(tx, ordered.map((row) => row.id));
      for (const list of files.values()) {
        for (const file of list) await verifyFile(file);
      }
      const now = new Date();
      const linked = [];
      const senderLabels: string[] = [];
      const times: string[] = [];
      for (const message of ordered) {
        const senderName = message.senderId ? (names.get(message.senderId) ?? 'Người dùng') : 'Người dùng';
        const messageFiles = files.get(message.id) ?? [];
        const snapshot = snapshotOf(conversationId, message, senderName, messageFiles);
        const snapshotHash = hashEvidenceSnapshot(snapshot);
        const note = evidenceTimelineNote(senderName, message.createdAt);
        let attachId = target.attachId;
        if (target.timeline === 'event') {
          const event = await tx.workTaskEvent.create({
            data: { taskId: target.id, kind: 'BINH_LUAN', actorId: me.userId, content: note, at: now },
          });
          attachId = event.id;
        } else {
          await writeAudit(tx, {
            entityType: target.auditType,
            entityId: target.auditId,
            action: 'GAN_CAN_CU',
            projectId: target.projectId,
            userId: me.userId,
            after: { ghiChu: note },
          });
        }
        for (const file of messageFiles) {
          await tx.attachment.create({
            data: {
              projectId: target.projectId,
              entityType: target.attachType,
              entityId: attachId,
              fileName: file.fileName,
              mimeType: file.mimeType,
              size: file.size,
              sha256: file.sha256,
              storageKey: file.storageKey,
              uploadedById: me.userId,
              capturedAt: file.capturedAt,
              latitude: file.latitude,
              longitude: file.longitude,
              captureSource: file.captureSource,
            },
          });
        }
        const row = await tx.chatEvidenceLink.create({
          data: {
            messageId: message.id,
            targetType: loai,
            targetId: target.id,
            snapshot: snapshot as Prisma.InputJsonValue,
            snapshotHash,
            linkedById: me.userId,
            linkedAt: now,
            note: input.ghiChu,
          },
        });
        linked.push({ id: row.id, tinId: message.id, loai, doiTuongId: target.id, maBam: snapshotHash });
        senderLabels.push(senderName);
        times.push(formatServerTimeVn(message.createdAt));
      }
      await tx.chatMessage.updateMany({ where: { id: { in: ordered.map((row) => row.id) } }, data: { evidenceLocked: true } });
      const title = [target.so, target.ten].filter(Boolean).join(' ');
      const body = systemBody(senderLabels, times, loai, title);
      const seqRow = await tx.chatConversation.findUnique({ where: { id: conversationId }, select: { lastSeq: true } });
      if (!seqRow) throw new ForbiddenException(NOT_IN_CONVERSATION);
      const seq = seqRow.lastSeq + 1;
      await tx.chatConversation.update({ where: { id: conversationId }, data: { lastSeq: seq, lastMessageAt: now } });
      const system = await tx.chatMessage.create({
        data: {
          conversationId, seq, senderId: me.userId, kind: 'HE_THONG', body, searchText: searchTextOf([body]), createdAt: now,
        },
      });
      await ghiSuKienLienLac(tx, { kind: 'TIN_MOI', conversationId, userId: me.userId, payload: { tinId: system.id }, at: now });
      const bumped = await tx.chatMember.updateMany({
        where: { conversationId, userId: me.userId, leftAt: null, lastReadSeq: { lt: seq } },
        data: { lastReadSeq: seq },
      });
      if (bumped.count > 0) {
        await ghiSuKienLienLac(tx, { kind: 'DA_XEM', conversationId, userId: me.userId, payload: { nguoiId: me.userId, docDen: seq }, at: now });
      }
      return { canCu: linked, tin: presentSystem(system.id, seq, me.userId, meRow?.fullName ?? 'Người dùng', body, system.createdAt) };
    }, TX);
    phatSuKienLienLac(prisma);
    return result;
  } catch (error) {
    if (isUnique(error)) throw new ConflictException(SAME_TARGET);
    throw error;
  }
}
