// M29-1 (docs/62 mục 4.1–4.3, 4.8): nhắn tin 1–1 và nhóm. Đọc chỉ theo thành viên.
// M29-2: nhóm tự gom và cuộc trò chuyện gắn đối tượng — danh sách thành viên do chat-groups đồng bộ.
// M29-3 (docs/62 mục 3.2, 4.2): tệp, ảnh thu nhỏ, vị trí, tìm bỏ dấu, tải tin theo trang.
// M29-4 (docs/62 mục 4.4, 4.8): sự kiện thời gian thực ghi trong cùng giao dịch, đẩy sau khi commit.
// seq cấp trong giao dịch sau khi khóa dòng cuộc trò chuyện. createdAt là giờ máy chủ — chứng cứ nội bộ CHUA-DOI-CHIEU (PL-16).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { EXTERNAL_CHAT_REALTIME_EVENTS, EXTERNAL_ROLES, externalChatEnabled, externalChatRealtimeAllowed, externalDirectChatEnabled, externalMayReadConversation } from '../access/external-access.js';
import type { UserContext } from '../access/user-context.js';
import { sha256, uploadDir } from '../attachments/attachments.controller.js';
import { loadUserContext } from '../auth/auth.guard.js';
import { toAuditJson, writeAudit } from '../common/audit.js';
import { Prisma } from '../generated/prisma/client.js';
import type { ChatNotifyLevel, ChatRealtimeKind } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { canViewChatObject } from './chat-object-access.js';
import { applyLienLacPatch, lienLacConfig, lienLacJson, LIEN_LAC_SETTING_KEY, type LienLacConfig, type LienLacPatch } from './chat-config.js';
import {
  CHAT_FILE_TYPE, chatFileName, deviceMapLink, fileTooLarge, hasChatThumbnail, inspectChatFile, prepareChatThumbnail, removeStoredFile, storeChatBytes, WAREHOUSE_HINT,
} from './chat-files.js';
import { autoMembership, resyncAutoGroups } from './chat-groups.js';
import { ganBoDocSuKien, ghiSuKienLienLac, ghiThanhVien, HOI_LAI_GIAY, phatSuKienLienLac, type SuKienKenh, type TrangCapNhat } from './chat-realtime.js';
import { BODY_MAX, DEFAULT_NOTIFY_SCOPE, directKey, MAX_GROUP_MEMBERS, recallAllowed, RECALLED_LABEL, searchTextOf, shouldPush, SNAPSHOT_MAX, type NotifyLevel } from './chat-rules.js';

type Db = PrismaService | Prisma.TransactionClient;

const TX = { timeout: 20_000, maxWait: 20_000 };
export const NOT_IN_CONVERSATION = 'Bạn không ở trong cuộc trò chuyện này.';
const MODULE_OFF = 'Phân hệ nhắn tin đang tắt.';

const conversationInclude = { members: true } satisfies Prisma.ChatConversationInclude;
type ConversationRow = Prisma.ChatConversationGetPayload<{ include: typeof conversationInclude }>;
type MemberRow = ConversationRow['members'][number];

const messageInclude = { replyTo: { select: { id: true, recalledAt: true } } } satisfies Prisma.ChatMessageInclude;
type MessageRow = Prisma.ChatMessageGetPayload<{ include: typeof messageInclude }>;

export interface SendInput {
  clientMessageId: string;
  noiDung: string | null;
  kind: 'VAN_BAN' | 'VI_TRI';
  traLoiId?: string;
  nhac: string[];
  nhacTatCa: boolean;
  soanLuc: Date | null;
  guiKhiMatMang: boolean;
  viDo: string | null;
  kinhDo: string | null;
  doChinhXac: number | null;
  nhan: string | null;
}

interface StoredFile {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  sha256: string;
}

function seesHistory(source: MemberRow['source'], config: LienLacConfig): boolean {
  return source === 'TU_GOM' ? config.xemTinTruocKhiRoi.tuGom : config.xemTinTruocKhiRoi.nhom;
}

function visibleWhere(conversationId: string, member: { leftAt: Date | null }): Prisma.ChatMessageWhereInput {
  return { conversationId, ...(member.leftAt ? { createdAt: { lte: member.leftAt } } : {}) };
}

async function lockConversation(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "ChatConversation" WHERE id = ${id}::uuid FOR UPDATE`;
}

async function nameMap(db: Db, ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!unique.length) return new Map();
  const rows = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

async function loadConversation(db: Db, id: string): Promise<ConversationRow | null> {
  return db.chatConversation.findUnique({ where: { id }, include: conversationInclude });
}

function memberOf(conversation: ConversationRow, userId: string): MemberRow | null {
  return conversation.members.find((row) => row.userId === userId) ?? null;
}

function readablePair(conversation: ConversationRow | null, userId: string, config: LienLacConfig): { conversation: ConversationRow; member: MemberRow } {
  const member = conversation ? memberOf(conversation, userId) : null;
  if (!conversation || !member || (member.leftAt && !seesHistory(member.source, config))) throw new ForbiddenException(NOT_IN_CONVERSATION);
  return { conversation, member };
}

function assertExternalRead(me: UserContext, conversation: ConversationRow): void {
  if (!externalMayReadConversation(me, conversation)) throw new ForbiddenException(NOT_IN_CONVERSATION);
}

async function requireReadable(prisma: PrismaService, me: UserContext, conversationId: string): Promise<{ config: LienLacConfig; conversation: ConversationRow; member: MemberRow }> {
  const config = await lienLacConfig(prisma);
  const pair = readablePair(await loadConversation(prisma, conversationId), me.userId, config);
  assertExternalRead(me, pair.conversation);
  return { config, ...pair };
}

function presentFile(conversationId: string, file: StoredFile) {
  const coThuNho = hasChatThumbnail(file.mimeType);
  const duongDan = `/lien-lac/cuoc-tro-chuyen/${conversationId}/tep/${file.id}`;
  return {
    id: file.id,
    tenTep: file.fileName,
    loaiTep: file.mimeType,
    kichThuoc: file.size,
    sha256: file.sha256,
    coThuNho,
    duongDan,
    thuNho: coThuNho ? `${duongDan}/thu-nho` : null,
  };
}

function presentLocation(message: MessageRow) {
  if (message.recalledAt || message.latitude == null || message.longitude == null) return null;
  const viDo = message.latitude.toString();
  const kinhDo = message.longitude.toString();
  return {
    viDo,
    kinhDo,
    doChinhXac: message.accuracyMeters,
    nhan: message.locationLabel,
    lienKet: deviceMapLink(viDo, kinhDo),
  };
}

function presentMessage(message: MessageRow, names: Map<string, string>, files: StoredFile[]) {
  const recalled = Boolean(message.recalledAt);
  const quotedRecalled = Boolean(message.replyTo?.recalledAt);
  return {
    id: message.id,
    seq: message.seq,
    loai: message.kind,
    nguoiGui: message.senderId ? { id: message.senderId, hoTen: names.get(message.senderId) ?? 'Người dùng' } : null,
    noiDung: recalled ? null : message.body,
    daThuHoi: recalled,
    nhan: recalled ? RECALLED_LABEL : null,
    traLoi: message.replyToId
      ? { id: message.replyToId, trichDan: recalled || quotedRecalled ? null : message.replySnapshot, an: quotedRecalled }
      : null,
    nhac: message.mentionUserIds,
    nhacTatCa: message.mentionAll,
    viTri: presentLocation(message),
    tep: recalled ? [] : files.map((file) => presentFile(message.conversationId, file)),
    taoLuc: message.createdAt,
    soanLuc: message.clientCreatedAt,
    guiKhiMatMang: message.queuedOffline,
    thuHoiLuc: message.recalledAt,
  };
}

async function filesFor(db: Db, rows: MessageRow[]): Promise<Map<string, StoredFile[]>> {
  const grouped = new Map<string, StoredFile[]>();
  const ids = rows.filter((row) => !row.recalledAt).map((row) => row.id);
  if (!ids.length) return grouped;
  const files = await db.attachment.findMany({
    where: { entityType: CHAT_FILE_TYPE, entityId: { in: ids } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, entityId: true, fileName: true, mimeType: true, size: true, sha256: true },
  });
  for (const file of files) {
    const list = grouped.get(file.entityId) ?? [];
    list.push(file);
    grouped.set(file.entityId, list);
  }
  return grouped;
}

async function presentMessages(db: Db, rows: MessageRow[]) {
  const [names, files] = await Promise.all([
    nameMap(db, rows.map((row) => row.senderId)),
    filesFor(db, rows),
  ]);
  return rows.map((row) => presentMessage(row, names, files.get(row.id) ?? []));
}

async function presentById(db: Db, id: string) {
  const row = await db.chatMessage.findUnique({ where: { id }, include: messageInclude });
  if (!row) throw new NotFoundException('Không tìm thấy tin nhắn.');
  const [view] = await presentMessages(db, [row]);
  return view;
}

async function toDetail(db: Db, me: UserContext, conversation: ConversationRow, member: MemberRow) {
  const shownMembers = member.leftAt ? conversation.members.filter((row) => row.joinedAt <= member.leftAt!) : conversation.members;
  const names = await nameMap(db, shownMembers.map((row) => row.userId));
  const peer = shownMembers.find((row) => row.userId !== me.userId);
  let soThuTuCuoi = conversation.lastSeq;
  let tinCuoiLuc = conversation.lastMessageAt;
  if (member.leftAt) {
    const last = await db.chatMessage.findFirst({ where: visibleWhere(conversation.id, member), orderBy: { seq: 'desc' }, select: { seq: true, createdAt: true } });
    soThuTuCuoi = last?.seq ?? 0;
    tinCuoiLuc = last?.createdAt ?? null;
  }
  const outsider = shownMembers.length
    ? await db.user.findFirst({ where: { id: { in: shownMembers.map((row) => row.userId) }, external: true }, select: { id: true } })
    : null;
  return {
    id: conversation.id,
    loai: conversation.kind,
    ten: conversation.kind === 'MOT_MOT' ? (peer ? names.get(peer.userId) ?? 'Người dùng' : 'Người dùng') : (conversation.name ?? 'Nhóm'),
    ...conversationFacts(conversation),
    daLuuTru: Boolean(conversation.archivedAt),
    coNguoiNgoai: Boolean(outsider),
    soThuTuCuoi,
    tinCuoiLuc,
    thanhVien: shownMembers.map((row) => ({
      id: row.userId,
      hoTen: names.get(row.userId) ?? 'Người dùng',
      vaiTro: row.role,
      nguon: row.source,
      daRoi: Boolean(row.leftAt),
      roiLuc: row.leftAt,
    })),
    cuaToi: {
      vaiTro: member.role,
      nguon: member.source,
      daGhim: Boolean(member.pinnedAt),
      tatTiengDen: member.mutedUntil,
      docDen: member.lastReadSeq,
      daRoi: Boolean(member.leftAt),
    },
  };
}

async function reloadDetail(db: Db, me: UserContext, conversationId: string) {
  const conversation = await loadConversation(db, conversationId);
  const member = conversation ? memberOf(conversation, me.userId) : null;
  if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
  return toDetail(db, me, conversation, member);
}

function assertCurrent(member: MemberRow): void {
  if (member.leftAt) throw new ForbiddenException(NOT_IN_CONVERSATION);
}

function assertAdmin(member: MemberRow): void {
  if (member.role !== 'QUAN_TRI_NHOM') throw new ForbiddenException('Chỉ quản trị nhóm làm được việc này.');
}

function assertManualGroup(kind: string): void {
  if (kind === 'MOT_MOT') throw new BadRequestException('Cuộc trò chuyện 1–1 không làm được việc này.');
  if (kind !== 'NHOM') throw new BadRequestException('Nhóm này do hệ thống quản lý.');
}

async function assertPeople(db: Db, ids: string[]): Promise<Map<string, string>> {
  const rows = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, active: true, external: true } });
  if (rows.length !== ids.length || rows.some((row) => !row.active || row.external)) {
    throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
  }
  return new Map(rows.map((row) => [row.id, row.fullName]));
}

async function nextSeq(tx: Prisma.TransactionClient, conversationId: string, at: Date): Promise<number> {
  const row = await tx.chatConversation.findUnique({ where: { id: conversationId }, select: { lastSeq: true } });
  if (!row) throw new ForbiddenException(NOT_IN_CONVERSATION);
  const seq = row.lastSeq + 1;
  await tx.chatConversation.update({ where: { id: conversationId }, data: { lastSeq: seq, lastMessageAt: at } });
  return seq;
}

async function bumpRead(tx: Prisma.TransactionClient, conversationId: string, userId: string, seq: number): Promise<boolean> {
  const result = await tx.chatMember.updateMany({ where: { conversationId, userId, leftAt: null, lastReadSeq: { lt: seq } }, data: { lastReadSeq: seq } });
  return result.count > 0;
}

async function noteNewMessage(tx: Prisma.TransactionClient, conversationId: string, userId: string, messageId: string, seq: number, at: Date): Promise<void> {
  await ghiSuKienLienLac(tx, { kind: 'TIN_MOI', conversationId, userId, payload: { tinId: messageId }, at });
  if (await bumpRead(tx, conversationId, userId, seq)) {
    await ghiSuKienLienLac(tx, { kind: 'DA_XEM', conversationId, userId, payload: { nguoiId: userId, docDen: seq }, at });
  }
}

async function addSystemMessage(tx: Prisma.TransactionClient, conversationId: string, senderId: string, body: string, at: Date): Promise<string> {
  await lockConversation(tx, conversationId);
  const seq = await nextSeq(tx, conversationId, at);
  // Giờ máy chủ của tin hệ thống: chứng cứ nội bộ CHUA-DOI-CHIEU (PL-16).
  const created = await tx.chatMessage.create({ data: { conversationId, seq, senderId, kind: 'HE_THONG', body, searchText: searchTextOf([body]), createdAt: at } });
  await noteNewMessage(tx, conversationId, senderId, created.id, seq, at);
  return created.id;
}

function levelFor(userId: string, conversationId: string, prefs: { userId: string; scopeKey: string; level: ChatNotifyLevel }[]): NotifyLevel {
  return prefs.find((row) => row.userId === userId && row.scopeKey === conversationId)?.level
    ?? prefs.find((row) => row.userId === userId && row.scopeKey === DEFAULT_NOTIFY_SCOPE)?.level
    ?? 'TAT_CA';
}

// M29-5 gửi các ý định này sau (gộp 30 giây, giờ yên lặng, đang mở cuộc). Lọc ở đây giữ nguyên.
async function createPushes(tx: Prisma.TransactionClient, conversation: ConversationRow, messageId: string, senderId: string, mentionIds: string[], mentionAll: boolean, at: Date): Promise<void> {
  const recipients = conversation.members.filter((row) => !row.leftAt && row.userId !== senderId);
  if (!recipients.length) return;
  const prefs = await tx.chatNotificationPref.findMany({
    where: { userId: { in: recipients.map((row) => row.userId) }, scopeKey: { in: [DEFAULT_NOTIFY_SCOPE, conversation.id] } },
    select: { userId: true, scopeKey: true, level: true },
  });
  const data = [];
  for (const member of recipients) {
    const mentioned = mentionAll || mentionIds.includes(member.userId);
    const level = levelFor(member.userId, conversation.id, prefs);
    const muted = Boolean(member.mutedUntil && member.mutedUntil > at);
    if (!shouldPush({ isSender: false, level, mentioned, muted })) continue;
    data.push({ userId: member.userId, conversationId: conversation.id, messageId, reason: mentioned ? 'NHAC_TEN' as const : 'TIN' as const });
  }
  if (data.length) await tx.chatPushIntent.createMany({ data });
}

function activeAdmins(conversation: ConversationRow): MemberRow[] {
  return conversation.members.filter((row) => !row.leftAt && row.role === 'QUAN_TRI_NHOM');
}

async function conversationsWithOutsiders(db: Db, conversationIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!conversationIds.length) return out;
  const members = await db.chatMember.findMany({
    where: { conversationId: { in: conversationIds }, leftAt: null },
    select: { conversationId: true, userId: true },
  });
  if (!members.length) return out;
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(members.map((row) => row.userId))] }, external: true },
    select: { id: true },
  });
  const externalIds = new Set(users.map((row) => row.id));
  for (const member of members) if (externalIds.has(member.userId)) out.add(member.conversationId);
  return out;
}

async function userDirectChatOpen(db: Db, userId: string): Promise<boolean> {
  const roles = await db.roleAssignment.findMany({
    where: { userId, projectId: { not: null }, role: { in: [...EXTERNAL_ROLES] } },
    select: { projectId: true },
  });
  const ids = [...new Set(roles.map((row) => row.projectId).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return false;
  const row = await db.externalAccessSetting.findFirst({ where: { projectId: { in: ids }, externalDirectChat: true }, select: { id: true } });
  return Boolean(row);
}

async function assertDirectSendable(db: Db, me: UserContext, conversation: ConversationRow): Promise<void> {
  if (conversation.kind !== 'MOT_MOT') return;
  const peer = conversation.members.find((row) => row.userId !== me.userId);
  const person = peer ? await db.user.findUnique({ where: { id: peer.userId }, select: { id: true, active: true, external: true } }) : null;
  if (!person?.active) throw new BadRequestException('Người nhận không còn dùng được tài khoản.');
  if (!person.external && !me.external) return;
  const meOk = !me.external || externalDirectChatEnabled(me);
  const peerOk = !person.external || await userDirectChatOpen(db, person.id);
  if (!meOk || !peerOk) throw new BadRequestException('Người nhận không còn dùng được tài khoản.');
}

async function loadInvitees(db: Db, ids: string[]): Promise<Map<string, { fullName: string; external: boolean }>> {
  const rows = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, active: true, external: true } });
  if (rows.length !== ids.length || rows.some((row) => !row.active)) {
    throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
  }
  return new Map(rows.map((row) => [row.id, { fullName: row.fullName, external: row.external }]));
}

/** Người ngoài chỉ vào nhóm hoặc cuộc gắn đối tượng của dự án đã bật nhắn tin, và họ có vai trò ngoài ở dự án đó. */
async function assertExternalInvitees(db: Db, conversation: ConversationRow, externalIds: string[]): Promise<void> {
  if (!externalIds.length) return;
  const allowedKind = conversation.kind === 'NHOM' || conversation.kind === 'DOI_TUONG';
  if (!allowedKind || !conversation.projectId) throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
  const setting = await db.externalAccessSetting.findUnique({ where: { projectId: conversation.projectId }, select: { externalChat: true } });
  if (!setting?.externalChat) throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
  const roles = await db.roleAssignment.findMany({
    where: { userId: { in: externalIds }, projectId: conversation.projectId, role: { in: [...EXTERNAL_ROLES] } },
    select: { userId: true },
  });
  const allowed = new Set(roles.map((row) => row.userId));
  if (externalIds.some((id) => !allowed.has(id))) throw new BadRequestException('Chỉ thêm được người trong công ty đang dùng được.');
}

function conversationFacts(conversation: { kind: string; projectId: string | null; orgUnitId: string | null; objectType: string | null; objectId: string | null }) {
  const nhan = conversation.kind === 'DU_AN' ? 'Dự án' : conversation.kind === 'DON_VI' ? 'Phòng' : conversation.kind === 'DOI_TUONG' ? 'Đối tượng' : null;
  return {
    nhan,
    duAnId: conversation.projectId,
    donViId: conversation.orgUnitId,
    doiTuong: conversation.objectType && conversation.objectId ? { loai: conversation.objectType, ma: conversation.objectId } : null,
  };
}

export async function getConfig(prisma: PrismaService): Promise<LienLacConfig> {
  return lienLacConfig(prisma);
}

/** M29-10 (docs/62 mục 4.8, mục 6 số 6): số đếm và dung lượng. Không trả nội dung tin. */
export async function lienLacStats(prisma: PrismaService) {
  const [soCuocTroChuyen, soTin, files, soCuocGoi] = await Promise.all([
    prisma.chatConversation.count(),
    prisma.chatMessage.count(),
    prisma.attachment.aggregate({ where: { entityType: CHAT_FILE_TYPE }, _sum: { size: true } }),
    prisma.callSession.count(),
  ]);
  return {
    soCuocTroChuyen,
    soTin,
    dungLuongTep: files._sum.size ?? 0,
    soCuocGoi,
  };
}

export async function setConfig(prisma: PrismaService, me: UserContext, patch: LienLacPatch): Promise<LienLacConfig> {
  const before = await lienLacConfig(prisma);
  const applied = applyLienLacPatch(before, patch);
  if ('error' in applied) throw new BadRequestException(applied.error);
  const after = applied.value;
  await prisma.$transaction(async (tx) => {
    await tx.appSetting.upsert({
      where: { key: LIEN_LAC_SETTING_KEY },
      create: { key: LIEN_LAC_SETTING_KEY, value: lienLacJson(after) },
      update: { value: lienLacJson(after) },
    });
    await writeAudit(tx, { entityType: 'AppSetting', entityId: LIEN_LAC_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before, after });
    await tx.accessLog.create({
      data: { kind: 'DOI_QUYEN', userId: me.userId, username: me.username, detail: toAuditJson({ thaoTac: 'DOI_CAU_HINH_LIEN_LAC' }) },
    });
  });
  if (JSON.stringify(before.nhomTuGom) !== JSON.stringify(after.nhomTuGom)) await resyncAutoGroups(prisma, me.userId);
  return after;
}

export async function getNotice(prisma: PrismaService, me: UserContext) {
  const config = await lienLacConfig(prisma);
  const ack = await prisma.chatDataNoticeAck.findUnique({ where: { userId: me.userId } });
  return { noiDung: config.thongBaoXuLy, daDoc: Boolean(ack), docLuc: ack?.readAt ?? null };
}

export async function ackNotice(prisma: PrismaService, me: UserContext) {
  const config = await lienLacConfig(prisma);
  const existing = await prisma.chatDataNoticeAck.findUnique({ where: { userId: me.userId } });
  if (existing) return { noiDung: config.thongBaoXuLy, daDoc: true, docLuc: existing.readAt };
  try {
    const created = await prisma.chatDataNoticeAck.create({ data: { userId: me.userId, readAt: new Date() } });
    return { noiDung: config.thongBaoXuLy, daDoc: true, docLuc: created.readAt };
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error;
    const again = await prisma.chatDataNoticeAck.findUnique({ where: { userId: me.userId } });
    return { noiDung: config.thongBaoXuLy, daDoc: true, docLuc: again?.readAt ?? null };
  }
}

export async function directory(prisma: PrismaService, me: UserContext, q: string | undefined) {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không xem được danh bạ.');
  const config = await lienLacConfig(prisma);
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  const term = q?.trim() ?? '';
  if (term.length > 80) throw new BadRequestException('Từ tìm quá dài.');
  const rows = await prisma.user.findMany({
    where: {
      active: true,
      external: false,
      id: { not: me.userId },
      ...(term ? { OR: [{ fullName: { contains: term, mode: 'insensitive' } }, { username: { contains: term, mode: 'insensitive' } }] } : {}),
    },
    select: { id: true, fullName: true, username: true },
    orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
    take: 100,
  });
  return { nguoi: rows.map((row) => ({ id: row.id, hoTen: row.fullName, tenDangNhap: row.username })) };
}

export async function listConversations(prisma: PrismaService, me: UserContext) {
  const config = await lienLacConfig(prisma);
  const memberships = await prisma.chatMember.findMany({ where: { userId: me.userId }, include: { conversation: true } });
  const visible = memberships.filter((row) => (!row.leftAt || seesHistory(row.source, config)) && externalMayReadConversation(me, row.conversation));
  const directIds = visible.filter((row) => row.conversation.kind === 'MOT_MOT').map((row) => row.conversationId);
  const peers = directIds.length
    ? await prisma.chatMember.findMany({ where: { conversationId: { in: directIds }, NOT: { userId: me.userId } }, select: { conversationId: true, userId: true } })
    : [];
  const names = await nameMap(prisma, peers.map((row) => row.userId));
  const peerByConversation = new Map(peers.map((row) => [row.conversationId, row.userId]));
  const previews = await Promise.all(visible.map((row) => prisma.chatMessage.findFirst({
    where: visibleWhere(row.conversationId, row),
    orderBy: { seq: 'desc' },
    select: { body: true, recalledAt: true, kind: true, createdAt: true },
  })));
  const outsiders = await conversationsWithOutsiders(prisma, visible.map((row) => row.conversationId));
  const items = visible.map((row, index) => {
    const message = previews[index];
    const recalled = Boolean(message?.recalledAt);
    const peerId = peerByConversation.get(row.conversationId) ?? null;
    return {
      id: row.conversationId,
      loai: row.conversation.kind,
      ten: row.conversation.kind === 'MOT_MOT' ? (peerId ? names.get(peerId) ?? 'Người dùng' : 'Người dùng') : (row.conversation.name ?? 'Nhóm'),
      ...conversationFacts(row.conversation),
      daLuuTru: Boolean(row.conversation.archivedAt),
      coNguoiNgoai: outsiders.has(row.conversationId),
      tinCuoiLuc: row.leftAt ? (message?.createdAt ?? null) : row.conversation.lastMessageAt,
      soChuaDoc: row.leftAt ? 0 : Math.max(0, row.conversation.lastSeq - row.lastReadSeq),
      daGhim: Boolean(row.pinnedAt),
      tatTiengDen: row.mutedUntil,
      daRoi: Boolean(row.leftAt),
      xemTruoc: message ? { noiDung: recalled ? null : message.body, daThuHoi: recalled, nhan: recalled ? RECALLED_LABEL : null, loai: message.kind } : null,
      pinnedAt: row.pinnedAt,
    };
  });
  items.sort((a, b) => {
    const pin = Number(Boolean(b.pinnedAt)) - Number(Boolean(a.pinnedAt));
    if (pin) return pin;
    const at = (b.tinCuoiLuc?.getTime() ?? 0) - (a.tinCuoiLuc?.getTime() ?? 0);
    if (at) return at;
    return a.id < b.id ? -1 : 1;
  });
  return { cuoc: items.map(({ pinnedAt: _pinned, ...item }) => item) };
}

export async function getConversation(prisma: PrismaService, me: UserContext, conversationId: string) {
  const { conversation, member } = await requireReadable(prisma, me, conversationId);
  return toDetail(prisma, me, conversation, member);
}

export async function openDirect(prisma: PrismaService, me: UserContext, peerId: string) {
  if (peerId === me.userId) throw new BadRequestException('Không nhắn với chính mình.');
  const config = await lienLacConfig(prisma);
  const key = directKey(me.userId, peerId);
  const existing = await prisma.chatConversation.findUnique({ where: { directKey: key }, include: conversationInclude });
  if (existing) {
    const member = memberOf(existing, me.userId);
    if (!member || !externalMayReadConversation(me, existing)) {
      throw new ForbiddenException(me.external ? 'Tài khoản ngoài chưa được nhắn riêng.' : NOT_IN_CONVERSATION);
    }
    return toDetail(prisma, me, existing, member);
  }
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  const peer = await prisma.user.findUnique({ where: { id: peerId }, select: { id: true, active: true, external: true } });
  if (!peer || !peer.active) throw new BadRequestException('Người nhận phải là người trong công ty đang dùng được.');
  if (me.external && !externalDirectChatEnabled(me)) throw new ForbiddenException('Tài khoản ngoài chưa được nhắn riêng.');
  if (peer.external && !(await userDirectChatOpen(prisma, peer.id))) {
    throw new BadRequestException('Người nhận phải là người trong công ty đang dùng được.');
  }
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const again = await tx.chatConversation.findUnique({ where: { directKey: key }, select: { id: true } });
      if (again) return { id: again.id, fresh: false };
      const at = new Date();
      const created = await tx.chatConversation.create({
        data: { kind: 'MOT_MOT', directKey: key, createdById: me.userId, allowExternal: me.external || peer.external, members: { create: [
          { userId: me.userId, role: 'THANH_VIEN', source: 'TU_THEM' },
          { userId: peerId, role: 'THANH_VIEN', source: 'TU_THEM' },
        ] } },
      });
      await ghiThanhVien(tx, created.id, me.userId, 'THANH_VIEN', 'TU_THEM', false, at);
      await ghiThanhVien(tx, created.id, peerId, 'THANH_VIEN', 'TU_THEM', false, at);
      return { id: created.id, fresh: true };
    }, TX);
    if (outcome.fresh) phatSuKienLienLac(prisma);
    return reloadDetail(prisma, me, outcome.id);
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error;
    const raced = await prisma.chatConversation.findUnique({ where: { directKey: key }, include: conversationInclude });
    const member = raced ? memberOf(raced, me.userId) : null;
    if (!raced || !member) throw error;
    return toDetail(prisma, me, raced, member);
  }
}

export async function createGroup(prisma: PrismaService, me: UserContext, name: string, memberIds: string[], projectId: string | null = null) {
  const config = await lienLacConfig(prisma);
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  const ids = [...new Set(memberIds.filter((id) => id !== me.userId))];
  if (ids.length + 1 > MAX_GROUP_MEMBERS) throw new BadRequestException(`Nhóm không quá ${MAX_GROUP_MEMBERS} người.`);
  await assertPeople(prisma, ids);
  if (projectId && !(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) {
    throw new BadRequestException('Không tìm thấy dự án.');
  }
  const meRow = await prisma.user.findUnique({ where: { id: me.userId }, select: { fullName: true } });
  const now = new Date();
  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.chatConversation.create({
      data: {
        kind: 'NHOM',
        name,
        projectId,
        createdById: me.userId,
        members: { create: [
          { userId: me.userId, role: 'QUAN_TRI_NHOM', source: 'TU_THEM' },
          ...ids.map((userId) => ({ userId, role: 'THANH_VIEN' as const, source: 'TU_THEM' as const })),
        ] },
      },
    });
    await ghiThanhVien(tx, created.id, me.userId, 'QUAN_TRI_NHOM', 'TU_THEM', false, now);
    for (const userId of ids) await ghiThanhVien(tx, created.id, userId, 'THANH_VIEN', 'TU_THEM', false, now);
    await addSystemMessage(tx, created.id, me.userId, `${meRow?.fullName ?? 'Người dùng'} đã tạo nhóm.`, now);
    return created.id;
  }, TX);
  phatSuKienLienLac(prisma);
  return reloadDetail(prisma, me, id);
}

export async function renameGroup(prisma: PrismaService, me: UserContext, conversationId: string, name: string) {
  const meRow = await prisma.user.findUnique({ where: { id: me.userId }, select: { fullName: true } });
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const conversation = await loadConversation(tx, conversationId);
    const member = conversation ? memberOf(conversation, me.userId) : null;
    if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
    assertCurrent(member);
    assertAdmin(member);
    assertManualGroup(conversation.kind);
    if (conversation.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ.');
    await tx.chatConversation.update({ where: { id: conversationId }, data: { name } });
    await addSystemMessage(tx, conversationId, me.userId, `${meRow?.fullName ?? 'Người dùng'} đã đổi tên nhóm thành "${name}".`, now);
  }, TX);
  phatSuKienLienLac(prisma);
  return reloadDetail(prisma, me, conversationId);
}

export async function addMembers(prisma: PrismaService, me: UserContext, conversationId: string, userIds: string[]) {
  const config = await lienLacConfig(prisma);
  if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
  const ids = [...new Set(userIds)];
  if (ids.includes(me.userId)) throw new BadRequestException('Không thêm chính mình.');
  const people = await loadInvitees(prisma, ids);
  const externalIds = ids.filter((id) => people.get(id)?.external);
  const preview = await loadConversation(prisma, conversationId);
  const previewMember = preview ? memberOf(preview, me.userId) : null;
  if (!preview || !previewMember) throw new ForbiddenException(NOT_IN_CONVERSATION);
  assertCurrent(previewMember);
  assertAdmin(previewMember);
  if (preview.kind === 'MOT_MOT') throw new BadRequestException('Cuộc trò chuyện 1–1 không làm được việc này.');
  if (preview.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ.');
  if (preview.kind === 'DOI_TUONG') {
    if (!preview.objectType || !preview.objectId) throw new BadRequestException('Loại đối tượng không gắn được cuộc trò chuyện.');
    for (const userId of ids) {
      if (people.get(userId)?.external) continue;
      const viewer = await loadUserContext(prisma, userId);
      if (!viewer || !(await canViewChatObject(prisma, viewer, preview.objectType, preview.objectId))) {
        throw new BadRequestException('Chỉ mời được người xem được đối tượng này.');
      }
    }
  }
  await assertExternalInvitees(prisma, preview, externalIds);
  const names = new Map([...people].map(([id, row]) => [id, row.fullName]));
  const actor = await prisma.user.findUnique({ where: { id: me.userId }, select: { fullName: true } });
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const conversation = await loadConversation(tx, conversationId);
    const member = conversation ? memberOf(conversation, me.userId) : null;
    if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
    assertCurrent(member);
    assertAdmin(member);
    if (conversation.kind === 'MOT_MOT') throw new BadRequestException('Cuộc trò chuyện 1–1 không làm được việc này.');
    if (conversation.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ.');
    const joining = ids.filter((id) => !conversation.members.some((row) => row.userId === id && !row.leftAt));
    if (joining.length !== ids.length) throw new BadRequestException('Người này đã ở trong nhóm.');
    const active = conversation.members.filter((row) => !row.leftAt).length;
    if (active + joining.length > MAX_GROUP_MEMBERS) throw new BadRequestException(`Nhóm không quá ${MAX_GROUP_MEMBERS} người.`);
    const auto = conversation.kind === 'DU_AN' || conversation.kind === 'DON_VI';
    for (const userId of joining) {
      const placement = auto ? await autoMembership(tx, conversation, userId) : { source: 'TU_THEM' as const, role: 'THANH_VIEN' as const };
      const previous = conversation.members.find((row) => row.userId === userId);
      if (previous) {
        await tx.chatMember.update({ where: { id: previous.id }, data: { leftAt: null, role: placement.role, source: placement.source, joinedAt: now } });
      } else {
        await tx.chatMember.create({ data: { conversationId, userId, role: placement.role, source: placement.source, joinedAt: now } });
      }
      await ghiThanhVien(tx, conversationId, userId, placement.role, placement.source, false, now);
    }
    if (externalIds.length && !conversation.allowExternal) {
      await tx.chatConversation.update({ where: { id: conversationId }, data: { allowExternal: true } });
    }
    if (conversation.kind === 'DOI_TUONG') {
      for (const userId of joining) {
        await addSystemMessage(tx, conversationId, me.userId, `${names.get(userId) ?? 'Người dùng'} đã được thêm vào cuộc trò chuyện.`, now);
      }
    } else {
      const added = joining.map((id) => names.get(id) ?? 'Người dùng').join(', ');
      await addSystemMessage(tx, conversationId, me.userId, `${actor?.fullName ?? 'Người dùng'} đã thêm ${added} vào nhóm.`, now);
    }
  }, TX);
  phatSuKienLienLac(prisma);
  return reloadDetail(prisma, me, conversationId);
}

export async function removeMember(prisma: PrismaService, me: UserContext, conversationId: string, targetUserId: string) {
  const names = await nameMap(prisma, [me.userId, targetUserId]);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const conversation = await loadConversation(tx, conversationId);
    const actor = conversation ? memberOf(conversation, me.userId) : null;
    if (!conversation || !actor) throw new ForbiddenException(NOT_IN_CONVERSATION);
    assertCurrent(actor);
    if (conversation.kind === 'MOT_MOT') throw new BadRequestException('Cuộc trò chuyện 1–1 không đưa người ra.');
    if (conversation.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ.');
    const self = targetUserId === me.userId;
    const target = self ? actor : conversation.members.find((row) => row.userId === targetUserId && !row.leftAt);
    if (!target) throw new BadRequestException('Người này không còn trong nhóm.');
    if (self && target.source === 'TU_GOM') throw new BadRequestException('Thành viên được gom không tự rời được.');
    if (!self) assertAdmin(actor);
    if ((conversation.kind === 'DU_AN' || conversation.kind === 'DON_VI') && target.source === 'TU_GOM') {
      throw new BadRequestException('Danh sách tự gom do hệ thống quản lý.');
    }
    const admins = activeAdmins(conversation);
    if (target.role === 'QUAN_TRI_NHOM' && admins.length <= 1) {
      throw new BadRequestException(self ? 'Hãy chuyển quyền quản trị trước khi rời nhóm.' : 'Hãy chuyển quyền quản trị trước khi đưa người này ra.');
    }
    await tx.chatMember.update({ where: { id: target.id }, data: { leftAt: now } });
    await ghiThanhVien(tx, conversationId, targetUserId, target.role, target.source, true, now);
    const actorName = names.get(me.userId) ?? 'Người dùng';
    const targetName = names.get(targetUserId) ?? 'Người dùng';
    const text = self ? `${actorName} đã rời nhóm.` : `${actorName} đã đưa ${targetName} ra khỏi nhóm.`;
    await addSystemMessage(tx, conversationId, me.userId, text, now);
  }, TX);
  phatSuKienLienLac(prisma);
  if (targetUserId === me.userId) return { daRoi: true };
  return reloadDetail(prisma, me, conversationId);
}

export async function transferAdmin(prisma: PrismaService, me: UserContext, conversationId: string, targetUserId: string) {
  if (targetUserId === me.userId) throw new BadRequestException('Người này đã là bạn.');
  const names = await nameMap(prisma, [me.userId, targetUserId]);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const conversation = await loadConversation(tx, conversationId);
    const actor = conversation ? memberOf(conversation, me.userId) : null;
    if (!conversation || !actor) throw new ForbiddenException(NOT_IN_CONVERSATION);
    assertCurrent(actor);
    assertAdmin(actor);
    assertManualGroup(conversation.kind);
    const target = conversation.members.find((row) => row.userId === targetUserId && !row.leftAt);
    if (!target) throw new BadRequestException('Người này không còn trong nhóm.');
    await tx.chatMember.update({ where: { id: target.id }, data: { role: 'QUAN_TRI_NHOM' } });
    await ghiThanhVien(tx, conversationId, targetUserId, 'QUAN_TRI_NHOM', target.source, false, now);
    await tx.chatMember.update({ where: { id: actor.id }, data: { role: 'THANH_VIEN' } });
    await ghiThanhVien(tx, conversationId, me.userId, 'THANH_VIEN', actor.source, false, now);
    const actorName = names.get(me.userId) ?? 'Người dùng';
    const targetName = names.get(targetUserId) ?? 'Người dùng';
    await addSystemMessage(tx, conversationId, me.userId, `${actorName} đã chuyển quyền quản trị cho ${targetName}.`, now);
  }, TX);
  phatSuKienLienLac(prisma);
  return reloadDetail(prisma, me, conversationId);
}

export async function archiveGroup(prisma: PrismaService, me: UserContext, conversationId: string) {
  const actorName = (await prisma.user.findUnique({ where: { id: me.userId }, select: { fullName: true } }))?.fullName ?? 'Người dùng';
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const conversation = await loadConversation(tx, conversationId);
    const member = conversation ? memberOf(conversation, me.userId) : null;
    if (!conversation || !member) throw new ForbiddenException(NOT_IN_CONVERSATION);
    assertCurrent(member);
    if (conversation.kind !== 'NHOM') throw new BadRequestException('Chỉ lưu trữ được nhóm.');
    assertAdmin(member);
    if (conversation.archivedAt) return;
    await tx.chatConversation.update({ where: { id: conversationId }, data: { archivedAt: now } });
    await addSystemMessage(tx, conversationId, me.userId, `${actorName} đã lưu trữ nhóm.`, now);
  }, TX);
  phatSuKienLienLac(prisma);
  return reloadDetail(prisma, me, conversationId);
}

export async function pinConversation(prisma: PrismaService, me: UserContext, conversationId: string, pinned: boolean) {
  const { member } = await requireReadable(prisma, me, conversationId);
  assertCurrent(member);
  await prisma.chatMember.update({ where: { id: member.id }, data: { pinnedAt: pinned ? new Date() : null } });
  return reloadDetail(prisma, me, conversationId);
}

export async function muteConversation(prisma: PrismaService, me: UserContext, conversationId: string, until: Date | null) {
  const { member } = await requireReadable(prisma, me, conversationId);
  assertCurrent(member);
  const mutedUntil = until && until.getTime() > Date.now() ? until : null;
  await prisma.chatMember.update({ where: { id: member.id }, data: { mutedUntil } });
  return reloadDetail(prisma, me, conversationId);
}

export async function listMessages(prisma: PrismaService, me: UserContext, conversationId: string, beforeSeq: number | null, limit: number) {
  const { conversation: _conversation, member } = await requireReadable(prisma, me, conversationId);
  const fetched = await prisma.chatMessage.findMany({
    where: { ...visibleWhere(conversationId, member), ...(beforeSeq ? { seq: { lt: beforeSeq } } : {}) },
    orderBy: { seq: 'desc' },
    take: limit + 1,
    include: messageInclude,
  });
  const conTrang = fetched.length > limit;
  const rows = conTrang ? fetched.slice(0, limit) : fetched;
  rows.reverse();
  return { tin: await presentMessages(prisma, rows), conTrang, truocSeq: conTrang ? rows[0]?.seq ?? null : null };
}

async function quoteSnapshot(tx: Prisma.TransactionClient, quoted: { id: string; body: string | null; locationLabel: string | null; kind: string }): Promise<string | null> {
  let text = quoted.body ?? quoted.locationLabel;
  if (!text && (quoted.kind === 'ANH' || quoted.kind === 'TEP')) {
    const file = await tx.attachment.findFirst({ where: { entityType: CHAT_FILE_TYPE, entityId: quoted.id }, select: { fileName: true } });
    text = file?.fileName ?? null;
  }
  return text ? text.slice(0, SNAPSHOT_MAX) : null;
}

export async function sendMessage(prisma: PrismaService, me: UserContext, conversationId: string, input: SendInput) {
  if (input.noiDung && input.noiDung.length > BODY_MAX) throw new BadRequestException('Nội dung tin vượt 4.000 ký tự.');
  if (input.kind === 'VAN_BAN' && !input.noiDung?.trim()) throw new BadRequestException('Nội dung tin không được để trống.');
  if (input.kind === 'VI_TRI' && (!input.viDo || !input.kinhDo)) throw new BadRequestException('Tin vị trí cần vĩ độ và kinh độ.');
  const config = await lienLacConfig(prisma);
  const mentionIds = [...new Set(input.nhac)];
  let wrote = false;
  const messageId = await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const existing = await tx.chatMessage.findFirst({ where: { senderId: me.userId, clientMessageId: input.clientMessageId } });
    const { conversation, member } = readablePair(await loadConversation(tx, conversationId), me.userId, config);
    assertExternalRead(me, conversation);
    if (existing) {
      if (existing.conversationId !== conversationId) throw new ConflictException('Mã tin này đã dùng ở cuộc trò chuyện khác.');
      if (member.leftAt && existing.createdAt > member.leftAt) throw new ForbiddenException(NOT_IN_CONVERSATION);
      return existing.id;
    }
    if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
    assertCurrent(member);
    if (conversation.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ, không gửi thêm được.');
    await assertDirectSendable(tx, me, conversation);
    const active = conversation.members.filter((row) => !row.leftAt);
    const activeIds = new Set(active.map((row) => row.userId));
    if (mentionIds.includes(me.userId)) throw new BadRequestException('Không nhắc chính mình.');
    if (mentionIds.some((id) => !activeIds.has(id))) throw new BadRequestException('Chỉ nhắc được thành viên đang ở trong cuộc trò chuyện.');
    if (input.nhacTatCa) {
      if (member.role !== 'QUAN_TRI_NHOM') throw new ForbiddenException('Chỉ quản trị nhóm nhắc được tất cả.');
      if (active.length <= config.nguongNhacTatCa) throw new BadRequestException('Nhóm chưa đủ số người để nhắc tất cả.');
    }
    let replyToId: string | null = null;
    let replySnapshot: string | null = null;
    if (input.traLoiId) {
      const quoted = await tx.chatMessage.findFirst({ where: { id: input.traLoiId, conversationId } });
      if (!quoted || quoted.recalledAt) throw new BadRequestException('Tin được trích không ở trong cuộc trò chuyện này.');
      if (member.leftAt && quoted.createdAt > member.leftAt) throw new BadRequestException('Tin được trích không ở trong cuộc trò chuyện này.');
      replyToId = quoted.id;
      replySnapshot = await quoteSnapshot(tx, quoted);
    }
    const now = new Date();
    const seq = await nextSeq(tx, conversationId, now);
    const place = input.kind === 'VI_TRI';
    // Giờ máy chủ nhận tin: dùng để sắp xếp và làm căn cứ. Giá trị chứng cứ CHUA-DOI-CHIEU (PL-16).
    const created = await tx.chatMessage.create({
      data: {
        conversationId,
        seq,
        senderId: me.userId,
        clientMessageId: input.clientMessageId,
        kind: input.kind,
        body: input.noiDung,
        replyToId,
        replySnapshot,
        mentionUserIds: mentionIds,
        mentionAll: input.nhacTatCa,
        latitude: place ? input.viDo : null,
        longitude: place ? input.kinhDo : null,
        accuracyMeters: place ? input.doChinhXac : null,
        locationLabel: place ? input.nhan : null,
        searchText: searchTextOf(place ? [input.noiDung, input.nhan] : [input.noiDung]),
        clientCreatedAt: input.soanLuc,
        createdAt: now,
        queuedOffline: input.guiKhiMatMang,
      },
    });
    await noteNewMessage(tx, conversationId, me.userId, created.id, seq, now);
    await createPushes(tx, conversation, created.id, me.userId, mentionIds, input.nhacTatCa, now);
    wrote = true;
    return created.id;
  }, TX);
  if (wrote) phatSuKienLienLac(prisma);
  return presentById(prisma, messageId);
}

export async function recallMessage(prisma: PrismaService, me: UserContext, conversationId: string, messageId: string) {
  const config = await lienLacConfig(prisma);
  const removed: string[] = [];
  await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    const { conversation, member } = readablePair(await loadConversation(tx, conversationId), me.userId, config);
    assertExternalRead(me, conversation);
    assertCurrent(member);
    await assertDirectSendable(tx, me, conversation);
    const message = await tx.chatMessage.findFirst({ where: { id: messageId, ...visibleWhere(conversationId, member) } });
    if (!message) throw new NotFoundException('Không tìm thấy tin nhắn.');
    const decision = recallAllowed(message, me.userId, new Date(), config.thoiHanThuHoiGio);
    if (!decision.ok) {
      if (decision.message.startsWith('Chỉ người gửi')) throw new ForbiddenException(decision.message);
      throw new BadRequestException(decision.message);
    }
    const files = await tx.attachment.findMany({ where: { entityType: CHAT_FILE_TYPE, entityId: message.id }, select: { storageKey: true } });
    if (files.length) await tx.attachment.deleteMany({ where: { entityType: CHAT_FILE_TYPE, entityId: message.id } });
    removed.push(...files.map((file) => file.storageKey));
    const now = new Date();
    await tx.chatMessage.updateMany({ where: { replyToId: message.id }, data: { replySnapshot: null } });
    await tx.chatMessage.update({
      where: { id: message.id },
      data: {
        body: null,
        replySnapshot: null,
        searchText: null,
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        locationLabel: null,
        recalledAt: now,
        recalledById: me.userId,
      },
    });
    await ghiSuKienLienLac(tx, { kind: 'THU_HOI', conversationId, userId: me.userId, payload: { tinId: message.id }, at: now });
  }, TX);
  phatSuKienLienLac(prisma);
  for (const storageKey of removed) {
    const still = await prisma.attachment.count({ where: { storageKey } });
    if (still === 0) await removeStoredFile(storageKey);
  }
  return presentById(prisma, messageId);
}

export async function markRead(prisma: PrismaService, me: UserContext, conversationId: string, seq: number) {
  const { member } = await requireReadable(prisma, me, conversationId);
  const max = await prisma.chatMessage.aggregate({ where: visibleWhere(conversationId, member), _max: { seq: true } });
  const maxSeq = max._max.seq ?? 0;
  if (seq > maxSeq) throw new BadRequestException('Số thứ tự vượt quá tin bạn xem được.');
  const at = new Date();
  const changed = await prisma.$transaction(async (tx) => {
    const result = await tx.chatMember.updateMany({ where: { id: member.id, lastReadSeq: { lt: seq } }, data: { lastReadSeq: seq } });
    if (result.count === 0) return false;
    await ghiSuKienLienLac(tx, { kind: 'DA_XEM', conversationId, userId: me.userId, payload: { nguoiId: me.userId, docDen: seq }, at });
    return true;
  }, TX);
  if (changed) phatSuKienLienLac(prisma);
  const fresh = await prisma.chatMember.findUnique({ where: { id: member.id }, select: { lastReadSeq: true } });
  return { docDen: fresh?.lastReadSeq ?? member.lastReadSeq };
}

export async function readers(prisma: PrismaService, me: UserContext, conversationId: string, messageId: string) {
  const { conversation, member } = await requireReadable(prisma, me, conversationId);
  const message = await prisma.chatMessage.findFirst({ where: { id: messageId, ...visibleWhere(conversationId, member) }, select: { seq: true, createdAt: true } });
  if (!message) throw new NotFoundException('Không tìm thấy tin nhắn.');
  const seen = conversation.members.filter((row) => row.lastReadSeq >= message.seq && (!row.leftAt || message.createdAt <= row.leftAt));
  const names = await nameMap(prisma, seen.map((row) => row.userId));
  const danhSach = seen.map((row) => ({ id: row.userId, hoTen: names.get(row.userId) ?? 'Người dùng', docDen: row.lastReadSeq }));
  return { soNguoi: danhSach.length, danhSach };
}

export async function searchMessages(prisma: PrismaService, me: UserContext, conversationId: string, q: string) {
  const term = searchTextOf([q]);
  if (!term || q.trim().length > 200) throw new BadRequestException('Từ tìm không hợp lệ.');
  const { member } = await requireReadable(prisma, me, conversationId);
  const rows = await prisma.chatMessage.findMany({
    where: { ...visibleWhere(conversationId, member), recalledAt: null, searchText: { contains: escapeLike(term) } },
    orderBy: { seq: 'desc' },
    take: 50,
    include: messageInclude,
  });
  rows.reverse();
  return { tin: await presentMessages(prisma, rows) };
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export async function listFiles(prisma: PrismaService, me: UserContext, conversationId: string) {
  const { member } = await requireReadable(prisma, me, conversationId);
  const messages = await prisma.chatMessage.findMany({
    where: { ...visibleWhere(conversationId, member), recalledAt: null, kind: { in: ['ANH', 'TEP'] } },
    orderBy: { seq: 'desc' },
    take: 500,
    select: { id: true, seq: true, createdAt: true },
  });
  if (!messages.length) return { tep: [] };
  const files = await prisma.attachment.findMany({
    where: { entityType: CHAT_FILE_TYPE, entityId: { in: messages.map((row) => row.id) } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, entityId: true, fileName: true, mimeType: true, size: true, sha256: true },
  });
  const byMessage = new Map(messages.map((row) => [row.id, row]));
  return {
    tep: files.flatMap((file) => {
      const message = byMessage.get(file.entityId);
      if (!message) return [];
      return [{ ...presentFile(conversationId, file), tinId: message.id, seq: message.seq, taoLuc: message.createdAt }];
    }),
  };
}

export interface ChatFilePayload {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

export async function readChatFile(prisma: PrismaService, me: UserContext, conversationId: string, fileId: string, thumbnail: boolean): Promise<ChatFilePayload> {
  const { member } = await requireReadable(prisma, me, conversationId);
  const file = await prisma.attachment.findFirst({ where: { id: fileId, entityType: CHAT_FILE_TYPE } });
  if (!file) throw new NotFoundException('Không tìm thấy tệp.');
  const message = await prisma.chatMessage.findFirst({
    where: { id: file.entityId, ...visibleWhere(conversationId, member), recalledAt: null },
    select: { id: true },
  });
  if (!message) throw new NotFoundException('Không tìm thấy tệp.');
  let content: Buffer;
  try {
    content = await readFile(join(uploadDir(), file.storageKey));
  } catch {
    throw new NotFoundException('Không tìm thấy nội dung tệp trong kho lưu trữ.');
  }
  if (sha256(content) !== file.sha256) throw new BadRequestException('Tệp đã bị thay đổi so với lúc tải lên (mã băm không khớp).');
  if (!thumbnail) {
    return { buffer: content, mimeType: file.mimeType, fileName: file.fileName };
  }
  if (!hasChatThumbnail(file.mimeType)) throw new BadRequestException('Tệp này không có ảnh thu nhỏ.');
  const thumb = await prepareChatThumbnail(file.storageKey, content, file.mimeType);
  return { buffer: thumb, mimeType: 'image/jpeg', fileName: file.fileName };
}

export async function sendChatFile(
  prisma: PrismaService,
  me: UserContext,
  conversationId: string,
  bytes: Buffer,
  originalName: string,
  input: { clientMessageId: string; noiDung: string | null; soanLuc: Date | null; guiKhiMatMang: boolean },
) {
  if (input.noiDung && input.noiDung.length > BODY_MAX) throw new BadRequestException('Nội dung tin vượt 4.000 ký tự.');
  const config = await lienLacConfig(prisma);
  const inspected = inspectChatFile(chatFileName(originalName), bytes);
  if (!inspected.ok) throw new BadRequestException(inspected.message);
  if (fileTooLarge(bytes.length, config.kichThuocTepToiDaMb)) {
    throw new BadRequestException({ message: WAREHOUSE_HINT, goiY: 'KHO_HO_SO', tuCapQuyen: false });
  }
  const stored = await storeChatBytes(bytes);
  try {
    if (inspected.thumbnail) await prepareChatThumbnail(stored.storageKey, bytes, inspected.mimeType);
  } catch (error) {
    await removeStoredFile(stored.storageKey);
    throw error;
  }
  let reused = false;
  let wrote = false;
  let messageId: string;
  try {
    messageId = await prisma.$transaction(async (tx) => {
      await lockConversation(tx, conversationId);
      const existing = await tx.chatMessage.findFirst({ where: { senderId: me.userId, clientMessageId: input.clientMessageId } });
      const { conversation, member } = readablePair(await loadConversation(tx, conversationId), me.userId, config);
      assertExternalRead(me, conversation);
      if (existing) {
        if (existing.conversationId !== conversationId) throw new ConflictException('Mã tin này đã dùng ở cuộc trò chuyện khác.');
        if (member.leftAt && existing.createdAt > member.leftAt) throw new ForbiddenException(NOT_IN_CONVERSATION);
        reused = true;
        return existing.id;
      }
      if (!config.batNhanTin) throw new BadRequestException(MODULE_OFF);
      assertCurrent(member);
      if (conversation.archivedAt) throw new BadRequestException('Nhóm đã lưu trữ, không gửi thêm được.');
      await assertDirectSendable(tx, me, conversation);
      let replyToId: string | null = null;
      let replySnapshot: string | null = null;
      const now = new Date();
      const seq = await nextSeq(tx, conversationId, now);
      const created = await tx.chatMessage.create({
        data: {
          conversationId,
          seq,
          senderId: me.userId,
          clientMessageId: input.clientMessageId,
          kind: inspected.kind,
          body: input.noiDung,
          replyToId,
          replySnapshot,
          searchText: searchTextOf([input.noiDung, inspected.fileName]),
          clientCreatedAt: input.soanLuc,
          createdAt: now,
          queuedOffline: input.guiKhiMatMang,
        },
      });
      await tx.attachment.create({
        data: {
          projectId: conversation.projectId,
          entityType: CHAT_FILE_TYPE,
          entityId: created.id,
          fileName: inspected.fileName,
          mimeType: inspected.mimeType,
          size: bytes.length,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          uploadedById: me.userId,
        },
      });
      await noteNewMessage(tx, conversationId, me.userId, created.id, seq, now);
      await createPushes(tx, conversation, created.id, me.userId, [], false, now);
      wrote = true;
      return created.id;
    }, TX);
  } catch (error) {
    await removeStoredFile(stored.storageKey);
    throw error;
  }
  if (reused) await removeStoredFile(stored.storageKey);
  if (wrote) phatSuKienLienLac(prisma);
  return presentById(prisma, messageId);
}

export async function listUpdates(prisma: PrismaService, me: UserContext, conversationId: string, afterSeq: number) {
  const { member } = await requireReadable(prisma, me, conversationId);
  const where = visibleWhere(conversationId, member);
  const [rows, max] = await Promise.all([
    prisma.chatMessage.findMany({ where: { ...where, seq: { gt: afterSeq } }, orderBy: { seq: 'asc' }, take: 200, include: messageInclude }),
    prisma.chatMessage.aggregate({ where, _max: { seq: true } }),
  ]);
  return { tin: await presentMessages(prisma, rows), soThuTuCuoi: max._max.seq ?? 0 };
}

export async function getNotifyPref(prisma: PrismaService, me: UserContext, conversationId: string | null) {
  if (conversationId) await requireReadable(prisma, me, conversationId);
  const scopeKey = conversationId ?? DEFAULT_NOTIFY_SCOPE;
  const specific = await prisma.chatNotificationPref.findUnique({ where: { userId_scopeKey: { userId: me.userId, scopeKey } } });
  if (specific) return { muc: specific.level, tu: specific.quietFrom, den: specific.quietTo, cuocTroChuyenId: conversationId, apDung: conversationId ? 'CUOC' : 'MAC_DINH' };
  if (!conversationId) return { muc: 'TAT_CA' as const, tu: null, den: null, cuocTroChuyenId: null, apDung: 'MAC_DINH' as const };
  const fallback = await prisma.chatNotificationPref.findUnique({ where: { userId_scopeKey: { userId: me.userId, scopeKey: DEFAULT_NOTIFY_SCOPE } } });
  return { muc: fallback?.level ?? 'TAT_CA', tu: fallback?.quietFrom ?? null, den: fallback?.quietTo ?? null, cuocTroChuyenId: conversationId, apDung: 'MAC_DINH' as const };
}

export async function setNotifyPref(prisma: PrismaService, me: UserContext, input: { muc: ChatNotifyLevel; cuocTroChuyenId: string | null; tu: string | null; den: string | null }) {
  if (input.cuocTroChuyenId) await requireReadable(prisma, me, input.cuocTroChuyenId);
  const scopeKey = input.cuocTroChuyenId ?? DEFAULT_NOTIFY_SCOPE;
  const row = await prisma.chatNotificationPref.upsert({
    where: { userId_scopeKey: { userId: me.userId, scopeKey } },
    create: { userId: me.userId, scopeKey, level: input.muc, quietFrom: input.tu, quietTo: input.den },
    update: { level: input.muc, quietFrom: input.tu, quietTo: input.den },
  });
  return { muc: row.level, tu: row.quietFrom, den: row.quietTo, cuocTroChuyenId: input.cuocTroChuyenId, apDung: input.cuocTroChuyenId ? 'CUOC' as const : 'MAC_DINH' as const };
}

const REALTIME_PAGE = 200;

function jsonRecord(value: Prisma.JsonValue): Record<string, Prisma.JsonValue | undefined> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value;
}

function jsonString(value: Prisma.JsonValue | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Đúng thành viên đọc được thì true. Cấm đọc (kể cả đã rời mà không xem lịch sử) thì false. */
export async function mayReadConversation(prisma: PrismaService, me: UserContext, conversationId: string): Promise<boolean> {
  try {
    await requireReadable(prisma, me, conversationId);
    return true;
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}

type RealtimeRow = {
  cursor: bigint;
  kind: ChatRealtimeKind;
  conversationId: string;
  payload: Prisma.JsonValue;
  createdAt: Date;
};

async function hydrateRealtime(db: Db, rows: RealtimeRow[]): Promise<SuKienKenh[]> {
  const tinIds: string[] = [];
  const nameIds: string[] = [];
  const parsed = rows.map((row) => ({ row, payload: jsonRecord(row.payload) }));
  for (const item of parsed) {
    if (!item.payload) continue;
    if (item.row.kind === 'TIN_MOI' || item.row.kind === 'THU_HOI') {
      const tinId = jsonString(item.payload.tinId);
      if (tinId) tinIds.push(tinId);
    } else if (item.row.kind === 'DA_XEM' || item.row.kind === 'THANH_VIEN') {
      const nguoiId = jsonString(item.payload.nguoiId);
      if (nguoiId) nameIds.push(nguoiId);
    }
  }
  const [messages, names] = await Promise.all([
    tinIds.length ? db.chatMessage.findMany({ where: { id: { in: tinIds } }, include: messageInclude }) : Promise.resolve([]),
    nameMap(db, nameIds),
  ]);
  const views = await presentMessages(db, messages);
  const viewById = new Map(messages.map((message, index) => [message.id, views[index]]));
  const thayDoi: SuKienKenh[] = [];
  for (const item of parsed) {
    const payload = item.payload;
    if (!payload) continue;
    const base = {
      conTro: item.row.cursor.toString(),
      loai: item.row.kind,
      cuocTroChuyenId: item.row.conversationId,
      luc: item.row.createdAt,
    };
    if (item.row.kind === 'TIN_MOI' || item.row.kind === 'THU_HOI') {
      const tinId = jsonString(payload.tinId);
      const tin = tinId ? viewById.get(tinId) : undefined;
      if (!tin) continue;
      thayDoi.push({ ...base, tin });
    } else if (item.row.kind === 'DA_XEM') {
      const nguoiId = jsonString(payload.nguoiId);
      const docDen = payload.docDen;
      if (!nguoiId || typeof docDen !== 'number' || !Number.isInteger(docDen)) continue;
      thayDoi.push({ ...base, daXem: { nguoiId, hoTen: names.get(nguoiId) ?? 'Người dùng', docDen } });
    } else if (item.row.kind === 'THANH_VIEN') {
      const nguoiId = jsonString(payload.nguoiId);
      const vaiTro = jsonString(payload.vaiTro);
      const nguon = jsonString(payload.nguon);
      if (!nguoiId || !vaiTro || !nguon || typeof payload.daRoi !== 'boolean') continue;
      thayDoi.push({ ...base, thanhVien: { nguoiId, hoTen: names.get(nguoiId) ?? 'Người dùng', vaiTro, nguon, daRoi: payload.daRoi } });
    } else if (item.row.kind === 'CUOC_GOI_DEN' || item.row.kind === 'CUOC_GOI_KET_THUC') {
      const phienId = jsonString(payload.phienId);
      if (!phienId || typeof payload.trangThai !== 'string') continue;
      thayDoi.push({ ...base, cuocGoi: { phienId, trangThai: payload.trangThai } });
    } else if (item.row.kind === 'GHI_AM_BAT_DAU' || item.row.kind === 'GHI_AM_DUNG') {
      const phienId = jsonString(payload.phienId);
      if (!phienId || typeof payload.bat !== 'boolean') continue;
      thayDoi.push({ ...base, ghiAm: { phienId, bat: payload.bat } });
    }
  }
  return thayDoi;
}

/** Mọi thay đổi sau con trỏ mà người này được xem. Lọc theo cuộc của chính họ, không quét cả sổ. */
export async function listRealtimeUpdates(prisma: PrismaService, me: UserContext, after: bigint): Promise<TrangCapNhat> {
  const empty = (cursor: bigint): TrangCapNhat => ({ conTro: cursor.toString(), hoiLaiGiay: HOI_LAI_GIAY, thayDoi: [], conTrang: false });
  const allowedKinds = me.external
    ? EXTERNAL_CHAT_REALTIME_EVENTS.filter((kind): kind is ChatRealtimeKind => externalChatRealtimeAllowed(kind))
    : null;
  if (me.external && !externalChatEnabled(me)) return empty(after);
  if (allowedKinds && allowedKinds.length === 0) return empty(after);
  const members = await prisma.chatMember.findMany({
    where: { userId: me.userId },
    select: {
      conversationId: true,
      leftAt: true,
      source: true,
      conversation: { select: { kind: true, projectId: true, allowExternal: true } },
    },
  });
  const config = await lienLacConfig(prisma);
  const fullAccess: string[] = [];
  const historyLimited: { conversationId: string; leftAt: Date }[] = [];
  for (const member of members) {
    if (!externalMayReadConversation(me, member.conversation)) continue;
    if (!member.leftAt) fullAccess.push(member.conversationId);
    else if (seesHistory(member.source, config)) historyLimited.push({ conversationId: member.conversationId, leftAt: member.leftAt });
  }
  if (!fullAccess.length && !historyLimited.length) return empty(after);
  const or: Prisma.ChatRealtimeEventWhereInput[] = [];
  if (fullAccess.length) or.push({ conversationId: { in: fullAccess }, cursor: { gt: after } });
  for (const limited of historyLimited) {
    or.push({ conversationId: limited.conversationId, cursor: { gt: after }, createdAt: { lte: limited.leftAt } });
  }
  const rows = await prisma.chatRealtimeEvent.findMany({
    where: { OR: or, ...(allowedKinds ? { kind: { in: allowedKinds } } : {}) },
    orderBy: { cursor: 'asc' },
    take: REALTIME_PAGE + 1,
  });
  const page = rows.slice(0, REALTIME_PAGE);
  return {
    conTro: page.length ? page[page.length - 1].cursor.toString() : after.toString(),
    hoiLaiGiay: HOI_LAI_GIAY,
    thayDoi: await hydrateRealtime(prisma, page),
    conTrang: rows.length > REALTIME_PAGE,
  };
}

ganBoDocSuKien(listRealtimeUpdates);
