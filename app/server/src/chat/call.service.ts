// M29-9 (docs/62 mục 3.4, 4.7, 4.8): cuộc gọi phía máy chủ.
// Chuông 45 giây, vào/rời ghi từng lượt, mã vào phòng ngắn hạn. Không lưu bản ghi (M29-11).
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { canAnywhere, type UserContext } from '../access/user-context.js';
import { externalMayCallInConversation, externalMayReadConversation } from '../access/external-access.js';
import { writeAudit } from '../common/audit.js';
import { Prisma } from '../generated/prisma/client.js';
import type { CallMediaKind, CallProviderCode, CallStatus } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { FakeCallProvider } from './fake-call-provider.js';
import { closeActiveRecording, finalizeRecordings, providerFor } from './call-recording-store.js';
import {
  DEFAULT_JOIN_TTL_MINUTES, missedRing, providerDisplayName, randomOpaque, RING_TIMEOUT_MS, sanitizeProviderName,
} from './call-rules.js';
import { lienLacConfig, type LienLacConfig } from './chat-config.js';
import { formatServerTimeVn } from './chat-evidence-snapshot.js';
import { openObjectConversation, postSystem as postChatSystemMessage } from './chat-groups.js';
import { ghiSuKienCuocGoi, phatSuKienLienLac } from './chat-realtime.js';
import { NOT_IN_CONVERSATION } from './chat.service.js';

type Db = PrismaService | Prisma.TransactionClient;
type MediaKind = 'THOAI' | 'VIDEO';
const ACTIVE: CallStatus[] = ['DANG_GOI_CHUONG', 'DANG_DIEN_RA'];
const UNCONFIGURED = 'Chưa cấu hình máy chủ gọi.';
const NOT_IN_CALL = 'Bạn không ở trong cuộc gọi này.';
const ENDED = 'Cuộc gọi đã kết thúc.';
const BUSY = 'Cuộc trò chuyện đang có một cuộc gọi.';
const MISSED_TEXT = 'Cuộc gọi nhỡ';
const EXTERNAL_CALL = 'Tài khoản ngoài chưa được gọi.';
const NO_CALL_RIGHT = 'Bạn không có quyền gọi.';
const FULL = 'Cuộc gọi đã đủ số người.';
const BAD_SIGNATURE = 'Chữ ký cuộc gọi không hợp lệ.';

const sessionInclude = {
  participants: { orderBy: { invitedAt: 'asc' as const } },
  // M29-11: lần ghi đang chạy — người vào sau thấy cờ "đang ghi" ngay trong phản hồi vào phòng.
  recordings: { where: { status: 'DANG_GHI' as const }, take: 1 },
} satisfies Prisma.CallSessionInclude;
export type SessionRow = Prisma.CallSessionGetPayload<{ include: typeof sessionInclude }>;


function assertCallsOn(config: LienLacConfig): CallProviderCode {
  if (!config.batGoi || config.nhaCungCapGoi === 'TAT') throw new BadRequestException(UNCONFIGURED);
  return config.nhaCungCapGoi;
}

function assertMayCall(me: UserContext, conversation: { kind: string; projectId: string | null; allowExternal: boolean }): void {
  if (me.external) {
    if (!externalMayCallInConversation(me, conversation)) throw new ForbiddenException(EXTERNAL_CALL);
    return;
  }
  if (!canAnywhere(me, 'LIEN_LAC_GOI')) throw new ForbiddenException(NO_CALL_RIGHT);
}

function capOf(config: LienLacConfig, kind: CallMediaKind): number {
  return kind === 'VIDEO' ? config.soNguoiToiDaVideo : config.soNguoiToiDaThoai;
}

/** Tên chỉ để người trong cuộc xem. Mã phòng và danh tính nhà cung cấp vẫn là mã ngẫu nhiên. */
async function presentCall(db: Db, session: SessionRow) {
  const userIds = [...new Set([session.startedById, ...session.participants.map((row) => row.userId)])];
  const [users, conversation] = await Promise.all([
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : Promise.resolve([]),
    db.chatConversation.findUnique({ where: { id: session.conversationId }, select: { kind: true, name: true } }),
  ]);
  const names = new Map(users.map((row) => [row.id, row.fullName]));
  const recording = session.recordings.find((row) => row.status === 'DANG_GHI') ?? null;
  const tenNguoiGoi = names.get(session.startedById) ?? '';
  const others = session.participants
    .filter((row) => row.userId !== session.startedById)
    .map((row) => names.get(row.userId))
    .filter((name): name is string => Boolean(name));
  const tenCuoc = conversation?.kind === 'MOT_MOT' ? (others.join(', ') || tenNguoiGoi) : (conversation?.name?.trim() || tenNguoiGoi);
  return {
    id: session.id,
    cuocTroChuyenId: session.conversationId,
    trangThai: session.status,
    loai: session.kind,
    nhaCungCap: session.providerCode,
    phong: session.providerRoom,
    batDauLuc: session.startedAt,
    ketThucLuc: session.endedAt,
    chiaSeManHinh: session.screenShare,
    canhBaoNhaCungCapNgoai: session.providerCode === 'LIVEKIT_CLOUD',
    canhBao: session.providerCode === 'LIVEKIT_CLOUD' ? 'Cuộc gọi đang đi qua máy chủ của nhà cung cấp bên ngoài' : null,
    cheDoGiaLap: session.providerCode === 'GIA_LAP',
    dangGhi: recording !== null,
    ghiAm: recording ? {
      id: recording.id,
      loai: recording.kind,
      batLuc: recording.startedAt,
      nguoiBatId: recording.startedById,
      thongBao: 'Cuộc gọi đang được ghi',
    } : null,
    nguoiGoiId: session.startedById,
    tenNguoiGoi,
    tenCuoc,
    nguoi: session.participants.map((row) => ({
      id: row.userId,
      hoTen: names.get(row.userId) ?? '',
      moiLuc: row.invitedAt,
      vaoLuc: row.joinedAt,
      roiLuc: row.leftAt,
      tuChoiLuc: row.declinedAt,
      danhTinhNhaCungCap: row.providerIdentity,
    })),
  };
}

async function lockConversation(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "ChatConversation" WHERE id = ${id}::uuid FOR UPDATE`;
}

export async function lockSession(tx: Prisma.TransactionClient, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "CallSession" WHERE id = ${id}::uuid FOR UPDATE`;
}

async function forbiddenLabels(db: Db, conversation: { projectId: string | null; name: string | null }, userIds: string[]): Promise<string[]> {
  const [users, project] = await Promise.all([
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { fullName: true } }) : Promise.resolve([]),
    conversation.projectId ? db.project.findUnique({ where: { id: conversation.projectId }, select: { name: true, code: true } }) : Promise.resolve(null),
  ]);
  return [...users.map((row) => row.fullName), project?.name, project?.code, conversation.name].filter((item): item is string => Boolean(item));
}

export async function currentConversation(db: Db, me: UserContext, conversationId: string) {
  const conversation = await db.chatConversation.findUnique({ where: { id: conversationId }, include: { members: true } });
  const member = conversation?.members.find((row) => row.userId === me.userId && !row.leftAt) ?? null;
  if (!conversation || !member || !externalMayReadConversation(me, conversation)) throw new ForbiddenException(NOT_IN_CONVERSATION);
  return conversation;
}

export async function loadSession(db: Db, id: string): Promise<SessionRow> {
  const session = await db.callSession.findUnique({ where: { id }, include: sessionInclude });
  if (!session) throw new NotFoundException('Không tìm thấy cuộc gọi.');
  return session;
}

function openVisit(session: SessionRow, userId: string) {
  return session.participants.find((row) => row.userId === userId && !row.leftAt && !row.declinedAt) ?? null;
}

export function inRoom(session: SessionRow): number {
  return session.participants.filter((row) => row.joinedAt && !row.leftAt).length;
}

async function writeQuickMeeting(tx: Prisma.TransactionClient, session: SessionRow, endedAt: Date, actorId: string): Promise<void> {
  if (!session.objectType || !session.objectId) return;
  const joined = session.participants.filter((row) => row.joinedAt).map((row) => row.userId);
  const users = joined.length
    ? await tx.user.findMany({ where: { id: { in: joined } }, select: { id: true, fullName: true } })
    : [];
  const byId = new Map(users.map((row) => [row.id, row.fullName]));
  const names = joined.map((id) => byId.get(id) ?? 'Người dùng').join(', ');
  const text = `Họp nhanh ${formatServerTimeVn(session.startedAt)}–${formatServerTimeVn(endedAt)}, ${names}`;
  if (session.objectType === 'CONG_VIEC') {
    await tx.workTaskEvent.create({ data: { taskId: session.objectId, kind: 'BINH_LUAN', actorId, content: text, at: endedAt } });
    return;
  }
  const conversation = await tx.chatConversation.findUnique({ where: { id: session.conversationId }, select: { projectId: true } });
  await writeAudit(tx, {
    entityType: session.objectType,
    entityId: session.objectId,
    action: 'HOP_NHANH',
    projectId: conversation?.projectId ?? null,
    userId: actorId,
    after: { ghiChu: text },
  });
}

async function finishSession(
  tx: Prisma.TransactionClient,
  session: SessionRow,
  status: 'DA_KET_THUC' | 'TU_CHOI' | 'NHO',
  at: Date,
  actorId: string,
  systemText: string | null,
): Promise<boolean> {
  const updated = await tx.callSession.updateMany({
    where: { id: session.id, status: { in: ACTIVE } },
    data: { status, endedAt: at },
  });
  if (updated.count !== 1) return false;
  // M29-11: kết thúc cuộc gọi thì dừng ghi (tin hệ thống "đã dừng ghi"). Lưu tệp sau giao dịch (finalizeRecordings).
  await closeActiveRecording(tx, session.id, at, actorId);
  if (systemText) await postChatSystemMessage(tx, session.conversationId, actorId, systemText, at);
  await ghiSuKienCuocGoi(tx, {
    kind: 'CUOC_GOI_KET_THUC', conversationId: session.conversationId, userId: actorId, phienId: session.id, trangThai: status, at,
  });
  if (status === 'DA_KET_THUC') await writeQuickMeeting(tx, session, at, actorId);
  return true;
}

async function sweepMissed(tx: Prisma.TransactionClient, now: Date): Promise<boolean> {
  const due = await tx.callSession.findMany({
    where: { status: 'DANG_GOI_CHUONG', startedAt: { lte: new Date(now.getTime() - RING_TIMEOUT_MS) } },
    include: sessionInclude,
  });
  let changed = false;
  for (const session of due) {
    const someoneElseJoined = session.participants.some((row) => row.userId !== session.startedById && row.joinedAt);
    if (!missedRing({ status: session.status, startedAt: session.startedAt, now, someoneElseJoined })) continue;
    if (await finishSession(tx, session, 'NHO', now, session.startedById, MISSED_TEXT)) changed = true;
  }
  return changed;
}

async function endProviderRoom(code: CallProviderCode, host: string | null, phong: string): Promise<void> {
  try {
    await providerFor(code, host).endRoom(phong);
  } catch {
    // Phòng phía nhà cung cấp không chặn việc kết thúc phiên trên máy mình.
  }
}

export async function startCall(
  prisma: PrismaService,
  me: UserContext,
  conversationId: string,
  kind: MediaKind,
  link?: { objectType: string; objectId: string },
) {
  const config = await lienLacConfig(prisma);
  const providerCode = assertCallsOn(config);
  const preview = await currentConversation(prisma, me, conversationId);
  assertMayCall(me, preview);
  const now = new Date();
  let room = '';
  const sessionId = await prisma.$transaction(async (tx) => {
    await lockConversation(tx, conversationId);
    await sweepMissed(tx, now);
    const active = await tx.callSession.findFirst({ where: { conversationId, status: { in: ACTIVE } }, select: { id: true } });
    if (active) throw new BadRequestException(BUSY);
    const conversation = await currentConversation(tx, me, conversationId);
    const activeMembers = conversation.members.filter((row) => !row.leftAt);
    const forbidden = await forbiddenLabels(tx, conversation, activeMembers.map((row) => row.userId));
    room = sanitizeProviderName(randomOpaque('phong'), forbidden);
    const created = await tx.callSession.create({
      data: {
        conversationId,
        objectType: link?.objectType ?? null,
        objectId: link?.objectId ?? null,
        kind,
        providerCode,
        providerRoom: room,
        startedById: me.userId,
        startedAt: now,
        status: 'DANG_GOI_CHUONG',
      },
    });
    for (const person of activeMembers) {
      await tx.callParticipant.create({
        data: {
          sessionId: created.id,
          userId: person.userId,
          invitedAt: now,
          joinedAt: person.userId === me.userId ? now : null,
          providerIdentity: sanitizeProviderName(randomOpaque('nd'), forbidden),
        },
      });
    }
    await ghiSuKienCuocGoi(tx, {
      kind: 'CUOC_GOI_DEN', conversationId, userId: me.userId, phienId: created.id, trangThai: 'DANG_GOI_CHUONG', at: now,
    });
    return created.id;
  });
  phatSuKienLienLac(prisma);
  try {
    await providerFor(providerCode, config.diaChiMayChu).createRoom({ phong: room, soNguoiToiDa: capOf(config, kind) });
  } catch {
    // Không có máy chủ gọi thì phiên vẫn còn. Xin mã vào phòng sẽ báo thiếu khóa.
  }
  return getCall(prisma, me, sessionId);
}

export async function getCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  const now = new Date();
  const changed = await prisma.$transaction(async (tx) => sweepMissed(tx, now));
  if (changed) phatSuKienLienLac(prisma);
  const session = await loadSession(prisma, sessionId);
  await currentConversation(prisma, me, session.conversationId);
  return presentCall(prisma, session);
}

async function withSession(
  prisma: PrismaService,
  me: UserContext,
  sessionId: string,
  run: (tx: Prisma.TransactionClient, session: SessionRow, config: LienLacConfig) => Promise<void>,
): Promise<void> {
  const config = await lienLacConfig(prisma);
  await prisma.$transaction(async (tx) => {
    await lockSession(tx, sessionId);
    const session = await loadSession(tx, sessionId);
    await currentConversation(tx, me, session.conversationId);
    assertMayCall(me, await tx.chatConversation.findUniqueOrThrow({ where: { id: session.conversationId } }));
    await run(tx, session, config);
  });
  phatSuKienLienLac(prisma);
}

export async function answerCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  await withSession(prisma, me, sessionId, async (tx, session, config) => {
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    const visit = openVisit(session, me.userId);
    if (!visit) throw new ForbiddenException(NOT_IN_CALL);
    if (visit.joinedAt) return;
    if (inRoom(session) >= capOf(config, session.kind)) throw new BadRequestException(FULL);
    const now = new Date();
    await tx.callParticipant.update({ where: { id: visit.id }, data: { joinedAt: now } });
    if (session.status === 'DANG_GOI_CHUONG') {
      await tx.callSession.update({ where: { id: session.id }, data: { status: 'DANG_DIEN_RA' } });
    }
  });
  return getCall(prisma, me, sessionId);
}

export async function declineCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  const config = await lienLacConfig(prisma);
  const room = await prisma.$transaction(async (tx) => {
    await lockSession(tx, sessionId);
    const session = await loadSession(tx, sessionId);
    const conversation = await currentConversation(tx, me, session.conversationId);
    assertMayCall(me, conversation);
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    if (session.startedById === me.userId) throw new BadRequestException('Người gọi kết thúc cuộc gọi, không từ chối.');
    const visit = openVisit(session, me.userId);
    if (!visit || visit.joinedAt) throw new BadRequestException(visit?.joinedAt ? 'Đã vào cuộc gọi thì không từ chối được.' : NOT_IN_CALL);
    const now = new Date();
    await tx.callParticipant.update({ where: { id: visit.id }, data: { declinedAt: now } });
    if (conversation.kind === 'MOT_MOT' && await finishSession(tx, session, 'TU_CHOI', now, me.userId, null)) {
      return { code: session.providerCode, phong: session.providerRoom };
    }
    return null;
  });
  phatSuKienLienLac(prisma);
  if (room) await endProviderRoom(room.code, config.diaChiMayChu, room.phong);
  return getCall(prisma, me, sessionId);
}

export async function joinCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  await withSession(prisma, me, sessionId, async (tx, session, config) => {
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    const visit = openVisit(session, me.userId);
    if (visit?.joinedAt) return;
    if (inRoom(session) >= capOf(config, session.kind)) throw new BadRequestException(FULL);
    const now = new Date();
    if (visit) {
      await tx.callParticipant.update({ where: { id: visit.id }, data: { joinedAt: now } });
    } else {
      const forbidden = await forbiddenLabels(tx, await tx.chatConversation.findUniqueOrThrow({ where: { id: session.conversationId } }), [me.userId]);
      await tx.callParticipant.create({
        data: {
          sessionId: session.id,
          userId: me.userId,
          invitedAt: now,
          joinedAt: now,
          providerIdentity: sanitizeProviderName(randomOpaque('nd'), forbidden),
        },
      });
    }
    if (session.status === 'DANG_GOI_CHUONG' && session.startedById !== me.userId) {
      await tx.callSession.update({ where: { id: session.id }, data: { status: 'DANG_DIEN_RA' } });
    }
  });
  return getCall(prisma, me, sessionId);
}

export async function leaveCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  await withSession(prisma, me, sessionId, async (tx, session) => {
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    const visit = session.participants.find((row) => row.userId === me.userId && row.joinedAt && !row.leftAt);
    if (!visit) throw new BadRequestException('Bạn chưa vào cuộc gọi.');
    await tx.callParticipant.update({ where: { id: visit.id }, data: { leftAt: new Date() } });
  });
  return getCall(prisma, me, sessionId);
}

export async function endCall(prisma: PrismaService, me: UserContext, sessionId: string) {
  const config = await lienLacConfig(prisma);
  const room = await prisma.$transaction(async (tx) => {
    await lockSession(tx, sessionId);
    const session = await loadSession(tx, sessionId);
    const conversation = await currentConversation(tx, me, session.conversationId);
    assertMayCall(me, conversation);
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    const joined = session.participants.some((row) => row.userId === me.userId && row.joinedAt && !row.leftAt);
    if (!joined && session.startedById !== me.userId) throw new ForbiddenException(NOT_IN_CALL);
    const now = new Date();
    if (await finishSession(tx, session, 'DA_KET_THUC', now, me.userId, null)) {
      return { code: session.providerCode, phong: session.providerRoom };
    }
    return null;
  });
  phatSuKienLienLac(prisma);
  if (room) {
    await finalizeRecordings(prisma, sessionId);
    await endProviderRoom(room.code, config.diaChiMayChu, room.phong);
  }
  return getCall(prisma, me, sessionId);
}

export async function setScreenShare(prisma: PrismaService, me: UserContext, sessionId: string, on: boolean) {
  await withSession(prisma, me, sessionId, async (tx, session) => {
    if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
    const visit = session.participants.find((row) => row.userId === me.userId && row.joinedAt && !row.leftAt);
    if (!visit) throw new ForbiddenException(NOT_IN_CALL);
    await tx.callSession.update({ where: { id: session.id }, data: { screenShare: on } });
  });
  return getCall(prisma, me, sessionId);
}

export async function issueCallToken(prisma: PrismaService, me: UserContext, sessionId: string) {
  const config = await lienLacConfig(prisma);
  const session = await loadSession(prisma, sessionId);
  const conversation = await currentConversation(prisma, me, session.conversationId);
  assertMayCall(me, conversation);
  if (!ACTIVE.includes(session.status)) throw new BadRequestException(ENDED);
  const visit = openVisit(session, me.userId);
  if (!visit) throw new ForbiddenException(NOT_IN_CALL);
  const forbidden = await forbiddenLabels(prisma, conversation, session.participants.map((row) => row.userId));
  const identity = sanitizeProviderName(visit.providerIdentity, forbidden);
  if (identity !== visit.providerIdentity) {
    await prisma.callParticipant.update({ where: { id: visit.id }, data: { providerIdentity: identity } });
  }
  const ttlMinutes = config.thoiHanMaVaoPhongPhut || DEFAULT_JOIN_TTL_MINUTES;
  const nowMs = Date.now();
  try {
    const issued = await providerFor(session.providerCode, config.diaChiMayChu).issueJoinToken({
      phienId: session.id,
      phong: session.providerRoom,
      danhTinh: identity,
      tenHienThi: providerDisplayName(config.tenVietTat, identity, forbidden),
      ttlSeconds: ttlMinutes * 60,
      nowMs,
    });
    const fresh = await loadSession(prisma, sessionId);
    return { ...(await presentCall(prisma, fresh)), maVaoPhong: issued.ma, hetHanLuc: issued.hetHanLuc, danhTinhNhaCungCap: identity };
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message.includes('khóa máy chủ gọi')) throw new BadRequestException(message);
    throw error;
  }
}

export async function handleCallWebhook(prisma: PrismaService, raw: Buffer | undefined, header: string | undefined) {
  if (!raw?.length) throw new UnauthorizedException(BAD_SIGNATURE);
  let body: { suKien?: unknown; phong?: unknown };
  try {
    body = JSON.parse(raw.toString('utf8')) as { suKien?: unknown; phong?: unknown };
  } catch {
    throw new UnauthorizedException(BAD_SIGNATURE);
  }
  const phong = typeof body.phong === 'string' ? body.phong : '';
  const suKien = typeof body.suKien === 'string' ? body.suKien : 'khong_ro';
  const found = phong ? await prisma.callSession.findUnique({ where: { providerRoom: phong }, include: sessionInclude }) : null;
  const config = await lienLacConfig(prisma);
  const provider = found ? providerFor(found.providerCode, config.diaChiMayChu) : new FakeCallProvider();
  if (!(await provider.verifyWebhook(raw, header))) throw new UnauthorizedException(BAD_SIGNATURE);
  if (!found) return { nhan: true };
  const now = new Date();
  let ended = false;
  await prisma.$transaction(async (tx) => {
    await lockSession(tx, found.id);
    const session = await loadSession(tx, found.id);
    await tx.callProviderEvent.create({
      data: {
        sessionId: session.id,
        kind: suKien,
        payload: { suKien, phong } satisfies Prisma.InputJsonValue,
        signatureValid: true,
        receivedAt: now,
      },
    });
    if (suKien === 'ket_thuc_phong') ended = await finishSession(tx, session, 'DA_KET_THUC', now, session.startedById, null);
  });
  if (ended) {
    phatSuKienLienLac(prisma);
    await finalizeRecordings(prisma, found.id);
  }
  return { nhan: true };
}

async function keepInternal(prisma: PrismaService, ids: Array<string | null | undefined>, meId: string): Promise<string[]> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== meId))];
  if (!unique.length) return [];
  const active = await prisma.user.findMany({ where: { id: { in: unique }, active: true, external: false }, select: { id: true } });
  return active.map((row) => row.id);
}

/** Người liên quan của đối tượng, trừ người đang gọi. Máy chủ vẫn từ chối người không xem được đối tượng. */
async function relatedUserIds(prisma: PrismaService, loai: string, objectId: string, meId: string): Promise<string[]> {
  if (loai === 'CONG_VIEC') {
    const task = await prisma.workTask.findUnique({
      where: { id: objectId },
      select: { assignerId: true, assigneeId: true, reviewerId: true, members: { select: { userId: true } } },
    });
    if (!task) return [];
    return keepInternal(prisma, [task.assignerId, task.assigneeId, task.reviewerId, ...task.members.map((row) => row.userId)], meId);
  }
  if (loai === 'TON_TAI') {
    const row = await prisma.siteIssue.findUnique({ where: { id: objectId }, select: { createdById: true, fixedById: true, closedById: true } });
    if (!row) return [];
    return keepInternal(prisma, [row.createdById, row.fixedById, row.closedById], meId);
  }
  if (loai === 'HOI_DAP') {
    const row = await prisma.rfi.findUnique({
      where: { id: objectId },
      select: { createdById: true, closedById: true, entries: { select: { createdById: true } } },
    });
    if (!row) return [];
    return keepInternal(prisma, [row.createdById, row.closedById, ...row.entries.map((entry) => entry.createdById)], meId);
  }
  if (loai === 'DE_TRINH') {
    const row = await prisma.submittal.findUnique({
      where: { id: objectId },
      select: { createdById: true, rounds: { select: { submittedById: true, respondedById: true } } },
    });
    if (!row) return [];
    return keepInternal(prisma, [row.createdById, ...row.rounds.flatMap((round) => [round.submittedById, round.respondedById])], meId);
  }
  if (loai === 'TAI_LIEU_KHO' || loai === 'VAN_BAN_DEN') {
    const row = await prisma.projectDocument.findUnique({
      where: { id: objectId },
      select: { createdById: true, versions: { select: { uploadedById: true } } },
    });
    if (!row) return [];
    return keepInternal(prisma, [row.createdById, ...row.versions.map((version) => version.uploadedById)], meId);
  }
  return [];
}

export async function startQuickMeeting(
  prisma: PrismaService,
  me: UserContext,
  loai: string,
  objectId: string,
  kind: MediaKind,
  extraIds: string[] = [],
) {
  if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  if (!canAnywhere(me, 'LIEN_LAC_GOI')) throw new ForbiddenException(NO_CALL_RIGHT);
  const related = await relatedUserIds(prisma, loai, objectId, me.userId);
  const invites = [...new Set([...related, ...extraIds.filter((id) => id && id !== me.userId)])];
  const conversationId = await openObjectConversation(prisma, me, loai, objectId, invites);
  return startCall(prisma, me, conversationId, kind, { objectType: loai, objectId });
}

/** Cuộc gọi còn mở của các cuộc trò chuyện mình còn là thành viên. Người đã từ chối không thấy lại. */
export async function listMyCalls(prisma: PrismaService, me: UserContext) {
  const now = new Date();
  const changed = await prisma.$transaction(async (tx) => sweepMissed(tx, now));
  if (changed) phatSuKienLienLac(prisma);
  const rows = await prisma.callSession.findMany({
    where: {
      status: { in: ACTIVE },
      conversation: { members: { some: { userId: me.userId, leftAt: null } } },
    },
    include: sessionInclude,
    orderBy: { startedAt: 'desc' },
  });
  const visible = [];
  for (const session of rows) {
    if (session.participants.some((row) => row.userId === me.userId && row.declinedAt)) continue;
    try {
      await currentConversation(prisma, me, session.conversationId);
    } catch (error) {
      if (error instanceof ForbiddenException) continue;
      throw error;
    }
    visible.push(await presentCall(prisma, session));
  }
  return visible;
}

const UNCONFIGURED_DOCS = 'Chưa cấu hình máy chủ gọi — xem docs/62 mục 8';
const SIMULATED = 'Chế độ giả lập — không nối ra ngoài.';
const CONNECTED = 'Đã nối được máy chủ gọi.';
const CONNECT_FAILED = 'Không nối được máy chủ gọi.';
const MISSING_HOST = 'Chưa có địa chỉ máy chủ gọi.';
const MISSING_KEY = 'Chưa cấu hình khóa máy chủ gọi.';

/** Không ném lỗi ra ngoài. Thiếu địa chỉ hoặc khóa thì không mở mạng. */
export async function checkCallConnection(prisma: PrismaService): Promise<{ ketNoi: boolean; thongDiep: string }> {
  const config = await lienLacConfig(prisma);
  if (!config.batGoi || config.nhaCungCapGoi === 'TAT') return { ketNoi: false, thongDiep: UNCONFIGURED_DOCS };
  if (config.nhaCungCapGoi === 'GIA_LAP') return { ketNoi: true, thongDiep: SIMULATED };
  try {
    const result = await providerFor(config.nhaCungCapGoi, config.diaChiMayChu).ping();
    if (result === 'on') return { ketNoi: true, thongDiep: CONNECTED };
    if (result === 'thieu-khoa') return { ketNoi: false, thongDiep: MISSING_KEY };
    return { ketNoi: false, thongDiep: MISSING_HOST };
  } catch {
    return { ketNoi: false, thongDiep: CONNECT_FAILED };
  }
}
